import { describe, expect, it } from 'vitest';
import { Expedition } from '../src/game/Expedition';
import { GameState } from '../src/game/GameState';
import { SaveManager } from '../src/game/SaveManager';
import { buildTesseract, classifySection, compose4, rotation4, sliceAlongNormal } from '../src/geometry/FourD';
import { mulMat4Vec, transpose4 } from '../src/geometry/linalg';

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

describe('04 research side quest (beyond section stages)', () => {
  it('the hint recipe really cuts a tetrahedron, a truncated tetrahedron and a hexagonal prism', () => {
    const tess = buildTesseract();
    const D = Math.PI / 180;
    const shapeBase = (axDeg: number, ayDeg: number, azDeg: number, c: number): string => {
      const R = compose4(rotation4('zw', azDeg * D), compose4(rotation4('yw', ayDeg * D), rotation4('xw', axDeg * D)));
      const n = mulMat4Vec(transpose4(R), [0, 0, 0, 1]);
      const slice = sliceAlongNormal(tess.vertices, tess.edges, tess.faces, n, c);
      return classifySection(slice, c).name.replace(/（.*$/, '');
    };
    // θ = (132°, 36°, 30°) with c = 1.40 → 0.40 → 0.00 leaves the corner and moves to the centre
    expect(shapeBase(132, 36, 30, 1.4)).toBe('四面体');
    expect(shapeBase(132, 36, 30, 0.4)).toBe('截角四面体');
    expect(shapeBase(132, 36, 30, 0)).toBe('六棱柱');
    // the default panel state is a cube-type slice
    expect(shapeBase(0, 0, 0, 0)).toBe('平行六面体');
  });

  it('beyond tasks activate after the report and reject a section of the wrong shape', () => {
    const run = afterReport();
    expect(run.activeFor('beyond')?.id).toBe('beyond-tetra');
    const wrong = run.submit('beyond', { type: 'beyond-section', shape: '平行六面体', label: '平行六面体（立方体类：8 顶点 / 12 棱 / 6 面）', vertices: 8, edges: 12, faces: 6, c: 0 });
    expect(wrong?.solved).toBe(false);
    expect(wrong?.feedback).toContain('平行六面体');
    expect(wrong?.feedback).toContain('四面体');
    expect(run.state.hasSolvedPuzzle('beyond-tetra')).toBe(false);
    const right = run.submit('beyond', { type: 'beyond-section', shape: '四面体', label: '四面体（4 顶点 / 6 棱 / 4 面）', vertices: 4, edges: 6, faces: 4, c: 1.4 });
    expect(right?.solved).toBe(true);
    expect(run.activeFor('beyond')?.id).toBe('beyond-trunc');
  });

  it('the three section tasks settle in order and file the 04 report', () => {
    const run = afterReport();
    run.submit('beyond', { type: 'beyond-section', shape: '四面体', label: '四面体（4 顶点 / 6 棱 / 4 面）', c: 1.4 });
    expect(run.activeFor('beyond')?.id).toBe('beyond-trunc');
    expect(run.submit('beyond', { type: 'beyond-section', shape: '六棱柱', label: '六棱柱（12 顶点 / 18 棱 / 8 面）', c: 0 })?.solved).toBe(false);
    expect(run.submit('beyond', { type: 'beyond-section', shape: '截角四面体', label: '截角四面体（12 顶点 / 18 棱 / 8 面）', c: 0.4 })?.solved).toBe(true);
    expect(run.activeFor('beyond')?.id).toBe('beyond-hex');
    expect(run.submit('beyond', { type: 'beyond-section', shape: '截角四面体', label: '截角四面体（12 顶点 / 18 棱 / 8 面）', c: 0.4 })?.solved).toBe(false);
    expect(run.submit('beyond', { type: 'beyond-section', shape: '六棱柱', label: '六棱柱（12 顶点 / 18 棱 / 8 面）', c: 0 })?.solved).toBe(true);
    expect(run.activeFor('beyond')).toBeUndefined();
    expect(run.state.current.progress.logs.some((entry) => entry.id === 'experiment:beyond')).toBe(true);
  });
});
