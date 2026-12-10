# Muse が描いた絵（app_<ID>.jpg）を、アプリ用の大きさにして載せる。
# 使い方: py bunkazai-note/tools/embed_art.py <絵のフォルダ> [ID ...]
#   ID を省くと、フォルダにある絵をすべて載せる。目で点検して合格にした絵の ID だけを渡すのが基本。
#   長辺 1280px・JPEG 品質 80 にして assets/generated/<ID>.jpg へ置き、bunkazai.json の photo を書き換える。
import io
import json
import os
import sys
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
src_dir = sys.argv[1]
only = set(sys.argv[2:])
jpath = os.path.join(root, 'bunkazai.json')
d = json.load(io.open(jpath, encoding='utf-8'))
out_dir = os.path.join(root, 'assets', 'generated')
os.makedirs(out_dir, exist_ok=True)
done, missing = [], []
for s in d['shrines']:
    sid = s['id']
    if only and sid not in only:
        continue
    src = os.path.join(src_dir, 'app_%s.jpg' % sid)
    if not os.path.exists(src):
        missing.append(sid)
        continue
    im = Image.open(src).convert('RGB')
    im.thumbnail((1280, 1280), Image.LANCZOS)
    im.save(os.path.join(out_dir, sid + '.jpg'), 'JPEG', quality=80, optimize=True)
    s['photo'] = {'kind': 'ai', 'src': '../assets/generated/%s.jpg' % sid,
                  'note': 'AIが描いたイメージ図です。実物を写した写真ではありません。'}
    done.append(sid)
io.open(jpath, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
print('載せた', len(done), '件 / 絵が無い', len(missing), '件')
have = sum(1 for s in d['shrines'] if s.get('photo', {}).get('kind') == 'ai')
print('絵つき', have, '/', len(d['shrines']))
