"""뷰어 계단 연출용 디딤 기록 → docs/data/stairs.json (시각화용 추정, 분석에는 쓰지 않음)
영상 속 2D 위치(pose_landmarks)로 발이 계단에 닿는 순간과 몇 번째 칸인지를 정한다.
- 계단1 정면·계단2 (발이 보임): 발이 화면에서 멈춘 구간 = 디딤. 멈춘 발의 화면 y를 칸 번호로 바꾼다
  (원근 때문에 아래쪽 칸일수록 화면에서 칸 간격이 넓어지므로, 정상 걷기 영상의 디딤 간격으로 촬영 위치마다 간격 식을 맞춤)
- 계단1 측면 (난간에 다리가 가려짐): 엉덩이가 계단 기울기보다 가장 낮게 내려간 순간 = 디딤. 칸은 디딤마다 1칸 (계단 스킵 2칸)
- MANUAL에 적은 영상은 영상을 직접 보고 정한 값으로 덮어쓴다
입력: extract_image_landmarks.py의 결과 폴더 (영상이 있는 컴퓨터에서만 만들 수 있음), docs/data/index.json, data/clips.csv
사용: python viewer_tools/stairs_track.py <화면 좌표 npz 폴더>
형식 (stairs.json): {"<영상 id>": {"method": "영상 속 발 위치" | "영상 속 엉덩이 위치" | "직접 확인",
                     "events": [[격자 프레임, 디딘 발(0 왼쪽, 1 오른쪽), 칸 번호], ...], "steps": 내려간 칸 수}}
  프레임 번호는 docs/data/clips/<id>.bin의 30fps 격자와 같다. 칸 번호는 0부터 커질수록 아래 칸
"""
import csv
import json
import os
import sys

import numpy as np
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.signal import find_peaks

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1080, 1920
LEAD = 2          # 발이 멈췄다고 판단되기까지의 지연(프레임). 닿는 순간은 그보다 조금 앞
SPEED_LOW = 0.02  # 멈춘 발: 프레임당 이동이 몸통 길이의 2% 미만
# 같은 계단을 같은 자리에서 찍은 묶음. 추가 영상은 가까운 촬영 위치의 간격 식을 쓴다
CALIB_FROM = {"A": "A", "Apad": "Apad", "C": "C", "Cpad": "Cpad", "X1": "A", "X2": "C"}
# 영상을 직접 보고 고친 값: id -> events (자동 결과가 영상과 맞지 않을 때만)
MANUAL = {}


def setup_of(cid):
    if cid.startswith("crab_extra_"):
        return "X1" if cid[-2:] in ("01", "02") else "X2"
    return cid.split("_")[1]


def interp_nan(a):
    idx = np.arange(len(a))
    ok = ~np.isnan(a)
    return np.interp(idx, idx[ok], a[ok]) if ok.sum() >= 2 else a


def load_grid(folder, clip, native_fps):
    z = np.load(os.path.join(folder, f"{clip['id']}.npz"))
    img = z["img"].copy()
    img[..., 0] *= W
    img[..., 1] *= H
    step = 2 if native_fps > 45 else 1
    g0 = round(clip["t0"] * native_fps)
    where = {int(f): k for k, f in enumerate(z["frames"])}
    out = np.full((clip["frames"], 33, 3), np.nan)
    for i in range(clip["frames"]):
        k = where.get(g0 + i * step)
        if k is not None:
            out[i] = img[k]
    return out


def track_points(p):
    torso = np.nanmedian(np.linalg.norm((p[:, 11, :2] + p[:, 12, :2]) / 2 - (p[:, 23, :2] + p[:, 24, :2]) / 2, axis=1))
    feet = []
    for heel, toe in ((29, 31), (30, 32)):
        f = (p[:, heel, :2] + p[:, toe, :2]) / 2
        f = np.stack([interp_nan(f[:, 0]), interp_nan(f[:, 1])], 1)
        feet.append(median_filter(f, size=(5, 1), mode="nearest"))
    hip = (p[:, 23, :2] + p[:, 24, :2]) / 2
    hip = np.stack([interp_nan(hip[:, 0]), interp_nan(hip[:, 1])], 1)
    return feet, hip, torso


def planted_segments(foot, torso, minlen=4, gap=2):
    v = uniform_filter1d(np.r_[0, np.linalg.norm(np.diff(foot, axis=0), axis=1)] / torso, 3)
    low = v < SPEED_LOW
    segs, i = [], 0
    while i < len(v):
        if low[i]:
            j = i
            while j < len(v) and low[j]:
                j += 1
            if segs and i - segs[-1][1] <= gap:
                segs[-1][1] = j
            else:
                segs.append([i, j])
            i = j
        else:
            i += 1
    return [(a, b) for a, b in segs if b - a >= minlen]


def plants(feet, torso):
    out = []
    for k in (0, 1):
        for a, b in planted_segments(feet[k], torso):
            out.append({"foot": k, "start": a, "end": b, "y": float(np.median(feet[k][a:b, 1]))})
    return sorted(out, key=lambda s: s["start"])


def fit_spacing(seqs):
    # 정상 걷기의 연속 디딤 간격 s(y) = a + b*y (화면 픽셀). 칸 좌표 u(y) = ln(a + b*y) / b
    pts = []
    for seq in seqs:
        alt = []
        for s in seq:
            if alt and s["foot"] == alt[-1]["foot"]:
                continue
            alt.append(s)
        pts += [((s0["y"] + s1["y"]) / 2, s1["y"] - s0["y"]) for s0, s1 in zip(alt, alt[1:])]
    pts = np.array(pts)
    keep = pts[:, 1] < np.percentile(pts[:, 1], 90)  # 마지막 바닥 디딤 제외
    b, a = np.polyfit(pts[keep, 0], pts[keep, 1], 1)
    return a, b


def front_events(seq, a, b):
    u = lambda y: np.log(max(a + b * y, 1.0)) / b
    us = np.array([u(s["y"]) for s in seq])
    # 칸 경계의 위치: 모든 디딤이 칸 가운데에 가장 가깝게 오도록
    off = np.angle(np.exp(2j * np.pi * us).mean()) / (2 * np.pi)
    events, cur_foot, cur_n = [], None, None
    for s, uu in zip(seq, us):
        n = int(round(uu - off))
        if cur_n is not None:
            n = max(n, cur_n)                      # 내려가기만 한다
        if s["foot"] == cur_foot and n == cur_n:
            continue
        events.append([max(0, s["start"] - LEAD), s["foot"], n])
        cur_foot, cur_n = s["foot"], n
    n0 = events[0][2] if events else 0
    return [[f, k, n - n0] for f, k, n in events]


def side_events(hip, feet, cls):
    # 계단 기울기(엉덩이 이동 방향)를 뺀 높이가 가장 낮은 순간 = 디딤
    x, y = hip[:, 0], hip[:, 1]
    slope, icpt = np.polyfit(x, y, 1)
    d = uniform_filter1d(y - (slope * x + icpt), 5)
    pk, _ = find_peaks(d, distance=8, prominence=max(3.0, 0.15 * np.std(d)))
    # 엉덩이가 가장 낮은 순간은 발이 닿기 조금 전이라, 앞서 나간 발이 화면에서 가장 낮아지는 첫 프레임으로 옮긴다
    travel = np.sign(x[-1] - x[0]) or 1
    T = len(y)
    events, n = [], 0
    for i in pk:
        j = min(T - 1, i + 6)
        foot = int(np.argmax([travel * feet[0][j, 0], travel * feet[1][j, 0]]))
        win = np.arange(max(0, i - 2), min(T, i + 10))
        fy = feet[foot][win, 1]
        land = int(win[np.argmax(fy >= fy.max() - 3)])
        if events and land <= events[-1][0]:
            land = events[-1][0] + 1
        if events and cls in ("normal", "skip"):
            foot = 1 - events[-1][1]                # 측면에서는 왼발·오른발 구분이 흔들려, 번갈아 딛는 걸음은 번갈아 둔다
        events.append([land, foot, n])
        n += 2 if cls == "skip" else 1
    return events


def main():
    folder = sys.argv[1]
    with open(os.path.join(REPO, "docs", "data", "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    with open(os.path.join(REPO, "data", "clips.csv"), newline="", encoding="utf-8") as f:
        fps = {r["id"]: float(r["native_fps"]) for r in csv.DictReader(f)}
    data = {}
    for c in index["clips"]:
        p = load_grid(folder, c, fps[c["id"]])
        feet, hip, torso = track_points(p)
        data[c["id"]] = dict(clip=c, feet=feet, hip=hip, torso=torso, seq=plants(feet, torso))
    calib = {}
    for key in ("A", "Apad", "C", "Cpad"):
        calib[key] = fit_spacing([d["seq"] for cid, d in data.items() if cid.startswith(f"normal_{key}_")])
        print(f"{key}: s(y) = {calib[key][0]:.1f} + {calib[key][1]:.4f} y")
    out = {}
    for cid, d in data.items():
        setup = setup_of(cid)
        if cid in MANUAL:
            method, events = "직접 확인", MANUAL[cid]
        elif setup in CALIB_FROM:
            method, events = "영상 속 발 위치", front_events(d["seq"], *calib[CALIB_FROM[setup]])
        else:
            method, events = "영상 속 엉덩이 위치", side_events(d["hip"], d["feet"], d["clip"]["cls"])
        steps = events[-1][2] - events[0][2] if events else 0
        out[cid] = {"method": method, "events": [[int(f), int(k), int(n)] for f, k, n in events], "steps": int(steps)}
        print(f"{cid:16s} {method:12s} events {len(events):2d} steps {steps:2d}")
    with open(os.path.join(REPO, "docs", "data", "stairs.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
