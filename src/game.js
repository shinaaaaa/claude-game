import { input, attachInput } from './input.js';
import { compact, dist2 } from './util.js';
import { Player } from './player.js';
import { WaveDirector } from './enemies.js';
import { FX } from './fx.js';
import { AudioManager } from './audio.js';
import { UI } from './ui.js';
import { dropFromEnemy } from './pickups.js';
import { rollUpgrades, applyUpgrade } from './upgrades.js';

export const BOSS_TIME = 300; // seconds until the boss appears

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.input = input;
    this.fx = new FX();
    this.audio = new AudioManager();
    this.ui = new UI(this);
    this.state = 'title';
    this.camera = { x: 0, y: 0 };
    this.mouseWorld = { x: 0, y: 0 };
    this.realTime = 0;
    this.resetWorld();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    attachInput(canvas, () => this.audio.init());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = dpr;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
  }

  resetWorld() {
    this.time = 0;
    this.player = new Player(0, 0);
    this.enemies = [];
    this.bullets = [];
    this.enemyBullets = [];
    this.pickups = [];
    this.director = new WaveDirector();
    this.stats = { kills: 0, level: 1, xp: 0, xpNext: this.xpForLevel(1), bossSpawned: false, bossDefeated: false };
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

  worldToScreen(x, y) { return { x: x - this.camera.x + this.width / 2, y: y - this.camera.y + this.height / 2 }; }
  screenToWorld(x, y) { return { x: x + this.camera.x - this.width / 2, y: y + this.camera.y - this.height / 2 }; }

  // ---- events -------------------------------------------------------------
  addXp(amount) {
    const s = this.stats;
    s.xp += amount;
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

  onEnemyKilled(enemy) {
    this.stats.kills++;
    dropFromEnemy(enemy, this);
  }

  onPlayerDeath() {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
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

    if (input.wasPressed('KeyM')) this.audio.toggleMute();

    switch (this.state) {
      case 'title':
        if (input.wasPressed('Enter', 'Space') || m.clicked) this.start();
        break;
      case 'playing':
        if (input.wasPressed('KeyP', 'Escape')) { this.state = 'paused'; break; }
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
        if (this.endTimer > 0.8 && (input.wasPressed('Enter', 'Space') || m.clicked)) { this.endTimer = 0; this.start(); }
        break;
    }
    this.fx.update(this.state === 'playing' ? dt : dt * 0.25);
    this.ui.update(dt);
  }

  updatePlaying(dt) {
    this.time += dt;
    const p = this.player;
    p.update(dt, this);

    // camera follows player smoothly
    this.camera.x += (p.x - this.camera.x) * Math.min(1, dt * 8);
    this.camera.y += (p.y - this.camera.y) * Math.min(1, dt * 8);

    this.director.update(dt, this);
    for (const e of this.enemies) e.update(dt, this);
    for (const b of this.bullets) b.update(dt, this);
    for (const b of this.enemyBullets) b.update(dt, this);
    for (const k of this.pickups) k.update(dt, this);

    this.resolveCollisions();
    this.cullFar();

    compact(this.enemies); compact(this.bullets); compact(this.enemyBullets); compact(this.pickups);

    if (this.stats.bossDefeated && this.state === 'playing') {
      this.victoryTimer -= dt;
      if (this.victoryTimer <= 0) {
        this.state = 'victory';
        this.endTimer = 0;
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
            e.takeDamage(b.damage, this, { x: b.x, y: b.y, crit: b.crit, vx: b.vx, vy: b.vy });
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

    if (this.state !== 'title') {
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
      this.fx.drawScreen(ctx, this);
      this.ui.drawHUD(ctx);
    }

    switch (this.state) {
      case 'title': this.ui.drawTitle(ctx); break;
      case 'levelup': this.ui.drawLevelUp(ctx); break;
      case 'paused': this.ui.drawPause(ctx); break;
      case 'gameover': this.ui.drawGameOver(ctx); break;
      case 'victory': this.ui.drawVictory(ctx); break;
    }
  }
}
