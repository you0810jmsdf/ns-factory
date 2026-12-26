import { zipperOk } from './zipper.js';
// 座標・長さは mm、Y 下向き。角度は度、時計回りが正。
const EPS = 1e-9;
/** 2 点 {x,y} を受け取り、距離を返す。 */
export function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
/** 2 ベクトルを受け取り、内積を返す。 */
export function dot(a, b) { return a.x * b.x + a.y * b.y; }
/** 点／図形／穴、角度(度)、任意の中心(mm)から、時計回りに回転した新データを返す。 */
export function rotate(p, deg, origin = { x: 0, y: 0 }) {
  if (p.type || 'angleDeg' in p) return transformGeometry(p, q => rotate(q, deg, origin), a => a + deg);
  const a = deg * Math.PI / 180, x = p.x - origin.x, y = p.y - origin.y;
  return { x: origin.x + x * Math.cos(a) - y * Math.sin(a), y: origin.y + x * Math.sin(a) + y * Math.cos(a) };
}

/** 図形／点／穴と座標・角度変換から独立した変換結果を返す。反射時は円弧端を交換する。 */
function transformGeometry(s, point, angle = a => a, reflected = false) {
  const out = { ...s };
  for (const [x, y] of [['x', 'y'], ['x1', 'y1'], ['x2', 'y2'], ['c1x', 'c1y'], ['c2x', 'c2y'], ['cx', 'cy']]) {
    if (x in s && y in s) { const p = point({ x: s[x], y: s[y] }); out[x] = p.x; out[y] = p.y; }
  }
  if (s.points) out.points = s.points.map(point);
  if (s.nodes) out.nodes = s.nodes.map(n => { const a = point({ x: n.x, y: n.y }), i = point({ x: n.inX, y: n.inY }), o = point({ x: n.outX, y: n.outY }); return { ...n, x: a.x, y: a.y, inX: i.x, inY: i.y, outX: o.x, outY: o.y }; });
  if (s.type === 'dimension' && reflected) out.offset = -s.offset;
  if ('angleDeg' in s) out.angleDeg = norm(angle(s.angleDeg));
  if (s.type === 'arc') {
    out.startDeg = norm(angle(reflected ? s.endDeg : s.startDeg));
    out.endDeg = out.startDeg + arcSweep(s);
  }
  return out;
}
/** 図形／点／穴と mm の移動量から新しい同型データを返す。 */
/** 図形／点／穴を、横方向だけ mapX(x) で動かした新データ（縦は変えない）。座標の持ち方は translate と同じ全項目（端点・中心・ベジェの制御点・節点とそのハンドル・折れ線の頂点）。 */
export function warpX(s, mapX) { return transformGeometry(s, p => ({ x: mapX(p.x), y: p.y })); }
/** warpX の縦版：横は変えず、縦方向だけ mapY(y) で動かした新データ。 */
export function warpY(s, mapY) { return transformGeometry(s, p => ({ x: p.x, y: mapY(p.y) })); }
export function translate(s, dx, dy) { return transformGeometry(s, p => ({ x: p.x + dx, y: p.y + dy })); }
/** 図形／点／穴を、基準点 origin を動かさずに横 sx 倍・縦 sy 倍へ伸縮した新データを返す（倍率は正の数。そうでなければ RangeError）。
 *  縦横が同じ倍率なら円・円弧は半径が変わるだけ。縦横が違うと円・円弧は折れ線（円は閉じた形・円弧は開いた線）になる。文字の大きさは同じ倍率（縦横が違えば幾何平均）、画像は幅と高さ、寸法はずらし量も伸縮する。 */
export function scaleGeometry(s, sx, sy, origin) {
  if (!(Number.isFinite(sx) && sx > 0 && Number.isFinite(sy) && sy > 0)) throw new RangeError('scale');
  const point = p => ({ x: origin.x + (p.x - origin.x) * sx, y: origin.y + (p.y - origin.y) * sy }), uniform = Math.abs(sx - sy) < 1e-12, mean = uniform ? sx : Math.sqrt(sx * sy);
  if (!uniform && (s.type === 'circle' || s.type === 'arc')) {
    let pts = flattenShape(s, 0.05); if (s.type === 'circle' && pts.length > 1 && distance(pts[0], pts.at(-1)) < 1e-9) pts = pts.slice(0, -1);
    const { cx, cy, r, startDeg, endDeg, ...rest } = s; return { ...rest, type: 'polyline', closed: s.type === 'circle', points: pts.map(point) };
  }
  const out = transformGeometry(s, point);
  if (s.type === 'circle' || s.type === 'arc') out.r = s.r * sx;
  else if (s.type === 'text') out.sizeMm = s.sizeMm * mean;
  else if (s.type === 'image') { out.wMm = s.wMm * sx; out.hMm = s.hMm * sy; }
  else if (s.type === 'dimension') out.offset = s.offset * mean;
  return out;
}
/** 図形／点／穴を垂直線 x=c で左右反転した新データを返す。 */
export function mirrorX(s, c = 0) { return transformGeometry(s, p => ({ x: 2 * c - p.x, y: p.y }), a => 180 - a, true); }
/** 図形／点／穴を水平線 y=c で上下反転した新データを返す。 */
export function mirrorY(s, c = 0) { return transformGeometry(s, p => ({ x: p.x, y: 2 * c - p.y }), a => -a, true); }

/** 共有端点を持つ2線分と C 寸法(mm)から両辺を等距離切り取る線を返す。不成立は null。 */
export function chamferCorner(a, b, c) {
  if (!filletCorner(a, b, Math.min(c, 1e-6)) || !Number.isFinite(c) || c <= 0) return null;
  const ap = [{x:a.x1,y:a.y1},{x:a.x2,y:a.y2}], bp = [{x:b.x1,y:b.y1},{x:b.x2,y:b.y2}];
  const i = ap.findIndex(p => bp.some(q => distance(p,q) < EPS)), j = bp.findIndex(q => distance(ap[i],q) < EPS);
  const corner = ap[i], ends = [ap[1-i],bp[1-j]];
  if (ends.some(p => distance(p,corner) < c)) return null;
  const [p,q] = ends.map(p => { const f=c/distance(p,corner); return {x:corner.x+(p.x-corner.x)*f,y:corner.y+(p.y-corner.y)*f}; });
  return {type:'line',x1:p.x,y1:p.y,x2:q.x,y2:q.y};
}

/** 共有端点を持つ2線分と正の半径(mm)から接円弧を返す。不成立・短すぎる線は null。入力は不変。 */
export function filletCorner(l1, l2, radius) {
  if (l1.type !== 'line' || l2.type !== 'line' || !Number.isFinite(radius) || radius <= 0) return null;
  const a = [{ x: l1.x1, y: l1.y1 }, { x: l1.x2, y: l1.y2 }], b = [{ x: l2.x1, y: l2.y1 }, { x: l2.x2, y: l2.y2 }];
  let pair;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) if (distance(a[i], b[j]) < EPS) pair = [i, j];
  if (!pair) return null;
  const [i, j] = pair, corner = a[i], la = distance(corner, a[1 - i]), lb = distance(corner, b[1 - j]);
  if (la < EPS || lb < EPS) return null;
  const u = { x: (a[1 - i].x - corner.x) / la, y: (a[1 - i].y - corner.y) / la }, v = { x: (b[1 - j].x - corner.x) / lb, y: (b[1 - j].y - corner.y) / lb };
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  if (theta < EPS || Math.PI - theta < EPS) return null;
  const reach = radius / Math.tan(theta / 2);
  if (reach > la + EPS || reach > lb + EPS) return null;
  const factor = radius / Math.sin(theta / 2) / Math.hypot(u.x + v.x, u.y + v.y);
  const cx = corner.x + (u.x + v.x) * factor, cy = corner.y + (u.y + v.y) * factor;
  const angles = [u, v].map(w => norm(Math.atan2(corner.y + w.y * reach - cy, corner.x + w.x * reach - cx) * 180 / Math.PI));
  if (norm(angles[1] - angles[0]) > 180) angles.reverse();
  return { type: 'arc', cx, cy, r: radius, startDeg: angles[0], endDeg: angles[0] + norm(angles[1] - angles[0]) };
}

/** 丸めた角（円弧）・面取りの角（短い直線）を、とがった角に戻す計画（事業主 2026-12-17 決定B「丸めた角を1つずつ四角に戻す」）。純粋な計算で、図面は変えない。
 *  conn＝円弧か直線（つなぎ）・lines＝まわりの直線（{ id, type: 'line', x1, y1, x2, y2 }）。つなぎの両端に端がある直線を両隣とし、その2本を延ばした交点 C を角にする。
 *  戻せるとき { C, a: { id, end, far }, b: { id, end, far } }（end＝C に動かす端 1／2・far＝反対の端）。戻せないとき { error }：
 *  notConnector（円弧でも直線でもない）／tooWide（半円以上の円弧）／noNeighbor（両端につながる直線が無い）／sameLine（両隣が同じ線）／notTangent（円弧が両隣に滑らかにつながらない）／parallel（両隣が平行）／notCorner（延ばしても先で交わらない）／notShort（strict のとき：面取りの線が隣より長い）。
 *  tol＝端がつながっているとみなす距離(mm)。strict＝まとめて戻すとき：直線は、両隣の 0.8 倍以下の長さのものだけを面取りとみなす（六角形の辺などを巻き込まない）。 */
export function planCornerRestore(conn, lines, { tol = 0.05, strict = false } = {}) {
  let ends, isArc = false;
  if (conn?.type === 'arc') { if (!(conn.r > 0)) return { error: 'notConnector' }; if (!(arcSweep(conn) < 180 - 1e-6)) return { error: 'tooWide' }; ends = [circlePoint(conn, conn.startDeg), circlePoint(conn, conn.endDeg)]; isArc = true; }
  else if (conn?.type === 'line') ends = [{ x: conn.x1, y: conn.y1 }, { x: conn.x2, y: conn.y2 }];
  else return { error: 'notConnector' };
  const near = e => {
    let best = null;
    for (const l of lines) {
      if (l.id === conn.id || l.type !== 'line') continue;
      for (const end of [1, 2]) { const d = distance(e, { x: l['x' + end], y: l['y' + end] }); if (d <= tol && (!best || d < best.d)) best = { l, end, d }; }
    }
    return best;
  };
  const A = near(ends[0]), B = near(ends[1]); if (!A || !B) return { error: 'noNeighbor' }; if (A.l.id === B.l.id) return { error: 'sameLine' };
  const far = n => n.end === 1 ? { x: n.l.x2, y: n.l.y2 } : { x: n.l.x1, y: n.l.y1 }, fa = far(A), fb = far(B), lenA = distance(fa, ends[0]), lenB = distance(fb, ends[1]);
  if (lenA < tol || lenB < tol) return { error: 'noNeighbor' };
  const da = { x: ends[0].x - fa.x, y: ends[0].y - fa.y }, db = { x: ends[1].x - fb.x, y: ends[1].y - fb.y };
  if (isArc) {   /* 円弧は、両端で、隣の直線に接している（半径と直線が直角）ものだけ：接していなければ丸めた角ではない */
    const tangent = (e, d, len) => { const rx = e.x - conn.cx, ry = e.y - conn.cy, rl = Math.hypot(rx, ry) || 1; return Math.abs((rx * d.x + ry * d.y) / rl / len) <= 0.02; };
    if (!tangent(ends[0], da, lenA) || !tangent(ends[1], db, lenB)) return { error: 'notTangent' };
  } else if (strict && !(distance(ends[0], ends[1]) <= 0.8 * Math.min(lenA, lenB))) return { error: 'notShort' };
  const den = da.x * db.y - da.y * db.x; if (Math.abs(den) < 1e-9 * lenA * lenB) return { error: 'parallel' };
  const w = { x: fb.x - fa.x, y: fb.y - fa.y }, ta = (w.x * db.y - w.y * db.x) / den, tb = (w.x * da.y - w.y * da.x) / den;   /* C = fa + da·ta = fb + db·tb */
  if (!(ta >= 1 - 1e-6) || !(tb >= 1 - 1e-6)) return { error: 'notCorner' };
  return { C: { x: fa.x + da.x * ta, y: fa.y + da.y * ta }, a: { id: A.l.id, end: A.end, far: fa }, b: { id: B.l.id, end: B.end, far: fb } };
}

/** 点と方向で表した2直線から交点を返す。平行なら null。 */
function infiniteIntersection(p, v, q, w) {
  const den = cross(v, w);
  if (Math.abs(den) < EPS) return null;
  const t = cross({ x: q.x - p.x, y: q.y - p.y }, w) / den;
  return { x: p.x + t * v.x, y: p.y + t * v.y };
}
/** 点列の符号付き倍面積を返す。Y 下向きの時計回りが正。 */
function signedArea(points) { return points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0); }
/** 点列・距離(mm)・閉フラグからオフセット点列を返す。閉図形は正が外、開図形は正が左。退化は []。交差ループは大きい方を残す簡易処理。 */
export function offsetPolyline(points, d, closed = false, {join='miter', tolerance=0.01} = {}) {
  if (!Number.isFinite(d)) return [];
  /* ほぼ重なった点（0.0001mm 以内）は1つにする：向きの決まらない極小の辺があると、端が逆戻りして（0.07mm ほど）、つなぎ目が「角」に見える（事業主 2026-11-18「何度やっても同じ」：区間の端の点が 0.0000026mm 違いで2つ入っていた） */
  let pts = []; for (const p of points) if (!pts.length || distance(p, pts.at(-1)) > 1e-4) pts.push({ ...p });
  if (closed && pts.length > 1 && distance(pts[0], pts.at(-1)) < 1e-4) pts.pop();
  if (pts.length < (closed ? 3 : 2)) return [];
  const area = closed ? signedArea(pts) : 0;
  if (closed && Math.abs(area) < EPS) return [];
  if (d === 0) return pts;
  const side = closed ? -Math.sign(area) * d : -d;
  const edges = pts.slice(0, closed ? undefined : -1).map((p, i) => {
    const q = pts[(i + 1) % pts.length], len = distance(p, q), v = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    return { p: { x: p.x - v.y * side, y: p.y + v.x * side }, v, len };
  });
  let out = pts.map((p, i) => {
    if (!closed && i === 0) return edges[0].p;
    if (!closed && i === pts.length - 1) { const e = edges.at(-1); return { x: p.x - e.v.y * side, y: p.y + e.v.x * side }; }
    const a = edges[(i - 1 + edges.length) % edges.length], b = edges[i];
    if (join === 'round' && cross(a.v,b.v)*side < -EPS) {
      const start=Math.atan2(a.v.x*side,-a.v.y*side),end=Math.atan2(b.v.x*side,-b.v.y*side);
      const sweep=Math.atan2(Math.sin(end-start),Math.cos(end-start)),r=Math.abs(d);
      const count=Math.max(1,Math.ceil(Math.abs(sweep)/Math.max(1e-5,2*Math.acos(Math.max(-1,1-tolerance/r)))));
      return Array.from({length:count+1},(_,i)=>({x:p.x+r*Math.cos(start+sweep*i/count),y:p.y+r*Math.sin(start+sweep*i/count)}));
    }
    const hit = infiniteIntersection(a.p, a.v, b.p, b.v);
    if (!hit && dot(a.v, b.v) > 0) return b.p;
    // 過大なマイターはベベル結合に置き換える。
    /* 内側の角（曲がる向きとずらす側が同じ）で、辺が距離より短いと、交点が、ずらした辺の範囲の外（手前・向こう）に出て、線が折り返してとげになる。開いた線だけ（閉じた図形は、短い辺が消えるとき、これまでの交点のほうが、ループ除去できれいに収まる）。そのときは交点を使わず、角を切る形にして、下のループ除去に任せる（2026-10-27 事業主の不具合記録：5mm の短い直線＋円弧のつながりを内側へオフセット） */
    const insideCorner = cross(a.v, b.v) * side > EPS, ta = hit ? dot({ x: hit.x - a.p.x, y: hit.y - a.p.y }, a.v) : 0, tb = hit ? dot({ x: hit.x - b.p.x, y: hit.y - b.p.y }, b.v) : 0;
    if (!closed && hit && insideCorner && (ta < -EPS || ta > a.len + EPS || tb < -EPS || tb > b.len + EPS)) return [{ x: p.x - a.v.y * side, y: p.y + a.v.x * side }, b.p];
    if (hit && distance(hit, p) <= Math.abs(d) * 10) return hit;
    return [{ x: p.x - a.v.y * side, y: p.y + a.v.x * side }, b.p];
  }).flat();
  const removeLoops = () => {
    for (let pass = 0; pass < points.length * 2; pass++) {
      let changed = false;
      outer: for (let i = 0; i < out.length - (closed ? 0 : 1); i++) for (let j = i + 2; j < out.length - (closed ? 0 : 1); j++) {
        if (closed && i === 0 && j === out.length - 1) continue;
        const a = out[i], b = out[(i + 1) % out.length], c = out[j], e = out[(j + 1) % out.length];
        const hits = intersections({ type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y }, { type: 'line', x1: c.x, y1: c.y, x2: e.x, y2: e.y });
        if (!hits.length) continue;
        const h = hits[0], outside = [...out.slice(0, i + 1), h, ...out.slice(j + 1)], loop = [h, ...out.slice(i + 1, j + 1)];
        out = closed && Math.abs(signedArea(loop)) > Math.abs(signedArea(outside)) ? loop : outside;
        changed = true; break outer;
      }
      if (!changed) break;
    }
    out = out.filter((p, i) => !i || distance(p, out[i - 1]) > EPS);
  };
  removeLoops();
  if (closed) {
    if (out.length < 3 || signedArea(out) * area <= EPS) return [];
    // 内側で消滅した輪郭（辺を越えて折り返したもの）を拒否する。
    if (d < 0) {
      const near = p => Math.min(...pts.map((q, i) => segmentDistance(q, pts[(i + 1) % pts.length], p))), tooClose = p => near(p) < -d - 1e-7;
      /* 細い出っ張り・切れ込みは、内側へ寄せると、距離が足りない点ができる。その点だけ外して、折り返しを取り除きなおす（事業主 2026-11-18「オフセットが効かない」：外形の右下の細い出っ張りで、全体が作れなかった）。外したあとも、点・辺の中ほどが近すぎれば作らない */
      for (let pass = 0; pass < 4 && out.some(tooClose); pass++) { out = out.filter(p => !tooClose(p)); if (out.length < 3) return []; removeLoops(); if (out.length < 3 || signedArea(out) * area <= EPS) return []; }
      if (out.some(tooClose) || out.some((p, i) => near({ x: (p.x + out[(i + 1) % out.length].x) / 2, y: (p.y + out[(i + 1) % out.length].y) / 2 }) < -d - 2 * tolerance - 1e-6)) return [];   /* 辺の中ほどは、丸めた角（円弧の折れ線）の弦の分だけゆるく見る */
    }
  }
  return out;
}
/** 図形と符号付き距離(mm)から新図形を返す。不成立は null。円・円弧は正が半径増、ベジェは公差0.01mmで平坦化。 */
export function offsetShape(s, d) {
  if (!Number.isFinite(d)) return null;
  if (s.type === 'circle' || s.type === 'arc') return s.r + d > EPS ? { ...s, r: s.r + d } : null;
  if (s.type === 'line') {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    return len > EPS ? translate(s, (s.y2 - s.y1) / len * d, -(s.x2 - s.x1) / len * d) : null;
  }
  if (s.type === 'text' || s.type === 'dimension' || s.type === 'fold' || s.type === 'image') return null;
  const points = s.type === 'bezier' || s.type === 'path' ? flattenShape(s, 0.01) : s.points;
  if (!points) return null;
  const closed = (s.type === 'polyline' || s.type === 'path') && s.closed, result = offsetPolyline(points, d, closed);
  return result.length >= (closed ? 3 : 2) ? { id: s.id, layer: s.layer, type: 'polyline', points: result, closed } : null;
}
/** 連続経路と距離・結合指定から平坦化オフセット図形を返す。不成立は null。 */
export function offsetPath(path,d,options={}) {
  let points=path.items.flatMap((item,i)=>{let ps=flattenShape(item.shape,0.01);if(item.reversed)ps.reverse();return i?ps.slice(1):ps;});
  if(path.reversed)points.reverse();
  points=offsetPolyline(points,d,path.closed,options);
  return points.length >= (path.closed?3:2) ? {type:'polyline',points,closed:path.closed} : null;
}
/** 角度を [0,360) に正規化して返す。 */
function norm(a) { return ((a % 360) + 360) % 360; }
/** 円弧から時計回りの掃引角を返す。同角は長さゼロ、差が360度以上なら全周。 */
export function arcSweep(s) { return Math.abs(s.endDeg - s.startDeg) >= 360 ? 360 : norm(s.endDeg - s.startDeg); }
/** 円／円弧と角度から円周上の点を返す。 */
export function circlePoint(s, deg) { const a = deg * Math.PI / 180; return { x: s.cx + s.r * Math.cos(a), y: s.cy + s.r * Math.sin(a) }; }
/** 円弧と角度から、その角度が掃引範囲内かを返す。 */
function onArc(s, deg) { return norm(deg - s.startDeg) <= arcSweep(s) + EPS; }
/** 3次ベジェとパラメータ t (0..1) から曲線上の点を返す。 */
export function bezierPoint(s, t) {
  const u = 1 - t;
  return { x: u ** 3 * s.x1 + 3 * u * u * t * s.c1x + 3 * u * t * t * s.c2x + t ** 3 * s.x2,
    y: u ** 3 * s.y1 + 3 * u * u * t * s.c1y + 3 * u * t * t * s.c2y + t ** 3 * s.y2 };
}
/** 線分両端と点から、線分までの最短距離を返す。 */
function segmentDistance(a, b, p) {
  const v = { x: b.x - a.x, y: b.y - a.y }, n = dot(v, v);
  const t = n ? Math.max(0, Math.min(1, dot({ x: p.x - a.x, y: p.y - a.y }, v) / n)) : 0;
  return distance(p, { x: a.x + t * v.x, y: a.y + t * v.y });
}
/** 昇べき順の多項式係数と x から値を返す。 */
function evaluate(c, x) { return c.reduceRight((v, a) => v * x + a, 0); }
/** 多項式係数から [0,1] の実根を二分探索で返す（重根も含む）。 */
function roots(c) {
  const scale = Math.max(...c.map(Math.abs));
  if (!scale) return [];
  c = c.map(v => v / scale);
  while (c.length > 1 && Math.abs(c.at(-1)) < 1e-14) c.pop();
  if (c.length === 1) return [];
  if (c.length === 2) { const t = -c[0] / c[1]; return t >= 0 && t <= 1 ? [t] : []; }
  const cuts = [0, ...roots(c.slice(1).map((v, i) => v * (i + 1))), 1].sort((a, b) => a - b);
  const out = cuts.filter(t => Math.abs(evaluate(c, t)) < 1e-12);
  for (let i = 1; i < cuts.length; i++) {
    let lo = cuts[i - 1], hi = cuts[i], f = evaluate(c, lo);
    if (f * evaluate(c, hi) >= 0) continue;
    for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; if (f * evaluate(c, m) > 0) { lo = m; f = evaluate(c, m); } else hi = m; }
    out.push((lo + hi) / 2);
  }
  return out;
}
/** ベジェの一軸の4座標から多項式係数を返す。 */
function coefficients(a, b, c, d) { return [a, 3 * (b - a), 3 * (a - 2 * b + c), -a + 3 * b - 3 * c + d]; }
/** 図形と点から輪郭までの最短距離を返す。ベジェは停留点を数値的に解く。 */
export function distToShape(s, p) {
  if (s.type === 'fold') return distToShape({ ...s, type: 'line' }, p);
  if (s.type === 'image') { const q = rotate(p, -s.angleDeg, s), b = imageBox(s); return Math.max(b.minX - q.x, q.x - b.maxX, b.minY - q.y, q.y - b.maxY, 0); }
  if (s.type === 'path') return Math.min(Infinity, ...pathSegments(s).map(seg => distToShape(seg, p)));
  if (s.type === 'text') { const q = rotate(p, -s.angleDeg, s), b = textBox(s); return Math.max(b.minX - q.x, q.x - b.maxX, b.minY - q.y, q.y - b.maxY, 0); }
  if (s.type === 'dimension') { const d = dimension({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.offset); return segmentDistance(d.a, d.b, p); }
  if (s.type === 'line') return segmentDistance({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, p);
  if (s.type === 'circle') return Math.abs(distance(p, { x: s.cx, y: s.cy }) - s.r);
  if (s.type === 'arc') {
    const a = Math.atan2(p.y - s.cy, p.x - s.cx) * 180 / Math.PI;
    return onArc(s, a) ? Math.abs(distance(p, { x: s.cx, y: s.cy }) - s.r) : Math.min(distance(p, circlePoint(s, s.startDeg)), distance(p, circlePoint(s, s.endDeg)));
  }
  if (s.type === 'polyline') {
    let d = Infinity;
    for (let i = 1; i < s.points.length; i++) d = Math.min(d, segmentDistance(s.points[i - 1], s.points[i], p));
    return s.closed ? Math.min(d, segmentDistance(s.points.at(-1), s.points[0], p)) : d;
  }
  if (s.type === 'bezier') {
    const x = coefficients(s.x1, s.c1x, s.c2x, s.x2), y = coefficients(s.y1, s.c1y, s.c2y, s.y2);
    x[0] -= p.x; y[0] -= p.y;
    const c = Array(6).fill(0);
    for (let i = 0; i < 4; i++) for (let j = 1; j < 4; j++) c[i + j - 1] += j * (x[i] * x[j] + y[i] * y[j]);
    return Math.min(...[0, 1, ...roots(c)].map(t => distance(p, bezierPoint(s, t))));
  }
  return Infinity;
}
/** 図形から端点・各辺中点・中心の点配列を返す。ベジェ中点は t=0.5。 */
export function snapPoints(s) {
  if (s.type === 'fold') return snapPoints({ ...s, type: 'line' });
  if (s.type === 'image') return [];
  if (s.type === 'path') return [...s.nodes.map(n => ({ x: n.x, y: n.y })), ...pathSegments(s).map(seg => seg.type === 'line' ? { x: (seg.x1 + seg.x2) / 2, y: (seg.y1 + seg.y2) / 2 } : bezierPoint(seg, 0.5))];
  if (s.type === 'text') return [{ x: s.x, y: s.y }];
  if (s.type === 'dimension') { const d = dimension({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.offset); return [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, d.a, d.b]; }
  if (s.type === 'circle') return [{ x: s.cx, y: s.cy }];
  if (s.type === 'arc') return [circlePoint(s, s.startDeg), circlePoint(s, s.endDeg), circlePoint(s, s.startDeg + arcSweep(s) / 2), { x: s.cx, y: s.cy }];
  if (s.type === 'bezier') return [{ x: s.x1, y: s.y1 }, bezierPoint(s, 0.5), { x: s.x2, y: s.y2 }];
  const pts = s.type === 'line' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] : s.points;
  const out = pts.map(p => ({ ...p }));
  for (let i = 0; i < pts.length - (s.closed ? 0 : 1); i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); }
  return out;
}
/** 2ベクトルから2次元外積のスカラー値を返す。 */
function cross(a, b) { return a.x * b.y - a.y * b.x; }
/** 線分／円の2図形から有限交点配列を返す。重なる線分は重複区間の端、同一円は空配列。 */
export function intersections(a, b) {
  if (!['line', 'circle'].includes(a.type) || !['line', 'circle'].includes(b.type)) return [];
  if (a.type === 'circle' && b.type === 'line') return intersections(b, a);
  if (a.type === 'line') {
    const p = { x: a.x1, y: a.y1 }, q = { x: a.x2, y: a.y2 }, v = { x: q.x - p.x, y: q.y - p.y }, n = dot(v, v);
    if (n < EPS * EPS) return distToShape(b, p) < EPS ? [p] : [];
    if (b.type === 'line') {
      const r = { x: b.x1, y: b.y1 }, z = { x: b.x2, y: b.y2 }, w = { x: z.x - r.x, y: z.y - r.y }, d = { x: r.x - p.x, y: r.y - p.y }, k = cross(v, w);
      if (Math.abs(k) < EPS) return [p, q, r, z].filter((pt, i, all) => distToShape(a, pt) < EPS && distToShape(b, pt) < EPS && !all.slice(0, i).some(x => distance(x, pt) < EPS));
      const t = cross(d, w) / k, u = cross(d, v) / k;
      return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS ? [{ x: p.x + t * v.x, y: p.y + t * v.y }] : [];
    }
    const d = { x: p.x - b.cx, y: p.y - b.cy }, t = -dot(v, d) / n;
    const h = b.r ** 2 - ((d.x + t * v.x) ** 2 + (d.y + t * v.y) ** 2);
    if (h < -EPS) return [];
    const dt = Math.sqrt(Math.max(0, h) / n);
    return (dt < EPS ? [t] : [t - dt, t + dt]).filter(u => u >= -EPS && u <= 1 + EPS).map(u => ({ x: p.x + u * v.x, y: p.y + u * v.y }));
  }
  const d = Math.hypot(b.cx - a.cx, b.cy - a.cy);
  if (d < EPS || d > a.r + b.r + EPS || d < Math.abs(a.r - b.r) - EPS) return [];
  const l = (a.r ** 2 - b.r ** 2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a.r ** 2 - l * l));
  const vx = (b.cx - a.cx) / d, vy = (b.cy - a.cy) / d, p = { x: a.cx + l * vx, y: a.cy + l * vy };
  return h < EPS ? [p] : [{ x: p.x - h * vy, y: p.y + h * vx }, { x: p.x + h * vy, y: p.y - h * vx }];
}
/** 点配列から {minX,minY,maxX,maxY} を返す。空は null。 */
function bounds(pts) { return pts.reduce((b, p) => b ? { minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x), maxY: Math.max(b.maxY, p.y) } : { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }, null); }
/** 図形から厳密な軸平行 bbox を返す（ベジェ極値は数値計算）。 */
export function bboxOf(s) {
  if (s.type === 'fold') return bboxOf({ ...s, type: 'line' });
  if (s.type === 'image') { const b = imageBox(s); return bounds([{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map(p => rotate(p, s.angleDeg, s))); }
  if (s.type === 'path') return bounds(pathSegments(s).flatMap(seg => { const b = bboxOf(seg); return [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]; }).concat(s.nodes.map(n => ({ x: n.x, y: n.y }))));
  if (s.type === 'text') { const b = textBox(s); return bounds([{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map(p => rotate(p, s.angleDeg, s))); }
  if (s.type === 'dimension') return bounds(snapPoints(s));
  if (s.type === 'circle') return { minX: s.cx - s.r, minY: s.cy - s.r, maxX: s.cx + s.r, maxY: s.cy + s.r };
  if (s.type === 'arc') return bounds([s.startDeg, s.endDeg, ...[0, 90, 180, 270].filter(a => onArc(s, a))].map(a => circlePoint(s, a)));
  if (s.type === 'bezier') {
    const ts = [0, 1];
    for (const axis of ['x', 'y']) { const c = coefficients(s[axis + '1'], s['c1' + axis], s['c2' + axis], s[axis + '2']); ts.push(...roots(c.slice(1).map((v, i) => v * (i + 1)))); }
    return bounds(ts.map(t => bezierPoint(s, t)));
  }
  return bounds(s.type === 'polyline' ? s.points : [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]);
}
/** 文書の全図形と穴の実寸輪郭から bbox を返す。空文書は null。工具のない穴は中心のみ。 */
export function bboxOfDoc(doc) { return bounds([...doc.shapes.flatMap(s => { const b = bboxOf(s); return [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.maxY }]; }), ...doc.holes.flatMap(h=>{
  const a=doc.tools && holeAppearance(h,doc);if(!a)return [h];
  if(a.kind==='circle'||a.kind==='dot')return [{x:h.x-a.width/2,y:h.y-a.width/2},{x:h.x+a.width/2,y:h.y+a.width/2}];
  const pts=a.kind==='diamond'?[{x:-a.width/2,y:0},{x:a.width/2,y:0},{x:0,y:-a.height/2},{x:0,y:a.height/2}]:[{x:-a.width/2,y:-a.height/2},{x:a.width/2,y:-a.height/2},{x:a.width/2,y:a.height/2},{x:-a.width/2,y:a.height/2}];
  return pts.map(p=>{const q=rotate(p,h.angleDeg);return {x:q.x+h.x,y:q.y+h.y};});
})]); }
/** 図形の色（5色のみ）と線種（2種のみ）。どちらも省略可（既定の見た目を使う）。 */
export const SHAPE_COLORS = ['blue', 'green', 'red', 'white', 'yellow'];
export const LINE_STYLES = ['solid', 'dashed'];
/** 新しい独立した version:8 の mm 文書を返す。副作用なし。既定レイヤーは型紙・金具・ガイド（名前が id と同じときは UI 側で翻訳する）。parts＝部品（厚み）、seams＝縫い合わせ線。 */
export function newDoc() { return { version: 8, unit: 'mm', shapes: [], holes: [], paths: [], parts: [], seams: [], mark: 'tool', dotD: 2, layers: [{ id: 'pattern', name: 'pattern', visible: true, locked: false }, { id: 'hardware', name: 'hardware', visible: true, locked: false }, { id: 'guide', name: 'guide', visible: true, locked: false }], tools: [] }; }
/** 任意の JSON 値を受け取り、文書構造・有限数・ID参照が正しい場合 true を返す。入力は変更しない。 */
export function validateDoc(d) {
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const id = x => typeof x === 'string' && x.length > 0;
  const nums = (x, keys) => keys.every(k => Number.isFinite(x[k]));
  const unique = xs => xs.every(x => obj(x) && id(x.id)) && new Set(xs.map(x => x.id)).size === xs.length;
  if (!obj(d) || d.version !== 8 || d.unit !== 'mm' || !['shapes', 'holes', 'layers', 'tools', 'paths', 'parts', 'seams'].every(k => Array.isArray(d[k]) && unique(d[k])) || !d.layers.length) return false;
  const partIds = new Set(d.parts.map(p => p.id));
  if (!d.parts.every(p => typeof p.name === 'string' && Number.isFinite(p.thickness) && p.thickness >= 0 && Array.isArray(p.shapeIds) && p.shapeIds.every(id => d.shapes.some(s => s.id === id)) && (p.skive === undefined || (Array.isArray(p.skive) && p.skive.every(k => obj(k) && Number.isFinite(k.toThickness) && k.toThickness >= 0))))) return false;
  if (!d.shapes.every(s => s.type !== 'fold' || (nums(s, ['x1', 'y1', 'x2', 'y2', 'angleDeg']) && typeof s.inner === 'boolean' && (s.partId === null || s.partId === undefined || partIds.has(s.partId))))) return false;
  if (!d.seams.every(m => obj(m.a) && obj(m.b) && ['butt', 'overlap', 'felled'].includes(m.style) && typeof m.reversed === 'boolean' && [m.a, m.b].every(side => d.paths.some(p => p.id === side.pathId) && nums(side, ['from', 'to']) && side.from >= 0 && side.to >= side.from))) return false;
  if (!d.layers.every(l => typeof l.name === 'string' && typeof l.visible === 'boolean' && typeof l.locked === 'boolean')) return false;
  const texOk = x => x.texture === undefined || x.texture === null || (typeof x.texture === 'string' && x.texture.length > 0 && x.texture.length <= 40); /* 革の質感（テクスチャ）の id。部品にも図形にも付けられる（図形の指定が優先） */
  if (!d.shapes.every(x => x.groupId === undefined || (typeof x.groupId === 'string' && x.groupId.length > 0 && x.groupId.length <= 40))) return false; /* グループ（同じ groupId の図形をまとめて扱う） */
  if (!d.parts.every(texOk) || !d.shapes.every(texOk) || (d.textureMm !== undefined && d.textureMm !== null && !(Number.isFinite(d.textureMm) && d.textureMm > 0))) return false;
  const leatherOk = x => x.leather === undefined || x.leather === null || /^#[0-9a-fA-F]{6}$/.test(String(x.leather)), leatherGroupOk = x => x.leatherGroup === undefined || x.leatherGroup === null || (typeof x.leatherGroup === 'string' && x.leatherGroup.length > 0 && x.leatherGroup.length <= 40); /* 型紙に直接付けた革色（部品を作らなくても塗れる・2026-10-18）と、端がつながった線の一周をまとめる印 */
  if (!d.shapes.every(x => leatherOk(x) && leatherGroupOk(x) && (x.metalGroup === undefined || x.metalGroup === null || (typeof x.metalGroup === 'string' && x.metalGroup.length > 0 && x.metalGroup.length <= 40)) && (x.metalStyle === undefined || x.metalStyle === 'linear' || x.metalStyle === 'radial') && (x.thick === undefined || x.thick === null || (Number.isFinite(x.thick) && x.thick > 0 && x.thick <= 20)))) return false;   /* thick＝型紙の革の厚み（mm・0 より大きく 20 まで・2026-12-08） */ /* 金属の色の、線の一周のまとまり・光沢の形（帯・放射） */
  const ringOk = r => Array.isArray(r) && r.length >= 3 && r.length <= 20000 && r.every(q => obj(q) && Number.isFinite(q.x) && Number.isFinite(q.y));
  const fillOk = f => obj(f) && id(f.id) && f.id.length <= 40 && ringOk(f.points) && Array.isArray(f.holes ?? []) && (f.holes ?? []).length <= 500 && (f.holes ?? []).every(ringOk) && Array.isArray(f.ids) && f.ids.length <= 5000 && f.ids.every(x => typeof x === 'string') && (f.clear === true ? (f.leather === undefined && f.texture === undefined && f.metal === undefined) : (((typeof f.leather === 'string' && /^#[0-9a-fA-F]{6}$/.test(f.leather)) || (typeof f.texture === 'string' && f.texture.length > 0 && f.texture.length <= 40)) !== (typeof f.metal === 'string' && f.metal.length > 0 && f.metal.length <= 20))) && (f.texture === undefined || (typeof f.texture === 'string' && f.texture.length > 0 && f.texture.length <= 40)) && (f.area === undefined || Number.isFinite(f.area)) && (f.style === undefined || f.style === 'linear' || f.style === 'radial');   /* 領域の塗り（線で囲まれた場所・2026-10-18）：金属の色か、（革色・質感）のどちらか */
  if (!(d.fills === undefined || (Array.isArray(d.fills) && d.fills.length <= 2000 && d.fills.every(fillOk)))) return false;
  if (!(d.dupHidden === undefined || (Array.isArray(d.dupHidden) && d.dupHidden.length <= 5000 && d.dupHidden.every(x => typeof x === 'string' && x.length > 0 && x.length <= 20000)))) return false;   /* 「×」で消した重なりの警告（図形 id を + でつないだ文字・2026-12-05） */
  /* 格子の記録（doc.grids・2026-10-23）：「格子を作る」ごとに、枠・できた図形・経路・動かした外周の穴の元の位置・設定を残す。パッチの線や枠を選ぶと、その格子だけを、設定を変えて作りなおせる */
  const strIds = a => Array.isArray(a) && a.length <= 20000 && a.every(x => typeof x === 'string' && x.length > 0 && x.length <= 40);
  const gridOk = g => obj(g) && id(g.id) && g.id.length <= 40 && strIds(g.frameIds) && strIds(g.ids) && strIds(g.pieceIds) && strIds(g.pathIds) && (g.restore === undefined || (Array.isArray(g.restore) && g.restore.length <= 5000 && g.restore.every(r => obj(r) && id(r.id) && Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.s) && Number.isFinite(r.angleDeg)))) && obj(g.settings) && obj(g.settings.fields) && obj(g.settings.checks) && Object.values(g.settings.fields).every(v => typeof v === 'string' && v.length <= 80) && Object.values(g.settings.checks).every(v => typeof v === 'boolean');
  if (!(d.grids === undefined || (Array.isArray(d.grids) && d.grids.length <= 200 && d.grids.every(gridOk)))) return false;
  const layers = new Set(d.layers.map(l => l.id)), shapes = new Set(d.shapes.map(s => s.id)), tools = new Set(d.tools.map(t => t.id));
  if (!d.shapes.every(s => {
    if (!layers.has(s.layer)) return false;
    if (s.color != null && !SHAPE_COLORS.includes(s.color)) return false;
    if (s.lineStyle != null && !LINE_STYLES.includes(s.lineStyle)) return false;
    if (s.zipper !== undefined && !zipperOk(s.zipper)) return false;   /* ファスナーの印（号数・見え方・開け具合） */
    if (s.type === 'line' || s.type === 'fold') return nums(s, ['x1', 'y1', 'x2', 'y2']);
    if (s.type === 'circle' || s.type === 'arc') return nums(s, ['cx', 'cy', 'r']) && s.r > 0 && (s.type === 'circle' || nums(s, ['startDeg', 'endDeg']));
    if (s.type === 'bezier') return nums(s, ['x1', 'y1', 'c1x', 'c1y', 'c2x', 'c2y', 'x2', 'y2']);
    if (s.type === 'path') return Array.isArray(s.nodes) && s.nodes.length >= (s.closed ? 3 : 2) && typeof s.closed === 'boolean' && s.nodes.every(n => obj(n) && nums(n, ['x', 'y', 'inX', 'inY', 'outX', 'outY']) && typeof n.smooth === 'boolean');
    if (s.type === 'text') return nums(s, ['x', 'y', 'sizeMm', 'angleDeg']) && s.sizeMm > 0 && typeof s.text === 'string' && s.text.length > 0 && s.text.length <= 1000;
    if (s.type === 'dimension') return nums(s, ['x1', 'y1', 'x2', 'y2', 'offset']);
    if (s.type === 'image') return nums(s, ['x', 'y', 'wMm', 'hMm', 'angleDeg', 'opacity']) && s.wMm > 0 && s.hMm > 0 && s.opacity >= 0 && s.opacity <= 1 && typeof s.imageId === 'string' && s.imageId.length > 0;
    return s.type === 'polyline' && Array.isArray(s.points) && s.points.length >= (s.closed ? 3 : 2) && typeof s.closed === 'boolean' && s.points.every(p => obj(p) && nums(p, ['x', 'y']));
  })) return false;
  if (d.calcMemos !== undefined && !(Array.isArray(d.calcMemos) && d.calcMemos.length <= 500 && unique(d.calcMemos) && d.calcMemos.every(m => typeof m.expr === 'string' && m.expr.length <= 300 && Number.isFinite(m.result) && typeof m.note === 'string' && m.note.length <= 500))) return false; /* 計算メモ（式・結果・コメント）。無くてもよい */
  const mark = m => ['tool','diamond','dot','circle','slit'].includes(m);
  if (!mark(d.mark) || !Number.isFinite(d.dotD) || d.dotD <= 0) return false;
  if (!d.tools.every(t => typeof t.name === 'string' && ['diamond', 'european', 'round', 'flat'].includes(t.kind) && nums(t, ['pitch', 'holeW', 'holeH', 'holeD', 'angleDeg']) && t.pitch > 0 && t.holeW > 0 && t.holeH > 0 && t.holeD > 0 && Number.isInteger(t.teeth) && t.teeth > 0 && t.teeth <= 1000 && mark(t.mark))) return false;
  if (!d.paths.every(p => Array.isArray(p.shapeIds) && p.shapeIds.length && new Set(p.shapeIds).size === p.shapeIds.length && p.shapeIds.every(id => shapes.has(id)) && typeof p.reversed === 'boolean' && typeof p.closed === 'boolean' && mark(p.mark) && Array.isArray(p.segments) && p.segments.every(s => obj(s) && nums(s,['from','to','pitch']) && s.from >= 0 && s.to >= s.from && s.pitch > 0 && tools.has(s.toolId) && ['fixed','variable','equal','manual'].includes(s.mode)))) return false;
  const lengths=new Map();
  for(const p of d.paths){const route=resolvePath(d,p);if(!route||route.closed!==p.closed)return false;const len=arcLength(route);lengths.set(p.id,len);if(p.segments.some(s=>s.to>len+1e-6))return false;}
  return d.holes.every(h => nums(h, ['x', 'y', 'angleDeg', 's']) && h.s >= 0 && h.s <= lengths.get(h.pathId)+1e-6 && tools.has(h.toolId) && d.paths.some(p => p.id === h.pathId) && mark(h.mark));
}

/** 検査（validateDoc）に通らない図面から、通らない物だけを外して、残りを読めるようにする（事業主 2026-12-20「利用状況を踏まえ改善すべき機能」：利用モニタで「前回の続きを読めませんでした」が7日で3回。1つの線の不整合で、図面全体を読めなくしていた）。
 *  図形・穴・経路・塗りなどを1つずつ、いまの検査そのもので確かめる（検査の決まりを二重に書かない）。外した数を dropped に返す。直せないとき（版・単位が違う・何も残らない）は null。入力は変更しない。 */
export function salvageDoc(src) {
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!obj(src) || src.version !== 8 || src.unit !== 'mm') return null;
  if (validateDoc(src)) return { doc: src, dropped: {} };
  let d; try { d = JSON.parse(JSON.stringify(src)); } catch { return null; }
  const dropped = {}, drop = (k, n) => { if (n > 0) dropped[k] = (dropped[k] || 0) + n; };
  const arr = x => Array.isArray(x) ? x : [];
  const uniq = (xs, k) => { const seen = new Set(), out = []; for (const x of arr(xs)) { if (!obj(x) || typeof x.id !== 'string' || !x.id || seen.has(x.id)) continue; seen.add(x.id); out.push(x); } drop(k, arr(xs).length - out.length); return out; };
  const base = () => ({ version: 8, unit: 'mm', shapes: [], holes: [], paths: [], parts: [], seams: [], layers: d.layers, tools: d.tools, mark: d.mark, dotD: d.dotD });
  const keep = (xs, k, test) => { const out = xs.filter(x => { try { return test(x); } catch { return false; } }); drop(k, xs.length - out.length); return out; };
  if (!['tool', 'diamond', 'dot', 'circle', 'slit'].includes(d.mark)) { d.mark = 'tool'; drop('settings', 1); }
  if (!Number.isFinite(d.dotD) || d.dotD <= 0) { d.dotD = 2; drop('settings', 1); }
  if (d.textureMm !== undefined && d.textureMm !== null && !(Number.isFinite(d.textureMm) && d.textureMm > 0)) { delete d.textureMm; drop('settings', 1); }
  d.layers = keep(uniq(d.layers, 'layers'), 'layers', l => typeof l.name === 'string' && typeof l.visible === 'boolean' && typeof l.locked === 'boolean');
  if (!d.layers.length) d.layers = newDoc().layers;
  d.tools = []; d.tools = keep(uniq(src.tools, 'tools'), 'tools', t => validateDoc({ ...base(), tools: [t] }));
  const parts = keep(uniq(src.parts, 'parts'), 'parts', p => validateDoc({ ...base(), parts: [{ ...p, shapeIds: [] }] }));
  const emptyParts = parts.map(p => ({ ...p, shapeIds: [] }));
  d.shapes = keep(uniq(src.shapes, 'shapes'), 'shapes', s => validateDoc({ ...base(), parts: emptyParts, shapes: [s] }));
  const shapeIds = new Set(d.shapes.map(s => s.id));
  d.parts = parts.map(p => { const ids = arr(p.shapeIds).filter(id => shapeIds.has(id)); drop('partLinks', arr(p.shapeIds).length - ids.length); return { ...p, shapeIds: ids }; });
  d.paths = keep(uniq(src.paths, 'paths'), 'paths', p => validateDoc({ ...base(), parts: emptyParts, shapes: d.shapes.filter(s => arr(p.shapeIds).includes(s.id)), paths: [p] }));
  const pathById = new Map(d.paths.map(p => [p.id, p]));
  d.holes = keep(uniq(src.holes, 'holes'), 'holes', h => { const p = pathById.get(h.pathId); return !!p && validateDoc({ ...base(), parts: emptyParts, shapes: d.shapes.filter(s => p.shapeIds.includes(s.id)), paths: [p], holes: [h] }); });
  d.seams = keep(uniq(src.seams, 'seams'), 'seams', m => validateDoc({ ...base(), parts: emptyParts, shapes: d.shapes, paths: d.paths.filter(p => p.id === m?.a?.pathId || p.id === m?.b?.pathId), seams: [m] }));
  for (const [k, max] of [['fills', 2000], ['grids', 200], ['calcMemos', 500]]) {
    if (src[k] === undefined) continue;
    if (!Array.isArray(src[k])) { delete d[k]; drop(k, 1); continue; }
    d[k] = keep(k === 'calcMemos' ? uniq(src[k], k) : arr(src[k]), k, x => validateDoc({ ...base(), [k]: [x] })).slice(0, max);
  }
  if (d.dupHidden !== undefined) { const ok = Array.isArray(d.dupHidden) ? d.dupHidden.filter(x => typeof x === 'string' && x.length > 0 && x.length <= 20000).slice(0, 5000) : []; drop('dupHidden', arr(d.dupHidden).length - ok.length); d.dupHidden = ok; }
  if (!d.shapes.length || !validateDoc(d)) return null;
  return { doc: d, dropped };
}
/** 直せる不整合を直す（図面を書き換える・直した数を返す）。いまは、経路の「閉じている」を実際の線に合わせる：区間選択で線を切り分けたあと、新しい経路が元の印を引き継いで、検査に通らず読み込めなくなった図面を直す（2026-10-16 不具合記録）。読み込み（migrateDoc）と保存の前に使う。 */
/** 宙に浮いた塗り：囲む図形（ids）の上に、塗りの境目（頂点・辺の真ん中）が1点も乗っていない塗り（事業主 2026-10-25「右の図面はどうやって消せばいいですか？」：図形を消すと、塗りだけが残り、同じ番号の図形が作り直されると、古い塗りが元の位置に幽霊のように残った。選べないので消せない）。
 *  囲む図形が1つでも残っていて、境目がどれかの図形から 0.6mm 以内にあれば、正しい塗り。曲線の塗りは、頂点が図形の上にあるので、これで足りる。 */
export function fillDetached(f, shapesById) {
  const shapes = (Array.isArray(f?.ids) ? f.ids : []).map(id => shapesById.get(id)).filter(Boolean); if (!shapes.length) return false;   /* 図形が1つも無い塗りは、別の掃除が消す */
  const rings = [Array.isArray(f.points) ? f.points : [], ...(Array.isArray(f.holes) ? f.holes : [])]; let probes = 0;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const q = ring[i], r = ring[(i + 1) % ring.length]; if (!Number.isFinite(q?.x) || !Number.isFinite(q?.y)) continue; probes++;
    const mid = { x: (q.x + (r?.x ?? q.x)) / 2, y: (q.y + (r?.y ?? q.y)) / 2 };
    for (const s of shapes) { let d1 = Infinity; try { d1 = Math.min(distToShape(s, q), distToShape(s, mid)); } catch { return false; } if (d1 < 0.6) return false; }   /* 計算できない図形は、消さない */
  }
  return probes >= 3;
}
/** 革を塗っていない線（事業主 2026-12-07「色の塗り忘れ警告も必要」・オーダー進捗で型紙から革の使用量を読むため）。
 *  数える線：見えている層の線（補助線・印・断面・金具の層、文字・寸法・画像は数えない）。
 *  塗ってある＝どれかの塗りの囲む図形（ids）に入っている／塗りの外周か穴の縁から 0.6mm 以内／塗りの中（穴の中は除く）にある。
 *  返すのは、塗っていない線の一覧（同じ形を別の層に重ねて描いた線も、それぞれ数える）。 */
export function unpaintedShapes(d) {
  const skip = new Set(['guide', 'marks', 'section', 'hardware']), hidden = new Set((d?.layers || []).filter(l => l && l.visible === false).map(l => l.id));
  const fills = (Array.isArray(d?.fills) ? d.fills : []).filter(f => f && Array.isArray(f.points) && f.points.length > 2);
  const inIds = new Set(fills.flatMap(f => Array.isArray(f.ids) ? f.ids : []));
  const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  const nearRing = (p, r) => { for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0; if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < 0.6) return true; } return false; };
  const painted = p => fills.some(f => { const rings = [f.points, ...(Array.isArray(f.holes) ? f.holes : [])]; if (rings.some(r => Array.isArray(r) && nearRing(p, r))) return true; return inRing(p, f.points) && !(f.holes || []).some(h => Array.isArray(h) && h.length > 2 && inRing(p, h)); });
  return (Array.isArray(d?.shapes) ? d.shapes : []).filter(s => {
    if (!s || skip.has(s.layer) || hidden.has(s.layer) || s.type === 'text' || s.type === 'dimension' || s.type === 'image') return false;
    if (inIds.has(s.id)) return false;
    let pts; try { pts = flattenShape(s, 0.5); } catch { return false; }
    if (!pts.length) return false;
    const probe = pts.length > 2 ? [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]] : [pts[0], { x: (pts[0].x + pts[pts.length - 1].x) / 2, y: (pts[0].y + pts[pts.length - 1].y) / 2 }, pts[pts.length - 1]];
    return !probe.some(painted);
  });
}
/** 図面を開くとき（ファイル・前回の続き）に、宙に浮いた塗りを消す。元に戻す・やり直しの途中の図面には使わない（図形を動かした直後の、まだ取り直していない塗りを消してしまうため）。消した数を返す。 */
export function dropDetachedFills(d) {
  if (!Array.isArray(d?.fills) || !Array.isArray(d?.shapes)) return 0; const byId = new Map(d.shapes.map(s => [s.id, s])), keep = d.fills.filter(f => !fillDetached(f, byId)), n = d.fills.length - keep.length;
  if (n) d.fills = keep; return n;
}
/** 寸法線の層（事業主 2026-12-07「まとめて寸法いれたものは表示切替区分がガイドに含まれる。寸法なので修正して」・決定A：まとめて寸法も手で入れる寸法も「寸法」の層）。無ければガイドのすぐ後ろに作る。 */
export const DIM_LAYER = 'dims';
export function ensureDimLayer(d, visible = true) { if (!Array.isArray(d?.layers)) return null; let l = d.layers.find(x => x.id === DIM_LAYER); if (!l) { const gi = d.layers.findIndex(x => x.id === 'guide'); l = { id: DIM_LAYER, name: DIM_LAYER, visible: !!visible, locked: false }; d.layers.splice(gi >= 0 ? gi + 1 : d.layers.length, 0, l); } return l; }
/** 柄の層（事業主 2026-12-08「パッチワークと併せて専用レイヤーに」・決定A：1つにまとめる）。イントレチャートの切り込みと、パッチワークのカット線（ひし形のピース・ランダムの青い線）を入れる。
 *  枠と縫い目だけを反転コピーするとき、この層を隠すか鍵をかければ、柄が付いてこない。無ければ型紙のすぐ後ろ（型紙が無ければ最後）に作る。縫い線（点線）と縫い穴は、今までどおりガイド。前からある図面は動かさない。 */
export const DECOR_LAYER = 'decor';
export function ensureDecorLayer(d) { if (!Array.isArray(d?.layers)) return null; let l = d.layers.find(x => x.id === DECOR_LAYER); if (!l) { const pi = d.layers.findIndex(x => x.id === 'pattern'); l = { id: DECOR_LAYER, name: DECOR_LAYER, visible: true, locked: false }; d.layers.splice(pi >= 0 ? pi + 1 : d.layers.length, 0, l); } return l; }
/** 消えた層を指したままの補助の線（holeLink）を、層 to へ移す（2026-12-26：.lcc の菱目がつながっている層を消すと、残した補助の線の層だけが無くなり、検査に通らず保存できなくなった）。
 *  ふだんは、.lcc の取り込みが補助の線を置くのと同じガイドへ。ガイドが無ければ作る。目に見える線の層は、ここでは決めない。移した数を返す。 */
export function rehomeHoleLinks(d, to = 'guide') {
  if (!Array.isArray(d?.layers) || !Array.isArray(d?.shapes)) return 0;
  const has = new Set(d.layers.map(l => l?.id)), lost = d.shapes.filter(s => s?.holeLink && !has.has(s.layer)); if (!lost.length) return 0;
  if (!has.has(to)) d.layers.push({ id: to, name: to, visible: true, locked: false });
  for (const s of lost) s.layer = to; return lost.length;
}
export function healDoc(d) {
  let fixed = 0; if (!d || !Array.isArray(d.paths) || !Array.isArray(d.shapes)) return fixed;
  fixed += rehomeHoleLinks(d);
  { /* ガイドの層にある寸法線を「寸法」の層へ（2026-12-07 決定A）。寸法の層の表示は、それまでのガイドの表示に合わせる（隠していた寸法が急に出ないように） */
    const dims = d.shapes.filter(s => s && s.type === 'dimension' && s.layer === 'guide');
    if (dims.length && Array.isArray(d.layers)) { const g = d.layers.find(l => l.id === 'guide'); ensureDimLayer(d, g ? g.visible !== false : true); for (const s of dims) { s.layer = DIM_LAYER; fixed++; } }
  }
  { /* 以前の平面図のリフィル（ガイド層の青い実線・穴の〇・白い紙）を「部品」層へ（事業主 2026-11-05「リフィルはガイドではなく部品の方がいい」：統合より前に作った平面図はガイド層に残っていた）。点線の目安・文字・寸法はそのまま */
    const isOldRefill = s => s && s.foldFlat === 'fd' && s.layer === 'guide' && s.color === 'blue' && s.lineStyle !== 'dashed' && !['text', 'dimension', 'image', 'fold'].includes(s.type);
    const paper = Array.isArray(d.fills) ? d.fills.filter(f => f && f.foldFlat === 'fd' && (f.layer === 'guide' || f.layer === 'parts') && f.leather === '#FFFFFF') : [], paperIds = new Set(paper.flatMap(f => Array.isArray(f.ids) ? f.ids : []));
    const isOldFrame = s => s && s.foldFlat === 'fd' && s.layer === 'guide' && s.color === 'blue' && s.lineStyle === 'dashed' && s.type === 'line' && paperIds.has(s.id);   /* 部品の無い規格のリフィルの枠（点線）：白い紙が囲んでいる4辺は、点線の目安ではなくリフィルそのもの（2026-11-06） */
    const moving = d.shapes.filter(s => isOldRefill(s) || isOldFrame(s)), movingPaper = paper.filter(f => f.layer === 'guide');
    if ((moving.length || movingPaper.length) && Array.isArray(d.layers)) {
      if (!d.layers.some(l => l.id === 'parts')) d.layers.splice(Math.min(1, d.layers.length), 0, { id: 'parts', name: 'parts', visible: true, locked: false });
      for (const s of moving) { s.layer = 'parts'; fixed++; } for (const f of movingPaper) { f.layer = 'parts'; fixed++; }
    }
  }
  { /* 穴の位置（や区間の終わり）が、線の長さをわずかに超えている図面（線を短くしたり、つなぎ直したあとに、端の穴が 0.002mm はみ出した・事業主 2026-11-17：駒合わせの縫い線で、検査に通らず「前回の続きを読めませんでした」になり、127 図形の作業が読めなくなった）。0.5mm 以内のはみ出しは、端の穴として線の長さに合わせる（それ以上は、本当に食い違っているので触らない） */
    const lens = new Map(); for (const p of d.paths) { try { const route = resolvePath(d, p); if (route && typeof route.closed === 'boolean') lens.set(p.id, arcLength(route)); } catch { /* 経路が作れない図面は、ここでは触らない */ } }
    const near = (v, L) => Number.isFinite(v) && Number.isFinite(L) && v > L + 1e-6 && v - L <= 0.5;
    for (const h of Array.isArray(d.holes) ? d.holes : []) { const L = lens.get(h.pathId); if (near(h.s, L)) { h.s = L; fixed++; } }
    for (const p of d.paths) { const L = lens.get(p.id); for (const sg of Array.isArray(p.segments) ? p.segments : []) if (near(sg?.to, L)) { sg.to = L; fixed++; } }
  }
  { /* 部品が、消えた図形を指したままの図面（どこかの消し方で、部品の掃除が漏れた・2026-10-18）：検査に通らず、色の変更・保存・「前回の続き」が止まる。消えた図形を、部品の中身から外す */
    const ids = new Set(d.shapes.map(s => s.id)); for (const p of Array.isArray(d.parts) ? d.parts : []) if (Array.isArray(p.shapeIds) && p.shapeIds.some(id => !ids.has(id))) { p.shapeIds = p.shapeIds.filter(id => ids.has(id)); fixed++; }
  }
  { /* 領域の塗り：囲む図形が全部消えた塗りは、掃除で消す（2026-10-18） */
    const ids = new Set(d.shapes.map(s => s.id)); if (Array.isArray(d.fills)) { const keep = d.fills.filter(f => Array.isArray(f?.ids) && f.ids.some(id => ids.has(id))); if (keep.length !== d.fills.length) { fixed += d.fills.length - keep.length; d.fills = keep; } }
    if (Array.isArray(d.grids)) { const keep = d.grids.filter(g => Array.isArray(g?.pieceIds) && g.pieceIds.some(id => ids.has(id))); if (keep.length !== d.grids.length) { fixed += d.grids.length - keep.length; d.grids = keep; } }   /* 格子の記録：ピースが全部消えた格子は、記録も消す */
  }
  { /* 同じ id の経路が2つ以上ある図面（つなぎ目を越えて新しい2本に打ったときの不具合・2026-10-17）：2つ目以降に新しい id を付け、同じ id の菱目は、いちばん近い経路に付け直す（経路の上の位置 s も取り直す） */
    const seen = new Map(); for (const p of d.paths) { if (!seen.has(p.id)) seen.set(p.id, []); seen.get(p.id).push(p); }
    for (const [id, list] of seen) {
      if (list.length < 2) continue; const used = new Set(d.paths.map(p => p.id)); let n = 1; const fresh = () => { while (used.has('p' + n)) n++; used.add('p' + n); return 'p' + n; };
      const routes = list.map((p, i) => { if (i > 0) p.id = fresh(); let route = null; try { route = resolvePath(d, p); } catch { route = null; } return { p, route }; });
      for (const h of (d.holes || []).filter(h => h.pathId === id)) {
        let best = null, bd = Infinity; for (const r of routes) { if (!r.route) continue; const pr = projectOnPath(r.route, h), dist = distance(pr, h); if (dist < bd) { bd = dist; best = { r, pr }; } }
        if (best) { h.pathId = best.r.p.id; h.s = best.pr.s; }
      }
      fixed++;
    }
  }
  { /* 点が2つの閉じた曲線（ロゴの部品の小さな輪郭など）：検査は閉じた曲線に3点以上を求めるので、図面ごと読めず、「前回の続き」も捨てられた（事業主 2026-11-07「更新ボタン押したらいきなりデータが全部消えた」）。
       閉じる側の曲線（最後の点→最初の点）を真ん中で2つに分けて、点を1つ足す（形は変わらない） */
    const fin = v => Number.isFinite(v), mixP = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    for (const s of d.shapes) {
      if (!s || s.type !== 'path' || s.closed !== true || !Array.isArray(s.nodes) || s.nodes.length !== 2) continue;
      const a = s.nodes[1], b = s.nodes[0]; if (![a.x, a.y, a.outX, a.outY, b.x, b.y, b.inX, b.inY].every(fin)) continue;
      const p0 = { x: a.x, y: a.y }, p1 = { x: a.outX, y: a.outY }, p2 = { x: b.inX, y: b.inY }, p3 = { x: b.x, y: b.y };
      const q0 = mixP(p0, p1), q1 = mixP(p1, p2), q2 = mixP(p2, p3), r0 = mixP(q0, q1), r1 = mixP(q1, q2), m = mixP(r0, r1);
      a.outX = q0.x; a.outY = q0.y; b.inX = q2.x; b.inY = q2.y; s.nodes.push({ x: m.x, y: m.y, inX: r0.x, inY: r0.y, outX: r1.x, outY: r1.y, smooth: true }); fixed++;
    }
  }
  for (const p of d.paths) { try { const route = resolvePath(d, p); if (route && typeof route.closed === 'boolean' && route.closed !== p.closed) { p.closed = route.closed; fixed++; } } catch { /* 直せない経路は、そのまま（検査で弾く） */ } }
  return fixed;
}
/** v1(Y上向き)→v2(Y下向き)→v3(paths/tool拡張)へ独立コピーを順次変換。不正入力は検証側に渡す。 */
export function migrateDoc(input) {
  if (!input || !Number.isInteger(input.version)) return input;
  const d = JSON.parse(JSON.stringify(input));
  if (d.version === 1) {
    if (!Array.isArray(d.shapes) || !Array.isArray(d.holes) || !Array.isArray(d.tools)) return d;
    d.shapes = d.shapes.map(s => mirrorY(s)); d.holes = d.holes.map(h => mirrorY(h));
    d.tools = d.tools.map(t => ({...t,angleDeg: -t.angleDeg})); d.version = 2;
  }
  if (d.version === 2) {
    if (!Array.isArray(d.shapes) || !Array.isArray(d.holes) || !Array.isArray(d.tools)) return d;
    d.paths = [...new Set(d.holes.map(h => h.pathId))].map(id => ({id,shapeIds:[id],reversed:false,closed:d.shapes.find(s=>s.id===id)?.type==='circle' || !!d.shapes.find(s=>s.id===id)?.closed,segments:[],mark:'tool'}));
    d.tools = d.tools.map(t => ({...t,teeth:t.teeth ?? 2,holeD:t.holeD ?? t.holeW,mark:t.mark ?? 'tool'}));
    d.holes = d.holes.map(h => { const s = d.shapes.find(s=>s.id===h.pathId); return {...h,s:s ? projectOnPath(s,h).s : 0,mark:h.mark ?? 'tool'}; });
    d.mark = 'tool'; d.dotD = 0.5; d.version = 3;
  }
  if (d.version === 3) {
    // v4：path／text／dimension 型を追加。既定レイヤー（目印・ガイド）が無ければ足す。
    if (!Array.isArray(d.layers)) return d;
    for (const id of ['marks', 'guide']) if (!d.layers.some(l => l.id === id)) d.layers.push({ id, name: id, visible: true, locked: false });
    d.version = 4;
  }
  if (d.version === 4) {
    // v5：parts（厚み）・seams（縫い合わせ線）・fold 型を追加。
    if (!Array.isArray(d.parts)) d.parts = [];
    if (!Array.isArray(d.seams)) d.seams = [];
    d.version = 5;
  }
  if (d.version === 5) { d.version = 6; } // v6：image（下絵）型を追加
  if (d.version === 6) { d.version = 7; } // v7：図形の色・線種（任意・既定は従来の見た目）を追加
  if (d.version === 7) {
    // v8：層を 型紙・金具・ガイド の3つに（事業主決定A・2026-10-12）。目印（marks）はガイドへ。金具穴（hwholes）と、置いた金具の外形線・断面は金具（hardware）へ。金具の穴には hwHole を付ける（Beam Studio で切る）。
    const has = id => d.layers.some(l => l.id === id);
    if (has('marks')) { if (!has('guide')) { const m = d.layers.find(l => l.id === 'marks'); m.id = 'guide'; if (m.name === 'marks') m.name = 'guide'; } else d.layers = d.layers.filter(l => l.id !== 'marks'); for (const s of d.shapes) if (s.layer === 'marks') s.layer = 'guide'; }
    const hwGroups = new Set(d.shapes.filter(s => s.hw && s.groupId).map(s => s.groupId));
    for (const s of d.shapes) { if (s.layer === 'hwholes') { s.layer = 'hardware'; s.hwHole = true; } else if (s.hw || s.hwSection || (s.groupId && hwGroups.has(s.groupId))) s.layer = 'hardware'; }
    if (has('hwholes')) { if (!has('hardware')) { const h = d.layers.find(l => l.id === 'hwholes'); h.id = 'hardware'; if (h.name === 'hwholes') h.name = 'hardware'; } else d.layers = d.layers.filter(l => l.id !== 'hwholes'); }
    if (!has('hardware') && d.shapes.some(s => s.layer === 'hardware')) d.layers.splice(Math.min(1, d.layers.length), 0, { id: 'hardware', name: 'hardware', visible: true, locked: false });
    d.version = 8;
  }
  healDoc(d);
  return d;
}
/** 画像（下絵）の回転前ローカル矩形。 */
function imageBox(s) { return { minX: s.x, minY: s.y, maxX: s.x + s.wMm, maxY: s.y + s.hMm }; }

/** テキスト図形から回転前のローカル bbox（基準点が左下・幅は 0.6×サイズ×文字数の概算）を返す。 */
function textBox(s) { const w = Math.max(0.6 * s.sizeMm, 0.6 * s.sizeMm * [...s.text].length); return { minX: s.x, minY: s.y - s.sizeMm, maxX: s.x + w, maxY: s.y + s.sizeMm * 0.25 }; }
/** 2 点とオフセット(mm・正は進行方向の左)から寸法線の描画データ {value,a,b,ext,textPos,angleDeg} を返す。 */
export function dimension(p1, p2, offset = 8) {
  const len = distance(p1, p2), v = len > EPS ? { x: (p2.x - p1.x) / len, y: (p2.y - p1.y) / len } : { x: 1, y: 0 }, n = { x: v.y, y: -v.x };
  const a = { x: p1.x + n.x * offset, y: p1.y + n.y * offset }, b = { x: p2.x + n.x * offset, y: p2.y + n.y * offset };
  const over = Math.sign(offset || 1) * 1.5, ext = [[p1, { x: a.x + n.x * over, y: a.y + n.y * over }], [p2, { x: b.x + n.x * over, y: b.y + n.y * over }]];
  let angleDeg = norm(Math.atan2(v.y, v.x) * 180 / Math.PI); if (angleDeg > 90 && angleDeg <= 270) angleDeg = norm(angleDeg + 180);
  const up = rotate({ x: 0, y: -1.2 }, angleDeg);
  return { value: len, a, b, ext, textPos: { x: (a.x + b.x) / 2 + up.x, y: (a.y + b.y) / 2 + up.y }, angleDeg };
}
/** 閉じた点列から面積(mm²)を返す。向きによらず正。 */
export function areaOf(points) { return points.length < 3 ? 0 : Math.abs(signedArea(points)) / 2; }
/** 数値入力の文字列と直前の点から {x,y} または {value} を返す。"x,y" 絶対、"@dx,dy" 相対、"L<A"・"@L<A" 極座標（A は度・時計回りが正）、数値だけは {value}。不正は null。指数表記（1.776e-15 など）も読む：クリックした点は「x,y」の文字列で渡るので、図面の端点がごく小さい値（計算の誤差）だと、点が捨てられて線が引けなかった（事業主 2026-12-16「直線が引けない」「上だけ引けない」）。 */
export function parseInput(str, last = { x: 0, y: 0 }) {
  const num = '(-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?)', s = String(str ?? '').trim(), m = s.match(new RegExp(`^(@?)\\s*${num}\\s*(?:(,)\\s*${num}|<\\s*${num})$`));
  if (!m) { const v = s.match(new RegExp(`^${num}$`)); return v ? { value: Number(v[1]) } : null; }
  const rel = m[1] === '@', a = Number(m[2]);
  if (m[3]) { const b = Number(m[4]); return rel ? { x: last.x + a, y: last.y + b } : { x: a, y: b }; }
  const deg = Number(m[5]) * Math.PI / 180; return { x: last.x + a * Math.cos(deg), y: last.y + a * Math.sin(deg) };
}

/** path 図形から区間（line／bezier）配列を返す。両ハンドルが節点に一致する区間は直線。結果は nodes 配列ごとにキャッシュ。 */
const segmentCache = new WeakMap();
export function pathSegments(s) {
  const hit = segmentCache.get(s.nodes); if (hit && hit.closed === s.closed) return hit.segments;
  const n = s.nodes, count = s.closed ? n.length : n.length - 1, segments = [];
  for (let i = 0; i < count; i++) {
    const a = n[i], b = n[(i + 1) % n.length];
    const straight = distance({ x: a.outX, y: a.outY }, a) < EPS && distance({ x: b.inX, y: b.inY }, b) < EPS;
    segments.push(straight ? { type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y } : { type: 'bezier', x1: a.x, y1: a.y, c1x: a.outX, c1y: a.outY, c2x: b.inX, c2y: b.inY, x2: b.x, y2: b.y });
  }
  segmentCache.set(s.nodes, { closed: s.closed, segments }); return segments;
}
/** 節点を作る。ハンドル省略時は節点に一致（角）。 */
export function pathNode(x, y, inH = null, outH = null, smooth = !!(inH || outH)) { return { x, y, inX: inH ? inH.x : x, inY: inH ? inH.y : y, outX: outH ? outH.x : x, outY: outH ? outH.y : y, smooth }; }
/** 通る点の列から、すべての点を通る滑らかなパスの節点を返す（Catmull-Rom 風：内側の点の接線は両隣を結ぶ向き、両端は隣へ向かう）。
 *  重なった点（距離が EPS 以下）は除く。点が2つ未満なら null。 */
export function smoothPathNodes(points) {
  const pts = points.filter((p, i) => !i || distance(p, points[i - 1]) > 1e-9); if (pts.length < 2) return null;
  return pts.map((p, i) => {
    const prev = pts[i - 1], next = pts[i + 1];
    if (!prev) return pathNode(p.x, p.y, null, { x: p.x + (next.x - p.x) / 3, y: p.y + (next.y - p.y) / 3 }, true);
    if (!next) return pathNode(p.x, p.y, { x: p.x + (prev.x - p.x) / 3, y: p.y + (prev.y - p.y) / 3 }, null, true);
    const tx = (next.x - prev.x) / 6, ty = (next.y - prev.y) / 6; /* 接線 (next-prev)/2 の 1/3 */
    return pathNode(p.x, p.y, { x: p.x - tx, y: p.y - ty }, { x: p.x + tx, y: p.y + ty }, true);
  });
}
/** line／bezier／polyline／path 図形から同じ形の path 図形を返す。他は null。 */
export function toPath(s) {
  if (s.type === 'path') return { ...s, nodes: s.nodes.map(n => ({ ...n })) };
  const base = { id: s.id, layer: s.layer, type: 'path' };
  if (s.type === 'line') return { ...base, closed: false, nodes: [pathNode(s.x1, s.y1), pathNode(s.x2, s.y2)] };
  if (s.type === 'bezier') return { ...base, closed: false, nodes: [pathNode(s.x1, s.y1, null, { x: s.c1x, y: s.c1y }, false), pathNode(s.x2, s.y2, { x: s.c2x, y: s.c2y }, null, false)] };
  if (s.type === 'polyline') { const pts = s.closed && distance(s.points[0], s.points.at(-1)) < EPS ? s.points.slice(0, -1) : s.points; return { ...base, closed: !!s.closed, nodes: pts.map(p => pathNode(p.x, p.y)) }; }
  return null;
}
/** 折れ線を、頂点を通るなめらかな曲線（節点の少ない path）にした図形を返す（事業主 2026-11-18「曲線なのにカクカクしている」「滑らかにして、パーツが選択時にぶつぶつ小さくなりすぎないように」「連続性を保ってください」）。
 *  ・端点・id・層・線種などはそのまま（つながりを保つ）。頂点は全部、曲線から tol(mm) 以内に残る。
 *  ・曲がりが cornerDeg を超える頂点は、角として残す（なめらかにしない）。それ以外の頂点は、前後の接線がそろった滑らかな節点（接線の連続）。
 *  ・節点は、1本のベジェで tol 以内に収まる間の頂点をまとめて減らす（選んだときの点が増えすぎない）。
 *  折れ線でない・頂点が3つ未満は null。 */
export function smoothPolylineToPath(s, { tol = 0.01, cornerDeg = 25 } = {}) {
  if (s?.type !== 'polyline' || !Array.isArray(s.points)) return null;
  let pts = s.points.filter((p, i) => !i || distance(p, s.points[i - 1]) > 1e-9).map(p => ({ x: p.x, y: p.y }));
  const closed = !!s.closed; if (closed && pts.length > 1 && distance(pts[0], pts.at(-1)) < 1e-9) pts.pop();
  const n = pts.length; if (n < (closed ? 3 : 3)) return null;
  const at = i => pts[((i % n) + n) % n], unit = (a, b) => { const l = distance(a, b); return l > 1e-12 ? { x: (b.x - a.x) / l, y: (b.y - a.y) / l } : { x: 1, y: 0 }; };
  const turnDeg = i => { const u = unit(at(i - 1), at(i)), v = unit(at(i), at(i + 1)); return Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180 / Math.PI; };
  const corner = pts.map((_, i) => (closed || (i > 0 && i < n - 1)) && turnDeg(i) > cornerDeg);
  const tan = i => (!closed && i === 0) ? unit(at(0), at(1)) : (!closed && i === n - 1) ? unit(at(n - 2), at(n - 1)) : unit(at(i - 1), at(i + 1));   /* なめらかな頂点の接線：両隣を結ぶ向き */
  const isCorner = i => !!corner[((i % n) + n) % n];
  const tanOut = i => isCorner(i) || (!closed && i === 0) ? unit(at(i), at(i + 1)) : tan(i), tanIn = i => isCorner(i) || (!closed && i === n - 1) ? unit(at(i - 1), at(i)) : tan(i);
  /* 区間（角から角まで・端から端まで）に分ける。閉じていて角が無ければ、頂点0から一周する1区間 */
  const starts = []; for (let i = 0; i < n; i++) if (corner[i]) starts.push(i);
  const runs = [];   /* {a, b}：頂点番号 a から b（b は a より後・閉じた図形では n を超えてもよい） */
  if (!closed) { const cuts = [0, ...starts, n - 1]; for (let k = 0; k + 1 < cuts.length; k++) runs.push({ a: cuts[k], b: cuts[k + 1] }); }
  else if (!starts.length) runs.push({ a: 0, b: n });
  else for (let k = 0; k < starts.length; k++) runs.push({ a: starts[k], b: k + 1 < starts.length ? starts[k + 1] : starts[0] + n });
  const bez = (A, TA, B, TB, c) => { const k = c / 3; return { p0: A, p1: { x: A.x + TA.x * k, y: A.y + TA.y * k }, p2: { x: B.x - TB.x * k, y: B.y - TB.y * k }, p3: B }; };
  const sample = (b, m) => Array.from({ length: m + 1 }, (_, i) => { const t = i / m, u = 1 - t; return { x: u ** 3 * b.p0.x + 3 * u * u * t * b.p1.x + 3 * u * t * t * b.p2.x + t ** 3 * b.p3.x, y: u ** 3 * b.p0.y + 3 * u * u * t * b.p1.y + 3 * u * t * t * b.p2.y + t ** 3 * b.p3.y }; });
  const fits = (i, j, TA, TB) => {   /* 頂点 i〜j を1本のベジェで、tol 以内に通せるか */
    const A = at(i), B = at(j), b = bez(A, TA, B, TB, distance(A, B)), m = Math.max(24, (j - i) * 12), sm = sample(b, m);
    for (let k = i + 1; k < j; k++) { const q = at(k); let best = Infinity; for (let z = 0; z < sm.length - 1; z++) best = Math.min(best, segmentDistance(sm[z], sm[z + 1], q)); if (best > tol) return false; }
    return true;
  };
  const segs = [];     /* 選んだ区間 {i, j, TA, TB} */
  for (const { a, b } of runs) {
    let i = a; while (i < b) {
      let best = i + 1; const TA = tanOut(i);
      for (let j = i + 2; j <= Math.min(b, i + 60); j++) { const TB = j === b ? tanIn(j) : tan(j); if (fits(i, j, TA, TB)) best = j; }
      segs.push({ i, j: best, TA, TB: best === b ? tanIn(best) : tan(best) }); i = best;
    }
  }
  /* 節点：区間の始まりに1つずつ（手前の区間の終わりの接線が in・先の区間の始まりの接線が out）。開いた線は最後の区間の終わりにも1つ */
  const nodes = [], hl = sg => distance(at(sg.i), at(sg.j)) / 3;
  const mk = (idx, sgIn, sgOut) => { const P = at(idx), inH = sgIn ? { x: P.x - sgIn.TB.x * hl(sgIn), y: P.y - sgIn.TB.y * hl(sgIn) } : null, outH = sgOut ? { x: P.x + sgOut.TA.x * hl(sgOut), y: P.y + sgOut.TA.y * hl(sgOut) } : null; return pathNode(P.x, P.y, inH, outH, !isCorner(idx) && !!(inH && outH)); };
  segs.forEach((sg, k) => nodes.push(mk(sg.i, k ? segs[k - 1] : (closed ? segs.at(-1) : null), sg)));
  if (!closed) nodes.push(mk(segs.at(-1).j, segs.at(-1), null));
  const { points, ...rest } = s; return { ...rest, type: 'path', closed, nodes };
}
/** path と弧長位置から、その点に節点を挿入した新 path を返す（形は変わらない）。 */
export function pathInsertNode(s, position) {
  const segs = pathSegments(s), len = arcLength(s), target = Math.max(0, Math.min(len, position));
  let base = 0, i = 0;
  for (; i < segs.length - 1; i++) { const n = arcLength(segs[i]); if (target <= base + n + EPS) break; base += n; }
  const seg = segs[i], local = target - base, nodes = s.nodes.map(n => ({ ...n })), a = nodes[i], b = nodes[(i + 1) % nodes.length];
  if (seg.type === 'line') {
    const f = arcLength(seg) > EPS ? local / arcLength(seg) : 0, p = { x: seg.x1 + (seg.x2 - seg.x1) * f, y: seg.y1 + (seg.y2 - seg.y1) * f };
    nodes.splice(i + 1, 0, pathNode(p.x, p.y));
  } else {
    let lo = 0, hi = 1, t = 0.5; for (let k = 0; k < 50; k++) { t = (lo + hi) / 2; if (bezierLength(seg, t) < local) lo = t; else hi = t; }
    const P = [{ x: seg.x1, y: seg.y1 }, { x: seg.c1x, y: seg.c1y }, { x: seg.c2x, y: seg.c2y }, { x: seg.x2, y: seg.y2 }], L = (p, q) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    const p01 = L(P[0], P[1]), p12 = L(P[1], P[2]), p23 = L(P[2], P[3]), p012 = L(p01, p12), p123 = L(p12, p23), m = L(p012, p123);
    a.outX = p01.x; a.outY = p01.y; b.inX = p23.x; b.inY = p23.y;
    nodes.splice(i + 1, 0, pathNode(m.x, m.y, p012, p123, true));
  }
  return { ...s, nodes };
}
/** path と節点番号から、その節点を除いた新 path を返す。最小節点数を下回るときは null。 */
export function pathRemoveNode(s, index) {
  if (s.nodes.length - 1 < (s.closed ? 3 : 2) || index < 0 || index >= s.nodes.length) return null;
  const nodes = s.nodes.map(n => ({ ...n })); nodes.splice(index, 1); return { ...s, nodes };
}

/** 図形と公差(mm)から平坦化点列を返す。ベジェは制御多角形の弦からの距離で適応分割。 */
export function flattenShape(s, tolerance = 0.01) {
  if (!(tolerance > 0)) throw new RangeError('tolerance');
  if (s.type === 'fold') return flattenShape({ ...s, type: 'line' }, tolerance);
  if (s.type === 'image') { const b = bboxOf(s); return [{x:b.minX,y:b.minY},{x:b.maxX,y:b.minY},{x:b.maxX,y:b.maxY},{x:b.minX,y:b.maxY},{x:b.minX,y:b.minY}]; }
  if (s.type === 'path') return pathSegments(s).flatMap((seg, i) => { const ps = flattenShape(seg, tolerance); return i ? ps.slice(1) : ps; });
  if (s.type === 'text' || s.type === 'dimension') { const b = bboxOf(s); return [{x:b.minX,y:b.minY},{x:b.maxX,y:b.minY},{x:b.maxX,y:b.maxY},{x:b.minX,y:b.maxY},{x:b.minX,y:b.minY}]; }
  if (s.type === 'line') return [{x:s.x1,y:s.y1},{x:s.x2,y:s.y2}];
  if (s.type === 'polyline') return [...s.points.map(p=>({...p})), ...(s.closed ? [{...s.points[0]}] : [])];
  if (s.type === 'circle' || s.type === 'arc') {
    const sweep = s.type==='circle' ? 360 : arcSweep(s), n = Math.max(1,Math.ceil(sweep*Math.PI/180 / Math.max(1e-5,2*Math.acos(Math.max(-1,1-tolerance/s.r)))));
    return Array.from({length:n+1},(_,i)=>circlePoint(s,(s.startDeg || 0)+sweep*i/n));
  }
  const out = [{x:s.x1,y:s.y1}];
  const mid = (a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const split = (a,b,c,d,depth) => {
    if (depth >= 24 || Math.max(segmentDistance(a,d,b),segmentDistance(a,d,c)) <= tolerance) { out.push(d); return; }
    const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),abc=mid(ab,bc),bcd=mid(bc,cd),m=mid(abc,bcd);
    split(a,ab,abc,m,depth+1); split(m,bcd,cd,d,depth+1);
  };
  split(out[0],{x:s.c1x,y:s.c1y},{x:s.c2x,y:s.c2y},{x:s.x2,y:s.y2},0); return out;
}
/** ベジェと t から導関数ベクトルを返す。 */
function derivative(s,t) {
  const u=1-t; return {x:3*(u*u*(s.c1x-s.x1)+2*u*t*(s.c2x-s.c1x)+t*t*(s.x2-s.c2x)),y:3*(u*u*(s.c1y-s.y1)+2*u*t*(s.c2y-s.c1y)+t*t*(s.y2-s.c2y))};
}
/** ベジェの区間 [0,t] を Gauss–Legendre 5点＋適応分割で積分し弧長(mm)を返す。 */
function bezierLength(s,t=1) {
  const integrate=(a,b)=>{
    const xs=[0,-0.5384693101056831,0.5384693101056831,-0.906179845938664,0.906179845938664], ws=[0.5688888888888889,0.4786286704993665,0.4786286704993665,0.2369268850561891,0.2369268850561891];
    return (b-a)/2*xs.reduce((sum,x,i)=>{const v=derivative(s,(a+b)/2+x*(b-a)/2);return sum+ws[i]*Math.hypot(v.x,v.y);},0);
  };
  const rec=(a,b,whole,n)=>{const m=(a+b)/2,l=integrate(a,m),r=integrate(m,b);return n>=18 || Math.abs(l+r-whole)<1e-9 ? l+r : rec(a,m,l,n+1)+rec(m,b,r,n+1);};
  if (t!==1) return rec(0,t,integrate(0,t),0);
  /* 全長（t=1）は、8つの座標が同じなら覚えた答えを返す（事業主 2026-12-05「待機ボタンばっかりでてくる」：ベジェ 2045 本の図面で、線の端・長さを求めるたびに全長を積分し直して、操作のたびに数秒止まった）。答えは同じ */
  const key=s.x1+','+s.y1+','+s.c1x+','+s.c1y+','+s.c2x+','+s.c2y+','+s.x2+','+s.y2, hit=BEZ_LEN_MEMO.get(key); if (hit!==undefined) return hit;
  const v=rec(0,1,integrate(0,1),0); if (BEZ_LEN_MEMO.size>=20000) BEZ_LEN_MEMO.clear(); BEZ_LEN_MEMO.set(key,v); return v;
}
const BEZ_LEN_MEMO=new Map();
/** 図形または chainShapes の経路から弧長(mm)を返す。 */
export function arcLength(s) {
  if (s.items) return s.items.reduce((n,i)=>n+arcLength(i.shape),0);
  if (s.type==='path') return pathSegments(s).reduce((n,seg)=>n+arcLength(seg),0);
  if (s.type==='text'||s.type==='dimension'||s.type==='fold'||s.type==='image') return 0;
  if (s.type==='circle' || s.type==='arc') return s.r*Math.PI/180*(s.type==='circle'?360:arcSweep(s));
  if (s.type==='bezier') return bezierLength(s);
  const ps=flattenShape(s); return ps.slice(1).reduce((n,p,i)=>n+distance(ps[i],p),0);
}
/** arcLength の別名。入力図形／経路から全長(mm)を返す。 */
export function lengthOf(s) { return arcLength(s); }
/** 図形／経路と弧長(mm)から {x,y,s,angleDeg} を返す。範囲外は両端へ制限。 */
export function pointAtLength(shape, position) {
  const length=arcLength(shape), s=Math.max(0,Math.min(length,position));
  if (shape.items) {
    let left=shape.reversed ? length-s : s, item=shape.items.at(-1);
    for (const candidate of shape.items) { item=candidate; const n=arcLength(item.shape); if(left<=n+EPS)break; left-=n; }
    if (!item) return {x:0,y:0,s,angleDeg:0};
    const p=pointAtLength(item.shape,item.reversed ? arcLength(item.shape)-left : left);
    return {...p,s,angleDeg:norm(p.angleDeg+(item.reversed?180:0)+(shape.reversed?180:0))};
  }
  if (shape.type==='path') {
    const segs=pathSegments(shape); let left=s, seg=segs.at(-1);
    for (const candidate of segs) { seg=candidate; const n=arcLength(seg); if(left<=n+EPS)break; left-=n; }
    if (!seg) return {x:shape.nodes[0]?.x??0,y:shape.nodes[0]?.y??0,s,angleDeg:0};
    return {...pointAtLength(seg,left),s};
  }
  if (shape.type==='text'||shape.type==='dimension'||shape.type==='fold'||shape.type==='image') return {x:shape.x??shape.x1,y:shape.y??shape.y1,s:0,angleDeg:0};
  if (shape.type==='circle' || shape.type==='arc') {
    const deg=(shape.type==='arc'?shape.startDeg:0)+(shape.r ? s/shape.r*180/Math.PI : 0);
    return {...circlePoint(shape,deg),s,angleDeg:norm(deg+90)};
  }
  if (shape.type==='bezier') {
    let lo=0,hi=1,t=length ? s/length : 0;
    for(let i=0;i<40;i++) {
      const error=bezierLength(shape,t)-s; if(Math.abs(error)<1e-8)break;
      if(error>0)hi=t; else lo=t;
      const v=derivative(shape,t), candidate=t-error/Math.hypot(v.x,v.y);
      t=candidate>lo && candidate<hi ? candidate : (lo+hi)/2;
    }
    let v=derivative(shape,t);
    if(Math.hypot(v.x,v.y)<EPS) { const a=bezierPoint(shape,Math.max(0,t-1e-6)),b=bezierPoint(shape,Math.min(1,t+1e-6)); v={x:b.x-a.x,y:b.y-a.y}; }
    return {...bezierPoint(shape,t),s,angleDeg:norm(Math.atan2(v.y,v.x)*180/Math.PI)};
  }
  const ps=flattenShape(shape); let left=s;
  for(let i=1;i<ps.length;i++) {const a=ps[i-1],b=ps[i],n=distance(a,b); if(left<=n+EPS || i===ps.length-1){const f=n?Math.min(1,left/n):0;return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,s,angleDeg:norm(Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI)};} left-=n;}
  return {...ps[0],s,angleDeg:0};
}
/** 未整列図形と端点公差から経路の配列を返す。分岐では停止し、円・閉図形は独立。入力不変。
 *  through を true にすると、3本以上が集まる点（十字・T字）でも、いま進んでいる線にまっすぐ（THROUGH_STRAIGHT_DEG 以内）つながる線が1本だけで、
 *  ほかの枝がどれも THROUGH_BRANCH_DEG 以上ずれているなら、そのまま通り抜けて1本の経路にする（目打ちの経路用：左右の線の真ん中に交わる印の線があっても、周りを1周する点線を1本の経路として打てる）。 */
export const THROUGH_STRAIGHT_DEG=25, THROUGH_BRANCH_DEG=45;
export function chainShapes(shapes,tol=0.01,{through=false,exclude=null}={}) {
  const remaining=new Set(exclude?shapes.filter(s=>!exclude.has(s.id)):shapes), out=[];   /* exclude（図形の id の集合）：経路に入れない図形。ただし、つながる点の数え方（次数・枝）には入れる＝打ち済みの線が接する点は、角ではなく分かれ道のまま */
  const endMemo=new Map(), end=(s,last)=>{ let m=endMemo.get(s); if(!m){ m=[null,null]; endMemo.set(s,m); } const k=last?1:0; return m[k]||(m[k]=pointAtLength(s,last?arcLength(s):0)); };   /* 端点を毎回 flatten しない（実図面で 5.2秒→0.5秒・出力は同じ） */
  const open=through?shapes.filter(s=>s.type!=='circle'&&!s.closed):[];
  /* 端 last から外へ出ていく向き／その端から線の中へ入っていく向き（度） */
  const outward=(s,last)=>last?end(s,true).angleDeg:end(s,false).angleDeg+180, inward=(s,last)=>last?end(s,true).angleDeg+180:end(s,false).angleDeg;
  const turn=(a,b)=>Math.abs(((a-b+540)%360)-180);
  /** 点 p の枝のうち、edge（端 last から出る）にまっすぐつながる線が、残りの図形のなかに1本だけあれば、その item。 */
  const straightItem=(p,edge,last,prepend)=>{
    const travel=outward(edge.shape,last), arms=[];
    for(const s of open) for(const e of [false,true]) { if(s===edge.shape&&e===last)continue; if(distance(p,end(s,e))<=tol)arms.push({shape:s,last:e,turn:turn(travel,inward(s,e))}); }
    arms.sort((a,b)=>a.turn-b.turn);
    { /* まっすぐ続く線が2本以上あっても、それらが同じ所に重なった線（トリム・分割の残りのかけらなど）なら、いちばん長い線へ進む。同じ長さで重なった2本は、どちらへ進むか決められないので、今までどおり止まる（事業主 2026-12-11「上を回る経路で菱目が打てない」：上の辺に、折れ線と、同じ位置のペンの線のかけら 0.05mm＋残りが重なっていて、角で分かれ道とみなされ、経路が開いたままになった） */
      const straight=arms.filter(a=>a.turn<=THROUGH_STRAIGHT_DEG);
      if(straight.length>1) {
        const len=a=>arcLength(a.shape), longest=straight.reduce((m,a)=>len(a)>len(m)?a:m), lies=a=>{ const L=len(a); return [L/2,L].every(at=>distToShape(longest.shape,pointAtLength(a.shape,a.last?L-at:at))<=Math.max(tol,0.02)); };
        if(straight.every(a=>a===longest||(len(a)<len(longest)-0.01&&lies(a)))&&arms.every(a=>straight.includes(a)||a.turn>=THROUGH_BRANCH_DEG)&&remaining.has(longest.shape)) return {shape:longest.shape,reversed:prepend?!longest.last:longest.last};
      }
    }
    const best=arms[0]; if(!best||!(best.turn<=THROUGH_STRAIGHT_DEG)||(arms[1]&&!(arms[1].turn>=THROUGH_BRANCH_DEG))||!remaining.has(best.shape))return null;   /* 向きが数にならないとき（NaN）は通り抜けない */
    return {shape:best.shape,reversed:prepend?!best.last:best.last};
  };
  while(remaining.size) {
    const first=remaining.values().next().value; remaining.delete(first);
    const items=[{shape:first,reversed:false}]; let closed=first.type==='circle' || !!first.closed || (arcLength(first)>EPS && distance(end(first,0),end(first,1))<=tol);
    if(!closed) for(const prepend of [false,true]) {
      while(true) {
        const edge=prepend?items[0]:items.at(-1), lastEnd=prepend?edge.reversed:!edge.reversed, p=end(edge.shape,lastEnd);
        const candidates=[...remaining].filter(s=>s.type!=='circle'&&!s.closed).flatMap(s=>[false,true].filter(last=>distance(p,end(s,last))<=tol).map(last=>({shape:s,reversed:prepend?!last:last})));
        // 元図形群で次数3以上の端点をまたがない。
        const degree=shapes.filter(s=>s.type!=='circle'&&!s.closed).reduce((n,s)=>n+Number(distance(p,end(s,0))<=tol)+Number(distance(p,end(s,1))<=tol),0);
        const item=candidates.length===1&&degree<=2?candidates[0]:through?straightItem(p,edge,lastEnd,prepend):null;
        if(!item)break;
        remaining.delete(item.shape); if(prepend)items.unshift(item);else items.push(item);
      }
      closed=distance(end(items[0].shape,items[0].reversed),end(items.at(-1).shape,!items.at(-1).reversed))<=tol;
      if(closed)break;
    }
    out.push({items,shapeIds:items.map(i=>i.shape.id),closed,reversed:false});
  }
  return out;
}
/** ダブルクリックの「つながった線の選択」用：図形 startId から、端でつながった輪郭をたどって、図形の id の並びを返す。
 *  分岐点（3本以上が集まる所）では、進行方向にいちばん滑らかにつながる線を選んで先へ進み、枝（突き当たる縦線など）には入らない。
 *  端が gapTol（mm）以内で少し離れているだけの所も、つながっているものとして越える（まず tol 以内を探し、無ければ gapTol 以内でいちばん近い端）。
 *  円・閉じた図形は、それ1つだけ。chainShapes（目打ち・オフセットなどの経路）とは別で、分岐点では止まらない。 */
export function contourFrom(shapes, startId, { tol = 0.01, gapTol = 0.2, memo = null } = {}) {   /* memo：{ len: Map, at: Map }（図形→長さ・両端）。同じ図形の並びで何度もたどるとき（印刷の目盛りの置き場所探し）に、呼ぶ側が1つ作って渡す。図形を変えたら作り直す */
  const open = shapes.filter(s => s.type !== 'circle' && !s.closed), start = shapes.find(s => s.id === startId);
  if (!start) return [];
  if (start.type === 'circle' || start.closed || !open.includes(start)) return [startId];
  /* 端の点は、図形ごとに1回だけ求めて覚える（事業主 2026-12-05「待機ボタンばっかりでてくる」：線 2711 本・ベジェ 2045 本の図面で、輪郭を1つたどるたびに、
     すべての線の両端をベジェの長さの計算からやり直していて、印刷の目盛りの置き場所を探すだけで数秒止まった）。答えは同じ */
  const lenMemo = memo?.len || new Map(), atMemo = memo?.at || new Map(), lenOf = s => { let v = lenMemo.get(s); if (v === undefined) lenMemo.set(s, v = arcLength(s)); return v; }, at = (s, end) => { let m = atMemo.get(s); if (!m) atMemo.set(s, m = [null, null]); const k = end ? 1 : 0; return m[k] || (m[k] = pointAtLength(s, end ? lenOf(s) : 0)); };
  const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180); /* 2つの向きの差（0〜180度） */
  const seen = new Set([startId]), order = [startId]; let closed = false;
  for (const firstExit of [1, 0]) {
    if (closed) break; /* 1周して閉じたら、反対向きにはたどらない */
    let cur = start, exit = firstExit; const far = at(start, firstExit ? 0 : 1); /* 出発した図形の、反対側の端 */
    for (;;) {
      const p = at(cur, exit), travel = exit ? p.angleDeg : p.angleDeg + 180; /* いま端から出ていく向き */
      if (cur !== start && distance(p, far) <= Math.max(tol, gapTol)) { closed = true; break; } /* 出発点に戻った＝閉じた輪郭。出発点の端に突き当たる別の線（縦線など）は足さない */
      let found = null;
      for (const limit of [Math.max(tol, gapTol)]) { /* 0.2mm 以内の端を全部候補にして、いちばん滑らかにつながる線を選ぶ（突き当たる枝のほうが近くても、先の線を選べる） */
        let best = null, bt = Infinity, bd = Infinity, n = 0;
        for (const o of open) { if (seen.has(o.id)) continue; for (const end of [0, 1]) { const q = at(o, end), d = distance(p, q); if (d > limit) continue; n++; const inward = end ? q.angleDeg + 180 : q.angleDeg, tn = turn(travel, inward); if (tn < bt - 1e-6 || (Math.abs(tn - bt) <= 1e-6 && d < bd)) { bt = tn; bd = d; best = { shape: o, end }; } } }
        if (best && n > 1 && bt > 60) break; /* 枝が分岐点（T字）の根元に突き当たったとき：左右どちらへ進むか決められないので、そこで止まる */
        if (best) { found = best; break; }
      }
      if (!found) break;
      seen.add(found.shape.id); if (firstExit) order.push(found.shape.id); else order.unshift(found.shape.id);
      cur = found.shape; exit = found.end ? 0 : 1;
    }
  }
  return order;
}
/** contourFrom でたどった輪郭を、向きをそろえた「経路」（chainShapes の要素と同じ形：{items, shapeIds, closed, reversed}）にする。2本以上でなければ null。
 *  オフセットの「つながった図形全体」用：分岐点では真っ直ぐ続く線を選び、枝は含めない。小さなすき間（gapTol 以内）は、そのまま点でつなぐ。 */
export function contourChain(shapes, startId, { tol = 0.01, gapTol = 0.2, memo = null } = {}) {
  const ids = contourFrom(shapes, startId, { tol, gapTol, memo }); if (ids.length < 2) return null;
  const list = ids.map(id => shapes.find(s => s.id === id)), end = (s, last) => pointAtLength(s, last ? arcLength(s) : 0), items = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i]; let reversed;
    if (i === 0) { const next = list[1], ne = [end(next, 0), end(next, 1)], near = p => Math.min(distance(p, ne[0]), distance(p, ne[1])); reversed = near(end(s, 0)) < near(end(s, 1)); }
    else { const prev = items[i - 1], exit = end(prev.shape, !prev.reversed); reversed = distance(exit, end(s, 1)) < distance(exit, end(s, 0)); }
    items.push({ shape: s, reversed });
  }
  const first = items[0], last = items.at(-1), closed = distance(end(first.shape, first.reversed), end(last.shape, !last.reversed)) <= tol;
  return { items, shapeIds: ids, closed, reversed: false };
}
/** 図形のうち、点 p にいちばん近い区間（直線の1区間）を返す：{ a, b }。円・円弧・ベジェ・折れ線は、折れ線にした区間のうちの1つ（閉じた図形は、閉じる区間も入れる）。区間が無ければ null。金具を本体の線に着けるときの「着ける線」を決めるのに使う。 */
export function nearestSegmentOf(shape, p, flat = 0.05) {
  const pts = flattenShape(shape, flat); if (!pts || pts.length < 2) return null;
  const segs = []; for (let k = 0; k + 1 < pts.length; k++) segs.push([pts[k], pts[k + 1]]);
  if ((shape.closed || shape.type === 'circle') && distance(pts[0], pts.at(-1)) > 1e-9) segs.push([pts.at(-1), pts[0]]);
  let best = null, bd = Infinity; for (const [a, b] of segs) { const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy; if (l2 < 1e-18) continue; const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)), d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)); if (d < bd) { bd = d; best = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } }; } }
  return best;
}
/** 金具を本体の線にぴったり着ける動き（2026-10-18 事業主の希望「金具をしっかり本体にくっつけたいが、隙間ができる」）。
 *  points：金具の外形を折れ線にした点（mm）。line：{ a, b }（本体の線。無限に延ばした直線として使う）。rotate：true なら、金具の線に近い辺（凸包の辺で、線にいちばん近い点につながる長いほう）が線と平行になるよう、先に回す（±45度を超えるときは回さない）。
 *  金具は、いまある側（点の重心の側）のまま、線にいちばん近い点が線に乗るまで、線に垂直な向きに動く。隙間があれば寄せ、めり込んでいれば外へ戻す。
 *  戻り値：{ dx, dy, angleDeg（回す角度・0＝回さない）, pivot（回す中心）, gap（回したあとの、動かす前の隙間 mm・めり込みは負） }。使うときは、点・図形を pivot まわりに angleDeg 回してから (dx, dy) 動かす。点が2つ未満・線が点なら null。 */
export function attachToLine(points, line, { rotate: doRotate = false } = {}) {
  const pts = (points || []).filter(q => Number.isFinite(q?.x) && Number.isFinite(q?.y)); if (pts.length < 2 || !line?.a || !line?.b) return null;
  const ux0 = line.b.x - line.a.x, uy0 = line.b.y - line.a.y, len = Math.hypot(ux0, uy0); if (!(len > 1e-9)) return null;
  const ux = ux0 / len, uy = uy0 / len, cx = pts.reduce((m, q) => m + q.x, 0) / pts.length, cy = pts.reduce((m, q) => m + q.y, 0) / pts.length;
  const up = (-uy * (cx - line.a.x) + ux * (cy - line.a.y)) >= 0, nx = up ? -uy : uy, ny = up ? ux : -ux;   /* 線の法線：金具のある側へ向ける */
  const sd = q => nx * (q.x - line.a.x) + ny * (q.y - line.a.y);
  let pts2 = pts, angleDeg = 0, pivot = { x: cx, y: cy };
  if (doRotate) {
    const hull = (() => { const s = [...pts].sort((p, q) => p.x - q.x || p.y - q.y), cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), lo = [], hi = []; for (const q of s) { while (lo.length >= 2 && cr(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); } for (const q of [...s].reverse()) { while (hi.length >= 2 && cr(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); } return [...lo.slice(0, -1), ...hi.slice(0, -1)]; })();
    if (hull.length >= 3) {
      let vi = 0; hull.forEach((q, k) => { if (sd(q) < sd(hull[vi]) - 1e-12) vi = k; });
      const prev = hull[(vi + hull.length - 1) % hull.length], cur = hull[vi], next = hull[(vi + 1) % hull.length], lp = Math.hypot(cur.x - prev.x, cur.y - prev.y), ln = Math.hypot(next.x - cur.x, next.y - cur.y), e = ln >= lp ? [cur, next] : [prev, cur];
      if (Math.max(lp, ln) > 1e-9) {
        const ea = Math.atan2(e[1].y - e[0].y, e[1].x - e[0].x), la = Math.atan2(uy, ux); let d = ((ea - la) * 180 / Math.PI) % 180; if (d > 90) d -= 180; if (d <= -90) d += 180;   /* 辺と線の向きの差（-90〜90度） */
        if (Math.abs(d) <= 45 && Math.abs(d) > 1e-9) { angleDeg = -d; pivot = { x: (e[0].x + e[1].x) / 2, y: (e[0].y + e[1].y) / 2 }; const a = angleDeg * Math.PI / 180, co = Math.cos(a), si = Math.sin(a); pts2 = pts.map(q => ({ x: pivot.x + (q.x - pivot.x) * co - (q.y - pivot.y) * si, y: pivot.y + (q.x - pivot.x) * si + (q.y - pivot.y) * co })); }
      }
    }
  }
  const gap = Math.min(...pts2.map(sd)); return { dx: -gap * nx, dy: -gap * ny, angleDeg, pivot, gap };
}
/** 2本の線に同時に着ける（事業主指示 2026-10-21「上辺、右辺とぴったり重なりあうように線どうしがくっつく機能」）：図形（points）の、line1 に近い側と line2 に近い側が、それぞれの線にぴったり乗る動き { dx, dy } を返す（回さない）。
 *  線ごとの「着く向き」は attachToLine と同じ（図形の中心のある側）。2本の線の法線 n1・n2 について、n1·d = −gap1・n2·d = −gap2 を解く。2本が平行（法線のなす角が 5° 未満）なら解が決まらないので、
 *  both:false と、line1 だけに着ける動きを返す。返り値 { both, dx, dy, gap1, gap2 }。点が足りない・線が点なら null。 */
export function attachToLines(points, line1, line2) {
  const pts = (points || []).filter(q => Number.isFinite(q?.x) && Number.isFinite(q?.y)); if (pts.length < 2 || !line1?.a || !line1?.b || !line2?.a || !line2?.b) return null;
  const cx = pts.reduce((m, q) => m + q.x, 0) / pts.length, cy = pts.reduce((m, q) => m + q.y, 0) / pts.length;
  const side = line => {
    const ux0 = line.b.x - line.a.x, uy0 = line.b.y - line.a.y, len = Math.hypot(ux0, uy0); if (!(len > 1e-9)) return null;
    const ux = ux0 / len, uy = uy0 / len, up = (-uy * (cx - line.a.x) + ux * (cy - line.a.y)) >= 0, nx = up ? -uy : uy, ny = up ? ux : -ux;
    return { nx, ny, gap: Math.min(...pts.map(q => nx * (q.x - line.a.x) + ny * (q.y - line.a.y))) };
  };
  const s1 = side(line1), s2 = side(line2); if (!s1 || !s2) return null;
  const det = s1.nx * s2.ny - s1.ny * s2.nx;
  if (Math.abs(det) < Math.sin(5 * Math.PI / 180)) return { both: false, dx: -s1.gap * s1.nx, dy: -s1.gap * s1.ny, gap1: s1.gap, gap2: s2.gap };
  return { both: true, dx: (-s1.gap * s2.ny + s1.ny * s2.gap) / det, dy: (-s1.nx * s2.gap + s2.nx * s1.gap) / det, gap1: s1.gap, gap2: s2.gap };
}
/** 線で囲まれた場所（領域）を、点 p から「塗りつぶし」で求める（事業主の指摘 2026-10-18「つながっていないと警告が出て色が塗れない」）。
 *  取り込んだ図面の輪郭は、線の端が別の線の途中に付く形（T字）や、0.3mm ほどの隙間があり、端と端をたどる方式では閉じて見えない。ここでは、線を細い帯（幅 gap）にして画素に描き、p から塗りつぶす：
 *  帯より狭い隙間・T字は、閉じたものとして越える。窓（p を中心にした正方形）の端に届いたら「囲まれていない」とみなし、もっと大きい窓で試す。最初の隙間（0.8mm）で漏れるときは、2.5mm まで広げて試す（bridged）。
 *  p が線の上なら、まわりの点から試して、囲まれた領域のうち小さいほうを返す。
 *  shapes：線になる図形（line・arc・circle・polyline・bezier・path…。id が要る）。戻り値：{ points（外形・mm）, holes（中の穴の外形の配列）, ids（領域を囲む図形の id）, area（mm²・穴を引いた）, bridged } または null（囲まれていない）。 */
export function enclosedAreaAt(shapes, p, { gaps = [0.8, 2.5], windows = [120, 360, 1080], maxCells = 1400 } = {}) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const segs = []; for (const s of shapes || []) { if (!s || s.id === undefined) continue; let pts; try { pts = flattenShape(s, 0.05); } catch { continue; } if (pts && pts.length >= 2) segs.push({ id: s.id, pts }); }
  if (!segs.length) return null;
  for (let gi = 0; gi < gaps.length; gi++) {
    for (const W of windows) {
      let r = regionInWindow(segs, p, gaps[gi], W, maxCells);
      if (r === 'leak') continue;   /* 窓より広がった：もっと大きい窓で */
      if (!r) break;   /* 空きの無い（線だらけの）点：窓を広げても同じ。次の隙間へ */
      if (r.cell > 0.1001) {   /* 粗い窓の結果：囲んだ範囲だけを、細かい画素で求め直す（粗い画素が偶然すき間を閉じた分は、ここで漏れて外れる） */
        const xs = r.points.map(q => q.x), ys = r.points.map(q => q.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const f = regionInWindow(segs, p, gaps[gi], Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 8, maxCells, { x: cx, y: cy });
        if (!f || f === 'leak') break;   /* 細かく見ると漏れる：この隙間では塗れない。次の隙間へ */
        r = f;
      }
      r.bridged = gi > 0; return r;
    }
  }
  return null;
}
function rasterGrid(segs, gap, W, maxCells, center) {   /* 線を細い帯にして画素に描く：owner[画素]＝その線の番号（0＝空き） */
  const cell = Math.max(0.1, W / maxCells), N = Math.ceil(W / cell), x0 = center.x - W / 2, y0 = center.y - W / 2, rad = Math.max(1, Math.round(gap / 2 / cell));
  const owner = new Int32Array(N * N), disk = []; for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) if (dx * dx + dy * dy <= rad * rad + 0.5) disk.push(dx, dy);
  const lo = -rad, hi = N + rad;   /* 窓のまわり（帯の半径ぶん）まで描く */
  for (let k = 0; k < segs.length; k++) {
    const pts = segs[k].pts;
    for (let q = 0; q + 1 < pts.length; q++) {
      let ax = (pts[q].x - x0) / cell, ay = (pts[q].y - y0) / cell, bx = (pts[q + 1].x - x0) / cell, by = (pts[q + 1].y - y0) / cell;
      if (Math.max(ax, bx) < lo || Math.min(ax, bx) > hi || Math.max(ay, by) < lo || Math.min(ay, by) > hi) continue;
      { /* 窓の中に切り詰める（Liang–Barsky） */
        let t0 = 0, t1 = 1, ok = true; const dx = bx - ax, dy = by - ay;
        for (const [pp, qq] of [[-dx, ax - lo], [dx, hi - ax], [-dy, ay - lo], [dy, hi - ay]]) { if (pp === 0) { if (qq < 0) { ok = false; break; } } else { const r = qq / pp; if (pp < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; } } }
        if (!ok) continue; const nax = ax + dx * t0, nay = ay + dy * t0, nbx = ax + dx * t1, nby = ay + dy * t1; ax = nax; ay = nay; bx = nbx; by = nby;
      }
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.6));
      for (let s = 0; s <= steps; s++) { const t = s / steps, cx = Math.floor(ax + (bx - ax) * t), cy = Math.floor(ay + (by - ay) * t); for (let d = 0; d < disk.length; d += 2) { const x = cx + disk[d], y = cy + disk[d + 1]; if (x >= 0 && x < N && y >= 0 && y < N) owner[y * N + x] = k + 1; } }
    }
  }
  return { N, cell, x0, y0, rad, owner };
}
function regionInWindow(segs, p, gap, W, maxCells, center = p) {   /* center：窓の中心（省略は p） */
  const g = rasterGrid(segs, gap, W, maxCells, center), { N, cell, x0, y0, rad, owner } = g;
  const sx = Math.min(N - 1, Math.max(0, Math.floor((p.x - x0) / cell))), sy = Math.min(N - 1, Math.max(0, Math.floor((p.y - y0) / cell))), seeds = [];
  if (owner[sy * N + sx] === 0) seeds.push([sx, sy]);
  else for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, x = sx + Math.round(Math.cos(a) * (rad + 2)), y = sy + Math.round(Math.sin(a) * (rad + 2)); if (x >= 0 && x < N && y >= 0 && y < N && owner[y * N + x] === 0) seeds.push([x, y]); }   /* 線の上：両側のまわりの点から */
  if (!seeds.length) return null;
  const lab = new Int32Array(N * N), stack = new Int32Array(N * N), info = [null]; let touchedBorder = false;
  for (const [x, y] of seeds) {
    if (lab[y * N + x]) continue; const id = info.length; let sp = 0, count = 0, border = false; stack[sp++] = y * N + x; lab[y * N + x] = id;
    while (sp) {
      const c = stack[--sp], cy = (c / N) | 0, cx = c - cy * N; count++; if (cx === 0 || cy === 0 || cx === N - 1 || cy === N - 1) border = true;
      if (cx > 0 && !lab[c - 1] && !owner[c - 1]) { lab[c - 1] = id; stack[sp++] = c - 1; }
      if (cx < N - 1 && !lab[c + 1] && !owner[c + 1]) { lab[c + 1] = id; stack[sp++] = c + 1; }
      if (cy > 0 && !lab[c - N] && !owner[c - N]) { lab[c - N] = id; stack[sp++] = c - N; }
      if (cy < N - 1 && !lab[c + N] && !owner[c + N]) { lab[c + N] = id; stack[sp++] = c + N; }
    }
    info.push({ count, border }); if (border) touchedBorder = true;
  }
  let best = 0; for (let k = 1; k < info.length; k++) if (!info[k].border && (!best || info[k].count < info[best].count)) best = k;
  if (!best) return touchedBorder ? 'leak' : null;
  return buildRegion(g, segs, lab, best);
}
/** ラベル best の空き画素の連なり（領域）を、外形・穴・囲む図形の id・面積にする（外形は、帯の半分の幅ぶん線の中心まで広げる）。 */
function buildRegion(g, segs, lab, best) {
  const { N, cell, x0, y0, rad, owner } = g;
  const m = new Uint8Array(N * N), touch = new Map(); for (let c = 0; c < N * N; c++) if (lab[c] === best) m[c] = 1;
  for (let c = 0; c < N * N; c++) if (m[c]) { const cy = (c / N) | 0, cx = c - cy * N; for (const nb of [cx > 0 ? c - 1 : -1, cx < N - 1 ? c + 1 : -1, cy > 0 ? c - N : -1, cy < N - 1 ? c + N : -1]) if (nb >= 0 && owner[nb]) touch.set(owner[nb], (touch.get(owner[nb]) || 0) + 1); }
  for (let it = 0; it < rad; it++) { /* 帯（線の半分の幅）ぶん、線の中心まで広げる：塗りが線に届く */
    const add = []; for (let c = 0; c < N * N; c++) { if (m[c] || !owner[c]) continue; const cy = (c / N) | 0, cx = c - cy * N; if ((cx > 0 && m[c - 1]) || (cx < N - 1 && m[c + 1]) || (cy > 0 && m[c - N]) || (cy < N - 1 && m[c + N])) add.push(c); }
    for (const c of add) m[c] = 1;
  }
  const V = N + 1, adj = new Map(), edges = [], addEdge = (x1, y1, x2, y2) => { const e = { x1, y1, x2, y2, used: false }; edges.push(e); const key = y1 * V + x1; (adj.get(key) || adj.set(key, []).get(key)).push(e); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!m[y * N + x]) continue;   /* 領域を右手に見て、時計回り（画面の座標）にたどる辺 */
    if (y === 0 || !m[(y - 1) * N + x]) addEdge(x, y, x + 1, y); if (x === N - 1 || !m[y * N + x + 1]) addEdge(x + 1, y, x + 1, y + 1);
    if (y === N - 1 || !m[(y + 1) * N + x]) addEdge(x + 1, y + 1, x, y + 1); if (x === 0 || !m[y * N + x - 1]) addEdge(x, y + 1, x, y);
  }
  const loops = [];
  for (const e0 of edges) {
    if (e0.used) continue; const pts = []; let e = e0;
    while (e && !e.used) {
      e.used = true; pts.push({ x: e.x1, y: e.y1 }); const dx = e.x2 - e.x1, dy = e.y2 - e.y1; let next = null, bs = -9;
      for (const o of adj.get(e.y2 * V + e.x2) || []) { if (o.used) continue; const sc = dx * (o.y2 - o.y1) - dy * (o.x2 - o.x1); if (sc > bs) { bs = sc; next = o; } }   /* 分かれ目では右に曲がる（斜めにだけ接する別の領域とつながらない） */
      e = next;
    }
    if (pts.length >= 4) loops.push(pts);
  }
  const area2 = ps => ps.reduce((a, q, k) => { const r = ps[(k + 1) % ps.length]; return a + (q.x * r.y - r.x * q.y); }, 0);
  const epsCells = Math.max(0.6, 0.08 / cell), simplify = ps => {   /* 一直線の点を除き、階段（セルの段差）をならす */
    const keep = ps.filter((q, k) => { const a = ps[(k + ps.length - 1) % ps.length], b = ps[(k + 1) % ps.length]; return (q.x - a.x) * (b.y - q.y) - (q.y - a.y) * (b.x - q.x) !== 0; }); if (keep.length < 4) return keep;
    const rdp = (arr, a, b, out) => { let dmax = 0, idx = -1; const A = arr[a], B = arr[b], dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1; for (let k = a + 1; k < b; k++) { const d = Math.abs((arr[k].x - A.x) * dy - (arr[k].y - A.y) * dx) / len; if (d > dmax) { dmax = d; idx = k; } } if (dmax > epsCells && idx > 0) { rdp(arr, a, idx, out); rdp(arr, idx, b, out); } else out.push(arr[a]); };
    let far = 0, fd = -1; keep.forEach((q, k) => { const d = (q.x - keep[0].x) ** 2 + (q.y - keep[0].y) ** 2; if (d > fd) { fd = d; far = k; } });
    const a1 = keep.slice(0, far + 1), a2 = [...keep.slice(far), keep[0]], out = []; rdp(a1, 0, a1.length - 1, out); rdp(a2, 0, a2.length - 1, out); return out;
  };
  const toMm = ps => ps.map(q => ({ x: x0 + q.x * cell, y: y0 + q.y * cell }));
  const polys = loops.map(l => ({ pts: simplify(l), a: area2(l) })).filter(l => l.pts.length >= 3 && Math.abs(l.a) > 0);
  if (!polys.length) return null; polys.sort((u, v) => Math.abs(v.a) - Math.abs(u.a));
  const outer = polys[0], sign = Math.sign(outer.a), minHole = 2 / (cell * cell);   /* 穴：向きが逆で、2mm² 以上（細い線の跡は穴にしない） */
  const holes = polys.slice(1).filter(l => Math.sign(l.a) !== sign && Math.abs(l.a) / 2 >= minHole).map(l => toMm(l.pts)), points = toMm(outer.pts);
  const areaMm = Math.abs(outer.a) / 2 * cell * cell - holes.reduce((s, h) => s + Math.abs(area2(h)) / 2, 0);
  const total = [...touch.values()].reduce((s, v) => s + v, 0), ids = [...touch].filter(([, v]) => v >= total * 0.03).map(([k]) => segs[k - 1].id);   /* 領域に長く接している図形だけ（縫い目の短い印などは入れない）：動かしたとき、塗りがついていくかの判定に使う */
  return { points, holes, ids, area: areaMm, bridged: false, cell };
}

/** 選んだ図形（selectedIds）と、まわりの線で囲まれた場所を、全部求める（事業主の指摘 2026-10-18「選んだ線が一周つながっていないと言われる。つながっているのに」）。
 *  選んだ図形の範囲（＋30mm）の窓に線を描き、空きを全部ラベルづけして、窓の端に届かず（囲まれていて）・4mm² 以上で・境目の半分以上が選んだ図形の場所を返す。
 *  最初の隙間（0.8mm）で見つからなければ 2.5mm まで広げる（bridged）。窓が 1080mm を超える選択・囲む場所が無い選択は []。戻り値は enclosedAreaAt と同じ形の配列。 */
export function enclosedAreasAround(shapes, selectedIds, { gaps = [0.8, 2.5], maxWindow = 1080, maxCells = 1400, maxRegions = 20 } = {}) {
  const sel = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []), segs = [];
  for (const s of shapes || []) { if (!s || s.id === undefined) continue; let pts; try { pts = flattenShape(s, 0.05); } catch { continue; } if (pts && pts.length >= 2) segs.push({ id: s.id, pts }); }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity; for (const s of segs) if (sel.has(s.id)) for (const q of s.pts) { if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x; if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y; }
  if (!Number.isFinite(minX)) return [];
  const W = Math.max(maxX - minX, maxY - minY) + 30; if (!(W > 30) || W > maxWindow) return [];
  for (let gi = 0; gi < gaps.length; gi++) {
    const g = rasterGrid(segs, gaps[gi], W, maxCells, { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }), { N, owner } = g, lab = new Int32Array(N * N), stack = new Int32Array(N * N), info = [null];
    for (let c0 = 0; c0 < N * N; c0++) {
      if (lab[c0] || owner[c0]) continue; const id = info.length; let sp = 0, count = 0, border = false; stack[sp++] = c0; lab[c0] = id;
      while (sp) {
        const c = stack[--sp], cy = (c / N) | 0, cx = c - cy * N; count++; if (cx === 0 || cy === 0 || cx === N - 1 || cy === N - 1) border = true;
        if (cx > 0 && !lab[c - 1] && !owner[c - 1]) { lab[c - 1] = id; stack[sp++] = c - 1; }
        if (cx < N - 1 && !lab[c + 1] && !owner[c + 1]) { lab[c + 1] = id; stack[sp++] = c + 1; }
        if (cy > 0 && !lab[c - N] && !owner[c - N]) { lab[c - N] = id; stack[sp++] = c - N; }
        if (cy < N - 1 && !lab[c + N] && !owner[c + N]) { lab[c + N] = id; stack[sp++] = c + N; }
      }
      info.push({ count, border });
    }
    const contact = info.map(() => new Map());
    for (let c = 0; c < N * N; c++) { const L = lab[c]; if (!L || info[L].border) continue; const cy = (c / N) | 0, cx = c - cy * N; for (const nb of [cx > 0 ? c - 1 : -1, cx < N - 1 ? c + 1 : -1, cy > 0 ? c - N : -1, cy < N - 1 ? c + N : -1]) if (nb >= 0 && owner[nb]) contact[L].set(owner[nb], (contact[L].get(owner[nb]) || 0) + 1); }
    const picks = [];
    for (let k = 1; k < info.length; k++) {
      if (info[k].border || info[k].count * g.cell * g.cell < 4) continue; let tot = 0, mine = 0; for (const [o, v] of contact[k]) { tot += v; if (sel.has(segs[o - 1].id)) mine += v; }
      if (tot > 0 && mine / tot >= 0.5) picks.push(k);
    }
    if (picks.length) return picks.slice(0, maxRegions).map(k => { const r = buildRegion(g, segs, lab, k); if (r) r.bridged = gi > 0; return r; }).filter(Boolean);
  }
  return [];
}
/** 型紙の輪郭を、塗りつぶし用の多角形にする（革色を部品を作らずに付けるため・2026-10-18）。
 *  startId が閉じた図形（円・閉じた折れ線など）ならそれ自身。開いた線なら、端がつながった線を一周たどり（contourChain・すき間 gapTol まで越える）、出発点へ戻ってこなければ null。
 *  戻り値 { ids: 一周に入った図形の id, points: 多角形の点（mm・円弧やベジェは折れ線にする・最後の点は最初と重ねない） }。 */
export function outlinePolygon(shapes, startId, { tol = 0.01, gapTol = 0.2, flat = 0.05, memo = null } = {}) {
  const start = shapes.find(s => s.id === startId); if (!start) return null;
  const tidy = pts => { const out = []; for (const q of pts) if (!out.length || distance(out.at(-1), q) > 1e-6) out.push({ x: q.x, y: q.y }); if (out.length > 1 && distance(out[0], out.at(-1)) <= 1e-6) out.pop(); return out.length >= 3 ? out : null; };
  if (start.type === 'circle' || start.closed) { const pts = tidy(flattenShape(start, flat)); return pts ? { ids: [start.id], points: pts } : null; }
  const ch = contourChain(shapes, startId, { tol, gapTol, memo });
  if (!ch || ch.items.length < 2) { const raw = flattenShape(start, flat); if (raw.length >= 3 && distance(raw[0], raw.at(-1)) <= gapTol) { const pts = tidy(raw); return pts ? { ids: [start.id], points: pts } : null; } return null; } /* 1本の開いた線でも、端どうしが重なっていれば一周 */
  const raw = [];
  for (const it of ch.items) { const p = flattenShape(it.shape, flat).slice(); if (it.reversed) p.reverse(); raw.push(...p); }
  if (raw.length < 3 || distance(raw[0], raw.at(-1)) > gapTol) return null;
  const pts = tidy(raw); return pts ? { ids: ch.shapeIds, points: pts } : null;
}
/** 点 p のまわりを、多角形 ps（閉じた点の並び）が何周しているか（巻き数）。0 なら、多角形の外。 */
export function windingNumber(p, ps) {
  let w = 0;
  for (let i = 0, n = ps.length; i < n; i++) { const a = ps[i], b = ps[(i + 1) % n], cr = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y); if (a.y <= p.y) { if (b.y > p.y && cr > 0) w++; } else if (b.y <= p.y && cr < 0) w--; }
  return w;
}
/** startId の線が通る「いちばん外の輪郭」：{ ids, points, area }。startId が外の輪郭の上に無い（中の線）・一周つながっていないときは null。
 *  外形の線に、中の線が枝分かれでつながった図（1点に線の端が3本以上集まる。例：角丸の外形の角から、中の仕切りの円弧が同じ向きで出ている）は、closedRegions（枝分かれなしの一周）でも
 *  contourChain（分岐ではまっすぐな線を選ぶ。同じ向きで出る線が2本あると決められない）でも、外形だけの一周にならない。オフセットの「外周」で、そういう図の外形を選ぶために使う（事業主 2026-12-08「オフセットができなくなった」）。
 *  やり方：startId と端でつながった線の集まり（すき間 gapTol まで）の中で、分岐点ではいつも同じ側へいちばん大きく曲がる線を選んで一周する（右回り・左回りの2とおり＝その線の両側の面）。
 *  曲がる向きは、端から少し（0.2mm）進んだ点への向きで比べる（端での向きが同じ直線と円弧を、区別するため）。できた輪のうち、つながった線が全部その内側か輪の上にあるものが、外の輪郭。 */
export function outerLoopFrom(shapes, startId, { gapTol = 0.2, flat = 0.05 } = {}) {
  const isOpen = s => !s.closed && ['line', 'arc', 'bezier', 'polyline', 'path'].includes(s.type), start = shapes.find(s => s.id === startId); if (!start || !isOpen(start)) return null;
  const lens = new Map(), lenOf = s => { let v = lens.get(s); if (v === undefined) lens.set(s, v = arcLength(s)); return v; }, ends = new Map(), endOf = (s, e) => { let m = ends.get(s); if (!m) ends.set(s, m = [pointAtLength(s, 0), pointAtLength(s, lenOf(s))]); return m[e]; };
  const pool = shapes.filter(s => isOpen(s) && lenOf(s) > 1e-9); if (!pool.includes(start)) return null;
  const comp = [start], inComp = new Set(comp);   /* 端でつながった線の集まり */
  for (let i = 0; i < comp.length; i++) for (const o of pool) { if (!inComp.has(o) && [0, 1].some(a => [0, 1].some(b => distance(endOf(comp[i], a), endOf(o, b)) <= gapTol))) { inComp.add(o); comp.push(o); } }
  if (comp.length < 2) return null;
  const into = (s, e) => { const p = endOf(s, e), d = Math.min(0.2, lenOf(s) / 2), q = pointAtLength(s, e ? lenOf(s) - d : d); return Math.atan2(q.y - p.y, q.x - p.x); };   /* 端 e から、その線の中へ入っていく向き */
  const walk = side => {
    const items = [{ shape: start, reversed: false }], seen = new Set([start]), home = endOf(start, 0); let cur = start, exit = 1;
    for (let guard = 0; guard <= comp.length; guard++) {
      const p = endOf(cur, exit); if (items.length > 1 && distance(p, home) <= gapTol) return items;
      const travel = into(cur, exit) + Math.PI; let best = null, bv = -Infinity;
      for (const o of comp) { if (seen.has(o)) continue; for (const e of [0, 1]) { if (distance(p, endOf(o, e)) > gapTol) continue; const a = into(o, e) - travel, v = side * Math.atan2(Math.sin(a), Math.cos(a)); if (v > bv) { bv = v; best = { shape: o, e }; } } }
      if (!best) return null;
      seen.add(best.shape); items.push({ shape: best.shape, reversed: best.e === 1 }); cur = best.shape; exit = best.e ? 0 : 1;
    }
    return null;
  };
  for (const side of [1, -1]) {
    const items = walk(side); if (!items) continue;
    const pts = []; for (const it of items) { const ps = flattenShape(it.shape, flat).slice(); if (it.reversed) ps.reverse(); for (const q of ps) if (!pts.length || distance(pts.at(-1), q) > 1e-6) pts.push({ x: q.x, y: q.y }); }
    if (pts.length > 1 && distance(pts[0], pts.at(-1)) <= 1e-6) pts.pop(); if (pts.length < 3) continue;
    const on = new Set(items.map(it => it.shape));
    if (comp.every(s => on.has(s) || windingNumber(pointAtLength(s, lenOf(s) / 2), pts) !== 0)) return { ids: items.map(it => it.shape.id), points: pts, area: areaOf(pts) };
  }
  return null;
}
/** contourFrom で選んだ輪郭 ids の、先へ進めなかった端のうち「分岐」で止まった所を返す：端のすぐそば（tol 以内）に、輪郭に入っていない別の図形の端がある所。
 *  すき間（離れて見える所）は含めない（画面の橙の輪で出ている）。戻り値は [{ x, y }]。 */
export function contourStops(shapes, ids, { tol = 0.01, gapTol = 0.2 } = {}) {
  const inSet = new Set(ids), mine = shapes.filter(s => inSet.has(s.id) && s.type !== 'circle' && !s.closed), others = shapes.filter(s => !inSet.has(s.id) && s.type !== 'circle' && !s.closed);
  const endsOf = s => { const len = arcLength(s); return len > EPS ? [pointAtLength(s, 0), pointAtLength(s, len)] : []; }, out = [];
  for (const s of mine) for (const p of endsOf(s)) {
    if (mine.some(o => o !== s && endsOf(o).some(q => distance(p, q) <= gapTol))) continue; /* 輪郭の中でつながっている端 */
    if (others.some(o => endsOf(o).some(q => distance(p, q) <= tol)) && !out.some(q => distance(p, q) <= tol)) out.push({ x: p.x, y: p.y });
  }
  return out;
}
/** 文書と永続経路から、図形の向きを解決した計算用経路を返す。不連続なら null。 */
export function resolvePath(doc,path) {
  const shapes=path.shapeIds.map(id=>doc.shapes.find(s=>s.id===id)); if(shapes.some(s=>!s))return null;
  const chains=chainShapes(shapes); if(chains.length!==1)return null;
  return {...chains[0],reversed:path.reversed};
}
/** 全長・基準ピッチ・両端余白(mm)から等分割位置配列を返す。同点は分割数を増やす。 */
export function equalDivide(length,pitch,margin=0) {
  if(![length,pitch,margin].every(Number.isFinite)||length<0||pitch<=0||margin<0||2*margin>length)return [];
  const usable=length-2*margin; if(usable<EPS)return [margin];
  const n=Math.max(1,Math.round(usable/pitch)); if(n>100000)throw new RangeError('count');
  return Array.from({length:n+1},(_,i)=>margin+usable*i/n);
}
/** 図形／経路・ピッチと余白／可変指定から接線角付き等間隔点配列を返す。閉経路の終点は重複しない。 */
export function pointsAlongShape(shape,pitch,{offsetStart=0,offsetEnd=0,variable=false}={}) {
  const len=arcLength(shape), closed=shape.closed||shape.type==='circle'||(shape.type==='arc'&&arcSweep(shape)===360);
  if(![pitch,offsetStart,offsetEnd].every(Number.isFinite)||pitch<=0||offsetStart<0||offsetEnd<0||offsetStart+offsetEnd>len)return [];
  const usable=len-offsetStart-offsetEnd; if(usable<EPS)return [pointAtLength(shape,offsetStart)];
  const loop=closed&&offsetStart===0&&offsetEnd===0;
  const n=variable ? Math.max(1,Math.round(usable/pitch)) : Math.floor((usable+EPS)/pitch);
  if(n>100000)throw new RangeError('count');
  const step=variable?usable/n:pitch, count=loop ? (variable?n:Math.ceil(usable/pitch-EPS)) : n+1;
  return Array.from({length:count},(_,i)=>pointAtLength(shape,offsetStart+i*step));
}
/** 経路と角モードから30度超の角の位置・接線（二等分指定時は平均角）を返す。 */
export function cornerHoles(shape,mode='place') {
  if(mode==='none')return [];
  const positions=[];
  const visit=(s,base=0,reverse=false)=>{
    if(s.items) {let n=0; for(const item of s.items){visit(item.shape,n,item.reversed);n+=arcLength(item.shape);if(n<arcLength(s)-EPS)positions.push(n);} if(s.closed)positions.push(0);return;}
    if(s.type==='polyline'){let n=0;for(let i=1;i<s.points.length;i++){n+=distance(s.points[i-1],s.points[i]);if(i<s.points.length-1||s.closed)positions.push(base+(reverse?arcLength(s)-n:n));}if(s.closed)positions.push(base);}
    if(s.type==='path'){let n=0;const segs=pathSegments(s);for(let i=0;i<segs.length;i++){n+=arcLength(segs[i]);if(i<segs.length-1||s.closed)positions.push(base+(reverse?arcLength(s)-n:n));}if(s.closed)positions.push(base);}
  };
  visit(shape); const len=arcLength(shape), closed=shape.closed||shape.type==='circle';
  return [...new Set(positions.map(s=>shape.reversed?len-s:s))].map(s=>{
    const e=Math.min(1e-5,len/100000), before=pointAtLength(shape,s===0&&closed?len-e:s-e),after=pointAtLength(shape,s===len&&closed?e:s+e), delta=((after.angleDeg-before.angleDeg+540)%360)-180;
    if(Math.abs(delta)<=30+1e-5)return null;
    /* 極小の逆戻り（0.07mm ほどの折り返し）や重なった点で、つなぎ目の向きが一瞬だけ反転して見えることがある。0.3mm 離れた所の向きの差も 30° を超えるときだけ、本当の角とする（事業主 2026-11-18「何度やっても同じ」：つなぎ目に余分な穴が2つできた） */
    const far=Math.min(0.3,len/2-1e-6), b2=pointAtLength(shape,s===0&&closed?len-far:Math.max(0,s-far)), a2=pointAtLength(shape,s===len&&closed?far:Math.min(len,s+far)), delta2=((a2.angleDeg-b2.angleDeg+540)%360)-180;
    if(far>1e-4&&Math.abs(delta2)<=30+1e-5)return null;
    return {...pointAtLength(shape,s),angleDeg:mode==='bisect'?norm(before.angleDeg+delta/2):after.angleDeg};
  }).filter(Boolean);
}
/** 工具・開始弧長（数値または {s}）・経路から刃数分の点と nextS を返す。経路外の刃は省く。 */
export function toothPositions(tool,startPoint,path) {
  const start=typeof startPoint==='number'?startPoint:Number.isFinite(startPoint.s)?startPoint.s:projectOnPath(path,startPoint).s, len=arcLength(path);
  if(!Number.isFinite(start)||start<0||!Number.isInteger(tool.teeth)||tool.teeth<1||tool.teeth>1000||!Number.isFinite(tool.pitch)||!(tool.pitch>0))return {points:[],nextS:start};
  const points=Array.from({length:tool.teeth},(_,i)=>start+i*tool.pitch).filter(s=>s<=len+EPS).map(s=>pointAtLength(path,s));
  return {points,nextS:start+(tool.teeth-1)*tool.pitch};
}
/** 経路と点から最寄りの弧長位置 {x,y,s,angleDeg} を返す。ベジェは距離の停留点を全て調べる。 */
export function projectOnPath(path,p) {
  const len=arcLength(path),positions=[0,len];
  if(path.items){let base=0;for(const item of path.items){const n=arcLength(item.shape),q=projectOnPath(item.shape,p);const s=base+(item.reversed?n-q.s:q.s);positions.push(path.reversed?len-s:s);base+=n;}}
  else if(path.type==='path'){let base=0;for(const seg of pathSegments(path)){positions.push(base+projectOnPath(seg,p).s);base+=arcLength(seg);}}
  else if(path.type==='text'||path.type==='dimension'||path.type==='fold'||path.type==='image'){return {...pointAtLength(path,0)};}
  else if(path.type==='circle'||path.type==='arc'){
    const deg=norm(Math.atan2(p.y-path.cy,p.x-path.cx)*180/Math.PI);
    if(path.type==='circle'||onArc(path,deg))positions.push(norm(deg-(path.type==='arc'?path.startDeg:0))*Math.PI/180*path.r);
  }else if(path.type==='bezier'){
    const x=coefficients(path.x1,path.c1x,path.c2x,path.x2),y=coefficients(path.y1,path.c1y,path.c2y,path.y2);x[0]-=p.x;y[0]-=p.y;const c=Array(6).fill(0);
    for(let i=0;i<4;i++)for(let j=1;j<4;j++)c[i+j-1]+=j*(x[i]*x[j]+y[i]*y[j]);
    positions.push(...roots(c).map(t=>bezierLength(path,t)));
  }else{
    const ps=flattenShape(path);let base=0;
    for(let i=1;i<ps.length;i++){const a=ps[i-1],b=ps[i],v={x:b.x-a.x,y:b.y-a.y},n=distance(a,b);const t=n?Math.max(0,Math.min(1,dot({x:p.x-a.x,y:p.y-a.y},v)/(n*n))):0;positions.push(base+t*n);base+=n;}
  }
  const candidates=positions.map(s=>pointAtLength(path,s));
  return candidates.reduce((a,b)=>distance(a,p)<=distance(b,p)?a:b);
}
/** 穴・文書から表示／出力用の形状、実寸幅高、角度を返す。 */
export const dotLen = h => Number.isFinite(h?.len) && h.len > 0 ? h.len : 2; /* 点の目印の、画面での線の長さ（mm）。穴に len があればそれ、なければ2mm。選択ツールで端をつかんで変えられる */
export function holeAppearance(h,doc) {
  const tool=doc.tools.find(t=>t.id===h.toolId); if(!tool)return null;
  const p=doc.paths?.find(p=>p.id===h.pathId), mark=[h.mark,p?.mark,doc.mark,tool.mark].find(m=>m&&m!=='tool')||'tool';
  const kind=mark==='tool'?({diamond:'diamond',european:'slit',round:'circle',flat:'slit'}[tool.kind]):mark;
  const d=mark==='dot'?doc.dotD:mark==='circle'?tool.holeW:tool.holeD;
  return {kind,width:kind==='dot'||kind==='circle'?d:tool.holeW,height:kind==='dot'||kind==='circle'?d:tool.holeH,angleDeg:h.angleDeg};
}
/** 菱目の縫い目（ステッチシミュレーション・事業主 2026-10-27「菱目をつかったステッチシミュレーション（色も含める）機能をつけたい」）。
 *  経路ごとに、菱目を経路に沿った順（s）に並べ、となり合う菱目のあいだに、糸の線分を1本ずつ作る [{pathId, a:{x,y}, b:{x,y}, hex}]。
 *  線分の端は、菱目の長い軸（傾き）の先端：前の穴の「後ろの先端」から、次の穴の「前の先端」へ（前＝経路の進む向きに近い側）。穴の傾きどおりの、斜めの縫い目になる。
 *  kind は、'diamond'（両端とも菱目）か 'round'（丸目・スリットがからむ）：画面が、太さを分けて描くため。hex は経路の糸の色（threadHex）で、決めていなければ null。となり合う穴が、工具のピッチの maxGap 倍より離れていれば、つながない（穴を消した所・別の縫い目の連なり）。閉じた経路は、最後から最初へもつなぐ。
 *  reach は、先端の位置（穴の長さの半分に対する割合）。visible(h) が false の穴は使わない。
 *  2026-10-28 拡張（事業主「縫い目の裏面表示（逆向きの斜め）と、丸目・スリットへの対応」）：
 *  ・face='back'（裏）は、穴も縫い目も、表の鏡像（縫い線を軸に反転した逆向きの斜め）：穴の傾きを faceAngler で反転して、表と同じ規則（後ろの先端→前の先端）を当てる。縫い目の長さは表と同じ（2026-10-28 事業主「裏面表示のとき、穴の描き方も裏向きにする」→ 穴も縫い目も表の鏡像）。
 *  ・スリット（欧州・平目）も菱目と同じ：長い軸（width）の先端どうしを結ぶ。丸目は、穴の中心どうしを結ぶ（傾きが無いので、表も裏も同じ）。目印の点（dot）は使わない。 */
const STITCH_KINDS = ['diamond', 'slit', 'circle'];
/** 面（表・裏）に応じた、穴の傾き（度）を返す関数を作る。表はそのまま。裏は、菱目・スリットの傾きを、その穴の位置の経路の向き（接線）を軸に反転する（2×接線−傾き）＝表の鏡像。丸目・目印の点は、そのまま。
 *  経路は穴ごとに引かず、経路ごとに1回だけ resolvePath する（画面の描画で、穴の数だけ呼ぶため）。 */
export function faceAngler(doc, face) {
  if (face !== 'back') return h => h.angleDeg || 0;
  const routes = new Map();
  return h => {
    const k = holeAppearance(h, doc)?.kind; if (k !== 'diamond' && k !== 'slit') return h.angleDeg || 0;
    let route = routes.get(h.pathId); if (route === undefined) { const p = doc.paths?.find(q => q.id === h.pathId); route = p ? resolvePath(doc, p) || null : null; routes.set(h.pathId, route); }
    return route ? norm(2 * pointAtLength(route, h.s).angleDeg - (h.angleDeg || 0)) : (h.angleDeg || 0);
  };
}
export function stitchSegments(doc, { reach = 0.9, maxGap = 1.5, visible = () => true, face = 'front' } = {}) {
  const out = [], byPath = new Map(), angleOf = faceAngler(doc, face);
  for (const h of doc.holes || []) { if (!STITCH_KINDS.includes(holeAppearance(h, doc)?.kind) || !visible(h)) continue; const list = byPath.get(h.pathId); if (list) list.push(h); else byPath.set(h.pathId, [h]); }   /* 穴を1回なめて経路ごとに分ける（描くたびに呼ぶので、経路の数×穴の数にしない） */
  for (const path of doc.paths || []) {
    const hs = (byPath.get(path.id) || []).sort((a, b) => a.s - b.s);
    if (hs.length < 2) continue;
    const route = resolvePath(doc, path), closed = !!(route ? route.closed : path.closed), hex = path.threadHex || null;
    const tipOf = (h, toward) => {   /* 穴 h の長い軸の、toward の向きに近い側の先端（丸目は、中心） */
      const ap = holeAppearance(h, doc); if (ap?.kind === 'circle') return { x: h.x, y: h.y };
      const half = (ap?.width || 0) / 2 * reach, th = angleOf(h) * Math.PI / 180, ux = Math.cos(th), uy = Math.sin(th), dot = ux * toward.x + uy * toward.y, k = dot >= 0 ? 1 : -1;
      return { x: h.x + k * ux * half, y: h.y + k * uy * half };
    };
    /* 先端を選ぶ向き＝その穴の位置での、経路の進む向き（事業主 2026-12-10「角周辺のステッチが不自然」）。
       前は、となりの穴へ向かう向きで選んでいた。角では、その向きが穴の傾きと直角に近くなり、入る糸と出る糸が同じ先端に集まって、矢じりの形になった。
       経路の向きで選ぶと、どの穴でも、入る糸は前の先端・出る糸は後ろの先端（まっすぐな所は、今までと同じ）。経路の向き（s の増える向き）は、穴の並びと合うほうにそろえる。経路が無い穴は、となりの穴へ向かう向き */
    const tans = new Map(); let dirSum = 0;
    if (route) for (const h of hs) { try { const deg = pointAtLength(route, h.s).angleDeg; if (Number.isFinite(deg)) tans.set(h, { x: Math.cos(deg * Math.PI / 180), y: Math.sin(deg * Math.PI / 180) }); } catch { /* 向きが分からない穴は、となりの穴へ向かう向き */ } }
    for (let i = 0; i + 1 < hs.length; i++) { const tn = tans.get(hs[i]); if (tn) dirSum += tn.x * (hs[i + 1].x - hs[i].x) + tn.y * (hs[i + 1].y - hs[i].y); }
    const dir = dirSum < 0 ? -1 : 1, along = (h, chord) => { const tn = tans.get(h); return tn ? { x: tn.x * dir, y: tn.y * dir } : chord; };
    const link = (a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d < 1e-9) return;
      const tool = doc.tools?.find(t => t.id === a.toolId), pitch = (tool && tool.pitch) || 4; if (d > pitch * maxGap) return;
      const chord = { x: dx / d, y: dy / d }, fa = along(a, chord), fwd = along(b, chord), rear = { x: -fa.x, y: -fa.y };
      const kind = holeAppearance(a, doc)?.kind === 'diamond' && holeAppearance(b, doc)?.kind === 'diamond' ? 'diamond' : 'round';   /* 太さを分けるための種類：両端とも菱目なら 'diamond'、丸目・スリットがからむなら 'round'（2026-10-28「丸目・スリットの縫い目の見た目（糸の太さの違い）を調整できるようにする」） */
      out.push({ pathId: path.id, a: tipOf(a, rear), b: tipOf(b, fwd), hex, kind });   /* 後ろの先端→前の先端（裏は、穴の傾きを反転してあるので、鏡像の斜めになる） */
    };
    for (let i = 0; i + 1 < hs.length; i++) link(hs[i], hs[i + 1]);
    if (closed && hs.length > 2) link(hs[hs.length - 1], hs[0]);
  }
  return out;
}
/** 文字（図形 type 'text'）の書体の選択肢（事業主指示 2026-10-26「フォントとフォントサイズを後から変更したい」→「数種類から選ぶ」）。値は CSS の font-family（引用符は ' ＝ SVG の属性にもそのまま入れられる）。
 *  図形の font に書く。書かない（undefined）＝ゴシック＝今までの見た目（system-ui で始まる）。見た目は、そのPCに入っているフォントによる（無ければ次の候補へ）。 */
export const TEXT_FONTS = {
  gothic: "system-ui, 'Yu Gothic UI', 'Meiryo UI', 'Hiragino Kaku Gothic ProN', sans-serif",
  mincho: "'Yu Mincho', 'Hiragino Mincho ProN', 'MS PMincho', serif",
  maru: "'Hiragino Maru Gothic ProN', 'HGMaruGothicMPRO', 'BIZ UDPGothic', 'Yu Gothic UI', sans-serif",
  hand: "'UD Digi Kyokasho NK-R', 'UD Digi Kyokasho N-R', 'Yu Kyokasho', 'HGKyokashotai', 'Klee One', cursive, sans-serif",
  mono: "'MS Gothic', 'BIZ UDGothic', Consolas, monospace",
  copperGothic: "'Copperplate Gothic Bold', 'Copperplate Gothic Light', 'Yu Mincho', serif",   /* Office に付いてくる書体。無いPCでは別の書体になる（同梱の「Copperplate CC」なら、どのPCでも同じ） */
  stencilPc: "'Stencil', 'Stencil Std', 'Yu Gothic UI', sans-serif",
  /* 同梱フォント（事業主指示 2026-11-01「種類が少なすぎる」）：assets/fonts/ の woff2 を、使った書体だけ読み込む（TEXT_FONT_FILES）。読めない環境（ファイルで開いた版など）では後ろの候補へ */
  notoSerif: "'Noto Serif JP', 'Yu Mincho', serif",
  zenOldMincho: "'Zen Old Mincho', 'Yu Mincho', serif",
  zenAntique: "'Zen Antique', 'Yu Mincho', serif",
  yujiSyuku: "'Yuji Syuku', 'Yu Mincho', serif",
  zenKaku: "'Zen Kaku Gothic New', 'Yu Gothic UI', sans-serif",
  bizUdp: "'BIZ UDPGothic', 'Yu Gothic UI', sans-serif",
  zenMaru: "'Zen Maru Gothic', 'Yu Gothic UI', sans-serif",
  mplusRounded: "'M PLUS Rounded 1c', 'Yu Gothic UI', sans-serif",
  kleeOne: "'Klee One', 'Yu Kyokasho', cursive, sans-serif",
  yuseiMagic: "'Yusei Magic', 'Yu Gothic UI', cursive, sans-serif",
  hachiMaru: "'Hachi Maru Pop', 'Yu Gothic UI', cursive, sans-serif",
  delaGothic: "'Dela Gothic One', 'Yu Gothic UI', sans-serif",
  dotGothic: "'DotGothic16', 'MS Gothic', monospace",
  playfair: "'Playfair Display', 'Yu Mincho', serif",
  cormorant: "'Cormorant Garamond', 'Yu Mincho', serif",
  cinzel: "'Cinzel', 'Yu Mincho', serif",
  greatVibes: "'Great Vibes', cursive",
  copperplate: "'Copperplate CC', 'Yu Mincho', serif",
  stardosStencil: "'Stardos Stencil', 'Yu Gothic UI', serif",
  allertaStencil: "'Allerta Stencil', 'Yu Gothic UI', sans-serif",
  sairaStencil: "'Saira Stencil One', 'Yu Gothic UI', sans-serif",
  blackOps: "'Black Ops One', 'Yu Gothic UI', sans-serif",
};
/** 同梱フォントの置き場（assets/fonts/ の woff2）。キー＝TEXT_FONTS のキー、family＝CSS の font-family 名、file＝ファイル名。ここに無い書体は、そのPCに入っているフォントを使う。 */
export const TEXT_FONT_FILES = {
  notoSerif: { family: 'Noto Serif JP', file: 'noto-serif-jp.woff2' },
  zenOldMincho: { family: 'Zen Old Mincho', file: 'zen-old-mincho.woff2' },
  zenAntique: { family: 'Zen Antique', file: 'zen-antique.woff2' },
  yujiSyuku: { family: 'Yuji Syuku', file: 'yuji-syuku.woff2' },
  zenKaku: { family: 'Zen Kaku Gothic New', file: 'zen-kaku-gothic-new.woff2' },
  bizUdp: { family: 'BIZ UDPGothic', file: 'biz-udp-gothic.woff2' },
  zenMaru: { family: 'Zen Maru Gothic', file: 'zen-maru-gothic.woff2' },
  mplusRounded: { family: 'M PLUS Rounded 1c', file: 'mplus-rounded-1c.woff2' },
  kleeOne: { family: 'Klee One', file: 'klee-one.woff2' },
  yuseiMagic: { family: 'Yusei Magic', file: 'yusei-magic.woff2' },
  hachiMaru: { family: 'Hachi Maru Pop', file: 'hachi-maru-pop.woff2' },
  delaGothic: { family: 'Dela Gothic One', file: 'dela-gothic-one.woff2' },
  dotGothic: { family: 'DotGothic16', file: 'dotgothic16.woff2' },
  playfair: { family: 'Playfair Display', file: 'playfair-display.woff2' },
  cormorant: { family: 'Cormorant Garamond', file: 'cormorant-garamond.woff2' },
  cinzel: { family: 'Cinzel', file: 'cinzel.woff2' },
  greatVibes: { family: 'Great Vibes', file: 'great-vibes.woff2' },
  copperplate: { family: 'Copperplate CC', file: 'copperplate-cc.woff2' },
  stardosStencil: { family: 'Stardos Stencil', file: 'stardos-stencil.woff2' },
  allertaStencil: { family: 'Allerta Stencil', file: 'allerta-stencil.woff2' },
  sairaStencil: { family: 'Saira Stencil One', file: 'saira-stencil-one.woff2' },
  blackOps: { family: 'Black Ops One', file: 'black-ops-one.woff2' },
};
export const textFontStack = key => TEXT_FONTS[key] || TEXT_FONTS.gothic;
/** 新しい既定工具配列を返す。名前は翻訳キーとして UI 側で表示する。 */
export function defaultTools() {
  const make=(id,kind,pitch,teeth)=>({id,name:id,kind,pitch,teeth,holeW:kind==='round'?1:2,holeH:kind==='round'?1:0.8,holeD:1,angleDeg:kind==='round'?0:45,mark:'tool'});
  const full=[make('diamond-3-2','diamond',3,2),make('diamond-4-2','diamond',4,2),make('diamond-3.95-2','diamond',3.95,2),make('european-3.38-2','european',3.38,2),make('round-3-2','round',3,2)];
  const half=t=>({...t,id:t.id+'-half',name:t.id+'-half',holeW:t.holeW/2,holeH:t.holeH/2}); /* 穴の幅と高さを半分にした組（ピッチは同じ・2026-12-16 事業主「幅と高さをそれぞれ半分にしたセットも加えて」）。元の5本の後ろに並べる */
  return [...full,...full.map(half)]; /* 工具はピッチと穴の大きさで分ける（刃の数では分けない・2026-12-16 事業主「ピッチと寸法情報だけあればよい」）。teeth は古い図面との互換のために持つだけで、穴の位置には使わない */
}
/** 既定の工具のうち、刃の数だけが違う古い工具（diamond-3-4・diamond-4-6 など。名前を変えていないもの）の id → まとめ先の id。 */
export const TEETH_VARIANT_IDS = Object.freeze({'diamond-3-4':'diamond-3-2','diamond-3-6':'diamond-3-2','diamond-4-4':'diamond-4-2','diamond-4-6':'diamond-4-2'});
/** 図面 d の工具から、刃の数だけが違う古い既定の工具を、同じピッチの2本刃の工具にまとめる（穴・区間の toolId も付け替える）。
 *  名前を変えた工具・穴の大きさや角度を変えた工具は、別の工具として残す。戻り値はまとめた工具の数。 */
export function mergeTeethVariants(d) {
  if (!Array.isArray(d?.tools)) return 0;
  const same = (a, b) => a.kind === b.kind && a.pitch === b.pitch && a.holeW === b.holeW && a.holeH === b.holeH && a.holeD === b.holeD && a.angleDeg === b.angleDeg && (a.mark ?? 'tool') === (b.mark ?? 'tool');
  const defs = defaultTools(), map = new Map();
  for (const tl of d.tools) { const to = TEETH_VARIANT_IDS[tl.id]; if (!to || tl.name !== tl.id) continue; const target = d.tools.find(x => x.id === to) || defs.find(x => x.id === to); if (target && same(tl, target)) map.set(tl.id, to); }
  if (!map.size) return 0;
  const need = [...new Set(map.values())].filter(id => !d.tools.some(x => x.id === id));
  d.tools = [...d.tools.filter(x => !map.has(x.id)), ...need.map(id => ({ ...defs.find(x => x.id === id) }))];
  for (const h of d.holes || []) if (map.has(h.toolId)) h.toolId = map.get(h.toolId);
  for (const p of d.paths || []) for (const seg of p.segments || []) if (map.has(seg.toolId)) seg.toolId = map.get(seg.toolId);
  return map.size;
}
/** 図形／点／穴を、2 点 a・b を通る任意の軸線で折り返した新データを返す（線対称コピー用）。 */
export function reflectAcross(s, a, b) {
  const len = distance(a, b); if (len < EPS) return mirrorX(s, a.x);
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, axisDeg = Math.atan2(uy, ux) * 180 / Math.PI;
  const point = p => { const dx = p.x - a.x, dy = p.y - a.y, t = dx * ux + dy * uy, px = a.x + t * ux, py = a.y + t * uy; return { x: 2 * px - p.x, y: 2 * py - p.y }; };
  return transformGeometry(s, point, deg => 2 * axisDeg - deg, true);
}
/** 図形と弧長位置の配列から、その位置で切り分けた図形配列を返す。円は 2 点以上で円弧になる。切れない型は [図形]。 */
/** 曲がり（ハンドル）が無い、直線だけでできた path を、直線（節点2つ）／折れ線（3つ以上）に戻す。曲線を含むものはそのまま。 */
/** 直線（line・2点だけの折れ線）の中から、同じ直線の上に並び、端がつながっている（重なり・gap mm 以内のすき間を含む）ものを、まとまりにして返す。2本以上のまとまりだけ：[{ ids, p1, p2 }]（p1・p2＝まとめた1本の直線の両端）。向きは cross（外積）、直線からのずれは dist（mm）で見る。 */
export function collinearLineClusters(list, { gap = 0.5, dist = 0.01, cross = 1e-4 } = {}) {
  const lines = list.map(s => s.type === 'line' ? { id: s.id, a: { x: s.x1, y: s.y1 }, b: { x: s.x2, y: s.y2 } } : s.type === 'polyline' && !s.closed && s.points?.length === 2 ? { id: s.id, a: { x: s.points[0].x, y: s.points[0].y }, b: { x: s.points[1].x, y: s.points[1].y } } : null).filter(l => l && Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) > EPS);
  for (const l of lines) { const d = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y); l.len = d; l.u = { x: (l.b.x - l.a.x) / d, y: (l.b.y - l.a.y) / d }; }
  const parent = lines.map((_, i) => i), find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const A = lines[i], B = lines[j]; if (Math.abs(A.u.x * B.u.y - A.u.y * B.u.x) > cross) continue;
    const off = q => Math.abs((q.x - A.a.x) * A.u.y - (q.y - A.a.y) * A.u.x), t = q => (q.x - A.a.x) * A.u.x + (q.y - A.a.y) * A.u.y;
    if (off(B.a) > dist || off(B.b) > dist) continue;
    const t0 = Math.min(t(B.a), t(B.b)), t1 = Math.max(t(B.a), t(B.b)); if (t0 <= A.len + gap && t1 >= -gap) parent[find(j)] = find(i);
  }
  const groups = new Map(); lines.forEach((l, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(l); });
  const out = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue; const R = g[0], t = q => (q.x - R.a.x) * R.u.x + (q.y - R.a.y) * R.u.y, pts = g.flatMap(l => [l.a, l.b]);
    out.push({ ids: g.map(l => l.id), p1: pts.reduce((m, q) => t(q) < t(m) ? q : m), p2: pts.reduce((m, q) => t(q) > t(m) ? q : m) });
  }
  return out;
}
/** 書き出し用：重なった線を1本にする（図面は変えない・事業主 2026-10-26「重複した線が多数みつかり、レーザー加工で何度も往復する羽目に」）。
 *  対象は、直線・折れ線（開いた・閉じた・曲線を折れ線にしたもの）・円弧・円。同じ層・同じ線種の中で、同じ直線の上（ずれ tol mm 以内）で長さの途中が重なる線分（隣のマスが共有する辺・向きが逆の二重の線・頂点が少しずれた曲線の二重）と、同じ中心・半径の円弧・円の重なる角度を、1本にする。
 *  色が違う重なりは、色のついた線（白・色なし以外）を残し、色のついた線がない部分だけ、ほかの線が残る。重なっていない図形は、同じ実体のまま（順も同じ）。重なった図形は、重なりを除いた線分に分け、端でつながるものを折れ線につなぎなおす。
 *  対象外（そのまま）：塗り（革色・質感・金属）がある図形・金具・断面・見えない補助の線・keepIds（縫い穴の経路が付いた図形など）・文字・寸法・ベジェ・パス。戻り値：{ shapes, removed（除いた長さ mm）, touched（まとめた図形の数）}。 */
export function dedupeStrokes(shapes, { tol = 0.02, keepIds = null, splitBy = null } = {}) {
  const EPSL = 0.005, eligible = s => (s.type === 'line' || s.type === 'polyline' || s.type === 'arc' || s.type === 'circle') && !s.holeLink && !s.hw && !s.foldSec, fixed = s => !!(keepIds && keepIds.has(s.id)) || !!(s.leather || s.texture || s.metal);   /* fixed＝そのまま残す図形（塗りのある図形・縫い穴の経路が付いた図形）。重なる相手の線は、これを避けて残る */
  const GEOM = new Set(['id', 'type', 'x1', 'y1', 'x2', 'y2', 'points', 'closed', 'cx', 'cy', 'r', 'startDeg', 'endDeg', 'joined']), lookOf = s => { const o = {}; for (const [k, v] of Object.entries(s)) if (!GEOM.has(k)) o[k] = v; return o; };
  const pri = s => (s.color && s.color !== 'white' ? 1 : 0), bucketOf = s => (s.layer ?? '') + '|' + (s.lineStyle || '') + (splitBy ? '|' + splitBy(s) : '');   /* splitBy：まとめない境目を足す（グループなど） */
  const segs = [], arcs = [];
  shapes.forEach((s, own) => {
    if (!eligible(s)) return;
    const push = (a, b) => { const len = Math.hypot(b.x - a.x, b.y - a.y); if (len > 1e-6) segs.push({ a, b, len, u: { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, own, bucket: bucketOf(s), fixed: fixed(s) }); };
    if (s.type === 'line') push({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
    else if (s.type === 'polyline' && Array.isArray(s.points)) { const p = s.points; for (let i = 0; i + 1 < p.length; i++) push(p[i], p[i + 1]); if (s.closed && p.length > 2) push(p[p.length - 1], p[0]); }
    else if (s.type === 'arc') arcs.push({ cx: s.cx, cy: s.cy, r: s.r, s0: norm(s.startDeg), sweep: arcSweep(s), own, bucket: bucketOf(s), fixed: fixed(s) });
    else if (s.type === 'circle') arcs.push({ cx: s.cx, cy: s.cy, r: s.r, s0: 0, sweep: 360, own, bucket: bucketOf(s), fixed: fixed(s) });
  });
  const touched = new Set(), out = { segPieces: [], arcShapes: [] }; let before = 0, after = 0;
  /* ---- 区間（直線の上の [lo, hi]・端の点つき）の和と差 ---- */
  const unionIv = list => { const a = [...list].sort((p, q) => p.lo.t - q.lo.t), r = []; for (const iv of a) { const last = r.at(-1); if (last && iv.lo.t <= last.hi.t + EPSL) { if (iv.hi.t > last.hi.t) last.hi = iv.hi; } else r.push({ lo: iv.lo, hi: iv.hi }); } return r; };
  const subIv = (list, covered) => list.flatMap(iv => { let ps = [iv]; for (const c of covered) ps = ps.flatMap(q => { if (c.hi.t <= q.lo.t + EPSL || c.lo.t >= q.hi.t - EPSL) return [q]; const o = []; if (q.lo.t < c.lo.t - EPSL) o.push({ lo: q.lo, hi: c.lo }); if (q.hi.t > c.hi.t + EPSL) o.push({ lo: c.hi, hi: q.hi }); return o; }); return ps; }).filter(iv => iv.hi.t - iv.lo.t > EPSL);
  const classes = (members, shapeOf) => { const m = new Map(); for (const x of members) { const sh = shapeOf(x), k = sh.color || ''; if (!m.has(k)) m.set(k, { pri: pri(sh), first: x.own, items: [] }); const c = m.get(k); c.first = Math.min(c.first, x.own); c.items.push(x); } return [...m.values()].sort((p, q) => q.pri - p.pri || p.first - q.first); };
  /* ---- 直線：同じ直線の上で重なる線分を、まとまり（cluster）にする ---- */
  const parent = segs.map((_, i) => i), find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const cell = 5, grid = new Map(), add = (i, cx, cy) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = segs[i].bucket + '#' + (cx + dx) + ',' + (cy + dy); if (!grid.has(k)) grid.set(k, new Set()); grid.get(k).add(i); } };
  segs.forEach((g, i) => { const n = Math.max(1, Math.ceil(g.len / (cell / 2))), seen = new Set(); for (let k = 0; k <= n; k++) { const x = g.a.x + (g.b.x - g.a.x) * k / n, y = g.a.y + (g.b.y - g.a.y) * k / n, cx = Math.floor(x / cell), cy = Math.floor(y / cell), key = cx + ',' + cy; if (!seen.has(key)) { seen.add(key); add(i, cx, cy); } } });
  const overlaps = (A, B) => { const R = A.len >= B.len ? A : B, S = R === A ? B : A, off = q => Math.abs((q.x - R.a.x) * R.u.y - (q.y - R.a.y) * R.u.x); if (off(S.a) > tol || off(S.b) > tol) return false; const t1 = (S.a.x - R.a.x) * R.u.x + (S.a.y - R.a.y) * R.u.y, t2 = (S.b.x - R.a.x) * R.u.x + (S.b.y - R.a.y) * R.u.y; return Math.min(R.len, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) > EPSL; };
  for (const set of grid.values()) { const ids = [...set]; for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) { const i = ids[x], j = ids[y]; if (find(i) !== find(j) && overlaps(segs[i], segs[j])) parent[find(j)] = find(i); } }
  const comps = new Map(); segs.forEach((_, i) => { const r = find(i); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(i); });
  const inCluster = new Set();
  for (const ids of comps.values()) {
    if (ids.length < 2) continue; const mem = ids.map(i => segs[i]), free = mem.filter(g => !g.fixed); if (!free.length) continue; const ref = mem.reduce((m, q) => q.len > m.len ? q : m), t = q => (q.x - ref.a.x) * ref.u.x + (q.y - ref.a.y) * ref.u.y, ivOf = g => { const ta = t(g.a), tb = t(g.b); return ta <= tb ? { lo: { t: ta, p: g.a }, hi: { t: tb, p: g.b } } : { lo: { t: tb, p: g.b }, hi: { t: ta, p: g.a } }; };
    for (const g of free) { inCluster.add(segs.indexOf(g)); touched.add(g.own); before += g.len; }
    let covered = unionIv(mem.filter(g => g.fixed).map(ivOf));   /* そのまま残す図形の線が通る範囲は、先に塞がれたものとして数える */
    for (const cls of classes(free, g => shapes[g.own])) {
      const ivs = unionIv(cls.items.map(ivOf)), rep = cls.items.reduce((m, q) => q.len > m.len ? q : m);
      for (const iv of subIv(ivs, covered)) { out.segPieces.push({ a: iv.lo.p, b: iv.hi.p, look: lookOf(shapes[rep.own]), first: rep.own }); after += Math.hypot(iv.hi.p.x - iv.lo.p.x, iv.hi.p.y - iv.lo.p.y); }
      covered = unionIv(covered.concat(ivs));
    }
  }
  /* ---- 円弧・円：同じ中心・半径の円弧の、重なる角度を1つにする ---- */
  const ap = arcs.map((_, i) => i), af = i => { while (ap[i] !== i) { ap[i] = ap[ap[i]]; i = ap[i]; } return i; };
  for (let i = 0; i < arcs.length; i++) for (let j = i + 1; j < arcs.length; j++) { const A = arcs[i], B = arcs[j]; if (A.bucket === B.bucket && Math.abs(A.cx - B.cx) <= tol && Math.abs(A.cy - B.cy) <= tol && Math.abs(A.r - B.r) <= tol && af(i) !== af(j)) ap[af(j)] = af(i); }
  const ac = new Map(); arcs.forEach((_, i) => { const r = af(i); if (!ac.has(r)) ac.set(r, []); ac.get(r).push(i); });
  const split = a => { const e = a.s0 + a.sweep; return e > 360 + 1e-9 ? [{ lo: { t: a.s0 }, hi: { t: 360 } }, { lo: { t: 0 }, hi: { t: e - 360 } }] : [{ lo: { t: a.s0 }, hi: { t: Math.min(e, 360) } }]; };
  for (const ids of ac.values()) {
    const mem = ids.map(i => arcs[i]); if (mem.length < 2) continue; const free = mem.filter(g => !g.fixed); if (!free.length) continue; const ref = mem.reduce((m, q) => q.sweep > m.sweep ? q : m), len = a => a.r * Math.PI / 180 * a.sweep;
    for (const g of free) { touched.add(g.own); before += len(g); }
    let covered = unionIv(mem.filter(g => g.fixed).flatMap(split));
    for (const cls of classes(free, g => shapes[g.own])) {
      const ivs = unionIv(cls.items.flatMap(split)), rep = cls.items.reduce((m, q) => q.sweep > m.sweep ? q : m), look = lookOf(shapes[rep.own]); let rem = subIv(ivs, covered);
      if (rem.length > 1 && rem[0].lo.t <= EPSL && rem.at(-1).hi.t >= 360 - EPSL) { const last = rem.pop(); rem[0] = { lo: last.lo, hi: { t: rem[0].hi.t + 360 } }; }   /* 0° をまたぐ円弧は、1つにつなぐ */
      for (const iv of rem) { const sweep = iv.hi.t - iv.lo.t; after += ref.r * Math.PI / 180 * Math.min(sweep, 360); out.arcShapes.push(sweep >= 360 - EPSL ? { ...look, type: 'circle', cx: ref.cx, cy: ref.cy, r: ref.r, first: rep.own } : { ...look, type: 'arc', cx: ref.cx, cy: ref.cy, r: ref.r, startDeg: iv.lo.t, endDeg: iv.lo.t + sweep, first: rep.own }); }
      covered = unionIv(covered.concat(ivs));
    }
  }
  if (!touched.size) return { shapes, removed: 0, touched: 0 };
  /* ---- 重なった図形の、重なっていない線分も集め、端でつながるものを折れ線につなぎなおす ---- */
  const pieces = out.segPieces.slice(); segs.forEach((g, i) => { if (touched.has(g.own) && !inCluster.has(i)) pieces.push({ a: g.a, b: g.b, look: lookOf(shapes[g.own]), first: g.own }); });
  const byLook = new Map(); for (const pc of pieces) { const k = JSON.stringify(pc.look); if (!byLook.has(k)) byLook.set(k, []); byLook.get(k).push(pc); }
  const used = new Set(shapes.map(s => s.id)); let seq = 0; const freshId = () => { let id; do id = 'dd' + (++seq); while (used.has(id)); used.add(id); return id; }, made = [], nodes = new Map(), cellN = Math.max(tol * 2, 0.04), nk = q => { const cx = Math.floor(q.x / cellN), cy = Math.floor(q.y / cellN); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const n of nodes.get((cx + dx) + ',' + (cy + dy)) || []) if (Math.hypot(n.x - q.x, n.y - q.y) <= tol) return n.id; const n = { x: q.x, y: q.y, id: 'n' + nodes.size }, key = cx + ',' + cy; if (!nodes.has(key)) nodes.set(key, []); nodes.get(key).push(n); return n.id; };   /* 端の近さ（tol mm 以内）で、同じ点とみなす */
  for (const list of byLook.values()) {
    const adj = new Map(), taken = new Set(); list.forEach((pc, i) => { for (const q of [pc.a, pc.b]) { const k = nk(q); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(i); } });
    const walk = (startK, start) => { const pts = [start]; let k = startK; for (;;) { const nxt = (adj.get(k) || []).find(i => !taken.has(i)); if (nxt === undefined) break; taken.add(nxt); const pc = list[nxt], cur = nk(pc.a) === k ? pc.b : pc.a; k = nk(cur); pts.push(cur); } return pts; };
    const emit = (pts, first) => { const look = list[0].look; if (pts.length === 2) made.push({ first, shape: { ...look, id: freshId(), type: 'line', x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y } }); else { const closed = nk(pts[0]) === nk(pts.at(-1)) && pts.length > 3; made.push({ first, shape: { ...look, id: freshId(), type: 'polyline', closed, points: (closed ? pts.slice(0, -1) : pts).map(q => ({ x: q.x, y: q.y })) } }); } };
    for (const [k, ids] of adj) if (ids.length === 1 && !taken.has(ids[0])) { const pc = list[ids[0]], start = nk(pc.a) === k ? pc.a : pc.b; emit(walk(k, start), pc.first); }   /* 端から端へ */
    list.forEach((pc, i) => { if (!taken.has(i)) emit(walk(nk(pc.a), pc.a), pc.first); });   /* 輪（閉じた形）・枝分かれの残り */
  }
  for (const a of out.arcShapes) { const { first, ...shape } = a; made.push({ first, shape: { ...shape, id: freshId() } }); }
  const firstTouched = Math.min(...touched); let inserted = false; const result = [];
  shapes.forEach((s, i) => { if (touched.has(i)) { if (!inserted && i === firstTouched) { inserted = true; for (const m of made.sort((p, q) => p.first - q.first)) result.push(m.shape); } } else result.push(s); });
  return { shapes: result, removed: Math.max(0, before - after), touched: touched.size };
}
/** 小さな菱形・四角（4つの頂点で一周する折れ線・大きさ maxMm 以下）の中心＝4つの頂点の平均。一周＝閉じた折れ線、または始点と終点が同じ位置の開いた折れ線（菱目の作り）。
 *  （事業主の指摘 2026-10-18「菱穴の中心から直線が引けない」：円には中心のスナップがあるが、菱形には無く、頂点にしか吸い付かなかった）。大きな図形・4頂点でない図形・線・円は対象外。戻り値は [{ x, y }]。 */
export function smallLoopCenters(list, { maxMm = 12 } = {}) {
  const out = [];
  for (const s of list || []) {
    if (s?.type !== 'polyline' || !Array.isArray(s.points) || s.points.length < 4 || s.points.length > 5) continue;
    let pts = s.points; const a = pts[0], b = pts[pts.length - 1], same = Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
    if (same) pts = pts.slice(0, -1); else if (!s.closed) continue;
    if (pts.length !== 4 || pts.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y); if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > maxMm + 1e-9) continue;
    out.push({ x: xs.reduce((m, v) => m + v, 0) / 4, y: ys.reduce((m, v) => m + v, 0) / 4 });
  }
  return out;
}
/** 閉じた図形の「中央」＝図形を囲む枠（外接する長方形）の真ん中。閉じた折れ線・ペン、つながって一周する線・円弧・ベジェ（角丸の長方形など）が対象。
 *  （事業主の指摘 2026-10-23「図形の中央を始点にしたいのに、スナップが変なところに出る」：円には中心のスナップがあるが、角丸の長方形などには、辺の中点・円弧の中心・端点しか無く、図形の中央に吸い付かなかった）。
 *  円（中心の点が既にある）・大きさが minMm 未満の輪（菱穴などは smallLoopCenters が扱う）・開いた線は対象外。同じ位置の中央は1つにまとめる。戻り値は [{ x, y }]。 */
export function loopCenters(list, { tol = 0.01, minMm = 3, maxShapes = 600 } = {}) {
  const shapes = (list || []).filter(s => s && ['line', 'arc', 'bezier', 'polyline', 'path'].includes(s.type));
  if (!shapes.length || shapes.length > maxShapes) return [];   /* 600本を超える図面では、つなぎ直しが重くなる（1600本で約0.3秒・図形を直すたびに作り直す）ので、中央は出さない */
  const byId = new Map(shapes.map(s => [s.id, s])), out = [];
  for (const ch of chainShapes(shapes, tol)) {
    if (!ch.closed) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of ch.shapeIds) { const s = byId.get(id); if (!s) continue; const b = bboxOf(s); x0 = Math.min(x0, b.minX); y0 = Math.min(y0, b.minY); x1 = Math.max(x1, b.maxX); y1 = Math.max(y1, b.maxY); }
    if (![x0, y0, x1, y1].every(Number.isFinite) || !(Math.max(x1 - x0, y1 - y0) >= minMm)) continue;
    const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    if (!out.some(o => Math.hypot(o.x - c.x, o.y - c.y) < 1e-6)) out.push(c);
  }
  return out;
}
/** 小さな菱形・四角（4つの頂点で一周する折れ線・大きさ maxMm 以下）の大きさ：長いほうの対角線＝幅 w・短いほうの対角線＝高さ h と、中心。目打ちの穴の大きさ（holeW・holeH）に合わせるために使う。
 *  （事業主の指摘 2026-10-18「菱目の大きさがバラバラ・外周と同じ大きさにしたい」：外周の菱の線は 1.1×0.4mm・目打ちの穴は 2×0.8mm だった）。対象は smallLoopCenters と同じ。戻り値 [{ w, h, x, y }]。 */
export function diamondLoopSizes(list, { maxMm = 12 } = {}) {
  const out = [];
  for (const s of list || []) {
    if (s?.type !== 'polyline' || !Array.isArray(s.points) || s.points.length < 4 || s.points.length > 5) continue;
    let pts = s.points; const a = pts[0], b = pts[pts.length - 1], same = Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
    if (same) pts = pts.slice(0, -1); else if (!s.closed) continue;
    if (pts.length !== 4 || pts.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y); if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > maxMm + 1e-9) continue;
    const d1 = Math.hypot(pts[2].x - pts[0].x, pts[2].y - pts[0].y), d2 = Math.hypot(pts[3].x - pts[1].x, pts[3].y - pts[1].y);
    const lv = d1 >= d2 ? { x: pts[2].x - pts[0].x, y: pts[2].y - pts[0].y } : { x: pts[3].x - pts[1].x, y: pts[3].y - pts[1].y }; let ang = Math.atan2(lv.y, lv.x) * 180 / Math.PI; ang = ((ang % 180) + 180) % 180;   /* 長いほうの対角線の向き（0〜180度） */
    out.push({ w: Math.max(d1, d2), h: Math.min(d1, d2), ang, x: xs.reduce((m, v) => m + v, 0) / 4, y: ys.reduce((m, v) => m + v, 0) / 4 });
  }
  return out;
}
/** 小さな菱形の線（diamondLoopSizes の対象）を、新しい大きさ（幅 w＝長い対角線・高さ h＝短い対角線）に作り直した点の並びを返す。中心・長軸の向き・頂点の並び（始点＝終点の5点／閉じた4点）はそのまま。
 *  各頂点を、長軸方向に w/元の幅・短軸方向に h/元の高さだけ、中心から伸ばし縮みさせる（傾いた平行四辺形でも形の傾きは保つ）。対象でなければ null。 */
export function resizeDiamondLoop(s, w, h) {
  const z = diamondLoopSizes([s])[0]; if (!z || !(w > 0) || !(h > 0) || !(z.w > 1e-9) || !(z.h > 1e-9)) return null;
  const same = Math.hypot(s.points[0].x - s.points[s.points.length - 1].x, s.points[0].y - s.points[s.points.length - 1].y) < 1e-6, base = same ? s.points.slice(0, -1) : s.points;
  const d1 = Math.hypot(base[2].x - base[0].x, base[2].y - base[0].y), d2 = Math.hypot(base[3].x - base[1].x, base[3].y - base[1].y), [a, b] = d1 >= d2 ? [0, 2] : [1, 3], len = Math.hypot(base[b].x - base[a].x, base[b].y - base[a].y);
  const u = { x: (base[b].x - base[a].x) / len, y: (base[b].y - base[a].y) / len }, v = { x: -u.y, y: u.x }, kw = w / z.w; let kh = h / z.h;
  { const [a2, b2] = d1 >= d2 ? [1, 3] : [0, 2], sx = base[b2].x - base[a2].x, sy = base[b2].y - base[a2].y, su = sx * u.x + sy * u.y, sv = sx * v.x + sy * v.y, rem = h * h - (su * kw) ** 2; if (Math.abs(sv) > 1e-9 && rem > 0) kh = Math.sqrt(rem) / Math.abs(sv); }   /* 短い対角線が長い対角線に直角でない形でも、短い対角線の長さがちょうど h になるように */
  const out = base.map(p => { const dx = p.x - z.x, dy = p.y - z.y, du = (dx * u.x + dy * u.y) * kw, dv = (dx * v.x + dy * v.y) * kh; return { x: z.x + u.x * du + v.x * dv, y: z.y + u.y * du + v.y * dv }; });
  return same ? [...out, { ...out[0] }] : out;
}
/** 端と端がつながって、同じ直線上に続く直線（line・2点の開いた折れ線・同じ層）を、1つの辺としてまとめる（1本の辺が、途中で分かれているもの）。
 *  戻り値 [{ ids, p1, p2, mid }]（ids は 2 本以上・p1・p2＝辺全体の両端・mid＝辺全体の中点）。
 *  まとめない：すき間がある（tol 超）・曲がっている・折り返す・重なる・続きの候補が2本以上ある端（どれが続きか決められない）。層が違う線は続きにしない。
 *  （事業主の指摘 2026-10-18「スナップの位置が上下対称のはずなのにずれる」：1本の辺が3本に分かれていて、1本ごとの中点が、下の1本の辺の中点とずれた） */
export function straightRuns(list, { tol = 0.02, cross = 1e-3 } = {}) {
  const lines = [];
  for (const s of list || []) {
    const pts = s.type === 'line' ? [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }] : s.type === 'polyline' && !s.closed && s.points?.length === 2 ? s.points : null; if (!pts) continue;
    const a = pts[0], b = pts[1], len = Math.hypot(b.x - a.x, b.y - a.y); if (!(len > 1e-3) || !Number.isFinite(len)) continue;
    lines.push({ id: s.id, layer: s.layer, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, len, u: { x: (b.x - a.x) / len, y: (b.y - a.y) / len } });
  }
  const cell = 2 * tol, key = (cx, cy) => cx + ',' + cy, grid = new Map(), recs = [];
  lines.forEach((l, i) => [0, 1].forEach(e => { const p = e ? l.b : l.a, rec = { i, e, p, d: e ? { x: -l.u.x, y: -l.u.y } : { x: l.u.x, y: l.u.y } }, k = key(Math.round(p.x / cell), Math.round(p.y / cell)); recs.push(rec); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(rec); }));   /* d＝その端から線の中へ向かう向き */
  const candidates = rec => {   /* その端の続きの候補：同じ層・同じ直線上で、反対向きに伸びる線の端 */
    const out = [], cx = Math.round(rec.p.x / cell), cy = Math.round(rec.p.y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const o of grid.get(key(cx + dx, cy + dy)) || []) {
      if (o.i === rec.i || Math.hypot(o.p.x - rec.p.x, o.p.y - rec.p.y) > tol || lines[o.i].layer !== lines[rec.i].layer) continue;
      if (Math.abs(rec.d.x * o.d.y - rec.d.y * o.d.x) <= cross && rec.d.x * o.d.x + rec.d.y * o.d.y < 0) out.push(o);
    }
    return out;
  };
  const parent = lines.map((_, i) => i), find = i => parent[i] === i ? i : (parent[i] = find(parent[i])), cand = new Map(recs.map(r => [r, candidates(r)]));
  for (const rec of recs) { const c = cand.get(rec); if (c.length === 1 && cand.get(c[0]).length === 1 && cand.get(c[0])[0] === rec) parent[find(rec.i)] = find(c[0].i); }   /* お互いにただ1つの続きのときだけつなぐ */
  const groups = new Map(); lines.forEach((l, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(l); });
  const out = [];
  for (const grp of groups.values()) {
    if (grp.length < 2) continue;
    const R = grp.reduce((m, l) => l.len > m.len ? l : m), t = q => (q.x - R.a.x) * R.u.x + (q.y - R.a.y) * R.u.y, off = q => Math.abs((q.x - R.a.x) * R.u.y - (q.y - R.a.y) * R.u.x), pts = grp.flatMap(l => [l.a, l.b]);
    if (pts.some(q => off(q) > 0.05)) continue;   /* 少しずつ曲がっていく列は、まとめない */
    const lo = pts.reduce((m, q) => t(q) < t(m) ? q : m), hi = pts.reduce((m, q) => t(q) > t(m) ? q : m), span = t(hi) - t(lo), sum = grp.reduce((m, l) => m + l.len, 0);
    if (Math.abs(sum - span) > 0.05 + tol * grp.length) continue;   /* 重なり・折り返しがあれば、まとめない */
    out.push({ ids: grp.map(l => l.id), p1: { x: lo.x, y: lo.y }, p2: { x: hi.x, y: hi.y }, mid: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 } });
  }
  return out;
}
export function straightenPath(s) {
  if (s.type !== 'path' || !s.nodes?.length || s.nodes.length < 2) return s;
  if (!s.nodes.every(n => !n.smooth && n.inX === n.x && n.inY === n.y && n.outX === n.x && n.outY === n.y)) return s;
  const { nodes, closed, type, ...rest } = s;
  if (nodes.length === 2 && !closed) return { ...rest, type: 'line', x1: nodes[0].x, y1: nodes[0].y, x2: nodes[1].x, y2: nodes[1].y };
  return { ...rest, type: 'polyline', closed: !!closed, points: nodes.map(n => ({ x: n.x, y: n.y })) };
}
/** 図形を弧長位置で切り分ける。折れ線・パスを切った残りで、直線だけのものは直線・折れ線のまま返す（トリムで「直線として扱えない」ことが無いように）。 */
export function splitShapeAt(s, positions) {
  const r = splitShapeAtRaw(s, positions); return r.length === 1 && r[0] === s ? r : r.map(straightenPath);
}
function splitShapeAtRaw(s, positions) {
  const len = arcLength(s), closedLoop = (!!s.closed && s.type !== 'circle') || s.type === 'circle'; /* 閉じた図形は、始点（位置 0＝終点）も区切りになりうる（始点にある頂点に別の線がつながっている場合）。円も：始点は右端（角度 0）で、横の直径の線はそこで円と交わる。以前は円だけ始点の切り口が捨てられ、切り口が1つ＝区切れない円になって、トリムで円全体が消えた（事業主 2026-11-07「トリムしても図形全体が消える」） */
  const norm = p => closedLoop && p >= len - 1e-6 && p <= len + 1e-6 ? 0 : p;
  const cuts = [...new Set(positions.map(norm).filter(p => Number.isFinite(p) && (p > 1e-6 || (closedLoop && p >= 0)) && p < len - 1e-6).map(p => +p.toFixed(9)))].sort((x, y) => x - y);
  if (!cuts.length || s.type === 'text' || s.type === 'dimension') return [s];
  const strip = o => { const { id, ...rest } = o; return rest; };
  if (s.type === 'circle') {
    if (cuts.length < 2) return [s];
    const degs = cuts.map(c => c / s.r * 180 / Math.PI);
    return degs.map((d, i) => ({ ...strip(s), type: 'arc', startDeg: d, endDeg: i + 1 < degs.length ? degs[i + 1] : d + (360 - d + degs[0]) }));
  }
  const bounds = [0, ...cuts, len];
  if (s.type === 'line') return bounds.slice(1).map((e, i) => { const p = pointAtLength(s, bounds[i]), q = pointAtLength(s, e); return { ...strip(s), x1: p.x, y1: p.y, x2: q.x, y2: q.y }; });
  if (s.type === 'arc') return bounds.slice(1).map((e, i) => ({ ...strip(s), startDeg: s.startDeg + bounds[i] / s.r * 180 / Math.PI, endDeg: s.startDeg + e / s.r * 180 / Math.PI }));
  // ベジェ・折れ線・path は path に変換し、切断点に節点を挿入してから節点列を分ける。
  /* 折れ線・ベジェ・直線は path に変換して切るが、変換で見た目（点線・色・層・グループなど、形以外の属性）が捨てられるので、元の図形から引き継ぐ（不具合記録 2026-10-17：点線をトリムしたら残りが実線になった） */
  let p = toPath(s); if (s.type !== 'path') { const GEOM = new Set(['id', 'type', 'x1', 'y1', 'x2', 'y2', 'c1x', 'c1y', 'c2x', 'c2y', 'points', 'closed', 'nodes']), look = {}; for (const [k, v] of Object.entries(s)) if (!GEOM.has(k)) look[k] = v; p = { ...look, ...p }; } const have = [0]; { let acc = 0; for (const g of pathSegments(p)) { acc += arcLength(g); have.push(acc); } } /* すでにある節点の位置（始点・頂点）。そこが区切りなら、節点を重ねて足さない（長さ0の線ができる） */
  for (const c of cuts) if (!have.some(h => Math.abs(h - c) < 1e-6)) p = pathInsertNode(p, c);
  const idx = []; let acc = 0; const segs = pathSegments(p);
  for (let i = 0; i < segs.length; i++) { if (cuts.some(c => Math.abs(c - acc) < 1e-6)) idx.push(i); acc += arcLength(segs[i]); }
  if (p.closed) { const n = p.nodes.length, order = [...idx, idx[0] + n]; return order.slice(1).map((e, i) => ({ ...strip(p), closed: false, nodes: Array.from({ length: e - order[i] + 1 }, (_, k) => ({ ...p.nodes[(order[i] + k) % n] })) })).filter(x => x.nodes.length >= 2); }
  const order = [0, ...idx, p.nodes.length - 1];
  return order.slice(1).map((e, i) => ({ ...strip(p), closed: false, nodes: p.nodes.slice(order[i], e + 1).map(n => ({ ...n })) })).filter(x => x.nodes.length >= 2);
}
/** 図形配列から全ペアの交点 [{x,y,ids:[a,b]}] を返す。line／circle は厳密、他は平坦化（公差 tol）して折れ線どうしで求める。 */
export function allIntersections(shapes, tol = 0.01) {
  const out = [], edgesOf = s => { if (s.type === 'line' || s.type === 'circle') return [s]; if (s.type === 'arc' || s.type === 'bezier' || s.type === 'polyline' || s.type === 'path') { const ps = flattenShape(s, tol); return ps.slice(1).map((q, i) => ({ type: 'line', x1: ps[i].x, y1: ps[i].y, x2: q.x, y2: q.y })); } return []; };
  const cache = shapes.map(edgesOf);
  for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) {
    for (const a of cache[i]) for (const b of cache[j]) for (const p of intersections(a, b)) {
      if (!out.some(q => q.ids[0] === shapes[i].id && q.ids[1] === shapes[j].id && distance(p, q) < tol * 5)) out.push({ ...p, ids: [shapes[i].id, shapes[j].id] });
    }
  }
  /* 接している所も交点に数える：開いた図形の端が、相手の図形の上（tol 以内）に乗っている所（角の丸みが線に接する所・ごくわずかに届いていない突き当たり）。
     上の計算は「ぴったり交わる・重なる」所しか拾わない（線分どうしの判定の余裕は 10 億分の 1 mm）。円弧は短い線分に直して比べるうえ、読み込んだ図面の座標には 1 万分の数 mm の誤差があるので、
     見た目は接していても交点が 0 個になり、トリムで線全体が消える・交点で分断できない・交点に吸い付かない、が起きていた（事業主 2026-11-29「なぜ接点が認識されていないのか？そこが根本の問題ではないか？」・記録 1207：円弧の端が線から 0.00024mm 手前）。 */
  /* 円弧・円の途中（端ではない所）に直線が接している所も、1つの交点に数える（事業主 2026-12-16「細長い穴の下の 1/4 がトリムで消せない」）。
     円弧は短い線分に直して比べるので、接する線がほんの少し外にあると交点が 0 個（円弧が丸ごと1区間で消える）、少し食い込むと接点の両側に2つ（ごく小さな残りが出る）になっていた。
     中心から直線までの距離が半径と tol 以内で違うだけなら「接している」とみなし、その近くの交点を、円の上の接点1つに置き換える。0.05mm 離れた線は今までどおり数えない。 */
  const straightsOf = s => { if (s.type === 'line') return [s]; if (s.type !== 'polyline') return null; const P = s.points || [], E = []; for (let k = 1; k < P.length + (s.closed ? 1 : 0); k++) { const a = P[k - 1], b = P[k % P.length]; E.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }); } return E; };
  const round = s => (s.type === 'arc' || s.type === 'circle') && s.r > EPS && [s.cx, s.cy, s.r].every(Number.isFinite);
  for (let i = 0; i < shapes.length; i++) { const E = straightsOf(shapes[i]); if (!E) continue; for (let j = 0; j < shapes.length; j++) {
    if (i === j || !round(shapes[j])) continue; const c = shapes[j], lo = Math.min(i, j), hi = Math.max(i, j), merge = Math.sqrt(2 * c.r * tol) + tol * 5;
    for (const e of E) {
      const dx = e.x2 - e.x1, dy = e.y2 - e.y1, L2 = dx * dx + dy * dy; if (L2 < EPS * EPS) continue;
      const t = ((c.cx - e.x1) * dx + (c.cy - e.y1) * dy) / L2, L = Math.sqrt(L2); if (t < -tol / L || t > 1 + tol / L) continue;
      const fx = e.x1 + t * dx - c.cx, fy = e.y1 + t * dy - c.cy, d = Math.hypot(fx, fy); if (d < EPS || Math.abs(d - c.r) > tol) continue;
      const q = { x: c.cx + fx / d * c.r, y: c.cy + fy / d * c.r }; if (c.type === 'arc' && !onArc(c, Math.atan2(fy, fx) * 180 / Math.PI)) continue;
      for (let k = out.length - 1; k >= 0; k--) if (out[k].ids[0] === shapes[lo].id && out[k].ids[1] === shapes[hi].id && distance(out[k], q) < merge) out.splice(k, 1);
      out.push({ x: q.x, y: q.y, ids: [shapes[lo].id, shapes[hi].id] });
    }
  } }
  const open = s => (s.type === 'line' || s.type === 'arc' || s.type === 'bezier' || ((s.type === 'polyline' || s.type === 'path') && !s.closed)) && !(s.type === 'arc' && Math.abs(s.endDeg - s.startDeg) >= 360 - 1e-9);
  const curve = s => ['line', 'circle', 'arc', 'bezier', 'polyline', 'path'].includes(s.type);
  const ends = shapes.map(s => { if (!open(s)) return null; try { const L = arcLength(s); return L > EPS ? [pointAtLength(s, 0), pointAtLength(s, L)] : null; } catch { return null; } });
  const boxes = shapes.map(s => { if (!curve(s)) return null; try { const b = bboxOf(s); return b && [b.minX, b.maxX, b.minY, b.maxY].every(Number.isFinite) ? b : null; } catch { return null; } });
  for (let i = 0; i < shapes.length; i++) { if (!ends[i]) continue; for (let j = 0; j < shapes.length; j++) {
    if (i === j || !boxes[j]) continue; const b = boxes[j], lo = Math.min(i, j), hi = Math.max(i, j);
    for (const e of ends[i]) {
      if (e.x < b.minX - tol || e.x > b.maxX + tol || e.y < b.minY - tol || e.y > b.maxY + tol || distToShape(shapes[j], e) > tol) continue;
      if (!out.some(q => q.ids[0] === shapes[lo].id && q.ids[1] === shapes[hi].id && distance(e, q) < tol * 5)) out.push({ x: e.x, y: e.y, ids: [shapes[lo].id, shapes[hi].id] });
    }
  } }
  return out;
}
/** 図形・クリック点・他図形群から、交点と端点で区切った区間のうち点を含む区間を除いた図形配列を返す（トリム）。keep=true は点を含む区間だけ残す。 */
/** ペンの線（path）の「角になっている節点」の位置（線に沿った長さ）。入ってくる向きと出ていく向きが 1 度より大きく折れている節点。開いた線の両端は数えない（事業主 2026-11-30「トリムで直線と曲線両方が消える」→ A：角の節点でも区切る）。 */
export function pathCornerLengths(s) {
  if (s?.type === 'polyline') return polylineCornerLengths(s);   /* 折れ線も、角（向きが変わる点）で区切る（事業主 2026-12-14「１辺だけトリムしたいのにできない」：コの字の3辺が1本の折れ線で、下の辺を押すと3辺まとめて消えた） */
  const N = s?.type === 'path' ? s.nodes : null, out = []; if (!N || N.length < 2) return out; const n = N.length, len = arcLength(s);
  const dir = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay); return L > 1e-9 ? { x: (bx - ax) / L, y: (by - ay) / L } : null; };
  for (let i = s.closed ? 0 : 1; i < (s.closed ? n : n - 1); i++) {
    const c = N[i], a = N[(i - 1 + n) % n], b = N[(i + 1) % n];
    const din = dir(c.inX, c.inY, c.x, c.y) || dir(a.outX, a.outY, c.x, c.y) || dir(a.x, a.y, c.x, c.y), dout = dir(c.x, c.y, c.outX, c.outY) || dir(c.x, c.y, b.inX, b.inY) || dir(c.x, c.y, b.x, b.y);
    if (!din || !dout || din.x * dout.x + din.y * dout.y > Math.cos(Math.PI / 180)) continue;
    const at = projectOnPath(s, c).s; if (s.closed || (at > 1e-6 && at < len - 1e-6)) out.push(at);
  }
  return out;
}
/** 折れ線の角（向きが 1° より大きく変わる点）の、始点からの長さ。開いた線の両端は数えない。閉じた線は始点の角も数える（0）。長さ0の辺は飛ばす。 */
function polylineCornerLengths(s) {
  const P = (s.points || []).filter((q, i, a) => i === 0 || Math.hypot(q.x - a[i - 1].x, q.y - a[i - 1].y) > 1e-9), out = []; if (s.closed && P.length > 1 && Math.hypot(P[0].x - P[P.length - 1].x, P[0].y - P[P.length - 1].y) <= 1e-9) P.pop();
  const n = P.length; if (n < 3) return out; const len = arcLength(s), cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
  for (let i = s.closed ? 0 : 1; i < (s.closed ? n : n - 1); i++) {
    const a = P[(i - 1 + n) % n], c = P[i], b = P[(i + 1) % n], la = Math.hypot(c.x - a.x, c.y - a.y), lb = Math.hypot(b.x - c.x, b.y - c.y); if (la < 1e-9 || lb < 1e-9) continue;
    if (((c.x - a.x) * (b.x - c.x) + (c.y - a.y) * (b.y - c.y)) / (la * lb) > Math.cos(Math.PI / 180)) continue;
    if (s.closed || (cum[i] > 1e-6 && cum[i] < len - 1e-6)) out.push(cum[i]);
  }
  return out;
}
export function trimAt(s, p, others, { keep = false, tol = 0.01, corners = false } = {}) {
  const len = arcLength(s); if (len < EPS || s.type === 'text' || s.type === 'dimension') return null;
  const cuts = allIntersections([s, ...others.filter(o => o.id !== s.id)], tol).filter(q => q.ids.includes(s.id)).map(q => projectOnPath(s, q).s);
  if (corners) cuts.push(...pathCornerLengths(s));   /* トリム：ペンの線・角のある線（矩形など）は、角でも区切る。残った辺は1本ずつの直線になる（つながった線はダブルクリックで全部選べる・事業主 2026-12-14） */
  const parts = splitShapeAt(s, cuts);
  if (parts.length < 2 && s.type !== 'circle') { /* 端だけが他の図形に接している線（飛び出した線）：交点の外側は線全体なので、切り取ると線ごと消える */
    const open = !s.closed, atEnd = cuts.some(c => c < 1e-6 + tol || c > len - tol - 1e-6);
    if (open && !cuts.length) { if (keep) return null; const whole = []; whole.isolated = true; return whole; }   /* 交点が1つも無い開いた線（ほかの線に触れていない点線など）：線全体が「1つの区間」なので、切り取ると線ごと消える（事業主 2026-10-27「トリムで点線が消せない」）。残す側を選ぶときは、消すものが無いので断る。閉じた図形は、誤って全体を消さないよう従来どおり断る。isolated は、画面が「交点が無いので線ごと消した」と案内するための印 */
    return open && atEnd ? (keep ? [s] : []) : null;
  }
  const hit = parts.reduce((best, part) => distToShape(part, p) < distToShape(best, p) ? part : best);
  return keep ? [hit] : parts.filter(part => part !== hit);
}
/** .lcc の取り込みで作る層（lcc-… ・ lc0, lc1…）の id か。 */
export const isLccLayerId = id => /^(lcc-|lc\d)/.test(id || '');
/** 穴が、経路の線の層に左右されない「独立した穴」か：.lcc から取り込んだ穴（ownVisible）。古い図（印の無い取り込み穴）は、経路の線がすべて .lcc の層（または見えない補助の線）にあるものを同じに扱う。 */
export function ownHolePathIds(doc) {
  const byId = new Map(doc.shapes.map(s => [s.id, s])), out = new Set();
  for (const p of doc.paths) if (p.shapeIds.length && p.shapeIds.every(id => { const s = byId.get(id); return s && (s.holeLink || isLccLayerId(s.layer)); })) out.add(p.id);
  return out;
}
export const holeIsOwn = (h, ownPaths) => !!h.ownVisible || ownPaths.has(h.pathId);

/** 2本の曲線（直線・円弧・円・ベジェ・ペン・折れ線）の交点のそばを、半径 r の円弧でなめらかにつなぐ。pA・pB は、それぞれ残したい側（腕）の上でクリックした点。
 *  戻り値 { arc, a, b }（arc＝つなぎの円弧、a・b＝切って残した曲線）か、成り立たないとき null。曲線は細かい折れ線で計算するので、接する点は 0.01mm 程度の誤差。 */
export function filletCurves(sA, pA, sB, pB, r) {
  /* 円は、接点で切るだけにして欠けさせない（一周ぶんの円弧にする）。以前は 0 度の位置でも切れて、円の大半が消えた。2本目の線も丸めると、2つの接点の間（クリックしなかった側）だけが消える（事業主 2026-11-30「直線と円を滑らかに丸めて結合したい」） */
  const whole = (src, part, q) => { if (src?.type !== 'circle' || !part) return part; const deg = Math.atan2(q.y - src.cy, q.x - src.cx) * 180 / Math.PI; return { ...src, type: 'arc', startDeg: deg, endDeg: deg + 360 }; };
  const done = res => res ? { arc: res.arc, a: whole(sA, res.a, res.qa), b: whole(sB, res.b, res.qb) } : null;
  const first = filletCurvesRaw(sA, pA, sB, pB, r); if (first) return done(first);
  /* 交わっていない直線（円に届いていない・端が触れているだけ）は、直線をのばして丸める。残すのは、もとの直線のクリックした側の端から接点まで（接点がその端より手前に来るときは作らない） */
  /* 2点だけの開いた折れ線は、直線と同じにのばす（事業主 2026-12-11「丸められない」：縦の点線が2点の折れ線で、下の線に届いていなかった）。結果は折れ線に戻す */
  const two = s => s?.type === 'polyline' && !s.closed && s.points?.length === 2, asLine = s => two(s) ? { ...s, type: 'line', x1: s.points[0].x, y1: s.points[0].y, x2: s.points[1].x, y2: s.points[1].y } : s;
  const toPoly = (orig, ln) => { if (!two(orig) || ln?.type !== 'line') return ln; const { x1, y1, x2, y2, ...rest } = ln; return { ...rest, ...orig, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] }; };
  if (two(sA) || two(sB)) { const r2 = filletCurves(asLine(sA), pA, asLine(sB), pB, r); return r2 ? { ...r2, a: toPoly(sA, r2.a), b: toPoly(sB, r2.b) } : null; }
  if (sA?.type !== 'line' && sB?.type !== 'line') return null;
  const size = s => { try { const b = bboxOf(s); return Math.hypot(b.maxX - b.minX, b.maxY - b.minY); } catch { return 0; } }, reach = size(sA) + size(sB) + distance(pA, pB) + 4 * r + 10;
  const longer = s => { if (s.type !== 'line') return s; const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1); if (L < EPS) return s; const ux = (s.x2 - s.x1) / L, uy = (s.y2 - s.y1) / L; return { ...s, x1: s.x1 - ux * reach, y1: s.y1 - uy * reach, x2: s.x2 + ux * reach, y2: s.y2 + uy * reach }; };
  const res = filletCurvesRaw(longer(sA), pA, longer(sB), pB, r); if (!res) return null;
  const back = (src, q, click) => {   /* のばした直線の結果を、もとの直線の端からに戻す */
    if (src.type !== 'line') return true; const L = Math.hypot(src.x2 - src.x1, src.y2 - src.y1), ux = (src.x2 - src.x1) / L, uy = (src.y2 - src.y1) / L, at = p => (p.x - src.x1) * ux + (p.y - src.y1) * uy, tq = at(q), tc = Math.max(0, Math.min(L, at(click)));
    if (tc < tq) return tq > 1e-6 ? { ...src, x2: q.x, y2: q.y } : null; return tq < L - 1e-6 ? { ...src, x1: q.x, y1: q.y } : null;
  };
  const a = back(sA, res.qa, pA), b = back(sB, res.qb, pB); if (!a || !b) return null;
  return done({ arc: res.arc, a: a === true ? res.a : a, b: b === true ? res.b : b, qa: res.qa, qb: res.qb });
}
function filletCurvesRaw(sA, pA, sB, pB, r) {
  const okType = s => ['line', 'polyline', 'arc', 'bezier', 'path', 'circle'].includes(s?.type) && !(s.closed && s.type !== 'circle');
  if (!(r > 0) || !okType(sA) || !okType(sB)) return null;
  const asArc = s => s.type === 'circle' ? { ...s, type: 'arc', startDeg: 0, endDeg: 360 } : s, A = asArc(sA), B = asArc(sB);
  const PA = flattenShape(A, 0.005), PB = flattenShape(B, 0.005); if (!PA || !PB || PA.length < 2 || PB.length < 2) return null;
  const cum = P => P.reduce((c, q, i) => (c.push(i ? c[i - 1] + distance(q, P[i - 1]) : 0), c), []), cA = cum(PA), cB = cum(PB);
  const segHit = (a, b, c, d) => { const v = { x: b.x - a.x, y: b.y - a.y }, w = { x: d.x - c.x, y: d.y - c.y }, den = cross(v, w); if (Math.abs(den) < 1e-12) return null; const e = { x: c.x - a.x, y: c.y - a.y }, t = cross(e, w) / den, u = cross(e, v) / den; return t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9 ? null : { x: a.x + v.x * t, y: a.y + v.y * t }; };
  const crossings = (P, Q) => { const out = []; for (let i = 1; i < P.length; i++) for (let j = 1; j < Q.length; j++) { const h = segHit(P[i - 1], P[i], Q[j - 1], Q[j]); if (h) out.push(h); } return out; };
  const project = (P, C, q) => { let best = { d: Infinity }; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], v = { x: b.x - a.x, y: b.y - a.y }, n = dot(v, v), t = n ? Math.max(0, Math.min(1, dot({ x: q.x - a.x, y: q.y - a.y }, v) / n)) : 0, pt = { x: a.x + v.x * t, y: a.y + v.y * t }, d = distance(pt, q); if (d < best.d) best = { d, pt, s: C[i - 1] + t * Math.sqrt(n), side: Math.sign(cross(v, { x: q.x - pt.x, y: q.y - pt.y })) }; } return best; };
  const mid = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 }, X = crossings(PA, PB).sort((p, q) => distance(p, mid) - distance(q, mid))[0]; if (!X) return null;
  const sideA = project(PA, cA, pB).side, sideB = project(PB, cB, pA).side; if (!sideA || !sideB) return null;
  let center = null;
  for (const da of [r, -r]) for (const db of [r, -r]) {
    const oa = offsetPolyline(PA, da, false, { join: 'miter' }), ob = offsetPolyline(PB, db, false, { join: 'miter' }); if (oa.length < 2 || ob.length < 2) continue;
    for (const C of crossings(oa, ob)) if (project(PA, cA, C).side === sideA && project(PB, cB, C).side === sideB && (!center || distance(C, X) < distance(center, X))) center = C;
  }
  if (!center) return null;
  const qa = project(PA, cA, center), qb = project(PB, cB, center); if (Math.abs(qa.d - r) > 0.02 || Math.abs(qb.d - r) > 0.02) return null;
  const sa = qa.s * arcLength(A) / cA.at(-1), sb = qb.s * arcLength(B) / cB.at(-1), keep = (S, P, C, pt, s, click) => { const parts = splitShapeAt(S, [s]); if (parts.length < 2) return null; return project(P, C, click).s < pt.s ? parts[0] : parts[1]; };
  const a = keep(A, PA, cA, qa, sa, pA), b = keep(B, PB, cB, qb, sb, pB); if (!a || !b) return null;
  const ang = q => norm(Math.atan2(q.y - center.y, q.x - center.x) * 180 / Math.PI), a1 = ang(qa.pt), a2 = ang(qb.pt), d = norm(a2 - a1);
  const arc = d <= 180 ? { type: 'arc', cx: center.x, cy: center.y, r, startDeg: a1, endDeg: a1 + d } : { type: 'arc', cx: center.x, cy: center.y, r, startDeg: a2, endDeg: a2 + norm(a1 - a2) };
  return { arc, a, b, qa: qa.pt, qb: qb.pt };
}

/** 2本の直線の角を丸める（kind='fillet'）／面取りする（'chamfer'）。端がつながっていなくても、交わっていなくても、2本をのばした交点を角にする（のばす・切り詰める）。
 *  p1・p2 は、それぞれ残したい側（腕）の上でクリックした点。戻り値 { arc, a, b }（arc＝丸めの円弧または面取りの線、a・b＝残した直線）か、平行・長さ不足などで成り立たないとき null。 */
export function roundLinesAt(l1, p1, l2, p2, r, kind = 'fillet') {
  if (!(r > 0) || l1?.type !== 'line' || l2?.type !== 'line') return null;
  const v = { x: l1.x2 - l1.x1, y: l1.y2 - l1.y1 }, w = { x: l2.x2 - l2.x1, y: l2.y2 - l2.y1 }, den = cross(v, w);
  if (Math.abs(den) < 1e-9 * Math.hypot(v.x, v.y) * Math.hypot(w.x, w.y)) return null; /* 平行 */
  const t = cross({ x: l2.x1 - l1.x1, y: l2.y1 - l1.y1 }, w) / den, C = { x: l1.x1 + v.x * t, y: l1.y1 + v.y * t };
  const farOf = (l, q) => { const e = [{ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 }], s = e.map(pt => dot({ x: pt.x - C.x, y: pt.y - C.y }, { x: q.x - C.x, y: q.y - C.y })); return s[0] >= s[1] ? { pt: e[0], first: true } : { pt: e[1], first: false }; };
  const A = farOf(l1, p1), B = farOf(l2, p2); if (distance(A.pt, C) < EPS || distance(B.pt, C) < EPS) return null;
  const VA = { type: 'line', x1: A.pt.x, y1: A.pt.y, x2: C.x, y2: C.y }, VB = { type: 'line', x1: B.pt.x, y1: B.pt.y, x2: C.x, y2: C.y };
  const arc = (kind === 'chamfer' ? chamferCorner : filletCorner)(VA, VB, r); if (!arc) return null;
  const ends = arc.type === 'arc' ? [circlePoint(arc, arc.startDeg), circlePoint(arc, arc.endDeg)] : [{ x: arc.x1, y: arc.y1 }, { x: arc.x2, y: arc.y2 }];
  const pa = ends.reduce((m, q) => distToShape(VA, m) <= distToShape(VA, q) ? m : q), pb = ends.find(q => q !== pa) || ends[1];
  const rebuild = (F, q) => F.first ? { x1: F.pt.x, y1: F.pt.y, x2: q.x, y2: q.y } : { x1: q.x, y1: q.y, x2: F.pt.x, y2: F.pt.y };
  return { arc, a: { ...l1, ...rebuild(A, pa) }, b: { ...l2, ...rebuild(B, pb) } };
}

/** 線 base の、角 C と反対側の端から先へ、同じ直線上で端どうしがつながっている線を順にたどる（層・種類が違ってもよい。呼ぶ側で直線にそろえて渡す）。
 *  lines＝候補（{ id, x1, y1, x2, y2 }）。戻り値＝[{ id, near, far }]（近い順。near＝角側の端・far＝先の端）。折れ曲がる線・折り返す線・端が離れた線は入らない。 */
export function collinearChain(lines, base, C, tol = 1e-4) {
  const ends = l => [{ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 }], [p0, p1] = ends(base), farEnd = distance(p0, C) <= distance(p1, C) ? p1 : p0, nearEnd = farEnd === p1 ? p0 : p1, len = distance(nearEnd, farEnd);
  if (len < EPS) return [];
  const u = { x: (farEnd.x - nearEnd.x) / len, y: (farEnd.y - nearEnd.y) / len }, out = [], used = new Set([base.id]); let E = farEnd;
  for (;;) {
    let found = null;
    for (const l of lines) {
      if (used.has(l.id)) continue;
      const [a, b] = ends(l), aNear = distance(a, E) <= tol, bNear = distance(b, E) <= tol; if (aNear === bNear) continue;
      const nr = aNear ? a : b, fr = aNear ? b : a, d = distance(nr, fr); if (d < EPS) continue;
      const v = { x: (fr.x - nr.x) / d, y: (fr.y - nr.y) / d };
      if (dot(u, v) > 0 && Math.abs(cross(u, v)) < 1e-6) { found = { id: l.id, near: nr, far: fr }; break; }
    }
    if (!found) break; used.add(found.id); out.push(found); E = found.far;
  }
  return out;
}

/** 端（角）を共有する2本の直線 l1・l2 の角を、それぞれの先につながった同じ直線上の線（chain1・chain2＝collinearChain の戻り値）まで含めて丸める（'fillet'）／面取りする（'chamfer'）。
 *  戻り値 { arc, side1, side2 }：side＝その辺の編集の列（角に近い順）。{ id, remove:true }＝丸めの内側に入って消す線／{ id, near, to }＝角側の端 near を接点 to へ切り詰める線。成り立たない（平行・続きを足しても入らない）とき null。 */
export function roundChainAt(l1, chain1, l2, chain2, r, kind = 'fillet') {
  if (!(r > 0) || l1?.type !== 'line' || l2?.type !== 'line') return null;
  const a = [{ x: l1.x1, y: l1.y1 }, { x: l1.x2, y: l1.y2 }], b = [{ x: l2.x1, y: l2.y1 }, { x: l2.x2, y: l2.y2 }]; let C = null;
  for (const p of a) for (const q of b) if (distance(p, q) < EPS) C = p;
  if (!C) return null;
  const farOf = (l, ch) => ch.length ? ch.at(-1).far : (distance({ x: l.x1, y: l.y1 }, C) <= distance({ x: l.x2, y: l.y2 }, C) ? { x: l.x2, y: l.y2 } : { x: l.x1, y: l.y1 });
  const F1 = farOf(l1, chain1), F2 = farOf(l2, chain2), M1 = { type: 'line', x1: C.x, y1: C.y, x2: F1.x, y2: F1.y }, M2 = { type: 'line', x1: C.x, y1: C.y, x2: F2.x, y2: F2.y };
  const arc = (kind === 'chamfer' ? chamferCorner : filletCorner)(M1, M2, r); if (!arc) return null;
  const ends = arc.type === 'arc' ? [circlePoint(arc, arc.startDeg), circlePoint(arc, arc.endDeg)] : [{ x: arc.x1, y: arc.y1 }, { x: arc.x2, y: arc.y2 }];
  const pa = ends.reduce((m, q) => distToShape(M1, m) <= distToShape(M1, q) ? m : q), pb = ends.find(q => q !== pa) || ends[1];
  const edits = (l, ch, P) => {
    const farPt = distance({ x: l.x1, y: l.y1 }, C) <= distance({ x: l.x2, y: l.y2 }, C) ? { x: l.x2, y: l.y2 } : { x: l.x1, y: l.y1 }, t = distance(C, P), out = []; let cum = 0;
    for (const e of [{ id: l.id, near: C, far: farPt }, ...ch]) { const end = cum + distance(e.near, e.far); if (end <= t + 1e-6) out.push({ id: e.id, remove: true }); else { if (cum < t - 1e-6) out.push({ id: e.id, near: e.near, to: P }); break; } cum = end; }
    return out;
  };
  return { arc, side1: edits(l1, chain1, pa), side2: edits(l2, chain2, pb) };
}

/** 2本の直線の角に入る、丸めの半径（面取りは寸法）の最大値と、それを決めている短い線の長さ。平行などで決められないとき null。 */
export function cornerLimit(l1, p1, l2, p2, kind = 'fillet') {
  if (l1?.type !== 'line' || l2?.type !== 'line') return null;
  const v = { x: l1.x2 - l1.x1, y: l1.y2 - l1.y1 }, w = { x: l2.x2 - l2.x1, y: l2.y2 - l2.y1 }, den = cross(v, w);
  if (Math.abs(den) < 1e-9 * Math.hypot(v.x, v.y) * Math.hypot(w.x, w.y)) return null;
  const t = cross({ x: l2.x1 - l1.x1, y: l2.y1 - l1.y1 }, w) / den, C = { x: l1.x1 + v.x * t, y: l1.y1 + v.y * t };
  const farOf = (l, q) => { const e = [{ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 }]; return dot({ x: e[0].x - C.x, y: e[0].y - C.y }, { x: q.x - C.x, y: q.y - C.y }) >= dot({ x: e[1].x - C.x, y: e[1].y - C.y }, { x: q.x - C.x, y: q.y - C.y }) ? e[0] : e[1]; };
  const A = farOf(l1, p1), B = farOf(l2, p2), la = distance(A, C), lb = distance(B, C); if (la < EPS || lb < EPS) return null;
  const u = { x: (A.x - C.x) / la, y: (A.y - C.y) / la }, z = { x: (B.x - C.x) / lb, y: (B.y - C.y) / lb }, theta = Math.acos(Math.max(-1, Math.min(1, dot(u, z))));
  if (theta < EPS || Math.PI - theta < EPS) return null;
  const short = Math.min(la, lb); return { max: kind === 'chamfer' ? short : short * Math.tan(theta / 2), short };
}

/** 書き出し用：端どうしがつながった線を、1本の続いた線（type 'path'）にまとめる（事業主 2026-11-19「レーザー加工機で加工する際に、線と線の境目でひっかかる感じがする」：
 *  図形1本ごとに別の線で書き出すので、加工機が境目ごとに止まって、レーザーを入れ直していた）。入力は変えない。返す値 { shapes, merged（まとめた図形の数）, made（できた線の数） }。
 *  対象＝開いた 直線・円弧・制御点つきの曲線・折れ線・ペンの線。まとめるのは、層・線の種類・色などの見た目が同じで、端が tol(mm) 以内で重なり、その点に集まる端がちょうど2つの所だけ（3本以上が集まる分かれ道では切る）。
 *  そのまま残す＝keepIds の図形（縫い穴の経路が付いた線）・塗りや質感の付いた図形・金具・ファスナー・見えない補助の線。円弧は 90°以下ごとの曲線に置き換える（半径に対するずれは 0.03% 以下）。
 *  一周してつながれば、閉じた線にする。できた線には chained: true の印を付け、id・見た目は先頭の図形のものを使う。並びは、先頭の図形の位置。 */
export function chainStrokes(shapes, { tol = 0.02, keepIds = null } = {}) {
  const GEOM = new Set(['id', 'type', 'x1', 'y1', 'x2', 'y2', 'c1x', 'c1y', 'c2x', 'c2y', 'points', 'nodes', 'closed', 'cx', 'cy', 'r', 'startDeg', 'endDeg', 'joined', 'groupId']);
  const N = (x, y, inX = x, inY = y, outX = x, outY = y) => ({ x, y, inX, inY, outX, outY, smooth: false }), fin = v => Number.isFinite(v);
  const nodesOf = s => {
    if (s.type === 'line') return [N(s.x1, s.y1), N(s.x2, s.y2)];
    if (s.type === 'bezier') return [N(s.x1, s.y1, s.x1, s.y1, s.c1x, s.c1y), N(s.x2, s.y2, s.c2x, s.c2y, s.x2, s.y2)];
    if (s.type === 'polyline') return s.closed || !Array.isArray(s.points) || s.points.length < 2 ? null : s.points.map(q => N(q.x, q.y));
    if (s.type === 'path') return s.closed || !Array.isArray(s.nodes) || s.nodes.length < 2 ? null : s.nodes.map(n => ({ x: n.x, y: n.y, inX: n.inX, inY: n.inY, outX: n.outX, outY: n.outY, smooth: false }));
    if (s.type === 'arc') { const sweep = arcSweep(s); if (!(sweep > 1e-9) || sweep >= 360 || !(s.r > 0)) return null; const n = Math.max(1, Math.ceil(sweep / 90 - 1e-9)), step = sweep / n * Math.PI / 180, k = 4 / 3 * Math.tan(step / 4) * s.r, a0 = s.startDeg * Math.PI / 180, out = []; for (let i = 0; i <= n; i++) { const a = a0 + step * i, x = s.cx + s.r * Math.cos(a), y = s.cy + s.r * Math.sin(a), tx = -Math.sin(a) * k, ty = Math.cos(a) * k; out.push(N(x, y, i ? x - tx : x, i ? y - ty : y, i < n ? x + tx : x, i < n ? y + ty : y)); } return out; }
    return null;
  };
  const eligible = s => !(keepIds && keepIds.has(s.id)) && !s.holeLink && !s.hw && !s.hwHole && !s.foldSec && !s.zipper && !s.leather && !s.texture && !s.metal && !s.noOutput;
  const lookKey = s => JSON.stringify(Object.keys(s).filter(k => !GEOM.has(k)).sort().map(k => [k, s[k]]));
  const items = []; shapes.forEach((s, at) => { if (!eligible(s)) return; const nodes = nodesOf(s); if (!nodes || !nodes.every(n => [n.x, n.y, n.inX, n.inY, n.outX, n.outY].every(fin))) return; items.push({ s, at, nodes, key: lookKey(s), used: false }); });
  const cell = Math.max(tol, 1e-6), grid = new Map(), ck = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell), endOf = (it, last) => it.nodes[last ? it.nodes.length - 1 : 0];
  items.forEach(it => { for (const last of [false, true]) { const p = endOf(it, last), k = it.key + '|' + ck(p.x, p.y); if (!grid.has(k)) grid.set(k, []); grid.get(k).push({ it, last }); } });
  /** 点（図形 it の端 last）に集まる、同じ見た目の、ほかの端の一覧 */
  const meet = (it, last) => { const p = endOf(it, last), cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), out = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const o of grid.get(it.key + '|' + (cx + dx) + ',' + (cy + dy)) || []) if (!(o.it === it && o.last === last) && distance(endOf(o.it, o.last), p) <= tol) out.push(o); return out; };
  /** 端 last の先に続く相手（ちょうど1つ・自分自身でない・まだ使っていない）。無ければ null */
  const next = (it, last) => { const m = meet(it, last); return m.length === 1 && m[0].it !== it && !m[0].it.used ? m[0] : null; };
  const rev = nodes => nodes.slice().reverse().map(n => ({ ...n, inX: n.outX, inY: n.outY, outX: n.inX, outY: n.inY }));
  const made = new Map(), drop = new Set(); let merged = 0;
  for (const it of items) {
    if (it.used) continue; it.used = true;
    const chain = [{ it, flip: false }];
    for (let c = next(it, true); c; c = next(c.it, !c.last)) { c.it.used = true; chain.push({ it: c.it, flip: c.last }); }   /* 終わりの側へたどる：相手の端が「始まり」ならそのまま、「終わり」なら向きを逆に */
    for (let c = next(it, false); c; c = next(c.it, !c.last)) { c.it.used = true; chain.unshift({ it: c.it, flip: !c.last }); }   /* 始まりの側へたどる */
    if (chain.length < 2) continue;
    const head = chain[0], tail = chain[chain.length - 1], hm = meet(head.it, head.flip), tm = meet(tail.it, !tail.flip);
    const closed = hm.length === 1 && tm.length === 1 && hm[0].it === tail.it && hm[0].last === !tail.flip;   /* 先頭の始まりと、末尾の終わりが、2つだけで重なる＝一周 */
    const nodes = [];
    for (const c of chain) { const ns = c.flip ? rev(c.it.nodes) : c.it.nodes.map(n => ({ ...n })); if (nodes.length) { const a = nodes[nodes.length - 1], b = ns[0]; a.outX = b.outX + (a.x - b.x); a.outY = b.outY + (a.y - b.y); nodes.push(...ns.slice(1)); } else nodes.push(...ns); }
    if (closed) { const a = nodes[0], z = nodes.pop(); a.inX = z.inX + (a.x - z.x); a.inY = z.inY + (a.y - z.y); }
    const first = chain.reduce((m, c) => (c.it.at < m.it.at ? c : m), chain[0]).it, look = {}; for (const [k, v] of Object.entries(first.s)) if (!GEOM.has(k)) look[k] = v;
    made.set(first.at, { ...look, id: first.s.id, type: 'path', closed, nodes, chained: true }); for (const c of chain) if (c.it !== first) drop.add(c.it.at); merged += chain.length;
  }
  if (!made.size) return { shapes, merged: 0, made: 0 };
  const out = []; shapes.forEach((s, at) => { if (made.has(at)) out.push(made.get(at)); else if (!drop.has(at)) out.push(s); });
  return { shapes: out, merged, made: made.size };
}

/** 点 p から円（円弧）c へ引いた接線の接点（0〜2個）。p が円の中・円の上なら空。円弧は、弧の上にある接点だけ（事業主 2026-11-30「接線を引く機能も欲しい」）。 */
export function tangentPointsFrom(c, p) {
  const d = Math.hypot(p.x - c.cx, p.y - c.cy); if (!(c.r > 0) || !(d > c.r + 1e-9)) return [];
  const base = Math.atan2(p.y - c.cy, p.x - c.cx), al = Math.acos(c.r / d);
  return [base + al, base - al].filter(a => c.type !== 'arc' || onArc(c, a * 180 / Math.PI)).map(a => ({ x: c.cx + c.r * Math.cos(a), y: c.cy + c.r * Math.sin(a) }));
}
/** 2つの円（円弧）の共通の接線。外側2本（重なっていても、片方がもう片方の中に入り込んでいなければある）と、内側2本（離れているときだけ）。戻り値は { a, b }＝それぞれの円の上の接点 の配列。円弧は、弧の上にある接点だけ。 */
export function commonTangents(c1, c2) {
  const d = Math.hypot(c2.cx - c1.cx, c2.cy - c1.cy), out = []; if (!(c1.r > 0) || !(c2.r > 0) || d < 1e-9) return out;
  const base = Math.atan2(c2.cy - c1.cy, c2.cx - c1.cx), on = (c, a) => c.type !== 'arc' || onArc(c, a * 180 / Math.PI), pt = (c, a) => ({ x: c.cx + c.r * Math.cos(a), y: c.cy + c.r * Math.sin(a) });
  const add = (cos, inner) => { if (!(Math.abs(cos) < 1 - 1e-12)) return; const be = Math.acos(cos); for (const a of [base + be, base - be]) { const a2 = inner ? a + Math.PI : a; if (on(c1, a) && on(c2, a2)) out.push({ a: pt(c1, a), b: pt(c2, a2) }); } };
  add((c1.r - c2.r) / d, false); add((c1.r + c2.r) / d, true);
  return out;
}

/* ───────── 対称に直す（事業主 2026-12-02「左右対称チェックのエラーを自動修正できるか？ 反転させた場合の位置との中間線を修正候補とすればうまくいくような気がする」→ 決定A：中間に寄せる）─────────
   図形ごとに、軸で折り返すと重なる相手（同じ種類・同じ点の数。軸をまたぐ図形は自分自身）をさがし、「自分」と「相手を折り返した形」の中間に直す。相手は、その中間を折り返した形にする（両方が、ずれの半分ずつ動く）。
   相手がいない図形・点の数が違う図形は直さない。直すと、つながっていた端が離れる図形も直さない（その数を返す）。 */
const symP = (x, y) => ({ x, y });
/** 形を決める点の並び。{ pts, r?（円の半径）, nodes?（曲線の節点の数）}。扱えない種類・数字でない座標は null。円弧は「始点・終点・弧の真ん中の点」（3点で円弧が決まる）。 */
function symForm(s) {
  let f = null;
  if (s.type === 'line') f = { pts: [symP(s.x1, s.y1), symP(s.x2, s.y2)] };
  else if (s.type === 'bezier') f = { pts: [symP(s.x1, s.y1), symP(s.c1x, s.c1y), symP(s.c2x, s.c2y), symP(s.x2, s.y2)] };
  else if (s.type === 'circle') f = { pts: [symP(s.cx, s.cy)], r: s.r };
  else if (s.type === 'arc') f = Math.abs(s.endDeg - s.startDeg) >= 360 ? { pts: [symP(s.cx, s.cy)], r: s.r, full: true } : { pts: [circlePoint(s, s.startDeg), circlePoint(s, s.endDeg), circlePoint(s, s.startDeg + arcSweep(s) / 2)] };
  else if (s.type === 'polyline' && Array.isArray(s.points) && s.points.length >= 2) f = { pts: s.points.map(p => symP(p.x, p.y)) };
  else if (s.type === 'path' && Array.isArray(s.nodes) && s.nodes.length >= 2) f = { pts: s.nodes.flatMap(n => [symP(n.x, n.y), symP(n.inX ?? n.x, n.inY ?? n.y), symP(n.outX ?? n.x, n.outY ?? n.y)]), nodes: s.nodes.length };
  if (!f || f.pts.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)) || (f.r !== undefined && !Number.isFinite(f.r))) return null;
  return f;
}
/** 同じ形を表す、点の並べ替え（逆向き・閉じた形は始まりの位置ちがい）。perm[i]＝i 番目に来る、もとの点の番号。 */
function symPerms(s, f) {
  const n = f.pts.length, id = f.pts.map((_, i) => i);
  if (s.type === 'line') return [id, [1, 0]];
  if (s.type === 'bezier') return [id, [3, 2, 1, 0]];
  if (s.type === 'circle' || f.full) return [id];
  if (s.type === 'arc') return [id, [1, 0, 2]];
  const m = s.type === 'path' ? f.nodes : n, orders = [], closed = !!s.closed && m <= 64;
  for (let k = 0; k < (closed ? m : 1); k++) { orders.push({ rev: false, at: i => (i + k) % m }); orders.push({ rev: true, at: i => ((k - i) % m + m) % m }); }
  if (!closed) { orders.length = 0; orders.push({ rev: false, at: i => i }, { rev: true, at: i => m - 1 - i }); }
  if (s.type === 'polyline') return orders.map(o => id.map((_, i) => o.at(i)));
  return orders.map(o => Array.from({ length: m }, (_, i) => o.at(i)).flatMap(j => o.rev ? [3 * j, 3 * j + 2, 3 * j + 1] : [3 * j, 3 * j + 1, 3 * j + 2]));   /* 曲線を逆向きにたどると、節点の「入る側・出る側」の取っ手が入れ替わる */
}
/** 点の並び（と半径）から、もとの図形と同じ種類の新しい図形を作る。 */
function symBuild(s, f, pts, r) {
  if (s.type === 'line') return { ...s, x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y };
  if (s.type === 'bezier') return { ...s, x1: pts[0].x, y1: pts[0].y, c1x: pts[1].x, c1y: pts[1].y, c2x: pts[2].x, c2y: pts[2].y, x2: pts[3].x, y2: pts[3].y };
  if (s.type === 'circle' || f.full) return { ...s, cx: pts[0].x, cy: pts[0].y, r };
  if (s.type === 'arc') {   /* 3点（始点・終点・真ん中）を通る円 */
    const [a, b, c] = [pts[0], pts[2], pts[1]], d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-9) return null;
    const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y, cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    const deg = p => Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI, st = norm(deg(pts[0])); let sw = norm(deg(pts[1]) - st); const mid = norm(deg(pts[2]) - st); if (sw < 1e-9) sw = 360;
    if (mid > sw + 1e-6) return null;   /* 真ん中の点が弧の外：もとの向きを保てない */
    return { ...s, cx, cy, r: Math.hypot(a.x - cx, a.y - cy), startDeg: st, endDeg: st + sw };
  }
  if (s.type === 'polyline') return { ...s, points: s.points.map((p, i) => ({ ...p, x: pts[i].x, y: pts[i].y })) };
  return { ...s, nodes: s.nodes.map((n, i) => ({ ...n, x: pts[3 * i].x, y: pts[3 * i].y, inX: pts[3 * i + 1].x, inY: pts[3 * i + 1].y, outX: pts[3 * i + 2].x, outY: pts[3 * i + 2].y })) };
}
/** つながりを見る端の点（開いた線の両端）。 */
function symEnds(s, f) {
  if (s.type === 'circle' || f.full || s.closed) return [];
  if (s.type === 'path') return [f.pts[0], f.pts[3 * (f.nodes - 1)]];
  if (s.type === 'arc' || s.type === 'line') return [f.pts[0], f.pts[1]];
  return [f.pts[0], f.pts.at(-1)];
}
/**
 * 図形 shapes（と穴 holes）を、軸（axis 'x'＝縦線 x=c で左右・'y'＝横線 y=c で上下）で対称に直す案を作る（図面は変えない）。
 * opts: c（軸の位置。無ければ、外接の四角の中心）, tol（相手とみなす、形の食い違いの上限 mm）, group（まとまりごとのずれとして直す上限 mm。軸から group/2 まで）, context（直さないが、つながりを見る、まわりの図形）。
 * 戻り値 { c, shapes: Map(id→新しい図形), holes: Map(id→{x,y}), fixed（直す図形の数）, already（もう対称な図形）, noPartner（相手がいない・形が違う）, kept（直すとつながりが切れるので残した）, maxMove（いちばん動く距離）, groupShift（まとまりごと動かした距離。無ければ 0）, holeFixed, holeNoPartner }。
 */
export function symmetrizeShapes(shapes, axis, { c = null, tol = 1, group = 3, holes = [], context = [] } = {}) {
  const items = shapes.map(s => ({ s, f: symForm(s) })).filter(it => it.f), n = items.length, EPS = 1e-4;   /* これより小さい違いは、もう対称とみる（座標の端数） */
  const out = { c, shapes: new Map(), holes: new Map(), fixed: 0, already: 0, noPartner: shapes.length - n, kept: 0, maxMove: 0, holeFixed: 0, holeNoPartner: 0 };
  if (c === null) { let lo = Infinity, hi = -Infinity; for (const it of items) for (const p of it.f.pts) { const v = axis === 'x' ? p.x : p.y; lo = Math.min(lo, v); hi = Math.max(hi, v); } if (!(hi >= lo)) return out; c = (lo + hi) / 2; }
  const coord = p => axis === 'x' ? p.x : p.y, cen = f => { let x = 0, y = 0; for (const p of f.pts) { x += p.x; y += p.y; } return symP(x / f.pts.length, y / f.pts.length); };
  for (const it of items) { it.perms = symPerms(it.s, it.f); it.cen = cen(it.f); }
  const pairUp = (idxs, cc, tolr) => {
    const mir = p => axis === 'x' ? symP(2 * cc - p.x, p.y) : symP(p.x, 2 * cc - p.y), cands = [];
    for (let u = 0; u < idxs.length; u++) for (let v = u; v < idxs.length; v++) {
      const i = idxs[u], j = idxs[v], A = items[i], B = items[j]; if (A.s.type !== B.s.type || A.f.pts.length !== B.f.pts.length || !!A.f.full !== !!B.f.full || !!A.s.closed !== !!B.s.closed) continue;
      const mc = mir(B.cen); if (Math.hypot(A.cen.x - mc.x, A.cen.y - mc.y) > tolr) continue;
      const mb = B.f.pts.map(mir), dr = A.f.r !== undefined ? Math.abs(A.f.r - B.f.r) : 0; if (dr > tolr) continue; let best = null;
      for (const perm of A.perms) {
        if (i === j && perm.some((w, k) => perm[w] !== k)) continue;   /* 自分自身と対にするときは、2回で元に戻る並べ替えだけ（中間が、ちょうど対称になる） */
        let cost = dr; for (let k = 0; k < perm.length && cost <= tolr && (!best || cost < best.cost); k++) { const p = A.f.pts[k], q = mb[perm[k]]; cost = Math.max(cost, Math.hypot(p.x - q.x, p.y - q.y)); }
        if (cost <= tolr && (!best || cost < best.cost)) best = { cost, perm };
      }
      if (best) cands.push({ i, j, ...best });
    }
    cands.sort((u, v) => u.cost - v.cost || (u.i === u.j) - (v.i === v.j)); const used = new Set(), pairs = [];
    for (const cd of cands) { if (used.has(cd.i) || used.has(cd.j)) continue; used.add(cd.i); used.add(cd.j); pairs.push(cd); }
    return { pairs, used };
  };
  /* 1) 軸 c で、もう対称な図形（0.02mm 以内）を先に決める。
     2) 残り（対称でない図形のまとまり）：そのまとまりだけで対称になる軸 cG をさがす（事業主 2026-12-02「1.03mm 下にずらせば解決できる内容と理解している」：模様のまとまりが、外周の軸から 1mm ほど離れた軸で対称だった）。
        対の真ん中が、いちばん多く集まる位置（0.01mm の幅・半分より多い・c から group/2 以内）を cG にして、cG で対を決め直す。まとまりが軸からずれているだけなら、中間に寄せる＝まとまりごと軸の上へ動く。 */
  const all = items.map((_, i) => i), p0 = pairUp(all, c, Math.min(tol, 0.02)), rest = all.filter(i => !p0.used.has(i)); let cG = c, pG = { pairs: [], used: new Set() };
  if (rest.length) {
    const loose = pairUp(rest, c, Math.max(tol, group)), mids = []; for (const pr of loose.pairs) { const A = items[pr.i].f.pts, B = items[pr.j].f.pts; for (let k = 0; k < pr.perm.length; k++) mids.push((coord(A[k]) + coord(B[pr.perm[k]])) / 2); }
    if (mids.length) { mids.sort((u, v) => u - v); let best = { n: 0, sum: 0 }; for (let i = 0, j = 0, sum = 0; j < mids.length; j++) { sum += mids[j]; while (mids[j] - mids[i] > 0.01) sum -= mids[i++]; if (j - i + 1 > best.n) best = { n: j - i + 1, sum }; } const top = best.sum / best.n; if (best.n * 2 > mids.length && Math.abs(top - c) <= Math.max(tol, group) / 2) cG = top; }
    pG = pairUp(rest, cG, tol);
  }
  const mir = p => axis === 'x' ? symP(2 * c - p.x, p.y) : symP(p.x, 2 * c - p.y), allPairs = [...p0.pairs, ...pG.pairs];
  out.c = c; out.groupShift = cG === c ? 0 : c - cG; out.noPartner += n - p0.used.size - pG.used.size;
  /* 対ごとの新しい形 */
  const plans = [];
  for (const pr of allPairs) {
    const A = items[pr.i], B = items[pr.j]; if (pr.cost <= EPS && p0.pairs.includes(pr)) { out.already += pr.i === pr.j ? 1 : 2; continue; }
    const na = A.f.pts.map((p, k) => { const q = mir(B.f.pts[pr.perm[k]]); return symP((p.x + q.x) / 2, (p.y + q.y) / 2); }), r = A.f.r !== undefined ? (A.f.r + B.f.r) / 2 : undefined, made = [];
    const sa = symBuild(A.s, A.f, na, r); if (sa) made.push({ it: A, shape: sa, pts: na });
    if (pr.i !== pr.j) { const nb = []; pr.perm.forEach((v, k) => { nb[v] = mir(na[k]); }); const sb = symBuild(B.s, B.f, nb, r); if (sb) made.push({ it: B, shape: sb, pts: nb }); }
    if (made.length !== (pr.i === pr.j ? 1 : 2)) { out.noPartner += pr.i === pr.j ? 1 : 2; continue; }
    plans.push({ made, on: true });
  }
  /* つながりを守る：直す前に端どうしが付いていた所（0.01mm 以内）が、直したあとに離れるなら、その対は直さない（離れなくなるまで繰り返す） */
  const ends = [], planOf = new Map(); plans.forEach(pl => pl.made.forEach(m => planOf.set(m.it.s.id, { pl, m })));
  for (const it of items) symEnds(it.s, it.f).forEach((p, e) => ends.push({ id: it.s.id, e, p, f: it.f, s: it.s }));
  for (const s of context) { const f = symForm(s); if (f) symEnds(s, f).forEach((p, e) => ends.push({ id: s.id, e, p, fixedOnly: true })); }
  const joins = []; { const cell = 0.02, grid = new Map(), key = (x, y) => x + ',' + y;
    ends.forEach((en, idx) => { const gx = Math.floor(en.p.x / cell), gy = Math.floor(en.p.y / cell); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const o of grid.get(key(gx + dx, gy + dy)) || []) { const other = ends[o]; if (other.id !== en.id && Math.hypot(other.p.x - en.p.x, other.p.y - en.p.y) <= 0.01 && !(other.fixedOnly && en.fixedOnly)) joins.push([o, idx]); } const k = key(gx, gy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(idx); }); }
  const nowAt = en => { const h = planOf.get(en.id); if (!h || !h.pl.on) return en.p; const nf = { ...en.f, pts: h.m.pts }; return symEnds(h.m.shape, nf)[en.e]; };
  for (let round = 0; round < 200; round++) { let broke = false;
    for (const [u, v] of joins) { const a = nowAt(ends[u]), b = nowAt(ends[v]); if (Math.hypot(a.x - b.x, a.y - b.y) <= 0.01 + 1e-9) continue; for (const en of [ends[u], ends[v]]) { const h = planOf.get(en.id); if (h?.pl.on) { h.pl.on = false; out.kept += h.pl.made.length; broke = true; } } }
    if (!broke) break; }
  for (const pl of plans) if (pl.on) for (const m of pl.made) { out.shapes.set(m.it.s.id, m.shape); out.fixed++; m.pts.forEach((p, k) => { out.maxMove = Math.max(out.maxMove, Math.hypot(p.x - m.it.f.pts[k].x, p.y - m.it.f.pts[k].y)); }); }
  /* 穴：折り返した位置にいちばん近い穴（同じ種類・同じ道具）と対にして、中間へ */
  if (holes.length && holes.length <= 4000) { const hc = [], same = (a, b) => (a.kind ?? '') === (b.kind ?? '') && (a.toolId ?? '') === (b.toolId ?? '');
    for (let i = 0; i < holes.length; i++) { const m = mir(holes[i]); for (let j = i; j < holes.length; j++) { if (!same(holes[i], holes[j])) continue; const d = Math.hypot(m.x - holes[j].x, m.y - holes[j].y); if (d <= tol) hc.push({ i, j, d }); } }
    hc.sort((u, v) => u.d - v.d); const used = new Set();
    for (const cd of hc) { if (used.has(cd.i) || used.has(cd.j)) continue; used.add(cd.i); used.add(cd.j); if (cd.d <= EPS) continue;
      const a = holes[cd.i], q = mir(holes[cd.j]), na = symP((a.x + q.x) / 2, (a.y + q.y) / 2); out.holes.set(a.id, na); if (cd.i !== cd.j) out.holes.set(holes[cd.j].id, mir(na)); out.holeFixed += cd.i === cd.j ? 1 : 2; out.maxMove = Math.max(out.maxMove, Math.hypot(na.x - a.x, na.y - a.y)); }
    out.holeNoPartner = holes.length - used.size; }
  return out;
}
/** 線を共有した型紙を、線で囲まれた区画ごとに分ける（事業主 2026-12-02「用紙に並べてもパーツが欠ける」・決定A：隣の型紙と1本の線を共有していると、外形の一周をたどれず、並べる対象から外れていた）。
 *  図形の端が、ほかの図形の途中に join(mm) 以内で当たっている所（T字の当たり）で、当たられた図形を切り、端どうしが join 以内の所を同じ点として、線の網を作る。行き止まりの線は外す。
 *  網のいちばん外側の一周を除いた、内側の一周（面積 minArea mm² 以上）を、区画として返す：
 *  [{ points（一周の多角形）, area, shapeIds（辺に使った図形の id）, wholeIds（まるごと辺になった図形の id）, parts（一部だけが辺になった図形の、その部分：[{ from＝元の id, shape }]） }]。
 *  円と、単独で閉じたまま誰にも当たられていない図形は、対象にしない。入力は変えない。 */
export function sharedEdgeFaces(shapes, { join = 0.5, minArea = 100, flat = 0.05 } = {}) {
  const fin = p => p && Number.isFinite(p.x) && Number.isFinite(p.y), info = [];
  for (const s of shapes) { if (!s || !['line', 'arc', 'bezier', 'polyline', 'path'].includes(s.type)) continue; let len, box; try { len = arcLength(s); box = bboxOf(s); } catch { continue; } if (!(len > 1e-6) || ![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite)) continue; info.push({ s, len, box, closed: !!s.closed }); }
  const tips = []; info.forEach((it, i) => { if (it.closed) return; for (const pos of [0, it.len]) { let p; try { p = pointAtLength(it.s, pos); } catch { continue; } if (fin(p)) tips.push({ x: p.x, y: p.y, i }); } });
  const edges = [], partCount = info.map(() => 0);
  info.forEach((it, i) => {
    const cuts = [];
    for (const e of tips) { if (e.i === i || e.x < it.box.minX - join || e.x > it.box.maxX + join || e.y < it.box.minY - join || e.y > it.box.maxY + join) continue; let q; try { q = projectOnPath(it.s, e); } catch { continue; } if (!fin(q) || !Number.isFinite(q.s) || Math.hypot(q.x - e.x, q.y - e.y) > join) continue; if (it.closed || (q.s > join && q.s < it.len - join)) cuts.push(q.s); }
    cuts.sort((a, b) => a - b); const uniq = cuts.filter((c, k) => !k || c - cuts[k - 1] > 0.05);
    if (it.closed && !uniq.length) return;   /* 単独で閉じた図形：ほかの線が当たっていなければ、網に入れない */
    let parts; try { parts = uniq.length ? splitShapeAt(it.s, uniq) : [it.s]; } catch { parts = [it.s]; }
    for (const part of parts) { let pts, len; try { pts = flattenShape(part, flat).filter(fin); len = arcLength(part); } catch { continue; } if (pts.length < 2 || !(len > 1e-6)) continue; partCount[i]++; edges.push({ i, part, pts, len, whole: parts.length === 1 }); }
  });
  /* 端どうしを、join 以内で同じ点にまとめる */
  const P = [], cell = new Map(), key = (x, y) => Math.floor(x / join) + ',' + Math.floor(y / join); edges.forEach((e, k) => { P.push({ ...e.pts[0], k, end: 0 }, { ...e.pts[e.pts.length - 1], k, end: 1 }); });
  const par = P.map((_, n) => n), find = n => { while (par[n] !== n) { par[n] = par[par[n]]; n = par[n]; } return n; };
  P.forEach((p, n) => { const kk = key(p.x, p.y); if (!cell.has(kk)) cell.set(kk, []); cell.get(kk).push(n); });
  P.forEach((p, n) => { const cx = Math.floor(p.x / join), cy = Math.floor(p.y / join); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const m of cell.get((cx + dx) + ',' + (cy + dy)) || []) if (m > n && Math.hypot(P[m].x - p.x, P[m].y - p.y) <= join) { const a = find(n), b = find(m); if (a !== b) par[b] = a; } });
  edges.forEach((e, k) => { e.u = find(2 * k); e.v = find(2 * k + 1); });
  let live = edges.filter(e => !(e.u === e.v && e.len < join * 2));
  /* 同じ2点を結ぶ、同じ長さ・同じ中ほどの線（重なった線）は、1本だけ使う */
  const mid = e => e.pts[Math.floor(e.pts.length / 2)], same = (a, b) => ((a.u === b.u && a.v === b.v) || (a.u === b.v && a.v === b.u)) && Math.abs(a.len - b.len) <= join && (() => { let q; try { q = pointAtLength(b.part, b.len / 2); } catch { return false; } let m; try { m = pointAtLength(a.part, a.len / 2); } catch { return false; } return Math.hypot(q.x - m.x, q.y - m.y) <= join; })();
  live = live.filter((e, k) => !live.slice(0, k).some(o => same(o, e))); void mid;
  /* 行き止まりの線を外す */
  for (;;) { const deg = new Map(); for (const e of live) { deg.set(e.u, (deg.get(e.u) || 0) + 1); deg.set(e.v, (deg.get(e.v) || 0) + 1); } const next = live.filter(e => deg.get(e.u) > 1 && deg.get(e.v) > 1); if (next.length === live.length) break; live = next; }
  if (!live.length) return [];
  /* 半分の辺（向きつき）：点のまわりで、出ていく向きの順に並べ、来た辺のとなりへ進んで一周をたどる */
  const dirOf = (pts, rev) => { const o = rev ? pts[pts.length - 1] : pts[0]; for (let n = 1; n < pts.length; n++) { const q = rev ? pts[pts.length - 1 - n] : pts[n]; if (Math.hypot(q.x - o.x, q.y - o.y) > join * 1.5 || n === pts.length - 1) return Math.atan2(q.y - o.y, q.x - o.x); } return 0; };
  const H = []; live.forEach((e, k) => { H.push({ k, e, from: e.u, to: e.v, rev: false, ang: dirOf(e.pts, false) }, { k, e, from: e.v, to: e.u, rev: true, ang: dirOf(e.pts, true) }); });
  const out = new Map(); H.forEach((h, n) => { if (!out.has(h.from)) out.set(h.from, []); out.get(h.from).push(n); }); for (const l of out.values()) l.sort((a, b) => H[a].ang - H[b].ang);
  const used = new Set(), cycles = [];
  for (let n0 = 0; n0 < H.length; n0++) {
    if (used.has(n0)) continue; const cyc = []; let n = n0, guard = 0;
    while (!used.has(n) && guard++ <= H.length) { used.add(n); cyc.push(n); const l = out.get(H[n].to), at = l.indexOf(n ^ 1); n = l[(at - 1 + l.length) % l.length]; }
    if (n === n0) cycles.push(cyc);
  }
  const comp = new Map(), cpar = new Map(), cfind = x => { if (!cpar.has(x)) cpar.set(x, x); while (cpar.get(x) !== x) { cpar.set(x, cpar.get(cpar.get(x))); x = cpar.get(x); } return x; }; for (const e of live) { const a = cfind(e.u), b = cfind(e.v); if (a !== b) cpar.set(b, a); }
  const faces = cycles.map(cyc => { const pts = []; for (const n of cyc) { const h = H[n], seq = h.rev ? [...h.e.pts].reverse() : h.e.pts; for (const q of seq) { const last = pts[pts.length - 1]; if (!last || Math.hypot(last.x - q.x, last.y - q.y) > 1e-6) pts.push({ x: q.x, y: q.y }); } } if (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= join) pts.pop(); let a = 0; for (let n = 0; n < pts.length; n++) { const p = pts[n], q = pts[(n + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return { cyc, pts, area: Math.abs(a) / 2, c: cfind(H[cyc[0]].from) }; });
  for (const f of faces) { const cur = comp.get(f.c); if (!cur || f.area > cur.area) comp.set(f.c, f); }   /* つながった網ごとに、いちばん広い一周＝外側 */
  const res = [];
  for (const f of faces) {
    if (comp.get(f.c) === f || !(f.area >= minArea) || f.pts.length < 3) continue;
    const byShape = new Map(); for (const n of f.cyc) { const e = H[n].e; if (!byShape.has(e.i)) byShape.set(e.i, new Set()); byShape.get(e.i).add(e); }
    const wholeIds = [], parts = []; for (const [i, set] of byShape) { if (set.size === partCount[i]) wholeIds.push(info[i].s.id); else for (const e of set) parts.push({ from: info[i].s.id, shape: e.part }); }
    res.push({ points: f.pts, area: f.area, shapeIds: [...byShape.keys()].map(i => info[i].s.id), wholeIds, parts });
  }
  return res;
}
