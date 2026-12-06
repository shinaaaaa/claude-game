// 戦闘エージェント: ネムの「ぎゅっと突進」、星のかけら弾、悪夢の涙弾、連鎖効果。
import { TAU, clamp, rand, dist2 } from './util.js';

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
export function rollDamage(base, game) {
  const s = game.player.stats;
  const crit = Math.random() < (s.critChance || 0);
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
    this.target = null; this.retarget = 0;
    this.spin = Math.random() * TAU;
  }
  update(wdt, game) {
    if (wdt <= 0) return;
    this.age += wdt;
    this.life -= wdt;
    if (this.life <= 0) { this.dead = true; return; }
    if (this.homing > 0) {
      this.retarget -= wdt;
      if (this.retarget <= 0 || !this.target || this.target.dead) {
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
  draw(ctx) {
    const a = this.spin + this.age * 9;
    const s = this.r * (this.crit ? 1.5 : 1.15);
    // 尾
    ctx.strokeStyle = this.crit ? 'rgba(255,233,168,0.5)' : 'rgba(191,227,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y);
    ctx.lineTo(this.x - this.vx * 0.035, this.y - this.vy * 0.035);
    ctx.stroke();
    // 4 点の星
    ctx.fillStyle = this.crit ? '#ffe9a8' : '#fff6d8';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = a + i * Math.PI / 4;
      const rad = i % 2 ? s * 0.38 : s * 1.35;
      const px = this.x + Math.cos(ang) * rad, py = this.y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }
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
  draw(ctx) {
    const a = Math.atan2(this.vy, this.vx);
    const r = this.r, c = Math.cos(a), s = Math.sin(a);
    // 涙のしずく：丸い頭が進行方向、尖った尾が後ろ
    ctx.fillStyle = '#ff6b8a';
    ctx.beginPath();
    ctx.arc(this.x, this.y, r + 2, a - Math.PI / 2, a + Math.PI / 2);
    ctx.lineTo(this.x - c * (r * 2.8 + 2), this.y - s * (r * 2.8 + 2));
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#bfe3ff';
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, a - Math.PI / 2, a + Math.PI / 2);
    ctx.lineTo(this.x - c * r * 2.6, this.y - s * r * 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fbf7ff';
    ctx.beginPath();
    ctx.arc(this.x + c * r * 0.3 - s * r * 0.3, this.y + s * r * 0.3 + c * r * 0.3, r * 0.3, 0, TAU);
    ctx.fill();
  }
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
  };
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
  const { dmg, crit } = rollDamage(s.dashDamage * mul, game);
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
  // 終点の「ふわっ」：枕のひと押し（多段ヒット）
  const pr = s.dashWidth * 0.9;
  for (const en of game.enemies) {
    if (en.dead) continue;
    const rr = en.r + pr;
    if (dist2(p.x, p.y, en.x, en.y) < rr * rr) dashHit(p, game, en, p.x, p.y, 0.5, true);
  }
  game.fx.burst?.(p.x, p.y, '#fbf7ff', 8, 160, 0.5);
  w.rings.push({ x: p.x, y: p.y, r: pr, life: 0.25, max: 0.25, color: '251,247,255' });
  if (D.hits > 0) game.fx.addLight?.(p.x, p.y, 120 + D.hits * 12, 0.3, '#e9dcff');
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

export function drawPlayerWeapons(ctx, p, game) {
  const w = W(p), s = p.stats;
  const t = game.realTime || 0;
  ctx.lineCap = 'round';
  // 残像の帯
  for (const tr of w.trails) {
    const a = clamp(tr.life / tr.max, 0, 1);
    ctx.strokeStyle = `rgba(203,184,240,${0.28 * a})`;
    ctx.lineWidth = s.dashWidth * 0.7;
    ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
    ctx.strokeStyle = `rgba(255,246,216,${0.45 * a})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(tr.x1, tr.y1); ctx.lineTo(tr.x2, tr.y2); ctx.stroke();
    ctx.fillStyle = `rgba(255,246,216,${0.8 * a})`;
    for (let i = 0; i < 7; i++) {
      const k = (i + 0.5) / 7;
      const tw = 1.2 + Math.sin(t * 8 + i * 2.3) * 0.9;
      const off = Math.sin(i * 12.9898) * s.dashWidth * 0.25;
      const dx = tr.x2 - tr.x1, dy = tr.y2 - tr.y1, l = Math.hypot(dx, dy) || 1;
      const x = tr.x1 + dx * k - (dy / l) * off, y = tr.y1 + dy * k + (dx / l) * off;
      ctx.fillRect(x - tw, y - tw, tw * 2, tw * 2);
    }
  }
  // 爆発の輪
  for (const r of w.rings) {
    const k = 1 - r.life / r.max;
    ctx.strokeStyle = `rgba(${r.color},${0.7 * (1 - k)})`;
    ctx.lineWidth = 3 + 6 * (1 - k);
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (0.4 + 0.6 * k), 0, TAU); ctx.stroke();
  }
  // 流れ星（チェイン）
  for (const b of w.bolts) {
    const a = clamp(b.life / b.max, 0, 1);
    const dx = b.x2 - b.x1, dy = b.y2 - b.y1, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    ctx.strokeStyle = `rgba(191,227,255,${0.9 * a})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1);
    for (let i = 1; i < 5; i++) {
      const k = i / 5, o = Math.sin(b.seed + i * 7.1) * 10;
      ctx.lineTo(b.x1 + dx * k + nx * o, b.y1 + dy * k + ny * o);
    }
    ctx.lineTo(b.x2, b.y2); ctx.stroke();
    ctx.fillStyle = `rgba(255,246,216,${a})`;
    ctx.beginPath(); ctx.arc(b.x2, b.y2, 5 * a + 2, 0, TAU); ctx.fill();
  }
  ctx.lineCap = 'butt';
}

/** 周回するモフ（プレイヤー本体の手前に描く） */
export function drawOrbitals(ctx, p, game, drawMofu) {
  const s = p.stats, w = W(p);
  const n = Math.floor(s.orbitals || 0);
  if (n <= 0) return;
  const R = 62 + n * 5;
  for (let i = 0; i < n; i++) {
    const a = w.orbitAngle + (i / n) * TAU;
    drawMofu(ctx, p.x + Math.cos(a) * R, p.y + Math.sin(a) * R, 22, game.realTime + i, { angle: a });
  }
}
