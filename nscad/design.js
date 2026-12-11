// 革の厚みを考慮した設計：折り代・重ね補正・コバ帯・駒合わせ・パッチワークの目打ち最適化・ピース寸法提案。
// 純粋関数のみ（DOM 禁止）。単位 mm・角度は度。
import { simplify } from './trace.js';
import { distance, offsetPolyline, arcLength, pointAtLength, resolvePath, cornerHoles, equalDivide, chainShapes, contourChain, flattenShape, areaOf, allIntersections, offsetShape, intersections, distToShape, bboxOf, circlePoint } from './geometry.js';

const DEPS = 1e-9;
/** 折り代 ΔL = θ[rad] × (r + K·t)。t=厚み、angleDeg=折り角、r=内曲げ半径（既定 0）、k=中立係数（既定 0.5）。 */
export function foldAllowance(thickness, angleDeg, { k = 0.5, r = 0 } = {}) {
  if (![thickness, angleDeg, k, r].every(Number.isFinite) || thickness < 0 || angleDeg < 0) return 0;
  return angleDeg * Math.PI / 180 * (r + k * thickness);
}
/** 重ね補正。mode='fold'：折りで包む（追加長 = θ × Σ内側厚み）。mode='box'：箱状に包む（外寸の増分 = 2 × Σ内側厚み・片側は Σt）。 */
export function stackOffset(thicknesses, { mode = 'fold', angleDeg = 180 } = {}) {
  const sum = (thicknesses || []).filter(Number.isFinite).reduce((a, b) => a + b, 0);
  if (mode === 'box') return { total: 2 * sum, perSide: sum };
  const extra = angleDeg * Math.PI / 180 * sum; return { total: extra, perSide: extra / 2 };
}
/** 部品の輪郭（点列）と厚みから、コバ（断面）の帯 {inner, outer, thickness} を返す。outer は外側オフセット。 */
export function edgeBand(points, thickness, closed = true) {
  if (!(thickness > 0) || !points || points.length < (closed ? 3 : 2)) return null;
  const outer = offsetPolyline(points, thickness, closed, { join: 'round' });
  return outer.length ? { inner: points.map(p => ({ ...p })), outer, thickness } : null;
}

/** 駒合わせ：2 経路の長さと基準ピッチから、穴数 N を揃えた実ピッチを返す。prefer='A'|'B'|'both'。閉経路は len/N、開経路は (len−余白)/(N−1)。 */
export function matchPitch(lenA, lenB, pitch, { prefer = 'both', marginStart = 0, marginEnd = 0, closed = false, tolerancePct = 15 } = {}) {
  if (!(pitch > 0) || !(lenA >= 0) || !(lenB >= 0)) return null;
  const effA = closed ? lenA : lenA - marginStart - marginEnd, effB = closed ? lenB : lenB - marginStart - marginEnd;
  if (effA < DEPS || effB < DEPS) return null;
  const base = prefer === 'A' ? effA : prefer === 'B' ? effB : (effA + effB) / 2;
  const segments = Math.max(1, Math.round(base / pitch));
  const n = closed ? segments : segments + 1, div = closed ? n : n - 1;
  const pitchA = effA / div, pitchB = effB / div;
  const diffPct = Math.max(Math.abs(pitchA / pitch - 1), Math.abs(pitchB / pitch - 1)) * 100;
  return { n, pitchA, pitchB, diffPct, warn: diffPct > tolerancePct };
}
/** 経路の区切り位置（角 30° 超・直線↔曲線の継ぎ目）を弧長で返す（両端は含まない）。 */
export function routeBreaks(route) {
  const len = arcLength(route), out = new Set();
  for (const c of cornerHoles(route, 'place')) if (c.s > DEPS && c.s < len - DEPS) out.add(+c.s.toFixed(6));
  if (route.items) { let s = 0; for (let i = 0; i < route.items.length - 1; i++) { s += arcLength(route.items[i].shape); const a = route.items[i].shape.type, b = route.items[i + 1].shape.type; if ((a === 'line') !== (b === 'line')) out.add(+(route.reversed ? len - s : s).toFixed(6)); } }
  return [...out].sort((a, b) => a - b);
}
/** 片方の経路の穴（経路に沿った距離 sList）を、もう片方の経路の距離へ対応づける（駒合わせで、片方の目打ちの数をもう片方へ写すとき）。
 *  向き：始点・終点が近い側どうしを対応させる（向き合う線が逆向きに引かれていれば reversed＝true）。
 *  位置：曲がり角（routeBreaks）の数が同じなら角ごとの区間どうしを比例で、違えば全体の長さの比で対応させる。戻り値の s は、写し先の経路に沿った距離。 */
export function mapHoleDistances(routeSrc, routeDst, sList) {
  const lenS = arcLength(routeSrc), lenD = arcLength(routeDst);
  const a0 = pointAtLength(routeSrc, 0), a1 = pointAtLength(routeSrc, lenS), b0 = pointAtLength(routeDst, 0), b1 = pointAtLength(routeDst, lenD);
  const reversed = distance(a0, b1) + distance(a1, b0) < distance(a0, b0) + distance(a1, b1) - 1e-9;
  let bS = routeBreaks(routeSrc), bD = routeBreaks(routeDst);
  if (bS.length !== bD.length) { bS = []; bD = []; }
  const edgesS = [0, ...bS, lenS], edgesU = [0, ...(reversed ? bD.map(x => lenD - x).reverse() : bD), lenD]; /* U＝写し先を、対応させる向きに測った距離 */
  const mapOne = s => {
    let i = 0; while (i + 2 < edgesS.length && s > edgesS[i + 1] + DEPS) i++;
    const span = edgesS[i + 1] - edgesS[i], u = span > DEPS ? edgesU[i] + (s - edgesS[i]) * (edgesU[i + 1] - edgesU[i]) / span : edgesU[i];
    return Math.max(0, Math.min(lenD, u));
  };
  return { reversed, s: sList.map(s => { const u = mapOne(s); return reversed ? lenD - u : u; }) };
}
/** 駒合わせ：2 経路（resolvePath 済み）を区間ごとに合わせ、両側の穴位置と対応表を返す。区間数が合わないときは 1 区間として扱う。 */
export function matchRoutes(routeA, routeB, pitch, opts = {}) {
  const lenA = arcLength(routeA), lenB = arcLength(routeB);
  let bA = routeBreaks(routeA), bB = routeBreaks(routeB);
  if (bA.length !== bB.length) { bA = []; bB = []; }
  const edgesA = [0, ...bA, lenA], edgesB = [0, ...bB, lenB], holesA = [], holesB = [], segments = [];
  for (let i = 0; i + 1 < edgesA.length; i++) {
    const la = edgesA[i + 1] - edgesA[i], lb = edgesB[i + 1] - edgesB[i];
    const m = matchPitch(la, lb, pitch, { ...opts, closed: false, marginStart: i === 0 ? (opts.marginStart || 0) : 0, marginEnd: i + 2 === edgesA.length ? (opts.marginEnd || 0) : 0 });
    if (!m) continue;
    const posA = equalDivide(la, m.pitchA, 0).map(s => s + edgesA[i]), posB = equalDivide(lb, m.pitchB, 0).map(s => s + edgesB[i]);
    const startA = i === 0 ? (opts.marginStart || 0) : 0, endA = i + 2 === edgesA.length ? (opts.marginEnd || 0) : 0;
    const pa = startA || endA ? equalDivide(la - startA - endA, m.pitchA, 0).map(s => s + edgesA[i] + startA) : posA;
    const pb = startA || endA ? equalDivide(lb - startA - endA, m.pitchB, 0).map(s => s + edgesB[i] + startA) : posB; // 余白は B 側も同じ mm
    const dropEnd = i + 2 === edgesA.length && routeA.closed && !endA; // 閉経路：最終区間の終点は始点と同じ位置なので置かない
    for (let k = 0; k < Math.min(pa.length, pb.length); k++) {
      if (i > 0 && k === 0) continue; // 区間境界の穴は前の区間の終点と共有
      if (dropEnd && k === pa.length - 1) continue;
      holesA.push(pointAtLength(routeA, pa[k])); holesB.push(pointAtLength(routeB, pb[k]));
    }
    segments.push({ index: i, lenA: la, lenB: lb, ...m });
  }
  return { holesA, holesB, pairs: holesA.map((_, i) => ({ a: i, b: i })), segments, warn: segments.some(s => s.warn) };
}

/** 経路 route（resolvePath 済み）の、弧長 s0 から s1 までの区間だけを取り出した、同じ形の経路を返す（駒合わせの区間指定・事業主 2026-11-18「区間指定に進んで」）。
 *  s0 が s1 より後ろの開いた経路は、s0 から s1 へ向かう向き（逆向き）の経路にする（クリックした順が、打つ向き）。閉じた経路は、s0 から s1 へ、経路の向きに進む（一周をまたいでもよい）。
 *  区切り（角・直線↔曲線の継ぎ目）は、元の経路の位置で区間の中に残し、直線は直線のまま（駒合わせの区間ごとの合わせが効く）。
 *  戻り値 { route（区間の経路）, lo, hi（元の経路での範囲・閉じていれば hi が全長を超えてもよい）, reversed, mapS（区間の弧長 → 元の経路の弧長） }。短すぎれば null。 */
export function sliceRouteSpan(route, s0, s1, step = 0.2) {
  const len = arcLength(route); if (!(len > DEPS)) return null;
  const closed = !!route.closed; let lo, hi, reversed = false;
  if (closed) { lo = ((s0 % len) + len) % len; hi = ((s1 % len) + len) % len; if (hi <= lo + DEPS) hi += len; }
  else { lo = Math.max(0, Math.min(len, s0)); hi = Math.max(0, Math.min(len, s1)); if (lo > hi) { [lo, hi] = [hi, lo]; reversed = true; } }
  if (hi - lo < 1e-3) return null;
  const at = s => pointAtLength(route, closed ? ((s % len) + len) % len : s);
  const cuts = routeBreaks(route).flatMap(c => closed ? [c, c + len] : [c]).filter(c => c > lo + DEPS && c < hi - DEPS).sort((x, y) => x - y), bounds = [lo, ...cuts, hi], items = [];
  const chordDist = (a, c, q) => { const dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy); return l < 1e-12 ? distance(a, q) : Math.abs((q.x - a.x) * dy - (q.y - a.y) * dx) / l; };
  for (let i = 0; i + 1 < bounds.length; i++) {
    const a = bounds[i], c = bounds[i + 1], n = Math.max(1, Math.ceil((c - a) / step)), pts = Array.from({ length: n + 1 }, (_, k) => { const p = at(a + (c - a) * k / n); return { x: p.x, y: p.y }; });
    const straight = pts.every(q => chordDist(pts[0], pts.at(-1), q) < 1e-6);
    items.push({ shape: straight ? { type: 'line', x1: pts[0].x, y1: pts[0].y, x2: pts.at(-1).x, y2: pts.at(-1).y } : { type: 'polyline', points: pts, closed: false }, reversed: false });
  }
  const out = reversed ? items.reverse().map(it => it.shape.type === 'line' ? { shape: { type: 'line', x1: it.shape.x2, y1: it.shape.y2, x2: it.shape.x1, y2: it.shape.y1 }, reversed: false } : { shape: { type: 'polyline', points: [...it.shape.points].reverse(), closed: false }, reversed: false }) : items;
  return { route: { items: out, reversed: false, closed: false }, lo, hi, reversed, mapS: u => (reversed ? hi - u : lo + u) };
}

/* ── 駒合わせ（曲面）：輪郭に沿った写し ─────────────────────────────────────────────
 *  円柱の上面（曲線の輪郭）と側面の帯のように、帯はピッチどおり等間隔でよいが、上面の穴は帯の各穴を輪郭に沿って内側の縫い線へ写す必要がある
 *  （直線部は同じ間隔・曲線部は内側の分だけ狭くなる。円は角度で対応）。長さの割合で均すと、直線と曲線が混じる形で合わない（事業主 2026-10-28）。
 *  inset＝輪郭から「縁からの距離」だけ内側の縫い線（resolvePath 済みの経路）。outline＝その輪郭の多角形（closedRegions の points・閉じている）。
 *  帯側の距離 s（0..lenOther）↔ 輪郭の弧長 u（inset の始点の投影から、inset と同じ向きに）↔ inset の区間ごとの比例位置。区間＝inset の区切り（角・直線と曲線の継ぎ目）を輪郭に投影した点。 */
const polyCum = pts => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distance(pts[i - 1], pts[i])); return cum; };
/** 点 p にいちばん近い多角形（閉じた点列）上の位置：{ u: 弧長, d: 距離 }。dir（単位ベクトル）を渡すと、p から dir の両向きに伸ばした直線と多角形の交点のうち p に近いものを返す
 *  （縫い線の法線方向に輪郭を取る。円弧を折れ線にした誤差や、端が別の辺に近いことによるずれを避ける）。交点が無ければ最寄りの点。 */
export function projectToPolygon(p, pts, dir = null) {
  const ring = [...pts, pts[0]], cum = polyCum(ring); let best = { u: 0, d: Infinity };
  if (dir) { for (let i = 1; i < ring.length; i++) { const a = ring[i - 1], b = ring[i], ex = b.x - a.x, ey = b.y - a.y, den = dir.x * ey - dir.y * ex; if (Math.abs(den) < 1e-12) continue; const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, w = ((a.x - p.x) * dir.y - (a.y - p.y) * dir.x) / den; if (w < -1e-9 || w > 1 + 1e-9) continue; const d = Math.abs(t); if (d < best.d) best = { u: cum[i - 1] + Math.max(0, Math.min(1, w)) * (cum[i] - cum[i - 1]), d }; } if (best.d < Infinity) return best; }
  for (let i = 1; i < ring.length; i++) { const a = ring[i - 1], b = ring[i], len = cum[i] - cum[i - 1]; if (len < DEPS) continue; const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len))), q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, d = distance(p, q); if (d < best.d) best = { u: cum[i - 1] + t * len, d }; }
  return best;
}
/** 経路（inset）が、多角形 outline の内側に一定の距離で寄せた線か調べる：{ margin（距離の中央値）, spread（ばらつき） }。端の 1 割は見ない（まっすぐな帯の縫い線は端で短い辺に近づくため）。 */
export function insetDistance(route, outline, samples = 9) {
  const len = arcLength(route); if (!(len > DEPS) || !outline || outline.length < 3) return null;
  const ds = []; for (let i = 0; i < samples; i++) { const s = len * (0.1 + 0.8 * i / (samples - 1)); ds.push(projectToPolygon(pointAtLength(route, s), outline).d); }
  const sorted = [...ds].sort((a, b) => a - b); return { margin: sorted[Math.floor(sorted.length / 2)], spread: sorted.at(-1) - sorted[0] };
}
/** 輪郭に沿った写しの対応表。戻り値 { lenPart（輪郭の対応部分の長さ）, lenInset, toInset(sOther, lenOther) → inset の距離, toOther(sInset, lenOther) → 帯側の距離, reversed（輪郭を逆向きにたどった）}。作れなければ null。 */
export function outlineMap(routeInset, outline) {
  const lenI = arcLength(routeInset); if (!(lenI > DEPS) || !outline || outline.length < 3) return null;
  const ring = [...outline, outline[0]], per = polyCum(ring).at(-1); if (!(per > DEPS)) return null;
  const closed = !!routeInset.closed, breaks = [0, ...routeBreaks(routeInset).filter(s => s > DEPS && s < lenI - DEPS), lenI];   /* inset の区切り（弧長） */
  const uOf = s => {   /* 縫い線の法線方向に輪郭を取る。角（前後の向きが 30° より違う）では、2つの法線の中間（角の二等分線）の向きで、輪郭の角を取る */
    const q = pointAtLength(routeInset, s), e = Math.min(0.05, lenI / 4), a1 = (pointAtLength(routeInset, Math.max(0, s - e)).angleDeg || 0) * Math.PI / 180, a2 = (pointAtLength(routeInset, Math.min(lenI, s + e)).angleDeg || 0) * Math.PI / 180;
    let d = Math.abs(((a2 - a1) * 180 / Math.PI + 540) % 360 - 180), n1 = { x: -Math.sin(a1), y: Math.cos(a1) }, n2 = { x: -Math.sin(a2), y: Math.cos(a2) }, dir = n1;
    if (d > 30 && d < 150) { const m = { x: n1.x + n2.x, y: n1.y + n2.y }, L = Math.hypot(m.x, m.y); if (L > 1e-9) dir = { x: m.x / L, y: m.y / L }; }
    return projectToPolygon(q, outline, dir).u; };
  const u0 = uOf(0), uProbe = uOf(Math.min(lenI, Math.max(lenI * 0.02, 0.5)));   /* 少し進んだ点で、輪郭をどちら向きにたどるか決める */
  const fwd = ((uProbe - u0) % per + per) % per, reversed = fwd > per / 2;   /* 進んだ点が、輪郭の弧長で逆向き（半周以上先）なら逆 */
  const unwrap = u => { let v = reversed ? ((u0 - u) % per + per) % per : ((u - u0) % per + per) % per; return v; };   /* 始点の投影を 0 にして、inset の向きに正の弧長 */
  const edgesU = breaks.map(s => s <= DEPS ? 0 : unwrap(uOf(s)));
  if (closed) edgesU[edgesU.length - 1] = per; else if (edgesU.at(-1) < DEPS) edgesU[edgesU.length - 1] = per;   /* 閉じた経路は一周・開いた経路で終点が始点に重なるときも一周 */
  for (let i = 1; i < edgesU.length; i++) if (edgesU[i] <= edgesU[i - 1] + DEPS) return null;   /* 投影が折り返す（輪郭と合っていない）ときは使わない */
  const lenPart = edgesU.at(-1);
  const seg = (edges, v) => { let i = 0; while (i + 2 < edges.length && v > edges[i + 1] + DEPS) i++; return i; };
  const toInset = (sOther, lenOther) => { const u = Math.max(0, Math.min(lenPart, sOther * lenPart / Math.max(DEPS, lenOther))), i = seg(edgesU, u), span = edgesU[i + 1] - edgesU[i]; return breaks[i] + (span > DEPS ? (u - edgesU[i]) / span : 0) * (breaks[i + 1] - breaks[i]); };
  const toOther = (sInset, lenOther) => { const s = Math.max(0, Math.min(lenI, sInset)), i = seg(breaks, s), span = breaks[i + 1] - breaks[i], u = edgesU[i] + (span > DEPS ? (s - breaks[i]) / span : 0) * (edgesU[i + 1] - edgesU[i]); return u * lenOther / lenPart; };
  return { lenPart, lenInset: lenI, breaks, edgesU, reversed, toInset, toOther };
}
/** 継ぎ目（帯の始点 s=0 が、曲線側の縫い線のどこに当たるか）を指定した対応表を返す（事業主 2026-10-28「帯の継ぎ目（始点）の位置を選べるように。上面の縫い線の始点をクリックで指定」）。
 *  seamS＝曲線側の縫い線（inset）の上の位置（弧長）。lenOther＝帯の長さ。closed＝曲線側の縫い線が閉じているか。
 *  閉じている（円・小判型）：帯の対応を、seamS に当たる帯の位置（toOther(seamS)）だけ回す＝帯の始点が seamS に来て、先は同じ向きに進む。
 *  開いている（U 字）：回せないので、seamS が縫い線の後ろ半分なら帯を逆向きにして、帯の始点を縫い線の終わりに当てる（flip）。前半分なら、そのまま。 */
export function withSeam(map, seamS, lenOther, closed) {
  const lenI = map.lenInset, wrap = v => ((v % lenOther) + lenOther) % lenOther;
  if (closed) {
    const b0 = map.toOther(Math.max(0, Math.min(lenI, seamS)), lenOther);
    return { ...map, flip: false, seam: seamS, toInset: (s, lo = lenOther) => map.toInset(wrap(s + b0), lo), toOther: (sI, lo = lenOther) => wrap(map.toOther(sI, lo) - b0) };
  }
  const flip = seamS > lenI / 2;
  return { ...map, flip, seam: seamS, toInset: flip ? (s, lo = lenOther) => map.toInset(lo - s, lo) : map.toInset, toOther: flip ? (sI, lo = lenOther) => lo - map.toOther(sI, lo) : map.toOther };
}

/** パッチワーク：縫い合わせ線（seams）から共有辺の穴を最適化する。
 *  戻り値 {holesByPath: Map(pathId → [{x,y,s,angleDeg}]), pairs:[{seamId,a:{pathId,s},b:{pathId,s}}], warnings:[{seamId,segment,pitchA,pitchB,diffPct}]}。 */
export function optimizePatchHoles(doc, { pitch = 4, tolerancePct = 15, junctionClearMm = null } = {}) {
  const clear = junctionClearMm ?? pitch / 2, routes = new Map(), bounds = new Map();
  const route = id => { if (!routes.has(id)) { const p = doc.paths.find(p => p.id === id); routes.set(id, p ? resolvePath(doc, p) : null); } return routes.get(id); };
  const addBound = (pathId, s, kind) => { const r = route(pathId); if (!r) return; const len = arcLength(r); s = Math.max(0, Math.min(len, s)); const list = bounds.get(pathId) || []; const hit = list.find(b => Math.abs(b.s - s) < 1e-6); if (hit) { if (kind === 'corner') hit.kind = 'corner'; else if (hit.kind === 'end') hit.kind = kind; } else list.push({ s, kind }); bounds.set(pathId, list); };
  // 1. 区切り：経路の端・縫い合わせ範囲の端・角を集め、相手側へ写す
  for (const seam of doc.seams || []) for (const side of [seam.a, seam.b]) { const r = route(side.pathId); if (!r) continue; const len = arcLength(r); addBound(side.pathId, 0, 'end'); addBound(side.pathId, len, 'end'); addBound(side.pathId, side.from, 'junction'); addBound(side.pathId, side.to, 'junction'); for (const c of cornerHoles(r, 'place')) addBound(side.pathId, c.s, 'corner'); }
  const map = (seam, from, s) => { const [src, dst] = from === 'a' ? [seam.a, seam.b] : [seam.b, seam.a]; const t = (s - src.from) / Math.max(DEPS, src.to - src.from); const u = seam.reversed ? 1 - t : t; return dst.from + u * (dst.to - dst.from); };
  for (let pass = 0; pass < 2; pass++) for (const seam of doc.seams || []) for (const from of ['a', 'b']) { const src = from === 'a' ? seam.a : seam.b, dst = from === 'a' ? seam.b : seam.a; for (const b of bounds.get(src.pathId) || []) if (b.s > src.from + 1e-6 && b.s < src.to - 1e-6) addBound(dst.pathId, map(seam, from, b.s), b.kind === 'corner' ? 'corner' : 'junction'); }
  // 2. 縫い合わせごと・区間ごとに N を決めて穴を置く
  const holesByPath = new Map(), pairs = [], warnings = [];
  const placed = (pathId, s) => (holesByPath.get(pathId) || []).some(h => Math.abs(h.s - s) < 1e-6);
  const put = (pathId, s) => { const r = route(pathId); if (r && r.closed && Math.abs(s - arcLength(r)) < 1e-6) s = 0; if (!r || placed(pathId, s)) return; const list = holesByPath.get(pathId) || []; list.push(pointAtLength(r, s)); holesByPath.set(pathId, list); };
  for (const seam of doc.seams || []) {
    const ra = route(seam.a.pathId), rb = route(seam.b.pathId); if (!ra || !rb) continue;
    const inRange = (side, b) => b.s >= side.from - 1e-6 && b.s <= side.to + 1e-6;
    const ba = (bounds.get(seam.a.pathId) || []).filter(b => inRange(seam.a, b)).sort((x, y) => x.s - y.s);
    for (let i = 0; i + 1 < ba.length; i++) {
      const s0 = ba[i], s1 = ba[i + 1], t0 = map(seam, 'a', s0.s), t1 = map(seam, 'a', s1.s), lb = Math.abs(t1 - t0), la = s1.s - s0.s;
      if (la < DEPS) continue;
      const c0 = s0.kind === 'junction' ? clear : 0, c1 = s1.kind === 'junction' ? clear : 0;
      const ua = la - c0 - c1; if (ua < DEPS) continue;
      const existingA = (holesByPath.get(seam.a.pathId) || []).filter(h => h.s > s0.s + 1e-6 - (c0 ? 0 : 1e-6) && h.s < s1.s - 1e-6 + (c1 ? 0 : 1e-6) && h.s >= s0.s - 1e-6 && h.s <= s1.s + 1e-6);
      const tb0 = Math.min(t0, t1), tb1 = Math.max(t0, t1);
      const existingB = (holesByPath.get(seam.b.pathId) || []).filter(h => h.s >= tb0 - 1e-6 && h.s <= tb1 + 1e-6);
      if (existingA.length >= 2 || existingB.length >= 2) {
        // 片側に既に穴があれば、その位置を相手へ写して対応させる（両側にあるときは数が合えば順に対応）
        const fromA = existingA.length >= existingB.length;
        const src = fromA ? existingA : existingB, mapTo = fromA ? (s => map(seam, 'a', s)) : (s => map(seam, 'b', s));
        const pa = fromA ? src.map(h => h.s) : src.map(h => mapTo(h.s)), pb = fromA ? src.map(h => mapTo(h.s)) : src.map(h => h.s);
        const pitchA = pa.length > 1 ? (Math.max(...pa) - Math.min(...pa)) / (pa.length - 1) : pitch, pitchB = pb.length > 1 ? (Math.max(...pb) - Math.min(...pb)) / (pb.length - 1) : pitch;
        const diffPct = Math.max(Math.abs(pitchA / pitch - 1), Math.abs(pitchB / pitch - 1)) * 100;
        if (diffPct > tolerancePct) warnings.push({ seamId: seam.id, segment: i, pitchA, pitchB, diffPct });
        for (let k = 0; k < pa.length; k++) { put(seam.a.pathId, pa[k]); put(seam.b.pathId, pb[k]); pairs.push({ seamId: seam.id, a: { pathId: seam.a.pathId, s: pa[k] }, b: { pathId: seam.b.pathId, s: pb[k] } }); }
        continue;
      }
      let m = matchPitch(ua, lb * ua / la, pitch, { prefer: 'both', tolerancePct });
      if (!m) { warnings.push({ seamId: seam.id, segment: i, pitchA: 0, pitchB: 0, diffPct: 100 }); continue; }
      if (m.warn) { for (const n of [m.n - 1, m.n + 1]) { if (n < 2) continue; const alt = { ...m, n, pitchA: ua / (n - 1), pitchB: lb * ua / la / (n - 1) }; alt.diffPct = Math.max(Math.abs(alt.pitchA / pitch - 1), Math.abs(alt.pitchB / pitch - 1)) * 100; alt.warn = alt.diffPct > tolerancePct; if (alt.diffPct < m.diffPct) m = alt; } }
      if (m.warn) warnings.push({ seamId: seam.id, segment: i, pitchA: m.pitchA, pitchB: m.pitchB, diffPct: m.diffPct });
      for (let k = 0; k < m.n; k++) {
        const sa = s0.s + c0 + (ua / (m.n - 1)) * k, sb = map(seam, 'a', sa);
        put(seam.a.pathId, sa); put(seam.b.pathId, sb); pairs.push({ seamId: seam.id, a: { pathId: seam.a.pathId, s: sa }, b: { pathId: seam.b.pathId, s: sb } });
      }
    }
  }
  for (const list of holesByPath.values()) list.sort((x, y) => x.s - y.s);
  return { holesByPath, pairs, warnings };
}

/** ピース寸法の提案：仕上がり辺長をピッチの整数倍にし、縦横の分割数を揃えて正方形に近づける。候補は squareness 降順。 */
export function suggestPatchSize({ targetMm = null, targetW = null, targetH = null, pitch = 4, seamAllowanceMm = 3, style = 'butt', thickness = 1.5, k = 0.5 } = {}) {
  const tw = targetW ?? targetMm, th = targetH ?? targetMm; if (!(tw > 0) || !(th > 0) || !(pitch > 0)) return [];
  const allowance = style === 'felled' ? seamAllowanceMm + foldAllowance(thickness, 180, { k }) : seamAllowanceMm;
  const nw = Math.max(1, Math.round(tw / pitch)), nh = Math.max(1, Math.round(th / pitch)), out = [];
  for (const a of [nw - 1, nw, nw + 1]) for (const b of [nh - 1, nh, nh + 1]) {
    if (a < 1 || b < 1 || (Math.abs(tw - th) < 1e-9 && Math.abs(a - b) > 1)) continue; // 正方形指定のときだけ縦横の分割数を揃える
    const fw = a * pitch, fh = b * pitch;
    out.push({ nW: a, nH: b, finishedW: fw, finishedH: fh, cutW: fw + 2 * allowance, cutH: fh + 2 * allowance, actualPitch: pitch, allowance, squareness: Math.min(fw, fh) / Math.max(fw, fh), error: Math.abs(fw - tw) + Math.abs(fh - th) });
  }
  const seen = new Set();
  return out.filter(c => { const key = c.nW + 'x' + c.nH; if (seen.has(key)) return false; seen.add(key); return true; }).sort((x, y) => Math.abs(tw - th) < 1e-9 ? (y.squareness - x.squareness || x.error - y.error) : (x.error - y.error || y.squareness - x.squareness)).slice(0, 3); // 正方形指定は正方形らしさ優先、縦横指定は目標に近い順
}
/** 格子状のピース群を作る。戻り値 {pieces:[{points(closed), col,row}], seams:[{a:{piece,edge},b:{piece,edge}}], pitch}。edge は 0=上,1=右,2=下,3=左。 */
export function patchGrid({ cols = 3, rows = 3, pitch = 4, seamAllowanceMm = 3, pieceW = null, pieceH = null, targetMm = 40, style = 'butt', thickness = 1.5, gapMm = 6, origin = { x: 0, y: 0 } } = {}) {
  const best = suggestPatchSize({ targetW: pieceW ?? targetMm, targetH: pieceH ?? targetMm, pitch, seamAllowanceMm, style, thickness })[0];
  if (!best) return null;
  const pieces = [], seams = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = origin.x + c * (best.cutW + gapMm), y = origin.y + r * (best.cutH + gapMm);
    pieces.push({ col: c, row: r, points: [{ x, y }, { x: x + best.cutW, y }, { x: x + best.cutW, y: y + best.cutH }, { x, y: y + best.cutH }], closed: true });
  }
  const idx = (c, r) => r * cols + c;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { if (c + 1 < cols) seams.push({ a: { piece: idx(c, r), edge: 1 }, b: { piece: idx(c + 1, r), edge: 3 } }); if (r + 1 < rows) seams.push({ a: { piece: idx(c, r), edge: 2 }, b: { piece: idx(c, r + 1), edge: 0 } }); }
  return { pieces, seams, size: best, pitch };
}
/** 折り線（2 点）で部品の点列を分け、inner でない側を法線方向に ΔL だけ伸ばした新しい点列を返す（折り代の自動付加）。 */
export function extendAcrossFold(points, fold, deltaMm) {
  const v = { x: fold.x2 - fold.x1, y: fold.y2 - fold.y1 }, len = Math.hypot(v.x, v.y); if (len < DEPS || !(deltaMm > 0)) return points.map(p => ({ ...p }));
  const n = { x: -v.y / len, y: v.x / len }, side = p => (p.x - fold.x1) * n.x + (p.y - fold.y1) * n.y;
  const far = fold.inner ? 1 : -1; // inner=true は法線の正側を内側として、負側（折り線の先）を伸ばす
  return points.map(p => Math.sign(side(p)) === far ? { x: p.x + n.x * far * deltaMm, y: p.y + n.y * far * deltaMm } : { ...p });
}
/* 旧 komaStitchLine（A の縫い線＝辺から B の厚み/2）は 2026-10-28 に廃止：駒合わせの縫い線は本体・側面とも面の上・縁から同じ距離（app.js makeKomaLines）。 */


/* ---- パッチワークの柄（アーガイル・市松）：囲まれた図形を柄のピースに分ける ---- */
const signedAreaOf = ps => ps.reduce((s, q, i) => { const r = ps[(i + 1) % ps.length]; return s + q.x * r.y - r.x * q.y; }, 0) / 2;
const TILE_EPS = 1e-6; /* マスの数を決めるときの浮動小数の誤差（マス数に対する比） */
/** パッチワークの柄の登録表。tiles(bbox, cell, off) は bbox を隙間なく覆う凸多角形（辺で接する）の配列 [{points, parity}] を返す。
 *  off={x,y}（mm・＋は右・下）は柄の基準の中心を枠の中心からずらす量（既定 0＝上下左右対称）。ratio はひし形の高さ÷幅（アーガイルだけが使う・既定 1.5＝幅2：高さ3）。
 *  period(cell, ratio) は柄（色まで含めて）がぴったり重なるずらし量 {x,y}。usesAngle の柄は、斜めの線の角度（patchAngleRatio）を使う。 */
export const PATCH_ARGYLE_RATIO = 1.5, PATCH_ANGLE_MIN = 20, PATCH_ANGLE_MAX = 80;
/** アーガイルの斜めの線の角度（水平から・度）→ ひし形の高さ÷幅。未指定（null・undefined）と、いままでの 56.3度（幅2：高さ3）は 1.5 ちょうど。20〜80度の外・数でない値は null（作れない）。 */
export function patchAngleRatio(angleDeg) {
  if (angleDeg === null || angleDeg === undefined) return PATCH_ARGYLE_RATIO;
  if (typeof angleDeg !== 'number' || !Number.isFinite(angleDeg) || angleDeg < PATCH_ANGLE_MIN || angleDeg > PATCH_ANGLE_MAX) return null;
  if (Math.abs(angleDeg - Math.atan(PATCH_ARGYLE_RATIO) * 180 / Math.PI) <= 0.05) return PATCH_ARGYLE_RATIO; /* 56.3度と入れても、いままでと同じ形（誤差で形が少し変わらない） */
  return Math.tan(angleDeg * Math.PI / 180);
}
export const PATCH_PATTERNS = {
  ichimatsu: {
    ja: '市松', en: 'Ichimatsu (checker)',
    period: cell => ({ x: 2 * cell, y: 2 * cell }),
    tiles(b, cell, off = { x: 0, y: 0 }) {
      /* 図形の中心を基準に並べる＝端の半端なピースが左右・上下で同じ大きさになる（左上から並べると右と下にだけ半端が集まる）。
         幅がちょうど整数倍のとき浮動小数の誤差で列が1つ増える（＝全部が半端にずれる）のを TILE_EPS で防ぐ */
      const cols = Math.max(1, Math.ceil((b.maxX - b.minX) / cell - TILE_EPS)), rows = Math.max(1, Math.ceil((b.maxY - b.minY) / cell - TILE_EPS)), out = [];
      const x0 = (b.minX + b.maxX) / 2 + off.x - cols * cell / 2, y0 = (b.minY + b.maxY) / 2 + off.y - rows * cell / 2;
      /* ずらしても枠が隙間なく覆われるよう、枠にかかるマスの番号だけを並べる（ずらし量 0 なら 0〜cols-1・0〜rows-1 と同じ）。色は基準のマスからの番号の偶奇＝ずらすとマスは色ごと動く */
      const i0 = Math.floor((b.minX - x0) / cell + TILE_EPS), i1 = Math.ceil((b.maxX - x0) / cell - TILE_EPS), j0 = Math.floor((b.minY - y0) / cell + TILE_EPS), j1 = Math.ceil((b.maxY - y0) / cell - TILE_EPS);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const x = x0 + i * cell, y = y0 + j * cell; out.push({ parity: (((i + j) % 2) + 2) % 2, points: [{ x, y }, { x: x + cell, y }, { x: x + cell, y: y + cell }, { x, y: y + cell }] }); }
      return out;
    },
  },
  argyle: {
    ja: 'アーガイル', en: 'Argyle',
    usesAngle: true,
    period: (cell, ratio = PATCH_ARGYLE_RATIO) => ({ x: cell, y: cell * ratio }),
    tiles(b, cell, off = { x: 0, y: 0 }, ratio = PATCH_ARGYLE_RATIO) {
      /* 図形の中心にひし形の中心を置き、そこから上下左右へ並べる＝端の半端なひし形が左右・上下で対称になる（ずらし量があれば、その分だけ中心を動かす。並べる範囲もずらし量の分だけ広げる）。幅＝1マスの大きさ・高さ＝幅×ratio（斜めの線の傾きの tan） */
      const w = cell, h = cell * ratio, cx0 = (b.minX + b.maxX) / 2 + off.x, cy0 = (b.minY + b.maxY) / 2 + off.y, kMax = Math.ceil(((b.maxY - b.minY) / 2 + Math.abs(off.y)) / (h / 2)) + 1, iMax = Math.ceil(((b.maxX - b.minX) / 2 + Math.abs(off.x)) / w) + 1, out = [];
      for (let k = -kMax; k <= kMax; k++) for (let i = -iMax; i <= iMax; i++) {
        const odd = ((k % 2) + 2) % 2, cx = cx0 + i * w + odd * w / 2, cy = cy0 + k * h / 2;
        if (cx + w / 2 < b.minX || cx - w / 2 > b.maxX || cy + h / 2 < b.minY || cy - h / 2 > b.maxY) continue;
        out.push({ parity: odd /* 辺で接する隣のひし形は必ず行が1つずれる＝行の偶奇で2色に塗り分けられる */, points: [{ x: cx, y: cy - h / 2 }, { x: cx + w / 2, y: cy }, { x: cx, y: cy + h / 2 }, { x: cx - w / 2, y: cy }] });
      }
      return out;
    },
  },
};
/** 多角形から、重なった頂点と一直線上の頂点を取り除く。 */
function cleanPolygon(points, eps = 1e-7) {
  let ps = points.filter((q, i) => distance(q, points[(i + points.length - 1) % points.length]) > eps);
  for (let changed = true; changed && ps.length >= 3;) {
    changed = false;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[(i + ps.length - 1) % ps.length], b = ps[i], c = ps[(i + 1) % ps.length];
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) <= eps * Math.max(1, distance(a, b) * distance(b, c))) { ps = ps.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return ps;
}
/** 凸な clip で任意の多角形 subject を切り抜く（Sutherland–Hodgman）。面積のない結果は []。 */
export function clipPolygonByConvex(subject, clip) {
  const win = signedAreaOf(clip) >= 0 ? clip : [...clip].reverse();
  let out = subject;
  for (let i = 0; i < win.length && out.length; i++) {
    const a = win[i], c = win[(i + 1) % win.length], input = out; out = [];
    const side = q => (c.x - a.x) * (q.y - a.y) - (c.y - a.y) * (q.x - a.x);
    const cut = (q, r) => { const d1 = side(q), d2 = side(r), t = d1 / (d1 - d2); return { x: q.x + (r.x - q.x) * t, y: q.y + (r.y - q.y) * t }; };
    for (let j = 0; j < input.length; j++) {
      const q = input[j], r = input[(j + 1) % input.length], qi = side(q) >= -1e-9, ri = side(r) >= -1e-9;
      if (qi && ri) out.push(r); else if (qi) out.push(cut(q, r)); else if (ri) { out.push(cut(q, r)); out.push(r); }
    }
  }
  out = cleanPolygon(out);
  return out.length >= 3 && Math.abs(signedAreaOf(out)) > 1e-9 ? out : [];
}
/** 同じ位置に重なった同じ図形（コピーを元の上に重ねて貼ったときなど）を1つにする（先のものを残す）。重なった線があると、端点で3本以上が集まって、つながりが枝分かれし、閉じた囲みに見えなくなるため（事業主 2026-10-25「長丸の中にパッチワークを入れたいのに、その外の全体の枠に作図される」）。線・円弧・円・折れ線が対象。座標は 0.001mm で丸めて比べる（コピーの計算の誤差は、これより十分小さい）。 */
export function dedupeCoincident(shapes) {
  const r = v => Math.round(v * 1000) / 1000, pt = p => r(p.x) + ',' + r(p.y), deg = v => r(((v % 360) + 360) % 360), seen = new Set(), out = [];
  for (const s of shapes) {
    let key = null;
    if (s.type === 'line') { const a = r(s.x1) + ',' + r(s.y1), b = r(s.x2) + ',' + r(s.y2); key = 'L' + (a < b ? a + '|' + b : b + '|' + a); }
    else if (s.type === 'arc') key = 'A' + r(s.cx) + ',' + r(s.cy) + ',' + r(s.r) + ',' + deg(s.startDeg) + ',' + deg(s.endDeg);
    else if (s.type === 'circle') key = 'C' + r(s.cx) + ',' + r(s.cy) + ',' + r(s.r);
    else if (s.type === 'polyline' && Array.isArray(s.points)) { const f = s.points.map(pt).join(';'), g = s.points.map(pt).reverse().join(';'); key = 'P' + (s.closed ? 'c' : 'o') + (f < g ? f : g); }
    if (key !== null) { if (seen.has(key)) continue; seen.add(key); }
    out.push(s);
  }
  return out;
}
/** 実線だけで囲まれた閉じた経路（連結した線・閉じた折れ線・円など）の多角形を返す。点線（lineStyle 'dashed'）は辺に使わない。同じ位置に重なった同じ図形は1つとして数える。 */
export function closedRegions(shapes, tol = 0.01, { dashed = false } = {}) {   /* dashed を true にすると、点線も辺に使う（選んだ線を囲みとして使うとき） */
  const solid = dedupeCoincident(shapes.filter(s => (dashed || s.lineStyle !== 'dashed') && ['line', 'arc', 'bezier', 'polyline', 'circle', 'path'].includes(s.type))), out = [];
  for (const chain of chainShapes(solid, tol)) {
    if (!chain.closed) continue;
    const pts = [];
    for (const it of chain.items) { let ps = flattenShape(it.shape, 0.05); if (it.reversed) ps = [...ps].reverse(); pts.push(...(pts.length && distance(pts.at(-1), ps[0]) < tol ? ps.slice(1) : ps)); }
    if (pts.length > 1 && distance(pts[0], pts.at(-1)) < tol) pts.pop();
    if (pts.length >= 3) out.push({ shapeIds: chain.shapeIds, points: pts, area: areaOf(pts) });
  }
  return out;
}
export const insidePolygon = (p, ps) => { let inside = false; for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) if ((ps[i].y > p.y) !== (ps[j].y > p.y) && p.x < (ps[j].x - ps[i].x) * (p.y - ps[i].y) / (ps[j].y - ps[i].y) + ps[i].x) inside = !inside; return inside; };
/** 点 p を内側に含む、最も内側（面積最小）の囲まれた図形。無ければ null。 */
export function regionAt(shapes, p, tol = 0.01) {
  return closedRegions(shapes, tol).filter(r => insidePolygon(p, r.points)).sort((a, b) => a.area - b.area)[0] || null;
}
/** 閉じた領域（closedRegions の要素）のうち、ほかの領域の内側に入っていない、いちばん外の囲みだけ。 */
export function outerRegions(regions) { return regions.filter(r => !regions.some(o => o !== r && o.area > r.area + 1e-9 && insidePolygon(r.points[0], o.points))); }
/** 図形の端から端までを細かく取った点（折れ線にしてから、各辺の中点も足す）。外周の「縁の上にのっているか」の判定に使う。 */
const edgeSamples = s => { const ps = flattenShape(s, 0.05); return ps.flatMap((p, i) => i + 1 < ps.length ? [p, { x: (p.x + ps[i + 1].x) / 2, y: (p.y + ps[i + 1].y) / 2 }] : [p]); };
/** 輪（多角形の点の並び rings）の縁の上に、全部のっている図形（線・円弧・曲線・折れ線）の id。二重に重なった同じ線や、縁の途中で切れた線が入る。縁に接する辺だけが縁の上にあるマスの折れ線は入らない。 */
export function shapesOnRings(rings, shapes, { tol = 0.1 } = {}) {
  const polys = rings.map(points => ({ type: 'polyline', closed: true, points })), out = [];
  for (const s of shapes) { const smp = edgeSamples(s); if (smp.length && polys.some(g => smp.every(p => distToShape(g, p) <= tol))) out.push(s.id); }
  return out;
}
/** 別の（より長い、同じ長さなら先の）図形の上に、全部のっている図形をのぞく。二重の線があると、輪郭の端が枝分かれして、一周つながった輪郭が見つからないため。 */
export function dropCovered(cand, tol) {
  const info = cand.map(s => ({ s, bb: bboxOf(s), len: arcLength(s), smp: null })), dead = new Set();
  for (let i = 0; i < info.length; i++) for (let j = 0; j < info.length; j++) {
    const A = info[i], B = info[j]; if (i === j || dead.has(A.s.id) || A.len > B.len + 1e-9 || (Math.abs(A.len - B.len) <= 1e-9 && i < j)) continue;   /* A は B より短い（同じ長さなら、あとの図形が A） */
    if (A.bb.minX < B.bb.minX - tol || A.bb.maxX > B.bb.maxX + tol || A.bb.minY < B.bb.minY - tol || A.bb.maxY > B.bb.maxY + tol) continue;
    A.smp ??= edgeSamples(A.s); if (A.smp.every(p => distToShape(B.s, p) <= tol)) dead.add(A.s.id);
  }
  return cand.filter(s => !dead.has(s.id));
}
/** 選んだ図形（shapes）の外周をつくる線：{ ids, enclosing }。
 *  ①選んだ図形のうち、線・円弧・曲線・開いた折れ線で一周つながった輪郭（いちばん外の囲み）とその縁の上に全部のっている線（二重に重なった同じ線・縁の途中で切れた線）。中の線・円・マスの折れ線（縁に接する辺だけが縁の上）は含めない。点線も辺に使う。
 *  ②選んだ図形の中に輪郭がなければ（パッチだけを選んだ・外周の一部だけを選んだ）、図面の全体（within）から、選んだ図形の中心を囲む、いちばん小さな輪郭（enclosing＝true）。
 *  ③選んだものが、閉じた折れ線（長方形など）だけのときは、その輪郭。どれも無ければ ids は []（線が途中で切れて輪郭が閉じていないときも []）。（事業主 2026-10-26「外周だけ青色にしたい」） */
export function outlineOf(shapes, { within = null, tol = 0.1 } = {}) {
  const isOpen = s => ['line', 'arc', 'bezier', 'polyline', 'path'].includes(s.type), loops = list => outerRegions(closedRegions(dropCovered(list, tol), 0.01, { dashed: true }));
  const cand = shapes.filter(isOpen), pack = (outers, pool, enclosing) => { const ids = new Set(outers.flatMap(r => r.shapeIds)); for (const id of shapesOnRings(outers.map(r => r.points), pool.filter(s => !ids.has(s.id)), { tol })) ids.add(id); return { ids: [...ids], enclosing }; };
  let outers = loops(cand.filter(s => !s.closed)); if (outers.length) return pack(outers, cand, false);
  if (within && shapes.length) {
    const boxes = shapes.map(bboxOf), c = { x: (Math.min(...boxes.map(b => b.minX)) + Math.max(...boxes.map(b => b.maxX))) / 2, y: (Math.min(...boxes.map(b => b.minY)) + Math.max(...boxes.map(b => b.maxY))) / 2 };
    const pool = within.filter(s => isOpen(s) && !s.closed), around = closedRegions(dropCovered(pool, tol), 0.01, { dashed: true }).filter(r => insidePolygon(c, r.points)).sort((a, b) => a.area - b.area);
    if (around.length) return pack([around[0]], pool, true);
  }
  if (cand.some(s => !s.closed)) return { ids: [], enclosing: false };   /* 線が途中で切れている（輪郭が閉じていない）ときは、マスの折れ線を外周にしない */
  outers = loops(cand); return outers.length ? pack(outers, cand, false) : { ids: [], enclosing: false };
}
export const outlineShapeIds = (shapes, opts) => outlineOf(shapes, opts).ids;
/** 囲まれた図形（closedRegions の要素）の外枠を、列数 × 行数のマスに分けて、囲みの形で切り抜いたピースを返す（fillRegionPattern と同じ形）。
 *  pitch を渡さないとき：マスは長方形で、大きさは「外枠の幅÷列数」×「外枠の高さ÷行数」。
 *  pitch（穴の間隔 mm）を渡すとき：マスの1辺を pitch の整数倍にする（外枠からはみ出さない側へ丸める・最小 2 倍）。格子全体は外枠の中央に置き、外枠の縁には余白が残る。
 *  どちらも、囲みの外には出ない（囲みの形で切り抜く）。囲みが長方形ならちょうど列×行のピース、丸みのある囲みなら、角のピースは丸みの形で切れる。
 *  マスの面積比が minAreaRatio 未満の端切れは除く。parity は市松の2色用（(列+行) の偶奇）。各ピースの cell は、切り抜く前の長方形のマス {x,y,w,h}（穴の格子点の基準）。
 *  pitch が大きすぎて、1マスが pitch の2倍未満にしかならないときは { tooSmall: true } を返す。 */
export function gridFillRegion(region, cols, rows, { minAreaRatio = 0.05, maxTiles = 4000, pitch = null } = {}) {
  const nc = Math.round(cols), nr = Math.round(rows); if (!region || !(nc >= 1) || !(nr >= 1)) return null;
  if (nc * nr > maxTiles) return { tooMany: true, pieces: [], dropped: 0, tiles: nc * nr };
  const xs = region.points.map(q => q.x), ys = region.points.map(q => q.y), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), bw = maxX - minX, bh = maxY - minY;
  let w = bw / nc, h = bh / nr, x00 = minX, y00 = minY;
  if (pitch !== null && pitch !== undefined) {
    if (!(pitch > 0)) return null;
    const kx = Math.floor(bw / nc / pitch + 1e-9), ky = Math.floor(bh / nr / pitch + 1e-9);
    if (kx < 2 || ky < 2) return { tooSmall: true, pieces: [], dropped: 0, tiles: nc * nr };
    w = kx * pitch; h = ky * pitch; x00 = minX + (bw - nc * w) / 2; y00 = minY + (bh - nr * h) / 2;
  }
  const pieces = []; let dropped = 0;
  for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
    const x0 = x00 + i * w, y0 = y00 + j * h, tile = [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }];
    const clipped = clipPolygonByConvex(region.points, tile); if (!clipped.length) continue;
    const area = areaOf(clipped), full = w * h;
    if (area < full * minAreaRatio) { dropped++; continue; }
    pieces.push({ points: clipped, area, parity: (i + j) % 2, whole: Math.abs(area - full) < 1e-6, cell: { x: x0, y: y0, w, h }, col: i, row: j });
  }
  return { pieces, dropped, tiles: nc * nr, cell: { w, h }, margin: { x: x00 - minX, y: y00 - minY } };
}
/** 格子（斜めの2方向のひし形）：囲み（region）の外枠の幅を cols 等分した幅 w のひし形を、囲みの中心を基準に、上下左右対称に並べ、囲みの形で切り抜く（並べ方はアーガイルと同じ）。
 *  列・行は小数もよい（3.2列など）。列＝真ん中の段に並ぶひし形の数（列を丸めた数が偶数なら、枠の中心にひし形の頂点が来るよう半マスずらす）。
 *  angle（度）が null・空のとき：ひし形の高さ h＝外枠の高さ÷行数（斜めの線の角度は、列・行から決まる）。angle が数のとき：その角度（h＝w×tan・行は目安になる）。20〜80度の外は { badAngle: true, theta }。
 *  pitch（穴の間隔 mm）を渡すと、ひし形の1辺を調整して、縫い線（縁から pitch/2 内側）の上の穴が、向かい合う2本のあいだで、同じ位置に pitch おきにちょうど並ぶようにする（45度なら、4つの穴が1辺 pitch の正方形の角になる）。小さすぎて1か所も置けないときは { tooSmall: true }。
 *  shift={x,y}（mm）は、さらに柄ぜんたいをずらす量（既定 0）。戻り値は fillRegionPattern と同じ形に、spec={ w, h, theta, auto, adjusted }（theta＝水平から測った斜めの線の角度・度）を足したもの。 */
export function diamondGridFill(region, cols, rows, { angle = null, shift = null, pitch = null, minAreaRatio = 0.05, maxTiles = 4000, preferNear = false } = {}) {
  if (!region || !(cols >= 1) || !(rows >= 1)) return null;
  const xs = region.points.map(q => q.x), ys = region.points.map(q => q.y), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys); if (!(bw > 0) || !(bh > 0)) return null;
  let w = bw / cols; const auto = angle === null || angle === undefined || angle === '', theta = auto ? Math.atan((bh / rows) / w) * 180 / Math.PI : Number(angle);
  const ratio = patchAngleRatio(theta); if (ratio === null) return { badAngle: true, theta, pieces: [], dropped: 0, tiles: 0 };
  let adjusted = false, bad = 0, steps = null;
  const shiftOf = ww => ({ x: (Math.round(cols) % 2 === 0 ? ww / 2 : 0) + (Number(shift?.x) || 0), y: Number(shift?.y) || 0 });
  let best = null;
  if (pitch > 0) {   /* 1辺 L のひし形で、縫い線の上の穴が置ける範囲は L − pitch×cot(鋭角/2)。これを pitch の整数倍にする。n の候補（四捨五入した n と、その前後）から、縫い線を引けないピース（細すぎて縮められない）がいちばん少ないものを選ぶ（同じなら、もとの幅にいちばん近いもの） */
    const h0 = w * ratio, L = Math.hypot(w / 2, h0 / 2), cot = Math.max(w, h0) / Math.min(w, h0), n0 = Math.round((L - pitch * cot) / pitch);
    if (n0 < 1) return { tooSmall: true, pieces: [], dropped: 0, tiles: 0, spec: { w, h: h0, theta, auto, adjusted: false } };
    const cands = [];
    for (const n of [n0, n0 + 1, n0 - 1]) {
      if (n < 1) continue; const w2 = w * (n * pitch + pitch * cot) / L, f = fillRegionPattern(region, 'argyle', { cell: w2, angle: theta, shift: shiftOf(w2), minAreaRatio, maxTiles }); if (!f || f.tooMany) continue;
      const b = f.pieces.filter(pc => !insetPolygonFit(pc.points, pitch / 2)).length;   /* 枠の角の丸みで頂点が減るピースも、縫い線が引けるものとして数える */
      cands.push({ w: w2, fill: f, bad: b });
    }
    /* 選び方：既定は、縫い線を引けないピースがいちばん少ない段階（同じなら目標に近い方）。preferNear のときは、目標にいちばん近い段階（同じなら、引けないピースが少ない方）＝段階の飛びが小さい（事業主 2026-10-23「菱の高さ53と54・幅48と49の差が激しい」→ 決定A：切り替えを足す） */
    const dist = c => Math.abs(c.w - w), better = (a, b) => preferNear ? (dist(a) < dist(b) - 1e-9 || (Math.abs(dist(a) - dist(b)) <= 1e-9 && a.bad < b.bad)) : (a.bad < b.bad || (a.bad === b.bad && dist(a) < dist(b) - 1e-9));
    for (const c of cands) if (!best || better(c, best)) best = c;
    if (!best) return null; adjusted = Math.abs(best.w - w) > 1e-9; w = best.w; bad = best.bad;
    steps = cands.slice().sort((a, b) => a.w - b.w).map(c => ({ w: c.w, h: c.w * ratio, bad: c.bad, pieces: c.fill.pieces.length, chosen: c === best }));   /* 選べる大きさの段階（案内に出す） */
  }
  const fill = best?.fill || fillRegionPattern(region, 'argyle', { cell: w, angle: theta, shift: shiftOf(w), minAreaRatio, maxTiles }); if (!fill) return null;
  return { ...fill, spec: { w, h: w * ratio, theta, auto, adjusted, bad, ...(steps ? { steps } : {}) } };
}
/** 1マス（長方形 cell={x,y,w,h}）の穴の格子点：縁から pitch/2 だけ内側の長方形の周りを、左上の角から時計回りに、pitch おきに並べた点。
 *  マスの辺が pitch の整数倍なら、角にも穴が来て、周りの穴の間隔は、角をまわっても、すべて pitch ちょうど。隣のマスの穴とは、境をはさんで pitch はなれ、境に沿った位置がそろう（4つの穴が1辺 pitch の正方形の角になる）。 */
export function gridRingPoints(cell, pitch) {
  const a = cell.w - pitch, b = cell.h - pitch, h2 = pitch / 2; if (!(pitch > 0) || a < -1e-9 || b < -1e-9) return [];
  const n = Math.max(1, Math.round((2 * a + 2 * b) / pitch)), out = [];
  for (let k = 0; k < n; k++) {
    const s = k * pitch;
    if (s < a - 1e-9) out.push({ x: cell.x + h2 + s, y: cell.y + h2 });
    else if (s < a + b - 1e-9) out.push({ x: cell.x + cell.w - h2, y: cell.y + h2 + (s - a) });
    else if (s < 2 * a + b - 1e-9) out.push({ x: cell.x + cell.w - h2 - (s - a - b), y: cell.y + cell.h - h2 });
    else out.push({ x: cell.x + h2, y: cell.y + cell.h - h2 - (s - 2 * a - b) });
  }
  return out;
}
/** 柄のずらし量 {x,y}（mm・＋は右・下）を整える：数にならない値は 0。柄がぴったり重なる周期より大きい分は捨てる（結果は同じで、並べる範囲が広がりすぎない）。 */
export function patchShiftOf(pattern, cell, shift, ratio) {
  const num = v => Number.isFinite(Number(v)) ? Number(v) : 0, per = pattern.period(cell, ratio);
  return { x: num(shift?.x) % per.x, y: num(shift?.y) % per.y };
}
/** 囲まれた図形（closedRegions の要素）を柄のマスで切り分け、ピース多角形を返す。マスの面積比が minAreaRatio 未満の端切れは除く。
 *  shift={x,y}（mm・＋は右・下）は柄ぜんたいを図形の中心からずらす量（既定 0）。ずらしても柄は図形の輪郭で切られたまま。
 *  angle（度）はアーガイルの斜めの線の水平からの角度（既定 56.3＝幅2：高さ3）。20〜80度の外・数でない値は null（作れない）。市松は使わない。 */
export function fillRegionPattern(region, patternId, { cell = 20, minAreaRatio = 0.05, maxTiles = 4000, shift = null, angle = null } = {}) {
  const pattern = PATCH_PATTERNS[patternId]; if (!pattern || !(cell > 0) || !region) return null;
  const ratio = pattern.usesAngle ? patchAngleRatio(angle) : PATCH_ARGYLE_RATIO; if (ratio === null) return null;
  const xs = region.points.map(q => q.x), ys = region.points.map(q => q.y), box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const tiles = pattern.tiles(box, cell, patchShiftOf(pattern, cell, shift, ratio), ratio); if (tiles.length > maxTiles) return { tooMany: true, pieces: [], dropped: 0, tiles: tiles.length };
  const pieces = []; let dropped = 0;
  for (const tile of tiles) {
    const clipped = clipPolygonByConvex(region.points, tile.points); if (!clipped.length) continue;
    const area = areaOf(clipped), full = areaOf(tile.points);
    if (area < full * minAreaRatio) { dropped++; continue; }
    pieces.push({ points: clipped, area, parity: tile.parity, whole: Math.abs(area - full) < 1e-6 });
  }
  return { pieces, dropped, tiles: tiles.length };
}

/** 隣り合う多角形ピースの共有辺（一直線上で重なる辺）から縫い合わせを求める。
 *  pieces は閉じた多角形の頂点配列（最初の頂点から順に周る経路）。戻り値 [{a:{piece,from,to}, b:{piece,from,to}, reversed}]。
 *  from/to は各ピースの経路上の道のり(mm・昇順)。reversed は b の辺が a の辺と逆向きに走るとき true。重なりが minOverlap 未満は無視。 */
export function patchSeamsFromPieces(pieces, { minOverlap = 0.5, tol = 1e-3 } = {}) {
  const info = pieces.map(ps => { const cum = [0]; for (let i = 0; i < ps.length; i++) cum.push(cum[i] + distance(ps[i], ps[(i + 1) % ps.length])); const xs = ps.map(q => q.x), ys = ps.map(q => q.y); return { ps, cum, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }; });
  const seams = [];
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const P = info[i], Q = info[j];
    if (P.maxX < Q.minX - tol || Q.maxX < P.minX - tol || P.maxY < Q.minY - tol || Q.maxY < P.minY - tol) continue;
    for (let e = 0; e < P.ps.length; e++) {
      const a0 = P.ps[e], a1 = P.ps[(e + 1) % P.ps.length], lenE = P.cum[e + 1] - P.cum[e]; if (lenE < DEPS) continue;
      const ux = (a1.x - a0.x) / lenE, uy = (a1.y - a0.y) / lenE, along = q => (q.x - a0.x) * ux + (q.y - a0.y) * uy, off = q => Math.abs((q.x - a0.x) * uy - (q.y - a0.y) * ux);
      for (let f = 0; f < Q.ps.length; f++) {
        const b0 = Q.ps[f], b1 = Q.ps[(f + 1) % Q.ps.length], lenF = Q.cum[f + 1] - Q.cum[f]; if (lenF < DEPS || off(b0) > tol || off(b1) > tol) continue;
        const t0 = along(b0), t1 = along(b1), lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(lenE, Math.max(t0, t1));
        if (hi - lo < minOverlap) continue;
        const u = t => (t - t0) / (t1 - t0) * lenF, qa = u(lo), qb = u(hi);
        seams.push({ a: { piece: i, from: P.cum[e] + lo, to: P.cum[e] + hi, edge: e, lo, hi }, b: { piece: j, from: Q.cum[f] + Math.min(qa, qb), to: Q.cum[f] + Math.max(qa, qb), edge: f, lo: Math.min(qa, qb), hi: Math.max(qa, qb) }, reversed: t1 < t0 });
      }
    }
  }
  return seams;
}

/** 縫い穴を縁から置いてはいけない距離（mm）。革の縁が裂けるのを避けるため、菱目は縁から 2.5mm 以内に置かない。 */
export const PATCH_EDGE_MIN_MM = 2.5;
/** 多角形のピースを縁から d mm 内側へ縮めた縫い線の多角形（頂点は元と1対1）。つぶれる・辺が裏返るときは null。 */
export function insetPolygon(points, d) {
  if (!(d > 0) || points.length < 3) return null;
  const r = offsetPolyline(points, -d, true); if (r.length !== points.length) return null;
  if (!(areaOf(r) > 1e-6) || areaOf(r) >= areaOf(points) - 1e-9) return null;
  for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length], c = r[i], e = r[(i + 1) % r.length]; if ((b.x - a.x) * (e.x - c.x) + (b.y - a.y) * (e.y - c.y) <= 0) return null; }
  return r;
}
/** insetPolygon で引けないときの引き直し：縁から d mm 内側へ寄せた形を、頂点の数が変わってもよいものとして作る（事業主 2026-10-23「四隅の格子付近に丸目がつかない」：枠の角の丸みの細かい辺が、寄せると潰れて頂点が減り、角のピース8個に縫い線が引けなかった）。
 *  寄せた形は、ピースの中に収まり、縁から d（0.02mm の誤差まで）以上はなれているときだけ返す。頂点の数が同じなのに insetPolygon が断ったもの（辺が裏返る）は、ここでも断る。 */
export function insetPolygonFit(points, d) {
  const strict = insetPolygon(points, d); if (strict) return strict;
  if (!(d > 0) || points.length < 3) return null;
  const r = offsetPolyline(points, -d, true); if (r.length < 3 || r.length === points.length) return null;
  if (!(areaOf(r) > 1e-6) || areaOf(r) >= areaOf(points) - 1e-9) return null;
  const shape = { type: 'polyline', closed: true, points };
  return r.every(q => insidePolygon(q, points) && distToShape(shape, q) >= d - 0.02) ? r : null;
}
/** ピース O の辺 k（まっすぐな辺）に対応する、縫い線 I の辺の番号。頂点の数が同じなら辺の番号そのまま。違うとき（insetPolygonFit で頂点が減った）は、向きが同じで、辺から d はなれた平行な辺のうち、重なりがいちばん長いもの。無ければ null。 */
function insetEdgeIndex(O, I, k, d) {
  if (I.length === O.length) return k;
  const o0 = O[k], o1 = O[(k + 1) % O.length], len = distance(o0, o1); if (len < DEPS) return null;
  const ux = (o1.x - o0.x) / len, uy = (o1.y - o0.y) / len; let best = null;
  for (let m = 0; m < I.length; m++) {
    const i0 = I[m], i1 = I[(m + 1) % I.length], l = distance(i0, i1); if (l < DEPS) continue;
    if (((i1.x - i0.x) * ux + (i1.y - i0.y) * uy) / l < 0.9999) continue;   /* 向きが同じ */
    if (Math.abs(Math.abs((i0.x - o0.x) * -uy + (i0.y - o0.y) * ux) - d) > 0.02) continue;   /* 辺から d はなれている */
    const a0 = (i0.x - o0.x) * ux + (i0.y - o0.y) * uy, a1 = (i1.x - o0.x) * ux + (i1.y - o0.y) * uy, overlap = Math.min(len, a1) - Math.max(0, a0);
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { m, overlap };
  }
  return best ? best.m : null;
}
/** パッチワークのクロスステッチ用の縫い線：各ピースの縁から d mm 内側の縫い線（insets）と、隣り合うピースの縫い線どうしの縫い合わせ（seams）を返す。
 *  seams は縫い線の経路上の道のり（from/to）で、共有辺（外形）の重なりを縫い線へ垂直に写したもの。縫い線がつぶれたピースは対象外。 */
export function patchInsetStitch(polys, d, opts = {}) {
  const insets = polys.map(p => insetPolygonFit(p, d)?.map(q => ({ x: +q.x.toFixed(4), y: +q.y.toFixed(4) }))), cumOf = ps => { const c = [0]; for (let i = 0; i < ps.length; i++) c.push(c[i] + distance(ps[i], ps[(i + 1) % ps.length])); return c; };
  const cums = insets.map(ps => ps && cumOf(ps));
  const mapSide = (side) => {
    const O = polys[side.piece], I = insets[side.piece], k = side.edge, o0 = O[k], o1 = O[(k + 1) % O.length], m = insetEdgeIndex(O, I, k, d); if (m === null) return null;
    const i0 = I[m], i1 = I[(m + 1) % I.length], lenO = distance(o0, o1), lenI = distance(i0, i1); if (lenO < DEPS || lenI < DEPS) return null;
    const ux = (o1.x - o0.x) / lenO, uy = (o1.y - o0.y) / lenO, wx = (i1.x - i0.x) / lenI, wy = (i1.y - i0.y) / lenI;
    const along = t => { const px = o0.x + ux * t, py = o0.y + uy * t; return Math.max(0, Math.min(lenI, (px - i0.x) * wx + (py - i0.y) * wy)); };
    const s0 = cums[side.piece][m] + along(side.lo), s1 = cums[side.piece][m] + along(side.hi), from = Math.min(s0, s1), to = Math.max(s0, s1);
    return to - from > (opts.minOverlap ?? 0.5) ? { piece: side.piece, from, to } : null;
  };
  const seams = [];
  for (const s of patchSeamsFromPieces(polys, opts)) { if (!insets[s.a.piece] || !insets[s.b.piece]) continue; const a = mapSide(s.a), b = mapSide(s.b); if (a && b) seams.push({ a, b, reversed: s.reversed }); }
  return { insets, seams };
}
/** 縫い合わせ1本の丸目の位置（縫い線の上の道のり・小さい順）。向かい合う2本の縫い線が重なる範囲 [t0, t1] を、pitch ちょうどの間隔で並べる（隣り合う4つの穴が1辺 pitch の正方形になる）。
 *  outer＝外周に近い側の端（'start'＝t0 側・'end'＝t1 側・null＝どちらでもない）。並べはじめは、外周でない（交点の）側の端。外周側に minAdd mm 以上余ったときは、最後の1個を外周側の端に足す（外周の菱目ラインまで届かせる・事業主 2026-10-23）。
 *  範囲が pitch 未満でも、交点の側の端に1個（外周側に 1.5mm 以上あれば、外周側の端にも1個）。0.4×pitch より短いと置かない。 */
export function seamHoleOffsets(t0, t1, pitch, outer = null, { minAdd = 1.5 } = {}) {
  const len = t1 - t0; if (!(pitch > 0) || !(len >= -1e-6)) return [];
  if (len < 0.4 * pitch - 1e-9) return [];   /* 短すぎる（隣の縫い合わせが、角の穴を置く） */
  const m = Math.floor(len / pitch + 1e-6);   /* m＝0（pitch より短い）でも、交点の側の端に必ず1個置く：枠に近い小さなピースの角でも、交点のまわりの4つが正方形になる（事業主 2026-10-23「パッチが交差するところは特に正方形に」・午前の変更で、短い縫い合わせは真ん中に1個になり、交点の角に穴が無くなっていた） */
  const fromEnd = outer === 'start', rest = len - m * pitch, out = Array.from({ length: m + 1 }, (_, k) => fromEnd ? t1 - k * pitch : t0 + k * pitch);
  if (rest >= minAdd - 1e-9) out.push(fromEnd ? t0 : t1);
  return out.sort((a, b) => a - b);
}

/** 外周の縫い線：図形の外周（閉じた多角形の頂点列）を縁から d mm 内側へ寄せ、角を半径 R mm で丸めた閉じた折れ線 { points, radius } を返す。
 *  縁から d mm だけ内側へ寄せた線のうち、尖った角（外側へ曲がる角）を半径 R の円弧にする：(d+R) 内側へ寄せてから R 外側へ戻す。
 *  R が大きすぎて図形に収まらないときは、収まる大きさまで小さくして作る（radius が実際の半径・最後は丸めなし）。作れないとき（距離が 0 以下・図形が小さすぎるなど）は null。 */
export function rimLine(outline, d, R = 0, { tolerance = 0.003 } = {}) {
  if (!Array.isArray(outline) || outline.length < 3 || !Number.isFinite(d) || !(d > 0) || !Number.isFinite(R) || !(R >= 0)) return null;
  const shape = { type: 'polyline', closed: true, points: outline }, area0 = Math.abs(areaOf(outline));
  const slack = 4 * tolerance + 1e-3, /* 円弧を折れ線で近似する誤差の分（へこんだ角の円弧は、折れ線の辺が円弧よりわずかに縁へ寄る） */
    valid = pts => pts.length >= 3 && Math.abs(areaOf(pts)) < area0 && pts.every(q => insidePolygon(q, outline) && distToShape(shape, q) >= d - slack);
  const radii = []; for (let r = R; r >= 0.2 && radii.length < 14; r *= 0.7) radii.push(r); radii.push(0);
  for (const r of radii) {
    const core = offsetPolyline(outline, -(d + r), true, { join: 'round', tolerance }); if (core.length < 3) continue;
    const out = r > 0 ? offsetPolyline(core, r, true, { join: 'round', tolerance }) : core;
    if (valid(out)) return { points: out.map(q => ({ x: +q.x.toFixed(4), y: +q.y.toFixed(4) })), radius: r };
  }
  return null;
}
/** 閉じた折れ線 points（最後の点から最初の点へも辺がある）の、始点から弧長 s（mm・一周で元に戻る）の点 {x, y} を返す道具 { total, at(s) }。位置を何千回も求める所のために、辺の長さの累計を一度だけ作る。 */
export function loopSampler(points) {
  const n = points.length, cum = [0]; for (let i = 0; i < n; i++) cum.push(cum[i] + distance(points[i], points[(i + 1) % n]));
  const total = cum[n];
  const at = s => {
    const t = total > 0 ? ((s % total) + total) % total : 0; let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= t) lo = mid; else hi = mid - 1; }
    const a = points[lo], b = points[(lo + 1) % n], seg = cum[lo + 1] - cum[lo], f = seg > 0 ? (t - cum[lo]) / seg : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  const nearest = q => { /* 線にいちばん近い位置 { s: 始点からの弧長, dist: 線までの距離 } */
    let best = { s: 0, dist: Infinity };
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, f = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0, dd = Math.hypot(q.x - a.x - dx * f, q.y - a.y - dy * f);
      if (dd < best.dist) best = { dist: dd, s: cum[i] + f * Math.sqrt(L2) };
    }
    return best;
  };
  return { total, at, nearest };
}
/** 外周の穴の位置を、「置ける範囲（連続した空き）」ごとに、間隔ができるだけ pitch に近いように等分して決める（事業主 2026-10-25「丸目が途中で抜けている」→ 丸目を残して菱目をずらす：丸目にはさまれた狭い空きにも菱目が入り、空きの両側で間隔が大きく空かない）。
 *  len＝一周の長さ。isFree(s)→そこに置けるか。step ごとに調べ、置ける連続した範囲 [u, v] を求め、範囲の長さ L に対して、間隔が pitch に近く（かつ pitch の minRatio 倍以上）になる個数で等分する（L が短くて2つ置くと近すぎるときは、真ん中に1つ）。
 *  置けない所がまったくないとき（一周ぜんぶ空き）は null（呼ぶ側が、ふつうの等分を使う）。戻り値は弧長の配列（小さい順）。 */
export function rimHolePositionsByRuns(len, pitch, isFree, { step = 0.1, minRatio = 0.75 } = {}) {
  if (!Number.isFinite(len) || !Number.isFinite(pitch) || !(len > 0) || !(pitch > 0) || typeof isFree !== 'function') return null;
  const n = Math.max(8, Math.round(len / step)), d = len / n, wrap = s => ((s % len) + len) % len, free = Array.from({ length: n }, (_, i) => !!isFree(wrap(i * d)));
  if (free.every(Boolean)) return null; if (!free.some(Boolean)) return [];
  const start = free.findIndex(f => !f); const out = []; let i = 0;   /* 置けない所から数え始める（一周の継ぎ目で空きを切らない） */
  while (i < n) {
    const k = (start + i) % n; if (!free[k]) { i++; continue; }
    let j = i; while (j + 1 < n && free[(start + j + 1) % n]) j++;
    const u = (start + i) * d, L = (j - i) * d;   /* 空きの始め u と、長さ L（最初と最後の置ける点のあいだ） */
    let m = 1, cost = Infinity;   /* 個数 m：間隔 L/(m-1) が pitch に近く、minRatio×pitch 以上（そうなる個数が無ければ、真ん中に1つ） */
    for (let c = 2; c <= Math.floor(L / pitch) + 2; c++) { const sp = L / (c - 1); if (sp >= minRatio * pitch - 1e-9 && Math.abs(sp - pitch) < cost) { cost = Math.abs(sp - pitch); m = c; } }
    if (m === 1) out.push(wrap(u + L / 2)); else for (let q = 0; q < m; q++) out.push(wrap(u + L * q / (m - 1)));
    i = j + 1;
  }
  return out.sort((a, b) => a - b);
}
/** 外周の穴の位置（一周の長さ len の線に沿った弧長の配列）。isFree(s) が false の所（線と重なる所など）には置かず、近くのあいた所へずらす。
 *  ずらせる範囲は間隔の 40% まで・ずらしても隣と間隔の半分以上あけ、置けない穴は省く。
 *  anchors（外周の線の上にすでにある穴の弧長）が無ければ、len を pitch でほぼ等分して穴の数を決め（一周がきれいに閉じる）、等分の始まりを16通り試して、ずらす量・省く穴がいちばん少ないものを選ぶ。
 *  anchors があれば、その穴どうしの間を、それぞれ pitch でほぼ等分して埋める（すでにある穴はそのまま・その上には重ねない）。戻り値は新しく打つ穴だけ。 */
export function rimHolePositions(len, pitch, isFree, { step = 0.1, maxShift = 0.4, minGap = 0.5, anchors = [] } = {}) {
  if (!Number.isFinite(len) || !Number.isFinite(pitch) || !(len > 0) || !(pitch > 0) || typeof isFree !== 'function') return [];
  const wrap = s => ((s % len) + len) % len, ticks = P => { const tries = [0]; for (let j = 1; j <= Math.floor(maxShift * P / step); j++) tries.push(j, -j); return tries; };
  const fixed = [...new Set((anchors || []).filter(Number.isFinite).map(s => +wrap(s).toFixed(6)))].sort((x, y) => x - y);
  if (fixed.length) {
    const out = [];
    for (let i = 0; i < fixed.length; i++) {
      const a = fixed[i], b = i + 1 < fixed.length ? fixed[i + 1] : fixed[0] + len, m = Math.max(0, Math.round((b - a) / pitch) - 1); if (!m) continue;
      const sp = (b - a) / (m + 1), tries = ticks(sp); let prev = a;
      for (let k = 1; k <= m; k++) {
        const t = a + sp * k; let hit = null;
        for (const j of tries) { const v = t + j * step; if (v - prev >= minGap * sp - 1e-9 && b - v >= minGap * sp - 1e-9 && isFree(wrap(v))) { hit = v; break; } }
        if (hit !== null) { out.push(wrap(hit)); prev = hit; }
      }
    }
    return out.sort((x, y) => x - y);
  }
  const n = Math.max(3, Math.round(len / pitch)), P = len / n, tries = ticks(P);
  let best = null;
  for (let k = 0; k < 16; k++) {
    const phase = P * k / 16, found = []; let moved = 0, dropped = 0;
    for (let i = 0; i < n; i++) {
      const t = phase + i * P; let hit = null;
      for (const j of tries) if (isFree(wrap(t + j * step))) { hit = wrap(t + j * step); moved += Math.abs(j) * step; break; }
      if (hit === null) dropped++; else found.push(hit);
    }
    const score = dropped * 1000 + moved; if (!best || score < best.score) best = { score, found };
    if (score === 0) break;
  }
  const sorted = best.found.sort((a, b) => a - b), out = [];
  for (const v of sorted) if (!out.length || v - out.at(-1) >= minGap * P - 1e-9) out.push(v);
  while (out.length > 1 && out[0] + len - out.at(-1) < minGap * P - 1e-9) out.pop();
  return out;
}

/** 外周の穴を、パッチの境目（実線）から離す（事業主 2026-10-23「外周は菱目。パッチの境界に重ねてしまうとパッチが固定できないので、菱目をずらす」）。
 *  len＝一周の長さ。holes＝[{ id, s }]（線の上の位置）。at(s)→点。isFree(点)→そこに穴を置いてよいか（境目から離れているか）。
 *  置けない穴だけ、線に沿って近い順（step ずつ・前後）に maxShift mm まで動かす。動かした先は、ほかの穴から minGap mm 以上はなす。置き場が無い穴はそのまま（stuck）。
 *  戻り値 { moved: [{ id, s0, s1 }], stuck: [id] }。 */
export function shiftHolesClear(len, holes, at, isFree, { maxShift = 1.6, step = 0.05, minGap = 2.4 } = {}) {
  if (!(len > 0)) return { moved: [], stuck: [] };
  const wrap = s => ((s % len) + len) % len, cur = holes.map(h => ({ id: h.id, s: wrap(h.s) })), moved = [], stuck = [];
  const gapOK = (i, s) => cur.every((o, k) => { if (k === i) return true; const d = wrap(s - o.s); return Math.min(d, len - d) >= minGap - 1e-9; });
  cur.forEach((h, i) => {
    if (isFree(at(h.s))) return;
    for (let j = 1; j * step <= maxShift + 1e-9; j++) for (const sg of [1, -1]) { const s1 = wrap(h.s + sg * j * step); if (isFree(at(s1)) && gapOK(i, s1)) { moved.push({ id: h.id, s0: h.s, s1 }); h.s = s1; return; } }
    stuck.push(h.id);
  });
  return { moved, stuck };
}
/** 同じ並びの別の外周（裏面など）を見つける。front・other＝[{ x, y, angleDeg }]（穴の位置と向き）。
 *  other の穴が、front の穴を次のどれかで写した位置（0.3mm 以内）・向き（3°以内・360°で比べる）にあるものを探す：
 *  translate（平行移動）・rot180（180°回転）・flipX／flipY（左右／上下反転＝逆目：向きが 180−角度／−角度）・flipXkeep／flipYkeep（反転して菱目の傾きは保つ＝順目：向きは同じ）。
 *  ちょうど1通りだけ合えば { kind, map（front の i 番目に対応する other の番号）, apply（新しい位置を写す） } を返す。穴の数が違う・位相が違う（どれも合わない）ときは null。
 *  2通り以上合う（例：左右対称の外周を、順目で反転したコピーか、平行コピーか区別できない）ときは { ambiguous: true }：別の穴を動かして縫い合わせの穴がずれないよう、呼び出し側は動かさない。
 *  鏡像の面（逆目）は、向きが 180−角度なので、位置が対称な外周でも、左右反転（上下反転としても合うときは左右反転）に決まる。 */
export function ringCounterpart(front, other, tol = 0.3) {
  if (!front.length || front.length !== other.length) return null;
  const box = hs => { const xs = hs.map(h => h.x), ys = hs.map(h => h.y); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }, A = box(front), B = box(other);
  const fx = p => ({ x: B.x1 - (p.x - A.x0), y: p.y - A.y0 + B.y0 }), fy = p => ({ x: p.x - A.x0 + B.x0, y: B.y1 - (p.y - A.y0) });
  const kinds = {
    translate: { pos: p => ({ x: p.x - A.x0 + B.x0, y: p.y - A.y0 + B.y0 }), ang: a => a },
    rot180: { pos: p => ({ x: B.x1 - (p.x - A.x0), y: B.y1 - (p.y - A.y0) }), ang: a => a + 180 },
    flipX: { pos: fx, ang: a => 180 - a }, flipY: { pos: fy, ang: a => -a },
    flipXkeep: { pos: fx, ang: a => a }, flipYkeep: { pos: fy, ang: a => a },
  };
  const angOK = (u, v) => { const d = (((u - v) % 360) + 360) % 360; return Math.min(d, 360 - d) < 3; };
  const found = [];
  for (const [kind, f] of Object.entries(kinds)) {
    const map = []; let ok = true;
    for (const h of front) {
      const q = f.pos(h); let best = -1, bd = Infinity; other.forEach((o, j) => { const d = Math.hypot(o.x - q.x, o.y - q.y); if (d < bd) { bd = d; best = j; } });
      if (bd > tol || !angOK(other[best].angleDeg, f.ang(h.angleDeg))) { ok = false; break; } map.push(best);
    }
    if (ok && new Set(map).size === map.length) found.push({ kind, map, apply: f.pos });
  }
  /* 上下左右ともに対称な外周（四角い外周など）を左右反転した裏面は、上下反転としても合う（flipX と flipY が両方合う）。「左右反転」で裏面を作る運用（事業主 2026-10-23）なので、左右反転を採る（順目の flipXkeep／flipYkeep も同じ） */
  const has = k => found.some(f => f.kind === k), pair = (a, b) => found.length === 2 && has(a) && has(b);
  const list = pair('flipX', 'flipY') ? found.filter(f => f.kind === 'flipX') : pair('flipXkeep', 'flipYkeep') ? found.filter(f => f.kind === 'flipXkeep') : found;
  return list.length === 1 ? list[0] : list.length ? { ambiguous: true } : null;
}

/* ---- 交点の表示：端点どうしで接している点（結合）／途中で交差している点（未結合）---- */
/** 図形の端点（線・折れ線の頂点・円弧の両端・ベジェの両端・パスの節点）。円には端点が無い。 */
export function shapeEndpoints(s) {
  if (s.type === 'line') return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];
  if (s.type === 'polyline') return s.points.map(p => ({ x: p.x, y: p.y }));
  if (s.type === 'bezier') return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }];
  if (s.type === 'path') return s.nodes.map(n => ({ x: n.x, y: n.y }));
  if (s.type === 'arc') return [circlePoint(s, s.startDeg), circlePoint(s, s.endDeg)];
  return [];
}
/** 図形どうしの交点を2つに分ける。joined＝両方の図形の端点どうしで接している点、loose＝どちらかの図形の途中で交差・接している点（T字を含む）。
 *  同じ点に両方あれば loose を優先。同じ図形の中（折れ線の頂点など）は数えない。戻り値 {joined:[{x,y}], loose:[{x,y}]}。 */
/** 外接の四角 [x0, x1, y0, y1]（null は相手なし）が重なる（tol まで離れていてもよい）組 [i, j]（i < j）を、i・j の小さい順に返す。
 *  総当たりの「!(a1 < b0 - tol || b1 < a0 - tol || a3 < b2 - tol || b3 < a2 - tol)」と同じ組を、x の順に並べて近いものだけ比べて求める（事業主 2026-12-05「待機ボタンばっかりでてくる」：線 2711 本の図面で、操作のたびに約360万組を比べていた）。
 *  数でない値を含む四角は、総当たりと同じ判定でどの相手とも比べる。 */
export function boxPairs(boxes, tol = 0) {
  const hit = (a, b) => !(a[1] < b[0] - tol || b[1] < a[0] - tol || a[3] < b[2] - tol || b[3] < a[2] - tol), fin = b => b.every(Number.isFinite), ok = [], odd = [], out = [];
  boxes.forEach((b, i) => { if (b) (fin(b) ? ok : odd).push(i); });
  ok.sort((p, q) => boxes[p][0] - boxes[q][0] || p - q);
  for (let k = 0; k < ok.length; k++) { const i = ok[k], a = boxes[i], lim = a[1] + tol; for (let m = k + 1; m < ok.length; m++) { const j = ok[m], b = boxes[j]; if (b[0] > lim) break; if (hit(a, b)) out.push(i < j ? [i, j] : [j, i]); } }
  for (const i of odd) for (let j = 0; j < boxes.length; j++) { if (j === i || !boxes[j] || (odd.includes(j) && j < i)) continue; if (hit(boxes[i], boxes[j])) out.push(i < j ? [i, j] : [j, i]); }
  return out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}
export function classifyJunctions(shapes, tol = 0.01) {
  const ends = new Map(shapes.map(s => [s.id, shapeEndpoints(s)])), near = (id, p) => ends.get(id).some(q => distance(p, q) < tol);
  const edgesOf = s => s.type === 'polyline' ? s.points.slice(0, s.closed ? undefined : -1).map((p, i) => ({ type: 'line', x1: p.x, y1: p.y, x2: s.points[(i + 1) % s.points.length].x, y2: s.points[(i + 1) % s.points.length].y })) : [s];
  const edges = new Map(shapes.map(s => [s.id, edgesOf(s)])), boxes = new Map(shapes.map(s => [s.id, bboxOf(s)])), joined = new Map(), loose = new Map(), key = p => Math.round(p.x * 100) + ',' + Math.round(p.y * 100);
  const box4 = shapes.map(s => { const b = boxes.get(s.id); return b ? [b.minX, b.maxX, b.minY, b.maxY] : null; });   /* 外接の四角が重なる組だけ、総当たりと同じ順に（答えも同じ） */
  for (const [i, j] of boxPairs(box4, tol)) {
    const A = shapes[i], B = shapes[j];
    for (const ea of edges.get(A.id)) for (const eb of edges.get(B.id)) {
      const ia = ea.type === 'arc' ? { ...ea, type: 'circle' } : ea, ib = eb.type === 'arc' ? { ...eb, type: 'circle' } : eb;
      for (const p of intersections(ia, ib)) {
        if (!(distToShape(ea, p) < 1e-7 && distToShape(eb, p) < 1e-7)) continue;
        (near(A.id, p) && near(B.id, p) ? joined : loose).set(key(p), { x: p.x, y: p.y });
      }
    }
  }
  for (const k of loose.keys()) joined.delete(k);
  return { joined: [...joined.values()], loose: [...loose.values()] };
}
/** 開いた線が折れ曲がっているとき、「曲がりの内側」がどちら側かを返す（挟まれた2直線の鋭角側など）。
 *  戻り値 +1＝画面で進行方向の左が内側、-1＝右が内側、0＝ほぼまっすぐで決められない。点列は画面座標（Y 下向き）。 */
export function bendInnerSign(points) {
  let turn = 0; for (let i = 1; i < points.length - 1; i++) { const a = points[i - 1], b = points[i], c = points[i + 1], u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - b.x, y: c.y - b.y }; if (Math.hypot(u.x, u.y) < 1e-9 || Math.hypot(v.x, v.y) < 1e-9) continue; turn += Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y); }
  return Math.abs(turn) < 0.02 ? 0 : turn > 0 ? -1 : 1; /* 画面（Y 下向き）で turn>0 は右曲がり＝内側は右 */
}
/* ---- オフセットの選択：1回クリック＝交点から交点まで、ダブルクリック＝つながった図形全体 ---- */
/** クリックした図形の「つながった線」（結合点は通過点）から、オフセットする範囲を求める。
 *  whole=false：他の図形との交点から交点までの区間（交点が無ければ全体）。whole=true：つながった図形全体（閉じていれば閉じた図形）。
 *  戻り値 {points, closed, shapeIds, whole, single}。points は平坦化した点列。single は全体が1つの図形のときその図形。 */
export function offsetSpan(shapes, hit, p, whole = false, tol = 0.01) {
  const chain = (whole ? contourChain(shapes, hit.id, { tol }) : null) || chainShapes(shapes, tol).find(c => c.shapeIds.includes(hit.id)); if (!chain) return null; /* 全体：分岐点では真っ直ぐ続く線を選んで先へ進む（枝は含めない） */
  const members = chain.items.map(i => i.shape), closed = chain.closed;
  let pts = []; chain.items.forEach((item, i) => { let ps = flattenShape(item.shape, 0.01); if (item.reversed) ps = [...ps].reverse(); pts.push(...(i ? ps.slice(1) : ps)); });
  if (closed && pts.length > 1 && distance(pts[0], pts.at(-1)) < tol) pts.pop();
  if (pts.length < 2) return null;
  const all = { points: pts, closed, shapeIds: chain.shapeIds, whole: true, single: members.length === 1 ? members[0] : null };
  if (whole) return all;
  const ring = closed ? [...pts, pts[0]] : pts, cum = [0]; for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + distance(ring[i - 1], ring[i]));
  const total = cum.at(-1); if (!(total > 0)) return null;
  const project = q => { let best = { s: 0, d: Infinity }; for (let i = 1; i < ring.length; i++) { const a = ring[i - 1], c = ring[i], len = cum[i] - cum[i - 1], t = len ? Math.max(0, Math.min(1, ((q.x - a.x) * (c.x - a.x) + (q.y - a.y) * (c.y - a.y)) / (len * len))) : 0, d = Math.hypot(q.x - (a.x + (c.x - a.x) * t), q.y - (a.y + (c.y - a.y) * t)); if (d < best.d) best = { s: cum[i - 1] + t * len, d }; } return best; };
  const others = shapes.filter(o => !chain.shapeIds.includes(o.id)), cuts = [];
  for (const q of allIntersections([...members, ...others], tol)) { if (!q.ids.some(id => chain.shapeIds.includes(id)) || !q.ids.some(id => !chain.shapeIds.includes(id))) continue; const pr = project(q); if (pr.d < 0.05) cuts.push(pr.s); }
  const sorted = [...new Set(cuts.map(s => Math.round((closed && total - s < 1e-4 ? 0 : s) * 1e4) / 1e4))].sort((x, y) => x - y);
  if (!sorted.length || (closed && sorted.length === 1)) return all;
  const sc = project(p).s; let a, c;
  if (closed) { const prev = sorted.filter(s => s <= sc), next = sorted.filter(s => s > sc); a = prev.length ? prev.at(-1) : sorted.at(-1) - total; c = next.length ? next[0] : sorted[0] + total; }
  else { const bounds = [0, ...sorted.filter(s => s > 1e-4 && s < total - 1e-4), total]; let k = 0; while (k + 2 < bounds.length && sc > bounds[k + 1]) k++; a = bounds[k]; c = bounds[k + 1]; }
  const at = s => { const u = ((s % total) + total) % total; const x = closed ? u : Math.max(0, Math.min(total, s)); let i = 1; while (i < ring.length - 1 && cum[i] < x - 1e-9) i++; const len = cum[i] - cum[i - 1], t = len ? (x - cum[i - 1]) / len : 0; return { x: ring[i - 1].x + (ring[i].x - ring[i - 1].x) * t, y: ring[i - 1].y + (ring[i].y - ring[i - 1].y) * t }; };
  const sub = [at(a)]; for (let k = -1; k <= 1; k++) for (let i = 0; i < ring.length - (closed ? 1 : 0); i++) { const s = cum[i] + k * total; if (s > a + 1e-6 && s < c - 1e-6) sub.push({ ...ring[i] }); } sub.push(at(c));
  const clean = sub.filter((q, i) => !i || distance(q, sub[i - 1]) > 1e-4);
  return clean.length >= 2 ? { points: clean, closed: false, shapeIds: chain.shapeIds, whole: false, single: null } : null;
}
/** オフセットの結果図形を返す（不成立は null）。d>0 は閉じた図形の外側／開いた線の進行方向の左、d<0 は内側／右。
 *  全体が1つの円・円弧・線などなら正確な図形、つながった線や区間は平坦化した折れ線（閉じていれば閉じた折れ線）。 */
export function offsetSpanResult(sel, d, { join = 'miter', info = null } = {}) {
  if (!sel || !Number.isFinite(d) || d === 0) return null;
  if (sel.whole && sel.single && sel.single.type !== 'polyline') return offsetShape(sel.single, d);
  const points = offsetPolyline(sel.points, d, sel.closed, { join });
  if (points.length >= (sel.closed ? 3 : 2)) return { type: 'polyline', points, closed: sel.closed };
  /* 作れなかった閉じた輪郭は、ふちの細かいギザギザを少しならしてから、もう一度作る：写真をトレースした輪郭は、画素の段々で点が細かく、内側へずらすと折り返しを取りきれずに、全体が作れなかった（事業主 2026-12-10「トレースしたやつの線のオフセットができない状態です」）。
     ならす量は、小さい順に試し、距離の 1/4（最大 1.5mm）まで。ならした量は info.smoothed（mm）に入れて、呼び出し側が案内に出す。そのまま作れる形は、今までどおり（ならさない）。
     ふちがとても粗い形（段が 1mm を超える）は、これでも作れないことがある（そのときは、下絵の「単純化の許容」を上げて線を作りなおす）。オフライン版は trace を design より前に読む（tools/build_offline.js の modules の並び） */
  if (sel.closed && sel.points.length >= OFFSET_SMOOTH_MIN_POINTS) for (const e of OFFSET_SMOOTH_STEPS) {
    if (e > Math.min(1.5, Math.abs(d) * 0.25) + 1e-9) break;
    const sp = simplify(sel.points, e, true); if (sp.length < 3 || sp.length === sel.points.length) continue;
    const ps = offsetPolyline(sp, d, true, { join }); if (ps.length >= 3) { if (info) info.smoothed = e; return { type: 'polyline', points: ps, closed: true }; }
  }
  return null;
}
const OFFSET_SMOOTH_MIN_POINTS = 24, OFFSET_SMOOTH_STEPS = [0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 1.5];

/* ── 回避：出っ張った図形を、すき間をあけて滑らかによける線 ───────────────────────────────── */
const polyLen = pts => pts.reduce((n, p, i) => i ? n + distance(p, pts[i - 1]) : 0, 0);
/** 線分 a-b と c-d の交点（端を含む）。{ x, y, t（a-b 上の位置 0〜1）, u（c-d 上の位置 0〜1） } か null。 */
function segCross(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y }, q = { x: d.x - c.x, y: d.y - c.y }, den = r.x * q.y - r.y * q.x; if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den; if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + r.x * t, y: a.y + r.y * t, t, u };
}
/** 点列 pts の頂点 k（端以外）を、半径 R の円弧でなめらかに丸める。半径は、隣の辺の長さに収まる大きさまで自動で小さくする。使った半径も返す。 */
export function filletAt(pts, k, R) {
  const V = pts[k], A0 = pts[k - 1], B0 = pts[k + 1], u = { x: A0.x - V.x, y: A0.y - V.y }, w = { x: B0.x - V.x, y: B0.y - V.y }, lu = Math.hypot(u.x, u.y), lw = Math.hypot(w.x, w.y);
  if (!(R > 1e-9) || lu < 1e-9 || lw < 1e-9) return { points: pts.slice(), used: 0 };
  u.x /= lu; u.y /= lu; w.x /= lw; w.y /= lw; const cos = Math.max(-1, Math.min(1, u.x * w.x + u.y * w.y)), phi = Math.acos(cos); /* 2辺のはさむ角 */
  if (phi < 1e-3 || Math.PI - phi < 1e-3) return { points: pts.slice(), used: 0 }; /* ほぼ一直線・折り返しは丸めない */
  const tmax = Math.min(lu, lw) * 0.98, t = Math.min(R / Math.tan(phi / 2), tmax), r = t * Math.tan(phi / 2); /* 丸める長さ t・使う半径 r */
  const A = { x: V.x + u.x * t, y: V.y + u.y * t }, B = { x: V.x + w.x * t, y: V.y + w.y * t }, bis = { x: u.x + w.x, y: u.y + w.y }, lb = Math.hypot(bis.x, bis.y), dc = r / Math.sin(phi / 2), C = { x: V.x + bis.x / lb * dc, y: V.y + bis.y / lb * dc };
  const a0 = Math.atan2(A.y - C.y, A.x - C.x); let da = Math.atan2(B.y - C.y, B.x - C.x) - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 36))), arc = Array.from({ length: n + 1 }, (_, i) => ({ x: C.x + r * Math.cos(a0 + da * i / n), y: C.y + r * Math.sin(a0 + da * i / n) }));
  return { points: [...pts.slice(0, k), ...arc, ...pts.slice(k + 1)], used: r };
}
/** 基準の線 base（開いた点列）が、出っ張った図形 obstacle（閉じた点列）にぶつかるとき、図形のまわりに clearance だけすき間をあけて迂回する線を作る。
 *  迂回は、図形の重心がある側を回る。基準の線との継ぎ目（2か所）は、半径 radius の円弧で丸める。戻り値 { points, baseLength, length, extra（追加で必要な長さ）, radius（使った半径） }、ぶつからなければ null。 */
export function detourPath(base, obstacle, { clearance = 3, radius = 2 } = {}) {
  if (!Array.isArray(base) || base.length < 2 || !Array.isArray(obstacle) || obstacle.length < 3 || !(clearance >= 0)) return null;
  const P = clearance > 0 ? offsetPolyline(obstacle, clearance, true, { join: 'round' }) : obstacle.map(p => ({ ...p })); if (P.length < 3) return null;
  if (P.length > 1 && distance(P[0], P.at(-1)) < 1e-9) P.pop();
  const hits = []; /* 基準の線と、すき間の輪郭の交点（基準の線の通し距離 s・輪郭上の位置 pos） */
  let acc = 0; for (let i = 0; i < base.length - 1; i++) { const a = base[i], b = base[i + 1], L = distance(a, b);
    for (let j = 0; j < P.length; j++) { const c = P[j], d = P[(j + 1) % P.length], x = segCross(a, b, c, d); if (x) hits.push({ x: x.x, y: x.y, seg: i, s: acc + L * x.t, j, u: x.u }); }
    acc += L; }
  if (hits.length < 2) return null;
  hits.sort((m, n) => m.s - n.s); const E = hits[0], X = hits.at(-1); if (X.s - E.s < 1e-6) return null;
  const ring = (from, to, dir) => { const pts = [{ x: from.x, y: from.y }]; let j = from.j; if (dir > 0) { while (true) { const nj = (j + 1) % P.length; pts.push({ ...P[nj] }); j = nj; if (j === to.j) break; } } else { while (true) { pts.push({ ...P[j] }); if (j === to.j) break; j = (j - 1 + P.length) % P.length; } } pts.push({ x: to.x, y: to.y }); return pts; }; /* 輪郭を、E から X まで一方向にたどる */
  const fwd = ring(E, X, 1), bwd = ring(E, X, -1), cen = obstacle.reduce((m, p) => ({ x: m.x + p.x / obstacle.length, y: m.y + p.y / obstacle.length }), { x: 0, y: 0 });
  const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), mid = pts => { const half = polyLen(pts) / 2; let acc2 = 0; for (let i = 1; i < pts.length; i++) { const l = distance(pts[i - 1], pts[i]); if (acc2 + l >= half) { const t = l ? (half - acc2) / l : 0; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; } acc2 += l; } return pts.at(-1); };
  const sc = side(E, X, cen), sf = side(E, X, mid(fwd)), sb = side(E, X, mid(bwd)); let around;
  if (Math.abs(sc) > 1e-9 && Math.sign(sf) !== Math.sign(sb)) around = Math.sign(sf) === Math.sign(sc) ? fwd : bwd; else around = polyLen(fwd) <= polyLen(bwd) ? fwd : bwd; /* 重心がある側。判定できなければ短い方 */
  const before = [...base.slice(0, E.seg + 1)], after = base.slice(X.seg + 1); /* E の手前・X の先の、基準の線の頂点 */
  let pts = [...before, ...around, ...after].filter((p, i, a) => !i || distance(p, a[i - 1]) > 1e-9); /* 同じ位置に重なった点を除く（丸める位置の隣が長さ0にならないように） */
  const kE = pts.findIndex(p => distance(p, E) < 1e-7), kX = pts.length - 1 - [...pts].reverse().findIndex(p => distance(p, X) < 1e-7); /* 継ぎ目 E・X の位置 */
  let used = 0;
  const f1 = kX > 0 && kX < pts.length - 1 && kX > kE ? filletAt(pts, kX, radius) : { points: pts, used: 0 }; pts = f1.points; used = Math.max(used, f1.used);
  const f0 = kE > 0 && kE < pts.length - 1 && kX > kE ? filletAt(pts, kE, radius) : { points: pts, used: 0 }; pts = f0.points; used = Math.max(used, f0.used);
  const dedup = pts.filter((p, i) => !i || distance(p, pts[i - 1]) > 1e-9), baseLength = polyLen(base), length = polyLen(dedup);
  return { points: dedup, baseLength, length, extra: length - baseLength, radius: used };
}

/* ───────── 三つ折り（C型・内側へ巻く）の断面：平面図の点線から断面を作り、断面で決めた位置を平面図へ戻す。目的は、断面から革の長さを決めること。 ───────── */
const FOLD_EPS = 1e-6;
const FOLD_FLIP_TIE = 0.01;   /* 断面を反転する／しないの境目：左右の折りの貼り合わせ線の半径の差がこの値（mm）以下なら「同じ」＝反転しない（事業主の指示 2026-10-19「左右の折りの半径がほぼ同じときは、断面を反転しない決まりに直してください」） */
/** 縦の点線（まっすぐな線 or 2点の折れ線）の x。縦でない・点線でないものは null。 */
function dashedVertical(s) {
  if (!s || s.lineStyle !== 'dashed') return null;
  if (s.type === 'line' && Math.abs(s.x1 - s.x2) < FOLD_EPS && Math.abs(s.y1 - s.y2) > FOLD_EPS) return { x: s.x1, len: Math.abs(s.y2 - s.y1) };
  if (s.type === 'polyline' && !s.closed && s.points?.length === 2 && Math.abs(s.points[0].x - s.points[1].x) < FOLD_EPS && Math.abs(s.points[0].y - s.points[1].y) > FOLD_EPS) return { x: s.points[0].x, len: Math.abs(s.points[1].y - s.points[0].y) };
  return null;
}
const dashedVerticalX = s => dashedVertical(s)?.x ?? null;
/** 紙の外形の範囲 { x0, x1, y0, y1 }。縦の点線・文字・寸法・折り線・画像・縫い穴の付属は紙に数えない。幅がなければ null。 */
export function foldPanelBox(shapes) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of shapes) { if (dashedVerticalX(s) != null || ['text', 'dimension', 'fold', 'image'].includes(s.type) || s.holeLink) continue; let b = null; try { b = bboxOf(s); } catch { b = null; } if (!b || ![b.minX, b.maxX, b.minY, b.maxY].every(Number.isFinite)) continue; x0 = Math.min(x0, b.minX); x1 = Math.max(x1, b.maxX); y0 = Math.min(y0, b.minY); y1 = Math.max(y1, b.maxY); }
  return x1 > x0 ? { x0, x1, y0, y1 } : null;
}
/** 図形から三つ折りの形を読む：縦の点線が6本（左3本＋右3本・外側2本の間＝丸く折るところ・真ん中＝折りの頂点）。
 *  返り値：{ ok, x0, x1（紙の左右の端）, flats[3]・bends[2]（紙の左から右への長さ）, xs（点線の x・小さい順）, flip }。
 *  左の折りより右の折りが長いときは、右から数える（flip）：内側へ巻く3枚が重ならないよう、先の折りを大きくするため。flats・bends は数える順。 */
export function foldSectionSpec(shapes) {
  const byX = new Map(); for (const v of (shapes || []).map(dashedVertical).filter(Boolean)) { const k = Math.round(v.x * 1e6) / 1e6; byX.set(k, Math.max(byX.get(k) ?? 0, v.len)); }
  let xs = [...byX.keys()].sort((a, b) => a - b);
  if (xs.length > 6) { const longest = Math.max(...byX.values()); xs = xs.filter(x => byX.get(x) >= 0.95 * longest); }   /* 縫い目の点線の縦の辺など、短い縦線は折り線ではない：紙の高さいっぱいの長い線だけを使う */
  if (xs.length !== 6) return { ok: false, error: 'need6', count: byX.size };
  const box = foldPanelBox(shapes); if (!box) return { ok: false, error: 'noPanel' };
  const { x0, x1 } = box;
  if (x0 > xs[0] + FOLD_EPS || x1 < xs[5] - FOLD_EPS) return { ok: false, error: 'outside' };
  const flats = [xs[0] - x0, xs[3] - xs[2], x1 - xs[5]], bends = [xs[2] - xs[0], xs[5] - xs[3]];
  if (!(bends[0] > FOLD_EPS && bends[1] > FOLD_EPS)) return { ok: false, error: 'noBand' };
  const flip = bends[0] < bends[1];
  return { ok: true, x0, x1, xs, flip, flats: flip ? [...flats].reverse() : flats, bends: flip ? [...bends].reverse() : bends };
}
/** 断面を取る位置：指定の高さ setY（有限の数）があれば、紙の中なら { y, source:'set' }・紙の縁や外なら { error:'out' }。指定が無い（undefined・null）ときは foldCutLine（選んだ図形の中の横線）。 */
export function foldCutPick(shapes, setY) {
  if (setY === undefined || setY === null) return foldCutLine(shapes);
  const box = foldPanelBox(shapes || []), y = Number(setY);
  return Number.isFinite(y) && box && y > box.y0 + 0.01 && y < box.y1 - 0.01 ? { y, source: 'set' } : { error: 'out' };
}
/** 断面を取る位置の線：紙の中を幅の8割以上横切る、実線の横線（紙の縁・点線・短い線・縦や斜めの線は対象外）。1本ならその y。無ければ { none: true }。2本以上は { error: 'many', count }。 */
export function foldCutLine(shapes) {
  const list = shapes || [], box = foldPanelBox(list); if (!box) return { none: true };
  const found = list.filter(s => s.type === 'line' && s.lineStyle !== 'dashed' && Math.abs(s.y1 - s.y2) < FOLD_EPS && s.y1 > box.y0 + 0.01 && s.y1 < box.y1 - 0.01 && Math.abs(s.x2 - s.x1) >= 0.8 * (box.x1 - box.x0));
  return found.length === 0 ? { none: true } : found.length === 1 ? { y: found[0].y1, id: found[0].id } : { error: 'many', count: found.length };
}
/** 断面の中心線の s の位置を、厚みの境目（offset：外側の面は＋・内側の面は－）の面に沿って測った長さ。折りの弧では、通った弧の長さ×(offset÷半径) だけ中心線より長く（外側）・短く（内側）なる。平らな所は中心線と同じ。 */
export function foldSurfaceS(path, s, offset) {
  let out = s; for (const pc of path.pieces) if (pc.kind === 'arc') out += Math.max(0, Math.min(s, pc.s1) - pc.s0) * offset / pc.r;
  return out;
}
/** 縫い穴（中心線の s の位置 ss）を、断面の外側の面・内側の面へ落とし（投影し）て、折りごとの間隔を出す。折りの弧に両方の穴が入る隣どうしの組だけを数える。
 *  戻り値 { holes:[{s,outerS,innerS}]（s の順）, bends:[{pairs, flat, outer, inner, diff}]（折りの順＝断面の中心線の順）}。flat＝平らな間隔・outer／inner＝外側／内側の面での間隔（組の平均）・diff＝外側−内側（差＝平らな間隔×合計の厚み÷半径）。 */
export function foldHoleSpacing(path, ss, t) {
  const h = t / 2, holes = [...ss].sort((a, b) => a - b).map(s => ({ s, outerS: foldSurfaceS(path, s, h), innerS: foldSurfaceS(path, s, -h) }));
  const bends = path.pieces.filter(p => p.kind === 'arc').map(a => {
    const pairs = []; for (let i = 0; i + 1 < holes.length; i++) { const p = holes[i], q = holes[i + 1]; if (q.s - p.s > FOLD_EPS && p.s >= a.s0 - FOLD_EPS && q.s <= a.s1 + FOLD_EPS) pairs.push({ flat: q.s - p.s, outer: q.outerS - p.outerS, inner: q.innerS - p.innerS }); }
    const avg = k => pairs.length ? pairs.reduce((x, y) => x + y[k], 0) / pairs.length : 0;
    return { pairs: pairs.length, flat: avg('flat'), outer: avg('outer'), inner: avg('inner'), diff: avg('outer') - avg('inner') };
  });
  return { holes, bends };
}
/** 縫い穴の目印：穴ごとに、断面の外側の面・内側の面の上へ小さな円を1つずつ（role: 'hole'・side: 'outer' | 'inner'・s）。origin は中心線の始点の図面上の位置。 */
export function foldHoleMarks(path, ss, t, origin, r = 0.35) {
  const h = t / 2, out = [];
  for (const s of ss) { const q = pointOnFoldPath(path, s), nu = -Math.sin(q.heading), nv = Math.cos(q.heading);
    for (const [side, k] of [['outer', -h], ['inner', h]]) { const c = foldDoc(origin, q.u + k * nu, q.v + k * nv); out.push({ type: 'circle', role: 'hole', side, s, cx: c.x, cy: c.y, r }); } }
  return out;
}
/** 円の穴（ボタンの穴・取付穴）の目印：円ごとに、中心線上の s±r（穴の幅＝直径）を、その革の層に四角で囲む（事業主の指示 2026-10-19「〇穴を断面図に追加してほしい」）。side＝'outer'（表の革：外側の面〜貼り合わせ線）｜'inner'（裏の革：貼り合わせ線〜内側の面）。
 *  glueK＝貼り合わせ線の位置（中心線から内側へ＋・foldStackPlan の glueK）。list＝[{ s, r }]。返り値：[{ type:'polyline', closed:true, role:'btn', side, s, r, points:[4つの角] }]。曲げの中では、四角は半径方向の線で囲まれたくさび形になる。 */
export function foldCircleMarks(path, list, t, origin, glueK, side) {
  const h = t / 2, [k0, k1] = side === 'inner' ? [glueK, h] : [-h, glueK], at = (s, k) => { const q = pointOnFoldPath(path, s), nu = -Math.sin(q.heading), nv = Math.cos(q.heading); return foldDoc(origin, q.u + k * nu, q.v + k * nv); };
  return (list || []).map(({ s, r }) => ({ type: 'polyline', closed: true, role: 'btn', side: side === 'inner' ? 'inner' : 'outer', s, r, points: [at(s - r, k0), at(s - r, k1), at(s + r, k1), at(s + r, k0)] }));
}
/** 断面の両端の文字（事業主の指示 2026-10-19「展開図の左右がどちらかわかりにくい」）：始点側・終点側に1つずつ、端から進む向きの延長線上（始点は反対側）へ 3＋文字の幅/2 だけ離して置く。文字の幅は 文字数×大きさ（近似）。
 *  opts：{ startText, endText, sizeMm（既定 3.5）}。返り値：[{ type:'text', role:'end', side:'start'｜'end', x, y, text, sizeMm, angleDeg:0 }]（x・y は文字の左下の基準点）。 */
export function foldEndLabels(path, origin, { startText = '', endText = '', sizeMm = 3.5 } = {}) {
  const ends = [['start', startText, pointOnFoldPath(path, 0), -1], ['end', endText, pointOnFoldPath(path, path.length), 1]];
  return ends.map(([side, text, q, dir]) => { const w = String(text).length * sizeMm, d = 3 + w / 2, c = foldDoc(origin, q.u + dir * d * Math.cos(q.heading), q.v + dir * d * Math.sin(q.heading)); return { type: 'text', role: 'end', side, x: c.x - w / 2, y: c.y + sizeMm / 3, text, sizeMm, angleDeg: 0 }; });
}
/** 三つ折りの設計：完成形の断面を、ボタンが3枚を通る縦線（ボタン線）を基準に決める。dL・dR＝ボタン線から左・右の折りの外側までの距離、cL・cR＝左・右の革の切り口までの距離、rinL・rinR＝左・右の折りの内側の半径、t＝革1枚の厚み（plies 枚貼り合わせ）。
 *  折りの中心線の半径＝内側の半径＋合計の厚みの半分。折りの中心のボタン線からの距離＝外側までの距離−内側の半径−合計の厚み。平らは 1枚目＝cL＋右の折りの中心・2枚目＝両方の折りの中心の間・3枚目＝左の折りの中心＋cR。
 *  返り値：{ ok, T, flats[3], bends[2]（右の折り・左の折りの順＝革を端からたどる順）, rc[2]（中心線の半径）, a[2]（右・左の折りの中心のボタン線からの距離）, length, warnings[] }。
 *  shift（既定 0）＝ボタン線を右へずらす量。cEff＝ずらしたあとの、ボタン線から左・右の切り口までの距離。ずらしすぎて、ボタン線が切り口や折りの外に出るときは失敗 'shiftOut'。
 *  warnings：gapBottom＝1枚目と3枚目が重なる（右の内側の半径が左より厚みの半分以上大きくない）、pierceRight＝3枚目の右の切り口が右の折りを突き抜ける。失敗は { ok:false, error: 'badNumber' | 'flatShort' }。 */
/** tOuter・tInner＝表（外側の革）・裏（内側の革）それぞれの厚み（省略時はどちらも t）。合計 T＝表＋裏（どちらも省略なら t×plies）。dO・dI＝積み重ねの中心線から、表の革の中心・裏の革の中心までのずれ（表は外へ＋・裏は内へ−）。
 *  積み重ねの中心線の半径 rc＝内側の半径＋T/2。裏の革の中心の半径＝内側の半径＋tI/2・表の革の中心の半径＝内側の半径＋tI＋tO/2 なので、dO＝tI/2・dI＝−tO/2（両方 t なら ±t/2）。 */
export function foldDesignPlan({ mode, width, widthB, t, plies = 2, tOuter, tInner, dL, dR, cL, cR, rinL, rinR, shift = 0 } = {}) {
  if (mode === 'bifold') {
    const tO = tOuter ?? t, tI = tInner ?? t, wB = widthB ?? width;   /* widthB＝裏表紙（革をたどった先の側）の幅。省略は表紙と同じ（事業主 2026-10-23「革の端部が延長できない」→ 端ごとに延ばせる） */
    if (![width, wB, rinR, t, tO, tI].every(v => typeof v === 'number' && Number.isFinite(v) && v > 0)) return { ok: false, error: 'badNumber' };
    const T = tO + tI, rc = rinR + T / 2, flat = width - rinR - T, flatB = wB - rinR - T;
    if (!(flat > FOLD_EPS) || !(flatB > FOLD_EPS)) return { ok: false, error: 'flatShort', flats: [flat, flatB] };
    const bends = [Math.PI * rc];
    return { ok: true, mode, width, widthB: wB, T, tO, tI, dO: tI / 2, dI: -tO / 2, flats: [flat, flatB], bends, rc: [rc], a: [flat], cEff: [0, 0], length: flat + flatB + bends[0], warnings: [] };
  }
  const pos = [dL, dR, rinL, rinR];
  if (![t, ...pos, cL, cR].every(v => typeof v === 'number' && Number.isFinite(v)) || !(t > 0) || !pos.every(v => v > 0) || cL < 0 || cR < 0) return { ok: false, error: 'badNumber' };
  if (typeof shift !== 'number' || !Number.isFinite(shift)) return { ok: false, error: 'badNumber' };
  const dl = dL + shift, dr = dR - shift, cl = cL + shift, cr = cR - shift;   /* ボタン線を右へ shift ずらす＝左の距離は＋shift・右の距離は−shift（平らの長さ・折りの形は変わらない） */
  if (!(dl > 0 && dr > 0) || cl < 0 || cr < 0) return { ok: false, error: 'shiftOut' };
  const tO = tOuter ?? t, tI = tInner ?? t; if (![tO, tI].every(v => typeof v === 'number' && Number.isFinite(v) && v > 0)) return { ok: false, error: 'badNumber' };
  const T = tOuter === undefined && tInner === undefined ? t * plies : tO + tI, rc1 = rinR + T / 2, rc2 = rinL + T / 2, a1 = dr - rinR - T, a2 = dl - rinL - T, flats = [cl + a1, a1 + a2, a2 + cr];
  if (!flats.every(v => v > FOLD_EPS)) return { ok: false, error: 'flatShort', flats };
  const bends = [Math.PI * rc1, Math.PI * rc2], warnings = [], dx = cr - a1, v3 = 2 * (rc1 - rc2) - rc1;   /* v3＝3枚目の高さの、右の折りの中心からのずれ */
  if (rc1 - rc2 < T / 2 - 1e-9) warnings.push('gapBottom');
  if (dx > 0 && Math.max(Math.hypot(dx, v3 + T / 2), Math.hypot(dx, v3 - T / 2)) > rinR + 1e-9) warnings.push('pierceRight');
  return { ok: true, T, tO: tOuter === undefined && tInner === undefined ? T / plies : tO, tI: tOuter === undefined && tInner === undefined ? T / plies : tI, dO: (tOuter === undefined && tInner === undefined ? T / plies : tI) / 2, dI: -(tOuter === undefined && tInner === undefined ? T / plies : tO) / 2, flats, bends, rc: [rc1, rc2], a: [a1, a2], cEff: [cl, cr], length: flats.reduce((x, y) => x + y, 0) + bends[0] + bends[1], warnings };
}
const FD_NUMS = { dl: '①', dr: '②', w: '③', wB: '③', cl: '④', cr: '⑤', rl: '⑥', rr: '⑦', to: '⑧', ti: '⑨', shift: '⑩', ring: '⑪', stack: '⑫' };
/** 二つ折りの断面は左に揃えた切り口と右の丸い背で構成する。 */
function bifoldPoint(d, p) {
  const fx = d.flipH ? u => 2 * (d.flipDx ?? 0) - u : u => u;   /* 背を左にする（左右反転）：軸 origin.x＋flipDx を折り返す（事業主 2026-10-24「断面を左右反転させてたい。実際に使う向きと逆」） */
  return (u, v) => ({ x: d.origin.x + fx(u), y: d.flipV !== false ? d.origin.y - 2 * p.rc[0] + v : d.origin.y - v });
}
function bifoldDimensions(d, p, key, num, refill) {
  const pt = bifoldPoint(d, p), out = [], line = (a, b, arrows = 'both') => out.push({ type: 'line', a: pt(...a), b: pt(...b), arrows, dash: false }), text = (u, v) => out.push({ type: 'text', ...pt(u, v), text: num });
  const f = p.flats[0], r = p.rc[0], rad = (radius, a) => [f + radius * Math.cos(a), r + radius * Math.sin(a)];
  if (key === 'w' || key === 'dr') { line([0, -p.T / 2 - 10], [d.width, -p.T / 2 - 10]); text(d.width / 2, -p.T / 2 - 16); }
  else if (key === 'wB') { const u0 = f - p.flats[1], v = 2 * r + p.T / 2 + 10; line([u0, v], [d.width, v]); text((u0 + d.width) / 2, v + 6); }   /* 裏表紙の幅：先の端（u0）から背の外側まで・図の上側に */
  else if (key === 'rr') { line([f, r], rad(d.rinR, -Math.PI / 4), 'end'); text(...rad(d.rinR + 5, -Math.PI / 4)); }
  else if (key === 'to' || key === 'ti') { const a = key === 'to' ? 0.4 : -0.4, lo = key === 'to' ? d.rinR + p.tI : d.rinR, hi = key === 'to' ? d.rinR + p.T : d.rinR + p.tI; line(rad(lo, a), rad(hi, a)); text(...rad(hi + 5, a)); }
  else if (key === 'ring') { const path = foldSectionPath(p), s = d.ring?.s ?? f + p.bends[0] / 2, q = pointOnFoldPath(path, s), nx = -Math.sin(q.heading), ny = Math.cos(q.heading), u = q.u + nx * p.T / 2, v = q.v + ny * p.T / 2; line([u - nx * 6, v - ny * 6], [u + nx * 6, v + ny * 6]); text(u - nx * 11, v - ny * 11); }
  else if (key === 'stack' && refill?.length >= 2) { const [a, b] = refill; out.push({ type: 'line', a, b, arrows: 'both', dash: false }, { type: 'text', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 5, text: num }); }
  return out;
}
/** 三つ折りの設計の寸法線（欄の番号①〜⑫）。いま描いている断面の上に重ねて見せる図形を、図面の座標（mm）で返す（事業主指示 2026-10-15：欄を選ぶと実際の図で該当する寸法が分かるように）。
 *  d＝doc.foldDesign（dL・dR・cL・cR・rinL・rinR・tOuter・tInner・origin・flipV・ring）。key＝'dl' など（FD_NUMS のキー）。refill＝リフィルの束の短い辺の2点（図面の座標）。⑫に使う。
 *  返り値 [{ type:'line', a, b, arrows:'none'|'end'|'both', dash }, { type:'dot', x, y }, { type:'text', x, y, text }]。計画が成り立たないとき・知らない key は null。 */
export function foldDimensions(d, key, { refill = null } = {}) {
  const num = FD_NUMS[key]; if (!d || !num || !d.origin) return null;
  const p = foldDesignPlan(d); if (!p.ok) return null;
  if (d.mode === 'bifold') return bifoldDimensions(d, p, key, num, refill);
  const { T } = p, tI = p.tI, tO = p.tO, rc1 = p.rc[0], rc2 = p.rc[1], ub = d.cL, o = d.origin, f1 = p.flats[0], u2 = p.flats[0] - p.flats[1], v2 = 2 * rc1 - rc2, flipY = d.flipV !== false;
  const pt = (u, v) => { const y = o.y - v; return { x: o.x + u, y: flipY ? 2 * (o.y - rc1) - y : y }; };
  const items = [], line = (a, b, arrows = 'none', dash = false) => items.push({ type: 'line', a: pt(...a), b: pt(...b), arrows, dash }), text = (u, v) => items.push({ type: 'text', ...pt(u, v), text: num });
  const vBot = -T / 2 - 9, vBot2 = vBot - 11, vTop = 2 * rc1 + T / 2 + 9, rad = (deg, r, c) => [c[0] + r * Math.cos(deg * Math.PI / 180), c[1] + r * Math.sin(deg * Math.PI / 180)];
  const C1 = [f1, rc1], C2 = [u2, v2], lo = ub - d.dL, hi = ub + d.dR;
  switch (key) {
    case 'dl': line([ub, vBot], [lo, vBot], 'both'); line([lo, v2], [lo, vBot - 2], 'none', true); line([ub, -T / 2], [ub, vBot - 2], 'none', true); text((ub + lo) / 2, vBot - 6); break;
    case 'dr': line([ub, vBot], [hi, vBot], 'both'); line([hi, rc1], [hi, vBot - 2], 'none', true); line([ub, -T / 2], [ub, vBot - 2], 'none', true); text((ub + hi) / 2, vBot - 6); break;
    case 'w': line([lo, vBot2], [hi, vBot2], 'both'); line([lo, v2], [lo, vBot2 - 2], 'none', true); line([hi, rc1], [hi, vBot2 - 2], 'none', true); text((lo + hi) / 2, vBot2 - 6); break;
    case 'cl': line([ub, vTop], [0, vTop], 'both'); line([0, T / 2], [0, vTop + 2], 'none', true); line([ub, 2 * rc1 + T / 2], [ub, vTop + 2], 'none', true); text(ub / 2, vTop + 6); break;
    case 'cr': line([ub, vTop], [ub + d.cR, vTop], 'both'); line([ub + d.cR, 2 * rc1 - 2 * rc2 + T / 2], [ub + d.cR, vTop + 2], 'none', true); line([ub, 2 * rc1 + T / 2], [ub, vTop + 2], 'none', true); text(ub + d.cR / 2, vTop + 6); break;
    case 'rl': { const e = rad(200, d.rinL, C2); line(C2, e, 'end'); items.push({ type: 'dot', ...pt(...C2) }); const l = rad(200, d.rinL + 5, C2); text(l[0], l[1]); break; }
    case 'rr': { const e = rad(-55, d.rinR, C1); line(C1, e, 'end'); items.push({ type: 'dot', ...pt(...C1) }); const l = rad(-55, d.rinR + 5, C1); text(l[0], l[1]); break; }
    case 'to': { line(rad(22, d.rinR + tI, C1), rad(22, d.rinR + T, C1), 'both'); const l = rad(22, d.rinR + T + 5, C1); text(l[0], l[1]); break; }
    case 'ti': { line(rad(-22, d.rinR, C1), rad(-22, d.rinR + tI, C1), 'both'); const l = rad(-22, d.rinR + T + 5, C1); text(l[0], l[1]); break; }
    case 'shift': line([ub - 9, vTop + 8], [ub + 9, vTop + 8], 'both'); line([ub, 2 * rc1 + T / 2], [ub, vTop + 10], 'none', true); text(ub, vTop + 14); break;
    case 'ring': {
      const s = d.ring?.s ?? p.flats[0] + p.bends[0] / 2, path = foldSectionPath({ flats: p.flats, bends: p.bends }), q = pointOnFoldPath(path, s), nu = -Math.sin(q.heading), nv = Math.cos(q.heading), fu = q.u + nu * T / 2, fv = q.v + nv * T / 2;
      items.push({ type: 'dot', ...pt(fu, fv) }); line([fu - nu * 6, fv - nv * 6], [fu + nu * 6, fv + nv * 6], 'both'); text(fu - nu * 11, fv - nv * 11); break;
    }
    case 'stack': {
      if (!refill || refill.length < 2) return items;
      const [a, b] = refill, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, px = -dy / len * 5, py = dx / len * 5;
      items.push({ type: 'line', a: { x: a.x + px, y: a.y + py }, b: { x: b.x + px, y: b.y + py }, arrows: 'both', dash: false }, { type: 'text', x: (a.x + b.x) / 2 + px * 2.2, y: (a.y + b.y) / 2 + py * 2.2, text: num }); break;
    }
  }
  return items;
}
/** 2つ折りの断面で、内張り（裏の革）の内側の面からリフィルの束の面までの隙間（縦）を、上側・下側の2本の寸法線にして返す。
 *  refill＝断面のリフィルの束の外形（図面の座標の点列）。束の左右の真ん中の位置で、外形と縦の線の交わる高さを測る。束が無い・縦向き・隙間が 0 以下のときは出さない。
 *  内側の面の高さは、背の内側の半径 rinR から決まる（外の面 -T/2 と 2rc+T/2 から厚み T だけ内側）。返り値は foldSectionDims のグループの配列（key:'gap'）。 */
function bifoldRefillGapItems(d, p, refill, n, label, px) {
  if (!Array.isArray(refill) || refill.length < 3 || d.ring?.dir === 'v') return [];
  const pt = bifoldPoint(d, p), a = pt(0, p.T / 2), b = pt(0, 2 * p.rc[0] - p.T / 2), yLo = Math.min(a.y, b.y), yHi = Math.max(a.y, b.y);   /* 内張りの内側の面の高さ（図面の y・小さいほうが画面の上） */
  const xs = refill.map(q => q.x), x = (Math.min(...xs) + Math.max(...xs)) / 2, hits = [];
  for (let i = 0; i < refill.length; i++) { const q = refill[i], r = refill[(i + 1) % refill.length]; if ((q.x - x) * (r.x - x) <= 0 && q.x !== r.x) hits.push(q.y + (r.y - q.y) * (x - q.x) / (r.x - q.x)); }
  if (hits.length < 2) return [];
  const top = Math.min(...hits), bot = Math.max(...hits), out = [], one = (y0, y1) => { const g = Math.abs(y1 - y0); if (!(g > 1e-6)) return; out.push({ type: 'line', a: { x, y: y0 }, b: { x, y: y1 }, arrows: 'both', dash: false }, { type: 'text', x: x + 5 * px, y: (y0 + y1) / 2, text: `${label} ${n(g)} mm`, align: 'left' }); };
  if (top > yLo) one(yLo, top); if (bot < yHi) one(bot, yHi);
  return out.length ? [{ key: 'gap', value: n(Math.min(top - yLo, yHi - bot)), items: out }] : [];
}
/** 2つ折りの断面で、リフィルの先の端（背から遠い側）から表紙の端までの距離（水平）を、リフィルの真ん中の高さに1本の寸法線にして返す（事業主 2026-11-09「断面図のリフィルの端から冊子本体の端までの距離を表記するようにしたはずですが、いつのまにかなくなっている。すぐに追加して」）。
 *  これまでは、小窓のボタン（addRefillCoverDim）で手で入れた寸法だった（図を作り直すと消え、設計が変わると古い位置に残った）。設計から毎回計算して、断面の他の寸法と同じように自動で出す。
 *  数字は、表紙の端・リフィルの端のうち背から遠い方の外側に置く。リフィルの端が表紙の端より外へ出ているとき（飛び出し）は、見出しを「（飛び出し）」にして、value を負にする。束が無い・リフィルが縦向きのとき、距離が 0 のときは出さない。返り値は foldSectionDims のグループの配列（key:'rEnd'・画面だけの表示）。 */
function bifoldRefillEndItems(d, p, refill, n, label, labelOver, px) {
  if (!Array.isArray(refill) || refill.length < 3 || d.ring?.dir === 'v') return [];
  const pt = bifoldPoint(d, p), xA = pt(0, 0).x, xw = pt(d.width, p.rc[0]).x;   /* xA＝表紙の端（取っ手 endA）・xw＝背の側の基準（取っ手 w） */
  const xs = refill.map(q => q.x), ys = refill.map(q => q.y), a = Math.min(...xs), b = Math.max(...xs), tip = Math.abs(b - xw) > Math.abs(a - xw) ? b : a, y = (Math.min(...ys) + Math.max(...ys)) / 2, len = Math.abs(xA - tip);
  if (![xA, xw, tip, y].every(Number.isFinite) || !(len > 1e-6)) return [];
  const out = xA >= xw ? 1 : -1, inside = Math.abs(xA - xw) >= Math.abs(tip - xw);   /* out＝背から表紙の端へ向かう向き・inside＝リフィルの端が表紙の端の内側にある（収まっている） */
  /* 文字の場所（事業主 2026-11-09「リフィル端部とマチの表記が重複して見えない」）：④全高（マチ）の縦の線は表紙の端の外 26px・その文字は同じ高さ（真ん中）にある。文字は、④全高の線と、リフィルの端・表紙の端のどれよりも外に出し、④全高の文字より下にずらして、点線でつなぐ */
  const edge = out > 0 ? Math.max(tip, xA, xA + 26 * px) : Math.min(tip, xA, xA - 26 * px), tx = edge + out * 8 * px, ty = y + 22 * px;
  return [{ key: 'rEnd', value: n(inside ? len : -len), items: [{ type: 'line', a: { x: tip, y }, b: { x: xA, y }, arrows: 'both', dash: false }, { type: 'line', a: { x: xA, y }, b: { x: tx - out * 3 * px, y: ty }, arrows: 'none', dash: true }, { type: 'text', x: tx, y: ty, text: `${inside ? label : labelOver} ${n(len)} mm`, align: out > 0 ? 'left' : 'right' }] }];   /* 飛び出しているときは value が負 */
}
/** 断面を直すときに常に見せる寸法（事業主指示 2026-10-20「断面の修正をする際に全体寸法、革の厚みがわかるとよい。動かすと寸法も追従させる」・画面だけの表示）。
 *  全幅（③と同じ線）・全高（大きい方の折りの外径）・厚み（表＋裏）を、数字（mm・小数2桁まで）つきの寸法線で返す。数字は d（doc.foldDesign）から毎回計算するので、設計が変われば追従する。
 *  opts：labels＝{ w, h, t, to, ti }（文字・省略時は空）、px＝画面の1ピクセルが図面の何mmか（既定1・文字のずらしに使う）。
 *  返り値 [{ key:'w'|'h'|'t', value（mm）, items }]。items は foldDimensions と同じ形で、type:'text' には align（'left'｜'right'）が付くことがある。計画が成り立たない・origin が無いとき null。 */
export function foldSectionDims(d, { labels = {}, px = 1, refill = null } = {}) {
  if (!d || !d.origin) return null; const p = foldDesignPlan(d); if (!p.ok) return null;
  if (d.mode === 'bifold') {
    const n = v => Math.round(v * 100) / 100, nm = k => labels[k] ?? '', H = 2 * (d.rinR + p.T), pt = bifoldPoint(d, p), x = -26 * px;   /* ④全高の線は、①表紙の端の取っ手（半径10px）と寸法の当たり（7px）が重ならない距離（事業主決定 2026-11-04） */
    const line = (a, b, arrows = 'none') => ({ type: 'line', a: pt(...a), b: pt(...b), arrows, dash: false });
    const wBItems = [{ key: 'wB', value: n(p.widthB), items: bifoldDimensions(d, p, 'wB', '').map(it => it.type === 'text' ? { ...it, text: `${nm('wb')} ${n(p.widthB)} mm` } : it) }];   /* ②は表紙と同じ幅でも出す（数字を入れる入口が消えないように・事業主 2026-11-04「裏表紙の数値をいれたら寸法線が消えた」）   /* 裏表紙が表紙と違う長さのときだけ、もう1本 */
    const swap = list => d.flipH ? list.map(g => ({ ...g, items: g.items.map(it => it.align ? { ...it, align: it.align === 'left' ? 'right' : 'left' } : it) })) : list;   /* 左右反転すると、文字を置く側も入れ替わる（外側へのばす） */
    const gapItems = bifoldRefillGapItems(d, p, refill, n, nm('gap'), px);   /* 内張り（裏の革）の内側の面とリフィルの束の隙間（事業主 2026-11-06「内張りとリフィルとの隙間間隔を寸法として表示したい」） */
    return swap([
      { key: 'w', value: n(d.width), items: bifoldDimensions(d, p, 'w', '').map(it => it.type === 'text' ? { ...it, text: `${nm('w')} ${n(d.width)} mm` } : it) },
      ...wBItems,
      { key: 'h', value: n(H), items: [line([x, -p.T / 2], [x, 2 * p.rc[0] + p.T / 2], 'both'), { type: 'text', ...pt(x - 6 * px, p.rc[0]), text: `${nm('h')} ${n(H)} mm`, align: 'right' }] },
      /* ③背の半径・リングの位置（事業主決定 2026-11-04：全部の寸法を「文字を押せば打てる」に揃える）。リングの位置は、リングがあるときだけ */
      { key: 'rr', value: n(d.rinR), items: bifoldDimensions(d, p, 'rr', '').map(it => it.type === 'text' ? { ...it, text: `${nm('rr')} ${n(d.rinR)} mm`, align: 'left' } : it) },
      ...(d.ring ? [{ key: 'ring', value: n(d.ring.pos ?? 0), items: bifoldDimensions(d, p, 'ring', '').map(it => it.type === 'text' ? { ...it, ...pt(pointOnFoldPath(foldSectionPath(p), d.ring.s ?? p.flats[0] + p.bends[0] / 2).u, -p.T / 2 - 16 - 14 * px), text: `${nm('ring')} ${n(d.ring.pos ?? 0)} mm` } : it) }] : []),   /* リングの文字は、断面の外（リングの真上・①全幅の文字の段よりさらに画面で14px外）に置く：リングの絵・厚みの文字・①の文字と重ならないように（事業主 2026-11-04「文字が重なる」） */
      { key: 't', value: n(p.T), items: ['to', 'ti'].flatMap(k => bifoldDimensions(d, p, k, '').filter(it => it.type !== 'text')).concat({ type: 'text', ...pt(p.flats[0] + (d.rinR + p.T) / 2, 2 * p.rc[0] + p.T / 2 + 16 + 16 * px), text: `${nm('t')} ${nm('to')} ${n(p.tO)} + ${nm('ti')} ${n(p.tI)} = ${n(p.T)} mm` }) },   /* 厚みの文字は断面の下・背の下の空いた所（中央そろえ）。背の脇だと、画面の端で押し戻されてリングの絵に重なった（事業主決定 2026-11-04）。②裏表紙の幅の文字（2r＋T/2＋16）と同じ高さから画面で16px下の段（mm だけだと拡大率で段が重なる）：画面の左端で両方が押し戻されると同じ段で重なり、⑤表を押しても②の小窓が開いた（事業主 2026-11-05「裏表とも同じ数字しか入れられない」） */
      ...gapItems,
    ]).concat(bifoldRefillEndItems(d, p, refill, n, nm('edge'), nm('edgeOver'), px));   /* 左右反転でも、文字の向きは端の外側（swap の外で足す） */
  }
  const n = v => Math.round(v * 100) / 100, nm = k => labels[k] ?? '', { T } = p, rc1 = p.rc[0], rc2 = p.rc[1], ub = d.cL, o = d.origin, flipY = d.flipV !== false, lo = ub - d.dL, hi = ub + d.dR;
  const pt = (u, v) => { const y = o.y - v; return { x: o.x + u, y: flipY ? 2 * (o.y - rc1) - y : y }; }, line = (a, b, arrows = 'none', dash = false) => ({ type: 'line', a: pt(...a), b: pt(...b), arrows, dash });
  const vTop = 2 * rc1 + T / 2, H = 2 * Math.max(rc1, rc2) + T, vLow = vTop - H, hx = lo - 14 * px;   /* 全高の寸法線は図の左（縦）。厚みの文字は図の右端の外 */
  const W = n(d.dL + d.dR), tO = n(p.tO), tI = n(p.tI), TT = n(p.tO + p.tI);
  const wItems = (foldDimensions(d, 'w') ?? []).map(it => it.type === 'text' ? { ...it, text: `${nm('w')} ${W} mm` } : it);
  const thickLines = ['to', 'ti'].flatMap(k => (foldDimensions(d, k) ?? []).filter(it => it.type !== 'text'));
  return [
    { key: 'w', value: W, items: wItems },
    { key: 'h', value: n(H), items: [line([hx, vLow], [hx, vTop], 'both'), line([lo, vTop], [hx - 4 * px, vTop], 'none', true), line([lo, vLow], [hx - 4 * px, vLow], 'none', true), { type: 'text', ...pt(hx - 6 * px, (vTop + vLow) / 2), text: `${nm('h')} ${n(H)} mm`, align: 'right' }] },
    { key: 't', value: TT, items: [...thickLines, { type: 'text', ...pt(hi + 10 * px, rc1), text: `${nm('t')} ${nm('to')} ${tO} + ${nm('ti')} ${tI} = ${TT} mm`, align: 'left' }] },
  ];
}
/** 三つ折りの設計の取っ手（実際の断面の上で、つかんで横へドラッグすると欄の数値が変わる点・事業主指示 2026-10-15）。図面の座標（mm）。
 *  返り値 [{ key, dim, x, y }]：key＝取っ手の種類（btn＝ボタン線・dl／dr＝左／右の折りの外側・cl／cr＝左／右の切り口・rl／rr＝左／右の折りの内側の半径）、dim＝光らせる寸法線の key（foldDimensions）。計画が成り立たないとき null。 */
export function foldHandles(d) {
  if (!d || !d.origin) return null; const p = foldDesignPlan(d); if (!p.ok) return null;
  if (d.mode === 'bifold') {
    /* 取っ手：w＝全幅（両方の端を同時に）・rr＝背の内側の半径・endA／endB＝表紙・裏表紙それぞれの端・ring＝リングの中心（ドラッグで革に沿って動かす）。リングが無いときは ring は出ない */
    const pt = bifoldPoint(d, p), rc = p.rc[0], f = p.flats[0], fB = p.flats[1], out = [{ key: 'w', dim: 'w', ...pt(d.width, rc) }, { key: 'rr', dim: 'rr', ...pt(f + d.rinR, rc) }, { key: 'endA', dim: 'w', ...pt(0, 0) }, { key: 'endB', dim: 'wB', ...pt(f - fB, 2 * rc) }];
    if (d.ring && Number.isFinite(d.ring.s) && Number.isFinite(d.ring.h)) { const q = pointOnFoldPath(foldSectionPath({ flats: p.flats, bends: p.bends }), d.ring.s), off = p.T / 2 + d.ring.h; out.push({ key: 'ring', dim: 'ring', ...pt(q.u - Math.sin(q.heading) * off, q.v + Math.cos(q.heading) * off) }); }
    return out;
  }
  const { T } = p, rc1 = p.rc[0], rc2 = p.rc[1], ub = d.cL, o = d.origin, f1 = p.flats[0], u2 = p.flats[0] - p.flats[1], v2 = 2 * rc1 - rc2, flipY = d.flipV !== false;
  const pt = (u, v) => { const y = o.y - v; return { x: o.x + u, y: flipY ? 2 * (o.y - rc1) - y : y }; };
  return [
    { key: 'btn', dim: 'shift', ...pt(ub, 2 * rc1 + T / 2 + 8) }, { key: 'dl', dim: 'dl', ...pt(ub - d.dL, v2) }, { key: 'dr', dim: 'dr', ...pt(ub + d.dR, rc1) },
    { key: 'cl', dim: 'cl', ...pt(0, 0) }, { key: 'cr', dim: 'cr', ...pt(ub + d.cR, 2 * rc1 - 2 * rc2) },
    { key: 'rl', dim: 'rl', ...pt(u2 - d.rinL, v2) }, { key: 'rr', dim: 'rr', ...pt(f1 + d.rinR, rc1) },
  ];
}
/** 曲げ部の菱目ピッチ：基準の平らな間隔 pitch（革の中心線＝平らに伸ばした長さで測る）を、折りごとに外側の面・内側の面へ割り当てた間隔。
 *  同じ角度で並べるので、外側＝pitch×(中心線の半径＋合計の厚みの半分)÷半径・内側＝pitch×(半径−厚みの半分)÷半径・差＝pitch×厚み÷半径。1ピッチの角度＝pitch÷半径（度）・count＝折りの弧の長さ÷pitch。
 *  plan は foldDesignPlan の結果。折りは右・左の順（革を端からたどる順）。plan が失敗・pitch が正の数でないときは null。 */
export function foldBendPitch(plan, pitch, plies = 2) {
  if (!plan || !plan.ok || !(typeof pitch === 'number' && Number.isFinite(pitch) && pitch > 0)) return null;
  const dO = plan.dO ?? plan.T / plies / 2, dI = plan.dI ?? -plan.T / plies / 2;   /* 表（外側の革）・裏（内側の革）それぞれの中心線：積み重ねの中心線から、各革の厚みの中心までずれた所（面ではない・事業主指示 2026-10-15） */
  return plan.rc.map((rc, i) => ({ side: i === 0 ? 'right' : 'left', rc, flat: pitch, outer: pitch * (rc + dO) / rc, inner: pitch * (rc + dI) / rc, diff: pitch * (dO - dI) / rc, angleDeg: pitch / rc * 180 / Math.PI, count: plan.bends[i] / pitch }));
}
/** 表（折りの外側の革）・裏（内側の革）の展開：2枚貼り合わせの三つ折りを、1枚ずつの平らな型紙にする（事業主指示 2026-10-15）。
 *  平らな3枚の長さは同じ。丸折りの幅は、その革の中心（貼り合わせ線から半枚の厚みだけ外側・内側）の半径で伸縮する（表＝半径＋、裏＝半径−）。
 *  菱目は、貼り合わせ線（革の中心線＝基準の平らな長さ）に沿って、余白 margin の内側にピッチ pitch を均等に調整して並べ（同じ個数・同じ位置）、それぞれの革の長さに割り当て直す。
 *  平らな部分の間隔は表も裏も同じで、曲げ部の間隔だけが革ごとに違う（間隔＝基準の間隔×(中心線の半径＋ずれ)÷中心線の半径）。buttons＝貼り合わせ線に沿ったボタンの位置の配列（任意・割り当て直す）。
 *  返り値：[{ key:'outer'|'inner', delta, length, xs[6], holes[]（革の左端からの位置）, flatStep, rowFrom, rowTo, buttons[], bends:[{ side:'right'|'left', count, firstIndex, pitch, flat }] }]（表・裏の順）。入力が不正なときは null。 */
export function foldUnfoldPlan(p, { pitch, margin, buttons = [], plies = 2 } = {}) {
  if (!p || !p.ok || !(typeof pitch === 'number' && pitch > 0) || !(typeof margin === 'number' && margin >= 0) || !(margin * 2 < p.length)) return null;
  if (p.mode === 'bifold') {
    if (![pitch, margin].every(Number.isFinite)) return null;
    const f = p.flats[0], b = p.bends[0], usable = p.length - 2 * margin, n = Math.floor(usable / pitch + 1e-9);
    if (n < 1) return null;
    const lead = margin + (usable - n * pitch) / 2, base = Array.from({ length: n + 1 }, (_, i) => lead + i * pitch);
    return [['outer', p.dO], ['inner', p.dI]].map(([key, delta]) => {
      const nb = Math.PI * (p.rc[0] + delta), map = s => s <= f ? s : s <= f + b ? f + (s - f) * nb / b : s + nb - b;
      const indices = base.map((s, i) => s >= f - 1e-9 && s <= f + b + 1e-9 ? i : -1).filter(i => i >= 0);
      return { key, delta, length: p.length + nb - b, xs: [f, f + nb / 2, f + nb], holes: base.map(map), flatStep: pitch, rowFrom: map(margin), rowTo: map(p.length - margin), buttons: buttons.map(map), bends: [{ side: 'right', count: indices.length, firstIndex: indices.length >= 2 ? indices[0] : -1, pitch: pitch * nb / b, flat: pitch }] };
    });
  }
  const [f1, f2] = p.flats, [b1, b2] = p.bends, xsBase = [f1, f1 + b1 / 2, f1 + b1, f1 + b1 + f2, f1 + b1 + f2 + b2 / 2, f1 + b1 + f2 + b2];
  /* 菱目は、実際の目打ちのピッチ pitch のまま（平らな所は pitch ちょうど）。端の余り（行の長さを pitch で割った余り）は両端へ等分する。曲げ部は、革の中心線で pitch の間隔にした穴を、各革の半径で割り当てる（表は広く・裏は狭く・平均は pitch）。 */
  const usable = p.length - 2 * margin, n = Math.floor(usable / pitch + 1e-9), step = pitch, lead = margin + (usable - n * pitch) / 2, EPS = 1e-9; if (n < 1) return null;
  const base = Array.from({ length: n + 1 }, (_, i) => lead + i * step);
  const bands = [[xsBase[0], xsBase[2]], [xsBase[3], xsBase[5]]];
  return [['outer', 1], ['inner', -1]].map(([key, sign]) => {
    const delta = sign > 0 ? (p.dO ?? (p.T / plies) / 2) : (p.dI ?? -(p.T / plies) / 2), w = foldBendWarp({ xs: xsBase }, [p.rc[0] + delta, p.rc[1] + delta], 0); if (!w.ok) return null;
    const bends = bands.map(([lo, hi], k) => {
      const inBand = base.map((u, i) => (u >= lo - EPS && u <= hi + EPS ? i : -1)).filter(i => i >= 0), first = inBand.findIndex((i, j) => j + 1 < inBand.length && inBand[j + 1] === i + 1);
      return { side: k === 0 ? 'right' : 'left', count: inBand.length, firstIndex: first < 0 ? -1 : inBand[first], pitch: step * (p.rc[k] + delta) / p.rc[k], flat: step };
    });
    return { key, delta, length: p.length + w.total, xs: w.xs, holes: base.map(w.map), flatStep: step, rowFrom: w.map(margin), rowTo: w.map(p.length - margin), buttons: buttons.map(w.map), bends };
  });
}
/** 丸折りの半径（弧の長さ÷π）。平面図の左から順に [左, 右]。 */
export const foldBendRadii = spec => [(spec.xs[2] - spec.xs[0]) / Math.PI, (spec.xs[5] - spec.xs[3]) / Math.PI];
/** 丸折りの半径を [左, 右]（平面図の左から順・mm）に変えたとき、平面図の横位置をどう動かすか。丸折りの幅（弧の長さ）＝π×半径。
 *  左の折りの内側は幅に合わせて伸び縮み・その右は同じ量だけ平行に動く（右の折りも同じ）。thickness＝貼り合わせた合計の厚み（半径がその半分以下だと内側の革が潰れるので失敗）。
 *  返り値：{ ok, changed, map(x), xs[6]（新しい点線の位置）, deltas[2], total（革の長さの増減） }。失敗は { ok:false, error: 'badNumber' | 'tooSmall', min }。 */
export function foldBendWarp(spec, radii, thickness = 0) {
  if (!Array.isArray(radii) || radii.length !== 2 || !radii.every(r => typeof r === 'number' && Number.isFinite(r) && r > 0)) return { ok: false, error: 'badNumber' };
  const min = thickness / 2 + 0.1; if (radii.some(r => r < min)) return { ok: false, error: 'tooSmall', min };
  const xs = spec.xs, oldW = [xs[2] - xs[0], xs[5] - xs[3]], newW = radii.map(r => Math.PI * r), d = [newW[0] - oldW[0], newW[1] - oldW[1]];
  const nx = [xs[0], xs[0] + newW[0] / 2, xs[0] + newW[0], xs[3] + d[0], xs[3] + d[0] + newW[1] / 2, xs[3] + d[0] + newW[1]];
  const map = x => x <= xs[0] ? x : x <= xs[2] ? xs[0] + (x - xs[0]) * newW[0] / oldW[0] : x <= xs[3] ? x + d[0] : x <= xs[5] ? nx[3] + (x - xs[3]) * newW[1] / oldW[1] : x + d[0] + d[1];
  return { ok: true, changed: Math.abs(d[0]) + Math.abs(d[1]) > 1e-9, map, xs: nx, deltas: d, total: d[0] + d[1] };
}
/** これより短い線・円弧は「かけら」（見えない・端として数えない・「隙間を閉じる」で消す）。mm */
export const DUST_LEN = 0.01;
/** 線の両端（開いた図形の始点・終点）。円・閉じた図形・長さのない図形には端が無い。 */
function openEnds(s) {
  if (!s || s.type === 'circle' || s.closed || s.intre || s.carve) return [];   /* カービングの図案の線（carve）も、わざと開いた線（重なりの下になる所で切れる） */   /* イントレチャートの切り込み（intre）は、わざと開いた線：となりの切り込みとの間（1mm ほど）を「離れた端」として知らせない・閉じない（2026-12-08） */
  let len = 0; try { len = arcLength(s); } catch { len = 0; }
  if (!(len > DUST_LEN)) return [];   /* 長さがほぼ 0 の線のかけら（丸め・トリムのあとに残ることがある）は、端として数えない。かけらの両端が別々に「離れた端」になり、片方を閉じると、もう片方が新しく離れた（事業主 2026-12-01「閉じて作るボタンを押すと反対側が開く」） */
  return [pointAtLength(s, 0), pointAtLength(s, len)];
}
/** 切れ目：触れていない（0.01mm 以内に別の図形の端が無い）端点と、max(mm) 以内にある別の図形の端点の組。ほぼつながって見えて、実は離れている所を見つける（事業主指示 2026-10-14）。
 *  shapes は線として扱う図形（穴の目印の補助線などは呼ぶ側で除く）。戻り値は [{ a:{id,end,x,y}, b:{id,end,x,y}, d, x, y }]（a は配列の前のほうの図形・x,y は隙間の真ん中）。 */
export function findGaps(shapes, max = 2, tol = 0.01) {
  const ends = []; (shapes || []).forEach((s, i) => openEnds(s).forEach((p, end) => ends.push({ id: s.id, i, end, x: p.x, y: p.y })));
  /* 近くのマス（max 角）にある端だけを比べる（事業主 2026-12-05「重すぎて操作できない」：線 2160 本・端 約4300 個の図面で、総当たりが操作のたびに約2.3秒）。
     比べる相手を、ends の並び順のまま（同じ距離なら先の端を選ぶ）にするので、答えは総当たりと同じ */
  const cs = Math.max(max, tol, 1e-6), cell = new Map(), ck = (gx, gy) => gx + ',' + gy;
  ends.forEach((e, k) => { if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return; const key = ck(Math.floor(e.x / cs), Math.floor(e.y / cs)); if (!cell.has(key)) cell.set(key, []); cell.get(key).push(k); });
  const near = e => { if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return []; const gx = Math.floor(e.x / cs), gy = Math.floor(e.y / cs), ks = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = cell.get(ck(gx + dx, gy + dy)); if (c) ks.push(...c); } return ks.sort((p, q) => p - q).map(k => ends[k]); };
  const seen = new Set(), out = [];
  for (const e of ends) {
    const cand = near(e); if (cand.some(o => o.i !== e.i && Math.hypot(o.x - e.x, o.y - e.y) <= tol)) continue;
    let best = null, bd = Infinity;
    for (const o of cand) { if (o.i === e.i) continue; const d = Math.hypot(o.x - e.x, o.y - e.y); if (d > tol && d <= max && d < bd) { bd = d; best = o; } }
    if (!best) continue;
    const [a, b] = e.i < best.i ? [e, best] : [best, e], key = `${a.i}.${a.end}-${b.i}.${b.end}`; if (seen.has(key)) continue; seen.add(key);
    out.push({ a: { id: a.id, end: a.end, x: a.x, y: a.y }, b: { id: b.id, end: b.end, x: b.x, y: b.y }, d: bd, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return out;
}
const MOVABLE_END = ['line', 'polyline', 'path', 'bezier'];   /* 端を自由に動かせる図形（円弧は端を動かすと形が変わるので動かさない） */
/** 図形 s の end（0＝始点・1＝終点）を点 p へ動かした新しい図形。 */
function moveEnd(s, end, p) {
  if (s.type === 'line' || s.type === 'bezier') return end ? { ...s, x2: p.x, y2: p.y } : { ...s, x1: p.x, y1: p.y };
  if (s.type === 'polyline') { const pts = s.points.map(q => ({ ...q })); pts[end ? pts.length - 1 : 0] = { ...pts[end ? pts.length - 1 : 0], x: p.x, y: p.y }; return { ...s, points: pts }; }
  const nodes = s.nodes.map(n => ({ ...n })), k = end ? nodes.length - 1 : 0, n = nodes[k], dx = p.x - n.x, dy = p.y - n.y;
  nodes[k] = { ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy }; return { ...s, nodes };
}
/** 円弧 s の、点 e（いまの端）の側の端を、点 p の方向（中心から見た角度）へ回した新しい円弧。中心・半径は変えない。回す量が max(mm) の 1.5 倍を超えるときは null。 */
function arcEndTo(s, e, p, max) {
  const ps = circlePoint(s, s.startDeg), pe = circlePoint(s, s.endDeg), key = Math.hypot(ps.x - e.x, ps.y - e.y) <= Math.hypot(pe.x - e.x, pe.y - e.y) ? 'startDeg' : 'endDeg';
  const deg = Math.atan2(p.y - s.cy, p.x - s.cx) * 180 / Math.PI, turn = ((((deg - s[key] + 180) % 360) + 360) % 360) - 180;
  if (Math.abs(turn) * Math.PI / 180 * s.r > max * 1.5) return null;
  return { ...s, [key]: s[key] + turn };
}
/** 2つの円（円弧の円）が交わる点のうち、点 g にいちばん近い点。接しかけて交わらないときは、2つの円がいちばん近づく所。同じ円なら、g の方向の円周の点。 */
function circleMeet(A, B, g) {
  const dx = B.cx - A.cx, dy = B.cy - A.cy, d = Math.hypot(dx, dy);
  if (d < 1e-9) { if (Math.abs(A.r - B.r) > 1e-6) return null; const a = Math.atan2(g.y - A.cy, g.x - A.cx); return { x: A.cx + A.r * Math.cos(a), y: A.cy + A.r * Math.sin(a) }; }
  const a = (A.r * A.r - B.r * B.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, A.r * A.r - a * a)), ux = dx / d, uy = dy / d, mx = A.cx + ux * a, my = A.cy + uy * a;
  return [{ x: mx - uy * h, y: my + ux * h }, { x: mx + uy * h, y: my - ux * h }].sort((p, q) => Math.hypot(p.x - g.x, p.y - g.y) - Math.hypot(q.x - g.x, q.y - g.y))[0];
}
/** 隙間を閉じる：選んだ図形（selectedIds）が関わる切れ目を、動かせる側の端を相手の端へ動かして閉じる。選ぶ・選ばないが分かれるときは選んだ側を動かす（両方選んでいれば先の図形）。
 *  movable（図形 id の集合）を渡すと、その図形だけを動かす（ロックした層の図形を動かさない）。円弧どうしなど動かせない組は閉じず skipped に数える。戻り値 { changes:[{id,next}], closed, skipped, maxGap }。 */
export function closeGaps(shapes, selectedIds, max = 2, tol = 0.01, movable = null) {
  const work = new Map(), byId = new Map((shapes || []).map(s => [s.id, s])); let closed = 0, skipped = 0, maxGap = 0;
  const cur = e => work.get(e.id) || byId.get(e.id), axisOf = e => { const s = cur(e); return s.type === 'line' ? (Math.abs(s.y1 - s.y2) < 1e-6 ? 'h' : Math.abs(s.x1 - s.x2) < 1e-6 ? 'v' : null) : null; }, coord = (e, k) => k === 'h' ? cur(e).y1 : cur(e).x1;   /* 水平（h）・垂直（v）の直線と、その線の高さ・位置 */
  for (const g of findGaps(shapes, max, tol)) {
    if (!selectedIds.has(g.a.id) && !selectedIds.has(g.b.id)) continue;
    /* 水平・垂直の直線は、傾けない（事業主 2026-10-25「隙間を閉じたら横線が傾いた」：端を相手の端へ動かすと、横線の端だけが縦にずれて傾いた）。
       水平の線と垂直の線なら、2本の線の交点へ、それぞれの線に沿って伸ばす。水平か垂直の1本と曲線なら、曲線の端から、その線へ下ろした点へ、線を沿って伸ばし、曲線の端も同じ点へ動かす。動かせない側の端は、すでに点にあるときだけ。 */
    { const ax = axisOf(g.a), bx = axisOf(g.b); let P = null;
      if (ax && bx && ax !== bx) P = ax === 'h' ? { x: coord(g.b, 'v'), y: coord(g.a, 'h') } : { x: coord(g.a, 'v'), y: coord(g.b, 'h') };
      else if (ax && !bx) P = ax === 'h' ? { x: g.b.x, y: coord(g.a, 'h') } : { x: coord(g.a, 'v'), y: g.b.y };
      else if (bx && !ax) P = bx === 'h' ? { x: g.a.x, y: coord(g.b, 'h') } : { x: coord(g.b, 'v'), y: g.a.y };
      if (P) {
        const need = [g.a, g.b].filter(e => Math.hypot(e.x - P.x, e.y - P.y) > tol), can = e => MOVABLE_END.includes(byId.get(e.id).type) && (!movable || movable.has(e.id));
        if (need.every(can)) { for (const e of need) work.set(e.id, moveEnd(cur(e), e.end, P)); closed++; maxGap = Math.max(maxGap, g.d); continue; }
        /* 水平・垂直の直線と円弧：直線（その線の上）と円弧の円が交わる点へ、直線は線に沿って伸ばし、円弧は端を回して合わせる（円弧の中心・半径は変えない。事業主 2026-12-01「閉じたはずなのに何度も警告が出る」） */
        { const [le, ae] = ax ? [g.a, g.b] : [g.b, g.a], k = ax || bx, A = cur(ae), ok = e => !movable || movable.has(e.id); let done = false;
          if (A.type === 'arc' && ok(le) && ok(ae)) { const c = coord(le, k), off = k === 'h' ? c - A.cy : c - A.cx, w2 = A.r * A.r - off * off;
            if (w2 >= 0) { const w = Math.sqrt(w2), Q = (k === 'h' ? [{ x: A.cx - w, y: c }, { x: A.cx + w, y: c }] : [{ x: c, y: A.cy - w }, { x: c, y: A.cy + w }]).sort((p, q) => Math.hypot(p.x - ae.x, p.y - ae.y) - Math.hypot(q.x - ae.x, q.y - ae.y))[0], na = Math.hypot(Q.x - ae.x, Q.y - ae.y) <= max && Math.hypot(Q.x - le.x, Q.y - le.y) <= max ? arcEndTo(A, ae, Q, max) : null;
              if (na) { work.set(ae.id, na); work.set(le.id, moveEnd(cur(le), le.end, Q)); closed++; maxGap = Math.max(maxGap, g.d); done = true; } } }
          if (!done) skipped++; }   /* 傾けずには閉じられない組は、閉じずに数える */
        continue;
      } }
    const can = x => MOVABLE_END.includes(byId.get(x.id).type) && (!movable || movable.has(x.id)), sides = [[g.a, g.b], [g.b, g.a]].filter(([m]) => can(m)), chosen = sides.find(([m]) => selectedIds.has(m.id)) || sides[0];
    if (!chosen) {
      /* 円弧どうし（丸めの円弧と輪の円弧など）：2つの円が交わる点（接する点）へ、それぞれの端を回して合わせる。円弧の中心・半径は変えない。合わない組だけ、そのまま数える（事業主 2026-12-01「閉じたはずなのに何度も警告が出る」：円弧どうしは閉じずに飛ばしていた） */
      const A = cur(g.a), B = cur(g.b), ok = e => !movable || movable.has(e.id), P = A.type === 'arc' && B.type === 'arc' && ok(g.a) && ok(g.b) ? circleMeet(A, B, g) : null;
      const na = P && Math.hypot(P.x - g.a.x, P.y - g.a.y) <= max && Math.hypot(P.x - g.b.x, P.y - g.b.y) <= max ? arcEndTo(A, g.a, P, max) : null, nb = na ? arcEndTo(B, g.b, P, max) : null;
      const on = (s, p) => Math.abs(Math.hypot(p.x - s.cx, p.y - s.cy) - s.r);
      if (na && nb && on(A, P) + on(B, P) <= tol) { work.set(g.a.id, na); work.set(g.b.id, nb); closed++; maxGap = Math.max(maxGap, g.d); } else skipped++;
      continue;
    }
    const [mover, target] = chosen; work.set(mover.id, moveEnd(work.get(mover.id) || byId.get(mover.id), mover.end, { x: target.x, y: target.y })); closed++; maxGap = Math.max(maxGap, g.d);
  }
  return { changes: [...work].map(([id, next]) => ({ id, next })), closed, skipped, maxGap };
}
/** 三つ折りの縦の基準線（点線6本）を引く位置を決める。紙の左端から「平ら1・丸折り1・平ら2・丸折り2」の幅（mm・丸折りは弧の長さ）を並べ、3枚目の平らは紙の右端までの残り。
 *  丸折りの両端と真ん中（折りの頂点）に1本ずつ＝foldSectionSpec が読む形。点線は紙の高さいっぱい。
 *  返り値：{ ok, xs[6], flats[3], bends[2], lines[], replaceIds[] }（replaceIds＝すでにある紙の高さいっぱいの縦の点線・置き換える）。失敗は { ok:false, error: 'noPanel' | 'badNumber' | 'tooWide' }。 */
export function foldBaselines(shapes, { flat1, bend1, flat2, bend2 } = {}) {
  const box = foldPanelBox(shapes || []); if (!box) return { ok: false, error: 'noPanel' };
  const v = [flat1, bend1, flat2, bend2]; if (!v.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)) return { ok: false, error: 'badNumber' };
  const x = [box.x0 + flat1]; x.push(x[0] + bend1 / 2, x[0] + bend1); x.push(x[2] + flat2); x.push(x[3] + bend2 / 2, x[3] + bend2);
  const flat3 = box.x1 - x[5]; if (!(flat3 > FOLD_EPS)) return { ok: false, error: 'tooWide', width: box.x1 - box.x0 };
  const height = box.y1 - box.y0, replaceIds = shapes.filter(s => { const d = dashedVertical(s); return d && d.len >= 0.95 * height; }).map(s => s.id);
  const lines = x.map(px => ({ type: 'line', layer: 'guide', lineStyle: 'dashed', x1: px, y1: box.y0, x2: px, y2: box.y1 }));
  return { ok: true, xs: x, flats: [flat1, flat2, flat3], bends: [bend1, bend2], lines, replaceIds };
}
/** 断面の中心線（革の中心）。座標は (u 右, v 上)・始点 (0,0)・右向き。平ら f1 → 折り b1（弧の長さ・角度 angles[0]）→ 平ら f2 → 折り b2（角度 angles[1]）→ 平ら f3。折りはどちらも反時計回り（内側へ巻く）。
 *  angles（ラジアン・省略は 180°＝半円＝三つ折りのC型）：折りごとの角度。弧の半径＝弧の長さ÷角度（事業主の指示 2026-10-19「180°前提をやめて」）。
 *  返り値：{ pieces: [{ kind:'line', p0, p1, th, s0, s1 } | { kind:'arc', c, r, a0, a1, ang, s0, s1 }], length, flats, bends, angles }。s は始点からの長さ（革の中心に沿った長さ）。 */
export function foldSectionPath({ flats, bends, angles }) {
  const pieces = []; let s = 0, p = { u: 0, v: 0 }, th = 0; const ang = i => Array.isArray(angles) && Number.isFinite(angles[i]) && angles[i] > 0 ? angles[i] : Math.PI;
  const line = len => { if (!(len > FOLD_EPS)) return; const q = { u: p.u + len * Math.cos(th), v: p.v + len * Math.sin(th) }; pieces.push({ kind: 'line', p0: p, p1: q, th, s0: s, s1: s + len }); s += len; p = q; };
  const turn = (len, a) => { const r = len / a, c = { u: p.u - r * Math.sin(th), v: p.v + r * Math.cos(th) }, a0 = th - Math.PI / 2; pieces.push({ kind: 'arc', c, r, a0, a1: a0 + a, ang: a, s0: s, s1: s + len }); s += len; p = { u: c.u + r * Math.cos(a0 + a), v: c.v + r * Math.sin(a0 + a) }; th += a; };
  line(flats[0]); bends.forEach((bend, i) => { turn(bend, ang(i)); line(flats[i + 1]); });
  return { pieces, length: s, flats: [...flats], bends: [...bends], angles: bends.map((_, i) => ang(i)) };
}
/** 中心線の s の位置の点と向き：{ u, v, heading }（heading はラジアン）。s は 0〜length に丸める。 */
export function pointOnFoldPath(path, s) {
  const t = Math.max(0, Math.min(path.length, s)), pc = path.pieces.find(x => t <= x.s1 + FOLD_EPS) || path.pieces.at(-1);
  if (pc.kind === 'line') { const d = t - pc.s0; return { u: pc.p0.u + d * Math.cos(pc.th), v: pc.p0.v + d * Math.sin(pc.th), heading: pc.th }; }
  const a = pc.a0 + (t - pc.s0) / pc.r; return { u: pc.c.u + pc.r * Math.cos(a), v: pc.c.v + pc.r * Math.sin(a), heading: a + Math.PI / 2 };
}
/** 点 (u, v) にいちばん近い中心線上の位置：{ s, dist }。 */
export function projectOnFoldPath(path, u, v) {
  let best = { s: 0, dist: Infinity };
  const consider = (s, pu, pv) => { const d = Math.hypot(u - pu, v - pv); if (d < best.dist) best = { s, dist: d }; };
  for (const pc of path.pieces) {
    if (pc.kind === 'line') { const dx = pc.p1.u - pc.p0.u, dy = pc.p1.v - pc.p0.v, len2 = dx * dx + dy * dy, k = Math.max(0, Math.min(1, ((u - pc.p0.u) * dx + (v - pc.p0.v) * dy) / len2)); consider(pc.s0 + k * Math.sqrt(len2), pc.p0.u + k * dx, pc.p0.v + k * dy); }
    else {
      const phi = Math.atan2(v - pc.c.v, u - pc.c.u), rel = ((phi - pc.a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (rel <= pc.a1 - pc.a0 + 1e-12) consider(pc.s0 + rel * pc.r, pc.c.u + pc.r * Math.cos(phi), pc.c.v + pc.r * Math.sin(phi));
      consider(pc.s0, pc.c.u + pc.r * Math.cos(pc.a0), pc.c.v + pc.r * Math.sin(pc.a0)); consider(pc.s1, pc.c.u + pc.r * Math.cos(pc.a1), pc.c.v + pc.r * Math.sin(pc.a1));
    }
  }
  return best;
}
const foldDoc = (origin, u, v) => ({ x: origin.x + u, y: origin.y - v });   /* (u 右, v 上) → 図面の座標（y は下向き） */
/** 断面の厚みの境目（中心線からのずれ k と role）。外側の面（edgeR）〜内側の面（edgeL）まで plies+1 本。間の線は貼り合わせ線（glue）。 */
const foldEdges = (h, plies, glueK) => plies === 2 && Number.isFinite(glueK) ? [['edgeL', h], ['glue', glueK], ['edgeR', -h]] : Array.from({ length: plies + 1 }, (_, i) => [i === 0 ? 'edgeL' : i === plies ? 'edgeR' : 'glue', h - 2 * h * i / plies]);   /* glueK＝貼り合わせ線の位置（中心線から内側へ＋）。表裏で厚みが違うと中心ではない */
/** 貼り合わせた革 plies 枚（合計の厚み t）の、1枚ごとの長さ（外側の革から順に）。中心線の長さに、折り1か所ごと π×（その革の中心の、中心線からのずれ）を足す。外側の革ほど長く、内側ほど短い。 */
export function foldPlyLengths(path, t, plies = 1) {
  const bends = path.pieces.filter(p => p.kind === 'arc').length;
  return Array.from({ length: plies }, (_, j) => path.length + bends * Math.PI * (t / 2 - (j + 0.5) * t / plies));
}
/** 表（外側の革）と裏（内側の革）の図面から、1枚の断面図の形を求める（事業主の選択 2026-10-19・案A）。
 *  outer・inner＝{ flats:[3], bends:[2] }（図面の左から：平ら・丸折り・平ら・丸折り・平ら。図面に描いた長さ＝革の中立面の長さ）。tO・tI＝表・裏の厚み。base＝'outer'｜'inner'（基準にするほう。断面の形は基準から求め、もう一方は差を出す）。
 *  outerHoles・innerHoles＝図面の左端からの菱目の位置（mm）。outerCircles・innerCircles＝図面の左端からの円（ボタンの穴など）の位置と半径 [{ u, r }]（事業主の指示 2026-10-19「〇穴を断面図に追加してほしい」）。
 *  angleMode：'half'（既定）＝折りはどちらも180°（三つ折りのC型）。'data'＝折りごとの角度 θ を、表と裏の曲げの差から求める（事業主の指示 2026-10-19「180°前提をやめて」）：θ＝（表の曲げ−裏の曲げ）÷（（表の厚み＋裏の厚み）/2）。
 *  考え方：平らは、表も裏も同じ長さ。折り k（角度 θ）：貼り合わせ線での長さ G＝θ×半径 rg。表の曲げ＝G＋θ×表の厚み/2・裏の曲げ＝G−θ×裏の厚み/2。貼り合わせ線は、断面の中心から（表−裏）/2 だけ内側へずれる。
 *  返り値：{ ok, flip（左の折りの半径が右より 0.01 mm を超えて小さいときだけ true）, T, glueK, glueLen（貼り合わせ線の全長）, angleMode, angles（図面の左から・ラジアン）, pathAngles（中心線の順・flip のときは逆）, path（断面の中心線・foldSectionPath）, flats[3]・bends[2]（中心線の長さ・中心線の順）, radii[2]（図面の左から：貼り合わせ線・内側の面・外側の面の半径）,
 *  report:{ base, flats:[{outer,inner,want,diff}], bends:[{outer,inner,want,diff}]（図面の左から）, lenOuter, lenInner, wantOther, diffTotal }, outerS・innerS（菱目の中心線上の s・昇順）, outerC・innerC（円の中心線上の位置と半径 [{ s, r }]・s の昇順） }。
 *  差（diff）＝もう一方（基準でないほう）の実際の長さ − あるべき長さ（'data' では、曲げの差は角度を決めるのに使うので 0）。失敗：'badNumber'｜'tight'（index＝図面の左から数えた折りの番号・内側の面の半径が 0.05 以下）｜'bendReversed'（'data' で、表の曲げが裏の曲げより長くない）｜'angleTooBig'（'data' で、角度が 360° を超える）。 */
export function foldStackPlan({ outer, inner, tO, tI, base = 'outer', angleMode = 'half', outerHoles = [], innerHoles = [], outerCircles = [], innerCircles = [] } = {}) {
  const num = (a, n, min) => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(v) && v >= min);
  if (!outer || !inner || !num(outer.flats, 3, 0) || !num(inner.flats, 3, 0) || !num(outer.bends, 2, FOLD_EPS) || !num(inner.bends, 2, FOLD_EPS) || ![tO, tI].every(v => Number.isFinite(v) && v > 0)) return { ok: false, error: 'badNumber' };
  const baseOuter = base !== 'inner', mode = angleMode === 'data' ? 'data' : 'half', dAvg = (tO + tI) / 2;
  const th = mode === 'data' ? outer.bends.map((b, i) => (b - inner.bends[i]) / dAvg) : [Math.PI, Math.PI];   /* 折りごとの角度（ラジアン・図面の左から） */
  if (th.some(x => !(x > 1e-6))) return { ok: false, error: 'bendReversed' }; if (th.some(x => x > 2 * Math.PI + 1e-9)) return { ok: false, error: 'angleTooBig' };
  const gO = outer.bends.map((b, i) => b - th[i] * tO / 2), gI = inner.bends.map((b, i) => b + th[i] * tI / 2), gB = baseOuter ? gO : gI, fB = baseOuter ? outer.flats : inner.flats;   /* gO・gI＝表・裏それぞれから求めた、貼り合わせ線での折りの長さ */
  const rg = gB.map((g, i) => g / th[i]), tight = rg.findIndex(r => !(r - tI > 0.05)); if (tight >= 0) return { ok: false, error: 'tight', index: tight + 1 };
  const flip = rg[0] < rg[1] - FOLD_FLIP_TIE, orient = a => flip ? [...a].reverse() : [...a], kg = (tO - tI) / 2, T = tO + tI;
  const flats = orient(fB), pathAngles = orient(th), bends = orient(rg.map((r, i) => th[i] * (r + kg))), path = foldSectionPath({ flats, bends, angles: pathAngles });
  const sum = a => a.reduce((x, y) => x + y, 0), wantBend = baseOuter ? gO.map((g, i) => g - th[i] * tI / 2) : gI.map((g, i) => g + th[i] * tO / 2), other = baseOuter ? inner : outer;
  const rf = outer.flats.map((o, i) => ({ outer: o, inner: inner.flats[i], want: fB[i], diff: other.flats[i] - fB[i] })), rb = outer.bends.map((o, i) => ({ outer: o, inner: inner.bends[i], want: wantBend[i], diff: other.bends[i] - wantBend[i] }));
  const lenOuter = sum(outer.flats) + sum(outer.bends), lenInner = sum(inner.flats) + sum(inner.bends), wantOther = sum(fB) + sum(wantBend);
  /* 菱目：図面の位置を、その革の図面の区間（平ら・丸折り）ごとに、断面の中心線の同じ区間へ比例して写す */
  const segC = [flats[0], bends[0], flats[1], bends[1], flats[2]], cumC = segC.reduce((a, v) => [...a, a.at(-1) + v], [0]);
  const mapHoles = (list, ply) => mapPos(list, ply).sort((a, b) => a - b);
  const mapCircles = (list, ply) => { const cs = (list || []).filter(c => Number.isFinite(c?.u) && c.r > 0), ss = mapPos(cs.map(c => c.u), ply); return cs.map((c, i) => ({ s: ss[i], r: c.r })).sort((p, q) => p.s - q.s); };
  const mapPos = (list, ply) => {
    const segD = [ply.flats[0], ply.bends[0], ply.flats[1], ply.bends[1], ply.flats[2]], d = flip ? [...segD].reverse() : segD, L = sum(segD), cumD = d.reduce((a, v) => [...a, a.at(-1) + v], [0]);
    return (list || []).filter(Number.isFinite).map(u => { const x = Math.max(0, Math.min(L, flip ? L - u : u)); let k = 0; while (k < 4 && x > cumD[k + 1] + 1e-9) k++; const f = d[k] > 0 ? (x - cumD[k]) / d[k] : 0; return cumC[k] + Math.max(0, Math.min(1, f)) * segC[k]; });
  };
  return { ok: true, flip, T, glueK: kg, glueLen: sum(fB) + sum(gB), angleMode: mode, angles: th, pathAngles, path, flats, bends, radii: rg.map(r => ({ glue: r, inner: r - tI, outer: r + tO })), report: { base: baseOuter ? 'outer' : 'inner', flats: rf, bends: rb, lenOuter, lenInner, wantOther, diffTotal: (baseOuter ? lenInner : lenOuter) - wantOther }, outerS: mapHoles(outerHoles, outer), innerS: mapHoles(innerHoles, inner), outerC: mapCircles(outerCircles, outer), innerC: mapCircles(innerCircles, inner) };
}
/** 断面図の、折りの内側の隙間が、リング外径以上かを調べる（事業主の指摘 2026-10-19「リング外径が22mmくらいあるので、間のスペースをそれ以上にしないといけないです」・案A）。plan＝foldStackPlan の結果。tO・tI＝表・裏の厚み。pitch＝目打ちのピッチ（省略可）。
 *  内側の隙間＝折りの内側の面の半径×2。リング外径 D に必要な内側の半径＝D/2 → 貼り合わせ線の半径＝D/2＋裏の厚み → 貼り合わせ線での長さ＝θ×半径 → 裏の曲げ＝θ×（D/2＋裏の厚み/2）・表の曲げ＝裏の曲げ＋θ×（表の厚み＋裏の厚み）/2。θ＝折りごとの角度（plan.angles・180°の断面は π）。
 *  返り値：{ ringD, ok, angleMode, gaps:[{ k, gap, short, ok }]（図面の左から）, needs:[{ k, angle, innerRadius, inner, outer }]（折りごとの、必要な曲げ）, byPitch:[{ k, pitch, n, inner, outer, gap }]｜null（ピッチの倍数で、足りる最小の長さ。裏＝n×ピッチ・表＝裏＋θ×（厚みの平均）［180°の断面は 裏＋1ピッチ］）,
 *  extra:{ inner[], outer[], innerTotal, outerTotal }｜null（いまの曲げから増える長さ・足りている折りは 0）}。外径が数でない・0 以下・plan が失敗のときは null。 */
export function foldRingCheck(plan, { ringD, tO, tI, pitch } = {}) {
  if (!plan?.ok || !(typeof ringD === 'number' && ringD > 0) || !(tO > 0) || !(tI > 0)) return null;
  const th = plan.angles || [Math.PI, Math.PI], data = plan.angleMode === 'data', dAvg = (tO + tI) / 2, sum = a => a.reduce((x, y) => x + y, 0);
  const gaps = plan.radii.map((r, k) => { const gap = 2 * r.inner; return { k: k + 1, gap, short: Math.max(0, ringD - gap), ok: gap >= ringD - 1e-9 }; });
  const needs = th.map((a, k) => { const inner = a * (ringD / 2 + tI / 2); return { k: k + 1, angle: a, innerRadius: ringD / 2, inner, outer: inner + a * dAvg }; });
  let byPitch = null, extra = null;
  if (typeof pitch === 'number' && pitch > 0) {
    byPitch = needs.map((nd, k) => { const n = Math.max(1, Math.ceil(nd.inner / pitch - 1e-9)), inner = n * pitch; return { k: k + 1, pitch, n, inner, outer: data ? inner + th[k] * dAvg : inner + pitch, gap: 2 * (inner / th[k] - tI / 2) }; });
    const bi = byPitch.map((b, k) => Math.max(0, b.inner - plan.report.bends[k].inner)), bo = byPitch.map((b, k) => Math.max(0, b.outer - plan.report.bends[k].outer));
    extra = { inner: bi, outer: bo, innerTotal: sum(bi), outerTotal: sum(bo) };
  }
  return { ringD, ok: gaps.every(g => g.ok), angleMode: data ? 'data' : 'half', gaps, needs, byPitch, extra };
}
/** 断面の図形（makeLamSection が図面に置いたもの：type 'line'｜'arc'｜'circle'・role）から、画像（SVG）の文字列を作る（事業主の指示 2026-10-19「断面図の画像を、画面の中に出す」）。
 *  色：裏の面（edgeL）＝青・表の面（edgeR）＝橙・貼り合わせ線（glue）＝灰・ふた（cap0・cap1）＝白・菱目（role 'hole'・side 'outer'／'inner'）＝橙／青の点・リングの円（role 'ring'・color 'red'／'green'）＝赤／緑の輪。
 *  円弧は、始点から終点まで（終点が小さければ360°足して）折れ線でなぞる。viewBox は図形をすべて含み、少し余白をとる。線も円弧も無いときは空の文字列。 */
export function foldSectionSvg(shapes) {
  const list = Array.isArray(shapes) ? shapes : [], ok = v => Number.isFinite(v), f = v => String(+v.toFixed(3));
  const arcPts = a => { const e = a.endDeg < a.startDeg ? a.endDeg + 360 : a.endDeg, n = Math.max(12, Math.ceil((e - a.startDeg) / 3)); return Array.from({ length: n + 1 }, (_, i) => { const t = (a.startDeg + (e - a.startDeg) * i / n) * Math.PI / 180; return { x: a.cx + a.r * Math.cos(t), y: a.cy + a.r * Math.sin(t) }; }); };
  const paths = [...list.filter(q => q?.type === 'line').map(q => ({ role: q.role, pts: [{ x: q.x1, y: q.y1 }, { x: q.x2, y: q.y2 }] })), ...list.filter(q => q?.type === 'arc' && [q.cx, q.cy, q.r, q.startDeg, q.endDeg].every(ok)).map(q => ({ role: q.role, pts: arcPts(q) }))].filter(p => p.pts.every(q => ok(q.x) && ok(q.y)));
  const circles = list.filter(q => q?.type === 'circle' && [q.cx, q.cy, q.r].every(ok)); if (!paths.length) return '';
  const polys = list.filter(q => q?.type === 'polyline' && Array.isArray(q.points) && q.points.length >= 3 && q.points.every(p => ok(p.x) && ok(p.y))), texts = list.filter(q => q?.type === 'text' && q.text && [q.x, q.y, q.sizeMm].every(ok)), esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');   /* 穴の四角・両端の文字 */
  const all = [...paths.flatMap(p => p.pts), ...circles.flatMap(c => [{ x: c.cx - c.r, y: c.cy - c.r }, { x: c.cx + c.r, y: c.cy + c.r }]), ...polys.flatMap(p => p.points), ...texts.flatMap(q => [{ x: q.x, y: q.y - q.sizeMm }, { x: q.x + String(q.text).length * q.sizeMm, y: q.y }])], x0 = Math.min(...all.map(p => p.x)), x1 = Math.max(...all.map(p => p.x)), y0 = Math.min(...all.map(p => p.y)), y1 = Math.max(...all.map(p => p.y));
  const m = Math.max(x1 - x0, y1 - y0) * 0.04 + 1, vx = x0 - m, vy = y0 - m, vw = x1 - x0 + 2 * m, vh = y1 - y0 + 2 * m, dot = Math.max(0.6, vw / 260), COLOR = { edgeL: '#78c8ff', edgeR: '#ffbe5a', glue: '#bebebe', cap0: '#ffffff', cap1: '#ffffff' };
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}" preserveAspectRatio="xMidYMid meet" role="img" style="background:#161616">`];
  for (const p of paths) parts.push(`<path d="M${p.pts.map(q => `${f(q.x)} ${f(q.y)}`).join(' L')}" fill="none" stroke="${COLOR[p.role] || '#d8d8d8'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
  for (const c of circles) {
    if (c.role === 'hole') parts.push(`<circle data-role="hole" cx="${f(c.cx)}" cy="${f(c.cy)}" r="${f(Math.max(c.r, dot))}" fill="${c.side === 'outer' ? '#ffbe5a' : '#78c8ff'}" stroke="#ffe14d" stroke-width="0.8" vector-effect="non-scaling-stroke"/>`);
    else if (c.role === 'ring') parts.push(`<circle data-role="ring" cx="${f(c.cx)}" cy="${f(c.cy)}" r="${f(c.r)}" fill="none" stroke="${c.color === 'red' ? '#ff5050' : '#5adc78'}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`);
  }
  for (const p of polys) if (p.role === 'btn') parts.push(`<polygon data-role="btn" data-side="${p.side === 'inner' ? 'inner' : 'outer'}" points="${p.points.map(q => `${f(q.x)},${f(q.y)}`).join(' ')}" fill="${p.side === 'inner' ? 'rgba(120,200,255,0.35)' : 'rgba(255,190,90,0.35)'}" stroke="${p.side === 'inner' ? '#78c8ff' : '#ffbe5a'}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`);
  for (const q of texts) parts.push(`<text data-role="${esc(q.role || 'text')}" x="${f(q.x)}" y="${f(q.y)}" font-size="${f(q.sizeMm)}" font-family="sans-serif" fill="#ffffff">${esc(q.text)}</text>`);
  parts.push('</svg>'); return parts.join('');
}
/** 断面の中心線の、いちばん高い点の v（始点を 0 とした高さ）。折りの角度が 180° でなくても、断面を図面の下へ置く高さを決めるのに使う。 */
export function foldPathVMax(path) {
  let m = 0; for (const pc of path.pieces) { if (pc.kind === 'line') { m = Math.max(m, pc.p0.v, pc.p1.v); continue; } m = Math.max(m, pc.c.v + pc.r * Math.sin(pc.a0), pc.c.v + pc.r * Math.sin(pc.a1)); for (let a = Math.PI / 2 + Math.ceil((pc.a0 - Math.PI / 2) / (2 * Math.PI)) * 2 * Math.PI; a <= pc.a1 + 1e-12; a += 2 * Math.PI) m = Math.max(m, pc.c.v + pc.r); }
  return m;
}
/** 断面の厚み t の2本線（role: edgeL＝折りの内側・edgeR＝外側）と、両端のふた（cap0＝始点・cap1＝終点）。origin は中心線の始点の図面上の位置。直線と円弧（図面の円弧は角度が増える向き）の配列。 */
export function foldSectionShapes(path, t, origin, plies = 1, glueK) {
  const out = [], h = t / 2;
  path.pieces.forEach((pc, i) => {
    if (pc.kind === 'line') {
      const nu = -Math.sin(pc.th), nv = Math.cos(pc.th);
      for (const [role, k] of foldEdges(h, plies, glueK)) { const a = foldDoc(origin, pc.p0.u + k * nu, pc.p0.v + k * nv), b = foldDoc(origin, pc.p1.u + k * nu, pc.p1.v + k * nv); out.push({ type: 'line', role, piece: i, x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
    } else {
      const c = foldDoc(origin, pc.c.u, pc.c.v);
      for (const [role, k] of foldEdges(h, plies, glueK)) { const r = Math.max(0.05, pc.r - k); out.push({ type: 'arc', role, piece: i, cx: c.x, cy: c.y, r, startDeg: -pc.a1 * 180 / Math.PI, endDeg: -pc.a0 * 180 / Math.PI }); }
    }
  });
  const ends = [['cap0', pointOnFoldPath(path, 0)], ['cap1', pointOnFoldPath(path, path.length)]];
  for (const [role, q] of ends) { const nu = -Math.sin(q.heading), nv = Math.cos(q.heading), a = foldDoc(origin, q.u - h * nu, q.v - h * nv), b = foldDoc(origin, q.u + h * nu, q.v + h * nv); out.push({ type: 'line', role, x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
  return out;
}
/** s の位置に、厚みをまたぐ短い線（ボタンなどの目印）。両側に extra(mm) ずつはみ出す。 */
export function foldSectionMark(path, s, t, origin, extra = 1.5) {
  const q = pointOnFoldPath(path, s), nu = -Math.sin(q.heading), nv = Math.cos(q.heading), k = t / 2 + extra, a = foldDoc(origin, q.u + k * nu, q.v + k * nv), b = foldDoc(origin, q.u - k * nu, q.v - k * nv);
  return { type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}
/* ───────── ランダムパッチワーク（事業主 2026-11-12「パッチワーク機能の応用。ランダムに型紙をフリーカットした場合に、保有工具のピッチ（丸目3.95mm）で、交点付近の4つの点が正方形になるように目打ちし、固定ピッチで難しい場合は、ピッチを可変にするか、フリーカットの線を動かす案がほしい。外周の菱目に近くなるものは菱目に統合させたい」
 *  「青線からそれぞれ2mmオフセットしたラインが丸目のライン」「最初からカットラインも含めて、ランダムパッチワークのデザインもお願いしたい」）
 *  決定（A）：①交点の4つの穴は、2mm オフセットの縫い線どうしの交点（直角なら正方形・斜めならひし形）②交点と交点の間は、ピッチを少し変えて等分（許容を超えたら、線を動かす案の元になる記録を残す）③外周の菱目の近くは、外周の菱目に統合する。
 *  純粋関数のみ（DOM 禁止）。単位 mm。 ───────── */
/** 乱数（mulberry32）。同じ種なら、同じ並び。 */
export function seededRandom(seed) {
  let a = (Math.floor(Number(seed)) || 1) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rpArea = ps => { let s = 0; for (let i = 0; i < ps.length; i++) { const a = ps[i], b = ps[(i + 1) % ps.length]; s += a.x * b.y - b.x * a.y; } return s / 2; };
/** 多角形が凸（へこみがない）か。 */
export function isConvexPolygon(ps) {
  if (!Array.isArray(ps) || ps.length < 3) return false; let sign = 0;
  for (let i = 0; i < ps.length; i++) { const a = ps[i], b = ps[(i + 1) % ps.length], c = ps[(i + 2) % ps.length], cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(cr) > 1e-7) { const s = Math.sign(cr); if (sign && s !== sign) return false; sign = s; } }
  return sign !== 0;
}
/** 凸の多角形の、いちばん細い所の幅（辺の向きごとの、頂点までの最大の距離のうち、最小のもの）。 */
export function convexMinWidth(ps) {
  let best = Infinity;
  for (let i = 0; i < ps.length; i++) { const a = ps[i], b = ps[(i + 1) % ps.length], L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1e-9) continue; let h = 0; for (const p of ps) h = Math.max(h, Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / L); best = Math.min(best, h); }
  return best;
}
/**
 * 凸の外形 outline を、ランダムに切る（T字に分けていく）。1回ごとに、いまのピースを1つ選び（面積が大きいほど選ばれやすい）、そのふちの2点を結ぶ線で2つに切る。
 * 切り口の端は、外形か、前に切った線の上なので、交わりは T字になる。ピースが細くなりすぎる切り方（最小の幅 minSide 未満）・ふちとの角が小さすぎる切り方（minAngle 度未満）・前の切り口の端や頂点に近すぎる切り方（endSep mm 未満）は、やりなおす。
 * 返り値：{ lines:[{a,b}], pieces:[点の並び], requested, made }。
 * へこみのある外形（L字・コの字・曲線でくびれた形など）も切る（事業主 2026-12-10 決定A「へこみのある形でも切れるようにする」。それまでは { error: 'notConvex' } で断っていた）。
 *  へこみのある外形だけ、次の3つを足して確かめる（へこみのない外形は、今までと同じ計算・同じ種なら同じ線）：
 *  ①切り口が、ピースの外に出ない（ほかの辺を横切らない・真ん中がピースの中）。
 *  ②切り口のそばに、細い所を作らない（切り口の上の点から、ピースのふちまでの距離が、端からの距離×k と 最小の幅の半分 の小さいほう以上）。
 *  ③できた2つのピースのどちらにも、丸い広さがある（直径が、最小の幅の 6 割ほどの円が入る）。へこみのある形には「いちばん細い所の幅」が決められないので、その代わり。
 *  端を置けない「角」は、前後 3mm の曲がりの合計が 25°を超える頂点だけ（ゆるい曲線の途中には、端を置ける）。これは、へこみのない外形でも同じ（丸・だ円も切れる・2026-12-10）。
 *  その結果、ゆるい曲線（半径が約 14mm 以上）を持つ、へこみのない外形は、同じ種でも、2026-12-10 12:31 版までとは違う線になる（事業主に確認済み）。角だけの形（四角・多角形）は変わらない。
 */
const rpTurnDeg = (a, b, c) => { const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y; return Math.hypot(ux, uy) < 1e-9 || Math.hypot(vx, vy) < 1e-9 ? 0 : Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180 / Math.PI; };
function rpCornerFlags(ps) {
  const m = ps.length, turn = ps.map((p, i) => rpTurnDeg(ps[(i + m - 1) % m], p, ps[(i + 1) % m])), len = ps.map((p, i) => Math.hypot(ps[(i + 1) % m].x - p.x, ps[(i + 1) % m].y - p.y));
  return ps.map((p, i) => {
    if (Math.abs(turn[i]) > 25) return true; let sum = turn[i];
    for (let j = i, s = 0, n = 0; n < m; n++) { s += len[j]; j = (j + 1) % m; if (s > 3 || j === i) break; sum += turn[j]; }
    for (let j = i, s = 0, n = 0; n < m; n++) { j = (j + m - 1) % m; s += len[j]; if (s > 3 || j === i) break; sum += turn[j]; }
    return Math.abs(sum) > 25;
  });
}
function rpChordInside(ps, e1, e2, P1, P2) {
  const m = ps.length; for (let i = 0; i < m; i++) { if (i === e1 || i === e2) continue; if (segCross(P1, P2, ps[i], ps[(i + 1) % m])) return false; }
  return insidePolygon({ x: (P1.x + P2.x) / 2, y: (P1.y + P2.y) / 2 }, ps);
}
function rpChordClear(ps, P1, P2, minSide, k) {
  const L = Math.hypot(P2.x - P1.x, P2.y - P1.y), n = Math.max(2, Math.ceil(L / (minSide / 4))), poly = { type: 'polyline', closed: true, points: ps };
  for (let j = 1; j < n; j++) { const s = L * j / n, need = Math.min(minSide / 2, k * Math.min(s, L - s)); if (distToShape(poly, { x: P1.x + (P2.x - P1.x) * j / n, y: P1.y + (P2.y - P1.y) * j / n }) < need - 1e-9) return false; }
  return true;
}
/** ピース ps の中に、半径 r の円の中心を置ける点があるか（重心を先に見て、だめなら r/2 の格子で探す）。 */
function rpHasRoom(ps, r) {
  const poly = { type: 'polyline', closed: true, points: ps }, ok = q => insidePolygon(q, ps) && distToShape(poly, q) >= r;
  let cx = 0, cy = 0, a2 = 0; for (let i = 0; i < ps.length; i++) { const p = ps[i], q = ps[(i + 1) % ps.length], w = p.x * q.y - q.x * p.y; a2 += w; cx += (p.x + q.x) * w; cy += (p.y + q.y) * w; }
  if (Math.abs(a2) > 1e-9 && ok({ x: cx / (3 * a2), y: cy / (3 * a2) })) return true;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of ps) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (x1 - x0 < 2 * r || y1 - y0 < 2 * r) return false; const step = r / 2;
  for (let y = y0 + r; y <= y1 - r + 1e-9; y += step) for (let x = x0 + r; x <= x1 - r + 1e-9; x += step) if (ok({ x, y })) return true;
  return false;
}
/** 外形をランダムに切るカット線。candidates（候補の数）が2以上のときは、種から決まる候補をまとめて作り、本数がいちばん多い案のうち、点数（ピースの面積のばらつき＝標準偏差÷平均 ＋ 形の偏りの減点）が小さいものを選ぶ（事業主 2026-11-12「面積を極力統一したり、カット線と外周線の交わる角度を制限したい」「四角形と三角形の偏りも考慮」）。
 *  minAngle＝カット線と外周線の最小の角度（°）、minAngleCut＝カット線どうしの最小の角度（°）。shareMax＝同じ形（三角形・四角形・五角形以上）が全ピースに占める割合の上限（0〜1・既定 1＝減点しない）。超えた分の2倍を、点数に足す。top＝返す上位の案の数。
 *  戻り値：{ lines, pieces, requested, made, areaMin, areaMax, cv, shapes: { tri, quad, other }, maxShare, score, candidates, top: [同じ形の案…（本数・点数の順）] }（外形が不適なときは error）。 */
export function randomCutLines(outline, opts = {}) {
  const n = Math.max(1, Math.min(300, Math.floor(opts.candidates) || 1)), seed = Math.max(1, Math.floor(opts.seed) || 1), top = Math.max(1, Math.min(8, Math.floor(opts.top) || 1)), limit = Number.isFinite(opts.shareMax) ? Math.min(1, Math.max(0, opts.shareMax)) : 1;
  const corners = q => { let c = 0; for (let i = 0; i < q.length; i++) { const a = q[(i + q.length - 1) % q.length], b = q[i], d = q[(i + 1) % q.length], cr = (b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x); if (Math.abs(cr) > 1e-6 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(d.x - b.x, d.y - b.y))) c++; } return c; };   /* まっすぐ並ぶだけの頂点は数えない */
  const stat = r => {
    const A = (r.pieces || []).map(q => Math.abs(rpArea(q))); if (!A.length) return { areaMin: 0, areaMax: 0, cv: 0, shapes: { tri: 0, quad: 0, other: 0 }, maxShare: 0, score: 0 };
    const mean = A.reduce((x, y) => x + y, 0) / A.length, sd = Math.sqrt(A.reduce((x, y) => x + (y - mean) ** 2, 0) / A.length), cv = mean > 0 ? sd / mean : 0;
    const shapes = { tri: 0, quad: 0, other: 0 }; for (const q of r.pieces) { const c = corners(q); if (c <= 3) shapes.tri++; else if (c === 4) shapes.quad++; else shapes.other++; }
    const maxShare = Math.max(shapes.tri, shapes.quad, shapes.other) / r.pieces.length;
    return { areaMin: Math.min(...A), areaMax: Math.max(...A), cv, shapes, maxShare, score: cv + 2 * Math.max(0, maxShare - limit) };
  };
  if (n === 1) { const r = randomCutLinesOnce(outline, opts), o = { ...r, ...stat(r), candidates: 1 }; return { ...o, top: r.error ? [] : [o] }; }
  const all = [];
  for (let j = 0; j < n; j++) {   // 候補の種＝種×1000＋番号（種を変えると、別の候補の組になる）
    const r = randomCutLinesOnce(outline, { ...opts, seed: seed * 1000 + j }); if (r.error) return { ...r, ...stat(r), candidates: n, top: [] };
    all.push({ ...r, ...stat(r), candidates: n, usedSeed: seed * 1000 + j });
  }
  all.sort((x, y) => y.made - x.made || x.score - y.score);
  const sig = r => r.lines.map(l => [l.a.x, l.a.y, l.b.x, l.b.y].map(v => v.toFixed(2)).join()).join('|'), seen = new Set(), list = [];
  for (const r of all) { const k = sig(r); if (seen.has(k)) continue; seen.add(k); list.push(r); if (list.length >= top) break; }
  return { ...all[0], top: list };
}
function randomCutLinesOnce(outline, { count = 6, minSide = 20, seed = 1, minAngle = 30, minAngleCut = minAngle, endSep = 8, tries = 500 } = {}) {
  if (!Array.isArray(outline) || outline.length < 3) return { error: 'badOutline', lines: [], pieces: [], requested: count, made: 0 };
  let base = outline.map(p => ({ x: p.x, y: p.y })); const concave = !isConvexPolygon(base);   /* へこみのある外形：下の「concave」の所だけ、確かめを足す。へこみのない外形は、今までと同じ */
  if (!(Math.abs(rpArea(base)) > 1e-6)) return { error: 'badOutline', lines: [], pieces: [], requested: count, made: 0 };
  if (rpArea(base) < 0) base.reverse();
  const flagsOf = new Map(), cornerFlags = q => { let f = flagsOf.get(q); if (!f) { f = rpCornerFlags(q); flagsOf.set(q, f); } return f; }, kClear = Math.max(0.25, 0.8 * Math.sin(Math.min(minAngle, minAngleCut) * Math.PI / 180));
  const basePoly = { type: 'polyline', closed: true, points: base }, rnd = seededRandom(seed), lines = [], ends = []; let pieces = [base];
  const want = Math.max(0, Math.min(60, Math.floor(count) || 0));
  for (let k = 0; k < want; k++) {
    let done = false;
    for (let attempt = 0; attempt < tries && !done; attempt++) {
      const areas = pieces.map(p => Math.abs(rpArea(p))), total = areas.reduce((x, y) => x + y, 0); if (!(total > 0)) break;
      let r = rnd() * total, pi = 0; while (pi < pieces.length - 1 && r > areas[pi]) { r -= areas[pi]; pi++; }
      const ps = pieces[pi], m = ps.length, lens = ps.map((p, i) => Math.hypot(ps[(i + 1) % m].x - p.x, ps[(i + 1) % m].y - p.y)), sumLen = lens.reduce((x, y) => x + y, 0);
      const pick = () => { let q = rnd() * sumLen, i = 0; while (i < m - 1 && q > lens[i]) { q -= lens[i]; i++; } return i; };
      let e1 = pick(), e2 = pick(); if (e1 === e2) continue; if (e1 > e2) [e1, e2] = [e2, e1];
      const u1 = 0.08 + 0.84 * rnd(), u2 = 0.08 + 0.84 * rnd(), lerp = (i, u) => ({ x: ps[i].x + (ps[(i + 1) % m].x - ps[i].x) * u, y: ps[i].y + (ps[(i + 1) % m].y - ps[i].y) * u });
      const P1 = lerp(e1, u1), P2 = lerp(e2, u2), cl = Math.hypot(P2.x - P1.x, P2.y - P1.y); if (cl < 1.5 * minSide) continue;
      const cf = cornerFlags(ps);   /* 端を置けないのは「角」の近くだけ（ゆるい曲線の途中の点は角ではない）。へこみのない外形でも同じにした：丸・だ円は、全部の点が頂点なので、どこにも端を置けず、1本も切れなかった（事業主 2026-12-10 決定A「丸やだ円の外形でも切れるようにする」）。四角のような角だけの形は、全部の頂点が角なので、今までと同じ */
      if ([P1, P2].some(P => ps.some((v, i) => cf[i] && Math.hypot(v.x - P.x, v.y - P.y) < endSep) || ends.some(v => Math.hypot(v.x - P.x, v.y - P.y) < endSep))) continue;
      const cu = { x: (P2.x - P1.x) / cl, y: (P2.y - P1.y) / cl }, ang = i => { const e = { x: (ps[(i + 1) % m].x - ps[i].x) / lens[i], y: (ps[(i + 1) % m].y - ps[i].y) / lens[i] }; return Math.acos(Math.min(1, Math.abs(cu.x * e.x + cu.y * e.y))) * 180 / Math.PI; };
      const onBase = i => distToShape(basePoly, { x: (ps[i].x + ps[(i + 1) % m].x) / 2, y: (ps[i].y + ps[(i + 1) % m].y) / 2 }) < 1e-6;   /* その辺が外周線か（そうでなければ、すでに切ったカット線） */
      if (ang(e1) < (onBase(e1) ? minAngle : minAngleCut) || ang(e2) < (onBase(e2) ? minAngle : minAngleCut)) continue;
      if (concave && (!rpChordInside(ps, e1, e2, P1, P2) || !rpChordClear(ps, P1, P2, minSide, kClear))) continue;
      const A = [P1, ...ps.slice(e1 + 1, e2 + 1), P2], B = [P2, ...ps.slice(e2 + 1), ...ps.slice(0, e1 + 1), P1];
      if (Math.abs(rpArea(A)) < minSide * minSide || Math.abs(rpArea(B)) < minSide * minSide) continue;
      if (concave ? !rpHasRoom(A, 0.3 * minSide) || !rpHasRoom(B, 0.3 * minSide) : convexMinWidth(A) < minSide || convexMinWidth(B) < minSide) continue;
      pieces = [...pieces.slice(0, pi), A, B, ...pieces.slice(pi + 1)]; lines.push({ a: P1, b: P2 }); ends.push(P1, P2); done = true;
    }
    if (!done) break;
  }
  return { lines, pieces, requested: want, made: lines.length };
}

/** 2本の線分（長さ L・単位ベクトル u）の交点。端は joinTol まで外れていてもよい。平行なら null。返り値：{ x, y, ti, tj }（それぞれの線に沿った位置）。 */
function rpIntersect(s1, s2, joinTol) {
  const d = s1.u.x * s2.u.y - s1.u.y * s2.u.x; if (Math.abs(d) < 1e-9) return null;
  const wx = s2.a.x - s1.a.x, wy = s2.a.y - s1.a.y, ti = (wx * s2.u.y - wy * s2.u.x) / d, tj = (wx * s1.u.y - wy * s1.u.x) / d;
  if (ti < -joinTol || ti > s1.L + joinTol || tj < -joinTol || tj > s2.L + joinTol) return null;
  const t = Math.max(0, Math.min(s1.L, ti)); return { x: s1.a.x + s1.u.x * t, y: s1.a.y + s1.u.y * t, ti, tj };
}
/**
 * 切り口の線（lines＝[{a,b}] の直線）の両側 offset mm に、縫い線（丸目のライン）を引き、穴の位置を決める。
 *  ・交点（交わり・T字・端どうし）では、そこに集まる線の縫い線どうしの交点に穴を置く（2本が直角なら、4つの穴が正方形になる）。通り抜ける線の反対側には、向かい合う穴を置く（縫い合わせで、穴が1対1に合う）。
 *  ・交点と交点の間は、穴の数を決めて等分する（間隔が pitch に近くなる数）。両側の間隔が pitch±tolPct％ に収まらない区間は、conflicts に残す（fix.delta＝その区間をあと何 mm 伸ばす（＋）／縮める（−）と、きっちり pitch で割り切れるか）。
 *  ・外形（outline）に届く端は、外周の縫い線（外形から rimD 内側）まで引く。そこの穴は外周の菱目に統合する（rimAnchors に渡す。seam の側には置かない）。existingHoles に、すでに近く（mergeDist 以内）に穴があれば、そこへ統合する（新しく置かない）。
 * 返り値：{ sides:[{ line, side, a, b, holes:[{ t, x, y, kind }] }], rimAnchors:[{ x, y, line, side }], conflicts:[…], junctions, merged }。kind＝corner（交点の穴）・pair（向かい合う穴）・mid（途中の穴）・free（自由な端）。
 */
export function seamStitchPlan(lines, outline, { offset = 2, pitch = 3.95, tolPct = 10, rimD = 2, mergeDist = null, joinTol = 0.3, existingHoles = [] } = {}) {
  const out = { sides: [], rimAnchors: [], conflicts: [], junctions: 0, merged: 0 };
  if (!Array.isArray(lines) || !lines.length || !(offset > 0) || !(pitch > 0)) return out;
  const merge = Number.isFinite(mergeDist) && mergeDist > 0 ? mergeDist : pitch, d = offset, tol = Math.max(0, tolPct) / 100;
  const segs = lines.map(l => { const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, L = Math.hypot(dx, dy); return L > 1e-6 ? { a: { x: l.a.x, y: l.a.y }, b: { x: l.b.x, y: l.b.y }, L, u: { x: dx / L, y: dy / L }, n: { x: -dy / L, y: dx / L } } : null; });
  const outPoly = Array.isArray(outline) && outline.length >= 3 ? { type: 'polyline', closed: true, points: outline } : null;
  const onOutline = p => outPoly ? distToShape(outPoly, p) <= joinTol + 0.05 : false;
  let rimPts = null; if (outPoly) { const r = rimLine(outline, rimD, 0); rimPts = r ? r.points : (offsetPolyline(outline, -rimD, true, { join: 'round', tolerance: 0.003 }) || null); }
  const rows = segs.map(() => []);   // 行：{ t1（＋側の位置）, t2（−側の位置）, kind }
  const endDone = segs.map(() => ({ A: false, B: false }));
  // ① 交点：集まる線を、点ごとにまとめる
  const pts = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) { if (!segs[i] || !segs[j]) continue; const X = rpIntersect(segs[i], segs[j], joinTol); if (X && !pts.some(q => Math.hypot(q.x - X.x, q.y - X.y) <= joinTol)) pts.push({ x: X.x, y: X.y }); }
  for (const P of pts) {
    if (onOutline(P)) continue;
    const rays = [];
    segs.forEach((s, i) => {
      if (!s) return; const t = (P.x - s.a.x) * s.u.x + (P.y - s.a.y) * s.u.y, dist = Math.abs((P.x - s.a.x) * s.n.x + (P.y - s.a.y) * s.n.y); if (dist > joinTol || t < -joinTol || t > s.L + joinTol) return;
      if (t < joinTol) endDone[i].A = true; if (t > s.L - joinTol) endDone[i].B = true;
      if (t < s.L - joinTol) rays.push({ i, sgn: 1, dir: s.u, ang: Math.atan2(s.u.y, s.u.x) });
      if (t > joinTol) rays.push({ i, sgn: -1, dir: { x: -s.u.x, y: -s.u.y }, ang: Math.atan2(-s.u.y, -s.u.x) });
    });
    if (rays.length < 2) continue; rays.sort((x, y) => x.ang - y.ang); out.junctions++;
    const E = new Map();   // 線 → { 1: [t…], -1: [t…] }
    const put = (i, side, t) => { if (!E.has(i)) E.set(i, { 1: [], '-1': [] }); E.get(i)[side].push(t); };
    for (let k = 0; k < rays.length; k++) {
      const a = rays[k], b = rays[(k + 1) % rays.length]; let gap = b.ang - a.ang; if (gap <= 0) gap += 2 * Math.PI; if (gap < 0.03 || gap > Math.PI - 0.03) continue;
      const na = { x: -a.dir.y, y: a.dir.x }, nb = { x: b.dir.y, y: -b.dir.x }, det = na.x * nb.y - na.y * nb.x; if (Math.abs(det) < 1e-6) continue;
      const X = { x: P.x + d * (nb.y - na.y) / det, y: P.y + d * (na.x - nb.x) / det };
      for (const [r, side] of [[a, a.sgn > 0 ? 1 : -1], [b, b.sgn > 0 ? -1 : 1]]) { const s = segs[r.i]; put(r.i, side, (X.x - s.a.x) * s.u.x + (X.y - s.a.y) * s.u.y); }
    }
    for (const [i, e] of E) {
      const p = e[1].sort((x, y) => x - y), m = e['-1'].sort((x, y) => x - y);
      if (!p.length) e[1] = m.slice(); else if (!m.length) e['-1'] = p.slice();
      const A1 = e[1], A2 = e['-1']; while (A1.length < A2.length) A1.push(A1.at(-1)); while (A2.length < A1.length) A2.push(A2.at(-1));
      for (let k = 0; k < A1.length; k++) rows[i].push({ t1: A1[k], t2: A2[k], kind: 'corner' });
    }
  }
  // ② 端：外形に届く端は外周の縫い線まで・自由な端はそのまま
  const rimPoly = rimPts && rimPts.length >= 3 ? rimPts : null;
  const toRim = (s, side, tEnd) => {
    if (!rimPoly) return tEnd;
    const o = { x: s.a.x + s.n.x * side * d, y: s.a.y + s.n.y * side * d }; let best = null;
    for (let q = 0; q < rimPoly.length; q++) {
      const p1 = rimPoly[q], p2 = rimPoly[(q + 1) % rimPoly.length], ex = p2.x - p1.x, ey = p2.y - p1.y, den = s.u.x * ey - s.u.y * ex; if (Math.abs(den) < 1e-9) continue;
      const wx = p1.x - o.x, wy = p1.y - o.y, t = (wx * ey - wy * ex) / den, v = (wx * s.u.y - wy * s.u.x) / den; if (v < -1e-6 || v > 1 + 1e-6) continue;
      if (!best || Math.abs(t - tEnd) < Math.abs(best - tEnd)) best = t;
    }
    return best === null || Math.abs(best - tEnd) > 4 * rimD + 12 ? tEnd : best;
  };
  segs.forEach((s, i) => {
    if (!s) return;
    for (const [end, tEnd, P] of [['A', 0, s.a], ['B', s.L, s.b]]) {
      if (endDone[i][end]) continue;
      if (onOutline(P)) rows[i].push({ t1: toRim(s, 1, tEnd), t2: toRim(s, -1, tEnd), kind: 'rim', end });
      else rows[i].push({ t1: tEnd, t2: tEnd, kind: 'free', end });
    }
  });
  // ③ 行を並べて、区間ごとに穴を決める
  const mergedHoles = Array.isArray(existingHoles) ? existingHoles : [];
  segs.forEach((s, i) => {
    if (!s || !rows[i].length) return;
    let R = rows[i].sort((x, y) => (x.t1 + x.t2) - (y.t1 + y.t2)); const R2 = [];
    for (const r of R) { const last = R2.at(-1); if (last && Math.abs(r.t1 - last.t1) < 0.3 && Math.abs(r.t2 - last.t2) < 0.3) { if (r.kind === 'rim') last.kind = 'rim'; continue; } R2.push({ ...r }); }
    R = R2; const side = { 1: { line: i, side: 1, holes: [] }, '-1': { line: i, side: -1, holes: [] } };
    const at = (sd, t, kind) => { const x = s.a.x + s.u.x * t + s.n.x * sd * d, y = s.a.y + s.n.y * sd * d + s.u.y * t; side[sd].holes.push({ t, x, y, kind }); };
    for (let k = 0; k < R.length; k++) {
      const r = R[k];
      if (r.kind === 'rim') { for (const sd of [1, -1]) { const t = sd === 1 ? r.t1 : r.t2, x = s.a.x + s.u.x * t + s.n.x * sd * d, y = s.a.y + s.u.y * t + s.n.y * sd * d, near = mergedHoles.some(h => Math.hypot(h.x - x, h.y - y) <= merge); if (near) out.merged++; else out.rimAnchors.push({ x, y, line: i, side: sd }); side[sd].holes.push({ t, x, y, kind: 'rim' }); } }
      else { at(1, r.t1, r.kind); at(-1, r.t2, r.kind); }
      if (k + 1 >= R.length) continue;
      const q = R[k + 1], dP = q.t1 - r.t1, dM = q.t2 - r.t2, avg = (dP + dM) / 2, tm = (r.t1 + r.t2 + q.t1 + q.t2) / 4, mid = { x: +(s.a.x + s.u.x * tm).toFixed(3), y: +(s.a.y + s.u.y * tm).toFixed(3) };   /* 区間の真ん中（切り口の線の上） */
      if (dP < 0.3 || dM < 0.3) { out.conflicts.push({ line: i, from: k, to: k + 1, ...mid, kind: 'tooClose', lenPlus: +dP.toFixed(3), lenMinus: +dM.toFixed(3), n: 1, fix: { delta: +(pitch - avg).toFixed(3) } }); continue; }
      /* 事業主 2026-11-12「交点から最初の丸目のみがルール対象外。それ以外は正方形」：両側で同じ位置（縫い線に垂直な行）に、pitch（＝縫い線の間隔）ぴったりで並べる。交点の角の穴から最初の穴までの間だけ、自由（両端に同じだけ余りを配る。ひし形の交点で片側が遠いときは、その側だけ等分して穴を足す）。 */
      const lo = Math.max(r.t1, r.t2), hi = Math.min(q.t1, q.t2), span = hi - lo, m = Math.round(span / pitch) - 1;
      if (m >= 1) {
        const e = (span - (m - 1) * pitch) / 2, cs = []; for (let j = 0; j < m; j++) cs.push(lo + e + j * pitch);
        for (const c of cs) { at(1, c, 'mid'); at(-1, c, 'mid'); }
        for (const [sd, t0, t1b] of [[1, r.t1, q.t1], [-1, r.t2, q.t2]]) for (const [from, to] of [[t0, cs[0]], [cs.at(-1), t1b]]) { const g = to - from, kk = Math.round(g / pitch); for (let j = 1; j < kk; j++) at(sd, from + g * j / kk, 'mid'); }
        continue;
      }
      /* 短い区間（正方形の行が1つも入らない）：これまでどおり等分。許容（±%）を超えるときは、合わない区間として出す */
      let n = Math.max(1, Math.round(avg / pitch)); const dev = mm => Math.abs(avg / mm - pitch); if (n > 1 && dev(n - 1) < dev(n)) n--; if (dev(n + 1) < dev(n)) n++;
      const pP = dP / n, pM = dM / n, bad = Math.abs(pP - pitch) > tol * pitch + 1e-9 || Math.abs(pM - pitch) > tol * pitch + 1e-9;
      for (let mm = 1; mm < n; mm++) { at(1, r.t1 + dP * mm / n, 'mid'); at(-1, r.t2 + dM * mm / n, 'mid'); }
      if (bad) out.conflicts.push({ line: i, from: k, to: k + 1, ...mid, kind: 'pitch', lenPlus: +dP.toFixed(3), lenMinus: +dM.toFixed(3), n, pitchPlus: +pP.toFixed(3), pitchMinus: +pM.toFixed(3), fix: { delta: +(n * pitch - avg).toFixed(3) } });
    }
    for (const sd of [1, -1]) { const h = side[sd].holes.sort((x, y) => x.t - y.t); if (!h.length) continue; out.sides.push({ line: i, side: sd, a: { x: h[0].x, y: h[0].y }, b: { x: h.at(-1).x, y: h.at(-1).y }, holes: h }); }
  });
  return out;
}

/* ───────── ランダム配色（事業主 2026-11-12「色のランダム配置機能（革の種類と色を選択し、類似色が隣り合わないように組み合わせる）」）─────────
 *  ピース（閉じた領域）を、使う色から選んで塗り分ける。隣り合うピースの色の距離（Lab の ΔE）をしきい値以上にし、そのうえで、使う色の枚数をそろえる。 */
const rcLin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** 色（#RRGGBB）を Lab にする（D65）。 */
export function hexToLab(hex) {
  const h = String(hex || '').replace('#', ''), v = h.length === 3 ? h.split('').map(c => c + c).join('') : h; if (!/^[0-9a-fA-F]{6}$/.test(v)) return [0, 0, 0];
  const r = rcLin(parseInt(v.slice(0, 2), 16)), g = rcLin(parseInt(v.slice(2, 4), 16)), b = rcLin(parseInt(v.slice(4, 6), 16));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883, f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
/** 2色の距離（Lab の ΔE76）。同じ色は 0。 */
export function colorDistance(hexA, hexB) { const a = hexToLab(hexA), b = hexToLab(hexB); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
/** 隣り合うピースの組。regions は { points } の配列。境目の長さ（mm）が minLen 以上の組だけ返す（角で触れるだけの組は入れない）。tol＝境目とみなす距離（mm・ラスタの粗さ以上）。 */
export function adjacentPieces(regions, { tol = 2.5, minLen = 3, step = 0.5 } = {}) {
  const polys = regions.map(r => ({ type: 'polyline', closed: true, points: r.points })), out = [];
  const samples = ps => { const pts = []; for (let i = 0; i < ps.length; i++) { const a = ps[i], b = ps[(i + 1) % ps.length], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / step)); for (let k = 0; k < n; k++) pts.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); } return pts; };
  const smp = regions.map(r => samples(r.points)), bb = regions.map(r => { const xs = r.points.map(q => q.x), ys = r.points.map(q => q.y); return { x0: Math.min(...xs) - tol, x1: Math.max(...xs) + tol, y0: Math.min(...ys) - tol, y1: Math.max(...ys) + tol }; });   /* 離れたピースは、先に除く（細かい多角形でも重くしない） */
  for (let i = 0; i < regions.length; i++) for (let j = i + 1; j < regions.length; j++) {
    if (bb[i].x1 < bb[j].x0 || bb[j].x1 < bb[i].x0 || bb[i].y1 < bb[j].y0 || bb[j].y1 < bb[i].y0) continue;
    let cnt = 0; for (const p of smp[i]) if (p.x >= bb[j].x0 && p.x <= bb[j].x1 && p.y >= bb[j].y0 && p.y <= bb[j].y1 && distToShape(polys[j], p) <= tol) cnt++;
    const len = cnt * step; if (len >= minLen) out.push({ a: i, b: j, len: +len.toFixed(2) });
  }
  return out;
}
/** ピース n 個を、palette（{ hex, name }）の色で塗り分ける。candidates 個の候補を作り、点数（隣の色が近すぎる不足分×10＋使う枚数のばらつき）が小さい順に top 個返す。
 *  戻り値：[{ colors（ピースごとの palette の番号）, viol（近すぎる不足分の合計）, minD（隣り合う色の最小の距離・隣が無ければ null）, bad（近すぎる隣 [{ a, b, d }]）, counts（色ごとの枚数）, bal, cost }]。同じ種・同じ設定なら同じ結果。 */
export function assignColors(n, edges, palette, { minDE = 20, seed = 1, candidates = 100, iters = 2500, top = 1 } = {}) {
  const k = palette.length; if (!(n > 0) || !(k > 0)) return [];
  const D = palette.map(p => palette.map(q => colorDistance(p.hex, q.hex))), adj = Array.from({ length: n }, () => []); for (const e of edges) { adj[e.a].push(e.b); adj[e.b].push(e.a); }
  const target = n / k, edgePen = (ci, cj) => ci === cj ? minDE + 50 : Math.max(0, minDE - D[ci][cj]);
  const evalAll = cols => { let viol = 0, minD = null; const bad = [], counts = new Array(k).fill(0); for (const c of cols) counts[c]++; for (const e of edges) { const d = cols[e.a] === cols[e.b] ? 0 : D[cols[e.a]][cols[e.b]]; if (minD === null || d < minD) minD = d; const pen = edgePen(cols[e.a], cols[e.b]); if (pen > 0) { viol += pen; bad.push({ a: e.a, b: e.b, d: +d.toFixed(1) }); } } const bal = counts.reduce((s, c) => s + (c - target) ** 2, 0); return { viol, minD, bad, counts, bal, cost: viol * 10 + bal }; };
  const out = [];
  for (let j = 0; j < Math.max(1, Math.min(500, Math.floor(candidates) || 1)); j++) {
    const rnd = seededRandom(Math.max(1, Math.floor(seed)) * 1000 + j), order = Array.from({ length: k }, (_, i) => i); for (let i = k - 1; i > 0; i--) { const q = Math.floor(rnd() * (i + 1)); [order[i], order[q]] = [order[q], order[i]]; }
    const cols = Array.from({ length: n }, (_, i) => order[i % k]); for (let i = n - 1; i > 0; i--) { const q = Math.floor(rnd() * (i + 1)); [cols[i], cols[q]] = [cols[q], cols[i]]; }
    let cur = evalAll(cols); const T0 = 6;
    for (let it = 0; it < iters && cur.cost > 0; it++) {
      const T = T0 * (1 - it / iters) + 0.01, i = Math.floor(rnd() * n); let move, undo;
      if (rnd() < 0.5) { const c = Math.floor(rnd() * k); if (c === cols[i]) continue; undo = [[i, cols[i]]]; cols[i] = c; }
      else { const q = Math.floor(rnd() * n); if (q === i || cols[q] === cols[i]) continue; undo = [[i, cols[i]], [q, cols[q]]]; [cols[i], cols[q]] = [cols[q], cols[i]]; }
      const nx = evalAll(cols); if (nx.cost <= cur.cost || rnd() < Math.exp((cur.cost - nx.cost) / T)) cur = nx; else for (const [idx, c] of undo.reverse()) cols[idx] = c;
    }
    out.push({ colors: cols.slice(), ...evalAll(cols) });
  }
  out.sort((x, y) => x.cost - y.cost);
  const sig = r => r.colors.join(','), seen = new Set(), list = []; for (const r of out) { const s = sig(r); if (seen.has(s)) continue; seen.add(s); list.push(r); if (list.length >= Math.max(1, Math.min(8, Math.floor(top) || 1))) break; }
  return list;
}

/* ───────── ピースを分けて保存（事業主 2026-11-12「各パッチをバラバラにして保存（SVG・レーザー加工用）できる機能が欲しい」）─────────
 *  外形を、青い直線（カット線）で厳密に分割して、ピースの多角形を作る。交わる線は、交点で区切って、1本ずつがピースの中を通るようにする。 */
const rsSegPt = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0, q = { x: a.x + dx * t, y: a.y + dy * t }; return { d: Math.hypot(p.x - q.x, p.y - q.y), t }; };
/** 多角形 pts（{x,y} の配列・点は書き換えない）を、端が縁の上にある線分 a-b で2つに分ける。分けられなければ null。 */
export function splitPolygonBySegment(pts, a, b, tol = 0.05) {
  const P = pts.map(q => ({ x: q.x, y: q.y })), place = p => {
    for (let i = 0; i < P.length; i++) if (Math.hypot(P[i].x - p.x, P[i].y - p.y) <= tol) return P[i];   /* すでにある頂点 */
    let best = null; for (let i = 0; i < P.length; i++) { const r = rsSegPt(p, P[i], P[(i + 1) % P.length]); if (r.d <= tol && (!best || r.d < best.d)) best = { d: r.d, i }; }
    if (!best) return null; const m = { x: p.x, y: p.y }; P.splice(best.i + 1, 0, m); return m;
  };
  const A = place(a), B = place(b); if (!A || !B || A === B) return null;
  const ia = P.indexOf(A), ib = P.indexOf(B), n = P.length, walk = (from, to) => { const out = []; for (let i = from; ; i = (i + 1) % n) { out.push({ x: P[i].x, y: P[i].y }); if (i === to) break; } return out; };
  const p1 = walk(ia, ib), p2 = walk(ib, ia); if (p1.length < 3 || p2.length < 3 || Math.abs(areaOf(p1)) < 0.01 || Math.abs(areaOf(p2)) < 0.01) return null;
  return [p1, p2];
}
/** 外形（outline・多角形）を、カット線（lines＝[{a,b}]）で分けて、ピースの多角形の配列を返す。{ pieces, unused（どのピースも分けなかった線の数） }。
 *  線は、線全体とピースの縁との交点から、ピースの中を通る部分（弦）だけで切る。線が線に当たる（T字）ときは、先に当たられるほうを切ってから、当たるほうを切る。 */
export function splitOutlineByLines(outline, lines, { tol = 0.05 } = {}) {
  let pieces = [outline.map(q => ({ x: q.x, y: q.y }))]; const used = lines.map(() => false), segHit = (p1, p2, p3, p4) => {
    const d1x = p2.x - p1.x, d1y = p2.y - p1.y, d2x = p4.x - p3.x, d2y = p4.y - p3.y, den = d1x * d2y - d1y * d2x; if (Math.abs(den) < 1e-9) return null;
    return { t: ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / den, u: ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / den };
  };
  const chordOf = (l, ps) => {   // ピース ps の中を通る、線 l の部分（弦）。無ければ null
    const L = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y); if (L < 1e-6) return null; const ts = [];
    for (let i = 0; i < ps.length; i++) { const p3 = ps[i], p4 = ps[(i + 1) % ps.length], e = Math.hypot(p4.x - p3.x, p4.y - p3.y); if (e < 1e-9) continue; const r = segHit(l.a, l.b, p3, p4); if (r && r.t > -tol / L && r.t < 1 + tol / L && r.u > -tol / e && r.u < 1 + tol / e) ts.push(Math.max(0, Math.min(1, r.t))); }
    ts.sort((x, y) => x - y); const u = []; for (const t of ts) if (!u.length || (t - u.at(-1)) * L > tol) u.push(t);
    for (let k = 0; k + 1 < u.length; k++) { const mid = { x: l.a.x + (l.b.x - l.a.x) * (u[k] + u[k + 1]) / 2, y: l.a.y + (l.b.y - l.a.y) * (u[k] + u[k + 1]) / 2 }; if (insidePolygon(mid, ps)) return { a: { x: l.a.x + (l.b.x - l.a.x) * u[k], y: l.a.y + (l.b.y - l.a.y) * u[k] }, b: { x: l.a.x + (l.b.x - l.a.x) * u[k + 1], y: l.a.y + (l.b.y - l.a.y) * u[k + 1] } }; }
    return null;
  };
  let progress = true;
  while (progress) {
    progress = false;
    for (let li = 0; li < lines.length; li++) for (let pi = 0; pi < pieces.length; pi++) {
      const ch = chordOf(lines[li], pieces[pi]); if (!ch) continue;
      const two = splitPolygonBySegment(pieces[pi], ch.a, ch.b, tol); if (!two) continue;
      pieces.splice(pi, 1, ...two); used[li] = true; progress = true; pi--;
    }
  }
  return { pieces, unused: used.filter(u => !u).length };
}
/** ピースの番号を置く点：中にあって、縁からいちばん遠い点（格子で探す）。r＝縁までの距離（mm）。 */
export function labelPoint(poly, grid = 24) {
  const xs = poly.map(q => q.x), ys = poly.map(q => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), shape = { type: 'polyline', closed: true, points: poly };
  let best = null; for (let i = 0; i <= grid; i++) for (let j = 0; j <= grid; j++) { const p = { x: x0 + (x1 - x0) * i / grid, y: y0 + (y1 - y0) * j / grid }; if (!insidePolygon(p, poly)) continue; const r = distToShape(shape, p); if (!best || r > best.r) best = { x: p.x, y: p.y, r }; }
  if (best) { for (let k = 0; k < 12; k++) { const step = Math.max(x1 - x0, y1 - y0) / grid / (k + 2); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = { x: best.x + dx * step, y: best.y + dy * step }; if (!insidePolygon(p, poly)) continue; const r = distToShape(shape, p); if (r > best.r) best = { x: p.x, y: p.y, r }; } } }   /* 格子の目より細かく、少し寄せる */
  return best || { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: 0 };
}
/** 番号を彫る線の文字（0〜9・線だけの字）。text を、中心 (cx, cy)・高さ h（mm）で、線の配列（[{x,y}…] の列）にする。文字は図形（線）なので、レーザーのソフトでも崩れない。 */
const RS_DIGITS = {
  0: [[[0.05, 0], [0.55, 0], [0.6, 0.05], [0.6, 0.95], [0.55, 1], [0.05, 1], [0, 0.95], [0, 0.05], [0.05, 0]]],
  1: [[[0.1, 0.2], [0.3, 0], [0.3, 1]]],
  2: [[[0, 0.1], [0.1, 0], [0.5, 0], [0.6, 0.1], [0.6, 0.4], [0, 1], [0.6, 1]]],
  3: [[[0, 0], [0.6, 0], [0.3, 0.45], [0.5, 0.45], [0.6, 0.55], [0.6, 0.9], [0.5, 1], [0.1, 1], [0, 0.9]]],
  4: [[[0.45, 1], [0.45, 0], [0, 0.65], [0.6, 0.65]]],
  5: [[[0.6, 0], [0, 0], [0, 0.45], [0.5, 0.45], [0.6, 0.55], [0.6, 0.9], [0.5, 1], [0.1, 1], [0, 0.9]]],
  6: [[[0.55, 0], [0.1, 0], [0, 0.1], [0, 0.9], [0.1, 1], [0.5, 1], [0.6, 0.9], [0.6, 0.6], [0.5, 0.5], [0, 0.5]]],
  7: [[[0, 0], [0.6, 0], [0.2, 1]]],
  8: [[[0.1, 0], [0.5, 0], [0.6, 0.1], [0.6, 0.4], [0.5, 0.5], [0.1, 0.5], [0, 0.4], [0, 0.1], [0.1, 0]], [[0.1, 0.5], [0.5, 0.5], [0.6, 0.6], [0.6, 0.9], [0.5, 1], [0.1, 1], [0, 0.9], [0, 0.6], [0.1, 0.5]]],
  9: [[[0.6, 0.5], [0.1, 0.5], [0, 0.4], [0, 0.1], [0.1, 0], [0.5, 0], [0.6, 0.1], [0.6, 0.9], [0.5, 1], [0.05, 1]]],
};
export function digitStrokes(text, cx, cy, h) {
  const s = String(text).replace(/[^0-9]/g, ''), w = 0.6 * h, gap = 0.25 * h, total = s.length * w + Math.max(0, s.length - 1) * gap, out = [];
  [...s].forEach((ch, i) => { const ox = cx - total / 2 + i * (w + gap), oy = cy - h / 2; for (const line of RS_DIGITS[ch]) out.push(line.map(([x, y]) => ({ x: +(ox + x * h).toFixed(3), y: +(oy + y * h).toFixed(3) }))); });
  return out;
}
/** ピースを、読む順（上から、同じ高さなら左から）に並べて、番号（1〜）・面積・番号の置き場所を付けて返す。 */
export function numberPieces(pieces) {
  const info = pieces.map(points => { const c = labelPoint(points), area = Math.abs(areaOf(points)); return { points, area, label: c, cy: points.reduce((a, q) => a + q.y, 0) / points.length, cx: points.reduce((a, q) => a + q.x, 0) / points.length }; });
  const band = Math.max(5, Math.sqrt(info.reduce((a, p) => a + p.area, 0) / Math.max(1, info.length)) / 2);   /* 同じ段とみなす高さ（ピース1枚の大きさの半分ほど） */
  info.sort((p, q) => { const bp = Math.round(p.cy / band), bq = Math.round(q.cy / band); return bp - bq || p.cx - q.cx; });
  return info.map((p, i) => ({ ...p, no: i + 1 }));
}
/** 矩形の4つの頂点を通り、辺が膨らむ（へこむ）形：ブラウン管の画面のような形（事業主 2026-11-13「矩形の４点を通る形状を作図する機能（辺の中心を内外にドラッグ…）」）。
 *  p = { x0, y0, x1, y1（矩形の左上と右下）, bx（左右の辺の膨らみ mm・外へ＋／内へ−）, by（上下の辺の膨らみ）, r（角の丸めの半径・0 で角はとがったまま頂点を通る） }。
 *  向かい合う辺は同じだけ膨らむ。膨らんだ辺は円弧（両端が矩形の頂点・真ん中が辺の中央から膨らみの分だけ外）、角は円弧どうしに接する半径 r の円弧でつなぐ。
 *  戻り値 { shapes: 上・右・下・左の辺と、その間の角（時計回り・線か円弧）, bx, by, r（実際に使った値：膨らみは辺の半分の 0.95 倍まで、半径は入る大きさまで） }。 */
export function cushionShapes(p) {
  const x0 = Math.min(p.x0, p.x1), x1 = Math.max(p.x0, p.x1), y0 = Math.min(p.y0, p.y1), y1 = Math.max(p.y0, p.y1), w = x1 - x0, h = y1 - y0;
  if (!(w > 1e-6 && h > 1e-6)) return null;
  const clampB = (b, half) => Math.max(-half * 0.95, Math.min(half * 0.95, Number.isFinite(b) ? b : 0));
  const by = clampB(p.by, w / 2), bx = clampB(p.bx, h / 2);
  const C = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const sides = [[C[0], C[1], { x: 0, y: -1 }, by], [C[1], C[2], { x: 1, y: 0 }, bx], [C[2], C[3], { x: 0, y: 1 }, by], [C[3], C[0], { x: -1, y: 0 }, bx]].map(([a, b, u, s]) => {
    const half = distance(a, b) / 2, mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apex = { x: mid.x + u.x * s, y: mid.y + u.y * s };
    if (Math.abs(s) < 1e-6) return { a, b, u, apex, line: true };
    const R = (half * half + s * s) / (2 * Math.abs(s)), sg = Math.sign(s), O = { x: apex.x - sg * R * u.x, y: apex.y - sg * R * u.y };
    return { a, b, u, apex, R, O, sg };
  });
  /** 辺を内側へ d だけずらした線（円弧は同心円）と、点 q をその辺へ戻した点。 */
  const offsetOf = (sd, d) => sd.line ? { line: true, p: { x: sd.a.x - sd.u.x * d, y: sd.a.y - sd.u.y * d }, v: { x: sd.b.x - sd.a.x, y: sd.b.y - sd.a.y } } : { O: sd.O, R: sd.R - sd.sg * d };
  const foot = (sd, q) => { if (sd.line) { const v = { x: sd.b.x - sd.a.x, y: sd.b.y - sd.a.y }, t = ((q.x - sd.a.x) * v.x + (q.y - sd.a.y) * v.y) / (v.x * v.x + v.y * v.y); return { x: sd.a.x + v.x * t, y: sd.a.y + v.y * t }; } const d = distance(q, sd.O); return { x: sd.O.x + (q.x - sd.O.x) / d * sd.R, y: sd.O.y + (q.y - sd.O.y) / d * sd.R }; };
  const meet = (A, B) => {   /* ずらした2本の交点の候補 */
    if (A.line && B.line) { const den = A.v.x * B.v.y - A.v.y * B.v.x; if (Math.abs(den) < 1e-12) return []; const t = ((B.p.x - A.p.x) * B.v.y - (B.p.y - A.p.y) * B.v.x) / den; return [{ x: A.p.x + A.v.x * t, y: A.p.y + A.v.y * t }]; }
    if (A.line || B.line) { const L = A.line ? A : B, K = A.line ? B : A; if (!(K.R > 0)) return []; const v = L.v, n = Math.hypot(v.x, v.y), e = { x: v.x / n, y: v.y / n }, t0 = (K.O.x - L.p.x) * e.x + (K.O.y - L.p.y) * e.y, f = { x: L.p.x + e.x * t0, y: L.p.y + e.y * t0 }, dd = distance(f, K.O); if (dd > K.R) return []; const q = Math.sqrt(K.R * K.R - dd * dd); return [{ x: f.x + e.x * q, y: f.y + e.y * q }, { x: f.x - e.x * q, y: f.y - e.y * q }]; }
    if (!(A.R > 0 && B.R > 0)) return []; const d = distance(A.O, B.O); if (d < 1e-12 || d > A.R + B.R || d < Math.abs(A.R - B.R)) return [];
    const a = (A.R * A.R - B.R * B.R + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, A.R * A.R - a * a)), m = { x: A.O.x + (B.O.x - A.O.x) * a / d, y: A.O.y + (B.O.y - A.O.y) * a / d }, n = { x: -(B.O.y - A.O.y) / d, y: (B.O.x - A.O.x) / d };
    return [{ x: m.x + n.x * hh, y: m.y + n.y * hh }, { x: m.x - n.x * hh, y: m.y - n.y * hh }];
  };
  /** 辺の上の点の位置（始点 0 → 終点 1）。円弧は、始点からの角度の割合。 */
  const along = (sd, q) => { if (sd.line) { const v = { x: sd.b.x - sd.a.x, y: sd.b.y - sd.a.y }; return ((q.x - sd.a.x) * v.x + (q.y - sd.a.y) * v.y) / (v.x * v.x + v.y * v.y); } const ang = z => Math.atan2(z.y - sd.O.y, z.x - sd.O.x), full = angDiff(ang(sd.a), ang(sd.b)); return angDiff(ang(sd.a), ang(q)) / full; };
  const angDiff = (from, to) => { let d = to - from; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const corners = r => {   /* 角 k（辺 k−1 の終わりと辺 k の始まり）の丸め：中心と、2つの接点。入らなければ null */
    const out = [];
    for (let k = 0; k < 4; k++) {
      const A = sides[(k + 3) % 4], B = sides[k], P = C[k];
      if (r <= 1e-9) { out.push({ c: null, tin: P, tout: P }); continue; }
      const cand = meet(offsetOf(A, r), offsetOf(B, r)).sort((m, n) => distance(m, P) - distance(n, P))[0]; if (!cand) return null;
      out.push({ c: cand, tin: foot(A, cand), tout: foot(B, cand) });
    }
    for (let k = 0; k < 4; k++) { const sd = sides[k], s0 = along(sd, out[k].tout), s1 = along(sd, out[(k + 1) % 4].tin); if (!(s0 >= -1e-9 && s1 <= 1 + 1e-9 && s1 - s0 > 0.02)) return null; }   /* 辺は、少なくとも 2% は残す（丸めで辺が消えると、長さ0の円弧ができる） */
    return out;
  };
  let r = Math.max(0, Number.isFinite(p.r) ? p.r : 0), cs = corners(r);
  if (!cs) { let lo = 0, hi = r; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (corners(mid)) lo = mid; else hi = mid; } r = Math.floor(lo * 1000) / 1000; cs = corners(r); }
  const deg = (O, q) => Math.atan2(q.y - O.y, q.x - O.x) * 180 / Math.PI, nrm = a => ((a % 360) + 360) % 360;
  /** 中心 O・半径 R で、点 from から to まで、点 via を通る（via が無ければ短いほうの）円弧。 */
  const arcThrough = (O, R, from, to, via) => {
    const a0 = nrm(deg(O, from)), a1 = nrm(deg(O, to)), fwd = nrm(a1 - a0);
    const ok = via ? nrm(deg(O, via) - a0) <= fwd : fwd <= 180;
    return ok ? { type: 'arc', cx: O.x, cy: O.y, r: R, startDeg: a0, endDeg: a0 + fwd } : { type: 'arc', cx: O.x, cy: O.y, r: R, startDeg: a1, endDeg: a1 + nrm(a0 - a1) };
  };
  const shapes = [];
  for (let k = 0; k < 4; k++) {
    const sd = sides[k], from = cs[k].tout, to = cs[(k + 1) % 4].tin;
    shapes.push(sd.line ? { type: 'line', x1: from.x, y1: from.y, x2: to.x, y2: to.y } : arcThrough(sd.O, sd.R, from, to, sd.apex));
    const nx = cs[(k + 1) % 4]; if (nx.c) shapes.push(arcThrough(nx.c, r, nx.tin, nx.tout, null));
  }
  return { shapes, bx, by, r };
}

/** イントレチャート（編み込み）の切り込みの幅（mm）：道具の幅は 7mm と 9mm（事業主 2026-12-08「切り込みの幅は7mmと9mmがあるはず」）に、8mm・10mm を足した（事業主 2026-12-11「8mmと10mmもあるらしいので追加して」）。 */
export const INTRE_WIDTHS = [7, 8, 9, 10];
/** イントレチャート（編み込み）の切り込みを、枠（閉じた多角形）の中だけに並べる（事業主 2026-12-08「N's CAD にイントレチャート機能を実装する」）。
 *  並びは、事業主の実データ（練習用 9mm・Micro5 の市松模様の表紙）と同じ：
 *  ・切り込みは「コの字」（幅 width・足 leg）。横は width＋gap ごと、段は rowPitch ごと（空なら width＋gap＝正方形の市松）。
 *  ・足の向きは、横にも段にも互い違い。足が向き合う上下の2本が1組で、その間を革ひもがくぐる。
 *  ・pairOnly：組の相手が枠に入らない切り込みは作らない（実作の表紙は、いちばん上と下の段が1つおき）。
 *  ・angleDeg：並び全体を、枠の真ん中を軸に回す（0＝横向き。45 で斜めの編み込み）。
 *  ・margin：枠の線から、これより近い所には作らない（縫い穴・コバの分）。枠の外には、1本も作らない。
 *    数字1つなら四方とも同じ。{ top, bottom, left, right } なら、図面の上・下・左・右で別々（事業主 2026-12-11「縁からの空きは上下左右でそれぞれ設定できるようにしてほしい」）。
 *    枠の辺ごとに、外向きの向き（上・下・左・右のいちばん近いもの）で、その辺に使う空きを決める。角度を付けても、上下左右は図面の向き。並びの真ん中は、空きを除いた範囲の真ん中に寄せる。
 *  戻り値 { slits: [{ points: 4点, row, col, down }], rows, cols }。down は足が次の段のほうを向く切り込み。作れないときは slits が空。 */
export function intrecciatoSlits(points, { width = 9, gap = 1, rowPitch = null, leg = 1, margin = 6, angleDeg = 0, pairOnly = true, maxSlits = 20000 } = {}) {
  const none = { slits: [], rows: 0, cols: 0 };
  const mg = margin && typeof margin === 'object' ? margin : { top: margin, bottom: margin, left: margin, right: margin }, mT = mg.top, mB = mg.bottom, mL = mg.left, mR = mg.right;
  if (!Array.isArray(points) || points.length < 3 || ![width, gap, leg, mT, mB, mL, mR, angleDeg].every(Number.isFinite) || !(width > 0) || gap < 0 || leg < 0 || Math.min(mT, mB, mL, mR) < 0) return none;
  const pitch = width + gap, rp = Number.isFinite(rowPitch) && rowPitch > 0 ? rowPitch : pitch; if (!(rp > leg)) return none;
  const xs = points.map(p => p.x), ys = points.map(p => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const th = angleDeg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
  const toLocal = p => ({ x: cx + (p.x - cx) * cos + (p.y - cy) * sin, y: cy - (p.x - cx) * sin + (p.y - cy) * cos });
  const toWorld = p => ({ x: Math.round((cx + (p.x - cx) * cos - (p.y - cy) * sin) * 1000) / 1000, y: Math.round((cy + (p.x - cx) * sin + (p.y - cy) * cos) * 1000) / 1000 });
  const local = points.map(toLocal), lx = local.map(p => p.x), ly = local.map(p => p.y);
  /* 空きを除いた範囲：並びの向き（angleDeg を 90 度刻みに丸めた向き）で、横・縦から引く空きを選ぶ。真ん中は、図面の上下左右の空きの差の半分だけずらす */
  const turned = ((Math.round(angleDeg / 90) % 2) + 2) % 2 === 1, sx = (mL - mR) / 2, sy = (mT - mB) / 2;
  const W = Math.max(...lx) - Math.min(...lx) - (turned ? mT + mB : mL + mR), H = Math.max(...ly) - Math.min(...ly) - (turned ? mL + mR : mT + mB);
  const mx = (Math.min(...lx) + Math.max(...lx)) / 2 + sx * cos + sy * sin, my = (Math.min(...ly) + Math.max(...ly)) / 2 - sx * sin + sy * cos;
  const cols = Math.floor((W + gap + 1e-9) / pitch), rows = Math.floor((H - leg + 1e-9) / rp) + 1;
  if (!(cols >= 1) || !(H >= leg) || !(rows >= 1) || cols * rows > maxSlits) return none;
  const x0 = mx - (cols * pitch - gap) / 2, y0 = my - ((rows - 1) * rp + leg) / 2;
  /* 辺ごとの空き：図面の座標で、辺の外向き（辺の真ん中から少し出た点が枠の外になる向き）が、上・下・左・右のどれにいちばん近いか */
  const edgeM = points.map((a, i) => {
    if (mT === mB && mB === mL && mL === mR) return mT;
    const b = points[(i + 1) % points.length], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy); if (!(l > 0)) return Math.min(mT, mB, mL, mR);
    let nx = dy / l, ny = -dx / l; if (insidePolygon({ x: (a.x + b.x) / 2 + nx * 0.01, y: (a.y + b.y) / 2 + ny * 0.01 }, points)) { nx = -nx; ny = -ny; }
    return Math.abs(nx) >= Math.abs(ny) ? (nx > 0 ? mR : mL) : (ny > 0 ? mB : mT);
  });
  const fits = p => { if (!insidePolygon(p, local)) return false; for (let i = 0; i < local.length; i++) { const a = local[i], b = local[(i + 1) % local.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, u = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0; if (Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy) < edgeM[i] - 1e-6) return false; } return true; };
  /* 枠に入るか（足の先・角・横棒の途中を確かめる）は、足の向きによらない：コの字の外側の四角が同じため */
  const ok = []; for (let r = 0; r < rows; r++) { ok.push([]); for (let c = 0; c < cols; c++) { const x = x0 + c * pitch, y = y0 + r * rp, n = Math.max(2, Math.ceil(width / 2)); let good = true; for (let i = 0; i <= n && good; i++) good = fits({ x: x + width * i / n, y }) && fits({ x: x + width * i / n, y: y + leg }); ok[r].push(good); } }
  const build = parity => {
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!ok[r][c]) continue; const down = (r + c + parity) % 2 === 0;
      if (pairOnly && !(down ? r + 1 < rows && ok[r + 1][c] : r > 0 && ok[r - 1][c])) continue;
      const x = x0 + c * pitch, y = y0 + r * rp, a = down ? y + leg : y, b = down ? y : y + leg;
      out.push({ row: r, col: c, down, points: [{ x, y: a }, { x, y: b }, { x: x + width, y: b }, { x: x + width, y: a }].map(toWorld) });
    }
    return out;
  };
  const s0 = build(0), s1 = pairOnly ? build(1) : null;   /* 互い違いの始まり方は2通り：切り込みが多く残るほうにする（同じなら、練習データと同じ始まり方） */
  return { slits: s1 && s1.length > s0.length ? s1 : s0, rows, cols };
}
