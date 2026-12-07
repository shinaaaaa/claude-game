// Balance harness: plays whole map runs (one night = map → battles/elite/shop/rest/events → boss)
// headlessly with a scripted bot at accelerated time, and reports per-battle length, boss time-to-kill and run length.
// Usage: node tests/balance.mjs [runs=6] [policies=all] [seedBase=1]
//   policies (comma separated): human (good picks, ~6 decisions/s), random (random picks),
//   casual (random picks, slow reactions, sloppy aim), passive (never attacks),
//   aim (plays like human but commits to the evolution path of its first わざ: takes every step on it,
//        spends rests on it), aim:<weapon id> (same, but starts the night with that わざ Lv1 — a test cheat
//        to check one evolution, e.g. aim:lance), kite / aggro (frame-perfect superhuman bots).
//   all = aim,human,casual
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
      if (this.aimFor) g.run.slots.weapon.push({ id: this.aimFor, lv: 1 });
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
      this.counts.levelup++;
      g.chooseUpgrade(idx);
    },
    // ---- run-level decisions (map / reward / shop / rest / event) ----
    prio(id) {
      const pri = { lance: 46, pofu: 40, shower: 38, meteor: 36, mofu: 36, spill: 34, charge: 20, trail: 28, thud: 26,
        hug: 30, hunter: 28, konpeito: 24, wish: 22, warmth: 22, sheep: 22, spare: 20, cozy: 18, milk: 18, landing: 16, candy: 15,
        bigpillow: 15, lost: 14, yumeutsutsu: 12, veil: 14, lullaby: 10, longdream: 10, feather: 9, net: 6, lantern: 5 };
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
          const chasing = this.policy === 'aim' && !R.slots.weapon.some((w) => w.evo);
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
        const ok = offers.map((u, i) => [u, i]).filter(([u]) => this.Run.canTake(R, u) !== 'full' && this.Run.canTake(R, u) !== 'max');
        let idx = -1;
        if (ok.length) {
          if (rnd) idx = ok[Math.floor(Math.random() * ok.length)][1];
          else idx = ok.sort((a, b) => this.permScore(R, b[0]) - this.permScore(R, a[0]))[0][1];
        }
        const f = this.floorNow(g);
        const res = g.takeReward(idx);
        this.noteEvo(res, f);
        return;
      }
      if (st === 'shop') {
        this.counts.shop++;
        const node = R.map.find((n) => n.id === R.cur);
        const okShop = (o) => !o.sold && o.cost !== 'give' && this.Run.canTake(R, this.U.getUpgrade(o.id)) !== 'full' && (o.cost !== 'light' || R.light > 60);
        let i = node.shop.findIndex(okShop);
        if (this.policy === 'aim') { const j = node.shop.findIndex((o) => okShop(o) && this.onPath(R, this.U.getUpgrade(o.id))); if (j >= 0) i = j; }
        if (i >= 0 && !this._shopped) { this._shopped = true; g.shopBuy(i); return; }
        this._shopped = false;
        g.shopLeave();
        return;
      }
      if (st === 'rest') {
        this.counts.rest++;
        const hp = R.light / this.maxLightOf(g);
        const owned = ['weapon', 'passive'].flatMap((k) => R.slots[k].map((s, i) => [k, i, s]))
          .filter(([k, i, s]) => s.lv < this.U.getUpgrade(s.id).maxLevel || this.Run.readyEvolutions(R).some((e) => e.base === s.id));
        const evo = owned.find(([k, i, s]) => this.Run.readyEvolutions(R).some((e) => e.base === s.id));
        const path = this.policy === 'aim' && owned.find(([k, i, s]) => s.id === this.target(R) && !s.evo);
        const healAt = this.policy === 'aim' && (evo || path) ? 0.35 : 0.6;
        if (R.pending?.kind !== 'pickOwned' && (hp < healAt || !owned.length)) { g.restHeal(); return; }
        if (!owned.length) { g.completeNode(); return; }
        const [k, i] = evo || path || owned.sort((a, b) => this.prio(b[2].id) - this.prio(a[2].id))[0];
        const f = this.floorNow(g);
        const res = g.restUpgrade(k, i);
        this.noteEvo(res, f);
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
    // aim: the わざ whose evolution it commits to (the first one it owns; re-picks if that one evolved or was lost,
    // and follows another path only when that one is strictly closer — the path the reward screen keeps offering)
    target(R) {
      const paths = this.Run.evoPaths(R).filter((p) => p.slot.id !== 'charge');   // ためぎゅっ is being reworked: never aim for it
      const cur = paths.find((p) => p.slot.id === this.aimTarget);
      const best = paths.sort((a, b) => a.left - b.left)[0];
      if (!cur || (best && best.left < cur.left)) this.aimTarget = best?.slot.id ?? null;
      return this.aimTarget;
    },
    onPath(R, u) {
      const t = this.target(R);
      if (u.rarity === 'evolution') return true;
      if (!t) return u.kind === 'weapon' && u.id !== 'charge';
      return u.id === t || this.U.EVO_OF[t]?.partner === u.id;
    },
    // a player who reads the evolution hints: level owned weapons, grab partners of owned weapons
    permScore(R, u) {
      if (u.rarity === 'evolution') return 999;
      if (this.policy === 'aim' && this.onPath(R, u)) return 500 + this.prio(u.id);
      let s = this.prio(u.id);
      const own = this.Run.slotOf(R, u.id);
      if (own) s += u.kind === 'weapon' ? 30 : 10;
      if (R.slots.weapon.some((w) => this.U.EVO_OF[w.id]?.partner === u.id && !w.evo)) s += 35;
      if (u.kind === 'weapon' && !own && R.slots.weapon.length >= 2) s -= 40;   // focus
      return s;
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
        const R = p.stats.dashRange, half = p.stats.dashWidth / 2;
        let best = null, bs = 0;
        const cand = [];
        for (const e of g.enemies) { if (!e.dead && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < (R + 40) ** 2) cand.push(e); }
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
            if (along < -10 || along > R + e.r) continue;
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
        if (['map', 'reward', 'shop', 'rest', 'event'].includes(g.state)) { this.closeBattle(g); this.decide(g); continue; }
        if (g.state !== 'playing') { this.closeBattle(g); break; }
        if (g.battle && (!this.cur || this.cur.b !== g.battle)) {
          this.closeBattle(g);
          this.cur = { b: g.battle, kind: g.battle.kind, floor: g.battle.floor, hp0: Math.round(g.player.light), max: g.player.maxLight, hits0: this.hitsTaken, levelups0: this.counts.levelup };
        }
        if (this.cur && !this.cur.b.cleared) this.cur.t = g.time;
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
  await page.evaluate(async () => { window.__bot.Run = await import('./src/run.js'); window.__bot.U = await import('./src/upgrades.js'); });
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
    console.log('   ' + r.battles.map((b) => `${b.kind[0].toUpperCase()}${b.floor + 1}:${b.t}s hp${b.hp0}->${b.hp1}/${b.max} lv${b.lv}`).join(' | '));
    console.log('   path', r.decisions.join(','), ' menus', JSON.stringify(r.counts));
    console.log('   build', ['weapon', 'passive'].map((k) => (r.slots?.[k] || []).map((s) => `${s.evo || s.id}${s.evo ? '' : s.lv}`).join(' ')).join(' / '));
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
  console.log(`   evolution: ${evoRuns.length}/${rs.length} runs (${Math.round(100 * evoRuns.length / rs.length)}%), of runs that reached the boss ${reachedEvo.length}/${reached.length}` +
    ` | first evo floor avg ${avg(firstF)} [${firstF.sort((a, b) => a - b).join(',')}] | evos per run avg ${avg(rs.map((r) => r.evos.length))}` +
    ` | boss TTK with evo avg ${avg(ttkOf(reachedEvo))}, without ${avg(ttkOf(reached.filter((r) => !r.evoFloors.length)))}` +
    ` | by evo: ${Object.entries(byEvo).map(([k, v]) => `${k} ${avg(v)}(n${v.length})`).join(', ') || '-'}`);
}
await browser.close();
server.close();
if (results.some((r) => r.errors.length)) { console.log('ERRORS present'); process.exit(1); }
