import { describe, expect, it } from 'vitest';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { add4, mnorm4, scale4, type Vec4 } from '../src/geometry/linalg';

const DEG = Math.PI / 180;

/**
 * Geodesic-beam exhibit of 01 THE EXPANDING: two geodesics leave one point with angle θ and
 * separate like d(r) = arcosh(cosh² r − sinh² r cos θ). These checks pin the formula the
 * exhibit and the observation panel rely on, using the same engine calls as the world.
 */
describe('H³ geodesic beams (negative curvature made visible)', () => {
  const H = new HyperbolicSpace(1);
  const o = H.origin();
  const theta = 20 * DEG;
  const dirA: Vec4 = mnorm4(add4(scale4([0, 1, 0, 0], Math.cos(theta / 2)), scale4([0, 0, 1, 0], Math.sin(theta / 2))));
  const dirB: Vec4 = mnorm4(add4(scale4([0, 1, 0, 0], Math.cos(theta / 2)), scale4([0, 0, 1, 0], -Math.sin(theta / 2))));
  const sep = (r: number): number => H.distance(H.exp(o, dirA, r), H.exp(o, dirB, r));
  const formula = (r: number): number => Math.acosh(Math.cosh(r) ** 2 - Math.sinh(r) ** 2 * Math.cos(theta));

  it('matches d(r) = arcosh(cosh² r − sinh² r cos θ) at the exhibit rungs', () => {
    for (const r of [1, 2, 3]) {
      expect(sep(r)).toBeCloseTo(formula(r), 6);
      // the closed form for two rays at angle θ: d = 2 arsinh(sinh r · sin(θ/2))
      expect(sep(r)).toBeCloseTo(2 * Math.asinh(Math.sinh(r) * Math.sin(theta / 2)), 6);
    }
    expect(sep(3)).toBeCloseTo(2.641, 2);
  });

  it('separates far faster than the Euclidean rays with the same angle', () => {
    const euclid = (r: number): number => 2 * r * Math.sin(theta / 2);
    expect(sep(1)).toBeGreaterThan(euclid(1));
    expect(sep(3) / euclid(3)).toBeGreaterThan(2.3);
    expect(sep(3) / euclid(3)).toBeGreaterThan(sep(1) / euclid(1));
    // and the ratio keeps growing with r (exponential divergence of geodesics in H³)
    expect(sep(4) / euclid(4)).toBeGreaterThan(sep(3) / euclid(3));
  });
});
