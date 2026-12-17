// コインボックスリフィル（Micro5・BOX 型）の立体（計算だけ・DOM なし）。手本は事業主の型紙「Micro5 Coinbox Refill」（2026-12-12 v1.0）と製作写真。
// 作り（2026-12-17 事業主が断面図で合格・決定A）：
//   ・本体 1 枚：底 58.4 → 背 26.1 → ふた（背の上から先まで）が一続き。全長 127・幅（箱の長さ）105。底の前の端の角 R7.5、ふたの先は両わきを細くする
//   ・前板 1 枚：リング穴の帯（穴 5 つ・19 mm おき・端から 6 mm）＋前板。帯の端から 10 mm の縫いで、底の前の端と重ねて縫う。口は真ん中が 9.5 mm 高い
//   ・マチ 2 枚（左右・63.4 × 34.1）：両わきの 5 mm を前板と背へ、下の 5 mm を底へ外へ折って縫う。閉じると真ん中で内へ V に折れる
//   ・ホック 2 つ：ふたの先から 8.5 mm（頭）・前板の帯の端から 24.3 mm（足）。箱の長さの端から 20 mm
// 閉じた形：ふたが背の上から前板の口の真ん中にかぶさり、ホックの頭と足がちょうど重なる角度を計算で決める（coinboxClosed）。
// 開け閉め theta：0＝開けた所（ふたを上げ、背が立ち、前板が少し起きる）〜 π＝閉じた所。前半で前板と背、後半でふたが動く。マチは革の長さを変えずに V の折れの深さが変わる。
// 座標：立体は [y, x, z]。y＝断面の向き（前板の帯の側が −）、x＝箱の長さ（0〜105）、z＝厚み（机の上が +z）。単位 mm。
// 材料の名前：body（本体）・front（前板）・gusset（マチ）・metal（ホック）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, roundRange, slab, stitches, snapDome } from './wallet_bifold.js';

const cbClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const cbSmooth = (a, b, x) => { const t = cbClamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cbLerp = (a, b, t) => a + (b - a) * t;

export function coinboxDefaults() {
  return {
    L: 105, bodyLen: 127, base: 58.4, back: 26.1, corner: 7.5,   /* 本体：箱の長さ 105・全長 127・底 58.4（前の端〜背の折り）・背 26.1 */
    strip: 10, ringFromEnd: 6, ringR: 2.4, rings: 5, ringPitch: 19, frontTop: 43.6, tabH: 9.5,   /* 前板：帯の端〜縫い 10・縫い〜口の両わき 33.6（帯の端から 43.6）・口の真ん中は 9.5 高い */
    overlap: 2.5, gm: 5, gusW: 53.4, gusF: 29.1, gusB: 25.6,   /* 底の前の端は縫いの 2.5 mm 先。マチ：折り代 5・真ん中の板の幅 53.4・高さ 前 29.1／背 25.6 */
    snapFromTip: 8.5, studFromEnd: 24.3, snapFromSide: 20, lidRoundD: 12.1, lidRoundW: 16.8,   /* ふたの先の丸み：わきで短くなる長さ・丸みの幅 */
    tBody: 1.8, tFront: 1.8, tGusset: 1.0,   /* 型紙の推奨：本体 1.5〜2.0・側面 1.0（真ん中をとる） */
    stitchInset: 2.5, stitchPitch: 3.95,
  };
}
export function coinboxParams(input = {}) {
  const p = { ...coinboxDefaults(), ...input };
  for (const k of ['tBody', 'tFront', 'tGusset']) p[k] = cbClamp(Number(p[k]) || coinboxDefaults()[k], 0.3, 4);
  p.hinge = p.strip + p.overlap;   /* 前板が起き上がる所（帯の端から）：底の前の端の上 */
  p.studXs = [p.snapFromSide, p.L - p.snapFromSide];
  p.ringXs = Array.from({ length: p.rings }, (_, i) => p.L / 2 + (i - (p.rings - 1) / 2) * p.ringPitch);
  return p;
}
/** 革を選べるパーツ（行の順） */
export function coinboxParts() {
  return [
    { key: 'body', name: '本体（底・背・ふた）', thick: 'tBody' },
    { key: 'front', name: '前板（リング穴の帯つき）', thick: 'tFront' },
    { key: 'gusset', name: 'マチ（左右）', thick: 'tGusset' },
  ];
}

/* ---------- 道（断面の線）：まっすぐと円弧。at(s) は点と、進む向きの左の法線 ---------- */
function cbChain(start, segs) {
  const marks = []; let y = start.y, z = start.z, d = start.d, s = 0;
  for (const g of segs) {
    const len = g.turn != null ? Math.abs(g.turn) * g.r : Math.max(0, g.len);
    marks.push({ s0: s, y, z, d, g, len });
    if (g.turn != null) { const sg = Math.sign(g.turn) || 1, cy = y - sg * Math.sin(d) * g.r, cz = z + sg * Math.cos(d) * g.r, d2 = d + g.turn; y = cy + sg * Math.sin(d2) * g.r; z = cz - sg * Math.cos(d2) * g.r; d = d2; }
    else { y += Math.cos(d) * len; z += Math.sin(d) * len; }
    s += len;
  }
  const at = q => {
    let m = marks[0]; for (const k of marks) if (q >= k.s0) m = k;
    let u = q - m.s0, dd = m.d, py, pz;
    if (m.g.turn != null && u <= m.len) { const sg = Math.sign(m.g.turn) || 1, cy = m.y - sg * Math.sin(m.d) * m.g.r, cz = m.z + sg * Math.cos(m.d) * m.g.r; dd = m.d + sg * u / m.g.r; py = cy + sg * Math.sin(dd) * m.g.r; pz = cz - sg * Math.cos(dd) * m.g.r; }
    else if (m.g.turn != null) { const sg = Math.sign(m.g.turn) || 1, cy = m.y - sg * Math.sin(m.d) * m.g.r, cz = m.z + sg * Math.cos(m.d) * m.g.r; dd = m.d + m.g.turn; const ey = cy + sg * Math.sin(dd) * m.g.r, ez = cz - sg * Math.cos(dd) * m.g.r; u -= m.len; py = ey + Math.cos(dd) * u; pz = ez + Math.sin(dd) * u; }
    else { py = m.y + Math.cos(dd) * u; pz = m.z + Math.sin(dd) * u; }
    return { y: py, z: pz, ny: -Math.sin(dd), nz: Math.cos(dd) };
  };
  return { at, len: s };
}
const RB = 1.5, RL = 2.2, RF = 1.0;   /* 曲げの丸み：背の上下・ふたが口にかぶさる所・前板の起き上がり */
/** 本体の道（外の面）。底は机の上（z＝0）、厚みは箱の内へ（左の法線）。gl＝ふたが背の上から水平に進む長さ */
function bodyChain(p, { ab, turn1, turn2, gl }) {
  const a1 = Math.PI - ab, base = p.base - RB * a1 / 2, back = p.back - RB * a1 / 2 - RB * Math.abs(turn1) / 2;
  const segs = [{ len: base }, { turn: a1, r: RB }, { len: back }, { turn: turn1, r: RB }, { len: gl }, { turn: turn2, r: RL }];
  const used = base + RB * a1 + back + RB * Math.abs(turn1) + gl + RL * Math.abs(turn2);
  segs.push({ len: Math.max(1, p.bodyLen - used) });
  return cbChain({ y: 0, z: 0, d: 0 }, segs);
}
/** 前板の道（内の面＝下）。帯の端（s＝0）から、底の前の端の上（z＝tBody）を進み、hinge で af だけ起き上がる。厚みは外へ（左の法線） */
function frontChain(p, af) {
  return cbChain({ y: -(p.strip - p.overlap), z: p.tBody, d: 0 }, [{ len: p.hinge - RF * af / 2 }, { turn: af, r: RF }, { len: 80 }]);
}
/** 閉じた形：前板の起き上がり af・背の倒れ ab・ふたの水平な長さ gl を、①ホックの頭（ふたの内の面）と足（前板の外の面）が重なる ②ふたの水平な所の内の面が、前板の口の真ん中の外の面に乗る、で決める（ニュートン法） */
export function coinboxClosed(input = {}) {
  const p = coinboxParams(input);
  const res = v => {
    const [af, ab, gl] = v, B = bodyChain(p, { ab, turn1: ab, turn2: af, gl }), F = frontChain(p, af);
    const lid = B.at(p.bodyLen - p.snapFromTip), lidIn = { y: lid.y + lid.ny * p.tBody, z: lid.z + lid.nz * p.tBody };
    const st = F.at(p.studFromEnd), stOut = { y: st.y + st.ny * p.tFront, z: st.z + st.nz * p.tFront };
    const ap = F.at(p.frontTop + p.tabH), apOut = ap.z + ap.nz * p.tFront;
    const top = B.at(p.base + p.back + 0.5), topIn = top.z + top.nz * p.tBody;   /* 背の上を越えた所（水平なふた）の内の面の高さ */
    return [lidIn.y - stOut.y, lidIn.z - stOut.z, topIn - apOut];
  };
  let v = [25 * Math.PI / 180, 50 * Math.PI / 180, 5];
  for (let it = 0; it < 40; it++) {
    const f = res(v); if (Math.hypot(...f) < 1e-7) break;
    const J = [0, 1, 2].map(k => { const h = k === 2 ? 1e-4 : 1e-6, w = v.slice(); w[k] += h; const g = res(w); return g.map((x, i) => (x - f[i]) / h); });   /* J[k][i]＝∂f_i/∂v_k */
    const A = [0, 1, 2].map(i => [J[0][i], J[1][i], J[2][i]]), b = f.map(x => -x);
    const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const D = det(A); if (Math.abs(D) < 1e-12) break;
    const dx = [0, 1, 2].map(c => det(A.map((row, i) => row.map((x, j) => j === c ? b[i] : x))) / D);
    v = v.map((x, i) => x + dx[i] * 0.8);
    v[0] = cbClamp(v[0], 0.02, 1.4); v[1] = cbClamp(v[1], 0.1, 1.6); v[2] = cbClamp(v[2], 0, 40);
  }
  const err = Math.hypot(...res(v));
  return { af: v[0], ab: v[1], gl: v[2], err };
}
/** 開き具合 theta（0＝開けた・π＝閉じた）の形。前半で前板と背、後半でふたが動く */
export function coinboxFrame(input = {}, theta = Math.PI) {
  const p = coinboxParams(input), C = coinboxClosed(p), t = cbClamp(theta / Math.PI, 0, 1);
  const s0 = cbSmooth(0, 0.6, t), s1 = cbSmooth(0.4, 1, t);
  const af = cbLerp(14 * Math.PI / 180, C.af, s0), ab = cbLerp(92 * Math.PI / 180, C.ab, s0);
  const turn1 = cbLerp(-0.2, ab, s1), turn2 = cbLerp(0, af, s1);
  return { p, C, t, af, ab, B: bodyChain(p, { ab, turn1, turn2, gl: C.gl }), F: frontChain(p, af) };
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function coinboxMesh(input = {}, theta = Math.PI) {
  const fr = coinboxFrame(input, theta), { p, B, F } = fr, mb = new MeshBuilder();
  const L = p.L, ins = p.stitchInset, pitch = p.stitchPitch, cr = p.corner, tb = p.tBody, tf = p.tFront, tg = p.tGusset;
  const on = (path, x, s, w) => { const q = path.at(s); return [q.y + q.ny * w, x, q.z + q.nz * w]; };
  const mapB = (x, s, w) => on(B, x, s, w), mapF = (x, s, w) => on(F, x, s, w);
  const dense = [[0, cr + 1, 0.5], [L - cr - 1, L, 0.5]];

  /* 本体：底の前の端の角は丸く、ふたの先の両わきは丸める（型紙の大きさ：わきで 12.1 mm 短く、わきから 16.8 mm で全長。2026-12-17 事業主「フラップはもう少し丸みを」→ 斜めの細りを楕円の 4 分の 1 に） */
  const tipCut = e => e >= p.lidRoundW ? 0 : p.lidRoundD * (1 - Math.sqrt(Math.max(0, 1 - Math.pow(1 - e / p.lidRoundW, 2))));
  const bodyLo = x => roundRange(x, 0, L, 0, 999, { bl: cr, br: cr, tl: 0, tr: 0 })[0];
  const bodyHi = x => p.bodyLen - tipCut(Math.min(x, L - x));
  slab(mb, { cols: columns(0, L, 4, [...dense, [0, 17, 1], [L - 17, L, 1]]), lo: bodyLo, hi: bodyHi, rows: 90, t: tb, w0: 0, map: mapB, mat: 'body', edgeMat: 'edge:body' });

  /* 前板：帯（リング穴 5 つ）＋前板。穴は、穴の真ん中の線の手前と奥の 2 枚に分けて抜く */
  const fLo = x => roundRange(x, 0, L, 0, 999, { bl: cr, br: cr, tl: 0, tr: 0 })[0];
  const fw = L * 0.156, tw = L * 0.095, xc = L / 2;
  const tab = x => { const d = Math.abs(x - xc); return d <= fw ? p.tabH : d >= fw + tw ? 0 : p.tabH * (1 - cbSmooth(fw, fw + tw, d)); };
  const fHi = x => p.frontTop + tab(x);
  const hc = p.ringFromEnd, hr = p.ringR;
  const holeDy = x => { let m = 0; for (const rx of p.ringXs) { const d = Math.abs(x - rx); if (d < hr) m = Math.max(m, Math.sqrt(hr * hr - d * d)); } return m; };
  const ringDense = p.ringXs.map(rx => [rx - hr - 0.3, rx + hr + 0.3, 0.4]);
  const fCols = columns(0, L, 3, [...dense, ...ringDense, [xc - fw - tw - 1, xc + fw + tw + 1, 0.8]]);
  slab(mb, { cols: fCols, lo: fLo, hi: x => hc - holeDy(x), rows: 4, t: tf, w0: 0, map: mapF, mat: 'front', edgeMat: 'edge:front' });
  slab(mb, { cols: fCols, lo: x => hc + holeDy(x), hi: fHi, rows: 50, t: tf, w0: 0, map: mapF, mat: 'front', edgeMat: 'edge:front' });

  /* マチ：左右。真ん中の板は前板と背のあいだで内へ V に折れる（革の幅 gusW のまま、上の端どうしが近づいた分だけ折れが深くなる）。両わきと下の 5 mm は外へ折って重ねる */
  const sHinge = p.hinge, sBack = p.base;
  const Pf = h => { const q = F.at(sHinge + h); return [q.y - q.ny * 0.05, q.z - q.nz * 0.05]; };
  const Pb = h => { const q = B.at(sBack + h); return [q.y + q.ny * (tb + 0.05), q.z + q.nz * (tb + 0.05)]; };
  const gTop = a => p.gusF + (p.gusB - p.gusF) * cbSmooth(0, 1, a);
  const fT = Pf(p.gusF), bT = Pb(p.gusB), gtop = Math.hypot(fT[0] - bT[0], fT[1] - bT[1]);
  const dent = Math.min(L / 2 - 8, Math.sqrt(Math.max(0, (p.gusW / 2) ** 2 - (gtop / 2) ** 2)));
  for (const [xw, inw] of [[p.gm, 1], [L - p.gm, -1]]) {
    const gp = (a, h, w) => { const k = cbClamp(h / gTop(a), 0, 1), f = Pf(k * p.gusF), b = Pb(k * p.gusB), dx = dent * k * (1 - Math.abs(2 * a - 1)); return [f[0] + (b[0] - f[0]) * a, xw + inw * (dx - w), f[1] + (b[1] - f[1]) * a]; };
    slab(mb, { cols: columns(0, 1, 0.04, [[0.4, 0.6, 0.01]]), lo: () => 0.3, hi: a => gTop(a), rows: 10, t: tg, w0: 0, map: gp, mat: 'gusset', edgeMat: 'edge:gusset' });
    const xo = inw > 0 ? [0.3, xw] : [xw, L - 0.3];
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => sHinge + 0.6, hi: () => sHinge + p.gusF, rows: 8, t: tg, w0: -tg, map: mapF, mat: 'gusset', edgeMat: 'edge:gusset' });
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => sBack + 0.8, hi: () => sBack + p.gusB, rows: 8, t: tg, w0: tb, map: mapB, mat: 'gusset', edgeMat: 'edge:gusset' });
    slab(mb, { cols: columns(xo[0], xo[1], 1), lo: () => p.overlap + 3, hi: () => sBack - 0.6, rows: 10, t: tg, w0: tb, map: mapB, mat: 'gusset', edgeMat: 'edge:gusset' });
  }

  /* 縫い目：本体の両わき（マチの下と背）／前板の両わき（マチの前）／帯の縫い（前板と底の前の端） */
  for (const xs of [ins, L - ins]) {
    stitches(mb, { pts: [[xs, 13], [xs, p.base + p.back - 1.5]], pitch, map: mapB, w: 0, outSign: -1 });
    stitches(mb, { pts: [[xs, p.strip + 4.1], [xs, p.strip + 32]], pitch, map: mapF, w: tf, outSign: 1 });
  }
  stitches(mb, { pts: [[ins + 1, p.strip], [L - ins - 1, p.strip]], pitch, map: mapF, w: tf, outSign: 1 });

  /* ホック：ふたの外に頭（丸い頭）、前板の外に足 */
  for (const xs of p.studXs) {
    snapDome(mb, mapB, xs, p.bodyLen - p.snapFromTip);
    const s0 = p.studFromEnd;
    slab(mb, { cols: columns(xs - 3.2, xs + 3.2, 0.4), lo: x => roundRange(x, xs - 3.2, xs + 3.2, s0 - 3.2, s0 + 3.2, 3.19)[0], hi: x => roundRange(x, xs - 3.2, xs + 3.2, s0 - 3.2, s0 + 3.2, 3.19)[1], rows: 6, t: 0.9, w0: tf, map: mapF, mat: 'metal', edgeMat: 'metal', round: 0.9 });
  }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), frontDeg: +(fr.af * 180 / Math.PI).toFixed(1), backDeg: +(fr.ab * 180 / Math.PI).toFixed(1), gussetDent: +dent.toFixed(1), gussetTop: +gtop.toFixed(2), solveErr: fr.C.err } };
}
