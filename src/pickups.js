// 星のかけら（XP）と、まれに落ちるホットミルク/三日月のひかり（回復）
const MAX_PICKUPS = 400;
const TAU = Math.PI * 2;

// xpValue に応じた見た目（小→大）。
// 「拾うもの」は敵弾（紅＋暗い縁）とも、ネムの攻撃（ラベンダー・白・桃の加算の光、4 点のきらめき）とも被らない
// ミント〜翡翠の宝石の一族にする：縦長のひし形のカットの宝石＋細い深緑の縁＋柔らかいミントの後光。大きいほど明るく大きい。
const TIERS = [
  { max: 2, size: 5, core: '#d9fff0', glow: '#5fe3c0', halo: 0.35 },
  { max: 6, size: 7, core: '#e6fff5', glow: '#62ecc6', halo: 0.45 },
  { max: 20, size: 9, core: '#f2fffa', glow: '#6ff5cf', halo: 0.6 },
  { max: Infinity, size: 12, core: '#ffffff', glow: '#86ffd9', halo: 0.8 },
];
const tierOf = (v) => TIERS.findIndex((t) => v <= t.max);

export const PICKUP_TIERS = TIERS;
// 拾うものの色（描画層・回復アイテムの台座でも使う）
export const PICKUP_COLORS = { mint: '#5fe3c0', light: '#c9ffe9', deep: '#1f9e86', edge: '#0b3b36' };

/** 星のかけら（XP）の宝石（tier ごと）を原点中心に描く。大きさ = size×6 の正方形。描画層が焼き込む */
export function drawXpSparkle(g, tier) {
  const t = TIERS[tier];
  const S = t.size * 6, s = t.size;
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, S / 2);
  grad.addColorStop(0, hexA(t.glow, 0.55 * t.halo + 0.1));
  grad.addColorStop(0.3, hexA(t.glow, 0.22 * t.halo));
  grad.addColorStop(1, hexA(t.glow, 0));
  g.fillStyle = grad;
  g.fillRect(-S / 2, -S / 2, S, S);
  // 縦長のひし形（上が少し長いカット）
  const h1 = s * 1.45, h2 = s * 1.15, w = s * 0.95;
  g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -h1); g.lineTo(w, -h1 * 0.12); g.lineTo(0, h2); g.lineTo(-w, -h1 * 0.12); g.closePath();
  g.strokeStyle = PICKUP_COLORS.edge; g.lineWidth = Math.max(1.2, s * 0.26); g.stroke();
  g.fillStyle = t.glow; g.fill();
  // 面：左上は明るく、右下は深く
  g.fillStyle = t.core;
  g.beginPath(); g.moveTo(0, -h1); g.lineTo(-w, -h1 * 0.12); g.lineTo(0, -h1 * 0.12 + s * 0.12); g.closePath(); g.fill();
  g.fillStyle = hexA(PICKUP_COLORS.deep, 0.85);
  g.beginPath(); g.moveTo(w, -h1 * 0.12); g.lineTo(0, h2); g.lineTo(0, -h1 * 0.12 + s * 0.12); g.closePath(); g.fill();
  g.fillStyle = hexA(t.core, 0.55);
  g.beginPath(); g.moveTo(-w, -h1 * 0.12); g.lineTo(0, h2); g.lineTo(0, -h1 * 0.12 + s * 0.12); g.closePath(); g.fill();
  // 上の小さなハイライト
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(-w * 0.32, -h1 * 0.42, s * 0.13, s * 0.26, 0.5, 0, TAU); g.fill();
}

/** 拾うものの台座（回復）：深いミントの円盤＋ミントの輪。原点中心、半径 R */
function pickupBadge(ctx, x, y, R) {
  const g = ctx.createRadialGradient(x, y, R * 0.8, x, y, R * 1.9);
  g.addColorStop(0, 'rgba(95,227,192,0.35)'); g.addColorStop(1, 'rgba(95,227,192,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.9, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(10,52,48,0.92)';
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
  ctx.lineWidth = 2.4; ctx.strokeStyle = PICKUP_COLORS.mint; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(201,255,233,0.8)';
  ctx.beginPath(); ctx.arc(x, y, R - 2.6, 0, TAU); ctx.stroke();
  // 回復の「＋」（右上）
  const px = x + R * 0.78, py = y - R * 0.78, a = 3.6, b = 1.3;
  ctx.fillStyle = PICKUP_COLORS.edge; ctx.beginPath(); ctx.arc(px, py, a + 1.6, 0, TAU); ctx.fill();
  ctx.fillStyle = PICKUP_COLORS.light;
  ctx.fillRect(px - a, py - b, a * 2, b * 2); ctx.fillRect(px - b, py - a, b * 2, a * 2);
}

/** 回復アイテムを (x, y) に描く。variant 0: ホットミルク（湯気は phase で揺れる）/ 1: 三日月のひかり */
export function drawHealArt(ctx, x, y, variant, phase) {
  const t = phase;
  ctx.save();
  // 拾うものの台座（ミントの円盤：地面の小物や攻撃の光と見分ける）
  pickupBadge(ctx, x, y, 14);
  if (variant === 1) {
    // 三日月のひかり（欠けた部分は抜く：光の上でも欠けて見えるよう、別のキャンバスで抜いてから重ねる）
    const c = document.createElement('canvas');
    const k = Math.max(1, Math.abs(ctx.getTransform().a));
    c.width = c.height = Math.ceil(24 * k);
    const m = c.getContext('2d');
    m.scale(k, k); m.translate(12, 12);
    m.fillStyle = '#fff3c8';
    m.beginPath(); m.arc(0, 0, 8.5, 0, TAU); m.fill();
    m.globalCompositeOperation = 'destination-out';
    m.beginPath(); m.arc(4.5, -2.5, 7.5, 0, TAU); m.fill();
    ctx.drawImage(c, x - 12, y - 12, 24, 24);
  } else {
    // ホットミルク（マグカップ）
    ctx.fillStyle = '#fbf7ff';
    ctx.strokeStyle = '#cbb8f0'; ctx.lineWidth = 1.5;
    roundRect(ctx, x - 7, y - 6, 13, 13, 3); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 7, y + 0.5, 3.5, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.fillStyle = '#f5b5c8';
    ctx.beginPath(); ctx.arc(x - 0.5, y + 1.5, 2.2, 0, TAU); ctx.fill();
    // 湯気
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.3;
    for (let i = 0; i < 2; i++) {
      const ox = x - 3 + i * 5;
      ctx.beginPath();
      ctx.moveTo(ox, y - 8);
      ctx.quadraticCurveTo(ox + Math.sin(t + i) * 3, y - 12, ox, y - 16);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function hexA(hex, a) {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  const n = parseInt(f, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function starPath(ctx, x, y, R, r, points, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 ? r : R;
    const a = rot + (i * Math.PI) / points;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    else ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
}

let lastSound = -1;

export class Pickup {
  constructor(x, y, value = 1, kind = 'xp') {
    this.x = x; this.y = y;
    this.value = value;
    this.kind = kind;
    this.dead = false;
    const a = Math.random() * TAU, sp = 40 + Math.random() * 90;
    this.vx = Math.cos(a) * sp; this.vy = Math.sin(a) * sp; // ぽろっとこぼれる
    this.phase = Math.random() * TAU;
    this.age = 0;
    this.attracted = false;
    this.speed = 0;
    this.refreshSize();
  }

  refreshSize() {
    if (this.kind === 'heal') { this.r = 11; return; }
    this.tier = tierOf(this.value);
    this.r = TIERS[this.tier].size;
  }

  update(wdt, game) {
    const p = game.player;
    // 実時間を復元（静止中でも吸い寄せだけはゆっくり動く＝体感重視）
    const ts = game.timeScale ?? 1;
    const rdt = ts > 0.0001 ? wdt / ts : 0;
    const dt = wdt + rdt * 0.35;
    this.age += dt;
    this.phase += rdt * 3;

    // こぼれた初速の減衰
    const damp = Math.exp(-5 * dt);
    this.vx *= damp; this.vy *= damp;
    this.x += this.vx * dt; this.y += this.vy * dt;

    const magnet = p.stats?.magnet ?? 90;
    const dx = p.x - this.x, dy = p.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    if (!this.attracted && d < magnet && this.age > 0.15) this.attracted = true;
    if (this.attracted) {
      this.speed = Math.min(1400, this.speed + 1600 * dt + 60 * dt);
      const sp = Math.max(this.speed, 160);
      const mv = Math.min(d, sp * dt);
      this.x += (dx / d) * mv; this.y += (dy / d) * mv;
    }
    if (this.kind === 'heal' && this.age > 45) this.dead = true; // 放置された回復はやがて消える
  }

  // 描画は src/render（焼き込んだきらめき／回復のスプライト。上下の揺れ = sin(phase)×2、tier・variant・phase で姿を選ぶ）

  collect(game) {
    if (this.dead) return;
    this.dead = true;
    const fx = game.fx;
    const now = game.realTime ?? 0;
    if (now - lastSound > 0.035) { game.audio?.play?.('pickup'); lastSound = now; }
    if (this.kind === 'heal') {
      const p = game.player;
      if (p.heal) p.heal(this.value); else p.light = Math.min(p.maxLight ?? 100, (p.light ?? 0) + this.value);
      fx?.burst?.(this.x, this.y, PICKUP_COLORS.light, 14, 140, 0.6);
      fx?.floatText?.(this.x, this.y - 14, `+${Math.round(this.value)}`, '#9fffd8', 14);
    } else {
      game.addXp(this.value);
      fx?.burst?.(this.x, this.y, TIERS[this.tier].glow, this.tier >= 2 ? 7 : 3, 90, 0.3);
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function addXpPickup(game, x, y, value) {
  const list = game.pickups;
  // 多すぎるときは近くの星に統合する
  if (list.length >= MAX_PICKUPS * 0.85) {
    let best = null, bd = 90 * 90;
    for (const k of list) {
      if (k.dead || k.kind !== 'xp') continue;
      const d = (k.x - x) ** 2 + (k.y - y) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    if (best) { best.value += value; best.refreshSize(); return; }
  }
  const pk = new Pickup(x, y, value, 'xp');
  if (list.length >= MAX_PICKUPS) {
    // 最も遠い星を新しい星に吸収（価値は失わない）
    const p = game.player;
    let far = -1, fd = -1;
    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      if (k.dead || k.kind !== 'xp') continue;
      const d = (k.x - p.x) ** 2 + (k.y - p.y) ** 2;
      if (d > fd) { fd = d; far = i; }
    }
    if (far >= 0) { pk.value += list[far].value; list[far].dead = true; list[far].value = 0; pk.refreshSize(); }
  }
  list.push(pk);
}

// 後半は悪夢の数が爆発的に増えるので、1 体あたりの星のかけらの価値を時間とともに下げる。
// （レベルの目安: 1 分 ≈ Lv8、2 分 ≈ Lv14〜17、3 分 ≈ Lv19〜25、5 分 ≈ Lv32〜37。tests/balance.mjs で調整）
export function xpScaleAt(t) { return 1 / (1 + t / XP_DECAY); }
const XP_DECAY = 60;

export function dropFromEnemy(enemy, game) {
  const base = Math.max(1, enemy.xpValue ?? 1);
  const v = enemy.isBoss ? base : base * xpScaleAt(game.time || 0);
  if (enemy.isBoss) {
    // ボス：星のかけらの大盤振る舞い
    const n = 30;
    for (let i = 0; i < n; i++) addXpPickup(game, enemy.x + (Math.random() - 0.5) * 80, enemy.y + (Math.random() - 0.5) * 80, Math.max(1, Math.round(v / n)));
    for (let i = 0; i < 3; i++) game.pickups.push(makeHeal(enemy.x + (Math.random() - 0.5) * 60, enemy.y + (Math.random() - 0.5) * 60, 30));
    return;
  }
  addXpPickup(game, enemy.x, enemy.y, v);
  // まれに回復（星明かりが少ないほど少し出やすい）
  const p = game.player;
  const ratio = (p.light ?? 100) / (p.maxLight ?? 100);
  const chance = 0.015 + (ratio < 0.35 ? 0.03 : 0) + (base >= 5 ? 0.02 : 0);
  if (Math.random() < chance) game.pickups.push(makeHeal(enemy.x, enemy.y, 18));
}

function makeHeal(x, y, value) {
  const h = new Pickup(x, y, value, 'heal');
  h.variant = Math.random() < 0.5 ? 0 : 1; // 0: ホットミルク / 1: 三日月のひかり
  return h;
}
