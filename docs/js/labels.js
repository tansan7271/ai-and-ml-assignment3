// 화면에 보이는 한국어 이름. 내부 id·세트 코드(A/B/C)는 화면에 쓰지 않는다
export const CLS = [
  ['normal', '정상'],
  ['stepto', '두 발 모으기'],
  ['crab', '꽃게걸음'],
  ['skip', '계단 스킵'],
];
export const PLACE = [
  ['front', '계단1 정면'],
  ['side', '계단1 측면'],
  ['stairs2', '계단2'],
];
export const CLOTH = [
  ['plain', '평상복'],
  ['padding', '패딩'],
];

const name = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];
const clsName = (k) => name(CLS, k);
const placeName = (k) => name(PLACE, k);
const clothName = (padding) => name(CLOTH, padding ? 'padding' : 'plain');

export function clipTitle(c) {
  return c.extra ? `두 손 난간 ${clsName(c.cls)} ${c.take}` : `${clsName(c.cls)} ${c.take}`;
}
export function clipSub(c) {
  return `${placeName(c.place)} · ${clothName(c.padding)}`;
}

// 단계 설명. 평균 구간은 export_viewer_data.py와 같다: +A~+D는 원래 fps에서 15·5프레임, +E·+F는 30fps에서 7·3프레임
export const STAGE_DESC = {
  provided: '제공 코드의 추출과 높이 보정을 그대로 실행한 결과입니다.',
  A: '발 관절 6개 중 가장 낮은 점을 바닥 기준으로 삼고, 그 높이를 앞뒤 프레임의 평균으로 잡았습니다.',
  B: '모든 관절 좌표를 앞뒤 프레임의 평균으로 부드럽게 만들었습니다.',
  C: '방향은 그대로 두고, 관절 사이 길이를 좌우 공통인 영상 전체 중앙값으로 고정했습니다.',
  D: '제공 코드가 버리던 visibility를 읽어, 0.5 미만인 관절을 앞뒤 프레임 사이 값으로 채웠습니다.',
  E: '60fps 영상을 한 프레임씩 건너뛰어 모든 영상을 30fps로 맞추고, 평균 구간을 시간 기준으로 정했습니다.',
  F: '영상마다 추적 상태를 초기화하고, 30fps 변환을 MediaPipe 입력 전으로 옮겼습니다.',
};
