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


def main(argv):
    mails = json.loads(pathlib.Path(argv[0]).read_text(encoding="utf-8"))
    hist = json.loads(pathlib.Path(argv[1]).read_text(encoding="utf-8")) if len(argv) > 1 else None
    stock = stock_rows()
    hist_by_order = {}
    for h in hist or []:
        hist_by_order.setdefault(str(h["order_no"]), []).append(h)
    recs, used = [], set()
    for m in mails:
        if m.get("is_ring") is False:
            continue
        o = str(m["order_no"])
        r = {k: m.get(k) for k in ["order_no", *FIELDS, "order_url", "status", "is_ring"]}
        r["order_url"] = r["order_url"] or f"https://www.aliexpress.com/p/order/detail.html?orderId={o}"
        r["source"] = "gmail"
        hs = hist_by_order.get(o)
        if hist is None:
            r["history_check"] = "未照合"
        elif not hs:
            r["history_check"] = "メールにだけある"
        else:
            # 同じ注文のうち SKU が近いもの（無ければ1件目）と合わせる
            h = next((x for x in hs if norm_sku(x.get("sku")) and norm_sku(x.get("sku")) == norm_sku(m.get("sku"))), None) \
                or next((x for x in hs if id(x) not in used), hs[0])
            used.add(id(h))
            r["history_check"] = "一致"
            for k in FIELDS:
                if r.get(k) in (None, "") and h.get(k) not in (None, ""):
                    r[k] = h[k]
            r["source"] = "gmail+history"
            if h.get("ring_guess") and not (m.get("ring_guess") or {}).get("planner"):
                m["ring_guess"] = h["ring_guess"]
        r["ring_guess"] = m.get("ring_guess")
        r["keys"] = keys_for(m.get("ring_guess"), stock)
        recs.append(r)
    for o, hs in hist_by_order.items():
        for h in hs:
            if id(h) in used or any(str(x["order_no"]) == o for x in mails):
                continue
            if h.get("is_ring") is False:
                continue
            r = {k: h.get(k) for k in ["order_no", *FIELDS, "status", "is_ring"]}
            r.update(order_url=f"https://www.aliexpress.com/p/order/detail.html?orderId={o}", source="history",
                     history_check="履歴にだけある", ring_guess=h.get("ring_guess"), keys=keys_for(h.get("ring_guess"), stock))
            recs.append(r)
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
