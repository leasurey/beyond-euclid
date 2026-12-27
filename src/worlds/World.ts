import type * as THREE from 'three';
import type { Interactable, PlayerPose, PuzzleEvent } from '../game/types';
import type { Actions, AreaId, AreaInfo, FrameOutput, InputSnapshot, LookDelta } from '../core/types';

/** Services the application exposes to a world. */
export interface WorldHost {
  readonly campaign: boolean;
  readonly touch: boolean;
  /** Renderer, for worlds that render a view-only observation window into a render target. */
  readonly renderer: THREE.WebGLRenderer;
  readonly signals: number;
  /** Campaign progress: how many of the five Fold echoes are restored. */
  echoCount(): number;
  echoTotal(): number;
  /** True once every required step of this area's echo is solved. */
  echoDone(area: AreaId): boolean;
  /** True while this area's echo is available and not yet restored. */
  echoActive(area: AreaId): boolean;
  sideProgress(id: string): number;
  lockReason(area: AreaId): string | null;
  readonly taskId: string | undefined;
  submit(event: PuzzleEvent): void;
  openLog(): void;
  toast(text: string, kind?: 'info' | 'discovery'): void;
  /** Record a discovery (toast + log entry if new). */
  discover(id: string, title: string): void;
  /** Trigger the soft area transition. */
  gotoArea(area: AreaId): void;
  isVisited(area: AreaId): boolean;
  /** Whether the geometry observation mode (Tab) is currently active. */
  isObserving(): boolean;
  footstep(strength?: number): void;
  chime(): void;
  whoosh(): void;
  /** DOM container for area-specific controls (4D sliders, console…). */
  readonly panel: HTMLDivElement;
  setPanelOpen(open: boolean): void;
  /** True when detail should be reduced (low quality setting or touch device). */
  lowDetail(): boolean;
  /** Consume a keyboard / input edge (e.g. 'KeyZ', 'KeyF'). */
  wasPressed(code: string): boolean;
  /** Toggle between pointer-lock look and a free cursor (for sliders). */
  toggleCursor(): void;
  isCursorMode(): boolean;
  /** Current quality setting. */
  quality(): 'high' | 'low';
}

export interface World {
  readonly interactables?: readonly Interactable[];
  capturePose(): PlayerPose;
  restorePose(pose: PlayerPose): void;
  readonly info: AreaInfo;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Build the scene; call progress() as heavy steps complete. */
  build(progress: (p: number, label: string) => void): Promise<void>;
  /** Called after the loading overlay has been dismissed and the world is live. */
  onEnter(): void;
  update(dt: number, input: InputSnapshot, look: LookDelta, actions: Actions, time: number): FrameOutput;
  dispose(): void;
  debugPose?(): Record<string, number | string>;
  debugSetLook?(yaw: number, pitch: number): void;
  debugTeleport?(x: number, z: number): void;
}
