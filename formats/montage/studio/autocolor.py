"""자동 색 맞춤: 소니 LUT 를 입힌 화면을 보고 컷마다 밝기·화이트밸런스를 맞춘 뒤 골든 톤을 얹는다.
컷(shot/칸)의 color 에 exposure·temp·tint 를 넣는다. python studio/autocolor.py [r1 ...]"""
import json, os, subprocess, sys
import numpy as np
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, "studio"); import look
src = json.load(open("sources.json", encoding="utf-8")); P = json.load(open("project.json", encoding="utf-8"))
TARGET = 0.24   # LUT 뒤 평균 밝기 목표(어둡게 찍힌 컷을 무리하게 올리지 않음: 노이즈)
cache = {}

def frames(sid, t0, seg):
    out = []
    for k in range(4):
        t = t0 + seg * (k + 0.5) / 4
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", src[sid]["path"], "-frames:v", "1", "-vf",
                              "scale=160:-2:in_color_matrix=bt709,format=rgb48le", "-f", "rawvideo", "-"], capture_output=True).stdout
        w = 160; a = np.frombuffer(raw, np.uint16); h = a.size // 3 // w
        out.append(a[:w * h * 3].reshape(h, w, 3) / 65535)
    return np.concatenate([f.reshape(-1, 3) for f in out])

def auto(it):
    seg = (it["t1"] - it["t0"]) * (it.get("speed") or 1)
    key = (it["src"], round(it["in"], 1))
    if key not in cache:
        b = look.apply_base(frames(it["src"], it["in"], seg))   # 노출 0 기준
        L = look.luma(b); m = np.exp(np.mean(np.log(np.clip(L, 0.01, 1))))   # 기하 평균 밝기
        hi = float(np.percentile(L, 99))                     # 창밖 같은 밝은 곳이 이미 밝으면 덜 올림
        de = float(np.clip(np.log2(TARGET / m) * 0.6, -0.5, 0.6)) * (0.4 if hi > 0.9 else 1.0)
        mid = b[(L > 0.08) & (L < 0.85)]
        if len(mid) < 50: mid = b
        r, g, bb = mid.mean(0)
        dt = float(np.clip(-(r - bb) / (r + bb + 1e-6) * 2.0, -0.6, 0.6))      # 따뜻함/차가움 치우침 되돌림
        dg = float(np.clip(((r + bb) / 2 - g) / (g + 1e-6) * 2.0, -0.4, 0.4))   # 초록/자주 치우침 되돌림
        cache[key] = (de, dt, dg)
    de, dt, dg = cache[key]
    D = look.DEFAULT
    it["color"] = {**(it.get("color") or {}), "exposure": round(D["exposure"] + de, 3), "temp": round(D["temp"] + dt * 0.6, 3), "tint": round(dg * 0.6, 3), "auto": 1}

ids = sys.argv[1:] or [r["id"] for r in P["reels"]]
for r in P["reels"]:
    if r["id"] not in ids: continue
    for it in r["shots"] + (r.get("grid") or {}).get("items", []):
        auto(it)
    print(r["id"], [(it["src"], it["color"]["exposure"], it["color"]["temp"], it["color"]["tint"]) for it in r["shots"]])
P["reels"][3]["color"] = {"shadows": 0.0, "contrast": 1.0}   # ④ 는 시네마틱 아님
json.dump(P, open("project.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
