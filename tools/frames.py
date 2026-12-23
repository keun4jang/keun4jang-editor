"""눈으로 확인할 그림을 만든다 (Claude가 직접 열어 보고, 사용자에게도 보여 준다).
사용: python tools/frames.py <프로젝트 폴더> looks [원본id] [초]        색감 프리셋 비교 → 작업/ref/looks.jpg
       python tools/frames.py <프로젝트 폴더> framing [릴스id,...|all]    릴스마다 첫 컷·가운데 컷의 완성 화면 → 작업/ref/framing.jpg
       python tools/frames.py <프로젝트 폴더> source <원본id> <초,초,...>  원본 장면(색 변환만) → 작업/ref/src_<id>_<초>.jpg
- looks: 원본에서 한 장면을 뽑아 프리셋마다 색을 입혀 나란히 놓는다. 초를 안 주면 가운데쯤. 사람 얼굴이 크게 나온 장면이 좋다.
- framing: 편집기 미리보기와 같은 공식으로 잘라, 제목·자막·로고까지 올린 화면. 머리가 잘리거나 얼굴이 치우친 릴스를 찾는다.
  프록시가 있으면 프록시에서(빠름), 없으면 원본에서 뽑는다.
"""
import json, os, shutil, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ED, Project, proxy_size, utf8   # noqa: E402
from export import crop_rect, get_preset, look_filters, reel_subs, title_lines, write_look_cube   # noqa: E402


def src_frame(PJ, sid, t, tmp, vf_extra="", use_proxy=True):
    """한 장면을 RGB 배열로. 프록시(이미 색 변환됨)가 있으면 그것을, 없으면 원본+색 변환."""
    import numpy as np
    s = PJ.sources[sid]; proxy = PJ.w("proxy", sid + ".mp4")
    if use_proxy and os.path.exists(proxy):
        w, h = proxy_size(s.get("w", 1920), s.get("h", 1080)); path, pre = proxy, ""
    else:
        w, h = s.get("w", 1920), s.get("h", 1080); path = PJ.src_path(sid)
        pre, lut = PJ.color_prefilter(sid, "lut.cube")
        if lut: shutil.copy2(lut, os.path.join(tmp, "lut.cube"))
    vf = ",".join(x for x in (pre, vf_extra, "format=rgb24") if x)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1", "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, cwd=tmp).stdout
    if not vf_extra and len(raw) == w * h * 3: return np.frombuffer(raw, np.uint8).reshape(h, w, 3)
    return raw


def font(size, weight="Medium"):
    from PIL import ImageFont
    return ImageFont.truetype(os.path.join(ED, "fonts", f"Pretendard-{weight}.otf"), int(size))


def font_s(S, size):
    """그 프로젝트 글꼴(style.font)로. 확인 그림이 내보내기와 같게."""
    from PIL import ImageFont
    return ImageFont.truetype(os.path.join(ED, "fonts", "NanumSquareNeo-cBd.ttf"), int(size)) if S.get("font") == "nanumneo" else font(size)


def looks(PJ, sid, t):
    from PIL import Image, ImageDraw
    import numpy as np
    tmp = PJ.w("ref", "tmp"); os.makedirs(tmp, exist_ok=True)
    s = PJ.sources[sid]; t = s.get("duration", 60) / 2 if t is None else t
    presets = json.load(open(os.path.join(ED, "looks.json"), encoding="utf-8"))
    w, h = proxy_size(s.get("w", 1920), s.get("h", 1080)); tw = 640; th = round(h * tw / w / 2) * 2
    cells = []
    for p in presets:
        write_look_cube(os.path.join(tmp, "look.cube"), p)
        raw = src_frame(PJ, sid, t, tmp, vf_extra=f"scale={tw}:{th}," + look_filters({"preset": p["id"]}), use_proxy=False)
        if len(raw) != tw * th * 3: raise SystemExit("장면을 뽑지 못했습니다(초를 바꿔 보세요).")
        cells.append((p, Image.fromarray(np.frombuffer(raw, np.uint8).reshape(th, tw, 3))))
    cols = 3; rows = -(-len(cells) // cols)
    sheet = Image.new("RGB", (tw * cols, (th + 44) * rows), "#111"); d = ImageDraw.Draw(sheet)
    for i, (p, im) in enumerate(cells):
        x, y = (i % cols) * tw, (i // cols) * (th + 44)
        sheet.paste(im, (x, y)); d.text((x + 10, y + th + 8), f"{p['name']}  ({p['id']})", font=font(24), fill="#fff")
    out = PJ.w("ref", "looks.jpg"); sheet.save(out, quality=90)
    print("색감 비교:", out, f"({sid} {t:.0f}초)  프리셋 id:", ", ".join(p["id"] for p in presets))


def framing(PJ, ids):
    from PIL import Image, ImageDraw
    P = PJ.load(); S = dict(PJ.style(), **(P.get("style") or {}))
    reels = [r for r in P["reels"] if r.get("clips") and (ids == ["all"] or r["id"] in ids)]
    if not reels: raise SystemExit("그런 릴스가 없습니다.")
    tmp = PJ.w("ref", "tmp"); os.makedirs(tmp, exist_ok=True)
    logo = Image.open(PJ.logo).convert("RGBA") if (PJ.logo and S.get("logo")) else None
    K = 0.25; cw, chh = int(1080 * K), int(1920 * K); cells = []
    for r in reels:
        picks = [0] if len(r["clips"]) == 1 else [0, len(r["clips"]) // 2]
        subs = reel_subs(r); acc = 0; starts = []
        for c in r["clips"]: starts.append(acc); acc += c["out"] - c["in"]
        for k in picks:
            c = r["clips"][k]; src = PJ.sources[c["src"]]; sw, sh = src.get("w", 1920), src.get("h", 1080)
            t = (c["in"] + c["out"]) / 2
            fr = src_frame(PJ, c["src"], t, tmp)
            canvas = Image.new("RGB", (1080, 1920), "#000")
            if not isinstance(fr, bytes):
                im = Image.fromarray(fr); sx = im.width / sw
                x, y, w, h = crop_rect(c, S, sw, sh)
                canvas.paste(im.crop((round(x * sx), round(y * sx), round((x + w) * sx), round((y + h) * sx))).resize((1080, int(S["videoH"])), Image.LANCZOS), (0, int(S["videoY"])))
            d = ImageDraw.Draw(canvas)
            tl = title_lines(r.get("title") or "", S["titleSize"], S)
            for i, line in enumerate(tl):
                d.text((540, S["titleY"] - (len(tl) - 1 - i) * S["titleSize"] * 1.25), line, font=(font_s(S, S["titleSize"]) if S.get("font") == "nanumneo" else font(S["titleSize"], "SemiBold")), fill="#fff", anchor="mm")
            tr = starts[k] + (t - c["in"])
            sub = next((s for s in subs if s[0] <= tr < s[1]), None)
            if sub:
                if sub[2]: d.text((540, S["koY"]), sub[2].replace("*", ""), font=font_s(S, S["koSize"]), fill="#fff", anchor="mm", stroke_width=int(S["outline"]), stroke_fill="#000")
                if sub[3] and S.get("showEn"): d.text((540, S["enY"]), sub[3], font=font_s(S, S["enSize"]), fill="#fff", anchor="mm", stroke_width=int(S["outline"]), stroke_fill="#000")
            if S.get("nameCard") and r.get("speaker"):
                d.text((540, S.get("nameY", 1330)), r["speaker"], font=font_s(S, S.get("nameSize", 34)), fill="#bbbbbb", anchor="mm")
            if logo: canvas.paste(logo, (int(S["logoX"]), int(S["logoY"])), logo)
            cells.append((f"{r['id']} · {k + 1}번 컷", canvas.resize((cw, chh), Image.LANCZOS)))
    cols = min(8, len(cells)); rows = -(-len(cells) // cols)
    sheet = Image.new("RGB", (cw * cols, (chh + 30) * rows), "#222"); d = ImageDraw.Draw(sheet)
    for i, (label, im) in enumerate(cells):
        x, y = (i % cols) * cw, (i // cols) * (chh + 30)
        sheet.paste(im, (x, y)); d.text((x + 6, y + chh + 4), label, font=font(18), fill="#ffd35a")
    out = PJ.w("ref", "framing.jpg"); sheet.save(out, quality=88)
    print("구도 확인:", out, f"(릴스 {len(reels)}개, 그림 {len(cells)}장)")


def main():
    utf8()
    if len(sys.argv) < 3: raise SystemExit(__doc__)
    PJ = Project(sys.argv[1]); cmd = sys.argv[2]; rest = sys.argv[3:]
    os.makedirs(PJ.w("ref"), exist_ok=True)
    if cmd == "looks":
        sid = rest[0] if rest else next(iter(PJ.sources))
        looks(PJ, sid, float(rest[1]) if len(rest) > 1 else None)
    elif cmd == "framing":
        framing(PJ, (rest[0] if rest else "all").split(","))
    elif cmd == "source":
        from PIL import Image
        tmp = PJ.w("ref", "tmp"); os.makedirs(tmp, exist_ok=True)
        for t in rest[1].split(","):
            fr = src_frame(PJ, rest[0], float(t), tmp)
            if isinstance(fr, bytes): print("못 뽑음:", t); continue
            out = PJ.w("ref", f"src_{rest[0]}_{float(t):.0f}.jpg"); Image.fromarray(fr).save(out, quality=90); print(out)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
