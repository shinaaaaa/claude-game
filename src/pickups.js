// 星のかけら（XP）と、まれに落ちるホットミルク/三日月のひかり（回復）
const MAX_PICKUPS = 400;
const TAU = Math.PI * 2;

// xpValue に応じた見た目（小→大）
const TIERS = [
  { max: 2, size: 5, core: '#ffffff', glow: '#bfe3ff' },
  { max: 6, size: 7, core: '#fffbea', glow: '#fff1b8' },
  { max: 20, size: 9, core: '#fff4fa', glow: '#f5b5c8' },
  { max: Infinity, size: 12, core: '#fffdf2', glow: '#ffd98a' },
];
const tierOf = (v) => TIERS.findIndex((t) => v <= t.max);

// 毎フレーム shadowBlur を使うと重いので、きらめきスプライトを事前に描いておく
const sprites = new Map();
function sparkleSprite(tier) {
  if (sprites.has(tier)) return sprites.get(tier);
  if (typeof document === 'undefined') return null;
  const t = TIERS[tier];
  const S = Math.ceil(t.size * 6);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2;
  const grad = g.createRadialGradient(cx, cx, 0, cx, cx, S / 2);
  grad.addColorStop(0, hexA(t.glow, 0.75));
  grad.addColorStop(0.35, hexA(t.glow, 0.25));
  grad.addColorStop(1, hexA(t.glow, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // 4 方向のきらめき
  g.fillStyle = t.core;
  starPath(g, cx, cx, t.size * 1.35, t.size * 0.32, 4);
  g.fill();
  g.fillStyle = hexA(t.glow, 0.9);
  starPath(g, cx, cx, t.size * 0.75, t.size * 0.2, 4, Math.PI / 4);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(cx, cx, t.size * 0.28, 0, TAU); g.fill();
  sprites.set(tier, c);
  return c;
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

  draw(ctx, game) {
    const bob = Math.sin(this.phase) * 2;
    if (this.kind === 'heal') return this.drawHeal(ctx, bob);
    const spr = sparkleSprite(this.tier);
    const tw = 0.85 + Math.sin(this.phase * 1.7) * 0.15;
    if (spr) {
      const s = spr.width * tw;
      ctx.drawImage(spr, this.x - s / 2, this.y - s / 2 + bob, s, s);
    } else {
      ctx.fillStyle = TIERS[this.tier].core;
      ctx.beginPath(); ctx.arc(this.x, this.y + bob, this.r * 0.6, 0, TAU); ctx.fill();
    }
  }

  drawHeal(ctx, bob) {
    const x = this.x, y = this.y + bob;
    const t = this.phase;
    ctx.save();
    // ほのかな光
    const g = ctx.createRadialGradient(x, y, 0, x, y, 30);
    g.addColorStop(0, 'rgba(255,236,200,0.55)');
    g.addColorStop(1, 'rgba(255,236,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, 30, 0, TAU); ctx.fill();
    if (this.variant === 1) {
      // 三日月のひかり
      ctx.fillStyle = '#fff3c8';
      ctx.beginPath(); ctx.arc(x, y, 10, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(x + 5, y - 3, 9, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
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

  collect(game) {
    if (this.dead) return;
    this.dead = true;
    const fx = game.fx;
    const now = game.realTime ?? 0;
    if (now - lastSound > 0.035) { game.audio?.play?.('pickup'); lastSound = now; }
    if (this.kind === 'heal') {
      const p = game.player;
      if (p.heal) p.heal(this.value); else p.light = Math.min(p.maxLight ?? 100, (p.light ?? 0) + this.value);
      fx?.burst?.(this.x, this.y, '#ffecc8', 14, 140, 0.6);
      fx?.floatText?.(this.x, this.y - 14, `+${Math.round(this.value)}`, '#ffecc8', 14);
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
