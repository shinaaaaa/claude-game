# Lumen Drift（ルーメン・ドリフト）— 設計書

## コンセプト
闇に包まれた世界で、プレイヤーは「灯火の精霊」。
**自分の光の半径 = HP**。被弾すると光が縮み、視界も狭まる。光が消えたらゲームオーバー。
敵（影の魔物）は光の中でしか姿が見えない（光の外では目だけがぼんやり光る）。
敵を倒して落ちる「光の欠片」を集めてレベルアップし、3択のアップグレードで強化していく。
**5分間生き延びると「闇の王」（ボス）が出現**。ボスを倒せば勝利。

## 操作
- WASD / 矢印キー: 移動
- マウス: 照準（自動射撃。左クリック不要）
- Space / Shift: ダッシュ（短時間無敵）
- 1/2/3 またはクリック: レベルアップ時の選択
- P / Esc: ポーズ
- Enter / クリック: タイトルからスタート、ゲームオーバーからリトライ

## 技術
- 依存なしの素の JavaScript（ES Modules）+ Canvas 2D。ビルド不要。
- `index.html` をローカルサーバで開くだけで動く（`npx serve` / `python3 -m http.server`）。
- 座標: ワールド座標（無限平面、カメラがプレイヤーを追従）。画面座標は CSS ピクセル。
- 時間: `dt` は秒（最大 0.05 にクランプ）。

## モジュールと担当
| ファイル | 担当 | 内容 |
|---|---|---|
| `src/main.js`, `src/game.js`, `src/input.js`, `src/util.js` | リード | ループ、状態遷移、衝突判定、カメラ |
| `src/player.js`, `src/enemies.js`, `src/weapons.js` | 戦闘エージェント | プレイヤー、敵、ウェーブ、ボス、弾 |
| `src/upgrades.js`, `src/pickups.js`, `src/ui.js` | 進行/UIエージェント | アップグレード、経験値、HUD、各画面 |
| `src/fx.js`, `src/audio.js` | 演出エージェント | パーティクル、画面揺れ、光/闇の描画、効果音・BGM（WebAudio合成） |

**自分の担当ファイル以外は編集しないこと。** 契約（下記インターフェース）を変えたい場合はリードに報告。

## インターフェース契約

### `game`（`src/game.js` の `Game` インスタンス）
```
game.canvas, game.ctx, game.width, game.height   // 画面サイズ（CSS px）
game.state      // 'title' | 'playing' | 'levelup' | 'paused' | 'gameover' | 'victory'
game.time       // プレイ経過秒（playing 中のみ進む）
game.player     // Player
game.enemies    // Enemy[]
game.bullets    // Bullet[]（プレイヤー弾）
game.enemyBullets // EnemyBullet[]
game.pickups    // Pickup[]
game.camera     // {x, y} 画面中央に映るワールド座標
game.fx         // FX
game.audio      // AudioManager
game.ui         // UI
game.director   // WaveDirector
game.stats      // {kills, level, xp, xpNext, bossSpawned, bossDefeated}
game.pendingUpgrades // levelup 状態で提示中の Upgrade[]
game.input      // input（src/input.js）
game.mouseWorld // {x, y} マウスのワールド座標
game.worldToScreen(x, y) -> {x, y}
game.screenToWorld(x, y) -> {x, y}
game.addXp(amount)          // XP加算。閾値を超えたらレベルアップ状態へ
game.chooseUpgrade(index)   // levelup 中に選択を確定
game.onEnemyKilled(enemy)   // 敵死亡時に enemies.js から呼ぶ（ドロップ・統計・演出）
game.onPlayerDeath()        // player.js から呼ぶ
game.onBossDefeated()       // enemies.js から呼ぶ
game.start()                // 新規ゲーム開始
```
衝突判定（プレイヤー弾×敵、敵×プレイヤー、敵弾×プレイヤー、ピックアップ取得）は **game.js** が行う。
各エンティティは `x, y, r, dead` を持つこと。

### `src/player.js`
```
export class Player {
  constructor(x, y)
  x, y, r, vx, vy
  light, maxLight        // HP。light が光の半径の基準（px）になる。初期 maxLight=100
  invuln                 // 残り無敵秒
  stats: {
    moveSpeed, damage, fireRate /*発/秒*/, bulletSpeed, bulletCount, spread /*rad*/,
    pierce, bulletSize, magnet /*吸引半径px*/, regen /*light/秒*/, dashCooldown,
    lightRadiusMul, critChance, orbitals /*周回する光球の数*/, novaLevel /*周期爆発*/
  }
  update(dt, game)       // 移動・ダッシュ・武器更新（weapons.js の updatePlayerWeapons を呼ぶ）
  draw(ctx, game)        // ワールド座標で描画（ctx は既にカメラ変換済み）
  hurt(amount, game)     // 無敵でなければ light を減らす。0 以下で game.onPlayerDeath()
  heal(amount)
  get lightRadius()      // 実際の光の半径 px（light * lightRadiusMul ベース, 最低値あり）
}
```

### `src/enemies.js`
```
export class Enemy { x, y, r, hp, maxHp, dead, xpValue, contactDamage, isBoss,
  update(dt, game), draw(ctx, game), takeDamage(amount, game, {x,y,crit}) }
export function createEnemy(type, x, y, game) -> Enemy
export class WaveDirector { constructor(); update(dt, game) }  // 時間経過で敵をスポーン。300秒でボス
```

### `src/weapons.js`
```
export class Bullet { x, y, vx, vy, r, damage, pierce, dead, crit, hitSet:Set, update(dt, game), draw(ctx, game) }
export class EnemyBullet { x, y, vx, vy, r, damage, dead, update(dt, game), draw(ctx, game) }
export function updatePlayerWeapons(dt, player, game)  // 自動射撃・オービタル・ノヴァ
export function drawPlayerWeapons(ctx, player, game)   // オービタル等の描画
```
オービタル/ノヴァのように弾ではないダメージは weapons.js 内で `enemy.takeDamage` を直接呼んでよい。

### `src/pickups.js`
```
export class Pickup { x, y, r, value, kind /*'xp'|'heal'*/, dead, update(dt, game), draw(ctx, game), collect(game) }
export function dropFromEnemy(enemy, game)   // onEnemyKilled から呼ばれ game.pickups に追加
```

### `src/upgrades.js`
```
export const UPGRADES   // {id, name, desc, maxLevel, color, apply(player, game, level)}[]
export function rollUpgrades(game, n = 3) -> Upgrade[]
export function applyUpgrade(game, upgrade)   // レベル管理含む
```

### `src/ui.js`
```
export class UI {
  constructor(game)
  update(dt)
  drawHUD(ctx)        // 画面座標。光ゲージ、XPバー、レベル、時間、キル数、ボスHP
  drawTitle(ctx)
  drawLevelUp(ctx)    // game.pendingUpgrades を 3 枚のカードで表示
  drawPause(ctx)
  drawGameOver(ctx)
  drawVictory(ctx)
  handleClick(sx, sy) // 画面座標。levelup 中なら該当カードで game.chooseUpgrade(i)
}
```

### `src/fx.js`
```
export class FX {
  update(dt)
  burst(x, y, color, count = 12, speed = 200, life = 0.5)
  floatText(x, y, text, color = '#fff', size = 14)
  shake(amount)
  flash(color = '#fff', alpha = 0.4)    // 画面フラッシュ
  getShakeOffset() -> {x, y}
  drawWorld(ctx)                         // ワールド座標（パーティクル、浮遊テキスト）
  drawBackground(ctx, game)              // ワールド座標。地面（暗いタイル、模様など）
  drawLighting(ctx, game)                // 画面座標。闇のオーバーレイ（プレイヤー光源で穴を開ける）+ 光外の敵の目
  drawScreen(ctx, game)                  // 画面座標。フラッシュ、ビネット
}
```

### `src/audio.js`
```
export class AudioManager {
  init()           // 最初のユーザー操作で呼ばれる（AudioContext 作成）
  play(name)       // 'shoot'|'hit'|'enemyDie'|'pickup'|'levelup'|'hurt'|'dash'|'bossSpawn'|'bossDie'|'victory'|'gameover'|'select'|'nova'
  startMusic(); stopMusic(); setMuted(bool); toggleMute()
}
```
音声ファイルは使わず WebAudio で合成。`shoot` など高頻度音は内部で間引くこと。

## 描画順（game.js）
1. 画面クリア
2. カメラ変換（+ 画面揺れ） → `fx.drawBackground` → pickups → enemies → enemyBullets → bullets → player（+drawPlayerWeapons）→ `fx.drawWorld`
3. 変換解除 → `fx.drawLighting` → `fx.drawScreen` → `ui.drawHUD` → 状態別画面（title/levelup/pause/gameover/victory）

## バランス目安
- プレイヤー速度 220px/s、初期発射 3発/秒、ダメージ 10
- 序盤の雑魚 HP 15〜30、5分後のボス HP 4000 前後
- レベル n の必要XP: `5 + n * 4 + n^1.5`
- 敵数は時間とともに増加（最大同時 ~250）

## テスト
`tests/smoke.mjs`: Playwright で index.html を開き、コンソールエラーが無いこと・自動操作で数十秒プレイできることを確認。
`window.__game` から Game インスタンスにアクセス可能（テスト/デバッグ用）。
