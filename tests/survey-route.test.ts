import { describe, expect, it } from 'vitest';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { buildSurveyRoute, surveyBearing, surveyFoot } from '../src/geometry/SurveyRoute';
import { add4, mdot, mnorm4, scale4, type Vec4 } from '../src/geometry/linalg';

const H = new HyperbolicSpace();
const origin = H.origin();
const f: Vec4 = [0, 1, 0, 0];
const u: Vec4 = [0, 0, 1, 0];
const r = H.rightOf(origin, f, u);
const beaconA = H.exp(origin, f, 1.95);
const beaconB = H.exp(origin, mnorm4(add4(scale4(f, 0.36), scale4(r, 0.93))), 2.95);

describe('H³ survey compass', () => {
  const bearing = (target: Vec4, pitch = 0) => surveyBearing(H, origin, f, u, r, pitch, target);

  it('reports relative right/up and left/down corrections in the observer frame', () => {
    for (const sign of [1, -1]) {
      const horizontal = mnorm4(add4(f, scale4(r, sign)));
      const diagonal = mnorm4(add4(horizontal, scale4(u, sign)));
      const result = bearing(H.exp(origin, diagonal, 2.4), sign * Math.PI / 6);
      expect(result.yaw).toBeCloseTo(sign * Math.PI / 4, 10);
      expect(result.pitch).toBeCloseTo(sign * Math.PI / 12, 10);
      expect(result.distance).toBeCloseTo(2.4, 10);
    }
    const raised = H.exp(origin, mnorm4(add4(f, u)), 3);
    expect(bearing(raised, Math.PI / 4).facing).toBeCloseTo(1, 10);
    expect(bearing(raised, -Math.PI / 4).facing).toBeCloseTo(0, 10);
  });

  it('turns consistently right for a target directly behind, even with rounding noise', () => {
    for (const side of [0, -1e-12, 1e-12]) {
      const rear = bearing(H.exp(origin, mnorm4(add4(scale4(f, -1), scale4(r, side))), 3));
      expect(rear.yaw).toBe(Math.PI);
      expect(rear.facing).toBeCloseTo(-1, 10);
    }
  });

  it('does not turn horizontally for a vertical target or award aim at a coincident point', () => {
    for (const sign of [1, -1]) {
      const vertical = bearing(H.exp(origin, u, sign * 2), 0.25);
      expect(vertical.yaw).toBe(0);
      expect(vertical.pitch).toBeCloseTo(sign * Math.PI / 2 - 0.25, 10);
    }
    expect(bearing(origin)).toEqual({ yaw: 0, pitch: 0, distance: 0, facing: 0 });
    expect(bearing(H.exp(origin, f, 1e-10)).facing).toBe(0);
  });

  it('preserves readings when the transported observer and target are recentered together', () => {
    const p = H.exp(origin, mnorm4(add4(f, u)), 1.8);
    const transport = (axis: Vec4) => H.transportVector(axis, origin, p);
    const [front, up, right] = [f, u, r].map(transport);
    const before = surveyBearing(H, p, front, up, right, -0.4, beaconB);
    const boost = H.boostInverse(p);
    const shift = (v: Vec4) => H.applyIso(boost, v);
    const after = surveyBearing(H, shift(p), shift(front), shift(up), shift(right), -0.4, shift(beaconB));
    for (const key of ['yaw', 'pitch', 'distance', 'facing'] as const) {
      expect(after[key]).toBeCloseTo(before[key], 9);
    }
    const stale = surveyBearing(H, shift(p), shift(front), shift(up), shift(right), -0.4, beaconB);
    expect(stale.distance).not.toBeCloseTo(before.distance, 2);
  });
});

describe('nearest point on a finite H³ survey line', () => {
  const path = H.geodesic(beaconA, beaconB);
  const station = path.at(path.length * 0.3);
  // Both beacons lie in the f–r plane. The up vector remains a unit normal.
  const observer = H.exp(station, u, 0.74);

  it('returns the perpendicular foot, not the midpoint or a nearby point on the line', () => {
    const foot = surveyFoot(H, observer, beaconA, beaconB);
    expect(H.distance(foot, station)).toBeCloseTo(0, 9);
    expect(H.distance(foot, observer)).toBeCloseTo(0.74, 9);
    expect(mdot(H.log(foot, observer).direction, H.log(foot, beaconB).direction)).toBeCloseTo(0, 9);
    for (const fraction of [0.29, 0.31, 0.5]) {
      expect(H.distance(observer, path.at(path.length * fraction))).toBeGreaterThan(H.distance(observer, foot));
    }
    expect(H.distance(foot, surveyFoot(H, observer, beaconB, beaconA))).toBeCloseTo(0, 9);
  });

  it('clamps off-segment projections to either end and handles a zero-length segment', () => {
    const before = H.exp(beaconA, path.startTangent, -0.6);
    const after = H.exp(beaconB, H.log(beaconB, beaconA).direction, -0.6);
    expect(H.distance(surveyFoot(H, before, beaconA, beaconB), beaconA)).toBeCloseTo(0, 9);
    expect(H.distance(surveyFoot(H, after, beaconA, beaconB), beaconB)).toBeCloseTo(0, 9);
    expect(surveyFoot(H, observer, beaconA, beaconA)).toEqual(beaconA);
  });

  it('keeps the foot fixed under recentering and a change of length units', () => {
    const boost = H.boostInverse(observer);
    const shift = (p: Vec4) => H.applyIso(boost, p);
    const moved = surveyFoot(H, shift(observer), shift(beaconA), shift(beaconB));
    shift(station).forEach((value, i) => expect(moved[i]).toBeCloseTo(value, 9));
    const rescaled = new HyperbolicSpace(2.5);
    expect(rescaled.distance(surveyFoot(rescaled, observer, beaconA, beaconB), station)).toBeCloseTo(0, 9);
  });
});

describe('two-beacon relay and physical calibration ring', () => {
  const { midpoint, center, ring } = buildSurveyRoute(H, origin, beaconA, beaconB);

  it('bisects the geodesic, unlike the chart midpoint or an off-axis equidistant point', () => {
    const half = H.distance(beaconA, beaconB) / 2;
    expect(H.distance(midpoint, beaconA)).toBeCloseTo(half, 9);
    expect(H.distance(midpoint, beaconB)).toBeCloseTo(half, 9);
    const alignment = (p: Vec4) => mdot(H.log(p, beaconA).direction, H.log(p, beaconB).direction);
    expect(alignment(midpoint)).toBeCloseTo(-1, 9);
    const a = H.project(beaconA);
    const b = H.project(beaconB);
    const projected = H.hyperFromBall([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
    expect(Math.abs(H.distance(projected, beaconA) - H.distance(projected, beaconB))).toBeGreaterThan(0.15);
    const offAxis = H.exp(midpoint, u, 0.25);
    expect(H.distance(offAxis, beaconA)).toBeCloseTo(H.distance(offAxis, beaconB), 9);
    expect(alignment(offAxis)).toBeGreaterThan(-Math.cos(0.1));
  });

  it('centers a closed perpendicular ring 3 units along the ray through the relay', () => {
    expect(H.distance(origin, center)).toBeCloseTo(3, 9);
    expect(mdot(H.log(origin, midpoint).direction, H.log(origin, center).direction)).toBeCloseTo(1, 9);
    expect(ring).toHaveLength(65);
    expect(ring[64]).toEqual(ring[0]);
    const radial = H.log(center, origin).direction;
    for (const point of ring) {
      expect(H.isValid(point)).toBe(true);
      const spoke = H.log(center, point);
      expect(spoke.length).toBeCloseTo(0.38, 9);
      expect(mdot(radial, spoke.direction)).toBeCloseTo(0, 9);
    }
    expect(H.distance(ring[0], ring[32])).toBeCloseTo(0.76, 9);
    expect(mdot(H.log(center, ring[0]).direction, H.log(center, ring[16]).direction)).toBeCloseTo(0, 9);
  });

  it('moves the entire route, including the dial phase, under a change of chart', () => {
    const boost = H.boostInverse(H.exp(origin, mnorm4(add4(f, r)), 1.2));
    const shift = (v: Vec4) => H.applyIso(boost, v);
    const moved = buildSurveyRoute(H, shift(origin), shift(beaconA), shift(beaconB));
    const original = [midpoint, center, ...ring];
    [moved.midpoint, moved.center, ...moved.ring].forEach((p, i) => {
      shift(original[i]).forEach((component, k) => expect(p[k]).toBeCloseTo(component, 8));
    });
  });

  it('chooses transverse axes even when the beacons are collinear with spawn', () => {
    for (const a of [origin, H.exp(origin, f, 0.5)]) {
      const route = buildSurveyRoute(H, origin, a, beaconA, 12);
      expect(route.ring).toHaveLength(13);
      expect(H.distance(route.ring[0], route.ring[6])).toBeCloseTo(0.76, 9);
      expect(mdot(H.log(route.center, route.ring[3]).direction, H.log(route.center, origin).direction)).toBeCloseTo(0, 9);
    }
  });

  it('rejects coincident beacons, an undefined radial ray, and malformed segment counts', () => {
    expect(() => buildSurveyRoute(H, origin, beaconA, beaconA)).toThrow(RangeError);
    expect(() => buildSurveyRoute(H, origin, beaconA, H.exp(origin, f, -1.95))).toThrow(RangeError);
    for (const n of [2, 3.5, NaN, Infinity]) {
      expect(() => buildSurveyRoute(H, origin, beaconA, beaconB, n)).toThrow(RangeError);
    }
  });
});
