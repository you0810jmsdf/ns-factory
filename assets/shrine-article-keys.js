// 神社巡りノートの note 記事を見分ける部品（note.html と hitsuki/shrine-articles.html で共用）。
// 題名では判断せず、神社データ（shrine-note/shrines.json）に登録された記事URLで見分ける。
// 記事URLを入れる項目を増やしたら、FIELDS にも足す。
(function () {
  var FIELDS = ['article_url', 'article_url_en', 'extra_articles'];

  // 戻り値：{ note の記事キー: true }
  window.nsfShrineArticleKeys = function (jsonUrl) {
    // 神社データは大きいので、毎回は取り直さず「変わっていれば取る」にする
    return fetch(jsonUrl, { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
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
