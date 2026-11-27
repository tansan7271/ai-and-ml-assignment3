# 뷰어 데이터 형식

## 파일
```
docs/data/index.json          영상 목록과 단계 이름
docs/data/clips/<id>.bin      영상 1개의 7단계 관절 좌표
docs/data/vis/<id>.bin        영상 1개의 관절 visibility (추출 2개)
```

`index.json`
- `fps` 30, `unit` "mm", `joints` 33, `visThreshold` 0.5
- `stages`: 단계 7개. 순서가 `.bin` 안의 순서입니다 (provided, A, B, C, D, E, F)
- `clips[]`: `id`, `cls`(normal / stepto / crab / skip), `place`(front / side / stairs2), `padding`, `extra`(두 손 난간 추가 영상), `take`, `frames`(격자 프레임 수), `t0`(첫 격자 프레임의 영상 시각, 초), `file`, `visFile`

`<id>.bin`
- Int16 little-endian, 헤더 없음, 모양 `[7][frames][33][3]`, 단위 mm
- 값 위치: `((단계 * frames + i) * 33 + 관절) * 3 + 축`
- 그 단계에서 검출되지 않은 프레임은 세 값 모두 `-32768`입니다. 원래 추출(제공 방법~+E)과 실험 F 추출(+F)은 검출된 프레임이 조금 달라서, 빈 프레임 위치가 단계마다 다를 수 있습니다
- 1 mm 단위로 반올림했으므로 위치 오차는 0.5 mm 이하입니다

## 가려진 관절 (`vis/<id>.bin`)
- Uint8, 헤더 없음, 모양 `[2][frames][33]`, 값 = round(visibility × 255). 격자는 같은 영상의 `clips/<id>.bin`과 같습니다
- [0] = 원래 추출 (제공 방법, +A~+E가 씀), [1] = 실험 F 추출 (+F가 씀). 그 추출에서 검출되지 않은 프레임은 0입니다
- visibility가 `visThreshold`(0.5)보다 작으면 가려진 관절로 봅니다. 값으로는 128 미만입니다 (전체 키포인트에서 반올림 때문에 판정이 바뀐 관절은 없습니다)
- +D부터는 이 관절들을 앞뒤로 잘 보인 프레임 값 사이의 선형 보간으로 채웁니다 (`fill_hidden_joints`). 제공 방법~+C에서는 검출된 값을 그대로 씁니다
- 다리 관절(23~32) 중 가려진 비율 (48개 영상): 정면 1.9% / 1.8%, 측면 34.6% / 36.4%, 계단2 4.3% / 5.8% (원래 추출 / 실험 F 추출)

```js
const v = new Uint8Array(await (await fetch("data/" + clip.visFile)).arrayBuffer());
const src = stageId => (stageId === "F" ? 1 : 0);            // +F만 실험 F 추출
function hidden(stageId, i, j) {                             // 관절 j가 가려졌는가
  return v[(src(stageId) * N + i) * 33 + j] < 128;           // = visibility < 0.5
}
```

## 시간
- 프레임 i의 시각 = `t0 + i/30`초
- 격자는 원래 영상 프레임 번호 기준입니다. 60fps 영상은 짝수 프레임, 30fps 영상은 모든 프레임입니다. 어느 단계든 하나라도 검출된 첫 프레임부터 마지막 프레임까지입니다
- 실제 영상 fps는 59.59~59.94 또는 29.97~30.05입니다(`data/clips.csv`의 `native_fps`). 그래서 `i/30`으로 계산한 시각은 영상 끝에서 최대 0.04초 어긋납니다. 정확한 원래 프레임 번호는 `round(t0 * native_fps) + i * step`입니다 (step: 60fps 2, 30fps 1)

## 좌표축 (+F 52개 영상에서 확인한 값)
- 원점은 두 엉덩이(23, 24)의 가운데입니다. 엉덩이 가운데의 x, z 평균이 0.002 m 안입니다. MediaPipe 월드 좌표라서 몸 전체의 이동은 없습니다
- y가 위입니다. 바닥 보정 후 발 관절(27~32) 최저점이 0이고, 엉덩이 y는 약 0.78 m, 코 y는 약 1.3 m입니다
- z는 카메라 쪽이 음수입니다. 정면 영상에서 코(0)가 두 어깨 가운데보다 z가 약 0.28 m 작습니다. 사람은 −z 쪽(카메라)을 봅니다
- x는 영상 오른쪽이 양수입니다. 정면 영상에서 왼쪽 어깨(11) x − 오른쪽 어깨(12) x가 약 +0.31 m입니다. 사람의 왼쪽이 +x입니다
- 그래서 저장된 (x, y, z)는 왼손 좌표계(거울상)입니다. Three.js 같은 오른손 좌표계에서는 **z 부호만 바꿔 (x, y, −z)** 로 쓰면 좌우가 맞고, 사람이 +z(기본 카메라 쪽)를 보며, 영상과 같은 방향으로 보입니다
- 측면 영상은 코 방향이 (x +0.13, z −0.17) 정도라서 영상 오른쪽과 카메라 사이를 비스듬히 봅니다. 꽃게걸음은 몸이 옆으로 돌아 있습니다

## JS에서 읽기
```js
const index = await (await fetch("data/index.json")).json();
const clip = index.clips[0], N = clip.frames;
const a = new Int16Array(await (await fetch("data/" + clip.file)).arrayBuffer()); // 브라우저는 little-endian
function pose(stage, i) {                       // stage: index.stages 순서 번호, i: 0..N-1
  const o = (stage * N + i) * 99;
  if (a[o] === -32768) return null;             // 검출 안 된 프레임
  const p = new Float32Array(99);
  for (let j = 0; j < 99; j++) p[j] = a[o + j] / 1000;  // 미터, 저장된 축 그대로
  return p;
}
const time = i => clip.t0 + i / index.fps;
```

## 단계 계산 (보고서 실험 여정과 같음)
| 단계 | 입력 | 계산 |
|---|---|---|
| provided | 원래 추출, 원래 fps | `create_height_corrected_target` |
| A | 원래 추출, 원래 fps | `create_refined_target(·, 15)` |
| B | 〃 | `smooth_sequence(·, 5)` → A(15) |
| C | 〃 | B(5) → `fix_bone_length` → A(15) |
| D | 〃 | `fill_hidden_joints(·, 0.5)` → B(5) → C → A(15) |
| E | 원래 추출을 30fps로 줄임 | D(0.5) → B(3) → C → A(7) |
| F | 실험 F 추출 | `to_30fps` → D(0.5) → B(3) → C → A(7) (= `p1_2_post_processing.py`의 `_refined.npy`) |

- 함수는 모두 `scripts/p1_2_post_processing.py`의 최종 버전입니다 (A의 바닥 = 발 관절 27~32 최저점의 앞뒤 평균)
- 원래 fps에서 계산한 단계(provided~D)는 계산 뒤 30fps 격자 프레임만 남깁니다

## 다시 만들기
```
python viewer_tools/export_viewer_data.py
```
- 입력: `viewer_tools/original_keypoints/*.npz`(원래 추출, reset 없음·원래 fps), `data/raw_keypoints/*.npz`(실험 F 추출), `data/clips.csv`
- `data/clips.csv`: `id, cls, place, padding, extra, take, native_fps, frames`. `native_fps`는 영상 메타데이터 fps(소수 둘째 자리), `frames`는 원본 영상 프레임 수입니다
- 영상과 `data/processed/`는 필요 없습니다. `p1_2_post_processing.py`를 가져올 때 빈 `data/processed/` 폴더가 생깁니다 (gitignore 대상)
