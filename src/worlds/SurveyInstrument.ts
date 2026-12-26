import type * as THREE from 'three';
import type { SpaceUniforms } from '../core/SpaceMaterial';
import type { SurveyDisplay } from '../core/types';
import { CONSOLE_RADIUS, rangeCheck, relayCheck, SIGNAL_NAMES } from '../game/Survey';
import type { PuzzleEvent } from '../game/types';
import type { HyperbolicSpace } from '../geometry/HyperbolicSpace';
import { buildSurveyRoute, surveyBearing, surveyFoot, type SurveyBearing, type SurveyRoute } from '../geometry/SurveyRoute';
import { len3, mdot, mulMat4Vec, type Mat4, type Vec4 } from '../geometry/linalg';
import type { WorldHost } from './World';
import { SurveyMarkers } from './SurveyMarkers';

const fmt = (value: number) => value.toFixed(2);
export function directionText(bearing: SurveyBearing): string {
  const angle = (v: number) => Math.round(Math.abs(v) * 180 / Math.PI);
  const yaw = angle(bearing.yaw);
  const pitch = angle(bearing.pitch);
  const turns = [
    yaw ? `${bearing.yaw > 0 ? '右转' : '左转'} ${yaw}°` : '',
    pitch ? `${bearing.pitch > 0 ? '抬头' : '低头'} ${pitch}°` : '',
  ];
  return turns.filter(Boolean).join(' · ') || '正前方';
}

/** World-bound meter. Only the original console readings are fixed at spawn.
 * All walking/aiming tests use the observer and targets in the same live chart. */
export class SurveyInstrument {
  private readonly route: SurveyRoute;
  private readonly markers: SurveyMarkers;
  private readonly lengths: number[];
  private readonly chart: number[];
  private event?: PuzzleEvent;
  private rejectedUntil = 0;
  private candidate = -1;
  private atConsole = false;
  private gateDistance = 0;
  private time = 0;
  prompt = '';
  display?: SurveyDisplay;
  bearing?: SurveyBearing;
  /** Brake near the two narrow tolerances without moving the observer automatically. */
  slowDownAt = Infinity;

  constructor(private readonly host: WorldHost, private readonly H: HyperbolicSpace, scene: THREE.Scene,
    uniforms: SpaceUniforms, private readonly origin: Vec4, private readonly beacons: Vec4[]) {
    this.lengths = beacons.map((p) => H.distance(origin, p));
    this.chart = beacons.map((p) => len3(H.project(p)));
    this.route = buildSurveyRoute(H, origin, beacons[0], beacons[1]);
    this.markers = new SurveyMarkers(scene, H, uniforms, origin, beacons, this.route);
  }

  interact(index = this.candidate): void {
    if (this.host.taskId === 'triangulate') {
      if (!this.atConsole) return this.host.toast('回到环门内操作测距台。');
      if (index < 0) return this.host.toast('瞄准菱形光标，或直接选择测距台上的信号。');
      this.host.submit({ type: 'signal', gate: this.gateDistance, lengths: this.lengths, index });
      this.rejectedUntil = this.host.taskId === 'triangulate' && !this.host.signals ? this.time + 0.65 : 0;
    } else if (this.event) this.host.submit(this.event);
  }

  update(p: Vec4, f: Vec4, u: Vec4, r: Vec4, pitch: number, world: Mat4, time: number, signal?: number): void {
    const H = this.H;
    const live = (point: Vec4) => mulMat4Vec(world, point);
    const aim = (point: Vec4) => surveyBearing(H, p, f, u, r, pitch, point);
    const gate = aim(live(this.origin));
    this.time = time;
    this.gateDistance = gate.distance;
    this.atConsole = gate.distance <= CONSOLE_RADIUS;
    if (signal !== undefined) this.interact(signal);
    const task = this.host.taskId;
    this.display = undefined;
    this.event = undefined;
    this.bearing = undefined;
    this.slowDownAt = Infinity;
    let ready = false;
    const guide = (target: string, bearing: SurveyBearing) => {
      this.bearing = bearing;
      this.display = { kind: 'guide', target, direction: directionText(bearing) };
    };
    const rejected = time < this.rejectedUntil;
    if (task === 'triangulate' && this.atConsole) {
      this.candidate = this.beacons.findIndex((point) => aim(live(point)).facing >= Math.cos(0.22));
      const label = this.candidate < 0 ? '瞄准光碑或选择信号' : `点亮「${SIGNAL_NAMES[this.candidate]}」`;
      this.prompt = `${label} · ${this.host.signals} / 3`;
      this.display = { kind: 'signals', lengths: this.lengths, chart: this.chart, activated: this.host.signals, rejected };
    } else if (task === 'bridge') {
      const a = live(this.beacons[0]);
      const b = live(this.beacons[1]);
      const left = H.log(p, a);
      const right = H.log(p, b);
      const alignment = mdot(left.direction, right.direction);
      this.event = { type: 'bridge', a: left.length, b: right.length, alignment };
      ready = relayCheck(left.length, right.length, alignment).solved;
      const foot = aim(surveyFoot(H, p, a, b));
      const onPath = foot.distance < 0.04;
      const delta = Math.abs(left.length - right.length);
      this.slowDownAt = onPath ? Math.min(0.14, delta / 2) : foot.distance;
      if (!ready) {
        if (!onPath) guide('蓝线', foot);
        else if (left.length > right.length) guide('沿线去岚', aim(a));
        else guide('沿线去潮', aim(b));
      }
      const status = ready ? '已对齐 · 放置中继' : onPath ? `相差 ${fmt(delta)}` : `偏离连线 ${fmt(foot.distance)}`;
      this.prompt = `岚 ${fmt(left.length)} / 潮 ${fmt(right.length)} · ${status}`;
    } else if (task === 'calibrate') {
      const ring = aim(live(this.route.center));
      this.event = { type: 'calibrate', ring: ring.distance, gate: gate.distance, facing: gate.facing };
      const inside = rangeCheck(gate.distance, 1, ring.distance).solved;
      ready = rangeCheck(gate.distance, gate.facing, ring.distance).solved;
      this.slowDownAt = ring.distance;
      if (!inside) guide('校准环', ring);
      else if (!ready) guide('回望起点', gate);
      const status = ready ? '已瞄准 · 校准回波' : inside ? '环内 · 回望起点' : `距环心 ${fmt(ring.distance)}`;
      this.prompt = `起点 ${fmt(gate.distance)} / 3.00 · ${status}`;
    } else if (task === 'triangulate' || (task === 'report' && gate.distance > 1.45)) {
      guide('返回起点', gate);
      this.prompt = `距起点 ${fmt(gate.distance)} · ${task === 'report' ? '靠近环门返回枢纽' : '靠近测距台'}`;
    } else this.prompt = '';
    this.markers.update(task, this.host.signals, rejected, ready);
  }
}
