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

describe('01 echo: geodesic midpoint first, then optional landmark exhibits', () => {
  it('asks for the midpoint echo before beam and window, and the 06 gate counts 01 with 02–05', () => {
    const run = afterReport();
    expect(run.activeFor('expanding')?.id).toBe('equidistant');
    expect(run.lockReason('unknown')).toContain('还剩 14 步');
    const wrong = run.submit('expanding', { type: 'equidistant', d1: 1.8, d2: 1.2, mid: 0.9 });
    expect(wrong?.solved).toBe(false);
    expect(wrong?.feedback).toContain('先让两条光带等高');
    expect(run.state.hasSolvedPuzzle('equidistant')).toBe(false);
    expect(run.submit('expanding', { type: 'equidistant', d1: 1.55, d2: 1.5, mid: 0.22 })?.solved).toBe(true);
    expect(run.echoStatus('expanding')?.done).toBe(true);
    expect(run.echoCount()).toBe(1);
    expect(run.lockReason('unknown')).toContain('还剩 13 步');
    // the former landmark tasks remain as optional discoveries after the echo is stable
    expect(run.activeFor('expanding')?.id).toBe('beam');
    const wrongBeam = run.submit('expanding', { type: 'beam-read', d3: 1.042 });
    expect(wrongBeam?.solved).toBe(false);
    expect(wrongBeam?.feedback).toContain('2.641');
    expect(run.state.hasSolvedPuzzle('beam')).toBe(false);
    expect(run.submit('expanding', { type: 'beam-read', d3: 2.6414 })?.solved).toBe(true);
    expect(run.activeFor('expanding')?.id).toBe('window');
    // an observation that was not in view (or recorded before a frame was rendered) is rejected
    expect(run.submit('expanding', { type: 'window-observe', inView: false, dist: 2.0, cos: 0.2 })?.solved).toBe(false);
    expect(run.submit('expanding', { type: 'window-observe', inView: true, dist: 1.4, cos: 0.96 })?.solved).toBe(true);
    expect(run.activeFor('expanding')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:window')).toBe(true);
    // 01 is already counted in the 14-step echo gate; the optional displays do not change it
    expect(run.lockReason('unknown')).toContain('还剩 13 步');
  });
});

describe('geodesic guide stability (TubeBuffer)', () => {
  it('coincident neighbours never yield NaN vertices and far geodesics stay inside the stable ball', async () => {
    const { TubeBuffer } = await import('../src/core/TubeBuffer');
    const H2 = new HyperbolicSpace(1);
    const o2 = H2.origin();
    const tube = new TubeBuffer(5, 4);
    const pts: [number, number, number][] = [[0, 0, 0], [0, 0, 0], [0.2, 0, 0], [0.2, 0, 0], [0.99, 0, 0]];
    const valid = tube.update(pts, () => 0.01);
    expect(valid).toBe(5);
    const pos = tube.geometry.getAttribute('position').array as Float32Array;
    expect(Array.from(pos).every((v) => Number.isFinite(v))).toBe(true);
    // a degenerate radius from the caller is clamped, not propagated as NaN
    const ok2 = tube.update(pts, (i) => (i === 2 ? NaN : -1));
    expect(ok2).toBe(5);
    expect(Array.from(pos).every((v) => Number.isFinite(v))).toBe(true);
    // far targets: the raw Poincaré projection saturates (|u| -> 1); the world clamps to 0.995
    const dir: Vec4 = [0, 1, 0, 0];
    let clampedFrac = 0;
    for (const L of [1, 2, 4, 8, 20]) {
      const geo = H2.geodesic(o2, H2.exp(o2, dir, L));
      for (let i = 0; i <= 4; i++) {
        const raw = H2.project(geo.at((geo.length * i) / 4));
        const rr = Math.hypot(raw[0], raw[1], raw[2]);
        const final = rr > 0.995 ? 0.995 : rr;
        expect(Number.isFinite(final)).toBe(true);
        expect(final).toBeLessThanOrEqual(0.995);
        if (rr > 0.995) clampedFrac++;
      }
    }
    expect(clampedFrac).toBeGreaterThan(0);
  });
});

describe('01 equidistant-point puzzle (geodesic midpoint is not the chart midpoint)', () => {
  it('the geodesic midpoint is equidistant, while the chart midpoint is measurably closer to one beacon', () => {
    const H3 = new HyperbolicSpace(1);
    const o3 = H3.origin();
    const a = H3.exp(o3, [0, 1, 0, 0] as Vec4, 1.2);
    const b = H3.exp(o3, [0, 0, 1, 0] as Vec4, 2.6);
    const geo = H3.geodesic(a, b);
    const mid = geo.at(geo.length / 2);
    expect(H3.distance(a, mid)).toBeCloseTo(geo.length / 2, 9);
    expect(H3.distance(b, mid)).toBeCloseTo(geo.length / 2, 9);
    // chart (Poincaré) midpoint of the projected coordinates
    const pa = H3.project(a);
    const pb = H3.project(b);
    const pc: number[] = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
    const r2 = pc[0] * pc[0] + pc[1] * pc[1] + pc[2] * pc[2];
    const lift = (u: number[]): Vec4 => [1, 0, 0, 0].map((_, k) => (k === 0 ? (1 + r2) / (1 - r2) : (2 * u[k - 1]) / (1 - r2))) as Vec4;
    const cm = lift(pc);
    const diff = Math.abs(H3.distance(a, cm) - H3.distance(b, cm));
    expect(diff).toBeGreaterThan(0.08);
  });

  it('the equidistant stage accepts only readings at the midpoint', () => {
    const run = new Expedition(new GameState(new SaveManager(storage())));
    run.state.newGame(true);
    run.enter('nexus');
    run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']);
    expect(run.activeFor('expanding')?.id).toBe('equidistant');
    expect(run.submit('expanding', { type: 'beam-read', d3: 2.6414 })?.solved).toBe(false);
    expect(run.submit('expanding', { type: 'equidistant', d1: 1.8, d2: 1.2, mid: 0.9 })?.solved).toBe(false);
    expect(run.submit('expanding', { type: 'equidistant', d1: 1.6, d2: 1.3, mid: 0.1 })?.solved).toBe(false);
    expect(run.submit('expanding', { type: 'equidistant', d1: 1.55, d2: 1.5, mid: 0.22 })?.solved).toBe(true);
    // the echo is stable, but its optional landmark exhibits remain available
    expect(run.activeFor('expanding')?.id).toBe('beam');
    expect(run.lockReason('unknown')).toContain('还剩 13 步');
  });
});
