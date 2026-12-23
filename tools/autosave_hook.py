"""편집 과정 자동 저장 확인 (Claude Code Stop 훅).
install.py 가 ~/.claude/settings.json 의 Stop 훅으로 등록한다. Claude 가 답을 마칠 때마다 돈다.

- 지금 폴더(또는 그 위)가 편집 프로젝트(`작업/config.json` 또는 `작업기록.md` 가 있는 폴더)인지 본다.
- 프로젝트 안의 편집 파일(설정·스크립트·자막·내보낸 영상 등)이 `작업기록.md` 보다 새것이면
  Claude 에게 "작업기록.md 를 먼저 고쳐라"라고 돌려보내 멈추지 못하게 한다(한 번만. 무한 반복 없음).
- 프로젝트를 최근 목록(~/.reels-editor/projects.json)에 올린다 → 다른 폴더에서 "편집 시작"해도 찾는다.
- 기록이 최신이고 지난번 뒤로 바뀌었으면 project_backup.py 를 뒤에서 돌려 비공개 저장소 keun4jang/New_video_edit 에 올린다(영상 제외).
그래서 어떤 프로젝트든 터미널을 닫아도 "편집 시작"으로 이어서 할 수 있다.

중간에 꺼지는 경우(답을 마치기 전에 터미널이 닫힘)를 위해 그때그때 `작업/자동기록.md` 에도 적는다:
- `autosave_hook.py prompt` (UserPromptSubmit): 사용자 요청
- `autosave_hook.py tool` (PostToolUse Bash|PowerShell|Edit|Write|NotebookEdit): 바뀐 파일·돌린 명령, 5분마다 GitHub 백업
- `autosave_hook.py` (Stop): 위 확인 + "[답 마침]" 표시
"편집 시작" 때 마지막 [요청] 뒤에 [답 마침]이 없으면 그 요청 도중에 끊긴 것이다.
"""
import json, os, sys, time

WORK = "작업"
LOG = "작업기록.md"
SKIP_DIRS = {"audio", "proxy", "peaks", "backup", "logs", "fonts", "__pycache__", "ref", "transcript"}
SKIP_FILES = {"project.json", "자동기록.md"}          # 편집기가 스스로 저장하는 파일(사용자가 편집기에서 고친 것)은 이미 저장돼 있다
WATCH_EXT = {".json", ".py", ".ass", ".srt", ".txt", ".md", ".mp4", ".mov", ".bat", ".cube", ".png"}
SLACK = 30                              # 초. 이만큼 이내 차이는 같은 때로 본다


def find_root(d):
    d = os.path.abspath(d)
    while True:
        if os.path.isfile(os.path.join(d, WORK, "config.json")) or os.path.isfile(os.path.join(d, LOG)):
            return d
        up = os.path.dirname(d)
        if up == d: return None
        d = up


def newest_changes(root, since):
    out = []
    for base, dirs, files in os.walk(root):
        rel = os.path.relpath(base, root)
        parts = [] if rel == "." else rel.split(os.sep)
        if parts and (parts[0] != WORK and len(parts) > 1): dirs[:] = []; continue   # 원본 폴더 깊이 들어가지 않는다
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS and not x.startswith(".")]
        for f in files:
            if f == LOG or f in SKIP_FILES or f.endswith(".part"): continue
            if os.path.splitext(f)[1].lower() not in WATCH_EXT: continue
            p = os.path.join(base, f)
            try: m = os.path.getmtime(p)
            except OSError: continue
            if m > since + SLACK: out.append((m, os.path.relpath(p, root)))
    return sorted(out, reverse=True)


def register(root):
    reg_path = os.path.join(os.path.expanduser("~"), ".reels-editor", "projects.json")
    try: reg = json.load(open(reg_path, encoding="utf-8"))
    except Exception: reg = []
    name = os.path.basename(root)
    try: name = json.load(open(os.path.join(root, WORK, "config.json"), encoding="utf-8")).get("name") or name
    except Exception: pass
    reg = [r for r in reg if os.path.normcase(r.get("root", "")) != os.path.normcase(root)]
    reg.insert(0, {"root": root, "name": name, "opened": time.strftime("%Y-%m-%d %H:%M")})
    os.makedirs(os.path.dirname(reg_path), exist_ok=True)
    json.dump(reg[:50], open(reg_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def backup(root, log_mtime, every=0):
    """비공개 저장소(New_video_edit)에 뒤에서 올린다.
    every=0: 지난번 올린 뒤 작업기록.md 가 바뀌었을 때만. every>0: 작업 중 주기 백업(그 초가 지났을 때만)."""
    sp = os.path.join(os.path.expanduser("~"), ".reels-editor", "backup_state.json")
    try: st = json.load(open(sp, encoding="utf-8"))
    except Exception: st = {}
    key = os.path.normcase(root)
    now = time.time()
    if every:
        if now - st.get(key + "|t", 0) < every: return
    else:
        if not log_mtime or st.get(key, 0) >= log_mtime: return
        st[key] = log_mtime
    st[key + "|t"] = now
    os.makedirs(os.path.dirname(sp), exist_ok=True)
    json.dump(st, open(sp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    import subprocess
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "project_backup.py")
    logf = open(os.path.join(os.path.expanduser("~"), ".reels-editor", "backup.log"), "a", encoding="utf-8")
    flags = 0x00000008 | 0x00000200 if os.name == "nt" else 0          # DETACHED_PROCESS | NEW_PROCESS_GROUP
    subprocess.Popen([sys.executable, script, root], stdout=logf, stderr=logf, stdin=subprocess.DEVNULL,
                     creationflags=flags, start_new_session=(os.name != "nt"))


AUTO = "자동기록.md"          # 작업/자동기록.md: 요청·바뀐 파일·명령을 그때그때 적는 기계 기록(중간에 꺼져도 남는다)


def auto_log(root, line):
    p = os.path.join(root, WORK, AUTO)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    new = not os.path.isfile(p)
    with open(p, "a", encoding="utf-8") as f:
        if new: f.write("# 자동기록 (훅이 적음. 중간에 끊겼을 때 무엇을 하던 중이었는지 보는 용도)\n\n")
        f.write(f"- {time.strftime('%m-%d %H:%M:%S')} {line}\n")


def short(t, n):
    t = " ".join(str(t).split())
    return t if len(t) <= n else t[:n] + "…"


def on_prompt(data, root):
    auto_log(root, "[요청] " + short(data.get("prompt", ""), 400))


def on_tool(data, root):
    ti = data.get("tool_input") or {}
    tool = data.get("tool_name", "")
    fp = ti.get("file_path") or ti.get("notebook_path")
    if fp:
        r = find_root(os.path.dirname(fp))
        if r: root = r
        try: rel = os.path.relpath(fp, root)
        except ValueError: rel = fp
        if rel.startswith(".."): rel = fp
        if os.path.basename(fp) == AUTO: return
        auto_log(root, f"[{tool}] {rel}")
    elif tool in ("Bash", "PowerShell"):
        auto_log(root, f"[명령] {short(ti.get('description') or ti.get('command', ''), 160)}")
    else:
        return
    backup(root, 0, every=300)                     # 작업 중에도 5분마다 GitHub 에 올린다


HOME_DIR = os.path.join(os.path.expanduser("~"), ".reels-editor")


def known_roots():
    try: return [r["root"] for r in json.load(open(os.path.join(HOME_DIR, "projects.json"), encoding="utf-8")) if os.path.isdir(r.get("root", ""))]
    except Exception: return []


def root_in_text(text):
    """명령에 등록된 프로젝트 경로가 들어 있으면 그 프로젝트(다른 폴더에서 Claude 를 열고 절대 경로로 작업할 때)."""
    t = str(text or "").replace("\\\\", "/").replace("\\", "/").lower()
    for r in known_roots():
        if r.replace("\\", "/").lower().rstrip("/") in t: return r
    return None


def session_root(sid, root=None):
    """세션마다 마지막으로 작업한 프로젝트를 기억한다(요청·답 마침 기록도 그 프로젝트에 남게)."""
    p = os.path.join(HOME_DIR, "session_roots.json")
    try: m = json.load(open(p, encoding="utf-8"))
    except Exception: m = {}
    if root is None: return m.get(sid) if sid else None
    if sid and m.get(sid) != root:
        m[sid] = root; m = dict(list(m.items())[-200:])
        os.makedirs(HOME_DIR, exist_ok=True); json.dump(m, open(p, "w", encoding="utf-8"), ensure_ascii=False)


def main():
    try: data = json.load(sys.stdin)
    except Exception: data = {}
    ev = sys.argv[1] if len(sys.argv) > 1 else "stop"
    cwd = data.get("cwd") or os.getcwd()
    sid = data.get("session_id")
    root = find_root(cwd)
    if ev == "tool":
        ti = data.get("tool_input") or {}
        fp = ti.get("file_path") or ti.get("notebook_path")
        if not root and fp: root = find_root(os.path.dirname(fp))
        if not root: root = root_in_text(ti.get("command"))
        if not root: root = session_root(sid)
        if root: session_root(sid, root); on_tool(data, root)
        return
    if not root: root = session_root(sid) or root_in_text(data.get("prompt"))
    if root and ev == "prompt": session_root(sid, root)
    if not root: return
    if ev == "prompt":
        on_prompt(data, root); return
    if data.get("stop_hook_active"): return          # 이미 한 번 돌려보냈다
    try: register(root)
    except Exception: pass
    log = os.path.join(root, LOG)
    since = os.path.getmtime(log) if os.path.isfile(log) else 0
    ch = newest_changes(root, since)
    if not ch:
        auto_log(root, "[답 마침] 작업기록.md 최신")
        backup(root, since); return
    files = ", ".join(r for _, r in ch[:6]) + (" 외" if len(ch) > 6 else "")
    reason = (f"[편집 자동 저장] 이 편집 프로젝트({root})에서 바뀐 파일({files})이 `{LOG}` 보다 새것입니다. "
              f"멈추기 전에 `{LOG}` 를 고치세요: '현재 상태'(무엇이 끝났고 사용자 확인을 기다리는 것, 다음 할 일), "
              "'기록'(오늘 한 일 한 줄), 그리고 편집기 밖에서 만든 스크립트·설정이 있으면 '만드는 법'(파일 위치와 다시 만드는 명령). "
              "다음에 터미널을 새로 열고 '편집 시작'만 해도 이어서 할 수 있게 적습니다. 사용자에게 따로 알릴 필요는 없습니다.")
    print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False))


if __name__ == "__main__":
    try: sys.stdout.reconfigure(encoding="utf-8")
    except Exception: pass
    main()
