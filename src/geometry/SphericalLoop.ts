import { add4, clamp, dot4, len4, norm4, scale4, sub4, type Vec4 } from './linalg';

const TWO_PI = 2 * Math.PI;

/**
 * Geometry-layer validator for a closed geodesic pass on the unit 3-sphere S^3 (R = 1).
 *
 * A walk counts as one closed geodesic pass only when the measured path satisfies all of:
 *   1. it stays on ONE great circle — the plane span{b, d} fixed when the pass starts
 *      (max angular deviation <= DEV_MAX);
 *   2. it accumulates a net signed angle Theta of one full turn, |Theta| = 2 pi (± ANG_TOL);
 *   3. it is essentially monotone along that circle: total angular travel − |Theta| <= BACKTRACK_TOL;
 *   4. it returns to the starting point of the pass: spherical distance(p, b) <= CLOSE_TOL;
 *   5. the forward frame arrives aligned with the circle: <f, t(Theta)> >= ALIGN_MIN.
 *
 * Position "near the spawn" is only one of five conditions; a walk that merely comes
 * back to the neighbourhood of the start, or that wanders back and forth, does not count.
 * Everything is computed from the actual integrated steps (pPrev -> pNow, unit forward f).
 */
export class SphericalLoopTracker {
  /** Max deviation from the fixed great-circle plane before the pass is restarted. */
  static readonly DEV_MAX = 0.02; // rad ≈ 1.15°
  /** | |Theta| − 2π | tolerance. */
  static readonly ANG_TOL = 0.15; // rad ≈ 8.6°
  /** Extra total travel allowed on top of the net turn (back-and-forth slack). */
  static readonly BACKTRACK_TOL = 0.35; // rad ≈ 20°
  /** Distance to the starting point of the pass at the moment of closure. */
  static readonly CLOSE_TOL = 0.15; // rad ≈ 8.6°
  /** cos of the angle between the transported forward vector and the circle tangent at arrival. */
  static readonly ALIGN_MIN = 0.995;
  /** A single step larger than this (teleport / long frame hitch) restarts the pass. */
  static readonly MAX_STEP = 0.5; // rad ≈ 28.6°

  private active = false;
  private b: Vec4 = [1, 0, 0, 0];
  private d: Vec4 = [0, 1, 0, 0];
  private phiPrev = 0;
  private net = 0;
  private total = 0;
  private dev = 0;
  private closedFlag = false;

  get closed(): boolean {
    return this.closedFlag;
  }
  /** Net signed turn of the current pass, in turns (1.0 = one full great circle). */
  get progress(): number {
    return Math.abs(this.net) / TWO_PI;
  }
  get netAngle(): number {
    return this.net;
  }
  get totalAngle(): number {
    return this.total;
  }
  get deviation(): number {
    return this.dev;
  }
  get started(): boolean {
    return this.active;
  }

  snapshot(): number[] {
    return this.active ? [...this.b, ...this.d, this.net, this.total, this.dev] : [];
  }

  restore(snapshot: number[], point: Vec4): boolean {
    this.reset();
    if (snapshot.length !== 11 || !snapshot.every(Number.isFinite)) return false;
    const base = snapshot.slice(0, 4) as Vec4;
    const direction = snapshot.slice(4, 8) as Vec4;
    const [net, total, deviation] = snapshot.slice(8);
    if (Math.abs(len4(base) - 1) > 1e-6 || Math.abs(len4(direction) - 1) > 1e-6 || Math.abs(dot4(base, direction)) > 1e-6) return false;
    if (total < Math.abs(net) - 1e-7 || deviation < 0 || deviation > SphericalLoopTracker.DEV_MAX) return false;
    const angle = Math.atan2(dot4(point, direction), dot4(point, base));
    if (Math.cos(angle - net) < 1 - 1e-8) return false;
    this.b = base;
    this.d = direction;
    if (this.deviationOf(point) > deviation + 1e-6) return false;
    this.active = true;
    this.phiPrev = angle;
    this.net = net;
    this.total = total;
    this.dev = deviation;
    return true;
  }

  reset(): void {
    this.active = false;
    this.closedFlag = false;
    this.net = 0;
    this.total = 0;
    this.dev = 0;
    this.phiPrev = 0;
  }

  private activate(p: Vec4, f: Vec4): void {
    this.b = norm4(p);
    const tangential = sub4(f, scale4(this.b, dot4(f, this.b)));
    const l = len4(tangential);
    if (!(l > 1e-9)) {
      this.active = false;
      return;
    }
    this.d = scale4(tangential, 1 / l);
    this.phiPrev = 0;
    this.net = 0;
    this.total = 0;
    this.dev = 0;
    this.active = true;
  }

  /** Angular distance of p from the great-circle plane span{b, d}. */
  private deviationOf(p: Vec4): number {
    const pb = dot4(p, this.b);
    const pd = dot4(p, this.d);
    const perp = sub4(sub4(p, scale4(this.b, pb)), scale4(this.d, pd));
    return Math.asin(clamp(len4(perp), 0, 1));
  }

  /** Unit tangent of the great circle at signed angle theta from b (increasing-theta direction). */
  private tangentAt(theta: number): Vec4 {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return add4(scale4(this.b, -s), scale4(this.d, c));
  }

  /** Feed one integrated step pPrev -> pNow together with the current unit forward vector fNow. */
  add(pPrev: Vec4, pNow: Vec4, fNow: Vec4): boolean {
    this.closedFlag = false;
    const chord = len4(sub4(pNow, pPrev));
    const stepAngle = 2 * Math.asin(clamp(chord / 2, 0, 1));
    if (!this.active) {
      this.activate(pPrev, fNow);
      if (!this.active) return false;
    }
    if (stepAngle > SphericalLoopTracker.MAX_STEP) {
      this.activate(pNow, fNow);
      return false;
    }
    const dev = this.deviationOf(pNow);
    if (dev > SphericalLoopTracker.DEV_MAX) {
      this.activate(pNow, fNow);
      return false;
    }
    if (dev > this.dev) this.dev = dev;
    const phi = Math.atan2(dot4(pNow, this.d), dot4(pNow, this.b));
    let dphi = phi - this.phiPrev;
    while (dphi > Math.PI) dphi -= TWO_PI;
    while (dphi < -Math.PI) dphi += TWO_PI;
    this.net += dphi;
    this.total += Math.abs(dphi);
    this.phiPrev = phi;

    const angDist = 2 * Math.asin(clamp(len4(sub4(pNow, this.b)) / 2, 0, 1));
    const align = dot4(fNow, this.tangentAt(this.net));
    this.closedFlag =
      Math.abs(Math.abs(this.net) - TWO_PI) <= SphericalLoopTracker.ANG_TOL &&
      this.total - Math.abs(this.net) <= SphericalLoopTracker.BACKTRACK_TOL &&
      angDist <= SphericalLoopTracker.CLOSE_TOL &&
      align >= SphericalLoopTracker.ALIGN_MIN;
    return this.closedFlag;
  }
}
