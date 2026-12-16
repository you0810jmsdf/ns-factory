// 観音開きのカード入れの立体（計算だけ・DOM なし）。手本は事業主が 2026-12-12〜14 に描いた型紙（4 面・名刺の窓 6 つ・紙の窓 1 つ・パスポート 2 冊）。
// 作り（その型紙の注記のとおり）：
//   ・表革（外装）1 枚：見開き 484.9 × 141 mm。左から P1・背1-2（16.5）・P2・中央の背2-3（31.9）・P3・背3-4（16.5）・P4。面は 105 mm
//     ※ 2026-12-16 から背は 16.9／32.7／16.9（見開き 486.5 mm・内装・しきり・ポケットの裏 1.5 mm）。12-15 は 17.3／33.5／17.3（488.1 mm）。P2・P3 にポケットの裏を足したぶん厚くなり、閉じた丸み 半径 5 mm を保つため（事業主 決定A）
//   ・閉じ方：P1 を P2 へ、P4 を P3 へ内へ折り、そのあと中央の背で閉じる。重なり（下から）P3・P4・P1・P2。表＝P2 の外側
//   ・内装 4 枚（各面 105 × 141）。P1〜P3 は名刺の窓 2 つ（85 × 49・角 R3）、P4 は紙の窓 1 つ（82 × 119）。窓の裏にフィルム、その下に名刺・紙
//   ・P1・P4 は表革と内装のあいだに「しきり」があり、しきりと表革のあいだがパスポートのポケット
//   ・入口は全部背の側（P1〜P3 は右の辺・P4 は左の辺）。P2・P3 は名刺と表革のあいだに薄い革（ポケットの裏）を足し、内装＋ポケットの裏だけでコの字と真ん中の横（中の仕切り）を縫って名刺を上下 2 つに分ける。表革に出る縫い目は外周の 1 本だけ（事業主 2026-12-15 決定A「上下のステッチ以外は表にステッチは出さず、外側のラインだけにしたい」）
// 背の曲がり方：閉じたときに中身の厚み（すき間 g）をちょうど包む U の字（角の丸み r の 1/4 円＋まっすぐ＋1/4 円）。
//   長さ L の背で r＝(L−g)/(π−2)。開き具合 φ のときは「r で φ/2 曲がる・まっすぐ L−rφ・r で φ/2 曲がる」。φ＝0 で平ら、φ＝π で U。
// 座標：x＝開いた見開きの左右、y＝高さ（下 0 → 上）、z＝厚み（机の上が +z）。単位 mm。P3 は机に置いたまま動かさない。
// 材料の名前：outer（表革）・inner（内装）・divider（しきり）・card0〜（名刺）・paper（紙）・passport（パスポート）・thread（糸）。コバは 'edge:' を付けた名前。
import { MeshBuilder, columns, filletPath, roundRange, slab, stitches } from './wallet_bifold.js';

const gateClamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function gateDefaults() {
  return {
    panelW: 105, height: 141, spineSide: 16.9, spineCenter: 32.7, corner: 3,   /* 背：型紙は 16.5／31.9。内装を 1.5 mm にそろえた厚みで、閉じた丸みを半径 5 mm に保つ長さ（12-16：内装・しきり・ポケットの裏は全作品 1.5 mm＝事業主決定A。それまでは 17.3／33.5）。（事業主 2026-12-15 決定A「背を伸ばす」） */
    tOut: 2.3, tIn: 1.5, tDiv: 1.5, tLining: 1.5,   /* 内装・しきり・ポケットの裏（P2・P3）は全作品 1.5 mm（事業主 2026-12-16 決定A・表革は対象外） */ tPassport: 4.0, tCard: 0.3, tFilm: 0.3,
    stitchInset: 2.5, stitchPitch: 3.95, cards: true, passports: true,
    cardColors: ['#f3efe6', '#e6ebf0', '#f6ead8', '#eef2ea', '#f1e4e4', '#e8e4f0'],
  };
}
/** 寸法と厚み（input で上書きできる）。面と背の位置（sheet：見開きの左端からの長さ）も返す */
/** 面の大きさの範囲：最小は手本の型紙（名刺 2 枚を縦に入れる 85 × 49 の窓・上下 12 mm・あいだ 19 mm で高さ 141。幅は窓のフィルムが縫いにかからない 105） */
export const GATE_SIZE = { panelW: [105, 200], height: [141, 260] };
export function gateParams(input = {}) {
  const p = { ...gateDefaults(), ...input };
  for (const [k, [lo, hi]] of Object.entries(GATE_SIZE)) p[k] = gateClamp(Number(p[k]) || lo, lo, hi);
  const W = p.panelW, a = p.spineSide, c = p.spineCenter;
  p.s = { P1: 0, A: W, P2: W + a, C: 2 * W + a, P3: 2 * W + a + c, B: 3 * W + a + c, P4: 3 * W + 2 * a + c, end: 4 * W + 2 * a + c };
  /* 面の中身の厚み（表革の内側の面から上）：名刺＋フィルム＋内装。P1・P4 はパスポートとしきりが足される */
  p.base = p.tCard + p.tFilm + p.tIn;
  p.pocket = p.tPassport + p.tDiv;
  const c23 = p.base + p.tLining, c14 = p.base + p.pocket;   /* P2・P3 はポケットの裏の分だけ厚い */
  p.gapSide = c23 + c14;                                   /* P2 の上に P1、P3 の上に P4 が重なるときのすき間 */
  p.gapCenter = c23 + (c14 + p.tOut) + (c14 + p.tOut) + c23; /* 中央の背：P3 と P2 の表革の内側の面どうしのすき間 */
  const radius = (L, g) => gateClamp((L - g) / (Math.PI - 2), 0.8, g / 2);
  p.rSide = radius(a, p.gapSide); p.rCenter = radius(c, p.gapCenter);
  p.closedThickness = +(p.gapCenter + 2 * p.tOut).toFixed(1);
  return p;
}
/** 革を選べるパーツ（行の順） */
export function gateParts() {
  return [
    { key: 'outer', name: '表革（外装）', thick: 'tOut' },
    { key: 'inner', name: '内装（4 枚・窓つき）', thick: 'tIn' },
    { key: 'divider', name: 'しきり（P1・P4）', thick: 'tDiv' },
    { key: 'lining', name: 'ポケットの裏（P2・P3）', thick: 'tLining' },
  ];
}
/** 窓（各面の左端からの u・下からの v）：P1〜P3 は名刺の窓 2 つ、P4 は紙の窓 1 つ。中身（名刺・紙）の大きさと、窓を縫う線（縁から 2 mm） */
export function gateWindows(p, k) {
  const W = p.panelW, H = p.height;
  /* 面を大きくしたとき（事業主 2026-12-15 A）：紙の窓は周りの余白（左右 11.5・上下 11 mm）を保って広がる。名刺の窓は 85 × 49 のまま、左右は真ん中、上下は端から 12 mm */
  if (k === 4) return [{ u0: 11.5, u1: W - 11.5, v0: 11, v1: H - 11, r: 3, item: { w: W - 17, h: H - 16, mat: 'paper' } }];
  const u0 = (W - 85) / 2, u1 = u0 + 85;
  return [{ u0, u1, v0: H - 61, v1: H - 12, r: 3, item: { w: 91, h: 55 } }, { u0, u1, v0: 12, v1: 61, r: 3, item: { w: 91, h: 55 } }]
    .sort((x, y) => x.v0 - y.v0);
}

/* ---------- 折り：背を U の字に曲げる道 ---------- */
/** 1 本の道（平らな所と円弧の列）。start＝{x,z,a}（a＝進む向きの角度）、sg＝+1 は反時計回り（左へ）に曲がる。返すのは d → {x,z,nx,nz}（n＝内側の面の向き） */
function gateChain(start, sg, segs) {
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
const gateHinge = (L, phi, r) => { const arc = Math.min(r * phi / 2, L / 2); return [{ len: arc, r }, { len: Math.max(0, L - 2 * arc) }, { len: arc, r }]; };
/** 開き具合 theta（0＝平らに開く・π＝閉じる）。前半で P1・P4 を内へ折り、後半で中央の背を閉じる */
export function gateFrame(p, theta) {
  const t = gateClamp(theta / Math.PI, 0, 1), side = Math.PI * gateClamp(t * 2, 0, 1), center = Math.PI * gateClamp(t * 2 - 1, 0, 1), W = p.panelW, S = p.s;
  const right = gateChain({ x: S.B, z: 0, a: 0 }, 1, [...gateHinge(p.spineSide, side, p.rSide), { len: W + 50 }]);
  const left = gateChain({ x: S.P3, z: 0, a: Math.PI }, -1, [...gateHinge(p.spineCenter, center, p.rCenter), { len: W }, ...gateHinge(p.spineSide, side, p.rSide), { len: W + 50 }]);
  const at = s => s >= S.B ? right(s - S.B) : s <= S.P3 ? left(S.P3 - s) : { x: s, z: 0, nx: 0, nz: 1 };
  const map = (s, v, w) => { const q = at(s); return [q.x + q.nx * w, v, q.z + q.nz * w]; };
  return { at, map, side, center };
}

/* ---------- 組み立て ---------- */
/** 立体をつくる。theta は 0〜π。戻り値：{ groups: [{mat, P, N, U}], bounds, info } */
export function gateMesh(input = {}, theta = 0.9) {
  const p = gateParams(input), F = gateFrame(p, theta), map = F.map, mb = new MeshBuilder();
  const W = p.panelW, H = p.height, S = p.s, ins = p.stitchInset, pitch = p.stitchPitch, cr = p.corner;
  const hingeDense = [[S.A - 1, S.P2 + 1, 0.5], [S.C - 1, S.P3 + 1, 0.5], [S.B - 1, S.P4 + 1, 0.5], [0, cr + 1, 0.4], [S.end - cr - 1, S.end, 0.4]];

  /* 表革：1 枚。w＝−tOut〜0（0 が内側の面） */
  slab(mb, { cols: columns(0, S.end, 4, hingeDense), lo: a => roundRange(a, 0, S.end, 0, H, cr)[0], hi: a => roundRange(a, 0, S.end, 0, H, cr)[1], rows: 10, t: p.tOut, w0: -p.tOut, map, mat: 'outer', edgeMat: 'edge:outer' });
  /* 表革の外周の縫い（外側の面に 1 周）と、背の所で内側に見える上下の縫い */
  const loop = [[S.end / 2, ins], [S.end - ins, ins], [S.end - ins, H - ins], [ins, H - ins], [ins, ins], [S.end / 2 - 0.01, ins]];
  stitches(mb, { pts: filletPath(loop, Math.max(0.5, cr - ins)), pitch, map, w: -p.tOut, outSign: -1 });
  for (const [s0, s1] of [[S.A, S.P2], [S.C, S.P3], [S.B, S.P4]]) for (const v of [ins, H - ins]) stitches(mb, { pts: [[s0 - 2, v], [s1 + 2, v]], pitch, map, w: 0, outSign: 1 });

  /* 面ごと：P1〜P4 */
  const panels = [{ k: 1, s0: S.P1, mouth: 'R' }, { k: 2, s0: S.P2, mouth: 'R' }, { k: 3, s0: S.P3, mouth: 'R' }, { k: 4, s0: S.P4, mouth: 'L' }];
  let cardNo = 0;
  for (const P of panels) {
    const s0 = P.s0, s1 = s0 + W, pocket = P.k === 1 || P.k === 4;
    const rad = { bl: P.k === 1 ? cr : P.k === 4 ? 0 : 0, tl: P.k === 1 ? cr : 0, br: P.k === 4 ? cr : 0, tr: P.k === 4 ? cr : 0 };
    const panelRange = a => roundRange(a, s0, s1, 0, H, rad);
    const lined = P.k === 2 || P.k === 3, wDiv = pocket ? p.tPassport : 0, wCard = pocket ? p.pocket : lined ? p.tLining : 0, wIn = wCard + p.tCard + p.tFilm;
    /* パスポート（P1・P4）としきり */
    if (pocket) {
      if (p.passports) { const pu0 = s0 + (W - 88) / 2, pv0 = (H - 125) / 2; slab(mb, { cols: columns(pu0, pu0 + 88, 4, [[pu0, pu0 + 4, 0.5], [pu0 + 84, pu0 + 88, 0.5]]), lo: a => roundRange(a, pu0, pu0 + 88, pv0, pv0 + 125, 3)[0], hi: a => roundRange(a, pu0, pu0 + 88, pv0, pv0 + 125, 3)[1], rows: 6, t: p.tPassport - 0.15, w0: 0.05, map, mat: 'passport', edgeMat: 'passport' }); }
      slab(mb, { cols: columns(s0, s1, 4, [[s0, s0 + cr + 1, 0.4], [s1 - cr - 1, s1, 0.4]]), lo: a => panelRange(a)[0], hi: a => panelRange(a)[1], rows: 8, t: p.tDiv, w0: wDiv, map, mat: 'divider', edgeMat: 'edge:divider' });
    }
    /* 縫ってある 3 辺のふち：重なった革のすき間を埋めて 1 枚のコバに見せる（パスポートの分はしきりの革、名刺とフィルムの分は内装の革） */
    const sewnU = P.mouth === 'R' ? [s0, s0 + 3] : [s1 - 3, s1];
    const fill = (w0, t, mat) => {
      if (t < 0.05) return;
      slab(mb, { cols: columns(sewnU[0], sewnU[1], 0.5), lo: a => panelRange(a)[0], hi: a => panelRange(a)[1], rows: 8, t, w0, map, mat, edgeMat: 'edge:' + mat, round: 0.1 });
      for (const [b0, b1] of [[0, 3], [H - 3, H]]) slab(mb, { cols: columns(s0 + 3, s1 - 3, 3), lo: a => Math.max(b0, panelRange(a)[0]), hi: a => Math.min(b1, panelRange(a)[1]), rows: 1, t, w0, map, mat, edgeMat: 'edge:' + mat, round: 0.1 });
    };
    if (pocket) fill(0, p.tPassport, 'divider');
    /* ポケットの裏（P2・P3）：面いっぱいの薄い革。内装と縫い合わせて 1 組のポケットにし、表革へは外周の縫いと接着で付ける */
    if (lined) slab(mb, { cols: columns(s0, s1, 4, [[s0, s0 + 4, 0.4], [s1 - 4, s1, 0.4]]), lo: a => panelRange(a)[0], hi: a => panelRange(a)[1], rows: 8, t: p.tLining, w0: 0, map, mat: 'lining', edgeMat: 'edge:lining' });
    fill(wCard, p.tCard + p.tFilm, 'inner');
    /* 名刺・紙（窓の下） */
    const wins = gateWindows(p, P.k);
    if (p.cards) for (const w of wins) {
      const it = w.item, cu = s0 + (w.u0 + w.u1) / 2, cv = (w.v0 + w.v1) / 2, a0 = cu - it.w / 2, a1 = cu + it.w / 2, b0 = cv - it.h / 2, b1 = cv + it.h / 2;
      const mat = it.mat || 'card' + (cardNo++ % p.cardColors.length);
      slab(mb, { cols: columns(a0, a1, 4, [[a0, a0 + 3.5, 0.5], [a1 - 3.5, a1, 0.5]]), lo: a => roundRange(a, a0, a1, b0, b1, 3)[0], hi: a => roundRange(a, a0, a1, b0, b1, 3)[1], rows: 4, t: p.tCard * 0.9, w0: wCard + 0.02, map, mat, edgeMat: mat });
    }
    /* 内装：窓のところを抜いた 1 枚（窓の左右の帯と、窓の上下・あいだの帯に分けて作る） */
    const wu0 = s0 + wins[0].u0, wu1 = s0 + wins[0].u1, rr = (w, a) => roundRange(a, s0 + w.u0, s0 + w.u1, w.v0, w.v1, w.r);
    const inSlab = (a0, a1, lo, hi, step = 3) => slab(mb, { cols: columns(a0, a1, step, [[a0, a0 + 4, 0.4], [a1 - 4, a1, 0.4]]), lo, hi, rows: 8, t: p.tIn, w0: wIn, map, mat: 'inner', edgeMat: 'edge:inner' });
    inSlab(s0, wu0, a => panelRange(a)[0], a => panelRange(a)[1], 2);
    inSlab(wu1, s1, a => panelRange(a)[0], a => panelRange(a)[1], 2);
    let below = a => panelRange(a)[0];
    for (const w of wins) { const lo = below; inSlab(wu0, wu1, lo, a => rr(w, a)[0]); below = a => rr(w, a)[1]; }
    inSlab(wu0, wu1, below, a => panelRange(a)[1]);
    /* 内装の縫い：入口でない 3 辺（コの字）・窓のまわり（縁から 2 mm）・P2・P3 は真ん中の横（中の仕切り・型紙の注記「P2・P3の端側の縦と中の仕切りは表革まで通す」）も */
    const wTop = wIn + p.tIn, U = P.mouth === 'R'
      ? [[s1 - 0.5, ins], [s0 + ins, ins], [s0 + ins, H - ins], [s1 - 0.5, H - ins]]
      : [[s0 + 0.5, ins], [s1 - ins, ins], [s1 - ins, H - ins], [s0 + 0.5, H - ins]];
    stitches(mb, { pts: filletPath(U, P.k === 1 || P.k === 4 ? Math.max(0.5, cr - ins) : 0), pitch, map, w: wTop, outSign: 1 });
    for (const w of wins) {
      const a0 = s0 + w.u0 - 2, a1 = s0 + w.u1 + 2, b0 = w.v0 - 2, b1 = w.v1 + 2, mid = (a0 + a1) / 2;
      stitches(mb, { pts: filletPath([[mid, b0], [a1, b0], [a1, b1], [a0, b1], [a0, b0], [mid - 0.01, b0]], w.r + 2), pitch, map, w: wTop, outSign: 1 });
    }
    if (P.k === 2 || P.k === 3) stitches(mb, { pts: [[s0 + ins, H / 2], [s1 - ins, H / 2]], pitch, map, w: wTop, outSign: 1 });
  }

  const groups = mb.result();
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], zl = Infinity, zh = -Infinity;
  for (const g of groups) for (let i = 0; i < g.P.length; i += 3) {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.P[i + k]); mx[k] = Math.max(mx[k], g.P[i + k]); }
    if (g.mat !== 'thread') { zl = Math.min(zl, g.P[i + 2]); zh = Math.max(zh, g.P[i + 2]); }
  }
  return { groups, bounds: { min: mn, max: mx }, info: { closedThickness: +(zh - zl).toFixed(1), designThickness: p.closedThickness, rSide: +p.rSide.toFixed(1), rCenter: +p.rCenter.toFixed(1), sideDeg: +(F.side * 180 / Math.PI).toFixed(0), centerDeg: +(F.center * 180 / Math.PI).toFixed(0) } };
}
