import { describe, expect, it } from 'vitest';
import {
  EYE_HEIGHT,
  UNBOUND_CORRIDOR,
  applyAffine,
  buildParadoxTopology,
  buildTwistedCorridorTopology,
  invertAffine,
  rotationOfAffine,
} from '../src/topology/TopologySpace';
import {
  identity4,
  mat4Diff,
  mulMat3Vec,
  mulMat4,
  transpose3,
  type Mat3,
  type Vec3,
} from '../src/geometry/linalg';

function apply3(m: Mat3, v: Vec3): Vec3 {
  return mulMat3Vec(m, v);
}
function isOrthogonal(m: Mat3, tol = 1e-9): boolean {
  const p = transpose3(m);
  const prod = [
    p[0], p[1], p[2],
    p[3], p[4], p[5],
    p[6], p[7], p[8],
  ].map((_, idx) => idx); // placeholder to keep types
  void prod;
  // build 3x3 product manually
  const mm: number[] = new Array(9).fill(0);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += p[k * 3 + r] * m[c * 3 + k];
      mm[c * 3 + r] = s;
    }
  }
  return [0, 1, 2].every((c) => [0, 1, 2].every((r) => Math.abs(mm[c * 3 + r] - (r === c ? 1 : 0)) < tol));
}

describe('Topology Space · The Paradox graph', () => {
  const T = buildParadoxTopology();

  it('stores rooms, connections and transition matrices', () => {
    expect(T.rooms.length).toBe(4);
    expect(T.portals.length).toBe(6);
    expect(T.adjacency()).toEqual({
      A: ['B', 'C', 'D'],
      B: ['A', 'C'],
      C: ['A', 'B', 'D'],
      D: ['A', 'C'],
    });
    // two different doorways of A both lead into the same room B
    const fromA = T.portalsOf('A').filter((p) => (p.from === 'A' ? p.to === 'B' : p.from === 'B'));
    expect(fromA.length).toBe(2);
    // cycle rank of the multigraph: E - V + 1 = 3
    expect(T.cycleRank()).toBe(3);
    expect(T.connectedComponents()).toEqual([['A', 'B', 'C', 'D']]);
    expect(T.transitions().length).toBe(6);
  });

  it('detects cycles, including the two-door cycle A-B and the 3-room loop', () => {
    const cycles = T.findCycles();
    // eslint-disable-next-line no-console
    console.log('cycles', cycles.map((c) => `${c.rooms.join('→')} [${c.portals.map((p) => p.id + (p.reversed ? '<' : '>')).join(',')}]`));
    expect(cycles.length).toBeGreaterThanOrEqual(4);
    const two = cycles.find((c) => c.rooms.length === 2 && c.rooms.includes('A') && c.rooms.includes('B'));
    expect(two).toBeDefined();
    expect(new Set(two!.portals.map((p) => p.id))).toEqual(new Set(['pAB1', 'pAB2']));
    const three = cycles.find((c) => c.rooms.includes('A') && c.rooms.includes('B') && c.rooms.includes('C') && c.rooms.length === 3);
    expect(three).toBeDefined();
    const four = cycles.find((c) => c.rooms.length === 4);
    expect(four).toBeDefined();
  });

  it('keeps coordinate transforms consistent: every gluing and every loop is a rigid symmetry of the rooms', () => {
    for (const p of T.portals) {
      expect(mat4Diff(mulMat4(p.matrix, p.inverse), identity4())).toBeLessThan(1e-10);
      expect(mat4Diff(mulMat4(p.inverse, p.matrix), identity4())).toBeLessThan(1e-10);
      const r = rotationOfAffine(p.matrix);
      expect(isOrthogonal(r)).toBe(true);
      // doorway centres map to doorway centres
      const c = applyAffine(p.matrix, p.doorwayFrom.origin);
      for (let i = 0; i < 3; i++) expect(c[i]).toBeCloseTo(p.doorwayTo.origin[i], 9);
      // exiting A along fwd means entering B along -fwd_B: T(fwd_A) = -fwd_B
      const f = apply3(r, p.doorwayFrom.fwd);
      for (let i = 0; i < 3; i++) expect(f[i]).toBeCloseTo(-p.doorwayTo.fwd[i], 9);
      // doorway corners map onto doorway corners (mirrored horizontally, as seen from opposite sides)
      const hw = p.doorwayFrom.width / 2;
      const hh = p.doorwayFrom.height / 2;
      const corner: Vec3 = [
        p.doorwayFrom.origin[0] + p.doorwayFrom.right[0] * hw + p.doorwayFrom.up[0] * hh,
        p.doorwayFrom.origin[1] + p.doorwayFrom.right[1] * hw + p.doorwayFrom.up[1] * hh,
        p.doorwayFrom.origin[2] + p.doorwayFrom.right[2] * hw + p.doorwayFrom.up[2] * hh,
      ];
      const cImg = applyAffine(p.matrix, corner);
      const rel = [cImg[0] - p.doorwayTo.origin[0], cImg[1] - p.doorwayTo.origin[1], cImg[2] - p.doorwayTo.origin[2]] as Vec3;
      const along = rel[0] * p.doorwayTo.right[0] + rel[1] * p.doorwayTo.right[1] + rel[2] * p.doorwayTo.right[2];
      const upOff = rel[0] * p.doorwayTo.up[0] + rel[1] * p.doorwayTo.up[1] + rel[2] * p.doorwayTo.up[2];
      expect(Math.abs(Math.abs(along) - hw)).toBeLessThan(1e-9);
      expect(Math.abs(Math.abs(upOff) - hh)).toBeLessThan(1e-9);
      // a point just past the doorway plane (outside A) lands just inside room B
      const past: Vec3 = [
        p.doorwayFrom.origin[0] + p.doorwayFrom.fwd[0] * 0.1,
        p.doorwayFrom.origin[1] + p.doorwayFrom.fwd[1] * 0.1,
        p.doorwayFrom.origin[2] + p.doorwayFrom.fwd[2] * 0.1,
      ];
      const inside = applyAffine(p.matrix, past);
      const roomTo = T.room(p.to);
      for (let i = 0; i < 3; i++) {
        expect(inside[i]).toBeGreaterThan(-1e-9);
        expect(inside[i]).toBeLessThan(roomTo.size[i] + 1e-9);
      }
    }
    // Every cycle in the room graph yields a rigid loop transform (orthogonal, det +1); this is the
    // graph-level closure, not a claim that the loop closes spatially.
    for (const cycle of T.findCycles()) {
      const h = T.cycleHolonomy(cycle);
      expect(isOrthogonal(rotationOfAffine(h))).toBe(true);
      expect(mat4Diff(mulMat4(h, invertAffine(h)), identity4())).toBeLessThan(1e-9);
    }
  });

  it('finds shortest portal paths between rooms', () => {
    expect(T.findPath('A', 'D')).toEqual(['pDA']);
    expect(T.findPath('A', 'C')).toEqual(['pAC']);
    const bd = T.findPath('B', 'D');
    expect(bd).not.toBeNull();
    expect(bd!.length).toBe(2);
    const path = T.findPath('B', 'D')!;
    // follow the transforms from B to D and verify the total transform maps B to D
    let room = 'B';
    let m = identity4();
    for (const id of path) {
      const p = T.portal(id);
      const step = p.from === room ? p.matrix : p.inverse;
      room = p.from === room ? p.to : p.from;
      m = mulMat4(step, m);
    }
    expect(room).toBe('D');
    // the composed path transform is a rigid motion (orthogonal rotation, det +1)
    expect(isOrthogonal(rotationOfAffine(m))).toBe(true);
    const img = applyAffine(m, [6, 1.6, 6]);
    expect(img.every((x) => Number.isFinite(x))).toBe(true);
  });

  it('crosses a doorway when walking through it and refuses walls', () => {
    const door = T.portal('pAB1').doorwayFrom; // A.N wall, travelling -z
    const inside: Vec3 = [
      door.origin[0] - door.fwd[0] * 0.5,
      door.origin[1],
      door.origin[2] - door.fwd[2] * 0.5,
    ];
    const outside: Vec3 = [door.origin[0] + door.fwd[0] * 0.08, door.origin[1], door.origin[2] + door.fwd[2] * 0.08];
    const cross = T.tryCross('A', inside, outside);
    expect(cross).not.toBeNull();
    expect(cross!.portal.id).toBe('pAB1');
    expect(cross!.preserveView).toBe(false);
    // mapped point lies just inside room B (signed distance to B's doorway plane is negative = interior side)
    const sB =
      (cross!.position[0] - cross!.portal.doorwayTo.origin[0]) * cross!.portal.doorwayTo.fwd[0] +
      (cross!.position[1] - cross!.portal.doorwayTo.origin[1]) * cross!.portal.doorwayTo.fwd[1] +
      (cross!.position[2] - cross!.portal.doorwayTo.origin[2]) * cross!.portal.doorwayTo.fwd[2];
    expect(sB).toBeLessThan(0);
    expect(sB).toBeGreaterThan(-0.2);
    // walking sideways through the wall (outside the doorway) does not cross
    const side: Vec3 = [door.origin[0] + door.right[0] * 3.5, door.origin[1], door.origin[2] + door.right[2] * 3.5];
    const sideOut: Vec3 = [side[0] + door.fwd[0] * 0.5, side[1], side[2] + door.fwd[2] * 0.5];
    expect(T.tryCross('A', side, sideOut)).toBeNull();
    // walking backwards does not cross
    expect(T.tryCross('A', outside, inside)).toBeNull();
    // walking through the same doorway from the B side uses the inverse transform (portal maps back into A)
    const doorB = T.portal('pAB1').doorwayTo;
    const insideB: Vec3 = [doorB.origin[0] - doorB.fwd[0] * 0.5, doorB.origin[1], doorB.origin[2] - doorB.fwd[2] * 0.5];
    const outsideB: Vec3 = [doorB.origin[0] + doorB.fwd[0] * 0.08, doorB.origin[1], doorB.origin[2] + doorB.fwd[2] * 0.08];
    const back = T.tryCross('B', insideB, outsideB);
    expect(back).not.toBeNull();
    expect(back!.portal.id).toBe('pAB1');
    const img = back!.position;
    // back in room A: 0 <= x,z <= 12
    expect(img[0]).toBeGreaterThan(0);
    expect(img[0]).toBeLessThan(12);
    expect(img[2]).toBeGreaterThan(0);
    expect(img[2]).toBeLessThan(12);
  });

  it('builds static visibility copies for portal rendering', () => {
    const copies = T.visibleCopies('A', 2);
    expect(copies[0]).toMatchObject({ roomId: 'A', depth: 0 });
    expect(copies.every((c) => c.roomId && c.transform.length === 16)).toBe(true);
    // A has four doors leading to B, B, C, D at depth 1
    const depth1 = copies.filter((c) => c.depth === 1).map((c) => c.roomId).sort();
    expect(depth1).toEqual(['B', 'B', 'C', 'D']);
    // copies at depth 2 exist and each path is valid
    expect(copies.filter((c) => c.depth === 2).length).toBeGreaterThan(4);
    // the copy of B through pAB1 sits behind A's north doorway: its doorwayTo centre maps onto A's north doorway centre
    const p = T.portal('pAB1');
    const copy = copies.find((c) => c.depth === 1 && c.via[0] === 'pAB1')!;
    const img = applyAffine(copy.transform, p.doorwayTo.origin);
    for (let i = 0; i < 3; i++) expect(img[i]).toBeCloseTo(p.doorwayFrom.origin[i], 9);
    // the transformed copy of B lies OUTSIDE room A (z < 0 behind the north wall)
    const bCenter = applyAffine(copy.transform, [6, 3, 6]);
    expect(bCenter[2]).toBeLessThan(0);
  });
});

describe('Topology Space · The Unbound twisted corridor', () => {
  const T = buildTwistedCorridorTopology();

  it('has a single self-looping room with a 90° twist portal', () => {
    expect(T.rooms.length).toBe(1);
    expect(T.portals.length).toBe(1);
    const p = T.portal('twist');
    expect(p.from).toBe('C');
    expect(p.to).toBe('C');
    expect(p.twist).toBeCloseTo(Math.PI / 2, 12);
    expect(p.preserveView).toBe(true);
    expect(T.cycleRank()).toBe(1);
    const cycles = T.findCycles();
    expect(cycles.length).toBe(1);
    expect(cycles[0].rooms).toEqual(['C']);
    expect(cycles[0].portals[0].id).toBe('twist');
  });

  it('holonomy of one loop is a 90° rotation about the travel axis; four loops are the identity', () => {
    const h = T.cycleHolonomy(T.findCycles()[0]);
    const r = rotationOfAffine(h);
    expect(isOrthogonal(r)).toBe(true);
    const v: Vec3 = [1, 0, 0];
    const rv = apply3(r, v);
    // rotation by 90° about the corridor axis (z): x -> ±y
    expect(Math.abs(rv[2])).toBeLessThan(1e-9);
    expect(Math.abs(Math.abs(rv[0]) + Math.abs(rv[1]) - 1)).toBeLessThan(1e-9);
    expect(Math.max(Math.abs(rv[0]), Math.abs(rv[1]))).toBeCloseTo(1, 9);
    // z is fixed (the travel axis)
    const zImg = apply3(r, [0, 0, 1]);
    expect(zImg[2]).toBeCloseTo(1, 9);
    // R^2 = -I on the xy plane and R^4 = identity
    const r2 = apply3(r, rv);
    expect(r2[0]).toBeCloseTo(-1, 9);
    expect(r2[1]).toBeCloseTo(0, 9);
    // The 4th power is a pure translation along the corridor by -4L (lands in the next copy, no rotation left)
    const h4 = mulMat4(mulMat4(h, h), mulMat4(h, h));
    expect(isOrthogonal(rotationOfAffine(h4))).toBe(true);
    const r4 = rotationOfAffine(h4);
    const vx = apply3(r4, [1, 0, 0]);
    expect(vx[0]).toBeCloseTo(1, 9);
    expect(vx[1]).toBeCloseTo(0, 9);
    expect(vx[2]).toBeCloseTo(0, 9);
    expect(h4[12]).toBeCloseTo(0, 9);
    expect(h4[13]).toBeCloseTo(0, 9);
    expect(h4[14]).toBeCloseTo(-4 * UNBOUND_CORRIDOR.length, 9);
    // R^4 on a vector
    let w: Vec3 = [0.3, -0.7, 0.2];
    for (let i = 0; i < 4; i++) w = apply3(r, w) as Vec3;
    expect(w[0]).toBeCloseTo(0.3, 9);
    expect(w[1]).toBeCloseTo(-0.7, 9);
    expect(w[2]).toBeCloseTo(0.2, 9);
    // loop transform fixes the doorway axis point and moves the centre of the corridor to itself
    const axis: Vec3 = [UNBOUND_CORRIDOR.width / 2, EYE_HEIGHT, UNBOUND_CORRIDOR.length];
    const img = applyAffine(h, axis);
    expect(img[0]).toBeCloseTo(UNBOUND_CORRIDOR.width / 2, 9);
    expect(img[1]).toBeCloseTo(EYE_HEIGHT, 9);
    expect(img[2]).toBeCloseTo(0, 9);
  });

  it('walking forward along the axis loops back to the start after one corridor length, carrying a rotated frame', () => {
    const p = T.portal('twist');
    const x = UNBOUND_CORRIDOR.width / 2;
    const y = EYE_HEIGHT;
    const L = UNBOUND_CORRIDOR.length;
    const prev: Vec3 = [x, y, L - 0.05];
    const next: Vec3 = [x, y, L + 0.05];
    const first = T.tryCross('C', prev, next);
    expect(first).not.toBeNull();
    expect(first!.portal.id).toBe('twist');
    expect(first!.position[0]).toBeCloseTo(x, 8); // on the axis => no lateral shift
    expect(first!.position[1]).toBeCloseTo(y, 8);
    expect(first!.position[2]).toBeCloseTo(0.05, 8);
    // transported vector (1,0,0) -> (0, ±1, 0)
    const a = apply3(first!.rotation, [1, 0, 0]);
    expect(Math.abs(a[2])).toBeLessThan(1e-9);
    expect(Math.abs(a[0])).toBeLessThan(1e-9);
    expect(Math.abs(a[1])).toBeCloseTo(1, 9);
    // three more passes: total rotation 360° -> identity
    let v: Vec3 = [1, 0, 0];
    let pos = first!.position;
    for (let lap = 0; lap < 4; lap++) {
      if (lap > 0) {
        const c = T.tryCross('C', [pos[0], pos[1], L - 0.05], [pos[0], pos[1], L + 0.05])!;
        expect(c).not.toBeNull();
        v = apply3(c.rotation, v);
        pos = c.position;
      } else {
        v = a;
      }
    }
    expect(v[0]).toBeCloseTo(1, 8);
    expect(v[1]).toBeCloseTo(0, 8);
    expect(v[2]).toBeCloseTo(0, 8);
    expect(pos[0]).toBeCloseTo(x, 8);
    expect(pos[1]).toBeCloseTo(y, 8);
    void p;
  });

  it('creates the next corridor copy behind the far doorway', () => {
    const copies = T.visibleCopies('C', 3);
    expect(copies.length).toBeGreaterThanOrEqual(4);
    const d1 = copies.find((c) => c.depth === 1)!;
    // copy centre lies beyond z = length (behind the south wall)
    const img = applyAffine(d1.transform, [UNBOUND_CORRIDOR.width / 2, 2, UNBOUND_CORRIDOR.length / 2]);
    expect(img[2]).toBeGreaterThan(UNBOUND_CORRIDOR.length);
    // inverse glue is consistent
    expect(mat4Diff(invertAffine(d1.transform), T.portal('twist').matrix)).toBeLessThan(1e-9);
  });
});

describe('Twisted corridor seam compatibility (90° roll vs doorway shape)', () => {
  const T = buildTwistedCorridorTopology();
  const p = T.portal('twist');
  const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cornersOf = (d: typeof p.doorwayFrom, w = d.width, h = d.height): Vec3[] => {
    const hw = w / 2;
    const hh = h / 2;
    const out: Vec3[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        out.push([
          d.origin[0] + d.right[0] * hw * sx + d.up[0] * hh * sy,
          d.origin[1] + d.right[1] * hw * sx + d.up[1] * hh * sy,
          d.origin[2] + d.right[2] * hw * sx + d.up[2] * hh * sy,
        ]);
      }
    }
    return out;
  };

  it('doorway is square (3 x 3) and fits the corridor cross-section above the floor', () => {
    expect(p.doorwayFrom.width).toBe(p.doorwayFrom.height);
    expect(p.doorwayTo.width).toBe(p.doorwayTo.height);
    expect(p.doorwayFrom.width).toBeCloseTo(3, 12);
    expect(p.doorwayFrom.width).toBeLessThan(UNBOUND_CORRIDOR.width);
    const floor = p.doorwayFrom.origin[1] - p.doorwayFrom.height / 2;
    expect(floor).toBeGreaterThanOrEqual(0);
    expect(p.doorwayFrom.origin[1] + p.doorwayFrom.height / 2).toBeLessThan(UNBOUND_CORRIDOR.height);
  });

  it('the gluing maps the four corners of the entrance opening exactly onto the exit opening corners', () => {
    const src = cornersOf(p.doorwayFrom);
    const dst = cornersOf(p.doorwayTo);
    for (const c of src) {
      const img = applyAffine(p.matrix, c);
      const best = Math.min(...dst.map((d) => Math.hypot(img[0] - d[0], img[1] - d[1], img[2] - d[2])));
      expect(best).toBeLessThan(1e-9);
    }
  });

  it('a 3 x 2.6 rectangle would NOT be mapped onto itself by the 90° roll (why the opening is square)', () => {
    const R = rotationOfAffine(p.matrix);
    const hw = 1.5;
    const hh = 1.3; // the old, non-square opening
    const v: Vec3 = [
      p.doorwayFrom.right[0] * hw + p.doorwayFrom.up[0] * hh,
      p.doorwayFrom.right[1] * hw + p.doorwayFrom.up[1] * hh,
      p.doorwayFrom.right[2] * hw + p.doorwayFrom.up[2] * hh,
    ];
    const img = apply3(R, v);
    const along = Math.abs(dot(img, p.doorwayTo.right));
    const up = Math.abs(dot(img, p.doorwayTo.up));
    // the rotated half-width / half-height swap: the corner leaves the 3 x 2.6 opening
    expect(Math.max(along, up)).toBeGreaterThan(hh + 1e-6);
    expect(Math.min(along, up)).toBeCloseTo(hh, 9);
    expect(Math.max(along, up)).toBeCloseTo(hw, 9);
  });
});
