import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadIndex, loadClip } from './data.js';
import { Pane } from './pane.js';
import { StairsView, estimateStairs } from './stairs.js';
import { CLS, PLACE, CLOTH, clipTitle, clipSub, STAGE_DESC } from './labels.js';
import { COLORS, REFERENCE_STAGE, CAMERA, TRAIL, STAIRS, OCCLUSION, VIEW } from './config.js';

// 모듈을 모두 읽었음을 index.html의 오류 표시에 알린다
window.viewerStarted = true;

// 화면 색은 config.js에서 정하고 CSS 변수로 넘긴다
const rootStyle = document.documentElement.style;
rootStyle.setProperty('--provided', COLORS.provided);
rootStyle.setProperty('--ours', COLORS.ours);
rootStyle.setProperty('--occl', OCCLUSION.color);
rootStyle.setProperty('--scene', COLORS.background);

const $ = (s) => document.querySelector(s);
const ICON = {
  play: '<svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>',
  pause: '<svg viewBox="0 0 20 20"><path d="M5 4h3.5v12H5zM11.5 4H15v12h-3.5z"/></svg>',
  prev: '<svg viewBox="0 0 20 20"><path d="M5 4h2v12H5zM16 4v12L8 10z"/></svg>',
  next: '<svg viewBox="0 0 20 20"><path d="M13 4h2v12h-2zM4 4v12l8-6z"/></svg>',
};
const VIEW_MODES = ['skeleton', 'model', 'both'];
const NARROW = '(max-width: 820px)';

const state = {
  index: null,
  clip: null,
  clipMeta: null,
  stage: 0,          // 오른쪽 단계 (index.stages 위치)
  t: 0,              // 격자 시작부터의 초
  playing: true,
  loop: true,
  speed: 1,
  trail: TRAIL.on,
  trailLength: TRAIL.length,
  trailStrength: TRAIL.strength,
  stairs: STAIRS.on,
  occl: OCCLUSION.on,
  loading: true,
  mode: VIEW.mode,
  filters: { cls: 'all', place: 'all', cloth: 'all' },
};
const LEFT_STAGE = 0;

// 카메라 하나를 두 화면이 같이 쓴다
const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.05, 50);
const HOME = { pos: new THREE.Vector3(...CAMERA.position), target: new THREE.Vector3(...CAMERA.target) };
camera.position.copy(HOME.pos);
const target = HOME.target.clone();

// 화면과 카메라 조작은 start()에서 만든다 (WebGL이 없으면 만들지 못함)
let panes = null;
let controls = [];

function createPanes() {
  const made = {
    left: new Pane({ el: $('#view-left'), color: COLORS.provided, camera, name: 'left' }),
    right: new Pane({ el: $('#view-right'), color: COLORS.ours, camera, name: 'right' }),
  };
  controls = Object.values(made).map((p) => {
    const c = new OrbitControls(camera, p.renderer.domElement);
    c.target = target;
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.minDistance = 1.2;
    c.maxDistance = 9;
    c.maxPolarAngle = Math.PI * 0.495;
    c.update();
    return c;
  });
  for (const p of Object.values(made)) p.stairs = new StairsView(p);
  return made;
}

const buffers = { left: new Float32Array(99), right: new Float32Array(99) };
const masks = { left: new Uint8Array(33), right: new Uint8Array(33) };

// 멈춰 있을 때는 무언가 바뀐 경우에만 다시 그린다
let dirty = true;
const invalidate = () => { dirty = true; };

const fps = () => state.index.fps;
const stageIndex = (id) => state.index.stages.findIndex((s) => s.id === id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 켜고 끄는 버튼의 상태 표시
function setOn(b, on) {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
}

// 이 화면의 지금 프레임에서 가려진 관절 (visibility 데이터가 없거나 표시를 끄면 null)
function occlusionOf(name, frame) {
  if (!state.occl || !state.clip || !state.clip.vis) return null;
  const id = state.index.stages[paneStage(name)].id;
  const row = state.clip.visRow(id === 'F' ? 1 : 0, frame);
  if (!row) return null;
  const thr = 255 * (state.index.visThreshold ?? OCCLUSION.threshold);
  const m = masks[name];
  for (let j = 0; j < 33; j++) m[j] = row[j] < thr ? 1 : 0;
  return m;
}

// 범례는 쉼표 앞뒤로만 줄을 바꾼다
function occlusionLegend(name) {
  const id = state.index.stages[paneStage(name)].id;
  const filled = ['D', 'E', 'F'].includes(id);
  return ['빨간 관절: visibility 0.5 미만,', filled ? '앞뒤 프레임 사이 값으로 채움' : '검출값 그대로'];
}

function paneStage(name) { return name === 'left' ? LEFT_STAGE : state.stage; }

function showError(msg) { const e = $('#error'); e.textContent = msg; e.hidden = !msg; }

// 뷰어를 시작할 수 없을 때: 두 화면 가운데에 이유를 적는다 (viewerFail은 index.html에 있음)
function fail(msg) {
  window.viewerFail(msg);
  showError(msg);
}

// 영상 목록
function buildChips(el, key, options) {
  const all = [['all', '전체'], ...options];
  el.innerHTML = '';
  for (const [k, label] of all) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.value = k;
    setOn(b, state.filters[key] === k);
    b.addEventListener('click', () => {
      state.filters[key] = k;
      el.querySelectorAll('button').forEach((x) => setOn(x, x === b));
      renderList();
    });
    el.appendChild(b);
  }
}

function matches(c) {
  const f = state.filters;
  if (f.cls !== 'all' && c.cls !== f.cls) return false;
  if (f.place !== 'all' && c.place !== f.place) return false;
  if (f.cloth !== 'all' && c.padding !== (f.cloth === 'padding')) return false;
  return true;
}

function sortedClips() {
  const order = (list, k) => list.findIndex(([x]) => x === k);
  return [...state.index.clips].sort((a, b) =>
    (a.extra - b.extra) || (order(CLS, a.cls) - order(CLS, b.cls)) || (order(PLACE, a.place) - order(PLACE, b.place))
    || (a.padding - b.padding) || (a.take - b.take));
}

function markCurrent(b, cur) {
  b.classList.toggle('on', cur);
  if (cur) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
}

function renderList() {
  const ul = $('#clip-list');
  ul.innerHTML = '';
  const list = sortedClips().filter(matches);
  $('#clip-count').textContent = `영상 ${list.length}개`;
  for (const c of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.clip = c.id;
    b.className = 'clip';
    markCurrent(b, !!state.clipMeta && state.clipMeta.id === c.id);
    b.innerHTML = `<span class="clip-title"></span><span class="clip-sub"></span>`;
    b.querySelector('.clip-title').textContent = clipTitle(c);
    if (c.extra) {
      const tag = document.createElement('em');
      tag.className = 'tag';
      tag.textContent = '추가';
      b.querySelector('.clip-title').appendChild(tag);
    }
    b.querySelector('.clip-sub').textContent = clipSub(c);
    b.addEventListener('click', () => {
      selectClip(c);
      if (window.matchMedia(NARROW).matches) setPickerOpen(false);
    });
    li.appendChild(b);
    ul.appendChild(li);
  }
}

function setLoading(on, name = '') {
  state.loading = on;
  document.querySelectorAll('[data-role="loading"]').forEach((e) => {
    e.hidden = !on;
    e.textContent = name ? `${name} 불러오는 중…` : '불러오는 중…';
  });
  if (on) document.querySelectorAll('[data-role="missing"]').forEach((e) => { e.hidden = true; });
  invalidate();
}

function applyTrail() {
  const strength = TRAIL.strengths.find(([k]) => k === state.trailStrength)[1];
  for (const p of Object.values(panes)) p.trail.setStyle(state.trailLength, strength, fps());
  invalidate();
}

// 목록에서 지금 영상을 보이게 (필터에 걸려 있으면 필터를 푼다)
function revealInList(meta) {
  if (!matches(meta)) {
    state.filters = { cls: 'all', place: 'all', cloth: 'all' };
    document.querySelectorAll('.chips button').forEach((b) => setOn(b, b.dataset.value === 'all'));
    renderList();
  }
  let on = null;
  document.querySelectorAll('#clip-list .clip').forEach((b) => {
    markCurrent(b, b.dataset.clip === meta.id);
    if (b.dataset.clip === meta.id) on = b;
  });
  if (on) on.scrollIntoView({ block: 'nearest' });
}

function updateStairsNote() {
  const est = state.clip && state.clip.stairs;
  const hide = !state.stairs || !est || est.ok;
  document.querySelectorAll('[data-role="stairs-note"]').forEach((e) => { e.hidden = hide; });
}

// 주소의 t(화면에 보이는 영상 시각)를 격자 시각으로. 가장 가까운 프레임에 맞추고 영상 범위로 자른다
function gridTime(meta, videoT) {
  const f = Math.round((videoT - (meta.t0 || 0)) * fps());
  return clamp(f, 0, meta.frames - 1) / fps();
}

// 프레임 f의 영상 시각 (화면과 주소에 쓰는 초)
function videoTime(f) { return (state.clipMeta.t0 || 0) + f / fps(); }

let loadSeq = 0;
async function selectClip(meta, videoT = null) {
  const seq = ++loadSeq;
  state.clipMeta = meta;
  $('#current-clip').textContent = `${clipTitle(meta)} · ${clipSub(meta)}${meta.extra ? ' · 추가' : ''}`;
  revealInList(meta);
  // 불러오는 동안에는 이전 영상을 지우고 '불러오는 중'만 보인다 ('검출되지 않은 프레임'은 데이터가 온 뒤에만)
  state.clip = null;
  for (const p of Object.values(panes)) p.stairs.setEstimate(null);
  updateStairsNote();
  setLoading(true, clipTitle(meta));
  showError('');
  try {
    const clip = await loadClip(state.index, meta);
    if (seq !== loadSeq) return;
    state.clip = clip;
    // 계단은 기준 단계에서 영상마다 한 번 계산해 두 화면이 같이 쓴다
    if (!clip.stairs) {
      clip.stairs = estimateStairs(clip, {
        cls: meta.cls, stage: stageIndex(REFERENCE_STAGE), fps: fps(),
        track: state.stairsTrack ? state.stairsTrack[meta.id] : null,
      });
    }
    for (const p of Object.values(panes)) p.stairs.setEstimate(clip.stairs);
    updateStairsNote();
    fitModel();
    state.t = videoT === null ? 0 : gridTime(meta, videoT);
    $('#scrub').max = String(clip.frames - 1);
    writeHash();
  } catch (e) {
    if (e.name === 'AbortError') return;
    if (seq === loadSeq) { state.clip = null; showError(e.message); }
  } finally {
    if (seq === loadSeq) setLoading(false);
  }
}

// 단계
function buildStages() {
  const box = $('#stage-buttons');
  box.innerHTML = '';
  state.index.stages.forEach((s, i) => {
    if (i === LEFT_STAGE) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `+${s.id}`;
    b.dataset.stage = s.id;
    b.title = s.label;
    b.addEventListener('click', () => setStage(i));
    box.appendChild(b);
  });
  $('#desc-left').textContent = STAGE_DESC.provided;
}

function setStage(i) {
  state.stage = i;
  const s = state.index.stages[i];
  $('#stage-label').textContent = `· ${s.label}`;
  $('#desc-right').textContent = STAGE_DESC[s.id] || '';
  document.querySelectorAll('#stage-buttons button').forEach((b) => setOn(b, b.dataset.stage === s.id));
  invalidate();
  writeHash();
}

// 재생
function frameOf(t) { return Math.min(Math.floor(t * fps() + 1e-6), state.clip ? state.clip.frames - 1 : 0); }

function setPlaying(p) {
  // 반복을 끈 채 끝에서 멈췄으면 처음부터 다시 재생한다
  if (p && !state.loop && state.clip && frameOf(state.t) >= state.clip.frames - 1) state.t = 0;
  state.playing = p;
  const b = $('#btn-play');
  b.innerHTML = p ? ICON.pause : ICON.play;
  b.setAttribute('aria-label', p ? '일시정지' : '재생');
  invalidate();
  if (!p) writeHash();
}

function step(d) {
  if (!state.clip) return;
  setPlaying(false);
  const n = state.clip.frames;
  let f = frameOf(state.t) + d;
  if (state.loop) f = (f + n) % n; else f = clamp(f, 0, n - 1);
  state.t = f / fps();
  invalidate();
  writeHash();
}

function advance(dt) {
  if (!state.clip || !state.playing) return;
  const end = state.clip.frames / fps();
  state.t += dt * state.speed;
  if (state.t >= end) {
    if (state.loop) state.t %= end;
    else { state.t = (state.clip.frames - 1) / fps(); setPlaying(false); }
  }
}

function updatePanes() {
  const clip = state.clip;
  for (const [name, pane] of Object.entries(panes)) {
    const stage = paneStage(name);
    let lm = null, frame = -1;
    if (clip) {
      const t = state.playing ? state.t : frameOf(state.t) / fps();
      const i = clip.sample(stage, t, fps(), buffers[name]);
      frame = i >= 0 ? i : frameOf(state.t);
      if (i >= 0) lm = buffers[name];
    }
    pane.stairs.enabled = state.stairs;
    pane.stairs.update(clip ? (state.playing ? state.t * fps() : frameOf(state.t)) : 0);
    pane.update(lm, frame, state.t);
    pane.trail.setVisible(state.trail && !!lm);
    if (state.trail && lm) pane.trail.update(clip, stage, state.playing ? state.t * fps() : frame);
    const occ = lm ? occlusionOf(name, frame) : null;
    pane.skeleton.setOcclusion(occ);
    readout(pane, lm, frame, occ, name);
  }
  if (clip) {
    const f = frameOf(state.t);
    const scrub = $('#scrub');
    if (document.activeElement !== scrub || state.playing) scrub.value = String(f);
    $('#time-readout').textContent = `${videoTime(f).toFixed(2)}초 · ${f + 1} / ${clip.frames} 프레임`;
  }
}

function readout(pane, lm, frame, occ, name) {
  const el = pane.el;
  el.dataset.frame = String(frame);
  el.querySelector('[data-role="missing"]').hidden = state.loading || !state.clip || !!lm;
  const r = el.querySelector('[data-role="readout"]');
  if (!state.clip) { r.textContent = ''; return; }
  const pelvis = lm ? ((lm[23 * 3 + 1] + lm[24 * 3 + 1]) / 2) * 100 : null;
  const nOcc = occ ? occ.reduce((a, b) => a + b, 0) : null;
  r.textContent = `프레임 ${frame + 1}` + (pelvis === null ? '' : ` · 골반 높이 ${pelvis.toFixed(1)} cm`)
    + (nOcc === null ? '' : ` · 가려진 관절 ${nOcc} / 33`);
  const lg = el.querySelector('[data-role="occl-legend"]');
  lg.hidden = !nOcc;
  if (nOcc) {
    const [a, b] = occlusionLegend(name);
    if (lg.lastChild.dataset.text !== a + b) {
      lg.lastChild.dataset.text = a + b;
      lg.lastChild.replaceChildren(...[a, ' ', b].map((t) => {
        if (t === ' ') return t;
        const s = document.createElement('span');
        s.className = 'nw';
        s.textContent = t;
        return s;
      }));
    }
  }
}

// 보기 방식 (뼈대 / 사람 모델 / 둘 다)
const model = { ready: false, failed: false, mannequins: {} };

// 좁은 화면에서 영상 목록 접기
function setPickerOpen(open) {
  $('#picker').classList.toggle('open', open);
  $('#picker-toggle').setAttribute('aria-expanded', String(open));
}

// 사람 모델을 불러오는 동안에도 고른 방식의 뼈대 모양을 먼저 보인다 (모델이 오면 setMode가 다시 적용)
function setMode(mode, pending = false) {
  if (mode !== 'skeleton' && !model.ready && !pending) return;
  state.mode = mode;
  document.querySelectorAll('#view-mode button').forEach((b) => setOn(b, b.dataset.mode === mode));
  for (const [name, pane] of Object.entries(panes)) {
    const look = mode === 'model' && !model.ready ? 'skeleton' : mode;
    pane.skeleton.setMode(look);
    pane.overlaySkeleton = look === 'both';
    if (model.mannequins[name]) model.mannequins[name].setVisible(mode !== 'skeleton');
  }
  invalidate();
}

// 사람 모델 크기는 영상마다 한 번, 기준 단계의 다리 길이로 정해 두 화면과 모든 단계에 같이 쓴다
function fitModel() {
  if (!model.ready || !state.clip) return;
  const stage = stageIndex(REFERENCE_STAGE);
  const frames = [];
  for (let i = 0; i < state.clip.frames; i++) {
    const lm = new Float32Array(99);
    frames.push(state.clip.read(stage, i, lm) ? lm : null);
  }
  const all = Object.values(model.mannequins);
  const s = all[0].scaleFor(frames);
  if (s) for (const m of all) m.setScale(s);
  invalidate();
}

async function initModel() {
  const note = $('#model-note');
  note.textContent = '사람 모델 불러오는 중';
  try {
    // 따로 불러와서, 실패해도 뼈대 보기는 그대로 쓸 수 있다
    const { Mannequin } = await import('./mannequin.js');
    for (const [name, pane] of Object.entries(panes)) {
      const m = await Mannequin.load();
      m.setColor(pane.color);
      m.setVisible(false);
      pane.figureGroup.add(m.object3d);
      pane.onFrame((lm) => { if (lm && state.mode !== 'skeleton') m.setPose(lm); });
      model.mannequins[name] = m;
    }
    model.ready = true;
    fitModel();
    note.hidden = true;
    document.querySelectorAll('#view-mode button').forEach((b) => { b.disabled = false; });
    setMode(state.mode);
  } catch (e) {
    console.error('사람 모델을 불러오지 못했습니다:', e);
    model.failed = true;
    note.textContent = '사람 모델을 불러오지 못했습니다.';
    setMode('skeleton');
  }
}

// 주소 (#clip=…&stage=…&t=…&view=…). t는 화면에 보이는 영상 시각(초)
let hashTimer = 0;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    if (!state.clipMeta || !state.index) return;
    const p = new URLSearchParams();
    p.set('clip', state.clipMeta.id);
    p.set('stage', state.index.stages[state.stage].id);
    if (!state.playing && state.clip) p.set('t', videoTime(frameOf(state.t)).toFixed(3));
    if (state.mode !== VIEW.mode) p.set('view', state.mode);
    history.replaceState(null, '', '#' + p.toString());
  }, 150);
}

// 목록에 있는 값만 받는다. t는 유한한 숫자일 때만
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const out = {};
  const clip = state.index.clips.find((c) => c.id === p.get('clip'));
  if (clip) out.clip = clip;
  const si = stageIndex(p.get('stage'));
  if (si > LEFT_STAGE) out.stage = si;
  const raw = (p.get('t') || '').trim();
  if (raw && Number.isFinite(Number(raw))) out.t = Number(raw);
  if (VIEW_MODES.includes(p.get('view'))) out.view = p.get('view');
  return out;
}

// 주소창에서 바꾼 값을 반영한다
function applyHash() {
  const h = readHash();
  if (h.stage) setStage(h.stage);
  if (h.view && h.view !== state.mode && !model.failed) { setMode(h.view, true); writeHash(); }
  if (h.clip && h.clip !== state.clipMeta) { setPlaying(h.t === undefined); selectClip(h.clip, h.t ?? null); }
  else if (h.t !== undefined && state.clip) { setPlaying(false); state.t = gridTime(state.clipMeta, h.t); invalidate(); }
}

// 조작
function bindUI() {
  $('#btn-play').addEventListener('click', () => setPlaying(!state.playing));
  $('#btn-prev').innerHTML = ICON.prev;
  $('#btn-next').innerHTML = ICON.next;
  $('#btn-prev').addEventListener('click', () => step(-1));
  $('#btn-next').addEventListener('click', () => step(1));

  const scrub = $('#scrub');
  scrub.addEventListener('input', () => {
    if (!state.clip) return;
    setPlaying(false);
    state.t = +scrub.value / fps();
    invalidate();
  });
  scrub.addEventListener('change', writeHash);

  document.querySelectorAll('#speed button').forEach((b) => {
    setOn(b, +b.dataset.speed === state.speed);
    b.addEventListener('click', () => {
      state.speed = +b.dataset.speed;
      document.querySelectorAll('#speed button').forEach((x) => setOn(x, x === b));
    });
  });
  const toggle = (id, key, after) => {
    const b = $(id);
    setOn(b, state[key]);
    b.addEventListener('click', () => {
      state[key] = !state[key];
      setOn(b, state[key]);
      if (after) after();
      invalidate();
    });
  };
  toggle('#btn-loop', 'loop');
  toggle('#btn-trail', 'trail');
  toggle('#btn-occl', 'occl');
  toggle('#btn-stairs', 'stairs', updateStairsNote);

  const seg = (sel, items, key, label) => {
    const box = $(sel);
    for (const [value, text] of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      setOn(b, value === state[key]);
      b.title = label;
      b.addEventListener('click', () => {
        state[key] = value;
        box.querySelectorAll('button').forEach((x) => setOn(x, x === b));
        applyTrail();
      });
      box.appendChild(b);
    }
  };
  seg('#trail-length', TRAIL.lengths.map((v) => [v, `${v}초`]), 'trailLength', '잔상 길이');
  seg('#trail-strength', TRAIL.strengths.map(([k]) => [k, k]), 'trailStrength', '잔상 진하기');

  // 잔상 길이·진하기는 작은 창에 모아 둔다. 바깥을 누르거나 Esc로 닫는다
  const pop = $('#trail-pop'), more = $('#btn-trail-opts');
  const setPop = (open) => { pop.hidden = !open; more.setAttribute('aria-expanded', String(open)); };
  more.addEventListener('click', (e) => { e.stopPropagation(); setPop(pop.hidden); });
  document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target)) setPop(false); });

  document.querySelectorAll('#view-mode button').forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.mode); writeHash(); }));
  $('#picker-toggle').addEventListener('click', () => setPickerOpen(!$('#picker').classList.contains('open')));
  // 넓은 화면에서는 목록 머리가 제목일 뿐이라 Tab으로 들르지 않는다
  const narrow = window.matchMedia(NARROW);
  const syncPickerHead = () => { $('#picker-toggle').tabIndex = narrow.matches ? 0 : -1; };
  narrow.addEventListener('change', syncPickerHead);
  syncPickerHead();
  $('#btn-home').addEventListener('click', resetCamera);

  // 초점이 마우스·터치로 온 요소 (Tab 등으로 초점이 옮겨 가면 지운다). :focus-visible은 키를 누르는 순간 켜져서 쓰지 않는다
  let pointerFocus = null;
  document.addEventListener('pointerdown', (e) => {
    pointerFocus = e.target instanceof Element ? e.target.closest('button, input, a') : null;
  }, true);
  document.addEventListener('focusin', (e) => { if (e.target !== pointerFocus) pointerFocus = null; });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) { setPop(false); more.focus(); return; }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target instanceof Element ? e.target : null;
    // 키보드로 옮긴 초점일 때만 그 요소의 기본 조작을 따른다 (마우스로 누른 뒤에는 스페이스 = 재생/일시정지)
    const kb = !!el && el !== pointerFocus;
    if (kb && el.closest('input, textarea, select')) return;
    if (kb && (e.code === 'Space' || e.key === 'Enter') && el.closest('button, a')) return;
    if (!kb && e.key === 'Enter' && el && el.closest('button, input')) { e.preventDefault(); return; }
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!state.playing); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); step(1); }
  });

  window.addEventListener('hashchange', applyHash);
}

function resetCamera() {
  camera.position.copy(HOME.pos);
  target.copy(HOME.target);
  invalidate();
}

// 시작
let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  const playing = state.playing && !!state.clip;
  advance(dt);
  let moved = false;
  for (const c of controls) if (c.update()) moved = true;
  if (playing || dirty) updatePanes();
  if (playing || dirty || moved) {
    dirty = false;
    panes.left.render();
    panes.right.render();
  }
  requestAnimationFrame(loop);
}

async function start() {
  try {
    panes = createPanes();
  } catch (e) {
    console.error(e);
    fail('이 브라우저에서는 WebGL을 쓸 수 없어 3D 화면을 그리지 못했습니다.');
    return;
  }
  setPlaying(true);
  try {
    state.index = await loadIndex();
  } catch (e) {
    fail(e.message);
    return;
  }
  // 영상에서 정한 디딤 기록 (없거나 읽지 못하면 3D 발 움직임으로 계단을 정한다)
  try {
    const r = await fetch('data/stairs.json', { cache: 'no-cache' });
    state.stairsTrack = r.ok ? await r.json() : null;
  } catch (e) {
    console.error('계단 기록을 읽지 못했습니다:', e);
    state.stairsTrack = null;
  }
  bindUI();
  const h = readHash();
  setMode(h.view ?? VIEW.mode, true);
  applyTrail();
  buildChips($('#f-cls'), 'cls', CLS);
  buildChips($('#f-place'), 'place', PLACE);
  buildChips($('#f-cloth'), 'cloth', CLOTH);
  buildStages();
  setStage(h.stage ?? state.index.stages.length - 1);
  renderList();
  if (window.matchMedia(NARROW).matches) setPickerOpen(false);
  if (h.t !== undefined) setPlaying(false);
  const first = h.clip || sortedClips()[0];
  requestAnimationFrame(loop);
  await selectClip(first, h.t ?? null);
  initModel();
}

// 시험용
window.viewer = {
  state, camera, setStage, selectClip, setPlaying, setMode, step, resetCamera,
  get panes() { return panes; },
  get controls() { return controls; },
};

start();
