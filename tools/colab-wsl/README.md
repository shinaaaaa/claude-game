# Windows（WSL）から画像ラボを放置運転する

Windows の WSL（Ubuntu）から、Google 公式の [Colab CLI](https://github.com/googlecolab/google-colab-cli) で
Colab の GPU を確保し、画像ラボのワーカー（`colab/nemu_worker.py`）を動かし続けます。
ブラウザのタブを開いておく必要はありません。GitHub トークンの入力と GPU の確保も自動で行います。

- **GPU は一度確保したら手放しません。** ワーカーは Colab の接続とは切り離して動くので、接続が切れても（Connection was lost）作業は続き、
  次の接続で続きから表示します。ワーカー自体が落ちたときも、同じ GPU のまま起動し直します。
  Colab 側の時間切れなどで本当に失われたときだけ、自動で確保し直します。
- Claude から再起動の指示が来たら、最新のワーカーを取得（`git pull`）して同じ GPU で再開します。
  別の GPU（L4 など）を頼まれたときは、**先に新しい方が取れた場合だけ**古い方を返します。取れなければ今のまま続けます。
- L4 を優先します。T4 で動いている間は 30 分ごとに L4 を取りにいき、取れたときだけ T4 を返して乗り換えます
  （作業中だった注文は新しい GPU で自動的にやり直し）。取れなければ T4 のまま続けます。
- Ubuntu の画面を閉じても・`Ctrl+C` で抜けても GPU は確保したままです。次に起動すると引き継ぎます。
- GPU を返すのは `./tools/colab-wsl/run.sh stop` か、Claude からの停止の指示のときだけです。
- 何をしたかは **作業録**（`~/.local/state/nemu-lab/worklog.txt`）に残ります。画像の注文の開始・完了、GPU の確保・切り替え、エラーなど。
  全部の出力は `run.log` に残ります（調査用）。
- 使うのはあなたの Colab のコンピューティング ユニットです。Colab の利用規約が適用されます。

## 最初の一回だけ

### 1. WSL（Ubuntu）を入れる
PowerShell を **管理者として実行** して:

```powershell
wsl --install -d Ubuntu-24.04
```

再起動後に「Ubuntu」を開き、ユーザー名とパスワードを決めます（パスワードは入力しても表示されません）。

### 2. リポジトリを取ってくる
Ubuntu の画面で:

```bash
sudo apt update && sudo apt install -y git curl
git clone https://github.com/shinaaaaa/claude-game.git
cd claude-game
```

### 3. GitHub トークンを作る
GitHub →「Settings」→「Developer settings」→「Personal access tokens」→「Fine-grained tokens」→「Generate new token」

- Repository access: **Only select repositories** → `claude-game`
- Permissions → Repository permissions → **Contents: Read and write**
- 有効期限は好みで（切れたら「トークンを入れ直す」を参照）

できたトークン（`github_pat_…`）をコピーしておきます。

### 4. セットアップを実行

```bash
./tools/colab-wsl/run.sh setup
```

順番に次のことをします。

1. Colab CLI を入れる（自動）
2. Google にログイン: URL が表示されるので、Windows のブラウザで開いて許可し、表示されたコードを Ubuntu の画面に貼り付けて Enter
3. GitHub トークンの登録: コピーしたトークンを貼り付けて Enter（画面には表示されません）

ログイン情報とトークンは自分のユーザーだけが読めるファイルに保存されます
（`~/.local/share/python_keyring/` と `~/.config/nemu-lab/token`）。

## 毎回の使い方

```bash
cd ~/claude-game
git pull
./tools/colab-wsl/run.sh
```

あとは放置で大丈夫です。画面に作業録が流れます。
画面を閉じるとスクリプトは終わりますが、GPU は確保したままなので、もう一度 `./tools/colab-wsl/run.sh` を起動すれば引き継いで再開します。

| やりたいこと | コマンド |
| --- | --- |
| 止めて GPU を返却する | `./tools/colab-wsl/run.sh stop` |
| 画面だけ閉じる（GPU は確保したまま） | `Ctrl+C` か、画面を閉じる |
| いまの様子（生成中の注文と進み具合・待ち受け中か・最後の出力が何秒前か）と作業録の末尾を見る | `./tools/colab-wsl/run.sh status` |
| 作業録を流し見する | `./tools/colab-wsl/run.sh log`（`Ctrl+C` で抜けてもワーカーは止まりません） |
| トークンを入れ直す | `./tools/colab-wsl/run.sh token` |
| L4 を使う（だめなら T4） | `NEMU_GPU=L4 ./tools/colab-wsl/run.sh` |

### 画面を閉じても動かしたいとき

```bash
nohup ./tools/colab-wsl/run.sh >/dev/null 2>&1 &
```

止めるときは `./tools/colab-wsl/run.sh stop` です。
WSL は Windows を再起動するか `wsl --shutdown` で止まります。

### Windows の起動時に自動で始めたいとき（任意）
「タスク スケジューラ」→「基本タスクの作成」→ トリガー「ログオン時」→ 操作「プログラムの開始」:

- プログラム: `wsl.exe`
- 引数: `-d Ubuntu-24.04 -- bash -lc "cd ~/claude-game && git pull -q; ./tools/colab-wsl/run.sh"`

## 困ったとき

| 症状 | 対処 |
| --- | --- |
| WSL の導入で `0x800701bc`（WSL 2 のカーネル更新が必要） | 管理者の PowerShell で `wsl --update` → `wsl --shutdown` → もう一度 `wsl --install -d Ubuntu-24.04` |
| WSL の導入で `0x80370102` など（仮想化が無効） | 「Windows の機能の有効化または無効化」で「仮想マシン プラットフォーム」をオンにして再起動。だめなら BIOS で仮想化（Intel VT-x / AMD SVM）をオン |
| `colab: command not found` | 一度 Ubuntu を閉じて開き直すか、`./tools/colab-wsl/run.sh setup` をもう一度 |
| 毎回 Google ログインを求められる | `./tools/colab-wsl/run.sh setup` をもう一度（ログイン情報の保存先を設定し直します） |
| 「GitHub トークンが使えません」と出た | 期限切れか権限不足です。GPU は確保したまま待っているので、別の画面でトークンを作り直して `./tools/colab-wsl/run.sh token`。自動で再開します |
| 「GPU を確保できませんでした」が続く | Colab 側の混雑かユニット切れです。自動で間隔をあけて再試行します（最大 10 分おき） |
| 何も起きていない気がする | `./tools/colab-wsl/run.sh status` でログの末尾を確認。リポジトリの `nemu-lab` ブランチの `status/worker.json` にも状態が出ます |

動作確認だけしたいときは `NEMU_DRY_RUN=1 ./tools/colab-wsl/run.sh` で、Colab を使わずに流れだけ確かめられます。
