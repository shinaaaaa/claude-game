// 夢の夜の背景：空のグラデ・遠い星雲（タイル）・遠景の星・眠る月・雲海と星の野原（チャンク）・地面のきらめき。
// 地面チャンクは「柔らかいもの（雲・帯）」を半解像度のキャンバスに、「くっきりした小物（星の花・ちり・欠けた月・
// 眠る生きもの）」をアトラスのスプライトにして、チャンクごとの静的な ParticleContainer（転送は 1 回だけ）に置く。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { SpriteBatch, packColor } from './batch.js';
import { canvasTexture } from './textures.js';
import { parseColor } from './gfx.js';

const TAU = Math.PI * 2;
const STAR_COLORS = ['#fff6d8', '#bfe3ff', '#e6dcff', '#fbf7ff', '#f5c9e0'];
const STAR_C = STAR_COLORS.map((c) => parseColor(c).c);
const CELL = 128, CHUNK = 512, CHUNK_CELLS = CHUNK / CELL;
const SOFT = 0.5;            // 雲・帯のキャンバスの解像度（論理 1px あたり）
const MAX_CHUNKS = 40;
const SKY_TILE = 1024;

export function hash2(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function rng(seed) {
  let a = (seed * 4294967296) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickR = (r, arr) => arr[(r() * arr.length) | 0];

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

/** チャンク (cx, cy) を作る：柔らかい層のキャンバスと、小物の一覧（同じ乱数列なので見た目は以前と同じ配置） */
function buildChunk(cx, cy, T) {
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(CHUNK * SOFT);
  const g = c.getContext('2d');
  const ox = cx * CHUNK, oy = cy * CHUNK;
  g.setTransform(SOFT, 0, 0, SOFT, -ox * SOFT, -oy * SOFT);
  // 大きな淡い雲海の帯（隣のチャンクの分も描いて継ぎ目を消す）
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
  // セルごとの小物。雲のかたまりは隣のセルの分も描く（はみ出し）、小物は自分のセルの分だけ
  const decals = [];
  const own0x = cx * CHUNK_CELLS, own0y = cy * CHUNK_CELLS;
  const c0x = own0x - 1, c0y = own0y - 1;
  for (let j = c0y; j <= c0y + CHUNK_CELLS + 1; j++) {
    for (let i = c0x; i <= c0x + CHUNK_CELLS + 1; i++) {
      const r = rng(hash2(i, j, 3));
      const bx = i * CELL, by = j * CELL;
      const roll = r();
      if (roll < 0.2) drawCloudPuff(g, bx + r() * CELL, by + r() * CELL, 34 + r() * 60, r, 0.06 + r() * 0.04);
      const own = i >= own0x && i < own0x + CHUNK_CELLS && j >= own0y && j < own0y + CHUNK_CELLS;
      if (!own) continue;
      // ちり
      const dn = 3 + ((r() * 5) | 0);
      for (let k = 0; k < dn; k++) {
        const blue = r() < 0.5;
        const x = bx + r() * CELL, y = by + r() * CELL, rad = 0.5 + r() * 0.9;
        decals.push({ tex: T.discS, x, y, s: rad / 3.8, rot: 0, color: blue ? packColor(0xbfe3ff, 0.35) : packColor(0xfff6d8, 0.3) });
      }
      // 星の花（小さな群れで咲く）
      if (r() < 0.32) {
        const fx = bx + r() * CELL, fy = by + r() * CELL;
        const fn = 1 + ((r() * 4) | 0);
        const col = pickR(r, ['#fff6d8', '#bfe3ff', '#cbb8f0', '#f5b5c8', '#fbf7ff']);
        for (let k = 0; k < fn; k++) {
          const x = fx + (r() - 0.5) * 40, y = fy + (r() - 0.5) * 30, rad = 2.5 + r() * 3, rot = r() * TAU;
          decals.push({ tex: T.flowerBase.get(col), x, y, s: rad / 5.5, rot: 0, color: -1 });
          decals.push({ tex: T.flowerStar.get(col), x, y, s: rad / 5.5, rot, color: -1 });
        }
      }
      if (r() < 0.045) {
        const x = bx + r() * CELL, y = by + r() * CELL, rad = 7 + r() * 9, rot = r() * TAU;
        decals.push({ tex: T.groundMoon, x, y, s: rad / 16, rot, color: -1 });
      }
      if (r() < 0.022) {
        const x = bx + 20 + r() * (CELL - 40), y = by + 20 + r() * (CELL - 40), s = 0.9 + r() * 0.4, kind = (r() * 3) | 0, flip = r() < 0.5;
        decals.push({ tex: T.critters[kind * 2 + (flip ? 1 : 0)], x, y, s: s / 1.3, rot: 0, color: -1 });
      }
    }
  }
  return { canvas: c, decals };
}

function renderSkyTile() {
  const s = 0.5;
  const c = document.createElement('canvas');
  c.width = c.height = SKY_TILE * s;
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
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(230,225,255,${0.1 + r() * 0.35})`;
    g.fillRect(r() * SKY_TILE, r() * SKY_TILE, 1.4, 1.4);
  }
  return c;
}

/** 月の位置（画面座標）。fx の暗闇もこの位置を少し照らす */
export function moonPos(game) {
  const W = game.width, H = game.height;
  const cam = game.camera || { x: 0, y: 0 };
  const dx = Math.max(-60, Math.min(60, -cam.x * 0.01));
  const dy = Math.max(-40, Math.min(40, -cam.y * 0.01));
  const r = Math.max(26, Math.min(48, Math.min(W, H) * 0.055));
  return { x: W * 0.84 + dx, y: H * 0.17 + dy, r };
}

export class WorldBackground {
  /**
   * @param {PIXI.Container} screenLayer 画面座標（空のグラデ）
   * @param {PIXI.Container} worldLayer ワールド座標（カメラ変換の中）
   */
  constructor(T, screenLayer, worldLayer) {
    this.T = T;
    // 空のグラデ（画面に固定）
    this.skyGrad = new PIXI.Sprite(canvasTexture(1, 256, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, '#0b0a1f'); gr.addColorStop(0.55, '#15122f'); gr.addColorStop(1, '#1a1640');
      g.fillStyle = gr; g.fillRect(0, 0, 1, 256);
    }));
    screenLayer.addChild(this.skyGrad);
    // 遠い星雲（視差つきのタイル）
    const skyTex = canvasTexture(SKY_TILE * 0.5, SKY_TILE * 0.5, (g, c) => g.drawImage(renderSkyTile(), 0, 0), { repeat: true, resolution: 0.5 });
    this.nebula = new PIXI.TilingSprite({ texture: skyTex, width: 100, height: 100 });
    worldLayer.addChild(this.nebula);
    this.stars = new SpriteBatch(worldLayer, 'add', 'skyStars');
    this.moon = new PIXI.Sprite(T.moon);
    worldLayer.addChild(this.moon);
    this.ground = new PIXI.Container({ label: 'groundChunks' });
    worldLayer.addChild(this.ground);
    this.sparkles = new SpriteBatch(worldLayer, 'add', 'groundSparkles');
    this.chunks = new Map();
    this.view = null;
  }

  _chunk(i, j) {
    const key = i + ',' + j;
    let ch = this.chunks.get(key);
    if (ch) {
      // LRU の順を更新
      this.chunks.delete(key); this.chunks.set(key, ch);
      return ch;
    }
    const { canvas, decals } = buildChunk(i, j, this.T);
    const tex = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas, resolution: SOFT, scaleMode: 'linear' }) });
    const node = new PIXI.Container();
    const soft = new PIXI.Sprite(tex);
    soft.x = i * CHUNK; soft.y = j * CHUNK;
    node.addChild(soft);
    // 小物：ページごとに静的な ParticleContainer（転送は作ったときだけ）
    const byPage = new Map();
    for (const d of decals) {
      const pg = d.tex.page || 0;
      let pc = byPage.get(pg);
      if (!pc) {
        pc = new PIXI.ParticleContainer({ dynamicProperties: { position: false, rotation: false, vertex: false, uvs: false, color: false } });
        pc.texture = d.tex;
        byPage.set(pg, pc);
        node.addChild(pc);
      }
      pc.particleChildren.push({ texture: d.tex, x: d.x, y: d.y, scaleX: d.s, scaleY: d.s, anchorX: 0.5, anchorY: 0.5, rotation: d.rot, color: d.color });
    }
    for (const pc of byPage.values()) pc.update();
    ch = { node, tex };
    this.ground.addChild(node);
    this.chunks.set(key, ch);
    while (this.chunks.size > MAX_CHUNKS) {
      const k0 = this.chunks.keys().next().value;
      const old = this.chunks.get(k0);
      this.chunks.delete(k0);
      old.node.destroy({ children: true });
      old.tex.destroy(true);
    }
    return ch;
  }

  sync(game, fx) {
    const W = game.width, H = game.height;
    const cam = game.camera;
    const x0 = cam.x - W / 2 - 40, y0 = cam.y - H / 2 - 40, x1 = cam.x + W / 2 + 40, y1 = cam.y + H / 2 + 40;
    this.view = { x0, y0, x1, y1 };
    const q = fx.q;
    const wt = fx.wt;

    this.skyGrad.width = W; this.skyGrad.height = H;
    // 星雲：タイルの原点が cam*(1-視差) に乗って流れる
    const par = 0.06;
    const skx = cam.x * (1 - par), sky = cam.y * (1 - par);
    this.nebula.x = x0; this.nebula.y = y0;
    this.nebula.width = x1 - x0; this.nebula.height = y1 - y0;
    this.nebula.tilePosition.set(Math.round(skx - x0), Math.round(sky - y0));

    // 遠景の星（加算）
    const B = this.stars;
    B.begin();
    if (q.farStars) this._starLayer(B, cam, W, H, 0.08, 46, 0.55, 1, 0.6, 11, wt);
    this._starLayer(B, cam, W, H, 0.2, 120, 0.5, 2.2, 0.9, 23, wt);
    // 眠る月：後光（加算）＋本体
    const m = moonPos(game);
    const mx = m.x + cam.x - W / 2, my = m.y + cam.y - H / 2, mr = m.r;
    B.put(this.T.glow, mx, my, (mr * 12) / 64, (mr * 12) / 64, 0, packColor(0xcbb8f0, 0.22));
    B.put(this.T.glow, mx, my, (mr * 5.2) / 64, (mr * 5.2) / 64, 0, packColor(0xfff1d0, 0.35));
    B.end();
    this.moon.x = mx; this.moon.y = my;
    this.moon.scale.set(mr / 48);

    // 夢の地面（チャンク）。見えている分を表示、外周は 1 フレーム 1 枚ずつ先に作る
    const cx0 = Math.floor(x0 / CHUNK), cy0 = Math.floor(y0 / CHUNK);
    const cx1 = Math.floor(x1 / CHUNK), cy1 = Math.floor(y1 / CHUNK);
    for (const ch of this.chunks.values()) ch.node.visible = false;
    for (let j = cy0; j <= cy1; j++) for (let i = cx0; i <= cx1; i++) this._chunk(i, j).node.visible = true;
    prefetch: for (let j = cy0 - 1; j <= cy1 + 1; j++) {
      for (let i = cx0 - 1; i <= cx1 + 1; i++) {
        if (this.chunks.has(i + ',' + j)) continue;
        this._chunk(i, j).node.visible = false;
        break prefetch;
      }
    }

    // 地面のきらめき（ワールドに固定、世界時間で瞬く）
    const S = this.sparkles;
    S.begin();
    const G = 72;
    const gx0 = Math.floor(x0 / G), gy0 = Math.floor(y0 / G), gx1 = Math.floor(x1 / G), gy1 = Math.floor(y1 / G);
    const sparkleP = 0.42 * q.sparkle;
    for (let j = gy0; j <= gy1; j++) {
      for (let i = gx0; i <= gx1; i++) {
        const h = hash2(i, j, 91);
        if (h > sparkleP) continue;
        const h2 = hash2(i, j, 92), h3 = hash2(i, j, 93);
        const tw = 0.5 + 0.5 * Math.sin(wt * (0.8 + h2 * 2.2) + h3 * 40);
        const a = 0.12 + tw * tw * 0.55;
        const sz = 5 + h * 14 * tw;
        const col = STAR_C[(h3 * STAR_C.length) | 0];
        S.put(h < 0.08 ? this.T.star : this.T.glow, i * G + h2 * G, j * G + h3 * G, sz / 64, sz / 64, 0, packColor(col, a));
      }
    }
    S.end();
  }

  _starLayer(B, cam, W, H, par, S, prob, size, bright, seed, wt) {
    const ox = cam.x * par, oy = cam.y * par;
    const i0 = Math.floor(ox / S), j0 = Math.floor(oy / S);
    const i1 = Math.floor((ox + W) / S), j1 = Math.floor((oy + H) / S);
    const wx = cam.x - W / 2, wy = cam.y - H / 2;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const h = hash2(i, j, seed);
        if (h > prob) continue;
        const h2 = hash2(i, j, seed + 1), h3 = hash2(i, j, seed + 2);
        const sx = i * S + h2 * S - ox, sy = j * S + h3 * S - oy;
        const tw = 0.6 + 0.4 * Math.sin(wt * (0.5 + h * 3) + h2 * 50);
        const sz = (2 + h3 * 4) * size * (0.8 + tw * 0.3);
        const col = STAR_C[(h * 97 | 0) % STAR_C.length];
        const a = bright * tw * (0.35 + h2 * 0.65);
        const isStar = h3 > 0.9 && size > 1;
        const s2 = isStar ? sz * 2.2 : sz;
        B.put(isStar ? this.T.star : this.T.glow, wx + sx, wy + sy, s2 / 64, s2 / 64, 0, packColor(col, a));
      }
    }
  }
}
