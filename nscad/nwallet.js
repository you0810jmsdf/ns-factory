// N-wallet（Micro5 のフラップ付き財布・リング付き）の立体と型紙（計算だけ・DOM なし）。
// 手本：Micro5 20mm リングの flap wallet（2026-11-28 版の N's CAD 図面）。部品は 表（表革 1 枚）と 裏（内装 1 枚）の 2 枚を貼り合わせる。
// 表革の作り（フラップの先から）：フラップ（先は台形に細る・先から 15 mm にホック）→ 小口の壁 → 裏表紙 → 背（内側にリング 5 本）→ 表表紙（小口から 14.7 mm にホックの受け）。
//   閉じると（事業主 2026-12-18「閉じた幅は約 80 mm、フラップは表紙の表側に留まる」A）：裏表紙を机に置き、背は角の丸い壁になって表表紙が上にかぶさる。
//   フラップは裏表紙の小口から壁になって立ち上がり、表表紙の外の面の上を背の側へ約 30 mm かぶさって、ホック（先から 15）が受け（表表紙の小口から 14.7）に留まる。
//   1 本の帯が本体を 1 周して、両端が表表紙の上で重なる形。帯の長さ 283.5 が決まっているので、幅 約 80 にすると厚みは 約 54 になる（推定）。
//   内装は小口を回る内側になるぶん（図面で 8 mm）短い。内装の切り抜き：フラップの内のカード窓（上下 2 つ・真ん中は縫う）・リングの土台の窓・表表紙のホックの受けの窓。
// 座標（立体）：npad.js と同じ。s＝表表紙の小口（0）から表革に沿った長さ、v＝高さ（下 0 → 上）、w＝表革の内側の面から内へ。x・y・z は npadFrame の写し。単位 mm。
// 材料の名前：outer（表革）・inner（内装）・metal（リング・ホック・鋲）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, filletPath, roundRange, slab, stitches } from './wallet_bifold.js';
import { newDoc, defaultTools, arcLength } from './geometry.js';
import { roundedPath, holesAlong } from './wallet_builder.js';

const nwClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const nwR1 = v => Math.round(v * 10) / 10;

/** 既定の寸法。図面（2026-11-28 版）から読んだ値と、推定の値（※） */
export function nwalletDefaults() {
  return {
    height: 125,            /* 図面：表・裏とも 125 */
    frontW: 68,             /* ※表表紙（表革の右の端から背まで・先から 215.5 〜 283.5）。小口の 1 mm 手前で終わる */
    spineW: 57,             /* ※背（先から 158.5 〜 215.5）。図面のリングの鋲（先から 178.5）と内装のリングの窓（170.5 〜 190.5）がこの中に入る */
    backW: 69,              /* ※裏表紙（先から 89.5 〜 158.5）。閉じた幅 ＝ これ ＋ 角の丸み × 2 ＋ 表革の厚み × 2 ≒ 82 */
    flapLen: 89.5,          /* ※フラップ（先 〜 裏表紙の小口）＝ 表表紙にかぶさる所 30.7 ＋ 小口の壁 58.8（壁の長さはホックがそろう長さで決まる） */
    corner: 10,             /* 図面：表表紙の小口の角 R10 */
    tipH: 53.2, taperX: 10, tipCorner: 10,   /* 図面：フラップの先（まっすぐな所 53.2・そこから 10 mm で全部の高さへ細る・角 R10 ほど） */
    innerShort: 8,          /* 図面：内装は表革より 8 mm 短い（283.5 と 275.5・小口を回る内側のぶん） */
    tOut: 1.5, tIn: 1.5,    /* ※表革 1.5 は推定（図面の設定は 2.3）。内装は全作品 1.5 mm（2026-12-16 決定A） */
    rSpine: 5,              /* ※背の角の丸み（推定）。小口の壁の角の丸みは、フラップが表表紙の上に乗る高さから決める */
    rings: 5, ringPitch: 19, ringIn: 20, ringOut: 22,   /* Micro5・20 mm リング（外径 22 は推定） */
    ringUp: 20,             /* 図面：リングの鋲の中心が、背の裏表紙の側の端から 20 mm（先から 178.5） */
    rivetV: null, rivetFromEdge: 17,   /* 図面：リングの鋲（φ5）は上下の辺から 17（高さ 125 で 17・108）。rivetV を渡せば、その高さ（上の辺から）にする */
    plateW: 15, plateL: 92.1,   /* 図面：リングの土台（内装の窓の中の四角 15 × 92.1） */
    snapFromTip: 15, studFromEdge: 14.7, snapV: null, snapFromEdge: 34.5,   /* 図面：フラップのホック（φ5）は先から 15、受け（φ3）は表表紙の小口から 14.7。高さは上下の辺から 34.5（高さ 125 で 34.5・90.5）。snapV を渡せば、その高さ */
    snapR: 2.5, studR: 1.5, rivetR: 2.5,
    winX: 36.9, winW: 60, winTop: 10, winH: 32.5,   /* 図面：内装のカード窓（内装の先から 36.9・幅 60・上下の辺から 10 あけて高さ 32.5 を 2 つ） */
    slotX: 162.5, slotW: 20, slotEnd: 10,          /* 図面：内装のリングの土台の窓（内装の先から 162.5・幅 20・上下 10 あける・両端は丸い） */
    studWinX: 245.6, studWinW: 20, studWinNeck: 2,  /* 図面：内装のホックの受けの窓（内装の先から 245.6・幅 20。真ん中は舌を残して幅 2 だけ切る） */
    stitchInset: 3, stitchPitch: 3.95,   /* ※縫いは縁から 3 mm（図面の赤い穴の並びから推定）・菱目 3.95 mm */
  };
}
/** 寸法の範囲（key：[最小, 最大]）。nwalletParams はこの範囲に丸める */
export const NWALLET_SIZE = { height: [90, 160], frontW: [30, 120], spineW: [15, 90], backW: [50, 130], flapLen: [60, 180], corner: [2, 20], tipH: [10, 120], ringIn: [8, 30],
  snapFromTip: [5, 40], studFromEdge: [5, 40], stitchInset: [1.5, 6], stitchPitch: [2, 6], tOut: [0.5, 4], tIn: [0.5, 4] };
export const nwalletSize = NWALLET_SIZE;
/** 工房の画面の寸法の欄（ncaseSizeFields と同じ形） */
export function nwalletSizeFields() {
  const f = (key, label, step, note) => ({ key, label, min: NWALLET_SIZE[key][0], max: NWALLET_SIZE[key][1], step, note });
  return [
    f('height', '高さ', 0.5, '上の辺から下の辺まで（型紙 125 mm）'),
    f('frontW', '表表紙の幅', 0.5, '表革の右の端から背まで（既定 68 mm）'),
    f('spineW', '背の幅', 0.5, '背の壁の長さ（既定 57 mm・閉じた厚みが決まる）'),
    f('backW', '裏表紙の幅', 0.5, '閉じた幅 ≒ これ ＋ 13 mm（既定 69 mm）'),
    f('flapLen', 'フラップの長さ', 0.5, '先から裏表紙の小口まで（かぶさり ＋ 小口の壁・既定 89.5 mm）'),
    f('corner', '角の丸み', 0.5, '表表紙の小口の角（型紙 R10）'),
    f('tipH', 'フラップの先の幅', 0.5, '先のまっすぐな所（型紙 53.2 mm）'),
    f('snapFromTip', 'ホックの位置', 0.5, 'フラップの先からホックの中心まで（型紙 15 mm）'),
    f('studFromEdge', '受けの位置', 0.5, '表表紙の小口から受けの中心まで（型紙 14.7 mm）'),
    f('stitchInset', '縫いの位置', 0.5, '革の端から縫い線まで（既定 3 mm）'),
    f('stitchPitch', '菱目の間隔', 0.05, '既定 3.95 mm（穴は半分の工具）'),
    f('tOut', '表革の厚み', 0.1, 'mm'),
    f('tIn', '内装の厚み', 0.1, 'mm（既定 1.5）'),
  ];
}

/** 寸法と、折りに使う値（input で上書きできる） */
export function nwalletParams(input = {}) {
  const p = { ...nwalletDefaults(), ...input };
  const d = nwalletDefaults();
  for (const [k, [lo, hi]] of Object.entries(NWALLET_SIZE)) { const v = Number(p[k]); p[k] = nwClamp(p[k] !== null && p[k] !== '' && Number.isFinite(v) ? v : d[k], lo, hi); }
  p.ringOut = Math.max(p.ringOut, p.ringIn + 1);
  p.tipH = Math.min(p.tipH, p.height - 2);
  const nwPair = (arr, e) => { const a = Array.isArray(arr) ? arr.map(Number).filter(v => Number.isFinite(v) && v > 0 && v < p.height) : []; return a.length ? a : [e, p.height - e]; };
  p.snapV = nwPair(p.snapV, nwClamp(p.snapFromEdge, 5, p.height / 2 - 1)); p.rivetV = nwPair(p.rivetV, nwClamp(p.rivetFromEdge, 5, p.height / 2 - 1));
  p.plateL = Math.min(p.plateL, p.height - 20);
  p.width = +(p.frontW + p.spineW + p.backW + p.flapLen).toFixed(2);   /* 表革の長さ（既定 283.5） */
  p.s = { front: 0, spine0: p.frontW, back0: p.frontW + p.spineW, fore: p.frontW + p.spineW + p.backW };
  p.s.end = p.s.fore + p.flapLen;
  /* 背：U の字。表革の内側の面どうしのすき間 gap */
  p.rSpine = nwClamp(p.rSpine, 1, p.spineW / Math.PI);
  p.gap = p.spineW - (Math.PI - 2) * p.rSpine;
  p.closedThickness = +(p.gap + 2 * p.tOut).toFixed(1);
  /* フラップ：内側の面が表表紙の外の面の上を通る。ホック（先から snapFromTip）が受け（小口から studFromEdge）に重なる長さで小口を回る（npad.js と同じ式） */
  /* 小口の壁（flapWrap）：フラップのホック（先から snapFromTip）が受け（表表紙の小口から studFromEdge）に重なる長さ。
     壁の角の丸み rFlap：壁の高さ（flapWrap − (π − 2) × rFlap）が、背の高さ ＋ 表革 1 枚 ＋ 0.3 になる丸み（フラップが表表紙の外の面に乗る） */
  p.flapGap = p.gap + p.tOut + 0.3;
  p.flapWrap = nwClamp(p.flapLen - p.snapFromTip - (p.backW - p.frontW) - p.studFromEdge, 5, p.flapLen - p.snapFromTip - 1);   /* 寸法の端ではホックがそろわないことがある（壁が短すぎる・長すぎる） */
  p.rFlap = nwClamp((p.flapWrap - p.flapGap) / (Math.PI - 2), 0.5, Math.max(0.5, p.flapWrap / Math.PI));
  p.closedWidth = +(p.backW + Math.max(p.rSpine, 0) + Math.max(p.rFlap, 0) + 2 * p.tOut).toFixed(1);
  p.ringS = p.s.back0 - p.ringUp;
  return p;
}

/** 革を選べるパーツ（図面にある 2 枚） */
export function nwalletParts() {
  return [
    { key: 'outer', name: '表革（フラップ・表紙・背）', thick: 'tOut' },
    { key: 'inner', name: '内装（窓の切り抜き付き）', thick: 'tIn' },
  ];
}

/* ---------- 輪郭（s, v の平面）：s＝0 が表表紙の小口、s＝end がフラップの先 ---------- */
function nwRange(p, a, a0, a1) {
  const H = p.height, [lo0, hi0] = roundRange(a, a0, a1, 0, H, { bl: p.corner, tl: p.corner, br: p.tipCorner, tr: p.tipCorner });
  const d = a1 - a, half = p.tipH / 2 + (H / 2 - p.tipH / 2) * nwClamp(d / p.taperX, 0, 1);
  return [Math.max(lo0, H / 2 - half), Math.min(hi0, H / 2 + half)];
}
/** 縫いの一周（s, v）：縁から ins 内側（型紙の縫い線と同じ点を、立体の座標へ） */
function nwStitchLoop(p, a0, a1, ins) {
  const pts = nwOutlinePts(p, a1 - a0, ins).map(q => [a1 - q.x, p.height - q.y]);
  return [...pts, pts[0]];
}

/* ---------- 折り：背と小口の壁。どちらも「4 分の 1 の丸み・まっすぐな壁・4 分の 1 の丸み」（npad.js の背と同じ）。閉じると箱の形 ---------- */
function nwChain(start, sg, segs) {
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
/** 開き具合 theta（0＝平ら・π＝閉じる）。前の 6 割で背を閉じ、残りでフラップを回す */
export function nwalletFrame(p, theta) {
  const t = nwClamp(theta / Math.PI, 0, 1), spine = Math.PI * nwClamp(t / 0.6, 0, 1), flap = Math.PI * nwClamp((t - 0.6) / 0.4, 0, 1), S = p.s;
  const arc = Math.min(p.rSpine * spine / 2, p.spineW / 2);
  const left = nwChain({ x: S.back0, z: 0, a: Math.PI }, -1, [{ len: arc, r: p.rSpine }, { len: Math.max(0, p.spineW - 2 * arc) }, { len: arc, r: p.rSpine }, { len: p.frontW + 50 }]);
  const arcF = Math.min(p.rFlap * flap / 2, p.flapWrap / 2);
  const right = nwChain({ x: S.fore, z: 0, a: 0 }, 1, [{ len: arcF, r: p.rFlap }, { len: Math.max(0, p.flapWrap - 2 * arcF) }, { len: arcF, r: p.rFlap }, { len: p.flapLen + 50 }]);
  const at = s => s >= S.fore ? right(s - S.fore) : s <= S.back0 ? left(S.back0 - s) : { x: s, z: 0, nx: 0, nz: 1 };
  const map = (s, v, w) => { const q = at(s); return [q.x + q.nx * w, v, q.z + q.nz * w]; };
  return { at, map, spine, flap };
}

/* ---------- 小さな立体（円柱・輪） ---------- */
const nwV = (p, n) => ({ p, n, u: [0, 0] });
const nwAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], nwMul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const nwNrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const nwCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 円柱（軸 ax・中心 c・半径 r・長さ h）。ホックの頭・鋲 */
function nwDisc(mb, mat, c, ax, r, h, seg = 24) {
  ax = nwNrm(ax); const e1 = nwNrm(nwCross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = nwCross(ax, e1);
  const top = nwAdd(c, nwMul(ax, h)), at = (o, a) => nwAdd(o, nwAdd(nwMul(e1, r * Math.cos(a)), nwMul(e2, r * Math.sin(a))));
  for (let k = 0; k < seg; k++) {
    const a0 = 2 * Math.PI * k / seg, a1 = 2 * Math.PI * (k + 1) / seg, n0 = nwAdd(nwMul(e1, Math.cos(a0)), nwMul(e2, Math.sin(a0))), n1 = nwAdd(nwMul(e1, Math.cos(a1)), nwMul(e2, Math.sin(a1)));
    mb.quad(mat, nwV(at(c, a0), n0), nwV(at(top, a0), n0), nwV(at(top, a1), n1), nwV(at(c, a1), n1));
    mb.tri(mat, nwV(top, ax), nwV(at(top, a1), ax), nwV(at(top, a0), ax));
  }
}
/** 輪（中心 c・面を張る向き e1・e2・中心線の半径 R・太さの半径 r） */
function nwTorus(mb, mat, c, e1, e2, R, r, seg = 40, tube = 10) {
  const ax = nwNrm(nwCross(e1, e2));
  const P = (a, b) => { const d = nwAdd(nwMul(e1, Math.cos(a)), nwMul(e2, Math.sin(a))), n = nwAdd(nwMul(d, Math.cos(b)), nwMul(ax, Math.sin(b))); return nwV(nwAdd(c, nwAdd(nwMul(d, R), nwMul(n, r))), n); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg, b0 = 2 * Math.PI * j / tube, b1 = 2 * Math.PI * (j + 1) / tube;
    mb.quad(mat, P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1));
  }
}

/* ---------- 組み立て ---------- */
/** 立体。theta：0＝平らに開く・π＝閉じる（背が閉じ、フラップが小口を回ってホックが留まる）。戻り値：{ groups, bounds, info } */
export function nwalletMesh(input = {}, theta = 0) {
  const p = nwalletParams(input), F = nwalletFrame(p, theta), map = F.map, mb = new MeshBuilder();
  const H = p.height, S = p.s, ins = p.stitchInset, pitch = p.stitchPitch;
  const dense = [[S.spine0 - 1, S.back0 + 1, 0.5], [S.fore - 1, S.fore + p.flapWrap + 1, 0.5], [0, p.corner + 1, 0.4], [S.end - p.taperX - 1, S.end, 0.4]];
  /* 表革（w＝−tOut〜0）と内装（w＝0〜tIn・表表紙の小口の側が innerShort だけ短い……図面では右の端は 0.25 mm 短いだけで、短いぶんは小口を回る内側で吸う。立体では先をそろえ、小口の側を 0.25 短く） */
  slab(mb, { cols: columns(0, S.end, 3, dense), lo: a => nwRange(p, a, 0, S.end)[0], hi: a => nwRange(p, a, 0, S.end)[1], rows: 10, t: p.tOut, w0: -p.tOut, map, mat: 'outer', edgeMat: 'edge:outer' });
  const i0 = 0.25;
  slab(mb, { cols: columns(i0, S.end, 3, dense), lo: a => nwRange(p, a, i0, S.end)[0], hi: a => nwRange(p, a, i0, S.end)[1], rows: 10, t: p.tIn, w0: 0, map, mat: 'inner', edgeMat: 'edge:inner' });
  /* 外周の縫い（表と内の両面） */
  const loop = filletPath(nwStitchLoop(p, 0, S.end, ins), Math.max(0.5, p.corner - ins));
  stitches(mb, { pts: loop, pitch, map, w: -p.tOut, outSign: -1 });
  stitches(mb, { pts: loop, pitch, map, w: p.tIn, outSign: 1 });
  /* リング：裏表紙の内装の上（土台の板 ＋ 輪 5 本）。輪は裏表紙の面に立ち、とじ側（背の向き）に開く */
  const q = F.at(p.ringS), q2 = F.at(p.ringS + 0.5), tng = nwNrm([q2.x - q.x, 0, q2.z - q.z]), nIn = [q.nx, 0, q.nz];
  slab(mb, { cols: columns(p.ringS - p.plateW / 2, p.ringS + p.plateW / 2, 1.5), lo: () => (H - p.plateL) / 2, hi: () => (H + p.plateL) / 2, rows: 6, t: 1.2, w0: p.tIn, map, mat: 'metal', edgeMat: 'metal', round: 0.3 });
  const ringR = (p.ringIn + p.ringOut) / 4, ringT = (p.ringOut - p.ringIn) / 4, ringC = map(p.ringS, 0, p.tIn + 1.2 + ringR);
  for (let k = 0; k < p.rings; k++) nwTorus(mb, 'metal', [ringC[0], H / 2 + (k - (p.rings - 1) / 2) * p.ringPitch, ringC[2]], nIn, tng, ringR, ringT);
  /* 鋲（リングの土台を留める）：表革の外の面に頭 */
  for (const v of p.rivetV) { const c = map(p.ringS, H - v, -p.tOut); nwDisc(mb, 'metal', c, [-q.nx, 0, -q.nz], p.rivetR + 1, 0.8); }
  /* ホック：フラップの外の面に頭、表表紙の外の面に受け */
  const sSnap = S.end - p.snapFromTip, qs = F.at(sSnap), qt = F.at(p.studFromEdge);
  for (const v of p.snapV) {
    nwDisc(mb, 'metal', map(sSnap, H - v, -p.tOut), [-qs.nx, 0, -qs.nz], 5.2, 2.0);
    nwDisc(mb, 'metal', map(p.studFromEdge, H - v, -p.tOut), [-qt.nx, 0, -qt.nz], 3.6, 1.2);
  }
  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
  const snapAt = map(sSnap, H - p.snapV[0], -p.tOut), studAt = map(p.studFromEdge, H - p.snapV[0], -p.tOut);
  return {
    groups, bounds: { min: mn, max: mx },
    info: {
      width: p.width, height: H, closedThickness: p.closedThickness, gap: +p.gap.toFixed(1), closedWidth: p.closedWidth, rFlap: +p.rFlap.toFixed(1), flapWrap: +p.flapWrap.toFixed(1),
      snapOffset: +Math.hypot(snapAt[0] - studAt[0], snapAt[1] - studAt[1]).toFixed(2),
      snap: snapAt.map(v => +v.toFixed(2)), stud: studAt.map(v => +v.toFixed(2)), ringOut: p.ringOut,
      spineDeg: +(F.spine * 180 / Math.PI).toFixed(0), flapDeg: +(F.flap * 180 / Math.PI).toFixed(0),
    },
  };
}

/* ---------- 型紙（N's CAD の文書） ----------
 * 部品の座標：x＝フラップの先（0）から右へ、y＝上の辺から下へ（図面と同じ向き）。表革の右の端が表表紙の小口。 */
const nwP = (x, y, r = 0) => ({ x, y, r });
/** フラップの先が台形に細る輪郭の点（W 幅・H 高さ・d＝縁から内側の線） */
function nwOutlinePts(p, W, d = 0) {
  const H = p.height, th = p.tipH / 2, tx = p.taperX, sl = (H / 2 - th) / tx, k = Math.hypot(1, sl);
  /* 細る辺（(0, H/2−th)〜(tx, 0)）を d だけ内へ。上の辺 y＝d と、先の辺 x＝d との交わり */
  const c = d * k;   /* 直線 y = H/2 − th − sl·x を、法線の向きに d ずらすと切片が c だけ下がる…… */
  const xTop = (H / 2 - th - d + c) / sl, yTip = H / 2 - th - sl * d + c;
  const rc = Math.max(0.5, p.tipCorner - d), rr = Math.max(0.5, p.corner - d);
  return [nwP(xTop, d, rc), nwP(W - d, d, rr), nwP(W - d, H - d, rr), nwP(xTop, H - d, rc), nwP(d, H - yTip, 1), nwP(d, yTip, 1)];
}
const nwCircle = (cx, cy, r) => ({ type: 'circle', cx, cy, r });
const nwStadium = (x, y0, w, y1) => roundedPath([nwP(x, y0, w / 2 - 0.01), nwP(x + w, y0, w / 2 - 0.01), nwP(x + w, y1, w / 2 - 0.01), nwP(x, y1, w / 2 - 0.01)], true);
const nwRect = (x0, y0, x1, y1, r) => roundedPath([nwP(x0, y0, r), nwP(x1, y0, r), nwP(x1, y1, r), nwP(x0, y1, r)], true);

/** 型紙の計画：部品（輪郭・切り抜き・折り線・目印）と縫い線 */
export function nwalletPatternPlan(input = {}) {
  const p = nwalletParams(input), H = p.height, W = p.width, WI = +(W - p.innerShort).toFixed(2), ins = p.stitchInset;
  const xb = [p.flapLen - p.flapWrap, p.flapLen, p.flapLen + p.backW, p.flapLen + p.backW + p.spineW];   /* 表革の折りの区切り（先から）：小口を回る所の始め・裏表紙の小口・背の両端 */
  const xRing = W - p.ringS, xStud = W - p.studFromEdge;
  const outer = {
    id: 'outer', name: '表（表革）', t: p.tOut, outline: roundedPath(nwOutlinePts(p, W), true),
    cuts: [...p.snapV.map(v => nwCircle(p.snapFromTip, v, p.snapR)), ...p.snapV.map(v => nwCircle(xStud, v, p.studR)), ...p.rivetV.map(v => nwCircle(xRing, v, p.rivetR))],
    folds: xb.map(x => ({ x1: x, y1: 0, x2: x, y2: H })),
    stitch: roundedPath(nwOutlinePts(p, W, ins), true), lines: [], guides: [],
  };
  /* 内装：先をそろえ、右の端が innerShort だけ短い。窓の位置は内装の先から（図面の値） */
  const yW1 = p.winTop + p.winH, yW2 = H - p.winTop - p.winH, sx = p.studWinX, sw = p.studWinW, nk = p.studWinNeck;
  const studWin = roundedPath([nwP(sx, p.slotEnd, sw / 2 - 0.01), nwP(sx + sw, p.slotEnd, sw / 2 - 0.01), nwP(sx + sw, yW1, 3), nwP(sx + nk, yW1, 2), nwP(sx + nk, yW2, 2), nwP(sx + sw, yW2, 3), nwP(sx + sw, H - p.slotEnd, sw / 2 - 0.01), nwP(sx, H - p.slotEnd, sw / 2 - 0.01)], true);
  const slotC = p.slotX + p.slotW / 2;
  const inner = {
    id: 'inner', name: '裏（内装）', t: p.tIn, outline: roundedPath(nwOutlinePts(p, WI), true),
    cuts: [...p.snapV.map(v => nwCircle(p.snapFromTip, v, p.snapR)), nwRect(p.winX, p.winTop, p.winX + p.winW, yW1, 5), nwRect(p.winX, yW2, p.winX + p.winW, H - p.winTop, 5), nwStadium(p.slotX, p.slotEnd, p.slotW, H - p.slotEnd), studWin],
    folds: xb.map((x, i) => x - p.innerShort * [0, 0.5, 0.5, 1][i]).map(x => ({ x1: x, y1: 0, x2: x, y2: H })),   /* 内装は角 4 つの内側を回るぶん短い（角 1 つで innerShort の 4 分の 1） */
    stitch: roundedPath(nwOutlinePts(p, WI, ins), true),
    lines: [[{ x: p.winX + 0.2, y: yW1 }, { x: p.winX + 0.2, y: yW2 }], [{ x: p.winX + p.winW - 2.5, y: yW1 }, { x: p.winX + p.winW - 2.5, y: yW2 }]],   /* カード窓の真ん中（上下の窓の間）を縫う 2 本 */
    guides: [nwRect(slotC - p.plateW / 2, (H - p.plateL) / 2, slotC + p.plateW / 2, (H + p.plateL) / 2, 0.01)],   /* リングの土台の位置 */
  };
  const notes = [
    `表（表革 ${nwR1(W)} × ${H}）と裏（内装 ${nwR1(WI)} × ${H}）を、フラップの先をそろえて貼り合わせ、外周（縁から ${ins} mm）を縫う。内装は小口を回る内側になるぶん ${p.innerShort} mm 短い`,
    `折り：先から ${xb.map(nwR1).join('・')} mm（フラップ ${nwR1(p.flapLen)}｜裏表紙 ${p.backW}｜背 ${p.spineW}｜表表紙 ${p.frontW}）`,
    `ホック：フラップの先から ${p.snapFromTip} mm、受けは表表紙の小口から ${p.studFromEdge} mm（上から ${p.snapV.join('・')} mm）。リングの鋲は先から ${nwR1(xRing)} mm`,
  ];
  return { p, parts: [outer, inner], notes, rows: [['outer'], ['inner']], sizes: { W, WI, H } };
}

/** 型紙の文書（geometry.js の newDoc の形）。戻り値：{ doc, summary, notes, holes } */
export function buildNwalletPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = nwalletPatternPlan(input), { p } = plan, doc = newDoc(); doc.tools = tools;
  /* 菱目はピッチが一番近いもの。同じピッチなら穴が半分の大きさの組（-half・既定 2026-12-17）を先に */
  const dia = tools.filter(t => t.kind === 'diamond').sort((a, b) => Math.abs(a.pitch - p.stitchPitch) - Math.abs(b.pitch - p.stitchPitch) || (/half/.test(b.id) - /half/.test(a.id)));
  const tool = dia[0] || tools[0];
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  const mvPath = (s, dx, dy) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });
  const mv = (s, dx, dy) => s.type === 'circle' ? { ...s, cx: s.cx + dx, cy: s.cy + dy } : mvPath(s, dx, dy);
  const addHoles = (sh, closed) => {
    const L = arcLength(sh), path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed, segments: [{ from: 0, to: L, toolId: tool.id, pitch: p.stitchPitch, mode: 'variable' }], mark: 'tool' };
    doc.paths.push(path); let n = 0;
    const { id: _nwId, ...bare } = sh;
    for (const h of holesAlong(bare, p.stitchPitch, tool.angleDeg || 0)) { doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: Math.min(h.s, L), x: h.x, y: h.y, angleDeg: h.angleDeg, toolId: tool.id, mark: 'tool' }); n++; }
    return n;
  };
  let y = 14; const summary = [];
  for (const pt of plan.parts) {
    const dx = 0, dy = y;
    const outline = { id: sid(), layer: 'pattern', ...mvPath(pt.outline, dx, dy) }; doc.shapes.push(outline);
    const cuts = pt.cuts.map(c => { const s = { id: sid(), layer: 'pattern', ...mv(c, dx, dy) }; doc.shapes.push(s); return s.id; });
    for (const g of pt.guides) doc.shapes.push({ id: sid(), layer: 'guide', ...mv(g, dx, dy) });
    doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: pt.id === 'outer' ? 1 : 2, role: 'nwallet-' + pt.id });
    for (const f of pt.folds) doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: f.x1 + dx, y1: f.y1 + dy, x2: f.x2 + dx, y2: f.y2 + dy, angleDeg: 180, partId: pt.id, inner: true });
    const st = { id: sid(), layer: 'guide', ...mvPath(pt.stitch, dx, dy) }; doc.shapes.push(st);
    let holes = addHoles(st, true);
    for (const ln of pt.lines) { const sh = { id: sid(), layer: 'guide', type: 'polyline', closed: false, points: ln.map(q => ({ x: q.x + dx, y: q.y + dy })) }; doc.shapes.push(sh); holes += addHoles(sh, false); }
    const bw = plan.sizes[pt.id === 'outer' ? 'W' : 'WI'];
    doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: dx + 3, y: dy + p.height / 2, text: `${pt.name} ${nwR1(bw)}×${p.height}`, sizeMm: 3, angleDeg: 0 });
    summary.push({ id: pt.id, name: pt.name, w: nwR1(bw), h: p.height, t: pt.t, holes });
    y += p.height + gap + 4;
  }
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: `N-wallet（Micro5・フラップ）の型紙：高さ ${p.height}・フラップ ${nwR1(p.flapLen)}・裏表紙 ${p.backW}・背 ${p.spineW}・表表紙 ${p.frontW} mm・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { tpl: 'nwallet', params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length };
}
