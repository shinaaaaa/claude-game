// Keyboard / mouse state. `pressed` holds keys pressed since last endFrame().
export const input = {
  keys: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, down: false, clicked: false },
  isDown(...codes) { return codes.some((c) => this.keys.has(c)); },
  wasPressed(...codes) { return codes.some((c) => this.pressed.has(c)); },
  axis() {
    let x = 0, y = 0;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyW', 'ArrowUp')) y -= 1;
    if (this.isDown('KeyS', 'ArrowDown')) y += 1;
    return { x, y };
  },
  endFrame() { this.pressed.clear(); this.mouse.clicked = false; },
};

export function attachInput(canvas, onFirstGesture) {
  let gestured = false;
  const gesture = () => { if (!gestured) { gestured = true; onFirstGesture?.(); } };
  window.addEventListener('keydown', (e) => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!input.keys.has(e.code)) input.pressed.add(e.code);
    input.keys.add(e.code);
    gesture();
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  window.addEventListener('blur', () => input.keys.clear());
  canvas.addEventListener('mousemove', (e) => { input.mouse.x = e.clientX; input.mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', (e) => {
    input.mouse.x = e.clientX; input.mouse.y = e.clientY;
    input.mouse.down = true; input.mouse.clicked = true; gesture();
  });
  window.addEventListener('mouseup', () => { input.mouse.down = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}
