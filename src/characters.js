// STUB — to be implemented by character artist agent
export function drawNemu(ctx, x, y, o = {}) { ctx.fillStyle = '#fbf7ff'; ctx.beginPath(); ctx.arc(x, y - 10, 10, 0, 6.283); ctx.fill(); ctx.fillStyle = '#cbb8f0'; ctx.fillRect(x - 9, y, 18, 14); }
export function drawNemuPortrait(ctx, x, y, h) { ctx.fillStyle = '#cbb8f0'; ctx.fillRect(x - h * 0.2, y - h, h * 0.4, h); }
export function drawMofu(ctx, x, y, size) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, size / 2, 0, 6.283); ctx.fill(); }
export const LINES = { start: ['ねむい…けど、がんばる…'], levelup: ['えへへ…'], combo: ['ほめて…？'], hurt: ['やだぁ…いたい…'], lowLight: ['ひかり…へってる…'], bossSpawn: ['おっきいの…きた…'], victory: ['あさだ…'], gameover: ['ふぇ…'], idle: ['…すぅ'] };
const last = {};
export function sayLine(game, key) {
  const now = game.realTime || 0; if (last[key] && now - last[key] < 4) return; last[key] = now;
  const arr = LINES[key]; if (!arr || !arr.length) return;
  game.ui.say?.('nemu', arr[Math.floor(Math.random() * arr.length)], 'smile');
}
