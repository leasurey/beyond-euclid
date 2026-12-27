import { describe, expect, it } from 'vitest';
import { ECHO_DEFS, Expedition } from '../src/game/Expedition';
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

function afterReport(): Expedition {
  const run = new Expedition(new GameState(new SaveManager(storage())));
  run.state.newGame(true);
  run.enter('nexus');
  run.debugSolve(['foyer', 'sync', 'triangulate', 'bridge', 'calibrate', 'report']);
  return run;
}

describe('the five echoes of the Fold', () => {
  it('defines exactly five echoes over 01–05, with 14 required steps in total', () => {
    expect(ECHO_DEFS).toHaveLength(5);
    expect(ECHO_DEFS.map((echo) => echo.area)).toEqual(['expanding', 'return', 'paradox', 'beyond', 'unbound']);
    expect(ECHO_DEFS.reduce((sum, echo) => sum + echo.required.length, 0)).toBe(14);
    expect(ECHO_DEFS[0].required).toEqual(['equidistant']);
  });

  it('starts dormant, activates after the 01 report, and points at the next echo', () => {
    const run = afterReport();
    expect(run.echoCount()).toBe(0);
    expect(run.echoTotal()).toBe(5);
    const all = run.echoes();
    expect(all.every((echo) => echo.active && !echo.done)).toBe(true);
    expect(all[0]).toMatchObject({ area: 'expanding', step: 0, steps: 1, stageId: 'equidistant' });
    expect(all[1]).toMatchObject({ area: 'return', step: 0, steps: 3, stageId: 'sphere-route' });
    expect(run.nextEcho()?.area).toBe('expanding');

    run.debugSolve(['equidistant']);
    expect(run.echoStatus('expanding')).toMatchObject({ done: true, step: 1, steps: 1 });
    expect(run.echoCount()).toBe(1);
    // optional 01 landmarks do not block or delay the echo chain
    expect(run.echoStatus('expanding')?.stageId).toBeUndefined();
    expect(run.nextEcho()?.area).toBe('return');
    // 06 stays closed until every other echo is restored
    expect(run.lockReason('unknown')).toContain('还剩 13 步');

    run.debugSolve(['sphere-route', 'sphere-loop', 'sphere-choice']);
    expect(run.echoStatus('return')).toMatchObject({ done: true, step: 3, steps: 3 });
    expect(run.echoCount()).toBe(2);
    expect(run.nextEcho()?.area).toBe('paradox');
    expect(run.lockReason('unknown')).toContain('还剩 10 步');
  });

  it('restoring all five echoes opens the 06 curvature core', () => {
    const run = afterReport();
    expect(run.lockReason('unknown')).not.toBeNull();
    run.debugSolve(ECHO_DEFS.flatMap((echo) => [...echo.required]));
    expect(run.echoCount()).toBe(5);
    expect(run.nextEcho()).toBeNull();
    expect(run.lockReason('unknown')).toBeNull();
    expect(run.activeFor('unknown')?.id).toBe('core-bench');
    // echoes themselves are no longer active once restored
    expect(run.echoes().every((echo) => echo.done && !echo.active)).toBe(true);
  });

  it('free exploration has no active echo chain but still unlocks every area', () => {
    const run = new Expedition(new GameState(new SaveManager(storage())));
    run.state.newGame(false);
    expect(run.echoes().every((echo) => !echo.active && !echo.done)).toBe(true);
    for (const area of ['nexus', 'expanding', 'return', 'paradox', 'beyond', 'unbound', 'unknown'] as const) {
      expect(run.lockReason(area)).toBeNull();
    }
    expect(run.activeFor('return')).toBeUndefined();
  });

  it('treats optional 01 exhibits as optional for completion and switches to post-core guidance', () => {
    const run = afterReport();
    expect(run.complete).toBe(false);
    run.debugSolve([...ECHO_DEFS.flatMap((echo) => [...echo.required]), 'core-bench', 'core-ignite']);
    // beam/window (former 01 mainline exhibits) are still unsolved, yet the campaign is complete
    expect(run.state.hasSolvedPuzzle('beam')).toBe(false);
    expect(run.complete).toBe(true);
    expect(run.objective('unknown')).toContain('折界已重新开启');
    expect(run.objective('nexus')).toContain('折界已重新开启');
    expect(run.objective('return')).toContain('折界已重新开启');
  });

  it('guides the player back to the fold while echoes remain', () => {
    const run = afterReport();
    run.enter('nexus');
    expect(run.objective('nexus')).toContain('回声 0 / 5');
    expect(run.objective('nexus')).toContain('01');
    run.debugSolve(['equidistant', 'sphere-route', 'sphere-loop', 'sphere-choice']);
    expect(run.objective('return')).toContain('回声已稳定');
    expect(run.objective('nexus')).toContain('回声 2 / 5');
    expect(run.objective('nexus')).toContain('03');
  });
});
