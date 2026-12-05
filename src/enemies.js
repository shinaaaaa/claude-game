// STUB — to be implemented by combat agent
export class Enemy {
  constructor(x, y) { Object.assign(this, { x, y, r: 12, hp: 20, maxHp: 20, dead: false, xpValue: 1, contactDamage: 10, isBoss: false }); }
  update(dt, game) { const p = game.player, a = Math.atan2(p.y - this.y, p.x - this.x); this.x += Math.cos(a) * 80 * dt; this.y += Math.sin(a) * 80 * dt; }
  draw(ctx) { ctx.fillStyle = '#6a3b8f'; ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2); ctx.fill(); }
  takeDamage(n, game) { this.hp -= n; if (this.hp <= 0 && !this.dead) { this.dead = true; game.onEnemyKilled(this); } }
}
export function createEnemy(type, x, y) { return new Enemy(x, y); }
export class WaveDirector {
  constructor() { this.t = 0; }
  update(dt, game) { this.t -= dt; if (this.t > 0) return; this.t = 0.8; const a = Math.random() * 6.28; game.enemies.push(createEnemy('wisp', game.player.x + Math.cos(a) * 500, game.player.y + Math.sin(a) * 500, game)); }
}
