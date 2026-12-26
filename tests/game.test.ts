import { describe, expect, it, vi } from 'vitest';
import { ExplorationLog } from '../src/core/ExplorationLog';
import { Expedition } from '../src/game/Expedition';
import { createGameState, GameState } from '../src/game/GameState';
import { InteractionSystem } from '../src/game/InteractionSystem';
import { PuzzleSystem } from '../src/game/PuzzleSystem';
import { LEGACY_LOG_KEY, SAVE_KEY, SaveManager } from '../src/game/SaveManager';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { SphericalLoopTracker } from '../src/geometry/SphericalLoop';
import { dot4, identity4, mdot, type Vec4 } from '../src/geometry/linalg';
import { readFrame } from '../src/worlds/frames';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index) => Array.from(data.keys())[index] ?? null,
  };
}

describe('versioned saves', () => {
  it('writes a fresh timestamp, preserves the full frame, and isolates snapshots', () => {
    const storage = memoryStorage();
    let clock = 10;
    const saves = new SaveManager(storage, () => clock);
    expect(saves.continueGame()).toBeNull();
    const state = new GameState(saves);
    state.unlockArea('return');
    const frame = identity4();
    state.setArea('return', { position: [1, 0, 0], pitch: 0.4, yaw: 0, extra: { frame } });
    frame[0] = 42;
    const copy = state.current;
    (copy.player.pose.extra!.frame as number[])[0] = 13;
    copy.progress.unlockedAreas.length = 0;
    clock = 55;
    state.save();
    const saved = saves.continueGame()!;
    expect(saved.savedAt).toBe(55);
    expect(saved.player.pose.extra?.frame).toEqual(identity4());
    expect(saved.progress.unlockedAreas).toEqual(['nexus', 'return']);
    expect(saved.player.area).toBe('return');
  });

  it('does not capture a stale pose or write to storage on every tick', () => {
    const storage = memoryStorage();
    const state = new GameState(new SaveManager(storage));
    const capture = vi.fn((data: ReturnType<typeof state.save>) => { data.player.pose.yaw = 0.72; });
    state.capture = capture;
    expect(state.tick(NaN)).toBe(false);
    expect(state.tick(14999)).toBe(false);
    expect(capture).not.toHaveBeenCalled();
    expect(state.tick(1)).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(state.saves.lastReason).toBe('interval');
    expect(state.saves.load().player.pose.yaw).toBe(0.72);
    state.tick(14000);
    state.save();
    expect(state.tick(1000)).toBe(false);
  });

  it('migrates old discoveries once; a full reset cannot resurrect the old save', () => {
    const storage = memoryStorage();
    storage.setItem(LEGACY_LOG_KEY, JSON.stringify({ version: 1, totalSeconds: 29, areas: { return: {}, wrong: {} },
      discoveries: { ring: { title: '起点', area: 'return', at: 12 } } }));
    const saves = new SaveManager(storage);
    const state = new GameState(saves);
    expect(state.current.timers.explorationSeconds).toBe(29);
    expect(state.current.progress.unlockedAreas).toEqual(['nexus', 'return']);
    expect(saves.load().progress.logs).toMatchObject([{ id: 'discovery:ring', title: '起点', at: 12 }]);
    state.setSetting('muted', true);
    state.newGame();
    expect(state.current.settings.muted).toBe(true);
    expect(saves.load().progress.logs).toEqual([]);
    expect(storage.getItem(LEGACY_LOG_KEY)).not.toBeNull();
    state.reset();
    expect(storage.length).toBe(0);
    expect(saves.continueGame()).toBeNull();
  });

  it.each([['{bad', 'invalid-data'], ['{"version":99}', 'unsupported-version']])('preserves unreadable data: %s', (raw, error) => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, raw);
    const saves = new SaveManager(storage);
    expect(saves.continueGame()).toBeNull();
    expect(saves.lastError).toBe(error);
    expect(storage.getItem(SAVE_KEY)).toBe(raw);
  });

  it('sanitizes missing fields and rejects mismatched poses and invalid log areas', () => {
    const storage = memoryStorage();
    storage.setItem(SAVE_KEY, JSON.stringify({ version: 2, area: 'return', player: { area: 'nexus', pose: { yaw: 12 } },
      progress: { solvedPuzzles: ['ok', 'ok', 4], hintsUsed: { ok: 2, wrong: 5 },
        logs: [{ id: 'bad', category: 'map', title: '', text: '', area: 'bad', at: 2 }] } }));
    const saved = new SaveManager(storage).load();
    expect(saved.player).toMatchObject({ area: 'return', pose: { yaw: 0 } });
    expect(saved.progress).toMatchObject({ solvedPuzzles: ['ok'], hintsUsed: { ok: 2 }, logs: [] });
  });

  it('keeps progress in memory without claiming success when writes are blocked', () => {
    const storage = memoryStorage();
    storage.setItem = () => { throw new Error('quota'); };
    const state = new GameState(new SaveManager(storage));
    state.solvePuzzle('sample');
    expect(state.hasSolvedPuzzle('sample')).toBe(true);
    expect(state.saves.stored).toBe(false);
  });

  it('repairs malformed legacy visit data before displaying or incrementing it', () => {
    const storage = memoryStorage();
    storage.setItem(LEGACY_LOG_KEY, JSON.stringify({ version: 1, totalSeconds: -3,
      areas: { return: { visits: 'not a counter', seconds: -12 }, expanding: null } }));
    const log = new ExplorationLog(storage);
    expect(log.summary()).toMatchObject({ visited: 1, totalSeconds: 0 });
    log.visit('return');
    log.tick(1.5);
    expect(log.data.areas.return).toMatchObject({ visits: 2, seconds: 1.5 });
  });
});

describe('research and interaction rules', () => {
  it('gates an unlock on discoveries, puzzle completion and story stage; repeated discoveries do not write', () => {
    const state = createGameState();
    const expedition = new Expedition(state);
    expedition.progress.registerArea({ area: 'expanding', discoveries: ['halo'], puzzles: ['sync'], mainline: 'sample' });
    expect(state.setArea('expanding')).toBe(false);
    expect(expedition.progress.unlock('expanding')).toBe(false);
    const discovery = { area: 'nexus' as const, title: '中央光环' };
    expect(expedition.discoveries.discover('halo', discovery).firstTime).toBe(true);
    expect(expedition.discoveries.discover('halo', discovery).firstTime).toBe(false);
    expect(expedition.logs.list('space')).toHaveLength(1);
    expect(expedition.progress.unlock('expanding')).toBe(false);
    expedition.submit('nexus', { type: 'terminal' });
    expect(expedition.progress.unlock('expanding')).toBe(true);
    expect(state.setArea('expanding')).toBe(true);
  });

  it('only solves once, persists the onSolve changes, and reveals at most three hints', () => {
    const state = new GameState(new SaveManager(memoryStorage()));
    const expedition = new Expedition(state);
    expect(expedition.hints.usedLevel('sync')).toBeUndefined();
    for (const level of [1, 2, 3]) expect(expedition.hints.request('sync')?.level).toBe(level);
    expect(expedition.hints.request('sync')).toBeNull();
    const puzzles = new PuzzleSystem(state);
    const onSolve = vi.fn(() => state.setMainline('ready', false));
    puzzles.register({ id: 'test', hints: { 1: '', 2: '', 3: '' }, goal: '', check: (event) => event.type === 'ok', onSolve });
    expect(puzzles.evaluate('test', { type: 'wrong' }).solved).toBe(false);
    expect(puzzles.evaluate('test', { type: 'ok' }).solved).toBe(true);
    expect(puzzles.evaluate('test', { type: 'ok' }).alreadySolved).toBe(true);
    expect(onSolve).toHaveBeenCalledTimes(1);
    expect(state.saves.load().progress).toMatchObject({ mainline: 'ready', solvedPuzzles: ['test'], hintsUsed: { sync: 3 } });
  });

  it('rejects the projected midpoint and an equidistant off-axis position, then requires a correctly aimed return signal', () => {
    const expedition = new Expedition(createGameState());
    const space = new HyperbolicSpace(1);
    const origin: Vec4 = [1, 0, 0, 0];
    const forward: Vec4 = [0, 1, 0, 0];
    const beacon = space.exp(origin, forward, 1.95);
    const measure = (point: Vec4, facing = 0) => {
      const start = space.log(point, origin);
      const end = space.log(point, beacon);
      return expedition.submit('expanding', { type: 'measure', gate: start.length, beacon: end.length,
        alignment: mdot(start.direction, end.direction), facing });
    };
    expect(measure(beacon)).toBeNull();
    expedition.submit('nexus', { type: 'terminal' });
    expect(measure(beacon)?.solved).toBe(true);
    const chart = space.project(beacon);
    const midpoint = space.exp(origin, forward, 0.975);
    expect(measure(space.hyperFromBall([chart[0] / 2, 0, 0]))?.solved).toBe(false);
    expect(measure(space.exp(midpoint, [0, 0, 1, 0], 0.3))?.solved).toBe(false);
    expect(measure(midpoint)?.solved).toBe(true);
    expect(measure(beacon, 1)?.solved).toBe(false);
    const target = space.exp(origin, forward, 3);
    expect(measure(target, -1)?.solved).toBe(false);
    expect(measure(target, 1)?.solved).toBe(true);
    expedition.submit('nexus', { type: 'terminal' });
    expect(expedition.logs.list('experiment')).toHaveLength(1);
    expect(expedition.active).toBeUndefined();
  });

  it('filters unreachable objects and debounces interaction across frames', () => {
    const interaction = new InteractionSystem();
    const item = { id: 'near', radius: 2, distance: () => 1, prompt: () => 'start', onInteract: vi.fn() };
    expect(interaction.nearest([{ ...item, distance: () => 0, enabled: () => false }, { ...item, distance: () => 3 }, item])).toBe(item);
    expect(interaction.consume(true, 10)).toBe(true);
    expect(interaction.consume(true, 309)).toBe(false);
    expect(interaction.consume(true, 310)).toBe(true);
  });

  it('lets a nearby finite-range exit win over a disabled infinite-range guide', () => {
    const interaction = new InteractionSystem();
    const gate = { id: 'gate', radius: 1.45, distance: () => 1, prompt: () => '返回枢纽', onInteract: vi.fn() };
    const guide = { id: 'guide', radius: Infinity, distance: () => 1, enabled: () => false,
      prompt: () => '靠近起点', onInteract: vi.fn() };
    expect(interaction.nearest([guide, gate])).toBe(gate);
  });

  it('validates the metric and rejects malformed embedded frames', () => {
    const frame = identity4();
    expect(readFrame(frame, false)).not.toBeNull();
    expect(readFrame(frame, true)).not.toBeNull();
    const boost = new HyperbolicSpace(1).boostInverse([Math.cosh(1), Math.sinh(1), 0, 0]);
    const axes = readFrame(boost, true)!;
    expect(dot4(axes[0], axes[0])).toBeGreaterThan(1);
    expect(readFrame(boost, false)).toBeNull();
    expect(readFrame([NaN, ...frame.slice(1)], true)).toBeNull();
  });

  it('resumes a genuine great-circle pass without crediting a jump or closing just by loading', () => {
    const first = new SphericalLoopTracker();
    const resumed = new SphericalLoopTracker();
    const point = (step: number): Vec4 => [Math.cos(step * Math.PI / 16), Math.sin(step * Math.PI / 16), 0, 0];
    const walk = (tracker: SphericalLoopTracker, step: number) => tracker.add(point(step - 1), point(step), point(step + 8));
    for (let step = 1; step <= 16; step++) walk(first, step);
    expect(resumed.restore(first.snapshot(), point(0))).toBe(false);
    expect(resumed.restore(first.snapshot(), point(16))).toBe(true);
    expect(resumed.closed).toBe(false);
    expect(resumed.progress).toBeCloseTo(0.5);
    for (let step = 17; step <= 32; step++) walk(resumed, step);
    expect(resumed.closed).toBe(true);
  });
});
