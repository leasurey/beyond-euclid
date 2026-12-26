import * as THREE from 'three';

/** Procedural concrete / tile texture (no external assets). */
export function makeFloorTexture(opts: { base: string; line: string; cells?: number; size?: number }): THREE.CanvasTexture {
  const size = opts.size ?? 512;
  const cells = opts.cells ?? 4;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = opts.base;
  g.fillRect(0, 0, size, size);
  // subtle mottling
  const rnd = mulberry(1337);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * 0.05;
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    const s = 1 + rnd() * 3;
    g.fillRect(x, y, s, s);
  }
  const step = size / cells;
  g.strokeStyle = opts.line;
  g.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, size);
    g.stroke();
    g.beginPath();
    g.moveTo(0, p);
    g.lineTo(size, p);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Gateway plaque: big number, English name, Chinese name, thin accent rule. */
export function makeLabelTexture(opts: {
  index: string;
  name: string;
  cn: string;
  accent: string;
  sub?: string;
  width?: number;
  height?: number;
}): THREE.CanvasTexture {
  const w = opts.width ?? 768;
  const h = opts.height ?? 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(8,9,12,0.55)';
  roundRect(g, 6, 6, w - 12, h - 12, 26);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 2;
  roundRect(g, 6, 6, w - 12, h - 12, 26);
  g.stroke();
  // accent bar
  g.fillStyle = opts.accent;
  g.fillRect(34, 34, 8, h - 68);
  // index
  g.fillStyle = opts.accent;
  g.font = `600 ${Math.floor(h * 0.26)}px "SF Mono", Consolas, monospace`;
  g.textBaseline = 'top';
  g.fillText(opts.index, 64, 34);
  // English name
  g.fillStyle = '#f3f1ed';
  g.font = `400 ${Math.floor(h * 0.25)}px "Iowan Old Style", Georgia, "Songti SC", serif`;
  g.fillText(opts.name, 64, 34 + h * 0.27);
  // Chinese name
  g.fillStyle = 'rgba(243,241,237,0.72)';
  g.font = `400 ${Math.floor(h * 0.16)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
  g.fillText(opts.cn, 68, 34 + h * 0.58);
  if (opts.sub) {
    g.fillStyle = 'rgba(243,241,237,0.5)';
    g.font = `400 ${Math.floor(h * 0.1)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
    g.textAlign = 'right';
    g.fillText(opts.sub, w - 38, h - 58);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Single glyph / roman numeral plaque for rooms. */
export function makeGlyphTexture(glyph: string, color: string, sub = ''): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  let fontSize = sub ? 130 : 168;
  g.font = `400 ${fontSize}px "Iowan Old Style", Georgia, "Songti SC", serif`;
  // shrink long labels so they always fit the plate
  const maxW = w * 0.9;
  while (fontSize > 36 && g.measureText(glyph).width > maxW) {
    fontSize -= 8;
    g.font = `400 ${fontSize}px "Iowan Old Style", Georgia, "Songti SC", serif`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(glyph, w / 2, sub ? h * 0.44 : h * 0.52);
  if (sub) {
    g.font = '400 26px "PingFang SC", "Microsoft YaHei", sans-serif';
    g.fillStyle = 'rgba(243,241,237,0.72)';
    g.fillText(sub, w / 2, h * 0.82);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
