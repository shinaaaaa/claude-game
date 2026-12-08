// One-thumb touch tests on an emulated Pixel 7 (real touch events through the DevTools protocol).
// Usage: node tests/touch.mjs
// Checks: drag = move (time flows), release = time stop, flick = dash, a whip that springs back against the drag
// is ignored, a flick that starts at the screen edge is ignored, the 流れ星 button: tap fires / sliding off becomes the
// joystick, and the timing tap during the special move is judged at the tap (not by the auto fallback).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.webp': 'image/webp', '.webmanifest': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));

const browser = await chromium.launch();
// Pixel 7 (viewport, touch, mobile UA). The pixel ratio is lowered to 1 only so headless software GL keeps up
// (at 2.625 a frame takes ~200 ms here and touch delivery lags behind the timing windows)
const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: Number(process.env.DPR || 1) });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e)));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => !!window.__game);
await page.waitForTimeout(600);
const cdp = await ctx.newCDPSession(page);
// Headless software GL renders slowly, and each dispatch waits for the renderer. So every touch event carries its
// own OS timestamp (the game reads event.timeStamp, like on a phone), and a gesture is queued without waiting
// between its events: the timing the game sees is the timing written here.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let clock = 0;   // ms timeline of the gesture being sent
const touch = (type, pts, at = null) => {
  const ts = (at ?? Date.now()) / 1000;
  return cdp.send('Input.dispatchTouchEvent', { type, timestamp: ts, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 })) });
};
/** Send a gesture: steps = [[type, [x,y] | null, msAfterPrevious]]; waits until all are delivered */
async function gesture(steps) {
  clock = Date.now();
  // one by one: queued touchmoves would be coalesced by the renderer and the stroke history lost
  for (const [type, p, dt] of steps) { clock += dt; await touch(type, p ? [p] : [], clock); }
  await sleep(Math.max(0, clock - Date.now()) + 150);
}
/** A stroke: [x,y] points, ms between points; lift at the last point */
async function stroke(pts, gap = 16, holdFirst = 0) {
  const steps = [['touchStart', pts[0], 0]];
  pts.slice(1).forEach((p, i) => steps.push(['touchMove', p, i === 0 ? gap + holdFirst : gap]));
  steps.push(['touchEnd', null, 8]);
  await gesture(steps);
}
const line = (x0, y0, x1, y1, n) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);

// battle, with a recorder for the per-frame input (swipes / ignored flicks / button taps are cleared each frame)
await page.evaluate(() => {
  const g = window.__game;
  g.newRun(5); g.chooseNode(g.choiceIds()[0]);
  g.addXp = () => {};                  // no level-up screens in the middle of a gesture
  const inp = g.input, end = inp.endFrame;
  window.__rec = { swipes: 0, ignored: [], taps: [], slow: 0, maxTs: 0 };
  inp.endFrame = function () {
    const R = window.__rec;
    R.swipes += this.swipes.length; R.ignored.push(...this.ignored); R.taps.push(...this.buttonTaps); R.slow += this.slowFlicks;
    if (g.state === 'playing') { g.player.light = Math.max(g.player.light, 80); R.maxTs = Math.max(R.maxTs, g.timeScale); }
    return end.call(this);
  };
});
const reset = () => page.evaluate(() => { Object.assign(window.__rec, { swipes: 0, ignored: [], taps: [], slow: 0, maxTs: 0 }); });
const rec = () => page.evaluate(() => {
  const g = window.__game;
  return { ...window.__rec, ts: g.timeScale, x: g.player.x, y: g.player.y, dashing: !!g.player.dashing, state: g.state, stick: g.input.stick.active };
});
const geo = await page.evaluate(() => {
  const g = window.__game, s = g.viewScale, z = (id) => g.input.zones.find((q) => q.id === id) || null;
  const sp = z('special');
  return { W: innerWidth, H: innerHeight, special: sp && { x: sp.x * s, y: sp.y * s, r: sp.r * s } };
});
const results = [];
console.log('frame ms', await page.evaluate(() => new Promise((res) => { const ts = []; const f = (t) => { ts.push(t); if (ts.length < 12) requestAnimationFrame(f); else res(Math.round((ts[11] - ts[1]) / 10)); }; requestAnimationFrame(f); })));
const check = (name, ok, info) => { results.push({ name, ok, info }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${JSON.stringify(info)}`); };
await sleep(300);

/** Tap anywhere when the 3rd bell of ring 0 rings (RING_T = 0.8 s after the special starts): the touch carries that time */
async function tapAtBell(p) {
  // read the ring clock inside a frame callback (right after the game's update), so the start time is exact
  const q = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
    const A = window.__game.special.active; res(A && { start: performance.now() - A.t * 1000, origin: performance.timeOrigin });
  })));
  if (!q) return;
  const at = q.origin + q.start + 800;
  await sleep(Math.max(0, at - Date.now()));
  await touch('touchStart', [p], at); await touch('touchEnd', [], at + 40);
}
// 1) drag = move: while the thumb is down and moving, time flows and Nemu moves
{
  await reset();
  const a = await rec();
  const cx = geo.W / 2, cy = geo.H * 0.62;
  await touch('touchStart', [[cx, cy]]);
  for (let i = 1; i <= 40; i++) { await sleep(16); await touch('touchMove', [[cx + Math.min(60, i * 4), cy]]); }
  await sleep(250);
  const mid = await rec();
  await touch('touchEnd', []);
  await sleep(500);
  const b = await rec();
  check('drag moves Nemu (time flows)', mid.stick && mid.x - a.x > 20 && mid.maxTs > 0.9, { dx: Math.round(mid.x - a.x), maxTs: +mid.maxTs.toFixed(2) });
  // 2) release = time stop
  check('release stops time', !b.stick && b.ts < 0.2, { ts: +b.ts.toFixed(3) });
}
// 3) flick = dash
{
  await sleep(1300); // dash recharge
  await reset();
  await stroke(line(geo.W / 2, geo.H * 0.6, geo.W / 2 + 110, geo.H * 0.6 - 40, 5), 14);
  const r = await rec();
  check('quick flick dashes', r.swipes >= 1 && r.ignored.length === 0, { swipes: r.swipes, ignored: r.ignored });
}
// 4) a whip that springs back against the drag is ignored
{
  await sleep(1300);
  await reset();
  const cx = geo.W / 2, cy = geo.H * 0.65;
  const pts = [...line(cx - 60, cy, cx + 90, cy, 20)];          // drag right (~340 ms)
  const whip = line(cx + 90, cy, cx - 80, cy, 4);               // the thumb springs back left fast
  await gesture([['touchStart', pts[0], 0], ...pts.slice(1).map((p) => ['touchMove', p, 17]), ...whip.slice(1).map((p) => ['touchMove', p, 10]), ['touchEnd', null, 6]]);
  const r = await rec();
  check('spring-back whip ignored', r.swipes === 0 && r.ignored.includes('opposite'), { swipes: r.swipes, ignored: r.ignored });
}
// 5) a flick that starts at the screen edge (system back gesture) is ignored
{
  await sleep(1300);
  await reset();
  await stroke(line(6, geo.H * 0.5, 130, geo.H * 0.5, 5), 14);
  const r = await rec();
  check('edge-start flick ignored', r.swipes === 0 && r.ignored.includes('edge'), { swipes: r.swipes, ignored: r.ignored });
}
// 6) 流れ星 button: a tap fires; sliding off the button becomes the joystick and does not fire
{
  const S = geo.special;
  check('special button is in the layout', !!S, S);
  // slide off first (gauge full, so a tap would fire)
  await page.evaluate(() => { window.__game.special.gauge = 100; });
  await reset();
  await touch('touchStart', [[S.x, S.y]]);
  for (let i = 1; i <= 12; i++) { await sleep(16); await touch('touchMove', [[S.x - i * 9, S.y - i * 6]]); }
  await sleep(150);
  const mid = await rec();
  await touch('touchEnd', []); await sleep(150);
  let r = await rec();
  const casts0 = await page.evaluate(() => window.__game.special.casts);
  check('drag off the button = joystick, no special', mid.stick && !r.taps.includes('special') && casts0 === 0, { stick: mid.stick, taps: r.taps, casts: casts0 });
  // now a tap on it (time must have run a bit so there are targets in view)
  await reset();
  await touch('touchStart', [[S.x, S.y]]); await sleep(60); await touch('touchEnd', []);
  await sleep(100);
  r = await rec();
  const sp = await page.evaluate(() => ({ casts: window.__game.special.casts, active: !!window.__game.special.active }));
  check('tap on the button fires the special', r.taps.includes('special') && sp.casts === 1 && sp.active, { taps: r.taps, ...sp });
  // 7) timing tap: tap when the 3rd bell rings (ring 0 lands at RING_T = 0.8 s)
  await tapAtBell([geo.W * 0.5, geo.H * 0.5]);
  await page.waitForFunction(() => !window.__game.special.active, null, { timeout: 5000 });
  const g = await page.evaluate(() => ({ grades: window.__game.special.grades }));
  const tapped = g.grades.perfect + g.grades.good + g.grades.ok;
  check('timing tap is judged', tapped === 1 && g.grades.perfect + g.grades.good === 1, g);
}
// the timing tap must come from the tap itself, not the auto fallback: same again, checking the judge time
{
  await page.evaluate(() => { window.__game.special.gauge = 100; });
  await sleep(200);
  const S = geo.special;
  await touch('touchStart', [[S.x, S.y]]); await sleep(50); await touch('touchEnd', []);
  await tapAtBell([geo.W * 0.4, geo.H * 0.4]);
  const j = await page.evaluate(async () => {
    const A = window.__game.special.active; if (!A) return null;
    await new Promise((r) => setTimeout(r, 100));
    return { grade: A.rings[0].grade, judgeT: +A.rings[0].judgeT.toFixed(3) };
  });
  // with the ふつう setting an untouched ring is judged 'ok' at 0.8 + AUTO_LATE (1.05 s)
  check('timing tap judged at the tap (not auto)', j && (j.grade === 'perfect' || j.grade === 'good') && j.judgeT < 1.05, j);
}

await browser.close();
server.close();
if (errors.length) console.error('PAGE ERRORS:\n' + errors.join('\n'));
const bad = results.filter((r) => !r.ok);
if (bad.length || errors.length) { console.error(`TOUCH FAIL (${bad.length})`); process.exit(1); }
console.log(`TOUCH OK (${results.length} checks)`);
