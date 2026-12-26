import type { Vec3 } from './linalg';

/**
 * Unified abstraction for the three metric geometries used by the engine.
 *
 * The four layers of the project are deliberately kept separate (see docs/MATH.md):
 *   1. metric geometry  -> distance / move / geodesic / parallelTransport
 *   2. differential geometry -> curvature, geodesics, tangent spaces
 *   3. topology         -> src/topology/TopologySpace.ts (room graph, gluings)
 *   4. projection       -> project() below (model chart) + the GPU view isometry
 *
 * A generic parameter P is a point of the model (metric space); T is a tangent
 * vector living in the tangent space at a point. Neither is a Three.js Vector3:
 * rendering coordinates are produced separately by `project` and `chartPoint`.
 */
export interface Geodesic<P, T> {
  readonly start: P;
  readonly end: P;
  /** Geodesic length between start and end (in world length units). */
  readonly length: number;
  /** Unit tangent vector at `start` pointing towards `end`. */
  readonly startTangent: T;
  /** Point at arc length s (clamped to [0, length]). */
  at(s: number): P;
  /** Unit tangent at arc length s. */
  tangentAt(s: number): T;
}

export interface GeometrySpace<P, T> {
  /** Machine-readable geometry type, e.g. 'euclidean' | 'spherical' | 'hyperbolic'. */
  readonly type: string;
  /** Sectional curvature K (0 for Euclidean, +1/R^2 for S^3, -1/R^2 for H^3). */
  readonly curvature: number;
  /** Curvature radius R in world length units (Infinity for Euclidean). */
  readonly radius: number;
  /** Hyperbolic distance / spherical arc length / Euclidean distance. */
  distance(a: P, b: P): number;
  /** Move from `position` along the unit tangent `direction` by metric length `distance`. */
  move(position: P, direction: T, distance: number): P;
  /** The unique geodesic from `start` to `end`. */
  geodesic(start: P, end: P): Geodesic<P, T>;
  /** Parallel transport of `vector` along the complete geodesic (from start to end). */
  parallelTransport(vector: T, path: Geodesic<P, T>): T;
  /** Chart coordinate used for display/rendering (ball or stereographic chart). */
  project(point: P): Vec3;
  /** Is `p` a valid point of the model manifold? */
  isValid(p: P): boolean;
  /** Short human readable description of the model. */
  describe(): string;
}

/** Identification of an area in which geometry is actually simulated. */
export type GeometryKind = 'euclidean' | 'spherical' | 'hyperbolic' | 'topological' | 'four-dimensional' | 'experimental';
