// STUB — to be implemented by combat agent
import { updatePlayerWeapons, drawPlayerWeapons } from './weapons.js';
export class Player {
  constructor(x, y) {
    this.x = x; this.y = y; this.r = 12; this.vx = 0; this.vy = 0;
    this.maxLight = 100; this.light = 100; this.invuln = 0;
    this.stats = { moveSpeed: 220, damage: 10, fireRate: 3, bulletSpeed: 520, bulletCount: 1, spread: 0.12,
      pierce: 0, bulletSize: 5, magnet: 90, regen: 0, dashCooldown: 2, lightRadiusMul: 1, critChance: 0.05, orbitals: 0, novaLevel: 0 };
  }
  get lightRadius() { return Math.max(60, 80 + this.light * 2.2 * this.stats.lightRadiusMul); }
  update(dt, game) {
    const a = game.input.axis();
    this.x += a.x * this.stats.moveSpeed * dt; this.y += a.y * this.stats.moveSpeed * dt;
    this.invuln = Math.max(0, this.invuln - dt); this.activity = Math.hypot(a.x, a.y) > 0 ? 1 : 0;
    updatePlayerWeapons(dt, this, game);
  }
  draw(ctx, game) { ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2); ctx.fill(); drawPlayerWeapons(ctx, this, game); }
  hurt(amount, game) { if (this.invuln > 0) return; this.light -= amount; this.invuln = 0.5; if (this.light <= 0) game.onPlayerDeath(); }
  heal(a) { this.light = Math.min(this.maxLight, this.light + a); }
}
