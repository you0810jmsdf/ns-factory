"""Tests for exact ring-price alerts. Run: python -m unittest discover -s tools -p test_ring_watch.py."""
import io
import json
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from unittest.mock import patch

import ring_watch as r

STAMP = "2026-12-06 09:14"
ROW = {"planner_type": "Mini6", "ring_id": "normal30", "size_mm": "30",
       "color_id": "silver", "series": "normal"}
KEY = r.row_key(ROW)
TITLE = "Mini6 リング金具 6穴 内径30mm シルバー 1本"


def item(price, name=TITLE, **extra):
    return {"itemCode": "shop:ring", "itemName": name, "itemPrice": price,
            "itemPriceMin3": price, "itemPriceMax3": price, "availability": 1, **extra}


def offer(raw):
    o = r.rakuten_offer(raw, STAMP)
    cls = r.classify(o["item_name"], raw.get("itemCaption", ""))
    o["keys"] = r.match_keys(cls, [ROW]) if cls else []
    variant = r.exact_price_variant(o, raw, raw.get("itemCaption", ""), 1, o["keys"])
    if variant:
        o["price_variant"] = variant
    return o


class RingWatchTests(unittest.TestCase):
    def test_does_not_extract_suffix_digits_of_length(self):
        self.assertEqual(r.text_sizes("130mm 180mm 225mm 125.5mm"), set())
        self.assertEqual(r.text_sizes("全長130mm リング内径３０ｍｍ"), {30})

    def test_finished_albums_and_phone_case_are_not_parts(self):
        for color in ("ベージュ", "ピンク"):
            self.assertIsNone(r.classify(
                f"シール帳・バインダーセット {color} わたしのシールブック",
                "バイブルサイズの台紙とリング金具付き"))
        self.assertIsNone(r.classify("Pixel スマホケース ポケット", "リング金具 10mm 黒"))
        self.assertIsNotNone(r.classify(TITLE + " シール帳用", ""))

    def test_multi_format_mymama_length_is_not_inner_diameter(self):
        title = "A7 A6 A5 バインダー 金具 6穴 全6色 手帳 130mm 180mm 225mm シール帳"
        self.assertIsNone(r.classify(title, ""))
        self.assertNotIn("price_variant", offer(item(218, title)))

    def test_only_same_identified_variant_changes_price(self):
        previous, current = offer(item(500)), offer(item(420))
        changes = r.diff([previous], [current], STAMP)
        self.assertEqual([(x["keys"], x["before"], x["after"]) for x in changes],
                         [([KEY], 500, 420)])
        self.assertEqual(r.diff([previous], [dict(current, item_code="shop:another")], STAMP), [])
        self.assertEqual(r.diff([previous], [dict(current, price_variant=[r.PRICE_VARIANT_VERSION, KEY, 30, 2])], STAMP), [])
        self.assertEqual(r.diff([offer(item(500, TITLE.replace("内径", "")))], [current], STAMP), [])

    def test_one_matching_inventory_row_does_not_prove_single_variant(self):
        for raw in (item(420, TITLE.replace("シルバー", "")),
                    item(420, TITLE + " ブラック"),
                    item(420, TITLE + " A6"),
                    item(420, TITLE + " 内径25mm"),
                    item(420, itemCaption="付属品の案内。カラーを選べます"),
                    item(420, itemCaption="1本 / 2本"),
                    item(420, itemCaption="別サイズ：A5"),
                    dict(item(420), itemPriceMax3=680),
                    dict(item(420), itemPriceMax1=680),
                    dict(item(420), itemPriceMax3=None)):
            with self.subTest(raw=raw):
                current = offer(raw)
                self.assertNotIn("price_variant", current)
                self.assertEqual(r.diff([offer(item(500))], [current], STAMP), [])

    def test_yahoo_multiple_choices_are_not_prices_for_one_ring(self):
        raw = {"code": "shop_ring", "name": TITLE, "price": 420}
        o = r.yahoo_offer(raw, STAMP)
        self.assertIsNotNone(r.exact_price_variant(o, raw, "", 1, [KEY]))
        self.assertIsNone(r.exact_price_variant(o, raw, "全10色", 1, [KEY]))
        direct = dict(o, site="direct")
        self.assertIsNone(r.exact_price_variant(direct, raw, "", 1, [KEY]))

    def test_old_marks_expire_but_shipping_and_stock_still_alert(self):
        p, c = offer(item(500)), offer(item(420))
        [change] = r.diff([p], [c], STAMP)
        legacy = {k: v for k, v in change.items() if k != "price_variant"}
        current_map = {r.offer_id(c): c}
        self.assertTrue(r.still_true(change, current_map))
        self.assertFalse(r.still_true(legacy, current_map))
        self.assertFalse(r.still_true(change, {r.offer_id(c): dict(c, price_variant=None)}))
        pending = dict(c, price_variant=None, in_stock=False, shipping_label="送料無料")
        self.assertEqual({x["field"] for x in r.diff([p], [pending], STAMP)}, {"in_stock", "shipping_label"})

    def test_scheduled_entry_point_builds_payload_without_real_network_or_mail(self):
        previous = offer(item(500))
        legacy = {"at": STAMP, "site": "rakuten", "item_code": "shop:ring",
                  "field": "price", "after": 420, "keys": [KEY], "price_basis": "min"}
        payload = json.dumps({"offers": [previous], "changes": [legacy]})
        with redirect_stdout(io.TextIOWrapper(io.BytesIO(), encoding="utf-8")), \
             patch.object(r, "now", return_value=datetime(2026, 12, 6, 9, 14)), \
             patch.object(r, "load_env", return_value={}), patch.object(r, "read_stock", return_value=[ROW]), \
             patch.object(r.C, "admin_pass", return_value="fixture"), \
             patch.object(r.C, "read_plain", side_effect=["", payload]), \
             patch.object(r, "rakuten_items", return_value={"ring": item(420)}), \
             patch.object(r, "direct_offers", return_value=[]), patch.object(r, "send_mail") as mail, \
             patch.object(r.C, "write_enc") as write:
            self.assertEqual(r.main(["--no-mail"]), 0)
            mail.assert_not_called()
        new_payload = json.loads(write.call_args.args[1])
        self.assertEqual([c.get("price_variant") for c in new_payload["changes"]],
                         [[r.PRICE_VARIANT_VERSION, KEY, 30, 1]])
