// 계단 추정 (시각화용). 데이터에는 계단 위치와 내려간 높이가 없다
// 디딘 순간과 칸 번호는 영상에서 정한 기록(data/stairs.json)을 먼저 쓰고, 없으면 기준 단계(+F)의 발 움직임에서 정한다 (아래)
// - 디딘 발: 더 낮은 발 (2 cm 이력, 앞서 2.5 cm 이상 들렸던 발만 새로 디딘 것으로 본다)
// - 계단 칸 증가: 정상 1칸, 두 발 모으기는 앞서는 발만 1칸, 계단 스킵(평균 2칸)·꽃게걸음은 발이 놓인 위치에 가까운 칸
// - 진행 방향: 꽃게걸음은 엉덩이 좌우 방향, 나머지는 몸 앞쪽
// - 디딘 발이 몸에 대해 움직이는 만큼 계단을 움직여 발이 칸 위에서 미끄러지지 않게 하고,
//   칸이 바뀌는 순간(앞뒤 0.1초)에만 높이와 위치를 부드럽게 넘긴다
// 좌표: data.js와 같은 three.js 좌표 (y 위, 바닥 0, 원점 = 엉덩이 가운데)

const HYST = 0.02;
const SWING_MIN = 0.025;
const LIM = 0.45;
const RUN_MIN = 0.2;
const BLEND_SEC = 0.1;

function fillMissing(clip, stage) {
  const T = clip.frames, out = new Float32Array(T * 99), ok = new Uint8Array(T);
  const buf = new Float32Array(99);
  for (let i = 0; i < T; i++) if (clip.read(stage, i, buf)) { out.set(buf, i * 99); ok[i] = 1; }
  let prev = -1;
  for (let i = 0; i <= T; i++) {
    if (i < T && !ok[i]) continue;
    if (prev < 0 && i < T) { for (let k = 0; k < i; k++) out.copyWithin(k * 99, i * 99, i * 99 + 99); }
    else if (prev >= 0 && i - prev > 1) {
      for (let k = prev + 1; k < Math.min(i, T); k++) {
        const a = i < T ? (k - prev) / (i - prev) : 0;
        for (let j = 0; j < 99; j++) {
          out[k * 99 + j] = i < T ? out[prev * 99 + j] * (1 - a) + out[i * 99 + j] * a : out[prev * 99 + j];
        }
      }
    }
    if (i < T) prev = i;
  }
  return { pos: out, ok };
}

// 발바닥 높이와 발 가운데(xz)
function feetOf(pos, i, out) {
  const o = i * 99;
  const y = (j) => pos[o + j * 3 + 1];
  out.sL = Math.min(y(27), y(29), y(31));
  out.sR = Math.min(y(28), y(30), y(32));
  out.xL = (pos[o + 29 * 3] + pos[o + 31 * 3]) / 2; out.zL = (pos[o + 29 * 3 + 2] + pos[o + 31 * 3 + 2]) / 2;
  out.xR = (pos[o + 30 * 3] + pos[o + 32 * 3]) / 2; out.zR = (pos[o + 30 * 3 + 2] + pos[o + 32 * 3 + 2]) / 2;
  return out;
}

const median = (a) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep01 = (x) => x * x * (3 - 2 * x);

// stage: 기준 단계의 index.stages 위치, fps: index.json의 fps, track: stairs.json의 이 영상 기록 (없으면 null)
export function estimateStairs(clip, { cls, stage, fps, track = null }) {
  const T = clip.frames;
  const blend = Math.max(1, Math.round(BLEND_SEC * fps));
  const { pos, ok } = fillMissing(clip, stage);
  const validFrac = ok.reduce((s, v) => s + v, 0) / T;
  let gap = 0, longest = 0;
  for (let i = 0; i < T; i++) { gap = ok[i] ? 0 : gap + 1; longest = Math.max(longest, gap); }

  const sole = [new Float32Array(T), new Float32Array(T)];
  const fx = [new Float32Array(T), new Float32Array(T)];
  const fz = [new Float32Array(T), new Float32Array(T)];
  const f = {};
  let hx = 0, hz = 0;
  for (let i = 0; i < T; i++) {
    feetOf(pos, i, f);
    sole[0][i] = f.sL; sole[1][i] = f.sR;
    fx[0][i] = f.xL; fz[0][i] = f.zL; fx[1][i] = f.xR; fz[1][i] = f.zR;
    hx += pos[i * 99 + 23 * 3] - pos[i * 99 + 24 * 3];
    hz += pos[i * 99 + 23 * 3 + 2] - pos[i * 99 + 24 * 3 + 2];
  }
  const hn = Math.hypot(hx, hz) || 1;
  const lat = [hx / hn, hz / hn];          // 사람의 왼쪽
  const fwd = [-lat[1], lat[0]];          // cross(왼쪽, 위) = 앞

  // 디딘 발
  const st = new Uint8Array(T);
  const lift = [0, 0];
  let cur = sole[0][0] <= sole[1][0] ? 0 : 1;
  let switches = [];
  for (let i = 0; i < T; i++) {
    const o = 1 - cur;
    lift[o] = Math.max(lift[o], sole[o][i]);
    if (sole[o][i] < sole[cur][i] - HYST && lift[o] > SWING_MIN && i > 0) {
      switches.push({ i, from: cur, to: o });
      cur = o; lift[1 - cur] = 0;
    }
    st[i] = cur;
  }

  // 진행 방향
  let d = fwd;
  const along = (k, i, dir) => fx[k][i] * dir[0] + fz[k][i] * dir[1];
  if (cls === 'crab') {
    let travel = 0;
    for (let i = 1; i < T; i++) travel -= along(st[i], i, lat) - along(st[i], i - 1, lat);
    d = travel >= 0 ? lat : [-lat[0], -lat[1]];
  }
  // 영상에서 정한 디딤 기록이 있으면 그것을 쓴다 (data/stairs.json, viewer_tools/stairs_track.py)
  const useTrack = !!(track && track.events && track.events.length >= 3);
  let segs;
  if (useTrack) {
    const ev = track.events.filter((e) => e[0] < T);
    segs = [{ start: 0, foot: ev[0][1], n: ev[0][2] }];
    switches = [];
    for (const [i, foot, n] of ev.slice(1)) {
      const prev = segs[segs.length - 1];
      if (i <= prev.start) continue;
      switches.push({ i, from: prev.foot, to: foot, dn: n - prev.n });
      segs.push({ start: i, foot, n });
    }
    st.fill(segs[0].foot);
    for (const g of segs) st.fill(g.foot, g.start);
    if (cls === 'crab') {
      // 칸을 먼저 내려가는 발 쪽이 진행 방향
      const lead = switches.filter((w) => w.dn > 0);
      const left = lead.filter((w) => w.to === 0).length;
      d = left * 2 >= lead.length ? lat : [-lat[0], -lat[1]];
    }
  }
  for (const s of switches) s.sep = along(s.to, s.i, d) - along(s.from, s.i, d);

  // 계단 칸 증가
  let lead = -1;
  if (cls === 'stepto' || cls === 'crab') {
    const m = [0, 1].map((k) => median(switches.filter((s) => s.to === k).map((s) => s.sep)));
    lead = (m[0] >= m[1] || Number.isNaN(m[1])) ? 0 : 1;
  }
  if (!useTrack) for (const s of switches) s.dn = cls === 'skip' ? 2 : lead >= 0 ? (s.to === lead ? 1 : 0) : 1;
  const totalDn = switches.reduce((a, s) => a + s.dn, 0);
  const sepSum = switches.reduce((a, s) => a + s.sep, 0);
  const run = clamp(totalDn ? sepSum / totalDn : 0.25, RUN_MIN, 0.3);
  const riser = 0.6 * run;
  const lim = LIM * run;

  // 칸별 구간: 디딘 발, 칸 번호, 칸 안의 발 위치 e
  // e가 칸 밖으로 나가면 칸 안으로 당기고, 그 차이는 칸이 바뀌는 0.2초 동안 부드럽게 옮긴다
  if (!useTrack) {
    segs = [{ start: 0, foot: st[0], n: 0 }];
    for (const s of switches) {
      const prev = segs[segs.length - 1];
      // 꽃게걸음·계단 스킵은 발이 놓인 위치에 가장 가까운 칸으로
      if (cls === 'crab') s.dn = Math.max(0, Math.round((s.sep) / run));
      if (cls === 'skip') s.dn = clamp(Math.round(s.sep / run), 1, 3);
      segs.push({ start: s.i, foot: s.to, n: prev.n + s.dn });
    }
  }
  let clamped = 0;
  const slides = [];
  segs[0].e = 0;
  for (let k = 1; k < segs.length; k++) {
    const prev = segs[k - 1], g = segs[k], s = switches[k - 1];
    const raw = prev.e + s.sep - (g.n - prev.n) * run;
    g.e = clamp(raw, -lim, lim);
    if (g.e !== raw) clamped++;
    slides.push(Math.abs(g.e - raw));
  }

  // 프레임별 값: 계단 원점의 진행 방향 위치 O, 현재 칸 번호(연속) ncur
  const originOf = (g, i) => along(g.foot, i, d) - g.n * run - g.e;
  const O = new Float32Array(T), ncur = new Float32Array(T);
  for (let k = 0; k < segs.length; k++) {
    const g = segs[k], end = k + 1 < segs.length ? segs[k + 1].start : T;
    for (let i = g.start; i < end; i++) { O[i] = originOf(g, i); ncur[i] = g.n; }
  }
  for (let k = 1; k < segs.length; k++) {
    const a = segs[k - 1], b = segs[k], s = b.start;
    const before = s - a.start, after = (k + 1 < segs.length ? segs[k + 1].start : T) - s;
    const w = Math.max(1, Math.min(blend, Math.floor(before / 2), Math.floor(after / 2)));
    for (let i = s - w; i < s + w; i++) {
      if (i < 0 || i >= T) continue;
      const x = smoothstep01((i - (s - w) + 0.5) / (2 * w));
      O[i] = originOf(a, i) * (1 - x) + originOf(b, i) * x;
      ncur[i] = a.n + (b.n - a.n) * x;
    }
  }

  const footSwings = [0, 1].map((k) => switches.filter((s) => s.to === k).length);
  const slide = slides.length ? median(slides) : 0;
  const reasons = [];
  if (useTrack) {
    if (segs[segs.length - 1].n - segs[0].n < 2) reasons.push('칸 수 부족');
  } else {
    if (validFrac < 0.75) reasons.push('검출 프레임 부족');
    if (longest > fps) reasons.push('긴 미검출 구간');
    if (switches.length < 4 || Math.min(...footSwings) < 2) reasons.push('디딤 감지 부족');
    if (segs[segs.length - 1].n - segs[0].n < 2) reasons.push('칸 수 부족');
    if (slide > 0.4 * run) reasons.push('발 위치가 칸과 안 맞음');
  }

  return {
    ok: reasons.length === 0, reasons, run, riser, dir: d, O, ncur, st, segs, switches,
    method: useTrack ? track.method : '3D 발 디딤',
    nMin: segs[0].n, nMax: segs[segs.length - 1].n, frames: T,
    stats: { validFrac, longest, switches: switches.length, clamped, totalDn: segs[segs.length - 1].n - segs[0].n, slide, slideMax: Math.max(0, ...slides) },
  };
}

// 소수 프레임에서 값 (재생 중 보간). 칸 번호가 바뀌는 구간도 이미 부드럽게 넘어가므로 선형으로 충분하다
export function stairsAt(est, frameF) {
  const T = est.frames;
  const f = clamp(frameF, 0, T - 1);
  const i = Math.floor(f), a = f - i, j = Math.min(i + 1, T - 1);
  return {
    origin: est.O[i] * (1 - a) + est.O[j] * a,
    ncur: est.ncur[i] * (1 - a) + est.ncur[j] * a,
  };
}
