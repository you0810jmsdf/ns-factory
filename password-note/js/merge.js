// 重複カードの検出と統合（計算だけ。画面・保存・同期・削除の墓標は app.js 側）
//
// 検出: 各カードの「最新のパスワード」が同じものを組にする（空のパスワードは対象外）。
//       名前が同じもの（全角半角・空白・大小文字の違いと「（古い？）」「(旧)」のような新旧の書き添えを除いて同じ）も組にする。
// 今のパスワード: パスワードの行（初期設定・変更）のうち日付が最新の行。同じ日付なら、あとに足した行（配列の後ろ）。
// 統合: 残すカードに、ほかのカードの履歴を日付順に合体する。
//   - 履歴は1行も捨てない（同じ内容の行だけ1行にまとめる）。
//   - サービス名・URL・担当・概要が違えば、履歴に「統合」のメモ行（種別 other）として残す。
//   - 残すカードの URL・担当・概要が空なら、ほかのカードの値で埋める。
//   - 消えるカードの全内容は、残すカードの mergedFrom に控える（金庫の中・暗号化されたまま）。
const EntryMerge = (() => {
  const NOTE_FIELD_MAX = 300;

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  const PW_TYPES = ['initial', 'change', 'create', 'update'];
  function isPwRow(h) { return !!h && PW_TYPES.includes(h.type); }

  // 履歴を新しい順に（コピー）。同じ日付なら、あとに足した行を新しいとみなす。
  // ⛔ 2026-12-02 まで同じ日付は配列の前（古い方）が先に来て、同じ日に変えると古いパスワードが「今の」扱いになっていた。
  function newestFirst(history) {
    return (history || []).map((h, i) => ({ h, i }))
      .sort((a, b) => (new Date(b.h.date) - new Date(a.h.date)) || (b.i - a.i))
      .map(x => x.h);
  }

  // 今のパスワードの行（無ければ null）
  function latestCreds(entry) {
    return newestFirst(entry && entry.history).find(isPwRow) || null;
  }

  // 今のパスワードの行の位置（履歴の配列の添字。無ければ -1）
  function latestCredsIndex(history) {
    const row = latestCreds({ history });
    return row ? (history || []).indexOf(row) : -1;
  }

  // 名前の照合キー。全角半角・空白・大文字小文字の違いと、かっこ書きの新旧の書き添え
  // （「（古い？）」「(旧)」「【新】」「[old]」など）を外す。「Google（仕事）」と「Google（個人）」は別のまま。
  const MARK_RE = /[(\[【〔〈<][^)\]】〕〉>]*?(?:古|旧|新|old|new|削除|不要|使わない|予備|仮|\?)[^)\]】〕〉>]*[)\]】〕〉>]/gi;
  function nameKey(title) {
    return String(title || '').normalize('NFKC').replace(MARK_RE, '').replace(/\s+/g, '').toLowerCase();
  }

  // かっこ書きの新旧の書き添えが付いているか（「（古い？）CALENDAR_API_KEY」など）
  function hasMark(title) {
    MARK_RE.lastIndex = 0;
    const r = MARK_RE.test(String(title || '').normalize('NFKC'));
    MARK_RE.lastIndex = 0;
    return r;
  }

  function sortGroups(list) {
    return list.sort((a, b) => b.length - a.length || String(a[0].title || '').localeCompare(String(b[0].title || ''), 'ja'));
  }

  // 名前が同じ組（2枚以上）
  function nameGroups(entries) {
    const map = new Map();
    for (const e of entries || []) {
      const k = nameKey(e.title);
      if (!k) continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(e);
    }
    return sortGroups([...map.values()].filter(list => list.length >= 2));
  }

  // 統合の候補。{ reason: 'name' | 'password', entries }。名前が同じ組を先に出す（古い登録の残りの可能性が高い）。
  // パスワードの組が、どれか1つの名前の組にすっかり含まれるなら出さない（名前の組でまとめて統合できる）。
  function candidates(entries, getCreds) {
    const out = nameGroups(entries).map(list => ({ reason: 'name', entries: list }));
    const nameSets = out.map(g => new Set(g.entries.map(e => e.id)));
    for (const list of groups(entries, getCreds)) {
      if (nameSets.some(set => list.every(e => set.has(e.id)))) continue;
      out.push({ reason: 'password', entries: list });
    }
    return out;
  }

  // 新しく作ろうとしたカード incoming を、同じ名前の既存のカード target に取り込む（パスワードの更新として）。
  // incoming のパスワードの行は「パスワード変更」として後ろに足す＝今のパスワードになり、target の古いパスワードは過去の履歴に下がる。
  // 何も捨てない。target の URL・担当・概要が空なら incoming の値で埋める。戻り値は新しい target（元は変えない）。
  function absorb(target, incoming, ctx) {
    const out = clone(target);
    out.history = out.history || [];
    const ids = new Set(out.history.map(h => h.id));
    for (const h of incoming.history || []) {
      const empty = !String(h.username || '').trim() && !String(h.password || '').trim() && !String(h.note || '').trim();
      if (empty) continue;   // 新規作成の空の初期行は足さない
      const row = clone(h);
      if (row.type === 'initial' || row.type === 'create') row.type = 'change';
      if (!row.id || ids.has(row.id)) row.id = ctx.uuid();
      ids.add(row.id);
      out.history.push(row);
    }
    for (const f of ['url', 'owner', 'description']) {
      if (!String(out[f] || '').trim() && String(incoming[f] || '').trim()) out[f] = incoming[f];
    }
    // 「（古い？）」などの書き添えが付いた名前に新しいパスワードを入れたら、書き添えの無い名前に直す（紛らわしさを残さない）
    if (hasMark(out.title) && String(incoming.title || '').trim() && !hasMark(incoming.title)) out.title = String(incoming.title).trim();
    out.updatedAt = ctx.now();
    return out;
  }

  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  // 最新のパスワードが同じ組（2枚以上）。getCreds は app.js の getLatestCreds
  function groups(entries, getCreds) {
    const map = new Map();
    for (const e of entries || []) {
      const c = getCreds(e);
      const pw = c && c.password;
      if (!pw) continue;
      if (!map.has(pw)) map.set(pw, []);
      map.get(pw).push(e);
    }
    return [...map.values()]
      .filter(list => list.length >= 2)
      .sort((a, b) => b.length - a.length || String(a[0].title || '').localeCompare(String(b[0].title || ''), 'ja'));
  }

  function rowKey(h) {
    return [h.date || '', h.type || '', h.username || '', h.password || '', h.note || ''].join('\u0001');
  }

  // entries のうち keepId を残して合体する。戻り値 { merged, removedIds }
  function merge(entries, keepId, ctx) {
    const keep = entries.find(e => e.id === keepId);
    if (!keep) throw new Error('残すカードが見つかりません');
    const others = entries.filter(e => e.id !== keepId);
    if (others.length === 0) throw new Error('統合するカードがありません');
    const nowIso = ctx.now();
    const today = nowIso.slice(0, 10);

    const merged = clone(keep);
    const originals = others.map(clone);

    const seenKeys = new Set();
    const seenIds = new Set();
    const rows = [];
    const rowCard = new Map();   // 行 → 元のカードの更新日時（同じ日付の並べ方に使う）
    let curCard = '';
    const addRow = h => {
      if (!h) return null;
      const k = rowKey(h);
      if (seenKeys.has(k)) return null;
      seenKeys.add(k);
      const row = clone(h);
      if (!row.id || seenIds.has(row.id)) row.id = ctx.uuid();
      seenIds.add(row.id);
      rows.push(row);
      rowCard.set(row, curCard);
      return row;
    };
    curCard = String(keep.updatedAt || '');
    (keep.history || []).forEach(addRow);

    const noteRows = [];
    for (const o of originals) {
      // 元に戻すために、このカードから足した行のID・埋めた項目・メモ行のIDを控える
      o._undo = { addedRowIds: [], filled: [], noteRowId: '' };
      curCard = String(o.updatedAt || '');
      (o.history || []).forEach(h => { const r = addRow(h); if (r) o._undo.addedRowIds.push(r.id); });
      const diffs = [];
      for (const [field, label] of [['url', 'URL'], ['owner', '担当'], ['description', '説明']]) {
        const mine = String(merged[field] || '').trim();
        const theirs = String(o[field] || '').trim();
        if (!theirs) continue;
        if (!mine) { merged[field] = theirs; o._undo.filled.push(field); }   // 空なら埋める（情報は増えるだけ）
        else if (mine !== theirs) diffs.push(`${label}: ${clip(theirs, NOTE_FIELD_MAX)}`);
      }
      const title = String(o.title || '').trim();
      const titleDiff = title && title !== String(merged.title || '').trim();
      o._undo.noteRowId = ctx.uuid();
      noteRows.push({
        id: o._undo.noteRowId, date: today, type: 'other', username: '', password: '',
        note: `統合：同じ${ctx.reason === 'name' ? '名前' : 'パスワード'}の「${clip(title || '(名称なし)', 80)}」をこのカードに統合しました` +
          (titleDiff || diffs.length ? '。統合前の違い → ' + [titleDiff ? `サービス名: ${clip(title, 80)}` : '', ...diffs].filter(Boolean).join(' ／ ') : '')
      });
    }

    // 日付の古い順（日付なしは先頭）。同じ日付は、更新の古いカードの行を先に（あとに更新したカードの値が今のパスワードになる）、
    // 同じカードの中は元の順を保つ
    const indexed = rows.map((r, i) => ({ r, i, c: rowCard.get(r) }));
    indexed.sort((a, b) => String(a.r.date || '').localeCompare(String(b.r.date || '')) || a.c.localeCompare(b.c) || a.i - b.i);
    merged.history = indexed.map(x => x.r).concat(noteRows);

    const created = [keep, ...others].map(e => e.createdAt).filter(Boolean).sort()[0];
    if (created) merged.createdAt = created;
    merged.updatedAt = nowIso;
    merged.mergedFrom = (Array.isArray(keep.mergedFrom) ? clone(keep.mergedFrom) : [])
      .concat(originals.map(o => { const u = o._undo; delete o._undo; return Object.assign(o, { mergedAt: nowIso, addedRowIds: u.addedRowIds, filled: u.filled, noteRowId: u.noteRowId }); }));

    return { merged, removedIds: others.map(e => e.id) };
  }

  const META_KEYS = ['mergedAt', 'addedRowIds', 'filled', 'noteRowId'];

  // 統合済みのカード keepId の控え mergedFrom から removedId を別のカードに戻す。
  // 戻り値 { keep, restored }。keep は統合で足した履歴行・メモ行・埋めた項目を外したカード。
  // 控えに行IDが無い古い統合（このボタンより前）は、履歴はそのまま残し（捨てない）、カードだけ戻す。
  function unmerge(entries, keepId, removedId, ctx) {
    const orig = entries.find(e => e.id === keepId);
    if (!orig) throw new Error('統合したカードが見つかりません');
    const item = (orig.mergedFrom || []).find(o => o.id === removedId);
    if (!item) throw new Error('戻す控えが見つかりません');
    const nowIso = ctx.now();

    const restored = clone(item);
    META_KEYS.forEach(k => delete restored[k]);
    if (entries.some(e => e.id === restored.id)) restored.id = ctx.uuid();
    restored.updatedAt = nowIso;

    const keep = clone(orig);
    const drop = new Set([...(item.addedRowIds || []), item.noteRowId].filter(Boolean));
    keep.history = (keep.history || []).filter(h => !drop.has(h.id));
    for (const f of item.filled || []) {
      if (String(keep[f] || '').trim() === String(item[f] || '').trim()) keep[f] = '';
    }
    keep.mergedFrom = (keep.mergedFrom || []).filter(o => o.id !== removedId);
    if (keep.mergedFrom.length === 0) delete keep.mergedFrom;
    keep.updatedAt = nowIso;
    return { keep, restored };
  }

  return { groups, nameGroups, candidates, merge, unmerge, absorb, newestFirst, latestCreds, latestCredsIndex, nameKey, hasMark, isPwRow };
})();
