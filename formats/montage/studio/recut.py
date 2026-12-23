"""무빙 없는 구간 + 카페 위주로 컷 다시 고르기 (타이밍은 그대로, src/in만 바꿈). 
python studio/recut.py  → project.json 고침(직전 사본 backup/project_before_recut.json)"""
import json, os, sys
import numpy as np
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
src = json.load(open("sources.json", encoding="utf-8")); mo = json.load(open("motion.json"))
P = json.load(open("project.json", encoding="utf-8"))
used = {}   # src -> [(a,b)] 이미 쓴 구간(같은 장면 반복 피함)

def still_in(sid, seg, thr=0.12):
    sh = np.array(mo[sid]["shift"]); fps = mo[sid]["fps"]; n = int(np.ceil(seg * fps)) + 1
    best = None
    for i in range(1, max(2, len(sh) - n)):
        w = sh[i:i + n]
        if len(w) < n or w.max() > thr * 2.5: continue
        t = i / fps
        if t + seg > src[sid]["dur"] - 0.1: break
        if any(not (t + seg <= a or t >= b) for a, b in used.get(sid, [])): continue
        sc = w.mean() + abs(t - src[sid]["dur"] * 0.4) * 0.002
        if best is None or sc < best[0]: best = (sc, t)
    return None if best is None else round(best[1], 2)

def assign(items, order):
    left = list(order)
    for it in items:
        seg = (it["t1"] - it["t0"]) * (it.get("speed") or 1)
        for k, sid in enumerate(left):
            t = still_in(sid, seg)
            if t is None: t = still_in(sid, seg, 0.2)
            if t is not None:
                it.update(src=sid, **{"in": t}, x=0.5, y=0.5, zoom=1.0); it.pop("stab", None)
                used.setdefault(sid, []).append((t, t + seg)); left.pop(k); break
        else:
            print("NO STILL for", it["uid"], seg, file=sys.stderr)

R = {r["id"]: r for r in P["reels"]}
assign(R["r1"]["shots"], ["0953", "0906", "0910", "0975", "0974", "0963", "0958", "0918", "0964", "0942", "0923", "0959"])
assign(R["r2"]["shots"], ["0914", "0924", "0901", "0899", "0906", "0900", "0908", "0930", "0929", "0975", "0927", "0952", "0898", "0933", "0915"])
assign(R["r5"]["shots"], ["0926", "0930", "0947", "0927", "0946", "0955", "0961", "0960", "0932"])
assign(R["r3"]["shots"], ["0953"])
pool = ["0906", "0898", "0899", "0900", "0908", "0910", "0918", "0929", "0942", "0975", "0974", "0963", "0964", "0923", "0943",
        "0958", "0959", "0962", "0922", "0956", "0954", "0967", "0948", "0928", "0896", "0909", "0921", "0957", "0971", "0972", "0973", "0977"]
order = []
for i in range(len(R["r3"]["grid"]["items"])): order.append(pool[i % len(pool)])
assign(R["r3"]["grid"]["items"], order + pool)
r4 = R["r4"]["shots"][0]; t = still_in("0935", r4["t1"] - r4["t0"]); r4["in"] = t if t is not None else r4["in"]
json.dump(P, open("project.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for r in P["reels"]:
    print(r["id"], [(s["src"], s["in"]) for s in r["shots"]])
print("grid", [(s["src"], s["in"]) for s in R["r3"]["grid"]["items"]])
