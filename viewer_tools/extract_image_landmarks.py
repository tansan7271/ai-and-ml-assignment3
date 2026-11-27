"""뷰어 계단 추정용: p1과 같은 설정으로 영상을 다시 돌려 화면 좌표(pose_landmarks)를 저장
영상은 레포에 없으므로 영상이 있는 컴퓨터에서만 실행할 수 있다. 결과 npz도 레포에 넣지 않는다 (stairs_track.py의 입력)
p1과 같은 규칙: 영상마다 reset, 60fps 영상은 하나 건너 하나, Pose 설정 동일
저장: <out>/<영상>.npz  frames (T,), img (T,33,3) = x, y (정규화 화면 좌표), visibility
사용: python viewer_tools/extract_image_landmarks.py <영상 폴더> <저장 폴더> [영상 이름 ...]
"""
import os
import sys

import cv2
import mediapipe as mp
import numpy as np

video_dir, out_dir = sys.argv[1], sys.argv[2]
names = sys.argv[3:] or sorted(f[:-4] for f in os.listdir(video_dir) if f.endswith(".mp4"))
os.makedirs(out_dir, exist_ok=True)
pose = mp.solutions.pose.Pose(static_image_mode=False, model_complexity=2, smooth_landmarks=True,
                              enable_segmentation=False, min_detection_confidence=0.5, min_tracking_confidence=0.5)

for name in names:
    pose.reset()
    cap = cv2.VideoCapture(os.path.join(video_dir, f"{name}.mp4"))
    step = max(1, round(cap.get(cv2.CAP_PROP_FPS) / 30))
    frames, img = [], []
    idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % step == 0:
            res = pose.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            if res.pose_landmarks:
                frames.append(idx)
                img.append([[l.x, l.y, l.visibility] for l in res.pose_landmarks.landmark])
        idx += 1
    cap.release()
    np.savez(os.path.join(out_dir, f"{name}.npz"), frames=np.array(frames), img=np.array(img))
    print(f"{name}: {len(frames)} frames", flush=True)
