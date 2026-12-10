// 不具合記録の保存先（共有フォルダ）。Chrome・Edge の「フォルダを選ぶ」で、OneDrive の中のフォルダをいちど選ぶと、次からそこへ直接保存する（ほかの PC からも同じフォルダを見られる）。
// 選んだフォルダは IndexedDB に覚える（ほかのデータとは別の入れ物）。使えない環境（Firefox・Safari など）では、呼び出し側が通常のダウンロードにもどす。
/** 共有する約束のフォルダ名（OneDrive の中に作ってある）。選んだフォルダがこの名前でなければ、「共有されない場所かもしれない」と知らせる。 */
export const BUGDIR_NAME = 'NsCAD_不具合記録';
const BUGDIR_DB = 'leather-cad-bugdir', BUGDIR_STORE = 'handles', BUGDIR_KEY = 'dir';
let bugdirMemory = null; /* IndexedDB が無い環境では、ページを開いている間だけ覚える */
function openBugdirDb() { return new Promise(resolve => { if (typeof indexedDB === 'undefined') return resolve(null); const req = indexedDB.open(BUGDIR_DB, 1); req.onupgradeneeded = () => req.result.createObjectStore(BUGDIR_STORE); req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(null); }); }
/** 覚えているフォルダ（なければ null）。 */
export async function getSavedDir() {
  const db = await openBugdirDb(); if (!db) return bugdirMemory;
  return new Promise(resolve => { const tx = db.transaction(BUGDIR_STORE, 'readonly'), req = tx.objectStore(BUGDIR_STORE).get(BUGDIR_KEY); req.onsuccess = () => resolve(req.result || null); req.onerror = () => resolve(null); });
}
export async function setSavedDir(handle) {
  bugdirMemory = handle; const db = await openBugdirDb(); if (!db) return;
  await new Promise(resolve => { const tx = db.transaction(BUGDIR_STORE, 'readwrite'); tx.objectStore(BUGDIR_STORE).put(handle, BUGDIR_KEY); tx.oncomplete = resolve; tx.onerror = resolve; });
}
export async function clearSavedDir() { bugdirMemory = null; const db = await openBugdirDb(); if (!db) return; await new Promise(resolve => { const tx = db.transaction(BUGDIR_STORE, 'readwrite'); tx.objectStore(BUGDIR_STORE).delete(BUGDIR_KEY); tx.oncomplete = resolve; tx.onerror = resolve; }); }
/** このブラウザで、フォルダを選んで直接保存できるか。 */
export const canPickDir = (win = globalThis) => typeof win.showDirectoryPicker === 'function';
/** p が ms ミリ秒で終わらなければ、TimeoutError（message は 'timeout:' + label）で止める。
 *  保存の途中で、ブラウザが答えを返さないと、ボタンが無反応に見える（事業主 2026-12-10「不具合記録ボタンをおしても反応がない」）。待ちに上限を付けて、呼び出し側がダウンロードへ切り替えられるようにする。タイマーの無い環境では、そのまま待つ。 */
export function waitWithin(p, ms, label = '') {
  const st = globalThis.setTimeout, ct = globalThis.clearTimeout; if (typeof st !== 'function') return Promise.resolve(p);
  return new Promise((resolve, reject) => { const id = st(() => reject(Object.assign(new Error('timeout:' + label), { name: 'TimeoutError' })), ms), done = () => { if (typeof ct === 'function') ct(id); }; Promise.resolve(p).then(v => { done(); resolve(v); }, e => { done(); reject(e); }); });
}
/** 待ちの上限（ミリ秒）：覚えたフォルダを読む・許可を確かめる＝4秒、許可の窓に人が答える＝60秒、ファイルを書く＝20秒。フォルダを選ぶ窓は、開いているのが見えるので、上限なし。 */
export const BUGDIR_WAIT = { db: 4000, query: 4000, ask: 60000, write: 20000 };
/** ファイルを共有フォルダへ保存する。フォルダを覚えていなければ（または repick のとき）選んでもらう（クリックの中で呼ぶこと）。
 *  戻り値 { status: 'saved', dir } / 'cancelled'（選ぶのをやめた）/ 'unsupported'（このブラウザでは使えない）/ 'error'（message つき）。
 *  onStep('ask')＝ブラウザの「許可しますか」の窓を出す直前（呼び出し側が、案内の文を出せるように）。wait＝待ちの上限（試験用）。 */
export async function saveToSharedDir(name, text, { repick = false, win = globalThis, onStep = null, wait = BUGDIR_WAIT } = {}) {
  if (!canPickDir(win)) return { status: 'unsupported' };
  let dir = null, why = ''; /* why＝覚えたフォルダを使えず、選び直しになった理由（none＝覚えていない・perm＝書く許可がない・error＝確かめられなかった・答えが返らなかった） */
  if (!repick) { try { dir = await waitWithin(getSavedDir(), wait.db, 'db'); if (!dir) why = 'none'; } catch (e) { why = 'error:' + (e?.name || '') + ' ' + (e?.message || ''); dir = null; } }
  if (dir) { try { let perm = await waitWithin(dir.queryPermission({ mode: 'readwrite' }), wait.query, 'query'); if (perm !== 'granted') { try { onStep?.('ask'); } catch { /* 案内が出せなくても続ける */ } perm = await waitWithin(dir.requestPermission({ mode: 'readwrite' }), wait.ask, 'ask'); } if (perm !== 'granted') { why = 'perm:' + perm; dir = null; } } catch (e) { why = 'error:' + (e?.name || '') + ' ' + (e?.message || ''); dir = null; } }
  try { if (typeof navigator !== 'undefined' && navigator.storage?.persist) navigator.storage.persist(); } catch { /* 覚えたフォルダが消されにくいように、ブラウザへ保存の維持を頼む */ }
  if (!dir) {
    try { dir = await win.showDirectoryPicker({ id: 'nscad-bugreports', mode: 'readwrite' }); }   /* 開始位置は決めない（「ドキュメント」から始まると、OneDrive でない場所を選びやすいため）。いちど選んだ場所を、次から開く */
    catch (e) { return { status: e?.name === 'AbortError' ? 'cancelled' : 'error', message: (e?.message || String(e)) + (why ? ' [' + why + ']' : '') }; }
    try { await waitWithin(setSavedDir(dir), wait.db, 'db'); } catch { /* 覚えられなくても、今回の保存は続ける */ }
  }
  try { const write = async () => { const file = await dir.getFileHandle(name, { create: true }), w = await file.createWritable(); await w.write(text); await w.close(); }; await waitWithin(write(), wait.write, 'write'); return { status: 'saved', dir: dir.name, expected: dir.name === BUGDIR_NAME, ...(why ? { why } : {}) }; }
  catch (e) { try { await waitWithin(clearSavedDir(), wait.db, 'db'); } catch { /* 忘れられなくても、失敗は返す */ } return { status: 'error', message: e?.message || String(e) }; }
}
