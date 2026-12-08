// プレイ中の HUD（PixiJS）。ui.js の状態（吹き出し・カットイン・コンボの弾み・星明かりの表示値など）とゲームの値を毎フレーム読み、
// 画面座標（論理 px）で描く。renderer.js が「画面」層のいちばん上に置く。
//
// 速さと見た目のための方針：
//  - 絵の固定部分（パネル・ラベル・星・まくら・強化アイコン・顔アイコン・帯）は uiart.js の Canvas 2D の絵を
//    実画素の解像度で一度だけテクスチャに焼き、スプライトで使い回す（shadowBlur は焼くときだけ）。
//  - よく変わる数字（撃破数・コンボ・星明かり・時計・レベル）は BitmapText。文字が変わったときだけ .text を入れる。
//  - 日本語の文（吹き出し・カットインの文字）は焼いたテクスチャ / PIXI.Text。中身が変わったときだけ作り直す。
//  - バーは Graphics。表示上の幅（実画素）が変わったときだけ作り直す。
//  - 画面の大きさ・解像度・タッチ／マウスが変わったら全部作り直す（めったに起きない）。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { input } from '../input.js';
import { hudLayout } from '../view.js';
import { GAUGE_MAX, ringState, BELL_GAP, RING_T, FALL_T, GRADES } from '../special.js';
import { stackState, stackCap } from '../weapons.js';
import { getUpgrade } from '../upgrades.js';
import { portraitArt, drawNemuFramed, nemuFraming } from '../characters.js';
import {
  C, FONT, TAU, BOSS_TIME, font, clamp, easeOutCubic, easeOutBack, fmt, rr, starPath, softStar, sparkle, outlined, wrapText,
  drawUpgradeIcon, drawPillow, drawFaceIcon,
} from './uiart.js';

const PILLOW_STEPS = 16;
const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;

/** 文字の Canvas 2D の描き方（outlined 等）をそのまま焼くための補助 */
function textBox(str, fnt, lw = 0) {
  measureCtx.font = fnt;
  const m = measureCtx.measureText(str);
  const asc = Math.ceil(m.actualBoundingBoxAscent ?? 16), desc = Math.ceil(m.actualBoundingBoxDescent ?? 4);
  return { w: m.width, asc, desc, pad: Math.ceil(lw / 2) + 3 };
}

// ---------------------------------------------------------------------------
export class HudView {
  /** @param {import('./renderer.js').Renderer} R */
  constructor(R, layer) {
    this.R = R;
    this.layer = layer;
    this.root = null;
    this.key = '';
    this.tex = new Map();   // 焼いたテクスチャ（作り直しで全部捨てる）
    this.fontPx = 0;
  }

  // ---- 焼き込み -------------------------------------------------------------
  /** w×h（論理 px）のテクスチャを一度だけ焼く。draw(ctx) は論理 px で描く */
  bake(key, w, h, draw) {
    let t = this.tex.get(key);
    if (t) return t;
    const px = this.px;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * px)); c.height = Math.max(1, Math.ceil(h * px));
    // 先にソースを作る：CanvasSource は解像度の丸めでキャンバスを作り直す（＝中身が消える）ことがあるので、描くのはその後
    const src = new PIXI.CanvasSource({ resource: c, resolution: px, scaleMode: 'linear' });
    const g = c.getContext('2d');
    g.setTransform(c.width / (w || 1), 0, 0, c.height / (h || 1), 0, 0);
    draw(g);
    src.update();
    t = new PIXI.Texture({ source: src });
    this.tex.set(key, t);
    return t;
  }
  /** 入れ替わる焼き込み（吹き出し・カットインの文字）を捨てる */
  dropTex(...prefixes) {
    for (const [k, t] of this.tex) if (prefixes.some((p) => k.startsWith(p))) { t.destroy(true); this.tex.delete(k); }
  }
  /** Canvas 2D の shadowBlur は変換の影響を受けないので、論理 px の値を実画素に直す */
  blur(v) { return v * this.px; }

  /** 文字を焼いたスプライト。align: 'left'|'center'|'right'、(x,y) は文字の基準線（alphabetic）上の点 */
  textSprite(key, str, fnt, fill, o = {}) {
    const lw = o.stroke ? o.lw || 4 : 0, glow = o.glow ? o.glowBlur || 10 : 0;
    const b = textBox(str, fnt, lw + glow * 2);
    const w = b.w + b.pad * 2, h = b.asc + b.desc + b.pad * 2;
    const tex = this.bake(`txt|${key}|${str}`, w, h, (g) => {
      g.font = fnt; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      if (glow) { g.shadowColor = o.glow; g.shadowBlur = this.blur(glow); }
      if (o.stroke) {
        g.lineJoin = 'round'; g.miterLimit = 2; g.strokeStyle = o.stroke; g.lineWidth = lw;
        g.strokeText(str, b.pad, b.pad + b.asc);
        g.shadowBlur = 0;
      }
      g.fillStyle = fill; g.fillText(str, b.pad, b.pad + b.asc);
    });
    const s = new PIXI.Sprite(tex);
    const ax = o.align === 'right' ? b.pad + b.w : o.align === 'center' ? b.pad + b.w / 2 : b.pad;
    s.anchor.set(ax / w, (b.pad + b.asc) / h);
    return s;
  }

  installFonts() {
    const px = this.px;
    if (this.fontPx === px) return;
    this.fontPx = px;
    const tag = px.toFixed(3);
    this.fNum = `nemuHudNum@${tag}`;
    this.fBig = `nemuHudBig@${tag}`;
    const chars = [['0', '9'], ' /:.×xLvMAX+-!'];
    PIXI.BitmapFont.install({ name: this.fNum, chars, resolution: px, padding: 4,
      style: { fontFamily: FONT, fontSize: 24, fontWeight: '800', fill: '#ffffff' } });
    PIXI.BitmapFont.install({ name: this.fBig, chars: [['0', '9']], resolution: px, padding: 14,
      style: { fontFamily: FONT, fontSize: 56, fontWeight: '900', fill: '#ffffff',
        stroke: { color: 'rgba(110,84,190,0.85)', width: 9, join: 'round' },
        dropShadow: { color: '#cbb8f0', blur: 12, distance: 0, alpha: 0.9, angle: 0 } } });
  }
  /** BitmapText（数字用）。(x,y) は基準線上 */
  num(font, size, align = 'left') {
    const t = new PIXI.BitmapText({ text: '0', style: { fontFamily: font, fontSize: size } });
    // BitmapText の y は行の上端。数字の基準線 ≈ 行の上端 + 0.95em（フォントの行送り込み）
    t.anchor.set(align === 'right' ? 1 : align === 'center' ? 0.5 : 0, 0);
    t._base = size * (font === this.fBig ? 1.0 : 0.98);
    t._last = null;
    return t;
  }
  setNum(t, str, x, y) {
    if (t._last !== str) { t.text = str; t._last = str; }
    t.position.set(x, y - t._base);
  }

  // ---- 作り直し ---------------------------------------------------------------
  rebuild(game) {
    if (this.root) { this.layer.removeChild(this.root); this.root.destroy({ children: true }); }
    for (const t of this.tex.values()) t.destroy(true);
    this.tex.clear();
    this.installFonts();
    const ui = game.ui;
    this.W = ui.W; this.H = ui.H; this.port = ui.portrait;
    const LY = (this.LY = hudLayout(game));
    // 上の帯：縦長ではセーフエリア（ノッチ）の下から
    this.T0 = this.port ? Math.max(0, LY.top - 12 * LY.k) : 0;
    const root = (this.root = new PIXI.Container({ label: 'hud' }));
    this.layer.addChild(root);
    const add = (o, parent = root) => { parent.addChild(o); return o; };
    this.add = add;
    this.buildXp(add);
    this.buildLight(add, game);
    this.buildTopRight(add, ui);
    this.buildClock(add);
    this.boss = null; this.bossC = add(new PIXI.Container({ label: 'bossBar' }));
    this.buildCombo(add);
    this.iconsC = add(new PIXI.Container({ label: 'buildIcons' })); this.iconsKey = '';
    this.buildTimeStop(add);
    this.buildBossBanner(add);
    this.buildPauseButton(add, ui);
    this.buildSpecial(add);
    this.buildMarkers(add);
    this.bubbleC = add(new PIXI.Container({ label: 'bubble' })); this.bubbleFor = null;
    this.cutC = add(new PIXI.Container({ label: 'cutIn' })); this.cutFor = null;
    this.buildStick(add);
  }

  // ---- XP バー -------------------------------------------------------------------
  buildXp(add) {
    const W = this.W, xx = 14, xy = 8 + this.T0, xw = W - 28, xh = 9;
    this.xpL = { xx, xy, xw, xh };
    add(new PIXI.Graphics()).roundRect(xx, xy, xw, xh, xh / 2).fill({ color: 'rgb(30,24,64)', alpha: 0.55 });
    this.xpFill = add(new PIXI.Graphics()); this.xpQ = -1;
    this.xpGrad = new PIXI.FillGradient({ type: 'linear', start: { x: xx, y: 0 }, end: { x: xx + xw, y: 0 }, textureSpace: 'global',
      colorStops: [{ offset: 0, color: '#bfe3ff' }, { offset: 0.5, color: '#cbb8f0' }, { offset: 1, color: '#ffe9a8' }] });
    add(new PIXI.Graphics()).roundRect(xx, xy, xw, xh, xh / 2).stroke({ width: 1, color: 'rgb(220,210,255)', alpha: 0.4 });
    this.xpSpark = add(new PIXI.Sprite(this.sparkTex('#fffaf0')));
    this.xpSpark.anchor.set(0.5);
  }
  sparkTex(color) {
    return this.bake(`spark|${color}`, 24, 24, (g) => sparkle(g, 12, 12, 10, color));
  }
  syncXp(game) {
    const L = this.xpL;
    const r = clamp((game.stats.xp ?? 0) / (game.stats.xpNext || 1), 0, 1);
    const q = r > 0 ? Math.round(Math.max(L.xh, L.xw * r) * this.px) : 0;
    if (q !== this.xpQ) {
      this.xpQ = q;
      this.xpFill.clear();
      if (q) this.xpFill.roundRect(L.xx, L.xy, q / this.px, L.xh, L.xh / 2).fill(this.xpGrad);
    }
    this.xpSpark.visible = r > 0;
    if (r > 0) {
      this.xpSpark.position.set(L.xx + L.xw * r, L.xy + L.xh / 2);
      this.xpSpark.scale.set((7 + Math.sin(this.t * 5) * 1.5) / 10);
    }
  }

  // ---- 星明かり（HP）とまくら（突進チャージ） ----------------------------------------
  buildLight(add) {
    const port = this.port;
    const x = port ? 10 : 14, y = (port ? 22 : 24) + this.T0, w = port ? Math.min(250, this.W * 0.47) : 268, h = 76;
    const bx = x + 76, bw = w - 92, gy = y + 29, gh = 11;
    const sx = x + 38, sy = y + 38, R = 25;
    this.lightL = { x, y, w, h, bx, bw, gy, gh, sx, sy, R };
    const m = 2;
    const panel = add(new PIXI.Sprite(this.bake(`lightPanel|${w}`, w + m * 2, h + m * 2, (g) => {
      g.translate(m - x, m - y);
      g.fillStyle = C.panel; rr(g, x, y, w, h, 22); g.fill();
      g.strokeStyle = C.panelLine; g.lineWidth = 1.5; g.stroke();
      g.font = font(12.5, 800); g.fillStyle = '#efe6ff'; g.textAlign = 'left';
      g.fillText('星明かり', bx, y + 22);
      g.fillStyle = 'rgba(20,16,48,0.7)'; rr(g, bx, gy, bw, gh, gh / 2); g.fill();
    })));
    panel.position.set(x - m, y - m);
    // 星：光（色と強さだけ毎フレーム）→ 暗い星 → 満ちる中身（マスク）→ ふち
    const S = R + 26;
    const star = (key, draw) => { const s = add(new PIXI.Sprite(this.bake(key, S * 2, S * 2, (g) => { g.translate(S, S); draw(g); }))); s.anchor.set(0.5); s.position.set(sx, sy); return s; };
    this.starGlow = star('starGlow', (g) => {
      g.shadowColor = '#ffffff'; g.shadowBlur = this.blur(22);
      g.shadowOffsetX = 1000 * this.px; g.translate(-1000, 0);   // 本体は外に出して光だけ残す
      softStar(g, 0, 0, R, '#ffffff');
    });
    star('starBase', (g) => softStar(g, 0, 0, R, 'rgba(60,50,110,0.9)'));
    const fill = (low) => star(`starFill|${low}`, (g) => {
      g.lineJoin = 'round'; starPath(g, 0, 0, R, R * 0.5);
      const fg = g.createLinearGradient(0, -R, 0, R);
      fg.addColorStop(0, '#fffaf0'); fg.addColorStop(1, low ? '#ffb3c8' : '#ffe39a');
      g.fillStyle = fg; g.fill();
    });
    this.starFill = [fill(false), fill(true)];
    this.starMask = add(new PIXI.Graphics());
    for (const f of this.starFill) f.mask = this.starMask;
    star('starRim', (g) => softStar(g, 0, 0, R, null, '#fffaf0', 2));
    this.lightGauge = add(new PIXI.Graphics()); this.lightQ = '';
    this.gradNorm = new PIXI.FillGradient({ type: 'linear', start: { x: bx, y: 0 }, end: { x: bx + bw, y: 0 }, textureSpace: 'global',
      colorStops: [{ offset: 0, color: '#cbb8f0' }, { offset: 1, color: '#fff1b8' }] });
    this.gradLow = new PIXI.FillGradient({ type: 'linear', start: { x: bx, y: 0 }, end: { x: bx + bw, y: 0 }, textureSpace: 'global',
      colorStops: [{ offset: 0, color: '#ff9cbc' }, { offset: 1, color: '#ffd0dc' }] });
    this.lightTxt = add(this.num(this.fNum, 12.5, 'right'));
    // まくら
    this.pillowC = add(new PIXI.Container({ label: 'pillows' }));
    this.pillows = [];
  }
  pillowTex(k) {
    return this.bake(`pillow|${k}`, 40, 30, (g) => drawPillow(g, 20, 15, 12, k >= PILLOW_STEPS ? 1 : k / PILLOW_STEPS));
  }
  syncLight(game, p) {
    const L = this.lightL, ui = game.ui;
    const max = p.maxLight || 100;
    const ratio = clamp((ui.lightShown ?? p.light ?? 0) / max, 0, 1);
    const low = ratio < 0.3;
    const pulse = low ? 0.5 + 0.5 * Math.sin(this.t * 7) : 0;
    this.starGlow.tint = low ? 0xff9cbc : 0xfff1b8;
    this.starGlow.alpha = clamp((10 + ratio * 14 + pulse * 10) / 26, 0, 1);
    this.starFill[0].visible = !low; this.starFill[1].visible = low;
    // 中身の水面（ゆらゆら）
    const { sx, sy, R } = L;
    const fy = sy + R * 0.81 - ratio * R * 1.81;
    const M = this.starMask;
    M.clear();
    const pts = [sx - R - 2, sy + R + 2];
    for (let i = 0; i <= 10; i++) pts.push(sx - R + (i / 10) * R * 2, fy + Math.sin(this.t * 3 + i * 0.9) * 1.6);
    pts.push(sx + R + 2, sy + R + 2);
    M.poly(pts).fill(0xffffff);
    // ゲージ
    const q = ratio > 0 ? Math.round(Math.max(L.gh, L.bw * ratio) * this.px) : 0;
    const key = `${q}|${low}`;
    if (key !== this.lightQ) {
      this.lightQ = key;
      const G = this.lightGauge;
      G.clear();
      if (q) {
        G.roundRect(L.bx, L.gy, q / this.px, L.gh, L.gh / 2).fill(low ? this.gradLow : this.gradNorm);
        const hw = Math.max(0, L.bw * ratio - 6);
        if (hw > 0) G.roundRect(L.bx + 3, L.gy + 2, hw, 3, 1.5).fill({ color: 0xffffff, alpha: 0.35 });
      }
    }
    this.setNum(this.lightTxt, `${Math.ceil(p.light ?? 0)} / ${Math.round(max)}`, L.bx + L.bw, L.y + 22);
    this.lightTxt.tint = low ? 0xffc4d6 : 0xfff6d8;
    // まくら
    const maxC = Math.max(1, Math.round(p.maxDashCharges ?? p.stats?.maxDashCharges ?? 3));
    const cur = clamp(p.dashCharges ?? maxC, 0, maxC);
    const fail = (p.dashFail ?? 0) > 0 ? clamp(p.dashFail / 0.45, 0, 1) : 0;
    const shx = fail ? Math.sin(this.t * 70) * 2.5 * fail : 0;
    while (this.pillows.length < maxC) {
      const s = new PIXI.Sprite(this.pillowTex(0)); s.anchor.set(0.5);
      const ring = new PIXI.Sprite(this.bake('pillowFail', 36, 26, (g) => {
        g.strokeStyle = 'rgb(255,143,174)'; g.lineWidth = 2; g.beginPath(); g.ellipse(18, 13, 15, 10.5, 0, 0, TAU); g.stroke();
      }));
      ring.anchor.set(0.5);
      this.pillowC.addChild(s, ring);
      this.pillows.push({ s, ring, k: -1 });
    }
    const py = L.y + 58;
    for (let i = 0; i < this.pillows.length; i++) {
      const P = this.pillows[i];
      const on = i < maxC;
      P.s.visible = on;
      if (!on) { P.ring.visible = false; continue; }
      const f = i < Math.floor(cur) ? 1 : i === Math.floor(cur) ? clamp((cur % 1) || (p.chargeProgress ?? 0), 0, 0.999) : 0;
      const k = f >= 1 ? PILLOW_STEPS : Math.min(PILLOW_STEPS - 1, Math.round(f * PILLOW_STEPS));
      if (k !== P.k) { P.k = k; P.s.texture = this.pillowTex(k); }
      const cx = L.bx + 13 + i * 30 + shx;
      P.s.position.set(cx, py);
      P.ring.visible = fail > 0 && f < 1;
      if (P.ring.visible) { P.ring.position.set(cx, py); P.ring.alpha = 0.5 + 0.5 * fail; }
    }
  }

  // ---- 右上：レベルと撃破数 ---------------------------------------------------------
  buildTopRight(add, ui) {
    void ui;
    const w = this.port ? 150 : 168, h = 62, x = this.W - 14 - w, y = (this.port ? 22 : 24) + this.T0;
    const m = 2;
    const panel = add(new PIXI.Sprite(this.bake(`trPanel|${w}`, w + m * 2, h + m * 2, (g) => {
      g.translate(m - x, m - y);
      g.fillStyle = C.panel; rr(g, x, y, w, h, 22); g.fill();
      g.strokeStyle = C.panelLine; g.lineWidth = 1.5; g.stroke();
      g.textAlign = 'left'; g.font = font(11.5, 700); g.fillStyle = '#d9ccff';
      g.fillText('はらった悪夢', x + 64, y + 24);
    })));
    panel.position.set(x - m, y - m);
    const cx = x + 32, cy = y + h / 2, S = 44;
    this.lvGlow = add(new PIXI.Sprite(this.bake('lvGlow', S * 2, S * 2, (g) => {
      g.shadowColor = '#fff1b8'; g.shadowBlur = this.blur(18); g.shadowOffsetX = 1000 * this.px; g.translate(S - 1000, S);
      softStar(g, 0, 0, 26, '#ffffff');
    })));
    this.lvGlow.anchor.set(0.5); this.lvGlow.position.set(cx, cy);
    this.lvBadge = add(new PIXI.Sprite(this.bake('lvBadge', S * 2, S * 2, (g) => {
      g.translate(S, S);
      g.save(); g.shadowColor = '#fff1b8'; g.shadowBlur = this.blur(8); softStar(g, 0, 0, 24, '#e8dcff', '#ffffff', 2); g.restore();
      g.fillStyle = C.ink; g.textAlign = 'center'; g.font = font(9, 800); g.fillText('Lv', 0, -3);
    })));
    this.lvBadge.anchor.set(0.5); this.lvBadge.position.set(cx, cy);
    this.lvTxt = add(this.num(this.fNum, 14, 'center')); this.lvTxt.tint = C.ink;
    this.killTxt = add(this.num(this.fNum, 22, 'left'));
    this.trL = { x, y, cx, cy };
  }
  syncTopRight(game, ui) {
    const L = this.trL;
    const fresh = ui.newUp ? 1 - ui.newUp.t / 2 : 0;
    this.lvBadge.scale.set((24 + fresh * 4) / 24);
    this.lvGlow.alpha = fresh;
    this.lvGlow.visible = fresh > 0;
    this.setNum(this.lvTxt, String(game.stats.level), L.cx, L.cy + 12);
    this.setNum(this.killTxt, String(game.stats.kills), L.x + 64, L.y + 49);
  }

  // ---- 夜明けまでの時計 -----------------------------------------------------------
  buildClock(add) {
    const label = this.clockLabel || '夜明けまで';
    const W = this.W, w = 200, x = W / 2 - w / 2, y = this.port ? 106 + this.T0 : 22, h = 50;
    const tx0 = x + 22, tx1 = x + w - 22, ty = y + h + 7;
    this.clockL = { x, y, w, h, tx0, tx1, ty };
    const C2 = (this.clockC = add(new PIXI.Container({ label: 'clock' })));
    const m = 4;
    const panel = add(new PIXI.Sprite(this.bake(`clockPanel|${label}`, w + m * 2 + 14, h + 18 + m * 2, (g) => {
      g.translate(m - x, m - y);
      g.fillStyle = C.panel; rr(g, x, y, w, h, 22); g.fill();
      g.strokeStyle = C.panelLine; g.lineWidth = 1.5; g.stroke();
      g.textAlign = 'center'; g.font = font(11, 700); g.fillStyle = '#d9ccff';
      g.fillText(label, W / 2, y + 17);
      g.strokeStyle = 'rgba(214,200,255,0.35)'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(tx0, ty); g.lineTo(tx1, ty); g.stroke();
      g.fillStyle = '#ffd9a0'; g.beginPath(); g.arc(tx1 + 9, ty, 3.5, 0, TAU); g.fill();
    })), C2);
    panel.position.set(x - m, y - m);
    this.clockLine = add(new PIXI.Graphics(), C2); this.clockQ = -1;
    this.clockMoon = add(new PIXI.Sprite(this.bake('clockMoon', 16, 16, (g) => {
      g.fillStyle = '#fff3c8'; g.beginPath(); g.arc(8, 8, 5, 0, TAU); g.fill();
      g.fillStyle = 'rgba(40,32,80,1)'; g.beginPath(); g.arc(10.5, 6.5, 4.2, 0, TAU); g.fill();
    })), C2);
    this.clockMoon.anchor.set(0.5);
    this.clockTxt = add(this.num(this.fNum, 20, 'center'), C2);
    this.clockSoon = add(this.textSprite('soon', 'もうすぐ…', font(20, 800), '#fbf7ff', { align: 'center' }), C2);
    this.clockSoon.position.set(W / 2, y + 39);
  }
  syncClock(game) {
    const L = this.clockL;
    const total = game.battle?.duration || BOSS_TIME;
    const remain = total - (game.time ?? 0);
    const soon = remain <= 0;
    this.clockTxt.visible = !soon; this.clockSoon.visible = soon;
    if (!soon) this.setNum(this.clockTxt, fmt(Math.ceil(remain - 1e-6)), this.W / 2, L.y + 39);
    const pr = clamp((game.time ?? 0) / total, 0, 1);
    const mx = L.tx0 + (L.tx1 - L.tx0) * pr;
    const q = Math.round(mx * this.px);
    if (q !== this.clockQ) {
      this.clockQ = q;
      this.clockLine.clear().moveTo(L.tx0, L.ty).lineTo(Math.max(L.tx0 + 0.01, mx), L.ty).stroke({ width: 3, color: 'rgb(255,233,168)', alpha: 0.8, cap: 'round' });
    }
    this.clockMoon.position.set(mx, L.ty);
  }

  // ---- ボスの HP ---------------------------------------------------------------------
  buildBoss(foe) {
    const C2 = this.bossC, W = this.W, port = this.port;
    for (const ch of C2.removeChildren()) ch.destroy();
    const name = foe.name || '夜喰い月', sub = foe.isBoss ? '夜明けはもうすぐ…' : 'ぬし：たおせば この夜をすすめる';
    this.bossName = name;
    const bw = port ? W * 0.72 : Math.min(560, W * 0.46), bx = W / 2 - bw / 2 + (port ? 12 : 0), by = port ? 128 + this.T0 : 46, bh = 16;
    this.bossL = { bw, bx, by, bh };
    const top = by - 34, left = bx - 44, ww = bw + 60, hh = bh + 70;
    const frame = new PIXI.Sprite(this.bake(`bossFrame|${name}`, ww, hh, (g) => {
      g.translate(-left, -top);
      g.textAlign = 'center';
      g.font = font(15, 800);
      outlined(g, name, W / 2, by - 8, '#ffe0ea', 'rgba(40,20,60,0.9)', 5);
      g.fillStyle = 'rgba(30,18,50,0.8)'; rr(g, bx - 3, by - 3, bw + 6, bh + 6, (bh + 6) / 2); g.fill();
      const mx = bx - 22, my = by + bh / 2;
      g.fillStyle = '#2a1f3d'; g.beginPath(); g.arc(mx, my, 14, 0, TAU); g.fill();
      g.strokeStyle = '#ff6b8a'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#ff6b8a'; g.beginPath(); g.arc(mx - 5, my - 2, 2, 0, TAU); g.arc(mx + 5, my - 2, 2, 0, TAU); g.fill();
      g.fillStyle = '#9fd4ff'; g.beginPath(); g.ellipse(mx - 5, my + 5, 1.4, 3, 0, 0, TAU); g.fill();
      g.font = font(12, 700); g.fillStyle = '#ffe9f0';
      g.fillText(sub, W / 2, by + bh + 22);
    }));
    frame.position.set(left, top);
    C2.addChild(frame);
    this.bossFill = C2.addChild(new PIXI.Graphics()); this.bossQ = -1;
    this.bossGrad = new PIXI.FillGradient({ type: 'linear', start: { x: bx, y: 0 }, end: { x: bx + bw, y: 0 }, textureSpace: 'global',
      colorStops: [{ offset: 0, color: '#6b4a9c' }, { offset: 1, color: '#ff8fb0' }] });
    C2.addChild(new PIXI.Graphics()).roundRect(bx - 3, by - 3, bw + 6, bh + 6, (bh + 6) / 2).stroke({ width: 1.5, color: 'rgb(255,200,220)', alpha: 0.6 });
    this.boss = true;
  }
  syncBoss(boss) {
    if (!this.boss || this.bossName !== (boss.name || '夜喰い月')) { this.buildBoss(boss); this.bossQ = -1; }
    const L = this.bossL;
    const r = clamp(boss.hp / (boss.maxHp || 1), 0, 1);
    const q = r > 0 ? Math.round(Math.max(L.bh, L.bw * r) * this.px) : 0;
    if (q !== this.bossQ) {
      this.bossQ = q;
      this.bossFill.clear();
      if (q) this.bossFill.roundRect(L.bx, L.by, q / this.px, L.bh, L.bh / 2).fill(this.bossGrad);
    }
  }

  // ---- コンボ ------------------------------------------------------------------------
  buildCombo(add) {
    const C2 = (this.comboC = add(new PIXI.Container({ label: 'combo' })));
    this.comboPop = C2.addChild(new PIXI.Container());
    this.comboTxt = this.comboPop.addChild(this.num(this.fBig, 52, 'right'));
    this.comboLbl = C2.addChild(this.textSprite('comboLbl', 'COMBO', font(15, 800), '#e8dcff', { align: 'right', stroke: 'rgba(60,40,120,0.8)', lw: 4 }));
    this.comboLbl.position.set(0, 22);
    this.comboMult = null; this.comboMultStr = '';
    this.comboBar = C2.addChild(new PIXI.Graphics());
  }
  syncCombo(game, ui) {
    const c = game.combo, C2 = this.comboC;
    C2.visible = !!c && c.count >= 2;
    if (!C2.visible) return;
    const W = this.W, H = this.H;
    C2.alpha = clamp(c.timer / 0.6, 0.25, 1);
    C2.position.set(W - (this.port ? 22 : 34), H * (this.port ? 0.3 : 0.34));
    const pop = (this.port ? 0.85 : 1) * (1 + ui.comboPop * 0.3);
    this.comboPop.scale.set(pop);
    const heat = clamp(c.count / 100, 0, 1);
    this.setNum(this.comboTxt, String(c.count), 0, 0);
    this.comboTxt.tint = heat > 0.5 ? 0xffe9a8 : heat > 0.2 ? 0xffe0f0 : 0xfbf7ff;
    const ms = (c.mult ?? 1) > 1 ? `×${c.mult.toFixed(1)}` : '';
    if (ms !== this.comboMultStr) {
      this.comboMultStr = ms;
      if (this.comboMult) { C2.removeChild(this.comboMult); this.comboMult.destroy(); this.comboMult = null; }
      if (ms) {
        this.comboMult = C2.addChild(this.textSprite('mult', ms, font(18, 900), '#fff1b8', { align: 'right', stroke: 'rgba(110,84,190,0.85)', lw: 5 }));
        this.comboMult.position.set(0, 46);
      }
    }
    const tw = 90, tr = clamp(c.timer / 2, 0, 1);
    const B = this.comboBar;
    B.clear().roundRect(-tw, 56, tw, 5, 2.5).fill({ color: 'rgb(30,24,64)', alpha: 0.6 });
    if (tr > 0.01) B.roundRect(-tw * tr, 56, tw * tr, 5, 2.5).fill(0xcbb8f0);
  }

  // ---- 取った強化のアイコン ------------------------------------------------------------
  iconTex(u, lv, R, glow) {
    const lvTxt = u.rarity !== 'evolution' && u.maxLevel > 1 ? (lv >= u.maxLevel ? 'MAX' : String(lv)) : '';
    const S = R * 2 + 20;
    return this.bake(`icon|${u.id}|${lvTxt}|${R}|${glow ? 1 : 0}`, S, S, (g) => {
      const x = S / 2, y = S / 2 - 3;
      drawUpgradeIcon(g, u, x, y, R, Math.PI / 8, { glow });
      if (lvTxt) {
        const max = lv >= u.maxLevel;
        rr(g, x - 11, y + R - 3, 22, 11, 5.5); g.fillStyle = max ? 'rgba(150,110,40,0.9)' : 'rgba(70,56,130,0.9)'; g.fill();
        g.font = font(9.5, 900); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = max ? '#ffe9a8' : '#fbf7ff';
        g.fillText(lvTxt, x, y + R + 2.5);
      }
    });
  }
  syncIcons(game, ui) {
    const key = `${ui.buildVersion}|${Object.keys(game.upgradeLevels || {}).length}`;
    const levelsObj = game.upgradeLevels;
    if (key !== this.iconsKey || levelsObj !== this.iconsLevels) {
      this.iconsKey = key; this.iconsLevels = levelsObj;
      const C2 = this.iconsC;
      for (const ch of C2.removeChildren()) ch.destroy();
      this.icons = [];
      const list = ui.buildList();
      const W = this.W, H = this.H, port = this.port;
      // 1 列だけ（最大 ICON_MAX こ、あふれたら「+n」）。縦長は上の帯の下、横長は右下
      const R = port ? 10 : 13, gap = port ? 5 : 6, ICON_MAX = 12;
      const n = Math.min(list.length, ICON_MAX), extra = list.length - n;
      const y = port ? 190 + this.T0 : H - 20 - R;
      list.slice(0, n).forEach(({ u, lv }, i) => {
        const x = port ? W / 2 - ((n - 1) * (R * 2 + gap)) / 2 + i * (R * 2 + gap) : W - 20 - R - (n - 1 - i) * (R * 2 + gap);
        const s = C2.addChild(new PIXI.Sprite(this.iconTex(u, lv, R, false)));
        const S = R * 2 + 20;
        s.anchor.set(0.5, (S / 2 - 3) / S); s.position.set(x, y);
        this.icons.push({ s, u, lv, R, glow: false });
      });
      if (extra > 0) {
        const t = C2.addChild(this.num(this.fNum, 13, 'left'));
        const lastX = port ? W / 2 + ((n - 1) * (R * 2 + gap)) / 2 : W - 20 - R;
        this.setNum(t, `+${extra}`, port ? lastX + R + 4 : W - 20 - R * 2 - (n - 1) * (R * 2 + gap) - 30, y + 4);
      }
    }
    // 取ったばかりの強化：少し大きく、光る
    for (const I of this.icons) {
      const fresh = ui.newUp && ui.newUp.id === I.u.id ? 1 - ui.newUp.t / 2 : 0;
      const glow = fresh > 0;
      if (glow !== I.glow) { I.glow = glow; I.s.texture = this.iconTex(I.u, I.lv, I.R, glow); }
      I.s.scale.set(1 + fresh * 0.35);
    }
  }

  // ---- 時間停止の札 ------------------------------------------------------------------
  buildTimeStop(add) {
    const W = this.W, H = this.H;
    const text = '時間がとまってる';
    measureCtx.font = font(15, 700);
    const tw = measureCtx.measureText(text).width + 70;
    const x = W / 2, y = this.port ? Math.max(H * 0.18 + this.T0 * 0.5, 234 + this.T0) : this.LY.special.y - this.LY.special.vr - 30;  // わざの列（190）の下
    const C2 = (this.stopC = add(new PIXI.Container({ label: 'timeStop' })));
    const pill = C2.addChild(new PIXI.Sprite(this.bake('stopPill', tw + 4, 36, (g) => {
      g.translate(2 + tw / 2 - x, 18 - y);
      g.fillStyle = 'rgba(28,22,64,0.5)'; rr(g, x - tw / 2, y - 16, tw, 32, 16); g.fill();
      g.strokeStyle = 'rgba(214,200,255,0.35)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = '#e8dcff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font(15, 700);
      g.fillText(text, x + 14, y + 1);
    })));
    pill.position.set(x - tw / 2 - 2, y - 18);
    const zt = this.bake('z', 26, 26, (g) => { g.font = font(20, 800); g.fillStyle = '#cbb8f0'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('z', 13, 19); });
    this.zs = [0, 1, 2].map(() => { const s = C2.addChild(new PIXI.Sprite(zt)); s.anchor.set(0.5, 19 / 26); return s; });
    this.stopL = { x, y, tw };
  }
  syncTimeStop(ui) {
    const a = ui.stopA, C2 = this.stopC;
    C2.visible = a >= 0.02;
    if (!C2.visible) return;
    C2.alpha = a * 0.9;
    const { x, y, tw } = this.stopL;
    this.zs.forEach((s, i) => {
      const k = (this.t * 0.6 + i / 3) % 1;
      s.alpha = Math.sin(k * Math.PI);
      s.scale.set((10 + i * 3 + k * 4) / 20);
      s.position.set(x - tw / 2 + 20 + i * 7 + Math.sin(k * 6) * 2, y + 6 - k * 22 - i * 3);
    });
  }

  // ---- 帯（ボス・強敵の出現、戦闘のはじめ・クリア）：ui.bannerInfo の文が変わったら焼き直す ----------------
  buildBossBanner(add) {
    this.bannerS = add(new PIXI.Sprite(PIXI.Texture.EMPTY));
    this.bannerFor = null;
  }
  bannerTex(info) {
    const W = this.W, y = this.H * 0.26;
    return this.bake(`banner|${info.title}|${info.sub}`, W, 84, (g) => {
      g.translate(0, 42 - y);
      const gr = g.createLinearGradient(0, 0, W, 0);
      gr.addColorStop(0, 'rgba(42,31,61,0)'); gr.addColorStop(0.5, 'rgba(42,31,61,0.75)'); gr.addColorStop(1, 'rgba(42,31,61,0)');
      g.fillStyle = gr; g.fillRect(0, y - 40, W, 80);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = 34;
      g.font = font(fs, 900);
      while (g.measureText(info.title).width > W - 30 && fs > 18) g.font = font(--fs, 900);
      outlined(g, info.title, W / 2, y - 4, '#ffe0ea', 'rgba(90,30,70,0.9)', 7);
      g.font = font(14, 700); g.fillStyle = '#ffc4d6';
      if (info.sub) g.fillText(info.sub, W / 2, y + 26);
    });
  }

  buildPauseButton(add, ui) {
    const r = ui.pauseButtonRect();
    this.pauseS = null;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, S = r.w + 6;
    this.pauseS = add(new PIXI.Sprite(this.bake('pauseBtn', S, S, (g) => {
      g.translate(S / 2, S / 2);
      g.fillStyle = C.panel; g.beginPath(); g.arc(0, 0, r.w / 2, 0, TAU); g.fill();
      g.strokeStyle = C.panelLine; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#efe6ff';
      rr(g, -7, -8, 5, 16, 2.5); g.fill();
      rr(g, 2, -8, 5, 16, 2.5); g.fill();
    })));
    this.pauseS.anchor.set(0.5); this.pauseS.position.set(cx, cy);
  }

  // ---- 吹き出し（顔アイコン付き） -------------------------------------------------------
  faceTex(expr, R) {
    const S = R * 2 + 12;
    return this.bake(`face|${expr}|${R}|${portraitArt.version}`, S, S, (g) => drawFaceIcon(g, S / 2, S / 2, R, expr, 0));
  }
  makeBubble(b) {
    const C2 = this.bubbleC;
    for (const ch of C2.removeChildren()) ch.destroy();
    this.dropTex('bubble|');
    this.bubbleFor = b;
    const H = this.H, R = 34;
    const fx = 20 + R + 4, fy0 = this.port ? 272 + this.T0 : H - 26 - R;
    const fnt = font(17, 700);
    measureCtx.font = fnt;
    const maxW = Math.min(440, this.W - 160);
    const lines = wrapText(measureCtx, b.text, maxW);
    const tw = Math.max(...lines.map((l) => measureCtx.measureText(l).width));
    const bw = tw + 36, bh = lines.length * 24 + 24;
    const bx = fx + R + 18;
    const name = b.who === 'nemu' ? 'ネム' : b.who === 'mofu' ? 'モフ' : String(b.who);
    // 本体（影・しっぽ・ふち・名前札）は一枚に焼く。位置は (bx, fy) 基準
    const mL = 22, mT = 24, mR = 22, mB = 22;
    const body = new PIXI.Sprite(this.bake(`bubble|${b.who}|${bw}x${bh}`, bw + mL + mR, bh + mT + mB, (g) => {
      g.translate(mL, mT);
      g.shadowColor = 'rgba(180,160,255,0.55)'; g.shadowBlur = this.blur(16);
      g.fillStyle = 'rgba(252,249,255,0.95)';
      rr(g, 0, 0, bw, bh, 20); g.fill();
      g.shadowBlur = 0;
      g.beginPath(); g.moveTo(4, bh * 0.45); g.quadraticCurveTo(-10, bh * 0.62, -14, bh * 0.72); g.quadraticCurveTo(2, bh * 0.7, 12, bh * 0.62); g.fill();
      g.strokeStyle = C.lav; g.lineWidth = 2; rr(g, 0, 0, bw, bh, 20); g.stroke();
      g.font = font(13, 800);
      const nw = g.measureText(name).width + 22;
      g.fillStyle = '#b9a2ee'; rr(g, 14, -12, nw, 22, 11); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(name, 25, -1);
    }));
    const box = new PIXI.Container();
    box.pivot.set(0, bh / 2); // 拡大の中心（左端の中ほど）… ui.js と同じく (bx, by+bh/2) を中心にする
    body.position.set(-mL, -mT);
    const text = new PIXI.Text({ text: '', resolution: this.px, style: { fontFamily: FONT, fontSize: 17, fontWeight: '700', fill: C.ink, lineHeight: 24, padding: 2 } });
    text.position.set(18, 14 - 3);
    const spark = new PIXI.Sprite(this.sparkTex('#d8c4ff')); spark.anchor.set(0.5); spark.position.set(bw - 14, bh - 12);
    box.addChild(body, text, spark);
    const face = new PIXI.Sprite(this.faceTex(b.expr, R)); face.anchor.set(0.5);
    C2.addChild(face, box);
    this.bub = { face, box, text, spark, lines, chars: [...b.text].length, shown: -1, fx, fy0, bx, bh };
  }
  syncBubble(game, ui) {
    const b = ui.bubble, st = game.state;
    const C2 = this.bubbleC;
    if (!b || (st !== 'playing' && st !== 'paused')) { C2.visible = false; return; }
    if (b !== this.bubbleFor) this.makeBubble(b);
    const B = this.bub;
    const tin = easeOutBack(b.t / 0.32);
    const fade = clamp((b.dur - b.t) / 0.35, 0, 1);
    const a = clamp(b.t / 0.2, 0, 1) * fade;
    C2.visible = a > 0;
    if (!C2.visible) return;
    C2.alpha = a;
    const fy = B.fy0 + (1 - tin) * 16 - (1 - fade) * 8;
    B.face.position.set(B.fx, fy);
    B.face.scale.set(0.85 + 0.15 * tin);
    const by = fy - B.bh / 2 + 6;
    B.box.position.set(B.bx, by + B.bh / 2);
    B.box.scale.set(0.9 + 0.1 * tin);
    // 文字送り：見える文字数が変わったときだけ作り直す
    const n = Math.min(B.chars, Math.floor(Math.max(0, b.t - 0.12) * 26));
    if (n !== B.shown) {
      B.shown = n;
      let left = n;
      const out = [];
      for (const ln of B.lines) { const cs = [...ln]; out.push(cs.slice(0, Math.max(0, left)).join('')); left -= cs.length; if (left <= 0) break; }
      B.text.text = out.join('\n');
    }
    B.spark.visible = n >= B.chars;
    if (B.spark.visible) B.spark.scale.set((5 + Math.sin(this.t * 6) * 1.5) / 10);
  }

  // ---- カットイン（大コンボ） -------------------------------------------------------------
  /** カットインの帯に入れるネム：顔と上半身。顔の中心を (S/2, faceY) に置いて焼く */
  cutPortraitTex(expr, bh0) {
    const head = bh0 * (this.port ? 0.52 : 0.62);
    const fr = nemuFraming(expr);
    const h = head / fr.headH, w = h * fr.aspect;
    const tw = Math.max(w, head * 2.4), th = bh0 * 1.9;
    return { tex: this.bake(`cutNemu|${expr}|${Math.round(bh0)}|${portraitArt.version}`, tw, th, (g) => drawNemuFramed(g, tw / 2, th * 0.42, head, expr, 0)), fx: 0.5, fy: 0.42 };
  }
  makeCut(c) {
    const C2 = this.cutC;
    for (const ch of C2.removeChildren()) ch.destroy();
    this.dropTex('txt|cut|', 'txt|cutSub|');
    this.cutFor = c;
    const W = this.W, H = this.H, port = this.port;
    const bh0 = port ? H * 0.24 : H * 0.34;
    this.band = C2.addChild(new PIXI.Graphics());
    this.bandGrad = new PIXI.FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: W, y: 0 }, textureSpace: 'global',
      colorStops: [{ offset: 0, color: 'rgba(203,184,240,0)' }, { offset: 0.35, color: 'rgba(203,184,240,0.72)' }, { offset: 1, color: 'rgba(245,190,220,0.85)' }] });
    const inner = C2.addChild(new PIXI.Container());
    this.streaks = inner.addChild(new PIXI.Graphics());
    const P = this.cutPortraitTex(c.expr, bh0);
    this.cutNemu = inner.addChild(new PIXI.Sprite(P.tex));
    this.cutNemu.anchor.set(P.fx, P.fy);
    this.bandMask = C2.addChild(new PIXI.Graphics());
    inner.mask = this.bandMask;
    this.bandEdge = C2.addChild(new PIXI.Graphics());
    const big = Math.min(68, W * (port ? 0.095 : 0.06));
    this.cutTxt = C2.addChild(this.textSprite('cut', c.text, font(big, 900), '#fffaf0', { align: 'center', stroke: '#9b7fe0', lw: 10 }));
    this.cutSub = null;
    if (c.sub) this.cutSub = C2.addChild(this.textSprite('cutSub', c.sub, font(Math.min(22, W * (port ? 0.04 : 0.022)), 800), '#ffffff', { align: 'center', stroke: 'rgba(120,90,200,0.9)', lw: 6 }));
    // 文字の中心を基準線ではなく middle に合わせる（ui.js は textBaseline = 'middle'）
    this.cutTxtDy = big * 0.36; this.cutSubDy = Math.min(22, W * (port ? 0.04 : 0.022)) * 0.36;
    this.cutSparks = [0, 1, 2, 3, 4, 5].map(() => { const s = C2.addChild(new PIXI.Sprite(this.sparkTex('#fff6d8'))); s.anchor.set(0.5); return s; });
    this.flash = C2.addChild(new PIXI.Sprite(PIXI.Texture.WHITE));
    this.flash.width = W; this.flash.height = H;
    this.cutL = { bh0 };
  }
  syncCut(game, ui) {
    const c = ui.cut, C2 = this.cutC;
    if (!c || game.state !== 'playing') { C2.visible = false; return; }
    if (c !== this.cutFor) this.makeCut(c);
    C2.visible = true;
    const W = this.W, H = this.H, t = c.t, port = this.port, bh0 = this.cutL.bh0;
    const kin = easeOutCubic(t / 0.2);
    const kout = clamp((t - 0.95) / 0.25, 0, 1);
    C2.alpha = (1 - kout) * clamp(t / 0.08, 0, 1);
    const slide = (1 - kin) * W * 0.6 - easeOutCubic(kout) * W * 0.25;
    const cy = H * (port ? 0.4 : 0.42), bh = bh0 * (1 - kout * 0.6), skew = Math.min(W, H) * 0.12;
    const poly = [0, cy - bh / 2 + skew, W, cy - bh / 2 - skew, W, cy + bh / 2 - skew, 0, cy + bh / 2 + skew];
    this.band.clear().poly(poly).fill(this.bandGrad);
    this.bandMask.clear().poly(poly).fill(0xffffff);
    const S = this.streaks.clear();
    for (let i = 0; i < 18; i++) {
      const yy = cy - bh / 2 + ((i * 53) % bh) - skew * ((i * 37) % 100) / 100 + skew * 0.5;
      const xx = W - ((t * 2600 + i * 211) % (W + 400));
      S.moveTo(xx, yy).lineTo(xx + 80 + (i % 4) * 30, yy - 10).stroke({ width: 1 + (i % 3), color: 0xffffff, alpha: 0.7, cap: 'round' });
    }
    // ネム：顔が帯の中ほど（少し上）に来るように
    this.cutNemu.position.set(W * (port ? 0.76 : 0.74) + slide, cy - bh0 * 0.06);
    this.bandEdge.clear().moveTo(0, cy - bh / 2 + skew).lineTo(W, cy - bh / 2 - skew).moveTo(0, cy + bh / 2 + skew).lineTo(W, cy + bh / 2 - skew)
      .stroke({ width: 3, color: 0xffffff, alpha: 0.9 });
    const tx = W * (port ? 0.36 : 0.34) - slide * 0.5;
    this.cutTxt.position.set(tx, cy - 8 + this.cutTxtDy);
    if (this.cutSub) this.cutSub.position.set(tx, cy + 44 + this.cutSubDy);
    this.cutSparks.forEach((s, i) => {
      s.position.set(tx - 220 + i * 90 + Math.sin(this.t * 3 + i) * 10, cy - 60 + (i % 2) * 120);
      s.scale.set((6 + (i % 3) * 3) / 10);
      s.alpha = 0.5 + 0.5 * Math.sin(this.t * 8 + i);
    });
    this.flash.visible = t < 0.12;
    if (this.flash.visible) this.flash.alpha = 0.35 * (1 - t / 0.12) / Math.max(0.01, C2.alpha);
  }

  // ---- 仮想スティック -----------------------------------------------------------------
  buildStick(add) {
    const r = input.stick.radius;
    const S = r * 2 + 6;
    this.stickBase = add(new PIXI.Sprite(this.bake(`stickBase|${r}`, S, S, (g) => {
      g.strokeStyle = '#e6dcff'; g.lineWidth = 2; g.fillStyle = 'rgba(203,184,240,0.12)';
      g.beginPath(); g.arc(S / 2, S / 2, r, 0, TAU); g.fill(); g.stroke();
    })));
    this.stickBase.anchor.set(0.5); this.stickBase.alpha = 0.5;
    this.stickKnob = add(new PIXI.Sprite(this.bake('stickKnob', 48, 48, (g) => { g.fillStyle = '#fbf7ff'; g.beginPath(); g.arc(24, 24, 22, 0, TAU); g.fill(); })));
    this.stickKnob.anchor.set(0.5); this.stickKnob.alpha = 0.75;
  }
  syncStick() {
    const st = input.stick;
    this.stickBase.visible = this.stickKnob.visible = st.active;
    if (!st.active) return;
    this.stickBase.position.set(st.ox, st.oy);
    const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), m = Math.min(d, st.radius);
    this.stickKnob.position.set(d > 0 ? st.ox + (dx / d) * m : st.ox, d > 0 ? st.oy + (dy / d) * m : st.oy);
  }

  // ---- 必殺技「おやすみの流れ星」：ボタン・判定リング・かさね --------------------------------------
  buildSpecial(add) {
    const B = this.LY.special, vr = B.vr, S = vr * 2 + 40;
    const C2 = (this.spC = add(new PIXI.Container({ label: 'special' })));
    C2.position.set(B.x, B.y);
    this.spGlow = C2.addChild(new PIXI.Sprite(this.bake(`spGlow|${vr}`, S, S, (g) => {
      g.translate(S / 2, S / 2);
      const gr = g.createRadialGradient(0, 0, vr * 0.6, 0, 0, S / 2);
      gr.addColorStop(0, 'rgba(255,233,168,0.8)'); gr.addColorStop(1, 'rgba(255,233,168,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, S / 2, 0, TAU); g.fill();
    })));
    this.spGlow.anchor.set(0.5);
    this.spBase = C2.addChild(new PIXI.Sprite(this.bake(`spBase|${vr}`, S, S, (g) => {
      g.translate(S / 2, S / 2);
      g.fillStyle = 'rgba(28,22,64,0.72)'; g.beginPath(); g.arc(0, 0, vr, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(214,200,255,0.45)'; g.lineWidth = 1.5; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = vr * 0.16; g.beginPath(); g.arc(0, 0, vr * 0.86, 0, TAU); g.stroke();
    })));
    this.spBase.anchor.set(0.5);
    this.spArc = C2.addChild(new PIXI.Graphics()); this.spQ = -1;
    const star = (key, ready) => {
      const s = C2.addChild(new PIXI.Sprite(this.bake(`spStar|${key}|${vr}`, vr * 2, vr * 2, (g) => {
        g.translate(vr, vr * 0.92);
        if (ready) { g.shadowColor = '#fff1b8'; g.shadowBlur = this.blur(12); }
        softStar(g, 0, 0, vr * 0.42, ready ? '#fff6d8' : 'rgba(203,184,240,0.55)', ready ? '#ffffff' : null, 1.5);
        g.shadowBlur = 0;
        g.strokeStyle = ready ? 'rgba(255,233,168,0.9)' : 'rgba(203,184,240,0.4)'; g.lineWidth = 2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-vr * 0.62, -vr * 0.5); g.lineTo(-vr * 0.3, -vr * 0.24); g.moveTo(-vr * 0.5, -vr * 0.7); g.lineTo(-vr * 0.24, -vr * 0.42); g.stroke();
        g.font = font(Math.max(9, vr * 0.27), 900); g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = ready ? '#fff6d8' : 'rgba(214,200,255,0.75)';
        g.fillText('流れ星', 0, vr * 0.62);
      })));
      s.anchor.set(0.5, 0.46);
      return s;
    };
    this.spOff = star('off', false); this.spOn = star('on', true);
    // 判定リング（ワールド上）と画面全体のうす暗がり
    this.spDim = add(new PIXI.Sprite(PIXI.Texture.WHITE));
    this.spDim.tint = 0x0b0a1f; this.spDim.width = this.W; this.spDim.height = this.H;
    this.spRing = add(new PIXI.Graphics());
    this.spHint = add(this.textSprite('spHint', '3つめの 鈴で タップ！', font(18, 900), '#fff6d8', { align: 'center', stroke: 'rgba(60,40,120,0.9)', lw: 6 }));
    { const sp = this.LY.special; this.spHint.position.set(this.W / 2, sp.y - sp.vr - (this.port ? 30 : 70)); }
    // かさね（強敵・ボスのそば）
    this.stkC = add(new PIXI.Container({ label: 'stack' }));
    this.stkLbl = this.stkC.addChild(this.textSprite('stk', 'かさね', font(13, 900), '#ffe0f0', { align: 'right', stroke: 'rgba(90,40,90,0.9)', lw: 4 }));
    this.stkTxt = this.stkC.addChild(this.num(this.fNum, 20, 'left'));
    this.stkTxt.tint = 0xffe0f0;
  }
  syncSpecial(game) {
    const S = game.special, C2 = this.spC, B = this.LY.special;
    const playing = game.state === 'playing';
    C2.visible = !!S && playing && !game.battle?.cleared;
    const A = S?.active;
    this.spDim.visible = this.spRing.visible = this.spHint.visible = !!A && playing;
    if (S && C2.visible) {
      const k = clamp(S.gauge / GAUGE_MAX, 0, 1), ready = k >= 1;
      const fail = S.failT > 0 ? S.failT / 0.45 : 0;
      C2.position.set(B.x + (fail ? Math.sin(this.t * 70) * 4 * fail : 0), B.y);
      const held = input.holdZone === 'special';
      C2.scale.set(held ? 0.92 : ready ? 1 + 0.04 * Math.sin(this.t * 5) : 1);
      this.spOn.visible = ready; this.spOff.visible = !ready;
      this.spGlow.visible = ready;
      if (ready) this.spGlow.alpha = 0.55 + 0.35 * Math.sin(this.t * 4);
      const q = Math.round(k * 120);
      if (q !== this.spQ) {
        this.spQ = q;
        const vr = B.vr;
        this.spArc.clear();
        if (k > 0) this.spArc.arc(0, 0, vr * 0.86, -Math.PI / 2, -Math.PI / 2 + TAU * k).stroke({ width: vr * 0.16, color: ready ? 0xffe9a8 : 0xcbb8f0, cap: 'round' });
      }
      C2.alpha = A ? 0.35 : 1;
    }
    if (!A || !playing) return;
    this.spDim.alpha = 0.28;
    const G = this.spRing.clear();
    const at = A.t;
    for (const r of A.rings) {
      const e = r.e && !r.e.dead ? r.e : null;
      const wp = game.worldToScreen(e ? e.x : r.x, e ? e.y : r.y);
      const rs = ringState(A, r);
      // 目標のふち
      G.circle(wp.x, wp.y, r.r + 4).stroke({ width: 2, color: 0xfff6d8, alpha: 0.8 });
      if (rs.shown) {
        G.circle(wp.x, wp.y, rs.radius).stroke({ width: 4, color: 0xffe9a8, alpha: 0.5 + 0.5 * rs.k });
        // 鈴：3 つ（鳴ったものが光る）
        for (let i = 0; i < 3; i++) {
          const rung = at >= r.t0 + RING_T - BELL_GAP * (2 - i);
          const bx = wp.x + (i - 1) * 22, by = wp.y - r.r - 30;
          G.circle(bx, by, rung ? 6 : 4).fill({ color: rung ? 0xfff1b8 : 0x6b5aa8, alpha: rung ? 1 : 0.7 });
        }
      }
      // 流れ星が落ちる
      if (r.grade && !r.done) {
        const f = clamp((at - r.judgeT) / FALL_T, 0, 1);
        const sx = wp.x + 160, sy = wp.y - 420;
        const hx = sx + (wp.x - sx) * f, hy = sy + (wp.y - sy) * f;
        G.moveTo(sx + (hx - sx) * 0.4, sy + (hy - sy) * 0.4).lineTo(hx, hy).stroke({ width: 6, color: GRADES[r.grade].color === '#fff1b8' ? 0xfff1b8 : 0xe8dcff, cap: 'round' });
        G.circle(hx, hy, 9).fill(0xffffff);
      }
    }
    this.spHint.alpha = A.rings.every((r) => r.grade) ? 0 : 0.9;
  }
  syncStack(game) {
    const p = game.player, C2 = this.stkC;
    const st = p && game.state === 'playing' && !game.special?.active ? stackState(p, game) : null;
    const on = st && st.n > 0 && st.target && !st.target.dead;
    C2.visible = !!on;
    if (!on) return;
    const e = st.target, sp = game.worldToScreen(e.x, e.y);
    C2.position.set(sp.x + e.r * 0.7, sp.y - e.r - 14);
    this.setNum(this.stkTxt, `×${st.n}`, 4, 0);
    const full = st.n >= stackCap(p.stats);
    this.stkTxt.tint = full ? 0xffe9a8 : 0xffe0f0;
    C2.scale.set(1 + clamp(0.35 - ((game.time ?? 0) - st.t), 0, 0.35));
  }

  // ---- 親指の下の危険（指のまわりに隠れた敵弾・悪夢を、指の上に小さな印で） ----------------------
  buildMarkers(add) {
    this.mkG = add(new PIXI.Graphics());
  }
  syncMarkers(game) {
    const G = this.mkG.clear();
    this.syncStack(game);
    const st = input.stick;
    if (game.state !== 'playing' || !st.active || game.special?.active) return;
    const k = this.LY.k;
    const zr = 56 * k, zx = st.x, zy = st.y + 20 * k;   // 親指と、その下（手のひら側）
    const hits = [];
    const look = (x, y, big) => {
      const s = game.worldToScreen(x, y);
      const dx = s.x - zx, dy = s.y - zy;
      if (dx * dx + dy * dy < zr * zr || (dy > 0 && Math.abs(dx) < zr * 0.8 && s.y < this.H)) hits.push([s.x, s.y, big]);
    };
    for (const b of game.enemyBullets) if (!b.dead) look(b.x, b.y, false);
    for (const e of game.enemies) if (!e.dead) look(e.x, e.y, e.isBoss || e.elite);
    if (!hits.length) return;
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 10);
    let n = 0;
    for (const [x, y, big] of hits) {
      if (n++ > 8) break;
      const a = Math.atan2(y - st.y, x - st.x);
      const mx = st.x + Math.cos(a) * (zr + 16 * k), my = Math.min(st.y - 30 * k, st.y + Math.sin(a) * (zr + 16 * k));
      const sz = (big ? 9 : 6) * k;
      G.poly([mx + Math.cos(a) * sz, my + Math.sin(a) * sz, mx + Math.cos(a + 2.4) * sz, my + Math.sin(a + 2.4) * sz, mx + Math.cos(a - 2.4) * sz, my + Math.sin(a - 2.4) * sz])
        .fill({ color: 0xff3355, alpha: pulse }).stroke({ width: 1.5, color: 0x14040e, alpha: 0.8 });
    }
  }

  // ---- 毎フレーム ------------------------------------------------------------------------
  sync(game) {
    const ui = game.ui, p = game.player;
    if (!ui || !p) { if (this.root) this.root.visible = false; return; }
    this.px = this.R.px || 1;
    this.clockLabel = game.battle ? 'のこり' : '夜明けまで';
    const LY = hudLayout(game);
    const key = `${ui.W}|${ui.H}|${this.px}|${LY.left}|${LY.top}|${LY.special.y}|${this.clockLabel}`;
    if (key !== this.key) { this.key = key; this.bannerFor = null; this.rebuild(game); }
    this.root.visible = game.state === 'playing' || game.state === 'levelup' || game.state === 'paused';
    if (!this.root.visible) return;
    this.t = ui.t;
    this.syncXp(game);
    this.syncLight(game, p);
    this.syncTopRight(game, ui);
    const boss = ui.findBigFoe();
    const showClock = !boss && (!game.battle || game.battle.kind === 'battle') && !game.battle?.cleared;
    this.clockC.visible = showClock;
    this.bossC.visible = !!boss;
    if (boss) this.syncBoss(boss); else if (showClock) this.syncClock(game);
    this.syncCombo(game, ui);
    this.syncIcons(game, ui);
    this.syncTimeStop(ui);
    this.bannerS.visible = ui.bossBanner > 0 && !!ui.bannerInfo;
    if (this.bannerS.visible && this.bannerFor !== ui.bannerInfo) {
      this.bannerFor = ui.bannerInfo;
      this.dropTex('banner|');
      this.bannerS.texture = this.bannerTex(ui.bannerInfo);
      this.bannerS.position.set(0, this.H * 0.26 - 42);
    }
    if (this.bannerS.visible) {
      const t = 3.2 - ui.bossBanner;
      this.bannerS.alpha = clamp(t / 0.4, 0, 1) * clamp(ui.bossBanner / 0.6, 0, 1);
    }
    if (this.pauseS) { this.pauseS.visible = game.state === 'playing' && !game.special?.active; this.pauseS.alpha = input.holdZone === 'pause' ? 0.6 : 1; }
    this.syncSpecial(game);
    this.syncMarkers(game);
    this.syncBubble(game, ui);
    this.syncCut(game, ui);
    this.syncStick();
  }
}
