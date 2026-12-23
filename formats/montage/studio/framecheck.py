"""완성 영상을 프레임 단위로 훑어 튀는 곳을 찾는다.
- 깜빡임: 화면(칸)이 바뀐 뒤 1~2프레임 만에 또 바뀜(사이에 다른 그림이 잠깐 낌)
- 검은 프레임: 칸/화면이 거의 검정
python studio/framecheck.py r3   (완성/0N_*.mp4, 없으면 미리보기)"""
import glob, json, os, subprocess, sys
import numpy as np
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P = json.load(open("project.json", encoding="utf-8"))
for rid in sys.argv[1:] or [r["id"] for r in P["reels"]]:
    r = [x for x in P["reels"] if x["id"] == rid][0]; n = rid[1:]
    fs = sorted((f for f in glob.glob(f"../완성/**/0{n}_*.mp4", recursive=True) if not f.endswith(".rendering.mp4")), key=os.path.getmtime)[-1:] or sorted(glob.glob(f"../완성/미리보기_{n}_*.mp4"))
    f = fs[0]; W, H = (480, 270) if r["w"] > r["h"] else (270, 480)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-vf", f"scale={W}:{H}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(np.float32); N = len(fr)
    regions = {"화면": (0, 0, W, H)}
    if r.get("grid"):
        g = r["grid"]; xs = [round(c * W) for c in g["cols"]]; ys = [round(v * H) for v in g["rows"]]
        regions = {f"칸{i}{j}": (xs[j] + 4, ys[i] + 4, xs[j + 1] - 4, ys[i + 1] - 4) for i in range(3) for j in range(3)}
    bad = []
    for name, (x0, y0, x1, y1) in regions.items():
        c = fr[:, y0:y1, x0:x1]
        d = np.abs(np.diff(c, axis=0)).mean((1, 2, 3))
        ch = [i + 1 for i in range(N - 1) if d[i] > 14]
        for a, b in zip(ch, ch[1:]):
            if b - a <= 2: bad.append(f"{name} 깜빡임 {a / 30:.2f}s(프레임 {a}~{b - 1})")
        m = c.mean((1, 2, 3)); blk = [i for i in range(N) if m[i] < 5]
        if blk: bad.append(f"{name} 검은 프레임 {len(blk)}개 (처음 {blk[0] / 30:.2f}s)")
    print(f"{rid} {os.path.basename(f)} {N}프레임:", "이상 없음" if not bad else "")
    for b in bad: print("  -", b)
