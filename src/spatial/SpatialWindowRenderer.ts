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
  private biased = 0;
  private clippedCopies = 0;

  /** Number of clipped copies registered (diagnostics / tests). */
  get count(): number {
    return this.clippedCopies;
  }

  /** Number of depth-biased (polygonOffset) copies registered (diagnostics). */
  get biasCount(): number {
    return this.biased;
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
   * Clip a cloned copy (already placed in the current room chart) to the visibility pyramid(s)
   * of the opening(s) it is seen through. Pass one window for a depth-2 copy, or the whole
   * chain of ancestor windows for deeper copies (their fragments must satisfy every pyramid).
   * Materials are cloned per copy so the clipping never leaks to other copies.
   */
  addClippedCopy(root: THREE.Object3D, windows: SpatialWindow | SpatialWindow[], id: number): void {
    const list = Array.isArray(windows) ? windows : [windows];
    this.clippedCopies++;
    const planes: THREE.Plane[] = [];
    for (const window of list) {
      const set = createAperturePlanes();
      this.copies.push({ window, planes: set });
      for (const p of set) planes.push(p);
    }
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
    // deeper copies also sit behind depth-1 geometry on shared boundary planes
    copy.polygonOffset = true;
    copy.polygonOffsetFactor = 3;
    copy.polygonOffsetUnits = 6;
    copy.needsUpdate = true;
    this.materials.set(key, copy);
    return copy;
  }

  /**
   * Push a depth-1 copy slightly back in the depth buffer with polygonOffset. In the glued
   * rooms the neighbour copy's wall / door-frame / glow boxes share boundary planes with the
   * current room's own boxes; without a bias the two coincident surfaces alternate in the
   * depth buffer and the door frames flicker. The current room's surfaces (no offset) win.
   */
  addBiasedCopy(root: THREE.Object3D, depth: number): void {
    this.biased++;
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const biased = mats.map((m) => this.biasedMaterial(m, depth));
      mesh.material = Array.isArray(mesh.material) ? biased : biased[0];
    });
  }

  private biasedMaterial(source: THREE.Material, depth: number): THREE.Material {
    const key = `${source.uuid}:b${depth}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const copy = source.clone();
    copy.polygonOffset = true;
    // Factor + units both matter: factor scales with slope, units give a constant depth-buffer
    // nudge. Frame/wall boxes share large coplanar faces, so bias them decisively away from
    // the current room's un-biased surfaces.
    copy.polygonOffsetFactor = 2 + depth * 2;
    copy.polygonOffsetUnits = 4 + depth * 4;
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
    this.biased = 0;
    this.clippedCopies = 0;
  }
}
