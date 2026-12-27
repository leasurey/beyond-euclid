import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TubeBuffer } from '../src/core/TubeBuffer';
import { MeshBuilder } from '../src/core/MeshBuilder';
import type { Vec3 } from '../src/geometry/linalg';

const path: Vec3[] = [
  [0, 0, 0],
  [0.5, 0.1, 1],
  [1.1, 0.25, 2.2],
  [1.4, 0.1, 3.6],
  [2.6, 0.3, 4.2],
];
const radiusAt = (i: number): number => 0.05 + i * 0.01;
const positionsOf = (tube: TubeBuffer): Float32Array =>
  tube.geometry.attributes.position.array as Float32Array;

describe('TubeBuffer (fixed-topology dynamic tube for the live geodesic guide)', () => {
  it('places rings exactly like MeshBuilder.tube for the same path', () => {
    const mb = new MeshBuilder();
    mb.tube(path, radiusAt, 4, [1, 1, 1], [1, 1, 1]);
    const built = mb.build();
    const tube = new TubeBuffer(path.length, 4);
    expect(tube.update(path, (i) => radiusAt(i))).toBe(path.length);
    const expected = built.attributes.position.array as ArrayLike<number>;
    const actual = positionsOf(tube);
    expect(actual.length).toBe(expected.length);
    for (let i = 0; i < expected.length; i++) expect(actual[i]).toBeCloseTo(expected[i], 5);
    expect(tube.geometry.index?.count).toBe((path.length - 1) * 4 * 6);
  });

  it('rewrites positions in place: same geometry, attribute, array and index across updates', () => {
    const tube = new TubeBuffer(path.length, 4);
    const geometry = tube.geometry;
    const attribute = geometry.attributes.position as THREE.BufferAttribute;
    const storage = attribute.array;
    const index = geometry.index as THREE.BufferAttribute;
    const indexStorage = index.array;
    tube.update(path, (i) => radiusAt(i));
    const before = Float32Array.from(storage as Float32Array);
    const versionAfterFirst = attribute.version;
    const moved = path.map((p): Vec3 => [p[0] + 1, p[1], p[2]]);
    expect(tube.update(moved, (i) => radiusAt(i))).toBe(path.length);
    expect(tube.geometry).toBe(geometry);
    expect(tube.geometry.attributes.position).toBe(attribute);
    expect(attribute.array).toBe(storage);
    expect(tube.geometry.index).toBe(index);
    expect(index.array).toBe(indexStorage);
    expect(attribute.version).toBeGreaterThan(versionAfterFirst);
    const after = positionsOf(tube);
    expect(Array.from(after)).not.toEqual(Array.from(before));
    // the rewritten buffer equals a freshly built tube on the moved path
    const fresh = new TubeBuffer(path.length, 4);
    fresh.update(moved, (i) => radiusAt(i));
    const freshPos = positionsOf(fresh);
    for (let i = 0; i < freshPos.length; i++) expect(after[i]).toBeCloseTo(freshPos[i], 5);
  });

  it('collapses invalid rings onto the previous valid centre without touching topology', () => {
    const tube = new TubeBuffer(5, 4);
    const bad: (Vec3 | null)[] = [path[0], null, [NaN, 0, 0], path[3], path[4]];
    expect(tube.update(bad, (i) => radiusAt(i))).toBe(3);
    const pos = positionsOf(tube);
    expect(pos.every((v) => Number.isFinite(v))).toBe(true);
    for (const ring of [1, 2]) {
      for (let k = 0; k < 4; k++) {
        const o = (ring * 4 + k) * 3;
        expect(Math.hypot(pos[o], pos[o + 1], pos[o + 2])).toBeLessThan(1e-6);
      }
    }
    expect(tube.update([null, null, null, null, null], (i) => radiusAt(i))).toBe(0);
    expect(pos.every((v) => v === 0)).toBe(true);
  });
});
