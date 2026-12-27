import { describe, expect, it } from 'vitest';
import { Expedition } from '../src/game/Expedition';
import { GameState } from '../src/game/GameState';
import { SAVE_KEY, SaveManager } from '../src/game/SaveManager';
import { GATE_ALIGNMENT, RELAY_ALIGNMENT, rangeCheck, relayCheck } from '../src/game/Survey';
import { HyperbolicSpace } from '../src/geometry/HyperbolicSpace';
import { buildSurveyRoute } from '../src/geometry/SurveyRoute';
import { add4, mdot, mnorm4, scale4, type Vec4 } from '../src/geometry/linalg';
import { AREA_ORDER } from '../src/worlds/areas';

const H = new HyperbolicSpace();
const origin = H.origin();
const f: Vec4 = [0, 1, 0, 0];
const u: Vec4 = [0, 0, 1, 0];
const r = H.rightOf(origin, f, u);
const a = H.exp(origin, f, 1.95);
const b = H.exp(origin, mnorm4(add4(scale4(f, 0.36), scale4(r, 0.93))), 2.95);
const c = H.exp(origin, mnorm4([0, 0.62, 0.42, 0.66]), 3.85);
const lengths = [a, b, c].map((point) => H.distance(origin, point));
const { midpoint, center } = buildSurveyRoute(H, origin, a, b);
const signal = (index: number) => ({ type: 'signal', gate: 0, index, lengths });
const bridge = (p: Vec4) => {
  const left = H.log(p, a);
  const right = H.log(p, b);
  return { type: 'bridge', a: left.length, b: right.length, alignment: mdot(left.direction, right.direction) };
};
const calibrate = (p: Vec4, facing = 1) => ({
  type: 'calibrate', gate: H.distance(origin, p), ring: H.distance(center, p), facing,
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

function load(store: Storage) {
  return new Expedition(new GameState(new SaveManager(store)));
}

function startSurvey(store = storage()) {
  const run = load(store);
  run.state.newGame(true);
  run.enter('nexus');
  run.submit('nexus', { type: 'foyer' });
  run.submit('nexus', { type: 'terminal' });
  run.enter('expanding');
  return run;
}

describe('research campaign and v2 saves', () => {
  it('gates the first portal on both controls and refuses early visits and out-of-order submissions', () => {
    const run = load(storage());
    run.state.newGame(true);
    run.enter('nexus');
    expect(run.active?.id).toBe('foyer');
    expect(run.lockReason('expanding')).toContain('前厅');
    expect(run.submit('nexus', { type: 'terminal' })?.solved).toBe(false);
    expect(run.submit('expanding', signal(0))).toBeNull();
    run.enter('expanding');
    expect(run.state.current.area).toBe('nexus');
    expect(run.logs.byArea('expanding')).toHaveLength(0);
    run.submit('nexus', { type: 'foyer' });
    expect(run.lockReason('expanding')).toContain('中央');
    run.submit('nexus', { type: 'terminal' });
    expect(run.lockReason('expanding')).toBeNull();
    expect(run.state.isAreaUnlocked('expanding')).toBe(true);
    expect(run.state.isAreaUnlocked('return')).toBe(false);
    expect(run.lockReason('return')).toContain('校准');
  });

  it('orders the supplied measurements even if the beacons have exchanged positions', () => {
    const run = startSurvey();
    const swapped = [lengths[2], lengths[0], lengths[1]];
    const press = (index: number) => run.submit('expanding', { ...signal(index), lengths: swapped });
    expect(press(0)).toMatchObject({ solved: false, progress: 0 });
    expect(press(1)).toMatchObject({ solved: false, progress: 1 });
    expect(press(2)).toMatchObject({ solved: false, progress: 2 });
    expect(press(0)?.solved).toBe(true);
    expect(swapped).toEqual([lengths[2], lengths[0], lengths[1]]);
  });

  it('persists partial sequences, wrong-order resets and exactly one discovery on completion', () => {
    const store = storage();
    const run = startSurvey(store);
    run.submit('expanding', signal(0));
    const resumed = load(store);
    expect(resumed.state.campaign).toBe(true);
    expect(resumed.state.signals).toBe(1);
    expect(resumed.submit('expanding', signal(2))).toMatchObject({ solved: false, progress: 0 });
    const retry = load(store);
    expect(retry.state.signals).toBe(0);
    retry.submit('expanding', signal(0));
    retry.submit('expanding', signal(1));
    const final = load(store);
    expect(final.state.signals).toBe(2);
    expect(final.submit('expanding', signal(2))?.solved).toBe(true);
    expect(final.submit('expanding', signal(2))?.solved).toBe(false);
    const saved = load(store);
    expect(saved.state.signals).toBe(0);
    expect(saved.active?.id).toBe('bridge');
    expect(saved.logs.list('space').map(({ id }) => id)).toEqual(['discovery:survey-compression']);
  });

  it('preserves an incomplete sequence when the console is out of reach or readings are invalid', () => {
    const run = startSurvey();
    run.submit('expanding', { ...signal(0), gate: 0.45 });
    expect(run.state.signals).toBe(1);
    const missing = [1, 2, 3];
    delete missing[2];
    for (const invalid of [
      { gate: 0.451 }, { gate: -1 }, { gate: NaN }, { index: 3 }, { index: '1' },
      { lengths: [1, 2] }, { lengths: missing }, { lengths: [1, 2, 2] },
      { lengths: [1, '2', 3] }, { lengths: [1, 2, Infinity] }, { lengths: [-1, 2, 3] },
    ]) {
      expect(run.submit('expanding', { ...signal(1), ...invalid })?.solved).toBe(false);
      expect(run.state.signals).toBe(1);
    }
    expect(run.active?.id).toBe('triangulate');
  });

  it('requires an aligned geodesic midpoint and an aimed shot inside the actual ring before unlocking and filing', () => {
    const store = storage();
    const run = startSurvey(store);
    for (const i of [0, 1, 2]) run.submit('expanding', signal(i));
    const pa = H.project(a);
    const pb = H.project(b);
    const chartMidpoint = H.hyperFromBall([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2]);
    expect(run.submit('expanding', bridge(chartMidpoint))?.solved).toBe(false);
    const offAxis = bridge(H.exp(midpoint, u, 0.25));
    expect(offAxis.a).toBeCloseTo(offAxis.b, 9);
    expect(run.submit('expanding', offAxis)?.solved).toBe(false);
    expect(run.submit('expanding', bridge(midpoint))?.solved).toBe(true);
    expect(run.active?.id).toBe('calibrate');
    expect(run.submit('expanding', { type: 'calibrate', gate: 3, facing: 1 })?.solved).toBe(false);
    expect(run.submit('expanding', calibrate(H.exp(origin, u, 3)))?.solved).toBe(false);
    expect(run.submit('expanding', calibrate(center, -1))?.solved).toBe(false);
    expect(run.submit('expanding', calibrate(H.exp(center, H.log(center, origin).direction, 0.2)))?.solved).toBe(false);
    expect(run.state.isAreaUnlocked('return')).toBe(false);
    expect(run.submit('expanding', calibrate(center))?.solved).toBe(true);
    const report = load(store);
    expect(report.active?.id).toBe('report');
    expect(report.lockReason('return')).toBeNull();
    expect(report.state.isAreaUnlocked('return')).toBe(true);
    expect(report.lockReason('paradox')).toContain('报告');
    report.enter('nexus');
    expect(report.submit('nexus', { type: 'terminal' })?.solved).toBe(true);
    expect(report.submit('nexus', { type: 'terminal' })).toBeNull();
    const complete = load(store);
    expect(complete.active).toBeUndefined();
    expect(complete.state.current.progress.mainline).toBe('complete');
    expect(complete.logs.list('puzzle')).toHaveLength(6);
    expect(complete.logs.list('experiment')).toHaveLength(1);
    for (const area of AREA_ORDER) {
      if (area === 'unknown') {
        // 06 曲率核心 opens only once all five echoes (01–05) are restored
        expect(complete.lockReason(area)).toContain('01–05');
        expect(complete.lockReason(area)).toContain('还剩 14 步');
        continue;
      }
      expect(complete.lockReason(area)).toBeNull();
      expect(complete.state.isAreaUnlocked(area)).toBe(true);
    }
  });

  it('rejects invalid lengths and impossible direction cosines before checking alignment', () => {
    for (const invalid of [NaN, Infinity, -Infinity, null, '1']) {
      expect(relayCheck(invalid, 1, -1).solved).toBe(false);
      expect(relayCheck(1, 1, invalid).solved).toBe(false);
      expect(rangeCheck(invalid, 1, 0).solved).toBe(false);
      expect(rangeCheck(3, invalid, 0).solved).toBe(false);
      expect(rangeCheck(3, 1, invalid).solved).toBe(false);
    }
    expect(relayCheck(-1, -1, -1).solved).toBe(false);
    expect(relayCheck(1, 1, -1.1).solved).toBe(false);
    expect(rangeCheck(3, 1.1, 0).solved).toBe(false);
    expect(rangeCheck(3, 1, -1).solved).toBe(false);
  });

  it('accepts inclusive tolerances and rejects just-outside readings', () => {
    expect(relayCheck(1.1, 0.95, RELAY_ALIGNMENT).solved).toBe(true);
    expect(relayCheck(1.101, 0.95, -1).solved).toBe(false);
    expect(relayCheck(1, 1, RELAY_ALIGNMENT + 0.001).solved).toBe(false);
    for (const gate of [2.88, 3.12]) expect(rangeCheck(gate, GATE_ALIGNMENT, 0.38).solved).toBe(true);
    for (const gate of [2.879, 3.121]) expect(rangeCheck(gate, 1, 0).solved).toBe(false);
    expect(rangeCheck(3, 1, 0.381).solved).toBe(false);
    expect(rangeCheck(3, GATE_ALIGNMENT - 0.001, 0).solved).toBe(false);
  });

  it('keeps old v2 saves in free exploration and clears partial signals when changing mode', () => {
    const store = storage();
    store.setItem(SAVE_KEY, JSON.stringify({
      version: 2, area: 'expanding', progress: { solvedPuzzles: ['sync', 'sample'], mainline: 'relay' },
      settings: { muted: true }, player: { area: 'expanding', pose: { pitch: 0.2 } },
    }));
    const run = load(store);
    expect(run.state.campaign).toBe(false);
    expect(run.state.signals).toBe(0);
    expect(run.state.current.player.pose.pitch).toBe(0.2);
    expect(run.active?.id).toBe('relay');
    for (const area of AREA_ORDER) expect(run.lockReason(area)).toBeNull();
    run.state.newGame(true);
    expect(run.active?.id).toBe('foyer');
    run.state.setSignals(2);
    run.state.newGame(false);
    expect(run.active?.id).toBe('sync');
    expect(load(store).state.current).toMatchObject({ settings: { muted: true }, progress: { campaign: false, signals: 0 } });
    store.setItem(SAVE_KEY, JSON.stringify({ version: 2, progress: { campaign: 'true', signals: 3 } }));
    expect(load(store).state.current.progress).toMatchObject({ campaign: false, signals: 0 });
  });
});
