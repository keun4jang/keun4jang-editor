"""쉼 구간 컷: 클립 안에서 말이 없는 구간(기본 0.45초 이상)을 잘라 클립을 나눈다.

  python tools/tighten.py <프로젝트> [릴스id ... | all] [--min 0.45] [--pre 0.15] [--post 0.10] [--db -45] [--raw 9] [--dry]

- 소리는 프로젝트 잡음 처리(config audio.denoise)를 거친 원본 소리로 잰다(10ms 칸, 60ms 평균).
- 말 끝 뒤 pre 초, 말 시작 앞 post 초는 남겨 숨이 끊기지 않게 한다.
- 자막은 원본 시각 그대로 두고 겹치는 조각마다 나눠 넣는다(내보내기/편집기가 클립 범위로 자른다).
- 저장 전 project.json 을 작업/backup/ 에 복사한다.
"""
import json, os, shutil, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Project, utf8, write_json   # noqa: E402
import numpy as np

utf8()
args = sys.argv[1:]
opt = {"--min": 0.45, "--pre": 0.15, "--post": 0.10, "--db": -45.0, "--raw": 15.0}
dry = "--dry" in args
pos = []
i = 0
while i < len(args):
    a = args[i]
    if a in opt: opt[a] = float(args[i + 1]); i += 2; continue
    if a != "--dry": pos.append(a)
    i += 1
PJ = Project(pos[0]); want = pos[1:] or ["all"]
for k, v in (PJ.cfg.get("tighten") or {}).items():   # 프로젝트(스타일 프리셋)에 적힌 기준이 기본, 명령줄에 준 값이 우선
    if "--" + k in opt and "--" + k not in args: opt["--" + k] = float(v)
MIN, PRE, POST, DB, RAW_OVER = opt["--min"], opt["--pre"], opt["--post"], opt["--db"], opt["--raw"]

_lv = {}
def levels(sid):
    """10ms 칸마다 조용한지(True/False)."""
    if sid in _lv: return _lv[sid]
    dn = (PJ.cfg.get("audio") or {}).get("denoise") or "anull"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", PJ.w("audio", sid + ".wav"), "-af", dn, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    n = len(x) // 160
    e = (x[:n * 160].reshape(n, 160) ** 2).mean(1)
    e = np.convolve(e, np.ones(6) / 6, "same")
    dn_db = 10 * np.log10(e + 1e-12)
    # 잡음 처리 전 원래 소리: 작게 말한 소리는 게이트가 눌러 조용해 보이므로, 주변 잡음 바닥보다 RAW_OVER dB 이상 크면 말로 본다
    import wave
    with wave.open(PJ.w("audio", sid + ".wav")) as w:
        y = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    m = min(n, len(y) // 160)
    r = np.convolve((y[:m * 160].reshape(m, 160) ** 2).mean(1), np.ones(6) / 6, "same")
    raw_db = 10 * np.log10(r + 1e-12)
    blk = 500   # 5초 칸마다 잡음 바닥(하위 10%)
    floor = np.repeat([np.percentile(raw_db[k:k + 2 * blk], 10) for k in range(0, m, blk)], blk)[:m]
    quiet = dn_db[:m] < DB
    quiet &= raw_db < floor + RAW_OVER
    _lv[sid] = quiet
    return quiet

def gaps(sid, a, b):
    """[a,b] 안의 조용한 구간들(MIN 이상)."""
    d = levels(sid); i0, i1 = int(a * 100), min(len(d), int(b * 100))
    q = d[i0:i1]; out = []; k = 0
    while k < len(q):
        if q[k]:
            j = k
            while j < len(q) and q[j]: j += 1
            s, e = (i0 + k) / 100, (i0 + j) / 100
            if e - s >= MIN: out.append((s, e))
            k = j
        else: k += 1
    return out

def split_clip(c):
    pieces, start = [], c["in"]
    for s, e in gaps(c["src"], c["in"], c["out"]):
        a, b = s + PRE, e - POST
        if b - a < 0.2: continue
        if a <= start + 0.3: start = max(start, b); continue   # 조각 첫머리가 조용하면 앞을 다듬는다
        pieces.append((start, a)); start = b
    if c["out"] - start >= 0.3: pieces.append((start, c["out"]))
    out = []
    for a, b in pieces:
        n = dict(c); n["in"] = round(a, 3); n["out"] = round(b, 3)
        n["subs"] = [s for s in c.get("subs", []) if min(s["e"], b) - max(s["s"], a) > 0.05]
        out.append(n)
    return out or [c]

P = json.load(open(PJ.project_json, encoding="utf-8"))
tot0 = tot1 = 0; ncut = 0
for r in P["reels"]:
    if "all" not in want and r["id"] not in want: continue
    d0 = sum(c["out"] - c["in"] for c in r["clips"])
    new = []
    for c in r["clips"]: new += split_clip(c)
    d1 = sum(c["out"] - c["in"] for c in new)
    ncut += len(new) - len(r["clips"])
    print(f"{r['id']:4s} {len(r['clips']):3d}컷 {d0:5.1f}s → {len(new):3d}컷 {d1:5.1f}s  (-{d0 - d1:4.1f}s)")
    tot0 += d0; tot1 += d1
    r["clips"] = new
print(f"합계 {tot0:.1f}s → {tot1:.1f}s (-{tot0 - tot1:.1f}s), 잘라낸 곳 {ncut}")
if not dry:
    bd = PJ.w("backup"); os.makedirs(bd, exist_ok=True)
    shutil.copy2(PJ.project_json, os.path.join(bd, time.strftime("project_%Y%m%d_%H%M%S_before_tighten.json")))
    write_json(PJ.project_json, P)
    print("저장함")
