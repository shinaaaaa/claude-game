// 効果音・BGM（WebAudio 合成、ファイル無し）
// ネムと星屑の夜 — Audio module
//
// Public API (see DESIGN.md「オーディオ」):
//   init()                    create / resume the context (call from a user gesture)
//   play(name)                one-shot sound effect
//   startMusic(), stopMusic()
//   setTimeScale(s)           0..1, world time flow (music slows / muffles when time stops)
//   setIntensity(v)           optional 0..1 musou intensity from the game (combo etc.)
//   setVolume(v), volume      master volume 0..1
//   setMusicVolume(v), musicVolume, setSfxVolume(v), sfxVolume
//   setMuted(b), toggleMute(), muted (get/set)
//   suspend(), resume()       also handled automatically on visibilitychange / pagehide
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic
const MINOR_PENTA = [0, 3, 5, 7, 10];
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// Throttle windows (seconds) for high-frequency sounds
const THROTTLE = { hit: 0.035, pickup: 0.03, shard: 0.04, enemyDie: 0.045, explode: 0.07, slash: 0.05, noCharge: 0.15 };
// Sounds that may be dropped when too many voices are already playing
const LOW_PRIORITY = { hit: 1, shard: 1, pickup: 1, enemyDie: 1, explode: 1, noCharge: 1 };
const MAX_VOICES = 90;     // oscillator / noise sources alive at once (phones)
const MUSIC_VOICE_CAP = 140;

// ---- scores (3/4, eighth-note steps: 6 per bar) ------------------------------------
// Melody = scale-degree indices (pentatonic, across octaves), null = rest.
// Lullaby in F major pentatonic. A section (high, gentle) + B section (tender, lower).
const LULLABY = {
  root: 65,
  bpm: 76,
  melody: [
    [4, null, 3, null, 2, null],
    [3, null, null, null, 1, 2],
    [2, null, 1, null, 0, null],
    [1, null, null, null, null, null],
    [4, null, 5, null, 4, 3],
    [2, null, null, 3, 2, null],
    [1, null, 2, null, -1, null],
    [0, null, null, null, null, null],
    // B
    [2, null, 3, null, 4, null],
    [3, null, 2, null, 1, null],
    [0, null, 1, 2, null, 1],
    [0, null, null, null, -1, null],
    [-2, null, -1, null, 0, null],
    [1, null, 2, null, 3, 2],
    [1, null, 0, null, -1, null],
    [0, null, null, null, null, null],
  ],
  // chords as semitone offsets from root: F Dm Bb C | F Dm Bb C | Bb Am Gm C | Dm Bb C F
  chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2], [0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, 2, 7],
    [-7, -3, 0], [-8, -5, -1], [-10, -7, -3], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2], [0, 4, 7]],
};
// 夜喰い月: a crying-moon waltz in D minor pentatonic, faster and uneasy.
const BOSS = {
  root: 62,
  bpm: 100,
  minor: true,
  boss: true,
  melody: [
    [0, 2, 3, 2, 0, null],
    [-1, null, 0, null, -2, null],
    [0, 2, 3, 4, 3, 2],
    [1, null, null, 0, null, null],
    [3, null, 4, 3, 2, null],
    [0, null, 2, null, -1, null],
    [0, 1, 2, 1, 0, -1],
    [0, null, null, null, null, null],
    // lament: falling tears
    [5, null, 4, null, 3, null],
    [4, null, 3, null, 2, null],
    [3, 2, 1, null, 0, null],
    [1, null, null, null, null, null],
    [2, null, 3, null, 5, 4],
    [3, null, 2, null, 0, null],
    [-1, null, 0, 1, 0, -1],
    [0, null, null, null, null, null],
  ],
  // Dm C Bb A | Dm Bb C A | Dm Bb Gm A | Dm Bb Gm A
  chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2], [0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2],
    [0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2], [0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]],
};

function degreeToMidi(root, deg, minor) {
  const sc = minor ? MINOR_PENTA : PENTA;
  const oct = Math.floor(deg / 5);
  const idx = ((deg % 5) + 5) % 5;
  return root + oct * 12 + sc[idx];
}

function softClipCurve(drive) {
  const n = 1024, c = new Float32Array(n);
  const k = Math.tanh(drive);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / k; }
  return c;
}

export class AudioManager {
  constructor() {
    this.ctx = null;
    this._muted = false;
    this._volume = 0.8;
    this._musicVolume = 0.8;
    this._sfxVolume = 0.9;
    this.last = {};
    this.rate = {};
    this.pickupStep = 0;
    this.pickupTime = 0;
    this.killStep = 0;
    this.killTime = 0;
    this.timeScale = 1;
    this.musicOn = false;
    this.mode = 'lullaby';
    this.pendingMode = null;
    this._timer = null;
    this._voices = 0;
    // musou intensity
    this.energy = 0;        // driven by play() events
    this.extIntensity = 0;  // optional, from setIntensity()
    this.heat = 0;          // smoothed intensity used by the arrangement
    this.awakeUntil = 0;
    this._lastTick = 0;
    this._hidden = typeof document !== 'undefined' && document.hidden;
    this._installLifecycle();
  }

  // ---- public volume API ----------------------------------------------------------
  get muted() { return this._muted; }
  set muted(b) { this.setMuted(b); }
  get volume() { return this._volume; }
  get musicVolume() { return this._musicVolume; }
  get sfxVolume() { return this._sfxVolume; }
  setVolume(v) { this._volume = clamp01(+v || 0); this._applyGains(); return this._volume; }
  setMusicVolume(v) { this._musicVolume = clamp01(+v || 0); this._applyGains(); return this._musicVolume; }
  setSfxVolume(v) { this._sfxVolume = clamp01(+v || 0); this._applyGains(); return this._sfxVolume; }
  setMuted(b) { this._muted = !!b; this._applyGains(); return this._muted; }
  toggleMute() { return this.setMuted(!this._muted); }
  /** Optional: 0..1 musou intensity supplied by the game (e.g. combo / 150). */
  setIntensity(v) { this.extIntensity = clamp01(+v || 0); }

  _applyGains() {
    const c = this.ctx;
    if (!c || !this.master) return;
    const now = c.currentTime;
    this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, now, 0.03);
    this.music.gain.setTargetAtTime(this._musicVolume, now, 0.05);
    this.sfx.gain.setTargetAtTime(this._sfxVolume * 0.75, now, 0.03);
  }

  // ---- lifecycle (mobile background / iOS interruptions) --------------------------
  _installLifecycle() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const onVis = () => { if (document.hidden) this.suspend(); else this.resume(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', () => this.suspend());
    window.addEventListener('pageshow', () => { if (!document.hidden) this.resume(); });
    // Any user gesture re-unlocks a context that the OS suspended / interrupted (iOS, Android).
    const unlock = () => { if (this.ctx && !this._hidden && this.ctx.state !== 'running') this._tryResume(true); };
    for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
  }

  suspend() {
    this._hidden = true;
    const c = this.ctx;
    if (c && c.state === 'running') c.suspend().catch(() => {});
  }

  resume() {
    this._hidden = false;
    this._tryResume(false);
  }

  _tryResume(fromGesture) {
    const c = this.ctx;
    if (!c) return;
    // music scheduling must not try to "catch up" the time spent in the background
    const resync = () => { if (this.musicOn) this.nextTime = Math.max(this.nextTime || 0, c.currentTime + 0.08); };
    if (c.state !== 'running') {
      c.resume().then(resync, () => {});
      if (fromGesture) this._kick();
    } else resync();
  }

  /** iOS: play a 1-sample silent buffer inside a gesture to fully unlock output. */
  _kick() {
    const c = this.ctx;
    try {
      const s = c.createBufferSource();
      s.buffer = c.createBuffer(1, 1, 22050);
      s.connect(c.destination);
      s.start(0);
    } catch (e) { /* ignore */ }
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && !this._hidden) this._tryResume(true);
      return;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch (e) {
      try { this.ctx = new AC(); } catch (e2) { this.ctx = null; return; }
    }
    const c = this.ctx;
    this._kick();
    c.onstatechange = () => {
      // iOS reports 'interrupted' (calls, Siri); resume as soon as we are visible again
      if (c.state !== 'running' && c.state !== 'closed' && !this._hidden) setTimeout(() => this._tryResume(false), 300);
    };

    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 16;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.22;
    // gentle top-end tilt so stacked hits never get piercing
    this.tilt = c.createBiquadFilter();
    this.tilt.type = 'highshelf';
    this.tilt.frequency.value = 6500;
    this.tilt.gain.value = -3;
    this.master = c.createGain();
    this.master.gain.value = this._muted ? 0 : this._volume;
    this.master.connect(this.tilt);
    this.tilt.connect(this.comp);
    this.comp.connect(c.destination);

    this.sfx = c.createGain();
    this.sfx.gain.value = this._sfxVolume * 0.75;
    this.sfx.connect(this.master);
    // "crunch" bus: soft saturation + lowpass, for impacts (texture without harshness)
    this.crunch = c.createWaveShaper();
    this.crunch.curve = softClipCurve(2.6);
    this.crunch.oversample = 'none';
    const cl = c.createBiquadFilter();
    cl.type = 'lowpass';
    cl.frequency.value = 5200;
    cl.Q.value = 0.4;
    this.crunchIn = c.createGain();
    this.crunchIn.gain.value = 1;
    this.crunchIn.connect(this.crunch);
    this.crunch.connect(cl);
    cl.connect(this.sfx);

    // music bus: musicGain (time-scale dynamics) -> musicFilter -> music (user volume) -> master
    this.music = c.createGain();
    this.music.gain.value = this._musicVolume;
    this.music.connect(this.master);
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 16000;
    this.musicFilter.Q.value = 0.5;
    this.musicGain = c.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.musicFilter);
    this.musicFilter.connect(this.music);

    // soft space: feedback echo for the music box
    this.delay = c.createDelay(1.0);
    this.delay.delayTime.value = 0.395; // ~ dotted eighth at 76 bpm
    this.fb = c.createGain();
    this.fb.gain.value = 0.32;
    const dl = c.createBiquadFilter();
    dl.type = 'lowpass';
    dl.frequency.value = 2200;
    this.delay.connect(dl);
    dl.connect(this.fb);
    this.fb.connect(this.delay);
    this.delaySend = c.createGain();
    this.delaySend.gain.value = 0.4;
    this.delaySend.connect(this.delay);
    dl.connect(this.musicFilter);

    // stillness drone (only audible while time is stopped)
    this.droneGain = c.createGain();
    this.droneGain.gain.value = 0;
    this.droneGain.connect(this.music);
    const dFilter = c.createBiquadFilter();
    dFilter.type = 'lowpass';
    dFilter.frequency.value = 900;
    dFilter.connect(this.droneGain);
    this.droneOscs = [];
    for (const [m, det, type] of [[53, -4, 'sine'], [60, 3, 'sine'], [72, 0, 'triangle']]) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = mtof(m);
      o.detune.value = det;
      const g = c.createGain();
      g.gain.value = type === 'triangle' ? 0.12 : 0.35;
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.13 + Math.random() * 0.1;
      const lg = c.createGain();
      lg.gain.value = 0.12;
      lfo.connect(lg);
      lg.connect(g.gain);
      o.connect(g);
      g.connect(dFilter);
      o.start();
      lfo.start();
      this.droneOscs.push(o, lfo);
    }

    this.noiseBuf = this._makeNoise(1.0);
    if (c.state !== 'running' && !this._hidden) c.resume().catch(() => {});
  }

  _makeNoise(sec) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  _running() { return this.ctx && this.ctx.state === 'running' && !this._hidden; }

  // ---- primitives ------------------------------------------------------------
  _env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  _track(src) {
    this._voices++;
    src.onended = () => { this._voices--; };
  }

  _tone({ freq, freqEnd, type = 'sine', t, dur = 0.3, vol = 0.2, attack = 0.005, dest, detune = 0 }) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    if (detune) o.detune.setValueAtTime(detune, t);
    const g = c.createGain();
    this._env(g, t, vol, attack, dur);
    o.connect(g);
    g.connect(dest || this.sfx);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
    this._track(o);
    return g;
  }

  _noise({ t, dur = 0.15, vol = 0.2, type = 'lowpass', freq = 1000, freqEnd, q = 0.7, attack = 0.004, dest }) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    this._env(g, t, vol, attack, dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest || this.sfx);
    s.start(t, Math.random() * 0.5);
    s.stop(t + attack + dur + 0.05);
    this._track(s);
  }

  /** Music-box / celesta note: sine + soft octave + bright short tine. */
  _bell(midi, t, vol = 0.12, dur = 1.2, dest, detune = 0, tine = true) {
    const f = mtof(midi);
    const out = dest || this.sfx;
    this._tone({ freq: f, t, dur, vol, attack: 0.003, dest: out, detune });
    this._tone({ freq: f * 2, t, dur: dur * 0.5, vol: vol * 0.25, attack: 0.002, dest: out, detune });
    if (tine) this._tone({ freq: f * 5.4, t, dur: 0.08, vol: vol * 0.1, attack: 0.001, dest: out, detune });
  }

  /** Rate-based ducking: a sound repeated quickly gets quieter (avoids fatigue in musou). */
  _rateGain(name, now, tau = 0.3) {
    const r = this.rate[name] || { v: 0, t: now };
    r.v = r.v * Math.exp(-(now - r.t) / tau) + 1;
    r.t = now;
    this.rate[name] = r;
    return 1 / Math.sqrt(r.v);
  }

  _bump(e) { this.energy = Math.min(1, this.energy + e); }

  // ---- sound effects ---------------------------------------------------------------
  play(name) {
    if (name === 'bossSpawn') { if (this.musicOn) this._switchMode('boss'); }
    else if (name === 'bossDie') { this._fade = true; if (this.musicOn) this.musicGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.6); }
    else if (name === 'combo') { this.awakeUntil = (this.ctx?.currentTime || 0) + 9; this.energy = Math.max(this.energy, 0.9); }
    // momentum for the music, even if the sound itself gets throttled
    if (name === 'enemyDie') this._bump(0.03);
    else if (name === 'hit') this._bump(0.01);
    else if (name === 'explode') this._bump(0.03);
    else if (name === 'slash') this._bump(0.02);

    if (!this._running() || this._muted || this._volume <= 0 || this._sfxVolume <= 0) return;
    const c = this.ctx;
    const now = c.currentTime;
    const th = THROTTLE[name];
    if (th) {
      if (now - (this.last[name] || 0) < th) return;
      this.last[name] = now;
    }
    if (LOW_PRIORITY[name] && this._voices > MAX_VOICES) return;
    const t = now + 0.005;
    const v = rand(0.93, 1.07); // pitch wobble
    const X = this.crunchIn;
    switch (name) {
      case 'slash': {
        // "pofu!": a pillow swing — rising air whoosh, saturated thump, little sparkle run
        const rg = this._rateGain('slash', now, 0.4);
        this._noise({ t, dur: 0.13, vol: 0.26 * rg, type: 'bandpass', freq: 520 * v, freqEnd: 2300 * v, q: 0.9, attack: 0.03 });
        this._noise({ t: t + 0.05, dur: 0.18, vol: 0.14 * rg, freq: 1800 * v, freqEnd: 260, q: 0.5, attack: 0.01 });
        this._tone({ freq: 165 * v, freqEnd: 58, t: t + 0.02, dur: 0.16, vol: 0.32 * rg, attack: 0.004, dest: X });
        const lift = Math.round(this.heat * 4);
        const base = 84 + ((Math.random() * 3) | 0) * 2;
        for (let i = 0; i < 3; i++) this._tone({ freq: mtof(degreeToMidi(base, i * 2 + lift)), t: t + 0.05 + i * 0.035, dur: 0.18, vol: 0.035 * rg, attack: 0.002 });
        break;
      }
      case 'hit': {
        // soft crunch: short muffled thump + bandpassed grit, ducked when spammed
        const rg = this._rateGain('hit', now, 0.25);
        this._tone({ freq: 200 * v, freqEnd: 78, t, dur: 0.075, vol: 0.24 * rg, attack: 0.002, dest: X });
        this._noise({ t, dur: 0.04, vol: 0.22 * rg, type: 'bandpass', freq: 2000 * v, freqEnd: 800, q: 1.1, attack: 0.001, dest: X });
        this._tone({ freq: mtof(96 + PENTA[(Math.random() * 5) | 0]), t: t + 0.012, dur: 0.05, vol: 0.02 * rg, attack: 0.002 });
        break;
      }
      case 'enemyDie': {
        // soap-bubble pop + a bell that climbs the scale while the kills keep coming
        const rg = this._rateGain('enemyDie', now, 0.3);
        if (now - this.killTime > 0.7) this.killStep = 0;
        this.killTime = now;
        const st = this.killStep++ % 12;
        this._tone({ freq: 460 * v, freqEnd: 1400 * v, t, dur: 0.045, vol: 0.12 * rg, attack: 0.002 });
        this._tone({ freq: 120 * v, freqEnd: 60, t, dur: 0.07, vol: 0.12 * rg, attack: 0.002, dest: X });
        this._bell(degreeToMidi(79, st), t + 0.025, 0.05 * rg, 0.45, null, rand(-5, 5), false);
        break;
      }
      case 'shard': {
        const rg = this._rateGain('shard', now, 0.3);
        this._tone({ freq: 2100 * v, freqEnd: 2700 * v, t, dur: 0.05, vol: 0.028 * rg, attack: 0.002 });
        break;
      }
      case 'explode': {
        const rg = this._rateGain('explode', now, 0.4);
        this._tone({ freq: 130 * v, freqEnd: 42, t, dur: 0.34, vol: 0.32 * rg, attack: 0.006, dest: X });
        this._noise({ t, dur: 0.38, vol: 0.22 * rg, freq: 1500 * v, freqEnd: 110, q: 0.5, attack: 0.008, dest: X });
        this._bell(91 + PENTA[(Math.random() * 5) | 0], t + 0.05, 0.035 * rg, 0.5, null, 0, false);
        break;
      }
      case 'pickup': {
        if (now - this.pickupTime > 0.6) this.pickupStep = 0;
        this.pickupTime = now;
        const rg = this._rateGain('pickup', now, 0.25);
        const st = this.pickupStep++;
        const deg = Math.min(st, 14);
        const m = 79 + Math.floor(deg / 5) * 12 + PENTA[deg % 5];
        this._bell(m, t, 0.06 * Math.max(0.5, rg), 0.45, null, rand(-6, 6), false);
        break;
      }
      case 'levelup': {
        const chord = [65, 69, 72, 77, 81];
        chord.forEach((m, i) => {
          this._tone({ freq: mtof(m), t: t + i * 0.07, dur: 1.2, vol: 0.07, attack: 0.04, type: 'triangle' });
          this._bell(m + 12, t + i * 0.07, 0.05, 0.9);
        });
        this._noise({ t: t + 0.1, dur: 0.8, vol: 0.04, type: 'highpass', freq: 6000, attack: 0.2 });
        break;
      }
      case 'hurt':
        this._tone({ freq: 620, freqEnd: 420, t, dur: 0.22, vol: 0.12, type: 'triangle', attack: 0.01 });
        this._tone({ freq: 500, freqEnd: 340, t: t + 0.16, dur: 0.3, vol: 0.1, type: 'triangle', attack: 0.01 });
        this._noise({ t, dur: 0.08, vol: 0.1, freq: 700, dest: X });
        break;
      case 'combo': {
        // awakening: reverse-swell, low bloom, cascading bells, a held shimmer chord
        this._noise({ t, dur: 0.45, vol: 0.09, type: 'bandpass', freq: 800, freqEnd: 5000, q: 0.8, attack: 0.35 });
        this._tone({ freq: 88, freqEnd: 44, t: t + 0.35, dur: 0.6, vol: 0.3, attack: 0.01, dest: X });
        const seq = [0, 1, 2, 3, 4, 5, 6, 7, 9];
        seq.forEach((d, i) => this._bell(degreeToMidi(77, d), t + 0.3 + i * 0.05, 0.06, 0.9, null, 0, i % 3 === 0));
        this._bell(degreeToMidi(77, 10), t + 0.3 + seq.length * 0.05 + 0.05, 0.08, 1.6);
        for (const [m, d] of [[77, -6], [81, 5], [84, -3], [89, 4]]) this._tone({ freq: mtof(m), t: t + 0.32, dur: 1.6, vol: 0.03, attack: 0.15, type: 'triangle', detune: d });
        break;
      }
      case 'bossSpawn': {
        for (const [m, d] of [[38, -8], [45, 6], [50, -3], [51, 4]]) this._tone({ freq: mtof(m), t, dur: 2.6, vol: 0.12, attack: 0.6, type: 'triangle', detune: d });
        this._bell(74, t + 0.2, 0.06, 1.5);
        this._bell(73, t + 0.9, 0.06, 1.5);
        this._noise({ t, dur: 2.0, vol: 0.06, freq: 300, freqEnd: 1200, attack: 0.8 });
        break;
      }
      case 'bossDie': {
        this._noise({ t, dur: 1.4, vol: 0.32, freq: 2000, freqEnd: 80, q: 0.4, attack: 0.01, dest: X });
        this._tone({ freq: 110, freqEnd: 35, t, dur: 1.2, vol: 0.35, attack: 0.01, dest: X });
        for (let i = 0; i < 12; i++) this._bell(degreeToMidi(77, 12 - i), t + 0.15 + i * 0.07, 0.06, 1.0);
        break;
      }
      case 'victory': {
        // dawn: bright soft chords swelling
        const chords = [[65, 69, 72, 76], [70, 74, 77, 81], [72, 76, 79, 84], [77, 81, 84, 88]];
        chords.forEach((ch, i) => {
          const tt = t + i * 0.9;
          ch.forEach((m) => this._tone({ freq: mtof(m), t: tt, dur: 1.8, vol: 0.05, attack: 0.25, type: 'triangle' }));
          this._bell(ch[3] + 12, tt, 0.06, 1.4);
          this._bell(ch[1] + 12, tt + 0.22, 0.05, 1.2);
        });
        break;
      }
      case 'gameover': {
        // music box winding down
        [76, 74, 72, 69, 67, 65].forEach((m, i) => this._bell(m, t + i * (0.28 + i * 0.06), 0.07, 1.4, null, -i * 6));
        this._tone({ freq: mtof(53), t, dur: 3, vol: 0.06, attack: 0.5, type: 'triangle' });
        break;
      }
      case 'select':
        this._bell(84, t, 0.06, 0.35);
        this._bell(91, t + 0.06, 0.05, 0.4);
        break;
      case 'specialReady':
        // 必殺技のゲージがたまった：りん
        this._bell(88, t, 0.07, 0.9); this._bell(95, t + 0.08, 0.05, 1.0);
        break;
      case 'specialStart':
        this._noise({ t, dur: 0.5, vol: 0.06, type: 'bandpass', freq: 3000, freqEnd: 600, q: 0.7, attack: 0.05 });
        this._tone({ freq: 70, freqEnd: 50, t, dur: 0.6, vol: 0.14, attack: 0.05, type: 'triangle' });
        break;
      case 'specialBells': {
        // ちん・ちん・りーん（3 つ目がぴったりの時刻：0.8 秒後）
        const t0 = t + 0.8 - 0.54;
        this._bell(84, t0, 0.07, 0.5);
        this._bell(84, t0 + 0.27, 0.07, 0.5);
        this._bell(91, t0 + 0.54, 0.1, 1.2);
        break;
      }
      case 'specialPerfect':
        [79, 84, 88, 91, 96].forEach((m, i) => this._bell(m, t + i * 0.035, 0.07, 1.1));
        this._tone({ freq: 140, freqEnd: 50, t, dur: 0.4, vol: 0.28, attack: 0.004, dest: X });
        break;
      case 'specialGood':
        this._bell(86, t, 0.07, 0.8); this._bell(91, t + 0.05, 0.05, 0.8);
        this._tone({ freq: 130, freqEnd: 50, t, dur: 0.35, vol: 0.24, attack: 0.004, dest: X });
        break;
      case 'sheep':
        // ひつじ：やわらかい「めぇ」＋紙をめくる音
        this._tone({ freq: 420 * v, freqEnd: 380 * v, t, dur: 0.32, vol: 0.06, attack: 0.03, type: 'triangle', detune: 30 });
        this._noise({ t: t + 0.12, dur: 0.12, vol: 0.06, type: 'bandpass', freq: 3200, freqEnd: 1800, q: 0.8, attack: 0.005 });
        break;
      case 'noCharge':
        this._tone({ freq: 220, freqEnd: 180, t, dur: 0.1, vol: 0.07, type: 'triangle' });
        break;
      default:
        break;
    }
  }

  // ---- music ------------------------------------------------------------------------
  startMusic() {
    this.init();
    this.energy = 0; this.heat = 0; this.awakeUntil = 0; this._fade = false;
    if (!this.ctx) return;
    this.mode = 'lullaby';
    this.pendingMode = null;
    this.step = 0;
    const c = this.ctx;
    this.nextTime = c.currentTime + 0.1;
    this._lastTick = c.currentTime;
    this.musicGain.gain.cancelScheduledValues(c.currentTime);
    this.musicGain.gain.setTargetAtTime(this._musicVol(), c.currentTime, 0.4);
    if (this.musicOn) return;
    this.musicOn = true;
    this._timer = setInterval(() => this._schedule(), 30);
  }

  stopMusic() {
    if (!this.ctx) return;
    this.musicOn = false;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    this.droneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }

  _switchMode(mode) {
    if (this.mode === mode) return;
    this.pendingMode = mode; // applied on the next bar line
  }

  _musicVol() { return this._fade ? 0.0001 : 0.55 * (0.4 + 0.6 * this.timeScale); }

  _schedule() {
    const c = this.ctx;
    if (!c || !this.musicOn || !this._running()) return;
    const now = c.currentTime;
    // never "catch up" after a stall (background tab, long GC): skip ahead instead
    if (this.nextTime < now - 0.05) this.nextTime = now + 0.05;
    // musou intensity: event momentum decays (slower while time is stopped), awake boost after big combos
    const dtR = Math.min(0.25, Math.max(0, now - this._lastTick));
    this._lastTick = now;
    this.energy = Math.max(0, this.energy - dtR * 0.07 * (0.25 + 0.75 * this.timeScale));
    const awake = now < this.awakeUntil;
    let target = Math.max(this.energy, this.extIntensity, awake ? 0.95 : 0);
    if (this.mode === 'boss') target = Math.max(target, 0.45);
    this.heat += (target - this.heat) * Math.min(1, dtR * (target > this.heat ? 1.2 : 0.35));
    if (this._voices > MUSIC_VOICE_CAP) return; // let the SFX storm pass
    while (this.nextTime < now + 0.2) {
      let pos = this.step % 6;
      if (pos === 0 && this.pendingMode) { this.mode = this.pendingMode; this.pendingMode = null; this.step = 0; }
      const song = this.mode === 'boss' ? BOSS : LULLABY;
      const s = this.timeScale;
      const h = this.heat;
      const bpm = song.bpm * (1 + 0.1 * h);
      const stepDur = (60 / bpm) / 2 / (0.62 + 0.38 * s); // slows like a winding-down music box
      const bar = Math.floor(this.step / 6) % song.melody.length;
      pos = this.step % 6;
      const t = this.nextTime;
      // pitch sag & wobble while time is stopped
      const det = -(1 - s) * 22 + Math.sin(t * 2.3) * (1 - s) * 14;
      const chord = song.chords[bar];
      const dest = this.musicGain;
      const deg = song.melody[bar][pos];
      if (deg !== null && deg !== undefined) {
        const m = degreeToMidi(song.root + 12, deg, song.minor);
        this._bell(m, t, 0.085, 1.4, dest, det);
        this._tone({ freq: mtof(m), t, dur: 0.8, vol: 0.03, dest: this.delaySend, detune: det });
        // awake / musou: a sparkling counter-voice a third above, one eighth later
        if (h > 0.62 && s > 0.3) {
          const k = smooth(0.62, 0.9, h);
          this._bell(degreeToMidi(song.root + 24, deg + 2, song.minor), t + stepDur, 0.035 * k, 0.6, dest, det, false);
        }
      }
      // left hand: bass on 1, soft broken chord on 2 & 3
      if (pos === 0) {
        this._tone({ freq: mtof(song.root - 12 + chord[0]), t, dur: 1.6, vol: 0.07, attack: 0.02, dest, detune: det });
        this._pad(song, chord, t, stepDur * 6, det, h);
        if (song.boss && bar % 2 === 0) this._toll(song.root - 24, t, det);
      } else if (pos === 2 || pos === 4) {
        const n = chord[pos === 2 ? 1 : 2];
        this._bell(song.root + n, t, 0.03, 0.8, dest, det, false);
      }
      if (song.boss && pos === 3) {
        // uneasy heartbeat
        this._tone({ freq: 70, freqEnd: 45, t, dur: 0.15, vol: 0.08, dest });
        this._tone({ freq: 70, freqEnd: 45, t: t + 0.14, dur: 0.15, vol: 0.06, dest });
      }
      if (s > 0.25) this._groove(song, chord, pos, t, h, dest, det, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  /** Musou layers: harp arpeggio, soft waltz pulse, shaker. Fade in with heat. */
  _groove(song, chord, pos, t, h, dest, det, stepDur) {
    const arp = smooth(0.22, 0.6, h);
    if (arp > 0.02) {
      const order = [0, 1, 2, 1, 2, 1];
      const oct = pos >= 3 ? 24 : 12;
      const m = song.root + chord[order[pos]] + oct;
      this._tone({ freq: mtof(m), t, dur: stepDur * 1.6, vol: 0.028 * arp, attack: 0.004, type: 'triangle', dest, detune: det + rand(-4, 4) });
    }
    const pulse = smooth(0.35, 0.75, h);
    if (pulse > 0.02) {
      if (pos === 0) this._tone({ freq: 95, freqEnd: 42, t, dur: 0.22, vol: 0.16 * pulse, attack: 0.003, dest });
      else if (pos === 2 || pos === 4) this._noise({ t, dur: 0.05, vol: 0.035 * pulse, type: 'highpass', freq: 6500, attack: 0.002, dest });
      if (h > 0.7 && (pos & 1)) this._noise({ t, dur: 0.03, vol: 0.018 * smooth(0.7, 1, h), type: 'highpass', freq: 8000, attack: 0.001, dest });
    }
  }

  /** Boss: a low, slightly inharmonic moon bell. */
  _toll(midi, t, det) {
    const f = mtof(midi);
    const dest = this.musicGain;
    for (const [mul, v, d] of [[1, 0.09, 3.0], [2.02, 0.04, 2.0], [2.76, 0.03, 1.4], [5.4, 0.012, 0.6]]) {
      this._tone({ freq: f * mul, t, dur: d, vol: v, attack: 0.004, dest, detune: det });
    }
  }

  _pad(song, chord, t, dur, det, h = 0) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = (song.boss ? 1100 : 800) + 1400 * h;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045 + 0.015 * h, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
    f.connect(g);
    g.connect(this.musicGain);
    const spread = song.boss ? 14 : 7;
    for (const n of chord) {
      for (const d of [-spread, spread]) {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = mtof(song.root + n);
        o.detune.value = d + det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur * 1.1);
        this._track(o);
      }
    }
  }

  setTimeScale(s) {
    if (typeof s !== 'number' || !isFinite(s)) return;
    s = Math.max(0, Math.min(1, s));
    this.timeScale = s;
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime;
    // lowpass: ~650 Hz when stopped, open when flowing (exponential mapping)
    const freq = 650 * Math.pow(16000 / 650, s);
    this.musicFilter.frequency.setTargetAtTime(freq, now, 0.08);
    if (this.musicOn) {
      this.musicGain.gain.setTargetAtTime(this._musicVol(), now, 0.12);
      this.droneGain.gain.setTargetAtTime(0.05 * Math.pow(1 - s, 2), now, 0.25);
    }
  }
}
