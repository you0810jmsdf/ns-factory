/**
 * order-materials.js — オーダー進捗の編集画面で「使った材料を在庫から引く」（2026-12-07 事業主決定A）
 *
 * 考え方:
 *  - 作品集と注文の数は合わない（同じ仕様の注文が何度もある）。記録は「注文（受付番号）ごと」に1件持つ。
 *  - 作品番号（NF2026_○○○）は「材料の手本」として使うだけ。材料の棚の結び付け（work-materials.enc.json）から材料と使用量を読み込み、
 *    その場で革の差し替え・量の直し・追加ができる。選べる材料は材料の棚と同じ（革・金具・リング）。
 *  - 「在庫から引く」で、革の残量％（leather-stock.csv）・金具の個数（kanagu-stock.enc.json）・リングの個数（ring-price-stock.csv）を減らし、
 *    注文ごとの記録（order-materials.enc.json）に「実際に引いた量」を残す。同じ注文をもう一度引くときは差分だけ動かす（二重に引かない）。
 *  - 革の ds → ％ は、材料の棚と同じく「その革の半裁1枚の ds」（仕入れ台帳の平均）で直す。半裁の ds が分からない革は％を引かず、ds だけ記録する。
 *  - セッションから引くときは tools/order_materials.py（同じ記録の形）。
 * 使い方: NSFOrderMats.mount(要素, { orderNo, workNo })
 */
(function (g) {
  'use strict';
  var GH = { owner: 'you0810jmsdf', repo: 'ns-factory', branch: 'main' };
  var P = {
    leather: 'order_estimate/leather-stock.csv', ring: 'order_estimate/ring-price-stock.csv',
    kanagu: 'order_estimate/kanagu-stock.enc.json', links: 'order_estimate/work-materials.enc.json',
    ledger: 'order_estimate/leather-ledger.enc.json', record: 'order_estimate/order-materials.enc.json'
  };
  var ENC = {}; ENC[P.kanagu] = 1; ENC[P.links] = 1; ENC[P.ledger] = 1; ENC[P.record] = 1;
  var D = null;          // 読み込んだ材料 { leather:[], kanagu:[], ring:[], links:{}, purchases:[], record:{orders:{}} }
  var st = null;         // 画面の状態 { box, orderNo, items:[{t,id,q}] }

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pass() { return g.NSFCrypt ? g.NSFCrypt.adminPass() : ''; }
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(function (x) { return x !== ''; })) rows.push(row); row = []; }
      else cur += c;
    }
    row.push(cur); if (row.some(function (x) { return x !== ''; })) rows.push(row);
    var h = rows.shift() || [];
    return { headers: h, rows: rows.map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i] == null ? '' : r[i]; }); return o; }) };
  }
  function rawCells(line) { var out = [], cur = '', q = false; for (var i = 0; i < line.length; i++) { var c = line[i]; if (c === '"') q = !q; if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
  var csvCell = function (v) { v = String(v == null ? '' : v).replace(/[\r\n]+/g, ' '); return /[",]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // ---- GitHub（材料の棚と同じ書き方：最新を読み直してから書く・409 は1回だけやり直す） ----
  async function token() {
    var t = g.NSFGitHubToken ? g.NSFGitHubToken.get() : '';
    if (!t && g.NSFGitHubToken && (await g.NSFGitHubToken.prompt())) t = g.NSFGitHubToken.get();
    if (!t) throw new Error('GitHub の鍵が未設定です（管理画面で設定したブラウザで開いてください）');
    return t;
  }
  var b64enc = function (s) { var b = new TextEncoder().encode(s), o = ''; for (var i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(o); };
  var b64dec = function (s) { return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), function (c) { return c.charCodeAt(0); })); };
  async function ghGet(path) {
    var r = await fetch('https://api.github.com/repos/' + GH.owner + '/' + GH.repo + '/contents/' + path + '?ref=' + GH.branch + '&t=' + Date.now(),
      { headers: { Authorization: 'Bearer ' + await token(), Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (r.status === 404) return { sha: null, text: '' };
    if (!r.ok) throw new Error('GitHub 読み込み失敗 HTTP ' + r.status + '（' + path + '）');
    var j = await r.json(); return { sha: j.sha, text: b64dec(j.content) };
  }
  async function ghPut(path, text, sha, message) {
    var body = { message: message, content: b64enc(text), branch: GH.branch }; if (sha) body.sha = sha;
    var r = await fetch('https://api.github.com/repos/' + GH.owner + '/' + GH.repo + '/contents/' + path,
      { method: 'PUT', headers: { Authorization: 'Bearer ' + await token(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { var e = new Error('GitHub 保存失敗 HTTP ' + r.status + '（' + path + '）'); e.status = r.status; throw e; }
  }
  async function plainOf(path, text) {
    if (!ENC[path] || !text) return text;
    var o = JSON.parse(text);
    if (!g.NSFCrypt.isEnc(o)) throw new Error('暗号化されていない記録が置かれています（' + path + '）');
    return { plain: await g.NSFCrypt.decrypt(o, pass()), prev: o };
  }
  async function ghUpdate(path, message, mutate) {
    for (var i = 0; i < 2; i++) {
      var cur = await ghGet(path), plain = cur.text, prev = null;
      if (ENC[path] && plain) { var x = await plainOf(path, plain); plain = x.plain; prev = x.prev; }
      var next = mutate(plain);
      if (next === plain) return next;
      var body = ENC[path] ? await g.NSFCrypt.encrypt(next, pass(), prev) : next;
      try { await ghPut(path, body, cur.sha, message); return next; }
      catch (e) { if (e.status === 409 && i === 0) continue; throw e; }
    }
  }

  // ---- 読み込み（一覧の表示用。引くときは GitHub から最新を取り直す） ----
  async function load() {
    if (!pass()) throw new Error('管理者としてログインしてください（原価の記録を開く合言葉が要ります）');
    var got = await Promise.all([P.leather, P.ring, P.kanagu, P.links, P.ledger, P.record].map(function (p) { return ghGet(p); }));
    var txt = []; for (var i = 0; i < got.length; i++) { var p = [P.leather, P.ring, P.kanagu, P.links, P.ledger, P.record][i]; txt.push(ENC[p] && got[i].text ? (await plainOf(p, got[i].text)).plain : got[i].text); }
    var ledger = txt[4] ? JSON.parse(txt[4]) : {};
    D = {
      leather: parseCsv(txt[0]).rows.filter(function (r) { return r.id; }),
      ring: parseCsv(txt[1]).rows.map(function (r) { r._id = [r.planner_type, r.ring_id, r.color_id].join('|'); return r; }),
      kanagu: txt[2] ? parseCsv(txt[2]).rows.filter(function (r) { return String(r.name || '').trim(); }) : [],
      links: txt[3] ? (JSON.parse(txt[3]).links || {}) : {},
      purchases: Array.isArray(ledger.purchases) ? ledger.purchases : [],
      record: txt[5] ? JSON.parse(txt[5]) : { version: 1, orders: {} }
    };
    D.record.orders = D.record.orders || {};
  }
  function find(t, id) {
    if (t === 'leather') return D.leather.find(function (r) { return r.id === id; });
    if (t === 'kanagu') return D.kanagu.find(function (r) { return r.id === id; });
    if (t === 'ring') return D.ring.find(function (r) { return r._id === id; });
    return null;
  }
  function nameOf(t, id) {
    var r = find(t, id); if (!r) return id;
    if (t === 'ring') return [r.planner_type, r.series_label, r.size_label, r.color_label].filter(Boolean).join(' ');
    return r.name || id;
  }
  // 数え方。金具は商品名から読む：「N組入」・バネホック・ジャンパーホック（ジャンパーボタン）は頭・バネ・ゲンコ・ホソで1組
  // （材料の棚 material-shelf.html の matUnit と同じ決め方。「〜用」の部品は個。2026-12-09 事業主指示）
  function unitOf(t, id) {
    if (t === 'leather') return 'ds';
    if (t !== 'kanagu') return '個';
    var r = find(t, id), n = String(r && r.name || '');
    if (/\d\s*組/.test(n) || /^バネホック(?!用)/.test(n) || /^ジャンパー(ホック|ボタン)(?!用)/.test(n)) return '組';
    // ウォレットロープ（4本編み）など名前に「N本」のある品と、ファスナーの棚（分類 ファスナー・スライダー）で長さ（cm）のある品は本。材料の棚と同じ読み方（2026-12-09 事業主指示）
    if (/\d\s*本/.test(n) || (r && r.category === 'ファスナー・スライダー' && /\d\s*cm/i.test(n))) return '本';
    return '個';
  }
  function stockOf(t, id) {
    var r = find(t, id); if (!r) return '';
    if (t === 'leather') return r.stock_pct === '' ? '残量未入力' : '残り ' + r.stock_pct + '%';
    if (t === 'kanagu') return String(r.stock).trim() === '' ? '在庫未入力' : '在庫 ' + r.stock + unitOf(t, id);
    return String(r.stock_qty).trim() === '' ? '在庫未入力' : '在庫 ' + r.stock_qty + '個';
  }
  // その革の半裁1枚の ds（材料の棚の halfDsOf と同じ：① その革の半裁の平均 → ② 同じ系列の平均 → ③ この1年の半裁の平均）
  function halfDs(id) {
    var hides = D.purchases.filter(function (x) { return x.leatherId && x.unit !== '枚' && x.status !== 'skip' && Number(x.ds) > 0; });
    var avg = function (a) { return a.length ? Math.round(a.reduce(function (s, x) { return s + Number(x.ds); }, 0) / a.length) : 0; };
    var grp = function (i) { var r = find('leather', i); if (!r) return ''; var p = r.name.lastIndexOf(' '); return (p > 0 ? r.name.slice(0, p) : r.name).trim(); };
    var since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    return avg(hides.filter(function (x) { return x.leatherId === id; }))
      || (grp(id) ? avg(hides.filter(function (x) { return grp(x.leatherId) === grp(id); })) : 0)
      || avg(hides.filter(function (x) { return String(x.date || '') >= since; }));
  }

  // ---- 画面 ----
  // 金具は在庫のある品だけを種類ごとにまとめ、在庫0・未入力は一番下の「在庫なし」へ。q は絞り込みの文字（2026-12-11 事業主「種類が多すぎて目的の金具にたどり着かない」→決定A）
  function kanaguOptions(sel, q) {
    var words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var hit = function (r) { var s = (r.id + ' ' + r.name + ' ' + (r.category || '') + ' ' + (r.shop || '')).toLowerCase(); return words.every(function (w) { return s.indexOf(w) >= 0; }); };
    var has = function (r) { return Number(r.stock) > 0; };
    var opt = function (r) { return '<option value="' + esc(r.id) + '"' + (r.id === sel ? ' selected' : '') + '>' + esc(r.id + ' ' + r.name + '（' + stockOf('kanagu', r.id) + '）') + '</option>'; };
    var rows = D.kanagu.filter(function (r) { return r.id === sel || hit(r); });
    var groups = {}, order = [];
    rows.filter(has).forEach(function (r) { var c = r.category || 'その他'; if (!groups[c]) { groups[c] = []; order.push(c); } groups[c].push(r); });
    order.sort(function (a, b) { return a.localeCompare(b, 'ja'); });
    var none = rows.filter(function (r) { return !has(r); });
    var h = '<option value="">' + (rows.length ? '（選ぶ）' : '（当てはまる金具がありません）') + '</option>';
    order.forEach(function (c) { h += '<optgroup label="' + esc(c + '（' + groups[c].length + '）') + '">' + groups[c].map(opt).join('') + '</optgroup>'; });
    if (none.length) h += '<optgroup label="' + esc('在庫なし・未購入（' + none.length + '）') + '">' + none.map(opt).join('') + '</optgroup>';
    return h;
  }
  function options(t, sel, q) {
    if (t === 'kanagu') return kanaguOptions(sel, q);
    var list;
    if (t === 'leather') list = D.leather.map(function (r) { return [r.id, r.name + '（' + stockOf(t, r.id) + '）']; });
    else if (t === 'kanagu') list = D.kanagu.map(function (r) { return [r.id, r.id + ' ' + r.name + '（' + stockOf(t, r.id) + '）']; });
    else list = D.ring.map(function (r) { return [r._id, nameOf('ring', r._id) + '（' + stockOf('ring', r._id) + '）']; })
      .filter(function (x, i, a) { return a.findIndex(function (y) { return y[0] === x[0]; }) === i; });
    return '<option value="">（選ぶ）</option>' + list.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (x[0] === sel ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; }).join('');
  }
  var UNIT = { leather: 'ds', kanagu: '個', ring: '個' }, LABEL = { leather: '革', kanagu: '金具', ring: 'リング' };
  // 革の残量％が動かなかった理由（2026-12-07 事業主「反映されたかわからない」）
  function noPctReason(id) {
    var r = find('leather', id);
    if (!r) return '材料の棚に無い革のため';
    if (String(r.stock_pct).trim() === '') return '材料の棚で残量が未入力のため';
    if (Number(r.stock_pct) === 0) return '材料の棚で残量が 0% のため';
    if (!(halfDs(id) > 0)) return '半裁の大きさが分からないため';
    return '使った量が半裁の 1% 未満のため';
  }
  function itemText(it) {
    return LABEL[it.t] + ' ' + nameOf(it.t, it.id) + ' ' + it.q + unitOf(it.t, it.id)
      + (it.t === 'leather' ? (it.pct ? '（残量 −' + it.pct + '%）' : '（残量％は動かしていません：' + noPctReason(it.id) + '）') : (it.n ? '（在庫 −' + it.n + unitOf(it.t, it.id) + '）' : ''));
  }
  function recordHtml() {
    var rec = D && D.record.orders[st.orderNo];
    if (!rec) return '<div style="color:#8a7a6a">この注文の材料はまだ引いていません。</div>';
    return '<div style="background:#eef6ee;border-radius:6px;padding:4px 8px">✅ 在庫から引き済み（' + esc(rec.date) + (rec.work ? '・手本 ' + esc(rec.work) : '') + '）：' + rec.items.map(function (it) { return esc(itemText(it)); }).join('、') + '</div>';
  }
  function render() {
    var b = st.box;
    if (!D) { b.innerHTML = '<button type="button" class="btn btn-edit" data-om="open">📦 使った材料を在庫から引く</button> <span style="font-size:.75rem;color:#8a7a6a">材料の棚と同じ革・金具・リングから選べます</span>'; return; }
    b.innerHTML = '<div style="font-weight:700;margin-bottom:4px">📦 使った材料（在庫引当）</div>' + recordHtml()
      + '<div style="margin:6px 0;display:flex;gap:6px;flex-wrap:wrap;align-items:center">作品番号から読み込む：<input type="text" data-om="work" value="' + esc(st.workNo || '') + '" placeholder="NF2026_695" style="width:130px"><button type="button" class="btn btn-edit" data-om="fromWork">読み込む</button></div>'
      + '<div style="margin:6px 0;display:flex;gap:6px;flex-wrap:wrap;align-items:center">型紙（N\'s CAD の保存ファイル）から読み込む：<input type="file" accept=".json,application/json" multiple data-om-cad="1" style="max-width:60%"></div>'
      + (st.cadNote ? '<div style="font-size:.78rem;line-height:1.6;margin:4px 0">' + st.cadNote + '</div>' : '')
      + st.items.map(function (it, i) {
        return '<div style="display:flex;gap:6px;align-items:center;margin:4px 0;flex-wrap:wrap"><b style="width:3.5em">' + LABEL[it.t] + '</b>'
          + (it.t === 'kanagu' ? '<input type="search" data-om-find="' + i + '" value="' + esc(it.find || '') + '" placeholder="絞り込み（例：ハトメ 真鍮）" style="width:11em">' : '')
          + '<select data-om-id="' + i + '" style="max-width:60%">' + options(it.t, it.id, it.find) + '</select>'
          + '<input type="number" min="0" step="' + (it.t === 'leather' ? '0.1' : '1') + '" data-om-q="' + i + '" value="' + esc(it.q) + '" style="width:70px"><span data-om-u="' + i + '">' + unitOf(it.t, it.id) + '</span>'
          + '<button type="button" class="btn btn-edit" data-om="rm" data-i="' + i + '">外す</button></div>';
      }).join('')
      + '<div style="margin:6px 0;display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="btn btn-edit" data-om="add" data-t="leather">＋革</button><button type="button" class="btn btn-edit" data-om="add" data-t="kanagu">＋金具</button><button type="button" class="btn btn-edit" data-om="add" data-t="ring">＋リング</button>'
      + '<button type="button" class="btn btn-primary" data-om="apply">在庫から引く</button></div>'
      + '<div data-om="out" style="font-size:.78rem;line-height:1.6"></div>'
      + '<div style="font-size:.72rem;color:#8a7a6a">・革は ds（10cm角）で入れると、その革の半裁1枚の大きさで残量％に直して引きます。<br>・同じ注文をもう一度「在庫から引く」と、前に引いた分との差だけ直します（量を0にして引くと戻せます）。</div>';
  }
  // 型紙（N's CAD の保存ファイル）から、塗った革ごとの使用量を出す（2026-12-07 事業主指示「改善提案実施・色の塗り忘れ警告も必要」）
  //   面積は材料の棚と同じ cad-area.js（輪郭の面積）＋裁断ロス 30%・0.1ds 単位に切り上げ。
  //   部品に塗りが1つも無ければ「塗り忘れ」として警告し、その部品はどの革にも入れない。1つの部品に2つ以上の革を塗ったときは、塗った面積の割合で分ける
  var LOSS = 30;
  function inside(pt, pts) { var c = false; for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) { var a = pts[i], b = pts[j]; if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; }
  function cadUse(docs) {
    var by = {}, miss = [], unknown = [], files = [];
    docs.forEach(function (x) {
      var r = g.NSFCadArea.analyze(x.doc), fills = (x.doc.fills || []).filter(function (f) { return f && f.texture && Array.isArray(f.points) && f.points.length > 2; });
      var outer = r.parts.filter(function (p) { return !p.inner; }), nPaint = 0;
      outer.forEach(function (pt) {
        var mine = fills.filter(function (f) { return f.points.filter(function (q) { return inside(q, pt.pts); }).length * 2 >= f.points.length; });
        if (!mine.length) { miss.push(x.name + ' の部品 ' + pt.no + '（' + Math.round(pt.w) + '×' + Math.round(pt.h) + 'mm）'); return; }
        nPaint++;
        var w = {}, tot = 0;
        mine.forEach(function (f) { var a = Math.abs(g.NSFCadArea.signedArea(f.points)) || 1; w[f.texture] = (w[f.texture] || 0) + a; tot += a; });
        Object.keys(w).forEach(function (t) { by[t] = (by[t] || 0) + pt.areaMm2 * w[t] / tot; });
      });
      files.push(x.name + '：部品 ' + outer.length + '・塗り ' + nPaint + (r.open ? '・閉じていない線 ' + r.open : ''));
    });
    var items = Object.keys(by).map(function (t) {
      if (!find('leather', t) && unknown.indexOf(t) < 0) unknown.push(t);
      return { t: 'leather', id: t, q: Math.ceil(by[t] / 10000 * (1 + LOSS / 100) * 10) / 10 };
    }).filter(function (it) { return find('leather', it.id); });
    return { items: items, miss: miss, unknown: unknown, files: files, by: by };
  }
  async function fromCad(fileList) {
    if (!g.NSFCadArea) throw new Error('面積の計算部品（cad-area.js）が読み込まれていません');
    var docs = [];
    for (var i = 0; i < fileList.length; i++) { var f = fileList[i]; docs.push({ name: f.name.replace(/\.json$/i, ''), doc: JSON.parse(await f.text()) }); }
    var u = cadUse(docs);
    st.items = st.items.filter(function (it) { return it.t !== 'leather'; }).concat(u.items);   // 革の行だけ型紙の数字に置き換える（金具・リングは残す）
    var h = '<b>型紙から：</b>' + u.items.map(function (it) { return esc(nameOf('leather', it.id) + ' ' + (Math.round(u.by[it.id] / 100) / 100).toFixed(2) + 'ds → ' + it.q + 'ds'); }).join('、') + '（ロス' + LOSS + '%込み）<br>' + u.files.map(esc).join('<br>');
    if (u.miss.length) h += '<div style="color:#c0392b;font-weight:700">⚠ 革を塗っていない部品があります（' + u.miss.length + '個）。N\'s CAD で革を塗ってから読み込み直してください。塗っていない部品は使用量に入れていません：<br>' + u.miss.map(esc).join('<br>') + '</div>';
    if (u.unknown.length) h += '<div style="color:#c0392b">⚠ 材料の棚に無い革の番号で塗られています：' + u.unknown.map(esc).join('・') + '（使用量に入れていません）</div>';
    if (!u.items.length && !u.miss.length) h += '<div style="color:#c0392b">⚠ 革の部品が見つかりません（線が閉じていないかもしれません）</div>';
    st.cadNote = h;
  }
  function fromWork(no) {
    var src = D.links[no];
    if (!src || !src.length) return '作品 ' + no + ' には材料の棚の結び付けがありません。下の「＋革」などで選んでください';
    st.items = src.filter(function (x) { return UNIT[x.t] && x.id; }).map(function (x) { return { t: x.t, id: x.id, q: Number(x.q) > 0 ? Number(x.q) : (x.t === 'leather' ? '' : 1) }; });
    st.workNo = no;
    return '';
  }

  // ---- 引く ----
  async function apply(out) {
    var want = st.items.filter(function (it) { return it.id && Number(it.q) >= 0 && it.q !== ''; })
      .map(function (it) { return { t: it.t, id: it.id, q: Math.round(Number(it.q) * 10) / 10 }; });
    var lines = [], old = (D.record.orders[st.orderNo] || { items: [] }).items;
    var oldBy = {}; old.forEach(function (o) { var k = o.t + ':' + o.id; oldBy[k] = oldBy[k] || { pct: 0, n: 0, q: 0 }; oldBy[k].pct += Number(o.pct) || 0; oldBy[k].n += Number(o.n) || 0; });
    // 引きたい量（革＝％、金具・リング＝個）
    var target = {}, warn = [];
    want.forEach(function (it) { var k = it.t + ':' + it.id; target[k] = target[k] || { t: it.t, id: it.id, q: 0, v: 0 }; target[k].q += it.q; });
    Object.keys(target).forEach(function (k) { var x = target[k];
      if (x.t === 'leather') { var h = halfDs(x.id); if (h > 0) x.v = Math.round(x.q / h * 100); else { x.v = (oldBy[k] || {}).pct || 0; warn.push(nameOf('leather', x.id)); } }
      else x.v = Math.round(x.q); });
    Object.keys(oldBy).forEach(function (k) { if (!target[k]) { var p = k.split(':'); target[k] = { t: p[0], id: p.slice(1).join(':'), q: 0, v: 0 }; } });
    var delta = {}; Object.keys(target).forEach(function (k) { var x = target[k], was = x.t === 'leather' ? (oldBy[k] || {}).pct || 0 : (oldBy[k] || {}).n || 0; if (x.v !== was) delta[k] = x.v - was; });
    var applied = {};   // 実際に引けた量（正＝引いた）
    var msg = 'Order materials: ' + st.orderNo + ' via order progress';
    function step(path, col, idCol, kind, keyOf) {
      return ghUpdate(path, msg + ' (' + path.split('/').pop() + ')', function (cur) {
        var eol = cur.indexOf('\r\n') >= 0 ? '\r\n' : '\n', ls = cur.split(eol), head = rawCells(ls[0].replace(/^﻿/, ''));
        var ci = head.indexOf(col); if (ci < 0) throw new Error(path + ' に ' + col + ' の列がありません');
        var done = {};
        for (var i = 1; i < ls.length; i++) { if (!ls[i]) continue;
          var c = rawCells(ls[i]), k = kind + ':' + keyOf(c, head).replace(/^"|"$/g, '');
          if (!(k in delta) || done[k]) continue;
          var s = c[ci].replace(/^"|"$/g, '').trim(); if (s === '') { lines.push('⚠ ' + LABEL[kind] + ' ' + nameOf(kind, k.slice(kind.length + 1)) + ' は在庫が未入力のため引いていません'); done[k] = 1; continue; }
          var before = Number(s); if (!Number.isFinite(before)) { done[k] = 1; continue; }
          var after = Math.max(0, Math.round(before - delta[k]));
          c[ci] = String(after); ls[i] = c.join(','); applied[k] = before - after; done[k] = 1;
          lines.push('✅ ' + LABEL[kind] + ' ' + nameOf(kind, k.slice(kind.length + 1)) + '：' + before + (kind === 'leather' ? '%' : unitOf(kind, k.slice(kind.length + 1))) + ' → ' + after + (kind === 'leather' ? '%' : unitOf(kind, k.slice(kind.length + 1))));
        }
        return ls.join(eol);
      });
    }
    var has = function (kind) { return Object.keys(delta).some(function (k) { return k.indexOf(kind + ':') === 0; }); };
    if (has('leather')) await step(P.leather, 'stock_pct', 'id', 'leather', function (c, h) { return c[h.indexOf('id')]; });
    if (has('kanagu')) await step(P.kanagu, 'stock', 'id', 'kanagu', function (c, h) { return c[h.indexOf('id')]; });
    if (has('ring')) await step(P.ring, 'stock_qty', '', 'ring', function (c, h) { return [c[h.indexOf('planner_type')], c[h.indexOf('ring_id')], c[h.indexOf('color_id')]].join('|'); });
    // 記録：実際に引いた量（前回の分＋今回動いた分）を残す
    var items = Object.keys(target).filter(function (k) { return target[k].q > 0 || ((oldBy[k] || {}).pct || (oldBy[k] || {}).n); }).map(function (k) {
      var x = target[k], was = x.t === 'leather' ? (oldBy[k] || {}).pct || 0 : (oldBy[k] || {}).n || 0, now = was + (applied[k] || 0);
      var o = { t: x.t, id: x.id, q: Math.round(x.q * 10) / 10 }; if (x.t === 'leather') { if (now > 0) o.pct = now; } else if (now > 0) o.n = now; return o; })
      .filter(function (o) { return o.q > 0 || o.pct || o.n; });
    var text = await ghUpdate(P.record, msg, function (cur) {
      var j = cur ? JSON.parse(cur) : {}; j.version = 1; j._comment = j._comment || '注文（受付番号）ごとに、在庫から引いた材料。q＝使った量（革 ds・金具とリング 個）、pct＝革の残量から実際に引いた％、n＝実際に引いた個数。書くのは orderprogress.html（assets/js/order-materials.js）と tools/order_materials.py';
      j.orders = j.orders || {};
      if (items.length) j.orders[st.orderNo] = { date: today(), work: st.workNo || '', items: items }; else delete j.orders[st.orderNo];
      return JSON.stringify(j, null, 1) + '\n';
    });
    D.record = JSON.parse(text);
    if (warn.length) lines.push('⚠ 半裁の ds が分からないので残量％は引いていません：' + warn.join('・') + '（ds は記録しました）');
    if (!lines.length) {
      var now = (D.record.orders[st.orderNo] || { items: [] }).items;
      lines.push(now.length ? '✅ すでに引いてあります（前回と同じ量なので、在庫は今回は動かしていません）：' + now.map(itemText).join('、')
        : 'この注文で引いた材料はありません（量が空か 0 です）');
    }
    await load(); render();
    st.box.querySelector('[data-om="out"]').innerHTML = lines.map(esc).join('<br>') + '<br><span style="color:#a07050">公開ページへの反映には数分かかります。</span>';
  }

  // 「在庫から引く」の前に、塗り忘れの警告が出ていたら確かめる
  function cadMissing() { return /革を塗っていない部品/.test(st.cadNote || ''); }
  function onClick(e) {
    var a = e.target.closest('[data-om]'); if (!a || !st || !st.box.contains(a)) return;
    var k = a.getAttribute('data-om');
    if (k === 'open') { a.disabled = true; a.textContent = '読み込み中…';
      load().then(function () { var rec = D.record.orders[st.orderNo]; if (rec) { st.items = rec.items.map(function (x) { return { t: x.t, id: x.id, q: x.q }; }); st.workNo = rec.work || st.workNo; } render(); })
        .catch(function (err) { a.disabled = false; a.textContent = '📦 使った材料を在庫から引く'; alert('材料を読み込めません：' + err.message); }); }
    else if (k === 'fromWork') { var no = String(st.box.querySelector('[data-om="work"]').value || '').trim().toUpperCase(); var m = fromWork(no); render(); if (m) st.box.querySelector('[data-om="out"]').textContent = m; }
    else if (k === 'add') { st.items.push({ t: a.getAttribute('data-t'), id: '', q: a.getAttribute('data-t') === 'leather' ? '' : 1 }); render(); }
    else if (k === 'rm') { st.items.splice(+a.getAttribute('data-i'), 1); render(); }
    else if (k === 'apply') {
      if (!st.orderNo) { alert('受付番号のある注文を開いてください'); return; }
      if (cadMissing() && !confirm('型紙に革を塗っていない部品があります（その部品は使用量に入っていません）。このまま引きますか？')) return;
      if (!confirm(st.orderNo + ' の材料を在庫から引きます。よろしいですか？')) return;
      a.disabled = true; a.textContent = '引いています…';
      var o0 = st.box.querySelector('[data-om="out"]'); if (o0) o0.textContent = '';
      apply().catch(function (err) { a.disabled = false; a.textContent = '在庫から引く'; var o = st.box.querySelector('[data-om="out"]'); if (o) o.textContent = '⚠ 途中で止まりました：' + err.message + '（途中まで引いた材料があるかもしれません。もう一度押す前に、材料の棚で残量を確かめてください）'; });
    }
  }
  function onInput(e) {
    if (!st || !st.box.contains(e.target)) return;
    if (e.type === 'change' && e.target.getAttribute('data-om-cad')) {
      var fl = e.target.files; if (!fl || !fl.length) return;
      fromCad(fl).then(render).catch(function (err) { st.cadNote = '<span style="color:#c0392b">⚠ 型紙を読めません：' + esc(err.message) + '</span>'; render(); });
      return;
    }
    var f = e.target.getAttribute('data-om-find');
    if (f != null) {   // 金具の絞り込み：選ぶ欄の中身だけ入れ替える（入力中の欄から文字の位置を奪わない）
      st.items[+f].find = e.target.value;
      var s = st.box.querySelector('[data-om-id="' + f + '"]'); if (s) s.innerHTML = options('kanagu', st.items[+f].id, e.target.value);
      return;
    }
    var i = e.target.getAttribute('data-om-id'), j = e.target.getAttribute('data-om-q');
    if (i != null) { st.items[+i].id = e.target.value; var u = st.box.querySelector('[data-om-u="' + i + '"]'); if (u) u.textContent = unitOf(st.items[+i].t, st.items[+i].id); }
    if (j != null) st.items[+j].q = e.target.value;
  }
  var bound = false;
  function mount(box, o) {
    if (!box) return;
    st = { box: box, orderNo: (o && o.orderNo) || '', workNo: (o && o.workNo) || '', items: [], cadNote: '' };
    D = null;
    if (!bound) { document.addEventListener('click', onClick); document.addEventListener('change', onInput); document.addEventListener('input', onInput); bound = true; }
    box.style.display = st.orderNo ? '' : 'none';
    render();
  }
  g.NSFOrderMats = { mount: mount };
})(window);
