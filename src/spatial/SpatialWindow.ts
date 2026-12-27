import type { Mat4, Vec3 } from '../geometry/linalg';
import { mapDirection, mapPoint } from './SpatialMapping';

/** Minimal doorway description a window is built from (TopologySpace.Doorway satisfies it). */
export interface DoorwayLike {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  /** Direction of travel when exiting through the doorway. */
  fwd: Vec3;
  width: number;
  height: number;
}

/**
 * A rectangular opening of flat space expressed in the coordinates of the room it is seen
 * in: centre, orthonormal axes, half sizes, and the outward travel direction.
 */
export interface SpatialWindow {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  halfWidth: number;
  halfHeight: number;
}

/** Place a doorway of a source room into the room chart through a rigid mapping. */
export function makeWindow(door: DoorwayLike, mapping: Mat4): SpatialWindow {
  return {
    origin: mapPoint(mapping, door.origin),
    right: mapDirection(mapping, door.right),
    up: mapDirection(mapping, door.up),
    fwd: mapDirection(mapping, door.fwd),
    halfWidth: door.width / 2,
    halfHeight: door.height / 2,
  };
}

/** Four corners of the opening, counter-clockwise seen from the room side looking out. */
export function windowCorners(w: SpatialWindow): Vec3[] {
  const out: Vec3[] = [];
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    out.push([
      w.origin[0] + w.right[0] * w.halfWidth * sx + w.up[0] * w.halfHeight * sy,
      w.origin[1] + w.right[1] * w.halfWidth * sx + w.up[1] * w.halfHeight * sy,
      w.origin[2] + w.right[2] * w.halfWidth * sx + w.up[2] * w.halfHeight * sy,
    ]);
  }
  return out;
}
