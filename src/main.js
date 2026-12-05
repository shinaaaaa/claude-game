import { Game } from './game.js';

const canvas = document.getElementById('game');
const game = new Game(canvas);
window.__game = game;

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.frame(dt);
  requestAnimationFrame(frame);
}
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
