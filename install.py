"""이 컴퓨터에 릴스 편집기를 등록한다(한 번만. 저장소를 새로 받은 컴퓨터에서).
사용: python install.py
- ~/.claude/skills/reels-editor/SKILL.md 를 놓는다 → Claude Code 가 "새 편집 시작", "편집 시작"을 알아듣는다.
- ~/.claude/CLAUDE.md 에 안내 문단을 넣는다(이미 있으면 그 문단만 새것으로 바꾼다. 다른 내용은 건드리지 않는다).
- ~/.claude/settings.json 에 편집 자동 저장 훅(Stop → tools/autosave_hook.py)을 등록한다.
- 준비물(ffmpeg, 파이썬 꾸러미)을 확인한다.
"""
import json, os, re, shutil, subprocess, sys

KIT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.expanduser("~")
A, B = "<!-- reels-editor:start -->", "<!-- reels-editor:end -->"
BLOCK = f"""{A}
# 릴스 편집 (reels-editor)
- 사용자가 **"새 편집 시작"**이라고 하면: `reels-editor` 스킬을 쓴다. 지금 폴더(촬영본 폴더)를 새 편집 프로젝트로 만든다 — **항상 먼저 어떤 스타일의 편집을 원하는지 묻고**(결과물 모양·분위기·컷 속도·화면 연출), 촬영본·레퍼런스·로고·자막 등을 묻고 받아쓰기·프록시·편집기까지 준비한다.
- 사용자가 **"편집 시작"** 또는 "편집 이어서"라고 하면: `reels-editor` 스킬을 쓴다. 하던 릴스 편집 프로젝트를 찾아 이어서 한다. 단, 지금 폴더의 `CLAUDE.md` 에 그 폴더만의 "편집 시작" 절차가 있으면 그것을 따른다.
- 도구와 절차는 저장소 `keun4jang/reels-editor-public`에 있다. 이 컴퓨터에서는 `{KIT}`. 없으면 그 자리에 `gh repo clone keun4jang/reels-editor-public`, 있으면 `git pull --ff-only` 한 뒤 `docs/새편집시작.md` 또는 `docs/이어서.md` 를 읽고 따른다.
- 편집 과정은 프로젝트 폴더의 `작업기록.md` 에 항상 저장한다(현재 상태·기록·편집기 밖에서 만든 것의 '만드는 법'). 훅 `tools/autosave_hook.py` 가 요청·바뀐 파일을 그때그때 `작업/자동기록.md` 에 적고(중간에 꺼져도 남음) GitHub `keun4jang/New_video_edit` 에 올린다. 그래서 어떤 프로젝트든 "편집 시작"으로 이어서 할 수 있다.
- 프리미어 작업은 "프리미어 시작"(또는 "비디오 시작")이다. "편집 시작"으로 프리미어를 열지 않는다.
{B}"""


def install_hook():
    """Stop 훅: 답을 마칠 때마다 작업기록.md 가 최신인지 확인한다(이미 있으면 그대로)."""
    sp = os.path.join(HOME, ".claude", "settings.json")
    st = json.load(open(sp, encoding="utf-8")) if os.path.exists(sp) else {}
    hook = os.path.join(KIT, "tools", "autosave_hook.py").replace("\\", "/")
    py = "python" if os.name == "nt" else "python3"
    want = [("Stop", None, ""), ("UserPromptSubmit", None, " prompt"),
            ("PostToolUse", "Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit", " tool")]
    added = 0
    for ev, matcher, arg in want:
        groups = st.setdefault("hooks", {}).setdefault(ev, [])
        cmd = f'{py} "{hook}"{arg}'
        if any(h.get("command", "") == cmd for g in groups for h in g.get("hooks", [])): continue
        g = {"hooks": [{"type": "command", "command": cmd, "timeout": 15}]}
        if matcher: g["matcher"] = matcher
        groups.append(g); added += 1
    if not added:
        print("자동 저장 훅은 이미 있습니다."); return
    if os.path.exists(sp): shutil.copy2(sp, sp + ".bak-reels-editor")
    json.dump(st, open(sp, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("자동 저장 훅을 등록했습니다:", sp)


def main():
    try: sys.stdout.reconfigure(encoding="utf-8")
    except Exception: pass
    sk = os.path.join(HOME, ".claude", "skills", "reels-editor")
    os.makedirs(sk, exist_ok=True)
    shutil.copy2(os.path.join(KIT, "skill", "SKILL.md"), os.path.join(sk, "SKILL.md"))
    print("스킬:", os.path.join(sk, "SKILL.md"))
    cm = os.path.join(HOME, ".claude", "CLAUDE.md")
    txt = open(cm, encoding="utf-8").read() if os.path.exists(cm) else ""
    if A in txt and B in txt:
        new = re.sub(re.escape(A) + r".*?" + re.escape(B), lambda m: BLOCK, txt, flags=re.S)
    else:
        new = txt.rstrip("\n") + ("\n\n" if txt.strip() else "") + BLOCK + "\n"
    if new != txt:
        if os.path.exists(cm): shutil.copy2(cm, cm + ".bak-reels-editor")
        open(cm, "w", encoding="utf-8").write(new)
        print("안내 문단을 넣었습니다:", cm)
    else:
        print("안내 문단은 이미 최신입니다:", cm)
    install_hook()
    nv = "C:/Projects/New_video_edit" if os.name == "nt" else os.path.join(HOME, "Projects", "New_video_edit")
    if not os.path.isdir(os.path.join(nv, ".git")):
        r = subprocess.run(["gh", "repo", "clone", "keun4jang/New_video_edit", nv])
        print("기록 보관 저장소:", nv if r.returncode == 0 else "받지 못함(gh 로그인 확인)")
    subprocess.run([sys.executable, os.path.join(KIT, "tools", "setup.py")])
    print('\n끝. 촬영본 폴더에서 Claude 를 열고 "새 편집 시작"이라고 말하면 됩니다.')


if __name__ == "__main__":
    main()
