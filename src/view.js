// 画面の形（縦長・横長）に合わせた範囲の計算。ロジック（weapons / enemies / game）と描画の両方が使う。
// 縦持ち（H > W）のときだけ縦を伸ばす。横長・PC は今までどおりの円。
//
//  - 縦横比 a = clamp(H / W, 1, 2.2)
//  - 突進の届く範囲：楕円。横 250、縦 250 × (1 + 0.3 × (a − 1) / 1.2)（412×915 で約 323）。横長は円 260
//  - 星明かり（視界）：縦 ×1.3
//  - 自動で狙うもの：見えている長方形＋40 の中だけ
//  - カメラ：縦長ではネムが画面の高さ 45% に来る（下は親指で隠れるので、下を広く見せる）
import { clamp } from './util.js';

export const DASH_H_PORTRAIT = 250;   // 縦長での突進の横の届く距離（ながいゆめでも伸びない）
export const TARGET_PAD = 40;         // 自動で狙う範囲：見えている長方形＋この余白
export const CAMERA_Y = 0.45;         // 縦長でネムを置く高さ（画面の高さに対する割合）
export const LIGHT_Y = 1.3;           // 縦長での星明かりの縦の伸び

/** 縦持ちか */
export const isTall = (game) => (game.height || 0) > (game.width || 0) * 1.05;
/** 縦横比（縦長のときだけ 1 より大きい） */
export const aspect = (game) => (isTall(game) ? clamp((game.height || 1) / (game.width || 1), 1, 2.2) : 1);

/** カメラの中心をネムよりどれだけ下に置くか（ネムを画面の高さ CAMERA_Y に置く） */
export const cameraOffsetY = (game) => (isTall(game) ? (game.height || 0) * (0.5 - CAMERA_Y) : 0);

/** 見えている長方形（ワールド座標）。pad で広げる */
export function viewRect(game, pad = 0) {
  const c = game.camera || { x: 0, y: 0 }, hw = (game.width || 1280) / 2 + pad, hh = (game.height || 720) / 2 + pad;
  return { x0: c.x - hw, x1: c.x + hw, y0: c.y - hh, y1: c.y + hh, cx: c.x, cy: c.y, hw, hh };
}
export function inView(game, x, y, pad = 0) {
  const c = game.camera || { x: 0, y: 0 };
  return Math.abs(x - c.x) <= (game.width || 1280) / 2 + pad && Math.abs(y - c.y) <= (game.height || 720) / 2 + pad;
}
/** 自動で狙ってよい場所か（見えている長方形＋TARGET_PAD、悪夢の体の大きさも足す） */
export const targetable = (game, e) => inView(game, e.x, e.y, TARGET_PAD + (e.r || 0) * 0.5);

/** 突進の届く楕円の半径 {rx, ry}（stats.dashRange = 横長の円の半径、dashRangeY = ながいゆめの縦の伸び） */
export function dashRadii(p, game) {
  const s = p.stats || {};
  const base = Math.max(90, s.dashRange ?? 260);
  const up = 1 + (s.dashRangeY || 0);
  if (!game || !isTall(game)) return { rx: base, ry: base * up };
  const a = aspect(game);
  const rx = base * (DASH_H_PORTRAIT / 260);
  return { rx, ry: rx * (1 + 0.3 * (a - 1) / 1.2) * up };
}
/** 向き (nx, ny)（単位ベクトル）へ届く距離 */
export function reachAlong(p, game, nx, ny) {
  const { rx, ry } = dashRadii(p, game);
  return 1 / Math.sqrt((nx / rx) ** 2 + (ny / ry) ** 2);
}

/** 星明かり（視界）の縦の倍率 */
export const lightYK = (game) => (isTall(game) ? LIGHT_Y : 1);

// ---- 片手の UI の置き場所（HUD の描画と入力の当たり判定の両方が使う） ---------------------------
/** セーフエリア（CSS px）。index.html の --sa-* を読む。最低 SAFE_MIN */
export const SAFE_MIN = 12;
let safeCache = null, safeAt = -1;
export function safeArea() {
  const now = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (safeCache && now - safeAt < 1000) return safeCache;
  let t = 0, b = 0, l = 0, r = 0;
  try {
    const cs = getComputedStyle(document.documentElement);
    const v = (k) => parseFloat(cs.getPropertyValue(k)) || 0;
    t = v('--sa-t'); b = v('--sa-b'); l = v('--sa-l'); r = v('--sa-r');
  } catch { /* テスト環境など */ }
  safeCache = { t: Math.max(SAFE_MIN, t), b: Math.max(SAFE_MIN, b), l: Math.max(SAFE_MIN, l), r: Math.max(SAFE_MIN, r) };
  safeAt = now;
  return safeCache;
}
/**
 * 片手の UI の置き場所（論理 px）。dp = CSS px。
 *  - 必殺技ボタン：下の中央。見た目 72dp、当たり 半径 44dp、中心は 下から safe+60dp
 *  - 一時停止：利き手と反対の下すみ。見た目 44dp、当たり 56dp（左ききなら右下）
 *  - 上の帯：HUD（セーフエリアの下から）
 */
export function hudLayout(game) {
  const k = 1 / (game.viewScale || 1), W = game.width || 1280, H = game.height || 720;
  const sa = safeArea();
  const left = (game.save?.settings?.hand || 'right') === 'left';
  const sp = { id: 'special', x: W / 2, y: H - (sa.b + 60) * k, r: 44 * k, vr: 36 * k };
  const px = (sa.l + 12 + 22) * k, pause = { id: 'pause', x: left ? W - px : px, y: H - (sa.b + 12 + 22) * k, r: 28 * k, vr: 22 * k };
  return { k, special: sp, pause, top: sa.t * k, bottom: sa.b * k, left, side: (sa.l + 4) * k };
}
