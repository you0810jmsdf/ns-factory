"""公開サイトに置く「原価の記録」を、管理者の合言葉で暗号化・復号する（assets/js/nsf-crypt.js と同じ形）。

  py tools/nsf_crypt.py check                 暗号化した記録が暗号文になっていて、今の合言葉で開けるかを確かめる
  py tools/nsf_crypt.py encrypt <平文.json> <出力.enc.json>
  py tools/nsf_crypt.py decrypt <入力.enc.json>   中身を画面に出す（確認用）
  py tools/nsf_crypt.py rekey <旧合言葉の環境変数名>  合言葉を変えた後、暗号化した記録を全部、新しい合言葉で暗号化し直す

合言葉は 保全部/.env の CALENDAR_API_KEY（管理者の合言葉と同じ値）。環境変数 NSF_ADMIN_KEY があればそちらを優先する。
"""
import base64
import json
import os
import pathlib
import re
import sys

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITER = 600000
ROOT = pathlib.Path(__file__).resolve().parents[1]
ENC_FILES = ["order_estimate/work-materials.enc.json", "order_estimate/work-hours.enc.json", "order_estimate/leather-ledger.enc.json",
             "order_estimate/kanagu-stock.enc.json", "order_estimate/ring-source.enc.json", "order_estimate/ring-price-history.enc.json",
             "order_estimate/ring-offers.enc.json", "order_estimate/ring-purchases.enc.json"]
CSV_FILES = ("kanagu-stock.enc.json", "ring-source.enc.json", "ring-price-history.enc.json")   # 中身が CSV のもの
ENV_FILE = pathlib.Path(r"C:\Users\you08\OneDrive\レザークラフト\保全部\.env")
COMMENT = "暗号化した記録（N's factory 管理者用）。assets/js/nsf-crypt.js・tools/nsf_crypt.py で読み書きする"


def admin_pass(name="CALENDAR_API_KEY"):
    if name == "CALENDAR_API_KEY" and os.environ.get("NSF_ADMIN_KEY"):
        return os.environ["NSF_ADMIN_KEY"]
    m = re.search(r"^" + re.escape(name) + r"=(.*)$", ENV_FILE.read_text(encoding="utf-8"), re.M)
    if not m or not m.group(1).strip():
        raise SystemExit("合言葉が .env に見つかりません: " + name)
    return m.group(1).strip().strip('"')


def _key(pw, salt, it):
    return PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=it).derive(pw.encode("utf-8"))


def is_enc(o):
    return isinstance(o, dict) and o.get("nsfEnc") == 1 and all(k in o for k in ("ct", "iv", "salt"))


def decrypt(o, pw):
    k = _key(pw, base64.b64decode(o["salt"]), int(o["iter"]))
    return AESGCM(k).decrypt(base64.b64decode(o["iv"]), base64.b64decode(o["ct"]), None).decode("utf-8")


def encrypt(text, pw, prev=None):
    salt = base64.b64decode(prev["salt"]) if prev else os.urandom(16)
    it = int(prev["iter"]) if prev else ITER
    iv = os.urandom(12)
    ct = AESGCM(_key(pw, salt, it)).encrypt(iv, text.encode("utf-8"), None)
    return json.dumps({"_comment": COMMENT, "nsfEnc": 1, "alg": "AES-256-GCM", "kdf": "PBKDF2-SHA256", "iter": it,
                       "salt": base64.b64encode(salt).decode(), "iv": base64.b64encode(iv).decode(),
                       "ct": base64.b64encode(ct).decode()}, ensure_ascii=False, indent=1) + "\n"


def read_plain(path, pw, default=None):
    """暗号文のファイルを読んで平文（文字列）を返す。ファイルが無ければ default。"""
    p = pathlib.Path(path)
    if not p.exists():
        return default
    o = json.loads(p.read_text(encoding="utf-8"))
    if not is_enc(o):
        raise SystemExit("暗号化されていないファイルです: " + str(p))
    return decrypt(o, pw)


def write_enc(path, text, pw):
    """平文を暗号化して書く（前のファイルがあれば同じ塩で書き直す）。"""
    p = pathlib.Path(path)
    prev = None
    if p.exists():
        o = json.loads(p.read_text(encoding="utf-8"))
        prev = o if is_enc(o) else None
    p.write_text(encrypt(text, pw, prev), encoding="utf-8", newline="\n")


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    cmd = argv[0]
    pw = admin_pass()
    if cmd == "check":
        bad = 0
        for f in ENC_FILES:
            p = ROOT / f
            if not p.exists():
                print("なし  ", f)
                continue
            try:
                t = read_plain(p, pw)
                if not f.endswith(CSV_FILES):
                    json.loads(t)
                print("開けた", f, len(t), "文字")
            except Exception as e:  # noqa: BLE001
                bad += 1
                print("失敗  ", f, type(e).__name__)
        return 1 if bad else 0
    if cmd == "encrypt":
        src, dst = argv[1], argv[2]
        text = pathlib.Path(src).read_text(encoding="utf-8")
        json.loads(text)
        write_enc(dst, text, pw)
        return 0
    if cmd == "decrypt":
        sys.stdout.reconfigure(encoding="utf-8")
        print(read_plain(argv[1], pw))
        return 0
    if cmd == "rekey":
        old = admin_pass(argv[1])
        for f in ENC_FILES:
            p = ROOT / f
            if p.exists():
                t = read_plain(p, old)
                p.write_text(encrypt(t, pw), encoding="utf-8", newline="\n")
                print("暗号化し直した", f)
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
