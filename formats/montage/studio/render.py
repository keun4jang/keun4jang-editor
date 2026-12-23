"""project.json 의 릴스 하나를 완성 mp4 로 렌더링한다.
python studio/render.py r1 [--out 경로] [--preview]     (작업 폴더에서. --preview 는 540p 빠른 확인용)
미리보기(app.js)와 같은 공식: cropRect, 색(look.py ↔ GLSL), 자막(anchor=ms, 줄간격 size*lineH).
"""
import math, json, os, subprocess, sys, time, shutil, re, hashlib
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
W_DIR = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import look
# 완성본 비트레이트(Mbps). 바꾸려면 여기만
BITRATE = 50
# 완성본이 들어가는 곳은 작업 폴더의 delivery.json 에서 읽는다(프로젝트마다 다름, 편집기 코드에는 경로를 적지 않는다).
#   {"version": "1차본", "drives": ["<복사할 폴더>", ...]}
#   완성/<version>/<파일이름>/<파일이름>.mp4 로 뽑고, drives 의 폴더마다 <파일이름>/<파일이름>.mp4 로 복사(없으면 복사 안 함).
def _delivery():
    try:
        return json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "delivery.json"), encoding="utf-8"))
    except Exception:
        return {}
VERSION = _delivery().get("version", "1차본")
DRIVES = _delivery().get("drives", [])
FILTERS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "filters.json"), encoding="utf-8"))  # noqa: E402

os.chdir(W_DIR)
CACHE = "cache"
os.makedirs(CACHE, exist_ok=True)
os.makedirs("logs", exist_ok=True)


def status(rid, **kw):
    path = f"logs/render_{rid}.json"
    try:
        cur = json.load(open(path, encoding="utf-8"))
    except Exception:
        cur = {}
    cur.update(kw)
    cur["time"] = time.strftime("%H:%M:%S")
    tmp = path + ".tmp"
    json.dump(cur, open(tmp, "w", encoding="utf-8"), ensure_ascii=False)
    for _ in range(20):
        try:
            os.replace(tmp, path); break
        except PermissionError:
            time.sleep(0.05)


def crop_rect(sw, sh, dw, dh, x, y, zoom):
    s0 = max(dw / sw, dh / sh)
    cw, ch = dw / (s0 * zoom), dh / (s0 * zoom)
    cw, ch = min(cw, sw), min(ch, sh)
    cx = min(max(x * sw, cw / 2), sw - cw / 2)
    cy = min(max(y * sh, ch / 2), sh - ch / 2)
    return cx - cw / 2, cy - ch / 2, cw, ch


def even(v):
    return max(2, int(round(v / 2)) * 2)


def draw_line(d, line, cx, y, font, size, track, fill):
    """글자 사이(track, 글자 크기 대비)를 주고 가운데 정렬. 편집기 app.js drawLine 과 같은 방식."""
    if not track:
        d.text((cx, y), line, font=font, anchor="ms", fill=fill)
        return
    tr = track * size
    w = font.getlength(line) + tr * (len(line) - 1)
    x0 = cx - w / 2
    for i, ch in enumerate(line):
        d.text((x0 + font.getlength(line[:i]) + tr * i, y), ch, font=font, anchor="ls", fill=fill)


def roughen(a, size, amt):
    """가장자리를 거칠게(인쇄·스탬프 느낌). 편집기 app.js roughen 과 같은 공식:
    알파를 살짝 흐린 뒤 픽셀 잡음(좌표 해시)을 더하고 0.5 에서 자른다."""
    import numpy as np
    r = max(0.6, size * 0.012 * amt)
    b = np.asarray(a.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
    h, w = b.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    k = 1.0 / max(1.0, size * 0.01)
    n = np.modf(np.sin(np.floor(xx * k) * 12.9898 + np.floor(yy * k) * 78.233) * 43758.5453)[0]
    n = np.abs(n) - 0.5
    v = (b + n * 0.3 * amt > 0.5).astype(np.uint8) * 255
    return Image.fromarray(v)


def text_png(t, W, H, fonts, scale):
    key = hashlib.md5(json.dumps([t.get("image"), t["text"], t["font"], t["size"], t["x"], t["y"], t["color"], t.get("lineH", 1.18),
                                  t.get("shadow", 0), t.get("track", 0), t.get("rough", 0), W, H]).encode()).hexdigest()[:12]
    path = f"{CACHE}/txt_{key}.png"
    if os.path.exists(path):
        return path
    size = t["size"] * scale
    if t.get("image"):
        src = Image.open(t["image"]).convert("RGBA")
        h = max(1, round(size)); w = max(1, round(h * src.width / src.height))
        src = src.resize((w, h), Image.LANCZOS)
        img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        x0, y0 = round(t["x"] * W - w / 2), round(t["y"] * H - h / 2)
        sh = float(t.get("shadow", 0))
        if sh > 0:
            a = src.getchannel("A").point(lambda v: int(v * min(sh, 1)))
            sl = Image.new("RGBA", (W, H), (0, 0, 0, 0)); blk = Image.new("RGBA", (w, h), (0, 0, 0, 255)); blk.putalpha(a)
            sl.paste(blk, (x0, round(y0 + size * 0.05)), blk)
            img = Image.alpha_composite(img, sl.filter(ImageFilter.GaussianBlur(size * 0.15 / 2)))
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); layer.paste(src, (x0, y0), src)
        img = Image.alpha_composite(img, layer); img.save(path)
        return path
    font = ImageFont.truetype(f"fonts/{t['font']}", max(1, round(size)))
    lh = size * t.get("lineH", 1.18)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    col = t.get("color", "#ffffff")
    rgb = tuple(int(col[i:i + 2], 16) for i in (1, 3, 5))
    lines = t["text"].split("\n")
    sh = float(t.get("shadow", 0))
    if sh > 0:
        sl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(sl)
        for i, l in enumerate(lines):
            draw_line(d, l, t["x"] * W, t["y"] * H + i * lh + size * 0.05, font, size, t.get("track", 0),
                      (0, 0, 0, int(255 * min(sh, 1))))
        sl = sl.filter(ImageFilter.GaussianBlur(size * 0.15 / 2))
        img = Image.alpha_composite(img, sl)
    fl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(fl)
    for i, l in enumerate(lines):
        draw_line(d, l, t["x"] * W, t["y"] * H + i * lh, font, size, t.get("track", 0), rgb + (255,))
    if float(t.get("rough", 0)) > 0:
        fl.putalpha(roughen(fl.getchannel("A"), size, float(t["rough"])))
    img = Image.alpha_composite(img, fl)
    img.save(path)
    return path


def stab_trf(src, tin, dur, strength, tripod=False):
    # tripod: 첫 프레임에 화면을 붙박아 삼각대처럼 완전히 고정(천천히 흐르는 움직임까지 없앰)
    key = hashlib.md5(f"{src['path']}|{tin:.3f}|{dur:.3f}{'|tripod' if tripod else ''}".encode()).hexdigest()[:12]
    trf = f"{CACHE}/stab_{key}.trf"
    if not os.path.exists(trf):
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{tin:.3f}", "-t", f"{dur:.3f}", "-i", src["path"],
                        "-vf", f"vidstabdetect=shakiness=6:accuracy=15:result={trf}" + (":tripod=1" if tripod else ""),
                        "-f", "null", "-"], check=True)
    return trf


def on_between(t0, t1, fps):
    """[t0, t1) 를 프레임 번호로 바꾸고 경계를 프레임 사이(반 프레임 앞)에 둔다.
    시간이 프레임에 딱 맞을 때(예: 15.3초) 소수점 오차로 앞뒤 자막이 둘 다 꺼지는 1프레임 빈칸을 막는다."""
    n0, n1 = (math.ceil(float(t) * fps - 1e-3) for t in (t0, t1))
    return f"between(t,{(n0 - 0.5) / fps:.5f},{(n1 - 0.5) / fps - 0.0001:.5f})"


def nat_chain(i, idx, s, d, sp, fps):
    """현장음 한 컷: 컷마다 소리 2프레임 겹쳐 디졸브(다음 컷은 X 동안 커지고, 이 컷은 X 동안 작아짐)"""
    t0 = float(s["t0"])
    tempo = "" if abs(sp - 1) < 1e-3 else (f"atempo={sp:.4f}," if sp >= 0.5 else f"atempo=0.5,atempo={sp / 0.5:.4f},")
    X = 2.0 / fps
    da = d + X
    return (f"[{idx}:a]atrim=duration={da * sp:.4f},asetpts=PTS-STARTPTS,{tempo}atrim=duration={da:.4f},"
            f"volume={float(s.get('vol', 1)):.3f},afade=t=in:d={X:.4f}:curve=qsin,"
            f"afade=t=out:st={d:.4f}:d={X:.4f}:curve=qsin,"
            f"adelay={int(t0 * 1000)}|{int(t0 * 1000)}[a{i}]")


def mix_chains(reel, n_nat, add_input, dur):
    """현장음 [a0..] + 효과음 층 → [aout]. 효과음: reel["sfx"] = [{file, t0, in, dur, vol(dB), fi, fo, hp, lp, lim, off}] (초)"""
    chains = []
    labels = [f"[a{i}]" for i in range(n_nat)]
    sfx = [e for e in reel.get("sfx", []) if not e.get("off")]
    for k, e in enumerate(sfx):
        si = add_input(["-i", e["file"]])
        d_ = float(e["dur"]); fi = float(e.get("fi", 0.03)); fo = float(e.get("fo", 0.08))
        flt = [f"atrim=start={float(e.get('in', 0)):.4f}:duration={d_:.4f}", "asetpts=PTS-STARTPTS",
               "aformat=sample_rates=48000:channel_layouts=stereo"]
        if e.get("hp"): flt.append(f"highpass=f={e['hp']}")
        if e.get("lp"): flt.append(f"lowpass=f={e['lp']}")
        flt.append(f"volume={float(e.get('vol', 0)):.2f}dB")
        if e.get("lim"):   # 튀는 소리는 누르고 몸통만 키운다(0~1)
            flt.append(f"alimiter=limit={float(e['lim']):.3f}:attack=2:release=40:level=disabled")
        flt += [f"afade=t=in:d={fi:.4f}", f"afade=t=out:st={max(0, d_ - fo):.4f}:d={fo:.4f}",
                f"adelay={int(float(e['t0']) * 1000)}|{int(float(e['t0']) * 1000)}"]
        chains.append(f"[{si}:a]" + ",".join(flt) + f"[fx{k}]")
        labels.append(f"[fx{k}]")
    n = len(labels)
    if sfx or "masterGain" in reel:   # ASMR: 소리 크기 차이를 살린다(loudnorm 은 납작하게 누름) → 고정 게인 + 리미터
        master = (f"volume={float(reel.get('masterGain', 0)):.2f}dB,"
                  f"alimiter=limit=0.84:attack=3:release=60:level=disabled")
    else:
        master = "loudnorm=I=-16:TP=-1.5:LRA=11"
    chains.append("".join(labels) + f"amix=inputs={n}:normalize=0:duration=longest,atrim=duration={dur:.4f},"
                  f"{master},aresample=48000[aout]")
    return chains


def mix_audio(reel, sources, fps, out):
    """소리만 빠르게 섞어 파일로(편집기 미리듣기용). 완성본 렌더와 같은 필터를 쓴다."""
    inputs, chains = [], []
    def add_input(args):
        inputs.extend(args)
        return sum(1 for a in inputs if a == "-i") - 1
    dur = float(reel["dur"])
    for i, s in enumerate(reel["shots"]):
        src = sources[s["src"]]
        d = float(s["t1"]) - float(s["t0"]); sp = float(s.get("speed") or 1); seg = d * sp
        tin = max(0.0, min(float(s["in"]), src["dur"] - seg - 0.05))
        idx = add_input(["-ss", f"{tin:.3f}", "-t", f"{seg + 0.15:.3f}", "-vn", "-i", src["path"]])
        chains.append(nat_chain(i, idx, s, d, sp, fps))
    chains += mix_chains(reel, len(reel["shots"]), add_input, dur)
    g = out + ".graph.txt"
    open(g, "w", encoding="utf-8").write(";\n".join(chains))
    subprocess.run(["ffmpeg", "-v", "error", "-y"] + inputs + ["-filter_complex_script", g, "-map", "[aout]",
                    "-t", f"{dur:.4f}", "-c:a", "aac", "-b:a", "192k", out + ".tmp.m4a"], check=True)
    os.replace(out + ".tmp.m4a", out)
    os.remove(g)


def main():
    rid = sys.argv[1]
    preview = "--preview" in sys.argv
    out_arg = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
    pj = sys.argv[sys.argv.index("--project") + 1] if "--project" in sys.argv else "project.json"
    project = json.load(open(pj, encoding="utf-8"))
    sources = json.load(open("sources.json", encoding="utf-8"))
    reel = next(r for r in project["reels"] if r["id"] == rid)
    scale = 0.5 if preview else 1.0
    W, H = even(reel["w"] * scale), even(reel["h"] * scale)
    dur = float(reel["dur"])
    fps = project.get("fps", 30)
    status(rid, state="준비", pct=0, msg="준비 중", out=None, started=time.time(), rstart=None, ended=None)

    inputs, chains, ov = [], [], []

    def add_input(args):
        inputs.extend(args)
        return sum(1 for a in inputs if a == "-i") - 1

    def clip_chain(it, dw, dh, label):
        src = sources[it["src"]]
        d = float(it["t1"]) - float(it["t0"])
        sp = float(it.get("speed", 1) or 1)
        seg = d * sp  # 원본에서 쓰는 길이 (슬로모션이면 짧다)
        tin = max(0.0, min(float(it["in"]), src["dur"] - seg - 0.05))
        idx = add_input(["-ss", f"{tin:.3f}", "-t", f"{seg + 0.15:.3f}", "-i", src["path"]])
        f = []
        if it.get("stab"):
            status(rid, msg=f"손떨방 분석 {it['src']}")
            tri = bool(it.get("stabTripod"))
            trf = stab_trf(src, tin, seg + 0.15, 1, tri)
            sm = int(it.get("stabSmooth", 20))
            f.append(f"vidstabtransform=input={trf}:optzoom=1:interpol=bicubic:" + ("tripod=1" if tri else f"smoothing={sm}"))
        x0, y0, cw, ch = crop_rect(src["w"], src["h"], dw, dh, it.get("x", 0.5), it.get("y", 0.5), it.get("zoom", 1))
        f.append(f"crop={cw:.2f}:{ch:.2f}:{x0:.2f}:{y0:.2f}")
        f.append(f"scale={dw}:{dh}:flags=lanczos:in_color_matrix=bt709:in_range=pc,format=gbrp10le")
        p = look.merged(project.get("color"), reel.get("color"), it.get("color"))
        lut = look.lut_file(p, CACHE)
        f.append(f"lut3d=file={lut.replace(os.sep, '/')}:interp=tetrahedral")
        f.append(f"setpts=(PTS-STARTPTS)/{sp:.4f},fps={fps},trim=duration={d + 2.0 / fps:.4f},"
                 f"setpts=PTS-STARTPTS+{float(it['t0']):.4f}/TB")
        f.append("scale=out_color_matrix=bt709:out_range=tv,format=yuv444p")
        chains.append(f"[{idx}:v]" + ",".join(f) + f"[{label}]")
        return idx, tin, d, seg, sp

    base = "base"
    chains.append(f"color=c=black:s={W}x{H}:r={fps}:d={dur:.4f},format=yuv444p[{base}]")
    audio_parts = []
    for i, s in enumerate(reel["shots"]):
        idx, tin, d, seg, sp = clip_chain(s, W, H, f"s{i}")
        ov.append((f"s{i}", s["t0"], s["t1"], 0, 0))
        if reel.get("audio") == "clips":
            audio_parts.append(nat_chain(i, idx, s, d, sp, fps))

    g = reel.get("grid")
    if g:
        xs = [round(c * W) for c in g["cols"]]
        ys = [round(r * H) for r in g["rows"]]
        for j, it in enumerate(g["items"]):
            r, c = int(it["cell"][0]), int(it["cell"][1])
            cw, ch = even(xs[c + 1] - xs[c]), even(ys[r + 1] - ys[r])
            clip_chain(it, cw, ch, f"g{j}")
            ov.append((f"g{j}", it["t0"], it["t1"], xs[c], ys[r]))

    cur = base
    for k, (lab, t0, t1, x, y) in enumerate(ov):
        nxt = f"o{k}"
        chains.append(f"[{cur}][{lab}]overlay=x={x}:y={y}:eof_action=pass:format=yuv444:"
                      f"enable='{on_between(t0, t1, fps)}'[{nxt}]")
        cur = nxt

    flt = reel.get("filter") or project.get("filter")
    if flt and flt.get("type") in FILTERS["types"]:
        F = FILTERS["types"][flt["type"]]; k = float(flt.get("strength", 0.25))
        W4, H4, W2, H2 = even(W / 4), even(H / 4), even(W / 2), even(H / 2)
        thr = F["thr"]
        sb = F["sigma"] * (W if F.get("horizontal") else H) / 4          # 1/4 크기에서의 흐림 정도(px)
        blurB = f"gblur=sigma={sb:.3f}:sigmaV=0.01" if F.get("horizontal") else f"gblur=sigma={sb:.3f}"
        sF = F["sigma"] * H / 4 if not F.get("horizontal") else 0.02 * H / 4
        sS = max(0.3, F["softSigma"] * H / 2)
        bg = F["bloom"] * k; tr, tg, tb = F["tint"]; L = F["lift"] * k; m = F["soft"] * k
        c = cur
        chains.append(f"[{c}]format=gbrp16le,split=5[fc0][fc1][fc2][fc3][fc4]")
        chains.append(f"[fc1]scale={W4}:{H4}:flags=bilinear,lutrgb=r='pow(clip((val/maxval-{thr})/{1 - thr:.4f},0,1),2)*maxval':"
                      f"g='pow(clip((val/maxval-{thr})/{1 - thr:.4f},0,1),2)*maxval':b='pow(clip((val/maxval-{thr})/{1 - thr:.4f},0,1),2)*maxval',"
                      f"{blurB},scale={W}:{H}:flags=bilinear,colorchannelmixer=rr={bg * tr:.4f}:gg={bg * tg:.4f}:bb={bg * tb:.4f}[fB]")
        chains.append(f"[fc2]scale={W4}:{H4}:flags=bilinear,gblur=sigma={sF:.3f},scale={W}:{H}:flags=bilinear[fF]")
        chains.append(f"[fc3]negate[fN]")
        chains.append(f"[fF][fN]blend=all_mode=multiply,colorchannelmixer=rr={L:.4f}:gg={L:.4f}:bb={L:.4f}[fL]")
        chains.append(f"[fc4]scale={W2}:{H2}:flags=bilinear,gblur=sigma={sS:.3f},scale={W}:{H}:flags=bilinear[fS]")
        chains.append(f"[fS][fc0]blend=all_mode=normal:all_opacity={m:.4f}[fM]")
        chains.append(f"[fM][fB]blend=all_mode=screen[fMB]")
        roll = "if(gt(val/maxval,0.82),(0.82+0.18*tanh((val/maxval-0.82)/0.18))*maxval,val)"
        chains.append(f"[fMB][fL]blend=all_mode=addition,lutrgb=r='{roll}':g='{roll}':b='{roll}',format=yuv444p[flt]")
        cur = "flt"

    if g:
        lw = max(1, round(g.get("line", 6) * scale))
        col = g.get("lineColor", "#0b0b0b").replace("#", "0x")
        boxes = []
        for c in g["cols"][1:-1]:
            boxes.append(f"drawbox=x={round(c * W) - lw // 2}:y=0:w={lw}:h={H}:color={col}:t=fill")
        for r in g["rows"][1:-1]:
            boxes.append(f"drawbox=x=0:y={round(r * H) - lw // 2}:w={W}:h={lw}:color={col}:t=fill")
        chains.append(f"[{cur}]" + ",".join(boxes) + "[grid]")
        cur = "grid"

    for k, t in enumerate(reel.get("texts", [])):
        png = text_png(t, W, H, project["fonts"], scale)
        idx = add_input(["-loop", "1", "-framerate", str(fps), "-t", f"{dur:.4f}", "-i", png])
        fade = float(t.get("fade", 0))
        f = f"[{idx}:v]format=yuva444p"
        if fade > 0:
            f += (f",fade=t=in:st={float(t['t0']):.4f}:d={fade:.3f}:alpha=1,"
                  f"fade=t=out:st={max(0, float(t['t1']) - fade):.4f}:d={fade:.3f}:alpha=1")
        chains.append(f + f"[t{k}]")
        nxt = f"tx{k}"
        chains.append(f"[{cur}][t{k}]overlay=format=yuv444:enable='{on_between(t['t0'], t['t1'], fps)}'[{nxt}]")
        cur = nxt

    chains.append(f"[{cur}]format=yuv420p[vout]")

    if reel.get("audio") == "clips" and audio_parts:
        chains += audio_parts
        n = len(audio_parts)
        chains += mix_chains(reel, n, add_input, dur)
    else:
        idx = add_input(["-i", reel["ref"]])
        gain = float(reel.get("refGain", 0))
        chains.append(f"[{idx}:a]atrim=duration={dur:.4f},asetpts=PTS-STARTPTS,volume={gain}dB,"
                      f"aresample=48000[aout]")

    graph_file = f"{CACHE}/graph_{rid}.txt"
    open(graph_file, "w", encoding="utf-8").write(";\n".join(chains))

    os.makedirs("../완성", exist_ok=True)
    num = rid[1:]
    safe = re.sub(r"[^\w가-힣 &-]", "", reel["name"]).strip().replace(" ", "_")
    final = out_arg or (f"../완성/미리보기_{num}_{safe}.mp4" if preview else f"../완성/{VERSION}/0{num}_{safe}/0{num}_{safe}.mp4")
    os.makedirs(os.path.dirname(os.path.abspath(final)), exist_ok=True)
    tmp = final + ".rendering.mp4"
    cmd = ["ffmpeg", "-v", "error", "-y", "-progress", "pipe:1", "-nostats"] + inputs + [
        "-filter_complex_script", graph_file, "-map", "[vout]", "-map", "[aout]", "-t", f"{dur:.4f}",
        "-r", str(fps), "-c:v", "libx264", "-preset", "veryfast" if preview else "slow"] + (
        ["-crf", "23"] if preview else ["-qp", "0"] if "--lossless" in sys.argv else
        ["-b:v", f"{BITRATE}M", "-minrate", f"{BITRATE}M", "-maxrate", f"{BITRATE}M", "-bufsize", f"{BITRATE * 2}M",
         "-x264-params", "nal-hrd=cbr"]) + ["-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", tmp]
    status(rid, state="렌더링", pct=1, msg="렌더링 중", rstart=time.time())
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                            errors="replace")
    for line in proc.stdout:
        m = re.match(r"out_time_us=(\d+)", line.strip())
        if m:
            pct = min(99, int(int(m.group(1)) / 1e6 / dur * 100))
            status(rid, pct=pct)
    err = proc.stderr.read()
    proc.wait()
    if proc.returncode != 0:
        status(rid, state="실패", msg=err[-1500:])
        print(err[-3000:])
        sys.exit(1)
    os.replace(tmp, final)   # 완성 폴더에는 최신 파일만(사용자 요청: 예전 버전 안 쌓음)
    if not preview and not out_arg:
        # 완성본은 항상 구글 드라이브에도 같은 구조로 복사(같은 편 예전 파일은 바꿔 넣음)
        for drv in DRIVES:
            if not os.path.isdir(drv):
                print("DRIVE 없음:", drv)
                continue
            try:
                name = os.path.basename(final)
                target = os.path.join(drv, name[:-4])
                os.makedirs(target, exist_ok=True)
                status(rid, msg="드라이브에 복사 중")
                shutil.copy2(final, os.path.join(target, name))
                print("DRIVE", os.path.join(target, name))
            except Exception as e:
                print("DRIVE 복사 실패:", drv, e)
    status(rid, state="완료", pct=100, msg="완료", out=os.path.abspath(final), ended=time.time())
    print("OK", os.path.abspath(final))


if __name__ == "__main__":
    main()
