"""몽타주 스튜디오 서버.  python studio/server.py  (어느 폴더에서든)
- 편집 내용: 작업/project.json (저장할 때마다 원자적으로 쓰고, 작업/backup/ 에 시점별 사본)
- 바깥(Claude)에서 project.json 을 고치면 편집기가 몇 초 안에 다시 불러온다.
"""
import json, os, subprocess, sys, threading, time, socket, re, shutil, webbrowser, glob, hashlib
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import unquote, urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__))
W_DIR = os.path.dirname(HERE)
os.chdir(W_DIR)
WEB = os.path.join(HERE, "web")
PROJECT = "project.json"
LOCK = threading.Lock()
STATE = {"last_backup": 0, "last_log": 0, "saves": 0}
MIME = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".mp4": "video/mp4",
        ".jpg": "image/jpeg", ".png": "image/png", ".ttf": "font/ttf", ".otf": "font/otf", ".svg": "image/svg+xml"}


SFX_DUR = {}
MIX_LOCK = threading.Lock()
sys.path.insert(0, HERE)


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def backup(reason):
    os.makedirs("backup", exist_ok=True)
    name = f"backup/project_{time.strftime('%Y%m%d_%H%M%S')}.json"
    shutil.copy(PROJECT, name)
    files = sorted(glob.glob("backup/project_2*.json"))
    for f in files[:-300]:
        os.remove(f)
    STATE["last_backup"] = time.time()
    return name


def log_change(msg):
    os.makedirs("logs", exist_ok=True)
    with open("logs/changes.log", "a", encoding="utf-8") as f:
        f.write(f"{now()} {msg}\n")
    # 터미널(Claude)에서 이어 갈 때 볼 수 있게 자동기록에도 남긴다(1분에 한 번까지)
    if time.time() - STATE["last_log"] > 60:
        STATE["last_log"] = time.time()
        with open("자동기록.md", "a", encoding="utf-8") as f:
            f.write(f"- {time.strftime('%m-%d %H:%M:%S')} [편집기] {msg}\n")


def summarize(old, new):
    try:
        out = []
        om = {r["id"]: r for r in old.get("reels", [])}
        for r in new.get("reels", []):
            if json.dumps(om.get(r["id"]), sort_keys=True) != json.dumps(r, sort_keys=True):
                out.append(r["name"])
        if json.dumps(old.get("color"), sort_keys=True) != json.dumps(new.get("color"), sort_keys=True):
            out.append("전체 색")
        return "저장: " + (", ".join(out) if out else "변경 없음")
    except Exception:
        return "저장"


def write_project(data):
    with LOCK:
        try:
            old = json.load(open(PROJECT, encoding="utf-8"))
        except Exception:
            old = {}
        tmp = PROJECT + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, PROJECT)
        STATE["saves"] += 1
        msg = summarize(old, data)
        log_change(msg)
        if time.time() - STATE["last_backup"] > 20:
            backup("auto")
        return os.path.getmtime(PROJECT)


def watch_external():
    """Claude 등 바깥에서 고친 project.json 도 백업한다."""
    last = os.path.getmtime(PROJECT) if os.path.exists(PROJECT) else 0
    while True:
        time.sleep(2)
        try:
            m = os.path.getmtime(PROJECT)
            if m != last:
                last = m
                if time.time() - STATE["last_backup"] > 20:
                    backup("external")
        except Exception:
            pass


def make_thumbs():
    os.makedirs("thumbs", exist_ok=True)
    src = json.load(open("sources.json", encoding="utf-8"))
    for sid, s in src.items():
        out = s["thumb"]
        inp = s["proxy"] if os.path.exists(s["proxy"]) else s["path"]
        if not os.path.exists(out):
            t = s["dur"] * 0.4
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", inp, "-frames:v", "1",
                            "-vf", "scale='if(gt(iw,ih),320,-2)':'if(gt(iw,ih),-2,320)'", "-q:v", "4", out])
        strip = f"thumbs/strip2_{sid}.jpg"
        if not os.path.exists(strip):
            # 마우스로 훑어보기용: 20장을 가로로 이어 붙인 띠 (한 장 160x90, 세로 영상은 가운데에 놓음)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", inp, "-vf",
                            f"fps=20/{s['dur']:.3f},scale=320:180:force_original_aspect_ratio=decrease,"
                            "pad=320:180:(ow-iw)/2:(oh-ih)/2,tile=20x1", "-frames:v", "1", "-q:v", "5", strip])


RENDERS = {}


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def body(self):
        n = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

    def send_file(self, path):
        if not os.path.isfile(path):
            self.send_error(404)
            return
        size = os.path.getsize(path)
        ctype = MIME.get(os.path.splitext(path)[1].lower(), "application/octet-stream")
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                if m.group(1):
                    start = int(m.group(1))
                    if m.group(2):
                        end = min(int(m.group(2)), size - 1)
                else:
                    start = size - int(m.group(2))
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        length = end - start + 1
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-cache" if path.endswith((".html", ".js", ".css")) else "max-age=60")
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    def do_GET(self):
        u = urlparse(self.path)
        p = unquote(u.path)
        if p == "/":
            return self.send_file(os.path.join(WEB, "index.html"))
        if p.startswith("/web/"):
            return self.send_file(os.path.join(WEB, p[5:]))
        if p == "/api/project":
            with LOCK:
                data = json.load(open(PROJECT, encoding="utf-8"))
                m = os.path.getmtime(PROJECT)
            return self.send_json({"project": data, "mtime": m})
        if p == "/api/mtime":
            return self.send_json({"mtime": os.path.getmtime(PROJECT), "saves": STATE["saves"]})
        if p == "/api/sources":
            src = json.load(open("sources.json", encoding="utf-8"))
            for s in src.values():
                s["hasProxy"] = os.path.exists(s["proxy"])
                s["hasThumb"] = os.path.exists(s["thumb"])
                s["strip"] = f"thumbs/strip2_{s['thumb'][7:11]}.jpg"
                s["hasStrip"] = os.path.exists(s["strip"])
            return self.send_json(src)
        if p == "/api/render_status":
            out = {}
            for f in glob.glob("logs/render_*.json"):
                try:
                    out[f[12:-5]] = json.load(open(f, encoding="utf-8"))
                except Exception:
                    pass
            return self.send_json(out)
        if p == "/api/beats":
            return self.send_json(json.load(open("beats.json")) if os.path.exists("beats.json") else {})
        if p == "/api/outputs":
            fs = sorted(glob.glob("../완성/**/*.mp4", recursive=True))
            return self.send_json([{"name": os.path.basename(f), "mtime": os.path.getmtime(f)} for f in fs
                                   if not f.endswith(".rendering.mp4")])
        if p.startswith("/out/"):
            name = os.path.basename(p[5:])
            fs = [f for f in glob.glob("../완성/**/*.mp4", recursive=True) if os.path.basename(f) == name]
            return self.send_file(max(fs, key=os.path.getmtime) if fs else os.path.join("..", "완성", name))
        if p == "/api/backups":
            fs = sorted(glob.glob("backup/project_*.json"))[-60:]
            return self.send_json([os.path.basename(f) for f in reversed(fs)])
        if p == "/api/sfxlist":   # 효과음 폴더의 파일 목록(길이 포함)
            out = []
            for f in sorted(glob.glob("sfx/*.mp3") + glob.glob("sfx/*.wav") + glob.glob("sfx/*.m4a")):
                f = f.replace("\\", "/")
                if f not in SFX_DUR:
                    try:
                        SFX_DUR[f] = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f],
                                                          capture_output=True, text=True).stdout.strip() or 0)
                    except Exception:
                        SFX_DUR[f] = 0
                out.append({"file": f, "name": os.path.basename(f).rsplit(".", 1)[0], "dur": SFX_DUR[f]})
            return self.send_json(out)
        if p == "/api/stab_status":
            q = parse_qs(u.query)
            f = f"cache/stabprev_{q.get('key', [''])[0]}.mp4"
            return self.send_json({"ready": os.path.exists(f), "url": "/media/" + f})
        if p.startswith("/media/"):
            rel = os.path.normpath(p[7:])
            if rel.startswith(".."):
                return self.send_error(403)
            return self.send_file(rel)
        self.send_error(404)

    def do_PUT(self):
        if self.path == "/api/project":
            data = self.body()
            if not isinstance(data, dict) or "reels" not in data:
                return self.send_json({"error": "bad"}, 400)
            m = write_project(data)
            return self.send_json({"ok": True, "mtime": m, "time": time.strftime("%H:%M:%S")})
        self.send_error(404)

    def do_POST(self):
        p = self.path
        b = self.body()
        if p == "/api/render":
            rid = b["id"]
            args = [sys.executable, os.path.join(HERE, "render.py"), rid] + (["--preview"] if b.get("preview") else [])
            if rid in RENDERS and RENDERS[rid].poll() is None:
                return self.send_json({"ok": False, "msg": "이미 렌더링 중"})
            json.dump({"state": "대기", "pct": 0, "msg": "시작"}, open(f"logs/render_{rid}.json", "w"))
            RENDERS[rid] = subprocess.Popen(args, cwd=W_DIR, stdout=open(f"logs/render_{rid}.log", "w"),
                                            stderr=subprocess.STDOUT,
                                            creationflags=getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0))
            log_change(f"렌더 시작 {rid}{' (미리보기)' if b.get('preview') else ''}")
            return self.send_json({"ok": True})
        if p == "/api/render_all":
            ids = [r["id"] for r in json.load(open(PROJECT, encoding="utf-8"))["reels"]]
            for rid in ids:
                json.dump({"state": "대기열", "pct": 0, "msg": "차례를 기다리는 중"}, open(f"logs/render_{rid}.json", "w"))

            def run_all():
                for rid in ids:
                    args = [sys.executable, os.path.join(HERE, "render.py"), rid] + (["--preview"] if b.get("preview") else [])
                    RENDERS[rid] = subprocess.Popen(args, cwd=W_DIR, stdout=open(f"logs/render_{rid}.log", "w"),
                                                    stderr=subprocess.STDOUT,
                                                    creationflags=getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0))
                    RENDERS[rid].wait()
                log_change("5편 모두 렌더 끝")
            if any(pr.poll() is None for pr in RENDERS.values()):
                return self.send_json({"ok": False, "msg": "이미 렌더링 중이에요"})
            threading.Thread(target=run_all, daemon=True).start()
            log_change("5편 모두 렌더 시작")
            return self.send_json({"ok": True})
        if p == "/api/stab_preview":
            # 프록시에서 그 구간만 손떨방 적용한 미리보기 영상을 만든다
            src = json.load(open("sources.json", encoding="utf-8"))[b["src"]]
            tin, dur, sm = float(b["in"]), float(b["dur"]), int(b.get("smooth", 20))
            key = hashlib.md5(f"{b['src']}|{tin:.3f}|{dur:.3f}|{sm}".encode()).hexdigest()[:12]
            out = f"cache/stabprev_{key}.mp4"
            if not os.path.exists(out):
                def job():
                    trf = f"cache/stabprev_{key}.trf"
                    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{tin:.3f}", "-t", f"{dur + 0.2:.3f}",
                                    "-i", src["proxy"], "-vf", f"vidstabdetect=shakiness=6:result={trf}",
                                    "-f", "null", "-"])
                    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{tin:.3f}", "-t", f"{dur + 0.2:.3f}",
                                    "-i", src["proxy"], "-vf",
                                    f"vidstabtransform=input={trf}:smoothing={sm}:optzoom=1",
                                    "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-g", "15",
                                    out + ".tmp.mp4"])
                    if os.path.exists(out + ".tmp.mp4"):
                        os.replace(out + ".tmp.mp4", out)
                threading.Thread(target=job, daemon=True).start()
            return self.send_json({"key": key})
        if p == "/api/restore":
            name = os.path.basename(b["name"])
            backup("before-restore")
            shutil.copy(f"backup/{name}", PROJECT)
            log_change(f"복원 {name}")
            return self.send_json({"ok": True})
        if p == "/api/mix":   # 편집기 미리듣기: 완성본과 같은 소리(현장음+효과음)를 소리만 빠르게 섞는다
            rid = b["id"]
            with LOCK:
                proj = json.load(open("project.json", encoding="utf-8"))
            reel = next((r for r in proj["reels"] if r["id"] == rid), None)
            if not reel or reel.get("audio") != "clips":
                return self.send_json({"ok": False})
            sig = json.dumps([[(x.get(k)) for k in ("src", "in", "t0", "t1", "speed", "vol")] for x in reel["shots"]]
                             + [reel.get("sfx", []), reel.get("masterGain"), reel["dur"]], sort_keys=True, ensure_ascii=False)
            key = hashlib.md5(sig.encode("utf-8")).hexdigest()[:12]
            out = f"cache/mix_{rid}_{key}.m4a"
            with MIX_LOCK:
                if not os.path.exists(out):
                    try:
                        import render
                        render.mix_audio(reel, json.load(open("sources.json", encoding="utf-8")), proj.get("fps", 30), out)
                    except Exception as e:
                        return self.send_json({"ok": False, "msg": str(e)[:300]})
                    for f in glob.glob(f"cache/mix_{rid}_*.m4a"):
                        if os.path.normpath(f) != os.path.normpath(out):
                            try: os.remove(f)
                            except OSError: pass
            return self.send_json({"ok": True, "url": "/media/" + out, "key": key})
        if p == "/api/open":
            target = os.path.abspath(os.path.join(W_DIR, b.get("path", "../완성")))
            if os.name == "nt":
                os.startfile(target)
            return self.send_json({"ok": True})
        self.send_error(404)


def free_port(start=8790):
    for port in range(start, start + 30):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    return start


if __name__ == "__main__":
    port = free_port()
    threading.Thread(target=watch_external, daemon=True).start()
    threading.Thread(target=make_thumbs, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    url = f"http://127.0.0.1:{port}/"
    open("logs/server_url.txt", "w").write(url)
    print("STUDIO_URL", url, flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    srv.serve_forever()
