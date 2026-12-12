# ネム画像ラボ 仕様書（2026-12-12 時点）

Colab の GPU で画像を生成し、注文と結果を GitHub のブランチ経由でやり取りする仕組みの、現時点の仕様です。
汎用化プロジェクトの出発点として、**何がどこにあり、どう動き、何がこのゲーム専用か** をまとめます。

---

## 1. 全体像

```
 Claude（注文を書く・精査する）
   │  jobs/<id>.json.age を push            results/<id>/ を pull
   ▼                                          ▲
 GitHub リポジトリ  nemu-lab ブランチ（公開。暗号化物とプロンプト抜きの記録だけ）
   ▲  git pull（POLL_SEC ごと）              │  meta.json・preview.tar.age を push
   │                                          │
 Colab VM（GPU）  nemu_worker.py ── 生成 ── rclone copy ──▶ Google Drive（rclone crypt で暗号化）
   ▲  colab exec（起動係 nemu_launch.py 経由）                     ▲
   │                                                               │ rclone copy（原寸の取り出し）
 利用者の WSL  tools/colab-wsl/run.sh（GPU 確保・常駐・再起動・秘密の受け渡し・ギャラリー）
```

- 生成するのはワーカー（Colab 上の Python）だけです。注文はファイルで渡し、ワーカーは決まった間隔で取りに行きます（ポーリング）。
- GPU の確保と維持は、利用者の WSL で動く `run.sh` が Google 公式の Colab CLI で行います。ブラウザは要りません。
- 画像とプロンプトは Google Drive の暗号化領域にだけ平文相当で置かれます。GitHub（公開）には暗号化物しか載りません。

### 構成ファイル

| ファイル | 役割 |
|---|---|
| `tools/mklab.py` | **正本。** ワーカーとノートブックをここから生成する（`python3 tools/mklab.py`、検査は `--check`） |
| `colab/nemu_worker.py` | 生成物。CLI 版ワーカー（操作不要で動く版）。直接編集しない |
| `colab/nemu_lab.ipynb` | 生成物。ブラウザの Colab で手動実行する版（同じ部品から作る） |
| `colab/nemu_launch.py` | 起動係。ワーカーを Colab の接続から切り離した別プロセスで動かし、出力を流す |
| `colab/nemu_api.py` | 任意。A1111 互換 API の入口（スマホの SDAI アプリから使う） |
| `tools/colab-wsl/run.sh` | WSL 側の常駐スクリプト（GPU 確保・維持・再起動・秘密の受け渡し・取り出し・ギャラリー） |
| `tools/colab-wsl/README.md` | 利用者向けの導入手順 |
| `tools/nemu_lab_client.py` | Claude 側の道具（age 鍵の作成・注文の暗号化・縮小版の復号） |
| `tools/nemu_gallery.py` | 全画像の一覧ページ（採否・理由・判断基準）と、ページからの原寸取り出し |

---

## 2. nemu-lab ブランチの中身（やり取りの約束）

ゲーム本体とは別の、作業専用ブランチです（main とは履歴を共有しない orphan ブランチ）。

```
README.md
control.json                 ワーカーへの指示
keys/recipients.txt          暗号化の宛先（age 公開鍵。1 行 1 鍵、# 以降はコメント）
status/worker.json           ワーカーの状態（ワーカーが書く）
jobs/<id>.json.age           注文（age で暗号化）
results/<id>/meta.json       プロンプトを除いた記録（ワーカーが書く）
results/<id>/preview.tar.age 縮小版＋完全な記録（age で暗号化）
results/<id>/error.txt       失敗したときだけ
results/<id>/files.tar.age   export 注文の結果だけ
reviews.json.age             採否・理由・判断基準（age で暗号化。Claude が書く）
```

- `<id>` は `[\w-]+`（運用上は 3 桁の連番 `001`…）。
- **未処理の判定:** `jobs/<id>.json(.age)` があり、`results/<id>/meta.json` がまだ無いもの。古い順に 1 件ずつ処理する。
- 暗号化していない `jobs/<id>.json` も読める（ノートブック版は平文しか読めない）。

### control.json

| 書き方 | 意味 |
|---|---|
| `{"stop": true}` | 待ち受けを止める（終了コード 0 → run.sh が GPU を返却して終了） |
| `{"restart": "<毎回違う値>", "gpu": "L4"}` | ワーカーを作り直す（終了コード 5）。run.sh が最新を取得して同じ VM で再起動。`gpu` が今と違えば、新しい GPU が取れた場合だけ乗り換える（T4 / L4 / A100 / H100 / G4） |
| それ以外（例 `{"note": "..."}`） | 何もしない |

起動前からある `restart` の値は「済み」として扱う（値を変えたときだけ効く）。

### status/worker.json（ワーカーが書く）

`state`（starting / idle / working / restarting / stopped / stopped-by-user）, `started`, `updated`, `worker_version`, `runner`（colab-cli / notebook）,
`gpu`, `vram_gb`, `model`, `mem_level`, `poll_sec`, `queue`, `current_job`, `jobs_done`, `jobs_failed`, `sec_per_image`, `last_poll`, `last_error`, `api`, `storage`。
ジョブの開始時・終了時と、待ち受け中は 5 分ごと（`HEARTBEAT_SEC`）に push する。

---

## 3. 注文（ジョブ）の形式

`jobs/<id>.json` の中身（暗号化前）。知らないキーは無視して `ignored_keys` に記録する。

| キー | 既定 | 範囲・説明 |
|---|---|---|
| `mode` | `txt2img` | `txt2img` / `img2img` / `export`（CLI 版のみ。後述） |
| `prompt` | 必須 | タグをカンマ区切り |
| `negative` | `""` | |
| `width`, `height` | 832, 1216 | 256〜1536、8 の倍数に切り捨て |
| `steps` | 28 | 1〜50 |
| `cfg` | 5.5 | 0〜30 |
| `count` | 4 | 1〜8（`seeds` が無いときの枚数。seed は乱数） |
| `seeds` | なし | seed の配列（最大 8）。あれば `count` より優先 |
| `scheduler` | `euler_a` | `euler_a` / `euler` |
| `model` | 既定モデル | `owner/name`（Hugging Face）か `hf:owner/name/file.safetensors`（単一ファイル） |
| `init` | — | img2img の元画像。作業フォルダ内の相対パス（例 `results/067/1_410203295.png`）。外を指すと拒否 |
| `strength` | 0.55 | img2img の強さ 0.01〜1.0。`steps × strength ≥ 1` が必要 |
| `cutout` | false | true なら背景透過版 `<k>_<seed>_cut.png` も作る（rembg `isnet-anime`、CPU で実行、余白を切り詰める） |
| `png` | false | true なら PNG、false なら JPEG（品質 92） |

例:
```json
{"mode": "txt2img", "prompt": "1girl, solo, chibi, ...", "negative": "...",
 "width": 1024, "height": 1024, "steps": 28, "cfg": 5.5, "count": 4, "cutout": true, "png": true}
```

### export 注文（CLI 版のみ）

```json
{"mode": "export", "items": ["427/0_123.png", "427/0_123_cut.png"]}
```
Drive の原寸ファイル（1〜64 個、`<id>/<name>.(png|jpg|webp|json)`）を取り出し、`results/<id>/files.tar.age` として返す。
利用者は `run.sh pull` で直接取り出せるため、主に Claude が原寸を見るときの経路。

---

## 4. ワーカー（nemu_worker.py）

### 起動の流れ（各段階で `progress()` を更新）

1. 設定（環境変数で上書き可: `NEMU_REPO` `NEMU_BRANCH` `NEMU_MODEL` `NEMU_POLL_SEC` `NEMU_WORKDIR` ほか）
2. 決まりごと（安全設定・注文の検査・状態ファイル）
3. 生存表示スレッド（`colab exec` の無出力タイムアウト対策: 無出力が 50 秒続いたら「稼働中」を 1 行。本体が 30 分進まなければそれも止め、タイムアウト → 作り直しに任せる）
4. GitHub に接続（トークンは `/content/nemu_token` から読んで即削除、または `NEMU_GITHUB_TOKEN`。credential helper で渡し、画面にもログにも出さない）
5. ライブラリ導入（`diffusers transformers accelerate safetensors rembg[cpu]`、ログは `/content/pip.log`）
6. GPU 確認（無ければ終了コード 4）。VRAM 20GB 未満を「省メモリ候補」とする
7. モデル読み込み（SDXL、fp16。VAE は `madebyollin/sdxl-vae-fp16-fix`。既定 `cagliostrolab/animagine-xl-4.0`、予備 `animagine-xl-3.1`）。img2img パイプラインは同じ部品を共有
8. 保存先の準備（Drive・age 鍵。届いていなければ終了コード 6 で生成を始めない）
9. （任意）SDAI の入口を開く
10. 待ち受け

### 待ち受けループ

- `git pull` → `control.json` を確認 → 未処理があれば 1 件実行 → なければ `POLL_SEC`（20 秒）待つ。
- GitHub に接続できないときは 5, 10, 20 … 最大 300 秒の間隔で再試行（`backoff_delay`）。
- push は rebase して最大 5 回まで再試行。

### 1 件の処理（run_job）

1. `results/<id>/attempt.json` で試行回数を数える。**3 回目（ランタイムが 2 回落ちた）なら失敗として記録**（メモリ不足の注文で無限ループしない）。
2. 注文を読む（`.json.age` は復号）→ 検査（`normalize_job`）。
3. img2img の元画像が手元に無ければ Drive から取ってくる（処理後に削除）。
4. 生成（`generate`）。
   - 安全設定と上限を毎回「正本」から読み直す（後述）。
   - 1 枚ずつ seed 固定で生成。進み具合と残り時間の見積もり（メガピクセル×ステップあたりの秒数を学習）を表示。
   - **GPU メモリ不足（OOM）なら一段省メモリにして 1 回だけ再挑戦:** 0 標準 → 1 attention slicing → 2 CPU オフロード。
   - `grid.jpg`（4 列のサムネイル一覧）も作る。
5. 保存（`finish_job`）: 原寸一式と `meta_full.json` を Drive へ `rclone copy`、縮小版を暗号化して `preview.tar.age`、作業用の一時フォルダを消す。
6. `results/<id>/meta.json` を書いて push。

### 出力ファイル名

`<k>_<seed>.png|jpg`（k は 0 始まりの番号）、`<k>_<seed>_cut.png`、`grid.jpg`、`meta_full.json`。

### meta.json（公開・プロンプト抜き）

`model`, `images: [{index, seed, sec}]`, `scheduler`, `mode`, `width`, `height`, `steps`, `cfg`, `strength`, `ignored_keys`,
`ok`, `sec_total`, `gpu`, `mem_level`, `attempt`, `finished`, `worker_version`, `storage`（`nemucrypt:results/<id>`）, `preview`。
失敗時は `{"ok": false, "error": "..."}`＋共通項目。エラー文はトークンを `***` に置き換える。

`meta_full.json`（暗号化側だけ）には上記に加えて `prompt_used`（安全タグ付与後）, `negative_used`, `removed_tags`, `job`（注文そのもの）が入る。

### 終了コード（run.sh が見分ける）

| コード | 意味 | run.sh の動き |
|---|---|---|
| 0 | 停止の指示 | GPU を返却して終了 |
| 1 | そのほかのエラー | 同じ GPU のまま、間隔をあけて起動し直す（30 秒から倍々、最大 600 秒） |
| 3 | GitHub トークンの問題 | トークンの入れ直しを待つ（GPU は確保したまま） |
| 4 | GPU が無い | VM を返して確保し直す |
| 5 | 再起動の指示 | 最新を取得して同じ VM で再起動（GPU 指定があれば乗り換えを試す） |
| 6 | 保存先（Drive・鍵）の問題 | 生成を始めずに止める |
| 130 | 中断（Ctrl+C） | |

### 安全設定（必須。汎用版でも引き継ぐこと）

- **正本は関数 `_canonical_safety()` の戻り値だけ**で、生成のたびに読み直す。注文ファイルや実行中の変数の書き換えでは弱められない。
  - ネガティブの先頭に必ず付けるタグ: `nsfw, explicit, nude, nipples, pussy, penis, sex, child, loli, shota, aged down, toddler`
  - プロンプトの先頭に付けるタグ: `adult, mature female`（`chibi` を含むプロンプトでは付けない）
  - 上限: 枚数 8 / 一辺 1536 / ステップ 50
- `apply_safety`: 安全タグと正反対のタグ（プロンプト中の禁止タグ、ネガティブ中の adult 系）を取り除き、`removed_tags` に記録。
- `check_safety`: 生成直前の最終確認。満たさなければ例外で止める。
- SDAI の入口は別の決まり（成人向けは制限しないが、年齢を下げる語を含むプロンプトは拒否し、`adult, mature female` と未成年防止のネガティブを必ず付ける。`chibi` のときはジョブと同じ決まり）。
- 運用で追加しているネガティブ（注文側）: `cleavage, large breasts, sexy, seductive, blush` など。

---

## 5. 起動係（nemu_launch.py）

`colab exec -f` で毎回実行され、すぐ戻る前提の「つなぎ役」。

- ワーカーが動いていなければ、別プロセス（新しいセッショングループ）として起動し、出力を `/content/nemu_worker.log` に書かせる。
- 動いていれば「つなぎ直し」て、ログの続きを流す。終わっていれば終了コード（`nemu_worker.rc`）を返す。
- **Colab の接続が切れてもワーカーは止まらない。** 次の exec で続きを表示する。
- 秘密の受け渡し: run.sh がアップロードしたファイルを読んで**すぐ削除**し、環境変数でワーカーに渡す。
  - `/content/nemu_token` → GitHub トークン（ワーカー専用の一時ファイル経由）
  - `/content/nemu_rclone.conf` → `NEMU_RCLONE_CONF`
  - `/content/nemu_age_key` → `NEMU_AGE_KEY`
  - `/content/nemu_api_auth` → `NEMU_API_AUTH`（SDAI の合言葉のハッシュ。無ければ入口は開かない）
- `/content/nemu_attach` の値が変わったら古い起動係は身を引く（新しい exec が詰まらないように）。
- ワーカーが 15 分まったく出力しなければ固まったとみなして止める。

---

## 6. WSL 側（run.sh）

### コマンド

| コマンド | 内容 |
|---|---|
| `setup` | 初回: Colab CLI の導入、Google ログイン、GitHub トークン登録 |
| （引数なし）/ `run` | 起動。GPU 確保 → ワーカー実行。落ちても同じ GPU で再開し続ける |
| `stop` | 止めて GPU を返却 |
| `status` / `log` | 様子と作業録 |
| `token` | GitHub トークンを入れ直す |
| `usage` | コンピューティング ユニットの残り |
| `hash` | 手元と VM で動いているワーカーのハッシュ比較 |
| `api-pass` / `api` / `api-off` | SDAI の入口の設定 |
| `secure-check` / `pubkey` | Drive（rclone crypt）と age 鍵の確認 / 公開鍵の表示 |
| `archive` | nemu-lab の中身を Drive へ退避して照合（`rclone cryptcheck`）。ブランチを作り直す前に使った |
| `pull <id>...` | Drive から原寸を取り出す（`~/nemu-lab-out/<id>/`） |
| `preview <id>` / `job <id>` | 暗号化された縮小版 / 注文を復号して見る |
| `gallery [--no-serve]` | 一覧ページを作り、`http://localhost:8765/` で開く（後述） |

### GPU の扱い（方針）

- **一度確保したら手放さない。** ワーカーが落ちても、再起動の指示が来ても、画面を閉じても確保したまま使い回す。返却は `stop` か停止の指示のときだけ。
- L4 を優先。T4 で動いている間は 30 分ごとに L4 を取りにいき、取れたときだけ乗り換える（作業中の注文は新しい GPU でやり直し）。
- GPU の切り替えは「新しい方が先に取れた場合だけ古い方を返す」。
- 確保中の VM は `~/.local/state/nemu-lab/vm` に記録し、次の起動で引き継ぐ。
- 起動時に `git pull` で自分自身を最新にし、更新されたら新しい版で起動し直す。
- 作業録 `worklog.txt`（人が読む用）と `run.log`（全出力）を残す。
- 環境変数: `NEMU_GPU`, `NEMU_PREFER_GPU`（既定 L4）, `NEMU_UPGRADE_EVERY`, `NEMU_EXEC_TIMEOUT`（既定 1200 秒）, `NEMU_DRY_RUN`, `NEMU_OUT_DIR`, `NEMU_GALLERY_PORT`。

### 置き場所

| パス | 中身 |
|---|---|
| `~/.config/nemu-lab/token` | GitHub トークン（0600） |
| `~/.config/nemu-lab/age.key` | age の秘密鍵（利用者だけが持つ） |
| `~/.config/nemu-lab/api_auth` | SDAI の合言葉のハッシュ |
| `~/.local/state/nemu-lab/` | ログ・VM 記録・ギャラリー用の nemu-lab の写し（`lab/`） |
| `~/nemu-lab-out/` | 取り出した原寸・復号した縮小版・`gallery.html` |
| rclone の remote `gdrive` / `nemucrypt` | Drive（自前の OAuth クライアント、scope は drive.file）と、その上の crypt（`gdrive:nemu-lab-crypt`、ファイル名も暗号化） |

---

## 7. 暗号化と保存（プライバシー設計）

| どこ | 何が | 状態 |
|---|---|---|
| GitHub（公開） | 注文 | age で暗号化（`.json.age`） |
| GitHub（公開） | 縮小版（長辺 512px の webp、切り抜きは 384px）＋完全な記録 | age で暗号化（`preview.tar.age`） |
| GitHub（公開） | 記録 | プロンプト関連（`prompt_used` `negative_used` `removed_tags` `prompt` `negative` `init`）を除いた `meta.json` |
| GitHub（公開） | 採否 | age で暗号化（`reviews.json.age`） |
| Google Drive | 原寸一式・`meta_full.json` | rclone crypt（中身もファイル名も暗号化） |
| Colab VM | rclone 設定 | `/dev/shm`（メモリ上）に 0600 で置くだけ |

- 暗号化の宛先は「ワーカーが持つ秘密鍵の公開鍵（＝利用者）」＋ `keys/recipients.txt` の全員。Claude 側の鍵はセッションごとに作り直すので、変わったら差し替える。
- 秘密鍵・rclone のパスワード・OAuth のクライアントシークレットは、Claude にもリポジトリにも渡さない。run.sh が VM にだけ送り、VM 上ではすぐ削除する。
- 復号: WSL では `age` コマンド、Claude 側と VM では Python の `pyrage`。相互に読めることを確認済み。
- Google の OAuth は「テスト」状態（利用者本人をテストユーザーに登録）なので、**週に 1 回ほど `rclone config reconnect gdrive:` が必要**。

---

## 8. SDAI の入口（nemu_api.py、任意）

- A1111 の API の一部（`/sdapi/v1/txt2img`, `img2img`, `sd-models`, `samplers`, `options`, `progress`, `interrupt` など）を真似て、スマホの SDAI アプリから接続できるようにする。
- ポート 7861 を Cloudflare のクイックトンネルで公開し、URL を `NEMU_API_URL` の行で知らせる。
- Basic 認証。届くのは「ユーザー名:パスワード」の SHA-256 だけで、送られた認証を同じ方法でハッシュして比べる。
- プロンプト・画像・seed はどこにも書かない（ディスク・git・ログ・標準出力のどれにも）。アクセスログも止める。
- GPU はロックで共有し、SDAI の注文を 1 枚ごとに先に通す。

---

## 9. Claude 側の作業の流れ

1. 注文の JSON を作る → `tools/nemu_lab_client.py encrypt-jobs <lab>` で `.json.age` にして（平文は消す）push。
2. 必要なら `control.json` で停止・再起動を指示。
3. 結果を pull → `preview <lab> <id> <out> <鍵>` で縮小版を復号して精査。
4. 採否・理由・判断基準を `reviews.json` にまとめ、暗号化して push（`reviews.json.age`）。

### 採否データ（reviews.json）

```json
{"version": 1,
 "criteria": [["chibi", "ちび頭身", "説明"], ...],
 "default_other_reason": "同じ注文の他の候補を優先",
 "jobs": {"053": {"picks": [2, 4], "star": [4], "label": "...", "note": "...",
                  "reason": "ジョブ全体の理由", "crit": ["chibi"], "reject_all": false,
                  "img": {"1": {"reason": "顔が見切れている", "crit": ["broken"]}},
                  "revised": "見直しの記録"}}}
```
- 画像番号は 1 始まり。`picks` が採用、`star` がおすすめ。それ以外は不採用（理由は `img` → ジョブの `reason` → 既定の順）。
- 判断基準（現在 9 つ）: ちび頭身 / 性的強調なし / キャラの一貫性 / 作画崩れ / 小さく表示しての見やすさ / 背景の使いやすさ / 画風の統一 / 狙いどおりか / 他の候補を優先。

---

## 10. ギャラリー（nemu_gallery.py）

- `run.sh gallery` が nemu-lab の写しを最新にし、縮小版を `~/nemu-lab-out/preview/<id>/` に復号（変わったものだけ）、`reviews.json.age` を復号して `gallery.html` を作る。
- 絞り込み: 状態（採用・不採用・未確認）、分類（プロンプトから推定）、不採用の決め手（判断基準）、ジョブ番号の範囲、文字検索、★のみ、切り抜き表示、大きさ、並び順。
- 拡大画面: プロンプト・ネガティブ・パラメータ・理由。原寸を取り出してあれば原寸を表示し、ピクセル数を出す。
- 手元専用サーバー（127.0.0.1:8765）: ジョブを選んで原寸を取り出せる。起動ごとの合言葉（トークン）付きの依頼だけ受け付け、Host ヘッダーも確かめる。取り出しは 1 件ずつ順に行い、終わるとページを作り直す。

---

## 11. 運用で分かったこと（プロンプトとモデル）

- モデルは Animagine XL 4.0（SDXL）。ちびキャラ・敵・背景はよく出る。
- 上半身・胸像の指定、場面（イベント CG）の指定ではちびが崩れて大人びた体つきになりやすい。**場面は「人物なしの背景」＋「ちびの切り抜き」の合成で作る**方針にした。
- 複数人物の指定はほぼ失敗する（片方が消える・小さくなる）。
- キャラの特徴（耳・角・服・髪色）は毎回プロンプトに固定で書かないとぶれる。
- アイコンは SD に向かない（形も枠もそろわない）。コードで描く。
- img2img の strength 0.5 では時間帯（夜→昼など）がほとんど変わらない。0.65〜0.8 を試している。
- cfg 4 / 5.5 / 7、euler / euler_a の差は小さい（euler がやや線がきれい）。
- 敵は「1 体だけ・白背景・顔あり」でないと、群れや複数体になって使えないことが多い。
- 背景は縦構図（832×1216）・人物なしで、UI を重ねられる余白があるものを採る。
- L4 で 1024×1024・28 ステップが 1 枚約 11 秒。

---

## 12. 汎用化で手を入れる点（このゲーム専用の部分）

| 項目 | 今 | 汎用化の案 |
|---|---|---|
| 名前 | `nemu` が随所に（ファイル名・環境変数・remote 名 `nemucrypt`・パス） | 設定で変えられる接頭辞にする |
| リポジトリ・ブランチ | `REPO` / `BRANCH` を固定値＋環境変数で上書き | 設定ファイルに出す |
| ちびの例外 | `chibi` のときだけ `adult` タグを付けない（このゲームのキャラ用） | 安全の決まり自体は必須のまま、例外の扱いを明示的な設定にする。弱める方向の設定は作らない |
| 既定モデル・VAE | Animagine XL 4.0 / sdxl-vae-fp16-fix | 設定で選ぶ。SDXL 以外（SD1.5・Flux 等）に広げるならパイプラインの抽象化が必要 |
| 背景透過 | rembg `isnet-anime` 固定 | モデルを選べるように |
| 注文の形式 | 上の表のキーのみ（LoRA・ControlNet・高解像度化なし） | 必要なら拡張。知らないキーは無視して記録する方式は残す |
| 保存先 | Google Drive（rclone crypt）固定 | rclone の remote 名を設定に（rclone なので S3 等にも向けられる） |
| 実行基盤 | Colab CLI ＋ WSL の bash | ほかの GPU 環境（ローカル GPU・別クラウド）でもワーカーは動く作り（ノートブック版と CLI 版が同じ正本から出ている）。run.sh は Colab 専用 |
| 判断基準 | ゲーム向け 9 項目 | reviews.json の `criteria` はデータなので、そのまま差し替えられる |
| 分類（ギャラリー） | プロンプトのキーワードで推定（ネム・敵・背景…） | 注文側に `category` を持たせる |
| 生成の正本 | `tools/mklab.py` の文字列から 2 種類のファイルを生成 | 普通のモジュール構成にした方が保守しやすい |

---

## 13. 既知の制約・注意

- 1 台の GPU で 1 件ずつ順に処理する（並列なし）。
- ポーリング方式なので、注文から開始まで最大 `POLL_SEC`（20 秒）＋ git の往復がかかる。
- GitHub の公開リポジトリに暗号化物を置いているので、旧履歴を消したあとも GitHub 側の掃除まで容量表示は減らない。
- Google の OAuth がテスト状態のため、週に 1 回の再認証が要る。
- Claude 側の age 鍵はセッションごとなので、セッションが変わると古い暗号化物を読めない（宛先の差し替えと、必要なら利用者の鍵で再暗号化）。
- Colab の利用規約とコンピューティング ユニットの消費に従う。
