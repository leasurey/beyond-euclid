import * as THREE from 'three';

/**
 * GPU isometry rendering for genuinely curved spaces.
 *
 * Every vertex of a curved-space world is stored in a FIXED chart:
 *   - hyperbolic: Poincaré ball coordinates of the world chart (|p| < 1)
 *   - spherical : stereographic chart coordinates of S^3 (from the world south pole)
 *
 * Each frame the observer's isometry (Lorentz 4x4 for H^3, SO(4) 4x4 for S^3)
 * is uploaded as `uView`. The vertex shader lifts the chart point to the model
 * manifold, applies the isometry and re-projects to the observer's chart
 * (observer at origin, looking along -z). No Three.js camera motion is involved:
 * the camera stays fixed at the origin and the whole space moves isometrically.
 *
 * Depth cues: hyperbolic/spherical distance to the eye (= 2 atanh |u| resp.
 * 2 atan |u| of the view-chart coordinate) feeds the standard fog pipeline.
 * Normals: flat shading is enabled, so Three.js derives view-space normals from
 * screen-space derivatives of the view position (exact at every scale).
 */
export type CurvedChart = 'hyperbolic' | 'spherical';

export interface SpaceUniforms {
  chart: CurvedChart;
  uView: { value: THREE.Matrix4 };
}

export function createSpaceUniforms(chart: CurvedChart): SpaceUniforms {
  return { chart, uView: { value: new THREE.Matrix4() } };
}

const HYPERBOLIC_GLSL = /* glsl */ `
uniform mat4 uView;
vec3 spaceTransform(vec3 p) {
  float r2 = dot(p, p);
  float denom = max(1.0 - r2, 1e-7);
  vec4 h = vec4((1.0 + r2) / denom, (2.0 * p) / denom);
  vec4 v = uView * h;
  return v.yzw / max(v.x + 1.0, 1e-5);
}
float spaceDepth(vec3 p) {
  return 2.0 * atanh(min(length(p), 0.9998));
}
`;

const SPHERICAL_GLSL = /* glsl */ `
uniform mat4 uView;
vec3 spaceTransform(vec3 p) {
  float r2 = dot(p, p);
  float den = 1.0 + r2;
  vec4 q = vec4((2.0 * p) / den, (1.0 - r2) / den);
  vec4 v = uView * q;
  return v.xyz / max(1.0 + v.w, 1e-4);
}
float spaceDepth(vec3 p) {
  return 2.0 * atan(min(length(p), 200.0));
}
`;

function patchVertexShader(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: SpaceUniforms): void {
  shader.uniforms.uView = uniforms.uView;
  const glsl = uniforms.chart === 'hyperbolic' ? HYPERBOLIC_GLSL : SPHERICAL_GLSL;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${glsl}`)
    .replace('#include <begin_vertex>', 'vec3 transformed = spaceTransform(position);')
    .replace(
      '#include <project_vertex>',
      'vec4 mvPosition = vec4( transformed, 1.0 );\n\tgl_Position = projectionMatrix * mvPosition;',
    )
    .replace('#include <fog_vertex>', 'vFogDepth = spaceDepth(transformed);');
}

/** MeshStandardMaterial living in a curved-space chart. */
export function createSpaceStandardMaterial(
  uniforms: SpaceUniforms,
  params: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    flatShading: true,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.15,
    ...params,
  });
  material.onBeforeCompile = (shader) => patchVertexShader(shader, uniforms);
  material.customProgramCacheKey = () => `space-standard-${uniforms.chart}`;
  return material;
}

/** Unlit (emissive-like) material living in a curved-space chart. */
export function createSpaceBasicMaterial(
  uniforms: SpaceUniforms,
  params: THREE.MeshBasicMaterialParameters = {},
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, ...params });
  material.onBeforeCompile = (shader) => patchVertexShader(shader, uniforms);
  material.customProgramCacheKey = () => `space-basic-${uniforms.chart}`;
  return material;
}

/** Copy a column-major 16-number matrix into the shared uniform. */
export function setSpaceView(uniforms: SpaceUniforms, columnMajor: number[]): void {
  const e = uniforms.uView.value.elements;
  for (let i = 0; i < 16; i++) e[i] = columnMajor[i];
}
