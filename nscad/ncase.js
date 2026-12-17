// N-case2（ラウンドジップの手帳ケース・Micro5）の立体（計算だけ・DOM なし）。色えらび（color_view.js）用。
// 手本は事業主の型紙「N-case2本体（ラウンドジップ用）」（2024-09-18）：表の板 100 × 148・角 R20・縫いは端から 4 mm（R16）。マチ（ファスナーの両わき）は 15 mm。
// 作り（型紙の寸法から手で組んだ簡単な形・2026-12-17）：
//   ・表革 1 枚：うしろの板 → 背 → 前の板 が一続き。板は幅 100（背から口まで）× 長さ 148、口の側の角 R20。背は閉じた厚みの分だけ平らに立つ
//   ・マチ：板ごとに 3 辺（上・口・下）へ立つ帯。閉じると前後の帯が真ん中で出会い、その縁にファスナーの歯（metal）が並ぶ
//   ・内装 1 枚：表革の内側に一続きで貼る（1.5 mm・事業主決定）
// 開け閉め theta：0＝開いた所（前の板を背で倒して机に広げる）〜 π＝閉じた所。背の 2 つの曲がりが半分ずつ回る（革の長さは変えない）。
// 座標：立体は [y, x, z]。y＝断面の向き（うしろの板の口が +y、背が y＝0 の側）、x＝長さ（0〜148）、z＝厚み（机の上が +z）。単位 mm。
// 材料の名前：outer（表革）・gusset（マチ）・inner（内装）・metal（ファスナー）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, roundRange, slab, stitches, filletPath } from './wallet_bifold.js';

const ncClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function ncaseDefaults() {
  return {
    W: 100, L: 148, R: 20,          /* 表の板：幅 100（背〜口）× 長さ 148・口の側の角 R20（型紙） */
    gusset: 15,                     /* マチ（ファスナーの両わき）の幅 15（型紙）＝前後の表革の内の面のあいだ */
    spineR: 5,                      /* 背の曲がりの丸み（外の面） */
    tOuter: 1.8, tInner: 1.5, tGusset: 1.0,   /* 内装は 1.5 mm（2026-12-16 事業主決定） */
    stitchInset: 4, stitchPitch: 3.95,
    teeth: 2.2,                     /* ファスナーの歯の高さ（帯の縁から） */
  };
}
export function ncaseParams(input = {}) {
  const p = { ...ncaseDefaults(), ...input };
  for (const k of ['tOuter', 'tInner', 'tGusset']) p[k] = ncClamp(Number(p[k]) || ncaseDefaults()[k], 0.3, 4);
  p.T = p.gusset + 2 * p.tOuter;                     /* 閉じた厚み（外の面〜外の面） */
  p.spineS = Math.max(0.5, p.T - 2 * p.spineR);      /* 閉じた時の背の平らな所 */
  p.spineLen = Math.PI * p.spineR + p.spineS;        /* 背の革の長さ（開け閉めで変えない） */
  p.flat = p.W - p.spineR;                           /* 板の平らな所（口〜背の曲がりの始まり） */
  p.total = 2 * p.flat + p.spineLen;                 /* 表革の全長（断面の向き） */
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

  /* 内装：表革の内に一続きで貼る（端から 1.5 mm 内） */
  const e = 1.5, inLo = x => roundRange(x, e, L - e, e, S - e, R - e)[0], inHi = x => roundRange(x, e, L - e, e, S - e, R - e)[1];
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
