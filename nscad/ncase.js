// N-case2（ラウンドジップの手帳ケース・Micro5）の立体（計算だけ・DOM なし）。色えらび（color_view.js）用。
// 手本は事業主の型紙「N-case2本体（ラウンドジップ用）」（2024-09-18）：表の板 100 × 148・角 R20・縫いは端から 4 mm（R16）。マチ（ファスナーの両わき）は 15 mm。
// 作り（型紙の寸法から手で組んだ簡単な形・2026-12-17）：
//   ・表革 1 枚：うしろの板 → 背 → 前の板 が一続き。板は幅 100（背から口まで）× 長さ 148、口の側の角 R20。背は閉じた厚みの分だけ平らに立つ
//   ・マチ：板ごとに 3 辺（上・口・下）へ立つ帯。閉じると前後の帯が真ん中で出会い、その縁にファスナーの歯（metal）が並ぶ
//   ・内装 1 枚：表革の内側に一続きで貼る（1.5 mm・事業主決定）
// 開け閉め theta：0＝開いた所（前の板を背で倒して机に広げる）〜 π＝閉じた所。背の 2 つの曲がりが半分ずつ回る（革の長さは変えない）。
// 座標：立体は [y, x, z]。y＝断面の向き（うしろの板の口が +y、背が y＝0 の側）、x＝長さ（0〜148）、z＝厚み（机の上が +z）。単位 mm。
// 寸法（2026-12-18）：ncaseParams で全部上書きでき、NCASE_SIZE の範囲に丸める。画面の欄は ncaseSizeFields。型紙は ncasePatternPlan / buildNcasePatternDoc（ファイルの終わり）。
// 材料の名前：outer（表革）・gusset（マチ）・inner（内装）・metal（ファスナー）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, roundRange, slab, stitches, filletPath } from './wallet_bifold.js';
import { newDoc, defaultTools, arcLength, flattenShape, pathNode } from './geometry.js';
import { holesAlong } from './wallet_builder.js';
import { pointInPolygon } from './sim3d.js';

const ncClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function ncaseDefaults() {
  return {
    W: 100, L: 148, R: 20,          /* 表の板：幅 100（背〜口）× 長さ 148・口の側の角 R20（型紙） */
    gusset: 15,                     /* マチ（ファスナーの両わき）の幅 15（型紙）＝前後の表革の内の面のあいだ */
    spineR: 5,                      /* 背の曲がりの丸み（外の面） */
    tOuter: 1.8, tInner: 1.5, tGusset: 1.0,   /* 内装は 1.5 mm（2026-12-16 事業主決定） */
    stitchInset: 4, stitchPitch: 3.95,
    teeth: 2.2,                     /* ファスナーの歯の高さ（帯の縁から） */
    innerInset: 5,                  /* 内装は表革の端から 5 mm 内（型紙「N-case2用パーツ」90 × 138・R15） */
    holeInset: 15, holeD: 3,        /* 金具の穴 Φ3 × 4（うしろの板の端から 15 mm・型紙） */
    ringHoleFromSpine: 15, ringHoleGap: 92, ringHoleD: 5,   /* 内装の Φ5 × 2（背の側の端から 15・上下 92 mm おき・型紙） */
    slotFromSpine: 20, slotW: 10, slotL: 120,               /* 内装の長い穴（背の側の端から 20〜30・長さ 120・両端は半円・型紙） */
    outerCenterW: 50, outerCenterL: 55,                     /* 外中央パーツ 50 × 55（型紙） */
    innerCenterW: 50, innerCenterL: 100,                    /* 内中央パーツ 50 × 100（型紙） */
    gussetEnd: 4,                   /* マチの帯の両端：端の穴から先の長さ */
  };
}
/** 寸法の範囲（ncaseParams で丸める・nclassic.js の NCLASSIC_SIZE と同じ形） */
export const NCASE_SIZE = { W: [60, 200], L: [80, 260], R: [1, 40], gusset: [5, 60], spineR: [1, 20], tOuter: [0.3, 4], tInner: [0.3, 4], tGusset: [0.3, 4],
  stitchInset: [1, 8], stitchPitch: [2, 8], teeth: [0.5, 6], innerInset: [0, 15], holeInset: [5, 40], holeD: [1, 8], ringHoleFromSpine: [5, 40], ringHoleGap: [20, 200], ringHoleD: [1, 10],
  slotFromSpine: [5, 60], slotW: [3, 30], slotL: [20, 220], outerCenterW: [10, 120], outerCenterL: [10, 240], innerCenterW: [10, 120], innerCenterL: [10, 240], gussetEnd: [0, 20] };
/** 寸法と厚み（input で全部上書きできる・NCASE_SIZE の範囲に丸め、ほかの寸法と食い違わないように詰める） */
export function ncaseParams(input = {}) {
  const d = ncaseDefaults(), p = { ...d, ...input };
  for (const [k, [lo, hi]] of Object.entries(NCASE_SIZE)) { const v = Number(p[k]); p[k] = ncClamp(p[k] !== null && p[k] !== '' && Number.isFinite(v) ? v : d[k], lo, hi); }
  p.T = p.gusset + 2 * p.tOuter;                     /* 閉じた厚み（外の面〜外の面） */
  p.spineR = Math.min(p.spineR, (p.T - 0.5) / 2);    /* 背の丸みは閉じた厚みの半分まで（前後の口がそろうように） */
  p.spineS = Math.max(0.5, p.T - 2 * p.spineR);      /* 閉じた時の背の平らな所 */
  p.spineLen = Math.PI * p.spineR + p.spineS;        /* 背の革の長さ（開け閉めで変えない） */
  p.flat = p.W - p.spineR;                           /* 板の平らな所（口〜背の曲がりの始まり） */
  p.total = 2 * p.flat + p.spineLen;                 /* 表革の全長（断面の向き） */
  p.R = Math.min(p.R, p.flat - 1, p.L / 2 - 1);
  p.teeth = Math.min(p.teeth, p.T - 0.8 * p.tOuter - 1.3);
  p.stitchInset = Math.min(p.stitchInset, p.flat / 4, p.L / 4);
  p.innerInset = Math.min(p.innerInset, p.flat / 4, p.L / 4);
  p.holeInset = Math.min(p.holeInset, p.flat / 2 - p.holeD, p.L / 2 - p.holeD);
  p.ringHoleFromSpine = Math.min(p.ringHoleFromSpine, p.W - p.innerInset - p.ringHoleD);
  p.ringHoleGap = Math.min(p.ringHoleGap, p.L - 2 * (p.innerInset + p.ringHoleD));
  p.slotW = Math.min(p.slotW, p.W / 3); p.slotFromSpine = Math.min(p.slotFromSpine, p.W - p.innerInset - p.slotW - 2);
  p.slotL = Math.max(p.slotW + 1, Math.min(p.slotL, p.L - 2 * p.innerInset - 4));
  for (const k of ['outerCenterW', 'innerCenterW']) p[k] = Math.min(p[k], p.total - 2 * p.innerInset);
  for (const k of ['outerCenterL', 'innerCenterL']) p[k] = Math.min(p[k], p.L - 2 * p.innerInset);
  return p;
}
/** 革を選べるパーツ（行の順） */
export function ncaseParts() {
  return [
    { key: 'outer', name: '表革（前・背・うしろ）', thick: 'tOuter' },
    { key: 'gusset', name: 'マチ（ファスナーの両わき）', thick: 'tGusset' },
    { key: 'inner', name: '内装', thick: 'tInner' },
  ];
}

/* ---------- 道（断面の線）：まっすぐと円弧。at(s) は点と、進む向きの左の法線（coinbox_refill.js と同じ考え） ---------- */
function ncChain(start, segs) {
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
/** 開き具合 theta の表革の道（外の面）。うしろの板の口（s＝0・机の上）から背へ進み、背で a＝π·t だけ上へ回って前の板へ。内は左の法線の逆 */
export function ncaseFrame(input = {}, theta = Math.PI) {
  const p = ncaseParams(input), t = ncClamp(theta / Math.PI, 0, 1), a = Math.PI * t, r = p.spineR;
  const C = ncChain({ y: p.W, z: 0, d: Math.PI }, [{ len: p.flat }, { turn: -a / 2, r }, { len: p.spineLen - r * a }, { turn: -a / 2, r }, { len: p.flat + 20 }]);
  return { p, t, a, C };
}

/** 板の 3 辺（背の端 → 上 → 角 R → 口 → 角 R → 下 → 背の端）の道。u＝口からの距離、x＝長さ。戻り値 { x, u, nx, nu }（内向きの法線）と全長 */
function rimPath(p) {
  const R = p.R, L = p.L, U = p.flat, A = U - R, B = L - 2 * R, Q = Math.PI / 2 * R;
  const len = 2 * A + 2 * Q + B;
  const at = q => {
    q = ncClamp(q, 0, len);
    if (q <= A) return { x: 0, u: U - q, nx: 1, nu: 0 };
    q -= A; if (q <= Q) { const g = Math.PI + q / R; return { x: R + R * Math.cos(g), u: R + R * Math.sin(g), nx: -Math.cos(g), nu: -Math.sin(g) }; }
    q -= Q; if (q <= B) return { x: R + q, u: 0, nx: 0, nu: 1 };
    q -= B; if (q <= Q) { const g = 1.5 * Math.PI + q / R; return { x: L - R + R * Math.cos(g), u: R + R * Math.sin(g), nx: -Math.cos(g), nu: -Math.sin(g) }; }
    q -= Q; return { x: L, u: R + q, nx: -1, nu: 0 };
  };
  return { at, len, A, Q, B };
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π（0＝開いた・π＝閉じた）。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function ncaseMesh(input = {}, theta = Math.PI) {
  const fr = ncaseFrame(input, theta), { p, C } = fr, mb = new MeshBuilder();
  const L = p.L, R = p.R, S = p.total, to = p.tOuter, ti = p.tInner, tg = p.tGusset;
  const mapO = (x, s, w) => { const q = C.at(s); return [q.y - q.ny * w, x, q.z - q.nz * w]; };   /* w＞0 で内へ */
  const dense = [[0, R + 1, 0.7], [L - R - 1, L, 0.7]];
  const cols = columns(0, L, 4, dense);

  /* 表革：うしろの板・背・前の板を一続きに（口の側の角 R20）。背のあたりは細かく分けたいので 3 枚に分けて張る */
  const s1 = p.flat, s2 = p.flat + p.spineLen;
  const outLo = x => roundRange(x, 0, L, 0, S, R)[0], outHi = x => roundRange(x, 0, L, 0, S, R)[1];
  slab(mb, { cols, lo: outLo, hi: () => s1, rows: 30, t: to, w0: 0, map: mapO, mat: 'outer', edgeMat: 'edge:outer' });
  slab(mb, { cols: columns(0, L, 4), lo: () => s1, hi: () => s2, rows: 24, t: to, w0: 0, map: mapO, mat: 'outer', edgeMat: 'edge:outer' });
  slab(mb, { cols, lo: () => s2, hi: outHi, rows: 30, t: to, w0: 0, map: mapO, mat: 'outer', edgeMat: 'edge:outer' });

  /* 内装：表革の内に一続きで貼る（端から innerInset 内・型紙は 5 mm） */
  const e = p.innerInset, inLo = x => roundRange(x, e, L - e, e, S - e, R - e)[0], inHi = x => roundRange(x, e, L - e, e, S - e, R - e)[1];
  const icols = columns(e, L - e, 4, [[e, R + 1, 0.7], [L - R - 1, L - e, 0.7]]);
  slab(mb, { cols: icols, lo: inLo, hi: () => s1, rows: 30, t: ti, w0: to, map: mapO, mat: 'inner', edgeMat: 'edge:inner' });
  slab(mb, { cols: columns(e, L - e, 4), lo: () => s1, hi: () => s2, rows: 24, t: ti, w0: to, map: mapO, mat: 'inner', edgeMat: 'edge:inner' });
  slab(mb, { cols: icols, lo: () => s2, hi: inHi, rows: 30, t: ti, w0: to, map: mapO, mat: 'inner', edgeMat: 'edge:inner' });

  /* マチとファスナー：板ごとに 3 辺へ立つ帯（高さ＝閉じた厚みの半分）。縁にファスナーの歯 */
  const rim = rimPath(p), rc = columns(0, rim.len, 3, [[rim.A, rim.A + rim.Q, 0.8], [rim.A + rim.Q + rim.B, rim.A + 2 * rim.Q + rim.B, 0.8]]);
  const hTop = p.T / 2 - 0.15, inset = 0.4;
  for (const sOf of [u => u, u => S - u]) {   /* うしろの板・前の板 */
    const mapG = (q, h, w) => { const P = rim.at(q); return mapO(P.x + P.nx * w, sOf(P.u + P.nu * w), h); };
    slab(mb, { cols: rc, lo: () => to * 0.4, hi: () => hTop - p.teeth * 0.5, rows: 6, t: tg, w0: inset, map: mapG, mat: 'gusset', edgeMat: 'edge:gusset' });
    slab(mb, { cols: rc, lo: () => hTop - p.teeth, hi: () => hTop, rows: 2, t: tg + 2.4, w0: inset - 1.2, map: mapG, mat: 'metal', edgeMat: 'metal', round: 0.5 });
    /* 縫い目：板のまわり（端から 4 mm・角は R16） */
    const ins = p.stitchInset, U = p.flat;
    const pts = filletPath([[ins, U], [ins, ins], [L - ins, ins], [L - ins, U]], R - ins).map(([x, u]) => [x, sOf(u)]);
    stitches(mb, { pts, pitch: p.stitchPitch, map: mapO, w: 0, outSign: -1 });
  }

  /* 引き手：前の板の口の上の角の近く、ファスナーの縁から外へ下げる小さな板 */
  {
    const q0 = rim.A + rim.Q + 6, mapG = (q, h, w) => { const Pq = rim.at(q); return mapO(Pq.x + Pq.nx * w, S - (Pq.u + Pq.nu * w), h); };
    slab(mb, { cols: columns(q0 - 2.5, q0 + 2.5, 0.5), lo: () => hTop - 3, hi: () => hTop + 0.6, rows: 3, t: 1.2, w0: inset - 2.4, map: mapG, mat: 'metal', edgeMat: 'metal', round: 0.6 });
  }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread' && g.mat !== 'metal') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), width: +(mx[0] - mn[0]).toFixed(1), length: +(mx[1] - mn[1]).toFixed(1), spineDeg: +(fr.a * 180 / Math.PI).toFixed(1) } };
}

/* ---------- 寸法欄（財布の工房の画面にそのまま並べる・2026-12-18） ---------- */
/** 寸法欄の一覧：[{ key, label, min, max, step, note }]。よく変えるものから */
export function ncaseSizeFields() {
  const f = (key, label, step, note) => ({ key, label, min: NCASE_SIZE[key][0], max: NCASE_SIZE[key][1], step, note });
  return [
    f('W', '板の幅', 0.5, '背から口まで（型紙 100 mm）'),
    f('L', '板の長さ', 0.5, '上から下まで（型紙 148 mm）'),
    f('R', '角の丸み', 0.5, '口の側の角（型紙 R20）'),
    f('gusset', 'マチの幅', 0.5, 'ファスナーの両わきの帯・閉じた時の前後の内の面のあいだ（型紙 15 mm）'),
    f('spineR', '背の丸み', 0.5, '背の曲がりの外の面の半径（閉じた厚みの半分まで）'),
    f('stitchInset', '縫いの位置', 0.5, '表革の端から縫い線まで（型紙 4 mm）'),
    f('stitchPitch', '菱目の間隔', 0.05, '既定 3.95 mm（穴は半分の工具）'),
    f('innerInset', '内装の控え', 0.5, '表革の端から内装の端まで（型紙 5 mm）'),
    f('tOuter', '表革の厚み', 0.1, 'mm'),
    f('tInner', '内装の厚み', 0.1, 'mm（既定 1.5）'),
    f('tGusset', 'マチの厚み', 0.1, 'mm'),
  ];
}

/* ---------- 型紙（2026-12-18） ----------
 * 座標（組んだ位置・表革を内側から見た向き）：X＝断面の向き（うしろの板の口 0 → 背 → 前の板の口 total）、Y＝長さ（上 0 → 下 L）。mm。
 * 手本：「N-case2本体（ラウンドジップ用）」2024-09-18（板 100 × 148・R20・縫いは端から 4 mm・Φ3 × 4・外中央 50 × 55・内中央 50 × 100・マチ 15）と
 *       「N-case2用パーツ」2024-09-20（90 × 138・R15・Φ5 × 2・長い穴 10 × 120）。
 * 縫い：板ごとに 3 辺（背の曲がりの始まり → 上 → 口 → 下 → 背の曲がりの始まり）を 1 本。穴は一度だけ並べ、表革（と、縫い線まで届く内装）と、まっすぐに伸ばしたマチの帯へ同じ数を配る。 */
const ncaR1 = v => Math.round(v * 10) / 10;
/** 直線と円弧（中心・終点）の列から N's CAD のパス（円弧は短いほうへ回る・90° ごとにベジェ）。wallet_pattern.js の nppPath と同じ考え */
function ncaPath(cmds, closed = true) {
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
const ncaCircle = (cx, cy, r) => ncaPath([['M', cx + r, cy], ['A', cx, cy, cx, cy + r], ['A', cx, cy, cx - r, cy], ['A', cx, cy, cx, cy - r], ['A', cx, cy, cx + r, cy]]);
/** 角の丸い四角（x0, y0 から w × h・角 r） */
function ncaRect(x0, y0, w, h, r) {
  const a = x0, b = y0, c = x0 + w, e = y0 + h; r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r < 1e-6) return ncaPath([['M', a, b], ['L', c, b], ['L', c, e], ['L', a, e], ['L', a, b]]);
  return ncaPath([['M', a + r, b], ['L', c - r, b], ['A', c - r, b + r, c, b + r], ['L', c, e - r], ['A', c - r, e - r, c - r, e], ['L', a + r, e], ['A', a + r, e - r, a, e - r], ['L', a, b + r], ['A', a + r, b + r, a + r, b]]);
}
/** 両端が半円の長い穴（縦） */
const ncaSlot = (x0, y0, w, h) => { const r = w / 2, cx = x0 + r; return ncaPath([['M', x0, y0 + r], ['A', cx, y0 + r, cx, y0], ['A', cx, y0 + r, x0 + w, y0 + r], ['L', x0 + w, y0 + h - r], ['A', cx, y0 + h - r, cx, y0 + h], ['A', cx, y0 + h - r, x0, y0 + h - r], ['L', x0, y0 + r]]); };
const ncaFlat = (shape, tol = 0.05) => { const q = flattenShape(shape, tol); return q.length > 1 && Math.hypot(q[0].x - q.at(-1).x, q[0].y - q.at(-1).y) < 1e-9 ? q.slice(0, -1) : q; };
const ncaMove = (s, dx, dy) => ({ ...s, nodes: s.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy, inX: n.inX + dx, inY: n.inY + dy, outX: n.outX + dx, outY: n.outY + dy })) });
/** 点から閉じた折れ線のふちまでの近さ */
function ncaEdgeDist(q, ol) {
  let m = Infinity;
  for (let i = 0; i < ol.length; i++) { const a = ol[i], b = ol[(i + 1) % ol.length], vx = b.x - a.x, vy = b.y - a.y, t = ncClamp(((q.x - a.x) * vx + (q.y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1); m = Math.min(m, Math.hypot(q.x - a.x - t * vx, q.y - a.y - t * vy)); }
  return m;
}
/** 板の縫い線（組んだ位置）。back：うしろの板（X＝口からの距離）、そうでなければ前の板（X＝total − 口からの距離） */
function ncaSeam(p, back) {
  const L = p.L, ins = p.stitchInset, U = p.flat, r = p.R - ins, X = u => back ? u : p.total - u;
  const c = r > 0.3
    ? [['M', X(U), ins], ['L', X(ins + r), ins], ['A', X(ins + r), ins + r, X(ins), ins + r], ['L', X(ins), L - ins - r], ['A', X(ins + r), L - ins - r, X(ins + r), L - ins], ['L', X(U), L - ins]]
    : [['M', X(U), ins], ['L', X(ins), ins], ['L', X(ins), L - ins], ['L', X(U), L - ins]];
  return ncaPath(c, false);
}

/** 型紙の計画：部品（組んだ位置の輪郭・穴・折り）と縫い線。返り値 { p, parts, seams, notes, rows, sizes } */
export function ncasePatternPlan(input = {}) {
  const p = ncaseParams(input), L = p.L, R = p.R, S = p.total, U = p.flat, W = p.W, ins = p.stitchInset, e = p.innerInset;
  const sMid = U + p.spineLen / 2, q = Math.PI * p.spineR / 4, foldX = [U + q, U + p.spineLen - q];   /* 背の 2 つの曲がりの真ん中で折る（それぞれ 90°） */
  const foldsIn = (x0, x1, y0, y1) => foldX.filter(x => x > x0 + 0.5 && x < x1 - 0.5).map(x => ({ x1: x, y1: y0, x2: x, y2: y1, deg: 90 }));
  /* 金具の穴（うしろの板）：Φ3 × 4 は板の端から holeInset。内装の Φ5 × 2 と長い穴は背の側の端（X＝W）から */
  const h3 = () => [[p.holeInset, p.holeInset], [W - p.holeInset, p.holeInset], [p.holeInset, L - p.holeInset], [W - p.holeInset, L - p.holeInset]].map(([x, y]) => ncaCircle(x, y, p.holeD / 2));
  const ring = () => [L / 2 - p.ringHoleGap / 2, L / 2 + p.ringHoleGap / 2].map(y => ncaCircle(W - p.ringHoleFromSpine, y, p.ringHoleD / 2));
  const slot = () => ncaSlot(W - p.slotFromSpine - p.slotW, (L - p.slotL) / 2, p.slotW, p.slotL);
  const seams = [{ key: 'rimB', name: 'うしろの板', shape: ncaSeam(p, true), parts: ['outer', 'inner', 'gusset'] }, { key: 'rimF', name: '前の板', shape: ncaSeam(p, false), parts: ['outer', 'inner', 'gusset'] }];
  const seamLen = arcLength(seams[0].shape), GL = seamLen + 2 * p.gussetEnd;
  const parts = [
    { id: 'outer', name: '表革（うしろ・背・前）', t: p.tOuter, order: 1, outline: ncaRect(0, 0, S, L, R), cuts: h3(), folds: foldsIn(0, S, 0, L) },
    { id: 'inner', name: '内装', t: p.tInner, order: 3, outline: ncaRect(e, e, S - 2 * e, L - 2 * e, R - e), cuts: [...h3(), ...ring(), slot()], folds: foldsIn(e, S - e, e, L - e) },
    { id: 'outerCenter', name: '外中央パーツ', t: p.tOuter, order: 2, outline: ncaRect(sMid - p.outerCenterW / 2, (L - p.outerCenterL) / 2, p.outerCenterW, p.outerCenterL, 0), cuts: [], folds: foldsIn(sMid - p.outerCenterW / 2, sMid + p.outerCenterW / 2, (L - p.outerCenterL) / 2, (L + p.outerCenterL) / 2) },
    { id: 'innerCenter', name: '内中央パーツ', t: p.tInner, order: 4, outline: ncaRect(sMid - p.innerCenterW / 2, (L - p.innerCenterL) / 2, p.innerCenterW, p.innerCenterL, 0), cuts: [], folds: foldsIn(sMid - p.innerCenterW / 2, sMid + p.innerCenterW / 2, (L - p.innerCenterL) / 2, (L + p.innerCenterL) / 2) },
    /* マチ：板の縫い線をまっすぐに伸ばした帯（2 枚裁つ）。Y＝0 の辺を板に縫い、反対の辺にファスナー。穴は縫い線の長さ s の所（端から gussetEnd） */
    { id: 'gusset', name: 'マチ（帯・2 枚）', t: p.tGusset, order: 2, outline: ncaRect(0, 0, GL, p.gusset, 0), cuts: [], folds: [], straight: { x0: p.gussetEnd, y: ins } },
  ];
  /* マチの目印：縫い線の角の丸みの始まりと終わり（板の角に合わせる） */
  const A = U - R, Q = Math.PI / 2 * Math.max(0, R - ins), B = L - 2 * R;
  parts.find(t => t.id === 'gusset').ticks = (R - ins > 0.3 ? [A, A + Q, A + Q + B, A + 2 * Q + B] : [U - ins, U - ins + L - 2 * ins]).map(s => [p.gussetEnd + s, 0, p.gussetEnd + s, 2.5]);
  const notes = [
    `組み方：表革 1 枚（うしろの板・背・前の板・全長 ${ncaR1(S)} mm）。背は 2 つの折り線（各 90°・丸み ${ncaR1(p.spineR)} mm）で曲げ、閉じた厚みは ${ncaR1(p.T)} mm`,
    `縫い：板ごとに 3 辺を端から ${ins} mm（角 R${ncaR1(Math.max(0, R - ins))}・長さ ${ncaR1(seamLen)} mm）。マチの帯（幅 ${p.gusset}・長さ ${ncaR1(GL)} mm・2 枚）の片方の辺を同じ穴の数で縫い、反対の辺にファスナー`,
    `内装：表革の端から ${e} mm 内（角 R${ncaR1(Math.max(0, R - e))}）。${e < ins - 0.5 ? '板の縫いに一緒に縫い込む' : '縫い線より内なので貼るだけ'}。金具の穴：Φ${p.holeD} × 4（うしろの板の端から ${p.holeInset} mm）・内装の Φ${p.ringHoleD} × 2（背の側の端から ${p.ringHoleFromSpine}・${p.ringHoleGap} mm おき）・長い穴 ${p.slotW} × ${p.slotL}`,
    `外中央 ${p.outerCenterW} × ${p.outerCenterL}・内中央 ${p.innerCenterW} × ${p.innerCenterL}：背の真ん中に置く（立体には無い）`,
  ];
  return { p, parts, seams, notes, rows: [['outer'], ['inner'], ['gusset'], ['outerCenter', 'innerCenter']], sizes: { total: S, L, seamLen, gussetL: GL } };
}

/** N-case2 の型紙の文書（N's CAD の新しいタブに入れるもの）。返り値：{ doc, summary, notes, holes, seams } */
export function buildNcasePatternDoc(input = {}, { tools = defaultTools(), gap = 10 } = {}) {
  const plan = ncasePatternPlan(input), { p } = plan, doc = newDoc(); doc.tools = tools;
  const dia = tools.filter(t => t.kind === 'diamond' && Math.abs(t.pitch - p.stitchPitch) < 0.03);
  const tool = dia.find(t => /half/.test(t.id)) || dia[0] || tools.find(t => t.kind === 'diamond') || tools[0];   /* 菱目の既定はピッチ 3.95・穴は半分の工具 */
  let sn = 1, pn = 1, hn = 1; const sid = () => 's' + sn++;
  /* 縫い線ごとに穴を一度だけ並べる（s＝縫い線の始めからの長さ）。線は 0.5 mm おきの点にして、部品の中の所だけ使う */
  const seamHoles = plan.seams.map(sm => { const pts = ncaFlat(sm.shape, 0.05), dense = []; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5)); for (let k = 0; k < n; k++) dense.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); } dense.push(pts.at(-1)); return { sm, holes: holesAlong(sm.shape, p.stitchPitch, 0), dense, len: arcLength(sm.shape) }; });
  const addLine = (ptsDoc, holes) => {   /* holes：[{ x, y }]（図面の座標） */
    const sh = { id: sid(), layer: 'guide', type: 'polyline', closed: false, points: ptsDoc }; doc.shapes.push(sh);
    const Ls = arcLength(sh), path = { id: 'p' + pn++, shapeIds: [sh.id], reversed: false, closed: false, segments: [{ from: 0, to: Ls, toolId: tool.id, pitch: p.stitchPitch, mode: 'variable' }], mark: 'tool' }; doc.paths.push(path);
    const cum = [0]; for (let i = 1; i < ptsDoc.length; i++) cum.push(cum[i - 1] + Math.hypot(ptsDoc[i].x - ptsDoc[i - 1].x, ptsDoc[i].y - ptsDoc[i - 1].y));
    for (const h of holes) {   /* 線の上の位置 s と向き：いちばん近い区間に落とす（projectOnPath は長い折れ線だと遅い） */
      let best = { d: Infinity, s: 0, ang: 0 };
      for (let i = 1; i < ptsDoc.length; i++) { const a = ptsDoc[i - 1], b = ptsDoc[i], vx = b.x - a.x, vy = b.y - a.y, n2 = vx * vx + vy * vy; if (!(n2 > 0)) continue; const t = ncClamp(((h.x - a.x) * vx + (h.y - a.y) * vy) / n2, 0, 1), d = Math.hypot(h.x - a.x - t * vx, h.y - a.y - t * vy); if (d < best.d) best = { d, s: cum[i - 1] + t * Math.sqrt(n2), ang: Math.atan2(vy, vx) * 180 / Math.PI }; }
      doc.holes.push({ id: 'h' + hn++, pathId: path.id, s: ncClamp(best.s, 0, Ls), x: h.x, y: h.y, angleDeg: best.ang + (tool.angleDeg || 0), toolId: tool.id, mark: 'tool' });
    }
    return holes.length;
  };
  let y = 14; const summary = [], seamCount = {};
  for (const row of plan.rows) {
    let x = 0, rowH = 0;
    for (const id of row) {
      const pt = plan.parts.find(t => t.id === id), ol = ncaFlat(pt.outline), bx0 = Math.min(...ol.map(t => t.x)), by0 = Math.min(...ol.map(t => t.y)), bw = Math.max(...ol.map(t => t.x)) - bx0, bh = Math.max(...ol.map(t => t.y)) - by0;
      const dx = x - bx0, dy = y - by0, mv = (px, py) => ({ x: px + dx, y: py + dy });
      const outline = { id: sid(), layer: 'pattern', ...ncaMove(pt.outline, dx, dy) }; doc.shapes.push(outline);
      const cuts = pt.cuts.map(c => { const s = { id: sid(), layer: 'pattern', ...ncaMove(c, dx, dy) }; doc.shapes.push(s); return s.id; });
      doc.parts.push({ id: pt.id, name: pt.name, thickness: pt.t, shapeIds: [outline.id, ...cuts], color: null, order: pt.order, role: 'ncase-' + pt.id });
      doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: x + 3, y: y + (pt.straight ? bh - 3 : Math.min(bh - 2, 7)), text: `${pt.name} ${ncaR1(bw)}×${ncaR1(bh)}`, sizeMm: bh < 30 ? 2.5 : 3, angleDeg: 0 });
      for (const f of pt.folds) { const a = mv(f.x1, f.y1), b = mv(f.x2, f.y2); doc.shapes.push({ id: sid(), layer: 'pattern', type: 'fold', x1: a.x, y1: a.y, x2: b.x, y2: b.y, angleDeg: f.deg, partId: pt.id, inner: true }); }
      for (const [x1, y1, x2, y2] of pt.ticks || []) { const a = mv(x1, y1), b = mv(x2, y2); doc.shapes.push({ id: sid(), layer: 'guide', type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }); }
      let holeN = 0;
      for (const { sm, holes, dense, len } of seamHoles) {
        if (!sm.parts.includes(pt.id)) continue;
        if (pt.straight) {   /* マチ：まっすぐに伸ばした縫い線（2 枚とも同じなので、うしろの板の縫いだけ写す） */
          if (sm.key !== 'rimB') continue;
          const { x0, y: yy } = pt.straight, n = addLine([mv(x0, yy), mv(x0 + len, yy)], holes.map(h => mv(x0 + h.s, yy)));
          holeN += n; seamCount['gusset'] = n; continue;
        }
        const ok = t => pointInPolygon(t, ol) && ncaEdgeDist(t, ol) >= Math.min(1, p.stitchInset / 2);   /* 部品のふちから 1 mm（縫いが端に近い時はその半分）より内の所だけ縫う */
        const runs = []; let run = null; for (const t of dense) { if (ok(t)) { if (!run) runs.push(run = []); run.push(t); } else run = null; }
        const used = new Set();
        for (const r of runs) {
          if (r.length < 2) continue;
          const hs = holes.filter(h => !used.has(h) && ok(h) && r.some(t => Math.hypot(t.x - h.x, t.y - h.y) < 0.6)); hs.forEach(h => used.add(h));
          if (!hs.length) continue;
          const n = addLine(r.map(t => mv(t.x, t.y)), hs.map(h => mv(h.x, h.y))); holeN += n; seamCount[pt.id + ':' + sm.key] = (seamCount[pt.id + ':' + sm.key] || 0) + n;
        }
      }
      summary.push({ id: pt.id, name: pt.name, w: ncaR1(bw), h: ncaR1(bh), t: pt.t, holes: holeN });
      x += bw + gap; rowH = Math.max(rowH, bh);
    }
    y += rowH + gap + 4;
  }
  const head = `N-case2（ラウンドジップ・Micro5）の型紙：板 ${p.W} × ${p.L} mm・角 R${p.R}・マチ ${p.gusset} mm・表革の全長 ${ncaR1(p.total)} mm・菱目 ${p.stitchPitch} mm・縁から ${p.stitchInset} mm`;
  doc.shapes.push({ id: sid(), layer: 'guide', type: 'text', x: 0, y: 5, text: head, sizeMm: 3.5, angleDeg: 0 });
  doc.walletStudio = { tpl: 'ncase', params: p };
  return { doc, summary, notes: plan.notes, holes: doc.holes.length, seams: seamCount };
}
