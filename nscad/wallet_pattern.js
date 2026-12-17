// 財布の型紙：wallet_studio.js の設定（wallet_bifold.js と同じ値）から、部品ごとの輪郭・折り線・縫い線と穴を作り、N's CAD の文書にする。
// 縫い穴は、組み立てた姿の縫い線の上で一度だけ並べ（holesAlong）、その線が通る部品へ同じ位置で配る（重ねて縫う部品どうしで穴がそろう）。
// 座標：型紙は内側（ポケットの見える側）から見た向き。mm・x 右・y 下。
//   L＝左の面（x＝外の端から・y＝上の辺から）、R＝右の面（x＝背の折り線から）、C＝箱型の小銭入れの中（x＝口の幅の向き・y＝底→口）。
// 純粋関数のみ（DOM なし）。
import { newDoc, defaultTools, arcLength, projectOnPath, pointAtLength, flattenShape, pathNode } from './geometry.js';
import { pointInPolygon } from './sim3d.js';
import { roundedPath, holesAlong } from './wallet_builder.js';
import { bifoldParams, snapPoint, bifoldOutlines, boxGeom, boxUV } from './wallet_bifold.js';
import { gateParams, gateWindows } from './cardcase_gate.js';
import { triParams, triLayout } from './cardcase_tri.js';
import { npadParams } from './npad.js';

const wpR1 = v => Math.round(v * 10) / 10;
const wpSmooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const P = (x, y, r = 0) => ({ x, y, r });
const poly = (pts, closed = true) => roundedPath(pts, closed);
const flat = (shape, tol = 0.05) => { const q = flattenShape(shape, tol); return q.length > 1 && Math.hypot(q[0].x - q.at(-1).x, q[0].y - q.at(-1).y) < 1e-9 ? q.slice(0, -1) : q; };
/** 曲線の辺（関数 y(x)）を点の列にする */
const curve = (xa, xb, f, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const x = xa + (xb - xa) * i / n; return P(x, f(x)); });

/** 型紙の計画：部品（輪郭・折り・印）と縫い線（元の座標・通る部品）。 */
export function bifoldPatternPlan(input = {}) {
  const p = bifoldParams(input), W = p.panelW, H = p.height, so = p.spineOut, si = p.spineIn, ins = p.stitchInset, pitch = p.stitchPitch;
  const rP = Math.max(2, p.corner - 1.2), rIn = rP + 0.6, Lout = 2 * W + so, Lin = 2 * W + si;
  const OL = bifoldOutlines(p), inTopV = OL.inTopS; /* ふち・縫い線は立体と同じ計算（外形のふくらみ・角の丸み・背の所のつなぎ） */
  const ptsY = pts => pts.map(([x, v]) => P(x, H - v)), fromL = pts => ptsY(pts.map(([d, v]) => [W - d, v]));
  const parts = [], seams = [];
  const part = o => { parts.push({ folds: [], marks: [], cut: [], ...o }); return o.id; };

  /* 外装・内装 */
  part({ id: 'outer', name: '外装', t: p.tOut, outline: poly(ptsY(OL.outer)), folds: [W, W + so].map(x => ({ x1: x, y1: -2, x2: x, y2: H + 2 })), maps: { L: (x, y) => [x, y], R: (x, y) => [W + so + x, y] } });
  part({ id: 'inner', name: '内装', t: p.tIn, outline: poly(ptsY(OL.inner)), folds: [W, W + si].map(x => ({ x1: x, y1: H - inTopV(x) - 2, x2: x, y2: H + 2 })), maps: { L: (x, y) => [x, y], R: (x, y) => [W + si + x, y], I: (x, y) => [x, y] } });

  /* 外装と内装の縫い：左右の端・底は内装とポケットも一緒に（背の折り線の 2.5 mm 先まで）。外装の上の辺は外装だけ。内装の上の辺は内装だけ */
  const fromR = pts => ptsY(pts);
  seams.push({ key: 'A_L', src: 'L', shape: poly(fromL(OL.rowsA.L), false), parts: ['outer', 'inner', 'pocket*'] }, { key: 'B_L', src: 'L', shape: poly(fromL(OL.rowsB.L), false), parts: ['outer'] });
  seams.push({ key: 'A_R', src: 'R', shape: poly(fromR(OL.rowsA.R), false), parts: ['outer', 'inner'] }, { key: 'B_R', src: 'R', shape: poly(fromR(OL.rowsB.R), false), parts: ['outer'] });
  seams.push({ key: 'T', src: 'I', shape: poly(ptsY(OL.rowT), false), parts: ['inner'] }); /* 内装の上の辺：端から端まで内装だけを縫う（外装とは縫わない＝札入れの口。手本の型紙どおり） */

  /* カードポケット（左の面）：口は背の側が低い。底は 0.6 mm 内側。カードの底の縫いは、その段と後ろの段と内装を通す */
  const slotTop = (k, u) => p.slotTop - k * p.slotStep - p.slotDip * (1 - wpSmooth(18, 62, u));
  for (let k = 0; k < p.slots; k++) {
    part({ id: 'pocket' + k, name: `カードポケット ${p.slots - k} 段目`, t: (p.tPockets && p.tPockets[k]) || p.tPocket, outline: poly(fromL(OL.pockets[k])), maps: { L: (x, y) => [x, y] }, order: 10 + k });
    const bottomK = p.slotTop - k * p.slotStep - Math.min(p.slotDepth, p.slotTop - k * p.slotStep - 4);
    if (bottomK > ins + 6) seams.push({ key: 'P' + k, src: 'L', shape: poly([P(ins + 1 - OL.G.side(bottomK), H - bottomK), P(W - ins - 1, H - bottomK)], false), parts: ['inner', ...Array.from({ length: k + 1 }, (_, j) => 'pocket' + j)] }); /* 中の段の縫いは動かさず、外の端の側だけふくらんだ縫い線まで延ばす */
  }

  /* 小銭入れ */
  const tc = p.tCoin, sp = snapPoint(p), notes = [];
  if (p.coin && p.coinType !== 'box') {
    /* かぶせ型：背板とかぶせは一続き（unrolled）。前板。マチは三角に折るもの（左右 2 枚） */
    const u0 = 3, u1 = W - 3, Rr = (p.coinDepthTop + tc * 2 + 1.2) / 2, hv = p.coinHinge;
    const seg1 = hv - p.coinBack, segA = Math.PI * Rr, seg3 = hv - p.flapBottom, Lf = seg1 + segA + seg3, rL = p.corner + 3;
    const mouth = u => p.coinMouth - p.coinMouthDip * Math.max(0, 1 - Math.pow((u - (u0 + u1) / 2) / ((u1 - u0) / 2), 2));
    part({ id: 'coinFlap', name: '小銭入れ 背板とかぶせ', t: tc, outline: poly([P(u0, Lf, rP), P(u0, 0, rL), P(u1, 0, rL), P(u1, Lf, rP)]), folds: [Lf - seg1, Lf - seg1 - segA].map(y => ({ x1: u0 - 2, y1: y, x2: u1 + 2, y2: y, deg: 90 })),
      maps: { R: (x, y) => [x, y + Lf - H + p.coinBack], F: (x, s) => [x, Lf - s] }, marks: [{ kind: 'snap', x: (u0 + u1) / 2, y: Lf - (seg1 + segA + (hv - (p.flapBottom + 7))) }], order: 20 });
    part({ id: 'coinFront', name: '小銭入れ 前板', t: p.tCoinFront || tc, outline: poly([P(u0, H - p.coinBack, rP), ...curve(u0, u1, u => H - mouth(u), 24), P(u1, H - p.coinBack, rP)]), maps: { R: (x, y) => [x, y] }, marks: sp ? [{ kind: 'snap', x: sp.u, y: H - sp.v }] : [], order: 21 });
    const F = [P(u0 + ins, H - mouth(u0 + ins) + 2), P(u0 + ins, H - p.coinBack - ins, rP + 0.6 - ins), P(u1 - ins, H - p.coinBack - ins, rP + 0.6 - ins), P(u1 - ins, H - mouth(u1 - ins) + 2)];
    seams.push({ key: 'F', src: 'R', shape: poly(F, false), parts: ['coinFront', 'coinFlap', 'inner', 'gusset:L', 'gusset:R'] });
    const sTop = seg1 + segA;
    seams.push({ key: 'LID', src: 'F', shape: poly([P(u0 + ins, sTop + 2), P(u0 + ins, Lf - ins, rL - ins), P(u1 - ins, Lf - ins, rL - ins), P(u1 - ins, sTop + 2)], false), parts: ['coinFlap'] });
    /* マチ：真ん中で谷に折る。下の端は深さ 0、口で coinDepthTop。片側の幅 h＝縫い代 ins＋1.5＋深さ/2 */
    for (const side of ['L', 'R']) {
      const uS = side === 'L' ? u0 + ins : u1 - ins, vTop = mouth(uS), vBot = p.coinBack, Lg = vTop - vBot;
      const h = v => ins + 1.5 + p.coinDepthTop * Math.max(0, (v - vBot) / Lg) / 2;
      part({ id: 'gusset' + side, name: `小銭入れ マチ（${side === 'L' ? '背の側' : '外の側'}）`, t: p.tGusset || 0.6, outline: poly([P(-h(vTop), 0), P(h(vTop), 0), P(h(vBot), Lg), P(-h(vBot), Lg)]), folds: [{ x1: 0, y1: -2, x2: 0, y2: Lg + 2, deg: 180 }], order: 22,
        gusset: { side, uS, h, vTop, Lg } });
    }
    notes.push('かぶせ型：マチは真ん中で谷に折り、前板と背板のあいだにはさんで、前板の縫いで一緒に縫う');
  } else if (p.coin) {
    /* 箱型（コインボックスリフィルと同じ作り）：底〜背〜ふた（一続き）・前板（下の端を底の前の端に重ねて縫う）・左右のマチ（両わきと下の 5 mm を外へ折る） */
    const G = boxGeom(p), { xA, xB, bnd, gm, Wc, Wg } = G, FAR = [1e6, 1e6];
    const xsamp = []; for (let x = xA; x < xB; x += 0.5) xsamp.push(x); xsamp.push(xB);
    const fromLoHi = (lohi, to) => [...xsamp.map(x => to(x, lohi(x)[0])), ...xsamp.slice().reverse().map(x => to(x, lohi(x)[1]))];
    const Fmax = Math.max(...xsamp.map(x => G.frontTop(x)));
    const fold = (s, deg, map) => { const [x1, y1] = map(xA - 2, s), [x2, y2] = map(xB + 2, s); return { x1, y1, x2, y2, deg: +(deg * 180 / Math.PI).toFixed(1) }; };
    const mB = (x, s) => [x - xA, s], mF = (x, s) => [x - xA, Fmax - s];
    part({ id: 'coinFlap', name: '小銭入れ 底・背・ふた', t: tc, outline: poly(fromLoHi(G.baseLoHi, (x, s) => P(...mB(x, s)))), folds: [fold(G.sBackFold, Math.PI - G.ab, mB), fold(G.sLidTop, G.ab, mB), fold(G.sLidFold, G.af, mB)],
      maps: { BB: mB }, marks: G.studXs.map(x => ({ kind: 'snap', x: x - xA, y: G.sSock })), order: 20 });
    part({ id: 'coinFront', name: '小銭入れ 前板', t: p.tCoinFront || tc, outline: poly(fromLoHi(G.frontLoHi, (x, s) => P(...mF(x, s)))), folds: [fold(G.sHinge, G.af, mF)],
      maps: { BF: mF, BB: (x, s) => s <= bnd + 0.3 ? mF(x, s) : FAR }, marks: G.studXs.map(x => ({ kind: 'snap', x: x - xA, y: Fmax - G.sStudF })), order: 21 });
    /* マチ（平らな形）：y は下向きにするため上向きの高さに − を付ける。右のマチは左の鏡写し */
    const gPts = [[0, gm], [gm, gm], [gm, 0], [gm + Wc, 0], [gm + Wc, gm], [Wg, gm]];
    for (let xg = Wg; xg >= 0; xg -= 0.5) gPts.push([xg, gm + G.gTop(xg)]); gPts.push([0, gm + G.HgF]);
    for (const [side, edge, flip] of [['L', x => x - xA, xg => xg], ['R', x => xB - x, xg => Wg - xg]]) {
      const gp = (xg, yg) => [flip(xg), -yg];
      part({ id: 'gusset' + side, name: `小銭入れ マチ（${side === 'L' ? '左' : '右'}）`, t: p.tGusset || 0.6, outline: poly(gPts.map(([a, b]) => P(...gp(a, b)))), runs: true, order: 22,
        folds: [[gm, gm, gm, gm + Math.max(G.HgF, G.HgB) + 1, 90], [gm + Wc, gm, gm + Wc, gm + Math.max(G.HgF, G.HgB) + 1, 90], [gm - 1, gm, gm + Wc + 1, gm, 90], [gm + Wc / 2, gm, gm + Wc / 2, gm + G.gTop(gm + Wc / 2), 180]].map(([a, b, c, d, deg]) => { const [x1, y1] = gp(a, b), [x2, y2] = gp(c, d); return { x1, y1, x2, y2, deg }; }),
        maps: {
          BF: (x, s) => gp(edge(x), gm + s - G.sHinge),
          BB: (x, s) => { const e = edge(x); if (e > gm + 0.5 || s < bnd - 0.2) return FAR; if (s <= G.Lf) return gp(gm + s - bnd, e); return gp(Wg - e, gm + s - G.sBackFold); },
        } });
    }
    const r0 = Math.max(0.5, G.rP + 0.6 - ins), sTopB = G.sBackFold + G.HgB - 2.2; /* 背の縫いはマチの上の端の 2.2 mm 下まで */
    seams.push({ key: 'BU', src: 'BB', shape: poly([P(xA + ins, sTopB), P(xA + ins, ins, r0), P(xB - ins, ins, r0), P(xB - ins, sTopB)], false), parts: ['coinFlap', 'coinFront', 'inner', 'gussetL', 'gussetR'] });
    for (const [key, xs, gs] of [['FL', xA + ins, 'gussetL'], ['FR', xB - ins, 'gussetR']]) seams.push({ key, src: 'BF', shape: poly([P(xs, G.sHinge + G.HgF - 2.2), P(xs, G.sHinge + ins)], false), parts: ['coinFront', gs] }); /* 前板の両わき：マチの折ったわきの範囲（下の折り目から 2.5 mm〜上の端の 2.2 mm 下） */
    const toR = (x, y) => { const q = boxUV(G, x, y); return [W + si + q.u, H - q.v]; };
    parts.find(q => q.id === 'inner').maps.BB = (x, s) => s <= G.Lf + 0.3 ? toR(x, G.yE + s) : FAR;
    notes.push(`箱型（${G.hz ? '横・ふたは外の端から背の側へ' : '縦・ふたは上から下へ'}）：コインボックスリフィルと同じ作り。前板の下の端を底の前の端に重ねて、底・内装と一緒に縫う。マチは両わきと下の ${gm} mm を外へ折り、前板・背・底の内側に重ねて縫う（閉じると真ん中で内へ折れる）。閉じた高さ ${G.D} mm`);
  }

  /* ふくらみの芯（スポンジなど）：外装と内装のあいだ、左右の面に 1 枚ずつ */
  if (OL.G.b > 0) notes.push(`外形のふくらみ（上 ${OL.G.bT}・下 ${OL.G.bB}・外の端 ${OL.G.bS} mm）：外装・内装・カードポケットの辺を、真ん中で外へ出した形（背の折り線はまっすぐ・背の所は半径 ${OL.G.Rs} mm でつなぐ）。角の丸みは、ふくらんだ辺どうしに接する円弧。縫い線もふちから ${ins} mm`);

  return { p, parts, seams, notes, sizes: { Lout, Lin, W, H } };
}

/** 型紙の文書（N's CAD の新しいタブに入れるもの）。tools：N's CAD の道具の一覧（無ければ既定）。 */
export function buildBifoldPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = bifoldPatternPlan(input), { p } = plan;
  const rows = [['outer'], ['inner'], plan.parts.filter(q => q.id.startsWith('pocket')).map(q => q.id), plan.parts.filter(q => /^coin|^gusset/.test(q.id)).map(q => q.id)].filter(r => r.length);
  const head = `二つ折り財布の型紙：片面 ${p.panelW}×${p.height} mm・背 ${p.spineOut} mm（内装 ${p.spineIn} mm）・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm` + ((p.bulgeTop || p.bulgeBottom || p.bulgeSide) ? `・外形のふくらみ 上 ${p.bulgeTop || 0}／下 ${p.bulgeBottom || 0}／外の端 ${p.bulgeSide || 0} mm（背のつなぎ 半径 ${p.spineBlend} mm）` : '');
  return planToDoc(plan, { tools, gap, rows, head, role: 'wallet-' });
}

/* ---------- 観音開きのカード入れ（cardcase_gate.js と同じ寸法・同じ縫い線） ----------
 * 座標 S＝表革の内側から見た見開き（x＝左端から・y＝上の辺から下へ）。面 P1〜P4 の左端は gateParams の s.P1〜s.P4。
 * 縫い：①外周 1 本（表革と、その下に重なる内装・しきり・ポケットの裏をすべて通す）②P2・P3 の背の側の縦と真ん中の横（内装＋ポケットの裏だけ。表には出さない）
 *       ③窓のまわり（窓の縁から 2 mm・内装＋フィルム）。 */
const gpFILM = 5;   /* フィルムは窓より各辺 5 mm 大きく（窓の縫いの 3 mm 外まで）。仮の数字 */
export function gatePatternPlan(input = {}) {
  const p = gateParams(input), W = p.panelW, H = p.height, S = p.s, ins = p.stitchInset, cr = p.corner;
  const rect = (x0, x1, y0, y1, rad = {}) => poly([P(x0, y0, rad.tl || 0), P(x1, y0, rad.tr || 0), P(x1, y1, rad.br || 0), P(x0, y1, rad.bl || 0)]);
  const all = r => ({ tl: r, tr: r, br: r, bl: r });
  const parts = [], seams = [], part = o => { parts.push({ folds: [], marks: [], cut: [], ...o }); return o.id; };
  part({ id: 'outer', name: '表革（外装）', t: p.tOut, outline: rect(0, S.end, 0, H, all(cr)), order: 1,
    folds: [S.A, S.P2, S.C, S.P3, S.B, S.P4].map(x => ({ x1: x, y1: -2, x2: x, y2: H + 2, deg: 90 })), maps: { S: (x, y) => [x, y] } });
  const inners = [], dividers = [], linings = [], films = [];
  for (const k of [1, 2, 3, 4]) {
    const s0 = S['P' + k], rad = k === 1 ? { tl: cr, bl: cr } : k === 4 ? { tr: cr, br: cr } : {}, maps = { S: (x, y) => [x - s0, y] }, wins = gateWindows(p, k);
    inners.push(part({ id: 'inner' + k, name: `内装 P${k}`, t: p.tIn, outline: rect(0, W, 0, H, rad), cuts: wins.map(w => rect(w.u0, w.u1, H - w.v1, H - w.v0, all(w.r))), maps, order: 2 }));
    if (k === 1 || k === 4) dividers.push(part({ id: 'divider' + k, name: `しきり P${k}`, t: p.tDiv, outline: rect(0, W, 0, H, rad), maps, order: 3 }));
    if (k === 2 || k === 3) linings.push(part({ id: 'lining' + k, name: `ポケットの裏 P${k}`, t: p.tLining, outline: rect(0, W, 0, H, rad), maps, order: 3 }));
    wins.forEach((w, j) => {
      const fx = s0 + w.u0 - gpFILM, fy = H - w.v1 - gpFILM, id = 'film' + k + (wins.length > 1 ? 'ab'[j] : '');
      films.push(part({ id, name: `フィルム P${k}${wins.length > 1 ? (j === 0 ? '下' : '上') : ''}`, t: p.tFilm, outline: rect(0, w.u1 - w.u0 + 2 * gpFILM, 0, w.v1 - w.v0 + 2 * gpFILM, all(w.r + gpFILM)), maps: { S: (x, y) => [x - fx, y - fy] }, order: 4 }));
      /* 窓の縫い：窓の縁から 2 mm 外・内装とフィルム */
      seams.push({ key: 'W' + k + j, src: 'S', split: true, shape: rect(s0 + w.u0 - 2, s0 + w.u1 + 2, H - w.v1 - 2, H - w.v0 + 2, all(w.r + 2)), parts: ['inner' + k, id] });
    });
    if (k === 2 || k === 3) {   /* 背の側の縦（入口でない辺）と真ん中の横：内装とポケットの裏だけ。端の穴は外周の縫い・縦の縫いの穴と重なるので落とす */
      seams.push({ key: 'U' + k, src: 'S', split: true, trim: 'both', shape: poly([P(s0 + ins, ins), P(s0 + ins, H - ins)], false), parts: ['inner' + k, 'lining' + k] });
      seams.push({ key: 'M' + k, src: 'S', split: true, trim: 'start', shape: poly([P(s0 + ins, H / 2), P(s0 + W - ins, H / 2)], false), parts: ['inner' + k, 'lining' + k] });
    }
  }
  const r0 = Math.max(0.5, cr - ins);
  seams.unshift({ key: 'LOOP', src: 'S', split: true, shape: rect(ins, S.end - ins, ins, H - ins, all(r0)), parts: ['outer', ...inners, ...dividers, ...linings] });
  const notes = [
    `閉じ方：P1 を P2 へ、P4 を P3 へ内へ折ってから、中央の背で閉じる。入口は背の側（P1〜P3 は右の辺・P4 は左の辺）`,
    `表に出る縫い目は外周の 1 本だけ。P2・P3 の背の側の縦と真ん中の横は、内装とポケットの裏だけを縫ってから表革に貼る`,
    `フィルムは窓より各辺 ${gpFILM} mm 大きい仮の大きさ`,
  ];
  return { p, parts, seams, notes, rows: [['outer'], inners, [dividers[0], ...linings, dividers[1]], films], sizes: { W, H, end: S.end } };
}

/** 観音開きのカード入れの型紙の文書 */
export function buildGatePatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = gatePatternPlan(input), { p } = plan;
  const head = `観音開きのカード入れの型紙：見開き ${wpR1(p.s.end)}×${p.height} mm・面 ${p.panelW} mm × 4・背 ${p.spineSide}／${p.spineCenter}／${p.spineSide} mm・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  const r = planToDoc(plan, { tools, gap, rows: plan.rows, head, role: 'gate-' });
  r.doc.walletStudio = { tpl: 'gate', params: p };
  return r;
}

/* ---------- 三つ折りのカード入れ（cardcase_tri.js と同じ寸法・同じ縫い線） ----------
 * 座標 S＝表革を内側から見た見開き：x＝左の面 P1 の外の端（口）から右へ（P1｜背 1｜P2｜背 2｜P3）、y＝上の辺から下へ。
 * 背の幅は表革の厚みの中心（伸び縮みしない所）で取る（L1mid・L2mid）。
 * 縫い：①P1・背 1・P2 をひと続きの四角で 1 周（表革・左の窓の面・IC ポケットの前の革・ベルトの根元）②P3 の 4 辺（表革・3 枚目の窓の面）。 */
export function triPatternPlan(input = {}) {
  const p = triParams(input), Y = triLayout(p), W = p.W, H = p.height, L1 = p.L1mid, L2 = p.L2mid, W3 = p.W3, cr = p.corner, ins = p.stitchInset;
  const rect = (x0, x1, y0, y1, rad = {}) => poly([P(x0, y0, rad.tl || 0), P(x1, y0, rad.tr || 0), P(x1, y1, rad.br || 0), P(x0, y1, rad.bl || 0)]);
  const all = r => ({ tl: r, tr: r, br: r, bl: r });
  const X1 = u => W - u, X2 = u => W + L1 + u, X3 = u => W + L1 + W + L2 + u, Yv = v => H - v, TOT = X3(W3);
  const MOUTH = 2;   /* 口（縫わない端）から 2 mm より近い穴は内装に付けない（表革だけを通す・端が裂けないように） */
  const parts = [], seams = [], part = o => { parts.push({ folds: [], marks: [], cut: [], ...o }); return o.id; };
  part({ id: 'outer', name: '表革（外装）', t: p.tOut, outline: rect(0, TOT, 0, H, all(cr)), order: 1,
    folds: [W, W + L1, X2(W), X3(0)].map(x => ({ x1: x, y1: -2, x2: x, y2: H + 2, deg: 90 })), maps: { S: (x, y) => [x, y] },
    marks: [{ kind: 'snap', x: X1(p.studU), y: Yv(H / 2) }] });
  { const f = Y.p1.face, h = f.hole, x0 = X1(f.u1);
    part({ id: 'face1', name: '左の面 窓の面', t: p.tFace, outline: rect(0, X1(f.u0) - x0, 0, H, { tl: cr, bl: cr }),
      cuts: [rect(X1(h.u1) - x0, X1(h.u0) - x0, Yv(h.v1), Yv(h.v0), all(h.r))], maps: { S: (x, y) => [x - x0, y] }, order: 2, keep: q => q.x <= X1(f.u0) - x0 - MOUTH }); }
  { const f = Y.p2.ic, x0 = X2(f.u0);
    part({ id: 'ic', name: '真ん中の面 IC ポケットの前の革', t: p.tIcFace, outline: rect(0, X2(f.u1) - x0, 0, H), maps: { S: (x, y) => [x - x0, y] }, order: 2, keep: q => q.x >= MOUTH }); }
  { const f = Y.p3.face, h = f.hole, x0 = X3(f.u0);
    part({ id: 'face3', name: '3 枚目の面 窓の面', t: p.tFace, outline: rect(0, X3(f.u1) - x0, 0, H, { tr: cr, br: cr }),
      cuts: [rect(X3(h.u0) - x0, X3(h.u1) - x0, Yv(h.v1), Yv(h.v0), all(h.r))], maps: { S: (x, y) => [x - x0, y] }, order: 2, keep: q => q.x >= MOUTH }); }
  { const x0 = X2(W - p.strapIn), y0 = H / 2 - p.strapW / 2;   /* ベルト：根元は P2 の外側（背 2 の側から strapIn）。先は丸く、ホックは先から 8 mm */
    part({ id: 'strap', name: 'ベルト', t: p.tStrap, outline: rect(0, p.strapLen, 0, p.strapW, { tr: p.strapW / 2, br: p.strapW / 2 }), maps: { S: (x, y) => [x - x0, y - y0] }, order: 3,
      marks: [{ kind: 'snap', x: p.strapLen - 8, y: p.strapW / 2 }] }); }
  const r0 = Math.max(0.5, cr - ins);
  seams.push({ key: 'LOOP12', src: 'S', split: true, shape: rect(ins, X2(W - ins), ins, H - ins, { tl: r0, bl: r0 }), parts: ['outer', 'face1', 'ic', 'strap'] });
  seams.push({ key: 'LOOP3', src: 'S', split: true, shape: rect(X3(ins), X3(W3 - ins), ins, H - ins, { tr: r0, br: r0 }), parts: ['outer', 'face3'] });
  const notes = [
    `閉じ方：3 枚目の面（P3）を背 2 で内へ折り、その上から左の面（P1）を背 1 でかぶせる。カード 3 枚はすべて縦向き・内側から入れる（口は P1・P2 が背 1 の側、P3 が背 2 の側）`,
    `背の幅は表革の厚みの中心で ${p.L1mid}／${p.L2mid} mm（内側の面では ${p.L1}／${p.L2} mm）。閉じた厚み 本体 ${p.closedThickness} mm`,
    `ベルトの根元は P2 の外側に当て、背 2 の側の縦の縫いで一緒に留める（型紙の穴はベルトにも配ってある）`,
  ];
  return { p, parts, seams, notes, rows: [['outer'], ['face1', 'ic', 'face3', 'strap']], sizes: { W, H, end: TOT } };
}

/** 三つ折りのカード入れの型紙の文書 */
export function buildTriPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = triPatternPlan(input), { p } = plan;
  const head = `三つ折りのカード入れの型紙：見開き ${wpR1(plan.sizes.end)}×${p.height} mm・面 ${p.W} mm（3 枚目 ${p.W3} mm）・背 ${p.L1mid}／${p.L2mid} mm・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  const r = planToDoc(plan, { tools, gap, rows: plan.rows, head, role: 'tri-' });
  r.doc.walletStudio = { tpl: 'tri', params: p };
  return r;
}

/** 型紙の計画（部品と縫い線）から N's CAD の文書を作る（二つ折り財布・観音開きのカード入れで共用）。rows：部品の id の並び（1 行ずつ）。
 *  部品の cuts（窓など、部品の中を抜く閉じた線）は、輪郭と一緒にその部品の線に入れる。 */
function planToDoc(plan, { tools, gap, rows, head, role }) {
  const { p } = plan, doc = newDoc(); doc.tools = tools;
  const tool = tools.find(t => t.kind === 'diamond' && Math.abs(t.pitch - p.stitchPitch) < 0.2) || tools.find(t => t.kind === 'diamond') || tools[0];
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  /* 1) 縫い線ごとに穴を一度だけ並べる（trim：'start' は始めの穴、'both' は両端の穴を落とす＝別の縫い線の穴と重ならないように） */
  const seamHoles = plan.seams.map(sm => { const len = arcLength(sm.shape), hs = holesAlong(sm.shape, p.stitchPitch, 0).filter(h => !(sm.trim && h.s < 1e-6) && !(sm.trim === 'both' && h.s > len - 1e-6)); return { sm, holes: hs, pts: flat(sm.shape), len }; });
  if (plan.dedupe) { const kept = []; for (const q of seamHoles) { q.holes = q.holes.filter(h => !kept.some(k => Math.hypot(k.x - h.x, k.y - h.y) < plan.dedupe)); kept.push(...q.holes); } }   /* 縫い線どうしが同じ点で出会う所（N-Pad の格子のひし形の角）：先の線の穴だけ残す */
  /* 2) 部品ごとに：輪郭・折り・印・その部品を通る縫い線の穴 */
  let y = 14; const summary = [];
  for (const row of rows) {
    let x = 0, rowH = 0;
    for (const id of row) {
      const pt = plan.parts.find(q => q.id === id), ol = flat(pt.outline), bx0 = Math.min(...ol.map(q => q.x)), by0 = Math.min(...ol.map(q => q.y)), bw = Math.max(...ol.map(q => q.x)) - bx0, bh = Math.max(...ol.map(q => q.y)) - by0;
      const dx = x - bx0, dy = y - by0, mv = (px, py) => ({ x: px + dx, y: py + dy });
      const outline = { id: sid(), layer: 'pattern', ...wpMovePath(pt.outline, dx, dy) }; doc.shapes.push(outline);
      const cuts = (pt.cuts || []).map(c => { const s = { id: sid(), layer: 'pattern', ...wpMovePath(c, dx, dy) }; doc.shapes.push(s); return s.id; });
      for (const g of pt.guides || []) doc.shapes.push({ id: sid(), layer: 'guide', ...wpMovePath(g, dx, dy) });   /* 目印・格子（裁たない線）。N-Pad で使う */
      doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: pt.order || (pt.id === 'outer' ? 1 : 2), role: role + pt.id });
      doc.shapes.push(bw < 40 ? { id: sid(), layer: 'guide', type: 'text', x: x + bw / 2 + 1, y: y + 4, text: `${pt.name} ${wpR1(bw)}×${wpR1(bh)}`, sizeMm: 2.5, angleDeg: 90 } : { id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + Math.min(bh - 2, 7), text: `${pt.name} ${wpR1(bw)}×${wpR1(bh)}`, sizeMm: 3, angleDeg: 0 });
      for (const f of pt.folds) { const a = mv(f.x1, f.y1), b = mv(f.x2, f.y2); doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: a.x, y1: a.y, x2: b.x, y2: b.y, angleDeg: f.deg || 180, partId: pt.id, inner: true }); }
      for (const m of pt.marks) if (m.kind === 'snap') { const c = mv(m.x, m.y); doc.shapes.push({ id: sid(), layer: 'guide', type: 'circle', cx: c.x, cy: c.y, r: 1.5 }); doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: c.x + 3, y: c.y + 1, text: 'ホック', sizeMm: 2.5, angleDeg: 0 }); }
      let holeN = 0;
      for (const { sm, holes, pts, len } of seamHoles) {
        const lines = holeLinesFor(pt, sm, holes, pts, len, plan, ol); /* [{ pts（部品の座標の線）, holes:[{x,y}] }] */
        for (const ln of lines) {
          if (!ln.holes.length) continue;
          const sh = { id: sid(), layer: 'guide', type: 'polyline', closed: false, points: ln.pts.map(q => mv(q.x, q.y)) }; doc.shapes.push(sh);
          const L = arcLength(sh), path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed: false, segments: [{ from: 0, to: L, toolId: tool.id, pitch: p.stitchPitch, mode: 'variable' }], mark: 'tool' }; doc.paths.push(path);
          for (const h of ln.holes) { const q = mv(h.x, h.y), pr = projectOnPath(sh, q), at = pointAtLength(sh, pr.s); doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: pr.s, x: q.x, y: q.y, angleDeg: (at.angleDeg || 0) + (tool.angleDeg || 0), toolId: tool.id, mark: 'tool' }); holeN++; }
        }
      }
      summary.push({ id: pt.id, name: pt.name, w: wpR1(bw), h: wpR1(bh), t: pt.t, holes: holeN });
      x += bw + gap; rowH = Math.max(rowH, bh);
    }
    y += rowH + gap + 4;
  }
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: head, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length };
}

const wpMovePath = (s, dx, dy) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });

/** 縫い線 sm が部品 pt を通る所：線（部品の座標）と穴。箱型の帯・かぶせ型のマチは、穴の並びから作る */
function holeLinesFor(pt, sm, holes, pts, len, plan, ol) {
  const { p } = plan, want = sm.parts.some(k => k === pt.id || (k === 'pocket*' && pt.id.startsWith('pocket')));
  if (pt.gusset && sm.parts.includes('gusset:' + pt.gusset.side)) {
    const g = pt.gusset, H = p.height, side = holes.filter(h => Math.abs(h.x - g.uS) < 0.3).map(h => H - h.y).filter(v => v <= g.vTop + 0.01);
    return [-1, 1].map(sg => { const hs = side.map(v => ({ x: sg * (g.h(v) - p.stitchInset), y: g.vTop - v })); return { pts: [{ x: sg * (g.h(g.vTop) - p.stitchInset), y: 0 }, { x: sg * (g.h(g.vTop - g.Lg) - p.stitchInset), y: g.Lg }], holes: hs }; });
  }
  if (!want || !pt.maps) return [];
  const mp = pt.maps[sm.src]; if (!mp) return [];
  if (Array.isArray(mp)) return mp.flatMap(m => holeLinesFor({ ...pt, maps: { ...pt.maps, [sm.src]: m } }, sm, holes, pts, len, plan, ol));   /* 同じ穴を 2 か所に写す（N-Pad のペン差しの両端の棒を、同じ縫いに重ねる） */
  const to = (x, y) => { const [a, b] = mp(x, y); return { x: a, y: b }; };
  const hs = holes.map(h => ({ ...to(h.x, h.y), s: h.s })).filter(q => pointInPolygon(q, ol) && (!pt.keep || pt.keep(q)));   /* keep：その部品に付ける穴を選ぶ（三つ折りの内装の口の端の近くを落とす） */
  if (!hs.length) return [];
  if (pt.runs) { /* マチ：折った所で穴の並びが切れる。並びごとに、その穴を結ぶ線にする。切り欠きの角・ふちに 2 mm より近い穴は付けない（そこは底・前板だけを縫う） */
    const dEdge = q => { let m = Infinity; for (let i = 0; i < ol.length; i++) { const a = ol[i], b = ol[(i + 1) % ol.length], vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / (vx * vx + vy * vy || 1))); m = Math.min(m, Math.hypot(q.x - a.x - t * vx, q.y - a.y - t * vy)); } return m; };
    const keep = hs.filter(q => dEdge(q) >= 2); if (!keep.length) return [];
    const srt = keep.sort((u, v) => u.s - v.s), runs = [[srt[0]]];
    for (let i = 1; i < srt.length; i++) { const q = srt[i], r = runs[runs.length - 1], z = r[r.length - 1]; if (Math.hypot(q.x - z.x, q.y - z.y) < p.stitchPitch * 1.8) r.push(q); else runs.push([q]); }
    return runs.map(r => ({ pts: r.length > 1 ? r.map(({ x, y }) => ({ x, y })) : [{ x: r[0].x, y: r[0].y - 0.5 }, { x: r[0].x, y: r[0].y + 0.5 }], holes: r }));
  }
  if (sm.split) { /* 1 本の縫い線が部品を何度も出入りする（観音開きの外周）：穴の続いている所ごとに分け、その区間の縫い線をなぞる。閉じた線は、終わりと始めをつなぐ */
    const srt = hs.slice().sort((u, v) => u.s - v.s), gapMax = p.stitchPitch * 1.8, runs = [[srt[0]]];
    for (let i = 1; i < srt.length; i++) { const z = runs.at(-1).at(-1); if (srt[i].s - z.s < gapMax) runs.at(-1).push(srt[i]); else runs.push([srt[i]]); }
    if (sm.shape.closed && runs.length > 1 && srt[0].s + len - srt.at(-1).s < gapMax) runs[0] = [...runs.pop().map(h => ({ ...h, s: h.s - len })), ...runs[0]];
    /* 平らにした点の列（pts）の上の長さ → 点。閉じた線は 1 周を足して、始めの点に戻す */
    const ring = sm.shape.closed ? [...pts, pts[0]] : pts, cum = [0]; for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + Math.hypot(ring[i].x - ring[i - 1].x, ring[i].y - ring[i - 1].y));
    const tot = cum.at(-1), at = s => { const u = sm.shape.closed ? ((s % tot) + tot) % tot : Math.max(0, Math.min(tot, s)); let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= u) lo = m; else hi = m; } const f = cum[hi] > cum[lo] ? (u - cum[lo]) / (cum[hi] - cum[lo]) : 0; return to(ring[lo].x + (ring[hi].x - ring[lo].x) * f, ring[lo].y + (ring[hi].y - ring[lo].y) * f); };
    /* 線は区間の両端と、そのあいだの折れ点だけ（点を細かくすると、穴を線に乗せる計算がとても遅くなる） */
    const offs = sm.shape.closed ? [-tot, 0, tot] : [0];
    return runs.map(r => { const a = Math.max(r[0].s - 1, sm.shape.closed ? -Infinity : 0), b = Math.min(r.at(-1).s + 1, sm.shape.closed ? Infinity : tot);
      const mid = offs.flatMap(o => cum.map((c, i) => ({ c: c + o, i }))).filter(q => q.c > a + 1e-6 && q.c < b - 1e-6).sort((u, v) => u.c - v.c).map(q => to(ring[q.i].x, ring[q.i].y));
      return { pts: [at(a), ...mid, at(b)], holes: r }; });
  }
  /* 線は穴のある区間だけ（最初の穴〜最後の穴を少し越えて） */
  const s0 = Math.max(0, Math.min(...hs.map(h => h.s)) - 1), s1 = Math.min(len, Math.max(...hs.map(h => h.s)) + 1);
  const seg = []; let acc = 0;
  for (let i = 0; i < pts.length; i++) { if (i) acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); if (acc >= s0 - 1e-6 && acc <= s1 + 1e-6) seg.push(to(pts[i].x, pts[i].y)); }
  const a = pointAtLength(sm.shape, s0), b = pointAtLength(sm.shape, s1);
  return [{ pts: [to(a.x, a.y), ...seg, to(b.x, b.y)].filter(q => Math.abs(q.x) < 1e5), holes: hs }]; /* 部品の外（FAR）に写る端の点は線に入れない */
}

/* ---------- N-Pad（Micro5 のシステム手帳・N-Pad W）（npad.js と同じ寸法） ----------
 * 手本：N-Pad W の型紙（部品の SVG 11 枚：外裏・外ZIP・中央・フラップ・内裏・内ポケット・内ZIP・内裏表・D・パッチ 2 枚）。
 * 座標 S＝表革を内側から見た見開き：x＝フラップの先（0）から右へ（フラップ｜裏表紙｜背｜表表紙）、y＝上の辺から下へ。部品は手本と同じ向き。
 * 寸法の決まり（手本の型紙から読んだ）：
 *   裏表紙の部品の幅 backW・表表紙の部品の幅 frontW・高さ height・角の丸み R（17.5）。
 *   中央＝背 ＋ R × 2、フラップ＝フラップの長さ ＋ R。どちらも表紙に R だけ重なり、端は上下に幅 4 mm の帯と、
 *   重なる表紙の角と同じ中心の凹んだ丸み（R − 4）。だから表紙の外周の縫い（縁から 2 mm）が、そのまま中央・フラップの縫いになる。
 *   表表紙（ZIP の側）の小口の角は、上下 4 mm を R − 2 の幅だけ欠く（欠きの角 r2・その先の丸み R − 4）。
 *   格子（N-Patch）：斜め 45° の線を 22 mm おき。裏表紙の真ん中（backW / 2, height / 2）を通る（表表紙も背の側の端から同じ所）。外裏・外ZIP は線の両側 2 mm を縫う。 */
const nppBand = 4, nppFil = 2;
/** 直線と円弧（中心・終点）の列から N's CAD のパス。円弧は短いほうへ回る（90° ごとに分けてベジェにする） */
function nppPath(cmds, closed = true) {
  const nodes = []; let cur = null;
  const add = (x, y) => { const n = pathNode(x, y); nodes.push(n); cur = n; return n; };
  for (const c of cmds) {
    if (c[0] === 'C') { cur.outX = c[1]; cur.outY = c[2]; const nd = add(c[5], c[6]); nd.inX = c[3]; nd.inY = c[4]; continue; }   /* ['C', 制御点 1, 制御点 2, 終点] */
    if (c[0] !== 'A') { if (!cur || Math.hypot(cur.x - c[1], cur.y - c[2]) > 1e-9) add(c[1], c[2]); continue; }
    const [, cx, cy, x, y] = c, r = Math.hypot(cur.x - cx, cur.y - cy), a0 = Math.atan2(cur.y - cy, cur.x - cx);
    let d = Math.atan2(y - cy, x - cx) - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    if (r < 1e-9 || Math.abs(d) < 1e-9) { add(x, y); continue; }
    const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2) - 1e-9)), st = d / n, k = 4 / 3 * Math.tan(st / 4) * r;
    for (let i = 1; i <= n; i++) {
      const b0 = a0 + st * (i - 1), b1 = a0 + st * i; cur.outX = cur.x - Math.sin(b0) * k; cur.outY = cur.y + Math.cos(b0) * k;
      const nd = i === n ? add(x, y) : add(cx + r * Math.cos(b1), cy + r * Math.sin(b1)); nd.inX = nd.x + Math.sin(b1) * k; nd.inY = nd.y - Math.cos(b1) * k;
    }
  }
  if (closed && nodes.length > 1 && Math.hypot(nodes[0].x - cur.x, nodes[0].y - cur.y) < 1e-6) { nodes[0].inX = cur.inX; nodes[0].inY = cur.inY; nodes.pop(); }
  return { type: 'path', closed, nodes };
}
const nppCircle = (cx, cy, r) => nppPath([['M', cx + r, cy], ['A', cx, cy, cx, cy + r], ['A', cx, cy, cx - r, cy], ['A', cx, cy, cx, cy - r], ['A', cx, cy, cx + r, cy]]);
const nppLine = (x1, y1, x2, y2) => nppPath([['M', x1, y1], ['L', x2, y2]], false);
/** 角の丸い四角（縁から d 内側の線も同じ式） */
const nppRect = (W, H, R, d = 0) => { const a = d, b = d, c = W - d, e = H - d, r = R - d;
  return nppPath([['M', a + r, b], ['L', c - r, b], ['A', c - r, b + r, c, b + r], ['L', c, e - r], ['A', c - r, e - r, c - r, e], ['L', a + r, e], ['A', a + r, e - r, a, e - r], ['L', a, b + r], ['A', a + r, b + r, a + r, b]]); };
/** 表表紙（ZIP の側）：左（背の側）は丸み R、右（小口）は上下を欠く。d＝縁から内側の線 */
const nppNotch = (W, H, R, d = 0) => { const N = R - nppFil, Rc = R - nppBand, fx = W - N + nppFil, fy = nppBand - nppFil, r = R - d;
  return nppPath([['M', d + r, d], ['L', W - N - d, d], ['L', W - N - d, fy], ['A', fx, fy, fx, nppBand + d], ['L', W - Rc, nppBand + d], ['A', W - Rc, nppBand + Rc, W - d, nppBand + Rc],
    ['L', W - d, H - nppBand - Rc], ['A', W - Rc, H - nppBand - Rc, W - Rc, H - nppBand - d], ['L', fx, H - nppBand - d], ['A', fx, H - fy, W - N - d, H - fy], ['L', W - N - d, H - d],
    ['L', d + r, H - d], ['A', d + r, H - d - r, d, H - d - r], ['L', d, d + r], ['A', d + r, d + r, d + r, d]]); };
/** 中央（両端が凹む）とフラップ（右の端だけ凹む・左は丸み R） */
const nppCenter = (W, H, R) => { const Rc = R - nppBand, b = nppBand;
  return nppPath([['M', 0, 0], ['L', W, 0], ['L', W, b], ['A', W, R, W - Rc, R], ['L', W - Rc, H - R], ['A', W, H - R, W, H - b], ['L', W, H], ['L', 0, H], ['L', 0, H - b], ['A', 0, H - R, Rc, H - R], ['L', Rc, R], ['A', 0, R, 0, b]]); };
const nppFlap = (W, H, R) => { const Rc = R - nppBand, b = nppBand;
  return nppPath([['M', R, 0], ['L', W, 0], ['L', W, b], ['A', W, R, W - Rc, R], ['L', W - Rc, H - R], ['A', W, H - R, W, H - b], ['L', W, H], ['L', R, H], ['A', R, H - R, 0, H - R], ['L', 0, R], ['A', R, R, R, 0]]); };
/** 内ポケットの切り抜き（小口の側・幅 13.5・上下 7 mm あける。小口の側の角 r10.5・奥の角 r3） */
const nppSlot = H => nppPath([['M', 7, 17.5], ['L', 7, H - 17.5], ['A', 17.5, H - 17.5, 17.5, H - 7], ['A', 17.5, H - 10, 20.5, H - 10], ['L', 20.5, 10], ['A', 17.5, 10, 17.5, 7], ['A', 17.5, 17.5, 7, 17.5]]);
/** D の帯（D カンを通す・手本の形のまま 20 × 59.5） */
const nppD = () => ({ outline: nppPath([['M', 2.5, 52], ['A', 10, 52, 10, 59.5], ['A', 10, 52, 17.5, 52], ['L', 17.5, 25.4], ['C', 19.1, 24.3, 20, 22.5, 20, 20.5], ['L', 20, 10], ['A', 10, 10, 10, 0], ['A', 10, 10, 0, 10], ['L', 0, 20.5], ['C', 0, 22.5, 0.9, 24.3, 2.5, 25.4], ['L', 2.5, 52]]),
  cuts: [nppPath([['M', 6, 19.5], ['L', 14, 19.5], ['A', 14, 20.5, 14, 21.5], ['L', 6, 21.5], ['A', 6, 20.5, 6, 19.5]]), nppCircle(10, 52, 2.5), nppCircle(10, 10, 4.5)] });
/** ペン差し（H の形）：両端に幅 b の棒（高さ Hh・棒の先は丸み b × 4.5）、真ん中に高さ band の帯。棒から帯へは楕円（横 20・縦は帯までの残り）でつなぐ（手本の 65 × 97.3） */
const nppPen = (W, Hh, b, band) => { const k = 0.5523, e = 4.5, bt = (Hh - band) / 2, bb = Hh - bt, rx = Math.max(1, Math.min(20, (W - 2 * b) / 2 - 1)), ry = bt - e;
  return nppPath([['M', 0, 0], ['C', b * k, 0, b, e - e * k, b, e], ['C', b, e + ry * k, b + rx - rx * k, bt, b + rx, bt], ['L', W - b - rx, bt], ['C', W - b - rx + rx * k, bt, W - b, e + ry * k, W - b, e], ['C', W - b, e - e * k, W - b * k, 0, W, 0],
    ['L', W, Hh], ['C', W - b * k, Hh, W - b, Hh - e + e * k, W - b, Hh - e], ['C', W - b, Hh - e - ry * k, W - b - rx + rx * k, bb, W - b - rx, bb], ['L', b + rx, bb], ['C', b + rx - rx * k, bb, b, Hh - e - ry * k, b, Hh - e], ['C', b, Hh - e + e * k, b * k, Hh, 0, Hh], ['L', 0, 0]]); };
/** 格子の線（部品の座標・線の並び）：x + y と y − x が一定の線を 22√2 おきに。ol（平らにした輪郭）の中の区間だけ */
function nppGrid(ol, ax, ay, W, H, off = 0) {
  const st = 22 * Math.SQRT2, out = [], cOf = (sg, k, o) => (sg > 0 ? ax + ay : ay - ax) + k * st + o * Math.SQRT2;
  for (const sg of [1, -1]) {   /* sg 1：y = −x + c（右上がり）、−1：y = x + c */
    for (let k = -12; k <= 12; k++) for (const o of off ? [-off, off] : [0]) {
      const c = cOf(sg, k, o), f = x => sg > 0 ? c - x : c + x, pts = [];
      for (let x = -1; x <= W + 1; x += 0.05) { const y = f(x); if (y >= -1 && y <= H + 1) pts.push({ x, y, in: pointInPolygon({ x, y }, ol) }); }
      const runs = []; let run = null; for (const q of pts) { if (q.in) { if (!run) run = [q.x, q.x]; else run[1] = q.x; } else if (run) { runs.push(run); run = null; } } if (run) runs.push(run);
      /* 縫う列（off あり）：直角に交わる格子の線の両側の列ではさまれた所（ひし形の角どうしのすき間）は縫わない＝ひし形ごとに縁から off の線 */
      const zones = off ? Array.from({ length: 25 }, (_, j) => j - 12).map(j => [-off, off].map(oo => { const c2 = cOf(-sg, j, oo); return sg > 0 ? (c - c2) / 2 : (c2 - c) / 2; }).sort((u, v) => u - v)) : [];
      for (const [xa, xb] of runs) {
        let segs = [[xa, xb]];
        for (const [z0, z1] of zones) segs = segs.flatMap(([u, v]) => z1 <= u || z0 >= v ? [[u, v]] : [[u, Math.min(v, z0)], [Math.max(u, z1), v]].filter(([p, q]) => q - p > 1e-6));
        for (const [u, v] of segs) out.push({ a: { x: u, y: f(u) }, b: { x: v, y: f(v) } });
      }
    }
  }
  return out.filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > 1);
}
export function npadPatternPlan(input = {}) {
  const p = { ...npadParams(input), stitchInset: 2 }, H = p.height, R = p.corner, BW = p.backW, FW = p.frontW, ins = p.stitchInset;
  const XB = p.flapLen, XC = XB + BW - R, XF = XB + BW + p.spineW, CW = p.spineW + 2 * R, LW = p.flapLen + R;
  const parts = [], seams = [], part = o => { parts.push({ folds: [], marks: [], cut: [], ...o }); return o.id; };
  const at = x0 => ({ S: (x, y) => [x - x0, y] });
  const shapeOf = (W, d = 0) => W === BW ? nppRect(W, H, R, d) : nppNotch(W, H, R, d);   /* 裏表紙＝角の丸い四角、表表紙＝小口を欠いた形 */
  const grid = W => nppGrid(flat(shapeOf(W)), BW / 2, H / 2, W, H).map(({ a, b }) => nppLine(a.x, a.y, b.x, b.y));
  const tick = (x1, y1, x2, y2) => nppLine(x1, y1, x2, y2);
  const studs = r => p.snapV.map(v => nppCircle(FW - p.studFromEdge, v, r));
  part({ id: 'flap', name: 'フラップ', t: p.tOut, outline: nppFlap(LW, H, R), cuts: p.snapV.map(v => nppCircle(p.snapFromTip, v, 2.5)), maps: at(0), order: 1 });
  part({ id: 'ob', name: '外裏（裏表紙の外・格子を縫う）', t: p.tOut, outline: nppRect(BW, H, R), guides: grid(BW), maps: at(XB), order: 1 });
  part({ id: 'center', name: '中央（背・リングの鋲）', t: p.tOut, outline: nppCenter(CW, H, R), cuts: [nppCircle(CW / 2, R, 2.5), nppCircle(CW / 2, H - R, 2.5)], maps: at(XC), order: 1 });
  part({ id: 'of', name: '外ZIP（表表紙の外・格子を縫う）', t: p.tOut, outline: nppNotch(FW, H, R), cuts: studs(1.5), guides: grid(FW), maps: at(XF), order: 1 });
  part({ id: 'pb', name: 'パッチ（裏表紙・格子で切り分ける）', t: p.tPatch, outline: nppRect(BW, H, R), guides: grid(BW), maps: at(XB), order: 2 });
  part({ id: 'pf', name: 'パッチ（表表紙・格子で切り分ける）', t: p.tPatch, outline: nppNotch(FW, H, R), cuts: studs(1.5), guides: grid(FW), maps: at(XF), order: 2 });
  part({ id: 'ib', name: '内裏（裏表紙の内）', t: p.tIn, outline: nppRect(BW, H, R), guides: grid(BW), maps: at(XB), order: 3 });
  part({ id: 'pocket', name: '内ポケット', t: p.tIn, outline: nppRect(BW, H, R), cuts: [nppSlot(H)], guides: [tick(BW / 2, 0, BW / 2, 2), tick(BW - 2, H / 2, BW, H / 2), tick(BW / 2, H - 2, BW / 2, H)], maps: at(XB), order: 3 });
  part({ id: 'if', name: '内ZIP（表表紙の内）', t: p.tIn, outline: nppNotch(FW, H, R), guides: [tick(BW / 2, 0, BW / 2, 2), tick(2, H / 2, 0, H / 2), ...studs(1.5)], maps: at(XF), order: 3 });
  part({ id: 'jb', name: '内裏表（裏表紙）', t: p.tIn, outline: nppRect(BW, H, R), guides: [tick(BW / 2, 0, BW / 2, 2)], maps: at(XB), order: 3 });
  part({ id: 'jf', name: '内裏表（表表紙）', t: p.tIn, outline: nppNotch(FW, H, R), cuts: studs(1.5), guides: [tick(BW / 2, 0, BW / 2, 2), tick(2, H / 2, 0, H / 2)], maps: at(XF), order: 3 });
  { const d = nppD(); part({ id: 'dtab', name: 'D の帯（D カン 2 個・各 1 枚）', t: p.tOut, outline: d.outline, cuts: d.cuts, order: 4 }); }
  /* ペン差し（H）：手本は 65 × 97.3（棒 5・帯 52.2）。棒と棒の間 55 は、太さ 12.7 のペンを 1 周くるむ長さ。ペンの太さが変われば、周りの長さ（π × 太さ）だけ伸び縮みする。
     両端の棒は重ねて、裏表紙の小口の外周の縫い（縁から 2 mm）に縫い込む（手本の棒の穴は、その縫いの真っすぐな所の穴と同じ並び） */
  const PW = +(2 * p.barW + 55 + Math.PI * (p.penD - 12.7)).toFixed(1), pc0 = (H - p.barH) / 2;
  if (p.penHolder !== 'none') part({ id: 'pen', name: 'ペン差し（両端を重ねて小口の縫いに）', t: p.tStrap, outline: nppPen(PW, p.barH, p.barW, p.bandH), maps: { S: [(x, y) => [x - XB, y - pc0], (x, y) => [PW - (x - XB), y - pc0]] }, keep: q => q.x < p.barW || q.x > PW - p.barW, order: 4 });
  /* 縫い：表紙ごとに外周を 1 周（縁から 2 mm）。重なる部品（パッチ・内装・フラップ・中央）へ同じ穴を配る。格子は外裏・外ZIP だけ */
  const mvS = (sh, x0) => wpMovePath(sh, x0, 0);
  seams.push({ key: 'LB', src: 'S', split: true, shape: mvS(nppRect(BW, H, R, ins), XB), parts: ['ob', 'pb', 'ib', 'pocket', 'jb', 'flap', 'center', 'pen'] });
  seams.push({ key: 'LF', src: 'S', split: true, shape: mvS(nppNotch(FW, H, R, ins), XF), parts: ['of', 'pf', 'if', 'jf', 'center'] });
  const rows = (W, x0, id) => nppGrid(flat(shapeOf(W, ins + ins)), BW / 2, H / 2, W, H, ins)
    .forEach(({ a, b }, i) => seams.push({ key: id + 'G' + i, src: 'S', split: true, shape: mvS(nppLine(a.x, a.y, b.x, b.y), x0), parts: [id] }));
  rows(BW, XB, 'ob'); rows(FW, XF, 'of');
  const notes = [
    `組み方：表紙は裏表紙（外裏・${BW} mm）と表表紙（外ZIP・${FW} mm）。中央（${wpR1(CW)} mm）を背に、フラップ（${wpR1(LW)} mm）を裏表紙の小口に、それぞれ角の丸み ${R} mm の分だけ重ね、表紙の外周の縫いで一緒に縫う`,
    `N-Patch：パッチを格子（22 mm おき・斜め 45°）で切り分け、外裏・外ZIP の上で、格子の線の両側 ${ins} mm を縫う`,
    `ホック：フラップの先から ${p.snapFromTip} mm、表表紙の小口から ${p.studFromEdge} mm（上下 ${p.snapV.join('・')} mm）。中央の丸い穴（上下 ${R} mm）はリングの鋲`,
    `D の帯は手本の形のまま（大きさは変わらない）`,
    ...(p.penHolder !== 'none' ? [`ペン差し（${wpR1(PW)} × ${wpR1(p.barH)}・帯の高さ ${p.bandH}）：ペン（太さ ${p.penD} mm）を 1 周くるみ、両端の棒を重ねて、裏表紙の小口の外周の縫いに一緒に縫い込む（${p.penHolder === 'out' ? '外側' : '内側'}）`] : []),
  ];
  return { p, parts, seams, notes, dedupe: 1, rows: [['flap', 'ob', 'center', 'of'], ['pb', 'pf', 'ib', 'pocket'], ['if', 'jb', 'jf', 'dtab', ...(p.penHolder !== 'none' ? ['pen'] : [])]], sizes: { W: BW, H, end: XF + FW } };
}
/** N-Pad の型紙の文書 */
export function buildNpadPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = npadPatternPlan(input), { p } = plan;
  const head = `N-Pad（Micro5）の型紙：高さ ${p.height} mm・裏表紙 ${p.backW}・背 ${p.spineW}・表表紙 ${p.frontW}・フラップ ${p.flapLen} mm・角 R${p.corner}・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  const r = planToDoc(plan, { tools, gap, rows: plan.rows, head, role: 'npad-' });
  r.doc.walletStudio = { tpl: 'npad', params: p };
  return r;
}
