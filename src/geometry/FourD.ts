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
    const hitKeys = new Set<string>();
    for (let i = 0; i < face.length; i++) {
      const a = vertices[face[i]];
      const b = vertices[face[(i + 1) % face.length]];
      const c = cross(a, b);
      if (c) {
        const k = key(c);
        // When the hyperplane passes exactly through a vertex, both incident edges of
        // the face report that vertex. Count it once, otherwise a real boundary segment
        // between two on-plane vertices collapses into a zero-length segment [v, v].
        if (!hitKeys.has(k)) {
          hitKeys.add(k);
          hits.push([c[0], c[1], c[2]]);
          pointMap.set(k, [c[0], c[1], c[2]]);
        }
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

/* ------------------------------------------------------------ section classification */

/** Boundary graph of a 3D cross-section, built from the actual segments. */
export interface SectionGraph {
  vertices: Vec3[];
  edges: [number, number][];
  /** Sorted vertex degrees. */
  degrees: number[];
  components: number;
  /** Length of the shortest cycle (0 when the graph is a forest). */
  girth: number;
  /** Faces of the convex boundary via Euler: V − E + F = 2 for a connected planar 3-polytope graph. */
  faces: number;
}

export interface SectionShape extends SectionGraph {
  name: string;
  kind: 'empty' | 'degenerate' | 'polygon' | 'polyhedron';
}

/** Build the boundary graph of a slice from its segments (never from a point count). */
export function sectionGraph(slice: Slice3D): SectionGraph {
  const keyOf = (p: Vec3): string => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
  const index = new Map<string, number>();
  const vertices: Vec3[] = [];
  const addPoint = (p: Vec3): number => {
    const k = keyOf(p);
    const existing = index.get(k);
    if (existing !== undefined) return existing;
    const id = vertices.length;
    vertices.push([p[0], p[1], p[2]]);
    index.set(k, id);
    return id;
  };
  for (const p of slice.points) addPoint(p);
  const edgeSet = new Set<string>();
  const edges: [number, number][] = [];
  for (const [a, b] of slice.segments) {
    const ia = addPoint(a);
    const ib = addPoint(b);
    if (ia === ib) continue;
    const lo = Math.min(ia, ib);
    const hi = Math.max(ia, ib);
    const k = `${lo}-${hi}`;
    if (edgeSet.has(k)) continue;
    edgeSet.add(k);
    edges.push([lo, hi]);
  }
  const adj: number[][] = vertices.map(() => []);
  for (const [a, b] of edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  const degrees = adj.map((l) => l.length).sort((x, y) => x - y);
  // connected components
  const comp = new Array<number>(vertices.length).fill(-1);
  let components = 0;
  for (let s = 0; s < vertices.length; s++) {
    if (comp[s] >= 0) continue;
    const stack: number[] = [s];
    comp[s] = components;
    while (stack.length) {
      const v = stack.pop() as number;
      for (const w of adj[v]) {
        if (comp[w] < 0) {
          comp[w] = components;
          stack.push(w);
        }
      }
    }
    components++;
  }
  // girth: BFS from every vertex, shortest cycle through a non-tree edge
  let girth = 0;
  const dist = new Array<number>(vertices.length).fill(-1);
  const parent = new Array<number>(vertices.length).fill(-1);
  for (let s = 0; s < vertices.length; s++) {
    dist.fill(-1);
    parent.fill(-1);
    dist[s] = 0;
    const queue: number[] = [s];
    for (let h = 0; h < queue.length; h++) {
      const v = queue[h];
      for (const w of adj[v]) {
        if (dist[w] < 0) {
          dist[w] = dist[v] + 1;
          parent[w] = v;
          queue.push(w);
        } else if (parent[v] !== w && parent[w] !== v) {
          const c = dist[v] + dist[w] + 1;
          if (girth === 0 || c < girth) girth = c;
        }
      }
    }
  }
  const V = vertices.length;
  const E = edges.length;
  const faces = components === 1 && V >= 3 ? E - V + 2 : 0;
  return { vertices, edges, degrees, components, girth, faces };
}

function summarizeDegrees(degrees: number[]): string {
  const counts = new Map<number, number>();
  for (const d of degrees) counts.set(d, (counts.get(d) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([d, c]) => `${c}×${d}`)
    .join(' ');
}

/**
 * Name a cross-section by its graph structure: (V, E, degree sequence, girth, faces).
 * Two different solids with the same vertex count are told apart, and a degenerate
 * slice (point, segment, flat polygon, face-contacting hyperplane) is reported as such.
 */
export function classifySection(slice: Slice3D, offset = 0): SectionShape {
  const g = sectionGraph(slice);
  const V = g.vertices.length;
  const E = g.edges.length;
  const base: SectionGraph = g;
  if (V === 0) {
    return Math.abs(Math.abs(offset) - 1) < 1e-9
      ? { ...base, kind: 'degenerate', name: `退化：超平面与三维面重合（c = ${offset.toFixed(2)}）` }
      : { ...base, kind: 'empty', name: '空（超平面不与超立方体相交）' };
  }
  if (V === 1) return { ...base, kind: 'degenerate', name: '退化：只经过一个顶点（点）' };
  if (V === 2 && E === 1) return { ...base, kind: 'degenerate', name: '退化：与一条棱相切（线段）' };
  if (g.faces < 4) return { ...base, kind: 'polygon', name: `退化：平面多边形（${V} 顶点 / ${E} 棱）` };
  const sig = `${V}|${E}|${g.degrees.join('')}`;
  const names: Record<string, string> = {
    '4|6|3333': '四面体（4 顶点 / 6 棱 / 4 面）',
    '5|8|33334': '四棱锥（5 顶点 / 8 棱 / 5 面）',
    '6|9|333333': '三棱柱（6 顶点 / 9 棱 / 5 面）',
    '6|12|444444': '八面体（6 顶点 / 12 棱 / 8 面）',
    '8|12|33333333': '平行六面体（立方体类：8 顶点 / 12 棱 / 6 面）',
    '12|24|444444444444': '立方八面体（12 顶点 / 24 棱 / 14 面）',
  };
  if (sig === '12|18|333333333333') {
    // same (V, E, 3-regular) signature; separated by the girth: triangles vs 4-cycles
    const nm = g.girth === 4 ? '六棱柱（12 顶点 / 18 棱 / 8 面）' : '截角四面体（12 顶点 / 18 棱 / 8 面）';
    return { ...base, kind: 'polyhedron', name: nm };
  }
  if (names[sig]) return { ...base, kind: 'polyhedron', name: names[sig] };
  return {
    ...base,
    kind: 'polyhedron',
    name: `凸多面体（${V} 顶点 / ${E} 棱 / ${g.faces} 面；顶点度数 ${summarizeDegrees(g.degrees)}）`,
  };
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
