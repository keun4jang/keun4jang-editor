"""고친 한글 자막과 영어 번역을 project.json 릴스에 순서대로 넣는다 (Claude가 쓰는 도구).
사용: python tools/apply_subs.py <프로젝트 폴더> dump <릴스id,...|all> [출력.json]   현재 자막을 {릴스id: [[한글, 영어], ...]} 로 뽑는다
       python tools/apply_subs.py <프로젝트 폴더> apply <자막.json>                    고친 것을 넣는다(줄 수가 같아야 한다)
- 줄 수가 다르면 그 릴스는 건너뛴다(사용자가 편집기에서 자막을 나누거나 합친 경우). 다시 dump 해서 맞춘다.
- 편집기가 열려 있어도 된다. 저장 안 된 변경이 없으면 편집기가 몇 초 안에 새 내용을 다시 불러온다.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Project, utf8, write_json   # noqa: E402


def main():
    utf8()
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    PJ = Project(sys.argv[1]); P = PJ.load(); cmd = sys.argv[2]
    if cmd == "dump":
        ids = sys.argv[3].split(",")
        out = {r["id"]: [[s.get("ko", ""), s.get("en", "")] for c in r["clips"] for s in c["subs"]]
               for r in P["reels"] if sys.argv[3] == "all" or r["id"] in ids}
        path = PJ.abs(sys.argv[4]) if len(sys.argv) > 4 else PJ.w("drafts", "subs.json")
        write_json(path, out)
        print("뽑음:", path, {k: len(v) for k, v in out.items()})
    elif cmd == "apply":
        S = json.load(open(PJ.abs(sys.argv[3]), encoding="utf-8")); bad = 0
        for r in P["reels"]:
            if r["id"] not in S: continue
            subs = [s for c in r["clips"] for s in c["subs"]]; new = S[r["id"]]
            if len(subs) != len(new):
                print("줄 수가 달라 건너뜀:", r["id"], "지금", len(subs), "/ 파일", len(new)); bad += 1; continue
            for s, (ko, en) in zip(subs, new): s["ko"], s["en"] = ko, en
            print("적용:", r["id"], len(subs))
        PJ.save(P)
        if bad: raise SystemExit(1)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
