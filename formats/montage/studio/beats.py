"""레퍼런스 소리에서 박자(비트)와 강한 타격(온셋)을 찾아 작업/beats.json 에 적는다.
python studio/beats.py   (작업 폴더 기준, 이미 있으면 다시 만들지 않음. --force 로 다시)
"""
import json, os, sys
import numpy as np
import librosa

W = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(W)
if os.path.exists("beats.json") and "--force" not in sys.argv:
    print("beats.json 있음")
    sys.exit()
out = {}
for i in range(1, 6):
    path = f"refaudio/ref{i}.mp4"
    import subprocess
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "22050", "-f", "f32le", "-"],
                         capture_output=True).stdout
    y = np.frombuffer(raw, np.float32)
    if len(y) < 2048:
        out[f"r{i}"] = {"beats": [], "onsets": [], "tempo": 0}
        continue
    tempo, beats = librosa.beat.beat_track(y=y, sr=22050, units="time")
    env = librosa.onset.onset_strength(y=y, sr=22050)
    on = librosa.onset.onset_detect(onset_envelope=env, sr=22050, units="time", backtrack=False)
    # 강한 온셋만 (상위 40%)
    fr = librosa.time_to_frames(on, sr=22050)
    strength = env[np.clip(fr, 0, len(env) - 1)]
    keep = on[strength >= np.quantile(strength, 0.6)] if len(on) else on
    out[f"r{i}"] = {"tempo": float(np.atleast_1d(tempo)[0]), "beats": [round(float(b), 3) for b in beats],
                    "onsets": [round(float(o), 3) for o in keep]}
    print(f"r{i}", round(float(np.atleast_1d(tempo)[0]), 1), "bpm", len(beats), "beats", len(keep), "onsets")
json.dump(out, open("beats.json", "w"), indent=1)
