import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildParadoxTopology, buildTwistedCorridorTopology } from '../src/topology/TopologySpace';
import { isRigidMotion, mapDirection, mapPoint } from '../src/spatial/SpatialMapping';
import { makeWindow, windowCorners, type SpatialWindow } from '../src/spatial/SpatialWindow';
import { createAperturePlanes, insidePyramid, pyramidDistances, updateAperturePlanes } from '../src/spatial/SpatialVisibility';
import { FRAME, doorFrameRects, doorGlowRects } from '../src/spatial/SpatialBoundary';
import {
  crossingStep,
  describeRigidMotion,
  describeRigidMotionText,
  loopMapping,
  trailMapping,
} from '../src/spatial/SpatialTraversal';
import { identity4, type Vec3 } from '../src/geometry/linalg';

const doorWindow = (): SpatialWindow => ({
  origin: [6, 1.6, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  fwd: [0, 0, -1],
  halfWidth: 1.2,
  halfHeight: 1.6,
});

describe('spatial mapping (rigid gluing)', () => {
  it('every portal matrix of both topological worlds is a rigid motion', () => {
    for (const topo of [buildParadoxTopology(), buildTwistedCorridorTopology()]) {
      for (const p of topo.portals) {
        expect(isRigidMotion(p.matrix)).toBe(true);
        expect(isRigidMotion(p.inverse)).toBe(true);
      }
    }
  });

  it('maps points affinely and directions through the rotation part only', () => {
    const m = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 24, 0, 0, 1] as unknown as Parameters<typeof mapPoint>[0];
    // column-major: x' = z + 24, y' = y, z' = -x
    expect(mapPoint(m, [1, 2, 3])).toEqual([27, 2, -1]);
    expect(mapDirection(m, [1, 2, 3])).toEqual([3, 2, -1]);
  });

  it('places doorways of a room copy into the room chart (window placement)', () => {
    const topo = buildParadoxTopology();
    const p = topo.portals.find((x) => x.id === 'pAB1')!;
    const w = makeWindow(p.doorwayFrom, identity4());
    expect(w.origin).toEqual(p.doorwayFrom.origin);
    expect(w.halfWidth).toBeCloseTo(p.doorwayFrom.width / 2, 9);
    expect(w.halfHeight).toBeCloseTo(p.doorwayFrom.height / 2, 9);
    expect(mapDirection(identity4(), p.doorwayFrom.fwd)).toEqual(p.doorwayFrom.fwd);
    const corners = windowCorners(w);
    expect(corners).toHaveLength(4);
    // corners are the doorway rectangle: centre ± half sizes along right / up
    const c = w.origin;
    expect(corners[0][0]).toBeCloseTo(c[0] - w.halfWidth, 9);
    expect(corners[2][0]).toBeCloseTo(c[0] + w.halfWidth, 9);
    expect(corners[0][1]).toBeCloseTo(c[1] - w.halfHeight, 9);
    expect(corners[2][1]).toBeCloseTo(c[1] + w.halfHeight, 9);
  });
});

describe('spatial visibility: aperture pyramid', () => {
  it('keeps what is visible through the opening and rejects what the wall hides', () => {
    const w = doorWindow();
    const planes = createAperturePlanes();
    updateAperturePlanes([6, 1.6, 9], w, planes);
    // straight behind the opening → inside
    expect(insidePyramid([6, 1.6, -5], planes)).toBe(true);
    expect(pyramidDistances([6, 1.6, -5], planes).every((d) => d > 0)).toBe(true);
    // far behind the wall, off to the side → outside
    expect(insidePyramid([-6, 1.6, -5], planes)).toBe(false);
    expect(insidePyramid([6, 12, -5], planes)).toBe(false);
  });

  it('agrees with the analytic ray crossing of the doorway rectangle from an off-axis eye', () => {
    const w = doorWindow();
    const planes = createAperturePlanes();
    const eye: Vec3 = [3, 1.6, 9];
    updateAperturePlanes(eye, w, planes);
    // ray to a point 2 m right of the door centre, 3 m beyond it: crosses the door plane at x = 3 + (8-3)*9/12 = 6.75 < 7.2
    expect(insidePyramid([8, 1.6, -3], planes)).toBe(true);
    // ray to a point 5 m right of the door centre, 3 m beyond: crossing x = 3 + (11-3)*0.75 = 9 > 7.2
    expect(insidePyramid([11, 1.6, -3], planes)).toBe(false);
    // along the ray through the aperture centre, deep behind the wall (s = 49/9): x = 3 + 3*s
    expect(insidePyramid([3 + 3 * (49 / 9), 1.6, -40], planes)).toBe(true);
    // straight behind the door centre at the same depth is hidden by the left edge from this off-axis eye
    // (the ray crosses the door plane at x = 3 + 3*9/49 = 3.55 < 4.8)
    expect(insidePyramid([6, 1.6, -40], planes)).toBe(false);
  });

  it('stays finite when the eye lies in the window plane, and reuses the same plane objects', () => {
    const w = doorWindow();
    const planes = createAperturePlanes();
    updateAperturePlanes([6, 1.6, 0], w, planes);
    for (const p of planes) {
      expect(Math.hypot(p.normal.x, p.normal.y, p.normal.z)).toBeCloseTo(1, 6);
      expect(Number.isFinite(p.constant)).toBe(true);
    }
    expect(insidePyramid([6, 1.6, -10], planes)).toBe(true);
    const first = planes[0];
    const before = { x: first.normal.x, y: first.normal.y, z: first.normal.z, c: first.constant };
    updateAperturePlanes([5, 1.6, 6], w, planes);
    expect(planes[0]).toBe(first);
    expect([first.normal.x, first.normal.y, first.normal.z, first.constant]).not.toEqual([
      before.x,
      before.y,
      before.z,
      before.c,
    ]);
  });
});

describe('spatial boundary: doorway frame ownership', () => {
  it('puts the frame inner faces inside the opening so they never coincide with the wall cut faces', () => {
    const hw = 1.2;
    const hh = 1.6;
    const y0 = 1.6;
    const u0 = 6;
    const rects = doorFrameRects(u0, y0, hw, hh, 0.34);
    expect(rects).toHaveLength(3);
    const [left, right, lintel] = rects;
    expect(left.u2 - (u0 - hw)).toBeCloseTo(FRAME.inset, 9);
    expect(u0 + hw - right.u1).toBeCloseTo(FRAME.inset, 9);
    expect(y0 + hh - lintel.y1).toBeCloseTo(FRAME.inset, 9);
    // jambs stop at the lintel: no overlapping frame pieces
    expect(left.y2).toBeCloseTo(lintel.y1, 9);
    expect(right.y2).toBeCloseTo(lintel.y1, 9);
    for (const r of rects) {
      expect(r.u2).toBeGreaterThan(r.u1);
      expect(r.y2).toBeGreaterThan(r.y1);
      expect(r.dn1 - r.dn0).toBeCloseTo(0.34 + FRAME.protrude, 9);
    }
  });

  it('anchors the glow strips on the frame inner faces, in front of the frame front plane', () => {
    const [gl, gr] = doorGlowRects(6, 1.6, 1.2, 1.6);
    const [left, right] = doorFrameRects(6, 1.6, 1.2, 1.6, 0.34);
    expect(gl.u1).toBeCloseTo(left.u2, 9);
    expect(gr.u2).toBeCloseTo(right.u1, 9);
    expect(gl.u2 - gl.u1).toBeCloseTo(FRAME.strip, 9);
    expect(gl.dn1).toBeGreaterThan(FRAME.protrude);
    expect(gl.dn0).toBeLessThan(left.dn1);
  });
});

describe('spatial traversal: path record and loop holonomy', () => {
  const paradox = buildParadoxTopology();
  const byId = (topo: typeof paradox, id: string) => topo.portals.find((p) => p.id === id)!;

  it('a two-door loop A→B→A composes to the rigid motion of the placed copy: 180° about y, shift 24 m', () => {
    const m = loopMapping(['A', 'B', 'A'], [byId(paradox, 'pAB1'), byId(paradox, 'pAB2')]);
    const node = paradox.visibleCopies('A', 2).find((n) => n.via.join('>') === 'pAB1>pAB2')!;
    for (let i = 0; i < 16; i++) expect(m[i]).toBeCloseTo(node.transform[i], 6);
    const d = describeRigidMotion(m);
    expect(d.identity).toBe(false);
    expect(d.angleDeg).toBeCloseTo(180, 3);
    expect(d.axis).toEqual([0, 1, 0]);
    expect(d.shift[0]).toBeCloseTo(24, 3);
    expect(d.shift[1]).toBeCloseTo(0, 3);
    expect(d.shift[2]).toBeCloseTo(0, 3);
    expect(describeRigidMotionText(d)).toContain('旋转 180.0°');
    expect(describeRigidMotionText(d)).toContain('非平凡和乐');
  });

  it('a three-room loop A→B→C→A is non-trivial; an empty walk is the identity', () => {
    const m3 = loopMapping(['A', 'B', 'C', 'A'], [byId(paradox, 'pAB1'), byId(paradox, 'pBC'), byId(paradox, 'pAC')]);
    const d3 = describeRigidMotion(m3);
    expect(d3.identity).toBe(false);
    expect(d3.angleDeg).toBeCloseTo(180, 3);
    expect(d3.axis).toEqual([0, 1, 0]);
    const id = trailMapping([]);
    expect(identity4().map((v) => Number(v))).toBeDefined();
    const d0 = describeRigidMotion(id);
    expect(d0.identity).toBe(true);
    expect(describeRigidMotionText(d0)).toContain('恒等映射');
    // one-step composition agrees with the portal table
    const step = crossingStep(byId(paradox, 'pAB1'), 'A');
    expect(step).toBe(byId(paradox, 'pAB1').inverse);
    expect(crossingStep(byId(paradox, 'pAB1'), 'B')).toBe(byId(paradox, 'pAB1').matrix);
  });

  it('the four-room tour A→B→C→D→A closes with a 180° turn about the vertical and a 24 m shift', () => {
    const tour = loopMapping(
      ['A', 'B', 'C', 'D', 'A'],
      [byId(paradox, 'pAB1'), byId(paradox, 'pBC'), byId(paradox, 'pCD'), byId(paradox, 'pDA')],
    );
    const d = describeRigidMotion(tour);
    expect(d.angleDeg).toBeCloseTo(180, 3);
    expect(d.axis).toEqual([0, 1, 0]);
    expect(d.shift[0]).toBeCloseTo(0, 3);
    expect(d.shift[1]).toBeCloseTo(0, 3);
    expect(d.shift[2]).toBeCloseTo(24, 3);
    expect(describeRigidMotionText(d)).toContain('旋转 180.0°');
  });

  it('the twisted corridor: one lap is a 90° rotation about the travel axis, four laps are a pure shift', () => {
    const corridor = buildTwistedCorridorTopology();
    const p = corridor.portals[0];
    const d1 = describeRigidMotion(loopMapping(['C'], [p]));
    expect(d1.angleDeg).toBeCloseTo(90, 3);
    expect(Math.abs(d1.axis?.[2] ?? 0)).toBeCloseTo(1, 6);
    expect(d1.axis?.[0] ?? 1).toBeCloseTo(0, 6);
    const d4 = describeRigidMotion(loopMapping(['C', 'C', 'C', 'C'], [p, p, p, p]));
    expect(d4.angleDeg).toBe(0);
    expect(d4.axis).toBeNull();
    expect(d4.identity).toBe(false);
    expect(Math.abs(d4.shift[2])).toBeCloseTo(112, 3); // four corridor lengths (28 m each), no rotation left
    expect(describeRigidMotionText(d4)).toContain('纯平移');
  });
});

describe('doorway crossings (tryCross) in both directions', () => {
  it('a normal portal reports reverse crossings and the inverse rotation', () => {
    const topo = buildParadoxTopology();
    const fwd = topo.tryCross('A', [6, 1.6, 1.2], [6, 1.6, -0.05]);
    expect(fwd?.portal.id).toBe('pAB1');
    expect(fwd?.reverse).toBe(false);
    // returning through the same doorway from B (its `to` side, the west wall) is a reverse crossing with T⁻¹
    const back = topo.tryCross('B', [1.2, 1.6, 6], [-0.05, 1.6, 6]);
    expect(back?.portal.id).toBe('pAB1');
    expect(back?.reverse).toBe(true);
    expect(back?.position[0]).toBeCloseTo(6, 1);
  });

  it('the twisted corridor can be crossed forwards and backwards; the carried rotation flips sign', () => {
    const topo = buildTwistedCorridorTopology();
    const p = topo.portals[0];
    const fwd = topo.tryCross('C', [2.5, 1.6, 27.6], [2.5, 1.6, 28.05]);
    expect(fwd?.portal.id).toBe('twist');
    expect(fwd?.reverse).toBe(false);
    const back = topo.tryCross('C', [2.5, 1.6, 0.6], [2.5, 1.6, -0.05]);
    expect(back?.portal.id).toBe('twist');
    expect(back?.reverse).toBe(true);
    // R(reverse) = R(forward)ᵀ on the carried vector
    const a: Vec3 = [0.3, 0.5, -0.81];
    const rotFwd = fwd!.rotation;
    const rotBack = back!.rotation;
    const rot = (m: number[], v: Vec3): Vec3 => [
      m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
      m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
      m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
    ];
    const round = rot(rotBack as unknown as number[], rot(rotFwd as unknown as number[], a));
    for (let i = 0; i < 3; i++) expect(round[i]).toBeCloseTo(a[i], 9);
    // one forward + one backward crossing = identity rotation on the arrow
    void p;
  });
});

// keep THREE import used for type completeness of the plane helpers in future extensions
void THREE;


describe('copy depth management (flicker fix)', () => {
  it('depth-1 copies get polygonOffset; clipped copies get clipping planes and a stronger offset', async () => {
    const { SpatialWindowRenderer } = await import('../src/spatial/SpatialWindowRenderer');
    const r = new SpatialWindowRenderer();
    const src = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), src);
    r.addBiasedCopy(a, 1);
    const biased = a.material as THREE.MeshBasicMaterial;
    expect(biased).not.toBe(src);
    expect(biased.polygonOffset).toBe(true);
    expect(biased.polygonOffsetFactor).toBe(4);
    expect(biased.polygonOffsetUnits).toBe(8);
    expect(biased.clippingPlanes ?? null).toBeNull();
    expect(r.biasCount).toBe(1);
    expect(r.count).toBe(0);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), src);
    r.addClippedCopy(
      b,
      makeWindow({ origin: [0, 1.6, 0], right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], width: 2.4, height: 3.2 }, identity4()),
      7,
    );
    const clipped = b.material as THREE.MeshBasicMaterial;
    expect(Array.isArray(clipped.clippingPlanes)).toBe(true);
    expect((clipped.clippingPlanes as THREE.Plane[]).length).toBe(4);
    expect(clipped.polygonOffsetFactor).toBe(3);
    expect(r.count).toBe(1);
    r.clear();
    expect(r.count).toBe(0);
    expect(r.biasCount).toBe(0);
  });
});
describe('oriented holonomy angle', () => {
  it('distinguishes 90° from 270° in the twist plane', async () => {
    const { orientedAngleDeg } = await import('../src/spatial/SpatialTraversal');
    const e1: Vec3 = [1, 0, 0];
    const e2: Vec3 = [0, 1, 0];
    expect(orientedAngleDeg([1, 0, 0], e1, e2)).toBeCloseTo(0, 6);
    expect(orientedAngleDeg([0, 1, 0], e1, e2)).toBeCloseTo(90, 6);
    expect(orientedAngleDeg([-1, 0, 0], e1, e2)).toBeCloseTo(180, 6);
    expect(orientedAngleDeg([0, -1, 0], e1, e2)).toBeCloseTo(270, 6);
    expect(orientedAngleDeg([1, -1, 0], e1, e2)).toBeCloseTo(315, 6);
  });
});
