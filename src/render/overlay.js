// 暗闇の上に描く「読めなければならないもの」（ワールド座標）：
// 悪夢のテレグラフ → 危険の縁取り（＋被弾の閃き）→ 大きい悪夢の輪・ボスの縁 → 突進の届く範囲とチャージ（ネムの足元）→ 敵弾。
// 敵弾はワールドのいちばん上：暗い後光（下の明るい演出を沈める）→ とげとげの紅の体 → 脈打つ紅の輪。ネムの近くでも薄くしない。
import * as PIXI from '../../vendor/pixi.min.mjs';
import { SpriteBatch } from './batch.js';
import { GfxCtx } from './gfx.js';
import { drawTelegraphs, forEachThreatRim, drawEliteHalos, drawBossRim } from '../enemies.js';
import { drawPlayerOverlay } from '../player.js';
import { packColor } from './batch.js';

export class ThreatOverlayView {
  constructor(T, layer) {
    this.T = T;
    this.tele = new GfxCtx(new PIXI.Graphics({ label: 'telegraphs' }));
    layer.addChild(this.tele.g);
    this.rims = new SpriteBatch(layer, 'normal', 'threatRims');
    this.halos = new GfxCtx(new PIXI.Graphics({ label: 'eliteHalos' }));
    layer.addChild(this.halos.g);
    this.player = new GfxCtx(new PIXI.Graphics({ label: 'dashReach' }));
    layer.addChild(this.player.g);
    this.bullets = new SpriteBatch(layer, 'normal', 'enemyBullets');
    this._put = this._put.bind(this);
  }

  _put(e, kind, alpha, pose) {
    const tex = this.T.rim(e.type, e.rbase ?? e.r, kind);
    if (!tex) return;
    const k = e.scale || 1;
    const flip = (e.type === 'sheep' || e.type === 'lamb') && e.face === -1 ? -1 : 1;
    this.rims.put(tex, pose.x, pose.y, flip * k, k, pose.rot, alpha >= 1 ? -1 : packColor(0xffffff, alpha));
  }

  sync(game) {
    const T = this.T;
    this.tele.reset();
    drawTelegraphs(this.tele, game);
    this.rims.begin();
    const { boss, halo } = forEachThreatRim(game, this._put);
    this.rims.end();
    this.halos.reset();
    drawEliteHalos(this.halos, game, halo);
    drawBossRim(this.halos, game, boss);
    this.player.reset();
    drawPlayerOverlay(this.player, game);
    this._bullets(game);
  }

  _bullets(game) {
    const T = this.T, B = this.bullets;
    B.begin();
    const list = game.enemyBullets;
    if (!list.length) { B.end(); return; }
    const c = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
    const vis = this._vis || (this._vis = []);
    vis.length = 0;
    for (const b of list) {
      if (b.dead) continue;
      if (Math.abs(b.x - c.x) > hw || Math.abs(b.y - c.y) > hh) continue;
      vis.push(b);
    }
    const t = game.realTime || 0;
    // 1) 暗い後光（すべての弾の体より下）
    const cHalo = packColor(0xffffff, 0.62);
    for (const b of vis) {
      const s = ((b.r || 7) * 2.5) / 32;
      B.put(T.dangerHalo, b.x, b.y, s, s, 0, cHalo);
    }
    // 2) 体（進行方向に尾）
    for (const b of vis) B.put(T.bullet(b.r || 7), b.x, b.y, 1, 1, Math.atan2(b.vy, b.vx));
    // 3) 脈打つ輪：内から外へ広がって消える（弾ごとに位相をずらす）
    for (let i = 0; i < vis.length; i++) {
      const b = vis[i], r = b.r || 7;
      const ph = (t * 1.6 + i * 0.37) % 1;
      const s = (r * (1.25 + 0.7 * ph)) / 28;
      B.put(T.dangerPing, b.x, b.y, s, s, 0, packColor(0xffffff, 0.85 * (1 - ph) * (1 - ph)));
    }
    B.end();
  }
}
