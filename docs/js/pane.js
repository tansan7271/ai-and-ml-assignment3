import * as THREE from 'three';
import { SkeletonFigure, SkeletonTrail } from './skeleton.js';
import { COLORS, LIGHTS } from './config.js';

const BG = COLORS.background;
const FIGURE_LAYER = 1;
const OVERLAY_LAYER = 2; // 둘 다 보기에서 사람 모델 위에 겹쳐 그리는 뼈대

// 화면 하나. 장면 구성:
// 좌표는 data.js에서 이미 (x, y, -z) 미터로 바꾼 three.js 좌표 하나뿐이다 (y 위, 바닥 0, 사람은 +z를 봄)
//   scene
//   ├─ envGroup      바닥 격자·그림자 받는 면·조명
//   └─ dataGroup     미검출 프레임이면 통째로 숨김
//      ├─ figureGroup  뼈대, 사람 모델 (현재 프레임)
//      └─ trailGroup   잔상
// 다른 모듈(사람 모델, 계단)은 figureGroup / dataGroup / envGroup에 붙이고 onFrame으로 매 프레임 값을 받는다
export class Pane {
  constructor({ el, color, camera, name }) {
    this.el = el;
    this.name = name;
    this.color = color;
    this.camera = camera;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // 그림자는 첫 번째 그리기에서만 갱신
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BG);
    this.scene.fog = new THREE.Fog(BG, 4.5, 9);

    this.envGroup = new THREE.Group();
    this.envGroup.name = 'env';
    this.dataGroup = new THREE.Group();
    this.dataGroup.name = 'data';
    this.figureGroup = new THREE.Group();
    this.figureGroup.name = 'figure';
    this.trailGroup = new THREE.Group();
    this.trailGroup.name = 'trail';
    this.dataGroup.add(this.figureGroup, this.trailGroup);
    this.scene.add(this.envGroup, this.dataGroup);

    this._buildEnv();

    this.skeleton = new SkeletonFigure(color);
    this.figureGroup.add(this.skeleton.object3d);
    this.trail = new SkeletonTrail(color);
    this.trailGroup.add(this.trail.object3d);
    this.trail.setVisible(false);

    this.frameHooks = [];

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(el);
    this.resize();
  }

  _buildEnv() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8dce2, LIGHTS.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, LIGHTS.sun);
    sun.position.set(...LIGHTS.sunPosition);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const s = sun.shadow.camera;
    s.left = -1.6; s.right = 1.6; s.top = 1.6; s.bottom = -1.6; s.near = 0.5; s.far = 10;
    sun.shadow.radius = 6;
    sun.shadow.bias = -0.0005;
    // 사람(층 1)은 조명과 그림자 카메라에도 보이게
    const back = new THREE.DirectionalLight(0xffffff, LIGHTS.back);
    back.position.set(...LIGHTS.backPosition);
    for (const l of [hemi, sun, back]) { l.layers.enable(FIGURE_LAYER); l.layers.enable(OVERLAY_LAYER); }
    sun.shadow.camera.layers.enable(FIGURE_LAYER);
    sun.shadow.camera.layers.enable(OVERLAY_LAYER);
    this.envGroup.add(hemi, sun, sun.target, back);
    this.overlaySkeleton = false;

    const grid = new THREE.GridHelper(4, 20, 0xb9bec7, 0xd2d6dc);
    grid.material.transparent = true;
    grid.material.opacity = 0.9;
    grid.position.y = 0.0005;
    this.envGroup.add(grid);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.ShadowMaterial({ color: 0x1b2430, opacity: 0.16 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.envGroup.add(floor);
    this.grid = grid;
    this.floor = floor;
  }

  // fn(landmarks: Float32Array(99) 미터·three.js 좌표 | null(미검출), frameIndex, time, pane)
  onFrame(fn) { this.frameHooks.push(fn); }

  update(landmarks, frameIndex, time) {
    const ok = !!landmarks;
    this.dataGroup.visible = ok;
    if (ok) this.skeleton.setPose(landmarks);
    for (const h of this.frameHooks) h(landmarks, frameIndex, time, this);
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.width = w; this.height = h;
    this.trail.setResolution(w, h);
    this.render(); // 크기를 바꾸면 캔버스가 지워지므로 바로 다시 그린다
  }

  render() {
    if (!this.width) return;
    const cam = this.camera;
    const aspect = this.width / this.height;
    if (cam.aspect !== aspect) { cam.aspect = aspect; cam.updateProjectionMatrix(); }
    // 두 번 그린다: 1) 바닥·계단 (사람은 그림자만) 2) 깊이를 지우고 사람만.
    // 그래서 발이 계단 칸에 조금 파묻혀도 뼈대·사람 모델·잔상은 늘 계단 위에 보인다
    const r = this.renderer, scene = this.scene;
    this.dataGroup.traverse((o) => o.layers.set(FIGURE_LAYER));
    if (this.overlaySkeleton) this.skeleton.object3d.traverse((o) => o.layers.set(OVERLAY_LAYER));
    r.autoClear = false;
    r.clear();
    r.shadowMap.needsUpdate = true;
    cam.layers.set(0);
    r.render(scene, cam);
    r.clearDepth();
    const bg = scene.background;
    scene.background = null;
    cam.layers.set(FIGURE_LAYER);
    r.render(scene, cam);
    // 3) 둘 다 보기: 깊이를 한 번 더 지우고 뼈대를 사람 모델 위에
    if (this.overlaySkeleton) {
      r.clearDepth();
      cam.layers.set(OVERLAY_LAYER);
      r.render(scene, cam);
    }
    scene.background = bg;
    cam.layers.set(0);
  }
}
