/* あられ組木箱（ボックスジョイント）の展開図（事業主 2026-12-05「縦横高さ・凹凸の幅・板厚を指定するだけで」・項目は事業主決定A）。
 * 寸法は外寸。板厚は全面同じ。凹凸（ピン）の幅は指定どおりにし、余りは辺の両端の2つに分ける（例：120mm・幅5 → 両端7.5・間は5が21個）。
 * 角の取り合い：底・天板は四辺とも両端が凸、正面・背面は縦の辺の両端が凸、左右は両端が凹。この決め方なら、組んだとき角にすき間も重なりもできない（tests/arare_box.test.js が立体で確かめる）。
 * Kerf補正：外形を外へ kerf だけ広げる（凸は 2×kerf 太く、凹は 2×kerf 細くなる。保存してある図面は 0.1）。 */

const ARARE_EPS = 1e-9;

/** 長さ L の辺を、凹凸の区切り [{ a, b }] に分ける。数は奇数（両端が同じ側になる）。両端の区切りは板厚より長くする（角が端の区切りの中に収まる）。分けられなければ null */
export function arareSegments(L, pin, T) {
  if (!(L > 0) || !(pin > 0) || !(T > 0)) return null;
  let n = Math.floor(L / pin + ARARE_EPS); if (n % 2 === 0) n -= 1;
  const endOf = k => pin + (L - k * pin) / 2;
  while (n >= 5 && endOf(n) <= T + ARARE_EPS) n -= 2;
  if (n < 3 || endOf(n) <= T + ARARE_EPS) return null;
  const e = endOf(n), cuts = [0, e]; for (let i = 0; i < n - 2; i++) cuts.push(e + (i + 1) * pin); cuts[cuts.length - 1] = L - e; cuts.push(L);
  const segs = []; for (let i = 0; i < n; i++) segs.push({ a: cuts[i], b: cuts[i + 1] });
  return segs;
}

/** 辺の区切りごとの引っ込み（凸＝0・凹＝T）。own：両端が凸。plain：まっすぐ（継ぎ目なし） */
export const arareEdgeDepths = (L, pin, T, kind) => kind === 'plain' ? [{ a: 0, b: L, d: 0 }] : arareSegments(L, pin, T).map((s, i) => ({ ...s, d: ((i % 2 === 0) === (kind === 'own')) ? 0 : T }));

/** 幅 Lu・高さ Lv の板の外形（凹凸つき・左下 (0,0)・u 右・v 上）。edges：[下, 右, 上, 左] の 'own' | 'slot' | 'plain' */
export function ararePanel(Lu, Lv, pin, T, edges) {
  const E = [arareEdgeDepths(Lu, pin, T, edges[0]), arareEdgeDepths(Lv, pin, T, edges[1]), arareEdgeDepths(Lu, pin, T, edges[2]), arareEdgeDepths(Lv, pin, T, edges[3])];
  /* 辺 k を、まわる向きの長さ t と引っ込み d から、板の座標へ。下：u=t, v=d／右：u=Lu-d, v=t／上：u=Lu-t, v=Lv-d／左：u=d, v=Lv-t（上・左は区切りを逆順にたどる） */
  const at = [(t, d) => ({ x: t, y: d }), (t, d) => ({ x: Lu - d, y: t }), (t, d) => ({ x: Lu - t, y: Lv - d }), (t, d) => ({ x: d, y: Lv - t })];
  const lens = [Lu, Lv, Lu, Lv], walk = k => (k >= 2 ? E[k].slice().reverse().map(s => ({ a: lens[k] - s.b, b: lens[k] - s.a, d: s.d })) : E[k]);
  const W = [0, 1, 2, 3].map(walk), pts = [];
  for (let k = 0; k < 4; k++) {
    const segs = W[k], prevD = W[(k + 3) % 4].at(-1).d, nextD = W[(k + 1) % 4][0].d, L = lens[k];
    segs.forEach((s, i) => { const a = i === 0 ? prevD : s.a, b = i === segs.length - 1 ? L - nextD : s.b; pts.push(at[k](a, s.d), at[k](b, s.d)); });
  }
  return arareSimplify(pts);
}

/** 続けて同じ点・一直線の途中の点を除く */
export function arareSimplify(pts) {
  let p = pts.filter((q, i) => { const r = pts[(i + pts.length - 1) % pts.length]; return Math.abs(q.x - r.x) > ARARE_EPS || Math.abs(q.y - r.y) > ARARE_EPS; });
  let changed = true;
  while (changed && p.length > 3) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < ARARE_EPS) { p.splice(i, 1); changed = true; break; }
    }
  }
  return p;
}

/** 多角形（自分と交わらない）を、外へ k 広げる。各辺を k ずらし、隣どうしの交点を新しい角にする（直角なら角は k√2 外へ。ラックの側板の溝の丸・斜めの辺も同じ式） */
export function offsetPolygon(pts, k) {
  if (!(k > 0)) return pts.map(p => ({ ...p }));
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
  const s = area > 0 ? 1 : -1, nrm = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: s * dy / L, y: -s * dx / L }; };
  return pts.map((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], c = pts[(i + 1) % pts.length], n1 = nrm(a, p), n2 = nrm(p, c), f = k / Math.max(0.2, 1 + n1.x * n2.x + n1.y * n2.y); return { x: p.x + f * (n1.x + n2.x), y: p.y + f * (n1.y + n2.y) }; });
}

export const ARARE_LIDS = ['lid', 'none', 'closed'];

/** 箱の展開図。W 幅・D 奥行・H 高さ（外寸・フタを含む）、pin 凹凸の幅、T 板厚、kerf、lid：'lid'（フタあり＝天板と落とし込み板の2枚）| 'none'（フタなし）| 'closed'（閉じた箱）。
 *  返り値 { panels: [{ key, poly, box3 }], inner: { w, d, h }, sideH } または { error: 'size' | 'pin' }。
 *  poly は図面の座標（y 下向き）、box3 は組んだときに板が占める範囲（テスト用）。 */
export function arareBox({ W, D, H, pin, T, kerf = 0, lid = 'lid', gap = 5 }) {
  const nums = [W, D, H, pin, T]; if (!nums.every(v => Number.isFinite(v) && v > 0) || !(kerf >= 0) || !ARARE_LIDS.includes(lid)) return { error: 'size' };
  const Hs = lid === 'lid' ? H - T : H, inner = { w: W - 2 * T, d: D - 2 * T, h: lid === 'none' ? H - T : H - 2 * T };
  if (!(inner.w > 0 && inner.d > 0 && inner.h > 0 && Hs > T)) return { error: 'size' };
  if (![W, D, Hs].every(L => arareSegments(L, pin, T))) return { error: 'pin' };
  const topE = lid === 'closed' ? 'slot' : 'plain', topF = lid === 'closed' ? 'own' : 'plain';
  /* 板の局所座標 (u, v) と、組んだ箱の座標 (x 幅, y 奥行, z 高さ) */
  const defs = [
    { key: 'bottom', Lu: W, Lv: D, edges: ['own', 'own', 'own', 'own'], box3: [[0, W], [0, D], [0, T]], place: (u, v) => ({ x: u, y: v }) },
    { key: 'front', Lu: W, Lv: Hs, edges: ['slot', 'own', topE, 'own'], box3: [[0, W], [0, T], [0, Hs]], place: (u, v) => ({ x: u, y: -gap - v }) },
    { key: 'back', Lu: W, Lv: Hs, edges: ['slot', 'own', topE, 'own'], box3: [[0, W], [D - T, D], [0, Hs]], place: (u, v) => ({ x: u, y: D + gap + v }) },
    { key: 'left', Lu: D, Lv: Hs, edges: ['slot', 'slot', topE, 'slot'], box3: [[0, T], [0, D], [0, Hs]], place: (u, v) => ({ x: -gap - v, y: u }) },
    { key: 'right', Lu: D, Lv: Hs, edges: ['slot', 'slot', topE, 'slot'], box3: [[W - T, W], [0, D], [0, Hs]], place: (u, v) => ({ x: W + gap + v, y: u }) },
  ];
  const x0 = W + 2 * gap + Hs;
  if (lid === 'closed') defs.push({ key: 'top', Lu: W, Lv: D, edges: [topF, topF, topF, topF], box3: [[0, W], [0, D], [H - T, H]], place: (u, v) => ({ x: x0 + u, y: v }) });
  if (lid === 'lid') {
    defs.push({ key: 'lid', Lu: W, Lv: D, edges: ['plain', 'plain', 'plain', 'plain'], box3: [[0, W], [0, D], [H - T, H]], place: (u, v) => ({ x: x0 + u, y: v }) });
    defs.push({ key: 'plug', Lu: W - 2 * T, Lv: D - 2 * T, edges: ['plain', 'plain', 'plain', 'plain'], box3: [[T, W - T], [T, D - T], [H - 2 * T, H - T]], place: (u, v) => ({ x: x0 + u, y: D + gap + v }) });
  }
  const r4 = v => Math.round(v * 1e4) / 1e4;
  const panels = defs.map(d => {
    const local = ararePanel(d.Lu, d.Lv, pin, T, d.edges), cut = offsetPolygon(local, kerf);
    return { key: d.key, local, box3: d.box3, size: { u: d.Lu, v: d.Lv }, poly: cut.map(p => { const q = d.place(p.x, p.y); return { x: r4(q.x), y: r4(q.y) }; }), center: d.place(d.Lu / 2, d.Lv / 2) };
  });
  return { panels, inner, sideH: Hs };
}
