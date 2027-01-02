// 同じパスワードのカードの検出と統合（merge.js）の試験。ダミー値のみ。
// 実行: node --test password-note/test/merge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../js/merge.js', import.meta.url), 'utf8');
const RawMerge = vm.runInNewContext(src + '\n;EntryMerge', {});
// vm 内で作られた配列は deepStrictEqual で型が違うと見なされるので、結果は通常のオブジェクトに直して比べる
const plain = v => JSON.parse(JSON.stringify(v));
const EntryMerge = {
  groups: (...a) => plain(RawMerge.groups(...a)),
  nameGroups: (...a) => plain(RawMerge.nameGroups(...a)),
  candidates: (...a) => plain(RawMerge.candidates(...a)),
  merge: (...a) => plain(RawMerge.merge(...a)),
  unmerge: (...a) => plain(RawMerge.unmerge(...a)),
  absorb: (...a) => plain(RawMerge.absorb(...a)),
};

// app.js の getLatestCreds は EntryMerge.latestCreds をそのまま使う
const getLatestCreds = e => RawMerge.latestCreds(e);

let n = 0;
const ctx = { now: () => '2026-11-17T12:00:00.000Z', uuid: () => 'new-' + (++n) };
const row = (id, date, type, username, password, note = '') => ({ id, date, type, username, password, note });

const A = {
  id: 'a', type: 'website', title: 'Google', owner: '', url: 'https://example.test/g', description: '',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z',
  history: [row('h1', '2026-01-01', 'initial', 'me@example.test', 'PW-SAME'), row('h2', '2026-03-01', 'other', '', '', '2段階認証あり')]
};
const B = {
  id: 'b', type: 'service', title: 'YouTube 家族アルバム', owner: '父', url: 'https://example.test/y', description: '家族用',
  createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z',
  history: [row('h1', '2026-02-01', 'initial', 'me@example.test', 'PW-OLD'), row('h9', '2026-11-10', 'change', 'me@example.test', 'PW-SAME', '変更')]
};
const C = { id: 'c', title: 'Other', history: [row('x', '2026-01-01', 'initial', 'u', 'PW-DIFF')] };
const D = { id: 'd', title: 'NoPw', history: [row('y', '2026-01-01', 'initial', 'u', '')] };

test('最新のパスワードが同じ組だけを返す（空・古い履歴だけ一致は除く）', () => {
  const g = EntryMerge.groups([A, B, C, D], getLatestCreds);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map(e => e.id).sort(), ['a', 'b']);
});

test('1枚だけ・パスワードなしでは組にならない', () => {
  assert.equal(EntryMerge.groups([C, D], getLatestCreds).length, 0);
  assert.equal(EntryMerge.groups([], getLatestCreds).length, 0);
});

test('合体: 履歴は1行も捨てず、日付順に並び、最新のパスワードが保たれる', () => {
  const { merged, removedIds } = EntryMerge.merge([A, B], 'a', ctx);
  assert.deepEqual(removedIds, ['b']);
  assert.equal(merged.id, 'a');
  assert.equal(merged.title, 'Google');
  const pws = merged.history.filter(h => h.password).map(h => h.password);
  assert.deepEqual(pws, ['PW-SAME', 'PW-OLD', 'PW-SAME']);      // 日付順（1/1, 2/1, 11/10）
  assert.equal(getLatestCreds(merged).password, 'PW-SAME');
  assert.ok(merged.history.some(h => h.note === '2段階認証あり'));
  // 元 2 + 3(重複なし) + 統合メモ 1
  assert.equal(merged.history.length, 2 + 2 + 1);
});

test('同じ id の履歴行は別の id に振り直す（衝突しない）', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  const ids = merged.history.map(h => h.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('同じ内容の履歴行は1行にまとめる', () => {
  const X = { id: 'x1', title: 'X', history: [row('p', '2026-05-01', 'initial', 'u', 'PW-SAME')] };
  const Y = { id: 'y1', title: 'Y', history: [row('q', '2026-05-01', 'initial', 'u', 'PW-SAME')] };
  const { merged } = EntryMerge.merge([X, Y], 'x1', ctx);
  assert.equal(merged.history.filter(h => h.type === 'initial').length, 1);
});

test('空欄は埋め、違う値は統合メモに残す', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  assert.equal(merged.owner, '父');                    // 空だったので埋めた
  assert.equal(merged.description, '家族用');          // 同上
  assert.equal(merged.url, 'https://example.test/g');  // 残すカードの値を優先
  const memo = merged.history.find(h => h.type === 'other' && h.note.startsWith('統合：'));
  assert.ok(memo.note.includes('YouTube 家族アルバム'));
  assert.ok(memo.note.includes('URL: https://example.test/y'));
  assert.ok(!memo.note.includes('PW-'));               // パスワードはメモに書かない
  assert.equal(memo.password, '');
});

test('消えるカードの全内容を mergedFrom に控える（元の履歴・パスワードごと）', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  assert.equal(merged.mergedFrom.length, 1);
  assert.equal(merged.mergedFrom[0].id, 'b');
  assert.equal(merged.mergedFrom[0].title, 'YouTube 家族アルバム');
  assert.equal(merged.mergedFrom[0].history.length, 2);
  assert.equal(merged.mergedFrom[0].mergedAt, '2026-11-17T12:00:00.000Z');
});

test('作成日は最も古いもの・更新日は今', () => {
  const { merged } = EntryMerge.merge([A, B], 'b', ctx);
  assert.equal(merged.createdAt, '2026-01-01T00:00:00.000Z');
  assert.equal(merged.updatedAt, '2026-11-17T12:00:00.000Z');
  assert.equal(merged.id, 'b');
});

test('3枚の統合・入力は書き換えない', () => {
  const Z = { id: 'z', title: 'Z', history: [row('z1', '2026-08-01', 'initial', 'u', 'PW-SAME')] };
  const before = JSON.stringify([A, B, Z]);
  const { merged, removedIds } = EntryMerge.merge([A, B, Z], 'a', ctx);
  assert.deepEqual(removedIds.sort(), ['b', 'z']);
  assert.equal(merged.mergedFrom.length, 2);
  assert.equal(JSON.stringify([A, B, Z]), before);
});

test('すでに統合したカードへさらに統合しても過去の控えが残る', () => {
  const first = EntryMerge.merge([A, B], 'a', ctx).merged;
  const Z = { id: 'z', title: 'Z', history: [row('z1', '2026-08-01', 'initial', 'u', 'PW-SAME')] };
  const second = EntryMerge.merge([first, Z], 'a', ctx).merged;
  assert.deepEqual(second.mergedFrom.map(o => o.id), ['b', 'z']);
});

test('残すカードが無い・相手が無いときは例外', () => {
  assert.throws(() => EntryMerge.merge([A, B], 'nope', ctx));
  assert.throws(() => EntryMerge.merge([A], 'a', ctx));
});

test('元に戻す: 統合で足した行・メモ行・埋めた項目が外れ、相手が別カードに戻る', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  const { keep, restored } = EntryMerge.unmerge([merged], 'a', 'b', ctx);
  assert.deepEqual(keep.history, A.history);           // 統合前のAの履歴と同じ
  assert.equal(keep.owner, '');                        // 統合で埋めた担当は空に戻る
  assert.equal(keep.description, '');
  assert.equal(keep.mergedFrom, undefined);
  assert.equal(restored.id, 'b');
  assert.deepEqual(restored.history, B.history);       // Bの履歴は丸ごと戻る（パスワード行も）
  assert.equal(restored.owner, '父');
  assert.equal(restored.mergedAt, undefined);          // 控えの印は残らない
  assert.equal(restored.addedRowIds, undefined);
  assert.equal(restored.updatedAt, ctx.now());
});

test('元に戻す: 同じ内容でまとめられた行は残すカードの元の行なので外さない', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  // B の h1 は A の h1 と中身が違うので追加、A にある行は重複しない。ここでは同内容の行を持つ C を使う
  const C2 = { id: 'c2', title: 'A2', history: [row('q', '2026-01-01', 'initial', 'me@example.test', 'PW-SAME')] };
  const m2 = EntryMerge.merge([A, C2], 'a', ctx).merged;
  const { keep, restored } = EntryMerge.unmerge([m2], 'a', 'c2', ctx);
  assert.deepEqual(keep.history, A.history);
  assert.equal(restored.history.length, 1);
});

test('元に戻す: 3枚統合から1枚だけ戻しても、残りの控えは残る', () => {
  const Z = { id: 'z', title: 'Z', history: [row('z1', '2026-08-01', 'initial', 'u', 'PW-SAME')] };
  const { merged } = EntryMerge.merge([A, B, Z], 'a', ctx);
  const { keep, restored } = EntryMerge.unmerge([merged], 'a', 'z', ctx);
  assert.deepEqual(keep.mergedFrom.map(o => o.id), ['b']);
  assert.equal(restored.id, 'z');
  assert.equal(keep.history.some(h => h.id === 'z1'), false);
  assert.equal(keep.history.some(h => h.id === 'h9'), true);   // B から足した行は残る
});

test('元に戻す: 同じIDのカードが既にあれば新しいIDで戻す', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  const { restored } = EntryMerge.unmerge([merged, { id: 'b', title: 'new b', history: [] }], 'a', 'b', ctx);
  assert.notEqual(restored.id, 'b');
});

test('元に戻す: 行IDの控えが無い古い統合でも履歴は捨てずにカードだけ戻す', () => {
  const { merged } = EntryMerge.merge([A, B], 'a', ctx);
  merged.mergedFrom.forEach(o => { delete o.addedRowIds; delete o.noteRowId; delete o.filled; });
  const { keep, restored } = EntryMerge.unmerge([merged], 'a', 'b', ctx);
  assert.equal(keep.history.length, merged.history.length);
  assert.equal(restored.id, 'b');
});

test('元に戻す: 控えが無ければ例外', () => {
  assert.throws(() => EntryMerge.unmerge([A], 'a', 'b', ctx));
  assert.throws(() => EntryMerge.unmerge([A], 'nope', 'b', ctx));
});

// ── 今のパスワード・名前の重複（2026-12-02）──

test('今のパスワード: 同じ日付なら、あとに足した行が今のパスワード（古い値を返さない）', () => {
  const E = { id: 'e', title: 'Admin', history: [
    row('r1', '2026-12-02', 'initial', 'u', 'PW-OLD'),
    row('r2', '2026-12-02', 'other', '', '', 'メモ'),
    row('r3', '2026-12-02', 'change', 'u', 'PW-NEW'),
  ] };
  assert.equal(getLatestCreds(E).password, 'PW-NEW');
  assert.equal(RawMerge.latestCredsIndex(E.history), 2);
  // 日付が新しい行は、配列の前にあっても今のパスワード
  const F = { id: 'f', title: 'F', history: [row('s2', '2026-12-02', 'change', 'u', 'PW-NEW'), row('s1', '2026-10-01', 'initial', 'u', 'PW-OLD')] };
  assert.equal(getLatestCreds(F).password, 'PW-NEW');
  assert.equal(getLatestCreds({ history: [row('m', '2026-01-01', 'other', '', '', 'x')] }), null);
});

test('名前の照合: 全角半角・空白・大小文字と「（古い？）」などの書き添えを除いて比べる', () => {
  const k = t => RawMerge.nameKey(t);
  assert.equal(k('（古い？）CALENDAR_API_KEY'), k('CALENDAR_API_KEY'));
  assert.equal(k('calendar_api_key (旧)'), k('ＣＡＬＥＮＤＡＲ＿API_KEY'));
  assert.equal(k('【新】 Amazon'), k('amazon'));
  assert.notEqual(k('Google（仕事）'), k('Google（個人）'));   // 書き分けは別のカードのまま
  assert.equal(RawMerge.hasMark('（古い？）CALENDAR_API_KEY'), true);
  assert.equal(RawMerge.hasMark('CALENDAR_API_KEY'), false);
});

const OLD = { id: 'old', title: '（古い？）CALENDAR_API_KEY', owner: '祐樹', url: '', description: '', updatedAt: '2026-12-02T00:00:00.000Z',
  history: [row('o1', '2026-10-06', 'initial', '', 'PW-A')] };
const NEW = { id: 'new', title: 'CALENDAR_API_KEY', owner: '', url: '', description: '管理者モード', updatedAt: '2026-11-01T00:00:00.000Z',
  history: [row('n1', '2026-11-01', 'initial', '', 'PW-B')] };

test('名前が同じ組を見つけ、候補では名前の組を先に出す（同じ顔ぶれは1組）', () => {
  const g = EntryMerge.nameGroups([OLD, NEW, C]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map(e => e.id).sort(), ['new', 'old']);
  const SAMEPW = { id: 'same', title: 'calendar_api_key', history: [row('z', '2026-11-01', 'initial', '', 'PW-B')] };
  const c = EntryMerge.candidates([OLD, NEW, SAMEPW, A, B], getLatestCreds);
  assert.equal(c[0].reason, 'name');
  assert.deepEqual(c[0].entries.map(e => e.id).sort(), ['new', 'old', 'same']);
  assert.ok(c.some(x => x.reason === 'password' && x.entries.map(e => e.id).sort().join() === 'a,b'));
  assert.equal(c.filter(x => x.entries.map(e => e.id).sort().join() === 'new,same').length, 0);   // 名前の組に含まれる
});

test('名前の統合: いちばん新しいパスワードが今のパスワードになり、古いパスワードは履歴に残る', () => {
  const { merged, removedIds } = EntryMerge.merge([OLD, NEW], 'new', { ...ctx, reason: 'name' });
  assert.deepEqual(removedIds, ['old']);
  assert.equal(merged.title, 'CALENDAR_API_KEY');
  assert.equal(getLatestCreds(merged).password, 'PW-B');
  assert.ok(merged.history.some(h => h.password === 'PW-A'));   // 消さない
  assert.equal(merged.owner, '祐樹');
  const memo = merged.history.find(h => h.type === 'other' && h.note.startsWith('統合：'));
  assert.ok(memo.note.startsWith('統合：同じ名前の'));
});

test('新規の同名カードを既存カードへ取り込む: パスワードの更新になり、何も捨てない', () => {
  const incoming = { id: 'tmp', title: 'calendar_api_key', owner: '', url: 'https://example.test/admin', description: '',
    history: [row('i1', '2026-12-02', 'initial', '', 'PW-C'), row('i2', '2026-12-02', 'initial', '', '', '')] };
  const out = EntryMerge.absorb(NEW, incoming, ctx);
  assert.equal(out.id, 'new');
  assert.equal(out.title, 'CALENDAR_API_KEY');
  assert.equal(out.history.length, 2);                       // 空の行は足さない
  assert.equal(out.history[1].type, 'change');               // 初期設定 → パスワード変更
  assert.equal(getLatestCreds(out).password, 'PW-C');
  assert.ok(out.history.some(h => h.password === 'PW-B'));   // 前のパスワードは履歴に残る
  assert.equal(out.url, 'https://example.test/admin');       // 空なら埋める
  assert.equal(out.description, '管理者モード');              // あれば変えない
  assert.equal(NEW.history.length, 1);                       // 元のカードは変えない
});

test('同じ日に作って同じ日に取り込んでも、取り込んだ値が今のパスワード', () => {
  const T = { id: 't', title: 'X', history: [row('t1', '2026-12-02', 'initial', '', 'PW-OLD')] };
  const out = EntryMerge.absorb(T, { history: [row('t2', '2026-12-02', 'initial', '', 'PW-NEW')] }, ctx);
  assert.equal(getLatestCreds(out).password, 'PW-NEW');
});

test('名前の統合: 同じ日付の行は、あとに更新したカードの値が今のパスワード', () => {
  const P = { id: 'p', title: '（古い？）KEY', updatedAt: '2026-12-02T01:00:00.000Z', history: [row('p1', '2026-12-02', 'change', '', 'PW-1')] };
  const Q = { id: 'q', title: 'KEY', updatedAt: '2026-12-02T05:00:00.000Z', history: [row('q1', '2026-12-02', 'initial', '', 'PW-2')] };
  assert.equal(getLatestCreds(EntryMerge.merge([P, Q], 'q', { ...ctx, reason: 'name' }).merged).password, 'PW-2');
  assert.equal(getLatestCreds(EntryMerge.merge([P, Q], 'p', { ...ctx, reason: 'name' }).merged).password, 'PW-2');
});

test('書き添え付きの名前のカードに新しいパスワードを取り込むと、書き添えの無い名前に直す', () => {
  const out = EntryMerge.absorb(OLD, { title: 'CALENDAR_API_KEY', history: [row('k', '2026-12-02', 'initial', '', 'PW-Z')] }, ctx);
  assert.equal(out.title, 'CALENDAR_API_KEY');
  assert.equal(EntryMerge.absorb(NEW, { title: '（旧）CALENDAR_API_KEY', history: [] }, ctx).title, 'CALENDAR_API_KEY');
});
