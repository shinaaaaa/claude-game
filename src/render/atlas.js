// 焼き込みアトラス：Canvas 2D で描いた絵を大きなキャンバス（ページ）に詰めて、1 枚の GPU テクスチャにする。
// 同じページのスプライトは 1 回の描画命令（ParticleContainer）でまとめて描ける。
import * as PIXI from '../../vendor/pixi.min.mjs';

const PAGE = 2048;
const PAD = 2; // にじみ防止の余白（画素）

export class Atlas {
  /** @param {number} S 焼き込みの倍率（論理 1px = S 画素） */
  constructor(S, label = 'atlas') {
    this.S = S;
    this.label = label;
    this.pages = [];
    this.map = new Map();
    this._newPage();
  }

  _newPage() {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE; canvas.height = PAGE;
    const ctx = canvas.getContext('2d');
    const source = new PIXI.CanvasSource({ resource: canvas, resolution: this.S, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' });
    const page = { canvas, ctx, source, x: 0, y: 0, rowH: 0, index: this.pages.length, dirty: true, used: 0 };
    this.pages.push(page);
    return page;
  }

  _alloc(pw, ph) {
    let page = this.pages[this.pages.length - 1];
    if (pw > PAGE || ph > PAGE) throw new Error('atlas: too big ' + pw + 'x' + ph);
    if (page.x + pw > PAGE) { page.x = 0; page.y += page.rowH; page.rowH = 0; }
    if (page.y + ph > PAGE) { page = this._newPage(); }
    const r = { page, x: page.x, y: page.y };
    page.x += pw;
    page.rowH = Math.max(page.rowH, ph);
    page.used += pw * ph;
    return r;
  }

  has(key) { return this.map.has(key); }
  get(key) { return this.map.get(key); }

  /**
   * 論理サイズ w×h（原点は ax*w, ay*h）の絵を焼き込む。draw(ctx) は論理座標で、原点 (0,0) が錨。
   * 戻り値の Texture は defaultAnchor = (ax, ay)。
   */
  bake(key, w, h, ax, ay, draw) {
    let t = this.map.get(key);
    if (t) return t;
    const S = this.S;
    const pw = Math.max(1, Math.ceil(w * S)) + PAD * 2, ph = Math.max(1, Math.ceil(h * S)) + PAD * 2;
    const r = this._alloc(pw, ph);
    const g = r.page.ctx;
    g.save();
    g.beginPath(); g.rect(r.x, r.y, pw, ph); g.clip();
    g.setTransform(S, 0, 0, S, r.x + PAD + ax * w * S, r.y + PAD + ay * h * S);
    try { draw(g); } catch (e) { console.warn('bake failed', key, e); }
    g.restore();
    r.page.dirty = true;
    const frame = new PIXI.Rectangle((r.x + PAD) / S, (r.y + PAD) / S, Math.ceil(w * S) / S, Math.ceil(h * S) / S);
    t = new PIXI.Texture({ source: r.page.source, frame, defaultAnchor: { x: ax, y: ay } });
    t.page = r.page.index;
    t.ax = ax; t.ay = ay;
    this.map.set(key, t);
    return t;
  }

  /** 焼き込んだページを GPU へ送る（変わったページだけ） */
  flush() {
    for (const p of this.pages) if (p.dirty) { p.dirty = false; p.source.update(); }
  }

  stats() { return this.pages.map((p) => ({ used: +(p.used / (PAGE * PAGE)).toFixed(2) })); }
}
