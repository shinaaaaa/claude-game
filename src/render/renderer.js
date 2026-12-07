// WebGL 描画層（PixiJS 8）。ゲームの状態を毎フレーム読み、焼き込んだスプライトと GPU のベクターで描く。
// HUD とメニュー（ui.js）はこの上の透明な Canvas 2D に描く（game.js）。
//
// 描画順（下から）：
//   空のグラデ（画面） → [ワールド] 星雲・遠景の星・月 → 夢の地面 → 地面のきらめき → 星のかけら（XP）→ 悪夢（＋ボス）
//   → 星のかけら弾 → ネムの足元の光・残像・爆発の輪・流れ星 → ネム → モフ → 演出（星の帯・衝撃波・花びら・星屑・浮き文字）
//   → [画面] 光と闇（暗闇・星明かり・光・闇の中の目） → [ワールド] 危険の層（テレグラフ・縁取り・敵弾）と突進の届く範囲
//   → [画面] 時間停止の z と光の粒 → HUD（hud.js）
import * as PIXI from '../../vendor/pixi.min.mjs';
import { Textures, bakeScale } from './textures.js';
import { WorldBackground } from './world.js';
import { EnemyView, PickupView, ShardView, NemuView, PlayerFxView, OrbitalView, vectorNemuSet } from './entities.js';
import { FxWorldView, LightingView, ScreenFxView } from './fxview.js';
import { ThreatOverlayView } from './overlay.js';
import { HudView } from './hud.js';

export const MAX_RESOLUTION = 3;

/** 2D オーバーレイが画面全体を描く状態（ワールドは描かない） */
const FULLSCREEN_MENUS = new Set(['title', 'gallery', 'map', 'shop', 'rest', 'event']);

export class Renderer {
  /** WebGL（使えなければ Pixi の Canvas）で初期化する。canvas = 下に敷く描画用キャンバス */
  static async create(canvas, game) {
    const r = new Renderer();
    await r.init(canvas, game);
    return r;
  }

  async init(canvas, game) {
    const q = new URLSearchParams(location.search);
    const pref = q.get('renderer') === 'canvas' ? 'canvas' : ['webgl', 'canvas'];
    this.resolution = Math.min(window.devicePixelRatio || 1, MAX_RESOLUTION);
    this.app = new PIXI.Application();
    await this.app.init({
      canvas, preference: pref, antialias: q.get('aa') ? q.get('aa') === '1' : true, autoDensity: false, autoStart: false, sharedTicker: false,
      resolution: this.resolution, width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight),
      background: '#05060a', backgroundAlpha: 1, powerPreference: 'high-performance', hello: false,
    });
    this.app.ticker?.stop();
    this.renderer = this.app.renderer;
    this.type = this.renderer.name; // 'webgl' | 'canvas'
    const viewScale = Math.min(1, Math.min(window.innerWidth, window.innerHeight) / 540);
    this.T = new Textures(bakeScale(this.resolution, viewScale));

    // ---- 層 ----
    const stage = this.app.stage;
    this.root = new PIXI.Container({ label: 'root' });       // 論理 px（× viewScale）
    stage.addChild(this.root);
    const layer = (parent, label) => { const c = new PIXI.Container({ label }); parent.addChild(c); return c; };
    this.sky = layer(this.root, 'sky');                        // 画面座標
    this.world = layer(this.root, 'world');                    // カメラ
    this.layers = {
      background: layer(this.world, 'background'),
      pickups: layer(this.world, 'pickups'),
      enemies: layer(this.world, 'enemies'),
      projectiles: layer(this.world, 'projectiles'),
      player: layer(this.world, 'player'),
      fxUnder: layer(this.world, 'fxUnder'),
    };
    this.lighting = layer(this.root, 'lighting');              // 画面座標
    this.overWorld = layer(this.root, 'worldOverlays');        // カメラ（暗闇の上）
    this.screen = layer(this.root, 'screenFx');                // 画面座標
    this.hudLayer = layer(this.root, 'hud');                   // 画面座標：HUD（src/render/hud.js）

    const T = this.T, L = this.layers;
    this.bg = new WorldBackground(T, this.sky, L.background);
    this.pickups = new PickupView(T, L.pickups);
    this.enemies = new EnemyView(T, L.enemies);
    this.shards = new ShardView(T, L.projectiles);
    this.playerFx = new PlayerFxView(T, L.player);
    this.nemu = new NemuView(T, L.player);
    this.orbitals = new OrbitalView(T, L.player);
    this.fxWorld = new FxWorldView(T, L.fxUnder, this.resolution * viewScale * 1.5);
    this.light = new LightingView(T, this.renderer, this.lighting, this.world);
    this.threats = new ThreatOverlayView(T, this.overWorld);
    this.screenFx = new ScreenFxView(T, this.screen);
    this.hud = new HudView(this, this.hudLayer);

    await this.loadNemu();
    this.resize(game);
  }

  /** ネムのちびスプライト（assets/nemu/manifest.json の sprites）を読み、衣装として付ける */
  async loadNemu() {
    try {
      const base = new URL('../../assets/nemu/', import.meta.url);
      const man = await (await fetch(new URL('manifest.json', base))).json();
      const set = {};
      for (const [name, e] of Object.entries(man.sprites || {})) {
        set[name] = await PIXI.Assets.load(new URL(e.file, base).href);
        set[name].source.scaleMode = 'linear';
        set.footY ??= e.footY ?? 0.98;
        set.scale ??= e.scale ?? 1;
      }
      if (!set.idle) throw new Error('no idle sprite');
      this.nemu.setOutfit(set);
    } catch (e) {
      console.warn('nemu sprites unavailable, using vector chibi', e);
      this.nemu.setOutfit(vectorNemuSet());
    }
  }

  /** ネムの衣装・アクセサリの差し替え口（今後の着せ替え用） */
  setOutfit(spriteSet) { this.nemu.setOutfit(spriteSet); }
  setAccessory(anchor, texture, opts) { return this.nemu.setAccessory(anchor, texture, opts); }

  resize(game) {
    const iw = Math.max(1, window.innerWidth), ih = Math.max(1, window.innerHeight);
    this.renderer.resize(iw, ih, this.resolution);
    this.root.scale.set(game.viewScale || 1);
    this.px = (game.viewScale || 1) * this.resolution; // 論理 1px の実画素
  }

  _snap(v) { return Math.round(v * this.px) / this.px; }

  render(game) {
    const st = game.state;
    const inWorld = !FULLSCREEN_MENUS.has(st);
    if (!inWorld) {
      // タイトル・ギャラリー・ランのマップ／お店／休憩／イベントは上の 2D キャンバスが全面を描く。GPU は休ませる
      if (this._idle) return;
      this._idle = true;
      this.root.visible = false;
      this.renderer.render(this.app.stage);
      return;
    }
    this._idle = false;
    this.root.visible = true;
    const fx = game.fx;
    fx.game = game;
    fx.buildLit(game);
    fx.tickScreen(game);
    const sh = fx.getShakeOffset();
    const ox = this._snap(game.width / 2 - game.camera.x + sh.x), oy = this._snap(game.height / 2 - game.camera.y + sh.y);
    this.world.position.set(ox, oy);
    this.overWorld.position.set(ox, oy);

    this.bg.sync(game, fx);
    this.pickups.sync(game);
    this.enemies.sync(game);
    this.shards.sync(game);
    this.playerFx.sync(game);
    this.nemu.sync(game.player, game);
    this.orbitals.sync(game);
    this.fxWorld.sync(game, fx, this.bg.view);
    this.light.sync(game, fx);
    this.threats.sync(game);
    this.screenFx.sync(game, fx);
    this.hud.sync(game);
    this.renderer.render(this.app.stage);
  }
}
