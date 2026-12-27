import * as THREE from 'three';
import type { Interactable, PlayerPose } from '../game/types';
import { rangeCheck, RELAY_ALIGNMENT, relayCheck, SIGNAL_NAMES } from '../game/Survey';
import { surveyBearing } from '../geometry/SurveyRoute';
import { directionText, SurveyInstrument } from './SurveyInstrument';
import { readFrame } from './frames';
import { HyperbolicSpace, buildOrder5CubicHoneycomb, cubeCenterOrbit } from '../geometry/HyperbolicSpace';
import {
  add4,
  identity4,
  mdot,
  mulMat4,
  mulMat4Vec,
  mnorm4,
  norm3,
  scale4,
  len3,
  type Mat4,
  type Vec3,
  type Vec4,
} from '../geometry/linalg';
import { disposeScene } from '../core/dispose';
import { MeshBuilder, addBox, h3Placer, mixRgb, type RGB } from '../core/MeshBuilder';
import { TubeBuffer } from '../core/TubeBuffer';
import { createSpaceBasicMaterial, createSpaceStandardMaterial, createSpaceUniforms, setSpaceView, type SpaceUniforms } from '../core/SpaceMaterial';
import type { Actions, FrameOutput, InputSnapshot, LookDelta, ObservationData, ResonanceCue } from '../core/types';
import { AREAS } from './areas';
import type { World, WorldHost } from './World';

interface Landmark {
  id: string;
  name: string;
  /** Position in the original world chart (mapped to the live chart through worldT). */
  point: Vec4;
  discoverRadius: number;
  discoveryTitle: string;
  note: string;
  marker?: THREE.Mesh;
  discovered?: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Inverse of a Lorentz isometry: M^{-1} = η Mᵀ η with η = diag(−1, 1, 1, 1). */
const lorentzInverse = (m: Mat4): Mat4 => {
  const out: number[] = new Array<number>(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const signR = r === 0 ? -1 : 1;
      const signC = c === 0 ? -1 : 1;
      out[r * 4 + c] = signR * m[c * 4 + r] * signC;
    }
  }
  return out as Mat4;
};

const WORLD_LIGHT: Vec3 = norm3([0.34, 0.8, 0.42]);
const WORLD_RIM: Vec3 = norm3([-0.55, -0.3, -0.78]);
/** Rings of the live geodesic guide (37 samples, 4 sides): fixed capacity for TubeBuffer. */
const GEO_RINGS = 37;

const RING_RADIUS = 1.15;
/** Geodesic-beam exhibit: two rays leave the ground below the spawn point with a 20° angle. */
const BEAM_HALF_ANGLE = (10 * Math.PI) / 180;
const BEAM_RADII = [1, 2, 3];
const BEAM_MAX_R = 3;
/** View-only observation window: intrinsic size and distance from the spawn chart point, remote eye distance. */
const WIN_DIST = 2.15;
const WIN_WIDTH = 1.35;
const WIN_HEIGHT = 0.9;
const REMOTE_DIST = 4.6;

/**
 * 01 THE EXPANDING — three-dimensional hyperbolic space H^3 (K = -1, R = 1).
 *
 * Mathematics: hyperboloid model ℍ³ ⊂ ℝ³·¹ (Minkowski signature (−,+,+,+)).
 * Display: Poincaré ball chart, which is conformal (angles are exact) and maps
 * geodesics to circular arcs meeting the boundary at right angles.
 * Rendering: every frame the observer's Lorentz isometry g = R·B_p^{-1} is sent
 * to the vertex shader; the camera is fixed at the ball centre (identity
 * matrices). Primary rays through the centre are exact geodesics; the tangent
 * frame at the centre gives exact screen directions. Lighting is computed in
 * the chart (conformal, not isometric), which is an approximation disclosed in
 * docs/MATH.md: distances, incidence and directions are exact.
 */
export class HyperbolicWorld implements World {
  readonly info = AREAS.expanding;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private H = new HyperbolicSpace(1);
  private uniforms: SpaceUniforms = createSpaceUniforms('hyperbolic');
  /** View-only isometry (U = g): for geometry already expressed in the live chart (geodesic guide). */
  private viewUniforms: SpaceUniforms = createSpaceUniforms('hyperbolic');

  private p: Vec4 = [1, 0, 0, 0];
  private f: Vec4 = [0, 1, 0, 0];
  private u: Vec4 = [0, 0, 1, 0];
  private r: Vec4 = [0, 0, 0, 1];
  private pitch = 0;
  private velF = 0;
  private velS = 0;
  private travel = 0;
  private stepDist = 0;
  private bobPhase = 0;

  private landmarks: Landmark[] = [];
  private target: Landmark | null = null;
  private observing = false;
  private geoMesh: THREE.Mesh | null = null;
  private geoDirty = true;
  private lastGeoP: Vec4 = [0, 0, 0, 0];
  private lastGeoQ: Vec4 = [0, 0, 0, 0];
  // Fixed-topology tube for the live geodesic guide: ring positions are rewritten in place
  // (no BufferGeometry allocation per frame). See core/TubeBuffer.
  private geoTube: TubeBuffer | null = null;
  private geoPoints: Vec3[] = [];
  private geoUpdates = 0;
  /** World-space beacon at the true geodesic midpoint of 碑·壹 and 碑·贰 (shown during the echo puzzle). */
  private echoCue: THREE.Mesh | null = null;
  private echoCueMat: THREE.MeshBasicMaterial | null = null;
  /** Geodesic-beam exhibit data (start point and its two ray directions, world chart). */
  private beam: { start: Vec4; dirA: Vec4; dirB: Vec4 } | null = null;
  /** Observation window: screen quad, remote view isometry (world chart), ping-pong render targets. */
  private obsWindow: THREE.Mesh | null = null;
  private obsCenter4: Vec4 | null = null;
  private obsRemoteView: Mat4 | null = null;
  private obsRT: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  private obsFlip = 0;
  private obsFrames = 0;
  private obsTick = 0;
  private sun: THREE.DirectionalLight | null = null;
  private rim: THREE.DirectionalLight | null = null;
  private measurement = { type: 'measure', gate: 0, beacon: 0, alignment: 0, facing: 0 };
  private survey?: SurveyInstrument;
  private turnHint = '';
  readonly interactables: Interactable[] = [
    {
      id: 'gate', radius: 1.45, distance: () => this.measurement.gate,
      enabled: () => {
        if (this.host.campaign) return this.host.taskId === 'report' || !this.host.taskId;
        return !['sample', 'relay', 'range'].includes(this.host.taskId ?? '') || this.measurement.gate < 0.4;
      },
      prompt: () => '返回枢纽 · THE NEXUS', onInteract: () => this.host.gotoArea('nexus'),
    },
    {
      id: 'survey', radius: Infinity, distance: () => this.measurement.gate,
      // During report the return gate must remain the actionable focus. The
      // survey guide is an infinite-radius helper and would otherwise shadow
      // the gate even when the observer is close enough to leave the area.
      enabled: () => !!this.survey?.prompt && ['triangulate', 'bridge', 'calibrate'].includes(this.host.taskId ?? ''),
      prompt: () => this.survey!.prompt,
      onInteract: () => this.survey!.interact(),
    },
    {
      id: 'instrument', radius: Infinity, distance: () => this.measurement.gate,
      enabled: () => ['sample', 'relay', 'range'].includes(this.host.taskId ?? ''),
      prompt: () => {
        const { gate, beacon, alignment, facing } = this.measurement;
        if (this.host.taskId === 'sample') return `采样 · 距光碑 ${beacon.toFixed(2)}${beacon <= 0.35 ? ' · 信号已锁定' : ''}`;
        if (this.host.taskId === 'relay') {
          const status = relayCheck(gate, beacon, alignment).solved ? '已对齐' :
            alignment > RELAY_ALIGNMENT ? '偏离连线' : gate > beacon ? '靠近环门' : '靠近光碑';
          return `放置中继 · 环门 ${gate.toFixed(2)} / 光碑 ${beacon.toFixed(2)} · ${status}`;
        }
        const status = !rangeCheck(gate, 1).solved ? (gate < 3 ? '远离环门' : '靠近环门') :
          rangeCheck(gate, facing).solved ? '已瞄准' : this.turnHint;
        return `校准 · 距环门 ${gate.toFixed(2)} / 3.00 · ${status}`;
      },
      onInteract: () => this.host.submit(this.measurement),
    },
    {
      id: 'beam', radius: 2.6,
      distance: () => (this.beam ? this.H.distance(this.p, mulMat4Vec(this.worldT, this.beam.start)) : Infinity),
      enabled: () => this.host.taskId === 'beam',
      prompt: () => '测地线束 · 记录 r = 3 间距',
      onInteract: () => {
        if (!this.beam) return;
        const b = this.beam;
        const d3 = this.H.distance(this.H.exp(b.start, b.dirA, 3), this.H.exp(b.start, b.dirB, 3));
        this.host.submit({ type: 'beam-read', d3: Number(d3.toFixed(4)) });
      },
    },
    {
      id: 'window', radius: 1.6,
      distance: () => (this.obsCenter4 ? this.H.distance(this.p, mulMat4Vec(this.worldT, this.obsCenter4)) : Infinity),
      enabled: () => this.host.taskId === 'window',
      prompt: () => '观察窗口 · 记录远端观测',
      onInteract: () => {
        if (!this.obsCenter4) return;
        const wLive = mulMat4Vec(this.worldT, this.obsCenter4);
        const dist = this.H.distance(this.p, wLive);
        const to = this.H.log(this.p, wLive).direction;
        const n = Math.sqrt(Math.max(mdot(to, to), 1e-12));
        const cos = mdot(to, this.f) / n;
        this.host.submit({
          type: 'window-observe',
          dist: Number(dist.toFixed(3)),
          cos: Number(cos.toFixed(3)),
          inView: cos >= Math.cos((22 * Math.PI) / 180) && dist <= 3.2 && this.obsFrames > 0,
        });
      },
    },
    {
      id: 'equidistant', radius: 1.1,
      distance: () => this.midInfo()?.dMid ?? Infinity,
      enabled: () => this.host.taskId === 'equidistant',
      prompt: () => {
        const m = this.midInfo();
        if (!m) return '测地回声';
        const equal = Math.abs(m.d1 - m.d2) <= 0.08;
        const state = equal && m.dMid <= 0.4 ? ' · 回声重合' : equal ? ' · 两边等强' : m.d1 < m.d2 ? ' · 偏向碑·壹' : ' · 偏向碑·贰';
        return `锚定测地回声 · 距碑·壹 ${m.d1.toFixed(2)} / 距碑·贰 ${m.d2.toFixed(2)} / 距中点 ${m.dMid.toFixed(2)}${state}`;
      },
      onInteract: () => {
        const m = this.midInfo();
        if (!m) return;
        this.host.submit({
          type: 'equidistant',
          d1: Number(m.d1.toFixed(3)),
          d2: Number(m.d2.toFixed(3)),
          mid: Number(m.dMid.toFixed(3)),
        });
      },
    },
  ];

  /**
   * Live readout for the equidistant-point puzzle: distance to landmarks[1], landmarks[2]
   * and to the geodesic midpoint between them, all computed from the engine each call.
   */
  private midInfo(): { d1: number; d2: number; dMid: number } | null {
    if (this.landmarks.length < 3) return null;
    const H = this.H;
    const a = mulMat4Vec(this.worldT, this.landmarks[1].point);
    const b = mulMat4Vec(this.worldT, this.landmarks[2].point);
    const geo = H.geodesic(a, b);
    const mid = geo.at(geo.length / 2);
    return { d1: H.distance(this.p, a), d2: H.distance(this.p, b), dMid: H.distance(this.p, mid) };
  }
  private stats = { vertices: 0, edges: 0, edgeLength: 0, cutoff: 0 };
  private startToVertex = 0;
  private deepDiscovered = false;

  // Periodic re-centring and re-tessellation (numerical robustness + endless space).
  // The Poincaré chart is a finite ball: letting the visitor's chart coordinate
  // approach the boundary collapses every nearby object into float32 noise.
  // Therefore the display chart is re-centred on the visitor whenever they get
  // 0.3 away from its origin: the isometry m = B_p^{-1} is folded into two
  // Lorentz matrices (worldT for the fixed architecture, patchT for the
  // {4,3,5} honeycomb) and sent to the GPU, where the shader applies
  // uView · T to the untouched base geometry. The honeycomb patch is additionally
  // re-anchored to a nearby cube centre by an exact lattice symmetry w_k
  // (patchT <- w_k · patchT) when the visitor is 1.0 away from the anchor, so
  // the space keeps extending indefinitely with the same local pattern.
  private patchUniforms: SpaceUniforms = createSpaceUniforms('hyperbolic');
  private worldT: Mat4 = identity4();
  private patchT: Mat4 = identity4();
  private centers: Array<{ point: Vec4; w: Mat4 }> = [];
  private snaps = 0;
  private recenters = 0;

  constructor(private readonly host: WorldHost) {
    this.camera = new THREE.PerspectiveCamera(78, window.innerWidth / Math.max(1, window.innerHeight), 0.004, 1.5);
    this.scene.background = new THREE.Color(0x0d0b08);
    this.scene.fog = new THREE.Fog(0x0d0b08, 2.5, 5.4);
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const H = this.H;
    const scene = this.scene;
    const origin: Vec4 = [1, 0, 0, 0];
    const f0: Vec4 = [0, 1, 0, 0];
    const u0: Vec4 = [0, 0, 1, 0];
    this.p = origin;
    this.f = f0;
    this.u = u0;
    this.r = mnorm4(H.rightOf(origin, f0, u0));
    this.travel = 0;
    this.deepDiscovered = false;
    this.pitch = 0;

    const coarse = this.host.lowDetail();
    const cutoff = coarse ? 0.945 : 0.975;
    progress(0.12, 'Coxeter 群 [4,3,5] 生成蜂窝晶格…');
    const hc = buildOrder5CubicHoneycomb(cutoff, 1);
    this.stats = { vertices: hc.stats.vertices, edges: hc.stats.edges, edgeLength: hc.edgeLength, cutoff };
    this.startToVertex = hc.startToVertex;
    this.centers = cubeCenterOrbit(hc, 0.99, 6000);
    this.worldT = identity4();
    this.patchT = identity4();
    this.snaps = 0;
    this.recenters = 0;
    this.geoDirty = true;
    progress(0.42, '沿测地线铺设 {4,3,5} 棱管道…');

    const warm: RGB = [0.98, 0.9, 0.76];
    const cool: RGB = [0.48, 0.58, 0.84];
    const segments = coarse ? 5 : 6;
    const sides = coarse ? 3 : 4;
    const mbEdges = new MeshBuilder();
    const colorFor = (distance: number): RGB => mixRgb(warm, cool, clamp(distance / 4.6, 0, 1));
    for (const [ia, ib] of hc.edges) {
      const geo = H.geodesic(hc.vertices[ia], hc.vertices[ib]);
      const pts: Vec3[] = [];
      for (let k = 0; k <= segments; k++) pts.push(H.project(geo.at((geo.length * k) / segments)));
      mbEdges.tube(
        pts,
        (k) => {
          const r2 = pts[k][0] * pts[k][0] + pts[k][1] * pts[k][1] + pts[k][2] * pts[k][2];
          return (0.019 * (1 - r2)) / 2;
        },
        sides,
        colorFor(H.distanceFromBallCentre(pts[0])),
        colorFor(H.distanceFromBallCentre(pts[pts.length - 1])),
      );
    }
    const edgeMat = createSpaceStandardMaterial(this.patchUniforms, {
      vertexColors: true,
      roughness: 0.5,
      metalness: 0.22,
      emissive: 0x2c1f0c,
      emissiveIntensity: 1.0,
    });
    scene.add(new THREE.Mesh(mbEdges.build(), edgeMat));
    progress(0.58, '安放蜂窝顶点…');

    const mbNodes = new MeshBuilder();
    for (const v of hc.vertices) {
      const u = H.project(v);
      const r2 = len3(u) * len3(u);
      if (r2 > 0.86 * 0.86) continue;
      const d = H.distanceFromBallCentre(u);
      const c = mixRgb([1.0, 0.88, 0.62], [0.62, 0.6, 0.62], clamp(d / 4.6, 0, 1));
      mbNodes.octa(u, Math.max((0.044 * (1 - r2)) / 2, 0.001), c);
    }
    const nodeMat = createSpaceBasicMaterial(this.patchUniforms, { vertexColors: true, toneMapped: true });
    scene.add(new THREE.Mesh(mbNodes.build(), nodeMat));
    progress(0.68, '升起环门与光柱…');

    /* ---------------- architecture around the spawn point ---------------- */
    // The spawn circle lies on the "ground" 1.6 hyperbolic units below the eye so that
    // eye height matches the other worlds (intrinsic vertical axis = transported u0).
    const mbDecor = new MeshBuilder();
    const eyeDrop = 1.6;
    const ground = H.exp(origin, u0, -eyeDrop);
    const fc = mnorm4(H.transportVector(f0, origin, ground));
    const rc = mnorm4(H.transportVector(this.r, origin, ground));
    const ch = Math.cosh(RING_RADIUS);
    const sh = Math.sinh(RING_RADIUS);
    const ringAt = (a: number): Vec4 => add4(scale4(ground, ch), scale4(add4(scale4(fc, Math.cos(a)), scale4(rc, Math.sin(a))), sh));
    const ringPts: Vec3[] = [];
    const ringN = 72;
    for (let k = 0; k <= ringN; k++) ringPts.push(H.project(ringAt((2 * Math.PI * k) / ringN)));
    const mbRing = new MeshBuilder();
    mbRing.tube(
      ringPts,
      (k) => {
        const q = ringPts[k];
        const r2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
        return (0.026 * (1 - r2)) / 2;
      },
      5,
      [1, 0.74, 0.36],
      [1, 0.74, 0.36],
    );
    scene.add(new THREE.Mesh(mbRing.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.9 })));

    /* ---- geodesic-beam exhibit: same start, 20° apart, separation grows like sinh ---- */
    {
      const start = H.exp(origin, u0, -eyeDrop + 0.02);
      const fg = mnorm4(H.transportVector(f0, origin, start));
      const rg = mnorm4(H.transportVector(this.r, origin, start));
      const ca = Math.cos(BEAM_HALF_ANGLE);
      const sa = Math.sin(BEAM_HALF_ANGLE);
      const dirA = mnorm4(add4(scale4(fg, ca), scale4(rg, sa)));
      const dirB = mnorm4(add4(scale4(fg, ca), scale4(rg, -sa)));
      this.beam = { start, dirA, dirB };
      const mbBeam = new MeshBuilder();
      const chartRadius = (q: Vec3, intrinsic: number): number => {
        const r2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
        return Math.max((intrinsic * (1 - r2)) / 2, 0.0004);
      };
      const rays: [Vec4, RGB][] = [
        [dirA, [0.45, 0.95, 1.0]],
        [dirB, [1.0, 0.72, 0.42]],
      ];
      for (const [dir, col] of rays) {
        const pts: Vec3[] = [];
        for (let i = 0; i <= 36; i++) pts.push(H.project(H.exp(start, dir, 0.12 + ((BEAM_MAX_R - 0.12) * i) / 36)));
        mbBeam.tube(pts, (i) => chartRadius(pts[i], 0.024), 5, col, col);
      }
      for (const r of BEAM_RADII) {
        const a = H.exp(start, dirA, r);
        const b = H.exp(start, dirB, r);
        const g = H.geodesic(a, b);
        const rung: Vec3[] = [];
        for (let i = 0; i <= 10; i++) rung.push(H.project(g.at((g.length * i) / 10)));
        mbBeam.tube(rung, (i) => chartRadius(rung[i], 0.016), 4, [0.88, 0.96, 0.92], [0.88, 0.96, 0.92]);
        for (const p of [a, b]) {
          const q = H.project(p);
          mbBeam.octa(q, chartRadius(q, 0.07), [0.96, 0.98, 1.0]);
        }
      }
      scene.add(
        new THREE.Mesh(
          mbBeam.build(),
          createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.9 }),
        ),
      );
    }

    /* ---- view-only observation window: an RT screen rendered from a remote H³ pose ---- */
    {
      const dir = mnorm4(add4(scale4(f0, 0.9), add4(scale4(u0, 0.05), scale4(this.r, -0.42))));
      const center4 = H.exp(origin, dir, WIN_DIST);
      this.obsCenter4 = center4;
      // remote eye: a fixed pose in the world chart looking back at the spawn area
      const rdir = mnorm4(add4(scale4(f0, 0.72), add4(scale4(u0, 0.16), scale4(this.r, 0.62))));
      const q = H.exp(origin, rdir, REMOTE_DIST);
      const qf = mnorm4(H.log(q, origin).direction);
      const qu = mnorm4(H.transportVector(u0, origin, q));
      this.obsRemoteView = H.viewMatrix(q, qf, qu);
      const c = H.project(center4);
      const k = (1 - (c[0] * c[0] + c[1] * c[1] + c[2] * c[2])) / 2; // chart length = intrinsic · (1 − |u|²)/2
      const hw = (WIN_WIDTH / 2) * k;
      const hh = (WIN_HEIGHT / 2) * k;
      const cl = Math.hypot(c[0], c[1], c[2]) || 1;
      const ch: Vec3 = [c[0] / cl, c[1] / cl, c[2] / cl];
      const cr = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const rn0 = cr(ch, [0, 1, 0]);
      const rn = Math.hypot(rn0[0], rn0[1], rn0[2]) || 1;
      const right: Vec3 = [rn0[0] / rn, rn0[1] / rn, rn0[2] / rn];
      const upq = cr(right, ch);
      const cornerAt = (su: number, sv: number): Vec3 => [
        c[0] + su * hw * right[0] + sv * hh * upq[0],
        c[1] + su * hw * right[1] + sv * hh * upq[1],
        c[2] + su * hw * right[2] + sv * hh * upq[2],
      ];
      const pos: number[] = [];
      const uv: number[] = [];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as [number, number][]) {
        const v = cornerAt(su, sv);
        pos.push(v[0], v[1], v[2]);
        uv.push(su < 0 ? 0 : 1, sv < 0 ? 0 : 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      const quad = new THREE.Mesh(geo, createSpaceBasicMaterial(this.uniforms, { color: 0xffffff, toneMapped: false }));
      quad.visible = false;
      quad.frustumCulled = false;
      this.obsWindow = quad;
      scene.add(quad);
      const mbWin = new MeshBuilder();
      const framePts: Vec3[] = [];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]] as [number, number][]) framePts.push(cornerAt(su, sv));
      mbWin.tube(framePts, () => 0.006, 4, [1.0, 0.74, 0.36], [1.0, 0.74, 0.36]);
      scene.add(new THREE.Mesh(mbWin.build(), createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false })));
    }

    // arcade posts standing on the ring, rising along the transported vertical
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8;
      const base = ringAt(a);
      const up = mnorm4(H.transportVector(u0, origin, base));
      const pts: Vec3[] = [];
      const postH = 2.75;
      for (let s = 0; s <= 8; s++) pts.push(H.project(H.exp(base, up, (postH * s) / 8)));
      mbDecor.tube(
        pts,
        (s) => {
          const q = pts[s];
          const r2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
          return (0.055 * (1 - r2)) / 2;
        },
        5,
        [0.62, 0.58, 0.5],
        [0.9, 0.86, 0.76],
        { capEnd: true },
      );
      const top = H.exp(base, up, postH + 0.16);
      const tu = H.project(top);
      const r2 = len3(tu) * len3(tu);
      mbDecor.octa(tu, Math.max((0.085 * (1 - r2)) / 2, 0.0008), [1.0, 0.78, 0.4]);
    }
    const decorMat = createSpaceStandardMaterial(this.uniforms, { vertexColors: true, roughness: 0.62, metalness: 0.12 });
    scene.add(new THREE.Mesh(mbDecor.build(), decorMat));

    /* ---------------- landmark obelisks ---------------- */
    progress(0.8, '竖立光碑…');
    const mbStone = new MeshBuilder();
    const mbAccent = new MeshBuilder();
    const landmarkDefs: Array<{ id: string; name: string; dir: Vec4; dist: number; title: string; note: string }> = [
      { id: 'ob1', name: '碑·壹', dir: f0, dist: 1.95, title: '01 · 碑·壹：沿初始方向的第一座光碑', note: '位于正前方 1.95 个双曲长度处' },
      {
        id: 'ob2',
        name: '碑·贰',
        dir: mnorm4(add4(scale4(f0, 0.36), scale4(this.r, 0.93))),
        dist: 2.95,
        title: '01 · 碑·贰：右侧深处的第二座光碑',
        note: '位于右前方 2.95 个双曲长度处',
      },
      {
        id: 'ob3',
        name: '碑·叁',
        dir: mnorm4(add4(add4(scale4(f0, 0.62), scale4(this.r, -0.66)), scale4(u0, 0.42))),
        dist: 3.85,
        title: '01 · 碑·叁：高处的第三座光碑',
        note: '位于左前上方 3.85 个双曲长度处',
      },
    ];
    this.landmarks = [
      {
        id: 'gate',
        name: '环门 · 返回枢纽',
        point: origin,
        discoverRadius: 1.6,
        discoveryTitle: '01 · 环门：出发点位于 {4,3,5} 蜂窝的立方体中心',
        note: '出发位置（球心）· 返回枢纽的门户',
      },
    ];
    for (const def of landmarkDefs) {
      // landmark point = eye-level position at hyperbolic distance `dist` along `dir`
      const eyeP = H.exp(origin, def.dir, def.dist);
      const upAt = mnorm4(H.transportVector(u0, origin, eyeP));
      // the obelisk stands on the same ground level as the spawn ring (1.6 below eye level)
      const base = H.exp(eyeP, upAt, -eyeDrop);
      const baseBall = H.project(base);
      const place = h3Placer(H, baseBall);
      addBox(mbStone, place, baseBall, 0.46, 3.3, 0.46, [0.92, 0.89, 0.82]);
      // glowing cross core protruding from the four faces
      addBox(mbAccent, place, baseBall, 0.075, 2.7, 0.49, [1.0, 0.72, 0.34]);
      addBox(mbAccent, place, baseBall, 0.49, 2.7, 0.075, [1.0, 0.72, 0.34]);
      const top = H.project(H.exp(base, upAt, 3.66));
      const r2 = len3(top) * len3(top);
      // The GPU shader reads the `position` attribute only (no model matrix), so the
      // landmark position is baked into the geometry in ORIGINAL world-chart coordinates
      // and shaded with the world isometry U = g·worldT — it then follows every re-centring.
      const markerGeo = new THREE.OctahedronGeometry(Math.max((0.17 * (1 - r2)) / 2, 0.0009), 0);
      markerGeo.translate(top[0], top[1], top[2]);
      const marker = new THREE.Mesh(
        markerGeo,
        createSpaceBasicMaterial(this.uniforms, { color: 0xffc36b, toneMapped: false, transparent: true, opacity: 0.9 }),
      );
      marker.visible = false;
      scene.add(marker);
      this.landmarks.push({
        id: def.id,
        name: this.host.campaign ? `光碑 · ${SIGNAL_NAMES[this.landmarks.length - 1]}` : def.name,
        point: eyeP,
        discoverRadius: 1.75,
        discoveryTitle: def.title,
        note: def.note,
        marker,
      });
    }
    if (this.host.campaign) {
      this.survey = new SurveyInstrument(this.host, H, scene, this.uniforms, origin, this.landmarks.slice(1).map((lm) => lm.point));
    }

    // World-space echo beacon at the TRUE geodesic midpoint of 碑·壹 and 碑·贰.
    // Computed from the same engine as the puzzle; it brightens only as the visitor closes in.
    {
      const a = this.landmarks[1].point;
      const b = this.landmarks[2].point;
      const midGeo = H.geodesic(a, b);
      const mid = midGeo.at(midGeo.length / 2);
      const upMid = mnorm4(H.transportVector(u0, origin, mid));
      const groundMid = H.exp(mid, upMid, -eyeDrop);
      const mbCue = new MeshBuilder();
      const radiusAt = (q: Vec3, intrinsic: number): number => {
        const r2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
        return Math.max((intrinsic * (1 - r2)) / 2, 0.0006);
      };
      const beamPts: Vec3[] = [];
      for (let i = 0; i <= 16; i++) beamPts.push(H.project(H.exp(groundMid, upMid, 0.04 + (3.25 * i) / 16)));
      mbCue.tube(beamPts, (i) => radiusAt(beamPts[i], 0.055), 5, [1.0, 0.78, 0.42], [1.0, 0.78, 0.42]);
      // a floating gold core marks the exact point in space (the vertical beam alone can blend into the lattice)
      const gem = H.project(H.exp(mid, upMid, 0.22));
      mbCue.octa(gem, 0.095, [1.0, 0.93, 0.7]);
      const fg0 = mnorm4(H.transportVector(f0, origin, groundMid));
      const rg0 = mnorm4(H.transportVector(this.r, origin, groundMid));
      const haloPts: Vec3[] = [];
      for (let k = 0; k <= 40; k++) {
        const ang = (2 * Math.PI * k) / 40;
        const dir = mnorm4(add4(scale4(fg0, Math.cos(ang)), scale4(rg0, Math.sin(ang))));
        haloPts.push(H.project(H.exp(groundMid, dir, 0.36)));
      }
      mbCue.tube(haloPts, (i) => radiusAt(haloPts[i], 0.028), 4, [1.0, 0.82, 0.5], [1.0, 0.82, 0.5]);
      const cueMat = createSpaceBasicMaterial(this.uniforms, {
        vertexColors: true, toneMapped: false, transparent: true, opacity: 0.26, depthWrite: false,
      });
      const cue = new THREE.Mesh(mbCue.build(), cueMat);
      cue.visible = false;
      cue.frustumCulled = false;
      scene.add(cue);
      this.echoCue = cue;
      this.echoCueMat = cueMat;
    }
    scene.add(new THREE.Mesh(mbStone.build(), createSpaceStandardMaterial(this.uniforms, { vertexColors: true, roughness: 0.78, metalness: 0.08 })));
    scene.add(
      new THREE.Mesh(
        mbAccent.build(),
        createSpaceBasicMaterial(this.uniforms, { vertexColors: true, toneMapped: false, transparent: true, opacity: 0.92 }),
      ),
    );

    // dynamic geodesic to the selected target (observation mode only):
    // vertices are rebuilt in the LIVE chart (this.p), so they are shaded with the
    // view-only isometry g — not with g·worldT (that would apply worldT twice).
    this.geoTube = new TubeBuffer(GEO_RINGS, 4);
    this.geoPoints = Array.from({ length: GEO_RINGS }, (): Vec3 => [0, 0, 0]);
    this.geoMesh = new THREE.Mesh(
      this.geoTube.geometry,
      createSpaceBasicMaterial(this.viewUniforms, { color: 0xffd08a, toneMapped: false, transparent: true, opacity: 0.98 }),
    );
    this.geoMesh.frustumCulled = false;
    this.geoMesh.visible = false;
    scene.add(this.geoMesh);

    progress(0.9, '布置双曲光照…');
    const hemi = new THREE.HemisphereLight(0xffe8c8, 0x241a10, 1.35);
    scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.3);
    scene.add(this.sun);
    this.sun.target.position.set(0, 0, 0);
    scene.add(this.sun.target);
    this.rim = new THREE.DirectionalLight(0x6d97ff, 1.4);
    scene.add(this.rim);
    this.rim.target.position.set(0, 0, 0);
    scene.add(this.rim.target);
    scene.add(new THREE.AmbientLight(0x3a2d1e, 0.85));
    progress(1, '进入双曲空间');
  }

  onEnter(): void {
    this.host.discover('expanding-enter', '01 · 扩张之境：已进入三维双曲空间 H³（K = −1）');
  }

  private selectTarget(): Landmark | null {
    const H = this.H;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const fwd = add4(scale4(this.f, cp), scale4(this.u, sp));
    let aligned: Landmark | null = null;
    let alignedAng = 1.35;
    let nearest: Landmark | null = null;
    let nearestD = Infinity;
    for (const lm of this.landmarks) {
      const lp = mulMat4Vec(this.worldT, lm.point);
      const d = H.distance(this.p, lp);
      if (d < 0.08) continue;
      if (d < nearestD) {
        nearestD = d;
        nearest = lm;
      }
      const lg = H.log(this.p, lp);
      const ang = Math.acos(clamp(mdot(lg.direction, fwd), -1, 1));
      if (ang < alignedAng) {
        alignedAng = ang;
        aligned = lm;
      }
    }
    return aligned ?? nearest;
  }

  private rebuildGeodesic(target: Landmark): void {
    if (!this.geoMesh || !this.geoTube) return;
    const H = this.H;
    const q = mulMat4Vec(this.worldT, target.point);
    const geo = H.geodesic(this.p, q);
    const seg = GEO_RINGS - 1;
    // start the guide line slightly ahead of the eye so it never fills the view
    const s0 = Math.min(0.55, geo.length * 0.4);
    for (let i = 0; i <= seg; i++) {
      const raw = H.project(geo.at(s0 + ((geo.length - s0) * i) / seg));
      const rr = Math.hypot(raw[0], raw[1], raw[2]);
      // The Poincaré chart saturates at |u| = 1: float32 positions there hit the shader's
      // 1 - |u|² cliff and produce garbage vertices. Keep the guide inside the stable ball.
      let pt = raw;
      if (!Number.isFinite(rr) || rr > 0.995) {
        const sc = Number.isFinite(rr) && rr > 1e-12 ? 0.995 / rr : 0;
        pt = [raw[0] * sc, raw[1] * sc, raw[2] * sc];
      }
      this.geoPoints[i] = pt; // same array slot: the tube buffer only reads it
    }
    // Same ring/radius convention as MeshBuilder.tube, written into the existing buffers.
    this.geoTube.update(this.geoPoints, (i) => {
      const qq = this.geoPoints[i];
      const r2 = qq[0] * qq[0] + qq[1] * qq[1] + qq[2] * qq[2];
      return Math.max((0.008 * Math.max(1 - r2, 0)) / 2, 0.0004);
    });
    this.geoUpdates++;
    this.lastGeoP = [...this.p] as Vec4;
    this.lastGeoQ = q;
    this.geoDirty = false;
  }

  /**
   * Keep the display chart centred on the visitor (numerical robustness) and
   * re-anchor the {4,3,5} patch to a nearby cube centre by an exact lattice
   * symmetry (endless space with the same local pattern).
   */
  private recenterAndRetile(): void {
    const H = this.H;
    this.p = H.normalizePoint(this.p); // remove ~1e-12 drift per step from exp/transport
    const q = H.project(this.p);
    if (len3(q) > 0.3) {
      const m = H.boostInverse(this.p);
      this.worldT = mulMat4(m, this.worldT);
      this.patchT = mulMat4(m, this.patchT);
      this.f = mnorm4(mulMat4Vec(m, this.f));
      this.u = mnorm4(mulMat4Vec(m, this.u));
      this.r = mnorm4(mulMat4Vec(m, this.r));
      this.p = [1, 0, 0, 0];
      this.recenters++;
      this.geoDirty = true;
    }
    const anchor = mulMat4Vec(this.patchT, [1, 0, 0, 0]);
    const dAnchor = H.distance(this.p, anchor);
    if (dAnchor < 1.0) return;
    let best = 0;
    let bestD = Infinity;
    for (let k = 1; k < this.centers.length; k++) {
      const cw = mulMat4Vec(this.patchT, this.centers[k].point);
      const d = H.distance(this.p, cw);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    if (best > 0 && bestD < dAnchor - 0.05) {
      this.patchT = mulMat4(this.patchT, this.centers[best].w);
      this.snaps++;
      this.geoDirty = true;
    }
  }

  update(dt: number, input: InputSnapshot, look: LookDelta, actions: Actions, time: number): FrameOutput {
    const H = this.H;
    /* ---- orientation ---- */
    const aim = actions.orient && this.survey?.bearing;
    const turn = aim ? aim.yaw : look.dx * 1.1;
    if (Math.abs(turn) > 1e-9) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const nf = add4(scale4(this.f, c), scale4(this.r, s));
      const nr = add4(scale4(this.r, c), scale4(this.f, -s));
      this.f = mnorm4(nf);
      this.r = mnorm4(nr);
    }
    this.pitch = clamp(this.pitch + (aim ? aim.pitch : -look.dy), -1.55, 1.55);

    /* ---- intrinsic movement (left-invariant geodesic flow) ---- */
    const precision = this.host.taskId === 'relay' ? Math.abs(this.measurement.beacon - this.measurement.gate) / 2
      : this.host.taskId === 'range' ? Math.abs(this.measurement.gate - 3) : this.survey?.slowDownAt ?? Infinity;
    const speed = input.run ? 3.7 : clamp(precision * 3, 0.19, 1.55);
    const k = 1 - Math.exp(-dt * (precision < 0.55 && !input.run ? 24 : 8));
    this.velF += (input.forward * speed - this.velF) * k;
    this.velS += (input.strafe * speed - this.velS) * k;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const forward = add4(scale4(this.f, cp), scale4(this.u, sp));
    const stepF = this.velF * dt;
    const stepS = this.velS * dt;
    if (Math.abs(stepF) > 1e-9) {
      const pNew = H.exp(this.p, forward, stepF);
      this.f = mnorm4(H.transportVector(this.f, this.p, pNew));
      this.u = mnorm4(H.transportVector(this.u, this.p, pNew));
      this.r = mnorm4(H.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(stepF);
    }
    if (Math.abs(stepS) > 1e-9) {
      const pNew = H.exp(this.p, this.r, stepS);
      this.f = mnorm4(H.transportVector(this.f, this.p, pNew));
      this.u = mnorm4(H.transportVector(this.u, this.p, pNew));
      this.r = mnorm4(H.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(stepS);
    }
    // keep the display chart centred on the visitor and the patch around them
    this.recenterAndRetile();
    const speedNow = Math.hypot(this.velF, this.velS);
    if (speedNow > 0.25) {
      this.stepDist += speedNow * dt;
      if (this.stepDist > (input.run ? 1.15 : 0.72)) {
        this.stepDist = 0;
        this.host.footstep(Math.min(1, 0.5 + speedNow / 7));
      }
    }
    this.bobPhase += dt * speedNow * 2.2;

    /* ---- view isometry → GPU ----
     * U = g · T folds the live-chart re-centring (worldT / patchT) into the view
     * matrix, so the base geometry stays near the chart origin of its own frame. */
    const up = add4(scale4(this.u, cp), scale4(this.f, -sp));
    const g = H.viewMatrix(this.p, forward, up);
    const Uw = mulMat4(g, this.worldT);
    const Up = mulMat4(g, this.patchT);
    setSpaceView(this.uniforms, Uw);
    setSpaceView(this.viewUniforms, g);
    setSpaceView(this.patchUniforms, Up);
    // view-only observation window: render the remote pose into its render target
    this.renderObservationWindow(Uw, Up, g);
    // world-fixed lights: rotate the fixed world directions into the view chart
    const ldv = mulMat4Vec(Uw, [0, WORLD_LIGHT[0], WORLD_LIGHT[1], WORLD_LIGHT[2]]);
    const rdv = mulMat4Vec(Uw, [0, WORLD_RIM[0], WORLD_RIM[1], WORLD_RIM[2]]);
    const ld = norm3([ldv[1], ldv[2], ldv[3]]);
    const rd = norm3([rdv[1], rdv[2], rdv[3]]);
    if (this.sun) this.sun.position.set(ld[0] * 10, ld[1] * 10, ld[2] * 10);
    if (this.rim) this.rim.position.set(rd[0] * 10, rd[1] * 10, rd[2] * 10);

    /* ---- discoveries ---- */
    for (const lm of this.landmarks) {
      if (lm.discovered) continue;
      if (H.distance(this.p, mulMat4Vec(this.worldT, lm.point)) < lm.discoverRadius) {
        lm.discovered = true;
        this.host.discover(`expanding-${lm.id}`, lm.discoveryTitle);
      }
    }
    if (!this.deepDiscovered && this.travel > 4.5) {
      this.deepDiscovered = true;
      this.host.discover('expanding-deep', '01 · 双曲深处：累计行进 4.5 个曲率半径，空间仍在指数般展开');
    }

    /* ---- target selection & observation overlays ---- */
    this.observing = this.host.isObserving();
    this.target = this.selectTarget();
    for (const lm of this.landmarks) {
      if (!lm.marker) continue;
      lm.marker.visible = this.observing && lm === this.target;
    }
    if (this.geoMesh) {
      if (this.observing && this.target) {
        this.geoMesh.visible = true;
        const tq = mulMat4Vec(this.worldT, this.target.point);
        const moved = H.distance(this.p, this.lastGeoP) > 0.004 || H.distance(tq, this.lastGeoQ) > 1e-6;
        if (this.geoDirty || moved) this.rebuildGeodesic(this.target);
      } else {
        this.geoMesh.visible = false;
      }
    }

    /* ---- interaction: return gate at the origin ---- */
    const gate = H.log(this.p, mulMat4Vec(this.worldT, this.landmarks[0].point));
    const beacon = H.log(this.p, mulMat4Vec(this.worldT, this.landmarks[1].point));
    this.measurement.gate = gate.length;
    this.measurement.beacon = beacon.length;
    this.measurement.alignment = mdot(gate.direction, beacon.direction);
    this.measurement.facing = mdot(gate.direction, add4(scale4(this.f, cp), scale4(this.u, sp)));
    if (this.host.taskId === 'range') {
      this.turnHint = directionText(surveyBearing(H, this.p, this.f, this.u, this.r, this.pitch, mulMat4Vec(this.worldT, this.landmarks[0].point)));
    }
    this.survey?.update(this.p, this.f, this.u, this.r, this.pitch, this.worldT, time, actions.signal);

    /* ---- 01 geodesic echo: in-world beacon + non-numerical resonance cue ---- */
    let resonance: ResonanceCue | null = null;
    {
      const echo = this.host.taskId === 'equidistant' ? this.midInfo() : null;
      if (this.echoCue && this.echoCueMat) {
        this.echoCue.visible = !!echo;
        if (echo) {
          const ready = Math.abs(echo.d1 - echo.d2) <= 0.08 && echo.dMid <= 0.4;
          const near = clamp(1 - echo.dMid / 2.4, 0, 1);
          this.echoCueMat.opacity = (ready ? 0.95 : 0.16 + 0.72 * near) * (this.observing ? 0.55 : 1);
        }
      }
      if (echo) {
        const diff = Math.abs(echo.d1 - echo.d2);
        const ready = diff <= 0.08 && echo.dMid <= 0.4;
        const s1 = 1 / (echo.d1 + 0.15);
        const s2 = 1 / (echo.d2 + 0.15);
        let state: ResonanceCue['state'];
        let text: string;
        if (ready) {
          state = 'ready';
          text = '两边等强 · 中点重合 · 按 E 锚定';
        } else if (diff <= 0.08) {
          state = 'balanced';
          text = '两边等强 · 沿中线继续靠近';
        } else if (echo.dMid <= 0.4) {
          state = 'near';
          text = `已靠近中点 · 向${echo.d1 > echo.d2 ? '碑·壹' : '碑·贰'}移动`;
        } else {
          state = echo.d1 < echo.d2 ? 'left' : 'right';
          text = `回声偏向 ${state === 'left' ? '碑·壹' : '碑·贰'}`;
        }
        resonance = {
          state,
          left: clamp(s1 / (s1 + s2), 0.05, 0.95),
          right: clamp(s2 / (s1 + s2), 0.05, 0.95),
          midpoint: clamp(1 - echo.dMid / 2.5, 0, 1),
          text,
        };
      }
    }

    /* ---- live readouts (all computed from the engine every frame) ----
     * The live chart is re-centred on the visitor (|u| ≤ 0.3), so the hyperboloid
     * coordinates shown are this.p itself: they stay O(1) at any travelled
     * distance and satisfy <x,x> = −1 to machine precision. */
    const ball = H.project(this.p);
    const br = len3(ball);
    const lambda = H.conformalFactor(ball);
    const normCheck = mdot(this.p, this.p);
    const dStart = gate.length;
    const f3 = (v: number | readonly number[]): string =>
      typeof v === 'number' ? v.toFixed(3) : v.map((x) => x.toFixed(3)).join(', ');
    let targetInfo: ObservationData['target'] = null;
    if (this.target) {
      const tq = mulMat4Vec(this.worldT, this.target.point);
      const d = H.distance(this.p, tq);
      const tb = H.project(tq);
      const bl = H.project(this.p);
      const euclidChart = Math.hypot(tb[0] - bl[0], tb[1] - bl[1], tb[2] - bl[2]);
      targetInfo = {
        name: this.target.name,
        distance: `${d.toFixed(3)} 双曲单位（R = 1）`,
        note: `${this.target.note}。它在当前球极图表中偏离视点的表观欧氏距离为 ${euclidChart.toFixed(3)}（共形压缩，非真实距离）。`,
      };
    }
    let beamInfo: { label: string; value: string } | null = null;
    if (this.beam) {
      const b = this.beam;
      const theta = 2 * BEAM_HALF_ANGLE;
      const sep = (r: number): number => H.distance(H.exp(b.start, b.dirA, r), H.exp(b.start, b.dirB, r));
      const euclid = (r: number): number => 2 * r * Math.sin(theta / 2);
      beamInfo = {
        label: `测地线束 · 张角 ${((theta * 180) / Math.PI).toFixed(1)}°`,
        value: `r = 2：两束相距 ${sep(2).toFixed(3)} m（欧氏同角直线 ${euclid(2).toFixed(3)} m）· r = 3：${sep(3).toFixed(3)} m（欧氏 ${euclid(3).toFixed(3)} m）· d(r) = arcosh(cosh²r − sinh²r·cos θ)`,
      };
    }
    const observation: ObservationData = {
      areaName: '01 · THE EXPANDING · 扩张之境',
      geometryLabel: this.info.geometryLabel,
      status: this.info.status,
      curvature: 'K = −1 / R² = −1',
      model: this.info.model,
      formula:
        `双曲面模型：⟨x, x⟩ = −x₀² + x₁² + x₂² + x₃² = −1\n` +
        `庞加莱球：u = (x₁, x₂, x₃)/(x₀ + 1) · 度量 ds = 2|du| / (1 − |u|²)\n` +
        `测地线：γ(s) = cosh s · p + sinh s · v̂ · 长度 = arcosh(−⟨p, q⟩)\n` +
        `半径 r 的测地圆周长 = 2π·sinh r（r = 1 时 ≈ 7.384，大于欧氏 2π）`,
      fields: [
        { label: '双曲坐标', value: `(x₀, x₁, x₂, x₃) = (${f3(this.p)})`, mono: true },
        { label: '范数校验', value: `−x₀² + x₁² + x₂² + x₃² = ${normCheck.toFixed(6).replace('-', '−')}（应为 −1）`, mono: true },
        { label: '庞加莱球', value: `u = (${f3(ball)})  |u| = ${br.toFixed(4)}（实时图表以视点为原点，共形压缩后 |u| = tanh(d/2)）`, mono: true },
        { label: '共形因子', value: `λ(u) = 2/(1 − |u|²) = ${lambda.toFixed(3)}（球内 1 m 图表长度 = ${lambda.toFixed(3)} m 双曲长度）`, mono: true },
        { label: '测地圆周长', value: `以出发点为圆心、半径 r = ${dStart.toFixed(3)} 的测地圆周长 = 2π·sinh r = ${(2 * Math.PI * Math.sinh(dStart)).toFixed(3)} m，同半径欧氏圆只有 ${(2 * Math.PI * dStart).toFixed(3)} m（比值 ×${(Math.sinh(dStart) / Math.max(dStart, 1e-9)).toFixed(2)}）——走远后周长按指数增长` },
        { label: '参照尺', value: `内在 1.000 m 的尺在当前图表中长 ${(1 / lambda).toFixed(3)} m（图表长度 = 内在长度 / λ；越靠球边界显示越短，真实长度始终是 1.000 m）` },
        ...(beamInfo ? [beamInfo] : []),
        { label: '切向量', value: `v̂ = (${f3(forward)})`, mono: true },
        { label: '距出发点', value: `d₀ = ${dStart.toFixed(3)} 双曲单位（R = 1；欧氏对照：同样步数在 E³ 中仍是 ${dStart.toFixed(3)} m）` },
        (() => {
          const m = this.midInfo();
          if (!m) return { label: '等距点', value: '—' };
          return {
            label: '测地回声（碑·壹 ↔ 碑·贰 测地中点）',
            value: `距碑·壹 ${m.d1.toFixed(3)} · 距碑·贰 ${m.d2.toFixed(3)} · 距测地中点 ${m.dMid.toFixed(3)}。两侧距离差 ≤ 0.08 且距中点 ≤ 0.40 时按 E 锚定；球图上的正中点不是真实中点，跟随准星下方的回声仪与世界中的微光`,
          };
        })(),
        { label: '测地线', value: `过观察点、沿 v̂ 的测地线 γ(s) = cosh(s)·p + sinh(s)·v̂` },
        { label: '晶格', value: `{4,3,5} 蜂窝 · 顶点 ${this.stats.vertices} · 棱 ${this.stats.edges} · 棱长 ${this.stats.edgeLength.toFixed(4)} · 每顶点 12 棱 · 球半径截断 |u| ≤ ${this.stats.cutoff}` },
        { label: '起点', value: `位于一个立方体的体心，到最近顶点 ${this.startToVertex.toFixed(3)}` },
        {
          label: '周期重铺',
          value: `展示图表始终以视点为中心（已重置 ${this.recenters} 次，保持球坐标远离边界）；蜂窝片段离开锚点 1.0 后按精确晶格对称平移重铺（已重铺 ${this.snaps} 次）——近处晶格不变，只更新远处地平线`,
        },
      ],
      target: targetInfo,
    };
    return { observation, prompt: null, survey: this.survey?.display, resonance };
  }

  /**
   * Render the remote pose (a fixed H³ isometry of the world chart, 4.6 away, looking back
   * at the spawn) into the observation window's ping-pong render target. The window shows
   * the previous target while rendering the next one, so the window appears inside its own
   * picture — the nesting is produced by the same engine, not by a painted texture.
   */
  private renderObservationWindow(Uw: Mat4, Up: Mat4, g: Mat4): void {
    if (!this.obsWindow || !this.obsRemoteView) return;
    if (!this.obsWindow.visible) {
      const low = this.host.lowDetail();
      const w = low ? 240 : 448;
      const h = low ? 135 : 252;
      const mk = (): THREE.WebGLRenderTarget => {
        const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
        rt.texture.colorSpace = THREE.SRGBColorSpace;
        return rt;
      };
      this.obsRT = [mk(), mk()];
      this.obsWindow.visible = true;
    }
    if (!this.obsRT) return;
    if ((this.obsTick++ & 1) !== 0) return;
    const read = this.obsRT[this.obsFlip];
    const write = this.obsRT[1 - this.obsFlip];
    const material = this.obsWindow.material as THREE.MeshBasicMaterial;
    if (material.map !== read.texture) {
      const first = material.map === null;
      material.map = read.texture;
      if (first) material.needsUpdate = true;
    }
    const Vq = this.obsRemoteView;
    const VqLive = mulMat4(Vq, lorentzInverse(this.worldT));
    const renderer = this.host.renderer;
    setSpaceView(this.uniforms, Vq);
    setSpaceView(this.patchUniforms, mulMat4(VqLive, this.patchT));
    setSpaceView(this.viewUniforms, VqLive);
    const prevTarget = renderer.getRenderTarget();
    const prevColor = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    // The screen is an instrument: widen its visibility range so the remote site (4.6 away)
    // is not swallowed by the fog used for the observer's own depth cue.
    const fog = this.scene.fog;
    const fogNear = fog && fog instanceof THREE.Fog ? fog.near : 0;
    const fogFar = fog && fog instanceof THREE.Fog ? fog.far : 0;
    if (fog && fog instanceof THREE.Fog) {
      fog.near = 6.5;
      fog.far = 16;
    }
    renderer.setRenderTarget(write);
    renderer.setClearColor(0x070b14, 1);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    if (fog && fog instanceof THREE.Fog) {
      fog.near = fogNear;
      fog.far = fogFar;
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevAlpha);
    // restore the observer's own view for the main pass and show the freshly rendered frame
    setSpaceView(this.uniforms, Uw);
    setSpaceView(this.patchUniforms, Up);
    setSpaceView(this.viewUniforms, g);
    material.map = write.texture;
    this.obsFlip = 1 - this.obsFlip;
    this.obsFrames++;
  }

  capturePose(): PlayerPose {
    return {
      position: this.H.project(this.p), yaw: 0, pitch: this.pitch,
      extra: {
        frame: [...this.p, ...this.f, ...this.u, ...this.r], world: [...this.worldT], patch: [...this.patchT],
        travel: this.travel, snaps: this.snaps, recenters: this.recenters,
      },
    };
  }

  restorePose(pose: PlayerPose): void {
    const extra = pose.extra;
    const frame = readFrame(extra?.frame, true);
    if (!extra || !frame || !Array.isArray(extra.world) || !Array.isArray(extra.patch)) return;
    if (!readFrame(extra.world, true) || !readFrame(extra.patch, true)) return;
    [this.p, this.f, this.u, this.r] = frame;
    this.worldT = [...extra.world];
    this.patchT = [...extra.patch];
    this.pitch = pose.pitch;
    if (typeof extra.travel === 'number') this.travel = extra.travel;
    if (typeof extra.snaps === 'number') this.snaps = extra.snaps;
    if (typeof extra.recenters === 'number') this.recenters = extra.recenters;
    this.geoDirty = true;
  }

  debugPose(): Record<string, number | string> {
    const worldP = mulMat4Vec(lorentzInverse(this.worldT), this.p);
    const b = this.H.project(worldP);
    const loc = this.H.project(this.p);
    return {
      area: 'expanding',
      x0: worldP[0],
      x1: worldP[1],
      x2: worldP[2],
      x3: worldP[3],
      pNorm: mdot(this.p, this.p),
      fNorm: mdot(this.f, this.f),
      fOrth: mdot(this.f, this.p),
      ux: b[0],
      uy: b[1],
      uz: b[2],
      lx: loc[0],
      ly: loc[1],
      lz: loc[2],
      pitch: this.pitch,
      travel: this.travel,
      target: this.target?.id ?? 'none',
      vertices: this.stats.vertices,
      edges: this.stats.edges,
      snaps: this.snaps,
      recenters: this.recenters,
      geoUpdates: this.geoUpdates,
      obsFrames: this.obsFrames,
      anchorDist: this.H.distance(this.p, mulMat4Vec(this.patchT, [1, 0, 0, 0])),
    };
  }

  debugSetLook(yaw: number, pitch: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const nf = add4(scale4(this.f, c), scale4(this.r, s));
    const nr = add4(scale4(this.r, c), scale4(this.f, -s));
    this.f = mnorm4(nf);
    this.r = mnorm4(nr);
    this.pitch = pitch;
    this.geoDirty = true;
  }

  debugTeleport(forward: number, right: number): void {
    if (Math.abs(forward) > 1e-9) {
      const pNew = this.H.exp(this.p, this.f, forward);
      this.f = mnorm4(this.H.transportVector(this.f, this.p, pNew));
      this.u = mnorm4(this.H.transportVector(this.u, this.p, pNew));
      this.r = mnorm4(this.H.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(forward);
    }
    if (Math.abs(right) > 1e-9) {
      const pNew = this.H.exp(this.p, this.r, right);
      this.f = mnorm4(this.H.transportVector(this.f, this.p, pNew));
      this.u = mnorm4(this.H.transportVector(this.u, this.p, pNew));
      this.r = mnorm4(this.H.transportVector(this.r, this.p, pNew));
      this.p = pNew;
      this.travel += Math.abs(right);
    }
    this.geoDirty = true;
    this.recenterAndRetile();
  }

  dispose(): void {
    if (this.geoMesh) {
      this.geoMesh.geometry.dispose();
      this.geoMesh = null;
    }
    this.geoTube = null;
    if (this.obsRT) {
      for (const rt of this.obsRT) rt.dispose();
      this.obsRT = null;
    }
    disposeScene(this.scene);
    this.scene.clear();
  }
}
