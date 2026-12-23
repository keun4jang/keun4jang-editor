"""project.json 의 작은 값들을 고친다 (Claude가 쓰는 도구. 편집기가 열려 있어도 된다).
사용: python tools/meta.py <프로젝트 폴더> mc <원본id> <줄 범위>        진행자 줄 표시(편집기 받아쓰기 창에서 숨김). 예: 1-12,14,18-20   비우려면 ""
       python tools/meta.py <프로젝트 폴더> chapter <원본id> <초> <이름>   받아쓰기 창에 구간 제목(예: "송성만 대표 발표")
       python tools/meta.py <프로젝트 폴더> set <릴스id> <키> <값>          릴스의 name/title/speaker/status/memo 바꾸기
       python tools/meta.py <프로젝트 폴더> list                            릴스 목록(id, 길이, 상태, 제목)
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Project, utf8   # noqa: E402


def ranges(txt):
    out = set()
    for part in txt.replace(" ", "").split(","):
        if not part: continue
        a, _, b = part.partition("-")
        out.update(range(int(a), int(b or a) + 1))
    return sorted(out)


def main():
    utf8()
    if len(sys.argv) < 3: raise SystemExit(__doc__)
    PJ = Project(sys.argv[1]); P = PJ.load(); cmd = sys.argv[2]; a = sys.argv[3:]
    if cmd == "list":
        for i, r in enumerate(P.get("reels", []), 1):
            d = sum(c["out"] - c["in"] for c in r["clips"])
            print(f"{i:02d} {r['id']:8} {d:5.1f}초 클립{len(r['clips']):3} [{r.get('status', '')}] {r.get('speaker', '')} | {r.get('title', '')}")
        return
    if cmd == "mc":
        if a[0] not in PJ.sources: raise SystemExit("그런 원본이 없습니다: " + a[0])
        P.setdefault("mcLines", {})[a[0]] = ranges(a[1] if len(a) > 1 else "")
        print(a[0], "진행자 줄", len(P["mcLines"][a[0]]), "개")
    elif cmd == "chapter":
        ch = P.setdefault("chapters", {}).setdefault(a[0], [])
        ch[:] = sorted([c for c in ch if abs(c["at"] - float(a[1])) > 0.5] + [{"at": float(a[1]), "name": a[2]}], key=lambda c: c["at"])
        print(a[0], "구간", len(ch), "개")
    elif cmd == "set":
        r = next((r for r in P["reels"] if r["id"] == a[0]), None)
        if not r or a[1] not in ("name", "title", "speaker", "status", "memo"): raise SystemExit("릴스 id 나 키가 틀렸습니다.")
        r[a[1]] = a[2]; print(a[0], a[1], "=", a[2])
    else:
        raise SystemExit(__doc__)
    PJ.save(P)


if __name__ == "__main__":
    main()
