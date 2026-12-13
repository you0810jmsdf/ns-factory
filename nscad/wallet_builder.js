// 財布の型紙づくり（2026-12-13 事業主「このリールの内容をできるようにしたい」→「B：立体の開閉まで一度に作る」）。
// ひな形（二つ折り・長財布・三つ折り）と、面ごとの部品（カード段・ホックの小銭入れ・ファスナーの小銭入れ・なし）から、
// 組み立てて開いた姿・型紙（縫い穴入り）・立体の開け閉めを計算する。純粋関数のみ（DOM なし）。
// 座標：組み立てて開いた姿を内側から見た向き（mm・x 右・y 下）。原点は表革（外装）の本体の左上。立体の z は内側の面（手前）が正。
// 縫い穴は、組み立てた姿の縫い線の上で一度だけ計算し、その線が通る部品へ同じ位置で配る（重ねて縫う部品どうしで、穴が必ずそろう）。
import { pathNode, flattenShape, pointAtLength, arcLength, equalDivide, cornerHoles, newDoc, defaultTools, resolvePath, projectOnPath, distance } from './geometry.js';
import { routeBreaks } from './design.js';
import { panelFaces, rotationAbout, multiply, identity, v3, splitPolygon, pointInPolygon } from './sim3d.js';
import { ZIPPER_STD_CM } from './zipper.js';

/** カード（ISO の ID-1）とお札の大きさ（mm）。日本円は新旧とも 160×76、米ドルは 156×66。 */
export const WB_CARD = { w: 85.6, h: 54, t: 0.76 };
export const WB_BILLS = { jpy: { w: 160, h: 76 }, usd: { w: 156, h: 66 } };
export const WB_KINDS = ['bifold', 'long', 'trifold'];
export const WB_MODULES = ['cards', 'coinSnap', 'coinZip', 'plain'];
export const WB_MOUTHS = ['straight', 'curve', 'v'];
export const WB_FLAPS = ['round', 'square', 'point'];
/** ひな形：形（kind）・面ごとの部品（modules：二つ折りは左→右、三つ折りは左→真ん中→右、長財布は上→下）・留め具（closure）。 */
export const WB_TEMPLATES = [
  { id: 'bi-cards', kind: 'bifold', modules: ['cards', 'cards'] },
  { id: 'bi-snap', kind: 'bifold', modules: ['cards', 'coinSnap'] },
  { id: 'bi-zip', kind: 'bifold', modules: ['cards', 'coinZip'] },
  { id: 'bi-tab', kind: 'bifold', modules: ['cards', 'cards'], closure: 'tab' },
  { id: 'bi-slim', kind: 'bifold', modules: ['cards', 'plain'], cards: 2 },
  { id: 'long-cards', kind: 'long', modules: ['cards', 'plain'] },
  { id: 'long-zip', kind: 'long', modules: ['cards', 'coinZip'] },
  { id: 'long-snap', kind: 'long', modules: ['cards', 'coinSnap'] },
  { id: 'long-flap', kind: 'long', modules: ['cards', 'plain'], closure: 'tab' },
  { id: 'tri-zip', kind: 'trifold', modules: ['cards', 'plain', 'coinZip'] },
  { id: 'tri-snap', kind: 'trifold', modules: ['cards', 'plain', 'coinSnap'] },
  { id: 'tri-cards', kind: 'trifold', modules: ['cards', 'cards', 'cards'] },
  { id: 'tri-tab', kind: 'trifold', modules: ['cards', 'plain', 'coinSnap'], closure: 'tab' },
];
const CARD_DEPTH = 40;   /* カードがポケットに入る深さ（口から底の縫い線まで）。カードの残り 14mm が口から出る */
const r1 = v => Math.round(v * 10) / 10, ceilHalf = v => Math.ceil(v * 2) / 2, clamp = (v, lo, hi, d) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d;

/** ひな形の初めの設定。 */
export function walletDefaults(id = 'bi-cards') {
  const tp = WB_TEMPLATES.find(x => x.id === id) || WB_TEMPLATES[0];
  return { template: tp.id, kind: tp.kind, modules: [...tp.modules], closure: tp.closure || 'none', bill: 'jpy', cards: tp.cards ?? 3, step: 14, mouth: 'straight', flap: 'round', radius: 5, thickness: 1.2, margin: 3, pitch: 4, toolId: null, sew: {} };
}
/** 設定を整える（欠けた値は初めの値・範囲外は範囲内へ・面の数は形に合わせる）。 */
export function normalizeWallet(o = {}) {
  const base = walletDefaults(o.template), op = { ...base, ...o };
  if (!WB_KINDS.includes(op.kind)) op.kind = base.kind;
  const n = op.kind === 'trifold' ? 3 : 2, fallback = base.kind === op.kind ? base.modules : (op.kind === 'trifold' ? ['cards', 'plain', 'coinZip'] : ['cards', 'cards']);
  op.modules = Array.from({ length: n }, (_, i) => WB_MODULES.includes(o.modules?.[i]) ? o.modules[i] : fallback[i]);
  op.closure = op.closure === 'tab' ? 'tab' : 'none';
  op.bill = WB_BILLS[op.bill] ? op.bill : 'jpy';
  op.mouth = WB_MOUTHS.includes(op.mouth) ? op.mouth : 'straight';
  op.flap = WB_FLAPS.includes(op.flap) ? op.flap : 'round';
  op.cards = Math.round(clamp(op.cards, 1, 6, 3));
  op.step = clamp(op.step, 8, 24, 14); op.radius = clamp(op.radius, 0, 20, 5); op.thickness = clamp(op.thickness, 0.6, 3, 1.2); op.margin = clamp(op.margin, 2, 8, 3); op.pitch = clamp(op.pitch, 2, 8, 4);
  op.sew = op.sew && typeof op.sew === 'object' ? Object.fromEntries(Object.entries(op.sew).filter(([, v]) => typeof v === 'boolean')) : {};
  return op;
}

/** 角を丸めた多角形・折れ線の path。pts：[{x, y, r（その角の丸み）}]。inH/outH を持つ点は、そのハンドルの滑らかな節点にする。 */
export function roundedPath(pts, closed = true) {
  const n = pts.length, nodes = [];
  const push = nd => { const last = nodes.at(-1); if (last && Math.hypot(last.x - nd.x, last.y - nd.y) < 1e-4) { last.outX = nd.outX; last.outY = nd.outY; last.smooth = false; return; } nodes.push(nd); };
  for (let i = 0; i < n; i++) {
    const P = pts[i], r = P.r || 0;
    if (P.inH || P.outH) { push(pathNode(P.x, P.y, P.inH || null, P.outH || null, true)); continue; }
    if ((!closed && (i === 0 || i === n - 1)) || r <= 0) { push(pathNode(P.x, P.y)); continue; }
    const A = pts[(i - 1 + n) % n], B = pts[(i + 1) % n], la = distance(A, P), lb = distance(B, P);
    if (la < 1e-9 || lb < 1e-9) { push(pathNode(P.x, P.y)); continue; }
    const u = { x: (A.x - P.x) / la, y: (A.y - P.y) / la }, v = { x: (B.x - P.x) / lb, y: (B.y - P.y) / lb }, th = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)));
    if (th < 1e-6 || Math.PI - th < 1e-6) { push(pathNode(P.x, P.y)); continue; }
    const shareA = (A.r > 0 || A.inH || A.outH) && (closed || i - 1 > 0) ? 0.5 : 1, shareB = (B.r > 0 || B.inH || B.outH) && (closed || i + 1 < n - 1) ? 0.5 : 1;
    const d = Math.max(0, Math.min(r / Math.tan(th / 2), la * shareA - 1e-6, lb * shareB - 1e-6)), re = d * Math.tan(th / 2), k = 4 / 3 * Math.tan((Math.PI - th) / 4) * re;
    if (d < 1e-6) { push(pathNode(P.x, P.y)); continue; }
    const S = { x: P.x + u.x * d, y: P.y + u.y * d }, E = { x: P.x + v.x * d, y: P.y + v.y * d };
    push(pathNode(S.x, S.y, null, { x: S.x - u.x * k, y: S.y - u.y * k }, false));
    push(pathNode(E.x, E.y, { x: E.x - v.x * k, y: E.y - v.y * k }, null, false));
  }
  if (closed && nodes.length > 1) { const a = nodes[0], z = nodes.at(-1); if (Math.hypot(a.x - z.x, a.y - z.y) < 1e-4) { a.inX = z.inX; a.inY = z.inY; nodes.pop(); } }
  return { type: 'path', closed, nodes };
}
const line = (x1, y1, x2, y2) => ({ type: 'line', x1, y1, x2, y2 });
/** 部品の縁の内側 m の縫い線（四角の辺ごとに縫う・縫わない）。続いている辺は1本の線（角は丸み rs で回る）。 */
function insetRuns(x0, y0, x1, y1, rs, on) {
  const order = ['T', 'R', 'B', 'L'], c = { TL: { x: x0, y: y0 }, TR: { x: x1, y: y0 }, BR: { x: x1, y: y1 }, BL: { x: x0, y: y1 } }, ends = { T: ['TL', 'TR'], R: ['TR', 'BR'], B: ['BR', 'BL'], L: ['BL', 'TL'] };
  if (order.every(e => on[e])) return [{ shape: roundedPath(['TL', 'TR', 'BR', 'BL'].map(k => ({ ...c[k], r: rs }))), edges: order }];
  const runs = [];
  for (let i = 0; i < 4; i++) {
    if (!on[order[i]] || on[order[(i + 3) % 4]]) continue;
    const edges = []; for (let k = 0; k < 4 && on[order[(i + k) % 4]]; k++) edges.push(order[(i + k) % 4]);
    const pts = [{ ...c[ends[edges[0]][0]], r: 0 }, ...edges.map(e => ({ ...c[ends[e][1]], r: rs }))]; pts.at(-1).r = 0;
    const toward = (p, q, d) => { const L = distance(p, q) || 1; return { ...p, x: p.x + (q.x - p.x) / L * d, y: p.y + (q.y - p.y) / L * d }; };
    if (rs > 0) { pts[0] = toward(pts[0], pts[1], rs); pts[pts.length - 1] = toward(pts.at(-1), pts.at(-2), rs); }
    runs.push({ shape: roundedPath(pts, false), edges });
  }
  return runs;
}
/** 縫い線の上の穴（autodesign の buildDoc と同じ置き方：角で区切って区間ごとに等分・角には穴を1つ）。angleDeg は線の向き＋菱目の角度。 */
export function holesAlong(shape, pitch, toolAngle = 0) {
  const route = resolvePath({ shapes: [{ id: 'q', ...shape }] }, { shapeIds: ['q'], reversed: false }); if (!route) return [];
  const len = arcLength(route), closed = !!(shape.closed || route.closed); if (!(len > 1e-6)) return [];
  const segEdges = [0, ...routeBreaks(route).filter(b => b > 1e-6 && b < len - 1e-6), len], positions = [];
  for (let i = 0; i + 1 < segEdges.length; i++) for (const s0 of equalDivide(segEdges[i + 1] - segEdges[i], pitch, 0)) { const s = segEdges[i] + s0; if (!positions.some(p => Math.abs(p - s) < 1e-6)) positions.push(s); }
  const corners = cornerHoles(route, 'place');
  return positions.filter(s => !(closed && Math.abs(s - len) < 1e-6)).map(s => { const q = corners.find(c => Math.abs(c.s - s) < 1e-6) || pointAtLength(route, s); return { x: q.x, y: q.y, s, angleDeg: q.angleDeg + toolAngle }; });
}
const polyOf = (shape, tol = 0.05) => { const p = flattenShape(shape, tol); return p.length > 1 && Math.hypot(p[0].x - p.at(-1).x, p[0].y - p.at(-1).y) < 1e-9 ? p.slice(0, -1) : p; };
/** 端（辺の上）の点も内側とみなす点の内外判定（縫い穴は縁から m 内側なので、境目の点はほぼ出ない）。 */
const inside = (p, poly) => pointInPolygon(p, poly);
/** 先端の形（蓋・ベロ）：根元から u 方向へ長さ len、幅 w。戻り値は根元の左→先端→根元の右の点列（u, v＝幅方向・左が負）。 */
function tipLocal(shape, len, w, { root = 2, rr = 4, pd = null } = {}) {
  if (shape === 'square') return [{ u: 0, v: -w / 2, r: root }, { u: len, v: -w / 2, r: rr }, { u: len, v: w / 2, r: rr }, { u: 0, v: w / 2, r: root }];
  if (shape === 'point') { const d = pd ?? Math.min(w / 2, len * 0.45); return [{ u: 0, v: -w / 2, r: root }, { u: len - d, v: -w / 2, r: 2 }, { u: len, v: 0, r: 3 }, { u: len - d, v: w / 2, r: 2 }, { u: 0, v: w / 2, r: root }]; }
  return [{ u: 0, v: -w / 2, r: root }, { u: len, v: -w / 2, r: w / 2 }, { u: len, v: w / 2, r: w / 2 }, { u: 0, v: w / 2, r: root }];
}

/** 設定から組み立ての計画を作る：大きさ・面・背・部品（輪郭・切り抜き）・縫い線と穴・金具・折り（立体の蝶番）。 */
export function walletPlan(input, { tools = null } = {}) {
  const op = normalizeWallet(input), T = op.thickness, m = op.margin, R = op.radius, bill = WB_BILLS[op.bill], rows = op.cards, step = op.step, vert = op.kind === 'long', nP = op.modules.length;
  const diamonds = (tools || defaultTools()).filter(t => t.kind === 'diamond'), tool = diamonds.find(t => t.id === op.toolId) || diamonds.find(t => Math.abs(t.pitch - op.pitch) < 1e-9) || diamonds[0] || { id: 'diamond-4-2', angleDeg: 45, pitch: 4 };
  const pitch = op.pitch, warnings = [];
  // 面の大きさ：カード（幅 85.6）とお札（二つ折りは半分の長さ・長財布は長いまま）が入る幅、お札とカード段が入る高さ
  const pw = vert ? r1(Math.max(bill.w + 2 * m + 12, 2 * (WB_CARD.w + 4) + 2 * m + 4)) : r1(Math.max(WB_CARD.w + 2 * m + 6, bill.w / 2 + 2 * m + 10));
  const cardNeed = m + CARD_DEPTH + (rows - 1) * step + (WB_CARD.h - CARD_DEPTH) + 4;
  const ph = r1(Math.max(bill.h + 2 * m + 12, op.modules.includes('cards') ? cardNeed : 0, op.modules.some(x => x === 'coinSnap' || x === 'coinZip') ? 72 : 0));
  // 中身の厚み（面ごと）→ 背の幅：先に閉じる面の中身どうしが、ぶつからずに重なる幅
  const stackOf = mod => T + 2 + (mod === 'cards' ? rows * (T + WB_CARD.t) : mod === 'coinSnap' ? 2 * T + 7 : mod === 'coinZip' ? T + 6 : 0);
  const hs = op.modules.map(stackOf);
  const spines = op.kind === 'trifold' ? (() => { const sL = ceilHalf(hs[0] + hs[1] + 1); return [sL, ceilHalf(sL + T + hs[2] + 1)]; })() : [ceilHalf(hs[0] + hs[1] + 1)];
  const along = vert ? ph : pw, panels = [], spineRects = []; let a = 0;   /* 面を並べる向きの長さ（長財布は縦に並ぶので高さ） */
  for (let i = 0; i < nP; i++) {
    panels.push(vert ? { i, x: 0, y: a, w: pw, h: ph, module: op.modules[i] } : { i, x: a, y: 0, w: pw, h: ph, module: op.modules[i] }); a = r1(a + along);
    if (i < nP - 1) { const s = spines[i]; spineRects.push(vert ? { x: 0, y: a, w: pw, h: s } : { x: a, y: 0, w: s, h: ph }); a = r1(a + s); }
  }
  const W = vert ? pw : a, H = vert ? a : ph;
  const root = op.kind === 'bifold' ? 0 : 1, last = op.kind === 'bifold' ? 1 : op.kind === 'trifold' ? 2 : 0, Ht = ceilHalf(spines.at(-1) + T + 0.5);
  const isBodyCorner = (x, y) => (Math.abs(x) < 1e-6 || Math.abs(x - W) < 1e-6) && (Math.abs(y) < 1e-6 || Math.abs(y - H) < 1e-6);
  const rectPts = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x, y, r: isBodyCorner(x, y) ? R : 0 }));
  const parts = [], seams = [], hardware = [], notes = [];
  const sewOn = (key, dflt = true) => typeof op.sew[key] === 'boolean' ? op.sew[key] : dflt;
  // 表革（外装）：本体の四角＋留め具のベロ
  let tab = null, outerPts = rectPts(0, 0, W, H);
  if (op.closure === 'tab') {
    const tw = vert ? r1(Math.min(pw - 40, 120)) : 26, tl = r1(Ht + (vert ? 34 : 30)), pd = op.flap === 'point' ? Math.min(tw / 2, Math.max(4, tl - Ht - 14)) : null;
    const loc = tipLocal(op.flap, tl, tw, { root: 2, rr: Math.min(R || 2, tw / 2 - 0.5), pd });
    const map = vert ? p => ({ x: pw / 2 + p.v, y: -p.u, r: p.r }) : p => ({ x: W + p.u, y: ph / 2 + p.v, r: p.r });
    const tabPts = loc.map(map), uSnap = tl - (op.flap === 'point' ? pd * 0.5 + 6 : 10), snapTab = map({ u: uSnap, v: 0 });
    outerPts = vert ? [outerPts[0], ...tabPts, outerPts[1], outerPts[2], outerPts[3]] : [outerPts[0], outerPts[1], ...tabPts, outerPts[2], outerPts[3]];
    const back = uSnap - Ht, snapRoot = op.kind === 'bifold' ? { x: back, y: ph / 2 } : op.kind === 'trifold' ? { x: panels[1].x + back, y: ph / 2 } : { x: pw / 2, y: H - back };
    tab = { tw, tl, Ht, dir: vert ? 'up' : 'right', snapTab, snapRoot };
    hardware.push({ kind: 'snap', role: 'cap', x: snapTab.x, y: snapTab.y, parts: ['outer'] }, { kind: 'snap', role: 'stud', x: snapRoot.x, y: snapRoot.y, parts: ['outer'] });
  }
  parts.push({ id: 'outer', role: 'outer', layer: 0, outline: roundedPath(outerPts), cutouts: [], surface: 'outer', panel: null });
  // 面ごとの内装（台）と部品
  const zOf = { lining: 1 };
  panels.forEach((P, i) => {
    const x0 = P.x, y0 = P.y, x1 = P.x + P.w, y1 = P.y + P.h, side = { L: x0 > 1e-6, R: x1 < W - 1e-6, T: y0 > 1e-6, B: y1 < H - 1e-6 };
    const lining = { id: `lining${i}`, role: 'lining', layer: zOf.lining, outline: roundedPath(rectPts(x0, y0, x1, y1)), cutouts: [], surface: 'inner', panel: i };
    parts.push(lining);
    const mod = P.module, mine = [lining.id];
    /** 面の内側の辺（背の側）の縫い線：上端 yStart から下まで。縫う部品は台と、この面の部品。 */
    const sideSeams = (yStart, ids) => {
      const yEnd = y1 - m - pitch;   /* 下の縫い線（外周 or 面の下の辺）と、同じ所に穴が重ならないよう 1 ピッチ手前で止める */
      for (const e of ['L', 'R']) if (side[e] && yEnd - yStart > pitch) { const x = e === 'L' ? x0 + m : x1 - m, key = `p${i}:${e}`; seams.push({ key, kind: 'side', panel: i, shape: line(x, yStart, x, yEnd), parts: ids, on: sewOn(key) }); }
      if (side.B) { const key = `p${i}:B`; seams.push({ key, kind: 'side', panel: i, shape: line(x0 + m + pitch, y1 - m, x1 - m - pitch, y1 - m), parts: ids, on: sewOn(key) }); }
      if (side.T && mod !== 'cards') { const key = `p${i}:T`; seams.push({ key, kind: 'side', panel: i, shape: line(x0 + m + pitch, y0 + m, x1 - m - pitch, y0 + m), parts: ids, on: sewOn(key, false) }); }
    };
    if (mod === 'cards') {
      const cols = P.w - 2 * m >= 2 * (WB_CARD.w + 3) + 2 ? 2 : 1, xm = (x0 + x1) / 2, centers = cols === 2 ? [(x0 + m + xm) / 2, (xm + x1 - m) / 2] : [xm], colW = cols === 2 ? xm - x0 - m : P.w - 2 * m;
      const ys = Array.from({ length: rows }, (_, k) => y1 - m - CARD_DEPTH - (rows - 1 - k) * step);
      if (ys[0] + CARD_DEPTH - WB_CARD.h < y0 + 2) warnings.push({ type: 'cardsTall', panel: i });
      const pocketIds = [];
      ys.forEach((yk, k) => {
        const bot = k === rows - 1 ? y1 : yk + CARD_DEPTH + m, mouth = [];
        for (const xc of centers) {
          if (op.mouth === 'curve') { const w = Math.min(36, colW * 0.45), d = 5; mouth.push({ x: xc - w / 2, y: yk, outH: { x: xc - w / 4, y: yk } }, { x: xc, y: yk + d, inH: { x: xc - w / 4, y: yk + d }, outH: { x: xc + w / 4, y: yk + d } }, { x: xc + w / 2, y: yk, inH: { x: xc + w / 4, y: yk } }); }
          else if (op.mouth === 'v') { const w = 24, d = 6; mouth.push({ x: xc - w / 2, y: yk, r: 1 }, { x: xc, y: yk + d, r: 2 }, { x: xc + w / 2, y: yk, r: 1 }); }
        }
        const rp = rectPts(x0, yk, x1, bot), pts = [rp[0], ...mouth, rp[1], rp[2], rp[3]];
        const id = `pocket${i}_${k}`; pocketIds.push(id);
        parts.push({ id, role: 'pocket', layer: 2 + k, outline: roundedPath(pts), cutouts: [], surface: 'inner', panel: i, index: k });
        if (k < rows - 1) {   /* 隠れるポケットの底：カードが止まる横の縫い線（1つ手前のポケットの陰）。縫うのはこのポケットと台だけ */
          const yb = yk + CARD_DEPTH, spans = cols === 2 ? [[x0 + m + pitch, xm - pitch], [xm + pitch, x1 - m - pitch]] : [[x0 + m + pitch, x1 - m - pitch]];
          spans.forEach(([xa, xb], c) => { const key = `p${i}:b${k}${cols === 2 ? 'c' + c : ''}`; seams.push({ key, kind: 'bottom', panel: i, shape: line(xa, yb, xb, yb), parts: [lining.id, id], on: sewOn(key) }); });
        }
      });
      mine.push(...pocketIds);
      sideSeams(ys[0] + 2, mine);
      if (cols === 2) { const key = `p${i}:col`; seams.push({ key, kind: 'col', panel: i, shape: line(xm, ys[0] + 2, xm, y1 - m - pitch), parts: mine, on: sewOn(key) }); }
      P.cols = cols; P.mouths = ys;
    } else if (mod === 'plain') {   /* 中身なし：台と表革の間を、上の開いた札入れにする（背の側の辺を表革まで縫う） */
      sideSeams(y0 + m, [lining.id, 'outer']);
    } else if (mod === 'coinSnap') {
      const yf = r1(y0 + P.h * 0.42), front = { id: `coin${i}`, role: 'coinFront', layer: 2, outline: roundedPath(rectPts(x0, yf, x1, y1)), cutouts: [], surface: 'inner', panel: i };
      const yh = y0 + 12, yt = yh - m, fx0 = x0 + 8, fx1 = x1 - 8, fw = fx1 - fx0, ytip = yf + 20, flen = ytip - yt, pd = op.flap === 'point' ? Math.min(fw / 2, 16) : null;
      const loc = tipLocal(op.flap, flen, fw, { root: 2, rr: Math.min(Math.max(R, 2), fw / 2 - 0.5), pd }).map(p => ({ x: (fx0 + fx1) / 2 - p.v, y: yt + p.u, r: p.r }));   /* 下向きの蓋：左右を入れ替えて時計回りにする */
      const flap = { id: `flap${i}`, role: 'flap', layer: 3, outline: roundedPath(loc), cutouts: [], surface: 'inner', panel: i, hinge: { y: yh } };
      parts.push(front, flap); mine.push(front.id);
      const snapY = ytip - (op.flap === 'point' ? pd * 0.5 + 6 : 10), xc = (x0 + x1) / 2;
      hardware.push({ kind: 'snap', role: 'cap', x: xc, y: snapY, parts: [flap.id] }, { kind: 'snap', role: 'stud', x: xc, y: snapY, parts: [front.id] });
      { const key = `p${i}:hinge`; seams.push({ key, kind: 'hinge', panel: i, shape: line(fx0 + m, yh, fx1 - m, yh), parts: [flap.id, lining.id], on: sewOn(key) }); }
      sideSeams(yf + 2, mine);
      P.flap = { yh, ytip };
    } else if (mod === 'coinZip') {
      const yf = y0 + 8, front = { id: `coin${i}`, role: 'coinFront', layer: 2, outline: roundedPath(rectPts(x0, yf, x1, y1)), cutouts: [], surface: 'inner', panel: i };
      const wy = yf + 18, wh = 8, wx0 = x0 + m + 10, wx1 = x1 - m - 10, win = roundedPath([{ x: wx0, y: wy - wh / 2, r: wh / 2 }, { x: wx1, y: wy - wh / 2, r: wh / 2 }, { x: wx1, y: wy + wh / 2, r: wh / 2 }, { x: wx0, y: wy + wh / 2, r: wh / 2 }]);
      front.cutouts.push(win); parts.push(front); mine.push(front.id);
      const L = r1(wx1 - wx0), cm = ZIPPER_STD_CM.find(c => c * 10 >= L) ?? ZIPPER_STD_CM.at(-1);
      hardware.push({ kind: 'zipper', x0: wx0, x1: wx1, y: wy, h: wh, parts: [front.id], length: L, stdCm: cm });
      notes.push({ type: 'zipper', panel: i, length: L, stdCm: cm });
      { const key = `p${i}:zt`; seams.push({ key, kind: 'zipTop', panel: i, shape: line(x0 + m + pitch, yf + m, x1 - m - pitch, yf + m), parts: [front.id, lining.id], on: sewOn(key) }); }
      { const key = `p${i}:zip`, o = 3; seams.push({ key, kind: 'zip', panel: i, shape: roundedPath([{ x: wx0 - o, y: wy - wh / 2 - o, r: wh / 2 + o }, { x: wx1 + o, y: wy - wh / 2 - o, r: wh / 2 + o }, { x: wx1 + o, y: wy + wh / 2 + o, r: wh / 2 + o }, { x: wx0 - o, y: wy + wh / 2 + o, r: wh / 2 + o }]), parts: [front.id], on: sewOn(key) }); }
      sideSeams(yf + 2, mine);
      P.zip = { wx0, wx1, wy, wh };
    }
  });
  // 外周の縫い線（表革・台・外周に届く部品をまとめて縫う）。二つ折り・三つ折りの上の辺はお札の口なので、初めは縫わない
  const perimDefault = { T: vert, R: true, B: true, L: true }, on = Object.fromEntries(['T', 'R', 'B', 'L'].map(e => [e, sewOn('o:' + e, perimDefault[e])]));
  const allIds = parts.map(p => p.id);
  for (const run of insetRuns(m, m, W - m, H - m, Math.max(0, R - m), on)) seams.push({ key: 'o:' + run.edges.join(''), edges: run.edges.map(e => 'o:' + e), kind: 'perimeter', shape: run.shape, parts: allIds, on: true });
  // 穴：縫い線ごとに一度だけ計算して、線が通る部品（候補の中で穴を内側に含む部品）へ配る
  const polys = new Map(parts.map(p => [p.id, { outline: polyOf(p.outline), cut: p.cutouts.map(c => polyOf(c)) }]));
  const inPart = (h, id) => { const q = polys.get(id); return q && inside(h, q.outline) && !q.cut.some(c => inside(h, c)); };
  for (const s of seams) s.holes = s.on ? holesAlong(s.shape, pitch, tool.angleDeg || 0).map(h => ({ ...h, parts: s.parts.filter(id => inPart(h, id)) })).filter(h => h.parts.length) : [];
  // 同じ部品の中で近すぎる穴（ちがう縫い線の穴が重なる）を数える
  let clash = 0; { const all = seams.flatMap(s => s.holes.map(h => ({ ...h, key: s.key }))); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].key !== all[j].key && Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y) < pitch * 0.6 && all[i].parts.some(p => all[j].parts.includes(p))) clash++; }
  if (clash) warnings.push({ type: 'holeClash', n: clash });
  if (!on.L && !on.R && !on.B) warnings.push({ type: 'openBody' });
  // 立体の蝶番：背の両側で 90° ずつ（中身がぶつからない背の幅で箱のように曲がる）、留め具のベロは閉じた厚みを回り込む
  const hinges = [], dirs = vert ? { fwd: { x: 0, y: 1 }, back: { x: 0, y: -1 } } : { fwd: { x: 1, y: 0 }, back: { x: -1, y: 0 } };
  const at = (i, pos) => vert ? { a: { x: 0, y: pos }, b: { x: W, y: pos } } : { a: { x: pos, y: 0 }, b: { x: pos, y: H } };
  const regionsAlong = [];   /* 軸に沿った区間：[始まり, 終わり, 区間の名前] */
  panels.forEach((P, i) => { const s = vert ? P.y : P.x; regionsAlong.push([s, s + along, 'P' + i]); if (i < nP - 1) { const r = spineRects[i], s2 = vert ? r.y : r.x; regionsAlong.push([s2, s2 + spines[i], 'S' + i]); } });
  const windows = op.kind === 'trifold' ? [[0, 0.4], [0.4, 0.8]] : [[0, 0.75]], tabWin = op.kind === 'trifold' ? [0.8, 1] : [0.75, 1];
  const foldSpine = (i, win) => {   /* 背 i（面 i と面 i+1 の間）を、根の側から外へ */
    const r = spineRects[i], s0 = vert ? r.y : r.x, s1 = s0 + spines[i];
    if (i < root) { hinges.push({ id: 'S' + i, parent: 'P' + (i + 1), child: 'S' + i, ...at(i, s1), dir: dirs.back, deg: 90, win }); hinges.push({ id: 'P' + i, parent: 'S' + i, child: 'P' + i, ...at(i, s0), dir: dirs.back, deg: 90, win }); }
    else { hinges.push({ id: 'S' + i, parent: 'P' + i, child: 'S' + i, ...at(i, s0), dir: dirs.fwd, deg: 90, win }); hinges.push({ id: 'P' + (i + 1), parent: 'S' + i, child: 'P' + (i + 1), ...at(i, s1), dir: dirs.fwd, deg: 90, win }); }
  };
  if (op.kind === 'bifold') foldSpine(0, windows[0]);
  else if (op.kind === 'trifold') { foldSpine(0, windows[0]); foldSpine(1, windows[1]); }
  else foldSpine(0, windows[0]);
  if (tab) {
    const d = vert ? dirs.back : dirs.fwd, p0 = vert ? 0 : W, p1 = vert ? -Ht : W + Ht;
    regionsAlong.push(vert ? [-Ht, 0, 'TAB1'] : [W, W + Ht, 'TAB1'], vert ? [-1e9, -Ht, 'TAB2'] : [W + Ht, 1e9, 'TAB2']);
    hinges.push({ id: 'TAB1', parent: 'P' + last, child: 'TAB1', ...at(0, p0), dir: d, deg: 90, win: tabWin }, { id: 'TAB2', parent: 'TAB1', child: 'TAB2', ...at(0, p1), dir: d, deg: 90, win: tabWin });
  }
  const closedT = r1(spines.at(-1) + 2 * T + (tab ? 2 * T : 0)), closed = op.kind === 'long' ? { w: r1(pw), h: r1(ph + T), d: closedT } : { w: r1(pw + T * (op.kind === 'trifold' ? 2 : 1)), h: r1(ph), d: closedT };
  return { op, tool, pitch, W, H, pw, ph, spines, panels, spineRects, parts, seams, hardware, notes, warnings, tab, hinges, regionsAlong, root: 'P' + root, vert, closed, T, m };
}

/** 縫い線の、辺ごとの当たり判定用の線（外周は辺ごと・それ以外は線そのもの）。開いた姿で、クリックして縫う・縫わないを切り替えるのに使う。 */
export function seamTargets(plan) {
  const { W, H, m } = plan, out = [], perim = { T: line(m, m, W - m, m), R: line(W - m, m, W - m, H - m), B: line(W - m, H - m, m, H - m), L: line(m, H - m, m, m) };
  const isOn = e => typeof plan.op.sew['o:' + e] === 'boolean' ? plan.op.sew['o:' + e] : (e === 'T' ? plan.vert : true);
  for (const e of ['T', 'R', 'B', 'L']) out.push({ key: 'o:' + e, on: isOn(e), points: polyOf(perim[e], 0.2) });
  for (const s of plan.seams) if (s.kind !== 'perimeter') out.push({ key: s.key, on: s.on, points: polyOf(s.shape, 0.2) });
  return out;
}

/** 立体：開け具合 t（0＝開いた・1＝閉じた）と蓋の開き flapOpen（0＝閉じた・1＝開いた）の面（3D）。色は face.surface（'outer'|'inner'|'metal'）。 */
export function walletFaces(plan, { t = 0, flapOpen = 0, tol = 0.6 } = {}) {
  const T = plan.T, eased = (win) => { const k = Math.min(1, Math.max(0, (t - win[0]) / (win[1] - win[0]))); return k * k * (3 - 2 * k); };
  const regionAt = p => { const s = plan.vert ? p.y : p.x; for (const [a, b, name] of plan.regionsAlong) if (s >= a - 1e-6 && s <= b + 1e-6) return name; return plan.root; };
  const mats = new Map([[plan.root, identity()]]), byChild = new Map(plan.hinges.map(h => [h.child, h]));
  const matOf = name => {
    if (mats.has(name)) return mats.get(name);
    const h = byChild.get(name); if (!h) { mats.set(name, identity()); return identity(); }
    const axis = v3(h.dir.y, -h.dir.x, 0);   /* 子の向き d を手前（+z）へ起こす回転軸＝ d × z */
    const m = multiply(matOf(h.parent), rotationAbout(v3(h.a.x, h.a.y, 0), axis, h.deg * eased(h.win)));
    mats.set(name, m); return m;
  };
  const cutLines = plan.hinges.map(h => [h.a, h.b]), faces = [];
  const zTop = layer => layer === 0 ? 0 : T * layer + 0.05 * layer;
  for (const part of plan.parts) {
    let pieces = [polyOf(part.outline, tol)];
    if (part.id === 'outer') for (const [a, b] of cutLines) pieces = pieces.flatMap(pc => splitPolygon(pc, a, b).filter(x => x.length >= 3));
    for (const poly of pieces) {
      const c = poly.reduce((s, p) => ({ x: s.x + p.x / poly.length, y: s.y + p.y / poly.length }), { x: 0, y: 0 });
      let M = matOf(part.panel == null ? regionAt(c) : 'P' + part.panel);
      let polys = [poly];
      if (part.role === 'flap' && part.hinge) {   /* ホックの蓋：縫い線の少し下で開く */
        const hy = part.hinge.y + 1.5, [upper, lower] = splitPolygon(poly, { x: 1e5, y: hy }, { x: -1e5, y: hy });
        const z0 = zTop(part.layer) - T, Mopen = multiply(M, rotationAbout(v3(0, hy, z0), v3(1, 0, 0), 115 * flapOpen));
        for (const [pp, mm] of [[upper, M], [lower, Mopen]]) if (pp.length >= 3) faces.push(...panelFaces({ id: part.id + (mm === M ? '#u' : '#l'), partId: part.id, polygon: pp, thickness: T, z0: zTop(part.layer), color: null }, mm).map(f => ({ ...f, surface: part.surface, role: part.role })));
        continue;
      }
      for (const pp of polys) faces.push(...panelFaces({ id: part.id, partId: part.id, polygon: pp, thickness: T, z0: zTop(part.layer), color: null }, M).map(f => ({ ...f, surface: part.surface, role: part.role })));
    }
  }
  // 金具：ホックは小さな八角の柱、ファスナーは窓の上の金色の帯
  for (const hw of plan.hardware) {
    const host = plan.parts.find(p => p.id === hw.parts[0]); if (!host) continue;
    let M = matOf(host.panel == null ? regionAt(hw.kind === 'zipper' ? { x: (hw.x0 + hw.x1) / 2, y: hw.y } : hw) : 'P' + host.panel);
    if (host.role === 'flap' && host.hinge && hw.y > host.hinge.y + 1.5) M = multiply(M, rotationAbout(v3(0, host.hinge.y + 1.5, zTop(host.layer) - T), v3(1, 0, 0), 115 * flapOpen));
    const poly = hw.kind === 'zipper' ? [{ x: hw.x0, y: hw.y - hw.h / 2 + 1 }, { x: hw.x1, y: hw.y - hw.h / 2 + 1 }, { x: hw.x1, y: hw.y + hw.h / 2 - 1 }, { x: hw.x0, y: hw.y + hw.h / 2 - 1 }] : Array.from({ length: 8 }, (_, k) => ({ x: hw.x + 5 * Math.cos(k * Math.PI / 4), y: hw.y + 5 * Math.sin(k * Math.PI / 4) }));
    const onOuter = host.id === 'outer', th = hw.kind === 'zipper' ? 0.8 : 1.6, z0 = onOuter ? -T : zTop(host.layer) + th;   /* 表革のホックは外側の面の下（外）に、内装の金具は面の上に */
    faces.push(...panelFaces({ id: 'hw', partId: host.id, polygon: poly, thickness: th, z0, color: null }, M).map(f => ({ ...f, surface: 'metal', role: hw.kind })));
  }
  return faces;
}

/** 点列（折れ線）を多角形で切り、内側の部分だけの折れ線の配列を返す。 */
function clipToPolygon(points, poly) {
  const runs = []; let cur = null;
  const cross2 = (a, b, c, d) => { const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y }, den = r.x * s.y - r.y * s.x; if (Math.abs(den) < 1e-12) return null; const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den; return t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null; };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], ts = [0, 1];
    for (let j = 0; j < poly.length; j++) { const t = cross2(a, b, poly[j], poly[(j + 1) % poly.length]); if (t !== null) ts.push(t); }
    ts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k], t1 = ts[k + 1]; if (t1 - t0 < 1e-9) continue;
      const P = t => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), mid = P((t0 + t1) / 2);
      if (inside(mid, poly)) { const p0 = P(t0), p1 = P(t1); if (!cur) { cur = [p0]; runs.push(cur); } else if (Math.hypot(cur.at(-1).x - p0.x, cur.at(-1).y - p0.y) > 1e-6) { cur = [p0]; runs.push(cur); } cur.push(p1); }
      else cur = null;
    }
  }
  return runs.filter(r => r.length >= 2);
}
const movePath = (p, dx, dy) => ({ ...p, nodes: p.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });

/** 型紙の図面：部品を並べ、輪郭（型紙の層）・切り抜き・折り線・縫い線と穴（ガイドの層）・金具の印・部品名を入れた新しい文書を返す。
 *  nameOf(part)：部品名（画面の言葉）。labels：{ summary, snap, zipper(len, cm), inside }。 */
export function buildWalletDoc(plan, { tools = defaultTools(), nameOf = p => p.id, labels = {}, gap = 10, maxRow = null } = {}) {
  const doc = newDoc(); doc.tools = tools; const tool = tools.find(t => t.id === plan.tool.id) || tools.find(t => t.kind === 'diamond') || tools[0];
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  const ordered = [...plan.parts].sort((a, b) => a.layer - b.layer || String(a.id).localeCompare(String(b.id)));
  const limit = maxRow ?? Math.max(300, plan.W + (plan.tab && !plan.vert ? plan.tab.tl : 0) + 10);
  let x = 0, y = (labels.summary ? 12 : 0), rowH = 0;
  for (const part of ordered) {
    const poly = polyOf(part.outline, 0.05), bx0 = Math.min(...poly.map(p => p.x)), by0 = Math.min(...poly.map(p => p.y)), bw = Math.max(...poly.map(p => p.x)) - bx0, bh = Math.max(...poly.map(p => p.y)) - by0;
    if (x > 0 && x + bw > limit) { x = 0; y += rowH + gap; rowH = 0; }
    const dx = x - bx0, dy = y - by0, ids = [];
    const outline = { id: sid(), layer: 'pattern', ...movePath(part.outline, dx, dy) }; doc.shapes.push(outline); ids.push(outline.id);
    for (const c of part.cutouts) { const s = { id: sid(), layer: 'pattern', ...movePath(c, dx, dy) }; doc.shapes.push(s); ids.push(s.id); }
    const name = nameOf(part);
    doc.parts.push({ id: part.id, name, thickness: plan.T, shapeIds: ids, color: null, order: part.layer, role: 'wallet-' + part.role });
    doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + Math.min(bh - 2, 7), text: `${name} ${r1(bw)}×${r1(bh)}${part.id === 'outer' && labels.inside ? ' ' + labels.inside : ''}`, sizeMm: 3, angleDeg: 0 });
    if (part.id === 'outer') for (const h of plan.hinges) {   /* 折り線（背・ベロ）：部品の幅より 2mm 長く */
      const vertLine = Math.abs(h.a.x - h.b.x) < 1e-9, fold = vertLine ? { x1: h.a.x + dx, y1: by0 - 2 + dy, x2: h.a.x + dx, y2: by0 + bh + 2 + dy } : { x1: bx0 - 2 + dx, y1: h.a.y + dy, x2: bx0 + bw + 2 + dx, y2: h.a.y + dy };
      doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', ...fold, angleDeg: h.deg, partId: part.id, inner: true });
    }
    // 縫い線と穴：この部品を通る縫い線ごとに、部品の中の部分を線にして、穴をその線に付ける
    for (const s of plan.seams) {
      const mineHoles = s.holes.filter(h => h.parts.includes(part.id)); if (!mineHoles.length) continue;
      const pts = polyOf(s.shape, 0.05), closedAll = !!s.shape.closed && pts.every(p => inside(p, poly));
      const runs = closedAll ? [pts] : clipToPolygon(s.shape.closed ? [...pts, pts[0]] : pts, poly);
      const made = runs.map(run => { const sh = { id: sid(), layer: 'guide', type: 'polyline', closed: closedAll, points: run.map(p => ({ x: p.x + dx, y: p.y + dy })) }; doc.shapes.push(sh); const path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed: closedAll, segments: [], mark: 'tool' }; doc.paths.push(path); return { sh, path, len: arcLength(sh) }; });
      for (const h of mineHoles) {
        const q = { x: h.x + dx, y: h.y + dy }; let best = null;
        for (const r of made) { const pr = projectOnPath(r.sh, q), d = Math.hypot(pr.x - q.x, pr.y - q.y); if (!best || d < best.d) best = { r, s: pr.s, d }; }
        if (!best) continue;
        doc.holes.push({ id: 'h' + hn++, pathId: best.r.path.id, s: best.s, x: q.x, y: q.y, angleDeg: h.angleDeg, toolId: tool.id, mark: 'tool' });
      }
      for (const r of made) r.path.segments = [{ from: 0, to: r.len, toolId: tool.id, pitch: plan.pitch, mode: 'variable' }];
    }
    for (const hw of plan.hardware) {
      if (!hw.parts.includes(part.id)) continue;
      if (hw.kind === 'snap') { doc.shapes.push({ id: sid(), layer: 'guide', type: 'circle', cx: hw.x + dx, cy: hw.y + dy, r: 1.5 }); if (labels.snap) doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: hw.x + dx + 3, y: hw.y + dy + 1, text: labels.snap, sizeMm: 2.5, angleDeg: 0 }); }
      if (hw.kind === 'zipper' && labels.zipper) doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: hw.x0 + dx, y: hw.y + dy + hw.h / 2 + 5, text: labels.zipper(hw.length, hw.stdCm), sizeMm: 2.5, angleDeg: 0 });
    }
    x += bw + gap; rowH = Math.max(rowH, bh);
  }
  if (labels.summary) doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: labels.summary, sizeMm: 3.5, angleDeg: 0 });
  doc.walletBuild = { ...plan.op, modules: [...plan.op.modules], sew: { ...plan.op.sew } };   /* AI・次に開いたときのための記録：どのひな形と設定から作ったか */
  return doc;
}
