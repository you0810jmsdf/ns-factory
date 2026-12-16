// パッチワークの革の並べ方と在庫（事業主 2026-12-16「色の名前で選ぶと革の質感が出ない」→ 革の種類と色を選び、規則的またはランダムに並べる・在庫は N's CAD が自動で読む＝決定A）。
// 画面にも図面にも依存しない計算だけ。元は配色ページ（くろ様の三つ折り）の patch_arrange.js で、groupLeathers・ARRANGE_MODES・arrange・sameNeighbors・countLeathers はそのまま。
// N's CAD で足したもの：革の種類の決め方（tags）・ピースの位置から行と列を決める pieceLattice・ピースに並べる arrangePieces・在庫の表を読む parseStock・在庫の札 stockBadge・在庫で絞る stockAvail。
//
// マス目（grid）：rows 行 × cols 列。マスは { r, c } で、上の行・左の列が 0。
// 並べ方は「使う革」の並び（ids：革の id の配列、1 個以上）から、マスごとの革の id を決める。

/** 革の種類：tags[1]。ただし tags[1] に「鞣し」が入るか「系」で終わるときは tags[0]（ALASKA・MARGOT など、メーカー名の欄に種類が入っている革） */
export function leatherType(x) {
  if (x.type) return x.type;
  const t0 = x.tags?.[0] || '', t1 = x.tags?.[1] || '';
  return !t1 || t1.includes('鞣し') || t1.endsWith('系') ? (t0 || x.name) : t1;
}
/** メーカー：tags[0]。tags[0] が種類の名前のとき（MARGOT・ALASKA など）は、sub の「 / 」の前（「Virgilio / 植物タンニン鞣し」→ Virgilio）。
 *  同じ種類がメーカー名の有り無しで2つに分かれないように（事業主 2026-12-17「マルゴーはバーガンディも少し在庫があるはず」→ A：直す）。それでも種類と同じなら空 */
export function leatherMaker(x) {
  const type = leatherType(x); let m = x.maker ?? x.tags?.[0] ?? '';
  if (m === type && x.maker == null) m = String(x.sub || '').split(' / ')[0].trim();
  return m === type ? '' : m;
}
/** 色の名前：名前から種類の名前を除いたもの（「BULGARO ブラウン」→「ブラウン」） */
export function leatherColor(x) {
  if (x.color) return x.color;
  const name = String(x.name || ''), type = leatherType(x);
  if (type && name.startsWith(type)) return name.slice(type.length).trim() || name;
  const parts = name.split(/\s+/); return parts.length > 1 ? parts.slice(1).join(' ') : name;
}

/** 革の一覧（N's CAD の data/textures.json と同じ形の配列でも、leathers.json の配列でもよい）を「種類 → 色」にまとめる */
export function groupLeathers(list) {
  const g = new Map();
  for (const x of list) {
    const type = leatherType(x), maker = leatherMaker(x);
    const key = (maker ? maker + ' / ' : '') + type;
    if (!g.has(key)) g.set(key, { key, maker, type, colors: [] });
    g.get(key).colors.push({ id: x.id, name: x.name, color: leatherColor(x), avg: x.avg });
  }
  return [...g.values()];
}

/** 並べ方の一覧（画面のボタンの順） */
export const ARRANGE_MODES = [
  { id: 'diag', name: '斜め', note: '右下がりの斜めにそろう（2 色なら市松）' },
  { id: 'anti', name: '逆斜め', note: '左下がりの斜めにそろう' },
  { id: 'col', name: '縦', note: '列ごとに同じ革' },
  { id: 'row', name: '横', note: '行ごとに同じ革' },
  { id: 'random', name: 'ランダム', note: '同じ革が隣り合わないように散らす。押すたびに別の案' },
];

/** 種（seed）から決まる乱数。同じ種なら同じ案になる */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/**
 * マスごとの革を決める。
 * @param {number} rows 行の数
 * @param {number} cols 列の数
 * @param {string[]} ids 使う革（並びの順が、規則的な並べ方の順になる）
 * @param {string} mode ARRANGE_MODES の id
 * @param {object} [o] { seed：ランダムの種, skip：(r,c)=>true のマスは置かない（null を返す） }
 * @returns {(string|null)[][]} grid[r][c]＝革の id
 */
export function arrange(rows, cols, ids, mode, o = {}) {
  const n = ids.length, skip = o.skip || (() => false);
  if (!n) throw new Error('使う革が 1 つもありません');
  const grid = Array.from({ length: rows }, () => Array(cols).fill(null));
  const mod = v => ((v % n) + n) % n;
  if (mode !== 'random') {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!skip(r, c))
      grid[r][c] = ids[mode === 'diag' ? mod(r + c) : mode === 'anti' ? mod(c - r) : mode === 'col' ? mod(c) : mod(r)];
    return grid;
  }
  /* ランダム：枚数がほぼ同じになる袋を作って混ぜ、隣（上下左右）が同じ革にならないように入れ替える */
  const R = rng(o.seed ?? Date.now()), cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!skip(r, c)) cells.push([r, c]);
  const bag = cells.map((_, k) => ids[k % n]);
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  cells.forEach(([r, c], k) => { grid[r][c] = bag[k]; });
  const same = (r, c) => { const v = grid[r][c]; let k = 0; for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const a = r + dr, b = c + dc; if (a >= 0 && a < rows && b >= 0 && b < cols && grid[a][b] === v) k++; } return k; };
  const bad = () => cells.reduce((s, [r, c]) => s + same(r, c), 0);
  if (n > 1) for (let it = 0, cur = bad(); it < 4000 && cur > 0; it++) {
    const [r1, c1] = cells[Math.floor(R() * cells.length)], [r2, c2] = cells[Math.floor(R() * cells.length)];
    if (grid[r1][c1] === grid[r2][c2]) continue;
    [grid[r1][c1], grid[r2][c2]] = [grid[r2][c2], grid[r1][c1]];
    const nb = bad(); if (nb <= cur) cur = nb; else [grid[r1][c1], grid[r2][c2]] = [grid[r2][c2], grid[r1][c1]];
  }
  return grid;
}

/** 隣り合う同じ革の組の数（検査用） */
export function sameNeighbors(grid) {
  let k = 0;
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) {
    const v = grid[r][c]; if (v == null) continue;
    if (grid[r][c + 1] === v) k++; if (grid[r + 1]?.[c] === v) k++;
  }
  return k;
}

/** 革ごとの枚数 { id: 枚数 } */
export function countLeathers(grid) {
  const n = {}; for (const row of grid) for (const v of row) if (v != null) n[v] = (n[v] || 0) + 1; return n;
}

/* ───────── 図面のピースに並べる（N's CAD）─────────
 * ピースは格子（四角・ひし形）でも、ランダムパッチの不揃いな形でもよい。中心の位置と、隣り合う組（edges：{a,b}）から決める。 */
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * ピースの中心から、行と列（r, c）を決める。隣り合うピースの中心の間隔を、横・縦の1マスとする。
 * 端で切られたピース（面積が小さい）は中心がずれるので、丸ごとのピースが使っていない、いちばん近いマスに入れる。
 * ひし形の格子のように、行と列を足すと偶数（または奇数）だけになる並び（staggered）は、斜めの並べ方で 2 で割る。
 * @param {{x:number,y:number,area?:number}[]} centers
 * @param {{a:number,b:number}[]} edges
 * @returns {{cells:{r:number,c:number}[], rows:number, cols:number, staggered:boolean}}
 */
export function pieceLattice(centers, edges = []) {
  const n = centers.length; if (!n) return { cells: [], rows: 0, cols: 0, staggered: false };
  const ds = edges.map(e => ({ dx: Math.abs(centers[e.a].x - centers[e.b].x), dy: Math.abs(centers[e.a].y - centers[e.b].y) }));
  const span = median(ds.map(d => Math.max(d.dx, d.dy))) || 1;
  const sx = median(ds.map(d => d.dx).filter(v => v > span * 0.25)) || span, sy = median(ds.map(d => d.dy).filter(v => v > span * 0.25)) || span;
  const areas = centers.map(c => c.area ?? 1), big = Math.max(...areas), whole = areas.map(a => a >= big * 0.9);
  const o = centers[areas.indexOf(big)], fr = q => ({ c: (q.x - o.x) / sx, r: (q.y - o.y) / sy });
  const cells = new Array(n), used = new Set(), key = (r, c) => r + ',' + c;
  centers.forEach((q, i) => { if (!whole[i]) return; const f = fr(q), cell = { r: Math.round(f.r), c: Math.round(f.c) }; cells[i] = cell; used.add(key(cell.r, cell.c)); });
  const par = new Set(cells.filter(Boolean).map(c => ((c.r + c.c) % 2 + 2) % 2)), staggered = par.size === 1 && cells.filter(Boolean).length > 2 && ds.every(d => d.dx > span * 0.25 && d.dy > span * 0.25);
  const want = staggered ? [...par][0] : null;
  centers.forEach((q, i) => {
    if (cells[i]) return; const f = fr(q); let best = null;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const r = Math.round(f.r) + dr, c = Math.round(f.c) + dc; if (want !== null && ((r + c) % 2 + 2) % 2 !== want) continue;
      const d = (r - f.r) ** 2 + (c - f.c) ** 2 + (used.has(key(r, c)) ? 100 : 0); if (!best || d < best.d) best = { r, c, d };
    }
    cells[i] = { r: best.r, c: best.c }; used.add(key(best.r, best.c));
  });
  const r0 = Math.min(...cells.map(c => c.r)), c0 = Math.min(...cells.map(c => c.c));
  const out = cells.map(c => ({ r: c.r - r0, c: c.c - c0 }));
  return { cells: out, rows: Math.max(...out.map(c => c.r)) + 1, cols: Math.max(...out.map(c => c.c)) + 1, staggered };
}

/** 隣り合う同じ革の組の数（ピース版・検査と結果の案内に使う） */
export function samePairs(colors, edges) { return edges.filter(e => colors[e.a] != null && colors[e.a] === colors[e.b]).length; }

/**
 * ピースごとの革を決める。規則的な並べ方は pieceLattice の行と列で、ランダムは隣り合う組（edges）で、同じ革が隣り合わないように、枚数をそろえて散らす。
 * @param {{cells, staggered}} lat pieceLattice の結果
 * @param {string[]} ids 使う革（並びの順が、規則的な並べ方の順）
 * @param {string} mode ARRANGE_MODES の id
 * @param {object} [o] { seed, edges, tries：ランダムの候補の数（いちばん良い案を採る） }
 * @returns {string[]} ピースの順の革の id
 */
export function arrangePieces(lat, ids, mode, o = {}) {
  const n = ids.length; if (!n) throw new Error('使う革が 1 つもありません');
  const mod = v => ((v % n) + n) % n, half = v => lat.staggered ? Math.floor(v / 2) : v, edges = o.edges || [];
  if (mode !== 'random') return lat.cells.map(({ r, c }) => ids[mode === 'diag' ? mod(half(r + c)) : mode === 'anti' ? mod(half(c - r)) : mode === 'col' ? mod(c) : mod(r)]);
  const m = lat.cells.length, adj = Array.from({ length: m }, () => []); for (const e of edges) { adj[e.a].push(e.b); adj[e.b].push(e.a); }
  let best = null;
  for (let t = 0; t < Math.max(1, Math.min(300, Math.floor(o.tries) || 1)); t++) {
    const R = rng((Math.max(1, Math.floor(o.seed ?? 1)) * 7919 + t * 104729) >>> 0), bag = Array.from({ length: m }, (_, k) => k % n);
    for (let i = m - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    const sameAt = i => adj[i].reduce((s, j) => s + (bag[j] === bag[i] ? 1 : 0), 0);
    let cur = samePairs(bag, edges);
    if (n > 1) for (let it = 0; it < 4000 && cur > 0; it++) {
      const i = Math.floor(R() * m), j = Math.floor(R() * m); if (bag[i] === bag[j]) continue;
      const before = sameAt(i) + sameAt(j); [bag[i], bag[j]] = [bag[j], bag[i]]; const after = sameAt(i) + sameAt(j);
      if (after <= before) cur = samePairs(bag, edges); else [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (!best || cur < best.cur) best = { cur, bag: bag.slice() }; if (cur === 0) break;
  }
  return best.bag.map(k => ids[k]);
}

/* ───────── 在庫（ns-factory の order_estimate/leather-stock.csv・leather-site-stock.csv を開くたびに読む）─────────
 * 手元＝半裁の残り％（id,name,stock_pct,note）・仕入れ先＝カワムラの在庫（id,name,pid,site_stock_num,status,checked_at・status は in_stock／low／sold_out／fetch_error）。
 * 札の決まりは見積りページ（leather-order-estimate-v2.html の leatherStockBadge）と同じ：手元 0 ＝取り寄せ 2〜4週・20% 以下＝残りわずか・仕入れ先が sold_out ＝仕入れ先も品切れ。 */
/** CSV を行の配列（見出しの名前をキーにしたもの）にする。"…" で囲んだ欄の , と "" も読む */
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false; const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(v => v !== '')) rows.push(row); row = []; } else f += ch;
  }
  row.push(f); if (row.some(v => v !== '')) rows.push(row);
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
/** 2つの表から { own: {id: ％}, site: {id: status}, ownAsOf, siteAsOf } を作る。どちらかが読めなければ、その分は空 */
export function parseStock(ownCsv, siteCsv) {
  const own = {}, site = {}; let siteAsOf = '';
  for (const r of ownCsv ? parseCsv(ownCsv) : []) { if (!r.id) continue; const v = r.stock_pct === '' ? null : Number(r.stock_pct); own[r.id] = Number.isFinite(v) ? v : null; }
  for (const r of siteCsv ? parseCsv(siteCsv) : []) { if (!r.id) continue; site[r.id] = r.status || ''; if (r.checked_at && r.checked_at > siteAsOf) siteAsOf = r.checked_at; }
  return { own, site, siteAsOf, ok: !!ownCsv && Object.keys(own).length > 0 };
}
/** 在庫の札 { kind, pct }：kind は own（手元にある）・low（残りわずか）・order（取り寄せ 2〜4週）・soldout（仕入れ先も品切れ）・unknown（在庫の表に無い） */
export function stockBadge(stock, id) {
  if (!stock) return { kind: 'unknown', pct: null };
  const pct = stock.own?.[id], site = stock.site?.[id] || '';
  if (pct === undefined && !site) return { kind: 'unknown', pct: null };
  if (pct > 0) return { kind: pct <= 20 ? 'low' : 'own', pct };
  return { kind: site === 'sold_out' ? 'soldout' : 'order', pct: pct ?? null };
}
/** 在庫で絞る：own＝手元にある革だけ・order＝取り寄せできる革まで（仕入れ先が品切れの革を除く）・all＝すべて。在庫が読めていなければ、いつも出す */
export function stockAvail(stock, id, filter) {
  if (filter === 'all' || !stock?.ok) return true;
  const b = stockBadge(stock, id);
  return b.kind === 'own' || b.kind === 'low' || (filter === 'order' && b.kind !== 'soldout');
}
/** 在庫の表2つを読む（開くたびに最新を読む・写しは持たない）。読めなければ ok:false（呼ぶ側は「すべての革」で続ける） */
export async function loadStock(urls) {
  if (typeof globalThis.fetch !== 'function') return parseStock(null, null);
  const get = u => globalThis.fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : null).catch(() => null);
  const [own, site] = await Promise.all(urls.map(get));
  return parseStock(own, site);
}
