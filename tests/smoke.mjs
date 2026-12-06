// Smoke test: serve the repo, load the game, auto-play, assert no console errors.
// Usage: node tests/smoke.mjs [seconds=20] [screenshotPath]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // globally installed in CI/dev env
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seconds = Number(process.argv[2] || 20);
const shot = process.argv[3];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e)));
// headless Chromium の GPU ドライバの性能メッセージ（ReadPixels の待ち）はゲームのエラーではない
const benign = (t) => /GL Driver Message|GPU stall due to ReadPixels/.test(t);
page.on('console', (m) => { if (m.type() === 'error' && !benign(m.text())) errors.push(m.text()); });
await page.goto(url);
await page.waitForTimeout(500);
await page.mouse.click(640, 360); // start
await page.waitForTimeout(300);

// Auto-play: circle-strafe, aim at nearest enemy, take first upgrade when offered.
const keys = ['KeyW', 'KeyD', 'KeyS', 'KeyA'];
const t0 = Date.now();
let k = 0;
while (Date.now() - t0 < seconds * 1000) {
  const st = await page.evaluate(() => {
    const g = window.__game;
    if (g.state === 'levelup') g.chooseUpgrade(0);
    if (g.state === 'playing') g.player.light = Math.max(g.player.light, 30); // keep alive for test
    let best = null, bd = 1e18;
    for (const e of g.enemies) { const d = (e.x - g.player.x) ** 2 + (e.y - g.player.y) ** 2; if (d < bd) { bd = d; best = e; } }
    const s = best ? g.worldToScreen(best.x, best.y) : { x: 700, y: 360 };
    return { state: g.state, sx: s.x, sy: s.y };
  });
  await page.mouse.move(st.sx, st.sy);
  if (st.state === "playing" && k % 2 === 0) await page.mouse.click(st.sx, st.sy); // dash-slash
  await page.keyboard.down(keys[k % 4]);
  await page.waitForTimeout(400);
  await page.keyboard.up(keys[k % 4]);
  k++;
}
const summary = await page.evaluate(() => {
  const g = window.__game;
  return { state: g.state, time: +g.time.toFixed(1), level: g.stats.level, kills: g.stats.kills, enemies: g.enemies.length, light: Math.round(g.player.light), upgrades: g.upgradeLevels };
});
if (shot) await page.screenshot({ path: shot });
await browser.close();
server.close();
console.log(JSON.stringify(summary));
if (errors.length) { console.error('ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('SMOKE OK');
