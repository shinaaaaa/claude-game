// HUD とメニューで共有する Canvas 2D の絵（パネル・星・強化アイコン・まくら・顔アイコン）。
// ui.js（メニュー）と src/render/hud.js（Pixi の HUD：ここで描いた絵を一度だけテクスチャに焼く）の両方が使う。
// PIXI には依存しない。
import { drawMofu, drawNemuFramed } from '../characters.js';

export const FONT = "'Hiragino Maru Gothic ProN', 'M PLUS Rounded 1c', 'Kosugi Maru', 'Hiragino Sans', 'Yu Gothic UI', 'Meiryo', sans-serif";
export const font = (size, w = 700) => `${w} ${Math.round(size)}px ${FONT}`;
export const TAU = Math.PI * 2;
export const BOSS_TIME = 300;

// 色（DESIGN.md 準拠：淡い・柔らかい）
export const C = {
  ink: '#4a3a78', inkSoft: '#7a68aa', lav: '#cbb8f0', white: '#fbf7ff', cheek: '#f5b5c8',
  star: '#fff6d8', starBlue: '#bfe3ff', gold: '#ffd98a', panel: 'rgba(28,22,64,0.55)', panelLine: 'rgba(214,200,255,0.45)',
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const pick = (arr, fb = '') => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : fb);
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeOutBack = (t) => { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
export const fmt = (t) => { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; };

export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export function starPath(ctx, x, y, R, r, n = 5, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rad = i % 2 ? r : R, a = rot + (i * Math.PI) / n;
    i ? ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad) : ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
}
/** 丸みのある星（角を少し丸める） */
export function softStar(ctx, x, y, R, fill, stroke, lw = 2) {
  ctx.save();
  ctx.lineJoin = 'round';
  starPath(ctx, x, y, R, R * 0.5, 5);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.restore();
}
export function sparkle(ctx, x, y, R, color, a = 1) {
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = color;
  starPath(ctx, x, y, R, R * 0.22, 4);
  ctx.fill();
  ctx.restore();
}
export function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.8);
  ctx.bezierCurveTo(x - s * 1.3, y - s * 0.1, x - s * 0.6, y - s * 1.1, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.3, y - s * 0.1, x, y + s * 0.8);
  ctx.closePath();
}
export const KINSOKU = '、。，．・…ー〜）」』】！？!?,.ぁぃぅぇぉっゃゅょ';
export function wrapText(ctx, text, maxW) {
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
export function outlined(ctx, text, x, y, fill, stroke, lw) {
  ctx.save();
  ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  ctx.strokeStyle = stroke; ctx.lineWidth = lw;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---- 強化アイコン -----------------------------------------------------------
export function drawGlyph(ctx, icon, x, y, s, t = 0) {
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
export function sparkleDot(ctx, x, y, s) { starPath(ctx, x, y, s, s * 0.25, 4); ctx.fill(); }

/** 丸いアイコン（背景円＋グリフ）。'moon' の destination-out が背景を抜かないよう別レイヤ扱いにする */
export function drawUpgradeIcon(ctx, u, x, y, R, t = 0, opts = {}) {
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

export function hit(r, x, y, pad = 0) {
  return !!r && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}
export function drawSpeaker(ctx, x, y, s, muted) {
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


/** 突進チャージの「まくら」。fill 0..1（下から満ちる） */
export function drawPillow(ctx, x, y, s, fill) {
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

/** ネムの丸い顔アイコン（吹き出し用）。顔の中心を円の少し下に置き、髪の上も入れる */
export function drawFaceIcon(ctx, cx, cy, R, expr, t = 0) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU);
  const bg = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
  bg.addColorStop(0, '#fbf3ff'); bg.addColorStop(1, '#d6c6f5');
  ctx.fillStyle = bg; ctx.fill();
  ctx.clip();
  try { drawNemuFramed(ctx, cx, cy + R * 0.12, R * 1.75, expr, t); } catch { /* 立ち絵が未実装でも落とさない */ }
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = C.lav;
  ctx.beginPath(); ctx.arc(cx, cy, R + 3, 0, TAU); ctx.stroke();
  softStar(ctx, cx + R * 0.78, cy - R * 0.72, R * 0.22, C.star, '#ffffff', 1.5);
  ctx.restore();
}
