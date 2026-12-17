// N-through（システム手帳 mini6・窓つき）の立体と型紙（計算だけ・DOM なし）。手本は事業主の図面「N-Through Mini6 143×244mm」（後方部\01_Nsfactory_CAD_data\●N-through\mini6\N-through mini6.json）と作品写真。
// 作り（図面から手で組む・2026-12-17）：
//   ・表革 1 枚：外形 244 × 143・角 R8。表と裏の表紙にそれぞれ窓 80 × 128（角 R10・外の端から 10 mm・上下 7.5 mm）。背の真ん中に、リングの土台を留める穴 2 つ（76.8 mm おき）
//   ・内装 1 枚：表革と同じ形（窓も同じ所を抜く）。1.5 mm（2026-12-16 事業主決定：内装は全作品 1.5 mm）。窓の透明シートは表革と内装のあいだに挟む（立体では描かない＝窓から中のリングが見える）
//   ・縫い：外のふちと、窓のまわり（窓の端から 3 mm）
//   ・リング 6 本（内径 20 mm・19 mm おき）と土台は背の内側。背の幅 30 mm は推定（図面に背の線が無い）
// 開け閉め theta：0＝開いて机に平らに置いた所 〜 π＝閉じた所（裏表紙が机、背が立ち、表表紙が上）。背の両わきの折れが theta/2 ずつ曲がる。
// 座標：立体は [y, x, z]。y＝断面の向き（裏表紙の外の端が 0）、x＝高さ（0〜143）、z＝厚み（机の上が +z）。単位 mm。
// 材料の名前：body（表革）・inner（内装）・metal（リング・土台・ねじ）・thread（糸）。コバは 'edge:' を付けた名前。
// 寸法は nthroughParams(input) ですべて上書きできる（範囲は NTHROUGH_SIZE・寸法欄は nthroughSizeFields）。型紙は buildNthroughPatternDoc（2026-12-18）。
// ⛔ この部品のファイルの一番外に置く名前は、すべて nt か nthrough で始める（オフライン版は全部の部品を 1 つにまとめるため）。
import { MeshBuilder, columns, roundRange, slab, stitches, snapDome, filletPath } from './wallet_bifold.js';
import { newDoc, defaultTools, arcLength, flattenShape, pathNode } from './geometry.js';
import { holesAlong } from './wallet_builder.js';
import { pointInPolygon } from './sim3d.js';

const ntClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function nthroughDefaults() {
  return {
    W: 244, H: 143, corner: 8,                 /* 外形（図面） */
    spine: 30,                                 /* 背の幅（推定） */
    winW: 80, winH: 128, winR: 10, winSide: 10, /* 窓（図面）：外の端から 10 mm */
    winTop: null,                              /* 窓の下の端（高さ 0 から）。null で上下の真ん中（図面は上下 7.5 mm） */
    holePitch: 76.8, holeR: 2.5,               /* 背の穴（図面） */
    rings: 6, ringPitch: 19, ringIn: 20, ringOut: 23,
    tBody: 1.8, tInner: 1.5, tSheet: 0.3,      /* 透明シートの厚みは推定 */
    sheetMargin: 7.5,                          /* 透明シートは窓より上下左右 7.5 mm 大きい（図面 half の 95 × 143・角 R17.5） */
    rBend: 5, stitchInset: 3, winStitch: 3, stitchPitch: 3.95,
  };
}
/** 寸法の範囲 [最小, 最大]。nthroughParams はこの範囲に丸めてから、窓が外形からはみ出さないように詰める */
export const NTHROUGH_SIZE = {
  W: [150, 400], H: [80, 260], corner: [0, 25], spine: [10, 80],
  winW: [20, 200], winH: [20, 240], winR: [0, 30], winSide: [3, 40],
  holePitch: [10, 200], holeR: [1, 5],
  rings: [1, 9], ringPitch: [5, 40], ringIn: [8, 40], ringOut: [9, 48],
  tBody: [0.5, 3], tInner: [0.5, 3], tSheet: [0.1, 1], sheetMargin: [0, 20],
  rBend: [1, 15], stitchInset: [1, 8], winStitch: [1, 10], stitchPitch: [2, 8],
};
/** 財布の工房の寸法欄（よく変えるものから順に）。key は nthroughDefaults の名前 */
export function nthroughSizeFields() {
  const f = (key, label, step, note) => ({ key, label, min: NTHROUGH_SIZE[key][0], max: NTHROUGH_SIZE[key][1], step, note });
  return [
    f('H', '高さ', 0.5, '外形の高さ（mini6 は 143）'),
    f('W', '幅（開いた横）', 0.5, '開いて平らにした横の長さ（mini6 は 244）'),
    f('winW', '窓の幅', 0.5, '表紙の窓の横（両方の表紙に同じ窓）'),
    f('winH', '窓の高さ', 0.5, '窓の縦。上下の真ん中に置く'),
    f('winSide', '窓の位置（外の端から）', 0.5, '表紙の外の端から窓までの長さ'),
    f('spine', '背の幅', 0.5, 'リングの付く背の幅（推定 30）'),
    f('corner', '角の丸み', 0.5, '外形の角 R'),
    f('winR', '窓の角の丸み', 0.5, '窓の角 R'),
    f('holePitch', '背の穴の間', 0.1, 'リングの土台を留める穴 2 つの間'),
    f('ringIn', 'リングの内径', 1, 'リングの内径（mm）'),
    f('stitchInset', '縫いの位置（外のふちから）', 0.5, '外のふちから縫い線まで'),
  ];
}
const ntNum = (v, lo, hi) => ntClamp(Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : lo, lo, hi);
/** 窓（左の表紙・下の端 b0）の角の丸みが、外形を m だけ内に寄せた形に収まるか */
function ntWinInside(p, m = 3) {
  const c = p.corner, a0 = p.winSide, a1 = p.winSide + p.winW, b0 = p.winTop, b1 = p.winTop + p.winH, r = p.winR;
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8 * Math.PI / 2, dx = r * (1 - Math.cos(t)), dy = r * (1 - Math.sin(t));
    pts.push([a0 + dx, b0 + dy], [a0 + dx, b1 - dy], [a1 - dx, b0 + dy], [a1 - dx, b1 - dy]);
  }
  const ci = Math.max(0, c - m), cx = m + ci, cyLo = m + ci, cyHi = p.H - m - ci;
  return pts.every(([x, y]) => {
    if (x < m - 1e-9 || y < m - 1e-9 || y > p.H - m + 1e-9) return false;
    if (x < cx && y < cyLo) return Math.hypot(x - cx, y - cyLo) <= ci + 1e-9;
    if (x < cx && y > cyHi) return Math.hypot(x - cx, y - cyHi) <= ci + 1e-9;
    return true;
  });
}
/** 寸法と厚み（input で上書きできる）。範囲は NTHROUGH_SIZE。窓は外形からはみ出さないように詰める */
export function nthroughParams(input = {}) {
  const p = { ...nthroughDefaults(), ...input };
  for (const [k, [lo, hi]] of Object.entries(NTHROUGH_SIZE)) p[k] = ntNum(p[k], lo, hi);
  p.rings = Math.round(p.rings);
  p.corner = Math.min(p.corner, p.H / 2 - 1, p.W / 6);
  p.spine = Math.min(p.spine, p.W - 60);                     /* 表紙は少なくとも 30 mm */
  p.rBend = Math.min(p.rBend, p.spine / 2);
  p.cover = (p.W - p.spine) / 2;
  /* 窓：表紙の平らな所（背の折れから 5 mm 手前まで）と、外形の 3 mm 内に収める */
  p.winSide = Math.min(p.winSide, p.cover - 25);
  p.winW = Math.min(p.winW, p.cover - p.winSide - 5);
  p.winH = Math.min(p.winH, p.H - 6);
  p.winTop = p.winTop == null || p.winTop === '' || !Number.isFinite(Number(p.winTop)) ? (p.H - p.winH) / 2 : ntClamp(Number(p.winTop), 3, p.H - p.winH - 3);
  p.winR = Math.min(p.winR, p.winW / 2, p.winH / 2);
  /* 外形の角が大きいと窓の角が外へ出る：まず窓の角を丸め、足りなければ窓を内へ寄せて縮める */
  for (let i = 0; i < 200 && !ntWinInside(p); i++) {
    if (p.winR < Math.min(p.winW, p.winH) / 2 - 0.25) { p.winR += 0.5; continue; }
    p.winSide = Math.min(p.winSide + 0.5, p.cover - 15); p.winW = Math.max(10, Math.min(p.winW - 0.5, p.cover - p.winSide - 5)); p.winH = Math.max(10, p.winH - 1); p.winTop = (p.H - p.winH) / 2;
    p.winR = Math.min(p.winR, p.winW / 2, p.winH / 2);
  }
  p.ringOut = Math.max(p.ringOut, p.ringIn + 1);
  if (p.rings > 1) p.ringPitch = Math.min(p.ringPitch, (p.H - 20) / (p.rings - 1));
  p.holePitch = Math.min(p.holePitch, p.H - 2 * (p.holeR + 4));
  p.sMid = p.W / 2;
  p.windows = [[p.winSide, p.winSide + p.winW], [p.W - p.winSide - p.winW, p.W - p.winSide]];
  p.holeXs = [p.H / 2 - p.holePitch / 2, p.H / 2 + p.holePitch / 2];
  p.ringXs = Array.from({ length: p.rings }, (_, i) => p.H / 2 + (i - (p.rings - 1) / 2) * p.ringPitch);
  return p;
}
/** 革を選べるパーツ（行の順） */
export function nthroughParts() {
  return [
    { key: 'body', name: '表革（窓枠・背）', thick: 'tBody' },
    { key: 'inner', name: '内装（窓枠・背の内側）', thick: 'tInner' },
  ];
}

/* ---------- 断面の道：まっすぐと左回りの円弧。at(s) は外の面の点と、内向きの法線 ---------- */
function ntChain(segs) {
  const marks = []; let y = 0, z = 0, d = 0, s = 0;
  for (const g of segs) {
    const len = g.turn != null ? g.turn * g.r : Math.max(0, g.len);
    marks.push({ s0: s, y, z, d, g, len });
    if (g.turn != null) { const cy = y - Math.sin(d) * g.r, cz = z + Math.cos(d) * g.r, d2 = d + g.turn; y = cy + Math.sin(d2) * g.r; z = cz - Math.cos(d2) * g.r; d = d2; }
    else { y += Math.cos(d) * len; z += Math.sin(d) * len; }
    s += len;
  }
  const at = q => {
    let m = marks[0]; for (const k of marks) if (q >= k.s0) m = k;
    let u = q - m.s0, dd = m.d, py, pz;
    if (m.g.turn != null && m.g.turn > 1e-9) {
      const cy = m.y - Math.sin(m.d) * m.g.r, cz = m.z + Math.cos(m.d) * m.g.r;
      if (u <= m.len) { dd = m.d + u / m.g.r; py = cy + Math.sin(dd) * m.g.r; pz = cz - Math.cos(dd) * m.g.r; }
      else { dd = m.d + m.g.turn; const ey = cy + Math.sin(dd) * m.g.r, ez = cz - Math.cos(dd) * m.g.r; u -= m.len; py = ey + Math.cos(dd) * u; pz = ez + Math.sin(dd) * u; }
    } else { py = m.y + Math.cos(dd) * u; pz = m.z + Math.sin(dd) * u; }
    return { y: py, z: pz, ny: -Math.sin(dd), nz: Math.cos(dd), ty: Math.cos(dd), tz: Math.sin(dd) };
  };
  return { at, len: s };
}
/** 開き具合 theta の断面の道（表革の外の面）。背の両わきで theta/2 ずつ曲がる */
export function nthroughFrame(input = {}, theta = Math.PI) {
  const p = nthroughParams(input), a = ntClamp(theta, 0, Math.PI) / 2, r = p.rBend, arc = r * a;
  const C = ntChain([{ len: p.cover - arc / 2 }, { turn: a, r }, { len: p.spine - arc }, { turn: a, r }, { len: p.cover - arc / 2 + 1 }]);
  return { p, a, C };
}

/* ---------- 小さな立体：輪（npad.js と同じ作り） ---------- */
const ntV = (p, n, u = [0, 0]) => ({ p, n, u });
const ntAdd3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], ntMul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const ntNrm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function ntTorus(mb, mat, c, e1, e2, R, r, seg = 40, tube = 10) {
  const ax = ntNrm3([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
  const P = (a, b) => { const d = ntAdd3(ntMul3(e1, Math.cos(a)), ntMul3(e2, Math.sin(a))), n = ntAdd3(ntMul3(d, Math.cos(b)), ntMul3(ax, Math.sin(b))); return ntV(ntAdd3(c, ntAdd3(ntMul3(d, R), ntMul3(n, r))), n); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a0 = i / seg * 2 * Math.PI, a1 = (i + 1) / seg * 2 * Math.PI, b0 = j / tube * 2 * Math.PI, b1 = (j + 1) / tube * 2 * Math.PI;
    mb.quad(mat, P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1));
  }
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function nthroughMesh(input = {}, theta = Math.PI) {
  const fr = nthroughFrame(input, theta), { p, C } = fr, mb = new MeshBuilder();
  const W = p.W, H = p.H, tb = p.tBody, ti = p.tInner, cr = p.corner;
  const map = (s, x, w) => { const q = C.at(s); return [q.y + q.ny * w, x, q.z + q.nz * w]; };   /* a＝断面の長さ s、b＝高さ x */
  const bend0 = p.cover, bend1 = p.cover + p.spine;
  const dense = [[0, cr + 1, 0.5], [W - cr - 1, W, 0.5], [bend0 - 1, bend0 + p.rBend * Math.PI / 2 + 1, 0.4], [bend1 - p.rBend * Math.PI / 2 - 1, bend1 + 1, 0.4]];
  for (const [w0, w1] of p.windows) dense.push([w0, w0 + p.winR + 1, 0.5], [w1 - p.winR - 1, w1, 0.5]);
  const outer = s => roundRange(s, 0, W, 0, H, cr);
  const win = (s, k) => roundRange(s, p.windows[k][0], p.windows[k][1], p.winTop, p.winTop + p.winH, p.winR);
  /* 板を窓のところで分ける：窓の無い所は 1 枚、窓のある所は窓の下と上の 2 枚 */
  const sheet = (w0, t, mat) => {
    const cuts = [0, p.windows[0][0], p.windows[0][1], p.windows[1][0], p.windows[1][1], W];
    for (let i = 0; i < cuts.length - 1; i++) {
      const cols = columns(cuts[i], cuts[i + 1], 2, dense), k = i === 1 ? 0 : i === 3 ? 1 : -1;
      const base = { cols, rows: k < 0 ? 24 : 4, t, w0, map, mat, edgeMat: 'edge:' + mat };
      if (k < 0) slab(mb, { ...base, lo: s => outer(s)[0], hi: s => outer(s)[1] });
      else {
        slab(mb, { ...base, lo: s => outer(s)[0], hi: s => win(s, k)[0] });
        slab(mb, { ...base, lo: s => win(s, k)[1], hi: s => outer(s)[1] });
      }
    }
  };
  sheet(0, tb, 'body');
  sheet(tb, ti, 'inner');

  /* 縫い目：外のふち（表と内装の両面）と、窓のまわり */
  const ins = p.stitchInset, pitch = p.stitchPitch;
  const ring = (a0, a1, b0, b1, r) => filletPath([[(a0 + a1) / 2, b0], [a1, b0], [a1, b1], [a0, b1], [a0, b0], [(a0 + a1) / 2 - 0.01, b0]], r);
  const runs = [ring(ins, W - ins, ins, H - ins, Math.max(0.5, cr - ins))];
  for (const [w0, w1] of p.windows) runs.push(ring(w0 - p.winStitch, w1 + p.winStitch, p.winTop - p.winStitch, p.winTop + p.winH + p.winStitch, p.winR + p.winStitch));
  for (const pts of runs) {
    stitches(mb, { pts, pitch, map, w: 0, outSign: -1 });
    stitches(mb, { pts, pitch, map, w: tb + ti, outSign: 1 });
  }

  /* 背：外にねじの頭 2 つ、内にリングの土台とリング 6 本 */
  const sMid = p.sMid;
  for (const x of p.holeXs) snapDome(mb, map, sMid, x);
  const baseL = (p.rings - 1) * p.ringPitch + 20, wIn = tb + ti;
  slab(mb, { cols: columns(sMid - 7.5, sMid + 7.5, 1.5), lo: () => (H - baseL) / 2, hi: () => (H + baseL) / 2, rows: 6, t: 1.2, w0: wIn, map, mat: 'metal', edgeMat: 'metal', round: 0.3 });
  const q = C.at(sMid), nIn = [q.ny, 0, q.nz], tng = [q.ty, 0, q.tz];
  const ringR = (p.ringIn + p.ringOut) / 4, ringT = (p.ringOut - p.ringIn) / 4, rc = map(sMid, 0, wIn + 1.2 + ringR - 0.5);
  for (const x of p.ringXs) ntTorus(mb, 'metal', [rc[0], x, rc[2]], nIn, tng, ringR, ringT);

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), coverW: p.cover, spine: p.spine, innerGap: +(p.spine - 2 * wIn).toFixed(1), ringOut: p.ringOut, bendDeg: +(fr.a * 180 / Math.PI).toFixed(1) } };
}

/* ====================================================================================
 * 型紙（N's CAD の文書）。図面「N-Through Mini6 143×244mm」と同じ向き：横＝開いた幅（裏表紙の外の端が 0）、縦＝高さ。
 *   表革・内装：W × H・角 R・表と裏の表紙に窓の切り抜き・背の中心に折り線と金具の穴 2 つ。
 *   窓の透明シート 2 枚：窓より sheetMargin 大きい（図面 half の 95 × 143・角 R17.5）。印だけ（革ではない）。
 *   縫い：外のふち（stitchInset）と窓のまわり（窓の端から winStitch）。外のふちの縫いに近すぎる所（ピッチの 0.6 倍より近い）は窓の縫いを打たない（外のふちの縫いが兼ねる）。
 * ==================================================================================== */
/** 直線・円弧（['A', 中心, 終点]・短いほうへ回る）の列から N's CAD のパス（nclassic.js の ncPath と同じ作り） */
function ntPath(cmds, closed = true) {
  const nodes = []; let cur = null;
  const add = (x, y) => { const n = pathNode(x, y); nodes.push(n); cur = n; return n; };
  for (const c of cmds) {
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
const ntCircle = (cx, cy, r) => ntPath([['M', cx + r, cy], ['A', cx, cy, cx, cy + r], ['A', cx, cy, cx - r, cy], ['A', cx, cy, cx, cy - r], ['A', cx, cy, cx + r, cy]]);
/** 角の丸い四角（左上 x0, y0・幅 w・高さ h・角 r） */
function ntRect(x0, y0, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2)); const x1 = x0 + w, y1 = y0 + h, c = [];
  c.push(['M', x0 + r, y0], ['L', x1 - r, y0]); if (r > 0) c.push(['A', x1 - r, y0 + r, x1, y0 + r]);
  c.push(['L', x1, y1 - r]); if (r > 0) c.push(['A', x1 - r, y1 - r, x1 - r, y1]);
  c.push(['L', x0 + r, y1]); if (r > 0) c.push(['A', x0 + r, y1 - r, x0, y1 - r]);
  c.push(['L', x0, y0 + r]); if (r > 0) c.push(['A', x0 + r, y0 + r, x0 + r, y0]);
  return ntPath(c);
}
const ntR1 = x => Math.round(x * 10) / 10;
const ntFlat = (shape, tol = 0.05) => { const q = flattenShape(shape, tol); return q.length > 1 && Math.hypot(q[0].x - q.at(-1).x, q[0].y - q.at(-1).y) < 1e-9 ? q.slice(0, -1) : q; };
function ntDense(ol, step) {
  const out = []; for (let i = 0; i < ol.length; i++) { const a = ol[i], b = ol[(i + 1) % ol.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)); for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); }
  return out;
}
function ntRuns(pts, f) {
  const out = []; let run = []; for (const q of pts) { if (f(q)) run.push(q); else { if (run.length > 1) out.push(run); run = []; } } if (run.length > 1) out.push(run);
  if (out.length > 1 && f(pts[0]) && f(pts.at(-1))) { const last = out.pop(); out[0] = [...last, ...out[0]]; }   /* 閉じた線の始まりをまたぐ続きは 1 本に */
  return out;
}
const ntMove = (s, dx, dy) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });
/** 角の丸い四角（x0..x1 × y0..y1・角 r）のふちまでの長さ（内でも外でも正） */
function ntRectDist(q, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const dx = Math.abs(q.x - cx) - hx, dy = Math.abs(q.y - cy) - hy;
  return Math.abs(Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r);
}

/** 型紙の計画：部品（組んだ位置の輪郭・切り抜き・折り）と縫い線。縦は図面と同じく上が 0（立体の高さ x は H − 縦） */
export function nthroughPatternPlan(input = {}) {
  const p = nthroughParams(input), W = p.W, H = p.H, R = p.corner, ins = p.stitchInset, cx = p.sMid;
  const wy0 = H - p.winTop - p.winH;                    /* 窓の上の端（型紙の縦） */
  const winCut = k => ntRect(p.windows[k][0], wy0, p.winW, p.winH, p.winR);
  const holes = () => p.holeXs.map(x => ntCircle(cx, H - x, p.holeR));
  const ticks = [[p.cover, 0, p.cover, 6], [p.cover, H, p.cover, H - 6], [W - p.cover, 0, W - p.cover, 6], [W - p.cover, H, W - p.cover, H - 6]];   /* 背の折れの所（推定） */
  const parts = [];
  parts.push({ id: 'body', name: '表革', t: p.tBody, outline: ntRect(0, 0, W, H, R), cuts: [winCut(0), winCut(1), ...holes()], folds: [[cx, 0, cx, H]], ticks, order: 1 });
  parts.push({ id: 'inner', name: '内装', t: p.tInner, outline: ntRect(0, 0, W, H, R), cuts: [winCut(0), winCut(1), ...holes()], folds: [[cx, 0, cx, H]], ticks, order: 3 });
  const sm = p.sheetMargin, sheet = k => {
    const x0 = Math.max(0, p.windows[k][0] - sm), x1 = Math.min(W, p.windows[k][1] + sm), y0 = Math.max(0, wy0 - sm), y1 = Math.min(H, wy0 + p.winH + sm);
    return ntRect(x0, y0, x1 - x0, y1 - y0, p.winR + sm);
  };
  parts.push({ id: 'sheetL', name: '窓の透明シート（裏表紙）', t: p.tSheet, outline: sheet(0), cuts: [], folds: [], ticks: [], order: 2, sheet: true });
  parts.push({ id: 'sheetR', name: '窓の透明シート（表表紙）', t: p.tSheet, outline: sheet(1), cuts: [], folds: [], ticks: [], order: 2, sheet: true });
  const rim = [ins, ins, W - ins, H - ins, Math.max(0.5, R - ins)];
  const trim = p.stitchPitch * 0.6, ws = p.winStitch;
  const seams = [{ key: 'rim', shape: ntRect(ins, ins, W - 2 * ins, H - 2 * ins, rim[4]), parts: ['body', 'inner', 'sheetL', 'sheetR'], keep: () => true }];
  p.windows.forEach(([w0], k) => seams.push({ key: k ? 'winR' : 'winL', parts: ['body', 'inner', k ? 'sheetR' : 'sheetL'],
    shape: ntRect(w0 - ws, wy0 - ws, p.winW + 2 * ws, p.winH + 2 * ws, p.winR + ws), keep: q => ntRectDist(q, ...rim) >= trim }));
  const notes = [
    `組み方：表革と内装の間に、窓の透明シート（${ntR1(p.winW + 2 * sm)} × ${ntR1(Math.min(H, p.winH + 2 * sm))}・角 R${ntR1(p.winR + sm)}）を表裏の窓に 1 枚ずつ挟む。外のふちを縁から ${ins} mm、窓のまわりを窓の端から ${ws} mm で縫う`,
    `背：中心に折り（背の幅 ${p.spine} mm は推定）。リングの土台を留める穴 Φ${ntR1(p.holeR * 2)} を ${p.holePitch} mm おきに 2 つ。リング ${p.rings} 本（内径 ${p.ringIn} mm）`,
  ];
  return { p, parts, seams, notes, rows: [['body'], ['inner'], ['sheetL', 'sheetR']] };
}

/** N-through の型紙の文書。返り値：{ doc, summary, notes, holes } */
export function buildNthroughPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = nthroughPatternPlan(input), { p } = plan, doc = newDoc(); doc.tools = tools;
  const dia = tools.filter(t => t.kind === 'diamond' && Math.abs(t.pitch - p.stitchPitch) < 0.03);
  const tool = dia.find(t => /half/.test(t.id)) || dia[0] || tools.find(t => t.kind === 'diamond') || tools[0];   /* 菱目の既定はピッチ 3.95・穴は半分の工具（2026-12-17） */
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  const seamHoles = plan.seams.map(sm => ({ sm, holes: holesAlong(sm.shape, p.stitchPitch, 0).filter(sm.keep), pts: ntDense(ntFlat(sm.shape, 0.05), 0.5) }));
  let y = 14; const summary = [];
  for (const row of plan.rows) {
    let x = 0, rowH = 0;
    for (const id of row) {
      const pt = plan.parts.find(q => q.id === id), ol = ntFlat(pt.outline), bx0 = Math.min(...ol.map(q => q.x)), by0 = Math.min(...ol.map(q => q.y)), bw = Math.max(...ol.map(q => q.x)) - bx0, bh = Math.max(...ol.map(q => q.y)) - by0;
      const dx = x - bx0, dy = y - by0, mv = (px, py) => ({ x: px + dx, y: py + dy });
      const outline = { id: sid(), layer: 'pattern', ...ntMove(pt.outline, dx, dy) }; if (pt.sheet) outline.lineStyle = 'dashed'; doc.shapes.push(outline);
      const cuts = pt.cuts.map(c => { const s = { id: sid(), layer: 'pattern', ...ntMove(c, dx, dy) }; doc.shapes.push(s); return s.id; });
      doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: pt.order, role: 'nthrough-' + pt.id });
      doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + Math.min(bh - 2, 7), text: `${pt.name} ${ntR1(bw)}×${ntR1(bh)}`, sizeMm: 3, angleDeg: 0 });
      for (const [x1, y1, x2, y2] of pt.folds) { const a = mv(x1, y1), b = mv(x2, y2); doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: a.x, y1: a.y, x2: b.x, y2: b.y, angleDeg: 180, partId: pt.id, inner: true }); }
      for (const [x1, y1, x2, y2] of pt.ticks) { const a = mv(x1, y1), b = mv(x2, y2); doc.shapes.push({ id: sid(), layer: 'guide', type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
      let holeN = 0;
      for (const { sm, holes, pts } of seamHoles) {
        if (!sm.parts.includes(pt.id)) continue;
        const inside = q => pointInPolygon(q, ol) && sm.keep(q), used = new Set();
        for (const run of ntRuns(pts, inside)) {
          const cum = [0]; for (let i = 1; i < run.length; i++) cum.push(cum[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y));
          const L = cum.at(-1); if (!(L > 1)) continue;
          const runHoles = [];
          for (const h of holes) {
            if (used.has(h) || !inside(h)) continue;
            let bi = -1, bd = 0.6; for (let i = 0; i < run.length; i++) { const d = Math.hypot(run[i].x - h.x, run[i].y - h.y); if (d < bd) { bd = d; bi = i; } }
            if (bi < 0) continue; used.add(h);
            const i0 = Math.max(0, bi - 1), i1 = Math.min(run.length - 1, bi + 1), ang = Math.atan2(run[i1].y - run[i0].y, run[i1].x - run[i0].x) * 180 / Math.PI;
            runHoles.push({ h, s: cum[bi], ang });
          }
          if (!runHoles.length) continue;
          const sh = { id: sid(), layer: 'guide', type: 'polyline', closed: false, points: run.map(q => mv(q.x, q.y)) }; doc.shapes.push(sh);
          const Ls = arcLength(sh), path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed: false, segments: [{ from: 0, to: Ls, toolId: tool.id, pitch: p.stitchPitch, mode: 'variable' }], mark: 'tool' }; doc.paths.push(path);
          for (const { h, s: hs, ang } of runHoles) { const q = mv(h.x, h.y); doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: ntClamp(hs, 0, Ls), x: q.x, y: q.y, angleDeg: ang + (tool.angleDeg || 0), toolId: tool.id, mark: 'tool' }); holeN++; }
        }
      }
      summary.push({ id: pt.id, name: pt.name, w: ntR1(bw), h: ntR1(bh), t: pt.t, holes: holeN, x: dx, y: dy });
      x += bw + gap; rowH = Math.max(rowH, bh);
    }
    y += rowH + gap + 4;
  }
  const head = `N-through の型紙：${p.H} × ${p.W} mm・角 R${p.corner}・窓 ${p.winW} × ${p.winH}（角 R${p.winR}・外の端から ${p.winSide} mm）・背 ${p.spine} mm・菱目 ${p.stitchPitch} mm`;
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: head, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { tpl: 'nthrough', params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length };
}
