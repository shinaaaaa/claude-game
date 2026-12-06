// 戦闘エージェント: 悪夢たち、ウェーブ、ボス「夜喰い月」
import { TAU, clamp, rand, randInt, dist2 } from './util.js';
import { EnemyBullet, sfx } from './weapons.js';
import { sayLine } from './characters.js';

const BOSS_TIME = 300;
const MAX_ENEMIES = 300;

const INK = '#2a1f3d';     // 墨紫
const INK_L = '#3d2f58';   // もこもこのハイライト
const INK_D = '#1a1229';
const EYE = '#ff6b8a';
const WHITE = '#ffffff';
// 「危険」の色：ネムの淡いラベンダー／桃色／星の白とは被らない、彩度の高い紅。
// 敵の縁取り・敵弾・テレグラフはすべてこの色＋暗い縁で統一（暗闇とネムの演出の上に描く）。
const DANGER = '#ff3355';
const DANGER_HOT = '#ffd9e0';   // 敵弾の芯のハイライト
const DANGER_INK = '#14040e';   // 危険色の下に敷く暗い縁
const TELE = '255,51,85';       // テレグラフ色 (rgb) = DANGER

const DEFS = {
  sheep:    { r: 15, hp: 26, speed: 68, xp: 1, dmg: 8, mass: 1 },
  lamb:     { r: 11, hp: 10, speed: 84, xp: 1, dmg: 6, mass: 0.8 },
  eyecloud: { r: 9, hp: 12, speed: 108, xp: 1, dmg: 6, mass: 0.6 },
  crescent: { r: 16, hp: 42, speed: 62, xp: 2, dmg: 12, mass: 1.3 },
  weepstar: { r: 14, hp: 32, speed: 82, xp: 2, dmg: 8, mass: 1 },
  clock:    { r: 27, hp: 180, speed: 34, xp: 6, dmg: 16, mass: 4 },
  furball:  { r: 20, hp: 50, speed: 58, xp: 2, dmg: 10, mass: 1.5 },
  boss:     { r: 74, hp: 36000, speed: 55, xp: 40, dmg: 18, mass: 1e9 },
};
const FUR_TIERS = [{ r: 8, hp: 8, speed: 96 }, { r: 13, hp: 22, speed: 74 }, { r: 20, hp: 50, speed: 58 }];

// ---- 難易度カーブ（世界時間 t 秒）----------------------------------------------
// 1 分目: 少数でも足が速めの群れに囲まれて緊張 / 2〜4 分: 数が一気に増えて「無双」の的に /
// 5 分: ボス。数値は tests/balance.mjs の自動プレイで調整。
export function spawnRate(t) { return 1.0 + t / 22 + (t / 90) ** 2; }   // 体/秒（目玉雲は 3〜6 体の群れ）
export function hpMulAt(t) { return 1 + t / 150 + (t / 200) ** 2; }       // 300 秒で約 5.3 倍
export function dmgMulAt(t) { return Math.min(1, 0.65 + t / 90); }       // 最初の 30 秒は接触ダメージ控えめ（慣れる時間）
export function spdMulAt(t) { return 1 + Math.min(0.4, t / 600); }      // 300 秒で 1.4 倍まで
const SWARM_SPEED = 1.25;                                                  // 群れのひつじは少し急ぎ足
const BOSS_ADD_RATE = 5;                                                   // ボス戦中のおとも（連鎖の燃料）体/秒

const CRESCENT_ROLL_SPEED = 480, CRESCENT_ROLL_TIME = 0.65;
const CLOCK_RING = 120;

// ---------------------------------------------------------------------------
export class Enemy {
  constructor(type, x, y, game, o = {}) {
    const d = DEFS[type] || DEFS.sheep;
    this.type = type;
    this.x = x; this.y = y;
    this.r = d.r;
    this.maxHp = this.hp = Math.round(d.hp * (o.hpMul ?? 1));
    this.spdMul = o.spdMul ?? 1;
    this.speed = d.speed * rand(0.9, 1.1) * this.spdMul;
    this.xpValue = d.xp;
    this.contactDamage = Math.round(d.dmg * (o.dmgMul ?? 1));
    this.mass = d.mass;
    this.isBoss = false;
    this.dead = false;
    this.kx = 0; this.ky = 0;
    this.flashUntil = 0;
    this.t = rand(0, 10);
    this.seed = Math.random();
    this.face = 1;
    this.state = 'move';
    this.st = rand(0.5, 2);   // 状態タイマー / クールダウン
    this.dirX = 1; this.dirY = 0;
    this.rot = 0;
    this.shock = 0;
    if (type === 'furball') {
      this.tier = o.tier ?? 2;
      const f = FUR_TIERS[this.tier];
      this.r = f.r; this.maxHp = this.hp = Math.round(f.hp * (o.hpMul ?? 1)); this.speed = f.speed * rand(0.9, 1.1) * this.spdMul;
      this.mass = 0.7 + this.tier * 0.4;
      this.hpMul = o.hpMul ?? 1;
    }
  }

  update(wdt, game) {
    if (wdt <= 0) return;
    this.t += wdt;
    if (this.kx || this.ky) {
      this.x += this.kx * wdt; this.y += this.ky * wdt;
      const f = Math.exp(-9 * wdt);
      this.kx *= f; this.ky *= f;
      if (Math.abs(this.kx) + Math.abs(this.ky) < 2) { this.kx = 0; this.ky = 0; }
    }
    const p = game.player;
    const dx = p.x - this.x, dy = p.y - this.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d, ny = dy / d;
    if (this.shock > 0) this.shock -= wdt;

    switch (this.type) {
      case 'sheep': case 'lamb': {
        const w = Math.sin(this.t * 2 + this.seed * 9) * 0.45;
        const c = Math.cos(w), s = Math.sin(w);
        this.move(nx * c - ny * s, nx * s + ny * c, this.speed, wdt);
        break;
      }
      case 'eyecloud': {
        const w = Math.sin(this.t * 3.5 + this.seed * 20) * 0.6;
        this.move(nx - ny * w, ny + nx * w, this.speed, wdt);
        break;
      }
      case 'furball': {
        const hop = 0.35 + Math.abs(Math.sin(this.t * 5 + this.seed * 7)) * 1.1;
        this.move(nx, ny, this.speed * hop, wdt);
        break;
      }
      case 'crescent': this.updateCrescent(wdt, game, d, nx, ny); break;
      case 'weepstar': this.updateWeepstar(wdt, game, d, nx, ny); break;
      case 'clock': this.updateClock(wdt, game, d, nx, ny); break;
    }
  }

  move(dx, dy, speed, wdt) {
    const l = Math.hypot(dx, dy) || 1;
    this.x += dx / l * speed * wdt; this.y += dy / l * speed * wdt;
    if (Math.abs(dx) > 0.1) this.face = dx > 0 ? 1 : -1;
  }

  // 三日月：溜め（突進線を表示）→ 一直線に転がる → 休む
  updateCrescent(wdt, game, d, nx, ny) {
    this.st -= wdt;
    if (this.state === 'move') {
      this.move(nx, ny, this.speed, wdt);
      this.rot = Math.atan2(ny, nx) + Math.PI;
      if (d < 250 && this.st <= 0) { this.state = 'aim'; this.st = 0.9; this.dirX = nx; this.dirY = ny; }
    } else if (this.state === 'aim') {
      this.rot = Math.atan2(this.dirY, this.dirX) + Math.PI + Math.sin(this.t * 40) * 0.08;
      if (this.st <= 0) { this.state = 'roll'; this.st = CRESCENT_ROLL_TIME; }
    } else if (this.state === 'roll') {
      this.x += this.dirX * CRESCENT_ROLL_SPEED * wdt; this.y += this.dirY * CRESCENT_ROLL_SPEED * wdt;
      this.rot += wdt * 16 * (this.dirX >= 0 ? 1 : -1);
      if (this.st <= 0) { this.state = 'rest'; this.st = 0.8; }
    } else if (this.state === 'rest') {
      if (this.st <= 0) { this.state = 'move'; this.st = rand(1.2, 2.2); }
    }
  }

  // 泣き顔の星：距離を取り、照準線を出してから涙を撃つ
  updateWeepstar(wdt, game, d, nx, ny) {
    this.st -= wdt;
    if (this.state === 'move') {
      let mx = 0, my = 0;
      if (d > 330) { mx = nx; my = ny; } else if (d < 230) { mx = -nx; my = -ny; }
      const side = this.seed < 0.5 ? 1 : -1;
      mx += -ny * 0.5 * side; my += nx * 0.5 * side;
      this.move(mx, my, this.speed, wdt);
      this.face = nx >= 0 ? 1 : -1;
      if (this.st <= 0 && d < 480) { this.state = 'aim'; this.st = 0.85; this.dirX = nx; this.dirY = ny; }
    } else if (this.state === 'aim') {
      if (this.st > 0.35) { this.dirX = nx; this.dirY = ny; } // 前半は追尾、後半は固定
      if (this.st <= 0) {
        const n = game.time > 150 ? 3 : 1;
        const base = Math.atan2(this.dirY, this.dirX);
        for (let i = 0; i < n; i++) {
          const a = base + (i - (n - 1) / 2) * 0.22;
          game.enemyBullets.push(new EnemyBullet(this.x, this.y, Math.cos(a) * 200, Math.sin(a) * 200, 8));
        }
        this.state = 'move'; this.st = rand(2.2, 3.2);
      }
    }
  }

  // 夜更かしの時計：ゆっくり近づき、ベルを鳴らして衝撃波
  updateClock(wdt, game, d, nx, ny) {
    this.st -= wdt;
    if (this.state === 'move') {
      this.move(nx, ny, this.speed, wdt);
      if (this.st <= 0 && d < CLOCK_RING + 40) { this.state = 'ring'; this.st = 1.1; }
    } else if (this.state === 'ring') {
      if (this.st <= 0) {
        const p = game.player;
        const rr = CLOCK_RING + p.r;
        if (dist2(this.x, this.y, p.x, p.y) < rr * rr) p.hurt(14, game, this);
        this.shock = 0.35;
        game.fx.burst?.(this.x, this.y, '#ff6b8a', 10, 260, 0.4);
        game.fx.shake?.(3);
        this.state = 'move'; this.st = rand(4, 6);
      }
    }
  }

  takeDamage(amount, game, o = {}) {
    if (this.dead) return 0;
    this.hp -= amount;
    this.flashUntil = (game.realTime || 0) + 0.09;
    if (!this.isBoss) {
      let dx = this.x - (o.x ?? this.x), dy = this.y - (o.y ?? this.y);
      let l = Math.hypot(dx, dy);
      if (l < 0.01) { dx = o.vx || 0; dy = o.vy || 0; l = Math.hypot(dx, dy) || 1; if (!dx && !dy) dx = 1; }
      const k = (o.knock ?? 160) / this.mass;
      this.kx += dx / l * k; this.ky += dy / l * k;
    }
    if (o.crit) game.fx.floatText?.(this.x, this.y - this.r - 6, String(Math.round(amount)), '#ffe9a8', 15);
    if (this.hp <= 0) this.die(game, o.source || 'dash');
    return amount;
  }

  die(game, source) {
    this.dead = true;
    game.fx.burst?.(this.x, this.y, '#ff6b8a', 5, 150, 0.4);
    game.fx.burst?.(this.x, this.y, '#5a4580', 7, 120, 0.6);
    sfx(game, 'enemyDie', 0.05);
    if (this.type === 'furball' && this.tier > 0) {
      for (let i = 0; i < 2; i++) {
        const a = rand(0, TAU);
        const c = new Enemy('furball', this.x + Math.cos(a) * 6, this.y + Math.sin(a) * 6, game, { tier: this.tier - 1, hpMul: this.hpMul, spdMul: this.spdMul });
        c.kx = Math.cos(a) * 220; c.ky = Math.sin(a) * 220;
        game.enemies.push(c);
      }
    }
    game.onEnemyKilled(this, source);
  }

  // ---- 描画 -----------------------------------------------------------------
  draw(ctx, game) {
    if (!game._teleOverlay) this.drawTele(ctx, game);
    // 画面外は描かない（テレグラフは画面内に伸びることがあるので上で描く）
    const c = game.camera, m = this.r + 40;
    if (Math.abs(this.x - c.x) > game.width / 2 + m || Math.abs(this.y - c.y) > game.height / 2 + m) return;
    // 完全な闇の中の墨色の体はほぼ見えないので描かない（縁取りと光る目は暗闇の上に描かれる）
    if (game.fx.isLit && !game.fx.isLit(this.x, this.y, this.r + 8)) return;
    const body = (game.realTime || 0) < this.flashUntil ? WHITE : INK;
    switch (this.type) {
      case 'sheep': case 'lamb': drawSheep(ctx, this, body); break;
      case 'eyecloud': drawEyeCloud(ctx, this, body, game); break;
      case 'crescent': drawCrescent(ctx, this, body); break;
      case 'weepstar': drawWeepstar(ctx, this, body); break;
      case 'clock': drawClock(ctx, this, body); break;
      case 'furball': drawFurball(ctx, this, body); break;
    }
    if (this.maxHp >= 100 && this.hp < this.maxHp) {
      const w = this.r * 1.6;
      ctx.fillStyle = 'rgba(26,18,41,0.8)';
      ctx.fillRect(this.x - w / 2, this.y - this.r - 10, w, 3);
      ctx.fillStyle = DANGER;
      ctx.fillRect(this.x - w / 2, this.y - this.r - 10, w * Math.max(0, this.hp / this.maxHp), 3);
    }
  }

  /** テレグラフ（予備動作）。止まった世界で読めるようにはっきり描く */
  drawTele(ctx, game) {
    if (this.type === 'crescent' && this.state === 'aim') {
      const k = 1 - this.st / 0.9;
      const len = CRESCENT_ROLL_SPEED * CRESCENT_ROLL_TIME;
      const ex = this.x + this.dirX * len, ey = this.y + this.dirY * len;
      ctx.lineCap = 'round';
      // 転がる帯。溜めが進むほど濃く
      ctx.strokeStyle = `rgba(${TELE},${0.14 + 0.2 * k})`;
      ctx.lineWidth = this.r * 2;
      ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(this.x, this.y); ctx.lineTo(this.x + (ex - this.x) * k, this.y + (ey - this.y) * k);
      teleStroke(ctx, 0.6 + 0.4 * k, 2.5);
      ctx.lineCap = 'butt';
    } else if (this.type === 'weepstar' && this.state === 'aim') {
      const k = 1 - this.st / 0.85;
      const n = game.time > 150 ? 3 : 1;
      const base = Math.atan2(this.dirY, this.dirX);
      ctx.setLineDash(this.st < 0.35 ? [] : [7, 6]);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * 0.22;
        ctx.moveTo(this.x, this.y); ctx.lineTo(this.x + Math.cos(a) * 340, this.y + Math.sin(a) * 340);
      }
      teleStroke(ctx, 0.35 + 0.6 * k, this.st < 0.35 ? 2.2 : 1.5);
      ctx.setLineDash([]);
    } else if (this.type === 'clock' && (this.state === 'ring' || this.shock > 0)) {
      if (this.state === 'ring') {
        const k = 1 - this.st / 1.1;
        ctx.fillStyle = `rgba(${TELE},${0.08 + 0.16 * k})`;
        ctx.beginPath(); ctx.arc(this.x, this.y, CLOCK_RING * k, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(this.x, this.y, CLOCK_RING, 0, TAU);
        teleStroke(ctx, 0.55 + 0.45 * k, 2.5);
      } else {
        const k = 1 - this.shock / 0.35;
        ctx.strokeStyle = `rgba(${TELE},${0.8 * (1 - k)})`;
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(this.x, this.y, CLOCK_RING * (0.6 + 0.4 * k), 0, TAU); ctx.stroke();
      }
    }
  }
}

// ---- 各悪夢の描画（軽量：shadowBlur 無し、グラデ無し） ---------------------------
function drawSheep(ctx, e, body) {
  const r = e.r, x = e.x, y = e.y + Math.sin(e.t * 5 + e.seed * 9) * 1.5;
  ctx.fillStyle = INK_D;
  const step = Math.sin(e.t * 10 + e.seed * 5) * 2;
  ctx.fillRect(x - r * 0.5, y + r * 0.45, 3, r * 0.45 + step);
  ctx.fillRect(x + r * 0.3, y + r * 0.45, 3, r * 0.45 - step);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.72, 0, TAU);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU + e.seed;
    const cx = x + Math.cos(a) * r * 0.55, cy = y + Math.sin(a) * r * 0.42;
    ctx.moveTo(cx + r * 0.42, cy);
    ctx.arc(cx, cy, r * 0.42, 0, TAU);
  }
  ctx.fill();
  if (body !== WHITE) {
    ctx.fillStyle = INK_L;
    ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.35, r * 0.3, 0, TAU); ctx.fill();
  }
  // 頭
  const hx = x + e.face * r * 0.62, hy = y + r * 0.08;
  ctx.fillStyle = body === WHITE ? WHITE : INK_D;
  ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.4, r * 0.34, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx - e.face * r * 0.3, hy - r * 0.25, r * 0.22, r * 0.1, -e.face * 0.5, 0, TAU); ctx.fill();
  ctx.fillStyle = EYE;
  ctx.beginPath();
  ctx.arc(hx + e.face * r * 0.14, hy - r * 0.04, r * 0.1, 0, TAU);
  ctx.arc(hx - e.face * r * 0.08, hy - r * 0.04, r * 0.09, 0, TAU);
  ctx.fill();
}

function drawEyeCloud(ctx, e, body, game) {
  const r = e.r, x = e.x, y = e.y + Math.sin(e.t * 6 + e.seed * 20) * 2;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.moveTo(x - r * 0.6 + r * 0.6, y + r * 0.3);
  ctx.arc(x - r * 0.95, y + r * 0.3, r * 0.6, 0, TAU);
  ctx.moveTo(x + r * 0.95 + r * 0.6, y + r * 0.3);
  ctx.arc(x + r * 0.95, y + r * 0.3, r * 0.6, 0, TAU);
  ctx.fill();
  const blink = ((e.t + e.seed * 5) % 3.2) < 0.12;
  if (blink) {
    ctx.strokeStyle = EYE; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x - r * 0.5, y); ctx.lineTo(x + r * 0.5, y); ctx.stroke();
    return;
  }
  const p = game.player;
  const a = Math.atan2(p.y - y, p.x - x);
  ctx.fillStyle = '#f4e8ff';
  ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, TAU); ctx.fill();
  ctx.fillStyle = EYE;
  ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.22, y + Math.sin(a) * r * 0.22, r * 0.34, 0, TAU); ctx.fill();
  ctx.fillStyle = INK_D;
  ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.28, y + Math.sin(a) * r * 0.28, r * 0.15, 0, TAU); ctx.fill();
}

// 三日月の形（凸側 = -x 方向）。単位円ベースで交点を事前計算
const CR = (() => {
  const R = 1, d = 0.45, r2 = 0.85;
  const x = (d * d + R * R - r2 * r2) / (2 * d), y = Math.sqrt(R * R - x * x);
  return { a1: Math.atan2(y, x), d, r2, b1: Math.atan2(-y, x - d), b2: Math.atan2(y, x - d) };
})();
function drawCrescent(ctx, e, body) {
  const R = e.r * 1.25;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.rot);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, R, CR.a1, -CR.a1 + TAU, false);
  ctx.arc(CR.d * R, 0, CR.r2 * R, CR.b1, CR.b2, true);
  ctx.closePath();
  ctx.fill();
  if (body !== WHITE) {
    ctx.strokeStyle = INK_L; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, R - 2, Math.PI * 0.7, Math.PI * 1.3); ctx.stroke();
  }
  // 眉をひそめた顔（凸側の太い部分）
  const angry = e.state === 'aim' || e.state === 'roll';
  ctx.fillStyle = EYE;
  ctx.beginPath(); ctx.arc(-R * 0.68, -R * 0.12, R * (angry ? 0.13 : 0.1), 0, TAU); ctx.fill();
  ctx.strokeStyle = EYE; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-R * 0.86, -R * 0.38); ctx.lineTo(-R * 0.5, angry ? -R * 0.22 : -R * 0.3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-R * 0.78, R * 0.25); ctx.quadraticCurveTo(-R * 0.68, R * 0.15, -R * 0.56, R * 0.25); ctx.stroke();
  ctx.restore();
}

function drawWeepstar(ctx, e, body) {
  const r = e.r, x = e.x, y = e.y + Math.sin(e.t * 3 + e.seed * 9) * 2;
  const rot = Math.sin(e.t * 1.5 + e.seed * 5) * 0.15;
  ctx.fillStyle = body;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + rot + i * Math.PI / 5;
    const rad = i % 2 ? r * 0.58 : r * 1.25;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  const aiming = e.state === 'aim';
  ctx.strokeStyle = EYE; ctx.fillStyle = EYE; ctx.lineWidth = 2;
  if (aiming) {
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.05, r * 0.16, 0, TAU); ctx.arc(x + r * 0.3, y - r * 0.05, r * 0.16, 0, TAU); ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.18, r * 0.16, 0.2, Math.PI - 0.2);
    ctx.moveTo(x + r * 0.44, y - r * 0.12);
    ctx.arc(x + r * 0.3, y - r * 0.18, r * 0.16, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }
  // 口（へにゃ）
  ctx.beginPath(); ctx.moveTo(x - r * 0.15, y + r * 0.3); ctx.quadraticCurveTo(x, y + r * 0.18, x + r * 0.15, y + r * 0.3); ctx.stroke();
  // 涙
  const tk = (e.t * 1.6 + e.seed) % 1;
  ctx.fillStyle = '#bfe3ff';
  ctx.beginPath();
  ctx.arc(x - r * 0.32, y + r * 0.05 + tk * r * 0.7, 2.2, 0, TAU);
  ctx.arc(x + r * 0.32, y + r * 0.05 + ((tk + 0.5) % 1) * r * 0.7, 2.2, 0, TAU);
  ctx.fill();
}

function drawClock(ctx, e, body) {
  const r = e.r, ringing = e.state === 'ring';
  const jx = ringing ? Math.sin(e.t * 70) * 1.5 : 0;
  const x = e.x + jx, y = e.y;
  // 脚
  ctx.fillStyle = INK_D;
  ctx.fillRect(x - r * 0.6, y + r * 0.75, 4, r * 0.35);
  ctx.fillRect(x + r * 0.6 - 4, y + r * 0.75, 4, r * 0.35);
  // ベル
  const bj = ringing ? Math.sin(e.t * 60) * 0.25 : 0;
  ctx.fillStyle = body === WHITE ? WHITE : INK_L;
  ctx.beginPath();
  ctx.arc(x + Math.cos(-2.3 + bj) * r * 0.95, y + Math.sin(-2.3 + bj) * r * 0.95, r * 0.34, 0, TAU);
  ctx.moveTo(x + Math.cos(-0.84 - bj) * r * 0.95 + r * 0.34, y + Math.sin(-0.84 - bj) * r * 0.95);
  ctx.arc(x + Math.cos(-0.84 - bj) * r * 0.95, y + Math.sin(-0.84 - bj) * r * 0.95, r * 0.34, 0, TAU);
  ctx.fill();
  // 本体
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = body === WHITE ? WHITE : '#3a2b55';
  ctx.beginPath(); ctx.arc(x, y, r * 0.78, 0, TAU); ctx.fill();
  // 目盛り
  ctx.fillStyle = '#6d5a91';
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    ctx.fillRect(x + Math.cos(a) * r * 0.65 - 1.5, y + Math.sin(a) * r * 0.65 - 1.5, 3, 3);
  }
  // 針
  const sp = ringing ? 12 : 1;
  ctx.strokeStyle = '#cbb8f0'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.1); ctx.lineTo(x + Math.cos(e.t * sp) * r * 0.55, y + r * 0.1 + Math.sin(e.t * sp) * r * 0.55);
  ctx.moveTo(x, y + r * 0.1); ctx.lineTo(x + Math.cos(e.t * sp / 12 + 1) * r * 0.35, y + r * 0.1 + Math.sin(e.t * sp / 12 + 1) * r * 0.35);
  ctx.stroke();
  // 不機嫌な目
  ctx.fillStyle = EYE;
  ctx.beginPath();
  ctx.arc(x - r * 0.3, y - r * 0.25, r * (ringing ? 0.13 : 0.1), 0, TAU);
  ctx.arc(x + r * 0.3, y - r * 0.25, r * (ringing ? 0.13 : 0.1), 0, TAU);
  ctx.fill();
  ctx.strokeStyle = EYE; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.48, y - r * 0.5); ctx.lineTo(x - r * 0.14, y - r * 0.38);
  ctx.moveTo(x + r * 0.48, y - r * 0.5); ctx.lineTo(x + r * 0.14, y - r * 0.38);
  ctx.stroke();
}

function drawFurball(ctx, e, body) {
  const r = e.r;
  const hop = Math.abs(Math.sin(e.t * 5 + e.seed * 7));
  const x = e.x, y = e.y - hop * r * 0.3;
  ctx.fillStyle = body;
  ctx.beginPath();
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    const j = i % 2 ? 0.78 : 1.12 + Math.sin(e.seed * 50 + i * 3.1 + e.t * 3) * 0.08;
    const px = x + Math.cos(a) * r * j, py = y + Math.sin(a) * r * j * (0.92 + hop * 0.08);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = EYE;
  ctx.beginPath();
  ctx.arc(x - r * 0.3 + e.face * r * 0.1, y - r * 0.1, r * 0.17, 0, TAU);
  ctx.arc(x + r * 0.3 + e.face * r * 0.1, y - r * 0.1, r * 0.17, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fbf2ff';
  ctx.beginPath();
  ctx.arc(x - r * 0.35 + e.face * r * 0.1, y - r * 0.16, r * 0.06, 0, TAU);
  ctx.arc(x + r * 0.25 + e.face * r * 0.1, y - r * 0.16, r * 0.06, 0, TAU);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// ボス「夜喰い月」
const BOSS_PATTERNS = {
  1: ['tears', 'frag', 'tears', 'aim'],
  2: ['tears', 'summon', 'frag', 'aim', 'tears', 'frag'],
  3: ['spiral', 'frag', 'summon', 'tears', 'aim', 'frag'],
};

// ボスが受けるダメージ倍率。連鎖の余波（爆発・かけら・流れ星・残光）は 0.6 倍、
// まくらで直接斬り抜ける突進は 1.5 倍。ボス戦は「突進で斬り抜ける」のが主役。
const BOSS_RESIST = { dash: 1.5, orbit: 0.8, shard: 0.6, explosion: 0.6, lightning: 0.6, trail: 0.6 };

export class Boss extends Enemy {
  constructor(x, y, game) {
    super('boss', x, y, game);
    this.isBoss = true;
    this.maxHp = this.hp = DEFS.boss.hp;
    this.name = '夜喰い月';
    this.phase = 1;
    this.mode = 'intro'; this.mt = 2.0;
    this.atk = 0;
    this.hazards = [];
    this.tele = null;   // 現在のテレグラフ
    this.alpha = 0;
    this.waves = 0; this.waveT = 0; this.spin = 0;
  }

  update(wdt, game) {
    if (wdt <= 0) return;
    this.t += wdt;
    const p = game.player;
    this.alpha = Math.min(1, this.alpha + wdt * 0.8);

    // フェーズ
    const f = this.hp / this.maxHp;
    const ph = f > 0.66 ? 1 : f > 0.33 ? 2 : 3;
    if (ph !== this.phase) {
      this.phase = ph;
      game.fx.flash?.('#ff6b8a', 0.25);
      game.fx.shake?.(12);
      game.fx.floatText?.(this.x, this.y - this.r - 30, ph === 2 ? 'うぅ…ゆるさない…' : 'よるを…かえして…！', '#ff9fb4', 18);
      for (const b of game.enemyBullets) b.dead = true;
      this.mode = 'idle'; this.mt = 1.2; this.tele = null; this.atk = 0;
    }

    // 移動：ネムから一定距離を保ってゆらゆら
    const dx = this.x - p.x, dy = this.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const want = 250;
    const orbit = 0.35 + this.phase * 0.1;
    const tx = p.x + (dx / d) * want + (-dy / d) * 60 * orbit, ty = p.y + (dy / d) * want + (dx / d) * 60 * orbit;
    const sp = (this.mode === 'intro' ? 20 : this.speed + this.phase * 12) * wdt;
    const mx = tx - this.x, my = ty - this.y, ml = Math.hypot(mx, my);
    if (ml > 1) { this.x += mx / ml * Math.min(ml, sp); this.y += my / ml * Math.min(ml, sp); }

    // 月の欠片
    for (const h of this.hazards) {
      h.t -= wdt;
      if (h.t <= 0 && !h.done) {
        h.done = true;
        const rr = h.r + p.r;
        if (dist2(h.x, h.y, p.x, p.y) < rr * rr) p.hurt(14, game, this);
        game.fx.burst?.(h.x, h.y, '#cbb8f0', 10, 220, 0.5);
        game.fx.shake?.(4);
        sfx(game, 'explode', 0.08);
      }
    }
    if (this.hazards.length && this.hazards.every((h) => h.done)) this.hazards.length = 0;

    this.mt -= wdt;
    switch (this.mode) {
      case 'intro': if (this.mt <= 0) { this.mode = 'idle'; this.mt = 0.6; } break;
      case 'idle':
        if (this.mt <= 0) this.startAttack(game);
        break;
      case 'tearsWind':
        if (this.mt <= 0) { this.mode = 'tears'; this.waveT = 0; }
        break;
      case 'tears':
        this.waveT -= wdt;
        if (this.waveT <= 0) {
          this.fireRing(game, this.tele.n, this.tele.base + (this.tele.k % 2) * (Math.PI / this.tele.n), this.tele.speed);
          this.tele.k++;
          this.waveT = 0.34;
          if (this.tele.k >= this.tele.waves) this.endAttack();
        }
        break;
      case 'aimWind':
        if (this.mt <= 0) {
          const T = this.tele;
          for (let i = 0; i < T.n; i++) {
            const a = T.base + (i - (T.n - 1) / 2) * T.gap;
            game.enemyBullets.push(new EnemyBullet(this.x, this.y, Math.cos(a) * 240, Math.sin(a) * 240, 10, { r: 8 }));
          }
          sfx(game, 'shard', 0.05);
          this.endAttack();
        }
        break;
      case 'spiralWind':
        if (this.mt <= 0) { this.mode = 'spiral'; this.mt = 2.6; this.waveT = 0; }
        break;
      case 'spiral':
        this.waveT -= wdt;
        while (this.waveT <= 0) {
          this.waveT += 0.09;
          this.spin += 0.23;
          for (let k = 0; k < 3; k++) {
            const a = this.tele.base + this.spin + k * TAU / 3;
            game.enemyBullets.push(new EnemyBullet(this.x, this.y, Math.cos(a) * 165, Math.sin(a) * 165, 9));
          }
        }
        if (this.mt <= 0) this.endAttack();
        break;
      case 'summonWind':
        if (this.mt <= 0) {
          const n = this.phase === 3 ? 9 : 6;
          if (game.enemies.length < 140) {
            for (let i = 0; i < n; i++) {
              const a = i / n * TAU + rand(-0.2, 0.2);
              const type = i % 3 === 0 ? 'eyecloud' : 'lamb';
              const e = createEnemy(type, this.x + Math.cos(a) * (this.r + 30), this.y + Math.sin(a) * (this.r + 30), game, { hpMul: 1.5 });
              e.kx = Math.cos(a) * 200; e.ky = Math.sin(a) * 200;
              game.enemies.push(e);
            }
          }
          game.fx.burst?.(this.x, this.y, '#5a4580', 16, 260, 0.6);
          this.endAttack();
        }
        break;
    }
  }

  /** 夜喰い月は連鎖の余波に強く、まくらの直撃に弱い */
  takeDamage(amount, game, o = {}) {
    return super.takeDamage(amount * (BOSS_RESIST[o.source] ?? 1), game, o);
  }

  startAttack(game) {
    const list = BOSS_PATTERNS[this.phase];
    const kind = list[this.atk % list.length];
    this.atk++;
    const p = game.player;
    const ph = this.phase;
    const toP = Math.atan2(p.y - this.y, p.x - this.x);
    switch (kind) {
      case 'tears': {
        const n = [0, 14, 18, 22][ph];
        this.tele = { kind, n, base: rand(0, TAU), speed: [0, 140, 160, 175][ph], waves: ph === 3 ? 4 : 3, k: 0 };
        this.mode = 'tearsWind'; this.mt = 1.0;
        break;
      }
      case 'aim': {
        const n = ph === 1 ? 5 : 7;
        this.tele = { kind, n, base: toP, gap: 0.16 };
        this.mode = 'aimWind'; this.mt = 0.75;
        break;
      }
      case 'spiral':
        this.tele = { kind, base: rand(0, TAU) };
        this.spin = 0;
        this.mode = 'spiralWind'; this.mt = 0.9;
        break;
      case 'frag': {
        const n = [0, 4, 6, 8][ph];
        const delay = [0, 1.5, 1.3, 1.15][ph];
        for (let i = 0; i < n; i++) {
          let hx = p.x, hy = p.y;
          if (i > 0) { const a = rand(0, TAU), rr = rand(60, 200); hx += Math.cos(a) * rr; hy += Math.sin(a) * rr; }
          this.hazards.push({ x: hx, y: hy, r: 46, t: delay + i * 0.12, max: delay + i * 0.12, done: false });
        }
        this.tele = null;
        this.mode = 'idle'; this.mt = delay + 0.4;
        break;
      }
      case 'summon':
        this.tele = { kind };
        this.mode = 'summonWind'; this.mt = 1.0;
        break;
    }
  }

  endAttack() {
    this.tele = null;
    this.mode = 'idle';
    this.mt = [0, 1.6, 1.3, 1.0][this.phase];
  }

  fireRing(game, n, base, speed) {
    for (let i = 0; i < n; i++) {
      const a = base + i / n * TAU;
      game.enemyBullets.push(new EnemyBullet(this.x + Math.cos(a) * this.r * 0.6, this.y + Math.sin(a) * this.r * 0.6,
        Math.cos(a) * speed, Math.sin(a) * speed, 9));
    }
    sfx(game, 'shard', 0.05);
  }

  die(game, source) {
    this.dead = true;
    game.fx.burst?.(this.x, this.y, '#fff6d8', 40, 420, 1.2);
    game.fx.burst?.(this.x, this.y, '#ff6b8a', 24, 300, 0.9);
    game.fx.shatter?.(this.x, this.y, 3);
    // 夜明け：悪夢がほどけて消える
    for (const e of game.enemies) {
      if (e === this || e.dead) continue;
      e.dead = true;
      game.fx.burst?.(e.x, e.y, '#cbb8f0', 3, 100, 0.5);
    }
    for (const b of game.enemyBullets) b.dead = true;
    this.hazards.length = 0;
    game.onEnemyKilled(this, source);
    game.onBossDefeated();
  }

  drawTele(ctx, game) {
    // 月の欠片の落下地点
    for (const h of this.hazards) {
      if (h.done) continue;
      const k = 1 - clamp(h.t / h.max, 0, 1);
      ctx.fillStyle = `rgba(${TELE},${0.1 + 0.2 * k})`;
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r * k, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, TAU);
      teleStroke(ctx, 0.55 + 0.45 * k, 2.5);
      // 落ちてくる欠片（敵弾と同じ紅＋暗い縁）
      const fy = h.y - (1 - k) * 260;
      ctx.globalAlpha = 0.4 + 0.6 * k;
      ctx.beginPath();
      ctx.moveTo(h.x, fy - 14); ctx.lineTo(h.x + 9, fy); ctx.lineTo(h.x + 2, fy + 12); ctx.lineTo(h.x - 8, fy + 3);
      ctx.closePath();
      ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = DANGER_INK; ctx.stroke();
      ctx.fillStyle = DANGER; ctx.fill();
      ctx.globalAlpha = 1;
    }
    const T = this.tele;
    if (!T) return;
    if (this.mode === 'tearsWind') {
      const k = 1 - this.mt / 1.0;
      ctx.beginPath();
      for (let i = 0; i < T.n; i++) {
        const a = T.base + i / T.n * TAU;
        ctx.moveTo(this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r);
        ctx.lineTo(this.x + Math.cos(a) * (this.r + 40 + 100 * k), this.y + Math.sin(a) * (this.r + 40 + 100 * k));
      }
      teleStroke(ctx, 0.3 + 0.6 * k, 2);
    } else if (this.mode === 'aimWind') {
      const k = 1 - this.mt / 0.75;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (let i = 0; i < T.n; i++) {
        const a = T.base + (i - (T.n - 1) / 2) * T.gap;
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x + Math.cos(a) * 420, this.y + Math.sin(a) * 420);
      }
      teleStroke(ctx, 0.35 + 0.6 * k, 2);
      ctx.setLineDash([]);
    } else if (this.mode === 'spiralWind') {
      const k = 1 - this.mt / 0.9;
      ctx.beginPath();
      for (let j = 0; j < 3; j++) {
        const a0 = T.base + j * TAU / 3;
        for (let s = 0; s <= 12; s++) {
          const rr = this.r + s * 14 * k, a = a0 + s * 0.23 * 0.9;
          const px = this.x + Math.cos(a) * rr, py = this.y + Math.sin(a) * rr;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
      }
      ctx.lineJoin = 'round';
      teleStroke(ctx, 0.3 + 0.6 * k, 3);
    } else if (this.mode === 'summonWind') {
      const k = 1 - this.mt / 1.0;
      ctx.beginPath(); ctx.arc(this.x, this.y, this.r + 30 + 20 * Math.sin(k * 12), 0, TAU);
      teleStroke(ctx, 0.4 + 0.5 * k, 3);
    }
  }

  draw(ctx, game) {
    if (!game._teleOverlay) this.drawTele(ctx, game);
    const r = this.r;
    const x = this.x, y = this.y + Math.sin(this.t * 1.2) * 6;
    const flash = (game.realTime || 0) < this.flashUntil;
    const winding = this.mode.endsWith('Wind');
    ctx.globalAlpha = this.alpha;
    // 本体：黒い月（縁に淡い三日月の光）
    ctx.fillStyle = '#5b4a85';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.fillStyle = INK_D;
    ctx.beginPath(); ctx.arc(x - r * 0.07, y - r * 0.05, r * 0.96, 0, TAU); ctx.fill();
    // クレーター
    ctx.fillStyle = '#251a38';
    ctx.beginPath();
    ctx.arc(x - r * 0.5, y - r * 0.5, r * 0.14, 0, TAU);
    ctx.moveTo(x + r * 0.62, y + r * 0.35); ctx.arc(x + r * 0.5, y + r * 0.35, r * 0.12, 0, TAU);
    ctx.moveTo(x + r * 0.4, y - r * 0.6); ctx.arc(x + r * 0.32, y - r * 0.6, r * 0.08, 0, TAU);
    ctx.fill();
    if (this.phase === 3) {
      // ひび
      ctx.strokeStyle = 'rgba(255,107,138,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.2, y - r * 0.95); ctx.lineTo(x - r * 0.05, y - r * 0.6); ctx.lineTo(x - r * 0.22, y - r * 0.4);
      ctx.moveTo(x + r * 0.9, y + r * 0.1); ctx.lineTo(x + r * 0.6, y + r * 0.05); ctx.lineTo(x + r * 0.55, y - r * 0.15);
      ctx.stroke();
    }
    // 顔
    const ph = this.phase;
    const eyeY = y - r * 0.12, ex = r * 0.33;
    const glow = winding ? 1.25 + Math.sin(this.t * 20) * 0.1 : 1;
    // 眉
    ctx.strokeStyle = EYE; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    if (ph === 1) { // 困り眉
      ctx.moveTo(x - ex - r * 0.18, eyeY - r * 0.2); ctx.lineTo(x - ex + r * 0.14, eyeY - r * 0.3);
      ctx.moveTo(x + ex + r * 0.18, eyeY - r * 0.2); ctx.lineTo(x + ex - r * 0.14, eyeY - r * 0.3);
    } else { // 怒り眉
      ctx.moveTo(x - ex - r * 0.18, eyeY - r * 0.34); ctx.lineTo(x - ex + r * 0.16, eyeY - r * 0.2);
      ctx.moveTo(x + ex + r * 0.18, eyeY - r * 0.34); ctx.lineTo(x + ex - r * 0.16, eyeY - r * 0.2);
    }
    ctx.stroke();
    // 目
    ctx.fillStyle = EYE;
    if (ph === 1) {
      ctx.beginPath();
      ctx.ellipse(x - ex, eyeY, r * 0.13 * glow, r * 0.07 * glow, 0, 0, TAU);
      ctx.ellipse(x + ex, eyeY, r * 0.13 * glow, r * 0.07 * glow, 0, 0, TAU);
      ctx.fill();
    } else {
      const s = ph === 3 ? 0.17 : 0.14;
      ctx.beginPath();
      ctx.arc(x - ex, eyeY, r * s * glow, 0, TAU);
      ctx.moveTo(x + ex + r * s * glow, eyeY);
      ctx.arc(x + ex, eyeY, r * s * glow, 0, TAU);
      ctx.fill();
      ctx.fillStyle = ph === 3 ? '#fbf2ff' : INK_D;
      ctx.beginPath();
      ctx.arc(x - ex, eyeY, r * 0.05, 0, TAU);
      ctx.moveTo(x + ex + r * 0.05, eyeY);
      ctx.arc(x + ex, eyeY, r * 0.05, 0, TAU);
      ctx.fill();
    }
    // 涙の筋
    ctx.strokeStyle = 'rgba(191,227,255,0.55)'; ctx.lineWidth = ph === 3 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(x - ex, eyeY + r * 0.1); ctx.quadraticCurveTo(x - ex - r * 0.05, y + r * 0.4, x - ex + r * 0.02, y + r * 0.85);
    ctx.moveTo(x + ex, eyeY + r * 0.1); ctx.quadraticCurveTo(x + ex + r * 0.05, y + r * 0.4, x + ex - r * 0.02, y + r * 0.85);
    ctx.stroke();
    ctx.fillStyle = '#bfe3ff';
    const tk = (this.t * 1.3) % 1;
    ctx.beginPath();
    ctx.arc(x - ex, eyeY + r * 0.15 + tk * r * 0.7, 3.5, 0, TAU);
    ctx.moveTo(x + ex + 3.5, eyeY + r * 0.15 + ((tk + 0.4) % 1) * r * 0.7);
    ctx.arc(x + ex, eyeY + r * 0.15 + ((tk + 0.4) % 1) * r * 0.7, 3.5, 0, TAU);
    ctx.fill();
    // 口
    const my = y + r * 0.38;
    if (ph === 1) {
      ctx.strokeStyle = EYE; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.2, my + r * 0.05);
      for (let i = 1; i <= 4; i++) ctx.lineTo(x - r * 0.2 + i * r * 0.1, my + (i % 2 ? -r * 0.03 : r * 0.05));
      ctx.stroke();
    } else if (ph === 2) {
      ctx.fillStyle = '#120b1e';
      ctx.beginPath(); ctx.ellipse(x, my, r * 0.17, r * 0.12 + Math.sin(this.t * 8) * r * 0.02, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = EYE;
      ctx.beginPath(); ctx.ellipse(x, my + r * 0.05, r * 0.09, r * 0.04, 0, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = '#120b1e';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.32, my - r * 0.05);
      ctx.quadraticCurveTo(x, my - r * 0.18, x + r * 0.32, my - r * 0.05);
      ctx.quadraticCurveTo(x, my + r * 0.32, x - r * 0.32, my - r * 0.05);
      ctx.fill();
      ctx.fillStyle = '#fbf2ff';
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const tx = x - r * 0.24 + i * r * 0.12;
        ctx.moveTo(tx - r * 0.04, my - r * 0.1); ctx.lineTo(tx + r * 0.04, my - r * 0.1); ctx.lineTo(tx, my - r * 0.01);
      }
      ctx.fill();
    }
    ctx.lineCap = 'butt';
    if (flash) {
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------
export function createEnemy(type, x, y, game, o = {}) {
  if (type === 'boss') return new Boss(x, y, game);
  return new Enemy(type, x, y, game, o);
}

/** game.js が fx.drawLighting の後にワールド座標変換で呼ぶ「危険の層」。
 *  暗闇とネムの演出（花びら・星屑）の上に、テレグラフ → 悪夢の縁取り（＋被弾の白い閃き）
 *  → 敵弾 の順に描く。呼ばれた後は Enemy.draw 側ではテレグラフを描かない。 */
export function drawTelegraphs(ctx, game) {
  game._teleOverlay = true;
  for (const e of game.enemies) if (!e.dead) e.drawTele(ctx, game);
  drawThreatRims(ctx, game);
  drawEnemyBullets(ctx, game);
}

/** 現在のパスを「暗い縁＋紅」で描く（テレグラフ共通） */
function teleStroke(ctx, alpha, w) {
  alpha = Math.min(1, alpha);
  ctx.globalAlpha = alpha * 0.6;
  ctx.strokeStyle = DANGER_INK;
  ctx.lineWidth = w + 3;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = DANGER;
  ctx.lineWidth = w;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

const isElite = (e) => e.type === 'clock' || (e.type === 'furball' && e.tier === 2);

/** もこもこの輪郭（重なった円の内側の線が出ないよう、外周だけを 1 本の閉じた線にする） */
function scallop(P, cx, cy, rx, ry, n, bump, phase) {
  const w = 1.25;
  for (let i = 0; i < n; i++) {
    const a = phase + i / n * TAU;
    const bx = cx + Math.cos(a) * rx, by = cy + Math.sin(a) * ry;
    if (i === 0) P.moveTo(bx + Math.cos(a - w) * bump, by + Math.sin(a - w) * bump);
    P.arc(bx, by, bump, a - w, a + w);
  }
  P.closePath();
}

/** 各悪夢のシルエットの外周を P（Path2D）に足す。位置・揺れは各 draw* と同じ式 */
function addContour(P, e) {
  const r = e.r;
  switch (e.type) {
    case 'sheep': case 'lamb': {
      const y = e.y + Math.sin(e.t * 5 + e.seed * 9) * 1.5;
      scallop(P, e.x + e.face * r * 0.1, y, r * 0.58, r * 0.44, 7, r * 0.44, e.seed);
      break;
    }
    case 'eyecloud': {
      const y = e.y + Math.sin(e.t * 6 + e.seed * 20) * 2;
      scallop(P, e.x, y + r * 0.12, r * 0.95, r * 0.42, 6, r * 0.62, 0.3);
      break;
    }
    case 'crescent': {
      const R = r * 1.25, c = Math.cos(e.rot), s = Math.sin(e.rot);
      P.moveTo(e.x + Math.cos(CR.a1 + e.rot) * R, e.y + Math.sin(CR.a1 + e.rot) * R);
      P.arc(e.x, e.y, R, CR.a1 + e.rot, -CR.a1 + TAU + e.rot, false);
      P.arc(e.x + c * CR.d * R, e.y + s * CR.d * R, CR.r2 * R, CR.b1 + e.rot, CR.b2 + e.rot, true);
      P.closePath();
      break;
    }
    case 'weepstar': {
      const y = e.y + Math.sin(e.t * 3 + e.seed * 9) * 2;
      const rot = Math.sin(e.t * 1.5 + e.seed * 5) * 0.15;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + rot + i * Math.PI / 5;
        const rad = i % 2 ? r * 0.58 : r * 1.25;
        if (i === 0) P.moveTo(e.x + Math.cos(a) * rad, y + Math.sin(a) * rad);
        else P.lineTo(e.x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      P.closePath();
      break;
    }
    case 'clock': {
      const x = e.x + (e.state === 'ring' ? Math.sin(e.t * 70) * 1.5 : 0);
      P.moveTo(x + r, e.y); P.arc(x, e.y, r, 0, TAU);
      break;
    }
    case 'furball': {
      const hop = Math.abs(Math.sin(e.t * 5 + e.seed * 7));
      const y = e.y - hop * r * 0.3;
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * TAU;
        const j = i % 2 ? 0.78 : 1.12 + Math.sin(e.seed * 50 + i * 3.1 + e.t * 3) * 0.08;
        const px = e.x + Math.cos(a) * r * j, py = y + Math.sin(a) * r * j * (0.92 + hop * 0.08);
        if (i === 0) P.moveTo(px, py); else P.lineTo(px, py);
      }
      P.closePath();
      break;
    }
    default:
      P.moveTo(e.x + r, e.y); P.arc(e.x, e.y, r, 0, TAU);
  }
}

// 縁取り・敵弾はキャッシュしたスプライトを drawImage で置くだけ（線のラスタ化は毎フレーム高い）。
const rimCache = new Map();
let rimScale = 0;
function spriteCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
// 回転はスプライトに焼き込む（回転付きの drawImage は等倍・軸平行の数倍重い）
const ROT_STEPS = 48;
const qRot = (a) => ((Math.round(a / TAU * ROT_STEPS) % ROT_STEPS) + ROT_STEPS) % ROT_STEPS;

/** kind: 'n' 普通の縁 / 'e' 大きい悪夢の太い縁 / 'f' 被弾の白い閃き。形は揺れ 0 の姿を qi 方向に回したもの。
 *  S = 描き込む先の画素倍率（等倍で置けるように同じ倍率で作る） */
function rimSprite(e, kind, S, qi) {
  const face = e.type === 'sheep' || e.type === 'lamb' ? e.face : 1;
  const key = e.type + '|' + e.r + '|' + face + '|' + kind + '|' + qi;
  let spr = rimCache.get(key);
  if (spr) return spr;
  // ぎりぎりの大きさ（透明な余白も 1 画素ずつ合成されるので、スマホの高 DPR では面積がそのまま重さ）
  const ext = e.r * (e.type === 'eyecloud' ? 1.65 : e.type === 'weepstar' || e.type === 'crescent' ? 1.3 : 1.25) + 4;
  const half = Math.ceil(ext * S);
  const c = spriteCanvas(half * 2, half * 2);
  const g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, half, half);
  if (qi) g.rotate(qi / ROT_STEPS * TAU);
  g.lineJoin = 'round';
  const P = new Path2D();
  addContour(P, { type: e.type, r: e.r, face, x: 0, y: 0, t: 0, seed: 0, rot: 0, state: 'move' });
  if (kind === 'f') {
    g.globalAlpha = 0.85; g.fillStyle = WHITE; g.fill(P);
    g.globalAlpha = 1; g.strokeStyle = WHITE; g.lineWidth = 2.2; g.stroke(P);
  } else {
    const big = kind === 'e';
    g.globalAlpha = big ? 0.65 : 0.55; g.strokeStyle = DANGER_INK; g.lineWidth = big ? 6.5 : 4; g.stroke(P);
    g.globalAlpha = big ? 1 : 0.95; g.strokeStyle = DANGER; g.lineWidth = big ? 3 : 1.7; g.stroke(P);
  }
  spr = { c, half };
  rimCache.set(key, spr);
  return spr;
}
/** 各 draw* と同じ揺れ（位置のずれと回転）。スプライトをここに置く */
function rimPose(e, out) {
  let dy = 0, rot = 0, dx = 0;
  switch (e.type) {
    case 'sheep': case 'lamb': dy = Math.sin(e.t * 5 + e.seed * 9) * 1.5; break;
    case 'eyecloud': dy = Math.sin(e.t * 6 + e.seed * 20) * 2; break;
    case 'crescent': rot = e.rot; break;
    case 'weepstar': dy = Math.sin(e.t * 3 + e.seed * 9) * 2; rot = Math.sin(e.t * 1.5 + e.seed * 5) * 0.15; break;
    case 'clock': if (e.state === 'ring') dx = Math.sin(e.t * 70) * 1.5; break;
    case 'furball': dy = -Math.abs(Math.sin(e.t * 5 + e.seed * 7)) * e.r * 0.3; break;
  }
  out.x = e.x + dx; out.y = e.y + dy; out.rot = rot;
  return out;
}
const _pose = { x: 0, y: 0, rot: 0 };

/** 単位行列の ctx に、ワールド座標 (x,y) を M で画素へ移して等倍・整数位置で置く（いちばん速い経路） */
function putSprite(ctx, M, spr, x, y) {
  ctx.drawImage(spr.c, Math.round(M.a * x + M.e) - spr.half, Math.round(M.d * y + M.f) - spr.half);
}

/** 悪夢の縁取り：暗闇の中でも、花びらの嵐の中でも輪郭が読める紅のリム。
 *  星明かりの近く（すぐ脅威になる）はくっきり、遠くの闇は控えめ（夜の奥行き）。
 *  大きい悪夢（時計・大毛玉）は太い縁＋外側の輪、ボスはさらに太く脈打つ。当たった瞬間は白く閃く。 */
/** 描き込む先の画素倍率（ワールド 1 単位 = M.a 画素）。変わったらスプライトを作り直す */
function spriteScale(M) {
  const S = M.a || 1;
  if (Math.abs(S - rimScale) > 1e-3) { rimCache.clear(); rimScale = S; }
  return rimScale;
}

function drawThreatRims(ctx, game) {
  const E = game.enemies;
  if (!E.length) return;
  const c = game.camera, hw = game.width / 2 + 60, hh = game.height / 2 + 60;
  const now = game.realTime || 0;
  const p = game.player;
  let near2 = 260 * 1.15;
  if (p) { const lr = p.lightRadius; if (typeof lr === 'number' && lr > 0) near2 = lr * 1.15; }
  near2 *= near2;
  // 最低画質では、遠くの闇の中の雑魚は縁を省く（目の光と少し明るい闇で読める）
  const farRims = !(game.fx && game.fx.qLevel === 0);
  const M = ctx.getTransform();
  const S = spriteScale(M);
  let boss = null, halo = null;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const e of E) {
    if (e.dead) continue;
    if (Math.abs(e.x - c.x) > hw + e.r || Math.abs(e.y - c.y) > hh + e.r) continue;
    if (e.isBoss) { boss = e; continue; }
    const elite = isElite(e);
    const near = elite || !p || dist2(e.x, e.y, p.x, p.y) < near2;
    const flashing = e.flashUntil > 0 && now < e.flashUntil + 0.05;
    if (!near && !farRims && !flashing) continue;
    const pose = rimPose(e, _pose);
    if (elite) (halo ||= []).push(e);
    const qi = pose.rot ? qRot(pose.rot) : 0;
    ctx.globalAlpha = near ? 1 : 0.6;
    putSprite(ctx, M, rimSprite(e, elite ? 'e' : 'n', S, qi), pose.x, pose.y);
    if (flashing) {
      ctx.globalAlpha = 1;
      putSprite(ctx, M, rimSprite(e, 'f', S, qi), pose.x, pose.y);
    }
  }
  ctx.setTransform(M);
  if (halo) {
    ctx.globalAlpha = 0.3 + 0.25 * (0.5 + 0.5 * Math.sin(now * 5));
    ctx.strokeStyle = DANGER; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const e of halo) { const hr = e.r * 1.45; ctx.moveTo(e.x + hr, e.y); ctx.arc(e.x, e.y, hr, 0, TAU); }
    ctx.stroke();
  }
  if (boss) {
    const x = boss.x, y = boss.y + Math.sin(boss.t * 1.2) * 6, r = boss.r;
    const pulse = 0.5 + 0.5 * Math.sin(now * 3);
    const a = boss.alpha ?? 1;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.globalAlpha = 0.7 * a; ctx.strokeStyle = DANGER_INK; ctx.lineWidth = 8; ctx.stroke();
    ctx.globalAlpha = a; ctx.strokeStyle = DANGER; ctx.lineWidth = 3.5; ctx.stroke();
    // 被弾：白い縁だけ（ボスは連続で斬られるので、体を塗ると顔と予備動作が隠れる）
    if (boss.flashUntil > 0 && now < boss.flashUntil + 0.05) {
      ctx.globalAlpha = a; ctx.strokeStyle = WHITE; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, r + 9 + pulse * 4, 0, TAU);
    ctx.globalAlpha = (0.25 + 0.3 * pulse) * a; ctx.strokeStyle = DANGER; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

/** 敵弾のスプライト（qi 方向）：紅の芯＋暗い縁の涙、丸い頭が進行方向・尖った尾が後ろ、頭に淡い芯 */
function bulletSprite(r, S, qi) {
  const key = 'b|' + r + '|' + qi;
  let spr = rimCache.get(key);
  if (spr) return spr;
  const R = r + 2, tail = r * 2.8 + 3;
  const half = Math.ceil((tail + 3) * S);
  const c = spriteCanvas(half * 2, half * 2);
  const g = c.getContext('2d');
  g.setTransform(S, 0, 0, S, half, half);
  g.rotate(qi / ROT_STEPS * TAU);
  g.lineJoin = 'round';
  g.beginPath();
  g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2);
  g.lineTo(-tail, 0);
  g.closePath();
  g.globalAlpha = 0.9; g.strokeStyle = DANGER_INK; g.lineWidth = 3.5; g.stroke();
  g.globalAlpha = 1; g.fillStyle = DANGER; g.fill();
  g.fillStyle = DANGER_HOT;
  g.beginPath(); g.arc(r * 0.2, 0, r * 0.42, 0, TAU); g.fill();
  spr = { c, half };
  rimCache.set(key, spr);
  return spr;
}

/** 敵弾：紅の芯＋暗い縁の涙。ネムの淡い光の粒とは形も色も違う「当たると痛いもの」の印。
 *  weapons.js の EnemyBullet.draw（暗闇の下）を上から覆う。 */
function drawEnemyBullets(ctx, game) {
  const B = game.enemyBullets;
  if (!B || !B.length) return;
  const c = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
  const M = ctx.getTransform();
  const S = spriteScale(M);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  for (const b of B) {
    if (b.dead) continue;
    if (Math.abs(b.x - c.x) > hw || Math.abs(b.y - c.y) > hh) continue;
    putSprite(ctx, M, bulletSprite(b.r || 7, S, qRot(Math.atan2(b.vy, b.vx))), b.x, b.y);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
export class WaveDirector {
  constructor() {
    this.spawnAcc = 0;
    this.swarmT = 40;
    this.relocT = 0;
    this.boss = null;
    this.grid = new Map();
  }

  spawnRadius(game) { return Math.hypot(game.width || 1280, game.height || 720) / 2 + 60; }

  spawnPoint(game, R) {
    const p = game.player;
    let a = rand(0, TAU);
    // 進行方向に少し寄せる
    if ((p.vx || p.vy) && Math.random() < 0.4) a = Math.atan2(p.vy, p.vx) + rand(-0.9, 0.9);
    return { x: p.x + Math.cos(a) * R, y: p.y + Math.sin(a) * R };
  }

  update(wdt, game) {
    game.boss = this.boss && !this.boss.dead ? this.boss : null;
    if (wdt <= 0) return;
    const t = game.time;
    if (!game.stats.bossSpawned && t >= BOSS_TIME) this.spawnBoss(game);
    const bossFight = !!game.boss;
    const over = game.stats.bossDefeated;
    const cap = bossFight ? 70 : MAX_ENEMIES;
    let rate = bossFight ? BOSS_ADD_RATE : spawnRate(t);
    if (over) rate = 0;
    this.spawnAcc += rate * wdt;
    const R = this.spawnRadius(game);
    const hpMul = hpMulAt(t), spdMul = spdMulAt(t), dmgMul = dmgMulAt(t);
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (game.enemies.length >= cap) continue;
      this.spawnOne(game, t, R, hpMul, cap, spdMul, dmgMul);
    }
    if (!bossFight && !over) {
      this.swarmT -= wdt;
      if (this.swarmT <= 0) { this.swarm(game, t, R); this.swarmT = rand(26, 34); }
    }
    this.separate(game);
    this.relocT -= wdt;
    if (this.relocT <= 0) { this.relocT = 0.5; this.relocate(game, R); }
  }

  spawnOne(game, t, R, hpMul, cap, spdMul = 1, dmgMul = 1) {
    const W = [
      ['sheep', 5],
      ['eyecloud', t > 25 ? 2.5 : 0.8],
      ['crescent', t > 35 ? 1.2 + t / 120 : 0],
      ['weepstar', t > 60 ? 1 + t / 150 : 0],
      ['furball', t > 90 ? 1.2 : 0],
      ['clock', t > 140 ? 0.4 + t / 300 : 0],
    ];
    let sum = 0;
    for (const w of W) sum += w[1];
    let r = Math.random() * sum, type = 'sheep';
    for (const w of W) { r -= w[1]; if (r <= 0) { type = w[0]; break; } }
    const pt = this.spawnPoint(game, R);
    if (type === 'eyecloud') {
      const n = randInt(3, 6);
      for (let i = 0; i < n && game.enemies.length < cap; i++) {
        game.enemies.push(createEnemy('eyecloud', pt.x + rand(-40, 40), pt.y + rand(-40, 40), game, { hpMul, spdMul, dmgMul }));
      }
    } else {
      game.enemies.push(createEnemy(type, pt.x, pt.y, game, { hpMul, spdMul, dmgMul }));
    }
  }

  /** ひつじの群れ：画面外から輪になって押し寄せる（囲まれる緊張感） */
  swarm(game, t, R) {
    const p = game.player;
    let n = Math.floor(Math.min(110, 28 + t / 3.5));
    n = Math.min(n, MAX_ENEMIES - game.enemies.length);
    if (n <= 0) return;
    const hpMul = 1 + t / 240;
    const spdMul = SWARM_SPEED * spdMulAt(t);
    const full = Math.random() < 0.6;
    const base = rand(0, TAU);
    for (let i = 0; i < n; i++) {
      const a = full ? base + i / n * TAU : base + rand(-0.9, 0.9);
      const rr = R * (full ? 0.92 : 1) + rand(0, full ? 30 : 160);
      game.enemies.push(createEnemy('lamb', p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr, game, { hpMul, spdMul }));
    }
    game.fx.floatText?.(p.x, p.y - 64, full ? 'ひつじにかこまれた…！' : 'ひつじの群れ…！', '#f5b5c8', 18);
  }

  spawnBoss(game) {
    const p = game.player;
    const boss = new Boss(p.x, p.y - 330, game);
    this.boss = boss;
    game.boss = boss;
    game.enemies.push(boss);
    game.stats.bossSpawned = true;
    game.audio.play?.('bossSpawn');
    game.fx.flash?.('#1a1229', 0.5);
    game.fx.shake?.(16);
    sayLine(game, 'bossSpawn');
  }

  /** 軽い押し合い（空間ハッシュ） */
  separate(game) {
    const E = game.enemies;
    const CELL = 40;
    const g = this.grid;
    if (g.size > 4000) g.clear();
    for (const list of g.values()) list.length = 0;
    for (const e of E) {
      if (e.dead || e.isBoss) continue;
      const key = (Math.floor(e.x / CELL) + 32768) * 65536 + (Math.floor(e.y / CELL) + 32768);
      let list = g.get(key);
      if (!list) g.set(key, (list = []));
      list.push(e);
    }
    for (const e of E) {
      if (e.dead || e.isBoss) continue;
      const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
      for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) {
        const list = g.get((cx + ix + 32768) * 65536 + (cy + iy + 32768));
        if (!list) continue;
        for (const o of list) {
          if (o === e) continue;
          const dx = e.x - o.x, dy = e.y - o.y;
          const rr = (e.r + o.r) * 0.85;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          if (d2 < 0.0001) { e.x += rand(-0.5, 0.5); continue; }
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.25 * (o.mass / (e.mass + o.mass)) * 2;
          e.x += dx / d * push; e.y += dy / d * push;
        }
      }
    }
  }

  /** 遠く離れた悪夢は進行方向の画面外へ移す（無限平面対策） */
  relocate(game, R) {
    const p = game.player;
    const far = R * 1.7;
    for (const e of game.enemies) {
      if (e.dead || e.isBoss) continue;
      if (dist2(e.x, e.y, p.x, p.y) > far * far) {
        const pt = this.spawnPoint(game, R);
        e.x = pt.x; e.y = pt.y; e.kx = 0; e.ky = 0;
        if (e.state === 'roll' || e.state === 'aim' || e.state === 'ring') { e.state = 'move'; e.st = 1; }
      }
    }
  }
}
