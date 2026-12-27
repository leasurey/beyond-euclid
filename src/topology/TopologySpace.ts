import {
  add3,
  dot3,
  identity4,
  mat3FromColumns,
  mulMat3,
  mulMat3Vec,
  mulMat4,
  mulMat4Vec,
  scale3,
  sub3,
  transpose3,
  type Mat3,
  type Mat4,
  type Vec3,
} from '../geometry/linalg';

/**
 * Topology layer: a finite graph of Euclidean rooms glued along doorways.
 *
 * This module is deliberately independent of curvature: every room is flat
 * Euclidean 3-space, and every doorway gluing is a rigid motion (rotation +
 * translation, optionally with a twist about the travel axis). Whatever
 * non-Euclidean behaviour appears in these areas comes from the global gluing
 * (topology + holonomy), never from curved geometry, and the UI says so.
 */

export type WallId = 'N' | 'S' | 'W' | 'E';

export interface RoomDef {
  id: string;
  /** Display name. */
  name: string;
  /** [width x, height y, depth z]; room interior is [0,x] x [0,y] x [0,z]. */
  size: Vec3;
  /** Accent colour (hex) used for walls / UI. */
  accent: string;
  /** Secondary colour for floor markings. */
  floor?: string;
  label?: string;
}

export interface DoorwaySpec {
  wall: WallId;
  /** Horizontal offset of the doorway centre from the wall centre (along the wall's horizontal axis). */
  u?: number;
  /** Height of the doorway centre above the floor. */
  v?: number;
  width?: number;
  height?: number;
}

export interface PortalDef {
  id: string;
  from: string;
  to: string;
  fromDoor: DoorwaySpec;
  toDoor: DoorwaySpec;
  /** Extra rotation about the travel axis applied at this gluing (radians). */
  twist?: number;
  /** If true the observer's view frame is re-anchored to the room chart (no roll), as for twisted corridors. */
  preserveView?: boolean;
  label?: string;
}

export interface Frame {
  origin: Vec3;
  right: Vec3;
  up: Vec3;
  /** Direction of travel when EXITING through this doorway. */
  fwd: Vec3;
}

export interface Doorway extends Frame {
  width: number;
  height: number;
}

export interface Portal extends PortalDef {
  doorwayFrom: Doorway;
  doorwayTo: Doorway;
  /** Affine rigid motion mapping `from` room coordinates to `to` room coordinates (column-major 4x4). */
  matrix: Mat4;
  inverse: Mat4;
  twist: number;
  preserveView: boolean;
}

export interface CrossResult {
  portal: Portal;
  position: Vec3;
  /** Rotation part of the transition (maps `from` room vectors to `to` room vectors). */
  rotation: Mat3;
  preserveView: boolean;
  /** True when the crossing went through the portal's `to` doorway (against the gluing direction). */
  reverse: boolean;
}

export interface Cycle {
  rooms: string[];
  portals: { id: string; reversed: boolean }[];
}

export interface CopyNode {
  roomId: string;
  /** Maps the neighbour room's geometry into the starting room's coordinates. */
  transform: Mat4;
  depth: number;
  via: string[];
}

/* ------------------------------------------------------------------ frames */

const WALL_RIGHT: Record<WallId, Vec3> = {
  N: [1, 0, 0],
  S: [-1, 0, 0],
  W: [0, 0, -1],
  E: [0, 0, 1],
};
const WALL_FWD: Record<WallId, Vec3> = {
  N: [0, 0, -1],
  S: [0, 0, 1],
  W: [-1, 0, 0],
  E: [1, 0, 0],
};

/** Exit-travel frame of a wall (origin at the doorway centre on the wall plane). */
export function doorwayOf(room: RoomDef, spec: DoorwaySpec): Doorway {
  const [W, , D] = room.size;
  const u = spec.u ?? 0;
  const width = spec.width ?? 3;
  const height = spec.height ?? 2.4;
  const v = spec.v ?? height / 2;
  let center: Vec3;
  switch (spec.wall) {
    case 'N':
      center = [W / 2 + u, v, 0];
      break;
    case 'S':
      center = [W / 2 + u, v, D];
      break;
    case 'W':
      center = [0, v, D / 2 - u];
      break;
    default:
      center = [W, v, D / 2 - u];
      break;
  }
  return {
    origin: center,
    right: WALL_RIGHT[spec.wall],
    up: [0, 1, 0],
    fwd: WALL_FWD[spec.wall],
    width,
    height,
  };
}

/* ------------------------------------------------------------------ affine helpers */

export const applyAffine = (m: Mat4, p: Vec3): Vec3 => {
  const r = mulMat4Vec(m, [p[0], p[1], p[2], 1]);
  return [r[0], r[1], r[2]];
};

export const rotationOfAffine = (m: Mat4): Mat3 => {
  const c0: Vec3 = [m[0], m[1], m[2]];
  const c1: Vec3 = [m[4], m[5], m[6]];
  const c2: Vec3 = [m[8], m[9], m[10]];
  return mat3FromColumns(c0, c1, c2);
};

export const affineFromRotationTranslation = (r: Mat3, t: Vec3): Mat4 => [
  r[0], r[1], r[2], 0,
  r[3], r[4], r[5], 0,
  r[6], r[7], r[8], 0,
  t[0], t[1], t[2], 1,
];

export const invertAffine = (m: Mat4): Mat4 => {
  const r = rotationOfAffine(m);
  const rt = transpose3(r);
  const t: Vec3 = [m[12], m[13], m[14]];
  const nt = mulMat3Vec(rt, t);
  return affineFromRotationTranslation(rt, [-nt[0], -nt[1], -nt[2]]);
};

const rotationY = (angle: number): Mat3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // column-major: columns are images of ex, ey, ez
  return [c, 0, -s, 0, 1, 0, s, 0, c];
};
const rotationZ = (angle: number): Mat3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
};
const frameRotation = (f: Frame): Mat3 => mat3FromColumns(f.right, f.up, f.fwd);

/**
 * Gluing isometry from doorway A to doorway B:
 *   T = F_B · Ry(pi) · Rz(twist) · F_A^T
 * The Ry(pi) factor converts the exit-travel frame into the entry-travel frame
 * (walking out of A moving along fwd_A means entering B moving along -fwd_B,
 * so the travel direction is preserved: T(fwd_A) = -fwd_B).
 */
export function gluingMatrix(from: Doorway, to: Doorway, twist = 0): Mat4 {
  const rFrom = frameRotation(from);
  const rTo = frameRotation(to);
  const r = mulMat3(mulMat3(mulMat3(rTo, rotationY(Math.PI)), rotationZ(twist)), transpose3(rFrom));
  const rotatedOrigin = mulMat3Vec(r, from.origin);
  const t = sub3(to.origin, rotatedOrigin);
  return affineFromRotationTranslation(r, t);
}

/* ------------------------------------------------------------------ space */

export class TopologySpace {
  readonly type = 'topological';
  readonly rooms: RoomDef[];
  readonly portals: Portal[];
  private readonly roomMap: Map<string, RoomDef>;
  private readonly portalMap: Map<string, Portal>;

  constructor(rooms: RoomDef[], defs: PortalDef[]) {
    this.rooms = rooms;
    this.roomMap = new Map(rooms.map((r) => [r.id, r]));
    this.portals = defs.map((def) => {
      if (!this.roomMap.has(def.from) || !this.roomMap.has(def.to)) {
        throw new Error(`Portal ${def.id} references an unknown room`);
      }
      const doorwayFrom = doorwayOf(this.roomMap.get(def.from)!, def.fromDoor);
      const doorwayTo = doorwayOf(this.roomMap.get(def.to)!, def.toDoor);
      const twist = def.twist ?? 0;
      const matrix = gluingMatrix(doorwayFrom, doorwayTo, twist);
      return {
        ...def,
        twist,
        preserveView: def.preserveView ?? false,
        doorwayFrom,
        doorwayTo,
        matrix,
        inverse: invertAffine(matrix),
      };
    });
    this.portalMap = new Map(this.portals.map((p) => [p.id, p]));
  }

  room(id: string): RoomDef {
    const r = this.roomMap.get(id);
    if (!r) throw new Error(`Unknown room ${id}`);
    return r;
  }

  portal(id: string): Portal {
    const p = this.portalMap.get(id);
    if (!p) throw new Error(`Unknown portal ${id}`);
    return p;
  }

  /** All portals touching a room (in either direction). */
  portalsOf(roomId: string): Portal[] {
    return this.portals.filter((p) => p.from === roomId || p.to === roomId);
  }

  /** Other side of a portal from a given room. */
  otherSide(portal: Portal, roomId: string): { roomId: string; matrix: Mat4 } {
    if (portal.from === roomId) return { roomId: portal.to, matrix: portal.matrix };
    if (portal.to === roomId) return { roomId: portal.from, matrix: portal.inverse };
    throw new Error(`Portal ${portal.id} does not touch room ${roomId}`);
  }

  neighbors(roomId: string): { portal: Portal; room: string }[] {
    return this.portalsOf(roomId).map((p) => ({
      portal: p,
      room: p.from === roomId ? p.to : p.from,
    }));
  }

  adjacency(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const r of this.rooms) out[r.id] = [...new Set(this.neighbors(r.id).map((n) => n.room))].sort();
    return out;
  }

  /** Explicit table of transition matrices (used by the UI / docs / tests). */
  transitions(): { portalId: string; from: string; to: string; matrix: Mat4 }[] {
    return this.portals.map((p) => ({ portalId: p.id, from: p.from, to: p.to, matrix: p.matrix }));
  }

  /** Number of independent cycles (first Betti number of the multigraph). */
  cycleRank(): number {
    const edges = this.portals.length;
    const verts = new Set<string>();
    const adj = new Map<string, string[]>();
    for (const p of this.portals) {
      verts.add(p.from);
      verts.add(p.to);
      if (!adj.has(p.from)) adj.set(p.from, []);
      if (!adj.has(p.to)) adj.set(p.to, []);
      adj.get(p.from)!.push(p.to);
      adj.get(p.to)!.push(p.from);
    }
    const seen = new Set<string>();
    let components = 0;
    for (const v of verts) {
      if (seen.has(v)) continue;
      components++;
      const stack = [v];
      seen.add(v);
      while (stack.length) {
        const x = stack.pop()!;
        for (const y of adj.get(x) ?? []) {
          if (!seen.has(y)) {
            seen.add(y);
            stack.push(y);
          }
        }
      }
    }
    return edges - verts.size + components;
  }

  /** Enumerate simple cycles of the undirected multigraph (each portal may be used in either direction). */
  findCycles(maxCycles = 32): Cycle[] {
    const cycles: Cycle[] = [];
    const seenKeys = new Set<string>();
    const rooms = this.roomMap;
    for (const start of rooms.keys()) {
      const pathRooms = [start];
      const pathEdges: { id: string; reversed: boolean }[] = [];
      const usedEdge = new Set<string>();
      const dfs = (cur: string): void => {
        if (cycles.length >= maxCycles) return;
        for (const portal of this.portalsOf(cur)) {
          if (usedEdge.has(portal.id)) continue;
          const other = portal.from === cur ? portal.to : portal.from;
          const reversed = portal.from !== cur;
          if (other === start && (pathEdges.length > 0 || portal.from === portal.to)) {
            // close the cycle (or record a self-loop when pathEdges is empty)
            const roomsSeq = pathRooms.slice();
            const edgesSeq = [...pathEdges, { id: portal.id, reversed }];
            const canon = canonicalCycle(roomsSeq, edgesSeq);
            if (!seenKeys.has(canon.key)) {
              seenKeys.add(canon.key);
              cycles.push(canon.cycle);
            }
            continue;
          }
          if (pathRooms.includes(other)) continue;
          pathRooms.push(other);
          pathEdges.push({ id: portal.id, reversed });
          usedEdge.add(portal.id);
          dfs(other);
          usedEdge.delete(portal.id);
          pathEdges.pop();
          pathRooms.pop();
          if (cycles.length >= maxCycles) return;
        }
      };
      dfs(start);
    }
    return cycles;
  }

  /** Breadth-first path of portals between two rooms (returns portal ids, or null). */
  findPath(from: string, to: string): string[] | null {
    if (from === to) return [];
    const prev = new Map<string, { room: string; portal: string }>();
    const queue = [from];
    const seen = new Set([from]);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const n of this.neighbors(cur)) {
        if (seen.has(n.room)) continue;
        seen.add(n.room);
        prev.set(n.room, { room: cur, portal: n.portal.id });
        if (n.room === to) {
          const path: string[] = [];
          let r = to;
          while (r !== from) {
            const step = prev.get(r)!;
            path.unshift(step.portal);
            r = step.room;
          }
          return path;
        }
        queue.push(n.room);
      }
    }
    return null;
  }

  connectedComponents(): string[][] {
    const seen = new Set<string>();
    const out: string[][] = [];
    for (const r of this.rooms) {
      if (seen.has(r.id)) continue;
      const comp: string[] = [];
      const stack = [r.id];
      seen.add(r.id);
      while (stack.length) {
        const x = stack.pop()!;
        comp.push(x);
        for (const n of this.neighbors(x)) {
          if (!seen.has(n.room)) {
            seen.add(n.room);
            stack.push(n.room);
          }
        }
      }
      out.push(comp.sort());
    }
    return out;
  }

  /**
   * Composite rigid motion of a closed loop, starting and ending in the first
   * room. Identity means the loop is contractible in the room chart; any other
   * isometry is the holonomy of the gluing.
   */
  holonomy(edges: { id: string; reversed: boolean }[]): Mat4 {
    let m = identity4();
    for (const e of edges) {
      const p = this.portal(e.id);
      // reversed = false: traverse from -> to (p.matrix); reversed = true: to -> from (p.inverse)
      const step = e.reversed ? p.inverse : p.matrix;
      m = mulMat4(step, m);
    }
    return m;
  }

  /** Holonomy for a cycle discovered by findCycles (portals are relative to the cycle's first room). */
  cycleHolonomy(cycle: Cycle): Mat4 {
    let m = identity4();
    for (const e of cycle.portals) {
      const p = this.portal(e.id);
      const step = e.reversed ? p.inverse : p.matrix;
      m = mulMat4(step, m);
    }
    return m;
  }

  /**
   * Test whether the segment prev -> next crosses a doorway of `roomId`.
   * Movement is free (no clamping); crossing is detected when the walker passes
   * the doorway plane from the inside towards the outside while staying inside
   * the doorway rectangle.
   */
  tryCross(roomId: string, prev: Vec3, next: Vec3): CrossResult | null {
    for (const portal of this.portalsOf(roomId)) {
      // A doorway belongs to a room either as its `from` side or as its `to` side. A self-loop
      // portal (twisted corridor) owns two doorways in the same room, so both directions are
      // tested: walking out through the `to` doorway crosses the gluing backwards.
      const candidates: { door: Doorway; matrix: Mat4; reverse: boolean }[] = [];
      if (portal.from === roomId) candidates.push({ door: portal.doorwayFrom, matrix: portal.matrix, reverse: false });
      if (portal.to === roomId) candidates.push({ door: portal.doorwayTo, matrix: portal.inverse, reverse: true });
      for (const { door, matrix, reverse } of candidates) {
        const sPrev = dot3(sub3(prev, door.origin), door.fwd);
        const sNext = dot3(sub3(next, door.origin), door.fwd);
        if (!(sPrev < 0 && sNext >= 0)) continue;
        const t = sPrev / (sPrev - sNext);
        const hit: Vec3 = [
          prev[0] + (next[0] - prev[0]) * t,
          prev[1] + (next[1] - prev[1]) * t,
          prev[2] + (next[2] - prev[2]) * t,
        ];
        const rel = sub3(hit, door.origin);
        const along = dot3(rel, door.right);
        const up = dot3(rel, door.up);
        const tol = 1e-6;
        if (Math.abs(along) <= door.width / 2 + tol && up >= -door.height / 2 - tol && up <= door.height / 2 + tol) {
          const rotated = layerRotation(matrix, portal.twist);
          return {
            portal,
            position: applyAffine(matrix, next),
            rotation: rotated,
            preserveView: portal.preserveView,
            reverse,
          };
        }
      }
    }
    return null;
  }

  /** Clamp a position to the interior of a room (axis-aligned box) with a wall margin. */
  clampToRoom(roomId: string, p: Vec3, margin = 0.35): Vec3 {
    const r = this.room(roomId);
    return [
      Math.min(r.size[0] - margin, Math.max(margin, p[0])),
      Math.min(r.size[1] - margin, Math.max(margin, p[1])),
      Math.min(r.size[2] - margin, Math.max(margin, p[2])),
    ];
  }

  /**
   * Room copies visible from `startRoom` through up to `depth` doorway
   * crossings. Copies are static rigid transforms of the neighbour geometry
   * (true portal rendering without render targets): a copy of room B seen
   * through a doorway of A occupies the space right behind that doorway.
   */
  visibleCopies(startRoom: string, depth = 2): CopyNode[] {
    const out: CopyNode[] = [];
    // Two different paths can compose to the same room with the same rigid transform
    // (e.g. A→B→A through two different doors). Keeping both would draw the whole room
    // twice with identical depth and cause z-fighting, so each (room, transform) is kept once.
    const seen = new Set<string>();
    const push = (node: CopyNode): void => {
      const key = `${node.roomId}|${node.transform.map((v) => Math.round(v * 1e4)).join(',')}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(node);
    };
    push({ roomId: startRoom, transform: identity4(), depth: 0, via: [] });
    const walk = (roomId: string, transform: Mat4, d: number, via: string[], lastPortal: string): void => {
      if (d >= depth) return;
      for (const portal of this.portalsOf(roomId)) {
        // Never immediately walk back through the doorway just entered (except for self-loop corridors).
        if (portal.id === lastPortal && portal.from !== portal.to) continue;
        let nextRoom: string;
        let step: Mat4;
        if (portal.from === roomId) {
          nextRoom = portal.to;
          step = portal.inverse; // target room coords -> current room coords
        } else {
          nextRoom = portal.from;
          step = portal.matrix;
        }
        const composed = mulMat4(transform, step);
        const nextVia = [...via, portal.id];
        push({ roomId: nextRoom, transform: composed, depth: d + 1, via: nextVia });
        // Self-loop corridors keep nesting copies; other cycles stop after one lap.
        if (portal.from === portal.to || !via.includes(portal.id)) walk(nextRoom, composed, d + 1, nextVia, portal.id);
      }
    };
    walk(startRoom, identity4(), 0, [], '');
    return out;
  }

  /** 4x4 affine matrices for all doorway quads (start room side) — used to paint door frames. */
  doorwayRects(roomId: string): { portal: Portal; door: Doorway; corners: Vec3[]; other: string }[] {
    return this.portalsOf(roomId).map((portal) => {
      const isFrom = portal.from === roomId;
      const door = isFrom ? portal.doorwayFrom : portal.doorwayTo;
      const hw = door.width / 2;
      const hh = door.height / 2;
      const corners: Vec3[] = [
        add3(door.origin, add3(scale3(door.right, -hw), scale3(door.up, -hh))),
        add3(door.origin, add3(scale3(door.right, hw), scale3(door.up, -hh))),
        add3(door.origin, add3(scale3(door.right, hw), scale3(door.up, hh))),
        add3(door.origin, add3(scale3(door.right, -hw), scale3(door.up, hh))),
      ];
      return { portal, door, corners, other: isFrom ? portal.to : portal.from };
    });
  }
}

/** Rotation part of a transition, converted from room coordinates to camera-space convention. */
function layerRotation(matrix: Mat4, _twist: number): Mat3 {
  return rotationOfAffine(matrix);
}

function canonicalCycle(roomsSeq: string[], edges: { id: string; reversed: boolean }[]): { key: string; cycle: Cycle } {
  const n = roomsSeq.length;
  let best = 0;
  for (let i = 1; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const a = roomsSeq[(i + k) % n];
      const b = roomsSeq[(best + k) % n];
      if (a < b) {
        best = i;
        break;
      }
      if (a > b) break;
    }
  }
  const rotRooms: string[] = [];
  const rotEdges: { id: string; reversed: boolean }[] = [];
  for (let k = 0; k < n; k++) {
    rotRooms.push(roomsSeq[(best + k) % n]);
    rotEdges.push(edges[(best + k) % n]);
  }
  const key = rotEdges.map((e) => `${e.id}${e.reversed ? '<' : '>'}`).join('|');
  return { key, cycle: { rooms: rotRooms, portals: rotEdges } };
}

/* ------------------------------------------------------------------ example topologies */

/** AREA 03 · The Paradox: four 12 x 6 x 12 rooms with six doorways (two entrances lead into the same room). */
export function buildParadoxTopology(): TopologySpace {
  const S: Vec3 = [12, 6, 12];
  const rooms: RoomDef[] = [
    { id: 'A', name: '序厅', label: 'HALL', size: S, accent: '#d9a35b', floor: '#2a2622' },
    { id: 'B', name: '回廊', label: 'CLOISTER', size: S, accent: '#c9705a', floor: '#282321' },
    { id: 'C', name: '镜像厅', label: 'MIRROR HALL', size: S, accent: '#9b8cd6', floor: '#232230' },
    { id: 'D', name: '静默室', label: 'QUIET ROOM', size: S, accent: '#6fa9a3', floor: '#202828' },
  ];
  const portals: PortalDef[] = [
    { id: 'pAB1', from: 'A', to: 'B', fromDoor: { wall: 'N' }, toDoor: { wall: 'W' }, label: '正门' },
    { id: 'pAB2', from: 'A', to: 'B', fromDoor: { wall: 'E' }, toDoor: { wall: 'S' }, label: '侧门' },
    { id: 'pBC', from: 'B', to: 'C', fromDoor: { wall: 'N' }, toDoor: { wall: 'W' }, label: '回廊北门' },
    { id: 'pCD', from: 'C', to: 'D', fromDoor: { wall: 'N' }, toDoor: { wall: 'S' }, label: '镜门' },
    { id: 'pDA', from: 'D', to: 'A', fromDoor: { wall: 'N' }, toDoor: { wall: 'S' }, label: '回声门' },
    { id: 'pAC', from: 'C', to: 'A', fromDoor: { wall: 'E' }, toDoor: { wall: 'W' }, label: '回路' },
  ];
  return new TopologySpace(rooms, portals);
}

export const UNBOUND_CORRIDOR = { width: 5, height: 4, length: 28 };
/** Eye height of the observer above the floor (metres) used by every first-person area. */
export const EYE_HEIGHT = 1.6;

/**
 * AREA 05 · The Unbound: one corridor whose far doorway is glued back to its
 * own entrance with a 90 degree twist about the travel axis. Each pass through
 * the door advances the parallel-transported frame by 90 degrees; four passes
 * (four times the corridor length) close the loop in the frame bundle.
 */
export function buildTwistedCorridorTopology(): TopologySpace {
  const { width, height, length } = UNBOUND_CORRIDOR;
  const rooms: RoomDef[] = [
    { id: 'C', name: '回环走廊', label: 'TWISTED CORRIDOR', size: [width, height, length], accent: '#7fc59a', floor: '#232a26' },
  ];
  // The doorway is a SQUARE (3 x 3) on purpose: the gluing rolls the passage by 90°
  // about the travel axis, and only a square opening is mapped onto itself by that
  // rotation (a 3 x 2.6 rectangle would emerge as 2.6 x 3 — a seam mismatch).
  const door: DoorwaySpec = { wall: 'S', u: 0, v: EYE_HEIGHT, width: 3, height: 3 };
  const portals: PortalDef[] = [
    {
      id: 'twist',
      from: 'C',
      to: 'C',
      fromDoor: door,
      toDoor: { wall: 'N', u: 0, v: EYE_HEIGHT, width: 3, height: 3 },
      twist: Math.PI / 2,
      preserveView: true,
      label: '扭转门（90°）',
    },
  ];
  return new TopologySpace(rooms, portals);
}
