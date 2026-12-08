// 必殺技「おやすみの流れ星」：誰でも最初から持っている（わざの枠を使わない）単体向けの大技。
//
//  - ゲージ（0..100、戦闘のはじめは 50）は攻めた結果だけでたまる：突進が雑魚に当たる +0.35／体、撃破 +0.3／体、
//    着地が雑魚に当たる +0.2／体、強敵・ボスへの突進 1 回につき +3（weapons.js が addGauge を呼ぶ）。
//    おまもり「ねがいの鈴」でたまる速さ +15%／Lv（最大 +45%）。
//  - 撃つ（requestSpecial）：世界が完全に止まる（ネムも動けない）。狙いは自動：見えている画面の中の強敵・ボス、
//    いなければ半径 120 の中の HP の合計がいちばん多い悪夢（群れの中心）。
//  - 判定リング：目標の 3 倍（最低 90）から 0.8 秒（実時間）で輪郭まで縮む。鈴が 3 つ鳴り、3 つ目がぴったり。
//    画面のどこを押してもよい（押した瞬間で判定）。押さなければ 0.25 秒後に「えいっ」で自動。必ず当たる。
//      ぴったり ±80ms ×2.0（星屑の雨＋ゲージ 15 返し）／いいかんじ ±180ms ×1.4／えいっ ×1.0
//    設定「ゆるめ」は窓 1.5 倍、「いつも成功」は押さなくても毎回「いいかんじ」。
//  - ダメージ = 突進ダメージ × 8 × 判定。毎回、まわり（半径 90）にも突進ダメージ ×1。
//  - おまもり「ほしのつらなり」：流れ星 +1 こ／Lv（2 こめ以降は 0.6 倍、0.3 秒ずつずれたリングをそれぞれ判定）。
//
// ゲームの状態：game.special（newSpecial）。描画は src/render/hud.js（ボタン・リング・流れ星）。
import { inView } from './view.js';
import { sayLine } from './characters.js';

export const GAUGE_MAX = 100, GAUGE_START = 50;
export const RING_T = 0.8;          // リングが縮みきるまで（実時間）
export const BELL_GAP = 0.27;       // 鈴の間隔。3 つ目がぴったりの時刻
export const AUTO_LATE = 0.25;      // 押さなければ、ぴったりの時刻からこの秒数で「えいっ」
export const STAR_GAP = 0.3;        // 流れ星が複数のとき、リングのずれ
export const WIN = { perfect: 0.08, good: 0.18 };
export const GRADES = {
  perfect: { mul: 2.0, label: 'ぴったり！', color: '#fff1b8' },
  good: { mul: 1.4, label: 'いいかんじ', color: '#e8dcff' },
  ok: { mul: 1.0, label: 'えいっ', color: '#cbb8f0' },
};
export const SPECIAL_MUL = 8, EXTRA_STAR_MUL = 0.6, AOE_R = 90, AOE_MUL = 1, PERFECT_AOE_MUL = 2, PERFECT_REFUND = 15;
export const FALL_T = 0.14;         // 判定から命中まで（流れ星が落ちる）
const END_HOLD = 0.32;              // 最後の命中のあと、世界を止めておく時間

export function newSpecial() {
  return { gauge: GAUGE_START, active: null, queued: false, readyT: -1, failT: 0, casts: 0, grades: { perfect: 0, good: 0, ok: 0 } };
}

const statsOf = (game) => game.player?.stats || {};
export const isReady = (game) => !!game.special && game.special.gauge >= GAUGE_MAX;

/** ゲージを足す（攻めた結果だけ） */
export function addGauge(game, n) {
  const S = game.special;
  if (!S || S.active || game.battle?.cleared || !(n > 0)) return;
  const before = S.gauge;
  S.gauge = Math.min(GAUGE_MAX, S.gauge + n * (1 + (statsOf(game).specialRate || 0)));
  if (before < GAUGE_MAX && S.gauge >= GAUGE_MAX) {
    S.readyT = 0;
    game.audio?.play?.('specialReady');
    if (Math.random() < 0.5) sayLine(game, 'specialReady');
  }
}

/** 見えている悪夢から狙いを選ぶ（強敵・ボス → 群れの中心）。exclude にある悪夢は後回し */
export function pickTarget(game, exclude = []) {
  const vis = game.enemies.filter((e) => !e.dead && inView(game, e.x, e.y, (e.r || 0) * 0.5));
  if (!vis.length) return null;
  const fresh = vis.filter((e) => !exclude.includes(e));
  const pool = fresh.length ? fresh : vis;
  const big = pool.filter((e) => e.isBoss || e.elite);
  if (big.length) return big.sort((a, b) => b.hp - a.hp)[0];
  let best = null, bs = -1;
  for (const e of pool) {
    let h = 0;
    for (const o of vis) if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 < 120 * 120) h += Math.max(0, o.hp);
    if (h > bs) { bs = h; best = e; }
  }
  return best;
}

/**
 * ボタン（タップ・E キー・右クリック）。戻り値：'fired' | 'queued'（突進中：着地してから）| 'empty' | 'none'（狙う悪夢がいない）| null
 */
export function requestSpecial(game) {
  const S = game.special, p = game.player;
  if (!S || game.state !== 'playing' || S.active || game.battle?.cleared || !p || p.light <= 0) return null;
  if (S.gauge < GAUGE_MAX) { S.failT = 0.45; game.audio?.play?.('noCharge'); return 'empty'; }
  if (p.dashing) { S.queued = true; return 'queued'; }
  return startSpecial(game) ? 'fired' : 'none';
}

export function startSpecial(game) {
  const S = game.special, p = game.player;
  S.queued = false;
  const first = pickTarget(game);
  if (!first) {
    S.failT = 0.45;
    game.fx?.floatText?.(p.x, p.y - 40, 'ねらう悪夢が いないみたい', '#cbb8f0', 13);
    return false;
  }
  const n = 1 + Math.max(0, Math.round(statsOf(game).specialStars || 0));
  const targets = [first];
  for (let i = 1; i < n; i++) targets.push(pickTarget(game, targets) || first);
  S.gauge = 0; S.readyT = -1; S.casts++;
  S.active = {
    t: 0,
    rings: targets.map((e, i) => ({ e, x: e.x, y: e.y, r: e.r || 12, r0: Math.max(90, (e.r || 12) * 3), t0: i * STAR_GAP,
      grade: null, judgeT: 0, hitT: 0, done: false, bells: false, mul: i === 0 ? 1 : EXTRA_STAR_MUL })),
    endT: null,
  };
  game.audio?.play?.('specialStart');
  game.fx?.flash?.('#1a1229', 0.25);
  return true;
}

/** 判定窓（設定のゆるめで 1.5 倍） */
export function windows(game) {
  const k = game.settings?.timing === 'easy' ? 1.5 : 1;
  return { perfect: WIN.perfect * k, good: WIN.good * k };
}

/** 押した時刻とぴったりの時刻の差 → 判定 */
export function gradeOf(game, diff) {
  if (game.settings?.timing === 'auto') return 'good';
  const w = windows(game), a = Math.abs(diff);
  return a <= w.perfect ? 'perfect' : a <= w.good ? 'good' : 'ok';
}

/**
 * 止まった世界の中の 1 フレーム（game.updatePlaying から。dt＝実時間）。
 * presses：このフレームに画面が押された時刻（いまから何秒前か）の配列。
 */
export function updateSpecial(game, dt, presses = []) {
  const S = game.special, A = S?.active;
  if (!A) return;
  A.t += dt;
  const auto = game.settings?.timing === 'auto';
  // 鈴：リングが出たら 3 つ（ぴったりの時刻に 3 つ目）
  for (const r of A.rings) {
    if (!r.bells && A.t >= r.t0) { r.bells = true; game.audio?.play?.('specialBells'); }
  }
  // 押した：まだ判定していない、出ているリングのうち、ぴったりの時刻がいちばん近いもの
  for (const ago of presses) {
    const pt = A.t - Math.max(0, ago);
    let best = null, bd = 1e9;
    for (const r of A.rings) {
      if (r.grade || pt < r.t0 - 0.05) continue;
      const d = Math.abs(pt - (r.t0 + RING_T));
      if (d < bd) { bd = d; best = r; }
    }
    if (best) judge(game, best, auto ? 'good' : gradeOf(game, pt - (best.t0 + RING_T)), A.t);
  }
  for (const r of A.rings) {
    if (!r.grade) {
      const perfectAt = r.t0 + RING_T;
      if (auto && A.t >= perfectAt) judge(game, r, 'good', A.t);
      else if (A.t >= perfectAt + AUTO_LATE) judge(game, r, 'ok', A.t);
    }
    if (r.grade && !r.done && A.t >= r.hitT) impact(game, r);
  }
  if (A.rings.every((r) => r.done)) {
    if (A.endT === null) A.endT = A.t + END_HOLD;
    if (A.t >= A.endT) S.active = null;
  }
}

function judge(game, r, grade, now) {
  r.grade = grade; r.judgeT = now; r.hitT = now + FALL_T;
  // 目標が先に倒れていたら、いま見えている別の悪夢へ（いなければその場所へ落ちる）
  if (r.e?.dead) { const e = pickTarget(game); if (e) r.e = e; }
  if (r.e && !r.e.dead) { r.x = r.e.x; r.y = r.e.y; }
  const S = game.special;
  S.grades[grade]++;
  game.audio?.play?.(grade === 'perfect' ? 'specialPerfect' : 'specialGood');
}

function impact(game, r) {
  r.done = true;
  const p = game.player, s = statsOf(game), G = GRADES[r.grade];
  const base = (s.dashDamage || 30);
  const e = r.e && !r.e.dead ? r.e : null;
  const x = e ? e.x : r.x, y = e ? e.y : r.y;
  if (e) e.takeDamage(base * SPECIAL_MUL * G.mul * r.mul, game, { x, y, source: 'special', crit: r.grade === 'perfect' });
  const aoe = base * (AOE_MUL + (r.grade === 'perfect' ? PERFECT_AOE_MUL : 0)) * r.mul;
  for (const o of game.enemies) {
    if (o.dead || o === e) continue;
    const rr = AOE_R + o.r;
    if ((o.x - x) ** 2 + (o.y - y) ** 2 < rr * rr) o.takeDamage(aoe, game, { x, y, source: 'special', knock: 260 });
  }
  const fx = game.fx;
  fx?.burst?.(x, y, '#fff6d8', r.grade === 'perfect' ? 26 : 16, 320, 0.6);
  fx?.burst?.(x, y, '#bfe3ff', 10, 220, 0.5);
  fx?.addLight?.(x, y, 220, 0.5, '#fff6d8');
  fx?.shake?.(r.grade === 'perfect' ? 14 : 9);
  fx?.floatText?.(x, y - (e?.r || 20) - 26, G.label, G.color, r.grade === 'perfect' ? 24 : 18);
  game.audio?.play?.('explode');
  if (r.grade === 'perfect') {
    if (r.mul === 1) { game.special.gauge = Math.min(GAUGE_MAX, game.special.gauge + PERFECT_REFUND); if (p) p.awakeTimer = Math.max(p.awakeTimer || 0, 1); }
    fx?.shatter?.(x, y, 1);
  }
}

/** HUD 用：リング i の今の半径と、ぴったりまでの割合（0..1） */
export function ringState(A, r) {
  const k = Math.min(1, Math.max(0, (A.t - r.t0) / RING_T));
  return { k, radius: r.r0 + (r.r - r.r0) * k, shown: A.t >= r.t0 && !r.grade };
}
