"""楽天・Yahoo のリング購入記録を Gmail の注文確認メールから拾い、ring-purchases.enc.json に足す（2026-12-03）。

  py tools/ring_purchases_mail.py [--dry]

- 楽天：order@rakuten.co.jp「注文内容ご確認」 ／ Yahoo：shopping-order-master「ご注文の確認」
- 商品ごとに ring_watch.classify で型・内径・色を読み、リング金具だけ残す（行の見分け keys も付ける）
- 既存の記録のうち source が rakuten / yahoo のものだけ入れ替える（AliExpress 分には触らない）
- Gmail は IMAP（.env の GMAIL_ADDRESS / GMAIL_APP_PASSWORD）で読む。値は表に出さない
"""
import email
import email.header
import email.policy
import imaplib
import json
import pathlib
import re
import sys
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import nsf_crypt as C  # noqa: E402
import ring_watch as R  # noqa: E402

OUT = C.ROOT / "order_estimate" / "ring-purchases.enc.json"
QUERIES = {
    "rakuten": 'from:order@rakuten.co.jp subject:"注文内容ご確認"',
    "yahoo": 'from:shopping-order-master@mail.yahoo.co.jp subject:"ご注文の確認"',
}
RING_HINT = r"バインダー|クラウゼ|krause|binder|リング金具|メカニズム|綴じ具|とじ具"
NOT_RING = r"ナスカン|丸カン|キーホルダー|キーリング|アンブレラ|コーナー金具|角金"
LENGTH_PLANNER = {105: "Micro5", 127: "Mini6", 152: "A6", 171: "Bible", 172: "Bible", 210: "A5"}
NAME_PLANNER = {"Micro5": r"マイクロサイズ|マイクロ", "Mini6": r"ミニサイズ|ミニ6|mini6", "Bible": r"バイブル",
                "A5": r"(?<![A-Za-z0-9])A5(?![0-9])", "A6": r"(?<![A-Za-z0-9])A6(?![0-9])"}
SKU_COLOR = [("black", r"黒ニッケル|ブラック|黒色|(?<![a-z])black"), ("pinkgold", r"ピンクゴールド|ローズゴールド"),
             ("gold", r"本金|ゴールド|金メッキ|(?<![a-z])G$|-\d+G\b"), ("silver", r"ニッケル|シルバー|(?<![a-z])N$|-\d+N\b")]


def guess_ring(name, sku):
    """注文の商品名・オプションから 型・内径・色 を読む（買った1品なので、オプション欄の値を優先する）。"""
    n, s = R.nfkc(name), R.nfkc(sku)
    code = re.search(r"(?<!\d)(\d{3})-([56])-(\d{1,2})(?!\d)", s) or re.search(r"(?<!\d)(\d{3})-([56])-(\d{1,2})(?!\d)", n)
    length = int(code.group(1)) if code else None
    if not length:
        m = re.search(r"長さ\s*(\d{3})\s*mm", n) or re.search(r"(?<!\d)(105|127|152|171|172|210)\s*mm", n)
        length = int(m.group(1)) if m else None
    planner = LENGTH_PLANNER.get(length) or next((p for p, rx in NAME_PLANNER.items() if re.search(rx, n, re.I)), None)
    size = int(code.group(3)) if code else None
    if size is None:
        ms = re.findall(r"(?:リング内径|リング径|内径)\s*(\d{1,2})\s*mm", n)
        if len(set(ms)) == 1:
            size = int(ms[0])
    colors = [c for c, rx in SKU_COLOR if re.search(rx, s, re.I)][:1]
    if not colors:
        named = [c for c, rx in SKU_COLOR if re.search(rx, n, re.I)]
        colors = named[:1] if len(named) == 1 else []
    if not planner or not size:
        return None
    return {"planners": [planner], "sizes": [float(size)], "colors": colors or ["silver"], "color_guess": not colors,
            "series": "klause" if re.search(R.KLAUSE_RE, n + " " + s, re.I) else "normal"}


def body_text(msg):
    for part in msg.walk():
        if part.get_content_type() == "text/plain":
            return part.get_content()
    for part in msg.walk():
        if part.get_content_type() == "text/html":
            t = re.sub(r"<br\s*/?>|</p>|</tr>|</div>", "\n", part.get_content(), flags=re.I)
            return re.sub(r"<[^>]+>", "", t)
    return ""


def num(s):
    s = re.sub(r"[^\d]", "", s or "")
    return int(s) if s else None


def norm(t):
    return chr(10).join(R.nfkc(t).splitlines())


def parse_rakuten(t):
    t = norm(t)
    shop = re.search(r"\[ショップ名\]\s*(.+?)\s*(?:\(\d+ショップ\))?\s*$", t, re.M)
    order = re.search(r"受注番号\]\s*(\S+)", t)   # 文字コードの切れ目で「[」が化けることがある
    when = re.search(r"\[日時\]\s*(\d{4}-\d{2}-\d{2})", t)
    code = re.search(r"https://www\.rakuten\.co\.jp/([^/?\s]+)/", t)
    hist = re.search(r"(https://order\.my\.rakuten\.co\.jp/\S+)", t)
    ship = re.search(r"送料計\s*([\d,]+)", t)
    total = re.search(r"支払い金額\s*([\d,]+)", t)
    block = re.search(r"\[商品\]\n(.*?)\n\*{5,}", t, re.S)
    if not (order and block):
        return None
    items, buf = [], []
    for line in block.group(1).splitlines():
        m = re.match(r"\s*価格\s*([\d,]+)\s*\(円\)\s*x\s*(\d+)", line)
        if m:
            name = buf[0] if buf else ""
            opts = " ".join(x.strip() for x in buf[1:])
            items.append({"item_name": name.strip(), "sku": opts, "unit_price_jpy": num(m.group(1)), "qty": int(m.group(2))})
            buf = []
        elif re.fullmatch(r"\s*-{4,}\s*", line) or re.match(r"\s*獲得ポイント", line):
            buf = []   # 商品の区切り・ポイントの行
        elif line.strip():
            buf.append(line)
    return {"order_no": order.group(1), "order_date": when.group(1) if when else "",
            "shop": shop.group(1).strip() if shop else "", "shop_code": code.group(1) if code else "",
            "order_url": hist.group(1) if hist else "", "shipping_jpy": num(ship.group(1)) if ship else None,
            "order_total_jpy": num(total.group(1)) if total else None, "items": items}


def parse_yahoo(t):
    t = norm(t)
    shop = re.search(r"ストア名\s*[:：]\s*(.+)", t)
    order = re.search(r"注文ID\s*[:：]\s*(\S+)", t)
    when = re.search(r"注文日時\s*[:：]\s*(\d{4})年(\d{1,2})月(\d{1,2})日", t)
    ship = re.search(r"^送料\s*[:：]\s*([\d,]+)", t, re.M)
    total = re.search(r"^合計金額\s*[:：]\s*([\d,]+)", t, re.M)
    if not order:
        return None
    oid = order.group(1)
    items = []
    for m in re.finditer(r"^\((\d+)\)\s*(.+?)\n(.*?)^([\d,]+)円\s*[×x]\s*(\d+)\s*=", t, re.S | re.M):
        extra = [x.strip() for x in m.group(3).splitlines() if x.strip() and not x.strip().startswith("発送目安")]
        items.append({"item_name": m.group(2).strip(), "sku": " ".join(extra), "unit_price_jpy": num(m.group(4)), "qty": int(m.group(5))})
    store = oid.split("-")[0]
    return {"order_no": oid, "order_date": f"{when.group(1)}-{int(when.group(2)):02d}-{int(when.group(3)):02d}" if when else "",
            "shop": shop.group(1).strip() if shop else "", "shop_code": store,
            "order_url": f"https://odhistory.shopping.yahoo.co.jp/OS/stat?oid={oid}&catalog={store}",
            "shipping_jpy": num(ship.group(1)) if ship else None, "order_total_jpy": num(total.group(1)) if total else None,
            "items": items}


def fetch(env, query):
    M = imaplib.IMAP4_SSL("imap.gmail.com")
    M.login(env["GMAIL_ADDRESS"], env["GMAIL_APP_PASSWORD"])
    try:
        typ, boxes = M.list()
        allbox = next(b.decode().split(' "/" ')[-1] for b in boxes if b"\\All" in b)
        M.select(allbox, readonly=True)
        M.literal = query.encode("utf-8")
        typ, data = M.uid("SEARCH", "CHARSET", "UTF-8", "X-GM-RAW")
        uids = data[0].split()
        out = []
        for i in range(0, len(uids), 50):
            typ, res = M.uid("FETCH", b",".join(uids[i:i + 50]), "(RFC822)")
            for r in res:
                if isinstance(r, tuple):
                    out.append(body_text(email.message_from_bytes(r[1], policy=email.policy.default)))
        return out
    finally:
        M.logout()


def main(argv):
    env = R.load_env()
    stock = R.read_stock()
    recs, stat = [], Counter()
    for site, q in QUERIES.items():
        bodies = fetch(env, q)
        stat[f"{site}:メール"] = len(bodies)
        seen = set()
        for b in bodies:
            o = (parse_rakuten if site == "rakuten" else parse_yahoo)(b)
            if not o or not o["items"]:
                stat[f"{site}:読めない"] += 1
                continue
            if o["order_no"] in seen:
                continue
            seen.add(o["order_no"])
            rings = []
            for it in o["items"]:
                text = it["item_name"] + " " + it["sku"]
                nm = R.nfkc(it["item_name"])
                if not re.search(RING_HINT, nm, re.I) or re.search(NOT_RING, nm):
                    continue
                if re.search(r"(?<!\d)(?:2|3|4|20|26|30)穴", nm) and not re.search(r"(?<!\d)[56]穴", nm):
                    continue   # A4・B5 などのファイル用（手帳のリングではない）
                rings.append((it, guess_ring(it["item_name"], it["sku"])))
            for idx, (it, cls) in enumerate(rings):
                recs.append({
                    "order_no": o["order_no"], "order_date": o["order_date"], "shop": o["shop"], "shop_code": o["shop_code"],
                    "market": site, "source": site, "item_name": it["item_name"], "sku": it["sku"], "qty": it["qty"],
                    "unit_price_jpy": it["unit_price_jpy"],
                    "shipping_jpy": o["shipping_jpy"] if idx == 0 else None,
                    "shipping_note": "注文全体の送料" if idx == 0 and len(o["items"]) > 1 else "",
                    "order_total_jpy": o["order_total_jpy"], "order_url": o["order_url"], "item_url": "",
                    "history_check": "注文確認メール", "is_ring": True,
                    "ring_guess": cls, "keys": R.match_keys(cls, stock) if cls else [],
                })
            stat[f"{site}:リングの注文"] += 1 if rings else 0
    payload = json.loads(C.read_plain(OUT, C.admin_pass()))
    keep = [r for r in payload.get("records", []) if r.get("source") not in ("rakuten", "yahoo")]
    old_records = payload.get("records", [])
    payload["records"] = sorted(keep + recs, key=lambda r: (str(r.get("order_date") or ""), str(r.get("order_no"))))
    payload["updated_at"] = R.now().strftime("%Y-%m-%d %H:%M")
    payload["_note"] = "リングの購入記録（AliExpress：通知メール＋注文履歴ページ／楽天・Yahoo：注文確認メール）。仕入れ値なので暗号化して置く。tools/ring_purchases_build.py・ring_purchases_mail.py"
    print(dict(stat), "楽天・Yahoo の行", len(recs), "行に結び付いた", sum(1 for r in recs if r["keys"]),
          "店", sorted(Counter(f'{r["market"]}:{r["shop"]}' for r in recs).items()))
    if "--dry" in argv:
        for r in recs:
            print(r["order_date"], r["market"], r["shop"], "|", r["item_name"][:50], "|", r["sku"][:20], r["qty"], r["unit_price_jpy"], len(r["keys"]))
        return 0
    if json.dumps(old_records, ensure_ascii=False, sort_keys=True) == json.dumps(payload["records"], ensure_ascii=False, sort_keys=True):
        print("購入記録に変化なし（書かない）")   # 毎日の巡回で、中身が同じなのに暗号文だけ変わるコミットを作らない
        return 0
    C.write_enc(OUT, json.dumps(payload, ensure_ascii=False), C.admin_pass())
    print("書いた", OUT.name, "全", len(payload["records"]), "件")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
