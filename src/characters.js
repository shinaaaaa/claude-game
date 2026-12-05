// STUB — to be implemented by character artist agent
export function drawTomori(ctx, x, y, o = {}) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y - 10, 10, 0, 6.283); ctx.fill(); ctx.fillStyle = '#c33'; ctx.fillRect(x - 8, y, 16, 12); }
export function drawTomoriPortrait(ctx, x, y, h) { ctx.fillStyle = '#fff'; ctx.fillRect(x - h * 0.2, y - h, h * 0.4, h); }
export function drawYoi(ctx, x, y, o = {}) { ctx.fillStyle = '#326'; ctx.beginPath(); ctx.arc(x, y, 50, 0, 6.283); ctx.fill(); }
export function drawYoiPortrait(ctx, x, y, h) { ctx.fillStyle = '#326'; ctx.fillRect(x - h * 0.2, y - h, h * 0.4, h); }
export const LINES = { start: ['いくよ！'], levelup: ['まだまだ！'], combo: ['見えた！'], hurt: ['いたっ'], lowLight: ['光が…'], bossSpawn: ['来る…！'], victory: ['やった！'], gameover: ['ごめん…'], yoiAppear: ['灯…'], yoiPhase: ['まだよ'], yoiDefeat: ['…眩しい'] };
const last = {};
export function sayLine(game, key, who = 'tomori') {
  const now = game.realTime || 0; if (last[key] && now - last[key] < 4) return; last[key] = now;
  const arr = LINES[key]; if (!arr || !arr.length) return;
  game.ui.say?.(who, arr[Math.floor(Math.random() * arr.length)]);
}
