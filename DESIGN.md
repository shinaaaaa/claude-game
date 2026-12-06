# ネムと星屑の夜 — 設計書

## ヒアリング結果（ユーザーの「癖」= 最優先事項）
- **可愛い女の子は必須。** 淡い色合い・儚さ・ふわふわ・眠たげな雰囲気、すべて刺さる。→ 改訂：幼い女児向けではなく、幼く見えて大人っぽい色気のある大人の女性（下記）。
- プレイヤーは**その娘を操作して遊ぶ**。
- 手触り: **儚いのに実は強い（ギャップ）**。
- 見た目: **淡いラベンダーのネグリジェ風**。
- 世界: **星空と月の世界**（夢の夜）。
- 武器: **抱えた「ぎゅっとまくら」やぬいぐるみ**。
- 仕組み: **動いている間だけ時間が流れる** ／ まくらを振りながら突進して悪夢の群れを一気に払う ／ 星のかけらで強化が連鎖して無双。
- 性格: ~~甘えん坊でふにゃふにゃ~~ → キャラに合わせて「気怠げな大人の甘え」。
- 敵: おまかせ → **可愛いけれど少し怖い悪夢**。

## 主人公: ネム（2026-12-05 フィードバックで改訂）
最初の案（幼い女児向けの絵柄）は「刺さらない」と言われたため、次の方向で描き直す。
- **大人の女性。** 小柄で童顔ぎみだが、体つきと雰囲気ははっきり大人（立ち絵は 7〜7.5 頭身）。
- **幼く見えて大人っぽい色気。** キリッとした切れ長の目を、気怠げに半分伏せる。流し目。
- 色気は次の4つで出す（上品に、露骨な表現はしない）：気怠げな半目と流し目／ゆるく着崩したネグリジェ（肩紐がずれ、肩や鎖骨が見える）／透ける薄い生地とレース／仕草（あくび、髪をかき上げる、まくらに頬をうずめる）。
- **絵柄は今どきのヲタク向け**：細く色の付いた線、虹彩グラデと複数ハイライトの描き込まれた目、柔らかいセル影＋グラデ、リムライト、毛束の多い透け感のある髪。昔の女児向けアニメ風にしない。
- 淡いラベンダー〜白の配色、星空の世界、まくらとぬいぐるみ「モフ」で戦う点は維持。
- 話し方：気怠げで、少し余裕のある大人の甘え（「ん…もう終わり？」「ねぇ、ほめてくれないの…？」）。一人称「わたし」。
- ゲーム中はちびキャラ（絵柄は今風）、立ち絵・カットイン・スチルは頭身高め。
- 既存作品・特定の作家のキャラクターを再現しないこと。オリジナルデザイン。

## コンセプト
- 星空と月の夢の世界。ネムの周りの「星明かり」の半径 = HP（被弾で縮み、視界も狭まる）。消えたら目が覚めて（ゲームオーバー）しまう。
- **時間はネムが動いている間だけ流れる。** 静止中はほぼ停止（timeScale 0.04）。止まった夜空で悪夢の配置を読み、どこを突っ切るか考える。
- **ぎゅっと突進（ダッシュ）**: クリック / Space でマウス方向へ一瞬で突進し、経路上の悪夢すべてを枕で払う。チャージ制。
- **連鎖**: 払った/倒した悪夢から星のかけらが飛ぶ、弾けて星屑爆発、爆発で回復… 強化が互いに連鎖して画面全体を一掃する「壊れ」を目指す。
- **コンボ**: 撃破を繋ぐと倍率。25 コンボごとにスローモーション＋流れ星が降り注ぐ演出＋ネムが一瞬凛とするカットイン。
- 悪夢は星明かりの中でしか見えない。外では目だけ光る。
- 世界時間 5 分でボス「夜喰い月（よぐいづき）」出現。泣き顔の大きな黒い月。倒せば夜明け（勝利）。

## 操作
- WASD / 矢印: 移動（時間が流れる）
- マウス: 照準。**左クリック / Space: ぎゅっと突進**
- 1/2/3 またはクリック: レベルアップ選択
- P / Esc: ポーズ、M: ミュート
- Enter / クリック: スタート、リトライ

## 技術
- 依存なしの素の JavaScript（ES Modules）+ Canvas 2D + WebAudio。画像・音声ファイル無し。ビルド不要。
- ワールド座標（無限平面）、カメラ追従。画面座標は CSS px。
- **dt（実時間）と wdt（世界時間 = dt × game.timeScale）を区別する。**
  - ネムの移動・突進移動は実時間 dt。
  - 敵・弾・スポーン・クールダウン・経過時間・コンボタイマーは世界時間 wdt。
- テスト/デバッグ用に `window.__game`。

## モジュールと担当
| ファイル | 担当 | 内容 |
|---|---|---|
| `src/main.js`, `src/game.js`, `src/input.js`, `src/util.js` | リード | ループ、状態遷移、時間制御、衝突、カメラ |
| `src/characters.js` | キャラクターアーティスト | ネム（ちびキャラ・立ち絵・表情）、モフ、セリフ |
| `src/player.js`, `src/weapons.js`, `src/enemies.js` | 戦闘エージェント | ネムの操作、突進、連鎖効果、悪夢、ウェーブ、ボス |
| `src/upgrades.js`, `src/pickups.js`, `src/ui.js` | 進行/UIエージェント | 強化、星のかけら、HUD、各画面、吹き出し |
| `src/fx.js`, `src/audio.js` | 演出エージェント | 星空背景、パーティクル、光と闇、スロー演出、効果音・BGM |

**自分の担当ファイル以外は編集しない。** 契約を変えたいときはリードに報告。

## インターフェース契約

### `game`（`src/game.js`）
```
game.width, game.height, game.ctx, game.canvas, game.dpr
game.state        // 'title'|'playing'|'levelup'|'paused'|'gameover'|'victory'
game.time         // 世界経過秒
game.timeScale    // 現在の時間倍率（0.04〜1）
game.realTime     // 実時間累計
game.player, game.enemies, game.bullets (ネム側の星弾), game.enemyBullets, game.pickups
game.camera {x,y}, game.mouseWorld {x,y}
game.fx, game.audio, game.ui, game.director, game.input
game.stats        // {kills, level, xp, xpNext, bossSpawned, bossDefeated, maxCombo}
game.combo        // {count, timer, mult}  timer は世界時間で減る
game.pendingUpgrades, game.upgradeLevels {id: level}
game.worldToScreen(x,y), game.screenToWorld(x,y)
game.addXp(amount)                 // コンボ倍率は game が掛ける
game.chooseUpgrade(i)
game.onEnemyKilled(enemy, source)  // enemies.js が呼ぶ。source: 'dash'|'shard'|'explosion'|'orbit'|'lightning'|'trail'
game.onPlayerDeath(), game.onBossDefeated()
game.slowMo(duration, scale)       // 実時間 duration 秒
game.hitStop(duration)             // 実時間 duration 秒、世界を完全停止
game.start()
```
衝突判定（星弾×敵、敵×ネム、敵弾×ネム、ピックアップ）は game.js。各エンティティは `x, y, r, dead`。
**突進の判定は weapons.js**（線分×円）。
game.js は 25 コンボごとに `game.slowMo`、`fx.shatter`、`audio.play('combo')`、`ui.cutIn?.('awake')` を呼ぶ。

### `src/characters.js`
```
export function drawNemu(ctx, x, y, o)
  // ワールド座標のちびキャラ（高さ ~46px×scale）。(x,y) は体の中心＝当たり判定中心。
  // o: {facing:1|-1, state:'idle'|'run'|'dash'|'hurt', t /*実時間*/, aimAngle, lowLight:bool, awake:bool /*一瞬凛とする*/, alpha=1, scale=1}
export function drawNemuPortrait(ctx, x, y, h, expression, t)
  // 画面座標の立ち絵。(x,y)=足元中央、h=高さpx（タイトルでは画面高の 85% 程度）
  // expression: 'sleepy'|'smile'|'happy'|'pout'|'teary'|'surprised'|'awake'
export function drawMofu(ctx, x, y, size, t, o)  // うさぎのぬいぐるみ「モフ」単体（オービタル等で使用）
export const LINES  // {start, levelup, combo, hurt, lowLight, bossSpawn, victory, gameover, idle}: string[]
export function sayLine(game, key)  // クールダウン付きで game.ui.say('nemu', text, expression) を呼ぶ
```

### `src/player.js`
```
export class Player {
  x, y, r, vx, vy, facing
  light, maxLight            // HP（初期 100）。「星明かり」
  invuln                     // 無敵残り（実時間）
  activity                   // 0..1。移動入力の大きさ、突進中 1、静止 0。game が timeScale 算出に使う
  dashing, dashCharges, maxDashCharges
  stats: {
    moveSpeed, dashDamage, dashRange, dashChargeTime, maxDashCharges, dashWidth,
    lightRadiusMul, regen, magnet, critChance, critMult,
    shardsOnHit, shardsOnKill, shardDamage, shardPierce, shardHoming,
    explodeOnKill, healOnKill, healOnExplode,
    orbitals /*周回するモフ*/, afterimage /*突進の軌跡が星の帯として残る*/, chainLightning /*流れ星が跳ねる*/, comboDamage
  }
  update(dt, game), draw(ctx, game), hurt(amount, game, source), heal(amount), get lightRadius()
}
```

### `src/weapons.js`
```
export class Bullet { x,y,vx,vy,r,damage,pierce,dead,crit,hitSet,homing,source, update(wdt, game), draw(ctx, game) }  // 星のかけら弾
export class EnemyBullet { x,y,vx,vy,r,damage,dead, update(wdt, game), draw(ctx, game) }
export function performDash(player, game, tx, ty)
export function updatePlayerWeapons(dt, player, game)
export function drawPlayerWeapons(ctx, player, game)
export function onKill(enemy, game, source)
export function onPlayerHurt(game)
```
連鎖爆発は 1 フレームの上限を設け、超過はキューで次フレームへ。

### `src/enemies.js`
```
export class Enemy { x,y,r,hp,maxHp,dead,xpValue,contactDamage,isBoss,type,
  update(wdt, game), draw(ctx, game), takeDamage(amount, game, {x,y,crit,source}) }
export function createEnemy(type, x, y, game)
export class WaveDirector { update(wdt, game) }  // 300 秒でボス
```
悪夢は「止まった世界で読める」よう予備動作（テレグラフ）を明確に。

### `src/pickups.js`
```
export class Pickup { x,y,r,value,kind /*'xp'|'heal'*/,dead, update(wdt, game), draw(ctx, game), collect(game) }
export function dropFromEnemy(enemy, game)
```

### `src/upgrades.js`
```
export const UPGRADES   // {id, name, desc(level), maxLevel, color, rarity, requires?, apply(player, game, level)}
export function rollUpgrades(game, n = 3)
export function applyUpgrade(game, upgrade)
```

### `src/ui.js`
```
export class UI { constructor(game); update(dt); drawHUD(ctx); drawTitle(ctx); drawLevelUp(ctx);
  drawPause(ctx); drawGameOver(ctx); drawVictory(ctx); handleClick(sx, sy);
  say(who, text, expression, duration = 2.5);   // 顔アイコン付き吹き出し
  cutIn(expression, text?)                       // 大コンボ時などのネムのカットイン（短時間）
}
```

### `src/fx.js`
```
export class FX {
  update(wdt, dt)
  burst(x, y, color, count = 12, speed = 200, life = 0.5)
  slashTrail(x1, y1, x2, y2, width, color)   // 突進の軌跡（星屑の帯）
  floatText(x, y, text, color = '#fff', size = 14)
  shake(amount); flash(color = '#fff', alpha = 0.4)
  shatter(x, y, intensity)                    // 大コンボ：流れ星と星屑が降り注ぐ
  addLight(x, y, radius = 120, life = 0.5, color)  // 一時的な光源（ワールド座標）
  getShakeOffset() -> {x, y}
  drawBackground(ctx, game)   // ワールド座標：夢の夜空の地面（雲海・星の野原など）
  drawWorld(ctx)              // ワールド座標
  drawLighting(ctx, game)     // 画面座標：夜の暗がり＋ネムの星明かり＋光外の悪夢の目
                              //   ＋全画面の色かぶせ（ビネット・時間停止のもや・低HPの脈動・フラッシュ）
  drawScreen(ctx, game)       // 画面座標：時間停止中の「z」と光の粒のみ
  // 品質（自動調整）
  setQuality(mode)            // 'auto'（既定）|'high'|'mid'|'low'。設定画面から呼ぶ
  quality -> {mode, level 0..2, name, frameMs, resolutionScale}
  resolutionScale             // 推奨の描画解像度倍率（high 1 / mid 0.85 / low 0.7）
  lowFx                       // true のとき他モジュールも重い装飾（shadowBlur・ctx.filter・大きなグラデ）を省く
}
```
**演出の負荷と自動品質調整**
- FX は実フレーム間隔の移動平均（`fx.frameMs`）を見て、プレイ中に 24ms（約 42fps 未満）が 0.6 秒続くと品質を1段下げ、18.5ms 未満が数秒続くと1段上げる（上げ下げを繰り返すと待ち時間が倍々に伸びる）。下げても速くならない場合（省電力モードの 30fps 固定など）は元に戻し、その速さを基準にする。最後の自動レベルは localStorage `nemu.fxQuality` に保存。
- 段階ごとに変わるもの：パーティクル上限（2000/1000/450）と生成数倍率（1/0.6/0.35）、暗闇を切り抜く光の数（14/9/5）、光の色かぶせ（8/4/2）、星明かりの縁の粒、地面のきらめき密度、遠景の星（low で無し）、遠景の空を半解像度で1枚にまとめる（mid/low）、流れ星のグラデ、衝撃波の太い光、浮き文字の上限、暗闇の中の目の数。
- 段階に関係なく常に軽くしたもの：全画面の色かぶせ（ビネット・時間停止のもや・低HP・フラッシュ）を半解像度の暗闇レイヤーにまとめて描く（source-over は結合則が成り立つので見た目は同じ）。花びら・羽はキャッシュしたスプライトで描く。星明かりの色かぶせはキャッシュしたスプライト。地面チャンクは視界の外周を1フレーム1枚ずつ先に作る（新しい地面に入ったときの引っかかり対策）。
- 性能テスト：`node tests/perf.mjs [秒=6] [CPU減速=4] [auto|high|mid|low]`（390×844・DPR3・CPU 4倍減速、悪夢 300 体＋演出を強制）。`HOOK=1` で `resolutionScale` を描画解像度に反映した場合をまねる。`PRECISE=1` で描画区間ごとのラスタ時間を測る。

### `src/audio.js`
```
export class AudioManager {
  init()                       // ユーザー操作の中で呼ぶ（iOS の音の解錠）
  play(name); startMusic(); stopMusic(); setTimeScale(s)
  setIntensity(v)              // 任意：0..1 の無双の盛り上がり（例：combo.count / 150）。無くても効果音の頻度から自動で推定
  // 音量（設定画面用）
  setVolume(v)  / volume        // 全体 0..1（既定 0.8）
  setMusicVolume(v) / musicVolume   // BGM 0..1（既定 0.8）
  setSfxVolume(v) / sfxVolume       // 効果音 0..1（既定 0.9）
  setMuted(b); toggleMute(); muted  // muted は読み書きできる（audio.muted = true でもよい）
  suspend(); resume()          // 普段は不要：visibilitychange / pagehide / pageshow で自動
}
// name: 'slash'|'hit'|'enemyDie'|'shard'|'explode'|'pickup'|'levelup'|'hurt'|'combo'|'bossSpawn'|'bossDie'|'victory'|'gameover'|'select'|'noCharge'
```
- 音量・ミュートの保存は設定画面側（save.js）が行い、起動時に `setVolume` / `setMuted` を呼ぶ。audio.js 自身は保存しない。
- **BGM**：3/4 拍子の星空の子守歌（F のペンタトニック、オルゴール＋パッド＋ベース、A/B 各 8 小節）。時間が止まると遅く・こもり・音程がたるみ、静止のドローンが鳴る。
  - 無双で盛り上がる：撃破・突進・爆発の頻度から「熱」を計算（時間停止中は冷めにくい）。熱に応じてハープのアルペジオ → ワルツの柔らかいキック＋シェイカー → 3度上の煌めく対旋律、テンポ最大 +10%、パッドが明るくなる。25 コンボ（`play('combo')`）で約 9 秒「覚醒」状態。
  - ボス「夜喰い月」（`play('bossSpawn')` で次の小節から切り替え）：D マイナーの泣き顔のワルツ（16 小節、後半は涙が落ちる嘆き）、心音、2 小節ごとの低い月の鐘。`play('bossDie')` で BGM はフェードアウト。
- **効果音**：打撃系は柔らかい飽和（ソフトクリップ）＋ローパスを通した「ざくっ」とした質感。高域は全体で少し下げ、同じ音を連打すると自動で小さくなる（疲れない）。撃破音のベルは連続撃破で音階を上っていく。発音数が多すぎるときは優先度の低い音（hit/shard/pickup 等）を省く。
- **バックグラウンド**：タブやアプリが隠れると AudioContext を suspend、戻ると resume。iOS の割り込み（電話など）や自動停止の後は、次のタップ・キー入力で再解錠。戻ったときに BGM が溜まった音符を一気に鳴らさないよう、スケジュールを現在時刻へ送る。main.js は隠れたときにプレイ中ならポーズ画面にする（ゲームの時計が止まる）。

## 描画順（game.js）
クリア → カメラ変換(+揺れ) → fx.drawBackground → pickups → enemies → enemyBullets → bullets → player(+drawPlayerWeapons) → fx.drawWorld → 解除 → fx.drawLighting → fx.drawScreen → ui.drawHUD → 状態別画面

## 色
- 夜空: #0b0a1f 〜 #1a1640、ネム: ラベンダー #cbb8f0 / 白 #fbf7ff / 頬 #f5b5c8、星: #fff6d8 / #bfe3ff、悪夢: 墨紫 #2a1f3d + 目 #ff6b8a
- 全体に「淡い・柔らかい・ふわふわ」。強い原色は避ける。

## バランス目安
- 移動 230px/s、突進距離 260px、ダメージ 30、チャージ 3、回復 1.2 秒/個（世界時間）
- 雑魚 HP 20〜60（時間で `hpMulAt(t)` 倍）。湧き・HP・速度・接触ダメの時間曲線は `enemies.js` の `spawnRate` / `hpMulAt` / `spdMulAt` / `dmgMulAt`
- ボス HP 36000。突進ダメージ 1.5 倍、連鎖系（欠片・爆発・雷・軌跡）0.6 倍。目安の撃破時間 40〜140 秒
- 5 分時点のレベル目安 32〜37。ブレイクは 2 分前後
- バランス確認: `node tests/balance.mjs [runs] [policies] [seedBase]`
- 必要XP: `5 + n*4 + n^1.5`、敵の同時最大 ~300、最小 timeScale 0.04

## テスト
`node tests/smoke.mjs [秒] [スクショパス]` — Playwright で自動プレイ、コンソールエラー無しを確認。

## 今後やりたいこと（ユーザー要望・2026-12-06）
- キャラ追加（ネム以外のプレイアブルキャラ）
- 着せ替え（衣装）とアクセサリ。ゲーム中のアイテム取得状況・強化構成で、ちびキャラ（と表情差分）の衣装・アクセサリが変わる
- 実装方針メモ: 衣装はスプライト一式（idle/run/表情）を衣装ごとに生成して差し替える。アクセサリは頭・手・腰などのアンカー位置に重ねる小さなスプライト。Pixi 描画層はキャラ＝「本体スプライト＋アクセサリ子スプライト」のコンテナとして作り、差し替えやすくしておく
