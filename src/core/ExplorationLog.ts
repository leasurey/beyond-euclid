import { AREA_ORDER, AREAS } from '../worlds/areas';
import type { AreaId } from './types';

export interface AreaLogEntry {
  visits: number;
  seconds: number;
  firstAt: number;
  lastAt: number;
}

export interface DiscoveryEntry {
  id: string;
  area: AreaId;
  title: string;
  at: number;
}

export interface LogSnapshot {
  version: 1;
  startedAt: number;
  totalSeconds: number;
  areas: Partial<Record<AreaId, AreaLogEntry>>;
  discoveries: Record<string, DiscoveryEntry>;
}

const STORAGE_KEY = 'beyond-euclid.log.v1';

function emptyLog(): LogSnapshot {
  return { version: 1, startedAt: Date.now(), totalSeconds: 0, areas: {}, discoveries: {} };
}

/**
 * Exploration record: visited areas, discoveries, time spent. Persisted in
 * localStorage; no scores, currencies or rankings exist by design.
 */
export class ExplorationLog {
  data: LogSnapshot;
  private storage: Storage | null;
  private current: AreaId | null = null;
  private dirty = false;

  constructor(storage?: Storage | null) {
    this.storage = storage !== undefined ? storage : safeStorage();
    this.data = this.load();
  }

  private load(): LogSnapshot {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return emptyLog();
      const parsed = JSON.parse(raw) as Partial<LogSnapshot>;
      if (!parsed || parsed.version !== 1) return emptyLog();
      const areas: LogSnapshot['areas'] = {};
      for (const area of ['nexus' as const, ...AREA_ORDER]) {
        const entry = parsed.areas?.[area];
        if (!entry || typeof entry !== 'object') continue;
        areas[area] = {
          visits: Number.isSafeInteger(entry.visits) && entry.visits > 0 ? entry.visits : 1,
          seconds: Number.isFinite(entry.seconds) && entry.seconds >= 0 ? entry.seconds : 0,
          firstAt: Number.isFinite(entry.firstAt) ? entry.firstAt : Date.now(),
          lastAt: Number.isFinite(entry.lastAt) ? entry.lastAt : Date.now(),
        };
      }
      return {
        version: 1,
        startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : Date.now(),
        totalSeconds: typeof parsed.totalSeconds === 'number' && Number.isFinite(parsed.totalSeconds) ? Math.max(0, parsed.totalSeconds) : 0,
        areas,
        discoveries: parsed.discoveries && typeof parsed.discoveries === 'object' ? parsed.discoveries : {},
      };
    } catch {
      return emptyLog();
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.dirty = false;
    } catch {
      /* storage full or unavailable: keep in-memory log */
    }
  }

  flush(): void {
    if (this.dirty) this.persist();
  }

  /** Record entering an area. Returns true if this is the first visit. */
  visit(area: AreaId): boolean {
    const now = Date.now();
    const existing = this.data.areas[area];
    const first = !existing;
    this.data.areas[area] = {
      visits: (existing?.visits ?? 0) + 1,
      seconds: existing?.seconds ?? 0,
      firstAt: existing?.firstAt ?? now,
      lastAt: now,
    };
    this.current = area;
    this.dirty = true;
    this.flush();
    return first;
  }

  /** Accumulate active exploration time in the current area. */
  tick(dt: number): void {
    if (!this.current) return;
    this.data.totalSeconds += dt;
    const entry = this.data.areas[this.current];
    if (entry) entry.seconds += dt;
    this.dirty = true;
    if (Math.floor(this.data.totalSeconds * 10) % 50 === 0) this.flush();
  }

  /** Record a discovery. Returns true if newly discovered. */
  discover(id: string, area: AreaId, title: string): boolean {
    if (this.data.discoveries[id]) return false;
    this.data.discoveries[id] = { id, area, title, at: Date.now() };
    this.dirty = true;
    this.flush();
    return true;
  }

  hasDiscovery(id: string): boolean {
    return Boolean(this.data.discoveries[id]);
  }

  isVisited(area: AreaId): boolean {
    return Boolean(this.data.areas[area]);
  }

  visitedAreas(): AreaId[] {
    return AREA_ORDER.filter((a) => this.isVisited(a));
  }

  discoveryList(area?: AreaId): DiscoveryEntry[] {
    return Object.values(this.data.discoveries)
      .filter((d) => !area || d.area === area)
      .sort((a, b) => a.at - b.at);
  }

  /** Total number of discoveries possible in a given area (for "x / y" displays). */
  summary(): { visited: number; totalAreas: number; discoveries: number; totalSeconds: number } {
    return {
      visited: this.visitedAreas().length,
      totalAreas: AREA_ORDER.length,
      discoveries: Object.keys(this.data.discoveries).length,
      totalSeconds: this.data.totalSeconds,
    };
  }

  reset(): void {
    this.data = emptyLog();
    this.current = null;
    this.dirty = true;
    this.flush();
  }

  exportJson(): string {
    return JSON.stringify(this.data, null, 2);
  }

  areaTitle(area: AreaId): string {
    return `${AREAS[area].index} · ${AREAS[area].cn} ${AREAS[area].name}`;
  }
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probe = '__beyond_euclid_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分 ${sec} 秒`;
  return `${sec} 秒`;
}
