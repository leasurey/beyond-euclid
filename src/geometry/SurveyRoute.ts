import type { HyperbolicSpace } from './HyperbolicSpace';
import { add4, clamp, mdot, scale4, type Vec4 } from './linalg';

export const CALIBRATION_DISTANCE = 3;
export const CALIBRATION_RADIUS = 0.38;

export interface SurveyBearing {
  /** Relative look corrections, in radians. Positive is right / up. */
  yaw: number;
  pitch: number;
  distance: number;
  /** Cosine between the pitched gaze and the target direction. */
  facing: number;
}

/**
 * The observer and target must be in the same live chart. The input frame
 * (f, u, r) is the parallel-transported frame BEFORE applying look pitch.
 */
export function surveyBearing(
  space: HyperbolicSpace, p: Vec4, f: Vec4, u: Vec4, r: Vec4, pitch: number, target: Vec4,
): SurveyBearing {
  const { direction, length } = space.log(p, target);
  // A coincident target has no line of sight and cannot count as aimed.
  if (length < 1e-8) return { yaw: 0, pitch: 0, distance: length, facing: 0 };
  const forward = mdot(direction, f);
  const side = mdot(direction, r);
  const vertical = mdot(direction, u);
  const horizontal = Math.hypot(forward, side);
  // Avoid flipping the compass between ±π from rounding after a chart change.
  const yaw = horizontal < 1e-8 ? 0 : Math.atan2(Math.abs(side) < 1e-8 ? 0 : side, forward);
  return {
    yaw,
    pitch: Math.atan2(vertical, horizontal) - pitch,
    distance: length,
    facing: clamp(forward * Math.cos(pitch) + vertical * Math.sin(pitch), -1, 1),
  };
}

export interface SurveyRoute {
  midpoint: Vec4;
  center: Vec4;
  /** Closed sequence of hyperboloid points in the input chart. */
  ring: Vec4[];
}

/** Closest point on the finite H³ geodesic AB. At the foot P, its tangent
 * is orthogonal to the direction to the observer. Solve <observer, P'> = 0
 * for arc length from A, clamping to the nearer endpoint outside the segment. */
export function surveyFoot(space: HyperbolicSpace, observer: Vec4, a: Vec4, b: Vec4): Vec4 {
  const path = space.geodesic(a, b);
  const ratio = mdot(observer, path.startTangent) / -mdot(observer, a);
  return path.at(space.radius * Math.atanh(clamp(ratio, 0, 1)));
}

/** The calibration ring is perpendicular to the ray from spawn through the relay. */
export function buildSurveyRoute(
  space: HyperbolicSpace, origin: Vec4, beaconA: Vec4, beaconB: Vec4, segments = 64,
): SurveyRoute {
  if (!Number.isInteger(segments) || segments < 3) throw new RangeError('A ring needs at least three segments');
  const path = space.geodesic(beaconA, beaconB);
  if (path.length < 1e-8) throw new RangeError('The relay needs two distinct beacons');
  const midpoint = path.at(path.length / 2);
  const radial = space.log(origin, midpoint);
  if (radial.length < 1e-8) throw new RangeError('The midpoint must define a ray from spawn');
  const center = space.exp(origin, radial.direction, CALIBRATION_DISTANCE);

  // Use the beacon plane to fix the phase of the circle under a change of chart.
  // For collinear beacons its phase is arbitrary, so pick a transverse axis.
  let reference = space.log(origin, beaconA).direction;
  if (Math.abs(mdot(reference, radial.direction)) > 1 - 1e-8 || mdot(reference, reference) < 1e-8) {
    const local = space.applyIso(space.boostInverse(origin), radial.direction);
    reference = space.applyIso(space.boost(origin), Math.abs(local[1]) < 0.9 ? [0, 1, 0, 0] : [0, 0, 1, 0]);
  }
  const normal = space.rightOf(origin, radial.direction, reference);
  const x = space.transportVector(normal, origin, center);
  const y = space.transportVector(space.rightOf(origin, radial.direction, normal), origin, center);
  const ring: Vec4[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = i * 2 * Math.PI / segments;
    const tangent = add4(scale4(x, Math.cos(angle)), scale4(y, Math.sin(angle)));
    ring.push(space.exp(center, tangent, CALIBRATION_RADIUS));
  }
  ring.push(ring[0]);
  return { midpoint, center, ring };
}
