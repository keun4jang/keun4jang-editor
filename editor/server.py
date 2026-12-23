"""릴스 편집기 서버.
실행: python <KIT>/editor/server.py [프로젝트 폴더] [--port N] [--open]
- 프로젝트 폴더를 안 주면 현재 폴더(또는 그 위)에서 작업/config.json 을 찾는다.
- 편집 내용: <프로젝트>/작업/project.json (저장할 때마다 작업/backup/ 에 사본, 최근 50개 유지)
- 프록시: 작업/proxy/*.mp4, 받아쓰기: 작업/transcript/*.json, 파형: 작업/peaks/*.bin
- 내보내기: tools/export.py 를 백그라운드로 실행 -> 완성/*.mp4
- 포트: config.json 의 port(기본 8765). 다른 프로젝트가 쓰고 있으면 다음 번호. 같은 프로젝트가 이미 켜져 있으면 그 주소만 알려주고 끝낸다.
"""
import argparse, json, os, re, shutil, subprocess, sys, threading, time, urllib.request, webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import unquote, urlparse

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
from common import KIT, ED, Project, read_json, register, utf8, write_json   # noqa: E402
from export import EXPORT_DEFAULTS, export_settings   # noqa: E402

PJ = None       # Project
jobs = {}       # reelId -> {state, log, out, started}
BATCH = {"start": 0, "ids": []}   # 한 번에 이어서 내보낸 묶음(돌고 있는 게 없을 때 새로 누르면 새 묶음)
lock = threading.Lock()
BK = {"timer": None, "last": None, "ok": None, "msg": ""}   # GitHub 자동 저장(New_video_edit) 상태


def run_backup():
    """편집 내용(영상·소리·완성본 제외)을 비공개 저장소 keun4jang/New_video_edit 에 올린다. 로그: 작업/logs/github_backup.log"""
    lp = PJ.w("logs", "github_backup.log"); os.makedirs(os.path.dirname(lp), exist_ok=True)
    try:
        with open(lp, "w", encoding="utf-8") as lf:
            lf.write("GitHub 자동 저장 시작\n"); lf.flush()
            r = subprocess.run([sys.executable, os.path.join(KIT, "tools", "project_backup.py"), PJ.root], stdout=lf, stderr=subprocess.STDOUT,
                               text=True, encoding="utf-8", errors="replace", timeout=900)
        tail = [x for x in open(lp, encoding="utf-8", errors="replace").read().splitlines() if x.strip()]
        BK.update(last=time.time(), ok=r.returncode == 0, msg=tail[-1] if tail else "")
    except Exception as e:
        BK.update(last=time.time(), ok=False, msg=str(e))


def schedule_backup(delay=90):
    """저장할 때마다 부른다. 마지막 저장 뒤 delay 초 동안 조용하면 한 번 올린다(연달아 고치는 동안은 기다림)."""
    with lock:
        if BK["timer"]: BK["timer"].cancel()
        BK["timer"] = threading.Timer(delay, run_backup); BK["timer"].daemon = True; BK["timer"].start()


def save_project(data):
    backup = PJ.w("backup")
    os.makedirs(backup, exist_ok=True)
    path = PJ.project_json
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    if os.path.exists(path):
        stamp = time.strftime("%Y%m%d_%H%M%S")
        last = sorted(x for x in os.listdir(backup) if x.startswith("project_"))
        # 같은 분 안의 잦은 저장은 사본 하나만
        if not last or not last[-1].startswith("project_" + stamp[:13]):
            shutil.copy2(path, os.path.join(backup, f"project_{stamp}.json"))
        for old in sorted(x for x in os.listdir(backup) if x.startswith("project_"))[:-50]:
            os.remove(os.path.join(backup, old))
    os.replace(tmp, path)


def merge_external(body):
    """편집기가 열려 있는 동안 Claude가 project.json 에 넣은 릴스를 잃지 않게 합친다.
    - 디스크에만 있는 릴스(편집기가 지운 것 제외)는 붙인다
    - 편집기 쪽이 빈 릴스(클립 0개)이고 디스크 쪽에 클립이 있으면 디스크 것을 쓴다"""
    disk = read_json(PJ.project_json, {}) or {}
    deleted = set(body.pop("_deleted", []) or [])
    for k, v in disk.items():          # 편집기에 없는 최상위 값(mcLines 등)은 디스크 것을 유지
        if k not in body:
            body[k] = v
    mine = {r["id"]: i for i, r in enumerate(body.get("reels", []))}
    for r in disk.get("reels", []):
        if r["id"] in deleted:
            continue
        if r["id"] not in mine:
            body.setdefault("reels", []).append(r)
        else:
            cur = body["reels"][mine[r["id"]]]
            if not cur.get("clips") and r.get("clips"):
                body["reels"][mine[r["id"]]] = r
    return body


def run_export(reel_id):
    log_path = PJ.w("export_logs", f"{reel_id}.log")
    os.makedirs(os.path.dirname(log_path), exist_ok=True)
    with lock:
        jobs[reel_id] = {"state": "running", "started": time.time(), "log": log_path, "progress": 0}
    with open(log_path, "w", encoding="utf-8") as lf:
        p = subprocess.Popen([sys.executable, os.path.join(KIT, "tools", "export.py"), PJ.root, reel_id], cwd=PJ.root,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
        out = None
        for line in p.stdout:
            lf.write(line); lf.flush()
            m = re.search(r"PROGRESS (\d+)", line)
            if m:
                jobs[reel_id]["progress"] = int(m.group(1))
            m = re.search(r"OUTPUT (.+)", line)
            if m:
                out = m.group(1).strip()
        p.wait()
    with lock:
        jobs[reel_id].update(state="done" if p.returncode == 0 and out else "error", out=out, ended=time.time())


FMT = {}


def src_format(sid):
    """원본 파일 형식(ffprobe, 한 번만 읽어 둔다): 코덱·프로파일·크기·fps·비트 깊이/색 샘플링·색 감마·비트레이트·소리."""
    if sid in FMT: return FMT[sid]
    out = {}
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", PJ.src_path(sid)], capture_output=True, text=True, encoding="utf-8", timeout=20)
        j = json.loads(r.stdout or "{}"); fm = j.get("format", {})
        v = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), {})
        a = next((s for s in j.get("streams", []) if s.get("codec_type") == "audio"), {})
        fr = v.get("avg_frame_rate") or v.get("r_frame_rate") or "0/1"; n, _, d = fr.partition("/")
        pix = v.get("pix_fmt", ""); depth = "10bit" if "10" in pix else "12bit" if "12" in pix else "8bit"
        chroma = "4:2:2" if "422" in pix else "4:4:4" if "444" in pix else "4:2:0"
        out = {"container": (fm.get("format_name") or "").split(",")[0].upper(), "codec": (v.get("codec_name") or "").upper(), "profile": v.get("profile", ""),
               "w": v.get("width"), "h": v.get("height"), "fps": round(float(n) / float(d or 1), 3) if float(d or 1) else 0, "depth": depth, "chroma": chroma,
               "color": v.get("color_transfer") or "", "mbps": round(int(fm.get("bit_rate") or 0) / 1e6, 1), "size_gb": round(int(fm.get("size") or 0) / 1e9, 2),
               "audio": f"{(a.get('codec_name') or '').upper()} {int(a.get('sample_rate') or 0) // 1000}kHz {a.get('channels', 0)}ch" if a else "소리 없음"}
    except Exception as e:
        out = {"error": str(e)}
    FMT[sid] = out
    return out


def export_queue():
    """자비스 화면의 '슈트 제작' 칸: 지금 내보내는 릴스들(편집기에서 누른 것 + 편집기 밖에서 돌린 export.py 로그),
    이번 묶음에서 몇 개째인지, 전체 완료 예정 시각."""
    now = time.time(); run = []
    with lock:
        J = {k: dict(v) for k, v in jobs.items()}; ids = list(BATCH["ids"])
    names = {r["id"]: r.get("title") or r.get("name") or r["id"] for r in (read_json(PJ.project_json, {}) or {}).get("reels", [])}
    for k, j in J.items():
        if j.get("state") == "running":
            pr = j.get("progress", 0); st = j["started"]
            run.append({"id": k, "name": names.get(k, k), "progress": pr, "started": st,
                        "eta": st + (now - st) * 100 / pr if pr >= 3 else None})
    ld = PJ.w("export_logs")
    if os.path.isdir(ld):   # 편집기 밖에서 돌린 것: 30초 안에 바뀐 로그
        for f in os.listdir(ld):
            k = f[:-4]; fp = os.path.join(ld, f)
            if not f.endswith(".log") or k in J or now - os.path.getmtime(fp) > 30: continue
            try:
                tail = open(fp, encoding="utf-8", errors="replace").read()[-20000:]
                if "OUTPUT " in tail: continue
                pr = re.findall(r"PROGRESS (\d+)", tail); pr = int(pr[-1]) if pr else 0
                st = os.path.getctime(fp)
                run.append({"id": k, "name": names.get(k, k), "progress": pr, "started": st, "eta": st + (now - st) * 100 / pr if pr >= 3 else None})
            except Exception:
                pass
    durs = [j["ended"] - j["started"] for j in J.values() if j.get("state") == "done" and j.get("ended")]
    done = [k for k in ids if J.get(k, {}).get("state") == "done"]
    err = [k for k in ids if J.get(k, {}).get("state") == "error"]
    total = max(len(ids), len(done) + len(err) + len(run))
    frac = (len(done) + len(err) + sum(r["progress"] for r in run if r["id"] in ids or r["id"] not in J) / 100) / total if total else 0
    etas = [r["eta"] for r in run if r["eta"]]
    od = PJ.out_dir; today = time.strftime("%Y-%m-%d")
    nt = sum(1 for f in os.listdir(od) if f.endswith(".mp4") and time.strftime("%Y-%m-%d", time.localtime(os.path.getmtime(os.path.join(od, f)))) == today) if os.path.isdir(od) else 0
    last = max((j["ended"] for j in J.values() if j.get("ended")), default=None)
    recent = sorted(({"id": k, "name": names.get(k, k), "ended": J[k]["ended"], "dur": J[k]["ended"] - J[k]["started"], "ok": J[k].get("state") == "done"}
                     for k in J if J[k].get("ended")), key=lambda x: -x["ended"])[:8]
    rp = {r["id"]: r for r in run}
    batch = [{"id": k, "name": names.get(k, k), "state": J.get(k, {}).get("state", "running"), "progress": 100 if J.get(k, {}).get("state") == "done" else rp.get(k, {}).get("progress", J.get(k, {}).get("progress", 0))} for k in ids]
    return {"running": run, "done": len(done), "errors": len(err), "total": total, "recent": recent, "batch": batch, "frac": round(frac, 4),
            "eta": max(etas) if etas else None, "avg": sum(durs) / len(durs) if durs else None,
            "batch_start": BATCH["start"] or None, "today": nt, "last_end": last}


def outputs_status():
    """완성 폴더의 mp4 수와 지금 돌고 있는 내보내기(편집기 밖에서 돌린 export.py 포함, 로그로 읽음)."""
    od = PJ.out_dir
    files = sorted((f for f in os.listdir(od) if f.endswith(".mp4")), key=lambda f: os.path.getmtime(os.path.join(od, f))) if os.path.isdir(od) else []
    run = None
    ld = PJ.w("export_logs")
    if os.path.isdir(ld):
        logs = sorted((os.path.join(ld, f) for f in os.listdir(ld) if f.endswith(".log")), key=os.path.getmtime)
        if logs and time.time() - os.path.getmtime(logs[-1]) < 30:
            try:
                tail = open(logs[-1], encoding="utf-8", errors="replace").read()[-20000:]
                names = re.findall(r"내보내기 시작: (.+?) \(", tail); prog = re.findall(r"PROGRESS (\d+)", tail)
                if names:
                    pr = int(prog[-1]) if prog else 0
                    st = os.path.getctime(logs[-1]) if os.name == "nt" else time.time() - 1
                    run = {"name": names[-1], "progress": pr, "started": st,
                           "eta": st + (time.time() - st) * 100 / pr if pr >= 3 else None}   # 지금까지 빠르기로 짐작한 완료 시각
            except Exception:
                pass
    return {"count": len(files), "latest": files[-1] if files else "", "latest_time": os.path.getmtime(os.path.join(od, files[-1])) if files else None, "running": run}


def public_config():
    c = PJ.cfg
    return {"name": c.get("name") or os.path.basename(PJ.root), "root": PJ.root, "fps": PJ.fps_num,
            "defaultLook": c.get("default_look") or "refwarm", "hasLogo": bool(PJ.logo), "style": PJ.style(),
            "mcLabel": c.get("mc_label") or "진행자", "theme": c.get("theme") or "", "reelLook": c.get("reel_look"), "audioXfade": c.get("audio_xfade", 1), "proxyTags": {s["id"]: int(os.path.getmtime(PJ.w("proxy", s["id"] + ".mp4"))) for s in c.get("sources", []) if os.path.exists(PJ.w("proxy", s["id"] + ".mp4"))},
            "audioMode": "fixed" if (c.get("audio") or {}).get("level") else "",
            "export": export_settings(PJ), "exportDefaults": EXPORT_DEFAULTS,
            "sources": [{"id": s["id"], "label": s.get("label") or "", "w": s.get("w", 1920), "h": s.get("h", 1080),
                         "duration": s.get("duration", 0), "color": s.get("color") or "", "fmt": src_format(s["id"])} for s in c.get("sources", [])]}


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ED, **k)

    def log_message(self, fmt, *args):
        pass

    def send_json(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def send_file_range(self, path, ctype):
        size = os.path.getsize(path)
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
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
                pass

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        name = os.path.basename(path)
        if path == "/api/config":
            return self.send_json(public_config())
        if path == "/api/project":
            return self.send_json(read_json(PJ.project_json, {}))
        if path.startswith("/api/transcript/"):
            return self.send_json(read_json(PJ.w("transcript", name + ".json"), {"segments": []}))
        if path == "/api/status":
            st = {"sources": {}}
            for n in PJ.sources:
                st["sources"][n] = {"proxy": os.path.exists(PJ.w("proxy", n + ".mp4")),
                                    "draft": os.path.exists(PJ.w("proxy", "draft", n + ".mp4")),
                                    "proxy_partial": os.path.exists(PJ.w("proxy", n + ".part")),
                                    "transcript": os.path.exists(PJ.w("transcript", n + ".json"))}
            st["project_mtime"] = os.path.getmtime(PJ.project_json) if os.path.exists(PJ.project_json) else 0
            with lock:
                st["jobs"] = {k: {kk: vv for kk, vv in v.items() if kk != "log"} for k, v in jobs.items()}
            st["outputs"] = outputs_status()
            st["queue"] = export_queue()
            st["backup"] = {"last": BK["last"], "ok": BK["ok"], "msg": BK["msg"], "pending": bool(BK["timer"] and BK["timer"].is_alive())}
            return self.send_json(st)
        if path == "/api/jobs":   # 작업/logs 의 최근 로그 끝줄(받아쓰기·프록시·다운로드 등 편집기 밖에서 도는 일) — 해커 화면의 BACKGROUND JOBS
            out, now, d = [], time.time(), PJ.w("logs")
            for fn in (os.listdir(d) if os.path.isdir(d) else []):
                fp = os.path.join(d, fn)
                if not fn.endswith(".log") or fn == "server.log": continue
                age = now - os.path.getmtime(fp)
                if age > 1800: continue
                with open(fp, "rb") as f:
                    f.seek(max(0, os.path.getsize(fp) - 4096)); tail = f.read().decode("utf-8", "replace")
                lines = [x.strip() for x in tail.replace("\r", "\n").split("\n") if x.strip()][-3:]
                out.append({"name": fn[:-4], "age": round(age, 1), "lines": lines})
            out.sort(key=lambda j: j["age"])
            return self.send_json({"jobs": out[:6], "now": now})
        if path.startswith("/media/proxy/"):
            p = PJ.w("proxy", name)
            if not os.path.exists(p):
                p = PJ.w("proxy", "draft", name)
            return self.send_file_range(p, "video/mp4") if os.path.exists(p) else self.send_error(404)
        if path.startswith("/media/peaks/"):
            p = PJ.w("peaks", name)
            return self.send_file_range(p, "application/octet-stream") if os.path.exists(p) else self.send_error(404)
        if path == "/media/logo":
            return self.send_file_range(PJ.logo, "image/png") if PJ.logo else self.send_error(404)
        if path.startswith("/media/out/"):
            p = os.path.join(PJ.out_dir, name)
            return self.send_file_range(p, "video/mp4") if os.path.exists(p) else self.send_error(404)
        return super().do_GET()

    def end_headers(self):
        if self.path.split("?")[0].endswith((".js", ".css", ".html", ".json")) or self.path == "/":
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        path = urlparse(self.path).path
        n = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(n) or b"{}")
        if path == "/api/project":
            body = merge_external(body)
            save_project(body)
            schedule_backup()      # 조용해지면(90초) GitHub 에도 올린다
            return self.send_json({"ok": True, "saved": time.strftime("%H:%M:%S"), "mtime": os.path.getmtime(PJ.project_json)})
        if path == "/api/export_settings":   # 내보내기 형식 바꾸기 → config.json "export"
            ok = {"codec": ("h264", "hevc"), "size": (720, 1080, 1440, 2160), "fps": ("source", "24", "25", "30", "60"), "preset": ("veryfast", "fast", "medium", "slow"),
                  "audio_kbps": (128, 192, 256, 320)}
            e = dict(PJ.cfg.get("export") or {})
            for k, v in body.items():
                if k == "crf" and 12 <= int(v) <= 30: e["crf"] = int(v)
                elif k in ok and (int(v) if k in ("size", "audio_kbps") else str(v)) in ok[k]: e[k] = int(v) if k in ("size", "audio_kbps") else str(v)
            cfg = read_json(PJ.w("config.json")); cfg["export"] = e; write_json(PJ.w("config.json"), cfg); PJ.cfg["export"] = e
            return self.send_json({"ok": True, "export": export_settings(PJ)})
        if path == "/api/export":
            rid = body.get("id")
            with lock:
                if jobs.get(rid, {}).get("state") == "running":
                    return self.send_json({"ok": False, "msg": "이미 내보내는 중"})
                if not any(j.get("state") == "running" for j in jobs.values()):
                    BATCH["start"] = time.time(); BATCH["ids"] = []
                if rid not in BATCH["ids"]: BATCH["ids"].append(rid)
            threading.Thread(target=run_export, args=(rid,), daemon=True).start()
            return self.send_json({"ok": True})
        self.send_error(404)


def who_is_on(port):
    """그 포트에 이미 떠 있는 편집기의 프로젝트 폴더. 편집기가 아니거나 없으면 None/''."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/config", timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("root") or ""
    except Exception:
        return None


def main():
    global PJ
    utf8()
    ap = argparse.ArgumentParser()
    ap.add_argument("project", nargs="?")
    ap.add_argument("--port", type=int)
    ap.add_argument("--open", action="store_true", help="브라우저를 연다")
    a = ap.parse_args()
    PJ = Project(a.project)
    port = a.port or int(os.environ.get("PORT") or PJ.cfg.get("port") or 8765)
    srv = None
    for p in range(port, port + 20):
        other = who_is_on(p)
        if other is not None and os.path.normcase(other) == os.path.normcase(PJ.root):
            print(f"이미 켜져 있습니다: http://localhost:{p}", flush=True)
            if a.open:
                webbrowser.open(f"http://localhost:{p}")
            return
        if other is not None:
            continue                     # 다른 프로젝트의 편집기가 쓰는 포트
        try:
            srv = ThreadingHTTPServer(("127.0.0.1", p), H); port = p; break
        except OSError:
            continue
    if not srv:
        raise SystemExit("빈 포트를 찾지 못했습니다.")
    with open(PJ.w("server.json"), "w", encoding="utf-8") as f:
        json.dump({"port": port, "pid": os.getpid(), "started": time.strftime("%Y-%m-%d %H:%M:%S")}, f)
    register(PJ.root, PJ.cfg.get("name") or os.path.basename(PJ.root))
    print(f"편집기: http://localhost:{port}   ({PJ.cfg.get('name')})", flush=True)
    if a.open:
        webbrowser.open(f"http://localhost:{port}")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
