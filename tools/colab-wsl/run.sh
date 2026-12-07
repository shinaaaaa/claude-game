#!/usr/bin/env bash
# ネム画像ラボを WSL（Ubuntu）から Colab CLI で動かし続けるスクリプト。
#
#   ./tools/colab-wsl/run.sh setup   # 初回だけ: CLI の導入・Google ログイン・GitHub トークン登録
#   ./tools/colab-wsl/run.sh         # 起動（GPU 確保 → ワーカー実行 → 落ちたら自動で作り直し）
#   ./tools/colab-wsl/run.sh stop    # 止める（GPU を返却）
#   ./tools/colab-wsl/run.sh status  # いまの状態とログの末尾
#   ./tools/colab-wsl/run.sh token   # GitHub トークンを入れ直す
#
# 環境変数: NEMU_GPU（既定 T4。L4 なら L4 → だめなら T4）、NEMU_SESSION（既定 nemu）、
#           NEMU_EXEC_TIMEOUT（無出力で打ち切る秒数。既定 1200）、NEMU_DRY_RUN=1（colab を呼ばずに流れだけ確認）
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$HERE/../.." && pwd)"
WORKER="$REPO_DIR/colab/nemu_worker.py"
SESSION="${NEMU_SESSION:-nemu}"
GPU="${NEMU_GPU:-T4}"
EXEC_TIMEOUT="${NEMU_EXEC_TIMEOUT:-1200}"
CONF_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/nemu-lab"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/nemu-lab"
TOKEN_FILE="$CONF_DIR/token"
LOG="$STATE_DIR/run.log"
PIDFILE="$STATE_DIR/run.pid"
STOPFILE="$STATE_DIR/stop"
REMOTE_TOKEN="/content/nemu_token"

# WSL には OS のキーリングが無いので、Colab CLI のログイン情報はファイル型キーリングに保存する
# （~/.local/share/python_keyring/ 、自分しか読めない権限）。これが無いと毎回ログインを求められる。
export PYTHON_KEYRING_BACKEND="${PYTHON_KEYRING_BACKEND:-keyrings.alt.file.PlaintextKeyring}"
export PATH="$HOME/.local/bin:$PATH"

mkdir -p "$CONF_DIR" "$STATE_DIR"
chmod 700 "$CONF_DIR" 2>/dev/null || true

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }

colab_cmd() {
  if [[ "${NEMU_DRY_RUN:-0}" == 1 ]]; then
    echo "[dry-run] colab $*"
    case "${1:-}" in exec) sleep 1
      [[ "${NEMU_DRY_EXEC_RC:-1}" == 5 ]] && echo "NEMU_RESTART gpu=L4"
      return "${NEMU_DRY_EXEC_RC:-1}";; esac
    return 0
  fi
  colab "$@"
}

need_cli() {
  if [[ "${NEMU_DRY_RUN:-0}" == 1 ]]; then return 0; fi
  if ! command -v colab >/dev/null 2>&1; then
    echo "Colab CLI が入っていません。先に「$0 setup」を実行してください。" >&2
    exit 1
  fi
}

save_token() {
  local t
  echo "GitHub の fine-grained トークンを貼り付けて Enter（画面には表示されません）:"
  IFS= read -rs t; echo
  t="${t//[[:space:]]/}"
  if [[ ! "$t" =~ ^[A-Za-z0-9_]{20,}$ ]]; then
    echo "トークンの形式が違うようです（github_pat_… か ghp_… のはず）。もう一度「$0 token」を実行してください。" >&2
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
  colab sessions || { echo "ログインに失敗しました。もう一度「$0 setup」を実行してください。" >&2; exit 1; }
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
  echo "準備完了です。「$0」で起動します（止めるときは「$0 stop」）。"
}

provision() {
  # 前回の残りがあれば片付けてから、GPU を確保する。L4 指定なら L4 → T4 の順に試す。
  colab_cmd stop -s "$SESSION" </dev/null >>"$LOG" 2>&1 || true
  local g
  local gpus=("$GPU")
  [[ "${GPU^^}" != T4 ]] && gpus+=(T4)
  for g in "${gpus[@]}"; do
    log "GPU（$g）を確保しています…"
    if colab_cmd new -s "$SESSION" --gpu "$g" </dev/null >>"$LOG" 2>&1; then
      log "確保しました（$g）。"
      return 0
    fi
    log "$g を確保できませんでした。"
  done
  return 1
}

update_repo() {
  # Claude が直したワーカーを次の起動から使えるように、手元のリポジトリを最新にする（失敗しても続ける）
  [[ "${NEMU_DRY_RUN:-0}" == 1 || "${NEMU_NO_PULL:-0}" == 1 ]] && return 0
  if git -C "$REPO_DIR" pull --ff-only -q </dev/null >>"$LOG" 2>&1; then
    log "リポジトリを最新にしました（$(git -C "$REPO_DIR" log --oneline -1 | cut -c1-60)）。"
  else
    log "リポジトリの更新に失敗しました（手元の版で続けます）。"
  fi
}

run_once() {
  update_repo
  provision || return 10
  if ! colab_cmd upload -s "$SESSION" "$TOKEN_FILE" "$REMOTE_TOKEN" </dev/null >>"$LOG" 2>&1; then
    log "トークンを VM に送れませんでした。"
    return 11
  fi
  log "ワーカーを起動します（ここからは自動で動きます）。"
  colab_cmd exec -s "$SESSION" --timeout "$EXEC_TIMEOUT" -f "$WORKER" </dev/null 2>&1 \
    | while IFS= read -r line; do printf '%s %s\n' "$(date '+%T')" "$line"; done >>"$LOG"
  return "${PIPESTATUS[0]}"
}

cleanup() {
  log "停止します。GPU を返却しています…"
  colab_cmd stop -s "$SESSION" </dev/null >>"$LOG" 2>&1 || true
  rm -f "$PIDFILE"
  log "停止しました。"
}

cmd_run() {
  need_cli
  if [[ ! -s "$TOKEN_FILE" ]]; then
    echo "GitHub トークンが未登録です。先に「$0 setup」を実行してください。" >&2
    exit 1
  fi
  if [[ ! -f "$WORKER" ]]; then
    echo "$WORKER が見つかりません。リポジトリを最新にしてください（git pull）。" >&2
    exit 1
  fi
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "すでに動いています（PID $(cat "$PIDFILE")）。止めるときは「$0 stop」。" >&2
    exit 1
  fi
  echo $$ > "$PIDFILE"
  rm -f "$STOPFILE"
  trap 'cleanup; exit 130' INT TERM
  log "=== 起動（セッション $SESSION / GPU $GPU）。ログ: $LOG ==="

  local delay=30 rc started
  while [[ ! -e "$STOPFILE" ]]; do
    started=$(date +%s)
    # バックグラウンドで動かして wait する（停止シグナルをすぐ受け取れるように）
    run_once & wait $!; rc=$?
    [[ -e "$STOPFILE" ]] && break
    case $rc in
      0)   log "停止の指示（control.json）で止まりました。"; break ;;
      5)   g="$(grep -o 'NEMU_RESTART gpu=[A-Z0-9]*' "$LOG" | tail -n 1 | cut -d= -f2)"
           [[ -n "$g" ]] && GPU="$g"
           log "再起動の指示で作り直します（GPU $GPU）。"; delay=30; continue ;;
      3)   log "GitHub トークンが使えません（期限切れ・権限不足）。「$0 token」で入れ直してから再起動してください。"; break ;;
      10)  log "GPU を確保できませんでした。" ;;
      130) log "ワーカーが中断されました。" ;;
      *)   log "ワーカーが終了しました（コード $rc）。" ;;
    esac
    # 長く動いたあとの終了（VM の時間切れなど）はすぐ作り直す。短時間で続けて落ちるときは間隔を広げる。
    if (( $(date +%s) - started > 1800 )); then delay=30; fi
    log "${delay} 秒後に作り直します。"
    local waited=0
    while (( waited < delay )) && [[ ! -e "$STOPFILE" ]]; do sleep 5; waited=$((waited + 5)); done
    delay=$(( delay * 2 )); (( delay > 600 )) && delay=600
  done
  trap - INT TERM
  cleanup
}

cmd_stop() {
  touch "$STOPFILE"
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    kill -TERM "$(cat "$PIDFILE")" 2>/dev/null || true
    echo "停止を指示しました。数秒で GPU が返却されます。"
  else
    need_cli
    colab_cmd stop -s "$SESSION" </dev/null >/dev/null 2>&1 || true
    rm -f "$PIDFILE"
    echo "動いていませんでした（念のため GPU の返却だけ行いました）。"
  fi
}

cmd_status() {
  if [[ -s "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "稼働中（PID $(cat "$PIDFILE")）"
  else
    echo "停止中"
  fi
  [[ -f "$LOG" ]] && { echo "--- ログの末尾（$LOG）---"; tail -n 20 "$LOG"; }
}

case "${1:-run}" in
  run|start) cmd_run ;;
  setup)     cmd_setup ;;
  stop)      cmd_stop ;;
  status)    cmd_status ;;
  token)     save_token ;;
  -h|--help|help) sed -n '2,12p' "$0" ;;
  *) echo "使い方: $0 [setup|run|stop|status|token]" >&2; exit 2 ;;
esac
