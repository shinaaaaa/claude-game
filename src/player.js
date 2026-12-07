// 戦闘エージェント: ネム（操作・星明かり・被弾）
import { updatePlayerWeapons, performDash, predictDash, dashReach, onPlayerHurt, sfx } from './weapons.js';
import { sayLine } from './characters.js';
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
  // 着地効果（突進の終わりに必ず出る衝撃波。将来キャラごとに差し替える）
  landRadius: 84,        // 衝撃波の半径 px
  landDamage: 0.5,       // 衝撃波のダメージ（突進ダメージに対する倍率）
  landKnockback: 420,    // 押し返しの強さ（悪夢の mass で割る。ボスは押せない）
  // 単体火力（強敵・ボス向け）
  lance: 0,              // つらぬく一撃：突進の終わりに、いちばん大きな悪夢へ星の槍（0=無効）
  lanceCount: 1,         // 槍の本数
  charge: 0,             // ためぎゅっ：止まっている間に溜め、次の突進が強くなる（0=無効）
  chargeRate: 0,         // 溜まる速さの加算（1 = 2倍）
  chargeCrit: 0,         // 溜めきった突進は会心
  bigDamage: 0,          // 強敵・ボスへのダメージ加算率
  dmgTakenMul: 1,        // 受けるダメージ倍率（呪い「もろい夢」など）
};
export const CHARGE_TIME = 0.9; // ためぎゅっが溜まりきる実時間（秒）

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
    this.dashFail = 0;         // チャージ切れで突進しようとした直後の表示（実時間秒）
    this.pipPulse = [];        // チャージ i が溜まった瞬間の「ぽわっ」（実時間秒）
    this.stillTime = 0;
    this.awakeTimer = 0; this.awakeTier = 0; this._bossAwake = false;
    this.hurtTimer = 0;
    this.moving = false;
    this.w = null; // weapons.js の内部状態
    this.swipeCue = null;      // タッチのスワイプ突進の確認表示（drawPlayerOverlay）
    this.chargeLevel = 0;      // ためぎゅっの溜め 0..1（止まっている間だけ、実時間で溜まる）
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
      while (this.chargeProgress >= 1 && this.dashCharges < maxC) {
        this.chargeProgress -= 1; this.dashCharges++;
        this.pipPulse[this.dashCharges - 1] = PIP_PULSE;
        // 空っぽから 1 つ溜まった瞬間だけ知らせる（audio 側に 'dashReady' があれば鳴る）
        if (this.dashCharges === 1) sfx(game, 'dashReady', 0.2);
      }
    }
    if (this.dashCharges >= maxC) { this.dashCharges = maxC; this.chargeProgress = 0; }

    const mw = game.mouseWorld;
    const a = inp.axis();
    const mag = Math.hypot(a.x, a.y);
    if (!this.dashing) {
      // タッチはマウスの位置に意味がないので、向きはスティックの方向
      if (!inp.usingTouch) this.aimAngle = Math.atan2(mw.y - this.y, mw.x - this.x);
      else if (mag > 0.2) this.aimAngle = Math.atan2(a.y, a.x);
    }

    // 突進入力：PC はクリック / Space でマウスの方向へ。タッチのタップは突進しない（UI 専用）
    if ((inp.mouse.clicked && !inp.mouse.touch) || inp.wasPressed('Space')) performDash(this, game, mw.x, mw.y);
    // タッチ：はじいた方向へ、いつも最大きょり（predictDash が届く範囲に丸める）
    if (inp.swipes?.length) {
      for (const sw of inp.swipes) {
        const far = dashReach(this) * 4;
        const tx = this.x + sw.dx * far, ty = this.y + sw.dy * far;
        const buffered = this.dashing;
        const started = performDash(this, game, tx, ty);
        // 確認の演出：指のなぞった筋（画面座標）と着地点（ワールド座標）を少しだけ。
        // 突進中の予約は着地点がまだ決まらないので筋だけ
        const land = started ? { x: this.dash.ex, y: this.dash.ey } : null;
        this.swipeCue = { sx: sw.sx, sy: sw.sy, ex: sw.ex, ey: sw.ey, lx: land?.x, ly: land?.y, t: game.realTime || 0, ok: started || buffered };
      }
    }

    // 移動（実時間）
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
    // ためぎゅっ：止まっている（時間が止まっている）あいだ、まくらを溜める。動くと少しずつほどける
    if (s.charge > 0 && !this.dashing) {
      if (mag === 0) {
        const before = this.chargeLevel;
        this.chargeLevel = Math.min(1, this.chargeLevel + dt * (1 + (s.chargeRate || 0)) / CHARGE_TIME);
        if (before < 1 && this.chargeLevel >= 1) { sfx(game, 'dashReady', 0.2); game.fx.addLight?.(this.x, this.y, 90, 0.3, '#ffd9e6'); }
      } else this.chargeLevel = Math.max(0, this.chargeLevel - dt * 0.6);
    }

    // タイマー
    this.invuln = Math.max(0, this.invuln - dt);
    this.dashGrace = Math.max(0, this.dashGrace - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.dashFail = Math.max(0, this.dashFail - dt);
    for (let i = 0; i < this.pipPulse.length; i++) if (this.pipPulse[i] > 0) this.pipPulse[i] = Math.max(0, this.pipPulse[i] - dt);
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
    amount *= this.stats.dmgTakenMul ?? 1;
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

  // 描画は src/render：ネム本体（assets/nemu のちびスプライト）は entities.js の NemuView、
  // 足元の光・突進の残像・爆発の輪・流れ星・モフは PlayerFxView / OrbitalView。
  // 突進のチャージと届く範囲は暗がりの上に drawPlayerOverlay（下）で描く。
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

// ---- 突進のチャージと届く範囲（暗がり・時間停止のもやの上に描く） --------------------
const PIP_PULSE = 0.4;   // チャージが溜まった瞬間の演出（実時間秒）
const GOLD = '255,246,216', LAV = '203,184,240', PINK = '255,143,174';

/**
 * game.js が fx.drawLighting の後にワールド座標で呼ぶ。
 * 足元の星 = 突進チャージ（溜まった星は明るく、溜まり中は周りの弧が伸びる）、
 * 届く範囲の円と着地点（PC はマウス、タッチは指を置いた場所）。
 */
export function drawPlayerOverlay(ctx, game) {
  const p = game.player;
  if (!p || game.state !== 'playing' || p.light <= 0) return;
  const touch = !!game.input?.usingTouch;
  ctx.save();
  ctx.lineCap = 'round';
  drawReach(ctx, p, game, touch);
  drawChargePips(ctx, p, game, touch);
  if (p.chargeLevel > 0.02) drawHoldCharge(ctx, p, game);
  if (p.swipeCue) drawSwipeCue(ctx, p, game);
  ctx.restore();
}

/** ためぎゅっ：足元を囲む淡い桃色の輪が、溜まるほど閉じていく。溜めきると脈打つ */
function drawHoldCharge(ctx, p, game) {
  const k = p.chargeLevel, full = k >= 1, t = game.realTime || 0;
  const R = 30 + (full ? Math.sin(t * 10) * 2 : 0);
  ctx.lineWidth = full ? 3.5 : 2.5;
  ctx.strokeStyle = `rgba(${PINK},${full ? 0.95 : 0.55 + 0.3 * k})`;
  ctx.beginPath(); ctx.arc(p.x, p.y, R, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
  if (full) {
    ctx.strokeStyle = `rgba(${GOLD},${0.35 + 0.25 * Math.sin(t * 10)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, R + 6, 0, TAU); ctx.stroke();
  }
}

const SWIPE_CUE = 0.38;   // スワイプの確認表示の長さ（実時間秒）
/** スワイプ突進の確認：指でなぞった所に流れる筋と矢じり、着地点に一瞬の印 */
function drawSwipeCue(ctx, p, game) {
  const c = p.swipeCue, age = (game.realTime || 0) - c.t;
  if (age < 0 || age > SWIPE_CUE) { p.swipeCue = null; return; }
  const k = 1 - age / SWIPE_CUE;               // 1 → 0
  const col = c.ok ? GOLD : PINK;
  // 筋：画面に貼り付けたまま（カメラが動いても指の場所に残る）
  const a = game.screenToWorld(c.sx, c.sy), b = game.screenToWorld(c.ex, c.ey);
  let dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
  const L = Math.max(len, 70);                  // 短いはじきでも読める長さに
  const x0 = b.x - dx * L, y0 = b.y - dy * L;
  const head = b.x + dx * 10 * (1 - k), hy = b.y + dy * 10 * (1 - k);
  ctx.strokeStyle = `rgba(${col},${0.18 * k})`;
  ctx.lineWidth = 14 * (0.6 + 0.4 * k);
  ctx.beginPath(); ctx.moveTo(x0 + dx * L * (1 - k) * 0.5, y0 + dy * L * (1 - k) * 0.5); ctx.lineTo(head, hy); ctx.stroke();
  ctx.strokeStyle = `rgba(${col},${0.75 * k})`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x0 + dx * L * (1 - k) * 0.5, y0 + dy * L * (1 - k) * 0.5); ctx.lineTo(head, hy); ctx.stroke();
  // 矢じり
  const s = 13, px = -dy, py = dx;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(head - dx * s + px * s * 0.7, hy - dy * s + py * s * 0.7);
  ctx.lineTo(head, hy);
  ctx.lineTo(head - dx * s - px * s * 0.7, hy - dy * s - py * s * 0.7);
  ctx.stroke();
  // 着地点：ひらく輪と星
  if (c.ok && c.lx != null) {
    const r = 12 + 16 * (1 - k);
    ctx.strokeStyle = `rgba(${GOLD},${0.85 * k})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(c.lx, c.ly, r, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgba(${GOLD},${0.9 * k})`;
    starPath(ctx, c.lx, c.ly, 5, 2.1); ctx.fill();
  }
}

function drawReach(ctx, p, game, touch) {
  if (p.dashing) return;
  const t = game.realTime || 0;
  const still = 1 - clamp(game.timeScale ?? 1, 0, 1);   // 止まっているほど少し濃く
  const range = dashReach(p);
  const ok = p.dashCharges >= 1;
  const fail = p.dashFail > 0 ? p.dashFail / 0.45 : 0;

  // 狙う場所：PC はマウス。タッチはスワイプの方向で決まるので、届く範囲の円だけ
  const fade = 1;
  const target = touch ? null : game.mouseWorld;
  const pr = target ? predictDash(p, game, target.x, target.y) : null;

  // 届く範囲の円（タッチは常に、PC は控えめに）
  const ringA = (touch ? 0.13 : 0.07) + still * (touch ? 0.1 : 0.08) + (pr ? 0.05 * fade : 0);
  ctx.strokeStyle = `rgba(${LAV},${ringA})`;
  ctx.lineWidth = touch ? 2 : 1.5;
  ctx.setLineDash([3, 9]);
  ctx.lineDashOffset = -t * 6;
  ctx.beginPath(); ctx.arc(p.x, p.y, range, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  if (!pr) return;

  const ang = Math.atan2(pr.ny, pr.nx);
  const col = ok ? GOLD : (fail > 0 ? PINK : LAV);
  const k = fade * (ok ? 1 : 0.6);
  // 狙った方向の円の縁を明るく（ここまで届く）
  ctx.strokeStyle = `rgba(${col},${(0.3 + still * 0.2) * k})`;
  ctx.lineWidth = touch ? 3 : 2.5;
  ctx.beginPath(); ctx.arc(p.x, p.y, range, ang - 0.22, ang + 0.22); ctx.stroke();

  // 突進の帯（当たり幅）と中心の点線
  const ex = pr.ex, ey = pr.ey, bx = p.x + pr.nx * pr.base, by = p.y + pr.ny * pr.base;
  ctx.strokeStyle = `rgba(${ok ? '233,220,255' : LAV},${(ok ? 0.08 + still * 0.07 : 0.05) * fade})`;
  ctx.lineWidth = p.stats.dashWidth;
  ctx.beginPath(); ctx.moveTo(p.x + pr.nx * 18, p.y + pr.ny * 18); ctx.lineTo(bx, by); ctx.stroke();
  ctx.strokeStyle = `rgba(${col},${(0.22 + still * 0.18) * k})`;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 7]);
  ctx.lineDashOffset = -t * 30;
  ctx.beginPath(); ctx.moveTo(p.x + pr.nx * 16, p.y + pr.ny * 16); ctx.lineTo(bx, by); ctx.stroke();
  ctx.setLineDash([]);
  // 斬り抜け：大きな悪夢の向こう側まで伸びる分
  if (pr.len > pr.base + 1) {
    ctx.strokeStyle = `rgba(255,217,138,${(0.35 + still * 0.2) * k})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
  }
  // 範囲の外を狙っているときは、届かない残りを薄く
  if (pr.d > pr.range + 6) {
    ctx.strokeStyle = `rgba(${LAV},${0.12 * fade})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([1, 6]);
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(target.x, target.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 着地点：足元の影＋回るきらめき
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  const mr = touch ? 15 : 12;
  const shake = fail > 0 ? Math.sin(t * 70) * 3 * fail : 0;
  const mx = ex + shake, my = ey;
  ctx.fillStyle = `rgba(${col},${(ok ? 0.12 + pulse * 0.06 : 0.06) * fade})`;
  ctx.beginPath(); ctx.ellipse(mx, my + 14, mr * 1.4, mr * 0.55, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = `rgba(${col},${(ok ? 0.75 : 0.45) * fade})`;
  ctx.lineWidth = 2;
  if (!ok) ctx.setLineDash([3, 4]);
  ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  const rot = t * 1.6;
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const a = rot + i * Math.PI / 2;
    const r0 = mr + 3, r1 = mr + (ok ? 8 + pulse * 2 : 6);
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(a) * r0, my + Math.sin(a) * r0);
    ctx.lineTo(mx + Math.cos(a) * r1, my + Math.sin(a) * r1);
    ctx.stroke();
  }
  if (ok) {
    ctx.fillStyle = `rgba(${GOLD},${0.9 * fade})`;
    starPath(ctx, mx, my, 4, 1.7); ctx.fill();
  } else {
    // チャージ切れ：着地点に次のチャージまでの弧
    ctx.strokeStyle = `rgba(${fail > 0 ? PINK : GOLD},${0.85 * fade})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(mx, my, mr - 4, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(p.chargeProgress, 0, 1)); ctx.stroke();
  }
}

function drawChargePips(ctx, p, game, touch) {
  const t = game.realTime || 0;
  const n = p.maxDashCharges;
  const R = touch ? 8 : 6.2;
  const sp = R * 2.7;
  const fail = p.dashFail > 0 ? p.dashFail / 0.45 : 0;
  const shake = fail > 0 ? Math.sin(t * 70) * 3.5 * fail : 0;
  const x0 = p.x + shake, y0 = p.y + (touch ? 38 : 35);
  const lowFx = !!game.fx?.lowFx;
  for (let i = 0; i < n; i++) {
    const cx = x0 + (i - (n - 1) / 2) * sp;
    const full = i < p.dashCharges;
    const charging = i === p.dashCharges;
    const pu = (p.pipPulse[i] || 0) / PIP_PULSE;       // 1 → 0
    const s = 1 + pu * 0.55;
    if (full) {
      // 溜まった星：明るく、ほのかに光る
      if (!lowFx || pu > 0) {
        ctx.fillStyle = `rgba(${GOLD},${0.22 + pu * 0.35})`;
        ctx.beginPath(); ctx.arc(cx, y0, R * (1.9 + pu), 0, TAU); ctx.fill();
      }
      starPath(ctx, cx, y0, R * s, R * 0.45 * s);
      ctx.fillStyle = fail > 0 ? `rgb(255,${200 + 46 * (1 - fail) | 0},${210 + 6 * (1 - fail) | 0})` : '#fff6d8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      if (pu > 0) {
        // 溜まった瞬間の輪
        ctx.strokeStyle = `rgba(${GOLD},${pu * 0.8})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, y0, R * (1.2 + (1 - pu) * 2.2), 0, TAU); ctx.stroke();
      }
    } else {
      // 空の星：暗い影の上に薄い線。チャージ切れで突進しようとすると赤く
      starPath(ctx, cx, y0, R, R * 0.45);
      ctx.fillStyle = fail > 0 ? `rgba(${PINK},${0.25 + 0.35 * fail})` : 'rgba(30,24,60,0.55)';
      ctx.fill();
      ctx.strokeStyle = fail > 0 ? `rgba(${PINK},${0.6 + 0.4 * fail})` : `rgba(${LAV},0.55)`;
      ctx.lineWidth = 1.2; ctx.stroke();
      if (charging) {
        // 溜まり中：周りの弧が時計回りに伸びる＋星が下から満ちる
        const k = clamp(p.chargeProgress, 0, 1);
        ctx.strokeStyle = `rgba(${LAV},0.3)`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, y0, R + 3, 0, TAU); ctx.stroke();
        ctx.strokeStyle = `rgba(${GOLD},${0.75 + 0.25 * k})`;
        ctx.beginPath(); ctx.arc(cx, y0, R + 3, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
        ctx.save();
        starPath(ctx, cx, y0, R, R * 0.45); ctx.clip();
        ctx.fillStyle = `rgba(${GOLD},0.55)`;
        ctx.fillRect(cx - R, y0 + R - 2 * R * k, 2 * R, 2 * R * k);
        ctx.restore();
      }
    }
  }
}
