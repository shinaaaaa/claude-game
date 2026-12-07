// 戦闘エージェント: ネムの「ぎゅっと突進」、星のかけら弾、悪夢の涙弾、連鎖効果。
import { TAU, clamp, rand, dist2 } from './util.js';
import { LANCE_BASE, LANCE_STEP, CHARGE_BASE, CHARGE_STEP } from './upgrades.js';

const MIN_DASH = 90;          // 最低突進距離
const MAX_BULLETS = 450;      // 星のかけら弾の上限
const MAX_EXPLODE_PER_FRAME = 10;
const MAX_BOLT_PER_FRAME = 6;
const MAX_QUEUE = 600;
// 突進のヒットストップ（実時間）。最初の一撃はしっかり、以降は少しずつ、合計は上限まで
const HITSTOP_FIRST = 0.035, HITSTOP_FIRST_KILL = 0.05, HITSTOP_EXTRA = 0.012, HITSTOP_BUDGET = 0.1;

// ---- 小物 ------------------------------------------------------------------
const _sfxLast = new Map();
/** 同じ効果音の連打を間引く（実時間 gap 秒） */
export function sfx(game, name, gap = 0.045) {
  const t = game.realTime || 0;
  const last = _sfxLast.get(name);
  if (last !== undefined && t >= last && t - last < gap) return;
  _sfxLast.set(name, t);
  game.audio?.play?.(name);
}

function W(p) {
  return p.w || (p.w = { queue: [], bolts: [], trails: [], rings: [], orbitAngle: 0, orbitHit: new WeakMap(), trailHit: new WeakMap() });
}

/** コンボによるダメージ倍率。stats.comboDamage = 10 コンボごとの加算率（100 コンボで頭打ち） */
export const COMBO_DAMAGE_CAP = 100;
export function comboMul(game) {
  const s = game.player.stats;
  return 1 + (s.comboDamage || 0) * Math.min(game.combo?.count || 0, COMBO_DAMAGE_CAP) / 10;
}
export function rollDamage(base, game, forceCrit = false) {
  const s = game.player.stats;
  const crit = forceCrit || Math.random() < (s.critChance || 0);
  return { dmg: base * comboMul(game) * (crit ? (s.critMult || 2) : 1), crit };
}

function nearestEnemy(game, x, y, maxD, exclude) {
  let best = null, bd = maxD * maxD;
  for (const e of game.enemies) {
    if (e.dead || (exclude && exclude.has(e))) continue;
    const d = dist2(x, y, e.x, e.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** 点(ex,ey)から線分への最近点 */
function closestOnSeg(ax, ay, bx, by, ex, ey) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((ex - ax) * dx + (ey - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { x: ax + dx * t, y: ay + dy * t };
}

// ---- 星のかけら弾 -----------------------------------------------------------
export class Bullet {
  constructor(x, y, vx, vy, damage, o = {}) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.r = o.r ?? 6;
    this.damage = damage;
    this.pierce = o.pierce ?? 0;
    this.dead = false;
    this.crit = !!o.crit;
    this.hitSet = new Set();
    this.homing = o.homing ?? 0;     // 旋回速度 rad/s
    this.source = o.source || 'shard';
    this.life = o.life ?? 1.6;       // 世界時間
    this.age = 0;
    this.speed = Math.hypot(vx, vy);
    this.target = o.target || null; this.retarget = o.target ? 1e9 : 0;   // o.target：狙いを固定（星の槍）
    this.spin = Math.random() * TAU;
  }
  update(wdt, game) {
    if (wdt <= 0) return;
    this.age += wdt;
    this.life -= wdt;
    if (this.life <= 0) { this.dead = true; return; }
    if (this.homing > 0) {
      this.retarget -= wdt;
      if (this.retarget <= 0 || !this.target || this.target.dead || this.hitSet.has(this.target)) {
        this.retarget = 0.15;
        this.target = nearestEnemy(game, this.x, this.y, 380, this.hitSet);
      }
      const t = this.target;
      if (t && !t.dead) {
        const want = Math.atan2(t.y - this.y, t.x - this.x);
        const cur = Math.atan2(this.vy, this.vx);
        let d = want - cur;
        d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
        const mt = this.homing * wdt;
        const na = cur + clamp(d, -mt, mt);
        this.vx = Math.cos(na) * this.speed; this.vy = Math.sin(na) * this.speed;
      }
    }
    this.x += this.vx * wdt; this.y += this.vy * wdt;
    // ボスは大きいので game.js の空間ハッシュ範囲外になり得る → ここで判定
    const b = game.boss;
    if (b && !b.dead && !this.hitSet.has(b)) {
      const rr = b.r + this.r;
      if (dist2(this.x, this.y, b.x, b.y) < rr * rr) {
        this.hitSet.add(b);
        b.takeDamage(this.damage, game, { x: this.x, y: this.y, crit: this.crit, source: this.source });
        if (this.pierce > 0) this.pierce--; else this.dead = true;
      }
    }
  }
  // 描画は src/render/entities.js（ShardView）：尾の線＋回る 4 点の星
}

// ---- 悪夢の涙弾 --------------------------------------------------------------
export class EnemyBullet {
  constructor(x, y, vx, vy, damage = 8, o = {}) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.r = o.r ?? 7;
    this.damage = damage;
    this.dead = false;
    this.life = o.life ?? 7;
    this.big = !!o.big;
  }
  update(wdt) {
    if (wdt <= 0) return;
    this.x += this.vx * wdt; this.y += this.vy * wdt;
    this.life -= wdt;
    if (this.life <= 0) this.dead = true;
  }
  // 描画は暗闇の上の「危険の層」（enemies.js の paintBullet を焼き込んだスプライト、src/render/overlay.js）
}

// ---- 突進 -------------------------------------------------------------------
export function performDash(p, game, tx, ty) {
  if (p.dashing) { p.dashBuffer = { x: tx, y: ty }; return false; }
  if (p.dashCharges < 1) {
    p.dashFail = 0.45; // チャージ切れ：足元の星とHUDのまくらが赤く震える（実時間）
    sfx(game, 'noCharge', 0.2);
    game.fx.floatText?.(p.x, p.y - 34, 'すぅ…', '#cbb8f0', 12);
    return false;
  }
  p.dashCharges -= 1;
  const { nx, ny, len } = predictDash(p, game, tx, ty);
  p.dash = {
    sx: p.x, sy: p.y, ex: p.x + nx * len, ey: p.y + ny * len, nx, ny,
    t: 0, dur: clamp(0.08 + (len / 260) * 0.03, 0.08, 0.12), hit: new Set(), hits: 0,
    freeze: 0, stopBudget: HITSTOP_BUDGET,
    power: 1, powerCrit: false,
  };
  // ためぎゅっ：溜めた分だけこの突進が強くなる（溜めきると会心にもなる＝進化）
  const s = p.stats;
  if (s.charge > 0 && p.chargeLevel > 0.05) {
    const k = p.chargeLevel;
    p.dash.power = 1 + k * (CHARGE_BASE + CHARGE_STEP * s.charge);
    p.dash.powerCrit = k >= 1 && s.chargeCrit > 0;
    p.dash.charged = k >= 1;
    if (k >= 1) { game.fx.addLight?.(p.x, p.y, 140, 0.3, '#ffd9e6'); game.fx.burst?.(p.x, p.y, '#ffd9e6', 10, 260, 0.35); }
    p.chargeLevel = 0;
  }
  p.dashing = true;
  p.aimAngle = Math.atan2(ny, nx);
  if (Math.abs(nx) > 0.05) p.facing = nx > 0 ? 1 : -1;
  sfx(game, 'slash', 0.03);
  game.fx.slashTrail?.(p.x, p.y, p.dash.ex, p.dash.ey, p.stats.dashWidth, '#e9dcff');
  return true;
}

/** 突進の最大距離（強化込み） */
export function dashReach(p) { return Math.max(MIN_DASH, p.stats.dashRange); }

/**
 * (tx,ty) へ突進したときの着地点の予測（performDash と同じ計算）。
 * 戻り値: {nx, ny, d: 狙った距離, base: 斬り抜け前の距離, len: 実際の距離, ex, ey, range}
 */
export function predictDash(p, game, tx, ty) {
  let dx = tx - p.x, dy = ty - p.y;
  let d = Math.hypot(dx, dy);
  if (d < 1) { dx = p.facing || 1; dy = 0; d = 1; }
  const nx = dx / d, ny = dy / d;
  const range = dashReach(p);
  const base = clamp(d, MIN_DASH, range);
  const len = passThrough(p, game, nx, ny, base);
  return { nx, ny, d, base, len, ex: p.x + nx * len, ey: p.y + ny * len, range };
}

/** 斬り抜け：突進の終点が悪夢（特にボス）の体の中なら、向こう側まで突き抜ける */
function passThrough(p, game, nx, ny, len) {
  for (let iter = 0; iter < 3; iter++) {
    const ex = p.x + nx * len, ey = p.y + ny * len;
    let ext = 0;
    for (const e of game.enemies) {
      if (e.dead || (!e.isBoss && e.r < 18)) continue;
      const R = e.r + p.r + 4;
      if (dist2(ex, ey, e.x, e.y) >= R * R) continue;
      const along = (e.x - p.x) * nx + (e.y - p.y) * ny;
      const perp2 = Math.max(0, (e.x - p.x) ** 2 + (e.y - p.y) ** 2 - along * along);
      const exit = along + Math.sqrt(Math.max(0, R * R - perp2));
      const cap = e.isBoss ? e.r * 2.4 : 70;
      if (exit > len && exit - len <= cap) ext = Math.max(ext, exit - len);
    }
    if (ext <= 0) break;
    len += ext;
  }
  return len;
}

function dashHit(p, game, e, cx, cy, mul, light) {
  const s = p.stats, D = p.dash;
  const { dmg, crit } = rollDamage(s.dashDamage * mul * (D ? D.power : 1), game, !!D?.powerCrit);
  e.takeDamage(dmg, game, { x: cx, y: cy, vx: D ? D.nx : 0, vy: D ? D.ny : 0, crit, source: 'dash', knock: light ? 200 : 340 });
  game.fx.burst?.(e.x, e.y, Math.random() < 0.5 ? '#fbf7ff' : '#cbb8f0', light ? 4 : 7, 220, 0.4);
  sfx(game, 'hit', 0.035);
  if (!light) {
    // 枕で払う十字の小さな帯
    const px = D ? -D.ny : 0, py = D ? D.nx : 1, k = e.r * 1.5;
    game.fx.slashTrail?.(e.x - px * k, e.y - py * k, e.x + px * k, e.y + py * k, 6, '#fff6d8');
    // 手応え：当たった瞬間ネムごと世界が一瞬止まる（1 回の突進で合計 HITSTOP_BUDGET 秒まで）
    if (D) {
      const want = D.hits <= 1 ? (e.dead ? HITSTOP_FIRST_KILL : HITSTOP_FIRST) : HITSTOP_EXTRA;
      const f = Math.min(want, D.stopBudget);
      if (f > 0.004) { D.stopBudget -= f; D.freeze += f; game.hitStop(D.freeze); }
    } else game.hitStop(e.dead ? 0.04 : 0.02);
    if (s.shardsOnHit > 0) {
      const base = D ? Math.atan2(D.ny, D.nx) : Math.random() * TAU;
      spawnShards(game, e.x, e.y, s.shardsOnHit, base, 1.3);
    }
  }
}

function updateDash(dt, p, game) {
  const D = p.dash;
  const s = p.stats;
  if (D.freeze > 0) { D.freeze -= dt; p.vx = p.vy = 0; return; } // ヒットストップ中は突進も止まる
  const ox = p.x, oy = p.y;
  D.t = Math.min(D.dur, D.t + dt);
  const k = D.t / D.dur;
  const e = 1 - (1 - k) * (1 - k) * (1 - k);
  p.x = D.sx + (D.ex - D.sx) * e;
  p.y = D.sy + (D.ey - D.sy) * e;
  if (dt > 0) { p.vx = (p.x - ox) / dt; p.vy = (p.y - oy) / dt; }
  const half = s.dashWidth / 2;
  // 経路上の悪夢を払う（線分×円）
  const list = game.enemies;
  for (let i = 0; i < list.length; i++) {
    const en = list[i];
    if (en.dead || D.hit.has(en)) continue;
    const c = closestOnSeg(ox, oy, p.x, p.y, en.x, en.y);
    const rr = en.r + half;
    if (dist2(c.x, c.y, en.x, en.y) < rr * rr) {
      D.hit.add(en); D.hits++;
      dashHit(p, game, en, c.x, c.y, 1, false);
    }
  }
  // 涙弾も払い落とす
  for (const b of game.enemyBullets) {
    if (b.dead) continue;
    const c = closestOnSeg(ox, oy, p.x, p.y, b.x, b.y);
    const rr = b.r + half;
    if (dist2(c.x, c.y, b.x, b.y) < rr * rr) { b.dead = true; game.fx.burst?.(b.x, b.y, '#bfe3ff', 3, 120, 0.3); }
  }
  if (D.t >= D.dur) endDash(p, game);
}

function endDash(p, game) {
  const D = p.dash, s = p.stats, w = W(p);
  const landHits = landingShockwave(p, game, D);
  if (s.lance > 0) fireLances(p, game, D);
  if (D.hits + landHits > 0) game.fx.addLight?.(p.x, p.y, 120 + (D.hits + landHits) * 12, 0.3, '#e9dcff');
  if (D.hits >= 6) game.fx.shake?.(Math.min(14, 3 + D.hits * 0.5));
  if (s.afterimage > 0) {
    w.trails.push({ x1: D.sx, y1: D.sy, x2: D.ex, y2: D.ey, life: 0.9 + 0.5 * s.afterimage, max: 0.9 + 0.5 * s.afterimage, tick: 0 });
    if (w.trails.length > 24) w.trails.shift();
  }
  p.dashing = false;
  p.dash = null;
  p.dashGrace = 0.12;
  p.vx *= 0.15; p.vy *= 0.15;
  if (p.dashBuffer) { const b = p.dashBuffer; p.dashBuffer = null; performDash(p, game, b.x, b.y); }
}

/**
 * 着地効果（標準装備）：突進の終点で枕をぽふっと叩きつけ、まわりの悪夢を押し返す小さな衝撃波。
 * stats.landRadius（半径）/ landDamage（突進ダメージに対する倍率）/ landKnockback（押し返し、mass で割る）。
 * 押し返しは中心ほど強い。ボスは押せない（takeDamage が無視する）、大きな悪夢は mass で弱まる。
 * 押し返しの一部はその場でずらす（止まった世界でも「押した」と分かる）。残りは世界時間の速度として流れる。
 * 戻り値：当たった数
 */
const LAND_POP = 0.3;        // 押し返しのうち、その場で動かす割合
const LAND_DECAY = 9;        // enemies.js の押し返しの減衰（exp(-9t)）。移動量 ≒ 速度 / 9
function landingShockwave(p, game, D) {
  const s = p.stats;
  const R = Math.max(30, s.landRadius ?? 84, (s.dashWidth || 0) * 0.9);
  const mul = s.landDamage ?? 0.5;
  const knock = s.landKnockback ?? 420;
  const x = p.x, y = p.y;
  let hits = 0, kills = 0, streaks = 0;
  for (let i = 0; i < game.enemies.length; i++) {
    const en = game.enemies[i];
    if (en.dead) continue;
    const rr = en.r + R;
    const d2 = dist2(x, y, en.x, en.y);
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2);
    const near = 1 - Math.min(1, Math.max(0, d - en.r) / R);   // 1=中心 … 0=縁
    const kn = knock * (0.55 + 0.45 * near);
    // 押す向き：着地点から外へ。真上に重なっていたら突進の向きへ
    let ux = d > 0.5 ? (en.x - x) / d : (D ? D.nx : 1), uy = d > 0.5 ? (en.y - y) / d : (D ? D.ny : 0);
    hits++;
    if (mul > 0) {
      const { dmg, crit } = rollDamage(s.dashDamage * mul * (D ? D.power : 1), game);
      en.takeDamage(dmg, game, { x: en.x - ux, y: en.y - uy, crit, source: 'dash', knock: kn * (1 - LAND_POP) });
    } else if (!en.isBoss) {
      const k = kn * (1 - LAND_POP) / (en.mass || 1);
      en.kx = (en.kx || 0) + ux * k; en.ky = (en.ky || 0) + uy * k;
    }
    if (en.dead) { kills++; continue; }
    if (en.isBoss) {
      // ボスは動かない：当たった所に小さな火花だけ
      game.fx.burst?.(en.x - ux * en.r, en.y - uy * en.r, '#fff6d8', 4, 140, 0.3);
      continue;
    }
    const pop = kn * LAND_POP / (en.mass || 1) / LAND_DECAY;
    en.x += ux * pop; en.y += uy * pop;
    // 押された向きの短い筋（数を絞る）
    if (streaks < 6 && pop > 3) {
      streaks++;
      const L = Math.min(34, 10 + pop * 1.6);
      game.fx.slashTrail?.(en.x - ux * (en.r + L), en.y - uy * (en.r + L), en.x - ux * en.r * 0.6, en.y - uy * en.r * 0.6, 5, '#e9dcff');
    }
  }
  // 着地点の涙弾もはじき飛ばす
  for (const b of game.enemyBullets) {
    if (b.dead) continue;
    const rr = R * 0.8 + b.r;
    if (dist2(x, y, b.x, b.y) < rr * rr) { b.dead = true; game.fx.burst?.(b.x, b.y, '#bfe3ff', 3, 120, 0.3); }
  }
  // 見た目：速い芯の輪＋ひとまわり大きく柔らかい輪、足元のふわっ
  const w = W(p);
  w.rings.push({ x, y, r: R, life: 0.22, max: 0.22, color: '251,247,255' });
  w.rings.push({ x, y, r: R * 1.35, life: 0.42, max: 0.42, color: '203,184,240' });
  game.fx.burst?.(x, y, '#fbf7ff', 8 + Math.min(8, hits), 150 + R * 1.2, 0.45);
  if (hits > 0) {
    game.fx.burst?.(x, y, '#fff6d8', 6, R * 3, 0.35);
    sfx(game, 'hit', 0.035);
    game.fx.shake?.(Math.min(7, 2 + hits * 0.6));
    // 手応え：着地の一撃にも小さなヒットストップ（突進の残り予算から）
    const f = Math.min(kills > 0 ? 0.045 : 0.03, D ? D.stopBudget : 0.03);
    if (f > 0.004) { if (D) D.stopBudget -= f; game.hitStop(f); }
  }
  return hits;
}

/**
 * つらぬく一撃：突進の終わりに、近くでいちばん大きな悪夢（強敵・ボス優先、残り HP の多い順）へ
 * 狙いを固定した星の槍を飛ばす。単体向けの大きな一撃（強敵・ボスが硬すぎないように）。
 */
const LANCE_RANGE = 520;
function fireLances(p, game, D) {
  const s = p.stats;
  const n = Math.max(1, Math.round(s.lanceCount || 1));
  const cand = [];
  for (const e of game.enemies) {
    if (e.dead) continue;
    const d2 = dist2(p.x, p.y, e.x, e.y);
    const R = LANCE_RANGE + e.r;
    if (d2 > R * R) continue;
    cand.push({ e, score: (e.isBoss || e.elite ? 1e7 : 0) + e.hp });
  }
  if (!cand.length) return;
  cand.sort((a, b) => b.score - a.score);
  for (let i = 0; i < n; i++) {
    const tgt = cand[Math.min(i, cand.length - 1)].e;
    const a = Math.atan2(tgt.y - p.y, tgt.x - p.x) + (i - (n - 1) / 2) * 0.5;
    const sp = 820;
    const { dmg, crit } = rollDamage(s.dashDamage * (LANCE_BASE + LANCE_STEP * s.lance) * (D ? D.power : 1), game);
    game.bullets.push(new Bullet(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp, dmg,
      { r: 11, pierce: 0, homing: 14, crit, source: 'lance', life: 0.9, target: tgt }));
  }
  sfx(game, 'shard', 0.05);
}

// ---- 連鎖 -------------------------------------------------------------------
export function spawnShards(game, x, y, n, baseAngle, spread) {
  const p = game.player, s = p.stats;
  n = Math.min(Math.floor(n), MAX_BULLETS - game.bullets.length);
  if (n <= 0) return;
  for (let i = 0; i < n; i++) {
    const a = spread >= TAU - 0.01
      ? baseAngle + (i / n) * TAU
      : baseAngle + (n === 1 ? rand(-0.15, 0.15) : -spread / 2 + spread * (i / (n - 1)));
    const sp = rand(420, 500);
    const { dmg, crit } = rollDamage(s.shardDamage, game);
    game.bullets.push(new Bullet(x, y, Math.cos(a) * sp, Math.sin(a) * sp, dmg,
      { pierce: s.shardPierce, homing: s.shardHoming, crit, source: 'shard' }));
  }
  sfx(game, 'shard', 0.07);
}

function doExplosion(game, j) {
  const p = game.player, w = W(p);
  w.rings.push({ x: j.x, y: j.y, r: j.radius, life: 0.4, max: 0.4, color: '255,233,168' });
  game.fx.burst?.(j.x, j.y, '#fff6d8', 10, j.radius * 3, 0.45);
  game.fx.addLight?.(j.x, j.y, j.radius * 2.2, 0.35, '#fff6d8');
  game.fx.shake?.(2);
  sfx(game, 'explode', 0.06);
  if (p.stats.healOnExplode > 0) p.heal(p.stats.healOnExplode);
  for (let i = 0; i < game.enemies.length; i++) {
    const e = game.enemies[i];
    if (e.dead) continue;
    const rr = j.radius + e.r;
    if (dist2(j.x, j.y, e.x, e.y) < rr * rr) e.takeDamage(j.damage, game, { x: j.x, y: j.y, source: 'explosion', knock: 260 });
  }
}

function doBolt(game, j) {
  const w = W(game.player);
  const seen = new Set();
  if (j.from) seen.add(j.from);
  let x = j.x, y = j.y;
  for (let k = 0; k < j.jumps; k++) {
    const e = nearestEnemy(game, x, y, 240, seen);
    if (!e) break;
    seen.add(e);
    w.bolts.push({ x1: x, y1: y, x2: e.x, y2: e.y, life: 0.28, max: 0.28, seed: Math.random() * 100 });
    game.fx.burst?.(e.x, e.y, '#bfe3ff', 4, 140, 0.3);
    game.fx.addLight?.(e.x, e.y, 70, 0.25, '#bfe3ff');
    x = e.x; y = e.y;
    e.takeDamage(j.damage, game, { x, y, source: 'lightning', knock: 120 });
  }
  sfx(game, 'shard', 0.06);
}

function processQueue(dt, game) {
  const w = W(game.player);
  const q = w.queue;
  if (!q.length) return;
  let ex = 0, bo = 0, j = 0;
  const ready = [];
  for (let i = 0; i < q.length; i++) {
    const job = q[i];
    job.delay -= dt;
    const can = job.kind === 'explode' ? ex < MAX_EXPLODE_PER_FRAME : bo < MAX_BOLT_PER_FRAME;
    if (job.delay <= 0 && can) {
      if (job.kind === 'explode') ex++; else bo++;
      ready.push(job);
    } else q[j++] = job;
  }
  q.length = j;
  // 実行中に新しいジョブが q に積まれる（次フレーム以降に処理）
  for (const job of ready) {
    if (game.state !== 'playing') break;
    if (job.kind === 'explode') doExplosion(game, job); else doBolt(game, job);
  }
}

/** 撃破時の連鎖（game.onEnemyKilled から呼ばれる） */
export function onKill(enemy, game, source) {
  const p = game.player;
  if (!p) return;
  const s = p.stats, w = W(p);
  if (s.healOnKill > 0) p.heal(s.healOnKill);
  if (s.shardsOnKill > 0) spawnShards(game, enemy.x, enemy.y, s.shardsOnKill, Math.random() * TAU, TAU);
  if (w.queue.length >= MAX_QUEUE) return;
  if (s.explodeOnKill > 0 && !enemy.isBoss) {
    const lv = s.explodeOnKill;
    w.queue.push({ kind: 'explode', x: enemy.x, y: enemy.y, radius: 50 + 18 * lv,
      damage: s.dashDamage * (0.45 + 0.2 * lv) * comboMul(game), delay: source === 'explosion' ? 0.07 : 0.03 });
  }
  if (s.chainLightning > 0 && source !== 'lightning') {
    w.queue.push({ kind: 'bolt', x: enemy.x, y: enemy.y, from: enemy, jumps: 1 + Math.round(s.chainLightning * 1.5),
      damage: s.dashDamage * 0.6 * comboMul(game), delay: 0.04 });
  }
}

/** 被弾時：ぎゅっと身を縮めて周りを押し返す */
export function onPlayerHurt(game) {
  const p = game.player;
  for (const e of game.enemies) {
    if (e.dead || e.isBoss) continue;
    const d2 = dist2(p.x, p.y, e.x, e.y);
    if (d2 < 120 * 120) {
      const d = Math.sqrt(d2) || 1;
      const k = 260 / (e.mass || 1);
      e.kx = (e.kx || 0) + (e.x - p.x) / d * k;
      e.ky = (e.ky || 0) + (e.y - p.y) / d * k;
    }
  }
  for (const b of game.enemyBullets) if (!b.dead && dist2(p.x, p.y, b.x, b.y) < 110 * 110) b.dead = true;
  game.fx.burst?.(p.x, p.y, '#f5b5c8', 10, 180, 0.5);
}

// ---- 毎フレーム --------------------------------------------------------------
export function updatePlayerWeapons(dt, p, game) {
  const w = W(p), s = p.stats;
  const wdt = dt * (game.timeScale ?? 1);
  if (p.dash) updateDash(dt, p, game);
  processQueue(dt, game);

  // 周回するモフ
  if (s.orbitals > 0) {
    const n = Math.floor(s.orbitals);
    w.orbitAngle += wdt * 3.2;
    const R = 62 + n * 5;
    const hitR = 16;
    for (let i = 0; i < n; i++) {
      const a = w.orbitAngle + (i / n) * TAU;
      const ox = p.x + Math.cos(a) * R, oy = p.y + Math.sin(a) * R;
      for (const e of game.enemies) {
        if (e.dead) continue;
        const rr = e.r + hitR;
        if (dist2(ox, oy, e.x, e.y) > rr * rr) continue;
        const next = w.orbitHit.get(e);
        if (next !== undefined && game.time < next) continue;
        w.orbitHit.set(e, game.time + 0.45);
        const { dmg, crit } = rollDamage(s.dashDamage * 0.45, game);
        e.takeDamage(dmg, game, { x: ox, y: oy, crit, source: 'orbit', knock: 180 });
        game.fx.burst?.(e.x, e.y, '#fbf7ff', 4, 120, 0.3);
        sfx(game, 'hit', 0.06);
      }
    }
  }

  // 突進の残像（星の帯）
  for (const t of w.trails) {
    t.life -= wdt;
    t.tick -= wdt;
    if (t.tick <= 0 && t.life > 0) {
      t.tick = 0.25;
      const half = s.dashWidth * 0.5;
      const dmg = s.dashDamage * 0.2 * s.afterimage * comboMul(game);
      for (const e of game.enemies) {
        if (e.dead) continue;
        // 帯が何本重なっても、同じ悪夢には 0.25 秒に 1 回だけ（大きなボスが溶けすぎないように）
        const next = w.trailHit.get(e);
        if (next !== undefined && game.time < next) continue;
        const c = closestOnSeg(t.x1, t.y1, t.x2, t.y2, e.x, e.y);
        const rr = e.r + half;
        if (dist2(c.x, c.y, e.x, e.y) < rr * rr) {
          w.trailHit.set(e, game.time + 0.24);
          e.takeDamage(dmg, game, { x: c.x, y: c.y, source: 'trail', knock: 60 });
        }
      }
    }
  }
  if (w.trails.length && w.trails[0].life <= 0) w.trails = w.trails.filter((t) => t.life > 0);

  for (const b of w.bolts) b.life -= dt;
  for (const r of w.rings) r.life -= dt;
  if (w.bolts.length && w.bolts.some((b) => b.life <= 0)) w.bolts = w.bolts.filter((b) => b.life > 0);
  if (w.rings.length && w.rings.some((r) => r.life <= 0)) w.rings = w.rings.filter((r) => r.life > 0);
}

// 突進の残像・爆発の輪・流れ星（w.trails / w.rings / w.bolts）とモフ（w.orbitAngle）の描画は src/render/entities.js
