import * as THREE from 'three';

export type QualityLevel = 'high' | 'low';

export interface EngineStats {
  fps: number;
  frameMs: number;
  renderScale: number;
  drawCalls: number;
  triangles: number;
}

/**
 * Owns the WebGL renderer and the frame loop. Resolution adapts to measured
 * frame time (never below 0.55x, never above 1x of the device pixel ratio cap).
 * Measured FPS values are exposed verbatim to the HUD / e2e tests.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  private raf = 0;
  private last = 0;
  private time = 0;
  private running = false;
  private frameCallback: ((dt: number, time: number) => void) | null = null;
  private width = 1;
  private height = 1;
  private baseDpr = 1;
  private scale = 1;
  private emaMs = 16.7;
  private slowTime = 0;
  private fastTime = 0;
  private adaptCooldown = 0;
  private fpsWindowTime = 0;
  private fpsWindowFrames = 0;
  fps = 60;
  quality: QualityLevel = 'high';
  adaptive = true;
  paused = false;
  onStats?: (stats: EngineStats) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Spatial windows (src/spatial) clip deeper room copies with per-material clipping planes.
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x050608, 1);
    this.baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.resize(window.innerWidth, window.innerHeight);
  }

  get renderScale(): number {
    return this.scale;
  }

  get pixelRatio(): number {
    return this.baseDpr * this.scale;
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, Math.floor(w));
    this.height = Math.max(1, Math.floor(h));
    this.applySize();
  }

  private applySize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    this.scale = q === 'low' ? 0.8 : 1;
    this.adaptive = q !== 'low';
    this.adaptCooldown = 0;
    this.applySize();
  }

  start(cb: (dt: number, time: number) => void): void {
    this.frameCallback = cb;
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number): void => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const rawDt = (now - this.last) / 1000;
      this.last = now;
      const dt = Math.min(Math.max(rawDt, 0.0005), 0.1);
      this.time += dt;
      this.measureFrame(dt);
      if (!this.paused && this.frameCallback) this.frameCallback(dt, this.time);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private measureFrame(dt: number): void {
    const ms = dt * 1000;
    this.emaMs = this.emaMs * 0.92 + ms * 0.08;
    this.fpsWindowTime += dt;
    this.fpsWindowFrames += 1;
    if (this.fpsWindowTime >= 0.5) {
      this.fps = this.fpsWindowFrames / this.fpsWindowTime;
      this.fpsWindowTime = 0;
      this.fpsWindowFrames = 0;
      const info = this.renderer.info.render;
      this.onStats?.({
        fps: this.fps,
        frameMs: this.emaMs,
        renderScale: this.scale,
        drawCalls: info.calls,
        triangles: info.triangles,
      });
    }
    if (!this.adaptive || this.paused || this.quality === 'low') return;
    this.adaptCooldown -= dt;
    if (this.emaMs > 24) {
      this.slowTime += dt;
      this.fastTime = 0;
    } else if (this.emaMs < 17.4) {
      this.fastTime += dt;
      this.slowTime = 0;
    } else {
      this.slowTime = 0;
      this.fastTime = 0;
    }
    if (this.adaptCooldown <= 0) {
      if (this.slowTime > 1.2 && this.scale > 0.56) {
        this.scale = Math.max(0.55, this.scale - 0.12);
        this.adaptCooldown = 1.6;
        this.slowTime = 0;
        this.applySize();
      } else if (this.fastTime > 4 && this.scale < 1) {
        this.scale = Math.min(1, this.scale + 0.07);
        this.adaptCooldown = 2.2;
        this.fastTime = 0;
        this.applySize();
      }
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.render(scene, camera);
  }
}

/**
 * Detects whether WebGL 2 is available before constructing the Engine.
 * Three.js r163+ renders with WebGL 2 only, so a WebGL 1 context is NOT a usable
 * fallback: the check must fail clearly instead of letting the renderer fail later.
 */
export function webglSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    // release the probe context right away (browsers cap the number of live contexts)
    const lose = (gl as WebGL2RenderingContext).getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch {
    return false;
  }
}
