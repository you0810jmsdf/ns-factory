/* カービング（革の彫刻）の図案を、型紙の枠（外周）に合わせて作る（事業主 2026-12-08「カービングのデザインを型紙に載せる機能」・シェリダンスタイル・設計は決定A）。
 * 図面に触らない純粋な計算だけを置く。入口は carvingPlan(外周の点の列, 数字) → 線の一覧。
 *
 * 様式の決まり（言葉で書かれた解説から学んだ考え方だけを使う）：
 *   流れの円を先に並べる／となりの円は回る向きを逆にする／円が茎の中心線／となりの円へは、いちばん近い所を斜めの S 字でつなぐ／
 *   花は円の中／茎は円を回り込んで花の付け根へ巻いて入る／茎は宙で終わらせない／葉と渦は茎から分かれて、すき間を埋める／
 *   重なりは 花 → 茎 → 葉 の順に手前／背景（打つ範囲）は少なく、全体で均等に。
 * 著作権（事業主 2026-12-08 決定A「参考にするだけで同じものは使いません」）：花・葉・渦の形は、下の数式だけで作る。ほかの作り手の図案（画像・線）は入れない・なぞらない。 */

/* 中の道具（V・add・dist・bbox など短い名前）は、ほかの部品の名前とぶつからないように、1つの関数の中に閉じ込める（オフライン版・試験の擬似画面は、部品を1つにまとめて読む）。 */
const CARVING = (() => {
  const Math = globalThis.Math;   /* 計算で何十万回も使うので、手元の名前にしておく（全部品を1つにまとめた版・試験の擬似画面では、外の名前を引くのが遅い） */
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const V = (x, y) => ({ x, y });
  const add = (a, b) => V(a.x + b.x, a.y + b.y), sub = (a, b) => V(a.x - b.x, a.y - b.y), mul = (a, k) => V(a.x * k, a.y * k);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = a => { const l = Math.hypot(a.x, a.y) || 1; return V(a.x / l, a.y / l); };
  const U = th => V(Math.cos(th), Math.sin(th));
  const mod = (a, m) => ((a % m) + m) % m;
  const circPt = (c, r, th) => V(c.x + r * Math.cos(th), c.y + r * Math.sin(th));
  /** 種（seed）から決まる乱数。同じ数字なら、いつも同じ図案になる。 */
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* ---------- 多角形と線 */
  function insidePoly(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; }
  function distToPoly(p, poly) { let best = Infinity; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, u = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0, d = Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy); if (d < best) best = d; } return best; }
  function bbox(pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; } return { x0, y0, x1, y1 }; }
  function resample(pts, step, closed = false) {
    const src = closed ? [...pts, pts[0]] : pts, out = [src[0]]; let carry = 0;
    for (let i = 1; i < src.length; i++) { const a = src[i - 1], b = src[i], l = dist(a, b); if (!(l > 0)) continue; let d = step - carry; while (d <= l) { out.push(V(a.x + (b.x - a.x) * d / l, a.y + (b.y - a.y) * d / l)); d += step; } carry = l - (d - step); }
    if (!closed && dist(out[out.length - 1], src[src.length - 1]) > 1e-6) out.push(src[src.length - 1]);
    return out;
  }
  /** 線の点を間引く（もとの線から tol より離れない）。図面に入れる線の点の数を減らす。 */
  function carvingSimplify(pts, tol = 0.02) {
    if (pts.length < 3) return pts.slice(); const keep = new Uint8Array(pts.length), st = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
    while (st.length) { const [a, b] = st.pop(), A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy; let best = -1, bd = tol; for (let i = a + 1; i < b; i++) { const u = l2 > 0 ? Math.max(0, Math.min(1, ((pts[i].x - A.x) * dx + (pts[i].y - A.y) * dy) / l2)) : 0, d = Math.hypot(pts[i].x - A.x - u * dx, pts[i].y - A.y - u * dy); if (d > bd) { bd = d; best = i; } } if (best > 0) { keep[best] = 1; st.push([a, best], [best, b]); } }
    return pts.filter((_, i) => keep[i]);
  }

  /* ---------- 枠の内側の升目（外周からの距離） */
  /** 1列ぶんの距離変換（Felzenszwalb）。f＝各ますの「いちばん近い外のますまでの距離の2乗」（その列の中だけ）。 */
  function dt1(f, n, out, v, z) {
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) { let s; for (;;) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k] && k > 0) k--; else break; } k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
    k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; out[q] = (q - p) * (q - p) + f[p]; }
  }
  /** 外周の内側で、外周からどれだけ離れているか（mm・外は負）を升目で持つ。升目は外周の外へ1ますずつ広い。 */
  function carvingField(outline, res = 0.25) {
    const bb = bbox(outline), x0 = bb.x0 - res, y0 = bb.y0 - res, gw = Math.ceil((bb.x1 - bb.x0) / res) + 3, gh = Math.ceil((bb.y1 - bb.y0) / res) + 3, n = outline.length, BIG = 1e12;
    const g = new Float64Array(gw * gh);   /* 外＝0、内＝大きい数 */
    for (let iy = 0; iy < gh; iy++) {
      const y = y0 + iy * res, xs = []; for (let i = 0, j = n - 1; i < n; j = i++) { const a = outline[i], b = outline[j]; if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)); }
      xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) { const ia = Math.max(0, Math.ceil((xs[k] - x0) / res)), ib = Math.min(gw - 1, Math.floor((xs[k + 1] - x0) / res)); for (let ix = ia; ix <= ib; ix++) g[iy * gw + ix] = BIG; }
    }
    const m = Math.max(gw, gh), f = new Float64Array(m), o = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
    for (let ix = 0; ix < gw; ix++) { for (let iy = 0; iy < gh; iy++) f[iy] = g[iy * gw + ix]; dt1(f, gh, o, v, z); for (let iy = 0; iy < gh; iy++) g[iy * gw + ix] = o[iy]; }
    for (let iy = 0; iy < gh; iy++) { for (let ix = 0; ix < gw; ix++) f[ix] = g[iy * gw + ix]; dt1(f, gw, o, v, z); for (let ix = 0; ix < gw; ix++) g[iy * gw + ix] = o[ix]; }
    const d = new Float32Array(gw * gh); for (let i = 0; i < d.length; i++) d[i] = g[i] > 0 ? (Math.sqrt(g[i]) - 0.5) * res : -res;   /* いちばん近い外のますの中心まで − 半ます ≒ 外周まで */
    const at = p => { const fx = (p.x - x0) / res, fy = (p.y - y0) / res, ix = Math.floor(fx), iy = Math.floor(fy); if (ix < 0 || iy < 0 || ix >= gw - 1 || iy >= gh - 1) return -res; const tx = fx - ix, ty = fy - iy, k = iy * gw + ix; return (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + gw] * (1 - tx) + d[k + gw + 1] * tx) * ty; };
    return { bb, x0, y0, res, gw, gh, d, at, outline };
  }
  /** 外周から level だけ内側の線（縁取りの線）。升目の等高線をたどる（へこみのある形でも破綻しない）。線のそばだけ、距離を正確に測り直す。返り値は、閉じた線の一覧（始まりの点を最後にもう一度入れる）。 */
  function carvingInset(F, level) {
    const { gw, gh, res, x0, y0, outline } = F, val = new Float32Array(F.d);
    for (let i = 0; i < val.length; i++) if (Math.abs(val[i] - level) < 2.5 * res && val[i] > -res) val[i] = distToPoly(V(x0 + (i % gw) * res, y0 + Math.floor(i / gw) * res), outline);
    const pt = (ia, ib) => { const a = val[ia] - level, b = val[ib] - level, t = a / (a - b), ax = ia % gw, ay = Math.floor(ia / gw), bx = ib % gw, by = Math.floor(ib / gw); return V(x0 + (ax + (bx - ax) * t) * res, y0 + (ay + (by - ay) * t) * res); };
    /* ますの4辺：0＝上（k→k+1）・1＝右（k+1→k+gw+1）・2＝下（k+gw→k+gw+1）・3＝左（k→k+gw）。辺の名前は、横の辺＝2*ます、縦の辺＝2*ます+1 */
    const edge = (k, e) => e === 0 ? 2 * k : e === 1 ? 2 * (k + 1) + 1 : e === 2 ? 2 * (k + gw) : 2 * k + 1, ends = (k, e) => e === 0 ? [k, k + 1] : e === 1 ? [k + 1, k + gw + 1] : e === 2 ? [k + gw, k + gw + 1] : [k, k + gw];
    const TABLE = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]], [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], []];   /* 内側を左に見て進む向き */
    const next = new Map(), pos = new Map();
    for (let iy = 0; iy < gh - 1; iy++) for (let ix = 0; ix < gw - 1; ix++) {
      const k = iy * gw + ix, c = (val[k] >= level ? 1 : 0) | (val[k + 1] >= level ? 2 : 0) | (val[k + gw + 1] >= level ? 4 : 0) | (val[k + gw] >= level ? 8 : 0);
      for (const [ea, eb] of TABLE[c]) { const a = edge(k, ea), b = edge(k, eb); next.set(a, b); if (!pos.has(a)) pos.set(a, pt(...ends(k, ea))); if (!pos.has(b)) pos.set(b, pt(...ends(k, eb))); }
    }
    const loops = [], seen = new Set();
    for (const start of next.keys()) {
      if (seen.has(start)) continue; const loop = []; let e = start, guard = 0;
      while (e !== undefined && !seen.has(e) && guard++ < 4e6) { seen.add(e); loop.push(pos.get(e)); e = next.get(e); }
      if (e === start && loop.length >= 8) { const s = carvingSimplify([...loop, loop[0]], 0.02); if (s.length >= 4) loops.push(s); }
    }
    return loops;
  }

  /* ---------- 1. 流れの円を割り付ける */
  const autoSizes = dia => ({ gap: Math.max(4, 0.19 * dia), stemW: Math.max(2, 0.08 * dia) });
  /** 枠と数字から、流れの円の中心を並べる。横に長い向きで段を作る（縦長の形は、中で縦横を入れ替えて計算する）。offsetX・offsetY で、並び全体をずらせる（ずらす分だけ並びを詰める。詰めきれなければ、円の数が減る）。 */
  function carvingCircles(outline, { margin, dia, gap, stemW, offsetX = 0, offsetY = 0, clear = 0.5 }, F = carvingField(outline)) {
    const bb0 = bbox(outline), tall = bb0.y1 - bb0.y0 > bb0.x1 - bb0.x0, T = p => tall ? V(p.y, p.x) : p;
    const bbT = bbox(outline.map(T)), need = margin + dia / 2 + stemW / 2 + clear, pitch = dia + gap, st = Math.max(0.25, F.res), ox = tall ? offsetY : offsetX, oy = tall ? offsetX : offsetY;
    const fits = p => F.at(T(p)) >= need;
    const spread = (a, b) => { const n = Math.floor((b - a) / pitch + 1e-6) + 1; if (n === 1) return [(a + b) / 2]; const p = (b - a) / (n - 1) <= pitch * 1.25 ? (b - a) / (n - 1) : pitch, s = (a + b) / 2 - p * (n - 1) / 2; return Array.from({ length: n }, (_, i) => s + p * i); };
    const rowSpan = y => { const runs = []; let s = null; for (let x = bbT.x0; x <= bbT.x1 + 1e-9; x += st) { const ok = fits(V(x, y)); if (ok && s === null) s = x; if (!ok && s !== null) { runs.push([s, x - st]); s = null; } } if (s !== null) runs.push([s, bbT.x1]); return runs; };
    let ya = null, yb = null; for (let y = bbT.y0; y <= bbT.y1; y += st) if (rowSpan(y).length) { if (ya === null) ya = y; yb = y; }
    if (ya === null) return [];
    /* ずらし：並びを、ずらす分だけ詰めてから動かす（枠からはみ出さない。円どうしの間が足りなくなったら、その列の円が1つ減る）。ずらせるのは、空いている幅の半分まで */
    const shifted = (a, b, o) => { const d = Math.sign(o) * Math.min(Math.abs(o), (b - a) / 2), m = Math.abs(d); return spread(a + m, b - m).map(v => v + d); };
    const out = []; for (const y of shifted(ya, yb, oy)) for (const [a, b] of rowSpan(y)) for (const x of shifted(a, b, ox)) out.push(T(V(x, y)));
    return out;
  }
  /** 円の直径を決める：目安（短い辺の 0.43 倍・18〜42mm）の 0.8 倍から上で、円がいちばん広く枠を埋める直径。目安より大きい円は、その分だけ点を割り引く（花は小さめが様式に合う。丸い枠のように、大きい円1つのほうがずっと広く埋まるときだけ大きくなる）。 */
  function carvingAutoDia(outline, { margin, target = null }, F = carvingField(outline)) {
    const bb = bbox(outline), S = Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) - 2 * margin; if (!(S > 8)) return null; const d0 = target ?? Math.max(18, Math.min(42, 0.43 * S));
    let best = null; for (let d = Math.min(60, S, d0 * 2.2); d >= d0 * 0.8; d -= 0.5) { const n = carvingCircles(outline, { margin, dia: d, ...autoSizes(d) }, F).length, score = n * d * d / Math.max(1, d / (d0 * 1.1)) ** 0.6 * (n === 1 ? 0.5 : 1);   /* 円1つだけの図案は、茎の流れが出ない：2つ以上入る直径を優先 */ if (n && (!best || score > best.score * 1.08)) best = { dia: d, score, n }; }
    if (!best) for (let d = d0 * 0.8; d >= 10; d -= 0.5) { const n = carvingCircles(outline, { margin, dia: d, ...autoSizes(d) }, F).length; if (n) { best = { dia: d }; break; } }   /* 目安では1つも入らない細い枠：入るまで小さくする */
    return best ? Math.round(best.dia * 10) / 10 : null;
  }
  /** 大きい円が入らずに空いた所（細い腕・すぼまった先）へ、小さい円（直径の 0.8 倍・0.64 倍）を足す。今ある円から「円どうしの間」だけ離して、近い順に置く。circles は { c, r } の一覧（書き足す）。 */
  function carvingExtraCircles(circles, { margin, dia, gap, stemW, clear = 0.5 }, F, max = 60) {
    const bb = F.bb, st = Math.max(1, 2 * F.res); let added = 0;
    for (const k of [0.8, 0.64]) {
      const rs = dia * k / 2, need = margin + rs + stemW / 2 + clear; if (rs * 2 < 11) continue;
      for (; added < max;) {
        let best = null;
        for (let y = bb.y0; y <= bb.y1; y += st) for (let x = bb.x0; x <= bb.x1; x += st) {
          const p = V(x, y), depth = F.at(p); if (depth < need) continue;
          let near = Infinity; for (const c of circles) { const d = dist(p, c.c) - c.r - rs; if (d < near) { near = d; if (near < gap) break; } }
          if (near < gap) continue; const score = near - 0.02 * depth; if (!best || score < best.score - 1e-9) best = { score, p };
        }
        if (!best) break; circles.push({ c: best.p, r: rs }); added++;
      }
    }
    return circles;
  }
  /** 円をつなぐ順（一筆書きを探す。無ければ、近い円へ枝分かれする木）。となりは回る向きが逆。circles は { c, r } の一覧。slack＝となりと見なす、縁どうしの間の上限。 */
  function carvingChain(circles, slack) {
    const centers = circles.map(k => k.c), n = centers.length, adj = centers.map((c, i) => centers.map((d, j) => j).filter(j => j !== i && dist(c, centers[j]) - circles[i].r - circles[j].r <= slack).sort((a, b) => dist(c, centers[a]) - dist(c, centers[b])));
    let path = null, steps = 0; const BUDGET = n <= 40 ? 60000 : 0;   /* 円が多いときは、一筆書きを探さない（時間がかかるだけ） */
    const dfs = (seq, used) => { if (seq.length === n) { path = [...seq]; return true; } if (++steps > BUDGET) return false; const cur = seq[seq.length - 1], nx = adj[cur].filter(j => !used[j]).sort((a, b) => adj[a].filter(k => !used[k]).length - adj[b].filter(k => !used[k]).length); for (const j of nx) { used[j] = 1; seq.push(j); if (dfs(seq, used)) return true; seq.pop(); used[j] = 0; } return false; };
    const starts = [...Array(n).keys()].sort((a, b) => adj[a].length - adj[b].length || centers[a].x - centers[b].x || centers[a].y - centers[b].y);
    for (const s of starts) { if (steps > BUDGET) break; const used = Array(n).fill(0); used[s] = 1; if (dfs([s], used)) break; }
    const parent = Array(n).fill(-1), dir = Array(n).fill(0), order = [];
    if (path) path.forEach((k, i) => { parent[k] = i ? path[i - 1] : -1; dir[k] = i % 2 ? -1 : 1; order.push(k); });
    else for (const s of starts) { if (dir[s]) continue; dir[s] = 1; const q = [s]; while (q.length) { const k = q.shift(); order.push(k); for (const j of adj[k]) if (!dir[j]) { dir[j] = -dir[k]; parent[j] = k; q.push(j); } } }
    return { parent, dir, order };
  }

  /* ---------- 2. 茎（中心線と幅） */
  function bezier(p0, p1, p2, p3, n = 40) { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, m = 1 - t; o.push(V(m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x, m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y)); } return o; }
  /** 中心線と太さ（始まり w0 → 終わり w1。w0 を関数 t(0〜1) → 太さ にしてもよい）から、帯の左右の線を作る。half[i]＝その点での半分の幅。 */
  function band(center, w0, w1 = w0, step = 0.3) {
    const c = resample(center, step), n = c.length, L = [], R = [], half = new Float32Array(n), wf = typeof w0 === 'function' ? w0 : t => w0 + (w1 - w0) * t;
    for (let i = 0; i < n; i++) { const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)], t = unit(sub(b, a)), h = wf(i / Math.max(1, n - 1)) / 2; half[i] = h; L.push(V(c[i].x - t.y * h, c[i].y + t.x * h)); R.push(V(c[i].x + t.y * h, c[i].y - t.x * h)); }
    return { center: c, half, left: L, right: R };
  }
  /** 円ひとつ分の茎：入口から円に沿って回り、先細りになりながら花の付け根へ巻いて入る。出口の先まで円に沿う枝。残りの円周は、花を包む、先の巻いた葉。 */
  function circleStems(C, P) {
    const { c, r, dir: s } = C, w = P.stemW, rin = 0.3 * r, stems = [], wraps = [], exits = C.exits.map(e => e.th);
    let thA, sExits, sEndMain;
    const pt = (sw, rad = r) => circPt(c, rad, thA + s * sw);
    const arc = (a, b, radFn = () => r) => { const n = Math.max(2, Math.ceil(Math.abs(b - a) / (2 * DEG))), o = []; for (let i = 0; i <= n; i++) { const sw = a + (b - a) * i / n; o.push(pt(sw, radFn((sw - a) / (b - a || 1)))); } return o; };
    if (C.entry === null) {   /* 始まりの円：茎は花の付け根から外へ巻いて出る */
      thA = exits.length ? exits[0] - s * 200 * DEG : -90 * DEG; sExits = exits.map(th => mod(s * (th - thA), TAU));
      const mx = sExits.length ? Math.max(...sExits) : 200 * DEG;
      stems.push(band([...arc(0, 100 * DEG, t => rin + (r - rin) * (1 - (1 - t) ** 1.8)), ...arc(100 * DEG, mx).slice(1)], t => w * (0.45 + 0.55 * Math.min(1, t / 0.3) ** 0.8))); sEndMain = mx; C.flowerBase = thA; C.limit = 350 * DEG;
    } else {
      thA = C.entry; sExits = exits.map(th => mod(s * (th - thA), TAU));
      const sF0 = 170 * DEG, sF1 = 270 * DEG, mx = Math.max(sF0, ...sExits);
      stems.push(band([...arc(0, sF0), ...arc(sF0, sF1, t => r - (r - rin) * t ** 1.4).slice(1)], t => t < 0.66 ? w : w * (1 - 0.55 * ((t - 0.66) / 0.34) ** 1.3)));
      if (mx > sF0 + 1e-6) stems.push(band(arc(sF0, mx), w));
      sEndMain = mx; C.flowerBase = thA + s * sF1; C.limit = 300 * DEG;
    }
    if (P.skel) {   /* 骨組みだけのとき：残りの円周は、先細りの茎の先（外側のふちは、円の上のまま。内側だけ細くなる）。花を包んで、入口の手前で終わる */
      const a0 = sEndMain - 3 * DEG, a1 = Math.max(C.limit, 338 * DEG), wt = t => w * (1 - 0.86 * t ** 1.25); if (a1 - a0 >= 20 * DEG) { const b = band(arc(a0, a1, t => r + (w - wt(t)) / 2), wt); b.tail = true; stems.push(b); }
    } else if (C.limit - sEndMain >= 45 * DEG) { const a0 = sEndMain - 8 * DEG, n = 60, ax = []; for (let i = 0; i <= n; i++) { const t = i / n; ax.push(pt(a0 + (C.limit - a0) * t, r * (1.02 - 0.12 * t * t))); } wraps.push(bladeFromAxis(ax, 0.2 * r * P.leafW, P.room)); }
    /* 円の内側の、扇の葉（型の台帳 F2）：茎の内側のふちから、花へ向かって巻きこむ線を、同じ間をあけて並べる。花と茎の下になる所は、あとで消す */
    const fans = [], rIn = r - w / 2, fStep = P.fanStep * DEG, fa = C.entry === null ? 100 * DEG : 20 * DEG, fb = Math.min(C.limit, sEndMain + 60 * DEG);
    for (let sg = fa; sg <= fb - 12 * DEG; sg += fStep) { const ln = []; for (let j = 0; j <= 24; j++) { const t = j / 24; ln.push(pt(sg + 62 * DEG * t, rIn - (rIn - 0.2 * r) * t ** 1.45)); } fans.push(ln); }
    return { stems, wraps, fans: P.skel ? [] : fans };
  }
  /** となりの円へのつなぎ（S 字）：出る側は「いちばん近い所」の手前、入る側は先。円の向きが逆なので、たすき掛けになる。 */
  function connector(A, B, P) {
    const ph = Math.atan2(B.c.y - A.c.y, B.c.x - A.c.x), d = dist(A.c, B.c), g = Math.acos(Math.min(1, (A.r + B.r) / d)), beta = Math.max(18 * DEG, Math.min(40 * DEG, g * P.connBeta));
    const same = A.dir === B.dir;   /* 向きが同じ（木の枝で起きる）ときは、同じ側どうしを結ぶ */
    const thOut = ph - A.dir * beta, thIn = same ? ph + Math.PI - B.dir * beta : ph + Math.PI + B.dir * beta;
    const p1 = circPt(A.c, A.r, thOut), p2 = circPt(B.c, B.r, thIn), t1 = mul(V(-Math.sin(thOut), Math.cos(thOut)), A.dir), t2 = mul(V(-Math.sin(thIn), Math.cos(thIn)), B.dir), k = P.connPull * dist(p1, p2);
    return { thOut, thIn, center: bezier(p1, add(p1, mul(t1, k)), sub(p2, mul(t2, k)), p2) };
  }

  /* ---------- 3. 花の型（型の台帳 H1〜H3。花びらの形は、下の数式だけで作る）
   *   notch＝切れ込みのある花びら（ふちに丸い山が4つ・まん中に切れ込み。5枚）／wave＝波うつ花びら（幅が広く、長さが不ぞろい。5枚）／point＝とがった花びら（まん中に筋。6枚） */
  const FLOWER_TYPES = ['notch', 'wave', 'point'];
  function flower(c, R, base, rand, type = 'notch') {
    const n = type === 'point' ? 6 : 5, step = TAU / n, rc = (type === 'wave' ? 0.16 : 0.19) * R, rc0 = rc * 0.6, parts = [], zs = n === 6 ? [2, 0, 2, 0, 2, 0] : [2, 0, 2, 0, 1];
    const a0 = base + step / 2 + (rand() - 0.5) * 10 * DEG, disc = (rad, k) => Array.from({ length: k }, (_, i) => circPt(c, rad, i / k * TAU));
    for (let i = 0; i < n; i++) {
      const ax = a0 + i * step + (rand() - 0.5) * (type === 'point' ? 4 : 9) * DEG, o = [], crease = []; let Rp, hw, rim, skew = (rand() - 0.5) * 0.3;
      if (type === 'wave') { Rp = R * (0.84 + 0.16 * rand()); hw = (45 + 6 * rand()) * DEG; const f1 = rand() * TAU, f2 = rand() * TAU; rim = u => (0.9 + 0.065 * Math.sin(3 * Math.PI * u + f1) + 0.035 * Math.sin(5.3 * Math.PI * u + f2)) * (1 - Math.abs(u) ** 5) ** 0.5; }
      else if (type === 'point') { Rp = R * (0.93 + 0.07 * rand()); hw = 37 * DEG; skew *= 0.3; rim = u => (1 - Math.abs(u)) ** 0.62; }
      else { Rp = R * (0.92 + 0.08 * rand()); hw = (41 + 4 * rand()) * DEG; const nd = 0.06 + 0.03 * rand(); rim = u => (0.85 + 0.15 * Math.abs(Math.sin(2 * Math.PI * u)) ** 0.55 - nd * Math.exp(-((u / 0.11) ** 2))) * (1 - Math.abs(u) ** 6) ** 0.45; }
      for (let j = 0; j <= 96; j++) { const u = -1 + 2 * j / 96; o.push(circPt(c, rc0 + (Rp - rc0) * rim(u), ax + hw * (u + skew * (1 - u * u) * 0.3))); }
      const ra = type === 'notch' ? 0.5 * Rp : rc * 1.35, rb = (type === 'notch' ? 0.8 : type === 'point' ? 0.8 : 0.62) * Rp, bend = type === 'point' ? 0 : type === 'notch' ? 0.05 : 0.12;
      for (let j = 0; j <= 12; j++) { const t = j / 12; crease.push(circPt(c, ra + (rb - ra) * t, ax + bend * Math.sin(t * Math.PI) * (skew > 0 ? 1 : -1))); }
      parts.push({ z: zs[i], poly: [...o, c], lines: [o, crease] });
    }
    const d1 = disc(rc, 36), d2 = disc(rc * (type === 'point' ? 0.62 : 0.5), 24), core = [[...d1, d1[0]], [...d2, d2[0]]];
    if (type === 'wave') for (let k = 0; k < 10; k++) { const a = a0 + (k + 0.5) * TAU / 10 + (rand() - 0.5) * 0.2; core.push([circPt(c, rc * 1.12, a), circPt(c, rc * (1.55 + 0.35 * rand()), a + 0.06)]); }   /* しべ（短い線） */
    parts.push({ z: 9, poly: d1, lines: core });
    for (const p of parts) p.bb = bbox(p.poly);
    return { c, R, parts };
  }

  /* ---------- 4. 葉・渦（茎から分かれて、すき間を埋める） */
  /** 葉（事業主 2026-12-08 合格の形・部品の見本 A）：反りの内側のふちは、なめらか。外側のふちに、前へ傾いた丸い山が lobes 個（根もとから先まで続き、先へ行くほど短い）。
   *  先は太らせない：細くなって、巻いて終わる。まん中に筋が1本と、山の谷から筋へ向かう短い飾り線。lobes＝0 なら、山・筋・飾り線のない、なめらかな葉。
   *  outer＝+1 なら左のふち・-1 なら右のふちに山（反りの外側）。half[i] は、その点でのいちばん外（当たりの判定と、背景の割合に使う）。 */
  function leafFromAxis(axis, W, lobes = 5, outer = 1) {
    const n = axis.length - 1, half = new Float32Array(n + 1), scal = [], smooth = [], PW = 1.25, Q = Math.PI / 2;
    const nrm = i => { const tg = unit(sub(axis[Math.min(n, i + 1)], axis[Math.max(0, i - 1)])); return V(-tg.y * outer, tg.x * outer); };   /* 山のある側 */
    for (let i = 0; i <= n; i++) {
      const u = i / n, nv = nrm(i), e = u < 0.28 ? 0.45 + 0.55 * Math.sin(Q * u / 0.28) : Math.max(0, Math.cos(Q * (u - 0.28) / 0.72)) ** 1.25;
      const wi = W * 0.42 * (u < 0.2 ? 0.5 + 0.5 * Math.sin(Q * u / 0.2) : Math.max(0, Math.cos(Q * (u - 0.2) / 0.8)) ** 1.1);
      const wo = W * e * (lobes > 0 ? 0.6 + 0.4 * Math.max(0, Math.sin(Math.PI * ((u ** PW * lobes) % 1) ** 0.72)) ** 0.55 : 0.9);   /* 山は、前へ傾く（山の頂が、前寄り） */
      half[i] = Math.max(wi, wo); scal.push(V(axis[i].x + nv.x * wo, axis[i].y + nv.y * wo)); smooth.push(V(axis[i].x - nv.x * wi, axis[i].y - nv.y * wi));
    }
    const veins = [];
    if (lobes > 0) {
      const vein = []; for (let i = Math.round(0.04 * n); i <= Math.round(0.84 * n); i++) { const nv = nrm(i), s = W * 0.08 * Math.cos(Q * i / n); vein.push(V(axis[i].x - nv.x * s, axis[i].y - nv.y * s)); } veins.push(vein);
      for (let k = 1; k < lobes; k++) {
        const i = Math.round((k / lobes) ** (1 / PW) * n); if (i >= 0.8 * n) continue;   /* 先の細い所には、飾り線を入れない（筋と重なる） */
        const a = scal[i], j = Math.max(0, i - Math.round(0.11 * n)), b = axis[j], c = axis[Math.round((i + j) / 2)], q = V((a.x + c.x) / 2 + (c.x - b.x) * 0.25, (a.y + c.y) / 2 + (c.y - b.y) * 0.25), cut = [];
        for (let m = 0; m <= 18; m++) { const t = 0.04 * m, s = 1 - t; cut.push(V(s * s * a.x + 2 * t * s * q.x + t * t * b.x, s * s * a.y + 2 * t * s * q.y + t * t * b.y)); } veins.push(cut);
      }
    }
    return { kind: 'leaf', axis, half, left: outer > 0 ? scal : smooth, right: outer > 0 ? smooth : scal, veins };
  }
  /* 巻き葉の先の「頭」（型の台帳 F4：茎の先の、花を包む葉だけ）：先でいちど細くなり（くびれ）、また太くなって、くるっと巻きこむ。すき間に入れるふつうの葉には付けない（7.1「太く巻く先」） */
  const HEAD = { rho: 1.38, waist: 0.4, neck: 0.62, tail: 215 };   /* rho＝頭の半径÷首の半幅／waist・neck＝くびれ・首の半幅÷葉の半幅／tail＝巻きこむ線の角度 */
  /** 軸のうち、胴の終わり（首）の番号。頭が前へ出る分だけ、軸の先を残す */
  function neckIndex(axis, hn) { const n = axis.length - 1; let d = 0, i = n; while (i > Math.round(n * 0.55) && d < hn) { d += Math.hypot(axis[i].x - axis[i - 1].x, axis[i].y - axis[i - 1].y); i--; } return i; }
  /** 頭の線。Po＝反りの外側のふちの終わり／Pi＝内側のふちの終わり／T＝首での軸の向き。cap＝Po から前へ回って Pi まで。tail＝Pi から中へ巻きこむ線 */
  function curlHead(Po, Pi, T, room) {
    const d = sub(Pi, Po), w2 = Math.hypot(d.x, d.y), hn = w2 / 2; if (hn < 0.08) return null;
    const u = V(d.x / w2, d.y / w2), tp = -u.y * T.x + u.x * T.y < 0 ? V(u.y, -u.x) : V(-u.y, u.x), mid = V((Po.x + Pi.x) / 2, (Po.y + Pi.y) / 2);
    let R0 = HEAD.rho * hn; if (room) R0 = Math.max(hn, Math.min(R0, (room(mid) + hn) / 2));   /* 縁の近くでは、頭を小さくする */
    const R1 = 2 * hn - R0, C0 = V(Po.x + u.x * R0, Po.y + u.y * R0), TL = HEAD.tail * DEG;
    const Rf = ph => ph <= Math.PI ? R0 + (R1 - R0) * (ph / Math.PI) ** 1.15 : R1 * (1 - 0.7 * ((ph - Math.PI) / TL) ** 0.8);
    const at = ph => { const R = Rf(ph), sn = Math.sin(ph), cs = Math.cos(ph); return V(C0.x + R * (tp.x * sn - u.x * cs), C0.y + R * (tp.y * sn - u.y * cs)); };
    const cap = [], tail = []; for (let i = 0; i <= 28; i++) cap.push(at(Math.PI * i / 28)); for (let i = 0; i <= 24; i++) tail.push(at(Math.PI + TL * i / 24));
    return { cap, tail, hn, mid, T: tp, fwd: Rf(Math.PI / 2) };
  }
  /** 胴だけの葉 lf に、頭を付ける。巻く向きは、軸の反りと同じ側。axis・half は、頭の分まで延ばす（当たりの判定に使う） */
  /** 軸の反りの向き（+1＝左へ反る／-1＝右へ反る） */
  function axisTurn(a) { let t = 0; for (let i = 1; i < a.length - 1; i++) t += (a[i].x - a[i - 1].x) * (a[i + 1].y - a[i].y) - (a[i].y - a[i - 1].y) * (a[i + 1].x - a[i].x); return t >= 0 ? 1 : -1; }
  function headed(lf, axisAll, room) {
    const nb = lf.axis.length - 1, turn = axisTurn(axisAll);
    const o = turn >= 0 ? lf.right : lf.left, inn = turn >= 0 ? lf.left : lf.right;
    const hd = curlHead(o[o.length - 1], inn[inn.length - 1], unit(sub(axisAll[nb], axisAll[nb - 1])), room); if (!hd) return lf;
    o.push(...hd.cap.slice(1)); lf.veins.push(hd.tail);
    const m = 4, axis = lf.axis.slice(), half = new Float32Array(nb + 1 + m); half.set(lf.half);
    for (let j = 1; j <= m; j++) { const k = j / m; axis.push(V(hd.mid.x + hd.T.x * hd.fwd * k, hd.mid.y + hd.T.y * hd.fwd * k)); half[nb + j] = hd.hn * Math.sqrt(Math.max(0, 1 - k * k)); }
    lf.axis = axis; lf.half = half; return lf;
  }
  /** 巻き葉（型の台帳 F4）：茎の先が、そのまま葉になって花を包む。ふちは、なめらか。太さは根元から 1/3 の所でいちばん太く、先でくびれてから太くなり、巻く。 */
  function bladeFromAxis(axisAll, W, room = null) {
    const axis = axisAll.slice(0, neckIndex(axisAll, HEAD.neck * W) + 1), n = axis.length - 1, half = new Float32Array(n + 1), L = [], R = [], wa = HEAD.waist, nk = HEAD.neck, inL = axisTurn(axisAll) > 0;
    /* 反りの内側のふちは、先の手前でくびれてから頭へ。外側のふちは、くびれずに、なだらかに頭へ回りこむ */
    const root = t => W * (0.5 + 0.5 * Math.sin(Math.PI / 2 * t / 0.34));
    const envIn = t => t < 0.34 ? root(t) : t < 0.78 ? W * (wa + (1 - wa) * Math.cos(Math.PI / 2 * (t - 0.34) / 0.44) ** 2) : W * (wa + (nk - wa) * Math.sin(Math.PI / 2 * (t - 0.78) / 0.22) ** 2);
    const envOut = t => t < 0.34 ? root(t) : W * (nk + 0.1 + (0.9 - nk) * Math.cos(Math.PI / 2 * (t - 0.34) / 0.66) ** 1.6);
    for (let i = 0; i <= n; i++) { const tg = unit(sub(axis[Math.min(n, i + 1)], axis[Math.max(0, i - 1)])); let hi = envIn(i / n), ho = envOut(i / n); if (room) { const rm = room(axis[i]); hi = Math.max(0, Math.min(hi, rm)); ho = Math.max(0, Math.min(ho, rm)); } const hl = inL ? hi : ho, hr = inL ? ho : hi; half[i] = Math.max(hi, ho); L.push(V(axis[i].x - tg.y * hl, axis[i].y + tg.x * hl)); R.push(V(axis[i].x + tg.y * hr, axis[i].y - tg.x * hr)); }
    return headed({ kind: 'leaf', axis, half, left: L, right: R, veins: [] }, axisAll, room);
  }
  /** 葉の軸の向き（u＝0 根元 〜 1 先）：胴はゆるく反り、先で強く巻く。根もとから先までに曲がる角度は、turn の 2.2 倍 */
  const LEAF_CURLS = [190, 150, 110, -110, -150];   /* 図案に入れる葉の、根もとから先までに曲がる角度（度）。正＝茎の外へ巻く／負＝茎の側へ巻く。見本 A は 190 */
  const LEAF_TURN = 2.2, leafHeading = (h0, turn, u) => h0 + turn * LEAF_TURN * (0.3 * u + 0.7 * u ** 2.8);
  /** 葉ひとつ（先は細くなって巻く。太い頭は付けない）。type：'scallop'＝外側のふちに山（lobes＝山の数）／'blade'＝なめらか */
  function leafShape(p0, h0, L, turn, lobes, wRatio, type = 'blade') {
    const sc = type === 'scallop', n = sc ? 150 : 60, axis = [p0]; let p = p0;
    for (let i = 1; i <= n; i++) { p = add(p, mul(U(leafHeading(h0, turn, (i - 0.5) / n)), L / n)); axis.push(p); }
    return leafFromAxis(axis, (sc ? 1.25 : 1) * wRatio * L, sc ? lobes : 0, turn > 0 ? -1 : 1);   /* 山は、反りの外側 */
  }
  /* 渦（事業主 2026-12-08・部品の見本 A。型の台帳 7.1「太く巻く先」）：帯が先へ行くほど太くなり、丸い頭になって巻きこむ。
   * 数字は、渦の円の直径 D を 1 とした比：lead＝はじめのゆるい曲がりの角度／rl・r0・r1＝曲がりの半径（はじめ・巻きはじめ・巻きおわり）／w0・w1＝帯の太さ／head＝頭の半径／tail＝頭が中へ巻きこむ角度 */
  const SCROLL = { lead: 0.75, rl: 2.2, r0: 0.44, r1: 0.225, w0: 0.12, w1: 0.2, head: 0.185, tail: 230 };
  const scrollRho = ph => ph < SCROLL.lead ? SCROLL.rl * (SCROLL.r0 / SCROLL.rl) ** (ph / SCROLL.lead) : SCROLL.r0 + (SCROLL.r1 - SCROLL.r0) * (ph - SCROLL.lead) / TAU;
  const SCROLL_TURN = SCROLL.lead + TAU, scrollLen = to => { let s = 0; for (let i = 0; i < 400; i++) s += scrollRho((i + 0.5) / 400 * to) * to / 400; return s; }, SCROLL_LEN = scrollLen(SCROLL_TURN), SCROLL_LEAD = scrollLen(SCROLL.lead) / SCROLL_LEN;   /* D＝1 のときの長さ／そのうち、巻きはじめるまでの割合 */
  /** 渦の中心線（長さ L）：はじめはゆるく茎から離れ、そのあと1周、巻くほど小さくなる（曲がりの半径が、だんだん小さくなる） */
  function scrollAxis(p0, h0, L, side, n = 150) { const D = L / SCROLL_LEN, a = [p0]; let p = p0; for (let i = 0; i < n; i++) { const ph = (i + 0.5) / n * SCROLL_TURN; p = add(p, mul(U(h0 + side * ph), scrollRho(ph) * D * SCROLL_TURN / n)); a.push(p); } return a; }
  /** 渦ひとつ。L＝伸ばした長さ（渦の円の直径は、その約 0.38 倍）／side＝巻く向き／w＝根もとの帯の太さの上限。
   *  lines＝外側のふち → そのまま頭の丸 → 中へ巻きこむ線、と、頭の丸に当たって終わる内側のふち。ball＝頭の丸／coil＝巻きの輪（外側のふちの1周ぶん。この中は、下の葉の線を消す・葉を入れない） */
  function scrollShape(p0, h0, L, side, w) {
    const D = L / SCROLL_LEN, w0 = Math.min(w, SCROLL.w0 * D), w1 = w0 * SCROLL.w1 / SCROLL.w0, rh = SCROLL.head * D;
    const b = band(scrollAxis(p0, h0, L, side), t => { const s = Math.max(0, Math.min(1, (t - 0.5) / 0.5)); return w0 + (w1 - w0) * s * s * (3 - 2 * s); });
    const o = (side > 0 ? b.right : b.left).slice(), inn = (side > 0 ? b.left : b.right).slice(), n = o.length - 1, Po = o[n], Ch = add(Po, mul(unit(sub(inn[n], Po)), rh)), a0 = Math.atan2(Po.y - Ch.y, Po.x - Ch.x);
    const poly = o.slice(Math.round(SCROLL_LEAD * n)), cc = V(poly.reduce((s, q) => s + q.x, 0) / poly.length, poly.reduce((s, q) => s + q.y, 0) / poly.length), coil = { poly, bb: bbox(poly), c: cc, r: Math.min(...poly.map(q => dist(q, cc))) };
    let j = n - 1; while (j > 0 && dist(inn[j], Ch) < rh) j--;
    const da = dist(inn[j], Ch), db = dist(inn[j + 1], Ch), k = Math.max(0, Math.min(1, (da - rh) / (da - db || 1))), hit = V(inn[j].x + (inn[j + 1].x - inn[j].x) * k, inn[j].y + (inn[j + 1].y - inn[j].y) * k);
    const phj = mod(side * (Math.atan2(hit.y - Ch.y, hit.x - Ch.x) - a0), TAU), TL = SCROLL.tail * DEG, M = 80;
    for (let i = 1; i <= M; i++) { const ph = (phj + TL) * i / M; o.push(circPt(Ch, ph <= phj ? rh : rh * (1 - 0.74 * ((ph - phj) / TL) ** 0.85), a0 + side * ph)); }
    inn.length = j + 1; inn.push(hit);
    return { kind: 'scroll', band: b, ball: { c: Ch, r: rh }, coil, lines: [o, inn], D };
  }

  /* ---------- 5. 全体を組み立てる */
  const CARVE_DEFAULTS = Object.freeze({ margin: 6, dia: null, gap: null, stemW: null, flower: 0.72, flowerType: 'notch', leafType: 'scallop', leafLen: 1, leafW: 1, offsetX: 0, offsetY: 0, angleDeg: 0, scrolls: null, density: 1, seed: 7, hatch: false, hatchStep: 1.3, skeleton: false });
  const DENSITY = [
    { sizes: [1.9, 1.6, 1.35, 1.1, 0.9], fillGap: 0.8, leafGap: 1.4 },
    { sizes: [1.9, 1.6, 1.35, 1.15, 0.95, 0.8, 0.66, 0.55], fillGap: 0.4, leafGap: 0.45 },
    { sizes: [1.9, 1.6, 1.35, 1.15, 0.95, 0.8, 0.66, 0.55, 0.45, 0.36], fillGap: 0.4, leafGap: 0.4 },
  ];
  const CARVE_MAX_CIRCLES = 120, CARVE_MAX_SPAN = 700;

  /** 型紙の外周（一周つながった線の点の列・mm）と数字から、カービングの図案の線を作る。
   *  数字：margin 縁からの空き／dia 円の直径（null＝自動）／gap 円どうしの間（null＝自動）／stemW 茎の幅（null＝自動）／flower 花の大きさ（円に対する比 0.4〜0.95）／
   *        leafLen・leafW 葉の長さ・太さ（1＝ふつう）／offsetX・offsetY 花の並びをずらす（mm）／angleDeg 並びの角度／scrolls 渦の数（null＝自動：円2つに1つ）／skeleton 骨組みだけ（円の並び・茎・花・縁取り。葉と渦は入れない：AI に葉を描いてもらうときの下絵）／
   *        density すき間の埋め方（0 少なめ・1 ふつう・2 多め）／seed 図案の種／hatch 背景を打つ範囲に網かけ。
   *  返り値：{ lines: [{ kind: 'border'|'stem'|'flower'|'leaf'|'scroll'|'hatch', points }], circles, stats: { circles, leaves, scrolls, background（0〜1）, dia, gap, stemW } }。作れないときは { error: 'frame'|'big'|'none'|'many' }。 */
  function carvingPlan(outline0, opt = {}) {
    const o = { ...CARVE_DEFAULTS, ...opt };
    if (!Array.isArray(outline0) || outline0.length < 3 || !outline0.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) return { error: 'frame' };
    const bb0 = bbox(outline0); if (Math.max(bb0.x1 - bb0.x0, bb0.y1 - bb0.y0) > CARVE_MAX_SPAN) return { error: 'big' };
    /* 並びの角度：枠の真ん中を軸に、枠を逆へ回して計算し、できた線を戻す */
    const th = (Number.isFinite(o.angleDeg) ? o.angleDeg : 0) * DEG, cx = (bb0.x0 + bb0.x1) / 2, cy = (bb0.y0 + bb0.y1) / 2, cs = Math.cos(th), sn = Math.sin(th);
    const toLocal = p => V(cx + (p.x - cx) * cs + (p.y - cy) * sn, cy - (p.x - cx) * sn + (p.y - cy) * cs), toWorld = p => V(Math.round((cx + (p.x - cx) * cs - (p.y - cy) * sn) * 1000) / 1000, Math.round((cy + (p.x - cx) * sn + (p.y - cy) * cs) * 1000) / 1000);
    const outline = resample(th ? outline0.map(toLocal) : outline0, 1, true), bb = bbox(outline);
    const res = Math.max(0.25, Math.sqrt((bb.x1 - bb.x0) * (bb.y1 - bb.y0) / 300000)), F = carvingField(outline, res), margin = Math.max(0, o.margin);
    const dia = o.dia > 0 ? o.dia : carvingAutoDia(outline, { margin }, F); if (!(dia > 0)) return { error: 'none' };
    const az = autoSizes(dia), dn = DENSITY[Math.max(0, Math.min(2, Math.round(o.density)))] || DENSITY[1];
    const P = { margin, dia, gap: o.gap >= 0 && o.gap !== null ? o.gap : az.gap, stemW: o.stemW > 0 ? o.stemW : az.stemW, flowerRatio: Math.max(0.4, Math.min(0.95, o.flower)), leafLen: Math.max(0.3, Math.min(2.5, o.leafLen)), leafW: Math.max(0.3, Math.min(2.5, o.leafW)), connBeta: 0.7, connPull: 0.5, fanStep: 28, fillGap: Math.max(dn.fillGap, 1.6 * res), leafGap: Math.max(dn.leafGap, 1.6 * res), offsetX: o.offsetX || 0, offsetY: o.offsetY || 0, skel: !!o.skeleton };
    const rand = rng(o.seed), r = dia / 2, w = P.stemW; P.room = q => F.at(q) - margin - 0.35;
    const centers = carvingCircles(outline, P, F); if (!centers.length) return { error: 'none' }; if (centers.length > CARVE_MAX_CIRCLES) return { error: 'many' };
    const circles = centers.map(c => ({ c, r })); if (o.density >= 1) carvingExtraCircles(circles, P, F, CARVE_MAX_CIRCLES - circles.length);
    const { parent, dir, order } = carvingChain(circles, P.gap + 0.3 * (dia + P.gap));
    const C = circles.map((k, i) => ({ i, c: k.c, r: k.r, dir: dir[i], entry: null, exits: [] }));
    const stems = [], leaves = [];
    for (const k of order) if (parent[k] >= 0) { const cn = connector(C[parent[k]], C[k], P); C[parent[k]].exits.push({ th: cn.thOut, to: k }); C[k].entry = cn.thIn; stems.push(band(cn.center, w)); }
    const fans = [];
    for (const k of order) { const s = circleStems(C[k], P); stems.push(...s.stems); for (const lf of s.wraps) { lf.g = 1; lf.circle = k; leaves.push(lf); } for (const ln of s.fans) fans.push({ circle: k, line: ln }); }
    const fType = i => FLOWER_TYPES.includes(o.flowerType) ? o.flowerType : o.flowerType === 'mix' ? FLOWER_TYPES[i % FLOWER_TYPES.length] : 'notch';
    const flowers = C.map((k, i) => flower(k.c, k.r * P.flowerRatio, k.flowerBase, rand, fType(i)));

    /* すき間を埋める：升目で「もう使っている所」を持ち、渦 → 大きい葉 → 小さい葉 の順に、入る物だけ置く。
     * 升目の値：0＝空き／1＝花・茎・縁など動かない物／2 以上＝葉の房（同じ茎の同じ側に並ぶ葉）の番号。同じ房の葉どうしは、うろこのように重ねてよい（手本の葉は、茎に沿って重なりながら流れる） */
    const { gw, gh, x0, y0 } = F, occ = new Int16Array(gw * gh), solid = new Uint8Array(gw * gh);
    const idx = p => { const ix = Math.round((p.x - x0) / res), iy = Math.round((p.y - y0) / res); return ix < 0 || iy < 0 || ix >= gw || iy >= gh ? -1 : iy * gw + ix; };
    for (let i = 0; i < occ.length; i++) if (F.d[i] < margin + P.fillGap) occ[i] = 1;
    const stamp = (arr, c, rad, v = 1) => { const xa = Math.max(0, Math.floor((c.x - rad - x0) / res)), xb = Math.min(gw - 1, Math.ceil((c.x + rad - x0) / res)), ya = Math.max(0, Math.floor((c.y - rad - y0) / res)), yb = Math.min(gh - 1, Math.ceil((c.y + rad - y0) / res)), r2 = rad * rad; for (let iy = ya; iy <= yb; iy++) { const dy = y0 + iy * res - c.y; for (let ix = xa; ix <= xb; ix++) { const dx = x0 + ix * res - c.x; if (dx * dx + dy * dy <= r2 && (v === 1 || !arr[iy * gw + ix])) arr[iy * gw + ix] = v; } } };
    const stampBand = (b, extra) => b.center.forEach((p, i) => { stamp(occ, p, b.half[i] + extra); stamp(solid, p, b.half[i]); });
    const stampLeaf = (lf, extra, g = 1) => lf.axis.forEach((p, i) => { stamp(occ, p, lf.half[i] + extra, g); stamp(solid, p, Math.max(0.15, lf.half[i])); });
    for (const f of flowers) { stamp(occ, f.c, f.R + P.fillGap); stamp(solid, f.c, f.R * 0.93); }
    for (const b of stems) stampBand(b, P.fillGap);
    for (const lf of leaves) stampLeaf(lf, P.fillGap);
    for (const k of C) { stamp(occ, k.c, k.r - w / 2); stamp(solid, k.c, k.r - w / 2); }   /* 円の中（花のまわり）は扇の葉で埋まる：すき間埋めの葉は入れない */
    const scrolls = [], maxScroll = o.scrolls !== null && o.scrolls >= 0 ? Math.round(o.scrolls) : Math.max(1, Math.round(C.length * 0.5)), sizes = dn.sizes.map(k => k * P.leafLen), wRatio = 0.17 * P.leafW;
    const lType = L => o.leafType === 'scallop' ? (L >= 0.6 * r ? 'scallop' : 'blade') : o.leafType === 'mix' ? (L >= 0.9 * r && rand() < 0.45 ? 'scallop' : 'blade') : 'blade';
    const plumes = new Map(); let nextG = 2;
    const wrapsAll = leaves.slice();   /* 花を包む巻き葉（ここまでに入っている葉は、これだけ） */
    const fillFrom = (sites, kinds, ownR = w / 2, last = false) => {   /* ownR＝親（茎・巻き葉）の半分の幅：根もとは、親の下から出る／last＝仕上げ：小さい葉・巻きのゆるい葉も使って、残った小さなすき間を埋める */
      const szs = last ? [...new Set([...sizes, 0.66 * P.leafLen, 0.55 * P.leafLen, 0.45 * P.leafLen, 0.36 * P.leafLen])].filter(k => k <= 1.2 * P.leafLen) : sizes, curls = last ? [...LEAF_CURLS, 75, -75] : LEAF_CURLS;
      const cands = [], stepN = Math.max(4, Math.round(2.4 / 0.3)), g0 = nextG; nextG += sites.length * 2;
      sites.forEach((cl, hi) => { for (let i = stepN; i < cl.length - 2; i += stepN) {
        const near = []; for (let j = Math.max(0, i - 110); j < Math.min(cl.length, i + 110); j += 2) near.push(cl[j]);
        const tg = unit(sub(cl[i + 1], cl[i - 1])), h = Math.atan2(tg.y, tg.x);
        for (const side of [1, -1]) {
          const base = { near, nrm: V(-tg.y * side, tg.x * side), p: cl[i], g: g0 + hi * 2 + (side > 0 ? 1 : 0), i };
          /* 葉は、茎の流れる向きに沿って生える（茎から 8〜36 度だけ外へ）。先は、外へ巻く（turn が正）か、茎の側へ戻る（負） */
          if (kinds.leaf) for (const a of [8, 20, 36, 54]) for (const turn of curls) for (const k of szs) cands.push({ ...base, kind: 'leaf', a, tn: turn, h0: h + side * a * DEG, L: k * r, turn: side * turn * DEG / LEAF_TURN, key: k, lobes: k >= 1.5 * P.leafLen ? 6 : k >= 1.0 * P.leafLen ? 5 : 4 });
          if (kinds.scroll) for (const k of [2.7, 2.3, 1.9, 1.55]) for (const sd of [1, -1]) cands.push({ ...base, kind: 'scroll', h0: h + side * 16 * DEG, L: k * r, side: sd, key: k * 0.6 });
        }
      } });
      for (const cd of cands) cd.pri = cd.key + rand() * 0.04 + (cd.kind === 'scroll' ? 10 : 0);
      cands.sort((a, b) => b.pri - a.pri);
      const own = ownR + P.fillGap + 0.3, own2 = own * own;
      for (const cd of cands) {
        if (cd.kind === 'scroll' && scrolls.length >= maxScroll) continue;
        const mates = plumes.get(cd.g); if (cd.kind === 'leaf' && mates && mates.some(m => { const d = Math.abs(m.i - cd.i) * 0.3; return d < 0.2 * Math.min(m.L, cd.L) || (d < 1.1 * Math.max(m.L, cd.L) && (m.a !== cd.a || m.tn !== cd.tn)); })) continue;   /* 同じ房の葉の根元は、葉の長さの 0.2 倍より近づけない。近くに並ぶ葉は、同じ向き・同じ巻きにそろえる（平行に重なる） */   /* 同じ房の葉の根元は、葉の長さの 0.3 倍より近づけない */
        const underParent = q => { for (const m of cd.near) { const dx = q.x - m.x, dy = q.y - m.y; if (dx * dx + dy * dy < own2) return true; } return false; };
        const blocked = q => { const k = idx(q); if (k < 0) return true; const v = occ[k]; if (!v || (cd.kind === 'leaf' && v === cd.g)) return false; return !(underParent(q) && (q.x - cd.p.x) * cd.nrm.x + (q.y - cd.p.y) * cd.nrm.y > -ownR * 0.8); };
        { let q = cd.p, bad = false; const n = 24, pre = cd.kind === 'scroll' ? scrollAxis(cd.p, cd.h0, cd.L, cd.side, n) : null; for (let i = 1; i <= n && !bad; i++) { const u = (i - 0.5) / n; q = pre ? pre[i] : add(q, mul(U(leafHeading(cd.h0, cd.turn, u)), cd.L / n)); bad = blocked(q) || (u > 0.8 && occ[idx(q)] !== 0); } if (bad) continue; }   /* 葉の先は、ほかの葉の下に入れない */
        const sh = cd.kind === 'leaf' ? leafShape(cd.p, cd.h0, cd.L, cd.turn, cd.lobes, wRatio, lType(cd.L)) : scrollShape(cd.p, cd.h0, cd.L, cd.side, w * 0.9);
        const L0 = cd.kind === 'leaf' ? sh.left : sh.lines[0], R0 = cd.kind === 'leaf' ? sh.right : sh.lines[1], test = [...resample(L0, 0.5), ...resample(R0, 0.5)]; let ok = true, free = 0;
        for (const q of test) { if (blocked(q)) { ok = false; break; } if (!occ[idx(q)]) free++; }
        if (!ok || free < test.length * (cd.kind === 'leaf' ? 0.34 : 0.6)) continue;
        if (cd.kind === 'scroll') { const k = idx(sh.ball.c); if (k < 0 || occ[k]) continue; stampBand(sh.band, P.fillGap + 0.2); stamp(occ, sh.ball.c, sh.ball.r + P.fillGap); stamp(solid, sh.ball.c, sh.ball.r); stamp(occ, sh.coil.c, sh.coil.r); scrolls.push(sh); }
        else { stampLeaf(sh, P.leafGap, cd.g); sh.g = cd.g; sh.s = cd.i; leaves.push(sh); if (mates) mates.push(cd); else plumes.set(cd.g, [cd]); }
      }
    };
    if (!P.skel) fillFrom(stems.map(b => b.center), { leaf: true, scroll: maxScroll > 0 });
    if (!P.skel && o.density >= 1 && scrolls.length) fillFrom(scrolls.map(s => s.band.center.slice(0, Math.round(s.band.center.length * 0.45))), { leaf: true, scroll: false });   /* 渦の根元からも、小さい葉を出す */
    if (!P.skel) fillFrom(wrapsAll.map(l => resample(l.axis, 0.3)), { leaf: true, scroll: false }, 0.2 * r * P.leafW);   /* 巻き葉の背からも、葉を出す（巻き葉の外側が空くのを埋める） */
    if (!P.skel && o.density >= 1) for (let pass = 0; pass < (o.density >= 2 ? 2 : 1); pass++) { fillFrom(stems.map(b => b.center), { leaf: true, scroll: false }, w / 2, true); fillFrom(wrapsAll.map(l => resample(l.axis, 0.3)), { leaf: true, scroll: false }, 0.2 * r * P.leafW, true); }   /* 仕上げ：残ったすき間へ、もう一度（前の房とは別の房として） */
    let nIn = 0, nBg = 0; for (let i = 0; i < solid.length; i++) if (F.d[i] >= margin) { nIn++; if (!solid[i]) nBg++; }

    /* 線を作る：下になる線を消す（花が手前・茎と渦・その下に葉。茎どうしは、ひとつながりの形にまとめる） */
    const bands = [...stems, ...scrolls.map(s => s.band)], balls = scrolls.map(s => s.ball), CELL = Math.max(3, w + 1), hash = new Map(), hkey = (ix, iy) => ix * 100003 + iy;
    const put = (p, h, id) => { const k = hkey(Math.floor(p.x / CELL), Math.floor(p.y / CELL)); let a = hash.get(k); if (!a) hash.set(k, a = []); a.push(p.x, p.y, h, id); };
    bands.forEach((b, id) => b.center.forEach((p, i) => put(p, b.half[i], id))); balls.forEach((bl, i) => put(bl.c, bl.r, stems.length + i));
    /** p が、except 以外の茎・渦の中（縁から eps より内側）にあるか */
    const inBand = (p, except, eps) => { const ix = Math.floor(p.x / CELL), iy = Math.floor(p.y / CELL); for (let jy = iy - 1; jy <= iy + 1; jy++) for (let jx = ix - 1; jx <= ix + 1; jx++) { const a = hash.get(hkey(jx, jy)); if (!a) continue; for (let k = 0; k < a.length; k += 4) { if (a[k + 3] === except) continue; const dx = p.x - a[k], dy = p.y - a[k + 1], h = a[k + 2] - eps; if (h > 0 && dx * dx + dy * dy < h * h) return true; } } return false; };
    const inPart = (p, pt, eps) => p.x > pt.bb.x0 && p.x < pt.bb.x1 && p.y > pt.bb.y0 && p.y < pt.bb.y1 && insidePoly(p, pt.poly) && distToPoly(p, pt.poly) > eps;
    const inFlower = (p, eps = 0.04) => { for (const f of flowers) { if (Math.abs(p.x - f.c.x) > f.R || Math.abs(p.y - f.c.y) > f.R) continue; for (const pt of f.parts) if (inPart(p, pt, eps)) return true; } return false; };
    const clip = (line, hidden, step = 0.2) => { const pts = resample(line, step), out = []; let cur = []; for (let i = 1; i < pts.length; i++) { const m = V((pts[i - 1].x + pts[i].x) / 2, (pts[i - 1].y + pts[i].y) / 2); if (!hidden(m)) { if (!cur.length) cur.push(pts[i - 1]); cur.push(pts[i]); } else if (cur.length) { out.push(cur); cur = []; } } if (cur.length) out.push(cur); return out.filter(l => l.length >= 5); };   /* 1mm に満たない切れ端は捨てる */
    const lines = [], push = (kind, ls) => { for (const l of ls) { const s = carvingSimplify(l, 0.02); if (s.length >= 2) lines.push({ kind, points: s }); } };
    bands.forEach((b, id) => { const hid = m => inBand(m, id, 0.05) || inFlower(m), sc = scrolls[id - stems.length]; push(sc ? 'scroll' : 'stem', (sc ? sc.lines : [b.left, b.right]).flatMap(l => clip(l, hid, sc ? 0.1 : 0.2))); });
    if (P.skel) stems.forEach(b => { const n = b.center.length, a = Math.round(n * 0.06); let e = n - 1; while (e > a && b.half[e] < 0.3 * w) e--; if (e - a > 12 && !b.tail) push('stem', clip(b.center.slice(a, e), m => inFlower(m))); });   /* 茎の中の、流れの線（茎は線の束） */
    /* 葉：同じ房では、茎の先のほうに生えた葉が手前（うろこの重なり）。下になる線は消す */
    const inLeaf = (m, q) => m.x > q.pbb.x0 && m.x < q.pbb.x1 && m.y > q.pbb.y0 && m.y < q.pbb.y1 && insidePoly(m, q.poly), byG = new Map(), byCircle = new Map();
    const inCoil = m => scrolls.some(s => m.x > s.coil.bb.x0 && m.x < s.coil.bb.x1 && m.y > s.coil.bb.y0 && m.y < s.coil.bb.y1 && insidePoly(m, s.coil.poly));   /* 渦の巻きの中に、下の葉の線をのぞかせない */
    for (const l of leaves) { l.poly = [...l.left, ...l.right.slice().reverse()]; l.pbb = bbox(l.poly); if (l.g > 1) { const a = byG.get(l.g); if (a) a.push(l); else byG.set(l.g, [l]); } else if (l.circle !== undefined) { const a = byCircle.get(l.circle); if (a) a.push(l); else byCircle.set(l.circle, [l]); } }
    for (const l of leaves) { const tops = l.g > 1 ? [...byG.get(l.g).filter(q => q.s > l.s), ...wrapsAll] : [], hid = m => inBand(m, -1, 0.04) || inFlower(m) || inCoil(m) || tops.some(q => inLeaf(m, q)); push('leaf', [...clip(l.left, hid), ...clip(l.right, hid), ...l.veins.flatMap(v => clip(v, hid))]); }
    for (const fn of fans) { const tops = byCircle.get(fn.circle) || [], hid = m => inBand(m, -1, 0.04) || inFlower(m) || inCoil(m) || tops.some(q => inLeaf(m, q)); push('leaf', clip(fn.line, hid)); }
    for (const f of flowers) for (const pt of f.parts) { const above = f.parts.filter(q => q.z > pt.z), hid = m => above.some(q => inPart(m, q, 0.04)); for (const l of pt.lines) push('flower', clip(l, hid)); }
    const border = margin > 0 ? carvingInset(F, margin) : []; for (const b of border) lines.push({ kind: 'border', points: b });
    if (o.hatch) {   /* 背景を打つ範囲の網かけ：縁取りの内側で、花・葉・茎・渦のどれでもない所 */
      const hs = Math.max(0.6, o.hatchStep), span = (bb.x1 - bb.x0) + (bb.y1 - bb.y0);
      const open = m => F.at(m) >= margin + 0.15 && !inBand(m, -1, 0) && !inFlower(m, 0) && !C.some(k => (m.x - k.c.x) ** 2 + (m.y - k.c.y) ** 2 < k.r * k.r) && !leaves.some(q => inLeaf(m, q));
      for (let k = -span; k <= span; k += hs * Math.SQRT2) { const seg = resample([V(bb.x0 + k, bb.y0), V(bb.x0 + k + (bb.y1 - bb.y0), bb.y1)], 0.25); let cur = []; for (let i = 1; i < seg.length; i++) { const m = V((seg[i - 1].x + seg[i].x) / 2, (seg[i - 1].y + seg[i].y) / 2); if (open(m)) { if (!cur.length) cur.push(seg[i - 1]); cur.push(seg[i]); } else if (cur.length) { if (cur.length >= 3) lines.push({ kind: 'hatch', points: [cur[0], cur[cur.length - 1]] }); cur = []; } } if (cur.length >= 3) lines.push({ kind: 'hatch', points: [cur[0], cur[cur.length - 1]] }); }
    }
    for (const l of lines) l.points = l.points.map(toWorld);
    return { lines, circles: C.map(k => ({ c: toWorld(k.c), r: k.r, dir: k.dir })), stats: { circles: C.length, leaves: leaves.length, scrolls: scrolls.length, background: nIn ? nBg / nIn : 0, dia: Math.round(dia * 10) / 10, gap: Math.round(P.gap * 10) / 10, stemW: Math.round(P.stemW * 10) / 10 } };
  }
  /* ---- 描いた下絵を置く（枠を書き出して、その上に描いた絵を置く）：ここは絵そのものを扱わない計算だけ。名前の Ai は、初めに AI の絵で試したときの名残 ---- */
  const CARVE_AI_ASPECTS = [1, 4 / 3, 3 / 2, 16 / 9, 3 / 4, 2 / 3, 9 / 16];
  /** 書き出す枠の絵の範囲（mm）：形の外接の四角（box）に余白を足し、よく使う縦横比のうち、いちばん近いものへ広げる。形はまん中。 */
  function carvingAiFrame(outline) {
    if (!Array.isArray(outline) || outline.length < 3) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of outline) { if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const bw = x1 - x0, bh = y1 - y0; if (!(bw > 0 && bh > 0)) return null;
    const pad = Math.max(4, Math.max(bw, bh) * 0.04), w0 = bw + 2 * pad, h0 = bh + 2 * pad, r0 = w0 / h0;
    let aspect = CARVE_AI_ASPECTS[0]; for (const a of CARVE_AI_ASPECTS) if (Math.abs(Math.log(a / r0)) < Math.abs(Math.log(aspect / r0))) aspect = a;
    const w = Math.max(w0, h0 * aspect), h = w / aspect;
    return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h, aspect, box: { x: x0, y: y0, w: bw, h: bh } };
  }
  /** AI に描かせる絵を収める形（事業主 2026-12-09「縫い目にかからないように、縁からの空きを広げて」）：外周から margin だけ内側の線。
   *  margin が 0 のときは、外周そのまま。内側の線がいくつかに分かれるときは、いちばん広い輪。内側に形が残らないとき・数字がおかしいときは null。 */
  function carvingInnerOutline(outline, margin = 0) {
    if (!Array.isArray(outline) || outline.length < 3 || !outline.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)) || !(margin >= 0) || !Number.isFinite(margin)) return null;
    if (!(margin > 0)) return outline;
    const bb = bbox(outline); if (!(bb.x1 - bb.x0 > 0 && bb.y1 - bb.y0 > 0) || Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0) > CARVE_MAX_SPAN) return null;
    const res = Math.max(0.25, Math.sqrt((bb.x1 - bb.x0) * (bb.y1 - bb.y0) / 300000)), loops = carvingInset(carvingField(resample(outline, 1, true), res), margin);
    const area = l => { let s = 0; for (let i = 0, j = l.length - 1; i < l.length; j = i++) s += l[j].x * l[i].y - l[i].x * l[j].y; return Math.abs(s) / 2; };
    let best = null, bestA = 0; for (const l of loops) { const a = area(l); if (a > bestA) { bestA = a; best = l; } }
    return best && bestA >= 1 ? best.slice(0, -1) : null;
  }
  /** 絵の明るさ（0〜255）から、線の濃さ（0＝透明〜255）へ。白い紙は透明、黒い線はそのまま、間はなだらか。 */
  const carvingInkAlpha = lum => lum >= 215 ? 0 : lum <= 110 ? 255 : Math.round(255 * (215 - lum) / 105);
  /** 紙の白さ（明るさ 0〜255）：明るさの度数 hist[0..255] の、明るいほうから1割目。紙に描いて撮った写真・スキャンは紙が灰色がかるので、これを白として扱う。暗すぎる絵（140 未満）・空の度数は 255（そのまま）。 */
  function carvingPaperWhite(hist) { let n = 0; for (let i = 0; i < 256; i++) n += hist?.[i] || 0; if (!n) return 255; let acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i] || 0; if (acc >= n * 0.1) return i >= 140 ? i : 255; } return 255; }
  /** 絵の中で線がある範囲（px・右と下は含まない）。data＝RGBA の並び。行・列ごとに濃い点を数え、点やごみ・すみの印を外枠と間違えないよう、いちばん長く続くまとまりを選ぶ。 */
  function carvingInkBox(data, w, h, { dark = 128, minFrac = 0.004, span = false } = {}) {   /* span＝線がある行・列の、はしからはしまで（間に白い帯があっても1つの範囲にする。絵の外わくが、中の絵から離れているとき） */
    if (!data || !(w > 0 && h > 0) || data.length < w * h * 4) return null;
    const rows = new Uint32Array(h), cols = new Uint32Array(w);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const a = data[i + 3] / 255; if ((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * a + 255 * (1 - a) < dark) { rows[y]++; cols[x]++; } }
    const longest = (cnt, need) => { let best = null, s = -1; for (let i = 0; i <= cnt.length; i++) { const on = i < cnt.length && cnt[i] >= need; if (on && s < 0) s = i; if (!on && s >= 0) { if (!best || i - s > best[1] - best[0]) best = [s, i]; s = -1; } } return best; };
    const ends = (cnt, need) => { let a = -1, b = -1; for (let i = 0; i < cnt.length; i++) if (cnt[i] >= need) { if (a < 0) a = i; b = i + 1; } return a < 0 ? null : [a, b]; }, pick = span ? ends : longest;
    const xr = pick(cols, Math.max(2, Math.round(h * minFrac))), yr = pick(rows, Math.max(2, Math.round(w * minFrac))); if (!xr || !yr) return null;
    return { x0: xr[0], y0: yr[0], x1: xr[1], y1: yr[1] };
  }
  /* ---- 部品を置く（AI 連携の道具「カービングの部品を置く」・事業主 2026-12-08「改善提案実施」）：並べ方（どこに・どの向きに・どの大きさで）は呼ぶ側が決め、形はここが決める ---- */
  const CARVE_PART_KINDS = Object.freeze(['stem', 'flower', 'leaf', 'scroll']), CARVE_PARTS_MAX = 80;
  const clampN = (v, lo, hi, d) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
  /** 点の列を通る、なめらかな線（点と点の間を、前後の点から決まる向きでつなぐ） */
  function smoothLine(pts, per = 16) {
    if (pts.length < 3) return pts.slice();
    const o = [pts[0]], f = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(pts.length - 1, i + 2)]; for (let j = 1; j <= per; j++) o.push(V(f(a.x, b.x, c.x, d.x, j / per), f(a.y, b.y, c.y, d.y, j / per))); }
    return o;
  }
  /** 線のうち、hidden(点) が真の所を消して、残った切れ端を返す（1mm に満たない切れ端は捨てる） */
  function clipHidden(line, hidden, step = 0.2) { const pts = resample(line, step), out = []; let cur = []; for (let i = 1; i < pts.length; i++) { const m = V((pts[i - 1].x + pts[i].x) / 2, (pts[i - 1].y + pts[i].y) / 2); if (!hidden(m)) { if (!cur.length) cur.push(pts[i - 1]); cur.push(pts[i]); } else if (cur.length) { out.push(cur); cur = []; } } if (cur.length) out.push(cur); return out.filter(l => l.length >= 5); }
  /** 部品をいくつか、線にする。part：{ kind, x, y, size, angleDeg, curlDeg, type, lobes, widthRatio, width, endWidth, points }（mm・角度は時計回り・y は下向き）。
   *    stem＝茎（points を通る、2本線の帯。width → endWidth へ細くなる）／flower＝花（x,y がまん中・size が直径・type は notch｜wave｜point）／
   *    leaf＝葉（x,y が根もと・angleDeg が根もとの向き・size が長さ・curlDeg が先までに曲がる角度（正＝時計回り）・type は scallop（外側のふちに山・初めの形）｜blade（なめらか））／
   *    scroll＝渦（x,y が根もと・angleDeg が根もとの向き・size が伸ばした長さ（渦の円の直径は、その約 0.38 倍）・curlDeg の正負が巻く向き・width が根もとの太さの上限）。
   *  重なりは 花 → 茎・渦 → 葉 の順に手前（様式の決まり。書いた順には、よらない）。同じ種類どうしは、あとに書いた部品が手前。茎と渦は、ひとつながりの形にまとめる。下になる線は消す。返り値：{ lines: [{ kind, points, part }], placed, skipped: [番号] }。 */
  function carvingParts(parts, { seed = 7 } = {}) {
    const rand = rng(seed), items = [], skipped = [], list = (Array.isArray(parts) ? parts : []).slice(0, CARVE_PARTS_MAX);
    const polyOf = (L, R) => { const poly = [...L, ...R.slice().reverse()]; return { poly, bb: bbox(poly) }; };
    list.forEach((q, n) => {
      const kind = q?.kind, p = V(q?.x, q?.y), ok = Number.isFinite(p.x) && Number.isFinite(p.y), size = clampN(q?.size, 2, 300, NaN), h0 = clampN(q?.angleDeg, -3600, 3600, 0) * DEG;
      if (kind === 'stem') {
        const pts = (Array.isArray(q.points) ? q.points : []).filter(a => Number.isFinite(a?.x) && Number.isFinite(a?.y)).slice(0, 24).map(a => V(a.x, a.y)); if (pts.length < 2) return skipped.push(n);
        const w = clampN(q.width, 0.6, 20, 2.5), b = band(smoothLine(pts), w, clampN(q.endWidth, 0.2, 20, w)); items.push({ n, kind, lines: [b.left, b.right], covers: [polyOf(b.left, b.right)] });
      } else if (kind === 'flower' && ok && size > 0) {
        const f = flower(p, size / 2, h0, rand, FLOWER_TYPES.includes(q.type) ? q.type : 'notch'); items.push({ n, kind, flower: f, covers: f.parts.map(pt => ({ poly: pt.poly, bb: pt.bb })) });
      } else if (kind === 'leaf' && ok && size > 0) {
        const lf = leafShape(p, h0, size, clampN(q.curlDeg, -200, 200, 60) * DEG / LEAF_TURN, Math.round(clampN(q.lobes, 3, 7, 5)), clampN(q.widthRatio, 0.08, 0.35, 0.17), q.type === 'blade' ? 'blade' : 'scallop');
        items.push({ n, kind, lines: [lf.left, lf.right, ...lf.veins], covers: [polyOf(lf.left, lf.right)] });
      } else if (kind === 'scroll' && ok && size > 0) {
        const sc = scrollShape(p, h0, size, clampN(q.curlDeg, -1, 1, 1) < 0 ? -1 : 1, clampN(q.width, 0.6, 20, Math.max(1.2, 0.09 * size)));
        items.push({ n, kind, lines: sc.lines, covers: [polyOf(sc.band.left, sc.band.right), { poly: sc.coil.poly, bb: sc.coil.bb }] });
      } else skipped.push(n);
    });
    const inCover = (m, cv) => m.x > cv.bb.x0 && m.x < cv.bb.x1 && m.y > cv.bb.y0 && m.y < cv.bb.y1 && insidePoly(m, cv.poly), under = (m, it) => it.covers.some(cv => inCover(m, cv));
    const lines = [], push = (it, ls) => { for (const l of ls) { const s = carvingSimplify(l, 0.02); if (s.length >= 2) lines.push({ kind: it.kind, part: it.n, points: s.map(a => V(Math.round(a.x * 1000) / 1000, Math.round(a.y * 1000) / 1000)) }); } };
    const rank = { leaf: 0, stem: 1, scroll: 1, flower: 2 }, vine = it => rank[it.kind] === 1; items.sort((a, b) => rank[a.kind] - rank[b.kind] || a.n - b.n);
    items.forEach((it, i) => {
      const tops = items.slice(i + 1), mates = vine(it) ? items.filter((o, j) => j < i && vine(o)) : [], hid = m => tops.some(o => under(m, o)) || mates.some(o => under(m, o));
      if (it.flower) { for (const pt of it.flower.parts) { const above = it.flower.parts.filter(o => o.z > pt.z), h2 = m => hid(m) || above.some(o => inCover(m, o) && distToPoly(m, o.poly) > 0.04); for (const l of pt.lines) push(it, clipHidden(l, h2)); } }
      else push(it, it.lines.flatMap(l => clipHidden(l, hid)));
    });
    return { lines, placed: items.length, skipped };
  }

  /* ---- 斜めから撮った写真の傾きを直す（事業主 2026-12-08「改善提案実施」）：書き出す枠の四すみに、黒くぬった小さな四角の印を入れる。写真の中の印4つから、枠の範囲をまっすぐに戻す ---- */
  /** 四すみの印（mm）。rect＝書き出す枠の絵の範囲（carvingAiFrame の返り値）。[左上, 右上, 右下, 左下] の { x, y, s }（四角の左上のかどと一辺）。外周の線とのあいだは 0.9mm 以上あく。 */
  function carvingFrameMarks(rect) {
    const pad = Math.min((rect.w - rect.box.w) / 2, (rect.h - rect.box.h) / 2), s = Math.max(1.6, Math.min(0.012 * Math.max(rect.w, rect.h), pad - 1.6)), g = 0.4;
    return [[g, g], [rect.w - g - s, g], [rect.w - g - s, rect.h - g - s], [g, rect.h - g - s]].map(([x, y]) => ({ x: rect.x + x, y: rect.y + y, s }));
  }
  /** 写真（RGBA・w×h）の中から、四すみの印を4つ探す。見つかれば [左上, 右上, 右下, 左下] の { x, y }（印のまん中・px）。確かでなければ null（今までどおりの置き方に任せる）。
   *  確かめ：ぬりつぶした四角に近い小さなかたまり／4つの大きさが近い／ほかの線は、すべて4つの内側にある／aspect（枠の絵の横÷縦）に近い。 */
  function carvingFindMarks(data, w, h, { aspect = null } = {}) {
    if (!data || !(w > 8 && h > 8) || data.length < w * h * 4) return null;
    const n = w * h, lum = new Uint8Array(n), hist = new Uint32Array(256);
    for (let i = 0, j = 0; i < n; i++, j += 4) { const a = data[j + 3] / 255, v = Math.round((0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) * a + 255 * (1 - a)); lum[i] = v; hist[v]++; }
    const cut = carvingPaperWhite(hist) * 0.5, seen = new Uint8Array(n), stack = new Int32Array(n), comps = [], big = Math.max(w, h);
    for (let s0 = 0; s0 < n; s0++) {
      if (seen[s0] || lum[s0] >= cut) continue;
      let top = 0, area = 0, sx = 0, sy = 0, x0 = w, x1 = -1, y0 = h, y1 = -1, ex = null; stack[top++] = s0; seen[s0] = 1;
      while (top) { const i = stack[--top], x = i % w, y = (i - x) / w; area++; sx += x; sy += y;
        if (x < x0) { x0 = x; ex = ex || {}; ex.l = [x, y]; } if (x > x1) { x1 = x; ex.r = [x, y]; } if (y < y0) { y0 = y; ex.t = [x, y]; } if (y > y1) { y1 = y; ex.b = [x, y]; }
        if (x > 0 && !seen[i - 1] && lum[i - 1] < cut) { seen[i - 1] = 1; stack[top++] = i - 1; } if (x < w - 1 && !seen[i + 1] && lum[i + 1] < cut) { seen[i + 1] = 1; stack[top++] = i + 1; }
        if (y > 0 && !seen[i - w] && lum[i - w] < cut) { seen[i - w] = 1; stack[top++] = i - w; } if (y < h - 1 && !seen[i + w] && lum[i + w] < cut) { seen[i + w] = 1; stack[top++] = i + w; } }
      if (area >= 6) comps.push({ area, x: sx / area + 0.5, y: sy / area + 0.5, bw: x1 - x0 + 1, bh: y1 - y0 + 1, edge: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1, ex: [ex.l, ex.r, ex.t, ex.b] });
      if (comps.length > 4000) return null;
    }
    const cands = comps.filter(c => !c.edge && Math.max(c.bw, c.bh) >= Math.max(4, 0.004 * big) && Math.max(c.bw, c.bh) <= 0.06 * big && c.bw / c.bh > 0.55 && c.bw / c.bh < 1.8 && c.area / (c.bw * c.bh) >= 0.62);
    if (cands.length < 4) return null;
    const pick = f => cands.reduce((a, c) => (f(c) > f(a) ? c : a)), q = [pick(c => -c.x - c.y), pick(c => c.x - c.y), pick(c => c.x + c.y), pick(c => c.y - c.x)];
    if (new Set(q).size < 4) return null;
    const areas = q.map(c => c.area); if (Math.max(...areas) > 3.2 * Math.min(...areas)) return null;
    const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), turns = q.map((_, i) => cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])); if (!turns.every(v => v > 0)) return null;   /* 左上→右上→右下→左下 の順に、同じ向きへ回る（y は下向き） */
    const qa = (cross(q[0], q[1], q[2]) + cross(q[0], q[2], q[3])) / 2; if (qa < 0.12 * n) return null;
    const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), ra = (len(q[0], q[1]) + len(q[3], q[2])) / (len(q[0], q[3]) + len(q[1], q[2])); if (aspect > 0 && Math.abs(Math.log(ra / aspect)) > 0.35) return null;
    const tol = Math.sqrt(Math.max(...areas)) * 1.2, edges = q.map((a, i) => { const b = q[(i + 1) % 4], l = len(a, b) || 1; return { a, nx: -(b.y - a.y) / l, ny: (b.x - a.x) / l }; });
    const inside = (x, y) => edges.every(e => (x - e.a.x) * e.nx + (y - e.a.y) * e.ny > -tol);
    for (const c of comps) if (!c.edge && !q.includes(c) && !c.ex.every(([x, y]) => inside(x, y))) return null;
    return q.map(c => V(c.x, c.y));
  }
  /** 4点の対応（src[i] → dst[i]）から、平面の写し（9個の数・最後は 1）を求める。求まらなければ null。点を写すのは carvingMapPoint。 */
  function carvingHomography(src, dst) {
    if (!Array.isArray(src) || !Array.isArray(dst) || src.length !== 4 || dst.length !== 4) return null;
    const A = []; for (let i = 0; i < 4; i++) { const { x, y } = src[i], { x: u, y: v } = dst[i]; if (![x, y, u, v].every(Number.isFinite)) return null; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); }
    for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-10) return null; [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) if (r !== c) { const k = A[r][c] / A[c][c]; if (k) for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j]; } }
    return [...A.map((row, i) => row[8] / row[i]), 1];
  }
  const carvingMapPoint = (H, x, y) => { const d = H[6] * x + H[7] * y + H[8]; return V((H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d); };
  /** 写真（RGBA・sw×sh）から、まっすぐに直した絵（RGBA・dw×dh）を作る。H＝直した絵の点（px）→ 写真の点（px）。写真の外は白。となりの点とのあいだは、なめらかに混ぜる。 */
  function carvingWarp(src, sw, sh, H, dw, dh) {
    const out = new Uint8ClampedArray(dw * dh * 4);
    for (let y = 0, o = 0; y < dh; y++) for (let x = 0; x < dw; x++, o += 4) {
      const d = H[6] * (x + 0.5) + H[7] * (y + 0.5) + H[8], fx = (H[0] * (x + 0.5) + H[1] * (y + 0.5) + H[2]) / d - 0.5, fy = (H[3] * (x + 0.5) + H[4] * (y + 0.5) + H[5]) / d - 0.5;
      if (!(fx >= 0 && fy >= 0 && fx <= sw - 1 && fy <= sh - 1)) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 255; continue; }
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1), ax = fx - x0, ay = fy - y0, i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = (src[i00 + c] * (1 - ax) + src[i10 + c] * ax) * (1 - ay) + (src[i01 + c] * (1 - ax) + src[i11 + c] * ax) * ay;
    }
    return out;
  }
  /** 持っている絵を、そのまま枠に置く（事業主 2026-12-09「そのまま貼り付けた方が早くないか？」「枠の周辺をうまくアレンジできればよい」「うまく枠にクロスしないように自動修正して」）。
   *  四角い絵を、縁取りの内側の形（外周から margin だけ内側）に入れる写し方を作る。絵は枠を横切らない：まん中はそのまま、形からはみ出す所（角・ふちの近く）だけ、まん中へ向かって寄せる。
   *  outline＝型紙の外周（mm）。aspect＝絵の線がある範囲の 横÷縦。
   *  戻り値 { box（内側の形を囲む四角・mm）, c（まん中）, hw, hh（置く絵の半分の幅・高さ mm）, fill（絵を四角いっぱいに伸ばした）, bend（いちばん寄せた量 mm）, toSrc(x, y) → { u, v }（絵の線がある範囲の中の位置 0〜1。絵が無い所は null） }。
   *  形のまん中が形の外にあるとき（コの字など）は null。 */
  const CARVE_FIT_RAYS = 1440, CARVE_FIT_POWER = 3, CARVE_FIT_STRETCH = 0.15, CARVE_FIT_MAX = 0.09, CARVE_FIT_EDGE = 0.008;   /* MAX＝まん中へ寄せる割合の上限。こえる形（四角から大きく離れた形）では、絵がつぶれないように、絵のほうを小さくして入れる */
  function carvingFitMap(outline, margin = 0, aspect = 1) {
    if (!Array.isArray(outline) || outline.length < 3 || !(margin >= 0) || !(aspect > 0) || !Number.isFinite(aspect)) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of outline) { if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const diag = Math.hypot(x1 - x0, y1 - y0); if (!(diag > 0)) return null;
    const inside = p => insidePoly(p, outline) && distToPoly(p, outline) >= margin, step = Math.max(0.25, diag / 400);
    const reach = (c, a) => { const ux = Math.cos(a), uy = Math.sin(a); let lo = 0, hi = 0; while (hi < diag) { hi = lo + step; if (!inside(V(c.x + ux * hi, c.y + uy * hi))) break; lo = hi; } for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (inside(V(c.x + ux * m, c.y + uy * m))) lo = m; else hi = m; } return lo; };   /* まん中から a の向きへ、内側の形のふちまでの長さ */
    const rays = c => { const R = new Float64Array(CARVE_FIT_RAYS); for (let i = 0; i < CARVE_FIT_RAYS; i++) R[i] = reach(c, i / CARVE_FIT_RAYS * TAU); return R; };
    const boxOf = (c, R) => { let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity; for (let i = 0; i < CARVE_FIT_RAYS; i++) { const a = i / CARVE_FIT_RAYS * TAU, x = c.x + Math.cos(a) * R[i], y = c.y + Math.sin(a) * R[i]; a0 = Math.min(a0, x); b0 = Math.min(b0, y); a1 = Math.max(a1, x); b1 = Math.max(b1, y); } return { x: a0, y: b0, w: a1 - a0, h: b1 - b0 }; };
    const c0 = V((x0 + x1) / 2, (y0 + y1) / 2); if (!inside(c0)) return null;
    let c = c0, R = rays(c), box = boxOf(c, R); if (!(box.w > 1 && box.h > 1)) return null;
    const bx1 = box.x + box.w, by1 = box.y + box.h, fill = Math.abs(Math.log(aspect / (box.w / box.h))) < CARVE_FIT_STRETCH, asp = fill ? box.w / box.h : aspect;   /* 縦横の割合が近ければ、四角いっぱいに伸ばす。大きく違えば、絵の割合はそのまま */
    const rs1 = a => Math.min(1 / Math.max(1e-9, Math.abs(Math.cos(a))), 1 / asp / Math.max(1e-9, Math.abs(Math.sin(a))));   /* 半分の幅が 1 の絵の、ふちまでの長さ */
    /* q を まん中にしたとき、置ける絵の半分の幅：囲む四角から出ない・形から出る分は MAX の割合まで（その分は、まん中へ寄せる） */
    const room = (q, Rq, n) => { let hw = Math.min(q.x - box.x, bx1 - q.x, (q.y - box.y) * asp, (by1 - q.y) * asp); for (let i = 0; i < n; i++) hw = Math.min(hw, (1 + CARVE_FIT_MAX) * Rq[i] / rs1(i / n * TAU)); return hw; };
    let hw = room(c, R, CARVE_FIT_RAYS); const full = Math.min(box.w / 2, box.h / 2 * asp);
    if (hw < 0.97 * full) {   /* 四角から離れた形：絵がいちばん大きく入る まん中を、粗い升目で探す */
      const res = Math.max(0.4, diag / 320), gw = Math.ceil((x1 - x0) / res) + 1, gh = Math.ceil((y1 - y0) / res) + 1, mask = new Uint8Array(gw * gh);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) mask[j * gw + i] = inside(V(x0 + i * res, y0 + j * res)) ? 1 : 0;
      const on = (x, y) => { const i = Math.round((x - x0) / res), j = Math.round((y - y0) / res); return i >= 0 && j >= 0 && i < gw && j < gh && mask[j * gw + i] === 1; }, NR = 120;
      let best = hw, bc = null;
      for (let j = 1; j < 12; j++) for (let i = 1; i < 12; i++) {
        const q = V(box.x + box.w * i / 12, box.y + box.h * j / 12); if (!on(q.x, q.y)) continue;
        const Rq = new Float64Array(NR); for (let k = 0; k < NR; k++) { const ux = Math.cos(k / NR * TAU), uy = Math.sin(k / NR * TAU); let r = 0; while (r < diag && on(q.x + ux * (r + res), q.y + uy * (r + res))) r += res; Rq[k] = r; }
        const h = room(q, Rq, NR); if (h > best * 1.03) { best = h; bc = q; }
      }
      if (bc && inside(bc)) { const R2 = rays(bc), h2 = room(bc, R2, CARVE_FIT_RAYS); if (h2 > hw) { c = bc; R = R2; hw = h2; } }
    }
    const hh = hw / asp, Rs = a => hw * rs1(a);
    for (let i = 0; i < CARVE_FIT_RAYS; i++) R[i] *= 1 - CARVE_FIT_EDGE;   /* 絵のふち（外わくの線）は、形のふちのほんの少し内側へ：線が、ふちで半分に切れないように */
    /* 向きごとの「寄せる長さ」。絵の角の向きでは とがった山になるので、そのまま使うと、角へ向かう線の上で絵が折れる。中のほうは、なだらかにした山（前後 約15°のならし）を使い、ふちのすぐ近くだけ、もとの山に合わせる */
    const over = new Float64Array(CARVE_FIT_RAYS), soft = new Float64Array(CARVE_FIT_RAYS), SG = Math.round(CARVE_FIT_RAYS / 72), ker = []; let bend = 0, ks = 0;
    for (let i = 0; i < CARVE_FIT_RAYS; i++) { over[i] = Math.max(0, Rs(i / CARVE_FIT_RAYS * TAU) - R[i]); bend = Math.max(bend, over[i]); }
    for (let k = -3 * SG; k <= 3 * SG; k++) { const g = Math.exp(-k * k / (2 * SG * SG)); ker.push(g); ks += g; }
    for (let i = 0; i < CARVE_FIT_RAYS; i++) { let a = 0; for (let k = -3 * SG; k <= 3 * SG; k++) a += ker[k + 3 * SG] * over[(i + k + CARVE_FIT_RAYS) % CARVE_FIT_RAYS]; soft[i] = a / ks; }
    let dmax = 1e-9, rmin = Infinity; for (let i = 0; i < CARVE_FIT_RAYS; i++) { dmax = Math.max(dmax, Math.abs(over[i] - soft[i])); rmin = Math.min(rmin, R[i]); }
    const rim = Math.max(4, Math.min(24, 0.6 * rmin / dmax));   /* もとの山に合わせる帯のせまさ（大きいほど、ふちのすぐ近くだけ）。絵が折り重ならない範囲で決める */
    const toSrc = (x, y) => {
      const dx = x - c.x, dy = y - c.y, r = Math.hypot(dx, dy); if (r < 1e-9) return { u: 0.5, v: 0.5 };
      let a = Math.atan2(dy, dx); if (a < 0) a += TAU; const f = a / TAU * CARVE_FIT_RAYS, i0 = Math.floor(f) % CARVE_FIT_RAYS, i1 = (i0 + 1) % CARVE_FIT_RAYS, Rt = R[i0] + (R[i1] - R[i0]) * (f - Math.floor(f));
      if (!(r <= Rt)) return null;
      const g = f - Math.floor(f), t = r / Rt, ov = over[i0] + (over[i1] - over[i0]) * g, os = soft[i0] + (soft[i1] - soft[i0]) * g, q = r + (os + (ov - os) * t ** rim) * t ** CARVE_FIT_POWER; if (q > Rs(a) + 1e-6) return null;   /* 形のふち → 絵のふち。まん中は動かさない */
      return { u: Math.min(1, Math.max(0, 0.5 + dx / r * q / (2 * hw))), v: Math.min(1, Math.max(0, 0.5 + dy / r * q / (2 * hh))) };
    };
    return { box, c, hw, hh, fill, small: hw < 0.97 * full, bend: Math.max(0, bend), toSrc };
  }
  /** 絵（src＝RGBA・sw×sh。その中の線がある範囲 ink＝{ x0, y0, x1, y1 } px）を、carvingFitMap の写し方で、内側の形を囲む四角（dw×dh px）の絵にする。絵が無い所は白。戻り値 RGBA。 */
  function carvingFitWarp(src, sw, sh, ink, fit, dw, dh) {
    const out = new Uint8ClampedArray(dw * dh * 4).fill(255), iw = ink.x1 - ink.x0, ih = ink.y1 - ink.y0, kx = fit.box.w / dw, ky = fit.box.h / dh;
    for (let y = 0, o = 0; y < dh; y++) for (let x = 0; x < dw; x++, o += 4) {
      const s = fit.toSrc(fit.box.x + (x + 0.5) * kx, fit.box.y + (y + 0.5) * ky); if (!s) continue;
      const fx = Math.min(sw - 1, Math.max(0, ink.x0 + s.u * iw - 0.5)), fy = Math.min(sh - 1, Math.max(0, ink.y0 + s.v * ih - 0.5));
      const xa = Math.floor(fx), ya = Math.floor(fy), xb = Math.min(sw - 1, xa + 1), yb = Math.min(sh - 1, ya + 1), ax = fx - xa, ay = fy - ya, i00 = (ya * sw + xa) * 4, i10 = (ya * sw + xb) * 4, i01 = (yb * sw + xa) * 4, i11 = (yb * sw + xb) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = (src[i00 + k] * (1 - ax) + src[i10 + k] * ax) * (1 - ay) + (src[i01 + k] * (1 - ax) + src[i11 + k] * ax) * ay;
    }
    return out;
  }
  /* ── 絵を、線（曲線）に変える（事業主 2026-12-09「生成した画像をSVGとして変換して、曲線を手動で修正できるようにして」） ──
     線の絵（mask：線のある画素＝1）を、線のまん中を通る折れ線の列にする。
     細らせて1画素の線にする（Zhang–Suen）→ 階段の角を落とす → 端と分かれ目のあいだを「道」に分ける → 短いひげを捨てる
     → 分かれ目で、まっすぐ続く道どうしをつなぐ（1本の長い線にする）→ 点を間引く。座標は画素（画素のまん中＝+0.5）。 */
  const CARVE_TRACE_MAX = 4000;
  function carvingTrace(mask, w, h, o = {}) {
    const tol = o.tol > 0 ? o.tol : 1, spur = o.spur >= 0 ? o.spur : 6, minLen = o.minLen >= 0 ? o.minLen : 8, drop = o.drop > minLen ? o.drop : 0, n = w * h;
    if (!(w >= 3 && h >= 3) || !mask || mask.length < n) return [];
    const b = new Uint8Array(n); let ink = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (mask[i]) { b[i] = 1; ink.push(i); } }
    const N = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1], p = new Uint8Array(8);   /* 上から時計回りの、となりの8画素 */
    for (let pass = 0, changed = true; changed && pass < 400; pass++) {   /* 1) 細らせる */
      changed = false;
      for (let step = 0; step < 2; step++) {
        const del = [];
        for (const i of ink) {
          let B = 0, A = 0; for (let k = 0; k < 8; k++) { p[k] = b[i + N[k]]; B += p[k]; } for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) A++;
          if (B < 2 || B > 6 || A !== 1) continue;
          if (step === 0 ? (!(p[0] && p[2] && p[4]) && !(p[2] && p[4] && p[6])) : (!(p[0] && p[2] && p[6]) && !(p[0] && p[4] && p[6]))) del.push(i);
        }
        if (del.length) { changed = true; for (const i of del) b[i] = 0; ink = ink.filter(i => b[i]); }
      }
    }
    for (const i of ink) {   /* 2) 階段の角を落とす（上と右があり、下・左・左下が無い、など。つながりは変わらない） */
      const u = b[i + N[0]], ur = b[i + N[1]], r = b[i + N[2]], dr = b[i + N[3]], d = b[i + N[4]], dl = b[i + N[5]], l = b[i + N[6]], ul = b[i + N[7]];
      if ((u && r && !d && !l && !dl) || (r && d && !l && !u && !ul) || (d && l && !u && !r && !ur) || (l && u && !r && !d && !dr)) b[i] = 0;
    }
    ink = ink.filter(i => b[i]);
    const kind = new Uint8Array(n), node = new Int32Array(n).fill(-1), nodes = [], P = i => ({ x: i % w + 0.5, y: Math.floor(i / w) + 0.5 });   /* kind：1＝端・2＝道の途中・3＝分かれ目 */
    for (const i of ink) { let c = 0; for (const d of N) c += b[i + d]; kind[i] = c === 0 ? 0 : c === 1 ? 1 : c === 2 ? 2 : 3; }
    for (const i of ink) {   /* 3) 分かれ目の画素のかたまりを、1つの点（重心）にまとめる。端は、その画素が点 */
      if (kind[i] === 1) { node[i] = nodes.length; nodes.push({ ...P(i), end: true, ends: [] }); continue; }
      if (kind[i] !== 3 || node[i] >= 0) continue;
      const id = nodes.length, st = [i]; let sx = 0, sy = 0, c = 0; node[i] = id;
      while (st.length) { const j = st.pop(), q = P(j); sx += q.x; sy += q.y; c++; for (const d of N) { const m = j + d; if (kind[m] === 3 && node[m] < 0) { node[m] = id; st.push(m); } } }
      nodes.push({ x: sx / c, y: sy / c, end: false, ends: [] });
    }
    const seen = new Uint8Array(n), edges = [], len = ps => { let s = 0; for (let i = 1; i < ps.length; i++) s += Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y); return s; };
    const add = (a, z, px) => { const pts = px.map(P); pts[0] = { x: nodes[a].x, y: nodes[a].y }; pts[pts.length - 1] = { x: nodes[z].x, y: nodes[z].y }; const e = edges.length; edges.push({ a, z, pts, live: true }); nodes[a].ends.push([e, 0]); nodes[z].ends.push([e, 1]); };
    for (const i of ink) {   /* 4) 点から点までの道をたどる */
      if (kind[i] !== 1 && kind[i] !== 3) continue;
      for (const d of N) {
        const q = i + d; if (!b[q]) continue;
        if (kind[q] !== 2) { if (node[q] !== node[i] && i < q) add(node[i], node[q], [i, q]); continue; }
        if (seen[q]) continue;
        const px = [i, q]; let prev = i, cur = q, guard = 0; seen[q] = 1;
        while (kind[cur] === 2 && guard++ < n) { let nx = -1; for (const e of N) { const m = cur + e; if (b[m] && m !== prev) { nx = m; break; } } if (nx < 0) break; prev = cur; cur = nx; px.push(cur); if (kind[cur] === 2) { if (seen[cur]) break; seen[cur] = 1; } }
        if (node[cur] >= 0) add(node[i], node[cur], px);
      }
    }
    const out = [];
    for (const i of ink) {   /* 端も分かれ目も無い輪 */
      if (kind[i] !== 2 || seen[i]) continue;
      const px = [i]; let prev = -1, cur = i, guard = 0; seen[i] = 1;
      while (guard++ < n) { let nx = -1; for (const e of N) { const m = cur + e; if (b[m] && m !== prev && (m === i ? px.length > 2 : !seen[m])) { nx = m; break; } } if (nx < 0 || nx === i) break; prev = cur; cur = nx; seen[cur] = 1; px.push(cur); }
      if (px.length >= 6) out.push({ pts: px.map(P), closed: true });
    }
    /* 5) 短いひげ（端から分かれ目までの短い道）と、ごみ（端から端までの短い道）を捨てる */
    for (const e of edges) { const ea = nodes[e.a].end, ez = nodes[e.z].end, l = len(e.pts); if ((ea !== ez && l < spur) || (ea && ez && l < minLen) || (e.a === e.z && l < minLen)) e.live = false; }
    /* 5') 分かれ目どうしを結ぶ短い道（太い線が浅い角度で交わる所にできる）は、捨てるだけだと、そこが切れ目になる。道を消して、両はしの分かれ目を1つにまとめる */
    const par = nodes.map((_, i) => i), root = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    for (const e of edges) if (e.live && e.a !== e.z && !nodes[e.a].end && !nodes[e.z].end && len(e.pts) < minLen) { e.live = false; const ra = root(e.a), rz = root(e.z); if (ra !== rz) par[rz] = ra; }
    const sum = nodes.map(nd => [nd.x, nd.y, 1]); nodes.forEach((nd, i) => { const r = root(i); if (r !== i) { sum[r][0] += nd.x; sum[r][1] += nd.y; sum[r][2]++; nodes[r].ends.push(...nd.ends); nd.ends = []; } });
    nodes.forEach((nd, i) => { if (sum[i][2] < 2) return; nd.x = sum[i][0] / sum[i][2]; nd.y = sum[i][1] / sum[i][2]; for (const [e, end] of nd.ends) { const ps = edges[e].pts; ps[end ? ps.length - 1 : 0] = { x: nd.x, y: nd.y }; } });
    /* 6) 分かれ目で、道をつなぐ：道が2本だけならその2本。3本より多ければ、いちばんまっすぐに続く組（なす角 150°より大きい）から */
    const link = edges.map(() => [null, null]), dirOf = (e, end) => { const ps = edges[e].pts, a = end ? ps[ps.length - 1] : ps[0]; let q = a; for (let k = 1; k < ps.length; k++) { q = end ? ps[ps.length - 1 - k] : ps[k]; if (Math.hypot(q.x - a.x, q.y - a.y) >= 8) break; } const l = Math.hypot(q.x - a.x, q.y - a.y) || 1; return { x: (q.x - a.x) / l, y: (q.y - a.y) / l }; };
    for (const nd of nodes) {
      const es = nd.ends.filter(([e]) => edges[e].live); if (nd.end || es.length < 2) continue;
      const pairs = []; for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) { const u = dirOf(...es[i]), v = dirOf(...es[j]); pairs.push([u.x * v.x + u.y * v.y, i, j]); }
      pairs.sort((u, v) => u[0] - v[0]); const taken = new Set();
      for (const [dot, i, j] of pairs) { if (taken.has(i) || taken.has(j) || (es.length > 2 && dot > -0.866)) continue; taken.add(i); taken.add(j); link[es[i][0]][es[i][1]] = es[j]; link[es[j][0]][es[j][1]] = es[i]; }
    }
    const used = new Uint8Array(edges.length), run = (e0, end0) => {
      const pts = []; let closed = false, e = e0, end = end0;
      for (let guard = 0; guard <= edges.length; guard++) { used[e] = 1; const seg = end ? edges[e].pts.slice().reverse() : edges[e].pts; for (let k = pts.length ? 1 : 0; k < seg.length; k++) pts.push(seg[k]); const nx = link[e][1 - end]; if (!nx) break; if (used[nx[0]]) { closed = nx[0] === e0 && nx[1] === end0; break; } e = nx[0]; end = nx[1]; }
      if (closed && pts.length > 3) pts.pop(); return { pts, closed };
    };
    edges.forEach((e, i) => { if (e.live && !used[i]) for (const end of [0, 1]) if (!used[i] && !link[i][end]) out.push(run(i, end)); });
    edges.forEach((e, i) => { if (e.live && !used[i]) out.push(run(i, 0)); });
    /* 7) 点を間引く。短すぎる線は捨てる。長い線から CARVE_TRACE_MAX 本まで */
    const res = [], keep = new Set(); for (const nd of nodes) if (!nd.end && nd.ends.filter(([e]) => edges[e].live).length >= 3) keep.add(nd.x + ',' + nd.y);   /* 分かれ目の点は、間引かない（枝の端が、通る線から離れないように） */
    const simp = ps => { const r = []; let from = 0; for (let k = 1; k < ps.length; k++) if (k === ps.length - 1 || keep.has(ps[k].x + ',' + ps[k].y)) { const part = carvingSimplify(ps.slice(from, k + 1), tol); for (let q = r.length ? 1 : 0; q < part.length; q++) r.push(part[q]); from = k; } return r; };
    /* drop（事業主 2026-12-09「線をもう少し間引く」）：これより短い線のうち、端がどこにもつながっていない線（葉の筋・飾りの短い線）と、小さな輪を捨てる。両はしが分かれ目につながる線は、花や葉の形を閉じているので、短くても残す */
    const free = new Set(); if (drop) for (const nd of nodes) if (nd.end) free.add(nd.x + ',' + nd.y);
    for (const c of out) {
      const l = len(c.pts) + (c.closed ? Math.hypot(c.pts[0].x - c.pts[c.pts.length - 1].x, c.pts[0].y - c.pts[c.pts.length - 1].y) : 0); if (l < minLen) continue;
      if (drop && l < drop && (c.closed || free.has(c.pts[0].x + ',' + c.pts[0].y) || free.has(c.pts[c.pts.length - 1].x + ',' + c.pts[c.pts.length - 1].y))) continue;
      const pts = c.closed ? simp([...c.pts, c.pts[0]]).slice(0, -1) : simp(c.pts);
      if (pts.length < (c.closed ? 3 : 2)) continue;
      res.push({ points: pts.map(q => ({ x: q.x, y: q.y })), closed: c.closed, len: l });
    }
    res.sort((u, v) => v.len - u.len); return res.slice(0, CARVE_TRACE_MAX).map(({ points, closed }) => ({ points, closed }));
  }
  /** 折れ線の点を、曲線の節点（x・y と、入る側・出る側のハンドル）にする。曲がりが cornerDeg より急な点は「角」（ハンドルなし）。
   *  ほかの点は「なめらか」：ハンドルは両どなりを結ぶ向きで、長さはとなりまでの 1/3（行きすぎない）。点が2つ未満なら null。 */
  function carvingTraceNodes(points, closed = false, cornerDeg = 55) {
    const pts = (points || []).filter((q, i, a) => !i || Math.hypot(q.x - a[i - 1].x, q.y - a[i - 1].y) > 1e-9), m = pts.length; if (m < 2) return null;
    const cosC = Math.cos(cornerDeg * Math.PI / 180), loop = closed && m >= 3;
    return pts.map((q, i) => {
      const prev = loop ? pts[(i - 1 + m) % m] : pts[i - 1], next = loop ? pts[(i + 1) % m] : pts[i + 1];
      const nd = (ix, iy, ox, oy, smooth) => ({ x: q.x, y: q.y, inX: ix, inY: iy, outX: ox, outY: oy, smooth });
      if (!prev) return nd(q.x, q.y, q.x + (next.x - q.x) / 3, q.y + (next.y - q.y) / 3, true);
      if (!next) return nd(q.x + (prev.x - q.x) / 3, q.y + (prev.y - q.y) / 3, q.x, q.y, true);
      const ax = q.x - prev.x, ay = q.y - prev.y, cx = next.x - q.x, cy = next.y - q.y, la = Math.hypot(ax, ay), lc = Math.hypot(cx, cy);
      if ((ax * cx + ay * cy) / (la * lc) < cosC) return nd(q.x, q.y, q.x, q.y, false);
      const tx = next.x - prev.x, ty = next.y - prev.y, tl = Math.hypot(tx, ty) || 1, ux = tx / tl, uy = ty / tl;
      return nd(q.x - ux * la / 3, q.y - uy * la / 3, q.x + ux * lc / 3, q.y + uy * lc / 3, true);
    });
  }
  /** 線の切れ目を、つなぐ先を探す。lines：[{ pts:[{x,y}], closed }]（曲線は、細かい折れ線にして渡す）。pick：端をのばしてよい線の番号の Set（null＝全部）。
   *  開いた線の端から、線の向きにまっすぐ maxGap まで進んで、ほかの線（同じ線のはなれた所も）に当たれば、そこまでのばす。当たらなくても、前のほう（60°まで）の maxGap 以内に別の端があれば、その端へつなぐ。
   *  もう触れている端（touch 以内）は、そのまま。端と端が向き合う所は、近いほうの1つだけ。戻り値 [{ line, end（0＝はじめ・1＝終わり）, to:{x,y}, toLine, gap }]（gap の短い順）。 */
  function carvingJoinGaps(lines, maxGap = 1.5, pick = null, touch = 0.03) {
    const L = (lines || []).map(l => { const pts = l && l.closed && l.pts.length > 2 ? [...l.pts, l.pts[0]] : ((l && l.pts) || []), cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y)); return { pts, cum, closed: !!(l && l.closed) }; });
    if (!(maxGap > 0)) return [];
    const found = [], back = Math.max(0.6, maxGap * 0.5), own = Math.max(2, maxGap * 3), endOf = (j, f) => (f ? L[j].pts[L[j].pts.length - 1] : L[j].pts[0]);
    for (let i = 0; i < L.length; i++) {
      const A = L[i], m = A.pts.length; if (A.closed || m < 2 || (pick && !pick.has(i))) continue;
      const total = A.cum[m - 1];
      for (const end of [0, 1]) {
        const p = endOf(i, end), fromEnd = k => (end ? total - A.cum[k] : A.cum[k]);
        let q = p; for (let k = 1; k < m; k++) { q = A.pts[end ? m - 1 - k : k]; if (fromEnd(end ? m - 1 - k : k) >= back) break; }   /* 向き：端から少し内側の点 → 端 */
        const dl = Math.hypot(p.x - q.x, p.y - q.y); if (!(dl > 1e-9)) continue; const ux = (p.x - q.x) / dl, uy = (p.y - q.y) / dl;
        let near = Infinity, hit = null, cap = null;
        for (let j = 0; j < L.length; j++) {
          const o = L[j].pts;
          for (let k = 1; k < o.length; k++) {
            if (j === i && Math.min(fromEnd(k - 1), fromEnd(k)) < own) continue;   /* 自分の線の、端のすぐ近くは見ない */
            const a = o[k - 1], b = o[k], ex = b.x - a.x, ey = b.y - a.y, l2 = ex * ex + ey * ey, s0 = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0;
            near = Math.min(near, Math.hypot(p.x - a.x - s0 * ex, p.y - a.y - s0 * ey));
            const cross = ux * ey - uy * ex; if (Math.abs(cross) < 1e-12) continue;
            const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / cross, s = ((a.x - p.x) * uy - (a.y - p.y) * ux) / cross;
            if (t >= -1e-9 && t <= maxGap && s >= -1e-9 && s <= 1 + 1e-9 && (!hit || t < hit.gap)) hit = { gap: Math.max(0, t), to: { x: p.x + ux * t, y: p.y + uy * t }, toLine: j };
          }
          if (L[j].closed || o.length < 2) continue;
          for (const f of [0, 1]) {   /* 前のほうにある、別の端 */
            if (j === i && (f === end || total < own)) continue;
            const c = endOf(j, f), d = Math.hypot(c.x - p.x, c.y - p.y); if (d > maxGap || d < 1e-9 || ((c.x - p.x) * ux + (c.y - p.y) * uy) / d < 0.5) continue;
            if (!cap || d < cap.gap) cap = { gap: d, to: { x: c.x, y: c.y }, toLine: j };
          }
        }
        if (near <= touch) continue;
        const r = hit || cap; if (r) found.push({ line: i, end, ...r });
      }
    }
    found.sort((u, v) => u.gap - v.gap || u.line - v.line || u.end - v.end);
    const out = [];
    for (const x of found) { const e = endOf(x.line, x.end); if (out.some(y => y.line === x.toLine && y.toLine === x.line && Math.hypot(y.to.x - e.x, y.to.y - e.y) <= maxGap)) continue; out.push(x); }   /* 向き合う端は、片方だけ */
    return out;
  }
  return { carvingJoinGaps, carvingTrace, carvingTraceNodes, CARVE_TRACE_MAX, carvingFitMap, carvingFitWarp, carvingParts, CARVE_PART_KINDS, CARVE_PARTS_MAX, carvingFrameMarks, carvingFindMarks, carvingHomography, carvingMapPoint, carvingWarp, carvingSimplify, carvingField, carvingInset, carvingCircles, carvingAutoDia, carvingExtraCircles, carvingChain, CARVE_DEFAULTS, CARVE_MAX_CIRCLES, carvingPlan, CARVE_MAX_SPAN, carvingAiFrame, carvingInnerOutline, carvingInkAlpha, carvingInkBox, carvingPaperWhite, carvingLeaf: leafShape, carvingScroll: scrollShape, carvingFlower: (c, R, type, seed = 7) => flower(c, R, 0, rng(seed), type), CARVE_FLOWER_TYPES: Object.freeze(FLOWER_TYPES.slice()) };
})();
export const carvingJoinGaps = CARVING.carvingJoinGaps, carvingTrace = CARVING.carvingTrace, carvingTraceNodes = CARVING.carvingTraceNodes, CARVE_TRACE_MAX = CARVING.CARVE_TRACE_MAX, carvingFitMap = CARVING.carvingFitMap, carvingFitWarp = CARVING.carvingFitWarp, carvingSimplify = CARVING.carvingSimplify, carvingField = CARVING.carvingField, carvingInset = CARVING.carvingInset, carvingCircles = CARVING.carvingCircles, carvingAutoDia = CARVING.carvingAutoDia, carvingExtraCircles = CARVING.carvingExtraCircles, carvingChain = CARVING.carvingChain, CARVE_DEFAULTS = CARVING.CARVE_DEFAULTS, CARVE_MAX_CIRCLES = CARVING.CARVE_MAX_CIRCLES, carvingPlan = CARVING.carvingPlan, CARVE_MAX_SPAN = CARVING.CARVE_MAX_SPAN, carvingLeaf = CARVING.carvingLeaf, carvingScroll = CARVING.carvingScroll, carvingFlower = CARVING.carvingFlower, CARVE_FLOWER_TYPES = CARVING.CARVE_FLOWER_TYPES, carvingAiFrame = CARVING.carvingAiFrame, carvingInnerOutline = CARVING.carvingInnerOutline,carvingInkAlpha = CARVING.carvingInkAlpha, carvingInkBox = CARVING.carvingInkBox, carvingPaperWhite = CARVING.carvingPaperWhite, carvingParts = CARVING.carvingParts, CARVE_PART_KINDS = CARVING.CARVE_PART_KINDS, CARVE_PARTS_MAX = CARVING.CARVE_PARTS_MAX, carvingFrameMarks = CARVING.carvingFrameMarks, carvingFindMarks = CARVING.carvingFindMarks, carvingHomography = CARVING.carvingHomography, carvingMapPoint = CARVING.carvingMapPoint, carvingWarp = CARVING.carvingWarp;
