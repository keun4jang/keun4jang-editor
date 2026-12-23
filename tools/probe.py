"""폴더의 영상·로고 후보를 살펴본다('새 편집 시작'에서 질문하기 전에 먼저 돌린다).
사용: python tools/probe.py <폴더> [--json]
- 영상마다: 길이, 크기(회전 반영), 초당 프레임, 색(none / slog3 / hdr / log?), 소리 유무, 파일 크기
- kind: main(본편 후보: 가장 긴 것의 30% 이상), insert(짧은 것), reference(레퍼런스·세로 완성본으로 보이는 것)
- 작업/, 완성/ 폴더와 숨김 폴더는 보지 않는다. 깊이 3단계까지.
- 색 판정: 소니 카메라는 파일 끝의 메타데이터(CaptureGammaEquation)로, 그 밖에는 영상 스트림의 color_transfer 로 본다.
  'log?' 는 로그 촬영 같지만 종류를 모르는 경우다 → 프레임을 뽑아 직접 보고 사용자에게 물은 뒤 LUT(.cube)를 정한다.
"""
import json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import VIDEO_EXT, WORK_DIR, utf8   # noqa: E402

SKIP = {WORK_DIR, "완성", "node_modules", "__pycache__"}
REF_WORDS = ("레퍼런스", "reference", "ref", "참고", "샘플")


def sony_gamma(path):
    """소니 XAVC: 파일 앞뒤 8MB 안의 XML 메타데이터에서 감마·색역을 읽는다."""
    try:
        n = os.path.getsize(path)
        with open(path, "rb") as f:
            blob = f.read(8 << 20)
            if n > (8 << 20):
                f.seek(max(8 << 20, n - (8 << 20))); blob += f.read()
        g = re.search(rb'CaptureGammaEquation" value="([^"]+)"', blob)
        p = re.search(rb'CaptureColorPrimaries" value="([^"]+)"', blob)
        return (g.group(1).decode() if g else None), (p.group(1).decode() if p else None)
    except OSError:
        return None, None


def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                        "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,pix_fmt,color_transfer,color_primaries:"
                        "stream_side_data=rotation:stream_tags=rotate:format=duration", "-of", "json", path],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    try:
        j = json.loads(r.stdout)
    except Exception:
        return None
    v = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), None)
    if not v: return None
    w, h = v.get("width", 0), v.get("height", 0)
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd: rot = int(float(sd["rotation"]))
    rot = rot or int((v.get("tags") or {}).get("rotate", 0) or 0)
    if abs(rot) % 180 == 90: w, h = h, w
    fps = v.get("r_frame_rate") or "30/1"
    try:
        a, b = fps.split("/"); fnum = float(a) / float(b)
    except Exception:
        fnum = 30.0; fps = "30/1"
    trc = v.get("color_transfer") or ""
    gamma, prim = sony_gamma(path)
    note = ""
    if gamma:
        g = gamma.lower()
        if "s-log3" in g and "cine" in (prim or "").lower(): color = "slog3"
        elif "log" in g: color, note = "log?", f"소니 {gamma} / {prim}"
        elif "hlg" in g: color = "hdr"
        else: color, note = "none", f"소니 {gamma}"
    elif trc in ("arib-std-b67", "smpte2084"): color = "hdr"
    else: color = "none"
    return {"w": w, "h": h, "fps": fps, "fps_num": round(fnum, 3), "duration": round(float(j.get("format", {}).get("duration") or 0), 3),
            "codec": v.get("codec_name"), "pix_fmt": v.get("pix_fmt"), "color": color, "color_note": note,
            "audio": any(s.get("codec_type") == "audio" for s in j.get("streams", [])), "size_mb": round(os.path.getsize(path) / 1e6)}


def scan(root, depth=3):
    vids, imgs = [], []
    root = os.path.abspath(root)
    for d, dirs, files in os.walk(root):
        rel = os.path.relpath(d, root)
        dirs[:] = [x for x in dirs if x not in SKIP and not x.startswith(".")]
        if rel != "." and rel.count(os.sep) >= depth - 1: dirs[:] = []
        for f in sorted(files):
            p = os.path.join(d, f); r = os.path.relpath(p, root).replace("\\", "/")
            if f.lower().endswith(VIDEO_EXT): vids.append(r)
            elif f.lower().endswith((".png", ".svg")) and "logo" in f.lower() or f.lower().endswith(".png") and "로고" in f: imgs.append(r)
    return vids, imgs


def main():
    utf8()
    if len(sys.argv) < 2: raise SystemExit("사용: python tools/probe.py <폴더> [--json]")
    root = sys.argv[1]
    vids, logos = scan(root)
    out = []
    for r in vids:
        info = probe(os.path.join(root, r))
        if info: out.append(dict(file=r, **info))
    longest = max((x["duration"] for x in out), default=0)
    for x in out:
        low = x["file"].lower()
        if any(k in low for k in REF_WORDS) or (x["h"] > x["w"] and x["duration"] < 180 and x["codec"] == "h264" and x["color"] == "none" and longest > 600):
            x["kind"] = "reference"
        elif x["duration"] >= max(60, longest * 0.3): x["kind"] = "main"
        else: x["kind"] = "insert"
    res = {"root": os.path.abspath(root), "videos": out, "logos": logos}
    if "--json" in sys.argv:
        print(json.dumps(res, ensure_ascii=False, indent=1)); return
    print(f"폴더: {res['root']}\n영상 {len(out)}개")
    for x in out:
        m, s = divmod(int(x["duration"]), 60)
        print(f"  [{x['kind']:9}] {x['file']}  {m}분{s:02d}초  {x['w']}x{x['h']} {x['fps_num']:g}fps  색:{x['color']}{' (' + x['color_note'] + ')' if x['color_note'] else ''}"
              f"  {'소리O' if x['audio'] else '소리X'}  {x['size_mb']}MB")
    print("로고 후보:", ", ".join(logos) if logos else "없음")
    tot = sum(x["duration"] for x in out if x["kind"] == "main")
    if tot: print(f"본편 후보 합계 {tot / 60:.0f}분 → CPU 받아쓰기 약 {tot / 60 * 0.5:.0f}~{tot / 60 * 1.0:.0f}분, 프록시 약 {tot / 60 * 0.5:.0f}~{tot / 60 * 2.2:.0f}분(10bit 원본은 느린 쪽)")


if __name__ == "__main__":
    main()
