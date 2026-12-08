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

// ================================================================ modern style core
// 新しい絵柄（今どきのイラスト風）の共通部品。線は部位ごとの色付き・入り抜き。
const N = {
  hair: '#f6f2fe', hairMid: '#e3d9f7', hairShade: '#b7a5e2', hairDeep: '#8f7bc4', hairLine: '#76619f', hairHi: '#ffffff',
  skin: '#fff6f4', skinMid: '#fde9ea', skinLine: '#b4767c', skinShadeRGB: '146,124,212',
  cheek: '242,140,166',
  gown: '#f1eafd', gownMid: '#ddd0f6', gownDeep: '#b7a3e4', gownLine: '#8670b8', lace: '#fefcff',
  chiffonRGB: '222,208,250', ribbon: '#eab5cf', ribbonLine: '#b07a98',
  lash: '#2b1f4c', lashIn: '#7a5a92', lipLine: '#b4607a', lip: '#e48ea2', mouthIn: '#8e3f58',
  gold: '#f2d48c', goldLine: '#c59a4c',
};

const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function cub(a, b, c, d, n = 12) {
  const o = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, m = 1 - t;
    const A = m * m * m, B = 3 * m * m * t, Cc = 3 * m * t * t, D = t * t * t;
    o.push([A * a[0] + B * b[0] + Cc * c[0] + D * d[0], A * a[1] + B * b[1] + Cc * c[1] + D * d[1]]);
  }
  return o;
}

// 入り抜きの線（塗りで描く）。pts=中心線、w=最大太さ、s0/s1=始点/終点の太さ比
function taper(ctx, pts, w, s0 = 0.1, s1 = 0.1, pw = 0.6) {
  const n = pts.length;
  if (n < 2) return;
  const L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const t = i / (n - 1);
    const base = s0 + (s1 - s0) * t;
    const k = base + (1 - base) * Math.pow(Math.sin(Math.PI * t), pw);
    const hw = w * k * 0.5;
    L.push([pts[i][0] - dy * hw, pts[i][1] + dx * hw]);
    R.push([pts[i][0] + dy * hw, pts[i][1] - dx * hw]);
  }
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(L[i][0], L[i][1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  ctx.fill();
}

// 太さを持つ中心線（[x,y,hw] の列）→ 輪郭点
function outline(samples) {
  const n = samples.length, L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const [x, y, hw] = samples[i];
    L.push([x - dy * hw, y + dx * hw]);
    R.push([x + dy * hw, y - dx * hw]);
  }
  const s = samples[0], e = samples[n - 1];
  const d0 = Math.hypot(samples[1][0] - s[0], samples[1][1] - s[1]) || 1;
  const d1 = Math.hypot(e[0] - samples[n - 2][0], e[1] - samples[n - 2][1]) || 1;
  return {
    L, R,
    c0: [s[0] - (samples[1][0] - s[0]) / d0 * s[2] * 1.25, s[1] - (samples[1][1] - s[1]) / d0 * s[2] * 1.25],
    c1: [e[0] + (e[0] - samples[n - 2][0]) / d1 * e[2] * 1.25, e[1] + (e[1] - samples[n - 2][1]) / d1 * e[2] * 1.25],
  };
}
function outlinePath(ctx, o, cap0 = true, cap1 = true) {
  const { L, R } = o, n = L.length;
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(L[i][0], L[i][1]);
  if (cap1) ctx.quadraticCurveTo(o.c1[0], o.c1[1], R[n - 1][0], R[n - 1][1]);
  else ctx.lineTo(R[n - 1][0], R[n - 1][1]);
  for (let i = n - 2; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  if (cap0) ctx.quadraticCurveTo(o.c0[0], o.c0[1], L[0][0], L[0][1]);
  ctx.closePath();
}

// 2 関節の IK。bend=±1 で肘（膝）の向き
function ik(S, T, a, b, bend) {
  const dx = T[0] - S[0], dy = T[1] - S[1];
  const d = Math.hypot(dx, dy) || 1;
  const dd = clamp(d, Math.abs(a - b) + 0.05, a + b - 0.05);
  const W = [S[0] + dx / d * dd, S[1] + dy / d * dd];
  const ca = (a * a + dd * dd - b * b) / (2 * a * dd);
  const e = Math.atan2(dy, dx) + bend * Math.acos(clamp(ca, -1, 1));
  return { E: [S[0] + Math.cos(e) * a, S[1] + Math.sin(e) * a], W };
}

// 肌パーツの塗り：ベース＋青紫のセル影（影側 = 右下）＋色線
function skinFill(ctx, pathFn, lw, shadeFn, lineA = 1) {
  pathFn();
  ctx.fillStyle = N.skin;
  ctx.fill();
  if (shadeFn) {
    ctx.save();
    pathFn();
    ctx.clip();
    ctx.fillStyle = `rgba(${N.skinShadeRGB},0.26)`;
    shadeFn();
    ctx.restore();
  }
  if (!(lw > 0)) return;
  pathFn();
  ctx.globalAlpha *= lineA;
  ctx.strokeStyle = N.skinLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.globalAlpha /= lineA;
}

// 髪の毛束（葉形）。根元 (x0,y0) → 毛先 (x1,y1)、w=根元の太さ、b1/b2=曲がり（長さ比）
function lockPts(x0, y0, x1, y1, w, b1, b2 = b1, n = 12) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const sp = cub([x0, y0], [x0 + dx * 0.33 + nx * b1 * len, y0 + dy * 0.33 + ny * b1 * len],
    [x0 + dx * 0.68 + nx * b2 * len, y0 + dy * 0.68 + ny * b2 * len], [x1, y1], n);
  return sp.map((p, i) => {
    const t = i / n;
    return [p[0], p[1], w * 0.5 * Math.pow(1 - t, 0.85) * (1 + 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.4)))];
  });
}
// 毛束を描く。o: {fade:毛先の透け, line, hi, dark}
function hairLock(ctx, x0, y0, x1, y1, w, b1, b2, lw, o = {}) {
  const sp = lockPts(x0, y0, x1, y1, w, b1, b2);
  const ol = outline(sp);
  const n = sp.length - 1;
  const fade = o.fade ?? 0;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const base = o.dark ? N.hairMid : N.hair;
  g.addColorStop(0, o.dark ? N.hairShade : N.hairMid);
  g.addColorStop(0.35, base);
  g.addColorStop(1, fade ? `rgba(214,200,246,${1 - fade})` : N.hairMid);
  outlinePath(ctx, ol, true, false);
  ctx.fillStyle = g;
  ctx.fill();
  if (!o.cheap) {
  // 影（右側）
  ctx.save();
  ctx.clip();
  const sh = sp.map(([x, y, hw], i) => [x, y, hw]);
  const so = outline(sh.map(([x, y, hw]) => [x, y, hw]));
  ctx.beginPath();
  ctx.moveTo(so.R[0][0], so.R[0][1]);
  for (let i = 1; i <= n; i++) ctx.lineTo(so.R[i][0], so.R[i][1]);
  for (let i = n; i >= 0; i--) ctx.lineTo(sp[i][0] - (so.R[i][0] - sp[i][0]) * 0.05, sp[i][1] - (so.R[i][1] - sp[i][1]) * 0.05);
  ctx.closePath();
  const gs = ctx.createLinearGradient(x0, y0, x1, y1);
  gs.addColorStop(0, `rgba(120,98,196,${o.dark ? 0.45 : 0.3})`);
  gs.addColorStop(1, `rgba(120,98,196,${0.18 * (1 - fade)})`);
  ctx.fillStyle = gs;
  ctx.fill();
  // ハイライト筋
  if (o.hi !== false) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const hp = [];
    for (let i = 1; i < n * 0.55; i++) hp.push([lerp(sp[i][0], ol.L[i][0], 0.45), lerp(sp[i][1], ol.L[i][1], 0.45)]);
    if (hp.length > 1) taper(ctx, hp, w * 0.16, 0.1, 0.1, 0.8);
  }
  ctx.restore();
  }
  // リムライト（画面右側のふち）
  if (o.rim) {
    ctx.fillStyle = 'rgba(244,240,255,0.9)';
    const rp = ol.R.slice(1, Math.ceil(n * 0.8)).map(([x, y], i) => [lerp(x, sp[i + 1][0], 0.18), lerp(y, sp[i + 1][1], 0.18)]);
    if (rp.length > 1) taper(ctx, rp, lw * 2.2, 0.1, 0.05, 0.5);
  }
  // 線（両側、毛先へ細く）
  if (o.line !== false) {
    ctx.fillStyle = fade ? `rgba(118,97,159,${0.9})` : N.hairLine;
    const Lp = ol.L.slice(0, Math.ceil(n * (fade ? 0.75 : 1)) + 1);
    const Rp = ol.R.slice(0, Math.ceil(n * (fade ? 0.75 : 1)) + 1);
    taper(ctx, Lp.concat([[x1, y1]]), lw, 0.5, 0.05, 0.4);
    taper(ctx, Rp.concat([[x1, y1]]), lw * 1.15, 0.5, 0.05, 0.4);
  }
}

function softSpot(ctx, x, y, rx, ry, rgb, a) {
  if (a <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- anime eye
// 目の幅 w を 1 とするローカル座標（+x = 目尻側）。side=-1: 画面左の目、1: 右の目
// p: {top:上まぶたの高さ(負で開く), bot, look(画面方向 -1..1), lookY, star, teary, irisS, detail}
function animeEye(ctx, cx, cy, w, side, p) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(w * side, w);
  const top = p.top, bot = p.bot ?? 0.24;
  const I = [-0.5, 0.07], O = [0.53, -0.11];
  const detail = p.detail !== false;
  if (top > 0.04) {
    // 閉じ目：下に弧を描くまつ毛の線
    const pts = cub(I, [-0.2, 0.24], [0.25, 0.2], O, 14);
    ctx.fillStyle = N.lash;
    taper(ctx, pts.concat([[O[0] + 0.12, O[1] - 0.02]]), 0.1, 0.2, 0.05, 0.5);
    if (detail) {
      ctx.fillStyle = N.lashIn;
      for (const tt of [0.6, 0.78, 0.92]) {
        const q = pts[Math.round(tt * 14)];
        taper(ctx, [q, [q[0] + 0.04, q[1] + 0.08], [q[0] + 0.07, q[1] + 0.13]], 0.035, 0.8, 0.05);
      }
    }
    ctx.restore();
    return;
  }
  const c1 = [-0.26, top + 0.03], c2 = [0.24, top - 0.05];
  const eyePath = () => {
    ctx.beginPath();
    ctx.moveTo(I[0], I[1]);
    ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], O[0], O[1]);
    ctx.bezierCurveTo(0.3, bot, -0.22, bot + 0.03, I[0], I[1]);
    ctx.closePath();
  };
  // アイシャドウ（大人っぽいほんのりピンク）
  softSpot(ctx, 0.18, top - 0.02, 0.62, 0.3, '232,150,192', 0.3);
  // 白目
  eyePath();
  const gw = ctx.createLinearGradient(0, top - 0.1, 0, bot);
  gw.addColorStop(0, '#d5c9ee');
  gw.addColorStop(0.5, '#fbf9ff');
  gw.addColorStop(1, '#ffffff');
  ctx.fillStyle = gw;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // 虹彩
  const s = p.irisS || 1;
  const ix = clamp(p.look || 0, -1, 1) * side * 0.19, iy = 0.05 + (p.lookY || 0) * 0.06;
  const rx = 0.27 * s, ry = 0.38 * s;
  const gi = ctx.createLinearGradient(0, iy - ry, 0, iy + ry);
  gi.addColorStop(0, '#24195e');
  gi.addColorStop(0.3, '#5340bd');
  gi.addColorStop(0.52, '#8a7ff4');
  gi.addColorStop(0.74, '#6cc4f8');
  gi.addColorStop(1, '#ffe39a');
  ell(ctx, ix, iy, rx, ry);
  ctx.fillStyle = gi;
  ctx.fill();
  if (detail) {
    // 放射状の筋
    ctx.strokeStyle = 'rgba(236,244,255,0.28)';
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + 0.2;
      const ca = Math.cos(a), sa = Math.sin(a);
      ctx.moveTo(ix + ca * rx * 0.42, iy + sa * ry * 0.42);
      ctx.lineTo(ix + ca * rx * (0.8 + (i % 3) * 0.06), iy + sa * ry * (0.8 + (i % 3) * 0.06));
    }
    ctx.stroke();
    // 下半分のきらめく粒
    ctx.fillStyle = 'rgba(255,250,225,0.55)';
    for (let i = 0; i < 5; i++) {
      const a = 0.5 + i * 0.5;
      ell(ctx, ix + Math.cos(a) * rx * 0.66, iy + Math.sin(a) * ry * 0.6 + ry * 0.12, 0.016, 0.016);
      ctx.fill();
    }
  }
  // 虹彩のふち
  ell(ctx, ix, iy, rx, ry);
  ctx.strokeStyle = 'rgba(40,28,96,0.85)';
  ctx.lineWidth = 0.035;
  ctx.stroke();
  // 瞳孔
  const pr = p.star ? 0.7 : 1;
  ell(ctx, ix, iy + 0.01, 0.085 * s * pr, 0.15 * s * pr);
  ctx.fillStyle = '#231a52';
  ctx.fill();
  if (p.star) {
    ctx.fillStyle = '#fffbe6';
    sparklePath(ctx, ix, iy + 0.02, 0.13 * s, 0.2);
    ctx.fill();
  }
  // まぶたの落ち影
  const gl = ctx.createLinearGradient(0, top - 0.12, 0, top + 0.3);
  gl.addColorStop(0, 'rgba(58,40,124,0.62)');
  gl.addColorStop(1, 'rgba(58,40,124,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(-0.6, top - 0.3, 1.3, 0.62);
  // 下側の反射光
  ctx.globalCompositeOperation = 'lighter';
  ell(ctx, ix + 0.02 * side, iy + ry * 0.6, rx * 0.68, ry * 0.24);
  ctx.fillStyle = 'rgba(255,226,170,0.35)';
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  // ハイライト（光源は画面左上）
  const hx = -side;
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ell(ctx, ix + hx * 0.095, iy - 0.06, 0.075 * s, 0.1 * s, -0.3 * hx);
  ctx.fill();
  ell(ctx, ix - hx * 0.11, iy + 0.15, 0.036 * s, 0.036 * s);
  ctx.fill();
  if (detail) {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ell(ctx, ix + hx * 0.02, iy + 0.22, 0.02, 0.02);
    ctx.fill();
  }
  if (p.teary) {
    ctx.fillStyle = 'rgba(235,248,255,0.85)';
    taper(ctx, cub([-0.35, bot - 0.02], [-0.1, bot + 0.02], [0.2, bot - 0.01], [0.4, bot - 0.08], 10), 0.06, 0.1, 0.1);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ell(ctx, ix - hx * 0.05, iy + 0.25, 0.05, 0.03);
    ctx.fill();
  }
  ctx.restore();
  // 二重の線
  if (detail) {
    ctx.fillStyle = 'rgba(180,118,124,0.6)';
    const ct = Math.min(top, -0.12);
    taper(ctx, cub([-0.28, ct - 0.08], [-0.02, ct - 0.2], [0.3, ct - 0.19], [0.6, -0.26], 10), 0.035, 0.1, 0.3);
  }
  // 上まぶたのライン（太く、目尻で跳ねる）
  const up = cub(I, c1, c2, O, 16);
  const n = up.length;
  const edge = [], outer = [];
  for (let i = 0; i < n; i++) {
    const a = up[Math.max(0, i - 1)], b = up[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const t = i / (n - 1);
    const th = 0.025 + 0.12 * sstep(0.05, 0.7, t);
    edge.push([up[i][0] - dy * 0.012, up[i][1] + dx * 0.012]);
    outer.push([up[i][0] + dy * th, up[i][1] - dx * th]);
  }
  const lg = ctx.createLinearGradient(-0.5, 0, 0.6, 0);
  lg.addColorStop(0, N.lashIn);
  lg.addColorStop(0.35, N.lash);
  lg.addColorStop(1, '#22183e');
  ctx.fillStyle = lg;
  ctx.beginPath();
  ctx.moveTo(edge[0][0], edge[0][1]);
  for (let i = 1; i < n; i++) ctx.lineTo(edge[i][0], edge[i][1]);
  ctx.quadraticCurveTo(O[0] + 0.1, O[1] - 0.0, O[0] + 0.2, O[1] - 0.1); // 跳ね
  ctx.quadraticCurveTo(O[0] + 0.06, O[1] - 0.1, outer[n - 1][0], outer[n - 1][1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(outer[i][0], outer[i][1]);
  ctx.closePath();
  ctx.fill();
  if (detail) {
    // 目尻のまつ毛 2 本
    for (const [tt, dx, dy] of [[0.78, 0.1, -0.12], [0.92, 0.16, -0.1]]) {
      const q = up[Math.round(tt * (n - 1))];
      taper(ctx, [[q[0], q[1] - 0.06], [q[0] + dx * 0.6, q[1] + dy * 0.9 - 0.04], [q[0] + dx, q[1] + dy - 0.02]], 0.05, 0.8, 0.05);
    }
  }
  // 下まつ毛
  const lo = cub(O, [0.3, bot], [-0.22, bot + 0.03], I, 14);
  ctx.fillStyle = 'rgba(106,78,138,0.8)';
  taper(ctx, lo.slice(0, 10), 0.04, 0.6, 0.05, 0.5);
  if (detail) {
    for (const k of [2, 4, 6]) {
      const q = lo[k];
      taper(ctx, [q, [q[0] + 0.03, q[1] + 0.06], [q[0] + 0.05, q[1] + 0.1]], 0.025, 0.9, 0.05);
    }
    // 目頭
    ctx.fillStyle = 'rgba(214,128,146,0.7)';
    taper(ctx, [[I[0] + 0.1, I[1] - 0.02], [I[0], I[1]], [I[0] - 0.02, I[1] + 0.04]], 0.04, 0.3, 0.3);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- pillow (modern)
function pillow2(ctx, cx, cy, w, h, rot, lw, squish = 0, detail = true) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(1 + squish * 0.07, 1 - squish * 0.1);
  const hw = w / 2, hh = h / 2;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-hw, -hh);
    ctx.bezierCurveTo(-hw * 0.4, -hh * 1.28, hw * 0.4, -hh * 1.28, hw, -hh);
    ctx.bezierCurveTo(hw * 1.16, -hh * 0.4, hw * 1.16, hh * 0.4, hw, hh);
    ctx.bezierCurveTo(hw * 0.4, hh * 1.28, -hw * 0.4, hh * 1.28, -hw, hh);
    ctx.bezierCurveTo(-hw * 1.16, hh * 0.4, -hw * 1.16, -hh * 0.4, -hw, -hh);
    ctx.closePath();
  };
  // フリル（角から少しはみ出すレース）
  if (detail) {
    ctx.save();
    ctx.scale(1.07, 1.11);
    path();
    ctx.fillStyle = 'rgba(253,251,255,0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(134,112,184,0.5)';
    ctx.lineWidth = lw * 0.7;
    ctx.setLineDash([lw * 1.2, lw * 1.0]);
    ctx.stroke();
    ctx.restore();
  }
  path();
  const g = ctx.createRadialGradient(-hw * 0.3, -hh * 0.4, h * 0.05, 0, 0, w * 0.62);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#f4effd');
  g.addColorStop(1, '#cdbfee');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // セル影
  ctx.fillStyle = 'rgba(120,98,196,0.22)';
  ctx.beginPath();
  ctx.ellipse(hw * 0.35, hh * 0.7, hw * 1.0, hh * 0.55, -0.1, 0, TAU);
  ctx.fill();
  if (detail) {
    ctx.fillStyle = 'rgba(242,212,140,0.85)';
    star5Path(ctx, -hw * 0.42, -hh * 0.05, h * 0.11, h * 0.05, 0.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,222,250,0.8)';
    ctx.beginPath();
    ctx.arc(hw * 0.4, hh * 0.1, h * 0.12, 0, TAU);
    ctx.arc(hw * 0.46, hh * 0.04, h * 0.1, 0, TAU, true);
    ctx.fill('evenodd');
  }
  ctx.restore();
  path();
  ctx.strokeStyle = N.gownLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.fillStyle = 'rgba(134,112,184,0.6)';
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    taper(ctx, cub([sx * hw * 0.95, sy * hh * 0.92], [sx * hw * 0.8, sy * hh * 0.7], [sx * hw * 0.72, sy * hh * 0.62], [sx * hw * 0.6, sy * hh * 0.6], 6), lw * 0.9, 0.6, 0.05);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- hand
// W=手首, ang=指先の向き, o: {curl 0..1, flip(親指側 ±1), len}
function drawHand(ctx, W, ang, o, lw) {
  const curl = o.curl ?? 0.3;
  const hs = o.size ?? 1.2;
  ctx.save();
  ctx.translate(W[0], W[1]);
  ctx.rotate(ang);
  ctx.scale(hs, (o.flip ?? 1) * hs);
  const lwl = lw / hs;
  // 手のひら（甲）
  const palm = () => {
    ctx.beginPath();
    ctx.moveTo(-0.3, -0.7);
    ctx.bezierCurveTo(0.6, -0.85, 1.4, -1.0, 2.05, -0.95);
    ctx.quadraticCurveTo(2.35, 0.0, 2.0, 0.85);
    ctx.bezierCurveTo(1.3, 0.95, 0.5, 0.85, -0.3, 0.66);
    ctx.closePath();
  };
  // 指（小指→人差し指の順に奥から）
  const fingers = [
    { y: 0.62, len: 1.55, w: 0.3 },
    { y: 0.22, len: 2.05, w: 0.34 },
    { y: -0.2, len: 2.25, w: 0.35 },
    { y: -0.62, len: 2.0, w: 0.34 },
  ];
  const drawFinger = (f, i) => {
    const spread = (i - 1.5) * 0.06 * (1 - curl);
    const a1 = spread + curl * (0.7 + i * 0.05);
    const a2 = a1 + curl * 0.9;
    const x0 = 1.9, y0 = f.y;
    const l1 = f.len * 0.55, l2 = f.len * 0.45;
    const x1 = x0 + Math.cos(a1) * l1, y1 = y0 + Math.sin(a1) * l1;
    const x2 = x1 + Math.cos(a2) * l2, y2 = y1 + Math.sin(a2) * l2;
    const s = [];
    for (let k = 0; k <= 4; k++) { const q = k / 4; s.push([lerp(x0, x1, q), lerp(y0, y1, q), f.w * (1 - q * 0.08)]); }
    for (let k = 1; k <= 4; k++) { const q = k / 4; s.push([lerp(x1, x2, q), lerp(y1, y2, q), f.w * (0.92 - q * 0.22)]); }
    const ol = outline(s);
    skinFill(ctx, () => outlinePath(ctx, ol, false, true), lwl, () => {
      const so = outline(s.map(([x, y, w]) => [x, y + w * 0.6, w * 0.5]));
      outlinePath(ctx, so, false, true);
      ctx.fill();
    });
    softSpot(ctx, x2 - Math.cos(a2) * 0.25, y2 - Math.sin(a2) * 0.25, 0.4, 0.3, N.cheek, 0.5);
  };
  fingers.forEach(drawFinger);
  skinFill(ctx, palm, lwl, () => { ell(ctx, 1.1, 0.85, 2.0, 0.45); ctx.fill(); });
  // 甲の筋（ほんのり）
  ctx.fillStyle = 'rgba(180,118,124,0.3)';
  taper(ctx, [[0.5, -0.25], [1.2, -0.3], [1.8, -0.38]], lwl * 0.9);
  taper(ctx, [[0.5, 0.2], [1.2, 0.2], [1.8, 0.2]], lwl * 0.9);
  // 親指
  const ta = 0.5 + curl * 0.35;
  const s = [];
  for (let k = 0; k <= 6; k++) {
    const q = k / 6;
    const a = ta + q * 0.25;
    s.push([0.5 + Math.cos(a) * 2.1 * q, 0.55 + Math.sin(a) * 2.1 * q, 0.42 - q * 0.12]);
  }
  const ol = outline(s);
  skinFill(ctx, () => outlinePath(ctx, ol, false, true), lwl, null);
  const tp = s[6];
  softSpot(ctx, tp[0], tp[1], 0.4, 0.3, N.cheek, 0.5);
  ctx.restore();
}

// ---------------------------------------------------------------- portrait (改訂版)
// 立ち絵。(x,y)=足元中央、h=全高。内部単位 u=h/100（足 0、頭頂 -99、アホ毛 -102）
// 7.3 頭身：あご -85.5、目の線 -91.4、頭頂 -99
const PEX = {
  sleepy:    { pose: 'yawn',   top: -0.03, look: -0.6, lookY: 0.2, brow: 'lazy',    mouth: 'yawn',   blush: 0.85, tilt: 0.08 },
  smile:     { pose: 'ear',    top: -0.07, look: -0.95, lookY: 0.08, brow: 'lazy',  mouth: 'smirk',  blush: 0.8, tilt: 0.07 },
  happy:     { pose: 'nuzzle', top: -0.08, bot: 0.03, look: -0.55, brow: 'soft',    mouth: 'smile',  blush: 1.2, tilt: -0.2, hdy: 1.0 },
  pout:      { pose: 'hug',    top: -0.05, look: 0.95, lookY: 0.12, brow: 'pout',   mouth: 'pout',   blush: 1.3, tilt: 0.075 },
  teary:     { pose: 'rub',    top: -0.13, look: -0.4, lookY: 0.4, brow: 'worried', mouth: 'parted', blush: 1.15, tilt: 0.09, teary: true },
  surprised: { pose: 'chest',  top: -0.34, look: 0.05, lookY: 0, brow: 'up',        mouth: 'o',      blush: 0.65, tilt: -0.03, irisS: 0.9 },
  awake:     { pose: 'cool',   top: -0.23, look: -0.25, lookY: 0, brow: 'sharp',    mouth: 'closed', blush: 0.4, tilt: -0.045, star: true },
};
const NECK = [0.2, -85.7];   // 頭の回転中心
const HEADO = [-0.4, -5.1];  // 回転中心 → 目の線の中心
const SHL = [-9.2, -79.6], SHR = [9.4, -80.1];
const UA = 12.2, FA = 10.6;

function poseOf(ex, t) {
  const breath = Math.sin(t * 1.6);
  const sway = Math.sin(t * 0.8);
  const st = { breath, sway, hr: ex.tilt + sway * 0.018, hdy: (ex.hdy || 0) - breath * 0.15, by: -breath * 0.18 };
  // まくらとモフ
  let pl = { x: -10.2, y: -58.5, w: 19, h: 13, r: 0.42, sq: 0 };
  let mofu = { x: -14.2, y: -64.8, s: 10.5, r: -0.35 };
  let L = { T: [-4.4, -56.6], bend: 1, ang: 0.75, curl: 0.45, flip: -1 };
  let R = null;
  switch (ex.pose) {
    case 'yawn': {
      const y = yawnAmt(t);
      R = { E: [9.0, -74.4], T: [2.6 - y * 0.2, -86.6 - y * 0.3], ang: -2.85 - y * 0.05, curl: 0.25, flip: -1, front: true };
      st.hr += y * 0.05;
      st.hdy -= y * 0.4;
      break;
    }
    case 'ear':
      R = { E: [15.4, -83.0], T: [9.4, -88.2 + sway * 0.2], ang: -2.25, curl: 0.22, flip: -1, front: true };
      break;
    case 'rub':
      R = { E: [8.8, -75.2], T: [4.6, -86.0 + Math.sin(t * 3) * 0.25], ang: -2.1, curl: 0.9, flip: -1, front: true };
      break;
    case 'chest':
      R = { T: [5.6, -71.4], bend: -1, ang: 3.4, curl: 0.45, flip: 1 };
      break;
    case 'cool':
      R = { T: [17.0, -60.5 + sway * 0.3], bend: -1, ang: 0.95, curl: 0.12, flip: -1 };
      break;
    case 'nuzzle':
      pl = { x: -3.2, y: -77.2, w: 21, h: 13.5, r: -0.16, sq: 0.4 };
      mofu = { x: 8.6, y: -84.5, s: 11, r: 0.25 };
      L = { T: [2.2, -72.4], bend: 1, ang: 0.2, curl: 0.55, flip: 1 };
      R = { T: [-4.4, -71.0], bend: -1, ang: Math.PI - 0.2, curl: 0.55, flip: -1, hug: true };
      break;
    case 'hug':
      pl = { x: 0.2, y: -66.0, w: 20, h: 13.5, r: 0.06, sq: 0.55 };
      mofu = { x: -3.0, y: -75.2, s: 11.5, r: -0.15 };
      L = { T: [2.6, -64.2], bend: 1, ang: 0.35, curl: 0.55, flip: 1 };
      R = { T: [-2.4, -63.4], bend: -1, ang: Math.PI - 0.35, curl: 0.55, flip: -1, hug: true };
      break;
  }
  st.pl = pl; st.mofu = mofu; st.L = L; st.R = R || { T: [11.6, -58.6 + sway * 0.2], bend: -1, ang: 1.75, curl: 0.3, flip: -1 };
  return st;
}
function yawnAmt(t) {
  const p = fract(t / 6.5);
  if (p > 0.45) return 0;
  return Math.sin((p / 0.45) * Math.PI) ** 0.6;
}

function headT(ctx, st) {
  ctx.translate(NECK[0], NECK[1] + st.hdy + st.by);
  ctx.rotate(st.hr);
  ctx.translate(HEADO[0], HEADO[1]);
}

export function drawNemuPortraitVector(ctx, x, y, h, expression = 'sleepy', t = 0) {
  const ex = PEX[expression] || PEX.sleepy;
  const u = h / 100;
  const st = poseOf(ex, t);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(u, u);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 背後の光
  const ag = ctx.createRadialGradient(0, -70, 2, 0, -62, 48);
  ag.addColorStop(0, `rgba(205,188,250,${ex.star ? 0.32 : 0.16})`);
  ag.addColorStop(1, 'rgba(205,188,250,0)');
  ctx.fillStyle = ag;
  ell(ctx, 0, -62, 48, 48);
  ctx.fill();
  stardust(ctx, t, 0);

  const m = ctx.getTransform();
  const k = Math.hypot(m.a, m.b) || 1;
  const lw = Math.max(0.16, 0.75 / k);
  drawFigure(ctx, ex, expression, st, t, lw);
  // 表情エフェクト・発光
  ctx.save();
  headT(ctx, st);
  portraitFx2(ctx, t, ex, expression);
  ctx.restore();
  if (ex.pose === 'cool') {
    // 手のひらの星明かり
    const g = ctx.createRadialGradient(18.6, -57.5, 0, 18.6, -57.5, 6);
    g.addColorStop(0, 'rgba(255,246,216,0.75)');
    g.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ell(ctx, 18.6, -57.5, 6, 6);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 5; i++) {
      const p = fract(t * 0.5 + i / 5);
      sparkle(ctx, 19 + Math.sin(i * 2.3 + t) * 3 * p, -57 - p * 12, 0.9 + (1 - p) * 0.9, C.star, Math.sin(p * Math.PI));
    }
  }
  stardust(ctx, t, 1);
  ctx.restore();
}

function stardust(ctx, t, layer) {
  // 髪の毛先から溶けていく星屑＋まわりの星
  for (let i = layer; i < 30; i += 2) {
    const r1 = rnd(i * 3.1), r2 = rnd(i * 7.7), r3 = rnd(i * 1.9);
    if (i < 14) {
      const p = fract(t * (0.08 + r3 * 0.06) + r1);
      const xx = (r2 - 0.5) * 30 + Math.sin(t * 0.7 + i) * 1.5;
      const yy = -50 + r1 * 10 + p * 18;
      sparkle(ctx, xx, yy, 0.45 + r3 * 0.6, i % 3 ? '#e8e0ff' : C.star, Math.sin(p * Math.PI) * 0.85);
    } else {
      const tw = Math.sin(t * (1 + r3 * 2) + i) * 0.5 + 0.5;
      sparkle(ctx, (r1 - 0.5) * 60, -10 - r2 * 95, 0.5 + r3 * 0.9, i % 2 ? C.star : C.blue, 0.25 + tw * 0.6);
    }
  }
}

function drawFigure(ctx, ex, expression, st, t, lw) {
  const pose = ex.pose;
  // ---- 後ろ髪（毛先は星屑へ透ける）
  ctx.save();
  ctx.translate(NECK[0], NECK[1] + st.hdy * 0.6);
  ctx.rotate(st.hr * 0.45);
  ctx.translate(HEADO[0], HEADO[1]);
  backHair2(ctx, t, lw, ex);
  ctx.restore();

  // ---- 脚
  legs2(ctx, t, lw);
  // ---- 体・ネグリジェ
  ctx.save();
  ctx.translate(0, st.by);
  torso2(ctx, lw);
  gown2(ctx, t, lw, st);
  ctx.restore();
  chiffon2(ctx, t, lw, st);

  // ---- まくら・腕
  const sl = [SHL[0], SHL[1] + st.by], sr = [SHR[0], SHR[1] + st.by];
  const aL = st.L.E ? { E: st.L.E, W: st.L.T } : ik(sl, st.L.T, UA, FA, st.L.bend);
  const aR = st.R.E ? { E: st.R.E, W: st.R.T } : ik(sr, st.R.T, UA, FA, st.R.bend);
  const P = st.pl;
  const hugPose = pose === 'nuzzle' || pose === 'hug';
  if (pose === 'nuzzle') {
    // 頭を先に描き、まくらで頬が埋まる

    headAll(ctx, ex, expression, st, t, lw);
    pillow2(ctx, P.x, P.y, P.w, P.h, P.r, lw, P.sq);
    drawMofu(ctx, st.mofu.x, st.mofu.y, st.mofu.s, t, { rot: st.mofu.r, lw: 0.45 });
    arm2(ctx, sl, aL, st.L, lw, -1, true);
    arm2(ctx, sr, aR, st.R, lw, 1, true);
    strapSlip(ctx, sl, aL, lw);
    return;
  }
  pillow2(ctx, P.x, P.y, P.w, P.h, P.r, lw, P.sq);
  if (!hugPose) drawMofu(ctx, st.mofu.x, st.mofu.y, st.mofu.s, t, { rot: st.mofu.r, lw: 0.45 });
  arm2(ctx, sl, aL, st.L, lw, -1, true);
  strapSlip(ctx, sl, aL, lw);
  if (hugPose) {
    arm2(ctx, sr, aR, st.R, lw, 1, true);
    drawMofu(ctx, st.mofu.x, st.mofu.y, st.mofu.s, t, { rot: st.mofu.r, lw: 0.45 });
  } else if (!st.R.front) {
    arm2(ctx, sr, aR, st.R, lw, 1, true);
  }
  headAll(ctx, ex, expression, st, t, lw);
  if (st.R.front) arm2(ctx, sr, aR, st.R, lw, 1, true);
}



function headAll(ctx, ex, expression, st, t, lw) {
  ctx.save();
  headT(ctx, st);
  head2(ctx, ex, expression, st, t, lw);
  ctx.restore();
}

// ---------------------------------------------------------------- body parts
function legs2(ctx, t, lw) {
  const legs = [
    { H: [-4.4, -50], K: [-3.7, -27.2], A: [-2.9, -4.4], toe: [-4.0, -0.2] },
    { H: [4.2, -50], K: [0.6, -27.9], A: [2.6, -5.2], toe: [3.9, -0.8] },
  ];
  for (const g of legs) {
    const s = [];
    for (let i = 0; i <= 8; i++) {
      const q = i / 8;
      s.push([lerp(g.H[0], g.K[0], q), lerp(g.H[1], g.K[1], q), lerp(4.3, 2.05, Math.pow(q, 1.15))]);
    }
    for (let i = 1; i <= 10; i++) {
      const q = i / 10;
      s.push([lerp(g.K[0], g.A[0], q), lerp(g.K[1], g.A[1], q), 0.95 + 1.05 * (1 - q) + 0.55 * Math.sin(Math.PI * clamp(q * 1.4, 0, 1))]);
    }
    const o = outline(s);
    skinFill(ctx, () => outlinePath(ctx, o, false, false), lw, () => {
      const so = outline(s.map(([x, y, w]) => [x + w * 0.55, y, w * 0.55]));
      outlinePath(ctx, so, false, false);
      ctx.fill();
    });
    // 膝の血色と膝の線
    softSpot(ctx, g.K[0], g.K[1] + 0.5, 2.0, 1.4, N.cheek, 0.35);
    ctx.fillStyle = 'rgba(180,118,124,0.45)';
    taper(ctx, cub([g.K[0] - 0.9, g.K[1] + 0.4], [g.K[0] - 0.4, g.K[1] + 1.0], [g.K[0] + 0.3, g.K[1] + 1.0], [g.K[0] + 0.8, g.K[1] + 0.3], 6), lw * 1.1);
    // 足（つま先立ち気味）
    const f = () => {
      ctx.beginPath();
      ctx.moveTo(g.A[0] - 1.0, g.A[1] - 0.3);
      ctx.quadraticCurveTo(g.A[0] - 1.3, g.A[1] + 2.4, g.toe[0] - 0.7, g.toe[1] - 0.1);
      ctx.quadraticCurveTo(g.toe[0], g.toe[1] + 0.5, g.toe[0] + 0.7, g.toe[1] - 0.4);
      ctx.quadraticCurveTo(g.A[0] + 1.3, g.A[1] + 2.2, g.A[0] + 1.0, g.A[1] - 0.3);
      ctx.closePath();
    };
    skinFill(ctx, f, lw, () => { ell(ctx, g.toe[0] + 0.6, g.toe[1] - 1.5, 0.8, 2.5); ctx.fill(); });
    softSpot(ctx, g.toe[0], g.toe[1] - 0.5, 1.1, 0.7, N.cheek, 0.35);
  }
}

function torso2(ctx, lw) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-1.5, -87);
    ctx.bezierCurveTo(-1.5, -84.0, -2.0, -82.0, -4.6, -81.2);
    ctx.quadraticCurveTo(-6.4, -80.8, -8.0, -80.7);
    ctx.quadraticCurveTo(-9.6, -80.5, -9.6, -78.6);
    ctx.lineTo(-8.4, -68);
    ctx.lineTo(8.6, -68);
    ctx.lineTo(9.8, -79.0);
    ctx.quadraticCurveTo(9.9, -81.0, 8.3, -81.2);
    ctx.quadraticCurveTo(6.4, -81.4, 4.7, -81.6);
    ctx.bezierCurveTo(2.1, -82.3, 1.6, -84.0, 1.6, -87);
    ctx.closePath();
  };
  const top = () => {
    ctx.beginPath();
    ctx.moveTo(-1.5, -86);
    ctx.bezierCurveTo(-1.5, -84.0, -2.0, -82.0, -4.6, -81.2);
    ctx.quadraticCurveTo(-6.4, -80.8, -8.0, -80.7);
    ctx.quadraticCurveTo(-9.6, -80.5, -9.6, -78.6);
    ctx.moveTo(9.8, -79.0);
    ctx.quadraticCurveTo(9.9, -81.0, 8.3, -81.2);
    ctx.quadraticCurveTo(6.4, -81.4, 4.7, -81.6);
    ctx.bezierCurveTo(2.1, -82.3, 1.6, -84.0, 1.6, -86);
  };
  path();
  ctx.fillStyle = N.skin;
  ctx.fill();
  ctx.save();
  path();
  ctx.clip();
  // あご下の影（青紫のセル影）
  ctx.fillStyle = `rgba(${N.skinShadeRGB},0.3)`;
  ctx.beginPath();
  ctx.moveTo(-2, -87);
  ctx.bezierCurveTo(-1.6, -84.4, 0.6, -83.6, 2, -84.8);
  ctx.lineTo(2, -87);
  ctx.fill();
  ctx.fillStyle = `rgba(${N.skinShadeRGB},0.16)`;
  ctx.beginPath();
  ctx.moveTo(0.9, -84); ctx.bezierCurveTo(1.0, -83, 1.4, -82.6, 2.4, -82.4); ctx.lineTo(2.4, -86); ctx.fill();
  softSpot(ctx, 6.2, -75.6, 3.4, 1.6, N.skinShadeRGB, 0.22);
  softSpot(ctx, 0.3, -71.8, 1.0, 1.8, N.skinShadeRGB, 0.3);
  ctx.restore();
  top();
  ctx.strokeStyle = N.skinLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 鎖骨
  ctx.fillStyle = 'rgba(180,118,124,0.55)';
  taper(ctx, cub([-1.3, -80.4], [-2.9, -79.8], [-4.9, -80.5], [-7.1, -80.4], 8), lw * 1.2, 0.3, 0.05);
  taper(ctx, cub([1.6, -80.6], [3.2, -80.1], [5.2, -80.8], [7.4, -80.9], 8), lw * 1.2, 0.3, 0.05);
  ctx.fillStyle = 'rgba(146,124,212,0.25)';
  taper(ctx, cub([-1.5, -79.8], [-3.2, -79.2], [-5, -79.9], [-6.6, -79.8], 8), lw * 2.2, 0.2, 0.05);
  // デコルテのつやと、胸元の淡い線
  softSpot(ctx, -3.6, -76.6, 2.6, 1.4, '255,255,255', 0.5);
  softSpot(ctx, 3.8, -76.9, 2.2, 1.2, '255,255,255', 0.35);
  ctx.fillStyle = 'rgba(180,118,124,0.35)';
  taper(ctx, cub([-0.2, -73.6], [0.0, -72.8], [0.2, -72.0], [0.3, -71.2], 6), lw * 1.1, 0.05, 0.4);
  // 鎖骨のつや
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  taper(ctx, cub([-2.4, -80.8], [-3.8, -80.7], [-5, -81], [-6, -81], 6), lw * 1.3, 0.1, 0.1);
  // 胸元の小さなチョーカー（星のペンダント）
  ctx.strokeStyle = 'rgba(134,112,184,0.8)';
  ctx.lineWidth = lw * 0.9;
  ctx.beginPath();
  ctx.moveTo(-1.85, -84.6);
  ctx.quadraticCurveTo(0.1, -83.4, 1.95, -84.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0.05, -83.95);
  ctx.lineTo(0.05, -82.4);
  ctx.stroke();
  drawStarPom(ctx, 0.05, -81.9, 0.6, 0.1, lw * 0.6, 0.6);
}

function gown2(ctx, t, lw, st) {
  // ---- スカート（スリップ）
  const skirt = () => {
    ctx.beginPath();
    ctx.moveTo(-8.0, -67.8);
    ctx.bezierCurveTo(-6.0, -65, -5.0, -63.4, -5.1, -61.6);
    ctx.bezierCurveTo(-5.3, -58.0, -9.4, -56, -9.8, -51.5);
    ctx.bezierCurveTo(-10.0, -45, -10.4, -37, -10.7, -30.6);
    ctx.bezierCurveTo(-4.5, -28.0, 3.0, -31.0, 6.4, -36.5);
    ctx.bezierCurveTo(7.6, -38.5, 8.8, -42.0, 9.3, -45.0);
    ctx.bezierCurveTo(9.2, -48, 8.9, -50, 8.6, -53);
    ctx.bezierCurveTo(8.4, -56.5, 5.5, -59, 5.5, -62);
    ctx.bezierCurveTo(5.5, -64.2, 7.0, -66.2, 8.4, -67.8);
    ctx.closePath();
  };
  skirt();
  const sg = ctx.createLinearGradient(-10, -66, 10, -30);
  sg.addColorStop(0, N.gown);
  sg.addColorStop(1, N.gownMid);
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.save();
  skirt();
  ctx.clip();
  ctx.fillStyle = 'rgba(120,98,196,0.22)';
  // 右側の影・脚の間の落ち込み
  ctx.beginPath();
  ctx.moveTo(5.6, -66); ctx.bezierCurveTo(4.6, -60, 7.0, -52, 5.0, -30); ctx.lineTo(12, -30); ctx.lineTo(12, -66); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0.6, -49); ctx.bezierCurveTo(-0.6, -42, 0.6, -36, -0.2, -28); ctx.lineTo(1.6, -30); ctx.bezierCurveTo(1.6, -38, 1.2, -44, 0.6, -49); ctx.fill();
  // 腰のくびれの影
  ell(ctx, -6.6, -60, 1.6, 4.5, 0.15); ctx.fill();
  // つや
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  taper(ctx, cub([-6.4, -55], [-7.2, -49], [-7.6, -42], [-7.8, -35], 8), 1.0, 0.1, 0.1);
  taper(ctx, cub([-2.2, -60], [-2.6, -55], [-3.0, -48], [-3.2, -42], 8), 0.6, 0.1, 0.1);
  ctx.restore();
  skirt();
  ctx.strokeStyle = N.gownLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // ひだの線
  ctx.fillStyle = 'rgba(134,112,184,0.55)';
  for (const [a, b, c, d] of [
    [[-3.0, -63], [-3.6, -55], [-4.6, -45], [-5.4, -32]],
    [[2.4, -62], [2.8, -54], [3.6, -46], [4.6, -35]],
    [[-6.8, -50], [-7.4, -44], [-8.2, -38], [-8.6, -32]],
  ]) taper(ctx, cub(a, b, c, d, 10), lw * 1.2, 0.05, 0.4);
  // 裾のレース
  const hem = cub([-10.7, -30.6], [-4.5, -28.0], [3.0, -31.0], [6.4, -36.5], 20).concat(cub([6.4, -36.5], [7.6, -38.5], [8.8, -42.0], [9.3, -45.0], 6).slice(1));
  ctx.fillStyle = 'rgba(253,251,255,0.95)';
  ctx.strokeStyle = 'rgba(134,112,184,0.7)';
  ctx.lineWidth = lw * 0.8;
  for (let i = 0; i < hem.length - 1; i++) {
    const [x0, y0] = hem[i], [x1, y1] = hem[i + 1];
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx - (y1 - y0) * 0.9, my + 0.9, x1, y1);
    ctx.fill();
    ctx.stroke();
  }

  // ---- 胸元（カップ＋レース＋リボン）
  const bod = () => {
    ctx.beginPath();
    ctx.moveTo(-8.6, -74.0);
    ctx.bezierCurveTo(-7.6, -75.2, -3.8, -75.4, -1.5, -72.6);
    ctx.quadraticCurveTo(-0.3, -71.1, 0.3, -70.9);
    ctx.quadraticCurveTo(0.9, -71.1, 1.9, -72.8);
    ctx.bezierCurveTo(4.0, -76.0, 7.9, -76.1, 9.0, -74.8);
    ctx.lineTo(8.6, -67.2);
    ctx.quadraticCurveTo(0.3, -66.0, -8.2, -67.2);
    ctx.closePath();
  };
  bod();
  const bg = ctx.createLinearGradient(0, -76, 0, -67);
  bg.addColorStop(0, '#f8f3ff');
  bg.addColorStop(1, N.gownMid);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  bod();
  ctx.clip();
  // カップ下の柔らかい影（品よく控えめに）
  ctx.fillStyle = 'rgba(120,98,196,0.2)';
  ctx.beginPath();
  ctx.moveTo(-8.5, -70.5); ctx.bezierCurveTo(-6, -68.4, -2.6, -68.6, -0.6, -70.6); ctx.lineTo(1.2, -70.4);
  ctx.bezierCurveTo(3.4, -68.4, 6.6, -68.4, 9, -70.6); ctx.lineTo(9, -66); ctx.lineTo(-9, -66); ctx.fill();
  softSpot(ctx, 7.6, -71.6, 2.2, 3.4, '120,98,196', 0.22);
  softSpot(ctx, -4.4, -73.0, 2.2, 1.0, '255,255,255', 0.7);
  softSpot(ctx, 4.0, -73.4, 1.6, 0.8, '255,255,255', 0.45);
  ctx.restore();
  bod();
  ctx.strokeStyle = N.gownLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // カップの縫い目
  ctx.fillStyle = 'rgba(134,112,184,0.5)';
  taper(ctx, cub([0.3, -70.9], [0.2, -69.8], [0.3, -68.6], [0.3, -67.2], 6), lw * 1.1);
  // 胸元のレース（波形＋透かし）
  const edge = [...cub([-8.6, -74.0], [-7.6, -75.2], [-3.8, -75.4], [-1.5, -72.6], 10), ...cub([1.9, -72.8], [4.0, -76.0], [7.9, -76.1], [9.0, -74.8], 10)];
  ctx.fillStyle = 'rgba(254,252,255,0.92)';
  ctx.strokeStyle = 'rgba(134,112,184,0.6)';
  ctx.lineWidth = lw * 0.7;
  for (let i = 0; i < edge.length - 1; i++) {
    if (i === 10) continue;
    const [x0, y0] = edge[i], [x1, y1] = edge[i + 1];
    ctx.beginPath();
    ctx.arc((x0 + x1) / 2, (y0 + y1) / 2 - 0.15, Math.hypot(x1 - x0, y1 - y0) * 0.62, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
    ctx.stroke();
  }
  // アンダーバストのリボン帯
  ctx.beginPath();
  ctx.moveTo(-8.3, -67.9); ctx.quadraticCurveTo(0.3, -66.6, 8.7, -67.9);
  ctx.lineTo(8.6, -66.6); ctx.quadraticCurveTo(0.3, -65.3, -8.2, -66.6); ctx.closePath();
  ctx.fillStyle = N.ribbon;
  ctx.fill();
  ctx.strokeStyle = N.ribbonLine;
  ctx.lineWidth = lw * 0.8;
  ctx.stroke();
  // 中央のリボン
  bow(ctx, 0.3, -71.0, 0.9, lw, st.breath);
  // 右の肩紐（肩の端までずれかけている。左は二の腕に落ちて腕の上で描く）
  const rs = cub([6.0, -75.6], [7.0, -77.6], [8.6, -79.4], [9.9, -80.0], 8);
  ctx.fillStyle = N.gownLine;
  taper(ctx, rs, lw * 2.4, 0.9, 0.9, 1);
  ctx.fillStyle = '#fbf7ff';
  taper(ctx, rs, lw * 1.2, 0.9, 0.9, 1);
}

function bow(ctx, x, y, s, lw, br = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = N.ribbon;
  ctx.strokeStyle = N.ribbonLine;
  ctx.lineWidth = lw * 0.8 / s;
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(sd * 1.2, -1.2, sd * 2.2, -0.9, sd * 2.0, 0.1);
    ctx.bezierCurveTo(sd * 1.9, 0.9, sd * 1.0, 0.7, 0, 0);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sd * 0.2, 0.2);
    ctx.quadraticCurveTo(sd * 0.7, 1.6 + br * 0.1, sd * 1.1, 3.0);
    ctx.lineTo(sd * 0.6, 2.7);
    ctx.quadraticCurveTo(sd * 0.3, 1.5, 0, 0.3);
    ctx.fill();
    ctx.stroke();
  }
  ell(ctx, 0, 0, 0.45, 0.42);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// 透けるシフォンの上掛け（脚の輪郭がうっすら見える）
function chiffon2(ctx, t, lw, st) {
  const w1 = Math.sin(t * 1.3), w2 = Math.sin(t * 1.7 + 1), w3 = Math.sin(t * 1.1 + 2.3);
  const hemPts = [
    [-15.5 + w1 * 0.6, -8.5 + w2 * 0.4], [-11.0 + w2 * 0.4, -6.2], [-6.5, -8.2 + w1 * 0.3], [-1.5 + w3 * 0.3, -10.5],
    [3.5, -13.5 + w2 * 0.4], [8.0 + w1 * 0.3, -15.2], [12.8 + w3 * 0.5, -19.5 + w1 * 0.4],
  ];
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(-8.2, -67.0);
    ctx.bezierCurveTo(-5.6, -63.5, -5.6, -61, -6.0, -59);
    ctx.bezierCurveTo(-7.4, -56, -10.3, -54, -10.6, -49);
    ctx.bezierCurveTo(-11.6, -36, -14.6 + w1 * 0.4, -18, hemPts[0][0], hemPts[0][1]);
    for (let i = 1; i < hemPts.length; i++) {
      const [x0, y0] = hemPts[i - 1], [x1, y1] = hemPts[i];
      ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 1.6, x1, y1);
    }
    ctx.bezierCurveTo(12.0 + w3 * 0.3, -32, 9.8, -46, 9.4, -51);
    ctx.bezierCurveTo(9.0, -56, 6.0, -59, 6.2, -62.5);
    ctx.bezierCurveTo(6.8, -64.5, 7.8, -66, 8.6, -67.0);
    ctx.closePath();
  };
  ctx.save();
  path();
  const g = ctx.createLinearGradient(0, -67, 0, -8);
  g.addColorStop(0, `rgba(${N.chiffonRGB},0.5)`);
  g.addColorStop(0.5, `rgba(${N.chiffonRGB},0.34)`);
  g.addColorStop(1, `rgba(${N.chiffonRGB},0.26)`);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  // 重なったひだ（少し濃い透け）
  ctx.fillStyle = `rgba(${N.chiffonRGB},0.28)`;
  for (const [x0, x1, x2, a] of [[-6, -10.5, -13, 0.3], [2.4, 4.6, 7.5, 0.2], [-1.5, -1.0, 0.5, 0.15]]) {
    ctx.beginPath();
    ctx.moveTo(x0, -66);
    ctx.bezierCurveTo(x0 - 1, -50, x1 - 1.5, -30, x2 - 1.5, -5);
    ctx.lineTo(x2 + 2.5, -5);
    ctx.bezierCurveTo(x1 + 1.5, -30, x0 + 1, -50, x0 + 0.6, -66);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  for (const [x0, x1, x2] of [[-4, -7.5, -10.5], [0.6, 1.4, 2.4], [4.8, 7.0, 9.6]]) {
    taper(ctx, cub([x0, -64], [x0 - 0.4, -48], [x1, -30], [x2, -8], 12), 0.5, 0.05, 0.3);
  }
  ctx.restore();
  // ふちの線（細く、半透明）
  path();
  ctx.strokeStyle = 'rgba(134,112,184,0.45)';
  ctx.lineWidth = lw * 0.8;
  ctx.stroke();
  // 裾のレース帯
  ctx.save();
  ctx.strokeStyle = 'rgba(253,251,255,0.75)';
  ctx.lineWidth = 0.75;
  ctx.setLineDash([0.5, 0.35]);
  ctx.beginPath();
  ctx.moveTo(hemPts[0][0] + 0.3, hemPts[0][1] - 0.6);
  for (let i = 1; i < hemPts.length; i++) {
    const [x0, y0] = hemPts[i - 1], [x1, y1] = hemPts[i];
    ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 1.0, x1, y1 - 0.6);
  }
  ctx.stroke();
  ctx.restore();
}

// 左の肩紐（二の腕までずり落ちている）
function strapSlip(ctx, S, a, lw) {
  const E = a.E;
  const q = [lerp(S[0], E[0], 0.3), lerp(S[1], E[1], 0.3)];
  const pts = cub([-5.8, -75.2], [-7.4, -75.4], [q[0] + 1.2, q[1] - 0.4], [q[0] - 0.8, q[1] + 0.6], 10);
  ctx.fillStyle = N.gownLine;
  taper(ctx, pts, lw * 2.4, 0.9, 0.9, 1);
  ctx.fillStyle = '#fbf7ff';
  taper(ctx, pts, lw * 1.2, 0.9, 0.9, 1);
}

// 腕。side=-1(画面左),1(画面右)
function arm2(ctx, S, a, cfg, lw, side, sleeve) {
  const E = a.E, W = a.W;
  const s = [];
  for (let i = 0; i <= 8; i++) {
    const q = i / 8;
    s.push([lerp(S[0], E[0], q), lerp(S[1], E[1], q), lerp(1.85, 1.25, q) + 0.12 * Math.sin(Math.PI * q)]);
  }
  for (let i = 1; i <= 8; i++) {
    const q = i / 8;
    s.push([lerp(E[0], W[0], q), lerp(E[1], W[1], q), 1.22 + 0.12 * Math.sin(Math.PI * q * 0.9) - 0.45 * Math.pow(q, 1.2)]);
  }
  const o = outline(s);
  const armStroke = () => {
    const { L, R } = o, n = L.length;
    ctx.beginPath();
    ctx.moveTo(L[0][0], L[0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(L[i][0], L[i][1]);
    ctx.lineTo(R[n - 1][0], R[n - 1][1]);
    for (let i = n - 2; i >= 1; i--) ctx.lineTo(R[i][0], R[i][1]);
  };
  skinFill(ctx, () => outlinePath(ctx, o, true, false), 0, () => {
    const so = outline(s.map(([x, y, w]) => [x, y, w]));
    // 影側（法線のうち右下を向く側）
    const pick = (so.R[4][0] - s[4][0]) + (so.R[4][1] - s[4][1]) > 0 ? so.R : so.L;
    ctx.beginPath();
    ctx.moveTo(pick[0][0], pick[0][1]);
    for (let i = 1; i < pick.length; i++) ctx.lineTo(pick[i][0], pick[i][1]);
    for (let i = s.length - 1; i >= 0; i--) ctx.lineTo(lerp(s[i][0], pick[i][0], 0.25), lerp(s[i][1], pick[i][1], 0.25));
    ctx.fill();
  });
  armStroke();
  ctx.strokeStyle = N.skinLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 肩の丸み（体と腕をなめらかにつなぐ）
  {
    const cx = S[0] - side * 0.15, cy = S[1] + 1.25;
    ell(ctx, cx, cy, 1.85, 1.75);
    ctx.fillStyle = N.skin;
    ctx.fill();
    ctx.beginPath();
    if (side < 0) ctx.ellipse(cx, cy, 1.85, 1.75, 0, -Math.PI * 0.7, Math.PI * 0.95, true);
    else ctx.ellipse(cx, cy, 1.85, 1.75, 0, -Math.PI * 0.3, Math.PI * 0.05, false);
    ctx.stroke();
    softSpot(ctx, cx + side * 0.2, cy - 0.6, 1.2, 0.8, '255,255,255', 0.45);
  }
  // 肘
  softSpot(ctx, E[0], E[1], 1.2, 1.2, N.cheek, 0.2);
  // 手
  const ang = cfg.ang;
  drawHand(ctx, W, ang, cfg, lw);
  // 透けるシフォンの袖（二の腕の途中から、手首で広がる）
  if (sleeve) sheerSleeve(ctx, S, E, W, lw, side, cfg);
}

function sheerSleeve(ctx, S, E, W, lw, side, cfg) {
  // 二の腕のレースバンドから始まり、前腕の途中でふわりと広がる。広がった口は重力で下へ垂れる
  const A = [lerp(S[0], E[0], 0.45), lerp(S[1], E[1], 0.45)];
  const F = [lerp(E[0], W[0], 0.62), lerp(E[1], W[1], 0.62)];
  const nA = norm2(S, E), nF = norm2(E, W);
  const drape = 1.6;
  const a0 = [A[0] + nA[0] * 1.75, A[1] + nA[1] * 1.75], a1 = [A[0] - nA[0] * 1.75, A[1] - nA[1] * 1.75];
  const f0 = [F[0] + nF[0] * 3.1, F[1] + nF[1] * 3.1 + drape], f1 = [F[0] - nF[0] * 3.1, F[1] - nF[1] * 3.1 + drape];
  const e0 = [E[0] + nA[0] * 1.9 + nF[0] * 0.4, E[1] + nA[1] * 1.9 + nF[1] * 0.4];
  const e1 = [E[0] - nA[0] * 1.9 - nF[0] * 0.4, E[1] - nA[1] * 1.9 - nF[1] * 0.4];
  const fx = Math.sin(cfg.t || 0) * 0.3;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(a0[0], a0[1]);
    ctx.quadraticCurveTo(e0[0], e0[1], f0[0], f0[1]);
    // 裾：ゆるい波
    const mx = (f0[0] + f1[0]) / 2, my = (f0[1] + f1[1]) / 2 + 1.4;
    ctx.quadraticCurveTo(lerp(f0[0], mx, 0.5), lerp(f0[1], my, 0.5) + 0.9 + fx, mx, my);
    ctx.quadraticCurveTo(lerp(mx, f1[0], 0.5), lerp(my, f1[1], 0.5) + 0.9 - fx, f1[0], f1[1]);
    ctx.quadraticCurveTo(e1[0], e1[1], a1[0], a1[1]);
    ctx.closePath();
  };
  path();
  const g = ctx.createLinearGradient(A[0], A[1], F[0], F[1] + drape);
  g.addColorStop(0, `rgba(${N.chiffonRGB},0.42)`);
  g.addColorStop(1, `rgba(${N.chiffonRGB},0.3)`);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(134,112,184,0.35)';
  ctx.lineWidth = lw * 0.8;
  ctx.stroke();
  ctx.save();
  path();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.32)';
  for (const f of [-0.55, 0.1, 0.65]) {
    taper(ctx, [[lerp(a0[0], a1[0], 0.5 + f * 0.4), lerp(a0[1], a1[1], 0.5 + f * 0.4)], [E[0] + nA[0] * f * 1.6, E[1] + nA[1] * f * 1.6], [lerp(f1[0], f0[0], 0.5 + f * 0.45), lerp(f1[1], f0[1], 0.5 + f * 0.45) + 1]], 0.4, 0.05, 0.3);
  }
  ctx.restore();
  // 裾のレース
  ctx.save();
  ctx.strokeStyle = 'rgba(253,251,255,0.7)';
  ctx.lineWidth = 0.35;
  ctx.setLineDash([0.25, 0.22]);
  ctx.beginPath();
  const mx = (f0[0] + f1[0]) / 2, my = (f0[1] + f1[1]) / 2 + 1.4;
  ctx.moveTo(f0[0], f0[1]);
  ctx.quadraticCurveTo(lerp(f0[0], mx, 0.5), lerp(f0[1], my, 0.5) + 0.9 + fx, mx, my);
  ctx.quadraticCurveTo(lerp(mx, f1[0], 0.5), lerp(my, f1[1], 0.5) + 0.9 - fx, f1[0], f1[1]);
  ctx.stroke();
  ctx.restore();
  // 二の腕のレースバンド（細いスカラップ）
  ctx.fillStyle = 'rgba(253,251,255,0.92)';
  ctx.strokeStyle = 'rgba(134,112,184,0.55)';
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(a0[0], a0[1]);
  ctx.lineTo(a1[0], a1[1]);
  ctx.lineWidth = 0.42;
  ctx.strokeStyle = 'rgba(253,251,255,0.9)';
  ctx.stroke();
  const ux = (a1[0] - a0[0]) / 5, uy = (a1[1] - a0[1]) / 5;
  const dx = (F[0] - A[0]), dy = (F[1] - A[1]), dl = Math.hypot(dx, dy) || 1;
  for (let i = 0; i < 5; i++) {
    const cx = a0[0] + ux * (i + 0.5) + dx / dl * 0.2, cy = a0[1] + uy * (i + 0.5) + dy / dl * 0.2;
    ell(ctx, cx, cy, 0.22, 0.22);
    ctx.fillStyle = 'rgba(253,251,255,0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(134,112,184,0.5)';
    ctx.lineWidth = lw * 0.5;
    ctx.stroke();
  }
}
function norm2(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  return [-dy / d, dx / d];
}

// ---------------------------------------------------------------- head (改訂版)
// 頭ローカル：原点 = 目の線の中心。頭頂 -7.6、あご +6.0
function facePath(ctx) {
  ctx.beginPath();
  ctx.moveTo(-4.75, -3.0);
  ctx.bezierCurveTo(-4.95, 0.4, -4.6, 2.5, -3.4, 4.0);
  ctx.bezierCurveTo(-2.5, 5.1, -1.5, 5.85, -0.85, 6.05);
  ctx.bezierCurveTo(-0.45, 6.18, 0.1, 6.05, 0.6, 5.7);
  ctx.bezierCurveTo(1.9, 4.9, 3.5, 3.5, 4.3, 2.1);
  ctx.bezierCurveTo(4.85, 0.9, 5.0, -0.9, 4.95, -3.0);
  ctx.bezierCurveTo(4.9, -8.2, -4.7, -8.2, -4.75, -3.0);
  ctx.closePath();
}

const EYEL = [-2.6, 0.08, 2.75], EYER = [2.2, 0.0, 3.0];

function head2(ctx, ex, expression, st, t, lw) {
  const blink = blinkAmt(t, 4.2, 0.22, 7);
  let top = ex.top, bot = ex.bot;
  if (ex.pose === 'yawn') top = lerp(top, 0.12, clamp(yawnAmt(t) * 1.6, 0, 1));
  top = lerp(top, 0.12, blink);
  const look = ex.look + Math.sin(t * 0.5) * 0.05;
  const earPose = ex.pose === 'ear';
  // ---- 顔
  skinFill(ctx, () => facePath(ctx), lw, () => {
    // 右頬〜あごのセル影
    ctx.beginPath();
    ctx.moveTo(5.2, -4);
    ctx.bezierCurveTo(4.0, -0.5, 4.2, 2.6, 0.4, 6.3);
    ctx.lineTo(6, 7);
    ctx.fill();
    // 前髪の落ち影
    ctx.beginPath();
    ctx.moveTo(-5, -4.2);
    ctx.bezierCurveTo(-3.5, -1.4, -2.5, -2.6, -1.3, -1.9);
    ctx.bezierCurveTo(-0.2, -1.0, 0.8, -2.8, 1.8, -2.2);
    ctx.bezierCurveTo(3, -1.4, 4.2, -2.5, 5.2, -1.2);
    ctx.lineTo(5.2, -8);
    ctx.lineTo(-5, -8);
    ctx.fill();
  });
  if (earPose) ear2(ctx, lw, t);
  // 頬の赤み（グラデのみ）
  const bl = ex.blush;
  softSpot(ctx, -2.9, 2.1, 2.1, 1.05, N.cheek, 0.4 * bl);
  softSpot(ctx, 2.5, 2.05, 2.2, 1.05, N.cheek, 0.4 * bl);
  softSpot(ctx, -0.4, 2.3, 0.9, 0.4, N.cheek, 0.22 * bl);
  // ---- 目
  const eyeP = { top, bot, look, lookY: ex.lookY, star: ex.star, teary: ex.teary, irisS: ex.irisS };
  if (ex.pose === 'rub') {
    animeEye(ctx, EYEL[0], EYEL[1], EYEL[2], -1, eyeP);
    animeEye(ctx, EYER[0], EYER[1], EYER[2], 1, { ...eyeP, top: Math.max(top, 0.08) });
  } else {
    animeEye(ctx, EYEL[0], EYEL[1], EYEL[2], -1, eyeP);
    animeEye(ctx, EYER[0], EYER[1], EYER[2], 1, eyeP);
  }
  // ---- 鼻
  ctx.fillStyle = 'rgba(180,118,124,0.6)';
  taper(ctx, cub([-0.25, 1.4], [-0.3, 2.0], [-0.45, 2.45], [-0.75, 2.6], 6), lw * 1.2, 0.1, 0.5);
  softSpot(ctx, -0.3, 2.65, 0.55, 0.22, N.skinShadeRGB, 0.35);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ell(ctx, -0.65, 1.75, 0.12, 0.22, 0.2);
  ctx.fill();
  // ---- 口
  mouth2(ctx, ex.mouth, t, lw, ex.pose === 'yawn' ? yawnAmt(t) : 0);
  // ---- 横の毛束（肩の前に落ちる。根元は頭頂の髪で隠す）
  sideLocks2(ctx, t, lw, earPose, st);
  // ---- 前髪・頭の髪
  topHair2(ctx, t, lw, earPose);
  // ---- 眉（前髪から透けて見える）
  ctx.save();
  ctx.globalAlpha *= 0.75;
  brow2(ctx, ex.brow, lw);
  ctx.restore();
  // ---- 髪飾り
  hairPin(ctx, t, lw);
}

function brow2(ctx, kind, lw) {
  const d = { lazy: [0.05, 0, 0.1], soft: [-0.05, -0.1, 0.05], pout: [0.4, 0.05, -0.15], worried: [-0.45, -0.15, 0.25], up: [-0.45, -0.5, -0.3], sharp: [0.22, -0.05, -0.05] }[kind] || [0, 0, 0];
  ctx.fillStyle = '#9a84c0';
  taper(ctx, cub([-1.25, -2.0 + d[0]], [-2.2, -2.5 + d[1]], [-3.4, -2.6 + d[1]], [-4.3, -2.05 + d[2]], 10), 0.28, 0.6, 0.05, 0.5);
  taper(ctx, cub([0.75, -2.05 + d[0]], [1.6, -2.55 + d[1]], [2.9, -2.7 + d[1]], [4.0, -2.15 + d[2]], 10), 0.3, 0.6, 0.05, 0.5);
}

function mouth2(ctx, kind, t, lw, yawn) {
  const mx = -0.5, my = 4.1;
  ctx.save();
  ctx.translate(mx, my);
  if (kind === 'yawn' && yawn > 0.05) {
    // 手で隠しているので、すき間から少し見える程度
    const oh = 0.35 + yawn * 0.6;
    ell(ctx, 0, 0.1, 0.55, oh);
    ctx.fillStyle = N.mouthIn;
    ctx.fill();
    ctx.strokeStyle = N.lipLine;
    ctx.lineWidth = lw;
    ctx.stroke();
  } else if (kind === 'smile' || kind === 'smirk' || kind === 'yawn') {
    // 余裕の微笑み（口角だけ上がる）
    ctx.fillStyle = N.lipLine;
    const k = kind === 'smile' ? 1 : 0.6;
    taper(ctx, cub([-0.75, -0.05 - 0.12 * k], [-0.3, 0.15], [0.25, 0.15], [0.75, -0.2 * k], 8), 0.17, 0.2, 0.3);
    ctx.fillStyle = 'rgba(228,142,162,0.45)';
    ell(ctx, 0, 0.42, 0.38, 0.12);
    ctx.fill();
    if (kind === 'smile') {
      ell(ctx, 0, 0.12, 0.38, 0.14);
      ctx.fillStyle = 'rgba(142,63,88,0.65)';
      ctx.fill();
    }
  } else if (kind === 'parted' || kind === 'closed') {
    // 気怠げに少し開いた唇
    if (kind === 'parted') {
      ell(ctx, 0, 0.12, 0.42, 0.2);
      ctx.fillStyle = N.mouthIn;
      ctx.fill();
    }
    ctx.fillStyle = N.lipLine;
    taper(ctx, cub([-0.6, 0.0], [-0.2, -0.08], [0.2, -0.08], [0.6, 0.02], 8), 0.15, 0.2, 0.3);
    ctx.fillStyle = 'rgba(228,142,162,0.5)';
    ell(ctx, 0, 0.45, 0.36, 0.12);
    ctx.fill();
  } else if (kind === 'pout') {
    ctx.fillStyle = N.lipLine;
    taper(ctx, cub([-0.5, 0.12], [-0.2, -0.05], [0.2, -0.05], [0.5, 0.15], 8), 0.17, 0.3, 0.3);
    ctx.fillStyle = 'rgba(228,142,162,0.65)';
    ell(ctx, 0.0, 0.38, 0.3, 0.15);
    ctx.fill();
  } else if (kind === 'o') {
    ell(ctx, 0, 0.15, 0.36, 0.48);
    ctx.fillStyle = N.mouthIn;
    ctx.fill();
    ctx.strokeStyle = N.lipLine;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  // 下唇のつや
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ell(ctx, 0.15, 0.5, 0.12, 0.04);
  ctx.fill();
  ctx.restore();
}

function ear2(ctx, lw, t) {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(4.7, -1.2);
    ctx.bezierCurveTo(5.7, -1.8, 6.1, -0.2, 5.6, 1.2);
    ctx.bezierCurveTo(5.3, 2.0, 4.8, 2.2, 4.5, 1.9);
    ctx.closePath();
  };
  skinFill(ctx, path, lw, () => { ell(ctx, 5.1, 0.4, 0.5, 1.2); ctx.fill(); });
  softSpot(ctx, 5.3, 0.2, 0.8, 1.0, N.cheek, 0.4);
  // 星のイヤリング
  ctx.strokeStyle = N.goldLine;
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(5.1, 2.0);
  ctx.lineTo(5.1 + Math.sin(t * 1.5) * 0.2, 3.3);
  ctx.stroke();
  drawStarPom(ctx, 5.1 + Math.sin(t * 1.5) * 0.25, 3.7, 0.55, Math.sin(t * 1.5) * 0.3, lw * 0.5, 0.8);
}

function backHair2(ctx, t, lw, ex) {
  const cool = ex.pose === 'cool';
  const sw = (i) => Math.sin(t * 1.0 + i * 0.9) * 0.9 + (cool ? Math.sin(t * 2 + i) * 0.8 + 1.4 : 0);
  // 奥の髪（暗め：内側の影色）
  ctx.beginPath();
  ctx.moveTo(-6.0, 0);
  ctx.bezierCurveTo(-9.5, 8, -11.5, 20, -12.5 + sw(1) * 0.5, 34);
  ctx.lineTo(-12 + sw(2), 46);
  ctx.lineTo(-4, 44);
  ctx.lineTo(4, 47 + sw(3) * 0.4);
  ctx.lineTo(12 + sw(4), 44);
  ctx.bezierCurveTo(13, 30, 11.5, 14, 6.2, 0);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -8, 0, 46);
  g.addColorStop(0, '#8d79c2');
  g.addColorStop(0.55, '#a491d6');
  g.addColorStop(0.8, 'rgba(190,176,236,0.55)');
  g.addColorStop(1, 'rgba(201,188,240,0)');
  ctx.fillStyle = g;
  ctx.fill();
  // 外側の毛束（S 字にうねる）
  const locks = [
    [-5.9, 3, -14.4 + sw(6), 24, 2.4, -0.12, 0.05],
    [6.1, 3, 14.8 + sw(7), 23, 2.4, 0.12, -0.05],
    [-3.0, -1, -6.4 + sw(2), 49, 3.6, -0.03, 0.06],
    [3.2, -1, 7.0 + sw(3), 49, 3.6, 0.03, -0.06],
    [-5.4, 0, -13.0 + sw(0), 36, 3.0, -0.09, 0.07],
    [5.6, 0, 13.6 + sw(5), 35, 3.0, 0.09, -0.07],
    [-4.8, -1, -10.6 + sw(1), 46.5, 3.6, -0.06, 0.08],
    [5.0, -1, 11.2 + sw(4), 46, 3.6, 0.06, -0.08],
  ];
  for (const [x0, y0, x1, y1, w, b1, b2] of locks) hairLock(ctx, x0, y0, x1, y1, w, b1, b2, lw, { dark: true, fade: y1 > 40 ? 0.92 : 0.6, rim: x1 > 0 });
  // 頭のふくらみ（毛束の根元を覆う）
  const dome = () => {
    ctx.beginPath();
    ctx.moveTo(-6.3, 4);
    ctx.bezierCurveTo(-7.4, -4, -4.6, -9.0, 0.2, -9.0);
    ctx.bezierCurveTo(5.0, -9.0, 7.6, -4, 6.5, 4);
  };
  dome();
  ctx.lineTo(4, 8);
  ctx.lineTo(-4, 8);
  ctx.closePath();
  const gd = ctx.createLinearGradient(-6, -9, 6, 4);
  gd.addColorStop(0, N.hair);
  gd.addColorStop(1, N.hairShade);
  ctx.fillStyle = gd;
  ctx.fill();
  dome();
  ctx.strokeStyle = N.hairLine;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function topHair2(ctx, t, lw, earPose) {
  // 頭頂のかたまり（顔より一回り大きく）
  const cap = () => {
    ctx.beginPath();
    ctx.moveTo(-6.1, 1.0);
    ctx.bezierCurveTo(-7.0, -5.0, -4.2, -9.0, 0.2, -9.0);
    ctx.bezierCurveTo(4.6, -9.0, 7.3, -5.4, 6.3, 1.0);
    ctx.bezierCurveTo(5.4, -3.4, 2.4, -5.6, 0.2, -5.6);
    ctx.bezierCurveTo(-2.4, -5.6, -5.2, -3.4, -6.1, 1.0);
    ctx.closePath();
  };
  cap();
  const g = ctx.createLinearGradient(-4, -9, 5, -1);
  g.addColorStop(0, N.hairHi);
  g.addColorStop(0.5, N.hair);
  g.addColorStop(1, N.hairMid);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  cap();
  ctx.clip();
  ctx.fillStyle = 'rgba(120,98,196,0.25)';
  ell(ctx, 5.6, -3, 2.4, 5.5, 0.3);
  ctx.fill();
  // 毛流れの線
  ctx.fillStyle = 'rgba(118,97,159,0.45)';
  for (const [x0, x1] of [[-1.5, -4.8], [0.6, -2.0], [1.4, 3.6], [2.6, 5.6]]) {
    taper(ctx, cub([x0 * 0.3, -8.6], [x0, -8.0], [x1 * 0.9, -6.4], [x1, -4.0], 8), lw * 1.1, 0.1, 0.05);
  }
  // 天使の輪（ギザギザの光の帯）
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  const hy = -6.6;
  ctx.moveTo(-5.0, hy + 1.8);
  for (let i = 0; i <= 9; i++) {
    const x = -5.0 + i * 1.08;
    const y = hy - Math.sin((i / 9) * Math.PI) * 1.0;
    ctx.lineTo(x, y - 0.35);
    ctx.lineTo(x + 0.54, y + 0.6);
  }
  ctx.lineTo(5.2, hy + 1.8);
  ctx.closePath();
  ctx.globalAlpha *= 0.5;
  ctx.fill();
  ctx.restore();
  cap();
  ctx.strokeStyle = N.hairLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 前髪（根元は頭の内側でクリップ）
  ctx.save();
  ell(ctx, 0.1, -1.0, 6.4, 7.1);
  ctx.clip();
  const sw = Math.sin(t * 1.2) * 0.12;
  const bangs = [
    [-4.9, -6.0, -5.6, 2.2, 1.6, -0.08, 0.03],
    [-3.6, -7.4, -3.9 + sw, -0.2, 2.1, -0.07, 0.01],
    [-2.0, -8.0, -2.1 + sw, -1.0, 2.0, -0.03, 0.02],
    [-0.6, -8.2, -0.4 + sw, 1.0, 1.2, 0.0, 0.03],
    [0.7, -8.2, 1.3 + sw, -1.4, 2.0, 0.04, 0.0],
    [2.3, -7.9, 3.0 + sw, -0.5, 2.1, 0.05, -0.01],
    [3.7, -7.3, 4.5 + sw, -1.6, 1.8, 0.06, 0.0],
    [4.9, -6.0, 5.8, 2.2, 1.6, 0.08, -0.03],
  ];
  for (const [x0, y0, x1, y1, w, b1, b2] of bangs) hairLock(ctx, x0, y0, x1, y1, w, b1, b2, lw * 0.9, {});
  ctx.restore();
  // 遊び毛（細い毛）
  ctx.fillStyle = N.hairLine;
  taper(ctx, cub([-1.2, -6.4], [-1.6, -3.5], [-2.8, -1.0], [-2.4, 1.2 + sw], 10), lw * 1.2, 0.3, 0.02);
  taper(ctx, cub([2.6, -6.4], [3.4, -3.6], [2.4, -1.0], [2.9, 1.0 - sw], 10), lw * 1.1, 0.3, 0.02);
  // アホ毛
  const ah = Math.sin(t * 2.0) * 0.4;
  ctx.fillStyle = N.hair;
  taper(ctx, cub([0.4, -8.9], [0.6, -11.4], [2.6 + ah, -12.4], [3.6 + ah, -10.8], 10), 0.45, 0.8, 0.05, 0.6);
  ctx.fillStyle = N.hairLine;
  taper(ctx, cub([0.2, -8.9], [0.4, -11.6], [2.6 + ah, -12.7], [3.6 + ah, -10.8], 10), lw * 1.3, 0.6, 0.05, 0.6);
}

function sideLocks2(ctx, t, lw, earPose, st) {
  const s1 = Math.sin(t * 1.1) * 0.5, s2 = Math.sin(t * 1.1 + 1.3) * 0.5;
  // 顔まわり（頬にかかる短い束）
  hairLock(ctx, -4.6, -5.6, -5.6 + s1 * 0.3, 7.2, 1.8, -0.05, 0.04, lw, {});
  // 肩の前に落ちる長い束（毛先は透ける）
  hairLock(ctx, -5.2, -5.0, -7.8 + s1, 24, 2.6, -0.06, 0.06, lw, { fade: 0.85 });
  hairLock(ctx, -4.6, -4.6, -5.4 + s2, 19, 1.6, -0.03, 0.07, lw, { fade: 0.85 });
  if (earPose) {
    // 耳にかけた髪
    hairLock(ctx, 3.2, -5.6, 6.8, 4.0, 1.6, 0.14, 0.02, lw, {});
    hairLock(ctx, 5.6, -1.0, 7.8 + s2, 20, 2.0, 0.05, -0.03, lw, { fade: 0.85, rim: true });
  } else {
    hairLock(ctx, 4.8, -5.6, 5.8 - s1 * 0.3, 6.8, 1.8, 0.05, -0.04, lw, {});
    hairLock(ctx, 5.3, -5.0, 8.1 + s2, 23, 2.6, 0.06, -0.06, lw, { fade: 0.85, rim: true });
    hairLock(ctx, 4.7, -4.6, 5.7 + s1, 18, 1.5, 0.03, -0.06, lw, { fade: 0.85 });
  }
  // 細い遊び毛
  ctx.fillStyle = 'rgba(118,97,159,0.8)';
  taper(ctx, cub([-4.9, -2.5], [-6.4, 2], [-5.0, 6], [-6.6 + s2, 10], 10), lw, 0.2, 0.02);
}

function hairPin(ctx, t, lw) {
  // 星と三日月の髪飾り（画面右上）
  ctx.save();
  ctx.translate(4.0, -6.0);
  ctx.rotate(0.35);
  ctx.fillStyle = N.gold;
  ctx.strokeStyle = N.goldLine;
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  ctx.arc(0, 0, 1.15, 0.4, Math.PI * 1.75);
  ctx.arc(0.45, -0.3, 0.85, Math.PI * 1.6, 0.6, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  drawStarPom(ctx, 5.3, -5.1, 0.8, 0.3, lw * 0.6, 0.9);
  drawStarPom(ctx, 3.3, -4.4, 0.45, -0.2, lw * 0.5, 0.6);
  // 揺れる小さな鎖の星
  const sw = Math.sin(t * 1.6) * 0.3;
  ctx.strokeStyle = N.goldLine;
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(5.4, -4.4);
  ctx.quadraticCurveTo(5.6 + sw * 0.5, -3.0, 5.7 + sw, -2.2);
  ctx.stroke();
  drawStarPom(ctx, 5.7 + sw, -1.8, 0.42, sw, lw * 0.5, 0.8);
}

function portraitFx2(ctx, t, ex, expression) {
  if (ex.teary) {
    const p = fract(t * 0.4);
    drawTear(ctx, -3.3, 2.0 + p * 4, 0.42, Math.sin(p * Math.PI) * 0.9);
  }
  if (expression === 'sleepy' && yawnAmt(t) > 0.3) {
    ctx.save();
    for (let i = 0; i < 2; i++) {
      const p = fract(t * 0.25 + i * 0.5);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.7;
      ctx.fillStyle = '#e3dcff';
      ctx.font = `italic ${2.2 + p * 1.6}px serif`;
      ctx.fillText('z', 7 + p * 5, -6 - p * 6);
    }
    ctx.restore();
  }
  if (expression === 'happy') {
    for (let i = 0; i < 2; i++) {
      const p = fract(t * 0.3 + i / 2);
      heart(ctx, 6 + i * 3, -9 - p * 6, 0.7 + i * 0.15, Math.sin(p * Math.PI) * 0.75);
    }
  }
  if (expression === 'pout') {
    ctx.save();
    ctx.globalAlpha = 0.7 + Math.sin(t * 4) * 0.2;
    ctx.fillStyle = 'rgba(242,140,166,0.8)';
    taper(ctx, cub([6.5, -9], [7.2, -9.8], [8.2, -9.8], [8.6, -8.8], 6), 0.25);
    taper(ctx, cub([7.6, -7.8], [8.6, -8.2], [9.0, -7.3], [8.8, -6.6], 6), 0.25);
    ctx.restore();
  }
  if (expression === 'surprised') {
    ctx.save();
    ctx.fillStyle = 'rgba(255,246,216,0.95)';
    for (const a of [-1.0, -0.6, -0.2]) {
      taper(ctx, [[7 + Math.cos(a) * 1.5, -7 + Math.sin(a) * 1.5], [7 + Math.cos(a) * 3.5, -7 + Math.sin(a) * 3.5]], 0.3, 0.8, 0.1);
    }
    ctx.restore();
  }
  if (ex.star) {
    for (const [x, y] of [[EYEL[0], EYEL[1]], [EYER[0], EYER[1]]]) {
      const tw = Math.sin(t * 6 + x) * 0.5 + 0.5;
      sparkle(ctx, x + 0.6, y - 0.6, 0.5 + tw * 0.5, '#ffffff', 0.85);
    }
    for (let i = 0; i < 6; i++) {
      const a = t * 0.7 + (i * TAU) / 6;
      sparkle(ctx, Math.cos(a) * 11, Math.sin(a) * 8 - 1, 0.6 + (Math.sin(t * 4 + i) * 0.5 + 0.5) * 0.8, C.star, 0.8);
    }
  }
}
// ---------------------------------------------------------------- chibi Nemu (改訂版)
// (x,y)=体の中心。ローカル座標: アホ毛 ~-27、頭頂 ~-24、足 ~+21（約 48）。2.7 頭身の今風ちびキャラ。
// ※ ちびキャラにはお色気要素を入れない（可愛さのみ）。
let _off = null;
export function drawNemuVector(ctx, x, y, o = {}) {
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
    drawNemuVector(oc, half, half + 2 * sc, { ...o, alpha: 1 });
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
  const m = ctx.getTransform();
  const px = Math.hypot(m.a, m.b) * sc;
  const detail = px >= 1.8;
  const lw = clamp(0.9 / px, 0.32, 0.7);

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
  const la = facing > 0 ? aim : Math.PI - aim;

  // ---- pose
  let bodyDy = 0, lean = 0, wind = 0, headRot = 0, headDy = 0, jx = 0, sy = 1, yawn = 0;
  const breath = Math.sin(t * 2.2);
  if (state === 'idle') {
    yawn = (lowLight || awake) ? 0 : yawnAmt(t * 0.85 + 3.0);
    headRot = Math.sin(t * 1.1) * 0.05 + yawn * 0.12 + 0.03;
    headDy = yawn * -0.4;
    sy = 1 + breath * 0.018;
    bodyDy = -breath * 0.25;
    wind = 0.08;
  } else if (state === 'run') {
    const b = Math.abs(Math.sin(t * 9));
    bodyDy = -b * 2.6;
    sy = 0.97 + b * 0.05;
    lean = 0.12;
    wind = 0.6;
    headRot = 0.03 + Math.sin(t * 18) * 0.025;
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

  // 表情
  const blink = blinkAmt(t, 3.8, 0.18, 3);
  let top = lowLight ? -0.22 : state === 'idle' ? -0.1 : state === 'run' ? -0.16 : -0.2;
  if (awake) top = -0.34;
  if (yawn > 0.25) top = 0.12;
  top = lerp(top, 0.12, blink);
  const ex = { top, look: state === 'idle' ? -0.35 : 0.5, star: awake, teary: lowLight && !awake, squeeze: state === 'hurt', yawn, state, awake, lowLight };

  ctx.translate(jx, bodyDy);
  if (state === 'dash') drawMofu(ctx, -9.5, 1, 10, t * 2, { rot: -0.7, lw: 0.6 });

  // ---- 後ろ髪
  ctx.save();
  ctx.rotate(lean * 0.9);
  ctx.translate(0, headDy * 0.5);
  chibiBackHair2(ctx, wx, t, wind, lw);
  ctx.restore();

  // ---- 体
  ctx.save();
  ctx.rotate(lean);
  ctx.scale(1, sy);
  chibiLegs2(ctx, state, t, lw);
  chibiDress2(ctx, wx, t, wind, lw, detail);
  ctx.restore();

  // ---- 頭
  ctx.save();
  ctx.rotate(lean * 0.9);
  ctx.scale(1, sy);
  ctx.translate(0, -2.5 + headDy);
  ctx.rotate(headRot);
  ctx.translate(0, 2.5);
  chibiHead2(ctx, t, ex, wx, wind, lw, detail);
  ctx.restore();

  // ---- まくら・腕・モフ
  if (state === 'dash') {
    chibiDash2(ctx, la, lean, t, lw);
  } else {
    ctx.save();
    ctx.rotate(lean);
    ctx.scale(1, sy);
    const hug = state === 'hurt' ? 1 : 0;
    pillow2(ctx, 0.5, 6.4, 16, 10, -0.08 + Math.sin(t * 2.2) * 0.02, lw, hug * 0.5, detail);
    drawMofu(ctx, 4.8, 3.6 + (state === 'run' ? Math.sin(t * 9 + 1) * 0.6 : 0), 9, t, { rot: -0.22, lw: 0.55 });
    chibiArm2(ctx, -1, [-5.0, -1.4], [-7.2, 4.0], [-2.6, 6.6], lw);
    if (yawn > 0.05) {
      // あくびを手で隠す
      const p = clamp(yawn * 1.5, 0, 1);
      ctx.save();
      ctx.translate(0, -2.5 + headDy);
      ctx.rotate(headRot);
      ctx.translate(0, 2.5);
      chibiArm2(ctx, 1, [5.0, -1.4], [lerp(7.2, 6.4, p), lerp(4.0, 1.0, p)], [lerp(2.8, 1.6, p), lerp(6.6, -5.0, p)], lw);
      ctx.restore();
    } else {
      chibiArm2(ctx, 1, [5.0, -1.4], [7.2, 4.0], [2.8, 6.6], lw);
    }
    ctx.restore();
  }

  // ---- エフェクト
  if (state === 'hurt') {
    for (let i = 0; i < 2; i++) {
      const p = fract(t * 2.2 + i * 0.5);
      drawTear(ctx, (i ? 1 : -1) * (9 + p * 5), -9 - p * 4 + p * p * 10, 1.3, 1 - p);
    }
  }
  if (ex.teary && state !== 'hurt') {
    const p = fract(t * 0.6);
    drawTear(ctx, -5.2, -7.5 + p * 4, 0.9, Math.sin(p * Math.PI));
  }
  if (awake) {
    for (let i = 0; i < 5; i++) {
      const a = t * 2.4 + (i * TAU) / 5;
      const r = 15 + Math.sin(t * 5 + i) * 1.5;
      sparkle(ctx, Math.cos(a) * r, -9 + Math.sin(a) * r * 0.8, 1.8 + Math.sin(t * 9 + i * 2) * 0.8, C.star, 0.9);
    }
  }
  if (yawn > 0.3) {
    ctx.save();
    ctx.globalAlpha *= Math.min(1, (yawn - 0.3) * 3) * 0.8;
    ctx.fillStyle = '#e3dcff';
    ctx.font = 'italic 5px serif';
    ctx.translate(11, -22);
    ctx.scale(facing, 1);
    ctx.fillText('z', 0, 0);
    ctx.font = 'italic 3.5px serif';
    ctx.fillText('z', 3.5 * facing, -3.5);
    ctx.restore();
  }
  ctx.restore();
}

function chibiBackHair2(ctx, wx, t, wind, lw) {
  const w = (i) => Math.sin(t * (1.6 + wind * 6) + i * 1.3) * (0.4 + wind * 1.3);
  ctx.beginPath();
  ctx.moveTo(-9.6, -14);
  ctx.bezierCurveTo(-11.0, -4, -10.2 + wx * 0.3, 6, -10.0 + wx + w(1), 14);
  ctx.quadraticCurveTo(-7.5 + wx * 0.9, 9.5, -5.0 + wx * 0.85 + w(2), 15.5);
  ctx.quadraticCurveTo(-2.6 + wx * 0.8, 10.5, 0 + wx * 0.8 + w(3), 13.5);
  ctx.quadraticCurveTo(2.6 + wx * 0.8, 10.5, 5.0 + wx * 0.85 + w(4), 16);
  ctx.quadraticCurveTo(7.5 + wx * 0.9, 9.5, 10.2 + wx + w(5), 13.5);
  ctx.bezierCurveTo(10.6 + wx * 0.3, 4, 11.2, -4, 9.8, -14);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, -14, 0, 15);
  g.addColorStop(0, '#9a86cc');
  g.addColorStop(0.7, '#b6a6e4');
  g.addColorStop(1, 'rgba(206,194,244,0.35)');
  ctx.fillStyle = g;
  ctx.fill();
  hairLock(ctx, -9.0, -12, -11.4 + wx + w(5), 12.5, 3.4, -0.07, 0.06, lw, { dark: true, fade: 0.7, hi: false, cheap: true });
  hairLock(ctx, 9.2, -12, 11.6 + wx + w(6), 12, 3.4, 0.07, -0.06, lw, { dark: true, fade: 0.7, hi: false, rim: true, cheap: true });
}

function chibiLegs2(ctx, state, t, lw) {
  let lA = 0, rA = 0;
  if (state === 'run') { lA = Math.sin(t * 9) * 2.2; rA = -lA; }
  for (const [sx, d] of [[-1, lA], [1, rA]]) {
    const s = [[sx * 2.4, 12.5, 1.5], [sx * 2.2 + d * 0.4, 16.5, 1.25], [sx * 2.1 + d, 19.6, 1.0]];
    const ol = outline(s);
    skinFill(ctx, () => outlinePath(ctx, ol, false, true), lw, null);
    // 足（ふわふわのルームシューズ）
    ctx.fillStyle = '#f3ecfe';
    ell(ctx, sx * 2.4 + d, 20.6, 2.3, 1.4);
    ctx.fill();
    ctx.strokeStyle = N.gownLine;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.fillStyle = N.ribbon;
    ell(ctx, sx * 2.4 + d + 0.4, 19.8, 0.7, 0.5);
    ctx.fill();
  }
}

function chibiDress2(ctx, wx, t, wind, lw, detail) {
  const fl = Math.sin(t * (2 + wind * 8)) * (0.3 + wind);
  // スカート（Aライン＋シフォンの重ね）
  const sk = (ext, wav) => {
    ctx.beginPath();
    ctx.moveTo(-4.6, -1.5);
    ctx.bezierCurveTo(-6.0, 3, -8.6 + wx * 0.15, 9, -9.6 + wx * 0.3 + fl * 0.5, 13 + ext);
    const n = 6;
    for (let i = 1; i <= n; i++) {
      const xx = lerp(-9.6 + wx * 0.3 + fl * 0.5, 9.6 + wx * 0.3 - fl * 0.5, i / n);
      const xp = lerp(-9.6 + wx * 0.3 + fl * 0.5, 9.6 + wx * 0.3 - fl * 0.5, (i - 0.5) / n);
      ctx.quadraticCurveTo(xp, 13 + ext + wav, xx, 13 + ext);
    }
    ctx.bezierCurveTo(8.6 + wx * 0.15, 9, 6.0, 3, 4.6, -1.5);
    ctx.closePath();
  };
  sk(2.4, 1.0);
  ctx.fillStyle = `rgba(${N.chiffonRGB},0.55)`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(134,112,184,0.5)';
  ctx.lineWidth = lw;
  ctx.stroke();
  sk(0, 1.4);
  const g = ctx.createLinearGradient(0, -2, 0, 14);
  g.addColorStop(0, N.gown);
  g.addColorStop(1, N.gownMid);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(120,98,196,0.22)';
  ctx.beginPath();
  ctx.moveTo(3.4, 0); ctx.bezierCurveTo(4.5, 5, 6, 9, 5, 16); ctx.lineTo(12, 16); ctx.lineTo(12, 0); ctx.fill();
  ctx.fillStyle = 'rgba(134,112,184,0.45)';
  for (const xx of [-4.5, -1.2, 2.2, 5.2]) taper(ctx, [[xx * 0.6, 3], [xx * 0.85, 8], [xx + wx * 0.2, 14]], lw * 1.2, 0.05, 0.5);
  ctx.restore();
  sk(0, 1.4);
  ctx.strokeStyle = N.gownLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 胸元（キャミソール）
  ctx.beginPath();
  ctx.moveTo(-4.7, -1.8);
  ctx.quadraticCurveTo(-2.4, -3.2, 0, -2.2);
  ctx.quadraticCurveTo(2.4, -3.2, 4.7, -1.8);
  ctx.lineTo(4.9, 1.6);
  ctx.quadraticCurveTo(0, 2.4, -4.9, 1.6);
  ctx.closePath();
  ctx.fillStyle = '#f8f3ff';
  ctx.fill();
  ctx.strokeStyle = N.gownLine;
  ctx.stroke();
  ctx.fillStyle = N.ribbon;
  ctx.beginPath();
  ctx.moveTo(-4.9, 1.2); ctx.quadraticCurveTo(0, 2.0, 4.9, 1.2); ctx.lineTo(4.9, 2.3); ctx.quadraticCurveTo(0, 3.1, -4.9, 2.3); ctx.closePath();
  ctx.fill();
  if (detail) bow(ctx, 0, -2.0, 0.7, lw, 0);
}

function chibiArm2(ctx, side, S, E, W, lw) {
  const s = [];
  for (let i = 0; i <= 4; i++) { const q = i / 4; s.push([lerp(S[0], E[0], q), lerp(S[1], E[1], q), lerp(1.5, 1.2, q)]); }
  for (let i = 1; i <= 4; i++) { const q = i / 4; s.push([lerp(E[0], W[0], q), lerp(E[1], W[1], q), lerp(1.2, 1.0, q)]); }
  const ol = outline(s);
  skinFill(ctx, () => outlinePath(ctx, ol, true, true), lw, null);
  // ふんわりした透け袖（短いパフ）
  ctx.fillStyle = `rgba(${N.chiffonRGB},0.75)`;
  ell(ctx, lerp(S[0], E[0], 0.25), lerp(S[1], E[1], 0.25), 2.3, 2.0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(134,112,184,0.6)';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 手
  ctx.fillStyle = N.skin;
  ell(ctx, W[0], W[1], 1.35, 1.15);
  ctx.fill();
  ctx.strokeStyle = N.skinLine;
  ctx.stroke();
  softSpot(ctx, W[0], W[1] + 0.3, 1.0, 0.7, N.cheek, 0.4);
}

function chibiFacePath(ctx) {
  ctx.beginPath();
  ctx.moveTo(-7.6, -14);
  ctx.bezierCurveTo(-8.0, -9.0, -7.2, -6.0, -4.6, -4.4);
  ctx.bezierCurveTo(-2.6, -3.3, -0.9, -2.9, 0, -2.9);
  ctx.bezierCurveTo(0.9, -2.9, 2.6, -3.3, 4.6, -4.4);
  ctx.bezierCurveTo(7.2, -6.0, 8.0, -9.0, 7.6, -14);
  ctx.closePath();
}

function chibiHead2(ctx, t, ex, wx, wind, lw, detail) {
  // 頭のふくらみ（後ろ）
  ctx.beginPath();
  ctx.ellipse(0, -13.6, 10.2, 10.2, 0, 0, TAU);
  const gd = ctx.createLinearGradient(-8, -23, 8, -5);
  gd.addColorStop(0, N.hair);
  gd.addColorStop(1, N.hairShade);
  ctx.fillStyle = gd;
  ctx.fill();
  ctx.strokeStyle = N.hairLine;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 顔
  skinFill(ctx, () => chibiFacePath(ctx), lw, () => {
    ctx.beginPath();
    ctx.moveTo(-8, -15.5);
    ctx.bezierCurveTo(-4, -12.5, -2, -14.5, 0, -13.4);
    ctx.bezierCurveTo(2, -12.6, 4, -14.6, 8, -12.6);
    ctx.lineTo(8, -20); ctx.lineTo(-8, -20);
    ctx.fill();
  });
  softSpot(ctx, -4.6, -7.0, 2.2, 1.2, N.cheek, 0.45);
  softSpot(ctx, 4.6, -7.0, 2.2, 1.2, N.cheek, 0.45);
  // 目
  if (ex.squeeze) {
    ctx.fillStyle = N.lash;
    for (const sd of [-1, 1]) {
      taper(ctx, [[sd * 5.0, -11.6], [sd * 3.0, -10.2], [sd * 5.0, -8.9]], 0.75, 0.3, 0.3);
    }
  } else {
    const p = { top: ex.top, look: ex.look, star: ex.star, teary: ex.teary, detail, irisS: 1.05 };
    animeEye(ctx, -3.6, -10.1, 4.7, -1, p);
    animeEye(ctx, 3.6, -10.1, 4.7, 1, p);
  }
  // 口
  ctx.save();
  ctx.translate(0, -5.4);
  if (ex.yawn > 0.15 || ex.state === 'run') {
    const oh = ex.yawn > 0.15 ? 0.6 + ex.yawn * 0.6 : 0.55;
    ell(ctx, 0, 0, 0.75, oh);
    ctx.fillStyle = N.mouthIn;
    ctx.fill();
  } else if (ex.squeeze || ex.lowLight) {
    ctx.fillStyle = N.lipLine;
    taper(ctx, [[-1.0, 0.2], [-0.5, -0.2], [0, 0.1], [0.5, -0.2], [1.0, 0.2]], 0.35, 0.3, 0.3);
  } else {
    ctx.fillStyle = N.lipLine;
    taper(ctx, cub([-0.9, -0.15], [-0.3, 0.3], [0.3, 0.3], [0.9, -0.15], 6), 0.35, 0.3, 0.3);
  }
  ctx.restore();
  // 前髪
  ctx.save();
  ell(ctx, 0, -13.2, 9.8, 10.2);
  ctx.clip();
  const sw = Math.sin(t * 1.4) * 0.2 + wx * 0.04;
  const bangs = [
    [-7.8, -19, -8.6, -6.5, 3.0, -0.08, 0.03],
    [-5.6, -22, -6.0 + sw, -11.6, 3.4, -0.06, 0.01],
    [-2.8, -23, -2.8 + sw, -12.6, 3.3, -0.03, 0.02],
    [-0.4, -23.4, 0.0 + sw, -10.6, 2.0, 0.0, 0.03],
    [1.6, -23.4, 2.4 + sw, -12.8, 3.4, 0.04, 0.0],
    [4.4, -22.6, 5.6 + sw, -11.6, 3.4, 0.06, -0.01],
    [7.6, -19, 8.6, -6.5, 3.0, 0.08, -0.03],
  ];
  for (const [x0, y0, x1, y1, w, b1, b2] of bangs) hairLock(ctx, x0, y0, x1, y1, w, b1, b2, lw, { hi: detail, cheap: !detail });
  // 天使の輪
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(-1, -19.6, 6.4, 1.0, -0.05, Math.PI, TAU);
  ctx.ellipse(-1, -19.6, 6.4, 0.3, -0.05, 0, Math.PI, true);
  ctx.fill();
  ctx.restore();
  // 横の毛束（顔の両脇）
  hairLock(ctx, -8.4, -16, -9.4 + wx * 0.2, 3, 2.6, -0.04, 0.05, lw, { fade: 0.5, hi: detail, cheap: !detail });
  hairLock(ctx, 8.4, -16, 9.4 + wx * 0.2, 3, 2.6, 0.04, -0.05, lw, { fade: 0.5, hi: detail, rim: true, cheap: !detail });
  // アホ毛
  const ah = Math.sin(t * 2.6) * 0.6;
  ctx.fillStyle = N.hairLine;
  taper(ctx, cub([0.4, -23.4], [0.6, -27], [3.2 + ah, -28], [4.2 + ah, -25.6], 8), Math.max(lw * 1.6, 0.6), 0.6, 0.05, 0.6);
  // 星の髪飾り
  drawStarPom(ctx, 7.2, -19.5, 1.7, 0.3, lw * 0.8, 0.8);
  ctx.fillStyle = N.gold;
  ctx.beginPath();
  ctx.arc(5.0, -21.4, 1.3, 0.4, Math.PI * 1.75);
  ctx.arc(5.5, -21.8, 1.0, Math.PI * 1.6, 0.6, true);
  ctx.closePath();
  ctx.fill();
}

function chibiDash2(ctx, la, lean, t, lw) {
  // まくらを突き出す
  const d = 12;
  const px = Math.cos(la) * d, py = Math.sin(la) * d - 1;
  ctx.save();
  chibiArm2(ctx, -1, [-4.2, -1.2], [lerp(-4.2, px, 0.45) - 1, lerp(-1.2, py, 0.45) + 1.5], [px - Math.cos(la) * 5 - 0.8, py - Math.sin(la) * 5 + 1.2], lw);
  pillow2(ctx, px, py, 15, 10, la + Math.PI / 2 * 0.0 + 0.0, lw, 0.6, false);
  // 突進の軌跡
  ctx.strokeStyle = 'rgba(255,246,216,0.6)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = -1; i <= 1; i++) {
    const ox = -Math.sin(la) * i * 4, oy = Math.cos(la) * i * 4;
    ctx.moveTo(px - Math.cos(la) * 9 + ox, py - Math.sin(la) * 9 + oy);
    ctx.lineTo(px - Math.cos(la) * (16 + Math.abs(i) * -3) + ox, py - Math.sin(la) * (16 + Math.abs(i) * -3) + oy);
  }
  ctx.stroke();
  chibiArm2(ctx, 1, [4.2, -1.2], [lerp(4.2, px, 0.45) + 0.5, lerp(-1.2, py, 0.45) + 2], [px - Math.cos(la) * 5 + 0.8, py - Math.sin(la) * 5 + 2], lw);
  ctx.restore();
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
  specialReady: ['ん…流れ星、呼べそう', 'おねがい…きいてくれる？', 'いまなら、届くかも'],
  start: ['ん…じゃあ、始めよっか', '悪い夢は、わたしが払ってあげる', 'モフ、離れないでね…？', 'ねぇ…ちゃんと見ててね', '夜のおさんぽ、付き合って？'],
  levelup: ['ん…悪くないかも', 'ねぇ、ほめてくれないの…？', 'ふふ…もっと欲しくなっちゃう', '星のかけら…あったかいね', 'わたし、まだ強くなれるみたい'],
  combo: ['ん…もう終わり？', 'ふふ…見とれてた？', 'まとめて、おやすみなさい', 'このくらい、余裕だよ…？', 'ねぇ…今の、ちゃんと見てた？'],
  hurt: ['っ…乱暴なのは、嫌い', 'んっ…痛いってば', '…ちょっと、やめて？', 'もう…髪が乱れちゃう', '…いまの、怒っていい？'],
  lowLight: ['…暗いの、ちょっと苦手', 'ねぇ…そばにいて', 'まだ…眠っちゃだめ…', 'ひかりが…遠いな…', 'モフ…ぎゅってして…'],
  bossSpawn: ['…ずいぶん大きいのが来たね', 'ふぅん…わたしと遊びたいの？', '起こしたのは、あなた？', 'いいよ…相手してあげる', 'ん…ちょっと本気、出そうかな'],
  victory: ['ん…朝、来ちゃったね', 'おつかれさま…ふぁ', 'ねぇ、ごほうびは…？', 'やっと眠れる…おやすみ', '夜、守れたね…えらいでしょ'],
  gameover: ['…ん、目、覚めちゃった', 'まだ…眠っていたかったな', '次は…もっと上手にやるね', '…ふぁ。もう一回、付き合って？', '夢、終わっちゃった…'],
  idle: ['…すぅ…すぅ…', '…ふぁ。まだ眠いんだけど', '止まってると、時間も眠るの', '…ん、髪、ほどけてきちゃった', 'ねぇ、退屈なんだけど…？', 'モフ…あったかい…'],
  // 結果画面・おもいで用（進行/UI）
  newRecord: ['ふふ…今夜のわたし、いちばんだったでしょ', 'ねぇ…今の記録、ちゃんと覚えててね', '…ん、自分でもびっくりしちゃった', 'ほめて？ ちゃんと、言葉で'],
  nearBoss: ['あの月…次は、逃がさないから', '…あと少しだったのに。もう一回、ね？', 'ん…夜明け、もうちょっとだったな'],
  shortRun: ['…もう？ まだ、始まったばかりなのに', 'ねぇ、今のはなし…にしてくれる？', 'ふぁ…ちょっと、寝ぼけてたみたい'],
  firstVictory: ['はじめての朝…あなたと見られて、よかった', 'ん…夜明けって、こんなにきれいなんだね', 'ねぇ…ずっと、そばにいてくれたの？'],
  memory: ['…わたしの顔、またひとつ見られちゃったね', 'ふふ…おもいで、ふえたね', 'ねぇ…あとで、ゆっくり見返してね？'],
};

const LINE_EXPR = {
  start: 'sleepy', levelup: 'smile', combo: 'smile', hurt: 'teary', lowLight: 'teary',
  bossSpawn: 'awake', victory: 'happy', gameover: 'teary', idle: 'sleepy',
};
// 一部のセリフは個別の表情に
const LINE_EXPR_OVERRIDE = {
  '悪い夢は、わたしが払ってあげる': 'smile', 'ねぇ…ちゃんと見ててね': 'smile', '夜のおさんぽ、付き合って？': 'smile',
  'ねぇ、ほめてくれないの…？': 'pout', '星のかけら…あったかいね': 'happy',
  'まとめて、おやすみなさい': 'awake', 'ねぇ…今の、ちゃんと見てた？': 'happy',
  'っ…乱暴なのは、嫌い': 'pout', '…ちょっと、やめて？': 'pout', '…いまの、怒っていい？': 'pout',
  '…ずいぶん大きいのが来たね': 'surprised',
  'おつかれさま…ふぁ': 'sleepy', 'やっと眠れる…おやすみ': 'sleepy', 'ねぇ、ごほうびは…？': 'pout',
  '次は…もっと上手にやるね': 'smile', '…ふぁ。もう一回、付き合って？': 'sleepy',
  '止まってると、時間も眠るの': 'smile', '…ん、髪、ほどけてきちゃった': 'smile', 'ねぇ、退屈なんだけど…？': 'pout',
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


// ---------------------------------------------------------------------------
// Illustrated portraits (optional). If assets/nemu/manifest.json exists (made by
// colab/nemu_lab.ipynb), those images are used for drawNemuPortrait / drawNemuFramed; any
// missing expression falls back to the vector drawing above.
// manifest: {
//   framing?: { faceX, faceY, headH },          // defaults for every expression (fractions of the image)
//   expressions: { smile: { file, w, h, framing? }, ... },
//   sprites: { idle|run|dash|hurt: { file, footY?, scale? } } }  (in-game chibi)
// framing: where the face is in the image, so every screen can frame the face the same way.
//   faceX, faceY = face centre (between the eyes and the mouth) as a fraction of width / height from the top-left,
//   headH        = head height (hair top to chin) as a fraction of the image height.
//   The chibi expression set: faceX ≈ 0.47, faceY ≈ 0.25, headH ≈ 0.30. faceX is re-measured from the
//   alpha channel at load (centre of the hair silhouette around the head) when the browser allows it.
const VECTOR_FACE_Y = 0.89;   // vector portrait: face centre height above the feet, as a fraction of h
const VECTOR_HEAD_H = 0.15;   // vector portrait: head height as a fraction of h
const DEFAULT_FRAMING = { faceX: 0.47, faceY: 0.25, headH: 0.3 };
const portraitImages = {};
const spriteImages = {};
/** version は絵が読み込まれるたびに増える（焼き込みキャッシュの鍵に使う） */
export const portraitArt = { loaded: false, version: 0, expressions: portraitImages };

/** 頭のまわり（上から 4〜14%）の不透明な幅の中心 → 顔の横位置 */
function measureFaceX(img, fallback) {
  try {
    const w = 96, h = Math.round(96 * img.naturalHeight / img.naturalWidth);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const y0 = Math.floor(h * 0.04), y1 = Math.ceil(h * 0.14);
    const d = g.getImageData(0, y0, w, y1 - y0).data;
    let sum = 0, n = 0;
    for (let y = 0; y < y1 - y0; y++) {
      let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 128) { if (a < 0) a = x; b = x; }
      if (a >= 0) { sum += (a + b + 1) / 2; n++; }
    }
    if (!n) return fallback;
    const fx = sum / n / w;
    return Math.abs(fx - fallback) < 0.1 ? fx : fallback;
  } catch { return fallback; }
}

(async () => {
  try {
    if (typeof fetch === 'undefined' || typeof Image === 'undefined') return;
    const base = new URL('../assets/nemu/', import.meta.url);
    const res = await fetch(new URL('manifest.json', base));
    if (!res.ok) return;
    const man = await res.json();
    const def = { ...DEFAULT_FRAMING, ...(man.framing || {}) };
    for (const [name, e] of Object.entries(man.expressions || {})) {
      const img = new Image();
      img.onload = () => {
        const f = { ...def, ...(e.framing || {}) };
        if (!(e.framing && e.framing.faceX != null)) f.faceX = measureFaceX(img, f.faceX);
        portraitImages[name] = { img, ...f };
        portraitArt.loaded = true;
        portraitArt.version++;
      };
      img.src = new URL(e.file, base).href;
    }
    // ポーズ違いの全身絵（おもいで・タイトル用）。名前は pose_<id>
    for (const [name, e] of Object.entries(man.poses || {})) {
      const img = new Image();
      img.onload = () => {
        const f = { ...def, ...(e.framing || {}) };
        f.faceX = measureFaceX(img, f.faceX);
        portraitImages[`pose_${name}`] = { img, ...f, pose: true };
        portraitArt.version++;
      };
      img.src = new URL(e.file, base).href;
    }
    for (const [name, e] of Object.entries(man.sprites || {})) {
      const img = new Image();
      img.onload = () => { spriteImages[name] = { img, footY: e.footY ?? 0.98, scale: e.scale ?? 1 }; };
      img.src = new URL(e.file, base).href;
    }
  } catch { /* no illustrated art: keep the vector portrait */ }
})();

function artFor(expression) {
  return portraitImages[expression] || (portraitArt.loaded && (portraitImages.sleepy || portraitImages.smile)) || null;
}

/** 全身の立ち絵。(x,y)=足元中央、h=絵の高さ px */
export function drawNemuPortrait(ctx, x, y, h, expression = 'sleepy', t = 0) {
  const art = artFor(expression);
  if (!art) return drawNemuPortraitVector(ctx, x, y, h, expression, t);
  const { img } = art;
  const dw = h * (img.naturalWidth / img.naturalHeight);
  const breathe = 1 + Math.sin(t * 1.6) * 0.006;
  const sway = Math.sin(t * 0.7) * h * 0.002;
  ctx.save();
  ctx.translate(x + sway, y);
  ctx.scale(1, breathe);
  // 顔の中心を x に合わせる（絵ごとの左右のずれを吸収）
  ctx.drawImage(img, -dw * art.faceX, -h, dw, h);
  ctx.restore();
}

/** 顔を基準に描く：顔の中心を (cx, cy) に、頭の高さを head px にする（顔アイコン・カットイン・サムネイル用） */
export function drawNemuFramed(ctx, cx, cy, head, expression = 'sleepy', t = 0) {
  const art = artFor(expression);
  if (!art) {
    const h = head / VECTOR_HEAD_H;
    return drawNemuPortraitVector(ctx, cx, cy + h * VECTOR_FACE_Y, h, expression, t);
  }
  const { img } = art;
  const h = head / art.headH, w = h * (img.naturalWidth / img.naturalHeight);
  const breathe = Math.sin(t * 1.6) * head * 0.004;
  ctx.drawImage(img, cx - w * art.faceX, cy - h * art.faceY + breathe, w, h);
}

/** 顔の位置（絵の高さに対する割合）。framing を知りたい画面用 */
export function nemuFraming(expression = 'sleepy') {
  const a = artFor(expression);
  return a ? { faceX: a.faceX, faceY: a.faceY, headH: a.headH, aspect: a.img.naturalWidth / a.img.naturalHeight, image: true }
    : { faceX: 0.5, faceY: 1 - VECTOR_FACE_Y, headH: VECTOR_HEAD_H, aspect: 0.5, image: false };
}


// In-game chibi. Uses sprite images (idle/run/dash/hurt) when present, else the vector chibi.
// The sprite is drawn ~58px tall (x scale), feet at y + 21 like the vector chibi, with procedural motion.
export function drawNemu(ctx, x, y, o = {}) {
  const state = o.state || 'idle';
  const art = spriteImages[state] || (state === 'dash' && spriteImages.run) || spriteImages.idle;
  if (!art) return drawNemuVector(ctx, x, y, o);
  const { img, footY, scale: sScale } = art;
  const t = o.t || 0, sc = (o.scale || 1) * sScale;
  const H = 58 * sc, Wd = H * (img.naturalWidth / img.naturalHeight);
  let bob = 0, sx = 1, sy = 1, rot = 0, shake = 0;
  if (state === 'idle') { sy = 1 + Math.sin(t * 2.2) * 0.02; sx = 2 - sy; }
  else if (state === 'run') { bob = -Math.abs(Math.sin(t * 12)) * 3 * sc; rot = Math.sin(t * 12) * 0.05; }
  else if (state === 'dash') { sx = 1.12; sy = 0.92; }
  else if (state === 'hurt') { shake = Math.sin(t * 60) * 1.5 * sc; rot = -0.12; }
  const facing = o.facing || 1;
  ctx.save();
  if (o.alpha != null && o.alpha < 1) ctx.globalAlpha *= o.alpha;
  ctx.translate(x + shake, y + 21 * sc + bob);
  if (o.awake) {
    const g = ctx.createRadialGradient(0, -H * 0.5, 2, 0, -H * 0.5, H * 0.7);
    g.addColorStop(0, 'rgba(255,246,216,0.45)'); g.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.fillStyle = g; ctx.fillRect(-H, -H * 1.2, H * 2, H * 1.4);
  }
  ctx.rotate(rot);
  ctx.scale(facing * sx, sy);
  if (o.lowLight && !(o.lowFx ?? window.__game?.fx?.lowFx)) ctx.filter = 'saturate(0.7) brightness(0.9)';
  ctx.drawImage(img, -Wd / 2, -H * footY, Wd, H);
  ctx.restore();
}
