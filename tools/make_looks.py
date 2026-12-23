"""색감 프리셋 생성 -> 편집기/looks.json (편집기 미리보기와 export.py 가 같은 표를 쓴다)
각 프리셋 = 채널별 1D 곡선(17점, 선형 보간) + 채도.  기본 S-Log3->709 변환 '다음'에 적용된다.
사용: python 편집기/make_looks.py
"""
import json, os
import numpy as np

N = 17
x = np.linspace(0, 1, N)


def curve(contrast=1.0, fade=0.0, shoulder=0.0, gamma=1.0):
    y = np.power(x, gamma)
    # S-커브: 0.5 중심으로 대비
    s = 0.5 + (y - 0.5) * contrast
    s = np.where(contrast > 1, s + (y - s) * (np.abs(y - 0.5) * 2) ** 2, s)  # 양 끝은 덜 눌리게
    s = s * (1 - shoulder * x ** 3)                                         # 하이라이트 롤오프
    s = fade + s * (1 - fade)                                               # 검정 들기(필름 느낌)
    return np.clip(s, 0, 1)


def tone(base, sh=(0, 0, 0), hi=(0, 0, 0), gain=(1, 1, 1)):
    w_sh = (1 - x) ** 2; w_hi = x ** 2
    out = []
    for i in range(3):
        out.append(np.clip(base * gain[i] + sh[i] * w_sh + hi[i] * w_hi, 0, 1))
    return out


LOOKS = []


def add(id, name, desc, rgb, sat):
    LOOKS.append({"id": id, "name": name, "desc": desc, "sat": sat,
                  "r": [round(float(v), 4) for v in rgb[0]], "g": [round(float(v), 4) for v in rgb[1]],
                  "b": [round(float(v), 4) for v in rgb[2]]})


add("base", "A. 기본 변환", "S-Log3를 일반 색으로만 바꾼 상태", [x, x, x], 1.0)
add("neutral", "B. 5600K 뉴트럴 시네마", "흰색은 하얗게(주광 5600K 기준), 부드러운 대비와 살짝 들린 검정",
    tone(curve(1.15, 0.02, 0.06, 1.22)), 0.95)
add("tealorange", "C. 시네마틱 틸&오렌지", "그림자는 청록, 피부·하이라이트는 따뜻하게. 영화 예고편 느낌",
    tone(curve(1.25, 0.015, 0.08, 1.28), sh=(-0.05, 0.02, 0.07), hi=(0.05, 0.01, -0.06)), 1.0)
add("kodak", "D. 코닥 필름 (따뜻)", "따뜻한 하이라이트, 들린 검정, 진한 빨강. 포트라 필름 느낌",
    tone(curve(1.1, 0.06, 0.1, 1.18), sh=(0.0, 0.02, 0.03), hi=(0.05, 0.015, -0.05), gain=(1.03, 1.0, 0.95)), 1.1)
add("fuji", "E. 후지 필름 (차분)", "약간 차갑고 차분한 초록·청록, 낮은 채도. 클래식 크롬 느낌",
    tone(curve(1.15, 0.04, 0.08, 1.22), sh=(-0.02, 0.025, 0.03), gain=(0.97, 1.0, 1.01)), 0.8)
add("matte", "F. 매트 무드", "물 빠진 듯 탈색된 색, 낮은 대비, 회색빛 검정. 감성 브이로그 느낌",
    tone(curve(0.88, 0.1, 0.05, 1.12), hi=(0.02, 0.01, -0.015)), 0.65)
add("refwarm", "G. 레퍼런스 느낌", "레퍼런스 릴스처럼 따뜻하고 선명하게",
    tone(curve(1.12, 0.01, 0.05, 1.15), hi=(0.03, 0.008, -0.035), gain=(1.03, 1.0, 0.97)), 1.2)

add("mono", "H. 흑백", "채도를 뺀 흑백. 진한 대비, 약간 어둡게",
    tone(curve(1.3, 0.01, 0.06, 1.55)), 0.0)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "editor", "looks.json")
with open(out, "w", encoding="utf-8") as f:
    json.dump(LOOKS, f, ensure_ascii=False, indent=1)
print("wrote", out, len(LOOKS))
