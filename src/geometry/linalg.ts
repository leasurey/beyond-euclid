/**
 * Minimal linear algebra for the geometry engine.
 *
 * Conventions
 *  - Vec4 = [x0, x1, x2, x3]; for Minkowski space x0 is the time-like coordinate
 *    and the metric is eta = diag(-1, +1, +1, +1).
 *  - Mat4 = number[16] in COLUMN-MAJOR order (m[col * 4 + row]), identical to
 *    THREE.Matrix4.elements, so a matrix can be handed to Three.js unchanged.
 *  - Mat3 = number[9] in column-major order.
 */

export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Mat4 = number[];
export type Mat3 = number[];

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const deg = (rad: number): number => (rad * 180) / Math.PI;
export const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/* ------------------------------------------------------------------ Vec3 */

export const v3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z];
export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm3 = (a: Vec3): Vec3 => {
  const l = len3(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/* ------------------------------------------------------------------ Vec4 */

export const v4 = (x0 = 0, x1 = 0, x2 = 0, x3 = 0): Vec4 => [x0, x1, x2, x3];
export const add4 = (a: Vec4, b: Vec4): Vec4 => [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
export const sub4 = (a: Vec4, b: Vec4): Vec4 => [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
export const scale4 = (a: Vec4, s: number): Vec4 => [a[0] * s, a[1] * s, a[2] * s, a[3] * s];
export const dot4 = (a: Vec4, b: Vec4): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export const len4 = (a: Vec4): number => Math.hypot(a[0], a[1], a[2], a[3]);
export const norm4 = (a: Vec4): Vec4 => {
  const l = len4(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l, a[3] / l] : [0, 0, 0, 0];
};
/** Minkowski inner product with signature (-,+,+,+). */
export const mdot = (a: Vec4, b: Vec4): number => -a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
/** Normalise a spacelike vector to Minkowski unit length: <v,v> = +1. */
export const mnorm4 = (a: Vec4): Vec4 => {
  const m = mdot(a, a);
  const l = Math.sqrt(Math.max(m, 1e-30));
  return [a[0] / l, a[1] / l, a[2] / l, a[3] / l];
};

/** 3D cross product inside the spatial part of a Vec4 (used for tangent frames). */
export const spatialCross = (a: Vec4, b: Vec4): Vec4 => {
  const x = a[2] * b[3] - a[3] * b[2];
  const y = a[3] * b[1] - a[1] * b[3];
  const z = a[1] * b[2] - a[2] * b[1];
  return [0, x, y, z];
};

/** 4D "cross product": the unique vector orthogonal to a, b, c with det[a;b;c;d] = |d|^2. */
export const cross4 = (a: Vec4, b: Vec4, c: Vec4): Vec4 => {
  const det3 = (
    m: [number, number, number, number, number, number, number, number, number],
  ): number =>
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6]);
  const rows = [a, b, c];
  const out: Vec4 = [0, 0, 0, 0];
  for (let col = 0; col < 4; col++) {
    const m: number[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) if (c !== col) m.push(rows[r][c]);
    }
    out[col] = (col % 2 === 0 ? -1 : 1) * det3(m as [number, number, number, number, number, number, number, number, number]);
  }
  return out;
};

/** Determinant of a 4x4 matrix given as 4 rows. */
export const det4rows = (r: Vec4[]): number => {
  let det = 0;
  for (let col = 0; col < 4; col++) {
    const m: number[] = [];
    for (let i = 1; i < 4; i++) for (let j = 0; j < 4; j++) if (j !== col) m.push(r[i][j]);
    const minor =
      m[0] * (m[4] * m[8] - m[5] * m[7]) -
      m[1] * (m[3] * m[8] - m[5] * m[6]) +
      m[2] * (m[3] * m[7] - m[4] * m[6]);
    det += (col % 2 === 0 ? 1 : -1) * r[0][col] * minor;
  }
  return det;
};

/* ------------------------------------------------------------------ Mat4 (column-major) */

export const identity4 = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Build a column-major Mat4 from rows: rows[row][col]. */
export const mat4FromRows = (rows: Vec4[]): Mat4 => {
  const m = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[c * 4 + r] = rows[r][c];
  return m;
};

/** Extract rows from a column-major Mat4. */
export const rowsFromMat4 = (m: Mat4): Vec4[] => {
  const rows: Vec4[] = [];
  for (let r = 0; r < 4; r++) rows.push([m[r], m[4 + r], m[8 + r], m[12 + r]]);
  return rows;
};

/** Matrix product a * b (apply b first, then a). */
export const mulMat4 = (a: Mat4, b: Mat4): Mat4 => {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
};

export const mulMat4Vec = (m: Mat4, v: Vec4): Vec4 => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
  m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
];

export const transpose4 = (m: Mat4): Mat4 => {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = m[r * 4 + c];
  return out;
};

/** Max absolute difference between two matrices. */
export const mat4Diff = (a: Mat4, b: Mat4): number => {
  let d = 0;
  for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
  return d;
};

/* ------------------------------------------------------------------ Mat3 (column-major) */

export const identity3 = (): Mat3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Build a column-major Mat3 from three column vectors. */
export const mat3FromColumns = (c0: Vec3, c1: Vec3, c2: Vec3): Mat3 => [
  c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2],
];

/** Build a column-major Mat3 from rows. */
export const mat3FromRows = (r0: Vec3, r1: Vec3, r2: Vec3): Mat3 => [
  r0[0], r1[0], r2[0], r0[1], r1[1], r2[1], r0[2], r1[2], r2[2],
];

export const mulMat3 = (a: Mat3, b: Mat3): Mat3 => {
  const out = new Array<number>(9);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[k * 3 + r] * b[c * 3 + k];
      out[c * 3 + r] = s;
    }
  }
  return out;
};

export const mulMat3Vec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

export const transpose3 = (m: Mat3): Mat3 => {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[c * 3 + r] = m[r * 3 + c];
  return out;
};

export const embedMat3 = (m: Mat3): Mat4 => [
  m[0], m[1], m[2], 0,
  m[3], m[4], m[5], 0,
  m[6], m[7], m[8], 0,
  0, 0, 0, 1,
];
