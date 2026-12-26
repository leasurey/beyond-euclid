import { GameState } from './GameState';
import { PuzzleSystem } from './PuzzleSystem';
import type { HintLevel } from './types';

export interface HintResult {
  puzzleId: string;
  level: HintLevel;
  text: string;
  alreadyUsed: boolean;
}

/** Delivers hints only when explicitly requested and records the highest level used. */
export class HintSystem {
  constructor(readonly state: GameState, readonly puzzles: PuzzleSystem) {}

  request(puzzleId: string, level?: HintLevel): HintResult | null {
    const definition = this.puzzles.get(puzzleId);
    if (!definition) return null;
    const previous = this.state.hintUsed(puzzleId);
    const requested = level ?? nextHintLevel(previous);
    if (!requested) return null;
    const alreadyUsed = previous !== undefined && previous >= requested;
    this.state.recordHint(puzzleId, requested);
    return { puzzleId, level: requested, text: definition.hints[requested], alreadyUsed };
  }

  usedLevel(puzzleId: string): HintLevel | undefined {
    return this.state.hintUsed(puzzleId);
  }

  reset(puzzleId?: string): void {
    if (puzzleId) this.state.clearHint(puzzleId);
  }
}

function nextHintLevel(previous: HintLevel | undefined): HintLevel | null {
  if (previous === undefined) return 1;
  if (previous === 1) return 2;
  if (previous === 2) return 3;
  return null;
}
