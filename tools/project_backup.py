"""편집 프로젝트 기록을 비공개 저장소(keun4jang/New_video_edit)에 올린다. 영상·오디오는 올리지 않는다.
사용: python tools/project_backup.py <프로젝트 폴더>      (autosave_hook 이 기록이 최신일 때 뒤에서 자동으로 돌린다)
- 저장소 위치: ~/.reels-editor/backup.json 의 "repo"(기본 Windows C:/Projects/New_video_edit, Mac·Linux ~/Projects/New_video_edit). 없으면 clone.
- 올리는 것: 작업기록.md, CLAUDE.md, 편집기열기.bat, 작업/ 안의 json·py·ass·srt·txt·md·cube, 작업/transcript, 작업/drafts
- 안 올리는 것: 영상·오디오·그림, 작업/audio·proxy·peaks·backup·logs·fonts·ref
- 저장소 안 위치: projects/<프로젝트 폴더 이름>/
"""
import json, os, shutil, subprocess, sys, time

HOME = os.path.expanduser("~")
CFG = os.path.join(HOME, ".reels-editor", "backup.json")
REMOTE = "keun4jang/New_video_edit"
NOREPLY = "280700904+keun4jang@users.noreply.github.com"
DEFAULT = "C:/Projects/New_video_edit" if os.name == "nt" else os.path.join(HOME, "Projects", "New_video_edit")
TOP_FILES = {"작업기록.md", "CLAUDE.md", "편집기열기.bat"}
EXT = {".json", ".py", ".ass", ".srt", ".txt", ".md", ".cube", ".vtt"}
SKIP = {"audio", "proxy", "peaks", "backup", "logs", "fonts", "ref", "__pycache__"}
MAX = 20 * 1024 * 1024


def git(repo, *a, check=True):
    return subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True, encoding="utf-8", errors="replace", check=check)


def main():
    root = os.path.abspath(sys.argv[1])
    try: repo = json.load(open(CFG, encoding="utf-8")).get("repo") or DEFAULT
    except Exception: repo = DEFAULT
    if not os.path.isdir(os.path.join(repo, ".git")):
        r = subprocess.run(["gh", "repo", "clone", REMOTE, repo], capture_output=True, text=True)
        if r.returncode: print("저장소를 받지 못했습니다:", r.stderr.strip()); return 1
    if not git(repo, "config", "user.email", check=False).stdout.strip():      # 비공개 메일 보호(GH007) 때문에 noreply 메일로 커밋
        git(repo, "config", "user.email", NOREPLY); git(repo, "config", "user.name", "keun4jang")
    git(repo, "pull", "--rebase", "--autostash", "-q", check=False)
    name = os.path.basename(root.rstrip("\\/"))
    dst = os.path.join(repo, "projects", name)
    if os.path.isdir(dst): shutil.rmtree(dst)
    n = 0
    for f in TOP_FILES:
        p = os.path.join(root, f)
        if os.path.isfile(p):
            os.makedirs(dst, exist_ok=True); shutil.copy2(p, dst); n += 1
    work = os.path.join(root, "작업")
    for base, dirs, files in os.walk(work):
        dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith(".")]
        for f in files:
            p = os.path.join(base, f)
            if os.path.splitext(f)[1].lower() not in EXT or f.endswith(".part") or os.path.getsize(p) > MAX: continue
            q = os.path.join(dst, os.path.relpath(p, root)); os.makedirs(os.path.dirname(q), exist_ok=True)
            shutil.copy2(p, q); n += 1
    meta = {"source_folder": root, "computer": os.environ.get("COMPUTERNAME") or os.uname().nodename, "synced": time.strftime("%Y-%m-%d %H:%M")}
    os.makedirs(dst, exist_ok=True)
    json.dump(meta, open(os.path.join(dst, "_원본위치.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    git(repo, "add", "-A", "projects/" + name)
    if not git(repo, "status", "--porcelain", "projects/" + name, check=False).stdout.strip():
        print("바뀐 것 없음"); return 0
    git(repo, "commit", "-q", "-m", f"{name}: 작업기록 자동 저장 {meta['synced']}")
    r = git(repo, "push", "-q", "-u", "origin", "HEAD", check=False)
    print(f"올림: {name} ({n}개 파일)" if r.returncode == 0 else "push 실패: " + r.stderr.strip())
    return r.returncode


if __name__ == "__main__":
    try: sys.stdout.reconfigure(encoding="utf-8")
    except Exception: pass
    sys.exit(main())
