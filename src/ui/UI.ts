import { AREAS, AREA_ORDER } from '../worlds/areas';
import { formatDuration, type ExplorationLog } from '../core/ExplorationLog';
import type { AreaInfo, ObservationData, SurveyDisplay } from '../core/types';
import { CONSOLE_ORDER, SIGNAL_NAMES } from '../game/Survey';
import type { LogCategory, LogEntry } from '../game/types';
import type { SaveLoadError } from '../game/SaveManager';

export interface UIHandlers {
  onPause(): void;
  onHint(): void;
  /** Start a fresh run, clearing the game save while keeping the field log. */
  onNewGame(): void;
  onCampaign(): void;
  onSurvey(code: string): void;
  /** Continue the versioned game save when one is available. */
  onContinue(): void;
  onResume(): void;
  onToggleObservation(): void;
  onOpenLog(): void;
  onGotoNexus(): void;
  onQuality(q: 'high' | 'low'): void;
  onSensitivity(v: number): void;
  onVolume(v: number): void;
  onMute(m: boolean): void;
  onResetLog(): void;
  /** Save the current game state from the pause menu. */
  onSaveGame(): void;
  /** Return to the entry menu without closing the application. */
  onReturnToMenu(): void;
  onJoystick(x: number, y: number): void;
  onInteract(): void;
  onLookTouch(dx: number, dy: number): void;
  onLogClose(): void;
  /** Dismiss the research-complete screen and return to the current space. */
  onEndingContinue(): void;
}

const HINTS = `
  <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动</span>
  <span><kbd>Shift</kbd> 加速</span>
  <span><kbd>鼠标</kbd> 视角</span>
  <span><kbd>E</kbd> 交互</span>
  <span><kbd>Tab</kbd> 几何观察</span>
  <span><kbd>Esc</kbd> 菜单</span>
`;

const CATEGORIES: Record<LogCategory, string> = {
  map: '区域地图', space: '空间发现', geometry: '几何档案', experiment: '实验日志', task: '任务记录', puzzle: '谜题记录',
};

export class UI {
  readonly root: HTMLElement;
  areaPanelEl!: HTMLDivElement;
  private readonly handlers: UIHandlers;
  private entryEl!: HTMLDivElement;
  private hudEl!: HTMLDivElement;
  private loadingEl!: HTMLDivElement;
  private fadeEl!: HTMLDivElement;
  private promptEl!: HTMLDivElement;
  private toastsEl!: HTMLDivElement;
  private obsEl!: HTMLDivElement;
  private pauseEl!: HTMLDivElement;
  private logEl!: HTMLDivElement;
  private errorEl!: HTMLDivElement;
  private areaTagEl!: HTMLDivElement;
  private btnObserve!: HTMLButtonElement;
  private btnPause!: HTMLButtonElement;
  private btnContinue!: HTMLButtonElement;
  private btnNewGame!: HTMLButtonElement;
  private reticleEl!: HTMLDivElement;
  private objectiveEl!: HTMLDivElement;
  private interactBtn!: HTMLButtonElement;
  private pauseGotoBtn!: HTMLButtonElement;
  private pauseQualityBtns!: HTMLButtonElement[];
  private pauseMuteBtn!: HTMLButtonElement;
  private pauseResetBtn!: HTMLButtonElement;
  private sensInput!: HTMLInputElement;
  private sensOut!: HTMLOutputElement;
  private volInput!: HTMLInputElement;
  private volOut!: HTMLOutputElement;
  private promptKeyEl!: HTMLSpanElement;
  private promptTextEl!: HTMLSpanElement;
  private fadeTimer = 0;
  private pauseOpen = false;
  private logOpen = false;
  private endingOpen = false;
  private obsOpen = false;
  private lastObsHtml = '';
  private isTouchMode = false;
  private survey!: HTMLElement;
  private signalButtons!: HTMLButtonElement[];

  constructor(root: HTMLElement, handlers: UIHandlers) {
    this.root = root;
    this.handlers = handlers;
    this.build();
  }

  private $(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`UI element #${id} missing`);
    return el;
  }

  private build(): void {
    this.root.innerHTML = `
      <div class="entry" id="entry">
        <svg class="entry-orbit" viewBox="-240 -240 480 480" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="0.65">
          <circle r="219" stroke-dasharray="1 5" /><circle r="204"/><circle r="192" stroke-opacity=".35"/>
          ${Array.from({ length: 24 }, (_, index) => `<ellipse rx="180" ry="69" transform="rotate(${index * 7.5})" stroke-opacity=".52"/>`).join('')}
          <path d="M-235 0H235M0 -235V235" stroke-opacity=".35"/><circle r="5" fill="currentColor"/>
          <circle cx="144.25" cy="-144.25" r="4" fill="currentColor" />
        </svg>
        <div class="entry-inner">
          <div class="entry-kicker">Geometry field station · 01</div>
          <h1>BEYOND EUCLID<span>非欧几何研究站</span></h1>
          <p class="entry-lede">
            在双曲空间里，眼前的中点真的是路程的一半吗？<br />
            在<strong>无限回廊</strong>点亮三座光碑，找到中继点，把回波送回研究站。<br />
            选择自由探索，可直接进入全部七个空间。
          </p>
          <div class="entry-actions">
            <button class="btn-primary entry-continue" id="btn-continue" type="button" hidden>继续游戏<span class="arrow"></span></button>
            <button class="btn-primary" id="btn-mission" type="button">研究任务 · 无限回廊<span class="arrow"></span></button>
            <button class="btn-secondary" id="btn-start" type="button">自由探索</button>
            <div class="entry-note">
              电脑优先，兼容手机（横屏体验更佳）<br />
              建议佩戴耳机 · 首次点击画面后鼠标将锁定视角
            </div>
          </div>
          <nav class="entry-links" aria-label="主菜单">
            <button type="button" id="entry-log">研究档案</button>
            <button type="button" id="entry-settings">游戏设置</button>
            <button type="button" id="entry-about">关于</button>
          </nav>
          <div id="save-warning" role="status"></div>
          <div class="entry-meta">
            <div><b>01 · 双曲空间 H³</b><span>K = −1 · 双曲面模型计算 / 庞加莱球显示</span></div>
            <div><b>02 · 球面空间 S³</b><span>K = +1 · 沿测地线 2π 回到原点</span></div>
            <div><b>03 · 拓扑连接</b><span>欧氏房间 + 刚体粘合门洞（非曲率）</span></div>
            <div><b>04 · 四维结构</b><span>超立方体的投影、旋转与三维截面</span></div>
          </div>
        </div>
        <div class="entry-foot">Field study 01<br />Hyperbolic distance</div>
      </div>

      <div class="hud" id="hud">
        <div class="hud-scrim-top"></div>
        <div class="hud-top">
          <div class="area-tag" id="area-tag"></div>
          <div class="hud-actions">
            <button class="icon-btn" id="btn-observe" type="button">◎ <span class="label-long">几何观察</span><span class="kbd-mini">Tab</span></button>
            <button class="icon-btn" id="btn-log" type="button">◫ <span class="label-long">探索记录</span></button>
            <button class="icon-btn" id="btn-pause" type="button">☰ <span class="label-long">菜单</span><span class="kbd-mini">Esc</span></button>
          </div>
        </div>
        <div class="reticle" id="reticle"></div>
        <div class="objective" id="objective" aria-live="polite"></div>
        <div class="prompt" id="prompt"><span class="key" id="prompt-key">E</span><span id="prompt-text"></span></div>
        <div id="survey" hidden>
          <div id="signals">
            <div class="signal-label">信标<br />测地距离<br />球图半径</div>
            ${CONSOLE_ORDER.map((index, slot) => `<button type="button" data-signal="${index}">
              <span><kbd>${slot + 1}</kbd>${SIGNAL_NAMES[index]}</span><b></b><small></small>
            </button>`).join('')}
          </div>
          <button type="button" id="orient"><kbd>Q</kbd> 测向 · <b></b><span></span></button>
        </div>
        <div class="toasts" id="toasts"></div>
        <div class="hints">${HINTS}</div>

        <div class="obs-panel" id="obs-panel" data-interactive>
          <div class="obs-head">
            <span class="title">几何观察 · Observation</span>
            <span class="fps" id="obs-fps">— FPS</span>
          </div>
          <div id="obs-body"></div>
        </div>

        <div class="area-panel" id="area-panel"></div>

        <div class="touch-controls" id="touch-controls">
          <div class="lookpad" id="lookpad"></div>
          <div class="joy" id="joy"><div class="joy-knob" id="joy-knob"></div></div>
          <button class="interact-btn" id="btn-interact" type="button">交互</button>
        </div>

        <div class="rotate-hint">请将设备横置 · 横屏能获得完整的空间视野</div>
      </div>

      <div class="fade" id="fade"></div>

      <div class="loading" id="loading">
        <div class="brand">BEYOND EUCLID</div>
        <div class="area" id="loading-area"></div>
        <div class="bar"><i id="loading-bar"></i></div>
        <div class="label" id="loading-label">准备中…</div>
      </div>

      <div class="modal" id="pause">
        <div class="card" role="dialog" aria-modal="true" aria-label="菜单">
          <div class="play-only">
          <div class="card-kicker">Paused · 当前任务</div>
          <div class="task-line"><h2 id="task-text"></h2><button type="button" id="pause-hint" class="icon-btn"></button></div>
          <div id="task-hints" aria-live="polite"></div>
          <div class="menu-list">
            <button class="menu-btn primary" id="pause-resume" type="button">继续探索 <span class="sub">Esc</span></button>
            <button class="menu-btn" id="pause-observe" type="button">几何观察模式 <span class="sub">Tab · 显示数学结构与数据</span></button>
            <button class="menu-btn" id="pause-log" type="button">探索记录 <span class="sub">已到访空间与发现</span></button>
            <button class="menu-btn" id="pause-save" type="button">保存进度 <span class="sub" id="save-status" role="status">写入本机存档</span></button>
            <button class="menu-btn" id="pause-nexus" type="button">返回枢纽 <span class="sub">THE NEXUS</span></button>
            <button class="menu-btn" id="pause-menu" type="button">返回主菜单 <span class="sub">保留当前存档</span></button>
          </div>
          </div>
          <div class="settings-section">
          <div class="card-kicker">Settings · 体验设置</div>
          <div class="setting">
            <span>画质</span>
            <div class="right">
              <div class="seg" id="quality-seg">
                <button type="button" data-q="high" class="on">高 · 60 FPS 目标</button>
                <button type="button" data-q="low">低 · 省电</button>
              </div>
            </div>
          </div>
          <div class="setting">
            <span>视角灵敏度</span>
            <div class="right"><input id="sens" type="range" min="0.4" max="2" step="0.1" value="1" /><output id="sens-out">1.0</output></div>
          </div>
          <div class="setting">
            <span>环境音</span>
            <div class="right"><input id="vol" type="range" min="0" max="1" step="0.05" value="0.6" /><output id="vol-out">60%</output></div>
          </div>
          <div class="setting">
            <span>静音</span>
            <div class="right"><button class="icon-btn" id="mute-btn" type="button">声音：开</button></div>
          </div>
          <div class="setting entry-only">
            <span>本机存档</span>
            <div class="right"><button class="icon-btn" id="reset-btn" type="button">清除进度和记录</button></div>
          </div>
          </div>
          <div class="about">
            <div class="card-kicker">Beyond Euclid · 关于</div>
            <b>关于数学真实性：</b>当前区域的所有几何数据都来自实时引擎计算。观察面板中的坐标、测地线、距离与角度均为真实数值；
            拓扑区域与四维区域会明确标注其局部几何为欧氏空间，不以视觉伪装冒充非欧曲率。
          </div>
          <div class="card-foot">BEYOND EUCLID · 进度与探索记录只保存在本机浏览器</div>
          <button class="menu-btn primary entry-only" type="button" id="settings-close">返回主菜单</button>
        </div>
      </div>

      <div class="modal" id="log">
        <div class="card wide" role="dialog" aria-modal="true" aria-label="探索记录">
          <div class="card-kicker">Field Notes · 探索记录</div>
          <h2>研究档案</h2>
          <p class="lede">统计汇总本机历次探索。任务、发现与实验按当前进度归档。</p>
          <div id="log-body"></div>
          <div class="menu-list" style="margin-top: 18px; margin-bottom: 0">
            <button class="menu-btn primary" id="log-close" type="button">返回空间</button>
          </div>
        </div>
      </div>

      <div class="modal" id="ending" aria-label="几何核心已启动">
        <div class="card" role="dialog" aria-modal="true" aria-label="研究完成">
          <div class="card-kicker">Core online · 几何核心</div>
          <h2>几何核心已启动</h2>
          <p class="lede">三种曲率在同一张实验台上对齐：E³ 的内角和恒为 180°，S³ 盈余，H³ 亏损。双曲测距、球面归返、拓扑闭环、四维截面与扭转和乐的研究档案都已归档。</p>
          <div class="log-summary" id="ending-stats"></div>
          <div class="menu-list" style="margin-top: 18px; margin-bottom: 0">
            <button class="menu-btn primary" id="ending-continue" type="button">继续探索 <span class="sub">留在未知之境</span></button>
            <button class="menu-btn" id="ending-menu" type="button">返回主菜单 <span class="sub">保留当前存档</span></button>
          </div>
        </div>
      </div>

      <div class="error-banner" id="error-banner"></div>
    `;

    this.entryEl = this.$('entry') as HTMLDivElement;
    this.hudEl = this.$('hud') as HTMLDivElement;
    this.loadingEl = this.$('loading') as HTMLDivElement;
    this.fadeEl = this.$('fade') as HTMLDivElement;
    this.promptEl = this.$('prompt') as HTMLDivElement;
    this.toastsEl = this.$('toasts') as HTMLDivElement;
    this.obsEl = this.$('obs-panel') as HTMLDivElement;
    this.pauseEl = this.$('pause') as HTMLDivElement;
    this.logEl = this.$('log') as HTMLDivElement;
    this.errorEl = this.$('error-banner') as HTMLDivElement;
    this.areaPanelEl = this.$('area-panel') as HTMLDivElement;
    this.areaTagEl = this.$('area-tag') as HTMLDivElement;
    this.btnObserve = this.$('btn-observe') as HTMLButtonElement;
    this.btnPause = this.$('btn-pause') as HTMLButtonElement;
    this.btnContinue = this.$('btn-continue') as HTMLButtonElement;
    this.btnNewGame = this.$('btn-start') as HTMLButtonElement;
    this.reticleEl = this.$('reticle') as HTMLDivElement;
    this.objectiveEl = this.$('objective') as HTMLDivElement;
    this.interactBtn = this.$('btn-interact') as HTMLButtonElement;
    this.promptKeyEl = this.$('prompt-key') as HTMLSpanElement;
    this.promptTextEl = this.$('prompt-text') as HTMLSpanElement;
    this.survey = this.$('survey');
    this.signalButtons = Array.from(this.survey.querySelectorAll('button[data-signal]'));
    this.pauseGotoBtn = this.$('pause-nexus') as HTMLButtonElement;
    this.pauseQualityBtns = Array.from((this.$('quality-seg') as HTMLElement).querySelectorAll('button'));
    this.pauseMuteBtn = this.$('mute-btn') as HTMLButtonElement;
    this.pauseResetBtn = this.$('reset-btn') as HTMLButtonElement;
    this.sensInput = this.$('sens') as HTMLInputElement;
    this.sensOut = this.$('sens-out') as HTMLOutputElement;
    this.volInput = this.$('vol') as HTMLInputElement;
    this.volOut = this.$('vol-out') as HTMLOutputElement;

    this.wire();
    this.wireTouch();
  }

  private wire(): void {
    this.$('btn-mission').addEventListener('click', () => this.handlers.onCampaign());
    this.$('orient').addEventListener('click', () => this.handlers.onSurvey('KeyQ'));
    this.signalButtons.forEach((button, slot) => {
      button.addEventListener('click', () => this.handlers.onSurvey(`Digit${slot + 1}`));
    });
    this.btnNewGame.addEventListener('click', () => this.handlers.onNewGame());
    this.btnContinue.addEventListener('click', () => this.handlers.onContinue());
    this.$('entry-log').addEventListener('click', () => this.handlers.onOpenLog());
    this.$('entry-settings').addEventListener('click', () => this.openEntryPanel('settings'));
    this.$('entry-about').addEventListener('click', () => this.openEntryPanel('about'));
    this.$('settings-close').addEventListener('click', () => this.dismissEntryPanel());
    this.$('pause-hint').addEventListener('click', () => this.handlers.onHint());
    this.$('pause-resume').addEventListener('click', () => this.handlers.onResume());
    this.$('pause-observe').addEventListener('click', () => {
      this.handlers.onResume();
      this.handlers.onToggleObservation();
    });
    this.$('pause-log').addEventListener('click', () => this.openLogFromPause());
    this.$('pause-save').addEventListener('click', () => this.handlers.onSaveGame());
    this.$('pause-menu').addEventListener('click', () => this.handlers.onReturnToMenu());
    this.$('ending-continue').addEventListener('click', () => this.handlers.onEndingContinue());
    this.$('ending-menu').addEventListener('click', () => this.handlers.onReturnToMenu());
    this.pauseGotoBtn.addEventListener('click', () => {
      this.closePause();
      this.handlers.onGotoNexus();
    });
    this.$('log-close').addEventListener('click', () => this.dismissLog());
    this.btnObserve.addEventListener('click', () => this.handlers.onToggleObservation());
    this.$('btn-log').addEventListener('click', () => this.handlers.onOpenLog());
    this.btnPause.addEventListener('click', () => this.handlers.onPause());
    for (const b of this.pauseQualityBtns) {
      b.addEventListener('click', () => {
        const q = b.dataset.q === 'low' ? 'low' : 'high';
        for (const x of this.pauseQualityBtns) x.classList.toggle('on', x === b);
        this.handlers.onQuality(q);
      });
    }
    this.sensInput.addEventListener('input', () => {
      const v = Number(this.sensInput.value);
      this.sensOut.textContent = v.toFixed(1);
      this.handlers.onSensitivity(v);
    });
    this.volInput.addEventListener('input', () => {
      const v = Number(this.volInput.value);
      this.volOut.textContent = `${Math.round(v * 100)}%`;
      this.handlers.onVolume(v);
    });
    this.pauseMuteBtn.addEventListener('click', () => {
      const muted = this.pauseMuteBtn.dataset.muted === '1';
      const next = !muted;
      this.pauseMuteBtn.dataset.muted = next ? '1' : '0';
      this.pauseMuteBtn.textContent = next ? '声音：静音' : '声音：开';
      this.handlers.onMute(next);
    });
    this.pauseResetBtn.addEventListener('click', () => {
      if (!window.confirm('清除本机的任务进度、设置和所有探索记录？此操作无法撤销。')) return;
      this.handlers.onResetLog();
      this.dismissEntryPanel();
    });
  }

  private pauseWasOpenBeforeLog = false;

  private openLogFromPause(): void {
    this.pauseWasOpenBeforeLog = true;
    this.closePause();
    this.handlers.onOpenLog();
  }

  /** Close the log modal (button or Esc); reopens the pause menu if the log was opened from it. */
  dismissLog(): void {
    if (!this.logOpen) return;
    this.closeLog();
    if (this.pauseWasOpenBeforeLog) {
      this.pauseWasOpenBeforeLog = false;
      this.openPause();
    }
    this.handlers.onLogClose();
  }

  private wireTouch(): void {
    const joy = this.$('joy');
    const knob = this.$('joy-knob');
    let joyId = -1;
    let cx = 0;
    let cy = 0;
    const radius = 44;
    const moveJoy = (e: PointerEvent): void => {
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const l = Math.hypot(dx, dy);
      if (l > radius) {
        dx = (dx / l) * radius;
        dy = (dy / l) * radius;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.handlers.onJoystick(dx / radius, -dy / radius);
    };
    joy.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      joyId = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      const r = joy.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      joy.classList.add('active');
      moveJoy(e);
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return;
      e.preventDefault();
      moveJoy(e);
    });
    const endJoy = (e: PointerEvent): void => {
      if (e.pointerId !== joyId) return;
      joyId = -1;
      joy.classList.remove('active');
      knob.style.transform = 'translate(0px, 0px)';
      this.handlers.onJoystick(0, 0);
    };
    joy.addEventListener('pointerup', endJoy);
    joy.addEventListener('pointercancel', endJoy);

    const pad = this.$('lookpad');
    let lookId = -1;
    let lx = 0;
    let ly = 0;
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lookId = e.pointerId;
      pad.setPointerCapture(e.pointerId);
      lx = e.clientX;
      ly = e.clientY;
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lookId) return;
      e.preventDefault();
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      this.handlers.onLookTouch(dx * 1.6, dy * 1.6);
    });
    const endLook = (e: PointerEvent): void => {
      if (e.pointerId !== lookId) return;
      lookId = -1;
    };
    pad.addEventListener('pointerup', endLook);
    pad.addEventListener('pointercancel', endLook);

    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.handlers.onInteract();
    });
  }

  /* ---------------------------------------------------------------- entry */

  showEntry(): void {
    this.entryEl.classList.remove('hidden');
  }

  hideEntry(): void {
    this.entryEl.classList.add('hidden');
  }

  /** Configure which start action is available before a world is loaded. */
  setSaveAvailable(available: boolean, error: SaveLoadError = null): void {
    this.btnContinue.hidden = !available;
    this.$('btn-mission').className = available ? 'btn-secondary' : 'btn-primary';
    this.btnNewGame.textContent = available || error ? '新建自由探索' : '自由探索';
    this.$('save-warning').textContent = error ? `${error === 'unsupported-version' ? '存档版本不兼容' : '存档无法读取'}，原数据已保留。` : '';
  }

  showEntryMenu(): void {
    this.entryEl.classList.remove('hidden');
    this.hudEl.classList.remove('visible');
    this.toastsEl.replaceChildren();
    this.areaPanelEl.replaceChildren();
    this.setAreaPanelOpen(false);
    this.closePause();
    this.hideEnding();
  }

  private openEntryPanel(panel: 'settings' | 'about'): void {
    this.pauseEl.dataset.panel = panel;
    this.pauseEl.classList.add('open');
    this.entryEl.inert = true;
  }

  dismissEntryPanel(): void {
    if (this.logOpen) this.dismissLog();
    this.pauseEl.classList.remove('open');
    delete this.pauseEl.dataset.panel;
    this.entryEl.inert = false;
  }

  setHudVisible(v: boolean): void {
    this.hudEl.classList.toggle('visible', v);
  }

  /* ---------------------------------------------------------------- loading & fade */

  beginLoading(area: AreaInfo | null, accent?: string): void {
    const a = accent ?? area?.accent ?? '#e8e6e1';
    this.loadingEl.style.setProperty('--accent', a);
    (this.$('loading-area').textContent) = area ? `${area.index} · ${area.name} · ${area.cn}` : 'THE NEXUS · 枢纽';
    (this.$('loading-bar') as HTMLElement).style.width = '4%';
    (this.$('loading-label').textContent) = '正在建立几何空间…';
    this.loadingEl.classList.add('visible');
  }

  setLoading(progress: number, label: string): void {
    (this.$('loading-bar') as HTMLElement).style.width = `${Math.max(4, Math.min(100, progress * 100))}%`;
    (this.$('loading-label').textContent) = label;
  }

  endLoading(): void {
    (this.$('loading-bar') as HTMLElement).style.width = '100%';
    window.setTimeout(() => this.loadingEl.classList.remove('visible'), 180);
  }

  setFade(color: string, on: boolean): void {
    window.clearTimeout(this.fadeTimer);
    this.fadeEl.style.background = color;
    this.fadeEl.classList.toggle('on', on);
  }

  /* ---------------------------------------------------------------- area & prompt */

  setArea(info: AreaInfo): void {
    const statusClass =
      info.status === '已完成' ? 'status-done' : info.status === '部分完成' ? 'status-partial' : 'status-exp';
    this.root.style.setProperty('--accent', info.accent);
    document.body.style.setProperty('--accent', info.accent);
    document.body.dataset.area = info.id;
    this.areaTagEl.innerHTML = `
      <div class="row">
        <span class="idx">${info.index}</span>
        <span class="name">${info.name}</span>
        <span class="cn">${info.cn}</span>
      </div>
      <div class="geo">
        <span class="badge ${statusClass}">${info.status}</span>
        <span>${info.geometryLabel}</span>
      </div>
    `;
    this.pauseGotoBtn.style.display = info.id === 'nexus' ? 'none' : '';
    this.areaPanelEl.classList.remove('open');
    this.areaPanelEl.innerHTML = '';
  }

  setPrompt(text: string | null, key = 'E'): void {
    if (!text) {
      this.promptEl.classList.remove('visible');
      this.interactBtn.classList.remove('hot');
      // Clear the stale label too: the DOM should not claim an interaction that is out of reach.
      if (this.promptTextEl.textContent !== '') this.promptTextEl.textContent = '';
      return;
    }
    const label = this.isTouchMode ? '交互' : key;
    if (this.promptKeyEl.textContent !== label) this.promptKeyEl.textContent = label;
    if (this.promptTextEl.textContent !== text) this.promptTextEl.textContent = text;
    this.promptEl.classList.add('visible');
    this.interactBtn.classList.add('hot');
  }

  setSurvey(display?: SurveyDisplay): void {
    if (!display) {
      if (!this.survey.hidden) this.survey.hidden = true;
      return;
    }
    if (this.survey.hidden) this.survey.hidden = false;
    if (this.survey.dataset.kind !== display.kind) this.survey.dataset.kind = display.kind;
    const write = (node: Element, value: string) => {
      if (node.textContent !== value) node.textContent = value;
    };
    if (display.kind === 'guide') {
      const orient = this.$('orient');
      write(orient.querySelector('b')!, display.target);
      write(orient.querySelector('span')!, display.direction);
    } else {
      this.survey.classList.toggle('rejected', display.rejected);
      this.signalButtons.forEach((button, slot) => {
        const i = CONSOLE_ORDER[slot];
        const lit = i < display.activated;
        if (button.getAttribute('aria-pressed') !== String(lit)) button.setAttribute('aria-pressed', String(lit));
        write(button.querySelector('b')!, display.lengths[i].toFixed(2));
        write(button.querySelector('small')!, display.chart[i].toFixed(3));
      });
    }
  }

  setReticleHot(hot: boolean): void {
    this.reticleEl.classList.toggle('hot', hot);
  }

  setObjective(text: string | null, detail?: string): void {
    if (!text) {
      this.objectiveEl.classList.remove('visible');
      this.objectiveEl.textContent = '';
      return;
    }
    this.objectiveEl.textContent = detail ? `${text} · ${detail}` : text;
    this.objectiveEl.classList.add('visible');
  }

  toast(text: string, kind: 'info' | 'discovery' = 'info', duration = 3400): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `<span class="dot"></span><span></span>`;
    el.lastElementChild!.textContent = text;
    this.toastsEl.appendChild(el);
    while (this.toastsEl.children.length > (this.isTouchMode ? 1 : 2)) this.toastsEl.firstElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 600);
    }, duration);
  }

  /* ---------------------------------------------------------------- observation */

  setObservationOpen(open: boolean): void {
    this.obsOpen = open;
    this.obsEl.classList.toggle('open', open);
    this.btnObserve.classList.toggle('active', open);
  }

  get observationOpen(): boolean {
    return this.obsOpen;
  }

  updateObservation(data: ObservationData, fps: number): void {
    const fpsEl = document.getElementById('obs-fps');
    if (fpsEl) fpsEl.textContent = `${Math.round(fps)} FPS`;
    const statusClass =
      data.status === '已完成' ? 'status-done' : data.status === '部分完成' ? 'status-partial' : 'status-exp';
    const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fields = data.fields
      .map(
        (f) =>
          `<div class="obs-field"><div class="label">${esc(f.label)}</div><div class="value${f.mono ? ' mono' : ''}">${esc(f.value)}</div></div>`,
      )
      .join('');
    const target = data.target
      ? `<div class="obs-target">
           <div class="label">选定目标 · Target</div>
           <div class="name">${esc(data.target.name)}</div>
           <div class="dist">${esc(data.target.distance)}</div>
           <div class="note">${esc(data.target.note)}</div>
         </div>`
      : '';
    const html = `
      <div class="obs-area">${esc(data.areaName)}</div>
      <div class="obs-geo">${esc(data.geometryLabel)}</div>
      <div class="obs-curv">
        <span class="chip">${esc(data.curvature)}</span>
        <span class="badge ${statusClass}">${esc(data.status)}</span>
      </div>
      ${data.formula ? `<div class="obs-formula">${esc(data.formula)}</div>` : ''}
      <div class="obs-fields">${fields}</div>
      ${target}
      <div class="obs-model">${esc(data.model)}</div>
    `;
    const body = document.getElementById('obs-body');
    if (body && html !== this.lastObsHtml) {
      const panel = this.obsEl;
      const keepScroll = panel.scrollTop;
      body.innerHTML = html;
      this.lastObsHtml = html;
      panel.scrollTop = keepScroll;
    }
  }

  resetObservationCache(): void {
    this.lastObsHtml = '';
  }

  setAreaPanelOpen(open: boolean): void {
    this.areaPanelEl.classList.toggle('open', open);
  }

  get areaPanelOpen(): boolean {
    return this.areaPanelEl.classList.contains('open');
  }

  /* ---------------------------------------------------------------- pause */

  get isPauseOpen(): boolean {
    return this.pauseOpen;
  }

  openPause(): void {
    this.pauseOpen = true;
    this.hudEl.inert = true;
    this.$('save-status').textContent = '写入本机存档';
    this.pauseEl.querySelector('.card')!.scrollTop = 0;
    this.pauseEl.classList.add('open');
  }

  closePause(): void {
    this.pauseOpen = false;
    this.hudEl.inert = false;
    this.pauseEl.classList.remove('open');
  }

  get isLogOpen(): boolean {
    return this.logOpen;
  }

  /* ---------------------------------------------------------------- research complete */

  get isEndingOpen(): boolean {
    return this.endingOpen;
  }

  /** Show the research-complete screen with the run's archive counts. */
  showEnding(stats: { label: string; value: string }[]): void {
    const wrap = this.$('ending-stats');
    wrap.replaceChildren(...stats.map((item) => {
      const cell = document.createElement('div');
      cell.className = 'log-stat';
      const value = document.createElement('b');
      value.textContent = item.value;
      const label = document.createElement('span');
      label.textContent = item.label;
      cell.append(value, label);
      return cell;
    }));
    this.endingOpen = true;
    this.hudEl.inert = true;
    this.entryEl.inert = true;
    this.$('ending').classList.add('open');
  }

  hideEnding(): void {
    if (!this.endingOpen) return;
    this.endingOpen = false;
    this.hudEl.inert = this.pauseOpen || this.logOpen;
    this.entryEl.inert = this.logOpen;
    this.$('ending').classList.remove('open');
  }

  setTask(goal: string, hints: string[], active: boolean): void {
    this.$('task-text').textContent = goal;
    const button = this.$('pause-hint') as HTMLButtonElement;
    button.hidden = !active;
    button.disabled = hints.length === 3;
    button.textContent = hints.length === 3 ? '提示 3 / 3' : `获取提示 ${hints.length + 1} / 3`;
    this.$('task-hints').replaceChildren(...hints.map((text, index) => {
      const line = document.createElement('p');
      line.textContent = `${index + 1} · ${text}`;
      return line;
    }));
  }

  saveFeedback(stored: boolean): void {
    this.$('save-status').textContent = stored ? '已保存到本机' : '写入失败 · 仅本次有效';
  }

  openLog(log: ExplorationLog, entries: LogEntry[], playing: boolean): void {
    this.logOpen = true;
    this.hudEl.inert = true;
    this.entryEl.inert = true;
    this.$('log-close').textContent = this.pauseWasOpenBeforeLog ? '返回暂停菜单' : playing ? '返回空间' : '返回主菜单';
    const summary = log.summary();
    const areasHtml = AREA_ORDER.map((id) => {
      const a = AREAS[id];
      const entry = log.data.areas[id];
      return `
        <div class="log-area ${entry ? 'visited' : ''}" style="--a:${a.accent}">
          <div class="idx">${a.index}</div>
          <div class="nm">${a.name} · ${a.cn}<small>${a.tagline}</small></div>
          <div class="st">${entry ? `到访 ${entry.visits} 次<br />${formatDuration(entry.seconds)}` : '尚未到访'}</div>
        </div>`;
    }).join('');
    const body = this.$('log-body');
    body.innerHTML = `
        <div class="log-summary">
          <div class="log-stat"><b>${summary.visited} / ${summary.totalAreas}</b><span>已到访空间</span></div>
          <div class="log-stat"><b>${summary.discoveries}</b><span>已发现结构</span></div>
          <div class="log-stat"><b>${formatDuration(summary.totalSeconds)}</b><span>探索时间</span></div>
        </div>
        <div class="record-tabs" id="record-tabs"></div>
        <div id="record-list"></div>
      `;
    const tabs = this.$('record-tabs');
    const list = this.$('record-list');
    const select = (category: LogCategory) => {
      for (const tab of tabs.children) tab.setAttribute('aria-pressed', String((tab as HTMLElement).dataset.category === category));
      if (category === 'map') {
        list.innerHTML = areasHtml;
        return;
      }
      const rows = entries.filter((item) => item.category === category).reverse();
      list.innerHTML = rows.map((item) => {
        const area = item.area ? AREAS[item.area] : null;
        return `<div class="log-disc"><span>${escapeHtml(item.title)}<span class="log-detail">${escapeHtml(item.text)}</span></span>
          <small>${area ? `${area.index} · ${area.cn}` : ''}</small></div>`;
      }).join('');
      if (!rows.length) list.textContent = `暂无${CATEGORIES[category]}。${category === 'experiment' ? '完成测距并回到终端提交报告。' : '探索空间后，记录会自动归档。'}`;
    };
    for (const category of Object.keys(CATEGORIES) as LogCategory[]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.category = category;
      button.textContent = CATEGORIES[category];
      button.addEventListener('click', () => select(category));
      tabs.append(button);
    }
    select('map');
    this.logEl.querySelector('.card')!.scrollTop = 0;
    this.logEl.classList.add('open');
  }

  closeLog(): void {
    this.logOpen = false;
    this.hudEl.inert = false;
    this.entryEl.inert = false;
    this.logEl.classList.remove('open');
  }

  setMuted(muted: boolean): void {
    this.pauseMuteBtn.dataset.muted = muted ? '1' : '0';
    this.pauseMuteBtn.textContent = muted ? '声音：静音' : '声音：开';
  }

  setQuality(q: 'high' | 'low'): void {
    for (const b of this.pauseQualityBtns) b.classList.toggle('on', b.dataset.q === q);
  }

  setSensitivity(v: number): void {
    this.sensInput.value = String(v);
    this.sensOut.textContent = v.toFixed(1);
  }

  setVolume(v: number): void {
    this.volInput.value = String(v);
    this.volOut.textContent = `${Math.round(v * 100)}%`;
  }

  showError(msg: string, action?: { label: string; run: () => void }): void {
    this.errorEl.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = msg;
    this.errorEl.appendChild(span);
    if (action) {
      const b = document.createElement('button');
      b.className = 'icon-btn';
      b.style.marginLeft = '12px';
      b.textContent = action.label;
      b.addEventListener('click', () => {
        this.errorEl.classList.remove('visible');
        action.run();
      });
      this.errorEl.appendChild(b);
    }
    this.errorEl.classList.add('visible');
  }

  hideError(): void {
    this.errorEl.classList.remove('visible');
  }

  setTouchMode(touch: boolean): void {
    this.isTouchMode = touch;
    document.body.classList.toggle('touch', touch);
  }

  get touchMode(): boolean {
    return this.isTouchMode;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
