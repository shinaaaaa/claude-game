# 灯刃 -TOMOSHIBA-  設計書

## コンセプト（プレイヤーの「癖」= 時間が止まる剣戦 × 光の精霊の無双＋壊れビルド）
- 闇の世界。プレイヤーは灯火の精霊。**光の半径 = HP**。被弾で光が縮み視界も狭まる。光が消えたら終わり。
- **時間は自分が動いている間だけ流れる。** 静止中はほぼ停止（timeScale 0.04）。歩くと流れ、ダッシュ中は等速。
  → 止まった世界で敵配置を読み、「どこを斬り抜けるか」を詰将棋的に考えるのが核。
- **斬り抜け（ダッシュ斬り）**: クリック（または Space）でマウス方向へ一瞬で突進し、経路上の敵すべてを斬る。チャージ制（初期3、時間経過で回復）。
- **連鎖**: 斬った/倒した敵から光の破片が飛ぶ、倒すと爆ぜる、爆発で回復…などアップグレードが互いに連鎖し、ビルド次第で画面全体が一太刀で消し飛ぶ「壊れ」を目指す。
- **コンボ**: 撃破が途切れないとコンボ倍率（ダメージ/XP）。大コンボを決めると**スローモーション + 画面が光の粒になって散る**演出。
- 敵（影の魔物）は光の中でしか見えない。光の外では目だけ光る。
- 世界時間 5 分でボス「常夜の姫・宵（よい）」出現。倒せば勝利。

## キャラクター（**可愛い女の子は必須**）
- **主人公: 灯（ともり）** — 灯火の精霊の少女。小柄、白〜淡金の長い髪（毛先が光の粒に溶ける）、巫女風の白衣＋緋袴、髪に小さな提灯の髪飾り、光る刀「灯刃」を持つ。明るく少し生意気、でも健気。一人称「わたし」。
  - ゲーム内はちびキャラ（等身 2〜2.5、高さ ~44px）を Canvas で描画。待機（呼吸・髪揺れ・まばたき）、移動（ボブ・髪たなびき・向き反転）、斬り抜け（前傾＋刀を振り抜く）、被弾（><顔）、低光量（不安顔）。
  - UI 用の大きな立ち絵/バストアップ（タイトル、レベルアップのカットイン、ゲームオーバー、勝利）を表情差分つきで。
  - セリフ（短い吹き出し）: 開始、レベルアップ、大コンボ、被弾、光が少ない、ボス出現、勝利、敗北。
- **ボス: 宵（よい）** — 常夜の姫。灯と対になる闇の少女。黒髪、黒と紫の十二単風、冷たい月色の瞳、影の扇。ボス戦は宵本人＋影の眷属。台詞あり（登場・フェーズ移行・撃破）。
- 描画は全て `src/characters.js`（キャラクターアーティスト担当）。画像ファイルは使わず Canvas パスで描く（オフスクリーンにキャッシュ可）。

## 操作
- WASD / 矢印: 移動（時間が流れる）
- マウス: 照準。**左クリック / Space: 斬り抜け**（マウス位置へ。最大距離あり）
- 1/2/3 またはクリック: レベルアップ選択
- P / Esc: ポーズ、M: ミュート
- Enter / クリック: スタート、リトライ

## 技術
- 依存なしの素の JavaScript（ES Modules）+ Canvas 2D。ビルド不要。`python3 -m http.server` 等で `index.html` を開く。
- ワールド座標（無限平面）、カメラ追従。画面座標は CSS px。
- **dt（実時間）と wdt（世界時間 = dt × game.timeScale）を区別すること。**
  - プレイヤーの移動・ダッシュ移動は実時間 dt。
  - 敵・弾・スポーン・クールダウン・ゲーム経過時間・コンボタイマーは世界時間 wdt。
- テスト/デバッグ用に `window.__game`。

## モジュールと担当
| ファイル | 担当 | 内容 |
|---|---|---|
| `src/main.js`, `src/game.js`, `src/input.js`, `src/util.js` | リード | ループ、状態遷移、時間制御、衝突判定、カメラ |
| `src/player.js`, `src/weapons.js`, `src/enemies.js` | 戦闘エージェント | プレイヤー、斬り抜け、連鎖効果、敵、ウェーブ、ボス |
| `src/upgrades.js`, `src/pickups.js`, `src/ui.js` | 進行/UIエージェント | アップグレード、経験値、HUD、各画面 |
| `src/fx.js`, `src/audio.js` | 演出エージェント | パーティクル、画面揺れ、光/闇、スロー演出、効果音・BGM |
| `src/characters.js` | キャラクターアーティスト | 灯・宵のちびキャラ/立ち絵/表情/セリフ |

**自分の担当ファイル以外は編集しない。** 契約を変えたいときはリードに報告。

## インターフェース契約

### `game`（`src/game.js`）
```
game.width, game.height, game.ctx, game.canvas
game.state        // 'title'|'playing'|'levelup'|'paused'|'gameover'|'victory'
game.time         // 世界経過秒
game.timeScale    // 現在の時間倍率（0.04〜1）。player.activity と slowMo/hitStop から game.js が算出
game.realTime     // 実時間累計
game.player, game.enemies, game.bullets (プレイヤー側の光弾), game.enemyBullets, game.pickups
game.camera {x,y}, game.mouseWorld {x,y}
game.fx, game.audio, game.ui, game.director, game.input
game.stats        // {kills, level, xp, xpNext, bossSpawned, bossDefeated, maxCombo}
game.combo        // {count, timer, mult}  timer は世界時間で減る（静止中は保持される）
game.pendingUpgrades, game.upgradeLevels {id: level}
game.worldToScreen(x,y), game.screenToWorld(x,y)
game.addXp(amount)                 // コンボ倍率は呼ぶ側では掛けない（game が掛ける）
game.chooseUpgrade(i)
game.onEnemyKilled(enemy, source)  // enemies.js が呼ぶ。source: 'dash'|'shard'|'explosion'|'orbit'|...  → ドロップ/統計/コンボ/weapons.onKill
game.onPlayerDeath(), game.onBossDefeated()
game.slowMo(duration, scale)       // 実時間 duration 秒、timeScale に scale を上限として掛ける
game.hitStop(duration)             // 実時間 duration 秒、世界を完全停止
game.start()
```
衝突判定（光弾×敵、敵×プレイヤー、敵弾×プレイヤー、ピックアップ）は game.js。各エンティティは `x, y, r, dead`。
**斬り抜けの判定は weapons.js**（線分×円）。

### `src/player.js`
```
export class Player {
  x, y, r, vx, vy, facing
  light, maxLight            // HP（初期 100）
  invuln                     // 無敵残り（実時間）
  activity                   // 0..1 このフレームの「動いている度合い」。game が timeScale 算出に使う。ダッシュ中は 1
  dashing                    // 斬り抜け中か
  dashCharges, maxDashCharges, dashRecharge // チャージ（世界時間で回復）
  stats: {
    moveSpeed, dashDamage, dashRange, dashChargeTime, maxDashCharges, dashWidth,
    lightRadiusMul, regen, magnet, critChance, critMult,
    // 連鎖系（weapons.js が参照、upgrades.js が加算）:
    shardsOnHit, shardsOnKill, shardDamage, shardPierce, shardHoming,
    explodeOnKill /*0=なし, n=半径/ダメージ段階*/, healOnKill, healOnExplode,
    orbitals, afterimage /*斬り抜けの軌跡が残ってダメージ*/, chainLightning, comboDamage
  }
  update(dt, game)   // dt は実時間。移動・斬り抜け入力・チャージ回復(dt*game.timeScale)・weapons.updatePlayerWeapons を呼ぶ
  draw(ctx, game)
  hurt(amount, game, source)  // 斬り抜け中/無敵中は無効。weapons.onPlayerHurt を呼ぶ
  heal(amount)
  get lightRadius()
}
```

### `src/weapons.js`
```
export class Bullet { x,y,vx,vy,r,damage,pierce,dead,crit,hitSet,homing, update(wdt, game), draw(ctx, game) }  // 光の破片
export class EnemyBullet { x,y,vx,vy,r,damage,dead, update(wdt, game), draw(ctx, game) }
export function performDash(player, game, tx, ty)  // 斬り抜け実行（経路判定・ダメージ・演出）
export function updatePlayerWeapons(dt, player, game)  // オービタル、残像など（dt 実時間, game.timeScale 参照可）
export function drawPlayerWeapons(ctx, player, game)
export function onKill(enemy, game, source)   // 連鎖トリガ（破片、爆発、回復など）
export function onPlayerHurt(game)
```
連鎖の無限ループ防止：爆発→撃破→爆発 は可（壊れ要素）だが、1 フレームの爆発数に上限を設けて処理落ちを防ぐ。

### `src/enemies.js`
```
export class Enemy { x,y,r,hp,maxHp,dead,xpValue,contactDamage,isBoss,type,
  update(wdt, game), draw(ctx, game), takeDamage(amount, game, {x,y,crit,source}) }
export function createEnemy(type, x, y, game)
export class WaveDirector { update(wdt, game) }  // 世界時間でスポーン、300 秒でボス
```
敵は「止まった世界で読める」ように予備動作（テレグラフ）を明確に。突進前の溜め、弾を撃つ前の光る予告線など。

### `src/pickups.js`
```
export class Pickup { x,y,r,value,kind /*'xp'|'heal'*/,dead, update(wdt, game), draw(ctx, game), collect(game) }
export function dropFromEnemy(enemy, game)
```

### `src/upgrades.js`
```
export const UPGRADES   // {id, name, desc(level)?, maxLevel, color, tags[], rarity, apply(player, game, level)}
export function rollUpgrades(game, n = 3)
export function applyUpgrade(game, upgrade)
```

### `src/ui.js`
```
export class UI { constructor(game); update(dt); drawHUD(ctx); drawTitle(ctx); drawLevelUp(ctx);
  drawPause(ctx); drawGameOver(ctx); drawVictory(ctx); handleClick(sx, sy) }
```
HUD: 光ゲージ、斬り抜けチャージ、XPバー、レベル、世界時間/5:00、キル、コンボ、時間停止中表示、ボスHP。

### `src/fx.js`
```
export class FX {
  update(wdt, dt)
  burst(x, y, color, count = 12, speed = 200, life = 0.5)
  slashTrail(x1, y1, x2, y2, width, color)   // 斬り抜けの軌跡
  floatText(x, y, text, color = '#fff', size = 14)
  shake(amount); flash(color = '#fff', alpha = 0.4)
  shatter(x, y, intensity)                    // 大コンボ時「光の粒になって散る」演出
  getShakeOffset() -> {x, y}
  drawBackground(ctx, game)   // ワールド座標
  drawWorld(ctx)              // ワールド座標
  drawLighting(ctx, game)     // 画面座標：闇オーバーレイ＋光外の敵の目
  drawScreen(ctx, game)       // 画面座標：フラッシュ、ビネット、時間停止中のモノクロ風ティント
}
```

### `src/audio.js`
```
export class AudioManager { init(); play(name); startMusic(); stopMusic(); setMuted(b); toggleMute(); setTimeScale(s) }
// name: 'slash'|'hit'|'enemyDie'|'shard'|'explode'|'pickup'|'levelup'|'hurt'|'combo'|'bossSpawn'|'bossDie'|'victory'|'gameover'|'select'|'noCharge'
// setTimeScale: 時間停止中は BGM をローパス/ピッチダウンして「止まった」感を出す
```

### `src/characters.js`
```
export function drawTomori(ctx, x, y, o)   // ワールド座標のちびキャラ。o: {facing:1|-1, state:'idle'|'run'|'dash'|'hurt', t /*実時間*/, aimAngle, lowLight:bool, invuln:bool, scale=1}
export function drawTomoriPortrait(ctx, x, y, h, expression, t)  // 画面座標。h=高さpx。x,y は足元中央。expression: 'smile'|'determined'|'surprised'|'hurt'|'sad'|'joy'|'smug'
export function drawYoi(ctx, x, y, o)      // ワールド座標のボス本体（大きめ ~120px）。o: {facing, state:'idle'|'cast'|'charge'|'hurt'|'enraged', t, phase, scale=1}
export function drawYoiPortrait(ctx, x, y, h, expression, t) // expression: 'cold'|'smile'|'angry'|'defeated'
export const LINES  // {start:[], levelup:[], combo:[], hurt:[], lowLight:[], bossSpawn:[], victory:[], gameover:[], yoiAppear:[], yoiPhase:[], yoiDefeat:[]}  各セリフ文字列の配列
export function sayLine(game, key, who = 'tomori')  // game.ui.say(...) を呼ぶ（クールダウン付き）
```
UI 側（ui.js）は `ui.say(who, text, expression, duration=2.5)` を実装し、画面下部に顔アイコン付きの吹き出しを表示する。
player.js は描画に drawTomori を使い、hurt 時などに sayLine を呼ぶ。enemies.js はボス描画に drawYoi を使う。

## 描画順（game.js）
クリア → カメラ変換(+揺れ) → fx.drawBackground → pickups → enemies → enemyBullets → bullets → player(+drawPlayerWeapons) → fx.drawWorld → 解除 → fx.drawLighting → fx.drawScreen → ui.drawHUD → 状態別画面

## バランス目安
- 移動 230px/s、斬り抜け距離 260px、ダメージ 30、チャージ 3、回復 1.2 秒/個（世界時間）
- 雑魚 HP 20〜60、ボス HP 6000 前後
- 必要XP: `5 + n*4 + n^1.5`
- 敵数は時間で増加（最大同時 ~300）
- 最小 timeScale 0.04（完全停止ではない＝静止し続けると少しずつ迫られる）

## テスト
`node tests/smoke.mjs [秒] [スクショパス]` — Playwright で自動プレイ、コンソールエラー無しを確認。
