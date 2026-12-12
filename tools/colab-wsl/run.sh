#!/usr/bin/env bash
# ネム画像ラボを WSL（Ubuntu）から Colab CLI で動かし続けるスクリプト。
#
#   ./tools/colab-wsl/run.sh setup   # 初回だけ: CLI の導入・Google ログイン・GitHub トークン登録
#   ./tools/colab-wsl/run.sh         # 起動（GPU 確保 → ワーカー実行。GPU はできるだけ手放さない）
#   ./tools/colab-wsl/run.sh stop    # 止めて GPU を返却する
#   ./tools/colab-wsl/run.sh status  # いまの状態と作業録の末尾
#   ./tools/colab-wsl/run.sh log     # 作業録を流し見する（Ctrl+C で抜ける。ワーカーは止まりません）
#   ./tools/colab-wsl/run.sh token   # GitHub トークンを入れ直す
#   ./tools/colab-wsl/run.sh usage   # Colab のコンピューティング ユニットの残りと 1 時間あたりの消費
#   ./tools/colab-wsl/run.sh api-pass # SDAI 用の入口の ユーザー名・パスワードを決める（次のワーカー起動から有効）
#   ./tools/colab-wsl/run.sh api     # SDAI の接続先（URL）とユーザー名を表示
#   ./tools/colab-wsl/run.sh api-off # SDAI 用の入口を使わない設定に戻す
#   ./tools/colab-wsl/run.sh hash    # 手元のワーカーのファイルと、いま VM で動いているもののハッシュを比べる
#   ./tools/colab-wsl/run.sh secure-check  # Google Drive（rclone crypt: nemucrypt）と age の鍵の準備を確かめる
#   ./tools/colab-wsl/run.sh pubkey  # age の公開鍵を表示（Claude に渡すのはこれだけ）
#   ./tools/colab-wsl/run.sh archive # nemu-lab の今の画像・記録をすべて Drive（暗号化）へ退避して照合する
#   ./tools/colab-wsl/run.sh pull <id>...  # Drive からジョブの結果を取り出す（自動で復号。~/nemu-lab-out/<id>。複数可）
#   ./tools/colab-wsl/run.sh preview <id>  # GitHub の暗号化された縮小版を復号して取り出す
#   ./tools/colab-wsl/run.sh job <id>      # 暗号化された注文（jobs/<id>.json.age）の中身を表示
#   ./tools/colab-wsl/run.sh gallery       # 生成画像すべての一覧（採用・不採用・理由）を作り、http://localhost:8765/ で開く
#                                          #  （ページから原寸を取り出せる。Ctrl+C で止める。--no-serve でファイルだけ作る）
#
# 画像・プロンプト・注文の中身は Google Drive の暗号化領域（rclone の remote「nemucrypt」）にだけ保存します。
# GitHub（公開）にはプロンプト抜きの記録と、age で暗号化した縮小版だけが載ります。
#
# GPU は一度確保したら、ワーカーが落ちても・再起動の指示が来ても・この画面を閉じても、確保したまま使い回します。
# 返却するのは「run.sh stop」か、Claude からの停止の指示のときだけです。
#
# 環境変数: NEMU_GPU（既定: 確保中の GPU、無ければ T4。L4 なら L4 → だめなら T4）、NEMU_EXEC_TIMEOUT（無出力で打ち切る秒数。既定 1200）、
#           NEMU_PREFER_GPU（既定 L4。T4 などで動いている間は 30 分ごとに取りにいき、取れたら乗り換える。空で無効）、
#           NEMU_DRY_RUN=1（colab を呼ばずに流れだけ確認）
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$HERE/../.." && pwd)"
SELF="$REPO_DIR/tools/colab-wsl/run.sh"
WORKER="$REPO_DIR/colab/nemu_worker.py"
LAUNCHER="$REPO_DIR/colab/nemu_launch.py"
WANT_GPU="${NEMU_GPU:-}"   # 空なら: 引き継いだ GPU のまま、無ければ T4
EXEC_TIMEOUT="${NEMU_EXEC_TIMEOUT:-1200}"
PREFER_GPU="${NEMU_PREFER_GPU-L4}"            # これ以外の GPU で動いている間は、ときどきこれを取りにいく（空なら取りにいかない）
UPGRADE_EVERY="${NEMU_UPGRADE_EVERY:-1800}"   # 取りにいく間隔（秒）
CONF_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/nemu-lab"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/nemu-lab"
TOKEN_FILE="$CONF_DIR/token"
LOG="$STATE_DIR/run.log"          # すべての出力（調査用）
WORKLOG="$STATE_DIR/worklog.txt"  # 作業録（人が読む用）
PIDFILE="$STATE_DIR/run.pid"
BEAT="$STATE_DIR/exec.beat"
STOPFILE="$STATE_DIR/stop"
VMFILE="$STATE_DIR/vm"            # 確保中の VM:「セッション名 GPU 確保時刻」
REMOTE_TOKEN="/content/nemu_token"
API_AUTH_FILE="$CONF_DIR/api_auth"   # 1 行目: ユーザー名、2 行目: 「ユーザー名:パスワード」の SHA-256（パスワードそのものは保存しない）
API_URL_FILE="$STATE_DIR/api_url"
HASH_FILE="$STATE_DIR/running_hash"
API_MODULE="$REPO_DIR/colab/nemu_api.py"
AGE_KEY="$CONF_DIR/age.key"        # age の秘密鍵（Claude にもリポジトリにも渡さない）
CRYPT_REMOTE="nemucrypt"           # rclone の crypt remote（中身は gdrive: 側）
OUT_DIR="${NEMU_OUT_DIR:-$HOME/nemu-lab-out}"
LAB_REPO_URL="https://github.com/shinaaaaa/claude-game.git"
LAB_RAW="https://raw.githubusercontent.com/shinaaaaa/claude-game/nemu-lab"

# WSL には OS のキーリングが無いので、Colab CLI のログイン情報はファイル型キーリングに保存する
# （~/.local/share/python_keyring/ 、自分しか読めない権限）。これが無いと毎回ログインを求められる。
export PYTHON_KEYRING_BACKEND="${PYTHON_KEYRING_BACKEND:-keyrings.alt.file.PlaintextKeyring}"
export PATH="$HOME/.local/bin:$PATH"

mkdir -p "$CONF_DIR" "$STATE_DIR"
chmod 700 "$CONF_DIR" 2>/dev/null || true

# 作業録: 画面・run.log・worklog.txt の3か所に残す
log() {
  local line; line="$(date '+%F %T') $*"
  printf '%s\n' "$line"
  printf '%s\n' "$line" >>"$LOG"
  printf '%s\n' "$line" >>"$WORKLOG"
}

rotate_logs() {
  local f
  for f in "$LOG" "$WORKLOG"; do
    if [[ -f "$f" ]] && (( $(stat -c %s "$f") > 20000000 )); then mv -f "$f" "$f.1"; fi
  done
}

colab_cmd() {
  if [[ "${NEMU_DRY_RUN:-0}" == 1 ]]; then
    echo "[dry-run] colab $*"
    case "${1:-}" in
      exec) sleep "${NEMU_DRY_EXEC_SLEEP:-1}"
        echo "[job 001] 開始 ｜ 待ち 0件"; echo "job 001: 完了 12秒（4枚）"
        [[ "${NEMU_DRY_EXEC_RC:-1}" == 5 ]] && echo "NEMU_RESTART gpu=${NEMU_DRY_RESTART_GPU:-}"
        return "${NEMU_DRY_EXEC_RC:-1}" ;;
      ls) [[ -e "$STATE_DIR/dry-lost" ]] && { rm -f "$STATE_DIR/dry-lost"; return 1; }; return 0 ;;
      new) [[ "${5:-}" == "${NEMU_DRY_FAIL_GPU:-none}" ]] && return 1; return 0 ;;
    esac
    return 0
  fi
  # どのコマンドも固まったままにしない（exec は run_worker の見張りが面倒を見る）
  local t=180
  case "${1:-}" in new) t=900 ;; exec) t=0 ;; esac
  if (( t > 0 )); then timeout -k 15 "$t" colab "$@"; else colab "$@"; fi
}

need_cli() {
  if [[ "${NEMU_DRY_RUN:-0}" == 1 ]]; then return 0; fi
  if ! command -v colab >/dev/null 2>&1; then
    echo "Colab CLI が入っていません。先に「$SELF setup」を実行してください。" >&2
    exit 1
  fi
}

save_token() {
  local t
  echo "GitHub の fine-grained トークンを貼り付けて Enter（画面には表示されません）:"
  IFS= read -rs t; echo
  t="${t//[[:space:]]/}"
  if [[ ! "$t" =~ ^[A-Za-z0-9_]{20,}$ ]]; then
    echo "トークンの形式が違うようです（github_pat_… か ghp_… のはず）。もう一度「$SELF token」を実行してください。" >&2
    return 1
  fi
  (umask 077; printf '%s' "$t" > "$TOKEN_FILE")
  chmod 600 "$TOKEN_FILE"
  echo "保存しました: $TOKEN_FILE（自分だけが読める設定）"
}

cmd_setup() {
  echo "== 1/3 Colab CLI を入れます =="
  if ! command -v uv >/dev/null 2>&1; then
    echo "uv（Python のツール管理）を入れます…"
    curl -LsSf https://astral.sh/uv/install.sh | sh || { echo "uv の導入に失敗しました。" >&2; exit 1; }
  fi
  uv tool install --upgrade --python 3.12 google-colab-cli --with keyrings.alt \
    || { echo "Colab CLI の導入に失敗しました。" >&2; exit 1; }
  echo
  echo "== 2/3 Google にログインします =="
  echo "URL が出たらブラウザで開いて許可し、表示されたコードをここに貼り付けてください。"
  colab sessions || { echo "ログインに失敗しました。もう一度「$SELF setup」を実行してください。" >&2; exit 1; }
  chmod -R go-rwx "${XDG_DATA_HOME:-$HOME/.local/share}/python_keyring" 2>/dev/null || true
  echo
  echo "== 3/3 GitHub トークンを登録します =="
  if [[ -s "$TOKEN_FILE" ]]; then
    read -rp "登録済みのトークンがあります。入れ直しますか？ [y/N] " a
    [[ "$a" == [yY]* ]] && save_token
  else
    save_token || exit 1
  fi
  echo
  echo "準備完了です。「$SELF」で起動します（止めるときは「$SELF stop」）。"
}

# ---- VM（確保した GPU）の管理 ----
VM_SESSION=""; VM_GPU=""
load_vm() { if [[ -s "$VMFILE" ]]; then read -r VM_SESSION VM_GPU _ <"$VMFILE" || true; fi; }
save_vm() { VM_SESSION="$1"; VM_GPU="$2"; printf '%s %s %s\n' "$1" "$2" "$(date '+%F_%T')" >"$VMFILE"; }
forget_vm() { VM_SESSION=""; VM_GPU=""; rm -f "$VMFILE"; }

vm_alive() {
  # VM のファイル一覧が取れれば生きている（カーネルには触らない。動いているワーカーの邪魔をしない）
  [[ -n "$VM_SESSION" ]] && colab_cmd ls -s "$VM_SESSION" /content </dev/null >>"$LOG" 2>&1
}

other_session() { [[ "${1:-}" == nemu ]] && echo nemu-b || echo nemu; }

try_new() {  # try_new セッション名 GPU
  log "GPU（$2）を確保しています…"
  if colab_cmd new -s "$1" --gpu "$2" </dev/null >>"$LOG" 2>&1; then
    log "GPU（$2）を確保しました。以後はできるだけ手放さずに使い回します。"
    return 0
  fi
  colab_cmd stop -s "$1" </dev/null >>"$LOG" 2>&1 || true
  log "$2 を確保できませんでした。"
  return 1
}

provision() {
  # 新しく確保する。指定が T4 以外なら、その GPU → T4 の順に試す。
  local s g gpus=("$WANT_GPU")
  [[ "${WANT_GPU^^}" != T4 ]] && gpus+=(T4)
  s="$(other_session "$VM_SESSION")"
  for g in "${gpus[@]}"; do
    if try_new "$s" "$g"; then save_vm "$s" "$g"; return 0; fi
  done
  return 1
}

release_vm() {
  [[ -z "$VM_SESSION" ]] && return 0
  log "GPU（$VM_GPU）を返却しています…"
  colab_cmd stop -s "$VM_SESSION" </dev/null >>"$LOG" 2>&1 || true
  forget_vm
  log "返却しました。"
}

switch_gpu() {
  # 別の GPU を頼まれたとき: 先に新しい方を確保できた場合だけ、古い方を返す（取れなければ今のまま続ける）
  local want="$1" old_s="$VM_SESSION" old_g="$VM_GPU" s
  s="$(other_session "$VM_SESSION")"
  if try_new "$s" "$want"; then
    colab_cmd stop -s "$old_s" </dev/null >>"$LOG" 2>&1 || true
    save_vm "$s" "$want"
    log "GPU を $old_g → $want に切り替えました。"
  else
    log "$want が取れなかったので、今の GPU（$old_g）のまま続けます。"
  fi
}

try_upgrade() {
  # 希望の GPU（L4）以外で動いている間、一定間隔で取りにいく。取れたときだけ今の GPU を返して乗り換える。
  # 作業中だった注文は結果がまだ無いので、新しい GPU で自動的にやり直される。
  [[ -z "$PREFER_GPU" || "${VM_GPU^^}" == "${PREFER_GPU^^}" || -z "$VM_SESSION" ]] && return 1
  local stamp="$STATE_DIR/upgrade.last" now; now=$(date +%s)
  [[ -f "$stamp" ]] && (( now - $(stat -c %Y "$stamp") < UPGRADE_EVERY )) && return 1
  touch "$stamp"
  local s old_s="$VM_SESSION" old_g="$VM_GPU"
  s="$(other_session "$VM_SESSION")"
  if try_new "$s" "${PREFER_GPU^^}"; then
    colab_cmd stop -s "$old_s" </dev/null >>"$LOG" 2>&1 || true
    save_vm "$s" "${PREFER_GPU^^}"
    log "GPU を $old_g → ${PREFER_GPU^^} に乗り換えました。ワーカーを新しい GPU で起動し直します。"
    return 0
  fi
  log "${PREFER_GPU^^} はまだ混んでいます。$old_g のまま続けて、$(( UPGRADE_EVERY / 60 )) 分後にまた試します。"
  return 1
}

update_repo() {
  # Claude が直したワーカーを次の実行から使えるように、手元のリポジトリを最新にする（失敗しても続ける）
  [[ "${NEMU_DRY_RUN:-0}" == 1 || "${NEMU_NO_PULL:-0}" == 1 ]] && return 0
  local before after
  before="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null)"
  if git -C "$REPO_DIR" pull --ff-only -q </dev/null >>"$LOG" 2>&1; then
    after="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null)"
    [[ "$before" != "$after" ]] && log "ワーカーを最新版に更新しました（$(git -C "$REPO_DIR" log --oneline -1 | cut -c1-60)）。"
  else
    log "リポジトリの更新に失敗しました（手元の版で続けます）。"
  fi
}

# ワーカーの出力: すべて run.log へ。作業録と画面には要点を、間引いた進み具合といっしょに出す。
# いまの様子は now ファイルにも書く（run.sh status で表示）。
WORKLOG_RE='^\[起動係\]|^job [^ ]+: |^\[job [^]]+\] (開始|GPU メモリ不足)|受け取りました|^GPU: |^モデル: |を読み込めませんでした|待ち受け開始|接続できません|止まりました|エラー|失敗|インストールしています|を使います|作り直します|保存先|Drive'
PROGRESS_EVERY="${NEMU_PROGRESS_EVERY:-60}"   # 画像生成の進み具合を作業録に出す間隔（秒）
IDLE_EVERY="${NEMU_IDLE_EVERY:-600}"          # 待ち受け中・準備中の様子を作業録に出す間隔（秒）
NOW="$STATE_DIR/now"
set_now() {  # set_now 項目 内容
  local f="$NOW" tmp="$NOW.tmp"
  { [[ -f "$f" ]] && grep -v "^$1	" "$f"; printf '%s\t%s\t%s\n' "$1" "$(date '+%H:%M:%S')" "$2"; } >"$tmp" 2>/dev/null
  mv -f "$tmp" "$f"
}
filter_output() {
  local line ts body t_prog=0 t_idle=0 now
  while IFS= read -r line; do
    line="${line//$'\r'/}"
    ts="$(date '+%F %T')"; now=$(date +%s)
    printf '%s | %s\n' "$ts" "$line" >>"$LOG"
    touch "$BEAT"
    body="$line"
    [[ "$body" =~ ^\[[0-9]{2}:[0-9]{2}:[0-9]{2}\]\ (.*)$ ]] && body="${BASH_REMATCH[1]}"
    [[ -z "${body// /}" ]] && continue
    if [[ "$body" =~ ^NEMU_API_URL\ (https://[a-z0-9.-]+) ]]; then
      (umask 077; printf '%s\n' "${BASH_REMATCH[1]}" >"$API_URL_FILE")
      printf '%s   SDAI の入口が開きました: %s（ユーザー名などは「%s api」）\n' "$ts" "${BASH_REMATCH[1]}" "$SELF" | tee -a "$WORKLOG"
      set_now "SDAI" "${BASH_REMATCH[1]}"
      continue
    fi
    if [[ "$body" =~ ^NEMU_HASH\ (.*)$ ]]; then
      printf '%s %s\n' "$ts" "${BASH_REMATCH[1]}" >"$HASH_FILE"
      printf '%s   動かすワーカーのハッシュ: %s\n' "$ts" "${BASH_REMATCH[1]}" | tee -a "$WORKLOG"
      continue
    fi
    if [[ "$body" =~ $WORKLOG_RE ]]; then
      printf '%s   %s\n' "$ts" "$body" | tee -a "$WORKLOG"
      set_now "出来事" "$body"
      [[ "$body" =~ ^job\ [^\ ]+:\ |止まりました ]] && set_now "生成" "（いまは生成していません）"
    elif [[ "$body" =~ ^\[job\ [^]]+\]\  ]]; then   # 生成の進み具合
      set_now "生成" "$body"
      if (( now - t_prog >= PROGRESS_EVERY )); then t_prog=$now; printf '%s   %s\n' "$ts" "$body" | tee -a "$WORKLOG"; fi
    elif [[ "$body" =~ ^待ち受け中|^稼働中 ]]; then   # 待ち受け中の様子・準備中の生存表示
      set_now "様子" "$body"
      if (( now - t_idle >= IDLE_EVERY )); then t_idle=$now; printf '%s   %s\n' "$ts" "$body" | tee -a "$WORKLOG"; fi
    fi
  done
}

# ---- 安全な保存（Google Drive の暗号化領域 + age）----
secure_problem() {
  # 準備が整っていれば何も出さずに 0、足りなければ理由を出して 1
  command -v rclone >/dev/null 2>&1 || { echo "rclone が入っていません。"; return 1; }
  command -v age >/dev/null 2>&1 || { echo "age が入っていません（sudo apt install -y age）。"; return 1; }
  [[ -s "$AGE_KEY" ]] || { echo "age の鍵がありません（age-keygen -o $AGE_KEY）。"; return 1; }
  rclone listremotes 2>/dev/null | grep -qx "$CRYPT_REMOTE:" || { echo "rclone に「$CRYPT_REMOTE」がありません。"; return 1; }
  local base; base="$(rclone config show "$CRYPT_REMOTE" 2>/dev/null | sed -n 's/^remote *= *\([^:]*\):.*/\1/p')"
  [[ -n "$base" ]] && rclone listremotes 2>/dev/null | grep -qx "$base:" || { echo "「$CRYPT_REMOTE」の元になる remote が見つかりません。"; return 1; }
  return 0
}

make_secret_files() {
  # VM に送る一時ファイル（自分だけが読める権限）。送ったらすぐ消す
  local base; base="$(rclone config show "$CRYPT_REMOTE" | sed -n 's/^remote *= *\([^:]*\):.*/\1/p')"
  (umask 077
   { rclone config show "$base"; echo; rclone config show "$CRYPT_REMOTE"; } >"$STATE_DIR/rclone.up"
   grep '^AGE-SECRET-KEY-' "$AGE_KEY" >"$STATE_DIR/age.up")
}

cmd_secure_check() {
  local why; why="$(secure_problem)" || { echo "準備が足りません: $why"; exit 1; }
  echo "rclone・age・鍵はそろっています。Drive に接続しています…"
  local out
  # 保存先のフォルダ（gdrive:nemu-lab-crypt）は初回は無いので、まず作ってから確かめる
  if out="$(rclone mkdir "$CRYPT_REMOTE:" 2>&1 && rclone lsd "$CRYPT_REMOTE:" 2>&1)"; then
    echo "OK: $CRYPT_REMOTE: に接続できました。"
    echo "age の公開鍵: $(age-keygen -y "$AGE_KEY")"
  else
    echo "$CRYPT_REMOTE: に接続できませんでした。rclone のメッセージ（末尾）:"
    printf '%s\n' "$out" | tail -n 5
    echo "認証の期限切れなら「rclone config reconnect gdrive:」でログインし直してください。"; exit 1
  fi
}

cmd_pubkey() { [[ -s "$AGE_KEY" ]] || { echo "age の鍵がありません。" >&2; exit 1; }; age-keygen -y "$AGE_KEY"; }

valid_id() { [[ "${1:-}" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "ジョブ番号を指定してください（例: 427）。" >&2; exit 2; }; }

cmd_pull() {
  [[ $# -gt 0 ]] || { echo "使い方: $SELF pull <id> [<id> ...]"; exit 1; }
  local id rc=0
  for id in "$@"; do valid_id "$id"; done
  for id in "$@"; do
    mkdir -p "$OUT_DIR/$id"
    if rclone copy "$CRYPT_REMOTE:results/$id" "$OUT_DIR/$id" --progress; then echo "取り出しました: $OUT_DIR/$id"
    else echo "取り出せませんでした: $id"; rc=1; fi
  done
  return $rc
}

fetch_age() {  # GitHub の nemu-lab から .age を取って復号し、標準出力へ
  curl -fsSL "$LAB_RAW/$1" | age -d -i "$AGE_KEY"
}

cmd_preview() {
  valid_id "${1:-}"; local d="$OUT_DIR/$1-preview"; mkdir -p "$d"
  fetch_age "results/$1/preview.tar.age" | tar -x -C "$d" && echo "縮小版を取り出しました: $d"
}

cmd_gallery() {
  command -v age >/dev/null 2>&1 || { echo "age が入っていません（sudo apt install -y age）。"; exit 1; }
  [[ -s "$AGE_KEY" ]] || { echo "age の鍵がありません: $AGE_KEY"; exit 1; }
  local d="$STATE_DIR/lab"
  echo "nemu-lab の最新を取得しています…"
  if [[ -d "$d/.git" ]]; then
    git -C "$d" fetch -q --depth 1 origin nemu-lab && git -C "$d" reset -q --hard FETCH_HEAD || exit 1
  else
    rm -rf "$d"; git clone -q --depth 1 --branch nemu-lab "$LAB_REPO_URL" "$d" || exit 1
  fi
  mkdir -p "$OUT_DIR"
  echo "（プロンプト入りの手元用ページです。外に出さないでください）"
  if [[ "${1:-}" == "--no-serve" ]]; then
    python3 "$REPO_DIR/tools/nemu_gallery.py" --lab "$d" --key "$AGE_KEY" --out "$OUT_DIR" || exit 1
    command -v wslpath >/dev/null 2>&1 && echo "Windows のブラウザで開く: $(wslpath -w "$OUT_DIR/gallery.html")"
    return 0
  fi
  # 手元だけ（127.0.0.1）のサーバーを立て、ページから原寸を取り出せるようにする。Ctrl+C で止める
  python3 "$REPO_DIR/tools/nemu_gallery.py" --lab "$d" --key "$AGE_KEY" --out "$OUT_DIR" \
    --crypt "$CRYPT_REMOTE" --serve "${NEMU_GALLERY_PORT:-8765}"
}

cmd_job() { valid_id "${1:-}"; fetch_age "jobs/$1.json.age"; echo; }

cmd_archive() {
  local why; why="$(secure_problem)" || { echo "準備が足りません: $why"; exit 1; }
  local d="$STATE_DIR/archive"
  echo "nemu-lab の今の中身を取得します（約 3GB。時間がかかります）…"
  if [[ -d "$d/.git" ]]; then git -C "$d" pull -q --ff-only || exit 1
  else rm -rf "$d"; git clone -q --depth 1 --branch nemu-lab "$LAB_REPO_URL" "$d" || exit 1; fi
  local head; head="$(git -C "$d" rev-parse HEAD)"
  echo "Drive（暗号化）へコピーします…"
  rclone copy "$d/results" "$CRYPT_REMOTE:results" --transfers 8 --progress || exit 1
  rclone copy "$d/jobs" "$CRYPT_REMOTE:jobs" --progress || exit 1
  echo "照合しています（暗号化したまま中身が同じか確かめます）…"
  if rclone cryptcheck "$d/results" "$CRYPT_REMOTE:results" --one-way && rclone cryptcheck "$d/jobs" "$CRYPT_REMOTE:jobs" --one-way; then
    printf '%s %s\n' "$head" "$(date '+%F %T')" >"$STATE_DIR/archive-ok"
    echo "照合 OK（nemu-lab $head）。Claude に「退避の照合 OK、$head」と伝えてください。"
    echo "手元のコピー $d は、確認が済んだら消してかまいません（rm -rf \"$d\"）。"
  else
    echo "照合で差がありました。もう一度「$SELF archive」を実行してください。"; exit 1
  fi
}

run_worker() {
  if ! colab_cmd upload -s "$VM_SESSION" "$TOKEN_FILE" "$REMOTE_TOKEN" </dev/null >>"$LOG" 2>&1; then
    log "トークンを VM に送れませんでした。"
    return 11
  fi
  if ! colab_cmd upload -s "$VM_SESSION" "$WORKER" /content/nemu_worker.py </dev/null >>"$LOG" 2>&1; then
    log "ワーカーを VM に送れませんでした。"
    return 11
  fi
  if [[ -f "$API_MODULE" ]]; then
    colab_cmd upload -s "$VM_SESSION" "$API_MODULE" /content/nemu_api.py </dev/null >>"$LOG" 2>&1 || log "SDAI の入口のファイルを送れませんでした。"
  fi
  make_secret_files
  local sok=1
  colab_cmd upload -s "$VM_SESSION" "$STATE_DIR/rclone.up" /content/nemu_rclone.conf </dev/null >>"$LOG" 2>&1 || sok=0
  colab_cmd upload -s "$VM_SESSION" "$STATE_DIR/age.up" /content/nemu_age_key </dev/null >>"$LOG" 2>&1 || sok=0
  rm -f "$STATE_DIR/rclone.up" "$STATE_DIR/age.up"
  if (( ! sok )); then log "Drive の設定か age の鍵を VM に送れませんでした。"; return 11; fi
  rm -f "$API_URL_FILE"
  if [[ -s "$API_AUTH_FILE" ]]; then   # 送るのはハッシュだけ。起動係が読んだらすぐ消す
    local ah="$STATE_DIR/api_auth.up"
    (umask 077; sed -n 2p "$API_AUTH_FILE" >"$ah")
    colab_cmd upload -s "$VM_SESSION" "$ah" /content/nemu_api_auth </dev/null >>"$LOG" 2>&1 || log "SDAI の合言葉を送れませんでした。"
    rm -f "$ah"
  fi
  # 接続ごとに新しい印を VM に置く。前の接続の起動係がカーネルに残っていても、これを見て身を引く
  local attach="$STATE_DIR/attach" epid rc
  (umask 077; printf '%s-%s\n' "$(date +%s)" "$RANDOM" >"$attach")
  if ! colab_cmd upload -s "$VM_SESSION" "$attach" /content/nemu_attach </dev/null >>"$LOG" 2>&1; then
    log "VM に接続できませんでした。"
    return 11
  fi
  log "ワーカーに接続します（GPU $VM_GPU。動いていなければ起動します）。"
  touch "$BEAT"
  if [[ "${NEMU_DRY_RUN:-0}" == 1 ]]; then
    colab_cmd exec -s "$VM_SESSION" --timeout "$EXEC_TIMEOUT" -f "$LAUNCHER" </dev/null > >(filter_output) 2>&1 &
  else
    colab exec -s "$VM_SESSION" --timeout "$EXEC_TIMEOUT" -f "$LAUNCHER" </dev/null > >(filter_output) 2>&1 &
  fi
  epid=$!
  trap 'kill "$epid" 2>/dev/null; exit 143' TERM INT HUP
  # 見張り: 出力がまったく来ないまま長く経ったら（固まった接続）、打ち切ってつなぎ直す
  while kill -0 "$epid" 2>/dev/null; do
    sleep 5
    if try_upgrade; then
      kill "$epid" 2>/dev/null; sleep 5; kill -9 "$epid" 2>/dev/null
      wait "$epid" 2>/dev/null
      return 20
    fi
    if (( $(date +%s) - $(stat -c %Y "$BEAT") > EXEC_TIMEOUT + 300 )); then
      echo "$(date '+%F %T') ワーカーからの応答が $(( (EXEC_TIMEOUT + 300) / 60 )) 分ありません。接続をやり直します。" | tee -a "$LOG" "$WORKLOG"
      kill "$epid" 2>/dev/null; sleep 10; kill -9 "$epid" 2>/dev/null
      break
    fi
  done
  wait "$epid"; rc=$?
  sleep 1   # 出力の残りを書き終えるのを待つ
  return "$rc"
}

wait_token_change() {
  local before; before="$(stat -c %Y "$TOKEN_FILE" 2>/dev/null || echo 0)"
  log "GitHub トークンが使えません（期限切れ・権限不足）。別の画面で「$SELF token」を実行してください。GPU は確保したまま待ちます。"
  while [[ ! -e "$STOPFILE" ]] && [[ "$(stat -c %Y "$TOKEN_FILE" 2>/dev/null || echo 0)" == "$before" ]]; do sleep 5; done
  [[ -e "$STOPFILE" ]] || log "新しいトークンを受け取りました。再開します。"
}

nap() {  # 停止の指示が来たらすぐ起きる sleep
  local n=0
  while (( n < $1 )) && [[ ! -e "$STOPFILE" ]]; do sleep 5; n=$((n + 5)); done
}

RUNJOB=""
on_signal() {
  [[ -n "$RUNJOB" ]] && kill "$RUNJOB" 2>/dev/null
  if [[ -e "$STOPFILE" ]]; then
    release_vm
    log "=== 停止しました ==="
  else
    log "=== この画面のスクリプトを終了します。GPU（$VM_GPU）は確保したままです。次に「$SELF」を起動すると引き継ぎます（返却は「$SELF stop」）。==="
  fi
  rm -f "$PIDFILE"
  exit 130
}

cmd_run() {
  need_cli
  [[ -s "$TOKEN_FILE" ]] || { echo "GitHub トークンが未登録です。先に「$SELF setup」を実行してください。" >&2; exit 1; }
  [[ -f "$WORKER" ]] || { echo "$WORKER が見つかりません。リポジトリを最新にしてください（git pull）。" >&2; exit 1; }
  local why; why="$(secure_problem)" || { echo "画像の保存先の準備が足りません: $why 「$SELF secure-check」で確かめてください。" >&2; exit 1; }
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "すでに動いています（PID $(cat "$PIDFILE")）。様子を見るには「$SELF log」、止めるには「$SELF stop」。" >&2
    exit 1
  fi
  # まず自分自身を最新にする。更新されたら、新しい版で起動し直す（古い版のまま GPU を扱わないように）
  if [[ "${NEMU_REEXEC:-0}" != 1 ]]; then
    local head0; head0="$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null)"
    update_repo
    if [[ "$(git -C "$REPO_DIR" rev-parse HEAD 2>/dev/null)" != "$head0" ]]; then
      NEMU_REEXEC=1 exec "$SELF" run
    fi
  fi
  echo $$ >"$PIDFILE"
  rm -f "$STOPFILE"
  rotate_logs
  trap on_signal INT TERM HUP
  load_vm
  [[ -z "$WANT_GPU" ]] && WANT_GPU="${VM_GPU:-${PREFER_GPU:-T4}}"
  log "=== 起動（希望 GPU $WANT_GPU）。作業録: $WORKLOG ==="
  if [[ -n "$VM_SESSION" ]]; then
    if vm_alive; then log "前回確保した GPU（$VM_GPU）を引き継ぎます。"
    else log "前回の GPU（$VM_GPU）はもう使えませんでした。"; forget_vm; fi
  fi
  # 引き継いだ GPU と希望が違うときは、新しい方が取れた場合だけ切り替える
  if [[ -n "$VM_SESSION" && "${WANT_GPU^^}" != "${VM_GPU^^}" ]]; then switch_gpu "${WANT_GPU^^}"; fi

  local delay=30 rc started fresh=0 g
  while [[ ! -e "$STOPFILE" ]]; do
    update_repo
    if [[ -z "$VM_SESSION" ]]; then
      if ! provision; then
        log "${delay} 秒後にもう一度確保を試みます。"
        nap "$delay"; delay=$(( delay * 2 > 600 ? 600 : delay * 2 )); continue
      fi
      delay=30; fresh=1
    elif (( ! fresh )) && ! vm_alive; then
      log "GPU（$VM_GPU）との接続が切れました（Colab 側の時間切れなど）。確保し直します。"
      forget_vm; continue
    fi

    started=$(date +%s); fresh=0
    run_worker & RUNJOB=$!; wait "$RUNJOB"; rc=$?; RUNJOB=""
    [[ -e "$STOPFILE" ]] && break
    case $rc in
      0)  log "Claude から停止の指示が来ました。"; touch "$STOPFILE"; break ;;
      3)  wait_token_change; continue ;;
      20) load_vm; WANT_GPU="$VM_GPU"; continue ;;
      4)  log "この VM では GPU が使えませんでした。確保し直します。"; release_vm; continue ;;
      6)  log "画像の保存先（Google Drive・age の鍵）の準備に問題があり、生成を始めずに止めました。「$SELF secure-check」で確かめてください。"; touch "$STOPFILE"; break ;;
      5)  g="$(grep -o 'NEMU_RESTART gpu=[A-Z0-9]*' "$LOG" | tail -n 1 | cut -d= -f2)"
          log "Claude から再起動の指示が来ました。"
          if [[ -n "$g" && "$g" != "$VM_GPU" ]]; then WANT_GPU="$g"; switch_gpu "$g"; fi
          delay=30; continue ;;   # 同じ VM のまま、最新のワーカーで起動し直す
      130) log "ワーカーが中断されました。" ;;
      *)  log "ワーカーが終了しました（コード $rc）。" ;;
    esac
    # 長く動いたあとの終了はすぐ再開。短時間で続けて落ちるときは間隔を広げる（GPU は確保したまま）。
    if (( $(date +%s) - started > 1800 )); then delay=30; fi
    log "${delay} 秒後に、同じ GPU のままワーカーにつなぎ直します（動き続けていればそのまま、止まっていれば起動し直します）。"
    nap "$delay"; delay=$(( delay * 2 > 600 ? 600 : delay * 2 ))
  done
  trap - INT TERM HUP
  release_vm
  rm -f "$PIDFILE"
  log "=== 停止しました ==="
}

cmd_stop() {
  touch "$STOPFILE"
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    kill -TERM "$(cat "$PIDFILE")" 2>/dev/null || true
    echo "停止を指示しました。数秒で GPU が返却されます。"
  else
    need_cli
    load_vm
    release_vm >/dev/null
    rm -f "$PIDFILE"
    echo "スクリプトは動いていませんでした（確保したままの GPU があれば返却しました）。"
  fi
}

cmd_status() {
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "稼働中（PID $(cat "$PIDFILE")）"
  else
    echo "スクリプトは停止中"
  fi
  load_vm
  [[ -n "$VM_SESSION" ]] && echo "確保中の GPU: $VM_GPU（$(cut -d' ' -f3 "$VMFILE") から）"
  if [[ -f "$BEAT" ]]; then
    local age=$(( $(date +%s) - $(stat -c %Y "$BEAT") ))
    echo "ワーカーからの最後の出力: ${age} 秒前$( (( age > 300 )) && echo '（5分以上なにも来ていません）')"
  fi
  if [[ -s "$NOW" ]]; then
    echo "--- いまの様子 ---"
    awk -F'\t' '{ printf "%s（%s）: %s\n", $1, $2, $3 }' "$NOW"
  fi
  if [[ "${NEMU_DRY_RUN:-0}" != 1 ]] && command -v colab >/dev/null 2>&1; then
    echo "--- コンピューティング ユニット ---"
    timeout 30 colab usage 2>/dev/null || echo "（取得できませんでした）"
  fi
  [[ -f "$WORKLOG" ]] && { echo "--- 作業録の末尾（$WORKLOG）---"; tail -n 25 "$WORKLOG"; }
}

cmd_api_pass() {
  local u p1 p2
  read -r -p "SDAI で使うユーザー名（既定: nemu）: " u; u="${u:-nemu}"
  [[ "$u" == *:* ]] && { echo "ユーザー名に : は使えません。" >&2; exit 1; }
  read -r -s -p "パスワード（12 文字以上）: " p1; echo
  read -r -s -p "もう一度: " p2; echo
  [[ "$p1" == "$p2" ]] || { echo "一致しませんでした。" >&2; exit 1; }
  (( ${#p1} >= 12 )) || { echo "12 文字以上にしてください。" >&2; exit 1; }
  (umask 077; { printf '%s\n' "$u"; printf '%s' "$u:$p1" | sha256sum | cut -d' ' -f1; } >"$API_AUTH_FILE")
  unset p1 p2
  echo "保存しました（パスワードそのものは保存せず、ハッシュだけを $API_AUTH_FILE に置きました）。"
  echo "次にワーカーが起動したときから使えます。いま動いているワーカーに反映するには、Claude に「ワーカーを再起動して」と頼んでください（GPU は確保したままです）。"
}

cmd_api() {
  if [[ ! -s "$API_AUTH_FILE" ]]; then echo "SDAI の入口は未設定です。「$SELF api-pass」で設定してください。"; return; fi
  echo "ユーザー名: $(sed -n 1p "$API_AUTH_FILE")"
  if [[ -s "$API_URL_FILE" ]]; then
    echo "接続先 URL: $(cat "$API_URL_FILE")"
    echo "SDAI FOSS の設定: サーバーの種類「Automatic1111」→ URL に上のアドレス → 認証あり（ユーザー名・パスワード）"
  else
    echo "接続先 URL: まだ届いていません（ワーカーの起動中か、入口を有効にする前に起動したワーカーです）。"
  fi
}

cmd_hash() {
  echo "--- 手元のファイル（git の $(git -C "$REPO_DIR" log --oneline -1 2>/dev/null | cut -c1-50)）---"
  (cd "$REPO_DIR" && sha256sum colab/nemu_worker.py colab/nemu_api.py colab/nemu_launch.py 2>/dev/null)
  echo "--- いま VM で動いているワーカーが起動時に報告したもの ---"
  if [[ -s "$HASH_FILE" ]]; then cat "$HASH_FILE"; else echo "（まだ報告がありません。ワーカー 4 版以降が起動すると記録されます）"; fi
  echo "worker= と api= の値が、上の nemu_worker.py・nemu_api.py と同じなら、その版が動いています。"
}

case "${1:-run}" in
  run|start) cmd_run ;;
  setup)     cmd_setup ;;
  stop)      cmd_stop ;;
  status)    cmd_status ;;
  log)       touch "$WORKLOG"; tail -n 40 -f "$WORKLOG" ;;
  token)     save_token ;;
  usage)     need_cli; colab usage ;;
  api-pass)  cmd_api_pass ;;
  api)       cmd_api ;;
  api-off)   rm -f "$API_AUTH_FILE" "$API_URL_FILE"; echo "SDAI の入口を使わない設定にしました（次のワーカー起動から）。" ;;
  hash)      cmd_hash ;;
  secure-check) cmd_secure_check ;;
  pubkey)    cmd_pubkey ;;
  archive)   cmd_archive ;;
  pull)      shift; cmd_pull "$@" ;;
  preview)   cmd_preview "${2:-}" ;;
  job)       cmd_job "${2:-}" ;;
  gallery)   cmd_gallery "${2:-}" ;;
  -h|--help|help) sed -n '2,28p' "$SELF" ;;
  *) echo "使い方: $SELF [setup|run|stop|status|log|token|usage|api-pass|api|api-off|hash|secure-check|pubkey|archive|pull|preview|job]" >&2; exit 2 ;;
esac
