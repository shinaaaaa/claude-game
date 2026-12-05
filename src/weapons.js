// STUB — to be implemented by combat agent
export class Bullet {
  constructor(x, y, vx, vy, damage) { Object.assign(this, { x, y, vx, vy, damage, r: 5, pierce: 0, dead: false, crit: false, hitSet: new Set(), life: 2 }); }
  update(dt) { this.x += this.vx * dt; this.y += this.vy * dt; if ((this.life -= dt) <= 0) this.dead = true; }
  draw(ctx) { ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2); ctx.fill(); }
}
export class EnemyBullet extends Bullet {}
let cd = 0;
export function updatePlayerWeapons(dt, p, game) {
  cd -= dt; if (cd > 0) return; cd = 1 / p.stats.fireRate;
  const a = Math.atan2(game.mouseWorld.y - p.y, game.mouseWorld.x - p.x);
  game.bullets.push(new Bullet(p.x, p.y, Math.cos(a) * p.stats.bulletSpeed, Math.sin(a) * p.stats.bulletSpeed, p.stats.damage));
}
export function drawPlayerWeapons() {}
export function performDash() {}
export function onKill() {}
export function onPlayerHurt() {}
