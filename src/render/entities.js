// エンティティの同期：悪夢・星のかけら（XP）・星のかけら弾・ネムまわり（足元の光・突進の残像・爆発の輪・流れ星・モフ）。
// 毎フレーム、各エンティティの状態（位置・向き・アニメの位相）から焼き込んだスプライトを選んで置く。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { SpriteBatch, packColor } from './batch.js';
import { GfxCtx } from './gfx.js';
import { ENEMY_ART as ART } from '../enemies.js';
import { SHEEP_V, SHEEP_F, EYE_DIRS, WEEP_F, FUR_F, CLOCK_BELL_F, HEAL_F } from './textures.js';
import { drawNemuVector } from '../characters.js';
import { orbitRadius, TRAIL_MIN_W } from '../weapons.js';

const TAU = Math.PI * 2;
const frac = (v) => v - Math.floor(v);
// ネムの攻撃の色（ラベンダー・白・桃。加算の光）。危険の紅や拾うもののミントは使わない
const C_LAV = 0xcbb8f0, C_VIO = 0xa98bff, C_PINK = 0xff9fd0, C_WHITE = 0xfbf7ff;
const C_MINT = 0x5fe3c0;
const GOLD_RING = '255,233,168';
const HAND = parseInt(ART.CLOCK_HAND.slice(1), 16);
const DANGER = parseInt(ART.DANGER.slice(1), 16);

/** 線分を白い四角のスプライトで（太い線は丸い端） */
export function seg(B, T, x1, y1, x2, y2, w, rgb, a, round = w >= 5) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  if (a <= 0.003) return;
  const col = packColor(rgb, a);
  if (len > 0.01) B.putA(T.white, x1, y1, 0, 0.5, len / 8, w / 8, Math.atan2(dy, dx), col);
  if (round) {
    const s = w / 64;
    B.put(T.disc, x1, y1, s, s, 0, col);
    B.put(T.disc, x2, y2, s, s, 0, col);
  }
}

// ---------------------------------------------------------------------------
export class EnemyView {
  constructor(T, layer) {
    this.T = T;
    this.batch = new SpriteBatch(layer, 'normal', 'enemies');
    this.bossG = new GfxCtx(new PIXI.Graphics({ label: 'boss' }));
    layer.addChild(this.bossG.g);
    this.count = 0;
  }

  sync(game) {
    const T = this.T, E = T.E, B = this.batch;
    B.begin();
    const bg = this.bossG;
    bg.reset();
    const cam = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
    const fx = game.fx;
    const p = game.player;
    let n = 0;
    for (const e of game.enemies) {
      if (e.dead) continue;
      const m = e.r;
      if (Math.abs(e.x - cam.x) > hw + m || Math.abs(e.y - cam.y) > hh + m) continue;
      if (e.isBoss) { e.draw(bg, game); continue; }
      // 完全な闇の中の墨色の体はほぼ見えないので省く（縁取りと光る目は暗闇の上に描かれる）
      if (fx.isLit && !fx.isLit(e.x, e.y, e.r + 8)) continue;
      n++;
      const t = e.t, seed = e.seed;
      const k = e.scale || 1;   // 強敵（ぬし）は同じ絵を大きく置く
      switch (e.type) {
        case 'sheep': case 'lamb': {
          const S = E[e.type];
          const v = Math.min(SHEEP_V - 1, (seed * SHEEP_V) | 0);
          const f = Math.round(frac((t * 10 + seed * 5) / TAU) * SHEEP_F) % SHEEP_F;
          B.put(S.frames[v][f], e.x, e.y + Math.sin(t * 5 + seed * 9) * 1.5, (e.face || 1) * k, k);
          break;
        }
        case 'eyecloud': {
          const S = E.eyecloud;
          const y = e.y + Math.sin(t * 6 + seed * 20) * 2;
          let tex;
          if (((t + seed * 5) % 3.2) < 0.12) tex = S.blink;
          else {
            const a = Math.atan2(p.y - y, p.x - e.x);
            tex = S.open[((Math.round(a / TAU * EYE_DIRS) % EYE_DIRS) + EYE_DIRS) % EYE_DIRS];
          }
          B.put(tex, e.x, y, k, k);
          break;
        }
        case 'crescent': {
          const S = E.crescent;
          B.put(e.state === 'aim' || e.state === 'roll' ? S.angry : S.calm, e.x, e.y, k, k, e.rot);
          break;
        }
        case 'weepstar': {
          const S = E.weepstar;
          const y = e.y + Math.sin(t * 3 + seed * 9) * 2;
          const rot = Math.sin(t * 1.5 + seed * 5) * 0.15;
          const f = Math.round(frac(t * 1.6 + seed) * WEEP_F) % WEEP_F;
          B.put((e.state === 'aim' ? S.aim : S.calm)[f], e.x, y, k, k, rot);
          break;
        }
        case 'clock': {
          const S = E.clock, r = e.r;
          const ringing = e.state === 'ring';
          const x = e.x + (ringing ? Math.sin(t * 70) * 1.5 : 0);
          B.put(ringing ? S.ring[Math.round(frac(t * 60 / TAU) * CLOCK_BELL_F) % CLOCK_BELL_F] : S.calm, x, e.y, k, k);
          const h = ART.clockHands(e);
          const col = packColor(HAND, 1);
          B.putA(T.white, x, e.y + r * 0.1, 0, 0.5, (r * 0.55) / 8, 2 / 8, h.a1, col);
          B.putA(T.white, x, e.y + r * 0.1, 0, 0.5, (r * 0.35) / 8, 2 / 8, h.a2, col);
          break;
        }
        case 'furball': {
          const S = E.furball.tiers[e.tier ?? 2] || E.furball.tiers[2];
          const hop = Math.abs(Math.sin(t * 5 + seed * 7));
          const f = Math.round(frac((seed * 50 + t * 3) / TAU) * FUR_F) % FUR_F;
          B.put(S.frames[f], e.x, e.y - hop * e.r * 0.3, (e.face || 1) * k, (0.92 + hop * 0.08) * k);
          break;
        }
      }
      if (e.maxHp >= 100 && e.hp < e.maxHp) {
        const w = e.r * 1.6, y = e.y - e.r - 10;
        B.putA(T.white, e.x - w / 2, y, 0, 0, w / 8, 3 / 8, 0, packColor(0x1a1229, 0.8));
        B.putA(T.white, e.x - w / 2, y, 0, 0, (w * Math.max(0, e.hp / e.maxHp)) / 8, 3 / 8, 0, packColor(DANGER, 1));
      }
    }
    B.end();
    this.count = n;
  }
}

// ---------------------------------------------------------------------------
export class PickupView {
  constructor(T, layer) {
    this.T = T;
    this.batch = new SpriteBatch(layer, 'normal', 'pickups');
  }
  sync(game) {
    const T = this.T, B = this.batch;
    B.begin();
    const cam = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
    const p = game.player;
    const vis = this._vis || (this._vis = []);
    vis.length = 0;
    for (const k of game.pickups) {
      if (k.dead) continue;
      if (Math.abs(k.x - cam.x) > hw || Math.abs(k.y - cam.y) > hh) continue;
      vis.push(k);
    }
    // 1) 吸い寄せられている宝石のミントの尾（宝石より下）
    for (const k of vis) {
      if (!k.attracted || !p) continue;
      const dx = p.x - k.x, dy = p.y - k.y;
      const len = Math.min(46, 8 + (k.speed || 0) * 0.035);
      const w = k.kind === 'heal' ? 10 : (k.r || 5) * 1.3;
      B.putA(T.streak, k.x, k.y, 1, 0.5, len / 128, w / 8, Math.atan2(dy, dx), packColor(C_MINT, 0.55));
    }
    // 2) 宝石・回復（ゆっくり上下にゆれる）＋ときどき光るきらり
    for (const k of vis) {
      const bob = Math.sin(k.phase * 0.55) * 2.2;
      if (k.kind === 'heal') {
        const v = k.variant === 1 ? 1 : 0;
        const f = v === 0 ? Math.round(frac(k.phase / TAU) * HEAL_F) % HEAL_F : 0;
        B.put(T.heal[v][f], k.x, k.y + bob);
      } else {
        const tier = k.tier ?? 0;
        const tw = 1 + Math.sin(k.phase * 0.8) * 0.05;
        B.put(T.xp[tier], k.x, k.y + bob, tw, tw);
        const gl = Math.sin(k.phase * 0.45 + k.x * 0.013 + k.y * 0.007);
        if (gl > 0.86) {
          const a = (gl - 0.86) / 0.14, sz = (k.r || 5) * (1.2 + 0.4 * tier) * a;
          B.put(T.gemGlint, k.x - k.r * 0.3, k.y + bob - k.r * 0.7, sz / 16, sz / 16, 0, packColor(0xeafff7, a));
        }
      }
    }
    B.end();
  }
}

// ---------------------------------------------------------------------------
/** ネムの星のかけら弾（光の粒より上、ネムの下）：ラベンダーの光（加算）＋白い 4 点のきらめき。会心は桃色 */
export class ShardView {
  constructor(T, layer) {
    this.T = T;
    this.batch = new SpriteBatch(layer, 'add', 'shards');
  }
  sync(game) {
    const T = this.T, B = this.batch;
    B.begin();
    const cam = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
    const cTail = packColor(C_LAV, 0.5), cTailC = packColor(C_PINK, 0.55);
    const cGlow = packColor(C_VIO, 0.45), cGlowC = packColor(C_PINK, 0.55);
    const cStar = packColor(0xffffff, 1), cStarC = packColor(0xffe6f3, 1);
    for (const b of game.bullets) {
      if (b.dead) continue;
      if (Math.abs(b.x - cam.x) > hw || Math.abs(b.y - cam.y) > hh) continue;
      const tx = -b.vx * 0.035, ty = -b.vy * 0.035, len = Math.hypot(tx, ty);
      if (len > 0.5) B.putA(T.white, b.x, b.y, 0, 0.5, len / 8, 2 / 8, Math.atan2(ty, tx), b.crit ? cTailC : cTail);
      const g = (b.r * (b.crit ? 5 : 3.8)) / 32;
      B.put(T.glow, b.x, b.y, g, g, 0, b.crit ? cGlowC : cGlow);
      const s = (b.r * (b.crit ? 1.5 : 1.15)) / 8;
      B.put(T.shard, b.x, b.y, s, s, b.spin + b.age * 9, b.crit ? cStarC : cStar);
    }
    B.end();
  }
}

// ---------------------------------------------------------------------------
// ネム：本体スプライト＋アクセサリ（頭・手・腰のアンカー）。衣装はスプライト一式の差し替え。
const BASE_H = 58;       // characters.js の drawNemu と同じ（× scale）
export const NEMU_ANCHORS = { head: { x: 0, y: -0.86 }, hand: { x: -0.02, y: -0.58 }, waist: { x: 0, y: -0.36 } }; // 本体の高さに対する比、足元が原点

export class NemuView {
  constructor(T, layer) {
    this.T = T;
    this.root = new PIXI.Container({ label: 'nemu' });       // 足元（揺れ・震えを含む）
    this.glow = new PIXI.Sprite(T.awakeGlow);                   // 凛とした瞬間の後光（回転しない）
    this.glow.visible = false;
    // 読みやすさの後ろ光：暗い影（周りの演出・地面の光から切り離す）＋淡いラベンダーの縁の光（同じ合成で 1 回の描画にまとまる）
    this.shade = new PIXI.Sprite(T.glow); this.shade.anchor.set(0.5); this.shade.tint = 0x0d0a1e;
    this.backlight = new PIXI.Sprite(T.glow); this.backlight.anchor.set(0.5); this.backlight.tint = 0xcbb8f0;
    this.body = new PIXI.Container({ label: 'nemuBody' });     // 回転と左右・伸び縮み
    this.sprite = new PIXI.Sprite();
    this.body.addChild(this.sprite);
    this.anchors = {};
    for (const k of Object.keys(NEMU_ANCHORS)) {
      const a = new PIXI.Container({ label: 'anchor-' + k });
      this.anchors[k] = a;
      this.body.addChild(a);
    }
    this.root.addChild(this.shade, this.backlight, this.glow, this.body);
    layer.addChild(this.root);
    this.set = null;
    this.H = BASE_H * 1.25;
    this.feet = 21 * 1.25;
  }

  /**
   * 衣装（スプライト一式）を差し替える。
   * spriteSet: { idle: Texture, run?: Texture, dash?: Texture, hurt?: Texture, footY?: 0.98, scale?: 1.25, feet?: 足元までの距離,
   *              anchors?: { head: {x, y}, hand: {x, y}, waist: {x, y} } }（anchors は本体の高さに対する比、足元が原点）
   */
  setOutfit(spriteSet) {
    this.set = spriteSet;
    this.H = BASE_H * (spriteSet.scale ?? 1.25);
    this.feet = spriteSet.feet ?? 21 * (spriteSet.scale ?? 1.25); // 当たり判定の中心から足元まで
    const A = { ...NEMU_ANCHORS, ...(spriteSet.anchors || {}) };
    for (const [k, c] of Object.entries(this.anchors)) { const a = A[k] || { x: 0, y: 0 }; c.x = a.x * this.H; c.y = a.y * this.H; }
    this.sprite.anchor.set(0.5, spriteSet.footY ?? 0.98);
  }

  /**
   * アンカー（'head' | 'hand' | 'waist'）にアクセサリを付ける／外す（texture = null）。
   * opts: {x, y（アンカーからのずれ、論理 px）, scale, rotation, anchorX, anchorY, tint}
   */
  setAccessory(anchor, texture, opts = {}) {
    const a = this.anchors[anchor];
    if (!a) return null;
    a.removeChildren().forEach((c) => c.destroy());
    if (!texture) return null;
    const s = new PIXI.Sprite(texture);
    s.anchor.set(opts.anchorX ?? 0.5, opts.anchorY ?? 0.5);
    s.x = opts.x ?? 0; s.y = opts.y ?? 0;
    s.scale.set(opts.scale ?? 1);
    s.rotation = opts.rotation ?? 0;
    if (opts.tint != null) s.tint = opts.tint;
    a.addChild(s);
    return s;
  }

  /** characters.js の drawNemu と同じ動き（idle: 呼吸 / run: 弾み / dash: run を横に伸ばす / hurt: idle＋震え） */
  sync(p, game) {
    const set = this.set;
    const t = game.realTime || 0;
    let state = 'idle';
    if (p.dashing) state = 'dash';
    else if (p.hurtTimer > 0) state = 'hurt';
    else if (p.moving) state = 'run';
    const visible = !!set && game.state !== 'title';
    this.root.visible = visible;
    if (!visible) return;
    const tex = set[state] || (state === 'dash' && set.run) || set.idle;
    if (this.sprite.texture !== tex) this.sprite.texture = tex;
    const H = this.H;
    let bob = 0, sx = 1, sy = 1, rot = 0, shake = 0;
    if (state === 'idle') { sy = 1 + Math.sin(t * 2.2) * 0.02; sx = 2 - sy; }
    else if (state === 'run') { bob = -Math.abs(Math.sin(t * 12)) * 3 * (H / (BASE_H)); rot = Math.sin(t * 12) * 0.05; }
    else if (state === 'dash') { sx = 1.12; sy = 0.92; }
    else if (state === 'hurt') { shake = Math.sin(t * 60) * 1.5 * (H / BASE_H); rot = -0.12; }
    const k = H / tex.height;
    this.sprite.scale.set(k);
    this.root.x = p.x + shake;
    this.root.y = p.y + this.feet + bob;
    this.body.rotation = rot;
    // 走りの絵（run/dash で共用）は元画像が左向きなので反転して使う
    const dir = (p.facing || 1) * ((tex === set.run) ? -1 : 1);
    this.body.scale.set(dir * sx, sy);
    this.root.alpha = p.invuln > 0 && !p.dashing ? (Math.floor(t * 18) % 2 ? 0.35 : 0.9) : 1;
    const low = p.light / p.maxLight < 0.3;
    this.sprite.tint = low ? 0xd9d3e2 : 0xffffff;
    const mk = game.fx?.musouK ? game.fx.musouK() : 0;
    this.shade.y = this.backlight.y = -H * 0.48;
    this.shade.scale.set((H * 1.5) / 64, (H * 1.7) / 64);
    this.shade.alpha = 0.3 + 0.35 * mk;
    this.backlight.scale.set((H * 0.95) / 64, (H * 1.15) / 64);
    this.backlight.alpha = (0.2 + 0.12 * mk) * (low ? 0.6 : 1);
    const awake = p.awakeTimer > 0;
    this.glow.visible = awake;
    if (awake) { this.glow.x = 0; this.glow.y = -H * 0.5; this.glow.scale.set((H * 1.4) / 64); }
  }
}

/** スプライト画像が読めなかったとき：ベクターのちびネムを焼いて衣装にする */
export function vectorNemuSet() {
  const mk = (state) => {
    const c = document.createElement('canvas');
    const k = 3;
    c.width = 90 * k; c.height = 100 * k;
    const g = c.getContext('2d');
    g.scale(k, k);
    // 体の中心 = 足元 - 21。足元を y=98 に
    try { drawNemuVector(g, 45, 98 - 21, { state, t: 0, facing: 1 }); } catch { /* noop */ }
    return new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: c, resolution: k }) });
  };
  return { idle: mk('idle'), run: mk('run'), footY: 0.98, scale: 100 / 58, feet: 21 };
}

// ---------------------------------------------------------------------------
/** ネムの足元の光と、突進の残像・爆発の輪・流れ星（weapons.js の状態から）。
 *  すべてネムの攻撃の色（ラベンダー・白・桃）の加算の光：残像＝ラベンダーの帯、爆発＝柔らかいラベンダーの輪、
 *  流れ星（チェイン）＝ぎざぎざの白〜すみれの稲妻 */
export class PlayerFxView {
  constructor(T, layer) {
    this.T = T;
    this.batch = new SpriteBatch(layer, 'add', 'playerFx');
  }
  sync(game) {
    const T = this.T, B = this.batch, p = game.player;
    B.begin();
    if (game.state === 'title') { B.end(); return; }
    B.put(T.footGlow, p.x, p.y + 16, 1, 1, 0, packColor(0xffffff, 0.75));
    const w = p.w;
    if (w) {
      const s = p.stats, t = game.realTime || 0;
      // 残像の帯
      for (const tr of w.trails) {
        const a = Math.max(0, Math.min(1, tr.life / tr.max));
        seg(B, T, tr.x1, tr.y1, tr.x2, tr.y2, Math.max(s.dashWidth, TRAIL_MIN_W) * 0.7, C_LAV, 0.2 * a, true);
        seg(B, T, tr.x1, tr.y1, tr.x2, tr.y2, 2, C_WHITE, 0.5 * a, false);
        const dx = tr.x2 - tr.x1, dy = tr.y2 - tr.y1, l = Math.hypot(dx, dy) || 1;
        for (let i = 0; i < 7; i++) {
          const k = (i + 0.5) / 7;
          const tw = 1.2 + Math.sin(t * 8 + i * 2.3) * 0.9;
          const off = Math.sin(i * 12.9898) * s.dashWidth * 0.25;
          const sz = (tw * 7) / 64;
          B.put(T.sparkle, tr.x1 + dx * k - (dy / l) * off, tr.y1 + dy * k + (dx / l) * off, sz, sz, 0, packColor(i % 2 ? C_PINK : C_WHITE, 0.8 * a));
        }
      }
      // 爆発の輪（柔らかいラベンダーの輪＋細い芯）
      for (const r of w.rings) {
        const k = 1 - r.life / r.max;
        const rad = r.r * (0.4 + 0.6 * k), lw = 2 + 4 * (1 - k);
        const rgb = r.color === GOLD_RING ? C_LAV : (r._rgb ?? (r._rgb = r.color.split(',').reduce((acc, v) => (acc << 8) | (+v & 255), 0)));
        B.put(T.softRing, r.x, r.y, (rad * 1.08) / 60, (rad * 1.08) / 60, 0, packColor(rgb, 0.55 * (1 - k)));
        B.put(T.ring(lw / rad), r.x, r.y, rad / 64, rad / 64, 0, packColor(C_WHITE, 0.5 * (1 - k)));
      }
      // 流れ星（チェイン）：ぎざぎざの稲妻。すみれの光＋白い芯
      for (const b of w.bolts) {
        const a = Math.max(0, Math.min(1, b.life / b.max));
        const dx = b.x2 - b.x1, dy = b.y2 - b.y1, l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l;
        const N = 7, amp = Math.min(11, 4 + l * 0.06);
        let px = b.x1, py = b.y1;
        for (let i = 1; i <= N; i++) {
          let qx = b.x2, qy = b.y2;
          if (i < N) {
            const k = i / N, o = (i % 2 ? 1 : -1) * amp * (0.3 + 0.7 * Math.abs(Math.sin(b.seed * 1.7 + i * 7.1)));
            qx = b.x1 + dx * k + nx * o; qy = b.y1 + dy * k + ny * o;
          }
          seg(B, T, px, py, qx, qy, 7, C_VIO, 0.4 * a, false);
          seg(B, T, px, py, qx, qy, 2.2, 0xffffff, 0.95 * a, false);
          px = qx; py = qy;
        }
        const rr = (10 * a + 8) / 64;
        B.put(T.sparkle, b.x2, b.y2, rr * 2, rr * 2, 0, packColor(0xe6dcff, a));
      }
    }
    B.end();
  }
}

/** 周回するモフ（ネムの手前） */
export class OrbitalView {
  constructor(T, layer) {
    this.T = T;
    this.glow = new SpriteBatch(layer, 'add', 'orbitalGlow');
    this.batch = new SpriteBatch(layer, 'normal', 'orbitals');
  }
  sync(game) {
    const B = this.batch, G = this.glow, p = game.player;
    B.begin(); G.begin();
    const n = Math.floor(p.stats?.orbitals || 0);
    if (n > 0 && p.w && game.state !== 'title') {
      const R = orbitRadius(n);
      for (let i = 0; i < n; i++) {
        const a = p.w.orbitAngle + (i / n) * TAU;
        const t = (game.realTime || 0) + i;
        const x = p.x + Math.cos(a) * R, y = p.y + Math.sin(a) * R + Math.sin(t * 2.6 + 1) * 0.3;
        G.put(this.T.glow, x, y, 44 / 64, 44 / 64, 0, packColor(C_LAV, 0.35));
        B.put(this.T.mofu, x, y, 1, 1, Math.sin(t * 2.6) * 0.06);
      }
    }
    B.end(); G.end();
  }
}
