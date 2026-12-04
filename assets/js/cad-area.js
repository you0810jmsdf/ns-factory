/**
 * cad-area.js — N's CAD の保存ファイル（JSON・単位 mm）から、革の部品の面積を出す（2026-11-29）。
 * 利用ページ: material-shelf.html（材料の棚）。node からも読める（tests 用）。
 *
 * 考え方:
 *  1. 図形（線・円弧・曲線・折れ線・円・まとめた曲線）を点の列に直す。文字・寸法・折り線は使わない。
 *     層のうち guide（補助線）と marks（印）と、非表示の層は使わない。
 *  2. 端どうしが TOL（0.5mm）以内の線をつなぎ、つながった線の集まりごとに「いちばん外側の輪郭」を面でたどって求める。
 *     途中で枝分かれしていても、外側の輪郭の面積＝その部品の面積になる。
 *  3. 輪郭の内側にある形（窓・穴・飾り・縫い穴）は、革の使用量を減らさないので「内側」として分け、合計に入れない。
 *  4. 1ds = 10cm × 10cm = 10,000mm²。
 * 出せないもの: 端が 0.5mm より離れていて閉じていない輪郭、線の途中に別の線が突き当たっているだけの輪郭（T字）。
 *               それらは open（閉じていない線の本数）として返す。
 */
(function (root) {
  'use strict';
  var TOL = 0.5;          // 端どうしをつなぐ許容（mm）
  var MIN_AREA = 100;     // これより小さい形（1cm² 未満）は部品に数えない（縫い穴・小さい印）
  var DS_MM2 = 10000;
  var SKIP_LAYERS = { guide: 1, marks: 1, section: 1 };   // section＝断面図（革の量に入らない）

  function P(x, y) { return { x: Number(x), y: Number(y) }; }
  function bez(s) {
    var out = [];
    for (var k = 0; k <= 16; k++) {
      var t = k / 16, u = 1 - t;
      out.push(P(u * u * u * s.x1 + 3 * u * u * t * s.c1x + 3 * u * t * t * s.c2x + t * t * t * s.x2,
        u * u * u * s.y1 + 3 * u * u * t * s.c1y + 3 * u * t * t * s.c2y + t * t * t * s.y2));
    }
    return out;
  }
  function norm360(a) { return ((a % 360) + 360) % 360; }

  /** 図形1つを点の列にする。使わない種類は null。 */
  function flatten(s) {
    var i, pts;
    switch (s.type) {
      case 'line': return { pts: [P(s.x1, s.y1), P(s.x2, s.y2)], closed: false };
      case 'bezier': return { pts: bez(s), closed: false };
      case 'circle':
        pts = []; for (i = 0; i < 72; i++) pts.push(P(Number(s.cx) + s.r * Math.cos(i * Math.PI / 36), Number(s.cy) + s.r * Math.sin(i * Math.PI / 36)));
        return { pts: pts, closed: true };
      case 'arc': {
        var sweep = Math.abs(s.endDeg - s.startDeg) >= 360 ? 360 : norm360(s.endDeg - s.startDeg);
        if (sweep >= 360) return flatten({ type: 'circle', cx: s.cx, cy: s.cy, r: s.r });
        var n = Math.max(2, Math.ceil(sweep / 5)); pts = [];
        for (i = 0; i <= n; i++) { var a = (Number(s.startDeg) + sweep * i / n) * Math.PI / 180; pts.push(P(Number(s.cx) + s.r * Math.cos(a), Number(s.cy) + s.r * Math.sin(a))); }
        return { pts: pts, closed: false };
      }
      case 'polyline':
        pts = (s.points || []).map(function (q) { return P(q.x, q.y); });
        return pts.length >= 2 ? { pts: pts, closed: !!s.closed && pts.length >= 3 } : null;
      case 'path': {
        var nd = s.nodes || []; if (nd.length < 2) return null;
        var count = s.closed ? nd.length : nd.length - 1; pts = [];
        for (i = 0; i < count; i++) {
          var A = nd[i], B = nd[(i + 1) % nd.length];
          var seg = bez({ x1: A.x, y1: A.y, c1x: A.outX == null ? A.x : A.outX, c1y: A.outY == null ? A.y : A.outY, c2x: B.inX == null ? B.x : B.inX, c2y: B.inY == null ? B.y : B.inY, x2: B.x, y2: B.y });
          pts = pts.concat(i ? seg.slice(1) : seg);
        }
        if (s.closed) pts.pop();
        return { pts: pts, closed: !!s.closed };
      }
      default: return null;
    }
  }

  function signedArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) { var p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; }
    return a / 2;
  }
  function bboxOf(pts) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    pts.forEach(function (p) { if (p.x < b.minX) b.minX = p.x; if (p.x > b.maxX) b.maxX = p.x; if (p.y < b.minY) b.minY = p.y; if (p.y > b.maxY) b.maxY = p.y; });
    return b;
  }
  function inside(pt, pts) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i], b = pts[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  /** 輪郭の内側に確実にある点を1つ返す（いちばん長い辺の中点から、内向きに少し入った所）。 */
  function innerPoint(pts) {
    var sign = signedArea(pts) >= 0 ? 1 : -1, best = 0, bi = 0, i;
    for (i = 0; i < pts.length; i++) { var p = pts[i], q = pts[(i + 1) % pts.length], d = Math.hypot(q.x - p.x, q.y - p.y); if (d > best) { best = d; bi = i; } }
    var a = pts[bi], b = pts[(bi + 1) % pts.length], len = best || 1;
    var nx = -(b.y - a.y) / len * sign, ny = (b.x - a.x) / len * sign, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    var steps = [0.2, 0.05, 1];
    for (i = 0; i < steps.length; i++) { var t = { x: mx + nx * steps[i], y: my + ny * steps[i] }; if (inside(t, pts)) return t; }
    return { x: mx + nx * 0.05, y: my + ny * 0.05 };
  }

  /** 図面（N's CAD の保存 JSON）を調べて、部品の一覧を返す。 */
  function analyze(doc, opt) {
    opt = opt || {};
    var tol = opt.tol || TOL, minArea = opt.minArea == null ? MIN_AREA : opt.minArea;
    if (!doc || !Array.isArray(doc.shapes)) throw new Error("N's CAD の保存ファイルではありません（shapes がありません）");
    if (doc.unit && doc.unit !== 'mm') throw new Error('単位が mm ではありません: ' + doc.unit);
    var hidden = {}; (doc.layers || []).forEach(function (l) { if (l && (l.visible === false || String(l.name || '').indexOf('断面図') >= 0)) hidden[l.id] = 1; });   // 非表示の層と、名前に「断面図」を含む層は数えない
    var loops = [], pieces = [], skipped = {}, usedShapes = 0, solid = [];   // solid＝数える層の実線（破線でない線）。根拠の図に描く用で、面積には使わない
    doc.shapes.forEach(function (s) {
      if (!s || SKIP_LAYERS[s.layer] || hidden[s.layer]) { skipped['層:' + (s && s.layer)] = (skipped['層:' + (s && s.layer)] || 0) + 1; return; }
      var f = flatten(s);
      if (!f || f.pts.some(function (p) { return !isFinite(p.x) || !isFinite(p.y); })) { skipped[s.type] = (skipped[s.type] || 0) + 1; return; }
      usedShapes++;
      if (!s.lineStyle || s.lineStyle === 'solid') solid.push({ pts: f.pts, closed: !!f.closed });
      if (f.closed) loops.push({ pts: f.pts, layers: [s.layer], layer: s.layer }); else pieces.push({ pts: f.pts, layer: s.layer });
    });

    // ── 線を「重なりのない網」にする：すべての線を短い直線に分け、交差点と、別の線の端が乗っている所で切る。
    //    こうしておくと、どの線も節でしか出会わないので、面を正しくたどれる（T字・交差・二重線があっても外側の輪郭が取れる）。
    (function planarize() {
      var segs = [];
      pieces.forEach(function (pc) {
        for (var i = 0; i < pc.pts.length - 1; i++) {
          var a = pc.pts[i], b = pc.pts[i + 1];
          if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) segs.push({ a: a, b: b, layer: pc.layer, cuts: [] });
        }
      });
      var C = 10, cells = {};
      segs.forEach(function (sg, i) {
        sg.x0 = Math.min(sg.a.x, sg.b.x) - tol; sg.x1 = Math.max(sg.a.x, sg.b.x) + tol; sg.y0 = Math.min(sg.a.y, sg.b.y) - tol; sg.y1 = Math.max(sg.a.y, sg.b.y) + tol;
        for (var gx = Math.floor(sg.x0 / C); gx <= Math.floor(sg.x1 / C); gx++) for (var gy = Math.floor(sg.y0 / C); gy <= Math.floor(sg.y1 / C); gy++) {
          var k = gx + ',' + gy; (cells[k] = cells[k] || []).push(i);
        }
      });
      function touch(sg, e) {           // 点 e が線 sg の途中（端のそば以外）に乗っていれば、そこで切る
        var dx = sg.b.x - sg.a.x, dy = sg.b.y - sg.a.y, L2 = dx * dx + dy * dy, t = ((e.x - sg.a.x) * dx + (e.y - sg.a.y) * dy) / L2;
        if (t <= 0 || t >= 1) return;
        var px = sg.a.x + dx * t, py = sg.a.y + dy * t;
        if (Math.hypot(e.x - px, e.y - py) > tol) return;
        if (Math.hypot(px - sg.a.x, py - sg.a.y) <= tol || Math.hypot(px - sg.b.x, py - sg.b.y) <= tol) return;
        sg.cuts.push({ t: t, x: e.x, y: e.y });
      }
      Object.keys(cells).forEach(function (key) {
        var list = cells[key], kx = Number(key.split(',')[0]), ky = Number(key.split(',')[1]);
        for (var p = 0; p < list.length; p++) for (var q = p + 1; q < list.length; q++) {
          var s1 = segs[list[p]], s2 = segs[list[q]];
          var ox = Math.max(s1.x0, s2.x0), oy = Math.max(s1.y0, s2.y0);
          if (ox > Math.min(s1.x1, s2.x1) || oy > Math.min(s1.y1, s2.y1)) continue;         // 囲みが重ならない
          if (Math.floor(ox / C) !== kx || Math.floor(oy / C) !== ky) continue;             // 同じ組を別のマスで二度調べない
          var d1x = s1.b.x - s1.a.x, d1y = s1.b.y - s1.a.y, d2x = s2.b.x - s2.a.x, d2y = s2.b.y - s2.a.y, den = d1x * d2y - d1y * d2x;
          var crossed = false;
          if (Math.abs(den) > 1e-9) {
            var t = ((s2.a.x - s1.a.x) * d2y - (s2.a.y - s1.a.y) * d2x) / den, u = ((s2.a.x - s1.a.x) * d1y - (s2.a.y - s1.a.y) * d1x) / den;
            if (t > 0 && t < 1 && u > 0 && u < 1) {
              var ix = s1.a.x + d1x * t, iy = s1.a.y + d1y * t;
              var n1 = Math.min(Math.hypot(ix - s1.a.x, iy - s1.a.y), Math.hypot(ix - s1.b.x, iy - s1.b.y)), n2 = Math.min(Math.hypot(ix - s2.a.x, iy - s2.a.y), Math.hypot(ix - s2.b.x, iy - s2.b.y));
              if (n1 > tol && n2 > tol) { s1.cuts.push({ t: t, x: ix, y: iy }); s2.cuts.push({ t: u, x: ix, y: iy }); crossed = true; }
            }
          }
          if (!crossed) { touch(s1, s2.a); touch(s1, s2.b); touch(s2, s1.a); touch(s2, s1.b); }
        }
      });
      var out = [];
      segs.forEach(function (sg) {
        var cur = sg.a, last = -1;
        sg.cuts.sort(function (p, q) { return p.t - q.t; });
        sg.cuts.forEach(function (c) { if (c.t - last < 1e-6) return; last = c.t; var pt = { x: c.x, y: c.y }; out.push({ pts: [cur, pt], layer: sg.layer }); cur = pt; });
        out.push({ pts: [cur, sg.b], layer: sg.layer });
      });
      pieces = out;
    })();

    // ── 端をつなぐ（格子で近い端を同じ節にまとめる） ──
    var nodes = [], grid = {};
    function nodeAt(p) {
      var gx = Math.floor(p.x / tol), gy = Math.floor(p.y / tol), best = -1, bd = tol;
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
        var cell = grid[(gx + dx) + ',' + (gy + dy)]; if (!cell) continue;
        for (var k = 0; k < cell.length; k++) { var n = nodes[cell[k]], d = Math.hypot(n.x - p.x, n.y - p.y); if (d <= bd) { bd = d; best = cell[k]; } }
      }
      if (best >= 0) return best;
      nodes.push({ x: p.x, y: p.y, out: [] }); (grid[gx + ',' + gy] = grid[gx + ',' + gy] || []).push(nodes.length - 1);
      return nodes.length - 1;
    }
    var half = [];      // 半辺: { from, to, pts, ang, twin, layer, used }
    var seenEdge = {};  // 同じ所に二重に描かれた線は1本にする（重なった線があると、面を正しくたどれない）
    pieces.forEach(function (pc) {
      var a = nodeAt(pc.pts[0]), b = nodeAt(pc.pts[pc.pts.length - 1]);
      var len = 0; for (var i = 1; i < pc.pts.length; i++) len += Math.hypot(pc.pts[i].x - pc.pts[i - 1].x, pc.pts[i].y - pc.pts[i - 1].y);
      if (a === b) return;                                         // 点のような短い線
      var mid = pc.pts[Math.floor(pc.pts.length / 2)];
      if (pc.pts.length === 2) mid = { x: (pc.pts[0].x + pc.pts[1].x) / 2, y: (pc.pts[0].y + pc.pts[1].y) / 2 };
      var ek = Math.min(a, b) + '_' + Math.max(a, b);
      if (seenEdge[ek]) return; seenEdge[ek] = 1;
      var fw = pc.pts.slice(), bw = pc.pts.slice().reverse();
      fw[0] = { x: nodes[a].x, y: nodes[a].y }; fw[fw.length - 1] = { x: nodes[b].x, y: nodes[b].y };
      bw[0] = { x: nodes[b].x, y: nodes[b].y }; bw[bw.length - 1] = { x: nodes[a].x, y: nodes[a].y };
      var h1 = { from: a, to: b, pts: fw, layer: pc.layer }, h2 = { from: b, to: a, pts: bw, layer: pc.layer };
      h1.ang = Math.atan2(fw[1].y - fw[0].y, fw[1].x - fw[0].x); h2.ang = Math.atan2(bw[1].y - bw[0].y, bw[1].x - bw[0].x);
      h1.id = half.length; h2.id = half.length + 1; h1.twin = h2.id; h2.twin = h1.id; half.push(h1, h2);
      nodes[a].out.push(h1.id); nodes[b].out.push(h2.id);
    });
    // 行き止まりの線（片方の端がどこにもつながらない線。目印の線が輪郭の外へ伸びている所など）は面を囲まないので、
    // 端から順に取り除く。残すと輪郭を往復でたどり、図にトゲが出て、幅×高さ（四角形）も広がる（2026-12-04）。
    (function pruneDangling() {
      var gone = {}, deg = nodes.map(function (n) { return n.out.length; }), stack = [];
      deg.forEach(function (d, i) { if (d === 1) stack.push(i); });
      while (stack.length) {
        var v = stack.pop(); if (deg[v] !== 1) continue;
        var hid = nodes[v].out.filter(function (id) { return !gone[id]; })[0]; if (hid == null) continue;
        var hh = half[hid]; gone[hh.id] = gone[hh.twin] = 1; deg[v]--; deg[hh.to]--;
        if (deg[hh.to] === 1) stack.push(hh.to);
      }
      nodes.forEach(function (n) { n.out = n.out.filter(function (id) { return !gone[id]; }); });
      half.forEach(function (h) { if (gone[h.id]) h.used = true; });
    })();
    nodes.forEach(function (n) { n.out.sort(function (x, y) { return half[x].ang - half[y].ang; }); n.pos = {}; n.out.forEach(function (id, i) { n.pos[id] = i; }); });

    // ── つながった集まりごとに分ける ──
    var comp = nodes.map(function (_, i) { return i; });
    function find(i) { while (comp[i] !== i) { comp[i] = comp[comp[i]]; i = comp[i]; } return i; }
    half.forEach(function (h) { var a = find(h.from), b = find(h.to); if (a !== b) comp[a] = b; });

    // ── 面をたどる：半辺ごとに「着いた節で、戻る向きの1つ手前の辺へ曲がる」をくり返すと、面を1周する ──
    var best = {}, edgeCount = {};
    half.forEach(function (h) { var c = find(h.from); edgeCount[c] = (edgeCount[c] || 0) + 0.5; });
    half.forEach(function (h0) {
      if (h0.used) return;
      var pts = [], layers = {}, h = h0, guard = 0;
      while (!h.used && guard++ < 200000) {
        h.used = true; var hl = 0; for (var q = 0; q < h.pts.length - 1; q++) hl += Math.hypot(h.pts[q + 1].x - h.pts[q].x, h.pts[q + 1].y - h.pts[q].y);
        layers[h.layer] = (layers[h.layer] || 0) + hl;        // 層ごとの輪郭の長さ（いちばん長い層＝その部品の層）
        for (var i = 0; i < h.pts.length - 1; i++) pts.push(h.pts[i]);
        var n = nodes[h.to], idx = n.pos[h.twin];
        h = half[n.out[(idx - 1 + n.out.length) % n.out.length]];
      }
      if (pts.length < 3) return;
      var a = Math.abs(signedArea(pts)), c = find(h0.from);
      if (!best[c] || a > best[c].area) best[c] = { area: a, pts: pts, layers: Object.keys(layers), layer: Object.keys(layers).sort(function (x, y) { return layers[y] - layers[x]; })[0] };
    });
    var open = 0;
    Object.keys(edgeCount).forEach(function (c) {
      var b = best[c];
      if (b && b.area >= 1) loops.push({ pts: b.pts, layers: b.layers, layer: b.layer, area: b.area });
      else open += Math.round(edgeCount[c]);
    });

    // ── 小さい形を外し、内側・重複を見分ける ──
    var small = 0, list = [];
    loops.forEach(function (l) {
      l.area = l.area == null ? Math.abs(signedArea(l.pts)) : l.area;
      if (l.area < minArea) { small++; return; }
      l.bbox = bboxOf(l.pts); l.probe = innerPoint(l.pts); list.push(l);
    });
    list.sort(function (a, b) { return b.area - a.area; });
    var kept = [];
    list.forEach(function (l) {
      var parent = null;
      for (var i = 0; i < kept.length; i++) {
        var k = kept[i];
        if (k.inner) continue;
        if (l.bbox.minX < k.bbox.minX - tol || l.bbox.maxX > k.bbox.maxX + tol || l.bbox.minY < k.bbox.minY - tol || l.bbox.maxY > k.bbox.maxY + tol) continue;
        if (inside(l.probe, k.pts)) { parent = k; break; }
      }
      if (parent && l.area > parent.area * 0.98) return;        // 同じ輪郭を二重に描いたもの
      l.inner = !!parent; kept.push(l);
    });
    var no = 0, parts = kept.map(function (l) {
      var w = l.bbox.maxX - l.bbox.minX, h = l.bbox.maxY - l.bbox.minY;
      return { no: l.inner ? 0 : ++no, inner: l.inner, areaMm2: l.area, ds: l.area / DS_MM2, w: w, h: h, bbox: l.bbox, pts: l.pts, probe: l.probe, layers: l.layers, layer: l.layer };
    });
    var outer = parts.filter(function (p) { return !p.inner; });
    var total = outer.reduce(function (m, p) { return m + p.areaMm2; }, 0);
    var all = bboxOf([].concat.apply([], parts.map(function (p) { return [{ x: p.bbox.minX, y: p.bbox.minY }, { x: p.bbox.maxX, y: p.bbox.maxY }]; })));
    return { parts: parts, outerCount: outer.length, innerCount: parts.length - outer.length, totalMm2: total, totalDs: total / DS_MM2,
      open: open, small: small, solid: solid, skipped: skipped, usedShapes: usedShapes, bbox: all, tol: tol, minArea: minArea };
  }

  var api = { analyze: analyze, flatten: flatten, signedArea: signedArea, DS_MM2: DS_MM2, TOL: TOL, MIN_AREA: MIN_AREA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NSFCadArea = api;
})(typeof window !== 'undefined' ? window : globalThis);
