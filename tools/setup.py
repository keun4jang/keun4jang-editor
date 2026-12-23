"""준비물 확인: ffmpeg, 파이썬 꾸러미.
사용: python tools/setup.py            확인만
       python tools/setup.py --install  없는 파이썬 꾸러미를 설치(pip)
ffmpeg 가 없으면: Windows `winget install Gyan.FFmpeg`, Mac `brew install ffmpeg` (설치 뒤 새 터미널에서 다시 확인)
"""
import importlib.util, shutil, subprocess, sys

NEED = [("faster_whisper", "faster-whisper", "받아쓰기"), ("numpy", "numpy", "오디오·파형"), ("PIL", "pillow", "제목 줄바꿈·확인 그림"),
        ("cv2", "opencv-python", "얼굴 찾기(초안 구도)")]


def main():
    try: sys.stdout.reconfigure(encoding="utf-8")
    except Exception: pass
    ok = True
    if sys.version_info < (3, 9): print("✗ 파이썬 3.9 이상이 필요합니다:", sys.version.split()[0]); ok = False
    else: print("✓ 파이썬", sys.version.split()[0])
    for tool in ("ffmpeg", "ffprobe"):
        if shutil.which(tool):
            v = subprocess.run([tool, "-version"], capture_output=True, text=True).stdout.split("\n")[0]
            print("✓", v[:60])
        else: print(f"✗ {tool} 없음"); ok = False
    if shutil.which("ffmpeg"):
        f = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True).stdout
        for flt in ("subtitles", "lut3d", "loudnorm", "afftdn", "zscale"):
            if f" {flt} " not in f:
                print(f"✗ ffmpeg 에 {flt} 필터가 없습니다(전체 빌드를 설치하세요)" + (" — HDR 촬영본에만 필요" if flt == "zscale" else ""))
                if flt != "zscale": ok = False
    miss = [(m, p, why) for m, p, why in NEED if importlib.util.find_spec(m) is None]
    for m, p, why in NEED:
        print(("✗ " if (m, p, why) in miss else "✓ ") + p + f" ({why})")
    if miss and "--install" in sys.argv:
        r = subprocess.run([sys.executable, "-m", "pip", "install"] + [p for _, p, _ in miss])
        if r.returncode == 0: miss = []
    if miss: ok = False; print("설치: python tools/setup.py --install")
    print("SETUP_OK" if ok else "SETUP_INCOMPLETE")
    raise SystemExit(0 if ok else 1)


if __name__ == "__main__":
    main()
