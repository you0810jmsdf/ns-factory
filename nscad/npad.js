// N-Pad（Micro5 のシステム手帳）の立体（計算だけ・DOM なし）。手本は事業主の型紙「Micro5 N-Pad W」（2026-08-29・シミュレーション用の図）。
// 作り（外側から見て、フラップの先から）：フラップ 67・裏表紙 82・背 40・表表紙 78 が 1 本の表革。高さ 125・角 R17.5（表表紙の小口とフラップの先）。
//   ・表紙 2 枚の外にパッチ（ひし形の格子の縫い）、内に内装。背の内側にリング（Micro5：5 本・19 mm おき）、背の外の上下に D カン。
//   ・フラップは裏表紙の小口から小口を回って表表紙にかぶさる。ホックはフラップの先から 15 mm、表表紙の小口から 11 mm（上下 20・105 mm）
//   ・ペン差し（H の形の帯）は、フラップの付け根の外側（penHolder:'out'）か、内側（'in'）。帯の真ん中の輪にペンを差す
// 閉じた形：背は中身のすき間 g をちょうど包む U の字（角の丸み rSpine）。フラップは、フラップのホックが表表紙のホックに重なる長さで小口を回る U の字（角の丸み rFlap）。
// 座標：x＝開いた見開きの左右（表表紙の小口が 0）、y＝高さ（下 0 → 上）、z＝厚み（机の上が +z）。単位 mm。裏表紙は机に置いたまま動かさない。
// 材料の名前：outer（表革）・patch（パッチ）・inner（内装）・strap（ペン差し）・paper（リフィル）・metal（金具）・pen／penGrip（ペン）・dim（寸法の印）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, filletPath, roundRange, slab, stitches } from './wallet_bifold.js';

const npClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function npadDefaults() {
  return {
    height: 125, frontW: 78, backW: 82, spineW: 40, flapLen: 67,   /* 型紙のフラップの部品 84.5 ＝ この長さ ＋ 角の丸み 17.5（裏表紙の小口に丸みの分だけ重ねて縫う） */ corner: 17.5,
    tOut: 1.5, tPatch: 0.8, tIn: 1.5, tStrap: 1.2,   /* 内装は全作品 1.5 mm（事業主 2026-12-16 決定A）。表革・パッチ・ペン差しは推定 */
    ringIn: 20, ringOut: 23, rings: 5, ringPitch: 19, refillW: 62, refillH: 105, refillT: 14,   /* リング 20 mm は手本の作品の記録。外径 23 は推定 */
    snapFromTip: 15, studFromEdge: 11, snapV: [20, 105],
    penHolder: 'out', bandH: 52.2, barH: 97.3, barW: 5,   /* ペン差し：型紙の H（65 × 97.3・真ん中の帯 52.2・縫い付ける棒の幅 5）。両端は重ねて裏表紙の小口の縫いに縫い込む（2026-12-17） */
    penL: 150, penD: 12.7, gripD: 11.2, gripL: 39, clipL: 45, penTip: 0,   /* ペン：3 色ボールペンの大きさ（全長 150・太さ 12.7・持つ所 11.2 が先から 39 mm）。penTip＝ペン先の高さ（0＝本体の下の端にそろえる） */
    stitchInset: 2, stitchPitch: 4, gridPitch: 30, dims: true,
  };
}
export const NPAD_SIZE = { height: [100, 160], frontW: [60, 120], backW: [60, 124], spineW: [20, 80], flapLen: [40, 120], ringIn: [8, 30], refillW: [40, 110], penL: [80, 180], penD: [6, 18] };

/** 寸法と厚み（input で上書きできる）。帯の位置（s：表表紙の小口から表革に沿った長さ）も返す */
export function npadParams(input = {}) {
  const p = { ...npadDefaults(), ...input };
  for (const [k, [lo, hi]] of Object.entries(NPAD_SIZE)) p[k] = npClamp(Number(p[k]) || lo, lo, hi);
  if (!['out', 'in', 'none'].includes(p.penHolder)) p.penHolder = 'out';
  p.ringOut = Math.max(p.ringOut, p.ringIn + 1);
  p.s = { front: 0, spine0: p.frontW, back0: p.frontW + p.spineW, fore: p.frontW + p.spineW + p.backW };
  p.s.end = p.s.fore + p.flapLen;
  /* 背：表革の内側の面どうしのすき間 g（リングの外径＋内装 2 枚＋ゆとり 0.5 × 2）を U の字で包む */
  p.gap = p.ringOut + 2 * (p.tIn + 0.5);
  p.rSpine = npClamp((p.spineW - p.gap) / (Math.PI - 2), 1, p.gap / 2);
  p.closedThickness = +(p.gap + 2 * (p.tOut + p.tPatch)).toFixed(1);
  /* フラップ：内側の面が表表紙のパッチの上を通る。ホック（先から snapFromTip）が表表紙のホック（小口から studFromEdge）に重なる長さで小口を回る */
  p.flapGap = p.gap + p.tOut + p.tPatch + 0.3;
  p.flapWrap = p.flapLen - p.snapFromTip - (p.backW - p.frontW) - p.studFromEdge;
  p.rFlap = npClamp((p.flapWrap - p.flapGap) / (Math.PI - 2), 1, p.flapGap / 2);
  p.penR = p.penD / 2;
  p.protrude = +Math.max(0, p.penTip + p.penL - p.height).toFixed(1);
  return p;
}
/** 革を選べるパーツ（行の順） */
export function npadParts(input = {}) {
  const p = npadParams(input), parts = [
    { key: 'outer', name: '表革（表紙・背・フラップ）', thick: 'tOut' },
    { key: 'patch', name: 'パッチ（表紙の外）', thick: 'tPatch' },
    { key: 'inner', name: '内装', thick: 'tIn' },
  ];
  if (p.penHolder !== 'none') parts.push({ key: 'strap', name: 'ペン差し', thick: 'tStrap' });
  return parts;
}

/* ---------- 折り：背とフラップの U の字 ---------- */
function npChain(start, sg, segs) {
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
const npHinge = (L, phi, r) => { const arc = Math.min(r * phi / 2, L / 2); return [{ len: arc, r }, { len: Math.max(0, L - 2 * arc) }, { len: arc, r }]; };
/** 開き具合 theta（0＝平らに開く・π＝閉じる）。前の 6 割で背を閉じ、残りでフラップを小口に回す */
export function npadFrame(p, theta) {
  const t = npClamp(theta / Math.PI, 0, 1), spine = Math.PI * npClamp(t / 0.6, 0, 1), flap = Math.PI * npClamp((t - 0.6) / 0.4, 0, 1), S = p.s;
  const left = npChain({ x: S.back0, z: 0, a: Math.PI }, -1, [...npHinge(p.spineW, spine, p.rSpine), { len: p.frontW + 50 }]);
  const right = npChain({ x: S.fore, z: 0, a: 0 }, 1, [...npHinge(p.flapWrap, flap, p.rFlap), { len: p.flapLen + 50 }]);
  const at = s => s >= S.fore ? right(s - S.fore) : s <= S.back0 ? left(S.back0 - s) : { x: s, z: 0, nx: 0, nz: 1 };
  const map = (s, v, w) => { const q = at(s); return [q.x + q.nx * w, v, q.z + q.nz * w]; };
  return { at, map, spine, flap };
}

/* ---------- 小さな立体（円柱・回転体・輪・箱） ---------- */
const npV = (p, n, u = [0, 0]) => ({ p, n, u });
const npAdd3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], npMul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const npNrm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** y 軸に平行な回転体。prof＝[[y, 半径], …]（下から）。c＝軸の (x, z) */
function npLathe(mb, mat, c, prof, seg = 32) {
  for (let i = 0; i < prof.length - 1; i++) {
    const [y0, r0] = prof[i], [y1, r1] = prof[i + 1], slope = (r0 - r1) / ((y1 - y0) || 1e-6);
    for (let k = 0; k < seg; k++) {
      const a0 = 2 * Math.PI * k / seg, a1 = 2 * Math.PI * (k + 1) / seg;
      const P = (a, y, r) => [c[0] + r * Math.cos(a), y, c[1] + r * Math.sin(a)], N = a => npNrm3([Math.cos(a), slope, Math.sin(a)]);
      mb.quad(mat, npV(P(a0, y0, r0), N(a0)), npV(P(a0, y1, r1), N(a0)), npV(P(a1, y1, r1), N(a1)), npV(P(a1, y0, r0), N(a1)));
    }
  }
}
/** 円柱（軸 ax の向き・中心 c・半径 r・長さ h）。ホックの頭に使う */
function npDisc(mb, mat, c, ax, r, h, seg = 28) {
  ax = npNrm3(ax); const t = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = npNrm3([ax[1] * t[2] - ax[2] * t[1], ax[2] * t[0] - ax[0] * t[2], ax[0] * t[1] - ax[1] * t[0]]), e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
  const top = npAdd3(c, npMul3(ax, h)), ring = (o, a) => npAdd3(o, npAdd3(npMul3(e1, r * Math.cos(a)), npMul3(e2, r * Math.sin(a))));
  for (let k = 0; k < seg; k++) {
    const a0 = 2 * Math.PI * k / seg, a1 = 2 * Math.PI * (k + 1) / seg, n0 = npAdd3(npMul3(e1, Math.cos(a0)), npMul3(e2, Math.sin(a0))), n1 = npAdd3(npMul3(e1, Math.cos(a1)), npMul3(e2, Math.sin(a1)));
    mb.quad(mat, npV(ring(c, a0), n0), npV(ring(top, a0), npNrm3(npAdd3(n0, npMul3(ax, 0.6)))), npV(ring(top, a1), npNrm3(npAdd3(n1, npMul3(ax, 0.6)))), npV(ring(c, a1), n1));
    mb.tri(mat, npV(top, ax), npV(ring(top, a1), npNrm3(npAdd3(ax, npMul3(n1, 0.25)))), npV(ring(top, a0), npNrm3(npAdd3(ax, npMul3(n0, 0.25)))));
  }
}
/** 輪（中心 c・面を張る向き e1・e2・中心線の半径 R・太さの半径 r）。from〜to は e1 から測った角度（半分の輪＝D カン） */
function npTorus(mb, mat, c, e1, e2, R, r, from = 0, to = 2 * Math.PI, seg = 40, tube = 10) {
  const ax = npNrm3([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
  const P = (a, b) => { const d = npAdd3(npMul3(e1, Math.cos(a)), npMul3(e2, Math.sin(a))), n = npAdd3(npMul3(d, Math.cos(b)), npMul3(ax, Math.sin(b))); return npV(npAdd3(c, npAdd3(npMul3(d, R), npMul3(n, r))), n); };
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a0 = from + (to - from) * i / seg, a1 = from + (to - from) * (i + 1) / seg, b0 = 2 * Math.PI * j / tube, b1 = 2 * Math.PI * (j + 1) / tube;
    mb.quad(mat, P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1));
  }
}
/** 箱（中心 c・各辺の向き ex・ey・ez と半分の長さ） */
function npBox(mb, mat, c, ex, ey, ez, hx, hy, hz) {
  const P = (i, j, k) => npAdd3(c, npAdd3(npMul3(ex, i * hx), npAdd3(npMul3(ey, j * hy), npMul3(ez, k * hz))));
  for (const [n, f] of [[ex, (a, b) => P(1, a, b)], [npMul3(ex, -1), (a, b) => P(-1, b, a)], [ey, (a, b) => P(b, 1, a)], [npMul3(ey, -1), (a, b) => P(a, -1, b)], [ez, (a, b) => P(a, b, 1)], [npMul3(ez, -1), (a, b) => P(b, a, -1)]])
    mb.quad(mat, npV(f(-1, -1), n), npV(f(1, -1), n), npV(f(1, 1), n), npV(f(-1, 1), n));
}

/** ペン差しの帯の長さ（棒と棒の間）：手本の H は 55 mm で、太さ 12.7 のペンを 1 周くるむ。ペンの太さが変われば、周りの長さ（π × 太さ）だけ伸び縮みする（型紙と立体で同じ） */
export const npadPenBand = p => +(55 + Math.PI * (p.penD - 12.7)).toFixed(1);
/* ---------- ペン差しの帯の道（x, z の平面）。面の上の点 A から、ペン（中心 C・帯の中心線の半径 rc）の外側を回って、面の上の点 B へ ---------- */
export function npadStrapPath(A, B, C, rc, far) {
  const tan = P => { const dx = P[0] - C[0], dz = P[1] - C[1], d = Math.hypot(dx, dz), f = Math.atan2(dz, dx), al = Math.acos(npClamp(rc / d, -1, 1)); return [f + al, f - al]; };
  const fa = Math.atan2(far[1] - C[1], far[0] - C[0]), norm = a => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let best = null;
  for (const ta of tan(A)) for (const tb of tan(B)) for (const dir of [1, -1]) {
    const sweep = norm(dir * (tb - ta)), hit = norm(dir * (fa - ta)) <= sweep;
    if (!hit) continue;
    const pa = [C[0] + rc * Math.cos(ta), C[1] + rc * Math.sin(ta)], pb = [C[0] + rc * Math.cos(tb), C[1] + rc * Math.sin(tb)];
    /* 面の点から接点への向きが、円を回る向きとそろうもの（帯がペンの所で折れ返らない） */
    const tdir = [-Math.sin(ta) * dir, Math.cos(ta) * dir], into = [pa[0] - A[0], pa[1] - A[1]];
    if (tdir[0] * into[0] + tdir[1] * into[1] < 0) continue;
    const len = Math.hypot(into[0], into[1]) + rc * sweep + Math.hypot(B[0] - pb[0], B[1] - pb[1]);
    if (!best || len < best.len) best = { ta, sweep, dir, len, pa, pb };
  }
  if (!best) return null;
  const pts = [A]; const n = Math.max(8, Math.ceil(best.sweep * rc / 1.2));
  for (let i = 0; i <= n; i++) { const a = best.ta + best.dir * best.sweep * i / n; pts.push([C[0] + rc * Math.cos(a), C[1] + rc * Math.sin(a)]); }
  pts.push(B);
  return { pts, len: best.len };
}
/** 折れ線（x, z）に沿った写し：a＝道に沿った長さ、b＝高さ、w＝道の左（向きに対して）への距離 */
function npPolyMap(pts) {
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  const map = (a, b, w) => {
    const s = npClamp(a, 0, len); let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), P0 = pts[i - 1], P1 = pts[i];
    const tx = P1[0] - P0[0], tz = P1[1] - P0[1], l = Math.hypot(tx, tz) || 1;
    return [P0[0] + tx * f - tz / l * w, b, P0[1] + tz * f + tx / l * w];
  };
  return { map, len };
}
/** 角の丸い長方形の中だけを通る、斜め 45° の格子の線（パッチの縫い）。戻り値：線ごとの点の列 */
export function npadDiamondLines(a0, a1, b0, b1, r, pitch, inset = 3) {
  const out = [], inside = (a, b) => { const [lo, hi] = roundRange(a, a0 + inset, a1 - inset, b0 + inset, b1 - inset, Math.max(0, r - inset)); return a >= a0 + inset && a <= a1 - inset && b >= lo && b <= hi; };
  const mid = (a0 + a1) / 2, span = (a1 - a0) + (b1 - b0);
  for (const sg of [1, -1]) for (let c = -Math.ceil(span / pitch) * pitch; c <= span; c += pitch) {
    let run = [];
    for (let b = b0; b <= b1 + 1e-9; b += 1) { const a = mid + c + sg * (b - (b0 + b1) / 2); if (inside(a, b)) run.push([a, b]); else { if (run.length > 4) out.push(run); run = []; } }
    if (run.length > 4) out.push(run);
  }
  return out;
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info, marks } */
export function npadMesh(input = {}, theta = 0.9) {
  const p = npadParams(input), F = npadFrame(p, theta), map = F.map, mb = new MeshBuilder();
  const H = p.height, S = p.s, cr = p.corner, ins = p.stitchInset, pitch = p.stitchPitch;
  const dense = [[S.spine0 - 1, S.back0 + 1, 0.5], [S.fore - 1, S.fore + p.flapWrap + 1, 0.5], [0, cr + 1, 0.4], [S.end - cr - 1, S.end, 0.4]];

  /* 表革：1 枚（w＝−tOut〜0・0 が内側の面）。角は表表紙の小口とフラップの先だけ丸い */
  slab(mb, { cols: columns(0, S.end, 3, dense), lo: a => roundRange(a, 0, S.end, 0, H, cr)[0], hi: a => roundRange(a, 0, S.end, 0, H, cr)[1], rows: 10, t: p.tOut, w0: -p.tOut, map, mat: 'outer', edgeMat: 'edge:outer' });
  /* フラップの縁の縫い（外側の面）と、背の所で内側に見える上下の縫い */
  const flapLoop = [[S.fore + 1, ins], [S.end - ins, ins], [S.end - ins, H - ins], [S.fore + 1, H - ins]];
  stitches(mb, { pts: filletPath(flapLoop, Math.max(0.5, cr - ins)), pitch, map, w: -p.tOut, outSign: -1 });
  for (const v of [ins, H - ins]) stitches(mb, { pts: [[S.spine0 - 2, v], [S.back0 + 2, v]], pitch, map, w: 0, outSign: 1 });

  /* 表紙 2 枚：外にパッチ（ひし形の格子の縫い）、内に内装 */
  for (const [a0, a1] of [[0, S.spine0], [S.back0, S.fore]]) {
    const rr = a => roundRange(a, a0, a1, 0, H, cr);
    slab(mb, { cols: columns(a0, a1, 3, [[a0, a0 + cr + 1, 0.4], [a1 - cr - 1, a1, 0.4]]), lo: a => rr(a)[0], hi: a => rr(a)[1], rows: 10, t: p.tPatch, w0: -p.tOut - p.tPatch, map, mat: 'patch', edgeMat: 'edge:patch' });
    const wP = -p.tOut - p.tPatch;
    stitches(mb, { pts: filletPath([[(a0 + a1) / 2, ins], [a1 - ins, ins], [a1 - ins, H - ins], [a0 + ins, H - ins], [a0 + ins, ins], [(a0 + a1) / 2 - 0.01, ins]], Math.max(0.5, cr - ins)), pitch, map, w: wP, outSign: -1 });
    for (const run of npadDiamondLines(a0, a1, 0, H, cr, p.gridPitch, ins + 2)) stitches(mb, { pts: run, pitch, map, w: wP, outSign: -1 });
    const ri = a => roundRange(a, a0, a1, 0, H, { bl: a0 === 0 ? cr : 3, tl: a0 === 0 ? cr : 3, br: a0 === 0 ? 3 : cr, tr: a0 === 0 ? 3 : cr });
    slab(mb, { cols: columns(a0, a1, 3, [[a0, a0 + cr + 1, 0.4], [a1 - cr - 1, a1, 0.4]]), lo: a => ri(a)[0], hi: a => ri(a)[1], rows: 10, t: p.tIn, w0: 0, map, mat: 'inner', edgeMat: 'edge:inner' });
    stitches(mb, { pts: filletPath([[(a0 + a1) / 2, ins], [a1 - ins, ins], [a1 - ins, H - ins], [a0 + ins, H - ins], [a0 + ins, ins], [(a0 + a1) / 2 - 0.01, ins]], Math.max(0.5, cr - ins)), pitch, map, w: p.tIn, outSign: 1 });
  }

  /* 背の内側：リングの土台と、リング 5 本。背の外の上下：D カン */
  const sMid = (S.spine0 + S.back0) / 2, qm = F.at(sMid), qm2 = F.at(sMid + 0.5);
  const tng = npNrm3([qm2.x - qm.x, 0, qm2.z - qm.z]), nIn = [qm.nx, 0, qm.nz], Y = [0, 1, 0];
  const baseL = (p.rings - 1) * p.ringPitch + 20;
  slab(mb, { cols: columns(sMid - 7.5, sMid + 7.5, 1.5), lo: () => (H - baseL) / 2, hi: () => (H + baseL) / 2, rows: 6, t: 1.2, w0: p.tIn, map, mat: 'metal', edgeMat: 'metal', round: 0.3 });
  const ringR = (p.ringIn + p.ringOut) / 4, ringT = (p.ringOut - p.ringIn) / 4, ringC = map(sMid, 0, p.tIn + 1.2 + ringR - 0.5);
  for (let k = 0; k < p.rings; k++) npTorus(mb, 'metal', [ringC[0], H / 2 + (k - (p.rings - 1) / 2) * p.ringPitch, ringC[2]], nIn, tng, ringR, ringT);
  const outC = map(sMid, 0, -p.tOut - 0.8);
  for (const [v, sg] of [[H + 0.5, 1], [-0.5, -1]]) npTorus(mb, 'metal', [outC[0], v, outC[2]], tng, npMul3(Y, sg), 6.5, 1.1, 0, Math.PI, 20, 8);

  /* リフィル（ノート）：裏表紙の内装の上に平らに置く。とじ側の端は、閉じたときのリングの中心から 5 mm 背の側（穴がリングにかかる） */
  const Fc = npadFrame(p, Math.PI), qc = Fc.at(sMid), ringX = qc.x + qc.nx * (p.tIn + 1.2 + ringR - 0.5);
  const sRefill0 = S.back0 + (ringX - 5 - S.back0), sRefill1 = sRefill0 + p.refillW, v0 = (H - p.refillH) / 2;
  const refillOver = +(sRefill1 - S.fore).toFixed(1);   /* ＋ならリフィルが裏表紙の小口からはみ出す */
  const flatMap = (a, b, w) => { const c = npClamp(a, S.back0, S.fore), q = map(c, b, w); return [q[0] + (a - c), b, q[2]]; };   /* 裏表紙の面を、背の側・小口の側へまっすぐ延ばした写し（リフィルは曲がらない） */
  slab(mb, { cols: columns(sRefill0, sRefill1, 2), lo: a => roundRange(a, sRefill0, sRefill1, v0, v0 + p.refillH, 3)[0], hi: a => roundRange(a, sRefill0, sRefill1, v0, v0 + p.refillH, 3)[1], rows: 6, t: p.refillT, w0: p.tIn + 0.3, map: flatMap, mat: 'paper', edgeMat: 'paper', round: 0.2 });

  /* ホック：フラップの外側の面に頭 2 つ */
  const sSnap = S.end - p.snapFromTip;
  for (const v of p.snapV) { const q = F.at(sSnap), c = map(sSnap, v, -p.tOut); npDisc(mb, 'metal', c, [-q.nx, 0, -q.nz], 5.2, 2.0); }

  /* ペン差しとペン */
  let strapLen = null, penC = null, fit = null;
  if (p.penHolder !== 'none') {
    const out = p.penHolder === 'out', sg = out ? -1 : 1, wSurf = out ? -p.tOut : p.tIn, dir = out ? 1 : -1;
    /* 両端の棒は重ねて、裏表紙の小口の外周の縫い（縁から stitchInset）に一緒に縫い込む（型紙の H と同じ作り・2026-12-17 事業主「直す」）。
       帯は棒から出て、ペンを 1 周くるんで棒へ戻る。外側：ペンはフラップの側（小口の外）へ、内側：ペンは裏表紙の内（ノートの側）へ寄る。
       帯の長さ（棒と棒の間）は型紙と同じ npadPenBand（55 ＋ π ×（ペンの太さ − 12.7））。ペンの位置は、帯がちょうどその長さで回れる所 */
    const sM = S.fore - ins, band = npadPenBand(p), rc = p.penR + p.tStrap / 2, dC = p.tStrap + p.penR + 0.2;
    const surf = s => { const q = map(s, 0, wSurf); return [q[0], q[2]]; }, M = surf(sM);
    const loop = sc => { const q = F.at(sc), P = surf(sc), n = [sg * q.nx, sg * q.nz], C = [P[0] + n[0] * dC, P[1] + n[1] * dC]; return { sc, n, C, path: npadStrapPath(M, M, C, rc, [C[0] + n[0] * rc, C[1] + n[1] * rc]) }; };
    let lo = sM + dir * 0.5, hi = sM + dir * band / 2, best = loop(lo);
    if (best.path && best.path.len < band) for (let k = 0; k < 40; k++) { const mid = loop((lo + hi) / 2); if (!mid.path || mid.path.len > band) hi = mid.sc; else { lo = mid.sc; best = mid; } }
    const n = best.n, path = best.path; penC = best.C;
    if (path) {
      strapLen = +(path.len + 2 * p.barW).toFixed(1);   /* 両端の縫い付ける棒（幅 barW）を含めた長さ。型紙の H の長さと同じ（既定 65） */
      const P = npPolyMap(path.pts), b0 = (H - p.bandH) / 2, b1 = b0 + p.bandH;
      slab(mb, { cols: columns(0, P.len, 1), lo: () => b0, hi: () => b1, rows: 6, t: p.tStrap, w0: -p.tStrap / 2, map: P.map, mat: 'strap', edgeMat: 'edge:strap', round: 0.5 });
    }
    /* 縫い付ける両端（H の縦の棒）：2 枚を重ねて面の上に。棒の外の端は裏表紙の小口、高さは型紙の 97.3 */
    const c0 = (H - p.barH) / 2, s0 = S.fore - p.barW, s1 = S.fore;
    for (let k = 0; k < 2; k++) slab(mb, { cols: columns(s0, s1, 0.5), lo: a => roundRange(a, s0, s1, c0, c0 + p.barH, 2)[0], hi: a => roundRange(a, s0, s1, c0, c0 + p.barH, 2)[1], rows: 8, t: p.tStrap, w0: out ? -p.tOut - p.tStrap * (k + 1) : p.tIn + p.tStrap * k, map, mat: 'strap', edgeMat: 'edge:strap', round: 0.5 });
    stitches(mb, { pts: [[sM, c0 + 2], [sM, c0 + p.barH - 2]], pitch, map, w: out ? -p.tOut - 2 * p.tStrap : p.tIn + 2 * p.tStrap, outSign: sg });
    /* 内側に付けたとき：リフィル（ノート）の小口の側の端と、ペンとのすき間 */
    if (!out) { const penInner = best.sc - p.penR - p.tStrap; fit = { gap: +(penInner - sRefill1).toFixed(1), ok: penInner - sRefill1 >= 0 }; }
    /* ペン：y 軸に平行。先が下（penTip）。持つ所は濃い色 */
    const y0 = p.penTip, L = p.penL, R = p.penR, rg = p.gripD / 2;
    npLathe(mb, 'penGrip', penC, [[y0, 0.3], [y0 + 1.5, 0.9], [y0 + 7, rg * 0.55], [y0 + 13, rg * 0.9], [y0 + 16, rg], [y0 + p.gripL, rg]]);
    npLathe(mb, 'pen', penC, [[y0 + p.gripL, rg], [y0 + p.gripL + 1.5, R], [y0 + L - 14, R], [y0 + L - 6, R * 0.92], [y0 + L - 2, R * 0.62], [y0 + L, 0.4]]);
    const cDir = out ? [n[0], 0, n[1]] : [-n[0], 0, -n[1]], cTop = y0 + L - 6, cC = [penC[0] + cDir[0] * (R + 1.0), cTop - p.clipL / 2, penC[1] + cDir[2] * (R + 1.0)];
    npBox(mb, 'metal', cC, cDir, Y, npNrm3([-cDir[2], 0, cDir[0]]), 0.9, p.clipL / 2, 1.6);
    /* はみ出しの寸法の印：本体の上の端からペンの上まで（ペンの外側に 6 mm 離して） */
    if (p.dims && p.protrude > 0.5) {
      const o = [penC[0] + n[0] * (R + 6), penC[1] + n[1] * (R + 6)], side = npNrm3([-n[1], 0, n[0]]), yt = y0 + L;
      npBox(mb, 'dim', [o[0], (H + yt) / 2, o[1]], [n[0], 0, n[1]], Y, side, 0.35, (yt - H) / 2, 0.35);
      for (const yy of [H, yt]) npBox(mb, 'dim', [o[0], yy, o[1]], [n[0], 0, n[1]], Y, side, 4, 0.35, 0.35);
    }
  }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (['outer', 'patch', 'inner'].includes(g.mat)) { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  const marks = [];
  if (penC && p.dims && p.protrude > 0.5) { const out = p.penHolder === 'out'; marks.push({ at: [penC[0], p.penTip + p.penL + 4, penC[1]], label: `約 ${Math.round(p.protrude)} mm 出る`, out }); }
  return {
    groups, bounds: { min: mn, max: mx }, marks,
    info: { leatherThickness: +(zh - zl).toFixed(1), closedThickness: p.closedThickness, rSpine: +p.rSpine.toFixed(1), rFlap: +p.rFlap.toFixed(1), protrude: p.protrude, strapLen, penHolder: p.penHolder, refillOver, fit, ringX: +ringX.toFixed(1), spineDeg: +(F.spine * 180 / Math.PI).toFixed(0), flapDeg: +(F.flap * 180 / Math.PI).toFixed(0) },
  };
}
