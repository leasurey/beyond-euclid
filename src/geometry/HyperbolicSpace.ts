import type { GeometrySpace, Geodesic } from './GeometrySpace';
import {
  clamp,
  cross4,
  identity4,
  mat4FromRows,
  mdot,
  mulMat4,
  mulMat4Vec,
  scale4,
  sub4,
  type Mat4,
  type Vec3,
  type Vec4,
} from './linalg';

/** A point of the unit hyperboloid H^3 in Minkowski R^{3,1}: <x,x> = -1, x0 > 0. */
export type HyperPoint = Vec4;
/** A tangent vector at a hyperboloid point. Unit "directions" satisfy <v,v> = +1, <p,v> = 0. */
export type HyperVector = Vec4;

const minkowski = mdot;

/**
 * Geodesic of H^3: the intersection of the hyperboloid with a 2-plane through
 * the Minkowski origin, parametrised by arc length.
 */
class HyperbolicGeodesic implements Geodesic<HyperPoint, HyperVector> {
  readonly length: number;
  readonly startTangent: HyperVector;
  private readonly coshD: number;
  private readonly sinhD: number;

  constructor(
    readonly start: HyperPoint,
    readonly end: HyperPoint,
    private readonly R: number,
  ) {
    const d = hyperbolicDistanceUnit(start, end);
    this.length = R * d;
    this.coshD = Math.cosh(d);
    this.sinhD = Math.sinh(d);
    if (d < 1e-9) {
      this.startTangent = [0, 0, 0, 0];
    } else {
      // (q - cosh(d) p) / sinh(d) is the unit tangent at p pointing to q.
      this.startTangent = scale4(
        sub4(end, scale4(start, this.coshD)),
        1 / this.sinhD,
      );
    }
  }

  at(s: number): HyperPoint {
    const t = clamp(s / this.R, 0, hyperbolicDistanceUnit(this.start, this.end));
    return [
      Math.cosh(t) * this.start[0] + Math.sinh(t) * this.startTangent[0],
      Math.cosh(t) * this.start[1] + Math.sinh(t) * this.startTangent[1],
      Math.cosh(t) * this.start[2] + Math.sinh(t) * this.startTangent[2],
      Math.cosh(t) * this.start[3] + Math.sinh(t) * this.startTangent[3],
    ];
  }

  tangentAt(s: number): HyperVector {
    const t = clamp(s / this.R, 0, hyperbolicDistanceUnit(this.start, this.end));
    return [
      Math.sinh(t) * this.start[0] + Math.cosh(t) * this.startTangent[0],
      Math.sinh(t) * this.start[1] + Math.cosh(t) * this.startTangent[1],
      Math.sinh(t) * this.start[2] + Math.cosh(t) * this.startTangent[2],
      Math.sinh(t) * this.start[3] + Math.cosh(t) * this.startTangent[3],
    ];
  }
}

/** Stable distance in unit curvature radius: d = 2 asinh(|p-q|_M / 2). */
function hyperbolicDistanceUnit(a: HyperPoint, b: HyperPoint): number {
  const diff = sub4(a, b);
  const sq = Math.max(0, minkowski(diff, diff));
  return 2 * Math.asinh(Math.sqrt(sq) / 2);
}

/**
 * Hyperbolic 3-space H^3.
 *
 *  - Computations are carried out on the hyperboloid model (Minkowski R^{3,1}),
 *    which turns geodesics, parallel transport and isometries into exact linear
 *    algebra without trigonometric chart singularities.
 *  - `project()` returns the Poincaré ball chart coordinate u = x_vec / (1 + x0)
 *    (stereographic projection from the south pole (-1,0,0,0)); |u| < 1 for every
 *    finite point, and the ideal boundary |u| = 1 is never reached by `move`.
 *  - In the ball chart the metric is conformal: ds = 2R |du| / (1 - |u|^2/R^2).
 */
export class HyperbolicSpace implements GeometrySpace<HyperPoint, HyperVector> {
  readonly type = 'hyperbolic';
  readonly radius: number;
  readonly curvature: number;

  constructor(radius = 1) {
    this.radius = radius;
    this.curvature = -1 / (radius * radius);
  }

  /* ------------------------------------------------------------ manifold */

  origin(): HyperPoint {
    return [1, 0, 0, 0];
  }

  /** Minkowski inner product <a,b> with signature (-,+,+,+). */
  inner(a: Vec4, b: Vec4): number {
    return minkowski(a, b);
  }

  isValid(p: HyperPoint): boolean {
    if (p.length !== 4 || !p.every((x) => Number.isFinite(x))) return false;
    return p[0] > 0 && Math.abs(minkowski(p, p) + 1) < 1e-6;
  }

  /** Normalise any time-like vector to a point on the hyperboloid. */
  normalizePoint(v: Vec4): HyperPoint {
    const norm = Math.sqrt(-minkowski(v, v));
    const s = v[0] < 0 ? -1 / norm : 1 / norm;
    return scale4(v, s);
  }

  /* ------------------------------------------------------------ metric API */

  /** Hyperbolic distance in length units (R * model distance). */
  distance(a: HyperPoint, b: HyperPoint): number {
    return this.radius * hyperbolicDistanceUnit(a, b);
  }

  /** Exponential map: point reached after walking `distance` along unit tangent `direction`. */
  exp(position: HyperPoint, direction: HyperVector, distance: number): HyperPoint {
    const t = distance / this.radius;
    const c = Math.cosh(t);
    const s = Math.sinh(t);
    return [
      c * position[0] + s * direction[0],
      c * position[1] + s * direction[1],
      c * position[2] + s * direction[2],
      c * position[3] + s * direction[3],
    ];
  }

  move(position: HyperPoint, direction: HyperVector, distance: number): HyperPoint {
    return this.exp(position, direction, distance);
  }

  /** Logarithm map: unit tangent at `from` pointing to `to`, and the distance. */
  log(from: HyperPoint, to: HyperPoint): { direction: HyperVector; length: number } {
    const d = hyperbolicDistanceUnit(from, to);
    if (d < 1e-12) return { direction: [0, 0, 0, 0], length: 0 };
    const sh = Math.sinh(d);
    const ch = Math.cosh(d);
    return {
      direction: scale4(sub4(to, scale4(from, ch)), 1 / sh),
      length: d * this.radius,
    };
  }

  geodesic(start: HyperPoint, end: HyperPoint): Geodesic<HyperPoint, HyperVector> {
    return new HyperbolicGeodesic(start, end, this.radius);
  }

  /** Parallel transport of `vector` along the geodesic path (start -> end). */
  parallelTransport(vector: HyperVector, path: Geodesic<HyperPoint, HyperVector>): HyperVector {
    return this.transportVector(vector, path.start, path.end);
  }

  /** Parallel transport between two arbitrary points along their unique geodesic. */
  transportVector(vector: HyperVector, from: HyperPoint, to: HyperPoint): HyperVector {
    const d = hyperbolicDistanceUnit(from, to);
    if (d < 1e-12) return [vector[0], vector[1], vector[2], vector[3]];
    const u = this.log(from, to).direction; // unit tangent at `from`
    const alpha = minkowski(vector, u);
    const sh = Math.sinh(d);
    const ch = Math.cosh(d);
    return [
      vector[0] + alpha * (sh * from[0] + (ch - 1) * u[0]),
      vector[1] + alpha * (sh * from[1] + (ch - 1) * u[1]),
      vector[2] + alpha * (sh * from[2] + (ch - 1) * u[2]),
      vector[3] + alpha * (sh * from[3] + (ch - 1) * u[3]),
    ];
  }

  /**
   * Unit tangent "right" vector completing the orthonormal frame (p; right, up, -forward)
   * with positive Lorentzian orientation. In H^3 the naive spatial cross product of two
   * tangent vectors is NOT a unit tangent, so we use the Lorentzian volume form:
   *   <right, x> = det([p, up, forward, x])  for every x.
   */
  rightOf(p: HyperPoint, forward: HyperVector, up: HyperVector): HyperVector {
    const c = cross4(p, up, forward);
    // w = eta * c (flip the time component) satisfies <w, x> = det([p, up, forward, x]).
    const w: Vec4 = [-c[0], c[1], c[2], c[3]];
    const n = Math.sqrt(Math.max(1e-30, minkowski(w, w)));
    return [w[0] / n, w[1] / n, w[2] / n, w[3] / n];
  }

  /* ------------------------------------------------------------ isometries */

  /**
   * Boost matrix B with B e0 = p, i.e. the unique pure translation mapping the
   * origin to p along the geodesic through p.
   */
  boost(p: HyperPoint): Mat4 {
    const ch = p[0];
    const sh = Math.hypot(p[1], p[2], p[3]);
    if (sh < 1e-15) return identity4();
    const n: Vec3 = [p[1] / sh, p[2] / sh, p[3] / sh];
    // B[i][j] = delta_ij + (cosh r - 1) n_i n_j for spatial i, j; B[0][j] = B[j][0] = sinh r n_j.
    const out: Vec4[] = [
      [ch, sh * n[0], sh * n[1], sh * n[2]],
      [sh * n[0], 1 + (ch - 1) * n[0] * n[0], (ch - 1) * n[0] * n[1], (ch - 1) * n[0] * n[2]],
      [sh * n[1], (ch - 1) * n[1] * n[0], 1 + (ch - 1) * n[1] * n[1], (ch - 1) * n[1] * n[2]],
      [sh * n[2], (ch - 1) * n[2] * n[0], (ch - 1) * n[2] * n[1], 1 + (ch - 1) * n[2] * n[2]],
    ];
    return mat4FromRows(out);
  }

  /** Inverse of the pure boost B_p: the boost with opposite rapidity (maps p -> origin). */
  boostInverse(p: HyperPoint): Mat4 {
    return this.boost([p[0], -p[1], -p[2], -p[3]]);
  }

  /**
   * Lorentz transformation g that maps the observer (p, forward, up) to the
   * canonical view frame: g p = e0, g(right) = e1, g(up) = e2, g(back) = e3,
   * where right = forward x up and back = -forward.
   *
   * Applying g to world points makes the observer sit at the centre of the
   * Poincaré ball looking along -z, which is exactly what the GPU does.
   */
  viewMatrix(p: HyperPoint, forward: HyperVector, up: HyperVector): Mat4 {
    const right = this.rightOf(p, forward, up);
    const back: HyperVector = [-forward[0], -forward[1], -forward[2], -forward[3]];
    const A = this.boostInverse(p); // maps p -> e0 (isometry used for the view)
    const toOrigin = (v: HyperVector): Vec3 => {
      const w = mulMat4(A, v);
      return [w[1], w[2], w[3]];
    };
    const c1 = toOrigin(right);
    const c2 = toOrigin(up);
    const c3 = toOrigin(back);
    // R has rows c1^T, c2^T, c3^T so that R * A maps right -> e1, up -> e2, back -> e3.
    const R = mat4FromRows([
      [1, 0, 0, 0],
      [0, c1[0], c1[1], c1[2]],
      [0, c2[0], c2[1], c2[2]],
      [0, c3[0], c3[1], c3[2]],
    ]);
    return mulMat4(R, A);
  }

  /** Apply a Lorentz matrix to a hyperboloid point or tangent vector. */
  applyIso(m: Mat4, p: Vec4): Vec4 {
    return mulMat4Vec(m, p);
  }

  /**
   * Differential (3x3 linear part, as a Mat4 rotation) of a Lorentz isometry at
   * the observer p, expressed on the Poincaré-chart tangent space. Used to keep
   * world-anchored lighting direction consistent with the view isometry.
   */
  isometryRotationAt(g: Mat4, p: HyperPoint): Mat4 {
    const eps = 1e-5;
    const center = this.project(p);
    const gx = (x: Vec3): Vec3 => this.project(mulMat4Vec(g, this.hyperFromBall(x)));
    const cols: Vec3[] = [];
    for (let i = 0; i < 3; i++) {
      const e: Vec3 = [0, 0, 0];
      e[i] = eps;
      const a = gx([center[0] + e[0], center[1] + e[1], center[2] + e[2]]);
      const b = gx([center[0] - e[0], center[1] - e[1], center[2] - e[2]]);
      cols.push([(a[0] - b[0]) / (2 * eps), (a[1] - b[1]) / (2 * eps), (a[2] - b[2]) / (2 * eps)]);
    }
    // Normalise columns (conformal factor) then orthonormalise.
    for (const c of cols) {
      const l = Math.hypot(c[0], c[1], c[2]);
      c[0] /= l;
      c[1] /= l;
      c[2] /= l;
    }
    return mat4FromRows([
      [cols[0][0], cols[1][0], cols[2][0], 0],
      [cols[0][1], cols[1][1], cols[2][1], 0],
      [cols[0][2], cols[1][2], cols[2][2], 0],
      [0, 0, 0, 1],
    ]);
  }

  /* ------------------------------------------------------------ Poincaré ball chart */

  /** Hyperboloid -> Poincaré ball (stereographic from the south pole). */
  project(point: HyperPoint): Vec3 {
    const k = this.radius / (point[0] + 1);
    return [point[1] * k, point[2] * k, point[3] * k];
  }

  /** Poincaré ball -> hyperboloid. */
  hyperFromBall(u: Vec3): HyperPoint {
    const r2 = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]) / (this.radius * this.radius);
    const denom = 1 - r2;
    const s = 2 / (denom * this.radius);
    return [(1 + r2) / denom, u[0] * s, u[1] * s, u[2] * s];
  }

  /** Conformal factor lambda(u) = 2R / (R^2 - |u|^2); ds = lambda * |du|. */
  conformalFactor(u: Vec3): number {
    const R = this.radius;
    const r2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    return (2 * R) / Math.max(1e-12, R * R - r2);
  }

  /** Hyperbolic distance of a ball-chart point from the ball centre. */
  distanceFromBallCentre(u: Vec3): number {
    const r = Math.hypot(u[0], u[1], u[2]) / this.radius;
    return 2 * this.radius * Math.atanh(Math.min(r, 1 - 1e-12));
  }

  /** Möbius isometry of the ball chart induced by the boost B: x -> B(x). */
  applyBallIsometry(m: Mat4, x: Vec3): Vec3 {
    return this.project(mulMat4Vec(m, this.hyperFromBall(x)));
  }

  /** Ball-chart Möbius translation moving the origin to p: tau_p(0) = p. */
  translate(b: Mat4, x: Vec3): Vec3 {
    return this.applyBallIsometry(b, x);
  }

  /* ------------------------------------------------------------ geometry helpers */

  /** Sample the geodesic between two points as ball-chart coordinates. */
  geodesicBallPoints(a: HyperPoint, b: HyperPoint, segments: number): Vec3[] {
    const geo = this.geodesic(a, b);
    const pts: Vec3[] = [];
    for (let i = 0; i <= segments; i++) pts.push(this.project(geo.at((geo.length * i) / segments)));
    return pts;
  }

  /** Interior angles of the geodesic triangle (a,b,c) in radians. */
  triangleAngles(a: HyperPoint, b: HyperPoint, c: HyperPoint): { angles: [number, number, number]; sum: number } {
    const angleAt = (v: HyperPoint, p: HyperPoint, q: HyperPoint): number => {
      const d1 = this.log(v, p).direction;
      const d2 = this.log(v, q).direction;
      return Math.acos(clamp(minkowski(d1, d2), -1, 1));
    };
    const A = angleAt(a, b, c);
    const B = angleAt(b, c, a);
    const C = angleAt(c, a, b);
    return { angles: [A, B, C], sum: A + B + C };
  }

  /** Gauss–Bonnet area of a geodesic triangle: R^2 * (pi - angle sum). */
  triangleArea(a: HyperPoint, b: HyperPoint, c: HyperPoint): number {
    const { sum } = this.triangleAngles(a, b, c);
    return this.radius * this.radius * (Math.PI - sum);
  }

  /** Length of a geodesic circle of radius r (curvature -1/R^2): 2 pi R sinh(r/R). */
  circumference(r: number): number {
    return 2 * Math.PI * this.radius * Math.sinh(r / this.radius);
  }

  /** Angle (radians) by which a vector rotates after parallel transport around the triangle. */
  holonomyAngle(a: HyperPoint, b: HyperPoint, c: HyperPoint, vector?: HyperVector): number {
    const v0: HyperVector = vector ?? (() => {
      const dir = this.log(a, b).direction;
      // pick a second unit vector orthogonal to dir in T_a H^3
      const probe: HyperVector = Math.abs(minkowski(dir, [0, 1, 0, 0])) < 0.9 ? [0, 1, 0, 0] : [0, 0, 1, 0];
      const proj = minkowski(probe, dir);
      const raw = sub4(probe, scale4(dir, proj));
      return scale4(raw, 1 / Math.sqrt(minkowski(raw, raw)));
    })();
    let v = this.transportVector(v0, a, b);
    v = this.transportVector(v, b, c);
    v = this.transportVector(v, c, a);
    return Math.acos(clamp(minkowski(v0, v), -1, 1));
  }

  describe(): string {
    return `H³ · 双曲空间 · 曲率 K = -1/R² = ${this.curvature.toFixed(3)}（R = ${this.radius}）· 计算：双曲面模型 · 显示：庞加莱球`;
  }
}

/* ====================================================================== */
/*  {4,3,5} order-5 cubic honeycomb via the Coxeter group [4,3,5]          */
/* ====================================================================== */

export interface Honeycomb {
  /** Honeycomb vertices on the unit hyperboloid (after optional recentering). */
  vertices: HyperPoint[];
  /** Edges as index pairs (i < j). */
  edges: [number, number][];
  /** Intrinsic edge length. */
  edgeLength: number;
  /** Distance from the visitor's start point (hyperboloid origin) to the nearest vertex. */
  startToVertex: number;
  /** The 4 mirror reflection matrices (Lorentz) of the Coxeter group [4,3,5] in recentered coords. */
  reflections: Mat4[];
  stats: { vertices: number; edges: number; maxBallRadius: number };
}

/** Reflection in the mirror n^perp (n spacelike unit): x -> x - 2<x,n> n. Lorentz matrix. */
export function reflectionMatrix(n: Vec4): Mat4 {
  const eta: Vec4 = [-1, 1, 1, 1];
  const rows: Vec4[] = [];
  for (let a = 0; a < 4; a++) {
    const row: number[] = [];
    for (let b = 0; b < 4; b++) row.push((a === b ? 1 : 0) - 2 * n[a] * eta[b] * n[b]);
    rows.push(row as Vec4);
  }
  return mat4FromRows(rows);
}

/** The unique future-pointing unit time-like vector orthogonal (Minkowski) to a, b, c. */
function timelikeOrthogonal(a: Vec4, b: Vec4, c: Vec4): Vec4 {
  const d = cross4(a, b, c);
  const sq = -minkowski(d, d);
  const s = (d[0] < 0 ? -1 : 1) / Math.sqrt(Math.abs(sq));
  return scale4(d, s);
}

/**
 * Coxeter mirrors n0..n3 of the compact simplex group [4,3,5]
 * (diagram 4-3-5, i.e. m01=4, m12=3, m23=5). The Gram matrix is
 * G_ij = -cos(pi / m_ij) (i != j), G_ii = 1, with signature (3,1).
 */
export function coxeterMirrors435(): { normals: [Vec4, Vec4, Vec4, Vec4]; gram: number[][] } {
  const m = [
    [1, 4, 2, 2],
    [4, 1, 3, 2],
    [2, 3, 1, 5],
    [2, 2, 5, 1],
  ];
  const G: number[][] = m.map((row, i) => row.map((mij, j) => (i === j ? 1 : -Math.cos(Math.PI / mij))));
  // LDL^T factorisation of G (no pivoting needed: all pivots are non-zero here).
  // G = L D L^T, so n_i = sum_{k<=i} L[i][k] sqrt(|D_k|) f_k with f_k = e_k (spacelike)
  // for D_k > 0 and f_k = e_0 (timelike) for D_k < 0 gives <n_i, n_j> = G_ij.
  const L: number[][] = Array.from({ length: 4 }, () => Array(4).fill(0));
  const D: number[] = Array(4).fill(0);
  for (let k = 0; k < 4; k++) {
    let d = G[k][k];
    for (let m = 0; m < k; m++) d -= L[k][m] * L[k][m] * D[m];
    D[k] = d;
    L[k][k] = 1;
    for (let i = k + 1; i < 4; i++) {
      let s = G[i][k];
      for (let m = 0; m < k; m++) s -= L[i][m] * L[k][m] * D[m];
      L[i][k] = s / d;
    }
  }
  if (D.filter((x) => x < 0).length !== 1) {
    throw new Error('Coxeter Gram matrix is not Lorentzian of signature (3,1)');
  }
  const normals: Vec4[] = [];
  for (let i = 0; i < 4; i++) {
    const n: Vec4 = [0, 0, 0, 0];
    for (let k = 0; k <= i; k++) {
      const coeff = L[i][k] * Math.sqrt(Math.abs(D[k]));
      if (D[k] > 0) n[k + 1] += coeff; // f_k = e_{k+1} (spacelike axes, component 0 stays 0)
      else n[0] += coeff * -1; // f_k = e_0 with <e_0,e_0> = -1; sqrt(|D|) * e_0
    }
    normals.push(n);
  }
  return { normals: normals as [Vec4, Vec4, Vec4, Vec4], gram: G };
}

const keyOf = (p: Vec4): string =>
  `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)},${Math.round(p[2] * 1e6)},${Math.round(p[3] * 1e6)}`;

/**
 * Generate the 1-skeleton of the regular {4,3,5} honeycomb (order-5 cubic
 * honeycomb) inside a Poincaré ball of radius `maxBallRadius`, recentered so
 * that the visitor starts at the centre of a cubic cell.
 *
 * Vertices are the orbit of the simplex vertex v0 (stabiliser [3,5], order 120)
 * under the reflection group [4,3,5]; each vertex has 12 nearest neighbours at
 * the honeycomb edge length, obtained as v -> r0(v).
 */
export function buildOrder5CubicHoneycomb(maxBallRadius = 0.9, radius = 1): Honeycomb {
  const space = new HyperbolicSpace(radius);
  const { normals } = coxeterMirrors435();
  const refl = normals.map((n) => reflectionMatrix(n));

  // Simplex vertices: v_i is orthogonal to all mirrors except i.
  const v0 = timelikeOrthogonal(normals[1], normals[2], normals[3]); // honeycomb vertex
  const cellCenter = timelikeOrthogonal(normals[0], normals[1], normals[2]); // cube centre
  const recenter = space.boostInverse(cellCenter); // maps cellCenter -> e0

  const targetDist = 2 * space.radius * Math.atanh(Math.min(maxBallRadius, 0.999));
  const centerDist = space.distance(space.origin(), cellCenter);
  const exploreBallRadius = Math.tanh((targetDist + centerDist + 0.05) / (2 * space.radius));

  // BFS over the group orbit in the original chart.
  const pts: Vec4[] = [v0];
  const index = new Map<string, number>([[keyOf(v0), 0]]);
  const queue: number[] = [0];
  while (queue.length > 0) {
    const i = queue.shift()!;
    const p = pts[i];
    for (let k = 0; k < 4; k++) {
      const q = mulMat4Vec(refl[k], p);
      if (Math.hypot(space.project(q)[0], space.project(q)[1], space.project(q)[2]) > exploreBallRadius) continue;
      const key = keyOf(q);
      if (!index.has(key)) {
        index.set(key, pts.length);
        pts.push(q);
        queue.push(pts.length - 1);
      }
    }
  }

  // 1-skeleton: the honeycomb edge length is L = d(v0, r0 v0); two vertices are
  // joined iff their distance equals L (every vertex has 12 such neighbours).
  const edgeLength = space.distance(v0, mulMat4Vec(refl[0], v0));
  const edges: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      if (Math.abs(hyperbolicDistanceUnit(pts[i], pts[j]) - edgeLength) < 1e-6) edges.push([i, j]);
    }
  }

  // Recenter so that cellCenter -> origin, keep only vertices inside the ball cutoff.
  const remap = new Map<number, number>();
  const vertices: HyperPoint[] = [];
  for (let i = 0; i < pts.length; i++) {
    const q = mulMat4Vec(recenter, pts[i]);
    const u = space.project(q);
    if (Math.hypot(u[0], u[1], u[2]) <= maxBallRadius + 1e-9) {
      remap.set(i, vertices.length);
      vertices.push(q);
    }
  }
  const finalEdges: [number, number][] = [];
  for (const [a, b] of edges) {
    const ia = remap.get(a);
    const ib = remap.get(b);
    if (ia !== undefined && ib !== undefined) finalEdges.push([ia, ib]);
  }
  const reflRecentered = refl.map((r) => mulMat4(mulMat4(recenter, r), recenter));
  const startToVertex = vertices.reduce(
    (min, v) => Math.min(min, space.distance(space.origin(), v)),
    Number.POSITIVE_INFINITY,
  );
  return {
    vertices,
    edges: finalEdges,
    edgeLength,
    startToVertex,
    reflections: reflRecentered,
    stats: { vertices: vertices.length, edges: finalEdges.length, maxBallRadius },
  };
}

/** A lattice symmetry w ∈ [4,3,5] and its image X = w·origin of the honeycomb origin. */
export interface LatticeCenter {
  point: HyperPoint;
  w: Mat4;
}

/**
 * Orbit of the honeycomb origin (a cube centre) under the Coxeter group [4,3,5].
 *
 * Every element w_k returned is an exact symmetry of the honeycomb that maps the
 * origin to the cube centre X_k = w_k·origin. `buildOrder5CubicHoneycomb` centres
 * the patch at the origin, so re-anchoring the patch at X_k is the lattice
 * congruence patch -> w_k·patch: the same tessellation, translated.
 */
export function cubeCenterOrbit(hc: Honeycomb, maxBallRadius = 0.99, limit = 6000): LatticeCenter[] {
  const space = new HyperbolicSpace(1);
  const key = (p: Vec4): string =>
    `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)},${Math.round(p[3] * 1e5)}`;
  const origin: HyperPoint = [1, 0, 0, 0];
  const list: LatticeCenter[] = [{ point: origin, w: identity4() }];
  const seen = new Set<string>([key(origin)]);
  for (let i = 0; i < list.length && list.length < limit; i++) {
    const cur = list[i];
    for (const r of hc.reflections) {
      const np = space.normalizePoint(mulMat4Vec(r, cur.point));
      const k = key(np);
      if (seen.has(k)) continue;
      seen.add(k);
      const u = space.project(np);
      if (Math.hypot(u[0], u[1], u[2]) > maxBallRadius + 1e-9) continue;
      list.push({ point: np, w: mulMat4(r, cur.w) });
    }
  }
  return list;
}
