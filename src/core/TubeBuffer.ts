import * as THREE from 'three';
import { cross3, sub3, type Vec3 } from '../geometry/linalg';

/**
 * A tube mesh with FIXED topology whose vertex positions can be rewritten every frame:
 * no BufferGeometry allocation and no GPU buffer re-creation per frame.
 *
 * Ring placement matches MeshBuilder.tube: at ring i the frame is built from the tangent
 * (pNext − pPrev) and a reference axis; `sides` vertices are written per ring.
 * A ring marked null is collapsed onto the previous valid ring centre with radius 0
 * (degenerate quads, invisible), so the caller never has to rebuild topology when a
 * clipped part of the path appears or disappears.
 */
export class TubeBuffer {
  readonly geometry: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly attribute: THREE.BufferAttribute;
  private readonly maxRings: number;
  private readonly sides: number;

  constructor(maxRings: number, sides: number) {
    this.maxRings = maxRings;
    this.sides = sides;
    this.positions = new Float32Array(maxRings * sides * 3);
    const idx: number[] = [];
    for (let i = 0; i < maxRings - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        const a = i * sides + k;
        const b = i * sides + k2;
        const c = (i + 1) * sides + k2;
        const d = (i + 1) * sides + k;
        idx.push(a, b, c, a, c, d);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.attribute = new THREE.BufferAttribute(this.positions, 3);
    this.attribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.attribute);
    this.geometry.setIndex(idx);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e4);
  }

  /**
   * Rewrite all ring positions.
   * @param points exactly `maxRings` entries; null = invalid ring.
   * @param radiusAt radius for a valid ring (intrinsic / chart units of the caller).
   * @returns number of valid rings written.
   */
  update(points: (Vec3 | null)[], radiusAt: (i: number, p: Vec3) => number): number {
    const n = this.maxRings;
    const ok = new Uint8Array(n);
    let valid = 0;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      if (p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])) {
        ok[i] = 1;
        valid++;
      }
    }
    if (valid === 0) {
      this.positions.fill(0);
      this.attribute.needsUpdate = true;
      return 0;
    }
    // carry the last valid centre across invalid rings
    let carry: Vec3 = [0, 0, 0];
    let prevValid = -1;
    let nextCursor = 0;
    // frame state carried across degenerate rings (coincident neighbours give no tangent)
    let tPrev: Vec3 = [0, 0, 1];
    let n1Prev: Vec3 = [1, 0, 0];
    for (let i = 0; i < n; i++) {
      const base = i * this.sides * 3;
      if (!ok[i]) {
        // collapse onto `carry` (or zeros before the first valid ring)
        for (let k = 0; k < this.sides; k++) {
          this.positions[base + k * 3] = carry[0];
          this.positions[base + k * 3 + 1] = carry[1];
          this.positions[base + k * 3 + 2] = carry[2];
        }
        continue;
      }
      const p = points[i] as Vec3;
      carry = p;
      // neighbours: previous valid ring (or itself) / next valid ring (or itself)
      if (nextCursor < i + 1) nextCursor = i + 1;
      while (nextCursor < n && !ok[nextCursor]) nextCursor++;
      const pPrev = prevValid >= 0 ? (points[prevValid] as Vec3) : p;
      const pNext = nextCursor < n ? (points[nextCursor] as Vec3) : p;
      prevValid = i;
      const dv = sub3(pNext, pPrev);
      const dl = Math.hypot(dv[0], dv[1], dv[2]);
      let t: Vec3;
      let n1: Vec3;
      if (Number.isFinite(dl) && dl > 1e-9) {
        t = [dv[0] / dl, dv[1] / dl, dv[2] / dl];
        const ref: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const c1 = cross3(t, ref);
        const l1 = Math.hypot(c1[0], c1[1], c1[2]);
        if (l1 > 1e-9) {
          n1 = [c1[0] / l1, c1[1] / l1, c1[2] / l1];
        } else {
          n1 = n1Prev;
        }
      } else {
        // coincident neighbours (e.g. the saturated far end of a geodesic in the Poincaré chart):
        // keep the previous frame instead of producing a zero/NaN normal
        t = tPrev;
        n1 = n1Prev;
      }
      const n2 = cross3(t, n1);
      tPrev = t;
      n1Prev = n1;
      let r = radiusAt(i, p);
      if (!Number.isFinite(r) || r < 0) r = 0;
      for (let k = 0; k < this.sides; k++) {
        const ang = (2 * Math.PI * k) / this.sides;
        const cx = Math.cos(ang) * r;
        const sy = Math.sin(ang) * r;
        this.positions[base + k * 3] = p[0] + n1[0] * cx + n2[0] * sy;
        this.positions[base + k * 3 + 1] = p[1] + n1[1] * cx + n2[1] * sy;
        this.positions[base + k * 3 + 2] = p[2] + n1[2] * cx + n2[2] * sy;
      }
    }
    this.attribute.needsUpdate = true;
    return valid;
  }
}
