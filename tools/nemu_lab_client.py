#!/usr/bin/env python3
"""ネム画像ラボの注文・結果を暗号化／復号する手元用の道具（Claude の作業環境と WSL のどちらでも使える）。

  python3 tools/nemu_lab_client.py keygen <鍵ファイル>              # age の鍵を作って公開鍵を表示（既にあれば表示だけ）
  python3 tools/nemu_lab_client.py encrypt-jobs <labの作業フォルダ>  # jobs/*.json を jobs/*.json.age にして平文を消す
  python3 tools/nemu_lab_client.py preview <labの作業フォルダ> <id> <出力先> [鍵ファイル]
  python3 tools/nemu_lab_client.py files <labの作業フォルダ> <id> <出力先> [鍵ファイル]   # export の結果

暗号化の宛先は <lab>/keys/recipients.txt の公開鍵（age1…）すべて。秘密鍵の場所は引数か環境変数 NEMU_AGE_KEY_FILE。
必要: pip install pyrage
"""
import glob, io, json, os, sys, tarfile
import pyrage
from pyrage import x25519


def recipients(lab):
    out = []
    with open(os.path.join(lab, "keys", "recipients.txt"), encoding="utf-8") as f:
        for l in f:
            l = l.split("#", 1)[0].strip()
            if l.startswith("age1"):
                out.append(x25519.Recipient.from_str(l))
    if not out:
        sys.exit("keys/recipients.txt に公開鍵がありません")
    return out


def identity(path):
    path = path or os.environ.get("NEMU_AGE_KEY_FILE")
    if not path:
        sys.exit("秘密鍵のファイルを指定してください（引数か NEMU_AGE_KEY_FILE）")
    with open(path, encoding="utf-8") as f:
        line = next(l.strip() for l in f if l.startswith("AGE-SECRET-KEY-"))
    return x25519.Identity.from_str(line)


def keygen(path):
    if not os.path.exists(path):
        k = x25519.Identity.generate()
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(f"# public key: {k.to_public()}\n{k}\n")
    print(identity(path).to_public())


def encrypt_jobs(lab):
    rs = recipients(lab)
    n = 0
    for p in sorted(glob.glob(os.path.join(lab, "jobs", "*.json"))):
        with open(p, "rb") as f:
            raw = f.read()
        json.loads(raw)  # 壊れた注文は暗号化しない
        with open(p + ".age", "wb") as f:
            f.write(pyrage.encrypt(raw, rs))
        os.remove(p); n += 1
    print(f"{n} 件を暗号化しました")


def extract(lab, jid, name, out, key):
    with open(os.path.join(lab, "results", jid, name), "rb") as f:
        data = pyrage.decrypt(f.read(), [identity(key)])
    os.makedirs(out, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for m in tar.getmembers():
            if not m.isfile() or m.name.startswith(("/", "..")) or ".." in m.name.split("/"):
                continue
            dst = os.path.join(out, m.name.replace("/", "__"))
            with open(dst, "wb") as f:
                f.write(tar.extractfile(m).read())
    print(out)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["keygen"] and len(a) == 2: keygen(a[1])
    elif a[:1] == ["encrypt-jobs"] and len(a) == 2: encrypt_jobs(a[1])
    elif a[:1] == ["preview"] and len(a) in (4, 5): extract(a[1], a[2], "preview.tar.age", a[3], a[4] if len(a) == 5 else None)
    elif a[:1] == ["files"] and len(a) in (4, 5): extract(a[1], a[2], "files.tar.age", a[3], a[4] if len(a) == 5 else None)
    else: sys.exit(__doc__)
