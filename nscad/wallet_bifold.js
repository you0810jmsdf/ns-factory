// 二つ折り財布の立体（計算だけ・DOM なし）。手本は事業主の型紙「ハーフウォレット（2026-05 のオーダー品）」。
// 作り（事業主 2026-12-13〜14 の確認）：
//   ・外装（215）は内装（210）より 5 mm 長い。背は外装 28・内装 23。開くと内装はまっすぐ張り、外装の余りが背で外へたわむ
//   ・背（折り部）は上下とも縫わない。左右の端と、底（折り線の手前まで）を縫う
//   ・札入れの口は外装と内装のあいだ（上の辺）。内装の上は外装より 5 mm 低く、真ん中がさらに下がる弓なり
//   ・左の面：カードポケット 4 段（口は背の側が低い）。右の面：小銭入れ（背板とかぶせが一続き・前板・マチ・ホック）
// 座標：x＝横（開いた財布の左右）、y＝高さ（底 0 → 上）、z＝厚み（机の上が +z）。単位 mm。
// 出力は材料ごとの三角形（位置・法線・uv[mm]）。描くのは wallet_gl.js。
// 材料の名前＝パーツの名前：outer（外装）・inner（内装）・pocket0〜（カードポケット、0＝いちばん後ろ）・coinFlap（小銭入れの背板とかぶせ）・coinFront（前板）・coinGusset（マチ）。
// それぞれのコバは 'edge:' を付けた名前。パーツごとに色・質感と厚み（tOut・tIn・tPockets[k]・tCoin・tCoinFront・tGusset）を変えられる。

export function bifoldDefaults(h = 100) {
  /* 高さに合わせて動く値（カードの口・小銭入れの折り返し・口・かぶせの下）は高さから出す。手本（高さ 100）の値と同じになる */
  return {
    panelW: 93.5, height: h, bulgeTop: 0, bulgeBottom: 0, bulgeSide: 0, spineBlend: 40, spineOut: 28, spineIn: 23, innerDrop: 5, innerDip: 4.9, corner: 5,
    tOut: 1.2, tIn: 1.0, tPocket: 0.6, tCoin: 1.0,
    slots: 4, slotTop: h - 16, slotStep: 11, slotDip: 4, slotDepth: 48,
    cards: true, cardsPerSlot: 1, cardColors: ['#2f5fb3', '#c9cbd1', '#2e7d5b', '#b8323a', '#d9a520'],
    coin: true, coinType: 'flap', boxDir: 'v', boxDepth: 12, coinBack: 3, coinHinge: h - 8, coinMouth: Math.round(h * 0.58), coinMouthDip: 6, coinDepthTop: 7, coinDepthBottom: 3, coinClosedTop: 1.6, coinClosedBottom: 0.8, flapBottom: Math.round(h * 0.38),
    stitchPitch: 3.87, stitchInset: 2.5,
  };
}
/** 入力（一部だけでよい）から、計算に使う値をそろえる。内装の背は外装の背より 5 mm 短い（指定があればそれ） */
export function bifoldParams(input = {}) {
  const p = { ...bifoldDefaults(input.height || 100), ...input };
  if (input.spineOut != null && input.spineIn == null) p.spineIn = Math.max(8, p.spineOut - 5);
  p.slots = Math.max(0, Math.min(5, Math.round(p.slots)));
  if (input.bulge != null) for (const k of ['bulgeTop', 'bulgeBottom', 'bulgeSide']) if (input[k] == null) p[k] = input.bulge; /* bulge だけ渡したら 3 辺とも同じ */
  return p;
}
/** パーツの一覧（画面の表に出す順）。key＝材料の名前、thick＝厚みの値の名前 */
export function bifoldParts(input = {}) {
  const p = bifoldParams(input), list = [{ key: 'outer', name: '外装', thick: 'tOut' }, { key: 'inner', name: '内装', thick: 'tIn' }];
  for (let k = p.slots - 1; k >= 0; k--) list.push({ key: 'pocket' + k, name: `カードポケット ${p.slots - k} 段目`, thick: 'tPockets.' + k });
  if (p.coin) list.push({ key: 'coinFlap', name: '小銭入れ 背板とかぶせ', thick: 'tCoin' }, { key: 'coinFront', name: '小銭入れ 前板', thick: 'tCoinFront' }, { key: 'coinGusset', name: '小銭入れ マチ', thick: 'tGusset' });
  return list;
}
/** 作りの確かめ：カードが入るか（幅・高さ）など。戻り値は { label, value, ok } の列 */
const cardCount = p => Math.max(0, Math.min(5, Math.round(p.cardsPerSlot ?? 1)));
/** ホック（頭）の位置：右の面の (u＝背からの距離, v＝下の辺からの高さ)。小銭入れが無ければ null */
export function snapPoint(input = {}) {
  const p = bifoldParams(input); if (!p.coin) return null;
  const W = p.panelW, H = p.height;
  if (p.coinType !== 'box') return { u: W / 2, v: p.flapBottom + 7 };
  return walletSnapPoints(p)[0];
}
/** ホックの頭の位置すべて（箱型は 2 つ） */
export function walletSnapPoints(input = {}) {
  const p = bifoldParams(input); if (!p.coin) return [];
  if (p.coinType !== 'box') return [snapPoint(p)];
  const G = boxGeom(p), y = G.front.at(G.sStudF)[0];
  return G.studXs.map(x => boxUV(G, x, y));
}
/** 閉じたとき、ホックの頭の真上に来る左の面の層（上＝右の面に向く側から）。カードは「何段目のカード」 */
export function snapOverCards(input = {}) {
  const p = bifoldParams(input), sps = walletSnapPoints(p); if (!sps.length || !p.slots) return [];
  const seen = new Map(); for (const sp of sps) for (const r of snapOverCardsAt(p, sp)) seen.set(r.k, r);
  return [...seen.values()].sort((a, b) => b.k - a.k);
}
function snapOverCardsAt(p, sp) {
  const cu0 = (p.panelW - 85.6) / 2, out = [];
  const slotTop = (k, u) => p.slotTop - k * p.slotStep - p.slotDip * (1 - bfSmooth(18, 62, u));
  for (let k = p.slots - 1; k >= 0; k--) {
    const bottomK = p.slotTop - k * p.slotStep - Math.min(p.slotDepth, p.slotTop - k * p.slotStep - 4);
    const inCard = p.cards && cardCount(p) > 0 && sp.u >= cu0 - 4.6 && sp.u <= cu0 + 85.6 + 4.6 && sp.v >= bottomK - 4.6 && sp.v <= bottomK + 54 + 4.6; /* ホックの頭の半径 4.6 mm まで含める */
    if (inCard) out.push({ k, name: `${p.slots - k} 段目のカード` });
    if (sp.v <= slotTop(k, sp.u)) break; /* この段のポケットが覆う：これより後ろの段のカードにも、ポケット越しに押し跡がつく */
  }
  return out;
}

/** 線の列をつなぎ、つなぎ目を半径 r の円弧で丸める（角の丸みも、背の所のくぼみも同じ式。円弧は両側の線に接する）。
 *  edges：[x, y] の点の列の配列（前の線の終わり＝次の線の始め）。radii[i]：線 i と i+1 のつなぎ目の半径。closed なら最後と最初もつなぐ。 */
export function joinEdges(edges, radii, closed = false) {
  const E = edges.map(e => e.map(q => [q[0], q[1]])), nJ = closed ? E.length : E.length - 1, arcs = [];
  const len = A => { let s = 0; for (let i = 1; i < A.length; i++) s += Math.hypot(A[i][0] - A[i - 1][0], A[i][1] - A[i - 1][1]); return s; };
  const cut = (A, t, fromEnd) => { /* 端から長さ t を切り落とす */
    const B = fromEnd ? [...A].reverse() : A; let acc = 0;
    for (let i = 1; i < B.length; i++) {
      const l = Math.hypot(B[i][0] - B[i - 1][0], B[i][1] - B[i - 1][1]);
      if (acc + l >= t) { const k = (t - acc) / (l || 1), q = [B[i - 1][0] + (B[i][0] - B[i - 1][0]) * k, B[i - 1][1] + (B[i][1] - B[i - 1][1]) * k], R = [q, ...B.slice(i)]; return fromEnd ? R.reverse() : R; }
      acc += l;
    }
    return fromEnd ? [A[0], A[0]] : [A.at(-1), A.at(-1)];
  };
  const at = (A, t, fromEnd) => cut(A, t, fromEnd)[fromEnd ? cut(A, t, fromEnd).length - 1 : 0];
  for (let i = 0; i < nJ; i++) {
    arcs.push([]); const r = radii[i] || 0; if (!(r > 0.05)) continue;
    const ia = i, ib = (i + 1) % E.length, A = E[ia], B = E[ib], P = A.at(-1), lA = len(A), lB = len(B), look = Math.min(1.5, lA * 0.3, lB * 0.3);
    if (look < 0.05) continue;
    const qa = at(A, look, true), qb = at(B, look, false);
    const d1 = [qa[0] - P[0], qa[1] - P[1]], d2 = [qb[0] - P[0], qb[1] - P[1]], l1 = Math.hypot(...d1), l2 = Math.hypot(...d2);
    d1[0] /= l1; d1[1] /= l1; d2[0] /= l2; d2[1] /= l2;
    const th = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    if (th > 3.1405 || th < 0.05) continue;
    const t = Math.min(r / Math.tan(th / 2), lA * 0.45, lB * 0.45), rr = t * Math.tan(th / 2);
    E[ia] = cut(A, t, true); E[ib] = cut(B, t, false);
    const bis = [d1[0] + d2[0], d1[1] + d2[1]], bl = Math.hypot(...bis), cd = rr / Math.sin(th / 2), C = [P[0] + bis[0] / bl * cd, P[1] + bis[1] / bl * cd];
    const T1 = E[ia].at(-1), T2 = E[ib][0];
    let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
    while (a2 - a1 > Math.PI) a2 -= 2 * Math.PI; while (a1 - a2 > Math.PI) a2 += 2 * Math.PI;
    const n = Math.max(4, Math.ceil(Math.abs(a2 - a1) * rr / 0.6));
    for (let k = 1; k < n; k++) { const a = a1 + (a2 - a1) * k / n; arcs[i].push([C[0] + rr * Math.cos(a), C[1] + rr * Math.sin(a)]); }
  }
  const out = [];
  E.forEach((e, i) => { out.push(...(out.length ? e.slice(1) : e)); if (i < arcs.length) out.push(...arcs[i]); });
  if (closed && out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < 1e-6) out.pop();
  return out;
}

/** 点の列（閉じた多角形）を縦の線 x＝a で切った [下, 上] */
export function sliceRange(poly, a) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    if ((P[0] - a) * (Q[0] - a) > 0) continue;
    if (Math.abs(Q[0] - P[0]) < 1e-12) { lo = Math.min(lo, P[1], Q[1]); hi = Math.max(hi, P[1], Q[1]); continue; }
    const y = P[1] + (Q[1] - P[1]) * (a - P[0]) / (Q[0] - P[0]); lo = Math.min(lo, y); hi = Math.max(hi, y);
  }
  return lo <= hi ? [lo, hi] : [0, 0];
}

/** 外形のふくらみのふちと縫い線。片面ごとに、上の辺（bulgeTop）・下の辺（bulgeBottom）・外の端（bulgeSide）を、辺の真ん中で外へ出す（正弦の弧・背の折り線と角では 0）。
 *  3 つは別々に決められる（bulge だけ渡すと 3 つとも同じ値）。背の所のつなぎの半径は spineBlend（既定 40 mm）。
 *  角の丸みは、ふくらませた辺どうしのあいだに付ける（両側の辺に接する円弧）。背の所（折り線と面の境）も半径 40 mm の弧でなめらかにつなぐ。
 *  縫い線は、ふちから inset だけ内側の同じ形（角の半径はふちの半径 − inset）。座標は片面ごとの [d, v]：d＝背の折り線からの距離（背の中は負）・v＝下からの高さ。 */
export function bulgeGeom(input = {}) {
  const p = bifoldParams(input), W = p.panelW, H = p.height, ins = p.stitchInset, pitch = p.stitchPitch;
  const one = k => Math.max(0, +p[k] || 0), bT = one('bulgeTop'), bB = one('bulgeBottom'), bS = one('bulgeSide'), b = Math.max(bT, bB, bS);
  const Rs = Math.max(1, +p.spineBlend || 40);
  const rP = Math.max(2, p.corner - 1.2), rIn = rP + 0.6;
  const sn = x => Math.sin(Math.PI * Math.min(1, Math.max(0, x)));
  const arcW = (bb, d) => (d <= 0 || d >= W) ? 0 : bb * sn(d / W), bumpT = d => arcW(bT, d), bumpB = d => arcW(bB, d), side = v => bS * sn(v / H);
  const S = (fn, t0, t1) => { const n = Math.max(3, Math.ceil(Math.abs(t1 - t0) / 1.2)), o = []; for (let i = 0; i <= n; i++) o.push(fn(t0 + (t1 - t0) * i / n)); return o; };
  const fix = (f, x0) => { let x = x0; for (let i = 0; i < 12; i++) x = f(x); return x; };
  /* 角（外の端と下・上の辺の交点）：inset e。topV(d)：上の辺のふくらむ前の高さ */
  const cB = e => { const v = fix(v => e - bumpB(W - e + side(v)), e); return [W - e + side(v), v]; };
  const cT = (e, topV) => { const v = fix(v => topV(W - e + side(v)) - e + bumpT(W - e + side(v)), H - e); return [W - e + side(v), v]; };
  const bot = (e, d0, d1) => S(d => [d, e - bumpB(d)], d0, d1);
  const top = (e, d0, d1, topV) => S(d => [d, topV(d) - e + bumpT(d)], d0, d1);
  const sid = (e, v0, v1) => S(v => [W - e + side(v), v], v0, v1);
  /* 片面のふち一周の半分（背の真ん中 d＝-half の下 → 外の端 → 背の真ん中の上） */
  const halfLoop = (e, half, topV, rB, rT) => {
    const B = cB(e), T = cT(e, topV);
    return joinEdges([bot(e, -half, 0), bot(e, 0, B[0]), sid(e, B[1], T[1]), top(e, T[0], 0, topV), top(e, 0, -half, topV)], [Rs + e, rB - e, rT > 0 ? rT - e : 0, Rs + e]);
  };
  /* 下と外の端の縫い（外装・内装・ポケットを通す）：外の端の vA から下へ、角を回り、底を背の中 2.5 mm まで */
  const rowA = (vA) => { const B = cB(ins); return joinEdges([sid(ins, vA, B[1]), bot(ins, B[0], 0), bot(ins, 0, -2.5)], [rIn - ins, Rs + ins]); };
  /* 外装の上の縫い：背の中 2.5 mm から上の辺を外の端へ、角を回って外の端を vEnd まで下りる */
  const rowB = (vEnd) => { const T = cT(ins, () => H); return joinEdges([top(ins, -2.5, 0, () => H), top(ins, 0, T[0], () => H), sid(ins, T[1], vEnd)], [Rs + ins, p.corner - ins]); };
  return { b, bT, bB, bS, W, H, ins, pitch, rP, rIn, Rs, bumpT, bumpB, side, cB, cT, bot, top, sid, halfLoop, rowA, rowB, S };
}

/** 外装・内装・ポケットのふちと縫い線（立体と型紙で同じもの）。
 *  outer/inner：通しの座標 [s, v]（s＝左の外の端から）。pockets[k]・pocketRows[k]：左の面の [d, v]。rowsA/B：{L, R} 片面の [d, v]。rowT：内装の通しの座標。 */
export function bifoldOutlines(input = {}) {
  const p = bifoldParams(input), G = bulgeGeom(p), W = p.panelW, H = p.height, so = p.spineOut, si = p.spineIn, Lin = 2 * W + si, ins = p.stitchInset;
  const inTopS = s => { const c = (s - Lin / 2) / (Lin / 2); return H - p.innerDrop - p.innerDip * Math.pow(Math.max(0, 1 - c * c), 1.6); }; /* 内装の上の辺（ふくらむ前・通しの座標） */
  const inTopL = d => inTopS(W - d), inTopR = d => inTopS(W + si + d);
  const toS = (pts, side, sp) => pts.map(([d, v]) => [side === 'L' ? W - d : W + sp + d, v]);
  const sheet = (sp, topL, topR, rB, rT) => { const L = toS(G.halfLoop(0, sp / 2, topL, rB, rT), 'L', sp).reverse(), R = toS(G.halfLoop(0, sp / 2, topR, rB, rT), 'R', sp); return [...R, ...L.slice(1, -1)]; };
  const outer = sheet(so, () => H, () => H, p.corner, p.corner), inner = sheet(si, inTopL, inTopR, G.rIn, 0);
  const vA = (topV) => topV(W - ins) + G.bumpT(W - ins) - ins; /* 内装の上の辺の、外の端の縫いの高さ */
  const rowsA = { L: G.rowA(vA(inTopL)), R: G.rowA(vA(inTopR)) };
  const rowsB = { L: G.rowB(vA(inTopL) + p.stitchPitch), R: G.rowB(vA(inTopR) + p.stitchPitch) };
  /* 内装の上の縫い（内装だけ・端から端まで）：通しの座標で、背の所はなめらかに */
  const s0 = ins + 1.4 - G.side(inTopS(ins)), s1 = Lin - s0, tv = s => inTopS(s) - ins + (s <= W ? G.bumpT(W - s) : s >= W + si ? G.bumpT(s - W - si) : 0);
  const rowT = joinEdges([G.S(s => [s, tv(s)], s0, W), G.S(s => [s, tv(s)], W, W + si), G.S(s => [s, tv(s)], W + si, s1)], [G.Rs + ins, G.Rs + ins]);
  /* カードポケット（左の面・[d, v]）：底と外の端はふちから 0.6 mm 内側。口（上の辺）は動かさない */
  const slotTop = (k, u) => p.slotTop - k * p.slotStep - p.slotDip * (1 - bfSmooth(18, 62, u));
  const pockets = [], pocketRows = [];
  for (let k = 0; k < p.slots; k++) {
    const e = 0.6, B = G.cB(e), dT = (() => { let d = W - e; for (let i = 0; i < 12; i++) d = W - e + G.side(slotTop(k, d)); return d; })(), vb0 = e - G.bumpB(e);
    pockets.push(joinEdges([G.S(v => [e, v], slotTop(k, e), vb0), G.bot(e, e, B[0]), G.sid(e, B[1], slotTop(k, dT)), G.S(d => [d, slotTop(k, d)], dT, e)], [G.rP, G.rP, 0, 0], true));
    const Bi = G.cB(ins), dTi = (() => { let d = W - ins; for (let i = 0; i < 12; i++) d = W - ins + G.side(slotTop(k, d) - 2); return d; })();
    pocketRows.push(joinEdges([G.S(v => [ins, v], slotTop(k, ins) - 2, ins - G.bumpB(ins)), G.bot(ins, ins, Bi[0]), G.sid(ins, Bi[1], slotTop(k, dTi) - 2)], [G.rIn - ins, G.rIn - ins]));
  }
  return { G, outer, inner, rowsA, rowsB, rowT, pockets, pocketRows, inTopS, slotTop };
}

/** 閉じた財布の断面（高さの真ん中で、背に直角に切った所）の層と厚み。カードの枚数ごとの厚みの表つき。
 *  layers：下（右の面の外装）→上（左の面の外装）。mouth＝口の側の厚み（層の合計）、spine＝背の側の厚み（背の長さで決まる）。 */
export function bifoldSection(input = {}) {
  const p = bifoldParams(input), tc = p.tCoin, n = p.cards ? cardCount(p) : 0, L = [];
  const add = (name, t, kind, x0 = 0, x1 = p.panelW) => { if (t > 0) L.push({ name, t: +t.toFixed(2), kind, x0, x1 }); };
  add('外装（右の面）', p.tOut, 'outer'); add('内装（右の面）', p.tIn, 'inner');
  if (p.coin) {
    if (p.coinType === 'box') { const tF = p.tCoinFront || tc; add('小銭入れ 底', tc, 'coin', 6, p.panelW - 6); add(`箱の中（小銭・内へ折れたマチ）`, Math.max(0, p.boxDepth - tc - tF), 'space', 6, p.panelW - 6); add('小銭入れ 前板（いちばん高い所）', tF, 'coin', 6, p.panelW - 6); add('小銭入れ ふた', tc, 'coin', 6, p.panelW - 6); }
    else { add('小銭入れ 背板', tc, 'coin', 3, p.panelW - 3); add('マチ（閉じて折れた所）', p.coinClosedTop, 'space', 3, p.panelW - 3); add('小銭入れ 前板', p.tCoinFront || tc, 'coin', 3, p.panelW - 3); add('小銭入れ かぶせ', tc, 'coin', 3, p.panelW - 3); }
  }
  add('すき間（ふたと前板の間・中身のゆとり）', p.coin ? 2.1 : 0.3, 'gap', 6, p.panelW - 6); /* 閉じきれるかの計算（closeLimit）に入れているゆとりと同じ */
  const cu0 = (p.panelW - 85.6) / 2;
  for (let k = p.slots - 1; k >= 0; k--) { add(`カードポケット ${p.slots - k} 段目`, (p.tPockets && p.tPockets[k]) || p.tPocket, 'pocket', 0.6, p.panelW - 0.6); if (n) add(`カード ${n} 枚（${p.slots - k} 段目）`, n * 0.78, 'card', cu0, cu0 + 85.6); }
  add('内装（左の面）', p.tIn, 'inner'); add('外装（左の面）', p.tOut, 'outer');
  const mouth = +L.reduce((a, b) => a + b.t, 0).toFixed(1);
  const flat = bifoldMesh(input, Math.PI).info, spine = flat.closeDeg >= 179 ? flat.closedThickness : null;
  const rows = [];
  for (let c = 0; c <= 5; c++) {
    const q = { ...input, cards: c > 0, cardsPerSlot: c }, sec = c === n && p.cards ? null : bifoldSectionLite(q);
    const m = sec ? sec : mouth, info = bifoldMesh(q, Math.PI).info;
    rows.push({ cards: c, total: c * p.slots, mouth: m, closes: info.closeDeg >= 179, openDeg: +(180 - info.closeDeg).toFixed(0), needSpine: info.closeDeg >= 179 ? null : fitSpine(q) });
  }
  return { layers: L, mouth, spine, spineR: flat.spineR, rows, cardsPerSlot: n, slots: p.slots, spineOut: p.spineOut };
}
/** 層の合計だけ（表のため） */
function bifoldSectionLite(input) {
  const p = bifoldParams(input), tc = p.tCoin, n = p.cards ? cardCount(p) : 0;
  let t = 2 * (p.tOut + p.tIn);
  if (p.coin) t += p.coinType === 'box' ? p.boxDepth + tc : tc + p.coinClosedTop + (p.tCoinFront || tc) + tc;
  t += p.coin ? 2.1 : 0.3;
  for (let k = 0; k < p.slots; k++) t += ((p.tPockets && p.tPockets[k]) || p.tPocket) + n * 0.78;
  return +t.toFixed(1);
}

export function bifoldChecks(input = {}) {
  const p = bifoldParams(input), out = [];
  const side = (p.panelW - 2 * (p.stitchInset + 0.5) - 85.6) / 2;
  out.push({ label: 'カードの横のゆとり（片側・縫い線の内側）', value: side.toFixed(1) + ' mm', ok: side >= 0.5 });
  if (p.slots) {
    const topCard = p.slotTop - Math.min(p.slotDepth, p.slotTop - 4) + 54, Lin = 2 * p.panelW + p.spineIn, sNear = (p.panelW + 85.6) / 2, c = (sNear - Lin / 2) / (Lin / 2);
    const innerTop = p.height - p.innerDrop - p.innerDip * Math.pow(Math.max(0, 1 - c * c), 1.6); /* カードの背の側の端での内装の口の高さ */
    out.push({ label: 'いちばん上のカードの上と内装の口の差（背の側）', value: (innerTop - topCard).toFixed(1) + ' mm', ok: innerTop - topCard >= 0 });
    const lowBottom = p.slotTop - (p.slots - 1) * p.slotStep - Math.min(p.slotDepth, p.slotTop - (p.slots - 1) * p.slotStep - 4);
    out.push({ label: 'いちばん下のポケットの底（下の辺から）', value: lowBottom.toFixed(1) + ' mm', ok: lowBottom >= 3 });
  }
  const hit = snapOverCards(p);
  if (hit.length) out.push({ label: '閉じるとホックの頭がカードに当たる', value: hit.map(h => h.name).join('・') + '（カードやポケットに丸い跡がつくおそれ）', ok: false, warn: true, kind: 'snap' });   /* 手本の作りでも当たるので、赤い ✗ でなく黄色の「注意」にする（事業主の決定 2026-12-15） */
  return out;
}

/* ---------- 小さなベクトル ---------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vMul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const bfClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const bfSmooth = (a, b, x) => { const t = bfClamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- 三角形のたまり場（材料ごと） ---------- */
export class MeshBuilder {
  constructor() { this.groups = new Map(); }
  group(mat) { let g = this.groups.get(mat); if (!g) { g = { mat, P: [], N: [], U: [] }; this.groups.set(mat, g); } return g; }
  tri(mat, a, b, c) { const g = this.group(mat); for (const v of [a, b, c]) { g.P.push(v.p[0], v.p[1], v.p[2]); g.N.push(v.n[0], v.n[1], v.n[2]); g.U.push(v.u[0], v.u[1]); } }
  quad(mat, a, b, c, d) { this.tri(mat, a, b, c); this.tri(mat, a, c, d); }
  result() { return [...this.groups.values()].filter(g => g.P.length); }
}

/** 列の位置：a0〜a1 を step ごと。dense の範囲（[x0, x1, step]）は細かく。 */
export function columns(a0, a1, step, dense = []) {
  const set = new Set([a0, a1]);
  for (let a = a0; a < a1; a += step) set.add(+a.toFixed(4));
  for (const [x0, x1, st] of dense) for (let a = Math.max(a0, x0); a <= Math.min(a1, x1) + 1e-9; a += st) set.add(+a.toFixed(4));
  return [...set].filter(a => a >= a0 - 1e-9 && a <= a1 + 1e-9).sort((x, y) => x - y);
}
/** 角のある折れ線の、内側の角を半径 r で丸める（縫い線を角の丸みに沿わせる） */
export function filletPath(pts, r) {
  if (!(r > 0.3)) return pts; const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const P = pts[i], A = pts[i - 1], B = pts[i + 1];
    const la = Math.hypot(A[0] - P[0], A[1] - P[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const d1 = [(A[0] - P[0]) / la, (A[1] - P[1]) / la], d2 = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
    const th = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])));
    if (th > 3.1 || th < 0.05) { out.push(P); continue; }
    const t = Math.min(r / Math.tan(th / 2), la * 0.49, lb * 0.49), rr = t * Math.tan(th / 2);
    const bis = [d1[0] + d2[0], d1[1] + d2[1]], bl = Math.hypot(bis[0], bis[1]), cd = rr / Math.sin(th / 2);
    const C = [P[0] + bis[0] / bl * cd, P[1] + bis[1] / bl * cd];
    const T1 = [P[0] + d1[0] * t, P[1] + d1[1] * t], T2 = [P[0] + d2[0] * t, P[1] + d2[1] * t];
    let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]);
    while (a2 - a1 > Math.PI) a2 -= 2 * Math.PI; while (a1 - a2 > Math.PI) a2 += 2 * Math.PI;
    for (let k = 0; k <= 6; k++) { const a = a1 + (a2 - a1) * k / 6; out.push([C[0] + rr * Math.cos(a), C[1] + rr * Math.sin(a)]); }
  }
  out.push(pts[pts.length - 1]); return out;
}

/** 角の丸い長方形の、列 a での [下, 上]。corners：{bl, br, tl, tr} の半径 */
export function roundRange(a, a0, a1, b0, b1, r) {
  const R = typeof r === 'number' ? { bl: r, br: r, tl: r, tr: r } : r;
  const cut = (rad, d) => (rad > 0 && d < rad) ? rad - Math.sqrt(Math.max(0, rad * rad - (rad - d) * (rad - d))) : 0;
  const dl = a - a0, dr = a1 - a;
  return [b0 + Math.max(cut(R.bl, dl), cut(R.br, dr)), b1 - Math.max(cut(R.tl, dl), cut(R.tr, dr))];
}

/**
 * 革 1 枚の板（厚みつき）。列 a ごとに b の範囲 [lo(a), hi(a)]、厚み方向 w は w0〜w0+t。
 * map(a, b, w) → [x, y, z]。表・裏・ふち（コバ）を作る。ふちの法線は表裏へ少し寄せて、丸く磨いたコバに見せる。
 */
export function slab(mb, { cols, lo, hi, rows = 8, t, w0 = 0, map, mat, edgeMat = mat, round = 0.85 }) {
  const n = cols.length, R = rows;
  const B = (i, j) => { const a = cols[i], l = lo(a), h = hi(a); return l + (h - l) * j / R; };
  const faceN = (a, b, w) => {
    const e = 0.05, p = map(a, b, w);
    const da = sub(map(a + e, b, w), map(a - e, b, w)), db = sub(map(a, b + e, w), map(a, b - e, w));
    let nn = nrm(vCross(da, db)); const up = sub(map(a, b, w + e), p); if (vDot(nn, up) < 0) nn = vMul(nn, -1); return nn;
  };
  const top = [], bot = [];
  for (let i = 0; i < n; i++) {
    top.push([]); bot.push([]);
    for (let j = 0; j <= R; j++) {
      const a = cols[i], b = B(i, j), nT = faceN(a, b, w0 + t);
      top[i].push({ p: map(a, b, w0 + t), n: nT, u: [a, b] });
      bot[i].push({ p: map(a, b, w0), n: vMul(faceN(a, b, w0), -1), u: [a, b] });
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < R; j++) {
    mb.quad(mat, top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1]);
    mb.quad(mat, bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j]);
  }
  const wall = (A0, A1, B0, B1, inA, inB, along) => { /* A＝表側の 2 点、B＝裏側の 2 点。in＝内側の点（外向きを決める） */
    const out = (p, q, inner, nf) => { let o = sub(p.p, inner.p); o = sub(o, vMul(nf, vDot(o, nf))); return nrm(o); };
    const oa = out(A0, A1, inA, A0.n), ob = out(A1, A0, inB, A1.n);
    const v = (P, o, nf, s, side) => ({ p: P.p, n: nrm(addv(o, vMul(nf, side * round))), u: [s, side > 0 ? t : 0] });
    mb.quad(edgeMat, v(A0, oa, A0.n, along[0], 1), v(A1, ob, A1.n, along[1], 1), v(B1, ob, A1.n, along[1], -1), v(B0, oa, A0.n, along[0], -1));
  };
  for (let i = 0; i < n - 1; i++) {
    wall(top[i][0], top[i + 1][0], bot[i][0], bot[i + 1][0], top[i][1], top[i + 1][1], [cols[i], cols[i + 1]]);
    wall(top[i][R], top[i + 1][R], bot[i][R], bot[i + 1][R], top[i][R - 1], top[i + 1][R - 1], [cols[i], cols[i + 1]]);
  }
  for (const [i, k] of [[0, 1], [n - 1, n - 2]]) {
    if (hi(cols[i]) - lo(cols[i]) < 1e-3) continue;
    for (let j = 0; j < R; j++) wall(top[i][j], top[i][j + 1], bot[i][j], bot[i][j + 1], top[k][j], top[k][j + 1], [B(i, j), B(i, j + 1)]);
  }
}

/** 縫い目：点の列（[a,b]）に沿って、斜めの糸の粒を表面 w に置く。map は板と同じ。outSign：+1＝w の増える側へ盛る、-1＝反対側 */
export function stitches(mb, { pts, pitch, map, w, outSign = 1, mat = 'thread', slant = 0.45 }) {
  const path = []; let acc = 0;
  for (let i = 0; i < pts.length; i++) { if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); path.push(acc); }
  const total = acc; if (total < pitch) return;
  const at = s => { let i = 1; while (i < path.length - 1 && path[i] < s) i++; const k = (s - path[i - 1]) / ((path[i] - path[i - 1]) || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; };
  const count = Math.max(1, Math.round(total / pitch)), step = total / count;
  for (let k = 0; k < count; k++) {
    const s0 = k * step + step * 0.12, s1 = (k + 1) * step - step * 0.12;
    const A = at(s0), Bp = at(s1), mid = at((s0 + s1) / 2);
    const P0 = map(A[0], A[1], w), P1 = map(Bp[0], Bp[1], w), PM = map(mid[0], mid[1], w);
    const up = vMul(nrm(sub(map(mid[0], mid[1], w + 0.05 * outSign), PM)), 1);
    let dir = sub(P1, P0); const len = Math.hypot(...dir) || 1; dir = vMul(dir, 1 / len);
    let side = nrm(vCross(up, dir));
    const d2 = nrm(addv(dir, vMul(side, slant))); side = nrm(vCross(up, d2)); const half = len * 0.5;
    const c = addv(PM, vMul(up, 0.02)), wd = 0.32, ht = 0.3;
    const corner = (sa, sw, h) => addv(addv(addv(c, vMul(d2, sa * half)), vMul(side, sw * wd)), vMul(up, h));
    const pT = [corner(-1, -1, ht * 0.5), corner(1, -1, ht * 0.5), corner(1, 1, ht * 0.5), corner(-1, 1, ht * 0.5)];
    const ridge = [addv(addv(c, vMul(d2, -half * 0.9)), vMul(up, ht)), addv(addv(c, vMul(d2, half * 0.9)), vMul(up, ht))];
    const V = (p, n) => ({ p, n, u: [0, 0] });
    mb.quad(mat, V(pT[0], nrm(addv(up, vMul(side, -1.2)))), V(pT[1], nrm(addv(up, vMul(side, -1.2)))), V(ridge[1], up), V(ridge[0], up));
    mb.quad(mat, V(ridge[0], up), V(ridge[1], up), V(pT[2], nrm(addv(up, vMul(side, 1.2)))), V(pT[3], nrm(addv(up, vMul(side, 1.2)))));
    mb.tri(mat, V(pT[0], nrm(addv(up, vMul(d2, -1)))), V(ridge[0], up), V(pT[3], nrm(addv(up, vMul(d2, -1)))));
    mb.tri(mat, V(pT[1], nrm(addv(up, d2))), V(pT[2], nrm(addv(up, d2))), V(ridge[1], up));
  }
}

/* ---------- 折り：背の曲がり方 ---------- */
/**
 * theta：開き具合（0＝平らに開く・π＝閉じる）。右の面は動かさない。
 * 内装の裏面（外装に接する面）を基準の線にする。背の内装は長さ 23 の円弧、外装は同じ両端を結ぶ長さ 28 の線で、余りは外へふくらむ。
 */
export function foldFrame(p, theta) {
  /* 背は 1 本のなめらかな円弧（曲がり方は背の全体で同じ）。中身が厚くて閉じきれないときは、呼ぶ側が theta を π より小さくして、口の側が少し開く */
  const half = p.spineIn / 2, k = theta / p.spineIn;
  const arc = d => {
    if (k < 1e-6) return { x: half - d, z: 0, nx: 0, nz: 1, tx: -1, tz: 0 };
    const ph = d * k; return { x: half - Math.sin(ph) / k, z: (1 - Math.cos(ph)) / k, nx: Math.sin(ph), nz: Math.cos(ph), tx: -Math.cos(ph), tz: Math.sin(ph) };
  };
  const E = arc(p.spineIn);
  /* 外装の背：内装の弧に沿って、A·sin(πτ) だけ外（法線の反対）へふくらませ、長さを外装の背に合わせる */
  const N = 160;
  const curveFor = A => { const pts = []; for (let i = 0; i <= N; i++) { const tau = i / N, q = arc(tau * p.spineIn), b = A * Math.sin(Math.PI * tau); pts.push([q.x - q.nx * b, q.z - q.nz * b]); } return pts; };
  const lenOf = pts => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
  let lo = 0, hiA = 30;
  for (let it = 0; it < 50; it++) { const m = (lo + hiA) / 2; if (lenOf(curveFor(m)) < p.spineOut) lo = m; else hiA = m; }
  const oc = curveFor(lo), cum = [0]; for (let i = 1; i < oc.length; i++) cum.push(cum[i - 1] + Math.hypot(oc[i][0] - oc[i - 1][0], oc[i][1] - oc[i - 1][1]));
  const outer = d => { /* d＝右の面の端から背に沿った長さ（0〜spineOut） */
    const s = bfClamp(d, 0, cum[cum.length - 1]); let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), x = oc[i - 1][0] + (oc[i][0] - oc[i - 1][0]) * f, z = oc[i - 1][1] + (oc[i][1] - oc[i - 1][1]) * f;
    const tx = oc[i][0] - oc[i - 1][0], tz = oc[i][1] - oc[i - 1][1], l = Math.hypot(tx, tz) || 1;
    const q = arc((i - 1 + f) / N * p.spineIn); let nx = tz / l, nz = -tx / l; if (nx * q.nx + nz * q.nz < 0) { nx = -nx; nz = -nz; }
    return { x, z, nx, nz };
  };
  const panel = side => side === 'R' ? { ox: half, oz: 0, ux: 1, uz: 0, nx: 0, nz: 1 } : { ox: E.x, oz: E.z, ux: E.tx, uz: E.tz, nx: E.nx, nz: E.nz };
  return { arc, outer, panel, bulge: lo, theta, rho: k > 1e-6 ? 1 / k : Infinity };
}
/** 面の上の部品の位置：u＝背の端から外へ、v＝高さ、w＝内装の表から上（面の法線の向き） */
function panelMap(F, p, side) {
  const P = F.panel(side), base = p.tIn;
  return (u, v, w) => [P.ox + P.ux * u + P.nx * (base + w), v, P.oz + P.uz * u + P.nz * (base + w)];
}

/** 閉じきれる角度：左の面の中身（厚み hL）の下の面が、右の面の中身（厚み hR）に当たらない最大の角度（π まで） */
export function closeLimit(p, hL, hR) {
  const W = p.panelW, zR = p.tIn + hR;
  for (let th = Math.PI; th > Math.PI / 2; th -= 0.005) {
    const F = foldFrame(p, th), P = F.panel('L'), R = F.panel('R'); let ok = true;
    for (let u = 3; u <= W - 3 && ok; u += 2) {
      const x = P.ox + P.ux * u + P.nx * (p.tIn + hL), z = P.oz + P.uz * u + P.nz * (p.tIn + hL);
      if (x > R.ox + 3 && x < R.ox + W - 3 && z < zR + 0.3) ok = false;
    }
    if (ok) return th;
  }
  return Math.PI / 2;
}

/** 中身の厚み：左の面（ポケット＋カード）と右の面（小銭入れ。かぶせ型は閉じるとマチが折れて薄くなる・箱型はふたを閉じた高さ） */
function contentHeights(p) {
  const hL = Array.from({ length: p.slots }, (_, k) => (p.tPockets && p.tPockets[k]) || p.tPocket).reduce((a, b) => a + b, 0) + (p.cards ? p.slots * cardCount(p) * 0.78 : 0);
  const box = p.coinType === 'box', Rr0 = (p.coinClosedTop + p.tCoin * 2 + 1.2) / 2;
  return { hL, hR: !p.coin ? 0 : box ? p.boxDepth + p.tCoin + 0.6 : 2 * Rr0 + p.tCoin + 0.6 };
}
/** 閉じきれる（179.5° 以上）いちばん短い外装の背の長さ。内装の背は 5 mm 短い。今の長さで閉じきれるなら今の長さ */
export function fitSpine(input = {}) {
  const p0 = bifoldParams(input), { hL, hR } = contentHeights(p0);
  for (let so = p0.spineOut; so <= 90; so += 0.5) {
    const p = { ...p0, spineOut: so, spineIn: Math.max(8, so - (p0.spineOut - p0.spineIn)) };
    if (closeLimit(p, hL, hR) >= Math.PI * 179.5 / 180) return so;
  }
  return null;
}

/** ホック：板の map の点 (a, s) の外側の面（w＝0 の側）に半球の頭を置く */
export function snapDome(mb, mapFlap, cu, sSnap) {
  const C = mapFlap(cu, sSnap, 0), out = nrm(sub(mapFlap(cu, sSnap, -0.1), C));
  const ex = nrm(sub(mapFlap(cu + 0.1, sSnap, 0), C)), ey = nrm(vCross(out, ex));
  const ring = 28, rr = 4.6, hh = 1.6, V = (q, n) => ({ p: q, n, u: [0, 0] });
  for (let i = 0; i < ring; i++) {
    const a0 = i / ring * 2 * Math.PI, a1 = (i + 1) / ring * 2 * Math.PI;
    for (let j = 0; j < 6; j++) {
      const r0 = rr * (1 - j / 6), r1 = rr * (1 - (j + 1) / 6), h0 = hh * Math.sqrt(1 - Math.pow(r0 / rr, 2) * 0.85), h1 = hh * Math.sqrt(1 - Math.pow(r1 / rr, 2) * 0.85);
      const P = (r, a, h) => addv(addv(addv(C, vMul(ex, r * Math.cos(a))), vMul(ey, r * Math.sin(a))), vMul(out, h + 0.1));
      const Nn = (r, a) => nrm(addv(vMul(out, 1), addv(vMul(ex, Math.cos(a) * r / rr * 0.9), vMul(ey, Math.sin(a) * r / rr * 0.9))));
      mb.quad('metal', V(P(r0, a0, h0), Nn(r0, a0)), V(P(r0, a1, h0), Nn(r0, a1)), V(P(r1, a1, h1), Nn(r1, a1)), V(P(r1, a0, h1), Nn(r1, a0)));
    }
    const Pb = (a, h) => addv(addv(addv(C, vMul(ex, rr * Math.cos(a))), vMul(ey, rr * Math.sin(a))), vMul(out, h));
    const ns = a => nrm(addv(vMul(ex, Math.cos(a)), vMul(ey, Math.sin(a))));
    mb.quad('metal', V(Pb(a0, 0), ns(a0)), V(Pb(a1, 0), ns(a1)), V(Pb(a1, hh * Math.sqrt(0.15) + 0.1), ns(a1)), V(Pb(a0, hh * Math.sqrt(0.15) + 0.1), ns(a0)));
  }
}

/** 線をたどる道（亀）：直進 { len } と、左回りの曲がり { turn（ラジアン）, r } を順につなぐ。at(s) → [y, z, ny, nz]（n＝進む向きの左＝面の内側） */
function turtle(y0, z0, dir0, steps) {
  const segs = []; let y = y0, z = z0, d = dir0, s = 0;
  for (const st of steps) {
    if (st.len != null) { const L = Math.max(0, st.len); segs.push({ s0: s, s1: s + L, k: 'l', y, z, d }); y += L * Math.cos(d); z += L * Math.sin(d); s += L; }
    else { const r = st.r, L = Math.abs(st.turn) * r, cy = y - r * Math.sin(d), cz = z + r * Math.cos(d); segs.push({ s0: s, s1: s + L, k: 'a', cy, cz, r, d }); d += st.turn; y = cy + r * Math.sin(d); z = cz - r * Math.cos(d); s += L; }
  }
  const at = q => {
    const g = segs.find(e => q <= e.s1 + 1e-9) || segs[segs.length - 1], u = q - g.s0;
    if (g.k === 'l') return [g.y + u * Math.cos(g.d), g.z + u * Math.sin(g.d), -Math.sin(g.d), Math.cos(g.d)];
    const dd = g.d + u / g.r; return [g.cy + g.r * Math.sin(dd), g.cz - g.r * Math.cos(dd), -Math.sin(dd), Math.cos(dd)];
  };
  return { at, len: s, end: { y, z, d }, marks: segs.map(e => e.s1) };
}

/**
 * 箱型の小銭入れ（コインボックスリフィルと同じ作り）の形。立体・型紙・ホックの位置で同じものを使う。
 *  部品：底〜背〜ふた（一続き）／前板（別。下の端を底の前の端に重ねて縫う・口は真ん中が高い）／左右のマチ（両わきと下を外へ折って縫う）。
 *  箱の座標：x＝箱の長さ（ふたの折り線に沿う）、y＝底の前の端から奥へ、z＝内装の上から。閉じたとき（ふたをホックで留めた姿）で作る：
 *  前板と背は内へ倒れ、マチは内へ V に折れる。高さ boxDepth＝内装の上から前板のいちばん高い所の上の面まで。
 *  v：x＝面の幅の向き・y＝下の辺から上へ（ふたは上から下へかぶさる）／h：x＝高さの向き・y＝背の側から外の端へ（ふたは外の端から背の側へ）。
 */
export function boxGeom(input = {}) {
  const p = bifoldParams(input), W = p.panelW, H = p.height, hz = p.boxDir === 'h';
  const tc = p.tCoin, tF = p.tCoinFront || tc, tG = p.tGusset || 0.6, ins = p.stitchInset, rP = Math.max(2, p.corner - 1.2);
  const D = Math.max(tc + tF + 4, p.boxDepth), xA = 6, xB = (hz ? H : W) - 6, L = xB - xA, yE = 7, bnd = 2 * ins;
  /* 壁の高さはコインボックスリフィルと同じ（前板の壁 33.7・背 26.1 → マチ 29.1／25.6）。閉じた高さとは切り離す：開けたときに深い器になり、大きく開けても小銭がこぼれない（閉じるとマチが真ん中で内へ折れて薄くなる・2026-12-14 事業主決定A） */
  const Hf = Math.max(33.7, D + 12), Hb = Math.max(26.1, D + 6), tabH = +(L * 0.09).toFixed(1), gap = 4, rb = 1.5, gm = 5;
  /* 前板の口：真ん中が tabH 高い（手本のコインボックスと同じ比率：平らな所は長さの ±15.6 %、移り変わりは 9.5 %） */
  const xc = (xA + xB) / 2, fw = L * 0.156, tw = L * 0.095;
  const tab = x => { const d = Math.abs(x - xc); return d <= fw ? tabH : d >= fw + tw ? 0 : tabH * (1 - bfSmooth(fw, fw + tw, d)); };
  /* 前板の倒れ：いちばん高い所（口の真ん中）の上の面が D になる角 */
  let af = 0.3; for (let i = 0; i < 30; i++) af = Math.asin(bfClamp((D - tc - tF * Math.cos(af)) / (Hf + tabH), 0.05, 0.99));
  const front = turtle(yE, tc, 0, [{ len: bnd }, { turn: af, r: 1 }, { len: Hf + tabH + 2 }]), sHinge = bnd + af / 2;
  const frontTop = x => bnd + af + Hf + tab(x);
  /* 前板の上の面の線（立ち上がった所）：O + t·u */
  const c = Math.cos(af), s = Math.sin(af), O = [yE + bnd + (tF + tc) * -s, tc + (tF + tc) * c], zTop = D + tc;
  const tX = (zTop - O[1]) / s, X = [O[0] + tX * c, zTop], T3 = rb * Math.tan(af / 2);
  const tStud = 0.4 * Hf, tEnd = tStud - 8;
  /* 背の倒れ：背の上でふたが水平になる高さが zTop になる角（二分法） */
  const backTo = (Lf, ab) => turtle(yE, 0, 0, [{ len: Lf }, { turn: Math.PI - ab, r: rb }, { len: Hb }, { turn: ab, r: rb }]).end;
  const solveAb = Lf => { let lo = 0.05, hi = Math.PI / 2; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (backTo(Lf, m).z < zTop) lo = m; else hi = m; } return (lo + hi) / 2; };
  let Lf = bnd + Hf + Hb, ab = solveAb(Lf);
  for (let i = 0; i < 3; i++) { const Y = backTo(Lf, ab), gl = Y.y - X[0] - T3; Lf += gap - gl; ab = solveAb(Lf); }
  const Y = backTo(Lf, ab), gl = Math.max(0.5, Y.y - X[0] - T3), lidRest = Math.max(4, (tX - T3) - tEnd);
  const base = turtle(yE, 0, 0, [{ len: Lf }, { turn: Math.PI - ab, r: rb }, { len: Hb }, { turn: ab, r: rb }, { len: gl }, { turn: af, r: rb }, { len: lidRest }]);
  const [m1, m2, m3, m4, m5, m6] = base.marks, Lbase = base.len, sSock = Lbase - 8;
  /* 底の板の形（x ごとの [s の下, 上]）：手前の角は丸く、ふたの先は両わきを 5 mm 細くする（手本どおり） */
  const taper = 13, tin = 5;
  const baseLoHi = x => { const e = Math.min(x - xA, xB - x), r = roundRange(x, xA, xB, 0, Lbase, { bl: rP, br: rP, tl: 0, tr: 0 }); const cut = e >= tin ? 0 : taper * (1 - e / tin); return [r[0], Lbase - cut - (e < 1.2 ? 1.2 - e : 0)]; };
  const frontLoHi = x => [roundRange(x, xA, xB, 0, 99, { bl: rP, br: rP, tl: 0, tr: 0 })[0], frontTop(x)];
  /* マチ（平らな形・y は上向き）：真ん中の板は底の奥行き Wc × 高さ、両わき 5 mm は前板と背へ外へ折り、下の 5 mm（両わきより 5 mm 内側）は底へ外へ折る */
  const Wc = Lf - bnd, HgF = Hf - 4.6, HgB = Hb - 0.5, Wg = Wc + 2 * gm;
  const gTop = xg => xg <= gm ? HgF : xg >= gm + Wc ? HgB : HgF + (HgB - HgF) * bfSmooth(0, 1, (xg - gm) / Wc);
  return { p, hz, tc, tF, tG, ins, rP, D, xA, xB, L, xc, yE, bnd, Hf, Hb, tabH, tab, af, ab, Lf, front, frontTop, sHinge, base, Lbase, sSock, sBackFold: m1 + (m2 - m1) / 2, sBackWall: m2, sWallTop: m3, sLidTop: m4 + (m5 - m4) / 2, sLidFold: m5 + (m6 - m5) / 2,
    sStudF: bnd + af + tStud, studXs: [xA + 0.19 * L, xB - 0.19 * L], baseLoHi, frontLoHi, gm, Wc, HgF, HgB, Wg, gTop, taper, tin };
}
/** 箱の座標 (x, y) → 右の面の (u, v) */
export function boxUV(G, x, y) { return G.hz ? { u: y, v: x } : { u: x, v: y }; }

function boxCoin(mb, p, F, rP) {
  const G = boxGeom(p), R = panelMap(F, p, 'R'), { tc, tF, tG, ins, xA, xB, gm } = G, pitch = p.stitchPitch;
  const Bw = (x, y, z) => G.hz ? R(y, x, z) : R(x, y, z);
  const on = (path, x, s, w) => { const q = path.at(s); return Bw(x, q[0] + q[2] * w, q[1] + q[3] * w); };
  const mapBase = (x, s, w) => on(G.base, x, s, w), mapFront = (x, s, w) => on(G.front, x, s, w);
  const dense = [[xA, xA + 8, 0.6], [xB - 8, xB, 0.6]];
  /* 底〜背〜ふた（道は外の面・厚みは箱の内へ） */
  slab(mb, { cols: columns(xA, xB, 3, dense), lo: x => G.baseLoHi(x)[0], hi: x => G.baseLoHi(x)[1], rows: 90, t: tc, w0: 0, map: mapBase, mat: 'coinFlap', edgeMat: 'edge:coinFlap' });
  /* 前板（道は内の面＝下・厚みは外へ）。口は真ん中が高い */
  slab(mb, { cols: columns(xA, xB, 2, [...dense, [G.xc - G.L * 0.26, G.xc + G.L * 0.26, 0.8]]), lo: x => G.frontLoHi(x)[0], hi: x => G.frontLoHi(x)[1], rows: 30, t: tF, w0: 0, map: mapFront, mat: 'coinFront', edgeMat: 'edge:coinFront' });
  /* マチ：左右。真ん中の板は前板と背のあいだで内へ V に折れる。両わきと下の 5 mm は外へ折って前板・背・底に重ねる */
  const Pf = h => { const q = G.front.at(G.sHinge + h); return [q[0] - q[2] * 0.05, q[1] - q[3] * 0.05]; };
  const Pb = h => { const q = G.base.at(G.sBackFold + h); return [q[0] + q[2] * (tc + 0.05), q[1] + q[3] * (tc + 0.05)]; };
  const fT = Pf(G.HgF), bT = Pb(G.HgB), gtop = Math.hypot(fT[0] - bT[0], fT[1] - bT[1]), dent = Math.min(G.L / 2 - 8, Math.sqrt(Math.max(0, (G.Wc / 2) ** 2 - (gtop / 2) ** 2)));
  for (const [xw, inw] of [[xA + gm, 1], [xB - gm, -1]]) {
    const gp = (a, h, w) => { const hr = bfClamp(h / G.gTop(gm + a * G.Wc), 0, 1), f = Pf(hr * G.HgF), b = Pb(hr * G.HgB), dx = dent * hr * (1 - Math.abs(2 * a - 1)); return Bw(xw + inw * (dx - w), f[0] + (b[0] - f[0]) * a, f[1] + (b[1] - f[1]) * a); };
    slab(mb, { cols: columns(0, 1, 0.04, [[0.4, 0.6, 0.01]]), lo: () => 0.3, hi: a => G.gTop(gm + a * G.Wc), rows: 10, t: tG, w0: 0, map: gp, mat: 'coinGusset', edgeMat: 'edge:coinGusset' });
    const xo = inw > 0 ? [xA + 0.3, xw] : [xw, xB - 0.3];
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => G.sHinge + 0.6, hi: () => G.sHinge + G.HgF, rows: 8, t: tG, w0: -tG, map: mapFront, mat: 'coinGusset', edgeMat: 'edge:coinGusset' });
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => G.sBackFold + 0.8, hi: () => G.sBackFold + G.HgB, rows: 8, t: tG, w0: tc, map: mapBase, mat: 'coinGusset', edgeMat: 'edge:coinGusset' });
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => G.bnd + 0.4, hi: () => G.Lf - 0.6, rows: 10, t: tG, w0: tc, map: mapBase, mat: 'coinGusset', edgeMat: 'edge:coinGusset' });
  }
  /* 縫い目：底の両わきと手前（前板の重ね・マチの下・背まで）／前板の両わき（マチの両わきと） */
  const r0 = Math.max(0.5, rP + 0.6 - ins), sTopB = G.sBackFold + G.HgB - 2.2;
  stitches(mb, { pts: filletPath([[xA + ins, sTopB], [xA + ins, ins], [xB - ins, ins], [xB - ins, sTopB]], r0), pitch, map: mapBase, w: 0, outSign: -1 });
  stitches(mb, { pts: filletPath([[xA + ins, G.bnd + 0.2], [xA + ins, ins], [xB - ins, ins], [xB - ins, G.bnd + 0.2]], r0), pitch, map: mapFront, w: tF, outSign: 1 });
  for (const xs of [xA + ins, xB - ins]) stitches(mb, { pts: [[xs, G.sHinge + G.HgF - 2.2], [xs, G.sHinge + ins]], pitch, map: mapFront, w: tF, outSign: 1 });
  for (const xs of G.studXs) snapDome(mb, mapBase, xs, G.sSock);
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function bifoldMesh(input = {}, theta = 0.9) {
  const p = bifoldParams(input), rP = Math.max(2, p.corner - 1.2); /* 内側のパーツの角：外装の角より、縫い代の分だけ小さく */
  /* 小銭入れは閉じるとマチが折れて薄くなる（空のとき）。閉じきれる角度は、いちばん薄くなったときの厚みで決める */
  const { hL, hR } = contentHeights(p);
  const cf = Math.pow(bfClamp(theta, 0, Math.PI) / Math.PI, 2), dTop = p.coinDepthTop + (p.coinClosedTop - p.coinDepthTop) * cf, dBot = p.coinDepthBottom + (p.coinClosedBottom - p.coinDepthBottom) * cf;
  const thetaMax = closeLimit(p, hL, hR);
  const F = foldFrame(p, bfClamp(theta, 0, Math.PI) / Math.PI * thetaMax);
  const mb = new MeshBuilder(), W = p.panelW, H = p.height, si = p.spineIn, so = p.spineOut;
  const ins = p.stitchInset, pitch = p.stitchPitch;

  /* 外装（main）：s＝0〜215、w＝-tOut〜0（外側の面が w=-tOut） */
  const Lout = 2 * W + so;
  const mapOut = (s, v, w) => {
    if (s >= W + so) { const P = F.panel('R'), u = s - (W + so); return [P.ox + P.ux * u + P.nx * w, v, P.oz + P.uz * u + P.nz * w]; }
    if (s <= W) { const P = F.panel('L'), u = W - s; return [P.ox + P.ux * u + P.nx * w, v, P.oz + P.uz * u + P.nz * w]; }
    const q = F.outer((W + so) - s); return [q.x + q.nx * w, v, q.z + q.nz * w];
  };
  /* ふち（外装・内装・ポケット）と縫い線は bifoldOutlines（型紙と同じ計算）。外形のふくらみ・角の丸み・背の所のつなぎもここで決まる */
  const OL = bifoldOutlines(p), bulge = OL.G.b > 0, ext = P => { const xs = P.map(q => q[0]); return [Math.min(...xs), Math.max(...xs)]; };
  const polySlab = (poly, extra) => { const [a0, a1] = ext(poly); return { cols: columns(a0, a1, bulge ? 2 : 4, [[a0, a0 + p.corner + 1, 0.4], [a1 - p.corner - 1, a1, 0.4], ...(extra || [])]), lo: a => sliceRange(poly, a)[0], hi: a => sliceRange(poly, a)[1] }; };
  slab(mb, { ...polySlab(OL.outer, [[W - 1, W + so + 1, 0.7]]), rows: 10, t: p.tOut, w0: -p.tOut, map: mapOut, mat: 'outer', edgeMat: 'edge:outer' });

  /* 内装（sub）：s＝0〜210、上は外装より innerDrop 低く、真ん中がさらに innerDip 下がる */
  const Lin = 2 * W + si;
  const mapIn = (s, v, w) => {
    if (s >= W + si) { const P = F.panel('R'), u = s - (W + si); return [P.ox + P.ux * u + P.nx * w, v, P.oz + P.uz * u + P.nz * w]; }
    if (s <= W) { const P = F.panel('L'), u = W - s; return [P.ox + P.ux * u + P.nx * w, v, P.oz + P.uz * u + P.nz * w]; }
    const q = F.arc((W + si) - s); return [q.x + q.nx * w, v, q.z + q.nz * w];
  };
  slab(mb, { ...polySlab(OL.inner, [[W - 1, W + si + 1, 0.7]]), rows: 10, t: p.tIn, w0: 0, map: mapIn, mat: 'inner', edgeMat: 'edge:inner' });

  /* 縫い：外装の周り（背の中 2.5 mm まで・背の上下は縫わない）。外側の面と、札入れの中に見える内側の面 */
  const toSheet = (pts, side, sp) => pts.map(([d, v]) => [side === 'L' ? W - d : W + sp + d, v]);
  for (const side of ['L', 'R']) {
    stitches(mb, { pts: toSheet(OL.rowsB[side], side, so), pitch, map: mapOut, w: -p.tOut, outSign: -1 });
    stitches(mb, { pts: toSheet(OL.rowsA[side], side, so), pitch, map: mapOut, w: -p.tOut, outSign: -1 });
    stitches(mb, { pts: toSheet(OL.rowsA[side], side, si), pitch, map: mapIn, w: p.tIn, outSign: 1 });
  }
  /* 内装の上の辺：端から端まで内装だけ（外装とは縫わない＝札入れの口） */
  stitches(mb, { pts: OL.rowT, pitch, map: mapIn, w: p.tIn, outSign: 1 });

  /* 左の面：カードポケット 4 段（後ろの段ほど口が高い）＋カード */
  const L = panelMap(F, p, 'L');
  let wStack = 0, wFill = 0; const cardW = 85.6, cardH = 54, cu0 = (W - cardW) / 2;
  const slotTop = (k, u) => p.slotTop - k * p.slotStep - p.slotDip * (1 - bfSmooth(18, 62, u));
  for (let k = 0; k < p.slots; k++) {
    const bottomK = p.slotTop - k * p.slotStep - Math.min(p.slotDepth, p.slotTop - k * p.slotStep - 4);
    if (p.cards) for (let c = 0; c < cardCount(p); c++) { /* 1 段に cardsPerSlot 枚。重ねたカードは少しずつ上へずらして見せる */
      const cw = wStack + 0.02, mat = 'card' + ((k + c) % p.cardColors.length), b0 = bottomK + c * 0.8;
      slab(mb, { cols: columns(cu0, cu0 + cardW, 6, [[cu0, cu0 + 3.2, 0.5], [cu0 + cardW - 3.2, cu0 + cardW, 0.5]]), lo: a => roundRange(a, cu0, cu0 + cardW, b0, b0 + cardH, 3)[0], hi: a => roundRange(a, cu0, cu0 + cardW, b0, b0 + cardH, 3)[1], rows: 4, t: 0.76, w0: cw, map: L, mat, edgeMat: mat });
      wStack += 0.78;
    }
    const w0 = wStack, tp = (p.tPockets && p.tPockets[k]) || p.tPocket;
    if (w0 > wFill + 0.01) { /* ふち（左右と底）はポケットどうしを貼り合わせて 1 枚のコバに仕上げる：カードの分のすき間を埋める */
      const gapT = w0 - wFill, top = a => slotTop(k, a);
      const PK = OL.pockets[k], [pa0, pa1] = ext(PK), lo = a => sliceRange(PK, a)[0];
      for (const [a0, a1] of [[pa0, pa0 + 3], [pa1 - 3, pa1]]) slab(mb, { cols: columns(a0, a1, 0.5), lo, hi: top, rows: 8, t: gapT, w0: wFill, map: L, mat: 'pocket' + k, edgeMat: 'edge:pocket' + k, round: 0.1 });
      slab(mb, { cols: columns(pa0 + 3, pa1 - 3, 2), lo, hi: a => lo(a) + 3, rows: 1, t: gapT, w0: wFill, map: L, mat: 'pocket' + k, edgeMat: 'edge:pocket' + k, round: 0.1 });
    }
    slab(mb, { ...polySlab(OL.pockets[k]), rows: 8, t: tp, w0, map: L, mat: 'pocket' + k, edgeMat: 'edge:pocket' + k, round: 0.25 });
    const ws = w0 + tp;
    stitches(mb, { pts: OL.pocketRows[k], pitch, map: L, w: ws, outSign: 1 });
    if (bottomK > ins + 6) stitches(mb, { pts: [[ins + 1, bottomK], [W - ins - 1 + OL.G.side(bottomK), bottomK]], pitch, map: L, w: ws, outSign: 1 }); /* 底の縫いに近すぎる段は、底の縫いで兼ねる。外の端の側は、ふくらんだ縫い線まで延ばす */
    wStack = ws; wFill = ws;
  }

  /* 右の面：小銭入れ。背板とかぶせは一続き（上で折り返して前へかぶさる） */
  if (p.coin && p.coinType === 'box') boxCoin(mb, p, F, rP);
  else if (p.coin) {
    const R = panelMap(F, p, 'R'), u0 = 3, u1 = W - 3, tc = p.tCoin;
    const depthAt = v => tc + dBot + (dTop - dBot) * bfClamp((v - p.coinBack) / (p.coinMouth - p.coinBack), 0, 1);
    const Rr = (dTop + tc * 2 + 1.2) / 2, hv = p.coinHinge;
    const seg1 = hv - p.coinBack, segA = Math.PI * Rr, seg3 = hv - p.flapBottom, Lf = seg1 + segA + seg3;
    const path = s => { /* (v, w, nv, nw)：nv/nw は厚みの向き（U の内側へ） */
      if (s <= seg1) return [p.coinBack + s, 0, 0, 1];
      if (s <= seg1 + segA) { const al = -Math.PI / 2 + (s - seg1) / Rr; return [hv + Rr * Math.cos(al), Rr + Rr * Math.sin(al), -Math.cos(al), -Math.sin(al)]; }
      return [hv - (s - seg1 - segA), 2 * Rr, 0, -1];
    };
    const mapFlap = (u, s, w) => { const q = path(s); return R(u, q[0] + q[2] * w, q[1] + q[3] * w); };
    const colsF = columns(u0, u1, 3, [[u0, u0 + 8, 0.6], [u1 - 8, u1, 0.6]]);
    const flapR = { bl: 0, br: 0, tl: p.corner + 3, tr: p.corner + 3 };
    slab(mb, { cols: colsF, lo: () => 0, hi: a => roundRange(a, u0, u1, 0, Lf, flapR)[1], rows: 60, t: tc, w0: 0, map: mapFlap, mat: 'coinFlap', edgeMat: 'edge:coinFlap' });
    /* かぶせの縫い（外側の面＝w0 の側） */
    const sFlapTop = seg1 + segA;
    const fl = filletPath([[u0 + ins, sFlapTop + 2], [u0 + ins, Lf - ins], [u1 - ins, Lf - ins], [u1 - ins, sFlapTop + 2]], p.corner + 3 - ins);
    stitches(mb, { pts: fl, pitch, map: mapFlap, w: 0, outSign: -1 });
    /* 前板：口は真ん中が下がる弓なり */
    const mouth = u => p.coinMouth - p.coinMouthDip * Math.max(0, 1 - Math.pow((u - (u0 + u1) / 2) / ((u1 - u0) / 2), 2));
    const mapFront = (u, v, w) => R(u, v, depthAt(v) + w);
    slab(mb, { cols: columns(u0, u1, 3, [[u0, u0 + 5, 0.6], [u1 - 5, u1, 0.6]]), lo: a => roundRange(a, u0, u1, p.coinBack, 999, { bl: 4, br: 4, tl: 0, tr: 0 })[0], hi: a => mouth(a), rows: 12, t: p.tCoinFront || tc, w0: 0, map: mapFront, mat: 'coinFront', edgeMat: 'edge:coinFront' });
    stitches(mb, { pts: [[u0 + ins, mouth(u0 + ins) - 2], [u0 + ins, p.coinBack + 5], [u0 + 5, p.coinBack + ins], [u1 - 5, p.coinBack + ins], [u1 - ins, p.coinBack + 5], [u1 - ins, mouth(u1 - ins) - 2]], pitch, map: mapFront, w: tc, outSign: 1 });
    /* マチ（左右）：背板の表から前板の裏まで */
    for (const [uu, sgn] of [[u0 + 0.4, 1], [u1 - 0.4, -1]]) {
      const mapG = (v, d, w) => R(uu + sgn * w, v, d);
      slab(mb, { cols: columns(p.coinBack + 2, mouth(uu) - 1, 3), lo: () => tc, hi: v => depthAt(v), rows: 3, t: p.tGusset || 0.6, w0: 0, map: mapG, mat: 'coinGusset', edgeMat: 'edge:coinGusset' });
    }
    /* ホック（かぶせの外側の面に、半球の頭） */
    snapDome(mb, mapFlap, (u0 + u1) / 2, sFlapTop + (hv - (p.flapBottom + 7)));
  }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  let zl = Infinity, zh = -Infinity; /* 閉じた厚みは革だけで測る（糸の粒・金具は入れない） */
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { bulge: F.bulge, closeDeg: +(thetaMax * 180 / Math.PI).toFixed(1), spineR: +F.rho.toFixed(1), closedThickness: +(zh - zl).toFixed(1) } };
}
