import { dot4, mdot, type Vec4 } from '../geometry/linalg';

export function readFrame(values: unknown, hyperbolic: boolean): [Vec4, Vec4, Vec4, Vec4] | null {
  if (!Array.isArray(values) || values.length !== 16 || !values.every(Number.isFinite)) return null;
  const axes = [0, 4, 8, 12].map((start) => values.slice(start, start + 4) as Vec4);
  const product = hyperbolic ? mdot : dot4;
  if (hyperbolic && axes[0][0] < 1 - 1e-6) return null;
  for (const [index, axis] of axes.entries()) {
    for (const [other, vector] of axes.entries()) {
      const expected = other !== index ? 0 : hyperbolic && index === 0 ? -1 : 1;
      const scale = hyperbolic ? Math.abs(axis[0] * vector[0]) : 0;
      if (!(Math.abs(product(axis, vector) - expected) < 1e-5 + 1e-12 * scale)) return null;
    }
  }
  return [axes[0], axes[1], axes[2], axes[3]];
}
