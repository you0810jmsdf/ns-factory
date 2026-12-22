// 作品集のカラーシミュレーター（floodfill.html）の「N-patch のランダム配色」で保存した配色を、N's CAD の格子のピースへ写す。
// 事業主の依頼（2026-12-22）：「SVG1 の型紙はパッチワークのランダムシミュレーションをさせたい。N's CAD と連動し、その結果を使えるようにしたい」→ 決定A：
// シミュレーターで決めた配色を、図面の格子のピースに付け、そのまま「革の色ごとに用紙を分ける」でレーザー用に分けられるようにする。
// 突き合わせ方：
//  1) 格子の番号で合わせる（45°のひし形のとき）。図面のピースの大きさ（いちばん大きいピースの面積＝1辺²）と、中心がマスの真ん中か角か（半マスのずれ）を
//     ピースから読み取り、範囲の中心から数えた「何番目のマスか」（i, j）を、シミュレーターのピースの i, j と合わせる。
//     穴の間隔に合わせてひし形の大きさが少し変わっても、隣り合うピースどうしの関係（同じ革が辺で接しない）はそのまま写る。
//  2) 番号が合わないピース（シミュレーターより図面の範囲が広いなど）は、範囲の中心から見た位置（mm）がいちばん近いピースの革。範囲の大きさが違うときは、縦横の比で合わせる。

export const SIM_COLORS_TYPE = 'nsfactory-npatch-colors';

/** ファイルの文字 → 配色 { sizeMm, angle, area:{w,h}, pieces:[{x,y,i,j,leatherId,leatherName}] }。形が違えば null */
export function parseSimColors(text) {
  let d; try { d = JSON.parse(String(text || '')); } catch { return null; }
  if (!d || d.type !== SIM_COLORS_TYPE || !Array.isArray(d.pieces)) return null;
  const w = Number(d.area?.w), h = Number(d.area?.h); if (!(w > 0) || !(h > 0)) return null;
  const int = v => (Number.isInteger(v) ? v : null);
  const pieces = d.pieces.filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)) && typeof p.leatherId === 'string' && p.leatherId)
    .map(p => ({ x: Number(p.x), y: Number(p.y), i: int(p.i), j: int(p.j), leatherId: p.leatherId, leatherName: typeof p.leatherName === 'string' ? p.leatherName : p.leatherId }));
  if (!pieces.length) return null;
  return { sizeMm: Number(d.sizeMm) > 0 ? Number(d.sizeMm) : null, angle: Number.isFinite(Number(d.angle)) ? Number(d.angle) : null, area: { w, h }, pieces, work: typeof d.work === 'string' ? d.work : '' };
}

/** 多角形の重心（面積が 0 に近いときは頂点の平均） */
export function polygonCentroid(points) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < points.length; i++) { const p = points[i], q = points[(i + 1) % points.length], c = p.x * q.y - q.x * p.y; a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c; }
  if (Math.abs(a) < 1e-9) { const n = points.length || 1; return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n }; }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}
const simAreaOf = pts => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; };

/** 45°のひし形の格子の番号：中心から見た位置（dx, dy）・1辺 s・半マスのずれ o（0 か 0.5）→ { i, j }。u・v は斜めの2方向に数えたマス */
export function latticeIndex(dx, dy, s, o = 0) {
  const u = (dx + dy) / Math.SQRT2 / s, v = (dx - dy) / Math.SQRT2 / s;
  return { i: Math.round(u - o), j: Math.round(v - o), u, v };
}

/** pieces：[{ id, points }]（図面の格子のピース）。data：parseSimColors の戻り値。hasTexture(id)：N's CAD に質感がある革か。
 *  戻り値 { assign: Map(ピースの id → 革の id), noTexture: [質感の無い革の名前], scale:{x,y}, byIndex：番号で合わせたピースの数 } */
export function assignSimColors(pieces, data, hasTexture = () => true) {
  const assign = new Map(), noTexture = new Set();
  const list = (pieces || []).filter(p => p && Array.isArray(p.points) && p.points.length >= 3);
  if (!list.length || !data) return { assign, noTexture: [], scale: { x: 1, y: 1 }, byIndex: 0 };
  const xs = list.flatMap(p => p.points.map(q => q.x)), ys = list.flatMap(p => p.points.map(q => q.y));
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const sx = (maxX - minX) / data.area.w, sy = (maxY - minY) / data.area.h;   /* 図面の範囲 ÷ シミュレーターの範囲（同じ型紙なら 1 に近い） */
  const sim = data.pieces.map(p => ({ ...p, X: p.x * sx, Y: p.y * sy }));
  /* 1) 格子の番号：シミュレーターのピースに i, j があり、45°のとき */
  const simByIndex = new Map(); if (data.angle === null || Math.abs(data.angle - 45) < 1e-6) for (const p of sim) if (p.i !== null && p.j !== null) simByIndex.set(p.i + ',' + p.j, p);
  const info = list.map(pc => ({ pc, c: polygonCentroid(pc.points), a: simAreaOf(pc.points) }));
  let index = null;
  if (simByIndex.size) {
    const A = Math.max(...info.map(x => x.a)), s = Math.sqrt(A), big = info.filter(x => x.a > A * 0.98);
    let half = 0; for (const x of big) { const { u } = latticeIndex(x.c.x - cx, x.c.y - cy, s, 0), f = Math.abs(u - Math.round(u)); if (f > 0.25) half++; }   /* 丸ごとのピースの中心が、マスの角（半マス）に来ているか */
    const o = half * 2 > big.length ? 0.5 : 0;
    /* 番号が正しく読めているか：丸ごとのピースの中心が、どれもマスの真ん中にある */
    const ok = big.length && big.every(x => { const q = latticeIndex(x.c.x - cx, x.c.y - cy, s, o); return Math.abs(q.u - o - q.i) < 0.1 && Math.abs(q.v - o - q.j) < 0.1; });
    if (ok) index = { s, o };
  }
  let byIndex = 0; const got = new Map(), late = [];   /* got：番号 → 付けた革（番号で合ったピース）。late：番号が合わなかったピース */
  const put = (pc, p) => { if (hasTexture(p.leatherId)) assign.set(pc.id, p.leatherId); else noTexture.add(p.leatherName); };
  for (const { pc, c } of info) {
    const dx = c.x - cx, dy = c.y - cy, q = index ? latticeIndex(dx, dy, index.s, index.o) : null, hit = q ? simByIndex.get(q.i + ',' + q.j) : null;
    if (hit) { byIndex++; got.set(q.i + ',' + q.j, hit.leatherId); put(pc, hit); continue; }
    let best = null, bd = Infinity; for (const p of sim) { const d = (p.X - dx) ** 2 + (p.Y - dy) ** 2; if (d < bd) { bd = d; best = p; } }
    if (best) late.push({ pc, q, best });
  }
  /* 番号が合わなかったピース：いちばん近いピースの革が、辺で接するピース（番号の上下左右）の革と同じなら、接していない革にする（枚数の少ない革から） */
  const count = new Map(); for (const p of sim) count.set(p.leatherId, (count.get(p.leatherId) || 0) + 1);
  const byLeather = new Map(sim.map(p => [p.leatherId, p]));
  for (const { pc, q, best } of late) {
    let pick = best;
    if (q) {
      const near = new Set([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => got.get((q.i + a) + ',' + (q.j + b))).filter(Boolean));
      if (near.has(best.leatherId)) { const alt = [...count.keys()].filter(id => !near.has(id)).sort((x, y) => count.get(x) - count.get(y))[0]; if (alt) pick = byLeather.get(alt); }
      got.set(q.i + ',' + q.j, pick.leatherId);
    }
    put(pc, pick);
  }
  return { assign, noTexture: [...noTexture], scale: { x: sx, y: sy }, byIndex };
}
