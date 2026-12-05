// STUB — to be implemented by progression/UI agent
export class Pickup {
  constructor(x, y, value) { Object.assign(this, { x, y, r: 5, value, kind: 'xp', dead: false }); }
  update() {}
  draw(ctx) { ctx.fillStyle = '#8ff'; ctx.fillRect(this.x - 3, this.y - 3, 6, 6); }
  collect(game) { this.dead = true; game.addXp(this.value); }
}
export function dropFromEnemy(e, game) { game.pickups.push(new Pickup(e.x, e.y, e.xpValue)); }
