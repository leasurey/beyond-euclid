import * as THREE from 'three';
import { SphericalSpace, buildSixHundredCell, tetrahedralTriangle } from '../geometry/SphericalSpace';
import {
  add4,
  det4rows,
  mdot,
  mulMat3Vec,
  mulMat4Vec,
  norm3,
  norm4,
  scale4,
  len3,
  len4,
  type Mat3,
  type Mat4,
  type Vec3,
  type Vec4,
} from '../geometry/linalg';
import { disposeScene } from '../core/dispose';
import { MeshBuilder, addBox, mixRgb, s3Placer, type RGB } from '../core/MeshBuilder';
import { createSpaceBasicMaterial, createSpaceStandardMaterial, createSpaceUniforms, setSpaceView, type SpaceUniforms } from '../core/SpaceMaterial';
import type { Actions, FrameOutput, InputSnapshot, LookDelta, ObservationData } from '../core/types';
import { AREAS } from './areas';
import type { World, WorldHost } from './World';

interface Target {
  id: string;
  name: string;
  point: Vec4;
  note: string;
  discovery?: { id: string; title: string; radius: number };
  discovered?: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const mat3Of = (m: Mat4): Mat3 => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
const LIGHT: Vec3 = norm3([0.36, 0.78, 0.42]);
const RIM: Vec3 = norm3([-0.5, -0.32, -0.8]);

/**
 * 02 THE RETURN — three-dimensional sphere S^3 (K = +1, R = 1).
 *
 * S^3 = {x ∈ R^4 : |x| = 1}; distance is the angle arccos<x,y>. Every geodesic
 * is a great circle, closed with length 2πR, so walking straight long enough
 * returns to the start with the same heading. Display: stereographic chart
 * from the antipode (conformal), with the world rotated so that the chart pole
 * falls into a gap of the 600-cell lattice and no stored vertex reaches ∞.
 * Rendering: SO(4) view rotation per frame in the vertex shader; the camera is
 * fixed at the chart origin.
 */
export class SphericalWorld implements World {
  readonly info = AREAS.return;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private S = new SphericalSpace(1);
  private uniforms: SpaceUniforms = createSpaceUniforms('spherical');

  private p: Vec4 = [0, 0, 1, 0];
  private f: Vec4 = [0, 0, 0, -1];
  private u: Vec4 = [0, 1, 0, 0];
  private r: Vec4 = [1, 0, 0, 0];
  private spawn: Vec4 = [0, 0, 1, 0];
  private pitch = 0;
  private velF = 0;
  private velS = 0;
  private travel = 0;
  private stepDist = 0;
  private bobPhase = 0;
  private targets: Target[] = [];
  private target: Target | null = null;
  private observing = false;
  private overlayGeo: THREE.Mesh | null = null;
  private overlayMarker: THREE.Mesh | null = null;
  private sun: THREE.DirectionalLight | null = null;
  private rim: THREE.DirectionalLight | null = null;
  private promptText: string | null = null;
  private loopDiscovered = false;
  private gateDiscovered = false;
  private travelDir = 0;
  private tri = { sum: 0, area: 0 };

  constructor(private readonly host: WorldHost) {
    this.camera = new THREE.PerspectiveCamera(80, window.innerWidth / Math.max(1, window.innerHeight), 0.015, 40);
    this.scene.background = new THREE.Color(0x06090f);
    this.scene.fog = new THREE.Fog(0x06090f, 1.95, 3.02);
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const S = this.S;
    const scene = this.scene;
    const Q = this.choiceFrame();
    const qv = (v: Vec4): Vec4 => mulMat4Vec(Q, v);
    const e2: Vec4 = [0, 1, 0, 0];
    const e3: Vec4 = [0, 0, 1, 0];
    const e4: Vec4 = [0, 0, 0, 1];
    // spawn = Q e4 (a rotated 600-cell vertex), forward = -Q e3
    this.spawn = norm4(qv(e4));
    this.p = this.spawn;
    this.f = norm4(qv([-e3[0], -e3[1], -e3[2], -e3[3]]));
    this.u = norm4(qv(e2));
    this.r = norm4(S.rightVector(this.spawn, this.f, this.u));
    this.pitch = 0;
    this.travel = 0;
    this.velF = 0;
    this.velS = 0;
    this.loopDiscovered = false;
    this.gateDiscovered = false;

    progress(0.12, '构造 600-cell（120 顶点 / 720 棱）…');
    const cell = buildSixHundredCell();
    const verts = cell.vertices.map((v) => norm4(qv(v)));
    progress(0.36, '沿 600-cell 棱绘制大圆弧管道…');
    const near: RGB = [0.82, 0.92, 1.0];
    const far: RGB = [0.22, 0.38, 0.78];
    const coarse = this.host.lowDetail();
    const seg = coarse ? 5 : 6;
    const sides = coarse ? 3 : 4;
    const mb = new MeshBuilder();
    const chartOf = (q: Vec4): Vec3 => S.project(q);
    const chartRadius = (u: Vec3, rho: number): number => (rho * (1 + len3(u) * len3(u))) / 2;
    for (const [ia, ib] of cell.edges) {
      // leave a clearing around the spawn vertex: no lattice edge starts inside the observer's eye
      if (S.distance(verts[ia], this.spawn) < 0.02 || S.distance(verts[ib], this.spawn) < 0.02) continue;
      const geo = S.geodesic(verts[ia], verts[ib]);
      const pts: Vec3[] = [];
      for (let k = 0; k <= seg; k++) pts.push(chartOf(geo.at((geo.length * k) / seg)));
      const dA = S.distance(geo.start, this.spawn);
      const dB = S.distance(geo.end, this.spawn);
      mb.tube(
        pts,
        (k) => chartRadius(pts[k], 0.03),
        sides,
        mixRgb(near, far, dA / Math.PI),
        mixRgb(near, far, dB / Math.PI),
      );
    }
    scene.add(
      new THREE.Mesh(
        mb.build(),
        createSpaceStandardMaterial(this.uniforms, {
          vertexColors: true,
          roughness: 0.42,
          metalness: 0.3,
          emissive: 0x0a1226,
          emissiveIntensity: 0.8,
        }),
      ),
    );

    progress(0.6, '安放 600-cell 顶点…');
    const mbNodes = new MeshBuilder();
    for (const v of verts) {
      if (S.distance(v, this.spawn) < 0.05) continue;
      const u = chartOf(v);
      const r = len3(u);
      if (!Number.isFinite(r) || r > 6) continue;
      const d = S.distance(v, this.spawn);
      mbNodes.octa(u, Math.max(chartRadius(u, 0.062), 0.0008), mixRgb([0.92, 0.96, 1.0], [0.4, 0.5, 0.85], d / Math.PI));
    }
    scene.add(new THREE.Mesh(mbNodes.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: true })));

    /* ---------------- route: the closed geodesic through the spawn ---------------- */
    progress(0.7, '铺设闭合测地线（大圆）与里程环…');
    const pathPoint = (s: number): Vec4 => norm4(add4(scale4(this.spawn, Math.cos(s)), scale4(this.f, Math.sin(s))));
    const mbRoute = new MeshBuilder();
    const routePts: Vec3[] = [];
    const routeN = coarse ? 120 : 180;
    for (let k = 0; k <= routeN; k++) {
      const q = pathPoint((2 * Math.PI * k) / routeN);
      const u = chartOf(q);
      if (!Number.isFinite(u[0]) || len3(u) > 200) continue;
      routePts.push(u);
    }
    mbRoute.tube(
      routePts,
      (k) => chartRadius(routePts[k], 0.011),
      4,
      [0.55, 0.82, 1.0],
      [0.55, 0.82, 1.0],
    );
    const routeMesh = new THREE.Mesh(
      mbRoute.build(),
      createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.6 }),
    );
    scene.add(routeMesh);

    // milestone rings at s = π/2, 3π/2 (finite chart positions) and glow nodes at 2π
    const ringColors: RGB[] = [
      [0.62, 0.85, 1.0],
      [0.74, 0.64, 1.0],
      [1.0, 0.78, 0.46],
    ];
    const mbRings = new MeshBuilder();
    const milestoneS = [Math.PI / 2, (3 * Math.PI) / 2];
    for (let mi = 0; mi < milestoneS.length; mi++) {
      const s0 = milestoneS[mi];
      const center = pathPoint(s0);
      const tangent = norm4(add4(scale4(this.spawn, -Math.sin(s0)), scale4(this.f, Math.cos(s0))));
      const rAt = norm4(S.transportVector(this.r, this.spawn, center));
      const uAt = norm4(S.transportVector(this.u, this.spawn, center));
      void tangent;
      const ringR = 0.3;
      const pts: Vec3[] = [];
      for (let k = 0; k <= 40; k++) {
        const a = (2 * Math.PI * k) / 40;
        const q = add4(
          scale4(center, Math.cos(ringR)),
          scale4(add4(scale4(rAt, Math.cos(a)), scale4(uAt, Math.sin(a))), Math.sin(ringR)),
        );
        pts.push(chartOf(q));
      }
      mbRings.tube(
        pts,
        (k) => chartRadius(pts[k], 0.026),
        5,
        ringColors[mi],
        ringColors[mi],
      );
      for (let k = 0; k < 4; k++) {
        const a = (2 * Math.PI * k) / 4;
        const q = add4(
          scale4(center, Math.cos(ringR)),
          scale4(add4(scale4(rAt, Math.cos(a)), scale4(uAt, Math.sin(a))), Math.sin(ringR)),
        );
        const u = chartOf(q);
        mbRings.octa(u, Math.max(chartRadius(u, 0.07), 0.001), ringColors[mi]);
      }
    }
    scene.add(new THREE.Mesh(mbRings.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false })));

    /* ---------------- spawn gate ring ---------------- */
    const mbGate = new MeshBuilder();
    const gateR = 0.24;
    const gatePts: Vec3[] = [];
    for (let k = 0; k <= 48; k++) {
      const a = (2 * Math.PI * k) / 48;
      const q = add4(
        scale4(this.spawn, Math.cos(gateR)),
        scale4(add4(scale4(this.r, Math.cos(a)), scale4(this.u, Math.sin(a))), Math.sin(gateR)),
      );
      gatePts.push(chartOf(q));
    }
    mbGate.tube(
      gatePts,
      (k) => chartRadius(gatePts[k], 0.022),
      5,
      [0.85, 0.95, 1.0],
      [0.85, 0.95, 1.0],
    );
    scene.add(new THREE.Mesh(mbGate.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.9 })));

    /* ---------------- decor: six small pillars around spawn ---------------- */
    const mbDecor = new MeshBuilder();
    const mbCore = new MeshBuilder();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 6;
      const base = add4(
        scale4(this.spawn, Math.cos(0.62)),
        scale4(add4(scale4(this.r, Math.cos(a)), scale4(this.u, Math.sin(a))), Math.sin(0.62)),
      );
      const baseChart = chartOf(base);
      const place = s3Placer(S, baseChart);
      addBox(mbDecor, place, baseChart, 0.2, 1.35, 0.2, [0.72, 0.76, 0.82]);
      addBox(mbCore, place, baseChart, 0.05, 1.05, 0.215, [0.5, 0.78, 1.0]);
    }
    scene.add(new THREE.Mesh(mbDecor.build(), createSpaceStandardMaterial(this.uniforms, { vertexColors: true, roughness: 0.6, metalness: 0.2 })));
    scene.add(new THREE.Mesh(mbCore.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.9 })));

    /* ---------------- spherical triangle (orthogonal vertices) ---------------- */
    progress(0.82, '绘制球面三角（内角和 270°）…');
    const [t0, t1, t2] = tetrahedralTriangle().map((v) => norm4(qv(v)));
    const triAngles = S.triangleAngles(t0, t1, t2);
    this.tri = { sum: (triAngles.sum * 180) / Math.PI, area: S.triangleArea(t0, t1, t2) };
    const mbTri = new MeshBuilder();
    const triPairs: [Vec4, Vec4][] = [
      [t0, t1],
      [t1, t2],
      [t2, t0],
    ];
    for (const [a, b] of triPairs) {
      const geo = S.geodesic(a, b);
      const pts: Vec3[] = [];
      for (let k = 0; k <= 12; k++) pts.push(chartOf(geo.at((geo.length * k) / 12)));
      mbTri.tube(
        pts,
        (k) => chartRadius(pts[k], 0.04),
        5,
        [1.0, 0.8, 0.5],
        [1.0, 0.8, 0.5],
      );
    }
    for (const v of [t0, t1, t2]) {
      const u = chartOf(v);
      mbTri.octa(u, Math.max(chartRadius(u, 0.085), 0.0012), [1.0, 0.86, 0.6]);
    }
    scene.add(new THREE.Mesh(mbTri.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false })));

    /* ---------------- targets ---------------- */
    const triCentroid = norm4(add4(add4(t0, t1), t2));
    this.targets = [
      { id: 'gate', name: '出发点 · 环门', point: this.spawn, note: 'S³ 上的一点（600-cell 顶点）· 返回枢纽的门户' },
      {
        id: 'route1',
        name: '路标 · s = π/2',
        point: pathPoint(Math.PI / 2),
        note: '沿初始大圆走过四分之一周长（≈ 1.5708）',
        discovery: { id: 'return-route1', title: '02 · 四分之一周：s = π/2，前方仍有 3π/2 才能回到原点', radius: 0.35 },
      },
      {
        id: 'route2',
        name: '路标 · s = π（最远处）',
        point: pathPoint(Math.PI),
        note: '出发点的对极点：S³ 上离起点最远的位置，距离恰为 πR',
        discovery: { id: 'return-route2', title: '02 · 对极点：距离起点恰好 π（球面上最远的点）', radius: 0.4 },
      },
      {
        id: 'route3',
        name: '路标 · s = 3π/2',
        point: pathPoint((3 * Math.PI) / 2),
        note: '沿初始大圆走过四分之三周长（≈ 4.7124）',
        discovery: { id: 'return-route3', title: '02 · 四分之三周：s = 3π/2，再走 π/2 就回到原点', radius: 0.35 },
      },
      {
        id: 'triangle',
        name: '球面三角（正交顶点）',
        point: triCentroid,
        note: '三个两两正交的单位向量张成的球面三角形：三角皆 90°，内角和 270°',
        discovery: { id: 'return-triangle', title: '02 · 球面三角：内角和 270°，面积 = 内角和 − π = π/2 R²', radius: 0.34 },
      },
    ];

    // observation-mode overlay (already in view-chart coordinates: camera is fixed at the origin)
    this.overlayGeo = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xffd08a, toneMapped: false, fog: false, transparent: true, opacity: 0.98 }),
    );
    this.overlayGeo.frustumCulled = false;
    this.overlayGeo.visible = false;
    scene.add(this.overlayGeo);
    this.overlayMarker = new THREE.Mesh(
      new THREE.OctahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd08a, toneMapped: false, fog: false, transparent: true, opacity: 0.95 }),
    );
    this.overlayMarker.visible = false;
    this.overlayMarker.frustumCulled = false;
    scene.add(this.overlayMarker);

    progress(0.92, '布置球面光照…');
    scene.add(new THREE.HemisphereLight(0xdce8ff, 0x0b1020, 1.1));
    this.sun = new THREE.DirectionalLight(0xf6f8ff, 2.7);
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.rim = new THREE.DirectionalLight(0x7d6bff, 1.1);
    scene.add(this.rim);
    scene.add(this.rim.target);
    scene.add(new THREE.AmbientLight(0x1b2340, 0.7));
    progress(1, '进入球面空间');
  }

  /**
   * SO(4) rotation Q whose 4th row is the gap direction ψ' = (1,1,1,0)/√3.
   * After applying Q to the lattice, the stereographic pole [0,0,0,-1] lies in a
   * gap of the 600-cell (closest vertex 20.9° away), so every stored vertex has
   * a finite chart coordinate (|u| ≤ 5.43). The spawn Q·e4 is still a vertex.
   */
  private choiceFrame(): Mat4 {
    const s3 = 1 / Math.sqrt(3);
    const row4: Vec4 = [s3, s3, s3, 0];
    const r1: Vec4 = [1 / Math.SQRT2, -1 / Math.SQRT2, 0, 0];
    const r2: Vec4 = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6), 0];
    const r3: Vec4 = [0, 0, 0, 1];
    let rows: Vec4[] = [r1, r2, r3, row4];
    if (det4rows(rows) < 0) {
      rows = [r1, [-r2[0], -r2[1], -r2[2], -r2[3]], r3, row4];
    }
    // mat4FromRows takes rows; build directly here to avoid an extra import cycle.
    const m: Mat4 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[c * 4 + r] = rows[r][c];
    return m;
  }

  onEnter(): void {
    this.host.discover('return-enter', '02 · 归返之境：已进入三维球面空间 S³（K = +1）');
  }

  private selectTarget(): Target | null {
    const S = this.S;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const fwd = add4(scale4(this.f, cp), scale4(this.u, sp));
    let aligned: Target | null = null;
    let alignedAng = 1.35;
    let nearest: Target | null = null;
    let nearestD = Infinity;
    for (const t of this.targets) {
      const d = S.distance(this.p, t.point);
      if (d < 0.05) continue;
      if (d < nearestD) {
        nearestD = d;
        nearest = t;
      }
      const lg = S.log(this.p, t.point);
      const ang = Math.acos(clamp(mdot(lg.direction, fwd), -1, 1));
      if (ang < alignedAng) {
        alignedAng = ang;
        aligned = t;
      }
    }
    return aligned ?? nearest;
  }

  /** Build the observation geodesic and marker directly in view-chart coordinates. */
  private rebuildOverlay(R: Mat4, tgt: Target): void {
    const S = this.S;
    const geo = S.geodesic(this.p, tgt.point);
    const seg = 36;
    const mb = new MeshBuilder();
    const pts: Vec3[] = [];
    for (let k = 0; k <= seg; k++) {
      const q = mulMat4Vec(R, geo.at((geo.length * k) / seg));
      const u = S.project(q);
      pts.push(u);
    }
    // chart radius grows as (1 + r^2) / 2 toward the antipode; clip very long tails
    // and skip the first part right at the eye so the guide never covers the view
    const clipped: Vec3[] = [];
    for (const u of pts) {
      const r = len3(u);
      if (!Number.isFinite(r) || r > 7) break;
      if (r < 0.22) continue;
      clipped.push(u);
    }
    if (clipped.length >= 2) {
      mb.tube(
        clipped,
        (k) => Math.max(0.005, (0.013 * (1 + len3(clipped[k]) * len3(clipped[k]))) / 2),
        4,
        [1, 0.82, 0.52],
        [1, 0.82, 0.52],
      );
    }
    const old = this.overlayGeo!.geometry;
    this.overlayGeo!.geometry = mb.build();
    old.dispose();
    this.overlayGeo!.visible = clipped.length >= 2;
    // target marker
    const qm = mulMat4Vec(R, tgt.point);
    const um = S.project(qm);
    const rm = len3(um);
    if (Number.isFinite(rm) && rm < 7) {
      const rad = Math.max(0.012, (0.2 * (1 + rm * rm)) / 2);
      this.overlayMarker!.position.set(um[0], um[1], um[2]);
      this.overlayMarker!.scale.setScalar(rad);
      this.overlayMarker!.visible = true;
    } else {
      this.overlayMarker!.visible = false;
    }
  }

  update(dt: number, input: InputSnapshot, look: LookDelta, actions: Actions, _time: number): FrameOutput {
    const S = this.S;
    const turn = look.dx * 1.1;
    if (Math.abs(turn) > 1e-9) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const nf = add4(scale4(this.f, c), scale4(this.r, s));
      const nr = add4(scale4(this.r, c), scale4(this.f, -s));
      this.f = norm4(nf);
      this.r = norm4(nr);
    }
    this.pitch = clamp(this.pitch - look.dy * 1.0, -1.25, 1.25);

    const speed = input.run ? 3.05 : 1.38;
    const k = 1 - Math.exp(-dt * 8);
    this.velF += (input.forward * speed - this.velF) * k;
    this.velS += (input.strafe * speed - this.velS) * k;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const forward = add4(scale4(this.f, cp), scale4(this.u, sp));
    const stepF = this.velF * dt;
    const stepS = this.velS * dt;
    if (Math.abs(stepF) > 1e-9) {
      const pNew = S.exp(this.p, forward, stepF);
      this.f = norm4(S.transportVector(this.f, this.p, pNew));
      this.u = norm4(S.transportVector(this.u, this.p, pNew));
      this.r = norm4(S.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(stepF);
      if (stepF > 0) this.travelDir = 1;
    }
    if (Math.abs(stepS) > 1e-9) {
      const pNew = S.exp(this.p, this.r, stepS);
      this.f = norm4(S.transportVector(this.f, this.p, pNew));
      this.u = norm4(S.transportVector(this.u, this.p, pNew));
      this.r = norm4(S.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(stepS);
    }
    const speedNow = Math.hypot(this.velF, this.velS);
    if (speedNow > 0.2) {
      this.stepDist += speedNow * dt;
      if (this.stepDist > (input.run ? 1.15 : 0.75)) {
        this.stepDist = 0;
        this.host.footstep(Math.min(1, 0.5 + speedNow / 7));
      }
    }
    this.bobPhase += dt * speedNow * 2.2;

    /* ---- SO(4) view rotation → GPU ---- */
    const up = add4(scale4(this.u, cp), scale4(this.f, -sp));
    const R = S.viewMatrix(this.p, forward, up);
    setSpaceView(this.uniforms, R);
    const Rm = mat3Of(S.isometryRotationAt(R, this.p));
    const ld = mulMat3Vec(Rm, LIGHT);
    const rd = mulMat3Vec(Rm, RIM);
    if (this.sun) this.sun.position.set(ld[0] * 10, ld[1] * 10, ld[2] * 10);
    if (this.rim) this.rim.position.set(rd[0] * 10, rd[1] * 10, rd[2] * 10);

    /* ---- discoveries (all triggered by measured distances) ---- */
    const dSpawn = S.distance(this.p, this.spawn);
    if (!this.gateDiscovered && dSpawn < 0.42) {
      this.gateDiscovered = true;
      this.host.discover('return-gate', '02 · 出发点：S³ 上的一点，恰好是一个 600-cell 顶点');
    }
    for (const t of this.targets) {
      if (!t.discovery || t.discovered) continue;
      if (S.distance(this.p, t.point) < t.discovery.radius) {
        t.discovered = true;
        this.host.discover(t.discovery.id, t.discovery.title);
      }
    }
    if (!this.loopDiscovered && this.travel > 5.6 && dSpawn < 0.3) {
      this.loopDiscovered = true;
      this.host.discover('return-loop', '02 · 闭合测地线：沿大圆走过 2π 后回到出发点，方向与位置完全复原');
      this.host.toast('闭合测地线完成：s = 2π，你回到了出发位置', 'discovery');
    }

    /* ---- target selection & overlays ---- */
    this.observing = this.host.isObserving();
    const prevTarget = this.target;
    this.target = this.selectTarget();
    if (this.observing && this.target) {
      if (this.overlayGeo) {
        // rebuild every frame: the overlay lives in view-chart coordinates
        this.rebuildOverlay(R, this.target);
      }
      if (this.target.discovery && !this.target.discovered && this.target.id === 'gate' && dSpawn < 0.42) {
        this.target.discovered = true;
      }
    } else {
      if (this.overlayGeo) this.overlayGeo.visible = false;
      if (this.overlayMarker) this.overlayMarker.visible = false;
    }
    void prevTarget;

    /* ---- interaction: return gate ---- */
    if (dSpawn < 0.42) {
      this.promptText = '返回枢纽 · THE NEXUS';
      if (actions.interact) this.host.gotoArea('nexus');
    } else {
      this.promptText = null;
    }

    /* ---- readouts ---- */
    const chart = S.project(this.p);
    const cr = len3(chart);
    const mu = S.conformalFactor(chart);
    const normCheck = len4(this.p);
    let targetInfo: ObservationData['target'] = null;
    if (this.target) {
      const d = S.distance(this.p, this.target.point);
      const uq = S.project(mulMat4Vec(R, this.target.point));
      const rq = len3(uq);
      const chartTxt = rq > 1e4 ? '∞（对极点方向在球模型中落到无穷远）' : rq.toFixed(3);
      targetInfo = {
        name: this.target.name,
        distance: `${d.toFixed(3)} 球面单位（R = 1，即圆心角弧度）`,
        note: `${this.target.note}。在球模型中，它偏离视点的表观距离为 ${chartTxt}。`,
      };
    }
    const observation: ObservationData = {
      areaName: '02 · THE RETURN · 归返之境',
      geometryLabel: this.info.geometryLabel,
      status: this.info.status,
      curvature: 'K = +1 / R² = +1',
      model: this.info.model,
      formula:
        `球面：x₁² + x₂² + x₃² + x₄² = 1（ℝ⁴ 中的单位 3-球面）\n` +
        `测地线（大圆）：γ(s) = cos s · p + sin s · v̂ · 长度 = arccos⟨p, q⟩ ≤ π\n` +
        `球极投影（自反极点）：u = (x₁, x₂, x₃)/(1 + x₄) · ds = 2|du|/(1 + |u|²)\n` +
        `半径 r 的测地圆周长 = 2π·sin r（r = π/2 时达最大 2π，之后反而缩小）`,
      fields: [
        { label: '球面坐标', value: `(x₁, x₂, x₃, x₄) = (${this.p.map((v) => v.toFixed(4)).join(', ')})`, mono: true },
        { label: '范数校验', value: `|x| = ${normCheck.toFixed(6)}（应为 1）`, mono: true },
        { label: '球极投影', value: `u = (${chart.map((v) => v.toFixed(4)).join(', ')})  |u| = ${cr.toFixed(4)}`, mono: true },
        { label: '共形因子', value: `μ(u) = 2/(1 + |u|²) = ${mu.toFixed(3)}（图表 1 m = ${mu.toFixed(3)} m 球面长度）`, mono: true },
        { label: '切向量', value: `v̂ = (${forward.map((v) => v.toFixed(4)).join(', ')})`, mono: true },
        { label: '累计行进', value: `s = ${this.travel.toFixed(3)}（沿测地线直行时，s = 2π ≈ 6.2832 即回到出发点${this.travelDir > 0 ? '' : '；倒走同样累积'}）` },
        { label: '测地线', value: '过观察点、沿 v̂ 的大圆；长度 = arccos⟨p, q⟩ ∈ [0, π]' },
        { label: '封闭测地线', value: `当前沿大圆直行回到起点的剩余路程 ≈ ${Math.abs(2 * Math.PI - (dSpawn)) > 0 ? (2 * Math.PI - Math.min(2 * Math.PI, this.travel % (2 * Math.PI))).toFixed(3) : '0.000'}（到起点的球面距离 ${dSpawn.toFixed(3)}）` },
        { label: '600-cell', value: '120 顶点 · 720 棱 · 棱长角 π/5 = 36° · 每顶点 12 棱（{3,3,5}）' },
        { label: '球面三角', value: `内角和 ${this.tri.sum.toFixed(2)}°（欧氏 180°）· 面积 ${this.tri.area.toFixed(4)} R²（内角和 − π）`, mono: true },
      ],
      target: targetInfo,
    };
    return { observation, prompt: this.promptText };
  }

  debugPose(): Record<string, number | string> {
    return {
      area: 'return',
      x1: this.p[0],
      x2: this.p[1],
      x3: this.p[2],
      x4: this.p[3],
      pitch: this.pitch,
      travel: this.travel,
      toSpawn: this.S.distance(this.p, this.spawn),
      target: this.target?.id ?? 'none',
      loop: this.loopDiscovered ? 1 : 0,
    };
  }

  debugSetLook(yaw: number, pitch: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const nf = add4(scale4(this.f, c), scale4(this.r, s));
    const nr = add4(scale4(this.r, c), scale4(this.f, -s));
    this.f = norm4(nf);
    this.r = norm4(nr);
    this.pitch = pitch;
  }

  debugTeleport(forward: number, right: number): void {
    if (Math.abs(forward) > 1e-9) {
      const pNew = this.S.exp(this.p, this.f, forward);
      this.f = norm4(this.S.transportVector(this.f, this.p, pNew));
      this.u = norm4(this.S.transportVector(this.u, this.p, pNew));
      this.r = norm4(this.S.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(forward);
    }
    if (Math.abs(right) > 1e-9) {
      const pNew = this.S.exp(this.p, this.r, right);
      this.f = norm4(this.S.transportVector(this.f, this.p, pNew));
      this.u = norm4(this.S.transportVector(this.u, this.p, pNew));
      this.r = norm4(this.S.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(right);
    }
  }

  dispose(): void {
    if (this.overlayGeo) {
      this.overlayGeo.geometry.dispose();
      this.overlayGeo = null;
    }
    if (this.overlayMarker) {
      this.overlayMarker.geometry.dispose();
      this.overlayMarker = null;
    }
    disposeScene(this.scene);
    this.scene.clear();
  }
}
