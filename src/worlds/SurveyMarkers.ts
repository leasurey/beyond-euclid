import * as THREE from 'three';
import { MeshBuilder, type RGB } from '../core/MeshBuilder';
import { createSpaceBasicMaterial, type SpaceUniforms } from '../core/SpaceMaterial';
import type { HyperbolicSpace } from '../geometry/HyperbolicSpace';
import { add4, scale4, type Vec4 } from '../geometry/linalg';
import { CALIBRATION_RADIUS, type SurveyRoute } from '../geometry/SurveyRoute';

type Marker = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
const AMBER = 0xffc16c;
const CYAN = 0x73dcff;
const ACTIVE = 0x63ffd0;
const ERROR = 0xff4840;
const WHITE: RGB = [1, 1, 1];
const DIM: RGB = [0.44, 0.44, 0.44];

/** Static H³ geometry in the original world chart, never the retiled lattice chart. */
export class SurveyMarkers {
  private readonly beacons: Marker[];
  private readonly gate: Marker;
  private readonly relay: Marker;
  private readonly link: Marker;
  private readonly ring: Marker;

  constructor(scene: THREE.Scene, H: HyperbolicSpace, uniforms: SpaceUniforms, origin: Vec4, beacons: Vec4[], route: SurveyRoute) {
    const stroke = (builder: MeshBuilder, path: Vec4[], radius: number, color = WHITE) => {
      const points = path.map((p) => H.project(p));
      builder.tube(points, (i) => radius / H.conformalFactor(points[i]), 6, color, color);
    };
    const mount = (builder: MeshBuilder, overlay = false): Marker => {
      // The sight marks must stay legible through the stone and honeycomb.
      // Physical instruments still respect occlusion by the surrounding world.
      const material = createSpaceBasicMaterial(uniforms, {
        vertexColors: true, toneMapped: false,
        depthTest: !overlay, depthWrite: !overlay, transparent: overlay,
      });
      material.forceSinglePass = true;
      const mesh = new THREE.Mesh(builder.build(false), material);
      mesh.frustumCulled = false; // the vertex shader, not modelMatrix, moves these vertices
      mesh.renderOrder = overlay ? 5 : 0;
      scene.add(mesh);
      return mesh;
    };

    // A compass in the local plane perpendicular to each line of sight.
    // Equal intrinsic radii make the more distant targets appear smaller.
    const disc = (center: Vec4, toward: Vec4) => {
      const axis = H.log(center, toward).direction;
      const right = H.rightOf(center, axis, [0, 0, 1, 0]);
      const up = H.rightOf(center, right, axis);
      return (angle: number, radius: number) =>
        H.exp(center, add4(scale4(right, Math.cos(angle)), scale4(up, Math.sin(angle))), radius);
    };
    this.beacons = beacons.map((point) => {
      const frame = new MeshBuilder();
      const at = disc(point, origin);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const corner = at(a, 0.58);
        stroke(frame, [corner, at(a + Math.PI / 2, 0.58)], 0.026, DIM);
        stroke(frame, [at(a, 0.40), at(a, 0.68)], 0.049);
      }
      const p = H.project(point);
      frame.octa(p, 0.11 / H.conformalFactor(p), WHITE);
      return mount(frame, true);
    });

    const link = new MeshBuilder();
    const arc = H.geodesic(beacons[0], beacons[1]);
    // Dashes leave the centre of the view clear when walking along the beam.
    for (let i = 0; i < 36; i++) {
      stroke(link, [arc.at(i * arc.length / 36), arc.at((i + 0.6) * arc.length / 36)], 0.006);
    }
    this.link = mount(link);

    const sight = new MeshBuilder();
    const gateAt = disc(origin, route.center);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      stroke(sight, [gateAt(a, 0.18), gateAt(a, 0.65)], 0.034);
      stroke(sight, Array.from({ length: 9 }, (_, j) => gateAt(a + (j + 1) * Math.PI / 20, 0.46)), 0.022);
    }
    this.gate = mount(sight, true);

    // Keep the relay hollow: the shot from the ring to the gate passes through it.
    const relay = new MeshBuilder();
    const relayAt = disc(route.midpoint, origin);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      stroke(relay, [relayAt(a, 0.26), relayAt(a + Math.PI / 3, 0.26)], 0.012, DIM);
      stroke(relay, [relayAt(a, 0.23), relayAt(a, 0.32)], 0.022);
    }
    this.relay = mount(relay);
    this.relay.material.color.setHex(ACTIVE);

    const dial = new MeshBuilder();
    stroke(dial, route.ring, 0.018);
    const ticks = Math.min(32, route.ring.length - 1);
    for (let i = 0; i < ticks; i++) {
      const rim = route.ring[Math.floor(i * (route.ring.length - 1) / ticks)];
      const radial = H.log(route.center, rim).direction;
      const major = i % 4 === 0;
      const tip = H.exp(route.center, radial, CALIBRATION_RADIUS + (major ? 0.115 : 0.055));
      stroke(dial, [rim, tip], major ? 0.021 : 0.009, major ? WHITE : DIM);
    }
    this.ring = mount(dial);
    this.update('triangulate', 0, false, false);
  }

  update(task: string | undefined, activated: number, rejected: boolean, ready: boolean): void {
    const sorting = task === 'triangulate';
    const bridging = task === 'bridge';
    this.link.visible = bridging;
    this.link.material.color.setHex(ready ? ACTIVE : CYAN);
    for (let i = 0; i < this.beacons.length; i++) {
      const marker = this.beacons[i];
      marker.visible = sorting || (bridging && i < 2);
      const lit = bridging ? ready : i < activated;
      const idle = bridging ? CYAN : AMBER;
      marker.material.color.setHex(rejected ? ERROR : lit ? ACTIVE : idle);
    }
    const calibrating = task === 'calibrate';
    const complete = task === 'report' || task === undefined;
    this.gate.visible = this.relay.visible = this.ring.visible = calibrating || complete;
    this.gate.material.color.setHex(ready || complete ? ACTIVE : AMBER);
    this.ring.material.color.setHex(ready || complete ? ACTIVE : CYAN);
  }
}
