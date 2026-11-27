import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { TRAIL, OCCLUSION, OVERLAY } from './config.js';

// Viser 기본 뷰어(utils/viser_test.py)와 같은 연결
const POSE_CONNECTIONS = [
  [11, 12], [12, 14], [14, 16], [11, 13], [13, 15],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [28, 30], [30, 32],
];

const BONE_R = 0.016;
const JOINT_R = 0.026;
const FACE_R = 0.012;
const UP = new THREE.Vector3(0, 1, 0);

export class SkeletonFigure {
  constructor(color) {
    this.object3d = new THREE.Group();
    this.object3d.name = 'skeleton';
    const base = new THREE.Color(color);
    this.boneMat = new THREE.MeshStandardMaterial({ color: base, roughness: 0.55, metalness: 0.0 });
    this.jointMat = new THREE.MeshStandardMaterial({
      color: base.clone().lerp(new THREE.Color('#ffffff'), 0.35), roughness: 0.4,
    });
    this.faceMat = new THREE.MeshStandardMaterial({ color: base.clone().multiplyScalar(0.8), roughness: 0.6 });
    // 가려진 관절과 거기 붙은 뼈
    const warn = new THREE.Color(OCCLUSION.color);
    this.warnJointMat = new THREE.MeshStandardMaterial({ color: warn, roughness: 0.4 });
    this.warnBoneMat = new THREE.MeshStandardMaterial({ color: base.clone().lerp(warn, 0.55).lerp(new THREE.Color('#ffffff'), 0.25), roughness: 0.55 });
    // 사람 모델만 볼 때: 사람 모델에 가리지 않는 작은 점
    this.markerMat = new THREE.MeshBasicMaterial({ color: warn, depthTest: false, transparent: true, opacity: 0.95 });
    this.mode = 'skeleton';
    this.mask = null;

    const boneGeo = new THREE.CylinderGeometry(BONE_R, BONE_R, 1, 12, 1, false);
    boneGeo.translate(0, 0.5, 0);
    const jointGeo = new THREE.SphereGeometry(JOINT_R, 16, 12);
    const faceGeo = new THREE.SphereGeometry(FACE_R, 10, 8);

    this.bones = POSE_CONNECTIONS.map(() => {
      const m = new THREE.Mesh(boneGeo, this.boneMat);
      m.castShadow = true;
      this.object3d.add(m);
      return m;
    });
    this.joints = [];
    for (let j = 0; j < 33; j++) {
      const m = new THREE.Mesh(j < 11 ? faceGeo : jointGeo, j < 11 ? this.faceMat : this.jointMat);
      m.castShadow = j >= 11;
      this.object3d.add(m);
      this.joints.push(m);
    }
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }

  setPose(lm) {
    for (let j = 0; j < 33; j++) this.joints[j].position.set(lm[j * 3], lm[j * 3 + 1], lm[j * 3 + 2]);
    POSE_CONNECTIONS.forEach(([p, c], k) => {
      const a = this._a.set(lm[p * 3], lm[p * 3 + 1], lm[p * 3 + 2]);
      const d = this._b.set(lm[c * 3], lm[c * 3 + 1], lm[c * 3 + 2]).sub(a);
      const len = d.length();
      const bone = this.bones[k];
      bone.position.copy(a);
      const t = this.boneThickness ?? 1;
      bone.scale.set(t, Math.max(len, 1e-4), t);
      if (len > 1e-6) bone.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    });
  }

  setVisible(v) { this.object3d.visible = v; }

  // mode: 'skeleton' | 'model' | 'both'
  setMode(mode) { this.mode = mode; this.applyStyle(); }

  // mask: 관절 33개, 1 = 가려짐 (null이면 표시 안 함)
  setOcclusion(mask) { this.mask = mask; this.applyStyle(); }

  applyStyle() {
    const modelOnly = this.mode === 'model', m = this.mask;
    this.joints.forEach((joint, j) => {
      const occ = !!(m && m[j]);
      joint.material = occ ? (modelOnly ? this.markerMat : this.warnJointMat) : (j < 11 ? this.faceMat : this.jointMat);
      const thin = this.mode === 'both' ? OVERLAY.jointScale : 1;
      joint.scale.setScalar((occ ? (modelOnly ? 0.9 : OCCLUSION.jointScale) : 1) * thin);
      // 사람 모델이 보이면 얼굴 점(0~10)은 머리 밖에 떠 보여서 가려진 것만 그린다
      joint.visible = occ || this.mode === 'skeleton' || (this.mode === 'both' && j >= 11);
      joint.renderOrder = occ && modelOnly ? 10 : 0;
    });
    POSE_CONNECTIONS.forEach(([p, c], k) => {
      this.bones[k].material = m && (m[p] || m[c]) ? this.warnBoneMat : this.boneMat;
      this.bones[k].visible = !modelOnly;
    });
    this.boneThickness = this.mode === 'both' ? OVERLAY.boneScale : 1;
  }
}

// 잔상: 정해진 프레임(k의 배수)마다 그 순간의 뼈대를 찍어 두고, 찍힌 잔상은 그 자리에 그대로 둔 채 나이에 따라 옅어지기만 한다
// (지금 프레임 기준으로 다시 고르지 않으므로 흔들리지 않는다. 프레임 번호만으로 정해져 되감기에도 같다)
export class SkeletonTrail {
  constructor(color, maxLines = TRAIL.maxLines) {
    this.object3d = new THREE.Group();
    this.object3d.name = 'trail';
    this.lines = [];
    const zeros = new Float32Array(POSE_CONNECTIONS.length * 6);
    for (let k = 0; k < maxLines + 1; k++) {
      const geo = new LineSegmentsGeometry();
      geo.setPositions(zeros.slice()); // 선마다 자기 버퍼 (setPositions는 배열을 복사하지 않음)
      const mat = new LineMaterial({ color, linewidth: 2.2, transparent: true, depthWrite: false });
      const line = new LineSegments2(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      line.userData.stamp = null;
      this.object3d.add(line);
      this.lines.push(line);
    }
    this.buf = new Float32Array(99);
    this.pos = zeros.slice();
    this.setStyle(TRAIL.length, TRAIL.strengths.find(([k]) => k === TRAIL.strength)[1]);
  }

  // seconds: 잔상 길이, strength: 막 찍힌 잔상의 불투명도
  setStyle(seconds, strength, fps = 30) {
    this.length = Math.max(1, Math.round(seconds * fps));
    this.stride = Math.max(1, Math.ceil(this.length / (this.lines.length - 1)));
    this.count = Math.min(this.lines.length, Math.ceil(this.length / this.stride) + 1);
    this.strength = strength;
    for (const l of this.lines) { l.userData.stamp = null; l.visible = false; }
  }

  setResolution(w, h) { for (const l of this.lines) l.material.resolution.set(w, h); }

  // frameF: 지금 프레임 (재생 중에는 소수). 찍힌 프레임 = stride의 배수
  update(clip, stage, frameF) {
    const k = this.stride, n = this.count;
    const newest = Math.floor(frameF / k) * k;
    for (let j = 0; j < this.lines.length; j++) {
      const line = this.lines[j];
      if (j >= n) { line.visible = false; continue; }
      // 찍힌 프레임마다 정해진 자리(stamp/k를 n으로 나눈 나머지)를 쓴다
      const fs = newest - (((newest / k - j) % n + n) % n) * k;
      const age = frameF - fs;
      if (!clip || fs < 0 || age >= this.length) { line.visible = false; continue; }
      const stamp = `${clip.meta.id}/${stage}/${fs}`;
      if (line.userData.stamp !== stamp) {
        line.userData.stamp = stamp;
        line.userData.ok = clip.read(stage, fs, this.buf);
        if (line.userData.ok) {
          POSE_CONNECTIONS.forEach(([p, c], s) => {
            this.pos.set(this.buf.subarray(p * 3, p * 3 + 3), s * 6);
            this.pos.set(this.buf.subarray(c * 3, c * 3 + 3), s * 6 + 3);
          });
          const attr = line.geometry.attributes.instanceStart;
          attr.data.array.set(this.pos);
          attr.data.needsUpdate = true;
        }
      }
      if (!line.userData.ok) { line.visible = false; continue; }
      line.material.opacity = this.strength * (1 - age / this.length) ** TRAIL.fadePower;
      line.renderOrder = fs; // 오래된 것부터 그린다
      line.visible = true;
    }
  }

  setVisible(v) { this.object3d.visible = v; }
}
