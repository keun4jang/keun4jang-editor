"""이 편집기(몽타주 스튜디오)를 '편집 포맷'으로 저장소에 저장한다.
편집기에 좋은 기능이 생길 때마다 다시 돌리면 저장소의 포맷이 최신이 된다.

python studio/save_format.py [저장소 폴더]     (작업 폴더에서. 기본 C:/Projects/reels-editor)

올리는 것: studio/ 의 코드(편집기 서버·화면·렌더·색 공식·도구), fonts/ 의 공개 글꼴.
올리지 않는 것: 영상·소리·사진, project.json 등 프로젝트 내용, delivery.json(내 드라이브 경로),
               sfx/(효과음 파일은 출처마다 사용 조건이 다름), lut/(소니 LUT 는 소니에서 직접 받는다), ms.ttf.
복사만 한다. 커밋·푸시는 따로(git add formats && git commit && git push).
"""
import os, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
W = os.path.dirname(HERE)
repo = sys.argv[1] if len(sys.argv) > 1 else "C:/Projects/reels-editor"
dest = os.path.join(repo, "formats", "montage")
if not os.path.isdir(os.path.join(repo, ".git")):
    sys.exit(f"저장소가 없어요: {repo}")

CODE_EXT = (".py", ".js", ".html", ".css", ".json")
SKIP_FONTS = {"ms.ttf"}
copied = []


def put(src, rel):
    dst = os.path.join(dest, rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy2(src, dst)
    copied.append(rel.replace("\\", "/"))


# 예전에 저장한 코드는 지우고 새로(지워진 파일이 남지 않게). README·예시는 건드리지 않는다.
for sub in ("studio", "fonts"):
    shutil.rmtree(os.path.join(dest, sub), ignore_errors=True)

for root, dirs, files in os.walk(HERE):
    dirs[:] = [d for d in dirs if d != "__pycache__"]
    for f in files:
        if f.endswith(CODE_EXT):
            p = os.path.join(root, f)
            put(p, os.path.join("studio", os.path.relpath(p, HERE)))

for f in sorted(os.listdir(os.path.join(W, "fonts"))):
    if f.lower().endswith((".ttf", ".otf")) and f not in SKIP_FONTS:
        put(os.path.join(W, "fonts", f), os.path.join("fonts", f))

# 안전 확인: 올리는 코드에 내 컴퓨터 경로가 섞이지 않았는지
bad = []
for rel in copied:
    if rel.endswith(CODE_EXT):
        t = open(os.path.join(dest, rel), encoding="utf-8", errors="ignore").read()
        for word in ("내 드라이브", "C:\\Users", "C:/Users"):
            if word in t and not rel.endswith("save_format.py"):
                bad.append(f"{rel}: '{word}'")
open(os.path.join(dest, "저장시각.txt"), "w", encoding="utf-8").write(time.strftime("%Y-%m-%d %H:%M") + "\n")
print(f"{len(copied)}개 파일 → {dest}")
if bad:
    print("확인 필요(개인 경로가 들어 있음):")
    for b in bad:
        print("  ", b)
    sys.exit(2)
