"""購入先が空の行に、購入記録で一番新しい店を入れる（2026-12-03 事業主決定A）。

  py tools/ring_source_fill.py [--dry]

- 対象：ring-source.enc.json で preferred_source_shop と preferred_source_url がどちらも空の行（行が無ければ足す）
- 入れるもの：店名・店のURL（楽天・Yahoo は店のトップ、AliExpress は商品ページ）・1個の値段・送料（1品だけの注文のときだけ）・注文日
- 登録済みの行は書き換えない。店名が分からない注文（AliExpress の古い通知など）は使わない。取消の注文も使わない
- 変化があるときだけ書く（毎朝の巡回で流す。push は ring_watch.py --push が一緒に行う）
"""
import csv
import io
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import nsf_crypt as C  # noqa: E402

SRC = C.ROOT / "order_estimate" / "ring-source.enc.json"
PUR = C.ROOT / "order_estimate" / "ring-purchases.enc.json"
MARKET = {"rakuten": "楽天", "yahoo": "Yahoo"}


def shop_url(p):
    code = p.get("shop_code") or ""
    if p.get("market") == "rakuten" and code:
        return f"https://www.rakuten.co.jp/{code}/"
    if p.get("market") == "yahoo" and code:
        return f"https://store.shopping.yahoo.co.jp/{code}/"
    return p.get("item_url") or ""


def unit_price(p):
    v = p.get("unit_price_jpy")
    if v in (None, ""):
        return ""
    m = re.search(r"本数\s*[:：]\s*(\d+)\s*本", p.get("sku") or "")   # 10本入りを1個で買った注文など
    n = int(m.group(1)) if m else 1
    return str(round(int(v) / n)) if n > 1 else str(int(v))


def main(argv):
    pw = C.admin_pass()
    text = C.read_plain(SRC, pw)
    rows = list(csv.DictReader(io.StringIO(text.lstrip("﻿"))))
    cols = list(rows[0].keys())
    by_key = {"|".join([r["planner_type"], r["ring_id"], r["color_id"]]): r for r in rows}
    latest = {}
    for p in json.loads(C.read_plain(PUR, pw)).get("records", []):
        if not (p.get("shop") or "").strip() or p.get("status") == "取消" or p.get("unit_price_jpy") in (None, ""):
            continue
        for k in p.get("keys") or []:
            if k not in latest or str(p.get("order_date") or "") > str(latest[k].get("order_date") or ""):
                latest[k] = p
    filled = []
    # 候補欄（source_shop_1〜3）にだけ店がある行は、その登録済みの店を購入先に写す（購入記録より登録を優先する）
    for k, r in by_key.items():
        if (r.get("preferred_source_shop") or "").strip() or (r.get("preferred_source_url") or "").strip():
            continue
        for i in (1, 2, 3):
            if (r.get(f"source_shop_{i}") or "").strip() or (r.get(f"source_url_{i}") or "").strip():
                r.update(preferred_source_shop=r.get(f"source_shop_{i}", ""), preferred_source_url=r.get(f"source_url_{i}", ""),
                         preferred_source_price_jpy=r.get(f"source_price_{i}_jpy", ""),
                         preferred_source_shipping_jpy=r.get(f"source_shipping_{i}_jpy", ""),
                         preferred_last_checked=r.get(f"source_checked_{i}", ""))
                filled.append((k, "候補欄から", r["preferred_source_shop"], r["preferred_source_price_jpy"], ""))
                break
    for k, p in sorted(latest.items()):
        r = by_key.get(k)
        if r is None:
            planner, ring_id, color = k.split("|")
            r = {c: "" for c in cols}
            r.update(planner_type=planner, ring_id=ring_id, color_id=color)
            rows.append(r)
            by_key[k] = r
        if (r.get("preferred_source_shop") or "").strip() or (r.get("preferred_source_url") or "").strip():
            continue
        shop = (MARKET.get(p.get("market")) or "AliExpress") + " / " + p["shop"].strip()
        url, price, day = shop_url(p), unit_price(p), str(p.get("order_date") or "")
        ship = "" if p.get("shipping_jpy") is None or p.get("shipping_note") else str(p["shipping_jpy"])
        r.update(preferred_source_shop=shop, preferred_source_url=url, preferred_source_price_jpy=price,
                 preferred_source_shipping_jpy=ship, preferred_last_checked=day)
        if not (r.get("source_shop_1") or "").strip() and not (r.get("source_url_1") or "").strip():
            r.update(source_shop_1=shop, source_url_1=url, source_price_1_jpy=price, source_shipping_1_jpy=ship, source_checked_1=day)
        note = f"購入記録から自動登録（{day}の注文）"
        r["note"] = (r.get("note") + " ／ " if (r.get("note") or "").strip() else "") + note
        filled.append((k, shop, price, ship, day))
    for f in filled:
        print("登録", *f)
    if not filled:
        print("購入先の自動登録：なし")
        return 0
    if "--dry" in argv:
        return 0
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=cols, lineterminator="\r\n")
    w.writeheader()
    w.writerows(rows)
    C.write_enc(SRC, "﻿" + out.getvalue(), pw)
    print("書いた", SRC.name, "登録", len(filled), "行")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
