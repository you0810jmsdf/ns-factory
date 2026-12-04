# -*- coding: utf-8 -*-
"""
作品と材料の結び付け（order_estimate/work-materials.json）を作る。材料の棚（material-shelf.html）が読む。

使い方（リポジトリの直下で）:
  py tools/build_work_materials.py            書き出す
  py tools/build_work_materials.py --dry-run  件数だけ表示する（書かない）
  py tools/build_work_materials.py --report 出力.csv   結べなかった・色まで決まらなかった作品の一覧も書く

出どころは2つ:
  1. 在庫引当の履歴（register.html が残す「Stock allocation for <作品ID> …」のコミット）
     → その作品で減らした革・リング・糸の行。src は "alloc"
  2. 作品の material・color の文字と、leather-stock.csv の名前の照合。src は "name"
     色まで1件に決まれば id を入れる。系統だけ分かるときは id を空にして series だけ入れる
⛔ 棚の画面で手で結んだ行（src が "manual"）がある作品は、作り直しても触らない。
⛔ 在庫CSVは読むだけ。書き換えない。
"""
import csv
import io
import json
import pathlib
import re
import subprocess
import sys
import unicodedata

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parents[1]
# 原価の記録なので、管理者の合言葉で暗号化して置く（tools/nsf_crypt.py・2026-12-02 事業主決定A）
OUT = ROOT / "order_estimate" / "work-materials.enc.json"
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import nsf_crypt  # noqa: E402

# 作品の material（日本語）→ 在庫表の革の系統（名前の先頭）
SERIES = {
    "マリアーノ": "MARIANO", "マルゴ": "MARGOT", "マルゴー": "MARGOT", "マルゴフォグ": "MARGOT FOG",
    "リネアヴァスカボックス": "LINEA VASCA Box", "リネアヴァスカリスシオ": "LINEA VASCA Liscio",
    "アラスカ": "ALASKA", "ホースバット": "ホースバット", "クラスト": "CRUST", "アマゾニア": "AMAZZONIA",
    "テキサス": "TEXAS", "国産ヌメ": "生成りヌメ革", "国産ヌメタンロー": "生成りヌメ革",
}
# 色の書き方のゆれ（作品側 → 在庫側）
COLORS = {"トポ": "トッポ", "アビオ": "アヴィオ", "アッローロ": "アローロ", "ネイビーブルー": "ネイビー"}
COLORS_BY_SERIES = {"MARGOT FOG": {"ナチュラル": "ナチュラーレ", "ターコイズ": "トルケーゼ"}}


def norm(s):
    s = unicodedata.normalize("NFKC", str(s or ""))
    s = re.sub(r"[(（].*?[)）]", "", s)          # 「ネロ（黒）」→「ネロ」
    return re.sub(r"[\s・\-_/]", "", s)


def read_csv(path):
    return list(csv.DictReader(io.StringIO((ROOT / path).read_text(encoding="utf-8-sig"))))


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT)] + list(args), capture_output=True).stdout.decode("utf-8", "replace")


def ring_key(cells):
    # ring-price-stock.csv の行の見分け：手帳の型・リング・色（列 0・1・7）
    return "|".join([cells[0].lstrip("﻿"), cells[1], cells[7]]) if len(cells) > 7 else ""


def from_allocations():
    """在庫引当のコミットから 作品ID → [(種類, 行のID)] を取り出す。"""
    out = {}
    log = git("log", "--format=%H\t%s", "--grep=Stock allocation for")
    for line in log.splitlines():
        sha, _, subject = line.partition("\t")
        m = re.search(r"Stock allocation for (NF\d{4}_\d+)", subject)
        if not m:
            continue
        wid = m.group(1)
        diff = git("show", sha, "--format=", "-U0", "--", "order_estimate/leather-stock.csv",
                   "order_estimate/ring-price-stock.csv", "order_estimate/stitch-thread-stock.csv")
        kind = None
        for dl in diff.splitlines():
            if dl.startswith("+++ "):
                kind = ("leather" if "leather-stock" in dl else "ring" if "ring-price-stock" in dl
                        else "thread" if "stitch-thread-stock" in dl else None)
                continue
            if not kind or not dl.startswith("+") or dl.startswith("+++"):
                continue
            cells = next(csv.reader([dl[1:]]), [])
            if not cells:
                continue
            key = ring_key(cells) if kind == "ring" else cells[0].lstrip("﻿").strip()
            if key and key not in ("id", "thread_id") and not key.startswith("planner_type"):
                out.setdefault(wid, [])
                if (kind, key) not in out[wid]:
                    out[wid].append((kind, key))
    return out


def main():
    dry = "--dry-run" in sys.argv
    report = sys.argv[sys.argv.index("--report") + 1] if "--report" in sys.argv else ""
    works = json.loads((ROOT / "works-data.json").read_text(encoding="utf-8"))
    leathers = read_csv("order_estimate/leather-stock.csv")
    leather_ids = {r["id"] for r in leathers}
    rings = {"|".join([r["planner_type"], r["ring_id"], r["color_id"]]) for r in read_csv("order_estimate/ring-price-stock.csv")}
    threads = {r["thread_id"] for r in read_csv("order_estimate/stitch-thread-stock.csv")}
    valid = {"leather": leather_ids, "ring": rings, "thread": threads}

    # 系統 → {色: id}
    by_series = {}
    for r in leathers:
        parts = r["name"].rsplit(" ", 1)
        series, color = (parts[0], parts[1]) if len(parts) == 2 else (r["name"], "")
        by_series.setdefault(series, {})[norm(color)] = r["id"]

    old = {}
    pw = nsf_crypt.admin_pass()
    if OUT.exists():
        old = json.loads(nsf_crypt.read_plain(OUT, pw)).get("links", {})
    alloc = from_allocations()

    links, rows, count = {}, [], {"alloc": 0, "name_id": 0, "name_series": 0, "none": 0, "manual_kept": 0, "blank": 0}
    for w in works:
        wid = w["id"]
        if any(x.get("src") == "manual" or x.get("q") for x in old.get(wid, [])):   # 手で結んだ・使用量を入れた作品は触らない
            links[wid] = old[wid]
            count["manual_kept"] += 1
            continue
        items = [{"t": k, "id": i, "src": "alloc"} for k, i in alloc.get(wid, []) if i in valid[k]]
        if items:
            count["alloc"] += 1
        mat, col = w.get("material", ""), w.get("color", "")
        if not any(x["t"] == "leather" for x in items):
            series = SERIES.get(norm(mat))
            if not mat:
                count["blank"] += 1
            elif not series:
                count["none"] += 1
                rows.append([wid, w.get("name", ""), mat, col, "革の系統が在庫表に無い"])
            else:
                c = norm(col)
                c = COLORS_BY_SERIES.get(series, {}).get(c, COLORS.get(c, c))
                lid = by_series.get(series, {}).get(c)
                if lid:
                    items.append({"t": "leather", "id": lid, "src": "name"})
                    count["name_id"] += 1
                else:
                    items.append({"t": "leather", "id": "", "series": series, "src": "name"})
                    count["name_series"] += 1
                    rows.append([wid, w.get("name", ""), mat, col, "系統まで（色・厚みが決まらない）: " + series])
        # 作品登録で実際に引いた残量％（pct）は作り直しても残す（材料の棚で二重に引かないため・2026-12-04）
        old_pct = {(x.get("t"), x.get("id")): x["pct"] for x in old.get(wid, []) if x.get("pct")}
        for x in items:
            if (x["t"], x.get("id")) in old_pct:
                x["pct"] = old_pct[(x["t"], x.get("id"))]
        if items:
            links[wid] = items

    print("作品 %d 点 / 結んだ作品 %d 点" % (len(works), len(links)))
    print("  引当の履歴から: %(alloc)d ／ 名前から色まで: %(name_id)d ／ 名前から系統まで: %(name_series)d" % count)
    print("  系統が在庫表に無い: %(none)d ／ 材料欄が空: %(blank)d ／ 手で結んだ分を保持: %(manual_kept)d" % count)
    if dry:
        return 0
    data = {
        "_comment": "作品と材料の結び付け。t=leather/ring/thread/kanagu・id=在庫表の行（ring は 型|リング|色）・"
                    "series=色まで決まらない革の系統・src=alloc(引当の履歴)/name(名前の照合)/manual(棚の画面)。"
                    "作り直しは tools/build_work_materials.py（manual のある作品は触らない）",
        "version": 1,
        "links": links,
    }
    nsf_crypt.write_enc(OUT, json.dumps(data, ensure_ascii=False, indent=1) + "\n", pw)
    print("書き出し:", OUT)
    if report:
        with open(report, "w", encoding="utf-8-sig", newline="") as f:
            wr = csv.writer(f)
            wr.writerow(["作品ID", "作品名", "材料欄", "色", "状態"])
            wr.writerows(rows)
        print("要確認の一覧:", report, len(rows), "件")
    return 0


if __name__ == "__main__":
    sys.exit(main())
