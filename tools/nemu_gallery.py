#!/usr/bin/env python3
"""ネム画像ラボの生成画像をすべて一覧できる HTML を作る（手元で見る用）。

  python3 tools/nemu_gallery.py --lab <nemu-lab の clone> --key <age の秘密鍵> --out ~/nemu-lab-out [--serve 8765]

- results/<id>/preview.tar.age（age で暗号化した縮小版）を復号して <out>/preview/<id>/ に展開する。
  展開済みで .age が変わっていないジョブは飛ばす。
- reviews.json.age（採用・不採用・理由・判断基準）を復号して読む。無ければ全部「未確認」。
- <out>/gallery.html を書く。プロンプト入りなので、手元から外に出さないこと。
- 原寸は「run.sh pull <id>」で <out>/<id>/ に取り出してあれば、拡大表示に原寸を出す。
- --serve を付けると、手元だけで見られるサーバー（127.0.0.1）を立てる。ページでジョブを選んで
  原寸の取り出し（rclone copy <crypt>:results/<id>）を実行でき、終わるとページを作り直す。
  サーバーは起動ごとに作る合言葉（トークン）付きの依頼しか受け付けない。

復号には age コマンドを使う（無ければ Python の pyrage）。標準ライブラリだけで動く。
"""
import argparse, hashlib, html, http.server, io, json, os, re, secrets, shutil, subprocess, sys, tarfile, threading

ID_RE = re.compile(r"[\w-]+")
SAFE_NAME = re.compile(r"[\w.-]+\.(webp|jpg|png|json)")


def decrypt(path, key):
    data = open(path, "rb").read()
    if shutil.which("age"):
        r = subprocess.run(["age", "-d", "-i", key], input=data, capture_output=True)
        if r.returncode != 0:
            raise RuntimeError(r.stderr.decode(errors="replace").strip() or "age で復号できませんでした")
        return r.stdout
    import pyrage  # age コマンドが無い環境用
    ids = [pyrage.x25519.Identity.from_str(l.strip()) for l in open(key)
           if l.strip().startswith("AGE-SECRET-KEY-")]
    return pyrage.decrypt(data, ids)


def extract_preview(age_path, dest, key):
    """縮小版を dest に展開。.age のハッシュを .stamp に残し、変わっていなければ何もしない。"""
    digest = hashlib.sha256(open(age_path, "rb").read()).hexdigest()
    stamp = os.path.join(dest, ".stamp")
    if os.path.exists(stamp) and open(stamp).read().strip() == digest:
        return False
    tmp = dest + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    with tarfile.open(fileobj=io.BytesIO(decrypt(age_path, key))) as tar:
        for m in tar.getmembers():
            if not m.isfile() or not SAFE_NAME.fullmatch(m.name):
                continue  # 変な名前（../ など）は展開しない
            with open(os.path.join(tmp, m.name), "wb") as f:
                f.write(tar.extractfile(m).read())
    with open(os.path.join(tmp, ".stamp"), "w") as f:
        f.write(digest)
    shutil.rmtree(dest, ignore_errors=True); os.replace(tmp, dest)
    return True


def category(prompt, job_id):
    p = (prompt or "").lower()
    if "game icon" in p or " icon" in p[:40]:
        return "アイコン"
    if "no humans" in p:
        if re.search(r"\bboss\b|\bking\b|\bqueen\b", p):
            return "ボス"
        if re.search(r"monster|creature|enemy", p):
            return "敵"
        return "背景"
    if re.search(r"\b\d+girls\b|multiple girls|\bscenery\b|detailed background", p):
        return "イベントCG"
    if "silver hair" in p and "purple eyes" in p:
        return "ネム"
    if "1girl" in p or "girl" in p:
        return "サブキャラ"
    return "その他"


def image_status(review, n):
    """n は 1 始まりの番号。(status, star, reason, crit) を返す。crit は判断基準の id の並び。"""
    if review is None:
        return "unreviewed", False, "", []
    picks, stars = review.get("picks", []), review.get("star", [])
    one = (review.get("img") or {}).get(str(n))
    if one:
        st = one.get("status", "reject")
        return st, st == "adopt" and n in stars, one.get("reason", ""), list(one.get("crit", []))
    if n in picks:
        return "adopt", n in stars, review.get("picks_note") or review.get("note") or "", []
    if review.get("reject_all") or not picks:
        return "reject", False, review.get("reason") or "不採用", list(review.get("crit", []))
    if review.get("crit") and review.get("crit") != ["relative"]:
        return "reject", False, review.get("reason") or "", list(review["crit"])
    return "reject", False, review.get("others") or review.get("default_other_reason") or "同じ注文の他の候補を優先", ["relative"]


def build(a, api=None):
    """gallery.html を書く。api はサーバー経由のとき {"token": ...}。(ジョブ数, エラー) を返す。"""
    out = os.path.expanduser(a.out)
    os.makedirs(os.path.join(out, "preview"), exist_ok=True)

    reviews = {"criteria": [], "jobs": {}}
    rpath = os.path.join(a.lab, "reviews.json.age")
    if os.path.exists(rpath):
        reviews = json.loads(decrypt(rpath, a.key))
    default_other = reviews.get("default_other_reason")

    res_dir = os.path.join(a.lab, "results")
    ids = sorted(d for d in os.listdir(res_dir) if ID_RE.fullmatch(d)) if os.path.isdir(res_dir) else []
    jobs, new, errors = [], 0, []
    for jid in ids:
        rdir = os.path.join(res_dir, jid)
        try:
            pub = json.load(open(os.path.join(rdir, "meta.json"), encoding="utf-8"))
        except Exception:
            continue
        if not pub.get("ok"):
            jobs.append({"id": jid, "ok": False, "error": (pub.get("error") or "")[:300], "images": []})
            continue
        age_path = os.path.join(rdir, "preview.tar.age")
        pdir = os.path.join(out, "preview", jid)
        if not os.path.exists(age_path):
            jobs.append({"id": jid, "ok": False, "error": "縮小版がありません", "images": []})
            continue
        try:
            new += extract_preview(age_path, pdir, a.key)
        except Exception as e:
            errors.append(f"{jid}: {e}")
            continue
        try:
            full = json.load(open(os.path.join(pdir, "meta_full.json"), encoding="utf-8"))
        except Exception:
            full = pub
        job = full.get("job") or {}
        prompt = full.get("prompt_used") or job.get("prompt") or ""
        review = reviews.get("jobs", {}).get(jid)
        if review is not None and default_other and "default_other_reason" not in review:
            review = dict(review, default_other_reason=default_other)
        files = set(os.listdir(pdir))
        orig_dir = os.path.join(out, jid)
        images = []
        for im in full.get("images", []):
            base = f"{im['index']}_{im['seed']}"
            n = im["index"] + 1
            st, star, reason, crit = image_status(review, n)
            orig = orig_cut = None
            for ext in (".png", ".jpg"):
                if os.path.exists(os.path.join(orig_dir, base + ext)):
                    orig = f"{jid}/{base}{ext}"; break
            if os.path.exists(os.path.join(orig_dir, base + "_cut.png")):
                orig_cut = f"{jid}/{base}_cut.png"
            images.append({
                "n": n, "seed": im["seed"],
                "src": f"preview/{jid}/{base}.webp" if base + ".webp" in files else None,
                "cut": f"preview/{jid}/{base}_cut.webp" if base + "_cut.webp" in files else None,
                "orig": orig, "orig_cut": orig_cut, "status": st, "star": star, "reason": reason, "crit": crit,
            })
        jobs.append({
            "id": jid, "ok": True, "cat": category(prompt, jid),
            "label": (review or {}).get("label", ""), "group": (review or {}).get("group", ""),
            "job_reason": (review or {}).get("reason", ""), "note": (review or {}).get("note", ""), "revised": (review or {}).get("revised", ""),
            "reviewed": review is not None,
            "prompt": prompt, "negative": full.get("negative_used") or job.get("negative") or "",
            "params": {k: full.get(k) for k in ("mode", "width", "height", "steps", "cfg", "scheduler",
                                                "strength", "model", "gpu", "finished") if full.get(k) is not None},
            "init": job.get("init") or full.get("init") or "",
            "pulled": bool(images) and all(im["orig"] for im in images),
            "images": images,
        })

    crit = [c if len(c) == 3 else [c[0], c[0], c[1]] for c in reviews.get("criteria", [])]
    data = {"criteria": crit, "jobs": jobs, "api": api}
    page = TEMPLATE.replace("/*DATA*/null", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))
    with open(os.path.join(out, "gallery.html"), "w", encoding="utf-8") as f:
        f.write(page)
    n_img = sum(len(j["images"]) for j in jobs)
    print(f"ジョブ {len(jobs)} 件・画像 {n_img} 枚（新しく展開: {new} 件） → {os.path.join(out, 'gallery.html')}")
    for e in errors:
        print("  復号できませんでした:", e, file=sys.stderr)
    return len(jobs), errors


class Puller:
    """原寸の取り出しを1件ずつ順に行う（同時に1本だけ）。"""
    def __init__(self, a):
        self.a, self.lock = a, threading.Lock()
        self.state = {"running": False, "queue": [], "current": None, "done": [], "failed": {}, "rebuilt": 0}

    def add(self, ids):
        with self.lock:
            q = self.state["queue"]
            for i in ids:
                if i not in q and i != self.state["current"]:
                    q.append(i)
            if not self.state["running"]:
                self.state.update(running=True, done=[], failed={})
                threading.Thread(target=self._run, daemon=True).start()

    def snapshot(self):
        with self.lock:
            return json.loads(json.dumps(self.state))

    def _run(self):
        out = os.path.expanduser(self.a.out)
        while True:
            with self.lock:
                if not self.state["queue"]:
                    self.state["current"] = None; break
                jid = self.state["queue"].pop(0); self.state["current"] = jid
            print(f"[取り出し] {jid} …", flush=True)
            r = subprocess.run(["rclone", "copy", f"{self.a.crypt}:results/{jid}", os.path.join(out, jid),
                                "--transfers", "4"], capture_output=True, text=True)
            with self.lock:
                if r.returncode == 0:
                    self.state["done"].append(jid)
                else:
                    self.state["failed"][jid] = (r.stderr.strip().splitlines() or ["rclone が失敗しました"])[-1][:300]
            print(f"[取り出し] {jid} {'完了' if r.returncode == 0 else '失敗'}", flush=True)
        try:
            build(self.a, api=self.api)
        except Exception as e:
            print("ページを作り直せませんでした:", e, file=sys.stderr)
        with self.lock:
            self.state["running"] = False; self.state["rebuilt"] += 1


def serve(a, port):
    token = secrets.token_urlsafe(24)
    out = os.path.expanduser(a.out)
    puller = Puller(a); puller.api = {"token": token}
    build(a, api=puller.api)
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kw):
            super().__init__(*args, directory=out, **kw)

        def log_message(self, *args):
            pass

        def _ok_host(self):
            return self.headers.get("Host", "") in allowed_hosts

        def _json(self, code, obj):
            b = json.dumps(obj, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

        def do_GET(self):
            if not self._ok_host():
                return self.send_error(403)
            if self.path in ("/", "/index.html"):
                self.path = "/gallery.html"
            if self.path == "/api/status":
                return self._json(200, puller.snapshot())
            return super().do_GET()

        def end_headers(self):
            if self.path.endswith(".html"):
                self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def do_POST(self):
            if not self._ok_host() or self.headers.get("X-Nemu-Token") != token:
                return self._json(403, {"error": "許可されていない依頼です"})
            if self.path != "/api/pull":
                return self._json(404, {"error": "not found"})
            try:
                n = int(self.headers.get("Content-Length", "0"))
                ids = json.loads(self.rfile.read(min(n, 65536)))["ids"]
                if not isinstance(ids, list) or not ids or len(ids) > 500:
                    raise ValueError
                res = os.path.join(a.lab, "results")
                for i in ids:
                    if not isinstance(i, str) or not ID_RE.fullmatch(i) or not os.path.isdir(os.path.join(res, i)):
                        raise ValueError
            except Exception:
                return self._json(400, {"error": "ジョブ番号の指定が正しくありません"})
            puller.add(ids)
            return self._json(200, puller.snapshot())

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), H)
    print(f"ブラウザで開いてください: http://localhost:{port}/   （止めるときは Ctrl+C）", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\n止めました。")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lab", required=True, help="nemu-lab ブランチの clone")
    ap.add_argument("--key", required=True, help="age の秘密鍵ファイル")
    ap.add_argument("--out", required=True, help="出力先（gallery.html と preview/ を置く）")
    ap.add_argument("--serve", type=int, metavar="PORT", help="手元用サーバーを立てて、ページから原寸を取り出せるようにする")
    ap.add_argument("--crypt", default="nemucrypt", help="rclone の crypt remote の名前（既定 nemucrypt）")
    a = ap.parse_args()
    if a.serve:
        return serve(a, a.serve)
    n, errors = build(a)
    return 1 if errors and not n else 0


TEMPLATE = r"""<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ネム画像ラボ 一覧</title>
<style>
:root{--bg:#15131c;--panel:#201d2a;--line:#36304a;--text:#ece8f5;--sub:#a59fb8;
 --adopt:#4cc38a;--reject:#e5636b;--unrev:#7d7891;--star:#ffd257}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,"Hiragino Sans","Noto Sans JP",sans-serif}
header{position:sticky;top:0;z-index:5;background:rgba(21,19,28,.96);border-bottom:1px solid var(--line);padding:10px 16px}
h1{font-size:17px;margin:0 8px 0 0;display:inline-block}
.row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px}
.chip{border:1px solid var(--line);background:var(--panel);color:var(--text);border-radius:999px;padding:3px 11px;cursor:pointer;font-size:13px}
.chip.on{background:#4b3f78;border-color:#7d6bd0}
.chip .c{color:var(--sub);margin-left:4px}
.chip.k{border-style:dashed}
.pbtn{background:#2f2a40;color:var(--text);border:1px solid var(--line);border-radius:6px;padding:3px 10px;font-size:13px;cursor:pointer}
.pbtn.go{background:#3d6b55;border-color:#4cc38a}
.pbtn:disabled{opacity:.45;cursor:default}
.pst{font-size:13px;color:var(--sub)}
.pst.err{color:var(--reject)}
.pk{display:flex;gap:4px;align-items:center;font-size:12px;color:var(--sub);margin-left:auto;cursor:pointer}
.tag.have{color:#9fe0bf}
#cmdbox{display:none;margin-top:6px;gap:6px;align-items:center;flex-wrap:wrap}
#cmdbox.on{display:flex}
#cmdbox code{background:#15131c;border:1px solid var(--line);border-radius:6px;padding:3px 8px;font-size:12px;word-break:break-all}
.chip.k.on{background:#6b3a46;border-color:#e5636b;border-style:solid}
.kt{display:inline-block;font-size:11px;border-radius:4px;padding:0 5px;margin:0 3px 2px 0;background:#3a2530;color:#f0b3b7}
.kt.rel{background:#2f2a40;color:var(--sub)}
input[type=search],input[type=text]{background:var(--panel);border:1px solid var(--line);color:var(--text);border-radius:6px;padding:4px 8px;font-size:13px}
label.t{color:var(--sub);font-size:13px;display:flex;gap:4px;align-items:center}
main{padding:12px 16px 60px}
details.crit{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 12px;margin-bottom:14px}
details.crit summary{cursor:pointer;font-weight:600}
details.crit dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:8px 0 2px}
details.crit dt{font-weight:600}
details.crit dd{margin:0;color:var(--sub)}
.legend{color:var(--sub);font-size:12px;margin-top:6px}
.job{background:var(--panel);border:1px solid var(--line);border-radius:10px;margin:0 0 14px;padding:10px 12px}
.jh{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.jid{font-weight:700;font-size:15px}
.tag{font-size:12px;border-radius:4px;padding:0 6px;background:#2f2a40;color:var(--sub)}
.jr{color:#f0b3b7;font-size:13px}
.jn{color:#9fe0bf;font-size:13px}
.pr{color:var(--sub);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;margin-top:2px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--th,150px),1fr));gap:8px;margin-top:8px}
.cell{position:relative;border-radius:8px;overflow:hidden;cursor:pointer;border:3px solid var(--unrev);background:#0e0d13}
.cell.adopt{border-color:var(--adopt)} .cell.reject{border-color:var(--reject);opacity:.72} .cell.reject:hover{opacity:1}
.cell img{display:block;width:100%;aspect-ratio:1/1;object-fit:contain;background:repeating-conic-gradient(#1c1a24 0 25%,#24212e 0 50%) 0 0/16px 16px}
.cell .b{position:absolute;left:4px;top:4px;font-size:11px;border-radius:4px;padding:0 5px;background:rgba(0,0,0,.65)}
.cell .s{position:absolute;right:5px;top:1px;color:var(--star);font-size:18px;text-shadow:0 0 3px #000}
.cell .r{font-size:11px;color:var(--sub);padding:3px 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.err{color:var(--reject)}
#modal{position:fixed;inset:0;background:rgba(5,4,8,.88);display:none;z-index:10;overflow:auto}
#modal.on{display:flex;justify-content:center;align-items:flex-start}
.mbox{display:flex;flex-wrap:wrap;gap:16px;max-width:1200px;width:100%;padding:24px}
.mimg{flex:1 1 480px;min-width:280px}
.mimg img{width:100%;max-height:80vh;object-fit:contain;border-radius:8px;background:repeating-conic-gradient(#1c1a24 0 25%,#24212e 0 50%) 0 0/16px 16px}
.minfo{flex:1 1 320px;min-width:260px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.minfo h2{font-size:16px;margin:0 0 6px}
.st{display:inline-block;border-radius:4px;padding:1px 8px;font-weight:700;color:#111}
.st.adopt{background:var(--adopt)} .st.reject{background:var(--reject)} .st.unreviewed{background:var(--unrev);color:#fff}
.kv{font-size:12px;color:var(--sub);word-break:break-word;margin:6px 0}
.kv b{color:var(--text);font-weight:600}
.code{font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;background:#15131c;border:1px solid var(--line);border-radius:6px;padding:6px 8px;white-space:pre-wrap;word-break:break-word;color:#d9d3ea}
.mbtn{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
.mbtn button,.mbtn a{background:#2f2a40;color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 10px;font-size:13px;cursor:pointer;text-decoration:none}
.empty{color:var(--sub);padding:40px;text-align:center}
</style></head><body>
<header>
 <div><h1>ネム画像ラボ 一覧</h1><span id="sum" class="tag"></span></div>
 <div class="row" id="fstat"></div>
 <div class="row" id="fcat"></div>
 <div class="row" id="fcrit"></div>
 <div class="row" id="pullbar">
  <span class="t" style="color:var(--sub);font-size:13px">原寸の取り出し:</span>
  <span>選択 <b id="selN">0</b> 件</span>
  <button class="pbtn" id="pAll">表示中のジョブを全部選ぶ</button>
  <button class="pbtn" id="pNone">選択を外す</button>
  <button class="pbtn go" id="pGo">選んだジョブの原寸を取り出す</button>
  <span id="pStat" class="pst"></span>
 </div>
 <div id="cmdbox"><span class="pst">このページはファイルとして開かれているため、ここからは実行できません。WSL で次を実行してください（「run.sh gallery」で開いたページなら、ボタンだけで取り出せます）:</span><code id="cmd"></code><button class="pbtn" id="cpy">コピー</button></div>
 <div class="row">
  <input type="search" id="q" placeholder="理由・ラベル・プロンプトで絞り込み" size="30">
  <input type="text" id="range" placeholder="ジョブ番号 例: 427-480" size="14">
  <label class="t"><input type="checkbox" id="starOnly">★おすすめだけ</label>
  <label class="t"><input type="checkbox" id="showCut">切り抜きで表示</label>
  <label class="t">大きさ <input type="range" id="size" min="90" max="320" value="150"></label>
  <label class="t">並び <select id="order"><option value="asc">古い順</option><option value="desc">新しい順</option></select></label>
 </div>
</header>
<main>
 <details class="crit"><summary>判断基準</summary><dl id="crit"></dl>
  <div class="legend">枠の色: <span style="color:var(--adopt)">緑＝採用</span>・<span style="color:var(--reject)">赤＝不採用</span>・<span style="color:var(--unrev)">灰＝未確認</span>・<span style="color:var(--star)">★＝おすすめ</span>。
  不採用の画像には、決め手になった基準を赤い札で付けています（上の「不採用の決め手」で絞り込めます。複数選ぶといずれかに当たるもの）。
  採否は Claude が精査して決めたもので、ここでは変更できません。</div></details>
 <div id="list"></div>
</main>
<div id="modal"><div class="mbox" id="mbox"></div></div>
<script>
const DATA=/*DATA*/null;
const ST={adopt:"採用",reject:"不採用",unreviewed:"未確認"};
const CATS=["ネム","サブキャラ","敵","ボス","背景","イベントCG","アイコン","その他"];
const S={stat:new Set(),cat:new Set(),crit:new Set(),q:"",range:null,star:false,cut:false,order:"asc"};
const PICK=new Set();
let shownJobs=[];
const CN={};for(const [id,name] of (DATA.criteria||[]))CN[id]=name;
const ktags=im=>(im.crit||[]).map(k=>`<span class="kt ${k==="relative"?"rel":""}">${esc(CN[k]||k)}</span>`).join("");
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let flat=[];
function counts(){const c={stat:{},cat:{},crit:{}};for(const j of DATA.jobs){if(!j.ok)continue;for(const im of j.images){c.stat[im.status]=(c.stat[im.status]||0)+1;c.cat[j.cat]=(c.cat[j.cat]||0)+1;for(const k of im.crit||[])c.crit[k]=(c.crit[k]||0)+1}}return c}
function chips(){const c=counts();
 $("#fstat").innerHTML=Object.keys(ST).map(k=>`<span class="chip ${S.stat.has(k)?"on":""}" data-s="${k}">${ST[k]}<span class="c">${c.stat[k]||0}</span></span>`).join("");
 $("#fcat").innerHTML=CATS.filter(k=>c.cat[k]).map(k=>`<span class="chip ${S.cat.has(k)?"on":""}" data-c="${k}">${k}<span class="c">${c.cat[k]}</span></span>`).join("");
 $("#fcrit").innerHTML='<span class="t" style="color:var(--sub);font-size:13px">不採用の決め手:</span>'+(DATA.criteria||[]).filter(([k])=>c.crit[k]).map(([k,n])=>`<span class="chip k ${S.crit.has(k)?"on":""}" data-k="${k}">${esc(n)}<span class="c">${c.crit[k]}</span></span>`).join("");
 const tot=Object.values(c.stat).reduce((a,b)=>a+b,0);
 $("#sum").textContent=`${DATA.jobs.length} ジョブ・${tot} 枚`;}
function parseRange(v){v=v.trim();if(!v)return null;const r=[];for(const p of v.split(/[,\s]+/)){const m=p.match(/^(\d+)(?:-(\d+))?$/);if(m)r.push([+m[1],+(m[2]||m[1])])}return r.length?r:null}
function jobMatch(j){if(S.range){const n=parseInt(j.id,10);if(!S.range.some(([a,b])=>n>=a&&n<=b))return false}
 if(S.cat.size&&!S.cat.has(j.cat))return false;return true}
function imMatch(j,im){if(S.stat.size&&!S.stat.has(im.status))return false;
 if(S.crit.size&&!(im.crit||[]).some(k=>S.crit.has(k)))return false;if(S.star&&!im.star)return false;
 if(S.q){const hay=(im.reason+" "+j.label+" "+j.group+" "+j.job_reason+" "+j.note+" "+j.prompt+" "+j.cat).toLowerCase();if(!S.q.toLowerCase().split(/\s+/).every(w=>hay.includes(w)))return false}
 return true}
function render(){flat=[];shownJobs=[];const out=[];const jobs=S.order==="asc"?DATA.jobs:[...DATA.jobs].reverse();
 for(const j of jobs){if(!jobMatch(j))continue;
  if(!j.ok){if(!S.stat.size&&!S.q&&!S.star&&!S.cat.size)out.push(`<div class="job"><div class="jh"><span class="jid">#${esc(j.id)}</span><span class="err">失敗: ${esc(j.error)}</span></div></div>`);continue}
  const ims=j.images.filter(im=>imMatch(j,im));if(!ims.length)continue;shownJobs.push(j);
  const cells=ims.map(im=>{const i=flat.push([j,im])-1;const src=(S.cut&&im.cut)||im.src||im.cut;
   return `<div class="cell ${im.status}" data-i="${i}" title="${esc(ST[im.status]+(im.reason?"："+im.reason:""))}">
    <img loading="lazy" src="${esc(src)}" alt=""><span class="b">#${im.n}</span>${im.star?'<span class="s">★</span>':""}
    <div class="r">${im.crit&&im.crit.length?ktags(im):esc(ST[im.status])}${im.reason?" "+esc(im.reason):""}</div></div>`}).join("");
  out.push(`<div class="job"><div class="jh"><span class="jid">#${esc(j.id)}</span><span class="tag">${esc(j.cat)}</span>
   ${j.group?`<span class="tag">${esc(j.group)}</span>`:""}${j.label?`<span>${esc(j.label)}</span>`:""}
   ${j.reviewed?"":'<span class="tag">未確認</span>'}${j.pulled?'<span class="tag have">原寸あり</span>':""}${j.revised?`<span class="tag" style="color:#ffd257">${esc(j.revised)}</span>`:""}${j.params.mode==="img2img"?'<span class="tag">img2img</span>':""}
   <label class="pk"><input type="checkbox" class="pkc" data-j="${esc(j.id)}" ${PICK.has(j.id)?"checked":""}>${j.pulled?"原寸を取り直す":"原寸を取り出す"}</label></div>
   ${j.job_reason?`<div class="jr">${esc(j.job_reason)}</div>`:""}${j.note?`<div class="jn">${esc(j.note)}</div>`:""}
   <div class="pr" title="${esc(j.prompt)}">${esc(j.prompt)}</div><div class="grid">${cells}</div></div>`)}
 $("#list").innerHTML=out.join("")||'<div class="empty">条件に合う画像がありません</div>';pickUI()}
function pickUI(){$("#selN").textContent=PICK.size;$("#pGo").disabled=!PICK.size||busy;
 const ids=[...PICK].sort();$("#cmd").textContent="./tools/colab-wsl/run.sh pull "+ids.join(" ");
 if(!DATA.api&&!ids.length)$("#cmdbox").classList.remove("on")}
let busy=false,lastRebuilt=null;
function saveView(){sessionStorage.setItem("nemuView",JSON.stringify({stat:[...S.stat],cat:[...S.cat],crit:[...S.crit],q:S.q,range:$("#range").value,
 star:S.star,cut:S.cut,order:S.order,y:scrollY,size:$("#size").value}))}
function loadView(){try{const v=JSON.parse(sessionStorage.getItem("nemuView")||"null");if(!v)return 0;sessionStorage.removeItem("nemuView");
 v.stat.forEach(k=>S.stat.add(k));v.cat.forEach(k=>S.cat.add(k));v.crit.forEach(k=>S.crit.add(k));
 S.q=v.q;$("#q").value=v.q;$("#range").value=v.range;S.range=parseRange(v.range);S.star=v.star;$("#starOnly").checked=v.star;
 S.cut=v.cut;$("#showCut").checked=v.cut;S.order=v.order;$("#order").value=v.order;$("#size").value=v.size;
 document.documentElement.style.setProperty("--th",v.size+"px");return v.y}catch(e){return 0}}
function showStat(st){const el=$("#pStat");el.classList.remove("err");
 if(st.running){const rest=st.queue.length;el.textContent=`取り出し中: ${st.current||"…"}（残り ${rest} 件・完了 ${st.done.length} 件）`;return}
 const f=Object.entries(st.failed||{});
 if(f.length){el.classList.add("err");el.textContent="取り出せなかったジョブ: "+f.map(([k,v])=>k+"（"+v+"）").join("、")}
 else if(st.done&&st.done.length)el.textContent=`取り出し完了: ${st.done.length} 件`}
async function poll(){try{const r=await fetch("/api/status",{cache:"no-store"});const st=await r.json();
 if(lastRebuilt===null)lastRebuilt=st.rebuilt;showStat(st);busy=st.running;pickUI();
 if(st.running){setTimeout(poll,1500);return}
 if(st.rebuilt!==lastRebuilt){PICK.clear();saveView();location.reload()}}catch(e){$("#pStat").textContent="サーバーに接続できません（run.sh gallery が止まっているかもしれません）";$("#pStat").classList.add("err")}}
async function pull(){const ids=[...PICK].sort();if(!ids.length)return;
 if(!DATA.api){$("#cmdbox").classList.add("on");pickUI();return}
 busy=true;pickUI();$("#pStat").textContent="依頼しています…";
 try{const r=await fetch("/api/pull",{method:"POST",headers:{"Content-Type":"application/json","X-Nemu-Token":DATA.api.token},body:JSON.stringify({ids})});
  const st=await r.json();if(!r.ok)throw new Error(st.error||r.status);showStat(st);setTimeout(poll,1000)}
 catch(e){busy=false;pickUI();$("#pStat").textContent="依頼できませんでした: "+e.message;$("#pStat").classList.add("err")}}
let cur=-1,mcut=false;
function openM(i){cur=i;const [j,im]=flat[i];
 const useCut=mcut&&(im.cut||im.orig_cut);
 const big=useCut?im.orig_cut:im.orig;
 const src=big||(useCut?im.cut:(im.src||im.cut));
 const p=Object.entries(j.params).map(([k,v])=>`<b>${esc(k)}</b> ${esc(v)}`).join("　");
 $("#mbox").innerHTML=`<div class="mimg"><img id="mi" src="${esc(src)}" alt=""><div class="kv" id="msz">${big?"原寸":"縮小版"}</div></div><div class="minfo">
  <h2>#${esc(j.id)} の ${im.n} 枚目 ${im.star?'<span style="color:var(--star)">★おすすめ</span>':""}</h2>
  <div><span class="st ${im.status}">${ST[im.status]}</span> ${esc(im.reason)}</div>
  ${im.crit&&im.crit.length?`<div class="kv"><b>決め手になった基準</b> ${ktags(im)}</div>`:(im.status==="adopt"?'<div class="kv"><b>判断基準</b> すべて満たす</div>':"")}
  ${j.job_reason?`<div class="kv"><b>このジョブについて</b> ${esc(j.job_reason)}</div>`:""}
  <div class="kv"><b>分類</b> ${esc(j.cat)}${j.label?"　<b>内容</b> "+esc(j.label):""}　<b>seed</b> ${esc(im.seed)}</div>
  <div class="mbtn"><button id="mprev">← 前</button><button id="mnext">次 →</button>
   ${(im.cut||im.orig_cut)&&(im.src||im.orig)?`<button id="mcut">${mcut?"元の画像":"切り抜き"}を見る</button>`:""}
   ${big?`<a href="${esc(big)}" target="_blank">等倍で開く</a>`:`<span class="kv">原寸は「run.sh pull ${esc(j.id)}」のあと gallery を作り直すと表示</span>`}
   <button id="mclose">閉じる（Esc）</button></div>
  <div class="kv"><b>プロンプト</b></div><div class="code">${esc(j.prompt)}</div>
  <div class="kv"><b>ネガティブ</b></div><div class="code">${esc(j.negative)}</div>
  ${j.init?`<div class="kv"><b>元画像（img2img）</b> ${esc(j.init)}</div>`:""}
  <div class="kv">${p}</div></div>`;
 const mi=$("#mi");const sz=()=>{$("#msz").textContent=`${big?"原寸":"縮小版"} ${mi.naturalWidth}×${mi.naturalHeight}`};mi.complete?sz():mi.onload=sz;
 $("#modal").classList.add("on");
 $("#mprev").onclick=()=>step(-1);$("#mnext").onclick=()=>step(1);$("#mclose").onclick=closeM;
 const mc=$("#mcut");if(mc)mc.onclick=()=>{mcut=!mcut;openM(cur)}}
function step(d){if(!flat.length)return;openM((cur+d+flat.length)%flat.length)}
function closeM(){$("#modal").classList.remove("on");cur=-1}
document.addEventListener("change",e=>{if(e.target.classList.contains("pkc")){const id=e.target.dataset.j;e.target.checked?PICK.add(id):PICK.delete(id);pickUI()}});
$("#pAll").onclick=()=>{for(const j of shownJobs)if(j.ok)PICK.add(j.id);render()};
$("#pNone").onclick=()=>{PICK.clear();render()};
$("#pGo").onclick=pull;
$("#cpy").onclick=()=>{const t=$("#cmd").textContent;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>$("#cpy").textContent="コピーしました",()=>{const r=document.createRange();r.selectNodeContents($("#cmd"));const s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand("copy");$("#cpy").textContent="コピーしました"})};
document.addEventListener("click",e=>{if(e.target.closest(".pk"))return;const c=e.target.closest(".chip");
 if(c){const set=c.dataset.s?S.stat:c.dataset.k?S.crit:S.cat,k=c.dataset.s||c.dataset.k||c.dataset.c;set.has(k)?set.delete(k):set.add(k);chips();render();return}
 const cell=e.target.closest(".cell");if(cell){openM(+cell.dataset.i);return}
 if(e.target.id==="modal"||e.target.id==="mbox")closeM()});
document.addEventListener("keydown",e=>{if(cur<0)return;if(e.key==="Escape")closeM();if(e.key==="ArrowLeft")step(-1);if(e.key==="ArrowRight")step(1)});
let qt;$("#q").oninput=e=>{clearTimeout(qt);qt=setTimeout(()=>{S.q=e.target.value.trim();render()},200)};
$("#range").oninput=e=>{S.range=parseRange(e.target.value);render()};
$("#starOnly").onchange=e=>{S.star=e.target.checked;render()};
$("#showCut").onchange=e=>{S.cut=e.target.checked;render()};
$("#order").onchange=e=>{S.order=e.target.value;render()};
$("#size").oninput=e=>document.documentElement.style.setProperty("--th",e.target.value+"px");
$("#crit").innerHTML=(DATA.criteria||[]).map(([k,n,v])=>`<dt>${esc(n)}</dt><dd>${esc(v)}</dd>`).join("")||"<dd>（まだありません）</dd>";
const y0=loadView();chips();render();if(y0)scrollTo(0,y0);
if(DATA.api)poll();
</script></body></html>
"""

if __name__ == "__main__":
    sys.exit(main())
