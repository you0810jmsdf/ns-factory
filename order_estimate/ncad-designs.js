/* N's CAD 利用者が保存した図面（管理画面の「📡 N's CAD 利用モニタ」タブの下・2026-12-15 事業主「利用者がどんな設計をしたのか、今後の機能改善のために、保存時に私も見れるようにしたい」）。
 * N's CAD は保存のたびに図面を leather-cad-gallery（Cloudflare Worker・D1・公開しない）の /design へ送る。ここは /admin/designs（一覧）と /admin/design/:id（図面の JSON）を読むだけ。
 * 合言葉は管理画面に入るときのパスワード（sessionStorage nsf_admin_key）をそのまま x-admin-key に使う（Worker の ADMIN_KEY と同じ値）。
 * ⛔ 利用者が書いた図面の名前を出すので、画面へは textContent だけで入れる（innerHTML に入れない）。
 * 使い方：window.NCADDesigns.start()（タブを開いたとき・初回だけ読む）。表示先は #ncadDesignsMount。 */
(function () {
  'use strict';
  var BASE = 'https://leather-cad-gallery.bouncy-xenoposeidon.workers.dev', PAGE = 50;
  var KIND = { student: '受講生', general: '一般' };
  var els = null, items = [], total = 0, devices = 0, loading = false, done = false, msg = '';
  function key() { try { return sessionStorage.getItem('nsf_admin_key') || ''; } catch (e) { return ''; } }
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
  function jst(ms) { var d = new Date(ms + 9 * 3600e3); return d.toISOString().slice(0, 16).replace('T', ' '); }
  function why(status) { return status === 401 ? '管理の合言葉が違います（管理画面に入り直してください）' : status === 429 ? '合言葉の間違いが続いたため、10分ほど止まっています' : status === 503 ? '保管庫の合言葉が設定されていません' : '読み込めませんでした（' + status + '）'; }
  function build() {
    if (els) return true;
    var mount = document.getElementById('ncadDesignsMount'); if (!mount) return false;
    var box = el('div', 'margin-top:18px;border-top:1px solid #eadccf;padding-top:14px');
    var head = el('div', 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px');
    head.appendChild(el('div', 'font-size:15px;font-weight:700;color:#5C3D2E', '🗂 利用者が保存した図面'));
    var count = el('span', 'font-size:12px;color:#8a6a4a'), reload = el('button', 'background:#fff3e0;border:1px solid #eadccf;border-radius:999px;padding:4px 12px;font-size:12px;color:#8B5E3C;cursor:pointer', '🔄 読み直す');
    reload.type = 'button'; reload.onclick = function () { items = []; done = false; load(); };
    head.appendChild(count); head.appendChild(reload); box.appendChild(head);
    box.appendChild(el('div', 'font-size:12px;color:#8a6a4a;margin-bottom:8px', 'N\'s CAD で「保存」するたびに届きます（公開版だけ・作家本人の端末は除く・何も変えずに保存し直した分は入りません）。新しいほうから5000件まで残します。「JSON」で保存したファイルは、N\'s CAD の「開く」でそのまま開けます。'));
    var status = el('div', 'font-size:12px;color:#8c2f26;margin-bottom:6px');
    var wrap = el('div', 'overflow-x:auto'), table = el('table', 'border-collapse:collapse;font-size:12px;width:100%;min-width:720px;background:#fff');
    var tr = el('tr'); ['届いた日時', '区分', '利用者番号', '端末', '図面の名前', '図形', '縫い穴', '大きさ（mm）', '版', ''].forEach(function (h) { tr.appendChild(el('th', 'text-align:left;padding:6px 8px;border-bottom:1px solid #eadccf;color:#5C3D2E;white-space:nowrap;background:#fdf8f3', h)); });
    var thead = el('thead'); thead.appendChild(tr); table.appendChild(thead); var tbody = el('tbody'); table.appendChild(tbody); wrap.appendChild(table);
    var more = el('button', 'margin-top:8px;background:#fff;border:1px solid #eadccf;border-radius:999px;padding:4px 14px;font-size:12px;color:#8B5E3C;cursor:pointer', 'もっと見る'); more.type = 'button'; more.onclick = load;
    box.appendChild(status); box.appendChild(wrap); box.appendChild(more); mount.appendChild(box);
    els = { count: count, status: status, tbody: tbody, more: more };
    return true;
  }
  function render() {
    els.count.textContent = total ? '全 ' + total + ' 件・' + devices + ' 台の端末' : '';
    els.status.textContent = msg;
    els.tbody.textContent = '';
    if (!items.length && !loading && !msg) { var tr0 = el('tr'), td0 = el('td', 'padding:10px 8px;color:#8a6a4a', 'まだ届いた図面はありません。'); td0.colSpan = 10; tr0.appendChild(td0); els.tbody.appendChild(tr0); }
    items.forEach(function (it) {
      var tr = el('tr'), st = it.stats || {}, cell = function (t, css) { tr.appendChild(el('td', 'padding:5px 8px;border-bottom:1px solid #f3ebe2;vertical-align:top;' + (css || ''), t)); };
      cell(jst(it.createdAt), 'white-space:nowrap'); cell(KIND[it.kind] || '未登録'); cell(it.pid || '—', 'font-family:monospace'); cell(it.device, 'font-family:monospace;color:#8a6a4a');
      cell(it.name || '（名前なし）', 'word-break:break-all;max-width:260px'); cell(String(st.shapes || 0), 'text-align:right'); cell(String(st.holes || 0), 'text-align:right');
      cell(st.w || st.h ? st.w + ' × ' + st.h : '—', 'white-space:nowrap'); cell(it.ver || '', 'white-space:nowrap;color:#8a6a4a');
      var td = el('td', 'padding:5px 8px;border-bottom:1px solid #f3ebe2'), b = el('button', 'background:#5C3D2E;color:#fff;border:none;border-radius:6px;padding:3px 10px;font-size:12px;cursor:pointer', '⬇ JSON');
      b.type = 'button'; b.onclick = function () { download(it, b); }; td.appendChild(b); tr.appendChild(td); els.tbody.appendChild(tr);
    });
    els.more.hidden = done || !items.length; els.more.disabled = loading;
  }
  function load() {
    if (loading || done) return; var k = key(); if (!k) { msg = '管理画面に入ってから開いてください（合言葉が読めません）'; render(); return; }
    loading = true; msg = ''; render();
    var before = items.length ? items[items.length - 1].createdAt : 0;
    fetch(BASE + '/admin/designs?limit=' + PAGE + (before ? '&before=' + before : ''), { cache: 'no-store', headers: { 'x-admin-key': k } })
      .then(function (r) { if (!r.ok) throw new Error(why(r.status)); return r.json(); })
      .then(function (j) { if (!j || !Array.isArray(j.items)) throw new Error('形が違います'); items = items.concat(j.items); total = j.total || 0; devices = j.devices || 0; if (j.items.length < PAGE) done = true; })
      .catch(function (e) { msg = e && e.message || String(e); })
      .then(function () { loading = false; render(); });
  }
  function download(it, btn) {
    var k = key(); if (!k) return; btn.disabled = true; btn.textContent = '…';
    fetch(BASE + '/admin/design/' + it.id, { cache: 'no-store', headers: { 'x-admin-key': k } })
      .then(function (r) { if (!r.ok) throw new Error(why(r.status)); return r.text(); })
      .then(function (text) {
        var name = jst(it.createdAt).replace(/[-: ]/g, '').slice(0, 12) + '_' + String(it.name || it.id).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) + '.json';
        var url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        btn.textContent = '⬇ JSON';
      })
      .catch(function (e) { btn.textContent = '⬇ JSON'; msg = e && e.message || String(e); render(); })
      .then(function () { btn.disabled = false; });
  }
  window.NCADDesigns = {
    start: function () { if (!build()) return; if (!items.length && !done) load(); else render(); },
    _state: function () { return { items: items, total: total, msg: msg, done: done }; }
  };
})();
