"""색보정 공식 (편집기 app.js 의 GLSL 과 같은 공식. 한쪽을 고치면 다른 쪽도 고친다)

입력: 촬영본(S-Log3/S-Gamut3.Cine) 0~1 RGB → 1) 소니 공식 LUT(lut/sony_lc709a.cube, LC-709 TypeA) → 2) 아래 골든 공식.
p = {exposure, temp, tint, look, contrast, shadows, highlights, saturation}
"""
import hashlib, json, os
import numpy as np

DEFAULT = {"exposure": 0.0, "temp": 0.2, "tint": 0.0, "look": 0.75,
           "contrast": 1.0, "shadows": 0.02, "highlights": -0.09, "saturation": 0.95}
BASE_LUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lut", "sony_lc709a.cube")
_base = None


def base_lut():
    global _base
    if _base is None:
        rows = [l.split() for l in open(BASE_LUT) if l[:1].isdigit() or l[:1] == "-"]
        n = round(len(rows) ** (1 / 3))
        _base = np.array(rows, float).reshape(n, n, n, 3)   # [b][g][r]
    return _base


def apply_base(c):
    L = base_lut(); n = L.shape[0]
    x = np.clip(c, 0, 1) * (n - 1); i = np.minimum(np.floor(x).astype(int), n - 2); f = x - i
    r, g, b = i[..., 0], i[..., 1], i[..., 2]; fr, fg, fb = f[..., 0:1], f[..., 1:2], f[..., 2:3]
    out = 0
    for db, wb in ((0, 1 - fb), (1, fb)):
        for dg, wg in ((0, 1 - fg), (1, fg)):
            for dr, wr in ((0, 1 - fr), (1, fr)):
                out = out + L[b + db, g + dg, r + dr] * wb * wg * wr
    return out
KEYS = list(DEFAULT.keys())


def merged(*layers):
    p = dict(DEFAULT)
    for l in layers:
        if l:
            for k in KEYS:
                if k in l and l[k] is not None:
                    p[k] = float(l[k])
    return p


def luma(c):
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722


STOP = 261.5 * np.log10(2) / 1023   # S-Log3 에서 1스톱 = 코드값 이만큼


def pre(c, p):
    """노출은 카메라처럼 로그(LUT 앞)에서: 밝은 곳은 소니 LUT 가 부드럽게 눌러 준다."""
    return c + p["exposure"] * STOP


def rolloff(c, k=0.82):
    """밝은 곳이 하얗게 잘리지 않게 1 근처에서 부드럽게 눕힌다."""
    over = np.maximum(c - k, 0)
    return np.where(c > k, k + (1 - k) * np.tanh(over / (1 - k)), c)


def full(c, p):
    return grade(apply_base(pre(c, p)), p)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def grade(c, p):
    """app.js GLSL 과 한 줄씩 같은 공식."""
    t, g = p["temp"], p["tint"]
    L0 = luma(c)[..., None]
    c = c * np.array([1 + 0.12 * t, 1 - 0.05 * g, 1 - 0.12 * t])
    c = c * (L0 / np.maximum(luma(c)[..., None], 1e-4))            # 화이트밸런스는 색만, 밝기는 그대로
    L = np.clip(luma(c), 0, 1)[..., None]
    hl = smoothstep(0.65, 1.0, L)
    c = c + p["look"] * (np.array([0.035, 0.012, -0.045]) * (1 - L)
                         + np.array([0.06, 0.02, -0.06]) * (L * (1 - L) * 2)) * (1 - hl)   # 골든 톤은 어두운·중간 톤에만
    Lb = luma(c)[..., None]
    Lc = 0.45 + (Lb - 0.45) * p["contrast"]                             # 밝기 곡선(색상 유지)
    lc = np.clip(Lc, 0, 1); Lc = Lc + p["shadows"] * (1 - lc) ** 2
    lc = np.clip(Lc, 0, 1); Lc = Lc + p["highlights"] * lc ** 2
    Lc = np.maximum(Lc, 0)
    c = c * np.clip(Lc / np.maximum(Lb, 1e-3), 0, 4)
    L2 = luma(c)[..., None]
    s = p["saturation"] * (1 - 0.9 * smoothstep(0.55, 1.0, L2))        # 밝을수록 채도 빼서 깨끗한 흰색으로
    c = np.maximum(L2 + (c - L2) * s, 0)
    m = c.max(-1, keepdims=True); k = 0.8                               # 가장 밝은 채널 기준 롤오프(색상 유지)
    m2 = np.where(m > k, k + (1 - k) * np.tanh((m - k) / (1 - k)), m)
    c = c * (m2 / np.maximum(m, 1e-4))
    return np.clip(c, 0, 1)


def lut_file(p, cache_dir, size=33):
    key = hashlib.md5(json.dumps(["sony_lc709a_v3"] + [p[k] for k in KEYS]).encode()).hexdigest()[:12]
    path = os.path.join(cache_dir, f"lut_{key}.cube")
    if os.path.exists(path):
        return path
    os.makedirs(cache_dir, exist_ok=True)
    r = np.linspace(0, 1, size)
    # .cube 순서: r 가장 빠르게, 그다음 g, b
    b, g, rr = np.meshgrid(r, r, r, indexing="ij")
    grid = np.stack([rr, g, b], -1).reshape(-1, 3)
    out = full(grid, p)
    with open(path + ".tmp", "w") as f:
        f.write(f"LUT_3D_SIZE {size}\n")
        for v in out:
            f.write(f"{v[0]:.5f} {v[1]:.5f} {v[2]:.5f}\n")
    os.replace(path + ".tmp", path)
    return path
