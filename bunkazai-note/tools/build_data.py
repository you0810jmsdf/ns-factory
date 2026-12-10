# 文化財めぐりノートのデータを作る。
# 元データ: CBI の印西市文化財一覧（市の公式ページから要約したもの）。写真は使わない（転載許可は CBI のサイト向けのため）。
# 使い方: py bunkazai-note/tools/build_data.py <元の bunkazai.json> <出力先 bunkazai.json>
import io
import json
import os
import sys

src_path, out_path = sys.argv[1], sys.argv[2]
ART = os.path.join(os.path.dirname(os.path.abspath(out_path)), 'assets', 'generated')
d = json.load(io.open(src_path, encoding='utf-8'))
ACCESSED = '2026-08-19'
LIST_URL = 'https://www.city.inzai.lg.jp/0000000354.html'

KIND_LABEL = {'国指定': '国指定', '県指定': '千葉県指定', '市指定': '印西市指定', '国登録': '国登録'}
ORDER = {'国指定': 0, '国登録': 1, '県指定': 2, '市指定': 3}

sources = [{'id': 'list', 'label': '一覧', 'title': '印西市内の文化財一覧', 'publisher': '印西市', 'url': LIST_URL, 'accessed': ACCESSED}]
items = []
spots = sorted(d['spots'], key=lambda s: ORDER.get(s['designation'], 9))   # 配列の先頭ほど、全景で名前が先に出る
for n, s in enumerate(spots, 1):
    sid = 'i%d' % n
    sources.append({'id': sid, 'label': str(n), 'title': '「%s」' % s['name'], 'publisher': '印西市', 'url': s['detailUrl'], 'accessed': ACCESSED})
    era = s.get('era') or ''
    hist = []
    if era:
        ty = 'tradition' if '伝承' in era else 'guess' if ('推定' in era or '不明' in era) else 'fact'
        hist.append({'type': ty, 'when': era, 'text': 'つくられた・始まった時期：' + era, 'src': [sid]})
    verb = '登録' if s['designation'] == '国登録' else '指定'
    hist.append({'type': 'fact', 'when': s['designatedEra'],
                 'text': '%s%sに、%sの%sに%sされた。' % (s['designatedEra'], '' if s['designatedEra'].endswith('年') else '年', KIND_LABEL[s['designation']].replace('指定', '').replace('登録', '') or '国', '登録有形文化財（%s）' % s['type'] if verb == '登録' else '文化財（%s）' % s['type'], verb),
                 'src': ['list']})
    q = s.get('quiz') or {}
    items.append({
        'id': s['reportId'], 'area': 'inzai',
        'name': s['name'], 'reading': s['kana'], 'pref': '千葉県', 'city': '印西市',
        'lat': s['lat'], 'lon': s['lon'],
        'designation': s['designation'], 'kind': s['type'], 'era': era, 'era_year': s.get('eraYear'),
        'designated': s['designatedEra'], 'facility': s.get('facility') or '',
        'deity_ids': [],
        'summary': {'text': s['description'], 'status': 'verified', 'src': [sid]},
        'history': hist,
        'highlights': [],
        'quiz': {'q': q['q'], 'a': q['a'], 'wrong': q['wrong']} if q.get('q') else None,
        'address': {'text': '千葉県印西市' + s['address'], 'src': ['list']},
        'photo': ({'kind': 'ai', 'src': '../assets/generated/%s.jpg' % s['id'], 'note': 'AIが描いたイメージ図です。実物を写した写真ではありません。'}
                  if os.path.exists(os.path.join(ART, s['id'] + '.jpg')) else {'kind': 'placeholder'}),   # 絵は tools/embed_art.py で載せる
        'checked': ACCESSED,
    })

lat = sum(x['lat'] for x in items) / len(items)
lon = sum(x['lon'] for x in items) / len(items)
out = {
    'note': '印西市の指定・登録文化財。解説は印西市の公式ページを要約したもの（各件の出典を参照）。位置は目安。',
    'areas': [{'id': 'inzai', 'name': '印西市', 'pref': '千葉県', 'lat': round(lat, 5), 'lon': round(lon, 5), 'view': 0.34}],
    'shrines': items,   # 地図本体（神社めぐりと共通の作り）が読む名前
    'sources': sources,
}
io.open(out_path, 'w', encoding='utf-8', newline='\n').write(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print(len(items), 'items', len(sources), 'sources')
