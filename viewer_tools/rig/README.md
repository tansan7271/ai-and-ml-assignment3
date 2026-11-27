# 사람 모델 만들기

뷰어의 모델 보기에 쓰는 `docs/assets/mannequin.glb`를 만드는 방법입니다. 원본은 Quaternius의 마네킹이고, `bake_open_mannequin.py`가 뷰어에 맞게 고쳐 내보냅니다.

## 원본과 라이선스
- 묶음: Quaternius, Universal Animation Library (Standard). 원본 파일은 https://quaternius.itch.io/universal-animation-library 에서 받을 수 있습니다. 가격을 0으로 두고 내려받으면 됩니다.
- 사용하는 파일: 압축 파일 안의 `Unreal-Godot/UAL1_Standard.glb` (v3.0에서 확인)
- 라이선스: CC0 1.0 (퍼블릭 도메인 기증). 출처와 고친 내용은 `docs/assets/LICENSE-mannequin.md`에 있습니다.

## 실행
Blender가 필요합니다 (5.2에서 확인). 저장소 맨 위 폴더에서 실행합니다.

```
<Blender 실행 파일> -b --factory-startup -P viewer_tools/rig/bake_open_mannequin.py -- <UAL1_Standard.glb 경로> docs/assets/mannequin.glb
```

몇 초면 끝납니다. 같은 원본으로 다시 실행하면 같은 파일이 생성됩니다.

## 스크립트가 하는 일
1. 애니메이션과 보조 물체를 지우고 `Mannequin` 표면과 뼈대만 남깁니다.
2. 위팔과 아래팔을 내려 T자세를 팔을 몸 옆에 둔 자세로 바꾸고, 이 자세를 쉬는 자세로 굳힙니다.
3. 손가락·발끝·root 뼈의 가중치를 부모 뼈로 합칩니다. 가운데 척추 뼈(`spine_02`)는 위아래 뼈에 반씩 나눕니다. 꼭짓점마다 뼈는 최대 4개입니다.
4. 발바닥이 y = 0에 오게 옮깁니다.
5. 같은 자리에 겹친 꼭짓점을 합쳐 조각 경계의 각진 음영을 없앱니다.
6. 쉬는 자세에서 MediaPipe 관절 33개가 놓일 자리를 `rig` 노드 extras(`rest_landmarks`)에 넣습니다. 손·발 관절은 아래 표의 뼈 위치를 쓰고, 뒤꿈치·발끝은 발바닥 꼭짓점의 가장 뒤·앞으로 정합니다.
7. 재질을 몸(`main`)과 관절 조각(`joint`) 두 개로 정리하고 UV 없이 내보냅니다. Draco 압축은 쓰지 않습니다.

결과는 약 0.4 MB이고 꼭짓점 약 7천 개, 뼈 21개입니다. 단위는 미터, y가 위, 사람은 +z를 보고 +x가 사람의 왼쪽입니다.

## 뼈와 관절 대응
`docs/js/mannequin.js`는 뼈마다 쉬는 자세의 방향을 지금 프레임의 관절 방향으로 돌립니다.

| 뷰어 뼈 | 원본 뼈 | 방향을 정하는 관절 |
|---|---|---|
| hips | pelvis | 엉덩이 선 24→23, 엉덩이 가운데 → 어깨 가운데 |
| spine | spine_01 | hips와 chest 회전의 가운데 |
| chest | spine_03 | 어깨 선 12→11, 엉덩이 가운데 → 어깨 가운데 |
| neck, head | neck_01, Head | 좌우 돌림은 두 귀 7·8, 앞뒤 기울기는 chest |
| shoulder_L/R | clavicle_l/r | chest를 따름 |
| upper_arm_L/R | upperarm_l/r | 11→13 / 12→14 |
| forearm_L/R | lowerarm_l/r | 13→15 / 14→16 |
| hand_L/R | hand_l/r | 손목 → 새끼·검지 뿌리 가운데, 비틀림은 새끼 → 검지 |
| thigh_L/R | thigh_l/r | 23→25 / 24→26 |
| shin_L/R | calf_l/r | 25→27 / 26→28 |
| foot_L/R, toe_L/R | foot_l/r, ball_l/r | 발목 → 발끝 27→31 / 28→32 |

몸 크기는 영상마다 한 번 정합니다. 데이터의 다리 길이(엉덩이→무릎→발목) 중앙값을 모델의 다리 길이로 나눈 배율로 몸 전체를 키웁니다.

## 알려진 문제
- 뼈 길이는 모델 그대로라 데이터의 팔·다리 길이와 다르면 손·발이 관절 점에서 몇 cm 어긋납니다.
- MediaPipe 월드 좌표의 코·귀는 실제 머리보다 앞에 찍힙니다. 그래서 머리의 끄덕임은 데이터를 따르지 않습니다.
- 쇄골은 따로 움직이지 않습니다. 팔을 크게 들면 어깨 조각이 몸통과 겹쳐 보입니다.
- 손가락은 쉬는 자세 그대로이고, 난간을 잡는 모양은 나타나지 않습니다.
