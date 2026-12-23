"""릴스 내보내기: 원본에서 바로 렌더 -> <프로젝트>/완성/NN_이름.mp4
사용: python tools/export.py <프로젝트 폴더> <릴스id>       (편집기의 '이 릴스 내보내기' 버튼이 이걸 실행한다)
       python tools/export.py <프로젝트 폴더> p1,s2          (여러 개는 쉼표)
       python tools/export.py <프로젝트 폴더> all            (모든 릴스)
GPU는 쓰지 않는다(CPU libx264). 편집기 미리보기와 같은 공식으로 색·자막·위치를 맞춘다.
환경변수: EXPORT_LOW=1/0 (낮은 우선순위, 기본은 config.json 의 low_priority), EXPORT_OUT_DIR=시험용 출력 폴더(보기.html 안 만듦)
"""
import json, os, re, shutil, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import ED, DENOISE, Project, popen_flags, utf8   # noqa: E402

# libass 글자 크기 = (ascender+descender) 높이라서, 캔버스 px 크기와 맞추려면 곱해준다(Pretendard 측정값)
ASS_SCALE = float(os.environ.get("ASS_SCALE", "1.193"))
# 글꼴 고르기: style.font 가 "nanumneo" 면 나눔스퀘어 네오(굵게). 값 = (제목 글꼴, 자막 글꼴, 측정용 파일, libass 배율)
FONTS = {"pretendard": ("Pretendard SemiBold", "Pretendard Medium", "Pretendard-SemiBold.otf", ASS_SCALE),
         "nanumneo": ("NanumSquare Neo Bold", "NanumSquare Neo Bold", "NanumSquareNeo-cBd.ttf", 1.105)}


def font_of(S):
    return FONTS.get((S or {}).get("font") or "pretendard", FONTS["pretendard"])


SUB_FILL = 99   # 자막 사이 빈틈은 길이와 상관없이 앞 자막을 늘려 메운다(사용자 규칙)
SUB_SNAP = 0.3


def ass_time(t):
    t = max(0, t); h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def ass_esc(s):
    return (s or "").replace("\\", "＼").replace("{", "(").replace("}", ")").replace("\n", " ")


def crop_rect(c, S, sw, sh):
    """원본 픽셀 기준 잘라낼 영역. app.js cropRect 와 같은 규칙."""
    A = 1080 / S["videoH"]; h = sh / c.get("zoom", 1); w = h * A
    if w > sw: w = sw; h = w / A
    x = c.get("x", .5) * sw - w / 2; y = c.get("y", .5) * sh - h / 2
    x = max(0, min(sw - w, x)); y = max(0, min(sh - h, y))
    ev = lambda v: int(round(v / 2) * 2)
    w2, h2 = min(ev(w), sw // 2 * 2), min(ev(h), sh // 2 * 2)
    return ev(min(x, sw - w2)), ev(min(y, sh - h2)), w2, h2


def write_look_cube(path, preset):
    n = len(preset["r"])
    with open(path, "w") as f:
        f.write(f"LUT_1D_SIZE {n}\n")
        for i in range(n):
            f.write(f"{preset['r'][i]:.5f} {preset['g'][i]:.5f} {preset['b'][i]:.5f}\n")


def get_preset(L, default="refwarm"):
    with open(os.path.join(ED, "looks.json"), encoding="utf-8") as f:
        looks = json.load(f)
    pid = L.get("preset") or default
    return next((x for x in looks if x["id"] == pid), looks[0])


def look_filters(L, default="refwarm", cube="look.cube"):
    pr = get_preset(L, default)
    b = 2 ** L.get("exposure", 0); c = L.get("contrast", 1); w = L.get("warmth", 0); s = L.get("saturation", 1) * pr["sat"]
    ic = 0.5 - 0.5 * c
    kr, kg, kb = b * (1 + .06 * w) * c, b * c, b * (1 - .06 * w) * c
    f = ["format=gbrp16le", f"lutrgb=r='clip(val*{kr:.5f}+{ic:.5f}*maxval,0,maxval)':g='clip(val*{kg:.5f}+{ic:.5f}*maxval,0,maxval)':b='clip(val*{kb:.5f}+{ic:.5f}*maxval,0,maxval)'"]
    f.append(f"lut1d={cube}:interp=linear")
    if abs(s - 1) > 1e-3:  # SVG feColorMatrix saturate 와 같은 행렬
        m = [[.213 + .787 * s, .715 - .715 * s, .072 - .072 * s],
             [.213 - .213 * s, .715 + .285 * s, .072 - .072 * s],
             [.213 - .213 * s, .715 - .715 * s, .072 + .928 * s]]
        f.append("colorchannelmixer=" + ":".join(f"{k}={v:.5f}" for k, v in zip(
            ["rr", "rg", "rb", "gr", "gg", "gb", "br", "bg", "bb"], sum(m, []))))
    return ",".join(f)


def title_lines(t, size, S=None):
    """제목이 980px 를 넘으면 가운데에 가까운 띄어쓰기에서 두 줄로. app.js titleLines 와 같은 규칙."""
    from PIL import ImageFont
    font = ImageFont.truetype(os.path.join(ED, "fonts", font_of(S)[2]), int(size))
    m = lambda x: font.getlength(x)
    if m(t) <= 980: return [t]
    sp = [i for i, ch in enumerate(t) if ch == " "]
    if not sp: return [t]
    b = min(sp, key=lambda i: abs(m(t[:i]) - m(t) / 2))
    return [t[:b], t[b + 1:]]


def reel_subs(reel):
    """릴스 시간 기준 자막. 다음 자막까지 빈틈은 앞 자막을 늘려 메운다(컷 경계 포함). app.js reelSubs 와 같은 규칙."""
    out, acc, cuts = [], 0, []
    for c in reel["clips"]:
        for s in c.get("subs", []):
            a = max(s["s"], c["in"]); b = min(s["e"], c["out"])
            if b > a: out.append([acc + a - c["in"], acc + b - c["in"], s.get("ko"), s.get("en")])
        acc += c["out"] - c["in"]; cuts.append(acc)
    # 컷 경계 0.3초 안에서 바뀌는 자막은 컷 순간에 맞춰 바뀌게(한두 프레임 어긋나 튀는 것 방지)
    for x in out:
        k = next((t for t in cuts if abs(t - x[0]) < SUB_SNAP), None)
        if k is not None and k < x[1] - 0.2: x[0] = k
    for i, x in enumerate(out):
        if i + 1 < len(out):
            if out[i + 1][0] - x[1] < SUB_FILL: x[1] = out[i + 1][0]
        elif acc - x[1] < SUB_FILL: x[1] = acc
    return out


def write_ass(path, reel, S):
    ft, fs, _, sc = font_of(S)
    o = S["outline"]
    oa = f"{round(255 * (1 - float(S.get('outlineAlpha', 0.75)))):02X}"   # 테두리 진하기 → ASS 알파(00=불투명)
    sp = float(S.get("spacing", 0))                                        # 자간(px, 음수면 좁게)
    # 자막 뒤 검정 바: style.subBox=true, boxAlpha(0=불투명~1=투명), boxPad(바 여백)
    box = bool(S.get('subBox')); boxa = f"{round(255 * float(S.get('boxAlpha', 0))):02X}"
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,{ft},{S['titleSize']*sc:.1f},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1
Style: Ko,{fs},{S['koSize']*sc:.1f},&H00FFFFFF,&H00FFFFFF,&H{boxa if box else oa}000000,&H00000000,0,0,0,0,100,100,{sp},0,{3 if box else 1},{S.get('boxPad', 10) if box else o},0,5,0,0,0,1
Style: En,{fs},{S['enSize']*sc:.1f},&H00FFFFFF,&H00FFFFFF,&H{boxa if box else oa}000000,&H00000000,0,0,0,0,100,100,{sp},0,{3 if box else 1},{S.get('boxPad', 10) if box else o},0,5,0,0,0,1
Style: Name,{fs},{S.get('nameSize', 34)*sc:.1f},&H00BBBBBB,&H00BBBBBB,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    total = sum(c["out"] - c["in"] for c in reel["clips"])
    if reel.get("title"):
        tl = title_lines(reel["title"], S["titleSize"], S)
        ty = S["titleY"] - (len(tl) - 1) * S["titleSize"] * 1.25 / 2   # 마지막 줄이 세로 위치에 오게
        ev.append(f"Dialogue: 0,{ass_time(0)},{ass_time(total + 1)},Title,,0,0,0,,{{\\pos(540,{ty:.0f})}}" + "\\N".join(ass_esc(x) for x in tl))
    if S.get("nameCard") and reel.get("speaker"):   # 이름·소속 카드: 영상 아래 회색 한 줄, 릴스 내내. app.js draw 와 같은 위치
        ev.append(f"Dialogue: 0,{ass_time(0)},{ass_time(total + 1)},Name,,0,0,0,,{{\\pos(540,{S.get('nameY', 1330):.0f})}}{ass_esc(reel['speaker'])}")
    for t0, t1, ko, en in reel_subs(reel):
        if ko:
            ev.append(f"Dialogue: 1,{ass_time(t0)},{ass_time(t1)},Ko,,0,0,0,,{{\\pos(540,{S['koY']})\\fsp{sp:g}}}{ass_esc(ko).replace('*', '')}")
        if en and S.get("showEn", True):
            ev.append(f"Dialogue: 1,{ass_time(t0)},{ass_time(t1)},En,,0,0,0,,{{\\pos(540,{S['enY']})\\fsp{sp * S['enSize'] / S['koSize']:.2f}}}{ass_esc(en).replace('*', '')}")
    with open(path, "w", encoding="utf-8-sig") as f:
        f.write(head + "\n".join(ev) + "\n")
    return total


def safe(s):
    return re.sub(r'[\\/:*?"<>|]', "", s or "").strip()[:40] or "릴스"


def out_name(P, reel):
    return f"{P['reels'].index(reel) + 1:02d}_{safe(reel.get('name') or reel.get('title'))}.mp4"


EXPORT_DEFAULTS = {"codec": "h264", "crf": 18, "preset": "medium", "size": 1080, "fps": "source", "audio_kbps": 192}


def export_settings(PJ):
    """내보내기 형식(config.json "export"). 빠진 값은 기본값(H.264, 1080x1920, 원본 fps, CRF 18, AAC 192k)."""
    e = dict(EXPORT_DEFAULTS, **(PJ.cfg.get("export") or {}))
    e["size"] = int(e["size"]); e["crf"] = int(e["crf"]); e["audio_kbps"] = int(e["audio_kbps"])
    return e


def export(PJ, P, reel):
    S = dict(PJ.style(), **(P.get("style") or {}))
    default_look = PJ.cfg.get("default_look") or "refwarm"
    missing = sorted({c["src"] for c in reel["clips"] if c["src"] not in PJ.sources or not os.path.isfile(PJ.src_path(c["src"]))})
    if missing:
        print("원본을 찾지 못했습니다:", ", ".join(missing), "(작업/config.json 의 sources 확인)", flush=True); raise SystemExit(1)
    tmp = PJ.w("export_tmp", reel["id"])
    os.makedirs(tmp, exist_ok=True)
    fonts = os.path.join(tmp, "fonts")
    shutil.copytree(os.path.join(ED, "fonts"), fonts, dirs_exist_ok=True)
    write_look_cube(os.path.join(tmp, "look.cube"), get_preset(reel.get("look", {}), default_look))
    total = write_ass(os.path.join(tmp, "reel.ass"), reel, S)
    out_dir = os.environ.get("EXPORT_OUT_DIR") or PJ.out_dir; os.makedirs(out_dir, exist_ok=True)  # 시험용으로 다른 폴더에 낼 수 있음
    out = os.path.join(out_dir, out_name(P, reel))

    env_low = os.environ.get("EXPORT_LOW")
    low = PJ.low if env_low is None else env_low == "1"   # 다른 작업에 부담 안 주기: 낮은 우선순위 + 스레드 제한
    E = export_settings(PJ)
    fps = PJ.fps if str(E["fps"]) == "source" else str(E["fps"])
    args = ["ffmpeg", "-y", "-v", "error", "-progress", "pipe:1", "-nostats"] + (["-filter_threads", "2"] if low else [])
    fl = []; n = len(reel["clips"]); look = look_filters(reel.get("look", {}), default_look)
    pre = {}                                             # 원본마다 색 변환 필터(LUT 는 임시 폴더에 복사)
    for k, sid in enumerate(sorted({c["src"] for c in reel["clips"]})):
        f, lut = PJ.color_prefilter(sid, f"lut{k}.cube")
        if lut: shutil.copy2(lut, os.path.join(tmp, f"lut{k}.cube"))
        pre[sid] = f + "," if f else ""
    # 소리 디졸브: 컷마다 1프레임 동안 앞뒤 클립 소리를 겹쳐 넘긴다(영상은 그대로 딱 바뀜).
    # 클립 소리를 컷 앞뒤로 반 프레임씩 더 가져와 acrossfade 로 겹치면, 전체 길이와 영상 싱크는 그대로다.
    XF = float(PJ.cfg.get("audio_xfade", 1)) / PJ.fps_num; XH = XF / 2   # 소리 디졸브 길이(프레임). 기본 1
    for i, c in enumerate(reel["clips"]):
        src = PJ.sources[c["src"]]; sw, sh = src.get("w", 1920), src.get("h", 1080)
        d = c["out"] - c["in"]
        s0 = max(0.0, c["in"] - XH); o = c["in"] - s0          # 입력 시작을 반 프레임 앞으로
        head = min(o, XH) if i > 0 else 0.0                     # 앞 클립과 겹칠 소리
        tail = XH if i < n - 1 else 0.0                         # 뒤 클립과 겹칠 소리
        args += ["-ss", f"{s0:.3f}", "-t", f"{o + d + XH + 0.05:.3f}", "-i", PJ.src_path(c["src"])]
        x, y, w, h = crop_rect(c, S, sw, sh)
        fl.append(f"[{i}:v:0]trim=start={o:.4f}:duration={d:.4f},setpts=PTS-STARTPTS,{pre[c['src']]}crop={w}:{h}:{x}:{y},scale=1080:{S['videoH']}:flags=lanczos,{look},"
                  f"setsar=1,fps={fps},format=yuv420p[v{i}]")
        fl.append(f"[{i}:a:0]atrim=start={o - head:.4f}:duration={d + head + tail:.4f},asetpts=PTS-STARTPTS,aresample=48000,"
                  f"aformat=channel_layouts=stereo,volume={c.get('gain', 0)}dB[a{i}]")
    logo = PJ.logo if S.get("logo", True) else None
    if logo:
        shutil.copy2(logo, os.path.join(tmp, "logo.png"))
        args += ["-loop", "1", "-i", "logo.png"]
    fl.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[vc]")
    prev = "a0"
    for i in range(1, n):
        fl.append(f"[{prev}][a{i}]acrossfade=d={XF:.4f}:c1=tri:c2=tri[x{i}]"); prev = f"x{i}"
    fl.append(f"[{prev}]afade=t=in:d=0.015,afade=t=out:st={max(0, total - 0.03):.3f}:d=0.03[ac]")
    fl.append(f"[vc]pad=1080:1920:0:{S['videoY']}:black,subtitles=reel.ass:fontsdir=fonts[vs]")
    if logo:
        fl.append(f"[vs][{n}:v]overlay={S['logoX']}:{S['logoY']}:shortest=1,format=yuv420p[vb]")
    else:
        fl.append("[vs]null[vb]")
    if E["size"] != 1080:   # 완성본 크기 바꾸기(화면 배치는 1080x1920 기준으로 그린 뒤 줄이거나 키운다)
        fl.append(f"[vb]scale={E['size']}:{E['size'] * 16 // 9}:flags=lanczos[vo]")
    else:
        fl.append("[vb]null[vo]")
    # 음량: 순간 피크는 가끔 넘어도 되고 평균이 0dB 아래면 됨 → 크게(약 -7 LUFS, 평균 RMS 약 -10dB)
    # 노이즈 제거 50%: 잡음 제거 + 말 없는 틈 낮추기 → 조용한 구간 소음 약 -6dB. 편집기 프록시 소리에도 같은 처리(common.DENOISE)
    # 말소리 또렷하게: 웅웅대는 저음 컷, 탁한 중저음 살짝 덜고, 발음 대역(3k)·치찰음 대역 살짝 올림, 고르게 압축
    # 프로젝트별 소리 설정(config.json): "denoise" 가 있으면 DENOISE 대신, "audio" {"denoise","comp","post"} — denoise 는 DENOISE 대신(프록시도), comp 는 첫 압축 대신, level 은 loudnorm 대신(loudnorm 은 쉼 구간을 끌어올린다 → 카메라 오토 게인 촬영본은 고정 volume 이 낫다), post 는 마지막 리미터 앞에 붙인다(쉼 구간 잡음 낮추기 등)
    A = PJ.cfg.get("audio") or {}
    dn = A.get("denoise") or DENOISE
    post = ("," + A["post"]) if A.get("post") else ""
    voice = (dn + ",equalizer=f=250:t=q:w=1:g=-3,equalizer=f=3000:t=q:w=1.2:g=3.5,"
             "equalizer=f=7000:t=q:w=1:g=1.5," + A.get("comp", "acompressor=threshold=-30dB:ratio=5:attack=5:release=150:makeup=6"))
    # 원본별 소리 고치기(config sources[].audio_fix): 예) 옷에 붙인 마이크가 뛰면서 부딪히는 '툭툭' → 저음만 빠르게 눌러 줌
    fx = next((PJ.sources[c["src"]].get("audio_fix") for c in reel["clips"] if PJ.sources.get(c["src"], {}).get("audio_fix")), None)
    AC = "[ac]"
    if fx:
        fl.append(f"[ac]{fx}[acx]"); AC = "[acx]"
    if A.get("clean"):   # 이미 깨끗한 녹음(스튜디오·강연 영상): 잡음 제거·EQ·압축 없이 크기만 맞춘다(기본 -14 LUFS, 인스타 기준)
        fl.append(AC + (A.get("denoise") or "highpass=f=60") + "," + A.get("level", "loudnorm=I=-14:TP=-1.5:LRA=11") + ",aresample=48000" + post + "[ao]")
    else:
        fl.append(AC + voice + "," + A.get("level", "loudnorm=I=-7:TP=-0.5:LRA=4") + ",aresample=48000,acompressor=threshold=-18dB:ratio=4:attack=3:release=80:makeup=5,"
                  "alimiter=limit=0.95:attack=1:release=50:level=false" + post + ",volume=1.15,alimiter=limit=0.93:attack=0.5:release=30:level=false[ao]")
    with open(os.path.join(tmp, "filter.txt"), "w", encoding="utf-8") as f:   # 클립이 많으면 명령줄이 너무 길어지므로 파일로 넘긴다
        f.write(";\n".join(fl))
    args += ["-filter_complex_script", "filter.txt", "-map", "[vo]", "-map", "[ao]", "-t", f"{total:.3f}",
             ] + (["-c:v", "libx265", "-tag:v", "hvc1"] if E["codec"] == "hevc" else ["-c:v", "libx264", "-profile:v", "high"])
    args += ["-preset", E["preset"]] + (["-threads", "3"] if low else []) + ["-crf", str(E["crf"]), "-pix_fmt", "yuv420p",
             "-r", fps, "-c:a", "aac", "-b:a", f"{E['audio_kbps']}k", "-movflags", "+faststart", out]
    with open(os.path.join(tmp, "command.txt"), "w", encoding="utf-8") as f:
        f.write(" ".join(f'"{a}"' if " " in a else a for a in args))
    print(f"내보내기 시작: {reel.get('name')} ({total:.1f}초, 클립 {n}개)", flush=True)
    p = subprocess.Popen(args, cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace",
                         creationflags=popen_flags(low))
    for line in p.stdout:
        m = re.match(r"out_time_us=(\d+)", line)
        if m and total > 0:
            print(f"PROGRESS {min(99, int(int(m.group(1)) / 1e6 / total * 100))}", flush=True)
    err = p.stderr.read(); p.wait()
    if p.returncode != 0:
        print(err, flush=True); raise SystemExit(1)
    print("PROGRESS 100"); print(f"OUTPUT {out}", flush=True)
    return out


def make_gallery(PJ, P):
    """완성/보기.html: 내보낸 릴스를 한 페이지에서 본다"""
    import html
    out_dir = PJ.out_dir
    name = html.escape(PJ.cfg.get("name") or os.path.basename(PJ.root))
    items = []
    for i, r in enumerate(P["reels"], 1):
        f = os.path.join(out_dir, out_name(P, r))
        if not os.path.exists(f): continue
        d = sum(c["out"] - c["in"] for c in r["clips"])
        items.append(f"""<div class="card"><video src="{html.escape(os.path.basename(f))}" controls preload="metadata"></video>
<b>{i:02d}. {html.escape(r.get('title',''))}</b><span>{html.escape(r.get('speaker',''))} · {d:.0f}초 · {html.escape(r.get('status',''))}</span>
<span class="f">{html.escape(os.path.basename(f))}</span></div>""")
    page = f"""<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>{name} 릴스 완성본</title>
<style>body{{background:#0b0b0b;color:#eee;font-family:Pretendard,'Malgun Gothic',sans-serif;margin:24px}}h1{{color:#d9a21b;font-size:22px}}
.grid{{display:flex;flex-wrap:wrap;gap:20px}}.card{{width:270px;display:flex;flex-direction:column;gap:4px}}video{{width:270px;height:480px;background:#000;border-radius:8px}}
span{{color:#999;font-size:13px}}.f{{font-size:11px;color:#666}}</style>
<h1>{name} 릴스 · 완성본 {len(items)}개</h1><p style="color:#888">만든 시각 {time.strftime('%Y-%m-%d %H:%M')} · 파일은 이 폴더에 있습니다</p>
<div class="grid">{''.join(items)}</div></html>"""
    with open(os.path.join(out_dir, "보기.html"), "w", encoding="utf-8") as fp:
        fp.write(page)
    print("GALLERY", os.path.join(out_dir, "보기.html"), flush=True)


def main():
    utf8()
    if len(sys.argv) < 3:
        raise SystemExit("사용: python tools/export.py <프로젝트 폴더> <릴스id | id,id | all>")
    PJ = Project(sys.argv[1])
    P = PJ.load()
    target = sys.argv[2]
    ids = target.split(",")
    reels = P["reels"] if target == "all" else [r for r in P["reels"] if r["id"] in ids]
    if not reels: raise SystemExit("그런 릴스가 없습니다: " + target)
    failed = 0
    for r in reels:
        if r.get("clips"):
            try: export(PJ, P, r)
            except SystemExit: failed += 1; print("실패:", r.get("name"), flush=True)
    if not os.environ.get("EXPORT_OUT_DIR"): make_gallery(PJ, P)
    if failed: raise SystemExit(1)


if __name__ == "__main__":
    main()
