"""AliExpress のリング購入記録を order_estimate/ring-purchases.enc.json（暗号化）に書く（2026-12-03）。

  py tools/ring_purchases_build.py <メール由来.json> [<注文履歴ページ由来.json>]

- メール由来：Gmail の AliExpress 通知から1商品（SKU）1件で拾ったもの（order_no・order_date・shop・item_name・sku・qty・
  unit_price_jpy・shipping_jpy・order_total_jpy・order_url・item_url・is_ring・ring_guess{planner,size_mm,color}）
- 注文履歴ページ由来：AliExpress の注文履歴（ログイン後のページ）から拾ったもの（order_no・order_date・shop・item_name・sku・qty・
  unit_price_jpy・order_total_jpy・item_url・status）
- 照合（history_check）：一致／メールにだけある／履歴にだけある。履歴の値があれば、メールで空だった項目を履歴の値で埋める
- 行の見分け（keys）は ring-price-stock.csv の planner_type|ring_id|color_id。型・内径・色が分かるものだけ付ける
"""
import csv
import io
import json
import sys
from datetime import datetime, timedelta, timezone

import pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import nsf_crypt as C  # noqa: E402

ROOT = C.ROOT
OUT = ROOT / "order_estimate" / "ring-purchases.enc.json"
FIELDS = ["order_date", "shop", "item_name", "sku", "qty", "unit_price_jpy", "shipping_jpy", "order_total_jpy", "item_url"]


def stock_rows():
    return list(csv.DictReader(io.StringIO((ROOT / "order_estimate" / "ring-price-stock.csv").read_text(encoding="utf-8-sig"))))


def keys_for(g, stock):
    if not g or not g.get("planner") or not g.get("size_mm"):
        return []
    colors = [g["color"]] if g.get("color") else []
    out = []
    for r in stock:
        try:
            size = float(r["size_mm"])
        except ValueError:
            continue
        if r["planner_type"] == g["planner"] and size == float(g["size_mm"]) and r["series"] == g.get("series", "normal") \
                and (not colors or r["color_id"] in colors):
            out.append("|".join([r["planner_type"], r["ring_id"], r["color_id"]]))
    return out


def norm_sku(s):
    return "".join(str(s or "").lower().split())


HISTORY_SINCE_DAYS = 730   # AliExpress の注文履歴ページで選べるのは「過去2年」まで


def finish_shipping(recs):
    """送料が空のとき、注文の合計−（単価×数量の合計）で概算する（クーポン・値引きで前後する）。"""
    by = {}
    for r in recs:
        by.setdefault(r["order_no"], []).append(r)
    for o, rs in by.items():
        tot = next((r.get("order_total_jpy") for r in rs if r.get("order_total_jpy")), None)
        if tot is None or any(r.get("shipping_jpy") is not None for r in rs):
            continue
        if any(r.get("unit_price_jpy") is None or r.get("qty") is None for r in rs):
            continue
        sub = sum(int(r["unit_price_jpy"]) * int(r["qty"]) for r in rs)
        rs[0]["shipping_jpy"] = max(0, int(tot) - sub)
        rs[0]["shipping_note"] = "注文合計−商品小計の差額（クーポン・値引き込みの概算）" + ("・注文全体の分" if len(rs) > 1 else "")


def main(argv):
    mails = json.loads(pathlib.Path(argv[0]).read_text(encoding="utf-8"))
    hist = json.loads(pathlib.Path(argv[1]).read_text(encoding="utf-8")) if len(argv) > 1 else None
    stock = stock_rows()
    since = (datetime.now(timezone(timedelta(hours=9))) - timedelta(days=HISTORY_SINCE_DAYS)).strftime("%Y-%m-%d")
    M, H = {}, {}
    for m in mails:
        M.setdefault(str(m["order_no"]), []).append(m)
    for h in hist or []:
        H.setdefault(str(h["order_no"]), []).append(h)
    recs = []
    for o in sorted(set(M) | set(H)):
        ms = [m for m in M.get(o, []) if m.get("is_ring") is not False]
        hs = H.get(o, [])
        if hs and all(h.get("is_ring") is False for h in hs):
            continue   # 注文履歴で見るとリングではない注文
        hs = [h for h in hs if h.get("is_ring") is not False]
        if hist is not None and hs:
            free = list(ms)
            for h in hs:
                m = next((x for x in free if norm_sku(x.get("sku")) and norm_sku(x.get("sku")) == norm_sku(h.get("sku"))), None)                     or (free[0] if free else None)
                if m in free:
                    free.remove(m)
                r = {k: h.get(k) for k in ["order_no", *FIELDS, "status", "is_ring"]}
                for k in FIELDS:   # 履歴に無い値（送料など）はメールの値で埋める
                    if r.get(k) in (None, "") and m and m.get(k) not in (None, ""):
                        r[k] = m[k]
                r.update(order_url=f"https://www.aliexpress.com/p/order/detail.html?orderId={o}",
                         source="gmail+history" if m or M.get(o) else "history",
                         history_check="一致" if M.get(o) else "履歴にだけある",
                         ring_guess=h.get("ring_guess") or (m or {}).get("ring_guess"))
                r["keys"] = keys_for(r["ring_guess"], stock)
                recs.append(r)
            continue
        if not ms:
            continue
        for m in ms:
            r = {k: m.get(k) for k in ["order_no", *FIELDS, "status", "is_ring"]}
            r.update(order_url=f"https://www.aliexpress.com/p/order/detail.html?orderId={o}", source="gmail", ring_guess=m.get("ring_guess"))
            if hist is None:
                r["history_check"] = "未照合"
            else:
                old = not r.get("order_date") or r["order_date"] < since
                r["history_check"] = "メールにだけある" + ("（履歴ページは過去2年分だけ）" if old else "")
            r["keys"] = keys_for(r["ring_guess"], stock)
            recs.append(r)
    finish_shipping(recs)
    if OUT.exists():   # 楽天・Yahoo の分（ring_purchases_mail.py が書く）は残す
        old = json.loads(C.read_plain(OUT, C.admin_pass()))
        recs += [r for r in old.get("records", []) if r.get("source") in ("rakuten", "yahoo")]
    recs.sort(key=lambda r: (str(r.get("order_date") or ""), str(r["order_no"])))
    at = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
    payload = {"_note": "AliExpress のリング購入記録（Gmail の通知と注文履歴ページを照合）。仕入れ値なので暗号化して置く。tools/ring_purchases_build.py",
               "updated_at": at, "records": recs}
    C.write_enc(OUT, json.dumps(payload, ensure_ascii=False), C.admin_pass())
    from collections import Counter
    print("書いた", OUT.name, len(recs), "件", dict(Counter(r["history_check"] for r in recs)),
          "行に結び付いた", sum(1 for r in recs if r["keys"]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
