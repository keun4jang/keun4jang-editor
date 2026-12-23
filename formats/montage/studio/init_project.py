"""처음 한 번: 촬영본 목록(sources.json)과 5편 초안(project.json)을 만든다.
project.json 이 이미 있으면 sources.json 만 새로 만든다(편집 내용 보호). --force 로 덮어쓰기(백업 후).
python studio/init_project.py [--force]   (작업 폴더에서)
"""
import json, os, subprocess, sys, glob, shutil, time, uuid

W = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # 작업/
os.chdir(W)


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True).stdout.strip()
    return float(out)


sources = {}
for orient, folder in (("h", "가로"), ("v", "세로")):
    for f in sorted(glob.glob(f"../v/{folder}/*.MP4")):
        base = os.path.splitext(os.path.basename(f))[0]
        sid = base[-4:]
        w, h = (1920, 1080) if orient == "h" else (1080, 1920)
        sources[sid] = {"path": f.replace("\\", "/"), "proxy": f"proxy/{base}.mp4", "thumb": f"thumbs/{sid}.jpg",
                        "w": w, "h": h, "dur": round(probe(f), 3), "orient": orient}
json.dump(sources, open("sources.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("sources", len(sources))

if os.path.exists("project.json") and "--force" not in sys.argv:
    print("project.json 있음 - 그대로 둠")
    sys.exit()
if os.path.exists("project.json"):
    os.makedirs("backup", exist_ok=True)
    shutil.copy("project.json", f"backup/project_before_init_{time.strftime('%Y%m%d_%H%M%S')}.json")


def uid():
    return uuid.uuid4().hex[:8]


def shots(cuts, picks):
    out = []
    for i, p in enumerate(picks):
        src, tin = p[0], p[1]
        x = p[2] if len(p) > 2 else 0.5
        out.append({"uid": uid(), "t0": cuts[i], "t1": cuts[i + 1], "src": src, "in": tin,
                    "x": x, "y": 0.5, "zoom": 1.0, "color": {}, "stab": False, "vol": 1.0})
    return out


def text(t, t0, t1, font, size, x, y, lane=0, color="#ffffff", lh=1.18, shadow=0.35, fade=0.0):
    return {"uid": uid(), "text": t, "t0": t0, "t1": t1, "font": font, "size": size, "x": x, "y": y,
            "color": color, "lineH": lh, "shadow": shadow, "fade": fade, "lane": lane}


NB, NR, NH, NEB = "NanumSquareNeo-cBd.ttf", "NanumSquareNeo-bRg.ttf", "NanumSquareNeo-eHv.ttf", "NanumSquareNeo-dEb.ttf"
PF, MONO = "PlayfairDisplay-Regular.ttf", "IBMPlexMono-Medium.ttf"

reels = []

# ① The Art of Gathering
c1 = [0, 4.71, 6.63, 8.34, 10.09, 11.76, 13.47, 15.14, 16.85, 18.519]
reels.append({"id": "r1", "name": "① The Art of Gathering", "w": 1920, "h": 1080, "dur": 18.519,
              "ref": "refaudio/ref1.mp4", "audio": "ref", "color": {},
              "shots": shots(c1, [("0953", 3), ("0913", 4), ("0911", 3), ("0912", 4), ("0958", 4),
                                  ("0937", 3), ("0962", 5), ("0938", 3), ("0964", 3)]),
              "texts": [text("the", 0, 4.71, NB, 40, 0.396, 0.4035, 0),
                        text("art", 1.25, 4.71, NB, 40, 0.505, 0.4035, 1),
                        text("of", 2.25, 4.71, NB, 40, 0.608, 0.4035, 2),
                        text("Gathering", 3.5, 4.71, PF, 148, 0.5, 0.543, 3)]})

# ② without trending audio
c2 = [0, 2.13, 4.23, 5.23, 6.32, 8.22, 10.78, 13.28, 16.53, 20.38, 22.47, 25.22, 29.667]
reels.append({"id": "r2", "name": "② without trending audio", "w": 1080, "h": 1920, "dur": 29.667,
              "ref": "refaudio/ref2.mp4", "audio": "clips", "color": {},
              "shots": shots(c2, [("0914", 4), ("0924", 3), ("0899", 3), ("0908", 3), ("0906", 3), ("0901", 8),
                                  ("0929", 3, 0.55), ("0940", 2.6, 0.6), ("0932", 1), ("0943", 3.5, 0.55),
                                  ("0941", 3, 0.55), ("0946", 6)]),
              "texts": [text("our morning club without trending audio", 0, 29.667, NR, 38, 0.5, 0.492,
                             shadow=0.3)]})

# ③ coffee chat (3x3 그리드, 칸 타이밍은 레퍼런스에서 잰 값)
grid_t = json.load(open("refmeasure/grid_timing.json"))
pool = [("0908", 3), ("0906", 4), ("0922", 3), ("0943", 2), ("0932", 1), ("0940", 0), ("0941", 2), ("0910", 2),
        ("0907", 2), ("0945", 2), ("0939", 1), ("0948", 3), ("0949", 2), ("0931", 4), ("0944", 2), ("0923", 2),
        ("0909", 14), ("0947", 4), ("0928", 3), ("0950", 1), ("0936", 5), ("0937", 2), ("0938", 2), ("0959", 3),
        ("0958", 2), ("0962", 3), ("0900", 3), ("0929", 2)]
items, k = [], 0
for cell, segs in sorted(grid_t.items()):
    for s in segs:
        src, tin = pool[k % len(pool)]
        k += 1
        items.append({"uid": uid(), "cell": cell, "t0": s[0], "t1": s[1], "src": src, "in": tin,
                      "x": 0.5, "y": 0.5, "zoom": 1.0, "color": {}, "stab": False, "vol": 1.0})
reels.append({"id": "r3", "name": "③ coffee chat", "w": 1920, "h": 1080, "dur": 9.009,
              "ref": "refaudio/ref3.mp4", "audio": "ref", "color": {},
              "shots": shots([0, 9.009], [("0953", 2)]),
              "grid": {"cols": [0, 0.3076, 0.6912, 1], "rows": [0, 0.3222, 0.6602, 1], "line": 6,
                       "lineColor": "#0b0b0b", "items": items},
              "texts": [text("coffee\nchat", 0, 9.009, NH, 172, 0.5, 0.4676, 0, color="#f1ead9", lh=0.9, shadow=0.2),
                        text("SEOUL MORNING COFFEE CLUB", 0, 9.009, MONO, 36, 0.5, 0.692, 1, color="#f1ead9",
                             shadow=0.2)]})

# ④ 카피 테스트
reels.append({"id": "r4", "name": "④ 카피 테스트", "w": 1080, "h": 1920, "dur": 6.593,
              "ref": "refaudio/ref4.mp4", "audio": "ref", "color": {},
              "shots": shots([0, 6.593], [("0935", 30)]),
              "texts": [text("As you get older, you really just want\nto be surrounded by good people.\n"
                             "People that are good for you, good\nto you, and good for your soul.",
                             0, 6.593, NB, 31, 0.5, 0.428, lh=1.2, shadow=0.45)]})

# ⑤ 사람들 & 세계관 (한 줄씩, 한글+영문)
c5 = [0, 6.91, 9.28, 13.45, 15.12, 17.05, 19.42, 22.36]
subs = [(0.00, "자연스럽게 이런 걸 갖춘 사람이 좋아요", "I love people who just naturally have"),
        (1.68, "도덕성", "morals"), (2.42, "예의", "manners"), (3.26, "자기 성찰", "self-awareness"),
        (4.28, "상식", "common sense"), (5.30, "그리고 타인을 향한 배려", "and consideration for others"),
        (7.12, "누가 말해주지 않아도", "The kind who don't need to be told"),
        (8.46, "다정할 줄 아는 사람", "how to be kind"),
        (9.44, "세상을 부드럽게 지나가는 사람", "Who move through the world gently"),
        (11.00, "누구에게도 짐을 지우지 않고", "without making it everyone else's problem"),
        (13.52, "말하기 전에 생각하는 사람", "Who think before they speak"),
        (15.30, "셈하지 않고 마음 쓰는 사람", "Who care without keeping score"),
        (17.30, "자신의 선함을 떠벌리지 않는 사람", "They don't make noise about their goodness"),
        (19.62, "그저, 그런 사람들", "They simply are")]
t5 = []
for i, (t0, ko, en) in enumerate(subs):
    t1 = subs[i + 1][0] if i + 1 < len(subs) else 22.36
    t5.append(text(ko, t0, t1, NB, 46, 0.5, 0.5, 0, shadow=0.55))
    t5.append(text(en, t0, t1, NR, 34, 0.5, 0.532, 1, shadow=0.55))
reels.append({"id": "r5", "name": "⑤ 사람들 & 세계관", "w": 1080, "h": 1920, "dur": 22.36,
              "ref": "refaudio/ref5.mp4", "audio": "ref", "color": {},
              "shots": shots(c5, [("0926", 5), ("0932", 0.5), ("0950", 0.5), ("0941", 2, 0.55), ("0947", 1),
                                  ("0946", 8), ("0961", 6)]),
              "texts": t5})

project = {"version": 1, "title": "릴스 5편 예시", "fps": 30, "color": {},
           "fonts": {"나눔스퀘어네오 Light": "NanumSquareNeo-aLt.ttf", "나눔스퀘어네오 Regular": NR,
                     "나눔스퀘어네오 Bold": NB, "나눔스퀘어네오 ExtraBold": NEB, "나눔스퀘어네오 Heavy": NH,
                     "나눔고딕 Regular": "NanumGothic-Regular.ttf", "나눔고딕 Bold": "NanumGothic-Bold.ttf",
                     "나눔고딕 ExtraBold": "NanumGothic-ExtraBold.ttf",
                     "Playfair Display": PF, "Playfair Display Italic": "PlayfairDisplay-Italic.ttf",
                     "IBM Plex Mono": MONO, "Montserrat Medium": "Montserrat-Medium.ttf"},
           "reels": reels}
json.dump(project, open("project.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("project.json 만듦", [r["id"] for r in reels])
