/**
 * site-notice.js — サイトの帯（お休み・納期などのお知らせ）を、設定ファイル1つで出し入れする部品。
 *
 * 2026-12-28 事業主決定A（AI に指示できなくなったときの手動更新）。
 * 設定は リポジトリ直下の site-notice.txt（文字だけ・「表示：する／しない」など5行）。
 * 事業主が GitHub のブラウザ画面（スマホ可）で直す。手順は レザークラフト\デジタル部\サイト管理\手動更新マニュアル。
 *
 * 使い方：帯を出したい位置に、この1行を置く（置いた位置のすぐ前に帯が入る）。
 *   <script src="（相対パス）/assets/site-notice.js"></script>
 *   右上の固定の札と重なるページは data-pad-right="72" を付ける（トップページ）
 * 置いてあるページ：works.html / order_estimate/hearing-ai.html / index.html
 *
 * 決まり：
 *  - 「表示：しない」、期限切れ、設定が読めないとき → 何も出さない（ページには影響しない）
 *  - 日付の書き方が読めないとき → 出さない（確かめの画面で気づけるようにする）
 *  - URL に ?notice-check=1 を付けて開くと、帯の今の状態を説明する枠を出す（事業主の確認用。お客様には出ない）
 *  - 文は textContent で入れる（HTML は使えない）
 */
(function () {
  'use strict';
  var me = document.currentScript;
  if (!me || !me.parentNode) return;

  var check = /[?&]notice-check=1(?:&|$)/.test(location.search);
  var src;
  try { src = new URL('../site-notice.txt', me.src).href; } catch (e) { return; }

  // 全角の数字・記号を半角にそろえる（スマホの日本語キーボードで全角になりやすい）
  function half(s) {
    return String(s || '').replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/[－ー―‐]/g, '-').replace(/／/g, '/').replace(/．/g, '.');
  }

  // 「2027-08-16」「2027/8/16」「2027年8月16日」→ '2027-08-16'。空は ''、読めなければ null
  function ymd(s) {
    s = half(s).trim();
    if (!s) return '';
    var m = /^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/.exec(s);
    if (!m) return null;
    var mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return m[1] + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }

  // 日本時間の今日
  function todayJst() {
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }

  function parse(text) {
    var o = {};
    String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach(function (line) {
      var t = line.trim();
      if (!t || t.charAt(0) === '#' || t.charAt(0) === '＃') return;
      var i = t.search(/[：:]/);
      if (i < 1) return;
      var k = t.slice(0, i).trim();
      if (!(k in o)) o[k] = t.slice(i + 1).trim();
    });
    return o;
  }

  // 設定から「出すか・出さない理由」を決める
  function decide(o) {
    var on = /^(する|はい|出す|表示|true|on|1)$/i.test(half(o['表示'] || '').trim());
    var from = ymd(o['開始']), until = ymd(o['期限']);
    var head = o['見出し'] || '', body = o['文'] || '';
    var today = todayJst();
    var r = { show: false, why: '', head: head, body: body, from: from, until: until };
    if (!on) r.why = '「表示：しない」になっています。';
    else if (from === null) r.why = '「開始」の日付が読めません（例 2027-08-10）。';
    else if (until === null) r.why = '「期限」の日付が読めません（例 2027-08-16）。';
    else if (!head && !body) r.why = '「見出し」も「文」も空です。';
    else if (from && today < from) r.why = '開始日（' + from + '）の前です。その日になると出ます。';
    else if (until && today > until) r.why = '期限（' + until + '）を過ぎました。';
    else r.show = true;
    return r;
  }

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  function put(node) { me.parentNode.insertBefore(node, me); }

  function render(r) {
    if (r.show) {
      // data-pad-right：右上に固定の札（アクセス数）が重なるページで、右の余白を広げる
      var pr = parseInt(me.getAttribute('data-pad-right') || '14', 10) || 14;
      var box = el('div', 'box-sizing:border-box;max-width:1080px;margin:10px auto;padding:10px ' + pr + 'px 10px 14px;'
        + 'border:1px solid #ecd9bd;border-radius:10px;background:#fff8ee;color:#5a3d1e;'
        + 'font-size:14px;line-height:1.6;text-align:left;width:calc(100% - 24px)');
      box.setAttribute('role', 'note');
      box.id = 'site-notice';
      if (r.head) box.appendChild(el('strong', 'color:#7a4a1f;font-weight:700;margin-right:.4em', r.head));
      if (r.body) box.appendChild(document.createTextNode(r.body));
      put(box);
    }
    if (check) {
      var c = el('div', 'box-sizing:border-box;max-width:1080px;margin:10px auto;padding:10px 14px;'
        + 'border:2px dashed #2f6fb0;border-radius:10px;background:#eef5fc;color:#123;'
        + 'font-size:14px;line-height:1.7;text-align:left;width:calc(100% - 24px)');
      c.id = 'site-notice-check';
      c.appendChild(el('strong', '', '【帯の確認（この枠はお客様には出ません）】'));
      c.appendChild(el('div', '', r.show
        ? '帯は「出ています」。すぐ上の薄い茶色の枠が、お客様に見えている帯です。'
        : '帯は「出ていません」。理由：' + r.why));
      c.appendChild(el('div', '', '開始：' + (r.from || '（なし）') + '　期限：' + (r.until || '（なし）')
        + '　今日：' + todayJst()));
      put(c);
    }
  }

  fetch(src + '?t=' + Date.now(), { cache: 'no-store' })
    .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.text(); })
    .then(function (t) { render(decide(parse(t))); })
    .catch(function (e) {
      if (check) render({ show: false, why: '設定ファイル（site-notice.txt）が読めません：' + e.message, from: '', until: '' });
    });
})();
