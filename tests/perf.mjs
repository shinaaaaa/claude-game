// Performance probe: phone-portrait viewport, CPU throttled, forced heavy musou scene.
// Usage: node tests/perf.mjs [seconds=6] [throttle=4] [quality=auto|high|mid|low]
// Reports frame interval, update / draw JS time, per-section JS time of the WebGL renderer (src/render) and the
// HUD overlay, and WebGL draw calls per frame. Headless Chromium renders WebGL with SwiftShader (software GL),
// so absolute frame times are pessimistic; compare JS time and draw calls.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seconds = Number(process.argv[2] || 6);
const throttle = Number(process.argv[3] || 4);
const quality = process.argv[4] || 'auto';
const ablate = (process.env.ABLATE || '').split(',').filter(Boolean);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/${process.env.QS || ''}`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e)));
page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver Message/.test(m.text())) errors.push(m.text()); });
// count WebGL draw calls
await page.addInitScript(() => {
  window.__dc = 0;
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const f = C.prototype[k]; if (!f) continue;
      C.prototype[k] = function (...a) { window.__dc++; return f.apply(this, a); };
    }
  }
});
const cdp = await context.newCDPSession(page);
await page.goto(url);
await page.waitForFunction(() => !!window.__game?.renderer, null, { polling: 100, timeout: 20000 });
await page.waitForTimeout(300);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });

await page.evaluate(async ({ quality, ablate }) => {
  const g = window.__game;
  const { createEnemy } = await import('/src/enemies.js');
  g.start();
  if (quality !== 'auto' && g.fx.setQuality) g.fx.setQuality(quality);
  // a pile of upgrades so the chain effects are active
  for (let i = 0; i < 40; i++) { g.levelUpQueue = 0; g.openLevelUp?.(); if (g.state === 'levelup') g.chooseUpgrade(i % 3); }
  g.state = 'playing';
  const types = ['sheep', 'lamb', 'eyecloud', 'crescent', 'weepstar', 'furball', 'clock'];
  window.__heavy = () => {
    const p = g.player;
    p.light = p.maxLight; p.invuln = 99;
    if (g.state === 'levelup') g.chooseUpgrade(0);
    while (g.enemies.length < 300) {
      const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 420;
      g.enemies.push(createEnemy(types[(Math.random() * types.length) | 0], p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, g));
    }
    for (let i = 0; i < 6; i++) {
      const e = g.enemies[(Math.random() * g.enemies.length) | 0];
      g.fx.burst(e.x, e.y, '#fff6d8', 18, 260, 0.6);
    }
    g.fx.addLight(p.x + (Math.random() - 0.5) * 400, p.y + (Math.random() - 0.5) * 600, 140, 0.4);
    if (Math.random() < 0.04) g.fx.shatter(p.x, p.y, 3);
    if (Math.random() < 0.15) g.fx.slashTrail(p.x - 200, p.y, p.x + 200, p.y + 40, 40, '#e9dcff');
    if (Math.random() < 0.3) g.fx.floatText(p.x, p.y - 40, '123', '#fff', 15);
    g.combo.count = Math.max(g.combo.count, 60); g.combo.timer = 2;
  };
  // instrument
  const T = (window.__perf = { frames: [], upd: [], drw: [], dc: [], sec: {} });
  const wrap = (obj, name, key) => {
    const f = obj[name].bind(obj);
    if (ablate.includes(key)) { obj[name] = () => {}; return; }
    obj[name] = (...a) => { const t0 = performance.now(); const r = f(...a); (T.sec[key] ||= []).push(performance.now() - t0); return r; };
  };
  const R = g.renderer;
  wrap(R.bg, 'sync', 'bg'); wrap(R.enemies, 'sync', 'enemies'); wrap(R.pickups, 'sync', 'pickups'); wrap(R.fxWorld, 'sync', 'fxWorld');
  wrap(R.light, 'sync', 'light'); wrap(R.threats, 'sync', 'threats'); wrap(R.playerFx, 'sync', 'playerFx'); wrap(R.renderer, 'render', 'glRender');
  if (R.hud) wrap(R.hud, 'sync', 'hud'); else wrap(g.ui, 'drawHUD', 'hud');
  if (g.ui.drawOverlay) wrap(g.ui, 'drawOverlay', 'overlay');
  const fu = g.update.bind(g), fd = g.draw.bind(g);
  g.update = (dt) => { window.__heavy(); const t0 = performance.now(); fu(dt); T.upd.push(performance.now() - t0); };
  g.draw = () => { const d0 = window.__dc; const t0 = performance.now(); fd(); T.drw.push(performance.now() - t0); T.dc.push(window.__dc - d0); };
  let last = 0;
  const loop = (now) => { if (last) T.frames.push(now - last); last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}, { quality, ablate });

// EVAL='js' : extra setup for experiments (e.g. hide a layer: EVAL='__game.renderer.bg.nebula.renderable=false')
if (process.env.EVAL) await page.evaluate(process.env.EVAL);
// keep moving so the world time flows (musou)
const keys = ['KeyD', 'KeyS', 'KeyA', 'KeyW'];
await page.waitForTimeout(1500); // warm-up
await page.evaluate(() => { const T = window.__perf; T.frames.length = T.upd.length = T.drw.length = T.dc.length = 0; T.sec = {}; });
const t0 = Date.now(); let k = 0;
while (Date.now() - t0 < seconds * 1000) {
  await page.keyboard.down(keys[k % 4]); await page.waitForTimeout(500); await page.keyboard.up(keys[k % 4]); k++;
}
const res = await page.evaluate(() => {
  const T = window.__perf, g = window.__game;
  const st = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const avg = a.reduce((x, y) => x + y, 0) / a.length; return { avg: +avg.toFixed(2), p50: +s[s.length >> 1].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), n: a.length }; };
  const sec = {}; for (const k in T.sec) sec[k] = st(T.sec[k]).avg;
  return { renderer: g.renderer.type, frame: st(T.frames), fps: +(1000 / st(T.frames).avg).toFixed(1), update: st(T.upd), draw: st(T.drw), drawCalls: st(T.dc), sections: sec,
    enemies: g.enemies.length, particles: g.fx.parts.length, lights: g.fx.lights.length, quality: g.fx.quality ?? null };
});
if (process.env.SHOT) {
  await page.evaluate(() => { const g = window.__game; g.fx.shatter(g.player.x, g.player.y, 2); g.fx.flash('#fff6e8', 0.2); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: process.env.SHOT });
}
await browser.close(); server.close();
console.log(JSON.stringify(res, null, 1));
if (errors.length) { console.error('ERRORS:\n' + errors.slice(0, 5).join('\n')); process.exit(1); }
