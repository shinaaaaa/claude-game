"""ネム画像ラボ・SDAI 用の入口（A1111 互換 API の一部）。

スマホの SDAI FOSS から「Automatic1111」として接続して、ワーカーの GPU で画像を作るためのものです。

プライバシーの決まり（このファイルを読めば確かめられるように短くしています）:
- プロンプト・画像・シードは、どこにも書きません（ディスク、git、ログ、標準出力のどれにも）。
  画像はメモリ上で PNG にして返したら捨てます。
- このファイルは print もログ出力もしません。HTTP のアクセスログも止めています（log_message）。
  エラーのときも、返すのは例外の種類名だけです（プロンプトを含みうる本文は返しません）。
- パスワードはここには届きません。届くのは「ユーザー名:パスワード」の SHA-256 だけで、
  送られてきた Basic 認証を同じ方法でハッシュして比べます。
- 成人向けの表現は制限しません。未成年に見える絵を防ぐ決まり（年齢を下げる言葉の拒否、
  プロンプト先頭への adult, mature female、ネガティブへの追加）と上限だけ、
  ワーカー側の api_generate が毎回かけます（ゲーム用ジョブの決まりとは別）。

ワーカー（nemu_worker.py）は start(generate, model_name, auth_hash) を呼ぶだけです。
generate(req) は dict を受け取り、(PIL 画像のリスト, シードのリスト) を返します。
"""
import base64, hashlib, hmac, io, json, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 7861
MAX_BODY = 25 * 1024 * 1024
STATE = {"busy": 0, "progress": 0.0, "interrupt": False, "fails": []}

SAMPLERS = [{"name": "Euler a", "aliases": ["k_euler_a"], "options": {}},
            {"name": "Euler", "aliases": ["k_euler"], "options": {}}]


def _b64_to_bytes(s):
    if not isinstance(s, str):
        raise ValueError("bad image")
    if s.startswith("data:"):
        s = s.split(",", 1)[1]
    return base64.b64decode(s)


def make_handler(generate, model_name, auth_hash):
    model = {"title": model_name, "model_name": model_name, "hash": None, "sha256": None,
             "filename": model_name, "config": None}
    empty_get = {"loras": [], "hypernetworks": [], "sd-modules": [], "scripts": {"txt2img": [], "img2img": []},
                 "script-info": [], "extensions": [], "embeddings": {"loaded": {}, "skipped": {}}}

    class H(BaseHTTPRequestHandler):
        server_version = "nemu"
        sys_version = ""

        def log_message(self, *a):   # アクセスログを出さない
            pass

        def _send(self, code, obj):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            if code == 401:
                self.send_header("WWW-Authenticate", 'Basic realm="nemu"')
            self.end_headers()
            self.wfile.write(body)

        def _authed(self):
            now = time.time()
            STATE["fails"] = [t for t in STATE["fails"] if now - t < 60]
            if len(STATE["fails"]) >= 10:   # 1 分に 10 回まちがえたら、しばらく待たせる
                time.sleep(3)
            h = self.headers.get("Authorization", "")
            ok = False
            if h.startswith("Basic "):
                try:
                    raw = base64.b64decode(h[6:].strip())
                    ok = hmac.compare_digest(hashlib.sha256(raw).hexdigest(), auth_hash)
                except Exception:
                    ok = False
            if not ok:
                STATE["fails"].append(now)
                self._send(401, {"error": "unauthorized"})
            return ok

        def _path(self):
            return self.path.split("?", 1)[0].rstrip("/") or "/"

        def do_GET(self):
            if not self._authed():
                return
            p = self._path()
            if p in ("/", "/internal/ping"):
                return self._send(200, {"ok": True})
            if p == "/sdapi/v1/sd-models":
                return self._send(200, [model])
            if p == "/sdapi/v1/samplers":
                return self._send(200, SAMPLERS)
            if p == "/sdapi/v1/options":
                return self._send(200, {"sd_model_checkpoint": model_name})
            if p == "/sdapi/v1/progress":
                return self._send(200, {"progress": STATE["progress"], "eta_relative": 0,
                                        "state": {"job_count": STATE["busy"]}, "current_image": None})
            k = p.rsplit("/", 1)[-1]
            if p.startswith("/sdapi/v1/") and k in empty_get:
                return self._send(200, empty_get[k])
            self._send(404, {"error": "not found"})

        def do_POST(self):
            if not self._authed():
                return
            p = self._path()
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_BODY:
                return self._send(413, {"error": "too large"})
            raw = self.rfile.read(n) if n else b"{}"
            if p == "/sdapi/v1/options":
                return self._send(200, {})          # モデルの切り替えには対応しない（受け流す）
            if p == "/sdapi/v1/interrupt":
                STATE["interrupt"] = True
                return self._send(200, {})
            if p not in ("/sdapi/v1/txt2img", "/sdapi/v1/img2img"):
                return self._send(404, {"error": "not found"})
            try:
                req = json.loads(raw or b"{}")
                del raw
                init = None
                if p.endswith("img2img"):
                    imgs = req.get("init_images") or []
                    if not imgs:
                        return self._send(400, {"error": "init_images required"})
                    init = _b64_to_bytes(imgs[0])
                job = {
                    "prompt": req.get("prompt") or "",
                    "negative": req.get("negative_prompt") or "",
                    "width": req.get("width") or 832, "height": req.get("height") or 1216,
                    "steps": req.get("steps") or 28, "cfg": req.get("cfg_scale") or 5.5,
                    "count": req.get("batch_size") or 1, "seed": req.get("seed", -1),
                    "sampler": str(req.get("sampler_name") or req.get("sampler_index") or "Euler a"),
                    "init": init, "strength": req.get("denoising_strength") or 0.55,
                }
                del req
                STATE["busy"] += 1; STATE["progress"] = 0.0; STATE["interrupt"] = False
                try:
                    images, seeds = generate(job, STATE)
                finally:
                    STATE["busy"] -= 1; STATE["progress"] = 0.0
                del job
                out = []
                for im in images:
                    buf = io.BytesIO(); im.save(buf, format="PNG")
                    out.append(base64.b64encode(buf.getvalue()).decode())
                del images
                info = json.dumps({"seed": seeds[0] if seeds else -1, "all_seeds": seeds,
                                   "subseed": -1, "all_subseeds": [-1] * len(seeds)})
                self._send(200, {"images": out, "parameters": {}, "info": info})
            except ValueError as e:    # 年齢を下げる言葉で止めたときは、その旨だけ返す
                self._send(400, {"error": "blocked: age-related word in prompt" if str(e) == "blocked" else "bad request"})
            except Exception as e:     # 中身（プロンプトを含みうる）は返さず、種類名だけ
                self._send(500, {"error": type(e).__name__})

    return H


class _Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):   # 例外の内容を標準エラーに出さない
        pass


def start(generate, model_name, auth_hash, port=PORT):
    if not (isinstance(auth_hash, str) and len(auth_hash) == 64):
        raise ValueError("auth hash missing")
    srv = _Server(("127.0.0.1", port), make_handler(generate, model_name, auth_hash.lower()))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
