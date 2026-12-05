// characters.js — ネム（ちびキャラ・立ち絵・表情）、うさぎのぬいぐるみ「モフ」、セリフ
// 画像ファイル無し。すべて Canvas 2D のパスとグラデーションで描く。
// 輪郭線は黒ではなく藤色／灰紫。色は淡く、ふわふわ。

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- palette
const C = {
  line: '#7b6899',        // 濃いめの藤色（主線）
  lineSoft: '#a593c9',    // 柔らかい線
  skin: '#fff5f1',
  skinShade: '#f4dde4',
  cheek: '245,165,190',   // rgb (alpha は個別)
  hair: '#f6f2fe',
  hairMid: '#e6ddf8',
  hairShade: '#c9bbe9',
  hairLine: '#9c89c4',
  gown: '#f3ecfe',
  gownMid: '#e2d6f7',
  gownShade: '#cbb8f0',
  frill: '#fdfbff',
  cap: '#ece4fb',
  capShade: '#cdbfee',
  star: '#fff6d8',
  starDeep: '#f5df9e',
  blue: '#bfe3ff',
  lash: '#5a4680',
  pupil: '#45367a',
  irisLine: '#5b4796',
  mouth: '#d97891',
  mouthLine: '#c0697f',
  ribbon: '#f5c4d6',
  ribbonLine: '#c98aa6',
  pillow: '#f8f3ff',
  pillowShade: '#dfd5f2',
  mofu: '#fffaf6',
  mofuShade: '#eadfee',
  mofuInner: '#f8c6d5',
  mofuRibbon: '#aacdf2',
  mofuRibbonLine: '#7ea3cf',
  mofuPatch: '#d9efe2',
  button: '#5d4d7c',
  tear: 'rgba(205,232,255,0.92)',
  tearLine: '#93bde6',
};

// ---------------------------------------------------------------- helpers
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fract = (v) => v - Math.floor(v);
const rnd = (i) => fract(Math.sin(i * 127.1 + 311.7) * 43758.5453);
const ease = (p) => p * p * (3 - 2 * p);

function ell(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, TAU);
}

// 4 点のきらめき
function sparklePath(ctx, x, y, r, k = 0.22) {
  const q = r * k;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + q, y - q, x + r, y);
  ctx.quadraticCurveTo(x + q, y + q, x, y + r);
  ctx.quadraticCurveTo(x - q, y + q, x - r, y);
  ctx.quadraticCurveTo(x - q, y - q, x, y - r);
  ctx.closePath();
}

function sparkle(ctx, x, y, r, color, alpha = 1) {
  if (alpha <= 0.01 || r <= 0) return;
  const a = ctx.globalAlpha;
  ctx.globalAlpha = a * alpha * 0.35;
  ctx.fillStyle = color;
  ell(ctx, x, y, r * 0.55, r * 0.55);
  ctx.fill();
  ctx.globalAlpha = a * alpha;
  sparklePath(ctx, x, y, r);
  ctx.fill();
  ctx.globalAlpha = a;
}

// 丸みのある 5 角星
function star5Path(ctx, x, y, R, r, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot - Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r : R;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function drawStarPom(ctx, x, y, R, rot, lw, glow = 1) {
  ctx.save();
  if (glow > 0) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, R * 2.4);
    g.addColorStop(0, `rgba(255,244,205,${0.5 * glow})`);
    g.addColorStop(1, 'rgba(255,244,205,0)');
    ctx.fillStyle = g;
    ell(ctx, x, y, R * 2.4, R * 2.4);
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  star5Path(ctx, x, y, R, R * 0.55, rot);
  const g2 = ctx.createRadialGradient(x - R * 0.2, y - R * 0.3, 0, x, y, R);
  g2.addColorStop(0, '#fffdf2');
  g2.addColorStop(1, C.starDeep);
  ctx.fillStyle = g2;
  ctx.fill();
  ctx.strokeStyle = '#d9b978';
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.restore();
}

// まばたき 0(開)〜1(閉)
function blinkAmt(t, period = 3.6, dur = 0.16, seed = 0) {
  const k = Math.floor(t / period);
  const off = rnd(k + seed) * (period - dur - 0.3);
  const p = t - k * period - off;
  if (p < 0 || p > dur) return 0;
  return Math.sin((p / dur) * Math.PI);
}

// こっくり：ゆっくり落ちて、かくっと戻る（0..1、戻り際に少しマイナス）
function nodCurve(t, period = 4.4) {
  const p = fract(t / period);
  if (p < 0.78) return ease(p / 0.78);
  const q = (p - 0.78) / 0.22;
  if (q < 0.25) return 1 - (q / 0.25) * 1.28;
  return -0.28 * (1 - ease((q - 0.25) / 0.75));
}

function zigzag(ctx, pts, round = 0.6) {
  // pts: [谷/先端 を交互に]。毛束はふくらんだ側面＋とがった先端（アーモンド形）
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const dx = x1 - x0, dy = y1 - y0;
    if (dy > 0) ctx.quadraticCurveTo(x0 + dx * (0.15 + round * 0.15), y0 + dy * (0.55 + round * 0.3), x1, y1);
    else ctx.quadraticCurveTo(x1 - dx * (0.15 + round * 0.15), y1 - dy * (0.55 + round * 0.3), x1, y1);
  }
}

// ---------------------------------------------------------------- eye
// cx,cy=目の中心, w,h=大きさ, side=-1(画面左の目)|1(右の目)
// e: {open, mode:'normal'|'closed'|'happy'|'squeeze', star, teary, irisScale, pupil, lw, detail, tare}
function drawEye(ctx, cx, cy, w, h, side, e) {
  const lw = e.lw;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = C.lash;
  const mode = e.open <= 0.07 && (e.mode || 'normal') === 'normal' ? 'closed' : e.mode || 'normal';

  if (mode === 'closed') {
    // すやすや閉じ目 ‿ とまつ毛
    ctx.lineWidth = lw * 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.5, cy + h * 0.02);
    ctx.quadraticCurveTo(cx, cy + h * 0.36, cx + w * 0.5, cy + h * 0.02);
    ctx.stroke();
    ctx.lineWidth = lw * 1.0;
    ctx.beginPath();
    const ox = cx + side * w * 0.47, oy = cy + h * 0.06;
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + side * w * 0.17, oy + h * 0.1);
    if (e.detail) {
      ctx.moveTo(cx + side * w * 0.3, cy + h * 0.2);
      ctx.lineTo(cx + side * w * 0.38, cy + h * 0.34);
      ctx.moveTo(cx + side * w * 0.08, cy + h * 0.27);
      ctx.lineTo(cx + side * w * 0.1, cy + h * 0.41);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (mode === 'happy') {
    // にっこり ∩
    ctx.lineWidth = lw * 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.48, cy + h * 0.16);
    ctx.quadraticCurveTo(cx, cy - h * 0.38, cx + w * 0.48, cy + h * 0.16);
    ctx.stroke();
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(cx + side * w * 0.46, cy + h * 0.12);
    ctx.lineTo(cx + side * w * 0.64, cy - h * 0.0);
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (mode === 'squeeze') {
    // ぎゅっ ><（頂点は鼻側）
    ctx.lineWidth = lw * 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + side * w * 0.42, cy - h * 0.3);
    ctx.lineTo(cx - side * w * 0.32, cy + h * 0.02);
    ctx.lineTo(cx + side * w * 0.42, cy + h * 0.3);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // ---- normal
  const N = 14, hw = w / 2, hh = h / 2;
  const open = clamp(e.open, 0, 1);
  const L = cy - hh + (1 - open) * h * 0.92;
  const tare = e.tare ?? 0.1;
  const up = [], lo = [];
  for (let i = 0; i <= N; i++) {
    const n = -1 + (2 * i) / N;
    const x = cx + n * hw;
    const s = Math.sqrt(Math.max(0, 1 - n * n));
    const eTop = cy + hh * 0.08 - hh * 1.08 * Math.pow(s, 0.55);
    const eBot = cy + hh * 0.08 + hh * 0.92 * Math.pow(s, 0.9);
    const lid = L + h * 0.13 * n * n * (1 - open * 0.6) + h * tare * Math.max(0, n * side) * (1 - open * 0.5);
    let u = Math.max(eTop, lid);
    if (u > eBot) u = eBot;
    up.push([x, u]);
    lo.push([x, eBot]);
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(up[0][0], up[0][1]);
  for (const p of up) ctx.lineTo(p[0], p[1]);
  for (let i = N; i >= 0; i--) ctx.lineTo(lo[i][0], lo[i][1]);
  ctx.closePath();
  ctx.fillStyle = '#fdfbff';
  ctx.fill();
  ctx.clip();

  const ix = cx - side * w * 0.035 + (e.lookX || 0) * w * 0.1;
  const iy = cy + h * 0.06;
  const isc = e.irisScale || 1;
  const irx = w * 0.37 * isc, iry = h * 0.47 * isc;
  const g = ctx.createLinearGradient(0, iy - iry, 0, iy + iry);
  g.addColorStop(0, '#5d4a9c');
  g.addColorStop(0.38, '#8f7bd0');
  g.addColorStop(0.72, '#a3c9ef');
  g.addColorStop(1, '#d6f1ff');
  ctx.fillStyle = g;
  ell(ctx, ix, iy, irx, iry);
  ctx.fill();
  // 上まぶたの影
  const sh = ctx.createLinearGradient(0, L, 0, L + h * 0.32);
  sh.addColorStop(0, 'rgba(70,50,120,0.5)');
  sh.addColorStop(1, 'rgba(70,50,120,0)');
  ctx.fillStyle = sh;
  ctx.fillRect(cx - w, cy - h, w * 2, h * 2);
  // 瞳孔
  const pp = e.pupil || 1;
  ctx.fillStyle = C.pupil;
  ell(ctx, ix, iy - iry * 0.05, irx * 0.46 * pp, iry * 0.5 * pp);
  ctx.fill();
  // 下のきらめき（虹彩の反射）
  ctx.fillStyle = 'rgba(225,248,255,0.6)';
  ell(ctx, ix, iy + iry * 0.55, irx * 0.62, iry * 0.28);
  ctx.fill();
  if (e.detail) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = lw * 0.35;
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * 0.15 + (k / 6) * Math.PI * 0.7;
      ctx.beginPath();
      ctx.moveTo(ix + Math.cos(a) * irx * 0.5, iy + Math.sin(a) * iry * 0.5);
      ctx.lineTo(ix + Math.cos(a) * irx * 0.9, iy + Math.sin(a) * iry * 0.9);
      ctx.stroke();
    }
  }
  // 虹彩の縁
  ctx.strokeStyle = C.irisLine;
  ctx.lineWidth = lw * 0.45;
  ell(ctx, ix, iy, irx, iry);
  ctx.stroke();
  // 星（凛とした瞬間）
  if (e.star) {
    ctx.fillStyle = 'rgba(255,246,216,0.95)';
    sparklePath(ctx, ix, iy + iry * 0.05, irx * 0.72, 0.2);
    ctx.fill();
  }
  // ハイライト（まぶたの下に来るように）
  const hy = Math.max(iy - iry * 0.42, L + h * 0.13);
  ctx.fillStyle = '#ffffff';
  ell(ctx, ix - side * irx * 0.0 - irx * 0.32, hy, w * 0.13, w * 0.11);
  ctx.fill();
  ell(ctx, ix + irx * 0.42, iy + iry * 0.42, w * 0.06, w * 0.06);
  ctx.fill();
  if (e.detail) {
    ell(ctx, ix + irx * 0.18, hy - w * 0.02, w * 0.04, w * 0.04);
    ctx.fill();
  }
  if (e.teary) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ell(ctx, ix + irx * 0.05, iy + iry * 0.1, w * 0.07, w * 0.07);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = lw * 0.55;
    ctx.beginPath();
    const yy = cy + hh * 0.7;
    ctx.moveTo(cx - w * 0.42, yy);
    ctx.bezierCurveTo(cx - w * 0.15, yy - h * 0.12, cx + w * 0.1, yy + h * 0.08, cx + w * 0.42, yy - h * 0.04);
    ctx.stroke();
  }
  ctx.restore();

  // 上まつ毛ライン
  let first = -1, last = -1;
  for (let i = 0; i <= N; i++) if (lo[i][1] - up[i][1] > h * 0.02) { if (first < 0) first = i; last = i; }
  if (first < 0) { first = 0; last = N; }
  ctx.strokeStyle = C.lash;
  ctx.lineWidth = lw * 1.25;
  ctx.beginPath();
  ctx.moveTo(up[first][0] - side * 0, up[first][1]);
  for (let i = first; i <= last; i++) ctx.lineTo(up[i][0], up[i][1]);
  ctx.stroke();
  // 目尻側を太く
  ctx.lineWidth = lw * 1.8;
  ctx.beginPath();
  const mid = N >> 1;
  const a0 = side > 0 ? mid : first, a1 = side > 0 ? last : mid;
  ctx.moveTo(up[a0][0], up[a0][1]);
  for (let i = a0; i <= a1; i++) ctx.lineTo(up[i][0], up[i][1]);
  ctx.stroke();
  // 目尻のまつ毛
  const oi = side > 0 ? last : first;
  const [ox, oy] = up[oi];
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.quadraticCurveTo(ox + side * w * 0.14, oy - h * 0.02, ox + side * w * 0.2, oy - h * 0.12);
  if (e.detail) {
    const [px, py] = up[side > 0 ? last - 2 : first + 2];
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + side * w * 0.1, py - h * 0.08, px + side * w * 0.14, py - h * 0.17);
  }
  ctx.stroke();
  // 下まつ毛（うっすら）
  ctx.globalAlpha *= 0.55;
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  const b0 = side > 0 ? Math.round(N * 0.6) : Math.round(N * 0.1);
  const b1 = side > 0 ? Math.round(N * 0.9) : Math.round(N * 0.4);
  ctx.moveTo(lo[b0][0], lo[b0][1]);
  for (let i = b0; i <= b1; i++) ctx.lineTo(lo[i][0], lo[i][1]);
  ctx.stroke();
  ctx.restore();
}

function drawTear(ctx, x, y, r, a = 1) {
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.7);
  ctx.bezierCurveTo(x + r * 0.5, y - r * 0.7, x + r, y - r * 0.2, x + r, y + r * 0.2);
  ctx.arc(x, y + r * 0.2, r, 0, Math.PI);
  ctx.bezierCurveTo(x - r, y - r * 0.2, x - r * 0.5, y - r * 0.7, x, y - r * 1.7);
  ctx.fillStyle = C.tear;
  ctx.fill();
  ctx.strokeStyle = C.tearLine;
  ctx.lineWidth = r * 0.25;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ell(ctx, x - r * 0.35, y, r * 0.22, r * 0.3);
  ctx.fill();
  ctx.restore();
}

function blush(ctx, x, y, rx, ry, a, lines, lw) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
  g.addColorStop(0, `rgba(${C.cheek},${0.7 * a})`);
  g.addColorStop(1, `rgba(${C.cheek},0)`);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  ctx.translate(-x, -y);
  ctx.fillStyle = g;
  ell(ctx, x, y, rx, rx);
  ctx.fill();
  ctx.restore();
  if (lines) {
    ctx.save();
    ctx.strokeStyle = `rgba(232,130,160,${0.55 * a})`;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      const xx = x + i * rx * 0.38;
      ctx.moveTo(xx + rx * 0.12, y - ry * 0.35);
      ctx.lineTo(xx - rx * 0.12, y + ry * 0.35);
    }
    ctx.stroke();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- pillow
function drawPillow(ctx, cx, cy, w, h, rot, lw, detail, squish = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(1 + squish * 0.08, 1 - squish * 0.12);
  const hw = w / 2, hh = h / 2;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-hw, -hh);
    ctx.bezierCurveTo(-hw * 0.4, -hh * 1.36, hw * 0.4, -hh * 1.36, hw, -hh);
    ctx.bezierCurveTo(hw * 1.2, -hh * 0.4, hw * 1.2, hh * 0.4, hw, hh);
    ctx.bezierCurveTo(hw * 0.4, hh * 1.36, -hw * 0.4, hh * 1.36, -hw, hh);
    ctx.bezierCurveTo(-hw * 1.2, hh * 0.4, -hw * 1.2, -hh * 0.4, -hw, -hh);
    ctx.closePath();
  };
  path();
  const g = ctx.createRadialGradient(-hw * 0.2, -hh * 0.35, h * 0.1, 0, 0, w * 0.65);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.5, C.pillow);
  g.addColorStop(1, C.pillowShade);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // 角のしわ
  ctx.strokeStyle = C.lineSoft;
  ctx.lineWidth = lw * 0.55;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(sx * hw * 0.92, sy * hh * 0.9);
    ctx.quadraticCurveTo(sx * hw * 0.78, sy * hh * 0.62, sx * hw * 0.66, sy * hh * 0.6);
  }
  ctx.stroke();
  if (detail) {
    // パイピング
    ctx.save();
    path();
    ctx.clip();
    ctx.strokeStyle = 'rgba(203,184,240,0.5)';
    ctx.lineWidth = lw * 1.4;
    ctx.setLineDash([lw * 0.9, lw * 1.4]);
    ctx.beginPath();
    ctx.ellipse(0, 0, hw * 0.88, hh * 0.8, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
    // 刺繍の星と月
    ctx.fillStyle = '#f4e2b0';
    star5Path(ctx, -hw * 0.38, hh * 0.18, h * 0.13, h * 0.065, 0.2);
    ctx.fill();
    ctx.fillStyle = '#f7ecc8';
    star5Path(ctx, -hw * 0.12, hh * 0.45, h * 0.07, h * 0.035, -0.3);
    ctx.fill();
    ctx.fillStyle = '#d8e9fb';
    ctx.beginPath();
    ctx.arc(hw * 0.42, hh * 0.3, h * 0.13, 0, TAU);
    ctx.arc(hw * 0.47, hh * 0.24, h * 0.11, 0, TAU, true);
    ctx.fill('evenodd');
  } else {
    ctx.fillStyle = '#f4e2b0';
    star5Path(ctx, -hw * 0.3, hh * 0.2, h * 0.16, h * 0.08, 0.2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- Mofu
// (x,y)=中心, size=全体の高さ。o: {alpha, facing, rot, lw, detail}
export function drawMofu(ctx, x, y, size, t = 0, o = {}) {
  const k = size / 20;
  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  if (o.icon) {
    // 強化アイコン用：やわらかい後光
    const g = ctx.createRadialGradient(x, y, 0, x, y, size * 0.62);
    g.addColorStop(0, 'rgba(255,246,216,0.35)');
    g.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.fillStyle = g;
    ell(ctx, x, y, size * 0.62, size * 0.62);
    ctx.fill();
  }
  ctx.translate(x, y);
  ctx.rotate((o.rot || 0) + Math.sin(t * 2.6) * 0.06);
  ctx.scale(k * (o.facing === -1 ? -1 : 1), k);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const lw = o.lw ?? Math.max(0.55, 0.9 / Math.max(k, 0.5));
  const lc = C.lineSoft;
  const bob = Math.sin(t * 2.6 + 1) * 0.3;
  const wig = Math.sin(t * 3.1) * 0.12;
  const fill = (c) => { ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = lc; ctx.lineWidth = lw; ctx.stroke(); };

  // 足
  ell(ctx, -3.2, 8.8, 2.3, 1.5, 0.1); fill(C.mofu);
  ell(ctx, 3.2, 8.8, 2.3, 1.5, -0.1); fill(C.mofu);
  // 体
  const gb = ctx.createLinearGradient(0, 1, 0, 10);
  gb.addColorStop(0, C.mofu); gb.addColorStop(1, C.mofuShade);
  ell(ctx, 0, 5.2, 5.4, 4.4); fill(gb);
  // つぎはぎ
  ctx.save();
  ctx.translate(2.4, 6.2); ctx.rotate(0.25);
  ctx.beginPath(); ctx.rect(-1.4, -1.3, 2.8, 2.6);
  ctx.fillStyle = C.mofuPatch; ctx.fill();
  ctx.strokeStyle = '#8fb8a4'; ctx.lineWidth = lw * 0.6; ctx.setLineDash([0.5, 0.55]); ctx.stroke();
  ctx.restore();
  // 手
  ell(ctx, -4.7, 4.6, 1.6, 2.0, 0.5); fill(C.mofu);
  ell(ctx, 4.7, 4.6, 1.6, 2.0, -0.5); fill(C.mofu);
  // 耳（垂れ耳気味）
  ctx.save();
  ctx.translate(-4.2, -6.6 + bob); ctx.rotate(-0.55 - wig);
  ell(ctx, 0, -2.6, 2.3, 4.9); fill(C.mofu);
  ell(ctx, 0, -2.2, 1.1, 3.4); ctx.fillStyle = C.mofuInner; ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(4.3, -6.4 + bob); ctx.rotate(1.25 + wig);
  ell(ctx, 0, -2.6, 2.3, 4.9); fill(C.mofu);
  ell(ctx, 0, -2.2, 1.1, 3.4); ctx.fillStyle = C.mofuInner; ctx.fill();
  ctx.restore();
  // 頭
  const gh = ctx.createRadialGradient(-1.5, -4, 1, 0, -2, 7.5);
  gh.addColorStop(0, '#ffffff'); gh.addColorStop(1, C.mofuShade);
  ell(ctx, 0, -2 + bob * 0.5, 7, 6.1); fill(gh);
  // ほっぺ
  ctx.fillStyle = 'rgba(248,180,200,0.6)';
  ell(ctx, -4.3, -0.4 + bob * 0.5, 1.4, 0.8); ctx.fill();
  ell(ctx, 4.3, -0.4 + bob * 0.5, 1.4, 0.8); ctx.fill();
  // ボタンの目
  for (const sx of [-2.6, 2.6]) {
    ell(ctx, sx, -2.4 + bob * 0.5, 1.15, 1.15);
    ctx.fillStyle = C.button; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ell(ctx, sx - 0.35, -2.8 + bob * 0.5, 0.36, 0.36); ctx.fill();
  }
  // 鼻と口（ステッチ）
  ctx.fillStyle = '#e9a0b4';
  ell(ctx, 0, -0.6 + bob * 0.5, 0.6, 0.42); ctx.fill();
  ctx.strokeStyle = '#c98aa6'; ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(0, -0.2 + bob * 0.5); ctx.lineTo(0, 0.5 + bob * 0.5);
  ctx.moveTo(-0.7, 0.9 + bob * 0.5); ctx.quadraticCurveTo(0, 0.4 + bob * 0.5, 0.7, 0.9 + bob * 0.5);
  ctx.stroke();
  // リボン
  ctx.save();
  ctx.translate(0, 3.2);
  ctx.fillStyle = C.mofuRibbon; ctx.strokeStyle = C.mofuRibbonLine; ctx.lineWidth = lw * 0.7;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-3.2, -2.4, -3.1, 0.2); ctx.quadraticCurveTo(-2.6, 1.8, 0, 0); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(3.2, -2.4, 3.1, 0.2); ctx.quadraticCurveTo(2.6, 1.8, 0, 0); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-0.4, 0.4); ctx.lineTo(-1.4, 2.8); ctx.lineTo(-0.5, 2.4); ctx.moveTo(0.4, 0.4); ctx.lineTo(1.3, 2.9); ctx.stroke();
  ell(ctx, 0, 0, 0.8, 0.75); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
}

// ---------------------------------------------------------------- chibi Nemu
// (x,y)=体の中心。ローカル座標: 帽子の先 ~-25、足 ~+21（計 46）
let _off = null;
export function drawNemu(ctx, x, y, o = {}) {
  const alpha = o.alpha ?? 1;
  if (alpha <= 0) return;
  if (alpha < 0.995 && typeof document !== 'undefined') {
    // 半透明は重なりが濁らないよう、一度オフスクリーンに描いてからまとめて透過
    const m = ctx.getTransform();
    const k = Math.max(0.5, Math.min(4, Math.hypot(m.a, m.b)));
    const sc = o.scale || 1;
    const half = 34 * sc;
    const W = Math.ceil(half * 2 * k);
    if (!_off) _off = document.createElement('canvas');
    if (_off.width < W || _off.height < W) { _off.width = Math.max(_off.width, W); _off.height = Math.max(_off.height, W); }
    const oc = _off.getContext('2d');
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.clearRect(0, 0, W, W);
    oc.setTransform(k, 0, 0, k, 0, 0);
    drawNemu(oc, half, half + 2 * sc, { ...o, alpha: 1 });
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(_off, 0, 0, W, W, x - half, y - half - 2 * sc, half * 2, half * 2);
    ctx.restore();
    return;
  }
  const t = o.t || 0;
  const sc = o.scale || 1;
  const state = o.state || 'idle';
  let facing = o.facing === -1 ? -1 : 1;
  const aim = o.aimAngle ?? (facing > 0 ? 0 : Math.PI);
  if (state === 'dash') facing = Math.cos(aim) < 0 ? -1 : 1;
  const lowLight = !!o.lowLight, awake = !!o.awake;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sc, sc);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 影
  ctx.fillStyle = 'rgba(20,14,50,0.28)';
  ell(ctx, 0, 21, state === 'dash' ? 13 : 10, 2.6);
  ctx.fill();

  ctx.scale(facing, 1);
  const la = facing > 0 ? aim : Math.PI - aim; // ローカル照準角

  // ---- pose
  let bodyDy = 0, lean = 0, wind = 0, headRot = 0, headDy = 0, jx = 0, sy = 1, nod = 0;
  const breath = Math.sin(t * 2.2);
  if (state === 'idle') {
    nod = lowLight ? 0 : nodCurve(t + 0.7);
    headRot = 0.13 * nod + Math.sin(t * 1.1) * 0.02;
    headDy = 1.1 * Math.max(0, nod);
    sy = 1 + breath * 0.018;
    bodyDy = -breath * 0.25;
    wind = 0.08;
  } else if (state === 'run') {
    const b = Math.abs(Math.sin(t * 9));
    bodyDy = -b * 2.8;
    sy = 0.97 + b * 0.05;
    lean = 0.12;
    wind = 0.6;
    headRot = 0.04 + Math.sin(t * 18) * 0.025;
  } else if (state === 'dash') {
    lean = clamp(0.38 + clamp(la, -1.3, 1.3) * 0.32, -0.3, 0.85);
    wind = 1;
    headRot = -0.05;
  } else if (state === 'hurt') {
    jx = Math.sin(t * 70) * 0.9;
    sy = 0.95;
    headRot = -0.08;
    wind = 0.25;
  }
  const wx = -wind * 9;
  const sway = Math.sin(t * 1.4) * 0.5 + (state === 'run' ? Math.sin(t * 9) * 0.8 : 0);

  // 表情
  const blink = blinkAmt(t, state === 'idle' ? 3.2 : 3.8, state === 'idle' ? 0.3 : 0.15, 3);
  let open = lowLight ? 0.72 : state === 'idle' ? 0.4 : state === 'run' ? 0.52 : 0.62;
  let eyeMode = 'normal';
  if (awake) open = 1;
  if (state === 'idle' && !awake && nod > 0.72) eyeMode = 'closed';
  open *= 1 - blink;
  if (state === 'hurt') eyeMode = 'squeeze';
  const teary = lowLight && !awake;

  ctx.translate(jx, bodyDy);

  // ダッシュ中のモフ（背中にしがみつく）
  if (state === 'dash') drawMofu(ctx, -9.5, 1, 10, t * 2, { rot: -0.7, lw: 0.75 });

  ctx.save();
  ctx.rotate(lean);
  ctx.scale(1, sy);

  // --- 後ろ髪（頭と一緒に揺れる）
  ctx.save();
  ctx.translate(0, -1 + headDy * 0.5);
  ctx.rotate(headRot * 0.5);
  ctx.translate(0, 1);
  chibiBackHair(ctx, wx, t, wind, sway);
  ctx.restore();

  // --- 足
  chibiLegs(ctx, state, t);

  // --- ネグリジェ
  chibiGown(ctx, wx, t, wind);

  ctx.restore(); // lean

  // --- 頭
  ctx.save();
  ctx.rotate(lean * 0.9);
  ctx.scale(1, sy);
  ctx.translate(0, -1 + headDy);
  ctx.rotate(headRot);
  ctx.translate(0, 1);
  chibiHead(ctx, t, { open, eyeMode, teary, awake, lowLight, state, wx, sway, wind, nod });
  ctx.restore();

  // --- 枕・モフ・袖
  if (state === 'dash') {
    chibiDashArms(ctx, la, lean, t, wx);
  } else {
    ctx.save();
    ctx.rotate(lean);
    ctx.scale(1, sy);
    const hug = state === 'hurt' ? 1 : 0;
    drawPillow(ctx, 0.5, 6.6, 17, 10.6, -0.08 + Math.sin(t * 2.2) * 0.02, 0.6, false, hug);
    chibiSleeve(ctx, -1, wx, t, hug);
    chibiSleeve(ctx, 1, wx, t, hug);
    drawMofu(ctx, 4.6, 4.2 + (state === 'run' ? Math.sin(t * 9 + 1) * 0.6 : 0), 9.5, t, { rot: -0.22, lw: 0.75 });
    ctx.restore();
  }

  // --- エフェクト
  if (state === 'hurt') {
    for (let i = 0; i < 2; i++) {
      const p = fract(t * 2.2 + i * 0.5);
      drawTear(ctx, (i ? 1 : -1) * (9 + p * 5), -9 - p * 4 + p * p * 10, 1.3, 1 - p);
    }
  }
  if (teary && state !== 'hurt') {
    const p = fract(t * 0.6);
    drawTear(ctx, 7.3, -6.5 + p * 4, 1.0, Math.sin(p * Math.PI));
  }
  if (awake) {
    for (let i = 0; i < 5; i++) {
      const a = t * 2.4 + (i * TAU) / 5;
      const r = 15 + Math.sin(t * 5 + i) * 1.5;
      sparkle(ctx, Math.cos(a) * r, -9 + Math.sin(a) * r * 0.8, 1.8 + Math.sin(t * 9 + i * 2) * 0.8, C.star, 0.9);
    }
  }
  if (state === 'idle' && !lowLight && !awake && nod > 0.3) {
    // すやすや z
    ctx.fillStyle = `rgba(214,206,250,${0.75 * Math.min(1, (nod - 0.3) * 3)})`;
    ctx.font = 'bold 6px sans-serif';
    const zp = fract(t * 0.45);
    ctx.save();
    ctx.translate(12 + zp * 4, -20 - zp * 6);
    ctx.scale(facing, 1);
    ctx.fillText('z', 0, 0);
    ctx.font = 'bold 4px sans-serif';
    ctx.fillText('z', 4 * facing, -4);
    ctx.restore();
  }
  ctx.restore();
}

function chibiBackHair(ctx, wx, t, wind, sway) {
  const w = (i) => Math.sin(t * (1.6 + wind * 6) + i * 1.3) * (0.4 + wind * 1.3);
  const g = ctx.createLinearGradient(0, -20, 0, 13);
  g.addColorStop(0, C.hair);
  g.addColorStop(0.5, C.hairMid);
  g.addColorStop(0.78, 'rgba(214,222,252,0.8)');
  g.addColorStop(1, 'rgba(205,225,255,0)');
  const sg = ctx.createLinearGradient(0, -20, 0, 13);
  sg.addColorStop(0, C.hairLine);
  sg.addColorStop(0.7, 'rgba(156,137,196,0.6)');
  sg.addColorStop(1, 'rgba(156,137,196,0)');
  ctx.beginPath();
  ctx.moveTo(-7, -19);
  ctx.bezierCurveTo(-13.5, -17.5, -14.5, -7, -13 + wx * 0.4, 0);
  ctx.quadraticCurveTo(-14.2 + wx * 0.7, 5, -13.6 + wx + w(0) + sway, 10.5);
  ctx.quadraticCurveTo(-12 + wx * 0.8, 7, -11 + wx * 0.8, 5.5);
  ctx.quadraticCurveTo(-10.5 + wx * 0.9, 9, -9.4 + wx * 0.9 + w(1) + sway, 13);
  ctx.lineTo(-6 + wx * 0.6, 6);
  ctx.lineTo(6 + wx * 0.4, 6);
  ctx.quadraticCurveTo(8 + wx * 0.5, 10, 9.4 + wx * 0.6 + w(2) + sway, 12.5);
  ctx.quadraticCurveTo(10.5 + wx * 0.6, 7, 11 + wx * 0.6, 5.5);
  ctx.quadraticCurveTo(12.5 + wx * 0.7, 7.5, 13.6 + wx * 0.8 + w(3) + sway, 10);
  ctx.quadraticCurveTo(13.8 + wx * 0.5, 4, 13 + wx * 0.3, 0);
  ctx.bezierCurveTo(14.5, -7, 13.5, -17.5, 7, -19);
  ctx.quadraticCurveTo(0, -22, -7, -19);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = sg;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  // 毛束の線
  ctx.strokeStyle = 'rgba(180,164,220,0.55)';
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  ctx.moveTo(-11, -6); ctx.quadraticCurveTo(-12 + wx * 0.5, 2, -11.5 + wx * 0.85, 7);
  ctx.moveTo(11, -6); ctx.quadraticCurveTo(12 + wx * 0.5, 2, 11.5 + wx * 0.65, 7);
  ctx.stroke();
  // 毛先が星屑に溶ける
  for (let i = 0; i < 7; i++) {
    const p = fract(t * 0.5 + rnd(i) );
    const side = i % 2 ? 1 : -1;
    const bx = side * (9 + rnd(i + 9) * 5) + wx * (side < 0 ? 1 : 0.7);
    const px = bx + Math.sin(t * 2 + i) * 1.2 + wx * p * 0.5;
    const py = 9 + p * 7;
    ctx.fillStyle = i % 3 ? C.star : C.blue;
    ctx.globalAlpha *= 1;
    sparkle(ctx, px, py, 0.9 + rnd(i + 3) * 0.7, i % 3 ? C.star : C.blue, Math.sin(p * Math.PI) * 0.9);
  }
}

function chibiLegs(ctx, state, t) {
  let lf = [-3, 19.3, 0], rf = [3, 19.3, 0];
  if (state === 'run') {
    const s = Math.sin(t * 9);
    lf = [-3 + s * 2.6, 19.3 - Math.max(0, s) * 2, -s * 0.3];
    rf = [3 - s * 2.6, 19.3 - Math.max(0, -s) * 2, s * 0.3];
  } else if (state === 'dash') {
    lf = [-7, 17.5, -0.6];
    rf = [-3.5, 19.5, -0.3];
  }
  for (const [fx, fy, r] of [lf, rf]) {
    const hx = fx * 0.55;
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(hx, 13.5); ctx.lineTo(fx, fy - 0.8); ctx.stroke();
    ctx.strokeStyle = C.skin;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ell(ctx, fx + 0.3, fy, 2.4, 1.35, r);
    ctx.fillStyle = C.skin; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 0.55; ctx.stroke();
    ctx.fillStyle = 'rgba(245,170,190,0.7)';
    ell(ctx, fx + 1.6, fy + 0.1, 0.7, 0.5); ctx.fill();
  }
}

function chibiGown(ctx, wx, t, wind) {
  const hs = Math.sin(t * (2 + wind * 8)) * (0.3 + wind * 0.9);
  const hx = wx * 0.38 + hs;
  const scal = (yOff, fill, stroke) => {
    ctx.beginPath();
    ctx.moveTo(-11 + hx, 15 + yOff - 0.5);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x0 = -11 + (22 * i) / n + hx, x1 = -11 + (22 * (i + 1)) / n + hx;
      ctx.quadraticCurveTo((x0 + x1) / 2, 15 + yOff + 2.4, x1, 15 + yOff - 0.5);
    }
    ctx.lineTo(10 + hx * 0.8, 11);
    ctx.lineTo(-10 + hx * 0.8, 11);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = stroke; ctx.lineWidth = 0.5; ctx.stroke();
  };
  scal(1.5, C.frill, C.lineSoft);
  ctx.beginPath();
  ctx.moveTo(-3.6, -1.4);
  ctx.bezierCurveTo(-5.5, -1.2, -7, 0.2, -7.2, 2.5);
  ctx.bezierCurveTo(-8, 7, -9.5 + wx * 0.15, 11, -11 + hx, 15);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const x0 = -11 + (22 * i) / n + hx, x1 = -11 + (22 * (i + 1)) / n + hx;
    ctx.quadraticCurveTo((x0 + x1) / 2, 16.6, x1, 15);
  }
  ctx.bezierCurveTo(9.5 + wx * 0.15, 11, 8, 7, 7.2, 2.5);
  ctx.bezierCurveTo(7, 0.2, 5.5, -1.2, 3.6, -1.4);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -1, 0, 16);
  g.addColorStop(0, C.gown); g.addColorStop(1, C.gownMid);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.6; ctx.stroke();
  // ひだ
  ctx.strokeStyle = 'rgba(190,170,232,0.7)';
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  ctx.moveTo(-5.5, 10); ctx.quadraticCurveTo(-6.5 + hx * 0.3, 13, -7.3 + hx, 15.5);
  ctx.moveTo(5.5, 10); ctx.quadraticCurveTo(6.5 + hx * 0.3, 13, 7.3 + hx, 15.5);
  ctx.moveTo(0, 11); ctx.lineTo(0 + hx, 16);
  ctx.stroke();
  // 襟
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -1.4);
    ctx.bezierCurveTo(s * -2, -1.6, s * -4.4, -1.3, s * -4.8, 0.2);
    ctx.bezierCurveTo(s * -3.8, 1.8, s * -1.4, 1.8, 0, 0.5);
    ctx.closePath();
    ctx.fillStyle = C.frill; ctx.fill();
    ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.45; ctx.stroke();
  }
  ctx.fillStyle = C.ribbon;
  ell(ctx, -1.3, 1, 1.3, 0.8, 0.3); ctx.fill();
  ell(ctx, 1.3, 1, 1.3, 0.8, -0.3); ctx.fill();
  ctx.fillStyle = C.ribbonLine;
  ell(ctx, 0, 1, 0.5, 0.5); ctx.fill();
}

function chibiHead(ctx, t, s) {
  const { open, eyeMode, teary, awake, lowLight, state, wx, sway, wind } = s;
  // 顔
  ctx.beginPath();
  ctx.moveTo(-9.6, -11);
  ctx.bezierCurveTo(-9.8, -4.6, -5.6, -1.1, 0, -1.1);
  ctx.bezierCurveTo(5.6, -1.1, 9.8, -4.6, 9.6, -11);
  ctx.bezierCurveTo(9.4, -17, 5, -19.5, 0, -19.5);
  ctx.bezierCurveTo(-5, -19.5, -9.4, -17, -9.6, -11);
  ctx.closePath();
  const fg = ctx.createRadialGradient(-1, -8, 2, 0, -9, 11);
  fg.addColorStop(0, '#fffaf8'); fg.addColorStop(1, C.skinShade);
  ctx.fillStyle = fg; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.6; ctx.stroke();

  // ほっぺ
  const ba = lowLight ? 0.8 : awake ? 0.6 : 1;
  blush(ctx, -6.2, -4.9, 2.5, 1.35, ba, false, 0);
  blush(ctx, 6.2, -4.9, 2.5, 1.35, ba, false, 0);

  // 目
  const ew = 4.7, eh = 5.5, ey = -7.8, ex = 4.4;
  const eo = { open, mode: eyeMode, teary, star: awake, lw: 0.5, detail: 0, tare: awake ? 0 : 0.12 };
  drawEye(ctx, -ex, ey, ew, eh, -1, eo);
  drawEye(ctx, ex, ey, ew, eh, 1, eo);

  // 口
  ctx.lineCap = 'round';
  if (state === 'hurt') {
    ctx.strokeStyle = C.mouthLine; ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(-1.3, -3.2);
    ctx.bezierCurveTo(-0.8, -3.9, -0.4, -2.5, 0, -3.2);
    ctx.bezierCurveTo(0.4, -3.9, 0.8, -2.5, 1.3, -3.2);
    ctx.stroke();
  } else if (state === 'dash') {
    ctx.fillStyle = C.mouth;
    ctx.beginPath();
    ctx.moveTo(-1.1, -3.6); ctx.quadraticCurveTo(0, -3.9, 1.1, -3.6);
    ctx.quadraticCurveTo(0.6, -2.1, 0, -2.1); ctx.quadraticCurveTo(-0.6, -2.1, -1.1, -3.6);
    ctx.fill();
  } else if (awake) {
    ctx.strokeStyle = C.mouthLine; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(-0.8, -3.2); ctx.quadraticCurveTo(0, -2.7, 0.8, -3.2); ctx.stroke();
  } else if (lowLight) {
    ctx.strokeStyle = C.mouthLine; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(-0.9, -2.8); ctx.quadraticCurveTo(0, -3.5, 0.9, -2.8); ctx.stroke();
  } else if (state === 'run') {
    ctx.strokeStyle = C.mouthLine; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(-1, -3.4); ctx.quadraticCurveTo(0, -2.5, 1, -3.4); ctx.stroke();
  } else {
    ctx.fillStyle = C.mouth;
    ell(ctx, 0, -3.1, 0.65, 0.5 + Math.max(0, Math.sin(t * 2.2)) * 0.2); ctx.fill();
  }

  // 横髪
  for (const sd of [-1, 1]) {
    const tw = wx * 0.45 * (sd < 0 ? 1 : 0.7) + sway * 0.6;
    ctx.beginPath();
    ctx.moveTo(sd * 9.7, -13.5);
    ctx.quadraticCurveTo(sd * 11.6 + wx * 0.15, -5, sd * 10.4 + tw, 3.2);
    ctx.quadraticCurveTo(sd * 9.6 + tw * 0.5, -1, sd * 8.6, -3);
    ctx.quadraticCurveTo(sd * 8.2, -7, sd * 7.6, -10.5);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -14, 0, 3);
    g.addColorStop(0, C.hair); g.addColorStop(0.7, C.hairMid); g.addColorStop(1, 'rgba(214,224,252,0.5)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = C.hairLine; ctx.lineWidth = 0.5; ctx.stroke();
  }

  // 前髪
  ctx.beginPath();
  ctx.moveTo(-10, -10);
  ctx.bezierCurveTo(-10.6, -18, -6, -21.6, 0, -21.6);
  ctx.bezierCurveTo(6, -21.6, 10.6, -18, 10, -10);
  zigzag(ctx, [[10, -10], [8.4, -13.6], [6.9, -10.9], [5.0, -14.3], [3.1, -11.3], [1.3, -14.6], [-0.6, -11.1], [-2.6, -14.4], [-4.5, -11.2], [-6.2, -14], [-7.9, -10.7], [-8.9, -12.9], [-10, -10]], 0.5);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, -21, 0, -10);
  bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, C.hairMid);
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = C.hairLine; ctx.lineWidth = 0.55; ctx.stroke();
  // 天使の輪
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(0, -15.5, 7, 3, 0, Math.PI * 1.1, Math.PI * 1.45);
  ctx.stroke();

  // 眉（困り/凛）
  if (lowLight || state === 'hurt' || awake) {
    ctx.strokeStyle = 'rgba(160,140,200,0.95)';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    if (awake) {
      ctx.moveTo(-6, -12.1); ctx.lineTo(-2.6, -11.6);
      ctx.moveTo(6, -12.1); ctx.lineTo(2.6, -11.6);
    } else {
      ctx.moveTo(-6, -11.4); ctx.quadraticCurveTo(-4, -11.6, -2.6, -12.8);
      ctx.moveTo(6, -11.4); ctx.quadraticCurveTo(4, -11.6, 2.6, -12.8);
    }
    ctx.stroke();
  }

  // ナイトキャップ
  const tw = wx * 0.35 + Math.sin(t * 1.9) * 0.7 + (state === 'run' ? Math.sin(t * 9 + 0.6) * 1 : 0);
  ctx.beginPath();
  ctx.moveTo(10.4, -14.5);
  ctx.bezierCurveTo(11.5, -21, 6, -25.5, -1, -25);
  ctx.bezierCurveTo(-7, -24.6, -12.5 + tw * 0.3, -22, -15.5 + tw, -16.5);
  ctx.bezierCurveTo(-16.8 + tw, -14.5, -17 + tw, -12.5, -16.2 + tw, -11);
  ctx.bezierCurveTo(-14.6 + tw * 0.5, -13.5, -12.5, -15.5, -10.4, -14.5);
  ctx.quadraticCurveTo(0, -20.8, 10.4, -14.5);
  ctx.closePath();
  const cg = ctx.createLinearGradient(-8, -25, 4, -14);
  cg.addColorStop(0, C.cap); cg.addColorStop(1, C.capShade);
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.6; ctx.stroke();
  // 帽子の星柄
  ctx.fillStyle = 'rgba(255,240,200,0.9)';
  star5Path(ctx, 3, -21.5, 1.1, 0.5, 0.3); ctx.fill();
  star5Path(ctx, -5.5, -21.8, 0.8, 0.4, -0.2); ctx.fill();
  // バンド（フリル）
  ctx.beginPath();
  ctx.moveTo(-10.6, -12.8);
  ctx.quadraticCurveTo(0, -19.2, 10.6, -12.8);
  ctx.lineTo(10.4, -14.6);
  ctx.quadraticCurveTo(0, -21, -10.4, -14.6);
  ctx.closePath();
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.45; ctx.stroke();
  // ぽんぽん（星）
  drawStarPom(ctx, -16.2 + tw, -10.5, 2.7, Math.sin(t * 2) * 0.3, 0.45, awake ? 1.6 : 1);
}

function chibiSleeve(ctx, sd, wx, t, hug) {
  const fl = Math.sin(t * 3 + sd) * 0.4 + wx * 0.12;
  const pull = hug * 1.2;
  ctx.beginPath();
  ctx.moveTo(sd * 4.8, -0.6);
  ctx.bezierCurveTo(sd * 8.6, -0.5, sd * 10.4, 3, sd * 10 - pull * sd, 6.5);
  ctx.bezierCurveTo(sd * 9.8 + fl, 9.2, sd * 8.8 + fl, 11, sd * 7.2 + fl, 11.6);
  ctx.lineTo(sd * (4.6 + pull * 0.5), 7.6);
  ctx.bezierCurveTo(sd * 5.6, 5, sd * 5.4, 2, sd * 4.4, 1);
  ctx.closePath();
  const g = ctx.createLinearGradient(sd * 4, 0, sd * 10.5, 0);
  g.addColorStop(0, C.gown); g.addColorStop(1, C.gownMid);
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.6; ctx.stroke();
  // 袖口のフリル
  ctx.beginPath();
  ctx.moveTo(sd * 7.4 + fl, 12.2);
  ctx.quadraticCurveTo(sd * 4.8, 11.4, sd * (4.2 + pull * 0.5), 7.6);
  ctx.quadraticCurveTo(sd * 5.4, 9.8, sd * 7.3 + fl, 10.6);
  ctx.closePath();
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.4; ctx.stroke();
  // 指先（袖から半分だけ）
  ctx.fillStyle = C.skin;
  ell(ctx, sd * (3.9 + pull * 0.5), 7.3, 1.2, 0.9, 0.4 * sd);
  ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.4; ctx.stroke();
}

function chibiDashArms(ctx, la, lean, t, wx) {
  const dx = Math.cos(la), dy = Math.sin(la);
  const pcx = dx * 15, pcy = -1 + dy * 15;
  const rot = (a, x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const shoulders = [rot(lean, -4.8, 0.4), rot(lean, 4.8, 0.4)];
  const px = -dy, py = dx; // 枕の横方向
  // 袖（筒）→ 枕の後ろ側をつかむ
  shoulders.forEach(([sx, sy], i) => {
    const sgn = i ? 1 : -1;
    const ex = pcx - dx * 4.5 + px * sgn * 4.5, ey = pcy - dy * 4.5 + py * sgn * 4.5;
    const fl = Math.sin(t * 22 + i * 2) * 1.2;
    const nx = -(ey - sy), ny = ex - sx;
    const nl = Math.hypot(nx, ny) || 1;
    const ux = nx / nl, uy = ny / nl;
    ctx.beginPath();
    ctx.moveTo(sx + ux * 2.6, sy + uy * 2.6);
    ctx.quadraticCurveTo((sx + ex) / 2 + ux * 3.4, (sy + ey) / 2 + uy * 3.4, ex + ux * 2.4, ey + uy * 2.4);
    ctx.lineTo(ex - ux * 2.4, ey - uy * 2.4);
    // はためく袖の垂れ
    ctx.quadraticCurveTo((sx + ex) / 2 - ux * 5 - dx * 3 + fl, (sy + ey) / 2 - uy * 5 - dy * 3 + 3, sx - ux * 2.4, sy - uy * 2.4);
    ctx.closePath();
    ctx.fillStyle = C.gown; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.fillStyle = C.frill;
    ell(ctx, ex, ey, 2.4, 1.6, Math.atan2(ey - sy, ex - sx) + Math.PI / 2);
    ctx.fill(); ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.45; ctx.stroke();
  });
  drawPillow(ctx, pcx, pcy, 19, 12, la + Math.PI / 2, 0.65, false, 0.6);
  // 風を切る線
  ctx.strokeStyle = 'rgba(230,222,255,0.7)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const ox = pcx + px * i * 6 + dx * 3, oy = pcy + py * i * 6 + dy * 3;
    ctx.moveTo(ox + dx * 2, oy + dy * 2);
    ctx.quadraticCurveTo(ox + dx * 4 - px * i * 1.5, oy + dy * 4 - py * i * 1.5, ox + dx * 5 - px * i * 4, oy + dy * 5 - py * i * 4);
  }
  ctx.stroke();
}

// ---------------------------------------------------------------- portrait
const EXPR = {
  sleepy:    { open: 0.42, brow: 'soft',    mouth: 'sleepy', blush: 1.0, tilt: 0.04 },
  smile:     { open: 0.62, brow: 'soft',    mouth: 'smile',  blush: 1.0, tilt: 0.03 },
  happy:     { open: 1,    brow: 'up',      mouth: 'open',   blush: 1.3, tilt: 0.06, mode: 'happy' },
  pout:      { open: 0.56, brow: 'pout',    mouth: 'pout',   blush: 1.4, tilt: -0.04, look: 0.6 },
  teary:     { open: 0.74, brow: 'worried', mouth: 'wobble', blush: 1.2, tilt: 0.02, teary: true },
  surprised: { open: 1,    brow: 'up',      mouth: 'o',      blush: 0.8, tilt: 0, irisScale: 0.9, pupil: 0.62 },
  awake:     { open: 0.97, brow: 'sharp',   mouth: 'tiny',   blush: 0.6, tilt: -0.015, star: true, tare: 0 },
};

// 立ち絵。(x,y)=足元中央、h=高さ。座標は h/102 を 1 単位として設計（足 0 〜 帽子の先 -101）
export function drawNemuPortrait(ctx, x, y, h, expression = 'sleepy', t = 0) {
  const ex = EXPR[expression] || EXPR.sleepy;
  const u = h / 102;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const breath = Math.sin(t * 1.7);
  const sway = Math.sin(t * 0.9);
  const nod = expression === 'sleepy' ? Math.max(-0.2, nodCurve(t * 0.75 + 1.2, 5.2)) : 0;
  const headRot = sway * 0.022 + nod * 0.06 + ex.tilt;
  const headDy = -breath * 0.28 + Math.max(0, nod) * 0.7;
  const hs = Math.sin(t * 1.1) * 0.6;

  // 背後の光（凛）
  if (ex.star) {
    const g = ctx.createRadialGradient(0, -78, 2, 0, -70, 42);
    g.addColorStop(0, 'rgba(255,246,216,0.35)');
    g.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.fillStyle = g;
    ell(ctx, 0, -70, 42, 42); ctx.fill();
  }
  portraitDust(ctx, t, 0);

  // 頭の変換（首を支点）
  const headT = () => { ctx.translate(0, headDy - 69); ctx.rotate(headRot); ctx.translate(0, 70); };

  // ---- 後ろ髪
  ctx.save();
  ctx.translate(0, headDy * 0.6 - 70); ctx.rotate(headRot * 0.5); ctx.translate(0, 70);
  portraitBackHair(ctx, t, hs);
  ctx.restore();

  // ---- 脚・ネグリジェ
  portraitLegs(ctx);
  ctx.save();
  ctx.translate(0, -20);
  ctx.scale(1, 1 + breath * 0.004);
  ctx.translate(0, 20);
  portraitGown(ctx, t, hs);
  ctx.restore();

  // ---- 首・頭
  ctx.save();
  ctx.translate(0, -breath * 0.18);
  portraitNeck(ctx);
  ctx.restore();

  ctx.save();
  headT();
  portraitHead(ctx, t, ex, expression);
  ctx.restore();

  // ---- 枕・モフ・袖
  ctx.save();
  ctx.translate(0, -breath * 0.22);
  drawPillow(ctx, 0.6, -47.4, 23, 17, -0.16 + Math.sin(t * 1.7) * 0.008, 0.42, true, 0);
  drawMofu(ctx, 7.6, -58.4 + Math.sin(t * 1.7 + 0.5) * 0.3, 15.5, t, { rot: -0.14, lw: 0.55 });
  portraitSleeve(ctx, -1, t);
  portraitSleeve(ctx, 1, t);
  ctx.restore();

  // ---- 横髪（肩の前に落ちる）
  ctx.save();
  headT();
  portraitSideLocks(ctx, t);
  ctx.restore();

  // ---- 表情エフェクト
  ctx.save();
  headT();
  portraitFx(ctx, t, ex, expression);
  ctx.restore();

  portraitDust(ctx, t, 1);
  ctx.restore();
}

function portraitDust(ctx, t, layer) {
  for (let i = layer; i < 34; i += 2) {
    const sp = 2 + rnd(i) * 3;
    const p = fract(rnd(i + 50) + t * sp / 110);
    const px = (rnd(i + 7) - 0.5) * 62 + Math.sin(t * 0.7 + i) * 2.5;
    const py = -4 - p * 108;
    const tw = 0.5 + 0.5 * Math.sin(t * (2 + rnd(i + 3) * 3) + i);
    const a = Math.sin(p * Math.PI) * (0.35 + 0.65 * tw);
    const r = 0.5 + rnd(i + 11) * 1.1;
    sparkle(ctx, px, py, r * (1 + tw * 0.5), i % 3 ? C.star : C.blue, a);
  }
}

function portraitBackHair(ctx, t, hs) {
  const s = (i) => Math.sin(t * 1.1 + i * 1.7) * 0.9 + hs;
  const g = ctx.createLinearGradient(0, -94, 0, -26);
  g.addColorStop(0, C.hair);
  g.addColorStop(0.35, '#ece5fa');
  g.addColorStop(0.62, C.hairMid);
  g.addColorStop(0.8, '#dfe5fb');
  g.addColorStop(0.9, 'rgba(225,238,255,0.55)');
  g.addColorStop(1, 'rgba(230,240,255,0)');
  const sg = ctx.createLinearGradient(0, -94, 0, -26);
  sg.addColorStop(0, C.hairLine);
  sg.addColorStop(0.7, 'rgba(156,137,196,0.7)');
  sg.addColorStop(1, 'rgba(156,137,196,0)');
  const side = (sd) => {
    // ふわふわ波打つ外側の輪郭（上→下）
    const pts = [[12.8, -80], [14.4, -71], [15.4, -62.5], [16.9, -53.5], [17.9, -44.5], [19.4 + s(sd > 0 ? 5 : 0) * sd, -34]];
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const bul = i % 2 ? 1.5 : 0.9;
      ctx.quadraticCurveTo(sd * ((x0 + x1) / 2 + bul), (y0 + y1) / 2, sd * x1, y1);
    }
  };
  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(0, -94);
    ctx.bezierCurveTo(-8, -94, -12.8, -89, -12.8, -80);
    side(-1);
    zigzag(ctx, [[-19.4 + s(0), -34], [-17.6, -37.5], [-16.4 + s(1), -27], [-14.6, -34.5], [-12.4 + s(2), -29.5], [-10.8, -38.5]], 0.5);
    ctx.lineTo(-9, -40);
    ctx.lineTo(9, -40);
    ctx.lineTo(10.8, -38.5);
    zigzag(ctx, [[10.8, -38.5], [12.4 + s(3), -29.5], [14.6, -34.5], [16.4 + s(4), -27], [17.6, -37.5], [19.4 + s(5), -34]], 0.5);
    // 右側は下→上
    const pts = [[19.4 + s(5), -34], [17.9, -44.5], [16.9, -53.5], [15.4, -62.5], [14.4, -71], [12.8, -80]];
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const bul = (pts.length - i) % 2 ? 1.5 : 0.9;
      ctx.quadraticCurveTo((x0 + x1) / 2 + bul, (y0 + y1) / 2, x1, y1);
    }
    ctx.bezierCurveTo(12.8, -89, 8, -94, 0, -94);
    ctx.closePath();
  };
  outline();
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = sg; ctx.lineWidth = 0.4; ctx.stroke();
  // 毛束（影と光）— S 字にうねる
  ctx.save();
  outline();
  ctx.clip();
  const strands = [
    [-11, -84, -16.5 + s(0), -34, 1], [-9.5, -86, -13 + s(1), -31, -1], [-12.5, -74, -18 + s(0), -36, 1], [-10.5, -70, -15.5 + s(1), -29, -1],
    [11, -84, 16.5 + s(5), -34, 1], [9.5, -86, 13 + s(4), -31, -1], [12.5, -74, 18 + s(5), -36, 1], [10.5, -70, 15.5 + s(4), -29, -1],
  ];
  for (const [x0, y0, x1, y1, w] of strands) {
    const sd = Math.sign(x0);
    const c1x = x0 + sd * 3 + w * 1.6, c1y = y0 + (y1 - y0) * 0.35;
    const c2x = x1 - w * 1.8, c2y = y0 + (y1 - y0) * 0.7;
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = 'rgba(176,160,218,0.6)';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1); ctx.stroke();
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.moveTo(x0 + sd * 0.9, y0 + 3); ctx.bezierCurveTo(c1x + sd * 0.9, c1y, c2x + sd * 0.8, c2y, x1 + sd * 0.7, y1 - 9); ctx.stroke();
  }
  ctx.restore();
  // 首の後ろの影
  // 毛先から星屑
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1;
    const p = fract(t * (0.12 + rnd(i) * 0.1) + rnd(i + 20));
    const bx = side * (12 + rnd(i + 5) * 7);
    const px = bx + side * p * 4 + Math.sin(t * 1.3 + i) * 1.2;
    const py = -36 + rnd(i + 8) * 6 + p * 16;
    sparkle(ctx, px, py, 0.6 + rnd(i + 2) * 0.9, i % 3 ? C.star : C.blue, Math.sin(p * Math.PI) * 0.95);
  }
}

function portraitLegs(ctx) {
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sd * 5.8, -22);
    ctx.bezierCurveTo(sd * 5.6, -13, sd * 4.6, -7, sd * 4.1, -2.4);
    ctx.lineTo(sd * 2.4, -2.4);
    ctx.bezierCurveTo(sd * 2.3, -7, sd * 2.4, -14, sd * 2.0, -22);
    ctx.closePath();
    const g = ctx.createLinearGradient(sd * 2, 0, sd * 6, 0);
    g.addColorStop(0, C.skin); g.addColorStop(1, C.skinShade);
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 0.35; ctx.stroke();
    ctx.fillStyle = 'rgba(245,175,195,0.35)';
    ell(ctx, sd * 3.9, -11.5, 1.1, 0.8); ctx.fill();
    // 足（内股ぎみ）
    ctx.beginPath();
    ctx.moveTo(sd * 4.3, -3.2);
    ctx.bezierCurveTo(sd * 4.9, -1.2, sd * 4.2, 0.2, sd * 2.6, 0.25);
    ctx.bezierCurveTo(sd * 0.8, 0.3, sd * 0.2, -0.4, sd * 0.6, -1.0);
    ctx.bezierCurveTo(sd * 1.2, -1.6, sd * 2.0, -2.0, sd * 2.3, -3.2);
    ctx.closePath();
    ctx.fillStyle = C.skin; ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(245,170,190,0.6)';
    ell(ctx, sd * 1.0, -0.5, 0.6, 0.4); ctx.fill();
    ell(ctx, sd * 1.9, -0.25, 0.45, 0.32); ctx.fill();
  }
}

function portraitGown(ctx, t, hs) {
  const hemY = (x) => -18.2 + 1.2 * (1 - (x / 17) ** 2);
  const hem = (off, n, depth) => {
    for (let i = 0; i < n; i++) {
      const x0 = -17 + (34 * i) / n, x1 = -17 + (34 * (i + 1)) / n;
      const xm = (x0 + x1) / 2;
      ctx.quadraticCurveTo(xm + hs, hemY(xm) + off + depth, x1 + hs, hemY(x1) + off);
    }
  };
  // レースの裾（下層）
  ctx.beginPath();
  ctx.moveTo(-14.5 + hs, -28);
  ctx.lineTo(-17.2 + hs, hemY(-17) + 0.6);
  ctx.lineTo(-17 + hs, hemY(-17) + 2.4);
  hem(2.4, 11, 2.2);
  ctx.lineTo(17.2 + hs, hemY(17) + 0.6);
  ctx.lineTo(14.5 + hs, -28);
  ctx.closePath();
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.32; ctx.stroke();
  // レースの穴
  ctx.fillStyle = 'rgba(190,172,228,0.6)';
  for (let i = 0; i < 11; i++) {
    const xm = -17 + (34 * (i + 0.5)) / 11;
    ell(ctx, xm + hs, hemY(xm) + 2.6, 0.35, 0.35); ctx.fill();
  }

  // 本体
  ctx.beginPath();
  ctx.moveTo(-3, -67.5);
  ctx.bezierCurveTo(-5, -66.8, -7, -66.2, -8, -64);
  ctx.bezierCurveTo(-9.5, -55, -12, -38, -17 + hs, hemY(-17));
  hem(0, 8, 1.6);
  ctx.bezierCurveTo(12, -38, 9.5, -55, 8, -64);
  ctx.bezierCurveTo(7, -66.2, 5, -66.8, 3, -67.5);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -67, 0, -19);
  g.addColorStop(0, C.gown); g.addColorStop(1, '#ddd0f6');
  ctx.fillStyle = g; ctx.fill();
  ctx.save();
  ctx.clip();
  const sh = ctx.createLinearGradient(-17, 0, 17, 0);
  sh.addColorStop(0, 'rgba(190,168,236,0.55)');
  sh.addColorStop(0.3, 'rgba(190,168,236,0)');
  sh.addColorStop(0.7, 'rgba(190,168,236,0)');
  sh.addColorStop(1, 'rgba(190,168,236,0.55)');
  ctx.fillStyle = sh; ctx.fillRect(-20, -70, 40, 52);
  // ひだ
  ctx.lineWidth = 0.35;
  for (const fx of [-10, -5, 0.5, 5.5, 10.5]) {
    ctx.strokeStyle = 'rgba(180,160,228,0.6)';
    ctx.beginPath();
    ctx.moveTo(fx * 0.6, -40);
    ctx.quadraticCurveTo(fx * 0.85, -30, fx + hs * 0.8, hemY(fx) + 0.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.moveTo(fx * 0.6 + 1, -38);
    ctx.quadraticCurveTo(fx * 0.85 + 1.1, -30, fx + 1.2 + hs * 0.8, hemY(fx) - 1);
    ctx.stroke();
  }
  // 小さな星柄
  ctx.fillStyle = 'rgba(255,240,205,0.85)';
  const pts = [[-11, -27], [-5, -32], [3, -26], [9, -31], [13, -25], [-14, -23], [-2, -23.5], [7, -22.5]];
  pts.forEach(([px, py], i) => { star5Path(ctx, px, py, 0.7, 0.32, i); ctx.fill(); });
  ctx.restore();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.42;
  ctx.beginPath();
  ctx.moveTo(-3, -67.5);
  ctx.bezierCurveTo(-5, -66.8, -7, -66.2, -8, -64);
  ctx.bezierCurveTo(-9.5, -55, -12, -38, -17 + hs, hemY(-17));
  hem(0, 8, 1.6);
  ctx.bezierCurveTo(12, -38, 9.5, -55, 8, -64);
  ctx.bezierCurveTo(7, -66.2, 5, -66.8, 3, -67.5);
  ctx.stroke();
}

function portraitNeck(ctx) {
  ctx.beginPath();
  ctx.moveTo(-2.1, -73);
  ctx.lineTo(-2.3, -66.5);
  ctx.quadraticCurveTo(0, -65.5, 2.3, -66.5);
  ctx.lineTo(2.1, -73);
  ctx.closePath();
  ctx.fillStyle = C.skin; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.35; ctx.stroke();
  ctx.fillStyle = 'rgba(225,190,210,0.6)';
  ctx.beginPath();
  ctx.moveTo(-2.2, -71.5); ctx.quadraticCurveTo(0, -68.4, 2.2, -71.5); ctx.lineTo(2.2, -73); ctx.lineTo(-2.2, -73); ctx.closePath();
  ctx.fill();
  // 襟
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -67.2);
    ctx.bezierCurveTo(s * 2.6, -67.6, s * 5.8, -67.2, s * 6.4, -65);
    ctx.bezierCurveTo(s * 5.4, -62.6, s * 2.2, -62.4, 0, -64.0);
    ctx.closePath();
    ctx.fillStyle = C.frill; ctx.fill();
    ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.32; ctx.stroke();
    ctx.strokeStyle = 'rgba(203,184,240,0.8)';
    ctx.setLineDash([0.4, 0.5]);
    ctx.beginPath();
    ctx.moveTo(s * 0.6, -64.6);
    ctx.bezierCurveTo(s * 2.4, -63.3, s * 5, -63.5, s * 5.7, -65.1);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // リボン
  ctx.fillStyle = C.ribbon; ctx.strokeStyle = C.ribbonLine; ctx.lineWidth = 0.3;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, -64.2);
    ctx.bezierCurveTo(s * 1.4, -66.2, s * 3.2, -65.6, s * 2.9, -64.1);
    ctx.bezierCurveTo(s * 2.6, -62.8, s * 1.2, -63.4, 0, -64.2);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.3, -63.9);
    ctx.quadraticCurveTo(s * 0.9, -62.4, s * 1.4, -60.8);
    ctx.lineTo(s * 0.6, -61.3);
    ctx.quadraticCurveTo(s * 0.4, -62.5, s * 0.1, -63.8);
    ctx.fill(); ctx.stroke();
  }
  ell(ctx, 0, -64.1, 0.7, 0.65); ctx.fill(); ctx.stroke();
}

function portraitHead(ctx, t, ex, expression) {
  // 顔
  const face = () => {
    ctx.beginPath();
    ctx.moveTo(-8.8, -88);
    ctx.lineTo(-8.8, -80);
    ctx.bezierCurveTo(-8.6, -75.6, -6.8, -72.2, -3.3, -70.4);
    ctx.quadraticCurveTo(0, -68.9, 3.3, -70.4);
    ctx.bezierCurveTo(6.8, -72.2, 8.6, -75.6, 8.8, -80);
    ctx.lineTo(8.8, -88);
    ctx.closePath();
  };
  face();
  const fg = ctx.createRadialGradient(-1.5, -79, 1.5, 0, -78, 11);
  fg.addColorStop(0, '#fffbf9'); fg.addColorStop(0.75, C.skin); fg.addColorStop(1, C.skinShade);
  ctx.fillStyle = fg; ctx.fill();
  ctx.save();
  face(); ctx.clip();
  const bs = ctx.createLinearGradient(0, -86, 0, -81.5);
  bs.addColorStop(0, 'rgba(205,180,220,0.5)'); bs.addColorStop(1, 'rgba(205,180,220,0)');
  ctx.fillStyle = bs; ctx.fillRect(-10, -88, 20, 7);
  ctx.restore();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.38;
  ctx.beginPath();
  ctx.moveTo(-8.8, -81);
  ctx.bezierCurveTo(-8.6, -75.6, -6.8, -72.2, -3.3, -70.4);
  ctx.quadraticCurveTo(0, -68.9, 3.3, -70.4);
  ctx.bezierCurveTo(6.8, -72.2, 8.6, -75.6, 8.8, -81);
  ctx.stroke();
  // ぷくっ（ふくれっ面）
  if (expression === 'pout') {
    ctx.beginPath();
    ctx.arc(7.9, -74.6, 1.6, -1.3, 1.6);
    ctx.fillStyle = C.skin; ctx.fill();
    ctx.strokeStyle = C.line; ctx.stroke();
  }

  // ほっぺ
  blush(ctx, -5.5, -74.3, 2.6, 1.35, ex.blush, true, 0.18);
  blush(ctx, 5.5, -74.3, 2.6, 1.35, ex.blush, true, 0.18);

  // 目
  const blink = blinkAmt(t, expression === 'sleepy' ? 4.2 : 3.7, expression === 'sleepy' ? 0.38 : 0.16, 7);
  let open = ex.open * (1 - blink);
  const sleepyClose = expression === 'sleepy' && nodCurve(t * 0.75 + 1.2, 5.2) > 0.82;
  const look = ex.look || 0;
  const eo = {
    open, mode: ex.mode || (sleepyClose ? 'closed' : 'normal'), star: ex.star, teary: ex.teary,
    irisScale: ex.irisScale, pupil: ex.pupil, lw: 0.3, detail: 1, tare: ex.tare ?? 0.12, lookX: look,
  };
  if (ex.star) {
    const tw = 0.85 + Math.sin(t * 6) * 0.15;
    eo.pupil = tw;
  }
  drawEye(ctx, -4.4, -77.9, 5.1, 5.9, -1, eo);
  drawEye(ctx, 4.4, -77.9, 5.1, 5.9, 1, eo);

  // 鼻
  ctx.strokeStyle = 'rgba(200,150,170,0.7)';
  ctx.lineWidth = 0.25;
  ctx.beginPath(); ctx.moveTo(0.15, -75.4); ctx.lineTo(-0.1, -74.9); ctx.stroke();

  // 口
  portraitMouth(ctx, ex.mouth, t);

  // 前髪
  ctx.beginPath();
  ctx.moveTo(-10.3, -79);
  ctx.bezierCurveTo(-10.9, -90, -6.2, -95.5, 0, -95.5);
  ctx.bezierCurveTo(6.2, -95.5, 10.9, -90, 10.3, -79);
  zigzag(ctx, [[10.3, -79], [8.9, -84.0], [7.6, -81.2], [5.9, -85.2], [3.9, -81.9], [2.2, -85.8], [0.4, -82.5],
    [-1.5, -85.7], [-3.3, -81.8], [-5.2, -85.3], [-7.0, -81.0], [-8.6, -84.1], [-10.3, -79]], 0.6);
  ctx.closePath();
  const bg = ctx.createLinearGradient(0, -95, 0, -80);
  bg.addColorStop(0, '#e9e1f8'); bg.addColorStop(0.25, '#d7cbf1'); bg.addColorStop(0.5, '#efe9fc'); bg.addColorStop(0.75, C.hair); bg.addColorStop(1, '#e2d8f6');
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = C.hairLine; ctx.lineWidth = 0.34; ctx.stroke();
  // 前髪の毛束線
  ctx.strokeStyle = 'rgba(176,160,218,0.65)';
  ctx.lineWidth = 0.28;
  ctx.beginPath();
  for (const [x0, x1, y1] of [[-6, -6.6, -82.6], [-2.5, -3, -83], [1.8, 1.0, -83.5], [5.2, 5.6, -83.2], [-8.2, -9.2, -81.5], [8.2, 9.2, -81.5]]) {
    ctx.moveTo(x0 * 0.6, -91); ctx.quadraticCurveTo(x0, -88, x1, y1);
  }
  ctx.stroke();
  // 天使の輪
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 0.75;
  ctx.beginPath(); ctx.ellipse(0, -88.6, 7.6, 3.2, 0, Math.PI * 1.08, Math.PI * 1.32); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, -88.6, 7.6, 3.2, 0, Math.PI * 1.42, Math.PI * 1.62); ctx.stroke();
  ctx.lineWidth = 0.4;
  ctx.strokeStyle = 'rgba(200,225,255,0.8)';
  ctx.beginPath(); ctx.ellipse(0, -88.2, 7.6, 3.2, 0, Math.PI * 1.72, Math.PI * 1.85); ctx.stroke();

  // 眉（前髪越しにうっすら）
  portraitBrows(ctx, ex.brow);

  // ナイトキャップ
  portraitCap(ctx, t, ex.star);
}

function portraitBrows(ctx, kind) {
  ctx.save();
  ctx.strokeStyle = 'rgba(160,138,200,0.85)';
  ctx.lineWidth = 0.42;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    let ix = s * 2.3, iy = -83.4, ox = s * 6.0, oy = -83.2, cy = -84.2;
    if (kind === 'worried') { iy = -84.9; oy = -83.0; cy = -84.4; }
    if (kind === 'up') { iy = -84.6; oy = -84.2; cy = -85.5; }
    if (kind === 'pout') { iy = -82.9; oy = -84.0; cy = -83.9; }
    if (kind === 'sharp') { iy = -83.0; oy = -84.0; cy = -83.6; }
    ctx.moveTo(ix, iy);
    ctx.quadraticCurveTo((ix + ox) / 2, cy, ox, oy);
    ctx.stroke();
  }
  ctx.restore();
}

function portraitMouth(ctx, kind, t) {
  ctx.save();
  ctx.strokeStyle = C.mouthLine;
  ctx.fillStyle = C.mouth;
  ctx.lineWidth = 0.3;
  const my = -72.6;
  ctx.beginPath();
  switch (kind) {
    case 'sleepy': {
      const b = 0.3 + Math.max(0, Math.sin(t * 1.7)) * 0.12;
      ell(ctx, 0, my + 0.1, 0.55, b); ctx.fill();
      break;
    }
    case 'smile':
      ctx.moveTo(-1.1, my - 0.2); ctx.quadraticCurveTo(0, my + 0.7, 1.1, my - 0.2); ctx.stroke();
      break;
    case 'open':
      ctx.moveTo(-1.4, my - 0.4); ctx.quadraticCurveTo(0, my - 0.7, 1.4, my - 0.4);
      ctx.quadraticCurveTo(1.0, my + 1.6, 0, my + 1.7); ctx.quadraticCurveTo(-1.0, my + 1.6, -1.4, my - 0.4);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f6b1c0';
      ell(ctx, 0, my + 1.05, 0.75, 0.45); ctx.fill();
      break;
    case 'pout':
      ctx.moveTo(-0.9, my + 0.3); ctx.quadraticCurveTo(-0.3, my - 0.6, 0.2, my - 0.3); ctx.quadraticCurveTo(0.6, my - 0.1, 0.9, my + 0.3); ctx.stroke();
      break;
    case 'wobble':
      ctx.moveTo(-1.3, my + 0.1);
      ctx.bezierCurveTo(-0.9, my - 0.6, -0.4, my + 0.6, 0, my);
      ctx.bezierCurveTo(0.4, my - 0.6, 0.9, my + 0.6, 1.3, my + 0.1);
      ctx.stroke();
      break;
    case 'o':
      ell(ctx, 0, my + 0.2, 0.7, 0.95); ctx.fill(); ctx.stroke();
      break;
    case 'tiny':
    default:
      ctx.moveTo(-0.7, my); ctx.quadraticCurveTo(0, my + 0.4, 0.7, my - 0.1); ctx.stroke();
  }
  ctx.restore();
}

function portraitCap(ctx, t, shine) {
  const ps = Math.sin(t * 1.6) * 0.7;
  const pd = Math.abs(Math.sin(t * 1.6 + 0.4)) * 0.4;
  ctx.beginPath();
  ctx.moveTo(11.1, -86.8);
  ctx.bezierCurveTo(12.5, -96.5, 6.4, -101.3, -1, -101.2);
  ctx.bezierCurveTo(-8.5, -101, -14 + ps * 0.3, -97.6, -17.4 + ps, -91.5);
  ctx.bezierCurveTo(-19 + ps, -88.6, -19.6 + ps, -86, -18.6 + ps, -83.6 + pd);
  ctx.bezierCurveTo(-16.6 + ps * 0.5, -86.4, -14.2, -89.4, -11.4, -89.4);
  ctx.lineTo(-11.1, -86.8);
  ctx.quadraticCurveTo(0, -97.4, 11.1, -86.8);
  ctx.closePath();
  const cg = ctx.createLinearGradient(-10, -101, 6, -86);
  cg.addColorStop(0, '#f4effd'); cg.addColorStop(0.6, C.cap); cg.addColorStop(1, C.capShade);
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.4; ctx.stroke();
  // しわ
  ctx.strokeStyle = 'rgba(176,160,218,0.7)';
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  ctx.moveTo(4, -96.5); ctx.quadraticCurveTo(0, -98, -6, -98.5);
  ctx.moveTo(-6, -97); ctx.quadraticCurveTo(-11, -95.5, -15 + ps, -89);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.moveTo(6.5, -97); ctx.quadraticCurveTo(2, -100.2, -4, -100); ctx.stroke();
  // 星柄
  ctx.fillStyle = 'rgba(255,240,200,0.95)';
  [[5, -95.5, 0.9], [-3, -97.8, 0.7], [-10.5, -95, 0.65], [1, -98.6, 0.55], [8.5, -93.5, 0.5]].forEach(([px, py, r], i) => {
    star5Path(ctx, px, py, r, r * 0.45, i * 0.6); ctx.fill();
  });
  // フリルのバンド
  ctx.beginPath();
  ctx.moveTo(-11.4, -85.8);
  ctx.quadraticCurveTo(0, -96.6, 11.4, -85.8);
  ctx.lineTo(11.1, -87.9);
  ctx.quadraticCurveTo(0, -98.8, -11.1, -87.9);
  ctx.closePath();
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.3; ctx.stroke();
  // スカラップ
  ctx.beginPath();
  const N = 12;
  for (let i = 0; i < N; i++) {
    const p0 = i / N, p1 = (i + 1) / N, pm = (p0 + p1) / 2;
    const q = (p) => {
      const x = -11.4 + 22.8 * p;
      const y = (1 - p) * (1 - p) * -85.8 + 2 * (1 - p) * p * -96.6 + p * p * -85.8;
      return [x, y];
    };
    const [x0, y0] = q(p0), [xm, ym] = q(pm), [x1, y1] = q(p1);
    if (i === 0) ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(xm, ym + 1.5, x1, y1);
  }
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.stroke();
  // ぽんぽん
  drawStarPom(ctx, -18.6 + ps, -82.6 + pd, 2.5, Math.sin(t * 1.3) * 0.25, 0.3, shine ? 1.7 : 1);
}

function portraitSleeve(ctx, sd, t) {
  const fl = Math.sin(t * 1.3 + sd) * 0.35;
  // ぶかぶかの袖（下に垂れる袖口）
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(sd * 6.6, -66.3);
    ctx.bezierCurveTo(sd * 10.6, -66.7, sd * 12.4, -62.5, sd * 12.4, -57.5);
    ctx.bezierCurveTo(sd * 12.6 + fl * 0.5, -51.5, sd * 14.0 + fl, -45.5, sd * 13.4 + fl, -40.6);
    ctx.quadraticCurveTo(sd * 9.6, -41.2, sd * 5.6, -48.4);
    ctx.bezierCurveTo(sd * 6.8, -52.5, sd * 7.0, -57.5, sd * 6.0, -61.5);
    ctx.closePath();
  };
  body();
  const g = ctx.createLinearGradient(sd * 6, -66, sd * 13, -44);
  g.addColorStop(0, C.gown); g.addColorStop(0.6, '#e8defa'); g.addColorStop(1, '#d6c8f2');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.42; ctx.stroke();
  // しわ
  ctx.save();
  body(); ctx.clip();
  ctx.strokeStyle = 'rgba(178,158,226,0.75)';
  ctx.lineWidth = 0.32;
  ctx.beginPath();
  ctx.moveTo(sd * 8.6, -63.5); ctx.quadraticCurveTo(sd * 10.8, -58, sd * 10.4, -52);
  ctx.moveTo(sd * 11.6, -52); ctx.quadraticCurveTo(sd * 12.2, -47, sd * 11.6 + fl, -42);
  ctx.moveTo(sd * 8.6, -50); ctx.quadraticCurveTo(sd * 9.6, -46.5, sd * 9.0, -43.5);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(sd * 7.8, -65.2); ctx.quadraticCurveTo(sd * 11.4, -63.5, sd * 11.6, -57); ctx.stroke();
  ctx.restore();
  // 指先（袖から半分だけ）
  ctx.fillStyle = C.skin;
  ctx.strokeStyle = C.line; ctx.lineWidth = 0.28;
  for (let i = 0; i < 3; i++) {
    ell(ctx, sd * (5.0 - i * 0.15), -49.4 + i * 0.95, 0.95, 0.6, sd * 0.25);
    ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(245,170,190,0.6)';
  ell(ctx, sd * 4.3, -49.4, 0.32, 0.26); ctx.fill();
  // 袖口のフリル（開口部に沿って）
  const lx = (p) => sd * (13.4 + fl * (1 - p) - 7.8 * p), ly = (p) => -40.6 - 7.8 * p + Math.sin(p * Math.PI) * 1.6;
  ctx.beginPath();
  ctx.moveTo(lx(0), ly(0));
  const n = 6;
  for (let i = 0; i < n; i++) {
    const p1 = (i + 1) / n, pm = (i + 0.5) / n;
    ctx.quadraticCurveTo(lx(pm) - sd * 0.5, ly(pm) + 1.5, lx(p1), ly(p1));
  }
  for (let i = n; i >= 0; i--) { const p = i / n; ctx.lineTo(lx(p) + sd * 0.3, ly(p) - 1.0); }
  ctx.closePath();
  ctx.fillStyle = C.frill; ctx.fill();
  ctx.strokeStyle = C.lineSoft; ctx.lineWidth = 0.3; ctx.stroke();
}

function portraitSideLocks(ctx, t) {
  for (const sd of [-1, 1]) {
    const s1 = Math.sin(t * 1.2 + sd) * 0.7;
    const s2 = Math.sin(t * 1.5 + sd * 2) * 0.9;
    const g = ctx.createLinearGradient(0, -86, 0, -52);
    g.addColorStop(0, C.hair); g.addColorStop(0.6, C.hairMid); g.addColorStop(1, 'rgba(214,226,255,0)');
    // 太い束
    ctx.beginPath();
    ctx.moveTo(sd * 10.2, -86);
    ctx.bezierCurveTo(sd * 12.2, -78, sd * 11.2 + s1 * 0.5, -70, sd * 12.8 + s1, -62);
    ctx.quadraticCurveTo(sd * 13.6 + s2, -57, sd * 12.4 + s2, -52.5);
    ctx.quadraticCurveTo(sd * 11.4 + s1, -57, sd * 10.4 + s1, -60);
    ctx.quadraticCurveTo(sd * 9.8 + s1 * 0.5, -64.5, sd * 9.4, -69);
    ctx.bezierCurveTo(sd * 8.6, -74, sd * 8.6, -78, sd * 8.2, -82);
    ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    const sg = ctx.createLinearGradient(0, -86, 0, -52);
    sg.addColorStop(0, C.hairLine); sg.addColorStop(0.7, 'rgba(156,137,196,0.6)'); sg.addColorStop(1, 'rgba(156,137,196,0)');
    ctx.strokeStyle = sg; ctx.lineWidth = 0.34; ctx.stroke();
    // 細い束（顔の横）
    ctx.beginPath();
    ctx.moveTo(sd * 8.6, -82);
    ctx.quadraticCurveTo(sd * 9.3, -76, sd * 8.6 + s1 * 0.4, -71.2);
    ctx.quadraticCurveTo(sd * 8.2, -75, sd * 7.7, -80);
    ctx.closePath();
    ctx.fillStyle = C.hair; ctx.fill();
    ctx.strokeStyle = C.hairLine; ctx.stroke();
    // ハイライト
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(sd * 10.6, -80); ctx.quadraticCurveTo(sd * 11, -72, sd * 11.6 + s1, -64); ctx.stroke();
    // 毛先の星屑
    for (let i = 0; i < 4; i++) {
      const p = fract(t * 0.25 + rnd(i * 3 + (sd > 0 ? 40 : 0)));
      sparkle(ctx, sd * (12.4 + Math.sin(t + i) * 1.2) + s2, -54 + p * 8, 0.5 + rnd(i) * 0.6, i % 2 ? C.star : C.blue, Math.sin(p * Math.PI));
    }
  }
}

function portraitFx(ctx, t, ex, expression) {
  if (ex.teary) {
    for (const sd of [-1, 1]) {
      const p = fract(t * 0.45 + (sd > 0 ? 0.5 : 0));
      drawTear(ctx, sd * 6.2, -75.6 + p * 4.5, 0.65, Math.sin(p * Math.PI));
    }
  }
  if (expression === 'sleepy') {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const p = fract(t * 0.18 + i / 3);
      ctx.globalAlpha *= Math.sin(p * Math.PI) * 0.85;
      ctx.fillStyle = '#e3dcff';
      ctx.font = `bold ${3 + p * 2.5}px sans-serif`;
      ctx.fillText('z', 13 + p * 7 + Math.sin(t + i) * 1, -92 - p * 9);
      ctx.globalAlpha /= Math.max(0.001, Math.sin(p * Math.PI) * 0.85);
    }
    ctx.restore();
  }
  if (expression === 'happy') {
    for (let i = 0; i < 3; i++) {
      const p = fract(t * 0.3 + i / 3);
      const x = (i - 1) * 9 + Math.sin(t * 1.5 + i) * 1.5 + 2;
      const y = -96 - p * 8;
      heart(ctx, x + (i === 1 ? 10 : 0), y, 1.0 + i * 0.2, Math.sin(p * Math.PI) * 0.9);
    }
  }
  if (expression === 'surprised') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,246,216,0.95)';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    for (const [a, r] of [[-0.9, 0], [-0.55, 0], [-0.2, 0]]) {
      const cx = 12, cy = -92;
      ctx.moveTo(cx + Math.cos(a) * 2, cy + Math.sin(a) * 2 + r);
      ctx.lineTo(cx + Math.cos(a) * 4.5, cy + Math.sin(a) * 4.5 + r);
    }
    ctx.stroke();
    ctx.restore();
  }
  if (expression === 'pout') {
    ctx.save();
    ctx.strokeStyle = 'rgba(245,165,190,0.9)';
    ctx.lineWidth = 0.4;
    const p = 0.6 + Math.sin(t * 4) * 0.15;
    ctx.beginPath();
    ctx.arc(12.5, -90, 1.6 * p, Math.PI * 0.9, Math.PI * 1.6);
    ctx.moveTo(14.5, -88.4); ctx.arc(14.8, -90.3, 1.6 * p, Math.PI * 0.6, Math.PI * 1.1);
    ctx.stroke();
    ctx.restore();
  }
  if (ex.star) {
    for (let i = 0; i < 7; i++) {
      const a = t * 0.8 + (i * TAU) / 7;
      const r = 16 + Math.sin(t * 2 + i) * 2;
      sparkle(ctx, Math.cos(a) * r, -82 + Math.sin(a) * r * 0.75, 1 + (Math.sin(t * 5 + i * 1.7) * 0.5 + 0.5) * 1.3, C.star, 0.9);
    }
    // 目の輝き
    for (const sd of [-1, 1]) {
      const tw = Math.sin(t * 7 + sd) * 0.5 + 0.5;
      sparkle(ctx, sd * 6.6, -80.6, 0.9 + tw * 0.9, '#ffffff', 0.9);
    }
  }
}

function heart(ctx, x, y, r, a) {
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.fillStyle = '#f7b7cb';
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.6, y - r * 0.2, x - r * 0.8, y - r * 1.4, x, y - r * 0.5);
  ctx.bezierCurveTo(x + r * 0.8, y - r * 1.4, x + r * 1.6, y - r * 0.2, x, y + r * 0.9);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- lines
export const LINES = {
  start: ['ねむい…けど、がんばる…', 'モフ、いっしょにいこ…？', 'まくら、ぎゅってするね…', 'こわいゆめ…はらっちゃお…', 'ふぁ…よるのおさんぽ…'],
  levelup: ['えへへ…つよくなった…？', 'ほしのかけら…あったかい…', 'ほめて…？', 'もっと…がんばれそう…', 'きらきら…ネムのだよ…'],
  combo: ['えへへ…みてた…？', 'ネム、すごい…？ほめて…', 'まくらパンチ…きいた…？', 'まだまだ…いけるもん…', 'ふふ…ぜんぶ、ぽふってした…'],
  hurt: ['やだぁ…いたい…', 'ふぇっ…', 'うぅ…ぶたないで…', 'いたいの…とんでけ…', 'ひゃっ…'],
  lowLight: ['ひかり…へってる…', 'くらいの…こわい…', 'モフ…はなれないでね…', 'まだ…ねちゃだめ…', 'うぅ…さむい…'],
  bossSpawn: ['おっきいの…きた…', 'こ、こわくないもん…', 'ないてるの…？おつきさま…', 'モフ…ぎゅってしてて…', 'ネム…にげない…よ…'],
  victory: ['あさだ…！えへへ…', 'おひさま…おはよ…', 'がんばった…ほめて…', 'ねむ…もう、ねていい…？', 'よる、まもれた…ね…'],
  gameover: ['ふぇ…めが…さめちゃった…', 'うぅ…もういっかい…', 'ふぇぇ…モフ…', 'ゆめ…おわっちゃった…', 'つぎは…まけない…もん…'],
  idle: ['…すぅ…すぅ…', 'むにゃ…マシュマロ…', 'こっくり…はっ…', 'じかん…とまってる…', 'モフ…あったかい…', 'ふぁ…あくび…でた…'],
};

const LINE_EXPR = {
  start: 'sleepy', levelup: 'smile', combo: 'happy', hurt: 'teary', lowLight: 'teary',
  bossSpawn: 'surprised', victory: 'happy', gameover: 'teary', idle: 'sleepy',
};
// 一部のセリフは個別の表情に
const LINE_EXPR_OVERRIDE = {
  'こ、こわくないもん…': 'pout', 'まだまだ…いけるもん…': 'pout', 'ネム…にげない…よ…': 'awake',
  'つぎは…まけない…もん…': 'pout', 'ふぁ…よるのおさんぽ…': 'smile', 'こっくり…はっ…': 'surprised',
  'ひゃっ…': 'surprised', 'まくらパンチ…きいた…？': 'smile',
};
const COOLDOWN = { start: 0.5, levelup: 2, combo: 6, hurt: 3.5, lowLight: 12, bossSpawn: 1, victory: 0.5, gameover: 0.5, idle: 9 };
const PRIORITY = { bossSpawn: 1, victory: 1, gameover: 1, start: 1 };
const lastSaid = {};
const lastIdx = {};
let lastAny = -1e9;

export function sayLine(game, key) {
  const arr = LINES[key];
  if (!game || !arr || !arr.length) return null;
  const now = game.realTime || 0;
  const cd = COOLDOWN[key] ?? 4;
  if (lastSaid[key] !== undefined && now >= lastSaid[key] && now - lastSaid[key] < cd) return null;
  if (!PRIORITY[key] && now >= lastAny && now - lastAny < 1.5) return null;
  let i = Math.floor(Math.random() * arr.length);
  if (arr.length > 1 && i === lastIdx[key]) i = (i + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length;
  lastIdx[key] = i;
  lastSaid[key] = now;
  lastAny = now;
  const text = arr[i];
  const expression = LINE_EXPR_OVERRIDE[text] || LINE_EXPR[key] || 'smile';
  game.ui?.say?.('nemu', text, expression);
  return text;
}
