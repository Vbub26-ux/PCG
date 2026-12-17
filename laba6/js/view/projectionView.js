// Отрисовка одной ортогональной проекции (6c) на canvas 2D.
// Получает только snapshot модели и идентификатор плоскости.

import { PROJECTION_PLANE_MAP } from '../core/projection.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MIN_EXTENT = 6;
const GRID_COLOR = '#e5eaf4';
const AXIS_COLOR = '#94a3b8';
const AXIS_COLORS = {
  x: '#ef4444',
  y: '#16a34a',
  z: '#2563eb',
};

/** Красивый шаг сетки: 1/2/5·10^k, близкий к raw. */
function niceStep(raw) {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  let mult = 1;
  if (norm > 5) mult = 10;
  else if (norm > 2) mult = 5;
  else if (norm > 1) mult = 2;
  return mult * mag;
}

export class ProjectionView {
  /**
   * @param {HTMLCanvasElement|null} canvas
   * @param {'xy'|'xz'|'yz'} planeId
   */
  constructor(canvas, planeId) {
    this.canvas = canvas || null;
    this.plane = PROJECTION_PLANE_MAP[planeId] || null;
    this.planeId = planeId;
    this.ctx = canvas ? canvas.getContext('2d') : null;

    this.lastSnapshot = null;
    this._resize = this._resize.bind(this);
    this.resize = this.resize.bind(this);

    if (!this.canvas || !this.ctx) return;

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.canvas);
    } else if (typeof window !== 'undefined') {
      this._onWindowResize = () => this.resize();
      window.addEventListener('resize', this._onWindowResize);
    }
    this.resize();
  }

  _resize() {
    this.resize();
  }

  resize() {
    if (!this.canvas) return;
    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    const dpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    const width = Math.round(cssWidth * dpr);
    const height = Math.round(cssHeight * dpr);
    const changed = width !== this.canvas.width || height !== this.canvas.height;
    if (changed) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (changed || this.lastSnapshot) this.renderLast();
  }

  renderLast() {
    if (this.lastSnapshot) this.render(this.lastSnapshot);
  }

  render(snapshot) {
    if (!this.canvas || !this.ctx || !snapshot || !this.plane) return;
    this.lastSnapshot = snapshot;

    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;

    const points = (snapshot.projections && snapshot.projections[this.planeId]) || [];
    const basePoints = (snapshot.baseProjections && snapshot.baseProjections[this.planeId]) || [];
    const showBase = Boolean(snapshot.showOriginal && snapshot.hasTransform);

    const used = showBase ? [...points, ...basePoints] : points;
    let maxAbs = 0;
    for (const [u, v] of used) {
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      maxAbs = Math.max(maxAbs, Math.abs(u), Math.abs(v));
    }
    const extent = Math.max(MIN_EXTENT, maxAbs * 1.08);

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#fbfcff';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const cx = cssWidth / 2;
    const cy = cssHeight / 2;
    const scale = (Math.min(cssWidth, cssHeight) * 0.5 * 0.86) / extent;
    const toScreen = ([u, v]) => [cx + u * scale, cy - v * scale];

    // Сетка.
    const step = niceStep(extent / 5);
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID_COLOR;
    ctx.beginPath();
    for (let t = -extent; t <= extent + 1e-9; t += step) {
      const x = cx + t * scale;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssHeight);

      const y = cy - t * scale;
      ctx.moveTo(0, y);
      ctx.lineTo(cssWidth, y);
    }
    ctx.stroke();
    ctx.restore();

    // Оси координат через ноль.
    ctx.save();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = AXIS_COLOR;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(cssWidth, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cssHeight);
    ctx.stroke();
    ctx.restore();

    // Исходный каркас пунктиром.
    if (showBase && basePoints.length && snapshot.edges) {
      ctx.save();
      ctx.strokeStyle = 'rgba(100, 116, 139, .55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a, b] of snapshot.edges) {
        const pa0 = basePoints[a];
        const pb0 = basePoints[b];
        if (!pa0 || !pb0) continue;
        const pa = toScreen(pa0);
        const pb = toScreen(pb0);
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Преобразованный каркас.
    if (points.length && snapshot.edges) {
      const screen = points.map(toScreen);
      ctx.save();
      ctx.strokeStyle = '#2f6bff';
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a, b] of snapshot.edges) {
        const pa = screen[a];
        const pb = screen[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();

      for (const [x, y] of screen) {
        ctx.beginPath();
        ctx.arc(x, y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = '#1f53d8';
        ctx.stroke();
      }
      ctx.restore();
    }

    // Подписи: заголовок и буквы осей.
    ctx.save();
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#64748b';
    ctx.fillText(this.plane.title, 9, 8);

    ctx.font = `700 12px ${FONT}`;
    // Горизонтальная ось — внизу справа.
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = AXIS_COLORS[this.plane.horizontal] || '#33415c';
    ctx.fillText(this.plane.horizontal, cssWidth - 8, cssHeight - 6);

    // Вертикальная ось — вверху слева (ниже заголовка).
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = AXIS_COLORS[this.plane.vertical] || '#33415c';
    ctx.fillText(this.plane.vertical, 9, 24);
    ctx.restore();
  }
}
