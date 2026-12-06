/* ディスプレイラック（名刺入れ用）の展開図（事業主 2026-12-05「先日アクリルで作った名刺入れ用のラックをあられ組で結合したい」「設定数値は数が少ないほどいい」「底面と背面と前面（ロゴ入り）と側面で構成するのみ」「45cm×15cmの5mm厚の板を使います。それを超える大きさのラックは作らない」・欄は決定A）。
 * 形は 11-24〜25 に作って実物で合わせたラック（後方部\01_Nsfactory_CAD_data\●什器\20261124_アクリルスタンド_名刺入れ5点\make_stand_v3.py）と同じ比率：
 *   名刺入れは後ろへ10度傾けて、左右の側板の上辺の溝（幅＝厚み＋2・底は丸）に両端を落として立てる。溝は1つごとに奥へ（厚み＋18）・上へ（高さ×0.4）。
 *   外幅＝名刺入れの幅−6（左右へ3mmずつはみ出す）。前板の高さ＝1つ目の溝の中心の高さ＋14。背板の高さ＝最後の溝の後ろの壁の上端。
 * 5枚（底・前・背・左右）をあられ組でつなぐ。角の取り合いは arare.js と同じ（底は四辺とも両端が凸、前・背は縦の辺の両端が凸、側板は両端が凹）。 */
import { arareSegments, arareEdgeDepths, ararePanel, arareSimplify, offsetPolygon } from './arare.js';

export const RACK_BOARD = { w: 450, h: 150 };   /* 使う板（事業主 2026-12-05）。どれか1枚でもこれを超えるラックは作らない */
const RACK_TILT_DEG = 10, RACK_ARC = 16;

/** 段の上がり（溝1つごとに上がる高さ）の上限と下限。上限＝前回のラックの比率（高さ×0.4）。枠に収めるときは、下限（高さ×0.2）まで1mmずつ下げる（事業主 2026-12-06「45cm*15cmに収めたい」→決定A） */
export const rackRiseMax = IH => Math.round(0.4 * IH), rackRiseMin = IH => Math.max(1, Math.round(0.2 * IH));

/** 横から見た形（x 奥行・y 高さ・前端 x=0・床 y=0）。名刺入れ IW 幅・IH 高さ・ID 厚み、N 個、T 板厚、PY 段の上がり（省くと高さ×0.4） */
export function rackSideView({ IW, IH, ID, N, T, PY: rise }) {
  const th = RACK_TILT_DEG * Math.PI / 180, v = { x: Math.sin(th), y: Math.cos(th) }, u = { x: Math.cos(th), y: -Math.sin(th) };
  const add = (p, ...dk) => dk.reduce((q, [d, k]) => ({ x: q.x + d.x * k, y: q.y + d.y * k }), p);
  const R = ID / 2 + 1, PX = ID + 18, PY = rise ?? rackRiseMax(IH), LIP = Math.round(0.28 * IH);
  const Y0 = T + R + 3, FH = Y0 + 14, W = IW - 6;
  let X0 = T + R + 11;
  for (let k = 0; k < 2; k++) {   /* 前の平らな所（線が前板の高さに達するまで）が 12＋板厚 より短ければ、溝をその分だけ奥へ（今の比率ではまず起きない） */
    const c0 = add({ x: X0, y: Y0 }, [v, LIP]), xs0 = c0.x + (FH - c0.y) * PX / PY; if (xs0 >= 12 + T) break; X0 += 12 + T - xs0;
  }
  const C = Array.from({ length: N }, (_, i) => ({ x: X0 + i * PX, y: Y0 + i * PY }));
  const slope = PY / PX, c0 = add(C[0], [v, LIP]), cc = c0.y - slope * c0.x;
  const wallTop = p => add(p, [v, Math.max((slope * p.x + cc - p.y) / (v.y - slope * v.x), (FH - p.y) / v.y)]);   /* p から傾きの向きに上がって上辺に当たる点 */
  const F = C.map(c => wallTop(add(c, [u, -R]))), B = C.map(c => wallTop(add(c, [u, R])));
  const xs = (FH - cc) / slope, D = B[N - 1].x + xs, BH = B[N - 1].y;   /* 後ろの平らな所の長さ＝前の平らな所の長さ xs：上辺が前後で点対称になり、2台目を逆さにかぶせると斜めの辺どうしが合って、高さ FH＋BH の箱になる（事業主 2026-12-05「二つを重ね合わせてボックスみたいに収納できないか」→決定A） */
  const profile = [];   /* 上辺（前→後ろ）。前の平らな所の終わり、溝ごとに 前の壁の上端→丸い底→後ろの壁の上端 */
  if (xs > 0 && xs < F[0].x) profile.push({ x: xs, y: FH });
  C.forEach((c, i) => { profile.push(F[i]); for (let j = 0; j <= RACK_ARC; j++) { const a = Math.PI - Math.PI * j / RACK_ARC; profile.push(add(c, [u, R * Math.cos(a)], [v, -R * Math.sin(a)])); } profile.push(B[i]); });
  const items = C.map(c => [add(c, [u, -ID / 2], [v, -ID / 2]), add(c, [u, ID / 2], [v, -ID / 2]), add(c, [u, ID / 2], [v, IH - ID / 2]), add(c, [u, -ID / 2], [v, IH - ID / 2])]);
  return { W, D, FH, BH, R, C, F, B, profile, items, PY, angle: Math.atan2(PY, PX) * 180 / Math.PI };
}

/** 凸な四角どうしが重なるか（辺の向きで分けられなければ重なる） */
function rackQuadsOverlap(a, b) {
  for (const P of [a, b]) for (let i = 0; i < P.length; i++) {
    const p = P[i], q = P[(i + 1) % P.length], n = { x: q.y - p.y, y: p.x - q.x }, pr = Q => Q.map(r => r.x * n.x + r.y * n.y);
    const A = pr(a), Bv = pr(b); if (Math.max(...A) <= Math.min(...Bv) + 1e-9 || Math.max(...Bv) <= Math.min(...A) + 1e-9) return false;
  }
  return true;
}

/** 側板の外形（局所座標 u 奥行・v 高さ）。下・前・後ろの辺はあられ組の凹（両端が凹）、上辺は溝の段々 */
export function rackSidePanel(sv, pin, T) {
  const { D, FH, BH, profile } = sv, Eb = arareEdgeDepths(D, pin, T, 'slot'), Er = arareEdgeDepths(BH, pin, T, 'slot'), El = arareEdgeDepths(FH, pin, T, 'slot'), pts = [];
  Eb.forEach((s, i) => { const a = i === 0 ? El[0].d : s.a, b = i === Eb.length - 1 ? D - Er[0].d : s.b; pts.push({ x: a, y: s.d }, { x: b, y: s.d }); });
  Er.forEach((s, i) => { const a = i === 0 ? Eb.at(-1).d : s.a, b = i === Er.length - 1 ? BH : s.b; pts.push({ x: D - s.d, y: a }, { x: D - s.d, y: b }); });
  for (const p of [...profile].reverse()) pts.push({ x: p.x, y: p.y });
  const Lr = [...El].reverse(); Lr.forEach((s, i) => { const a = i === 0 ? FH : s.b, b = i === Lr.length - 1 ? Eb[0].d : s.a; pts.push({ x: s.d, y: a }, { x: s.d, y: b }); });
  return arareSimplify(pts);
}

/** 段の上がり PY で作れるか（展開図は作らない）。frame＝2台を逆さに重ねた箱（横から見て 奥行 D × 高さ FH＋BH）を収める枠 { w, h }。返り値 { sv } または { error, … } */
function rackCheck({ IW, IH, ID, N, T, pin = 5, kerf = 0, frame = null }, PY) {
  if (![IW, IH, ID, T, pin].every(x => Number.isFinite(x) && x > 0) || !Number.isInteger(N) || N < 1 || N > 20 || !(kerf >= 0) || !(PY >= 1)) return { error: 'size' };
  if (frame && !([frame.w, frame.h].every(x => Number.isFinite(x) && x > 0))) return { error: 'size' };
  const sv = rackSideView({ IW, IH, ID, N, T, PY }), { W, D, FH, BH } = sv;
  if (!(W > 2 * T + 10)) return { error: 'size' };
  if (!(sv.F[0].x > T + 3) || sv.B.some((b, i) => i < N - 1 && sv.F[i + 1].x - b.x < 3)) return { error: 'fit' };
  const rect = (x0, x1, y1) => [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], frontPlate = rect(0, T + 1, FH), backPlate = rect(D - T - 1, D, BH);   /* 前板・背板（1mm のゆとり）。名刺入れの頭が背板より上に出るのはよい */
  for (let i = 0; i < N; i++) { if (rackQuadsOverlap(sv.items[i], frontPlate) || rackQuadsOverlap(sv.items[i], backPlate)) return { error: 'fit' }; if (i < N - 1 && rackQuadsOverlap(sv.items[i], sv.items[i + 1])) return { error: 'fit' }; }
  if (![W, D, FH, BH].every(L => arareSegments(L, pin, T))) return { error: 'pin' };
  const sizes = { side: [D, BH], bottom: [W, D], front: [W, FH], back: [W, BH] };
  for (const [part, [w, h]] of Object.entries(sizes)) if (Math.max(w, h) > RACK_BOARD.w + 1e-9 || Math.min(w, h) > RACK_BOARD.h + 1e-9) return { error: 'board', part, w, h };
  if (frame && (D > frame.w + 1e-9 || FH + BH > frame.h + 1e-9)) return { error: 'frame', d: D, hb: FH + BH };
  return { sv };
}

/** 段の上がりを決める。枠が無ければ上限（高さ×0.4）のまま。枠があれば、上限から下限まで1mmずつ下げて、最初に作れる上がり（＝枠に収まるいちばん急な段）。
 *  どれでも作れなければ、下限で試したときの理由（枠・板・当たり）を返す */
export function rackSolve(p) {
  const hi = rackRiseMax(p.IH), lo = p.frame ? rackRiseMin(p.IH) : hi; let r = { error: 'size' };
  for (let PY = hi; PY >= lo; PY--) { r = rackCheck(p, PY); if (!r.error || r.error === 'size') return r; }
  return r;
}

/** 枠に収まる並べる数の最大（1〜20）。1個でも収まらなければ 0 */
export function rackMaxN(p) {
  for (let n = 20; n >= 1; n--) if (!rackSolve({ ...p, N: n }).error) return n;
  return 0;
}

/** ラックの展開図。返り値 { panels: [{ key, local, poly, center, size }], size: { w, d, h }, side } または { error: 'size' | 'pin' | 'fit' | 'board' | 'frame', part?, w?, h?, d?, hb? }。
 *  frame { w, h } を渡すと、2台を逆さに重ねた箱がその枠に収まるよう段の上がりを下げる（side.PY・side.angle） */
export function rackBox(p) {
  const r = rackSolve(p); if (r.error) return r;
  const { T, pin = 5, kerf = 0, gap = 5 } = p, sv = r.sv, { W, D, FH, BH } = sv;
  const side = rackSidePanel(sv, pin, T);
  const defs = [   /* 図面の並び：側板2枚・底・前・背を横一列に（高さは上向き） */
    { key: 'left', local: side, Lu: D, Lv: BH }, { key: 'right', local: side, Lu: D, Lv: BH },
    { key: 'bottom', local: ararePanel(W, D, pin, T, ['own', 'own', 'own', 'own']), Lu: W, Lv: D },
    { key: 'front', local: ararePanel(W, FH, pin, T, ['slot', 'own', 'plain', 'own']), Lu: W, Lv: FH },
    { key: 'back', local: ararePanel(W, BH, pin, T, ['slot', 'own', 'plain', 'own']), Lu: W, Lv: BH },
  ];
  const r4 = x => Math.round(x * 1e4) / 1e4; let x0 = 0;
  const panels = defs.map(d => { const cut = offsetPolygon(d.local, kerf), ox = x0; x0 += d.Lu + gap; return { key: d.key, local: d.local, size: { u: d.Lu, v: d.Lv }, poly: cut.map(p => ({ x: r4(ox + p.x), y: r4(-p.y) })), center: { x: ox + d.Lu / 2, y: -d.Lv / 2 } }; });
  return { panels, size: { w: W, d: D, h: BH }, side: sv };
}
