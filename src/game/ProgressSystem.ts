import type { AreaId } from '../core/types';
import { GameState } from './GameState';

export interface AreaUnlockCondition {
  area: AreaId;
  puzzles?: string[];
  discoveries?: string[];
  areas?: AreaId[];
  mainline?: string;
}

export interface ProgressSummary {
  area: AreaId;
  unlocked: boolean;
  solvedPuzzles: number;
  discoveries: number;
  logs: number;
}

/** Coordinates unlocks and progress checks without knowing anything about rendering. */
export class ProgressSystem {
  private readonly conditions = new Map<AreaId, AreaUnlockCondition>();

  constructor(readonly state: GameState) {}

  registerArea(condition: AreaUnlockCondition): void {
    this.conditions.set(condition.area, {
      ...condition,
      puzzles: condition.puzzles ? [...condition.puzzles] : undefined,
      discoveries: condition.discoveries ? [...condition.discoveries] : undefined,
      areas: condition.areas ? [...condition.areas] : undefined,
    });
  }

  isAreaUnlocked(area: AreaId): boolean {
    return this.state.isAreaUnlocked(area);
  }

  canUnlock(area: AreaId): boolean {
    if (this.state.isAreaUnlocked(area)) return true;
    const condition = this.conditions.get(area);
    if (!condition) return false;
    if (condition.puzzles?.some((id) => !this.state.hasSolvedPuzzle(id))) return false;
    if (condition.discoveries?.some((id) => !this.state.hasDiscovery(id))) return false;
    if (condition.areas?.some((id) => !this.state.isAreaUnlocked(id))) return false;
    if (condition.mainline !== undefined && this.state.current.progress.mainline !== condition.mainline) return false;
    return true;
  }

  unlock(area: AreaId): boolean {
    return this.canUnlock(area) && this.state.unlockArea(area);
  }

  solvePuzzle(id: string): boolean {
    return this.state.solvePuzzle(id);
  }

  discover(id: string): boolean {
    return this.state.discover(id);
  }

  setMainline(stage: string, persist = true): void {
    this.state.setMainline(stage, persist);
  }

  summary(area: AreaId): ProgressSummary {
    const data = this.state.current;
    return {
      area,
      unlocked: data.progress.unlockedAreas.includes(area),
      solvedPuzzles: data.progress.solvedPuzzles.length,
      discoveries: data.progress.discoveries.length,
      logs: data.progress.logs.length,
    };
  }
}
