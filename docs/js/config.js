// 화면 설정을 한곳에 모음. 고칠 때는 여기만 바꾼다

// 색. 화면 색은 main.js가 CSS 변수(--provided, --ours, --occl, --scene)로도 넘긴다
export const COLORS = {
  provided: '#8C8C8C',   // 왼쪽 제공 방법
  ours: '#006CB8',       // 오른쪽 추가 후처리
  stairs: 0xd9dde3,
  background: '#f3f4f6',
};

// 계단 추정과 사람 모델 크기를 정하는 단계 (index.json stages의 id)
export const REFERENCE_STAGE = 'F';

// 기본 카메라: 사람 앞(+z)에서 조금 비스듬히
export const CAMERA = {
  fov: 38,
  position: [1.8, 1.35, 2.85],
  target: [0, 0.68, 0],
};

// 잔상: 길이(초)와 진하기(가장 최근 프레임의 불투명도)
export const TRAIL = {
  on: true,
  lengths: [0.5, 1, 2],
  length: 1,
  strengths: [['약', 0.35], ['중', 0.6], ['강', 0.85]],
  strength: '약',
  maxLines: 20,          // 길이가 길면 프레임을 건너뛰어 이 수를 넘지 않게
  fadePower: 1.6,        // 클수록 오래된 잔상이 빨리 옅어짐
};

// 계단 모양
export const STAIRS = {
  on: true,
  width: 0.9,
  fadeFull: 1,           // 이 칸 수까지는 그대로
  fadeZero: 2.6,         // 이 칸 수에서 완전히 사라짐
};

// 가려진 관절 표시 (visibility가 기준보다 낮은 관절). 틀림 = 빨강
export const OCCLUSION = {
  on: true,
  color: '#E0362C',
  threshold: 0.5,        // index.json의 visThreshold가 있으면 그것을 쓴다
  jointScale: 1.35,
};

// 조명: 앞쪽 해, 뒤에서 약한 빛(사람 모델 뒷면이 납작해 보이지 않게), 하늘빛
export const LIGHTS = {
  hemi: 1.2,
  sun: 1.6,
  sunPosition: [1.5, 4, 2.5],
  back: 0.6,
  backPosition: [-1.5, 2.5, -3],
};

// 둘 다 보기: 뼈대를 사람 모델 위에 겹쳐 그릴 때의 굵기 비율
export const OVERLAY = { boneScale: 0.7, jointScale: 0.8 };

// 처음 보기 방식 (주소에 view가 있으면 그것을 따른다): 'skeleton' | 'model' | 'both'
export const VIEW = { mode: 'both' };
