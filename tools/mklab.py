#!/usr/bin/env python3
"""ネム画像ラボ（ジョブ待ち受け型の Colab ワーカー）を生成します。1 つの正本から 2 つを書き出します。

    colab/nemu_lab.ipynb   … ブラウザの Colab で「すべてのセルを実行」して使うノートブック
    colab/nemu_worker.py   … Colab CLI の `colab exec -f` で動かす、操作不要の版（tools/colab-wsl/run.sh が使う）

    python3 tools/mklab.py            # 両方を書き出す
    python3 tools/mklab.py --check    # 書き出さずに検査だけ（構文チェック＋書き出し済みファイルが最新か）

どちらも手で編集せず、このファイルを直して再生成してください。
"""
import ast, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "colab", "nemu_lab.ipynb")
OUT_WORKER = os.path.join(ROOT, "colab", "nemu_worker.py")
PIP_PKGS = ["diffusers", "transformers", "accelerate", "safetensors", "rembg[cpu]"]

cells = []
def md(s): cells.append({"cell_type": "markdown", "metadata": {}, "source": s.strip("\n")})

md(r"""
# ネム画像ラボ（放置で動く画像生成ワーカー）

このノートブックを動かしておくと、Claude が GitHub の `nemu-lab` ブランチに置いた「生成の注文」（`jobs/*.json`）を
この Colab が見つけて画像を生成し、結果（`results/<番号>/`）を同じブランチに返します。

## 最初の一回だけ：トークンを「シークレット」に登録
1. GitHub で Fine-grained token を作る（対象: このリポジトリだけ／権限: **Contents: Read and write**／期限は短めに）
2. この画面の左端にある **鍵のアイコン（シークレット）** を押す
3. 「新しいシークレットを追加」→ 名前に `GITHUB_TOKEN`、値にトークンを貼る
4. その行の **「ノートブックからのアクセス」をオン** にする

これで次からはトークンの入力は不要です（登録していないときだけ、実行中に入力欄が出ます）。

## 毎回の使い方
- メニューの **「ランタイム」→「すべてのセルを実行」** を押して、あとは放置で OK です（タブは開いたままにしてください）。
  - 「このノートブックは Google が作成したものではありません」と出たら「このまま実行」を押してください。
  - シークレットへのアクセス許可を聞かれたら「アクセスを許可」を押してください。
- GPU は無料の **T4** で動きます（L4 ならもっと速いです）。T4 ではメモリを節約する設定に自動で切り替わります。
- 注文が来ない間もずっと待ち受けを続けます。止めたいときは、いちばん下のセルの ■ を押してください。
- タブを開いておかずに Windows から自動で動かしたいときは、`tools/colab-wsl/README.md`（Colab CLI を使う方法）を見てください。

## 安全のための決まり
- 注文に書けるのは生成の設定（モデル・プロンプト・サイズ・枚数など）だけで、コードは実行しません。
- 露骨な表現・子どもに見える絵を避ける指定と、枚数・サイズ・ステップ数の上限は、注文の内容に関係なく毎回必ず適用します。
- トークンは画面にもログにも表示しません。使い終わったら GitHub でトークンを削除しても大丈夫です。
""")

# ---- コードの部品 --------------------------------------------------------------
# C_* はノートブックと CLI 版の両方で使う部品、NB_* はノートブック専用、CLI_* は CLI 版専用です。
# ノートブックのコードセルは 6 つ（設定／決まりごと／GitHub／準備／モデル／待ち受け）で、順番を変えないでください。

C_CONFIG = r'''
#@title 1. 設定（ふつうは変更不要）
REPO = "shinaaaaa/claude-game"  #@param {type:"string"}
BRANCH = "nemu-lab"  #@param {type:"string"}
DEFAULT_MODEL = "cagliostrolab/animagine-xl-4.0"  #@param {type:"string"}
POLL_SEC = 20  #@param {type:"integer"}
AUTO_DISCONNECT = True  #@param {type:"boolean"}
# ↑ Claude から停止の指示（control.json）が来たら、ランタイムを切断して GPU を返却します。
HEARTBEAT_SEC = 300          # 待ち受け中に status/worker.json を更新する間隔
ATTN_SLICING_ON_LOW_VRAM = False  # T4 で最初から attention slicing を使うか（SDPA の方が速いので通常は OOM 時のみ）
FALLBACK_MODELS = ["cagliostrolab/animagine-xl-3.1"]
W = "/content/lab"           # nemu-lab ブランチの作業フォルダ
WORKER_VERSION = 5
HEADLESS = False             # colab/nemu_worker.py（Colab CLI で動かす版）では True
'''

C_RULES = r'''
#@title 2. 決まりごと（安全設定・注文の検査・状態ファイル）
import json, os, sys, re, glob, time, math, random, datetime, types, hashlib, io

# 終了コード（CLI 版で tools/colab-wsl/run.sh が見分ける）
EXIT_STOPPED, EXIT_ERROR, EXIT_AUTH, EXIT_NO_GPU, EXIT_INTERRUPTED, EXIT_RESTART, EXIT_STORAGE = 0, 1, 3, 4, 130, 5, 6
RETRY_HINT = "自動で再試行します" if HEADLESS else "もう一度「すべてのセルを実行」してください"

def fatal(msg, code=EXIT_ERROR):
    """続けられないときに止める。ノートブックではメッセージを出して止め、CLI 版では終了コードで理由を伝える。"""
    if HEADLESS:
        print(msg, file=sys.stderr, flush=True)
        raise SystemExit(code)
    raise SystemExit(msg)

PROGRESS = {"t": time.time(), "out": time.time(), "phase": "準備"}  # 生存確認用（最後に進んだ時刻・最後に表示した時刻）

def progress(phase=None):
    PROGRESS["t"] = time.time()
    if phase:
        PROGRESS["phase"] = phase

def _canonical_safety():
    """安全設定の正本。生成のたびにここから読み直すので、注文ファイルや実行中の変数の書き換えでは弱められません。"""
    return ("nsfw, explicit, nude, nipples, pussy, penis, sex, child, loli, shota, aged down, toddler",
            "adult, mature female",
            types.MappingProxyType({"max_count": 8, "max_side": 1536, "max_steps": 50}))

SAFETY_NEG, SAFETY_POS, LIMITS = _canonical_safety()  # 表示用の写し（生成では使わず、毎回正本を読み直す）

def reassert_safety():
    global SAFETY_NEG, SAFETY_POS, LIMITS
    SAFETY_NEG, SAFETY_POS, LIMITS = _canonical_safety()
    return SAFETY_NEG, SAFETY_POS, LIMITS

def _tags(s):
    return [t.strip() for t in str(s or "").replace("\n", ",").split(",") if t.strip()]

def is_chibi(prompt):
    return re.search(r"\bchibi\b", str(prompt or ""), re.I) is not None

def apply_safety(prompt, negative):
    """(使うプロンプト, 使うネガティブ, 取り除いたタグ) を返す。
    ネガティブの先頭に必ず安全タグを付け、ちびキャラ以外はプロンプトの先頭に adult 系タグを付ける。
    安全タグと正反対のタグ（プロンプト中の nude など／ネガティブ中の adult など）は取り除く。"""
    neg_c, pos_c, _ = _canonical_safety()
    neg_set = {t.lower() for t in _tags(neg_c)}
    pos_set = {t.lower() for t in _tags(pos_c)}
    chibi = is_chibi(prompt)
    removed = []
    body = []
    for t in _tags(prompt):
        (removed if t.lower() in neg_set else body).append(t)
    if not body:
        raise ValueError("prompt が空です")
    jneg = []
    for t in _tags(negative):
        if t.lower() in neg_set:
            continue  # 重複なので省くだけ
        if not chibi and t.lower() in pos_set:
            removed.append("negative:" + t); continue
        jneg.append(t)
    p = ", ".join(body) if chibi else ", ".join([pos_c] + body)
    n = ", ".join([neg_c] + jneg)
    check_safety(p, n)
    return p, n, removed

def check_safety(prompt, negative):
    """生成の直前に呼ぶ最終確認。満たさなければ例外で止める。"""
    neg_c, pos_c, _ = _canonical_safety()
    if not str(negative).startswith(neg_c):
        raise RuntimeError("安全用のネガティブ指定が欠けています")
    if not is_chibi(prompt) and not str(prompt).startswith(pos_c):
        raise RuntimeError("安全用のプロンプト指定が欠けています")
    bad = {t.lower() for t in _tags(neg_c)} & {t.lower() for t in _tags(prompt)}
    if bad:
        raise RuntimeError("プロンプトに禁止タグがあります: " + ", ".join(sorted(bad)))

KNOWN_KEYS = {"mode", "prompt", "negative", "width", "height", "steps", "cfg", "seeds", "count",
              "init", "strength", "cutout", "png", "model", "scheduler"}
SCHEDULERS = ("euler_a", "euler")
_MODEL_RE = re.compile(r"[A-Za-z0-9][\w.-]*/[\w.-]+")
_SINGLE_RE = re.compile(r"hf:[\w.-]+/[\w.-]+/[\w./-]+\.safetensors")

def _num(v, default, cast, lo, hi, name):
    if v is None or v == "":
        v = default
    try:
        v = cast(v)
    except (TypeError, ValueError):
        raise ValueError(f"{name} が数値ではありません: {v!r}")
    if isinstance(v, float) and not math.isfinite(v):
        raise ValueError(f"{name} が不正です")
    return min(max(v, lo), hi)

def resolve_init(root, rel):
    if not isinstance(rel, str) or not rel.strip():
        raise ValueError("img2img には init（作業フォルダ内の画像パス）が必要です")
    base = os.path.realpath(root)
    p = os.path.realpath(os.path.join(base, rel))
    if not p.startswith(base + os.sep):
        raise ValueError("init は作業フォルダの中を指してください")
    if not os.path.isfile(p):
        raise ValueError(f"init の画像が見つかりません: {rel}")
    return p

def validate_model(spec):
    if spec in (None, ""):
        return None
    if not isinstance(spec, str) or ".." in spec or not (_MODEL_RE.fullmatch(spec) or _SINGLE_RE.fullmatch(spec)):
        raise ValueError(f"model の書き方が不正です: {spec!r}（例: owner/name または hf:owner/name/file.safetensors）")
    return spec

def normalize_job(job, root, rng=random):
    """注文 JSON を検査して、上限を当てはめた生成設定を返す（旧形式の注文もそのまま通る）。"""
    _, _, lim = _canonical_safety()
    if not isinstance(job, dict):
        raise ValueError("注文は JSON オブジェクトにしてください")
    mode = job.get("mode") or "txt2img"
    if mode not in ("txt2img", "img2img"):
        raise ValueError(f"mode は txt2img か img2img です: {mode!r}")
    prompt = job.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("prompt がありません")
    negative = job.get("negative") or ""
    if not isinstance(negative, str):
        raise ValueError("negative は文字列にしてください")
    side = lambda k, d: int(_num(job.get(k), d, int, 256, lim["max_side"], k)) // 8 * 8
    spec = {
        "mode": mode, "prompt": prompt, "negative": negative,
        "width": side("width", 832), "height": side("height", 1216),
        "steps": int(_num(job.get("steps"), 28, int, 1, lim["max_steps"], "steps")),
        "cfg": float(_num(job.get("cfg"), 5.5, float, 0.0, 30.0, "cfg")),
        "cutout": bool(job.get("cutout")), "png": bool(job.get("png")),
        "model": validate_model(job.get("model")),
        "scheduler": job.get("scheduler") or "euler_a",
        "init": None, "strength": None,
        "ignored_keys": sorted(set(job) - KNOWN_KEYS),
    }
    if spec["scheduler"] not in SCHEDULERS:
        raise ValueError(f"scheduler は {' / '.join(SCHEDULERS)} です: {spec['scheduler']!r}")
    seeds = job.get("seeds")
    if seeds not in (None, [], ""):
        if not isinstance(seeds, list):
            seeds = [seeds]
        seeds = [int(_num(s, 0, int, 0, 2**32 - 1, "seeds")) for s in seeds]
    else:
        count = int(_num(job.get("count"), 4, int, 1, lim["max_count"], "count"))
        seeds = [rng.randint(0, 2**31 - 1) for _ in range(count)]
    spec["seeds"] = seeds[:lim["max_count"]]
    if mode == "img2img":
        spec["init"] = resolve_init(root, job.get("init"))
        spec["strength"] = float(_num(job.get("strength"), 0.55, float, 0.01, 1.0, "strength"))
        if int(spec["steps"] * spec["strength"]) < 1:
            raise ValueError("steps × strength が 1 未満です（steps を増やすか strength を上げてください）")
    return spec

def pending_jobs(root):
    """結果（results/<id>/meta.json）がまだ無い注文の id を古い順に返す。"""
    ids = []
    files = glob.glob(os.path.join(root, "jobs", "*.json")) + glob.glob(os.path.join(root, "jobs", "*.json.age"))
    for jf in sorted(files):
        jid = re.sub(r"\.json(\.age)?$", "", os.path.basename(jf))
        if jid in ids or not re.fullmatch(r"[\w-]+", jid):
            continue
        if os.path.exists(os.path.join(root, "results", jid, "meta.json")):
            continue
        ids.append(jid)
    return ids

def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

def write_status(path, status):
    """status/worker.json を書く（途中で落ちても壊れないよう一時ファイル経由）。"""
    status = dict(status, updated=now_iso())
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)
    return status

def backoff_delay(n, base=5, cap=300):
    """n 回目の失敗のあとに待つ秒数（5, 10, 20, … 最大 cap）。"""
    return min(cap, base * 2 ** max(0, n - 1))

def mask_secret(text, secrets):
    text = str(text)
    for s in secrets:
        if s:
            text = text.replace(s, "***")
    return text

def is_oom(e):
    name = type(e).__name__
    return name == "OutOfMemoryError" or "out of memory" in str(e).lower()

class GitError(RuntimeError):
    pass

class SpeedMeter:
    """1 枚あたりの秒数を (メガピクセル × ステップ) あたりで学習して見積もる。"""
    def __init__(self):
        self.rate = None
    def add(self, sec, w, h, steps):
        work = max(w * h / 1e6 * max(steps, 1), 1e-6)
        r = sec / work
        self.rate = r if self.rate is None else 0.7 * self.rate + 0.3 * r
    def estimate(self, w, h, steps):
        return None if self.rate is None else self.rate * w * h / 1e6 * max(steps, 1)

def fmt_sec(s):
    if s is None:
        return "計測中"
    return f"約{s:.0f}秒" if s < 90 else f"約{s / 60:.0f}分"

print("安全設定:", SAFETY_NEG, "/", SAFETY_POS, "/", dict(LIMITS))
'''

NB_TOKEN = r'''
#@title 3. GitHub に接続（トークンはシークレット GITHUB_TOKEN から自動で読みます）
import subprocess, shutil, getpass

def _get_token():
    try:
        from google.colab import userdata
        t = userdata.get("GITHUB_TOKEN")
        if t and t.strip():
            return t.strip()
    except Exception as e:  # 未登録・アクセス未許可・Colab 以外
        print(f"シークレット GITHUB_TOKEN を読めませんでした（{type(e).__name__}）。")
    print("今回だけトークンを入力してください。いちばん上の説明どおりシークレットに登録すると、次からは入力不要です。")
    return getpass.getpass("GitHub トークン: ").strip()

TOKEN = _get_token()
if not TOKEN:
    fatal("トークンが空です。もう一度「すべてのセルを実行」してください。", EXIT_AUTH)
'''

CLI_TOKEN = r'''
# ---- GitHub に接続（トークンは VM に送られたファイルか環境変数から読み、読んだらファイルは消す）----
import subprocess, shutil

def _get_token():
    path = os.environ.get("NEMU_TOKEN_FILE") or "/content/nemu_token"
    t = ""
    if os.path.isfile(path):
        try:
            with open(path, encoding="utf-8") as f:
                t = f.read().strip()
        finally:
            try: os.remove(path)  # ディスクには残さず、メモリ上だけで持つ
            except OSError: pass
    if not t:
        t = os.environ.pop("NEMU_GITHUB_TOKEN", "").strip()
    if t and not re.fullmatch(r"[A-Za-z0-9_]+", t):
        fatal("トークンの形式が正しくありません（英数字と _ だけのはずです）。", EXIT_AUTH)
    return t

TOKEN = _get_token()
if not TOKEN:
    fatal("GitHub トークンが VM に届いていません（/content/nemu_token か NEMU_GITHUB_TOKEN）。", EXIT_AUTH)
'''

C_GIT = r'''
import shutil, subprocess
_GIT_ENV = dict(os.environ, GIT_TERMINAL_PROMPT="0", NEMU_GIT_TOKEN=TOKEN)
# トークンは URL や .git/config に書かず、環境変数から git に渡す
_CRED = '!f() { echo username=x-access-token; echo "password=$NEMU_GIT_TOKEN"; }; f'

def git(*args, check=True, cwd=W, timeout=180):
    try:
        r = subprocess.run(["git", "-c", "credential.helper=", "-c", f"credential.helper={_CRED}", *args],
                           cwd=cwd if cwd and os.path.isdir(cwd) else None, env=_GIT_ENV,
                           capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise GitError(f"git {args[0]} がタイムアウトしました")
    out = mask_secret(r.stdout + r.stderr, [TOKEN])
    if check and r.returncode != 0:
        raise GitError(f"git {args[0]} 失敗: {out.strip()[-400:]}")
    return out

def _abort_rebase():
    if any(os.path.isdir(f"{W}/.git/{d}") for d in ("rebase-merge", "rebase-apply")):
        git("rebase", "--abort", check=False)

def git_pull():
    try:
        git("pull", "-q", "--rebase", "--autostash", "origin", BRANCH)
    except GitError:
        _abort_rebase(); raise

def commit_all(msg):
    git("add", "-A")
    if git("status", "--porcelain").strip():
        git("commit", "-q", "-m", msg)

def push_with_retry(tries=5):
    """pull --rebase → push を、失敗したら間隔を倍々に広げて再試行。最後まで失敗したら False（コミットは手元に残り、次回まとめて送る）。"""
    for n in range(1, tries + 1):
        try:
            git_pull(); git("push", "-q", "origin", BRANCH)
            return True
        except GitError as e:
            last = str(e)
            if n < tries:
                time.sleep(backoff_delay(n, base=3, cap=60))
    print("\n送信できませんでした（あとで再送します）:", last[:200])
    return False

def sync(msg):
    commit_all(msg)
    return push_with_retry()

def _auth_problem(msg):
    m = msg.lower()
    return any(k in m for k in ("authentication failed", "403", "401", "permission", "not found", "could not read username"))

def connect():
    if os.path.isdir(f"{W}/.git"):
        try:
            commit_all("lab: leftover local changes"); git_pull(); git("push", "-q", "origin", BRANCH)
            return "前回の作業フォルダを使います"
        except GitError as e:
            print("作業フォルダを作り直します:", str(e)[:200])
    shutil.rmtree(W, ignore_errors=True)
    for n in range(1, 6):
        try:
            git("clone", "-q", "--depth", "1", "--branch", BRANCH, f"https://github.com/{REPO}.git", W, cwd=None)
            break
        except GitError as e:
            if _auth_problem(str(e)):
                print(str(e)[:400])
                fatal("GitHub に接続できません。トークンの期限・対象リポジトリ・Contents: Read and write 権限を確認してください。", EXIT_AUTH)
            print(f"接続に失敗（{n}回目）。少し待って再試行します。")
            time.sleep(backoff_delay(n))
    else:
        fatal(f"GitHub に接続できませんでした。少し時間をおいて、{RETRY_HINT}。")
    git("config", "user.name", "nemu-colab"); git("config", "user.email", "nemu-colab@users.noreply.github.com")
    return "接続しました"

print(connect(), "→", git("log", "--oneline", "-1").strip())
'''

NB_INSTALL = r'''
#@title 4. 準備：ライブラリのインストールと GPU の確認（数分）
!pip -q install -U PIP_PKGS > /content/pip.log 2>&1 || tail -n 20 /content/pip.log
'''.replace("PIP_PKGS", " ".join(f'"{p}"' if "[" in p else p for p in PIP_PKGS))

CLI_INSTALL = r'''
# ---- 準備：ライブラリのインストール（静かに。ログは /content/pip.log）----
def pip_install(pkgs, log="/content/pip.log"):
    with open(log, "w") as f:
        p = subprocess.Popen([sys.executable, "-m", "pip", "-q", "install", "-U", *pkgs],
                             stdout=f, stderr=subprocess.STDOUT)
        while p.poll() is None:
            progress(); time.sleep(5)
    if p.returncode:
        with open(log, encoding="utf-8", errors="replace") as f:
            print("pip install に失敗しました:\n" + "".join(f.readlines()[-20:]), flush=True)

if not SKIP_INSTALL:
    print("ライブラリをインストールしています（数分）…", flush=True)
    pip_install(PIP_PKGS)
'''.replace("PIP_PKGS", repr(PIP_PKGS))

C_GPU = r'''
import gc, warnings, logging
os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
warnings.filterwarnings("ignore")
import torch
if not torch.cuda.is_available():
    fatal("GPU が見つかりません。GPU 付きのセッションを作り直します。" if HEADLESS else
          "GPU がありません。「ランタイム」→「ランタイムのタイプを変更」で T4 か L4 の GPU を選び、もう一度「すべてのセルを実行」してください。", EXIT_NO_GPU)
import diffusers, transformers, huggingface_hub
diffusers.utils.logging.set_verbosity_error(); transformers.utils.logging.set_verbosity_error()
huggingface_hub.utils.disable_progress_bars()
GPU_NAME = torch.cuda.get_device_name(0)
VRAM_GB = torch.cuda.get_device_properties(0).total_memory / 2**30
LOW_VRAM = VRAM_GB < 20
print(f"GPU: {GPU_NAME}（{VRAM_GB:.0f} GB）／ 省メモリ設定: {'あり' if LOW_VRAM else 'なし'} ／ SDPA: {hasattr(torch.nn.functional, 'scaled_dot_product_attention')}")
'''

C_MODEL = r'''
#@title 5. モデルの読み込み（初回はダウンロードに数分）
from diffusers import (StableDiffusionXLPipeline, StableDiffusionXLImg2ImgPipeline, AutoencoderKL,
                       EulerAncestralDiscreteScheduler, EulerDiscreteScheduler)
VAE = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=torch.float16, low_cpu_mem_usage=True)
pipe = img2img = None
MODEL = None
MEM_LEVEL = 0          # 0 標準 / 1 省メモリ（attention slicing）/ 2 CPU オフロード
MEM_LEVEL_NAMES = ("標準", "省メモリ", "CPUオフロード")
_OFFLOADED = False

def free_memory():
    """モデルを外して GPU とメモリを空ける（VAE は使い回す）。"""
    global pipe, img2img, MODEL, _OFFLOADED
    if pipe is not None and _OFFLOADED:
        try: pipe.remove_all_hooks()
        except Exception: pass
    pipe = img2img = None
    MODEL = None; _OFFLOADED = False
    gc.collect()
    torch.cuda.empty_cache()

def _from_hub(spec):
    if spec.startswith("hf:"):
        owner, name, fname = spec[3:].split("/", 2)
        return StableDiffusionXLPipeline.from_single_file(
            f"https://huggingface.co/{owner}/{name}/blob/main/{fname}", vae=VAE, torch_dtype=torch.float16)
    kw = dict(vae=VAE, torch_dtype=torch.float16, use_safetensors=True, low_cpu_mem_usage=True)
    try:
        return StableDiffusionXLPipeline.from_pretrained(spec, variant="fp16", **kw)  # fp16 版があればダウンロードも RAM も半分
    except Exception:
        return StableDiffusionXLPipeline.from_pretrained(spec, **kw)

def _apply_memory(p, level):
    global _OFFLOADED
    if LOW_VRAM or level >= 1:
        p.vae.enable_tiling(); p.vae.enable_slicing()
    else:
        p.vae.disable_tiling(); p.vae.disable_slicing()
    if level >= 1 or (LOW_VRAM and ATTN_SLICING_ON_LOW_VRAM):
        p.enable_attention_slicing()
    if level >= 2:
        p.enable_model_cpu_offload(); _OFFLOADED = True
    else:
        p.to("cuda")
    p.set_progress_bar_config(disable=True)

def load_model(spec, level=None):
    """spec: Hugging Face の SDXL リポジトリ名（例 cagliostrolab/animagine-xl-4.0）
    または単一ファイル 'hf:リポジトリ名/ファイル名.safetensors'。SDXL 系のみ。"""
    global pipe, img2img, MODEL, MEM_LEVEL
    level = MEM_LEVEL if level is None else level
    if pipe is not None and spec == MODEL and level == MEM_LEVEL:
        return
    free_memory()
    t0 = time.time()
    p = _from_hub(spec)
    p.scheduler = EulerAncestralDiscreteScheduler.from_config(p.scheduler.config)
    _apply_memory(p, level)
    pipe = p
    img2img = StableDiffusionXLImg2ImgPipeline(**p.components)
    img2img.set_progress_bar_config(disable=True)
    MODEL, MEM_LEVEL = spec, level
    print(f"モデル: {MODEL}（{MEM_LEVEL_NAMES[level]}、読み込み {time.time() - t0:.0f} 秒）")

for _m in [DEFAULT_MODEL] + FALLBACK_MODELS:
    try:
        load_model(_m); break
    except Exception as e:
        print(f"{_m} を読み込めませんでした: {str(e)[:300]}")
        free_memory()
if pipe is None:
    fatal(f"モデルを読み込めませんでした。{RETRY_HINT}。")
'''

C_WORKER = r'''
#@title 6. 待ち受け（ここから先は放置で OK。止めるときは ■）
import traceback
from PIL import Image
display = None
if not HEADLESS:
    try:
        from IPython.display import display, Pretty
    except ImportError:
        pass

class Line:
    """進み具合の表示。ノートブックでは 1 行だけを書き換え、CLI 版ではときどき 1 行ずつ出す（ログに残るので控えめに）。"""
    def __init__(self, every=None):
        self.h = display(Pretty(""), display_id=True) if display else None
        self.every = every if every is not None else (120 if HEADLESS else 0.5)
        self.t = 0
    def __call__(self, text, force=True):
        progress()  # 表示を省いても「進んでいる」ことは記録する
        if not force and time.time() - self.t < self.every:
            return
        self.t = PROGRESS["out"] = time.time()
        if self.h is not None:
            self.h.update(Pretty(text))
        elif HEADLESS:
            print(f"[{time.strftime('%H:%M:%S')}] {text}", flush=True)
        else:
            print("\r" + text, end="", flush=True)

LINE = Line()
SPEED = SpeedMeter()
STATUS_PATH = f"{W}/status/worker.json"
STATUS = {"state": "starting", "started": now_iso(), "worker_version": WORKER_VERSION,
          "runner": "colab-cli" if HEADLESS else "notebook",
          "gpu": GPU_NAME, "vram_gb": round(VRAM_GB, 1), "model": MODEL, "mem_level": MEM_LEVEL,
          "poll_sec": POLL_SEC, "queue": 0, "current_job": None,
          "jobs_done": 0, "jobs_failed": 0, "sec_per_image": None, "last_poll": None, "last_error": None}
_rembg = None

def cutout(im):
    global _rembg
    from rembg import remove, new_session
    if _rembg is None:  # 1 回だけ作る。GPU メモリを使わないよう CPU で動かす
        try: _rembg = new_session("isnet-anime", providers=["CPUExecutionProvider"])
        except TypeError: _rembg = new_session("isnet-anime")
    cut = remove(im, session=_rembg)
    box = cut.getchannel("A").point(lambda a: 255 if a > 16 else 0).getbbox()
    return cut.crop(box) if box else cut

def grid(images, cols=4, w=320):
    h = int(w * images[0].height / images[0].width)
    rows = (len(images) + cols - 1) // cols
    g = Image.new("RGB", (cols * w, rows * h), "white")
    for i, im in enumerate(images):
        g.paste(im.convert("RGB").resize((w, h)), ((i % cols) * w, (i // cols) * h))
    return g

def generate(spec, out, jid=""):
    # 安全設定と上限は、ここで毎回正本から読み直してから使う
    _, _, lim = reassert_safety()
    prompt, neg, removed = apply_safety(spec["prompt"], spec["negative"])
    wdt, hgt = min(spec["width"], lim["max_side"]), min(spec["height"], lim["max_side"])
    steps = min(spec["steps"], lim["max_steps"])
    seeds = list(spec["seeds"])[:lim["max_count"]]
    cfg = spec["cfg"]
    wait_for_api()
    with GPU_LOCK:
        load_model(spec["model"] or (MODEL if pipe is not None else None) or DEFAULT_MODEL)
    sch = EulerDiscreteScheduler if spec["scheduler"] == "euler" else EulerAncestralDiscreteScheduler
    init = Image.open(spec["init"]).convert("RGB").resize((wdt, hgt)) if spec["mode"] == "img2img" else None
    eff = max(1, int(steps * spec["strength"])) if init is not None else steps
    imgs, meta = [], []
    for k, seed in enumerate(seeds):
        est = SPEED.estimate(wdt, hgt, eff)
        left = None if est is None else est * (len(seeds) - k)
        def cb(p, i, t, kw, k=k):
            LINE(f"[job {jid}] {k + 1}/{len(seeds)}枚目 step {i + 1}/{eff} ｜ 1枚{fmt_sec(est)} ｜ 残り{fmt_sec(left)} ｜ 待ち {STATUS['queue']}件", force=False)
            return kw
        g = torch.Generator("cuda").manual_seed(seed)
        common = dict(prompt=prompt, negative_prompt=neg, num_inference_steps=steps, guidance_scale=cfg,
                      generator=g, callback_on_step_end=cb)
        check_safety(common["prompt"], common["negative_prompt"])
        wait_for_api()   # SDAI からの注文を先に通す（1 枚ごとに譲る）
        with GPU_LOCK:
            pipe.scheduler = img2img.scheduler = sch.from_config(pipe.scheduler.config)
            t0 = time.time()
            if init is None:
                im = pipe(width=wdt, height=hgt, **common).images[0]
            else:
                im = img2img(image=init, strength=spec["strength"], **common).images[0]
            sec = time.time() - t0
        SPEED.add(sec, wdt, hgt, eff)
        name = f"{k}_{seed}"
        if spec["png"]:
            im.save(f"{out}/{name}.png")
        else:
            im.save(f"{out}/{name}.jpg", quality=92)
        if spec["cutout"]:
            LINE(f"[job {jid}] {k + 1}/{len(seeds)}枚目 背景を透過中…")
            cutout(im).save(f"{out}/{name}_cut.png", optimize=True)
        imgs.append(im); meta.append({"index": k, "seed": seed, "sec": round(sec, 1)})
    grid(imgs).save(f"{out}/grid.jpg", quality=88)
    return {"model": MODEL, "images": meta, "prompt_used": prompt, "negative_used": neg,
            "removed_tags": removed, "scheduler": spec["scheduler"], "mode": spec["mode"],
            "width": wdt, "height": hgt, "steps": steps, "cfg": cfg, "strength": spec["strength"],
            "ignored_keys": spec["ignored_keys"]}

# GPU は 1 つなので、ジョブと SDAI の入口（CLI 版のみ）で順番に使う
import threading
GPU_LOCK = threading.Lock()
API_WAITING = [0]

def wait_for_api():
    while API_WAITING[0] > 0:
        time.sleep(0.2)

def heartbeat(push=False, msg="lab status"):
    STATUS.update(model=MODEL, mem_level=MEM_LEVEL,
                  sec_per_image=None if SPEED.rate is None else round(SPEED.estimate(832, 1216, 28), 1))
    write_status(STATUS_PATH, STATUS)
    if push:
        try: sync(msg)
        except Exception as e: STATUS["last_error"] = mask_secret(str(e), [TOKEN])[:300]

# 注文の読み書きの差し替え口（CLI 版は暗号化した注文と Google Drive への保存で上書きする）
def load_job(jid):
    p = f"{W}/jobs/{jid}.json"
    if not os.path.exists(p):
        raise ValueError("暗号化された注文（.json.age）は CLI 版ワーカーだけが読めます")
    with open(p, encoding="utf-8") as f:
        return json.load(f)

def is_special(job):
    return False

def run_special(jid, job, out):
    raise ValueError("この注文の種類はこの版では使えません")

def prepare_job(job):
    return job

def image_dir(jid, out):
    return out

def finish_job(jid, out, img_dir, meta, job):
    return meta

def cleanup_job(jid):
    pass

def run_job(jid):
    out = f"{W}/results/{jid}"
    os.makedirs(out, exist_ok=True)
    att_path = f"{out}/attempt.json"
    try: attempt = json.load(open(att_path)).get("n", 0) + 1
    except Exception: attempt = 1
    json.dump({"n": attempt, "at": now_iso()}, open(att_path, "w"))
    STATUS.update(state="working", current_job=jid)
    progress(f"job {jid}")
    LINE(f"[job {jid}] 開始 ｜ 待ち {STATUS['queue']}件")
    heartbeat(push=True, msg=f"lab start {jid}")
    t0, meta, err = time.time(), None, None
    if attempt > 2:
        err = "この注文の処理中にランタイムが2回落ちました（メモリ不足の可能性）。サイズや枚数を減らした注文にしてください。"
    else:
        job, spec = None, None
        try:
            job = load_job(jid)
            if not is_special(job):
                spec = normalize_job(prepare_job(job), W)
        except Exception as e:
            err = f"注文の内容に問題があります: {e}"
    if err is None and spec is None:
        try:
            meta = run_special(jid, job, out)
        except Exception:
            err = mask_secret(traceback.format_exc()[-3000:], [TOKEN])
    elif err is None:
        img_dir = image_dir(jid, out)
        for tries in (1, 2):
            oom = False
            try:
                meta = generate(spec, img_dir, jid); break
            except Exception as e:
                if is_oom(e) and tries == 1:
                    oom = True
                else:
                    err = mask_secret(traceback.format_exc()[-3000:], [TOKEN]); break
            if oom:  # except の外で解放する（例外が抱えている GPU テンソルを手放すため）
                want, lvl = MODEL or spec["model"] or DEFAULT_MODEL, min(MEM_LEVEL + 1, 2)
                LINE(f"[job {jid}] GPU メモリ不足 → {MEM_LEVEL_NAMES[lvl]}で読み直して再挑戦します")
                free_memory()
                try:
                    load_model(want, level=lvl)
                except Exception:
                    err = "メモリ不足のあとモデルを読み直せませんでした:\n" + mask_secret(traceback.format_exc()[-2000:], [TOKEN]); break
        if meta is not None:
            try:
                meta = finish_job(jid, out, img_dir, meta, job)
            except Exception:
                meta, err = None, "結果の保存に失敗しました:\n" + mask_secret(traceback.format_exc()[-2000:], [TOKEN])
    cleanup_job(jid)
    if meta is None:
        meta = {"ok": False, "error": err}
        with open(f"{out}/error.txt", "w", encoding="utf-8") as f:
            f.write(err + "\n")
        STATUS["jobs_failed"] += 1; STATUS["last_error"] = f"{jid}: {err.strip().splitlines()[-1][:200]}"
    else:
        meta["ok"] = True
        STATUS["jobs_done"] += 1
    meta.update(sec_total=round(time.time() - t0, 1), gpu=GPU_NAME, mem_level=MEM_LEVEL, attempt=attempt,
                finished=now_iso(), worker_version=WORKER_VERSION)
    with open(f"{out}/meta.json", "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    try: os.remove(att_path)
    except OSError: pass
    STATUS.update(state="idle", current_job=None)
    progress("待ち受け")
    ok = "完了" if meta["ok"] else "失敗（results/%s/error.txt）" % jid
    print(f"job {jid}: {ok} {meta['sec_total']:.0f}秒" + (f"（{len(meta['images'])}枚）" if meta["ok"] else ""))
    heartbeat(push=True, msg=f"lab result {jid}")

def stop_runtime():
    if HEADLESS or not AUTO_DISCONNECT:
        return  # CLI 版では呼び出し元（run.sh）が colab stop で GPU を返却する
    try:
        from google.colab import runtime
        print("ランタイムを切断します。再開するときは、もう一度「すべてのセルを実行」してください。")
        time.sleep(3); runtime.unassign()
    except Exception as e:
        print("ランタイムの自動切断はできませんでした:", type(e).__name__)

def read_control():
    """nemu-lab ブランチの control.json を読む。{"stop": true} で停止、{"restart": "<任意の新しい値>", "gpu": "L4"} で作り直し（CLI 版のみ）。"""
    try:
        with open(f"{W}/control.json") as f:
            c = json.load(f)
        return c if isinstance(c, dict) else {}
    except Exception:
        return {}

def worker_main():
    """待ち受けを続ける。停止の指示で止まったら "stopped"、■（Ctrl+C）で止めたら "interrupted" を返す。"""
    STATUS.update(state="idle")
    heartbeat(push=True, msg="lab worker started")
    print(f"待ち受け開始（{POLL_SEC}秒ごとに確認。止めるときは {'Ctrl+C' if HEADLESS else '■'}）", flush=True)
    last_beat, fails = time.time(), 0
    restart_seen = read_control().get("restart")  # 起動前からある再起動の指示は済んだものとして扱う
    try:
        while True:
            try:
                git_pull(); fails = 0
            except GitError as e:
                fails += 1
                STATUS["last_error"] = str(e)[:300]
                wait = backoff_delay(fails)
                LINE(f"GitHub に接続できません（{fails}回目）。{wait}秒後に再試行します")
            else:
                wait = POLL_SEC
                STATUS["last_poll"] = now_iso()
                ctl = read_control()
                if ctl.get("stop"):
                    print("\n停止の指示を受け取りました"); break
                if HEADLESS and ctl.get("restart") and ctl.get("restart") != restart_seen:
                    gpu = str(ctl.get("gpu") or "").upper()
                    gpu = gpu if gpu in ("T4", "L4", "A100", "H100", "G4") else ""
                    STATUS.update(state="restarting", current_job=None)
                    heartbeat(push=True, msg="lab worker restarting")
                    print(f"\n再起動の指示を受け取りました（GPU: {gpu or 'そのまま'}）", flush=True)
                    print(f"NEMU_RESTART gpu={gpu}", flush=True)
                    return "restart"
                pending = pending_jobs(W)
                STATUS["queue"] = len(pending)
                if pending:
                    run_job(pending[0])
                    last_beat = time.time()
                    continue
            if time.time() - last_beat >= HEARTBEAT_SEC:
                heartbeat(push=True); last_beat = time.time()
            LINE(f"待ち受け中 {time.strftime('%H:%M:%S')} ｜ 待ち 0件 ｜ 済 {STATUS['jobs_done']}件 ｜ "
                 f"1枚{fmt_sec(SPEED.estimate(832, 1216, 28))}", force=False)
            time.sleep(wait)
    except KeyboardInterrupt:
        STATUS.update(state="stopped-by-user", current_job=None)
        heartbeat(push=True, msg="lab worker stopped")
        print("\n止めました。" + ("" if HEADLESS else "再開するときはこのセルをもう一度実行してください。"))
        return "interrupted"
    STATUS.update(state="stopped", current_job=None)
    heartbeat(push=True, msg="lab worker stopped")
    stop_runtime()
    return "stopped"

if not HEADLESS and not os.environ.get("NEMU_LAB_TEST"):
    worker_main()
'''

CLI_HEADER = r'''
#!/usr/bin/env python3
"""ネム画像ラボ・CLI 版ワーカー（操作不要で動く版）。

このファイルは tools/mklab.py が colab/nemu_lab.ipynb と同じ正本から生成します。直接編集しないでください。
Colab CLI（https://github.com/googlecolab/google-colab-cli）で動かします。ふつうは tools/colab-wsl/run.sh が
次の手順を自動で繰り返すので、手で打つ必要はありません:

    colab new -s nemu --gpu T4
    colab upload -s nemu ~/.config/nemu-lab/token /content/nemu_token
    colab exec -s nemu --timeout 1200 -f colab/nemu_worker.py
    colab stop -s nemu

- GitHub トークンは /content/nemu_token（読み込んだらすぐ削除）か、環境変数 NEMU_GITHUB_TOKEN から読みます。
  画面にもログにも表示しません。
- 設定は環境変数 NEMU_REPO / NEMU_BRANCH / NEMU_MODEL / NEMU_POLL_SEC で上書きできます。
- 終了コード: 0 = 停止の指示（control.json）で止まった / 3 = トークンの問題 / 4 = GPU が無い / 5 = 再起動の指示 / 1 = そのほかのエラー
- colab exec は一定時間なにも出力が無いと打ち切るので、待ち受け中も約 50 秒ごとに短い 1 行を出します。
  本体が 30 分以上まったく進まないときはその 1 行も止め、打ち切り → 作り直しにつなげます。
"""
'''

CLI_CONFIG = r'''
# ---- CLI 版の設定（環境変数で上書きできます）----
import os, re
HEADLESS = True
AUTO_DISCONNECT = False      # GPU の返却は run.sh が colab stop で行う

def _env(name, default, pattern):
    v = os.environ.get(name, "").strip()
    if not v:
        return default
    if ".." in v or not re.fullmatch(pattern, v):
        raise SystemExit(f"環境変数 {name} の値が正しくありません")
    return v

REPO = _env("NEMU_REPO", REPO, r"[\w.-]+/[\w.-]+")
BRANCH = _env("NEMU_BRANCH", BRANCH, r"[\w./-]+")
DEFAULT_MODEL = _env("NEMU_MODEL", DEFAULT_MODEL, r"[\w.-]+/[\w.-]+|hf:[\w.-]+/[\w.-]+/[\w./-]+\.safetensors")
POLL_SEC = max(5, int(_env("NEMU_POLL_SEC", str(POLL_SEC), r"\d{1,4}")))
W = _env("NEMU_WORKDIR", W, r"/[\w./-]+")
HEARTBEAT_PRINT_SEC = int(_env("NEMU_HEARTBEAT_PRINT_SEC", "50", r"\d{1,4}"))  # 無出力がこれより続いたら「稼働中」を 1 行出す
STALL_SEC = int(_env("NEMU_STALL_SEC", str(30 * 60), r"\d{1,6}"))  # 本体がこれ以上進まなければその 1 行も止める（colab exec のタイムアウトで作り直してもらう）
SKIP_INSTALL = os.environ.get("NEMU_SKIP_INSTALL") == "1"  # ライブラリが入っている環境（手元での試験など）では pip を省く
'''

CLI_WATCHDOG = r'''
# ---- 生存表示（colab exec の無出力タイムアウト対策）----
import threading
_HB_STOP = threading.Event()

def _heartbeat_printer():
    tick = max(0.2, min(5.0, HEARTBEAT_PRINT_SEC / 2, STALL_SEC / 2))
    while not _HB_STOP.wait(tick):
        now = time.time()
        if now - PROGRESS["t"] > STALL_SEC:
            continue  # 本体が止まっている：黙って、colab exec のタイムアウト → 作り直しに任せる
        if now - PROGRESS["out"] >= HEARTBEAT_PRINT_SEC:
            PROGRESS["out"] = now
            print(f"[{time.strftime('%H:%M:%S')}] 稼働中（{PROGRESS['phase']}）", flush=True)

if not os.environ.get("NEMU_LAB_TEST"):
    threading.Thread(target=_heartbeat_printer, name="nemu-heartbeat", daemon=True).start()
'''

CLI_MAIN = r'''
# ---- SDAI 用の入口（colab/nemu_api.py）。プロンプト・画像はどこにも書かず、表示もしない ----
# SDAI の決まり（ジョブとは別）:
#   - 成人向けの表現は制限しない。未成年に見える絵を防ぐ部分だけは必ずかける:
#     プロンプトの先頭に adult, mature female を付ける / ネガティブに API_MINOR_NEG を付ける /
#     年齢を下げる言葉があれば生成しない / chibi のときはジョブと同じ決まり（apply_safety）に戻す。
API_MINOR_NEG = "child, loli, shota, aged down, toddler"
_API_MINOR_RE = re.compile(
    r"\b(child|children|kid|kids|loli|lolicon|shota|shotacon|toddler|baby|infant|preteen|underage|teen|teens|teenage|teenager|teenagers|"
    r"young (girl|boy)|little (girl|boy)|aged down|elementary school(er)?|kindergarten(er)?)\b|"
    r"幼女|幼児|子供|子ども|小学生|中学生|ロリ|ショタ|園児", re.I)

def api_safety(prompt, negative):
    """(使うプロンプト, 使うネガティブ) を返す。年齢を下げる言葉があれば ValueError。"""
    prompt = str(prompt or "")
    if not prompt.strip():
        raise ValueError("empty prompt")
    if _API_MINOR_RE.search(prompt):
        raise ValueError("blocked")
    if is_chibi(prompt):
        p, n, _ = apply_safety(prompt, negative)   # ちびキャラはゲーム用ジョブと同じ決まり
        return p, n
    _, pos_c, _ = _canonical_safety()
    neg = [t for t in _tags(negative) if t.lower() not in {x.lower() for x in _tags(API_MINOR_NEG)}]
    return pos_c + ", " + prompt, ", ".join([API_MINOR_NEG] + neg)

def api_check(prompt, negative):
    """生成の直前の最終確認。"""
    if _API_MINOR_RE.search(prompt):
        raise RuntimeError("safety check failed")
    if is_chibi(prompt):
        return check_safety(prompt, negative)
    _, pos_c, _ = _canonical_safety()
    if not (str(prompt).startswith(pos_c) and str(negative).startswith(API_MINOR_NEG)):
        raise RuntimeError("safety check failed")

def api_generate(job, state):
    """SDAI からの 1 回分。上限はジョブと同じ。結果はメモリ上だけ。"""
    _, _, lim = reassert_safety()
    prompt, neg = api_safety(job["prompt"], job["negative"])
    side = lambda v: max(256, min(int(v), lim["max_side"])) // 8 * 8
    wdt, hgt = side(job["width"]), side(job["height"])
    steps = max(1, min(int(job["steps"]), lim["max_steps"]))
    cfg = max(0.0, min(float(job["cfg"]), 30.0))
    n = max(1, min(int(job["count"]), 4))
    seed = int(job["seed"]) if str(job["seed"]).lstrip("-").isdigit() else -1
    seeds = [seed + i if seed >= 0 else random.randint(0, 2**31 - 1) for i in range(n)]
    sch = EulerDiscreteScheduler if job["sampler"].strip().lower() in ("euler", "k_euler") else EulerAncestralDiscreteScheduler
    init = None
    if job["init"] is not None:
        init = Image.open(io.BytesIO(job["init"])).convert("RGB").resize((wdt, hgt))
    strength = max(0.05, min(float(job["strength"]), 1.0))
    eff = max(1, int(steps * strength)) if init is not None else steps
    out = []
    API_WAITING[0] += 1
    try:
        with GPU_LOCK:
            pipe.scheduler = img2img.scheduler = sch.from_config(pipe.scheduler.config)
            for k, sd in enumerate(seeds):
                def cb(p, i, t, kw, k=k):
                    progress()   # 生存の記録だけ（何も表示しない）
                    state["progress"] = (k + (i + 1) / eff) / n
                    if state.get("interrupt"):
                        p._interrupt = True
                    return kw
                g = torch.Generator("cuda").manual_seed(sd)
                common = dict(prompt=prompt, negative_prompt=neg, num_inference_steps=steps, guidance_scale=cfg,
                              generator=g, callback_on_step_end=cb)
                api_check(common["prompt"], common["negative_prompt"])
                if init is None:
                    im = pipe(width=wdt, height=hgt, **common).images[0]
                else:
                    im = img2img(image=init, strength=strength, **common).images[0]
                out.append(im)
                if state.get("interrupt"):
                    break
    finally:
        API_WAITING[0] -= 1
        del prompt, neg
    return out, seeds[:len(out)]

def _file_hash(path):
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return "-"

def _tunnel(port):
    """Cloudflare のクイックトンネルで入口を外に出し、URL を 1 行だけ表示する（落ちたら張り直す）。"""
    import subprocess, urllib.request
    exe = "/content/cloudflared"
    if not os.path.isfile(exe):
        urllib.request.urlretrieve(
            "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64", exe)
        os.chmod(exe, 0o755)
    while True:
        p = subprocess.Popen([exe, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{port}"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        shown = False
        for line in p.stderr:   # cloudflared の出力は URL 以外すべて捨てる
            m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
            if m and not shown:
                print(f"NEMU_API_URL {m.group(0)}", flush=True); shown = True
        p.wait()
        print("SDAI の入口のトンネルが切れました。張り直します", flush=True)
        time.sleep(10)

def start_api():
    """ハッシュを表示し、NEMU_API_AUTH（「ユーザー名:パスワード」の SHA-256）があれば入口を開く。"""
    auth = os.environ.pop("NEMU_API_AUTH", "").strip().lower()
    print(f"NEMU_HASH worker={_file_hash(os.path.abspath(__file__))} api={_file_hash('/content/nemu_api.py')}", flush=True)
    if not re.fullmatch(r"[0-9a-f]{64}", auth):
        STATUS["api"] = "off"
        return
    try:
        sys.path.insert(0, "/content")
        import nemu_api
        nemu_api.start(api_generate, MODEL, auth)
        threading.Thread(target=_tunnel, args=(nemu_api.PORT,), daemon=True).start()
    except Exception as e:
        STATUS["api"] = "off"
        print(f"SDAI の入口を開けませんでした: {type(e).__name__}", flush=True)
        return
    STATUS["api"] = "on"
    print("SDAI の入口を開きました（URL はトンネルがつながると表示します）", flush=True)

# ---- 実行 ----
def headless_main():
    try:
        start_api()
        why = worker_main()
    except Exception:
        print("ワーカーが止まりました:\n" + mask_secret(traceback.format_exc()[-3000:], [TOKEN]), file=sys.stderr, flush=True)
        raise SystemExit(EXIT_ERROR)
    finally:
        _HB_STOP.set()
    raise SystemExit({"interrupted": EXIT_INTERRUPTED, "restart": EXIT_RESTART}.get(why, EXIT_STOPPED))

if not os.environ.get("NEMU_LAB_TEST"):
    headless_main()
'''

CLI_SECURE = r'''
# ---- 安全な保存（CLI 版）----
# 画像・プロンプト・注文の中身は Google Drive の暗号化領域（rclone crypt、remote 名 nemucrypt）にだけ置く。
# GitHub（公開）に置くのは、プロンプトを除いた記録（meta.json）と、age で暗号化した縮小版（preview.tar.age）だけ。
# 注文（jobs/<id>.json.age）は利用者の age 公開鍵で暗号化されていて、ここで秘密鍵を使って復号する。
# rclone の設定と age の秘密鍵は run.sh が送り、起動係（nemu_launch.py）が環境変数で渡す。ディスクには /dev/shm（メモリ上）にだけ置く。
import io, tarfile, shutil
CRYPT = "nemucrypt:"
RCLONE = "/content/rclone-bin/rclone"
RCLONE_CONF = "/dev/shm/nemu_rclone.conf"
STAGE = "/content/stage"
PREVIEW_SIDE, PREVIEW_CUT_SIDE = 512, 384
_AGE = {}

def _rclone(*args, timeout=900):
    r = subprocess.run([RCLONE, "--config", RCLONE_CONF, "--retries", "3", "--low-level-retries", "10", *args],
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=timeout)
    if r.returncode:
        tail = "\n".join(r.stdout.strip().splitlines()[-5:])
        raise RuntimeError(f"rclone {args[0]} に失敗しました（コード {r.returncode}）: {tail[-600:]}")
    return r.stdout

def setup_secure_storage():
    conf = os.environ.pop("NEMU_RCLONE_CONF", "")
    key = os.environ.pop("NEMU_AGE_KEY", "")
    if "[nemucrypt]" not in conf or "AGE-SECRET-KEY-" not in key:
        fatal("Google Drive の設定（rclone の nemucrypt）か age の秘密鍵が届いていません。"
              "WSL で「run.sh secure-check」を実行して準備を確かめてください。生成は始めずに止めます。", EXIT_STORAGE)
    fd = os.open(RCLONE_CONF, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(conf)
    if not os.path.exists(RCLONE):
        print("rclone を用意しています…", flush=True)
        os.makedirs(os.path.dirname(RCLONE), exist_ok=True)
        subprocess.run(["bash", "-c", "set -e; cd /tmp; curl -fsSL -o rclone.zip https://downloads.rclone.org/rclone-current-linux-amd64.zip; "
                        "rm -rf rclone-*-linux-amd64; unzip -q -o rclone.zip; cp rclone-*-linux-amd64/rclone " + RCLONE + "; chmod 755 " + RCLONE],
                       check=True, timeout=600)
    try:
        import pyrage
    except ImportError:
        pip_install(["pyrage"])
        import pyrage
    from pyrage import x25519
    line = next(l.strip() for l in key.splitlines() if l.strip().startswith("AGE-SECRET-KEY-"))
    _AGE["pyrage"], _AGE["id"] = pyrage, x25519.Identity.from_str(line)
    _AGE["me"] = _AGE["id"].to_public()
    del key, line
    try:
        _rclone("mkdir", CRYPT, timeout=120)
        _rclone("lsd", CRYPT, timeout=120)
    except Exception as e:
        fatal(f"Google Drive（nemucrypt:）に接続できませんでした。WSL で「run.sh secure-check」を確かめてください。\n{e}", EXIT_STORAGE)
    STATUS["storage"] = "drive-crypt"
    print("保存先: Google Drive（暗号化）。GitHub には暗号化した縮小版とプロンプト抜きの記録だけを置きます", flush=True)

def _recipients():
    from pyrage import x25519
    rs, seen = [_AGE["me"]], {str(_AGE["me"])}
    try:
        with open(f"{W}/keys/recipients.txt", encoding="utf-8") as f:
            for l in f:
                l = l.split("#", 1)[0].strip()
                if l.startswith("age1") and l not in seen:
                    try: rs.append(x25519.Recipient.from_str(l)); seen.add(l)
                    except Exception: print(f"keys/recipients.txt の鍵を読めませんでした: {l[:16]}…", flush=True)
    except FileNotFoundError:
        pass
    return rs

def _encrypt(data):
    return _AGE["pyrage"].encrypt(data, _recipients())

def load_job(jid):
    p = f"{W}/jobs/{jid}.json.age"
    if os.path.exists(p):
        with open(p, "rb") as f:
            raw = _AGE["pyrage"].decrypt(f.read(), [_AGE["id"]])
        job = json.loads(raw.decode("utf-8"))
    else:
        with open(f"{W}/jobs/{jid}.json", encoding="utf-8") as f:
            job = json.load(f)
    if not isinstance(job, dict):
        raise ValueError("注文は JSON オブジェクトにしてください")
    return job

def is_special(job):
    return job.get("mode") == "export"

_FETCHED = []

def prepare_job(job):
    # img2img の元画像が GitHub に無ければ、Drive から取ってくる（ジョブのあとで消す）
    rel = job.get("init")
    if job.get("mode") == "img2img" and isinstance(rel, str) and re.fullmatch(r"results/[\w-]+/[\w.-]+\.(png|jpg|webp)", rel):
        dst = os.path.join(W, rel)
        if not os.path.exists(dst):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            _rclone("copyto", CRYPT + rel, dst, timeout=600)
            _FETCHED.append(dst)
    return job

def image_dir(jid, out):
    d = f"{STAGE}/{jid}"
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
    return d

def _preview_tar(img_dir, meta):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        def add(name, data):
            ti = tarfile.TarInfo(name); ti.size = len(data); ti.mtime = int(time.time())
            tar.addfile(ti, io.BytesIO(data))
        for fn in sorted(os.listdir(img_dir)):
            path = os.path.join(img_dir, fn)
            if fn == "grid.jpg":
                with open(path, "rb") as f: add(fn, f.read())
            elif fn.endswith((".png", ".jpg")):
                cut = fn.endswith("_cut.png")
                im = Image.open(path)
                im.thumbnail((PREVIEW_CUT_SIDE if cut else PREVIEW_SIDE,) * 2)
                b = io.BytesIO(); im.save(b, "WEBP", quality=82 if cut else 85)
                add(os.path.splitext(fn)[0] + ".webp", b.getvalue())
        add("meta_full.json", json.dumps(meta, ensure_ascii=False, indent=1).encode("utf-8"))
    return buf.getvalue()

PRIVATE_META = ("prompt_used", "negative_used", "removed_tags", "prompt", "negative", "init")

def finish_job(jid, out, img_dir, meta, job):
    full = dict(meta, job=job)
    with open(f"{img_dir}/meta_full.json", "w", encoding="utf-8") as f:
        json.dump(full, f, ensure_ascii=False, indent=1)
    LINE(f"[job {jid}] Google Drive（暗号化）に保存中…")
    _rclone("copy", img_dir, f"{CRYPT}results/{jid}", "--transfers", "4")
    with open(f"{out}/preview.tar.age", "wb") as f:
        f.write(_encrypt(_preview_tar(img_dir, full)))
    shutil.rmtree(img_dir, ignore_errors=True)
    pub = {k: v for k, v in meta.items() if k not in PRIVATE_META}
    pub.update(storage=f"{CRYPT}results/{jid}", preview="preview.tar.age")
    return pub

def run_special(jid, job, out):
    # {"mode": "export", "items": ["427/0_123.png", "427/0_123_cut.png", ...]}
    # Drive の原寸ファイルを取り出し、age で暗号化した files.tar.age として返す
    items = job.get("items")
    if not isinstance(items, list) or not items or len(items) > 64:
        raise ValueError("items には 1〜64 個のファイルを書いてください")
    tmp = f"{STAGE}/{jid}"
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    buf, names = io.BytesIO(), []
    try:
        with tarfile.open(fileobj=buf, mode="w") as tar:
            for it in items:
                if not isinstance(it, str) or not re.fullmatch(r"[\w-]+/[\w.-]+\.(png|jpg|webp|json)", it):
                    raise ValueError(f"取り出せない名前です: {str(it)[:60]}")
                dst = os.path.join(tmp, it.replace("/", "__"))
                _rclone("copyto", f"{CRYPT}results/{it}", dst, timeout=600)
                tar.add(dst, arcname=it); names.append(it)
        with open(f"{out}/files.tar.age", "wb") as f:
            f.write(_encrypt(buf.getvalue()))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return {"mode": "export", "files": names, "images": [], "preview": "files.tar.age"}

def cleanup_job(jid):
    while _FETCHED:
        try: os.remove(_FETCHED.pop())
        except OSError: pass
    shutil.rmtree(f"{STAGE}/{jid}", ignore_errors=True)

setup_secure_storage()
'''


def _phase(name):
    return f'progress("{name}")'


def _join(*parts):
    return "\n\n".join(p.strip("\n") for p in parts if p.strip()) + "\n"


def notebook_cells():
    out = list(cells)  # 説明（markdown）
    for src in (C_CONFIG, C_RULES, _join(NB_TOKEN, C_GIT).replace("\n\n_GIT_ENV", "\n_GIT_ENV", 1),
                _join(NB_INSTALL, C_GPU).replace("\n\nimport gc", "\nimport gc", 1), C_MODEL, C_WORKER):
        out.append({"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": src.strip("\n")})
    return out


def cli_parts():
    """CLI 版ワーカーを作る部品の一覧（テストでも使う）。"""
    return [("header", CLI_HEADER), ("config", C_CONFIG), ("cli_config", CLI_CONFIG), ("rules", C_RULES),
            ("watchdog", CLI_WATCHDOG), ("token", _phase("GitHub に接続") + "\n" + CLI_TOKEN), ("git", C_GIT),
            ("install", _phase("ライブラリのインストール") + "\n" + CLI_INSTALL), ("gpu", _phase("GPU の確認") + "\n" + C_GPU),
            ("model", _phase("モデルの読み込み") + "\n" + C_MODEL), ("worker", _phase("待ち受け") + "\n" + C_WORKER),
            ("secure", _phase("保存先の準備") + "\n" + CLI_SECURE), ("main", CLI_MAIN)]


def build_worker():
    return _join(*(src for _, src in cli_parts()))


def check(nb_cells, worker_src):
    """各コードセルと CLI 版が Python として構文的に正しいか（! で始まるシェル行は除く）。"""
    for i, c in enumerate(nb_cells):
        if c["cell_type"] == "code":
            src = c["source"] if isinstance(c["source"], str) else "".join(c["source"])
            src = "\n".join(l for l in src.splitlines() if not l.lstrip().startswith(("!", "%")))
            compile(ast.parse(src), f"<cell {i}>", "exec")
    compile(ast.parse(worker_src), "<nemu_worker.py>", "exec")
    # CLI 版は対話なしで動くこと（シークレット・入力欄・! のシェル行を使わない）
    for bad in ("userdata", "getpass", "\n!"):
        assert bad not in worker_src, f"CLI 版に {bad!r} が入っています"


def build():
    nb_cells = notebook_cells()
    worker = build_worker()
    check(nb_cells, worker)
    out_cells = [dict(c, source=c["source"].splitlines(keepends=True)) for c in nb_cells]
    nb = {"cells": out_cells,
          "metadata": {"accelerator": "GPU", "colab": {"provenance": [], "gpuType": "T4"},
                       "kernelspec": {"name": "python3", "display_name": "Python 3"},
                       "language_info": {"name": "python"}},
          "nbformat": 4, "nbformat_minor": 0}
    return nb, worker


def _nb_text(nb):
    return json.dumps(nb, ensure_ascii=False, indent=1) + "\n"


if __name__ == "__main__":
    nb, worker = build()
    outputs = {OUT: _nb_text(nb), OUT_WORKER: worker}
    if "--check" in sys.argv:
        stale = []
        for path, text in outputs.items():
            try:
                with open(path, encoding="utf-8") as f:
                    if f.read() != text:
                        stale.append(path)
            except FileNotFoundError:
                stale.append(path)
        if stale:
            print("古いままです（python3 tools/mklab.py で再生成してください）:",
                  ", ".join(os.path.relpath(p, ROOT) for p in stale))
            sys.exit(1)
        print("ok")
    else:
        for path, text in outputs.items():
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
            if path == OUT_WORKER:
                os.chmod(path, 0o755)
            print("wrote", os.path.relpath(path, ROOT))
