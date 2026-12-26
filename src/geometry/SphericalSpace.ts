import type { GeometrySpace, Geodesic } from './GeometrySpace';
import {
  clamp,
  cross4,
  det4rows,
  mat4FromRows,
  mulMat4Vec,
  dot4,
  scale4,
  sub4,
  type Mat4,
  type Vec3,
  type Vec4,
} from './linalg';

/** A point of the unit 3-sphere S^3 embedded in R^4: |x| = 1. */
export type SphericalPoint = Vec4;
/** A tangent vector at a spherical point: <v, p> = 0. Unit directions have |v| = 1. */
export type SphericalVector = Vec4;

/** Great-circle geodesic of S^3 parametrised by arc length. */
class SphericalGeodesic implements Geodesic<SphericalPoint, SphericalVector> {
  readonly length: number;
  readonly startTangent: SphericalVector;

  constructor(
    readonly start: SphericalPoint,
    readonly end: SphericalPoint,
    private readonly R: number,
  ) {
    const theta = sphericalAngle(this.start, this.end);
    this.length = theta * R;
    if (theta < 1e-9) {
      this.startTangent = [0, 0, 0, 0];
    } else if (Math.PI - theta < 1e-9) {
      this.startTangent = antipodalDirection(this.start);
    } else {
      this.startTangent = scale4(sub4(end, scale4(start, Math.cos(theta))), 1 / Math.sin(theta));
    }
  }

  private get theta(): number {
    return this.length / this.R;
  }

  at(s: number): SphericalPoint {
    const t = clamp(s / this.R, 0, this.theta);
    const c = Math.cos(t);
    const sn = Math.sin(t);
    return [
      c * this.start[0] + sn * this.startTangent[0],
      c * this.start[1] + sn * this.startTangent[1],
      c * this.start[2] + sn * this.startTangent[2],
      c * this.start[3] + sn * this.startTangent[3],
    ];
  }

  tangentAt(s: number): SphericalVector {
    const t = clamp(s / this.R, 0, this.theta);
    const c = Math.cos(t);
    const sn = Math.sin(t);
    return [
      -sn * this.start[0] + c * this.startTangent[0],
      -sn * this.start[1] + c * this.startTangent[1],
      -sn * this.start[2] + c * this.startTangent[2],
      -sn * this.start[3] + c * this.startTangent[3],
    ];
  }
}

/** Angle in [0, pi] between two unit vectors of R^4 (numerically stable form). */
function sphericalAngle(a: Vec4, b: Vec4): number {
  const diff = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);
  return 2 * Math.asin(Math.min(1, diff / 2));
}

/** Any unit tangent vector at p (used only for the ambiguous antipodal logarithm). */
function antipodalDirection(p: Vec4): Vec4 {
  const probes: Vec4[] = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  let best = probes[0];
  let bestDot = Infinity;
  for (const probe of probes) {
    const d = Math.abs(dot4(probe, p));
    if (d < bestDot) {
      bestDot = d;
      best = probe;
    }
  }
  const proj = dot4(best, p);
  const raw = sub4(best, scale4(p, proj));
  const l = Math.hypot(raw[0], raw[1], raw[2], raw[3]);
  return [raw[0] / l, raw[1] / l, raw[2] / l, raw[3] / l];
}

/**
 * The round 3-sphere S^3 = { x in R^4 : x1^2 + x2^2 + x3^2 + x4^2 = R^2 }.
 *
 * Coordinates: [x1, x2, x3, x4] on the UNIT sphere; the radius R only scales
 * lengths (distance = R * angle, curvature K = +1/R^2).
 *
 * Rendering chart: stereographic projection from the south pole (-e4):
 *     u = R * (x1, x2, x3) / (R + x4)
 * which is conformal with factor mu(u) = 2 R^2 / (R^2 + |u|^2) and sends the
 * observer (placed at the north pole by an SO(4) view rotation) to u = 0.
 */
export class SphericalSpace implements GeometrySpace<SphericalPoint, SphericalVector> {
  readonly type = 'spherical';
  readonly radius: number;
  readonly curvature: number;

  constructor(radius = 1) {
    this.radius = radius;
    this.curvature = 1 / (radius * radius);
  }

  /* ------------------------------------------------------------ manifold */

  northPole(): SphericalPoint {
    return [0, 0, 0, 1];
  }

  isValid(p: SphericalPoint): boolean {
    if (p.length !== 4 || !p.every((x) => Number.isFinite(x))) return false;
    return Math.abs(Math.hypot(p[0], p[1], p[2], p[3]) - 1) < 1e-6;
  }

  normalizePoint(v: Vec4): SphericalPoint {
    const l = Math.hypot(v[0], v[1], v[2], v[3]);
    return [v[0] / l, v[1] / l, v[2] / l, v[3] / l];
  }

  /* ------------------------------------------------------------ metric API */

  distance(a: SphericalPoint, b: SphericalPoint): number {
    return sphericalAngle(a, b) * this.radius;
  }

  exp(position: SphericalPoint, direction: SphericalVector, distance: number): SphericalPoint {
    const t = distance / this.radius;
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [
      c * position[0] + s * direction[0],
      c * position[1] + s * direction[1],
      c * position[2] + s * direction[2],
      c * position[3] + s * direction[3],
    ];
  }

  move(position: SphericalPoint, direction: SphericalVector, distance: number): SphericalPoint {
    return this.exp(position, direction, distance);
  }

  log(from: SphericalPoint, to: SphericalPoint): { direction: SphericalVector; length: number } {
    const theta = sphericalAngle(from, to);
    if (theta < 1e-12) return { direction: [0, 0, 0, 0], length: 0 };
    if (Math.PI - theta < 1e-12) return { direction: antipodalDirection(from), length: Math.PI * this.radius };
    return {
      direction: scale4(sub4(to, scale4(from, Math.cos(theta))), 1 / Math.sin(theta)),
      length: theta * this.radius,
    };
  }

  geodesic(start: SphericalPoint, end: SphericalPoint): Geodesic<SphericalPoint, SphericalVector> {
    return new SphericalGeodesic(start, end, this.radius);
  }

  parallelTransport(vector: SphericalVector, path: Geodesic<SphericalPoint, SphericalVector>): SphericalVector {
    return this.transportVector(vector, path.start, path.end);
  }

  /** Parallel transport along the unique shortest geodesic from `from` to `to`. */
  transportVector(vector: SphericalVector, from: SphericalPoint, to: SphericalPoint): SphericalVector {
    const theta = sphericalAngle(from, to);
    if (theta < 1e-12) return [vector[0], vector[1], vector[2], vector[3]];
    const u = this.log(from, to).direction;
    const alpha = dot4(vector, u);
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return [
      vector[0] + alpha * ((c - 1) * u[0] - s * from[0]),
      vector[1] + alpha * ((c - 1) * u[1] - s * from[1]),
      vector[2] + alpha * ((c - 1) * u[2] - s * from[2]),
      vector[3] + alpha * ((c - 1) * u[3] - s * from[3]),
    ];
  }

  /**
   * Right-hand tangent vector completing (p; forward, up) with the orientation
   * convention det[right, up, -forward, p] = +1 (consistent with the SO(4) view).
   */
  rightVector(p: SphericalPoint, forward: SphericalVector, up: SphericalVector): SphericalVector {
    let w = cross4(p, forward, up);
    const l = Math.hypot(w[0], w[1], w[2], w[3]);
    w = [w[0] / l, w[1] / l, w[2] / l, w[3] / l];
    const negForward: Vec4 = [-forward[0], -forward[1], -forward[2], -forward[3]];
    const d = det4rows([w, up, negForward, p]);
    return d >= 0 ? w : [-w[0], -w[1], -w[2], -w[3]];
  }

  /**
   * SO(4) rotation mapping the observer frame to the canonical view frame:
   *   R p = e4, R right = e1, R up = e2, R (-forward) = e3.
   * In `project(R x)` the observer sits at u = 0 and looks along -z.
   */
  viewMatrix(p: SphericalPoint, forward: SphericalVector, up: SphericalVector): Mat4 {
    const right = this.rightVector(p, forward, up);
    return mat4FromRows([
      [right[0], right[1], right[2], right[3]],
      [up[0], up[1], up[2], up[3]],
      [-forward[0], -forward[1], -forward[2], -forward[3]],
      [p[0], p[1], p[2], p[3]],
    ]);
  }

  applyIso(m: Mat4, p: Vec4): Vec4 {
    return mulMat4Vec(m, p);
  }

  /** Rotation part (as a Mat4) of the SO(4) view transform at the observer, used for world-anchored lights. */
  isometryRotationAt(R: Mat4, p: SphericalPoint): Mat4 {
    const eps = 1e-5;
    const center = this.project(p);
    const gx = (x: Vec3): Vec3 => this.project(mulMat4Vec(R, this.sphereFromChart(x)));
    const cols: Vec3[] = [];
    for (let i = 0; i < 3; i++) {
      const e: Vec3 = [0, 0, 0];
      e[i] = eps;
      const a = gx([center[0] + e[0], center[1] + e[1], center[2] + e[2]]);
      const b = gx([center[0] - e[0], center[1] - e[1], center[2] - e[2]]);
      cols.push([(a[0] - b[0]) / (2 * eps), (a[1] - b[1]) / (2 * eps), (a[2] - b[2]) / (2 * eps)]);
    }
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

  /* ------------------------------------------------------------ stereographic chart */

  /** S^3 -> R^3 stereographic chart from the south pole: u = R (x1,x2,x3)/(R + x4). */
  project(point: SphericalPoint): Vec3 {
    const k = this.radius / (this.radius + point[3]);
    return [point[0] * k, point[1] * k, point[2] * k];
  }

  /** Inverse stereographic chart. */
  sphereFromChart(x: Vec3): SphericalPoint {
    const R = this.radius;
    const r2 = (x[0] * x[0] + x[1] * x[1] + x[2] * x[2]) / (R * R);
    const den = 1 + r2;
    return [(2 * x[0]) / (R * den), (2 * x[1]) / (R * den), (2 * x[2]) / (R * den), (1 - r2) / den];
  }

  /** Conformal factor of the chart: ds = mu(u) |du|, mu(u) = 2 R^2 / (R^2 + |u|^2). */
  conformalFactor(u: Vec3): number {
    const R = this.radius;
    const r2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    return (2 * R * R) / (R * R + r2);
  }

  /** Spherical distance of a chart point from the chart origin. */
  distanceFromChartOrigin(u: Vec3): number {
    const r = Math.hypot(u[0], u[1], u[2]) / this.radius;
    return 2 * this.radius * Math.atan(r);
  }

  /* ------------------------------------------------------------ geometry helpers */

  /** Sample the great-circle geodesic between two points as chart coordinates. */
  geodesicChartPoints(a: SphericalPoint, b: SphericalPoint, segments: number): Vec3[] {
    const geo = this.geodesic(a, b);
    const pts: Vec3[] = [];
    for (let i = 0; i <= segments; i++) pts.push(this.project(geo.at((geo.length * i) / segments)));
    return pts;
  }

  triangleAngles(a: SphericalPoint, b: SphericalPoint, c: SphericalPoint): { angles: [number, number, number]; sum: number } {
    const angleAt = (v: SphericalPoint, p: SphericalPoint, q: SphericalPoint): number => {
      const d1 = this.log(v, p).direction;
      const d2 = this.log(v, q).direction;
      return Math.acos(clamp(dot4(d1, d2), -1, 1));
    };
    const A = angleAt(a, b, c);
    const B = angleAt(b, c, a);
    const C = angleAt(c, a, b);
    return { angles: [A, B, C], sum: A + B + C };
  }

  /** Spherical excess area: R^2 (A + B + C - pi). */
  triangleArea(a: SphericalPoint, b: SphericalPoint, c: SphericalPoint): number {
    const { sum } = this.triangleAngles(a, b, c);
    return this.radius * this.radius * (sum - Math.PI);
  }

  /** Circumference of a geodesic circle of radius r on S^3: 2 pi R sin(r/R). */
  circumference(r: number): number {
    return 2 * Math.PI * this.radius * Math.sin(r / this.radius);
  }

  /** Angle (radians) by which a tangent vector rotates under parallel transport around a loop a->b->c->a. */
  holonomyAngle(a: SphericalPoint, b: SphericalPoint, c: SphericalPoint, vector?: SphericalVector): number {
    const v0: SphericalVector = vector ?? this.log(a, b).direction;
    let v = this.transportVector(v0, a, b);
    v = this.transportVector(v, b, c);
    v = this.transportVector(v, c, a);
    return Math.acos(clamp(dot4(v0, v), -1, 1));
  }

  describe(): string {
    return `S³ · 球面空间 · 曲率 K = +1/R² = ${this.curvature.toFixed(3)}（R = ${this.radius}）· 计算：ℝ⁴ 单位球面 · 显示：反极点球极投影`;
  }
}

/* ====================================================================== */
/*  600-cell ({3,3,5}) vertices & edges                                    */
/* ====================================================================== */

export interface PolytopeSkeleton {
  vertices: Vec4[];
  edges: [number, number][];
  /** Angular edge length (radians) on the unit 3-sphere. */
  edgeAngle: number;
}

/**
 * The 600-cell regular polytope inscribed in the unit S^3:
 *   8  vertices  (±1,0,0,0) permutations
 *   16 vertices  (±1/2, ±1/2, ±1/2, ±1/2)
 *   96 vertices  even (chiral) permutations of (0, ±1/2, ±phi/2, ±1/(2 phi))
 * Two vertices are joined when their inner product is cos(pi/5) = phi/2.
 * Result: 120 vertices and 720 edges of angular length 36 degrees.
 */
export function buildSixHundredCell(): PolytopeSkeleton {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: Vec4[] = [];
  // 8 axes
  for (let i = 0; i < 4; i++) {
    for (const s of [1, -1]) {
      const v: Vec4 = [0, 0, 0, 0];
      v[i] = s;
      raw.push(v);
    }
  }
  // 16 half-integer
  for (let mask = 0; mask < 16; mask++) {
    raw.push([
      (mask & 1 ? -1 : 1) * 0.5,
      (mask & 2 ? -1 : 1) * 0.5,
      (mask & 4 ? -1 : 1) * 0.5,
      (mask & 8 ? -1 : 1) * 0.5,
    ]);
  }
  // 96: even permutations of (0, ±1/2, ±phi/2, ±1/(2 phi))
  const base = [0, 0.5, phi / 2, 1 / (2 * phi)];
  const perms: number[][] = [];
  const permute = (arr: number[], cur: number[]): void => {
    if (arr.length === 0) {
      const inv = cur.reduce((acc, val, i) => acc + cur.slice(i + 1).filter((x) => x < val).length, 0);
      if (inv % 2 === 0) perms.push(cur.slice());
      return;
    }
    for (let i = 0; i < arr.length; i++) {
      const rest = arr.slice(0, i).concat(arr.slice(i + 1));
      permute(rest, [...cur, arr[i]]);
    }
  };
  permute(base, []);
  for (const p of perms) {
    const zeroAt = p.findIndex((x) => x === 0);
    const nz = [0, 1, 2, 3].filter((i) => i !== zeroAt);
    for (let mask = 0; mask < 8; mask++) {
      // independent signs on the three non-zero entries
      const v: Vec4 = [p[0], p[1], p[2], p[3]];
      nz.forEach((idx, bit) => {
        v[idx] = p[idx] * (mask & (1 << bit) ? -1 : 1);
      });
      raw.push(v);
    }
  }
  // Deduplicate & normalise to the unit sphere
  const seen = new Map<string, number>();
  const vertices: Vec4[] = [];
  for (const v of raw) {
    const l = Math.hypot(v[0], v[1], v[2], v[3]);
    const n: Vec4 = [v[0] / l, v[1] / l, v[2] / l, v[3] / l];
    const key = n.map((x) => Math.round(x * 1e6)).join(',');
    if (!seen.has(key)) {
      seen.set(key, vertices.length);
      vertices.push(n);
    }
  }
  const cosEdge = Math.cos(Math.PI / 5); // phi / 2
  const edges: [number, number][] = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      if (Math.abs(dot4(vertices[i], vertices[j]) - cosEdge) < 1e-6) edges.push([i, j]);
    }
  }
  return { vertices, edges, edgeAngle: Math.PI / 5 };
}

/** Regular spherical triangle whose vertices are three pairwise orthogonal vertices of the 600-cell. */
export function tetrahedralTriangle(): [Vec4, Vec4, Vec4] {
  return [
    [0.5, 0.5, 0.5, 0.5],
    [0.5, -0.5, -0.5, 0.5],
    [-0.5, 0.5, -0.5, 0.5],
  ];
}
