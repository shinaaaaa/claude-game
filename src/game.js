import { input, attachInput } from './input.js';
import { compact, dist2 } from './util.js';
import { Player } from './player.js';
import { WaveDirector } from './enemies.js';
import { FX } from './fx.js';
import { AudioManager } from './audio.js';
import { UI } from './ui.js';
import { dropFromEnemy } from './pickups.js';
import { onKill } from './weapons.js';
import { rollUpgrades, applyUpgrade, getUpgrade, heldWeapons } from './upgrades.js';
import { loadSave, recordRun, setMutedSetting, setSetting, saveRunData, loadRunData, clearRunData, bumpHint } from './save.js';
import { newSpecial, requestSpecial, updateSpecial, startSpecial } from './special.js';
import { cameraOffsetY, hudLayout } from './view.js';
import * as R from './run.js';

export const BOSS_TIME = 300; // world-seconds until the boss appears
export const MIN_TIME_SCALE = 0.04;
const COMBO_WINDOW = 2.0; // world-seconds
const COMBO_CAP = 0.5;    // コンボの XP 倍率の上限（+50%）
const XP_NEED_MUL = 1.6;  // 1 戦が短いので、レベルアップが続きすぎないように
export const XP_FLOOR = 0.15;   // 深い階は悪夢が多いぶん、XP は ×1/(1 + XP_FLOOR × 階)：どの階でもレベルアップの回数がだいたいそろう
/** 戦闘のはじめに すぐ選べるレベルアップ（わざは戦闘ごとに 0 から。深い階・強敵・ボスは組み立てる時間がないので） */
export const HEADSTART = { battle: (f) => Math.min(3, Math.floor(f / 3)), elite: (f) => 2 + Math.floor(f / 4), boss: () => 3 };
/** レベルアップの引き直し「ねがえり」の回数 */
export const REROLLS = { battle: 1, elite: 2, boss: 2 };
const LEVELUP_WAIT = 0.6;   // 指を離すのを待つ最大（実時間秒）。それを過ぎたら離していなくても開く
const LEVELUP_LOCK = 0.35;  // レベルアップ画面が出てから / 引き直してから 入力を受けない時間

export class Game {
  /** canvas = HUD・メニュー用の透明な 2D キャンバス（いちばん上、入力もここ）。
   *  ワールドは this.renderer（src/render、WebGL）が下のキャンバスに描く。main.js が作って付ける */
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = null;
    this.ctx = canvas.getContext('2d');
    this.input = input;
    this.fx = new FX();
    this.audio = new AudioManager();
    this.save = loadSave();
    this.audio.setMuted(this.save.muted);
    this.lastResult = null;
    this.ui = new UI(this);
    this.state = 'title';
    this.camera = { x: 0, y: 0 };
    this.mouseWorld = { x: 0, y: 0 };
    this.realTime = 0;
    this.timeScale = 1;
    this.settings = this.save.settings;
    this.resetWorld();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    attachInput(canvas, () => this.audio.init(), () => this.viewScale);
  }

  resize() {
    // Logical canvas size: on small screens (phones) we render a slightly larger logical
    // area and scale it down, so the short side is at least ~540 logical px.
    const iw = window.innerWidth, ih = window.innerHeight;
    const viewScale = Math.min(1, Math.min(iw, ih) / 540);
    this.viewScale = viewScale;
    this.width = iw / viewScale;
    this.height = ih / viewScale;
    this.portrait = ih > iw;
    // `dpr` = 2D オーバーレイの画素 / 論理 px（ui.js などがオフスクリーンの大きさに使う）。常にフル解像度
    const pr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = pr * viewScale;
    this.canvas.width = Math.floor(iw * pr);
    this.canvas.height = Math.floor(ih * pr);
    this.renderer?.resize(this);
  }

  resetWorld(battle = null) {
    this.time = 0;
    this.player = new Player(0, 0);
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.battle = battle;
    this.director = new WaveDirector(battle);
    this.stats = { kills: 0, level: 1, xp: 0, xpNext: this.xpForLevel(1), bossSpawned: false, bossDefeated: false, maxCombo: 0 };
    this.combo = { count: 0, timer: 0, mult: 1 };
    this.timeScale = 1;
    this._slowMo = { t: 0, scale: 1 };
    this._hitStop = 0;
    this.victoryTimer = 0;
    this.pendingUpgrades = [];
    this.upgradeLevels = {};
    this.permLevels = {};
    this.levelUpQueue = 0;
    this.levelUpWait = 0;
    this.levelUpLock = 0;
    this.levelUpChain = 0;   // 続けて開いたレベルアップの何枚目か（表示用）
    this.rerolls = REROLLS[battle?.kind] ?? 1;
    this.special = newSpecial();
    this.assisted = 0;
    this.camera.x = 0; this.camera.y = cameraOffsetY(this);
  }

  /** 必要 XP。1 戦（約 1 分）で 6〜9 回ほどレベルアップする目安 */
  xpForLevel(n) { return Math.round((5 + n * 4 + Math.pow(n, 1.5)) * XP_NEED_MUL); }

  /** すぐに戦う（テスト・性能計測用）：新しい一夜をはじめて、最初の戦闘へ */
  start() {
    this.newRun();
    const first = R.choices(this.run)[0];
    this.enterNode(first.id);
  }

  // ---- ラン（一夜）の進行 ----------------------------------------------------------
  // マップ → マス（戦闘・強敵・お店・休憩・？・ボス）→ 報酬 → マップ …。マスの合間ごとに保存（つづきから）。
  hasSavedRun() { return !!R.deserialize(loadRunData() || ''); }
  savedRunInfo() { const r = R.deserialize(loadRunData() || ''); return r ? { floor: R.floorOf(r) + 2, total: R.FLOORS + 1 } : null; }
  saveRun() { if (this.run && !this.run.over) saveRunData(R.serialize(this.run)); }

  newRun(seed) {
    this.run = R.newRun(seed);
    this.resetWorld();
    this.audio.init();
    this.audio.play('select');
    this.audio.stopMusic();
    this.saveRun();
    this.state = 'map';
  }

  /** つづきから：中にいたマスがあれば入り直す（戦闘ははじめから）、報酬の途中なら報酬へ */
  continueRun() {
    const r = R.deserialize(loadRunData() || '');
    if (!r) { this.newRun(); return; }
    this.run = r;
    this.resetWorld();
    this.audio.init();
    this.audio.play('select');
    if (r.pending) {
      if (r.pending.kind === 'reward' && !r.pending.offers?.length) { const o = R.rollPerm(r, 3, { rare: r.pending.rare }); r.pending.offers = o.map((u) => u.id); r.pending.pin = o.pin; }
      this.state = r.pending.kind === 'pickOwned' ? 'rest' : 'reward'; return;
    }
    if (r.cur !== null) { this.enterNode(r.cur, true); return; }
    this.state = 'map';
  }

  /** いま選べるマスの id（テスト・ボット用） */
  choiceIds() { return this.run ? R.choices(this.run).map((n) => n.id) : []; }

  /** マップでマスを選ぶ */
  chooseNode(id) {
    if (this.state !== 'map' || !this.run) return false;
    if (!R.choices(this.run).some((n) => n.id === id)) return false;
    this.audio.play('select');
    this.enterNode(id);
    return true;
  }

  enterNode(id, resumed = false) {
    const run = this.run, node = R.nodeById(run, id);
    if (!node) { this.state = 'map'; return; }
    run.cur = id;
    this.saveRun();
    this.ui.onEnterNode?.(node, resumed);
    switch (node.type) {
      case 'battle': case 'elite': case 'boss': this.startBattle(node); break;
      case 'shop':
        if (!node.shop) { node.shop = R.rollShop(run); this.saveRun(); }
        this.state = 'shop'; break;
      case 'rest': this.state = 'rest'; break;
      case 'event': this.state = 'event'; break;
      default: this.completeNode();
    }
  }

  /** マスを終えてマップへ（ここで保存） */
  completeNode() {
    const run = this.run;
    if (run.cur !== null) { run.at = run.cur; run.path.push(run.cur); }
    run.cur = null; run.pending = null;
    this.saveRun();
    this.state = 'map';
    this.ui.onMap?.();
  }

  /** 戦闘をはじめる。node は戦うマス（イベントの「強敵とたたかう」は仮のマス） */
  startBattle(node, extra = {}) {
    const run = this.run;
    const cfg = { ...R.battleConfig(run, node), ...extra };
    this.resetWorld(cfg);
    const p = this.player;
    R.applyBuild(run, this, applyUpgrade);
    this.permLevels = { ...this.upgradeLevels };
    R.applyCursesToPlayer(run, p);
    p.maxDashCharges = Math.max(1, Math.round(p.stats.maxDashCharges)); p.dashCharges = p.maxDashCharges;
    p.light = Math.min(p.maxLight, Math.max(1, run.light));
    cfg.startLight = p.light;
    this.xpMul = 1 / (1 + XP_FLOOR * (cfg.floor ?? 0));
    this.levelUpQueue = HEADSTART[cfg.kind]?.(cfg.floor ?? 0) ?? 0;
    this.camera.x = p.x; this.camera.y = p.y + cameraOffsetY(this);
    this.state = 'playing';
    this.ui.onBattleStart?.(cfg);
    this.audio.startMusic();
  }

  /** 戦闘のクリア条件を満たした：悪夢がほどけ、少しの余韻のあと報酬へ */
  clearBattle() {
    const B = this.battle;
    if (!B || B.cleared) return;
    B.cleared = true;
    B.clearT = 1.7;
    this.levelUpQueue = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.dead = true;
      this.fx.burst(e.x, e.y, '#cbb8f0', 3, 100, 0.5);
    }
    for (const b of this.enemyBullets) b.dead = true;
    this.player.invuln = 99;
    this.fx.flash('#fff6e8', 0.35);
    this.fx.shatter(this.player.x, this.player.y, 1);
    this.audio.play('levelup');
    this.ui.banner?.(B.kind === 'elite' ? 'ぬしを はらった！' : '夜を ひとつ こえた', B.kind === 'elite' ? 'ごほうびを 2つ えらべるよ' : 'ごほうびを えらんでね');
  }

  /** 余韻のあと：持ち越し・集計・報酬 */
  finishBattle() {
    const run = this.run, B = this.battle, p = this.player, st = run.stats;
    st.kills += this.stats.kills; st.time += this.time; st.battles++;
    if (B.kind === 'elite') st.elites++;
    st.maxCombo = Math.max(st.maxCombo, this.stats.maxCombo);
    st.maxLevel = Math.max(st.maxLevel, this.stats.level);
    st.evolutions = (st.evolutions || 0) + Object.keys(this.upgradeLevels).filter((id) => getUpgrade(id)?.rarity === 'evolution').length;
    R.noteWeapons(run, this.upgradeLevels);
    if (B.kind === 'elite') R.addSheep(run, 1);
    // 星明かりは持ち越し（戦闘のあと少しだけ落ち着く）
    run.light = p.light; R.clampLight(run);
    R.healPct(run, 0.15);
    R.tickCurses(run);
    this.audio.stopMusic();
    this.openReward(B.kind === 'elite' ? 2 : 1, B.kind === 'elite');
  }

  /** 永続ビルドの報酬（rounds 回えらぶ） */
  openReward(rounds = 1, rare = false, title = null) {
    const run = this.run;
    const o = R.rollPerm(run, 3, { rare });
    run.pending = { kind: 'reward', rounds, round: 1, total: rounds, rare, title, offers: o.map((u) => u.id), pin: o.pin };
    this.saveRun();
    this.state = 'reward';
  }

  /** 報酬を ひつじ 1 ぴきで引き直す（ピンの札は残る）。戻り値 true = 引き直した */
  rerollReward() {
    const run = this.run, P = run.pending;
    if (this.state !== 'reward' || !P || (run.sheep ?? 0) <= 0) return false;
    run.sheep--;
    const o = R.rollPerm(run, 3, { rare: P.rare, reroll: true, exclude: P.offers, keep: P.pin });
    if (!o.length) { run.sheep++; return false; }
    P.offers = o.map((u) => u.id); P.pin = o.pin;
    this.audio.play('sheep');
    this.saveRun();
    this.ui.onReroll?.('reward');
    return true;
  }

  /** 報酬：i 番目を取る（replaceIndex = 枠がいっぱいのとき手放す枠）。-1 = スキップ */
  takeReward(i, replaceIndex = -1) {
    const run = this.run, P = run.pending;
    if (this.state !== 'reward' || !P) return null;
    let res = { ok: true };
    if (i >= 0) {
      const u = getUpgrade(P.offers[i]);
      if (!u) return null;
      res = R.takeUpgrade(run, u, replaceIndex);
      if (!res.ok) return res;
      this.audio.play(res.evolved ? 'combo' : 'select');
      this.ui.onPermChange?.(u, res);
    } else {
      // なにも とらない → ひつじ +1（いっぱいなら増えない）
      const n = R.addSheep(run, 1);
      res = { ok: true, skipped: true, sheep: n };
      this.audio.play(n ? 'sheep' : 'select');
    }
    if (P.round < P.total) {
      P.round++;
      const o = R.rollPerm(run, 3, { rare: P.rare });
      P.offers = o.map((u) => u.id); P.pin = o.pin;
      this.saveRun();
      this.ui.runUI?.onState('reward');
    } else this.completeNode();
    return res;
  }

  // ---- お店・休憩・イベント ------------------------------------------------------------
  shopBuy(i, giveRef = null, replaceIndex = -1) {
    const run = this.run, node = R.nodeById(run, run.cur), offer = node?.shop?.[i];
    if (this.state !== 'shop' || !offer || offer.sold) return null;
    const u = getUpgrade(offer.id);
    // 代価
    if (offer.cost === 'give') {
      if (!giveRef) return { ok: false, need: 'give' };
      R.dropSlot(run, giveRef.kind, giveRef.index);
    } else if (offer.cost === 'light') {
      run.maxBonus -= R.SHOP_LIGHT_COST; R.clampLight(run);
    } else if (offer.cost === 'curse') R.addCurse(run, offer.curse, 2);
    const res = R.takeUpgrade(run, u, replaceIndex);
    offer.sold = true;
    this.audio.play('select');
    this.ui.onPermChange?.(u, res);
    this.saveRun();
    return res;
  }
  shopLeave() { if (this.state === 'shop') { this.audio.play('select'); this.completeNode(); } }
  /** お店の品を ひつじ 1 ぴきで入れかえる（1 回の来店で 1 回だけ。売れた品はそのまま） */
  rerollShop() {
    const run = this.run, node = R.nodeById(run, run.cur);
    if (this.state !== 'shop' || !node?.shop || node.shopRerolled || (run.sheep ?? 0) <= 0) return false;
    const keep = node.shop.find((o) => o.pin && !o.sold)?.id;
    const fresh = R.rollShop(run, { reroll: true, exclude: node.shop.map((o) => o.id), keep });
    let j = 0;
    node.shop = node.shop.map((o) => (o.sold || o.id === keep ? o : (fresh.filter((f) => f.id !== keep)[j++] || o)));
    run.sheep--;
    node.shopRerolled = true;
    this.audio.play('sheep');
    this.saveRun();
    this.ui.onReroll?.('shop');
    return true;
  }

  /** 休憩：ぐっすり眠る（星明かり 40% 回復）。どちらを選んでも ひつじ +1 */
  restHeal() {
    if (this.state !== 'rest') return;
    const h = R.healPct(this.run, 0.4);
    const n = this.run.pending?.kind === 'pickOwned' ? 0 : R.addSheep(this.run, 1);
    this.audio.play('levelup');
    this.ui.toast?.(`ぐっすり…　星明かり +${h}${n ? '　🐑 +1' : ''}`);
    this.completeNode();
  }
  /** 休憩・鏡のイベント：もっている おまもりを 1 つ +1 */
  restUpgrade(kind, index) {
    if (this.state !== 'rest') return null;
    const run = this.run, s = run.slots.passive[index];
    if (!s) return null;
    const u = getUpgrade(s.id);
    const fromRest = run.pending?.kind !== 'pickOwned';
    const res = R.takeUpgrade(run, u);
    if (!res.ok) return res;
    if (fromRest) R.addSheep(run, 1);
    this.audio.play('levelup');
    this.ui.onPermChange?.(u, res);
    this.completeNode();
    return res;
  }

  /** イベントの選択 */
  eventChoose(i) {
    const run = this.run, node = R.nodeById(run, run.cur);
    if (this.state !== 'event' || !node || this.ui.eventResult) return;
    const ev = R.eventById(node.ev), ch = ev.choices[i];
    if (!ch) return;
    this.audio.play('select');
    const api = {
      pickReward: (o = {}) => { this.openReward(1, !!o.rare); },
      pickOwned: (title) => { run.pending = { kind: 'pickOwned', title }; this.saveRun(); this.state = 'rest'; },
      fight: () => { run.pending = null; this.startBattle({ type: 'elite', f: Math.max(3, node.f + 1), elite: node.elite || 'bigclock' }, { fromEvent: true }); },
    };
    const text = ch.fx(run, api);
    if (this.state === 'event') { this.ui.showEventResult?.(text || '…'); this.saveRun(); }
  }
  eventContinue() { if (this.state === 'event') { this.audio.play('select'); this.completeNode(); } }

  /** 一夜をやめてタイトルへ（中断：つづきから再開できる） */
  suspendToTitle() {
    this.saveRun();
    this.audio.stopMusic();
    this.audio.play('select');
    this.state = 'title';
  }

  /** 戦闘の時間・クリア条件（updatePlaying から） */
  updateBattle(dt) {
    const B = this.battle;
    if (!B) return;
    if (B.cleared) {
      B.clearT -= dt;
      if (B.clearT <= 0 && this.state === 'playing') this.finishBattle();
      return;
    }
    if (B.kind === 'battle' && this.time >= B.duration) this.clearBattle();
    else if (B.kind === 'elite' && this.director.elite?.dead) this.clearBattle();
  }

  toggleSound() { setMutedSetting(this.audio.toggleMute()); }
  /** 設定（持つ手・流れ星のタイミング）。保存もする */
  setSetting(k, v) { setSetting(k, v); this.settings = this.save.settings; }

  worldToScreen(x, y) { return { x: x - this.camera.x + this.width / 2, y: y - this.camera.y + this.height / 2 }; }
  screenToWorld(x, y) { return { x: x + this.camera.x - this.width / 2, y: y + this.camera.y - this.height / 2 }; }

  // ---- events -------------------------------------------------------------
  slowMo(duration, scale) {
    if (duration >= this._slowMo.t || scale < this._slowMo.scale) this._slowMo = { t: duration, scale };
  }
  hitStop(duration) { this._hitStop = Math.max(this._hitStop, duration); }

  addXp(amount) {
    const s = this.stats;
    s.xp += amount * this.combo.mult * (this.xpMul || 1);
    while (s.xp >= s.xpNext) {
      s.xp -= s.xpNext;
      s.level++;
      s.xpNext = this.xpForLevel(s.level);
      this.levelUpQueue++;
    }
    if (this.battle?.cleared) this.levelUpQueue = 0;
    // 画面はすぐには開かない：指を離したとき（updatePlaying の maybeLevelUp）
  }

  /** レベルアップを開いてよいか：指を離している・突進していない・必殺技の最中でない（最大 LEVELUP_WAIT 待つ） */
  maybeLevelUp(dt) {
    if (this.levelUpQueue <= 0 || this.state !== 'playing' || this.battle?.cleared || this.special?.active) { this.levelUpWait = 0; return; }
    this.levelUpWait += dt;
    const held = input.stick.active || input.keys.size > 0 || input.mouse.down;
    if ((!held && !this.player.dashing) || this.levelUpWait >= LEVELUP_WAIT) this.openLevelUp();
  }

  openLevelUp(chained = false) {
    this.levelUpQueue--;
    this.levelUpWait = 0;
    this.pendingUpgrades = rollUpgrades(this, 3);
    if (this.pendingUpgrades.length === 0) { this.levelUpQueue = 0; return; }
    this.levelUpChain = chained ? this.levelUpChain + 1 : 1;
    this.levelUpLock = chained ? LEVELUP_LOCK * 0.6 : LEVELUP_LOCK;
    this.state = 'levelup';
    this.audio.play(this.pendingUpgrades[0]?.rarity === 'evolution' ? 'combo' : 'levelup');
    this.fx.flash('#ffe9a8', 0.3);
    this.ui.onLevelUpOpen?.(this.pendingUpgrades);
  }

  /** ねがえり：レベルアップの候補を引き直す（ピンの札は残す） */
  rerollLevelUp() {
    if (this.state !== 'levelup' || this.rerolls <= 0) return false;
    const cur = this.pendingUpgrades;
    const next = rollUpgrades(this, 3, { reroll: true, exclude: cur.map((u) => u.id), keep: cur.pin });
    if (!next.length) return false;
    this.rerolls--;
    this.pendingUpgrades = next;
    this.levelUpLock = LEVELUP_LOCK;
    this.audio.play('sheep');
    this.ui.onReroll?.('levelup');
    return true;
  }

  chooseUpgrade(index) {
    if (this.state !== 'levelup') return;
    const up = this.pendingUpgrades[index];
    if (!up) return;
    applyUpgrade(this, up);
    this.pendingUpgrades = [];
    this.state = 'playing';
    if (up.rarity === 'evolution') {
      this.audio.play('combo');
      this.fx.flash('#ffd98a', 0.5);
      this.fx.shatter(this.player.x, this.player.y, 2);
      this.player.awakeTimer = 1.4;
      this.ui.cutIn?.('awake', `しんか！『${up.name}』`);
    } else this.audio.play('select');
    if (this.levelUpQueue > 0) this.openLevelUp(true);
  }

  /** 必殺技（ボタン・E・右クリック・ボット） */
  useSpecial() { return requestSpecial(this); }

  onEnemyKilled(enemy, source = 'dash') {
    this.stats.kills++;
    const c = this.combo;
    c.count++;
    c.timer = COMBO_WINDOW;
    c.mult = 1 + Math.min(COMBO_CAP, Math.floor(c.count / 10) * 0.1);
    if (c.count > this.stats.maxCombo) this.stats.maxCombo = c.count;
    if (c.count > 0 && c.count % 25 === 0) {
      // big combo moment: slow-mo + shatter
      this.slowMo(0.9, 0.15);
      this.fx.shatter(this.player.x, this.player.y, Math.min(3, c.count / 25));
      this.audio.play('combo');
      this.ui.cutIn?.('awake');
    }
    dropFromEnemy(enemy, this);
    onKill(enemy, this, source);
  }

  endCombo() {
    const c = this.combo;
    if (c.count >= 10) this.fx.floatText(this.player.x, this.player.y - 30, `${c.count} COMBO`, '#ffe9a8', 22);
    c.count = 0; c.mult = 1; c.timer = 0;
  }

  onPlayerDeath() {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
    this.endTimer = 0;
    this.endRun(false);
    this.lastResult = recordRun(this, false);
    this.audio.stopMusic();
    this.audio.play('gameover');
    this.fx.flash('#000', 0.6);
  }

  /** 一夜のおわり：集計して、進行中のセーブを消す */
  endRun(victory) {
    const run = this.run;
    if (!run || run.over) return;
    const st = run.stats;
    st.kills += this.stats.kills; st.time += this.time;
    st.maxCombo = Math.max(st.maxCombo, this.stats.maxCombo);
    st.maxLevel = Math.max(st.maxLevel, this.stats.level);
    if (this.battle?.kind === 'boss') { st.bossSeen = true; if (victory) st.bossTime = this.time; }
    run.over = true; run.victory = victory;
    clearRunData();
  }

  onBossDefeated() {
    this.stats.bossDefeated = true;
    this.audio.play('bossDie');
    this.fx.flash('#fff', 0.8);
    this.fx.shake(30);
    this.victoryTimer = 2.5;
  }

  // ---- loop ---------------------------------------------------------------
  frame(dt) {
    this.realTime += dt;
    this.update(dt);
    this.draw();
    input.endFrame();
  }

  update(dt) {
    const m = input.mouse;
    this.mouseWorld = this.screenToWorld(m.x, m.y);

    if (input.wasPressed('KeyM')) this.toggleSound();

    switch (this.state) {
      case 'title': {
        const act = this.ui.titleAction(input); // 'continue' | 'new' | 'gallery' | 'sound' | null
        if (act === 'continue') this.continueRun();
        else if (act === 'new') this.newRun();
        else if (act === 'gallery') { this.state = 'gallery'; this.audio.init(); this.audio.play('select'); }
        else if (act === 'sound') { this.toggleSound(); this.audio.play('select'); }
        break;
      }
      case 'gallery':
        if (this.ui.galleryAction(input) === 'back') { this.state = 'title'; this.audio.play('select'); }
        break;
      case 'playing': {
        const L = hudLayout(this);
        input.zones = [L.special, L.pause];
        if (input.wasPressed('KeyP', 'Escape') || input.buttonTaps.includes('pause')) { this.state = 'paused'; break; }
        if (input.buttonTaps.includes('special') || input.wasPressed('KeyE', 'MouseRight')) {
          const r = this.useSpecial();
          if (r === 'fired') input.presses.length = 0;   // 撃った押下は判定に数えない
        }
        this.updatePlaying(dt);
        break;
      }
      case 'paused': {
        const act = this.ui.pauseAction(input); // 'resume' | 'title' | null
        if (act === 'resume') this.state = 'playing';
        else if (act === 'title') this.suspendToTitle();
        break;
      }
      case 'map': case 'reward': case 'shop': case 'rest': case 'event':
        this.ui.runAction(input);
        break;
      case 'levelup':
        this.levelUpLock = Math.max(0, this.levelUpLock - dt);
        if (this.levelUpLock > 0) break;   // 出たばかり・引き直したばかりは押せない（突進の連打で誤選択しない）
        if (input.wasPressed('Digit1', 'Numpad1')) this.chooseUpgrade(0);
        else if (input.wasPressed('Digit2', 'Numpad2')) this.chooseUpgrade(1);
        else if (input.wasPressed('Digit3', 'Numpad3')) this.chooseUpgrade(2);
        else if (input.wasPressed('KeyR')) this.rerollLevelUp();
        else if (m.clicked) this.ui.handleClick(m.x, m.y);
        break;
      case 'gameover':
      case 'victory':
        this.endTimer = (this.endTimer ?? 0) + dt;
        if (this.endTimer > 0.8) {
          const act = this.ui.endAction(input); // 'retry' | 'title' | null
          if (act === 'retry') { this.endTimer = 0; this.newRun(); }
          else if (act === 'title') { this.endTimer = 0; this.state = 'title'; this.audio.play('select'); }
        }
        break;
    }
    if (this.state !== 'playing') { input.zones = []; input.holdZone = null; }
    const fxScale = this.state === 'playing' ? (this.special?.active ? 0.5 : Math.max(this.timeScale, 0.08)) : 0.25;
    this.fx.update(dt * fxScale, dt);
    this.ui.update(dt);
  }

  updatePlaying(dt) {
    this.audio.setIntensity?.(Math.min(1, (this.combo?.count || 0) / 150));
    const p = this.player;
    const S = this.special;
    // 必殺技の最中：世界は完全に止まる（ネムも動かない）。判定リングだけが進む
    if (!S?.active) this._spWall = null;
    if (S?.active) {
      const now = performance.now();
      // 判定は押した時刻（実時間）で見るので、リングも実時間で進める：重いフレーム（dt の上限 0.05 で切られる）でもずれない
      const wall = this._spWall != null ? (now - this._spWall) / 1000 : dt;
      this._spWall = now;
      updateSpecial(this, this.fixedStep ? dt : Math.max(dt, Math.min(0.25, wall)), input.presses.map((t) => Math.max(0, (now - t) / 1000)));
      input.swipes.length = 0;
      this.timeScale = 0; this.worldDt = 0;
      this.audio.setTimeScale?.(0.04);
      compact(this.enemies); compact(this.bullets); compact(this.enemyBullets); compact(this.pickups);
      this.updateBattle(dt);
      return;
    }
    if (S) { if (S.readyT >= 0) S.readyT += dt; S.failT = Math.max(0, S.failT - dt); }
    if (S?.queued && !p.dashing) startSpecial(this);
    if (input.slowFlicks > 0 && this.save.hints.slowFlick < 3) {
      bumpHint('slowFlick');
      this.ui.toast?.('もっと すばやく はじくと 突進するよ');
    }
    p.update(dt, this); // real dt; player reads this.timeScale for world-time things

    // ---- time control: time flows only while the player moves ----
    let target = Math.max(MIN_TIME_SCALE, Math.min(1, p.activity ?? 1));
    if (this._slowMo.t > 0) { this._slowMo.t -= dt; target = Math.min(target, this._slowMo.scale); }
    // ease toward target (fast speed-up, slightly softer slow-down)
    const k = target > this.timeScale ? 18 : 10;
    this.timeScale += (target - this.timeScale) * Math.min(1, dt * k);
    if (this._hitStop > 0) { this._hitStop -= dt; this.timeScale = 0; }
    this.audio.setTimeScale?.(this.timeScale);
    const wdt = dt * this.timeScale;
    this.worldDt = wdt;
    this.time += wdt;

    if (this.combo.count > 0) { this.combo.timer -= wdt; if (this.combo.timer <= 0) this.endCombo(); }

    // camera follows player smoothly（縦長ではネムが画面の高さ 45% に来るよう、少し下を見る）
    this.camera.x += (p.x - this.camera.x) * Math.min(1, dt * 8);
    this.camera.y += (p.y + cameraOffsetY(this) - this.camera.y) * Math.min(1, dt * 8);

    this.director.update(wdt, this);
    for (const e of this.enemies) e.update(wdt, this);
    for (const b of this.bullets) b.update(wdt, this);
    for (const b of this.enemyBullets) b.update(wdt, this);
    for (const k of this.pickups) k.update(wdt, this);

    this.resolveCollisions();
    this.cullFar();
    this.updateBattle(dt);
    this.maybeLevelUp(dt);

    compact(this.enemies); compact(this.bullets); compact(this.enemyBullets); compact(this.pickups);

    if (this.stats.bossDefeated && this.state === 'playing') {
      this.victoryTimer -= dt; // real time
      if (this.victoryTimer <= 0) {
        this.state = 'victory';
        this.endTimer = 0;
        this.endRun(true);
        this.lastResult = recordRun(this, true);
        this.audio.stopMusic();
        this.audio.play('victory');
      }
    }
  }

  resolveCollisions() {
    const p = this.player;
    // Spatial hash of enemies for bullet collisions
    const CELL = 64;
    const grid = new Map();
    for (const e of this.enemies) {
      if (e.dead) continue;
      const cx = Math.floor(e.x / CELL), cy = Math.floor(e.y / CELL);
      const key = cx * 73856093 ^ cy * 19349663;
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push(e);
    }
    for (const b of this.bullets) {
      if (b.dead) continue;
      const reach = b.r + 64; // max enemy radius assumption for neighbourhood
      const x0 = Math.floor((b.x - reach) / CELL), x1 = Math.floor((b.x + reach) / CELL);
      const y0 = Math.floor((b.y - reach) / CELL), y1 = Math.floor((b.y + reach) / CELL);
      outer: for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const list = grid.get(cx * 73856093 ^ cy * 19349663);
        if (!list) continue;
        for (const e of list) {
          if (e.dead || b.hitSet?.has(e)) continue;
          const rr = b.r + e.r;
          if (dist2(b.x, b.y, e.x, e.y) < rr * rr) {
            b.hitSet?.add(e);
            e.takeDamage(b.damage, this, { x: b.x, y: b.y, crit: b.crit, vx: b.vx, vy: b.vy, source: b.source || 'shard' });
            if (b.pierce > 0) b.pierce--; else { b.dead = true; break outer; }
          }
        }
      }
    }
    // Enemies touching player
    for (const e of this.enemies) {
      if (e.dead) continue;
      const rr = e.r + p.r;
      if (dist2(e.x, e.y, p.x, p.y) < rr * rr) p.hurt(e.contactDamage, this, e);
      if (this.state !== 'playing') return;
    }
    for (const b of this.enemyBullets) {
      if (b.dead) continue;
      const rr = b.r + p.r;
      if (dist2(b.x, b.y, p.x, p.y) < rr * rr) { p.hurt(b.damage, this, b); b.dead = true; }
    }
    // Pickups
    for (const k of this.pickups) {
      if (k.dead) continue;
      const rr = k.r + p.r + 6;
      if (dist2(k.x, k.y, p.x, p.y) < rr * rr) k.collect(this);
    }
  }

  cullFar() {
    const p = this.player;
    const far = Math.max(this.width, this.height) * 1.5 + 400;
    const far2 = far * far;
    for (const b of this.bullets) if (dist2(b.x, b.y, p.x, p.y) > far2) b.dead = true;
    for (const b of this.enemyBullets) if (dist2(b.x, b.y, p.x, p.y) > far2) b.dead = true;
  }

  // ---- render -------------------------------------------------------------
  // ワールドと HUD は WebGL（src/render/renderer.js、HUD は src/render/hud.js）。
  // メニュー画面はその上の透明な 2D キャンバス（ui.drawOverlay：変化があったときだけ描き直す。プレイ中は空）。
  draw() {
    this.renderer?.render(this);
    this.ui.drawOverlay(this.ctx);
  }
}
