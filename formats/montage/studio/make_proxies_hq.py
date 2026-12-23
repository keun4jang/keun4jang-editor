"""편집기 미리보기 영상 화질 올리기(짧은 변 720, crf 14).
proxy_hq/ 에 만든 뒤 proxy/ 에 바꿔 넣는다(편집기가 그 파일을 열고 있으면 다음에 다시 돌리면 됨).
python studio/make_proxies_hq.py"""
import json, os, shutil, subprocess
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.makedirs("proxy_hq", exist_ok=True)
src = json.load(open("sources.json", encoding="utf-8"))
done = fail = 0
for sid, v in src.items():
    name = os.path.basename(v["proxy"]); o = os.path.join("proxy_hq", name)
    if not os.path.exists(o):
        tmp = o + ".tmp.mp4"
        r = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "6", "-i", v["path"], "-vf",
                            "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)':in_range=pc:out_range=pc,fps=30,format=yuvj420p",
                            "-c:v", "libx264", "-preset", "medium", "-crf", "14", "-g", "15", "-c:a", "aac", "-b:a", "128k", "-ac", "2",
                            "-movflags", "+faststart", tmp], capture_output=True, text=True)
        if r.returncode != 0:
            print("실패", sid, r.stderr[-300:]); fail += 1; continue
        os.replace(tmp, o)
    try:
        shutil.copyfile(o, v["proxy"]); done += 1
    except PermissionError:
        print("열려 있어서 못 바꿈(다음에 다시):", sid); fail += 1
print("PROXY_HQ_DONE", done, "바꿈,", fail, "실패")
