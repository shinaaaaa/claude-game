import { input, attachInput, drawStick } from './input.js';
import { compact, dist2 } from './util.js';
import { Player, drawPlayerOverlay } from './player.js';
import { WaveDirector, drawTelegraphs } from './enemies.js';
import { FX } from './fx.js';
import { AudioManager } from './audio.js';
import { UI } from './ui.js';
import { dropFromEnemy } from './pickups.js';
import { onKill } from './weapons.js';
import { rollUpgrades, applyUpgrade } from './upgrades.js';
import { loadSave, recordRun, setMutedSetting } from './save.js';

export const BOSS_TIME = 300; // world-seconds until the boss appears
export const MIN_TIME_SCALE = 0.04;
const COMBO_WINDOW = 2.0; // world-seconds

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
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
    // `dpr` = backing-store pixels per logical px (other modules size offscreens with it)
    const rk = this.fx?.resolutionScale ?? 1; // adaptive quality lowers backing resolution
    const pr = Math.min(window.devicePixelRatio || 1, 2) * rk;
    this.dpr = pr * viewScale;
    this.canvas.width = Math.floor(iw * pr);
    this.canvas.height = Math.floor(ih * pr);
  }

  resetWorld() {
    this.time = 0;
    this.player = new Player(0, 0);
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.director = new WaveDirector();
    this.stats = { kills: 0, level: 1, xp: 0, xpNext: this.xpForLevel(1), bossSpawned: false, bossDefeated: false, maxCombo: 0 };
    this.combo = { count: 0, timer: 0, mult: 1 };
    this.timeScale = 1;
    this._slowMo = { t: 0, scale: 1 };
    this._hitStop = 0;
    this.victoryTimer = 0;
    this.pendingUpgrades = [];
    this.upgradeLevels = {};
    this.levelUpQueue = 0;
    this.camera.x = 0; this.camera.y = 0;
  }

  xpForLevel(n) { return Math.round(5 + n * 4 + Math.pow(n, 1.5)); }

  start() {
    this.resetWorld();
    this.state = 'playing';
    this.audio.init();
    this.audio.play('select');
    this.audio.startMusic();
  }

  toggleSound() { setMutedSetting(this.audio.toggleMute()); }

  worldToScreen(x, y) { return { x: x - this.camera.x + this.width / 2, y: y - this.camera.y + this.height / 2 }; }
  screenToWorld(x, y) { return { x: x + this.camera.x - this.width / 2, y: y + this.camera.y - this.height / 2 }; }

  // ---- events -------------------------------------------------------------
  slowMo(duration, scale) {
    if (duration >= this._slowMo.t || scale < this._slowMo.scale) this._slowMo = { t: duration, scale };
  }
  hitStop(duration) { this._hitStop = Math.max(this._hitStop, duration); }

  addXp(amount) {
    const s = this.stats;
    s.xp += amount * this.combo.mult;
    while (s.xp >= s.xpNext) {
      s.xp -= s.xpNext;
      s.level++;
      s.xpNext = this.xpForLevel(s.level);
      this.levelUpQueue++;
    }
    if (this.levelUpQueue > 0 && this.state === 'playing') this.openLevelUp();
  }

  openLevelUp() {
    this.levelUpQueue--;
    this.pendingUpgrades = rollUpgrades(this, 3);
    if (this.pendingUpgrades.length === 0) { this.levelUpQueue = 0; return; }
    this.state = 'levelup';
    this.audio.play('levelup');
    this.fx.flash('#ffe9a8', 0.3);
  }

  chooseUpgrade(index) {
    if (this.state !== 'levelup') return;
    const up = this.pendingUpgrades[index];
    if (!up) return;
    applyUpgrade(this, up);
    this.audio.play('select');
    this.pendingUpgrades = [];
    this.state = 'playing';
    if (this.levelUpQueue > 0) this.openLevelUp();
  }

  onEnemyKilled(enemy, source = 'dash') {
    this.stats.kills++;
    const c = this.combo;
    c.count++;
    c.timer = COMBO_WINDOW;
    c.mult = 1 + Math.min(2, Math.floor(c.count / 10) * 0.1);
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
    this.lastResult = recordRun(this, false);
    this.audio.stopMusic();
    this.audio.play('gameover');
    this.fx.flash('#000', 0.6);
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
        const act = this.ui.titleAction(input); // 'start' | 'gallery' | 'sound' | null
        if (act === 'start') this.start();
        else if (act === 'gallery') { this.state = 'gallery'; this.audio.init(); this.audio.play('select'); }
        else if (act === 'sound') { this.toggleSound(); this.audio.play('select'); }
        break;
      }
      case 'gallery':
        if (this.ui.galleryAction(input) === 'back') { this.state = 'title'; this.audio.play('select'); }
        break;
      case 'playing':
        if (input.wasPressed('KeyP', 'Escape')) { this.state = 'paused'; break; }
        if (m.clicked && this.ui.hitPauseButton?.(m.x, m.y)) { m.clicked = false; this.state = 'paused'; break; }
        this.updatePlaying(dt);
        break;
      case 'paused':
        if (input.wasPressed('KeyP', 'Escape', 'Enter') || m.clicked) this.state = 'playing';
        break;
      case 'levelup':
        if (input.wasPressed('Digit1', 'Numpad1')) this.chooseUpgrade(0);
        else if (input.wasPressed('Digit2', 'Numpad2')) this.chooseUpgrade(1);
        else if (input.wasPressed('Digit3', 'Numpad3')) this.chooseUpgrade(2);
        else if (m.clicked) this.ui.handleClick(m.x, m.y);
        break;
      case 'gameover':
      case 'victory':
        this.endTimer = (this.endTimer ?? 0) + dt;
        if (this.endTimer > 0.8) {
          const act = this.ui.endAction(input); // 'retry' | 'title' | null
          if (act === 'retry') { this.endTimer = 0; this.start(); }
          else if (act === 'title') { this.endTimer = 0; this.state = 'title'; this.audio.play('select'); }
        }
        break;
    }
    const fxScale = this.state === 'playing' ? Math.max(this.timeScale, 0.08) : 0.25;
    this.fx.update(dt * fxScale, dt);
    this.ui.update(dt);
  }

  updatePlaying(dt) {
    this.audio.setIntensity?.(Math.min(1, (this.combo?.count || 0) / 150));
    const p = this.player;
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

    // camera follows player smoothly
    this.camera.x += (p.x - this.camera.x) * Math.min(1, dt * 8);
    this.camera.y += (p.y - this.camera.y) * Math.min(1, dt * 8);

    this.director.update(wdt, this);
    for (const e of this.enemies) e.update(wdt, this);
    for (const b of this.bullets) b.update(wdt, this);
    for (const b of this.enemyBullets) b.update(wdt, this);
    for (const k of this.pickups) k.update(wdt, this);

    this.resolveCollisions();
    this.cullFar();

    compact(this.enemies); compact(this.bullets); compact(this.enemyBullets); compact(this.pickups);

    if (this.stats.bossDefeated && this.state === 'playing') {
      this.victoryTimer -= dt; // real time
      if (this.victoryTimer <= 0) {
        this.state = 'victory';
        this.endTimer = 0;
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
  draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#05060a';
    ctx.fillRect(0, 0, this.width, this.height);

    if (this.state !== 'title' && this.state !== 'gallery') {
      const sh = this.fx.getShakeOffset();
      ctx.save();
      ctx.translate(Math.round(this.width / 2 - this.camera.x + sh.x), Math.round(this.height / 2 - this.camera.y + sh.y));
      this.fx.drawBackground(ctx, this);
      for (const k of this.pickups) k.draw(ctx, this);
      for (const e of this.enemies) e.draw(ctx, this);
      for (const b of this.enemyBullets) b.draw(ctx, this);
      for (const b of this.bullets) b.draw(ctx, this);
      this.player.draw(ctx, this);
      this.fx.drawWorld(ctx);
      ctx.restore();

      this.fx.drawLighting(ctx, this);
      // attack telegraphs on top of the darkness so they stay readable in the frozen world
      ctx.save();
      ctx.translate(Math.round(this.width / 2 - this.camera.x + sh.x), Math.round(this.height / 2 - this.camera.y + sh.y));
      drawTelegraphs(ctx, this);
      drawPlayerOverlay(ctx, this); // dash charges + reach at Nemu's feet
      ctx.restore();
      this.fx.drawScreen(ctx, this);
      this.ui.drawHUD(ctx);
      drawStick(ctx);
    }

    switch (this.state) {
      case 'title': this.ui.drawTitle(ctx); break;
      case 'gallery': this.ui.drawGallery(ctx); break;
      case 'levelup': this.ui.drawLevelUp(ctx); break;
      case 'paused': this.ui.drawPause(ctx); break;
      case 'gameover': this.ui.drawGameOver(ctx); break;
      case 'victory': this.ui.drawVictory(ctx); break;
    }
  }
}
