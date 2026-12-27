import type * as THREE from 'three';
import { AudioEngine } from '../core/AudioEngine';
import { Engine, webglSupported, type EngineStats } from '../core/Engine';
import { ExplorationLog } from '../core/ExplorationLog';
import { Input } from '../core/Input';
import type { Actions, AreaId, FrameOutput } from '../core/types';
import { Expedition } from '../game/Expedition';
import { GameState } from '../game/GameState';
import { InteractionSystem } from '../game/InteractionSystem';
import { CONSOLE_ORDER } from '../game/Survey';
import type { PlayerPose, PuzzleEvent, SaveReason } from '../game/types';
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
  get renderer(): THREE.WebGLRenderer {
    return this.engine.renderer;
  }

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
  private readonly game = new GameState();
  private readonly expedition = new Expedition(this.game);
  private readonly interaction = new InteractionSystem();
  private canContinue = false;
  private activeSeconds = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement, params: URLSearchParams) {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const uaTouch = 'ontouchstart' in window && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    this.touch = params.has('touch') ? params.get('touch') !== '0' : coarse || uaTouch;
    const areaParam = params.get('area');
    if (areaParam && (AREA_ORDER as string[]).includes(areaParam)) this.startAreaArg = areaParam as AreaId;

    this.log = new ExplorationLog();
    const saved = this.game.current;
    this.canContinue = !this.game.saves.lastError && (this.game.saves.hasSave() || this.game.saves.lastReason !== null);
    this.game.capture = (data) => {
      if (this.world && this.worldId === data.area) {
        data.player.pose = this.world.capturePose();
        data.timers.explorationSeconds = this.activeSeconds;
      }
    };
    this.audio = new AudioEngine();
    this.engine = new Engine(canvas);
    if ((params.get('quality') ?? saved.settings.quality) === 'low') this.qualitySetting = 'low';
    this.engine.setQuality(this.qualitySetting);
    this.input = new Input(canvas, () => this.touch);
    this.input.setEnabled(false);
    this.ui = new UI(root, {
      onNewGame: () => void this.start(false),
      onCampaign: () => void this.start(false, true),
      onSurvey: (code) => this.input.triggerSurvey(code),
      onContinue: () => void this.start(true),
      onPause: () => this.openPause(),
      onSaveGame: () => {
        this.saveProgress('manual');
        this.ui.saveFeedback(this.game.saves.stored);
      },
      onReturnToMenu: () => this.returnToMenu(),
      onHint: () => {
        const task = this.taskId;
        if (task) this.expedition.hints.request(task);
        this.refreshTask();
      },
      onResume: () => this.resume(),
      onToggleObservation: () => this.toggleObservation(),
      onOpenLog: () => this.openLog(),
      onGotoNexus: () => void this.gotoArea('nexus'),
      onQuality: (q) => this.setQuality(q),
      onSensitivity: (v) => {
        this.input.sensitivity = v;
        this.setting('sensitivity', v);
      },
      onVolume: (v) => {
        this.audio.setVolume(v);
        this.setting('volume', v);
      },
      onMute: (m) => {
        this.audio.setMuted(m);
        this.setting('muted', m);
      },
      onResetLog: () => {
        this.log.reset();
        this.game.reset();
        this.canContinue = false;
        this.qualitySetting = params.get('quality') === 'low' ? 'low' : 'high';
        this.engine.setQuality(this.qualitySetting);
        this.ui.setSaveAvailable(false);
        this.applySettings();
        if (!this.game.saves.stored) this.ui.showError('无法清除浏览器存档，请检查本机存储权限。');
      },
      onJoystick: (x, y) => this.input.setTouchMove(x, y),
      onInteract: () => this.input.triggerInteract(),
      onLookTouch: (dx, dy) => this.input.addLook(dx, dy),
      onLogClose: () => this.onLogClosed(),
      onEndingContinue: () => this.closeEnding(),
    });
    this.ui.setTouchMode(this.touch);
    this.ui.setSaveAvailable(this.canContinue, this.game.saves.lastError);
    this.applySettings();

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
      if (document.hidden) this.saveProgress('interval');
    });
    window.addEventListener('pagehide', () => this.saveProgress('interval'));
    this.engine.start((dt, time) => this.frame(dt, time));
  }

  /* ---------------------------------------------------------------- WorldHost */

  toast(text: string, kind: 'info' | 'discovery' = 'info'): void {
    this.ui.toast(text, kind);
  }

  discover(id: string, title: string): void {
    if (!this.worldId) return;
    this.log.discover(id, this.worldId, title);
    if (!this.expedition.discoveries.has(id) && this.expedition.discoveries.discover(id, { area: this.worldId, title }).firstTime) {
      this.ui.toast(`发现 · ${title}`, 'discovery', 4200);
      this.audio.chime();
    }
  }

  get taskId(): string | undefined {
    // Area side quest first; while the main line runs its stage stays visible even from
    // another area (e.g. "report" is shown in 01 so the visitor knows to carry it back).
    return this.worldId
      ? (this.expedition.activeFor(this.worldId) ?? this.expedition.active)?.id
      : this.expedition.active?.id;
  }

  get campaign(): boolean {
    return this.game.campaign;
  }

  get signals(): number {
    return this.game.signals;
  }

  echoCount(): number {
    return this.expedition.echoCount();
  }

  echoTotal(): number {
    return this.expedition.echoTotal();
  }

  echoDone(area: AreaId): boolean {
    return this.expedition.echoStatus(area)?.done ?? false;
  }

  echoActive(area: AreaId): boolean {
    return this.expedition.echoStatus(area)?.active ?? false;
  }

  sideProgress(id: string): number {
    return this.game.sideProgress(id);
  }

  lockReason(area: AreaId): string | null {
    return this.expedition.lockReason(area);
  }

  submit(event: PuzzleEvent): void {
    if (!this.worldId) return;
    const title = (this.expedition.activeFor(this.worldId) ?? this.expedition.active)?.title;
    const echoesBefore = this.expedition.echoCount();
    const areaEchoBefore = this.expedition.echoStatus(this.worldId);
    const result = this.expedition.submit(this.worldId, event);
    if (result?.solved) {
      this.refreshTask();
      const complete = this.expedition.complete;
      const feedback = result.id === 'calibrate' ? '回波锁定 · 02 归返之境已开放' : `完成 · ${title}`;
      const tail = complete && !this.taskId ? ' · 旅途已归档' : '';
      this.ui.toast(feedback + tail, 'discovery');
      this.audio.chime();
      // Restoring an echo is the chapter-level beat of the campaign.
      const echoesAfter = this.expedition.echoCount();
      const areaEchoAfter = this.expedition.echoStatus(this.worldId);
      if (echoesAfter > echoesBefore && areaEchoBefore && areaEchoAfter?.done) {
        this.ui.toast(`回声已稳定 · ${areaEchoAfter.title}（${echoesAfter} / ${this.expedition.echoTotal()}）`, 'discovery', 4400);
        if (echoesAfter === this.expedition.echoTotal()) {
          this.ui.toast('折界闭合 · 06 曲率核心已开启', 'discovery', 5200);
        }
      }
      if (result.id === 'core-ignite') this.openEnding();
    } else if (result?.feedback) {
      this.ui.toast(result.feedback);
      if (result.progress) this.audio.chime();
    }
  }

  private refreshTask(): void {
    if (!this.worldId) return;
    // Side quests are active only after the main line; show their goal and hints too.
    const stage = this.expedition.activeFor(this.worldId) ?? this.expedition.active;
    const used = stage ? this.expedition.hints.usedLevel(stage.id) ?? 0 : 0;
    this.ui.setObjective(this.expedition.objective(this.worldId));
    this.ui.setEchoes(this.expedition.echoes(), this.campaign);
    this.ui.setTask(stage?.goal ?? '折界已重新开启 · 继续探索未读空间。', stage ? Object.values(stage.hints).slice(0, used) : [], !!stage);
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

  private setting(key: string, value: number | string | boolean): void {
    this.game.setSetting(key, value, this.canContinue);
  }

  private applySettings(): void {
    const settings = this.game.current.settings;
    const sensitivity = typeof settings.sensitivity === 'number' ? Math.min(2, Math.max(0.4, settings.sensitivity)) : 1;
    const volume = typeof settings.volume === 'number' ? Math.min(1, Math.max(0, settings.volume)) : 0.6;
    this.input.sensitivity = sensitivity;
    this.audio.setVolume(volume);
    this.audio.setMuted(settings.muted === true);
    this.ui.setQuality(this.qualitySetting);
    this.ui.setSensitivity(sensitivity);
    this.ui.setVolume(volume);
    this.ui.setMuted(settings.muted === true);
  }

  private saveProgress(reason: SaveReason): void {
    this.log.flush();
    if (this.started && this.world && !this.transitioning) this.game.save(reason);
  }

  private returnToMenu(): void {
    if (this.transitioning || !this.started) return;
    this.saveProgress('manual');
    this.started = false;
    this.input.setEnabled(false);
    this.input.exitLock();
    this.cursorMode = false;
    this.input.setCursorMode(false);
    this.input.clearEdges();
    this.setObserving(false);
    this.world?.dispose();
    this.world = null;
    this.worldId = null;
    this.lastObservation = null;
    delete document.body.dataset.area;
    this.ui.showEntryMenu();
    this.ui.setSaveAvailable(true);
    if (!this.game.saves.stored) this.ui.showError('无法写入本机。仍可继续，关闭页面后本次进度会丢失。');
  }

  private async start(resume: boolean, campaign = false): Promise<void> {
    if (this.started || (resume && !this.canContinue)) return;
    if (!resume && (this.canContinue || this.game.saves.lastError) && !window.confirm('开始新游戏将覆盖当前任务与位置，保留到访记录。确定继续吗？')) return;
    const data = resume ? this.game.current : this.game.newGame(campaign);
    this.activeSeconds = data.timers.explorationSeconds ?? 0;
    this.canContinue = true;
    this.started = true;
    void this.audio.start();
    this.ui.hideEntry();
    this.ui.setHudVisible(true);
    const requested = resume ? data.area : campaign ? 'nexus' : this.startAreaArg ?? 'nexus';
    const target = this.lockReason(requested) ? 'nexus' : requested;
    this.startAreaArg = null;
    await this.gotoAreaImpl(target, true, resume && target === data.area ? data.player.pose : undefined);
    if (!this.game.saves.stored) this.ui.toast('浏览器无法保存进度，关闭页面后本次探索会丢失。', 'info', 6000);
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

  private async gotoAreaImpl(id: AreaId, instant = false, restored?: PlayerPose): Promise<void> {
    if (this.transitioning || !this.started) return;
    if (this.worldId === id && this.world) return;
    const locked = this.lockReason(id);
    if (locked) {
      this.ui.toast(locked);
      return;
    }
    this.saveProgress('area-change');
    this.transitioning = true;
    this.ui.setPrompt(null);
    this.ui.setResonance(null);
    this.ui.setSurvey();
    this.ui.hideError();
    this.input.exitLock();
    this.input.setEnabled(false);
    this.cursorMode = false;
    this.input.setCursorMode(false);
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
      if (restored) world.restorePose(restored);
    } catch (err) {
      world.dispose();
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
    this.expedition.enter(id);
    this.refreshTask();
    this.audio.setArea(id);
    world.onEnter();
    this.ui.endLoading();
    this.ui.setFade(info.backdrop, false);
    if (!restored) this.ui.showChapter(info);
    if (this.observing) this.ui.setObservationOpen(true);
    await wait(instant ? 60 : 320);
    this.input.clearEdges();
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
    this.ui.setResonance(null);
    this.ui.setSurvey();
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

  openLog(): void {
    if (this.transitioning) return;
    this.input.setEnabled(false);
    this.input.setTouchMove(0, 0);
    this.input.clearEdges();
    this.ui.setPrompt(null);
    this.ui.setResonance(null);
    this.log.flush();
    this.ui.openLog(this.log, this.expedition.logs.list(), this.started);
    this.input.exitLock();
  }

  private onLogClosed(): void {
    if (this.ui.isPauseOpen) return; // pause menu handles input state
    if (this.started && !this.transitioning) {
      this.input.setEnabled(true);
      this.input.clearEdges();
      if (!this.touch && !this.cursorMode) this.input.requestLock();
    }
  }

  /** The geometric core has started: show the research-complete screen as a modal. */
  private openEnding(): void {
    const progress = this.game.current.progress;
    const summary = this.log.summary();
    this.ui.setPrompt(null);
    this.ui.setResonance(null);
    this.input.setEnabled(false);
    this.input.setTouchMove(0, 0);
    this.input.clearEdges();
    this.input.exitLock();
    this.log.flush();
    this.ui.showEnding([
      { value: `${progress.solvedPuzzles.length}`, label: '已完成的空间试炼' },
      { value: `${summary.visited} / ${summary.totalAreas}`, label: '已到访空间' },
      { value: `${progress.discoveries.length}`, label: '已发现结构' },
      { value: `${Object.keys(progress.hintsUsed).length}`, label: '借助过提示的试炼' },
    ]);
  }

  private closeEnding(): void {
    if (!this.ui.isEndingOpen) return;
    this.ui.hideEnding();
    if (this.started && !this.transitioning) {
      this.input.setEnabled(true);
      this.input.clearEdges();
      if (!this.touch && !this.cursorMode) this.input.requestLock();
    }
  }

  private onEscape(): void {
    if (this.ui.isEndingOpen) {
      this.closeEnding();
      return;
    }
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
    this.setting('quality', q);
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
    if (!this.started) {
      if (this.input.consume('Escape')) this.ui.dismissEntryPanel();
      return;
    }
    if (!this.world || this.transitioning) return;
    if (this.input.consume('Escape')) this.onEscape();
    if (!this.ui.isPauseOpen && !this.ui.isLogOpen && this.input.consume('Tab')) this.toggleObservation();
    const modal = this.ui.isPauseOpen || this.ui.isLogOpen || this.ui.isEndingOpen;
    if (modal) {
      this.input.consumeLook();
      this.engine.render(this.world.scene, this.world.camera);
      return;
    }
    const snap = this.input.snapshot();
    const look = this.input.consumeLook();
    const key = CONSOLE_ORDER.map((_, index) => this.input.consume(`Digit${index + 1}`)).indexOf(true);
    const picking = key >= 0 && ((this.taskId === 'triangulate' && this.worldId === 'expanding')
      || (this.taskId === 'sphere-choice' && this.worldId === 'return')
      || (this.taskId === 'paradox-sight' && this.worldId === 'paradox'));
    // The 300 ms cooldown protects E from double taps. Digit choices are a different control:
    // an explicit 1/2/3 key press must never be swallowed just because it followed another one
    // quickly (e.g. retrying a wrong gate within 300 ms).
    const ePressed = this.interaction.consume(this.input.consume('KeyE'), performance.now());
    const pressed = ePressed || picking;
    const actions: Actions = {
      interact: ePressed && !this.world.interactables,
      signal: picking ? (this.taskId === 'triangulate' ? CONSOLE_ORDER[key] : key) : undefined,
      orient: this.input.consume('KeyQ'),
    };
    let out: FrameOutput;
    try {
      out = this.world.update(dt, snap, look, actions, time);
      const focus = this.world.interactables && this.interaction.nearest(this.world.interactables);
      if (focus) {
        out.prompt = focus.prompt();
        if (pressed && !picking) focus.onInteract();
      }
    } catch (err) {
      console.error('World update failed', err);
      this.ui.showError(`运行错误：${(err as Error).message}`, { label: '返回枢纽', run: () => void this.gotoAreaImpl('nexus', true) });
      this.transitioning = false;
      return;
    }
    if (this.transitioning || this.ui.isLogOpen || this.ui.isEndingOpen) return;
    this.lastObservation = out;
    this.ui.setSurvey(out.survey);
    this.ui.setPrompt(out.prompt);
    this.ui.setResonance(this.ui.isPauseOpen ? null : out.resonance ?? null);
    this.ui.setReticleHot(Boolean(out.prompt));
    this.log.tick(dt);
    this.activeSeconds += dt;
    this.game.tick(dt * 1000);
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
        task: this.taskId ?? 'complete',
        campaign: this.campaign,
        echoes: this.expedition.echoCount(),
        echoesTotal: this.expedition.echoTotal(),
        signals: this.signals,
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
      /** Test-only: settle stages through the normal settlement path (campaign fixtures). */
      debugGrant: (ids: string[]) => this.expedition.debugSolve(ids),
      echoList: () => this.expedition.echoes(),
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
      'BEYOND EUCLID 需要 WebGL 2 才能运行。<br/>当前浏览器或设备没有提供可用的 WebGL 2 上下文。<br/>请使用最新版 Chrome、Edge、Firefox 或 Safari，并在浏览器设置中启用硬件加速；<br/>远程桌面、虚拟机或禁用了 GPU 的环境可能无法创建 WebGL 2 上下文。';
    root.appendChild(div);
    return;
  }
  const app = new App(canvas, root, params);
  (window as unknown as { __beyondEuclid?: Record<string, unknown> }).__beyondEuclid = app.debugApi();
}
