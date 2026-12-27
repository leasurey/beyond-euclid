import { mulMat4Vec, type Mat4, type Vec3 } from '../geometry/linalg';

/**
 * A spatial mapping glues two pieces of flat space along a doorway. In BEYOND EUCLID's
 * topological worlds every mapping is a rigid motion (rotation + translation): it keeps all
 * Euclidean lengths and angles, which is why the local geometry of 03/05 stays flat E³ and
 * all non-trivial effects come from the gluing, not from curvature.
 *
 * Matrix layout: column-major affine 4×4 (same arrays as `TopologySpace` portal matrices).
 */
export type SpatialMapping = Mat4;

/** Image of a point under a spatial mapping. */
export function mapPoint(m: Mat4, p: Vec3): Vec3 {
  const r = mulMat4Vec(m, [p[0], p[1], p[2], 1]);
  return [r[0], r[1], r[2]];
}

/** Image of a direction (rotation part only). */
export function mapDirection(m: Mat4, v: Vec3): Vec3 {
  const r = mulMat4Vec(m, [v[0], v[1], v[2], 0]);
  return [r[0], r[1], r[2]];
}

/** True when the linear part is orthonormal with determinant +1 and there is no perspective row. */
export function isRigidMotion(m: Mat4, eps = 1e-6): boolean {
  const cols: Vec3[] = [
    [m[0], m[1], m[2]],
    [m[4], m[5], m[6]],
    [m[8], m[9], m[10]],
  ];
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (Math.abs(dot(cols[i], cols[j]) - (i === j ? 1 : 0)) > eps) return false;
    }
  }
  const c0 = cols[0];
  const c1 = cols[1];
  const c2 = cols[2];
  const det =
    c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) -
    c0[1] * (c1[0] * c2[2] - c1[2] * c2[0]) +
    c0[2] * (c1[0] * c2[1] - c1[1] * c2[0]);
  if (Math.abs(det - 1) > eps) return false;
  return Math.abs(m[3]) < eps && Math.abs(m[7]) < eps && Math.abs(m[11]) < eps && Math.abs(m[15] - 1) < eps;
}
