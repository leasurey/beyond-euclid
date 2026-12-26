import * as THREE from 'three';
import type { Interactable } from '../game/types';
import { HyperbolicSpace } from '../geometry/HyperbolicSpace';
import { AREAS, AREA_ORDER } from './areas';
import type { WorldHost } from './World';

const AMBER = 0xffc678;
const ENTRY = 21;
const SCREEN = 13.8;

/** Horizontal, high contrast signage, legible from the south entrance. */
export function researchSign(label: string, width: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 140;
  const g = c.getContext('2d')!;
  g.fillStyle = '#101720';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffc678';
  g.fillRect(0, 0, c.width, 5);
  g.font = 'bold 68px "Microsoft YaHei", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 512, 73, 975);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, width * c.height / c.width),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }),
  );
}

/** The foyer occupies the south walkway until the player powers its projector. */
export class NexusResearch {
  private readonly room = new THREE.Group();
  private readonly aperture = new THREE.Group();
  private readonly screen = new THREE.Group();
  private readonly h = new HyperbolicSpace();
  private readonly route: THREE.Mesh;
  private readonly map: THREE.CanvasTexture;
  private lastTask: string | undefined;
  private elapsed = 0;

  constructor(scene: THREE.Scene, private readonly host: WorldHost, pos: THREE.Vector3, items: Interactable[]) {
    if (host.taskId === 'foyer') {
      pos.z = ENTRY;
      this.buildFoyer();
      scene.add(this.room);
      items.push({
        id: 'foyer', radius: 4.6,
        distance: () => Math.hypot(pos.x, pos.z - SCREEN),
        enabled: () => host.taskId === 'foyer',
        prompt: () => '启动前厅控制台 · 双曲光门',
        onInteract: () => host.submit({ type: 'foyer' }),
      });
    } else {
      // Saved progress, rather than an animation timer in the pose, controls the door.
      this.room.visible = false;
    }

    this.route = this.buildRoute();
    scene.add(this.route);
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 424;
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.map, toneMapped: false }));
    board.position.set(0, 3.37, 0);
    board.scale.set(3.8, 1.57, 1);
    scene.add(board);
  }

  private buildFoyer(): void {
    const dark = new THREE.MeshStandardMaterial({ color: 0x232a34, metalness: 0.42, roughness: 0.55 });
    const trim = new THREE.MeshBasicMaterial({ color: AMBER, toneMapped: false });
    const box = new THREE.BoxGeometry();
    const panel = (parent: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(box, mat);
      mesh.scale.set(w, h, d);
      mesh.position.set(x, y, z);
      parent.add(mesh);
    };
    this.screen.position.z = SCREEN;
    this.room.add(this.screen);
    const length = ENTRY + 2 - SCREEN;
    for (const sign of [-1, 1]) {
      panel(this.room, dark, sign * 3.36, 2.5, SCREEN + length / 2, 0.3, 5, length);
      for (const y of [0.22, 4.75]) {
        panel(this.room, trim, sign * 3.19, y, SCREEN + length / 2, 0.04, 0.035, length);
      }
      panel(this.room, trim, sign * 0.92, 0.07, SCREEN + length / 2, 0.05, 0.02, length);
    }
    panel(this.room, dark, 0, 5, SCREEN + length / 2, 6.8, 0.2, length);
    panel(this.room, dark, 0, 2.5, SCREEN + length, 6.8, 5, 0.2);
    panel(this.screen, dark, 0, 2.5, 0, 6.4, 5, 0.18);
    const instruction = researchSign(this.host.touch ? '左摇杆前进   右侧滑动转向' : 'WASD 移动    鼠标转向    E 交互', 5.7);
    instruction.position.set(0, 4.12, 0.13);
    this.screen.add(instruction);
    panel(this.screen, dark, 0, 0.49, 0.63, 1.85, 0.98, 1.1);
    panel(this.screen, trim, 0, 0.96, 0.63, 1.88, 0.05, 1.14);
    this.aperture.position.set(0, 2.27, 0.19);
    this.screen.add(this.aperture);
    this.aperture.add(new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.04, 8, 96), trim));
    const arc = new THREE.TorusGeometry(1.24, 0.014, 6, 48, Math.PI * 0.84);
    for (const angle of [0, Math.PI]) {
      const mark = new THREE.Mesh(arc, trim);
      mark.rotation.z = angle;
      this.aperture.add(mark);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 8), trim);
    core.position.set(0, 2.27, 0.2);
    this.screen.add(core);
  }

  /** Floor chevrons mark a walkable path around the raised plinth and on to gate 01. */
  private buildRoute(): THREE.Mesh {
    const path = new THREE.CatmullRomCurve3([
      [0, 7], [3.1, 4.5], [4.8, 0], [3.1, -4.5], [0, -8], [0, -15], [0, -26],
    ].map(([x, z]) => new THREE.Vector3(x, 0.14, z)));
    const vertices: number[] = [];
    for (let i = 1; i <= 23; i++) {
      const p = path.getPointAt(i / 23);
      const v = path.getTangentAt(i / 23);
      for (const side of [-1, 1]) {
        vertices.push(p.x, p.y, p.z, p.x - v.z * 0.52 * side, p.y, p.z + v.x * 0.52 * side,
          p.x + v.x * 0.42, p.y, p.z + v.z * 0.42);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: AMBER, toneMapped: false, side: THREE.DoubleSide }));
  }

  /** The board is a north-up schematic. Redraw only on a task change. */
  private drawMap(task: string): void {
    const g = (this.map.image as HTMLCanvasElement).getContext('2d')!;
    g.fillStyle = '#101720';
    g.fillRect(0, 0, 1024, 424);
    g.fillStyle = '#ffc678';
    g.fillRect(0, 0, 8, 424);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 47px Consolas, monospace';
    AREA_ORDER.forEach((area, i) => {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const color = this.host.lockReason(area) ? '#88919f' : AREAS[area].accent;
      g.strokeStyle = color;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(212, 212);
      g.lineTo(212 + 108 * Math.cos(a), 212 + 108 * Math.sin(a));
      g.stroke();
      g.fillStyle = color;
      g.fillText(AREAS[area].index, 212 + 155 * Math.cos(a), 212 + 155 * Math.sin(a));
    });
    g.fillStyle = '#f6f6fa';
    g.beginPath();
    g.arc(212, 212, 17, 0, Math.PI * 2);
    g.fill();
    g.textAlign = 'left';
    g.font = '42px "Microsoft YaHei", sans-serif';
    g.fillText('中央枢纽   /   NEXUS', 430, 78);
    g.fillStyle = '#ffc678';
    g.font = 'bold 58px "Microsoft YaHei", sans-serif';
    const done = task === 'report' || !task;
    const progress = done ? 3 : task === 'calibrate' ? 2 : task === 'bridge' ? 1 : 0;
    this.route.visible = !done && task !== 'sync' && task !== 'foyer';
    g.fillText(`双曲测距   ${progress} / 3`, 430, 189);
    g.fillStyle = '#f6f6fa';
    g.font = '47px "Microsoft YaHei", sans-serif';
    const next = this.route.visible ? '沿金色箭头去 01 门' : !task ? '报告已归档' : done ? '提交测距报告' : '启动研究终端';
    g.fillText(next, 430, 319);
    this.map.needsUpdate = true;
  }

  update(pos: THREE.Vector3, dt: number): void {
    const task = this.host.taskId ?? '';
    if (this.lastTask !== task) {
      this.drawMap(task);
      this.lastTask = task;
    }
    if (!this.room.visible) return;
    if (task !== 'foyer') {
      this.elapsed += dt;
      // The screen shows an intrinsic unit ring moving away along an H³ geodesic.
      // Its radius in the Poincaré chart shrinks even though its physical size is fixed.
      const centre = this.h.exp(this.h.origin(), [0, 1, 0, 0], Math.min(6, 6 * this.elapsed));
      const top = this.h.exp(centre, [0, 0, 1, 0], 1);
      const initial = this.h.exp(this.h.origin(), [0, 0, 1, 0], 1);
      this.aperture.scale.setScalar(this.h.project(top)[1] / this.h.project(initial)[1]);
      this.screen.position.y = 5.3 * THREE.MathUtils.smoothstep(this.elapsed, 1, 1.45);
      if (this.elapsed >= 1.45) {
        this.room.visible = false;
        return;
      }
    }
    pos.x = THREE.MathUtils.clamp(pos.x, -2.7, 2.7);
    pos.z = THREE.MathUtils.clamp(pos.z, SCREEN + 2.4, ENTRY + 1);
  }
}
