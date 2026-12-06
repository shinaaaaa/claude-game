import { Game } from './game.js';
import { Renderer } from './render/renderer.js';

// 2 枚重ね：下 = ワールド（WebGL / PixiJS）、上 = HUD・メニュー（透明な Canvas 2D、入力もここで受ける）
const glCanvas = document.getElementById('world');
const canvas = document.getElementById('game');
const game = new Game(canvas);
window.__game = game; // テスト/デバッグ用（描画層は下で非同期に付く：game.renderer）

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.frame(dt);
  requestAnimationFrame(frame);
}

try {
  game.renderer = await Renderer.create(glCanvas, game);
  game.resize();
} catch (e) {
  console.warn('renderer init failed', e);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0b0a1f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fbf7ff'; ctx.font = `${20 * (game.dpr || 1)}px sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('このブラウザでは描画を始められませんでした', canvas.width / 2, canvas.height / 2);
}
last = performance.now();
requestAnimationFrame(frame);

// Backgrounded tab / app switch (phones): pause the game clock and open the pause screen.
// Audio suspends/resumes itself (audio.js). Reset the frame clock so there is no dt spike on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (game.state === 'playing') game.state = 'paused'; }
  else last = performance.now();
});

// Offline play (PWA). Service workers need https or localhost.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
