// Отрисовка трёхмерной каркасной сцены (лабораторная работа 6, часть 6a)
// на canvas 2D. Модуль не зависит от модели: получает готовый snapshot.

import { orbitPoint } from '../core/projection.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const GRID_EXTENT = 6;
const GRID_STEP = 1;
const AXIS_LENGTH = 5;
const NEGATIVE_AXIS_LENGTH = 1.2;
const RAD = Math.PI / 180;

const FONT_COLOR = '#162033';
const GRID_COLOR = '#e5eaf4';
const AXIS_COLORS = {
  x: '#ef4444',
  y: '#16a34a',
  z: '#2563eb',
};

export class SceneView {
  /**
   * @param {HTMLCanvasElement|null} canvas
   * @param {{onViewChange?: (partial: {yawDeg?: number, pitchDeg?: number}) => void}} [handlers]
   */
  constructor(canvas, handlers = {}) {
    this.canvas = canvas || null;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.handlers = handlers && typeof handlers === 'object' ? handlers : {};

    this.lastSnapshot = null;
    this.lastView = null;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.dpr = 1;

    this._drag = null;
    this._emitView = this._emitView.bind(this);

    if (!this.canvas || !this.ctx) return;

    this._bindPointer();
    this._bindKeyboard();
    this._bindResize();
    this.resize();
  }

  /* --------------------------- размеры и HiDPI --------------------------- */

  _bindResize() {
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.canvas);
    } else if (typeof window !== 'undefined') {
      this._onWindowResize = () => this.resize();
      window.addEventListener('resize', this._onWindowResize);
    }
  }

  resize() {
    if (!this.canvas) return;
    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    const dpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));

    const width = Math.round(cssWidth * dpr);
    const height = Math.round(cssHeight * dpr);
    const changed = width !== this.canvas.width || height !== this.canvas.height;

    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.dpr = dpr;

    if (changed) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (changed || this.lastSnapshot) this.renderLast();
  }

  renderLast() {
    if (this.lastSnapshot) this.render(this.lastSnapshot);
  }

  /* ------------------------------ события ------------------------------- */

  _emitView(partial) {
    const base = this.lastView ? { ...this.lastView } : { yawDeg: -28, pitchDeg: 16, cameraDistance: 18 };
    this.lastView = { ...base, ...partial };
    if (typeof this.handlers.onViewChange === 'function') {
      this.handlers.onViewChange(partial);
    }
  }

  _bindPointer() {
    const c = this.canvas;

    this._onPointerDown = (event) => {
      if (!this.lastView) return;
      if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
      this._drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startView: { ...this.lastView },
      };
      try { c.setPointerCapture(event.pointerId); } catch (err) { /* не критично */ }
      c.classList.add('dragging');
      if (typeof event.preventDefault === 'function') event.preventDefault();
    };

    this._onPointerMove = (event) => {
      if (!this._drag || event.pointerId !== this._drag.pointerId) return;
      const dx = event.clientX - this._drag.startX;
      const dy = event.clientY - this._drag.startY;
      this._emitView({
        yawDeg: this._drag.startView.yawDeg + dx * 0.4,
        pitchDeg: this._drag.startView.pitchDeg + dy * 0.4,
      });
    };

    this._onPointerUp = (event) => {
      if (!this._drag || event.pointerId !== this._drag.pointerId) return;
      const { pointerId } = this._drag;
      this._drag = null;
      try { c.releasePointerCapture(pointerId); } catch (err) { /* уже отпущен */ }
      c.classList.remove('dragging');
    };

    c.addEventListener('pointerdown', this._onPointerDown);
    c.addEventListener('pointermove', this._onPointerMove);
    c.addEventListener('pointerup', this._onPointerUp);
    c.addEventListener('pointercancel', this._onPointerUp);
  }

  _bindKeyboard() {
    const c = this.canvas;
    this._onKeyDown = (event) => {
      if (!this.lastView) return;
      let partial = null;
      switch (event.key) {
        case 'ArrowLeft':
          partial = { yawDeg: this.lastView.yawDeg - 5 };
          break;
        case 'ArrowRight':
          partial = { yawDeg: this.lastView.yawDeg + 5 };
          break;
        case 'ArrowUp':
          partial = { pitchDeg: this.lastView.pitchDeg + 5 };
          break;
        case 'ArrowDown':
          partial = { pitchDeg: this.lastView.pitchDeg - 5 };
          break;
        default:
          return;
      }
      event.preventDefault();
      this._emitView(partial);
    };
    c.addEventListener('keydown', this._onKeyDown);
  }

  /* ------------------------------ отрисовка ----------------------------- */

  /**
   * @param {object} snapshot данные модели
   */
  render(snapshot) {
    if (!this.canvas || !this.ctx || !snapshot) return;
    this.lastSnapshot = snapshot;
    if (snapshot.view) this.lastView = { ...snapshot.view };

    const cssWidth = this.canvas.clientWidth;
    const cssHeight = this.canvas.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = Math.max(1, Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    if (this.cssWidth !== cssWidth || this.cssHeight !== cssHeight || this.dpr !== dpr) {
      this.cssWidth = cssWidth;
      this.cssHeight = cssHeight;
      this.dpr = dpr;
    }
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = '#fbfcff';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const view = snapshot.view || { yawDeg: -28, pitchDeg: 16, cameraDistance: 18 };
    const yaw = (view.yawDeg || 0) * RAD;
    const pitch = (view.pitchDeg || 0) * RAD;
    const D = Number.isFinite(view.cameraDistance) && view.cameraDistance > 0 ? view.cameraDistance : 18;

    const cx = cssWidth / 2;
    const cy = cssHeight / 2;
    const scale = Math.min(cssWidth, cssHeight) * 0.072;

    const project = (point) => {
      const [vx, vy, vz] = orbitPoint(point, yaw, pitch);
      const factor = D / Math.max(0.1, D - vz);
      return [cx + vx * factor * scale, cy - vy * factor * scale];
    };

    // Сетка на плоскости z = 0.
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID_COLOR;
    ctx.beginPath();
    for (let t = -GRID_EXTENT; t <= GRID_EXTENT; t += GRID_STEP) {
      const a = project([t, -GRID_EXTENT, 0]);
      const b = project([t, GRID_EXTENT, 0]);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);

      const c = project([-GRID_EXTENT, t, 0]);
      const d = project([GRID_EXTENT, t, 0]);
      ctx.moveTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]);
    }
    ctx.stroke();
    ctx.restore();

    // Оси координат.
    this._drawAxis(project, [1, 0, 0], 'x', AXIS_LENGTH, NEGATIVE_AXIS_LENGTH);
    this._drawAxis(project, [0, 1, 0], 'y', AXIS_LENGTH, NEGATIVE_AXIS_LENGTH);
    this._drawAxis(project, [0, 0, 1], 'z', AXIS_LENGTH, NEGATIVE_AXIS_LENGTH);

    // Исходный каркас пунктиром.
    if (snapshot.showOriginal && snapshot.hasTransform && snapshot.baseVertices) {
      ctx.save();
      ctx.strokeStyle = 'rgba(100, 116, 139, .55)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a, b] of snapshot.edges) {
        const pa = project(snapshot.baseVertices[a]);
        const pb = project(snapshot.baseVertices[b]);
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Преобразованный каркас.
    if (snapshot.transformedVertices && snapshot.edges) {
      const screen = snapshot.transformedVertices.map(project);

      ctx.save();
      ctx.strokeStyle = '#2f6bff';
      ctx.lineWidth = 2.2;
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
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#1f53d8';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawAxis(project, dir, name, positiveLength, negativeLength) {
    const ctx = this.ctx;
    const color = AXIS_COLORS[name];
    const origin = project([0, 0, 0]);
    const positive = project(dir.map((v) => v * positiveLength));
    const negative = project(dir.map((v) => -v * negativeLength));

    ctx.save();
    // Отрицательная полуось — короче и бледнее.
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(origin[0], origin[1]);
    ctx.lineTo(negative[0], negative[1]);
    ctx.stroke();

    // Положительная полуось.
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(origin[0], origin[1]);
    ctx.lineTo(positive[0], positive[1]);
    ctx.stroke();

    this._drawArrowHead(origin, positive, color);
    this._drawAxisLabel(positive, name, color);
    ctx.restore();
  }

  _drawArrowHead(from, to, color) {
    const ctx = this.ctx;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const ux = dx / len;
    const uy = dy / len;
    const size = 9;
    const wing = 4.2;
    const bx = to[0] - ux * size;
    const by = to[1] - uy * size;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(bx - uy * wing, by + ux * wing);
    ctx.lineTo(bx + uy * wing, by - ux * wing);
    ctx.closePath();
    ctx.fill();
  }

  _drawAxisLabel(point, name, color) {
    const ctx = this.ctx;
    const dx = point[0] - this.cssWidth / 2;
    const dy = point[1] - this.cssHeight / 2;
    const len = Math.hypot(dx, dy) || 1;
    const offset = 14;
    const x = point[0] + (dx / len) * offset;
    const y = point[1] + (dy / len) * offset;

    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(251, 252, 255, .9)';
    ctx.strokeText(name.toUpperCase(), x, y);
    ctx.fillStyle = color;
    ctx.fillText(name.toUpperCase(), x, y);
  }
}
