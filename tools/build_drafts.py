"""받아쓰기 줄 번호로 릴스 초안을 만든다 (Claude가 쓰는 도구).
사용: python tools/build_drafts.py <프로젝트 폴더> 작업/drafts/<spec>.json [--force]
spec: [{"id","name","speaker","title","src","lines":[줄번호(1부터, 작업/transcript/<src>.txt 기준)] 또는 "ranges":[[시작초, 끝초], ...], "chunk": 자막 한 줄 글자 수(기본 14),
        "memo":"", "pos":{"x":0.5,"face_y":0.3,"zoom":1.5,"top":0.43}, "framing":"steady"|"alternate"}]
- 이어진 줄은 하나로 붙이고, 2.5~4.5초 단위로 컷을 나눈다(레퍼런스 컷 호흡).
- 자막은 단어 시각으로 14자 안팎씩 끊는다. 영어는 비워 두고 나중에 apply_subs.py 로 채운다.
- 화면 위치: 컷마다 프록시에서 얼굴을 찾는다(YuNet). pos.x 는 화자가 서 있는 대략의 가로 위치(0~1) — 여러 사람이 보이면 꼭 적는다.
  framing "steady"(기본): 릴스 하나는 구도 하나로 끝까지 고정. 얼굴 중심이 영상 높이의 top(기본 0.43) 지점에 온다.
  framing "alternate": 컷마다 넓게/좁게 번갈아(pos.zoom 을 [넓게, 좁게] 로).
- project.json 에 같은 id 가 있으면 바꾼다. **사용자가 편집기에서 고친 릴스를 덮어쓰므로**, 이미 클립이 있는 릴스는 --force 를 줘야만 바꾼다.
"""
import json, os, shutil, statistics, subprocess, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ED, Project, proxy_size, utf8   # noqa: E402


CONJ = {"and", "but", "because", "so", "that", "when", "which", "who", "where", "if", "or", "while", "then", "until", "since", "though", "although", "whether"}
WEAK = {"the", "a", "an", "of", "to", "my", "your", "our", "their", "his", "her", "its", "and", "but", "or", "in", "on", "at", "for", "with", "from", "by", "as", "is", "are", "was", "were", "be", "i", "we", "you", "they", "that", "this", "these", "those", "very", "so", "than", "into", "about", "not"}


def chunks(words, t0, t1, maxlen=14):
    """자막 덩어리로 나눈다. 긴 덩어리(maxlen>20, 영어)는 쉼표·접속사 앞에서 끊고, the/of/my 같은 말로 끝나지 않게 한다."""
    out, cur = [], []
    def flush():
        nonlocal cur
        if cur: out.append(cur)
        cur = []
    def low(w): return w["w"].strip().lower().strip(",.?!\"'")
    def split_long():
        nonlocal cur
        best = None
        for k in range(1, len(cur)):
            left = len(" ".join(x["w"] for x in cur[:k]))
            if left < maxlen * 0.35: continue
            if cur[k - 1]["w"].endswith(",") or low(cur[k]) in CONJ: best = k
        if best is None:          # 좋은 자리가 없으면 약한 말로 끝나지 않게 끝을 다음 덩어리로 넘긴다
            k = len(cur)
            while k > 1 and low(cur[k - 1]) in WEAK: k -= 1
            best = k if k < len(cur) and len(" ".join(x["w"] for x in cur[:k])) >= maxlen * 0.35 else None
        if best is None: flush()
        else: out.append(cur[:best]); cur = cur[best:]
    for w in words:
        if w["s"] < t0 - 0.05 or w["s"] >= t1: continue
        ln = len("".join(x["w"] for x in cur))
        gap = w["s"] - cur[-1]["e"] if cur else 0
        if cur and gap > 0.45: flush()
        elif cur and ln + len(w["w"]) > maxlen:
            if maxlen > 20: split_long()
            else: flush()
        cur.append(w)
        if w["w"].endswith((".", "?", "!")) or (maxlen > 20 and w["w"].endswith(",") and ln >= maxlen // 2): flush()
    flush()
    if maxlen > 20:   # 1~2단어 조각 없애기: 문장 끝 조각은 앞 덩어리에, 문장 첫 조각은 뒤 덩어리에 붙인다
        P = (".", "?", "!"); L = lambda c: len(" ".join(x["w"] for x in c)); lim = maxlen + 16
        i = 0
        while i < len(out):
            c = out[i]
            if len(c) <= 3 and len(out) > 1:
                end = c[-1]["w"].endswith(P)
                if i > 0 and (end or i == len(out) - 1) and not out[i - 1][-1]["w"].endswith(P) and L(out[i - 1] + c) <= lim:
                    out[i - 1] += c; del out[i]; continue
                if i + 1 < len(out) and not end and L(c + out[i + 1]) <= lim:
                    out[i + 1] = c + out[i + 1]; del out[i]; continue
            i += 1
    return out


def snap(allw, a0, b0, win=4.0):
    """구간 [a0,b0] 를 문장 경계로 맞춘다: 시작은 문장 첫 단어, 끝은 문장 끝 단어(. ? !)로. win 초 안에서 가까운 곳,
    단 구간 밖으로 넓히기보다 안쪽으로 좁히는 쪽을 먼저 고른다(다음 문장 첫 단어가 끼지 않게)."""
    P = (".", "?", "!")
    def starts(i): return i == 0 or allw[i - 1]["w"].endswith(P) or (allw[i]["s"] - allw[i - 1]["e"] > 0.8 and allw[i]["w"].strip()[:1].isupper())
    def ends(i): return allw[i]["w"].endswith(P) or i == len(allw) - 1
    si = [i for i, w in enumerate(allw) if abs(w["s"] - a0) <= win and starts(i)]
    ei = [i for i, w in enumerate(allw) if abs(w["s"] - b0) <= win and ends(i)]
    a = allw[min(si, key=lambda i: abs(allw[i]["s"] - a0) + (1.5 if allw[i]["s"] < a0 - 0.3 else 0))]["s"] if si else a0
    b = allw[min(ei, key=lambda i: abs(allw[i]["s"] - b0) + (1.5 if allw[i]["s"] > b0 + 0.3 else 0))]["s"] + 0.01 if ei else b0
    return a, (b if b > a + 3 else b0)


_det = {}


def find_face(PJ, src, t, ex, tol=0.12):
    """프록시 프레임에서 얼굴을 찾아 기대 가로 위치(ex)에 가장 가까운 얼굴의 (x, y) 를 돌려준다(0~1). 프록시가 없으면 None."""
    proxy = PJ.w("proxy", src + ".mp4")
    if not os.path.exists(proxy): proxy = PJ.w("proxy", "draft", src + ".mp4")
    if not os.path.exists(proxy): return None
    import numpy as np, cv2
    s = PJ.sources[src]; pw, ph = proxy_size(s.get("w", 1920), s.get("h", 1080))
    if (pw, ph) not in _det:
        mp = os.path.join(tempfile.gettempdir(), "reels_editor_yunet.onnx")   # OpenCV는 한글 경로를 못 읽어서 임시 폴더로 복사
        if not os.path.exists(mp): shutil.copy2(os.path.join(ED, "yunet.onnx"), mp)
        _det[(pw, ph)] = cv2.FaceDetectorYN.create(mp, "", (pw, ph), 0.6)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", proxy,
                          "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True).stdout
    if len(raw) != pw * ph * 3: return None
    img = np.frombuffer(raw, np.uint8).reshape(ph, pw, 3)
    _, faces = _det[(pw, ph)].detect(img)
    if faces is None: return None
    best = None
    for f in faces:
        cx = (f[0] + f[2] / 2) / pw; cy = (f[1] + f[3] / 2) / ph
        if cy > 0.6: continue          # 화면 아래쪽 얼굴은 객석(뒤통수 등)으로 본다
        d = abs(cx - ex)
        if d < tol and (best is None or d < best[0]): best = (d, cx, cy)
    return best and (best[1], best[2])


def frame_y(fy, zoom, top):
    """얼굴 중심(fy)이 잘라낸 화면 높이의 top 지점에 오게 하는 화면 중심 y."""
    h = 1 / zoom
    return round(min(max(fy + (0.5 - top) * h, h / 2), 1 - h / 2), 4)


def build(PJ, spec, P, force=False):
    T = {}
    default_look = PJ.cfg.get("default_look") or "refwarm"
    for r in spec:
        src = r["src"]
        old = next((i for i, x in enumerate(P["reels"]) if x["id"] == r["id"]), None)
        if old is not None and P["reels"][old].get("clips") and not force:
            print(f"{r['id']}: 이미 클립이 있어 건너뜀(편집기에서 고친 내용을 지키려고). 다시 만들려면 --force"); continue
        if src not in T:
            T[src] = json.load(open(PJ.w("transcript", src + ".json"), encoding="utf-8"))["segments"]
        segs = T[src]
        spans = []
        if r.get("ranges"):      # 줄 대신 원본 초 구간 [[시작, 끝], ...] — 문장 중간에서 끊을 때(단어 시각으로 자른다)
            allw = [w for sg in segs for w in (sg["words"] or [])]
            for a0, b0 in r["ranges"]:
                if r.get("snap", True): a0, b0 = snap(allw, a0, b0)
                ws = [w for w in allw if a0 - 0.05 <= w["s"] < b0]   # 끝 = 마지막 단어의 시작 시각보다 조금 뒤
                if ws: spans.append(dict(a=max(0, ws[0]["s"] - 0.12), b=ws[-1]["e"] + 0.2, last=-9, words=ws))
        for ln in ([] if r.get("ranges") else sorted(r["lines"])):
            s = segs[ln - 1]; ws = s["words"] or [{"w": s["text"], "s": s["start"], "e": s["end"]}]
            a, b = max(0, ws[0]["s"] - 0.12), ws[-1]["e"] + 0.2
            if spans and spans[-1]["last"] == ln - 1 and a - spans[-1]["b"] < 0.8:
                spans[-1]["b"] = b; spans[-1]["last"] = ln; spans[-1]["words"] += ws
            else:
                spans.append(dict(a=a, b=b, last=ln, words=list(ws)))
        clips = []
        for sp in spans:
            ch = chunks(sp["words"], sp["a"], sp["b"], r.get("chunk", 14))   # 영어 원본이면 chunk 30 안팎
            groups, cur = [], []           # 자막 덩어리들을 2.5~4.5초 묶음으로
            for c in ch:
                cur.append(c)
                if cur[-1][-1]["e"] - cur[0][0]["s"] >= 2.5: groups.append(cur); cur = []
            if cur:
                if groups and cur[-1][-1]["e"] - cur[0][0]["s"] < 1.2: groups[-1] += cur
                else: groups.append(cur)
            for gi, g in enumerate(groups):
                a = sp["a"] if gi == 0 else g[0][0]["s"] - 0.05
                b = sp["b"] if gi == len(groups) - 1 else groups[gi + 1][0][0]["s"] - 0.05
                subs = []
                for ci, c in enumerate(g):
                    s0 = max(a, c[0]["s"]) if ci else a
                    e0 = (g[ci + 1][0]["s"] if ci + 1 < len(g) else b)
                    subs.append(dict(s=round(s0, 3), e=round(e0, 3), ko=" ".join(w["w"].strip() for w in c).rstrip(".,"), en=""))
                clips.append(dict(src=src, **{"in": round(a, 3), "out": round(b, 3)}, subs=subs))
        # ---- 화면 위치 ----
        FR = PJ.cfg.get("framing") or {}
        pos = dict({k: FR[k] for k in ("zoom", "top", "lock") if k in FR}, **r.get("pos", {})); ex = pos.get("x", 0.5); fy0 = pos.get("face_y", 0.3)
        tol = 0.12 if "x" in pos else 1.0        # 가로 위치를 안 줬으면 가운데에서 가장 가까운 얼굴
        faces = [find_face(PJ, src, (c["in"] + c["out"]) / 2, ex, tol) for c in clips]
        found = [f for f in faces if f]
        mode = r.get("framing", FR.get("mode", "steady"))
        if mode == "alternate":
            zw, zt = pos.get("zoom", [1.25, 1.7]) if isinstance(pos.get("zoom"), list) else (1.25, 1.7)
            for k, (c, f) in enumerate(zip(clips, faces)):
                x, fy = (f if f else (ex, fy0)); wide = k % 2 == 0
                z = zw if wide else zt
                c.update(zoom=z, x=round(float(x), 4), y=frame_y(float(fy), z, 0.30 if wide else 0.36))
        else:
            z = pos.get("zoom", 1.5); z = z[0] if isinstance(z, list) else z
            top = pos.get("top", 0.43)
            steady = found and max(f[0] for f in found) - min(f[0] for f in found) <= 0.06 and max(f[1] for f in found) - min(f[1] for f in found) <= 0.05
            mx = statistics.median(f[0] for f in found) if found else ex
            my = statistics.median(f[1] for f in found) if found else fy0
            for c, f in zip(clips, faces):
                x, fy = (mx, my) if (steady or not f or pos.get("lock")) else f       # 화자가 움직이면 컷마다 따라간다. pos.lock 이면 끝까지 한 자리
                c.update(zoom=z, x=round(float(x), 4), y=frame_y(float(fy), z, top))
        reel = dict(id=r["id"], name=r["name"], speaker=r.get("speaker", ""), title=r.get("title", ""), status="초안", memo=r.get("memo", ""),
                    look=dict(dict(exposure=0, contrast=1, saturation=1, warmth=0), **(PJ.cfg.get("reel_look") or {}), **({} if (PJ.cfg.get("reel_look") or {}).get("preset") else {"preset": default_look})), clips=clips)
        if old is None: P["reels"].append(reel)
        else: P["reels"][old] = reel
        dur = sum(c["out"] - c["in"] for c in clips)
        print(f"{r['id']} {r['name']}: 클립 {len(clips)}개, {dur:.1f}초, 자막 {sum(len(c['subs']) for c in clips)}줄, 얼굴 {len(found)}/{len(clips)}컷")


if __name__ == "__main__":
    utf8()
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) < 2:
        raise SystemExit("사용: python tools/build_drafts.py <프로젝트 폴더> <spec.json> [--force]")
    PJ = Project(args[0])
    spec = json.load(open(PJ.abs(args[1]), encoding="utf-8"))
    P = PJ.load(); P.setdefault("reels", [])
    if os.path.exists(PJ.project_json):                       # 바꾸기 전 사본
        os.makedirs(PJ.w("backup"), exist_ok=True)
        import time
        shutil.copy2(PJ.project_json, PJ.w("backup", f"before_drafts_{time.strftime('%Y%m%d_%H%M%S')}.json"))
    build(PJ, spec, P, force="--force" in sys.argv)
    PJ.save(P)
