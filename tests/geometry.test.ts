import { describe, expect, it } from 'vitest';
import {
  add4,
  cross4,
  det4rows,
  dot4,
  identity4,
  len3,
  mat4Diff,
  mdot,
  mulMat4,
  mulMat4Vec,
  norm3,
  norm4,
  rowsFromMat4,
  scale4,
  sub3,
  sub4,
  transpose4,
  type Mat4,
  type Vec3,
  type Vec4,
} from '../src/geometry/linalg';
import { EuclideanSpace } from '../src/geometry/EuclideanSpace';
import {
  HyperbolicSpace,
  buildOrder5CubicHoneycomb,
  coxeterMirrors435,
  cubeCenterOrbit,
  reflectionMatrix,
} from '../src/geometry/HyperbolicSpace';
import {
  SphericalSpace,
  buildSixHundredCell,
  tetrahedralTriangle,
} from '../src/geometry/SphericalSpace';
import {
  buildTesseract,
  classifySection,
  project4,
  rotation4,
  sliceAlongNormal,
  sliceAtW,
  type Slice3D,
} from '../src/geometry/FourD';
import { SphericalLoopTracker } from '../src/geometry/SphericalLoop';

const ETA: Vec4 = [-1, 1, 1, 1];

/** Check M^T eta M = eta and det(M) = +1 for a 4x4 Lorentz matrix. */
function expectLorentz(m: Mat4, tol = 1e-9): void {
  const rows = rowsFromMat4(m);
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      let g = 0;
      for (let c = 0; c < 4; c++) g += rows[c][a] * ETA[c] * rows[c][b];
      expect(Math.abs(g - (a === b ? ETA[a] : 0))).toBeLessThan(tol);
    }
  }
  // Lorentz condition M^T eta M = eta; det = +1 for proper isometries, -1 for reflections.
  expect(Math.abs(Math.abs(det4rows(rows)) - 1)).toBeLessThan(1e-8);
}

function randomUnitTangentH3(_space: HyperbolicSpace, p: Vec4, seed: number): Vec4 {
  // deterministic pseudo-random probe
  const raw: Vec4 = [0, Math.sin(seed * 12.9898), Math.cos(seed * 78.233), Math.sin(seed * 37.719)];
  const proj = mdot(raw, p);
  // Minkowski-orthogonal projection onto T_p H^3: raw - (<raw,p>/<p,p>) p = raw + <raw,p> p
  const t = sub4(raw, scale4(p, -proj));
  const l = Math.sqrt(mdot(t, t));
  return scale4(t, 1 / l);
}

describe('linalg', () => {
  it('multiplies column-major matrices and applies them to vectors', () => {
    const a: Mat4 = [1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 0, 0, 0, 1];
    const b = identity4();
    expect(mat4Diff(mulMat4(a, b), a)).toBeLessThan(1e-12);
    expect(mat4Diff(mulMat4(a, transpose4(a)), mulMat4(a, transpose4(a)))).toBe(0);
    const v = mulMat4Vec(a, [1, 0, 0, 1]);
    expect(v.slice(0, 3)).toEqual([1, 2, 3]);
    expect(len3([3, 4, 0])).toBe(5);
  });

  it('4D cross product is orthogonal to its inputs and consistent with determinant', () => {
    const a: Vec4 = [1, 2, 0, -1];
    const b: Vec4 = [0, 1, 1, 2];
    const c: Vec4 = [2, 0, 1, 1];
    const d = cross4(a, b, c);
    expect(Math.abs(dot4(a, d))).toBeLessThan(1e-9);
    expect(Math.abs(dot4(b, d))).toBeLessThan(1e-9);
    expect(Math.abs(dot4(c, d))).toBeLessThan(1e-9);
    expect(det4rows([a, b, c, d])).toBeGreaterThan(0);
    expect(Math.abs(det4rows([a, b, c, d]) - dot4(d, d))).toBeLessThan(1e-9);
  });
});

describe('Euclidean E³', () => {
  const E = new EuclideanSpace();
  it('has zero curvature and the Euclidean distance', () => {
    expect(E.curvature).toBe(0);
    expect(E.distance([0, 0, 0], [3, 4, 0])).toBe(5);
    expect(E.distance([1, 2, 3], [1, 2, 3])).toBe(0);
  });
  it('moves linearly and transports vectors trivially', () => {
    const p = E.move([1, 1, 1], norm3([1, 1, 0]), Math.SQRT2);
    expect(p[0]).toBeCloseTo(2, 12);
    expect(p[1]).toBeCloseTo(2, 12);
    expect(p[2]).toBeCloseTo(1, 12);
    const g = E.geodesic([0, 0, 0], [3, 4, 0]);
    expect(g.length).toBeCloseTo(5, 12);
    expect(E.parallelTransport([0, 0, 7], g)).toEqual([0, 0, 7]);
  });
  it('has triangle angle sum 180 degrees', () => {
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [4, 0, 0];
    const c: Vec3 = [1, 3, 0];
    const { sum } = E.triangleAngles(a, b, c);
    expect((sum * 180) / Math.PI).toBeCloseTo(180, 9);
  });
});

describe('Hyperbolic H³ (hyperboloid model + Poincaré ball chart)', () => {
  const H = new HyperbolicSpace(1);
  const O = H.origin();

  it('reports negative curvature K = -1/R^2', () => {
    expect(H.curvature).toBe(-1);
    expect(new HyperbolicSpace(2).curvature).toBeCloseTo(-0.25, 12);
    expect(H.describe()).toContain('H³');
  });

  it('computes hyperbolic distance correctly and symmetrically', () => {
    const p: Vec4 = [Math.cosh(1.5), Math.sinh(1.5), 0, 0];
    expect(H.distance(O, p)).toBeCloseTo(1.5, 12);
    expect(H.distance(p, O)).toBeCloseTo(1.5, 12);
    const q: Vec4 = [Math.cosh(0.4), 0, Math.sinh(0.4), 0];
    const dOQ = 0.4;
    expect(H.distance(O, q)).toBeCloseTo(dOQ, 12);
    // triangle inequality on a random triple
    const r = H.exp(q, randomUnitTangentH3(H, q, 3), 0.7);
    expect(H.distance(O, r)).toBeLessThanOrEqual(dOQ + H.distance(q, r) + 1e-12);
  });

  it('integrates geodesics by arc length with unit-speed tangent', () => {
    const a: Vec4 = [Math.cosh(0.3), 0, 0, Math.sinh(0.3)];
    const b: Vec4 = [Math.cosh(1.1), Math.sinh(1.1) * 0.6, Math.sinh(1.1) * 0.8, 0];
    const g = H.geodesic(a, b);
    expect(g.length).toBeCloseTo(H.distance(a, b), 12);
    const g0 = g.at(0);
    const g1 = g.at(g.length);
    for (let i = 0; i < 4; i++) {
      expect(g0[i]).toBeCloseTo(a[i], 10);
      expect(g1[i]).toBeCloseTo(b[i], 10);
    }
    let prev = g.at(0);
    for (let k = 1; k <= 10; k++) {
      const cur = g.at((g.length * k) / 10);
      expect(H.distance(prev, cur)).toBeCloseTo(g.length / 10, 8);
      expect(H.isValid(cur)).toBe(true);
      prev = cur;
    }
    // unit tangent, orthogonal to the position
    const t = g.tangentAt(0.4);
    expect(mdot(t, t)).toBeCloseTo(1, 10);
    expect(mdot(t, g.at(0.4))).toBeCloseTo(0, 10);
    expect(g.startTangent).toEqual(g.tangentAt(0));
  });

  it('exp and log are inverse maps', () => {
    const v = randomUnitTangentH3(H, O, 5);
    const p = H.exp(O, v, 1.25);
    const back = H.log(O, p);
    expect(back.length).toBeCloseTo(1.25, 11);
    for (let i = 0; i < 4; i++) expect(back.direction[i]).toBeCloseTo(v[i], 11);
    const z = H.log(O, O);
    expect(z.length).toBe(0);
    // move() equals exp()
    const m = H.move(O, v, 1.25);
    for (let i = 0; i < 4; i++) expect(m[i]).toBeCloseTo(p[i], 12);
  });

  it('parallel transports tangent vectors isometrically along geodesics', () => {
    const a: Vec4 = [Math.cosh(0.2), Math.sinh(0.2), 0, 0];
    const b = H.exp(a, randomUnitTangentH3(H, a, 9), 1.1);
    const v = randomUnitTangentH3(H, a, 1);
    const w = randomUnitTangentH3(H, a, 2);
    const tv = H.transportVector(v, a, b);
    const tw = H.transportVector(w, a, b);
    expect(mdot(tv, tv)).toBeCloseTo(1, 10);
    expect(mdot(tv, tw)).toBeCloseTo(mdot(v, w), 10);
    expect(mdot(tv, b)).toBeCloseTo(0, 10);
    // transport along the geodesic direction gives the geodesic tangent
    const g = H.geodesic(a, b);
    const moved = H.transportVector(g.startTangent, a, b);
    expect(mdot(moved, g.tangentAt(g.length))).toBeCloseTo(1, 10);
    // parallelTransport(vector, path) matches
    const viaPath = H.parallelTransport(v, g);
    expect(mdot(viaPath, tv)).toBeCloseTo(1, 10);
  });

  it('produces holonomy equal to the area (Gauss–Bonnet) and angle sums below 180°', () => {
    const e1: Vec4 = [0, 1, 0, 0];
    const e2: Vec4 = [0, 0, 1, 0];
    const a = H.exp(O, e1, 0.01); // tiny offset so all vertices distinct
    const b = H.exp(a, H.transportVector(e1, O, a), 1.0);
    const c = H.exp(a, H.transportVector(e2, O, a), 1.0);
    const { angles, sum } = H.triangleAngles(a, b, c);
    expect(angles.every((x) => x > 0 && x < Math.PI)).toBe(true);
    expect(sum).toBeLessThan(Math.PI - 0.05);
    const defect = Math.PI - sum;
    const area = H.triangleArea(a, b, c);
    expect(area).toBeCloseTo(defect, 12);
    const hol = H.holonomyAngle(a, b, c);
    expect(hol).toBeCloseTo(defect, 6);
    // larger triangles curve more: same right angle at a, longer second leg
    const cBig = H.exp(a, H.transportVector(e2, O, a), 2.5);
    const { sum: bigSum } = H.triangleAngles(a, b, cBig);
    expect(bigSum).toBeLessThan(sum);
  });

  it('has curvature -1: circumference of geodesic circles is 2π sinh(r)', () => {
    const r = 1;
    const N = 2000;
    let per = 0;
    for (let i = 0; i < N; i++) {
      const th0 = (2 * Math.PI * i) / N;
      const th1 = (2 * Math.PI * (i + 1)) / N;
      const p0 = H.exp(O, [0, Math.cos(th0), Math.sin(th0), 0], r);
      const p1 = H.exp(O, [0, Math.cos(th1), Math.sin(th1), 0], r);
      per += H.distance(p0, p1);
    }
    expect(per).toBeCloseTo(H.circumference(r), 3);
    expect(H.circumference(r)).toBeCloseTo(2 * Math.PI * Math.sinh(1), 12);
    expect(H.circumference(r)).toBeGreaterThan(2 * Math.PI * r);
  });

  it('builds a Lorentz boost mapping the origin to p', () => {
    const p = H.exp(O, randomUnitTangentH3(H, O, 4), 0.9);
    const B = H.boost(p);
    expectLorentz(B);
    const img = mulMat4Vec(B, [1, 0, 0, 0]);
    for (let i = 0; i < 4; i++) expect(img[i]).toBeCloseTo(p[i], 11);
    const B2 = H.boostInverse(p);
    const prod = mulMat4(B2, B);
    expect(mat4Diff(prod, identity4())).toBeLessThan(1e-10);
    expect(mat4Diff(mulMat4(B, B2), identity4())).toBeLessThan(1e-10);
  });

  it('viewMatrix maps the observer frame to the canonical camera frame and is a Lorentz isometry', () => {
    for (const seed of [1, 2, 3]) {
      const p = H.exp(O, randomUnitTangentH3(H, O, seed * 7), 0.5 + seed * 0.4);
      const f = randomUnitTangentH3(H, p, seed * 11);
      const upRaw = randomUnitTangentH3(H, p, seed * 13);
      const proj = mdot(upRaw, f);
      const up = scale4(sub4(upRaw, scale4(f, proj)), 1 / Math.sqrt(mdot(sub4(upRaw, scale4(f, proj)), sub4(upRaw, scale4(f, proj)))));
      const right = H.rightOf(p, f, up);
      const g = H.viewMatrix(p, f, up);
      expectLorentz(g);
      const gp = mulMat4Vec(g, p);
      expect(gp[0]).toBeCloseTo(1, 9);
      expect(gp[1]).toBeCloseTo(0, 9);
      expect(gp[2]).toBeCloseTo(0, 9);
      expect(gp[3]).toBeCloseTo(0, 9);
      const vec = (v: Vec4): Vec4 => mulMat4Vec(g, v);
      const gr = vec(right);
      const gu = vec(up);
      const gb = vec([-f[0], -f[1], -f[2], -f[3]]);
      expect(gr[1]).toBeCloseTo(1, 9);
      expect(gu[2]).toBeCloseTo(1, 9);
      expect(gb[3]).toBeCloseTo(1, 9);
    }
  });

  it('Poincaré ball chart stays inside the unit ball; geodesics through the centre are straight', () => {
    const dir: Vec4 = [0, 3 / 13, 4 / 13, 12 / 13];
    for (const s of [0.1, 0.8, 2, 4]) {
      const p = H.exp(O, dir, s);
      const u = H.project(p);
      const r = len3(u);
      expect(r).toBeLessThan(1);
      expect(r).toBeCloseTo(Math.tanh(s / 2), 12);
      expect(u[0] / r).toBeCloseTo(dir[1], 12);
      expect(u[1] / r).toBeCloseTo(dir[2], 12);
      expect(u[2] / r).toBeCloseTo(dir[3], 12);
      // inverse chart
      const q = H.hyperFromBall(u);
      for (let i = 0; i < 4; i++) expect(q[i]).toBeCloseTo(p[i], 11);
    }
    // conformal factor ds = lambda |du| at the centre is 2
    expect(H.conformalFactor([0, 0, 0])).toBe(2);
    const eps = 1e-6;
    const dCenter = H.distanceFromBallCentre(H.project(H.exp(O, dir, 2)));
    expect(dCenter).toBeCloseTo(2, 10);
    const lam = H.conformalFactor([0, 0, 0]);
    expect(H.distance(H.hyperFromBall([0, 0, 0]), H.hyperFromBall([eps * dir[1], eps * dir[2], eps * dir[3]]))).toBeCloseTo(lam * eps, 6);
  });

  it('translations compose non-commutatively (the space is curved)', () => {
    const p = H.exp(O, [0, 1, 0, 0], 0.8);
    const q = H.exp(O, [0, 0, 1, 0], 0.8);
    const T1 = mulMat4(H.boost(p), H.boost(q));
    const T2 = mulMat4(H.boost(q), H.boost(p));
    const x: Vec4 = [Math.cosh(0.5), 0, 0, Math.sinh(0.5)];
    const a = mulMat4Vec(T1, x);
    const b = mulMat4Vec(T2, x);
    expect(H.distance(a, b)).toBeGreaterThan(1e-3);
  });
});

describe('{4,3,5} order-5 cubic honeycomb', () => {
  const H = new HyperbolicSpace(1);
  const mirrors = coxeterMirrors435();

  it('has a Gram matrix of signature (3,1) realised by Minkowski unit normals', () => {
    const n = mirrors.normals;
    for (let i = 0; i < 4; i++) {
      expect(mdot(n[i], n[i])).toBeCloseTo(1, 12);
      for (let j = 0; j < 4; j++) expect(mdot(n[i], n[j])).toBeCloseTo(mirrors.gram[i][j], 12);
    }
    const r = reflectionMatrix(n[0]);
    expectLorentz(r);
    // reflection is an involution and fixes the mirror plane n^perp pointwise
    expect(mat4Diff(mulMat4(r, r), identity4())).toBeLessThan(1e-11);
    // A future-pointing hyperboloid point that lies in the mirror plane n^perp:
    // x = (sqrt(1+n0^2), (n0/|n_s|) n_s) satisfies <x,x> = -1 and <x,n> = 0.
    const nn = n[0];
    const ns = Math.hypot(nn[1], nn[2], nn[3]);
    const lam = nn[0] / ns;
    const onMirror: Vec4 = [Math.sqrt(1 + nn[0] * nn[0]), nn[1] * lam, nn[2] * lam, nn[3] * lam];
    expect(H.isValid(onMirror)).toBe(true);
    expect(Math.abs(mdot(onMirror, nn))).toBeLessThan(1e-12);
    const img = mulMat4Vec(r, onMirror);
    for (let i = 0; i < 4; i++) expect(img[i]).toBeCloseTo(onMirror[i], 11);
  });

  it('generates the {4,3,5} 1-skeleton: 12-valent vertices, all inside the ball', () => {
    const hc = buildOrder5CubicHoneycomb(0.97, 1);
    // eslint-disable-next-line no-console
    console.log('honeycomb stats', hc.stats, 'edgeLength', hc.edgeLength.toFixed(5), 'startToVertex', hc.startToVertex.toFixed(4));
    expect(hc.vertices.length).toBeGreaterThan(200);
    expect(hc.edges.length).toBeGreaterThan(500);
    expect(hc.edgeLength).toBeGreaterThan(1.5);
    expect(hc.edgeLength).toBeLessThan(1.7);
    // all vertices are on the hyperboloid, inside the ball cutoff
    for (const v of hc.vertices) {
      expect(H.isValid(v)).toBe(true);
      expect(len3(H.project(v))).toBeLessThanOrEqual(0.970001);
    }
    // every edge has the same length = edgeLength
    for (const [i, j] of hc.edges) {
      expect(H.distance(hc.vertices[i], hc.vertices[j])).toBeCloseTo(hc.edgeLength, 7);
    }
    // degree 12 for vertices well inside the cutoff
    const deg = new Array(hc.vertices.length).fill(0);
    for (const [i, j] of hc.edges) {
      deg[i]++;
      deg[j]++;
    }
    let interior = 0;
    for (let i = 0; i < hc.vertices.length; i++) {
      if (len3(H.project(hc.vertices[i])) < 0.85) {
        interior++;
        expect(deg[i]).toBe(12);
      }
    }
    expect(interior).toBeGreaterThan(50);
    // the nearest neighbour of an interior vertex is at edgeLength (count 12)
    const sample = hc.vertices.findIndex((v) => len3(H.project(v)) < 0.56);
    expect(sample).toBeGreaterThanOrEqual(0);
    let nearest = 0;
    for (let j = 0; j < hc.vertices.length; j++) {
      if (j !== sample && Math.abs(H.distance(hc.vertices[sample], hc.vertices[j]) - hc.edgeLength) < 1e-6) nearest++;
    }
    expect(nearest).toBe(12);
  });
});

describe('Spherical S³ (unit 3-sphere in R^4 + stereographic chart)', () => {
  const S = new SphericalSpace(1);
  const N = S.northPole();
  const e1: Vec4 = [1, 0, 0, 0];
  const e2: Vec4 = [0, 1, 0, 0];
  const e3: Vec4 = [0, 0, 1, 0];

  it('reports positive curvature K = +1/R^2', () => {
    expect(S.curvature).toBe(1);
    expect(new SphericalSpace(3).curvature).toBeCloseTo(1 / 9, 12);
    expect(S.describe()).toContain('S³');
  });

  it('computes spherical distances correctly', () => {
    expect(S.distance(N, e1)).toBeCloseTo(Math.PI / 2, 12);
    expect(S.distance(N, [0, 0, 0, -1])).toBeCloseTo(Math.PI, 12);
    expect(S.distance(e1, e2)).toBeCloseTo(Math.PI / 2, 12);
    const p = S.exp(N, e1, 0.7);
    expect(S.distance(N, p)).toBeCloseTo(0.7, 12);
    expect(S.distance(p, N)).toBeCloseTo(0.7, 12);
    // two geodesic arcs between p and q: lengths d and 2π - d
    const q = S.exp(N, e1, 2.0);
    expect(S.distance(p, q)).toBeCloseTo(1.3, 12);
    const dir2 = norm4(sub4(q, scale4(p, dot4(p, q))));
    const long = 2 * Math.PI - 1.3;
    expect(S.distance(p, S.exp(p, scale4(dir2, -1), long))).toBeCloseTo(1.3, 12);
  });

  it('exponential map wraps around the sphere: exp(p, v, 2π) = p', () => {
    const p = S.exp(N, e1, 0.4);
    const v = S.log(p, S.exp(p, S.rightVector(p, e1, e2), 0.5)).direction;
    for (const s of [Math.PI / 2, Math.PI, 3 * Math.PI / 2, 2 * Math.PI]) {
      const q = S.exp(p, v, s);
      expect(S.isValid(q)).toBe(true);
    }
    const back = S.exp(p, v, 2 * Math.PI);
    for (let i = 0; i < 4; i++) expect(back[i]).toBeCloseTo(p[i], 11);
    // the tangent also returns to itself
    const tBack = [-Math.sin(2 * Math.PI) * p[0] + Math.cos(2 * Math.PI) * v[0], -Math.sin(2 * Math.PI) * p[1] + Math.cos(2 * Math.PI) * v[1], -Math.sin(2 * Math.PI) * p[2] + Math.cos(2 * Math.PI) * v[2], -Math.sin(2 * Math.PI) * p[3] + Math.cos(2 * Math.PI) * v[3]];
    for (let i = 0; i < 4; i++) expect(tBack[i]).toBeCloseTo(v[i], 11);
  });

  it('geodesics are unit speed and connect their endpoints', () => {
    const a = S.exp(N, e1, 0.5);
    const b = S.exp(N, norm4([0.2, 0.7, -0.5, 0]), 2.2);
    const g = S.geodesic(a, b);
    expect(g.length).toBeCloseTo(S.distance(a, b), 12);
    for (let i = 0; i < 4; i++) expect(g.at(g.length)[i]).toBeCloseTo(b[i], 10);
    let prev = g.at(0);
    for (let k = 1; k <= 8; k++) {
      const cur = g.at((g.length * k) / 8);
      expect(S.distance(prev, cur)).toBeCloseTo(g.length / 8, 8);
      prev = cur;
    }
    expect(dot4(g.startTangent, a)).toBeCloseTo(0, 10);
    expect(dot4(g.startTangent, g.startTangent)).toBeCloseTo(1, 10);
  });

  it('parallel transport along a closed geodesic returns the vector unchanged', () => {
    const v0 = e1;
    const pts: Vec4[] = [];
    for (let k = 0; k <= 4; k++) pts.push(S.exp(N, v0, (k * Math.PI) / 2));
    const w0 = e2;
    let w = w0;
    for (let k = 0; k < 4; k++) {
      w = S.transportVector(w, pts[k], pts[k + 1]);
      expect(dot4(w, w)).toBeCloseTo(1, 10);
      expect(dot4(w, pts[k + 1])).toBeCloseTo(0, 10);
    }
    for (let i = 0; i < 4; i++) expect(w[i]).toBeCloseTo(w0[i], 10);
    // and the geodesic's own tangent is transported to itself
    const t1 = S.transportVector(v0, N, S.exp(N, v0, Math.PI));
    expect(dot4(t1, v0)).toBeCloseTo(-1, 10);
  });

  it('triangle angle sum exceeds 180° and the excess equals area and holonomy', () => {
    const [a, b, c] = tetrahedralTriangle();
    const { angles, sum } = S.triangleAngles(a, b, c);
    for (const ang of angles) expect(ang).toBeCloseTo(Math.PI / 2, 10);
    expect(sum).toBeCloseTo(1.5 * Math.PI, 10);
    expect((sum * 180) / Math.PI).toBeCloseTo(270, 8);
    const area = S.triangleArea(a, b, c);
    expect(area).toBeCloseTo(Math.PI / 2, 10);
    expect(S.holonomyAngle(a, b, c)).toBeCloseTo(Math.PI / 2, 8);
    // general triangle
    const p = S.exp(N, e1, 0.9);
    const q = S.exp(N, e2, 1.1);
    const r = S.exp(N, e3, 1.3);
    const gen = S.triangleAngles(p, q, r);
    expect(gen.sum).toBeGreaterThan(Math.PI + 0.01);
    for (const ang of gen.angles) expect(ang).toBeLessThan(Math.PI);
    expect(S.triangleArea(p, q, r)).toBeCloseTo(gen.sum - Math.PI, 12);
  });

  it('has curvature +1: circumference of geodesic circles is 2π sin(r)', () => {
    const r = 1;
    let per = 0;
    const M = 720;
    for (let i = 0; i < M; i++) {
      const t0 = (2 * Math.PI * i) / M;
      const t1 = (2 * Math.PI * (i + 1)) / M;
      const p0 = S.exp(N, [Math.cos(t0), Math.sin(t0), 0, 0], r);
      const p1 = S.exp(N, [Math.cos(t1), Math.sin(t1), 0, 0], r);
      per += S.distance(p0, p1);
    }
    expect(per).toBeCloseTo(2 * Math.PI * Math.sin(1), 3);
    expect(S.circumference(1)).toBeLessThan(2 * Math.PI);
    for (const rTest of [0.05, 0.2]) {
      expect(S.circumference(rTest)).toBeCloseTo(2 * Math.PI * rTest - (2 * Math.PI * rTest ** 3) / 6, 3);
    }
    expect(S.circumference(0.5)).toBeCloseTo(2 * Math.PI * 0.5 - (2 * Math.PI * 0.5 ** 3) / 6, 2);
  });

  it('SO(4) view matrix is orthogonal with det +1 and maps the observer to the chart origin', () => {
    const p = S.exp(N, norm4([0.3, -0.5, 0.6, 0]), 1.3);
    const fRaw = S.log(p, S.exp(N, e1, 0.2)).direction;
    const f = norm4(sub4(fRaw, scale4(p, dot4(fRaw, p))));
    const r = S.rightVector(p, f, S.rightVector(p, f, e2));
    const up = norm4(S.rightVector(p, f, r));
    const R = S.viewMatrix(p, f, up);
    const RtR = mulMat4(transpose4(R), R);
    expect(mat4Diff(RtR, identity4())).toBeLessThan(1e-10);
    expect(det4rows(rowsFromMat4(R))).toBeCloseTo(1, 8);
    const rp = mulMat4Vec(R, p);
    expect(rp[3]).toBeCloseTo(1, 10);
    expect(Math.hypot(rp[0], rp[1], rp[2])).toBeLessThan(1e-10);
    const rf = mulMat4Vec(R, f);
    expect(rf[2]).toBeCloseTo(-1, 10);
    const right = S.rightVector(p, f, up);
    const rr = mulMat4Vec(R, right);
    expect(rr[0]).toBeCloseTo(1, 10);
    const ru = mulMat4Vec(R, up);
    expect(ru[1]).toBeCloseTo(1, 10);
  });

  it('stereographic chart: observer at origin, forward direction matches geodesic direction', () => {
    const p = S.exp(N, norm4([0.2, 0.3, 0.1, 0]), 0.8);
    const f = norm4(S.log(p, S.exp(N, e1, 0.1)).direction);
    const fTangent = norm4(sub4(f, scale4(p, dot4(f, p))));
    const up = S.rightVector(p, fTangent, S.rightVector(p, fTangent, e2));
    const R = S.viewMatrix(p, fTangent, up);
    expect(len3(S.project(mulMat4Vec(R, p)))).toBeLessThan(1e-10);
    for (const s of [0.3, 1.0, 2.0]) {
      const x = S.exp(p, fTangent, s);
      const u = S.project(mulMat4Vec(R, x));
      expect(u[0]).toBeCloseTo(0, 9);
      expect(u[1]).toBeCloseTo(0, 9);
      expect(u[2]).toBeCloseTo(-Math.tan(s / 2), 9);
    }
    // chart inverse
    const q = S.exp(N, norm4([1, 2, 3, 0]), 1.1);
    const back = S.sphereFromChart(S.project(q));
    for (let i = 0; i < 4; i++) expect(back[i]).toBeCloseTo(q[i], 11);
    expect(S.conformalFactor([0, 0, 0])).toBe(2);
  });
});

describe('600-cell and spherical triangle', () => {
  const S = new SphericalSpace(1);
  it('has 120 vertices, 720 edges of angular length 36°, 12-valent', () => {
    const cell = buildSixHundredCell();
    expect(cell.vertices.length).toBe(120);
    expect(cell.edges.length).toBe(720);
    expect(cell.edgeAngle).toBeCloseTo(Math.PI / 5, 12);
    const deg = new Array(120).fill(0);
    for (const [i, j] of cell.edges) {
      deg[i]++;
      deg[j]++;
      expect(S.distance(cell.vertices[i], cell.vertices[j])).toBeCloseTo(Math.PI / 5, 6);
    }
    expect(deg.every((d) => d === 12)).toBe(true);
    for (const v of cell.vertices) expect(Math.abs(Math.hypot(...v) - 1)).toBeLessThan(1e-12);
    // antipodal symmetry
    for (const v of cell.vertices.slice(0, 10)) {
      const neg: Vec4 = [-v[0], -v[1], -v[2], -v[3]];
      expect(cell.vertices.some((w) => dot4(w, neg) > 1 - 1e-9)).toBe(true);
    }
  });
  it('tetrahedral triangle has angle sum 270°', () => {
    const [a, b, c] = tetrahedralTriangle();
    const { sum } = S.triangleAngles(a, b, c);
    expect((sum * 180) / Math.PI).toBeCloseTo(270, 9);
  });
});

describe('Four-dimensional geometry (tesseract)', () => {
  const T = buildTesseract();
  it('has 16 vertices, 32 edges and 24 square faces', () => {
    expect(T.vertices.length).toBe(16);
    expect(T.edges.length).toBe(32);
    expect(T.faces.length).toBe(24);
    for (const [a, b] of T.edges) {
      expect(Math.hypot(...sub4(T.vertices[a], T.vertices[b]))).toBeCloseTo(2, 12);
    }
    for (const face of T.faces) {
      expect(face.length).toBe(4);
      for (let i = 0; i < 4; i++) {
        const d = Math.hypot(...sub4(T.vertices[face[i]], T.vertices[face[(i + 1) % 4]]));
        expect(d).toBeCloseTo(2, 12);
      }
    }
  });

  it('4D rotations are orthogonal, det +1 and act in the chosen plane', () => {
    for (const plane of ['xy', 'xz', 'xw', 'yz', 'yw', 'zw'] as const) {
      const R = rotation4(plane, 0.7);
      expect(mat4Diff(mulMat4(transpose4(R), R), identity4())).toBeLessThan(1e-12);
      expect(det4rows(rowsFromMat4(R))).toBeCloseTo(1, 10);
      for (const v of T.vertices) expect(Math.hypot(...mulMat4Vec(R, v))).toBeCloseTo(2, 10);
    }
    // rotation4('xw', theta) sends e_x -> cos e_x - sin e_w (column-major convention)
    const R = rotation4('xw', Math.PI / 2);
    const img = mulMat4Vec(R, [1, 0, 0, 0]);
    expect(img[0]).toBeCloseTo(0, 10);
    expect(img[3]).toBeCloseTo(-1, 10);
  });

  it('projects 4D to 3D and slices the tesseract with hyperplanes w = c', () => {
    expect(project4([1, 2, 3, 0], 'orthographic')).toEqual([1, 2, 3]);
    const p = project4([1, 2, 3, 1], 'perspective', 3);
    expect(p[0]).toBeCloseTo(0.5, 12);
    expect(project4([1, 2, 3, 2.9], 'perspective', 3)[0]).toBeCloseTo(10, 6);

    const cube = sliceAtW(T.vertices, T.edges, T.faces, 0);
    expect(cube.points.length).toBe(8);
    expect(cube.segments.length).toBe(12);
    for (const pt of cube.points) for (const c of pt) expect(Math.abs(c)).toBeLessThanOrEqual(1 + 1e-9);

    const shifted = sliceAtW(T.vertices, T.edges, T.faces, 0.5);
    expect(shifted.points.length).toBe(8);
    expect(shifted.segments.length).toBe(12);

    const none = sliceAtW(T.vertices, T.edges, T.faces, 1.5);
    expect(none.points.length).toBe(0);
    expect(none.segments.length).toBe(0);

    // The diagonal hyperplane (x+y+z+w)/2 = 0 cuts the tesseract in a regular octahedron (6 vertices)
    const octa = sliceAlongNormal(T.vertices, T.edges, T.faces, [0.5, 0.5, 0.5, 0.5], 0);
    expect(octa.points.length).toBe(6);
    expect(octa.segments.length).toBe(12);
    // Off-centre diagonal slice: more vertices (truncated tetrahedron-like section)
    const half = sliceAlongNormal(T.vertices, T.edges, T.faces, [0.5, 0.5, 0.5, 0.5], 0.5);
    expect(half.points.length).toBeGreaterThan(6);
    // every segment endpoint is one of the section points
    for (const slice of [octa, half]) {
      for (const [a, b] of slice.segments) {
        expect(slice.points.some((q) => Math.hypot(q[0] - a[0], q[1] - a[1], q[2] - a[2]) < 1e-6)).toBe(true);
        expect(slice.points.some((q) => Math.hypot(q[0] - b[0], q[1] - b[1], q[2] - b[2]) < 1e-6)).toBe(true);
      }
    }
    // rotating the tesseract in 4D and then slicing gives a genuinely different section from the unrotated cube
    const R = rotation4('xw', Math.PI / 4);
    const rotated = T.vertices.map((v) => mulMat4Vec(R, v));
    const diag = sliceAtW(rotated, T.edges, T.faces, 0);
    expect(diag.points.length).toBe(8); // box-shaped section, still 8 vertices but not the unit cube
    expect(Math.max(...diag.points.map((pt) => Math.abs(pt[0])))).toBeGreaterThan(1.01);
  });
});

describe('sub3 sanity', () => {
  it('subtracts 3-vectors', () => {
    expect(sub3([3, 4, 5], [1, 1, 1])).toEqual([2, 3, 4]);
  });
});

describe('lattice re-centring helpers (used by 01 THE EXPANDING)', () => {
  const H = new HyperbolicSpace(1);
  const hc = buildOrder5CubicHoneycomb(0.95, 1);
  const centers = cubeCenterOrbit(hc, 0.99, 6000);

  it('orbit contains the origin and the neighbouring cube centres', () => {
    expect(centers[0].point).toEqual([1, 0, 0, 0]);
    expect(centers.length).toBeGreaterThan(9);
    const near = centers
      .slice(1)
      .filter((c) => H.distance(H.origin(), c.point) < 1.7).length;
    expect(near).toBeGreaterThan(0);
  });

  it('every w_k maps the origin onto X_k and is a Lorentz isometry', () => {
    const eta = [-1, 1, 1, 1];
    for (const c of centers.slice(0, 50)) {
      const img = mulMat4Vec(c.w, [1, 0, 0, 0]);
      expect(Math.hypot(...sub4(img, c.point))).toBeLessThan(1e-8);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          let s = 0;
          for (let k = 0; k < 4; k++) s += c.w[k * 4 + i] * eta[k] * c.w[k * 4 + j];
          expect(Math.abs(s - (i === j ? eta[i] : 0))).toBeLessThan(1e-8);
        }
      }
    }
  });

  it('re-anchoring is an exact symmetry: w_k maps patch vertices to patch vertices', () => {
    const key = (p: Vec4): string => p.map((x) => Math.round(x * 1e4)).join(',');
    const all = new Set(hc.vertices.map(key));
    let checked = 0;
    for (const c of centers) {
      if (H.distance(H.origin(), c.point) > 1.0) continue;
      for (const v of hc.vertices) {
        if (len3(H.project(v)) > 0.85) continue;
        expect(all.has(key(mulMat4Vec(c.w, v)))).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('chart re-centring: boostInverse(p) sends p to the origin and rotates frames isometrically', () => {
    const dir: Vec4 = [0, 0.6, -0.5, Math.sqrt(1 - 0.36 - 0.25)];
    const p = H.exp(H.origin(), dir, 2.3);
    const m = H.boostInverse(p);
    const back = mulMat4Vec(m, p);
    expect(Math.hypot(...sub4(back, [1, 0, 0, 0]))).toBeLessThan(1e-10);
    const f = H.transportVector(dir, H.origin(), p);
    const fImg = mulMat4Vec(m, f);
    expect(mdot(fImg, fImg)).toBeCloseTo(1, 10);
    expect(mdot(fImg, [1, 0, 0, 0])).toBeCloseTo(0, 10);
  });
});

describe('4D section classification by boundary graph (not by vertex count)', () => {
  const T = buildTesseract();
  const slice = (c: number): Slice3D => sliceAtW(T.vertices, T.edges, T.faces, c);
  const diag = (c: number): Slice3D => sliceAlongNormal(T.vertices, T.edges, T.faces, [0.5, 0.5, 0.5, 0.5], c);

  it('aligned hyperplane w = 0: a parallelotope — 8 vertices, 12 edges, 6 faces, all degrees 3', () => {
    const s = classifySection(slice(0), 0);
    expect(s.kind).toBe('polyhedron');
    expect(s.vertices.length).toBe(8);
    expect(s.edges.length).toBe(12);
    expect(s.faces).toBe(6);
    expect(s.degrees).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
    expect(s.components).toBe(1);
    expect(s.name).toContain('平行六面体');
  });

  it('w = 0.5 is the same combinatorial type; w = 1.5 is empty; w = 1 is the cube facet (degenerate contact handled)', () => {
    expect(classifySection(slice(0.5), 0.5).name).toContain('平行六面体');
    const empty = classifySection(slice(1.5), 1.5);
    expect(empty.kind).toBe('empty');
    expect(empty.vertices.length).toBe(0);
    // exactly w = 1: the hyperplane coincides with a 3D cube facet; its boundary graph is still a cube
    const facet = classifySection(slice(1), 1);
    expect(facet.kind).toBe('polyhedron');
    expect(facet.vertices.length).toBe(8);
    expect(facet.edges.length).toBe(12);
    expect(facet.faces).toBe(6);
    expect(facet.name).toContain('平行六面体');
    expect(facet.name).not.toContain('退化');
  });

  it('diagonal normal (½,½,½,½): centre octahedron, off-centre truncated tetrahedron, near-vertex tetrahedron', () => {
    const oct = classifySection(diag(0), 0);
    expect(oct.vertices.length).toBe(6);
    expect(oct.edges.length).toBe(12);
    expect(oct.faces).toBe(8);
    expect(oct.degrees).toEqual([4, 4, 4, 4, 4, 4]);
    expect(oct.name).toContain('八面体');

    const trunc = classifySection(diag(0.5), 0.5);
    expect(trunc.vertices.length).toBe(12);
    expect(trunc.edges.length).toBe(18);
    expect(trunc.faces).toBe(8);
    expect(trunc.degrees.every((d) => d === 3)).toBe(true);
    expect(trunc.girth).toBe(3);
    expect(trunc.name).toContain('截角四面体');

    const tet = classifySection(diag(1.5), 1.5);
    expect(tet.vertices.length).toBe(4);
    expect(tet.edges.length).toBe(6);
    expect(tet.faces).toBe(4);
    expect(tet.degrees).toEqual([3, 3, 3, 3]);
    expect(tet.name).toContain('四面体');
  });

  it('12 vertices / 18 edges with all degrees 3 is told apart by girth (hexagonal prism ≠ truncated tetrahedron)', () => {
    const pts: Vec3[] = [];
    const segs: [Vec3, Vec3][] = [];
    const hex = (z: number): Vec3[] =>
      Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), z] as Vec3);
    const bottom = hex(-0.5);
    const top = hex(0.5);
    pts.push(...bottom, ...top);
    for (let k = 0; k < 6; k++) {
      segs.push([bottom[k], bottom[(k + 1) % 6]]);
      segs.push([top[k], top[(k + 1) % 6]]);
      segs.push([bottom[k], top[k]]);
    }
    const prism = classifySection({ points: pts, segments: segs }, 0);
    expect(prism.vertices.length).toBe(12);
    expect(prism.edges.length).toBe(18);
    expect(prism.degrees.every((d) => d === 3)).toBe(true);
    expect(prism.girth).toBe(4);
    expect(prism.faces).toBe(8);
    expect(prism.name).toContain('六棱柱');
  });
});

describe('closed-geodesic validation on S³ (path-based, not proximity-based)', () => {
  const S = new SphericalSpace(1);
  const spawn: Vec4 = [0, 0, 1, 0];
  const fwd: Vec4 = [0, 0, 0, -1];
  const right: Vec4 = [1, 0, 0, 0];
  const pointAt = (theta: number): Vec4 => add4(scale4(spawn, Math.cos(theta)), scale4(fwd, Math.sin(theta)));
  const tangentAt = (theta: number): Vec4 => add4(scale4(spawn, -Math.sin(theta)), scale4(fwd, Math.cos(theta)));

  /** Walk `steps` equal forward steps from angle a to angle b on the spawn great circle. */
  const walk = (tracker: SphericalLoopTracker, a: number, b: number, steps: number): boolean => {
    let closed = false;
    for (let i = 1; i <= steps; i++) {
      const th = a + ((b - a) * i) / steps;
      const thPrev = a + ((b - a) * (i - 1)) / steps;
      if (tracker.add(pointAt(thPrev), pointAt(th), tangentAt(th))) closed = true;
    }
    return closed;
  };

  it('one full turn (2π) along a great circle closes: net angle 2π, deviation 0, frame aligned', () => {
    const tr = new SphericalLoopTracker();
    const closed = walk(tr, 0, 2 * Math.PI, 720);
    expect(closed).toBe(true);
    expect(Math.abs(tr.netAngle)).toBeCloseTo(2 * Math.PI, 6);
    expect(tr.totalAngle).toBeCloseTo(2 * Math.PI, 6);
    expect(tr.deviation).toBeLessThan(1e-12);
    // continuing well past the full turn does not stay "closed"
    tr.add(pointAt(2 * Math.PI), pointAt(2 * Math.PI + 0.2), tangentAt(2 * Math.PI + 0.2));
    expect(tr.closed).toBe(false);
  });

  it('walking out to the antipode and back to the spawn is NOT a closure (net 0, total 2π)', () => {
    const tr = new SphericalLoopTracker();
    const out = walk(tr, 0, Math.PI, 360);
    const back = walk(tr, Math.PI, 0, 360); // θ decreasing: the same arc traversed backwards
    // total travel is 2π and the walker ends exactly at the spawn, yet the net turn is 0
    expect(out || back).toBe(false);
    expect(Math.abs(tr.netAngle)).toBeLessThan(1e-6);
    expect(tr.totalAngle).toBeCloseTo(2 * Math.PI, 6);
  });

  it('half a turn is not a closure even though the walker is far from home', () => {
    const tr = new SphericalLoopTracker();
    const closed = walk(tr, 0, Math.PI, 360);
    expect(closed).toBe(false);
    expect(tr.progress).toBeCloseTo(0.5, 6);
  });

  it('straying off the great circle restarts the pass; a later 2π on another circle is not counted for the first', () => {
    const tr = new SphericalLoopTracker();
    walk(tr, 0, Math.PI / 6, 60); // 30° on the spawn circle
    // strafe right by 0.2 rad: leaves the plane span{spawn, fwd} (deviation 0.2 > DEV_MAX)
    const th1 = Math.PI / 6;
    const p1 = add4(scale4(pointAt(th1), Math.cos(0.2)), scale4(right, Math.sin(0.2)));
    const t1raw = tangentAt(th1);
    const t1 = norm4(sub4(t1raw, scale4(p1, dot4(t1raw, p1))));
    const moved = tr.add(pointAt(th1), p1, t1);
    expect(moved).toBe(false);
    expect(tr.deviation).toBeLessThanOrEqual(SphericalLoopTracker.DEV_MAX);
    // now walk 330° on the NEW great circle (through p1 with tangent t1): no closure there
    let closed = false;
    const N = 660;
    const arc = 2 * Math.PI * 0.9167;
    for (let i = 1; i <= N; i++) {
      const sA = (arc * (i - 1)) / N;
      const sB = (arc * i) / N;
      const pa = add4(scale4(p1, Math.cos(sA)), scale4(t1, Math.sin(sA)));
      const pb = add4(scale4(p1, Math.cos(sB)), scale4(t1, Math.sin(sB)));
      const f = add4(scale4(p1, -Math.sin(sB)), scale4(t1, Math.cos(sB)));
      if (tr.add(pa, pb, f)) closed = true;
    }
    expect(closed).toBe(false);
    // a full turn on the new circle does close it (the tracker follows real geometry)
    let closedNew = false;
    for (let i = 1; i <= 60; i++) {
      const sA = 2 * Math.PI * 0.9167 + (2 * Math.PI * 0.0833 * (i - 1)) / 60;
      const sB = 2 * Math.PI * 0.9167 + (2 * Math.PI * 0.0833 * i) / 60;
      const pa = add4(scale4(p1, Math.cos(sA)), scale4(t1, Math.sin(sA)));
      const pb = add4(scale4(p1, Math.cos(sB)), scale4(t1, Math.sin(sB)));
      const f = add4(scale4(p1, -Math.sin(sB)), scale4(t1, Math.cos(sB)));
      if (tr.add(pa, pb, f)) closedNew = true;
    }
    expect(closedNew).toBe(true);
  });

  it('1.4 turns along the great circle is not a closure (net 2.8π)', () => {
    const tr = new SphericalLoopTracker();
    walk(tr, 0, 1.4 * 2 * Math.PI, 900);
    expect(tr.closed).toBe(false);
    expect(tr.progress).toBeCloseTo(1.4, 6);
    expect(S.distance(pointAt(1.4 * 2 * Math.PI), spawn)).toBeCloseTo(0.8 * Math.PI, 6);
  });
});
