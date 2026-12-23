"""지금 프로젝트의 편집 설정·디자인을 '스타일 프리셋'으로 저장한다. 새 편집(init_project.py)이 이것을 기본값으로 쓴다.

  python tools/save_preset.py <프로젝트> <이름> ["설명"] [--default]

저장 위치: KIT/templates/presets/<이름>/preset.json (+ logo.png). --default 면 presets/default.txt 에 이름을 적는다.
담는 것(프로젝트마다 다른 원본·이름·받아쓰기 힌트는 빼고):
  style(화면 배치·글씨·이름 카드·로고 위치), default_look(색감 프리셋), audio(잡음·울림·음량), export(형식), theme(편집기 모양),
  reel_look(릴스 색 값: 노출 등 — 릴스들에서 가장 많이 쓴 값), framing(구도: 확대·얼굴 높이·고정), tighten(쉼 구간 컷 기준), sub(자막 규칙)
"""
import collections, json, os, shutil, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import KIT, Project, read_json, utf8, write_json   # noqa: E402

utf8()
args = [a for a in sys.argv[1:] if a not in ("--default", "--skip-color")]
if len(args) < 2: raise SystemExit(__doc__)
PJ = Project(args[0]); name = args[1]; desc = args[2] if len(args) > 2 else ""
cfg = PJ.cfg; P = read_json(PJ.project_json, {}) or {}

looks = collections.Counter(json.dumps(r.get("look") or {}, sort_keys=True) for r in P.get("reels", []))
reel_look = json.loads(looks.most_common(1)[0][0]) if looks else None
zooms = collections.Counter(c.get("zoom") for r in P.get("reels", []) for c in r.get("clips", []))

preset = {
    "name": name, "desc": desc, "from": cfg.get("name"), "saved": time.strftime("%Y-%m-%d %H:%M"),
    "style": dict(P.get("style") or cfg.get("style") or {}),
    "default_look": cfg.get("default_look"),
    "reel_look": reel_look,
    "audio": cfg.get("audio"),
    "export": cfg.get("export"),
    "theme": cfg.get("theme"),
    "audio_xfade": cfg.get("audio_xfade", 1),   # 컷마다 소리 디졸브(프레임)
    "framing": cfg.get("framing") or {"mode": "steady", "zoom": zooms.most_common(1)[0][0] if zooms else 1.5, "top": 0.40, "lock": True},
    "tighten": cfg.get("tighten") or {"min": 0.45, "pre": 0.15, "post": 0.10, "db": -45, "raw": 15},
    "sub": {"fill_gaps": True, "onset_snap": True, "show_en": bool((P.get("style") or {}).get("showEn", True))},
}
# 이미 있는 프리셋의 skip(예: ["color"])은 다시 저장해도 지킨다. --skip-color 로도 뺄 수 있다.
old = read_json(os.path.join(KIT, "templates", "presets", name, "preset.json"), {}) or {}
skip = set(old.get("skip", [])) | ({"color"} if "--skip-color" in sys.argv else set())
if "color" in skip: preset.pop("default_look", None); preset.pop("reel_look", None)
if skip: preset["skip"] = sorted(skip)
preset = {k: v for k, v in preset.items() if v is not None}
d = os.path.join(KIT, "templates", "presets", name); os.makedirs(d, exist_ok=True)
if PJ.logo and os.path.isfile(PJ.logo): shutil.copy2(PJ.logo, os.path.join(d, "logo.png")); preset["logo"] = "logo.png"
write_json(os.path.join(d, "preset.json"), preset)
if "--default" in sys.argv:
    open(os.path.join(KIT, "templates", "presets", "default.txt"), "w", encoding="utf-8").write(name + "\n")
print("저장:", os.path.join(d, "preset.json"), "(기본)" if "--default" in sys.argv else "")
print(json.dumps({k: v for k, v in preset.items() if k not in ("style",)}, ensure_ascii=False, indent=1))
