import { AREA_ORDER } from '../worlds/areas';
import type { AreaId } from '../core/types';
import { SaveManager, createDefaultSave } from './SaveManager';
import type { LogEntry, PlayerPose, SaveData, SaveReason } from './types';

export type GameStateListener = (snapshot: SaveData) => void;

/** Pure runtime state for the game systems. It contains no Three.js objects. */
export class GameState {
  capture?: (data: SaveData) => void;
  private data: SaveData;
  private readonly listeners = new Set<GameStateListener>();

  constructor(readonly saves: SaveManager = new SaveManager(), initial?: SaveData) {
    this.data = initial ? structuredClone(initial) : saves.load();
  }

  get current(): SaveData {
    return structuredClone(this.data);
  }

  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  newGame(campaign = false): SaveData {
    this.data = this.saves.newGame(this.data.settings, campaign);
    this.notify();
    return this.current;
  }

  get campaign(): boolean {
    return this.data.progress.campaign;
  }

  get signals(): number {
    return this.data.progress.signals;
  }

  sideProgress(id: string): number {
    const value = this.data.progress.sideProgress[id];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  }

  setSideProgress(id: string, count: number, persist = true): void {
    if (!id || !Number.isFinite(count)) return;
    const value = Math.max(0, Math.floor(count));
    if (this.data.progress.sideProgress[id] === value) return;
    this.data.progress.sideProgress[id] = value;
    if (persist) this.save('puzzle');
    else this.notify();
  }

  setSignals(count: number, persist = true): void {
    this.data.progress.signals = count;
    if (persist) this.save('puzzle');
    else this.notify();
  }

  reset(): SaveData {
    this.data = this.saves.reset();
    this.notify();
    return this.current;
  }

  save(reason: SaveReason = 'manual'): SaveData {
    this.capture?.(this.data);
    this.data = this.saves.save(this.data, reason);
    this.notify();
    return this.current;
  }

  tick(dtMs: number): boolean {
    const saved = this.saves.tick(this.data, dtMs, this.capture);
    if (!saved) return false;
    this.data = saved;
    this.notify();
    return true;
  }

  isAreaUnlocked(area: AreaId): boolean {
    return this.data.progress.unlockedAreas.includes(area);
  }

  unlockArea(area: AreaId, persist = true): boolean {
    if (this.isAreaUnlocked(area)) return false;
    if (area !== 'nexus' && !AREA_ORDER.includes(area)) return false;
    this.data.progress.unlockedAreas.push(area);
    if (persist) this.save('manual');
    else this.notify();
    return true;
  }

  setArea(area: AreaId, pose?: PlayerPose, persist = true): boolean {
    if (!this.isAreaUnlocked(area)) return false;
    this.data.area = area;
    this.data.player.area = area;
    if (pose) this.data.player.pose = structuredClone(pose);
    if (persist) this.save('area-change');
    else this.notify();
    return true;
  }

  setPose(pose: PlayerPose, persist = false): void {
    this.data.player.pose = structuredClone(pose);
    if (persist) this.save('area-change');
    else this.notify();
  }

  solvePuzzle(id: string, persist = true): boolean {
    if (!id || this.data.progress.solvedPuzzles.includes(id)) return false;
    this.data.progress.solvedPuzzles.push(id);
    if (persist) this.save('puzzle');
    else this.notify();
    return true;
  }

  hasSolvedPuzzle(id: string): boolean {
    return this.data.progress.solvedPuzzles.includes(id);
  }

  discover(id: string, persist = true): boolean {
    if (!id || this.data.progress.discoveries.includes(id)) return false;
    this.data.progress.discoveries.push(id);
    if (persist) this.save('discovery');
    else this.notify();
    return true;
  }

  hasDiscovery(id: string): boolean {
    return this.data.progress.discoveries.includes(id);
  }

  hintUsed(id: string): 1 | 2 | 3 | undefined {
    return this.data.progress.hintsUsed[id];
  }

  recordHint(id: string, level: 1 | 2 | 3, persist = true): void {
    if (!id) return;
    const previous = this.data.progress.hintsUsed[id];
    if (previous !== undefined && previous >= level) return;
    this.data.progress.hintsUsed[id] = level;
    if (persist) this.save('manual');
    else this.notify();
  }

  clearHint(id: string, persist = true): void {
    if (!(id in this.data.progress.hintsUsed)) return;
    delete this.data.progress.hintsUsed[id];
    if (persist) this.save('manual');
    else this.notify();
  }

  addLog(entry: LogEntry, persist = true): boolean {
    if (this.data.progress.logs.some((item) => item.id === entry.id)) return false;
    this.data.progress.logs.push({ ...entry });
    if (persist) this.save('discovery');
    else this.notify();
    return true;
  }

  markLogRead(id: string, persist = true): boolean {
    const entry = this.data.progress.logs.find((item) => item.id === id);
    if (!entry || entry.read) return false;
    entry.read = true;
    if (persist) this.save('manual');
    else this.notify();
    return true;
  }

  setMainline(stage: string, persist = true): void {
    this.data.progress.mainline = stage;
    if (persist) this.save('manual');
    else this.notify();
  }

  setSetting(key: string, value: boolean | number | string, persist = true): void {
    this.data.settings[key] = value;
    if (persist) this.save('manual');
    else this.notify();
  }

  setTimer(key: string, seconds: number, persist = false): void {
    if (!Number.isFinite(seconds)) return;
    this.data.timers[key] = seconds;
    if (persist) this.save('interval');
    else this.notify();
  }

  private notify(): void {
    if (!this.listeners.size) return;
    const snapshot = this.current;
    for (const listener of this.listeners) listener(snapshot);
  }
}

/** Handy factory for integrations that want an in-memory state without storage. */
export function createGameState(now = Date.now()): GameState {
  return new GameState(new SaveManager(null, () => now), createDefaultSave(now));
}
