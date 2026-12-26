import {
  deg,
  identity4,
  mat4FromRows,
  mulMat4,
  mulMat4Vec,
  type Mat4,
  type Vec3,
  type Vec4,
} from './linalg';

/* ------------------------------------------------------------------ tesseract */

export interface Tesseract {
  vertices: Vec4[];
  edges: [number, number][];
  /** 24 square 2-faces, each a cyclic list of 4 vertex indices. */
  faces: number[][];
}

/** The 4-cube [-1,1]^4: 16 vertices, 32 edges, 24 square faces. */
export function buildTesseract(): Tesseract {
  const vertices: Vec4[] = [];
  for (let i = 0; i < 16; i++) {
    vertices.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
  }
  const edges: [number, number][] = [];
  for (let a = 0; a < 16; a++) {
    for (let b = a + 1; b < 16; b++) {
      const x = a ^ b;
      // exactly one differing coordinate
      if (x > 0 && (x & (x - 1)) === 0) edges.push([a, b]);
    }
  }
  const faces: number[][] = [];
  for (let c1 = 0; c1 < 4; c1++) {
    for (let c2 = c1 + 1; c2 < 4; c2++) {
      const fixed = [0, 1, 2, 3].filter((c) => c !== c1 && c !== c2);
      for (let s = 0; s < 4; s++) {
        let base = 0;
        if (s & 1) base |= 1 << fixed[0];
        if (s & 2) base |= 1 << fixed[1];
        const a = base;
        const b = base | (1 << c1);
        const c = base | (1 << c1) | (1 << c2);
        const d = base | (1 << c2);
        faces.push([a, b, c, d]);
      }
    }
  }
  return { vertices, edges, faces };
}

/* ------------------------------------------------------------------ 4D rotations */

export type RotationPlane = 'xy' | 'xz' | 'xw' | 'yz' | 'yw' | 'zw';

/** Rotation by `angle` in the coordinate plane (i, j) of R^4, column-major. */
export function rotation4(plane: RotationPlane, angle: number): Mat4 {
  const idx: Record<string, number> = { x: 0, y: 1, z: 2, w: 3 };
  const i = idx[plane[0]];
  const j = idx[plane[1]];
  const m = identity4();
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // column-major: element (row, col) at col * 4 + row
  m[i * 4 + i] = c;
  m[i * 4 + j] = -s;
  m[j * 4 + i] = s;
  m[j * 4 + j] = c;
  return m;
}

export function apply4(m: Mat4, v: Vec4): Vec4 {
  return mulMat4Vec(m, v);
}

/** Composition of 4D rotations (apply b first, then a). */
export function compose4(a: Mat4, b: Mat4): Mat4 {
  return mulMat4(a, b);
}

/* ------------------------------------------------------------------ projection */

export type ProjectionMode = 'perspective' | 'orthographic';

/** Project a point of R^4 to R^3: orthographic drop of w, or 4D perspective from w = distance. */
export function project4(v: Vec4, mode: ProjectionMode, distance = 3.2): Vec3 {
  if (mode === 'orthographic') return [v[0], v[1], v[2]];
  const k = 1 / Math.max(0.05, distance - v[3]);
  return [v[0] * k, v[1] * k, v[2] * k];
}

/* ------------------------------------------------------------------ 3D cross-section */

export interface Slice3D {
  /** Intersection points of the hyperplane w = w0 with the 4D polytope (in 3D x,y,z). */
  points: Vec3[];
  /** Boundary segments of the 3D cross-section (each connects two crossing points). */
  segments: [Vec3, Vec3][];
}

export function sliceLevel(angleW: number, w0: number): { c: number; s: number; w0: number; label: string } {
  return { c: Math.cos(angleW), s: Math.sin(angleW), w0, label: `w' = ${w0.toFixed(2)}` };
}

/**
 * Intersect a 4-polytope (given by its 3D-coordinate vertices, edges and square
 * faces) with a hyperplane w = w0. Every square face is convex, so its section
 * is either empty or a single segment joining two edge crossings.
 */
export function sliceAtW(vertices: Vec4[], edges: [number, number][], faces: number[][], w0: number): Slice3D {
  const cross = (a: Vec4, b: Vec4): Vec4 | null => {
    const da = a[3] - w0;
    const db = b[3] - w0;
    if (da === 0 && db === 0) return null;
    if (da * db > 0) return null;
    const t = da / (da - db);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, w0];
  };
  const key = (p: Vec4): string => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
  const pointMap = new Map<string, Vec3>();
  const segments: [Vec3, Vec3][] = [];
  for (const face of faces) {
    const hits: Vec3[] = [];
    for (let i = 0; i < face.length; i++) {
      const a = vertices[face[i]];
      const b = vertices[face[(i + 1) % face.length]];
      const c = cross(a, b);
      if (c) {
        hits.push([c[0], c[1], c[2]]);
        pointMap.set(key(c), [c[0], c[1], c[2]]);
      }
    }
    if (hits.length === 2) segments.push([hits[0], hits[1]]);
  }
  // Fallback for levels touching vertices only along edges not covered by faces: edges are implied by faces.
  void edges;
  return { points: [...pointMap.values()], segments };
}

/**
 * Orthogonal 4x4 matrix whose last row is `normal` (unit). Multiplying a point
 * by it turns "slice along `normal` = offset" into the canonical "w = offset" slice.
 */
export function alignNormalToW(normal: Vec4): Mat4 {
  const n = (() => {
    const l = Math.hypot(normal[0], normal[1], normal[2], normal[3]);
    return [normal[0] / l, normal[1] / l, normal[2] / l, normal[3] / l] as Vec4;
  })();
  const basis: Vec4[] = [];
  for (let i = 0; i < 4 && basis.length < 3; i++) {
    const e: Vec4 = [0, 0, 0, 0];
    e[i] = 1;
    for (const b of basis) {
      const d = b[0] * e[0] + b[1] * e[1] + b[2] * e[2] + b[3] * e[3];
      for (let k = 0; k < 4; k++) e[k] -= d * b[k];
    }
    const dn = e[0] * n[0] + e[1] * n[1] + e[2] * n[2] + e[3] * n[3];
    for (let k = 0; k < 4; k++) e[k] -= dn * n[k];
    const l = Math.hypot(e[0], e[1], e[2], e[3]);
    if (l > 1e-8) basis.push([e[0] / l, e[1] / l, e[2] / l, e[3] / l]);
  }
  return mat4FromRows([basis[0], basis[1], basis[2], n]);
}

/** Slice a rotated 4-polytope with the hyperplane <normal, x> = offset. */
export function sliceAlongNormal(
  vertices: Vec4[],
  edges: [number, number][],
  faces: number[][],
  normal: Vec4,
  offset: number,
): Slice3D {
  const H = alignNormalToW(normal);
  const rotated = vertices.map((v) => mulMat4Vec(H, v));
  return sliceAtW(rotated, edges, faces, offset);
}

/** Angle in degrees of the rotational part of a 4D rotation (average of two rotation angles). */
export function rotationAngleDeg(m: Mat4): number {
  // R has two rotation angles in SO(4); report the angle atan2 of the antisymmetric part norm.
  let sum = 0;
  const pairs: [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ];
  for (const [i, j] of pairs) {
    sum += Math.pow(m[j * 4 + i] - m[i * 4 + j], 2);
  }
  return deg(Math.asin(Math.min(1, Math.sqrt(sum) / 2)));
}

export const format4 = (v: Vec4, digits = 3): string => `(${v.map((x) => x.toFixed(digits)).join(', ')})`;

export function s4(v: Vec4): string {
  return `(${v.map((x) => x.toFixed(2)).join(', ')})`;
}

export { mat4FromRows };
