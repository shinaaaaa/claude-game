// Screenshots of the one-thumb layout for review (portrait phone 412×915 and one desktop 1280×720).
// Usage: node tests/screens.mjs <outDir>
// Scenes: battle (HUD), battle with the special move's timing ring, level-up (after one ねがえり), reward (ひつじ),
// shop, rest, event, map, pause sheet; desktop battle + level-up.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || 'shots');
fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp', '.webmanifest': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const errors = [];

async function session(viewport, touch, scenes) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|ReadPixels/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => { let a = 7; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__game);
  await page.waitForTimeout(800);
  const snap = async (name, wait = 700) => { await page.waitForTimeout(wait); await page.screenshot({ path: path.join(out, `${name}.png`) }); console.log('shot', name, await page.evaluate(() => window.__game.state)); };
  await scenes(page, snap);
  await ctx.close();
}

// ---- portrait phone ----
await session({ width: 412, height: 915 }, true, async (page, snap) => {
  await page.evaluate(() => {
    const g = window.__game; g.input.usingTouch = true;
    g.newRun(4242);
    g.run.slots.passive.push({ id: 'hug', lv: 2 }, { id: 'konpeito', lv: 1 }, { id: 'bell', lv: 1 });
    g.run.sheep = 2; g.run.weaponUse = { mofu: 3, shower: 2 };
  });
  await snap('map');
  // battle (elite: big target for the special and the かさね)
  await page.evaluate(() => {
    const g = window.__game; const n = g.run.map.find((x) => x.type === 'battle' && x.f === 0);
    g.run.at = null; g.enterNode(n.id);
    while (g.state === 'levelup') g.chooseUpgrade(0);
    for (let i = 0; i < 60 * 8; i++) { g.input.keys.clear(); g.input.keys.add(i % 120 < 60 ? 'KeyA' : 'KeyD'); g.player.light = Math.max(g.player.light, 80); g.update(1 / 60); while (g.state === 'levelup') g.chooseUpgrade(0); }
    g.input.keys.clear();
  });
  await snap('battle', 400);
  await page.evaluate(() => {
    const g = window.__game;
    g.special.gauge = 100;
    const r = g.useSpecial();
    window.__sp = r;
  });
  await snap('battle-special-ring', 380);
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const g = window.__game; g.levelUpQueue = 2; g.openLevelUp(); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.__game.rerollLevelUp(); });
  await snap('levelup-reroll', 1100);
  await page.evaluate(() => { const g = window.__game; while (g.state === 'levelup') g.chooseUpgrade(0); g.state = 'paused'; });
  await snap('pause-sheet');
  await page.evaluate(() => { const g = window.__game; g.state = 'playing'; g.clearBattle(); for (let i = 0; i < 200 && g.state === 'playing'; i++) g.update(1 / 60); });
  await snap('reward-sheep', 900);
  await page.evaluate(() => { const g = window.__game; g.ui.runUI.tapReward(0); });
  await snap('reward-selected', 300);
  for (const kind of ['shop', 'rest', 'event']) {
    await page.evaluate((kind) => { const g = window.__game; g.run.pending = null; const n = g.run.map.find((x) => x.type === kind); g.run.cur = null; g.enterNode(n.id); }, kind);
    await snap(kind, 900);
  }
  await page.evaluate(() => { const g = window.__game; g.run.cur = null; g.run.pending = null; g.state = 'map'; });
  await page.waitForTimeout(300);
  await page.evaluate(() => { const g = window.__game; g.ui.runUI.buildOpen = true; });
  await snap('map-build');
});

// ---- desktop ----
await session({ width: 1280, height: 720 }, false, async (page, snap) => {
  await page.evaluate(() => {
    const g = window.__game; g.newRun(99);
    const n = g.run.map.find((x) => x.type === 'battle' && x.f === 0); g.enterNode(n.id);
    for (let i = 0; i < 60 * 6; i++) { g.input.keys.clear(); g.input.keys.add(i % 120 < 60 ? 'KeyW' : 'KeyS'); g.update(1 / 60); while (g.state === 'levelup') g.chooseUpgrade(0); }
    g.input.keys.clear();
  });
  await snap('desktop-battle', 400);
  await page.evaluate(() => { const g = window.__game; g.levelUpQueue = 1; g.openLevelUp(); });
  await snap('desktop-levelup', 1100);
});

await browser.close();
server.close();
if (errors.length) { console.error('ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('SCREENS OK →', out);
