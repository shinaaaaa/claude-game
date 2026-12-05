// 効果音・BGM（WebAudio 合成、ファイル無し）
// ネムと星屑の夜 — Audio module
const PENTA = [0, 2, 4, 7, 9]; // major pentatonic
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);

// Throttle windows (seconds) for high-frequency sounds
const THROTTLE = { hit: 0.035, pickup: 0.03, shard: 0.04, enemyDie: 0.045, explode: 0.07, slash: 0.05, noCharge: 0.15 };

// ---- lullaby score (3/4, eighth-note steps: 6 per bar) ------------------------
// Melody in scale-degree indices of pentatonic (index into PENTA across octaves), null = rest.
// F major pentatonic, root midi 65 (F4).
const LULLABY = {
  root: 65,
  bpm: 76,
  // 8 bars
  melody: [
    [4, null, 3, null, 2, null],
    [3, null, null, null, 1, 2],
    [2, null, 1, null, 0, null],
    [1, null, null, null, null, null],
    [4, null, 5, null, 4, 3],
    [2, null, null, 3, 2, null],
    [1, null, 2, null, -1, null],
    [0, null, null, null, null, null],
  ],
  // chords as semitone offsets from root (F, Dm, Bb, C ...)
  chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2], [0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, 2, 7]],
};
// Uneasy boss arrangement: D minor pentatonic-ish, faster
const BOSS = {
  root: 62,
  bpm: 112,
  minor: true,
  melody: [
    [0, 2, 3, 2, 0, null],
    [-1, null, 0, null, -2, null],
    [0, 2, 3, 4, 3, 2],
    [1, null, null, 0, null, null],
    [3, null, 4, 3, 2, null],
    [0, null, 2, null, -1, null],
    [0, 1, 2, 1, 0, -1],
    [0, null, null, null, null, null],
  ],
  chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -2, 2], [0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]],
};
const MINOR_PENTA = [0, 3, 5, 7, 10];

function degreeToMidi(root, deg, minor) {
  const sc = minor ? MINOR_PENTA : PENTA;
  const oct = Math.floor(deg / 5);
  const idx = ((deg % 5) + 5) % 5;
  return root + oct * 12 + sc[idx];
}

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
    this.pickupStep = 0;
    this.pickupTime = 0;
    this.timeScale = 1;
    this.musicOn = false;
    this.mode = 'lullaby';
    this._timer = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) { this.ctx = null; return; }
    const c = this.ctx;
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 18;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.2;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.comp);
    this.comp.connect(c.destination);

    this.sfx = c.createGain();
    this.sfx.gain.value = 0.7;
    this.sfx.connect(this.master);

    // music bus: gain -> lowpass -> master
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 16000;
    this.musicFilter.Q.value = 0.5;
    this.musicGain = c.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.musicFilter);
    this.musicFilter.connect(this.master);

    // gentle echo for the music box (soft space)
    this.delay = c.createDelay(1.0);
    this.delay.delayTime.value = 0.36;
    this.fb = c.createGain();
    this.fb.gain.value = 0.28;
    const dl = c.createBiquadFilter();
    dl.type = 'lowpass';
    dl.frequency.value = 2400;
    this.delay.connect(dl);
    dl.connect(this.fb);
    this.fb.connect(this.delay);
    this.delaySend = c.createGain();
    this.delaySend.gain.value = 0.35;
    this.delaySend.connect(this.delay);
    dl.connect(this.master);

    // stillness drone (only audible while time is stopped)
    this.droneGain = c.createGain();
    this.droneGain.gain.value = 0;
    this.droneGain.connect(this.master);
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
      // slow shimmer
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
    if (c.state === 'suspended') c.resume().catch(() => {});
  }

  _makeNoise(sec) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  // ---- primitives ------------------------------------------------------------
  _env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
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
  }

  /** Music-box / celesta note: sine + soft octave + bright short tine. */
  _bell(midi, t, vol = 0.12, dur = 1.2, dest, detune = 0) {
    const f = mtof(midi);
    const out = dest || this.sfx;
    this._tone({ freq: f, t, dur, vol, attack: 0.003, dest: out, detune });
    this._tone({ freq: f * 2, t, dur: dur * 0.5, vol: vol * 0.25, attack: 0.002, dest: out, detune });
    this._tone({ freq: f * 5.4, t, dur: 0.08, vol: vol * 0.12, attack: 0.001, dest: out, detune });
  }

  // ---- sound effects ---------------------------------------------------------------
  play(name) {
    if (name === 'bossSpawn' && this.musicOn) this.mode = 'boss';
    const c = this.ctx;
    if (!c || this.muted) return;
    const now = c.currentTime;
    const th = THROTTLE[name];
    if (th) {
      if (now - (this.last[name] || 0) < th) return;
      this.last[name] = now;
    }
    const t = now + 0.005;
    const v = rand(0.92, 1.08); // pitch wobble
    switch (name) {
      case 'slash': {
        // "pofu": soft pillow whoosh + thump, then a little sparkle
        this._noise({ t, dur: 0.16, vol: 0.35, freq: 1400 * v, freqEnd: 350, q: 0.6, attack: 0.01 });
        this._tone({ freq: 210 * v, freqEnd: 90, t, dur: 0.14, vol: 0.28, attack: 0.006 });
        const base = 84 + ((Math.random() * 3) | 0) * 2;
        for (let i = 0; i < 3; i++) this._tone({ freq: mtof(base + PENTA[(i * 2) % 5] + 12 * (i > 1 ? 1 : 0)), t: t + 0.04 + i * 0.035, dur: 0.18, vol: 0.045, attack: 0.002 });
        break;
      }
      case 'hit':
        this._noise({ t, dur: 0.07, vol: 0.18, freq: 900 * v, freqEnd: 300, q: 0.8 });
        this._tone({ freq: 330 * v, freqEnd: 160, t, dur: 0.08, vol: 0.12, attack: 0.003 });
        break;
      case 'enemyDie': {
        // soap bubble pop + tiny bell
        this._tone({ freq: 500 * v, freqEnd: 1500 * v, t, dur: 0.05, vol: 0.14, attack: 0.002 });
        this._noise({ t, dur: 0.03, vol: 0.08, type: 'highpass', freq: 3000 });
        const m = 84 + PENTA[(Math.random() * 5) | 0];
        this._bell(m, t + 0.03, 0.06, 0.45);
        break;
      }
      case 'shard':
        this._tone({ freq: 2300 * v, freqEnd: 2900 * v, t, dur: 0.06, vol: 0.035, attack: 0.002 });
        break;
      case 'explode':
        this._noise({ t, dur: 0.45, vol: 0.3, freq: 1600 * v, freqEnd: 120, q: 0.5, attack: 0.01 });
        this._tone({ freq: 140 * v, freqEnd: 45, t, dur: 0.4, vol: 0.3, attack: 0.008 });
        this._bell(91 + PENTA[(Math.random() * 5) | 0], t + 0.05, 0.04, 0.5);
        break;
      case 'pickup': {
        if (now - this.pickupTime > 0.6) this.pickupStep = 0;
        this.pickupTime = now;
        const st = this.pickupStep++;
        const deg = Math.min(st, 14);
        const m = 79 + Math.floor(deg / 5) * 12 + PENTA[deg % 5];
        this._bell(m, t, 0.07, 0.5, null, rand(-6, 6));
        break;
      }
      case 'levelup': {
        const chord = [65, 69, 72, 77, 81];
        chord.forEach((m, i) => {
          this._tone({ freq: mtof(m), t: t + i * 0.07, dur: 1.2, vol: 0.07, attack: 0.04, type: 'triangle' });
          this._bell(m + 12, t + i * 0.07, 0.05, 0.9);
        });
        this._noise({ t: t + 0.1, dur: 0.8, vol: 0.05, type: 'highpass', freq: 6000, attack: 0.2 });
        break;
      }
      case 'hurt':
        this._tone({ freq: 620, freqEnd: 420, t, dur: 0.22, vol: 0.13, type: 'triangle', attack: 0.01 });
        this._tone({ freq: 500, freqEnd: 340, t: t + 0.16, dur: 0.3, vol: 0.11, type: 'triangle', attack: 0.01 });
        this._noise({ t, dur: 0.08, vol: 0.1, freq: 700 });
        break;
      case 'combo': {
        const seq = [0, 1, 2, 3, 4, 5, 6, 7, 9];
        seq.forEach((d, i) => this._bell(degreeToMidi(77, d), t + i * 0.055, 0.07, 0.9, null));
        this._bell(degreeToMidi(77, 10), t + seq.length * 0.055 + 0.05, 0.09, 1.6);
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
        this._noise({ t, dur: 1.4, vol: 0.35, freq: 2000, freqEnd: 80, q: 0.4, attack: 0.01 });
        this._tone({ freq: 110, freqEnd: 35, t, dur: 1.2, vol: 0.35, attack: 0.01 });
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
      case 'noCharge':
        this._tone({ freq: 220, freqEnd: 180, t, dur: 0.1, vol: 0.08, type: 'triangle' });
        break;
      default:
        break;
    }
  }

  // ---- music ------------------------------------------------------------------------
  startMusic() {
    this.init();
    if (!this.ctx || this.musicOn) { if (this.ctx) this.mode = 'lullaby'; return; }
    this.musicOn = true;
    this.mode = 'lullaby';
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.musicGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicGain.gain.setTargetAtTime(this._musicVol(), this.ctx.currentTime, 0.4);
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

  _musicVol() { return 0.55 * (0.4 + 0.6 * this.timeScale); }

  _schedule() {
    const c = this.ctx;
    if (!c || !this.musicOn) return;
    const song = this.mode === 'boss' ? BOSS : LULLABY;
    while (this.nextTime < c.currentTime + 0.2) {
      const s = this.timeScale;
      const stepDur = (60 / song.bpm) / 2 / (0.62 + 0.38 * s); // slows like a winding-down music box
      const bar = Math.floor(this.step / 6) % song.melody.length;
      const pos = this.step % 6;
      const t = this.nextTime;
      // pitch sag & wobble while time is stopped
      const det = -(1 - s) * 22 + Math.sin(t * 2.3) * (1 - s) * 14;
      const chord = song.chords[bar];
      const dest = this.musicGain;
      const deg = song.melody[bar][pos];
      if (deg !== null && deg !== undefined) {
        const m = degreeToMidi(song.root + 12, deg, song.minor);
        this._bell(m, t, 0.085, 1.4, dest, det);
        this._sendDelay(m, t, det);
      }
      // left hand: bass on 1, soft broken chord on 2 & 3
      if (pos === 0) {
        this._tone({ freq: mtof(song.root - 12 + chord[0]), t, dur: 1.6, vol: 0.07, attack: 0.02, dest, detune: det });
        this._pad(song, chord, t, stepDur * 6, det);
      } else if (pos === 2 || pos === 4) {
        const n = chord[pos === 2 ? 1 : 2];
        this._bell(song.root + n, t, 0.03, 0.8, dest, det);
      } else if (song === BOSS && pos === 3) {
        // uneasy heartbeat
        this._tone({ freq: 70, freqEnd: 45, t, dur: 0.15, vol: 0.08, dest });
        this._tone({ freq: 70, freqEnd: 45, t: t + 0.14, dur: 0.15, vol: 0.06, dest });
      }
      this.nextTime += stepDur;
      this.step++;
    }
  }

  _sendDelay(m, t, det) {
    if (!this.delaySend) return;
    const g = this._tone({ freq: mtof(m), t, dur: 0.8, vol: 0.03, dest: this.delaySend, detune: det });
    return g;
  }

  _pad(song, chord, t, dur, det) {
    const c = this.ctx;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = song === BOSS ? 1100 : 800;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.045, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
    f.connect(g);
    g.connect(this.musicGain);
    for (const n of chord) {
      for (const d of [-7, 7]) {
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = mtof(song.root + n);
        o.detune.value = d + det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur * 1.1);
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

  setMuted(b) {
    this.muted = !!b;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  toggleMute() { this.setMuted(!this.muted); return this.muted; }
}
