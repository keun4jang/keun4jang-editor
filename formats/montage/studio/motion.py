"""촬영본마다 카메라 움직임(화면 전체가 밀리는 양)을 잰다 → 작업/motion.json
{id: {"fps": 10, "shift": [프레임 사이 이동량(px, 가로 192 기준), ...]}}
사람이 움직이는 것은 작게, 카메라가 패닝·흔들리면 크게 나온다(위상 상관으로 전체 이동만 잼).
python studio/motion.py
"""
import json, os, subprocess
import numpy as np
import cv2

W = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(W)
FPS = 10
src = json.load(open("sources.json", encoding="utf-8"))
out = json.load(open("motion.json")) if os.path.exists("motion.json") else {}
win = None
for sid, s in src.items():
    if sid in out:
        continue
    w, h = (192, 108) if s["orient"] == "h" else (108, 192)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", s["proxy"], "-vf", f"fps={FPS},scale={w}:{h}",
                          "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, h, w).astype(np.float32)
    if win is None or win.shape != (h, w):
        win = cv2.createHanningWindow((w, h), cv2.CV_32F)
    sh = [0.0]
    for i in range(1, len(fr)):
        (dx, dy), _ = cv2.phaseCorrelate(fr[i - 1], fr[i], win)
        sh.append(round(float(np.hypot(dx, dy)), 3))
    out[sid] = {"fps": FPS, "shift": sh}
    print(sid, "mean", round(float(np.mean(sh)), 3), "p90", round(float(np.percentile(sh, 90)), 3), flush=True)
    json.dump(out, open("motion.json", "w"))
print("MOTION_DONE")
