// 進行/UI：HUD・各画面・吹き出し・カットイン（すべて画面座標 / Canvas 2D）
import { drawNemuPortrait, drawMofu, LINES } from './characters.js';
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
      if (s === 'gameover') { this.end = { t: 0, line: pick(LINES?.gameover, 'ふぇ…') }; this.cut = null; this.bubble = null; }
      if (s === 'victory') { this.end = { t: 0, line: pick(LINES?.victory, 'あさだ…') }; this.cut = null; this.bubble = null; }
    }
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

    if (s === 'title') {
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
    const h = R * 6.2;
    try { drawNemuPortrait(ctx, cx, cy + h * 0.76, h, expr, this.t); } catch { /* 立ち絵が未実装でも落とさない */ }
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
    try { drawNemuPortrait(ctx, W * (port ? 0.7 : 0.74) + slide, cy + ph * 0.82, ph, c.expr, this.t); } catch { /* noop */ }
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
    for (let i = 0; i < maxC; i++) {
      const cx = bx + 13 + i * 30;
      const fill = i < Math.floor(cur) ? 1 : i === Math.floor(cur) ? clamp((cur % 1) || (p.chargeProgress ?? 0), 0, 0.999) : 0;
      this.drawPillow(ctx, cx, py, 12, fill);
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

    // はじめる
    const by = py2 + ph2 + 46;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    ctx.save();
    ctx.font = font(20, 800);
    const label = tch ? 'タップしてはじめる' : 'クリックしてはじめる';
    const bw = ctx.measureText(label).width + 70;
    ctx.shadowColor = 'rgba(255,233,168,0.8)'; ctx.shadowBlur = 10 + pulse * 16;
    const bg = ctx.createLinearGradient(0, by - 24, 0, by + 24);
    bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#e8dcff');
    ctx.fillStyle = bg; rr(ctx, cx - bw / 2, by - 24, bw, 48, 24); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, by + 1);
    sparkle(ctx, cx - bw / 2 + 22, by, 6 + pulse * 2, '#c9a8ff');
    sparkle(ctx, cx + bw / 2 - 22, by, 6 + (1 - pulse) * 2, '#c9a8ff');
    ctx.restore();

    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center';
    ctx.fillText(tch ? '右上の ‖ で ひとやすみできるよ' : 'P / Esc：ひとやすみ　　M：おとのオン・オフ', cx, Math.min(H - 16, by + 52));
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

  // ---- 統計とビルド ---------------------------------------------------------
  drawResults(ctx, cx, y, w, alpha, withStats = true, light = false) {
    const g = this.game;
    const list = this.buildList();
    ctx.save();
    ctx.globalAlpha = alpha;
    const ink = light ? C.ink : '#ece4ff', sub = light ? '#7a68aa' : '#cbb8f0';
    let yy = y;
    const panelH = (withStats ? 92 : 0) + 40 + Math.max(1, Math.ceil(list.length / 2)) * 26 + 16;
    ctx.fillStyle = light ? 'rgba(255,252,255,0.65)' : 'rgba(28,22,64,0.55)';
    rr(ctx, cx - w / 2, yy, w, panelH, 24); ctx.fill();
    ctx.strokeStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    yy += 18;
    if (withStats) {
      const items = [
        ['がんばった時間', fmt(g.time ?? 0)],
        ['レベル', `Lv ${g.stats.level}`],
        ['はらった悪夢', `${g.stats.kills}`],
        ['最大コンボ', `${g.stats.maxCombo ?? 0}`],
      ];
      const cw = (w - 32) / 4;
      items.forEach(([k, v], i) => {
        const x = cx - w / 2 + 16 + cw * i + cw / 2;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.font = font(11.5, 700); ctx.fillStyle = sub; ctx.fillText(k, x, yy);
        ctx.font = font(24, 900); ctx.fillStyle = ink; ctx.fillText(v, x, yy + 20);
      });
      yy += 66;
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
    if ((g.endTimer ?? 0) < 0.8) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    ctx.save();
    ctx.globalAlpha = clamp(((g.endTimer ?? 0) - 0.8) / 0.4, 0, 1);
    ctx.font = font(18, 800);
    const label = this.touch || this.portrait ? 'タップでもういちど' : 'クリックでもういちど';
    const bw = ctx.measureText(label).width + 64;
    ctx.shadowColor = light ? 'rgba(255,200,150,0.8)' : 'rgba(203,184,240,0.8)'; ctx.shadowBlur = 8 + pulse * 14;
    ctx.fillStyle = light ? '#fffaf0' : '#f4eeff';
    rr(ctx, x - bw / 2, y - 22, bw, 44, 22); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 1);
    ctx.restore();
  }

  drawLineBubble(ctx, text, x, y, a) {
    if (!text || a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(17, 800);
    const tw = Math.min(ctx.measureText(text).width, this.W * 0.4) + 36;
    ctx.fillStyle = 'rgba(252,249,255,0.95)'; ctx.shadowColor = 'rgba(180,160,255,0.5)'; ctx.shadowBlur = 14;
    rr(ctx, x - tw / 2, y - 22, tw, 44, 22); ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(x + tw * 0.15, y + 20); ctx.lineTo(x + tw * 0.25, y + 36); ctx.lineTo(x + tw * 0.3, y + 20); ctx.fill();
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1, tw - 24);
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
    try { drawNemuPortrait(ctx, L.nx, H * 0.99 + (1 - nk) * 30, ph, 'teary', this.t); } catch { /* noop */ }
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
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.6) / 0.5, 0, 1), true);
    this.drawEndPrompt(ctx, cx, Math.min(H - 36, L.resY + pH + 44), false);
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
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.8) / 0.5, 0, 1), true, true);
    this.drawEndPrompt(ctx, cx, Math.min(H - 36, L.resY + pH + 44), true);
    this.drawLineBubble(ctx, this.end.line, L.bx, L.by, clamp((t - 1.1) / 0.4, 0, 1));
    ctx.restore();
  }
}
