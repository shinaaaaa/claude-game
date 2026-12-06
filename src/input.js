// Keyboard / mouse / touch state. `pressed` holds keys pressed since last endFrame().
// Coordinates are in logical canvas px (client px divided by the game's view scale).
//
// Touch scheme (phones, portrait friendly):
//  - Drag anywhere  -> floating virtual joystick (move; time flows)
//  - Quick tap      -> acts as a mouse click at that point (dash toward it / pick a card)
//  Multi-touch works: one thumb on the joystick, the other taps.
const STICK_RADIUS = 56;
const TAP_MAX_MOVE = 14;
const TAP_MAX_TIME = 260; // ms

export const input = {
  keys: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, down: false, clicked: false },
  stick: { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, radius: STICK_RADIUS },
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
  endFrame() { this.pressed.clear(); this.mouse.clicked = false; },
  /**
   * The newest finger that is still down and would become a tap (dash) if released now.
   * -> {x, y, age (sec), life (0..1 of the tap window left)} in logical screen px, or null.
   */
  pendingTap() {
    const now = performance.now(), st = this.stick;
    let best = null;
    for (const [id, r] of touches) {
      if (r.moved || (st.active && st.id === id)) continue;
      const age = now - r.t;
      if (age >= TAP_WINDOW) continue;
      if (!best || r.t > best.t) best = r;
    }
    if (!best) return null;
    const age = now - best.t;
    return { x: best.x, y: best.y, age: age / 1000, life: 1 - age / TAP_WINDOW };
  },
};
// id -> {sx, sy, x, y, t, moved}; module level so pendingTap() can read it
const touches = new Map();
const TAP_WINDOW = TAP_MAX_TIME * 3; // ms: a release later than this is not a tap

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
    input.mouse.down = true; input.mouse.clicked = true; gesture();
  });
  window.addEventListener('mouseup', () => { input.mouse.down = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- touch ----
  const opts = { passive: false };
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault(); input.usingTouch = true; gesture();
    for (const t of e.changedTouches) {
      const x = lx(t.clientX), y = lx(t.clientY);
      touches.set(t.identifier, { sx: x, sy: y, x, y, t: performance.now(), moved: false });
      input.mouse.x = x; input.mouse.y = y; // hover position for UI highlight
    }
  }, opts);
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const st = input.stick;
    for (const t of e.changedTouches) {
      const rec = touches.get(t.identifier); if (!rec) continue;
      const x = lx(t.clientX), y = lx(t.clientY);
      rec.x = x; rec.y = y;
      if (!rec.moved && Math.hypot(x - rec.sx, y - rec.sy) > TAP_MAX_MOVE && !st.active) {
        rec.moved = true;
        st.active = true; st.id = t.identifier; st.ox = rec.sx; st.oy = rec.sy;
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
    const st = input.stick;
    for (const t of e.changedTouches) {
      const rec = touches.get(t.identifier); touches.delete(t.identifier);
      if (st.active && st.id === t.identifier) { st.active = false; st.id = null; continue; }
      if (rec && !rec.moved && performance.now() - rec.t < TAP_WINDOW) {
        input.mouse.x = lx(t.clientX); input.mouse.y = lx(t.clientY);
        input.mouse.clicked = true; // a tap acts like a click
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
