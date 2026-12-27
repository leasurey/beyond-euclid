import * as THREE from 'three';
import type { Vec3 } from '../geometry/linalg';
import { createAperturePlanes, updateAperturePlanes } from './SpatialVisibility';
import type { SpatialWindow } from './SpatialWindow';

/**
 * Clips each deeper static room copy to the visibility pyramid of the window it is seen
 * through, and refreshes those pyramids every frame from the eye position.
 *
 * The renderer owns only material-level clipping state: room geometry, transforms and the
 * mathematical mapping (SpatialMapping) are never modified.
 */
export class SpatialWindowRenderer {
  private readonly copies: { window: SpatialWindow; planes: THREE.Plane[] }[] = [];
  private readonly materials = new Map<string, THREE.Material>();

  /** Number of clipped copies registered (diagnostics / tests). */
  get count(): number {
    return this.copies.length;
  }

  /** Whether every registered plane currently has a finite unit normal (diagnostics). */
  clipsValid(): boolean {
    for (const c of this.copies) {
      for (const p of c.planes) {
        const l = Math.hypot(p.normal.x, p.normal.y, p.normal.z);
        if (!Number.isFinite(l) || Math.abs(l - 1) > 1e-3 || !Number.isFinite(p.constant)) return false;
      }
    }
    return true;
  }

  /**
   * Clip a cloned copy (already placed in the current room chart) to the pyramid through
   * `window`. Materials are cloned per copy so the clipping never leaks to other copies.
   */
  addClippedCopy(root: THREE.Object3D, window: SpatialWindow, id: number): void {
    const planes = createAperturePlanes();
    this.copies.push({ window, planes });
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clipped = mats.map((m) => this.clippedMaterial(m, planes, id));
      mesh.material = Array.isArray(mesh.material) ? clipped : clipped[0];
    });
  }

  private clippedMaterial(source: THREE.Material, planes: THREE.Plane[], id: number): THREE.Material {
    const key = `${source.uuid}:${id}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const copy = source.clone();
    copy.clippingPlanes = planes;
    copy.clipIntersection = false;
    copy.clipShadows = false;
    copy.needsUpdate = true;
    this.materials.set(key, copy);
    return copy;
  }

  /** Recompute every pyramid from the current eye position (room chart coordinates). */
  update(eye: Vec3): void {
    for (const c of this.copies) updateAperturePlanes(eye, c.window, c.planes);
  }

  clear(): void {
    this.copies.length = 0;
    this.materials.clear();
  }
}
