// 起動時に既存の Canvas 2D の絵（悪夢・星のかけら・モフ・光の粒など）をアトラスへ焼き込む。
// 絵そのものは各モジュール（enemies.js の ENEMY_ART、pickups.js、characters.js）が持つ。ここは「どの姿を何枚焼くか」。
// 焼き込み倍率 S は画面の実画素に合わせる（論理 1px が画面で何画素か → 2〜3 倍）。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { Atlas } from './atlas.js';
import { ENEMY_ART as ART } from '../enemies.js';
import { PICKUP_TIERS, drawXpSparkle, drawHealArt } from '../pickups.js';
import { drawMofu } from '../characters.js';

const TAU = Math.PI * 2;

// ---- 焼き込みの段数（アニメーションの細かさ） ------------------------------------
export const SHEEP_V = 3, SHEEP_F = 6;   // 毛の向き違い × 足踏み
export const EYE_DIRS = 16;              // 目玉雲の瞳の向き
export const WEEP_F = 8;                 // 泣き星の涙の落ち方
export const FUR_F = 6;                  // 毛玉のもしゃもしゃ
export const CLOCK_BELL_F = 4;           // 目覚ましのベルの揺れ
export const RING_RHO = [0.03, 0.06, 0.12, 0.24, 0.45];
export const RING_R = 64;
export const HEAL_F = 8;

/** 白い放射グラデ（fx の glowSprite と同じ段） */
function paintGlow(g, R) {
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(-R, -R, R * 2, R * 2);
}

function starShape(g, r, points, inner, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU;
    const rr = i % 2 === 0 ? r : r * inner;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
}

/** 焼き込み倍率：論理 1px あたりの画面画素（renderer の解像度 × 表示の縮小率）から 2〜3 */
export function bakeScale(resolution, viewScale) {
  return Math.max(2, Math.min(3, Math.ceil(resolution * viewScale - 0.15)));
}

export class Textures {
  constructor(S) {
    this.S = S;
    this.atlas = new Atlas(S, 'main');
    this.E = {};
    this.t0 = performance.now();
    this.bakeAll();
    this.atlas.flush();
    this.bakeMs = +(performance.now() - this.t0).toFixed(1);
  }

  get(key) { return this.atlas.get(key); }

  bakeAll() {
    const A = this.atlas;
    // ---- 汎用の形（白で焼いて色は tint） ----
    this.white = A.bake('white', 8, 8, 0.5, 0.5, (g) => { g.fillStyle = '#fff'; g.fillRect(-4, -4, 8, 8); });
    this.disc = A.bake('disc', 64, 64, 0.5, 0.5, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 31.5, 0, TAU); g.fill(); });
    this.discS = A.bake('discS', 8, 8, 0.5, 0.5, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 3.8, 0, TAU); g.fill(); });
    // 箱は線の太さの分も取る（以前は太い輪が箱で切られて八角形に見えた）
    this.rings = RING_RHO.map((rho) => A.bake('ring' + rho, RING_R * 2 + rho * RING_R + 4, RING_R * 2 + rho * RING_R + 4, 0.5, 0.5, (g) => {
      g.strokeStyle = '#fff'; g.lineWidth = rho * RING_R;
      g.beginPath(); g.arc(0, 0, RING_R, 0, TAU); g.stroke();
    }));
    this.glow = A.bake('glow', 64, 64, 0.5, 0.5, (g) => paintGlow(g, 32));
    this.star = A.bake('star', 64, 64, 0.5, 0.5, (g) => {
      g.save(); g.scale(0.5, 0.5); paintGlow(g, 32); g.restore();
      g.fillStyle = '#fff'; g.globalAlpha = 0.9; starShape(g, 30, 4, 4 / 30, -Math.PI / 2); g.fill();
      g.globalAlpha = 1; g.beginPath(); g.arc(0, 0, 3.5, 0, TAU); g.fill();
    });
    this.petal = A.bake('petal', 32, 32, 0.5, 0.5, (g) => {
      const s = 14; g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(0, -s); g.quadraticCurveTo(s * 0.9, -s * 0.2, 0, s); g.quadraticCurveTo(-s * 0.9, -s * 0.2, 0, -s); g.fill();
    });
    this.feather = A.bake('feather', 64, 32, 0.5, 0.5, (g) => {
      const s = 16; g.fillStyle = '#fff';
      g.beginPath(); g.ellipse(0, 0, s * 1.6, s * 0.55, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(203,184,240,0.6)'; g.lineWidth = 0.6 * s / 4;
      g.beginPath(); g.moveTo(-s * 1.8, 0); g.lineTo(s * 1.4, 0); g.stroke();
    });
    // 流れ星の尾（右端が頭、左へ消える）
    this.streak = A.bake('streak', 128, 8, 1, 0.5, (g) => {
      const gr = g.createLinearGradient(-128, 0, 0, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
      g.fillStyle = gr; g.fillRect(-128, -4, 128, 8);
    });
    // 突進の帯（細い尾 → 太い先端 → 丸い先）。長さ 256、半幅 32
    this.lens = A.bake('lens', 262, 66, 0, 0.5, (g) => {
      const L = 256, w = 32, steps = 24;
      g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(0, 0);
      const prof = (s) => w * Math.pow(s, 0.7) * (s > 0.85 ? Math.sqrt(1 - (s - 0.85) / 0.15 * 0.6) : 1);
      for (let i = 1; i <= steps; i++) { const s = i / steps; g.lineTo(L * s, prof(s)); }
      g.lineTo(L + w * 0.18, 0);
      for (let i = steps; i >= 1; i--) { const s = i / steps; g.lineTo(L * s, -prof(s)); }
      g.closePath(); g.fill();
    });
    // ---- 演出用の焼き込み（加算で重ねて「にじむ光」を作る。実行時のぼかしフィルタは使わない） ----
    // くっきりした星のきらめき：細く長い 4 本の光芒＋短い斜めの光芒＋柔らかい芯
    this.sparkle = A.bake('sparkle', 64, 64, 0.5, 0.5, (g) => {
      g.save(); g.scale(0.42, 0.42); paintGlow(g, 32); g.restore();
      const ray = (ang, len, w, a) => {
        g.save(); g.rotate(ang);
        const gr = g.createLinearGradient(0, 0, len, 0);
        gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(0.35, `rgba(255,255,255,${a * 0.55})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.closePath(); g.fill();
        g.restore();
      };
      for (let i = 0; i < 4; i++) ray(i * Math.PI / 2 - Math.PI / 2, 31, 2.1, 1);
      for (let i = 0; i < 4; i++) ray(i * Math.PI / 2 - Math.PI / 4, 13, 1.3, 0.6);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 2.6, 0, TAU); g.fill();
    });
    // 突進の帯の柔らかい光（lens と同じ形で、幅方向にふわっと消える）。柔らかいので小さく焼く：長さ 128、半幅 16
    this.lensSoft = A.bake('lensSoft', 131, 33, 0, 0.5, (g) => {
      const L = 128, w = 16, step = 1;
      const prof = (s) => w * Math.pow(Math.max(0, s), 0.7) * (s > 0.85 ? Math.sqrt(Math.max(0, 1 - (s - 0.85) / 0.15 * 0.6)) : 1);
      for (let x = 0; x < L + 4; x += step) {
        const hw = Math.max(0.5, prof(Math.min(1, x / L)));
        const gr = g.createLinearGradient(0, -hw, 0, hw);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.45)');
        gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x, -hw, step + 0.3, hw * 2);
      }
    });
    // 衝撃波の柔らかい輪（半径 60 の外周に光の帯。芯は細く明るく、内外へにじむ）。柔らかいので小さく焼いて拡大
    this.softRing = A.bake('softRing', 128, 128, 0.5, 0.5, (g) => {
      const R = 64;
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.62, 'rgba(255,255,255,0)');
      gr.addColorStop(0.8, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.9, 'rgba(255,255,255,0.6)');
      gr.addColorStop(0.935, 'rgba(255,255,255,1)'); gr.addColorStop(0.96, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2);
    });
    // 暗闇を切り抜く光の形（中心は不透明、ふちは柔らかく）
    this.cut = A.bake('cut', 128, 128, 0.5, 0.5, (g) => {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.92)');
      gr.addColorStop(0.78, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
    });
    // 闇の中の悪夢の目（桃紅の光＋淡い芯）
    this.eye = A.bake('eye', 24, 24, 0.5, 0.5, (g) => {
      g.save(); g.globalAlpha = 0.85; g.scale(0.375, 0.375);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
      gr.addColorStop(0, 'rgba(255,107,138,1)'); gr.addColorStop(0.18, 'rgba(255,107,138,0.75)');
      gr.addColorStop(0.45, 'rgba(255,107,138,0.22)'); gr.addColorStop(1, 'rgba(255,107,138,0)');
      g.fillStyle = gr; g.fillRect(-32, -32, 64, 64); g.restore();
      g.fillStyle = '#ffd3dc'; g.beginPath(); g.ellipse(0, 0, 2.3, 2.6, 0, 0, TAU); g.fill();
    });
    // ネムの星明かりの色かぶせ（加算）
    this.tint = A.bake('tint', 128, 128, 0.5, 0.5, (g) => {
      const gr = g.createRadialGradient(0, -1.5, 0, 0, 0, 64);
      gr.addColorStop(0, 'rgba(255,246,230,0.13)'); gr.addColorStop(0.45, 'rgba(203,184,240,0.07)'); gr.addColorStop(1, 'rgba(160,150,240,0)');
      g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
    });
    // 足元の柔らかい星明かり（player.draw と同じ）
    this.footGlow = A.bake('footGlow', 80, 30, 0.5, 0.5, (g) => {
      g.save(); g.scale(1, 15 / 40);
      const gr = g.createRadialGradient(0, 0, 2 * 1, 0, 0, 40);
      gr.addColorStop(0, 'rgba(255,246,216,0.42)'); gr.addColorStop(0.5, 'rgba(203,184,240,0.18)'); gr.addColorStop(1, 'rgba(203,184,240,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 40, 0, TAU); g.fill(); g.restore();
    });
    this.awakeGlow = A.bake('awakeGlow', 64, 64, 0.5, 0.5, (g) => {
      const gr = g.createRadialGradient(0, 0, 32 * 2 / 40.6, 0, 0, 32);
      gr.addColorStop(0, 'rgba(255,246,216,0.45)'); gr.addColorStop(1, 'rgba(255,246,216,0)');
      g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
    });
    // 星のかけら弾（4 点の星、s=8）
    this.shard = A.bake('shard', 24, 24, 0.5, 0.5, (g) => {
      const s = 8; g.fillStyle = '#fff';
      g.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; const rad = i % 2 ? s * 0.38 : s * 1.35; g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); }
      g.closePath(); g.fill();
    });

    this.bakePickups();
    this.bakeMofu();
    this.bakeEnemies();
    this.bakeGround();
  }

  // ---- 星のかけら・回復 ------------------------------------------------------------
  bakePickups() {
    const A = this.atlas;
    this.xp = PICKUP_TIERS.map((t, i) => {
      const S = t.size * 6;
      return A.bake('xp' + i, S, S, 0.5, 0.5, (g) => drawXpSparkle(g, i));
    });
    // 宝石のきらり（細いひし形の光、ゆっくり瞬く）
    this.gemGlint = A.bake('gemGlint', 32, 32, 0.5, 0.5, (g) => {
      g.save(); g.scale(0.3, 0.3); paintGlow(g, 32); g.restore();
      g.fillStyle = '#fff';
      g.beginPath(); g.moveTo(0, -15); g.lineTo(2.2, 0); g.lineTo(0, 15); g.lineTo(-2.2, 0); g.closePath(); g.fill();
    });
    this.heal = [[], []];
    for (let v = 0; v < 2; v++) {
      const n = v === 0 ? HEAL_F : 1;
      for (let f = 0; f < n; f++) {
        this.heal[v][f] = A.bake(`heal${v}_${f}`, 64, 64, 0.5, 0.5, (g) => drawHealArt(g, 0, 0, v, (f / HEAL_F) * TAU));
      }
    }
  }

  bakeMofu() {
    // 周回するモフ（size 22）。揺れは回転で付ける
    this.mofu = this.atlas.bake('mofu', 30, 34, 0.5, 0.5, (g) => drawMofu(g, 0, 0, 22, 0, {}));
  }

  // ---- 悪夢 --------------------------------------------------------------------------
  bakeEnemies() {
    const A = this.atlas, E = this.E, INK = ART.INK;
    const box = (r, k, pad = 3) => 2 * (r * k + pad);
    // ひつじ・こひつじ：毛の向き SHEEP_V × 足踏み SHEEP_F（上下の揺れは焼き込みから外す）
    for (const [type, r] of [['sheep', ART.DEFS.sheep.r], ['lamb', ART.DEFS.lamb.r]]) {
      const frames = [];
      const B = box(r, 1.3);
      for (let v = 0; v < SHEEP_V; v++) {
        frames[v] = [];
        const seed = (v + 0.5) / SHEEP_V;
        for (let f = 0; f < SHEEP_F; f++) {
          const t = ((f / SHEEP_F) * TAU - seed * 5) / 10;
          const e = { type, r, x: 0, y: -Math.sin(t * 5 + seed * 9) * 1.5, t, seed, face: 1 };
          frames[v][f] = A.bake(`${type}_${v}_${f}`, B, B, 0.5, 0.5, (g) => ART.drawSheep(g, e, INK));
        }
      }
      E[type] = { r, frames };
    }
    // 目玉雲：瞳の向き EYE_DIRS ＋ まばたき
    {
      const r = ART.DEFS.eyecloud.r, B = box(r, 1.7);
      const open = [];
      for (let k = 0; k < EYE_DIRS; k++) {
        const a = (k / EYE_DIRS) * TAU, t = 1;
        const e = { type: 'eyecloud', r, x: 0, y: -Math.sin(t * 6) * 2, t, seed: 0 };
        const game = { player: { x: Math.cos(a) * 1e5, y: Math.sin(a) * 1e5 } };
        open[k] = A.bake('eyecloud_' + k, B, B, 0.5, 0.5, (g) => ART.drawEyeCloud(g, e, INK, game));
      }
      const t = 0.05;
      const e = { type: 'eyecloud', r, x: 0, y: -Math.sin(t * 6) * 2, t, seed: 0 };
      const blink = A.bake('eyecloud_blink', B, B, 0.5, 0.5, (g) => ART.drawEyeCloud(g, e, INK, { player: { x: 1, y: 0 } }));
      E.eyecloud = { r, open, blink };
    }
    // 三日月：ふつう／怒り（向きはスプライトの回転）
    {
      const r = ART.DEFS.crescent.r, B = box(r, 1.3);
      const mk = (state) => A.bake('crescent_' + state, B, B, 0.5, 0.5, (g) => ART.drawCrescent(g, { r, x: 0, y: 0, rot: 0, state }, INK));
      E.crescent = { r, calm: mk('move'), angry: mk('aim') };
    }
    // 泣き星：ふつう／狙い × 涙の位置 WEEP_F（傾きと揺れは焼き込みから外す）
    {
      const r = ART.DEFS.weepstar.r, B = box(r, 1.35);
      const mk = (state, f) => {
        const tk = f / WEEP_F;
        const t = (tk + 1e-4) / 1.3, seed = -0.3 * t;
        const e = { type: 'weepstar', r, x: 0, y: -Math.sin(t * 3 + seed * 9) * 2, t, seed, state };
        return A.bake(`weepstar_${state}_${f}`, B, B, 0.5, 0.5, (g) => ART.drawWeepstar(g, e, INK));
      };
      E.weepstar = { r, calm: [], aim: [] };
      for (let f = 0; f < WEEP_F; f++) { E.weepstar.calm[f] = mk('move', f); E.weepstar.aim[f] = mk('aim', f); }
    }
    // 目覚まし時計：ふつう ＋ 鳴っている（ベルの揺れ CLOCK_BELL_F）。針はスプライト
    {
      const r = ART.DEFS.clock.r, B = box(r, 1.4);
      const calm = A.bake('clock_calm', B, B, 0.5, 0.5, (g) => ART.drawClock(g, { r, x: 0, y: 0, t: 0, state: 'move' }, INK, { hands: false }));
      const ring = [];
      for (let f = 0; f < CLOCK_BELL_F; f++) {
        // sin(t*60) = sin(f/F*TAU)、横揺れ sin(t*70) はスプライトの位置で付けるので打ち消す
        const t = (f / CLOCK_BELL_F) * TAU / 60;
        const e = { r, x: -Math.sin(t * 70) * 1.5, y: 0, t, state: 'ring' };
        ring[f] = A.bake('clock_ring' + f, B, B, 0.5, 0.5, (g) => ART.drawClock(g, e, INK, { hands: false }));
      }
      E.clock = { r, calm, ring };
    }
    // 毛玉（3 段階の大きさ）× もしゃもしゃ FUR_F（跳ねは位置と縦の縮みで付ける）
    {
      E.furball = { tiers: [] };
      ART.FUR_TIERS.forEach((ft, tier) => {
        const r = ft.r, B = box(r, 1.3);
        const frames = [];
        for (let f = 0; f < FUR_F; f++) {
          const phi = (f / FUR_F) * TAU;
          const t = phi / (3 - 250 / 7), seed = -5 * t / 7; // hop = 0、揺れの位相 = phi
          frames[f] = A.bake(`fur${tier}_${f}`, B, B, 0.5, 0.5, (g) => ART.drawFurball(g, { r, x: 0, y: 0, t, seed, face: 1 }, INK));
        }
        E.furball.tiers[tier] = { r, frames };
      });
    }
    // 危険の縁取り（n: 普通 / e: 大きい悪夢 / f: 被弾の閃き / w: 遠い雑魚の細いワイン色）と敵弾
    this.rims = new Map();
    const rimTypes = [['sheep', ART.DEFS.sheep.r], ['lamb', ART.DEFS.lamb.r], ['eyecloud', ART.DEFS.eyecloud.r], ['crescent', ART.DEFS.crescent.r],
      ['weepstar', ART.DEFS.weepstar.r], ['clock', ART.DEFS.clock.r], ...ART.FUR_TIERS.map((f) => ['furball', f.r])];
    for (const [type, r] of rimTypes) {
      const ext = ART.rimExtent(type, r);
      for (const kind of ['n', 'e', 'f', 'w']) {
        this.rims.set(type + '|' + r + '|' + kind, A.bake(`rim_${type}_${r}_${kind}`, ext * 2, ext * 2, 0.5, 0.5, (g) => ART.paintRim(g, type, r, kind)));
      }
    }
    this.bullets = new Map();
    for (let r = 5; r <= 12; r++) {
      const { spike, tail } = ART.bulletExtent(r);
      const front = spike * 1.08 + 3, back = tail + 3, h = spike * 2 + 6;
      const w = front + back;
      // 錨 = 弾の中心（とげとげの体の中心）
      this.bullets.set(r, A.bake('ebullet' + r, w, h, back / w, 0.5, (g) => ART.paintBullet(g, r)));
    }
    // 敵弾の下に敷く暗い後光（明るい演出の上でも、暗い空の上でも弾の輪郭が浮く）。半径 32
    this.dangerHalo = A.bake('dangerHalo', 64, 64, 0.5, 0.5, (g) => {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
      gr.addColorStop(0, 'rgba(20,4,14,0.95)'); gr.addColorStop(0.5, 'rgba(20,4,14,0.7)');
      gr.addColorStop(0.8, 'rgba(20,4,14,0.25)'); gr.addColorStop(1, 'rgba(20,4,14,0)');
      g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
    });
    // 敵弾の脈打つ輪（紅＋暗い縁）。半径 28
    this.dangerPing = A.bake('dangerPing', 66, 66, 0.5, 0.5, (g) => {
      g.beginPath(); g.arc(0, 0, 28, 0, TAU);
      g.strokeStyle = ART.DANGER_INK; g.lineWidth = 6; g.globalAlpha = 0.7; g.stroke();
      g.strokeStyle = ART.DANGER; g.lineWidth = 2.6; g.globalAlpha = 1; g.stroke();
    });
  }

  rim(type, r, kind) { return this.rims.get(type + '|' + r + '|' + kind); }
  bullet(r) { return this.bullets.get(Math.max(5, Math.min(12, Math.round(r)))); }
  ring(rho) {
    let best = 0, bd = 1e9;
    for (let i = 0; i < RING_RHO.length; i++) { const d = Math.abs(Math.log(rho / RING_RHO[i])); if (d < bd) { bd = d; best = i; } }
    return this.rings[best];
  }

  // ---- 夢の地面の小物（星の花・欠けた月・眠る生きもの・ちり） -------------------------
  bakeGround() {
    const A = this.atlas;
    this.flowerBase = new Map();
    this.flowerStar = new Map();
    for (const col of ['#fff6d8', '#bfe3ff', '#cbb8f0', '#f5b5c8', '#fbf7ff']) {
      // r=5.5 で焼いて縮める
      const r = 5.5;
      this.flowerBase.set(col, A.bake('fb' + col, r * 6, r * 6, 0.5, 0.5, (g) => {
        g.globalAlpha = 0.25; g.save(); g.scale(r * 3 / 32, r * 3 / 32); paintGlowColor(g, 32, col); g.restore();
        g.globalAlpha = 0.5; g.fillStyle = '#5b6fa8';
        g.beginPath(); g.ellipse(-r * 0.9, r * 0.9, r * 0.8, r * 0.3, -0.6, 0, TAU); g.ellipse(r * 0.9, r * 1.0, r * 0.8, r * 0.3, 0.6, 0, TAU); g.fill();
      }));
      this.flowerStar.set(col, A.bake('fs' + col, r * 2.4, r * 2.4, 0.5, 0.5, (g) => {
        g.globalAlpha = 0.85; g.fillStyle = col; starShape(g, r, 5, 0.55); g.fill();
        g.fillStyle = '#fffdf3'; g.beginPath(); g.arc(0, 0, r * 0.28, 0, TAU); g.fill();
      }));
    }
    // 欠けた月のかけら（r=16 で焼く）
    this.groundMoon = A.bake('gmoon', 16 * 6, 16 * 6, 0.5, 0.5, (g) => {
      const r = 16;
      g.globalAlpha = 0.35; g.save(); g.scale(r * 3 / 32, r * 3 / 32); paintGlowColor(g, 32, '#fff1c4'); g.restore();
      g.globalAlpha = 0.85; g.fillStyle = '#fff3cf';
      g.beginPath(); g.arc(0, 0, r, Math.PI * 0.5, Math.PI * 1.5, false); g.arc(r * 0.35, 0, r * 0.82, Math.PI * 1.5, Math.PI * 0.5, true); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(200,180,140,0.6)'; g.lineWidth = 0.8 * r / 12;
      g.beginPath(); g.moveTo(-r * 0.7, -r * 0.2); g.lineTo(-r * 0.45, 0.05 * r); g.lineTo(-r * 0.6, r * 0.3); g.stroke();
    });
    this.critters = [];
    for (let kind = 0; kind < 3; kind++) for (let flip = 0; flip < 2; flip++) {
      this.critters[kind * 2 + flip] = A.bake(`critter${kind}_${flip}`, 64, 64, 0.5, 0.5, (g) => paintCritter(g, 1.3, kind, !!flip));
    }
    // 眠る月（遠景、r=48 で焼く）
    this.moon = A.bake('moon', 100, 100, 0.5, 0.5, (g) => paintMoon(g, 48));
  }
}

/** 色付きの放射グラデ（fx の glowSprite(color) と同じ：白の段に色を乗せたもの） */
function paintGlowColor(g, R, color) {
  const n = parseInt(color.slice(1), 16), rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.18, `rgba(${rgb},0.75)`);
  gr.addColorStop(0.45, `rgba(${rgb},0.22)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(-R, -R, R * 2, R * 2);
}

function paintCritter(g, s, kind, flip) {
  const FONT = "'M PLUS Rounded 1c','Hiragino Maru Gothic ProN','Arial Rounded MT Bold','Nunito','Yu Gothic',sans-serif";
  g.save();
  g.scale(flip ? -s : s, s);
  g.fillStyle = 'rgba(30,24,60,0.75)';
  g.strokeStyle = 'rgba(30,24,60,0.75)';
  if (kind === 0) {
    g.beginPath(); g.ellipse(0, 0, 13, 9, 0, 0, TAU); g.fill();
    g.beginPath(); g.arc(9, -3, 6, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(6, -7); g.lineTo(7, -13); g.lineTo(10, -8); g.moveTo(10, -8); g.lineTo(13, -12); g.lineTo(14, -5); g.fill();
    g.lineWidth = 3.5; g.lineCap = 'round';
    g.beginPath(); g.arc(0, 2, 12, 0.3, 2.4); g.stroke();
  } else if (kind === 1) {
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.beginPath(); g.arc(Math.cos(a) * 7, Math.sin(a) * 5, 6, 0, TAU); g.fill(); }
    g.beginPath(); g.ellipse(12, 1, 5, 4, 0.2, 0, TAU); g.fill();
  } else {
    g.beginPath(); g.ellipse(0, 0, 11, 8, 0, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(6, -8, 3, 8, 0.9, 0, TAU); g.ellipse(2, -9, 3, 8, 0.5, 0, TAU); g.fill();
  }
  g.scale(flip ? -1 : 1, 1);
  g.fillStyle = 'rgba(203,184,240,0.55)';
  g.font = `bold 8px ${FONT}`; g.fillText('z', 10, -16);
  g.font = `bold 6px ${FONT}`; g.fillText('z', 17, -22);
  g.restore();
}

function paintMoon(ctx, r) {
  const gr = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
  gr.addColorStop(0, '#fffbea'); gr.addColorStop(0.7, '#f6ecd0'); gr.addColorStop(1, '#e6d8be');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(205,190,170,0.35)';
  ctx.beginPath(); ctx.arc(r * 0.35, r * 0.35, r * 0.16, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(-r * 0.45, r * 0.42, r * 0.09, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.3, r * 0.07, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(140,115,120,0.75)'; ctx.lineWidth = Math.max(1.2, r * 0.05); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.08, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(r * 0.22, -r * 0.08, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  ctx.fillStyle = 'rgba(245,181,200,0.45)';
  ctx.beginPath(); ctx.ellipse(-r * 0.5, r * 0.15, r * 0.12, r * 0.07, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(r * 0.4, r * 0.15, r * 0.12, r * 0.07, 0, 0, TAU); ctx.fill();
}

/** 毎フレーム形の変わらない大きな絵（空のタイルなど）用の、アトラス外の単独テクスチャ */
export function canvasTexture(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  const g = c.getContext('2d');
  draw(g, c);
  const source = new PIXI.CanvasSource({ resource: c, resolution: opts.resolution ?? 1, addressMode: opts.repeat ? 'repeat' : 'clamp-to-edge', scaleMode: 'linear' });
  const tex = new PIXI.Texture({ source });
  tex._canvas = c;
  return tex;
}
