import * as THREE from 'three';
import type { Interactable, PlayerPose } from '../game/types';
import {
  buildTesseract,
  classifySection,
  compose4,
  project4,
  rotation4,
  sliceAlongNormal,
  type ProjectionMode,
  type Slice3D,
} from '../geometry/FourD';
import { det4rows, mulMat4Vec, rowsFromMat4, transpose4, type Mat4, type Vec3, type Vec4 } from '../geometry/linalg';
import { disposeScene } from '../core/dispose';
import { makeFloorTexture, makeLabelTexture } from '../core/textures';
import type { Actions, FrameOutput, InputSnapshot, LookDelta, ObservationData } from '../core/types';
import { AREAS } from './areas';
import type { World, WorldHost } from './World';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const EYE = 1.7;
const SCALE = 1.85;
const EXHIBIT_Y = 3.6;
const LEFT_X = -3.7;
const RIGHT_X = 3.7;
const EXHIBIT_Z = -1.2;
const ROOM = 13.5;

/** 04 research task → the section shape (base name from `classifySection`) it asks the visitor to cut out. */
const BEYOND_TARGETS: Record<string, string> = { 'beyond-tetra': '四面体', 'beyond-trunc': '截角四面体', 'beyond-hex': '六棱柱' };

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * 04 THE BEYOND — a tesseract [-1,1]^4 studied from a flat 3D gallery.
 *
 * Three distinct things are shown and labelled separately:
 *   (1) the 4D object itself (16 vertices, 32 edges, 24 square faces in R^4),
 *   (2) its 3D projection after a real 4D rotation (perspective or orthographic),
 *   (3) its 3D cross-section by the hyperplane w' = c of the rotated object.
 * Physical walking in four dimensions is NOT simulated (stated in the UI).
 */
export class FourDWorld implements World {
  readonly info = AREAS.beyond;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3(0, EYE, 9.6);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.06;
  private bobPhase = 0;
  private stepDist = 0;
  private promptText: string | null = null;

  private tess = buildTesseract();
  private state = { ax: 0.6, ay: 0.35, az: 0.15, c: 0.0, mode: 'perspective' as ProjectionMode, auto: true };

  private projEdges: THREE.Mesh[] = [];
  private projDots: THREE.Mesh[] = [];
  private sectionPool: THREE.Mesh[] = [];
  private sectionDots: THREE.Mesh[] = [];
  private sectionRoot = new THREE.Group();
  private projRoot = new THREE.Group();
  private cylGeo: THREE.CylinderGeometry | null = null;
  private dotGeo: THREE.SphereGeometry | null = null;
  private matProj: THREE.MeshStandardMaterial | null = null;
  private matSect: THREE.MeshStandardMaterial | null = null;
  private matDot: THREE.MeshBasicMaterial | null = null;
  private lastInfo = { points: 0, segments: 0, slicePoints: 0, sliceSegs: 0, sliceState: 'cube' };
  private el: Record<string, HTMLElement | null> = {};
  private curveStep = 0;
  /** Shape name without the parenthetical counts, and the counts it was built from. */
  private sliceBase = '平行六面体';
  private sliceCounts = { vertices: 0, edges: 0, faces: 0 };
  private panelVisible = false;

  readonly interactables: Interactable[] = [
    {
      id: 'section-record',
      radius: 3.2,
      distance: () => Math.hypot(this.pos.x - RIGHT_X, this.pos.z - EXHIBIT_Z),
      enabled: () => BEYOND_TARGETS[this.host.taskId ?? ''] !== undefined,
      prompt: () => `记录当前截形 · ${this.lastInfo.sliceState}`,
      onInteract: () => {
        if (!BEYOND_TARGETS[this.host.taskId ?? '']) return;
        // the reported shape is the one the classifier just derived from the live slice
        this.host.submit({
          type: 'beyond-section',
          shape: this.sliceBase,
          label: this.lastInfo.sliceState,
          vertices: this.sliceCounts.vertices,
          edges: this.sliceCounts.edges,
          faces: this.sliceCounts.faces,
          c: Number(this.state.c.toFixed(2)),
        });
      },
    },
    {
      id: 'gate',
      radius: 3.4,
      distance: () => Math.hypot(this.pos.x, this.pos.z - 9.6),
      prompt: () => (this.host.isCursorMode() ? '点击画面重新锁定视角 · 或按 C' : '返回枢纽 · THE NEXUS'),
      onInteract: () => {
        if (!this.host.isCursorMode()) this.host.gotoArea('nexus');
      },
    },
  ];

  constructor(private readonly host: WorldHost) {
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / Math.max(1, window.innerHeight), 0.06, 90);
    this.camera.rotation.order = 'YXZ';
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const scene = this.scene;
    scene.background = new THREE.Color(0x08070d);
    scene.fog = new THREE.Fog(0x08070d, 18, 46);
    progress(0.1, '布置四维展厅…');

    const floorTex = makeFloorTexture({ base: '#6c6f7a', line: 'rgba(16,16,24,0.55)', cells: 4 });
    floorTex.repeat.set(14, 14);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(ROOM * 2 + 2, ROOM * 2 + 2),
      new THREE.MeshStandardMaterial({ map: floorTex, color: 0x9a98a8, roughness: 0.8, metalness: 0.16 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x23232c, roughness: 0.88, metalness: 0.1 });
    const wallH = 9.5;
    for (const [x, z, w, d] of [
      [0, -ROOM, ROOM * 2, 0.4],
      [0, ROOM, ROOM * 2, 0.4],
      [-ROOM, 0, 0.4, ROOM * 2],
      [ROOM, 0, 0.4, ROOM * 2],
    ]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
      wall.position.set(x, wallH / 2, z);
      wall.receiveShadow = true;
      scene.add(wall);
    }
    // backdrop arc: a huge thin ring behind the exhibits
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(7.4, 0.05, 8, 120),
      new THREE.MeshBasicMaterial({ color: 0x8a78d8, toneMapped: false, transparent: true, opacity: 0.55 }),
    );
    arc.position.set(0, EXHIBIT_Y, -6.4);
    scene.add(arc);

    progress(0.3, '安放展台…');
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1c1c25, roughness: 0.5, metalness: 0.5 });
    for (const px of [LEFT_X, RIGHT_X]) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, 1.05, 48), plinthMat);
      plinth.position.set(px, 0.525, EXHIBIT_Z);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      scene.add(plinth);
      const glow = new THREE.Mesh(
        new THREE.TorusGeometry(0.88, 0.025, 8, 64),
        new THREE.MeshBasicMaterial({ color: px < 0 ? 0xb49bff : 0xffc27a, toneMapped: false }),
      );
      glow.rotation.x = Math.PI / 2;
      glow.position.set(px, 1.06, EXHIBIT_Z);
      scene.add(glow);
    }
    // return plinth behind spawn
    const retPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.3, 32), plinthMat);
    retPlinth.position.set(0, 0.15, 11.4);
    scene.add(retPlinth);
    const retGlow = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.02, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0xe8e6e1, toneMapped: false }),
    );
    retGlow.rotation.x = Math.PI / 2;
    retGlow.position.set(0, 0.31, 11.4);
    scene.add(retGlow);

    // label plates
    const mkPlate = (index: string, name: string, cn: string, accent: string, sub: string, x: number): void => {
      const tex = makeLabelTexture({ index, name, cn, accent, sub, width: 900, height: 256 });
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(3.6, 1.02),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
      );
      plate.position.set(x, EXHIBIT_Y + 2.25, EXHIBIT_Z - 0.3);
      scene.add(plate);
    };
    mkPlate('A', 'PROJECTION', '三维投影', '#b49bff', '4D → 3D', LEFT_X);
    mkPlate('B', 'CROSS-SECTION', '三维截面', '#ffc27a', "w′ = c", RIGHT_X);

    progress(0.5, '创建投影与截面几何…');
    this.cylGeo = new THREE.CylinderGeometry(1, 1, 1, 7);
    this.dotGeo = new THREE.SphereGeometry(1, 10, 8);
    this.matProj = new THREE.MeshStandardMaterial({ color: 0xb9a2ff, emissive: 0x6f55d8, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.3 });
    this.matSect = new THREE.MeshStandardMaterial({ color: 0xffcf8f, emissive: 0xd88a2a, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.25 });
    this.matDot = new THREE.MeshBasicMaterial({ color: 0xf3f0ff, toneMapped: false });
    this.projRoot.position.set(LEFT_X, EXHIBIT_Y, EXHIBIT_Z);
    this.sectionRoot.position.set(RIGHT_X, EXHIBIT_Y, EXHIBIT_Z);
    scene.add(this.projRoot, this.sectionRoot);
    for (let i = 0; i < this.tess.edges.length; i++) {
      const m = new THREE.Mesh(this.cylGeo, this.matProj!);
      this.projRoot.add(m);
      this.projEdges.push(m);
    }
    for (let i = 0; i < this.tess.vertices.length; i++) {
      const m = new THREE.Mesh(this.dotGeo, this.matDot!);
      this.projRoot.add(m);
      this.projDots.push(m);
    }
    for (let i = 0; i < 64; i++) {
      const m = new THREE.Mesh(this.cylGeo, this.matSect!);
      m.visible = false;
      this.sectionRoot.add(m);
      this.sectionPool.push(m);
    }
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(this.dotGeo, this.matDot!);
      m.visible = false;
      this.sectionRoot.add(m);
      this.sectionDots.push(m);
    }

    progress(0.7, '布置灯光…');
    scene.add(new THREE.AmbientLight(0xffffff, 0.42));
    scene.add(new THREE.HemisphereLight(0xd8dcff, 0x18161f, 0.75));
    const key = new THREE.DirectionalLight(0xfff2e0, 1.8);
    key.position.set(8, 18, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -16;
    key.shadow.camera.right = 16;
    key.shadow.camera.top = 16;
    key.shadow.camera.bottom = -16;
    scene.add(key);
    const pLightL = new THREE.PointLight(0x9a7cff, 26, 10, 2);
    pLightL.position.set(LEFT_X, EXHIBIT_Y + 0.4, EXHIBIT_Z + 1.0);
    scene.add(pLightL);
    const pLightR = new THREE.PointLight(0xffb257, 26, 10, 2);
    pLightR.position.set(RIGHT_X, EXHIBIT_Y + 0.4, EXHIBIT_Z + 1.0);
    scene.add(pLightR);

    this.bindPanel();
    progress(0.95, '点亮四维操控台…');
    this.updateGeometry();
    progress(1, '完成');
  }

  /* ---------------------------------------------------------------- DOM panel */

  private bindPanel(): void {
    const panel = this.host.panel;
    panel.innerHTML = `
      <h4>四维操控台 · THE BEYOND</h4>
      <div class="sub">左：三维投影（4D 旋转后投影到 3D）· 右：三维截面（超平面 w′ = c 切割）。<br/>靠近任一座展台时操控台会亮起。按 <b>C</b> 释放/锁定鼠标拖动滑块；锁定状态可用 <b>Z / X</b> 移动截面、<b>F</b> 切换投影、<b>R</b> 停转自动旋转。</div>
      <div class="ctl"><label>θ xw</label><input id="fd-ax" type="range" min="0" max="360" step="1" value="34" /><output id="fd-ax-o">34°</output></div>
      <div class="ctl"><label>θ yw</label><input id="fd-ay" type="range" min="0" max="360" step="1" value="20" /><output id="fd-ay-o">20°</output></div>
      <div class="ctl"><label>θ zw</label><input id="fd-az" type="range" min="0" max="360" step="1" value="9" /><output id="fd-az-o">9°</output></div>
      <div class="ctl"><label>截面 c</label><input id="fd-c" type="range" min="-1.9" max="1.9" step="0.01" value="0" /><output id="fd-c-o">0.00</output></div>
      <div class="ctl"><label>投影</label><div class="seg" id="fd-seg"><button type="button" data-m="perspective" class="on">透视</button><button type="button" data-m="orthographic">正交</button></div><span></span></div>
      <div class="ctl"><label>自动旋转</label><div class="seg" id="fd-auto"><button type="button" data-a="1" class="on">开</button><button type="button" data-a="0">停</button></div><span></span></div>
      <div class="readout" id="fd-readout"></div>
      <div class="note">投影会压缩掉一个维度：投影中的线条交叉并不代表四维对象自相交。截面是超平面与超立方体的真实交集（由 24 个正方形面逐一求交得到）。本区没有模拟“在四维中行走”。</div>
    `;
    const grab = (id: string): HTMLInputElement => panel.querySelector<HTMLInputElement>(`#${id}`)!;
    this.el = { readout: panel.querySelector('#fd-readout') };
    const sync = (): void => {
      const deg = (r: number): number => Math.round((((r * 180) / Math.PI) % 360) + 360) % 360;
      grab('fd-ax').value = String(deg(this.state.ax));
      grab('fd-ay').value = String(deg(this.state.ay));
      grab('fd-az').value = String(deg(this.state.az));
      grab('fd-c').value = String(this.state.c);
      this.outputs();
    };
    this.syncPanel = sync;
    grab('fd-ax').addEventListener('input', (e) => {
      this.state.ax = (Number((e.target as HTMLInputElement).value) * Math.PI) / 180;
      this.outputs();
    });
    grab('fd-ay').addEventListener('input', (e) => {
      this.state.ay = (Number((e.target as HTMLInputElement).value) * Math.PI) / 180;
      this.outputs();
    });
    grab('fd-az').addEventListener('input', (e) => {
      this.state.az = (Number((e.target as HTMLInputElement).value) * Math.PI) / 180;
      this.outputs();
    });
    grab('fd-c').addEventListener('input', (e) => {
      this.state.c = Number((e.target as HTMLInputElement).value);
      this.outputs();
    });
    for (const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('#fd-seg button'))) {
      b.addEventListener('click', () => {
        this.state.mode = b.dataset.m === 'orthographic' ? 'orthographic' : 'perspective';
        for (const x of Array.from(panel.querySelectorAll('#fd-seg button'))) x.classList.toggle('on', x === b);
        this.outputs();
      });
    }
    for (const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('#fd-auto button'))) {
      b.addEventListener('click', () => {
        this.state.auto = b.dataset.a === '1';
        for (const x of Array.from(panel.querySelectorAll('#fd-auto button'))) x.classList.toggle('on', x === b);
      });
    }
    sync();
  }

  private syncPanel: (() => void) | null = null;

  private outputs(): void {
    const panel = this.host.panel;
    const deg = (r: number): number => Math.round((((r * 180) / Math.PI) % 360) + 360) % 360;
    const set = (id: string, txt: string): void => {
      const el = panel.querySelector(`#${id}`);
      if (el) el.textContent = txt;
    };
    set('fd-ax-o', `${deg(this.state.ax)}°`);
    set('fd-ay-o', `${deg(this.state.ay)}°`);
    set('fd-az-o', `${deg(this.state.az)}°`);
    set('fd-c-o', this.state.c.toFixed(2));
  }

  onEnter(): void {
    this.panelVisible = false;
    this.host.setPanelOpen(false);
    this.host.discover('beyond-enter', '04 · 维度之外：已进入四维展厅（对象 ℝ⁴、三维投影、三维截面三者分开标注）');
  }

  /** The console lights up only beside an exhibit; arrival stays uncluttered. */
  private setPanelVisible(open: boolean): void {
    if (open === this.panelVisible) return;
    this.panelVisible = open;
    this.host.setPanelOpen(open);
  }

  /* ---------------------------------------------------------------- geometry update */

  private currentRotation(): Mat4 {
    const rx = rotation4('xw', this.state.ax);
    const ry = rotation4('yw', this.state.ay);
    const rz = rotation4('zw', this.state.az);
    return compose4(rz, compose4(ry, rx));
  }

  private static placeCylinder(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
    _v.subVectors(b, a);
    const len = _v.length();
    if (len < 1e-6) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.copy(a).addScaledVector(_v, 0.5);
    _q.setFromUnitVectors(_up, _v.multiplyScalar(1 / len));
    mesh.quaternion.copy(_q);
    mesh.scale.set(radius, len, radius);
  }

  private updateGeometry(): void {
    const R4 = this.currentRotation();
    const rotated: Vec4[] = this.tess.vertices.map((v) => mulMat4Vec(R4, v));
    const proj: Vec3[] = rotated.map((v) => project4(v, this.state.mode, 3.2));
    const P = proj.map((p) => new THREE.Vector3(p[0] * SCALE, p[1] * SCALE, p[2] * SCALE));
    for (let i = 0; i < this.tess.edges.length; i++) {
      const [a, b] = this.tess.edges[i];
      FourDWorld.placeCylinder(this.projEdges[i], P[a], P[b], 0.036);
    }
    for (let i = 0; i < P.length; i++) {
      this.projDots[i].position.copy(P[i]);
      this.projDots[i].scale.setScalar(i % 4 === 0 ? 0.075 : 0.055);
    }
    // section: normal = 4th row of R4 (i.e. R4^T e_w), offset c
    const n = mulMat4Vec(transpose4(R4), [0, 0, 0, 1]);
    const slice: Slice3D = sliceAlongNormal(this.tess.vertices, this.tess.edges, this.tess.faces, n, this.state.c);
    for (let i = 0; i < this.sectionPool.length; i++) {
      const m = this.sectionPool[i];
      if (i < slice.segments.length) {
        const [a, b] = slice.segments[i];
        const va = new THREE.Vector3(a[0] * SCALE, a[1] * SCALE, a[2] * SCALE);
        const vb = new THREE.Vector3(b[0] * SCALE, b[1] * SCALE, b[2] * SCALE);
        FourDWorld.placeCylinder(m, va, vb, 0.042);
      } else {
        m.visible = false;
      }
    }
    for (let i = 0; i < this.sectionDots.length; i++) {
      const m = this.sectionDots[i];
      if (i < slice.points.length) {
        const p = slice.points[i];
        m.visible = true;
        m.position.set(p[0] * SCALE, p[1] * SCALE, p[2] * SCALE);
        m.scale.setScalar(0.075);
      } else {
        m.visible = false;
      }
    }
    // classify the section by its actual boundary graph (never by a vertex count alone)
    const shape = classifySection(slice, this.state.c);
    const sliceState = shape.name;
    this.sliceBase = sliceState.replace(/（.*$/, '');
    this.sliceCounts = { vertices: shape.vertices.length, edges: shape.edges.length, faces: shape.faces };
    this.lastInfo = {
      points: proj.length,
      segments: this.tess.edges.length,
      slicePoints: shape.vertices.length,
      sliceSegs: shape.edges.length,
      sliceState,
    };
    const det = det4rows(rowsFromMat4(R4));
    const rd = this.el.readout;
    if (rd) {
      rd.innerHTML =
        `<span class="dim">四维对象</span>  ${this.tess.vertices.length} 顶点 · ${this.tess.edges.length} 棱 · ${this.tess.faces.length} 面\n` +
        `<span class="dim">4D 旋转</span>  θxw ${((this.state.ax * 180) / Math.PI).toFixed(0)}° · θyw ${((this.state.ay * 180) / Math.PI).toFixed(0)}° · θzw ${((this.state.az * 180) / Math.PI).toFixed(0)}° · det R = ${det.toFixed(3)}\n` +
        `<span class="dim">三维投影</span>  ${this.state.mode === 'perspective' ? '透视 (d = 3.2)' : '正交'} · ${proj.length} 点 / ${this.tess.edges.length} 棱\n` +
        `<span class="dim">截面 w′ = c</span>  c = ${this.state.c.toFixed(2)} · ${shape.vertices.length} 顶点 / ${shape.edges.length} 段\n` +
        `<span class="dim">截形</span>  ${sliceState}`;
      rd.innerHTML = rd.innerHTML.replace(/\n/g, '<br/>');
    }
  }

  private static readonly SLICE_MAX = 1.9;

  update(dt: number, input: InputSnapshot, look: LookDelta, _actions: Actions, _time: number): FrameOutput {
    // mouse look only when not in cursor mode (cursor mode is handled by the host/input)
    const cursor = this.host.isCursorMode();
    if (!cursor) {
      this.yaw -= look.dx * 1.05;
      this.pitch = clamp(this.pitch - look.dy * 1.0, -1.1, 1.1);
    }
    // keyboard shortcuts for the exhibit
    if (this.host.wasPressed('KeyC')) this.host.toggleCursor();
    let changed = false;
    if (this.host.wasPressed('KeyZ')) {
      this.state.c = clamp(this.state.c - 0.05, -FourDWorld.SLICE_MAX, FourDWorld.SLICE_MAX);
      changed = true;
    }
    if (this.host.wasPressed('KeyX')) {
      this.state.c = clamp(this.state.c + 0.05, -FourDWorld.SLICE_MAX, FourDWorld.SLICE_MAX);
      changed = true;
    }
    if (this.host.wasPressed('KeyF')) {
      this.state.mode = this.state.mode === 'perspective' ? 'orthographic' : 'perspective';
      const panel = this.host.panel;
      for (const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('#fd-seg button'))) {
        b.classList.toggle('on', b.dataset.m === this.state.mode);
      }
      changed = true;
    }
    if (this.host.wasPressed('KeyR')) {
      this.state.auto = !this.state.auto;
      const panel = this.host.panel;
      for (const b of Array.from(panel.querySelectorAll<HTMLButtonElement>('#fd-auto button'))) {
        b.classList.toggle('on', (b.dataset.a === '1') === this.state.auto);
      }
    }
    if (changed && this.syncPanel) this.syncPanel();

    // animation of the 4D rotation
    if (this.state.auto) {
      this.state.ax += dt * 0.32;
      this.state.ay += dt * 0.19;
      this.state.az += dt * 0.07;
      if (this.state.ax > Math.PI * 2) this.state.ax -= Math.PI * 2;
      if (this.state.ay > Math.PI * 2) this.state.ay -= Math.PI * 2;
      if (this.state.az > Math.PI * 2) this.state.az -= Math.PI * 2;
      this.curveStep += dt;
      if (this.curveStep > 0.25) {
        this.curveStep = 0;
        if (this.syncPanel) this.syncPanel();
        this.outputs();
      }
    }
    this.updateGeometry();

    // walking (Euclidean gallery)
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwd: Vec3 = [-sinY, 0, -cosY];
    const right: Vec3 = [cosY, 0, -sinY];
    const speed = input.run ? 5.6 : 3.0;
    const wish = new THREE.Vector3(fwd[0] * input.forward + right[0] * input.strafe, 0, fwd[2] * input.forward + right[2] * input.strafe);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);
    this.vel.lerp(wish, 1 - Math.exp(-dt * 9));
    this.pos.addScaledVector(this.vel, dt);
    // collisions: room bounds, two exhibit plinths, return plinth
    this.pos.x = clamp(this.pos.x, -ROOM + 0.7, ROOM - 0.7);
    this.pos.z = clamp(this.pos.z, -ROOM + 0.7, 10.9);
    for (const [cx, cz, r] of [
      [LEFT_X, EXHIBIT_Z, 1.55],
      [RIGHT_X, EXHIBIT_Z, 1.55],
      [0, 11.4, 1.0],
    ]) {
      const dx = this.pos.x - cx;
      const dz = this.pos.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < r && d > 1e-4) {
        this.pos.x = cx + (dx / d) * r;
        this.pos.z = cz + (dz / d) * r;
      }
    }
    const sp = Math.hypot(this.vel.x, this.vel.z);
    this.bobPhase += dt * sp * 1.8;
    if (sp > 0.4) {
      this.stepDist += sp * dt;
      if (this.stepDist > (input.run ? 2.4 : 1.8)) {
        this.stepDist = 0;
        this.host.footstep(Math.min(1, 0.5 + sp / 10));
      }
    }
    const bob = Math.sin(this.bobPhase) * 0.025 * Math.min(1, sp / 3);
    this.camera.position.set(this.pos.x, EYE + bob, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // Exhibit console appears when the player reaches either plinth (and yields to the observation panel).
    const nearExhibit = Math.hypot(this.pos.x - (this.pos.x < 0 ? LEFT_X : RIGHT_X), this.pos.z - EXHIBIT_Z) < 5.6;
    this.setPanelVisible(nearExhibit && !this.host.isObserving());

    // the return gate and the section recorder are Interactables (App routes E through them)
    this.promptText = null;

    // observation
    const R4 = this.currentRotation();
    const n = mulMat4Vec(transpose4(R4), [0, 0, 0, 1]);
    const deg = (r: number): number => (((r * 180) / Math.PI) % 360 + 360) % 360;
    const observation: ObservationData = {
      areaName: '04 · THE BEYOND · 维度之外',
      geometryLabel: this.info.geometryLabel,
      status: this.info.status,
      curvature: 'K = 0 · 欧氏 ℝ⁴（展厅本身为 E³）',
      model: this.info.model,
      formula:
        `四维对象：Q = [−1, 1]⁴ ⊂ ℝ⁴ · 16 顶点 · 32 棱 · 24 个正方形面 · 8 个立方体胞\n` +
        `4D 旋转：R = Rzw · Ryw · Rxw ∈ SO(4)（det = +1，保持四维长度）\n` +
        `三维投影：透视 p = s·(x, y, z)/(3.2 − w) · 正交 p = s·(x, y, z)\n` +
        `三维截面：{x ∈ Q : n·x = c}，n = Rᵀ e_w = 第四行；由 24 个面逐一求交得到真实截形`,
      fields: [
        { label: '四维对象', value: `${this.tess.vertices.length} 顶点 · ${this.tess.edges.length} 棱 · ${this.tess.faces.length} 面（ℝ⁴ 中的超立方体，不是三维物体）` },
        { label: '4D 旋转', value: `θxw ${deg(this.state.ax).toFixed(0)}° · θyw ${deg(this.state.ay).toFixed(0)}° · θzw ${deg(this.state.az).toFixed(0)}°`, mono: true },
        { label: '旋转矩阵', value: `det R = ${det4rows(rowsFromMat4(R4)).toFixed(6)} · 第 4 行（截面法向）n = (${n.map((x) => x.toFixed(3)).join(', ')})`, mono: true },
        { label: '三维投影', value: `${this.state.mode === 'perspective' ? '透视投影（视点 w = 3.2）' : '正交投影（沿 w 方向压平）'} · ${this.lastInfo.points} 点 / ${this.lastInfo.segments} 棱` },
        { label: '三维截面', value: `超平面 w′ = ${this.state.c.toFixed(2)} · ${this.lastInfo.slicePoints} 顶点 / ${this.lastInfo.sliceSegs} 段 · ${this.lastInfo.sliceState}` },
        { label: '边界说明', value: '本区只展示投影、旋转与截面，未模拟四维空间中的物理行走；投影中的交叉为维度压缩所致。' },
      ],
      target: null,
    };
    return { observation, prompt: this.promptText };
  }

  capturePose(): PlayerPose {
    return { position: this.pos.toArray(), yaw: this.yaw, pitch: this.pitch, extra: { ...this.state } };
  }

  restorePose(pose: PlayerPose): void {
    if (pose.position[1] !== EYE) return;
    this.pos.fromArray(pose.position);
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
    const extra = pose.extra;
    if (!extra) return;
    for (const axis of ['ax', 'ay', 'az'] as const) {
      if (typeof extra[axis] === 'number') this.state[axis] = extra[axis] % (2 * Math.PI);
    }
    if (typeof extra.c === 'number') this.state.c = clamp(extra.c, -FourDWorld.SLICE_MAX, FourDWorld.SLICE_MAX);
    if (typeof extra.auto === 'boolean') this.state.auto = extra.auto;
    if (extra.mode === 'orthographic' || extra.mode === 'perspective') this.state.mode = extra.mode;
    this.host.panel.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((button) =>
      button.classList.toggle('on', button.dataset.m === this.state.mode));
    this.host.panel.querySelectorAll<HTMLButtonElement>('[data-a]').forEach((button) =>
      button.classList.toggle('on', (button.dataset.a === '1') === this.state.auto));
    this.syncPanel?.();
    this.updateGeometry();
  }

  debugPose(): Record<string, number | string> {
    return {
      area: 'beyond',
      x: this.pos.x,
      z: this.pos.z,
      yaw: this.yaw,
      ax: this.state.ax,
      c: this.state.c,
      mode: this.state.mode,
      slicePoints: this.lastInfo.slicePoints,
      sliceSegs: this.lastInfo.sliceSegs,
      sliceBase: this.sliceBase,
      sliceState: this.lastInfo.sliceState,
      sliceFaces: this.sliceCounts.faces,
      auto: this.state.auto ? 1 : 0,
    };
  }

  debugSetLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  debugTeleport(x: number, z: number): void {
    this.pos.set(x, EYE, z);
    this.vel.set(0, 0, 0);
  }

  dispose(): void {
    disposeScene(this.scene);
    this.scene.clear();
    this.projEdges = [];
    this.projDots = [];
    this.sectionPool = [];
    this.sectionDots = [];
    this.cylGeo = null;
    this.dotGeo = null;
    this.el = {};
  }
}
