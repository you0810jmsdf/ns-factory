"""システム手帳リングの仕入れ先の巡回（楽天・Yahoo!ショッピング・登録済みの店のページ）。2026-12-03 作り直し。

  py tools/ring_watch.py              巡回して order_estimate/ring-offers.enc.json を書き直す（変化があればメール）
  py tools/ring_watch.py --no-mail    メールを送らない
  py tools/ring_watch.py --push       書いたあと commit して origin/main へ push する（定期実行用・専用の作業コピーで使う）

- 候補は「型（planner_type）・シリーズ（通常／クラウゼ）・内径・色」で ring-price-stock.csv の行に振り分ける。
  行の見分けは planner_type|ring_id|color_id。1つの出品が複数の行に当てはまることがある（色を選べる出品など）。
- 仕入れ先と仕入れ値は公開しない（12-03 事業主決定）。結果は管理者の合言葉で暗号化して置く（tools/nsf_crypt.py）。
- 鍵：保全部/.env の RAKUTEN_APP_ID・RAKUTEN_ACCESS_KEY（楽天）、YAHOO_CLIENT_ID（Yahoo!ショッピング・無ければ飛ばす）、
  GMAIL_ADDRESS・GMAIL_APP_PASSWORD（知らせのメール）。
"""
import csv
import io
import json
import pathlib
import re
import smtplib
import ssl
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.mime.text import MIMEText

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import nsf_crypt as C  # noqa: E402

ROOT = C.ROOT
STOCK_CSV = ROOT / "order_estimate" / "ring-price-stock.csv"
SOURCE_ENC = ROOT / "order_estimate" / "ring-source.enc.json"
OFFERS_ENC = ROOT / "order_estimate" / "ring-offers.enc.json"
OFFERS_REL = "order_estimate/ring-offers.enc.json"
JST = timezone(timedelta(hours=9))
KEEP_CHANGES_DAYS = 60
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
ADMIN_URL = "https://you0810jmsdf.github.io/ns-factory/order_estimate/admin.html"

RAKUTEN_API = "https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701"
YAHOO_API = "https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch"
ORIGIN = "https://you0810jmsdf.github.io"
REFERER = ORIGIN + "/ns-factory/"
# 検索語（ページの終わりまで取る）。ここで拾った出品を、文字から型・内径・色に振り分ける
QUERIES = ["バインダー金具", "システム手帳 リング 金具", "システム手帳 リング金具", "クラウゼ リング", "クラウゼ 金具",
           "Krause リング", "リングメカニズム", "バインダーリング 6穴", "マイクロ5 リング", "M5 システム手帳 リング",
           "ミニ6 リング 金具", "バイブル リング 金具", "A5 リング 金具 6穴", "A6 リング 金具", "手帳 リング 交換"]
MAX_PAGES = 30
MAX_UNIT_PRICE = 10000
PRICE_VARIANT_VERSION = "explicit-single-v1"
PRICE_BASIS = "min"   # 値段の取り方。変えたら前回と比べない（取り方の違いを値変わりと見せない）

PLANNER_RE = {
    "Micro5": r"マイクロ\s*5|micro\s*5|(?<![A-Za-z0-9])M5(?![0-9])|ミニ\s*5|5穴",
    "Mini6": r"ミニ\s*6|mini\s*6|(?<![A-Za-z0-9])M6(?![0-9])|(?<![A-Za-z0-9])B7(?![0-9])|ポケット",
    "Bible": r"バイブル|bible|聖書",
    "A5": r"(?<![A-Za-z0-9])A5(?![0-9])",
    "A6": r"(?<![A-Za-z0-9])A6(?![0-9])",
}
KLAUSE_RE = r"クラウゼ|krause|klause"
HARDWARE_RE = r"金具|メカニズム|mechanism|バインダーリング|リング金具|binder|クラウゼ|krause|とじ具|綴じ具|リング部品|リングパーツ"
# 手帳そのもの（革の手帳・カバー）やリフィルは除く
EXCLUDE_RE = r"本革|牛革|ヌメ革|革製|レザー手帳|手帳カバー|ikuvina|イクニコ|リフィル(?!交換)|ルーズリーフ用紙"
# 金具でない出品（説明文の「リング」「ポケット」「金具」で拾っていたスマホケース・シール帳など。2026-12-05 誤検知の修正）
NOT_RING_RE = (r"スマホ|スマートフォン|携帯|iPhone|Pixel|ピクセル|Galaxy|ギャラクシー|Xperia|AQUOS|arrows|ショルダー|"
               r"シールブック|ステッカー|フォトアルバム|トレカ|カードケース")
# 「シール帳用」と書かれた金具単体は、完成品のシール帳とは別。
PART_TITLE_RE = r"(?:バインダー|リング|システム手帳)\s*(?:用\s*)?金具|リング(?:メカニズム|パーツ|部品)|(?:ring|binder)\s+mechanism"
EXACT_PLANNER_RE = {**PLANNER_RE,
                    "Micro5": r"マイクロ\s*5|micro\s*5|(?<![A-Za-z0-9])M5(?![A-Za-z0-9])|ミニ\s*5",
                    "Mini6": r"ミニ\s*6|mini\s*6|(?<![A-Za-z0-9])M6(?![A-Za-z0-9])",
                    "other": r"(?<![A-Za-z0-9])(?:A[3478]|B[5678])(?![A-Za-z0-9])"}
MM_RE = r"(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mm|ミリ|㎜)"
INNER_RE = r"(?:内径|inner\s+diameter)\s*[:=]?\s*約?\s*(?:φ|Φ|Ø)?\s*" + MM_RE
OPTION_RE = (r"バリエーション|選択肢|(?:色|カラー|サイズ|内径|入数)(?:を|が)?(?:選択|選べ|から選)"
             r"|(?:選べる|お選び)[^。\n]{0,12}(?:色|カラー|サイズ|内径|入数)|全\s*(?:[2-9]|[1-9]\d+)\s*(?:色|カラー|サイズ|種類)"
             r"|\d+\s*(?:色|サイズ|種類)展開|options?\s*:|varia(?:nt|tion)s?\s*:")
PACK_RE = r"(?<![\d.])(\d+)\s*(?:本|個|組|セット)(?!のネジ|のビス|ビス|ネジ|ねじ)"
COLOR_RE = {
    "pinkgold": r"ピンクゴールド|ローズゴールド|rose\s*gold|pink\s*gold",
    "gold": r"(?<!ピンク)(?<!ローズ)(?<!アンティーク)ゴールド|(?<!rose )(?<!pink )gold|金色|金メッキ",
    "black": r"ブラック|黒|black",
    "silver": r"シルバー|ニッケル|銀色|silver|クローム|クロム",
}
SIZE_SKIP_CTX = r"外径|背幅|全長|長さ|幅|ピッチ|間隔|厚|ビス|ネジ|ねじ|高さ|穴径"


def now():
    return datetime.now(JST)


def nfkc(t):
    return unicodedata.normalize("NFKC", t or "")


def load_env():
    env = {}
    for line in C.ENV_FILE.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^([A-Z0-9_]+)=(.*)$", line)
        if m:
            env[m.group(1)] = re.split(r"\s+#", m.group(2))[0].strip().strip('"').strip("'")
    return env


def read_stock():
    text = STOCK_CSV.read_text(encoding="utf-8-sig")
    return list(csv.DictReader(io.StringIO(text)))


def row_key(r):
    return "|".join(str(r.get(k, "")).strip() for k in ("planner_type", "ring_id", "color_id"))


# ── 出品の文字から型・内径・色を読む ──
def text_sizes(t):
    out = set()
    t = nfkc(t)
    for m in re.finditer(MM_RE, t, re.I):
        ctx = t[max(0, m.start() - 6):m.start()]
        if re.search(SIZE_SKIP_CTX, ctx) and not re.search(r"内径|リング径", ctx):
            continue
        v = float(m.group(1))
        if 5 <= v <= 40:
            out.add(v)
    return out


def classify(name, caption):
    t = nfkc(name + " " + (caption or "")).replace("　", " ")
    n = nfkc(name)
    if re.search(EXCLUDE_RE, n, re.I) or re.search(NOT_RING_RE, n, re.I) or (
            "シール帳" in n and not re.search(PART_TITLE_RE, n, re.I)):
        return None
    # 金具であることは商品名で確かめる（説明文だけの「金具」は、ケースや雑貨の付属品のことが多い。2026-12-05）
    if not (re.search(HARDWARE_RE, n, re.I) or (re.search(r"リング|ring", n, re.I) and re.search(HARDWARE_RE, t, re.I))):
        return None
    # 2穴・3穴・30穴などのファイル用金具だけの出品は除く（5穴・6穴の書きが無いもの）
    if re.search(r"(?<!\d)(?:2|3|4|9|20|26|30)穴", n) and not re.search(r"(?<!\d)[56]穴", n):
        return None
    planners = {p for p, rx in PLANNER_RE.items() if re.search(rx, n, re.I)} or \
               {p for p, rx in PLANNER_RE.items() if re.search(rx, t, re.I)}
    sizes = text_sizes(n) or text_sizes(t)
    colors = {c for c, rx in COLOR_RE.items() if re.search(rx, n, re.I)} or \
             {c for c, rx in COLOR_RE.items() if re.search(rx, t, re.I)}
    guess = False
    if not colors:
        colors, guess = {"silver"}, True
    series = "klause" if re.search(KLAUSE_RE, t, re.I) else "normal"
    if not planners or not sizes:
        return None
    return {"planners": sorted(planners), "sizes": sorted(sizes), "colors": sorted(colors), "color_guess": guess, "series": series}


def unit_qty(name):
    n = nfkc(name)
    qs = {int(x) for x in re.findall(r"(\d+)\s*(?:本|個|組|セット)\s*(?:入|セット|組)", n)}
    qs |= {int(x) for x in re.findall(r"(\d+)\s*(?:本|個)セット", n)}
    qs = {q for q in qs if 1 <= q <= 500}
    return (qs.pop(), "") if len(qs) == 1 else (1, "入数を選べる出品（値段は最も少ない入数の値）" if len(qs) > 1 else "")


def match_keys(cls, stock):
    keys = []
    for r in stock:
        try:
            size = float(r.get("size_mm") or 0)
        except ValueError:
            continue
        if r["planner_type"] in cls["planners"] and size in cls["sizes"] and r["series"] == cls["series"] \
                and r["color_id"] in cls["colors"]:
            keys.append(row_key(r))
    return keys


def exact_price_variant(o, item, caption, qty, keys):
    """商品単位の価格を在庫行へ結び付けられるときだけ、比較用の識別子を返す。"""
    name = nfkc(o["item_name"])
    desc = nfkc(caption)
    if len(keys) != 1 or not o["item_code"] or o["price"] <= 0 or not re.search(PART_TITLE_RE, name, re.I):
        return None
    t = name + "\n" + desc
    if re.search(OPTION_RE, t, re.I):
        return None

    def matches(patterns, text):
        return {k for k, rx in patterns.items() if re.search(rx, text, re.I)}

    def inner(text):
        return {float(x) for x in re.findall(INNER_RE, text, re.I)}

    planners, sizes, colors = matches(EXACT_PLANNER_RE, name), inner(name), matches(COLOR_RE, name)
    if any(len(x) != 1 for x in (planners, sizes, colors)) or "other" in planners:
        return None
    if (planners != matches(EXACT_PLANNER_RE, t) or sizes != inner(t) or colors != matches(COLOR_RE, t)
            or text_sizes(name) != sizes):
        return None
    planner, diameter, color = next(iter(planners)), next(iter(sizes)), next(iter(colors))
    if not (5 <= diameter <= 40) or keys[0].split("|")[::2] != [planner, color]:
        return None
    packs = {int(x) for x in re.findall(PACK_RE, t)}
    if packs - {qty}:
        return None

    # 楽天で出品全体の最安と最高が違えば、特定の選択肢の価格とはみなさない。
    if o["site"] == "rakuten":
        vals = [item.get(k) for k in ("itemPriceMin3", "itemPriceMax3", "itemPriceMin1",
                                     "itemPriceMax1", "itemPriceMin2", "itemPriceMax2")]
        try:
            amounts = [int(x or 0) for x in vals]
        except (ValueError, TypeError):
            return None
        if amounts[:2] != [o["price"]] * 2 or any(v and v != o["price"] for v in amounts):
            return None
    elif o["site"] != "yahoo":
        return None
    return [PRICE_VARIANT_VERSION, keys[0], diameter, qty]


def clean_url(u):
    p = urllib.parse.urlsplit(u)
    q = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if k not in ("rafcid", "s-id", "sc_e")]
    return urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, urllib.parse.urlencode(q), ""))


def get_json(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    for i in range(4):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429 and i < 3:
                time.sleep(3 + i * 2)
                continue
            raise


# ── 楽天 ──
def rakuten_items(env, log):
    items = {}
    for q in QUERIES:
        page = 1
        while page <= MAX_PAGES:
            params = {"applicationId": env["RAKUTEN_APP_ID"], "format": "json", "formatVersion": 2, "keyword": q,
                      "hits": 30, "page": page, "imageFlag": 0}
            d = get_json(RAKUTEN_API + "?" + urllib.parse.urlencode(params),
                         {"accessKey": env["RAKUTEN_ACCESS_KEY"], "Origin": ORIGIN, "Referer": REFERER})
            for it in d.get("Items", []):
                items.setdefault(it["itemCode"], it)
            if page >= int(d.get("pageCount") or 0):
                break
            page += 1
            time.sleep(1.1)
        time.sleep(1.1)
    log(f"楽天：{len(QUERIES)}語で {len(items)} 件の出品を読んだ")
    return items


def rakuten_offer(it, at):
    # 選択肢（入数・色・穴数など）のある出品は、itemPrice が代表の選択肢の値段で、日によって別の選択肢（2セットなど）に
    # 入れ替わる。12-04 に Micro5 の約20件が一斉に約2倍と出たのはこれ。買える選択肢の最安（itemPriceMin3）で比べる（2026-12-05）
    price = int(it.get("itemPriceMin3") or it.get("itemPriceMin2") or it.get("itemPriceMin1") or it.get("itemPrice") or 0)
    pmax = int(it.get("itemPriceMax3") or it.get("itemPriceMax1") or price)
    rate = int(it.get("pointRate") or 1)
    postage = "送料込み" if int(it.get("postageFlag") or 0) == 0 else "送料別"
    return {"site": "rakuten", "shop": it.get("shopName", ""), "item_code": it["itemCode"], "item_name": it.get("itemName", ""),
            "url": clean_url(it.get("itemUrl", "")), "price": price, "price_max": max(pmax, price), "price_basis": PRICE_BASIS,
            "item_price": int(it.get("itemPrice") or 0),
            "shipping_label": postage, "shipping_jpy": 0 if postage == "送料込み" else None,
            "point_rate": rate, "points": price * rate // 100, "in_stock": int(it.get("availability") or 0) == 1,
            "review_count": int(it.get("reviewCount") or 0), "review_avg": float(it.get("reviewAverage") or 0), "fetched_at": at}


# ── Yahoo!ショッピング（YAHOO_CLIENT_ID があるときだけ） ──
def yahoo_items(env, log):
    items = {}
    for q in QUERIES:
        start = 1
        while start < 1000:   # 開始位置＋件数が1000を超えると 400 になる（2026-12-03 実測：950+50 は可・951+50 は不可）
            params = {"appid": env["YAHOO_CLIENT_ID"], "query": q, "results": min(50, 1000 - start), "start": start}
            try:
                d = get_json(YAHOO_API + "?" + urllib.parse.urlencode(params), {"User-Agent": UA})
            except urllib.error.HTTPError as e:
                log(f"Yahoo：「{q}」の {start} 件目から読めなかった（HTTP {e.code}）")
                break
            hits = d.get("hits") or []
            for it in hits:
                items.setdefault(it.get("code") or it.get("url"), it)
            total = int(d.get("totalResultsAvailable") or 0)
            start += 50
            if not hits or start > total:
                break
            time.sleep(2.0)
        time.sleep(2.0)
    log(f"Yahoo：{len(QUERIES)}語で {len(items)} 件の出品を読んだ")
    return items


def yahoo_offer(it, at):
    price = int(it.get("price") or 0)
    ship = it.get("shipping") or {}
    code = int(ship.get("code") or 0)
    label = {1: "送料別", 2: "送料無料", 3: "条件付き送料無料"}.get(code, ship.get("name") or "")
    pt = it.get("point") or {}
    rv = it.get("review") or {}
    return {"site": "yahoo", "shop": (it.get("seller") or {}).get("name", ""), "item_code": it.get("code") or "",
            "item_name": it.get("name", ""), "url": it.get("url", ""), "price": price, "price_max": price,
            "shipping_label": label, "shipping_jpy": 0 if code == 2 else None,
            "point_rate": int(pt.get("times") or 0), "points": int(pt.get("amount") or 0) + int(pt.get("bonusAmount") or 0),
            "in_stock": bool(it.get("inStock")), "review_count": int(rv.get("count") or 0),
            "review_avg": float(rv.get("rate") or 0), "fetched_at": at}


# ── 登録済みの店のページ（ring-source の購入先 URL・楽天とYahoo以外） ──
def fetch_html(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30, context=ssl.create_default_context()) as res:
        return res.read().decode(res.headers.get_content_charset() or "utf-8", errors="replace")


def parse_direct(url, html):
    if "ocnk" in url:
        m = re.search(r'id="pricech"[^>]*>(?P<a>[\d,]+)<', html) or \
            re.search(r"販売価格(?:<[^>]*>|[^0-9<]){0,120}(?P<a>[\d,]+)", html, re.S)
        sold = "売り切れ" in html or "SOLD OUT" in html.upper()
        return (int(m.group("a").replace(",", "")) if m else None), (not sold)
    return None, None


def direct_offers(src_rows, at, log):
    urls = {}
    for r in src_rows:
        for col, shopcol in [("preferred_source_url", "preferred_source_shop")] + [(f"source_url_{i}", f"source_shop_{i}") for i in (1, 2, 3)]:
            u = (r.get(col) or "").strip()
            if u and "rakuten.co.jp" not in u and "yahoo" not in u:
                urls.setdefault(u, {"shop": r.get(shopcol, ""), "keys": set()})["keys"].add(row_key(r))
    out = []
    for u, info in urls.items():
        o = {"site": "direct", "shop": info["shop"], "item_code": u, "item_name": "", "url": u, "price": None, "price_max": None,
             "shipping_label": "", "shipping_jpy": None, "point_rate": 0, "points": 0, "in_stock": None,
             "review_count": 0, "review_avg": 0, "fetched_at": at, "keys": sorted(info["keys"]), "status": ""}
        if "aliexpress" in u:
            o["status"] = "AliExpress は画面がJSで作られるため自動では読めない（購入記録で管理）"
        else:
            try:
                price, stock = parse_direct(u, fetch_html(u))
                o.update(price=price, price_max=price, in_stock=stock, status="" if price else "値段を読めなかった")
            except Exception as e:  # noqa: BLE001
                o["status"] = f"読めなかった（{type(e).__name__}）"
            time.sleep(1.0)
        out.append(o)
    log(f"登録済みの店のページ：{len(out)} 件")
    return out


# ── 前回との比較 ──
def offer_id(o):
    return f'{o["site"]}:{o["item_code"]}'


def diff(prev, cur, at):
    pmap = {offer_id(o): o for o in prev}
    changes = []
    for o in cur:
        p = pmap.get(offer_id(o))
        if not p:
            continue
        for field, label in (("price", "値段"), ("shipping_label", "送料"), ("in_stock", "在庫")):
            a, b = p.get(field), o.get(field)
            if a is None or b is None or a == b:
                continue
            if field == "price" and (not exact_variant_is_current(o)
                                      or not exact_variant_is_current(p)
                                      or p.get("price_variant") != o.get("price_variant")
                                      or p.get("price_basis") != o.get("price_basis")):
                continue   # 同じ出品・型・内径・色・入数と確認できない価格は、候補の表示にとどめる
            changes.append({"at": at, "site": o["site"], "shop": o["shop"], "item_code": o["item_code"], "url": o["url"],
                            "item_name": o["item_name"], "keys": o.get("keys", []), "field": field, "label": label,
                            "before": a, "after": b,
                            **({"price_variant": o["price_variant"], "price_basis": o.get("price_basis")}
                               if field == "price" else {})})
    return changes


def fmt_val(field, v):
    if field == "price":
        return f"{v:,}円"
    if field == "in_stock":
        return "在庫あり" if v else "在庫なし"
    return str(v)


def exact_variant_is_current(o):
    v = o.get("price_variant") or []
    return len(v) == 4 and v[0] == PRICE_VARIANT_VERSION and o.get("keys") == [v[1]]


def still_true(c, cur):
    """前の回の変化が、今もそのとおりか（今の候補にあり、今の値が変化の後の値のまま）。
    リングに当てはまらなくなった出品（スマホケースなど）や、選択肢の入れ替わりで戻った値段の赤印を消す（2026-12-05）"""
    o = cur.get(f'{c.get("site")}:{c.get("item_code")}')
    if not o:
        return False
    if c.get("field") == "price" and (not exact_variant_is_current(o)
                                      or c.get("price_variant") != o.get("price_variant")
                                      or c.get("keys") != o.get("keys")
                                      or c.get("price_basis") != o.get("price_basis")):
        return False   # 旧ルールの値変わり印や、同じ仕様と確認できなくなった印は残さない
    return o.get(c.get("field")) == c.get("after")


def build_payload(offers, prev_payload, changes, at, run_id, counts):
    cur = {offer_id(o): o for o in offers}
    old = [c for c in (prev_payload or {}).get("changes", [])
           if c.get("at", "") >= (now() - timedelta(days=KEEP_CHANGES_DAYS)).strftime("%Y-%m-%d") and still_true(c, cur)]
    runs = ((prev_payload or {}).get("runs", []) + [{"at": at, "run_id": run_id, **counts, "changes": len(changes)}])[-60:]
    return {"_note": "リングの仕入れ先の候補（楽天・Yahoo・登録済みの店）。tools/ring_watch.py が毎日書き直す。仕入れ値なので暗号化して置く",
            "updated_at": at, "run_id": run_id, "offers": offers, "changes": old + changes, "runs": runs}


def send_mail(env, changes, stock_by_key, log):
    addr = env.get("GMAIL_ADDRESS") or env.get("GMAIL_USER")
    pw = env.get("GMAIL_APP_PASSWORD")
    if not addr or not pw:
        log("メールの鍵が .env に無いので送らない")
        return False
    lines = [f"リングの仕入れ先で {len(changes)} 件の変化がありました（{now():%Y-%m-%d %H:%M} の巡回）。", ""]
    for c in changes:
        rings = []
        for k in c["keys"][:6]:
            r = stock_by_key.get(k)
            rings.append(f'{r["planner_type"]} {r["series_label"]} {r["size_label"]} {r["color_label"]}' if r else k)
        lines += [f'■ {"／".join(rings) or "（リング未特定）"}',
                  f'  {c["label"]}：{fmt_val(c["field"], c["before"])} → {fmt_val(c["field"], c["after"])}',
                  f'  {c["shop"]}（{ {"rakuten": "楽天", "yahoo": "Yahoo", "direct": "店のページ"}.get(c["site"], c["site"]) }）',
                  f'  {c["item_name"][:70]}', f'  {c["url"]}', ""]
    lines += ["管理画面のリング在庫に「値変わり」の赤印を付けています：", ADMIN_URL + "#ringMatrix"]
    msg = MIMEText("\n".join(lines), "plain", "utf-8")
    msg["Subject"] = f"【リング仕入れ先】値段・送料・在庫の変化 {len(changes)}件"
    msg["From"] = addr
    msg["To"] = addr
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context()) as s:
        s.login(addr, pw)
        s.send_message(msg)
    log(f"メールを送った（{len(changes)}件）")
    return True


def git(*args, check=True):
    env = {"GIT_TERMINAL_PROMPT": "0", **__import__("os").environ}
    r = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, encoding="utf-8", env=env, timeout=180)
    if check and r.returncode:
        raise RuntimeError(f"git {' '.join(args)} 失敗: {r.stderr.strip()[:300]}")
    return r


def main(argv):
    sys.stdout.reconfigure(encoding="utf-8")
    logs = []

    def log(s):
        line = f"[{now():%H:%M:%S}] {s}"
        logs.append(line)
        print(line, flush=True)

    env = load_env()
    pw = C.admin_pass()
    at = now().strftime("%Y-%m-%d %H:%M")
    run_id = now().strftime("%Y%m%d-%H%M%S")
    stock = read_stock()
    stock_by_key = {row_key(r): r for r in stock}
    src_text = C.read_plain(SOURCE_ENC, pw, "") or ""
    src_rows = list(csv.DictReader(io.StringIO(src_text.lstrip("﻿")))) if src_text else []

    offers, counts = [], {}
    sites = [("rakuten", rakuten_items, rakuten_offer)]
    if env.get("YAHOO_CLIENT_ID"):
        sites.append(("yahoo", yahoo_items, yahoo_offer))
    else:
        log("Yahoo：YAHOO_CLIENT_ID が .env に無いので飛ばす")
    for site, fetch, conv in sites:
        try:
            items = fetch(env, log)
        except Exception as e:  # noqa: BLE001
            log(f"{site}：読めなかった（{type(e).__name__}: {str(e)[:120]}）")
            counts[site + "_error"] = 1
            continue
        n = 0
        for it in items.values():
            o = conv(it, at)
            caption = "\n".join(it.get(k) or "" for k in ("itemCaption", "description", "headLine"))
            cls = classify(o["item_name"], caption)
            if not cls:
                continue
            keys = match_keys(cls, stock)
            if not keys:
                continue
            q, qnote = unit_qty(o["item_name"])
            if o["price"] / q > MAX_UNIT_PRICE:   # 手帳そのもの（リング付きの革の手帳）を除く
                continue
            o.update(keys=keys, match=cls, unit_qty=q, unit_price=round(o["price"] / q) if q else o["price"], qty_note=qnote)
            variant = exact_price_variant(o, it, caption, q, keys)
            if variant:
                o["price_variant"] = variant
            offers.append(o)
            n += 1
        counts[site] = n
        log(f"{site}：リングに当てはまった出品 {n} 件")
    try:
        d = direct_offers(src_rows, at, log)
        offers += d
        counts["direct"] = len(d)
    except Exception as e:  # noqa: BLE001
        log(f"登録済みの店のページ：失敗（{type(e).__name__}）")

    prev_payload = json.loads(C.read_plain(OFFERS_ENC, pw, "null") or "null")
    changes = diff((prev_payload or {}).get("offers", []), offers, at)
    # どれかのサイトが読めなかった回は、そのサイトの前回分を残す（候補が消えたように見せない）
    for site in ("rakuten", "yahoo"):
        if counts.get(site + "_error") and prev_payload:
            offers += [o for o in prev_payload.get("offers", []) if o.get("site") == site]
    log(f"変化：{len(changes)} 件")
    for c in changes:
        log(f'  {c["shop"]} {c["label"]} {fmt_val(c["field"], c["before"])} → {fmt_val(c["field"], c["after"])} {c["item_name"][:40]}')

    if "--dry" in argv:
        log("--dry：書き込みとメールはしない")
        return 0
    C.write_enc(OFFERS_ENC, json.dumps(build_payload(offers, prev_payload, changes, at, run_id, counts), ensure_ascii=False), pw)
    log(f"書いた：{OFFERS_REL}（候補 {len(offers)} 件）")

    if "--push" in argv:
        hm = now().hour * 60 + now().minute
        if hm >= 22 * 60 + 30 or hm < 60:
            log("22:30〜翌1:00 は ns-factory に push しない（履歴の書き換えの時間帯）。書いたファイルは次の回に push する")
        else:
            data = OFFERS_ENC.read_bytes()
            # 同じ回に ring_purchases_mail.py（購入記録）・ring_source_fill.py（購入先）が書き換えていれば、一緒に push する（2026-12-03）
            extra = {rel: (ROOT / rel).read_bytes() for rel in ("order_estimate/ring-purchases.enc.json", "order_estimate/ring-source.enc.json")
                     if git("diff", "--quiet", "HEAD", "--", rel, check=False).returncode}
            msg = f"auto: リング仕入れ先の巡回 {run_id}（変化{len(changes)}件・暗号化） [{PRICE_VARIANT_VERSION}]"
            for i in range(3):
                # 毎回 origin/main の上に、生成したファイル1つだけのコミットを作り直して push する（旧履歴を積み直さない）
                git("fetch", "-q", "origin")
                git("reset", "-q", "--hard", "origin/main")
                OFFERS_ENC.write_bytes(data)
                git("add", OFFERS_REL)
                for rel, b in extra.items():
                    (ROOT / rel).write_bytes(b)
                    git("add", rel)
                if not git("diff", "--cached", "--quiet", check=False).returncode:
                    log("変更なし（push しない）")
                    break
                git("-c", "user.name=ring-watch", "-c", "user.email=ring-watch@users.noreply.github.com", "commit", "-q", "-m", msg)
                if git("push", "-q", "origin", "HEAD:main", check=False).returncode == 0:
                    log("push した")
                    break
                time.sleep(5)
            else:
                log("push できなかった")
    if changes and "--no-mail" not in argv:
        try:
            send_mail(env, changes, stock_by_key, log)
        except Exception as e:  # noqa: BLE001
            log(f"メール失敗（{type(e).__name__}: {str(e)[:120]}）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
