// 三つ折りのカード入れの立体（計算だけ・DOM なし）。手本はオーダーで作った三つ折り（面 70×95）で、2026-12-16 に事業主が断面図で合格を出した作り。
// 作り：
//   ・表革 1 枚：左の面 P1｜背 1｜真ん中の面 P2｜背 2｜3 枚目の面 P3。ひな形はパッチなしの 1 枚（2.0 mm・事業主 2026-12-16 決定A。パッチワークはライブラリで別に選ぶ）
//   ・閉じ方：P3 を背 2 で P2 の上へ内へ折り、その上から P1 を背 1 でかぶせる（閉じると P1 が上、P2 が下）
//   ・カード 3 枚：すべて縦向き・内側から入れて奥（外側の縫いの 2 mm 手前）で止まる。P1・P3 は窓の面（取り出し用の窓つき）、P2 は IC カードのポケット（前の革から 6 mm 出てつまめる）
//   ・内装（窓の面・IC ポケットの前の革）は 1.5 mm（全作品 1.5 mm・事業主 2026-12-16 決定A）
//   ・ベルト：根元は P2 の外側（背 2 の側の縦の縫いで一緒に留める）、背 2 の外を回って P1 の上へ。端に真鍮ホック
// 座標：x＝見開きの左右（P2 の背 1 の端が x=0）、y＝高さ（下 0 → 上）、z＝厚み（0 が P2 の表革の内側の面）。単位 mm。
//   表革の長さ s：P1 −L1−W〜−L1、背 1 −L1〜0、P2 0〜W、背 2 W〜W+L2、P3 W+L2〜W+L2+W3。
// 材料の名前：outer（表革）・face（窓の面）・ic（IC ポケットの前の革）・strap（ベルト）・card0〜2（カード）・metal（ホック）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, filletPath, roundRange, slab, stitches } from './wallet_bifold.js';

const triClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const triSmooth = (a, b, x) => { const t = triClamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function triDefaults() {
  return {
    W: 70, height: 95, W3: null, corner: 3,   /* 面 70×95（縦のカードに合わせて狭める・高さは縦のカードが縫いに当たらない下限）。W3：3 枚目の面の幅（無指定なら W−4＝手本の 66：カード 54＋口の側 7＋奥の縫いまで 5） */
    tOut: 2.0, tFace: 1.5, tIcFace: 1.5, tStrap: 1.5, tCard: 0.76,
    cardW: 54, cardH: 85.6, strapW: 16, strapTop: 20, strapIn: 8,
    stitchInset: 3, stitchPitch: 3.95, clearance: 0.6,
    cardColors: ['#f3efe6', '#e6ebf0', '#f6ead8'],
  };
}
/** 寸法と厚み（input で上書きできる）。背の長さは表革の内側の面（L1・L2）と、型紙に使う厚みの中心（L1mid・L2mid） */
/** 変えられる大きさの範囲（最小は手本＝これより小さいと縦のカードが縫いに当たる。2026-12-17 事業主「変えられるようにする」） */
export const TRI_SIZE = { W: [70, 120], height: [95, 160] };
export function triParams(input = {}) {
  const p = { ...triDefaults(), ...input };
  for (const [k, [lo, hi]] of Object.entries(TRI_SIZE)) p[k] = triClamp(Number(p[k]) || lo, lo, hi);
  p.W3 = p.W3 ?? p.W - 4;   /* 3 枚目の面は真ん中の面より 4 mm 狭い（手本 70 → 66）。面を広げると一緒に広がる */
  p.panelW = p.W;
  p.st1 = p.tCard + p.tFace;                                   /* P1・P3：カード＋窓の面 */
  p.st2 = p.tCard + p.tIcFace;                                 /* P2：IC カード＋前の革 */
  p.gap2 = +(p.st2 + p.st1 + p.clearance).toFixed(2);          /* 背 2：P2 と P3 の表革の内側どうし */
  p.gap1 = +(p.gap2 + p.tOut + p.st1 + p.clearance).toFixed(2); /* 背 1：P1 と P2 の表革の内側どうし（あいだに折った P3） */
  p.r2 = p.gap2 / 2; p.L2 = +(p.gap2 + p.r2 * (Math.PI - 2)).toFixed(1);
  p.r1 = Math.min(p.gap1 / 2, 6); p.L1 = +(p.gap1 + p.r1 * (Math.PI - 2)).toFixed(1);
  p.L1mid = +(p.L1 + Math.PI * p.tOut / 2).toFixed(1); p.L2mid = +(p.L2 + Math.PI * p.tOut / 2).toFixed(1);   /* 180° 曲げる背は、厚みの中心で π×t/2 長い（型紙の背の幅） */
  p.closedThickness = +(p.gap1 + 2 * p.tOut).toFixed(1);
  /* ベルト：背 2 の外側をまっすぐ上がる所（中心）と、閉じたときの上の所。ホックはベルトの先から 8 mm */
  p.strapX = p.W + p.r2 + p.tOut + p.tStrap / 2 + 0.4;
  p.strapZ0 = -(p.tOut + p.tStrap / 2 + 0.02); p.strapZ1 = p.gap1 + p.tOut + p.tStrap / 2 + 0.02;
  const r = 3, run1 = p.strapX - r - (p.W - p.strapIn);
  p.strapLen = +(run1 + Math.PI * r + (p.strapZ1 - p.strapZ0 - 2 * r) + p.strapTop).toFixed(1);
  p.studU = +(p.strapX - r - (p.strapTop - 8)).toFixed(1);   /* ホックの位置：P1 の背 1 の側の端からの距離 */
  return p;
}
/** 革を選べるパーツ（行の順） */
export function triParts() {
  return [
    { key: 'outer', name: '表革（外装）', thick: 'tOut' },
    { key: 'face', name: '窓の面（左・3 枚目）', thick: 'tFace' },
    { key: 'ic', name: 'IC ポケットの前の革', thick: 'tIcFace' },
    { key: 'strap', name: 'ベルト', thick: 'tStrap' },
  ];
}
/** 部品の位置（面ごとの座標 u＝その面の折り目の側から、v＝下から） */
export function triLayout(p) {
  const W = p.W, H = p.height, ins = p.stitchInset, cv0 = (H - p.cardH) / 2;
  const thumbOn = c => { const uc = c.u0 + p.cardW / 2, vc = H / 2; return { u0: uc - 13, u1: uc + 13, v0: vc - 7.5, v1: vc + 7.5, r: 7.5 }; };   /* 取り出し用の窓：カードの真ん中 */
  const end = w => w - ins - 2;   /* カードの奥の端：外側の縫いの 2 mm 手前 */
  const c1 = { u0: end(W) - p.cardW, v0: cv0 }, cIC = { u0: end(W) - p.cardW, v0: cv0 }, c3 = { u0: end(p.W3) - p.cardW, v0: cv0 };
  return {
    p1: { face: { u0: 6, u1: W, hole: thumbOn(c1) }, card: c1 },       /* 口は背 1 の側（u＝6） */
    p2: { ic: { u0: cIC.u0 + 6, u1: W - 0.5 }, card: cIC },             /* IC：口は背 1 の側 */
    p3: { face: { u0: 6, u1: p.W3, hole: thumbOn(c3) }, card: c3 },     /* 口は背 2 の側 */
  };
}

/* ---------- 折り：背を U の字に曲げる道 ---------- */
function triChain(start, sg, segs) {
  const nOf = a => [sg * -Math.sin(a), sg * Math.cos(a)];
  const marks = []; let x = start.x, z = start.z, a = start.a, d0 = 0;
  for (const s of segs) {
    marks.push({ d0, x, z, a, s });
    if (s.r && s.len > 0) { const [nx, nz] = nOf(a), cx = x + nx * s.r, cz = z + nz * s.r, a2 = a + sg * s.len / s.r, [mx, mz] = nOf(a2); x = cx - mx * s.r; z = cz - mz * s.r; a = a2; }
    else { x += Math.cos(a) * s.len; z += Math.sin(a) * s.len; }
    d0 += s.len;
  }
  return d => {
    let m = marks[0]; for (const q of marks) if (d >= q.d0) m = q;
    const l = d - m.d0;
    if (m.s.r && m.s.len > 0) { const [nx, nz] = nOf(m.a), cx = m.x + nx * m.s.r, cz = m.z + nz * m.s.r, a2 = m.a + sg * l / m.s.r, [mx, mz] = nOf(a2); return { x: cx - mx * m.s.r, z: cz - mz * m.s.r, nx: mx, nz: mz }; }
    const [nx, nz] = nOf(m.a); return { x: m.x + Math.cos(m.a) * l, z: m.z + Math.sin(m.a) * l, nx, nz };
  };
}
const triHinge = (L, phi, r) => { const arc = Math.min(r * phi / 2, L / 2); return [{ len: arc, r }, { len: Math.max(0, L - 2 * arc) }, { len: arc, r }]; };
/** 開き具合 theta（0＝平らに開く・π＝閉じる）。前半で P3 を折り、後半で P1 をかぶせる */
export function triFrame(p, theta) {
  const t = triClamp(theta / Math.PI, 0, 1), phi2 = Math.PI * triSmooth(0, 0.55, t), phi1 = Math.PI * triSmooth(0.45, 1, t);
  const rr = (L, gap) => triClamp((L - gap) / (Math.PI - 2), 0.8, gap / 2);
  const left = triChain({ x: 0, z: 0, a: Math.PI }, -1, [...triHinge(p.L1, phi1, rr(p.L1, p.gap1)), { len: p.W + 60 }]);
  const right = triChain({ x: p.W, z: 0, a: 0 }, 1, [...triHinge(p.L2, phi2, rr(p.L2, p.gap2)), { len: p.W3 + 60 }]);
  const at = s => s < 0 ? left(-s) : s <= p.W ? { x: s, z: 0, nx: 0, nz: 1 } : right(s - p.W);
  const map = (s, v, w) => { const q = at(s); return [q.x + q.nx * w, v, q.z + q.nz * w]; };
  return { map, t, phi1, phi2 };
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function triMesh(input = {}, theta = 0.9) {
  const p = triParams(input), F = triFrame(p, theta), map = F.map, mb = new MeshBuilder(), Y = triLayout(p);
  const W = p.W, H = p.height, L1 = p.L1, L2 = p.L2, W3 = p.W3, cr = p.corner, ins = p.stitchInset, pitch = p.stitchPitch;
  const S0 = -L1 - W, S1 = W + L2 + W3;
  const sOf = { 1: u => -L1 - u, 2: u => u, 3: u => W + L2 + u };

  /* 表革：1 枚の続き。背 1・背 2 は細かく割る */
  const dense = [[-L1 - 1, 1, 0.5], [W - 1, W + L2 + 1, 0.4], [S0, S0 + cr + 1, 0.4], [S1 - cr - 1, S1, 0.4]];
  slab(mb, { cols: columns(S0, S1, 4, dense), lo: a => roundRange(a, S0, S1, 0, H, cr)[0], hi: a => roundRange(a, S0, S1, 0, H, cr)[1], rows: 10, t: p.tOut, w0: -p.tOut, map, mat: 'outer', edgeMat: 'edge:outer' });
  /* 表に出る縫い：P1・背 1・P2 をひと続きの四角で 1 周（型紙の外周と同じ）、P3 は面の 4 辺 */
  stitches(mb, { pts: filletPath([[0, ins], [S0 + ins, ins], [S0 + ins, H - ins], [W - ins, H - ins], [W - ins, ins], [0.01, ins]], Math.max(0.5, cr - ins)), pitch, map, w: -p.tOut, outSign: -1 });
  stitches(mb, { pts: filletPath([[W + L2 + ins, ins], [S1 - ins, ins], [S1 - ins, H - ins], [W + L2 + ins, H - ins], [W + L2 + ins, ins + 0.01]], Math.max(0.5, cr - ins)), pitch, map, w: -p.tOut, outSign: -1 });

  /* 面の上に 1 枚置く（窓の穴は 4 本の帯に分ける） */
  const piece = ({ pn, u0, u1, v0, v1, w0, t, mat, edge = 'edge:' + mat, rad = cr, holes = [] }) => {
    const sf = sOf[pn], a0 = Math.min(sf(u0), sf(u1)), a1 = Math.max(sf(u0), sf(u1));
    const R = typeof rad === 'number' ? { bl: rad, br: rad, tl: rad, tr: rad } : rad;
    const outer = a => roundRange(a, a0, a1, v0, v1, R);
    if (!holes.length) { slab(mb, { cols: columns(a0, a1, 3, [[a0, a0 + 4, 0.4], [a1 - 4, a1, 0.4]]), lo: a => outer(a)[0], hi: a => outer(a)[1], rows: 8, t, w0, map, mat, edgeMat: edge }); return; }
    const h = holes[0], ha0 = Math.min(sf(h.u0), sf(h.u1)), ha1 = Math.max(sf(h.u0), sf(h.u1)), hr = Math.min(h.r, (ha1 - ha0) / 2 - 0.01, (h.v1 - h.v0) / 2 - 0.01);
    const hole = a => roundRange(a, ha0, ha1, h.v0, h.v1, hr);
    const band = (b0, b1, lo, hi) => slab(mb, { cols: columns(b0, b1, 2, [[b0, b0 + 4, 0.3], [b1 - 4, b1, 0.3]]), lo, hi, rows: 8, t, w0, map, mat, edgeMat: edge });
    band(a0, ha0, a => outer(a)[0], a => outer(a)[1]); band(ha1, a1, a => outer(a)[0], a => outer(a)[1]);
    band(ha0, ha1, a => outer(a)[0], a => hole(a)[0]); band(ha0, ha1, a => hole(a)[1], a => outer(a)[1]);
  };
  const card = (pn, c, mat) => piece({ pn, u0: c.u0, u1: c.u0 + p.cardW, v0: c.v0, v1: c.v0 + p.cardH, w0: 0.02, t: p.tCard * 0.92, mat, edge: mat, rad: 3 });
  const sew = (pn, uv, w, outSign = 1) => stitches(mb, { pts: uv.map(([u, v]) => [sOf[pn](u), v]), pitch, map, w, outSign });
  const sq = { bl: 0, br: 0, tl: 0, tr: 0 };

  /* P1：窓の面（口は背 1 の側）。縫いはコの字（上・外の端・下） */
  card(1, Y.p1.card, 'card0');
  piece({ pn: 1, u0: Y.p1.face.u0, u1: Y.p1.face.u1, v0: 0, v1: H, w0: p.tCard, t: p.tFace, mat: 'face', rad: { ...sq, bl: cr, tl: cr }, holes: [Y.p1.face.hole] });
  sew(1, [[Y.p1.face.u0 + 0.5, ins], [W - ins, ins], [W - ins, H - ins], [Y.p1.face.u0 + 0.5, H - ins]], p.st1);
  /* P2：IC ポケット（口は背 1 の側）。縫いは上・下と、背 2 の側の縦（ベルトの根元もここで留める） */
  card(2, Y.p2.card, 'card1');
  piece({ pn: 2, u0: Y.p2.ic.u0, u1: Y.p2.ic.u1, v0: 0, v1: H, w0: p.tCard, t: p.tIcFace, mat: 'ic', rad: sq });
  sew(2, [[Y.p2.ic.u0 + 0.5, ins], [W - ins, ins], [W - ins, H - ins], [Y.p2.ic.u0 + 0.5, H - ins]], p.st2);
  /* P3：窓の面（口は背 2 の側）。縫いはコの字（上・自由な端・下） */
  card(3, Y.p3.card, 'card2');
  piece({ pn: 3, u0: Y.p3.face.u0, u1: Y.p3.face.u1, v0: 0, v1: H, w0: p.tCard, t: p.tFace, mat: 'face', rad: { ...sq, br: cr, tr: cr }, holes: [Y.p3.face.hole] });
  sew(3, [[Y.p3.face.u0 + 0.5, ins], [W3 - ins, ins], [W3 - ins, H - ins], [Y.p3.face.u0 + 0.5, H - ins]], p.st1);

  /* ベルト：閉じ終わり（P1 が重なる）にあわせて背 2 の外を回る */
  const wrap = Math.PI * triSmooth(0.85, 1.0, F.t), r1 = 3;
  const z0 = p.strapZ0, xV = p.strapX, Dz = p.strapZ1 - z0, run1 = xV - r1 - (W - p.strapIn);
  const sChain = triChain({ x: W - p.strapIn, z: z0, a: 0 }, 1, [{ len: run1 }, { len: r1 * wrap / 2, r: r1 }, { len: Dz - 2 * r1 }, { len: r1 * wrap / 2, r: r1 }, { len: p.strapTop + 40 }]);
  const sLen = p.strapLen, vS0 = H / 2 - p.strapW / 2, vS1 = H / 2 + p.strapW / 2;
  const smap = (d, v, w) => { const q = sChain(d); return [q.x - q.nx * w, v, q.z - q.nz * w]; };
  const srr = d => roundRange(d, 0, sLen, vS0, vS1, { br: p.strapW / 2 - 0.5, tr: p.strapW / 2 - 0.5, bl: 0, tl: 0 });
  slab(mb, { cols: columns(0, sLen, 2, [[sLen - 10, sLen, 0.5]]), lo: d => srr(d)[0], hi: d => srr(d)[1], rows: 6, t: p.tStrap, w0: -p.tStrap / 2, map: smap, mat: 'strap', edgeMat: 'edge:strap' });
  stitches(mb, { pts: [[p.strapIn - ins, vS0 + 2], [p.strapIn - ins, vS1 - 2]], pitch, map: smap, w: -p.tStrap / 2, outSign: 1 });   /* 根元の縫い（P2 の縦の縫いと同じ線） */
  const hd = sLen - 8;
  slab(mb, { cols: columns(hd - 5, hd + 5, 0.5), lo: d => roundRange(d, hd - 5, hd + 5, H / 2 - 5, H / 2 + 5, 4.99)[0], hi: d => roundRange(d, hd - 5, hd + 5, H / 2 - 5, H / 2 + 5, 4.99)[1], rows: 8, t: 2.2, w0: p.tStrap / 2, map: smap, mat: 'metal', edgeMat: 'metal', round: 0.9 });
  slab(mb, { cols: columns(hd - 3.5, hd + 3.5, 0.5), lo: d => roundRange(d, hd - 3.5, hd + 3.5, H / 2 - 3.5, H / 2 + 3.5, 3.49)[0], hi: d => roundRange(d, hd - 3.5, hd + 3.5, H / 2 - 3.5, H / 2 + 3.5, 3.49)[1], rows: 6, t: 0.8, w0: -p.tStrap / 2 - 0.8, map: smap, mat: 'metal', edgeMat: 'metal', round: 0.9 });

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal' && !g.mat.includes('strap')) { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), designThickness: p.closedThickness, allThickness: +(mx[2] - mn[2]).toFixed(1), r1: +p.r1.toFixed(1), r2: +p.r2.toFixed(1) } };
}
