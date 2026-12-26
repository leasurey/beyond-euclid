import { AREA_ORDER } from '../worlds/areas';
import type { AreaId } from '../core/types';
import {
  DEFAULT_POSE,
  type GameSettings,
  type HintLevel,
  type LogEntry,
  type Progress,
  type SaveData,
  type SaveReason,
} from './types';

export const SAVE_KEY = 'beyond-euclid.save.v2';
export const LEGACY_LOG_KEY = 'beyond-euclid.log.v1';
export const SAVE_VERSION = 2 as const;
export const AUTOSAVE_INTERVAL_MS = 15_000;

export type SaveLoadError = 'invalid-data' | 'unsupported-version' | null;

interface LegacyDiscovery {
  id?: unknown;
  area?: unknown;
  title?: unknown;
  at?: unknown;
}

interface LegacyLog {
  version?: unknown;
  startedAt?: unknown;
  totalSeconds?: unknown;
  areas?: unknown;
  discoveries?: unknown;
}

const AREA_IDS = new Set<AreaId>(['nexus', ...AREA_ORDER]);

function validArea(value: unknown): value is AreaId {
  return typeof value === 'string' && AREA_IDS.has(value as AreaId);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function defaultProgress(): Progress {
  return {
    campaign: false,
    signals: 0,
    sideProgress: {},
    unlockedAreas: ['nexus'],
    solvedPuzzles: [],
    discoveries: [],
    hintsUsed: {},
    logs: [],
    mainline: '',
  };
}

export function createDefaultSave(now = Date.now()): SaveData {
  return {
    version: SAVE_VERSION,
    savedAt: now,
    area: 'nexus',
    player: { area: 'nexus', pose: structuredClone(DEFAULT_POSE) },
    progress: defaultProgress(),
    settings: {},
    timers: {},
  };
}

/** Versioned local save storage. It is safe to use when localStorage is absent. */
export class SaveManager {
  private readonly storage: Storage | null;
  private readonly now: () => number;
  private intervalMs: number;
  private elapsedMs = 0;
  private _lastError: SaveLoadError = null;
  private _lastReason: SaveReason | null = null;
  private _stored = false;

  get stored(): boolean {
    return this._stored;
  }

  constructor(storage?: Storage | null, now: () => number = Date.now, intervalMs = AUTOSAVE_INTERVAL_MS) {
    this.storage = storage === undefined ? safeStorage() : storage;
    this.now = now;
    this.intervalMs = Math.max(1, intervalMs);
  }

  get lastError(): SaveLoadError {
    return this._lastError;
  }

  get lastReason(): SaveReason | null {
    return this._lastReason;
  }

  get autosaveIntervalMs(): number {
    return this.intervalMs;
  }

  /** Whether a versioned save is present before loading it. */
  hasSave(): boolean {
    return this.read(SAVE_KEY) !== null;
  }

  set autosaveIntervalMs(value: number) {
    this.intervalMs = Math.max(1, value);
  }

  /** Load the current save, migrating the v1 exploration log when possible. */
  load(): SaveData {
    this._lastError = null;
    const raw = this.read(SAVE_KEY);
    if (raw !== null) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!isRecord(parsed) || parsed.version !== SAVE_VERSION) {
          this._lastError = 'unsupported-version';
          return createDefaultSave(this.now());
        }
        return normaliseSave(parsed, this.now());
      } catch {
        this._lastError = 'invalid-data';
        return createDefaultSave(this.now());
      }
    }

    const migrated = this.migrateLegacyLog();
    if (migrated) return this.save(migrated, 'manual');
    return createDefaultSave(this.now());
  }

  /** Start a clean game and persist it immediately. */
  newGame(settings: GameSettings = {}, campaign = false): SaveData {
    const data = createDefaultSave(this.now());
    data.progress.campaign = campaign;
    data.settings = { ...settings };
    return this.save(data, 'manual');
  }

  /** Return the saved game, or null when no save exists yet. */
  continueGame(): SaveData | null {
    const data = this.load();
    return this.lastError || !this.hasSave() ? null : data;
  }

  save(data: SaveData, reason: SaveReason = 'manual'): SaveData {
    const now = this.now();
    const normalised = normaliseSave({ ...data, savedAt: now }, now);
    this._lastError = null;
    this._stored = false;
    this._lastReason = reason;
    this.elapsedMs = 0;
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(normalised));
      this._stored = this.storage !== null;
    } catch {
      // Quota and privacy errors leave the in-memory result usable.
    }
    return normalised;
  }

  /** Accumulate active time and save once the 15-second interval elapses. */
  tick(data: SaveData, dtMs: number, capture?: (data: SaveData) => void): SaveData | null {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return null;
    this.elapsedMs += dtMs;
    if (this.elapsedMs < this.intervalMs) return null;
    capture?.(data);
    return this.save(data, 'interval');
  }

  reset(): SaveData {
    this._stored = false;
    this._lastError = null;
    try {
      this.storage?.removeItem(LEGACY_LOG_KEY);
      this.storage?.removeItem(SAVE_KEY);
      this._stored = this.storage !== null;
    } catch {
      // Keep reset useful when storage is unavailable.
    }
    this.elapsedMs = 0;
    this._lastReason = null;
    return createDefaultSave(this.now());
  }

  migrateLegacyLog(): SaveData | null {
    const raw = this.read(LEGACY_LOG_KEY);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || parsed.version !== 1) return null;
      const legacy = parsed as LegacyLog;
      const save = createDefaultSave(this.now());
      const areas = isRecord(legacy.areas) ? Object.keys(legacy.areas) : [];
      save.progress.unlockedAreas = ['nexus', ...areas.filter(validArea).filter((area) => area !== 'nexus')];
      if (isRecord(legacy.discoveries)) {
        for (const [key, value] of Object.entries(legacy.discoveries)) {
          const item = isRecord(value) ? (value as LegacyDiscovery) : {};
          save.progress.discoveries.push(typeof item.id === 'string' ? item.id : key);
          const entry: LogEntry = {
            id: `discovery:${typeof item.id === 'string' ? item.id : key}`,
            category: 'space',
            title: typeof item.title === 'string' ? item.title : key,
            text: '从旧版探索记录迁移。',
            area: validArea(item.area) ? item.area : undefined,
            at: finite(item.at, save.savedAt),
          };
          save.progress.logs.push(entry);
        }
      }
      save.timers.explorationSeconds = Math.max(0, finite(legacy.totalSeconds, 0));
      if (!areas.some(validArea) && !save.progress.logs.length && !save.timers.explorationSeconds) return null;
      return normaliseSave(save, save.savedAt);
    } catch {
      this._lastError = 'invalid-data';
      return null;
    }
  }

  private read(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
}

function normaliseSave(value: unknown, now: number): SaveData {
  if (!isRecord(value)) return createDefaultSave(now);
  const area = validArea(value.area) ? value.area : 'nexus';
  const player = isRecord(value.player) ? value.player : {};
  const pose = (!validArea(player.area) || player.area === area) && isRecord(player.pose) ? player.pose : {};
  const extra: Record<string, number | string | boolean | number[]> = {};
  if (isRecord(pose.extra)) {
    Object.assign(extra, cleanSettings(pose.extra));
    for (const [key, item] of Object.entries(pose.extra)) {
      if (Array.isArray(item) && item.length <= 16 && item.every(Number.isFinite)) extra[key] = [...item];
    }
  }
  const rawPosition = Array.isArray(pose.position) ? pose.position : [];
  const position: [number, number, number] = [
    finite(rawPosition[0], 0),
    finite(rawPosition[1], 0),
    finite(rawPosition[2], 0),
  ];
  const progress = isRecord(value.progress) ? value.progress : {};
  const settings = isRecord(value.settings) ? value.settings : {};
  const timers = isRecord(value.timers) ? value.timers : {};
  const logs = Array.isArray(progress.logs) ? progress.logs.filter(isLogEntry).map((entry) => ({ ...entry })) : [];
  return {
    version: SAVE_VERSION,
    savedAt: finite(value.savedAt, now),
    area,
    player: {
      area,
      pose: {
        position,
        yaw: finite(pose.yaw, 0),
        pitch: finite(pose.pitch, 0),
        ...(Object.keys(extra).length ? { extra } : {}),
      },
    },
    progress: {
      campaign: progress.campaign === true,
      signals: progress.signals === 1 || progress.signals === 2 ? progress.signals : 0,
      sideProgress: cleanCounters(progress.sideProgress),
      unlockedAreas: uniqueAreas(progress.unlockedAreas, ['nexus', area]),
      solvedPuzzles: uniqueStrings(progress.solvedPuzzles),
      discoveries: uniqueStrings(progress.discoveries),
      hintsUsed: cleanHints(progress.hintsUsed),
      logs,
      mainline: typeof progress.mainline === 'string' ? progress.mainline : '',
    },
    settings: cleanSettings(settings),
    timers: cleanTimers(timers),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLogEntry(value: unknown): value is LogEntry {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.title === 'string' && typeof value.text === 'string'
    && typeof value.category === 'string' && ['space', 'geometry', 'experiment', 'task', 'map', 'puzzle'].includes(value.category)
    && Number.isFinite(value.at) && (value.area === undefined || validArea(value.area));
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))];
}

function uniqueAreas(value: unknown, fallback: AreaId[]): AreaId[] {
  const areas = Array.isArray(value) ? value.filter(validArea) : [];
  return [...new Set<AreaId>([...fallback, ...areas])];
}

function cleanSettings(value: Record<string, unknown>): GameSettings {
  const out: GameSettings = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' || typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) {
      out[key] = item;
    }
  }
  return out;
}

function cleanTimers(value: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'number' && Number.isFinite(item)) out[key] = item;
  }
  return out;
}

function cleanCounters(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) return out;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'number' && Number.isFinite(item) && item >= 0) out[key] = Math.floor(item);
  }
  return out;
}

function cleanHints(value: unknown): Record<string, HintLevel> {
  const out: Record<string, HintLevel> = {};
  if (!isRecord(value)) return out;
  for (const [key, item] of Object.entries(value)) {
    if (item === 1 || item === 2 || item === 3) out[key] = item;
  }
  return out;
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}
