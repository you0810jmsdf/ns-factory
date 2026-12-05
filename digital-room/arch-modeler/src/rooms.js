// 部屋（用途の色分け）モジュール
// 部屋 = 名前・事業に使う割合(%)・矩形の集まり（L字は矩形2つ）。
// 2D/3Dの床を割合で色分けし、事業に使う面積と割合（家事按分）を集計する。
// データ: floor.rooms = [{ name, biz(0-100), use(使い方メモ), area(図面の室面積・任意), rects:[{x,y,w,h}] }]
import * as THREE from 'three';

/** 割合(0-100) → 色。0=私用(青灰) → 50=半分(黄橙) → 100=事業専用(赤橙) */
export function bizColor(p) {
  const stops = [[0, [150, 172, 196]], [50, [244, 178, 64]], [100, [217, 72, 15]]];
  const v = Math.max(0, Math.min(100, Number(p) || 0));
  for (let i = 1; i < stops.length; i++) {
    const [p0, c0] = stops[i - 1], [p1, c1] = stops[i];
    if (v <= p1) {
      const t = (v - p0) / (p1 - p0);
      return c0.map((c, k) => Math.round(c + (c1[k] - c) * t));
    }
  }
  return stops[stops.length - 1][1];
}
export const bizCss = (p, a = 1) => {
  const [r, g, b] = bizColor(p);
  return `rgba(${r},${g},${b},${a})`;
};
const bizHex = p => {
  const [r, g, b] = bizColor(p);
  return (r << 16) | (g << 8) | b;
};

/** 囲んだ矩形から出した面積(㎡) */
export const rectArea = room => (room.rects ?? []).reduce((s, r) => s + Math.abs(r.w * r.h), 0);
/** 部屋の面積(㎡)。図面の室面積(area)が入っていればそれを使う（家事按分の計算書と合わせるため） */
export const roomArea = room => (room.area > 0 ? room.area : rectArea(room));

/** 点が部屋に含まれるか */
export function roomContains(room, p) {
  return (room.rects ?? []).some(r => {
    const x0 = Math.min(r.x, r.x + r.w), x1 = Math.max(r.x, r.x + r.w);
    const y0 = Math.min(r.y, r.y + r.h), y1 = Math.max(r.y, r.y + r.h);
    return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  });
}

/** 部屋の札を置く位置（いちばん大きい矩形の中心） */
export function roomCenter(room) {
  let best = null;
  for (const r of room.rects ?? []) if (!best || Math.abs(r.w * r.h) > Math.abs(best.w * best.h)) best = r;
  return best ? { x: best.x + best.w / 2, y: best.y + best.h / 2 } : { x: 0, y: 0 };
}

/**
 * 全階の集計。延床(grossArea)が入っていればそれを分母、なければ部屋の合計を分母にする
 * @returns {{rows, roomTotal, bizArea, gross, ratio}}
 */
export function summarize(state) {
  const rows = [];
  state.floors.forEach((f, fi) => {
    for (const r of f.rooms ?? []) {
      const area = roomArea(r);
      rows.push({ floor: fi, name: r.name, use: r.use ?? '', biz: r.biz, area, bizArea: area * r.biz / 100 });
    }
  });
  const roomTotal = rows.reduce((s, r) => s + r.area, 0);
  const bizArea = rows.reduce((s, r) => s + r.bizArea, 0);
  const gross = state.grossArea > 0 ? state.grossArea : roomTotal;
  return { rows, roomTotal, bizArea, gross, ratio: gross > 0 ? bizArea / gross : 0 };
}

/** 文字の札（スプライト） */
function labelSprite(lines, p) {
  const c = document.createElement('canvas');
  const fs = 44;
  const ctx = c.getContext('2d');
  ctx.font = `bold ${fs}px sans-serif`;
  const w = Math.ceil(Math.max(...lines.map(l => ctx.measureText(l).width))) + 36;
  c.width = w; c.height = lines.length * (fs + 12) + 24;
  ctx.font = `bold ${fs}px sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.strokeStyle = bizCss(p);
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.roundRect(4, 4, c.width - 8, c.height - 8, 18); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#222';
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, 18, 14 + i * (fs + 12)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const scale = 0.0075;
  sp.scale.set(c.width * scale, c.height * scale, 1);
  sp.renderOrder = 10;
  return sp;
}

/**
 * 3Dの色付き床と札を作る
 * @param {object} state
 * @param {number[]} levels 各階の床の高さ
 * @param {number} maxFloor 表示する最上階(0始まり)
 * @param {boolean} withLabels 札を出すか
 */
export function buildRoomOverlay(state, levels, maxFloor, withLabels = true) {
  const g = new THREE.Group();
  // 札は見えている一番上の階だけに出す（下の階の札が上の階越しに透けて重なるため）
  const labelFloor = Math.min(maxFloor, state.floors.length - 1);
  state.floors.forEach((f, fi) => {
    if (fi > maxFloor) return;
    for (const room of f.rooms ?? []) {
      const mat = new THREE.MeshStandardMaterial({
        color: bizHex(room.biz), roughness: 0.8, transparent: true, opacity: 0.92
      });
      for (const r of room.rects ?? []) {
        const w = Math.abs(r.w), h = Math.abs(r.h);
        const m = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.03, h - 0.04), mat);
        m.position.set(Math.min(r.x, r.x + r.w) + w / 2, levels[fi] + 0.02, Math.min(r.y, r.y + r.h) + h / 2);
        m.receiveShadow = true;
        g.add(m);
      }
      if (withLabels && fi === labelFloor) {
        const c = roomCenter(room);
        const sp = labelSprite([room.name, `事業 ${room.biz}%・${roomArea(room).toFixed(2)}㎡`], room.biz);
        sp.position.set(c.x, levels[fi] + 1.2, c.y);
        g.add(sp);
      }
    }
  });
  return g;
}
