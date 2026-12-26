import * as THREE from 'three';
import {
  cross3,
  dot4,
  mulMat4Vec,
  norm3,
  norm4,
  scale4,
  sub3,
  sub4,
  transpose4,
  type Mat4,
  type Vec3,
  type Vec4,
} from '../geometry/linalg';
import type { HyperbolicSpace } from '../geometry/HyperbolicSpace';
import type { SphericalSpace } from '../geometry/SphericalSpace';

export type RGB = [number, number, number];

export const hexToRgb = (hex: string): RGB => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const scaleRgb = (c: RGB, k: number): RGB => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];

/**
 * Accumulates triangles with per-vertex colours into one BufferGeometry.
 * Used to merge hundreds of tubes / boxes / nodes into a handful of draw calls.
 */
export class MeshBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];
  private count = 0;

  private vertex(p: Vec3, c: RGB): number {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c[0], c[1], c[2]);
    return this.count++;
  }

  get vertexCount(): number {
    return this.count;
  }
  get triangleCount(): number {
    return this.idx.length / 3;
  }

  tri(a: Vec3, b: Vec3, c: Vec3, ca: RGB, cb: RGB = ca, cc: RGB = ca): void {
    const ia = this.vertex(a, ca);
    const ib = this.vertex(b, cb);
    const ic = this.vertex(c, cc);
    this.idx.push(ia, ib, ic);
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: RGB, c2: RGB = color, c3: RGB = color, c4: RGB = color): void {
    const ia = this.vertex(a, color);
    const ib = this.vertex(b, c2);
    const ic = this.vertex(c, c3);
    const id = this.vertex(d, c4);
    this.idx.push(ia, ib, ic, ia, ic, id);
  }

  /** A tube of circular cross-section along a polyline (chart coordinates). */
  tube(
    points: Vec3[],
    radiusAt: (i: number) => number,
    sides: number,
    c0: RGB,
    c1: RGB,
    opts: { capStart?: boolean; capEnd?: boolean } = {},
  ): void {
    const n = points.length;
    if (n < 2) return;
    const ringStart = this.count;
    for (let i = 0; i < n; i++) {
      const pPrev = points[Math.max(0, i - 1)];
      const pNext = points[Math.min(n - 1, i + 1)];
      const t = norm3(sub3(pNext, pPrev));
      const ref: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const n1 = norm3(cross3(t, ref));
      const n2 = cross3(t, n1);
      const r = radiusAt(i);
      const col = mixRgb(c0, c1, n > 1 ? i / (n - 1) : 0);
      for (let k = 0; k < sides; k++) {
        const ang = (2 * Math.PI * k) / sides;
        const cx = Math.cos(ang) * r;
        const sy = Math.sin(ang) * r;
        const p = points[i];
        this.vertex([p[0] + n1[0] * cx + n2[0] * sy, p[1] + n1[1] * cx + n2[1] * sy, p[2] + n1[2] * cx + n2[2] * sy], col);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        const a = ringStart + i * sides + k;
        const b = ringStart + i * sides + k2;
        const c = ringStart + (i + 1) * sides + k2;
        const d = ringStart + (i + 1) * sides + k;
        this.idx.push(a, b, c, a, c, d);
      }
    }
    if (opts.capStart) this.cap(points[0], points[1], radiusAt(0), sides, ringStart, c0, sides, -1);
    if (opts.capEnd) this.cap(points[n - 1], points[n - 2], radiusAt(n - 1), sides, ringStart + (n - 1) * sides, c1, sides, 1);
  }

  private cap(center: Vec3, other: Vec3, r: number, sides: number, ringStart: number, color: RGB, _s: number, dir: number): void {
    const t = norm3(sub3(center, other));
    const apex = this.vertex([center[0] + t[0] * r * 0.12, center[1] + t[1] * r * 0.12, center[2] + t[2] * r * 0.12], color);
    for (let k = 0; k < sides; k++) {
      const a = ringStart + k;
      const b = ringStart + ((k + 1) % sides);
      if (dir > 0) this.idx.push(a, b, apex);
      else this.idx.push(b, a, apex);
    }
  }

  /** A small octahedron (cheap node marker). */
  octa(center: Vec3, r: number, color: RGB, shade = 1): void {
    const [x, y, z] = center;
    const top: Vec3 = [x, y + r, z];
    const bottom: Vec3 = [x, y - r, z];
    const ring: Vec3[] = [
      [x + r, y, z],
      [x, y, z + r],
      [x - r, y, z],
      [x, y, z - r],
    ];
    const ct = scaleRgb(color, shade * 1.15);
    const cb = scaleRgb(color, shade * 0.6);
    const cs = scaleRgb(color, shade * 0.9);
    for (let k = 0; k < 4; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % 4];
      this.tri(top, a, b, ct, cs, cs);
      this.tri(bottom, b, a, cb, cs, cs);
    }
  }

  build(computeNormals = true): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    if (computeNormals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/* ------------------------------------------------------------------ placement in curved charts */

export type PlaceFn = (localChart: Vec3) => Vec3;

/** Local chart at the origin of a Poincaré ball: intrinsic length = 2 x ball length. */
export function h3Placer(H: HyperbolicSpace, baseChart: Vec3): PlaceFn {
  const B = H.boost(H.hyperFromBall(baseChart));
  return (u: Vec3) => H.applyBallIsometry(B, u);
}

/** SO(4) rotation mapping the north pole e4 to q. */
export function rotationNorthTo(S: SphericalSpace, q: Vec4): Mat4 {
  const e1: Vec4 = [1, 0, 0, 0];
  const e2: Vec4 = [0, 1, 0, 0];
  let f = sub4(e1, scale4(q, dot4(e1, q)));
  if (Math.hypot(...f) < 1e-6) f = sub4(e2, scale4(q, dot4(e2, q)));
  f = norm4(f);
  let u = sub4(e2, scale4(q, dot4(e2, q)));
  u = sub4(u, scale4(f, dot4(u, f)));
  u = norm4(u);
  const H = S.viewMatrix(q, f, u); // H q = e4
  return transpose4(H);
}

/** Local chart at the origin of the S^3 stereographic chart: intrinsic length = 2 x chart length. */
export function s3Placer(S: SphericalSpace, baseChart: Vec3): PlaceFn {
  const q = S.sphereFromChart(baseChart);
  const R = rotationNorthTo(S, q);
  return (u: Vec3) => S.project(mulMat4Vec(R, S.sphereFromChart(u)));
}

export interface BoxOptions {
  /** Rotation about the local vertical axis (radians). */
  yaw?: number;
  /** Shade factor for the top face (default 1.12). */
  topShade?: number;
}

/**
 * Add an axis-aligned box built in a local chart (intrinsic size w x h x d,
 * base at local y = 0), placed at `baseChart` by the chart placement `place`.
 * Faces get distinct shading (top brighter) so flat shading reads volumes clearly.
 */
export function addBox(
  mb: MeshBuilder,
  place: PlaceFn,
  baseChart: Vec3,
  w: number,
  h: number,
  d: number,
  color: RGB,
  opts: BoxOptions = {},
): void {
  const yaw = opts.yaw ?? 0;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  // local chart coordinates: intrinsic / 2
  const hw = w / 4;
  const hh = h / 2;
  const hd = d / 4;
  const corner = (x: number, y: number, z: number): Vec3 => {
    const lx = x * hw;
    const lz = z * hd;
    const rx = lx * cy + lz * sy;
    const rz = -lx * sy + lz * cy;
    return place([baseChart[0] + rx, baseChart[1] + y * hh, baseChart[2] + rz]);
  };
  const p = (x: number, y: number, z: number): Vec3 => corner(x, y, z);
  const top = scaleRgb(color, opts.topShade ?? 1.12);
  const side = color;
  const side2 = scaleRgb(color, 0.86);
  const bot = scaleRgb(color, 0.5);
  // top
  mb.quad(p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), top);
  // north (-z) & south (+z)
  mb.quad(p(-1, 0, -1), p(1, 0, -1), p(1, 1, -1), p(-1, 1, -1), side);
  mb.quad(p(-1, 0, 1), p(-1, 1, 1), p(1, 1, 1), p(1, 0, 1), side2);
  // west (-x) & east (+x)
  mb.quad(p(-1, 0, -1), p(-1, 1, -1), p(-1, 1, 1), p(-1, 0, 1), side2);
  mb.quad(p(1, 0, -1), p(1, 0, 1), p(1, 1, 1), p(1, 1, -1), side);
  // bottom
  mb.quad(p(-1, 0, -1), p(-1, 0, 1), p(1, 0, 1), p(1, 0, -1), bot);
}

/** Sample points along a great-circle arc a -> b on the unit S^3. */
export function greatCirclePoints(S: SphericalSpace, a: Vec4, b: Vec4, segments: number): Vec4[] {
  const geo = S.geodesic(a, b);
  const pts: Vec4[] = [];
  for (let i = 0; i <= segments; i++) pts.push(geo.at((geo.length * i) / segments));
  return pts;
}

/** Sample points along a geodesic of H^3 between a and b on the unit hyperboloid. */
export function hyperbolicPoints(H: HyperbolicSpace, a: Vec4, b: Vec4, segments: number): Vec4[] {
  const geo = H.geodesic(a, b);
  const pts: Vec4[] = [];
  for (let i = 0; i <= segments; i++) pts.push(geo.at((geo.length * i) / segments));
  return pts;
}
