import { AudioEngine } from '../core/AudioEngine';
import { Engine, webglSupported, type EngineStats } from '../core/Engine';
import { ExplorationLog } from '../core/ExplorationLog';
import { Input } from '../core/Input';
import type { Actions, AreaId, FrameOutput } from '../core/types';
import { UI } from '../ui/UI';
import { AREAS, AREA_ORDER } from '../worlds/areas';
import { FourDWorld } from '../worlds/FourDWorld';
import { HyperbolicWorld } from '../worlds/HyperbolicWorld';
import { NexusWorld } from '../worlds/NexusWorld';
import { PortalWorld } from '../worlds/PortalWorld';
import { SphericalWorld } from '../worlds/SphericalWorld';
import { UnknownWorld } from '../worlds/UnknownWorld';
import type { World, WorldHost } from '../worlds/World';

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Application shell: owns the engine, input, UI, log and audio, wires the
 * WorldHost services to worlds and runs area transitions (fade → dispose →
 * build with progress → enter). Also exposes a debug API for automated tests.
 */
export class App implements WorldHost {
  readonly engine: Engine;
  readonly ui: UI;
  readonly input: Input;
  readonly log: ExplorationLog;
  readonly audio: AudioEngine;
  readonly touch: boolean;
  world: World | null = null;
  worldId: AreaId | null = null;
  observing = false;
  started = false;
  transitioning = false;
  cursorMode = false;
  lastObservation: FrameOutput | null = null;
  private stats: EngineStats = { fps: 60, frameMs: 16.7, renderScale: 1, drawCalls: 0, triangles: 0 };
  private qualitySetting: 'high' | 'low' = 'high';
  private obsTimer = 0;
  private pauseOpenedAt = 0;
  private frameCount = 0;
  private startAreaArg: AreaId | null = null;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement, params: URLSearchParams) {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const uaTouch = 'ontouchstart' in window && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    this.touch = params.has('touch') ? params.get('touch') !== '0' : coarse || uaTouch;
    const areaParam = params.get('area');
    if (areaParam && (AREA_ORDER as string[]).includes(areaParam)) this.startAreaArg = areaParam as AreaId;

    this.log = new ExplorationLog();
    this.audio = new AudioEngine();
    this.engine = new Engine(canvas);
    if (params.get('quality') === 'low') this.qualitySetting = 'low';
    this.engine.setQuality(this.qualitySetting);
    this.input = new Input(canvas, () => this.touch);
    this.ui = new UI(root, {
      onStart: () => void this.start(),
      onResume: () => this.resume(),
      onToggleObservation: () => this.toggleObservation(),
      onOpenLog: () => this.openLog(),
      onGotoNexus: () => void this.gotoArea('nexus'),
      onQuality: (q) => this.setQuality(q),
      onSensitivity: (v) => {
        this.input.sensitivity = v;
      },
      onVolume: (v) => this.audio.setVolume(v),
      onMute: (m) => this.audio.setMuted(m),
      onResetLog: () => {
        this.log.reset();
        this.ui.toast('本机探索记录已重置', 'info');
        this.ui.resetObservationCache();
      },
      onJoystick: (x, y) => this.input.setTouchMove(x, y),
      onInteract: () => this.input.triggerInteract(),
      onLookTouch: (dx, dy) => this.input.addLook(dx, dy),
      onLogClose: () => this.onLogClosed(),
    });
    this.ui.setTouchMode(this.touch);
    this.ui.setQuality(this.qualitySetting);

    this.engine.onStats = (s) => {
      this.stats = s;
    };
    this.input.onFirstInteract = () => {
      void this.audio.start().then(() => {
        if (this.worldId) this.audio.setArea(this.worldId);
      });
    };
    this.input.onExitCursorMode = () => this.setCursorMode(false);
    this.input.onLockChange = (locked) => {
      if (!locked && this.started && !this.cursorMode && !this.ui.isPauseOpen && !this.ui.isLogOpen && !this.transitioning) {
        this.openPause();
      }
    };
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.log.flush();
    });
    this.engine.start((dt, time) => this.frame(dt, time));
  }

  /* ---------------------------------------------------------------- WorldHost */

  toast(text: string, kind: 'info' | 'discovery' = 'info'): void {
    this.ui.toast(text, kind);
  }

  discover(id: string, title: string): void {
    if (!this.worldId) return;
    if (this.log.discover(id, this.worldId, title)) {
      this.ui.toast(`发现 · ${title}`, 'discovery', 4200);
      this.audio.chime();
    }
  }

  gotoArea(area: AreaId): Promise<void> {
    return this.gotoAreaImpl(area);
  }

  isVisited(area: AreaId): boolean {
    return this.log.isVisited(area);
  }

  isObserving(): boolean {
    return this.observing;
  }

  footstep(strength = 1): void {
    this.audio.footstep(strength);
  }

  chime(): void {
    this.audio.chime();
  }

  whoosh(): void {
    this.audio.whoosh();
  }

  get panel(): HTMLDivElement {
    return this.ui.areaPanelEl;
  }

  setPanelOpen(open: boolean): void {
    this.ui.setAreaPanelOpen(open);
  }

  lowDetail(): boolean {
    return this.qualitySetting === 'low' || this.touch;
  }

  wasPressed(code: string): boolean {
    if (this.ui.isPauseOpen || this.ui.isLogOpen) return false;
    return this.input.consume(code);
  }

  toggleCursor(): void {
    this.setCursorMode(!this.cursorMode);
  }

  isCursorMode(): boolean {
    return this.cursorMode;
  }

  quality(): 'high' | 'low' {
    return this.qualitySetting;
  }

  /* ---------------------------------------------------------------- lifecycle */

  private async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    void this.audio.start();
    this.ui.hideEntry();
    this.ui.setHudVisible(true);
    const target = this.startAreaArg ?? 'nexus';
    this.startAreaArg = null;
    await this.gotoAreaImpl(target, true);
  }

  private createWorld(id: AreaId): World {
    switch (id) {
      case 'nexus':
        return new NexusWorld(this);
      case 'expanding':
        return new HyperbolicWorld(this);
      case 'return':
        return new SphericalWorld(this);
      case 'paradox':
        return new PortalWorld(this, 'paradox');
      case 'beyond':
        return new FourDWorld(this);
      case 'unbound':
        return new PortalWorld(this, 'corridor');
      case 'unknown':
        return new UnknownWorld(this);
    }
  }

  private async gotoAreaImpl(id: AreaId, instant = false): Promise<void> {
    if (this.transitioning) return;
    if (this.worldId === id && this.world) return;
    this.transitioning = true;
    this.ui.setPrompt(null);
    this.ui.hideError();
    this.input.exitLock();
    this.input.setEnabled(false);
    this.input.setTouchMove(0, 0);
    this.input.clearEdges();
    const info = AREAS[id];
    this.audio.whoosh();
    if (!instant) {
      this.ui.setFade(info.backdrop, true);
      await wait(500);
    }
    if (this.world) {
      this.world.dispose();
      this.world = null;
      this.worldId = null;
    }
    this.ui.setArea(info);
    this.ui.resetObservationCache();
    this.ui.beginLoading(info);
    await nextFrame();
    await wait(30);
    const world = this.createWorld(id);
    try {
      await world.build((p, label) => this.ui.setLoading(p, label));
    } catch (err) {
      console.error('World build failed', err);
      this.ui.showError(`空间构建失败：${(err as Error).message}`, { label: '返回枢纽', run: () => void this.gotoAreaImpl('nexus', true) });
      this.ui.endLoading();
      this.transitioning = false;
      return;
    }
    world.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    world.camera.updateProjectionMatrix();
    this.world = world;
    this.worldId = id;
    this.lastObservation = null;
    this.obsTimer = 1;
    this.log.visit(id);
    this.audio.setArea(id);
    world.onEnter();
    this.ui.endLoading();
    this.ui.setFade(info.backdrop, false);
    if (this.observing) this.ui.setObservationOpen(true);
    await wait(instant ? 60 : 320);
    this.input.setEnabled(true);
    this.transitioning = false;
    // expose for debugging / tests
    document.body.dataset.area = id;
    if (this.touch) this.ui.toast(`已进入 ${info.index} · ${info.cn}`, 'info', 2200);
  }

  private onResize(): void {
    this.engine.resize(window.innerWidth, window.innerHeight);
    if (this.world) {
      this.world.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      this.world.camera.updateProjectionMatrix();
    }
  }

  /* ---------------------------------------------------------------- pauses & modals */

  private openPause(): void {
    if (this.transitioning || !this.started) return;
    this.pauseOpenedAt = performance.now();
    this.ui.openPause();
    this.ui.setPrompt(null);
    this.input.setEnabled(false);
    this.input.exitLock();
    this.input.setTouchMove(0, 0);
    this.input.clearEdges();
    this.log.flush();
  }

  private resume(): void {
    if (!this.ui.isPauseOpen) return;
    this.ui.closePause();
    this.input.setEnabled(true);
    this.input.clearEdges();
    if (!this.touch && !this.cursorMode) this.input.requestLock();
  }

  private openLog(): void {
    this.input.setEnabled(false);
    this.input.exitLock();
    this.ui.setPrompt(null);
    this.log.flush();
    this.ui.openLog(this.log);
  }

  private onLogClosed(): void {
    if (this.ui.isPauseOpen) return; // pause menu handles input state
    if (this.started && !this.transitioning) {
      this.input.setEnabled(true);
      this.input.clearEdges();
      if (!this.touch && !this.cursorMode) this.input.requestLock();
    }
  }

  private onEscape(): void {
    if (this.ui.isLogOpen) {
      this.ui.dismissLog();
      return;
    }
    if (this.ui.isPauseOpen) {
      if (performance.now() - this.pauseOpenedAt < 320) return;
      this.resume();
      return;
    }
    this.openPause();
  }

  toggleObservation(): void {
    this.setObserving(!this.observing);
  }

  setObserving(v: boolean): void {
    this.observing = v;
    this.ui.setObservationOpen(v);
    if (v && this.lastObservation) this.ui.updateObservation(this.lastObservation.observation, this.engine.fps);
  }

  setQuality(q: 'high' | 'low'): void {
    this.qualitySetting = q;
    this.engine.setQuality(q);
    this.ui.setQuality(q);
    this.ui.toast(q === 'low' ? '画质：低（降低分辨率，适合移动设备）· 进入空间后重新生成细节' : '画质：高（自适应分辨率，目标 60 FPS）', 'info', 2600);
    this.log.flush();
  }

  setCursorMode(on: boolean): void {
    this.cursorMode = on;
    this.input.setCursorMode(on);
    if (on) {
      this.ui.toast('已释放鼠标：可操作面板滑块 · 按 C 或点击画面重新锁定视角', 'info', 3000);
    } else {
      this.ui.toast('已重新锁定鼠标视角', 'info', 1800);
    }
  }

  /* ---------------------------------------------------------------- frame loop */

  private frame(dt: number, time: number): void {
    this.frameCount++;
    if (!this.started || !this.world || this.transitioning) return;
    if (this.input.consume('Escape')) this.onEscape();
    if (!this.ui.isPauseOpen && !this.ui.isLogOpen && this.input.consume('Tab')) this.toggleObservation();
    const modal = this.ui.isPauseOpen || this.ui.isLogOpen;
    if (modal) {
      this.input.consumeLook();
      this.engine.render(this.world.scene, this.world.camera);
      return;
    }
    const snap = this.input.snapshot();
    const look = this.input.consumeLook();
    const actions: Actions = { interact: this.input.consume('KeyE') };
    let out: FrameOutput;
    try {
      out = this.world.update(dt, snap, look, actions, time);
    } catch (err) {
      console.error('World update failed', err);
      this.ui.showError(`运行错误：${(err as Error).message}`, { label: '返回枢纽', run: () => void this.gotoAreaImpl('nexus', true) });
      this.transitioning = false;
      return;
    }
    this.lastObservation = out;
    this.ui.setPrompt(out.prompt);
    this.ui.setReticleHot(Boolean(out.prompt));
    this.log.tick(dt);
    this.obsTimer += dt;
    if (this.obsTimer >= 0.1) {
      this.obsTimer = 0;
      if (this.ui.observationOpen) this.ui.updateObservation(out.observation, this.engine.fps);
    }
    this.engine.render(this.world.scene, this.world.camera);
  }

  /* ---------------------------------------------------------------- debug API */

  debugApi(): Record<string, unknown> {
    return {
      gotoArea: (a: AreaId) => this.gotoAreaImpl(a),
      area: () => this.worldId,
      pose: () => this.world?.debugPose?.() ?? null,
      setLook: (yaw: number, pitch: number) => this.world?.debugSetLook?.(yaw, pitch),
      teleport: (x: number, z: number) => this.world?.debugTeleport?.(x, z),
      observation: () => this.lastObservation?.observation ?? null,
      prompt: () => this.lastObservation?.prompt ?? null,
      state: () => ({
        area: this.worldId,
        started: this.started,
        observing: this.observing,
        paused: this.ui.isPauseOpen,
        logOpen: this.ui.isLogOpen,
        transitioning: this.transitioning,
        cursorMode: this.cursorMode,
        touch: this.touch,
        fps: this.engine.fps,
        renderScale: this.engine.renderScale,
        drawCalls: this.stats.drawCalls,
        triangles: this.stats.triangles,
        log: this.log.summary(),
        frame: this.frameCount,
        prompt: this.lastObservation?.prompt ?? null,
      }),
      setObserving: (v: boolean) => this.setObserving(v),
      press: (code: string) => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code }));
      },
      keyDown: (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code })),
      keyUp: (code: string) => window.dispatchEvent(new KeyboardEvent('keyup', { code })),
      pause: () => this.openPause(),
      resume: () => this.resume(),
      setCursorMode: (on: boolean) => this.setCursorMode(on),
      setQuality: (q: 'high' | 'low') => this.setQuality(q),
      log: () => this.log.exportJson(),
      resetLog: () => this.log.reset(),
      rendererInfo: () => ({ ...this.stats }),
    };
  }
}

export function boot(): void {
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  const root = document.getElementById('ui') as HTMLElement | null;
  if (!canvas || !root) throw new Error('页面结构缺失：找不到 #stage 或 #ui');
  const params = new URLSearchParams(window.location.search);
  if (!webglSupported()) {
    root.innerHTML = '';
    const div = document.createElement('div');
    div.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:40px;text-align:center;font-size:15px;line-height:1.8;color:#f3f1ed;background:#07080b;pointer-events:auto';
    div.innerHTML =
      'BEYOND EUCLID 需要 WebGL 才能运行。<br/>请使用最新版 Chrome、Edge 或 Safari，并在浏览器设置中启用硬件加速 / WebGL。';
    root.appendChild(div);
    return;
  }
  const app = new App(canvas, root, params);
  (window as unknown as { __beyondEuclid?: Record<string, unknown> }).__beyondEuclid = app.debugApi();
}
