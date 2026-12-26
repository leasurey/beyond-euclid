import { describe, expect, it } from 'vitest';
import { Expedition } from '../src/game/Expedition';
import { GameState } from '../src/game/GameState';
import { SaveManager } from '../src/game/SaveManager';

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

const MAIN = ['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report'];

/** Campaign after the main line is settled: the 02 research side quest is the active content. */
function afterReport() {
  const store = storage();
  const run = new Expedition(new GameState(new SaveManager(store)));
  run.state.newGame(true);
  run.enter('nexus');
  run.submit('nexus', { type: 'foyer' });
  run.submit('nexus', { type: 'terminal' });
  run.enter('expanding');
  expect(run.submit('expanding', { type: 'signal', gate: 0, index: 2, lengths: [1.95, 2.95, 3.85] })?.solved).toBe(false);
  // near → far: 岚 (1.95, index 0), 潮 (2.95, index 1), 星 (3.85, index 2)
  expect(run.submit('expanding', { type: 'signal', gate: 0, index: 0, lengths: [1.95, 2.95, 3.85] })?.progress).toBe(1);
  expect(run.submit('expanding', { type: 'signal', gate: 0, index: 1, lengths: [1.95, 2.95, 3.85] })?.progress).toBe(2);
  expect(run.submit('expanding', { type: 'signal', gate: 0, index: 2, lengths: [1.95, 2.95, 3.85] })?.solved).toBe(true);
  run.submit('expanding', { type: 'bridge', a: 1.0, b: 1.0, alignment: -1 });
  run.submit('expanding', { type: 'calibrate', gate: 3.0, ring: 0, facing: 1 });
  run.submit('nexus', { type: 'terminal' });
  run.enter('return');
  return { run, store };
}

describe('02 research side quest (sphere stages)', () => {
  it('is closed before the report is filed and open afterwards', () => {
    const store = storage();
    const run = new Expedition(new GameState(new SaveManager(store)));
    run.state.newGame(true);
    run.enter('nexus');
    expect(run.lockReason('return')).toBe('先启动前厅控制台');
    run.submit('nexus', { type: 'foyer' });
    expect(run.lockReason('return')).toBe('先启动中央研究终端');
    run.submit('nexus', { type: 'terminal' });
    expect(run.activeFor('return')).toBeUndefined();
    expect(run.lockReason('return')).toBe('完成 01 区的回波校准');
  });

  it('settling the main line through the normal path unlocks 02 and activates the station route', () => {
    const { run } = afterReport();
    expect(run.active).toBeUndefined(); // no main stage left
    expect(run.lockReason('return')).toBeNull();
    expect(run.activeFor('return')?.id).toBe('sphere-route');
    expect(run.progress.state.hasSolvedPuzzle('report')).toBe(true);
  });

  it('stations must be recorded in great-circle order: 1 (π/2) → 2 (π) → 3 (3π/2) → 0 (2π)', () => {
    const { run } = afterReport();
    // wrong first station resets progress to 0
    const wrong = run.submit('return', { type: 'sphere-marker', index: 2 });
    expect(wrong?.solved).toBe(false);
    expect(wrong?.progress).toBe(0);
    expect(wrong?.feedback).toContain('顺序错误');
    expect(run.state.sideProgress('sphere-route')).toBe(0);
    // out-of-range index is rejected without feedback resetting anything
    expect(run.submit('return', { type: 'sphere-marker', index: 7 })?.solved).toBe(false);
    // correct sequence
    expect(run.submit('return', { type: 'sphere-marker', index: 1 })?.progress).toBe(1);
    expect(run.state.sideProgress('sphere-route')).toBe(1);
    expect(run.submit('return', { type: 'sphere-marker', index: 2 })?.progress).toBe(2);
    expect(run.submit('return', { type: 'sphere-marker', index: 3 })?.progress).toBe(3);
    const done = run.submit('return', { type: 'sphere-marker', index: 0 });
    expect(done?.solved).toBe(true);
    expect(run.state.hasSolvedPuzzle('sphere-route')).toBe(true);
    expect(run.activeFor('return')?.id).toBe('sphere-loop');
  });

  it('the loop anchor only accepts a measured closure with an aligned frame', () => {
    const { run } = afterReport();
    for (const index of [1, 2, 3, 0]) run.submit('return', { type: 'sphere-marker', index });
    expect(run.activeFor('return')?.id).toBe('sphere-loop');
    const notClosed = run.submit('return', { type: 'sphere-loop', closed: false, frameAligned: true });
    expect(notClosed?.solved).toBe(false);
    const notAligned = run.submit('return', { type: 'sphere-loop', closed: true, frameAligned: false });
    expect(notAligned?.solved).toBe(false);
    expect(run.state.hasSolvedPuzzle('sphere-loop')).toBe(false);
    const anchored = run.submit('return', { type: 'sphere-loop', closed: true, frameAligned: true });
    expect(anchored?.solved).toBe(true);
    expect(run.activeFor('return')?.id).toBe('sphere-choice');
  });

  it('the antipodal gate requires standing at the antipode and choosing the great-circle tangent', () => {
    const { run } = afterReport();
    for (const index of [1, 2, 3, 0]) run.submit('return', { type: 'sphere-marker', index });
    run.submit('return', { type: 'sphere-loop', closed: true, frameAligned: true });
    expect(run.activeFor('return')?.id).toBe('sphere-choice');
    // choosing gate 1 far from the antipode does not count
    const away = run.submit('return', { type: 'sphere-choice', choice: 0, atAntipode: false, onGreatCircle: true });
    expect(away?.solved).toBe(false);
    expect(away?.feedback).toContain('对跖点');
    // at the antipode the two rolled gates are rejected
    const rolled = run.submit('return', { type: 'sphere-choice', choice: 1, atAntipode: true, onGreatCircle: false });
    expect(rolled?.solved).toBe(false);
    expect(rolled?.feedback).toContain('偏离');
    const tangent = run.submit('return', { type: 'sphere-choice', choice: 0, atAntipode: true, onGreatCircle: true });
    expect(tangent?.solved).toBe(true);
    expect(run.state.hasSolvedPuzzle('sphere-choice')).toBe(true);
    expect(run.activeFor('return')).toBeUndefined();
    // the report of the sphere research is archived in the experiment log
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:sphere')).toBe(true);
  });

  it('objective() gives cross-area guidance while the main line continues in another area', () => {
    const store = storage();
    const run = new Expedition(new GameState(new SaveManager(store)));
    run.state.newGame(true);
    run.enter('nexus');
    run.submit('nexus', { type: 'foyer' });
    run.submit('nexus', { type: 'terminal' });
    expect(run.active?.id).toBe('triangulate');
    expect(run.activeFor('nexus')).toBeUndefined();
    expect(run.objective('nexus')).toContain('01'); // not the "report archived" text
    expect(run.objective('expanding')).toBe(run.active?.goal);
  });

  it('debugSolve settles a stage once through the normal path and ignores unknown ids', () => {
    const store = storage();
    const run = new Expedition(new GameState(new SaveManager(store)));
    run.state.newGame(true);
    run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report', 'nope']);
    expect(run.state.hasSolvedPuzzle('report')).toBe(true);
    expect(run.state.hasSolvedPuzzle('nope')).toBe(false);
    const count = run.state.current.progress.solvedPuzzles.length;
    run.debugSolve(['report', 'foyer']);
    expect(run.state.current.progress.solvedPuzzles.length).toBe(count);
    // persisted: a fresh manager on the same storage sees the same settlement
    const again = new Expedition(new GameState(new SaveManager(store)));
    expect(again.state.hasSolvedPuzzle('calibrate')).toBe(true);
    expect(MAIN.every((id) => again.state.hasSolvedPuzzle(id))).toBe(true);
  });
});
