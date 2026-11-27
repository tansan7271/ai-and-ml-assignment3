# 계단 내려가기 3D 모션 데이터 후처리

인공지능과머신러닝 과제 3 (3D Motion Data Post-Processing) · 김도균 (20225525)

직접 촬영한 계단 내려가기 영상에서 MediaPipe Pose로 3D 모션 데이터(world landmarks)를 추출하고, 데이터의 문제를 후처리로 개선한 코드와 데이터입니다. 강의에서 제공한 post-processing(제공 방법)을 먼저 적용했고, 남은 문제는 실험 A~F로 하나씩 수정했습니다. 기말 프로젝트에서는 이 데이터로 계단 내려가기 보행 방식을 분류해, 이동이 힘든 사람이 많이 이용하는 계단을 찾는 것을 목표로 합니다.

## 웹 뷰어

https://tansan7271.github.io/ai-and-ml-assignment3/

- 영상 52개 중 하나를 선택하면 두 화면에서 같은 순간이 동시에 재생됩니다. 왼쪽 "제공 방법"은 원래 p1 추출에 제공 코드의 높이 보정을 그대로 적용한 결과이고, 오른쪽 "추가 후처리"는 실험 A~F를 더한 결과입니다.
- 오른쪽 위의 단계 버튼 +A ~ +F로 실험을 하나씩 더한 결과를 비교할 수 있습니다. 기본값은 모든 실험을 적용한 +F입니다.
- 표시 방식은 뼈대, 사람 모델, 둘 다 중에서 선택 가능하며, 기본값은 둘 다입니다.
- 빨간 관절은 visibility가 0.5 미만이어서 가려진 것으로 판단한 관절입니다. +D 가려짐 보간부터는 이 관절을 앞뒤 프레임 사이 값으로 채운 결과이며, 가림 표시 버튼으로 끌 수 있습니다.
- 잔상은 지난 자세를 옅게 겹쳐 그린 것입니다. 떨림이 크면 선이 번져 보입니다.
- 데이터에는 계단 위치와 몸 표면 정보가 없으므로 계단과 사람 모델은 시각화를 위한 추정입니다. 계단은 +F 결과로 추정해 두 화면에 똑같이 그렸고, 발이 닿는 순간에 맞춰 움직입니다.

## 폴더 구조

```
.
├─ README.md
├─ LICENSE-viewer.txt                 웹 뷰어 코드의 MIT 라이선스
├─ environment.yml                    conda 환경 (강의 제공 파일 그대로)
├─ scripts/
│  ├─ p1_create_raw_keypoints.py      영상 → 3D 키포인트 (수정)
│  ├─ p1_2_post_processing.py         키포인트 → raw / target / refined (수정)
│  └─ p2_*, p3_*, p4_*, ex2_mnist.py  강의 제공 코드 그대로 (과제 3에서는 미사용)
├─ utils/viser_test.py                Viser 재생 (강의 제공 코드 그대로)
├─ data/
│  ├─ clips.csv                       영상 목록 (동작, 촬영 위치, 옷, fps, 프레임 수)
│  ├─ raw_keypoints/                  영상 52개의 키포인트 npz (p1 결과)
│  ├─ raw_videos/                     p1 입력 영상 위치 (저장소에는 미포함)
│  └─ processed/                      p1_2 결과 생성 위치 (저장소에는 미포함)
├─ docs/                              웹 뷰어 (GitHub Pages)
│  ├─ index.html, css/, js/           뷰어 화면과 코드
│  ├─ data/
│  │  ├─ index.json                   영상 목록과 단계 이름
│  │  ├─ clips/                       영상별 7단계 관절 좌표
│  │  ├─ vis/                         영상별 관절 visibility
│  │  ├─ stairs.json                  계단 디딤 기록 (시각화용 추정)
│  │  └─ FORMAT.md                    뷰어 데이터 형식
│  ├─ assets/                         사람 모델(mannequin.glb)과 라이선스 문서
│  └─ vendor/                         three.js
└─ viewer_tools/
   ├─ export_viewer_data.py           뷰어 데이터 생성
   ├─ original_keypoints/             원래 p1으로 추출한 키포인트 (뷰어 왼쪽 계산용)
   ├─ extract_image_landmarks.py      영상 속 2D 관절 위치 추출 (계단 추정용)
   ├─ stairs_track.py                 계단 디딤 기록 생성
   └─ rig/                            사람 모델 생성 스크립트 (Blender)
```

## 설치

conda(Miniconda 또는 Anaconda)가 필요합니다.

```
git clone https://github.com/tansan7271/ai-and-ml-assignment3.git
cd ai-and-ml-assignment3
conda env create -f environment.yml
conda activate ai_ml_final
```

- `environment.yml`은 강의에서 배포한 파일과 같습니다. 기존 `ai_ml_final` 환경이 있으면 그대로 사용 가능합니다.
- 다른 이름으로 생성하려면 `conda env create -n <이름> -f environment.yml`과 `conda activate <이름>`을 실행합니다.
- 첫 설치는 내려받을 패키지가 많아 몇 분이 걸립니다. 설치된 환경의 크기는 약 2.8 GB입니다.
- 동작을 확인한 환경은 macOS(Apple Silicon)입니다. 설치된 버전은 Python 3.10.22, mediapipe 0.10.21, opencv-python 4.11.0.86, numpy 1.26.4, pandas 2.3.3, viser 1.1.1입니다. viser는 yml에 버전이 지정되어 있지 않아 설치 시점의 최신 버전을 받습니다.

## 실행 순서

아래 명령은 모두 저장소 최상위 폴더(이 README가 있는 폴더)에서 실행합니다.

### 1. 키포인트 추출 (선택)

원본 영상은 저장소에 포함하지 않았습니다. 52개 영상의 추출 결과가 `data/raw_keypoints/`에 이미 있으므로 이 단계는 생략 가능합니다.

다른 영상으로 추출하려면 mp4 파일을 `data/raw_videos/`에 두고 다음 명령을 실행합니다.

```
python scripts/p1_create_raw_keypoints.py
```

- `data/raw_videos/`의 `.mp4`를 이름순으로 모두 처리합니다. 결과는 `data/raw_keypoints/<영상 이름>.npz`로 저장되고, 같은 이름의 파일은 덮어씁니다.
- 폴더가 없거나 비어 있으면 빈 폴더만 생성하고 종료합니다. 기존 키포인트는 변경되지 않습니다.
- 첫 실행 시 MediaPipe가 모델 파일(`pose_landmark_heavy.tflite`)을 내려받으므로 인터넷 연결이 필요합니다.
- npz의 `data` 배열은 한 행이 한 프레임의 관절 하나입니다. 열은 `frame, landmark, x, y, z, visibility`입니다. 단위는 미터이고, y축은 위쪽이 양수입니다.

### 2. 후처리

```
python scripts/p1_2_post_processing.py
```

`data/raw_keypoints/`의 npz 52개를 처리해 `data/processed/`에 영상마다 파일 5개, 총 260개를 생성합니다. 처리는 1분 이내에 끝나며, 이어서 Viser 서버가 실행됩니다(3번).

| 파일 | 내용 |
|---|---|
| `<영상>_raw.npy` | 추출한 좌표 원본. 모양 (프레임 수, 33, 3) |
| `<영상>_target.npy`, `_target.csv` | 제공 방법 적용 결과. 프레임마다 낮은 발을 바닥(y = 0)에 맞춤 |
| `<영상>_refined.npy`, `_refined.csv` | 실험 A~F 적용 결과 (30fps) |

CSV는 유니티 비교용입니다.

영상이 없어도 결과는 같습니다. 스크립트는 영상 파일에서 fps를 읽습니다. 영상이 없으면 영상마다 `OpenCV: Couldn't read video stream from file ...` 경고가 출력되고 fps가 0으로 읽힙니다. 이 경우 프레임을 건너뛰지 않습니다. 저장소의 키포인트는 p1에서 이미 30fps로 추출했기 때문에 건너뛸 프레임이 없습니다. 영상 없이 생성한 260개 파일이 제출 결과와 값까지 일치함을 확인했습니다.

### 3. Viser로 보기

p1_2는 처리를 마친 뒤 Viser 서버를 실행하고, 마지막으로 처리한 영상의 target을 반복 재생합니다. 터미널에 아래 상자가 출력되면 상자 안의 주소를 브라우저에서 엽니다. 기본 주소는 http://localhost:8080 이며, 포트가 사용 중이면 다음 번호로 바뀝니다.

```
╭────── viser (listening *:8080) ───────╮
│   HTTP      │ http://localhost:8080   │
```

- 그 아래 줄의 `Open browser → http://localhost:4242`는 제공 코드에 고정된 문구로, 실제 주소와 다릅니다.
- 재생되는 영상은 운영체제가 파일을 읽는 순서에 따라 달라집니다.
- 데이터가 30fps이므로 재생 속도도 30fps로 맞췄습니다. 제공 코드는 60fps였습니다.
- 터미널에서 Ctrl+C를 누르면 종료됩니다.

한 영상의 target과 refined를 나란히 비교하려면 p1_2를 Ctrl+C로 종료한 뒤 아래 명령을 실행합니다. 제공 코드의 `play_two_sequences`를 그대로 호출하는 명령입니다. 왼쪽에 target, 1.5 m 오른쪽에 refined가 30fps로 재생됩니다. `normal_B_01` 대신 다른 영상 이름도 사용 가능합니다.

```
python -c "import numpy as np; from utils.viser_test import PoseViser; d = 'data/processed/normal_B_01'; PoseViser(fps=30).play_two_sequences(np.load(d + '_target.npy'), np.load(d + '_refined.npy'))"
```

## 변경 사항

실험 이름은 문제를 발견한 순서를 따릅니다. 실제 처리 순서는 F → E → D → B → C → A입니다. 가려진 관절은 스무딩 전에 먼저 채우고, 바닥 높이 보정은 마지막에 수행합니다. 제공 방법(`create_height_corrected_target`)은 수정하지 않았고, target으로 저장해 비교 기준으로 사용합니다.

| 파일 | 변경 내용 | 이유 |
|---|---|---|
| p1 | 유튜브 URL 대신 `data/raw_videos/`의 mp4 입력 | 직접 촬영한 영상을 사용하기 때문입니다 |
| p1 | 실험 F: 영상마다 `pose_model.reset()` 호출 | MediaPipe는 앞 프레임의 추적 결과를 이어서 사용합니다. 이 추적 상태가 다음 영상으로 넘어가 처리 순서에 따라 결과가 달라졌습니다. reset 적용 후 마지막 골반 추락 영상이 사라졌습니다 |
| p1 | 실험 F: 60fps 영상은 한 프레임씩 건너뛰어 30fps로 입력 | MediaPipe의 legacy Pose는 30fps 입력을 가정합니다. 30fps로 입력하자 떨림이 더 줄었습니다 |
| p1_2 | 실험 E `to_30fps`: 60fps 키포인트를 30fps로 통일 | 평균 구간을 프레임 수로 정하면 30fps 영상에서는 구간이 두 배 길어져 동작이 더 많이 깎였습니다. 30fps로 통일하고 평균 구간을 시간 기준으로 정했습니다. 실험 F 이후에는 키포인트가 이미 30fps이므로 변화가 없습니다 |
| p1_2 | 실험 D `fill_hidden_joints`: visibility 0.5 미만인 관절을 앞뒤 프레임 사이 값으로 보간 | 계단1 측면에서는 난간에 다리가 가려져 좌표가 튀었습니다. 제공 코드에서 버리던 visibility를 함께 읽도록 수정했습니다. 기준 0.5는 MediaPipe 그리기 코드를 따랐습니다 |
| p1_2 | 실험 B `smooth_sequence`: 모든 관절에 평균 구간 3프레임(0.1초)의 이동 평균 적용 | smooth_landmarks를 켜도 손발의 떨림이 남았습니다. 구간을 늘리면 무릎 굽힘 폭이 줄어 동작이 뭉개졌습니다 |
| p1_2 | 실험 C `fix_bone_length`: 팔다리의 관절 사이 길이를 영상 전체 중앙값으로 고정 (방향은 유지) | 팔다리 길이가 프레임마다 달라졌고, 스무딩으로는 줄지 않았습니다. 좌우 차이가 촬영 위치와 무관하게 같은 방향이어서 좌우에 같은 길이를 적용했습니다 |
| p1_2 | 실험 A `create_refined_target`: 발 관절 6개의 최저점을 바닥 높이로 잡고 평균 구간 7프레임(약 0.25초)의 이동 평균 적용 | 제공 방법은 매 프레임 발끝 하나를 바닥으로 잡아 발끝의 떨림이 몸 전체로 번졌습니다. 구간을 늘리면 발이 바닥 아래로 눌리는 깊이가 커졌습니다 |

## 결과

두 손 난간 영상 4개를 제외한 48개 영상의 평균입니다. 제공 코드를 그대로 실행한 결과(원래 p1 추출 + 제공 방법)와 실험 A~F를 모두 적용한 최종 결과를 비교했습니다. 웹 뷰어의 왼쪽과 오른쪽 +F가 이 두 결과에 해당합니다.

- 떨림(모든 관절의 가속도 평균): 34.2 → 9.5 m/s² (−72%)
- 동작 크기(무릎 굽힘 폭): 45.9° → 44.8° (−2.4%)
- 골반 추락(걷는 중에는 있을 수 없게 골반이 떨어진 영상): 12개 → 0개

저장소의 키포인트로 생성한 `_target.npy`와 `_refined.npy`를 비교하면 떨림은 31.2 → 9.5 m/s² (−70%), 골반 추락 영상은 8개 → 0개입니다.

## 데이터

- 영상은 기본 48개와 추가 4개, 총 52개입니다.
- 기본 48개는 동작 4가지 × 촬영 위치 3곳 × 옷 2가지 × 2회로 구성했습니다.
  - 동작: 정상, 두 발 모으기, 꽃게걸음, 계단 스킵. 계단 스킵은 이동이 힘든 사람이 하기 어려운 동작으로, 비교용으로 포함했습니다
  - 촬영 위치: 계단1 정면, 계단1 측면, 계단2
  - 옷: 평상복, 패딩
- 추가 4개는 두 손으로 난간을 잡고 내려가는 꽃게걸음입니다. 조건 비율을 맞추기 위해 지표 계산에서는 이 4개를 제외했습니다.
- 계단1은 60fps, 계단2는 30fps로 촬영했습니다. 영상별 정확한 fps는 `data/clips.csv`의 `native_fps`에 있습니다.
- 파일 이름은 `<동작>_<위치>[pad]_<번호>` 형식입니다. 동작은 normal(정상), stepto(두 발 모으기), crab(꽃게걸음), skip(계단 스킵)입니다. 위치는 A(계단1 정면), B(계단1 측면), C(계단2)이고, pad는 패딩입니다. 예를 들어 `normal_Bpad_01`은 정상, 계단1 측면, 패딩, 첫 번째 영상입니다. 추가 영상은 `crab_extra_01`~`04`입니다.
- 저장소에는 키포인트 npz, `data/clips.csv`, 뷰어 데이터를 포함했습니다. `data/raw_keypoints/`는 수정한 p1으로, `viewer_tools/original_keypoints/`는 원래 p1으로 추출한 결과입니다.
- 원본 영상은 얼굴이 나오므로 포함하지 않았습니다. `data/processed/`는 p1_2로 다시 생성할 수 있어 포함하지 않았습니다.

## 웹 뷰어 다시 만들기

뷰어 데이터(`docs/data/index.json`, `docs/data/clips/`, `docs/data/vis/`)는 아래 명령으로 생성합니다. 영상 없이 저장소의 키포인트 두 폴더와 `data/clips.csv`만 사용합니다. 다시 실행하면 저장소의 파일과 동일한 파일이 생성됩니다. 형식은 `docs/data/FORMAT.md`에 정리했습니다.

```
python viewer_tools/export_viewer_data.py
```

뷰어를 로컬에서 열려면 `docs/`에서 정적 서버를 실행한 뒤 http://localhost:8000 에 접속합니다. `index.html`을 파일로 직접 열면 브라우저가 데이터를 읽지 못합니다.

```
cd docs
python -m http.server 8000
```

- 계단 디딤 기록(`docs/data/stairs.json`)은 영상 속 발 위치로 정했기 때문에 영상이 있어야 다시 생성할 수 있습니다. `viewer_tools/extract_image_landmarks.py`, `viewer_tools/stairs_track.py` 순서로 실행합니다. 사용법은 각 파일 첫머리에 있습니다.
- 사람 모델(`docs/assets/mannequin.glb`)은 Quaternius의 Universal Animation Library 묶음에 든 마네킹으로 생성합니다. 다시 만들려면 Blender와 묶음 안의 `UAL1_Standard.glb`가 필요합니다. `viewer_tools/rig/bake_open_mannequin.py`가 뼈 이름과 쉬는 자세를 뷰어에 맞춥니다. 내려받는 곳과 명령은 `viewer_tools/rig/README.md`에 정리했습니다.

## 출처와 라이선스

- `scripts/`, `utils/`, `environment.yml`은 강의에서 제공한 코드를 바탕으로 합니다. 이 중 p1과 p1_2만 수정했습니다.
- 3D 키포인트 추출: MediaPipe Pose (Google, Apache License 2.0)
- 웹 뷰어: three.js r170 (MIT License, `docs/vendor/three/LICENSE`)
- 사람 모델: Quaternius, Universal Animation Library의 마네킹 (CC0 1.0, https://quaternius.itch.io/universal-animation-library). 원본을 수정해 사용했습니다. 자세한 내용은 `docs/assets/LICENSE-mannequin.md`에 있습니다.

라이선스 적용 범위는 다음과 같습니다.

- 강의에서 제공한 파일(`environment.yml`, `utils/viser_test.py`, `scripts/`의 `p2_*.py`·`p3_*.py`·`p4_*.py`·`ex2_mnist.py`, p1과 p1_2의 원래 부분)은 강의 자료이며, 이 저장소의 라이선스를 적용하지 않습니다.
- 이 저장소를 위해 작성한 웹 뷰어 코드(`docs/index.html`, `docs/css/`, `docs/js/`, `viewer_tools/`)는 MIT 라이선스로 공개합니다. 전문은 `LICENSE-viewer.txt`에 있습니다.
- 외부에서 가져온 부분은 각각의 라이선스를 따릅니다. three.js는 MIT(`docs/vendor/three/`), 사람 모델은 CC0(`docs/assets/LICENSE-mannequin.md`)입니다.
