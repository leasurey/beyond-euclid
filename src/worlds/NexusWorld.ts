import * as THREE from 'three';
import type { Interactable, PlayerPose } from '../game/types';
import { ECHO_DEFS } from '../game/Expedition';
import { disposeScene } from '../core/dispose';
import { makeFloorTexture, makeLabelTexture } from '../core/textures';
import type { Actions, AreaId, FrameOutput, InputSnapshot, LookDelta, ObservationData } from '../core/types';
import { AREAS, AREA_ORDER } from './areas';
import { NexusResearch, researchSign } from './NexusResearch';
import type { World, WorldHost } from './World';

interface Gate {
  area: AreaId;
  pos: THREE.Vector3;
  stripMat: THREE.MeshBasicMaterial;
  shimmerMat: THREE.MeshBasicMaterial;
  pulses: THREE.Mesh[];
  lock?: THREE.Mesh;
}

interface EchoShard {
  area: AreaId;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshBasicMaterial;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  baseY: number;
  phase: number;
}

const HALL_RADIUS = 57;
const GATE_RADIUS = 30;
const EYE = 1.7;

/**
 * 00 THE NEXUS — Euclidean hall (K = 0). Six gateways lead to the six areas.
 * Plain Three.js rendering: this space is genuinely Euclidean.
 */
export class NexusWorld implements World {
  readonly info = AREAS.nexus;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private gates: Gate[] = [];
  private pos = new THREE.Vector3(0, EYE, 18);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.02;
  private bobPhase = 0;
  private stepDist = 0;
  private ringPivot = new THREE.Group();
  private stars: THREE.Points | null = null;
  readonly interactables: Interactable[] = [];
  private nearGate: Gate | null = null;
  private research?: NexusResearch;
  private ringGlow = 0;
  private echoShards: EchoShard[] = [];

  constructor(private readonly host: WorldHost) {
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 320);
    this.camera.rotation.order = 'YXZ';
  }

  async build(progress: (p: number, label: string) => void): Promise<void> {
    const scene = this.scene;
    scene.background = new THREE.Color(0x07080b);
    scene.fog = new THREE.Fog(0x07080b, 34, 168);
    progress(0.12, '铺设欧氏地面…');

    const floorTex = makeFloorTexture({ base: '#7d818a', line: 'rgba(20,22,28,0.55)', cells: 4 });
    floorTex.repeat.set(46, 46);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(230, 230),
      new THREE.MeshStandardMaterial({ map: floorTex, color: 0x8f949e, roughness: 0.86, metalness: 0.14 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    progress(0.28, '安放中央光环…');

    // central plinth + floating halo
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.9, 0.7, 64),
      new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.55, metalness: 0.45 }),
    );
    plinth.position.y = 0.35;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    scene.add(plinth);
    const terminal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.74),
      new THREE.MeshBasicMaterial({ color: 0xffce89, wireframe: true, toneMapped: false }),
    );
    terminal.position.y = 1.95;
    scene.add(terminal);
    if (this.host.campaign) this.research = new NexusResearch(scene, this.host, this.pos, this.interactables);
    this.interactables.push({
      id: 'terminal', radius: 7.2, distance: () => Math.hypot(this.pos.x, this.pos.z),
      prompt: () => this.host.taskId === 'sync' ? '启动中央终端' : this.host.taskId === 'report' ? '提交双曲测距报告' : '查阅折界日志',
      onInteract: () => {
        if (this.host.taskId === 'sync' || this.host.taskId === 'report') this.host.submit({ type: 'terminal' });
        else this.host.openLog();
      },
    });

    const haloMat = new THREE.MeshStandardMaterial({
      color: 0x2a2d35,
      metalness: 0.85,
      roughness: 0.22,
      emissive: 0xcfd6e4,
      emissiveIntensity: 0.9,
    });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.13, 20, 160), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 5.6;
    scene.add(halo);

    const halo2 = new THREE.Mesh(
      new THREE.TorusGeometry(4.9, 0.045, 12, 128),
      new THREE.MeshStandardMaterial({ color: 0x22252c, metalness: 0.8, roughness: 0.3, emissive: 0x9fb0cc, emissiveIntensity: 0.5 }),
    );
    halo2.rotation.x = Math.PI / 2 + 0.22;
    halo2.position.y = 5.6;
    scene.add(halo2);

    this.ringPivot.position.y = 5.6;
    const beadMat = new THREE.MeshBasicMaterial({ color: 0xf4f1ea, toneMapped: false });
    for (let i = 0; i < 3; i++) {
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), beadMat);
      bead.userData.phase = (i / 3) * Math.PI * 2;
      this.ringPivot.add(bead);
    }
    scene.add(this.ringPivot);

    // floor inlays
    const inlayMat = new THREE.MeshStandardMaterial({ color: 0x3c414d, metalness: 0.6, roughness: 0.4, emissive: 0x2a3242, emissiveIntensity: 0.4 });
    for (const r of [11, 19.5, 27.5]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r < 12 ? 0.085 : 0.06, 8, 160), inlayMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.03;
      scene.add(ring);
    }

    // Five dormant echo crystals around the central halo: physical progress readout of the Fold.
    progress(0.4, '唤醒沉睡的回声…');
    {
      const pedMat = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.62, metalness: 0.42 });
      const pedGeo = new THREE.CylinderGeometry(0.3, 0.46, 0.9, 8);
      const cryGeo = new THREE.OctahedronGeometry(0.42, 0);
      const beamGeo = new THREE.CylinderGeometry(0.022, 0.07, 6.4, 8, 1, true);
      const ringGeo = new THREE.TorusGeometry(0.66, 0.026, 6, 44);
      for (let k = 0; k < ECHO_DEFS.length; k++) {
        const def = ECHO_DEFS[k];
        const accent = AREAS[def.area].accent;
        const theta = -Math.PI / 2 + ((k + 0.5) * Math.PI * 2) / ECHO_DEFS.length;
        const x = Math.cos(theta) * 5.25;
        const z = Math.sin(theta) * 5.25;
        const ped = new THREE.Mesh(pedGeo, pedMat);
        ped.position.set(x, 0.45, z);
        ped.castShadow = true;
        ped.receiveShadow = true;
        scene.add(ped);
        const crystalMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.2, toneMapped: false });
        const crystal = new THREE.Mesh(cryGeo, crystalMat);
        crystal.scale.set(0.9, 1.55, 0.9);
        crystal.position.set(x, 2.05, z);
        scene.add(crystal);
        const beamMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
        const beam = new THREE.Mesh(beamGeo, beamMat);
        beam.position.set(x, 4.2, z);
        beam.visible = false;
        scene.add(beam);
        const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.14, toneMapped: false });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, 0.92, z);
        scene.add(ring);
        this.echoShards.push({ area: def.area, crystal, crystalMat, beam, beamMat, ringMat, baseY: 2.05, phase: k * 1.27 });
      }
    }

    progress(0.46, '竖立六座空间之门…');
    const concrete = new THREE.MeshStandardMaterial({ color: 0xd4d0c7, roughness: 0.9, metalness: 0.04 });
    const concreteDark = new THREE.MeshStandardMaterial({ color: 0x1b1d23, roughness: 0.68, metalness: 0.32 });
    const stripGeo = new THREE.BoxGeometry(0.1, 6.7, 0.06);
    const slabGeo = new THREE.BoxGeometry(6.6, 0.2, 2.9);
    const pillarGeo = new THREE.BoxGeometry(0.9, 7.4, 0.9);
    const lintelGeo = new THREE.BoxGeometry(6.75, 0.8, 1.1);
    const capGeo = new THREE.BoxGeometry(7.05, 0.12, 1.3);
    const thresholdGeo = new THREE.BoxGeometry(3.9, 0.045, 0.32);
    const shimmerGeo = new THREE.PlaneGeometry(4.3, 7.0);
    const plaqueGeo = new THREE.PlaneGeometry(5.2, 1.75);
    const walkGeo = new THREE.BoxGeometry(1.5, 0.035, 18.4);
    const walkMat = new THREE.MeshStandardMaterial({ color: 0xa7adb9, roughness: 0.8, metalness: 0.18 });

    const lockSign = this.host.campaign ? researchSign('锁 定    /    LOCKED', 4.35) : undefined;
    for (let k = 0; k < AREA_ORDER.length; k++) {
      const areaId = AREA_ORDER[k];
      const info = AREAS[areaId];
      const theta = -Math.PI / 2 + (k * Math.PI) / 3;
      const dir = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
      const gpos = dir.clone().multiplyScalar(GATE_RADIUS);

      // walkway strip from the inner ring to the gate
      const walk = new THREE.Mesh(walkGeo, walkMat);
      walk.position.copy(dir).multiplyScalar(18.6);
      walk.position.y = 0.02;
      walk.rotation.y = Math.atan2(dir.x, dir.z);
      walk.receiveShadow = true;
      scene.add(walk);

      const group = new THREE.Group();
      group.position.copy(gpos);
      const inward = dir.clone().negate();
      group.rotation.y = Math.atan2(inward.x, inward.z);
      scene.add(group);

      const slab = new THREE.Mesh(slabGeo, concreteDark);
      slab.position.y = 0.1;
      slab.receiveShadow = true;
      slab.castShadow = true;
      group.add(slab);

      for (const sx of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, concrete);
        pillar.position.set(sx * 2.6, 3.9, 0);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        group.add(pillar);
      }
      const lintel = new THREE.Mesh(lintelGeo, concrete);
      lintel.position.set(0, 7.95, 0);
      lintel.castShadow = true;
      group.add(lintel);
      const cap = new THREE.Mesh(capGeo, concreteDark);
      cap.position.set(0, 8.42, 0);
      group.add(cap);

      const stripMat = new THREE.MeshBasicMaterial({ color: info.accent, toneMapped: false });
      const strips: THREE.Mesh[] = [];
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const strip = new THREE.Mesh(stripGeo, stripMat);
          strip.position.set(sx * 2.6, 3.9, sz * 0.468);
          group.add(strip);
          strips.push(strip);
        }
      }
      const threshold = new THREE.Mesh(thresholdGeo, stripMat);
      threshold.position.set(0, 0.215, 0.6);
      group.add(threshold);

      const shimmerMat = new THREE.MeshBasicMaterial({
        color: info.accent,
        transparent: true,
        opacity: 0.04,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const shimmer = new THREE.Mesh(shimmerGeo, shimmerMat);
      shimmer.position.set(0, 3.95, 0);
      group.add(shimmer);

      const plaqueMat = new THREE.MeshBasicMaterial({
        map: makeLabelTexture({ index: info.index, name: info.name, cn: info.cn, accent: info.accent, sub: info.status }),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaque.position.set(0, 9.72, 0.02);
      group.add(plaque);
      const plaqueBack = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaqueBack.position.set(0, 9.72, -0.02);
      plaqueBack.rotation.y = Math.PI;
      group.add(plaqueBack);

      const pulses: THREE.Mesh[] = [];
      const pulseMat = new THREE.MeshBasicMaterial({ color: info.accent, transparent: true, opacity: 0.55, toneMapped: false });
      for (let i = 0; i < 3; i++) {
        const pulse = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.9), pulseMat);
        pulse.position.set(0, 0, 0.52);
        group.add(pulse);
        pulses.push(pulse);
      }

      const lock = lockSign?.clone();
      if (lock) {
        lock.position.set(0, 1.9, 0.1);
        group.add(lock);
      }
      this.gates.push({ area: areaId, pos: gpos, stripMat, shimmerMat, pulses, lock });
      this.interactables.push({
        id: areaId, radius: 7.2, distance: () => Math.hypot(gpos.x - this.pos.x, gpos.z - this.pos.z),
        prompt: () => {
          const reason = this.research && this.host.lockReason(areaId);
          if (reason) return `锁定 · ${info.index} ${info.cn} · ${reason}`;
          return `${this.host.isVisited(areaId) ? '重访' : '进入'} ${info.index} · ${info.name} ${info.cn} — ${info.tagline}`;
        },
        onInteract: () => {
          const reason = this.research && this.host.lockReason(areaId);
          if (reason) this.host.toast(reason);
          else this.host.gotoArea(areaId);
        },
      });
    }

    progress(0.72, '点亮穹顶…');
    // stars
    const starGeo = new THREE.BufferGeometry();
    const starPos: number[] = [];
    let seed = 1234567;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1300; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 150 + rnd() * 120;
      const y = 6 + Math.pow(rnd(), 0.7) * 190;
      starPos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xc4cbdb, size: 1.05, sizeAttenuation: true, transparent: true, opacity: 0.75, depthWrite: false, fog: false }),
    );
    scene.add(this.stars);

    const hemi = new THREE.HemisphereLight(0x9fb6ff, 0x14151b, 1.05);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.5);
    sun.position.set(26, 48, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -52;
    sun.shadow.camera.right = 52;
    sun.shadow.camera.top = 52;
    sun.shadow.camera.bottom = -52;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 140;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x6f8fd8, 0.8);
    rim.position.set(-34, 24, -30);
    scene.add(rim);
    scene.add(new THREE.AmbientLight(0x30343f, 0.55));
    progress(1, '完成');
  }

  onEnter(): void {
    /* nothing dynamic to reset */
  }

  update(dt: number, input: InputSnapshot, look: LookDelta, _actions: Actions, time: number): FrameOutput {
    this.yaw -= look.dx * 1.15;
    this.pitch -= look.dy * 1.05;
    this.pitch = Math.max(-1.15, Math.min(1.2, this.pitch));

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwd = new THREE.Vector3(-sinY, 0, -cosY);
    const right = new THREE.Vector3(cosY, 0, -sinY);
    const speed = input.run ? 8.6 : 4.4;
    const wish = new THREE.Vector3().addScaledVector(fwd, input.forward).addScaledVector(right, input.strafe);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);
    const k = 1 - Math.exp(-dt * 9);
    this.vel.lerp(wish, k);
    this.pos.addScaledVector(this.vel, dt);
    this.research?.update(this.pos, dt);

    // collisions: circular hall boundary + central plinth
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > HALL_RADIUS) {
      this.pos.x *= HALL_RADIUS / r;
      this.pos.z *= HALL_RADIUS / r;
    }
    if (r < 3.7 && r > 1e-4) {
      this.pos.x *= 3.7 / Math.max(r, 1e-4);
      this.pos.z *= 3.7 / Math.max(r, 1e-4);
    }

    const speedNow = Math.hypot(this.vel.x, this.vel.z);
    this.bobPhase += dt * speedNow * 1.75;
    if (speedNow > 0.4) {
      this.stepDist += speedNow * dt;
      if (this.stepDist > (input.run ? 2.9 : 2.2)) {
        this.stepDist = 0;
        this.host.footstep(Math.min(1, 0.55 + speedNow / 14));
      }
    }
    const bob = Math.sin(this.bobPhase) * 0.028 * Math.min(1, speedNow / 4.2);
    this.camera.position.set(this.pos.x, EYE + bob, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    // halo animation
    this.ringPivot.rotation.y = time * 0.35;
    for (const child of this.ringPivot.children) {
      const ph = child.userData.phase as number;
      const a = ph + time * 0.35;
      child.position.set(Math.cos(a) * 6.6, 0, Math.sin(a) * 6.6);
    }

    // echo crystals: restored = lit with a vertical beam; active = pulsing; dormant = dim
    for (const shard of this.echoShards) {
      const done = this.host.echoDone(shard.area);
      const active = this.host.campaign && this.host.echoActive(shard.area);
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.9 + shard.phase);
      shard.crystal.rotation.y = shard.phase + time * (done ? 0.6 : 0.22);
      shard.crystal.position.y = shard.baseY + Math.sin(time * 1.15 + shard.phase) * 0.11;
      shard.crystal.scale.set(
        done ? 0.95 + 0.05 * pulse : active ? 0.86 + 0.06 * pulse : 0.72,
        (done ? 1.6 + 0.08 * pulse : active ? 1.42 + 0.1 * pulse : 1.15),
        done ? 0.95 + 0.05 * pulse : active ? 0.86 + 0.06 * pulse : 0.72,
      );
      shard.crystalMat.opacity = done ? 0.96 : active ? 0.45 + 0.35 * pulse : 0.15;
      shard.beam.visible = done;
      shard.beamMat.opacity = done ? 0.34 + 0.16 * pulse : 0;
      shard.ringMat.opacity = done ? 0.72 + 0.2 * pulse : active ? 0.28 + 0.3 * pulse : 0.1;
    }

    // gates: distance, visuals, prompt
    let nearest: Gate | null = null;
    let nearestRec = Infinity;
    for (const g of this.gates) {
      const d = Math.hypot(g.pos.x - this.pos.x, g.pos.z - this.pos.z);
      if (d < nearestRec) {
        nearestRec = d;
        nearest = g;
      }
      const locked = !!g.lock && !!this.host.lockReason(g.area);
      if (g.lock) g.lock.visible = locked;
      if (locked) {
        g.shimmerMat.opacity = 0;
        g.stripMat.color.setHex(0x434954);
        for (const pulse of g.pulses) pulse.visible = false;
        continue;
      }
      const visited = this.host.isVisited(g.area);
      g.shimmerMat.opacity = visited ? 0.085 : 0.035 + 0.015 * Math.sin(time * 1.3 + g.pos.x);
      const col = new THREE.Color(AREAS[g.area].accent);
      if (!visited) col.multiplyScalar(0.62);
      g.stripMat.color.copy(col);
      for (let i = 0; i < g.pulses.length; i++) {
        const a = (time * 0.22 + i / g.pulses.length + g.pos.x * 0.01) % 1;
        const p = g.pulses[i];
        p.visible = true;
        p.position.y = 7.3 - a * 6.8;
        (p.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.sin(a * Math.PI);
      }
    }
    this.nearGate = nearest && nearestRec < 7.2 ? nearest : null;

    // discovery: central halo
    const rc = Math.hypot(this.pos.x, this.pos.z);
    if (rc < 10.5) {
      if (this.ringGlow === 0) this.ringGlow = 1;
      this.host.discover('nexus-halo', '枢纽 · 中央光环：五枚回声晶柱围绕光环沉睡');
    }

    const visitedCount = AREA_ORDER.filter((a) => this.host.isVisited(a)).length;
    const observation: ObservationData = {
      areaName: 'THE NEXUS · 枢纽',
      geometryLabel: this.info.geometryLabel,
      status: this.info.status,
      curvature: 'K = 0（平坦）',
      model: this.info.model,
      formula: '欧氏度量：ds² = dx² + dy² + dz²\n测地线：直线段  γ(t) = p + t·v\n绕任意闭路平行移动：向量不变（和乐 = 0）',
      fields: [
        { label: '坐标', value: `x ${this.pos.x.toFixed(2)}  y ${EYE.toFixed(2)}  z ${this.pos.z.toFixed(2)}  (m)`, mono: true },
        { label: '朝向', value: `yaw ${((this.yaw * 180) / Math.PI).toFixed(1)}°  pitch ${((this.pitch * 180) / Math.PI).toFixed(1)}°`, mono: true },
        { label: '测地线', value: '直线（欧氏测地线）· 长度 = 两点间欧氏距离' },
        { label: '当前目标', value: '最近的空间之门（观测模式显示直线连接）' },
        { label: '折界回声', value: this.host.campaign ? `${this.host.echoCount()} / ${this.host.echoTotal()} 已归位 · 光环外的五根晶柱逐一点亮` : '自由探索模式：回声处于沉睡状态' },
        { label: '已到访空间', value: `${visitedCount} / 6` },
      ],
      target: nearest
        ? {
            name: `${AREAS[nearest.area].index} · ${AREAS[nearest.area].name} ${AREAS[nearest.area].cn}`,
            distance: `${nearestRec.toFixed(2)} m`,
            note: '欧氏直线距离（测地线长度）',
          }
        : null,
    };

    return { observation, prompt: null };
  }

  capturePose(): PlayerPose {
    return { position: this.pos.toArray(), yaw: this.yaw, pitch: this.pitch };
  }

  restorePose(pose: PlayerPose): void {
    const [east, height, south] = pose.position;
    if (height !== EYE || Math.hypot(east, south) > HALL_RADIUS + 0.01) return;
    this.pos.set(east, EYE, south);
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
  }

  debugPose(): Record<string, number | string> {
    return { area: 'nexus', x: this.pos.x, z: this.pos.z, yaw: this.yaw, pitch: this.pitch, near: this.nearGate?.area ?? 'none' };
  }

  debugSetLook(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  debugTeleport(x: number, z: number): void {
    this.pos.set(x, EYE, z);
    this.vel.set(0, 0, 0);
  }

  dispose(): void {
    disposeScene(this.scene);
    this.scene.clear();
    this.echoShards = [];
  }
}
