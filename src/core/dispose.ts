import * as THREE from 'three';

/** Dispose geometries, materials and textures below a scene root. */
export function disposeScene(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    if (!mat) return;
    const mats = Array.isArray(mat) ? mat : [mat];
    for (const m of mats) {
      for (const key of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'alphaMap'] as const) {
        const tex = (m as unknown as Record<string, THREE.Texture | null | undefined>)[key];
        if (tex && typeof tex.dispose === 'function') textures.add(tex);
      }
      m.dispose();
    }
  });
  for (const t of textures) t.dispose();
}
