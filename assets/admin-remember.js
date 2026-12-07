// ============================================================
// admin-remember.js — このPC（このブラウザ）を自動で管理者扱いにする（2026-09-17 事業主決定）
//
// 【背景】管理者の合言葉は sessionStorage（タブごと）にしか残らず、新しいタブや別の管理者ページを
//        開くたびに入力が必要だった。事業主のPCでは入力なしで管理者モードにしたい。
//
// 【仕組み】
//  - 管理者ページの <head> の先頭で同期読み込みする（admin-gate.js や各ページの処理より先に動くこと）
//  - このブラウザに合言葉が覚えてあれば、タブの sessionStorage へ写す → 各ページは「認証済み」として動く
//  - どこかのページでログインした瞬間（sessionStorage へ nsf_admin_key が入った瞬間）を捕まえ、
//    合言葉が正しければ1回だけ「このPCに覚えさせますか？」と聞く。OKなら localStorage に保存
//  - 各ページが管理者モードを解除（nsf_admin_key を消す）したら、このPCの記憶も消す
//  - 覚えた合言葉が今の合言葉と合わなくなったら（合言葉を変更した後など）記憶を消して読み込み直す
//
// 【記憶を消す／聞き直す】
//  - 消す:       管理者ページのURLの末尾に ?forget-admin=1 を付けて開く（またはSNS動画メーカーの「管理者モード中」を押す）
//  - 聞き直す:   「キャンセル」を選んだ後でもう一度聞かせたいときは ?remember-admin=1 を付けて開く
//
// ※ 合言葉はこのブラウザの中に平文で残る。共用のPCでは覚えさせないこと。
// ※ 合言葉の照合は admin_guard GAS の verify（サーバー側）で行う。公開 JS にハッシュは置かない
//    （2026-10-17・API漏洩総点検 M5）。この関数 window.nsfAdminVerify は全管理ページが共用する
//    （admin-gate.js と各ページのログイン処理がこれを呼ぶ）。
// ============================================================
(function () {
  'use strict';

  var GUARD_URL = 'https://script.google.com/macros/s/AKfycbwzqQnnPluysWrt6rr53eq3LoOE3adXvmkiTVp-vvnr0bbrO1FMh25C9jJYtpX4qIr5/exec';
  var AUTH_OK = 'ok';                     // 通過印の値（admin-gate.js と各ページが同じ値を見る。画面ロックの目印にすぎない）
  var KEY = 'nsf_admin_key';              // 各ページが GAS API の key として使う平文
  var AUTH = 'nsf_admin_auth';            // admin-gate.js の通過印
  var REMEMBER = 'nsf_admin_remember_key';
  var ASKED = 'nsf_admin_remember_asked'; // 'no' = 覚えさせないと答えた

  var ss, ls;
  try { ss = window.sessionStorage; ls = window.localStorage; ss.getItem(KEY); ls.getItem(REMEMBER); }
  catch (e) { return; }

  // ページ別の認証フラグ（増やしたらここに足す。名前と値は各ページのコードと一致させること）
  var SESSION_FLAGS = [
    ['op_auth', '1'],                              // orderprogress.html
    ['nsfactory-chatlog-auth', 'ok'],              // chatlog.html
    ['nsfactory-sns-trend-auth', 'ok'],            // sns-trend.html
    ['nsfactory-side-analytics-auth', 'ok'],       // side-analytics.html
    ['nsfactory-automations-auth', 'ok'],          // automations.html
    ['nsfactory-api-costs-auth', 'ok'],            // api-costs.html
    ['nsfactory-staff-monitor-auth', 'ok'],        // staff-monitor.html
    ['nsfactory-youtube-stats-auth', 'ok'],        // youtube-stats.html
    ['nsfactory-skill-shelf-auth', 'ok'],          // skill-shelf.html
    ['nsfactory-sns-queue-auth', 'ok'],            // sns-queue.html
    ['nsfactory-buyers-auth', 'ok'],               // buyers.html
    ['nsfactory-ring-admin-auth', 'ok']            // order_estimate/admin.html
  ];
  var ROOM_TOKENS = ['kanri_auth_token', 'sakusen_auth_token', 'senryaku_auth_token'];

  // 読み込みのたびにログイン欄を出すページ（register.html）は、欄に入れてログインボタンの処理を呼ぶ
  function autoLoginForms(key) {
    document.addEventListener('DOMContentLoaded', function () {
      try {
        var input = document.getElementById('authInput');
        if (input && typeof window.checkAuth === 'function' && document.getElementById('authOverlay')) {
          input.value = key;
          window.checkAuth();
        }
      } catch (e) {}
    });
  }

  var rawSet = Storage.prototype.setItem;
  var rawRemove = Storage.prototype.removeItem;

  // 合言葉をサーバーで照合する。true=一致 / false=不一致 / 通信できない・想定外の応答のときは reject。
  // 不一致の応答は GAS が2秒待ってから返す（総当たり対策）。一致した値はこのページの間だけ覚えて再問い合わせしない。
  var okMemo = '';
  function nsfAdminVerify(pw) {
    var text = String(pw == null ? '' : pw);
    if (!text) return Promise.resolve(false);
    if (okMemo && okMemo === text) return Promise.resolve(true);
    var opt = { method: 'POST', body: JSON.stringify({ action: 'verify', adminKey: text }) };
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opt.signal = AbortSignal.timeout(25000);
    return fetch(GUARD_URL, opt).then(function (res) { return res.text(); }).then(function (body) {
      if (String(body).trim().charAt(0) === '<') throw new Error('unexpected response');
      var data = JSON.parse(body);
      if (!data || data.ok !== true || typeof data.valid !== 'boolean') throw new Error('unexpected response');
      if (data.valid) okMemo = text;
      return data.valid;
    });
  }
  window.nsfAdminVerify = nsfAdminVerify;

  // ---- 合言葉の入力欄（prompt() の代わり。2026-12-02） ----
  // prompt() の入力欄には iPhone・Mac のパスワード自動入力（キーチェーン）が出ず、毎回手で打つ必要があった。
  // <form> の中にユーザー名欄（画面には出さない・値は固定）とパスワード欄を置くと自動入力と保存の候補が出る。
  // ユーザー名を固定しておくと、合言葉を変えたとき「保存済みのパスワードを更新」になり、古い登録が増えない。
  // 照合もこの欄の中で行い、正しい合言葉のときだけ閉じて返す（間違った合言葉をキーチェーンに保存させない）。
  // 戻り値: 照合済みの合言葉。キャンセルなら null。
  var LOGIN_NAME = 'nsfactory-admin';
  window.NSF_ADMIN_LOGIN_NAME = LOGIN_NAME;
  function nsfAdminAsk(message) {
    return new Promise(function (resolve) {
      var old = document.getElementById('nsf-ask-admin');
      if (old) old.remove();
      var ov = document.createElement('div');
      ov.id = 'nsf-ask-admin';
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-modal', 'true');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(22,19,15,.72);display:flex;' +
        'align-items:center;justify-content:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;';
      var box = 'width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #d8d2c6;border-radius:8px;font-size:16px;';
      ov.innerHTML =
        '<form method="post" action="#" style="width:min(92vw,360px);background:#fff;border-radius:14px;padding:26px 24px;' +
        'box-shadow:0 20px 60px rgba(0,0,0,.4);text-align:center;color:#2a2520;">' +
          '<div style="font-size:13px;letter-spacing:.08em;color:#a07d3e;font-weight:700;">N\'s factory</div>' +
          '<p data-msg style="font-size:14px;margin:10px 0 16px;line-height:1.6;"></p>' +
          '<input name="username" type="text" autocomplete="username" tabindex="-1" aria-hidden="true" ' +
          'style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;">' +
          '<input name="password" type="password" autocomplete="current-password" placeholder="パスワード" style="' + box + '">' +
          '<div data-err style="min-height:18px;color:#c0392b;font-size:12px;margin:8px 0 4px;"></div>' +
          '<div style="display:flex;gap:8px;">' +
            '<button type="button" data-cancel style="flex:1;padding:12px;border:1px solid #d8d2c6;border-radius:8px;background:#fff;font-size:15px;">キャンセル</button>' +
            '<button type="submit" style="flex:1;padding:12px;border:none;border-radius:8px;background:#a07d3e;color:#fff;font-size:15px;font-weight:600;">ログイン</button>' +
          '</div>' +
        '</form>';
      var form = ov.querySelector('form');
      var user = form.elements.username;
      var pass = form.elements.password;
      var err = ov.querySelector('[data-err]');
      var btn = form.querySelector('button[type="submit"]');
      user.value = LOGIN_NAME;
      ov.querySelector('[data-msg]').textContent = message || '管理者パスワードを入力してください';
      var done = false;
      function finish(value) {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        resolve(value);
      }
      function onKey(ev) { if (ev.key === 'Escape') finish(null); }
      document.addEventListener('keydown', onKey, true);
      ov.querySelector('[data-cancel]').addEventListener('click', function () { finish(null); });
      var busy = false;
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (busy) return;
        var typed = pass.value;
        if (!typed) { err.textContent = 'パスワードを入力してください'; pass.focus(); return; }
        busy = true; btn.disabled = true; btn.textContent = '確認中…'; err.textContent = '';
        nsfAdminVerify(typed).then(function (valid) {
          if (valid === true) { finish(typed); return; }
          err.textContent = 'パスワードが違います';
          pass.value = ''; pass.focus();
        }, function () {
          err.textContent = '照合に失敗しました（通信できません。時間をおいてもう一度）';
        }).then(function () { busy = false; btn.disabled = false; btn.textContent = 'ログイン'; });
      });
      (document.body || document.documentElement).appendChild(ov);
      setTimeout(function () { try { pass.focus(); } catch (e) {} }, 30);
    });
  }
  window.nsfAdminAsk = nsfAdminAsk;
  window.NSF_ADMIN_AUTH_OK = AUTH_OK;

  function forgetThisPc() {
    try {
      rawRemove.call(ls, REMEMBER); rawRemove.call(ls, ASKED);
      SESSION_FLAGS.forEach(function (flag) { rawRemove.call(ss, flag[0]); });
      ROOM_TOKENS.forEach(function (name) { rawRemove.call(ls, name); });
    } catch (e) {}
  }
  window.nsfAdminForgetThisPc = forgetThisPc;

  // ---- URLでの操作（記憶を消す／聞き直す） ----
  try {
    var params = new URLSearchParams(location.search);
    if (params.get('forget-admin') === '1') {
      forgetThisPc();
      rawRemove.call(ss, KEY); rawRemove.call(ss, AUTH);
    }
    if (params.get('remember-admin') === '1') rawRemove.call(ls, ASKED);
  } catch (e) {}

  // ---- 1) 覚えてあれば、このタブを認証済みにする ----
  var saved = '';
  try { saved = ls.getItem(REMEMBER) || ''; } catch (e) {}
  if (saved) {
    try {
      if (!ss.getItem(KEY)) rawSet.call(ss, KEY, saved);
      if (ss.getItem(KEY) === saved) {
        if (ss.getItem(AUTH) !== AUTH_OK) rawSet.call(ss, AUTH, AUTH_OK);
        // 各ページが独自に持つ「このタブは認証済み」の印（ページ側のコードと同じ名前・同じ値）
        SESSION_FLAGS.forEach(function (flag) { rawSet.call(ss, flag[0], flag[1]); });
        // 幕僚室（24時間トークン方式）も通す
        ROOM_TOKENS.forEach(function (name) {
          rawSet.call(ls, name, JSON.stringify({ ok: true, exp: Date.now() + 24 * 60 * 60 * 1000 }));
        });
        autoLoginForms(saved);
      }
    } catch (e) {}
    // 合言葉が変わっていたら記憶を消してやり直す（古い合言葉のまま通過させない）。
    // サーバーが「不一致」と答えたときだけ消す（通信できないときは何もしない）
    nsfAdminVerify(saved).then(function (valid) {
      if (valid !== false) return;
      forgetThisPc();
      try { rawRemove.call(ss, KEY); rawRemove.call(ss, AUTH); } catch (e) {}
      location.reload();
    }, function () {});
  }

  // ---- 2) ログインの瞬間を捕まえて、このPCに覚えさせるか聞く ----
  Storage.prototype.setItem = function (name, value) {
    rawSet.apply(this, arguments);
    try {
      if (this !== ss || name !== KEY || !value) return;
      var text = String(value);
      if (ls.getItem(REMEMBER) === text) return;
      nsfAdminVerify(text).then(function (valid) {
        if (valid !== true) return;                          // 間違った合言葉は覚えない
        if (ls.getItem(REMEMBER)) { rawSet.call(ls, REMEMBER, text); return; }   // すでに覚えさせているPCは更新だけ
        if (ls.getItem(ASKED) === 'no') return;
        setTimeout(function () {
          var ok = window.confirm(
            'この端末（このブラウザ）に管理者の合言葉を覚えさせますか？\n\n' +
            'OK：次回から、すべての管理者ページで入力が要らなくなります。\n' +
            'キャンセル：今までどおり、タブごとに入力します。\n\n' +
            '※ 共用のPCやスマホでは「キャンセル」を選んでください。'
          );
          try { rawSet.call(ls, ok ? REMEMBER : ASKED, ok ? text : 'no'); } catch (e) {}
        }, 400);
      }, function () {});   // 通信できないときは何もしない（次回のログインで再び聞く）
    } catch (e) {}
  };

  // ---- 3) ページ側が管理者モードを解除したら、このPCの記憶も消す ----
  Storage.prototype.removeItem = function (name) {
    rawRemove.apply(this, arguments);
    try { if (this === ss && name === KEY) forgetThisPc(); } catch (e) {}
  };
})();
