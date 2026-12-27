import * as THREE from 'three';
import { cross3, len3, sub3, type Vec3 } from '../geometry/linalg';
import { windowCorners, type SpatialWindow } from './SpatialWindow';

/**
 * Visibility through a spatial window is a pyramid with its apex at the eye and its base at
 * the window rectangle. Clipping a deeper room copy to that pyramid is exactly "what can be
 * seen through the opening": parts of the copy outside the pyramid would be hidden behind
 * the wall around the opening anyway, and parts that belong to another sightline are cut off.
 *
 * three.js discards fragments whose signed distance to a clipping plane is negative, so the
 * planes are oriented to keep the pyramid interior positive.
 */

/** Allocate four clipping planes (reused every frame; no per-frame allocation). */
export function createAperturePlanes(): THREE.Plane[] {
  return [new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
}

const EPS = 1e-9;

/**
 * Write the four pyramid planes for `eye` seen through `w` into `planes`.
 * Degenerate case: the eye lies in the window plane (crossing the doorway). The limiting
 * face through an edge is then the plane spanned by that edge and a point behind the window.
 */
export function updateAperturePlanes(eye: Vec3, w: SpatialWindow, planes: THREE.Plane[]): void {
  const corners = windowCorners(w);
  const probe: Vec3 = [w.origin[0] + w.fwd[0] * 2, w.origin[1] + w.fwd[1] * 2, w.origin[2] + w.fwd[2] * 2];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const edge = sub3(b, a);
    let n = cross3(edge, sub3(eye, a));
    if (len3(n) < EPS) n = cross3(edge, sub3(probe, a));
    const l = len3(n) || 1;
    const unit: Vec3 = [n[0] / l, n[1] / l, n[2] / l];
    const plane = planes[i];
    plane.normal.set(unit[0], unit[1], unit[2]);
    plane.constant = -(unit[0] * a[0] + unit[1] * a[1] + unit[2] * a[2]);
    // keep the side that contains the space behind the opening
    if (plane.normal.x * probe[0] + plane.normal.y * probe[1] + plane.normal.z * probe[2] + plane.constant < 0) {
      plane.normal.multiplyScalar(-1);
      plane.constant *= -1;
    }
  }
}

/** Signed distances of a point to the four planes (positive = inside the pyramid). */
export function pyramidDistances(p: Vec3, planes: THREE.Plane[]): number[] {
  return planes.map((pl) => pl.normal.x * p[0] + pl.normal.y * p[1] + pl.normal.z * p[2] + pl.constant);
}

/** True when the eye can see the point through the window (point lies inside the pyramid). */
export function insidePyramid(p: Vec3, planes: THREE.Plane[], eps = 1e-6): boolean {
  return pyramidDistances(p, planes).every((d) => d >= -eps);
}
