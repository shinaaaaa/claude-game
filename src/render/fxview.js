// 演出の描画：光の粒（星屑・花びら・羽・流れ星・衝撃波）、突進の星の帯、浮き文字、光と闇（暗闇＋星明かり）、
// 時間停止の「z」と光の粒。シミュレーション（粒の生成・寿命・品質の自動調整）は fx.js、ここは描くだけ。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { SpriteBatch, packColor } from './batch.js';
import { GfxCtx, parseColor } from './gfx.js';
import { rng, moonPos } from './world.js';
import { canvasTexture } from './textures.js';

const TAU = Math.PI * 2;
const STAR_COLORS = ['#fff6d8', '#bfe3ff', '#e6dcff', '#fbf7ff', '#f5c9e0'];
const STAR_C = STAR_COLORS.map((c) => parseColor(c).c);
const K_DOT = 0, K_STAR = 1, K_FEATHER = 2, K_PETAL = 3, K_METEOR = 4, K_RING = 5;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const FONT = "'M PLUS Rounded 1c','Hiragino Maru Gothic ProN','Arial Rounded MT Bold','Nunito','Yu Gothic',sans-serif";
const col = (p) => (p._c ?? (p._c = parseColor(p.color).c));

// 浮き文字のビットマップフォント（白で作って tint で色を付ける。縁は暗い紫）
let fontsReady = false;
function installFonts(resolution) {
  if (fontsReady) return;
  fontsReady = true;
  const chars = [['0', '9'], ' +-!?COMB×x…！？・ー'];
  PIXI.BitmapFont.install({ name: 'nemuFloat', chars, resolution, padding: 6,
    style: { fontFamily: FONT, fontSize: 36, fontWeight: '800', fill: '#ffffff', stroke: { color: 'rgba(42,31,72,0.85)', width: 8, join: 'round' } } });
  PIXI.BitmapFont.install({ name: 'nemuZ', chars: ['z'], resolution, padding: 4,
    style: { fontFamily: FONT, fontSize: 36, fontWeight: '800', fill: '#ffffff', stroke: { color: 'rgba(42,31,72,0.4)', width: 7, join: 'round' } } });
}

/** BitmapText の使い回し */
class TextPool {
  constructor(layer, font) {
    this.layer = layer; this.font = font;
    this.pool = []; this.n = 0;
  }
  begin() { this.n = 0; }
  get(text) {
    let t = this.pool[this.n];
    if (!t) {
      t = new PIXI.BitmapText({ text, style: { fontFamily: this.font, fontSize: 36 } });
      t.anchor.set(0.5, 0.5);
      this.layer.addChild(t);
      this.pool[this.n] = t;
    } else if (t.text !== text) t.text = text;
    t.visible = true;
    this.n++;
    return t;
  }
  end() { for (let i = this.n; i < this.pool.length; i++) this.pool[i].visible = false; }
}

// ---------------------------------------------------------------------------
/** ワールド座標の演出（ネムの上、暗闇の下） */
export class FxWorldView {
  constructor(T, layer, resolution) {
    this.T = T;
    installFonts(resolution);
    this.trails = new SpriteBatch(layer, 'add', 'fxTrails');
    this.rings = new GfxCtx(new PIXI.Graphics({ label: 'fxRings' }));
    layer.addChild(this.rings.g);
    this.deco = new SpriteBatch(layer, 'normal', 'fxDeco');
    this.glit = new SpriteBatch(layer, 'add', 'fxGlitter');
    this.textLayer = new PIXI.Container({ label: 'fxTexts' });
    layer.addChild(this.textLayer);
    this.texts = new TextPool(this.textLayer, 'nemuFloat');
    this.textStars = new SpriteBatch(layer, 'add', 'fxTextStars');
  }

  sync(game, fx, view) {
    const T = this.T, q = fx.q;
    const inView = (x, y, m) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
    const rt = fx.rt;

    // 突進の星の帯（加算）
    const TB = this.trails;
    TB.begin();
    for (const t of fx.trails) {
      const lf = t.life / t.max;
      const dx = t.x2 - t.x1, dy = t.y2 - t.y1, len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ang = Math.atan2(dy, dx), nx = -dy / len, ny = dx / len;
      const w = t.w * 0.5 * (0.35 + 0.65 * lf);
      const c = col(t);
      TB.putA(T.lens, t.x1, t.y1, 0, 0.5, len / 256, (w * 1.25) / 32, ang, packColor(c, 0.16 * lf));
      TB.putA(T.lens, t.x1, t.y1, 0, 0.5, len / 256, (w * 0.75) / 32, ang, packColor(c, 0.32 * lf));
      TB.putA(T.lens, t.x1, t.y1, 0, 0.5, len / 256, (w * 0.28) / 32, ang, packColor(0xfbf7ff, 0.75 * lf));
      const n = Math.min(26, Math.floor((len / 14) * q.trailGlitter));
      const r = rng((t.seed % 1) + 0.123 + t.seed * 1e-4);
      for (let i = 0; i < n; i++) {
        const s = r();
        const off = (r() - 0.5) * 2 * w * Math.pow(s, 0.7) * 0.9;
        const tw = 0.5 + 0.5 * Math.sin(rt * 9 + i * 1.7);
        const sz = (4 + r() * 8) * (0.5 + tw * 0.6) * lf;
        TB.put(T.star, t.x1 + dx * s + nx * off, t.y1 + dy * s + ny * off, (sz * 2) / 64, (sz * 2) / 64, 0, packColor(STAR_C[i % 5], lf * (0.4 + 0.6 * tw)));
      }
    }
    TB.end();

    const P = fx.parts;
    const clutter = clamp01((P.length - 300) / (q.parts * 0.6));
    const decoA = 0.85 * (1 - 0.45 * clutter);
    const glitA = 1 - 0.35 * clutter, glitS = 1 - 0.2 * clutter;
    let deco = q.deco;
    // 衝撃波の輪（普通の合成、数は少ない）
    const RG = this.rings;
    RG.reset();
    const DB = this.deco, GB = this.glit;
    DB.begin(); GB.begin();
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      const k = p.kind;
      if (k === K_RING) {
        const t = 1 - p.life / p.max;
        const e = 1 - (1 - t) * (1 - t) * (1 - t);
        const rad = p.size * e;
        RG.globalAlpha = (1 - t) * 0.55;
        RG.strokeStyle = p.color;
        RG.lineWidth = 2 + 14 * (1 - t);
        RG.beginPath(); RG.arc(p.x, p.y, rad, 0, TAU); RG.stroke();
        if (q.ringGlow) { RG.globalAlpha = (1 - t) * 0.18; RG.lineWidth = 30 * (1 - t) + 4; RG.stroke(); }
        continue;
      }
      const lf = p.life / p.max;
      if (k === K_FEATHER || k === K_PETAL) {
        if (deco <= 0 || !inView(p.x, p.y, 20)) continue;
        deco--;
        const feather = k === K_FEATHER;
        const sc = p.size / (feather ? 16 : 14);
        const fy = feather ? 1 : 0.35 + 0.65 * Math.abs(Math.sin(p.sway * 1.7));
        DB.put(feather ? T.feather : T.petal, p.x, p.y, sc, sc * fy, p.rot, packColor(col(p), Math.min(1, lf * 2.5) * decoA));
        continue;
      }
      if (!inView(p.x, p.y, k === K_METEOR ? 300 : 30)) continue;
      if (k === K_DOT) {
        const s = p.size * (0.4 + lf * 0.9) * glitS;
        GB.put(T.glow, p.x, p.y, (s * 2) / 64, (s * 2) / 64, 0, packColor(col(p), Math.min(1, lf * 1.6) * 0.8 * glitA));
      } else if (k === K_STAR) {
        const s = p.size * (0.5 + 0.5 * Math.sin(Math.min(1, (1 - lf) * 4) * Math.PI * 0.5)) * (0.5 + lf) * glitS;
        GB.put(T.star, p.x, p.y, (s * 2) / 64, (s * 2) / 64, p.rot, packColor(col(p), Math.min(1, lf * 2) * glitA));
      } else if (k === K_METEOR) {
        const len = 160 + p.size * 30;
        const a = Math.min(1, lf * 2);
        const ang = Math.atan2(p.vy, p.vx);
        GB.putA(T.streak, p.x, p.y, 1, 0.5, len / 128, p.size / 8, ang, packColor(col(p), q.meteorGrad ? a * 0.9 : a * 0.45));
        const hs = p.size * 7;
        GB.put(T.star, p.x, p.y, (hs * 2) / 64, (hs * 2) / 64, 0, packColor(col(p), a * (q.meteorGrad ? 0.9 : 0.45)));
        // 流れ星はちりを落とす（以前と同じく描画のついで）
        if (Math.random() < 0.25 * q.spawn && fx.parts.length < q.parts - 50) {
          const d = fx._part(K_DOT, p.x, p.y, p.vx * 0.05 + (Math.random() - 0.5) * 40, p.vy * 0.05 + (Math.random() - 0.5) * 40, 0.5, 2 + Math.random() * 2, p.color);
          if (d) d.real = true;
        }
      }
    }
    DB.end(); GB.end();

    // 浮き文字
    const TP = this.texts, SB = this.textStars;
    TP.begin(); SB.begin();
    for (const s of fx.texts) {
      if (!inView(s.x, s.y, 80)) continue;
      const lf = s.life / s.max;
      const pop = s.age < 0.12 ? 0.6 + (s.age / 0.12) * 0.6 : 1.2 - Math.min(0.2, (s.age - 0.12) * 1.2);
      const size = s.size * pop;
      const tx = TP.get(s.text);
      tx.x = s.x; tx.y = s.y; tx.rotation = s.rot;
      tx.scale.set(size / 36);
      tx.tint = s._c ?? (s._c = parseColor(s.color).c);
      tx.alpha = Math.min(1, lf * 3);
      if (s.big) {
        const w = (tx.width / 2) + size * 0.55;
        const ss = size * 0.9 * (0.85 + 0.15 * Math.sin(s.age * 18));
        const c = Math.cos(s.rot), sn = Math.sin(s.rot);
        const at = (lx, ly) => [s.x + lx * c - ly * sn, s.y + lx * sn + ly * c];
        const [ax, ay] = at(-w, -size * 0.35), [bx, by] = at(w, -size * 0.1);
        SB.put(T.star, ax, ay, ss / 64, ss / 64, s.rot, packColor(0xfff6d8, tx.alpha));
        SB.put(T.star, bx, by, (ss * 0.8) / 64, (ss * 0.8) / 64, s.rot, packColor(0xbfe3ff, tx.alpha));
      }
    }
    TP.end(); SB.end();
  }
}

// ---------------------------------------------------------------------------
/** 光と闇（画面座標）：半解像度の暗闇テクスチャを GPU で作り（塗り → 光で消す → 全画面の色かぶせ）、拡大して重ねる。
 *  その上に星明かりの色かぶせ・一時的な光・縁の粒・闇の中の悪夢の目（加算）。 */
export class LightingView {
  constructor(T, renderer, layer) {
    this.T = T;
    this.renderer = renderer;
    this.layer = layer;
    this.scene = new PIXI.Container({ label: 'darkScene' });
    this.fill = new PIXI.Sprite(T.white);
    this.fill.anchor.set(0, 0);
    this.fill.tint = 0x0b0a1f; this.fill.alpha = 0.8;
    this.scene.addChild(this.fill);
    this.cuts = new SpriteBatch(this.scene, 'erase', 'lightCuts');
    this.over = new PIXI.Container({ label: 'darkOverlays' });
    this.scene.addChild(this.over);
    this.vignette = new PIXI.Sprite(); this.haze = new PIXI.Sprite(T.white); this.hazeEdge = new PIXI.Sprite(); this.low = new PIXI.Sprite();
    this.haze.anchor.set(0, 0); this.haze.tint = 0x786ed2;
    this.over.addChild(this.vignette, this.haze, this.hazeEdge, this.low);
    this.flashes = [];
    this.rt = null;
    this.dark = new PIXI.Sprite();
    layer.addChild(this.dark);
    this.glow = new SpriteBatch(layer, 'add', 'lightGlow');
    this.bossEyes = new GfxCtx(new PIXI.Graphics({ label: 'bossEyes' }));
    layer.addChild(this.bossEyes.g);
    this.W = 0; this.H = 0;
  }

  _resize(W, H) {
    this.W = W; this.H = H;
    const ds = 0.5;
    const dw = Math.ceil(W * ds), dh = Math.ceil(H * ds);
    if (this.rt) this.rt.destroy(true);
    this.rt = PIXI.RenderTexture.create({ width: dw, height: dh, resolution: 1, scaleMode: 'linear' });
    this.dark.texture = this.rt;
    this.dark.scale.set(W / dw, H / dh);
    this.scene.scale.set(dw / W, dh / H); // 中は論理座標で描く
    this.fill.scale.set(W / 8, H / 8);
    this.haze.scale.set(W / 8, H / 8);
    // 全画面の色かぶせの形（画面の大きさで決まる）を作り直す。アルファは描くときに掛ける
    const cx = W / 2, cy = H / 2, r0 = Math.min(W, H), r1 = Math.hypot(W, H);
    const grad = (stops, a0, a1) => canvasTexture(dw, dh, (g) => {
      g.scale(dw / W, dh / H);
      const gr = g.createRadialGradient(cx, cy, r0 * a0, cx, cy, r1 * a1);
      for (const [o, c] of stops) gr.addColorStop(o, c);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    });
    for (const s of [this.vignette, this.hazeEdge, this.low]) if (s.texture && s.texture !== PIXI.Texture.EMPTY) s.texture.destroy(true);
    this.vignette.texture = grad([[0, 'rgba(11,10,31,0)'], [1, 'rgba(8,6,24,0.55)']], 0.35, 0.6);
    this.hazeEdge.texture = grad([[0, 'rgba(150,140,230,0)'], [0.7, 'rgba(140,130,220,0.12)'], [1, 'rgba(190,180,250,0.3)']], 0.3, 0.55);
    this.low.texture = grad([[0, 'rgba(255,107,138,0)'], [1, 'rgba(255,107,138,1)']], 0.3, 0.55);
    for (const s of [this.vignette, this.hazeEdge, this.low]) s.scale.set(W / dw, H / dh);
  }

  sync(game, fx) {
    const W = game.width, H = game.height;
    if (!W || !H) return;
    if (W !== this.W || H !== this.H) this._resize(W, H);
    const T = this.T, p = game.player, q = fx.q;
    const rt = game.realTime ?? fx.rt;
    const cam = game.camera, sh = fx.shakeOff;
    const toS = (x, y) => [x - cam.x + W / 2, y - cam.y + H / 2];

    // ---- 暗闇の層 ----
    const C = this.cuts;
    C.begin();
    let R = 250, ps = [W / 2, H / 2];
    if (p) {
      const lr = p.lightRadius;
      R = typeof lr === 'number' && isFinite(lr) && lr > 0 ? lr : 250;
      ps = toS(p.x, p.y);
      ps[0] += sh.x; ps[1] += sh.y;
    }
    const breath = 1 + 0.035 * Math.sin(rt * 1.4) + 0.012 * Math.sin(rt * 3.9 + 1.3);
    const Rb = R * breath;
    const cut = (x, y, r, a) => { if (r > 0 && a > 0) C.put(T.cut, x, y, (r * 2) / 128, (r * 2) / 128, 0, packColor(0xffffff, Math.min(1, a))); };
    cut(ps[0], ps[1], Rb, 1);
    const m = moonPos(game);
    cut(m.x, m.y, m.r * 3.2, 0.55);
    const nl = q.cutLights;
    const lights = fx.lights.length > nl ? fx.lights.slice(-nl) : fx.lights;
    for (const L of lights) {
      const [sx, sy] = toS(L.x, L.y);
      const lf = L.life / L.max;
      const rr = L.r * (0.7 + 0.3 * lf);
      if (sx + rr < 0 || sx - rr > W || sy + rr < 0 || sy - rr > H) continue;
      cut(sx, sy, rr, Math.min(1, lf * 1.3) * 0.9);
    }
    C.end();
    // 全画面の色かぶせ（ビネット・時間停止のもや・低い星明かりの脈動・フラッシュ）
    fx._updateStopK(game);
    const k = fx.stopK * fx.stopK * (3 - 2 * fx.stopK);
    this.haze.visible = this.hazeEdge.visible = k > 0.01;
    this.haze.alpha = 0.09 * k; this.hazeEdge.alpha = k;
    let lowA = 0;
    if (game.state === 'playing' && p && typeof p.light === 'number') {
      const ratio = p.light / (p.maxLight || 100);
      if (ratio < 0.35) {
        const w = (0.35 - ratio) / 0.35;
        lowA = 0.35 * w * (0.55 + 0.45 * Math.sin(rt * (4 + w * 3)));
      }
    }
    this.low.visible = lowA > 0.003; this.low.alpha = lowA;
    let fi = 0;
    for (const f of fx.flashes) {
      let s = this.flashes[fi];
      if (!s) { s = new PIXI.Sprite(T.white); s.anchor.set(0, 0); this.over.addChild(s); this.flashes[fi] = s; }
      s.visible = true;
      s.scale.set(W / 8, H / 8);
      s.tint = f._c ?? (f._c = parseColor(f.color).c);
      s.alpha = Math.max(0, Math.min(1, f.a));
      fi++;
    }
    for (; fi < this.flashes.length; fi++) this.flashes[fi].visible = false;
    this.renderer.render({ container: this.scene, target: this.rt, clear: true, clearColor: [0, 0, 0, 0] });

    // ---- 星明かりの色かぶせ・一時的な光・縁の粒・闇の中の目（加算） ----
    const G = this.glow;
    G.begin();
    if (q.tint) G.put(T.tint, ps[0], ps[1], (Rb * 2) / 128, (Rb * 2) / 128);
    for (let li = Math.max(0, lights.length - q.glowLights); li < lights.length; li++) {
      const L = lights[li];
      const [sx, sy] = toS(L.x, L.y);
      const lf = L.life / L.max, rr = L.r * 0.6;
      G.put(T.glow, sx, sy, (rr * 2) / 64, (rr * 2) / 64, 0, packColor(L._c ?? (L._c = parseColor(L.color || '#fff6d8').c), lf * 0.22));
    }
    const n = q.motes;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rt * (0.05 + (i % 3) * 0.02) * (i % 2 ? 1 : -1);
      const rr = Rb * (0.9 + 0.07 * Math.sin(rt * 0.7 + i * 2.1));
      const tw = 0.5 + 0.5 * Math.sin(rt * 2 + i * 1.3);
      const s = 3 + tw * 4;
      G.put(T.glow, ps[0] + Math.cos(a) * rr, ps[1] + Math.sin(a) * rr, (s * 2) / 64, (s * 2) / 64, 0, packColor(STAR_C[i % 5], 0.18 + tw * 0.3));
    }
    const BE = this.bossEyes;
    BE.reset();
    const enemies = game.enemies;
    if (enemies && enemies.length && p) {
      let eyeBudget = q.eyes;
      for (const e of enemies) {
        if (!e || e.dead) continue;
        if (!e.isBoss && --eyeBudget < 0) continue;
        const [sx, sy] = toS(e.x, e.y);
        const er = e.r || 12;
        if (sx < -er * 2 || sx > W + er * 2 || sy < -er * 2 || sy > H + er * 2) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        const vis = smooth(Rb * 0.62, Rb * 1.0, d);
        if (vis <= 0.01) continue;
        let seed = fx._eyeSeeds.get(e);
        if (seed === undefined) { seed = Math.random(); fx._eyeSeeds.set(e, seed); }
        const bt = (fx.wt * (0.25 + seed * 0.2) + seed * 7) % 1;
        const open = bt > 0.96 ? 0.15 : 1;
        if (e.isBoss) this._bossEyes(G, BE, fx, sx, sy, er, vis, open);
        else {
          const sz = Math.max(1.6, Math.min(5, er * 0.16));
          const gap = er * 0.36, ey = sy - er * 0.12;
          const pulse = 0.8 + 0.2 * Math.sin(fx.wt * 3 + seed * 20);
          const gs = sz * 5, gh = gs * open;
          const c = packColor(0xffffff, vis * pulse);
          G.put(T.eye, sx - gap, ey, (gs * 2) / 24, (gh * 2) / 24, 0, c);
          G.put(T.eye, sx + gap, ey, (gs * 2) / 24, (gh * 2) / 24, 0, c);
        }
      }
    }
    G.end();
  }

  _bossEyes(G, ctx, fx, x, y, r, vis, open) {
    const T = this.T;
    const gap = r * 0.34, ey = y - r * 0.12;
    const ew = r * 0.17, eh = r * 0.11 * open;
    const gs = ew * 3.2;
    const c = packColor(0xff6b8a, vis * 0.6);
    G.put(T.glow, x - gap, ey, (gs * 2) / 64, (gs * 2) / 64, 0, c);
    G.put(T.glow, x + gap, ey, (gs * 2) / 64, (gs * 2) / 64, 0, c);
    ctx.globalAlpha = vis;
    for (const sgn of [-1, 1]) {
      const cx = x + gap * sgn;
      ctx.fillStyle = '#ff8aa3';
      ctx.beginPath(); ctx.ellipse(cx, ey, ew, Math.max(1, eh), sgn * -0.25, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffe3ea';
      ctx.beginPath(); ctx.arc(cx - ew * 0.3, ey - eh * 0.3, ew * 0.22, 0, TAU); ctx.fill();
      for (let k = 0; k < 2; k++) {
        const ph = ((fx.wt * 0.5 + k * 0.5 + (sgn > 0 ? 0.25 : 0)) % 1);
        const ty = ey + eh + ph * r * 0.8;
        ctx.globalAlpha = vis * (1 - ph) * 0.9;
        ctx.fillStyle = '#bfe3ff';
        ctx.beginPath(); ctx.ellipse(cx + sgn * ew * 0.4, ty, r * 0.03, r * 0.05, 0, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = vis;
    }
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------
/** 画面座標：時間停止中の「z」と光の粒 */
export class ScreenFxView {
  constructor(T, layer) {
    this.T = T;
    this.motes = new SpriteBatch(layer, 'add', 'screenMotes');
    this.zLayer = new PIXI.Container({ label: 'zzz' });
    layer.addChild(this.zLayer);
    this.z = new TextPool(this.zLayer, 'nemuZ');
  }
  sync(game, fx) {
    const T = this.T, rt = game.realTime ?? fx.rt;
    const k = fx.stopK * fx.stopK * (3 - 2 * fx.stopK);
    const M = this.motes;
    M.begin(); this.z.begin();
    for (const s of fx.screenParts) {
      const lf = s.life / s.max;
      const fade = Math.min(1, (1 - lf) * 4) * Math.min(1, lf * 2.5) * Math.max(k, 0);
      if (fade <= 0.01) continue;
      if (s.z) {
        const t = this.z.get('z');
        t.x = s.x; t.y = s.y; t.rotation = 0;
        t.scale.set((s.size * (0.7 + (1 - lf) * 0.5)) / 36);
        t.tint = 0xe6dcff;
        t.alpha = fade * (s.faint ? 0.25 : 0.75);
      } else {
        const sz = s.size * 3;
        M.put(T.glow, s.x, s.y, (sz * 2) / 64, (sz * 2) / 64, 0, packColor(STAR_C[(s.ph * 10 | 0) % 5], fade * (0.5 + 0.5 * Math.sin(rt * 2 + s.ph))));
      }
    }
    M.end(); this.z.end();
  }
}
