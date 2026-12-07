# ネムと星屑の夜

**ネムが動いているあいだだけ、夜の時間が流れる。**

星空と月の夢の世界で、眠たげで甘えん坊な女の子「ネム」が、抱えたまくらとぬいぐるみの「モフ」で悪夢を払うブラウザゲームです。
儚く見えて、実はとても強い。止まった夜空で悪夢の配置を読み、ぎゅっと突進して群れを一気に払いましょう。
星のかけらを集めて強化を連鎖させ、5 分後に現れる「夜喰い月」を倒せば夜明けです。

> **このゲームは AI で生成しています。** プログラム・効果音/BGM・文章は AI コーディングエージェント（Claude Code）が、ネムのイラストは画像生成 AI（Animagine XL 4.0）が生成したものです。

## 遊び方
**ブラウザで遊ぶ（スマホ縦画面・オフライン対応）:** https://shinaaaaa.github.io/claude-game/
（一度開くとオフラインでも遊べます。スマホではホーム画面に追加するとアプリのように起動できます）

ローカルで遊ぶ場合:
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
| おもいで（ギャラリー） | G |

スマホ: 画面のどこかを押してドラッグで移動（スティック）、タップで突進。

## 開発
- 依存なしの素の JavaScript + Canvas 2D / WebAudio（音はすべてコードで合成）
- 設計: [DESIGN.md](DESIGN.md)
- スモークテスト: `node tests/smoke.mjs [秒] [スクショ.png]`（Playwright が必要）

## ネムの立ち絵（画像生成）
`assets/nemu/` の立ち絵・ちびキャラは `colab/nemu_lab.ipynb`（ジョブ待ち受け型の画像ラボ）で生成しています。
Claude が `nemu-lab` ブランチに生成の注文（`jobs/*.json`）を置き、Colab がそれを生成して結果（`results/<番号>/`）を返します。
ノートブックは `tools/mklab.py` から生成しています（`python3 tools/mklab.py` で再生成。直接は編集しないでください）。

**最初の一回だけ：トークンを Colab のシークレットに登録**
1. GitHub で Fine-grained token を作る（対象: このリポジトリだけ／権限: Contents: Read and write）
2. Colab の左端の **鍵のアイコン（シークレット）** → 「新しいシークレットを追加」
3. 名前 `GITHUB_TOKEN`、値にトークンを貼り、**「ノートブックからのアクセス」をオン**

**毎回の使い方**
1. [Colab で開く](https://colab.research.google.com/github/shinaaaaa/claude-game/blob/main/colab/nemu_lab.ipynb)
2. **「ランタイム」→「すべてのセルを実行」** を押して、あとは放置（タブは開いたまま）。トークン入力などの操作は不要です。
3. 止めたいときは、いちばん下のセルの ■ を押します。

- GPU は無料の **T4 で OK**（L4 ならより速い）。T4 では省メモリ設定に自動で切り替わり、メモリ不足になっても設定を下げて自動で再挑戦します。
- 注文が失敗しても `results/<番号>/error.txt` に記録して次の注文に進みます。動作状況は `status/worker.json` で確認できます。
- 露骨な表現・子どもに見える絵を避ける指定と枚数・サイズの上限は、注文の内容に関係なく常に適用されます。

ゲームは `assets/nemu/manifest.json` に画像が登録されていればそれを使い、無ければプログラム描画の立ち絵を使います。
**Windows から放置運転（ブラウザ不要）**: WSL と Colab CLI で GPU の確保からトークン入力まで自動化できます → [tools/colab-wsl/README.md](tools/colab-wsl/README.md)

旧版の `colab/nemu_portraits.ipynb`（上から実行すると7表情の立ち絵を `nemu-art` ブランチにプッシュ）も残してあります。

## ライセンス
- ソースコード等: [MIT License](LICENSE)
- `assets/nemu/` の画像は Animagine XL 4.0（CreativeML Open RAIL++-M License）で生成した AI 生成画像です。モデルのライセンス条件にも従ってください。
