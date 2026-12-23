"""프로젝트 만들기/고치기: <폴더>/작업/config.json, project.json, CLAUDE.md, 작업기록.md, 편집기열기.bat
사용: python tools/init_project.py <프로젝트 폴더> <답.json>
답.json (모르는 값은 빼면 기본값):
{
 "name": "행사·영상 이름",
 "sources": [{"file": "v/본편1.MP4", "label": "1부", "id": "A", "color": "slog3"}],   // id·color 는 빼면 자동(probe 결과)
 "reference": "레퍼런스/완성본.mp4",       // 참고만 적어 둔다(배치는 style 로)
 "style": "wide" | "square" | {titleY: .., ...},   // 화면 배치. 레퍼런스에서 잰 값이면 사전으로
 "logo": "로고.png" | "이름" | null,        // 파일이면 작업/logo.png 로 복사. "이름" 은 assets/logos/이름.png
 "show_en": true,                           // 영어 자막
 "language": "ko", "prompt": "행사 이름, 출연자 이름·소속, 자주 나오는 낱말",
 "device": "cpu" | "cuda", "low_priority": true,
 "default_look": "refwarm",
 "goal": "릴스 몇 개, 길이, 꼭 넣을 장면 등 사용자가 말한 목표(작업기록.md 에 적힌다)",
 "people": "출연자·진행자 메모"
}
- 다시 돌리면 config.json 만 고친다(준 값만 바꿈). project.json·CLAUDE.md·작업기록.md 는 이미 있으면 건드리지 않는다.
- 원본 id 는 파일 이름에서 만든다(영문·숫자·한글·_-). 겹치면 번호를 붙인다.
"""
import json, os, re, shutil, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import KIT, STYLE_PRESETS, WORK_DIR, read_json, register, utf8, write_json   # noqa: E402
from probe import probe   # noqa: E402

MARK = "<!-- reels-editor -->"


def make_id(file, used):
    base = os.path.splitext(os.path.basename(file))[0]
    m = re.search(r"(C\d{3,5}|[A-Z]{2,4}_?\d{3,5})$", base)          # 카메라 파일 번호(C0740, MVI_1234)는 그대로
    sid = m.group(1) if m else re.sub(r"[^0-9A-Za-z가-힣_-]+", "_", base).strip("_")[-24:] or "V"
    k, out = 2, sid
    while out in used: out = f"{sid}_{k}"; k += 1
    used.add(out); return out


def pick_fps(srcs):
    """완성본 초당 프레임: 본편과 같게, 31 넘으면 절반(59.94 -> 29.97)."""
    f = srcs[0].get("fps") or "30000/1001"
    a, _, b = f.partition("/"); n = float(a) / float(b or 1)
    if n > 31: return f"{a}/{int(b or 1) * 2}"
    return f


CLAUDE_TMPL = """{mark}
# {name} · 릴스 편집 프로젝트

릴스 편집기(reels-editor)로 만드는 프로젝트다. 도구와 절차는 `{kit}` 에 있다(이 폴더에 복사하지 않는다).
**시작할 때는 `작업기록.md` 를 먼저 읽고 '현재 상태'부터 이어간다. 단계마다 `작업기록.md` 를 고친다.**

## "편집 시작"
이 폴더에서 "편집 시작"이라고 하면 `{kit}/docs/이어서.md` 순서대로 이 프로젝트를 이어서 한다. `작업기록.md` 에 '만드는 법'이 있으면(편집기 밖에서 만든 결과물) 그 방법이 먼저다.

## 자동 저장
일할 때마다(사용자 요청 하나를 마칠 때마다) `작업기록.md` 의 '현재 상태'·'기록'을 고친다. 편집기 밖에서 스크립트·설정을 만들었으면 `작업/` 에 두고 '만드는 법'(파일 위치, 다시 만드는 명령)을 적는다. 터미널을 닫아도 "편집 시작"만으로 이어서 할 수 있어야 한다.

## 폴더
- `작업/config.json`: 원본 목록·색·받아쓰기 설정. `작업/project.json`: **편집 내용 전부**(릴스, 클립, 자막, 색, 화면 배치). 편집기가 자동 저장하고 `작업/backup/` 에 사본을 둔다.
- `작업/audio`, `작업/transcript`(받아쓰기 json + 줄번호 txt), `작업/proxy`(편집기용 저해상도), `작업/peaks`(파형), `작업/drafts`(초안 spec·자막 수정본)
- `{out}/`: 내보낸 릴스 mp4 와 `보기.html`
- 편집기: `편집기열기.bat` 더블클릭 또는 `python "{kit}/editor/server.py" .`

## 규칙
- 원본 파일은 건드리지 않는다. 편집 결과는 `작업/project.json` 하나에 모은다.
- {gpu}
- ffmpeg 를 끌 때는 이 프로젝트 것만 골라서 끈다(`taskkill /IM ffmpeg.exe` 처럼 전체 종료 금지).
- `build_drafts.py` 는 사용자가 편집기에서 고친 릴스를 덮어쓴다. 이미 고친 릴스에는 `--force` 를 쓰지 않는다.
"""

LOG_TMPL = """# {name} · 작업기록

## 목표
{goal}

## 재료
{materials}
{people}
## 현재 상태
- [ ] 준비: 오디오 추출 · 받아쓰기 · 프록시
- [ ] 화면 배치·색감 확정
- [ ] 릴스 후보 고르기 → 초안
- [ ] 자막 다듬기 + 영어
- [ ] 사용자 확인 → 내보내기

## 만드는 법
(편집기로 내보내면 비워 둔다. 편집기 밖에서 스크립트로 만든 결과물이 있으면 파일 위치와 다시 만드는 명령을 적는다.)

## 기록
- {date} 프로젝트 시작.
"""

BAT = """@echo off
chcp 65001 >nul
cd /d "%~dp0"
set KIT=%REELS_EDITOR%
if "%KIT%"=="" set KIT={kit}
python "%KIT%\\editor\\server.py" "%~dp0." --open
pause
"""


def main():
    utf8()
    if len(sys.argv) < 3: raise SystemExit("사용: python tools/init_project.py <프로젝트 폴더> <답.json>")
    root = os.path.abspath(sys.argv[1]); A = read_json(sys.argv[2])
    if A is None: raise SystemExit("답 파일을 읽지 못했습니다: " + sys.argv[2])
    work = os.path.join(root, WORK_DIR); os.makedirs(work, exist_ok=True)
    cpath = os.path.join(work, "config.json")
    cfg = read_json(cpath, {}) or {}
    new = not cfg
    cfg.setdefault("version", 1)
    cfg["name"] = A.get("name") or cfg.get("name") or os.path.basename(root)

    if "sources" in A:
        old = {s["file"]: s for s in cfg.get("sources", [])}
        used, srcs = set(), []
        for s in A["sources"]:
            s = {"file": s} if isinstance(s, str) else dict(s)
            s["file"] = s["file"].replace("\\", "/")
            full = s["file"] if os.path.isabs(s["file"]) else os.path.join(root, s["file"])
            if not os.path.isfile(full): raise SystemExit("원본이 없습니다: " + full)
            info = probe(full)
            if not info: raise SystemExit("영상으로 읽지 못했습니다: " + full)
            prev = old.get(s["file"], {})
            sid = s.get("id") or prev.get("id")
            if sid: used.add(sid)
            else: sid = make_id(s["file"], used)
            color = s.get("color") or prev.get("color") or info["color"]
            if color == "log?":
                print(f"주의: {s['file']} 은 로그 촬영 같지만 종류를 모릅니다({info['color_note']}). 색을 none 으로 두니, 맞는 LUT(.cube)를 정해 color 에 적으세요.")
                color = "none"
            if not info["audio"]: print(f"주의: {s['file']} 에 소리가 없습니다. 받아쓰기·내보내기를 할 수 없습니다.")
            srcs.append({"id": sid, "file": s["file"], "label": s.get("label") or prev.get("label") or "", "w": info["w"], "h": info["h"],
                         "fps": info["fps"], "duration": info["duration"], "color": color})
            for k in ("language", "prompt", "audio_fix"):          # 원본별 받아쓰기 언어·용어(선택)
                if s.get(k) or prev.get(k): srcs[-1][k] = s.get(k) or prev.get(k)
        cfg["sources"] = srcs
        cfg["fps"] = A.get("fps") or cfg.get("fps") or pick_fps(srcs)
    if not cfg.get("sources"): raise SystemExit("sources(본편 영상)가 하나는 있어야 합니다.")

    # 스타일 프리셋(save_preset.py 로 저장): A["preset"] 이름, 없으면 presets/default.txt. "none" 이면 안 씀. 새 프로젝트에만 기본값으로 넣는다.
    PS = None; pdir = os.path.join(KIT, "templates", "presets")
    pname = A.get("preset") or (open(os.path.join(pdir, "default.txt"), encoding="utf-8").read().strip() if new and os.path.isfile(os.path.join(pdir, "default.txt")) else None)
    if pname and pname != "none":
        PS = read_json(os.path.join(pdir, pname, "preset.json"))
        if PS is None: raise SystemExit("스타일 프리셋이 없습니다: " + pname)
        print(f"스타일 프리셋: {pname} — {PS.get('desc', '')}")
        cfg["preset"] = pname
        for k in ("default_look", "reel_look", "audio", "export", "theme", "framing", "tighten", "audio_xfade"):
            if k in PS and k not in A and (new or A.get("preset")): cfg[k] = PS[k]
        if "style" not in A and (new or A.get("preset")) and PS.get("style"): A = dict(A, style=dict(PS["style"]))
        if "logo" not in A and new and PS.get("logo"): A = dict(A, logo=os.path.join(pdir, pname, PS["logo"]))
    st = A.get("style")
    if st is not None or "style" not in cfg:
        base = dict(STYLE_PRESETS[st] if isinstance(st, str) else STYLE_PRESETS["wide"])
        if isinstance(st, dict): base.update(st)
        cfg["style"] = base
    if "show_en" in A: cfg["style"]["showEn"] = bool(A["show_en"])

    if "logo" in A:
        lg = A["logo"]
        if not lg:
            cfg["logo"] = None; cfg["style"]["logo"] = False
        else:
            src = os.path.join(KIT, "assets", "logos", lg + ".png") if not os.path.splitext(lg)[1] else (lg if os.path.isabs(lg) else os.path.join(root, lg))
            if not os.path.isfile(src): raise SystemExit("로고 파일이 없습니다: " + src)
            from PIL import Image
            im = Image.open(src).convert("RGBA")
            if im.width > 500: im = im.resize((500, round(im.height * 500 / im.width)), Image.LANCZOS)   # 완성본 1080 너비 기준 알맞은 크기
            im.save(os.path.join(work, "logo.png"))
            cfg["logo"] = f"{WORK_DIR}/logo.png"; cfg["style"]["logo"] = True
            if not (isinstance(st, dict) and "logoX" in st): cfg["style"]["logoX"] = round((1080 - im.width) / 2)   # 가로 가운데
    plain = all(s.get("color") == "none" for s in cfg["sources"])      # 일반 색으로 찍은 촬영본은 색을 건드리지 않는 것이 기본
    for k, d in (("language", "ko"), ("prompt", ""), ("device", "cpu"), ("low_priority", True), ("default_look", "base" if plain else "refwarm"),
                 ("out_dir", "완성"), ("port", 8765), ("reference", None), ("whisper_model", "large-v3-turbo"), ("mc_label", "진행자")):
        if k in A: cfg[k] = A[k]
        else: cfg.setdefault(k, d)
    write_json(cpath, cfg)

    ppath = os.path.join(work, "project.json")
    if not os.path.exists(ppath):
        write_json(ppath, {"version": 1, "reels": [], "mcLines": {}, "style": dict(cfg["style"])})
    elif "style" in A or "show_en" in A or "logo" in A:        # 화면 배치를 다시 정했으면 편집 내용에도 반영
        P = read_json(ppath); P["style"] = dict(P.get("style") or {}, **cfg["style"]); write_json(ppath, P)
    for d in ("audio", "transcript", "proxy", "peaks", "drafts", "backup", "ref"): os.makedirs(os.path.join(work, d), exist_ok=True)
    os.makedirs(os.path.join(root, cfg["out_dir"]), exist_ok=True)

    kit = KIT.replace("\\", "/")
    gpu = ("GPU 를 써도 된다(받아쓰기만. 내보내기는 항상 CPU)." if cfg["device"] == "cuda"
           else "**GPU 는 쓰지 않는다. 렌더·받아쓰기 모두 CPU 로.** 느려도 괜찮다.")
    cm = os.path.join(root, "CLAUDE.md")
    block = CLAUDE_TMPL.format(mark=MARK, name=cfg["name"], kit=kit, out=cfg["out_dir"], gpu=gpu)
    if not os.path.exists(cm):
        open(cm, "w", encoding="utf-8").write(block)
    elif MARK not in open(cm, encoding="utf-8").read():
        open(cm, "a", encoding="utf-8").write("\n\n" + block)
    lg = os.path.join(root, "작업기록.md")
    if not os.path.exists(lg):
        mats = "\n".join(f"- `{s['file']}` ({s['id']}{' · ' + s['label'] if s['label'] else ''}): {s['duration'] / 60:.0f}분, {s['w']}x{s['h']}, 색 {s['color']}" for s in cfg["sources"])
        if cfg.get("reference"): mats += f"\n- 레퍼런스: `{cfg['reference']}`"
        people = f"\n## 사람·내용\n{A['people']}\n" if A.get("people") else ""
        open(lg, "w", encoding="utf-8").write(LOG_TMPL.format(name=cfg["name"], goal=A.get("goal") or "(사용자에게 물어 적는다)",
                                                              materials=mats, people=people, date=time.strftime("%m-%d %H:%M")))
    if os.name == "nt":
        open(os.path.join(root, "편집기열기.bat"), "w", encoding="utf-8").write(BAT.format(kit=KIT))
    register(root, cfg["name"])
    print(("프로젝트를 만들었습니다: " if new else "설정을 고쳤습니다: ") + root)
    for s in cfg["sources"]: print(f"  {s['id']}: {s['file']} ({s['duration'] / 60:.1f}분, {s['w']}x{s['h']}, 색 {s['color']})")
    print(f"  완성본 {cfg['fps']}fps · 받아쓰기 {cfg['device']} · 로고 {'있음' if cfg.get('logo') else '없음'} · 영어 자막 {'켬' if cfg['style'].get('showEn') else '끔'}")


if __name__ == "__main__":
    main()
