import { mulMat4, type Mat4, type Vec3 } from '../geometry/linalg';

/**
 * Traversal bookkeeping for rigid doorway gluing.
 *
 * Walking through a doorway rewrites coordinates by the portal's rigid motion, so the
 * sequence of rooms/portals a visitor has crossed carries a cumulative mapping: the chart
 * of the first room expressed in the chart of the current room. When the walk closes
 * (current room = start room) that mapping is the holonomy of the loop — an isometry of
 * flat space (a rotation and/or a translation), never a change of local geometry.
 */
export interface PortalLike {
  from: string;
  to: string;
  /** Source room chart → target room chart. */
  matrix: Mat4;
  /** Target room chart → source room chart. */
  inverse: Mat4;
}

/** One-step mapping when crossing `portal` while standing in `fromRoom`. */
export function crossingStep(portal: PortalLike, fromRoom: string): Mat4 {
  return portal.from === fromRoom ? portal.inverse : portal.matrix;
}

/** Compose the mappings of consecutive doorway crossings (same order as visibleCopies). */
export function trailMapping(steps: { portal: PortalLike; fromRoom: string }[]): Mat4 {
  let m = identity();
  for (const step of steps) m = mulMat4(m, crossingStep(step.portal, step.fromRoom));
  return m;
}

/**
 * Compose the mapping of a closed walk: rooms[i] --portals[i]--> rooms[i+1],
 * rooms[len] = rooms[0]. Returns the identity matrix for an empty walk.
 */
export function loopMapping(rooms: string[], portals: PortalLike[]): Mat4 {
  const steps: { portal: PortalLike; fromRoom: string }[] = [];
  for (let i = 0; i < portals.length; i++) steps.push({ portal: portals[i], fromRoom: rooms[i] });
  return trailMapping(steps);
}

export interface RigidMotionDescription {
  /** Rotation angle in degrees (0 … 180). */
  angleDeg: number;
  /** Rotation axis (unit vector) or null when the rotation is the identity. */
  axis: Vec3 | null;
  /** Translation part (image of the origin). */
  shift: Vec3;
  /** True when the mapping is the identity (trivial holonomy). */
  identity: boolean;
}

function identity(): Mat4 {
  const m = new Array<number>(16).fill(0);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  m[15] = 1;
  return m as Mat4;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Describe a rigid motion by its rotation (axis + angle) and translation. */
export function describeRigidMotion(m: Mat4, eps = 1e-4): RigidMotionDescription {
  // column-major: column c = (m[4c], m[4c+1], m[4c+2])
  const shift: Vec3 = [m[12], m[13], m[14]];
  const r00 = m[0];
  const r11 = m[5];
  const r22 = m[10];
  const cosA = Math.max(-1, Math.min(1, (r00 + r11 + r22 - 1) / 2));
  if (Math.abs(1 - cosA) < 1e-6) {
    const trivial = Math.hypot(shift[0], shift[1], shift[2]) < 1e-4;
    return { angleDeg: 0, axis: null, shift, identity: trivial };
  }
  const angle = Math.acos(cosA);
  let axis: Vec3;
  if (Math.PI - angle < 1e-3) {
    // 180°: axis is the eigenvector of R with eigenvalue +1 (R − I is symmetric here)
    const c0: Vec3 = [r00 - 1, m[1], m[2]];
    const c1: Vec3 = [m[4], r11 - 1, m[6]];
    const c2: Vec3 = [m[8], m[9], r22 - 1];
    const norm = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
    axis = norm(c0) >= norm(c1) && norm(c0) >= norm(c2) ? c0 : norm(c1) >= norm(c2) ? c1 : c2;
    // the eigenvalue-1 direction: rows whose diagonal is +1 pick the axis directly
    const diag: Vec3 = [r00, r11, r22];
    if (Math.abs(diag[0] - 1) < eps && Math.abs(m[1]) < eps && Math.abs(m[2]) < eps) axis = [1, 0, 0];
    else if (Math.abs(diag[1] - 1) < eps && Math.abs(m[4]) < eps && Math.abs(m[6]) < eps) axis = [0, 1, 0];
    else if (Math.abs(diag[2] - 1) < eps && Math.abs(m[8]) < eps && Math.abs(m[9]) < eps) axis = [0, 0, 1];
  } else {
    const s = 2 * Math.sin(angle);
    axis = [(m[6] - m[9]) / s, (m[8] - m[2]) / s, (m[1] - m[4]) / s];
  }
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  axis = [axis[0] / l, axis[1] / l, axis[2] / l];
  const angleDeg = (angle * 180) / Math.PI;
  return {
    angleDeg: r3(angleDeg),
    axis: axis.map(r3) as Vec3,
    shift: shift.map(r3) as Vec3,
    identity: false,
  };
}

/** Human-readable one-line description used by the observation panel and tests. */
export function describeRigidMotionText(d: RigidMotionDescription): string {  const f = (v: number): string => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(2));
  const shift = `(${f(d.shift[0])}, ${f(d.shift[1])}, ${f(d.shift[2])}) m`;
  if (d.identity) return '恒等映射（平凡和乐）';
  if (!d.axis) return `纯平移 ${shift}（和乐为平移，无转动）`;
  const axis = `(${f(d.axis[0])}, ${f(d.axis[1])}, ${f(d.axis[2])})`;
  return `旋转 ${d.angleDeg.toFixed(1)}° · 轴 ${axis} · 平移 ${shift}（非平凡和乐）`;
}

/**
 * Oriented angle (degrees in [0, 360)) from e1 to `a` in the plane spanned by (e1, e2),
 * where e2 is the image of e1 under a +90° rotation of that plane. Unlike acos(a·e1) it
 * distinguishes 90° from 270°, which matters for holonomy (laps 1 and 3).
 */
export function orientedAngleDeg(a: Vec3, e1: Vec3, e2: Vec3): number {
  const x = a[0] * e1[0] + a[1] * e1[1] + a[2] * e1[2];
  const y = a[0] * e2[0] + a[1] * e2[1] + a[2] * e2[2];
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}
