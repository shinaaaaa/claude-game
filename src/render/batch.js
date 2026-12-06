// 即時モードのスプライト束：毎フレーム begin() → put(...) → end()。
// 中身は ParticleContainer（アトラスのページごとに 1 つ、1 回の描画命令）。粒は使い回す。
import * as PIXI from '../../vendor/pixi.min.mjs';

const DYN = { position: true, rotation: true, vertex: true, uvs: true, color: true };

/** 0xRRGGBB → 粒の色（BGR + alpha<<24） */
export function packColor(rgb, alpha) {
  const bgr = ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);
  const a = alpha <= 0 ? 0 : alpha >= 1 ? 255 : (alpha * 255) | 0;
  return bgr + (a << 24);
}

export class SpriteBatch {
  /**
   * @param {PIXI.Container} parent 追加先
   * @param {string} blend 'normal' | 'add' | 'erase' ...
   */
  constructor(parent, blend = 'normal', label = 'batch') {
    this.parent = parent;
    this.blend = blend;
    this.label = label;
    this.root = new PIXI.Container({ label });
    parent.addChild(this.root);
    this.pcs = [];   // page index → {pc, list, n}
    this.count = 0;
  }

  _pc(page) {
    let e = this.pcs[page];
    if (!e) {
      const pc = new PIXI.ParticleContainer({ dynamicProperties: DYN, roundPixels: false });
      pc.blendMode = this.blend;
      pc.label = this.label + '#' + page;
      // ページ順に並べる（後から増えたページは上）
      this.root.addChild(pc);
      e = this.pcs[page] = { pc, list: pc.particleChildren, n: 0, pool: [] };
    }
    return e;
  }

  begin() {
    for (const e of this.pcs) if (e) e.n = 0;
    this.count = 0;
  }

  /**
   * テクスチャ tex を (x, y) に。sx, sy は拡大率（テクスチャの論理サイズに対して）、rot はラジアン。
   * color は packColor() 済みの値（既定 白・不透明）。錨はテクスチャの defaultAnchor。
   */
  put(tex, x, y, sx = 1, sy = sx, rot = 0, color = -1) {
    const e = this._pc(tex.page || 0);
    let p = e.pool[e.n];
    if (!p) { p = { texture: tex, x: 0, y: 0, scaleX: 1, scaleY: 1, anchorX: 0.5, anchorY: 0.5, rotation: 0, color: -1 }; e.pool[e.n] = p; }
    p.texture = tex;
    p.x = x; p.y = y; p.scaleX = sx; p.scaleY = sy; p.rotation = rot;
    p.anchorX = tex.ax ?? 0.5; p.anchorY = tex.ay ?? 0.5;
    p.color = color;
    e.n++;
    this.count++;
    return p;
  }

  /** 錨を明示して置く（線分など） */
  putA(tex, x, y, ax, ay, sx, sy, rot, color) {
    const p = this.put(tex, x, y, sx, sy, rot, color);
    p.anchorX = ax; p.anchorY = ay;
    return p;
  }

  end() {
    for (const e of this.pcs) {
      if (!e) continue;
      const L = e.list;
      if (L.length !== e.n || e.n) {
        L.length = e.n;
        for (let i = 0; i < e.n; i++) L[i] = e.pool[i];
        e.pc.update();
      }
      e.pc.visible = e.n > 0;
      if (e.n && !e.pc.texture) e.pc.texture = e.pool[0].texture;
    }
  }

  set visible(v) { this.root.visible = v; }
}
