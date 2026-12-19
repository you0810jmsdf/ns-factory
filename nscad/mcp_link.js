// AI 連携（MCP の中継）：利用者が自分で契約している AI（Claude・ChatGPT など）から、このタブの図面を操作する（事業主 2026-12-08 決定A）。
// AI の料金は利用者の契約から出る。中継サーバー（mcp-worker/・ncad-mcp）は AI を呼ばず、図面も保存しない。
// ここは純粋な部分（合い札・URL・呼び出しの検査）と、タブを中継につなぐ部分（WebSocket・切れたらつなぎ直す）。図面を実際に変えるのは app.js。
import { validateActions } from './ai_schema.js';

export const MCP_BASE = 'https://ncad-mcp.bouncy-xenoposeidon.workers.dev';
export const MCP_KEY = 'leather-cad.mcp.v1';   // 端末に残す：{ token, on }（on＝前回つないでいた＝開いたときにつなぎ直す）
export const MCP_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
const MCP_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 合い札：ランダムな 24 バイトを URL に使える 32 字にする（推測できない長さ） */
export function makeToken(random = n => crypto.getRandomValues(new Uint8Array(n))) {
  const b = random(24); let s = '';
  for (let i = 0; i < 24; i += 3) { const n = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2]; s += MCP_B64[(n >> 18) & 63] + MCP_B64[(n >> 12) & 63] + MCP_B64[(n >> 6) & 63] + MCP_B64[n & 63]; }
  return s;
}
export const mcpUrl = (token, base = MCP_BASE) => `${base.replace(/\/$/, '')}/mcp/${token}`;
export const tabUrl = (token, base = MCP_BASE) => `${base.replace(/\/$/, '').replace(/^http/, 'ws')}/tab/${token}`;

const mcpFin = n => typeof n === 'number' && Number.isFinite(n);
const MCP_ACTION_OF = {
  add_shapes: a => ({ op: 'addShapes', layer: a.layer, shapes: a.shapes }),
  add_holes: a => ({ op: 'addHoles', pathShapeIds: a.pathShapeIds, toolId: a.toolId, pitch: a.pitch, variable: !!a.variable }),
  set_thickness: a => ({ op: 'setThickness', partId: a.partId, thickness: a.thickness }),
  highlight: a => ({ op: 'highlight', shapeIds: a.shapeIds, note: a.note }),
};
/* カービングの部品（add_carving）：形は carving.js が決める。ここでは、数字と種類だけを確かめ、知っている項目だけを通す。 */
export const MCP_CARVE_MAX = 80;
const MCP_CARVE_KINDS = ['stem', 'flower', 'leaf', 'scroll'], MCP_CARVE_NUMS = ['angleDeg', 'curlDeg', 'lobes', 'widthRatio', 'width', 'endWidth'];
const mcpXY = n => mcpFin(n) && Math.abs(n) <= 5000;
/** 部品1つを確かめる。よければ整えた部品、だめなら英語の短い説明（文字列） */
function mcpCarvePart(q) {
  if (!q || typeof q !== 'object' || !MCP_CARVE_KINDS.includes(q.kind)) return `kind must be one of ${MCP_CARVE_KINDS.join(', ')}.`;
  const out = { kind: q.kind };
  for (const k of MCP_CARVE_NUMS) if (q[k] !== undefined) { if (!mcpFin(q[k]) || Math.abs(q[k]) > 3600) return `${k} must be a number.`; out[k] = q[k]; }
  if (q.type !== undefined) { if (typeof q.type !== 'string' || q.type.length > 20) return 'type must be a short string.'; out.type = q.type; }
  if (q.kind === 'stem') {
    if (!Array.isArray(q.points) || q.points.length < 2 || q.points.length > 24 || !q.points.every(p => p && mcpXY(p.x) && mcpXY(p.y))) return 'a stem needs points: 2 to 24 of { x, y } in mm.';
    out.points = q.points.map(p => ({ x: p.x, y: p.y })); return out;
  }
  if (!mcpXY(q.x) || !mcpXY(q.y)) return 'x and y must be numbers (mm).';
  if (!mcpFin(q.size) || q.size < 2 || q.size > 300) return 'size must be 2 to 300 (mm).';
  out.x = q.x; out.y = q.y; out.size = q.size; return out;
}
/** AI からの呼び出しを検査して、画面がすることに直す。{ kind, ... } か { error }（AI にそのまま返す英語の短い説明）。図面は変えない。 */
export function planMcpCall(name, args, doc) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'get_drawing') return { kind: 'read', selectedOnly: !!a.selectedOnly };
  if (name === 'get_image') return { kind: 'image', selectedOnly: !!a.selectedOnly };
  if (name === 'undo') return { kind: 'undo' };
  if (name === 'save_drawing') return { kind: 'save' };
  if (name === 'open_drawing') {   /* 図面を丸ごと映す（2026-12-20 事業主「直した図面をタブに映す」決定A）。中身の検査は、画面がファイルを開くときと同じ手順で app.js が行う */
    const d = a.drawing;
    if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.shapes)) return { error: 'drawing must be an N\'s CAD drawing object with a shapes array (the JSON of a saved .json file).' };
    if (a.name !== undefined && (typeof a.name !== 'string' || a.name.length > 120)) return { error: 'name must be a short string (a file name).' };
    return { kind: 'open', drawing: d, name: String(a.name || '').replace(/\.json$/i, '').replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 60) };
  }
  if (MCP_ACTION_OF[name]) {
    const { ok, errors } = validateActions([MCP_ACTION_OF[name](a)], doc);
    return ok.length ? { kind: 'actions', actions: ok } : { error: `Rejected (${errors.join(', ')}). Call get_drawing and use ids, layer ids and tool ids from it.` };
  }
  if (name === 'add_carving') {
    const list = Array.isArray(a.parts) ? a.parts : [], parts = [];
    if (!list.length) return { error: 'parts is empty.' };
    if (list.length > MCP_CARVE_MAX) return { error: `Too many parts (${list.length}). Send up to ${MCP_CARVE_MAX} per call.` };
    for (let i = 0; i < list.length; i++) { const p = mcpCarvePart(list[i]); if (typeof p === 'string') return { error: `parts[${i}]: ${p}` }; parts.push(p); }
    return { kind: 'carve', parts };
  }
  if (name === 'move_shapes' || name === 'delete_shapes' || name === 'set_line_style') {
    const ids = Array.isArray(a.shapeIds) ? [...new Set(a.shapeIds.map(String))] : [], have = new Set(doc.shapes.map(s => s.id)), unknown = ids.filter(id => !have.has(id));
    if (!ids.length) return { error: 'shapeIds is empty.' };
    if (unknown.length) return { error: `Unknown shape ids: ${unknown.slice(0, 10).join(', ')}. Call get_drawing first.` };
    if (name === 'delete_shapes') return { kind: 'delete', ids };
    if (name === 'set_line_style') return a.lineStyle === 'solid' || a.lineStyle === 'dashed' ? { kind: 'style', ids, lineStyle: a.lineStyle } : { error: 'lineStyle must be solid or dashed.' };
    if (!mcpFin(a.dx) || !mcpFin(a.dy) || Math.abs(a.dx) > 5000 || Math.abs(a.dy) > 5000) return { error: 'dx and dy must be numbers (mm, up to ±5000).' };
    if (a.dx === 0 && a.dy === 0) return { error: 'dx and dy are both 0.' };
    return { kind: 'move', ids, dx: a.dx, dy: a.dy };
  }
  return { error: `Unknown tool: ${name}` };
}

/** save_drawing の返事（AI にそのまま見せる英語の JSON）。r＝app.js の save の結果 { saved:true, name } か { saved:false, reason, message? }。
 *  保存できなかったときは、画面の上の帯の［保存する］を利用者に1回押してもらうよう、AI に伝える（ファイルの選択・書き込みの許可は、本人の操作でしか出せない）。 */
export const MCP_SAVE_WHY = {
  no_file: 'This tab has no remembered file (it was never saved, or the file was moved or deleted).',
  permission: 'The browser has not granted write permission for the remembered file (it asks again after the browser restarts).',
  unsupported: 'This browser cannot write to a file without opening a window.',
  write_failed: 'Writing to the remembered file failed.',
  registration: 'Saving needs the user to register first (a registration window opens when the user presses Save).',
  invalid: 'The drawing did not pass the check made before saving, so it cannot be saved as it is.',
};
export function mcpSaveReply(r) {
  if (r && r.saved) return { saved: true, file: String(r.name || ''), text: JSON.stringify({ saved: true, file: String(r.name || ''), note: 'Written to the same file as Ctrl+S; the unsaved mark is cleared.' }) };
  const reason = r && MCP_SAVE_WHY[r.reason] ? r.reason : 'write_failed', needsUser = reason !== 'invalid';
  return { saved: false, reason, text: JSON.stringify({ saved: false, reason, detail: MCP_SAVE_WHY[reason] + (r?.message ? ` (${String(r.message).slice(0, 200)})` : ''),
    next: needsUser ? 'Nothing was saved. N\'s CAD now shows a bar at the top of the screen ("The drawing the AI made is not saved yet" with a Save button). Ask the user to press that Save button once (a person must choose or allow the file; you cannot), and do not retry save_drawing until they say it is done.' : 'Nothing was saved. Tell the user; call get_drawing to look for the problem.' }) };
}

/** AI がした変更だけを「元に戻す」で戻すための控え。利用者がその後に図面を変えたら（または自分で戻したら）、AI からは戻さない。 */
export function aiUndoTracker() {
  let seq = -1, undoLen = -1, chain = 0;
  return {
    /** AI の変更を確定した直後に呼ぶ（seqBefore＝変更の前の commit の番号） */
    record(seqBefore, seqAfter, undoLength) { if (seqAfter === seqBefore) return; chain = seqBefore === seq && chain > 0 ? chain + 1 : 1; seq = seqAfter; undoLen = undoLength; },
    canUndo(seqNow, undoLength) { return chain > 0 && seqNow === seq && undoLength === undoLen && undoLength > 0; },
    undone() { chain--; undoLen--; },
  };
}

/** タブを中継につなぐ。onCall(name, args) は { content:[...], isError? } を返す（Promise 可）。onState(state, info)：'connecting'｜'on'｜'retry'｜'replaced'｜'off'。
 *  切れたら 1・2・4…30 秒でつなぎ直す。別のタブがつながったとき（4000）は、取り合いにならないよう、自分からはつなぎ直さない（connect() を呼べばつなぎ直す）。
 *  生きているかの確かめ（2026-12-20・事業主「繋いでますが…」）：20秒ごとに ping を送り、中継の pong（か呼び出し）が150秒届かなければ、
 *  画面には「つながっています」と出ていても実は切れている（PC のスリープ明け・回線の切り替えで起きる）と見て、すぐにつなぎ直す。
 *  20秒ごとのはずの確かめが150秒以上あいた（PC が眠っていた）ときも同じ。150秒と長めなのは、裏に回したタブのタイマーは
 *  ブラウザが1分に1回まで遅らせるため（短いと、裏のタブが毎分つなぎ直してしまう）。
 *  check() は、タブを見たとき・回線が戻ったときに呼ぶ：ping を送り、5秒で pong が来なければ、すぐにつなぎ直す。 */
export const MCP_PING_MS = 20_000, MCP_DEAD_MS = 150_000, MCP_PROBE_MS = 5_000;
export function createLink({ token, base = MCP_BASE, WS = globalThis.WebSocket, onCall, onState = () => {}, timers = globalThis, now = () => Date.now() }) {
  let ws = null, wanted = false, wait = 1000, retryTimer = null, pingTimer = null, seen = 0, tick = 0;
  const clear = () => { if (retryTimer) timers.clearTimeout(retryTimer); if (pingTimer) timers.clearInterval(pingTimer); retryTimer = pingTimer = null; };
  /** 切れているのに気づいたとき：古い接続を捨てて、待たずにつなぎ直す */
  function restart() { const s = ws; ws = null; clear(); try { s?.close(4001, 'no answer'); } catch { /* もう切れている */ } if (wanted) { wait = 1000; open(); } }
  function alive() { if (!ws || ws.readyState !== 1) return true; const t = now(), slept = tick && t - tick > MCP_DEAD_MS; tick = t; if (slept || t - seen > MCP_DEAD_MS) { restart(); return false; } return true; }
  function open() {
    clear(); onState('connecting');
    let sock; try { sock = new WS(tabUrl(token, base)); } catch { schedule(); return; }
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return; wait = 1000; seen = tick = now(); onState('on');
      pingTimer = timers.setInterval(() => { if (ws !== sock || !alive()) return; try { sock.send('ping'); } catch { restart(); } }, MCP_PING_MS);
    };
    sock.onmessage = async ev => {
      if (ws !== sock || typeof ev.data !== 'string') return;
      seen = now(); if (ev.data === 'pong') return;
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg?.t !== 'call' || typeof msg.id !== 'string') return;
      let result; try { result = await onCall(String(msg.name), msg.args ?? {}); } catch (err) { result = { content: [{ type: 'text', text: `N's CAD error: ${err?.message || err}` }], isError: true }; }
      try { sock.send(JSON.stringify({ t: 'result', id: msg.id, result })); } catch { /* 切れた：中継が「つながっていない」を返す */ }
    };
    sock.onclose = ev => {
      if (ws !== sock) return; ws = null; clear();
      if (ev?.code === 4000) { wanted = false; onState('replaced'); return; }
      if (wanted) schedule(); else onState('off');
    };
    sock.onerror = () => {};
  }
  function schedule() { onState('retry', { seconds: Math.round(wait / 1000) }); retryTimer = timers.setTimeout(() => { if (wanted) open(); }, wait); wait = Math.min(wait * 2, 30_000); }
  return {
    connect() { wanted = true; wait = 1000; if (!ws) open(); },
    disconnect() { wanted = false; clear(); const s = ws; ws = null; try { s?.close(1000, 'bye'); } catch { /* もう切れている */ } onState('off'); },
    /** タブを見たとき・回線が戻ったとき：つなぎ直しを待っていれば今すぐ、つながって見えても返事が途絶えていれば、つなぎ直す */
    check() {
      if (!wanted) return; if (!ws) { open(); return; }
      if (ws.readyState !== 1 || !alive()) return;
      const sock = ws, t0 = now(); try { sock.send('ping'); } catch { restart(); return; }
      timers.setTimeout(() => { if (ws === sock && seen < t0) restart(); }, MCP_PROBE_MS);
    },
    get connected() { return !!ws && ws.readyState === 1; },
    get wanted() { return wanted; },
  };
}
