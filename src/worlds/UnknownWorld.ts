import * as THREE from 'three';
import type { Interactable, PlayerPose } from '../game/types';
import { EuclideanSpace } from '../geometry/EuclideanSpace';
import { HyperbolicSpace } from '../geometry/HyperbolicSpace';
import { SphericalSpace } from '../geometry/SphericalSpace';
import { disposeScene } from '../core/dispose';
import { makeFloorTexture, makeGlyphTexture } from '../core/textures';
import type { Actions, FrameOutput, InputSnapshot, LookDelta, ObservationData } from '../core/types';
import { AREAS } from './areas';
import type { World, WorldHost } from './World';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const EYE = 1.7;
const DEG = 180 / Math.PI;

/**
 * 06 THE UNKNOWN — experimental entry chamber with a working console.
 * The console compares geodesic right triangles with legs L in the three
 * constant-curvature engines (EuclideanSpace, SphericalSpace, HyperbolicSpace)
 * and shows the live angle sum and area. Everything else here stays minimal
 * and is labelled experimental.
 */
export class UnknownWorld implements World {
  readonly info = AREAS.unknown;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3(0, EYE, 8.2);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.05;
  private bobPhase = 0;
  private stepDist = 0;
  private promptText: string | null = null;
  private panelVisible = false;

  private euclid = new EuclideanSpace();
  private hyper = new HyperbolicSpace(1);
  private sphere = new SphericalSpace(1);
  private L = 1.2;
  private frameCount = 0;
  private results = { e: 0, s: 0, h: 0, sArea: 0, hArea: 0 };
  private readout: HTMLElement | null = null;
  private slider: HTMLInputElement | null = null;
  private out: HTMLOutputElement | null = null;
  private ring: THREE.Mesh | null = null;

  /** 06 research tasks that use the curvature bench console (see Expedition `coreStages`). */
  readonly interactables: Interactable[] = [
    {
      id: 'core-console',
      radius: 3.0,
      distance: () => Math.hypot(this.pos.x, this.pos.z),
      enabled: () => this.host.taskId === 'core-bench' || this.host.taskId === 'core-ignite',
      prompt: () => {
        const r = this.results;
        const readout = `L = ${this.L.toFixed(2)} · S³ ${r.s.toFixed(1)}° / H³ ${r.h.toFixed(1)}°`;
        return this.host.taskId === 'core-ignite' ? `启动曲率核心 · ${readout}` : `记录曲率三角 · ${readout}`;
      },
      onInteract: () => {
        const task = this.host.taskId;
        if (task !== 'core-bench' && task !== 'core-ignite') return;
        this.compute(); // measure right now, not on the 20-frame refresh
        const r = this.results;
        const payload = {
          L: Number(this.L.toFixed(2)),
          sumE: Number(r.e.toFixed(3)),
          sumS: Number(r.s.toFixed(3)),
          sumH: Number(r.h.toFixed(3)),
        };
        this.host.submit({ type: task, ...payload });
      },
    },
    {
      id: 'gate',
      radius: 3.6,
      distance: () => Math.hypot(this.pos.x, this.pos.z - 8.2),
      prompt: () => (this.host.isCursorMode() ? '点击画面重新锁定视角 · 或按 C' : '返回枢纽 · THE NEXUS'),
      onInteract: () => {
        if (!this.host.isCursorMode()) this.host.gotoArea('nexus');
      },
    },
  ];

  constructor(private readonly host: WorldHost) {
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / Math.max(1, window.innerHeight), 0.06, 70);
    this.camera.rotation.order = 'YXZ';
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const scene = this.scene;
    scene.background = new THREE.Color(0x080809);
    scene.fog = new THREE.Fog(0x080809, 14, 34);
    progress(0.15, '布置实验厅…');

    const floorTex = makeFloorTexture({ base: '#63666e', line: 'rgba(14,15,18,0.6)', cells: 4 });
    floorTex.repeat.set(10, 10);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ map: floorTex, color: 0x9b9ea6, roughness: 0.85, metalness: 0.12 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1f2026, roughness: 0.9, metalness: 0.08 });
    const H = 11;
    const R = 14;
    for (const [x, z, w, d] of [
      [0, -R, R * 2, 0.5],
      [0, R, R * 2, 0.5],
      [-R, 0, 0.5, R * 2],
      [R, 0, 0.5, R * 2],
    ]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
      wall.position.set(x, H / 2, z);
      wall.receiveShadow = true;
      scene.add(wall);
    }

    progress(0.45, '安放校准台…');
    // central console pedestal
    const dark = new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.45, metalness: 0.55 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 0.95, 48), dark);
    pedestal.position.set(0, 0.475, 0);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.92, 0.05, 48),
      new THREE.MeshStandardMaterial({ color: 0xe9e7e2, roughness: 0.3, metalness: 0.2, emissive: 0x3a3a3a, emissiveIntensity: 0.4 }),
    );
    top.position.set(0, 0.97, 0);
    scene.add(top);

    // three curvature monoliths around the console
    const monoColors = [0xe2a95a, 0xe8e6e1, 0x74b5ff]; // H^3, E^3, S^3
    const glyphs = ['H³', 'E³', 'S³'];
    const sub = ['K = −1', 'K = 0', 'K = +1'];
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3 - Math.PI / 2;
      const bx = Math.cos(a) * 3.1;
      const bz = Math.sin(a) * 3.1;
      const facing = Math.atan2(-bx, -bz);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.6, 0.22), new THREE.MeshStandardMaterial({ color: 0xd6d3cb, roughness: 0.85, metalness: 0.05 }));
      slab.position.set(bx, 1.3, bz);
      slab.rotation.y = facing;
      slab.castShadow = true;
      scene.add(slab);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.24), new THREE.MeshBasicMaterial({ color: monoColors[i], toneMapped: false }));
      strip.position.copy(slab.position);
      strip.rotation.copy(slab.rotation);
      scene.add(strip);
      const tex = makeGlyphTexture(glyphs[i], '#' + monoColors[i].toString(16).padStart(6, '0'), sub[i]);
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
      );
      plate.position.set(bx, 3.45, bz);
      plate.rotation.y = facing;
      scene.add(plate);
    }
    // slowly rotating thin ring above the console
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.02, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xc9ced6, toneMapped: false, transparent: true, opacity: 0.7 }),
    );
    this.ring.position.set(0, 3.0, 0);
    this.scene.add(this.ring);

    // return plinth near spawn
    const ret = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.28, 32), dark);
    ret.position.set(0, 0.14, 10.0);
    scene.add(ret);
    const retRing = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.02, 8, 40), new THREE.MeshBasicMaterial({ color: 0xe8e6e1, toneMapped: false }));
    retRing.rotation.x = Math.PI / 2;
    retRing.position.set(0, 0.29, 10.0);
    scene.add(retRing);

    progress(0.7, '布置灯光…');
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    scene.add(new THREE.HemisphereLight(0xe4e8f4, 0x16171c, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(6, 16, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -14;
    key.shadow.camera.right = 14;
    key.shadow.camera.top = 14;
    key.shadow.camera.bottom = -14;
    scene.add(key);
    const spot = new THREE.PointLight(0xffffff, 20, 12, 2);
    spot.position.set(0, 3.2, 0);
    scene.add(spot);

    this.bindPanel();
    this.compute();
    progress(1, '完成');
  }

  private bindPanel(): void {
    const panel = this.host.panel;
    panel.innerHTML = `
      <h4>曲率核心 · 三重校准台</h4>
      <div class="sub">取两条互相垂直、长度同为 L 的测地线作为直角边，连接两端点得到测地三角形。<br/>走到中央圆台旁操作 L：让球面盈余与双曲亏损同时越过核心阈值。按 <b>C</b> 可释放鼠标。</div>
      <div class="ctl"><label>边长 L</label><input id="uk-L" type="range" min="0.3" max="2.6" step="0.05" value="1.2" /><output id="uk-L-o">1.20</output></div>
      <div class="readout" id="uk-readout"></div>
      <div class="note">三条测地边与内角和由 E³、S³、H³ 三个真实引擎实时计算；读数随 L 连续变化。</div>
    `;
    this.slider = panel.querySelector<HTMLInputElement>('#uk-L');
    this.out = panel.querySelector<HTMLOutputElement>('#uk-L-o');
    this.readout = panel.querySelector<HTMLElement>('#uk-readout');
    this.slider?.addEventListener('input', () => {
      this.L = Number(this.slider!.value);
      if (this.out) this.out.textContent = this.L.toFixed(2);
      this.compute();
    });
  }

  /** Real geodesic right triangles with both legs = L in each engine. */
  private compute(): void {
    const L = this.L;
    // Hyperbolic: base at the hyperboloid origin, legs along e1 and e2
    const ho = this.hyper.origin();
    const hp1 = this.hyper.exp(ho, [0, 1, 0, 0], L);
    const hp2 = this.hyper.exp(ho, [0, 0, 1, 0], L);
    const hAng = this.hyper.triangleAngles(ho, hp1, hp2);
    const hSum = hAng.sum;
    // Spherical: base at the north pole, legs along e1 and e2
    const sp0 = this.sphere.northPole();
    const sp1 = this.sphere.exp(sp0, [1, 0, 0, 0], L);
    const sp2 = this.sphere.exp(sp0, [0, 1, 0, 0], L);
    const sAng = this.sphere.triangleAngles(sp0, sp1, sp2);
    const sSum = sAng.sum;
    // Euclidean: the same construction gives exactly 180°
    const eo: [number, number, number] = [0, 0, 0];
    const e1: [number, number, number] = [L, 0, 0];
    const e2: [number, number, number] = [0, L, 0];
    const eAng = this.euclid.triangleAngles(eo, e1, e2);
    this.results = {
      e: eAng.sum * DEG,
      s: sSum * DEG,
      h: hSum * DEG,
      sArea: sSum - Math.PI,
      hArea: Math.PI - hSum,
    };
    if (this.readout) {
      const r = this.results;
      this.readout.innerHTML =
        `L = ${L.toFixed(2)} R · 直角边正交<br/>` +
        `<span class="dim">E³</span>  内角和 ${r.e.toFixed(2)}° · 面积亏损 0.000<br/>` +
        `<span class="dim">S³</span>  内角和 ${r.s.toFixed(2)}° · 盈余 +${(r.s - 180).toFixed(2)}° · 面积 ${r.sArea.toFixed(4)} R²<br/>` +
        `<span class="dim">H³</span>  内角和 ${r.h.toFixed(2)}° · 亏损 −${(180 - r.h).toFixed(2)}° · 面积 ${r.hArea.toFixed(4)} R²`;
    }
  }

  onEnter(): void {
    this.panelVisible = false;
    this.host.setPanelOpen(false);
    this.host.discover('unknown-enter', '06 · 曲率核心：三重曲率校准台已在中央圆台亮起');
  }

  private setPanelVisible(open: boolean): void {
    if (open === this.panelVisible) return;
    this.panelVisible = open;
    this.host.setPanelOpen(open);
  }

  update(dt: number, input: InputSnapshot, look: LookDelta, _actions: Actions, time: number): FrameOutput {
    const cursor = this.host.isCursorMode();
    if (this.host.wasPressed('KeyC')) this.host.toggleCursor();
    if (!cursor) {
      this.yaw -= look.dx * 1.05;
      this.pitch = clamp(this.pitch - look.dy * 1.0, -1.1, 1.1);
    }
    this.frameCount++;
    if (this.frameCount % 20 === 0) this.compute();
    if (this.ring) this.ring.rotation.z = time * 0.25;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwd: [number, number] = [-sinY, -cosY];
    const right: [number, number] = [cosY, -sinY];
    const speed = input.run ? 5.2 : 2.9;
    const wish = new THREE.Vector3(fwd[0] * input.forward + right[0] * input.strafe, 0, fwd[1] * input.forward + right[1] * input.strafe);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);
    this.vel.lerp(wish, 1 - Math.exp(-dt * 9));
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = clamp(this.pos.x, -12.2, 12.2);
    this.pos.z = clamp(this.pos.z, -12.2, 11.0);
    for (const [cx, cz, rr] of [
      [0, 0, 2.0],
      [0, 10.0, 0.95],
    ]) {
      const dx = this.pos.x - cx;
      const dz = this.pos.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < rr && d > 1e-4) {
        this.pos.x = cx + (dx / d) * rr;
        this.pos.z = cz + (dz / d) * rr;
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

    // The calibration console appears beside the central plinth.
    this.setPanelVisible(Math.hypot(this.pos.x, this.pos.z) < 5.4 && !this.host.isObserving());

    // the return gate and the core console are Interactables (App routes E through them)
    this.promptText = null;

    const r = this.results;
    const observation: ObservationData = {
      areaName: '06 · THE UNKNOWN · 未知之境',
      geometryLabel: this.info.geometryLabel,
      status: this.info.status,
      curvature: 'K ∈ {−1, 0, +1} · 三模型对照',
      model: this.info.model,
      formula:
        `E³：内角和 ≡ π（180°），面积 = 0 亏损\n` +
        `S³：内角和 = π + Area/R²（球面盈余），面积 = 内角和 − π\n` +
        `H³：内角和 = π − Area/R²（双曲亏损），面积 = π − 内角和\n` +
        `（Gauss–Bonnet：内角和 − π = ∫K dA）`,
      fields: [
        { label: '当前边长', value: `L = ${this.L.toFixed(2)} R（两条正交测地线腿）`, mono: true },
        { label: 'E³ 内角和', value: `${r.e.toFixed(3)}°（精确 180°，与 L 无关）`, mono: true },
        { label: 'S³ 内角和', value: `${r.s.toFixed(3)}° · 盈余 +${(r.s - 180).toFixed(3)}° · 面积 ${r.sArea.toFixed(4)} R²`, mono: true },
        { label: 'H³ 内角和', value: `${r.h.toFixed(3)}° · 亏损 −${(180 - r.h).toFixed(3)}° · 面积 ${r.hArea.toFixed(4)} R²`, mono: true },
        { label: '计算来源', value: 'EuclideanSpace / SphericalSpace / HyperbolicSpace 三个引擎的 triangleAngles() 实时计算' },
        { label: '核心条件', value: 'S³ 内角和 ≥ 260° 且 H³ 内角和 ≤ 137°（E³ 恒为 180°）；达标后先记录、再启动曲率核心' },
      ],
      target: null,
    };
    return { observation, prompt: this.promptText };
  }

  capturePose(): PlayerPose {
    return { position: this.pos.toArray(), yaw: this.yaw, pitch: this.pitch, extra: { length: this.L } };
  }

  restorePose(pose: PlayerPose): void {
    if (pose.position[1] !== EYE) return;
    this.pos.fromArray(pose.position);
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
    if (typeof pose.extra?.length === 'number') {
      this.L = clamp(pose.extra.length, 0.3, 2.6);
      if (this.slider) this.slider.value = String(this.L);
      if (this.out) this.out.textContent = this.L.toFixed(2);
      this.compute();
    }
  }

  debugPose(): Record<string, number | string> {
    return {
      area: 'unknown',
      x: this.pos.x,
      z: this.pos.z,
      yaw: this.yaw,
      L: this.L,
      sumE: this.results.e,
      sumS: this.results.s,
      sumH: this.results.h,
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
    this.readout = null;
    this.slider = null;
    this.out = null;
    this.ring = null;
  }
}
