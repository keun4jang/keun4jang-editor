"""밝은 곳 날아감 막기: 컷마다 색 공식 전체(소니 LUT→골든→롤오프)를 거친 화면에서
거의 흰색(0.95 넘는) 픽셀 비율을 재고, 0.4% 를 넘으면 노출을 0.1스톱씩 내린다(최대 -0.6스톱, 그래도 밝으면 하이라이트 -0.2).
렌즈 필터(빛 번짐)는 밝은 곳에 빛을 얹으므로 필터가 있는 릴스는 0.90 기준으로 더 엄격하게.
python studio/protect.py [r1 ...]"""
import json, os, subprocess, sys
import numpy as np
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, "studio"); import look
src = json.load(open("sources.json", encoding="utf-8")); P = json.load(open("project.json", encoding="utf-8"))

def frames(sid, t0, seg):
    out = []
    for k in range(5):
        t = t0 + seg * (k + 0.5) / 5
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", src[sid]["path"], "-frames:v", "1", "-vf",
                              "scale=192:-2:in_color_matrix=bt709:in_range=pc,format=rgb48le", "-f", "rawvideo", "-"], capture_output=True).stdout
        a = np.frombuffer(raw, np.uint16); w = 192; h = a.size // 3 // w
        out.append(a[:w * h * 3].reshape(-1, 3) / 65535)
    return np.concatenate(out)

ids = sys.argv[1:] or [r["id"] for r in P["reels"]]
for r in P["reels"]:
    if r["id"] not in ids: continue
    flt = r.get("filter") or P.get("filter"); lim = 0.90 if flt else 0.95
    for it in r["shots"] + (r.get("grid") or {}).get("items", []):
        seg = (it["t1"] - it["t0"]) * (it.get("speed") or 1)
        px = frames(it["src"], it["in"], seg)
        col = it.setdefault("color", {})
        p = look.merged(P.get("color"), r.get("color"), col); e0 = p["exposure"]
        for _ in range(16):
            o = look.full(px, p); frac = float((o.max(1) > lim).mean())
            if frac <= 0.004 or p["exposure"] <= e0 - 0.6: break
            p["exposure"] -= 0.1
        if p["exposure"] < e0 - 1e-6:
            col["exposure"] = round(p["exposure"], 3); col["protected"] = 1
            if frac > 0.004: col["highlights"] = -0.2   # 창·조명처럼 원래 밝은 곳은 노출 대신 하이라이트만 눌러서
            print(r["id"], it["src"], f"노출 {e0:+.2f} → {p['exposure']:+.2f} (흰 픽셀 {frac * 100:.2f}%)")
json.dump(P, open("project.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("PROTECT_DONE")
