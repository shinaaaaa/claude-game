// 進行/UI：HUD・各画面・吹き出し・カットイン（すべて画面座標 / Canvas 2D）
import { drawNemuPortrait, drawMofu, LINES, portraitArt } from './characters.js';
import { loadSave, MEMORIES, markSeen, hasUnseen } from './save.js';
import { RARITY, getUpgrade } from './upgrades.js';
import { input } from './input.js';

const FONT = "'Hiragino Maru Gothic ProN', 'M PLUS Rounded 1c', 'Kosugi Maru', 'Hiragino Sans', 'Yu Gothic UI', 'Meiryo', sans-serif";
const font = (size, w = 700) => `${w} ${Math.round(size)}px ${FONT}`;
const TAU = Math.PI * 2;
const BOSS_TIME = 300;

// 色（DESIGN.md 準拠：淡い・柔らかい）
const C = {
  ink: '#4a3a78', inkSoft: '#7a68aa', lav: '#cbb8f0', white: '#fbf7ff', cheek: '#f5b5c8',
  star: '#fff6d8', starBlue: '#bfe3ff', gold: '#ffd98a', panel: 'rgba(28,22,64,0.55)', panelLine: 'rgba(214,200,255,0.45)',
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const pick = (arr, fb = '') => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : fb);
const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeOutBack = (t) => { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const fmt = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; };

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function starPath(ctx, x, y, R, r, n = 5, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rad = i % 2 ? r : R, a = rot + (i * Math.PI) / n;
    i ? ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad) : ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
}
/** 丸みのある星（角を少し丸める） */
function softStar(ctx, x, y, R, fill, stroke, lw = 2) {
  ctx.save();
  ctx.lineJoin = 'round';
  starPath(ctx, x, y, R, R * 0.5, 5);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.restore();
}
function sparkle(ctx, x, y, R, color, a = 1) {
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = color;
  starPath(ctx, x, y, R, R * 0.22, 4);
  ctx.fill();
  ctx.restore();
}
function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.8);
  ctx.bezierCurveTo(x - s * 1.3, y - s * 0.1, x - s * 0.6, y - s * 1.1, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.3, y - s * 0.1, x, y + s * 0.8);
  ctx.closePath();
}
const KINSOKU = '、。，．・…ー〜）」』】！？!?,.ぁぃぅぇぉっゃゅょ';
function wrapText(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxW && line && !KINSOKU.includes(ch)) { lines.push(line); line = ch; }
      else line += ch;
    }
    lines.push(line);
  }
  return lines;
}
/** ふち取り文字（丸い縁） */
function outlined(ctx, text, x, y, fill, stroke, lw) {
  ctx.save();
  ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  ctx.strokeStyle = stroke; ctx.lineWidth = lw;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---- 強化アイコン -----------------------------------------------------------
function drawGlyph(ctx, icon, x, y, s, t = 0) {
  const ink = C.ink;
  ctx.save();
  ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1.5, s * 0.13); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (icon) {
    case 'star': starPath(ctx, x, y, s * 0.62, s * 0.3); ctx.fill(); break;
    case 'sparkle': starPath(ctx, x, y, s * 0.7, s * 0.16, 4); ctx.fill(); sparkleDot(ctx, x + s * 0.45, y - s * 0.45, s * 0.18); break;
    case 'heart': heartPath(ctx, x, y + s * 0.05, s * 0.55); ctx.fill(); break;
    case 'pillow': case 'pillow2': {
      const draw = (ox, oy, k) => {
        ctx.fillStyle = '#fbf7ff'; ctx.strokeStyle = ink;
        rr(ctx, ox - s * 0.55 * k, oy - s * 0.36 * k, s * 1.1 * k, s * 0.72 * k, s * 0.3 * k); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ox - s * 0.25 * k, oy); ctx.quadraticCurveTo(ox, oy + s * 0.12 * k, ox + s * 0.25 * k, oy); ctx.stroke();
      };
      if (icon === 'pillow2') { draw(x + s * 0.08, y + s * 0.24, 0.85); draw(x - s * 0.06, y - s * 0.2, 0.75); } else draw(x, y, 1);
      break;
    }
    case 'feather':
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.7);
      ctx.beginPath(); ctx.ellipse(0, -s * 0.1, s * 0.25, s * 0.55, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -s * 0.5); ctx.lineTo(0, s * 0.7); ctx.strokeStyle = '#fbf7ff'; ctx.lineWidth = s * 0.07; ctx.stroke();
      ctx.restore(); break;
    case 'comet':
      ctx.beginPath(); ctx.arc(x + s * 0.25, y - s * 0.25, s * 0.25, 0, TAU); ctx.fill();
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + s * 0.05 + i * s * 0.12, y - s * 0.05 + i * -s * 0.12 + s * 0.05); ctx.lineTo(x - s * 0.55 + i * s * 0.1, y + s * 0.55 - i * s * 0.1); ctx.stroke(); }
      break;
    case 'sheep':
      ctx.fillStyle = '#fbf7ff';
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; ctx.beginPath(); ctx.arc(x + Math.cos(a) * s * 0.3, y + Math.sin(a) * s * 0.22, s * 0.25, 0, TAU); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(x, y, s * 0.3, 0, TAU); ctx.fill();
      ctx.fillStyle = ink; ctx.beginPath(); ctx.ellipse(x + s * 0.45, y - s * 0.05, s * 0.16, s * 0.2, 0, 0, TAU); ctx.fill();
      break;
    case 'note':
      ctx.beginPath(); ctx.ellipse(x - s * 0.2, y + s * 0.35, s * 0.2, s * 0.15, -0.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - s * 0.02, y + s * 0.35); ctx.lineTo(x - s * 0.02, y - s * 0.5); ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.4, x + s * 0.35, y - s * 0.05); ctx.stroke();
      break;
    case 'net':
      ctx.beginPath(); ctx.arc(x, y, s * 0.52, 0, TAU); ctx.stroke();
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * s * 0.25, y - s * 0.45); ctx.lineTo(x + i * s * 0.25, y + s * 0.45); ctx.moveTo(x - s * 0.45, y + i * s * 0.25); ctx.lineTo(x + s * 0.45, y + i * s * 0.25); ctx.stroke(); }
      break;
    case 'lantern':
      ctx.beginPath(); ctx.arc(x, y - s * 0.5, s * 0.15, Math.PI, 0); ctx.stroke();
      rr(ctx, x - s * 0.32, y - s * 0.38, s * 0.64, s * 0.8, s * 0.2); ctx.fill();
      ctx.fillStyle = '#fff3c0'; starPath(ctx, x, y + s * 0.02, s * 0.2, s * 0.09); ctx.fill();
      break;
    case 'candy': starPath(ctx, x, y, s * 0.55, s * 0.38, 9); ctx.fill(); break;
    case 'shard':
      for (const [ox, oy, k] of [[-0.3, 0.2, 0.7], [0.25, -0.25, 1], [0.3, 0.35, 0.55]]) { starPath(ctx, x + ox * s, y + oy * s, s * 0.32 * k, s * 0.08 * k, 4); ctx.fill(); }
      break;
    case 'shower':
      for (const [ox, oy] of [[-0.35, -0.3], [0.1, -0.1], [-0.1, 0.4], [0.4, 0.25]]) {
        starPath(ctx, x + ox * s, y + oy * s, s * 0.2, s * 0.09); ctx.fill();
        ctx.beginPath(); ctx.moveTo(x + ox * s - s * 0.12, y + oy * s - s * 0.12); ctx.lineTo(x + ox * s - s * 0.3, y + oy * s - s * 0.3); ctx.lineWidth = s * 0.06; ctx.stroke();
      }
      break;
    case 'pierce':
      ctx.beginPath(); ctx.moveTo(x - s * 0.6, y + s * 0.3); ctx.lineTo(x + s * 0.5, y - s * 0.25); ctx.stroke();
      starPath(ctx, x + s * 0.4, y - s * 0.2, s * 0.25, s * 0.1); ctx.fill();
      ctx.beginPath(); ctx.arc(x - s * 0.1, y + s * 0.05, s * 0.18, 0, TAU); ctx.lineWidth = s * 0.08; ctx.stroke();
      break;
    case 'homing':
      ctx.beginPath(); ctx.arc(x, y + s * 0.1, s * 0.42, Math.PI * 0.9, Math.PI * 2.1); ctx.stroke();
      starPath(ctx, x + s * 0.42, y + s * 0.15, s * 0.22, s * 0.09); ctx.fill();
      break;
    case 'burst':
      starPath(ctx, x, y, s * 0.6, s * 0.28, 8); ctx.fill();
      ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(x, y, s * 0.18, 0, TAU); ctx.fill();
      break;
    case 'milk':
      ctx.fillStyle = '#fbf7ff';
      rr(ctx, x - s * 0.38, y - s * 0.3, s * 0.62, s * 0.7, s * 0.14); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + s * 0.26, y + s * 0.05, s * 0.17, -Math.PI / 2, Math.PI / 2); ctx.stroke();
      ctx.lineWidth = s * 0.07;
      ctx.beginPath(); ctx.moveTo(x - s * 0.15, y - s * 0.4); ctx.quadraticCurveTo(x - s * 0.02, y - s * 0.55, x - s * 0.15, y - s * 0.7); ctx.stroke();
      ctx.fillStyle = '#f5b5c8'; heartPath(ctx, x - s * 0.07, y + s * 0.06, s * 0.14); ctx.fill();
      break;
    case 'warm':
      heartPath(ctx, x - s * 0.08, y + s * 0.08, s * 0.45); ctx.fill();
      ctx.fillStyle = '#fff6d8'; starPath(ctx, x + s * 0.35, y - s * 0.35, s * 0.22, s * 0.1); ctx.fill();
      break;
    case 'mofu':
      try { drawMofu(ctx, x, y + s * 0.05, s * 1.25, t, { icon: true }); } catch { /* 未実装でも落とさない */ }
      break;
    case 'trail':
      ctx.beginPath(); ctx.moveTo(x - s * 0.6, y + s * 0.3);
      ctx.bezierCurveTo(x - s * 0.2, y - s * 0.4, x + s * 0.1, y + s * 0.5, x + s * 0.55, y - s * 0.25); ctx.stroke();
      sparkleDot(ctx, x - s * 0.25, y - s * 0.3, s * 0.18); sparkleDot(ctx, x + s * 0.25, y + s * 0.35, s * 0.14);
      break;
    case 'bolt':
      ctx.beginPath(); ctx.moveTo(x + s * 0.15, y - s * 0.65); ctx.lineTo(x - s * 0.3, y + s * 0.05); ctx.lineTo(x + s * 0.02, y + s * 0.05);
      ctx.lineTo(x - s * 0.15, y + s * 0.65); ctx.lineTo(x + s * 0.35, y - s * 0.1); ctx.lineTo(x + s * 0.03, y - s * 0.1); ctx.closePath(); ctx.fill();
      break;
    case 'combo':
      ctx.font = font(s * 1.05, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('×', x, y + s * 0.05);
      break;
    case 'eye':
      ctx.beginPath(); ctx.moveTo(x - s * 0.6, y); ctx.quadraticCurveTo(x, y - s * 0.6, x + s * 0.6, y); ctx.quadraticCurveTo(x, y + s * 0.6, x - s * 0.6, y); ctx.stroke();
      starPath(ctx, x, y, s * 0.25, s * 0.11); ctx.fill();
      break;
    case 'moon':
      ctx.beginPath(); ctx.arc(x, y, s * 0.5, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(x + s * 0.25, y - s * 0.15, s * 0.42, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      break;
    default: starPath(ctx, x, y, s * 0.5, s * 0.25); ctx.fill();
  }
  ctx.restore();
}
function sparkleDot(ctx, x, y, s) { starPath(ctx, x, y, s, s * 0.25, 4); ctx.fill(); }

/** 丸いアイコン（背景円＋グリフ）。'moon' の destination-out が背景を抜かないよう別レイヤ扱いにする */
function drawUpgradeIcon(ctx, u, x, y, R, t = 0, opts = {}) {
  ctx.save();
  const evo = u.rarity === 'evolution';
  if (evo || opts.glow) { ctx.shadowColor = evo ? C.gold : u.color; ctx.shadowBlur = R * 0.8; }
  const g = ctx.createRadialGradient(x - R * 0.3, y - R * 0.4, R * 0.1, x, y, R);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, u.color || C.lav);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1.5, R * 0.1);
  ctx.strokeStyle = evo ? C.gold : 'rgba(255,255,255,0.85)';
  ctx.stroke();
  if (u.icon === 'moon') {
    // 三日月は背景を抜かずに描く
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.arc(x, y, R * 0.5, -Math.PI * 0.62, Math.PI * 0.62, true);
    ctx.arc(x + R * 0.22, y - R * 0.05, R * 0.4, Math.PI * 0.55, -Math.PI * 0.55, false); ctx.fill();
  } else drawGlyph(ctx, u.icon, x, y, R * 0.95, t);
  if (evo) { ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 4); sparkle(ctx, x + R * 0.75, y - R * 0.75, R * 0.4, '#fff8e0'); }
  ctx.restore();
}

function hit(r, x, y, pad = 0) {
  return !!r && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}
function drawSpeaker(ctx, x, y, s, muted) {
  ctx.save();
  ctx.fillStyle = muted ? '#a99cc8' : '#f4eeff'; ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  ctx.moveTo(x - s, y - s * 0.38); ctx.lineTo(x - s * 0.45, y - s * 0.38); ctx.lineTo(x + s * 0.15, y - s * 0.9);
  ctx.lineTo(x + s * 0.15, y + s * 0.9); ctx.lineTo(x - s * 0.45, y + s * 0.38); ctx.lineTo(x - s, y + s * 0.38); ctx.closePath(); ctx.fill();
  ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  if (muted) {
    ctx.beginPath(); ctx.moveTo(x + s * 0.45, y - s * 0.4); ctx.lineTo(x + s * 1.1, y + s * 0.4);
    ctx.moveTo(x + s * 1.1, y - s * 0.4); ctx.lineTo(x + s * 0.45, y + s * 0.4); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(x + s * 0.2, y, s * 0.55, -0.9, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + s * 0.2, y, s * 0.95, -0.9, 0.9); ctx.stroke();
  }
  ctx.restore();
}

// ---- UI ---------------------------------------------------------------------
export class UI {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.prevState = game.state ?? 'title';
    this.bubble = null;
    this.cut = null;
    this.cards = [];
    this.lvl = { t: 0, key: null, expr: 'happy', line: '' };
    this.end = { t: 0, line: '' };
    this.comboPop = 0;
    this.prevCombo = 0;
    this.stopA = 0;
    this.lightShown = null;
    this.bossBanner = 0;
    this.hadBoss = false;
    this.newUp = null;
    // タイトル／おもいで／結果画面のボタン
    this.titleBtns = {};
    this.titleFocus = 0;
    this.kbNav = false;
    this.endBtns = {};
    this.gal = { sel: 0, rects: [], back: null, t: 0, selT: 0 };
    this.thumbCache = new Map();
    // タイトル用の星と星屑
    this.stars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random() * 0.85, s: Math.random() ** 2 * 2.2 + 0.4, p: Math.random() * TAU, sp: 0.6 + Math.random() * 2 }));
    this.dust = Array.from({ length: 46 }, () => this.newDust(true));
  }

  newDust(init = false) {
    return { x: Math.random(), y: init ? Math.random() : 1.05, vy: 0.012 + Math.random() * 0.03, sway: Math.random() * TAU, s: 1.5 + Math.random() * 3.5,
      c: pick([C.star, C.starBlue, '#f5d0ff', '#ffffff']) };
  }

  get W() { return this.game.width || 1280; }
  get H() { return this.game.height || 720; }
  /** 縦長レイアウト */
  get portrait() { return this.H > this.W; }
  /** タッチ操作中 */
  get touch() { return !!input.usingTouch; }

  /** 縦長またはタッチ時に右上へ出すポーズボタンの矩形（出さないときは null） */
  pauseButtonRect() {
    if (!(this.portrait || this.touch)) return null;
    const s = 44;
    return { x: this.W - 10 - s, y: 22, w: s, h: s };
  }
  /** game.js が playing 中のタップで先に判定する。true ならポーズにする */
  hitPauseButton(sx, sy) {
    const r = this.pauseButtonRect();
    if (!r || this.game.state !== 'playing') return false;
    const pad = 6;
    return sx >= r.x - pad && sx <= r.x + r.w + pad && sy >= r.y - pad && sy <= r.y + r.h + pad;
  }
  drawPauseButton(ctx) {
    const r = this.pauseButtonRect();
    if (!r) return;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    ctx.save();
    ctx.fillStyle = C.panel; ctx.beginPath(); ctx.arc(cx, cy, r.w / 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = C.panelLine; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#efe6ff';
    rr(ctx, cx - 7, cy - 8, 5, 16, 2.5); ctx.fill();
    rr(ctx, cx + 2, cy - 8, 5, 16, 2.5); ctx.fill();
    ctx.restore();
  }

  // ---- 状態 ----------------------------------------------------------------
  update(dt) {
    const g = this.game;
    this.t += dt;
    const s = g.state, prev = this.prevState;
    if (s !== prev) {
      if (s === 'playing' && (prev === 'title' || prev === 'gameover' || prev === 'victory')) {
        this.bubble = null; this.cut = null; this.lightShown = null; this.hadBoss = false; this.newUp = null; this.prevCombo = 0;
        this.say('nemu', pick(LINES?.start, 'ねむい…けど、がんばる…'), 'sleepy', 3);
      }
      if (s === 'gameover' || s === 'victory') { this.end = this.makeEnd(s === 'victory'); this.cut = null; this.bubble = null; }
      if (s === 'gallery') this.openGallery();
      if (s === 'title') { this.titleFocus = 0; }
    }
    if ((s === 'gameover' || s === 'victory') && g.lastResult && this.end.res !== g.lastResult) this.end = this.makeEnd(s === 'victory');
    if (s === 'levelup' && this.lvl.key !== g.pendingUpgrades) {
      this.lvl = { t: 0, key: g.pendingUpgrades, expr: pick(['happy', 'smile', 'pout', 'happy']), line: pick(LINES?.levelup, 'えへへ…') };
    }
    this.prevState = s;

    if (this.bubble) { this.bubble.t += dt; if (this.bubble.t > this.bubble.dur) this.bubble = null; }
    if (this.cut) { this.cut.t += dt; if (this.cut.t > 1.2) this.cut = null; }
    this.lvl.t += dt;
    this.end.t += dt;
    if (this.newUp) { this.newUp.t += dt; if (this.newUp.t > 2) this.newUp = null; }

    const combo = g.combo?.count ?? 0;
    if (combo > this.prevCombo) this.comboPop = 1;
    this.prevCombo = combo;
    this.comboPop = Math.max(0, this.comboPop - dt * 4);

    const stopped = s === 'playing' && (g.timeScale ?? 1) < 0.25;
    this.stopA += ((stopped ? 1 : 0) - this.stopA) * Math.min(1, dt * (stopped ? 3 : 8));

    const p = g.player;
    if (p) {
      const l = p.light ?? 0;
      this.lightShown = this.lightShown == null ? l : this.lightShown + (l - this.lightShown) * Math.min(1, dt * 6);
    }

    if (s === 'playing') {
      const boss = this.findBoss();
      if (boss && !this.hadBoss) this.bossBanner = 3.2;
      this.hadBoss = !!boss || this.hadBoss;
    }
    this.bossBanner = Math.max(0, this.bossBanner - dt);

    this.gal.t += dt; this.gal.selT += dt;
    if (s === 'title' || s === 'gallery') {
      for (const d of this.dust) {
        d.y -= d.vy * dt; d.sway += dt;
        if (d.y < -0.05) Object.assign(d, this.newDust());
      }
    }
  }

  findBoss() {
    for (const e of this.game.enemies || []) if (e.isBoss && !e.dead) return e;
    return null;
  }

  onUpgradeApplied(u, lv) { this.newUp = { id: u.id, t: 0, lv }; }

  say(who, text, expression = 'smile', duration = 2.5) {
    if (!text) return;
    const typing = [...String(text)].length / 26;
    this.bubble = { who, text: String(text), expr: expression || 'smile', t: 0, dur: Math.max(duration, typing + 1.4) };
  }

  cutIn(expression = 'awake', text) {
    const n = this.game.combo?.count ?? 0;
    this.cut = { expr: expression || 'awake', text: text ?? (n ? `${n} COMBO!` : 'ぱちっ'), sub: pick(LINES?.combo, ''), t: 0 };
  }

  handleClick(sx, sy) {
    const g = this.game;
    if (g.state !== 'levelup') return;
    if (this.lvl.t < 0.45) return; // 突進の連打で誤選択しないように
    this.cards.forEach((c, i) => {
      if (sx >= c.x && sx <= c.x + c.w && sy >= c.y && sy <= c.y + c.h) g.chooseUpgrade(i);
    });
  }

  // ---- ネムの顔アイコン ----------------------------------------------------
  drawFace(ctx, cx, cy, R, expr) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU);
    const bg = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
    bg.addColorStop(0, '#fbf3ff'); bg.addColorStop(1, '#d6c6f5');
    ctx.fillStyle = bg; ctx.fill();
    ctx.clip();
    const h = R * 11;
    try { drawNemuPortrait(ctx, cx, cy + h * 0.90, h, expr, this.t); } catch { /* 立ち絵が未実装でも落とさない */ }
    ctx.restore();
    ctx.save();
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = C.lav;
    ctx.beginPath(); ctx.arc(cx, cy, R + 3, 0, TAU); ctx.stroke();
    softStar(ctx, cx + R * 0.78, cy - R * 0.72, R * 0.22, C.star, '#ffffff', 1.5);
    ctx.restore();
  }

  drawBubble(ctx) {
    const b = this.bubble;
    if (!b) return;
    const H = this.H;
    const tin = easeOutBack(b.t / 0.32);
    const fade = clamp((b.dur - b.t) / 0.35, 0, 1);
    const a = clamp(b.t / 0.2, 0, 1) * fade;
    if (a <= 0) return;
    const R = 34, fx = 20 + R + 4, fy = (this.portrait ? 216 : H - 26 - R) + (1 - tin) * 16 - (1 - fade) * 8;
    ctx.save();
    ctx.globalAlpha = a;
    this.drawFace(ctx, fx, fy, R * (0.85 + 0.15 * tin), b.expr);
    // 吹き出し
    ctx.font = font(17, 700);
    const chars = [...b.text];
    const shown = chars.slice(0, Math.floor(Math.max(0, b.t - 0.12) * 26)).join('');
    const maxW = Math.min(440, this.W - 160);
    const lines = wrapText(ctx, b.text, maxW);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = tw + 36, bh = lines.length * 24 + 24;
    const bx = fx + R + 18, by = fy - bh / 2 + 6;
    ctx.save();
    ctx.translate(bx, by + bh / 2); ctx.scale(0.9 + 0.1 * tin, 0.9 + 0.1 * tin); ctx.translate(-bx, -(by + bh / 2));
    ctx.shadowColor = 'rgba(180,160,255,0.55)'; ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(252,249,255,0.95)';
    rr(ctx, bx, by, bw, bh, 20); ctx.fill();
    ctx.shadowBlur = 0;
    // しっぽ
    ctx.beginPath(); ctx.moveTo(bx + 4, by + bh * 0.45); ctx.quadraticCurveTo(bx - 10, by + bh * 0.62, bx - 14, by + bh * 0.72); ctx.quadraticCurveTo(bx + 2, by + bh * 0.7, bx + 12, by + bh * 0.62); ctx.fill();
    ctx.strokeStyle = C.lav; ctx.lineWidth = 2; rr(ctx, bx, by, bw, bh, 20); ctx.stroke();
    // 名前タグ
    const name = b.who === 'nemu' ? 'ネム' : b.who === 'mofu' ? 'モフ' : String(b.who);
    ctx.font = font(13, 800);
    const nw = ctx.measureText(name).width + 22;
    ctx.fillStyle = '#b9a2ee';
    rr(ctx, bx + 14, by - 12, nw, 22, 11); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(name, bx + 25, by - 1);
    // 本文（文字送り）
    ctx.font = font(17, 700); ctx.fillStyle = C.ink; ctx.textBaseline = 'top';
    let left = shown.length;
    lines.forEach((ln, i) => {
      const part = [...ln].slice(0, Math.max(0, left)).join('');
      left -= [...ln].length;
      ctx.fillText(part, bx + 18, by + 14 + i * 24);
    });
    if (shown.length >= chars.length) sparkle(ctx, bx + bw - 14, by + bh - 12, 5 + Math.sin(this.t * 6) * 1.5, '#d8c4ff');
    ctx.restore();
    ctx.restore();
  }

  // ---- カットイン ------------------------------------------------------------
  drawCutIn(ctx) {
    const c = this.cut;
    if (!c) return;
    const W = this.W, H = this.H, t = c.t;
    const kin = easeOutCubic(t / 0.2);
    const kout = clamp((t - 0.95) / 0.25, 0, 1);
    const a = (1 - kout) * clamp(t / 0.08, 0, 1);
    const slide = (1 - kin) * W * 0.6 - easeOutCubic(kout) * W * 0.25;
    const port = this.portrait;
    const bh0 = port ? H * 0.24 : H * 0.34;
    const cy = H * (port ? 0.4 : 0.42), bh = bh0 * (1 - kout * 0.6), skew = Math.min(W, H) * 0.12;
    ctx.save();
    ctx.globalAlpha = a;
    // 帯
    const band = () => { ctx.beginPath(); ctx.moveTo(0, cy - bh / 2 + skew); ctx.lineTo(W, cy - bh / 2 - skew); ctx.lineTo(W, cy + bh / 2 - skew); ctx.lineTo(0, cy + bh / 2 + skew); ctx.closePath(); };
    band();
    const bg = ctx.createLinearGradient(0, 0, W, 0);
    bg.addColorStop(0, 'rgba(203,184,240,0.0)'); bg.addColorStop(0.35, 'rgba(203,184,240,0.72)'); bg.addColorStop(1, 'rgba(245,190,220,0.85)');
    ctx.fillStyle = bg; ctx.fill();
    ctx.save();
    band(); ctx.clip();
    // 流れる星の線
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const yy = cy - bh / 2 + ((i * 53) % bh) - skew * ((i * 37) % 100) / 100 + skew * 0.5;
      const xx = W - ((t * 2600 + i * 211) % (W + 400));
      ctx.lineWidth = 1 + (i % 3);
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + 80 + (i % 4) * 30, yy - 10); ctx.stroke();
    }
    // ネム立ち絵（'awake'）
    const ph = bh0 * 4.26;
    try { drawNemuPortrait(ctx, W * (port ? 0.7 : 0.74) + slide, cy + ph * 0.87, ph, c.expr, this.t); } catch { /* noop */ }
    ctx.restore();
    // 帯のふち
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, cy - bh / 2 + skew); ctx.lineTo(W, cy - bh / 2 - skew); ctx.moveTo(0, cy + bh / 2 + skew); ctx.lineTo(W, cy + bh / 2 - skew); ctx.stroke();
    // 文字
    const tx = W * (port ? 0.36 : 0.34) - slide * 0.5;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(Math.min(68, W * (port ? 0.095 : 0.06)), 900);
    outlined(ctx, c.text, tx, cy - 8, '#fffaf0', '#9b7fe0', 10);
    if (c.sub) { ctx.font = font(Math.min(22, W * (port ? 0.04 : 0.022)), 800); outlined(ctx, c.sub, tx, cy + 44, '#ffffff', 'rgba(120,90,200,0.9)', 6); }
    for (let i = 0; i < 6; i++) sparkle(ctx, tx - 220 + i * 90 + Math.sin(this.t * 3 + i) * 10, cy - 60 + (i % 2) * 120, 6 + (i % 3) * 3, '#fff6d8', 0.5 + 0.5 * Math.sin(this.t * 8 + i));
    ctx.restore();
    // 入りの瞬間の白いきらめき
    if (t < 0.12) { ctx.save(); ctx.fillStyle = `rgba(255,255,255,${0.35 * (1 - t / 0.12)})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  }

  // ---- HUD ---------------------------------------------------------------------
  drawHUD(ctx) {
    const g = this.game, W = this.W, H = this.H, p = g.player;
    if (!p) return;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // XP バー（画面上端）
    const xpR = clamp((g.stats.xp ?? 0) / (g.stats.xpNext || 1), 0, 1);
    const xx = 14, xy = 8, xw = W - 28, xh = 9;
    ctx.fillStyle = 'rgba(30,24,64,0.55)'; rr(ctx, xx, xy, xw, xh, xh / 2); ctx.fill();
    if (xpR > 0) {
      const gr = ctx.createLinearGradient(xx, 0, xx + xw, 0);
      gr.addColorStop(0, '#bfe3ff'); gr.addColorStop(0.5, '#cbb8f0'); gr.addColorStop(1, '#ffe9a8');
      ctx.fillStyle = gr; rr(ctx, xx, xy, Math.max(xh, xw * xpR), xh, xh / 2); ctx.fill();
      sparkle(ctx, xx + xw * xpR, xy + xh / 2, 7 + Math.sin(this.t * 5) * 1.5, '#fffaf0');
    }
    ctx.strokeStyle = 'rgba(220,210,255,0.4)'; ctx.lineWidth = 1; rr(ctx, xx, xy, xw, xh, xh / 2); ctx.stroke();

    this.drawLightPanel(ctx, p);
    this.drawTopRight(ctx);
    this.drawClockOrBoss(ctx);
    this.drawCombo(ctx);
    this.drawBuildIcons(ctx);
    this.drawTimeStop(ctx);
    this.drawBossBanner(ctx);
    if (g.state === 'playing') this.drawPauseButton(ctx);
    ctx.restore();

    if (g.state === 'playing' || g.state === 'paused') this.drawBubble(ctx);
    if (g.state === 'playing') this.drawCutIn(ctx);
  }

  drawLightPanel(ctx, p) {
    const x = this.portrait ? 10 : 14, y = this.portrait ? 22 : 24, w = this.portrait ? Math.min(250, this.W * 0.47) : 268, h = 76;
    const max = p.maxLight || 100;
    const ratio = clamp((this.lightShown ?? p.light ?? 0) / max, 0, 1);
    const low = ratio < 0.3;
    ctx.save();
    ctx.fillStyle = C.panel; rr(ctx, x, y, w, h, 22); ctx.fill();
    ctx.strokeStyle = C.panelLine; ctx.lineWidth = 1.5; ctx.stroke();
    // 星アイコン（満ち具合）
    const sx = x + 38, sy = y + 38, R = 25;
    const pulse = low ? 0.5 + 0.5 * Math.sin(this.t * 7) : 0;
    ctx.save();
    ctx.shadowColor = low ? '#ff9cbc' : '#fff1b8'; ctx.shadowBlur = 10 + ratio * 14 + pulse * 10;
    softStar(ctx, sx, sy, R, 'rgba(60,50,110,0.9)');
    ctx.restore();
    ctx.save();
    ctx.lineJoin = 'round';
    starPath(ctx, sx, sy, R, R * 0.5); ctx.clip();
    const fy = sy + R * 0.81 - ratio * R * 1.81;
    const fg = ctx.createLinearGradient(0, sy - R, 0, sy + R);
    fg.addColorStop(0, '#fffaf0'); fg.addColorStop(1, low ? '#ffb3c8' : '#ffe39a');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(sx - R, fy);
    for (let i = 0; i <= 10; i++) ctx.lineTo(sx - R + (i / 10) * R * 2, fy + Math.sin(this.t * 3 + i * 0.9) * 1.6);
    ctx.lineTo(sx + R, sy + R); ctx.lineTo(sx - R, sy + R); ctx.closePath(); ctx.fill();
    ctx.restore();
    softStar(ctx, sx, sy, R, null, '#fffaf0', 2);
    // ラベルとゲージ
    const bx = x + 76, bw = w - 92;
    ctx.font = font(12.5, 800); ctx.fillStyle = '#efe6ff'; ctx.textAlign = 'left';
    ctx.fillText('星明かり', bx, y + 22);
    ctx.textAlign = 'right'; ctx.font = font(12.5, 700); ctx.fillStyle = low ? '#ffc4d6' : '#fff6d8';
    ctx.fillText(`${Math.ceil(p.light ?? 0)} / ${Math.round(max)}`, bx + bw, y + 22);
    const gy = y + 29, gh = 11;
    ctx.fillStyle = 'rgba(20,16,48,0.7)'; rr(ctx, bx, gy, bw, gh, gh / 2); ctx.fill();
    if (ratio > 0) {
      const gg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      gg.addColorStop(0, low ? '#ff9cbc' : '#cbb8f0'); gg.addColorStop(1, low ? '#ffd0dc' : '#fff1b8');
      ctx.fillStyle = gg; rr(ctx, bx, gy, Math.max(gh, bw * ratio), gh, gh / 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; rr(ctx, bx + 3, gy + 2, Math.max(0, bw * ratio - 6), 3, 1.5); ctx.fill();
    }
    // 突進チャージ（まくら）
    const maxC = Math.max(1, Math.round(p.maxDashCharges ?? p.stats?.maxDashCharges ?? 3));
    const cur = clamp(p.dashCharges ?? maxC, 0, maxC);
    const py = y + 58;
    // チャージ切れで突進しようとした直後：空のまくらが赤く震える（足元の星と同じ合図）
    const fail = (p.dashFail ?? 0) > 0 ? clamp(p.dashFail / 0.45, 0, 1) : 0;
    const shx = fail ? Math.sin(this.t * 70) * 2.5 * fail : 0;
    for (let i = 0; i < maxC; i++) {
      const cx = bx + 13 + i * 30;
      const fill = i < Math.floor(cur) ? 1 : i === Math.floor(cur) ? clamp((cur % 1) || (p.chargeProgress ?? 0), 0, 0.999) : 0;
      this.drawPillow(ctx, cx + shx, py, 12, fill);
      if (fail && fill < 1) {
        ctx.strokeStyle = `rgba(255,143,174,${0.5 + 0.5 * fail})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(cx + shx, py, 15, 10.5, 0, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawPillow(ctx, x, y, s, fill) {
    ctx.save();
    const w = s * 2.1, h = s * 1.35;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(x - w / 2 + 3, y - h / 2);
      ctx.quadraticCurveTo(x, y - h / 2 + 3, x + w / 2 - 3, y - h / 2);
      ctx.quadraticCurveTo(x + w / 2 - 2, y, x + w / 2 - 3, y + h / 2);
      ctx.quadraticCurveTo(x, y + h / 2 - 3, x - w / 2 + 3, y + h / 2);
      ctx.quadraticCurveTo(x - w / 2 + 2, y, x - w / 2 + 3, y - h / 2);
      ctx.closePath();
    };
    path(); ctx.fillStyle = 'rgba(80,66,140,0.55)'; ctx.fill();
    if (fill > 0) {
      ctx.save(); path(); ctx.clip();
      ctx.fillStyle = fill >= 1 ? '#fbf7ff' : 'rgba(225,212,255,0.8)';
      ctx.fillRect(x - w / 2, y + h / 2 - h * fill, w, h * fill);
      if (fill >= 1) { ctx.fillStyle = '#f5d3e2'; ctx.beginPath(); ctx.arc(x, y + 1, 2.2, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
    path(); ctx.strokeStyle = fill >= 1 ? '#ffffff' : 'rgba(210,198,255,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
  }

  drawTopRight(ctx) {
    const g = this.game, W = this.W;
    const pb = this.pauseButtonRect();
    const w = this.portrait ? 150 : 168, h = 62, x = (pb ? pb.x - 8 : W - 14) - w, y = this.portrait ? 22 : 24;
    ctx.save();
    ctx.fillStyle = C.panel; rr(ctx, x, y, w, h, 22); ctx.fill();
    ctx.strokeStyle = C.panelLine; ctx.lineWidth = 1.5; ctx.stroke();
    // Lv バッジ
    const cx = x + 32, cy = y + h / 2;
    const fresh = this.newUp ? 1 - this.newUp.t / 2 : 0;
    ctx.save();
    ctx.shadowColor = '#fff1b8'; ctx.shadowBlur = 8 + fresh * 18;
    softStar(ctx, cx, cy, 24 + fresh * 4, '#e8dcff', '#ffffff', 2);
    ctx.restore();
    ctx.fillStyle = C.ink; ctx.textAlign = 'center';
    ctx.font = font(9, 800); ctx.fillText('Lv', cx, cy - 3);
    ctx.font = font(14, 900); ctx.fillText(String(g.stats.level), cx, cy + 12);
    // 撃破数
    ctx.textAlign = 'left';
    ctx.font = font(11.5, 700); ctx.fillStyle = '#d9ccff';
    ctx.fillText('はらった悪夢', x + 64, y + 24);
    ctx.font = font(22, 800); ctx.fillStyle = '#fbf7ff';
    ctx.fillText(String(g.stats.kills), x + 64, y + 49);
    ctx.restore();
  }

  drawClockOrBoss(ctx) {
    const g = this.game, W = this.W;
    const boss = this.findBoss();
    ctx.save();
    ctx.textAlign = 'center';
    if (boss) {
      const bw = this.portrait ? W * 0.72 : Math.min(560, W * 0.46), bx = W / 2 - bw / 2 + (this.portrait ? 12 : 0), by = this.portrait ? 128 : 46, bh = 16;
      const r = clamp(boss.hp / (boss.maxHp || 1), 0, 1);
      ctx.font = font(15, 800);
      outlined(ctx, '夜喰い月', W / 2, by - 8, '#ffe0ea', 'rgba(40,20,60,0.9)', 5);
      ctx.fillStyle = 'rgba(30,18,50,0.8)'; rr(ctx, bx - 3, by - 3, bw + 6, bh + 6, (bh + 6) / 2); ctx.fill();
      const gr = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      gr.addColorStop(0, '#6b4a9c'); gr.addColorStop(1, '#ff8fb0');
      ctx.fillStyle = gr; if (r > 0) { rr(ctx, bx, by, Math.max(bh, bw * r), bh, bh / 2); ctx.fill(); }
      ctx.strokeStyle = 'rgba(255,200,220,0.6)'; ctx.lineWidth = 1.5; rr(ctx, bx - 3, by - 3, bw + 6, bh + 6, (bh + 6) / 2); ctx.stroke();
      // 泣き顔の月アイコン
      const mx = bx - 22, my = by + bh / 2;
      ctx.fillStyle = '#2a1f3d'; ctx.beginPath(); ctx.arc(mx, my, 14, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ff6b8a'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ff6b8a'; ctx.beginPath(); ctx.arc(mx - 5, my - 2, 2, 0, TAU); ctx.arc(mx + 5, my - 2, 2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9fd4ff'; ctx.beginPath(); ctx.ellipse(mx - 5, my + 5, 1.4, 3, 0, 0, TAU); ctx.fill();
      ctx.font = font(12, 700); ctx.fillStyle = '#ffe9f0';
      ctx.fillText('夜明けはもうすぐ…', W / 2, by + bh + 22);
    } else {
      const remain = BOSS_TIME - (g.time ?? 0);
      const w = 200, x = W / 2 - w / 2, y = this.portrait ? 106 : 22, h = 50;
      ctx.fillStyle = C.panel; rr(ctx, x, y, w, h, 22); ctx.fill();
      ctx.strokeStyle = C.panelLine; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = font(11, 700); ctx.fillStyle = '#d9ccff';
      ctx.fillText('夜明けまで', W / 2, y + 17);
      ctx.font = font(20, 800); ctx.fillStyle = '#fbf7ff';
      ctx.fillText(remain > 0 ? `${fmt(remain)}` : 'もうすぐ…', W / 2, y + 39);
      // 月→太陽の道のり
      const pr = clamp((g.time ?? 0) / BOSS_TIME, 0, 1);
      const tx0 = x + 22, tx1 = x + w - 22, ty = y + h + 7;
      ctx.strokeStyle = 'rgba(214,200,255,0.35)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx0, ty); ctx.lineTo(tx1, ty); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,233,168,0.8)';
      ctx.beginPath(); ctx.moveTo(tx0, ty); ctx.lineTo(tx0 + (tx1 - tx0) * pr, ty); ctx.stroke();
      const mx = tx0 + (tx1 - tx0) * pr;
      ctx.fillStyle = '#fff3c8'; ctx.beginPath(); ctx.arc(mx, ty, 5, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(40,32,80,1)'; ctx.beginPath(); ctx.arc(mx + 2.5, ty - 1.5, 4.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd9a0'; ctx.beginPath(); ctx.arc(tx1 + 9, ty, 3.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  drawCombo(ctx) {
    const g = this.game, c = g.combo;
    if (!c || c.count < 2) return;
    const W = this.W, H = this.H;
    const a = clamp(c.timer / 0.6, 0.25, 1);
    const x = W - (this.portrait ? 22 : 34), y = H * (this.portrait ? 0.3 : 0.34);
    const pop = (this.portrait ? 0.85 : 1) * (1 + this.comboPop * 0.3);
    const heat = clamp(c.count / 100, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.save();
    ctx.translate(x, y); ctx.scale(pop, pop);
    ctx.font = font(52, 900);
    const fill = heat > 0.5 ? '#ffe9a8' : heat > 0.2 ? '#ffe0f0' : '#fbf7ff';
    ctx.shadowColor = heat > 0.5 ? '#ffd98a' : '#cbb8f0'; ctx.shadowBlur = 16;
    outlined(ctx, String(c.count), 0, 0, fill, 'rgba(110,84,190,0.85)', 8);
    ctx.restore();
    ctx.font = font(15, 800);
    outlined(ctx, 'COMBO', x, y + 22, '#e8dcff', 'rgba(60,40,120,0.8)', 4);
    if ((c.mult ?? 1) > 1) {
      ctx.font = font(18, 900);
      outlined(ctx, `×${(c.mult).toFixed(1)}`, x, y + 46, '#fff1b8', 'rgba(110,84,190,0.85)', 5);
    }
    // 残り時間
    const tw = 90, tr = clamp(c.timer / 2, 0, 1);
    ctx.fillStyle = 'rgba(30,24,64,0.6)'; rr(ctx, x - tw, y + 56, tw, 5, 2.5); ctx.fill();
    ctx.fillStyle = '#cbb8f0'; rr(ctx, x - tw * tr, y + 56, tw * tr, 5, 2.5); ctx.fill();
    ctx.restore();
  }

  drawBuildIcons(ctx) {
    const list = this.buildList();
    if (!list.length) return;
    const W = this.W, H = this.H;
    const port = this.portrait;
    const R = port ? 10 : 13, gap = 6, perRow = Math.max(4, Math.floor((W * 0.36) / (R * 2 + gap)));
    // 縦長：右端の縦一列（コンボの下〜画面 62% まで）。下部の親指エリアは空ける
    const colTop = H * 0.3 + 92, step = R * 2 + 14, perCol = Math.max(3, Math.floor((H * 0.62 - colTop) / step));
    ctx.save();
    list.forEach(({ u, lv }, i) => {
      let x, y;
      if (port) {
        const col = Math.floor(i / perCol), row = i % perCol;
        x = W - 14 - R - col * (R * 2 + 8); y = colTop + row * step;
      } else {
        const row = Math.floor(i / perRow), col = i % perRow;
        x = W - 20 - R - col * (R * 2 + gap); y = H - 20 - R - row * (R * 2 + gap + 6);
      }
      const fresh = this.newUp && this.newUp.id === u.id ? 1 - this.newUp.t / 2 : 0;
      drawUpgradeIcon(ctx, u, x, y, R * (1 + fresh * 0.35), this.t, { glow: fresh > 0 });
      if (u.rarity !== 'evolution' && u.maxLevel > 1) {
        ctx.font = font(9.5, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const lvTxt = lv >= u.maxLevel ? 'MAX' : String(lv);
        ctx.fillStyle = lv >= u.maxLevel ? '#ffe9a8' : '#fbf7ff';
        rr(ctx, x - 11, y + R - 3, 22, 11, 5.5); ctx.fillStyle = lv >= u.maxLevel ? 'rgba(150,110,40,0.9)' : 'rgba(70,56,130,0.9)'; ctx.fill();
        ctx.fillStyle = lv >= u.maxLevel ? '#ffe9a8' : '#fbf7ff';
        ctx.fillText(lvTxt, x, y + R + 2.5);
      }
    });
    ctx.restore();
  }

  buildList() {
    const levels = this.game.upgradeLevels || {};
    const out = [];
    for (const [id, lv] of Object.entries(levels)) {
      const u = getUpgrade(id);
      if (!u || u.rarity === 'fallback' || !lv) continue;
      out.push({ u, lv });
    }
    out.sort((a, b) => (b.u.rarity === 'evolution') - (a.u.rarity === 'evolution'));
    return out;
  }

  drawTimeStop(ctx) {
    if (this.stopA < 0.02) return;
    const W = this.W, H = this.H, a = this.stopA;
    const text = '時間がとまってる';
    ctx.save();
    ctx.globalAlpha = a * 0.9;
    ctx.font = font(15, 700);
    const tw = ctx.measureText(text).width + 70;
    const x = W / 2, y = this.portrait ? H * 0.62 : H - 40;
    ctx.fillStyle = 'rgba(28,22,64,0.5)'; rr(ctx, x - tw / 2, y - 16, tw, 32, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#e8dcff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 14, y + 1);
    // ふわふわのぼる zzz
    for (let i = 0; i < 3; i++) {
      const k = (this.t * 0.6 + i / 3) % 1;
      ctx.globalAlpha = a * Math.sin(k * Math.PI) * 0.9;
      ctx.font = font(10 + i * 3 + k * 4, 800);
      ctx.fillStyle = '#cbb8f0';
      ctx.fillText('z', x - tw / 2 + 20 + i * 7 + Math.sin(k * 6) * 2, y + 6 - k * 22 - i * 3);
    }
    ctx.restore();
  }

  drawBossBanner(ctx) {
    if (this.bossBanner <= 0) return;
    const W = this.W, H = this.H, t = 3.2 - this.bossBanner;
    const a = clamp(t / 0.4, 0, 1) * clamp(this.bossBanner / 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    const y = H * 0.26;
    const gr = ctx.createLinearGradient(0, 0, W, 0);
    gr.addColorStop(0, 'rgba(42,31,61,0)'); gr.addColorStop(0.5, 'rgba(42,31,61,0.75)'); gr.addColorStop(1, 'rgba(42,31,61,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, y - 40, W, 80);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(34, 900);
    outlined(ctx, '夜喰い月が のぼってきた…', W / 2, y - 4, '#ffe0ea', 'rgba(90,30,70,0.9)', 7);
    ctx.font = font(14, 700); ctx.fillStyle = '#ffc4d6';
    ctx.fillText('たおせば、夜明け。', W / 2, y + 26);
    ctx.restore();
  }

  // ---- 背景（タイトル） ----------------------------------------------------
  drawNightSky(ctx, alpha = 1) {
    const W = this.W, H = this.H;
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b0a1f'); g.addColorStop(0.55, '#1a1640'); g.addColorStop(1, '#3a2d6e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 月
    const mx = W * 0.12, my = H * 0.16, mr = Math.min(W, H) * 0.07;
    const mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 4);
    mg.addColorStop(0, 'rgba(255,246,216,0.25)'); mg.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    ctx.fillStyle = '#16133a';
    ctx.beginPath(); ctx.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.9, 0, TAU); ctx.fill();
    // 星
    for (const s of this.stars) {
      const tw = 0.45 + 0.55 * Math.sin(this.t * s.sp + s.p);
      ctx.globalAlpha = alpha * (0.3 + tw * 0.7);
      if (s.s > 2) sparkle(ctx, s.x * W, s.y * H, s.s * 2.2, '#fff6d8');
      else { ctx.fillStyle = s.s > 1.2 ? '#fff6d8' : '#bfe3ff'; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.s * 0.8, 0, TAU); ctx.fill(); }
    }
    // 雲海
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = `rgba(${190 - i * 20},${170 - i * 15},${240 - i * 10},${0.08 + i * 0.05})`;
      ctx.beginPath();
      const base = H * (0.82 + i * 0.06);
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 60; x += 60) ctx.lineTo(x, base + Math.sin(x * 0.012 + i * 2 + this.t * 0.3) * 14 - Math.abs(Math.sin(x * 0.006 + i)) * 30);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  drawDust(ctx) {
    const W = this.W, H = this.H;
    ctx.save();
    for (const d of this.dust) {
      const x = (d.x + Math.sin(d.sway * 0.7) * 0.012) * W, y = d.y * H;
      const tw = 0.5 + 0.5 * Math.sin(d.sway * 3);
      ctx.globalAlpha = 0.35 + tw * 0.6;
      if (d.s > 3.5) sparkle(ctx, x, y, d.s * 1.6, d.c);
      else { ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(x, y, d.s * 0.6, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
  }

  drawTitle(ctx) {
    const W = this.W, H = this.H, t = this.t;
    this.drawNightSky(ctx);
    // ネム立ち絵
    const port = this.portrait, tch = this.touch || port;
    const ph = port ? H * 0.64 : H * 0.85, px = port ? W * 0.5 : W * 0.73, py = (port ? H * 0.8 : H * 0.98) + Math.sin(t * 1.2) * 4;
    ctx.save();
    const glow = ctx.createRadialGradient(px, py - ph * 0.55, 10, px, py - ph * 0.55, ph * 0.6);
    glow.addColorStop(0, 'rgba(203,184,240,0.35)'); glow.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = glow; ctx.fillRect(px - ph, py - ph * 1.2, ph * 2, ph * 1.3);
    try { drawNemuPortrait(ctx, px, py, ph, 'sleepy', t); } catch { /* noop */ }
    ctx.restore();
    this.drawDust(ctx);

    // 題字
    if (port) {
      // 下部（説明・ボタン）の読みやすさのため、ふんわり暗く
      const sh = ctx.createLinearGradient(0, H * 0.55, 0, H);
      sh.addColorStop(0, 'rgba(11,10,31,0)'); sh.addColorStop(0.35, 'rgba(11,10,31,0.55)'); sh.addColorStop(1, 'rgba(11,10,31,0.7)');
      ctx.fillStyle = sh; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    }
    const cx = port ? W / 2 : Math.min(W * 0.34, W - ph * 0.45 - 260);
    const big = port ? Math.min(W * 0.15, 104) : Math.min(W * 0.075, H * 0.14, 104);
    const ly = port ? H * 0.045 + big * 0.75 : H * 0.3;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const bob = Math.sin(t * 1.5) * 3;
    // ネムと（小さめ、少し傾けて）
    ctx.save();
    ctx.translate(cx - big * 1.35, ly - big * 0.78 + bob);
    ctx.rotate(-0.08);
    ctx.font = font(big * 0.55, 900);
    this.logoText(ctx, 'ネムと', 0, 0, big * 0.55);
    ctx.restore();
    // 星屑の夜
    ctx.font = font(big, 900);
    this.logoText(ctx, '星屑の夜', cx, ly + bob * 0.6, big);
    // 飾りの星
    const tw = ctx.measureText('星屑の夜').width;
    softStar(ctx, cx + tw / 2 + big * 0.25, ly - big * 0.45 + bob, big * 0.2, '#fff1b8', '#ffffff', 3);
    for (let i = 0; i < 5; i++) sparkle(ctx, cx - tw / 2 + (tw / 4) * i, ly + big * 0.66 + Math.sin(t * 2 + i) * 4, 4 + (i % 2) * 3, '#fff6d8', 0.5 + 0.5 * Math.sin(t * 3 + i * 1.3));
    ctx.font = font(Math.max(12, big * 0.17), 700);
    ctx.fillStyle = 'rgba(232,220,255,0.85)';
    ctx.fillText('— Nemu and the Stardust Night —', cx, ly + big * 0.95);
    ctx.restore();

    // 操作説明
    const rows = [
      ['star', 'ネムが動いているあいだだけ、時間が流れるよ'],
      tch ? ['feather', 'ドラッグで おさんぽ（時間が流れる）'] : ['feather', 'WASD / 矢印キーで おさんぽ'],
      tch ? ['pillow', 'タップした場所へ ぎゅっと突進'] : ['pillow', 'クリック / Space で ぎゅっと突進'],
      ['sparkle', '星のかけらで ゆめがどんどん強くなる'],
    ];
    const pw = port ? Math.min(460, W * 0.9) : Math.min(460, W * 0.42), rowH = 30, ph2 = rows.length * rowH + 20;
    const px2 = cx - pw / 2, py2 = port ? H * 0.68 : H * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,64,0.5)'; rr(ctx, px2, py2, pw, ph2, 24); ctx.fill();
    ctx.strokeStyle = 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    rows.forEach(([icon, text], i) => {
      const yy = py2 + 10 + rowH * i + rowH / 2;
      drawUpgradeIcon(ctx, { icon, color: i === 0 ? '#fff1b8' : '#e2d4ff', rarity: 'common' }, px2 + 26, yy, 10.5, t);
      ctx.font = font(i === 0 ? 15 : 14, i === 0 ? 800 : 700);
      ctx.fillStyle = i === 0 ? '#fff6d8' : '#ece4ff';
      ctx.fillText(text, px2 + 46, yy + 1);
    });
    ctx.restore();

    // これまでのきろく（コンパクト）
    const sv = loadSave();
    if (sv.runs > 0) {
      const segs = [`${fmt(sv.bestTime)}`, `${sv.bestKills}体`, `${sv.bestCombo}コンボ`];
      if (sv.victories > 0) segs.push(`夜明け ${sv.victories}回`);
      const text = segs.join('  ・  ');
      ctx.save();
      ctx.font = font(13, 800);
      const lw = ctx.measureText('きろく').width, tw2 = ctx.measureText(text).width;
      const rw = Math.min(pw, lw + tw2 + 48), rh = 26, ry = py2 - (port ? 22 : 20) - rh / 2;
      ctx.fillStyle = 'rgba(28,22,64,0.6)'; rr(ctx, cx - rw / 2, ry, rw, rh, 13); ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,138,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const x0 = cx - (lw + tw2 + 16) / 2;
      ctx.fillStyle = C.gold; ctx.fillText('きろく', x0, ry + rh / 2 + 1);
      ctx.fillStyle = '#ece4ff'; ctx.fillText(text, x0 + lw + 16, ry + rh / 2 + 1, rw - lw - 40);
      ctx.restore();
    }

    // はじめる
    const by = py2 + ph2 + (port ? 46 : 40);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    const mx = input.mouse.x, my = input.mouse.y;
    ctx.save();
    ctx.font = font(20, 800);
    const label = tch ? 'タップしてはじめる' : 'クリックしてはじめる';
    const bw = ctx.measureText(label).width + 70;
    this.titleBtns.start = { x: cx - bw / 2, y: by - 24, w: bw, h: 48 };
    ctx.shadowColor = 'rgba(255,233,168,0.8)'; ctx.shadowBlur = 10 + pulse * 16;
    const bg = ctx.createLinearGradient(0, by - 24, 0, by + 24);
    bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#e8dcff');
    ctx.fillStyle = bg; rr(ctx, cx - bw / 2, by - 24, bw, 48, 24); ctx.fill();
    ctx.shadowBlur = 0;
    if (this.kbNav && this.titleFocus === 0) { ctx.strokeStyle = C.gold; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, by + 1);
    sparkle(ctx, cx - bw / 2 + 22, by, 6 + pulse * 2, '#c9a8ff');
    sparkle(ctx, cx + bw / 2 - 22, by, 6 + (1 - pulse) * 2, '#c9a8ff');
    ctx.restore();

    // おもいで・おと
    const muted = !!this.game.audio?.muted;
    const nUn = MEMORIES.filter((m) => sv.unlocked[m.id]).length;
    const sh2 = 40, sy = by + 34 + 12;
    ctx.save();
    ctx.font = font(15, 800);
    const lg = `おもいで ${nUn}/${MEMORIES.length}`, ls = muted ? 'おと：オフ' : 'おと：オン';
    const wg = ctx.measureText(lg).width + 56, ws = ctx.measureText(ls).width + 56, gap = 14;
    const gx = cx - (wg + gap + ws) / 2, sx2 = gx + wg + gap;
    this.titleBtns.gallery = { x: gx, y: sy, w: wg, h: sh2 };
    this.titleBtns.sound = { x: sx2, y: sy, w: ws, h: sh2 };
    const hov = (r) => !tch && hit(r, mx, my);
    this.drawPill(ctx, this.titleBtns.gallery, lg, { focus: (this.kbNav && this.titleFocus === 1) || hov(this.titleBtns.gallery), dot: hasUnseen() });
    drawUpgradeIcon(ctx, { icon: 'heart', color: '#ffd6e4', rarity: 'common' }, gx + 22, sy + sh2 / 2, 9.5, t);
    this.drawPill(ctx, this.titleBtns.sound, ls, { focus: (this.kbNav && this.titleFocus === 2) || hov(this.titleBtns.sound), dim: muted });
    drawSpeaker(ctx, sx2 + 22, sy + sh2 / 2, 9, muted);
    ctx.restore();

    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center';
    ctx.fillText(tch ? '右上の ‖ で ひとやすみできるよ' : 'P / Esc：ひとやすみ　　M：おと　　G：おもいで　　←→：えらぶ', cx, Math.min(H - 14, sy + sh2 + 24));
    ctx.restore();
    // クレジット（AI生成の明記）
    ctx.save();
    ctx.font = font(10, 600); ctx.fillStyle = 'rgba(214,200,255,0.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('このゲームの絵・プログラム・音はAIで生成しています　MIT License', W / 2, H - 3);
    ctx.restore();
  }

  /** 小さめのボタン（タイトル・おもいで・結果画面） */
  drawPill(ctx, r, label, o = {}) {
    ctx.save();
    ctx.fillStyle = o.light ? 'rgba(255,252,255,0.78)' : (o.focus ? 'rgba(70,56,140,0.85)' : 'rgba(28,22,64,0.72)');
    rr(ctx, r.x, r.y, r.w, r.h, r.h / 2); ctx.fill();
    ctx.strokeStyle = o.focus ? C.gold : (o.light ? 'rgba(185,162,238,0.7)' : 'rgba(214,200,255,0.55)');
    ctx.lineWidth = o.focus ? 2.5 : 1.5; ctx.stroke();
    ctx.font = font(o.size || 15, 800);
    ctx.fillStyle = o.light ? C.ink : (o.dim ? '#a99cc8' : '#f4eeff');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const off = o.noIcon ? 0 : 12;
    ctx.fillText(label, r.x + r.w / 2 + off, r.y + r.h / 2 + 1);
    if (o.dot) {
      ctx.fillStyle = '#ff8fb0'; ctx.beginPath(); ctx.arc(r.x + r.w - 8, r.y + 6, 5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
  }

  /** タイトルの入力。'start' | 'gallery' | 'sound' | null */
  titleAction(inp) {
    const m = inp.mouse, B = this.titleBtns, order = ['start', 'gallery', 'sound'];
    if (inp.wasPressed('ArrowRight', 'ArrowDown')) { this.titleFocus = (this.titleFocus + 1) % 3; this.kbNav = true; }
    if (inp.wasPressed('ArrowLeft', 'ArrowUp')) { this.titleFocus = (this.titleFocus + 2) % 3; this.kbNav = true; }
    if (inp.wasPressed('KeyG')) return 'gallery';
    if (inp.wasPressed('Enter', 'Space')) return order[this.titleFocus];
    if (m.clicked) {
      this.kbNav = false;
      if (hit(B.gallery, m.x, m.y, 8)) return 'gallery';
      if (hit(B.sound, m.x, m.y, 8)) return 'sound';
      return 'start'; // ほかの場所はどこでも「はじめる」
    }
    return null;
  }

  // ---- おもいで（ギャラリー） ----------------------------------------------
  openGallery() {
    const d = loadSave();
    let i = MEMORIES.findIndex((mm) => d.unlocked[mm.id] && !d.seen[mm.id]);
    if (i < 0) i = this.gal.sel || 0;
    this.selectMemory(i);
    this.gal.t = 0;
  }
  selectMemory(i) {
    const n = MEMORIES.length;
    i = ((i % n) + n) % n;
    if (i !== this.gal.sel) this.gal.selT = 0;
    this.gal.sel = i;
    this.gal.wasNew = !!(loadSave().unlocked[MEMORIES[i].id] && !loadSave().seen[MEMORIES[i].id]) || (this.gal.wasNewId === MEMORIES[i].id);
    if (this.gal.wasNew) this.gal.wasNewId = MEMORIES[i].id;
    markSeen(MEMORIES[i].id);
  }

  /** おもいでの入力。'back' | null */
  galleryAction(inp) {
    const m = inp.mouse, G = this.gal, cols = G.cols || 4, n = MEMORIES.length;
    if (inp.wasPressed('Escape', 'Backspace', 'KeyG', 'KeyQ')) return 'back';
    if (inp.wasPressed('ArrowRight', 'KeyD')) this.selectMemory(G.sel + 1);
    if (inp.wasPressed('ArrowLeft', 'KeyA')) this.selectMemory(G.sel - 1);
    if (inp.wasPressed('ArrowDown', 'KeyS')) this.selectMemory(Math.min(n - 1, G.sel + cols));
    if (inp.wasPressed('ArrowUp', 'KeyW')) this.selectMemory(Math.max(0, G.sel - cols));
    if (m.clicked) {
      if (hit(G.back, m.x, m.y, 8)) return 'back';
      G.rects.forEach((r, i) => { if (hit(r, m.x, m.y, 4)) this.selectMemory(i); });
    }
    return null;
  }

  /** 立ち絵を静止画で offscreen に描いてキャッシュ（mode: 'bust' 顔まわり / 'full' 全身）。locked はシルエット */
  portraitImage(id, w, h, mode, locked) {
    if (typeof document === 'undefined') return null;
    const dpr = this.game.dpr || 1;
    const key = `${id}|${mode}|${locked ? 1 : 0}|${Math.round(w)}x${Math.round(h)}|${dpr.toFixed(2)}|${Object.keys(portraitArt?.expressions || {}).length}`;
    let cv = this.thumbCache.get(key);
    if (cv) return cv;
    if (this.thumbCache.size > 40) this.thumbCache.clear();
    cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w * dpr)); cv.height = Math.max(1, Math.ceil(h * dpr));
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    try {
      if (mode === 'bust') { const hp = h * 2.7; drawNemuPortrait(c, w / 2, h * 0.5 + hp * 0.89, hp, id, 0.3); }
      else drawNemuPortrait(c, w / 2, h, h, id, 0.3);
    } catch { /* noop */ }
    if (locked) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-in';
      const g = c.createLinearGradient(0, 0, 0, cv.height);
      g.addColorStop(0, '#4a3f86'); g.addColorStop(1, '#1d1842');
      c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
    }
    this.thumbCache.set(key, cv);
    return cv;
  }

  drawGallery(ctx) {
    const W = this.W, H = this.H, t = this.t, G = this.gal;
    const d = loadSave();
    const n = MEMORIES.length, mem = MEMORIES[G.sel], un = !!d.unlocked[mem.id];
    const nUn = MEMORIES.filter((m) => d.unlocked[m.id]).length;
    const port = this.portrait, tch = this.touch || port;
    this.drawNightSky(ctx);

    // レイアウト
    let L;
    if (port) {
      const ph = H * 0.5, feet = H * 0.6;
      const gw = W - 40, cols = 4, gap = 10, cw = (gw - gap * (cols - 1)) / cols, ch = Math.min(cw * 1.12, (H - (feet + 140) - 70) / 2 - gap);
      L = { px: W / 2, feet, ph, hx: W / 2, hy: 62, capX: 20, capY: feet + 10, capW: gw, capH: 118, gx: 20, gy: feet + 142, cols, gap, cw, ch, hintY: H - 18 };
    } else {
      const colW = Math.min(640, W * 0.52), colX = W - colW - Math.max(24, W * 0.04);
      const cols = 4, gap = 12, cw = (colW - gap * (cols - 1)) / cols, ch = Math.min(cw * 1.12, (H * 0.6 - 20) / 2);
      const gy = H * 0.17;
      L = { px: Math.max(colX * 0.5, H * 0.3), feet: H * 1.0, ph: H * 0.92, hx: colX + colW / 2, hy: H * 0.085, capX: colX, capY: gy + ch * 2 + gap + 16, capW: colW, capH: 118,
        gx: colX, gy, cols, gap, cw, ch, hintY: H - 18 };
    }
    G.cols = L.cols;

    // 大きな立ち絵（選択中）
    const k = easeOutCubic(G.selT / 0.35);
    ctx.save();
    const glow = ctx.createRadialGradient(L.px, L.feet - L.ph * 0.6, 10, L.px, L.feet - L.ph * 0.6, L.ph * 0.6);
    glow.addColorStop(0, un ? 'rgba(203,184,240,0.35)' : 'rgba(120,100,200,0.18)'); glow.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = glow; ctx.fillRect(L.px - L.ph, L.feet - L.ph * 1.2, L.ph * 2, L.ph * 1.3);
    ctx.globalAlpha = k;
    const fy = L.feet + (1 - k) * 14;
    if (un) {
      try { drawNemuPortrait(ctx, L.px, fy, L.ph, mem.id, t); } catch { /* noop */ }
    } else {
      const fw = L.ph * 0.7, img = this.portraitImage(mem.id, fw, L.ph, 'full', true);
      if (img) { ctx.globalAlpha = k * 0.85; ctx.drawImage(img, L.px - fw / 2, fy - L.ph, fw, L.ph); }
      ctx.globalAlpha = k;
      ctx.font = font(Math.min(120, L.ph * 0.16), 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      outlined(ctx, '？', L.px, fy - L.ph * 0.6 + Math.sin(t * 2) * 6, 'rgba(236,228,255,0.85)', 'rgba(40,30,90,0.8)', 6);
    }
    ctx.restore();
    this.drawDust(ctx);
    if (port) {
      const sh = ctx.createLinearGradient(0, L.feet - 60, 0, H);
      sh.addColorStop(0, 'rgba(11,10,31,0)'); sh.addColorStop(0.25, 'rgba(11,10,31,0.6)'); sh.addColorStop(1, 'rgba(11,10,31,0.75)');
      ctx.fillStyle = sh; ctx.fillRect(0, L.feet - 60, W, H - L.feet + 60);
    }

    // 見出し
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(40, 900);
    this.logoText(ctx, 'おもいで', L.hx, L.hy, 40);
    ctx.font = font(13, 800); ctx.fillStyle = '#cbb8f0';
    ctx.fillText(`ネムの表情  ${nUn} / ${n}`, L.hx, L.hy + 36);
    ctx.restore();

    // もどる
    ctx.save();
    ctx.font = font(15, 800);
    const bw = ctx.measureText('もどる').width + 50;
    G.back = { x: 16, y: 16, w: bw, h: 42 };
    this.drawPill(ctx, G.back, 'もどる', { focus: !tch && hit(G.back, input.mouse.x, input.mouse.y) });
    ctx.fillStyle = '#f4eeff'; ctx.beginPath();
    ctx.moveTo(16 + 26, 16 + 13); ctx.lineTo(16 + 17, 16 + 21); ctx.lineTo(16 + 26, 16 + 29); ctx.lineWidth = 3; ctx.strokeStyle = '#f4eeff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();

    // 説明パネル
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,64,0.72)'; rr(ctx, L.capX, L.capY, L.capW, L.capH, 20); ctx.fill();
    ctx.strokeStyle = un ? 'rgba(255,217,138,0.45)' : 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tx = L.capX + 22;
    ctx.font = font(20, 900); ctx.fillStyle = un ? '#fff6d8' : '#a99cc8';
    const title = un ? `『${mem.title}』` : '『？？？』';
    ctx.fillText(title, tx - 8, L.capY + 26);
    if (un && G.wasNew) {
      const tw = ctx.measureText(title).width;
      ctx.font = font(11, 900); ctx.fillStyle = '#ff8fb0'; ctx.fillText('NEW', tx + tw, L.capY + 25);
    }
    ctx.font = font(12.5, 800); ctx.fillStyle = un ? '#bfe3ff' : C.gold;
    ctx.fillText((un ? '解放ずみ：' : '解放条件：') + mem.cond, tx, L.capY + 52, L.capW - 44);
    ctx.font = font(15, 700); ctx.fillStyle = un ? '#ece4ff' : 'rgba(214,200,255,0.55)';
    const quote = un ? `「${mem.line}」` : '「……」';
    wrapText(ctx, quote, L.capW - 44).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, tx, L.capY + 80 + i * 22));
    ctx.restore();

    // サムネイル
    G.rects = [];
    MEMORIES.forEach((m, i) => {
      const col = i % L.cols, row = Math.floor(i / L.cols);
      const x = L.gx + col * (L.cw + L.gap), y = L.gy + row * (L.ch + L.gap);
      const r = { x, y, w: L.cw, h: L.ch };
      G.rects.push(r);
      const u = !!d.unlocked[m.id], sel = i === G.sel;
      const hov = !tch && hit(r, input.mouse.x, input.mouse.y);
      ctx.save();
      if (sel) { ctx.shadowColor = 'rgba(255,217,138,0.7)'; ctx.shadowBlur = 16; }
      const bg = ctx.createLinearGradient(0, y, 0, y + L.ch);
      bg.addColorStop(0, u ? 'rgba(70,58,140,0.85)' : 'rgba(30,24,66,0.85)'); bg.addColorStop(1, u ? 'rgba(40,32,90,0.9)' : 'rgba(18,14,44,0.9)');
      ctx.fillStyle = bg; rr(ctx, x, y, L.cw, L.ch, 14); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.save();
      rr(ctx, x, y, L.cw, L.ch, 14); ctx.clip();
      const img = this.portraitImage(m.id, L.cw, L.ch, 'bust', !u);
      if (img) { ctx.globalAlpha = u ? 1 : 0.8; ctx.drawImage(img, x, y, L.cw, L.ch); ctx.globalAlpha = 1; }
      if (!u) {
        ctx.font = font(L.cw * 0.3, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(236,228,255,0.75)'; ctx.fillText('？', x + L.cw / 2, y + L.ch * 0.42);
      }
      // 名前帯
      const lg = ctx.createLinearGradient(0, y + L.ch - 30, 0, y + L.ch);
      lg.addColorStop(0, 'rgba(16,12,40,0)'); lg.addColorStop(1, 'rgba(16,12,40,0.85)');
      ctx.fillStyle = lg; ctx.fillRect(x, y + L.ch - 30, L.cw, 30);
      ctx.font = font(12, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = u ? '#fbf7ff' : '#8f84b8';
      ctx.fillText(u ? m.title : '？？？', x + L.cw / 2, y + L.ch - 12, L.cw - 10);
      ctx.restore();
      rr(ctx, x, y, L.cw, L.ch, 14);
      ctx.strokeStyle = sel ? C.gold : hov ? 'rgba(255,246,216,0.8)' : 'rgba(214,200,255,0.35)';
      ctx.lineWidth = sel ? 2.5 : 1.2; ctx.stroke();
      if (u && !d.seen[m.id]) {
        ctx.fillStyle = '#ff8fb0'; rr(ctx, x + L.cw - 40, y + 6, 34, 16, 8); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = font(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('NEW', x + L.cw - 23, y + 14.5);
      }
      ctx.restore();
    });

    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hint = tch ? 'タップで えらぶ' : 'クリック / 矢印キーで えらぶ　　Esc：もどる';
    ctx.fillText(hint, port ? W / 2 : L.capX + L.capW / 2, L.hintY);
    ctx.restore();
  }

  logoText(ctx, text, x, y, size) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(203,184,240,0.9)'; ctx.shadowBlur = size * 0.35;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = size * 0.2; ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#b9a2ee'; ctx.lineWidth = size * 0.1; ctx.strokeText(text, x, y);
    const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
    g.addColorStop(0, '#fffdf5'); g.addColorStop(0.5, '#ffe6f2'); g.addColorStop(1, '#d6c4ff');
    ctx.fillStyle = g; ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ---- レベルアップ ----------------------------------------------------------
  drawLevelUp(ctx) {
    const g = this.game, W = this.W, H = this.H, t = this.lvl.t;
    const ups = g.pendingUpgrades || [];
    ctx.save();
    const a = clamp(t / 0.25, 0, 1);
    ctx.fillStyle = `rgba(18,12,44,${0.6 * a})`; ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W / 2, H * 0.5, 10, W / 2, H * 0.5, Math.max(W, H) * 0.6);
    rg.addColorStop(0, `rgba(203,184,240,${0.18 * a})`); rg.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    if (this.portrait) { this.drawLevelUpPortrait(ctx, ups, t, a); ctx.restore(); return; }

    const wide = W >= 980;
    // ネムのカットイン（左端）
    const ph = H * (wide ? 0.8 : 0.6);
    const nk = easeOutCubic((t - 0.05) / 0.4);
    const nx = (wide ? W * 0.13 : W * 0.12) - (1 - nk) * W * 0.3;
    ctx.save();
    ctx.globalAlpha = wide ? nk : nk * 0.45;
    try { drawNemuPortrait(ctx, nx, H + ph * 0.04, ph, this.lvl.expr, this.t); } catch { /* noop */ }
    ctx.restore();

    // カード領域
    const left = wide ? W * 0.27 : 16, right = W - 16;
    const areaW = right - left;
    const gap = Math.min(26, areaW * 0.025);
    const cw = Math.min(262, (areaW - gap * 2) / 3), ch = Math.min(340, H * 0.56);
    const total = cw * ups.length + gap * (ups.length - 1);
    const x0 = left + (areaW - total) / 2;
    const cy = Math.max(H * 0.2 + 40, H * 0.55 - ch / 2);
    const mid = x0 + total / 2;

    // 見出し
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hk = easeOutBack(t / 0.4);
    ctx.save();
    ctx.translate(mid, cy - 62); ctx.scale(hk, hk);
    ctx.font = font(Math.min(40, W * 0.04), 900);
    this.logoText(ctx, 'レベルアップ！', 0, 0, Math.min(40, W * 0.04));
    ctx.restore();
    ctx.font = font(14, 700); ctx.fillStyle = `rgba(236,228,255,${a})`;
    ctx.fillText(`Lv ${g.stats.level} — ほしいゆめを ひとつ えらんでね`, mid, cy - 26);

    // ネムのセリフ
    if (this.lvl.line) {
      const bk = easeOutBack((t - 0.25) / 0.35);
      if (bk > 0) {
        ctx.save();
        ctx.globalAlpha = clamp((t - 0.25) / 0.2, 0, 1);
        ctx.font = font(16, 800);
        const tw = ctx.measureText(this.lvl.line).width + 34;
        const bx = Math.max(12, nx - tw / 2 + (wide ? 30 : 60)), by = H - ph * 0.98 - 36;
        ctx.translate(bx + tw / 2, by); ctx.scale(bk, bk); ctx.translate(-(bx + tw / 2), -by);
        ctx.fillStyle = 'rgba(252,249,255,0.96)'; ctx.shadowColor = 'rgba(180,160,255,0.6)'; ctx.shadowBlur = 14;
        rr(ctx, bx, by - 20, tw, 40, 20); ctx.fill(); ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.moveTo(bx + tw * 0.4, by + 18); ctx.lineTo(bx + tw * 0.36, by + 32); ctx.lineTo(bx + tw * 0.52, by + 18); ctx.fill();
        ctx.fillStyle = C.ink; ctx.textAlign = 'center';
        ctx.fillText(this.lvl.line, bx + tw / 2, by + 1);
        ctx.restore();
      }
    }

    // カード
    const m = g.input?.mouse || { x: -1, y: -1 };
    this.cards = [];
    ups.forEach((u, i) => {
      const k = easeOutBack((t - 0.1 - i * 0.08) / 0.4);
      const x = x0 + i * (cw + gap), y = cy;
      const rect = { x, y, w: cw, h: ch };
      this.cards.push(rect);
      if (k <= 0) return;
      const hover = !this.touch && t > 0.45 && m.x >= x && m.x <= x + cw && m.y >= y && m.y <= y + ch;
      this.drawCard(ctx, u, i, x, y + (1 - k) * 50 - (hover ? 8 : 0), cw, ch, clamp(k, 0, 1), hover);
    });

    ctx.font = font(13, 700); ctx.fillStyle = `rgba(214,200,255,${0.8 * a})`; ctx.textAlign = 'center';
    ctx.fillText(this.touch ? 'タップで えらぶ' : '1 / 2 / 3 キー か クリックで えらぶ', mid, cy + ch + 30);
    ctx.restore();
  }

  /** 縦長：上部にネムのカットイン、カード 3 枚を縦に並べる */
  drawLevelUpPortrait(ctx, ups, t, a) {
    const g = this.game, W = this.W, H = this.H;
    const topH = H * 0.22;
    // 上部の帯（ネムのカットイン）
    const nk = easeOutCubic((t - 0.05) / 0.4);
    ctx.save();
    ctx.globalAlpha = nk;
    const band = () => {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, topH - 18);
      for (let x = W; x >= 0; x -= 20) ctx.lineTo(x, topH - 12 + Math.sin(x * 0.05 + this.t * 2) * 5);
      ctx.closePath();
    };
    band();
    const bg = ctx.createLinearGradient(0, 0, 0, topH);
    bg.addColorStop(0, 'rgba(34,26,72,0.94)'); bg.addColorStop(1, 'rgba(92,74,150,0.9)');
    ctx.fillStyle = bg; ctx.fill();
    ctx.save(); band(); ctx.clip();
    const ph = H * 0.46;
    const nx = W * 0.22 - (1 - nk) * W * 0.4;
    try { drawNemuPortrait(ctx, nx, topH + ph * 0.52, ph, this.lvl.expr, this.t); } catch { /* noop */ }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = W; x >= 0; x -= 20) { const yy = topH - 12 + Math.sin(x * 0.05 + this.t * 2) * 5; x === W ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); }
    ctx.stroke();
    ctx.restore();

    // 見出し（右側）
    const hx = W * 0.66;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hs = Math.min(40, W * 0.075);
    const hk = easeOutBack(t / 0.4);
    ctx.save();
    ctx.translate(hx, H * 0.055); ctx.scale(hk, hk);
    ctx.font = font(hs, 900);
    this.logoText(ctx, 'レベルアップ！', 0, 0, hs);
    ctx.restore();
    ctx.font = font(14, 700); ctx.fillStyle = `rgba(236,228,255,${a})`;
    ctx.fillText(`Lv ${g.stats.level}　ほしいゆめを えらんでね`, hx, H * 0.055 + hs * 0.95);
    if (this.lvl.line) {
      const bk = easeOutBack((t - 0.25) / 0.35);
      if (bk > 0) {
        ctx.save();
        ctx.globalAlpha = clamp((t - 0.25) / 0.2, 0, 1);
        ctx.font = font(16, 800);
        const tw = Math.min(ctx.measureText(this.lvl.line).width + 34, W * 0.6);
        const by = H * 0.055 + hs * 0.95 + 46, bx = hx - tw / 2;
        ctx.translate(hx, by); ctx.scale(bk, bk); ctx.translate(-hx, -by);
        ctx.fillStyle = 'rgba(252,249,255,0.96)'; ctx.shadowColor = 'rgba(180,160,255,0.6)'; ctx.shadowBlur = 14;
        rr(ctx, bx, by - 20, tw, 40, 20); ctx.fill(); ctx.shadowBlur = 0;
        // しっぽはネム（左）へ
        ctx.beginPath(); ctx.moveTo(bx + 4, by - 6); ctx.lineTo(bx - 14, by + 2); ctx.lineTo(bx + 6, by + 8); ctx.fill();
        ctx.fillStyle = C.ink;
        ctx.fillText(this.lvl.line, hx, by + 1, tw - 20);
        ctx.restore();
      }
    }

    // カード（縦並び・横長）
    const gap = 16;
    const cw = W * 0.88, x = (W - cw) / 2;
    const top = topH + 6, bottom = H * 0.95 - 26;
    const ch = Math.min(215, (bottom - top - gap * 2) / 3);
    const total = ch * ups.length + gap * (ups.length - 1);
    const y0 = top + Math.max(0, (bottom - top - total) / 2);
    const m = g.input?.mouse || { x: -1, y: -1 };
    this.cards = [];
    ups.forEach((u, i) => {
      const k = easeOutBack((t - 0.1 - i * 0.08) / 0.4);
      const y = y0 + i * (ch + gap);
      this.cards.push({ x, y, w: cw, h: ch });
      if (k <= 0) return;
      const hover = !this.touch && t > 0.45 && m.x >= x && m.x <= x + cw && m.y >= y && m.y <= y + ch;
      this.drawCard(ctx, u, i, x + (1 - k) * 60, y - (hover ? 4 : 0), cw, ch, clamp(k, 0, 1), hover, true);
    });
    ctx.font = font(13, 700); ctx.fillStyle = `rgba(214,200,255,${0.8 * a})`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(this.touch ? 'タップで えらぶ' : '1 / 2 / 3 キー か クリックで えらぶ', W / 2, y0 + total + 24);
  }

  drawCard(ctx, u, i, x, y, w, h, k, hover, horiz = false) {
    const g = this.game;
    const evo = u.rarity === 'evolution';
    const rar = RARITY[u.rarity] || RARITY.common;
    const lv = g.upgradeLevels?.[u.id] || 0;
    ctx.save();
    ctx.globalAlpha = k;
    const s = hover ? (horiz ? 1.02 : 1.04) : 1;
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(s, s); ctx.translate(-(x + w / 2), -(y + h / 2));
    // 影と光
    ctx.shadowColor = evo ? 'rgba(255,217,138,0.9)' : hover ? 'rgba(220,200,255,0.9)' : 'rgba(10,6,30,0.5)';
    ctx.shadowBlur = evo ? 28 + Math.sin(this.t * 4) * 8 : hover ? 26 : 14;
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    if (evo) { bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#ffe6b0'); }
    else if (u.rarity === 'rare') { bg.addColorStop(0, '#f6fbff'); bg.addColorStop(1, '#dcd8fb'); }
    else if (u.rarity === 'fallback') { bg.addColorStop(0, '#fff8fb'); bg.addColorStop(1, '#f6dcea'); }
    else { bg.addColorStop(0, '#fbf8ff'); bg.addColorStop(1, '#e6ddfb'); }
    ctx.fillStyle = bg; rr(ctx, x, y, w, h, 24); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = evo ? 4 : 3; ctx.strokeStyle = evo ? '#f2c26b' : rar.color; rr(ctx, x, y, w, h, 24); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; rr(ctx, x + 5, y + 5, w - 10, h - 10, 20); ctx.stroke();

    // しんかの星飾り
    if (evo) {
      for (let j = 0; j < 7; j++) {
        const sx = x + 16 + ((j * 97) % (w - 32)), sy = y + 14 + ((j * 61) % (h - 28));
        sparkle(ctx, sx, sy, 4 + (j % 3) * 2, '#ffd98a', 0.4 + 0.6 * Math.abs(Math.sin(this.t * 2.5 + j)));
      }
    } else if (u.rarity === 'rare') {
      for (let j = 0; j < 3; j++) sparkle(ctx, x + w - 24 - j * 16, y + h - 20 - (j % 2) * 10, 4, '#a8d8ff', 0.5 + 0.5 * Math.sin(this.t * 3 + j));
    }

    // 番号（タッチ時はキー表記なし）
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!this.touch) {
      ctx.fillStyle = evo ? '#f2c26b' : '#b9a2ee';
      ctx.beginPath(); ctx.arc(x + 24, y + 24, 14, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = font(15, 900);
      ctx.fillText(String(i + 1), x + 24, y + 25);
    }
    // レア度
    const label = evo ? '★ しんか ★' : rar.label;
    ctx.font = font(11.5, 800);
    const lw = ctx.measureText(label).width + 18;
    ctx.fillStyle = evo ? '#f2c26b' : u.rarity === 'rare' ? '#8ec6f5' : u.rarity === 'fallback' ? '#e9a7c4' : '#b9a2ee';
    rr(ctx, x + w - lw - 14, y + 14, lw, 20, 10); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, x + w - lw / 2 - 14, y + 24.5);

    if (horiz) { this.drawCardBodyHoriz(ctx, u, x, y, w, h, hover, evo, lv); ctx.restore(); return; }
    // アイコン
    const iy = y + 74;
    drawUpgradeIcon(ctx, u, x + w / 2, iy, 30 + (hover ? 2 : 0), this.t);
    // 名前
    ctx.fillStyle = evo ? '#8a5a12' : C.ink;
    let ns = 20;
    ctx.font = font(ns, 900);
    while (ctx.measureText(u.name).width > w - 24 && ns > 13) ctx.font = font(--ns, 900);
    ctx.fillText(u.name, x + w / 2, y + 128);
    // Lv
    ctx.font = font(12.5, 800);
    if (evo) { ctx.fillStyle = '#c08a2a'; ctx.fillText('ゆめが ひとつに とけあう…', x + w / 2, y + 152); }
    else if (u.rarity === 'fallback') { ctx.fillStyle = '#c07a9a'; ctx.fillText('おまけ', x + w / 2, y + 152); }
    else if (lv === 0) { ctx.fillStyle = '#e27aa5'; ctx.fillText('✦ あたらしい ✦', x + w / 2, y + 152); }
    else {
      ctx.fillStyle = C.inkSoft; ctx.fillText(`Lv ${lv} → ${lv + 1}`, x + w / 2, y + 152);
    }
    if (!evo && u.maxLevel <= 8 && u.rarity !== 'fallback') {
      const n = u.maxLevel, pw = 14;
      for (let j = 0; j < n; j++) {
        const px = x + w / 2 - ((n - 1) * pw) / 2 + j * pw, py = y + 170;
        const on = j < lv, next = j === lv;
        starPath(ctx, px, py, 5.5, 2.6);
        ctx.fillStyle = on ? '#b9a2ee' : next ? (Math.sin(this.t * 6) > 0 ? '#f5b5c8' : '#fbd9e6') : 'rgba(185,162,238,0.25)';
        ctx.fill();
      }
    }
    // 説明
    ctx.font = font(13.5, 700); ctx.fillStyle = evo ? '#7a5418' : '#5a4a88'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const text = typeof u.desc === 'function' ? u.desc(lv) : String(u.desc ?? '');
    const lines = wrapText(ctx, text, w - 36);
    const lh = 20;
    const dy = y + 188;
    lines.slice(0, Math.floor((h - (dy - y) - 34) / lh) + 1).forEach((ln, j) => ctx.fillText(ln, x + 18, dy + j * lh));
    // 進化素材
    if (evo && u.requires) {
      const names = Object.keys(u.requires).map((id) => getUpgrade(id)?.name || id).join(' ＋ ');
      ctx.font = font(11, 700); ctx.fillStyle = '#b08840'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(names, x + w / 2, y + h - 16);
    }
    ctx.restore();
  }

  drawCardBodyHoriz(ctx, u, x, y, w, h, hover, evo, lv) {
    const ix = x + 62, iy = y + Math.min(h * 0.45, 96);
    drawUpgradeIcon(ctx, u, ix, iy, 32 + (hover ? 2 : 0), this.t);
    const tx = x + 116, tw = w - 116 - 20;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = evo ? '#8a5a12' : C.ink;
    let ns = 20;
    ctx.font = font(ns, 900);
    while (ctx.measureText(u.name).width > tw - 70 && ns > 13) ctx.font = font(--ns, 900);
    ctx.fillText(u.name, tx, y + 50);
    ctx.font = font(12.5, 800);
    let ly = y + 76;
    if (evo) { ctx.fillStyle = '#c08a2a'; ctx.fillText('ゆめが ひとつに とけあう…', tx, ly); }
    else if (u.rarity === 'fallback') { ctx.fillStyle = '#c07a9a'; ctx.fillText('おまけ', tx, ly); }
    else {
      ctx.fillStyle = lv === 0 ? '#e27aa5' : C.inkSoft;
      const lt = lv === 0 ? '✦ あたらしい ✦' : `Lv ${lv} → ${lv + 1}`;
      ctx.fillText(lt, tx, ly);
      if (u.maxLevel <= 8) {
        const off = ctx.measureText(lt).width + 16;
        for (let j = 0; j < u.maxLevel; j++) {
          starPath(ctx, tx + off + j * 14, ly, 5.5, 2.6);
          ctx.fillStyle = j < lv ? '#b9a2ee' : j === lv ? (Math.sin(this.t * 6) > 0 ? '#f5b5c8' : '#fbd9e6') : 'rgba(185,162,238,0.25)';
          ctx.fill();
        }
      }
    }
    ctx.font = font(14, 700); ctx.fillStyle = evo ? '#7a5418' : '#5a4a88'; ctx.textBaseline = 'top';
    const text = typeof u.desc === 'function' ? u.desc(lv) : String(u.desc ?? '');
    const lines = wrapText(ctx, text, tw);
    const lh = 21, dy = y + 96;
    const maxLines = Math.max(1, Math.floor((h - (dy - y) - (evo ? 30 : 12)) / lh));
    lines.slice(0, maxLines).forEach((ln, j) => ctx.fillText(ln, tx, dy + j * lh));
    if (evo && u.requires) {
      const names = Object.keys(u.requires).map((id) => getUpgrade(id)?.name || id).join(' ＋ ');
      ctx.font = font(11, 700); ctx.fillStyle = '#b08840'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(names, x + w / 2, y + h - 14);
    }
  }

  // ---- ポーズ ---------------------------------------------------------------
  drawPause(ctx) {
    const W = this.W, H = this.H;
    ctx.save();
    const port = this.portrait;
    ctx.fillStyle = `rgba(16,12,40,${port ? 0.8 : 0.68})`; ctx.fillRect(0, 0, W, H);
    const ph = port ? H * 0.5 : H * 0.7;
    try { drawNemuPortrait(ctx, port ? W * 0.5 : W * 0.76, H + ph * 0.02, ph, 'sleepy', this.t); } catch { /* noop */ }
    const cx = port ? W / 2 : W * 0.38;
    const ty = port ? H * 0.16 : H * 0.3;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(44, 900);
    this.logoText(ctx, 'ひとやすみ…', cx, ty, 44);
    for (let i = 0; i < 3; i++) {
      const k = (this.t * 0.5 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(k * Math.PI);
      ctx.font = font(18 + i * 6, 800); ctx.fillStyle = '#cbb8f0';
      ctx.fillText('z', cx + 150 + i * 16, ty - 20 - k * 40 - i * 10);
    }
    ctx.globalAlpha = 1;
    ctx.font = font(16, 700); ctx.fillStyle = '#ece4ff';
    ctx.fillText(this.touch || port ? 'タップで つづきから' : 'クリック / P / Esc で つづきから', cx, ty + 52);
    this.drawResults(ctx, cx, port ? ty + 90 : H * 0.42, port ? W * 0.92 : Math.min(480, W * 0.5), 1, false);
    ctx.restore();
  }

  // ---- 結果画面のセリフと入力 -----------------------------------------------
  makeEnd(victory) {
    const g = this.game, r = g.lastResult || {};
    let key, expr;
    if (victory) { key = r.firstVictory ? 'firstVictory' : r.anyRecord ? 'newRecord' : 'victory'; expr = 'happy'; }
    else if (r.anyRecord) { key = 'newRecord'; expr = 'smile'; }
    else if (g.stats?.bossSpawned) { key = 'nearBoss'; expr = 'pout'; }
    else if ((g.time ?? 0) < 60) { key = 'shortRun'; expr = 'sleepy'; }
    else if (r.unlocks?.length) { key = 'memory'; expr = 'smile'; }
    else { key = 'gameover'; expr = 'teary'; }
    const line = pick(LINES?.[key], pick(LINES?.[victory ? 'victory' : 'gameover'], '…'));
    return { t: 0, line, expr, res: r };
  }

  /** 結果画面の入力。'retry' | 'title' | null */
  endAction(inp) {
    const m = inp.mouse;
    if (inp.wasPressed('Escape', 'KeyT')) return 'title';
    if (inp.wasPressed('Enter', 'Space')) return 'retry';
    if (m.clicked) return hit(this.endBtns.title, m.x, m.y, 8) ? 'title' : 'retry';
    return null;
  }

  /** 新しく増えたおもいでのお知らせ（高さを返す） */
  drawUnlockBanner(ctx, cx, y, w, a, light) {
    const ids = this.end.res?.unlocks || [];
    if (!ids.length || a <= 0) return 0;
    const names = ids.map((id) => MEMORIES.find((m) => m.id === id)?.title).filter(Boolean);
    const text = `おもいでが ふえた：『${names[0]}』${names.length > 1 ? ` ほか${names.length - 1}つ` : ''}`;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(14, 800);
    const bw = Math.min(w, ctx.measureText(text).width + 64), h = 34;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    ctx.shadowColor = 'rgba(255,143,176,0.6)'; ctx.shadowBlur = 6 + pulse * 8;
    ctx.fillStyle = light ? 'rgba(255,240,246,0.92)' : 'rgba(90,50,110,0.85)';
    rr(ctx, cx - bw / 2, y, bw, h, h / 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,170,200,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#ff8fb0'; heartPath(ctx, cx - bw / 2 + 22, y + h / 2 - 1, 7); ctx.fill();
    ctx.fillStyle = light ? C.ink : '#fff0f6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + 8, y + h / 2 + 1, bw - 50);
    ctx.restore();
    return h + 12;
  }

  // ---- 統計とビルド ---------------------------------------------------------
  drawResults(ctx, cx, y, w, alpha, withStats = true, light = false, rec = null) {
    const g = this.game;
    const list = this.buildList();
    ctx.save();
    ctx.globalAlpha = alpha;
    const ink = light ? C.ink : '#ece4ff', sub = light ? '#7a68aa' : '#cbb8f0';
    let yy = y;
    const best = rec ? loadSave() : null;
    const panelH = (withStats ? (rec ? 108 : 92) : 0) + 40 + Math.max(1, Math.ceil(list.length / 2)) * 26 + 16;
    ctx.fillStyle = light ? 'rgba(255,252,255,0.65)' : 'rgba(28,22,64,0.55)';
    rr(ctx, cx - w / 2, yy, w, panelH, 24); ctx.fill();
    ctx.strokeStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    yy += 18;
    if (withStats) {
      const items = [
        ['がんばった時間', fmt(g.time ?? 0), 'time', best && fmt(best.bestTime)],
        ['レベル', `Lv ${g.stats.level}`, null, best && `Lv ${best.bestLevel}`],
        ['はらった悪夢', `${g.stats.kills}`, 'kills', best && `${best.bestKills}`],
        ['最大コンボ', `${g.stats.maxCombo ?? 0}`, 'combo', best && `${best.bestCombo}`],
      ];
      const cw = (w - 32) / 4;
      items.forEach(([k, v, rk, b], i) => {
        const x = cx - w / 2 + 16 + cw * i + cw / 2;
        const isNew = !!(rec && rk && rec.newRecords?.[rk]);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.font = font(11.5, 700); ctx.fillStyle = sub; ctx.fillText(k, x, yy, cw - 4);
        ctx.font = font(24, 900);
        if (isNew) {
          ctx.save();
          ctx.shadowColor = 'rgba(255,217,138,0.9)'; ctx.shadowBlur = 10 + 6 * Math.sin(this.t * 4);
          ctx.fillStyle = light ? '#c48a1c' : C.gold; ctx.fillText(v, x, yy + 20);
          ctx.restore();
          // NEW! ベスト更新（ピンクの札）
          ctx.save();
          ctx.font = font(10.5, 900);
          const lbl = 'NEW! ベスト更新', lw2 = Math.min(cw - 6, ctx.measureText(lbl).width + 14);
          const sc = 1 + 0.06 * Math.sin(this.t * 5);
          ctx.translate(x, yy + 56); ctx.scale(sc, sc);
          ctx.fillStyle = '#ff8fb0'; rr(ctx, -lw2 / 2, -8, lw2, 16, 8); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(lbl, 0, 0.5, lw2 - 8);
          ctx.restore();
        } else {
          ctx.fillStyle = ink; ctx.fillText(v, x, yy + 20);
          if (rec && b) { ctx.font = font(11, 700); ctx.fillStyle = sub; ctx.fillText(`ベスト ${b}`, x, yy + 50, cw - 4); }
        }
      });
      yy += rec ? 82 : 66;
      ctx.strokeStyle = light ? 'rgba(185,162,238,0.4)' : 'rgba(214,200,255,0.2)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - w / 2 + 24, yy); ctx.lineTo(cx + w / 2 - 24, yy); ctx.stroke();
      yy += 10;
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = font(12.5, 800); ctx.fillStyle = sub;
    ctx.fillText('ネムのゆめ（ビルド）', cx - w / 2 + 22, yy + 8);
    yy += 28;
    if (!list.length) { ctx.font = font(13, 700); ctx.fillStyle = ink; ctx.fillText('まだなにもない…', cx - w / 2 + 22, yy + 6); }
    list.forEach(({ u, lv }, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = cx - w / 2 + 30 + col * (w / 2 - 10), y2 = yy + row * 26 + 6;
      drawUpgradeIcon(ctx, u, x, y2, 10, this.t);
      ctx.font = font(13, 700); ctx.fillStyle = u.rarity === 'evolution' ? (light ? '#b07a20' : '#ffe0a0') : ink;
      ctx.fillText(u.name, x + 16, y2 + 1);
      if (u.rarity !== 'evolution') {
        const nw = ctx.measureText(u.name).width;
        ctx.font = font(11, 800); ctx.fillStyle = sub;
        ctx.fillText(lv >= u.maxLevel ? 'MAX' : `Lv${lv}`, x + 22 + nw, y2 + 1);
      }
    });
    ctx.restore();
    return panelH;
  }

  drawEndPrompt(ctx, x, y, light) {
    const g = this.game;
    this.endBtns = {};
    if ((g.endTimer ?? 0) < 0.8) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    const tch = this.touch || this.portrait;
    ctx.save();
    ctx.globalAlpha = clamp(((g.endTimer ?? 0) - 0.8) / 0.4, 0, 1);
    ctx.font = font(18, 800);
    const label = 'もういちど';
    const bw = ctx.measureText(label).width + 64;
    ctx.font = font(15, 800);
    const tl = 'タイトルへ', tw = ctx.measureText(tl).width + 40, gap = 14;
    const x0 = x - (bw + gap + tw) / 2;
    ctx.font = font(18, 800);
    ctx.shadowColor = light ? 'rgba(255,200,150,0.8)' : 'rgba(203,184,240,0.8)'; ctx.shadowBlur = 8 + pulse * 14;
    ctx.fillStyle = light ? '#fffaf0' : '#f4eeff';
    rr(ctx, x0, y - 22, bw, 44, 22); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x0 + bw / 2, y + 1);
    sparkle(ctx, x0 + 20, y, 5 + pulse * 2, '#c9a8ff');
    this.endBtns.retry = { x: x0, y: y - 22, w: bw, h: 44 };
    this.endBtns.title = { x: x0 + bw + gap, y: y - 19, w: tw, h: 38 };
    const hov = !tch && hit(this.endBtns.title, input.mouse.x, input.mouse.y);
    this.drawPill(ctx, this.endBtns.title, tl, { light, focus: hov, noIcon: true });
    if (!tch && y + 36 < this.H) {
      ctx.font = font(11.5, 700); ctx.fillStyle = light ? 'rgba(74,58,120,0.75)' : 'rgba(214,200,255,0.7)';
      ctx.textAlign = 'center';
      ctx.fillText('Enter / クリック：もういちど　　Esc：タイトルへ', x, y + 38);
    }
    ctx.restore();
  }

  drawLineBubble(ctx, text, x, y, a) {
    if (!text || a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(17, 800);
    const maxW = this.portrait ? this.W * 0.8 : Math.max(260, this.W * 0.3);
    const lines = wrapText(ctx, text, maxW);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36;
    const lh = 24, h = lines.length * lh + 20;
    const bx = clamp(x - tw / 2, 8, this.W - tw - 8);
    ctx.fillStyle = 'rgba(252,249,255,0.95)'; ctx.shadowColor = 'rgba(180,160,255,0.5)'; ctx.shadowBlur = 14;
    rr(ctx, bx, y + 22 - h, tw, h, Math.min(22, h / 2)); ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(x + tw * 0.15, y + 20); ctx.lineTo(x + tw * 0.25, y + 36); ctx.lineTo(x + tw * 0.3, y + 20); ctx.fill();
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, bx + tw / 2, y + 22 - h + 10 + lh * (i + 0.5) + 1));
    ctx.restore();
  }

  /** ゲームオーバー/勝利のレイアウト（横長：左に結果・右にネム／縦長：上に結果・下にネム） */
  endLayout() {
    const W = this.W, H = this.H;
    if (this.portrait) {
      const ph = H * 0.46;
      return { port: true, ph, nx: W * 0.5, cx: W / 2, titleY: H * 0.075, resY: H * 0.075 + 80, resW: W * 0.92,
        bx: W * 0.5, by: H * 0.99 - ph - 18 };
    }
    const ph = H * 0.84;
    return { port: false, ph, nx: W * 0.76, cx: Math.min(W * 0.36, W * 0.76 - ph * 0.3 - 260), titleY: H * 0.17, resY: H * 0.3,
      resW: Math.min(500, W * 0.52), bx: W * 0.7, by: H * 0.99 - ph * 0.98 - 18 };
  }

  // ---- ゲームオーバー --------------------------------------------------------
  drawGameOver(ctx) {
    const W = this.W, H = this.H, t = this.end.t;
    const a = clamp(t / 1.0, 0, 1);
    ctx.save();
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, `rgba(10,8,30,${0.88 * a})`); bg.addColorStop(1, `rgba(40,28,80,${0.9 * a})`);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 舞い落ちる星屑
    for (let i = 0; i < 26; i++) {
      const k = (this.t * 0.05 + i * 0.137) % 1;
      sparkle(ctx, ((i * 0.381) % 1) * W, k * H, 2 + (i % 3), '#cbb8f0', a * 0.5 * Math.sin(k * Math.PI));
    }
    // ネム（teary）
    const L = this.endLayout();
    const ph = L.ph, nk = easeOutCubic((t - 0.2) / 0.8);
    ctx.save();
    ctx.globalAlpha = nk;
    try { drawNemuPortrait(ctx, L.nx, H * 0.99 + (1 - nk) * 30, ph, this.end.expr || 'teary', this.t); } catch { /* noop */ }
    ctx.restore();

    const cx = L.cx;
    const tk = clamp((t - 0.3) / 0.6, 0, 1);
    ctx.globalAlpha = tk;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = L.port ? Math.min(52, W * 0.085) : Math.min(52, W * 0.045);
    ctx.font = font(fs, 900);
    this.logoText(ctx, '目が覚めちゃった…', cx, L.titleY + (1 - tk) * 10, fs);
    ctx.font = font(14, 700); ctx.fillStyle = '#cbb8f0';
    ctx.fillText('星明かりが消えて、夢がほどけてしまった', cx, L.titleY + fs * 0.85);
    ctx.globalAlpha = 1;
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.6) / 0.5, 0, 1), true, false, this.end.res);
    const uH = this.drawUnlockBanner(ctx, cx, L.resY + pH + 14, L.resW, clamp((t - 1.0) / 0.4, 0, 1), false);
    this.drawEndPrompt(ctx, cx, Math.min(H - 48, L.resY + pH + uH + 44), false);
    this.drawLineBubble(ctx, this.end.line, L.bx, L.by, clamp((t - 0.9) / 0.4, 0, 1));
    ctx.restore();
  }

  // ---- 勝利 -------------------------------------------------------------------
  drawVictory(ctx) {
    const W = this.W, H = this.H, t = this.end.t;
    const a = clamp(t / 1.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2c2a6e'); bg.addColorStop(0.35, '#9c8ad8'); bg.addColorStop(0.65, '#f7bfd3'); bg.addColorStop(1, '#ffe6b5');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 朝日
    const sunY = H * 1.05 - easeOutCubic(t / 3) * H * 0.18;
    const sunX = this.portrait ? W * 0.5 : W * 0.42;
    const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, H * 0.7);
    sg.addColorStop(0, 'rgba(255,250,225,0.95)'); sg.addColorStop(0.25, 'rgba(255,230,180,0.55)'); sg.addColorStop(1, 'rgba(255,220,200,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
    // 消えていく星
    for (const s of this.stars) {
      if (s.y > 0.4) continue;
      ctx.globalAlpha = a * clamp(1 - t / 4, 0, 1) * (0.4 + 0.6 * Math.sin(this.t * s.sp + s.p));
      ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.s * 0.7, 0, TAU); ctx.fill();
    }
    // 雲
    ctx.globalAlpha = a;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = `rgba(255,${235 - i * 10},${240 - i * 10},${0.35 + i * 0.15})`;
      ctx.beginPath(); ctx.moveTo(0, H);
      const base = H * (0.82 + i * 0.06);
      for (let x = 0; x <= W + 60; x += 60) ctx.lineTo(x, base + Math.sin(x * 0.01 + i * 2 + this.t * 0.3) * 12 - Math.abs(Math.sin(x * 0.005 + i)) * 26);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // ネム（happy）
    const L = this.endLayout();
    const ph = L.ph, nk = easeOutBack((t - 0.4) / 0.7);
    ctx.save();
    ctx.globalAlpha = clamp((t - 0.4) / 0.4, 0, 1);
    try { drawNemuPortrait(ctx, L.nx, H * 0.99 + (1 - nk) * 40 + Math.sin(this.t * 2) * 3, ph, 'happy', this.t); } catch { /* noop */ }
    ctx.restore();

    const cx = L.cx;
    const tk = clamp((t - 0.5) / 0.6, 0, 1);
    ctx.globalAlpha = tk;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = L.port ? Math.min(56, W * 0.1) : Math.min(56, W * 0.048);
    const vy = L.port ? L.titleY - fs * 0.2 : H * 0.14;
    ctx.font = font(fs, 900);
    this.logoText(ctx, '夜明け', cx, vy, fs);
    ctx.font = font(fs * 0.45, 900);
    this.logoText(ctx, 'おはよう、ネム。', cx, vy + fs * 0.9, fs * 0.45);
    for (let i = 0; i < 4; i++) sparkle(ctx, cx - fs * 2 + i * fs * 1.33, vy - fs * 0.7 + Math.sin(this.t * 2 + i) * 5, 6, '#fffaf0', 0.5 + 0.5 * Math.sin(this.t * 4 + i));
    ctx.globalAlpha = 1;
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.8) / 0.5, 0, 1), true, true, this.end.res);
    const uH = this.drawUnlockBanner(ctx, cx, L.resY + pH + 14, L.resW, clamp((t - 1.2) / 0.4, 0, 1), true);
    this.drawEndPrompt(ctx, cx, Math.min(H - 48, L.resY + pH + uH + 44), true);
    this.drawLineBubble(ctx, this.end.line, L.bx, L.by, clamp((t - 1.1) / 0.4, 0, 1));
    ctx.restore();
  }
}
