// Canvas 2D 互換の小さなアダプタ：既存の「ctx に描く」関数（テレグラフ、突進の届く範囲、ボスの顔など、
// 毎フレーム形が変わるベクター）を、そのまま PIXI.Graphics（GPU のベクター）に描かせる。
// 対応：パス（moveTo/lineTo/arc/ellipse/quadratic/bezier/rect/closePath）、fill/stroke/fillRect/strokeRect、
// 色は '#rgb' '#rrggbb' 'rgb()' 'rgba()'、globalAlpha、lineWidth/lineCap/lineJoin、setLineDash/lineDashOffset、
// save/restore/translate/rotate/scale/setTransform/getTransform、clip（凸でない形でも、その後の fillRect だけを切り抜く）。
// 非対応（無視）：グラデーション、globalCompositeOperation、文字。
import * as PIXI from '../../vendor/pixi.min.mjs';

const TAU = Math.PI * 2;
const colorCache = new Map();

/** CSS 色 → {c: 0xRRGGBB, a: 0..1} */
export function parseColor(s) {
  if (typeof s !== 'string') return { c: 0xffffff, a: 1 };
  let v = colorCache.get(s);
  if (v) return v;
  v = { c: 0xffffff, a: 1 };
  const t = s.trim();
  if (t[0] === '#') {
    let h = t.slice(1);
    if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join('');
    v.c = parseInt(h.slice(0, 6), 16) || 0;
    if (h.length === 8) v.a = parseInt(h.slice(6, 8), 16) / 255;
  } else {
    const m = t.match(/rgba?\(([^)]+)\)/i);
    if (m) {
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      v.c = ((p[0] & 255) << 16) | ((p[1] & 255) << 8) | (p[2] & 255);
      if (p.length > 3) v.a = Math.max(0, Math.min(1, p[3]));
    } else if (t === 'white') v.c = 0xffffff;
    else if (t === 'black') v.c = 0;
  }
  if (colorCache.size > 4000) colorCache.clear();
  colorCache.set(s, v);
  return v;
}

/** Sutherland–Hodgman: subject（任意の多角形）を凸多角形 clip で切り抜く。点は [x0,y0,x1,y1,...] */
function clipPoly(subject, clip) {
  let out = subject;
  const n = clip.length / 2;
  // clip の向き（符号付き面積）
  let area = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += clip[i * 2] * clip[j * 2 + 1] - clip[j * 2] * clip[i * 2 + 1]; }
  const sgn = area >= 0 ? 1 : -1;
  for (let i = 0; i < n && out.length >= 6; i++) {
    const ax = clip[i * 2], ay = clip[i * 2 + 1], bx = clip[((i + 1) % n) * 2], by = clip[((i + 1) % n) * 2 + 1];
    const inside = (x, y) => sgn * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) >= 0;
    const inp = out; out = [];
    const m = inp.length / 2;
    for (let k = 0; k < m; k++) {
      const px = inp[k * 2], py = inp[k * 2 + 1];
      const qx = inp[((k + 1) % m) * 2], qy = inp[((k + 1) % m) * 2 + 1];
      const pin = inside(px, py), qin = inside(qx, qy);
      if (pin) out.push(px, py);
      if (pin !== qin) {
        const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
        const d2 = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
        const t = d1 / (d1 - d2);
        out.push(px + (qx - px) * t, py + (qy - py) * t);
      }
    }
  }
  return out;
}

export class GfxCtx {
  /** @param {PIXI.Graphics} g */
  constructor(g) {
    this.g = g || new PIXI.Graphics();
    this._stack = [];
    this._subs = [];     // [{pts: [], closed}]
    this._cur = null;
    this.reset();
  }

  /** 毎フレームの最初に呼ぶ（Graphics を空にして状態を初期化） */
  reset() {
    this.g.clear();
    this._stack.length = 0;
    this._subs.length = 0;
    this._cur = null;
    this.m = [1, 0, 0, 1, 0, 0];
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.lineCap = 'butt';
    this.lineJoin = 'miter';
    this.globalAlpha = 1;
    this.globalCompositeOperation = 'source-over';
    this.lineDashOffset = 0;
    this._dash = null;
    this._clip = null;
    this.font = '10px sans-serif';
    this.textAlign = 'start';
    this.textBaseline = 'alphabetic';
    this.filter = 'none';
    this.shadowBlur = 0;
    this.shadowColor = 'transparent';
  }

  // ---- state ----------------------------------------------------------------
  save() {
    this._stack.push({ m: this.m.slice(), fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth,
      lineCap: this.lineCap, lineJoin: this.lineJoin, globalAlpha: this.globalAlpha, dash: this._dash, dashOff: this.lineDashOffset, clip: this._clip });
  }
  restore() {
    const s = this._stack.pop();
    if (!s) return;
    this.m = s.m; this.fillStyle = s.fillStyle; this.strokeStyle = s.strokeStyle; this.lineWidth = s.lineWidth;
    this.lineCap = s.lineCap; this.lineJoin = s.lineJoin; this.globalAlpha = s.globalAlpha; this._dash = s.dash;
    this.lineDashOffset = s.dashOff; this._clip = s.clip;
  }
  setLineDash(a) { this._dash = a && a.length ? a.slice() : null; }
  getLineDash() { return this._dash ? this._dash.slice() : []; }
  translate(x, y) { const m = this.m; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }
  rotate(r) {
    const m = this.m, c = Math.cos(r), s = Math.sin(r);
    const a = m[0] * c + m[2] * s, b = m[1] * c + m[3] * s;
    m[2] = m[0] * -s + m[2] * c; m[3] = m[1] * -s + m[3] * c; m[0] = a; m[1] = b;
  }
  scale(x, y) { const m = this.m; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; }
  setTransform(a, b, c, d, e, f) {
    if (typeof a === 'object' && a) { this.m = [a.a, a.b, a.c, a.d, a.e, a.f]; return; }
    this.m = [a ?? 1, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0];
  }
  resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const m = this.m; return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }; }
  /** 線幅に掛かる変換の倍率 */
  _ls() { const m = this.m; return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; }

  // ---- path -----------------------------------------------------------------
  beginPath() { this._subs.length = 0; this._cur = null; }
  _pt(x, y) {
    const m = this.m;
    if (!this._cur) { this._cur = { pts: [], closed: false }; this._subs.push(this._cur); }
    this._cur.pts.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
  }
  moveTo(x, y) { this._cur = { pts: [], closed: false }; this._subs.push(this._cur); this._pt(x, y); }
  lineTo(x, y) { this._pt(x, y); }
  closePath() {
    if (!this._cur) return;
    this._cur.closed = true;
    const p = this._cur.pts;
    // canvas: 閉じた後の次の描画はサブパスの始点から
    this._cur = { pts: p.length >= 2 ? [p[0], p[1]] : [], closed: false };
    this._subs.push(this._cur);
  }
  _segs(r) { return Math.max(6, Math.min(72, Math.ceil(Math.sqrt(Math.abs(r) * this._ls()) * 3.2))); }
  arc(x, y, r, a0, a1, ccw = false) { this.ellipse(x, y, r, r, 0, a0, a1, ccw); }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) {
    let d = a1 - a0;
    if (!ccw) { if (d >= TAU) d = TAU; else { d %= TAU; if (d < 0) d += TAU; } }
    else { if (-d >= TAU) d = -TAU; else { d %= TAU; if (d > 0) d -= TAU; } }
    if (a1 - a0 === 0) d = 0;
    const n = Math.max(1, Math.ceil(this._segs(Math.max(rx, ry)) * Math.abs(d) / TAU));
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let i = 0; i <= n; i++) {
      const a = a0 + d * (i / n);
      const ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      this._pt(x + ex * c - ey * s, y + ex * s + ey * c);
    }
  }
  _last() {
    const p = this._cur && this._cur.pts;
    if (!p || p.length < 2) return null;
    // 逆変換は高いので、曲線は変換後の座標で補間する（アフィンなので同じ結果）
    return [p[p.length - 2], p[p.length - 1]];
  }
  _ptW(x, y) { this._cur.pts.push(x, y); }
  _tw(x, y) { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  quadraticCurveTo(cx, cy, x, y) {
    const L = this._last();
    if (!L) { this.moveTo(cx, cy); }
    const P0 = this._last(), P1 = this._tw(cx, cy), P2 = this._tw(x, y);
    const n = 10;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      this._ptW(u * u * P0[0] + 2 * u * t * P1[0] + t * t * P2[0], u * u * P0[1] + 2 * u * t * P1[1] + t * t * P2[1]);
    }
  }
  bezierCurveTo(c1x, c1y, c2x, c2y, x, y) {
    if (!this._last()) this.moveTo(c1x, c1y);
    const P0 = this._last(), P1 = this._tw(c1x, c1y), P2 = this._tw(c2x, c2y), P3 = this._tw(x, y);
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      this._ptW(a * P0[0] + b * P1[0] + c * P2[0] + d * P3[0], a * P0[1] + b * P1[1] + c * P2[1] + d * P3[1]);
    }
  }
  rect(x, y, w, h) {
    this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath();
  }
  roundRect(x, y, w, h, r = 0) {
    r = Math.min(Math.abs(typeof r === 'number' ? r : r?.[0] ?? 0), Math.abs(w) / 2, Math.abs(h) / 2);
    if (r <= 0) return this.rect(x, y, w, h);
    this.moveTo(x + r, y);
    this.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    this.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    this.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    this.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    this.closePath();
  }

  // ---- drawing --------------------------------------------------------------
  _emit(subs, forFill) {
    const g = this.g;
    let any = false;
    for (const s of subs) {
      const p = s.pts;
      if (p.length < (forFill ? 6 : 4)) continue;
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      if (s.closed) g.closePath();
      any = true;
    }
    return any;
  }
  fill() {
    const st = parseColor(this.fillStyle);
    const a = st.a * this.globalAlpha;
    if (a <= 0.002) return;
    if (this._clip) {
      // クリップ中：今のパスの各サブパスを凸のクリップで切り抜く
      for (const s of this._subs) {
        const pts = clipPoly(s.pts, this._clip);
        if (pts.length >= 6) this.g.poly(pts, true).fill({ color: st.c, alpha: a });
      }
      return;
    }
    if (this._emit(this._subs, true)) this.g.fill({ color: st.c, alpha: a });
  }
  stroke() {
    const st = parseColor(this.strokeStyle);
    const a = st.a * this.globalAlpha;
    if (a <= 0.002 || this.lineWidth <= 0) return;
    const subs = this._dash ? this._dashed(this._subs) : this._subs;
    if (this._emit(subs, false)) {
      this.g.stroke({ width: this.lineWidth * this._ls(), color: st.c, alpha: a, cap: this.lineCap, join: this.lineJoin === 'miter' ? 'miter' : this.lineJoin });
    }
  }
  fillRect(x, y, w, h) {
    const st = parseColor(this.fillStyle);
    const a = st.a * this.globalAlpha;
    if (a <= 0.002) return;
    const m = this.m;
    const pts = [];
    for (const [px, py] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) pts.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]);
    if (this._clip) {
      // 凸の矩形で、凸とは限らないクリップ形を切り抜く（交わりは同じ）
      const out = clipPoly(this._clip, pts);
      if (out.length >= 6) this.g.poly(out, true).fill({ color: st.c, alpha: a });
      return;
    }
    this.g.poly(pts, true).fill({ color: st.c, alpha: a });
  }
  strokeRect(x, y, w, h) {
    const saved = this._subs, cur = this._cur;
    this._subs = []; this._cur = null;
    this.rect(x, y, w, h); this.stroke();
    this._subs = saved; this._cur = cur;
  }
  clearRect() { /* 無し（毎フレーム reset で空になる） */ }
  clip() {
    // 最初のサブパス（変換後）を覚える。以降の fillRect / fill はこれで切り抜く
    const s = this._subs.find((q) => q.pts.length >= 6);
    this._clip = s ? s.pts.slice() : null;
  }
  fillText() {}
  strokeText() {}
  measureText(t) { return { width: String(t).length * 8 }; }
  drawImage() {}
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }

  /** 破線：各サブパスの折れ線を dash パターンで切る */
  _dashed(subs) {
    const pat = this._dash;
    const total = pat.reduce((a, b) => a + b, 0) * (pat.length % 2 ? 2 : 1);
    if (!(total > 0)) return subs;
    const full = pat.length % 2 ? pat.concat(pat) : pat;
    const ls = this._ls();
    const out = [];
    for (const s of subs) {
      const p = s.pts.slice();
      if (s.closed && p.length >= 4) p.push(p[0], p[1]);
      if (p.length < 4) continue;
      // offset：パターン上の開始位置
      let off = ((this.lineDashOffset * ls) % (total * ls) + total * ls) % (total * ls);
      let idx = 0, rem = full[0] * ls;
      while (off > 0) {
        if (off >= rem) { off -= rem; idx = (idx + 1) % full.length; rem = full[idx] * ls; } else { rem -= off; off = 0; }
      }
      let on = idx % 2 === 0;
      let cur = on ? { pts: [p[0], p[1]], closed: false } : null;
      for (let i = 2; i < p.length; i += 2) {
        let x0 = p[i - 2], y0 = p[i - 1];
        const x1 = p[i], y1 = p[i + 1];
        let segLen = Math.hypot(x1 - x0, y1 - y0);
        while (segLen > 0) {
          const step = Math.min(rem, segLen);
          const t = step / segLen;
          const nx = x0 + (x1 - x0) * t, ny = y0 + (y1 - y0) * t;
          if (on) cur.pts.push(nx, ny);
          rem -= step; segLen -= step; x0 = nx; y0 = ny;
          if (rem <= 1e-6) {
            if (on && cur.pts.length >= 4) out.push(cur);
            idx = (idx + 1) % full.length; rem = full[idx] * ls; on = !on;
            cur = on ? { pts: [x0, y0], closed: false } : null;
          }
        }
      }
      if (on && cur && cur.pts.length >= 4) out.push(cur);
    }
    return out;
  }
}
