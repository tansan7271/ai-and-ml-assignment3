// 데이터 계약: data/FORMAT.md (Int16 LE, [단계][프레임][33][3], mm, 미검출 = -32768)
// 저장된 축은 왼손 좌표계라 읽을 때 한 번만 (x, y, -z) 미터로 바꾼다. 이후 모든 모듈은 이 좌표를 쓴다
// (오른손 좌표, y 위, 바닥 0, 원점 = 엉덩이 가운데, 사람은 +z를 보고 +x가 사람의 왼쪽)
const MISSING = -32768;
const JOINTS = 33;
const SIGN = new Float32Array(JOINTS * 3).map((_, k) => (k % 3 === 2 ? -0.001 : 0.001));

export async function loadIndex() {
  const res = await fetch('data/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`영상 목록을 불러오지 못했습니다 (${res.status}).`);
  const index = await res.json();
  index.base = 'data/';
  return index;
}

class Clip {
  constructor(meta, buffer, nStages) {
    this.meta = meta;
    this.frames = meta.frames;
    this.nStages = nStages;
    this.raw = new Int16Array(buffer);
    const expected = nStages * meta.frames * JOINTS * 3;
    if (this.raw.length !== expected) {
      throw new Error(`영상 데이터의 크기가 예상과 다릅니다 (${this.raw.length} / ${expected}).`);
    }
  }

  // ext: 0 = 원래 추출(제공 방법 ~ +E), 1 = 실험 F 추출(+F)
  visRow(ext, frame) {
    if (!this.vis || frame < 0 || frame >= this.frames) return null;
    const o = (ext * this.frames + frame) * JOINTS;
    return this.vis.subarray(o, o + JOINTS);
  }

  offset(stage, frame) { return (stage * this.frames + frame) * JOINTS * 3; }

  valid(stage, frame) {
    if (frame < 0 || frame >= this.frames) return false;
    return this.raw[this.offset(stage, frame)] !== MISSING;
  }

  // out: Float32Array(99), 미터·three.js 좌표. 미검출이면 false
  read(stage, frame, out) {
    if (!this.valid(stage, frame)) return false;
    const o = this.offset(stage, frame);
    for (let k = 0; k < JOINTS * 3; k++) out[k] = this.raw[o + k] * SIGN[k];
    return true;
  }

  // 두 프레임이 모두 검출됐을 때만 보간
  sample(stage, t, fps, out) {
    const f = t * fps;
    const i = Math.min(Math.floor(f + 1e-6), this.frames - 1);
    const a = f - i;
    if (!this.valid(stage, i)) return -1;
    const o = this.offset(stage, i);
    if (a > 1e-3 && this.valid(stage, i + 1)) {
      const o2 = this.offset(stage, i + 1);
      for (let k = 0; k < JOINTS * 3; k++) {
        out[k] = (this.raw[o + k] * (1 - a) + this.raw[o2 + k] * a) * SIGN[k];
      }
    } else {
      for (let k = 0; k < JOINTS * 3; k++) out[k] = this.raw[o + k] * SIGN[k];
    }
    return i;
  }
}

const cache = new Map();
let pending = null;

export async function loadClip(index, meta) {
  if (cache.has(meta.id)) return cache.get(meta.id);
  if (pending) pending.abort();
  pending = new AbortController();
  const res = await fetch(index.base + meta.file, { signal: pending.signal });
  if (!res.ok) throw new Error(`영상 파일을 불러오지 못했습니다 (${res.status}).`);
  const clip = new Clip(meta, await res.arrayBuffer(), index.stages.length);
  // visibility (없어도 뷰어는 동작): Uint8 [2 추출][frames][33], 값 = visibility × 255
  if (meta.visFile) {
    try {
      const v = await fetch(index.base + meta.visFile, { signal: pending.signal });
      if (v.ok) {
        const arr = new Uint8Array(await v.arrayBuffer());
        if (arr.length === 2 * meta.frames * JOINTS) clip.vis = arr;
      }
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  pending = null;
  cache.set(meta.id, clip);
  if (cache.size > 6) cache.delete(cache.keys().next().value);
  return clip;
}
