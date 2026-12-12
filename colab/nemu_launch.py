#!/usr/bin/env python3
"""ネム画像ラボ・起動係（Colab CLI 用）。tools/colab-wsl/run.sh が `colab exec -f` で実行します。

ワーカー（/content/nemu_worker.py）を Colab の接続とは切り離した別プロセスで動かし、
ここではその出力を流すだけにします。接続が切れても（Connection was lost）ワーカーは動き続け、
次の exec で「つなぎ直し」て出力の続きを流します。

- ワーカーが動いていなければ起動する（GitHub トークンは /content/nemu_token から受け取り、
  ワーカー専用の一時ファイルに移す。ワーカーは読んだらすぐ消す）。
- 動いていれば、つなぎ直して出力の続きを流す（届いたトークンは使わずに消す）。
- 終わっていて結果（終了コード）がまだ伝わっていなければ、それを伝える。
- 終了コードはワーカーのものをそのまま返す（0 停止の指示 / 3 トークン / 4 GPU 無し / 5 再起動の指示 / 1 その他）。
- 接続が切れたあとカーネルに残った古い起動係は、/content/nemu_attach が書き換わったら自分から抜ける
  （新しい exec がその後ろで待たされて固まらないように）。
- ワーカーが SILENT_KILL_SEC 以上まったく出力しないときは固まったとみなして止め、1 を返す。
"""
import os, signal, sys, time

C = os.environ.get("NEMU_CONTENT", "/content")
WORKER = f"{C}/nemu_worker.py"
LOG = f"{C}/nemu_worker.log"
PIDF = f"{C}/nemu_worker.pid"
RCF = f"{C}/nemu_worker.rc"
TOKEN_IN = f"{C}/nemu_token"
TOKEN_RUN = f"{C}/.nemu_token_run"
SECRET_IN = {"NEMU_RCLONE_CONF": f"{C}/nemu_rclone.conf", "NEMU_AGE_KEY": f"{C}/nemu_age_key"}  # Drive（暗号化）の設定と age の秘密鍵。読んだらすぐ消す
API_IN = f"{C}/nemu_api_auth"   # SDAI の入口の合言葉のハッシュ（「ユーザー名:パスワード」の SHA-256）。無ければ入口は開かない
ATTACH = f"{C}/nemu_attach"   # run.sh が exec の直前に新しい値を書く。値が変わったら古い起動係は身を引く
SILENT_KILL_SEC = float(os.environ.get("NEMU_SILENT_KILL_SEC", "900"))
POLL = 0.5


def say(msg):
    print(f"[起動係] {msg}", flush=True)


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:  # ゾンビ（終了済み）は動いていない扱い
        with open(f"/proc/{pid}/stat") as f:
            return f.read().split(") ", 1)[1][:1] != "Z"
    except OSError:
        return True


def read_pid():
    try:
        with open(PIDF) as f:
            return int(f.read().strip())
    except (OSError, ValueError):
        return None


def take_token():
    """届いたトークンを読み、元のファイルは必ず消す。"""
    t = ""
    if os.path.isfile(TOKEN_IN):
        try:
            with open(TOKEN_IN, encoding="utf-8") as f:
                t = f.read().strip()
        finally:
            try: os.remove(TOKEN_IN)
            except OSError: pass
    return t


def take_api_auth():
    """届いた合言葉のハッシュを読み、元のファイルは必ず消す（ワーカーには環境変数で渡し、ディスクに残さない）。"""
    a = ""
    if os.path.isfile(API_IN):
        try:
            with open(API_IN, encoding="utf-8") as f:
                a = f.read().strip().lower()
        finally:
            try: os.remove(API_IN)
            except OSError: pass
    return a if len(a) == 64 and all(c in "0123456789abcdef" for c in a) else ""


def take_secrets():
    """Drive の設定と age の秘密鍵を読み、元のファイルは必ず消す（ワーカーには環境変数で渡す）。"""
    out = {}
    for name, path in SECRET_IN.items():
        if os.path.isfile(path):
            try:
                with open(path, encoding="utf-8") as f:
                    out[name] = f.read()
            finally:
                try: os.remove(path)
                except OSError: pass
    return out


def start(token, api_auth="", secrets=None):
    import subprocess
    if not os.path.isfile(WORKER):
        say("ワーカーのファイルが VM にありません。")
        sys.exit(1)
    for p in (RCF, LOG):
        try: os.remove(p)
        except OSError: pass
    fd = os.open(TOKEN_RUN, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token)
    env = {k: v for k, v in os.environ.items() if k not in ("NEMU_GITHUB_TOKEN", "NEMU_LAB_TEST")}
    env.update(NEMU_TOKEN_FILE=TOKEN_RUN, PYTHONUNBUFFERED="1")
    env.pop("NEMU_API_AUTH", None)
    for k in SECRET_IN:
        env.pop(k, None)
    env.update(secrets or {})
    if api_auth:
        env["NEMU_API_AUTH"] = api_auth
    log = open(LOG, "ab")
    # 新しいセッション（setsid）で起動: カーネルの再起動や接続切れの巻き添えにならない
    p = subprocess.Popen(
        ["bash", "-c", f'{sys.executable} -u "{WORKER}"; echo $? > "{RCF}.tmp" && mv "{RCF}.tmp" "{RCF}"'],
        cwd=C, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
        start_new_session=True)
    log.close()
    with open(PIDF, "w") as f:
        f.write(str(p.pid))
    say(f"ワーカーを起動しました（PID {p.pid}）。")
    return p.pid, 0


def finish(pid):
    """ワーカーの終了コードを返し、伝えたことを記録する。"""
    rc = 1
    for _ in range(20):  # 終了コードの書き込みを少し待つ
        if os.path.isfile(RCF):
            break
        time.sleep(0.25)
    try:
        with open(RCF) as f:
            rc = int(f.read().strip() or 1)
    except (OSError, ValueError):
        say("ワーカーの終了コードが分かりませんでした。")
    for p in (RCF, PIDF):
        try: os.remove(p)
        except OSError: pass
    return rc


def stop_group(pid):
    for sig, wait in ((signal.SIGTERM, 15), (signal.SIGKILL, 5)):
        try:
            os.killpg(pid, sig)
        except ProcessLookupError:
            return
        end = time.time() + wait
        while time.time() < end and alive(pid):
            time.sleep(0.5)


def attach_id():
    try:
        with open(ATTACH) as f:
            return f.read().strip()
    except OSError:
        return ""


def follow(pid, offset, me):
    last_out = time.time()
    buf = b""
    while True:
        running = alive(pid)
        try:
            with open(LOG, "rb") as f:
                f.seek(offset)
                chunk = f.read()
        except OSError:
            chunk = b""
        if chunk:
            offset += len(chunk)
            buf += chunk
            *lines, buf = buf.split(b"\n")
            for ln in lines:
                print(ln.decode("utf-8", "replace").rstrip("\r").split("\r")[-1], flush=True)
            last_out = time.time()
        if me and attach_id() != me:
            # 接続が切れたあとも残っていた古い起動係。新しい接続に任せて抜ける（ワーカーは止めない）
            return 0
        if not running:
            if buf:
                print(buf.decode("utf-8", "replace"), flush=True)
            return finish(pid)
        if time.time() - last_out > SILENT_KILL_SEC:
            say(f"ワーカーが {SILENT_KILL_SEC / 60:.0f} 分以上なにも出力していません。固まったとみなして止めます。")
            stop_group(pid)
            for p in (RCF, PIDF):
                try: os.remove(p)
                except OSError: pass
            return 1
        time.sleep(POLL)


def main():
    token = take_token()
    api_auth = take_api_auth()
    secrets = take_secrets()
    me = attach_id()
    pid = read_pid()
    if pid and alive(pid):
        say(f"動いているワーカーにつなぎ直します（PID {pid}）。")
        try:
            size = os.path.getsize(LOG)
        except OSError:
            size = 0
        offset = max(0, size - 3000)
        rc = follow(pid, offset, me)
    elif pid and os.path.isfile(RCF):
        say("前回のワーカーは接続が切れている間に終わっていました。結果を伝えます。")
        try:
            with open(LOG, "rb") as f:
                f.seek(max(0, os.path.getsize(LOG) - 2000))
                print(f.read().decode("utf-8", "replace"), flush=True)
        except OSError:
            pass
        rc = finish(pid)
    else:
        if not token:
            say("GitHub トークンが VM に届いていません。")
            sys.exit(3)
        pid, offset = start(token, api_auth, secrets)
        rc = follow(pid, offset, me)
    sys.exit(rc)


if not os.environ.get("NEMU_LAUNCH_TEST"):
    main()
