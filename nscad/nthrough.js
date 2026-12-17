// N-through（システム手帳 mini6・窓つき）の立体（計算だけ・DOM なし）。手本は事業主の図面「N-Through Mini6 143×244mm」（後方部\01_Nsfactory_CAD_data\●N-through\mini6\N-through mini6.json）と作品写真。
// 作り（図面から手で組む・2026-12-17）：
//   ・表革 1 枚：外形 244 × 143・角 R8。表と裏の表紙にそれぞれ窓 80 × 128（角 R10・外の端から 10 mm・上下 7.5 mm）。背の真ん中に、リングの土台を留める穴 2 つ（76.8 mm おき）
//   ・内装 1 枚：表革と同じ形（窓も同じ所を抜く）。1.5 mm（2026-12-16 事業主決定：内装は全作品 1.5 mm）。窓の透明シートは表革と内装のあいだに挟む（立体では描かない＝窓から中のリングが見える）
//   ・縫い：外のふちと、窓のまわり（窓の端から 3 mm）
//   ・リング 6 本（内径 20 mm・19 mm おき）と土台は背の内側。背の幅 30 mm は推定（図面に背の線が無い）
// 開け閉め theta：0＝開いて机に平らに置いた所 〜 π＝閉じた所（裏表紙が机、背が立ち、表表紙が上）。背の両わきの折れが theta/2 ずつ曲がる。
// 座標：立体は [y, x, z]。y＝断面の向き（裏表紙の外の端が 0）、x＝高さ（0〜143）、z＝厚み（机の上が +z）。単位 mm。
// 材料の名前：body（表革）・inner（内装）・metal（リング・土台・ねじ）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, roundRange, slab, stitches, snapDome, filletPath } from './wallet_bifold.js';

const ntClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function nthroughDefaults() {
  return {
    W: 244, H: 143, corner: 8,                 /* 外形（図面） */
    spine: 30,                                 /* 背の幅（推定） */
    winW: 80, winH: 128, winR: 10, winSide: 10, /* 窓（図面）：外の端から 10 mm */
    holePitch: 76.8, holeR: 2.5,               /* 背の穴（図面） */
    rings: 6, ringPitch: 19, ringIn: 20, ringOut: 23,
    tBody: 1.8, tInner: 1.5,
    rBend: 5, stitchInset: 3, winStitch: 3, stitchPitch: 3.95,
  };
}
export function nthroughParams(input = {}) {
  const p = { ...nthroughDefaults(), ...input };
  p.tBody = ntClamp(Number(p.tBody) || 1.8, 0.5, 3);
  p.tInner = ntClamp(Number(p.tInner) || 1.5, 0.5, 3);
  p.cover = (p.W - p.spine) / 2;
  p.winTop = (p.H - p.winH) / 2;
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
const V = (p, n, u = [0, 0]) => ({ p, n, u });
const ntAdd3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const nrm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function torus(mb, mat, c, e1, e2, R, r, seg = 40, tube = 10) {
  const ax = nrm3([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
  const P = (a, b) => { const d = ntAdd3(mul3(e1, Math.cos(a)), mul3(e2, Math.sin(a))), n = ntAdd3(mul3(d, Math.cos(b)), mul3(ax, Math.sin(b))); return V(ntAdd3(c, ntAdd3(mul3(d, R), mul3(n, r))), n); };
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
  for (const x of p.ringXs) torus(mb, 'metal', [rc[0], x, rc[2]], nIn, tng, ringR, ringT);

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), coverW: p.cover, spine: p.spine, innerGap: +(p.spine - 2 * wIn).toFixed(1), ringOut: p.ringOut, bendDeg: +(fr.a * 180 / Math.PI).toFixed(1) } };
}
