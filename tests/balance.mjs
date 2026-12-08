// Balance harness: plays whole map runs (one night = map → battles/elite/shop/rest/events → boss)
// headlessly with a scripted bot at accelerated time, and reports per-battle length, boss time-to-kill and run length.
// Usage: node tests/balance.mjs [runs=6] [policies=all] [seedBase=1]
//   policies (comma separated): human (good picks, ~6 decisions/s), random (random picks),
//   casual (random picks, slow reactions, sloppy aim, sloppy timing), passive (never attacks),
//   aim (plays like human but commits to one evolution path: takes the partner おまもり the reward keeps offering,
//        then levels that わざ in every battle), aim:<weapon id> (same, but starts the night holding that わざ's
//        partner おまもり — a test cheat to check one evolution, e.g. aim:lance), kite / aggro (superhuman bots).
//   all = aim,human,casual
//   e.g. node tests/balance.mjs 4 human,casual
// Environment: VIEW=390x844 (default portrait phone; 1280x720 for desktop), ASSIST=0 (turn the dash aim assist off),
//   SPECIAL=0 (the bot never uses the special move), SIGMA=<s> (override the timing-tap error of every policy, seconds)
// Every policy uses the special move (おやすみの流れ星) when it is ready and a big target (or a crowd) is on screen,
// and taps the timing ring with a policy-specific error (aim 0.06 s, human 0.09 s, casual 0.2 s and forgets half the time).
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
const [VW, VH] = (process.env.VIEW || '390x844').split('x').map(Number);
const VIEWPORT = { width: VW, height: VH };
const ENV = { SIGMA: process.env.SIGMA, SPECIAL: process.env.SPECIAL, ASSIST: process.env.ASSIST };

// ---------------------------------------------------------------------------
// In-page bot. Runs `frames` fixed steps and returns sampled metrics.
function botScript() {
  window.__bot = {
    setup(policy) {
      const g = window.__game;
      g.fixedStep = true;   // the ring of the special follows the simulated clock, not the wall clock
      this.aimFor = policy.startsWith('aim:') ? policy.slice(4) : null;
      this.policy = policy.startsWith('aim') ? 'aim' : policy;
      this.aimTarget = this.aimFor; this.evoFloors = [];
      this.dmg = {}; this.hitsTaken = 0; this.hitSrc = {}; this.dmgTaken = 0; this.minLight = 100;
      this.samples = []; this.lastKills = 0; this.lastDmgTotal = 0; this.nextSample = 15;
      this.picks = []; this.orbitDir = 1; this.flipT = 0; this.dashes = 0; this.dashHits = 0;
      this.bossSpawnT = null; this.bossKillT = null; this.bossHpAtEnd = null;
      this.peakEnemies = 0; this.levelAt = {};
      this.battles = []; this.cur = null; this.counts = { levelup: 0, reward: 0, map: 0, shop: 0, rest: 0, event: 0 }; this.evos = []; this.decisions = [];
      g.newRun(Math.floor(Math.random() * 1e9));
      if (this.aimFor) { const e = this.U.EVO_OF[this.aimFor]; if (e) g.run.slots.passive.push({ id: e.partner, lv: 1 }); }
      this.sigma = Number(window.__ENV.SIGMA ?? NaN);
      if (!(this.sigma >= 0)) this.sigma = { aim: 0.06, human: 0.09, casual: 0.2 }[this.policy] ?? 0.1;
      this.useSpecial = window.__ENV.SPECIAL !== '0' && this.policy !== 'passive';
      g.assist = window.__ENV.ASSIST !== '0';
      this.sp = { casts: 0, grades: { perfect: 0, good: 0, ok: 0 } };
      this.bossTaken = { boss: 0, other: 0 };
      this.rerolls = { levelup: 0, reward: 0, shop: 0 };
      this.battleEvos = [];
      // instrument damage by source
      const self = this;
      const E = g.enemies.constructor; // Array; patch prototype via first created enemy later
      this._patched = false;
      // each battle makes a new Player: patch the prototype once
      const PP = Object.getPrototypeOf(g.player);
      const origHurt = PP.__origHurt || (PP.__origHurt = PP.hurt);
      PP.hurt = function (amount, game, src) {
        const ok = origHurt.call(this, amount, game, src);
        if (ok) {
          self.hitsTaken++; self.dmgTaken += amount;
          if (game.boss) self.bossTaken[src?.isBoss || (src && 'vx' in src && !src.isBoss && !src.type) ? 'boss' : 'other'] += amount;
          const k = (game.boss ? 'B:' : game.director?.elite && !game.director.elite.dead ? 'E:' : '') + (src?.elite ? '*' : '') + (src?.type || (src && 'vx' in src ? 'bullet' : 'other')) + '/' + amount;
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
    // level-up (わざ only; evolutions come first when ready)
    lvScore(g, u) {
      if (u.rarity === 'evolution') return 1000;
      if (u.rarity === 'fallback') return g.player.light / g.player.maxLight < 0.5 && u.id === 'fb_milk' ? 40 : 5;
      const lv = g.upgradeLevels[u.id] || 0;
      const e = this.U.EVO_OF[u.id];
      const partner = e && (g.permLevels[e.partner] || 0) > 0;
      const held = this.U.heldWeapons(g).length;
      let s = this.prio(u.id) + (lv > 0 ? 30 : 0) + (partner ? 60 : 0);
      if (this.policy === 'aim' && u.id === this.target(g.run)) s += 500;
      if (!lv && held >= 4) s -= 40;   // focus
      return s;
    },
    choose(g) {
      const ups = g.pendingUpgrades;
      let idx = 0;
      if (this.policy === 'random' || this.policy === 'casual') idx = Math.floor(Math.random() * ups.length);
      else {
        let best = -1e9;
        ups.forEach((u, i) => { const s = this.lvScore(g, u); if (s > best) { best = s; idx = i; } });
        // ねがえり: nothing on the path and nothing I already hold
        if (best < 40 && g.rerolls > 0 && g.rerollLevelUp()) { this.rerolls.levelup++; return; }
      }
      this.picks.push(ups[idx]?.id);
      this.counts.levelup++;
      if (ups[idx]?.rarity === 'evolution') { this.evos.push(ups[idx].id); this.evoFloors.push((g.battle?.floor ?? 0) + 1); }
      g.chooseUpgrade(idx);
    },
    // ---- run-level decisions (map / reward / shop / rest / event) ----
    prio(id) {
      const pri = { lance: 46, pofu: 40, shower: 38, meteor: 36, mofu: 36, spill: 34, stack: 30, trail: 28, thud: 26,
        hug: 30, hunter: 28, konpeito: 24, wish: 22, warmth: 22, sheep: 22, spare: 20, bell: 20, cozy: 18, milk: 18, stars: 16, landing: 16, candy: 15,
        bigpillow: 15, lost: 14, yumeutsutsu: 12, veil: 14, lullaby: 10, longdream: 10, feather: 9, lantern: 8 };
      return pri[id] ?? 1;
    },
    decide(g) {
      const R = g.run, rnd = this.policy === 'random' || this.policy === 'casual';
      const st = g.state;
      if (st === 'map') {
        this.counts.map++;
        const node = g.run.map.find((n) => n.id === g.run.at);
        const ch = (g.run.at === null ? g.run.map.filter((n) => n.f === 0) : node.next.map((id) => g.run.map.find((n) => n.id === id)));
        let pick = ch[0];
        if (rnd) pick = ch[Math.floor(Math.random() * ch.length)];
        else {
          const hp = R.light / this.maxLightOf(g);
          // aim: until its evolution is done it prefers the nodes that give rewards (battles) over events
          const chasing = this.policy === 'aim' && !this.target(R, true);
          const score = (n) => ({ rest: hp < 0.55 ? 50 : 5, elite: hp > 0.7 ? 30 : 2, battle: 20, event: chasing ? 8 : 15, shop: 18, boss: 100 }[n.type] ?? 0) + Math.random();
          pick = ch.slice().sort((a, b) => score(b) - score(a))[0];
        }
        this.decisions.push(pick.type);
        g.chooseNode(pick.id);
        return;
      }
      if (st === 'reward') {
        this.counts.reward++;
        const P = R.pending;
        const offers = P.offers.map((id) => this.U.getUpgrade(id));
        const ok = offers.map((u, i) => [u, i]).filter(([u]) => this.Run.canTake(R, u) !== 'max');
        let idx = -1, rep = -1;
        if (ok.length) {
          if (rnd) { const c = ok.filter(([u]) => this.Run.canTake(R, u) !== 'full'); if (c.length) idx = c[Math.floor(Math.random() * c.length)][1]; }
          else {
            const [u, i] = ok.sort((a, b) => this.permScore(R, b[0]) - this.permScore(R, a[0]))[0];
            if (this.Run.canTake(R, u) !== 'full') idx = i;
            else if (this.permScore(R, u) >= 100) { idx = i; rep = this.worstSlot(R); }
          }
        }
        // nothing worth taking: spend a sheep on a reroll (once per screen)
        if (idx < 0 && !rnd && (R.sheep ?? 0) > 0 && !this._rerolled) { this._rerolled = true; if (g.rerollReward()) { this.rerolls.reward++; return; } }
        this._rerolled = false;
        g.takeReward(idx, rep);
        return;
      }
      if (st === 'shop') {
        this.counts.shop++;
        const node = R.map.find((n) => n.id === R.cur);
        const okShop = (o) => !o.sold && o.cost !== 'give' && this.Run.canTake(R, this.U.getUpgrade(o.id)) !== 'full' && this.Run.canTake(R, this.U.getUpgrade(o.id)) !== 'max' && (o.cost !== 'light' || R.light > 60);
        let i = node.shop.findIndex(okShop);
        if (!rnd) { const j = node.shop.findIndex((o) => okShop(o) && this.permScore(R, this.U.getUpgrade(o.id)) >= 100); if (j >= 0) i = j; }
        if (i < 0 && !rnd && !node.shopRerolled && (R.sheep ?? 0) > 1 && g.rerollShop()) { this.rerolls.shop++; return; }
        if (i >= 0 && !this._shopped) { this._shopped = true; g.shopBuy(i); return; }
        this._shopped = false;
        g.shopLeave();
        return;
      }
      if (st === 'rest') {
        this.counts.rest++;
        const hp = R.light / this.maxLightOf(g);
        const owned = R.slots.passive.map((s, i) => ['passive', i, s]).filter(([k, i, s]) => s.lv < this.U.getUpgrade(s.id).maxLevel);
        if (R.pending?.kind !== 'pickOwned' && (hp < 0.6 || !owned.length)) { g.restHeal(); return; }
        if (!owned.length) { g.completeNode(); return; }
        const [k, i] = owned.sort((a, b) => this.prio(b[2].id) - this.prio(a[2].id))[0];
        g.restUpgrade(k, i);
        return;
      }
      if (st === 'event') {
        this.counts.event++;
        if (g.ui.eventResult) { g.eventContinue(); return; }
        const node = R.map.find((n) => n.id === R.cur);
        const ev = this.Run.eventById(node.ev);
        const i = rnd ? Math.floor(Math.random() * ev.choices.length) : (R.light / this.maxLightOf(g) < 0.5 ? ev.choices.length - 1 : 0);
        g.eventChoose(i);
      }
    },
    maxLightOf(g) { return this.Run.maxLightOf(g.run); },
    floorNow(g) { const n = g.run.map.find((x) => x.id === g.run.cur); return n ? n.f + 1 : null; },
    noteEvo(res, f) {
      if (!res?.evolved) return;
      this.evos.push(res.evolved.id);
      this.evoFloors.push(f);
    },
    // aim: the わざ whose evolution it commits to = the one whose partner おまもり it holds (the reward screen keeps
    // offering the partner of the わざ it used most); without one yet, its favourite わざ so far
    target(R, heldOnly = false) {
      const held = Object.keys(this.U.EVO_OF).filter((id) => this.Run.slotOf(R, this.U.EVO_OF[id].partner));
      const use = R.weaponUse || {};
      if (held.length) return held.sort((a, b) => (use[b] || 0) - (use[a] || 0))[0];
      if (heldOnly) return null;
      return this.aimFor || Object.keys(use).sort((a, b) => use[b] - use[a])[0] || null;
    },
    // おまもり: a player who reads the evolution hints takes the partner of the わざ they like
    permScore(R, u) {
      let s = this.prio(u.id);
      const own = this.Run.slotOf(R, u.id);
      if (own) s += 10;
      const use = R.weaponUse || {};
      const partnerOf = (this.U.EVO_PARTNER_OF[u.id] || []).map((e) => e.base);
      if (this.policy === 'aim') {
        if (R.pending?.pin === u.id && !this.target(R, true)) s += 500;
        if (partnerOf.includes(this.target(R))) s += 500;
      } else if (partnerOf.some((b) => (use[b] || 0) >= 3)) s += 100;
      return s;
    },
    worstSlot(R) {
      let w = 0, ws = 1e9;
      R.slots.passive.forEach((sl, i) => { const sc = this.permScore(R, this.U.getUpgrade(sl.id)) - (this.U.EVO_PARTNER_OF[sl.id] ? 0 : 5); if (sc < ws) { ws = sc; w = i; } });
      return w;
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
        const R = e.isBoss ? (casual ? 220 : 340) : e.elite ? (casual ? 140 : 200) : (casual ? 100 : human ? 130 : 170);
        if (d < R) { const w = (R - d) / R * (e.isBoss || e.elite ? 3 : 1) * (e.state === 'roll' ? 3 : 1); fx += dx / d * w; fy += dy / d * w; }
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
        const R = Math.max(this.V.dashRadii(p, g).rx, this.V.dashRadii(p, g).ry), half = p.stats.dashWidth / 2;
        let best = null, bs = 0;
        const cand = [];
        for (const e of g.enemies) { if (!e.dead && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (R + 40) ** 2 && this.V.inView(g, e.x, e.y, 20)) cand.push(e); }
        // players aim at the boss on purpose: put it first in the candidate list
        const big = g.boss || (g.director?.elite && !g.director.elite.dead ? g.director.elite : null);
        if (big && (big.x - p.x) ** 2 + (big.y - p.y) ** 2 < (R + big.r) ** 2) cand.unshift(big);
        const maxCand = human ? 6 : 24;
        for (let i = 0; i < Math.min(cand.length, maxCand); i++) {
          const t = cand[i];
          const ang = Math.atan2(t.y - p.y, t.x - p.x);
          const ux = Math.cos(ang), uy = Math.sin(ang);
          let score = 0;
          for (const e of cand) {
            const rx = e.x - p.x, ry = e.y - p.y, along = rx * ux + ry * uy;
            if (along < -10 || along > this.V.reachAlong(p, g, ux, uy) + e.r) continue;
            const perp = Math.abs(rx * uy - ry * ux);
            if (perp < half + e.r) score += e.isBoss || e.elite ? 6 : 1;
          }
          if (score > bs) { bs = score; best = ang; }
        }
        // escape dash when surrounded and hurt
        const threshold = this.policy === 'aggro' ? 1 : 2;
        if (best !== null && bs >= threshold) {
          if (human) { best += (Math.random() - 0.5) * (casual ? 1.0 : 0.5); this.humanCd = casual ? 0.8 : 0.45; }
          const sx = g.width / 2 + Math.cos(best) * R, sy = g.height / 2 + Math.sin(best) * R;
          // mouse is in screen coords; camera lags slightly so compute via worldToScreen
          const RR = this.V.reachAlong(p, g, Math.cos(best), Math.sin(best));
          const s = g.worldToScreen(p.x + Math.cos(best) * RR, p.y + Math.sin(best) * RR);
          inp.mouse.x = s.x; inp.mouse.y = s.y; inp.mouse.clicked = true;
          this.dashes++; this.dashHits += bs;
          void sx; void sy;
        }
      }
    },
    // special move: fire when ready and a big target (or a crowd) is on screen
    special(g) {
      const S = g.special;
      if (!this.useSpecial || !S || S.gauge < 100 || g.player.dashing) return;
      const vis = g.enemies.filter((e) => !e.dead && this.V.inView(g, e.x, e.y, 0));
      const big = vis.some((e) => e.isBoss || e.elite);
      if (big || vis.length >= 25) {
        const r = g.useSpecial();
        if (r === 'fired') { this.sp.casts++; this.plan = new Map(); }
      }
    },
    // the timing tap: each ring gets one press at (perfect time + gaussian error); casual forgets half the time
    timing(g, dt) {
      const A = g.special.active;
      this.plan ||= new Map();
      for (const r of A.rings) {
        if (r.grade) { if (!r._noted) { r._noted = true; this.sp.grades[r.grade]++; } continue; }
        if (!this.plan.has(r)) {
          const forget = this.policy === 'casual' && Math.random() < 0.5;
          const n = Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * Math.cos(2 * Math.PI * Math.random());
          this.plan.set(r, forget ? Infinity : r.t0 + this.SP.RING_T + n * this.sigma);
        }
        if (A.t + dt >= this.plan.get(r)) { g.input.presses.push(performance.now()); this.plan.set(r, Infinity); }
      }
    },
    run(frames, maxT) {
      const g = window.__game;
      const dt = 1 / 60;
      for (let f = 0; f < frames; f++) {
        for (let k = 0; k < 12 && g.state === 'levelup'; k++) this.choose(g);
        if (['map', 'reward', 'shop', 'rest', 'event'].includes(g.state)) { this.closeBattle(g); this.decide(g); continue; }
        if (g.state !== 'playing') { this.closeBattle(g); break; }
        if (g.battle && (!this.cur || this.cur.b !== g.battle)) {
          this.closeBattle(g);
          this.cur = { b: g.battle, kind: g.battle.kind, floor: g.battle.floor, hp0: Math.round(g.player.light), max: g.player.maxLight, hits0: this.hitsTaken, levelups0: this.counts.levelup };
        }
        if (this.cur && !this.cur.b.cleared) this.cur.t = g.time;
        if (g.boss && this.bossHits0 === undefined) this.bossHits0 = this.hitsTaken;
        this.patchEnemies(g);
        if (g.special?.active) this.timing(g, dt);
        else { this.think(g, f); this.special(g); }
        g.update(dt);
        g.input.endFrame();
        if (g.time < 60) this.hits60 = this.hitsTaken;
        if (g.player.light < this.minLight) this.minLight = g.player.light;
        if (g.enemies.length > this.peakEnemies) this.peakEnemies = g.enemies.length;
        if (g.stats.bossSpawned && this.bossSpawnT === null) this.bossSpawnT = g.time;
        if (g.stats.bossDefeated && this.bossKillT === null) this.bossKillT = g.time;
        if (g.director?.elite && !g.director.elite.dead) this.eliteHp = g.director.elite.hp / g.director.elite.maxHp;
        if (g.boss) { this.bossHpAtEnd = g.boss.hp / g.boss.maxHp; this.bossD = (this.bossD || 0) + Math.hypot(g.boss.x - g.player.x, g.boss.y - g.player.y); this.bossN = (this.bossN || 0) + 1; }
        for (const L of [5, 10, 15, 20, 25, 30]) if (g.stats.level >= L && this.levelAt[L] === undefined) this.levelAt[L] = Math.round(g.time);
        if (false && g.time >= this.nextSample) {
          const tot = Object.values(this.dmg).reduce((a, b) => a + b, 0);
          this.samples.push({ t: Math.round(g.time), lv: g.stats.level, kills: g.stats.kills, kps: +((g.stats.kills - this.lastKills) / 15).toFixed(1),
            dps: Math.round((tot - this.lastDmgTotal) / 15), hp: Math.round(g.player.light), maxHp: g.player.maxLight, en: g.enemies.length });
          this.lastKills = g.stats.kills; this.lastDmgTotal = tot; this.nextSample += 15;
        }
        if (g.time > maxT) break;
      }
      return { state: g.state, time: g.time };
    },
    closeBattle(g) {
      const c = this.cur;
      if (!c) return;
      this.cur = null;
      const end = g.battle === c.b ? g : null;
      this.battles.push({ kind: c.kind, floor: c.floor, t: Math.round(c.t ?? 0), hp0: c.hp0, hp1: Math.round(end ? g.player.light : 0), max: Math.round(c.max), hits: this.hitsTaken - c.hits0,
        lv: end ? g.stats.level : null, levelups: this.counts.levelup - c.levelups0, kills: end ? g.stats.kills : null,
        evo: Object.keys(g.upgradeLevels || {}).filter((id) => this.U.getUpgrade(id)?.rarity === 'evolution').length,
        bossTTK: c.kind === 'boss' && this.bossSpawnT != null && this.bossKillT != null ? Math.round(this.bossKillT - this.bossSpawnT) : null });
    },
    report() {
      const g = window.__game;
      this.closeBattle(g);
      return {
        state: g.state, time: +g.time.toFixed(1), level: g.stats.level, kills: g.stats.kills, maxCombo: g.stats.maxCombo,
        minLight: Math.round(this.minLight), hits60: this.hits60 || 0, hitsTaken: this.hitsTaken, dmgTaken: Math.round(this.dmgTaken), peakEnemies: this.peakEnemies,
        bossSpawnT: this.bossSpawnT && Math.round(this.bossSpawnT), bossKillT: this.bossKillT && Math.round(this.bossKillT),
        bossHits: this.bossHits0 === undefined ? null : this.hitsTaken - this.bossHits0, bossHp: this.bossHpAtEnd === null ? null : +this.bossHpAtEnd.toFixed(2), dashes: this.dashes, bossDist: this.bossN ? Math.round(this.bossD / this.bossN) : null, hitSrc: this.hitSrc,
        dmg: Object.fromEntries(Object.entries(this.dmg).map(([k, v]) => [k, Math.round(v)])), levelAt: this.levelAt,
        samples: this.samples, picks: this.picks, upgrades: g.upgradeLevels,
        battles: this.battles, counts: this.counts, evos: this.evos, decisions: this.decisions,
        runTime: Math.round(g.run?.stats?.time ?? 0), slots: g.run?.slots, evoFloors: this.evoFloors,
        sp: this.sp, bossTaken: this.bossTaken, rerolls: this.rerolls, assisted: g.assisted || 0, sheep: g.run?.sheep,
      };
    },
  };
}

async function runOne(seed, policy) {
  const page = await browser.newPage({ viewport: VIEWPORT });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((seed) => {
    // seeded PRNG (mulberry32)
    window.__ENV = seed.env; seed = seed.seed;
    let a = seed >>> 0;
    Math.random = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    window.requestAnimationFrame = () => 0; // the harness drives the loop
  }, { seed, env: ENV });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate(botScript);
  await page.evaluate(async () => {
    window.__bot.Run = await import('./src/run.js'); window.__bot.U = await import('./src/upgrades.js');
    window.__bot.V = await import('./src/view.js'); window.__bot.SP = await import('./src/special.js');
  });
  await page.evaluate((pol) => window.__bot.setup(pol), policy);
  // optional screenshots of the first battles: SHOTS=20,40 SHOT_DIR=/some/dir (world seconds into each boss fight)
  for (let guard = 0; guard < 400; guard++) {
    const r = await page.evaluate(() => window.__bot.run(3600, 1e9));
    if (r.state === 'gameover' || r.state === 'victory') break;
  }
  // render one frame to make sure drawing at the final state is error free
  await page.evaluate(() => window.__game.draw());
  const rep = await page.evaluate(() => window.__bot.report());
  await page.close();
  return { seed, policy, ...rep, errors };
}

// estimated real time for a person: battles (world time; people also stand still to read the frozen field),
// level-up picks, map choices, reward / shop / rest / event screens
const MENU_S = { levelup: 2.5, reward: 9, map: 5, shop: 8, rest: 6, event: 8 };
function sessionEstimate(r) {
  const battle = r.battles.reduce((a, b) => a + b.t, 0);
  const menus = Object.entries(r.counts).reduce((a, [k, n]) => a + (MENU_S[k] || 0) * n, 0);
  return { battle, menus, total: Math.round(battle * 1.15 + menus) };
}
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

const policies = POLICY === 'all' ? ['aim', 'human', 'casual'] : POLICY.split(',');
const results = [];
for (const pol of policies) {
  for (let i = 0; i < RUNS; i++) {
    const r = await runOne(SEED0 + i, pol);
    r.est = sessionEstimate(r);
    results.push(r);
    const last = r.battles[r.battles.length - 1];
    const end = r.state === 'victory' ? `WIN boss TTK ${last?.bossTTK}s` : r.state === 'gameover' ? `DIED in ${last?.kind}@floor${(last?.floor ?? 0) + 1} t${last?.t}` : `?${r.state}`;
    console.log(`[${pol} s${r.seed}] ${end} | battles ${r.battles.length} worldTime ${fmt(r.est.battle)} est.session ${fmt(r.est.total)} | kills ${r.kills} combo${r.maxCombo} evos ${r.evos.map((e, j) => `${e}@f${r.evoFloors[j]}`).join(',') || '-'}`);
    console.log('   ' + r.battles.map((b) => `${b.kind[0].toUpperCase()}${b.floor + 1}:${b.t}s hp${b.hp0}->${b.hp1}/${b.max} up${b.levelups}${b.evo ? '★' : ''}`).join(' | '));
    console.log('   path', r.decisions.join(','), ' menus', JSON.stringify(r.counts), ' rerolls', JSON.stringify(r.rerolls), ' sheep', r.sheep);
    console.log('   おまもり', (r.slots?.passive || []).map((s) => `${s.id}${s.lv}`).join(' '), ' | last battle わざ', Object.entries(r.upgrades || {}).filter(([id]) => /^(spill|shower|pofu|mofu|trail|meteor|thud|lance|stack|evo_)/.test(id)).map(([id, lv]) => `${id}${lv}`).join(' '));
    console.log('   special', JSON.stringify(r.sp), ' assisted dashes', r.assisted, ' boss-fight damage taken', JSON.stringify(r.bossTaken));
    console.log('   dmg', JSON.stringify(r.dmg));
    if (r.state === 'gameover') console.log('   hitSrc', JSON.stringify(r.hitSrc));
    if (r.errors.length) console.log('   ERRORS', r.errors.slice(0, 3));
  }
}
// aggregate
const avg = (v) => (v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(1) : '-');
console.log('\nSUMMARY');
for (const pol of policies) {
  const rs = results.filter((r) => r.policy === pol);
  const all = rs.flatMap((r) => r.battles);
  const by = (k) => all.filter((b) => b.kind === k && (b.hp1 > 0 || k === 'boss'));
  const wins = rs.filter((r) => r.state === 'victory');
  const ttk = wins.map((r) => r.battles[r.battles.length - 1].bossTTK).filter((x) => x != null);
  console.log(`${pol}: win ${wins.length}/${rs.length}, died ${rs.filter((r) => r.state === 'gameover').length}` +
    ` | battle avg ${avg(by('battle').map((b) => b.t))}s, elite avg ${avg(by('elite').map((b) => b.t))}s (n${by('elite').length}), boss TTK ${ttk.join(',') || '-'} (avg ${avg(ttk)})` +
    ` | run world time avg ${fmt(avg(rs.map((r) => r.est.battle)))}, est. session avg ${fmt(avg(rs.map((r) => r.est.total)))}` +
    ` | deaths at: ${rs.filter((r) => r.state === 'gameover').map((r) => { const l = r.battles[r.battles.length - 1]; return `${l.kind}${l.floor + 1}`; }).join(',') || '-'}`);
  // evolutions: "before the boss" = taken on a floor below the boss (all of them are: the boss gives no reward)
  const evoRuns = rs.filter((r) => r.evoFloors.length);
  const firstF = evoRuns.map((r) => r.evoFloors[0]);
  const reached = rs.filter((r) => r.battles.some((b) => b.kind === 'boss'));
  const reachedEvo = reached.filter((r) => r.evoFloors.length);
  const ttkOf = (list) => list.filter((r) => r.state === 'victory').map((r) => r.battles[r.battles.length - 1].bossTTK).filter((x) => x != null);
  const byEvo = {};
  for (const r of rs.filter((r) => r.state === 'victory')) for (const e of r.evos) (byEvo[e] ??= []).push(r.battles[r.battles.length - 1].bossTTK);
  // decisions.md targets
  const bossShare = rs.map((r) => { const t = Object.entries(r.dmg).filter(([k]) => k.startsWith('B:')).reduce((a, [, v]) => a + v, 0); return t ? (r.dmg['B:special'] || 0) / t : null; }).filter((x) => x != null);
  const bodyShare = rs.map((r) => { const t = r.bossTaken.boss + r.bossTaken.other; return t ? r.bossTaken.boss / t : null; }).filter((x) => x != null);
  const ups = all.filter((b) => b.kind === 'battle' && b.hp1 > 0).map((b) => b.levelups);
  const upsAll = all.filter((b) => b.hp1 > 0 || b.kind === 'boss').map((b) => b.levelups);
  const midBattles = all.filter((b) => b.floor >= 4 && (b.hp1 > 0 || b.kind === 'boss'));
  // died before clearing an elite (in a normal battle or the first elite itself)
  const firstElite = rs.filter((r) => { const l = r.battles[r.battles.length - 1]; return r.state === 'gameover' && l.kind !== 'boss' && !r.battles.slice(0, -1).some((b) => b.kind === 'elite' && b.hp1 > 0); });
  console.log(`   targets: win ${Math.round(100 * wins.length / rs.length)}% | lost by first elite ${Math.round(100 * firstElite.length / rs.length)}%` +
    ` | normal battle ${avg(by('battle').map((b) => b.t))}s | boss TTK ${avg(ttk)}s | special share of boss dmg ${Math.round(100 * avg(bossShare))}%` +
    ` | boss body share of boss-fight dmg taken ${Math.round(100 * avg(bodyShare))}% | level-ups/normal battle ${avg(ups)} (all ${avg(upsAll)}, min ${Math.min(...ups)}, max ${Math.max(...ups)})` +
    ` | battles from floor 5 with an evolution ${midBattles.filter((b) => b.evo).length}/${midBattles.length}` +
    ` | timing ${JSON.stringify(rs.reduce((a, r) => { for (const k in r.sp.grades) a[k] = (a[k] || 0) + r.sp.grades[k]; return a; }, {}))}`);
  console.log(`   evolution: ${evoRuns.length}/${rs.length} runs (${Math.round(100 * evoRuns.length / rs.length)}%), of runs that reached the boss ${reachedEvo.length}/${reached.length}` +
    ` | first evo floor avg ${avg(firstF)} [${firstF.sort((a, b) => a - b).join(',')}] | evos per run avg ${avg(rs.map((r) => r.evos.length))}` +
    ` | boss TTK with evo avg ${avg(ttkOf(reachedEvo))}, without ${avg(ttkOf(reached.filter((r) => !r.evoFloors.length)))}` +
    ` | by evo: ${Object.entries(byEvo).map(([k, v]) => `${k} ${avg(v)}(n${v.length})`).join(', ') || '-'}`);
}
await browser.close();
server.close();
if (results.some((r) => r.errors.length)) { console.log('ERRORS present'); process.exit(1); }
