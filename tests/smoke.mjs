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
    // 夜の地図のラン：ごほうび → 地図 → つぎのマス
    if (g.state === 'reward') { const r = g.takeReward(0, 0); if (!r?.ok && g.state === 'reward') g.takeReward(-1); }
    if (g.state === 'map') { const c = g.choiceIds(); if (c.length) g.chooseNode(c[0]); }
    if (g.state === 'shop') g.shopLeave();
    if (g.state === 'rest') g.restHeal();
    if (g.state === 'event') { if (g.ui.eventResult) g.eventContinue(); else g.eventChoose(0); }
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
// ランの流れ：戦闘を早送りでクリア → ごほうび → 地図 → つぎのマス（保存・つづきからも）
const flow = await page.evaluate(() => {
  const g = window.__game, log = [];
  const ff = (n) => { for (let i = 0; i < n && g.state === 'playing'; i++) { g.input.keys.clear(); g.input.keys.add(i % 240 < 120 ? 'KeyA' : 'KeyD'); g.player.light = Math.max(g.player.light, 60); g.update(1 / 60); } g.input.keys.clear(); };
  for (let step = 0; step < 6; step++) {
    if (g.state === 'playing') { ff(6000); if (g.state === 'levelup') { while (g.state === 'levelup') g.chooseUpgrade(0); ff(6000); } }
    while (g.state === 'levelup') { g.chooseUpgrade(0); ff(6000); }
    log.push(g.state);
    if (g.state === 'reward') { const r = g.takeReward(0, 0); if (!r?.ok && g.state === 'reward') g.takeReward(-1); }
    else if (g.state === 'map') { if (log.filter((x) => x === 'map').length > 2) break; g.chooseNode(g.choiceIds()[0]); }
    else if (g.state === 'shop') g.shopLeave();
    else if (g.state === 'rest') g.restHeal();
    else if (g.state === 'event') { if (g.ui.eventResult) g.eventContinue(); else g.eventChoose(0); }
  }
  const saved = g.hasSavedRun();
  g.suspendToTitle(); g.continueRun();
  return { log, saved, after: g.state, path: g.run.path.length };
});
console.log('run flow', JSON.stringify(flow));
if (!flow.log.includes('reward') || !flow.log.includes('map') || !flow.saved || flow.path < 1) errors.push('run flow did not reach reward/map/save: ' + JSON.stringify(flow));

// 一本指の新機能：必殺技（流れ星）・ねがえり・ひつじの引き直し・二段階の決定
const feat = await page.evaluate(() => {
  const g = window.__game, out = {};
  g.newRun(7); g.chooseNode(g.choiceIds()[0]);
  for (let i = 0; i < 180; i++) { g.input.keys.add('KeyD'); g.update(1 / 60); } // 動いているあいだだけ時間が流れる
  g.input.keys.clear();
  // 必殺技：ゲージを満たして発動 → 3 つ目の鈴の時刻に押す
  for (let k = 0; k < 12; k++) {   // 画面に悪夢がいなければ、もう少しうろうろしてから
    g.special.gauge = 100;
    out.fired = g.useSpecial();
    if (out.fired === 'fired' || out.fired === 'queued') break;
    for (let i = 0; i < 60; i++) { g.input.keys.add(i % 120 < 60 ? 'KeyW' : 'KeyA'); g.player.light = Math.max(g.player.light, 60); g.update(1 / 60); }
    g.input.keys.clear();
  }
  for (let i = 0; i < 5; i++) g.update(1 / 60);
  out.active = !!g.special.active;
  const A = g.special.active;
  if (A) {
    const r0 = A.rings[0];
    const pressAt = r0.t0 + 0.8; // RING_T
    for (let i = 0; i < 400 && g.special.active; i++) {
      if (Math.abs(g.special.active.t - pressAt) < 1 / 120 + 1e-6 || (g.special.active.t > pressAt && !r0.grade)) g.input.presses.push(performance.now());
      g.update(1 / 60);
    }
  }
  out.grades = { ...g.special.grades };
  out.specialDone = !g.special.active && g.state === 'playing';
  // ねがえり：レベルアップを開いて引き直す
  g.levelUpQueue = 1; g.openLevelUp();
  const before = g.pendingUpgrades.map((u) => u.id).join();
  out.levelupState = g.state;
  out.rerolled = g.rerollLevelUp();
  out.rerolledAgain = g.rerollLevelUp(); // 1 戦に 1 回まで
  out.changed = before !== g.pendingUpgrades.map((u) => u.id).join();
  g.chooseUpgrade(0);
  // ごほうび：ひつじで引き直し、二段階の決定（1 回目のタップは えらぶだけ）
  g.openReward(1);
  const sheep0 = g.run.sheep;
  out.rewardRerolled = g.rerollReward();
  out.sheepSpent = sheep0 - g.run.sheep;
  const ru = g.ui.runUI;
  const n0 = g.run.slots.passive.length;
  ru.tapReward(0);
  out.afterFirstTap = g.state;
  ru.tapReward(0);
  out.afterSecondTap = g.state;
  out.took = g.run.slots.passive.length > n0 || g.state !== 'reward';
  return out;
});
console.log('features', JSON.stringify(feat));
if (!feat.fired || !feat.active || !feat.specialDone || feat.grades.perfect + feat.grades.good + feat.grades.ok < 1) errors.push('special move failed: ' + JSON.stringify(feat));
if (feat.levelupState !== 'levelup' || !feat.rerolled || feat.rerolledAgain || !feat.changed) errors.push('ねがえり failed: ' + JSON.stringify(feat));
if (!feat.rewardRerolled || feat.sheepSpent !== 1 || feat.afterFirstTap !== 'reward' || !feat.took) errors.push('reward reroll / two-step confirm failed: ' + JSON.stringify(feat));

const summary = await page.evaluate(() => {
  const g = window.__game;
  return { state: g.state, floor: g.run?.path.length, battles: g.run?.stats.battles, time: +g.time.toFixed(1), level: g.stats.level, kills: g.stats.kills, enemies: g.enemies.length, light: Math.round(g.player.light), upgrades: g.upgradeLevels };
});
if (shot) await page.screenshot({ path: shot });
await browser.close();
server.close();
console.log(JSON.stringify(summary));
if (errors.length) { console.error('ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('SMOKE OK');
