// 戦闘エージェント: ネム（操作・星明かり・被弾）
import { updatePlayerWeapons, drawPlayerWeapons, drawOrbitals, performDash, onPlayerHurt } from './weapons.js';
import { drawNemu, drawMofu, sayLine } from './characters.js';
import { TAU, clamp } from './util.js';

/** 初期ステータス。upgrades.js はここに加算/乗算する。 */
export const BASE_STATS = {
  moveSpeed: 230,
  dashDamage: 30,
  dashRange: 260,
  dashChargeTime: 1.2,   // 1 チャージの回復秒（世界時間）
  maxDashCharges: 3,
  dashWidth: 44,         // 突進の当たり幅（直径 px）
  lightRadiusMul: 1,
  regen: 0,              // 星明かり / 世界秒
  magnet: 90,
  critChance: 0.05,
  critMult: 2,
  shardsOnHit: 0,        // 突進ヒットごとの星のかけら数
  shardsOnKill: 0,       // 撃破ごとの星のかけら数
  shardDamage: 12,
  shardPierce: 0,
  shardHoming: 0,        // 追尾の旋回速度 rad/s（3〜8 くらいが目安）
  explodeOnKill: 0,      // 星屑爆発のレベル（0=無効）
  healOnKill: 0,         // 撃破ごとの回復量
  healOnExplode: 0,      // 爆発ごとの回復量
  orbitals: 0,           // 周回するモフの数
  afterimage: 0,         // 突進の軌跡が残るレベル（0=無効）
  chainLightning: 0,     // 流れ星チェインのレベル（0=無効）
  comboDamage: 0,        // 10 コンボごとのダメージ加算率（例 0.05 = +5%/10combo）
};

export class Player {
  constructor(x, y) {
    this.x = x; this.y = y; this.r = 11;
    this.vx = 0; this.vy = 0;
    this.facing = 1;
    this.aimAngle = 0;
    this.maxLight = 100; this.light = 100;
    this.invuln = 0;
    this.activity = 0;
    this.dashing = false; this.dash = null; this.dashBuffer = null; this.dashGrace = 0;
    this.stats = { ...BASE_STATS };
    this.maxDashCharges = this.stats.maxDashCharges;
    this.dashCharges = this.maxDashCharges;
    this.chargeProgress = 0;   // 次のチャージまでの進捗 0..1（UI 用）
    this.stillTime = 0;
    this.awakeTimer = 0; this.awakeTier = 0; this._bossAwake = false;
    this.hurtTimer = 0;
    this.moving = false;
    this.w = null; // weapons.js の内部状態
  }

  get lightRadius() {
    return Math.max(70, 70 + Math.max(0, this.light) * 2.3) * (this.stats.lightRadiusMul || 1);
  }

  update(dt, game) {
    const s = this.stats, inp = game.input;
    const wdt = dt * (game.timeScale ?? 1);

    // チャージ（世界時間で回復）
    const maxC = Math.max(1, Math.round(s.maxDashCharges));
    if (maxC > this.maxDashCharges) this.dashCharges += maxC - this.maxDashCharges;
    this.maxDashCharges = maxC;
    if (this.dashCharges < maxC) {
      this.chargeProgress += wdt / Math.max(0.05, s.dashChargeTime);
      while (this.chargeProgress >= 1 && this.dashCharges < maxC) { this.chargeProgress -= 1; this.dashCharges++; }
    }
    if (this.dashCharges >= maxC) { this.dashCharges = maxC; this.chargeProgress = 0; }

    const mw = game.mouseWorld;
    if (!this.dashing) this.aimAngle = Math.atan2(mw.y - this.y, mw.x - this.x);

    // 突進入力
    if (inp.mouse.clicked || inp.wasPressed('Space')) performDash(this, game, mw.x, mw.y);

    // 移動（実時間）
    const a = inp.axis();
    const mag = Math.hypot(a.x, a.y);
    this.moving = mag > 0;
    if (!this.dashing) {
      const nx = mag > 0 ? a.x / mag : 0, ny = mag > 0 ? a.y / mag : 0;
      const k = Math.min(1, dt * 16);
      this.vx += (nx * s.moveSpeed - this.vx) * k;
      this.vy += (ny * s.moveSpeed - this.vy) * k;
      this.x += this.vx * dt; this.y += this.vy * dt;
      if (Math.abs(a.x) > 0) this.facing = a.x > 0 ? 1 : -1;
      else if (mag === 0) this.facing = Math.cos(this.aimAngle) >= 0 ? 1 : -1;
    }
    this.activity = this.dashing ? 1 : clamp(mag, 0, 1);

    // タイマー
    this.invuln = Math.max(0, this.invuln - dt);
    this.dashGrace = Math.max(0, this.dashGrace - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (s.regen > 0) this.heal(s.regen * wdt);

    // 静止 6 秒で寝言
    if (mag === 0 && !this.dashing) {
      this.stillTime += dt;
      if (this.stillTime > 6) { sayLine(game, 'idle'); this.stillTime = -6; }
    } else this.stillTime = 0;

    // 大コンボ / ボス撃破の瞬間だけ凛とする
    const tier = Math.floor((game.combo?.count || 0) / 25);
    if (tier > this.awakeTier) this.awakeTimer = 1.1;
    this.awakeTier = tier;
    if (game.stats?.bossDefeated && !this._bossAwake) { this._bossAwake = true; this.awakeTimer = 2.5; }
    this.awakeTimer = Math.max(0, this.awakeTimer - dt);

    updatePlayerWeapons(dt, this, game);
  }

  hurt(amount, game, source) {
    if (this.invuln > 0 || this.dashing || this.dashGrace > 0 || this.light <= 0) return false;
    if (game.state !== 'playing') return false;
    const before = this.light / this.maxLight;
    this.light -= amount;
    this.invuln = 0.8;
    this.hurtTimer = 0.35;
    game.fx.shake?.(8);
    game.fx.flash?.('#f5b5c8', 0.35);
    game.audio.play?.('hurt');
    onPlayerHurt(game);
    if (this.light <= 0) { this.light = 0; game.onPlayerDeath(); return true; }
    const now = this.light / this.maxLight;
    sayLine(game, before >= 0.3 && now < 0.3 ? 'lowLight' : 'hurt');
    return true;
  }

  heal(amount) {
    if (this.light <= 0) return;
    this.light = Math.min(this.maxLight, this.light + amount);
  }

  draw(ctx, game) {
    const t = game.realTime || 0;
    const x = this.x, y = this.y;

    // 足元の柔らかい星明かり
    const g = ctx.createRadialGradient(x, y + 16, 2, x, y + 16, 40);
    g.addColorStop(0, 'rgba(255,246,216,0.42)');
    g.addColorStop(0.5, 'rgba(203,184,240,0.18)');
    g.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y + 16, 40, 15, 0, 0, TAU); ctx.fill();

    // 突進の予告線（止まった世界で狙いを読む）
    if (!this.dashing && game.state === 'playing') {
      const mw = game.mouseWorld;
      const d = Math.hypot(mw.x - x, mw.y - y);
      const len = clamp(d, 90, Math.max(90, this.stats.dashRange));
      const ex = x + Math.cos(this.aimAngle) * len, ey = y + Math.sin(this.aimAngle) * len;
      const ok = this.dashCharges >= 1;
      const still = 1 - clamp(game.timeScale ?? 1, 0, 1);
      const al = (ok ? 0.16 : 0.07) + still * 0.14;
      ctx.strokeStyle = ok ? `rgba(255,246,216,${al})` : `rgba(203,184,240,${al})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 7]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(ex, ey, 5, 0, TAU); ctx.stroke();
    }

    drawPlayerWeapons(ctx, this, game);

    let state = 'idle';
    if (this.dashing) state = 'dash';
    else if (this.hurtTimer > 0) state = 'hurt';
    else if (this.moving) state = 'run';
    const alpha = this.invuln > 0 && !this.dashing ? (Math.floor(t * 18) % 2 ? 0.35 : 0.9) : 1;
    drawNemu(ctx, x, y, {
      facing: this.facing, state, t, aimAngle: this.aimAngle,
      lowLight: this.light / this.maxLight < 0.3, awake: this.awakeTimer > 0, alpha,
    });

    drawOrbitals(ctx, this, game, drawMofu);

    // チャージ残数：小さな星
    const n = this.maxDashCharges;
    const sp = 11, y0 = y + 30;
    for (let i = 0; i < n; i++) {
      const cx = x + (i - (n - 1) / 2) * sp;
      const full = i < this.dashCharges;
      const partial = i === this.dashCharges ? this.chargeProgress : 0;
      starPath(ctx, cx, y0, 4.2, 1.8);
      if (full) { ctx.fillStyle = '#fff6d8'; ctx.fill(); }
      else {
        ctx.fillStyle = `rgba(203,184,240,${0.15 + partial * 0.55})`; ctx.fill();
        ctx.strokeStyle = 'rgba(203,184,240,0.5)'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
  }
}

function starPath(ctx, x, y, R, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const rad = i % 2 ? r : R;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}
