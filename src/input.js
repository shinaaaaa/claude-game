// Keyboard / mouse / touch state. `pressed` holds keys pressed since last endFrame().
// Coordinates are in logical canvas px (client px divided by the game's view scale).
//
// Touch scheme (phones, portrait friendly):
//  - Drag anywhere (finger held) -> floating virtual joystick (move; time flows)
//  - Quick flick anywhere        -> dash in the flick direction (always the full dash range)
//  - Plain tap                   -> a UI click (menus, pause button); never a dash
//  Multi-touch works: one thumb holds the joystick while another finger flicks.
//  The joystick finger itself can also flick: a fast whip right before lifting it.
//
// A flick is decided on release, so a held drag can never turn into a dash:
//  - the touch lasted at most FLICK_MAX_TIME,
//  - it travelled at least FLICK_MIN_DIST (start -> release),
//  - and it was fast: average speed or the speed over the last ~70 ms >= FLICK_MIN_SPEED.
// Thresholds are in CSS px (independent of the game's logical zoom), tuned for thumbs on phones.
const STICK_RADIUS = 56;
const TAP_MAX_MOVE = 14;        // logical px: more than this and a held finger becomes the joystick
const TAP_MAX_TIME = 260;       // ms: a release later than 3x this is not a tap
const TAP_WINDOW = TAP_MAX_TIME * 3;
export const FLICK = {
  MAX_TIME: 300,      // ms from touchstart to release
  MIN_DIST: 34,       // CSS px from touchstart to release
  MIN_SPEED: 0.42,    // CSS px/ms (= 420 px/s), average or recent
  RECENT_MS: 70,      // window for the release speed
  // a finger held longer than MAX_TIME (e.g. the joystick thumb) can still flick with a fast whip before lifting
  WHIP_MIN_DIST: 44, // CSS px within WHIP_WINDOW before release
  WHIP_MIN_SPEED: 0.9,
  WHIP_WINDOW: 110,  // ms
};

export const input = {
  keys: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, down: false, clicked: false, touch: false }, // touch: this click came from a tap
  stick: { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, radius: STICK_RADIUS },
  /** Flicks since the last endFrame(): {dx, dy (unit), sx, sy, ex, ey (logical screen px), t} */
  swipes: [],
  /** The latest flick (kept for the visual cue): same shape as swipes[i] */
  lastSwipe: null,
  usingTouch: false,
  isDown(...codes) { return codes.some((c) => this.keys.has(c)); },
  wasPressed(...codes) { return codes.some((c) => this.pressed.has(c)); },
  axis() {
    let x = 0, y = 0;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyW', 'ArrowUp')) y -= 1;
    if (this.isDown('KeyS', 'ArrowDown')) y += 1;
    const st = this.stick;
    if (st.active) {
      const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy);
      if (d > 8) { const m = Math.min(1, d / st.radius); x += (dx / d) * m; y += (dy / d) * m; }
    }
    return { x, y };
  },
  endFrame() { this.pressed.clear(); this.mouse.clicked = false; this.mouse.touch = false; this.swipes.length = 0; },
};
// id -> {sx, sy, x, y, t, moved, cs: [[clientX, clientY, ms], ...] recent samples}
const touches = new Map();

/**
 * Classify a released touch as a flick. Points are client (CSS) px.
 * -> {dx, dy, fx, fy} (unit direction and the start point of the stroke) or null.
 */
export function classifyFlick(rec, cx, cy, now) {
  const F = FLICK, dur = Math.max(1, now - rec.t);
  const s = rec.cs;
  // speed over the last RECENT_MS (from the newest sample at least that old)
  const recent = (win) => {
    let k = s.length - 1;
    while (k > 0 && now - s[k][2] < win) k--;
    const [x0, y0, t0] = s[Math.max(0, k)];
    const d = Math.hypot(cx - x0, cy - y0);
    return { d, v: d / Math.max(1, now - t0), x0, y0 };
  };
  if (dur <= F.MAX_TIME) {
    const d = Math.hypot(cx - rec.csx, cy - rec.csy);
    if (d < F.MIN_DIST) return null;
    const r = recent(F.RECENT_MS);
    if (d / dur < F.MIN_SPEED && r.v < F.MIN_SPEED) return null;
    return { dx: (cx - rec.csx) / d, dy: (cy - rec.csy) / d, fx: rec.csx, fy: rec.csy };
  }
  // a finger held longer (e.g. the joystick thumb): only a fast whip right before lifting counts
  const r = recent(F.WHIP_WINDOW);
  if (r.d < F.WHIP_MIN_DIST || r.v < F.WHIP_MIN_SPEED) return null;
  return { dx: (cx - r.x0) / r.d, dy: (cy - r.y0) / r.d, fx: r.x0, fy: r.y0 };
}

export function attachInput(canvas, onFirstGesture, getScale = () => 1) {
  let gestured = false;
  const gesture = () => { if (!gestured) { gestured = true; onFirstGesture?.(); } };
  const lx = (cx) => cx / getScale();
  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!input.keys.has(e.code)) input.pressed.add(e.code);
    input.keys.add(e.code);
    gesture();
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  window.addEventListener('blur', () => { input.keys.clear(); input.stick.active = false; touches.clear(); });
  canvas.addEventListener('mousemove', (e) => { input.mouse.x = lx(e.clientX); input.mouse.y = lx(e.clientY); });
  canvas.addEventListener('mousedown', (e) => {
    input.usingTouch = false;
    input.mouse.x = lx(e.clientX); input.mouse.y = lx(e.clientY);
    input.mouse.down = true; input.mouse.clicked = true; input.mouse.touch = false; gesture();
  });
  window.addEventListener('mouseup', () => { input.mouse.down = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- touch ----
  const opts = { passive: false };
  const sample = (rec, t, now) => {
    rec.cs.push([t.clientX, t.clientY, now]);
    // keep ~250 ms of history (and at least a few points)
    while (rec.cs.length > 4 && now - rec.cs[0][2] > 250) rec.cs.shift();
  };
  // Event time (when the OS saw the touch), not handler time: a janky frame must not turn a flick into a drag.
  // (Very old WebKit used epoch ms for timeStamp: fall back to the handler time there.)
  const evNow = (e) => (e.timeStamp > 0 && e.timeStamp < 1e11 ? e.timeStamp : performance.now());
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault(); input.usingTouch = true; gesture();
    const now = evNow(e);
    for (const t of e.changedTouches) {
      const x = lx(t.clientX), y = lx(t.clientY);
      touches.set(t.identifier, { sx: x, sy: y, x, y, t: now, moved: false, csx: t.clientX, csy: t.clientY, cs: [[t.clientX, t.clientY, now]] });
      input.mouse.x = x; input.mouse.y = y; // hover position for UI highlight
    }
  }, opts);
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const st = input.stick, now = evNow(e);
    for (const t of e.changedTouches) {
      const rec = touches.get(t.identifier); if (!rec) continue;
      const x = lx(t.clientX), y = lx(t.clientY);
      rec.x = x; rec.y = y;
      sample(rec, t, now);
      if (!rec.moved && Math.hypot(x - rec.sx, y - rec.sy) > TAP_MAX_MOVE) {
        rec.moved = true;
        // the first moving finger drives the joystick; others can only flick
        if (!st.active) { st.active = true; st.id = t.identifier; st.ox = rec.sx; st.oy = rec.sy; }
      }
      if (st.active && st.id === t.identifier) {
        st.x = x; st.y = y;
        // floating base follows the thumb if dragged far past the radius
        const dx = x - st.ox, dy = y - st.oy, d = Math.hypot(dx, dy), max = st.radius * 1.6;
        if (d > max) { st.ox = x - (dx / d) * max; st.oy = y - (dy / d) * max; }
      }
    }
  }, opts);
  const end = (e) => {
    e.preventDefault();
    const st = input.stick, now = evNow(e);
    for (const t of e.changedTouches) {
      const rec = touches.get(t.identifier); touches.delete(t.identifier);
      const isStick = st.active && st.id === t.identifier;
      if (isStick) { st.active = false; st.id = null; }
      if (!rec) continue;
      if (e.type === 'touchend') {
        const f = classifyFlick(rec, t.clientX, t.clientY, now);
        if (f) {
          const sw = { dx: f.dx, dy: f.dy, sx: lx(f.fx), sy: lx(f.fy), ex: lx(t.clientX), ey: lx(t.clientY), t: now };
          input.swipes.push(sw); input.lastSwipe = sw;
          continue;
        }
      }
      if (!isStick && !rec.moved && now - rec.t < TAP_WINDOW && e.type === 'touchend') {
        input.mouse.x = lx(t.clientX); input.mouse.y = lx(t.clientY);
        input.mouse.clicked = true; input.mouse.touch = true; // a tap acts like a click (UI only)
      }
    }
  };
  canvas.addEventListener('touchend', end, opts);
  canvas.addEventListener('touchcancel', end, opts);
}

/** Draw the floating joystick (screen space). */
export function drawStick(ctx) {
  const st = input.stick;
  if (!st.active) return;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#e6dcff'; ctx.lineWidth = 2;
  ctx.fillStyle = 'rgba(203,184,240,0.12)';
  ctx.beginPath(); ctx.arc(st.ox, st.oy, st.radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), m = Math.min(d, st.radius);
  const kx = d > 0 ? st.ox + (dx / d) * m : st.ox, ky = d > 0 ? st.oy + (dy / d) * m : st.oy;
  ctx.globalAlpha = 0.75; ctx.fillStyle = '#fbf7ff';
  ctx.beginPath(); ctx.arc(kx, ky, 22, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
