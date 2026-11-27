# 사람 모델 출처와 라이선스

`mannequin.glb`는 Quaternius의 Universal Animation Library에 들어 있는 마네킹 모델(`Mannequin`)을 고쳐 만든 파일입니다.

- 만든 사람: Quaternius
- 묶음: Universal Animation Library (Standard, v3.0)
- 출처: https://quaternius.itch.io/universal-animation-library , https://quaternius.com/packs/universalanimationlibrary.html
- 원본 파일: `Universal Animation Library[Standard].zip` 안의 `Unreal-Godot/UAL1_Standard.glb`
- 라이선스: CC0 1.0 Universal (퍼블릭 도메인 기증). 묶음 안 `License.txt`의 문구는 다음과 같습니다.
  > CC0 1.0 Universal (CC0 1.0) Public Domain Dedication
  > https://creativecommons.org/publicdomain/zero/1.0/

출처를 밝힐 의무는 없지만 밝혀 둡니다.

## 고친 내용
- 애니메이션을 지우고 마네킹 표면과 뼈대만 남겼습니다.
- T자세에서 팔을 몸 옆으로 내린 자세를 쉬는 자세로 굳혔습니다.
- 뼈 이름을 뷰어 규칙(`hips`, `upper_arm_L` 등 21개)으로 바꿨습니다. 손가락·끝 뼈와 `spine_02`의 가중치는 이웃 뼈로 합쳤습니다.
- 발바닥이 y = 0에 오도록 모델을 옮겼습니다.
- 같은 자리에 겹친 꼭짓점을 합쳐 조각 경계의 각진 음영을 부드럽게 했습니다.
- 재질을 몸(`main`)과 관절 조각(`joint`) 두 개로 정리하고 UV를 지웠습니다.
- 쉬는 자세에서 MediaPipe 관절 33개가 놓일 자리를 `rig` 노드 extras(`rest_landmarks`)에 넣었습니다.

만든 방법은 `viewer_tools/rig/README.md`에 있습니다.
