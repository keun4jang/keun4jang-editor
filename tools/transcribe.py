"""받아쓰기: 작업/audio/<id>.wav -> 작업/transcript/<id>.json (+ 줄번호로 읽기 쉬운 <id>.txt)
사용: python tools/transcribe.py <프로젝트 폴더> [원본id ...]
- config.json: language(기본 ko), prompt(행사·출연자·용어를 적어 두면 고유명사를 잘 받아쓴다),
  device(cpu 또는 cuda, 기본 cpu), whisper_model(기본 large-v3-turbo)
- CPU 는 오래 걸린다(1시간 오디오에 수십 분~1시간+). cuda 가 실패하면 CPU 로 다시 한다.
- 오디오(wav)가 아직 없으면 생길 때까지 기다린다(prepare.py 가 다 만들고 나서 이름을 바꿔 놓는다).
- 진행 중에는 <id>.partial.json 에 계속 저장. 끊기면 다시 실행하면 그 원본은 처음부터 다시 한다(끝난 원본은 건너뜀).
"""
import json, os, sys, time, wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Project, utf8   # noqa: E402

# Windows: pip 의 nvidia-cublas/cudnn DLL 을 찾게 한다(없으면 GPU 받아쓰기가 cublas64_12.dll 오류)
if os.name == "nt":
    import site
    for _sp in site.getsitepackages():
        for _sub in ("cublas", "cudnn", "cuda_nvrtc"):
            _d = os.path.join(_sp, "nvidia", _sub, "bin")
            if os.path.isdir(_d):
                os.add_dll_directory(_d); os.environ["PATH"] = _d + os.pathsep + os.environ.get("PATH", "")


def write_txt(data, path):
    """한 줄 = 받아쓰기 한 덩어리, '시작초|글'. 줄 번호(1부터)가 drafts spec 의 lines 번호다."""
    with open(path, "w", encoding="utf-8") as f:
        for s in data["segments"]:
            f.write(f"{s['start']:.1f}|{s['text']}\n")


def load_model(name, device):
    from faster_whisper import WhisperModel
    if device == "cuda":
        try:
            return WhisperModel(name, device="cuda", compute_type="float16"), "cuda"
        except Exception as e:
            print("GPU 로 불러오지 못해 CPU 로 합니다:", str(e)[:200], flush=True)
    return WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=max(2, min(8, (os.cpu_count() or 4) - 2))), "cpu"


def main():
    utf8()
    if len(sys.argv) < 2:
        raise SystemExit("사용: python tools/transcribe.py <프로젝트 폴더> [원본id ...]")
    import numpy as np
    PJ = Project(sys.argv[1])
    cfg = PJ.cfg
    names = sys.argv[2:] or list(PJ.sources)
    os.makedirs(PJ.w("transcript"), exist_ok=True)
    model = None; mname = cfg.get("whisper_model") or "large-v3-turbo"
    for name in names:
        out = PJ.w("transcript", name + ".json")
        if os.path.exists(out):
            if not os.path.exists(out[:-5] + ".txt"): write_txt(json.load(open(out, encoding="utf-8")), out[:-5] + ".txt")
            print(name, "이미 있음, 건너뜀", flush=True); continue
        wav = PJ.w("audio", name + ".wav")
        while not os.path.exists(wav):
            print(name, "오디오 추출 기다리는 중…", flush=True); time.sleep(20)
        with wave.open(wav) as w:
            audio = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768.0
        dur = len(audio) / 16000
        if model is None:
            model, dev = load_model(mname, cfg.get("device") or "cpu")
            print("받아쓰기 모델:", mname, dev, flush=True)
        t0 = time.time()
        src = PJ.sources.get(name, {})          # 원본마다 language·prompt 를 따로 줄 수 있다(없으면 config 값)
        lang = src.get("language") or cfg.get("language") or "ko"
        segs, info = model.transcribe(audio, language=None if lang == "auto" else lang, word_timestamps=True, vad_filter=True,
                                      vad_parameters=dict(min_silence_duration_ms=500),
                                      condition_on_previous_text=False, beam_size=3, initial_prompt=src.get("prompt") or cfg.get("prompt") or None)
        data = {"source": name, "duration": round(dur, 3), "model": mname, "segments": []}
        part = out.replace(".json", ".partial.json")
        for i, s in enumerate(segs):
            data["segments"].append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip(),
                                     "words": [{"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3)} for w in (s.words or [])]})
            if i % 20 == 0:
                el = time.time() - t0
                print(f"{name} {s.end/60:.1f}/{dur/60:.1f}분 ({s.end/dur*100:.0f}%) 경과 {el/60:.1f}분", flush=True)
                with open(part, "w", encoding="utf-8") as f:
                    json.dump(data, f, ensure_ascii=False)
        with open(out + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=0)
        os.replace(out + ".tmp", out)
        write_txt(data, out[:-5] + ".txt")
        if os.path.exists(part): os.remove(part)
        print(name, "완료", f"{(time.time()-t0)/60:.1f}분, {len(data['segments'])}줄", flush=True)
    print("TRANSCRIBE_DONE", flush=True)


if __name__ == "__main__":
    main()
