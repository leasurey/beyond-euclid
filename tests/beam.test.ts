import { describe, expect, it } from 'vitest';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { add4, mnorm4, scale4, type Vec4 } from '../src/geometry/linalg';
import { Expedition } from '../src/game/Expedition';
import { GameState } from '../src/game/GameState';
import { SaveManager } from '../src/game/SaveManager';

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

function storage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, value); },
    removeItem: (key) => { items.delete(key); },
    clear: () => items.clear(),
    key: (i) => [...items.keys()][i] ?? null,
  };
}

function afterReport() {
  const run = new Expedition(new GameState(new SaveManager(storage())));
  run.state.newGame(true);
  run.enter('nexus');
  run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']);
  return run;
}

describe('01 post-report landmark tasks (energy: beam, observation window)', () => {
  it('accepts only the engine separation at r = 3 and an in-view remote observation', () => {
    const run = afterReport();
    expect(run.activeFor('expanding')?.id).toBe('beam');
    // the 02-05 research gate is independent of these 01 tasks
    expect(run.lockReason('unknown')).toContain('还剩 13 步');
    const wrong = run.submit('expanding', { type: 'beam-read', d3: 1.042 });
    expect(wrong?.solved).toBe(false);
    expect(wrong?.feedback).toContain('2.641');
    expect(run.state.hasSolvedPuzzle('beam')).toBe(false);
    expect(run.submit('expanding', { type: 'beam-read', d3: 2.6414 })?.solved).toBe(true);
    expect(run.activeFor('expanding')?.id).toBe('window');
    // an observation that was not in view (or recorded before a frame was rendered) is rejected
    expect(run.submit('expanding', { type: 'window-observe', inView: false, dist: 2.0, cos: 0.2 })?.solved).toBe(false);
    expect(run.submit('expanding', { type: 'window-observe', inView: true, dist: 1.4, cos: 0.96 })?.solved).toBe(true);
    expect(run.activeFor('expanding')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:window')).toBe(true);
    expect(run.lockReason('unknown')).toContain('还剩 13 步');
  });
});
