import type { InputSnapshot, LookDelta } from './types';

/**
 * Unified input: keyboard + pointer-lock mouse look + drag look fallback +
 * virtual joystick / touch look (fed by the mobile overlay). Worlds only see a
 * neutral snapshot and per-frame look deltas, so they stay device-agnostic.
 */
export class Input {
  private keys = new Set<string>();
  private edges = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private touchMove = { x: 0, y: 0 };
  private locked = false;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private readonly touch: () => boolean;
  sensitivity = 1;
  enabled = true;
  cursorMode = false;
  onFirstInteract?: () => void;
  onLockChange?: (locked: boolean) => void;
  /** Called when the canvas is clicked while in free-cursor mode. */
  onExitCursorMode?: () => void;

  constructor(private readonly canvas: HTMLCanvasElement, touch: () => boolean) {
    this.touch = touch;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.handleLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    document.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('pointerlockchange', this.handleLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (!this.enabled && code !== 'Escape') return;
    if (code === 'Tab') e.preventDefault();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
    if (e.repeat) return;
    if (code === 'Escape') {
      // always delivered so the application can close pause / log modals
      this.edges.add('Escape');
      return;
    }
    this.keys.add(code);
    this.edges.add(code);
    this.onFirstInteract?.();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.dragging = false;
  };

  private handleLockChange = (): void => {
    // pointer lock is requested on the canvas element
    const locked = document.pointerLockElement === this.canvas;
    this.locked = locked;
    this.onLockChange?.(locked);
  };

  private onLockError = (): void => {
    this.locked = false;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    this.onFirstInteract?.();
    if (e.button !== 0) return;
    if (this.touch()) return;
    if (this.cursorMode) {
      // clicking the canvas leaves cursor mode and re-locks the pointer
      if (this.onExitCursorMode) this.onExitCursorMode();
      else this.setCursorMode(false);
      return;
    }
    if (!this.locked) {
      this.requestLock();
    }
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onMouseUp = (): void => {
    this.dragging = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled || this.touch() || this.cursorMode) return;
    if (this.locked) {
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    } else if (this.dragging) {
      this.lookX += e.clientX - this.lastX;
      this.lookY += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  };

  requestLock(): void {
    if (this.touch() || this.locked || this.cursorMode) return;
    try {
      const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') res.catch(() => undefined);
    } catch {
      /* pointer lock unavailable: drag look still works */
    }
  }

  /** Switch between pointer-lock look (cursorMode = false) and a free cursor. */
  setCursorMode(on: boolean): void {
    this.cursorMode = on;
    if (on) {
      this.exitLock();
      this.dragging = false;
    } else if (!this.touch() && this.enabled) {
      this.requestLock();
    }
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) {
      try {
        document.exitPointerLock();
      } catch {
        /* noop */
      }
    }
    this.locked = false;
  }

  get pointerLocked(): boolean {
    return this.locked;
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) {
      this.keys.clear();
      this.dragging = false;
    }
  }

  clearEdges(): void {
    this.edges.clear();
    this.lookX = 0;
    this.lookY = 0;
  }

  /** Pointer-lock mouse sensitivity (radians per pixel at sensitivity 1). */
  static readonly MOUSE_SENS = 0.0022;

  addLook(dxPx: number, dyPx: number): void {
    if (!this.enabled) return;
    this.lookX += dxPx;
    this.lookY += dyPx;
  }

  setTouchMove(x: number, y: number): void {
    this.touchMove.x = Math.max(-1, Math.min(1, x));
    this.touchMove.y = Math.max(-1, Math.min(1, y));
  }

  triggerInteract(): void {
    if (this.enabled) this.edges.add('KeyE');
  }

  triggerSurvey(code: string): void {
    if (this.enabled) this.edges.add(code);
  }

  consumeLook(): LookDelta {
    const dx = this.lookX * Input.MOUSE_SENS * this.sensitivity;
    const dy = this.lookY * Input.MOUSE_SENS * this.sensitivity;
    this.lookX = 0;
    this.lookY = 0;
    return { dx, dy };
  }

  consumeSubmit(): boolean {
    const want = this.edges.has('Enter') || this.edges.has('Space');
    this.edges.delete('Enter');
    this.edges.delete('Space');
    return want;
  }

  consume(code: string): boolean {
    if (this.edges.has(code)) {
      this.edges.delete(code);
      return true;
    }
    return false;
  }

  snapshot(): InputSnapshot {
    const k = this.keys;
    let forward = 0;
    let strafe = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) forward += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) forward -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) strafe += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) strafe -= 1;
    forward = Math.max(-1, Math.min(1, forward + this.touchMove.y));
    strafe = Math.max(-1, Math.min(1, strafe + this.touchMove.x));
    const run = k.has('ShiftLeft') || k.has('ShiftRight');
    return { forward, strafe, run };
  }
}
