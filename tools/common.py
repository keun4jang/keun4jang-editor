"""공통: 프로젝트 폴더와 설정(작업/config.json) 읽기, 원본 찾기, 색 변환 필터.

프로젝트 폴더 = 촬영본이 있는 폴더. 편집 내용과 중간 파일은 모두 그 안의 `작업/` 에 둔다.
편집기 코드는 이 저장소(KIT)에 있고 프로젝트 폴더로 복사하지 않는다.
"""
import json, os, re, subprocess, sys, time

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ED = os.path.join(KIT, "editor")
WORK_DIR = "작업"
VIDEO_EXT = (".mp4", ".mov", ".mxf", ".mkv", ".m4v", ".avi", ".mts", ".webm")
REGISTRY = os.path.join(os.path.expanduser("~"), ".reels-editor", "projects.json")

# 기본 화면 배치(완성본 1080x1920 픽셀). init_project 가 config.json / project.json 에 적는다.
STYLE_PRESETS = {
    # 가운데 16:9 영상(기본으로 쓰는 배치)
    "wide": dict(titleSize=60, titleY=575, videoY=656, videoH=608, koSize=46, enSize=36, koY=1110, enY=1170,
                 outline=3, showEn=True, logo=True, logoX=438, logoY=1566),
    # 가운데 정사각형 영상(와인모임 레퍼런스 배치)
    "square": dict(titleSize=60, titleY=337, videoY=400, videoH=1080, koSize=46, enSize=36, koY=1040, enY=1104,
                   outline=3, showEn=True, logo=True, logoX=438, logoY=1566),
}
DEFAULT_STYLE = STYLE_PRESETS["wide"]

# 말소리 노이즈 제거(50%). 프록시 소리와 내보내기에 같은 값을 써야 편집기에서 듣는 소리와 결과가 같다.
DENOISE = "highpass=f=90,afftdn=nr=9:nf=-42,agate=threshold=0.01:ratio=2:range=0.7:attack=5:release=200"


def utf8():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding="utf-8")
        except Exception:
            pass


def read_json(p, default=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(p, data, indent=1):
    """임시 파일에 쓰고 바꿔치기(쓰다 끊겨도 원래 파일이 깨지지 않게)."""
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=indent)
    os.replace(tmp, p)


def find_project(start=None):
    """start(없으면 현재 폴더)에서 위로 올라가며 작업/config.json 이 있는 폴더를 찾는다."""
    d = os.path.abspath(start or os.getcwd())
    while True:
        if os.path.isfile(os.path.join(d, WORK_DIR, "config.json")):
            return d
        up = os.path.dirname(d)
        if up == d:
            return None
        d = up


class Project:
    def __init__(self, root=None):
        found = find_project(root)
        if not found:
            raise SystemExit(f"프로젝트를 찾지 못했습니다(작업/config.json 없음): {os.path.abspath(root or os.getcwd())}\n"
                             "먼저 tools/init_project.py 로 프로젝트를 만드세요.")
        self.root = found
        self.work = os.path.join(found, WORK_DIR)
        self.cfg = read_json(os.path.join(self.work, "config.json"))
        self.sources = {s["id"]: s for s in self.cfg.get("sources", [])}

    # ---- 경로 ----
    def w(self, *a):
        return os.path.join(self.work, *a)

    def abs(self, p):
        return p if os.path.isabs(p) else os.path.normpath(os.path.join(self.root, p))

    def src_path(self, sid):
        return self.abs(self.sources[sid]["file"])

    @property
    def project_json(self):
        return self.w("project.json")

    @property
    def out_dir(self):
        return self.abs(self.cfg.get("out_dir") or "완성")

    @property
    def logo(self):
        p = self.cfg.get("logo")
        p = self.abs(p) if p else None
        return p if p and os.path.isfile(p) else None

    @property
    def fps(self):
        return self.cfg.get("fps") or "30000/1001"

    @property
    def fps_num(self):
        a, _, b = self.fps.partition("/")
        return float(a) / float(b or 1)

    @property
    def low(self):
        return bool(self.cfg.get("low_priority", True))

    def style(self):
        return dict(DEFAULT_STYLE, **(self.cfg.get("style") or {}))

    def load(self):
        return read_json(self.project_json, {"version": 1, "reels": []})

    def save(self, P):
        write_json(self.project_json, P)

    # ---- 색 ----
    def color_prefilter(self, sid, lut_name):
        """원본을 일반 색(Rec.709)으로 바꾸는 ffmpeg 필터와, 작업 폴더에 복사해 둘 LUT 파일 경로를 돌려준다.
        필터 안에서는 한글·공백 경로를 피하려고 LUT 를 lut_name 이라는 이름으로 복사해 상대 경로로 쓴다."""
        color = (self.sources[sid].get("color") or "none").strip()
        if color in ("none", "709", ""):
            return "", None
        if color == "slog3":
            return f"lut3d={lut_name}", os.path.join(ED, "slog3_709.cube")
        if color in ("hdr", "hlg"):   # 아이폰·미러리스 HDR(HLG, PQ) -> 일반 색. 파일에 적힌 색 정보를 따른다
            return ("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,"
                    "zscale=t=bt709:m=bt709:r=tv,format=yuv420p10le"), None
        if color.lower().endswith(".cube"):
            return f"lut3d={lut_name}", self.abs(color)
        raise SystemExit(f"알 수 없는 색 설정: {color} (none / slog3 / hdr / <파일>.cube)")


def proxy_size(w, h):
    """편집기용 저해상도 크기: 짧은 변 540, 짝수."""
    ev = lambda v: int(round(v / 2) * 2)
    return (ev(w * 540 / h), 540) if w >= h else (540, ev(h * 540 / w))


def popen_flags(low):
    return 0x40 if (low and os.name == "nt") else 0   # IDLE_PRIORITY_CLASS


def run_ffmpeg(args, low=True, cwd=None, total=None, label=""):
    """ffmpeg 를 돌리며 진행률을 한 줄씩 찍는다. 실패하면 예외."""
    cmd = ["ffmpeg", "-y", "-v", "error", "-progress", "pipe:1", "-nostats"] + args
    p = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                         errors="replace", creationflags=popen_flags(low))
    last = 0
    for line in p.stdout:
        m = re.match(r"out_time_us=(\d+)", line)
        if m and total and time.time() - last > 20:
            last = time.time()
            t = int(m.group(1)) / 1e6
            print(f"{label} {t / 60:.1f}/{total / 60:.1f}분 ({min(100, t / total * 100):.0f}%)", flush=True)
    err = p.stderr.read()
    p.wait()
    if p.returncode != 0:
        raise RuntimeError(err.strip()[-2000:])


def register(root, name):
    """최근 프로젝트 목록(~/.reels-editor/projects.json)에 올린다. '편집 시작'이 다른 폴더에서도 찾을 수 있게."""
    reg = read_json(REGISTRY, []) or []
    root = os.path.abspath(root)
    reg = [r for r in reg if os.path.normcase(r.get("root", "")) != os.path.normcase(root)]
    reg.insert(0, {"root": root, "name": name, "opened": time.strftime("%Y-%m-%d %H:%M")})
    write_json(REGISTRY, reg[:50])
