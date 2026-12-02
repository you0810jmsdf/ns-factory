// 神社巡りノートの note 記事を見分ける部品（note.html と hitsuki/shrine-articles.html で共用）。
// 題名では判断せず、神社データ（shrine-note/shrines.json）に登録された記事URLで見分ける。
// 記事URLを入れる項目を増やしたら、FIELDS にも足す。
(function () {
  var FIELDS = ['article_url', 'article_url_en', 'extra_articles'];

  // 公開直後などに一時的に読み込みが失敗することがあるので、少し待って取り直す（最大2回）
  var WAITS = [800, 2500];

  function getJson(url, tried) {
    // 神社データは大きいので、ふだんは「変わっていれば取る」。取り直しの回は手元の控えを使わない
    return fetch(url, { cache: tried ? 'reload' : 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .catch(function (e) {
        if (tried >= WAITS.length) throw e;
        return new Promise(function (resolve) { setTimeout(resolve, WAITS[tried]); })
          .then(function () { return getJson(url, tried + 1); });
      });
  }

  // 戻り値：{ note の記事キー: true }
  window.nsfShrineArticleKeys = function (jsonUrl) {
    return getJson(jsonUrl, 0)
      .then(function (d) {
        var keys = {};
        (d.shrines || d).forEach(function (s) {
          FIELDS.forEach(function (f) {
            (JSON.stringify(s[f] || '').match(/\/n\/n[0-9a-f]+/g) || []).forEach(function (m) {
              keys[m.slice(3)] = true;
            });
          });
        });
        return keys;
      });
  };
})();
