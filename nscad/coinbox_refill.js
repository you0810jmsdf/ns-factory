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
import { newDoc, defaultTools, arcLength, pathNode } from './geometry.js';

const cbClamp = (x, a, b) => Math.max(a, Math.min(b, x));
const cbSmooth = (a, b, x) => { const t = cbClamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const cbLerp = (a, b, t) => a + (b - a) * t;

export function coinboxDefaults() {
  return {
    L: 105, bodyLen: 127, base: 58.4, back: 26.1, lid: 42.5, corner: 7.5,   /* 本体：箱の長さ 105・全長 127（底 58.4（前の端〜背の折り）＋背 26.1＋ふた 42.5） */
    strip: 10, ringFromEnd: 6, ringR: 2.4, rings: 5, ringPitch: 19, frontTop: 43.6, tabH: 9.5,   /* 前板：帯の端〜縫い 10・縫い〜口の両わき 33.6（帯の端から 43.6）・口の真ん中は 9.5 高い */
    overlap: 2.5, gm: 5, gusW: 53.4, gusF: 29.1, gusB: 25.6,   /* 底の前の端は縫いの 2.5 mm 先。マチ：折り代 5・真ん中の板の幅 53.4・高さ 前 29.1／背 25.6 */
    snapFromTip: 8.5, studFromEnd: 24.3, snapFromSide: 20, lidRoundD: 12.1, lidRoundW: 16.8,   /* ふたの先の丸み：わきで短くなる長さ・丸みの幅 */
    snapR: 2.4, studR: 1.4,   /* ホックの穴の半径：ふた（頭）・前板（足）。手本の型紙のまま */
    tBody: 1.8, tFront: 1.8, tGusset: 1.0,   /* 型紙の推奨：本体 1.5〜2.0・側面 1.0（真ん中をとる） */
    stitchInset: 2.5, stitchPitch: 3.95,
  };
}
/** 寸法の範囲（input の値はこの中に丸める）。互いに決まる寸法は、片方から求める（coinboxParams の説明）。 */
export const COINBOX_SIZE = { L: [85, 160], base: [46, 74], back: [18, 40], lid: [40, 58], corner: [3, 12],
  strip: [8, 14], ringFromEnd: [4, 10], ringR: [1.5, 3.5], rings: [2, 9], ringPitch: [10, 30], tabH: [0, 14],
  overlap: [1, 5], gm: [3, 8], gusF: [20, 38], snapFromTip: [5, 14], studFromEnd: [16, 36], snapFromSide: [10, 40],
  lidRoundD: [8, 24], lidRoundW: [8, 36], snapR: [1, 4], studR: [0.5, 3], tBody: [0.3, 4], tFront: [0.3, 4], tGusset: [0.3, 4],
  stitchInset: [1.5, 5], stitchPitch: [2.5, 6] };
/** 寸法（input で上書きできる）。
 *  互いに決まる寸法：全長 bodyLen ＝ 底 base ＋ 背 back ＋ ふた lid ／ マチの板の幅 gusW ＝ base − gm ／ マチの背の高さ gusB ＝ back − 0.5 ／
 *  前板の口の両わき frontTop ＝ hinge（strip＋overlap）＋ マチの前の高さ gusF ＋ 2。左が決める側（lid・base・back・gusF）。
 *  右の側（bodyLen・gusW・gusB・frontTop）だけを渡したときは、そこから左の側を逆に求める（両方渡したら左が勝つ）。 */
export function coinboxParams(input = {}) {
  const D = coinboxDefaults(), num = (k, d) => (input[k] != null && Number.isFinite(Number(input[k]))) ? Number(input[k]) : d;
  const p = { ...D, ...input };
  for (const k of Object.keys(COINBOX_SIZE)) p[k] = num(k, D[k]);
  /* 右の側だけを渡したとき：左の側を逆に求める */
  const given = k => input[k] != null && Number.isFinite(Number(input[k]));
  if (!given('base') && given('gusW')) p.base = Number(input.gusW) + p.gm;
  if (!given('back') && given('gusB')) p.back = Number(input.gusB) + 0.5;
  if (!given('lid') && given('bodyLen')) p.lid = Number(input.bodyLen) - p.base - p.back;
  if (!given('gusF') && given('frontTop')) p.gusF = Number(input.frontTop) - p.strip - p.overlap - 2;
  for (const [k, [lo, hi]] of Object.entries(COINBOX_SIZE)) p[k] = cbClamp(p[k], lo, hi);
  p.rings = Math.round(p.rings);
  /* 互いに関係する寸法の丸め */
  p.corner = Math.min(p.corner, p.L / 4);
  p.ringFromEnd = Math.min(p.ringFromEnd, p.strip - p.ringR - 1);
  if (p.rings > 1) p.ringPitch = Math.min(p.ringPitch, (p.L - 2 * (p.corner + p.ringR + 1)) / (p.rings - 1));
  p.snapFromSide = Math.min(p.snapFromSide, p.L / 2 - 5);
  p.snapFromTip = Math.min(p.snapFromTip, p.lid - 5);
  p.lidRoundD = cbClamp(p.lidRoundD, p.corner + 0.5, p.lid - 5);
  p.lidRoundW = cbClamp(p.lidRoundW, p.corner + 0.5, p.L / 2 - 1);
  /* 求める寸法 */
  p.hinge = p.strip + p.overlap;   /* 前板が起き上がる所（帯の端から）：底の前の端の上 */
  p.bodyLen = +(p.base + p.back + p.lid).toFixed(4);
  p.gusW = +(p.base - p.gm).toFixed(4);
  p.gusB = +(p.back - 0.5).toFixed(4);
  p.frontTop = +(p.hinge + p.gusF + 2).toFixed(4);
  p.studFromEnd = cbClamp(p.studFromEnd, p.hinge + p.studR + 2, p.frontTop - 4);
  /* ふたが前板の口を越えてホックの足まで届く長さより短いと閉じられない：そのときは届く長さ（＋3 mm）までふたを伸ばす */
  p.lidNeed = +(p.frontTop + p.tabH - p.studFromEnd + p.snapFromTip + 3).toFixed(4);
  if (p.lid < p.lidNeed) { p.lid = p.lidNeed; p.bodyLen = +(p.base + p.back + p.lid).toFixed(4); }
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
/* 背の上からふたへの曲がりの丸み（上）と、背の下の丸み（下）。硬い革は角で折れず大きく曲がる。大きいほうから試し、閉じた形が収まるものを使う。2026-12-19 事業主「右上方向にまるく・かたい革だと折れないはず」（実物の写真）→ 型紙の寸法のまま閉じ方を直す */
const BENDS = [[16, 5], [12, 5], [8, 3], [5, 1.5], [RB, RB]];
function bodyChain(p, { ab, turn1, turn2, gl, rt = RB, rb = RB }) {
  const a1 = Math.PI - ab, base = p.base - rb * a1 / 2, back = Math.max(0, p.back - rb * a1 / 2 - rt * Math.abs(turn1) / 2);
  const segs = [{ len: base }, { turn: a1, r: rb }, { len: back }, { turn: turn1, r: rt }, { len: gl }, { turn: turn2, r: RL }];
  const used = base + rb * a1 + back + rt * Math.abs(turn1) + gl + RL * Math.abs(turn2);
  segs.push({ len: Math.max(1, p.bodyLen - used) });
  return cbChain({ y: 0, z: 0, d: 0 }, segs);
}
/** 前板の道（内の面＝下）。帯の端（s＝0）から、底の前の端の上（z＝tBody）を進み、hinge で af だけ起き上がる。厚みは外へ（左の法線） */
function frontChain(p, af) {
  return cbChain({ y: -(p.strip - p.overlap), z: p.tBody, d: 0 }, [{ len: p.hinge - RF * af / 2 }, { turn: af, r: RF }, { len: 80 }]);
}
/** 閉じた形：前板の起き上がり af・背の倒れ ab・ふたの下りの傾き be を、①ホックの頭（ふたの内の面）と足（前板の外の面）が重なる ②前板の口の真ん中の真上で、ふたの内の面が口の外の面に乗る、で決める（ニュートン法）。背の上からふたへは BENDS の丸みで大きく曲がる（角で折れない）。どの丸みでも収まらない寸法は、いままでの閉じ方（coinboxClosedFlat）にする */
export function coinboxClosed(input = {}) {
  const p = coinboxParams(input);
  let rt = RB, rb = RB;
  const res = v => {
    const [af, ab, be] = v, B = bodyChain(p, { ab, turn1: ab + be, turn2: 0, gl: 0, rt, rb }), F = frontChain(p, af);
    const lid = B.at(p.bodyLen - p.snapFromTip), lidIn = { y: lid.y + lid.ny * p.tBody, z: lid.z + lid.nz * p.tBody };
    const st = F.at(p.studFromEnd), stOut = { y: st.y + st.ny * p.tFront, z: st.z + st.nz * p.tFront };
    const ap = F.at(p.frontTop + p.tabH), apOut = ap.z + ap.nz * p.tFront;
    const apY = ap.y + ap.ny * p.tFront; let lo = p.base, hi = p.bodyLen - p.snapFromTip; const inY = s => { const q = B.at(s); return q.y + q.ny * p.tBody; };
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (inY(mid) > apY) lo = mid; else hi = mid; }
    const top = B.at((lo + hi) / 2), topIn = top.z + top.nz * p.tBody;   /* 前板の口の真上のふたの内の面の高さ */   /* 背の上を越えた所（水平なふた）の内の面の高さ */
    return [lidIn.y - stOut.y, lidIn.z - stOut.z, topIn - apOut];
  };
  const newton = v => {
    for (let it = 0; it < 40; it++) {
      const f = res(v); if (Math.hypot(...f) < 1e-7) break;
      const J = [0, 1, 2].map(k => { const h = 1e-6, w = v.slice(); w[k] += h; const g = res(w); return g.map((x, i) => (x - f[i]) / h); });   /* J[k][i]＝∂f_i/∂v_k */
      const A = [0, 1, 2].map(i => [J[0][i], J[1][i], J[2][i]]), b = f.map(x => -x);
      const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
      const D = det(A); if (Math.abs(D) < 1e-12) break;
      const dx = [0, 1, 2].map(c => det(A.map((row, i) => row.map((x, j) => j === c ? b[i] : x))) / D);
      v = v.map((x, i) => x + dx[i] * 0.8);
      v[0] = cbClamp(v[0], 0.02, 1.4); v[1] = cbClamp(v[1], 0.1, 1.6); v[2] = cbClamp(v[2], -0.8, 1.4);
    }
    return { v, err: Math.hypot(...res(v)) };
  };
  /* 始めの値は手本の形の近く。収まらないとき（寸法を大きく変えたとき）は、ほかの始めの値からも解いて、いちばんずれの小さいものをとる */
  const search = () => {
    let best = newton([22 * Math.PI / 180, 60 * Math.PI / 180, 20 * Math.PI / 180]);
    for (const a0 of [10, 25, 40, 55]) for (const b0 of [30, 50, 70, 88]) for (const g0 of [0, 15, 30, 45]) {
      if (best.err < 1e-6) break;
      const r = newton([a0 * Math.PI / 180, b0 * Math.PI / 180, g0 * Math.PI / 180]); if (r.err < best.err) best = r;
    }
    return best;
  };
  let best = null;
  for (const [a, b] of BENDS) { rt = a; rb = b; const r = search(); r.rt = a; r.rb = b; if (!best || r.err < best.err) best = r; if (r.err < 1e-6) break; }
  if (best.err > 1e-6) { const f = coinboxClosedFlat(p); if (f.err < best.err) return { ...f, be: f.af, rt: RB, rb: RB, flat: true }; }
  const { v, err } = best;
  return { af: v[0], ab: v[1], be: v[2], gl: 0, rt: best.rt, rb: best.rb, err };
}
/** 大きく曲げる閉じ方で収まらない寸法（ふたがとても長いときなど）の閉じ方：背の上で角に折れ、ふたが水平に gl 進んでから前板へ下りる（2026-12-19 までの形） */
function coinboxClosedFlat(p) {
  const res = v => {
    const [af, ab, gl] = v, B = bodyChain(p, { ab, turn1: ab, turn2: af, gl }), F = frontChain(p, af);
    const lid = B.at(p.bodyLen - p.snapFromTip), lidIn = { y: lid.y + lid.ny * p.tBody, z: lid.z + lid.nz * p.tBody };
    const st = F.at(p.studFromEnd), stOut = { y: st.y + st.ny * p.tFront, z: st.z + st.nz * p.tFront };
    const ap = F.at(p.frontTop + p.tabH), apOut = ap.z + ap.nz * p.tFront;
    const top = B.at(p.base + p.back + 0.5), topIn = top.z + top.nz * p.tBody;   /* 背の上を越えた所（水平なふた）の内の面の高さ */
    return [lidIn.y - stOut.y, lidIn.z - stOut.z, topIn - apOut];
  };
  const newton = v => {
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
    return { v, err: Math.hypot(...res(v)) };
  };
  /* 始めの値は手本の形の近く。収まらないとき（寸法を大きく変えたとき）は、ほかの始めの値からも解いて、いちばんずれの小さいものをとる */
  let best = newton([25 * Math.PI / 180, 50 * Math.PI / 180, 5]);
  for (const a0 of [10, 25, 40, 55]) for (const b0 of [30, 50, 70, 88]) for (const g0 of [1, 8, 20]) {
    if (best.err < 1e-6) break;
    const r = newton([a0 * Math.PI / 180, b0 * Math.PI / 180, g0]); if (r.err < best.err) best = r;
  }
  const { v, err } = best;
  return { af: v[0], ab: v[1], gl: v[2], err };
}
/** 開き具合 theta（0＝開けた・π＝閉じた）の形。前半で前板と背、後半でふたが動く */
export function coinboxFrame(input = {}, theta = Math.PI) {
  const p = coinboxParams(input), C = coinboxClosed(p), t = cbClamp(theta / Math.PI, 0, 1);
  const s0 = cbSmooth(0, 0.6, t), s1 = cbSmooth(0.4, 1, t);
  const af = cbLerp(14 * Math.PI / 180, C.af, s0), ab = cbLerp(92 * Math.PI / 180, C.ab, s0);
  if (C.flat) return { p, C, t, af, ab, B: bodyChain(p, { ab, turn1: cbLerp(-0.2, ab, s1), turn2: cbLerp(0, af, s1), gl: C.gl }), F: frontChain(p, af) };
  const turn1 = cbLerp(-0.2, ab + C.be, s1);
  return { p, C, t, af, ab, B: bodyChain(p, { ab, turn1, turn2: 0, gl: 0, rt: cbLerp(RB, C.rt, s1), rb: cbLerp(RB, C.rb, s0) }), F: frontChain(p, af) };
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

/* ====================================================================================
 * 寸法欄と型紙（2026-12-18）。手本は事業主の型紙「Micro5 Coinbox Refill」（2026-12-12 v1.0）。
 *   本体：u＝前の端からの長さ（0〜bodyLen）を右へ、v＝箱の長さ（0〜L）を下へ。前の端の角 R corner、ふたの先は R corner の丸み 2 つと斜めの線。
 *   前板：右が帯の端（リング穴）、左が口（真ん中が tabH 高い）。マチ：左が背の側の折り代・右が前の側・上が下の折り代（2 枚目は左右を写した形）。
 *   縫い穴は列ごとに置く（菱目の既定はピッチ 3.95・穴は半分の工具）。本体の両わきの列の穴の数＝マチの下の列＋角 1＋マチの背の列（同じ数で縫い合わせる）。
 * ==================================================================================== */

/** 財布の工房の寸法欄（よく変える順）。min・max は COINBOX_SIZE */
export function coinboxSizeFields() {
  const f = (key, label, step, note = '') => ({ key, label, min: COINBOX_SIZE[key][0], max: COINBOX_SIZE[key][1], step, note });
  return [
    f('L', '箱の長さ', 0.5, 'リング穴の並ぶ向き（Micro5 は 105）'),
    f('base', '底', 0.5, '前の端〜背の折り。マチの板の幅は 底−折り代'),
    f('back', '背', 0.5, 'マチの背の側の高さは 背−0.5'),
    f('lid', 'ふた', 0.5, '背の上〜先。ホックまで届かない長さのときは届くまで伸ばす'),
    f('gusF', 'マチの高さ（前）', 0.5, '前板の口の両わきは 帯＋重ね＋これ＋2'),
    f('tabH', '口の真ん中の高さ', 0.5, '両わきより高くする分'),
    f('snapFromTip', 'ホックの頭（ふたの先から）', 0.1),
    f('studFromEnd', 'ホックの足（帯の端から）', 0.1),
    f('snapFromSide', 'ホックの位置（箱の端から）', 0.5),
    f('strip', 'リング穴の帯（端〜縫い）', 0.5),
    f('corner', '角の丸み', 0.5),
    f('lidRoundD', 'ふたの先の丸み', 0.1, '両わきで短くなる長さ'),
    f('stitchInset', '縫い線（縁から）', 0.1),
  ];
}

/** 直線・円弧（['A', 中心 x, 中心 y, 終点 x, 終点 y]・短いほうへ回る）・ベジェ（['C', 制御点 1, 制御点 2, 終点]）の列から N's CAD のパス */
function cbPath(cmds, closed = true) {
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
const cbCircle = (cx, cy, r) => ({ type: 'circle', cx, cy, r });
const cbMovePath = (s, dx, dy) => s.type === 'circle' ? { ...s, cx: s.cx + dx, cy: s.cy + dy } : { ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) };
const cbR1 = x => Math.round(x * 10) / 10;
/** 上から下へ pitch おきの位置（top から始めて lo 以上の所まで） */
const cbDown = (top, lo, pitch) => { const out = []; for (let y = top; y >= lo - 1e-9; y -= pitch) out.push(y); return out; };

/** 型紙の計画：部品ごとの輪郭（部品の左上を 0,0）・切り抜き・折り線・印・縫いの列（穴の位置） */
export function coinboxPatternPlan(input = {}) {
  const p = coinboxParams(input), C = coinboxClosed(p), deg = a => +(a * 180 / Math.PI).toFixed(1);
  const L = p.L, r = p.corner, ins = p.stitchInset, pitch = p.stitchPitch, gm = p.gm;
  const parts = [];
  /* マチの縫いの列（先に決める：本体と前板の列の穴の数をそろえる） */
  const Wg = p.gusW + 2 * gm;
  const gBack = cbDown(gm + p.gusB, gm + 1, pitch);                                   /* 背の側：上の端から下へ */
  const gFront = [...cbDown(gm + p.gusF - 2.1, gm + 1, pitch), gm];                  /* 前の側：上の端の 2.1 mm 下から下へ＋下の折りの角 */
  const nBot = Math.max(2, Math.floor((p.gusW - 6) / pitch + 1e-9) + 1), botX0 = gm + p.gusW / 2 - (nBot - 1) / 2 * pitch;
  const gBot = Array.from({ length: nBot }, (_, i) => botX0 + i * pitch);
  /* 本体（底・背・ふた） */
  const Lb = p.bodyLen, d = p.lidRoundD, w = p.lidRoundW, rt = r;
  const A = [Lb - d, rt], B = [Lb - rt, w], phi = Math.atan2(B[1] - A[1], B[0] - A[0]), off = [rt * Math.sin(phi), -rt * Math.cos(phi)];
  const P1 = [A[0] + off[0], A[1] + off[1]], P2 = [B[0] + off[0], B[1] + off[1]];
  const body = cbPath([['M', r, 0], ['L', Lb - d, 0], ['A', A[0], A[1], P1[0], P1[1]], ['L', P2[0], P2[1]], ['A', B[0], B[1], Lb, w], ['L', Lb, L - w],
    ['A', B[0], L - B[1], P2[0], L - P2[1]], ['L', P1[0], L - P1[1]], ['A', A[0], L - A[1], Lb - d, L], ['L', r, L], ['A', r, L - r, 0, L - r], ['L', 0, r], ['A', r, r, r, 0]]);
  const nBody = gBot.length + 1 + gBack.length, u0 = p.hinge + 0.5;
  const bodyRow = v => Array.from({ length: nBody }, (_, i) => ({ x: u0 + i * pitch, y: v }));
  parts.push({ id: 'body', name: '本体（底・背・ふた）', t: p.tBody, w: Lb, h: L, outline: body,
    cuts: p.studXs.map(v => cbCircle(Lb - p.snapFromTip, v, p.snapR)),
    marks: [cbCircle(p.strip, ins, 0.45), cbCircle(p.strip, L - ins, 0.45)],
    folds: [{ x1: p.base, y1: 0, x2: p.base, y2: L, deg: deg(Math.PI - C.ab) }, { x1: p.base + p.back, y1: 0, x2: p.base + p.back, y2: L, deg: deg(C.ab) }],
    rows: [bodyRow(ins), bodyRow(L - ins)] });
  /* 前板（リング穴の帯つき）：x＝Fmax − 帯の端からの長さ */
  const Fmax = p.frontTop + p.tabH, X0 = p.tabH, xc = L / 2, fw = L * 0.156, tw = L * 0.095;
  const tab = p.tabH > 0.01 ? [['L', X0, xc + fw + tw], ['C', X0, xc + fw + tw / 2, 0, xc + fw + tw / 2, 0, xc + fw], ['L', 0, xc - fw], ['C', 0, xc - fw - tw / 2, X0, xc - fw - tw / 2, X0, xc - fw - tw]] : [];
  const front = cbPath([['M', X0, 0], ['L', Fmax - r, 0], ['A', Fmax - r, r, Fmax, r], ['L', Fmax, L - r], ['A', Fmax - r, L - r, Fmax - r, L], ['L', X0, L], ...tab, ['L', X0, 0]]);
  const nStrip = Math.max(2, Math.floor((L - 2 * (ins + 2.5)) / pitch + 1e-9) + 1), v0 = L / 2 - (nStrip - 1) / 2 * pitch;
  const sSide = Array.from({ length: gFront.length }, (_, i) => p.frontTop - 2.2 - i * pitch);
  parts.push({ id: 'front', name: '前板（リング穴の帯つき）', t: p.tFront, w: Fmax, h: L, outline: front,
    cuts: [...p.ringXs.map(v => cbCircle(Fmax - p.ringFromEnd, v, p.ringR)), ...p.studXs.map(v => cbCircle(Fmax - p.studFromEnd, v, p.studR))],
    marks: [cbCircle(Fmax - p.strip, ins, 0.45), cbCircle(Fmax - p.strip, L - ins, 0.45)],
    folds: [{ x1: Fmax - p.hinge, y1: 0, x2: Fmax - p.hinge, y2: L, deg: deg(C.af) }],
    rows: [Array.from({ length: nStrip }, (_, i) => ({ x: Fmax - p.strip, y: v0 + i * pitch })), ...[ins, L - ins].map(v => sSide.map(s => ({ x: Fmax - s, y: v })))] });
  /* マチ（左右 2 枚）。上の辺は、背の側の折り代の上から前の側（折り代の 1 mm 内まで）へ S の字で上がる */
  const HB = gm + p.gusB, HF = gm + p.gusF, ax = gm, bx = Wg - gm + 1, k = 0.571;
  const gus = flip => {
    const X = x => flip ? Wg - x : x;
    const cmds = [['M', X(0), gm], ['L', X(gm), gm], ['L', X(gm), 0], ['L', X(Wg - gm), 0], ['L', X(Wg - gm), gm], ['L', X(Wg), gm], ['L', X(Wg), HF], ['L', X(bx), HF],
      ['C', X(ax + (bx - ax) * k + 0.11), HF, X(ax + (bx - ax) * k), HB + (HF - HB) * 0.077, X(ax), HB], ['L', X(0), HB], ['L', X(0), gm]];
    return cbPath(cmds);
  };
  for (const [id, side, flip] of [['gussetL', '左', false], ['gussetR', '右', true]]) {
    const X = x => flip ? Wg - x : x;
    parts.push({ id, name: `マチ（${side}）`, t: p.tGusset, w: Wg, h: Math.max(HF, HB), outline: gus(flip), cuts: [], marks: [],
      folds: [{ x1: X(gm), y1: gm, x2: X(gm), y2: HB, deg: 90, inner: false }, { x1: X(Wg - gm), y1: gm, x2: X(Wg - gm), y2: HF, deg: 90, inner: false }, { x1: X(gm), y1: gm, x2: X(Wg - gm), y2: gm, deg: 90, inner: false },
        { x1: X(gm + p.gusW / 2), y1: gm, x2: X(gm + p.gusW / 2), y2: (HB + HF) / 2, deg: 180, inner: true }],
      rows: [gBack.map(y => ({ x: X(ins), y })), gFront.map(y => ({ x: X(Wg - ins), y })), gBot.map(x => ({ x: X(x), y: ins }))] });
  }
  const notes = [
    `本体 ${cbR1(Lb)} × ${cbR1(L)}（底 ${cbR1(p.base)}・背 ${cbR1(p.back)}・ふた ${cbR1(p.lid)}）。前板 ${cbR1(Fmax)} × ${cbR1(L)}（帯 ${p.strip}・リング穴 ${p.rings} つ ${cbR1(p.ringPitch)} mm おき）。マチ ${cbR1(Wg)} × ${cbR1(Math.max(HF, HB))}（2 枚・左右を写した形）`,
    `組み方：前板の帯（端から ${p.strip} mm の縫い）を底の前の端に重ねて縫う。マチは両わきと下の ${gm} mm を外へ折り、背・前板・底の両わきに縫う（本体の両わきの穴 ${nBody}＝マチの下 ${gBot.length}＋角 1＋背 ${gBack.length}）`,
    `ホック：ふたの先から ${p.snapFromTip} mm（頭）・前板の帯の端から ${cbR1(p.studFromEnd)} mm（足）・箱の端から ${cbR1(p.snapFromSide)} mm`,
  ];
  return { p, closed: C, parts, notes, rows: [['body', 'front', ['gussetL', 'gussetR']]] };
}

/** コインボックスリフィルの型紙の文書。返り値：{ doc, summary, notes, holes } */
export function buildCoinboxPatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = coinboxPatternPlan(input), { p } = plan, doc = newDoc(); doc.tools = tools;
  const dia = tools.filter(t => t.kind === 'diamond' && Math.abs(t.pitch - p.stitchPitch) < 0.03);
  const tool = dia.find(t => /half/.test(t.id)) || dia[0] || tools.find(t => t.kind === 'diamond') || tools[0];   /* 菱目の既定はピッチ 3.95・穴は半分の工具（2026-12-17） */
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  const summary = [], top = 14;
  const place = (pt, x, y) => {
    const mv = (px, py) => ({ x: px + x, y: py + y });
    const outline = { id: sid(), layer: 'pattern', ...cbMovePath(pt.outline, x, y) }; doc.shapes.push(outline);
    const cuts = pt.cuts.map(c => { const s = { id: sid(), layer: 'pattern', ...cbMovePath(c, x, y) }; doc.shapes.push(s); return s.id; });
    for (const m of pt.marks) doc.shapes.push({ id: sid(), layer: 'guide', ...cbMovePath(m, x, y) });
    doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: 1, role: 'coinbox-' + pt.id });
    doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + Math.min(pt.h - 2, 9), text: `${pt.name} ${cbR1(pt.w)}×${cbR1(pt.h)}`, sizeMm: 2.5, angleDeg: 0 });
    for (const f of pt.folds) { const a = mv(f.x1, f.y1), b = mv(f.x2, f.y2); doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: a.x, y1: a.y, x2: b.x, y2: b.y, angleDeg: f.deg || 180, partId: pt.id, inner: f.inner !== false }); }
    let holeN = 0;
    for (const row of pt.rows) {
      if (row.length < 2) continue;
      const pts = row.map(q => mv(q.x, q.y)), sh = { id: sid(), layer: 'guide', type: 'polyline', closed: false, points: pts }; doc.shapes.push(sh);
      const Ls = arcLength(sh), path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed: false, segments: [{ from: 0, to: Ls, toolId: tool.id, pitch: p.stitchPitch, mode: 'manual' }], mark: 'tool' }; doc.paths.push(path);
      let s = 0;
      pts.forEach((q, i) => {
        if (i) s += Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y);
        const a = pts[Math.min(i, pts.length - 2)], b = pts[Math.min(i, pts.length - 2) + 1], ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
        doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: cbClamp(s, 0, Ls), x: q.x, y: q.y, angleDeg: ang + (tool.angleDeg || 0), toolId: tool.id, mark: 'tool' }); holeN++;
      });
    }
    summary.push({ id: pt.id, name: pt.name, w: cbR1(pt.w), h: cbR1(pt.h), t: pt.t, holes: holeN, x, y });
  };
  let x = 0;
  for (const item of plan.rows[0]) {
    const ids = Array.isArray(item) ? item : [item]; let y = top, colW = 0;
    for (const id of ids) { const pt = plan.parts.find(q => q.id === id); place(pt, x, y); y += pt.h + gap; colW = Math.max(colW, pt.w); }
    x += colW + gap;
  }
  const head = `N-Coin（コインボックスリフィル・Micro5・BOX 型）の型紙：箱の長さ ${cbR1(p.L)} mm・本体 ${cbR1(p.bodyLen)}（底 ${cbR1(p.base)}・背 ${cbR1(p.back)}・ふた ${cbR1(p.lid)}）・角 R${p.corner}・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: head, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { tpl: 'coinbox-refill', params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length };
}
