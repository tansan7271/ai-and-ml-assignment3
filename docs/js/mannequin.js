// 사람 모델(Quaternius 마네킹, CC0)을 MediaPipe 관절 33개 위치로 움직인다
// glb는 viewer_tools/rig/bake_open_mannequin.py로 굽는다: 뼈 21개(아래 BONES), 팔을 내린 쉬는 자세,
// rig 노드 extras에 쉬는 자세 관절(rest_landmarks), 재질은 몸(main)과 관절 조각(joint) 두 개
// 입력 좌표: three.js 공간, 미터, y 위, 사람은 +z를 보고 +x가 사람의 왼쪽 (data.js에서 바꾼 좌표)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BONES = ['hips', 'spine', 'chest', 'neck', 'head',
  'shoulder_L', 'upper_arm_L', 'forearm_L', 'hand_L', 'shoulder_R', 'upper_arm_R', 'forearm_R', 'hand_R',
  'thigh_L', 'shin_L', 'foot_L', 'toe_L', 'thigh_R', 'shin_R', 'foot_R', 'toe_R'];

const v3 = () => new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

// 주축 a와 보조축 b로 만든 직교 기저 (a가 y, b가 x 쪽)
function basis(a, b, out) {
  const y = a.clone().normalize();
  const x = b.clone().addScaledVector(y, -b.dot(y));
  if (x.lengthSq() < 1e-10) return null;
  x.normalize();
  const z = v3().crossVectors(x, y);
  return out.makeBasis(x, y, z);
}

// 쉬는 자세의 (a0, b0)을 지금의 (a1, b1)로 보내는 회전
function rotBetween(a0, b0, a1, b1) {
  const m0 = basis(a0, b0, new THREE.Matrix4());
  const m1 = basis(a1, b1, new THREE.Matrix4());
  if (!m0 || !m1) return null;
  return new THREE.Quaternion().setFromRotationMatrix(m1.multiply(m0.transpose()));
}

function okSeg(v) { return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) && v.lengthSq() > 1e-8; }

export class Mannequin {
  static async load(url = 'assets/mannequin.glb') {
    return new Mannequin(await new GLTFLoader().loadAsync(url));
  }

  constructor(gltf) {
    this.object3d = new THREE.Group();
    this.object3d.name = 'mannequin';
    this.gltfScene = gltf.scene;
    this.object3d.add(this.gltfScene);
    this.material = clayMaterial();
    this.jointMaterial = clayMaterial();
    this.bones = {};
    let rigNode = null;
    this.gltfScene.traverse((o) => {
      if (o.isSkinnedMesh) {
        o.material = o.material.name === 'joint' ? this.jointMaterial : this.material;
        o.frustumCulled = false;
        o.castShadow = true;
        o.receiveShadow = true;
      }
      if (o.isBone && BONES.includes(o.name)) this.bones[o.name] = o;
      if (o.userData && o.userData.rest_landmarks) rigNode = o;
    });
    const rest = JSON.parse(rigNode.userData.rest_landmarks);
    this.rest = [];
    for (let i = 0; i < 33; i++) this.rest.push(new THREE.Vector3(rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]));

    // 쉬는 자세의 뼈 방향(모델 공간 회전)과 골반 기준점
    this.object3d.updateMatrixWorld(true);
    this.restQ = {};
    for (const n of BONES) this.restQ[n] = this.bones[n].getWorldQuaternion(new THREE.Quaternion());
    const hips = this.bones.hips;
    this.rootParentQ = hips.parent.getWorldQuaternion(new THREE.Quaternion());
    const hipsPos = hips.getWorldPosition(v3());
    this.hipOffset = this.mid(this.rest, 23, 24).sub(hipsPos);   // 골반 뼈 → 두 엉덩이 가운데 (쉬는 자세)
    this.restLeg = this.legLength(this.rest);
    this.lastR = {};
    for (const n of BONES) this.lastR[n] = new THREE.Quaternion();
    this.scale = null; // setScale 전에는 자세를 바꾸지 않는다
  }

  setVisible(v) { this.object3d.visible = !!v; }

  // 패널 색을 조금 밝혀 칠하고 (진한 색 그대로면 음영이 묻힌다), 관절 조각은 조금 어둡게 해 마디가 보이게 한다
  setColor(hex) {
    this.material.color.set(hex).lerp(WHITE, LIGHTEN);
    this.jointMaterial.color.copy(this.material.color).multiplyScalar(JOINT_SHADE);
  }

  setScale(s) { this.scale = s; this.gltfScene.scale.setScalar(s); }

  // 영상 전체 프레임의 다리 길이 중앙값으로 정한 몸 크기 배율 (잴 수 없으면 null)
  scaleFor(frames) {
    const ls = [];
    for (const lm of frames) {
      if (!lm) continue;
      const l = this.legLength(this.points(lm));
      if (Number.isFinite(l) && l > 0.3) ls.push(l);
    }
    return ls.length ? upperMedian(ls) / this.restLeg : null;
  }

  mid(P, i, j) { return P[i].clone().add(P[j]).multiplyScalar(0.5); }

  legLength(P) {
    const s = (a, b) => P[a].distanceTo(P[b]);
    return 0.5 * (s(23, 25) + s(25, 27) + s(24, 26) + s(26, 28));
  }

  points(lm) {
    const P = new Array(33);
    for (let i = 0; i < 33; i++) P[i] = new THREE.Vector3(lm[3 * i], lm[3 * i + 1], lm[3 * i + 2]);
    return P;
  }

  setPose(lm) {
    if (!lm || lm.length < 99) return;
    const P = this.points(lm);
    const valid = P.map((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
    if (!valid[23] || !valid[24] || !valid[11] || !valid[12] || !this.scale) return;
    const R0 = this.rest;
    const R = {};
    const keep = (n, q) => { if (q) this.lastR[n].copy(q); R[n] = this.lastR[n].clone(); };
    const seg = (i, j) => (valid[i] && valid[j] ? P[j].clone().sub(P[i]) : v3().set(NaN, NaN, NaN));
    const rseg = (i, j) => R0[j].clone().sub(R0[i]);

    // 몸통: 골반은 엉덩이 선 + 척추 방향, 가슴은 어깨 선 + 척추 방향
    const hipMid = this.mid(P, 23, 24), shMid = this.mid(P, 11, 12);
    const up = shMid.clone().sub(hipMid), up0 = this.mid(R0, 11, 12).sub(this.mid(R0, 23, 24));
    const frame = (x, y, x0, y0) => (okSeg(x) && okSeg(y) ? rotBetween(y0, x0, y, x) : null);
    keep('hips', frame(seg(24, 23), up, rseg(24, 23), up0));
    keep('chest', frame(seg(12, 11), up, rseg(12, 11), up0));
    R.spine = R.hips.clone().slerp(R.chest, 0.5);
    keep('spine', R.spine);
    // 머리: 좌우·돌림은 두 귀를 잇는 선, 위아래 기울기는 가슴을 따른다
    // (MediaPipe 월드 좌표의 코·귀는 실제 머리보다 앞에 찍혀 끄덕임을 믿기 어렵다)
    if (valid[7] && valid[8]) {
      const up1 = up0.clone().normalize().applyQuaternion(R.chest);
      keep('head', rotBetween(up0, rseg(8, 7), up1, seg(8, 7)));
    } else keep('head', null);
    keep('neck', R.chest.clone().slerp(R.head, 0.5));

    for (const [s, sh, el, wr, pk, ix, hp, kn, an, he, ft] of [
      ['L', 11, 13, 15, 17, 19, 23, 25, 27, 29, 31], ['R', 12, 14, 16, 18, 20, 24, 26, 28, 30, 32]]) {
      keep(`shoulder_${s}`, R.chest);
      // 팔: 위팔·아래팔은 관절 사이 방향으로, 비틀림은 팔꿈치가 접히는 면 (펴져 있으면 가슴을 따름)
      const du = seg(sh, el), df = seg(el, wr), du0 = rseg(sh, el), df0 = rseg(el, wr);
      const nfw = v3().crossVectors(du0, new THREE.Vector3(0, 0, 1)).normalize();
      const n0 = hingeRef(du0, df0, nfw);
      const n1 = okSeg(du) && okSeg(df) ? hingeRef(du, df, nfw.clone().applyQuaternion(R.chest)) : null;
      const qa = okSeg(du) && n1 ? rotBetween(du0, n0, du, n1) : null;
      keep(`upper_arm_${s}`, qa);
      let qf = okSeg(df) && n1 ? rotBetween(df0, n0, df, n1) : null;
      // 손: 손목 → 검지·새끼 뿌리 가운데, 비틀림은 검지-새끼 방향
      const hm = valid[pk] && valid[ix] ? this.mid(P, pk, ix) : null;
      const dh = hm && valid[wr] ? hm.sub(P[wr]) : v3().set(NaN, NaN, NaN);
      const dh0 = this.mid(R0, pk, ix).sub(R0[wr]);
      const side = seg(pk, ix), side0 = rseg(pk, ix);
      const qh = okSeg(dh) && okSeg(side) ? rotBetween(dh0, side0, dh, side) : null;
      if (qf && qh && okSeg(df)) {
        // 아래팔은 손 비틀림의 절반만 (팔꿈치에서 꼬이지 않게)
        const qb = rotBetween(df0, side0, df, side);
        if (qb) qf = qf.clone().slerp(qb, 0.5);
      }
      keep(`forearm_${s}`, qf);
      keep(`hand_${s}`, qh || R[`forearm_${s}`]);

      // 다리: 무릎이 접히는 면으로 비틀림을 정하고, 펴져 있으면 발끝 방향
      const dt = seg(hp, kn), ds = seg(kn, an), dt0 = rseg(hp, kn), ds0 = rseg(kn, an);
      const base0 = v3().crossVectors(rseg(he, ft), dt0).normalize();
      const L0 = hingeRef(dt0, ds0, base0);
      let L1 = null;
      if (okSeg(dt) && okSeg(ds)) {
        const toe = seg(he, ft);
        let base = okSeg(toe) ? v3().crossVectors(toe, dt) : v3();
        base = base.lengthSq() > 1e-10 ? base.normalize() : base0.clone().applyQuaternion(R.hips);
        L1 = hingeRef(dt, ds, base);
      }
      keep(`thigh_${s}`, okSeg(dt) && L1 ? rotBetween(dt0, L0, dt, L1) : null);
      keep(`shin_${s}`, okSeg(ds) && L1 ? rotBetween(ds0, L0, ds, L1) : null);
      // 발: 발목 → 발끝, 옆 방향은 뒤꿈치·발목·발끝이 이루는 면
      const dfo = seg(an, ft), dfo0 = rseg(an, ft);
      const lfo = valid[an] && valid[he] && valid[ft] ? v3().crossVectors(seg(he, an), seg(he, ft)) : v3().set(NaN, NaN, NaN);
      const lfo0 = v3().crossVectors(rseg(he, an), rseg(he, ft));
      keep(`foot_${s}`, okSeg(dfo) && okSeg(lfo) ? rotBetween(dfo0, lfo0, dfo, lfo) : null);
      keep(`toe_${s}`, R[`foot_${s}`]);
    }

    // 모델 공간 회전 → 뼈 지역 회전 (부모 먼저)
    const objQ = {};
    for (const n of BONES) {
      const b = this.bones[n];
      const q = R[n].clone().multiply(this.restQ[n]);
      objQ[n] = q;
      const pq = b.parent && objQ[b.parent.name] ? objQ[b.parent.name] : this.rootParentQ;
      b.quaternion.copy(_q.copy(pq).invert().multiply(q));
    }
    // 골반 위치: 두 엉덩이 가운데가 관절 위치에 오도록
    const hips = this.bones.hips;
    const target = hipMid.clone().sub(this.hipOffset.clone().applyQuaternion(R.hips).multiplyScalar(this.scale));
    this.object3d.updateMatrixWorld(true);
    _m.copy(this.object3d.matrixWorld).invert().multiply(hips.parent.matrixWorld).invert();
    hips.position.copy(target.applyMatrix4(_m));
  }
}

// 관절이 접힌 면의 법선. 거의 펴져 있으면 base 쪽으로 (쉬는 자세와 같은 식을 써야 쉬는 자세에서 비틀림 0)
function hingeRef(a, b, base) {
  const c = v3().crossVectors(a.clone().normalize(), b.clone().normalize());
  const w = smoothRange(c.length(), 0.12, 0.35);
  if (w === 0) return base.clone();
  return base.clone().multiplyScalar(1 - w).add(c.normalize().multiplyScalar(w));
}

const WHITE = new THREE.Color(0xffffff);
const LIGHTEN = 0.26;      // 패널 색을 흰색 쪽으로 섞는 비율
const JOINT_SHADE = 0.8;  // 관절 조각 밝기 (몸 대비)

// 무광에 가까운 재질: 뒤에서 오는 빛에도 형태가 보이게 거칠기를 조금 낮추고, 윤곽 쪽만 살짝 어둡게, 가장자리는 옅게 밝힌다
function clayMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xbdbdbd, roughness: 0.7, metalness: 0.0, side: THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      float ndv = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      outgoingLight *= mix(0.76, 1.0, smoothstep(0.0, 0.7, ndv));
      outgoingLight += diffuseColor.rgb * 0.16 * pow(1.0 - ndv, 3.0);
      #include <opaque_fragment>`);
  };
  return m;
}

function smoothRange(x, a, b) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function upperMedian(a) { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
