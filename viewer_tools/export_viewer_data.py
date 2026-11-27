"""웹 뷰어 데이터 내보내기 → docs/data/index.json, clips/<id>.bin, vis/<id>.bin (형식: docs/data/FORMAT.md)
사용: python viewer_tools/export_viewer_data.py
입력: viewer_tools/original_keypoints/*.npz (원래 추출), data/raw_keypoints/*.npz (실험 F 추출), data/clips.csv (fps 등)
"""
import csv
import json
import os
import sys

import numpy as np

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO, "scripts"))
# 가져올 때 data/processed/ 빈 폴더가 생긴다 (gitignore 대상)
from p1_2_post_processing import (load_raw_keypoints, create_height_corrected_target, create_refined_target,
                                  to_30fps, fill_hidden_joints, smooth_sequence, fix_bone_length)

OLD = os.path.join(REPO, "viewer_tools", "original_keypoints")
NEW = os.path.join(REPO, "data", "raw_keypoints")
OUT = os.path.join(REPO, "docs", "data")
STAGES = [("provided", "제공 방법"), ("A", "+A 바닥 스무딩"), ("B", "+B 관절 스무딩"), ("C", "+C 관절 사이 길이 고정"),
          ("D", "+D 가려짐 보간"), ("E", "+E 30fps 통일"), ("F", "+F 추출 단계 수정")]
MISSING = -32768
ORDER = {"normal": 0, "stepto": 1, "crab": 2, "skip": 3, "front": 0, "side": 1, "stairs2": 2}


def read_clips():
    with open(os.path.join(REPO, "data", "clips.csv"), newline="", encoding="utf-8") as f:
        clips = [dict(r, padding=r["padding"] == "1", extra=r["extra"] == "1", take=int(r["take"]),
                      native_fps=float(r["native_fps"])) for r in csv.DictReader(f)]
    return sorted(clips, key=lambda c: (c["extra"], ORDER[c["cls"]], ORDER[c["place"]], c["padding"], c["take"]))


def load(kp_dir, cid):
    path = os.path.join(kp_dir, f"{cid}.npz")
    data = np.load(path, allow_pickle=True)["data"]
    frames = data[::33, 0].astype(int)
    assert (np.diff(frames) > 0).all()
    return load_raw_keypoints(path), data[:, 5].reshape(-1, 33), frames


def compute_stages(cid, fps):
    """실험 여정 7단계 {단계: (T,33,3) 미터, 원래 영상 프레임 번호}. 제공 방법·+A~+D는 원래 추출·원래 fps (A 15, B 5)"""
    step = max(1, round(fps / 30))
    raw, vis, fr = load(OLD, cid)
    out = {"provided": (create_height_corrected_target(raw), fr),
           "A": (create_refined_target(raw, 15), fr),
           "B": (create_refined_target(smooth_sequence(raw, 5), 15), fr),
           "C": (create_refined_target(fix_bone_length(smooth_sequence(raw, 5)), 15), fr),
           "D": (create_refined_target(fix_bone_length(smooth_sequence(fill_hidden_joints(raw, vis, 0.5), 5)), 15), fr)}
    keep = fr % step == 0  # +E: 원래 추출을 30fps로 줄인 뒤 최종 파이프라인 (A 7, B 3)
    out["E"] = (create_refined_target(fix_bone_length(smooth_sequence(fill_hidden_joints(raw[keep], vis[keep], 0.5), 3)), 7),
                fr[keep])
    raw, vis, fr = load(NEW, cid)  # +F: 실험 F 추출에 p1_2 main()과 같은 계산 (= data/processed/<id>_refined.npy)
    seq, v = to_30fps(raw, vis, fr, fps)
    out["F"] = (create_refined_target(fix_bone_length(smooth_sequence(fill_hidden_joints(seq, v)))), fr[fr % step == 0])
    return out, step


def to_grid(stages, step):
    """30fps 격자(원래 프레임 번호가 step의 배수)에 올려 Int16 mm로. 검출 안 된 프레임은 MISSING"""
    on = [fr[fr % step == 0] for _, fr in stages.values()]
    f0, f1 = min(f.min() for f in on), max(f.max() for f in on)
    grid = np.full((len(STAGES), (f1 - f0) // step + 1, 33, 3), MISSING, dtype="<i2")
    for k, (sid, _) in enumerate(STAGES):
        seq, fr = stages[sid]
        m = fr % step == 0
        mm = np.round(seq[m] * 1000)
        assert np.abs(mm).max() < 32767
        grid[k, (fr[m] - f0) // step] = mm
    return grid, f0


def vis_grid(cid, step, f0, n):
    """visibility를 같은 격자에 Uint8(×255)로. [0] 원래 추출(제공 방법~+E), [1] 실험 F 추출(+F). 검출 안 된 프레임은 0"""
    out = np.zeros((2, n, 33), dtype=np.uint8)
    for k, kp_dir in enumerate((OLD, NEW)):
        _, vis, fr = load(kp_dir, cid)
        m = fr % step == 0
        out[k, (fr[m] - f0) // step] = np.round(vis[m] * 255)
    return out


def main():
    os.makedirs(os.path.join(OUT, "clips"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "vis"), exist_ok=True)
    entries = []
    for c in read_clips():
        stages, step = compute_stages(c["id"], c["native_fps"])
        grid, f0 = to_grid(stages, step)
        grid.tofile(os.path.join(OUT, "clips", f"{c['id']}.bin"))
        vis_grid(c["id"], step, f0, grid.shape[1]).tofile(os.path.join(OUT, "vis", f"{c['id']}.bin"))
        entries.append({"id": c["id"], "cls": c["cls"], "place": c["place"], "padding": c["padding"], "extra": c["extra"],
                        "take": c["take"], "frames": grid.shape[1], "t0": round(f0 / c["native_fps"], 4),
                        "file": f"clips/{c['id']}.bin", "visFile": f"vis/{c['id']}.bin"})
    index = {"fps": 30, "unit": "mm", "joints": 33, "visThreshold": 0.5, "stages": [{"id": s, "label": l} for s, l in STAGES], "clips": entries}
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    print(f"{len(entries)}개 영상 → docs/data")


if __name__ == "__main__":
    main()
