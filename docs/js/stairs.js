import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { stairsAt } from './stairs_estimate.js';
import { COLORS, STAIRS } from './config.js';

export { estimateStairs } from './stairs_estimate.js';

const WIDTH = STAIRS.width;
const POOL = 7;
const COLOR = COLORS.stairs;

// 칸 투명도: 지금 디딘 칸과 바로 앞뒤 칸은 그대로, 2칸 떨어지면 옅게, 그보다 멀면 숨김
const alphaOf = (dist) => Math.min(1, Math.max(0, (STAIRS.fadeZero - dist) / (STAIRS.fadeZero - STAIRS.fadeFull)));

// 화면 하나의 계단. 두 화면이 같은 추정(기준 단계에서 계산)을 같은 시각으로 그린다
export class StairsView {
  constructor(pane) {
    this.pane = pane;
    this.group = new THREE.Group();
    this.group.name = 'stairs';
    pane.envGroup.add(this.group);
    this.estimate = null;
    this.enabled = true;
    this.meshes = [];
    this.size = '';
    for (let k = 0; k < POOL; k++) {
      const mat = new THREE.MeshStandardMaterial({ color: COLOR, roughness: 0.85, metalness: 0, transparent: true });
      const m = new THREE.Mesh(undefined, mat);
      m.receiveShadow = true;
      this.group.add(m);
      this.meshes.push(m);
    }
  }

  setEstimate(est) {
    this.estimate = est;
    if (!est || !est.ok) return;
    const key = `${est.run.toFixed(3)}/${est.riser.toFixed(3)}`;
    if (key !== this.size) {
      const old = this.meshes[0].geometry;
      const geo = new RoundedBoxGeometry(WIDTH, est.riser, est.run, 2, 0.012);
      for (const m of this.meshes) m.geometry = geo;
      if (old) old.dispose();
      this.size = key;
    }
    // 묶음의 z축을 진행 방향에 맞춘다
    this.group.rotation.y = Math.atan2(est.dir[0], est.dir[1]);
  }

  get shown() { return this.enabled && !!this.estimate && this.estimate.ok; }

  update(frameF) {
    const on = this.shown;
    this.group.visible = on;
    this.pane.grid.visible = !on;
    this.pane.floor.visible = !on;
    if (!on) return;
    const { run, riser, nMin, nMax } = this.estimate;
    const { origin, ncur } = stairsAt(this.estimate, frameF);
    const lo = Math.max(nMin - 3, Math.floor(ncur) - 3);
    const hi = Math.min(nMax + 3, Math.ceil(ncur) + 3);
    let k = 0;
    for (let n = lo; n <= hi && k < POOL; n++) {
      const a = alphaOf(Math.abs(n - ncur));
      if (a <= 0.01) continue;
      const m = this.meshes[k++];
      m.visible = true;
      m.position.set(0, (ncur - n) * riser - riser / 2, origin + n * run);
      m.material.opacity = a;
      m.material.depthWrite = a > 0.6;
    }
    for (; k < POOL; k++) this.meshes[k].visible = false;
  }
}
