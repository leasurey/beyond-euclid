export type AreaId = 'nexus' | 'expanding' | 'return' | 'paradox' | 'beyond' | 'unbound' | 'unknown';

export type DeliveryStatus = '已完成' | '部分完成' | '实验性' | '未完成';

export interface AreaInfo {
  id: AreaId;
  /** '00' for the hub, '01'..'06' for the six areas. */
  index: string;
  /** English title, e.g. THE EXPANDING. */
  name: string;
  /** Chinese title. */
  cn: string;
  /** One-line description shown on gates / logs. */
  tagline: string;
  /** Header label describing what is actually simulated (never overstated). */
  geometryLabel: string;
  /** Delivery status of this area in v1. */
  status: DeliveryStatus;
  /** Accent colour (hex). */
  accent: string;
  /** Very dark tinted background used as fog / clear colour. */
  backdrop: string;
  /** Mathematical model note for the observation panel / info card. */
  model: string;
  /** Short atmospheric line shown on the chapter card when the player enters. */
  epigraph: string;
  /** Is this area a genuinely curved-space simulation? */
  curved: boolean;
}

/** Non-numerical, in-world feedback for the 01 geodesic-midpoint ("echo") puzzle. */
export interface ResonanceCue {
  /** 'left' | 'right' = one beacon dominates; 'balanced' = equal but off the geodesic; 'near' = close but uneven; 'ready' = anchored. */
  state: 'left' | 'right' | 'balanced' | 'near' | 'ready';
  /** 0..1 normalised distances, for the two echo bars. */
  left: number;
  right: number;
  /** 0..1 closeness to the geodesic midpoint. */
  midpoint: number;
  text: string;
}

export interface ObservationField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface ObservationData {
  areaName: string;
  geometryLabel: string;
  status: DeliveryStatus;
  curvature: string;
  model: string;
  fields: ObservationField[];
  target: { name: string; distance: string; note: string } | null;
  formula?: string;
}

export interface LookDelta {
  dx: number;
  dy: number;
}

/** Per-frame movement snapshot shared by all worlds. */
export interface InputSnapshot {
  forward: number;
  strafe: number;
  run: boolean;
}

export interface Actions {
  interact: boolean;
  signal?: number;
  orient?: boolean;
}

export type SurveyDisplay =
  | { kind: 'signals'; lengths: number[]; chart: number[]; activated: number; rejected: boolean }
  | { kind: 'guide'; target: string; direction: string };

export interface FrameOutput {
  observation: ObservationData;
  prompt: string | null;
  survey?: SurveyDisplay;
  /** Optional non-numerical puzzle cue (currently the 01 geodesic echo). */
  resonance?: ResonanceCue | null;
}

export interface FrameStats {
  fps: number;
}
