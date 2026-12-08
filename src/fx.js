// 演出: パーティクル、光源、揺れ、フラッシュ、時間停止演出の「状態」と自動品質調整。
// 描画は src/render（fxview.js：粒・帯・浮き文字・光と闇・z、world.js：星空と夢の地面）がこの状態を読んで行う。
// ネムと星屑の夜 — FX module
const TAU = Math.PI * 2;
const MAX_PARTICLES = 2000; // hard cap (high quality); lower tiers use QUALITY[].parts
const MAX_LIGHTS = 32;

// ---- adaptive quality -------------------------------------------------------------
// The level drops quickly when frames get slow (musou scenes on phones) and climbs back
// slowly, with growing back-off if it keeps oscillating. See FX.setQuality / FX.quality.
const QUALITY = [
  { name: 'low', deco: 60, parts: 450, spawn: 0.35, cutLights: 5, glowLights: 2, motes: 8, sparkle: 0.45, farStars: false, tint: false, meteorGrad: false, ringGlow: false, texts: 40, trailGlitter: 0.35, eyes: 90 },
  { name: 'mid', deco: 130, parts: 1000, spawn: 0.6, cutLights: 9, glowLights: 4, motes: 16, sparkle: 0.75, farStars: true, tint: true, meteorGrad: true, ringGlow: false, texts: 80, trailGlitter: 0.65, eyes: 200 },
  { name: 'high', deco: 220, parts: MAX_PARTICLES, spawn: 1, cutLights: 14, glowLights: 8, motes: 26, sparkle: 1, farStars: true, tint: true, meteorGrad: true, ringGlow: true, texts: 120, trailGlitter: 1, eyes: 400 },
];
const Q_SLOW_MS = 24;   // EMA frame interval above this (≈ <42 fps) counts as slow
const Q_FAST_MS = 18.5; // below this (vsync-bound 60 fps) counts as headroom
const Q_STORE = 'nemu.fxQuality';

// 演出の粒はネムの攻撃の一族の色（ラベンダー・白・桃）。危険の紅（敵弾）や拾うもののミント（星のかけら）と見分ける
const STAR_COLORS = ['#fbf7ff', '#e6dcff', '#d9c8ff', '#fbf7ff', '#f5c9e0'];
// 呼び出し側の色を、見分けのための色へ読み替える（見た目だけ。乱数は引かない）
//  水色（流れ星・弾払い）→ 白すみれ、金の白（爆発）→ 白、悪夢の散り際の桃紅（危険の紅に近い）→ くすんだ桃
const FAMILY = { '#bfe3ff': '#e6dcff', '#fff6d8': '#fbf7ff', '#ff6b8a': '#d88fb8' };
const fam = (c) => FAMILY[c] || c;
const PETAL_COLORS = ['#f5b5c8', '#e9d8ff', '#cbb8f0', '#fbf7ff', '#ffe3ef'];

// kinds
const K_DOT = 0, K_STAR = 1, K_FEATHER = 2, K_PETAL = 3, K_METEOR = 4, K_RING = 5;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// =============================================================================
export class FX {
  constructor() {
    this.parts = [];
    this.trails = [];
    this.texts = [];
    this.lights = [];
    this.flashes = [];
    this.screenParts = []; // zzz / motes (screen space, real time)
    this.shakeAmt = 0;
    this.shakeOff = { x: 0, y: 0 };
    this.wt = 0;     // fx world clock
    this.rt = 0;     // real clock
    this.dt = 0;
    this.stopK = 0;  // time-stop visual strength (smoothed)
    this.zzzTimer = 0;
    this.game = null;
    this._eyeSeeds = new WeakMap(); // 闇の中の目のまばたきの位相（描画層が使う）
    // adaptive quality
    this.qMode = 'auto';
    let lv = 2;
    try { const v = localStorage.getItem(Q_STORE); if (v !== null && QUALITY[+v]) lv = +v; } catch (e) { /* private mode */ }
    this.qLevel = lv;
    this.q = QUALITY[lv];
    this.frameMs = 16.7;   // EMA of the real frame interval
    this._qLast = 0;
    this._qSlow = 0;
    this._qFast = 0;
    this._qUpWait = 5;     // seconds of headroom needed before trying a higher level
    this._qCool = 0;
  }

  // ---- quality API ------------------------------------------------------------
  /** 'auto' (default) | 'high' | 'mid' | 'low' — for a settings screen. */
  setQuality(mode) {
    const i = QUALITY.findIndex((q) => q.name === mode);
    if (i >= 0) { this.qMode = mode; this._setLevel(i); }
    else this.qMode = 'auto';
    return this.quality;
  }
  /** {mode, level 0..2, name, frameMs}。描画の解像度は下げない（WebGL で常にフル解像度）。段階で変わるのは演出の量だけ */
  get quality() { return { mode: this.qMode, level: this.qLevel, name: this.q.name, frameMs: +this.frameMs.toFixed(2) }; }
  /** True when other modules should skip expensive extras (shadowBlur, ctx.filter, big gradients). */
  get lowFx() { return this.qLevel < 2; }

  _setLevel(i) {
    i = Math.max(0, Math.min(QUALITY.length - 1, i));
    if (i === this.qLevel) return;
    this.qLevel = i;
    this.q = QUALITY[i];
    if (this.parts.length > this.q.parts) this.parts.length = this.q.parts;
    if (this.texts.length > this.q.texts) this.texts.splice(0, this.texts.length - this.q.texts);
    if (this.qMode === 'auto') { try { localStorage.setItem(Q_STORE, String(i)); } catch (e) { /* ignore */ } }
  }

  _tickQuality() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const iv = now - this._qLast;
    this._qLast = now;
    const g = this.game;
    // only judge real gameplay frames; ignore hitches from tab switches / loading
    if (!g || g.state !== 'playing' || !(iv > 0) || iv > 1000) return;
    this.frameMs += (iv - this.frameMs) * 0.08;
    if (this.qMode !== 'auto') return;
    const sec = iv / 1000;
    if (this._qCool > 0) { this._qCool -= sec; return; }
    // after a downgrade, check it actually helped. If not (e.g. a 30 fps vsync cap in a
    // phone's battery-saver mode), go back up and judge "slow" relative to that cap.
    if (this._qProbe) {
      const pr = this._qProbe;
      pr.t -= sec;
      if (pr.t > 0) return;
      this._qProbe = null;
      if (pr.before < 40 && this.frameMs > pr.before * 0.9) {
        this._slowMs = Math.max(Q_SLOW_MS, this.frameMs * 1.2);
        this._setLevel(pr.from);
        this._qCool = 1;
        return;
      }
    }
    const slowMs = this._slowMs || Q_SLOW_MS;
    if (this.frameMs > slowMs) {
      this._qFast = 0;
      this._qSlow += sec;
      if (this._qSlow > 0.6 && this.qLevel > 0) {
        this._qProbe = { from: this.qLevel, before: this.frameMs, t: 2 };
        this._setLevel(this.qLevel - 1);
        this._qSlow = 0;
        this._qCool = 0.8; // let the EMA settle at the new level
        this._qUpWait = Math.min(60, this._qUpWait * 2);
      }
    } else if (this.frameMs < Math.min(Q_FAST_MS, slowMs * 0.77)) {
      this._qSlow = 0;
      this._qFast += sec;
      if (this._qFast > this._qUpWait && this.qLevel < QUALITY.length - 1) {
        this._setLevel(this.qLevel + 1);
        this._qFast = 0;
        this._qCool = 1;
      }
    } else { this._qSlow = Math.max(0, this._qSlow - sec); }
  }

  // ---- update ---------------------------------------------------------------
  update(wdt, dt) {
    wdt = wdt || 0; dt = dt || 0;
    this.wt += wdt;
    this.rt += dt;
    this.dt = dt;
    this._tickQuality();

    // particles
    const P = this.parts;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      const t = p.real ? dt : wdt;
      p.life -= t;
      if (p.life <= 0) { P[i] = P[P.length - 1]; P.pop(); continue; }
      if (p.drag) { const d = Math.exp(-p.drag * t); p.vx *= d; p.vy *= d; }
      p.vy += p.grav * t;
      if (p.kind === K_FEATHER || p.kind === K_PETAL) {
        p.sway += t * p.swaySpd;
        p.x += (p.vx + Math.sin(p.sway) * 22) * t;
      } else {
        p.x += p.vx * t;
      }
      p.y += p.vy * t;
      p.rot += p.vr * t;
    }
    // trails
    const T = this.trails;
    for (let i = T.length - 1; i >= 0; i--) {
      T[i].life -= Math.max(wdt, dt * 0.12);
      if (T[i].life <= 0) { T[i] = T[T.length - 1]; T.pop(); }
    }
    // texts
    const X = this.texts;
    for (let i = X.length - 1; i >= 0; i--) {
      const s = X[i];
      const t = Math.max(wdt, dt * 0.3);
      s.life -= t;
      s.age += t;
      s.y += s.vy * t;
      s.vy *= Math.exp(-3 * t);
      if (s.life <= 0) { X[i] = X[X.length - 1]; X.pop(); }
    }
    if (X.length > this.q.texts) X.splice(0, X.length - this.q.texts);
    // lights
    const L = this.lights;
    for (let i = L.length - 1; i >= 0; i--) {
      L[i].life -= Math.max(wdt, dt * 0.1);
      if (L[i].life <= 0) { L[i] = L[L.length - 1]; L.pop(); }
    }
    // flashes (real time)
    const F = this.flashes;
    for (let i = F.length - 1; i >= 0; i--) {
      F[i].a -= dt * F[i].decay;
      if (F[i].a <= 0) F.splice(i, 1);
    }
    // shake (real time)
    this.shakeAmt *= Math.exp(-dt * 7);
    if (this.shakeAmt < 0.3) this.shakeAmt = 0;
    const s = this.shakeAmt;
    this.shakeOff.x = s ? (Math.random() * 2 - 1) * s : 0;
    this.shakeOff.y = s ? (Math.random() * 2 - 1) * s : 0;
    // screen particles
    const S = this.screenParts;
    for (let i = S.length - 1; i >= 0; i--) {
      const p = S[i];
      p.life -= dt;
      p.x += p.vx * dt + Math.sin(this.rt * 1.3 + p.ph) * 6 * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) { S[i] = S[S.length - 1]; S.pop(); }
    }
  }

  _add(p) {
    if (this.parts.length >= this.q.parts) return null;
    this.parts.push(p);
    return p;
  }
  _part(kind, x, y, vx, vy, life, size, color) {
    return this._add({ kind, x, y, vx, vy, life, max: life, size, color, rot: Math.random() * TAU, vr: 0, drag: 2.2, grav: 0, real: false, sway: Math.random() * TAU, swaySpd: 3, alpha: 1 });
  }

  // ---- public spawners ------------------------------------------------------
  burst(x, y, color = '#fff6d8', count = 12, speed = 200, life = 0.5) {
    color = fam(color);
    const room = this.q.parts - this.parts.length;
    const lightCount = count;
    if (room <= 0) { if (count >= 16) this.addLight(x, y, 60 + count * 3, Math.min(0.9, life * 1.4), color); return; }
    count = Math.min(Math.max(1, Math.round(count * this.q.spawn)), room, 120);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.25 + Math.random() * 0.85);
      const r = Math.random();
      const lf = life * (0.6 + Math.random() * 0.7);
      if (r < 0.45) {
        const p = this._part(K_STAR, x, y, Math.cos(a) * sp, Math.sin(a) * sp, lf * 1.1, 5 + Math.random() * 7, Math.random() < 0.6 ? color : pick(STAR_COLORS));
        if (p) p.vr = rand(-4, 4);
      } else if (r < 0.88) {
        this._part(K_DOT, x, y, Math.cos(a) * sp * 1.1, Math.sin(a) * sp * 1.1, lf, 4 + Math.random() * 6, Math.random() < 0.5 ? color : '#fbf7ff');
      } else {
        const p = this._part(K_FEATHER, x, y, Math.cos(a) * sp * 0.5, Math.sin(a) * sp * 0.5 - 20, lf * 2.2, 3 + Math.random() * 3, Math.random() < 0.7 ? '#fbf7ff' : '#e6dcff');
        if (p) { p.grav = 30; p.drag = 3; p.vr = rand(-2, 2); }
      }
    }
    if (lightCount >= 16) this.addLight(x, y, 60 + lightCount * 3, Math.min(0.9, life * 1.4), color);
  }

  /** Temporary light source (world coords). Extra API. */
  addLight(x, y, radius = 120, life = 0.5, color = '#fff6d8') {
    color = fam(color);
    if (this.lights.length >= MAX_LIGHTS) {
      // replace the weakest
      let mi = 0;
      for (let i = 1; i < this.lights.length; i++) if (this.lights[i].life < this.lights[mi].life) mi = i;
      this.lights[mi] = { x, y, r: radius, life, max: life, color };
      return;
    }
    this.lights.push({ x, y, r: radius, life, max: life, color });
  }

  slashTrail(x1, y1, x2, y2, width = 30, color = '#cbb8f0') {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1) return;
    this.trails.push({ x1, y1, x2, y2, w: width, color, life: 0.5, max: 0.5, seed: Math.random() * 1000 });
    if (this.trails.length > 40) this.trails.shift();
    // glittering stardust along the path
    const n = Math.min(40, Math.floor((len / 9) * this.q.spawn));
    const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    for (let i = 0; i < n; i++) {
      const t = Math.random();
      const off = (Math.random() - 0.5) * width * 0.9 * t;
      const px = x1 + (x2 - x1) * t + nx * off, py = y1 + (y2 - y1) * t + ny * off;
      const sp = 20 + Math.random() * 40;
      if (Math.random() < 0.55) {
        const p = this._part(K_STAR, px, py, nx * (Math.random() - 0.5) * sp, ny * (Math.random() - 0.5) * sp - 8, 0.5 + Math.random() * 0.7, 3 + Math.random() * 5, pick(STAR_COLORS));
        if (p) { p.drag = 2.5; p.vr = rand(-3, 3); }
      } else {
        const p = this._part(K_DOT, px, py, (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp, 0.4 + Math.random() * 0.5, 2.5 + Math.random() * 3, color);
        if (p) p.drag = 3;
      }
    }
    // a couple of feathers from the pillow
    for (let i = 0; i < 2; i++) {
      const t = 0.6 + Math.random() * 0.4;
      const p = this._part(K_FEATHER, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, rand(-30, 30), rand(-40, -10), 1.2 + Math.random(), 3 + Math.random() * 2, '#fbf7ff');
      if (p) { p.grav = 25; p.drag = 2; p.vr = rand(-2, 2); }
    }
  }

  /**
   * 浮き文字。数字（ダメージ・回復の「+N」）は読みやすさのために：
   *  - 近く（同じ色・出たばかり）の数字は 1 つにまとめて合計を出す（"123 141 70" の山にしない）
   *  - 同時に出る数字の数に上限（無双中はさらに少なく）。あふれた分は一番近い数字に足すか捨てる
   *  - 無双中（コンボ・悪夢が多い）は小さく短く。言葉（size ≥ 18 の大きい文字）はそのまま
   */
  floatText(x, y, text, color = '#fff', size = 14) {
    text = String(text);
    const big = size >= 18;
    // 乱数は以前と同じ順に 2 回だけ引く（tests/balance.mjs の再現性を保つ）
    const jx = (Math.random() - 0.5) * 10, rot = (Math.random() - 0.5) * 0.15;
    const m = !big && /^(\+?)(\d+)$/.exec(text);
    if (m) {
      const val = +m[2], plus = m[1];
      const mk = this.musouK();
      const R = 46 + 50 * mk;            // まとめる距離
      const X = this.texts;
      let best = null, bd = 1e18, nNum = 0, near = null, nd = 1e18;
      for (const s of X) {
        if (s.num == null) continue;
        nNum++;
        if (s.plus !== plus) continue;
        const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
        if (d < nd) { nd = d; near = s; }
        if (s.color === color && s.age < 0.32 && d < R * R && d < bd) { bd = d; best = s; }
      }
      const cap = Math.round((mk > 0.5 ? 5 : 12) * (0.6 + 0.4 * this.q.spawn));
      if (!best && nNum >= cap) best = near && nd < 200 * 200 ? near : null;
      if (best) {
        best.num += val;
        best.hits++;
        best.text = plus + best.num;
        best.age = Math.min(best.age, 0.05);   // もう一度ぽんと弾む
        best.life = best.max;
        best.size = Math.min(best.size0 * 1.55, best.size0 * (1 + 0.12 * Math.log2(best.hits + 1)));
        return;
      }
      if (nNum >= cap) return;
      const sz = size * (1 - 0.22 * mk);
      const life = 0.8 - 0.25 * mk;
      this.texts.push({ x: x + jx, y, text, color, size: sz, size0: sz, big: false, vy: -55, life, max: life, age: 0, rot, num: val, plus, hits: 1 });
      return;
    }
    this.texts.push({ x: x + jx, y, text, color, size, big, vy: big ? -70 : -55, life: big ? 1.1 : 0.8, max: big ? 1.1 : 0.8, age: 0, rot });
  }

  /** 無双の度合い 0..1（コンボ数と悪夢の数から）。浮き文字と演出の間引きに使う */
  musouK() {
    const g = this.game;
    if (!g) return 0;
    const c = g.combo?.count || 0, n = g.enemies?.length || 0;
    return clamp01(Math.max((c - 25) / 75, (n - 50) / 70));
  }

  shake(amount = 6) { this.shakeAmt = Math.min(40, Math.max(this.shakeAmt, amount) + amount * 0.25); }

  flash(color = '#fff', alpha = 0.4) {
    this.flashes.push({ color, a: alpha, decay: alpha * 3 + 0.6 });
    if (this.flashes.length > 6) this.flashes.shift();
  }

  getShakeOffset() { return this.shakeOff; }

  shatter(x, y, intensity = 1) {
    intensity = Math.max(0.5, Math.min(3, intensity || 1));
    const g = this.game;
    const W = g?.width || 1280, H = g?.height || 720;
    const cx = g?.camera?.x ?? x, cy = g?.camera?.y ?? y;
    // shooting stars rain across the whole view (real time so they stay snappy during slow-mo)
    const nm = Math.round((10 + 10 * intensity) * (0.5 + 0.5 * this.q.spawn));
    for (let i = 0; i < nm; i++) {
      const sx = cx - W / 2 + Math.random() * W * 1.3;
      const sy = cy - H / 2 - 40 - Math.random() * H * 0.6;
      const sp = 700 + Math.random() * 500;
      const a = Math.PI * 0.72 + (Math.random() - 0.5) * 0.12;
      const p = this._add({ kind: K_METEOR, x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.8 + Math.random() * 0.7, max: 1.5, size: 2 + Math.random() * 2.5, color: pick(STAR_COLORS), rot: 0, vr: 0, drag: 0, grav: 0, real: true, sway: 0, swaySpd: 0, delay: 0 });
      if (p) { p.max = p.life; p.life += Math.random() * 0.4; p.max = p.life; }
    }
    // petals of stardust swirling out
    const np = Math.round(36 * intensity * this.q.spawn); // fewer petals: they hid the nightmares
    for (let i = 0; i < np; i++) {
      const a = Math.random() * TAU;
      const sp = 120 + Math.random() * 380;
      const p = this._part(K_PETAL, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 1.6 + Math.random() * 1.6, 4 + Math.random() * 4, pick(PETAL_COLORS));
      if (p) { p.drag = 1.6; p.grav = 18; p.vr = rand(-3, 3); p.real = true; p.swaySpd = 2 + Math.random() * 2; }
    }
    this.burst(x, y, '#fff6d8', Math.round(34 * intensity), 520, 0.9);
    // soft shockwave rings
    for (let k = 0; k < 2; k++) {
      this._add({ kind: K_RING, x, y, vx: 0, vy: 0, life: 0.9 + k * 0.3, max: 0.9 + k * 0.3, size: (420 + k * 180) * (0.8 + intensity * 0.2), color: k ? '#d9c8ff' : '#fbf7ff', rot: 0, vr: 0, drag: 0, grav: 0, real: true, sway: 0, swaySpd: 0 });
    }
    this.addLight(x, y, 380 + 80 * intensity, 1.2, '#fff6d8');
    this.flash('#fff6e8', 0.25 + 0.08 * intensity);
    this.shake(6 + 3 * intensity);
  }

  // ---- 光の当たる範囲（描画層が毎フレーム buildLit を呼ぶ） ----------------------------------
  /** World-space circles the darkness layer cuts open this frame (player starlight, moon glow,
   *  the temporary lights the lighting will use). Built once per frame by the renderer. */
  buildLit(game) {
    this.game = game;
    const W = game.width, H = game.height, cam = game.camera || { x: 0, y: 0 };
    const L = (this._lit ||= []);
    L.length = 0;
    const p = game.player;
    if (p) {
      const lr = p.lightRadius, r = (typeof lr === 'number' && isFinite(lr) && lr > 0 ? lr : 250) * 1.05;
      L.push(p.x, p.y, r, r * (p.lightYK || 1));   // 縦長の画面では縦に長い楕円
    }
    const m = this._moonPos(game);
    const mr = m.r * 3.2;
    L.push(m.x + cam.x - W / 2, m.y + cam.y - H / 2, mr, mr);
    const nl = this.q.cutLights, ls = this.lights;
    for (let i = Math.max(0, ls.length - nl); i < ls.length; i++) {
      const o = ls[i], r = o.r * (0.7 + 0.3 * o.life / o.max);
      L.push(o.x, o.y, r, r);
    }
  }
  /** False when (x,y) with radius pad lies entirely under the full darkness, so things drawn there
   *  are practically invisible (the renderer skips enemy bodies there; the threat overlay draws
   *  their rims above the darkness instead). */
  isLit(x, y, pad = 0) {
    const L = this._lit;
    if (!L || !L.length) return true;
    for (let i = 0; i < L.length; i += 4) {
      const dx = (x - L[i]) / (L[i + 2] + pad), dy = (y - L[i + 1]) / (L[i + 3] + pad);
      if (dx * dx + dy * dy < 1) return true;
    }
    return false;
  }

  _moonPos(game) {
    const W = game.width, H = game.height;
    const cam = game.camera || { x: 0, y: 0 };
    const dx = Math.max(-60, Math.min(60, -cam.x * 0.01));
    const dy = Math.max(-40, Math.min(40, -cam.y * 0.01));
    const r = Math.max(26, Math.min(48, Math.min(W, H) * 0.055));
    return { x: W * 0.84 + dx, y: H * 0.17 + dy, r };
  }

  // ---- screen overlay ---------------------------------------------------------
  _updateStopK(game) {
    const dt = this.dt || 0;
    const playing = game.state === 'playing';
    const ts = typeof game.timeScale === 'number' ? game.timeScale : 1;
    const target = playing ? clamp01((1 - ts) / 0.9) : 0;
    this.stopK += (target - this.stopK) * Math.min(1, dt * (target > this.stopK ? 4 : 9));
  }

  /** 時間停止中の「z」と光の粒を生む（画面座標・実時間）。描画層が毎フレーム呼ぶ */
  tickScreen(game) {
    const W = game.width, H = game.height;
    const dt = this.dt || 0;
    const k = this.stopK * this.stopK * (3 - 2 * this.stopK);
    const p = game.player;
    if (k <= 0.01) return;
    this.zzzTimer -= dt;
    if (this.zzzTimer <= 0 && k > 0.4) {
      this.zzzTimer = 0.55 + Math.random() * 0.4;
      let px = W / 2, py = H / 2;
      if (p && game.worldToScreen) { const s = game.worldToScreen(p.x, p.y); px = s.x; py = s.y; }
      this.screenParts.push({ z: true, x: px + 10 + Math.random() * 10, y: py - 32, vx: 12 + Math.random() * 10, vy: -16 - Math.random() * 8, life: 3, max: 3, size: 11 + Math.random() * 5, ph: Math.random() * TAU });
      if (Math.random() < 0.6) {
        this.screenParts.push({ z: true, x: Math.random() * W, y: H * (0.3 + Math.random() * 0.6), vx: 6, vy: -10, life: 4, max: 4, size: 14 + Math.random() * 10, ph: Math.random() * TAU, faint: true });
      }
    }
    const cap = 20 + this.q.motes * 2;
    if (this.screenParts.length < cap && Math.random() < dt * 14 * k) {
      this.screenParts.push({ z: false, x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 6, vy: -4 - Math.random() * 6, life: 3 + Math.random() * 2, max: 5, size: 1.5 + Math.random() * 2.5, ph: Math.random() * TAU });
    }
  }
}
