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
**スマホ（縦・片手の親指だけ。2026-12-08 一本指の作り直し）**
- なぞる＝移動（指が動いているあいだだけ時間が流れる）。離す＝時間が止まる（「時間がとまってる」の札）。
- はじく＝その方向へ最大距離の突進。遅すぎるストロークは突進しない（はじめの 3 回は「もっと すばやく はじくと 突進するよ」）。
- 誤操作のガード（`src/input.js` の `FLICK`）：長くなぞったあと逆向きに跳ね返る指（親指の戻り）は無視、画面の左右 24px から始まるはじき（戻るジェスチャー）は無視。
- 下のボタン帯：中央に「流れ星」（見た目 72dp・当たり 44dp 半径、`H − safe − 60dp`）、角に ポーズ（44/56dp、持つ手の設定で左右反転）。ボタンに置いた指は、ボタンの外へ滑らせたらスティックになる（必殺は出ない）。
- 必殺「おやすみの流れ星」：ゲージ満タンでボタン。世界が止まり、狙った悪夢にリングと鈴 3 つ。**3 つめの鈴でどこでもタップ**＝いいかんじ／ぴったり。押さなければ遅れて「えいっ」（ok）。設定：ふつう／ゆるめ（窓 1.5 倍）／いつも成功（いつも いいかんじ）。
- メニュー：上 35% は読むだけ、えらぶのは画面の 60〜95%。ボタン 48dp 以上・決定 56dp。カードは「タップでえらぶ → もう一度タップ／下の決定ボタン」の二段階。
**PC**
- WASD / 矢印: 移動（時間が流れる）。マウス: 照準。**左クリック / Space: ぎゅっと突進**
- E / 右クリック: 流れ星（判定は Space / クリック）
- 1/2/3 またはクリック: レベルアップ選択、R: ねがえり（引き直し）
- 報酬・お店：数字でえらぶ → Enter、R: ひつじで引き直し、S: なにも とらない
- P / Esc: ポーズ、M: ミュート。Enter / クリック: スタート、リトライ

## 技術
- 素の JavaScript（ES Modules）+ WebAudio。ビルド不要。
- **ワールドの描画は WebGL（PixiJS 8、`vendor/pixi.min.mjs` を相対パスで import）**。`src/render/` がゲーム状態を毎フレーム読んで描く（ロジックは描画に依存しない。`tests/balance.mjs` は描画なしで動く）。WebGL が使えなければ Pixi の Canvas レンダラに自動で落ちる（`?renderer=canvas` で強制）。`?aa=0` で MSAA を切る（診断用）。
- 解像度は `min(devicePixelRatio, 3)` 固定（自動品質で解像度は下げない）。論理座標は短辺 540px 以上（`game.viewScale`）。
- キャンバスは 2 枚重ね：下が `#world`（WebGL、pointer-events:none）、上が `#game`（透明な Canvas 2D。HUD・メニュー・スティック、入力もここ）。
- 既存の Canvas 2D の絵（悪夢・星のかけら・縁取り・弾・花びら等）は起動時に `src/render/textures.js` が約 2〜3 倍で 2048² のアトラスに焼き込み、ParticleContainer で一括描画する。テレグラフ・ボス・突進の届く範囲などのベクターは `GfxCtx`（Canvas 2D 互換の PIXI.Graphics アダプタ）で既存の描画関数をそのまま動かす。
- 暗闇は半解像度の RenderTexture（暗い塗り → 光を erase で切り抜き → ビネット・もや・フラッシュ）を拡大して重ね、その上に加算の光、さらに上に危険の層（テレグラフ・縁取り・敵弾）。
- ワールド座標（無限平面）、カメラ追従。画面座標は CSS px。
- **dt（実時間）と wdt（世界時間 = dt × game.timeScale）を区別する。**
  - ネムの移動・突進移動は実時間 dt。
  - 敵・弾・スポーン・クールダウン・経過時間・コンボタイマーは世界時間 wdt。
- テスト/デバッグ用に `window.__game`。

## モジュールと担当
| ファイル | 担当 | 内容 |
|---|---|---|
| `src/main.js`, `src/game.js`, `src/input.js`, `src/util.js` | リード | ループ、状態遷移、時間制御、衝突、カメラ |
| `src/render/*.js` | 描画担当（リード） | WebGL 描画層。`renderer.js`（Application・層・カメラ）、`textures.js`（焼き込み）、`atlas.js`、`batch.js`（ParticleContainer の即時描画）、`gfx.js`（Canvas 2D 互換 Graphics）、`world.js`（空・地面）、`entities.js`（悪夢・ピックアップ・弾・ネム・モフ）、`fxview.js`（演出・光と闇・文字）、`overlay.js`（危険の層） |
| `src/characters.js` | キャラクターアーティスト | ネム（ちびキャラ・立ち絵・表情）、モフ、セリフ |
| `src/player.js`, `src/weapons.js`, `src/enemies.js` | 戦闘エージェント | ネムの操作、突進、連鎖効果、悪夢、ウェーブ、ボス |
| `src/upgrades.js`, `src/pickups.js`, `src/ui.js` | 進行/UIエージェント | 強化、星のかけら、HUD、各画面、吹き出し |
| `src/fx.js`, `src/audio.js` | 演出エージェント | 星空背景、パーティクル、光と闇、スロー演出、効果音・BGM |

**自分の担当ファイル以外は編集しない。** 契約を変えたいときはリードに報告。

## インターフェース契約

### `game`（`src/game.js`）
```
game.width, game.height, game.viewScale, game.ctx, game.canvas, game.dpr   // ctx/canvas は上の HUD 用 2D キャンバス
game.renderer     // src/render/renderer.js の Renderer（起動後に main.js が入れる。テストでは null のこともある）
game.state        // 'title'|'map'|'playing'|'levelup'|'paused'|'reward'|'shop'|'rest'|'event'|'gameover'|'victory'
game.run          // 一夜（ラン）の進行データ（src/run.js の newRun）。戦闘中も保持
game.battle       // いまの戦闘の設定 {kind:'battle'|'elite'|'boss', floor, base, duration, cleared, …}（run.js battleConfig）
game.permLevels   // 戦闘開始時点の永続ビルドのレベル（一時強化と区別するため）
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
game.start()                       // 新しい一夜をはじめて最初のマスへ
// ラン（Phase B）
game.newRun(seed?), game.continueRun(), game.hasSavedRun(), game.savedRunInfo(), game.saveRun()
game.choiceIds(), game.chooseNode(id), game.enterNode(id), game.completeNode()
game.startBattle(node, extra?), game.clearBattle(), game.finishBattle()
game.openReward(rounds, rare), game.takeReward(i, replaceIndex = -1)   // i = -1 でスキップ
game.shopBuy(i, giveRef?, replaceIndex?), game.shopLeave()
game.restHeal(), game.restUpgrade(kind, index)
game.eventChoose(i), game.eventContinue(), game.suspendToTitle()
```
衝突判定（星弾×敵、敵×ネム、敵弾×ネム、ピックアップ）は game.js。各エンティティは `x, y, r, dead`。
**突進の判定は weapons.js**（線分×円）。
game.js は 25 コンボごとに `game.slowMo`、`fx.shatter`、`audio.play('combo')`、`ui.cutIn?.('awake')` を呼ぶ。

### `src/characters.js`
```
export function drawNemu(ctx, x, y, o)
  // （ワールドのネムは src/render の NemuView が描く。drawNemu は 2D 用に残す）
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
  update(dt, game), hurt(amount, game, source), heal(amount), get lightRadius()
}
export function drawPlayerOverlay(ctx, game)   // 突進の届く範囲（renderer が GfxCtx で暗闇の上に描く）
```
**ネムの着せ替え口**（`game.renderer`）
```
setOutfit(spriteSet)   // {idle, run, dash?, hurt?: PIXI.Texture, footY, scale, feet?, anchors?}
                       //   dash 無し = run を伸ばす、hurt 無し = idle＋揺れ
setAccessory(anchor, texture | null, opts?)   // anchor: 'head'|'hand'|'waist'
```

### `src/weapons.js`
```
export class Bullet { x,y,vx,vy,r,damage,pierce,dead,crit,hitSet,homing,source, update(wdt, game) }  // 星のかけら弾
export class EnemyBullet { x,y,vx,vy,r,damage,dead, update(wdt, game) }
export function performDash(player, game, tx, ty)
export function updatePlayerWeapons(dt, player, game)
export function onKill(enemy, game, source)
export function onPlayerHurt(game)
```
連鎖爆発は 1 フレームの上限を設け、超過はキューで次フレームへ。

### `src/enemies.js`
```
export class Enemy { x,y,r,hp,maxHp,dead,xpValue,contactDamage,isBoss,type,
  update(wdt, game), takeDamage(amount, game, {x,y,crit,source}) }   // 本体の絵は src/render（Boss だけ draw(ctx) を GfxCtx で使う）
export function createEnemy(type, x, y, game)
export function drawTelegraphs(ctx, game), forEachThreatRim(game, put), drawEliteHalos(ctx, game), drawBossRim(ctx, game)
export const ENEMY_ART   // 色・各悪夢の描画関数・縁取り/弾の形（textures.js が焼き込みに使う）
export class WaveDirector { constructor(battle?); effT; elite; update(wdt, game) }
//   battle なし＝旧来の一本道（300 秒でボス）。battle あり＝実効時間 effT = battle.base + t で既存の曲線を引く。
//   kind 'elite' は 0.6 秒で ELITES の 1 体、'boss' は 1.2 秒でボス（HP は battle.bossHp）。
export const ELITES, ELITE_IDS   // 強敵（ぬし）：既存の悪夢を大きく・固く・技を足したもの。Enemy の o.elite で作る
```
悪夢は「止まった世界で読める」よう予備動作（テレグラフ）を明確に。

### `src/pickups.js`
```
export class Pickup { x,y,r,value,kind /*'xp'|'heal'*/,dead, update(wdt, game), collect(game) }
export const PICKUP_TIERS; export function drawXpSparkle(g, tier); export function drawHealArt(ctx, x, y, variant, phase)  // 焼き込み用
export function dropFromEnemy(enemy, game)
```

### `src/upgrades.js`
```
export const UPGRADES   // {id, name, desc(level), maxLevel, color, rarity, kind:'weapon'|'passive', base?, partner?, requires?, apply}
export const EVO_OF, EVO_PARTNER_OF, KIND_LABEL; export function kindOf(u), evoRecipeText(evo), requirementsMet(...)
export const SLOTS = {weapon:6, passive:6}; export function heldWeapons(game)
export function readyEvos(game)                    // わざ Lv4 ＋ 相方のおまもり（永続 or この戦闘）→ しんか できる
export function rollUpgrades(game, n = 3, {reroll, exclude, keep})  // 戦闘中のレベルアップ＝わざ。しんかが出せるなら先頭、なければ「しんかへの道」のわざ（.pin）
export function applyUpgrade(game, upgrade, quiet = false); export function evoHint(u)
```

### `src/run.js`（Phase B・ラン）
```
FLOORS=10（＋ボス）, LANES=4, SLOT_MAX=6, BATTLE_TIME=60, BOSS_HP, floorBase(f), ELITE_HP_MUL(f), CURSES, EVENTS
generateMap(seed)  // 交差しない 4 本の道。マスの種類のルール：1 階は戦闘、ボス前は休憩、強敵・休憩は 4 階から、お店は 3 階から、同じ特殊マスは続かない
newRun(seed) / serialize / deserialize   // localStorage 'nemu-stardust-run'（save.js）に JSON で保存
choices(run), nodeById, permLevels, slotOf, canTake → 'up'|'new'|'full'|'max'（おまもりだけ）, takeUpgrade(run, u, replaceIndex) → {ok, evoFor}
rollPerm(run, n, {rare, exclude, noPath, reroll, keep}) → おまもりの配列（.pin＝しんかへの道の札）, rollShop(run), battleConfig(run, node), applyBuild(run, game, applyFn)
SHEEP_START=1, SHEEP_MAX=3, sheepCap(run), addSheep(run, n), noteWeapons(run, levels)（よく使うわざ）, evoPathStep(run)
// セーブ v2。v1 は deserialize で移行（わざの枠は捨てる、net → lantern）
```
### `src/special.js`（必殺「おやすみの流れ星」）
```
GAUGE_MAX=100, RING_T=0.8, BELL_GAP, AUTO_LATE=0.25, WIN={perfect:0.08, good:0.18}, GRADES, SPECIAL_MUL
newSpecial(), isReady(game), addGauge(game, n), requestSpecial(game) → 'fired'|'queued'|'empty'|'none'|null
updateSpecial(game, dt, pressesAgo)   // 世界は止まる。押した時刻（実時間・イベントの timeStamp）で判定。リングも実時間で進む（game.fixedStep のときは dt）
ringState(A, r)                       // 描画用
```
### `src/view.js`
```
safeArea()（--sa-* を読む、最低 12dp）, hudLayout(game) → {k, special:{x,y,r,vr}, pause:{…}, top, bottom, left, side}, isTall, cameraOffsetY
```
### `src/runui.js`（Phase B・ラン画面）
`RunUI`：地図・報酬・お店・休憩・イベント・ビルド一覧を 2D オーバーレイに描く。`draw(ctx, state)`、`action(input)`（タップ／クリック／キー）。
上にタイトル・星明かり・おまもり 6 枠の一列・ひつじ。カードは下から積む。いっぱいのときは下からのシート（えらぶ → 確定）。進化のヒント（「この おまもり があると『A』が『B』に しんか できる」）。地図はえらべる段が ~70% の高さ、指でなぞると上下にずれる、下に「ここへ すすむ」。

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
  // fx.js はシミュレーションのみ（パーティクル・光源・揺れ・品質）。絵は src/render/fxview.js と world.js が描く
  buildLit(game)              // 毎フレーム描画前：光の届く範囲を作る（isLit で使う）
  isLit(x, y, pad)            // 光の中か（暗闇の中の悪夢は目だけ見せる）
  tickScreen(game)            // 画面座標の「z」と光の粒の生成（描画は ScreenFxView）
  // 品質（自動調整）
  setQuality(mode)            // 'auto'（既定）|'high'|'mid'|'low'。設定画面から呼ぶ
  quality -> {mode, level 0..2, name, frameMs}   // 解像度は下げない（WebGL 移行で廃止）
  lowFx                       // true のとき他モジュールも重い装飾（shadowBlur・ctx.filter・大きなグラデ）を省く
}
```
**演出の負荷と自動品質調整**
- FX は実フレーム間隔の移動平均（`fx.frameMs`）を見て、プレイ中に 24ms（約 42fps 未満）が 0.6 秒続くと品質を1段下げ、18.5ms 未満が数秒続くと1段上げる（上げ下げを繰り返すと待ち時間が倍々に伸びる）。下げても速くならない場合（省電力モードの 30fps 固定など）は元に戻し、その速さを基準にする。最後の自動レベルは localStorage `nemu.fxQuality` に保存。
- 段階ごとに変わるもの：パーティクル上限（2000/1000/450）と生成数倍率（1/0.6/0.35）、暗闇を切り抜く光の数（14/9/5）、光の色かぶせ（8/4/2）、星明かりの縁の粒、地面のきらめき密度、遠景の星（low で無し）、流れ星のグラデ、衝撃波の太い光、浮き文字の上限、暗闇の中の目の数。
- 段階に関係なく常に軽くしたもの：全画面の色かぶせ（ビネット・時間停止のもや・低HP・フラッシュ）を半解像度の暗闇 RenderTexture にまとめて描く。花びら・羽・星明かりの色かぶせは焼き込んだスプライト。地面チャンクは視界の外周を1フレーム1枚ずつ先に作る（新しい地面に入ったときの引っかかり対策）。
- 性能テスト：`node tests/perf.mjs [秒=6] [CPU減速=4] [auto|high|mid|low]`（390×844・DPR3・CPU 4倍減速、悪夢 300 体＋演出を強制）。描画区間ごとの JS 時間（bg/enemies/pickups/fxWorld/light/threats/playerFx/glRender/hud）と 1 フレームの draw call 数を出す。`ABLATE=区間` でその区間を止める、`QS='?aa=0'` で URL クエリ、`EVAL='式'` で計測前に任意の設定。headless はソフトウェア GL（SwiftShader）なのでフレーム間隔は実機より大幅に悲観的。JS 時間と draw call 数を見る。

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

## 描画順
**WebGL（`#world`、src/render/renderer.js）** 下から：
空のグラデ（画面） → [ワールド＝カメラ＋揺れ] 星雲・遠景の星・月 → 夢の地面 → 地面のきらめき → 星のかけら（XP）・回復 → 悪夢（＋ボス・HP バー） → 星のかけら弾 → ネムの足元の光・残像・爆発の輪・流れ星 → ネム → モフ → 演出（星の帯・衝撃波・花びら・星屑・浮き文字、加算）
→ [画面] 光と闇（半解像度の暗闇 RT ＋加算の光・闇の中の目） → [ワールド] 危険の層（テレグラフ → 縁取り → エリートの輪・ボスの縁 → 敵弾 → 突進の届く範囲）＝暗闇より上で常に読める
→ [画面] 時間停止の z と光の粒
タイトル・ギャラリーでは WebGL は一度空にして休む。

**Canvas 2D（`#game`、game.js）**：クリア → ui.drawHUD・スティック → 状態別画面（タイトル・レベルアップ・ポーズ等）

## 色
- 夜空: #0b0a1f 〜 #1a1640、ネム: ラベンダー #cbb8f0 / 白 #fbf7ff / 頬 #f5b5c8、星: #fff6d8 / #bfe3ff、悪夢: 墨紫 #2a1f3d + 目 #ff6b8a
- 全体に「淡い・柔らかい・ふわふわ」。強い原色は避ける。

## バランス目安
- 移動 230px/s、突進距離 260px、ダメージ 30、チャージ 3、回復 1.2 秒/個（世界時間）
- 雑魚 HP 20〜60（時間で `hpMulAt(t)` 倍）。湧き・HP・速度・接触ダメの時間曲線は `enemies.js` の `spawnRate` / `hpMulAt` / `spdMulAt` / `dmgMulAt`
- （Phase B 以降はラン側の値が優先：下の「Phase B 実装メモ」）ボス HP 36000（旧・一本道）。突進ダメージ 1.5 倍、連鎖系（欠片・爆発・雷・軌跡）0.6 倍。目安の撃破時間 40〜140 秒
- 5 分時点のレベル目安 32〜37。ブレイクは 2 分前後
- バランス確認: `node tests/balance.mjs [runs] [policies] [seedBase]`
- 必要XP: `5 + n*4 + n^1.5`、敵の同時最大 ~300、最小 timeScale 0.04

## テスト
`node tests/smoke.mjs [秒] [スクショパス]` — Playwright で自動プレイ、コンソールエラー無しを確認（headless の GL ドライバの「GPU stall due to ReadPixels」は無視）。流れ星（タイミング押し）・ねがえり・ひつじの引き直し・二段階の決定も確かめる。
`node tests/touch.mjs` — Pixel 7 のタッチ（DevTools の touch イベント、各イベントに時刻つき）：なぞる移動、離すと停止、はじく突進、跳ね返りと端からのはじきを無視、流れ星ボタンのタップ／滑らせたらスティック、3 つめの鈴のタップ。headless のソフト GL が遅いのでピクセル比は 1（`DPR=2.625` で実機と同じ）。
`node tests/screens.mjs <出力先>` — 縦 412×915 の全画面と PC のスクショ。
`node tests/perf.mjs` — 上記「演出の負荷」参照。

## 今後やりたいこと（ユーザー要望・2026-12-06）
- キャラ追加（ネム以外のプレイアブルキャラ）
- 着せ替え（衣装）とアクセサリ。ゲーム中のアイテム取得状況・強化構成で、ちびキャラ（と表情差分）の衣装・アクセサリが変わる
- 実装方針メモ: 衣装はスプライト一式（idle/run/表情）を衣装ごとに生成して差し替える。アクセサリは頭・手・腰などのアンカー位置に重ねる小さなスプライト。Pixi 描画層はキャラ＝「本体スプライト＋アクセサリ子スプライト」のコンテナとして作り、差し替えやすくしておく

## 描画まわりの補足（2026-12-06 Pixi 移行後）
- HUD（プレイ中）は WebGL の最上層 `src/render/hud.js`（HudView）。固定部分は `src/render/uiart.js` の Canvas 2D 描画を一度だけテクスチャ化、数字は BitmapText。
- 2D キャンバス（#game）はメニュー（タイトル・レベルアップ・ポーズ・リザルト・おもいで）専用。`ui.drawOverlay(ctx)` が状態変化・入力時に再描画し、それ以外は 30fps（ポーズ 15fps）に間引く。プレイ中は空。`ui.drawHUD` は廃止。
- ネムの絵: `drawNemuPortrait`＝全身（足元が (x,y)、高さ h）、`drawNemuFramed(ctx,cx,cy,head,expr,t)`＝顔中心を (cx,cy) に合わせた寄り。manifest の `framing {faceX, faceY, headH}` を使う（旧 `faceY` は無視）。
- 色: 危険＝`#ff3355`、縁取り＝`#14040e`、遠い雑魚の縁＝ワイン `#c2416b`（rim 種別 'w'）。闇の外の悪夢は「目＋縁取り」が見える。
- 明るいフラッシュは白い幕ではなく「闇を持ち上げる」表現。光が 32% 未満で世界にだけ彩度低下フィルタ（脅威は色を保つ）。
- ダメージ数字は近くの同色をまとめて合計表示、画面上限あり（無双中は少なく・小さく）。`fx.musouK()`＝無双度 0..1。`fx.isLit(x,y,pad)`＝光の中か。
- perf: `tests/perf.mjs` のセクションに `hud` / `overlay`。

## v2 方針（2026-12-07 レビュー反映）
### レビュー要点
- 突進の気持ちよさ 8/10。PC 操作は良好、スマホのタップ突進は厳しい。重さは問題なし。キャラデザ・雰囲気・音声は好評。
- 時間停止が戦略に結びついていない。強化が無制限でビルドを考えない。進化に気づけない。ボスが硬すぎる（10分で2割）。5分は長い。
- 敵弾・経験値・自分の攻撃の見分けがつかない。
### 決定事項
- **スマホ突進＝スワイプ**: 方向のみ（距離は最大固定）。仮想パッド移動はそのまま。
- **着地効果**: ノックバック＋小衝撃波を標準装備。強化で育てる。将来キャラごとに着地効果が違う。
- **ラン構造（スレイ・ザ・スパイア寄り）**: マップのマスを進む。1戦≒1分、1周≒15分。マス＝戦闘・強敵・お店・休憩・「？」イベント・ボス。マスの合間で中断・再開できる（セーブ）。
- **強化は二層**: 戦闘中レベルアップ＝その戦闘だけの一時強化（無双の快感）。戦闘後の報酬・お店・休憩＝周回を通した永続ビルド。所持枠は武器系6＋補助系6。進化条件は画面で見えるようにする。
- **単体火力**: 単体向け強化（貫く一撃・強敵特効・溜め突進など）を追加。ボス HP は 1 分戦闘の構造に合わせて再設計。
- **時間停止を戦略に（3本柱）**:
  1. 突進予約: 止まっている間に突進ルートを複数本描き、動いた瞬間に連続実行。
  2. 未来視: 止まっている間だけ、敵の次の動き・弾道・攻撃予告が薄く見える。
  3. 時間のルールを持つ敵: 例）ネムが止まると強くなる、動くほど膨らむ、時間停止中にだけ壊せる盾。
- **日常・設定**: 周回の合間の拠点「おへや」（ネムの寝室）で日常シーン・着せ替え・おもいでを見る。実績で「ネムの日記」のページが開き、なぜ夜に闘っているのかが少しずつ分かる。
### 実装フェーズ
- A: スワイプ突進＋着地効果／見分け（敵弾・経験値・自分の攻撃）
- B: ラン構造（マップ・1分戦闘・報酬・お店・休憩・イベント・セーブ）＋強化二層・所持枠・進化の可視化・単体火力・ボス再設計
- C: 時間停止の3本柱
- D: おへや・日記・日常シーン・着せ替え
### 周回・関係性（2026-12-07 追記）
- 1周＝一夜。周回ごとに日数が進み、朝の「おへや」でネムとの会話・距離感が毎日少しずつ変わる。
- 周回をまたぐ成長＝集めた通貨で基礎能力を少しずつ買う（ヴァンサバ寄り）。
- 転生（基礎能力を手放すリセット）: ネムはプレイヤーのことをほとんど忘れるが、人としての成長は残り、それが見て取れる。関係は一からだが前と同じではない。
- ある程度進むとエンディング。ビルドの方向性などでマルチエンド。
- 物語の中身はユーザーにもネタバレしない（詳細は別ファイル、チャットで説明しない）。
### 世界観・関係性の補足（2026-12-07 追記）
- 通貨（お金）は世界観に合わないので使わない。周回をまたぐ成長は別の形にする。
- プレイヤーの立ち位置＝ネムのイマジナリーフレンド。プレイヤーは彼女の成長を見守る。
- 転生は物語のイベントとして起きる。切ない・独り立ちしていく方向。
- 整合性を最重視。ネムの根本の性格からありえないルートやエンディングは作らない（どのエンドも「この子ならそうなる」と思えること）。
### 周回をまたぐ成長・関わり方・エンディング（2026-12-07 追記）
- 周回をまたぐ成長＝ネムが抱える困難への「対処の仕方」を少しずつ学んでいくこと（形はおまじない・物・時間などを組み合わせて設計）。
- プレイヤーの関わり＝基本は見守る。ネムが「あなた」の存在を自分なりに解釈して話しかけてくる。返事の選択でエンディングを左右させない（見たいエンドのために不本意な選択を強いない）。
- エンディングの分岐＝ビルドの方向性（どんな強さで夜を越えたか）でネムの成長の形が変わる。
- 「切なく、独り立ちしていく」は参考程度の方向性。
### キャラデザの視点（2026-12-07 追記）
- ネムは「我が子のような視点で見守れる」キャラにする（プレイヤー＝イマジナリーフレンドとして成長を見守る立ち位置と一致させる）。
- 衣装は部屋着（ネグリジェ）として自然な範囲のまま。わざわざ色気を強調も削除もしない。
- 見た目の年齢感＝今のちびキャラのまま年齢ははっきりさせず、少女らしく守ってあげたくなる感じを強める。
- 距離感＝「あなた」への信頼と甘えが強く、恋人と勘違いしそうなくらい懐いている。ただし性的な描写・示唆はしない（心の距離の近さで表現する）。
- 衣装は今のイラスト程度が自然（現状維持）。
- キャラを追加する場合、性格はキャラごとに変える（ネムの距離感・甘え方を全員に当てはめない）。

### スマホ操作（2026-12-07 実装）
- 最初に 14px 以上動いた指＝仮想スティック（移動）。他の指はスワイプ専用。指を離した時点で「シュッ」と判定したら、その方向へ最大距離で突進（`src/input.js` の `FLICK` 閾値）。プレイ中のタップはポーズボタン以外なにもしない。
- 着地: 全突進の終点でノックバック＋小衝撃波（`landRadius` / `landDamage` / `landKnockback`、ボスは押さない、敵弾を消す）。強化「ぽふんと着地」「まくらドスン」。

## Phase B 実装メモ（2026-12-07）
- **一夜＝地図**: 10 階＋ボス。4 本の道が枝分かれ（交差なし）。シードは run に保存。地図は縦長なら下→上、横長なら左→右。タッチは「選ぶ→もう一度タップで進む」、PC はクリックで進む（←→/Enter も可）。
- **戦闘**: 通常 60 秒で終わり（時間で勝ち）。強敵＝ぬし 1 体を倒せば勝ち（おともは少なめ）。ボス＝夜明けの悪夢（HP `BOSS_HP`）。難しさは階ごとの実効時間 `floorBase(f) = f*26` 秒を既存の曲線に足して作る。
- **二層の強化**: 戦闘中のレベルアップはその戦闘だけ（必要 XP は旧来の 1.6 倍）。戦闘後の「ゆめのおくりもの」（3 つから 1 つ、強敵は 2 回）・お店・休憩で永続ビルド。枠は わざ 6／おまもり 6。いっぱいなら入れ替えか「なにも とらない」。
- **進化**: 「わざ A を最大 ＋ おまもり B を所持」。準備ができた瞬間にトースト、所持枠に「しんか」札、次の報酬の先頭に必ず出る。休憩の「ゆめを あたためる」でも進化できる。
- **しんかへの道（2026-12-07 追記・狙えば毎晩届く）**: 報酬・お店の 3 枚には、いちばん進化に近いわざの「次の一歩」（わざ +1、最大なら相方のおまもり）が必ず 1 枚入る（`evoPathStep` / `evoPaths`、`src/run.js`）。わざを 1 つも持っていなければ、わざが必ず 1 枚入る。「？」のランダム強化（`gainRandom` / `upgradeRandomOwned`）も次の一歩を優先。必要な手数は 5（わざ Lv1→4 ＋ 相方）、永続の選択は一夜で ~10 回。ためぎゅっ（作り直し予定）は保証の対象外（ふつうの重みでは出る）。
- **ボスへの槍**: つらぬく一撃のボスへの倍率 0.75（`BOSS_RESIST.lance`、enemies.js）、ほうき星のひと突きは「槍 2 本」だけ（強敵・ボス +15% は外した）。槍のビルドが狙えば毎回そろうため、ボス撃破が 45〜55 秒まで縮んでいた。
- **単体火力**: つらぬく一撃（突進のあと強敵・ボス優先で追尾の槍）、ためぎゅっ（止まって溜めると次の突進が強く）、おおものねらい（強敵・ボスへのダメージ増）。ボスは形態変化のあと 2.6 秒ふらつき（被ダメ 1.6 倍）。
- **お店**: お金はなし。とりかえっこ：代価は「もっているものを 1 つ手放す」「星明かりの最大 -15」「呪い 2 戦」のどれか。
- **休憩**: 星明かり 40% 回復 か 所持の強化を 1 つ +1。
- **「？」**: 物語を語らない短い夢の場面と、ゲーム上の取引（8 種）。
- **星明かり**: 戦闘間で持ち越し（戦闘後 15% 回復）。
- **中断**: マスを終えるたび・マスに入るたびに保存。戦闘中にやめたら、その戦闘ははじめから。タイトルに「つづきから」。
- **目安（tests/balance.mjs の human ボット）**: 戦闘 60 秒、強敵 30〜45 秒、ボス撃破 65〜130 秒、一夜 13〜17 分（メニュー時間の見積もり込み）。
- **進化の到達（2026-12-07・20 夜ずつ、`node tests/balance.mjs 20 aim,human,casual`）**: aim（最初のわざの進化を狙い続けるボット）＝進化 90%（ボスまで着いた夜は 18/18）、はじめての進化は 5〜7 階（平均 5.8）、勝ち 15/20、ボス撃破 45〜155 秒（平均 93）。human＝進化 90%（5〜7 階）、勝ち 14/20、ボス平均 101 秒。casual（でたらめに選ぶ）＝進化 25%（9〜10 階）、勝ち 4/20（強敵・序盤の戦闘で負ける＝「適当だと負ける」はそのまま）。一夜 14 分前後。ボス撃破が 60 秒を切るのは槍＋別の進化、120 秒を超えるのはわざ 1 つだけのねむりひめ（流星雨）など、ビルドが細いとき。
- ボット：`aim`＝human と同じ操作で、いちばん近い進化の道の札・休憩・お店を優先し、進化するまでは「？」より戦闘を選ぶ。`aim:<わざ id>`＝そのわざ Lv1 を持って始める（特定の進化の確認用）。
- Phase C 用のフック：`game.battle`、`WaveDirector.effT`、`Player.chargeLevel`（止まっている間に貯まる）。

## 一本指の作り直し 実装メモ（2026-12-08、案 A）
- **わざ と おまもり**: わざ（武器）は戦闘中のレベルアップだけで手に入り、戦闘ごとにリセット（最大 Lv4・6 枠）。おまもり（パッシブ）は報酬・お店・休憩・「？」だけで、一夜ずっと残る（6 枠、いっぱいなら入れ替え か なにも とらない）。鈴・星は おまもり。ランタンが網を吸収。
- **しんか**: 戦闘の中で起きる。わざ Lv4 ＋ 相方のおまもり → 次のレベルアップの先頭に しんか、選ぶとカットイン「しんか！」。カードにレシピを表示。相方のおまもりを持っていれば、その道のわざが必ず 1 枚（📌 しんかへの道）。報酬にも「よく使う わざ」の相方が 1 枚入る。
- **ねがえり**（レベルアップの引き直し）：1 戦 1 回、強敵・ボス 2 回。ピンの札は残す。
- **ひつじ**（報酬・お店の引き直し）：はじめ 1、上限 3（ひつじ数え ＋1、ひつじ数えは突進の回復も残す）。休憩 ＋1、強敵 ＋1、ひつじのイベント ＋2、「なにも とらない（🐑 ＋1）」、お店の入れかえは 1 回の来店に 1 度。
- **休憩**: 星明かり回復 か おまもり 1 つ +1（どちらも 🐑 ＋1）。
- **ペース**: 必要 XP に階の倍率 `xpMul = 1/(1 + 0.15·floor)`。後半の階はレベルアップの前払い（戦闘 min(3, ⌊f/3⌋)、強敵 2+⌊f/4⌋、ボス 3）。レベルアップは移動中・突進中・必殺中は開かず、止まったときか 0.6 秒後に開く（開いた直後 0.35 秒はタップを受けない）。BOSS_HP 20000 → 34000（わざが毎戦リセットされ、戦闘中に しんか まで育つため）。
- **画面**: カメラはネムを高さ 45% に。指の下に隠れた危険は画面下端に赤い三角。HUD は上の帯（わざアイコン 1 列・最大 12＋n、その下に「時間がとまってる」）。
- **ボット（`node tests/balance.mjs 12 aim,human,casual`、縦 390×844、12 夜ずつ）**: human 勝ち 67%（目標 55〜70）、casual の最初の強敵までに負け 42%（30〜50）、通常戦 60 秒、ボス撃破 aim 平均 90 秒・human 99 秒（60〜120）、ボスへのダメージの流れ星の割合 10%（9〜16）、通常戦のレベルアップ 8.2 回（5〜11）、aim の しんか 92% の夜（≥90）、ボス戦の被ダメのうちボス本体 50%（≥30）。casual はボス撃破 190 秒・勝ち 33%（でたらめに選ぶと しんか 58%）。
