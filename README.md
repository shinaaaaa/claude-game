# ネムと星屑の夜

**ネムが動いているあいだだけ、夜の時間が流れる。**

星空と月の夢の世界で、眠たげで甘えん坊な女の子「ネム」が、抱えたまくらとぬいぐるみの「モフ」で悪夢を払うブラウザゲームです。
儚く見えて、実はとても強い。止まった夜空で悪夢の配置を読み、ぎゅっと突進して群れを一気に払いましょう。
星のかけらを集めて強化を連鎖させ、5 分後に現れる「夜喰い月」を倒せば夜明けです。

## 遊び方
```bash
python3 -m http.server 8000
# ブラウザで http://localhost:8000 を開く
```
（ES Modules を使うため、`file://` ではなくローカルサーバ経由で開いてください）

## 操作
| 操作 | キー |
|---|---|
| 移動（時間が流れる） | WASD / 矢印キー |
| ぎゅっと突進 | 左クリック / Space |
| レベルアップ選択 | 1 / 2 / 3 / クリック |
| ポーズ | P / Esc |
| ミュート | M |

## 開発
- 依存なしの素の JavaScript + Canvas 2D / WebAudio（絵も音もすべてコードで生成）
- 設計: [DESIGN.md](DESIGN.md)
- スモークテスト: `node tests/smoke.mjs [秒] [スクショ.png]`（Playwright が必要）

## ネムの立ち絵（画像生成）
`colab/nemu_portraits.ipynb` を Google Colab（L4 または T4 GPU）で開き、上から順に実行すると、ネムの立ち絵（7表情・背景透過）を生成して `nemu-art` ブランチにプッシュします。
ゲームは `assets/nemu/manifest.json` に画像が登録されていればそれを使い、無ければプログラム描画の立ち絵を使います。

[Colab で開く](https://colab.research.google.com/github/shinaaaaa/claude-game/blob/main/colab/nemu_portraits.ipynb)
