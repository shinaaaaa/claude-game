// 進行/UI：HUD の状態（吹き出し・カットイン・コンボ等）と各画面（タイトル・おもいで・レベルアップ・ポーズ・結果）。
// プレイ中の HUD は src/render/hud.js（Pixi）が ui の状態を読んで描く。メニュー画面はここで透明な Canvas 2D（#game）に描き、
// 変化があったときと間引いた間隔でだけ描き直す（drawOverlay）。プレイ中は 2D キャンバスを一度消したら触らない。
import { drawNemuPortrait, drawNemuFramed, LINES, portraitArt } from './characters.js';
import { loadSave, MEMORIES, markSeen, hasUnseen } from './save.js';
import { RARITY, getUpgrade, evoHint, EVO_OF } from './upgrades.js';
import { input } from './input.js';
import { hudLayout } from './view.js';
import { RunUI } from './runui.js';
import * as RUN from './run.js';
import { C, TAU, font, clamp, pick, easeOutCubic, easeOutBack, fmt, rr, starPath, softStar, sparkle, heartPath, wrapText, outlined,
  drawUpgradeIcon, hit, drawSpeaker } from './render/uiart.js';
export { drawUpgradeIcon };

const RUN_STATES = new Set(['map', 'reward', 'shop', 'rest', 'event']);

// ---- UI ---------------------------------------------------------------------
export class UI {
  constructor(game) {
    this.game = game;
    this.t = 0;
    this.prevState = game.state ?? 'title';
    this.bubble = null;
    this.cut = null;
    this.cards = [];
    this.lvl = { t: 0, key: null, expr: 'happy', line: '' };
    this.end = { t: 0, line: '' };
    this.comboPop = 0;
    this.prevCombo = 0;
    this.stopA = 0;
    this.lightShown = null;
    this.bossBanner = 0;
    this.hadBoss = false;
    this.newUp = null;
    this.buildVersion = 0;   // 強化を取るたびに増える（HUD のアイコン列の作り直し用）
    // 2D オーバーレイ（メニュー）の描き直し管理
    this._ov = { drawn: false, state: null, stateAt: 0, last: -1, size: '', mx: NaN, my: NaN, kb: false };
    // タイトル／おもいで／結果画面のボタン
    this.titleBtns = {};
    this.titleFocus = 0;
    this.kbNav = false;
    this.endBtns = {};
    this.gal = { sel: 0, rects: [], back: null, t: 0, selT: 0 };
    this.thumbCache = new Map();
    // タイトル用の星と星屑
    this.stars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random() * 0.85, s: Math.random() ** 2 * 2.2 + 0.4, p: Math.random() * TAU, sp: 0.6 + Math.random() * 2 }));
    this.dust = Array.from({ length: 46 }, () => this.newDust(true));
    // ラン（一夜）の画面
    this.runUI = new RunUI(this);
    this.toasts = [];          // 画面上部の短いお知らせ {text, gold, t}
    this.evoFx = null;         // しんかの演出 {u, t}
    this.eventResult = null;   // イベントの結果の文
    this.bannerInfo = null;    // HUD の帯 {title, sub}（ボス・強敵・クリア）
    this.pauseBtns = {};
    this.pauseHits = [];
    this.confirmTitle = 0;
    this.reroll = null;        // 引き直しの演出 {where, t}
    this.confirmNew = 0;
  }

  // ---- ランの通知（game.js から） -------------------------------------------------
  /** HUD の帯（ボス出現・強敵出現・クリア） */
  banner(title, sub = '', dur = 3.2) { this.bannerInfo = { title, sub }; this.bossBanner = dur; }
  toast(text, gold = false) { this.toasts.push({ text, gold, t: 0 }); if (this.toasts.length > 3) this.toasts.shift(); }
  onBattleStart(cfg) {
    this.bubble = null; this.cut = null; this.lightShown = null; this.hadBoss = cfg.kind === 'elite'; this.newUp = null; this.prevCombo = 0;
    this.say('nemu', pick(LINES?.start, 'ねむい…けど、がんばる…'), 'sleepy', 3);
    if (cfg.kind === 'battle') this.banner(`${cfg.duration}秒 生きのびよう`, `${(cfg.floor ?? 0) + 1}階　夜の悪夢をはらいながら`, 2.4);
  }
  onEnterNode(node) { this.eventResult = null; void node; }
  showEventResult(text) { this.eventResult = text; }
  /** 永続ビルドが変わった：しんか・しんかの準備のお知らせ */
  onPermChange(u, res) {
    if (!res?.ok) return;
    if (res.evolved) { this.evoFx = { u: res.evolved, t: 0 }; }
    for (const e of res.newlyReady || []) this.toast(`しんかの じゅんびが できた！『${e.name}』`, true);
  }
  runAction(inp) { this.runUI.action(inp); }
  drawPortraitAt(ctx, x, y, h, expr) { drawNemuPortrait(ctx, x, y, h, expr, this.t); }

  /** お知らせと、しんかの演出（2D オーバーレイのいちばん上） */
  drawToasts(ctx) {
    const W = this.W;
    this.toasts.forEach((o, i) => {
      const a = clamp(o.t / 0.25, 0, 1) * clamp((3.2 - o.t) / 0.4, 0, 1);
      if (a <= 0) return;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = font(15, 900);
      const w = Math.min(W - 24, ctx.measureText(o.text).width + 48), h = 38, x = W / 2 - w / 2, y = (this.portrait ? 132 : 70) + i * 46 - (1 - a) * 8;
      ctx.shadowColor = o.gold ? 'rgba(255,217,138,0.9)' : 'rgba(180,160,255,0.6)'; ctx.shadowBlur = 16;
      ctx.fillStyle = o.gold ? 'rgba(255,248,230,0.97)' : 'rgba(252,249,255,0.95)'; rr(ctx, x, y, w, h, h / 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = o.gold ? C.gold : C.lav; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = o.gold ? '#8a5a12' : C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(o.text, W / 2, y + h / 2 + 1, w - 24);
      ctx.restore();
    });
    const E = this.evoFx;
    if (E) {
      const H = this.H, t = E.t;
      const a = clamp(t / 0.2, 0, 1) * clamp((2.4 - t) / 0.5, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      const g = ctx.createRadialGradient(W / 2, H * 0.45, 10, W / 2, H * 0.45, Math.max(W, H) * 0.6);
      g.addColorStop(0, 'rgba(255,240,200,0.75)'); g.addColorStop(0.4, 'rgba(255,217,138,0.35)'); g.addColorStop(1, 'rgba(40,30,80,0.6)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 14; i++) {
        const ang = i / 14 * TAU + t * 0.6, rad = 60 + easeOutCubic(t / 0.8) * Math.min(W, H) * 0.35;
        sparkle(ctx, W / 2 + Math.cos(ang) * rad, H * 0.45 + Math.sin(ang) * rad, 6 + (i % 3) * 3, '#fff6d8', 0.6 + 0.4 * Math.sin(t * 6 + i));
      }
      const k = easeOutBack(t / 0.45);
      ctx.translate(W / 2, H * 0.45); ctx.scale(k, k);
      drawUpgradeIcon(ctx, E.u, 0, -40, 44, this.t, { glow: true });
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = font(44, 900); this.logoText(ctx, 'しんか！', 0, 40, 44);
      ctx.font = font(22, 900); outlined(ctx, `『${E.u.name}』`, 0, 86, '#8a5a12', 'rgba(255,250,235,0.95)', 6);
      ctx.restore();
    }
  }

  newDust(init = false) {
    return { x: Math.random(), y: init ? Math.random() : 1.05, vy: 0.012 + Math.random() * 0.03, sway: Math.random() * TAU, s: 1.5 + Math.random() * 3.5,
      c: pick([C.star, C.starBlue, '#f5d0ff', '#ffffff']) };
  }

  get W() { return this.game.width || 1280; }
  get H() { return this.game.height || 720; }
  /** 縦長レイアウト */
  get portrait() { return this.H > this.W; }
  /** タッチ操作中 */
  get touch() { return !!input.usingTouch; }
  /** dp（CSS px）→ 論理 px */
  get dpk() { return 1 / (this.game.viewScale || 1); }
  /** セーフエリアの下（論理 px） */
  get safeB() { return hudLayout(this.game).bottom; }
  get safeT() { return hudLayout(this.game).top; }

  /** 一時停止ボタン（利き手と反対の下すみ。src/view.js の hudLayout）の見た目の矩形 */
  pauseButtonRect() {
    const P = hudLayout(this.game).pause;
    return { x: P.x - P.vr, y: P.y - P.vr, w: P.vr * 2, h: P.vr * 2 };
  }
  // ---- 状態 ----------------------------------------------------------------
  update(dt) {
    const g = this.game;
    this.t += dt;
    const s = g.state, prev = this.prevState;
    if (s !== prev) {
      if (RUN_STATES.has(s)) this.runUI.onState(s);
      if (s === 'title') {
        this.confirmNew = 0;
        // タイトルのネムは、解放したおもいでの絵から毎回ひとつ
        const un = loadSave().unlocked, ids = ['sleepy', ...MEMORIES.filter((m) => m.thumb === 'full' && un[m.id]).map((m) => m.id)];
        this.titlePose = ids[Math.floor(Math.random() * ids.length)];
      }
      if (s === 'gameover' || s === 'victory') { this.end = this.makeEnd(s === 'victory'); this.cut = null; this.bubble = null; }
      if (s === 'gallery') this.openGallery();
      if (s === 'title') { this.titleFocus = 0; }
    }
    if ((s === 'gameover' || s === 'victory') && g.lastResult && this.end.res !== g.lastResult) this.end = this.makeEnd(s === 'victory');
    if (s === 'levelup' && this.lvl.key !== g.pendingUpgrades) {
      this.lvl = { t: 0, key: g.pendingUpgrades, expr: pick(['happy', 'smile', 'pout', 'happy']), line: pick(LINES?.levelup, 'えへへ…') };
    }
    this.prevState = s;

    this.runUI.update(dt);
    for (const o of this.toasts) o.t += dt;
    this.toasts = this.toasts.filter((o) => o.t < 3.2);
    if (this.evoFx) { this.evoFx.t += dt; if (this.evoFx.t > 2.4) this.evoFx = null; }
    if (this.reroll) { this.reroll.t += dt; if (this.reroll.t > 0.9) this.reroll = null; }
    if (this.confirmNew > 0) this.confirmNew -= dt;
    if (this.bubble) { this.bubble.t += dt; if (this.bubble.t > this.bubble.dur) this.bubble = null; }
    if (this.cut) { this.cut.t += dt; if (this.cut.t > 1.2) this.cut = null; }
    this.lvl.t += dt;
    this.end.t += dt;
    if (this.newUp) { this.newUp.t += dt; if (this.newUp.t > 2) this.newUp = null; }

    const combo = g.combo?.count ?? 0;
    if (combo > this.prevCombo) this.comboPop = 1;
    this.prevCombo = combo;
    this.comboPop = Math.max(0, this.comboPop - dt * 4);

    const stopped = s === 'playing' && (g.timeScale ?? 1) < 0.25;
    this.stopA += ((stopped ? 1 : 0) - this.stopA) * Math.min(1, dt * (stopped ? 3 : 8));

    const p = g.player;
    if (p) {
      const l = p.light ?? 0;
      this.lightShown = this.lightShown == null ? l : this.lightShown + (l - this.lightShown) * Math.min(1, dt * 6);
    }

    if (s === 'playing') {
      const boss = this.findBoss();
      if (boss && !this.hadBoss) this.banner(`${boss.name || '夜喰い月'}が のぼってきた…`, 'たおせば、夜明け。');
      this.hadBoss = !!boss || this.hadBoss;
    }
    this.bossBanner = Math.max(0, this.bossBanner - dt);

    this.gal.t += dt; this.gal.selT += dt;
    if (s === 'title' || s === 'gallery') {
      for (const d of this.dust) {
        d.y -= d.vy * dt; d.sway += dt;
        if (d.y < -0.05) Object.assign(d, this.newDust());
      }
    }
  }

  findBoss() {
    for (const e of this.game.enemies || []) if (e.isBoss && !e.dead) return e;
    return null;
  }
  /** HP バーを出す大きな相手（ボス・強敵） */
  findBigFoe() {
    for (const e of this.game.enemies || []) if ((e.isBoss || e.elite) && !e.dead) return e;
    return null;
  }

  onUpgradeApplied(u, lv) { this.newUp = { id: u.id, t: 0, lv }; this.buildVersion++; }
  /** 引き直し：ひつじがぴょんと跳ねて、カードがくるっと裏返る */
  onReroll(where) { this.reroll = { where, t: 0 }; if (where === 'levelup') this.lvl.t = 0.3; }
  onLevelUpOpen() { this.lvRerollR = null; }

  buildList() {
    const levels = this.game.upgradeLevels || {};
    const out = [];
    for (const [id, lv] of Object.entries(levels)) {
      const u = getUpgrade(id);
      if (!u || u.rarity === 'fallback' || !lv) continue;
      out.push({ u, lv });
    }
    const rank = (u) => (u.rarity === 'evolution' ? 0 : u.kind === 'weapon' ? 1 : 2);
    out.sort((a, b) => rank(a.u) - rank(b.u));
    // 進化したわざは、進化だけを出す（もとのわざは同じ枠）
    const evolved = new Set(out.filter((o) => o.u.rarity === 'evolution').map((o) => o.u.base));
    return out.filter((o) => !evolved.has(o.u.id));
  }

  /** 一夜の永続ビルド（結果画面） */
  permList() {
    const run = this.game.run, out = [];
    if (!run) return out;
    for (const sl of run.slots.passive) {
      const u = getUpgrade(sl.id);
      if (u) out.push({ u, lv: sl.lv });
    }
    out.sort((a, b) => (b.u.rarity === 'evolution') - (a.u.rarity === 'evolution'));
    return out;
  }

  // ---- 2D オーバーレイ（メニュー） --------------------------------------------
  /**
   * game.draw から毎フレーム呼ぶ。プレイ中は何も描かない（HUD は Pixi）。前に描いていれば一度だけ消す。
   * メニュー画面は、状態が変わった直後・入りのアニメーション中・入力（マウス移動・タップ・キー）があったときは毎フレーム、
   * それ以外は間引いた間隔（30fps、ポーズは 15fps）でだけ描き直す。
   */
  drawOverlay(ctx) {
    const g = this.game, s = g.state, cv = g.canvas, O = this._ov, now = g.realTime ?? this.t;
    if (s === 'playing') {
      if (O.drawn) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); O.drawn = false; }
      O.state = s;
      return;
    }
    const m = input.mouse, size = `${cv.width}x${cv.height}`;
    if (s !== O.state) { O.state = s; O.stateAt = now; O.last = -1; }
    const since = now - O.stateAt;
    const intro = s === 'levelup' ? (this.lvl.t < 1.0) : s === 'gameover' || s === 'victory' ? (this.end.t < 2.4 || (g.endTimer ?? 0) < 1.4)
      : s === 'gallery' ? (this.gal.selT < 0.45 || since < 0.3) : RUN_STATES.has(s) ? (since < 0.6 || this.toasts.length > 0 || !!this.evoFx) : since < 0.3;
    const interval = s === 'paused' ? 1 / 15 : 1 / 30;
    const need = O.last < 0 || intro || size !== O.size || m.x !== O.mx || m.y !== O.my || m.clicked || input.pressed.size > 0
      || this.kbNav !== O.kb || now - O.last >= interval - 1e-4;
    if (!need) return;
    O.last = now; O.size = size; O.mx = m.x; O.my = m.y; O.kb = this.kbNav; O.drawn = true;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    switch (s) {
      case 'title': this.drawTitle(ctx); break;
      case 'gallery': this.drawGallery(ctx); break;
      case 'levelup': this.drawLevelUp(ctx); break;
      case 'paused': this.drawPause(ctx); break;
      case 'gameover': this.drawGameOver(ctx); break;
      case 'victory': this.drawVictory(ctx); break;
      case 'map': case 'reward': case 'shop': case 'rest': case 'event': this.runUI.draw(ctx); break;
    }
  }

  say(who, text, expression = 'smile', duration = 2.5) {
    if (!text) return;
    const typing = [...String(text)].length / 26;
    this.bubble = { who, text: String(text), expr: expression || 'smile', t: 0, dur: Math.max(duration, typing + 1.4) };
  }

  cutIn(expression = 'awake', text) {
    const n = this.game.combo?.count ?? 0;
    this.cut = { expr: expression || 'awake', text: text ?? (n ? `${n} COMBO!` : 'ぱちっ'), sub: pick(LINES?.combo, ''), t: 0 };
  }

  handleClick(sx, sy) {
    const g = this.game;
    if (g.state !== 'levelup') return;
    if (g.levelUpLock > 0) return; // 突進の連打で誤選択しないように
    if (this.lvRerollR && hit(this.lvRerollR, sx, sy, 6)) { g.rerollLevelUp(); return; }
    this.cards.forEach((c, i) => {
      if (sx >= c.x && sx <= c.x + c.w && sy >= c.y && sy <= c.y + c.h) g.chooseUpgrade(i);
    });
  }

  // ---- 背景（タイトル） ----------------------------------------------------
  drawNightSky(ctx, alpha = 1, moon = true) {
    const W = this.W, H = this.H;
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b0a1f'); g.addColorStop(0.55, '#1a1640'); g.addColorStop(1, '#3a2d6e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 月（地図やお店の画面では見出しと重なるので描かない）
    if (moon) {
    const mx = W * 0.12, my = H * 0.16, mr = Math.min(W, H) * 0.07;
    const mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 4);
    mg.addColorStop(0, 'rgba(255,246,216,0.25)'); mg.addColorStop(1, 'rgba(255,246,216,0)');
    ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill();
    ctx.fillStyle = '#16133a';
    ctx.beginPath(); ctx.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.9, 0, TAU); ctx.fill();
    }
    // 星
    for (const s of this.stars) {
      const tw = 0.45 + 0.55 * Math.sin(this.t * s.sp + s.p);
      ctx.globalAlpha = alpha * (0.3 + tw * 0.7);
      if (s.s > 2) sparkle(ctx, s.x * W, s.y * H, s.s * 2.2, '#fff6d8');
      else { ctx.fillStyle = s.s > 1.2 ? '#fff6d8' : '#bfe3ff'; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.s * 0.8, 0, TAU); ctx.fill(); }
    }
    // 雲海
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = `rgba(${190 - i * 20},${170 - i * 15},${240 - i * 10},${0.08 + i * 0.05})`;
      ctx.beginPath();
      const base = H * (0.82 + i * 0.06);
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 60; x += 60) ctx.lineTo(x, base + Math.sin(x * 0.012 + i * 2 + this.t * 0.3) * 14 - Math.abs(Math.sin(x * 0.006 + i)) * 30);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  drawDust(ctx) {
    const W = this.W, H = this.H;
    ctx.save();
    for (const d of this.dust) {
      const x = (d.x + Math.sin(d.sway * 0.7) * 0.012) * W, y = d.y * H;
      const tw = 0.5 + 0.5 * Math.sin(d.sway * 3);
      ctx.globalAlpha = 0.35 + tw * 0.6;
      if (d.s > 3.5) sparkle(ctx, x, y, d.s * 1.6, d.c);
      else { ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(x, y, d.s * 0.6, 0, TAU); ctx.fill(); }
    }
    ctx.restore();
  }

  drawTitle(ctx) {
    const W = this.W, H = this.H, t = this.t;
    this.drawNightSky(ctx);
    // ネム立ち絵
    const port = this.portrait, tch = this.touch || port;
    const ph = port ? H * 0.64 : H * 0.85, px = port ? W * 0.5 : W * 0.73, py = (port ? H * 0.8 : H * 0.98) + Math.sin(t * 1.2) * 4;
    ctx.save();
    const glow = ctx.createRadialGradient(px, py - ph * 0.55, 10, px, py - ph * 0.55, ph * 0.6);
    glow.addColorStop(0, 'rgba(203,184,240,0.35)'); glow.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = glow; ctx.fillRect(px - ph, py - ph * 1.2, ph * 2, ph * 1.3);
    try { drawNemuPortrait(ctx, px, py, ph, this.titlePose || 'sleepy', t); } catch { /* noop */ }
    ctx.restore();
    this.drawDust(ctx);

    // 題字
    if (port) {
      // 下部（説明・ボタン）の読みやすさのため、ふんわり暗く
      const sh = ctx.createLinearGradient(0, H * 0.55, 0, H);
      sh.addColorStop(0, 'rgba(11,10,31,0)'); sh.addColorStop(0.35, 'rgba(11,10,31,0.55)'); sh.addColorStop(1, 'rgba(11,10,31,0.7)');
      ctx.fillStyle = sh; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    }
    const cx = port ? W / 2 : Math.min(W * 0.34, W - ph * 0.45 - 260);
    const big = port ? Math.min(W * 0.15, 104) : Math.min(W * 0.075, H * 0.14, 104);
    const ly = port ? H * 0.045 + big * 0.75 : H * 0.3;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const bob = Math.sin(t * 1.5) * 3;
    // ネムと（小さめ、少し傾けて）
    ctx.save();
    ctx.translate(cx - big * 1.35, ly - big * 0.78 + bob);
    ctx.rotate(-0.08);
    ctx.font = font(big * 0.55, 900);
    this.logoText(ctx, 'ネムと', 0, 0, big * 0.55);
    ctx.restore();
    // 星屑の夜
    ctx.font = font(big, 900);
    this.logoText(ctx, '星屑の夜', cx, ly + bob * 0.6, big);
    // 飾りの星
    const tw = ctx.measureText('星屑の夜').width;
    softStar(ctx, cx + tw / 2 + big * 0.25, ly - big * 0.45 + bob, big * 0.2, '#fff1b8', '#ffffff', 3);
    for (let i = 0; i < 5; i++) sparkle(ctx, cx - tw / 2 + (tw / 4) * i, ly + big * 0.66 + Math.sin(t * 2 + i) * 4, 4 + (i % 2) * 3, '#fff6d8', 0.5 + 0.5 * Math.sin(t * 3 + i * 1.3));
    ctx.font = font(Math.max(12, big * 0.17), 700);
    ctx.fillStyle = 'rgba(232,220,255,0.85)';
    ctx.fillText('— Nemu and the Stardust Night —', cx, ly + big * 0.95);
    ctx.restore();

    // 操作説明
    const rows = [
      ['star', 'ネムが動いているあいだだけ、時間が流れるよ'],
      tch ? ['feather', '指をおいたまま ドラッグで おさんぽ'] : ['feather', 'WASD / 矢印キーで おさんぽ'],
      tch ? ['pillow', 'シュッとスワイプした方向へ ぎゅっと突進'] : ['pillow', 'クリック / Space で ぎゅっと突進'],
      ['sparkle', '地図をすすんで 夜明けまで。1戦は 1分くらい'],
    ];
    const pw = port ? Math.min(460, W * 0.9) : Math.min(460, W * 0.42), rowH = 30, ph2 = rows.length * rowH + 20;
    const px2 = cx - pw / 2, py2 = port ? H * 0.68 : H * 0.5;
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,64,0.5)'; rr(ctx, px2, py2, pw, ph2, 24); ctx.fill();
    ctx.strokeStyle = 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    rows.forEach(([icon, text], i) => {
      const yy = py2 + 10 + rowH * i + rowH / 2;
      drawUpgradeIcon(ctx, { icon, color: i === 0 ? '#fff1b8' : '#e2d4ff', rarity: 'common' }, px2 + 26, yy, 10.5, t);
      ctx.font = font(i === 0 ? 15 : 14, i === 0 ? 800 : 700);
      ctx.fillStyle = i === 0 ? '#fff6d8' : '#ece4ff';
      ctx.fillText(text, px2 + 46, yy + 1);
    });
    ctx.restore();

    // これまでのきろく（コンパクト）
    const sv = loadSave();
    if (sv.runs > 0) {
      const segs = [`${fmt(sv.bestTime)}`, `${sv.bestKills}体`, `${sv.bestCombo}コンボ`];
      if (sv.victories > 0) segs.push(`夜明け ${sv.victories}回`);
      const text = segs.join('  ・  ');
      ctx.save();
      ctx.font = font(13, 800);
      const lw = ctx.measureText('きろく').width, tw2 = ctx.measureText(text).width;
      const rw = Math.min(pw, lw + tw2 + 48), rh = 26, ry = py2 - (port ? 22 : 20) - rh / 2;
      ctx.fillStyle = 'rgba(28,22,64,0.6)'; rr(ctx, cx - rw / 2, ry, rw, rh, 13); ctx.fill();
      ctx.strokeStyle = 'rgba(255,217,138,0.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const x0 = cx - (lw + tw2 + 16) / 2;
      ctx.fillStyle = C.gold; ctx.fillText('きろく', x0, ry + rh / 2 + 1);
      ctx.fillStyle = '#ece4ff'; ctx.fillText(text, x0 + lw + 16, ry + rh / 2 + 1, rw - lw - 40);
      ctx.restore();
    }

    // はじめる
    const by = py2 + ph2 + (port ? 46 : 40);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    const mx = input.mouse.x, my = input.mouse.y;
    ctx.save();
    ctx.font = font(20, 800);
    const saved = this.savedInfo();
    const label = saved ? `つづきから（${saved.floor} / ${saved.total} 階）` : tch ? 'タップしてはじめる' : 'クリックしてはじめる';
    const bw = ctx.measureText(label).width + 70;
    this.titleBtns.start = { x: cx - bw / 2, y: by - 24, w: bw, h: 48 };
    ctx.shadowColor = 'rgba(255,233,168,0.8)'; ctx.shadowBlur = 10 + pulse * 16;
    const bg = ctx.createLinearGradient(0, by - 24, 0, by + 24);
    bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#e8dcff');
    ctx.fillStyle = bg; rr(ctx, cx - bw / 2, by - 24, bw, 48, 24); ctx.fill();
    ctx.shadowBlur = 0;
    if (this.kbNav && this.titleFocus === 0) { ctx.strokeStyle = C.gold; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, by + 1);
    sparkle(ctx, cx - bw / 2 + 22, by, 6 + pulse * 2, '#c9a8ff');
    sparkle(ctx, cx + bw / 2 - 22, by, 6 + (1 - pulse) * 2, '#c9a8ff');
    ctx.restore();

    // おもいで・おと
    const muted = !!this.game.audio?.muted;
    const nUn = MEMORIES.filter((m) => sv.unlocked[m.id]).length;
    const sh2 = 40, sy = by + 34 + 12;
    ctx.save();
    ctx.font = font(15, 800);
    const lg = `おもいで ${nUn}/${MEMORIES.length}`, ls = muted ? 'おと：オフ' : 'おと：オン';
    const ln = this.confirmNew > 0 ? 'ほんとうに？' : 'はじめから';
    const wg = ctx.measureText(lg).width + 56, ws = ctx.measureText(ls).width + 56, gap = 14;
    const wn = saved ? ctx.measureText(ln).width + 36 : 0;
    const nx0 = cx - (wg + gap + ws + (saved ? wn + gap : 0)) / 2;
    const gx = nx0 + (saved ? wn + gap : 0), sx2 = gx + wg + gap;
    this.titleBtns.gallery = { x: gx, y: sy, w: wg, h: sh2 };
    this.titleBtns.sound = { x: sx2, y: sy, w: ws, h: sh2 };
    this.titleBtns.newRun = saved ? { x: nx0, y: sy, w: wn, h: sh2 } : null;
    const hov = (r) => !tch && hit(r, mx, my);
    if (saved) this.drawPill(ctx, this.titleBtns.newRun, ln, { focus: (this.kbNav && this.titleFocus === 3) || hov(this.titleBtns.newRun), noIcon: true, dim: this.confirmNew <= 0 });
    this.drawPill(ctx, this.titleBtns.gallery, lg, { focus: (this.kbNav && this.titleFocus === 1) || hov(this.titleBtns.gallery), dot: hasUnseen() });
    drawUpgradeIcon(ctx, { icon: 'heart', color: '#ffd6e4', rarity: 'common' }, gx + 22, sy + sh2 / 2, 9.5, t);
    this.drawPill(ctx, this.titleBtns.sound, ls, { focus: (this.kbNav && this.titleFocus === 2) || hov(this.titleBtns.sound), dim: muted });
    drawSpeaker(ctx, sx2 + 22, sy + sh2 / 2, 9, muted);
    ctx.restore();

    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center';
    ctx.fillText(tch ? '右上の ‖ で ひとやすみできるよ' : 'P / Esc：ひとやすみ　　M：おと　　G：おもいで　　←→：えらぶ', cx, Math.min(H - 14, sy + sh2 + 24));
    ctx.restore();
    // クレジット（AI生成の明記）
    ctx.save();
    ctx.font = font(10, 600); ctx.fillStyle = 'rgba(214,200,255,0.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('このゲームの絵・プログラム・音はAIで生成しています　MIT License', W / 2, H - 3);
    ctx.restore();
  }

  /** 小さめのボタン（タイトル・おもいで・結果画面） */
  drawPill(ctx, r, label, o = {}) {
    ctx.save();
    ctx.fillStyle = o.light ? 'rgba(255,252,255,0.78)' : (o.focus ? 'rgba(70,56,140,0.85)' : 'rgba(28,22,64,0.72)');
    rr(ctx, r.x, r.y, r.w, r.h, r.h / 2); ctx.fill();
    ctx.strokeStyle = o.focus ? C.gold : (o.light ? 'rgba(185,162,238,0.7)' : 'rgba(214,200,255,0.55)');
    ctx.lineWidth = o.focus ? 2.5 : 1.5; ctx.stroke();
    ctx.font = font(o.size || 15, 800);
    ctx.fillStyle = o.light ? C.ink : (o.dim ? '#a99cc8' : '#f4eeff');
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const off = o.noIcon ? 0 : 12;
    ctx.fillText(label, r.x + r.w / 2 + off, r.y + r.h / 2 + 1);
    if (o.dot) {
      ctx.fillStyle = '#ff8fb0'; ctx.beginPath(); ctx.arc(r.x + r.w - 8, r.y + 6, 5, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
  }

  /** 進行中の一夜（つづきから）。毎フレーム localStorage を読まないよう少しだけ覚えておく */
  savedInfo() {
    const now = this.t;
    if (!this._saved || now - this._saved.at > 1) this._saved = { at: now, v: this.game.savedRunInfo?.() || null };
    return this._saved.v;
  }

  /** タイトルの入力。'continue' | 'new' | 'gallery' | 'sound' | null */
  titleAction(inp) {
    const m = inp.mouse, B = this.titleBtns, saved = this.savedInfo();
    const order = saved ? ['start', 'gallery', 'sound', 'newRun'] : ['start', 'gallery', 'sound'];
    const n = order.length;
    const main = () => { this._saved = null; return saved ? 'continue' : 'new'; };
    const askNew = () => { if (this.confirmNew > 0) { this._saved = null; return 'new'; } this.confirmNew = 2.5; return null; };
    if (inp.wasPressed('ArrowRight', 'ArrowDown')) { this.titleFocus = (this.titleFocus + 1) % n; this.kbNav = true; }
    if (inp.wasPressed('ArrowLeft', 'ArrowUp')) { this.titleFocus = (this.titleFocus + n - 1) % n; this.kbNav = true; }
    if (inp.wasPressed('KeyG')) return 'gallery';
    if (inp.wasPressed('Enter', 'Space')) {
      const f = order[this.titleFocus % n];
      return f === 'start' ? main() : f === 'newRun' ? askNew() : f;
    }
    if (m.clicked) {
      this.kbNav = false;
      if (hit(B.gallery, m.x, m.y, 8)) return 'gallery';
      if (hit(B.sound, m.x, m.y, 8)) return 'sound';
      if (B.newRun && hit(B.newRun, m.x, m.y, 8)) return askNew();
      return main(); // ほかの場所はどこでも「はじめる / つづきから」
    }
    return null;
  }

  // ---- おもいで（ギャラリー） ----------------------------------------------
  openGallery() {
    const d = loadSave();
    let i = MEMORIES.findIndex((mm) => d.unlocked[mm.id] && !d.seen[mm.id]);
    if (i < 0) i = this.gal.sel || 0;
    this.selectMemory(i);
    this.gal.t = 0;
  }
  selectMemory(i) {
    const n = MEMORIES.length;
    i = ((i % n) + n) % n;
    if (i !== this.gal.sel) this.gal.selT = 0;
    this.gal.sel = i;
    this.gal.wasNew = !!(loadSave().unlocked[MEMORIES[i].id] && !loadSave().seen[MEMORIES[i].id]) || (this.gal.wasNewId === MEMORIES[i].id);
    if (this.gal.wasNew) this.gal.wasNewId = MEMORIES[i].id;
    markSeen(MEMORIES[i].id);
  }

  /** おもいでの入力。'back' | null */
  galleryAction(inp) {
    const m = inp.mouse, G = this.gal, cols = G.cols || 4, n = MEMORIES.length;
    if (inp.wasPressed('Escape', 'Backspace', 'KeyG', 'KeyQ')) return 'back';
    if (inp.wasPressed('ArrowRight', 'KeyD')) this.selectMemory(G.sel + 1);
    if (inp.wasPressed('ArrowLeft', 'KeyA')) this.selectMemory(G.sel - 1);
    if (inp.wasPressed('ArrowDown', 'KeyS')) this.selectMemory(Math.min(n - 1, G.sel + cols));
    if (inp.wasPressed('ArrowUp', 'KeyW')) this.selectMemory(Math.max(0, G.sel - cols));
    if (m.clicked) {
      if (hit(G.back, m.x, m.y, 8)) return 'back';
      G.rects.forEach((r, i) => { if (hit(r, m.x, m.y, 4)) this.selectMemory(i); });
    }
    return null;
  }

  /** 立ち絵を静止画で offscreen に描いてキャッシュ（mode: 'bust' 顔まわり / 'full' 全身）。locked はシルエット */
  portraitImage(id, w, h, mode, locked) {
    if (typeof document === 'undefined') return null;
    const dpr = this.game.dpr || 1;
    const key = `${id}|${mode}|${locked ? 1 : 0}|${Math.round(w)}x${Math.round(h)}|${dpr.toFixed(2)}|${portraitArt?.version ?? 0}`;
    let cv = this.thumbCache.get(key);
    if (cv) return cv;
    if (this.thumbCache.size > 40) this.thumbCache.clear();
    cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(w * dpr)); cv.height = Math.max(1, Math.ceil(h * dpr));
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    try {
      if (mode === 'bust') drawNemuFramed(c, w / 2, h * 0.4, Math.min(h * 0.62, w * 0.95), id, 0.3);   // 顔と胸元
      else drawNemuPortrait(c, w / 2, h, h, id, 0.3);
    } catch { /* noop */ }
    if (locked) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-in';
      const g = c.createLinearGradient(0, 0, 0, cv.height);
      g.addColorStop(0, '#4a3f86'); g.addColorStop(1, '#1d1842');
      c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
    }
    this.thumbCache.set(key, cv);
    return cv;
  }

  drawGallery(ctx) {
    const W = this.W, H = this.H, t = this.t, G = this.gal;
    const d = loadSave();
    const n = MEMORIES.length, mem = MEMORIES[G.sel], un = !!d.unlocked[mem.id];
    const nUn = MEMORIES.filter((m) => d.unlocked[m.id]).length;
    const port = this.portrait, tch = this.touch || port;
    this.drawNightSky(ctx);

    // レイアウト
    let L;
    if (port) {
      const cols = n > 12 ? 5 : 4, rows = Math.ceil(n / cols);
      const ph = H * (rows > 2 ? 0.39 : 0.5), feet = H * (rows > 2 ? 0.5 : 0.6);
      const gw = W - 40, gap = rows > 2 ? 8 : 10, cw = (gw - gap * (cols - 1)) / cols, ch = Math.min(cw * 1.12, (H - (feet + 142) - 34) / rows - gap);
      L = { px: W / 2, feet, ph, hx: W / 2, hy: 62, capX: 20, capY: feet + 10, capW: gw, capH: 118, gx: 20, gy: feet + 142, cols, gap, cw, ch, hintY: H - 18 };
    } else {
      const colW = Math.min(640, W * 0.52), colX = W - colW - Math.max(24, W * 0.04);
      const cols = n > 12 ? 5 : 4, rows = Math.ceil(n / cols), gap = rows > 2 ? 8 : 12, cw = (colW - gap * (cols - 1)) / cols, ch = Math.min(cw * 1.12, (H * 0.6 - 20) / rows - gap);
      const gy = H * 0.17;
      L = { px: Math.max(colX * 0.5, H * 0.3), feet: H * 1.0, ph: H * 0.92, hx: colX + colW / 2, hy: H * 0.085, capX: colX, capY: gy + (ch + gap) * rows + 6, capW: colW, capH: 118,
        gx: colX, gy, cols, gap, cw, ch, hintY: H - 18 };
    }
    G.cols = L.cols;

    // 大きな立ち絵（選択中）
    const k = easeOutCubic(G.selT / 0.35);
    ctx.save();
    const glow = ctx.createRadialGradient(L.px, L.feet - L.ph * 0.6, 10, L.px, L.feet - L.ph * 0.6, L.ph * 0.6);
    glow.addColorStop(0, un ? 'rgba(203,184,240,0.35)' : 'rgba(120,100,200,0.18)'); glow.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = glow; ctx.fillRect(L.px - L.ph, L.feet - L.ph * 1.2, L.ph * 2, L.ph * 1.3);
    ctx.globalAlpha = k;
    const fy = L.feet + (1 - k) * 14;
    if (un) {
      try { drawNemuPortrait(ctx, L.px, fy, L.ph, mem.id, t); } catch { /* noop */ }
    } else {
      const fw = L.ph * 0.86, img = this.portraitImage(mem.id, fw, L.ph, 'full', true);
      if (img) { ctx.globalAlpha = k * 0.85; ctx.drawImage(img, L.px - fw / 2, fy - L.ph, fw, L.ph); }
      ctx.globalAlpha = k;
      ctx.font = font(Math.min(120, L.ph * 0.16), 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      outlined(ctx, '？', L.px, fy - L.ph * 0.6 + Math.sin(t * 2) * 6, 'rgba(236,228,255,0.85)', 'rgba(40,30,90,0.8)', 6);
    }
    ctx.restore();
    this.drawDust(ctx);
    if (port) {
      const sh = ctx.createLinearGradient(0, L.feet - 60, 0, H);
      sh.addColorStop(0, 'rgba(11,10,31,0)'); sh.addColorStop(0.25, 'rgba(11,10,31,0.6)'); sh.addColorStop(1, 'rgba(11,10,31,0.75)');
      ctx.fillStyle = sh; ctx.fillRect(0, L.feet - 60, W, H - L.feet + 60);
    }

    // 見出し
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(40, 900);
    this.logoText(ctx, 'おもいで', L.hx, L.hy, 40);
    ctx.font = font(13, 800); ctx.fillStyle = '#cbb8f0';
    ctx.fillText(`ネムの表情  ${nUn} / ${n}`, L.hx, L.hy + 36);
    ctx.restore();

    // もどる
    ctx.save();
    ctx.font = font(15, 800);
    const bw = ctx.measureText('もどる').width + 50;
    G.back = { x: 16, y: 16, w: bw, h: 42 };
    this.drawPill(ctx, G.back, 'もどる', { focus: !tch && hit(G.back, input.mouse.x, input.mouse.y) });
    ctx.fillStyle = '#f4eeff'; ctx.beginPath();
    ctx.moveTo(16 + 26, 16 + 13); ctx.lineTo(16 + 17, 16 + 21); ctx.lineTo(16 + 26, 16 + 29); ctx.lineWidth = 3; ctx.strokeStyle = '#f4eeff'; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();

    // 説明パネル
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,64,0.72)'; rr(ctx, L.capX, L.capY, L.capW, L.capH, 20); ctx.fill();
    ctx.strokeStyle = un ? 'rgba(255,217,138,0.45)' : 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tx = L.capX + 22;
    ctx.font = font(20, 900); ctx.fillStyle = un ? '#fff6d8' : '#a99cc8';
    const title = un ? `『${mem.title}』` : '『？？？』';
    ctx.fillText(title, tx - 8, L.capY + 26);
    if (un && G.wasNew) {
      const tw = ctx.measureText(title).width;
      ctx.font = font(11, 900); ctx.fillStyle = '#ff8fb0'; ctx.fillText('NEW', tx + tw, L.capY + 25);
    }
    ctx.font = font(12.5, 800); ctx.fillStyle = un ? '#bfe3ff' : C.gold;
    ctx.fillText((un ? '解放ずみ：' : '解放条件：') + mem.cond, tx, L.capY + 52, L.capW - 44);
    ctx.font = font(15, 700); ctx.fillStyle = un ? '#ece4ff' : 'rgba(214,200,255,0.55)';
    const quote = un ? `「${mem.line}」` : '「……」';
    wrapText(ctx, quote, L.capW - 44).slice(0, 2).forEach((ln, i) => ctx.fillText(ln, tx, L.capY + 80 + i * 22));
    ctx.restore();

    // サムネイル
    G.rects = [];
    MEMORIES.forEach((m, i) => {
      const col = i % L.cols, row = Math.floor(i / L.cols);
      const x = L.gx + col * (L.cw + L.gap), y = L.gy + row * (L.ch + L.gap);
      const r = { x, y, w: L.cw, h: L.ch };
      G.rects.push(r);
      const u = !!d.unlocked[m.id], sel = i === G.sel;
      const hov = !tch && hit(r, input.mouse.x, input.mouse.y);
      ctx.save();
      if (sel) { ctx.shadowColor = 'rgba(255,217,138,0.7)'; ctx.shadowBlur = 16; }
      const bg = ctx.createLinearGradient(0, y, 0, y + L.ch);
      bg.addColorStop(0, u ? 'rgba(70,58,140,0.85)' : 'rgba(30,24,66,0.85)'); bg.addColorStop(1, u ? 'rgba(40,32,90,0.9)' : 'rgba(18,14,44,0.9)');
      ctx.fillStyle = bg; rr(ctx, x, y, L.cw, L.ch, 14); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.save();
      rr(ctx, x, y, L.cw, L.ch, 14); ctx.clip();
      const img = this.portraitImage(m.id, L.cw, L.ch, m.thumb || 'bust', !u);
      if (img) { ctx.globalAlpha = u ? 1 : 0.8; ctx.drawImage(img, x, y, L.cw, L.ch); ctx.globalAlpha = 1; }
      if (!u) {
        ctx.font = font(L.cw * 0.3, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(236,228,255,0.75)'; ctx.fillText('？', x + L.cw / 2, y + L.ch * 0.42);
      }
      // 名前帯
      const lg = ctx.createLinearGradient(0, y + L.ch - 30, 0, y + L.ch);
      lg.addColorStop(0, 'rgba(16,12,40,0)'); lg.addColorStop(1, 'rgba(16,12,40,0.85)');
      ctx.fillStyle = lg; ctx.fillRect(x, y + L.ch - 30, L.cw, 30);
      ctx.font = font(12, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = u ? '#fbf7ff' : '#8f84b8';
      ctx.fillText(u ? m.title : '？？？', x + L.cw / 2, y + L.ch - 12, L.cw - 10);
      ctx.restore();
      rr(ctx, x, y, L.cw, L.ch, 14);
      ctx.strokeStyle = sel ? C.gold : hov ? 'rgba(255,246,216,0.8)' : 'rgba(214,200,255,0.35)';
      ctx.lineWidth = sel ? 2.5 : 1.2; ctx.stroke();
      if (u && !d.seen[m.id]) {
        ctx.fillStyle = '#ff8fb0'; rr(ctx, x + L.cw - 40, y + 6, 34, 16, 8); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = font(10, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('NEW', x + L.cw - 23, y + 14.5);
      }
      ctx.restore();
    });

    ctx.save();
    ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hint = tch ? 'タップで えらぶ' : 'クリック / 矢印キーで えらぶ　　Esc：もどる';
    ctx.fillText(hint, port ? W / 2 : L.capX + L.capW / 2, L.hintY);
    ctx.restore();
  }

  logoText(ctx, text, x, y, size) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(203,184,240,0.9)'; ctx.shadowBlur = size * 0.35;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = size * 0.2; ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#b9a2ee'; ctx.lineWidth = size * 0.1; ctx.strokeText(text, x, y);
    const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
    g.addColorStop(0, '#fffdf5'); g.addColorStop(0.5, '#ffe6f2'); g.addColorStop(1, '#d6c4ff');
    ctx.fillStyle = g; ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ---- レベルアップ ----------------------------------------------------------
  drawLevelUp(ctx) {
    const g = this.game, W = this.W, H = this.H, t = this.lvl.t;
    const ups = g.pendingUpgrades || [];
    ctx.save();
    const a = clamp(t / 0.25, 0, 1);
    ctx.fillStyle = `rgba(18,12,44,${0.6 * a})`; ctx.fillRect(0, 0, W, H);
    const rg = ctx.createRadialGradient(W / 2, H * 0.5, 10, W / 2, H * 0.5, Math.max(W, H) * 0.6);
    rg.addColorStop(0, `rgba(203,184,240,${0.18 * a})`); rg.addColorStop(1, 'rgba(203,184,240,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    if (this.portrait) { this.drawLevelUpPortrait(ctx, ups, t, a); ctx.restore(); return; }

    const wide = W >= 980;
    // ネムのカットイン（左端）
    const ph = H * (wide ? 0.8 : 0.6);
    const nk = easeOutCubic((t - 0.05) / 0.4);
    const nx = (wide ? W * 0.13 : W * 0.12) - (1 - nk) * W * 0.3;
    ctx.save();
    ctx.globalAlpha = wide ? nk : nk * 0.45;
    try { drawNemuPortrait(ctx, nx, H + ph * 0.04, ph, this.lvl.expr, this.t); } catch { /* noop */ }
    ctx.restore();

    // カード領域
    const left = wide ? W * 0.27 : 16, right = W - 16;
    const areaW = right - left;
    const gap = Math.min(26, areaW * 0.025);
    const cw = Math.min(262, (areaW - gap * 2) / 3), ch = Math.min(340, H * 0.56);
    const total = cw * ups.length + gap * (ups.length - 1);
    const x0 = left + (areaW - total) / 2;
    const cy = Math.max(H * 0.2 + 40, H * 0.55 - ch / 2);
    const mid = x0 + total / 2;

    // 見出し
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hk = easeOutBack(t / 0.4);
    ctx.save();
    ctx.translate(mid, cy - 62); ctx.scale(hk, hk);
    ctx.font = font(Math.min(40, W * 0.04), 900);
    this.logoText(ctx, 'レベルアップ！', 0, 0, Math.min(40, W * 0.04));
    ctx.restore();
    ctx.font = font(14, 700); ctx.fillStyle = `rgba(236,228,255,${a})`;
    ctx.fillText(`Lv ${g.stats.level} — わざを ひとつ えらんでね${g.levelUpQueue > 0 ? `（あと ${g.levelUpQueue}）` : ''}`, mid, cy - 26);

    // ネムのセリフ
    if (this.lvl.line) {
      const bk = easeOutBack((t - 0.25) / 0.35);
      if (bk > 0) {
        ctx.save();
        ctx.globalAlpha = clamp((t - 0.25) / 0.2, 0, 1);
        ctx.font = font(16, 800);
        const tw = ctx.measureText(this.lvl.line).width + 34;
        const bx = Math.max(12, nx - tw / 2 + (wide ? 30 : 60)), by = H - ph * 0.98 - 36;
        ctx.translate(bx + tw / 2, by); ctx.scale(bk, bk); ctx.translate(-(bx + tw / 2), -by);
        ctx.fillStyle = 'rgba(252,249,255,0.96)'; ctx.shadowColor = 'rgba(180,160,255,0.6)'; ctx.shadowBlur = 14;
        rr(ctx, bx, by - 20, tw, 40, 20); ctx.fill(); ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.moveTo(bx + tw * 0.4, by + 18); ctx.lineTo(bx + tw * 0.36, by + 32); ctx.lineTo(bx + tw * 0.52, by + 18); ctx.fill();
        ctx.fillStyle = C.ink; ctx.textAlign = 'center';
        ctx.fillText(this.lvl.line, bx + tw / 2, by + 1);
        ctx.restore();
      }
    }

    // カード
    const m = g.input?.mouse || { x: -1, y: -1 };
    this.cards = [];
    ups.forEach((u, i) => {
      const k = easeOutBack((t - 0.1 - i * 0.08) / 0.4);
      const x = x0 + i * (cw + gap), y = cy;
      const rect = { x, y, w: cw, h: ch };
      this.cards.push(rect);
      if (k <= 0) return;
      const hover = !this.touch && g.levelUpLock <= 0 && m.x >= x && m.x <= x + cw && m.y >= y && m.y <= y + ch;
      this.drawCard(ctx, u, i, x, y + (1 - k) * 50 - (hover ? 8 : 0), cw, ch, clamp(k, 0, 1), hover, false, u.id === ups.pin);
    });

    ctx.font = font(13, 700); ctx.fillStyle = `rgba(214,200,255,${0.8 * a})`; ctx.textAlign = 'center';
    ctx.fillText(this.touch ? 'タップで えらぶ' : '1 / 2 / 3 キー か クリックで えらぶ（R：ねがえり）', mid, cy + ch + 30);
    this.drawRerollButton(ctx, x0 + total - 170, cy + ch + 50, 170, 50);
    ctx.restore();
  }

  /**
   * 縦長：上 35% は読むだけ（ネムのカットイン・見出し・のこり回数）。カードは 37〜86%、
   * いちばん下（親指の届くところ）に「ねがえり」。カードはまるごと 1 タップで決まる。
   */
  drawLevelUpPortrait(ctx, ups, t, a) {
    const g = this.game, W = this.W, H = this.H, k = this.dpk;
    const topH = H * 0.3;
    const nk = easeOutCubic((t - 0.05) / 0.4);
    ctx.save();
    ctx.globalAlpha = nk;
    const band = () => {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, topH - 18);
      for (let x = W; x >= 0; x -= 20) ctx.lineTo(x, topH - 12 + Math.sin(x * 0.05 + this.t * 2) * 5);
      ctx.closePath();
    };
    band();
    const bg = ctx.createLinearGradient(0, 0, 0, topH);
    bg.addColorStop(0, 'rgba(34,26,72,0.94)'); bg.addColorStop(1, 'rgba(92,74,150,0.9)');
    ctx.fillStyle = bg; ctx.fill();
    ctx.save(); band(); ctx.clip();
    const nx = W * 0.2 - (1 - nk) * W * 0.4;
    try { drawNemuFramed(ctx, nx, this.safeT + (topH - this.safeT) * 0.52, (topH - this.safeT) * 0.66, this.lvl.expr, this.t); } catch { /* noop */ }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = W; x >= 0; x -= 20) { const yy = topH - 12 + Math.sin(x * 0.05 + this.t * 2) * 5; x === W ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); }
    ctx.stroke();
    ctx.restore();

    // 見出し（右側）。しんかがあれば「しんか！」
    const evo = ups[0]?.rarity === 'evolution';
    const hx = W * 0.64, hy = this.safeT + (topH - this.safeT) * 0.3;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const hs = Math.min(38, W * 0.07);
    const hk = easeOutBack(t / 0.4);
    ctx.save();
    ctx.translate(hx, hy); ctx.scale(hk, hk);
    ctx.font = font(hs, 900);
    this.logoText(ctx, evo ? 'しんか できる！' : 'レベルアップ！', 0, 0, hs);
    ctx.restore();
    ctx.font = font(14, 700); ctx.fillStyle = `rgba(236,228,255,${a})`;
    const left = g.levelUpQueue > 0 ? `　あと ${g.levelUpQueue}` : '';
    ctx.fillText(`Lv ${g.stats.level}　わざを ひとつ えらんでね${left}`, hx, hy + hs * 0.9, W * 0.6);
    if (this.lvl.line) {
      const bk = easeOutBack((t - 0.25) / 0.35);
      if (bk > 0) {
        ctx.save();
        ctx.globalAlpha = clamp((t - 0.25) / 0.2, 0, 1);
        ctx.font = font(15, 800);
        const tw = Math.min(ctx.measureText(this.lvl.line).width + 34, W * 0.6);
        const by = hy + hs * 0.9 + 40, bx = hx - tw / 2;
        ctx.translate(hx, by); ctx.scale(bk, bk); ctx.translate(-hx, -by);
        ctx.fillStyle = 'rgba(252,249,255,0.96)'; ctx.shadowColor = 'rgba(180,160,255,0.6)'; ctx.shadowBlur = 14;
        rr(ctx, bx, by - 18, tw, 36, 18); ctx.fill(); ctx.shadowBlur = 0;
        ctx.beginPath(); ctx.moveTo(bx + 4, by - 6); ctx.lineTo(bx - 14, by + 2); ctx.lineTo(bx + 6, by + 8); ctx.fill();
        ctx.fillStyle = C.ink;
        ctx.fillText(this.lvl.line, hx, by + 1, tw - 20);
        ctx.restore();
      }
    }

    // カード（縦並び・横長）：37% 〜 下のボタンの上
    const btnH = Math.max(48 * k, 52), bottomY = H - this.safeB - 10 * k - btnH;
    const gap = 12;
    const cw = Math.min(W - 28, 600), x = (W - cw) / 2;
    const top = H * 0.37, bottom = bottomY - 14;
    const ch = Math.min(220, (bottom - top - gap * 2) / 3);
    const total = ch * ups.length + gap * (ups.length - 1);
    const y0 = bottom - total;
    const m = g.input?.mouse || { x: -1, y: -1 };
    const flip = this.reroll?.where === 'levelup' ? clamp(this.reroll.t / 0.35, 0, 1) : 1;
    this.cards = [];
    ups.forEach((u, i) => {
      const kk = easeOutBack((t - 0.1 - i * 0.08) / 0.4);
      const y = y0 + i * (ch + gap);
      this.cards.push({ x, y, w: cw, h: ch });
      if (kk <= 0) return;
      const hover = !this.touch && g.levelUpLock <= 0 && m.x >= x && m.x <= x + cw && m.y >= y && m.y <= y + ch;
      ctx.save();
      if (flip < 1 && u.id !== ups.pin) { const f = Math.abs(Math.cos(flip * Math.PI)); ctx.translate(x + cw / 2, 0); ctx.scale(1, 1); ctx.translate(-(x + cw / 2), 0); ctx.translate(0, y + ch / 2); ctx.scale(1, Math.max(0.05, f)); ctx.translate(0, -(y + ch / 2)); }
      this.drawCard(ctx, u, i, x + (1 - kk) * 60, y - (hover ? 4 : 0), cw, ch, clamp(kk, 0, 1), hover, true, u.id === ups.pin);
      ctx.restore();
    });
    // いちばん下：ねがえり（右）と ヒント（左）
    this.drawRerollButton(ctx, W - 14 - 160 * Math.min(1, k), bottomY, 160 * Math.min(1, k), btnH);
    ctx.font = font(13, 700); ctx.fillStyle = `rgba(214,200,255,${0.8 * a})`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(this.touch ? 'カードを タップで えらぶ' : '1 / 2 / 3 キー か クリック（R：ねがえり）', 16, bottomY + btnH / 2, W - 200 * Math.min(1, k));
  }

  /** ねがえり（レベルアップの引き直し）ボタン。のこり回数と、跳ねるひつじ */
  drawRerollButton(ctx, x, y, w, h) {
    const g = this.game, n = g.rerolls ?? 0, can = n > 0;
    const r = { x, y, w, h };
    this.lvRerollR = can ? r : null;
    const hov = can && !this.touch && hit(r, input.mouse.x, input.mouse.y);
    ctx.save();
    ctx.globalAlpha = can ? 1 : 0.45;
    ctx.fillStyle = hov ? 'rgba(70,56,140,0.95)' : 'rgba(28,22,64,0.85)'; rr(ctx, x, y, w, h, h / 2); ctx.fill();
    ctx.strokeStyle = can ? 'rgba(255,246,216,0.8)' : 'rgba(214,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
    const R0 = h * 0.3;
    const hop = this.reroll?.where === 'levelup' ? Math.sin(clamp(this.reroll.t / 0.5, 0, 1) * Math.PI) * h * 0.6 : 0;
    drawUpgradeIcon(ctx, { icon: 'sheep', color: '#fbf7ff', rarity: 'common' }, x + h * 0.55, y + h / 2 - hop, R0, this.t);
    ctx.fillStyle = '#f4eeff'; ctx.font = font(15, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('ねがえり', x + h * 0.55 + R0 + 10, y + h / 2 - 7);
    ctx.font = font(11.5, 800); ctx.fillStyle = can ? '#ffe9a8' : '#a99cc8';
    ctx.fillText(can ? `のこり ${n}` : 'もうない', x + h * 0.55 + R0 + 10, y + h / 2 + 11);
    ctx.restore();
  }

  drawCard(ctx, u, i, x, y, w, h, k, hover, horiz = false, pinned = false) {
    const g = this.game;
    const evo = u.rarity === 'evolution';
    const rar = RARITY[u.rarity] || RARITY.common;
    const lv = g.upgradeLevels?.[u.id] || 0;
    ctx.save();
    ctx.globalAlpha = k;
    const s = hover ? (horiz ? 1.02 : 1.04) : 1;
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(s, s); ctx.translate(-(x + w / 2), -(y + h / 2));
    // 影と光
    ctx.shadowColor = evo ? 'rgba(255,217,138,0.9)' : hover ? 'rgba(220,200,255,0.9)' : 'rgba(10,6,30,0.5)';
    ctx.shadowBlur = evo ? 28 + Math.sin(this.t * 4) * 8 : hover ? 26 : 14;
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    if (evo) { bg.addColorStop(0, '#fffaf0'); bg.addColorStop(1, '#ffe6b0'); }
    else if (u.rarity === 'rare') { bg.addColorStop(0, '#f6fbff'); bg.addColorStop(1, '#dcd8fb'); }
    else if (u.rarity === 'fallback') { bg.addColorStop(0, '#fff8fb'); bg.addColorStop(1, '#f6dcea'); }
    else { bg.addColorStop(0, '#fbf8ff'); bg.addColorStop(1, '#e6ddfb'); }
    ctx.fillStyle = bg; rr(ctx, x, y, w, h, 24); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = evo ? 4 : 3; ctx.strokeStyle = evo ? '#f2c26b' : rar.color; rr(ctx, x, y, w, h, 24); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; rr(ctx, x + 5, y + 5, w - 10, h - 10, 20); ctx.stroke();

    // しんかの星飾り
    if (evo) {
      for (let j = 0; j < 7; j++) {
        const sx = x + 16 + ((j * 97) % (w - 32)), sy = y + 14 + ((j * 61) % (h - 28));
        sparkle(ctx, sx, sy, 4 + (j % 3) * 2, '#ffd98a', 0.4 + 0.6 * Math.abs(Math.sin(this.t * 2.5 + j)));
      }
    } else if (u.rarity === 'rare') {
      for (let j = 0; j < 3; j++) sparkle(ctx, x + w - 24 - j * 16, y + h - 20 - (j % 2) * 10, 4, '#a8d8ff', 0.5 + 0.5 * Math.sin(this.t * 3 + j));
    }

    // 番号（タッチ時はキー表記なし）
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (!this.touch) {
      ctx.fillStyle = evo ? '#f2c26b' : '#b9a2ee';
      ctx.beginPath(); ctx.arc(x + 24, y + 24, 14, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = font(15, 900);
      ctx.fillText(String(i + 1), x + 24, y + 25);
    }
    // レア度
    const label = evo ? '★ しんか ★' : rar.label;
    ctx.font = font(11.5, 800);
    const lw = ctx.measureText(label).width + 18;
    ctx.fillStyle = evo ? '#f2c26b' : u.rarity === 'rare' ? '#8ec6f5' : u.rarity === 'fallback' ? '#e9a7c4' : '#b9a2ee';
    rr(ctx, x + w - lw - 14, y + 14, lw, 20, 10); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(label, x + w - lw / 2 - 14, y + 24.5);

    // ピン：しんかへの道（引き直しても残る）
    if (pinned && !evo) {
      ctx.font = font(11, 900);
      const pl = '📌 しんかへの道', pw = ctx.measureText(pl).width + 16;
      ctx.fillStyle = '#e27aa5'; rr(ctx, x + w - lw - 14 - pw - 6, y + 14, pw, 20, 10); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(pl, x + w - lw - 14 - pw / 2 - 6, y + 24.5);
    }
    if (horiz) { this.drawCardBodyHoriz(ctx, u, x, y, w, h, hover, evo, lv); ctx.restore(); return; }
    // アイコン
    const iy = y + 74;
    drawUpgradeIcon(ctx, u, x + w / 2, iy, 30 + (hover ? 2 : 0), this.t);
    // 名前
    ctx.fillStyle = evo ? '#8a5a12' : C.ink;
    let ns = 20;
    ctx.font = font(ns, 900);
    while (ctx.measureText(u.name).width > w - 24 && ns > 13) ctx.font = font(--ns, 900);
    ctx.fillText(u.name, x + w / 2, y + 128);
    // Lv
    ctx.font = font(12.5, 800);
    if (evo) { ctx.fillStyle = '#c08a2a'; ctx.fillText('ゆめが ひとつに とけあう…', x + w / 2, y + 152); }
    else if (u.rarity === 'fallback') { ctx.fillStyle = '#c07a9a'; ctx.fillText('おまけ', x + w / 2, y + 152); }
    else if (lv === 0) { ctx.fillStyle = '#e27aa5'; ctx.fillText('✦ あたらしい ✦', x + w / 2, y + 152); }
    else {
      ctx.fillStyle = C.inkSoft; ctx.fillText(`Lv ${lv} → ${lv + 1}`, x + w / 2, y + 152);
    }
    if (!evo && u.maxLevel <= 8 && u.rarity !== 'fallback') {
      const n = u.maxLevel, pw = 14;
      for (let j = 0; j < n; j++) {
        const px = x + w / 2 - ((n - 1) * pw) / 2 + j * pw, py = y + 170;
        const on = j < lv, next = j === lv;
        starPath(ctx, px, py, 5.5, 2.6);
        ctx.fillStyle = on ? '#b9a2ee' : next ? (Math.sin(this.t * 6) > 0 ? '#f5b5c8' : '#fbd9e6') : 'rgba(185,162,238,0.25)';
        ctx.fill();
      }
    }
    // 説明
    ctx.font = font(13.5, 700); ctx.fillStyle = evo ? '#7a5418' : '#5a4a88'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const text = typeof u.desc === 'function' ? u.desc(lv) : String(u.desc ?? '');
    const lines = wrapText(ctx, text, w - 36);
    const lh = 20;
    const dy = y + 188;
    lines.slice(0, Math.floor((h - (dy - y) - 34) / lh) + 1).forEach((ln, j) => ctx.fillText(ln, x + 18, dy + j * lh));
    // 進化素材
    if (evo && u.requires) {
      const names = Object.keys(u.requires).map((id) => getUpgrade(id)?.name || id).join(' ＋ ');
      ctx.font = font(11, 700); ctx.fillStyle = '#b08840'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(names, x + w / 2, y + h - 16);
    } else {
      const rc = this.recipeLine(u);
      if (rc) {
        ctx.font = font(10.5, 800); ctx.fillStyle = rc.ok ? '#b07a20' : '#7d6bb0'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        wrapText(ctx, rc.text, w - 24).slice(0, 2).forEach((ln, j, arr) => ctx.fillText(ln, x + w / 2, y + h - 12 - (arr.length - 1 - j) * 14));
      }
    }
    ctx.restore();
  }

  /** レベルアップのカードの「しんか」の一行（わざ → 相方のおまもり。持っていれば ✓） */
  recipeLine(u) {
    const e = u.kind === 'weapon' && u.rarity !== 'evolution' ? EVO_OF[u.id] : null;
    if (!e) return null;
    const has = (this.game.permLevels?.[e.partner] || 0) > 0;
    const pn = getUpgrade(e.partner)?.name;
    return { ok: has, text: has ? `★ おまもり『${pn}』あり：Lv${u.maxLevel} で『${e.name}』に しんか！` : `しんか：Lv${u.maxLevel} ＋ おまもり『${pn}』→『${e.name}』` };
  }

  drawCardBodyHoriz(ctx, u, x, y, w, h, hover, evo, lv) {
    const ix = x + 62, iy = y + Math.min(h * 0.45, 96);
    drawUpgradeIcon(ctx, u, ix, iy, 32 + (hover ? 2 : 0), this.t);
    const tx = x + 116, tw = w - 116 - 20;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = evo ? '#8a5a12' : C.ink;
    let ns = 20;
    ctx.font = font(ns, 900);
    while (ctx.measureText(u.name).width > tw - 70 && ns > 13) ctx.font = font(--ns, 900);
    ctx.fillText(u.name, tx, y + (h < 170 ? 44 : 50));
    ctx.font = font(12.5, 800);
    let ly = y + (h < 170 ? 66 : 76);
    if (evo) { ctx.fillStyle = '#c08a2a'; ctx.fillText('ゆめが ひとつに とけあう…', tx, ly); }
    else if (u.rarity === 'fallback') { ctx.fillStyle = '#c07a9a'; ctx.fillText('おまけ', tx, ly); }
    else {
      ctx.fillStyle = lv === 0 ? '#e27aa5' : C.inkSoft;
      const lt = lv === 0 ? '✦ あたらしい ✦' : `Lv ${lv} → ${lv + 1}`;
      ctx.fillText(lt, tx, ly);
      if (u.maxLevel <= 8) {
        const off = ctx.measureText(lt).width + 16;
        for (let j = 0; j < u.maxLevel; j++) {
          starPath(ctx, tx + off + j * 14, ly, 5.5, 2.6);
          ctx.fillStyle = j < lv ? '#b9a2ee' : j === lv ? (Math.sin(this.t * 6) > 0 ? '#f5b5c8' : '#fbd9e6') : 'rgba(185,162,238,0.25)';
          ctx.fill();
        }
      }
    }
    const compact = h < 170;
    ctx.font = font(compact ? 13 : 14, 700); ctx.fillStyle = evo ? '#7a5418' : '#5a4a88'; ctx.textBaseline = 'top';
    const text = typeof u.desc === 'function' ? u.desc(lv) : String(u.desc ?? '');
    const lines = wrapText(ctx, text, tw);
    const recipe = this.recipeLine(u);
    const lh = compact ? 18 : 21, dy = y + (compact ? 86 : 96);
    const maxLines = Math.max(1, Math.floor((h - (dy - y) - (evo || recipe ? 28 : 12)) / lh));
    lines.slice(0, maxLines).forEach((ln, j) => ctx.fillText(ln, tx, dy + j * lh));
    if (recipe && !evo) {
      ctx.font = font(11.5, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = recipe.ok ? '#b07a20' : '#7d6bb0';
      ctx.fillText(recipe.text, x + 18, y + h - 12, w - 36);
    }
    if (evo && u.requires) {
      const names = Object.keys(u.requires).map((id) => getUpgrade(id)?.name || id).join(' ＋ ');
      ctx.font = font(11, 700); ctx.fillStyle = '#b08840'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(names, x + w / 2, y + h - 14);
    }
  }

  // ---- ポーズ（下からのシート：この戦闘の わざ・おまもり・設定・つづける） ---------------------------------
  drawPause(ctx) {
    const W = this.W, H = this.H, g = this.game, k = this.dpk;
    ctx.save();
    ctx.fillStyle = 'rgba(16,12,40,0.8)'; ctx.fillRect(0, 0, W, H);
    const port = this.portrait;
    this.pauseHits = [];
    const RU = this.runUI;
    RU.hits = [];
    // 上：見出し（読むだけ）
    const ty = (port ? this.safeT : 0) + 50;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = font(36, 900);
    this.logoText(ctx, 'ひとやすみ…', W / 2, ty, 36);
    for (let i = 0; i < 3; i++) {
      const kk = (this.t * 0.5 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(kk * Math.PI);
      ctx.font = font(18 + i * 6, 800); ctx.fillStyle = '#cbb8f0';
      ctx.fillText('z', W / 2 + 130 + i * 16, ty - 20 - kk * 40 - i * 10);
    }
    ctx.globalAlpha = 1;
    // この戦闘の わざ（レベルアップで育てたもの）
    const sw = Math.min(W - 24, 640), sx = (W - sw) / 2;
    let y = ty + 36;
    const weapons = this.buildList().filter((o) => o.u.kind === 'weapon');
    ctx.save();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = font(13, 900); ctx.fillStyle = '#ffd9e6';
    ctx.fillText('この戦闘の わざ', sx + 6, y);
    let xx = sx + 6;
    y += 30;
    if (!weapons.length) { ctx.font = font(12.5, 700); ctx.fillStyle = 'rgba(214,200,255,0.75)'; ctx.fillText('（レベルアップで わざが ふえるよ。戦闘が おわると 0 に もどる）', xx, y, sw - 12); }
    for (const { u, lv } of weapons) {
      if (xx > sx + sw - 50) break;
      drawUpgradeIcon(ctx, u, xx + 18, y, 16, this.t);
      ctx.font = font(10.5, 900); ctx.fillStyle = u.rarity === 'evolution' ? C.gold : '#fff6d8';
      ctx.fillText(u.rarity === 'evolution' ? '★' : `Lv${lv}`, xx + 30, y + 13);
      xx += 56;
    }
    ctx.restore();
    y += 30;
    // おまもり と しんかのレシピ
    const bpH = RU.drawBuildPanel(ctx, sx, y, sw);
    y += bpH + 12;
    // 下：設定とボタン（親指のとどくところ）
    const bh = Math.max(44, 48 * k), bhMain = Math.max(50, 56 * k);
    const bottom = H - this.safeB - 10 * k;
    const sheetH = bh * 2 + 24 + 44 + bhMain + bh + 46;
    const sy = Math.max(y, bottom - sheetH);
    ctx.save();
    ctx.fillStyle = 'rgba(28,22,64,0.96)'; rr(ctx, sx - 4, sy - 10, sw + 8, H - sy + 20, 24); ctx.fill();
    ctx.strokeStyle = 'rgba(214,200,255,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.restore();
    const S = g.settings || {};
    const seg = (label, y0, opts, cur, set) => {
      ctx.save();
      ctx.font = font(13, 900); ctx.fillStyle = '#e8dcff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, sx + 12, y0 + 9);   // 見出しは上の行（ボタンと重ならない）
      ctx.restore();
      const lx = sx + 4, lw = sw - 8, w1 = lw / opts.length;
      opts.forEach(([val, name], i) => {
        const r = { x: lx + i * w1 + 3, y: y0 + 22, w: w1 - 6, h: bh };
        this.drawPill(ctx, r, name, { noIcon: true, size: 13.5, light: cur === val, focus: !this.touch && hit(r, input.mouse.x, input.mouse.y) });
        this.pauseHits.push({ r, fn: () => { set(val); g.audio.play('select'); } });
      });
    };
    let yy = sy;
    seg('持つ手', yy, [['right', 'みぎ手'], ['left', 'ひだり手']], S.hand || 'right', (v) => g.setSetting('hand', v));
    yy += bh + 32;
    seg('流れ星の タイミング', yy, [['normal', 'ふつう'], ['easy', 'ゆるめ'], ['auto', 'いつも成功']], S.timing || 'normal', (v) => g.setSetting('timing', v));
    yy += bh + 36;
    const rr0 = { x: sx + 10, y: yy, w: sw - 20, h: bhMain };
    this.pauseBtns.resume = rr0;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    ctx.save();
    ctx.shadowColor = 'rgba(255,233,168,0.8)'; ctx.shadowBlur = 8 + pulse * 10;
    ctx.fillStyle = '#fff6e0'; rr(ctx, rr0.x, rr0.y, rr0.w, rr0.h, rr0.h / 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = C.gold; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = C.ink; ctx.font = font(18, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('つづける', rr0.x + rr0.w / 2, rr0.y + rr0.h / 2 + 1);
    ctx.restore();
    yy += bhMain + 8;
    if (g.run) {
      const lt = this.confirmTitle > 0 ? 'ほんとうに タイトルへ？（もう一度）' : 'タイトルへ（あとで つづきから）';
      ctx.font = font(13, 800);
      const w2 = Math.max(220, ctx.measureText(lt).width + 36);
      this.pauseBtns.title = { x: W / 2 - w2 / 2, y: yy, w: w2, h: bh };
      this.drawPill(ctx, this.pauseBtns.title, lt, { noIcon: true, size: 13, dim: this.confirmTitle <= 0 });
    } else this.pauseBtns.title = null;
    if (!this.touch) {
      ctx.font = font(12, 700); ctx.fillStyle = 'rgba(214,200,255,0.7)'; ctx.textAlign = 'center';
      ctx.fillText('P / Esc / Enter：つづける', W / 2, Math.min(H - 8, yy + bh + 14));
    }
    this.runUI.drawSlotTooltip(ctx);
    ctx.restore();
  }

  /** ポーズの入力。'resume' | 'title' | null */
  pauseAction(inp) {
    const m = inp.mouse, B = this.pauseBtns;
    if (this.confirmTitle > 0) this.confirmTitle -= 1 / 60;
    if (inp.wasPressed('KeyP', 'Escape', 'Enter')) return 'resume';
    if (m.clicked) {
      if (B.resume && hit(B.resume, m.x, m.y, 6)) return 'resume';
      if (B.title && hit(B.title, m.x, m.y, 6)) {
        if (this.confirmTitle > 0) return 'title';
        this.confirmTitle = 2.5; return null;
      }
      const ph = (this.pauseHits || []).find((x) => hit(x.r, m.x, m.y, 4));
      if (ph) { ph.fn(); return null; }
      // 枠の上は説明を見るだけ（つづけない）
      const h = [...this.runUI.hits].reverse().find((x) => hit(x.r, m.x, m.y, 4));
      if (h) { h.fn(); return null; }
      this.runUI.infoSlot = null;
    }
    return null;
  }

  // ---- 結果画面のセリフと入力 -----------------------------------------------
  makeEnd(victory) {
    const g = this.game, r = g.lastResult || {};
    let key, expr;
    if (victory) { key = r.firstVictory ? 'firstVictory' : r.anyRecord ? 'newRecord' : 'victory'; expr = 'happy'; }
    else if (r.anyRecord) { key = 'newRecord'; expr = 'smile'; }
    else if (g.stats?.bossSpawned) { key = 'nearBoss'; expr = 'pout'; }
    else if ((g.time ?? 0) < 60) { key = 'shortRun'; expr = 'sleepy'; }
    else if (r.unlocks?.length) { key = 'memory'; expr = 'smile'; }
    else { key = 'gameover'; expr = 'teary'; }
    const line = pick(LINES?.[key], pick(LINES?.[victory ? 'victory' : 'gameover'], '…'));
    return { t: 0, line, expr, res: r };
  }

  /** 結果画面の入力。'retry' | 'title' | null */
  endAction(inp) {
    const m = inp.mouse;
    if (inp.wasPressed('Escape', 'KeyT')) return 'title';
    if (inp.wasPressed('Enter', 'Space')) return 'retry';
    if (m.clicked) return hit(this.endBtns.title, m.x, m.y, 8) ? 'title' : 'retry';
    return null;
  }

  /** 新しく増えたおもいでのお知らせ（高さを返す） */
  drawUnlockBanner(ctx, cx, y, w, a, light) {
    const ids = this.end.res?.unlocks || [];
    if (!ids.length || a <= 0) return 0;
    const names = ids.map((id) => MEMORIES.find((m) => m.id === id)?.title).filter(Boolean);
    const text = `おもいでが ふえた：『${names[0]}』${names.length > 1 ? ` ほか${names.length - 1}つ` : ''}`;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(14, 800);
    const bw = Math.min(w, ctx.measureText(text).width + 64), h = 34;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    ctx.shadowColor = 'rgba(255,143,176,0.6)'; ctx.shadowBlur = 6 + pulse * 8;
    ctx.fillStyle = light ? 'rgba(255,240,246,0.92)' : 'rgba(90,50,110,0.85)';
    rr(ctx, cx - bw / 2, y, bw, h, h / 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,170,200,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#ff8fb0'; heartPath(ctx, cx - bw / 2 + 22, y + h / 2 - 1, 7); ctx.fill();
    ctx.fillStyle = light ? C.ink : '#fff0f6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + 8, y + h / 2 + 1, bw - 50);
    ctx.restore();
    return h + 12;
  }

  // ---- 統計とビルド ---------------------------------------------------------
  drawResults(ctx, cx, y, w, alpha, withStats = true, light = false, rec = null) {
    const g = this.game;
    const list = g.run ? this.permList() : this.buildList();
    ctx.save();
    ctx.globalAlpha = alpha;
    const ink = light ? C.ink : '#ece4ff', sub = light ? '#7a68aa' : '#cbb8f0';
    let yy = y;
    const best = rec ? loadSave() : null;
    const panelH = (withStats ? (rec ? 108 : 92) : 0) + 40 + Math.max(1, Math.ceil(list.length / 2)) * 26 + 16;
    ctx.fillStyle = light ? 'rgba(255,252,255,0.65)' : 'rgba(28,22,64,0.55)';
    rr(ctx, cx - w / 2, yy, w, panelH, 24); ctx.fill();
    ctx.strokeStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(214,200,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    yy += 18;
    if (withStats) {
      const run = g.run, rs = run?.stats;
      const fl = run ? Math.max(0, (run.victory ? RUN.FLOORS : (RUN.nodeById(run, run.cur ?? run.at)?.f ?? 0)) + 1) : 0;
      const items = run ? [
        ['がんばった時間', fmt(rs.time), 'time', best && fmt(best.bestTime)],
        ['すすんだ階', `${fl} / ${RUN.FLOORS + 1}`, null, null],
        ['はらった悪夢', `${rs.kills}`, 'kills', best && `${best.bestKills}`],
        ['最大コンボ', `${rs.maxCombo ?? 0}`, 'combo', best && `${best.bestCombo}`],
      ] : [
        ['がんばった時間', fmt(g.time ?? 0), 'time', best && fmt(best.bestTime)],
        ['レベル', `Lv ${g.stats.level}`, null, best && `Lv ${best.bestLevel}`],
        ['はらった悪夢', `${g.stats.kills}`, 'kills', best && `${best.bestKills}`],
        ['最大コンボ', `${g.stats.maxCombo ?? 0}`, 'combo', best && `${best.bestCombo}`],
      ];
      const cw = (w - 32) / 4;
      items.forEach(([k, v, rk, b], i) => {
        const x = cx - w / 2 + 16 + cw * i + cw / 2;
        const isNew = !!(rec && rk && rec.newRecords?.[rk]);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.font = font(11.5, 700); ctx.fillStyle = sub; ctx.fillText(k, x, yy, cw - 4);
        ctx.font = font(24, 900);
        if (isNew) {
          ctx.save();
          ctx.shadowColor = 'rgba(255,217,138,0.9)'; ctx.shadowBlur = 10 + 6 * Math.sin(this.t * 4);
          ctx.fillStyle = light ? '#c48a1c' : C.gold; ctx.fillText(v, x, yy + 20);
          ctx.restore();
          // NEW! ベスト更新（ピンクの札）
          ctx.save();
          ctx.font = font(10.5, 900);
          const lbl = 'NEW! ベスト更新', lw2 = Math.min(cw - 6, ctx.measureText(lbl).width + 14);
          const sc = 1 + 0.06 * Math.sin(this.t * 5);
          ctx.translate(x, yy + 56); ctx.scale(sc, sc);
          ctx.fillStyle = '#ff8fb0'; rr(ctx, -lw2 / 2, -8, lw2, 16, 8); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(lbl, 0, 0.5, lw2 - 8);
          ctx.restore();
        } else {
          ctx.fillStyle = ink; ctx.fillText(v, x, yy + 20);
          if (rec && b) { ctx.font = font(11, 700); ctx.fillStyle = sub; ctx.fillText(`ベスト ${b}`, x, yy + 50, cw - 4); }
        }
      });
      yy += rec ? 82 : 66;
      ctx.strokeStyle = light ? 'rgba(185,162,238,0.4)' : 'rgba(214,200,255,0.2)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - w / 2 + 24, yy); ctx.lineTo(cx + w / 2 - 24, yy); ctx.stroke();
      yy += 10;
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = font(12.5, 800); ctx.fillStyle = sub;
    ctx.fillText('ネムのゆめ（ビルド）', cx - w / 2 + 22, yy + 8);
    yy += 28;
    if (!list.length) { ctx.font = font(13, 700); ctx.fillStyle = ink; ctx.fillText('まだなにもない…', cx - w / 2 + 22, yy + 6); }
    list.forEach(({ u, lv }, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = cx - w / 2 + 30 + col * (w / 2 - 10), y2 = yy + row * 26 + 6;
      drawUpgradeIcon(ctx, u, x, y2, 10, this.t);
      ctx.font = font(13, 700); ctx.fillStyle = u.rarity === 'evolution' ? (light ? '#b07a20' : '#ffe0a0') : ink;
      ctx.fillText(u.name, x + 16, y2 + 1);
      if (u.rarity !== 'evolution') {
        const nw = ctx.measureText(u.name).width;
        ctx.font = font(11, 800); ctx.fillStyle = sub;
        ctx.fillText(lv >= u.maxLevel ? 'MAX' : `Lv${lv}`, x + 22 + nw, y2 + 1);
      }
    });
    ctx.restore();
    return panelH;
  }

  drawEndPrompt(ctx, x, y, light) {
    const g = this.game;
    this.endBtns = {};
    if ((g.endTimer ?? 0) < 0.8) return;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    const tch = this.touch || this.portrait;
    ctx.save();
    ctx.globalAlpha = clamp(((g.endTimer ?? 0) - 0.8) / 0.4, 0, 1);
    ctx.font = font(18, 800);
    const label = 'もういちど';
    const bw = ctx.measureText(label).width + 64;
    ctx.font = font(15, 800);
    const tl = 'タイトルへ', tw = ctx.measureText(tl).width + 40, gap = 14;
    const x0 = x - (bw + gap + tw) / 2;
    ctx.font = font(18, 800);
    ctx.shadowColor = light ? 'rgba(255,200,150,0.8)' : 'rgba(203,184,240,0.8)'; ctx.shadowBlur = 8 + pulse * 14;
    ctx.fillStyle = light ? '#fffaf0' : '#f4eeff';
    rr(ctx, x0, y - 22, bw, 44, 22); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x0 + bw / 2, y + 1);
    sparkle(ctx, x0 + 20, y, 5 + pulse * 2, '#c9a8ff');
    this.endBtns.retry = { x: x0, y: y - 22, w: bw, h: 44 };
    this.endBtns.title = { x: x0 + bw + gap, y: y - 19, w: tw, h: 38 };
    const hov = !tch && hit(this.endBtns.title, input.mouse.x, input.mouse.y);
    this.drawPill(ctx, this.endBtns.title, tl, { light, focus: hov, noIcon: true });
    if (!tch && y + 36 < this.H) {
      ctx.font = font(11.5, 700); ctx.fillStyle = light ? 'rgba(74,58,120,0.75)' : 'rgba(214,200,255,0.7)';
      ctx.textAlign = 'center';
      ctx.fillText('Enter / クリック：もういちど　　Esc：タイトルへ', x, y + 38);
    }
    ctx.restore();
  }

  drawLineBubble(ctx, text, x, y, a) {
    if (!text || a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(17, 800);
    const maxW = this.portrait ? this.W * 0.8 : Math.max(260, this.W * 0.3);
    const lines = wrapText(ctx, text, maxW);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 36;
    const lh = 24, h = lines.length * lh + 20;
    const bx = clamp(x - tw / 2, 8, this.W - tw - 8);
    ctx.fillStyle = 'rgba(252,249,255,0.95)'; ctx.shadowColor = 'rgba(180,160,255,0.5)'; ctx.shadowBlur = 14;
    rr(ctx, bx, y + 22 - h, tw, h, Math.min(22, h / 2)); ctx.fill(); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(x + tw * 0.15, y + 20); ctx.lineTo(x + tw * 0.25, y + 36); ctx.lineTo(x + tw * 0.3, y + 20); ctx.fill();
    ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, bx + tw / 2, y + 22 - h + 10 + lh * (i + 0.5) + 1));
    ctx.restore();
  }

  /** ゲームオーバー/勝利のレイアウト（横長：左に結果・右にネム／縦長：上に結果・下にネム） */
  endLayout() {
    const W = this.W, H = this.H;
    if (this.portrait) {
      const ph = H * 0.46;
      return { port: true, ph, nx: W * 0.5, cx: W / 2, titleY: H * 0.075, resY: H * 0.075 + 80, resW: W * 0.92,
        bx: W * 0.5, by: H * 0.99 - ph - 18 };
    }
    const ph = H * 0.84;
    return { port: false, ph, nx: W * 0.76, cx: Math.min(W * 0.36, W * 0.76 - ph * 0.3 - 260), titleY: H * 0.17, resY: H * 0.3,
      resW: Math.min(500, W * 0.52), bx: W * 0.7, by: H * 0.99 - ph * 0.98 - 18 };
  }

  // ---- ゲームオーバー --------------------------------------------------------
  drawGameOver(ctx) {
    const W = this.W, H = this.H, t = this.end.t;
    const a = clamp(t / 1.0, 0, 1);
    ctx.save();
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, `rgba(10,8,30,${0.88 * a})`); bg.addColorStop(1, `rgba(40,28,80,${0.9 * a})`);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 舞い落ちる星屑
    for (let i = 0; i < 26; i++) {
      const k = (this.t * 0.05 + i * 0.137) % 1;
      sparkle(ctx, ((i * 0.381) % 1) * W, k * H, 2 + (i % 3), '#cbb8f0', a * 0.5 * Math.sin(k * Math.PI));
    }
    // ネム（teary）
    const L = this.endLayout();
    const ph = L.ph, nk = easeOutCubic((t - 0.2) / 0.8);
    ctx.save();
    ctx.globalAlpha = nk;
    try { drawNemuPortrait(ctx, L.nx, H * 0.99 + (1 - nk) * 30, ph, this.end.expr || 'teary', this.t); } catch { /* noop */ }
    ctx.restore();

    const cx = L.cx;
    const tk = clamp((t - 0.3) / 0.6, 0, 1);
    ctx.globalAlpha = tk;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = L.port ? Math.min(52, W * 0.085) : Math.min(52, W * 0.045);
    ctx.font = font(fs, 900);
    this.logoText(ctx, '目が覚めちゃった…', cx, L.titleY + (1 - tk) * 10, fs);
    ctx.font = font(14, 700); ctx.fillStyle = '#cbb8f0';
    ctx.fillText('星明かりが消えて、夢がほどけてしまった', cx, L.titleY + fs * 0.85);
    ctx.globalAlpha = 1;
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.6) / 0.5, 0, 1), true, false, this.end.res);
    const uH = this.drawUnlockBanner(ctx, cx, L.resY + pH + 14, L.resW, clamp((t - 1.0) / 0.4, 0, 1), false);
    this.drawEndPrompt(ctx, cx, Math.min(H - 48, L.resY + pH + uH + 44), false);
    this.drawLineBubble(ctx, this.end.line, L.bx, L.by, clamp((t - 0.9) / 0.4, 0, 1));
    ctx.restore();
  }

  // ---- 勝利 -------------------------------------------------------------------
  drawVictory(ctx) {
    const W = this.W, H = this.H, t = this.end.t;
    const a = clamp(t / 1.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2c2a6e'); bg.addColorStop(0.35, '#9c8ad8'); bg.addColorStop(0.65, '#f7bfd3'); bg.addColorStop(1, '#ffe6b5');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // 朝日
    const sunY = H * 1.05 - easeOutCubic(t / 3) * H * 0.18;
    const sunX = this.portrait ? W * 0.5 : W * 0.42;
    const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, H * 0.7);
    sg.addColorStop(0, 'rgba(255,250,225,0.95)'); sg.addColorStop(0.25, 'rgba(255,230,180,0.55)'); sg.addColorStop(1, 'rgba(255,220,200,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
    // 消えていく星
    for (const s of this.stars) {
      if (s.y > 0.4) continue;
      ctx.globalAlpha = a * clamp(1 - t / 4, 0, 1) * (0.4 + 0.6 * Math.sin(this.t * s.sp + s.p));
      ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.s * 0.7, 0, TAU); ctx.fill();
    }
    // 雲
    ctx.globalAlpha = a;
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = `rgba(255,${235 - i * 10},${240 - i * 10},${0.35 + i * 0.15})`;
      ctx.beginPath(); ctx.moveTo(0, H);
      const base = H * (0.82 + i * 0.06);
      for (let x = 0; x <= W + 60; x += 60) ctx.lineTo(x, base + Math.sin(x * 0.01 + i * 2 + this.t * 0.3) * 12 - Math.abs(Math.sin(x * 0.005 + i)) * 26);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // ネム（happy）
    const L = this.endLayout();
    const ph = L.ph, nk = easeOutBack((t - 0.4) / 0.7);
    ctx.save();
    ctx.globalAlpha = clamp((t - 0.4) / 0.4, 0, 1);
    try { drawNemuPortrait(ctx, L.nx, H * 0.99 + (1 - nk) * 40 + Math.sin(this.t * 2) * 3, ph, 'happy', this.t); } catch { /* noop */ }
    ctx.restore();

    const cx = L.cx;
    const tk = clamp((t - 0.5) / 0.6, 0, 1);
    ctx.globalAlpha = tk;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const fs = L.port ? Math.min(56, W * 0.1) : Math.min(56, W * 0.048);
    const vy = L.port ? L.titleY - fs * 0.2 : H * 0.14;
    ctx.font = font(fs, 900);
    this.logoText(ctx, '夜明け', cx, vy, fs);
    ctx.font = font(fs * 0.45, 900);
    this.logoText(ctx, 'おはよう、ネム。', cx, vy + fs * 0.9, fs * 0.45);
    for (let i = 0; i < 4; i++) sparkle(ctx, cx - fs * 2 + i * fs * 1.33, vy - fs * 0.7 + Math.sin(this.t * 2 + i) * 5, 6, '#fffaf0', 0.5 + 0.5 * Math.sin(this.t * 4 + i));
    ctx.globalAlpha = 1;
    const pH = this.drawResults(ctx, cx, L.resY, L.resW, clamp((t - 0.8) / 0.5, 0, 1), true, true, this.end.res);
    const uH = this.drawUnlockBanner(ctx, cx, L.resY + pH + 14, L.resW, clamp((t - 1.2) / 0.4, 0, 1), true);
    this.drawEndPrompt(ctx, cx, Math.min(H - 48, L.resY + pH + uH + 44), true);
    this.drawLineBubble(ctx, this.end.line, L.bx, L.by, clamp((t - 1.1) / 0.4, 0, 1));
    ctx.restore();
  }
}
