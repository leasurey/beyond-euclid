import type { AreaId } from '../core/types';
import { GameState } from './GameState';
import type { LogCategory, LogEntry } from './types';

export interface DiscoveryDef {
  id: string;
  area: AreaId;
  title: string;
  text?: string;
  category?: LogCategory;
}

export interface DiscoveryResult {
  id: string;
  discovered: boolean;
  firstTime: boolean;
}

/** Adds discoveries to progress and creates the corresponding research log entry. */
export class DiscoverySystem {
  private readonly defs = new Map<string, DiscoveryDef>();

  constructor(readonly state: GameState) {}

  register(definition: DiscoveryDef): void {
    if (!definition.id) throw new Error('Discovery id cannot be empty');
    this.defs.set(definition.id, { ...definition });
  }

  registerMany(definitions: readonly DiscoveryDef[]): void {
    for (const definition of definitions) this.register(definition);
  }

  get(id: string): DiscoveryDef | undefined {
    return this.defs.get(id);
  }

  discover(id: string, override?: Partial<DiscoveryDef>, persist = true): DiscoveryResult {
    const definition = { ...this.defs.get(id), ...override, id };
    if (!definition.id || !definition.area || !definition.title) {
      return { id, discovered: false, firstTime: false };
    }
    const firstTime = this.state.discover(definition.id, false);
    if (firstTime) {
      const entry: LogEntry = {
        id: `discovery:${definition.id}`,
        category: definition.category ?? 'space',
        title: definition.title,
        text: definition.text ?? '',
        area: definition.area,
        at: Date.now(),
      };
      this.state.addLog(entry, persist);
    }
    return { id: definition.id, discovered: true, firstTime };
  }

  has(id: string): boolean {
    return this.state.hasDiscovery(id);
  }

  list(area?: AreaId): string[] {
    const data = this.state.current;
    const allowed = area ? new Set(data.progress.logs.filter((entry) => entry.area === area).map((entry) => entry.id.replace(/^discovery:/, ''))) : null;
    return data.progress.discoveries.filter((id) => !allowed || allowed.has(id));
  }
}
