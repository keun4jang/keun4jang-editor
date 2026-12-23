"""촬영본 준비: 오디오 추출 -> 파형 -> 편집기용 프록시.
사용: python tools/prepare.py <프로젝트 폴더> [audio|proxy|draft|all] [원본id ...]
  audio : 작업/audio/<id>.wav (16kHz 모노, 받아쓰기용) + 작업/peaks/<id>.bin (타임라인 파형)
  proxy : 작업/proxy/<id>.mp4 (짧은 변 540, 1초마다 키프레임, 색 변환 적용, 소리는 내보내기와 같은 노이즈 제거본)
  draft : 작업/proxy/draft/<id>.mp4 (키프레임만 디코딩한 임시 프록시. 아주 긴 촬영본에서 프록시를 기다리는 동안 쓰기)
  all   : audio 다음에 proxy (기본)
- 한 번에 하나씩 차례로 한다(HDD 는 동시에 읽으면 둘 다 느려진다).
- 끝난 파일은 건너뛴다. 만드는 중에는 .part 로 쓰고 끝나면 이름을 바꾸므로, 끊기면 그냥 다시 실행하면 된다.
- config.json 의 low_priority 가 켜져 있으면 가장 낮은 우선순위로 돈다.
"""
import os, subprocess, sys, time, wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DENOISE, Project, proxy_size, run_ffmpeg, utf8   # noqa: E402


def make_audio(PJ, sid):
    out = PJ.w("audio", sid + ".wav")
    if os.path.exists(out): return
    os.makedirs(os.path.dirname(out), exist_ok=True)
    part = out + ".part"
    print(f"[오디오] {sid}", flush=True)
    run_ffmpeg(["-i", PJ.src_path(sid), "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", part],
               low=PJ.low, total=PJ.sources[sid].get("duration"), label=f"[오디오] {sid}")
    os.replace(part, out)


def make_peaks(PJ, sid):
    """파형: 초당 100칸, 칸마다 가장 큰 소리(0~255, 작은 소리도 보이게 제곱근)."""
    out = PJ.w("peaks", sid + ".bin")
    if os.path.exists(out): return
    import numpy as np
    os.makedirs(os.path.dirname(out), exist_ok=True)
    dn = (PJ.cfg.get("audio") or {}).get("denoise")
    if dn:   # 프로젝트 잡음 처리를 거친 소리로 그린다(쉼 구간이 완성본처럼 조용하게 보이게)
        a = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", PJ.w("audio", sid + ".wav"), "-af", dn, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                                         capture_output=True, check=True).stdout, np.int16)
    else:
        with wave.open(PJ.w("audio", sid + ".wav")) as w:
            a = np.frombuffer(w.readframes(w.getnframes()), np.int16)
    n = len(a) // 160
    m = np.abs(a[:n * 160].astype(np.int32)).reshape(n, 160).max(1) / 32768.0
    ref = max(float(np.percentile(m, 99.5)) if n else 1.0, 1e-4)
    pk = np.clip(np.sqrt(m / ref) * 200, 0, 255).astype(np.uint8)
    with open(out + ".part", "wb") as f: f.write(pk.tobytes())
    os.replace(out + ".part", out)
    print(f"[파형] {sid}", flush=True)


def make_proxy(PJ, sid, draft=False):
    out = PJ.w("proxy", "draft", sid + ".mp4") if draft else PJ.w("proxy", sid + ".mp4")
    if os.path.exists(out): return
    if draft and os.path.exists(PJ.w("proxy", sid + ".mp4")): return
    os.makedirs(os.path.dirname(out), exist_ok=True)
    s = PJ.sources[sid]; pw, ph = proxy_size(s.get("w", 1920), s.get("h", 1080))
    tmp = PJ.w("proxy", "tmp"); os.makedirs(tmp, exist_ok=True)
    pre, lut = PJ.color_prefilter(sid, "lut.cube")
    if lut:
        import shutil; shutil.copy2(lut, os.path.join(tmp, "lut.cube"))
    vf = (pre + "," if pre else "") + f"scale={pw}:{ph},format=yuv420p"
    part = out[:-4] + ".part"
    g = str(max(1, round(PJ.fps_num)))
    head = (["-skip_frame", "nokey"] if draft else []) + ["-i", PJ.src_path(sid), "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf]
    enc = (["-fps_mode", "passthrough", "-g", "2", "-threads", "2"] if draft else ["-r", PJ.fps, "-g", g])
    print(f"[{'임시 ' if draft else ''}프록시] {sid} {pw}x{ph}", flush=True)
    t0 = time.time()
    run_ffmpeg(head + ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26"] + enc +
               ["-af", (PJ.cfg.get("audio") or {}).get("denoise") or DENOISE, "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-movflags", "+faststart", "-f", "mp4", part],
               low=PJ.low, cwd=tmp, total=s.get("duration"), label=f"[프록시] {sid}")
    os.replace(part, out)
    print(f"[프록시] {sid} 완료 {(time.time() - t0) / 60:.1f}분", flush=True)


def main():
    utf8()
    if len(sys.argv) < 2:
        raise SystemExit("사용: python tools/prepare.py <프로젝트 폴더> [audio|proxy|draft|all] [원본id ...]")
    PJ = Project(sys.argv[1])
    stage = sys.argv[2] if len(sys.argv) > 2 else "all"
    ids = sys.argv[3:] or list(PJ.sources)
    bad = [i for i in ids if i not in PJ.sources or not os.path.isfile(PJ.src_path(i))]
    if bad:
        raise SystemExit("원본을 찾지 못했습니다: " + ", ".join(bad))
    fails = []
    def step(fn, sid, *a):
        try: fn(PJ, sid, *a)
        except Exception as e:
            fails.append(sid); print(f"실패 {fn.__name__} {sid}: {e}", flush=True)
    if stage in ("audio", "all"):
        for sid in ids: step(make_audio, sid)
        for sid in ids:
            if os.path.exists(PJ.w("audio", sid + ".wav")): step(make_peaks, sid)
        print("AUDIO_DONE", flush=True)
    if stage == "draft":
        for sid in ids: step(make_proxy, sid, True)
        print("DRAFT_DONE", flush=True)
    if stage in ("proxy", "all"):
        for sid in ids: step(make_proxy, sid)
        print("PROXY_DONE", flush=True)
    if fails: raise SystemExit(1)


if __name__ == "__main__":
    main()
