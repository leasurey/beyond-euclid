import { describe, expect, it } from 'vitest';
import { Expedition } from '../src/game/Expedition';
import { GameState } from '../src/game/GameState';
import { SaveManager } from '../src/game/SaveManager';
import { EuclideanSpace } from '../src/geometry/EuclideanSpace';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { SphericalSpace } from '../src/geometry/SphericalSpace';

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

/** Echo steps in 01–05 (14 total) that must be restored before the curvature core opens. */
const RESEARCH_ECHOES = [
  'equidistant',
  'sphere-route', 'sphere-loop', 'sphere-choice',
  'paradox-pair', 'paradox-triple', 'paradox-tour', 'paradox-sight',
  'beyond-tetra', 'beyond-trunc', 'beyond-hex',
  'unbound-turn', 'unbound-return', 'unbound-closure',
];

function afterReport() {
  const run = new Expedition(new GameState(new SaveManager(storage())));
  run.state.newGame(true);
  run.enter('nexus');
  run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']);
  return run;
}

/** Same construction as the 06 bench (UnknownWorld.compute) with the real engines. */
function bench(L: number) {
  const DEG = 180 / Math.PI;
  const hyper = new HyperbolicSpace(1);
  const sphere = new SphericalSpace(1);
  const euclid = new EuclideanSpace();
  const ho = hyper.origin();
  const hSum = hyper.triangleAngles(ho, hyper.exp(ho, [0, 1, 0, 0], L), hyper.exp(ho, [0, 0, 1, 0], L)).sum * DEG;
  const sp0 = sphere.northPole();
  const sSum = sphere.triangleAngles(sp0, sphere.exp(sp0, [1, 0, 0, 0], L), sphere.exp(sp0, [0, 1, 0, 0], L)).sum * DEG;
  const eSum = euclid.triangleAngles([0, 0, 0], [L, 0, 0], [0, L, 0]).sum * DEG;
  return { L, sumE: Number(eSum.toFixed(3)), sumS: Number(sSum.toFixed(3)), sumH: Number(hSum.toFixed(3)) };
}

describe('05 research side quest (twisted-corridor holonomy)', () => {
  it('asks for a 90° turn, then a short route back to the initial direction, then a four-lap closure', () => {
    const run = afterReport();
    expect(run.activeFor('unbound')?.id).toBe('unbound-turn');
    // a 180° state is not the requested 90° turn
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 2, order: 2, angleDeg: 180 })?.solved).toBe(false);
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 1, order: 1, angleDeg: 90 })?.solved).toBe(true);
    expect(run.activeFor('unbound')?.id).toBe('unbound-return');
    // walking on to a full loop is the closure stage, not the requested short way back
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 4, order: 0, angleDeg: 0 })?.solved).toBe(false);
    // reversing one crossing removes the twist: 0° again with net laps 0
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 0, order: 0, angleDeg: 0 })?.solved).toBe(true);
    expect(run.activeFor('unbound')?.id).toBe('unbound-closure');
    // two and three laps are still short of closure
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 2, order: 2, angleDeg: 180 })?.solved).toBe(false);
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 3, order: 3, angleDeg: 90 })?.solved).toBe(false);
    // four laps but a misaligned frame is rejected
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 4, order: 0, angleDeg: 40 })?.solved).toBe(false);
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 4, order: 0, angleDeg: 0 })?.solved).toBe(true);
    expect(run.activeFor('unbound')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:unbound')).toBe(true);
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'puzzle:unbound-return')).toBe(true);
  });

  it('accepts the opposite walking direction (negative laps) for every stage', () => {
    const run = afterReport();
    expect(run.submit('unbound', { type: 'unbound-lap', laps: -1, order: 3, angleDeg: 90 })?.solved).toBe(true);
    expect(run.activeFor('unbound')?.id).toBe('unbound-return');
    expect(run.submit('unbound', { type: 'unbound-lap', laps: 0, order: 0, angleDeg: 0 })?.solved).toBe(true);
    expect(run.activeFor('unbound')?.id).toBe('unbound-closure');
    expect(run.submit('unbound', { type: 'unbound-lap', laps: -4, order: 0, angleDeg: 0 })?.solved).toBe(true);
  });
});

describe('06 curvature core (final echo gate)', () => {
  it('stays locked until all five echoes (14 steps across 01–05) are restored', () => {
    const run = afterReport();
    expect(run.lockReason('unknown')).toBe('折界尚未闭合：先在 01–05 区找回五枚回声（还剩 14 步）');
    expect(run.activeFor('unknown')).toBeUndefined();
    run.debugSolve(RESEARCH_ECHOES.slice(0, 13));
    expect(run.lockReason('unknown')).toBe('折界尚未闭合：先在 01–05 区找回五枚回声（还剩 1 步）');
    expect(run.activeFor('unknown')).toBeUndefined();
    expect(run.echoCount()).toBe(4);
    run.debugSolve(RESEARCH_ECHOES);
    expect(run.echoCount()).toBe(5);
    expect(run.lockReason('unknown')).toBeNull();
    expect(run.activeFor('unknown')?.id).toBe('core-bench');
  });

  it('the bench threshold is met at L = 1.50 and missed at L = 1.20 (engine values)', () => {
    const low = bench(1.2);
    const high = bench(1.5);
    expect(low.sumS).toBeLessThan(260);
    expect(high.sumS).toBeGreaterThanOrEqual(260);
    expect(high.sumH).toBeLessThanOrEqual(137);
    expect(Math.abs(high.sumE - 180)).toBeLessThan(1e-6);
    expect(Math.abs(low.sumE - 180)).toBeLessThan(1e-6);

    const run = afterReport();
    run.debugSolve(RESEARCH_ECHOES);
    const missed = run.submit('unknown', { type: 'core-bench', ...low });
    expect(missed?.solved).toBe(false);
    expect(missed?.feedback).toContain('260');
    expect(missed?.feedback).toContain('137');
    expect(run.submit('unknown', { type: 'core-bench', ...high })?.solved).toBe(true);
    expect(run.activeFor('unknown')?.id).toBe('core-ignite');
    // the core cannot be started if the bench was moved back out of the window
    expect(run.submit('unknown', { type: 'core-ignite', ...low })?.solved).toBe(false);
    expect(run.state.hasSolvedPuzzle('core-ignite')).toBe(false);
    expect(run.submit('unknown', { type: 'core-ignite', ...high })?.solved).toBe(true);
    expect(run.activeFor('unknown')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:core')).toBe(true);
    // everything in the campaign is now archived
    expect(run.active).toBeUndefined();
    expect(run.state.current.progress.solvedPuzzles.length).toBe(22);
  });
});
