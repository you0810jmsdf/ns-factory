// ============================================================
// nsf-crypt.js — 公開サイトに置く「原価の記録」を、管理者の合言葉で暗号化・復号する（2026-12-02 事業主決定A）
//
// 対象：order_estimate/work-materials.enc.json（作品ごとの材料）・work-hours.enc.json（製作時間）・
//       leather-ledger.enc.json（革の仕入れ台帳）。合言葉を知らない人には、意味のない文字の列にしか見えない。
// 方式：AES-256-GCM。鍵は合言葉から PBKDF2-SHA256（60万回）で作る。塩はファイルごとに1つ（書き直しても同じ塩・毎回新しい IV）。
// 同じ形を PC 側の tools/nsf_crypt.py（Python）でも読み書きできる。
// 合言葉を変えたら、tools/nsf_crypt.py rekey で全ファイルを新しい合言葉で暗号化し直すこと（しないと開けなくなる）。
// ============================================================
(function (g) {
  'use strict';
  var ITER = 600000;
  var te = new TextEncoder(), td = new TextDecoder();
  var cache = {};
  function b64(u) { var s = ''; for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function key(pass, salt, iter) {
    var id = iter + ':' + salt + ':' + pass;
    if (cache[id]) return cache[id];
    var base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
    cache[id] = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return cache[id];
  }
  function isEnc(o) { return !!(o && o.nsfEnc === 1 && o.ct && o.iv && o.salt); }
  // prev（前の暗号文のオブジェクト）を渡すと、同じ塩・回数で書き直す
  async function encrypt(text, pass, prev) {
    if (!pass) throw new Error('合言葉が読めません。管理者ページで合言葉を入れ直してください');
    var salt = prev && prev.salt ? prev.salt : b64(crypto.getRandomValues(new Uint8Array(16)));
    var iter = prev && prev.iter ? Number(prev.iter) : ITER;
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await key(pass, salt, iter), te.encode(text)));
    return JSON.stringify({ _comment: '暗号化した記録（N\'s factory 管理者用）。assets/js/nsf-crypt.js・tools/nsf_crypt.py で読み書きする',
      nsfEnc: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: iter, salt: salt, iv: b64(iv), ct: b64(ct) }, null, 1) + '\n';
  }
  async function decrypt(o, pass) {
    if (!pass) throw new Error('合言葉が読めません。管理者ページで合言葉を入れ直してください');
    try {
      var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await key(pass, o.salt, Number(o.iter)), unb64(o.ct));
      return td.decode(pt);
    } catch (e) { throw new Error('合言葉が違うため、暗号化した記録を開けません（合言葉を変えた後なら、暗号化し直しが必要です）'); }
  }
  // 管理者の合言葉（admin-gate.js / admin-remember.js がタブに入れる平文）
  function adminPass() { try { return sessionStorage.getItem('nsf_admin_key') || ''; } catch (e) { return ''; } }
  g.NSFCrypt = { encrypt: encrypt, decrypt: decrypt, isEnc: isEnc, adminPass: adminPass };
})(window);
