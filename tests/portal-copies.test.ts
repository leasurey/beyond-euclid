import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildParadoxTopology, buildTwistedCorridorTopology, type CopyNode } from '../src/topology/TopologySpace';

const copyKey = (n: CopyNode): string =>
  `${n.roomId}|${n.transform.map((v) => Math.round(v * 1e4)).join(',')}`;

function boxes(nodes: CopyNode[], topo: ReturnType<typeof buildParadoxTopology>) {
  return nodes.map((n) => {
    const m = new THREE.Matrix4().fromArray(n.transform);
    const [W, H, D] = topo.room(n.roomId).size;
    const pts: THREE.Vector3[] = [];
    for (const x of [0, W]) for (const y of [0, H]) for (const z of [0, D]) pts.push(new THREE.Vector3(x, y, z).applyMatrix4(m));
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) {
      min[0] = Math.min(min[0], p.x); max[0] = Math.max(max[0], p.x);
      min[1] = Math.min(min[1], p.y); max[1] = Math.max(max[1], p.y);
      min[2] = Math.min(min[2], p.z); max[2] = Math.max(max[2], p.z);
    }
    return { min, max };
  });
}

/**
 * Each adjacent pair of copies must be glued along the doorway of the portal that joins
 * them: the departing doorway (in the parent copy) and the arriving doorway (in the child
 * copy) must be the same rectangle of flat space. This is the invariant the static-copy
 * renderer relies on; it is checked here from the portal definitions alone.
 */
function assertDoorwaysGlue(topo: ReturnType<typeof buildParadoxTopology>, start: string, depth: number): void {
  const nodes = topo.visibleCopies(start, depth);
  const byVia = new Map<string, CopyNode>();
  for (const n of nodes) byVia.set(n.via.join('>'), n);
  for (const node of nodes) {
    if (node.depth === 0) continue;
    const parent = byVia.get(node.via.slice(0, -1).join('>'));
    expect(parent, `parent copy of ${node.via.join('>')}`).toBeDefined();
    if (!parent) continue;
    const portalId = node.via[node.via.length - 1];
    const portal = topo.portals.find((p) => p.id === portalId);
    expect(portal).toBeDefined();
    if (!portal) continue;
    const forward = portal.from === parent.roomId;
    const depart = forward ? portal.doorwayFrom : portal.doorwayTo;
    const arrive = forward ? portal.doorwayTo : portal.doorwayFrom;
    expect(node.roomId).toBe(forward ? portal.to : portal.from);
    const mp = new THREE.Matrix4().fromArray(parent.transform);
    const mc = new THREE.Matrix4().fromArray(node.transform);
    const a = new THREE.Vector3(...depart.origin).applyMatrix4(mp);
    const b = new THREE.Vector3(...arrive.origin).applyMatrix4(mc);
    expect(a.distanceTo(b)).toBeLessThan(1e-6);
  }
}

describe('static visible copies of the portal worlds', () => {
  it('keeps each (room, transform) once: A→B→A through two doors no longer draws a room twice', () => {
    const topo = buildParadoxTopology();
    const nodes = topo.visibleCopies('A', 2);
    expect(nodes).toHaveLength(11);
    expect(nodes[0].depth).toBe(0);
    expect(new Set(nodes.map(copyKey)).size).toBe(nodes.length);
    // the removed duplicate was the pair of second-level copies of room A (via pAB1>pAB2 and pAB2>pAB1)
    const duplicatesBeforeFix = nodes.filter((n) => n.roomId === 'A' && n.depth === 2);
    expect(duplicatesBeforeFix).toHaveLength(1);
    expect(nodes.some((n) => n.via.join('>') === 'pAB2>pAB1')).toBe(false);
  });

  it('glues every copy to its parent along the joining doorway (paradox and twisted corridor)', () => {
    const paradox = buildParadoxTopology();
    for (const room of ['A', 'B', 'C', 'D']) assertDoorwaysGlue(paradox, room, 2);
    const corridor = buildTwistedCorridorTopology();
    const corridorNodes = corridor.visibleCopies('C', 3);
    expect(corridorNodes).toHaveLength(4); // current corridor + three nested twists (90° each)
    expect(new Set(corridorNodes.map(copyKey)).size).toBe(4);
    assertDoorwaysGlue(corridor, 'C', 3);
  });

  it('documents the remaining static-copy limitation: exactly one pair of second-level shells shares a cell', () => {
    // C (pAB1>pBC) and D (pAC>pCD) are placed in the same 12 x 6 x 12 box by two different
    // chains. A static copy cannot clip either one to its doorway, so PortalWorld applies a
    // per-copy depth bias (biasedMaterial) to make the first copy win deterministically
    // instead of z-fighting; true per-door aperture rendering is the recursive-window task.
    const topo = buildParadoxTopology();
    const nodes = topo.visibleCopies('A', 2);
    const b = boxes(nodes, topo);
    const overlapping: [number, number][] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const ov = [0, 1, 2].map((k) => Math.min(b[i].max[k], b[j].max[k]) - Math.max(b[i].min[k], b[j].min[k]));
        if (ov.every((v) => v > 0.01)) overlapping.push([i, j]);
      }
    }
    expect(overlapping).toEqual([[3, 10]]);
    expect(nodes[3].via.join('>')).toBe('pAB1>pBC');
    expect(nodes[10].via.join('>')).toBe('pAC>pCD');
    expect(nodes[3].depth).toBe(2);
    expect(nodes[10].depth).toBe(2);
  });
});
