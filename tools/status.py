"""프로젝트가 어디까지 됐는지 한눈에 ('편집 시작'에서 먼저 돌린다).
사용: python tools/status.py [프로젝트 폴더]      그 프로젝트의 준비 상태·릴스·편집기 서버·완성본
       python tools/status.py --list               이 컴퓨터에서 연 적 있는 프로젝트 목록(없어진 폴더는 뺀다)
"""
import json, os, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import REGISTRY, WORK_DIR, Project, find_project, read_json, utf8   # noqa: E402
from export import out_name   # noqa: E402


def server_url(PJ):
    sj = read_json(PJ.w("server.json"), {}) or {}
    ports = [sj["port"]] if sj.get("port") else []
    base = int(PJ.cfg.get("port") or 8765)
    for p in ports + [x for x in range(base, base + 5) if x not in ports]:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{p}/api/config", timeout=1) as r:
                if os.path.normcase(json.loads(r.read().decode("utf-8")).get("root", "")) == os.path.normcase(PJ.root):
                    return f"http://localhost:{p}"
        except Exception:
            pass
    return None


def main():
    utf8()
    if "--list" in sys.argv:
        reg = [r for r in (read_json(REGISTRY, []) or []) if os.path.isfile(os.path.join(r.get("root", ""), WORK_DIR, "config.json"))]
        if not reg: print("연 적 있는 프로젝트가 없습니다."); return
        for i, r in enumerate(reg, 1): print(f"{i}. {r['name']}  —  {r['root']}  (마지막 {r.get('opened', '')})")
        return
    start = next((a for a in sys.argv[1:] if not a.startswith("--")), None)
    if not find_project(start):
        print("이 폴더는 릴스 편집 프로젝트가 아닙니다(작업/config.json 없음)."); raise SystemExit(2)
    PJ = Project(start); P = PJ.load()
    print(f"프로젝트: {PJ.cfg.get('name')}  ({PJ.root})")
    print("원본:")
    todo = []
    for sid, s in PJ.sources.items():
        ex = lambda *a: os.path.exists(PJ.w(*a))
        src_ok = os.path.isfile(PJ.src_path(sid))
        part = "받아쓰기 중" if ex("transcript", sid + ".partial.json") else "대기"
        st = [("원본", "✓" if src_ok else "✗ 파일 없음"), ("오디오", "✓" if ex("audio", sid + ".wav") else "대기"),
              ("받아쓰기", "✓" if ex("transcript", sid + ".json") else part),
              ("프록시", "✓" if ex("proxy", sid + ".mp4") else ("만드는 중(.part)" if ex("proxy", sid + ".part") else ("임시본" if ex("proxy", "draft", sid + ".mp4") else "대기"))),
              ("파형", "✓" if ex("peaks", sid + ".bin") else "대기")]
        print(f"  {sid} {s.get('label', '')} {s.get('duration', 0) / 60:.0f}분 색:{s.get('color')} | " + " · ".join(f"{k} {v}" for k, v in st))
        if not ex("audio", sid + ".wav") or not ex("peaks", sid + ".bin"): todo.append(f"prepare.py audio {sid}")
        if not ex("transcript", sid + ".json"): todo.append(f"transcribe.py {sid}")
        if not ex("proxy", sid + ".mp4"): todo.append(f"prepare.py proxy {sid}")
    reels = P.get("reels", [])
    by = {}
    for r in reels: by[r.get("status", "초안")] = by.get(r.get("status", "초안"), 0) + 1
    done = [r for r in reels if os.path.exists(os.path.join(PJ.out_dir, out_name(P, r)))]
    noen = [r["id"] for r in reels if PJ.style().get("showEn") and any(not s.get("en") for c in r["clips"] for s in c["subs"])]
    print(f"릴스: {len(reels)}개 " + (" · ".join(f"{k} {v}" for k, v in by.items()) if by else "") + f" | 내보낸 것 {len(done)}개")
    stale = [r["id"] for r in done if os.path.getmtime(os.path.join(PJ.out_dir, out_name(P, r))) < os.path.getmtime(PJ.project_json) - 1]
    if stale: print(f"  (project.json 이 완성본보다 나중에 바뀜: 고친 릴스가 있으면 다시 내보내야 함)")
    if noen: print(f"  영어 자막이 빈 릴스: {', '.join(noen[:20])}")
    url = server_url(PJ)
    print("편집기:", url or "꺼져 있음")
    print("남은 준비:", "; ".join(todo) if todo else "없음(모두 끝남)")


if __name__ == "__main__":
    main()
