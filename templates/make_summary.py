"""가로 16:9 요약 영상 만들기.
사용: python 작업/make_summary.py 작업/summary.json [--preview]
summary.json: {"src": "...mp4", "out": "...mp4", "transcript": "...json",
  "segments": [[start, end], ...],                      # 원본 초
  "tighten": 0.4,                                       # 구간 안 말 사이 빈틈이 이보다 길면 잘라 냄(초). 0 이면 안 함
  "subs": [[start, end, "한글", "English"], ...],       # 원본 초
  "winners": [{"t": 원본초, "group": "KR"|"INT", "name": "이름", "sub": "@아이디 · 지역"}]}
  - 당첨자: t 순간 가운데 큰 이름(2.6초) + 왼쪽 명단에 한 줄씩 쌓임
"""
import json, os, subprocess, sys

LOGO = "C:/Projects/reels-editor/assets/logos/logo.png"   # 쓸 로고 PNG 위치로 바꾼다
W, H = 1280, 720
PAD_IN, PAD_OUT = 0.10, 0.16


def ts(t):
    t = max(0, t); h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def esc(s):
    return s.replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", "\\N")


def tighten(segs, words, gap):
    """구간마다 말한 단어만 남기고 gap 넘는 빈틈은 잘라 낸다."""
    out = []
    for a, b in segs:
        ws = [(max(a, w["s"] - PAD_IN), min(b, w["e"] + PAD_OUT)) for w in words if w["e"] > a and w["s"] < b]
        if not ws: out.append([a, b]); continue
        runs = [list(ws[0])]
        for s, e in ws[1:]:
            if s - runs[-1][1] <= gap: runs[-1][1] = max(runs[-1][1], e)
            else: runs.append([s, e])
        runs[0][0] = min(runs[0][0], max(a, runs[0][0]))
        out += [r for r in runs if r[1] - r[0] > 0.12]
    return out


def main():
    cfg = json.load(open(sys.argv[1], encoding="utf-8"))
    preview = "--preview" in sys.argv
    segs = cfg["segments"]
    if cfg.get("tighten") and cfg.get("transcript"):
        tr = json.load(open(cfg["transcript"], encoding="utf-8"))
        words = [w for s in tr["segments"] for w in s.get("words", [])]
        segs = tighten(segs, words, cfg["tighten"])
    offs, acc = [], 0.0
    for a, b in segs:
        offs.append(acc); acc += b - a
    total = acc

    def src2out(t):
        for (a, b), o in zip(segs, offs):
            if t < a: return o
            if t <= b: return o + t - a
        return total

    ev = []
    for s0, s1, ko, en in cfg["subs"]:
        for (a, b), o in zip(segs, offs):
            x0, x1 = max(s0, a), min(s1, b)
            if x1 - x0 > 0.1:
                txt = "{\\rKO}" + esc(ko) + ("\\N{\\rEN}" + esc(en) if en else "")
                ev.append(f"Dialogue: 0,{ts(x0 - a + o)},{ts(x1 - a + o)},KO,,0,0,0,,{txt}")

    # 당첨자: 가운데 큰 이름 + 왼쪽 명단
    wins = sorted(cfg.get("winners", []), key=lambda w: w["t"])
    X, Y0, LH = 34, 92, 29
    lines = []                                    # (등장 시각, 텍스트, 스타일)
    cnt = {"KR": 0, "INT": 0}
    head = {"KR": "KOREAN HOSTS", "INT": "INTERNATIONAL HOSTS"}
    for w in wins:
        t = src2out(w["t"])
        g = w["group"]
        if cnt[g] == 0:
            lines.append((t, head[g], "LISTH"))
        cnt[g] += 1
        lines.append((t, f"{cnt[g]}. {w['name']}", "LIST"))
        # 가운데 큰 이름
        big = ("{\\an5\\pos(640,330)\\fad(120,250)\\fscx70\\fscy70\\t(0,180,\\fscx108\\fscy108)\\t(180,320,\\fscx100\\fscy100)}"
               + esc(w["name"]) + "\\N{\\rBIG2}" + esc(w.get("sub", "")))
        ev.append(f"Dialogue: 2,{ts(t)},{ts(min(total, t + 2.6))},BIG,,0,0,0,,{big}")
    y = Y0
    for i, (t, txt, st) in enumerate(lines):
        if st == "LISTH" and i: y += 10
        hi = "{\\1c&H4AC6E8&}" if st == "LIST" else ""
        # 막 추가된 줄은 1.2초 동안 노랗게 강조 후 흰색
        if st == "LIST":
            ev.append(f"Dialogue: 1,{ts(t)},{ts(min(total, t + 1.2))},{st},,0,0,0,,{{\\an7\\pos({X},{y})\\fad(200,0)}}{hi}{esc(txt)}")
            if t + 1.2 < total:
                ev.append(f"Dialogue: 1,{ts(t + 1.2)},{ts(total)},{st},,0,0,0,,{{\\an7\\pos({X},{y})}}{esc(txt)}")
        else:
            ev.append(f"Dialogue: 1,{ts(t)},{ts(total)},{st},,0,0,0,,{{\\an7\\pos({X},{y})\\fad(200,0)}}{esc(txt)}")
        y += LH

    ass = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: KO,Pretendard Bold,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,46,1
Style: EN,Pretendard Medium,27,&H00D8F5FF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2.4,1,2,60,60,46,1
Style: BIG,Pretendard Bold,104,&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,0,0,1,6,3,5,40,40,40,1
Style: BIG2,Pretendard SemiBold,36,&H004AC6E8,&H00FFFFFF,&H00000000,&H90000000,0,0,0,0,100,100,0,0,1,3.5,2,5,40,40,40,1
Style: LIST,Pretendard SemiBold,23,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2.2,1,7,30,30,30,1
Style: LISTH,Pretendard Bold,17,&H00E8D8A0,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,1.5,0,1,2,1,7,30,30,30,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
""" + "\n".join(ev) + "\n"
    wd = os.path.dirname(os.path.abspath(sys.argv[1]))
    open(os.path.join(wd, "summary.ass"), "w", encoding="utf-8").write(ass)

    n = len(segs)
    fl = ["[0:v]split=%d%s" % (n, "".join(f"[sv{i}]" for i in range(n))),
          "[0:a]asplit=%d%s" % (n, "".join(f"[sa{i}]" for i in range(n)))]
    for i, (a, b) in enumerate(segs):
        fl.append(f"[sv{i}]trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS[v{i}]")
        fl.append(f"[sa{i}]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, b - a - 0.03):.3f}:d=0.03[a{i}]")
    fl.append("".join(f"[v{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[vc][ac]")
    fl.append(f"[vc]scale={W}:{H},fps=30,format=yuv420p[vb]")
    fl.append("[1:v]scale=150:-1,format=rgba,colorchannelmixer=aa=0.92[lg]")
    fl.append("[vb][lg]overlay=W-w-28:24[vl]")
    fl.append("[vl]subtitles=summary.ass:fontsdir=fonts[vo]")
    fl.append("[ac]highpass=f=85,lowpass=f=14000,afftdn=nr=12:nf=-40,"
              "equalizer=f=220:t=q:w=1:g=2,equalizer=f=3200:t=q:w=1.2:g=3,equalizer=f=6500:t=q:w=2:g=-1.5,"
              "acompressor=threshold=-20dB:ratio=3.5:attack=8:release=120:makeup=4,"
              "loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000[ao]")
    out = cfg["out"] if not preview else cfg["out"].replace(".mp4", "_미리보기.mp4")
    cmd = ["ffmpeg", "-v", "error", "-stats", "-y", "-i", cfg["src"], "-loop", "1", "-i", LOGO,
           "-filter_complex", ";".join(fl), "-map", "[vo]", "-map", "[ao]", "-shortest",
           "-c:v", "libx264", "-preset", "veryfast" if preview else "slow", "-crf", "26" if preview else "18",
           "-r", "30", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]
    subprocess.run(cmd, cwd=wd, check=True)
    print("DONE", out, f"{total:.1f}s, {n} cuts")


main()
