"""order_materials.py — 注文（受付番号）ごとに、使った材料を在庫から引く（セッション用・2026-12-07 事業主決定A）。

画面（orderprogress.html の「使った材料を在庫から引く」・assets/js/order-materials.js）と同じ記録の形で書く。
  - 革：ds で渡す → その革の半裁1枚の ds（仕入れ台帳の平均）で残量％に直して leather-stock.csv の stock_pct から引く
  - 金具：kanagu-stock.enc.json の stock から個数を引く
  - リング：ring-price-stock.csv の stock_qty から個数を引く（id は 型|リング|色 例 Bible|r30|silver）
  - 記録：order_estimate/order-materials.enc.json の orders[受付番号]。もう一度同じ注文を渡すと前回との差だけ動かす

使い方（ns-factory の作業ツリーで実行し、終わったら commit・push）:
  py tools/order_materials.py OP-2612-009 leather:mfog_cas=0.2 [kanagu:K256=1] [ring:Bible|r30|silver=1] [--work NF2026_221] [--dry-run]
  py tools/order_materials.py OP-2612-009 --from-work NF2026_221   # 作品の結び付けをそのまま使う
"""
import sys, io, csv, json, datetime
sys.path.insert(0, 'tools')
import nsf_crypt

P = dict(leather='order_estimate/leather-stock.csv', ring='order_estimate/ring-price-stock.csv',
         kanagu='order_estimate/kanagu-stock.enc.json', links='order_estimate/work-materials.enc.json',
         ledger='order_estimate/leather-ledger.enc.json', record='order_estimate/order-materials.enc.json')
COMMENT = ('注文（受付番号）ごとに、在庫から引いた材料。q＝使った量（革 ds・金具とリング 個）、pct＝革の残量から実際に引いた％、'
           'n＝実際に引いた個数。書くのは orderprogress.html（assets/js/order-materials.js）と tools/order_materials.py')


def rows(text):
    return list(csv.DictReader(io.StringIO(text.lstrip('﻿'))))


def raw_cells(line):
    out, cur, q = [], '', False
    for c in line:
        if c == '"':
            q = not q
        if c == ',' and not q:
            out.append(cur); cur = ''
        else:
            cur += c
    out.append(cur)
    return out


def half_ds(lid, purchases, leathers):
    hides = [x for x in purchases if x.get('leatherId') and x.get('unit') != '枚' and x.get('status') != 'skip' and float(x.get('ds') or 0) > 0]
    avg = lambda a: round(sum(float(x['ds']) for x in a) / len(a)) if a else 0
    def grp(i):
        n = next((r['name'] for r in leathers if r['id'] == i), '')
        p = n.rfind(' ')
        return (n[:p] if p > 0 else n).strip()
    since = (datetime.date.today() - datetime.timedelta(days=365)).isoformat()
    return (avg([x for x in hides if x['leatherId'] == lid])
            or (avg([x for x in hides if grp(x['leatherId']) == grp(lid)]) if grp(lid) else 0)
            or avg([x for x in hides if str(x.get('date') or '') >= since]))


def adjust(text, col, keyof, delta, kind, applied, notes):
    eol = '\r\n' if '\r\n' in text else '\n'
    ls = text.split(eol)
    head = raw_cells(ls[0].lstrip('﻿'))
    ci = head.index(col)
    done = set()
    for i in range(1, len(ls)):
        if not ls[i]:
            continue
        c = raw_cells(ls[i]); k = kind + ':' + keyof(c, head).strip('"')
        if k not in delta or k in done:
            continue
        done.add(k)
        s = c[ci].strip('"').strip()
        if s == '':
            notes.append('在庫が未入力のため引いていない: ' + k); continue
        before = float(s); after = max(0, round(before - delta[k]))
        c[ci] = str(after); ls[i] = ','.join(c); applied[k] = before - after
        notes.append('%s: %g → %g' % (k, before, after))
    return eol.join(ls)


def main(argv):
    dry = '--dry-run' in argv
    args = [a for a in argv if a != '--dry-run']
    order = args.pop(0)
    work = ''
    if '--work' in args:
        i = args.index('--work'); work = args[i + 1]; del args[i:i + 2]
    pw = nsf_crypt.admin_pass()
    leathers = rows(open(P['leather'], encoding='utf-8-sig').read())
    led = json.loads(nsf_crypt.read_plain(P['ledger'], pw, '{}'))
    rec = json.loads(nsf_crypt.read_plain(P['record'], pw, '{}') or '{}')
    rec.setdefault('orders', {})
    want = []
    if '--from-work' in args:
        i = args.index('--from-work'); work = args[i + 1]; del args[i:i + 2]
        links = json.loads(nsf_crypt.read_plain(P['links'], pw)).get('links', {})
        want = [(x['t'], x['id'], float(x.get('q') or (0 if x['t'] == 'leather' else 1))) for x in links.get(work, []) if x['t'] in ('leather', 'kanagu', 'ring') and x.get('id')]
    for a in args:
        t, rest = a.split(':', 1); mid, q = rest.rsplit('=', 1); want.append((t, mid, float(q)))
    old = {}
    for o in rec['orders'].get(order, {}).get('items', []):
        k = o['t'] + ':' + o['id']; old.setdefault(k, {'pct': 0, 'n': 0})
        old[k]['pct'] += float(o.get('pct') or 0); old[k]['n'] += float(o.get('n') or 0)
    target = {}
    for t, mid, q in want:
        k = t + ':' + mid; target.setdefault(k, {'t': t, 'id': mid, 'q': 0.0, 'v': 0}); target[k]['q'] += q
    warn = []
    for k, x in target.items():
        if x['t'] == 'leather':
            h = half_ds(x['id'], led.get('purchases', []), leathers)
            if h > 0: x['v'] = round(x['q'] / h * 100)
            else: x['v'] = old.get(k, {}).get('pct', 0); warn.append(x['id'])
        else:
            x['v'] = round(x['q'])
    for k in old:
        if k not in target:
            t, mid = k.split(':', 1); target[k] = {'t': t, 'id': mid, 'q': 0.0, 'v': 0}
    delta = {}
    for k, x in target.items():
        was = old.get(k, {}).get('pct' if x['t'] == 'leather' else 'n', 0)
        if x['v'] != was: delta[k] = x['v'] - was
    applied, notes = {}, []
    if any(k.startswith('leather:') for k in delta):
        t = adjust(open(P['leather'], encoding='utf-8', newline='').read(), 'stock_pct', lambda c, h: c[h.index('id')], delta, 'leather', applied, notes)
        if not dry: open(P['leather'], 'w', encoding='utf-8', newline='').write(t)
    if any(k.startswith('kanagu:') for k in delta):
        t = adjust(nsf_crypt.read_plain(P['kanagu'], pw), 'stock', lambda c, h: c[h.index('id')], delta, 'kanagu', applied, notes)
        if not dry: nsf_crypt.write_enc(P['kanagu'], t, pw)
    if any(k.startswith('ring:') for k in delta):
        t = adjust(open(P['ring'], encoding='utf-8', newline='').read(), 'stock_qty',
                   lambda c, h: '|'.join([c[h.index('planner_type')], c[h.index('ring_id')], c[h.index('color_id')]]), delta, 'ring', applied, notes)
        if not dry: open(P['ring'], 'w', encoding='utf-8', newline='').write(t)
    items = []
    for k, x in target.items():
        was = old.get(k, {}).get('pct' if x['t'] == 'leather' else 'n', 0); now = was + applied.get(k, 0)
        o = {'t': x['t'], 'id': x['id'], 'q': round(x['q'], 1)}
        if now > 0: o['pct' if x['t'] == 'leather' else 'n'] = int(now) if float(now).is_integer() else now
        if o['q'] > 0 or 'pct' in o or 'n' in o: items.append(o)
    rec['version'] = 1; rec.setdefault('_comment', COMMENT)
    if items: rec['orders'][order] = {'date': datetime.date.today().isoformat(), 'work': work, 'items': items}
    else: rec['orders'].pop(order, None)
    if not dry: nsf_crypt.write_enc(P['record'], json.dumps(rec, ensure_ascii=False, indent=1) + '\n', pw)
    print(('[試し] ' if dry else '') + order, json.dumps(items, ensure_ascii=False))
    for n in notes: print('  ' + n)
    if warn: print('  半裁の ds が分からないので％は引いていない:', ', '.join(warn))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1:])
