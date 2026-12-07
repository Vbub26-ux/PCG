/**
 * Отрисовка виртуального растра на canvas.
 *
 * Алгоритмы никогда не вызывают canvas-примитивы: painter только читает
 * VirtualGrid через forEachFilled() и рисует увеличенные клетки, сетку,
 * оси, подписи, легенду и подсветку курсора.
 */

const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_STACK = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function hexToRgb(hex) {
  const value = String(hex || '#2f6bff').replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((part) => part + part).join('')
    : value.padEnd(6, '0').slice(0, 6);
  const number = Number.parseInt(normalized, 16);
  if (!Number.isFinite(number)) return { r: 47, g: 107, b: 255 };
  return {
    r: (number >> 16) & 255,
    g: (number >> 8) & 255,
    b: number & 255,
  };
}

function niceStep(payload, zoom) {
  const candidates = [1, 2, 5, 10, 20, 50, 100];
  for (const candidate of candidates) {
    if (candidate * zoom >= 44) return candidate;
  }
  return 100;
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function haloText(ctx, text, x, y, options = {}) {
  const {
    font = `11px ${FONT_STACK}`,
    fill = '#334155',
    halo = 'rgba(255, 255, 255, .92)',
    align = 'left',
    baseline = 'middle',
    haloWidth = 3,
  } = options;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (halo) {
    ctx.lineWidth = haloWidth;
    ctx.strokeStyle = halo;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export class GridPainter {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Document} [doc]
   */
  constructor(canvas, doc) {
    if (!canvas) throw new Error('GridPainter требует canvas');
    this.canvas = canvas;
    this.doc = doc || canvas.ownerDocument;
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) throw new Error('Canvas 2D недоступен в этом браузере');
    this.payload = null;
    this.options = {
      zoom: 20,
      showGrid: true,
      showAxes: true,
      showLabels: true,
      hover: null,
    };
    this.hover = null;
    this.metrics = null;
  }

  /**
   * @param {object} payload результат RasterModel.build()
   * @param {object} [options] { zoom, showGrid, showAxes, showLabels, hover }
   */
  render(payload, options = {}) {
    if (!payload || !payload.grid) return;
    this.payload = payload;
    this.options = {
      zoom: clamp(Math.round(Number(options.zoom) || 20), 10, 40),
      showGrid: options.showGrid !== false,
      showAxes: options.showAxes !== false,
      showLabels: options.showLabels !== false,
      hover: options.hover || null,
    };
    this.hover = this.options.hover;
    this._layout();
    this._resize();
    this._draw();
    this.canvas.setAttribute(
      'aria-label',
      `Виртуальный растр ${payload.width} на ${payload.height}. ${payload.algorithm.label}: ${payload.stats.filled} заполненных пикселей.`,
    );
  }

  /** @param {{inside: boolean, gx?: number, gy?: number, worldX?: number, worldY?: number}|null} hover */
  setHover(hover) {
    this.hover = hover;
    this.options = { ...this.options, hover };
    if (!this.payload || !this.metrics || !this.ctx) return;
    this._draw();
  }

  _layout() {
    const payload = this.payload;
    const zoom = this.options.zoom;
    const pad = { left: 48, right: 26, top: 58, bottom: 44 };
    const rasterWidth = payload.width * zoom;
    const rasterHeight = payload.height * zoom;
    this.metrics = {
      zoom,
      pad,
      rasterWidth,
      rasterHeight,
      cssWidth: pad.left + rasterWidth + pad.right,
      cssHeight: pad.top + rasterHeight + pad.bottom,
      dpr: 1,
    };
  }

  _resize() {
    const view = this.doc && this.doc.defaultView ? this.doc.defaultView : null;
    const dpr = Math.min(Math.max(Number(view && view.devicePixelRatio) || 1, 1), 2.5);
    const { cssWidth, cssHeight } = this.metrics;
    this.metrics.dpr = dpr;
    const pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    const pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
  }

  _draw() {
    const ctx = this.ctx;
    const payload = this.payload;
    const options = this.options;
    if (!ctx || !payload || !this.metrics) return;

    const { zoom, pad, rasterWidth, rasterHeight, cssWidth, cssHeight, dpr } = this.metrics;
    const left = pad.left;
    const top = pad.top;
    const right = left + rasterWidth;
    const bottom = top + rasterHeight;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const pageGradient = ctx.createLinearGradient(0, 0, 0, cssHeight);
    pageGradient.addColorStop(0, '#ffffff');
    pageGradient.addColorStop(1, '#f7faff');
    ctx.fillStyle = pageGradient;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(left, top, rasterWidth, rasterHeight);

    const color = hexToRgb(payload.algorithm.color);
    payload.grid.forEachFilled((gx, gy, intensity) => {
      const screenX = left + gx * zoom;
      const screenY = top + (payload.height - 1 - gy) * zoom;
      const alpha = clamp(0.14 + 0.86 * intensity, 0.14, 1);
      ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
      ctx.fillRect(screenX, screenY, zoom, zoom);
    });

    if (options.showGrid && zoom >= 10) {
      ctx.strokeStyle = 'rgba(100, 116, 139, .20)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let column = 0; column <= payload.width; column += 1) {
        const x = Math.round(left + column * zoom) + 0.5;
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
      }
      for (let row = 0; row <= payload.height; row += 1) {
        const y = Math.round(top + row * zoom) + 0.5;
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = '#c9d5e8';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, rasterWidth, rasterHeight);

    const axisX = left + (0 - payload.minX) * zoom + zoom / 2;
    const axisY = top + (payload.height - 1 + payload.minY) * zoom + zoom / 2;
    const step = niceStep(payload, zoom);

    if (options.showAxes) {
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(left, axisY);
      ctx.lineTo(right, axisY);
      ctx.moveTo(axisX, bottom);
      ctx.lineTo(axisX, top);
      ctx.stroke();
      this._drawArrow(ctx, right, axisY, 0);
      this._drawArrow(ctx, axisX, top, -Math.PI / 2);
      haloText(ctx, 'x', right + 4, axisY, {
        fill: '#1e293b',
        font: `700 12px ${FONT_STACK}`,
        align: 'left',
      });
      haloText(ctx, 'y', axisX, top - 6, {
        fill: '#1e293b',
        font: `700 12px ${FONT_STACK}`,
        align: 'center',
        baseline: 'bottom',
      });
    }

    if (options.showAxes) {
      ctx.strokeStyle = 'rgba(51, 65, 85, .55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const firstX = Math.ceil(payload.minX / step) * step;
      for (let worldX = firstX; worldX <= payload.maxX; worldX += step) {
        const cx = left + (worldX - payload.minX + 0.5) * zoom;
        ctx.moveTo(Math.round(cx) + 0.5, axisY - 3);
        ctx.lineTo(Math.round(cx) + 0.5, axisY + 3);
      }
      const firstY = Math.ceil(payload.minY / step) * step;
      for (let worldY = firstY; worldY <= payload.maxY; worldY += step) {
        const cy = top + (payload.height - 1 - (worldY - payload.minY) + 0.5) * zoom;
        ctx.moveTo(axisX - 3, Math.round(cy) + 0.5);
        ctx.lineTo(axisX + 3, Math.round(cy) + 0.5);
      }
      ctx.stroke();
    }

    if (options.showLabels) {
      ctx.strokeStyle = 'rgba(100, 116, 139, .38)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const firstX = Math.ceil(payload.minX / step) * step;
      for (let worldX = firstX; worldX <= payload.maxX; worldX += step) {
        const cx = Math.round(left + (worldX - payload.minX + 0.5) * zoom) + 0.5;
        ctx.moveTo(cx, bottom);
        ctx.lineTo(cx, bottom + 4);
      }
      const firstY = Math.ceil(payload.minY / step) * step;
      for (let worldY = firstY; worldY <= payload.maxY; worldY += step) {
        const cy = Math.round(top + (payload.height - 1 - (worldY - payload.minY) + 0.5) * zoom) + 0.5;
        ctx.moveTo(left - 4, cy);
        ctx.lineTo(left, cy);
      }
      ctx.stroke();

      ctx.font = `11px ${MONO_STACK}`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let worldX = firstX; worldX <= payload.maxX; worldX += step) {
        const cx = left + (worldX - payload.minX + 0.5) * zoom;
        ctx.fillText(String(worldX), cx, bottom + 8);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let worldY = firstY; worldY <= payload.maxY; worldY += step) {
        const cy = top + (payload.height - 1 - (worldY - payload.minY) + 0.5) * zoom;
        ctx.fillText(String(worldY), left - 8, cy);
      }
    }

    if (options.showAxes) {
      ctx.beginPath();
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.arc(axisX, axisY, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      haloText(ctx, 'O(0, 0)', axisX + 8, axisY - 10, {
        fill: '#92400e',
        font: `700 11px ${FONT_STACK}`,
        align: 'left',
        baseline: 'bottom',
      });
    }

    this._drawLegend(left, 10, payload, color);
    this._drawHover(left, top, zoom, payload);
  }

  _drawArrow(ctx, x, y, angle) {
    const size = 7;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.fillStyle = '#334155';
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size / 2);
    ctx.lineTo(-size, size / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawLegend(x, y, payload, color) {
    const ctx = this.ctx;
    const title = payload.algorithm.label;
    const subtitle = `1 клетка = 1 пиксель · ${payload.width} × ${payload.height}`;
    ctx.font = `700 12px ${FONT_STACK}`;
    const titleWidth = ctx.measureText(title).width;
    ctx.font = `11px ${MONO_STACK}`;
    const subtitleWidth = ctx.measureText(subtitle).width;
    const width = Math.max(titleWidth, subtitleWidth) + 44;
    const height = 42;
    const maxX = this.metrics.cssWidth - this.metrics.pad.right - width;
    const left = Math.min(x, Math.max(this.metrics.pad.left, maxX));

    ctx.save();
    roundedRect(ctx, left, y, width, height, 10);
    ctx.fillStyle = 'rgba(255, 255, 255, .94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201, 213, 232, .95)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = `rgb(${color.r}, ${color.g}, ${color.b})`;
    roundedRect(ctx, left + 10, y + 13, 15, 15, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, .16)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#162033';
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.fillText(title, left + 33, y + 7);
    ctx.fillStyle = '#64748b';
    ctx.font = `11px ${MONO_STACK}`;
    ctx.fillText(subtitle, left + 33, y + 23);
    ctx.restore();
  }

  _drawHover(left, top, zoom, payload) {
    const hover = this.hover;
    if (!hover || !hover.inside) return;
    const ctx = this.ctx;
    const gx = hover.gx;
    const gy = hover.gy;
    if (!Number.isInteger(gx) || !Number.isInteger(gy)) return;
    if (gx < 0 || gy < 0 || gx >= payload.width || gy >= payload.height) return;
    const x = left + gx * zoom;
    const y = top + (payload.height - 1 - gy) * zoom;

    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x + 1.5, y + 1.5, zoom - 3, zoom - 3);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(15, 23, 42, .08)';
    ctx.fillRect(x, y, zoom, zoom);

    const text = `(${hover.worldX}; ${hover.worldY})`;
    ctx.font = `700 11px ${MONO_STACK}`;
    const textWidth = ctx.measureText(text).width;
    const boxWidth = textWidth + 14;
    const boxHeight = 22;
    let boxX = x + zoom / 2 - boxWidth / 2;
    let boxY = y - boxHeight - 6;
    if (boxY < top + 2) boxY = y + zoom + 6;
    boxX = clamp(boxX, left + 2, left + payload.width * zoom - boxWidth - 2);
    boxY = clamp(boxY, top + 2, top + payload.height * zoom - boxHeight - 2);

    roundedRect(ctx, boxX, boxY, boxWidth, boxHeight, 7);
    ctx.fillStyle = 'rgba(15, 23, 42, .92)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, boxX + boxWidth / 2, boxY + boxHeight / 2 + 0.5);
    ctx.restore();
  }

  /**
   * Переводит координаты указателя (clientX/clientY) в мировую клетку.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @returns {{inside: boolean, gx?: number, gy?: number, worldX?: number, worldY?: number}}
   */
  clientToWorld(clientX, clientY) {
    if (!this.payload || !this.metrics) return { inside: false };
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { inside: false };
    const { zoom, pad, cssWidth, cssHeight } = this.metrics;
    const scaleX = cssWidth / rect.width;
    const scaleY = cssHeight / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    const localX = x - pad.left;
    const localY = y - pad.top;
    const payload = this.payload;
    if (localX < 0 || localY < 0 || localX >= payload.width * zoom || localY >= payload.height * zoom) {
      return { inside: false };
    }
    const gx = Math.floor(localX / zoom);
    const gyTop = Math.floor(localY / zoom);
    const gy = payload.height - 1 - gyTop;
    return {
      inside: true,
      gx,
      gy,
      worldX: payload.minX + gx,
      worldY: payload.minY + gy,
    };
  }
}

export default GridPainter;
