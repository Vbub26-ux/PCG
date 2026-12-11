/**
 * Отрисовка сцены отсечения (лабораторная №5) на canvas 2D.
 *
 * Модуль не зависит от модели: он получает готовый «паспорт кадра» из
 * ClipModel.build() и рисует сетку, исходные/видимые отрезки, многоугольники,
 * окно отсечения и оверлей квадродерева. Здесь же реализовано перетаскивание и
 * изменение размеров окна мышью. Только браузерный API, никаких библиотек.
 */

const PAD = 28;
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const HANDLE = 9;
const CORNER_THRESHOLD = 10;

function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Красивый шаг сетки: 1/2/5·10^k, близкий к span/target. */
function niceStep(span, target = 8) {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / Math.max(1, target);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let mult = 1;
  if (norm > 5) mult = 10;
  else if (norm > 2) mult = 5;
  else if (norm > 1) mult = 2;
  return mult * mag;
}

/** Компактная подпись числа для осей. */
function tickLabel(value) {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-3)) return value.toExponential(0);
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(rounded);
}

function normalizeRect(rect) {
  return {
    minX: Math.min(rect.minX, rect.maxX),
    minY: Math.min(rect.minY, rect.maxY),
    maxX: Math.max(rect.minX, rect.maxX),
    maxY: Math.max(rect.minY, rect.maxY),
  };
}

export class SceneView {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{onRectChange?:Function,onCursor?:Function}} [handlers]
   */
  constructor(canvas, handlers = {}) {
    this.canvas = canvas || null;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.handlers = handlers && typeof handlers === 'object' ? handlers : {};

    this.lastPayload = null;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.dpr = 1;
    this._transform = null;
    this._liveRect = null;
    this._drag = null;

    // Кэш фонового слоя для режима BIG DATA.
    this._bg = null;
    this._bgKey = '';
    this._bgSource = null;
    this._bgDpr = 1;
    this._bgW = 0;
    this._bgH = 0;

    if (this.canvas) {
      this._bindPointer();
      this._bindResize();
      this.resize();
    }
  }

  /* ----------------------------- события ----------------------------- */

  _bindPointer() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    c.addEventListener('pointermove', (e) => this._onPointerMove(e));
    c.addEventListener('pointerup', (e) => this._onPointerUp(e));
    c.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    c.addEventListener('pointerleave', () => this._onPointerLeave());
  }

  _bindResize() {
    const target = this.canvas.parentElement;
    if (typeof ResizeObserver !== 'undefined' && target) {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(target);
    } else if (typeof window !== 'undefined') {
      this._onWinResize = () => this.resize();
      window.addEventListener('resize', this._onWinResize);
    }
  }

  _eventToScreen(e) {
    if (!this.canvas) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const sx = this.cssWidth / rect.width;
    const sy = this.cssHeight / rect.height;
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
  }

  _onPointerDown(e) {
    if (!this.lastPayload || !this._transform) return;
    const screen = this._eventToScreen(e);
    if (!screen) return;
    const world = this.screenToWorld(screen.x, screen.y);
    const rect = this._liveRect ? { ...this._liveRect } : { ...this.lastPayload.rect };

    const corner = this._hitCorner(rect, screen, this._transform);
    if (corner) {
      this._drag = { mode: 'resize', corner, startRect: rect, startWorld: world, pointerId: e.pointerId };
    } else if (this._insideRect(rect, world, 4 / this._transform.scale)) {
      this._drag = { mode: 'move', corner: null, startRect: rect, startWorld: world, pointerId: e.pointerId };
    } else {
      return;
    }

    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* игнор */ }
    this.canvas.style.cursor = this._drag.mode === 'move' ? 'move' : this._cornerCursor(corner);
    if (typeof e.preventDefault === 'function') e.preventDefault();
  }

  _onPointerMove(e) {
    if (!this.lastPayload || !this._transform) return;
    const screen = this._eventToScreen(e);
    if (!screen) return;
    const world = this.screenToWorld(screen.x, screen.y);
    const rect = this._liveRect ? { ...this._liveRect } : { ...this.lastPayload.rect };

    if (this._drag) {
      let next;
      if (this._drag.mode === 'move') {
        const dx = world.x - this._drag.startWorld.x;
        const dy = world.y - this._drag.startWorld.y;
        next = normalizeRect({
          minX: this._drag.startRect.minX + dx,
          minY: this._drag.startRect.minY + dy,
          maxX: this._drag.startRect.maxX + dx,
          maxY: this._drag.startRect.maxY + dy,
        });
      } else {
        next = this._resizeRect(this._drag, world);
      }
      this._liveRect = next;
      if (typeof this.handlers.onRectChange === 'function') this.handlers.onRectChange({ ...next });
      // Немедленная перерисовка окна, не дожидаясь пересборки модели.
      this.render(this.lastPayload, { preserveLive: true });
      this._emitCursor(world, next);
      return;
    }

    // Наведение без перетаскивания: подсказка курсора.
    const corner = this._hitCorner(rect, screen, this._transform);
    if (corner) this.canvas.style.cursor = this._cornerCursor(corner);
    else if (this._insideRect(rect, world, 4 / this._transform.scale)) this.canvas.style.cursor = 'move';
    else this.canvas.style.cursor = 'default';
    this._emitCursor(world, rect);
  }

  _onPointerUp(e) {
    if (!this._drag) return;
    try {
      if (this.canvas.hasPointerCapture && this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    } catch (err) { /* игнор */ }
    this._drag = null;
    this.canvas.style.cursor = 'default';
  }

  _onPointerLeave() {
    if (!this._drag && this.canvas) this.canvas.style.cursor = 'default';
    if (typeof this.handlers.onCursor === 'function') this.handlers.onCursor(null);
  }

  _emitCursor(world, rect) {
    if (typeof this.handlers.onCursor !== 'function') return;
    this.handlers.onCursor({
      x: world.x,
      y: world.y,
      inside: true,
      insideRect: this._insideRect(rect, world, 0),
    });
  }

  _cornerCursor(corner) {
    return (corner === 'nw' || corner === 'se') ? 'nwse-resize' : 'nesw-resize';
  }

  _cornerPoints(rect) {
    return {
      nw: { x: rect.minX, y: rect.maxY },
      ne: { x: rect.maxX, y: rect.maxY },
      sw: { x: rect.minX, y: rect.minY },
      se: { x: rect.maxX, y: rect.minY },
    };
  }

  _hitCorner(rect, screen, transform) {
    const points = this._cornerPoints(rect);
    let best = null;
    let bestDist = CORNER_THRESHOLD;
    for (const key of Object.keys(points)) {
      const p = points[key];
      const sp = this.worldToScreen(p.x, p.y, transform);
      const d = Math.hypot(sp.x - screen.x, sp.y - screen.y);
      if (d <= bestDist) {
        bestDist = d;
        best = key;
      }
    }
    return best;
  }

  _insideRect(rect, point, tol) {
    const t = tol || 0;
    return point.x >= rect.minX - t && point.x <= rect.maxX + t
      && point.y >= rect.minY - t && point.y <= rect.maxY + t;
  }

  _resizeRect(drag, world) {
    const r = drag.startRect;
    const corner = drag.corner;
    // Неподвижный (противоположный) угол.
    let fx;
    let fy;
    if (corner === 'nw') { fx = r.maxX; fy = r.minY; }
    else if (corner === 'ne') { fx = r.minX; fy = r.minY; }
    else if (corner === 'sw') { fx = r.maxX; fy = r.maxY; }
    else { fx = r.minX; fy = r.maxY; }

    let rect = normalizeRect({ minX: world.x, minY: world.y, maxX: fx, maxY: fy });
    const minSize = Math.max(1e-6, 4 / (this._transform ? this._transform.scale : 1));

    if (rect.maxX - rect.minX < minSize) {
      if (corner === 'nw' || corner === 'sw') rect.minX = rect.maxX - minSize;
      else rect.maxX = rect.minX + minSize;
    }
    if (rect.maxY - rect.minY < minSize) {
      if (corner === 'nw' || corner === 'ne') rect.maxY = rect.minY + minSize;
      else rect.minY = rect.maxY - minSize;
    }
    return normalizeRect(rect);
  }

  /* ----------------------------- размеры ---------------------------- */

  _syncSize() {
    const c = this.canvas;
    if (!c) return false;
    let w = c.clientWidth;
    let h = c.clientHeight;
    if (!w && c.parentElement) w = c.parentElement.clientWidth;
    if (!h && c.parentElement) h = c.parentElement.clientHeight;
    if (!w || !h) return false;

    this.cssWidth = w;
    this.cssHeight = h;
    this.dpr = clamp(Number(window.devicePixelRatio) || 1, 1, 3);

    const pw = Math.max(1, Math.round(w * this.dpr));
    const ph = Math.max(1, Math.round(h * this.dpr));
    if (c.width !== pw) c.width = pw;
    if (c.height !== ph) c.height = ph;
    return true;
  }

  resize() {
    if (!this.canvas) return;
    if (!this._syncSize()) return;
    if (this.lastPayload) this.render(this.lastPayload);
  }

  /* --------------------------- трансформа --------------------------- */

  _setupTransform(world) {
    const W = this.cssWidth;
    const H = this.cssHeight;
    const spanX = world.maxX - world.minX;
    const spanY = world.maxY - world.minY;
    const availW = Math.max(1, W - 2 * PAD);
    const availH = Math.max(1, H - 2 * PAD);

    let scale = Infinity;
    if (spanX > 0) scale = Math.min(scale, availW / spanX);
    if (spanY > 0) scale = Math.min(scale, availH / spanY);
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;

    const offsetX = (W - spanX * scale) / 2;
    const offsetY = (H - spanY * scale) / 2;
    this._transform = { world, scale, offsetX, offsetY, W, H };
  }

  worldToScreen(x, y, transform) {
    const t = transform || this._transform;
    if (!t) return { x: 0, y: 0 };
    return {
      x: t.offsetX + (x - t.world.minX) * t.scale,
      y: t.H - (t.offsetY + (y - t.world.minY) * t.scale),
    };
  }

  screenToWorld(px, py, transform) {
    const t = transform || this._transform;
    if (!t) return { x: 0, y: 0 };
    return {
      x: t.world.minX + (px - t.offsetX) / t.scale,
      y: t.world.minY + ((t.H - py) - t.offsetY) / t.scale,
    };
  }

  /* ----------------------------- отрисовка -------------------------- */

  /**
   * @param {object} payload паспорт кадра из ClipModel.build()
   * @param {{preserveLive?:boolean}} [opts]
   */
  render(payload, opts = {}) {
    if (!this.ctx || !payload) return;
    this.lastPayload = payload;
    if (!opts.preserveLive) this._liveRect = null;

    if (!this._syncSize()) {
      if (!this.cssWidth || !this.cssHeight) return;
    }

    this._setupTransform(payload.world || { minX: 0, minY: 0, maxX: 1, maxY: 1 });

    const ctx = this.ctx;
    const W = this.cssWidth;
    const H = this.cssHeight;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    if (payload.options && payload.options.showGrid) this._drawGrid(payload.world);

    if (payload.mode === 'polygons') this._drawPolygons(payload);
    else this._drawSegments(payload);

    const hasData = payload.mode === 'polygons'
      ? !!(payload.polygons && payload.polygons.input && payload.polygons.input.length)
      : !!(payload.segments && payload.segments.total > 0);
    if (!hasData) this._drawEmptyHint();
  }

  _drawEmptyHint() {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#94a3b8';
    ctx.font = `14px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Нет данных', this.cssWidth / 2, this.cssHeight / 2);
    ctx.restore();
  }

  _drawGrid(world) {
    if (!world) return;
    const ctx = this.ctx;
    const t = this._transform;
    const W = this.cssWidth;
    const H = this.cssHeight;
    const left = t.offsetX;
    const right = W - t.offsetX;
    const top = t.offsetY;
    const bottom = H - t.offsetY;

    const stepX = niceStep(world.maxX - world.minX);
    const stepY = niceStep(world.maxY - world.minY);

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
    ctx.beginPath();
    for (let x = Math.ceil(world.minX / stepX) * stepX; x <= world.maxX; x += stepX) {
      const sp = this.worldToScreen(x, 0);
      const sx = Math.round(sp.x) + 0.5;
      ctx.moveTo(sx, top);
      ctx.lineTo(sx, bottom);
    }
    for (let y = Math.ceil(world.minY / stepY) * stepY; y <= world.maxY; y += stepY) {
      const sy = Math.round(this.worldToScreen(0, y).y) + 0.5;
      ctx.moveTo(left, sy);
      ctx.lineTo(right, sy);
    }
    ctx.stroke();

    // Оси мира, если попадают в диапазон.
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.beginPath();
    if (world.minX <= 0 && world.maxX >= 0) {
      const sx = Math.round(this.worldToScreen(0, 0).x) + 0.5;
      ctx.moveTo(sx, top);
      ctx.lineTo(sx, bottom);
    }
    if (world.minY <= 0 && world.maxY >= 0) {
      const sy = Math.round(this.worldToScreen(0, 0).y) + 0.5;
      ctx.moveTo(left, sy);
      ctx.lineTo(right, sy);
    }
    ctx.stroke();

    // Подписи по низу и слева.
    ctx.fillStyle = '#64748b';
    ctx.font = `10px ${FONT}`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    for (let x = Math.ceil(world.minX / stepX) * stepX; x <= world.maxX; x += stepX) {
      const sx = this.worldToScreen(x, 0).x;
      if (sx < 6 || sx > W - 6) continue;
      ctx.fillText(tickLabel(x), sx, H - 4);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let y = Math.ceil(world.minY / stepY) * stepY; y <= world.maxY; y += stepY) {
      const sy = this.worldToScreen(0, y).y;
      if (sy < 8 || sy > H - 8) continue;
      ctx.fillText(tickLabel(y), 4, sy);
    }
    ctx.restore();
  }

  _drawSegments(payload) {
    const segments = payload.segments;
    const options = payload.options || {};
    if (!segments) {
      this._drawWindow(payload);
      return;
    }

    // 1. Исходные отрезки (лёгкий слой позади).
    if (segments.showSource && options.showSource) this._drawSource(segments);

    // 2. Оверлей квадродерева (до видимых отрезков, чтобы не перекрывать их).
    if (options.showQuadtree && payload.spatial && payload.spatial.cells) {
      this._drawQuadtreeCells(payload.spatial.cells);
    }

    // 3. Видимые (отсечённые) отрезки.
    this._drawVisible(segments.visible || []);

    // 4. Окно отсечения поверх.
    this._drawWindow(payload);
  }

  _drawSource(segments) {
    const source = segments.source;
    if (!Array.isArray(source) || source.length === 0) return;
    if (segments.bigData) {
      this._drawSourceCached(source);
      return;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(47, 107, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < source.length; i += 1) {
      const s = source[i];
      if (!s) continue;
      const a = this.worldToScreen(s.x1, s.y1);
      const b = this.worldToScreen(s.x2, s.y2);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawSourceCached(source) {
    const t = this._transform;
    if (!t) return;
    const key = `${t.scale}|${t.offsetX}|${t.offsetY}|${this.cssWidth}|${this.cssHeight}|${this.dpr}`;

    if (!(this._bg && this._bgKey === key && this._bgSource === source)) {
      const w = this.canvas.width;
      const h = this.canvas.height;
      const bg = document.createElement('canvas');
      bg.width = w;
      bg.height = h;
      const bctx = bg.getContext('2d');
      if (!bctx) return;
      bctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      bctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
      bctx.strokeStyle = 'rgba(47, 107, 255, 0.16)';
      bctx.lineWidth = 0.6;
      bctx.lineCap = 'round';

      // Группируем по 20 000 отрезков на один stroke().
      const BATCH = 20000;
      for (let start = 0; start < source.length; start += BATCH) {
        const end = Math.min(source.length, start + BATCH);
        bctx.beginPath();
        for (let i = start; i < end; i += 1) {
          const s = source[i];
          if (!s) continue;
          const a = this.worldToScreen(s.x1, s.y1, t);
          const b = this.worldToScreen(s.x2, s.y2, t);
          bctx.moveTo(a.x, a.y);
          bctx.lineTo(b.x, b.y);
        }
        bctx.stroke();
      }

      this._bg = bg;
      this._bgKey = key;
      this._bgSource = source;
      this._bgDpr = this.dpr;
      this._bgW = w;
      this._bgH = h;
    }

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this._bg, 0, 0);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  _drawQuadtreeCells(cells) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(124, 58, 237, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < cells.length; i += 1) {
      const c = cells[i];
      if (!c) continue;
      const a = this.worldToScreen(c.minX, c.maxY); // верх-лево
      const b = this.worldToScreen(c.maxX, c.minY); // низ-право
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      ctx.rect(x, y, w, h);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawVisible(visible) {
    if (!visible.length) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = '#2f6bff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < visible.length; i += 1) {
      const s = visible[i];
      if (!s) continue;
      const a = this.worldToScreen(s.x1, s.y1);
      const b = this.worldToScreen(s.x2, s.y2);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    if (visible.length <= 4000) {
      ctx.fillStyle = '#2f6bff';
      ctx.beginPath();
      for (let i = 0; i < visible.length; i += 1) {
        const s = visible[i];
        if (!s) continue;
        const a = this.worldToScreen(s.x1, s.y1);
        const b = this.worldToScreen(s.x2, s.y2);
        ctx.moveTo(a.x + 1.5, a.y);
        ctx.arc(a.x, a.y, 1.5, 0, Math.PI * 2);
        ctx.moveTo(b.x + 1.5, b.y);
        ctx.arc(b.x, b.y, 1.5, 0, Math.PI * 2);
      }
      ctx.fill();
    }
    ctx.restore();
  }

  _loopPath(ctx, points) {
    if (!Array.isArray(points) || points.length === 0) return;
    const first = this.worldToScreen(points[0].x, points[0].y);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < points.length; i += 1) {
      const p = this.worldToScreen(points[i].x, points[i].y);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
  }

  _drawPolygons(payload) {
    const ctx = this.ctx;
    const polygons = payload.polygons;

    if (polygons && Array.isArray(polygons.input) && polygons.input.length) {
      ctx.save();
      ctx.beginPath();
      for (const loop of polygons.input) this._loopPath(ctx, loop);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.10)';
      ctx.fill('evenodd');
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    if (polygons && Array.isArray(polygons.output) && polygons.output.length) {
      ctx.save();
      ctx.beginPath();
      for (const loop of polygons.output) {
        if (loop && loop.points) this._loopPath(ctx, loop.points);
      }
      ctx.fillStyle = 'rgba(47, 107, 255, 0.20)';
      ctx.fill('evenodd');
      ctx.strokeStyle = '#2f6bff';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    this._drawWindow(payload);
  }

  _drawWindow(payload) {
    const rect = this._liveRect || payload.rect;
    if (!rect) return;
    const ctx = this.ctx;
    const a = this.worldToScreen(rect.minX, rect.maxY);
    const b = this.worldToScreen(rect.maxX, rect.minY);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);

    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.06)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    // Угловые ручки.
    const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    for (const [cx, cy] of corners) {
      ctx.beginPath();
      ctx.rect(cx - HANDLE / 2, cy - HANDLE / 2, HANDLE, HANDLE);
      ctx.fill();
      ctx.stroke();
    }

    // Подпись координат окна у верхнего левого угла.
    const label = `[${tickLabel(rect.minX)}, ${tickLabel(rect.minY)}] – [${tickLabel(rect.maxX)}, ${tickLabel(rect.maxY)}]`;
    ctx.font = `10px ${FONT}`;
    ctx.fillStyle = '#b45309';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, x + 2, y - 5);
    ctx.restore();
  }
}

export default SceneView;
