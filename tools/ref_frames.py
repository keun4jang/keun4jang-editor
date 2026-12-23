"""레퍼런스(따라 할 완성본 릴스)에서 화면 배치를 잰다.
사용: python tools/ref_frames.py <프로젝트 폴더> <레퍼런스 영상> [--logo x,y,w,h]
- 작업/ref/ref_01.jpg … 6장(고르게 뽑은 장면, 1080x1920 기준) 과 ref_sheet.jpg(한 장에 모은 것)를 만든다 → 직접 열어 본다.
- 자동으로 잰 값을 찍는다: 영상 상자(움직이는 부분)의 위·아래, 그 위쪽의 고정 글자(제목) 위치, 아래쪽의 고정 그림(로고) 위치.
  이 값은 짐작이다. 그림을 보고 맞는지 확인한 뒤 init_project 의 style 로 넘긴다.
- --logo x,y,w,h (1080x1920 기준): 그 부분을 작업/ref/logo_from_ref.png 로 잘라 낸다(검은 바탕 로고를 레퍼런스에서 따올 때).
style 값의 뜻: titleY=제목 마지막 줄의 세로 가운데, videoY=영상 상자 위쪽, videoH=영상 상자 높이, koY/enY=자막 줄 세로 가운데, logoX/logoY=로고 왼쪽 위.
"""
import os, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Project, utf8   # noqa: E402
from probe import probe   # noqa: E402


def grab(path, t):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1",
                          "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
                          "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(1920, 1080, 3) if len(raw) == 1080 * 1920 * 3 else None


def runs(mask, min_len):
    out, a = [], None
    for i, v in enumerate(list(mask) + [False]):
        if v and a is None: a = i
        if not v and a is not None:
            if i - a >= min_len: out.append((a, i - 1))
            a = None
    return out


def main():
    utf8()
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) < 2: raise SystemExit(__doc__)
    import numpy as np
    from PIL import Image
    PJ = Project(args[0]); ref = PJ.abs(args[1])
    info = probe(ref)
    if not info: raise SystemExit("레퍼런스를 읽지 못했습니다: " + ref)
    out = PJ.w("ref"); os.makedirs(out, exist_ok=True)
    d = info["duration"]; n = 6
    frames = [f for f in (grab(ref, d * (i + 0.5) / n) for i in range(n)) if f is not None]
    if not frames: raise SystemExit("장면을 뽑지 못했습니다.")
    for i, f in enumerate(frames, 1): Image.fromarray(f).save(os.path.join(out, f"ref_{i:02d}.jpg"), quality=90)
    sheet = Image.new("RGB", (360 * len(frames), 640))
    for i, f in enumerate(frames): sheet.paste(Image.fromarray(f).resize((360, 640)), (360 * i, 0))
    sheet.save(os.path.join(out, "ref_sheet.jpg"), quality=88)
    print(f"레퍼런스: {info['w']}x{info['h']} {d:.1f}초 {info['fps_num']:g}fps → {out}/ref_01~{len(frames):02d}.jpg, ref_sheet.jpg")

    st = np.stack(frames).astype(np.float32)
    lum = st.mean(3)                                    # (n, 1920, 1080)
    var = lum.std(0)                                    # 시간에 따라 바뀌는 정도
    mean = lum.mean(0)
    # 영상 상자 = 가로로 거의 다 채워진 줄(검은 바탕이 아닌 점이 70% 이상). 제목·로고 줄은 글자만 있어 듬성듬성하다.
    mov = runs(((mean > 14) | (var > 6)).mean(1) > 0.7, 200)
    if mov:
        y0, y1 = max(mov, key=lambda r: r[1] - r[0])
        cols = np.where(var[y0:y1 + 1].mean(0) > 6)[0]
        print(f"영상 상자(짐작): videoY={y0}, videoH={y1 - y0 + 1}  (가로 {cols.min() if len(cols) else 0}~{cols.max() if len(cols) else 1079})")
        static = (var < 3) & (mean > 40)                # 안 바뀌면서 밝은 점 = 고정 글자·로고
        for name, (a, b) in (("위쪽 고정 요소(제목)", (0, y0)), ("아래쪽 고정 요소(로고)", (y1 + 1, 1920))):
            rows = runs(static[a:b].sum(1) > 2, 8)
            for r0, r1 in rows:
                xs = np.where(static[a + r0:a + r1 + 1].sum(0) > 0)[0]
                print(f"{name}: y {a + r0}~{a + r1} (가운데 {a + (r0 + r1) // 2}, 높이 {r1 - r0 + 1}), x {xs.min()}~{xs.max()} (너비 {xs.max() - xs.min() + 1})")
        print("자막은 영상 상자 안에서 바뀌므로 자동으로 못 잰다. ref_*.jpg 에서 한글·영어 줄의 세로 가운데와 글자 높이를 직접 본다(글자 크기 ≈ 한글 글자 높이 × 1.15).")
    else:
        print("영상 상자를 자동으로 찾지 못했습니다(화면 전체가 영상인 형식일 수 있음). 그림을 보고 직접 정하세요.")
    lg = next((a for a in sys.argv if a.startswith("--logo")), None)
    if lg:
        val = lg.split("=", 1)[1] if "=" in lg else sys.argv[sys.argv.index(lg) + 1]
        x, y, w, h = (int(v) for v in val.split(","))
        crop = np.median(st[:, y:y + h, x:x + w, :], 0).astype(np.uint8)       # 여러 장면의 가운데 값(잡음 줄이기)
        a = np.clip((crop.max(2).astype(np.float32) - 16) * 255 / 60, 0, 255).astype(np.uint8)   # 검은 바탕은 투명하게
        Image.fromarray(np.dstack([crop, a])).save(os.path.join(out, "logo_from_ref.png"))
        print("로고를 잘라 냈습니다:", os.path.join(out, "logo_from_ref.png"), f"→ init_project 의 logo 로 주고 style 에 logoX={x}, logoY={y}")


if __name__ == "__main__":
    main()
