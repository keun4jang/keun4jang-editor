"""S-Log3 / S-Gamut3.Cine (소니 A7S3) -> Rec.709 기본 변환 LUT(.cube) 생성.  사용: python make_lut.py [노출배수] [출력]"""
import sys, numpy as np
exp = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
out = sys.argv[2] if len(sys.argv) > 2 else "slog3_709.cube"
N = 33
M = np.array([[1.6269474, -0.5401385, -0.0868089],
              [-0.1785155, 1.4179409, -0.2394254],
              [-0.0444361, -0.1959199, 1.2403560]])
def slog3_to_lin(v):              # v: ffmpeg가 limited->full로 펼친 0..1 값
    cv = (64 + v * 876) / 1023.0  # 원래 10bit 코드값
    hi = (10 ** ((cv * 1023 - 420) / 261.5)) * 0.19 - 0.01
    lo = (cv * 1023 - 95) * 0.01125 / (171.2102946929 - 95)
    return np.where(cv >= 171.2102946929 / 1023, hi, lo)
def tone(x):                      # ACES 근사 필르믹 커브
    x = np.maximum(x, 0)
    return np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
def oetf(l):                      # 화면용 감마(sRGB 근사)
    return np.where(l <= 0.0031308, 12.92 * l, 1.055 * np.power(l, 1 / 2.4) - 0.055)
g = np.linspace(0, 1, N)
b, gg, r = np.meshgrid(g, g, g, indexing="ij")   # .cube는 R이 가장 빨리 변한다
rgb = np.stack([r, gg, b], -1).reshape(-1, 3)
lin = slog3_to_lin(rgb) @ M.T
res = oetf(tone(lin * exp * 1.6))
with open(out, "w") as f:
    f.write(f"TITLE \"SLog3 to 709 x{exp}\"\nLUT_3D_SIZE {N}\n")
    for p in np.clip(res, 0, 1): f.write(f"{p[0]:.6f} {p[1]:.6f} {p[2]:.6f}\n")
print("wrote", out)
