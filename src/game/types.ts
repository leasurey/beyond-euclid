import type { AreaId } from '../core/types';

/** A serialisable player pose. World-specific values can be added in `extra`. */
export interface PlayerPose {
  position: [number, number, number];
  yaw: number;
  pitch: number;
  extra?: Record<string, number | string | boolean | number[]>;
}

export interface GameSettings {
  [key: string]: boolean | number | string;
}

export interface LogEntry {
  id: string;
  category: LogCategory;
  title: string;
  text: string;
  area?: AreaId;
  at: number;
  read?: boolean;
}

export type LogCategory =
  | 'space'
  | 'geometry'
  | 'experiment'
  | 'task'
  | 'map'
  | 'puzzle';

export interface Progress {
  /** Free exploration remains the default for saves made before the research campaign. */
  campaign: boolean;
  /** Number of confirmed signals in the current near-to-far sequence. */
  signals: number;
  /** Small per-area counters used by multi-step research side quests. */
  sideProgress: Record<string, number>;
  unlockedAreas: AreaId[];
  solvedPuzzles: string[];
  discoveries: string[];
  /** Highest hint level requested for each puzzle. */
  hintsUsed: Record<string, HintLevel>;
  logs: LogEntry[];
  /** A stable story identifier. An empty string means the prologue has not started. */
  mainline: string;
}

export interface SaveData {
  version: 2;
  savedAt: number;
  area: AreaId;
  player: {
    area: AreaId;
    pose: PlayerPose;
  };
  progress: Progress;
  settings: GameSettings;
  timers: Record<string, number>;
}

export type HintLevel = 1 | 2 | 3;

export interface HintSet {
  1: string;
  2: string;
  3: string;
}

export interface PuzzleContext {
  state?: unknown;
  progress?: Progress;
}

export interface PuzzleEvent {
  type: string;
  [key: string]: unknown;
}

export interface PuzzleCheckResult {
  solved: boolean;
  feedback?: string;
  /** Optional progress value for a puzzle that has several measured steps. */
  progress?: number;
}

export interface PuzzleDef {
  id: string;
  area?: AreaId;
  title?: string;
  goal: string;
  hints: HintSet;
  check: (event: PuzzleEvent, context: PuzzleContext) => boolean | PuzzleCheckResult;
  onSolve?: (context: PuzzleContext) => void;
}

export interface PuzzleResult {
  id: string;
  solved: boolean;
  alreadySolved: boolean;
  feedback?: string;
  progress?: number;
}

export interface Interactable {
  id: string;
  distance(): number;
  radius: number;
  prompt(): string;
  enabled?(): boolean;
  onInteract(): void;
}

export type SaveReason = 'manual' | 'area-change' | 'puzzle' | 'discovery' | 'interval';

export const DEFAULT_POSE: PlayerPose = {
  position: [0, 0, 0],
  yaw: 0,
  pitch: 0,
};
