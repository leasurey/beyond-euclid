import { AREAS, AREA_ORDER } from '../worlds/areas';
import { formatDuration, type ExplorationLog } from '../core/ExplorationLog';
import type { AreaInfo, ObservationData } from '../core/types';

export interface UIHandlers {
  onStart(): void;
  onResume(): void;
  onToggleObservation(): void;
  onOpenLog(): void;
  onGotoNexus(): void;
  onQuality(q: 'high' | 'low'): void;
  onSensitivity(v: number): void;
  onVolume(v: number): void;
  onMute(m: boolean): void;
  onResetLog(): void;
  onJoystick(x: number, y: number): void;
  onInteract(): void;
  onLookTouch(dx: number, dy: number): void;
  onLogClose(): void;
}

const HINTS = `
  <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动</span>
  <span><kbd>Shift</kbd> 加速</span>
  <span><kbd>鼠标</kbd> 视角</span>
  <span><kbd>E</kbd> 交互</span>
  <span><kbd>Tab</kbd> 几何观察</span>
  <span><kbd>Esc</kbd> 菜单</span>
`;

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
  private reticleEl!: HTMLDivElement;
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
  private obsOpen = false;
  private resetArmed = false;
  private lastObsHtml = '';
  private isTouchMode = false;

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
        <div class="entry-inner">
          <div class="entry-kicker">A first-person world of real geometries · V1.0</div>
          <h1>BEYOND EUCLID<span>非欧几何自由探索世界</span></h1>
          <p class="entry-lede">
            一座枢纽，六个拥有各自几何法则的空间。这里的距离、测地线、方向与连接关系都由
            <strong>真实的几何引擎</strong>实时计算：在双曲空间里，空间向远处指数般扩张；在三维球面空间里，
            沿测地线一直走会回到出发的位置。不需要数学基础——走进去，亲自发现。
          </p>
          <div class="entry-actions">
            <button class="btn-primary" id="btn-start" type="button">进入世界<span class="arrow"></span></button>
            <div class="entry-note">
              电脑优先，兼容手机（横屏体验更佳）<br />
              建议佩戴耳机 · 首次点击画面后鼠标将锁定视角
            </div>
          </div>
          <div class="entry-meta">
            <div><b>01 · 双曲空间 H³</b><span>K = −1 · 双曲面模型计算 / 庞加莱球显示</span></div>
            <div><b>02 · 球面空间 S³</b><span>K = +1 · 沿测地线 2π 回到原点</span></div>
            <div><b>03 · 拓扑连接</b><span>欧氏房间 + 刚体粘合门洞（非曲率）</span></div>
            <div><b>04 · 四维结构</b><span>超立方体的投影、旋转与三维截面</span></div>
          </div>
        </div>
        <div class="entry-foot">No tasks · No scores<br />Just space</div>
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
        <div class="prompt" id="prompt"><span class="key" id="prompt-key">E</span><span id="prompt-text"></span></div>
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
          <div class="card-kicker">Paused · 暂停</div>
          <h2>停一停</h2>
          <p class="lede">空间会停在这里等你。调整体验，或随时返回枢纽。</p>
          <div class="menu-list">
            <button class="menu-btn primary" id="pause-resume" type="button">继续探索 <span class="sub">Esc</span></button>
            <button class="menu-btn" id="pause-observe" type="button">几何观察模式 <span class="sub">Tab · 显示数学结构与数据</span></button>
            <button class="menu-btn" id="pause-log" type="button">探索记录 <span class="sub">已到访空间与发现</span></button>
            <button class="menu-btn" id="pause-nexus" type="button">返回枢纽 <span class="sub">THE NEXUS</span></button>
          </div>
          <div class="section-label">体验设置</div>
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
          <div class="section-label">存档</div>
          <div class="setting">
            <span>探索记录</span>
            <div class="right"><button class="icon-btn" id="reset-btn" type="button">重置本机记录</button></div>
          </div>
          <div class="about">
            <b>关于数学真实性：</b>当前区域的所有几何数据都来自实时引擎计算。观察面板中的坐标、测地线、距离与角度均为真实数值；
            拓扑区域与四维区域会明确标注其局部几何为欧氏空间，不以视觉伪装冒充非欧曲率。
          </div>
          <div class="card-foot">BEYOND EUCLID V1.0 · 探索记录仅保存在本机浏览器 · 无账号、无任务、无排行榜</div>
        </div>
      </div>

      <div class="modal" id="log">
        <div class="card wide" role="dialog" aria-modal="true" aria-label="探索记录">
          <div class="card-kicker">Field Notes · 探索记录</div>
          <h2>你走过的地方</h2>
          <p class="lede">只记录到访、发现与停留时间，没有分数与排名。记录保存在本机浏览器。</p>
          <div id="log-body"></div>
          <div class="menu-list" style="margin-top: 18px; margin-bottom: 0">
            <button class="menu-btn primary" id="log-close" type="button">返回空间</button>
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
    this.reticleEl = this.$('reticle') as HTMLDivElement;
    this.interactBtn = this.$('btn-interact') as HTMLButtonElement;
    this.promptKeyEl = this.$('prompt-key') as HTMLSpanElement;
    this.promptTextEl = this.$('prompt-text') as HTMLSpanElement;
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
    this.$('btn-start').addEventListener('click', () => this.handlers.onStart());
    this.$('pause-resume').addEventListener('click', () => this.handlers.onResume());
    this.$('pause-observe').addEventListener('click', () => {
      this.handlers.onResume();
      this.handlers.onToggleObservation();
    });
    this.$('pause-log').addEventListener('click', () => this.openLogFromPause());
    this.pauseGotoBtn.addEventListener('click', () => {
      this.closePause();
      this.handlers.onGotoNexus();
    });
    this.$('log-close').addEventListener('click', () => this.dismissLog());
    this.btnObserve.addEventListener('click', () => this.handlers.onToggleObservation());
    this.$('btn-log').addEventListener('click', () => this.handlers.onOpenLog());
    this.btnPause.addEventListener('click', () => this.openPause());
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
      if (!this.resetArmed) {
        this.resetArmed = true;
        this.pauseResetBtn.textContent = '再点一次确认重置';
        window.setTimeout(() => {
          this.resetArmed = false;
          this.pauseResetBtn.textContent = '重置本机记录';
        }, 3200);
        return;
      }
      this.resetArmed = false;
      this.pauseResetBtn.textContent = '已重置本机记录';
      this.handlers.onResetLog();
      window.setTimeout(() => {
        this.pauseResetBtn.textContent = '重置本机记录';
      }, 2400);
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
    this.logOpen = false;
    this.logEl.classList.remove('open');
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
      return;
    }
    this.promptKeyEl.textContent = key;
    this.promptTextEl.textContent = text;
    this.promptEl.classList.add('visible');
    this.interactBtn.classList.add('hot');
  }

  setReticleHot(hot: boolean): void {
    this.reticleEl.classList.toggle('hot', hot);
  }

  toast(text: string, kind: 'info' | 'discovery' = 'info', duration = 3400): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `<span class="dot"></span><span></span>`;
    el.lastElementChild!.textContent = text;
    this.toastsEl.appendChild(el);
    while (this.toastsEl.children.length > 3) this.toastsEl.firstElementChild?.remove();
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
    this.pauseEl.classList.add('open');
  }

  closePause(): void {
    this.pauseOpen = false;
    this.pauseEl.classList.remove('open');
  }

  get isLogOpen(): boolean {
    return this.logOpen;
  }

  openLog(log: ExplorationLog): void {
    this.logOpen = true;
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
    const disc = log.discoveryList();
    const discHtml = disc.length
      ? disc
          .map(
            (d) =>
              `<div class="log-disc"><span>${escapeHtml(d.title)}</span><small>${AREAS[d.area].index} · ${AREAS[d.area].cn}</small></div>`,
          )
          .join('')
      : `<div class="log-disc"><span style="color:var(--muted)">还没有发现。走进空间，靠近那些特别的结构。</span><small></small></div>`;
    const body = document.getElementById('log-body');
    if (body) {
      body.innerHTML = `
        <div class="log-summary">
          <div class="log-stat"><b>${summary.visited} / ${summary.totalAreas}</b><span>已到访空间</span></div>
          <div class="log-stat"><b>${summary.discoveries}</b><span>已发现结构</span></div>
          <div class="log-stat"><b>${formatDuration(summary.totalSeconds)}</b><span>探索时间</span></div>
        </div>
        <div class="section-label">空间</div>
        ${areasHtml}
        <div class="section-label">发现 · ${disc.length}</div>
        ${discHtml}
      `;
    }
    this.logEl.classList.add('open');
  }

  closeLog(): void {
    this.logOpen = false;
    this.logEl.classList.remove('open');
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
