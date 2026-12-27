import * as THREE from 'three';
import type { PlayerPose } from '../game/types';
import {
  EYE_HEIGHT,
  TopologySpace,
  buildParadoxTopology,
  buildTwistedCorridorTopology,
  type Doorway,
  type Portal,
  type RoomDef,
  type WallId,
} from '../topology/TopologySpace';
import { dot3, mulMat3Vec, type Vec3 } from '../geometry/linalg';
import { disposeScene } from '../core/dispose';
import { makeFloorTexture, makeGlyphTexture, makeLabelTexture } from '../core/textures';
import { MeshBuilder, scaleRgb, type RGB } from '../core/MeshBuilder';
import type { Actions, FrameOutput, InputSnapshot, LookDelta, ObservationData } from '../core/types';
import { makeWindow, type SpatialWindow } from '../spatial/SpatialWindow';
import { SpatialWindowRenderer } from '../spatial/SpatialWindowRenderer';
import { doorFrameRects, doorGlowRects } from '../spatial/SpatialBoundary';
import {
  describeRigidMotion,
  describeRigidMotionText,
  loopMapping,
  orientedAngleDeg,
  trailMapping,
  type RigidMotionDescription,
} from '../spatial/SpatialTraversal';
import { AREAS } from './areas';
import type { World, WorldHost } from './World';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const hexRgb = (hex: string): RGB => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

/** 03 research task → the doorway-loop length it requires, measured by `onParadoxCross`. */
const PARADOX_TASK_LENGTH: Record<string, number> = { 'paradox-pair': 2, 'paradox-triple': 3, 'paradox-tour': 4 };

/** wall side of a doorway from its travel direction (fwd points out of the room). */
function wallSideOfDoor(d: Doorway): WallId {
  const f = d.fwd;
  if (f[2] < -0.5) return 'N';
  if (f[2] > 0.5) return 'S';
  if (f[0] < -0.5) return 'W';
  return 'E';
}

/** Add an axis-aligned box with per-face shading into the builder. */
function addWorldBox(mb: MeshBuilder, a: Vec3, b: Vec3, color: RGB): void {
  const min: Vec3 = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
  const max: Vec3 = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const p = (x: number, y: number, z: number): Vec3 => [x, y, z];
  // +y top
  mb.quad(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), scaleRgb(color, 1.1));
  // -y bottom
  mb.quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), scaleRgb(color, 0.5));
  // +z
  mb.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), scaleRgb(color, 0.96));
  // -z
  mb.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), scaleRgb(color, 0.78));
  // +x
  mb.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), scaleRgb(color, 0.9));
  // -x
  mb.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), scaleRgb(color, 0.84));
}

interface RoomProto {
  group: THREE.Group;
  doors: Doorway[];
}

export type PortalWorldKind = 'paradox' | 'corridor';

/**
 * 03 THE PARADOX and 05 THE UNBOUND — topology connection experiments.
 *
 * Every room is an ordinary flat (Euclidean, K = 0) box. Doorways glue room
 * boundaries by rigid isometries T = F_to · Ry(π) · Rz(twist) · F_fromᵀ.
 * Rendering uses static "visibility copies": neighbouring rooms are cloned
 * behind each doorway hole transformed by T⁻¹ (depth 2, or 3 nested copies for
 * the self-loop corridor). When the visitor's path crosses a doorway
 * rectangle, the camera is mapped by T and the copies are rebuilt for the new
 * room. No curvature is involved anywhere here; loops and holonomy come from
 * the gluing (topology), which the UI states explicitly.
 */
export class PortalWorld implements World {
  readonly info;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private topo: TopologySpace;
  private kind: PortalWorldKind;
  private roomId: string;
  private pos: Vec3;
  private yaw: number;
  private pitch = 0;
  private vel = new THREE.Vector3();
  private bobPhase = 0;
  private stepDist = 0;

  private protos = new Map<string, RoomProto>();
  private copyCache = new Map<string, { root: THREE.Group; windows: SpatialWindowRenderer }>();
  private copyRoot: THREE.Group | null = null;
  private copyDepth: number;
  private windows = new SpatialWindowRenderer();
  private floorTex: THREE.Texture | null = null;

  private returnPoint: Vec3;
  private returnRadius: number;
  private promptText: string | null = null;
  private nearDoor: { portal: Portal; side: WallId } | null = null;

  private roomTrail: string[] = [];
  private portalTrail: string[] = [];
  private visitedRooms = new Set<string>();
  private discoveredCycles = new Set<string>();
  /** Most recent closed walk: room sequence, portals and the rigid motion it composes to. */
  private lastLoop: { rooms: string[]; portals: string[]; motion: RigidMotionDescription; text: string } | null = null;

  // corridor state
  private laps = 0;
  private arrowDir: Vec3 = [1, 0, 0];
  private arrowInit: Vec3 = [1, 0, 0];
  private gizmo: THREE.Group | null = null;
  private lapDiscoveries = 0;
  private corridorReturnSeen = false;

  constructor(private readonly host: WorldHost, kind: PortalWorldKind) {
    this.kind = kind;
    this.info = kind === 'paradox' ? AREAS.paradox : AREAS.unbound;
    this.topo = kind === 'paradox' ? buildParadoxTopology() : buildTwistedCorridorTopology();
    this.copyDepth = kind === 'paradox' ? 3 : 3;
    if (kind === 'paradox') {
      this.roomId = 'A';
      this.pos = [6, EYE_HEIGHT, 9.4];
      this.yaw = Math.PI; // facing -z → towards the north doorway (pAB1)
      this.returnPoint = [6, EYE_HEIGHT, 9.4];
      this.returnRadius = 2.6;
    } else {
      this.roomId = 'C';
      this.pos = [2.5, EYE_HEIGHT, 2.6];
      this.yaw = Math.PI; // facing -z → towards the south doorway (z = L)
      this.returnPoint = [2.5, EYE_HEIGHT, 2.6];
      this.returnRadius = 2.8;
    }
    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / Math.max(1, window.innerHeight), 0.05, 140);
    this.camera.rotation.order = 'YXZ';
    this.scene.background = new THREE.Color(kind === 'paradox' ? 0x050506 : 0x050807);
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const scene = this.scene;
    progress(0.08, '准备房间材质…');
    const floorTex = makeFloorTexture({
      base: this.kind === 'paradox' ? '#63676f' : '#565b66',
      line: 'rgba(12,13,17,0.6)',
      cells: 4,
    });
    this.floorTex = floorTex;

    const total = this.topo.rooms.length;
    for (let i = 0; i < total; i++) {
      const room = this.topo.rooms[i];
      progress(0.15 + (0.7 * i) / total, `建造房间 ${room.id} · ${room.name}…`);
      this.protos.set(room.id, this.buildRoom(room));
    }
    progress(0.9, '布置光照…');
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    scene.add(new THREE.HemisphereLight(0xe6ecff, 0x1a1b22, 0.8));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.5);
    key.position.set(6, 14, 8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9bb4ff, 0.55);
    fill.position.set(-8, 6, -10);
    scene.add(fill);

    if (this.kind === 'corridor') {
      this.gizmo = this.buildArrowGizmo();
      scene.add(this.gizmo);
    }
    this.applyRoom(this.roomId, true);
    this.visitedRooms = new Set([this.roomId]);
    this.roomTrail = [this.roomId];
    this.portalTrail = [];
    progress(1, '完成');
  }

  /* ---------------------------------------------------------------- room construction */

  private buildRoom(room: RoomDef): RoomProto {
    const [W, H, D] = room.size;
    const accent = hexRgb(room.accent);
    const isCorridor = this.kind === 'corridor';
    const doors = this.topo.portals.flatMap((p) => {
      if (p.from === room.id) return [p.doorwayFrom];
      if (p.to === room.id) return [p.doorwayTo];
      return [];
    });

    const group = new THREE.Group();

    // floor (textured, tinted)
    const floorGeo = new THREE.PlaneGeometry(W, D);
    const uv = floorGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * W) / 3.2, (uv.getY(i) * D) / 3.2);
    const floorColor = isCorridor ? 0x8f97a6 : new THREE.Color().setRGB(0.42 + accent[0] * 0.22, 0.43 + accent[1] * 0.22, 0.46 + accent[2] * 0.22).getHex();
    const floor = new THREE.Mesh(
      floorGeo,
      new THREE.MeshStandardMaterial({ map: this.floorTex!, color: floorColor, roughness: 0.72, metalness: 0.16 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(W / 2, 0.001, D / 2);
    group.add(floor);

    const opaque = new MeshBuilder();
    const emissive = new MeshBuilder();

    const wallBase: RGB = isCorridor ? [0.23, 0.25, 0.3] : [0.3, 0.31, 0.35];
    const wallTint: RGB = [wallBase[0] + accent[0] * 0.1, wallBase[1] + accent[1] * 0.1, wallBase[2] + accent[2] * 0.1];
    const wallT = 0.34;

    for (const side of ['N', 'S', 'W', 'E'] as WallId[]) {
      const sideDoors = doors.filter((d) => wallSideOfDoor(d) === side);
      this.addWall(opaque, room, side, sideDoors, wallTint, wallT);
      // accent band near the ceiling
      this.addWallBand(emissive, room, side, accent, H);
    }
    // ceiling slab
    addWorldBox(opaque, [0, H, 0], [W, H + 0.28, D], [0.12, 0.13, 0.16]);

    // ceiling light strips
    if (isCorridor) {
      for (const lx of [1.25, 2.5, 3.75]) {
        addWorldBox(emissive, [lx - 0.08, H - 0.03, 0.9], [lx + 0.08, H, D - 0.9], [0.78, 0.86, 0.95]);
      }
      // wall ribs every 4 m
      for (let z = 2; z < D - 1; z += 4) {
        addWorldBox(opaque, [0, 0, z - 0.1], [0.07, H, z + 0.1], scaleRgb(wallTint, 0.7));
        addWorldBox(opaque, [W - 0.07, 0, z - 0.1], [W, H, z + 0.1], scaleRgb(wallTint, 0.7));
      }
      // floor lanes (colour reference for the transported arrow)
      const lanes: RGB[] = [
        [0.2, 0.34, 0.46],
        [0.24, 0.27, 0.33],
        [0.66, 0.64, 0.58],
        [0.58, 0.4, 0.18],
      ];
      for (let i = 0; i < 4; i++) {
        addWorldBox(opaque, [i * 1.25 + 0.03, 0.0, 0.5], [(i + 1) * 1.25 - 0.03, 0.014, D - 0.5], lanes[i]);
      }
    } else {
      for (const dz of [-2.0, 2.0]) {
        addWorldBox(emissive, [1.6, H - 0.03, D / 2 + dz - 0.12], [W - 1.6, H, D / 2 + dz + 0.12], [0.78, 0.8, 0.86]);
      }
      // corner pilasters
      for (const [px, pz] of [
        [0, 0],
        [W - 0.3, 0],
        [0, D - 0.3],
        [W - 0.3, D - 0.3],
      ]) {
        addWorldBox(opaque, [px, 0, pz], [px + 0.3, H, pz + 0.3], scaleRgb(wallTint, 0.62));
      }
      // central plinth
      addWorldBox(opaque, [W / 2 - 0.75, 0, D / 2 - 0.75], [W / 2 + 0.75, 0.12, D / 2 + 0.75], [0.13, 0.14, 0.17]);
      addWorldBox(emissive, [W / 2 - 0.78, 0.0, D / 2 - 0.78], [W / 2 + 0.78, 0.02, D / 2 + 0.78], accent);
      // A room-bound echo crystal gives each chamber its own silhouette and colour.
      const crystalMat = new THREE.MeshBasicMaterial({ color: room.accent, transparent: true, opacity: 0.86, toneMapped: false });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), crystalMat);
      crystal.position.set(W / 2, 2.35, D / 2);
      crystal.scale.set(0.92, 1.75, 0.92);
      crystal.rotation.y = Math.PI / 4;
      group.add(crystal);
      const orbitMat = new THREE.MeshBasicMaterial({ color: room.accent, transparent: true, opacity: 0.48, toneMapped: false });
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.018, 6, 44), orbitMat);
      orbit.rotation.x = Math.PI / 2 + 0.28;
      orbit.position.set(W / 2, 2.35, D / 2);
      group.add(orbit);
    }

    const opaqueMesh = new THREE.Mesh(opaque.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.12 }));
    group.add(opaqueMesh);
    const emissiveMesh = new THREE.Mesh(emissive.build(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    group.add(emissiveMesh);

    // labels
    if (isCorridor) {
      const tex = makeLabelTexture({ index: '05', name: 'THE UNBOUND', cn: '失序之境', accent: room.accent, sub: '扭转粘合 · 90°', width: 1024, height: 300 });
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const geo = new THREE.PlaneGeometry(2.7, 0.79);
      for (const [z, rot] of [
        [0.04, 0],
        [D - 0.04, Math.PI],
      ] as [number, number][]) {
        const plate = new THREE.Mesh(geo, mat);
        plate.position.set(W / 2, 3.52, z);
        plate.rotation.y = rot;
        group.add(plate);
      }
    } else {
      const tex = makeGlyphTexture(room.id, room.accent, room.name);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
      const geo = new THREE.PlaneGeometry(1.7, 1.7);
      // one single-sided letter plate above each doorway, facing the room centre
      const plates: [number, number, number, number][] = [
        [W / 2, 3.55, 0.36, 0],
        [W / 2, 3.55, D - 0.36, Math.PI],
        [0.36, 3.55, D / 2, Math.PI / 2],
        [W - 0.36, 3.55, D / 2, -Math.PI / 2],
      ];
      for (const [px, py, pz, rot] of plates) {
        const plate = new THREE.Mesh(geo, mat);
        plate.position.set(px, py, pz);
        plate.rotation.y = rot;
        group.add(plate);
      }
    }
    return { group, doors };
  }

  /** Interior wall surface for a side, with rectangular doorway holes (wall thickness t outward). */
  private addWall(mb: MeshBuilder, room: RoomDef, side: WallId, doors: Doorway[], color: RGB, t: number): void {
    const [W, H, D] = room.size;
    const alongX = side === 'N' || side === 'S';
    const L = alongX ? W : D;
    const pt = (u: number, y: number, dn: number): Vec3 => {
      switch (side) {
        case 'N':
          return [u, y, dn];
        case 'S':
          return [u, y, D - dn];
        case 'W':
          return [dn, y, u];
        default:
          return [W - dn, y, u];
      }
    };
    const piece = (u1: number, u2: number, y1: number, y2: number, c: RGB = color, dn0 = -t, dn1 = 0): void => {
      if (u2 - u1 < 1e-4 || y2 - y1 < 1e-4) return;
      addWorldBox(mb, pt(u1, y1, dn0), pt(u2, y2, dn1), c);
    };
    const frame: RGB = [0.07, 0.08, 0.1];
    const doorList = doors
      .map((d) => {
        const u0 = alongX ? d.origin[0] : d.origin[2];
        return { u0, y0: d.origin[1], hw: d.width / 2, hh: d.height / 2 };
      })
      .sort((a, b) => a.u0 - b.u0);
    let cursor = 0;
    // Ownership of the doorway reveal lives in spatial/SpatialBoundary: the frame owns the
    // wall-thickness edges around the opening, its inner faces sit `inset` inside the
    // opening (so they never coincide with the wall's cut faces) and the jambs stop at the lintel.
    for (const d of doorList) {
      piece(cursor, d.u0 - d.hw, 0, H);
      piece(d.u0 - d.hw, d.u0 + d.hw, d.y0 + d.hh, H);
      for (const r of doorFrameRects(d.u0, d.y0, d.hw, d.hh, t)) {
        piece(r.u1, r.u2, r.y1, r.y2, frame, r.dn0, r.dn1);
      }
      cursor = d.u0 + d.hw;
    }
    piece(cursor, L, 0, H);
  }

  /** Emissive accent band at the top of a wall + doorway edge strips and thresholds. */
  private addWallBand(mb: MeshBuilder, room: RoomDef, side: WallId, accent: RGB, H: number): void {
    const [W, , D] = room.size;
    const alongX = side === 'N' || side === 'S';
    const L = alongX ? W : D;
    const pt = (u: number, y: number, dn: number): Vec3 => {
      switch (side) {
        case 'N':
          return [u, y, dn];
        case 'S':
          return [u, y, D - dn];
        case 'W':
          return [dn, y, u];
        default:
          return [W - dn, y, u];
      }
    };
    const band = (dn: number, thickness: number, color: RGB): void => {
      addWorldBox(mb, pt(0.01, H - 0.62, dn), pt(L - 0.01, H - 0.5, dn + thickness), color);
    };
    band(0.001, 0.02, accent);

    const doors = this.topo.portals.flatMap((p) => {
      const out: Doorway[] = [];
      if (p.from === room.id) out.push(p.doorwayFrom);
      if (p.to === room.id) out.push(p.doorwayTo);
      return out;
    });
    for (const d of doors) {
      if (wallSideOfDoor(d) !== side) continue;
      const u0 = alongX ? d.origin[0] : d.origin[2];
      const y0 = d.origin[1];
      const hw = d.width / 2;
      const hh = d.height / 2;
      // glowing strips on the inner faces of the jambs (owned together with the frame)
      for (const r of doorGlowRects(u0, y0, hw, hh)) {
        addWorldBox(mb, pt(r.u1, r.y1, r.dn0), pt(r.u2, r.y2, r.dn1), accent);
      }
      // threshold
      addWorldBox(mb, pt(u0 - hw, 0.0, -0.16), pt(u0 + hw, 0.018, 0.2), accent);
    }
  }

  private buildArrowGizmo(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: this.info.accent, toneMapped: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.62, 12), mat);
    shaft.position.y = 0.31;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.26, 16), mat);
    head.position.y = 0.62 + 0.13;
    g.add(shaft, head);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 8, 40), new THREE.MeshBasicMaterial({ color: 0x9fb3a8, toneMapped: false, transparent: true, opacity: 0.7 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.02;
    g.add(ring);
    g.matrixAutoUpdate = true;
    return g;
  }

  /* ---------------------------------------------------------------- visibility copies */

  private applyRoom(roomId: string, force = false): void {
    if (!force && this.copyRoot && this.copyRoot.userData.roomId === roomId) return;
    if (this.copyRoot) {
      this.scene.remove(this.copyRoot);
      this.copyRoot = null;
    }
    let cached = this.copyCache.get(roomId);
    if (!cached) {
      const root = new THREE.Group();
      root.userData.roomId = roomId;
      const windows = new SpatialWindowRenderer();
      const nodes = this.topo.visibleCopies(roomId, this.copyDepth);
      const byVia = new Map<string, (typeof nodes)[number]>();
      for (const n of nodes) byVia.set(n.via.join('>'), n);
      for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index];
        const proto = this.protos.get(node.roomId);
        if (!proto) continue;
        const clone = proto.group.clone(true);
        if (node.depth >= 2 && node.via.length > 0) {
          // A copy beyond the first doorway is only reachable through the doorways of every
          // ancestor copy on its path. Clip it to the visibility pyramids of ALL those
          // openings (its parent's doorway and the doorways of the copies before it), so
          // deeper recursion (03: three levels) stays inside the picture of each portal it
          // belongs to. Geometry and transforms are untouched.
          const chain: SpatialWindow[] = [];
          for (let k = 1; k < node.via.length; k++) {
            const parent = byVia.get(node.via.slice(0, k).join('>'));
            const portal = this.topo.portals.find((p) => p.id === node.via[k]);
            if (!parent || !portal) continue;
            const forward = portal.from === parent.roomId;
            const door = forward ? portal.doorwayFrom : portal.doorwayTo;
            chain.push(makeWindow(door, parent.transform));
          }
          if (chain.length > 0) windows.addClippedCopy(clone, chain, index);
          else windows.addBiasedCopy(clone, node.depth);
        } else if (node.depth === 1) {
          // Depth-1 copies meet the current room on shared boundary planes (walls, headers,
          // door frames, glow strips). Bias them back so the room's own surfaces win the depth
          // tie instead of z-fighting (this is what makes the door frames of 03 flicker).
          windows.addBiasedCopy(clone, node.depth);
        }
        const m = new THREE.Matrix4().fromArray(node.transform);
        clone.applyMatrix4(m);
        root.add(clone);
      }
      cached = { root, windows };
      this.copyCache.set(roomId, cached);
    }
    this.copyRoot = cached.root;
    this.windows = cached.windows;
    this.scene.add(cached.root);
  }

  onEnter(): void {
    if (this.kind === 'paradox') {
      this.host.discover('paradox-enter', '03 · 悖论之境：已进入拓扑连接实验（四个欧氏房间，局部几何平坦 K = 0）');
    } else {
      this.host.discover('unbound-enter', '05 · 失序之境：已进入扭转走廊（局部几何为欧氏 E³，扭转来自粘合）');
    }
  }

  /* ---------------------------------------------------------------- update */

  update(dt: number, input: InputSnapshot, look: LookDelta, actions: Actions, time: number): FrameOutput {
    const room = this.topo.room(this.roomId);
    this.yaw -= look.dx * 1.05;
    this.pitch = clamp(this.pitch - look.dy * 1.0, -1.15, 1.15);

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdH: Vec3 = [-sinY, 0, -cosY];
    const rightH: Vec3 = [cosY, 0, -sinY];
    const speed = this.kind === 'corridor' ? (input.run ? 4.6 : 2.5) : input.run ? 5.4 : 2.9;
    let wx = fwdH[0] * input.forward + rightH[0] * input.strafe;
    let wz = fwdH[2] * input.forward + rightH[2] * input.strafe;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) {
      wx /= wl;
      wz /= wl;
    }
    const k = 1 - Math.exp(-dt * 10);
    this.vel.x += (wx * speed - this.vel.x) * k;
    this.vel.z += (wz * speed - this.vel.z) * k;

    const attempt: Vec3 = [this.pos[0] + this.vel.x * dt, EYE_HEIGHT, this.pos[2] + this.vel.z * dt];
    const cross = this.topo.tryCross(this.roomId, this.pos, attempt);
    if (cross) {
      const p: Portal = cross.portal;
      const wasFrom = !cross.reverse;
      const newRoom = wasFrom ? p.to : p.from;
      if (!cross.preserveView) {
        const cp = Math.cos(this.pitch);
        const f3: Vec3 = [fwdH[0] * cp, Math.sin(this.pitch), fwdH[2] * cp];
        const f2 = mulMat3Vec(cross.rotation, f3);
        this.yaw = Math.atan2(-f2[0], -f2[2]);
        this.pitch = clamp(Math.asin(clamp(f2[1], -1, 1)), -1.15, 1.15);
        // keep horizontal velocity consistent with the new heading
        const rv = mulMat3Vec(cross.rotation, [this.vel.x, 0, this.vel.z]);
        this.vel.set(rv[0], 0, rv[2]);
      } else {
        // preserveView (twisted corridor): camera orientation is kept, the carried
        // direction reference is parallel-transported by the gluing rotation.
        const rv = mulMat3Vec(cross.rotation, [this.vel.x, 0, this.vel.z]);
        this.vel.set(rv[0], 0, rv[2]);
      }
      this.roomId = newRoom;
      this.pos = [cross.position[0], EYE_HEIGHT, cross.position[2]];
      this.applyRoom(newRoom);
      this.visitedRooms.add(newRoom);
      if (this.kind === 'corridor') {
        // arrowDir is advected by the gluing rotation of the crossed portal
        this.arrowDir = mulMat3Vec(cross.rotation, this.arrowDir);
        this.laps += wasFrom ? 1 : -1;
        this.onCorridorLap();
      } else {
        this.onParadoxCross(p, newRoom);
      }
      return this.finishFrame(dt, input, time, room);
    }

    // clamp inside room, but let the visitor step into doorway openings
    const [W, , D] = room.size;
    let allow: WallId | null = null;
    let nearInfo: { portal: Portal; side: WallId } | null = null;
    let nearDist = 3.2;
    for (const portal of this.topo.portals) {
      // self-loop portals (twisted corridor) own both doorways in the room: test each of them
      const doors: Doorway[] = [];
      if (portal.from === this.roomId) doors.push(portal.doorwayFrom);
      if (portal.to === this.roomId) doors.push(portal.doorwayTo);
      for (const door of doors) {
        const rel: Vec3 = [attempt[0] - door.origin[0], attempt[1] - door.origin[1], attempt[2] - door.origin[2]];
        const along = dot3(rel, door.right);
        const s = dot3(rel, door.fwd);
        const hw = door.width / 2;
        const hh = door.height / 2;
        if (Math.abs(along) < hw - 0.05 && Math.abs(rel[1]) < hh - 0.02 && s < 0 && s > -1.1) {
          allow = wallSideOfDoor(door);
        }
        if (s > -nearDist && s < 0.35 && Math.abs(along) < hw + 0.4) {
          nearDist = Math.abs(s);
          nearInfo = { portal, side: wallSideOfDoor(door) };
        }
      }
    }
    const margin = 0.3;
    let x = clamp(attempt[0], allow === 'W' ? -0.02 : margin, allow === 'E' ? W + 0.02 : W - margin);
    let z = clamp(attempt[2], allow === 'N' ? -0.02 : margin, allow === 'S' ? D + 0.02 : D - margin);
    if (allow === null) {
      // walls stop motion: kill the velocity component into the wall to avoid sticking
      if (Math.abs(x - attempt[0]) > 1e-9) this.vel.x = 0;
      if (Math.abs(z - attempt[2]) > 1e-9) this.vel.z = 0;
    }
    // central plinth collision in Paradox rooms
    if (this.kind === 'paradox') {
      const dx = x - W / 2;
      const dz = z - D / 2;
      const r = Math.hypot(dx, dz);
      if (r < 1.35 && r > 1e-4) {
        x = W / 2 + (dx / r) * 1.35;
        z = D / 2 + (dz / r) * 1.35;
      }
    }
    this.pos = [x, EYE_HEIGHT, z];
    this.nearDoor = nearInfo;

    // footsteps
    const sp = Math.hypot(this.vel.x, this.vel.z);
    this.bobPhase += dt * sp * 1.8;
    if (sp > 0.4) {
      this.stepDist += sp * dt;
      if (this.stepDist > (input.run ? 2.4 : 1.8)) {
        this.stepDist = 0;
        this.host.footstep(Math.min(1, 0.5 + sp / 10));
      }
    }

    // return gate
    const dRet = Math.hypot(this.pos[0] - this.returnPoint[0], this.pos[2] - this.returnPoint[2]);
    if (dRet < this.returnRadius) {
      this.promptText = '返回枢纽 · THE NEXUS';
      if (actions.interact) this.host.gotoArea('nexus');
      if (this.kind === 'corridor') {
        if (!this.corridorReturnSeen) {
          this.corridorReturnSeen = true;
          this.host.discover('unbound-gate', '05 · 起点环：每次绕过扭转门都会回到这条走廊的同一位置');
        }
      } else {
        this.host.discover('paradox-gate', '03 · 序厅起点：返回枢纽的门户（其他房间可经 Esc 菜单返回）');
      }
    } else if (this.nearDoor) {
      const otherId = this.nearDoor.portal.from === this.roomId ? this.nearDoor.portal.to : this.nearDoor.portal.from;
      const other = this.topo.room(otherId);
      if (this.kind === 'paradox' && this.host.taskId === 'paradox-sight') {
        // Sight-inference task: the visitor looks through the opening and picks the room behind it.
        // `seen` is the geometric fact (the room glued on the far side); the answer is compared by Expedition.
        const choices = this.sightChoices(room.id);
        this.promptText = `透过这扇门看到的是：${choices
          .map((id, i) => `${i + 1} ${this.topo.room(id).name}`)
          .join(' · ')}（按数字键选择）`;
        if (actions.signal !== undefined) {
          const choice = choices[Math.max(0, Math.min(choices.length - 1, Math.floor(actions.signal)))];
          if (choice) {
            this.host.submit({
              type: 'paradox-sight',
              portal: this.nearDoor.portal.id,
              from: room.id,
              choice,
              seen: otherId,
            });
          }
        }
      } else {
        this.promptText = this.kind === 'corridor' ? `继续前行 · 通向同一条走廊（扭转 90°）` : `穿过门洞 · 前方是 ${other.id} · ${other.name}`;
      }
    } else {
      this.promptText = null;
    }

    return this.finishFrame(dt, input, time, room);
  }

  private finishFrame(_dt: number, _input: InputSnapshot, time: number, room: RoomDef): FrameOutput {
    // camera
    const bob = Math.sin(this.bobPhase) * 0.025 * Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 3);
    this.camera.position.set(this.pos[0], EYE_HEIGHT + bob, this.pos[2]);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    // Spatial windows: refresh the visibility pyramid of every clipped deeper copy from the eye.
    this.windows.update([this.pos[0], this.pos[1] + bob, this.pos[2]]);

    // arrow gizmo (corridor): drawn relative to the camera, orientation = carried direction
    if (this.gizmo) {
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const sy = Math.sin(this.yaw);
      const cy = Math.cos(this.yaw);
      const fwd: Vec3 = [-sy * cp, sp, -cy * cp];
      const right: Vec3 = [cy, 0, -sy];
      const up: Vec3 = [sy * sp, cp, cy * sp];
      const a = this.arrowDir;
      const local: Vec3 = [dot3(a, right), dot3(a, up), dot3(a, fwd)];
      const len = Math.hypot(local[0], local[1], local[2]) || 1;
      const dir = new THREE.Vector3(local[0] / len, local[1] / len, local[2] / len);
      const origin = new THREE.Vector3(
        this.pos[0] + fwd[0] * 2.4 + right[0] * 0.85 + up[0] * -0.7,
        EYE_HEIGHT + sp * 2.4 + right[1] * 0.85 + up[1] * -0.7,
        this.pos[2] + fwd[2] * 2.4 + right[2] * 0.85 + up[2] * -0.7,
      );
      // the gizmo's +Y axis points along the carried direction; base sits at `origin`
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.gizmo.quaternion.copy(q);
      this.gizmo.position.copy(origin);
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.2);
      this.gizmo.scale.setScalar(1 + 0.03 * pulse);
    }

    const observation = this.buildObservation(room);
    return { observation, prompt: this.promptText };
  }

  /**
   * roomTrail: room sequence (last = current). portalTrail[i] is the portal
   * crossed from roomTrail[i] to roomTrail[i+1]. Whenever the current room
   * repeats, the intervening portal sequence is a detected cycle.
   */
  private onParadoxCross(p: Portal, newRoom: string): void {
    if (this.roomTrail.length === 0) this.roomTrail = [p.from === newRoom ? p.to : p.from];
    this.roomTrail.push(newRoom);
    this.portalTrail.push(p.id);
    for (let j = this.roomTrail.length - 3; j >= 0; j--) {
      if (this.roomTrail[j] === newRoom) {
        const len = this.roomTrail.length - 1 - j;
        if (len === 2) {
          const two = this.portalTrail.slice(j, j + 2);
          if (two[0] !== two[1]) {
            const key = [...two].sort().join('+');
            if (!this.discoveredCycles.has(key)) {
              this.discoveredCycles.add(key);
              this.host.discover('paradox-cycle2', '03 · 双门闭环：同一对房间之间有两条不同的门（A ⇄ B），绕一圈回到起点房间');
            }
          }
        } else if (len === 3) {
          if (!this.discoveredCycles.has('len3')) {
            this.discoveredCycles.add('len3');
            this.host.discover('paradox-cycle3', '03 · 三室闭环：A → B → C → A，穿过三扇不同的门回到起点');
          }
        } else if (len === 4) {
          if (!this.discoveredCycles.has('len4')) {
            this.discoveredCycles.add('len4');
            this.host.discover('paradox-cycle4', '03 · 四室大环：A → B → C → D → A 绕行一周回到起点');
          }
        }
        // Report the closed loop after the one-time discovery notices: only two toasts are
        // shown at once, and the research completion toast must stay on top (as in 05).
        if (this.kind === 'paradox') {
          this.submitParadoxCycle(len, this.roomTrail.slice(j, j + len), this.portalTrail.slice(j, j + len));
        }
        // Path record: compose the loop's doorway mappings into the holonomy element it realises.
        if (this.kind === 'paradox') {
          const loopRooms = this.roomTrail.slice(j, j + len + 1);
          const loopPortals = this.portalTrail.slice(j, j + len);
          const defs = loopPortals.map((pid) => this.topo.portals.find((x) => x.id === pid));
          if (defs.every((d): d is Portal => !!d)) {
            const motion = describeRigidMotion(loopMapping(loopRooms.slice(0, loopPortals.length + 1), defs));
            this.lastLoop = { rooms: loopRooms, portals: loopPortals, motion, text: describeRigidMotionText(motion) };
          }
        }
        this.roomTrail = this.roomTrail.slice(j + 1);
        this.portalTrail = this.portalTrail.slice(j + 1);
        break;
      }
    }
    if (this.roomTrail.length > 14) {
      this.roomTrail = this.roomTrail.slice(-8);
      this.portalTrail = this.portalTrail.slice(-7);
    }
  }

  /**
   * Feed a measured doorway loop to the active 03 research task. Only loops whose length
   * is the one the task asks for are reported; room and portal counts come from the
   * traversed trail, not from the topology's catalogue.
   */
  private submitParadoxCycle(length: number, rooms: string[], portals: string[]): void {
    const expected = PARADOX_TASK_LENGTH[this.host.taskId ?? ''];
    if (expected === undefined || expected !== length) return;
    const distinctRooms = new Set(rooms).size;
    const distinctPortals = new Set(portals).size;
    this.host.submit({
      type: 'paradox-cycle',
      length,
      rooms: distinctRooms,
      portals: distinctPortals,
      distinctRooms: distinctRooms === length,
      distinctPortals: distinctPortals === length,
      closedAt: this.roomId,
    });
  }

  /**
   * Feed the measured carried-frame angle to the active 05 research task.
   * `order` is the lap count modulo 4 and `angleDeg` is the angle between the transported
   * arrow and its initial direction — both derived from the live state, not from the task.
   */
  private submitCorridorHolonomy(): void {
    const task = this.host.taskId;
    if (task !== 'unbound-turn' && task !== 'unbound-return' && task !== 'unbound-closure') return;
    const order = ((this.laps % 4) + 4) % 4;
    const angleDeg = (Math.acos(clamp(dot3(this.arrowDir, this.arrowInit), -1, 1)) * 180) / Math.PI;
    const event = { type: 'unbound-lap' as const, laps: this.laps, order, angleDeg: Number(angleDeg.toFixed(2)) };
    if (task === 'unbound-turn' && Math.abs(this.laps) >= 1 && (order === 1 || order === 3) && Math.abs(angleDeg - 90) <= 15) {
      this.host.submit(event);
    } else if (task === 'unbound-return' && Math.abs(this.laps) <= 3 && order === 0 && angleDeg <= 15) {
      this.host.submit(event);
    } else if (task === 'unbound-closure' && Math.abs(this.laps) >= 4 && order === 0 && angleDeg <= 15) {
      this.host.submit(event);
    }
  }

  private onCorridorLap(): void {
    const n = this.laps;
    if (n === 1 && this.lapDiscoveries < 1) {
      this.lapDiscoveries = 1;
      this.host.discover('unbound-lap1', '05 · 穿过扭转门：携带的方向向量被粘合旋转了 90°');
    } else if (n === 2 && this.lapDiscoveries < 2) {
      this.lapDiscoveries = 2;
      this.host.discover('unbound-lap2', '05 · 两圈：2 × 90° = 180°，箭头指向初始方向的反面');
    } else if (n === 3 && this.lapDiscoveries < 3) {
      this.lapDiscoveries = 3;
      this.host.discover('unbound-lap3', '05 · 三圈：3 × 90° = 270°，再绕一圈便会闭合');
    } else if (n >= 4 && this.lapDiscoveries < 4) {
      this.lapDiscoveries = 4;
      this.host.discover('unbound-lap4', '05 · 四圈闭合：4 × 90° = 360°，箭头回到初始方向——和乐以 4 为阶');
      this.host.toast('和乐闭合：四次环绕后，被携带的方向完全复原', 'discovery');
    }
    // the completion toast is raised last so it stays on top of the discovery notices
    this.submitCorridorHolonomy();
  }

  /** Three answer options for the sight-inference task: the other rooms of the four-room complex. */
  private sightChoices(roomId: string): string[] {
    const out: string[] = [];
    for (const id of ['B', 'C', 'D', 'A']) {
      if (id === roomId) continue;
      try {
        this.topo.room(id);
      } catch {
        continue;
      }
      out.push(id);
    }
    return out.slice(0, 3);
  }

  /** Cumulative mapping of the walked trail, relative to the chart of the trail's first room. */
  private trailMotionText(): string {
    const steps: { portal: Portal; fromRoom: string }[] = [];
    for (let k = 0; k < this.portalTrail.length; k++) {
      const portal = this.topo.portals.find((x) => x.id === this.portalTrail[k]);
      if (portal) steps.push({ portal, fromRoom: this.roomTrail[k] });
    }
    if (steps.length === 0) return '恒等映射（尚未穿门，仍在起始房间自身的图表中）';
    return describeRigidMotionText(describeRigidMotion(trailMapping(steps)));
  }

  private buildObservation(room: RoomDef): ObservationData {
    const info = this.info;
    const [W, H, D] = room.size;
    const visitedList = [...this.visitedRooms].sort().join(' ');
    const fields: ObservationData['fields'] = [
      { label: '当前房间', value: `${room.id} · ${room.name}  （尺寸 ${W} × ${H} × ${D} m）` },
      { label: '坐标', value: `x ${this.pos[0].toFixed(2)}  y ${EYE_HEIGHT.toFixed(2)}  z ${this.pos[2].toFixed(2)}  (m)`, mono: true },
      { label: '朝向', value: `yaw ${((this.yaw * 180) / Math.PI).toFixed(1)}°  pitch ${((this.pitch * 180) / Math.PI).toFixed(1)}°`, mono: true },
      { label: '局部几何', value: '欧氏 E³（K = 0）· 房间内测地线为直线' },
      { label: '拓扑图', value: `${this.topo.rooms.length} 房间 · ${this.topo.portals.length} 门 · 环路秩 E − V + 1 = ${this.topo.cycleRank()}` },
      { label: '已到访房间', value: `${[...this.visitedRooms].length} / ${this.topo.rooms.length}：${visitedList}` },
    ];
    let target: ObservationData['target'] = null;
    let formula: string;

    if (this.kind === 'paradox') {
      const neighbours = this.topo.neighbors(room.id);
      fields.push({ label: '邻接', value: neighbours.map((n) => `${n.room}（经 ${n.portal.id}）`).join(' · ') || '无' });
      fields.push({ label: '环路检测', value: 'A–B 双门 2 环（pAB1 与 pAB2）· A–B–C 3 环 · A–B–C–D 4 环' });
      fields.push({
        label: '路径记录',
        value:
          this.roomTrail.length > 1
            ? `${this.roomTrail.join(' → ')}（穿过 ${this.portalTrail.length} 扇门：${this.portalTrail.join(' · ')}）`
            : `${room.id} · 尚未穿门`,
      });
      fields.push({ label: '当前映射', value: this.trailMotionText() });
      if (this.lastLoop) fields.push({ label: '最近闭环', value: `${this.lastLoop.rooms.join(' → ')}：${this.lastLoop.text}` });
      formula =
        `局部度量：ds² = dx² + dy² + dz²（欧氏，K = 0）\n` +
        `粘合：T = F_to · Ry(π) · Rz(twist) · F_fromᵀ（刚体等距，不改变局部形状）\n` +
        `图论：4 个房间顶点 · 6 条门边 · 环路秩 E − V + 1 = 3`;
      let best: { name: string; dist: number } | null = null;
      for (const portal of this.topo.portals) {
        let door: Doorway | null = null;
        let other = '';
        if (portal.from === room.id) {
          door = portal.doorwayFrom;
          other = portal.to;
        } else if (portal.to === room.id) {
          door = portal.doorwayTo;
          other = portal.from;
        }
        if (!door) continue;
        const d = Math.hypot(this.pos[0] - door.origin[0], this.pos[2] - door.origin[2]);
        if (!best || d < best.dist) {
          const o = this.topo.room(other);
          best = { name: `门 ${portal.id} → ${o.id} · ${o.name}`, dist: d };
        }
      }
      if (best) {
        target = {
          name: best.name,
          distance: `${best.dist.toFixed(2)} m`,
          note: '欧氏直线距离；穿过门洞后坐标由刚体变换 T 重写，房间形状不变。',
        };
      }
    } else {
      const cosA = clamp(dot3(this.arrowDir, this.arrowInit), -1, 1);
      const angle = (Math.acos(cosA) * 180) / Math.PI;
      const mod = ((this.laps % 4) + 4) % 4;
      fields.push({ label: '携带向量', value: `a = (${this.arrowDir.map((v) => v.toFixed(3)).join(', ')})  初始 (1, 0, 0)`, mono: true });
      fields.push({ label: '与初始夹角', value: `θ = ${angle.toFixed(1)}°（经 acos(a·a₀) 实时计算；完整环绕 ${this.laps} 次 → 90° × ${this.laps} ≡ ${((mod * 90 + 360) % 360)}° mod 360°）`, mono: true });
      fields.push({ label: '已发现', value: `${this.lapDiscoveries} / 4 个环绕节点（90° · 180° · 270° · 360°）` });
      {
        const e2: [number, number, number] = [-this.arrowInit[1], this.arrowInit[0], 0];
        const oriented = orientedAngleDeg(this.arrowDir, this.arrowInit, e2);
        const mod = ((this.laps % 4) + 4) % 4;
        const diff = (((oriented - mod * 90) % 360) + 360) % 360;
        const consistent = diff < 0.2 || diff > 359.8;
        fields.push({
          label: '有向转角',
          value: `θ₊ = ${oriented.toFixed(1)}°（0–360°，atan2(a·e₂, a·e₁)，e₂ = Rz(π/2)·a₀）· 与 90° × 圈数 ≡ ${mod * 90}° ${consistent ? '一致' : '不一致'} —— 有向角区分 90°（1 圈）与 270°（3 圈）`,
        });
      }
      formula =
        `粘合：T = F_N · Ry(π) · Rz(π/2) · F_Sᵀ（走廊两端粘合，绕行进轴扭转 90°）\n` +
        `和乐：R(T) = Rz(π/2) 在 (x, y) 平面旋转 90°、z 固定 → R⁴ = I，R² = −I\n` +
        `T⁴ 为纯平移 (0, 0, −4L)：四圈后在相邻副本中回到同相位置\n` +
        `平行移动：相机朝向不滚动；被携带的方向向量 a ↦ R·a（每圈 90°）`;
      target = {
        name: '走廊尽头 / 起点 · 扭转门',
        distance: `${Math.min(this.pos[2], D - this.pos[2]).toFixed(2)} m（到最近一端门洞）`,
        note: '两端门洞在拓扑上是同一个门：走出去即回到同一走廊的另一端，并携带 90° 的标架旋转。',
      };
    }
    return {
      areaName: `${info.index} · ${info.name} · ${info.cn}`,
      geometryLabel: info.geometryLabel,
      status: info.status,
      curvature: 'K = 0（局部欧氏）· 和乐来自拓扑粘合',
      model: info.model,
      formula,
      fields,
      target,
    };
  }

  /* ---------------------------------------------------------------- debug */

  capturePose(): PlayerPose {
    return {
      position: [...this.pos], yaw: this.yaw, pitch: this.pitch,
      extra: {
        room: this.roomId, arrow: [...this.arrowDir], laps: this.laps, nodes: this.lapDiscoveries,
        visited: [...this.visitedRooms].join(' '), rooms: this.roomTrail.join(' '), portals: this.portalTrail.join(' '),
      },
    };
  }

  restorePose(pose: PlayerPose): void {
    const extra = pose.extra;
    const room = this.topo.rooms.find((item) => item.id === extra?.room);
    if (!extra || !room) return;
    const [east, , south] = pose.position;
    if (east < 0 || east > room.size[0] || south < 0 || south > room.size[2]) return;
    this.roomId = room.id;
    this.applyRoom(room.id);
    this.pos = [east, EYE_HEIGHT, south];
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
    const rooms = typeof extra.rooms === 'string' ? extra.rooms.split(' ') : [];
    const portals = typeof extra.portals === 'string' ? extra.portals.split(' ').filter(Boolean) : [];
    if (rooms.at(-1) === room.id && rooms.length === portals.length + 1 && rooms.every((id) => this.protos.has(id))) {
      this.roomTrail = rooms;
      this.portalTrail = portals;
    } else {
      this.roomTrail = [room.id];
    }
    if (typeof extra.visited === 'string') {
      this.visitedRooms = new Set(extra.visited.split(' ').filter((id) => this.protos.has(id)));
    }
    this.visitedRooms.add(room.id);
    if (Array.isArray(extra.arrow) && extra.arrow.length === 3 && Math.abs(Math.hypot(...extra.arrow) - 1) < 1e-6) {
      this.arrowDir = [...extra.arrow] as Vec3;
      if (typeof extra.laps === 'number' && Number.isSafeInteger(extra.laps)) this.laps = extra.laps;
      if (typeof extra.nodes === 'number') this.lapDiscoveries = clamp(extra.nodes, 0, 4);
    }
  }

  debugPose(): Record<string, number | string> {
    return {
      area: this.kind,
      room: this.roomId,
      x: this.pos[0],
      z: this.pos[2],
      yaw: this.yaw,
      pitch: this.pitch,
      arrowX: this.arrowDir[0],
      arrowY: this.arrowDir[1],
      arrowZ: this.arrowDir[2],
      laps: this.laps,
      visited: [...this.visitedRooms].sort().join(' '),
      nearDoor: this.nearDoor?.portal.id ?? 'none',
      clipped: this.windows.count,
      biased: this.windows.biasCount,
      clipsValid: this.windows.clipsValid() ? 1 : 0,
      path: this.roomTrail.join('>'),
      loop: this.lastLoop ? this.lastLoop.text : 'none',
    };
  }

  debugSetLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  debugTeleport(x: number, z: number): void {
    this.pos = [x, EYE_HEIGHT, z];
    this.vel.set(0, 0, 0);
  }

  dispose(): void {
    disposeScene(this.scene);
    this.scene.clear();
    this.protos.clear();
    this.copyCache.clear();
    this.windows.clear();
    this.copyRoot = null;
    this.gizmo = null;
    this.floorTex = null;
  }
}
