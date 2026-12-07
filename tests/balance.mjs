// Balance harness: runs the real game headlessly with a scripted bot at accelerated time.
// Usage: node tests/balance.mjs [runs=6] [policies=all] [seedBase=1]
//   policies (comma separated): human (good picks, ~6 decisions/s), random (random picks),
//   casual (random picks, slow reactions, sloppy aim), passive (never attacks),
//   kite / aggro (frame-perfect superhuman bots). all = human,random,casual
//   e.g. node tests/balance.mjs 4 human,casual
// The page's own requestAnimationFrame loop is disabled; the harness calls game.update(dt)
// directly (fixed 1/60 s steps) and drives the shared `input` object, so a 5-minute run
// takes a few seconds. Math.random is replaced with a seeded PRNG for reproducible runs.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNS = Number(process.argv[2] || 6);
const POLICY = process.argv[3] || 'all';
const SEED0 = Number(process.argv[4] || 1);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();

// ---------------------------------------------------------------------------
// In-page bot. Runs `frames` fixed steps and returns sampled metrics.
function botScript() {
  window.__bot = {
    setup(policy) {
      const g = window.__game;
      this.policy = policy;
      this.dmg = {}; this.hitsTaken = 0; this.hitSrc = {}; this.dmgTaken = 0; this.minLight = 100;
      this.samples = []; this.lastKills = 0; this.lastDmgTotal = 0; this.nextSample = 15;
      this.picks = []; this.orbitDir = 1; this.flipT = 0; this.dashes = 0; this.dashHits = 0;
      this.bossSpawnT = null; this.bossKillT = null; this.bossHpAtEnd = null;
      this.peakEnemies = 0; this.levelAt = {};
      g.start();
      // instrument damage by source
      const self = this;
      const E = g.enemies.constructor; // Array; patch prototype via first created enemy later
      this._patched = false;
      const origHurt = g.player.hurt.bind(g.player);
      g.player.hurt = function (amount, game, src) {
        const ok = origHurt(amount, game, src);
        if (ok) {
          self.hitsTaken++; self.dmgTaken += amount;
          const k = (game.boss ? 'B:' : '') + (src?.type || (src && 'vx' in src ? 'bullet' : 'other')) + '/' + amount;
          self.hitSrc[k] = (self.hitSrc[k] || 0) + 1;
        }
        return ok;
      };
    },
    patchEnemies(g) {
      if (this._patched || !g.enemies.length) return;
      const proto = Object.getPrototypeOf(Object.getPrototypeOf(g.enemies[0]).constructor === Object ? g.enemies[0] : g.enemies[0]);
      // find base Enemy prototype (Boss extends Enemy)
      let pr = Object.getPrototypeOf(g.enemies[0]);
      while (Object.getPrototypeOf(pr) && Object.getPrototypeOf(pr).takeDamage) pr = Object.getPrototypeOf(pr);
      const orig = pr.takeDamage;
      const self = this;
      pr.takeDamage = function (amount, game, o = {}) {
        if (!this.dead) {
          const real = Math.min(amount, Math.max(0, this.hp));
          const k = (this.isBoss ? 'B:' : '') + (o.source || 'dash');
          self.dmg[k] = (self.dmg[k] || 0) + real;
        }
        return orig.call(this, amount, game, o);
      };
      this._patched = true;
      void proto;
    },
    choose(g) {
      const ups = g.pendingUpgrades;
      let idx = 0;
      if (this.policy === 'random' || this.policy === 'casual') idx = Math.floor(Math.random() * ups.length);
      else {
        // simple "build" policy: evolutions > chain cores > offense > defense
        const pri = {
          evolution: 100, pofu: 40, shower: 38, meteor: 36, spill: 34, konpeito: 30, mofu: 30, trail: 28, cozy: 26,
          hug: 25, sheep: 22, spare: 20, bigpillow: 18, warmth: 18, milk: 16, lost: 16, candy: 15, wish: 14,
          thud: 24, landing: 14, yumeutsutsu: 12, veil: 12, lullaby: 10, longdream: 10, feather: 9, net: 8, lantern: 5,
        };
        let best = -1;
        ups.forEach((u, i) => {
          let s = u.rarity === 'evolution' ? 100 : (pri[u.id] ?? 1);
          if (g.player.light / g.player.maxLight < 0.4 && ['milk', 'veil', 'lullaby', 'fb_milk', 'fb_star'].includes(u.id)) s += 30;
          if (s > best) { best = s; idx = i; }
        });
      }
      this.picks.push(ups[idx]?.id);
      g.chooseUpgrade(idx);
    },
    // Steering: repel from enemies/bullets, orbit around threats, dash into clusters.
    think(g, frame) {
      const p = g.player, inp = g.input;
      // human-ish players react ~6 times per second and read a smaller area
      const human = this.policy !== 'kite' && this.policy !== 'aggro';
      const casual = this.policy === 'casual';
      if (human && frame % (casual ? 20 : 10) !== 0 && this._keys) { inp.keys.clear(); for (const k of this._keys) inp.keys.add(k); return this.thinkDash(g, frame, 0); }
      let fx = 0, fy = 0, cx = 0, cy = 0, cn = 0;
      let near = null, nd = 1e9;
      for (const e of g.enemies) {
        if (e.dead) continue;
        const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
        if (d < nd) { nd = d; near = e; }
        const R = e.isBoss ? (casual ? 220 : 340) : (casual ? 100 : human ? 130 : 170);
        if (d < R) { const w = (R - d) / R * (e.isBoss ? 3 : 1) * (e.state === 'roll' ? 3 : 1); fx += dx / d * w; fy += dy / d * w; }
      }
      for (const b of g.enemyBullets) {
        const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
        if (d < 120) {
          // sidestep perpendicular to bullet velocity
          const vl = Math.hypot(b.vx, b.vy) || 1; let sx = -b.vy / vl, sy = b.vx / vl;
          if (sx * dx + sy * dy < 0) { sx = -sx; sy = -sy; }
          const w = (120 - d) / 120 * 2.5; fx += sx * w; fy += sy * w;
        }
      }
      if (g.boss) for (const h of g.boss.hazards) {
        if (h.done) continue;
        const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1;
        if (d < h.r + 40) { fx += dx / d * 3; fy += dy / d * 3; }
      }
      // orbit: tangential component so we circle-strafe instead of running away forever
      this.flipT -= 1 / 60;
      if (this.flipT <= 0) { this.flipT = 4 + Math.random() * 4; this.orbitDir *= -1; }
      const fl = Math.hypot(fx, fy);
      let mx, my;
      if (fl > 0.05) { mx = fx / fl + (-fy / fl) * 0.6 * this.orbitDir; my = fy / fl + (fx / fl) * 0.6 * this.orbitDir; }
      else if (near) { // approach to farm, but circle at a safe distance instead of walking into it
        const dx = near.x - p.x, dy = near.y - p.y, d = Math.hypot(dx, dy) || 1;
        const k = d > 200 ? 1 : 0;
        mx = dx / d * k - dy / d * this.orbitDir; my = dy / d * k + dx / d * this.orbitDir;
      }
      else { mx = Math.cos(frame / 200); my = Math.sin(frame / 200); }
      // pickups: drift toward big xp when safe
      if (fl < 0.5 && this.policy !== 'aggro') {
        let bp = null, bd = 260 * 260;
        for (const k of g.pickups) { const d = (k.x - p.x) ** 2 + (k.y - p.y) ** 2; if (d < bd) { bd = d; bp = k; } }
        if (bp) { const dx = bp.x - p.x, dy = bp.y - p.y, d = Math.hypot(dx, dy) || 1; mx += dx / d; my += dy / d; }
      }
      inp.keys.clear();
      if (mx < -0.3) inp.keys.add('KeyA'); if (mx > 0.3) inp.keys.add('KeyD');
      if (my < -0.3) inp.keys.add('KeyW'); if (my > 0.3) inp.keys.add('KeyS');
      if (!inp.keys.size) inp.keys.add('KeyD');
      this._keys = [...inp.keys];
      return this.thinkDash(g, frame, fl);
    },
    thinkDash(g, frame, fl) {
      const p = g.player, inp = g.input;

      if (this.policy === 'passive') return;
      // human-ish: slower decisions, aim noise, dash cooldown
      const human = this.policy !== 'kite' && this.policy !== 'aggro', casual = this.policy === 'casual';
      if (human) {
        this.humanCd = (this.humanCd || 0) - 1 / 60;
        if (this.humanCd > 0 || frame % 12 !== 0) return;
      }
      // dash target: the point along which most enemies lie within dash range
      const minCharges = this.policy === 'aggro' ? 1 : (fl > 1.2 ? 1 : 2);
      if (p.dashCharges >= minCharges && !p.dashing && frame % 6 === 0) {
        const R = p.stats.dashRange, half = p.stats.dashWidth / 2;
        let best = null, bs = 0;
        const cand = [];
        for (const e of g.enemies) { if (!e.dead && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (R + 40) ** 2) cand.push(e); }
        // players aim at the boss on purpose: put it first in the candidate list
        if (g.boss && (g.boss.x - p.x) ** 2 + (g.boss.y - p.y) ** 2 < (R + g.boss.r) ** 2) cand.unshift(g.boss);
        const maxCand = human ? 6 : 24;
        for (let i = 0; i < Math.min(cand.length, maxCand); i++) {
          const t = cand[i];
          const ang = Math.atan2(t.y - p.y, t.x - p.x);
          const ux = Math.cos(ang), uy = Math.sin(ang);
          let score = 0;
          for (const e of cand) {
            const rx = e.x - p.x, ry = e.y - p.y, along = rx * ux + ry * uy;
            if (along < -10 || along > R + e.r) continue;
            const perp = Math.abs(rx * uy - ry * ux);
            if (perp < half + e.r) score += e.isBoss ? 6 : 1;
          }
          if (score > bs) { bs = score; best = ang; }
        }
        // escape dash when surrounded and hurt
        const threshold = this.policy === 'aggro' ? 1 : 2;
        if (best !== null && bs >= threshold) {
          if (human) { best += (Math.random() - 0.5) * (casual ? 1.0 : 0.5); this.humanCd = casual ? 0.8 : 0.45; }
          const sx = g.width / 2 + Math.cos(best) * R, sy = g.height / 2 + Math.sin(best) * R;
          // mouse is in screen coords; camera lags slightly so compute via worldToScreen
          const s = g.worldToScreen(p.x + Math.cos(best) * R, p.y + Math.sin(best) * R);
          inp.mouse.x = s.x; inp.mouse.y = s.y; inp.mouse.clicked = true;
          this.dashes++; this.dashHits += bs;
          void sx; void sy;
        }
      }
    },
    run(frames, maxT) {
      const g = window.__game;
      const dt = 1 / 60;
      for (let f = 0; f < frames; f++) {
        if (g.state === 'levelup') this.choose(g);
        if (g.state !== 'playing') break;
        if (g.boss && this.bossHits0 === undefined) this.bossHits0 = this.hitsTaken;
        this.patchEnemies(g);
        this.think(g, f);
        g.update(dt);
        g.input.endFrame();
        if (g.time < 60) this.hits60 = this.hitsTaken;
        if (g.player.light < this.minLight) this.minLight = g.player.light;
        if (g.enemies.length > this.peakEnemies) this.peakEnemies = g.enemies.length;
        if (g.stats.bossSpawned && this.bossSpawnT === null) this.bossSpawnT = g.time;
        if (g.stats.bossDefeated && this.bossKillT === null) this.bossKillT = g.time;
        if (g.boss) { this.bossHpAtEnd = g.boss.hp / g.boss.maxHp; this.bossD = (this.bossD || 0) + Math.hypot(g.boss.x - g.player.x, g.boss.y - g.player.y); this.bossN = (this.bossN || 0) + 1; }
        for (const L of [5, 10, 15, 20, 25, 30]) if (g.stats.level >= L && this.levelAt[L] === undefined) this.levelAt[L] = Math.round(g.time);
        if (g.time >= this.nextSample) {
          const tot = Object.values(this.dmg).reduce((a, b) => a + b, 0);
          this.samples.push({ t: Math.round(g.time), lv: g.stats.level, kills: g.stats.kills, kps: +((g.stats.kills - this.lastKills) / 15).toFixed(1),
            dps: Math.round((tot - this.lastDmgTotal) / 15), hp: Math.round(g.player.light), maxHp: g.player.maxLight, en: g.enemies.length });
          this.lastKills = g.stats.kills; this.lastDmgTotal = tot; this.nextSample += 15;
        }
        if (g.time > maxT) break;
      }
      return { state: g.state, time: g.time };
    },
    report() {
      const g = window.__game;
      return {
        state: g.state, time: +g.time.toFixed(1), level: g.stats.level, kills: g.stats.kills, maxCombo: g.stats.maxCombo,
        minLight: Math.round(this.minLight), hits60: this.hits60 || 0, hitsTaken: this.hitsTaken, dmgTaken: Math.round(this.dmgTaken), peakEnemies: this.peakEnemies,
        bossSpawnT: this.bossSpawnT && Math.round(this.bossSpawnT), bossKillT: this.bossKillT && Math.round(this.bossKillT),
        bossHits: this.bossHits0 === undefined ? null : this.hitsTaken - this.bossHits0, bossHp: this.bossHpAtEnd === null ? null : +this.bossHpAtEnd.toFixed(2), dashes: this.dashes, bossDist: this.bossN ? Math.round(this.bossD / this.bossN) : null, hitSrc: this.hitSrc,
        dmg: Object.fromEntries(Object.entries(this.dmg).map(([k, v]) => [k, Math.round(v)])), levelAt: this.levelAt,
        samples: this.samples, picks: this.picks, upgrades: g.upgradeLevels,
      };
    },
  };
}

async function runOne(seed, policy) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((seed) => {
    // seeded PRNG (mulberry32)
    let a = seed >>> 0;
    Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    window.requestAnimationFrame = () => 0; // the harness drives the loop
  }, seed);
  await page.goto(url);
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate(botScript);
  await page.evaluate((pol) => window.__bot.setup(pol), policy);
  const MAX_T = 300 + 150;
  // optional screenshots: SHOTS=60,180,310 SHOT_DIR=/some/dir node tests/balance.mjs 1 human
  const shots = (process.env.SHOTS || '').split(',').filter(Boolean).map(Number);
  for (;;) {
    const stop = shots.length ? Math.min(MAX_T, shots[0]) : MAX_T;
    const r = await page.evaluate((m) => window.__bot.run(1800, m), stop);
    if (shots.length && r.time >= shots[0]) {
      await page.evaluate(() => window.__game.draw());
      await page.screenshot({ path: path.join(process.env.SHOT_DIR || '.', `bal_${policy}_s${seed}_${shots[0]}.png`) });
      shots.shift();
      continue;
    }
    if (r.state !== 'playing' && r.state !== 'levelup') break;
    if (r.time > MAX_T) break;
  }
  // render one frame to make sure drawing at the final state is error free
  await page.evaluate(() => window.__game.draw());
  const rep = await page.evaluate(() => window.__bot.report());
  await page.close();
  return { seed, policy, ...rep, errors };
}

const policies = POLICY === 'all' ? ['human', 'random', 'casual'] : POLICY.split(',');
const results = [];
for (const pol of policies) {
  for (let i = 0; i < RUNS; i++) {
    const r = await runOne(SEED0 + i, pol);
    results.push(r);
    const end = r.state === 'victory' ? `WIN@${r.bossKillT}(fight ${r.bossKillT - r.bossSpawnT}s)` : r.state === 'gameover' ? `DIED@${r.time}` : `ALIVE@${r.time}`;
    console.log(`[${pol} s${r.seed}] ${end} lv${r.level} kills${r.kills} combo${r.maxCombo} minHP${r.minLight} hits${r.hitsTaken}(<60s:${r.hits60}) boss=${r.bossHp} bossHits=${r.bossHits} bossDist=${r.bossDist} lvAt=${JSON.stringify(r.levelAt)}`);
    console.log('   dmg', JSON.stringify(r.dmg));
    console.log('   hitSrc', JSON.stringify(r.hitSrc));
    console.log('   ' + r.samples.map((s) => `${s.t}s:L${s.lv} k/s${s.kps} dps${s.dps} hp${s.hp}/${s.maxHp} en${s.en}`).join(' | '));
    console.log('   picks', r.picks.join(','));
    if (r.errors.length) console.log('   ERRORS', r.errors.slice(0, 3));
  }
}
// aggregate
const agg = {};
for (const r of results) {
  const a = (agg[r.policy] ??= { n: 0, win: 0, died: 0, deathT: [], bossReached: 0, bossHp: [], lv: [], kills: [] });
  a.n++; if (r.state === 'victory') a.win++; if (r.state === 'gameover') { a.died++; a.deathT.push(r.time); }
  if (r.bossSpawnT) a.bossReached++; if (r.bossHp !== null) a.bossHp.push(r.state === 'victory' ? 0 : r.bossHp);
  a.lv.push(r.level); a.kills.push(r.kills);
}
const avg = (v) => (v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(1) : '-');
console.log('\nSUMMARY');
for (const [k, a] of Object.entries(agg)) console.log(`${k}: win ${a.win}/${a.n}, died ${a.died} (avg t ${avg(a.deathT)}), boss reached ${a.bossReached}, avg boss hp left ${avg(a.bossHp)}, avg lv ${avg(a.lv)}, avg kills ${avg(a.kills)}`);
// curve: averages per time bucket (alive runs only)
console.log('\nCURVE (avg over runs alive at that time): t  level  kills/s  dps  hp%  enemies');
for (const pol of policies) {
  const rs = results.filter((r) => r.policy === pol);
  const line = [];
  for (const T of [30, 60, 90, 120, 150, 180, 210, 240, 270, 300]) {
    const ss = rs.map((r) => r.samples.find((x) => x.t === T)).filter(Boolean);
    if (!ss.length) continue;
    const m = (f) => Math.round(ss.reduce((a, x) => a + f(x), 0) / ss.length);
    line.push(`${T}s L${m((x) => x.lv)} ${m((x) => x.kps)}k/s ${m((x) => x.dps)}dps ${m((x) => 100 * x.hp / x.maxHp)}% en${m((x) => x.en)} (n${ss.length})`);
  }
  console.log(pol.padEnd(7), line.join(' | '));
  const fights = rs.filter((r) => r.state === 'victory').map((r) => r.bossKillT - r.bossSpawnT).sort((a, b) => a - b);
  console.log(''.padEnd(7), 'boss fight lengths (wins):', fights.join(', ') || '-');
}
await browser.close();
server.close();
if (results.some((r) => r.errors.length)) { console.log('ERRORS present'); process.exit(1); }
