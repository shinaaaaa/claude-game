// 演出: 星空背景、パーティクル、光と闇、時間停止演出
// ネムと星屑の夜 — FX module
const TAU = Math.PI * 2;
const MAX_PARTICLES = 2000; // hard cap (high quality); lower tiers use QUALITY[].parts
const MAX_LIGHTS = 32;

// ---- adaptive quality -------------------------------------------------------------
// The level drops quickly when frames get slow (musou scenes on phones) and climbs back
// slowly, with growing back-off if it keeps oscillating. See FX.setQuality / FX.quality.
const QUALITY = [
  { name: 'low', deco: 60, parts: 450, spawn: 0.35, cutLights: 5, glowLights: 2, motes: 8, sparkle: 0.45, farStars: false, skyLowRes: true, tint: false, meteorGrad: false, ringGlow: false, texts: 40, trailGlitter: 0.35, eyes: 90, res: 0.7 },
  { name: 'mid', deco: 130, parts: 1000, spawn: 0.6, cutLights: 9, glowLights: 4, motes: 16, sparkle: 0.75, farStars: true, skyLowRes: true, tint: true, meteorGrad: true, ringGlow: false, texts: 80, trailGlitter: 0.65, eyes: 200, res: 0.85 },
  { name: 'high', deco: 220, parts: MAX_PARTICLES, spawn: 1, cutLights: 14, glowLights: 8, motes: 26, sparkle: 1, farStars: true, skyLowRes: false, tint: true, meteorGrad: true, ringGlow: true, texts: 120, trailGlitter: 1, eyes: 400, res: 1 },
];
const Q_SLOW_MS = 24;   // EMA frame interval above this (≈ <42 fps) counts as slow
const Q_FAST_MS = 18.5; // below this (vsync-bound 60 fps) counts as headroom
const Q_STORE = 'nemu.fxQuality';
const FONT = "'M PLUS Rounded 1c','Hiragino Maru Gothic ProN','Arial Rounded MT Bold','Nunito','Yu Gothic',sans-serif";

const STAR_COLORS = ['#fff6d8', '#bfe3ff', '#e6dcff', '#fbf7ff', '#f5c9e0'];
const PETAL_COLORS = ['#f5b5c8', '#e9d8ff', '#cbb8f0', '#fbf7ff', '#ffe3ef'];

// kinds
const K_DOT = 0, K_STAR = 1, K_FEATHER = 2, K_PETAL = 3, K_METEOR = 4, K_RING = 5;

function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function rng(seed) {
  let a = (seed * 4294967296) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---- sprite caches ----------------------------------------------------------
const spriteCache = new Map();
/** Soft round glow sprite (64px) tinted with color. */
function glowSprite(color) {
  const key = 'g' + color;
  let c = spriteCache.get(key);
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  spriteCache.set(key, c);
  return c;
}
/** 4-point sparkle sprite (64px) with a soft halo. */
function starSprite(color) {
  const key = 's' + color;
  let c = spriteCache.get(key);
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  g.drawImage(glowSprite(color), 16, 16, 32, 32);
  g.translate(32, 32);
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2;
    const r = i % 2 === 0 ? 30 : 4;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.globalAlpha = 0.9;
  g.fill();
  g.fillStyle = '#ffffff';
  g.globalAlpha = 1;
  g.beginPath();
  g.arc(0, 0, 3.5, 0, TAU);
  g.fill();
  spriteCache.set(key, c);
  return c;
}

/** Petal (sprite radius 14 = size 1) and feather (size 16 = 1) sprites, tinted. */
function petalSprite(color) {
  const key = 'p' + color;
  let c = spriteCache.get(key);
  if (c) return c;
  c = makeCanvas(32, 32);
  const g = c.getContext('2d');
  const s = 14;
  g.translate(16, 16);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -s);
  g.quadraticCurveTo(s * 0.9, -s * 0.2, 0, s);
  g.quadraticCurveTo(-s * 0.9, -s * 0.2, 0, -s);
  g.fill();
  spriteCache.set(key, c);
  return c;
}
function featherSprite(color) {
  const key = 'f' + color;
  let c = spriteCache.get(key);
  if (c) return c;
  c = makeCanvas(64, 32);
  const g = c.getContext('2d');
  const s = 16;
  g.translate(32, 16);
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(0, 0, s * 1.6, s * 0.55, 0, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(203,184,240,0.6)';
  g.lineWidth = 0.6 * s / 4;
  g.beginPath();
  g.moveTo(-s * 1.8, 0);
  g.lineTo(s * 1.4, 0);
  g.stroke();
  spriteCache.set(key, c);
  return c;
}
/** Moon-white / lavender tint of the player's starlight (additive). */
function tintSprite() {
  let c = spriteCache.get('tint');
  if (c) return c;
  c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 125, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,246,230,0.13)');
  gr.addColorStop(0.45, 'rgba(203,184,240,0.07)');
  gr.addColorStop(1, 'rgba(160,150,240,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  spriteCache.set('tint', c);
  return c;
}

/** Light-cut profile sprite (opaque centre, soft falloff) for destination-out. */
function cutSprite() {
  let c = spriteCache.get('cut');
  if (c) return c;
  c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(0.5, 'rgba(0,0,0,0.92)');
  gr.addColorStop(0.78, 'rgba(0,0,0,0.5)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  spriteCache.set('cut', c);
  return c;
}
/** Nightmare eye: pink-red glow with a pale core (48px). */
function eyeSprite() {
  let c = spriteCache.get('eye');
  if (c) return c;
  c = makeCanvas(48, 48);
  const g = c.getContext('2d');
  g.globalAlpha = 0.85;
  g.drawImage(glowSprite('#ff6b8a'), 0, 0, 48, 48);
  g.globalAlpha = 1;
  g.fillStyle = '#ffd3dc';
  g.beginPath();
  g.ellipse(24, 24, 4.6, 5.2, 0, 0, TAU);
  g.fill();
  spriteCache.set('eye', c);
  return c;
}

function drawStarShape(g, x, y, r, points = 5, inner = 0.45) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * TAU - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * inner;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

// ---- background chunk generator ---------------------------------------------
const CELL = 128;
const CHUNK = 512;
const CHUNK_CELLS = CHUNK / CELL;

function drawCloudPuff(g, x, y, r, rnd, alpha) {
  const n = 4 + ((rnd() * 4) | 0);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const d = rnd() * r * 0.55;
    const bx = x + Math.cos(a) * d * 1.4;
    const by = y + Math.sin(a) * d * 0.6;
    const br = r * (0.35 + rnd() * 0.4);
    const gr = g.createRadialGradient(bx, by - br * 0.25, 0, bx, by, br);
    gr.addColorStop(0, `rgba(236,228,255,${alpha * 1.4})`);
    gr.addColorStop(0.5, `rgba(203,184,240,${alpha})`);
    gr.addColorStop(1, 'rgba(203,184,240,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(bx, by, br, 0, TAU);
    g.fill();
  }
}

function drawStarFlower(g, x, y, r, color, rot) {
  g.save();
  g.globalAlpha = 0.25;
  g.drawImage(glowSprite(color), x - r * 3, y - r * 3, r * 6, r * 6);
  g.globalAlpha = 0.5;
  // two tiny leaves
  g.fillStyle = '#5b6fa8';
  g.beginPath();
  g.ellipse(x - r * 0.9, y + r * 0.9, r * 0.8, r * 0.3, -0.6, 0, TAU);
  g.ellipse(x + r * 0.9, y + r * 1.0, r * 0.8, r * 0.3, 0.6, 0, TAU);
  g.fill();
  g.globalAlpha = 0.85;
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = color;
  drawStarShape(g, 0, 0, r, 5, 0.55);
  g.fill();
  g.fillStyle = '#fffdf3';
  g.beginPath();
  g.arc(0, 0, r * 0.28, 0, TAU);
  g.fill();
  g.restore();
}

function drawCrescent(g, x, y, r, rot) {
  g.save();
  g.globalAlpha = 0.35;
  g.drawImage(glowSprite('#fff1c4'), x - r * 3, y - r * 3, r * 6, r * 6);
  g.globalAlpha = 0.85;
  g.translate(x, y);
  g.rotate(rot);
  g.fillStyle = '#fff3cf';
  g.beginPath();
  g.arc(0, 0, r, Math.PI * 0.5, Math.PI * 1.5, false);
  g.arc(r * 0.35, 0, r * 0.82, Math.PI * 1.5, Math.PI * 0.5, true);
  g.closePath();
  g.fill();
  // a little crack line: it's a fallen fragment
  g.strokeStyle = 'rgba(200,180,140,0.6)';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(-r * 0.7, -r * 0.2);
  g.lineTo(-r * 0.45, 0.05 * r);
  g.lineTo(-r * 0.6, r * 0.3);
  g.stroke();
  g.restore();
}

function drawSleepingCritter(g, x, y, s, kind, flip) {
  g.save();
  g.translate(x, y);
  g.scale(flip ? -s : s, s);
  g.fillStyle = 'rgba(30,24,60,0.75)';
  g.strokeStyle = 'rgba(30,24,60,0.75)';
  if (kind === 0) {
    // curled sleeping cat
    g.beginPath();
    g.ellipse(0, 0, 13, 9, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(9, -3, 6, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(6, -7); g.lineTo(7, -13); g.lineTo(10, -8);
    g.moveTo(10, -8); g.lineTo(13, -12); g.lineTo(14, -5);
    g.fill();
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0, 2, 12, 0.3, 2.4);
    g.stroke();
  } else if (kind === 1) {
    // fluffy sheep
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      g.beginPath();
      g.arc(Math.cos(a) * 7, Math.sin(a) * 5, 6, 0, TAU);
      g.fill();
    }
    g.beginPath();
    g.ellipse(12, 1, 5, 4, 0.2, 0, TAU);
    g.fill();
  } else {
    // little bunny loaf
    g.beginPath();
    g.ellipse(0, 0, 11, 8, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.ellipse(6, -8, 3, 8, 0.9, 0, TAU);
    g.ellipse(2, -9, 3, 8, 0.5, 0, TAU);
    g.fill();
  }
  // sleepy "z"
  g.scale(flip ? -1 : 1, 1);
  g.fillStyle = 'rgba(203,184,240,0.55)';
  g.font = `bold 8px ${FONT}`;
  g.fillText('z', 10, -16);
  g.font = `bold 6px ${FONT}`;
  g.fillText('z', 17, -22);
  g.restore();
}

function renderChunk(cx, cy) {
  const c = makeCanvas(CHUNK, CHUNK);
  const g = c.getContext('2d');
  const ox = cx * CHUNK, oy = cy * CHUNK;
  g.translate(-ox, -oy);
  // large, faint cloud-sea bands (from neighbouring chunks too, to avoid seams)
  for (let j = cy - 1; j <= cy + 1; j++) {
    for (let i = cx - 1; i <= cx + 1; i++) {
      const r = rng(hash2(i, j, 7));
      const n = r() < 0.7 ? 1 + ((r() * 2) | 0) : 0;
      for (let k = 0; k < n; k++) {
        const x = i * CHUNK + r() * CHUNK, y = j * CHUNK + r() * CHUNK;
        const rad = 160 + r() * 200;
        g.save();
        g.translate(x, y);
        g.scale(1.8, 0.7);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, rad);
        const tint = r() < 0.5 ? '180,170,240' : '170,200,250';
        gr.addColorStop(0, `rgba(${tint},0.075)`);
        gr.addColorStop(0.6, `rgba(${tint},0.03)`);
        gr.addColorStop(1, `rgba(${tint},0)`);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(0, 0, rad, 0, TAU);
        g.fill();
        g.restore();
      }
    }
  }
  // small items per cell
  const c0x = cx * CHUNK_CELLS - 1, c0y = cy * CHUNK_CELLS - 1;
  for (let j = c0y; j <= c0y + CHUNK_CELLS + 1; j++) {
    for (let i = c0x; i <= c0x + CHUNK_CELLS + 1; i++) {
      const r = rng(hash2(i, j, 3));
      const bx = i * CELL, by = j * CELL;
      const roll = r();
      if (roll < 0.2) drawCloudPuff(g, bx + r() * CELL, by + r() * CELL, 34 + r() * 60, r, 0.06 + r() * 0.04);
      // dust specks
      const dn = 3 + ((r() * 5) | 0);
      for (let k = 0; k < dn; k++) {
        g.fillStyle = r() < 0.5 ? 'rgba(191,227,255,0.35)' : 'rgba(255,246,216,0.3)';
        g.beginPath();
        g.arc(bx + r() * CELL, by + r() * CELL, 0.5 + r() * 0.9, 0, TAU);
        g.fill();
      }
      // star flowers (often in little clusters)
      if (r() < 0.32) {
        const fx = bx + r() * CELL, fy = by + r() * CELL;
        const fn = 1 + ((r() * 4) | 0);
        const col = pickR(r, ['#fff6d8', '#bfe3ff', '#cbb8f0', '#f5b5c8', '#fbf7ff']);
        for (let k = 0; k < fn; k++) {
          drawStarFlower(g, fx + (r() - 0.5) * 40, fy + (r() - 0.5) * 30, 2.5 + r() * 3, col, r() * TAU);
        }
      }
      if (r() < 0.045) drawCrescent(g, bx + r() * CELL, by + r() * CELL, 7 + r() * 9, r() * TAU);
      if (r() < 0.022) drawSleepingCritter(g, bx + 20 + r() * (CELL - 40), by + 20 + r() * (CELL - 40), 0.9 + r() * 0.4, (r() * 3) | 0, r() < 0.5);
    }
  }
  return c;
}
function pickR(r, arr) { return arr[(r() * arr.length) | 0]; }

// ---- sky tile (seamless nebula) ---------------------------------------------
const SKY_TILE = 1024;
function renderSkyTile() {
  const s = 0.5;
  const c = makeCanvas(SKY_TILE * s, SKY_TILE * s);
  const g = c.getContext('2d');
  g.scale(s, s);
  const r = rng(0.4242);
  const tints = ['150,120,230', '110,150,240', '230,150,200', '180,160,255'];
  for (let i = 0; i < 14; i++) {
    const x = r() * SKY_TILE, y = r() * SKY_TILE, rad = 120 + r() * 260;
    const tint = tints[(r() * tints.length) | 0];
    const a = 0.05 + r() * 0.07;
    for (const dx of [-SKY_TILE, 0, SKY_TILE]) for (const dy of [-SKY_TILE, 0, SKY_TILE]) {
      const px = x + dx, py = y + dy;
      if (px + rad < 0 || px - rad > SKY_TILE || py + rad < 0 || py - rad > SKY_TILE) continue;
      const gr = g.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, `rgba(${tint},${a})`);
      gr.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = gr;
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
  }
  // fine star dust
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(230,225,255,${0.1 + r() * 0.35})`;
    g.fillRect(r() * SKY_TILE, r() * SKY_TILE, 1.4, 1.4);
  }
  return c;
}

// =============================================================================
export class FX {
  constructor() {
    this.parts = [];
    this.trails = [];
    this.texts = [];
    this.lights = [];
    this.flashes = [];
    this.screenParts = []; // zzz / motes (screen space, real time)
    this.shakeAmt = 0;
    this.shakeOff = { x: 0, y: 0 };
    this.wt = 0;     // fx world clock
    this.rt = 0;     // real clock
    this.dt = 0;
    this.stopK = 0;  // time-stop visual strength (smoothed)
    this.zzzTimer = 0;
    this.chunks = new Map();
    this.view = null;
    this.game = null;
    this._dark = null;
    this._sky = null;
    this._eyeSeeds = new WeakMap();
    // adaptive quality
    this.qMode = 'auto';
    let lv = 2;
    try { const v = localStorage.getItem(Q_STORE); if (v !== null && QUALITY[+v]) lv = +v; } catch (e) { /* private mode */ }
    this.qLevel = lv;
    this.q = QUALITY[lv];
    this.frameMs = 16.7;   // EMA of the real frame interval
    this._qLast = 0;
    this._qSlow = 0;
    this._qFast = 0;
    this._qUpWait = 5;     // seconds of headroom needed before trying a higher level
    this._qCool = 0;
  }

  // ---- quality API ------------------------------------------------------------
  /** 'auto' (default) | 'high' | 'mid' | 'low' — for a settings screen. */
  setQuality(mode) {
    const i = QUALITY.findIndex((q) => q.name === mode);
    if (i >= 0) { this.qMode = mode; this._setLevel(i); }
    else this.qMode = 'auto';
    return this.quality;
  }
  /** {mode, level 0..2, name, frameMs, resolutionScale} */
  get quality() { return { mode: this.qMode, level: this.qLevel, name: this.q.name, frameMs: +this.frameMs.toFixed(2), resolutionScale: this.q.res }; }
  /** Suggested backing-store resolution multiplier (1 = full). Game.resize() may read this. */
  get resolutionScale() { return this.q.res; }
  /** True when other modules should skip expensive extras (shadowBlur, ctx.filter, big gradients). */
  get lowFx() { return this.qLevel < 2; }

  _setLevel(i) {
    i = Math.max(0, Math.min(QUALITY.length - 1, i));
    if (i === this.qLevel) return;
    const resChanged = QUALITY[i].res !== this.q.res;
    this.qLevel = i;
    this.q = QUALITY[i];
    if (this.parts.length > this.q.parts) this.parts.length = this.q.parts;
    if (this.texts.length > this.q.texts) this.texts.splice(0, this.texts.length - this.q.texts);
    if (this.qMode === 'auto') { try { localStorage.setItem(Q_STORE, String(i)); } catch (e) { /* ignore */ } }
    if (resChanged && this.game && typeof this.game.resize === 'function') this.game.resize();
  }

  _tickQuality() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const iv = now - this._qLast;
    this._qLast = now;
    const g = this.game;
    // only judge real gameplay frames; ignore hitches from tab switches / loading
    if (!g || g.state !== 'playing' || !(iv > 0) || iv > 1000) return;
    this.frameMs += (iv - this.frameMs) * 0.08;
    if (this.qMode !== 'auto') return;
    const sec = iv / 1000;
    if (this._qCool > 0) { this._qCool -= sec; return; }
    // after a downgrade, check it actually helped. If not (e.g. a 30 fps vsync cap in a
    // phone's battery-saver mode), go back up and judge "slow" relative to that cap.
    if (this._qProbe) {
      const pr = this._qProbe;
      pr.t -= sec;
      if (pr.t > 0) return;
      this._qProbe = null;
      if (pr.before < 40 && this.frameMs > pr.before * 0.9) {
        this._slowMs = Math.max(Q_SLOW_MS, this.frameMs * 1.2);
        this._setLevel(pr.from);
        this._qCool = 1;
        return;
      }
    }
    const slowMs = this._slowMs || Q_SLOW_MS;
    if (this.frameMs > slowMs) {
      this._qFast = 0;
      this._qSlow += sec;
      if (this._qSlow > 0.6 && this.qLevel > 0) {
        this._qProbe = { from: this.qLevel, before: this.frameMs, t: 2 };
        this._setLevel(this.qLevel - 1);
        this._qSlow = 0;
        this._qCool = 0.8; // let the EMA settle at the new level
        this._qUpWait = Math.min(60, this._qUpWait * 2);
      }
    } else if (this.frameMs < Math.min(Q_FAST_MS, slowMs * 0.77)) {
      this._qSlow = 0;
      this._qFast += sec;
      if (this._qFast > this._qUpWait && this.qLevel < QUALITY.length - 1) {
        this._setLevel(this.qLevel + 1);
        this._qFast = 0;
        this._qCool = 1;
      }
    } else { this._qSlow = Math.max(0, this._qSlow - sec); }
  }

  // ---- update ---------------------------------------------------------------
  update(wdt, dt) {
    wdt = wdt || 0; dt = dt || 0;
    this.wt += wdt;
    this.rt += dt;
    this.dt = dt;
    this._tickQuality();

    // particles
    const P = this.parts;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      const t = p.real ? dt : wdt;
      p.life -= t;
      if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); continue; }
      if (p.drag) { const d = Math.exp(-p.drag * t); p.vx *= d; p.vy *= d; }
      p.vy += p.grav * t;
      if (p.kind === K_FEATHER || p.kind === K_PETAL) {
        p.sway += t * p.swaySpd;
        p.x += (p.vx + Math.sin(p.sway) * 22) * t;
      } else {
        p.x += p.vx * t;
      }
      p.y += p.vy * t;
      p.rot += p.vr * t;
    }
    // trails
    const T = this.trails;
    for (let i = T.length - 1; i >= 0; i--) {
      T[i].life -= Math.max(wdt, dt * 0.12);
      if (T[i].life <= 0) { T[i] = T[T.length - 1]; T.pop(); }
    }
    // texts
    const X = this.texts;
    for (let i = X.length - 1; i >= 0; i--) {
      const s = X[i];
      const t = Math.max(wdt, dt * 0.3);
      s.life -= t;
      s.age += t;
      s.y += s.vy * t;
      s.vy *= Math.exp(-3 * t);
      if (s.life <= 0) { X[i] = X[X.length - 1]; X.pop(); }
    }
    if (X.length > this.q.texts) X.splice(0, X.length - this.q.texts);
    // lights
    const L = this.lights;
    for (let i = L.length - 1; i >= 0; i--) {
      L[i].life -= Math.max(wdt, dt * 0.1);
      if (L[i].life <= 0) { L[i] = L[L.length - 1]; L.pop(); }
    }
    // flashes (real time)
    const F = this.flashes;
    for (let i = F.length - 1; i >= 0; i--) {
      F[i].a -= dt * F[i].decay;
      if (F[i].a <= 0) F.splice(i, 1);
    }
    // shake (real time)
    this.shakeAmt *= Math.exp(-dt * 7);
    if (this.shakeAmt < 0.3) this.shakeAmt = 0;
    const s = this.shakeAmt;
    this.shakeOff.x = s ? (Math.random() * 2 - 1) * s : 0;
    this.shakeOff.y = s ? (Math.random() * 2 - 1) * s : 0;
    // screen particles
    const S = this.screenParts;
    for (let i = S.length - 1; i >= 0; i--) {
      const p = S[i];
      p.life -= dt;
      p.x += p.vx * dt + Math.sin(this.rt * 1.3 + p.ph) * 6 * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) { S[i] = S[S.length - 1]; S.pop(); }
    }
  }

  _add(p) {
    if (this.parts.length >= this.q.parts) return null;
    this.parts.push(p);
    return p;
  }
  _part(kind, x, y, vx, vy, life, size, color) {
    return this._add({ kind, x, y, vx, vy, life, max: life, size, color, rot: Math.random() * TAU, vr: 0, drag: 2.2, grav: 0, real: false, sway: Math.random() * TAU, swaySpd: 3, alpha: 1 });
  }

  // ---- public spawners ------------------------------------------------------
  burst(x, y, color = '#fff6d8', count = 12, speed = 200, life = 0.5) {
    const room = this.q.parts - this.parts.length;
    const lightCount = count;
    if (room <= 0) { if (count >= 16) this.addLight(x, y, 60 + count * 3, Math.min(0.9, life * 1.4), color); return; }
    count = Math.min(Math.max(1, Math.round(count * this.q.spawn)), room, 120);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.25 + Math.random() * 0.85);
      const r = Math.random();
      const lf = life * (0.6 + Math.random() * 0.7);
      if (r < 0.45) {
        const p = this._part(K_STAR, x, y, Math.cos(a) * sp, Math.sin(a) * sp, lf * 1.1, 5 + Math.random() * 7, Math.random() < 0.6 ? color : pick(STAR_COLORS));
        if (p) p.vr = rand(-4, 4);
      } else if (r < 0.88) {
        this._part(K_DOT, x, y, Math.cos(a) * sp * 1.1, Math.sin(a) * sp * 1.1, lf, 4 + Math.random() * 6, Math.random() < 0.5 ? color : '#fbf7ff');
      } else {
        const p = this._part(K_FEATHER, x, y, Math.cos(a) * sp * 0.5, Math.sin(a) * sp * 0.5 - 20, lf * 2.2, 3 + Math.random() * 3, Math.random() < 0.7 ? '#fbf7ff' : '#e6dcff');
        if (p) { p.grav = 30; p.drag = 3; p.vr = rand(-2, 2); }
      }
    }
    if (lightCount >= 16) this.addLight(x, y, 60 + lightCount * 3, Math.min(0.9, life * 1.4), color);
  }

  /** Temporary light source (world coords). Extra API. */
  addLight(x, y, radius = 120, life = 0.5, color = '#fff6d8') {
    if (this.lights.length >= MAX_LIGHTS) {
      // replace the weakest
      let mi = 0;
      for (let i = 1; i < this.lights.length; i++) if (this.lights[i].life < this.lights[mi].life) mi = i;
      this.lights[mi] = { x, y, r: radius, life, max: life, color };
      return;
    }
    this.lights.push({ x, y, r: radius, life, max: life, color });
  }

  slashTrail(x1, y1, x2, y2, width = 30, color = '#cbb8f0') {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1) return;
    this.trails.push({ x1, y1, x2, y2, w: width, color, life: 0.5, max: 0.5, seed: Math.random() * 1000 });
    if (this.trails.length > 40) this.trails.shift();
    // glittering stardust along the path
    const n = Math.min(40, Math.floor((len / 9) * this.q.spawn));
    const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    for (let i = 0; i < n; i++) {
      const t = Math.random();
      const off = (Math.random() - 0.5) * width * 0.9 * t;
      const px = x1 + (x2 - x1) * t + nx * off, py = y1 + (y2 - y1) * t + ny * off;
      const sp = 20 + Math.random() * 40;
      if (Math.random() < 0.55) {
        const p = this._part(K_STAR, px, py, nx * (Math.random() - 0.5) * sp, ny * (Math.random() - 0.5) * sp - 8, 0.5 + Math.random() * 0.7, 3 + Math.random() * 5, pick(STAR_COLORS));
        if (p) { p.drag = 2.5; p.vr = rand(-3, 3); }
      } else {
        const p = this._part(K_DOT, px, py, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, 0.4 + Math.random() * 0.5, 2.5 + Math.random() * 3, color);
        if (p) p.drag = 3;
      }
    }
    // a couple of feathers from the pillow
    for (let i = 0; i < 2; i++) {
      const t = 0.6 + Math.random() * 0.4;
      const p = this._part(K_FEATHER, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, rand(-30, 30), rand(-40, -10), 1.2 + Math.random(), 3 + Math.random() * 2, '#fbf7ff');
      if (p) { p.grav = 25; p.drag = 2; p.vr = rand(-2, 2); }
    }
  }

  floatText(x, y, text, color = '#fff', size = 14) {
    const big = size >= 18;
    this.texts.push({ x: x + (Math.random() - 0.5) * 10, y, text: String(text), color, size, big, vy: big ? -70 : -55, life: big ? 1.1 : 0.8, max: big ? 1.1 : 0.8, age: 0, rot: (Math.random() - 0.5) * 0.15 });
  }

  shake(amount = 6) { this.shakeAmt = Math.min(40, Math.max(this.shakeAmt, amount) + amount * 0.25); }

  flash(color = '#fff', alpha = 0.4) {
    this.flashes.push({ color, a: alpha, decay: alpha * 3 + 0.6 });
    if (this.flashes.length > 6) this.flashes.shift();
  }

  getShakeOffset() { return this.shakeOff; }

  shatter(x, y, intensity = 1) {
    intensity = Math.max(0.5, Math.min(3, intensity || 1));
    const g = this.game;
    const W = g?.width || 1280, H = g?.height || 720;
    const cx = g?.camera?.x ?? x, cy = g?.camera?.y ?? y;
    // shooting stars rain across the whole view (real time so they stay snappy during slow-mo)
    const nm = Math.round((10 + 10 * intensity) * (0.5 + 0.5 * this.q.spawn));
    for (let i = 0; i < nm; i++) {
      const sx = cx - W / 2 + Math.random() * W * 1.3;
      const sy = cy - H / 2 - 40 - Math.random() * H * 0.6;
      const sp = 700 + Math.random() * 500;
      const a = Math.PI * 0.72 + (Math.random() - 0.5) * 0.12;
      const p = this._add({ kind: K_METEOR, x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.8 + Math.random() * 0.7, max: 1.5, size: 2 + Math.random() * 2.5, color: pick(STAR_COLORS), rot: 0, vr: 0, drag: 0, grav: 0, real: true, sway: 0, swaySpd: 0, delay: 0 });
      if (p) { p.max = p.life; p.life += Math.random() * 0.4; p.max = p.life; }
    }
    // petals of stardust swirling out
    const np = Math.round(36 * intensity * this.q.spawn); // fewer petals: they hid the nightmares
    for (let i = 0; i < np; i++) {
      const a = Math.random() * TAU;
      const sp = 120 + Math.random() * 380;
      const p = this._part(K_PETAL, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 1.6 + Math.random() * 1.6, 4 + Math.random() * 4, pick(PETAL_COLORS));
      if (p) { p.drag = 1.6; p.grav = 18; p.vr = rand(-3, 3); p.real = true; p.swaySpd = 2 + Math.random() * 2; }
    }
    this.burst(x, y, '#fff6d8', Math.round(34 * intensity), 520, 0.9);
    // soft shockwave rings
    for (let k = 0; k < 2; k++) {
      this._add({ kind: K_RING, x, y, vx: 0, vy: 0, life: 0.9 + k * 0.3, max: 0.9 + k * 0.3, size: (420 + k * 180) * (0.8 + intensity * 0.2), color: k ? '#bfe3ff' : '#fbf7ff', rot: 0, vr: 0, drag: 0, grav: 0, real: true, sway: 0, swaySpd: 0 });
    }
    this.addLight(x, y, 380 + 80 * intensity, 1.2, '#fff6d8');
    this.flash('#fff6e8', 0.25 + 0.08 * intensity);
    this.shake(6 + 3 * intensity);
  }

  // ---- background ------------------------------------------------------------
  drawBackground(ctx, game) {
    this.game = game;
    const W = game.width, H = game.height;
    const cam = game.camera || { x: 0, y: 0 };
    const x0 = cam.x - W / 2 - 40, y0 = cam.y - H / 2 - 40, x1 = cam.x + W / 2 + 40, y1 = cam.y + H / 2 + 40;
    this.view = { x0, y0, x1, y1 };
    this._buildLit(game, cam, W, H);

    // far sky (gradient + nebula + far stars). Soft, so on lower quality tiers it is
    // rendered at half resolution into one opaque layer and blitted once.
    if (this.q.skyLowRes) {
      const ds = Math.max(0.25, (game.dpr || 1) * 0.5);
      const sw = Math.ceil((x1 - x0) * ds), sh = Math.ceil((y1 - y0) * ds);
      if (!this._skyC || this._skyC.width !== sw || this._skyC.height !== sh) {
        this._skyC = makeCanvas(sw, sh);
        this._skyCtx = this._skyC.getContext('2d');
      }
      const g = this._skyCtx;
      g.setTransform(ds, 0, 0, ds, -x0 * ds, -y0 * ds);
      this._farSky(g, cam, W, H, x0, y0, x1, y1);
      ctx.drawImage(this._skyC, x0, y0, x1 - x0, y1 - y0);
    } else {
      this._farSky(ctx, cam, W, H, x0, y0, x1, y1);
    }
    ctx.globalCompositeOperation = 'lighter';
    this._starLayer(ctx, cam, W, H, 0.2, 120, 0.5, 2.2, 0.9, 23);

    // sleeping moon (far, nearly fixed)
    ctx.globalCompositeOperation = 'source-over';
    const m = this._moonPos(game);
    this._drawMoon(ctx, m.x + cam.x - W / 2, m.y + cam.y - H / 2, m.r);

    // the dream ground: cloud sea + star meadow (cached chunks)
    const cx0 = Math.floor(x0 / CHUNK), cy0 = Math.floor(y0 / CHUNK);
    const cx1 = Math.floor(x1 / CHUNK), cy1 = Math.floor(y1 / CHUNK);
    for (let j = cy0; j <= cy1; j++) {
      for (let i = cx0; i <= cx1; i++) {
        const key = i + ',' + j;
        let c = this.chunks.get(key);
        if (!c) {
          c = renderChunk(i, j);
          this.chunks.set(key, c);
          if (this.chunks.size > 40) this.chunks.delete(this.chunks.keys().next().value);
        } else {
          // refresh LRU order
          this.chunks.delete(key);
          this.chunks.set(key, c);
        }
        ctx.drawImage(c, i * CHUNK, j * CHUNK, CHUNK, CHUNK);
      }
    }
    // prefetch: render at most one chunk per frame in the ring around the view, so walking
    // into new ground never has to build a whole row of chunks in a single frame
    prefetch: for (let j = cy0 - 1; j <= cy1 + 1; j++) {
      for (let i = cx0 - 1; i <= cx1 + 1; i++) {
        const key = i + ',' + j;
        if (this.chunks.has(key)) continue;
        this.chunks.set(key, renderChunk(i, j));
        if (this.chunks.size > 40) this.chunks.delete(this.chunks.keys().next().value);
        break prefetch;
      }
    }

    // twinkling ground sparkles (world-locked)
    ctx.globalCompositeOperation = 'lighter';
    const G = 72;
    const gx0 = Math.floor(x0 / G), gy0 = Math.floor(y0 / G), gx1 = Math.floor(x1 / G), gy1 = Math.floor(y1 / G);
    const wt = this.wt;
    const sparkleP = 0.42 * this.q.sparkle;
    for (let j = gy0; j <= gy1; j++) {
      for (let i = gx0; i <= gx1; i++) {
        const h = hash2(i, j, 91);
        if (h > sparkleP) continue;
        const h2 = hash2(i, j, 92), h3 = hash2(i, j, 93);
        const tw = 0.5 + 0.5 * Math.sin(wt * (0.8 + h2 * 2.2) + h3 * 40);
        const a = 0.12 + tw * tw * 0.55;
        const sz = 5 + h * 14 * tw;
        const col = STAR_COLORS[(h3 * STAR_COLORS.length) | 0];
        ctx.globalAlpha = a;
        const spr = h < 0.08 ? starSprite(col) : glowSprite(col);
        ctx.drawImage(spr, i * G + h2 * G - sz / 2, j * G + h3 * G - sz / 2, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _farSky(ctx, cam, W, H, x0, y0, x1, y1) {
    // base night gradient (screen-fixed)
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const gr = ctx.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, '#0b0a1f');
    gr.addColorStop(0.55, '#15122f');
    gr.addColorStop(1, '#1a1640');
    ctx.fillStyle = gr;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // far nebula tile with parallax
    if (!this._sky) this._sky = renderSkyTile();
    const par = 0.06;
    const skx = cam.x * (1 - par), sky = cam.y * (1 - par); // world position of tile origin drift
    const sx0 = Math.floor((x0 - skx) / SKY_TILE), sy0 = Math.floor((y0 - sky) / SKY_TILE);
    for (let j = sy0; j * SKY_TILE + sky < y1; j++)
      for (let i = sx0; i * SKY_TILE + skx < x1; i++)
        ctx.drawImage(this._sky, Math.round(i * SKY_TILE + skx), Math.round(j * SKY_TILE + sky), SKY_TILE, SKY_TILE);
    // far parallax stars (sleepy twinkle in fx-world time)
    if (this.q.farStars) {
      ctx.globalCompositeOperation = 'lighter';
      this._starLayer(ctx, cam, W, H, 0.08, 46, 0.55, 1, 0.6, 11);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  _starLayer(ctx, cam, W, H, par, S, prob, size, bright, seed) {
    // sky coordinates = screen + cam*par
    const ox = cam.x * par, oy = cam.y * par;
    const i0 = Math.floor(ox / S), j0 = Math.floor(oy / S);
    const i1 = Math.floor((ox + W) / S), j1 = Math.floor((oy + H) / S);
    const wx = cam.x - W / 2, wy = cam.y - H / 2;
    const wt = this.wt;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const h = hash2(i, j, seed);
        if (h > prob) continue;
        const h2 = hash2(i, j, seed + 1), h3 = hash2(i, j, seed + 2);
        const sx = i * S + h2 * S - ox, sy = j * S + h3 * S - oy;
        const tw = 0.6 + 0.4 * Math.sin(wt * (0.5 + h * 3) + h2 * 50);
        const sz = (2 + h3 * 4) * size * (0.8 + tw * 0.3);
        const col = STAR_COLORS[(h * 97 | 0) % STAR_COLORS.length];
        ctx.globalAlpha = bright * tw * (0.35 + h2 * 0.65);
        const isStar = h3 > 0.9 && size > 1;
        const spr = isStar ? starSprite(col) : glowSprite(col);
        const s2 = isStar ? sz * 2.2 : sz;
        ctx.drawImage(spr, wx + sx - s2 / 2, wy + sy - s2 / 2, s2, s2);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** World-space circles the darkness layer cuts open this frame (player starlight, moon glow,
   *  the temporary lights drawLighting will use). Built once per frame in drawBackground. */
  _buildLit(game, cam, W, H) {
    const L = (this._lit ||= []);
    L.length = 0;
    const p = game.player;
    if (p) {
      const lr = p.lightRadius;
      L.push(p.x, p.y, (typeof lr === 'number' && isFinite(lr) && lr > 0 ? lr : 250) * 1.05);
    }
    const m = this._moonPos(game);
    L.push(m.x + cam.x - W / 2, m.y + cam.y - H / 2, m.r * 3.2);
    const nl = this.q.cutLights, ls = this.lights;
    for (let i = Math.max(0, ls.length - nl); i < ls.length; i++) {
      const o = ls[i];
      L.push(o.x, o.y, o.r * (0.7 + 0.3 * o.life / o.max));
    }
  }
  /** False when (x,y) with radius pad lies entirely under the full darkness, so things drawn there
   *  before drawLighting are practically invisible (enemies.js skips their bodies; the threat
   *  overlay draws their rims above the darkness instead). */
  isLit(x, y, pad = 0) {
    const L = this._lit;
    if (!L || !L.length) return true;
    for (let i = 0; i < L.length; i += 3) {
      const dx = x - L[i], dy = y - L[i + 1], r = L[i + 2] + pad;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  _moonPos(game) {
    const W = game.width, H = game.height;
    const cam = game.camera || { x: 0, y: 0 };
    const dx = Math.max(-60, Math.min(60, -cam.x * 0.01));
    const dy = Math.max(-40, Math.min(40, -cam.y * 0.01));
    const r = Math.max(26, Math.min(48, Math.min(W, H) * 0.055));
    return { x: W * 0.84 + dx, y: H * 0.17 + dy, r };
  }

  _drawMoon(ctx, x, y, r) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.22;
    ctx.drawImage(glowSprite('#cbb8f0'), x - r * 6, y - r * 6, r * 12, r * 12);
    ctx.globalAlpha = 0.35;
    ctx.drawImage(glowSprite('#fff1d0'), x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const gr = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    gr.addColorStop(0, '#fffbea');
    gr.addColorStop(0.7, '#f6ecd0');
    gr.addColorStop(1, '#e6d8be');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    // soft craters
    ctx.fillStyle = 'rgba(205,190,170,0.35)';
    ctx.beginPath(); ctx.arc(x + r * 0.35, y + r * 0.35, r * 0.16, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x - r * 0.45, y + r * 0.42, r * 0.09, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.55, y - r * 0.3, r * 0.07, 0, TAU); ctx.fill();
    // sleeping face
    ctx.strokeStyle = 'rgba(140,115,120,0.75)';
    ctx.lineWidth = Math.max(1.2, r * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.08, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + r * 0.22, y - r * 0.08, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(245,181,200,0.45)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.5, y + r * 0.15, r * 0.12, r * 0.07, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(x + r * 0.4, y + r * 0.15, r * 0.12, r * 0.07, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  // ---- world layer -----------------------------------------------------------
  drawWorld(ctx) {
    const v = this.view;
    const inView = v
      ? (x, y, m) => x > v.x0 - m && x < v.x1 + m && y > v.y0 - m && y < v.y1 + m
      : () => true;

    // trails: glittering stardust bands
    if (this.trails.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const t of this.trails) this._drawTrail(ctx, t);
      ctx.restore();
    }

    const P = this.parts;
    if (P.length) {
      // Readability: the musou storm must not bury nightmares and their tears. The more particles
      // there are, the fainter/smaller the purely decorative ones get, and petals/feathers are
      // capped per quality tier (threats themselves are re-drawn above this layer by enemies.js).
      const clutter = clamp01((P.length - 300) / (this.q.parts * 0.6));
      const decoA = 0.85 * (1 - 0.45 * clutter);
      const glitA = 1 - 0.35 * clutter, glitS = 1 - 0.2 * clutter;
      let deco = this.q.deco;
      ctx.save();
      // rings + petals + feathers (normal blend, soft)
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        const k = p.kind;
        if (k === K_RING) {
          const t = 1 - p.life / p.max;
          const e = 1 - (1 - t) * (1 - t) * (1 - t);
          const rad = p.size * e;
          ctx.globalAlpha = (1 - t) * 0.55;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2 + 14 * (1 - t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, TAU);
          ctx.stroke();
          if (this.q.ringGlow) {
            ctx.globalAlpha = (1 - t) * 0.18;
            ctx.lineWidth = 30 * (1 - t) + 4;
            ctx.stroke();
          }
        }
      }
      // petals + feathers: cached sprites with one setTransform each (no path building)
      const M0 = ctx.getTransform();
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        const k = p.kind;
        if (k !== K_FEATHER && k !== K_PETAL) continue;
        if (!inView(p.x, p.y, 20)) continue;
        if (--deco < 0) break;
        const lf = p.life / p.max;
        ctx.globalAlpha = Math.min(1, lf * 2.5) * decoA;
        const feather = k === K_FEATHER;
        const spr = p.spr || (p.spr = feather ? featherSprite(p.color) : petalSprite(p.color));
        const sc = p.size / (feather ? 16 : 14);
        const fy = feather ? 1 : 0.35 + 0.65 * Math.abs(Math.sin(p.sway * 1.7));
        const c = Math.cos(p.rot) * sc, sn = Math.sin(p.rot) * sc;
        const a = c, b = sn, cc = -sn * fy, d = c * fy;
        ctx.setTransform(M0.a * a + M0.c * b, M0.b * a + M0.d * b, M0.a * cc + M0.c * d, M0.b * cc + M0.d * d, M0.a * p.x + M0.c * p.y + M0.e, M0.b * p.x + M0.d * p.y + M0.f);
        if (feather) ctx.drawImage(spr, -32, -16);
        else ctx.drawImage(spr, -16, -16);
      }
      ctx.setTransform(M0);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const M = ctx.getTransform();
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        const k = p.kind;
        if (k === K_RING || k === K_FEATHER || k === K_PETAL) continue;
        if (!inView(p.x, p.y, k === K_METEOR ? 300 : 30)) continue;
        const lf = p.life / p.max;
        if (k === K_DOT) {
          const s = p.size * (0.4 + lf * 0.9) * glitS;
          ctx.globalAlpha = Math.min(1, lf * 1.6) * 0.8 * glitA;
          ctx.drawImage(p.spr || (p.spr = glowSprite(p.color)), p.x - s, p.y - s, s * 2, s * 2);
        } else if (k === K_STAR) {
          const s = p.size * (0.5 + 0.5 * Math.sin(Math.min(1, (1 - lf) * 4) * Math.PI * 0.5 + 0.0)) * (0.5 + lf) * glitS;
          ctx.globalAlpha = Math.min(1, lf * 2) * glitA;
          const c = Math.cos(p.rot), sn = Math.sin(p.rot);
          ctx.setTransform(M.a * c + M.c * sn, M.b * c + M.d * sn, -M.a * sn + M.c * c, -M.b * sn + M.d * c, M.a * p.x + M.c * p.y + M.e, M.b * p.x + M.d * p.y + M.f);
          ctx.drawImage(p.spr || (p.spr = starSprite(p.color)), -s, -s, s * 2, s * 2);
          ctx.setTransform(M);
        } else if (k === K_METEOR) {
          const len = 160 + p.size * 30;
          const sp = Math.hypot(p.vx, p.vy) || 1;
          const tx = p.x - (p.vx / sp) * len, ty = p.y - (p.vy / sp) * len;
          const a = Math.min(1, lf * 2);
          if (this.q.meteorGrad) {
            const gr = ctx.createLinearGradient(p.x, p.y, tx, ty);
            gr.addColorStop(0, p.color);
            gr.addColorStop(1, 'rgba(203,184,240,0)');
            ctx.globalAlpha = a * 0.9;
            ctx.strokeStyle = gr;
          } else {
            ctx.globalAlpha = a * 0.45;
            ctx.strokeStyle = p.color;
          }
          ctx.lineCap = 'round';
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          const hs = p.size * 7;
          ctx.drawImage(starSprite(p.color), p.x - hs, p.y - hs, hs * 2, hs * 2);
          // shed a little dust
          if (Math.random() < 0.25 * this.q.spawn && this.parts.length < this.q.parts - 50) {
            const d = this._part(K_DOT, p.x, p.y, p.vx * 0.05 + rand(-20, 20), p.vy * 0.05 + rand(-20, 20), 0.5, 2 + Math.random() * 2, p.color);
            if (d) d.real = true;
          }
        }
      }
      ctx.restore();
    }

    // floating numbers
    if (this.texts.length) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const s of this.texts) {
        if (!inView(s.x, s.y, 80)) continue;
        const lf = s.life / s.max;
        const pop = s.age < 0.12 ? 0.6 + (s.age / 0.12) * 0.6 : 1.2 - Math.min(0.2, (s.age - 0.12) * 1.2);
        const size = s.size * pop;
        ctx.globalAlpha = Math.min(1, lf * 3);
        ctx.font = `800 ${size.toFixed(1)}px ${FONT}`;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.lineWidth = Math.max(3, size * 0.22);
        ctx.strokeStyle = 'rgba(42,31,72,0.85)';
        ctx.strokeText(s.text, 0, 0);
        ctx.fillStyle = s.color;
        ctx.fillText(s.text, 0, 0);
        if (s.big) {
          const w = ctx.measureText(s.text).width / 2 + size * 0.55;
          ctx.globalCompositeOperation = 'lighter';
          const ss = size * 0.9 * (0.85 + 0.15 * Math.sin(s.age * 18));
          ctx.drawImage(starSprite('#fff6d8'), -w - ss / 2, -size * 0.35 - ss / 2, ss, ss);
          ctx.drawImage(starSprite('#bfe3ff'), w - ss / 2 * 0.8, -size * 0.1 - ss / 2 * 0.8, ss * 0.8, ss * 0.8);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.restore();
      }
      ctx.restore();
    }
  }

  _drawTrail(ctx, t) {
    const lf = t.life / t.max;
    const dx = t.x2 - t.x1, dy = t.y2 - t.y1;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const ux = dx / len, uy = dy / len;
    const w = t.w * 0.5 * (0.35 + 0.65 * lf);
    // tapered lens: thin tail at start, fullest near the end, rounded tip
    const band = (wm, alpha, color) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        const s = i / steps;
        const ww = w * wm * Math.pow(s, 0.7) * (s > 0.85 ? Math.sqrt(1 - (s - 0.85) / 0.15 * 0.6) : 1);
        ctx.lineTo(t.x1 + dx * s + nx * ww, t.y1 + dy * s + ny * ww);
      }
      ctx.lineTo(t.x2 + ux * w * wm * 0.4, t.y2 + uy * w * wm * 0.4);
      for (let i = steps; i >= 1; i--) {
        const s = i / steps;
        const ww = w * wm * Math.pow(s, 0.7) * (s > 0.85 ? Math.sqrt(1 - (s - 0.85) / 0.15 * 0.6) : 1);
        ctx.lineTo(t.x1 + dx * s - nx * ww, t.y1 + dy * s - ny * ww);
      }
      ctx.closePath();
      ctx.fill();
    };
    band(1.25, 0.16 * lf, t.color);
    band(0.75, 0.32 * lf, t.color);
    band(0.28, 0.75 * lf, '#fbf7ff');
    // static glitter embedded in the band (deterministic per trail)
    const n = Math.min(26, Math.floor((len / 14) * this.q.trailGlitter));
    const r = rng((t.seed % 1) + 0.123 + t.seed * 1e-4);
    for (let i = 0; i < n; i++) {
      const s = r();
      const off = (r() - 0.5) * 2 * w * Math.pow(s, 0.7) * 0.9;
      const tw = 0.5 + 0.5 * Math.sin(this.rt * 9 + i * 1.7);
      const sz = (4 + r() * 8) * (0.5 + tw * 0.6) * lf;
      ctx.globalAlpha = lf * (0.4 + 0.6 * tw);
      const col = STAR_COLORS[i % STAR_COLORS.length];
      ctx.drawImage(starSprite(col), t.x1 + dx * s + nx * off - sz, t.y1 + dy * s + ny * off - sz, sz * 2, sz * 2);
    }
    ctx.globalAlpha = 1;
  }

  // ---- lighting (screen space) ----------------------------------------------------
  drawLighting(ctx, game) {
    const W = game.width, H = game.height, dpr = game.dpr || 1;
    const p = game.player;
    if (!W || !H) return;
    // the darkness is soft, so it is rendered at reduced resolution (fast) and scaled up
    const ds = Math.min(dpr, 0.5);
    const dw = Math.ceil(W * ds), dh = Math.ceil(H * ds);
    if (!this._dark || this._dark.width !== dw || this._dark.height !== dh) {
      this._dark = makeCanvas(dw, dh);
      this._darkCtx = this._dark.getContext('2d');
    }
    const o = this._darkCtx;
    const rt = game.realTime ?? this.rt;
    o.setTransform(ds, 0, 0, ds, 0, 0);
    o.globalCompositeOperation = 'source-over';
    o.clearRect(0, 0, W, H);
    // a touch lighter than pitch-black so nightmares' silhouettes stay readable just outside the light
    o.fillStyle = 'rgba(11,10,31,0.8)';
    o.fillRect(0, 0, W, H);

    o.globalCompositeOperation = 'destination-out';
    let R = 250, ps = { x: W / 2, y: H / 2 };
    if (p) {
      const lr = p.lightRadius;
      R = typeof lr === 'number' && isFinite(lr) && lr > 0 ? lr : 250;
      ps = game.worldToScreen ? game.worldToScreen(p.x, p.y) : ps;
      const sh = this.shakeOff;
      ps = { x: ps.x + sh.x, y: ps.y + sh.y };
    }
    // breathing starlight
    const breath = 1 + 0.035 * Math.sin(rt * 1.4) + 0.012 * Math.sin(rt * 3.9 + 1.3);
    const Rb = R * breath;
    this._cutLight(o, ps.x, ps.y, Rb, 1);
    // moon glow lets a bit of the sky through
    const m = this._moonPos(game);
    this._cutLight(o, m.x, m.y, m.r * 3.2, 0.55);
    // temporary lights (most recent few only, for speed)
    const nl = this.q.cutLights;
    const lights = this.lights.length > nl ? this.lights.slice(-nl) : this.lights;
    for (const L of lights) {
      const s = game.worldToScreen ? game.worldToScreen(L.x, L.y) : { x: L.x, y: L.y };
      const lf = L.life / L.max;
      const rr = L.r * (0.7 + 0.3 * lf);
      if (s.x + rr < 0 || s.x - rr > W || s.y + rr < 0 || s.y - rr > H) continue;
      this._cutLight(o, s.x, s.y, rr, Math.min(1, lf * 1.3) * 0.9);
    }
    // full-screen overlays (vignette, time-stop haze, low-light pulse, flashes) are composited
    // into this low-res layer: source-over is associative, so the result matches drawing them
    // one by one at full resolution, but costs one full-screen blend instead of five.
    this._updateStopK(game);
    o.globalCompositeOperation = 'source-over';
    this._overlays(o, game, W, H, rt);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this._dark, 0, 0, W, H);

    // gentle moon-white / lavender tint of the starlight
    ctx.globalCompositeOperation = 'lighter';
    if (this.q.tint) ctx.drawImage(tintSprite(), ps.x - Rb, ps.y - Rb, Rb * 2, Rb * 2);
    for (let li = Math.max(0, lights.length - this.q.glowLights); li < lights.length; li++) {
      const L = lights[li];
      const s = game.worldToScreen ? game.worldToScreen(L.x, L.y) : L;
      const lf = L.life / L.max;
      const rr = L.r * 0.6;
      ctx.globalAlpha = lf * 0.22;
      ctx.drawImage(glowSprite(L.color || '#fff6d8'), s.x - rr, s.y - rr, rr * 2, rr * 2);
    }
    // stardust motes drifting on the rim of the light
    const n = this.q.motes;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rt * (0.05 + (i % 3) * 0.02) * (i % 2 ? 1 : -1);
      const rr = Rb * (0.9 + 0.07 * Math.sin(rt * 0.7 + i * 2.1));
      const tw = 0.5 + 0.5 * Math.sin(rt * 2 + i * 1.3);
      const s = 3 + tw * 4;
      ctx.globalAlpha = 0.18 + tw * 0.3;
      ctx.drawImage(glowSprite(STAR_COLORS[i % STAR_COLORS.length]), ps.x + Math.cos(a) * rr - s, ps.y + Math.sin(a) * rr - s, s * 2, s * 2);
    }

    // eyes of the nightmares lurking in the dark
    const enemies = game.enemies;
    if (enemies && enemies.length && p) {
      const eyeGlow = glowSprite('#ff6b8a');
      const eyeSpr = eyeSprite();
      let eyeBudget = this.q.eyes;
      for (const e of enemies) {
        if (!e || e.dead) continue;
        if (!e.isBoss && --eyeBudget < 0) continue;
        const s = game.worldToScreen(e.x, e.y);
        const er = e.r || 12;
        if (s.x < -er * 2 || s.x > W + er * 2 || s.y < -er * 2 || s.y > H + er * 2) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        const vis = smooth(Rb * 0.62, Rb * 1.0, d);
        if (vis <= 0.01) continue;
        let seed = this._eyeSeeds.get(e);
        if (seed === undefined) { seed = Math.random(); this._eyeSeeds.set(e, seed); }
        // blink (uses fx-world time so blinking freezes with the world)
        const bt = (this.wt * (0.25 + seed * 0.2) + seed * 7) % 1;
        const open = bt > 0.96 ? 0.15 : 1;
        if (e.isBoss) this._bossEyes(ctx, s.x, s.y, er, vis, open, eyeGlow);
        else {
          const sz = Math.max(1.6, Math.min(5, er * 0.16));
          const gap = er * 0.36;
          const ey = s.y - er * 0.12;
          const pulse = 0.8 + 0.2 * Math.sin(this.wt * 3 + seed * 20);
          ctx.globalAlpha = vis * pulse;
          const gs = sz * 5, gh = gs * open;
          ctx.drawImage(eyeSpr, s.x - gap - gs, ey - gh, gs * 2, gh * 2);
          ctx.drawImage(eyeSpr, s.x + gap - gs, ey - gh, gs * 2, gh * 2);
        }
      }
    }
    ctx.restore();
  }

  _cutLight(o, x, y, r, a) {
    if (r <= 0 || a <= 0) return;
    o.globalAlpha = Math.min(1, a);
    o.drawImage(cutSprite(), x - r, y - r, r * 2, r * 2);
    o.globalAlpha = 1;
  }

  _bossEyes(ctx, x, y, r, vis, open, eyeGlow) {
    const gap = r * 0.34, ey = y - r * 0.12;
    const ew = r * 0.17, eh = r * 0.11 * open;
    ctx.globalAlpha = vis * 0.6;
    const gs = ew * 3.2;
    ctx.drawImage(eyeGlow, x - gap - gs, ey - gs, gs * 2, gs * 2);
    ctx.drawImage(eyeGlow, x + gap - gs, ey - gs, gs * 2, gs * 2);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = vis;
    // sad droopy eyes
    for (const sgn of [-1, 1]) {
      const cx = x + gap * sgn;
      ctx.fillStyle = '#ff8aa3';
      ctx.beginPath();
      ctx.ellipse(cx, ey, ew, Math.max(1, eh), sgn * -0.25, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffe3ea';
      ctx.beginPath();
      ctx.arc(cx - ew * 0.3, ey - eh * 0.3, ew * 0.22, 0, TAU);
      ctx.fill();
      // falling tears
      for (let k = 0; k < 2; k++) {
        const ph = ((this.wt * 0.5 + k * 0.5 + (sgn > 0 ? 0.25 : 0)) % 1);
        const ty = ey + eh + ph * r * 0.8;
        ctx.globalAlpha = vis * (1 - ph) * 0.9;
        ctx.fillStyle = '#bfe3ff';
        ctx.beginPath();
        ctx.ellipse(cx + sgn * ew * 0.4, ty, r * 0.03, r * 0.05, 0, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = vis;
    }
    ctx.globalCompositeOperation = 'lighter';
  }

  // ---- screen overlay ---------------------------------------------------------
  _updateStopK(game) {
    const dt = this.dt || 0;
    const playing = game.state === 'playing';
    const ts = typeof game.timeScale === 'number' ? game.timeScale : 1;
    const target = playing ? clamp01((1 - ts) / 0.9) : 0;
    this.stopK += (target - this.stopK) * Math.min(1, dt * (target > this.stopK ? 4 : 9));
  }

  /** Full-screen tints, drawn into the low-res darkness layer (ctx o is in logical px). */
  _overlays(o, game, W, H, rt) {
    const k = this.stopK * this.stopK * (3 - 2 * this.stopK);
    const p = game.player;
    const cx = W / 2, cy = H / 2, r0 = Math.min(W, H), r1 = Math.hypot(W, H);
    // soft vignette (always)
    const vg = o.createRadialGradient(cx, cy, r0 * 0.35, cx, cy, r1 * 0.6);
    vg.addColorStop(0, 'rgba(11,10,31,0)');
    vg.addColorStop(1, 'rgba(8,6,24,0.55)');
    o.fillStyle = vg;
    o.fillRect(0, 0, W, H);
    // time-stop: hazy lavender stillness
    if (k > 0.01) {
      o.fillStyle = `rgba(120,110,210,${0.09 * k})`;
      o.fillRect(0, 0, W, H);
      const eg = o.createRadialGradient(cx, cy, r0 * 0.3, cx, cy, r1 * 0.55);
      eg.addColorStop(0, 'rgba(150,140,230,0)');
      eg.addColorStop(0.7, `rgba(140,130,220,${0.12 * k})`);
      eg.addColorStop(1, `rgba(190,180,250,${0.3 * k})`);
      o.fillStyle = eg;
      o.fillRect(0, 0, W, H);
    }
    // low starlight: soft pink-red pulse
    if (game.state === 'playing' && p && typeof p.light === 'number') {
      const ratio = p.light / (p.maxLight || 100);
      if (ratio < 0.35) {
        const w = (0.35 - ratio) / 0.35;
        const pulse = 0.55 + 0.45 * Math.sin(rt * (4 + w * 3));
        const lg = o.createRadialGradient(cx, cy, r0 * 0.3, cx, cy, r1 * 0.55);
        lg.addColorStop(0, 'rgba(255,107,138,0)');
        lg.addColorStop(1, `rgba(255,107,138,${0.35 * w * pulse})`);
        o.fillStyle = lg;
        o.fillRect(0, 0, W, H);
      }
    }
    // flashes
    for (const f of this.flashes) {
      o.globalAlpha = Math.max(0, Math.min(1, f.a));
      o.fillStyle = f.color;
      o.fillRect(0, 0, W, H);
    }
    o.globalAlpha = 1;
  }

  drawScreen(ctx, game) {
    const W = game.width, H = game.height;
    const rt = game.realTime ?? this.rt;
    const dt = this.dt || 0;
    const k = this.stopK * this.stopK * (3 - 2 * this.stopK);
    const p = game.player;
    if (k <= 0.01 && !this.screenParts.length) return;

    ctx.save();
    // floating "zzz" & motes while time is stopped (vignette/haze/flashes live in drawLighting)
    if (k > 0.01) {
      this.zzzTimer -= dt;
      if (this.zzzTimer <= 0 && k > 0.4) {
        this.zzzTimer = 0.55 + Math.random() * 0.4;
        let px = W / 2, py = H / 2;
        if (p && game.worldToScreen) { const s = game.worldToScreen(p.x, p.y); px = s.x; py = s.y; }
        this.screenParts.push({ z: true, x: px + 10 + Math.random() * 10, y: py - 32, vx: 12 + Math.random() * 10, vy: -16 - Math.random() * 8, life: 3, max: 3, size: 11 + Math.random() * 5, ph: Math.random() * TAU });
        if (Math.random() < 0.6) {
          this.screenParts.push({ z: true, x: Math.random() * W, y: H * (0.3 + Math.random() * 0.6), vx: 6, vy: -10, life: 4, max: 4, size: 14 + Math.random() * 10, ph: Math.random() * TAU, faint: true });
        }
      }
      const cap = 20 + this.q.motes * 2;
      if (this.screenParts.length < cap && Math.random() < dt * 14 * k) {
        this.screenParts.push({ z: false, x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 6, vy: -4 - Math.random() * 6, life: 3 + Math.random() * 2, max: 5, size: 1.5 + Math.random() * 2.5, ph: Math.random() * TAU });
      }
    }
    if (this.screenParts.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const s of this.screenParts) {
        const lf = s.life / s.max;
        const fade = Math.min(1, (1 - lf) * 4) * Math.min(1, lf * 2.5) * Math.max(k, 0);
        if (fade <= 0.01) continue;
        if (s.z) {
          ctx.globalAlpha = fade * (s.faint ? 0.25 : 0.75);
          ctx.fillStyle = '#e6dcff';
          ctx.font = `800 ${(s.size * (0.7 + (1 - lf) * 0.5)).toFixed(1)}px ${FONT}`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(42,31,72,0.4)';
          ctx.strokeText('z', s.x, s.y);
          ctx.fillText('z', s.x, s.y);
        } else {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fade * (0.5 + 0.5 * Math.sin(rt * 2 + s.ph));
          const sz = s.size * 3;
          ctx.drawImage(glowSprite(STAR_COLORS[(s.ph * 10 | 0) % STAR_COLORS.length]), s.x - sz, s.y - sz, sz * 2, sz * 2);
          ctx.globalCompositeOperation = 'source-over';
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}
