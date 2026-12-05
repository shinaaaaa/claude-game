// STUB — to be implemented by progression/UI agent
export class UI {
  constructor(game) { this.game = game; }
  update() {}
  text(ctx, s, x, y, size = 20, color = '#fff') { ctx.fillStyle = color; ctx.font = `${size}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText(s, x, y); }
  drawHUD(ctx) { const g = this.game; ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`Light ${Math.ceil(g.player.light)}  Lv ${g.stats.level}  Kills ${g.stats.kills}  ${g.time.toFixed(0)}s`, 10, 20); }
  drawTitle(ctx) { this.text(ctx, '灯刃 -TOMOSHIBA-', this.game.width / 2, this.game.height / 2, 48); this.text(ctx, 'Click to start', this.game.width / 2, this.game.height / 2 + 40); }
  drawLevelUp(ctx) { this.game.pendingUpgrades.forEach((u, i) => this.text(ctx, `${i + 1}: ${u.name} - ${u.desc}`, this.game.width / 2, 200 + i * 40)); }
  drawPause(ctx) { this.text(ctx, 'PAUSED', this.game.width / 2, this.game.height / 2, 40); }
  drawGameOver(ctx) { this.text(ctx, 'GAME OVER', this.game.width / 2, this.game.height / 2, 40); }
  drawVictory(ctx) { this.text(ctx, 'VICTORY', this.game.width / 2, this.game.height / 2, 40); }
  handleClick() {}
}
