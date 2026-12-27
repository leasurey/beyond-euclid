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

function afterReport() {
  const run = new Expedition(new GameState(new SaveManager(storage())));
  run.state.newGame(true);
  run.enter('nexus');
  run.debugSolve(MAIN);
  return run;
}

const cycle = (length: number, extra: Record<string, unknown> = {}) => ({
  type: 'paradox-cycle', length, rooms: length, portals: length, distinctRooms: true, distinctPortals: true, closedAt: 'A', ...extra,
});

describe('03 research side quest (paradox stages)', () => {
  it('activates the two-door loop first once the report is filed', () => {
    const run = afterReport();
    expect(run.active).toBeUndefined();
    expect(run.lockReason('paradox')).toBeNull();
    expect(run.activeFor('paradox')?.id).toBe('paradox-pair');
    expect(run.activeFor('return')?.id).toBe('sphere-route'); // independent area group
  });

  it('a two-door loop must use two different portals between two rooms', () => {
    const run = afterReport();
    // out and back through the same door: two rooms but only one portal
    const backtrack = run.submit('paradox', cycle(2, { portals: 1, distinctPortals: false }));
    expect(backtrack?.solved).toBe(false);
    expect(backtrack?.feedback).toContain('同一扇门');
    // three steps is not the requested loop
    expect(run.submit('paradox', cycle(3))?.solved).toBe(false);
    expect(run.state.hasSolvedPuzzle('paradox-pair')).toBe(false);
    expect(run.submit('paradox', cycle(2))?.solved).toBe(true);
    expect(run.activeFor('paradox')?.id).toBe('paradox-triple');
  });

  it('the three-room and four-room loops require distinct rooms and portals', () => {
    const run = afterReport();
    run.submit('paradox', cycle(2));
    expect(run.activeFor('paradox')?.id).toBe('paradox-triple');
    expect(run.submit('paradox', cycle(3, { rooms: 2, distinctRooms: false }))?.solved).toBe(false);
    expect(run.submit('paradox', cycle(3))?.solved).toBe(true);
    expect(run.activeFor('paradox')?.id).toBe('paradox-tour');
    expect(run.submit('paradox', cycle(4, { rooms: 3, distinctRooms: false }))?.solved).toBe(false);
    expect(run.submit('paradox', cycle(4))?.solved).toBe(true);
    expect(run.activeFor('paradox')?.id).toBe('paradox-sight');
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:paradox')).toBe(true);
  });

  it('the sight-inference stage accepts only the room glued behind the watched doorway', () => {
    const run = afterReport();
    run.submit('paradox', cycle(2));
    run.submit('paradox', cycle(3));
    run.submit('paradox', cycle(4));
    expect(run.activeFor('paradox')?.id).toBe('paradox-sight');
    // naming the room you stand in (or the wrong side) is rejected
    const wrong = run.submit('paradox', { type: 'paradox-sight', portal: 'pCD', from: 'C', choice: 'C', seen: 'D' });
    expect(wrong?.solved).toBe(false);
    expect(wrong?.feedback).toContain('不是 C');
    expect(run.state.hasSolvedPuzzle('paradox-sight')).toBe(false);
    // behind the mirror door of C (pCD) the gluing shows D
    const right = run.submit('paradox', { type: 'paradox-sight', portal: 'pCD', from: 'C', choice: 'D', seen: 'D' });
    expect(right?.solved).toBe(true);
    expect(run.activeFor('paradox')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'puzzle:paradox-sight')).toBe(true);
  });

  it('paradox stages stay closed while the main line is unfinished', () => {
    const run = new Expedition(new GameState(new SaveManager(storage())));
    run.state.newGame(true);
    expect(run.lockReason('paradox')).toBe('先启动前厅控制台');
    run.enter('nexus');
    run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge']);
    expect(run.lockReason('paradox')).toBe('完成 01 区的回波校准');
    run.debugSolve(['calibrate']);
    expect(run.lockReason('paradox')).toBe('回到终端提交报告');
    expect(run.activeFor('paradox')).toBeUndefined();
  });
});
