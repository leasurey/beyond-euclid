import type { AreaId } from '../core/types';
import { GameState } from './GameState';
import type { LogCategory, LogEntry } from './types';

export interface LogInput {
  id: string;
  category: LogCategory;
  title: string;
  text: string;
  area?: AreaId;
  at?: number;
}

/** Research-terminal log access, backed by the current save's progress. */
export class LogManager {
  constructor(readonly state: GameState, private readonly now: () => number = Date.now) {}

  add(input: LogInput, persist = true): boolean {
    const entry: LogEntry = { ...input, at: input.at ?? this.now() };
    return this.state.addLog(entry, persist);
  }

  list(category?: LogCategory): LogEntry[] {
    const entries = this.state.current.progress.logs;
    return entries
      .filter((entry) => !category || entry.category === category)
      .sort((a, b) => a.at - b.at)
      .map((entry) => ({ ...entry }));
  }

  byArea(area: AreaId): LogEntry[] {
    return this.list().filter((entry) => entry.area === area);
  }

  categories(): LogCategory[] {
    return ['space', 'geometry', 'experiment', 'task', 'map', 'puzzle'];
  }

  unread(category?: LogCategory): LogEntry[] {
    return this.list(category).filter((entry) => !entry.read);
  }

  markRead(id: string): boolean {
    const data = this.state.current;
    const index = data.progress.logs.findIndex((entry) => entry.id === id);
    if (index < 0 || data.progress.logs[index].read) return false;
    return this.state.markLogRead(id);
  }
}
