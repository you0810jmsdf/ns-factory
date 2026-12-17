// N-Classic（システム手帳カバー・リング付き）の立体と型紙（計算だけ・DOM なし）。
// 手本：事業主の図面「A6 Classic 30mmS」（N's CAD の文書・2026-09-05）と、作品の写真（A6・2025-10-15）。
// 作り（内側から見て）：表革 1 枚（305 × 170・角 R8）＋ 内装 1 枚（同じ形・1.5 mm）。間に芯材 2 枚（背の中心から「リングの外径 ＋ 3 mm」より外・縁から 4 mm 内）。
//   ・内側の左に縦長のポケット 1 枚（入れ口の上下 20 mm を S の字にふくらませ、真ん中の幅 70.78）、右に上下 2 枚のポケット（入れ口の幅 58.36・真ん中で分けて角 R8）。
//   ・背の中心にリングの金具（鋲 2 本・95 mm おき・穴 Φ5）。外周を縁から 2.5 mm で 1 周縫う（ポケットも一緒に）。
// 閉じた形：背は中のすき間 g（リングの外径＋内装 2 枚＋ゆとり）を包む U の字。右の面は机に置いたまま動かさない。
// 座標：x＝開いた見開きの左右（左の縁が 0）、y＝高さ（下 0 → 上）、z＝厚み（内側の面が +z）。単位 mm。
// 材料の名前：outer（表革）・inner（内装）・pocket（ポケット）・metal（金具）・thread（糸）。コバは 'edge:' を付けた名前。
// ⛔ この部品のファイルの一番外に置く名前は、すべて nc か nclassic で始める（オフライン版は全部の部品を 1 つにまとめるため）。
import { MeshBuilder, columns, filletPath, roundRange, slab, stitches } from './wallet_bifold.js';
import { newDoc, defaultTools, arcLength, flattenShape, pathNode } from './geometry.js';
import { holesAlong } from './wallet_builder.js';
import { pointInPolygon as ncPointInPolygon } from './sim3d.js';

const nclassicClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ncR1 = x => Math.round(x * 10) / 10;

/** 判型ごとの寸法。a6 は図面どおり。mini6 は別の mini6 の図面（H143 W250 R10）と推定（下の注を参照） */
export const NCLASSIC_PRESETS = {
  a6: {
    width: 305, height: 170, corner: 8, stitchInset: 2.5,
    ringOut: 20, rivetGap: 95, rivetD: 5,   /* リングは 20 mm（2026-12-18 事業主「N-Classic は 20mm リングしか使用していない」。図面の名前は 30mmS だが作品は 20mmG） */
    pocketLW: 70.78, pocketRW: 58.36, pocketCurve: 10, pocketDrop: 20, pocketTop: 4, pocketSplitR: 8,
    ringGap: 38,   /* 推定：A6 のリング 6 本（19・19・38・19・19） */
  },
  mini6: {
    width: 250, height: 143, corner: 10, stitchInset: 2.5,   /* 外形は別の mini6 の図面（H143 W250 R10）から */
    ringOut: 20, rivetGap: 57, rivetD: 5,                   /* 推定：リング 20 mm・鋲の間 57 */
    pocketLW: 58, pocketRW: 48, pocketCurve: 10, pocketDrop: 20, pocketTop: 4, pocketSplitR: 8,   /* 推定：A6 の比率で縮めた */
    ringGap: 19,   /* 推定：mini6 のリング 6 本（19 mm おき） */
  },
};
export function nclassicDefaults(size = 'a6') {
  return {
    size, ...(NCLASSIC_PRESETS[size] || NCLASSIC_PRESETS.a6),
    tOut: 1.2, tIn: 1.5, tPocket: 1.2, tCore: 3,   /* 内装は全作品 1.5 mm（事業主 2026-12-16 決定A）。芯材はスポンジシート 3 mm（事業主 2026-12-18「ふっくらしたイメージ」）。表革・ポケットは推定 */
    coreRound: 7,                 /* スポンジのふちの丸み（芯材の端からこの幅で、表革がふくらみの高さまで上がる） */
    ringWire: 1.8, rings: 6, ringPitch: 19, plateW: 16, plateL: null,   /* リングの太さ・金具の板は推定。plateL は null でリングと鋲から決める */
    coreMargin: 3, coreInset: 4,   /* 図面の注：芯材は中心からリング外径＋3 mm のライン。縁から 4 mm 内 */
    spineW: null,                 /* 背の曲がる長さ。null で min（芯材のない所 2 ×（リングの外径＋coreMargin）, すき間を半円で包む長さ） */
    stitchPitch: 3.95,
  };
}
export const NCLASSIC_SIZE = { width: [150, 520], height: [90, 260], corner: [0, 25], stitchInset: [1, 6], ringOut: [8, 50], rivetGap: [10, 200], rivetD: [2, 10],
  pocketLW: [10, 200], pocketRW: [10, 200], pocketCurve: [0, 30], pocketDrop: [2, 60], pocketTop: [0, 20], pocketSplitR: [0, 20],
  tOut: [0.4, 4], tIn: [0.4, 4], tPocket: [0.4, 4], tCore: [0.1, 4], ringWire: [0.8, 4], rings: [2, 9], ringPitch: [5, 40], ringGap: [5, 120], plateW: [6, 40], coreMargin: [0, 15], coreInset: [0, 15], coreRound: [0, 20], stitchPitch: [2, 8] };

/** 財布の工房の画面に並べる寸法の欄（よく変えるものだけ・判型 size は別扱い）。min／max は NCLASSIC_SIZE と同じ。spineW の既定は null（空欄＝自動） */
const NCLASSIC_FIELD_LIST = [
  ['width', '幅（開いた横）', 1, '外形の横。表革・内装・芯材の型紙も同じだけ変わる'],
  ['height', '高さ', 1, '外形の縦'],
  ['corner', '角の丸み R', 0.5, '外形の 4 つの角'],
  ['ringOut', 'リングの外径', 1, '芯材の位置（中心から外径＋3 mm）と背の厚みも変わる'],
  ['pocketLW', '左ポケットの幅', 0.5, '入れ口のふくらみの所の幅'],
  ['pocketRW', '右ポケットの幅', 0.5, '入れ口の真ん中の幅（上下の端は＋ふくらみ）'],
  ['tCore', '芯材の厚み', 0.5, 'スポンジシート。表紙のふくらみの高さ'],
  ['coreRound', '芯材のふちの丸み', 0.5, '芯材の端から表革が上がる幅'],
  ['spineW', '背の曲がる長さ', 1, '空欄で自動（芯材のない所と、すき間を半円で包む長さの短いほう）'],
  ['stitchInset', '縫い代（縁から）', 0.5, '外周の縫い線の位置'],
  ['tOut', '表革の厚み', 0.1, ''],
];
const NCLASSIC_FIELD_RANGE = { spineW: [10, 120] };
export function nclassicSizeFields() {
  return NCLASSIC_FIELD_LIST.map(([key, label, step, note]) => { const [min, max] = NCLASSIC_SIZE[key] || NCLASSIC_FIELD_RANGE[key]; return { key, label, min, max, step, note }; });
}
/** 寸法と厚み（input で上書きできる）。size：'a6'（既定）か 'mini6' */
export function nclassicParams(input = {}) {
  const size = input.size === 'mini6' ? 'mini6' : 'a6';
  const p = { ...nclassicDefaults(size), ...input, size };
  for (const [k, [lo, hi]] of Object.entries(NCLASSIC_SIZE)) p[k] = nclassicClamp(Number.isFinite(Number(p[k])) ? Number(p[k]) : lo, lo, hi);
  p.rings = Math.round(p.rings);
  const W = p.width, H = p.height;
  p.corner = Math.min(p.corner, H / 2 - 1, W / 4);
  p.half = W / 2;
  p.coreFromCenter = p.ringOut + p.coreMargin;                       /* 背の中心から芯材の端まで（図面 33） */
  p.gap = p.ringOut + 2 * (p.tIn + 0.5);   /* 閉じたときの表革の内側の面どうしのすき間（リングの外径＋内装 2 枚＋ゆとり 0.5 × 2） */
  /* 背の曲がる長さ：芯材のない所（2 × coreFromCenter）のうち、すき間 g を半円で包む長さ（π × g / 2）。残りは平らなまま */
  p.spineW = nclassicClamp(Number(p.spineW) || Math.min(2 * p.coreFromCenter, Math.PI * p.gap / 2), 10, W - 40);
  p.ringIn = Math.max(1, p.ringOut - 2 * p.ringWire);
  p.ringYs = nclassicRingYs(p);
  p.rivetGap = Math.min(p.rivetGap, H - 2 * (p.corner + 6));
  p.rivetYs = [(H - p.rivetGap) / 2, (H + p.rivetGap) / 2];
  const span = p.ringYs.length ? p.ringYs.at(-1) - p.ringYs[0] : 0;
  p.plateL = nclassicClamp(Number(p.plateL) || Math.max(span, p.rivetGap) + 16, 20, H - 8);
  p.pocketLW = Math.min(p.pocketLW, p.half - 10); p.pocketRW = Math.min(p.pocketRW, p.half - p.pocketCurve - p.pocketSplitR - 10);
  p.pocketTop = Math.min(p.pocketTop, H / 4); p.pocketDrop = Math.min(p.pocketDrop, H / 2 - p.pocketTop - p.pocketSplitR - 2);
  p.s = { spine0: p.half - p.spineW / 2, spine1: p.half + p.spineW / 2, mid: p.half };
  /* 背：すき間 g を U の字で包む（曲がる長さが半円より長いときは、U の両脇が真っすぐ伸びる） */
  p.rSpine = nclassicClamp((p.spineW - p.gap) / (Math.PI - 2), 1, p.gap / 2);
  p.closedThickness = +(p.gap + 2 * p.tOut + 2 * p.tCore).toFixed(1);   /* 表と裏の表紙は、スポンジのぶん外へふくらむ */
  return p;
}
/** リングの高さ（下から）。偶数本は真ん中を ringGap あけた 2 組、奇数本は ringPitch おき */
export function nclassicRingYs(p) {
  const n = p.rings, H = p.height, ys = [];
  if (n % 2 === 0) for (let k = 0; k < n / 2; k++) { const o = p.ringGap / 2 + k * p.ringPitch; ys.push(H / 2 - o, H / 2 + o); }
  else for (let k = 0; k < n; k++) ys.push(H / 2 + (k - (n - 1) / 2) * p.ringPitch);
  return ys.sort((a, b) => a - b);
}
/** 革を選べるパーツ（写真にある部品だけ・芯材は中に隠れるので入れない） */
export function nclassicParts() {
  return [
    { key: 'outer', name: '表革（外側の 1 枚）', thick: 'tOut' },
    { key: 'inner', name: '内装', thick: 'tIn' },
    { key: 'pocket', name: 'ポケット（左 1・右 2）', thick: 'tPocket' },
  ];
}

/* ---------- ポケットの入れ口の S の字（図面のベジェ：横 curve・縦 drop・上の真っすぐ top） ---------- */
/** 入れ口の端から横に d 入った所の、縁からの高さ（d＜0 は 0、d≧curve は top＋drop） */
function ncSY(p, d) {
  if (d <= 0) return 0;
  if (d >= p.pocketCurve) return p.pocketTop + p.pocketDrop;
  let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const t = (lo + hi) / 2; if (p.pocketCurve * (3 * t * t - 2 * t * t * t) < d) lo = t; else hi = t; }
  const t = (lo + hi) / 2; return p.pocketTop + p.pocketDrop / 2 * 3 * t * (1 - t) + p.pocketDrop * t * t * t;
}
/** ポケットの範囲（列 a での [下, 上]）。which：'L'・'RU'（右上）・'RL'（右下） */
function ncPocketRange(p, which, a) {
  const W = p.width, H = p.height, rr = roundRange(a, 0, W, 0, H, p.corner);
  if (which === 'L') { const e = ncSY(p, a - (p.pocketLW - p.pocketCurve)); return [Math.max(rr[0], e), Math.min(rr[1], H - e)]; }
  const a0 = W - p.pocketRW - p.pocketCurve, d = a - a0, sr = p.pocketSplitR, ax = a0 + p.pocketCurve + sr;
  let e;   /* 真ん中の線（H/2）から上の端までの「欠け」：入れ口の側ほど大きい */
  if (d < p.pocketCurve) e = H / 2 - ncSY(p, d);
  else if (a < ax && sr > 0) e = sr - Math.sqrt(Math.max(0, sr * sr - (ax - a) * (ax - a)));
  else e = 0;
  return which === 'RU' ? [H / 2 + e, rr[1]] : [rr[0], H / 2 - e];
}

/** スポンジの芯材による表革のふくらみ（mm・0〜tCore）。芯材の中は tCore、ふちから coreRound の幅で 4 分の 1 円のように下がる */
export function nclassicPuff(p, a, v) {
  const W = p.width, H = p.height, ci = p.coreInset, c = p.s.mid, cf = p.coreFromCenter, k = Math.max(0.5, p.coreRound);
  const [a0, a1] = a < c ? [ci, c - cf] : [c + cf, W - ci];
  const d = Math.min(a - a0, a1 - a, v - ci, H - ci - v);
  if (!(d > 0)) return 0;
  const t = Math.min(1, d / k);
  return p.tCore * Math.sqrt(1 - (1 - t) * (1 - t));
}

/* ---------- 折り：背の U の字（npad.js と同じ考え方） ---------- */
function nclassicChain(start, sg, segs) {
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
const ncHinge = (L, phi, r) => { const arc = Math.min(r * phi / 2, L / 2); return [{ len: arc, r }, { len: Math.max(0, L - 2 * arc) }, { len: arc, r }]; };
/** 開き具合 theta（0＝平らに開く・π＝閉じる）。右の面は動かさず、左の面が背で回って右の面にかぶさる */
export function nclassicFrame(p, theta) {
  const phi = Math.PI * nclassicClamp(theta / Math.PI, 0, 1), S = p.s;
  const left = nclassicChain({ x: S.spine1, z: 0, a: Math.PI }, -1, [...ncHinge(p.spineW, phi, p.rSpine), { len: S.spine0 + 50 }]);
  const at = s => s <= S.spine1 ? left(S.spine1 - s) : { x: s, z: 0, nx: 0, nz: 1 };
  const map = (s, v, w) => { const q = at(s); return [q.x + q.nx * w, v, q.z + q.nz * w]; };
  return { at, map, phi };
}

/* ---------- 小さな立体（輪・円柱） ---------- */
const ncV = (p, n, u = [0, 0]) => ({ p, n, u });
const ncAdd3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], ncMul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const ncNrm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const ncCross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 円柱（軸 ax の向き・中心 c・半径 r・長さ h）。鋲の頭に使う */
function ncDisc(mb, mat, c, ax, r, h, seg = 24) {
  ax = ncNrm3(ax); const t = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = ncNrm3(ncCross3(ax, t)), e2 = ncCross3(ax, e1);
  const top = ncAdd3(c, ncMul3(ax, h)), ring = (o, a) => ncAdd3(o, ncAdd3(ncMul3(e1, r * Math.cos(a)), ncMul3(e2, r * Math.sin(a))));
  for (let k = 0; k < seg; k++) {
    const a0 = 2 * Math.PI * k / seg, a1 = 2 * Math.PI * (k + 1) / seg, n0 = ncAdd3(ncMul3(e1, Math.cos(a0)), ncMul3(e2, Math.sin(a0))), n1 = ncAdd3(ncMul3(e1, Math.cos(a1)), ncMul3(e2, Math.sin(a1)));
    mb.quad(mat, ncV(ring(c, a0), n0), ncV(ring(top, a0), ncNrm3(ncAdd3(n0, ncMul3(ax, 0.6)))), ncV(ring(top, a1), ncNrm3(ncAdd3(n1, ncMul3(ax, 0.6)))), ncV(ring(c, a1), n1));
    mb.tri(mat, ncV(top, ax), ncV(ring(top, a1), ncNrm3(ncAdd3(ax, ncMul3(n1, 0.25)))), ncV(ring(top, a0), ncNrm3(ncAdd3(ax, ncMul3(n0, 0.25)))));
  }
}
/** 輪（中心 c・面を張る向き e1・e2・中心線の半径 R・太さの半径 r） */
function ncTorus(mb, mat, c, e1, e2, R, r, seg = 40, tube = 10) {
  const ax = ncNrm3(ncCross3(e1, e2));
  const P = (a, b) => { const d = ncAdd3(ncMul3(e1, Math.cos(a)), ncMul3(e2, Math.sin(a))), n = ncAdd3(ncMul3(d, Math.cos(b)), ncMul3(ax, Math.sin(b))); return ncV(ncAdd3(c, ncAdd3(ncMul3(d, R), ncMul3(n, r))), n); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg, b0 = 2 * Math.PI * j / tube, b1 = 2 * Math.PI * (j + 1) / tube;
    mb.quad(mat, P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1));
  }
}
/** 点の列を、条件 f を満たす続きの所だけに分ける */
function ncRuns(pts, f, closed = false) {
  const out = []; let run = []; for (const q of pts) { if (f(q)) run.push(q); else { if (run.length > 1) out.push(run); run = []; } } if (run.length > 1) out.push(run);
  if (closed && out.length > 1 && f(pts[0]) && f(pts.at(-1))) { const last = out.pop(); out[0] = [...last, ...out[0]]; }   /* 閉じた線の始まりをまたぐ続きは 1 本に */
  return out;
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function nclassicMesh(input = {}, theta = 0.9) {
  const p = nclassicParams(input), F = nclassicFrame(p, theta), map = F.map, mb = new MeshBuilder();
  const W = p.width, H = p.height, S = p.s, R = p.corner, ins = p.stitchInset, pitch = p.stitchPitch;
  const dense = [[S.spine0 - 1, S.spine1 + 1, 0.6], [0, R + 1, 0.4], [W - R - 1, W, 0.4]];
  const rr = a => roundRange(a, 0, W, 0, H, R);

  /* 表革（w＝−tOut〜0）と内装（0〜tIn）：同じ形の 1 枚ずつ。表革は、間に入るスポンジの芯材（tCore）のぶん外へふっくらふくらむ（縫い目と背は芯材の外なので平ら） */
  const bulge = (a, v) => nclassicPuff(p, a, v), mapOut = (a, v, w) => map(a, v, w - bulge(a, v));
  const denseOut = [...dense, ...[p.coreInset, S.mid - p.coreFromCenter, S.mid + p.coreFromCenter, W - p.coreInset].map(x => [x - 0.5, x + p.coreRound + 0.5, 1])];
  slab(mb, { cols: columns(0, W, 3, denseOut), lo: a => rr(a)[0], hi: a => rr(a)[1], rows: 60, t: p.tOut, w0: -p.tOut, map: mapOut, mat: 'outer', edgeMat: 'edge:outer' });
  slab(mb, { cols: columns(0, W, 3, dense), lo: a => rr(a)[0], hi: a => rr(a)[1], rows: 10, t: p.tIn, w0: 0, map, mat: 'inner', edgeMat: 'edge:inner' });

  /* ポケット（内装の上）：左 1 枚・右の上下 2 枚 */
  const pL = p.pocketLW - p.pocketCurve, aR0 = W - p.pocketRW - p.pocketCurve;
  slab(mb, { cols: columns(0, p.pocketLW, 2, [[0, R + 1, 0.4], [pL, p.pocketLW, 0.25]]), lo: a => ncPocketRange(p, 'L', a)[0], hi: a => ncPocketRange(p, 'L', a)[1], rows: 10, t: p.tPocket, w0: p.tIn, map, mat: 'pocket', edgeMat: 'edge:pocket' });
  for (const wh of ['RU', 'RL']) slab(mb, { cols: columns(aR0, W, 2, [[aR0, aR0 + p.pocketCurve + p.pocketSplitR + 0.5, 0.25], [W - R - 1, W, 0.4]]), lo: a => ncPocketRange(p, wh, a)[0], hi: a => ncPocketRange(p, wh, a)[1], rows: 8, t: p.tPocket, w0: p.tIn, map, mat: 'pocket', edgeMat: 'edge:pocket' });

  /* 外周の縫い（縁から ins）：外側の面、内側は内装の面とポケットの面 */
  const loop = filletPath([[W / 2, ins], [W - ins, ins], [W - ins, H - ins], [ins, H - ins], [ins, ins], [W / 2 - 0.01, ins]], Math.max(0.5, R - ins));
  stitches(mb, { pts: loop, pitch, map, w: -p.tOut, outSign: -1 });
  const onPocket = q => q[0] <= pL || q[0] >= aR0;
  for (const run of ncRuns(loop, q => !onPocket(q))) stitches(mb, { pts: run, pitch, map, w: p.tIn, outSign: 1 });
  for (const run of ncRuns(loop, onPocket)) stitches(mb, { pts: run, pitch, map, w: p.tIn + p.tPocket, outSign: 1 });

  /* 背の内側：リングの金具（板）とリング。背の外：鋲の頭 2 つ */
  const sMid = S.mid, qm = F.at(sMid), qm2 = F.at(sMid + 0.5);
  const tng = ncNrm3([qm2.x - qm.x, 0, qm2.z - qm.z]), nIn = [qm.nx, 0, qm.nz];
  slab(mb, { cols: columns(sMid - p.plateW / 2, sMid + p.plateW / 2, 1), lo: () => (H - p.plateL) / 2, hi: () => (H + p.plateL) / 2, rows: 6, t: 1.2, w0: p.tIn, map, mat: 'metal', edgeMat: 'metal', round: 0.3 });
  const ringR = (p.ringIn + p.ringOut) / 4, ringT = (p.ringOut - p.ringIn) / 4, ringC = map(sMid, 0, p.tIn + 1.2 + ringR - 0.5);
  for (const y of p.ringYs) ncTorus(mb, 'metal', [ringC[0], y, ringC[2]], nIn, tng, ringR, ringT);
  for (const v of p.rivetYs) { const c = map(sMid, v, -p.tOut); ncDisc(mb, 'metal', c, [-qm.nx, 0, -qm.nz], 3.5, 1.0); }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
  return {
    groups, bounds: { min: mn, max: mx },
    info: { size: p.size, width: W, height: H, closedThickness: p.closedThickness, gap: +p.gap.toFixed(1), rSpine: +p.rSpine.toFixed(1), spineW: +p.spineW.toFixed(1), ringOut: p.ringOut, rings: p.ringYs.length, ringTop: +(p.tIn + 1.2 + 2 * ringR + ringT - 0.5).toFixed(1), spineDeg: +(F.phi * 180 / Math.PI).toFixed(0) },
  };
}

/* ====================================================================================
 * 型紙（N's CAD の文書）。座標は図面と同じ（y は下向き）。部品は組んだときの位置で計画し、並べるときに動かす。
 *   表革・内装：W × H・角 R・背の中心に折り線と鋲の穴 2 つ。芯材 2 枚：縁から coreInset 内・背の中心から coreFromCenter より外。
 *   ポケット：左 1 枚・右上・右下。外周の縫い（縁から stitchInset）が通る部品に同じ穴を配る。
 * ==================================================================================== */
/** 直線・円弧（['A', 中心, 終点]・短いほうへ回る）・ベジェ（['C', 制御点 1, 制御点 2, 終点]）の列から N's CAD のパス */
function ncPath(cmds, closed = true) {
  const nodes = []; let cur = null;
  const add = (x, y) => { const n = pathNode(x, y); nodes.push(n); cur = n; return n; };
  for (const c of cmds) {
    if (c[0] === 'C') { cur.outX = c[1]; cur.outY = c[2]; const nd = add(c[5], c[6]); nd.inX = c[3]; nd.inY = c[4]; continue; }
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
const ncCircle = (cx, cy, r) => ncPath([['M', cx + r, cy], ['A', cx, cy, cx, cy + r], ['A', cx, cy, cx - r, cy], ['A', cx, cy, cx, cy - r], ['A', cx, cy, cx + r, cy]]);
/** 角の丸い四角（左上 x0, y0・幅 w・高さ h）。r：数か {tl, tr, br, bl} */
function ncRect(x0, y0, w, h, r) {
  const R = typeof r === 'number' ? { tl: r, tr: r, br: r, bl: r } : r, x1 = x0 + w, y1 = y0 + h, c = [];
  c.push(['M', x0 + R.tl, y0], ['L', x1 - R.tr, y0]); if (R.tr > 0) c.push(['A', x1 - R.tr, y0 + R.tr, x1, y0 + R.tr]);
  c.push(['L', x1, y1 - R.br]); if (R.br > 0) c.push(['A', x1 - R.br, y1 - R.br, x1 - R.br, y1]);
  c.push(['L', x0 + R.bl, y1]); if (R.bl > 0) c.push(['A', x0 + R.bl, y1 - R.bl, x0, y1 - R.bl]);
  c.push(['L', x0, y0 + R.tl]); if (R.tl > 0) c.push(['A', x0 + R.tl, y0 + R.tl, x0 + R.tl, y0]);
  return ncPath(c);
}
const ncFlat = (shape, tol = 0.05) => { const q = flattenShape(shape, tol); return q.length > 1 && Math.hypot(q[0].x - q.at(-1).x, q[0].y - q.at(-1).y) < 1e-9 ? q.slice(0, -1) : q; };
/** 閉じた折れ線を step ごとの点に細かくする（縫い線を部品の中だけに切り分けるため） */
function ncDense(ol, step) {
  const out = []; for (let i = 0; i < ol.length; i++) { const a = ol[i], b = ol[(i + 1) % ol.length], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)); for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); }
  return out;
}
const ncMove = (s, dx, dy) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });

/** 型紙の計画：部品（組んだ位置の輪郭・穴・折り）と縫い線 */
export function nclassicPatternPlan(input = {}) {
  const p = nclassicParams(input), W = p.width, H = p.height, R = p.corner, ins = p.stitchInset, cx = W / 2;
  const top = p.pocketTop, drop = p.pocketDrop, cv = p.pocketCurve, sr = p.pocketSplitR;
  const rivets = () => p.rivetYs.map(v => ncCircle(cx, H - v, p.rivetD / 2));
  const ticks = [[cx, 0, cx, 10], [cx, H, cx, H - 10]];
  const parts = [];
  parts.push({ id: 'outer', name: '表革', t: p.tOut, outline: ncRect(0, 0, W, H, R), cuts: rivets(), folds: [[cx, 0, cx, H]], ticks, order: 1 });
  parts.push({ id: 'inner', name: '内装', t: p.tIn, outline: ncRect(0, 0, W, H, R), cuts: rivets(), folds: [[cx, 0, cx, H]], ticks, order: 3 });
  const ci = p.coreInset, cr = Math.max(0, R - ci), cw = cx - p.coreFromCenter - ci;
  parts.push({ id: 'coreL', name: '芯材（左）', t: p.tCore, outline: ncRect(ci, ci, cw, H - 2 * ci, { tl: cr, tr: 0, br: 0, bl: cr }), cuts: [], folds: [], ticks: [], order: 2 });
  parts.push({ id: 'coreR', name: '芯材（右）', t: p.tCore, outline: ncRect(cx + p.coreFromCenter, ci, cw, H - 2 * ci, { tl: 0, tr: cr, br: cr, bl: 0 }), cuts: [], folds: [], ticks: [], order: 2 });
  /* 左のポケット：入れ口（右の辺）は上下 top を真っすぐ、drop の間を S の字で cv だけふくらませる */
  const xL = p.pocketLW - cv;
  parts.push({ id: 'pocketL', name: 'ポケット（左）', t: p.tPocket, order: 4, cuts: [], folds: [], ticks: [], outline: ncPath([['M', R, 0], ['L', xL, 0], ['L', xL, top], ['C', xL, top + drop / 2, xL + cv, top + drop / 2, xL + cv, top + drop], ['L', xL + cv, H - top - drop],
    ['C', xL + cv, H - top - drop / 2, xL, H - top - drop / 2, xL, H - top], ['L', xL, H], ['L', R, H], ['A', R, H - R, 0, H - R], ['L', 0, R], ['A', R, R, R, 0]]) });
  /* 右のポケット（上・下）：入れ口（左の辺）は上（下）の端 top を真っすぐ、S の字で cv だけ縁へ寄せ、真ん中の線の手前で角 sr */
  const x0 = W - p.pocketRW - cv, h2 = H / 2;
  parts.push({ id: 'pocketRU', name: 'ポケット（右上）', t: p.tPocket, order: 4, cuts: [], folds: [], ticks: [], outline: ncPath([['M', x0, 0], ['L', W - R, 0], ['A', W - R, R, W, R], ['L', W, h2], ['L', x0 + cv + sr, h2], ...(sr > 0 ? [['A', x0 + cv + sr, h2 - sr, x0 + cv, h2 - sr]] : []),
    ['L', x0 + cv, top + drop], ['C', x0 + cv, top + drop / 2, x0, top + drop / 2, x0, top], ['L', x0, 0]]) });
  parts.push({ id: 'pocketRL', name: 'ポケット（右下）', t: p.tPocket, order: 4, cuts: [], folds: [], ticks: [], outline: ncPath([['M', x0, H], ['L', x0, H - top], ['C', x0, H - top - drop / 2, x0 + cv, H - top - drop / 2, x0 + cv, H - top - drop], ['L', x0 + cv, h2 + sr],
    ...(sr > 0 ? [['A', x0 + cv + sr, h2 + sr, x0 + cv + sr, h2]] : []), ['L', W, h2], ['L', W, H - R], ['A', W - R, H - R, W - R, H], ['L', x0, H]]) });
  /* 縫い：外周を 1 周（縁から ins）。通る部品（表革・内装・ポケット）に同じ穴 */
  const seams = [{ key: 'rim', shape: ncRect(ins, ins, W - 2 * ins, H - 2 * ins, Math.max(0.5, R - ins)), parts: ['outer', 'inner', 'pocketL', 'pocketRU', 'pocketRL'] }];
  const notes = [
    `組み方：表革と内装の間に芯材 2 枚（背の中心から ${ncR1(p.coreFromCenter)} mm より外・縁から ${ci} mm 内）。内装の上にポケット（左 1・右 2）を置き、外周を縁から ${ins} mm で 1 周縫う`,
    `リング：外径 ${p.ringOut} mm・${p.ringYs.length} 本。金具の鋲は背の中心の穴 Φ${p.rivetD}（${p.rivetGap} mm おき）`,
  ];
  return { p, parts, seams, notes, rows: [['outer'], ['inner'], ['pocketL', 'pocketRU', 'pocketRL', 'coreL', 'coreR']] };
}

/** N-Classic の型紙の文書。返り値：{ doc, summary, notes, holes } */
export function buildNclassicPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = nclassicPatternPlan(input), { p } = plan, doc = newDoc(); doc.tools = tools;
  const dia = tools.filter(t => t.kind === 'diamond' && Math.abs(t.pitch - p.stitchPitch) < 0.03);
  const tool = dia.find(t => /half/.test(t.id)) || dia[0] || tools.find(t => t.kind === 'diamond') || tools[0];   /* 菱目の既定はピッチ 3.95・穴は半分の工具（2026-12-17） */
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  const seamHoles = plan.seams.map(sm => ({ sm, holes: holesAlong(sm.shape, p.stitchPitch, 0), pts: ncDense(ncFlat(sm.shape, 0.05), 0.5) }));
  let y = 14; const summary = [];
  for (const row of plan.rows) {
    let x = 0, rowH = 0;
    for (const id of row) {
      const pt = plan.parts.find(q => q.id === id), ol = ncFlat(pt.outline), bx0 = Math.min(...ol.map(q => q.x)), by0 = Math.min(...ol.map(q => q.y)), bw = Math.max(...ol.map(q => q.x)) - bx0, bh = Math.max(...ol.map(q => q.y)) - by0;
      const dx = x - bx0, dy = y - by0, mv = (px, py) => ({ x: px + dx, y: py + dy });
      const outline = { id: sid(), layer: 'pattern', ...ncMove(pt.outline, dx, dy) }; doc.shapes.push(outline);
      const cuts = pt.cuts.map(c => { const s = { id: sid(), layer: 'pattern', ...ncMove(c, dx, dy) }; doc.shapes.push(s); return s.id; });
      doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: pt.order, role: 'nclassic-' + pt.id });
      doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + Math.min(bh - 2, 7), text: `${pt.name} ${ncR1(bw)}×${ncR1(bh)}`, sizeMm: 3, angleDeg: 0 });
      for (const [x1, y1, x2, y2] of pt.folds) { const a = mv(x1, y1), b = mv(x2, y2); doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: a.x, y1: a.y, x2: b.x, y2: b.y, angleDeg: 180, partId: pt.id, inner: true }); }
      for (const [x1, y1, x2, y2] of pt.ticks) { const a = mv(x1, y1), b = mv(x2, y2); doc.shapes.push({ id: sid(), layer: 'guide', type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
      let holeN = 0;
      for (const { sm, holes, pts } of seamHoles) {
        if (!sm.parts.includes(pt.id)) continue;
        const inside = q => ncPointInPolygon(q, ol);
        const used = new Set();
        for (const run of ncRuns(pts, inside, true)) {
          /* 穴は、その続きの点（0.5 mm おき）のすぐそばの穴だけ。s は線の始めからの長さ、向きはその所の線の向き */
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
          for (const { h, s: hs, ang } of runHoles) { const q = mv(h.x, h.y); doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: nclassicClamp(hs, 0, Ls), x: q.x, y: q.y, angleDeg: ang + (tool.angleDeg || 0), toolId: tool.id, mark: 'tool' }); holeN++; }
        }
      }
      summary.push({ id: pt.id, name: pt.name, w: ncR1(bw), h: ncR1(bh), t: pt.t, holes: holeN });
      x += bw + gap; rowH = Math.max(rowH, bh);
    }
    y += rowH + gap + 4;
  }
  const head = `N-Classic（${p.size === 'mini6' ? 'mini6' : 'A6'}）の型紙：${p.width} × ${p.height} mm・角 R${p.corner}・リング外径 ${p.ringOut} mm・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: head, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { tpl: 'nclassic', params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length };
}
