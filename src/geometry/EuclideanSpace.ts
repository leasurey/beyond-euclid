import type { GeometrySpace, Geodesic } from './GeometrySpace';
import { add3, cross3, dot3, len3, lerp3, norm3, scale3, sub3, type Vec3 } from './linalg';

/**
 * Ordinary flat 3-space E^3 (curvature 0). Used by The Nexus and as a reference
 * model for the geometry comparison experiments.
 */
export class EuclideanSpace implements GeometrySpace<Vec3, Vec3> {
  readonly type = 'euclidean';
  readonly curvature = 0;
  readonly radius = Infinity;

  distance(a: Vec3, b: Vec3): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  move(position: Vec3, direction: Vec3, distance: number): Vec3 {
    const d = norm3(direction);
    return add3(position, scale3(d, distance));
  }

  geodesic(start: Vec3, end: Vec3): Geodesic<Vec3, Vec3> {
    const delta = sub3(end, start);
    const length = len3(delta);
    const tangent: Vec3 = length > 1e-12 ? scale3(delta, 1 / length) : [0, 0, 0];
    return {
      start,
      end,
      length,
      startTangent: tangent,
      at: (s: number) => lerp3(start, end, length > 1e-12 ? Math.min(1, Math.max(0, s / length)) : 0),
      tangentAt: () => tangent,
    };
  }

  /** In flat space, parallel transport along any path is the identity on vectors. */
  parallelTransport(vector: Vec3, _path: Geodesic<Vec3, Vec3>): Vec3 {
    return [vector[0], vector[1], vector[2]];
  }

  project(point: Vec3): Vec3 {
    return [point[0], point[1], point[2]];
  }

  isValid(p: Vec3): boolean {
    return p.length === 3 && p.every((x) => Number.isFinite(x));
  }

  describe(): string {
    return 'E³ · 欧几里得空间 · 曲率 K = 0';
  }

  /** Angle at vertex `a` of the triangle (a, b, c) in radians. */
  angleAt(a: Vec3, b: Vec3, c: Vec3): number {
    const u = norm3(sub3(b, a));
    const v = norm3(sub3(c, a));
    return Math.acos(Math.min(1, Math.max(-1, dot3(u, v))));
  }

  /** Interior angles (A, B, C) and their sum. */
  triangleAngles(a: Vec3, b: Vec3, c: Vec3): { angles: [number, number, number]; sum: number } {
    const A = this.angleAt(a, b, c);
    const B = this.angleAt(b, c, a);
    const C = this.angleAt(c, a, b);
    return { angles: [A, B, C], sum: A + B + C };
  }

  /** Outward normal of the triangle (a, b, c). */
  normal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
    return norm3(cross3(sub3(b, a), sub3(c, a)));
  }
}
