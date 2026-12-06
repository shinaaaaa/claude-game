// 暗闇の上に描く「読めなければならないもの」（ワールド座標）：
// 悪夢のテレグラフ → 危険の縁取り（＋被弾の閃き）→ 大きい悪夢の輪・ボスの縁 → 敵弾 → 突進の届く範囲とチャージ（ネムの足元）。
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
    this.bullets = new SpriteBatch(layer, 'normal', 'enemyBullets');
    this.player = new GfxCtx(new PIXI.Graphics({ label: 'dashReach' }));
    layer.addChild(this.player.g);
    this._put = this._put.bind(this);
  }

  _put(e, kind, alpha, pose) {
    const tex = this.T.rim(e.type, e.r, kind);
    if (!tex) return;
    const flip = (e.type === 'sheep' || e.type === 'lamb') && e.face === -1 ? -1 : 1;
    this.rims.put(tex, pose.x, pose.y, flip, 1, pose.rot, alpha >= 1 ? -1 : packColor(0xffffff, alpha));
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
    const B = this.bullets;
    B.begin();
    const c = game.camera, hw = game.width / 2 + 40, hh = game.height / 2 + 40;
    for (const b of game.enemyBullets) {
      if (b.dead) continue;
      if (Math.abs(b.x - c.x) > hw || Math.abs(b.y - c.y) > hh) continue;
      B.put(T.bullet(b.r || 7), b.x, b.y, 1, 1, Math.atan2(b.vy, b.vx));
    }
    B.end();
    this.player.reset();
    drawPlayerOverlay(this.player, game);
  }
}
