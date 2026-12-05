// 2D間取りエディタ
// 壁・窓・ドアをキャンバス上で作図する。座標系は実寸(m)、画面上方向=北
const GRID = 0.25;        // スナップ間隔(m)
const SNAP_END = 0.3;     // 端点スナップ距離(m)
import { bizCss, roomArea, roomContains, roomCenter } from './rooms.js';

export class FloorplanEditor {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} state  共有状態（walls配列を持つ）
   * @param {function} onChange  変更時コールバック
   * @param {function} onStatus  ステータス表示コールバック
   */
  constructor(canvas, state, onChange, onStatus) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.state = state;
    this.onChange = onChange;
    this.onStatus = onStatus;

    this.tool = 'select';
    this.ppm = 50;                  // pixels per meter
    this.origin = { x: 0, y: 0 };   // 画面中央に表示する実寸座標
    this.drawing = null;            // 壁作図中の始点 {x,y}
    this.cursor = null;             // スナップ済みカーソル位置
    this.selected = null;           // {type:'wall'|'opening', wall:i, index:j}
    this.dragging = null;
    this.panning = null;

    canvas.addEventListener('pointerdown', e => this.onDown(e));
    canvas.addEventListener('pointermove', e => this.onMove(e));
    canvas.addEventListener('pointerup', e => this.onUp(e));
    canvas.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', e => { e.preventDefault(); this.cancelDrawing(); });

    this.resize();
    // レイアウト確定前の0x0対策としてResizeObserverで親要素を監視する
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (this.canvas.width === r.width && this.canvas.height === r.height) return;
    this.canvas.width = r.width;
    this.canvas.height = r.height;
    this.draw();
  }

  setTool(t) {
    this.tool = t;
    this.cancelDrawing();
    this.selected = null;
    const hints = {
      select: '選択: 壁や開口部をクリック。開口部はドラッグで移動可',
      wall: '壁: クリックで始点→クリックで確定（連続作図、右クリック/Escで終了）',
      window: '窓: 壁の上をクリックして配置',
      door: 'ドア: 壁の上をクリックして配置',
      room: '部屋: ドラッグで四角く囲む → 左の一覧で名前と事業の割合(%)を入れる',
      delete: '削除: 壁・開口部・部屋をクリックで削除'
    };
    this.onStatus(hints[t] || '');
    this.draw();
  }

  // ===== 座標変換 =====
  toScreen(p) {
    return {
      x: this.canvas.width / 2 + (p.x - this.origin.x) * this.ppm,
      y: this.canvas.height / 2 + (p.y - this.origin.y) * this.ppm
    };
  }
  toWorld(sx, sy) {
    return {
      x: (sx - this.canvas.width / 2) / this.ppm + this.origin.x,
      y: (sy - this.canvas.height / 2) / this.ppm + this.origin.y
    };
  }
  evWorld(e) {
    const r = this.canvas.getBoundingClientRect();
    return this.toWorld(e.clientX - r.left, e.clientY - r.top);
  }

  /** グリッド・既存端点へスナップ */
  snap(p) {
    for (const w of this.state.walls) {
      for (const q of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
        if (Math.hypot(p.x - q.x, p.y - q.y) < SNAP_END) return { ...q };
      }
    }
    return { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID };
  }

  // ===== ヒットテスト =====
  wallAt(p) {
    let best = -1, bestD = 0.25;
    this.state.walls.forEach((w, i) => {
      const d = this.distToSegment(p, w);
      if (d < Math.max(w.thickness / 2 + 0.08, bestD) && d < bestD + w.thickness / 2) {
        if (d < bestD || best === -1) { best = i; bestD = d; }
      }
    });
    return best;
  }
  distToSegment(p, w) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(p.x - w.x1, p.y - w.y1);
    let t = ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (w.x1 + t * dx), p.y - (w.y1 + t * dy));
  }
  /** 壁始点からの距離(m)を返す */
  offsetOnWall(p, w) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const len = Math.hypot(dx, dy);
    const t = ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / (len * len);
    return Math.max(0, Math.min(1, t)) * len;
  }
  openingAt(p) {
    for (let i = 0; i < this.state.walls.length; i++) {
      const w = this.state.walls[i];
      if (this.distToSegment(p, w) > w.thickness / 2 + 0.15) continue;
      const off = this.offsetOnWall(p, w);
      for (let j = 0; j < w.openings.length; j++) {
        const o = w.openings[j];
        if (off >= o.offset - o.width / 2 - 0.1 && off <= o.offset + o.width / 2 + 0.1)
          return { wall: i, index: j };
      }
    }
    return null;
  }

  // ===== イベント =====
  onDown(e) {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      this.panning = { x: e.clientX, y: e.clientY, ox: this.origin.x, oy: this.origin.y };
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const p = this.evWorld(e);

    if (this.tool === 'wall') {
      const sp = this.snap(p);
      if (!this.drawing) {
        this.drawing = sp;
      } else {
        if (Math.hypot(sp.x - this.drawing.x, sp.y - this.drawing.y) > 0.1) {
          this.state.walls.push({
            x1: this.drawing.x, y1: this.drawing.y, x2: sp.x, y2: sp.y,
            height: this.state.defaults.wallHeight,
            thickness: this.state.defaults.wallThickness,
            openings: []
          });
          this.drawing = sp; // 連続作図
          this.onChange();
        }
      }
      this.draw();
      return;
    }

    if (this.tool === 'room') {
      this.roomDrag = { a: this.snap(p), b: this.snap(p) };
      this.canvas.setPointerCapture(e.pointerId);
      this.draw();
      return;
    }

    if (this.tool === 'window' || this.tool === 'door') {
      const wi = this.wallAt(p);
      if (wi >= 0) {
        const w = this.state.walls[wi];
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        const isDoor = this.tool === 'door';
        const width = isDoor ? 0.8 : 1.2;
        if (len < width + 0.2) { this.onStatus('壁が短すぎて配置できません'); return; }
        let off = Math.round(this.offsetOnWall(p, w) / 0.05) * 0.05;
        off = Math.max(width / 2 + 0.05, Math.min(len - width / 2 - 0.05, off));
        w.openings.push(isDoor
          ? { type: 'door', offset: off, width, height: 2.0, sill: 0 }
          : { type: 'window', offset: off, width, height: 1.1, sill: 0.9 });
        this.selected = { type: 'opening', wall: wi, index: w.openings.length - 1 };
        this.onChange();
        this.draw();
      }
      return;
    }

    if (this.tool === 'delete') {
      const op = this.openingAt(p);
      if (op) {
        this.state.walls[op.wall].openings.splice(op.index, 1);
        this.onChange(); this.draw(); return;
      }
      const wi = this.wallAt(p);
      if (wi >= 0) {
        this.state.walls.splice(wi, 1);
        this.onChange(); this.draw();
        return;
      }
      const ri = this.roomAt(p);
      if (ri >= 0 && confirm(`部屋「${this.state.rooms[ri].name}」を削除しますか？`)) {
        this.state.rooms.splice(ri, 1);
        this.selected = null;
        this.onChange(); this.draw();
      }
      return;
    }

    // select
    const op = this.openingAt(p);
    if (op) {
      this.selected = { type: 'opening', ...op };
      this.dragging = op;
    } else {
      const wi = this.wallAt(p);
      const ri = wi >= 0 ? -1 : this.roomAt(p);
      this.selected = wi >= 0 ? { type: 'wall', wall: wi }
        : ri >= 0 ? { type: 'room', room: ri } : null;
    }
    this.onChange();
    this.draw();
  }

  onMove(e) {
    if (this.panning) {
      this.origin.x = this.panning.ox - (e.clientX - this.panning.x) / this.ppm;
      this.origin.y = this.panning.oy - (e.clientY - this.panning.y) / this.ppm;
      this.draw();
      return;
    }
    const p = this.evWorld(e);
    this.cursor = this.snap(p);
    if (this.roomDrag) { this.roomDrag.b = this.cursor; this.draw(); return; }

    if (this.dragging) {
      const w = this.state.walls[this.dragging.wall];
      const o = w.openings[this.dragging.index];
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      let off = Math.round(this.offsetOnWall(p, w) / 0.05) * 0.05;
      o.offset = Math.max(o.width / 2 + 0.05, Math.min(len - o.width / 2 - 0.05, off));
      this.onChange();
    }
    this.draw();
  }

  onUp(e) {
    if (this.roomDrag) {
      const { a, b } = this.roomDrag;
      this.roomDrag = null;
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      if (w >= 0.3 && h >= 0.3) {
        const rooms = this.state.rooms;
        rooms.push({ name: `部屋${rooms.length + 1}`, biz: 0, use: '',
          rects: [{ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h }] });
        this.selected = { type: 'room', room: rooms.length - 1 };
        this.onStatus(`部屋を追加しました（${(w * h).toFixed(2)}㎡）。左の一覧で名前と事業の割合を入れてください`);
        this.onChange();
      }
      this.draw();
    }
    this.panning = null;
    this.dragging = null;
  }

  onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.ppm = Math.max(8, Math.min(300, this.ppm * factor));
    this.draw();
  }

  cancelDrawing() {
    this.drawing = null;
    this.draw();
  }

  /** 点を含む部屋の番号（小さい部屋を優先） */
  roomAt(p) {
    let best = -1, bestA = Infinity;
    (this.state.rooms ?? []).forEach((r, i) => {
      if (roomContains(r, p) && roomArea(r) < bestA) { best = i; bestA = roomArea(r); }
    });
    return best;
  }

  /** 今の階（なければ全階）の壁と部屋が画面に収まるように表示を合わせる */
  fitView() {
    const pts = [];
    const add = f => {
      for (const w of f.walls ?? []) pts.push([w.x1, w.y1], [w.x2, w.y2]);
      for (const r of f.rooms ?? []) for (const q of r.rects) pts.push([q.x, q.y], [q.x + q.w, q.y + q.h]);
    };
    add({ walls: this.state.walls, rooms: this.state.rooms });
    if (pts.length === 0) for (const f of this.state.floors ?? []) add(f);
    if (pts.length === 0 || this.canvas.width === 0) return;
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    this.origin = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const m = 60;
    this.ppm = Math.max(8, Math.min(300, Math.min(
      (this.canvas.width - m * 2) / Math.max(1, maxX - minX),
      (this.canvas.height - m * 2) / Math.max(1, maxY - minY))));
    this.draw();
  }

  getSelectedRoom() {
    if (this.selected?.type !== 'room') return null;
    return this.state.rooms?.[this.selected.room] ?? null;
  }

  deleteSelected() {
    if (!this.selected) return;
    if (this.selected.type === 'room') {
      this.state.rooms.splice(this.selected.room, 1);
    } else if (this.selected.type === 'opening')
      this.state.walls[this.selected.wall].openings.splice(this.selected.index, 1);
    else
      this.state.walls.splice(this.selected.wall, 1);
    this.selected = null;
    this.onChange();
    this.draw();
  }

  getSelectedOpening() {
    if (this.selected?.type !== 'opening') return null;
    return this.state.walls[this.selected.wall]?.openings[this.selected.index] ?? null;
  }

  // ===== 描画 =====
  draw() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    this.drawGrid();
    this.drawRooms();

    // 下階のゴースト表示（薄いグレー）
    const ghost = this.state.ghostWalls;
    if (ghost) for (const w of ghost) this.drawWall(w, '#ccd6e0');

    // 壁
    this.state.walls.forEach((w, i) => {
      const sel = this.selected?.type === 'wall' && this.selected.wall === i;
      this.drawWall(w, sel ? '#e8a020' : '#3a4654');
      w.openings.forEach((o, j) => {
        const osel = this.selected?.type === 'opening'
          && this.selected.wall === i && this.selected.index === j;
        this.drawOpening(w, o, osel);
      });
      this.drawDimension(w);
    });

    // 作図プレビュー
    if (this.drawing && this.cursor) {
      const a = this.toScreen(this.drawing), b = this.toScreen(this.cursor);
      ctx.strokeStyle = '#e8a020';
      ctx.lineWidth = this.state.defaults.wallThickness * this.ppm;
      ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      const len = Math.hypot(this.cursor.x - this.drawing.x, this.cursor.y - this.drawing.y);
      ctx.fillStyle = '#d08800';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(len.toFixed(2) + ' m', (a.x + b.x) / 2 + 8, (a.y + b.y) / 2 - 8);
    }

    // 部屋のドラッグ中の枠
    if (this.roomDrag) {
      const a = this.toScreen(this.roomDrag.a), b = this.toScreen(this.roomDrag.b);
      ctx.fillStyle = 'rgba(232,160,32,0.15)';
      ctx.strokeStyle = '#e8a020';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.setLineDash([]);
      const w = Math.abs(this.roomDrag.b.x - this.roomDrag.a.x), h = Math.abs(this.roomDrag.b.y - this.roomDrag.a.y);
      ctx.fillStyle = '#d08800';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText(`${w.toFixed(2)} × ${h.toFixed(2)} m = ${(w * h).toFixed(2)}㎡`, b.x + 8, b.y - 8);
    }

    // カーソルスナップ点
    if (this.cursor && (this.tool === 'wall' || this.tool === 'room')) {
      const s = this.toScreen(this.cursor);
      ctx.strokeStyle = '#e8a020';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.stroke();
    }

    // 方位マーク（北=上）
    ctx.fillStyle = '#1a4f8b';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('N ↑', 14, 24);
  }

  drawGrid() {
    const { ctx, canvas } = this;
    const tl = this.toWorld(0, 0), br = this.toWorld(canvas.width, canvas.height);
    const step = this.ppm > 25 ? 0.5 : 1;
    ctx.lineWidth = 1;
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const s = this.toScreen({ x, y: 0 });
      ctx.strokeStyle = Math.abs(x % 1) < 1e-6 ? '#dde4ec' : '#eef2f7';
      ctx.beginPath(); ctx.moveTo(s.x, 0); ctx.lineTo(s.x, canvas.height); ctx.stroke();
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const s = this.toScreen({ x: 0, y });
      ctx.strokeStyle = Math.abs(y % 1) < 1e-6 ? '#dde4ec' : '#eef2f7';
      ctx.beginPath(); ctx.moveTo(0, s.y); ctx.lineTo(canvas.width, s.y); ctx.stroke();
    }
  }

  /** 部屋の色塗り（壁の下に描く）と名前・割合の札 */
  drawRooms() {
    const { ctx } = this;
    const rooms = this.state.rooms ?? [];
    rooms.forEach((room, i) => {
      const sel = this.selected?.type === 'room' && this.selected.room === i;
      for (const r of room.rects) {
        const a = this.toScreen({ x: r.x, y: r.y }), b = this.toScreen({ x: r.x + r.w, y: r.y + r.h });
        ctx.fillStyle = bizCss(room.biz, 0.45);
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        if (sel) {
          ctx.strokeStyle = '#e8a020'; ctx.lineWidth = 3;
          ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        }
      }
    });
    rooms.forEach(room => {
      const c = this.toScreen(roomCenter(room));
      // 札を置く矩形の幅に収まる大きさまで文字を縮める（狭い部屋で隣と重ならないように）
      let best = room.rects[0];
      for (const r of room.rects) if (Math.abs(r.w * r.h) > Math.abs(best.w * best.h)) best = r;
      const boxW = Math.abs(best.w) * this.ppm - 6;
      const sub = `事業${room.biz}%・${roomArea(room).toFixed(2)}㎡`;
      const fit = (text, bold, max) => {
        let fs = max;
        ctx.font = `${bold ? 'bold ' : ''}${fs}px sans-serif`;
        const w = ctx.measureText(text).width;
        if (w > boxW) fs = Math.floor(fs * boxW / w);
        return fs;
      };
      const base = Math.max(10, Math.min(15, this.ppm * 0.28));
      const fs1 = fit(room.name, true, base), fs2 = fit(sub, false, base - 1);
      ctx.textAlign = 'center';
      if (fs1 >= 7) {
        ctx.fillStyle = '#1d2733';
        ctx.font = `bold ${fs1}px sans-serif`;
        ctx.fillText(room.name, c.x, c.y - 2);
      }
      if (fs2 >= 7) {
        ctx.font = `${fs2}px sans-serif`;
        ctx.fillStyle = '#3d4a5a';
        ctx.fillText(sub, c.x, c.y + fs2 + 1);
      }
      ctx.textAlign = 'start';
    });
  }

  drawWall(w, color) {
    const { ctx } = this;
    const a = this.toScreen({ x: w.x1, y: w.y1 }), b = this.toScreen({ x: w.x2, y: w.y2 });
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, w.thickness * this.ppm);
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }

  drawOpening(w, o, selected) {
    const { ctx } = this;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const ux = (w.x2 - w.x1) / len, uy = (w.y2 - w.y1) / len;
    const cx = w.x1 + ux * o.offset, cy = w.y1 + uy * o.offset;
    const a = this.toScreen({ x: cx - ux * o.width / 2, y: cy - uy * o.width / 2 });
    const b = this.toScreen({ x: cx + ux * o.width / 2, y: cy + uy * o.width / 2 });

    // 壁を白で抜く
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, w.thickness * this.ppm) + 2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();

    const color = selected ? '#e8a020' : (o.type === 'window' ? '#2196c4' : '#2e7d32');
    if (o.type === 'window') {
      // 窓: 二重線
      const nx = -uy, ny = ux, off = Math.max(2, w.thickness * this.ppm * 0.25);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(a.x + nx * off * s, a.y + ny * off * s);
        ctx.lineTo(b.x + nx * off * s, b.y + ny * off * s);
        ctx.stroke();
      }
    } else {
      // ドア: 開き軌跡の円弧
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(a.x, a.y, r, ang - Math.PI / 2, ang); ctx.stroke();
    }
  }

  drawDimension(w) {
    const { ctx } = this;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (len < 0.5 || this.ppm < 20) return;
    const a = this.toScreen({ x: w.x1, y: w.y1 }), b = this.toScreen({ x: w.x2, y: w.y2 });
    const nx = -(b.y - a.y), ny = b.x - a.x;
    const nl = Math.hypot(nx, ny) || 1;
    ctx.fillStyle = '#8895a5';
    ctx.font = '11px sans-serif';
    ctx.fillText(len.toFixed(2),
      (a.x + b.x) / 2 + nx / nl * 14 - 12,
      (a.y + b.y) / 2 + ny / nl * 14 + 4);
  }
}
