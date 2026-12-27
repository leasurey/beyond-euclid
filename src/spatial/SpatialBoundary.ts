/**
 * Ownership of the doorway boundary in a room's wall: the frame owns the wall-thickness
 * edges around the opening (jambs + lintel), the wall owns everything outside the opening,
 * and the emissive strips sit on the inner faces of the jambs.
 *
 * All rectangles are expressed in wall coordinates (u along the wall, y up, dn measured
 * into the room from the inner wall face). The frame's inner faces sit `FRAME_INSET`
 * inside the opening, so they never coincide with the wall's own cut faces — coplanar
 * same-facing faces are what z-fights on door reveals.
 */
export interface BoundaryRect {
  u1: number;
  u2: number;
  y1: number;
  y2: number;
  dn0: number;
  dn1: number;
}

export const FRAME = {
  /** Width of the jambs and height of the lintel. */
  width: 0.18,
  /** How far the frame protrudes into the room. */
  protrude: 0.06,
  /** How far the frame's inner faces sit inside the opening. */
  inset: 0.02,
  /** Width of the emissive strips on the jamb faces. */
  strip: 0.035,
  /** Height of the transparent gap between strip and frame front face. */
  stripLift: 0.006,
} as const;

/** Jamb + lintel rectangles filling the wall thickness around a doorway. */
export function doorFrameRects(u0: number, y0: number, hw: number, hh: number, wallThickness: number): BoundaryRect[] {
  const w = FRAME.width;
  const ins = FRAME.inset;
  const dn0 = -wallThickness;
  const dn1 = FRAME.protrude;
  const header = y0 + hh;
  return [
    { u1: u0 - hw - w, u2: u0 - hw + ins, y1: 0, y2: header - ins, dn0, dn1 },
    { u1: u0 + hw - ins, u2: u0 + hw + w, y1: 0, y2: header - ins, dn0, dn1 },
    { u1: u0 - hw - w, u2: u0 + hw + w, y1: header - ins, y2: header + w, dn0, dn1 },
  ];
}

/** Emissive strips on the inner faces of the two jambs. */
export function doorGlowRects(u0: number, y0: number, hw: number, hh: number): BoundaryRect[] {
  const ins = FRAME.inset;
  const s = FRAME.strip;
  const dn0 = 0;
  const dn1 = FRAME.protrude + FRAME.stripLift;
  const top = y0 + hh - ins;
  return [
    { u1: u0 - hw + ins, u2: u0 - hw + ins + s, y1: 0.06, y2: top, dn0, dn1 },
    { u1: u0 + hw - ins - s, u2: u0 + hw - ins, y1: 0.06, y2: top, dn0, dn1 },
  ];
}
