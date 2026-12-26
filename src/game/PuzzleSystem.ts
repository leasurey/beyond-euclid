import { GameState } from './GameState';
import type { PuzzleCheckResult, PuzzleContext, PuzzleDef, PuzzleEvent, PuzzleResult } from './types';

/** Configuration-driven puzzle registry and evaluator. */
export class PuzzleSystem {
  private readonly defs = new Map<string, PuzzleDef>();

  constructor(readonly state: GameState) {}

  register(definition: PuzzleDef): void {
    if (!definition.id) throw new Error('Puzzle id cannot be empty');
    this.defs.set(definition.id, definition);
  }

  registerMany(definitions: readonly PuzzleDef[]): void {
    for (const definition of definitions) this.register(definition);
  }

  get(id: string): PuzzleDef | undefined {
    return this.defs.get(id);
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  solved(id: string): boolean {
    return this.state.hasSolvedPuzzle(id);
  }

  evaluate(id: string, event: PuzzleEvent): PuzzleResult {
    const definition = this.defs.get(id);
    if (!definition) return { id, solved: false, alreadySolved: false, feedback: '未知谜题。' };
    if (this.state.hasSolvedPuzzle(id)) return { id, solved: true, alreadySolved: true };
    const result = definition.check(event, this.context());
    const checked: PuzzleCheckResult = typeof result === 'boolean' ? { solved: result } : result;
    if (!checked.solved) {
      return {
        id,
        solved: false,
        alreadySolved: false,
        feedback: checked.feedback,
        progress: checked.progress,
      };
    }
    this.state.solvePuzzle(id, false);
    definition.onSolve?.(this.context());
    this.state.save('puzzle');
    return {
      id,
      solved: true,
      alreadySolved: false,
      feedback: checked.feedback,
      progress: checked.progress,
    };
  }

  all(): PuzzleDef[] {
    return [...this.defs.values()];
  }

  private context(): PuzzleContext {
    return { state: this.state, progress: this.state.current.progress };
  }
}
