export const CHART_PALETTE = Object.freeze([
  '#2f6bff',
  '#0f9d8c',
  '#f59e0b',
  '#7c3aed',
  '#dc2626',
  '#0891b2',
]);

const XML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeXml(value) {
  return String(value === null || value === undefined ? '' : value).replace(
    /[&<>"']/g,
    (ch) => XML_ESCAPES[ch],
  );
}

export function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs < 1e-4) {
    return value
      .toExponential(2)
      .replace(/\.?0+e/, 'e')
      .replace('e+', 'e');
  }
  if (Number.isInteger(value)) return String(value);
  const rounded = Number(value.toPrecision(6));
  if (Number.isInteger(rounded)) return String(rounded);
  return String(rounded);
}

export function injectSvg(container, svgString) {
  if (!container) return false;
  if (typeof container !== 'object' && typeof container !== 'function') return false;
  if (!('innerHTML' in container)) return false;
  try {
    container.innerHTML = svgString;
    return true;
  } catch (_error) {
    return false;
  }
}

function round2(value) {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function sanitizeSize(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function labelOf(value) {
  return value === null || value === undefined ? '' : String(value);
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function makeFormatter(candidate) {
  const fn = typeof candidate === 'function' ? candidate : null;
  return (value) => {
    if (fn) {
      try {
        const result = fn(value);
        if (result !== undefined && result !== null) return String(result);
      } catch (_error) {
        return formatNumber(value);
      }
    }
    return formatNumber(value);
  };
}

function clampTickCount(value) {
  const count = finiteNumber(value) ? Math.floor(value) : 5;
  return Math.min(20, Math.max(2, count));
}

function niceTicks(min, max, count) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [min];
  const span = max - min;
  const rawStep = span / clampTickCount(count);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let step;
  if (normalized <= 1) step = magnitude;
  else if (normalized <= 2) step = 2 * magnitude;
  else if (normalized <= 5) step = 5 * magnitude;
  else step = 10 * magnitude;

  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let i = 0; i < 200; i += 1) {
    const tick = start + i * step;
    if (tick > max + step * 1e-9) break;
    ticks.push(Number(tick.toPrecision(12)));
  }
  if (ticks.length === 0) ticks.push(min, max);
  return ticks;
}

function extent(values) {
  let min = Infinity;
  let max = -Infinity;
  let has = false;
  for (const value of values) {
    if (!finiteNumber(value)) continue;
    has = true;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max, has };
}

function resolveDomain(data, optMin, optMax) {
  const hasMin = finiteNumber(optMin);
  const hasMax = finiteNumber(optMax);
  let min = hasMin ? optMin : data.has ? data.min : 0;
  let max = hasMax ? optMax : data.has ? data.max : 1;

  if (!hasMin && !hasMax && data.has && min !== max) {
    const pad = (max - min) * 0.05;
    min -= pad;
    max += pad;
  }

  if (!Number.isFinite(min)) min = 0;
  if (!Number.isFinite(max)) max = 1;

  if (max <= min) {
    const base = Math.max(Math.abs(min), Math.abs(max), 1);
    if (min === max) {
      min -= base * 0.5;
      max += base * 0.5;
    } else {
      const swap = min;
      min = max;
      max = swap;
    }
  }
  return { min, max };
}

function layoutOf(config, title) {
  const width = sanitizeSize(config.width, 520);
  const height = sanitizeSize(config.height, 300);
  const left = 56;
  const right = 16;
  const top = title ? 34 : 16;
  const bottom = 44;
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    plotX: left,
    plotY: top,
    plotW: Math.max(1, width - left - right),
    plotH: Math.max(1, height - top - bottom),
  };
}

function colorOf(series, index) {
  if (series && typeof series.color === 'string' && series.color.trim()) return series.color.trim();
  return CHART_PALETTE[index % CHART_PALETTE.length];
}

function ariaLabel(title, labels) {
  const names = labels.filter((label) => label && label.length > 0);
  const base = title || 'График';
  if (names.length === 0) return base;
  return `${base}${title ? ': ' : ' '}${names.join(', ')}`;
}

function svgOpen(lay, aria) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round2(lay.width)} ${round2(lay.height)}" width="100%" height="auto" role="img" preserveAspectRatio="xMidYMid meet" aria-label="${escapeXml(aria)}" font-family="${FONT_STACK}">`;
}

function textEl(x, y, content, options) {
  const opts = options || {};
  let attrs = '';
  if (opts.anchor) attrs += ` text-anchor="${opts.anchor}"`;
  if (opts.fill) attrs += ` fill="${opts.fill}"`;
  if (opts.size) attrs += ` font-size="${opts.size}"`;
  if (opts.weight) attrs += ` font-weight="${opts.weight}"`;
  return `<text x="${round2(x)}" y="${round2(y)}"${attrs}>${escapeXml(content)}</text>`;
}

function estimateTextWidth(text, size) {
  return labelOf(text).length * size * 0.56;
}

function buildLegend(series, lay) {
  if (series.length === 0) return '';
  const gap = 14;
  const swatchWidth = 18;
  const swatchGap = 6;
  const fontSize = 11;
  const widths = series.map(
    (item) => swatchWidth + swatchGap + estimateTextWidth(item.label, fontSize) + gap,
  );
  const total = widths.reduce((sum, value) => sum + value, 0);
  let x = Math.max(lay.plotX, lay.width - lay.right - total);
  const y = lay.plotY + 13;
  const parts = [];
  for (let i = 0; i < series.length; i += 1) {
    const item = series[i];
    parts.push(
      `<line x1="${round2(x)}" y1="${round2(y - 4)}" x2="${round2(x + swatchWidth)}" y2="${round2(y - 4)}" stroke="${escapeXml(item.color)}" stroke-width="2" stroke-linecap="round"/>`,
    );
    parts.push(
      textEl(x + swatchWidth + swatchGap, y, item.label, { size: fontSize, fill: '#374151' }),
    );
    x += widths[i];
  }
  return `<g>${parts.join('')}</g>`;
}

function gridLine(x1, y1, x2, y2) {
  return `<line x1="${round2(x1)}" y1="${round2(y1)}" x2="${round2(x2)}" y2="${round2(y2)}" stroke="#e5e7eb" stroke-width="1"/>`;
}

function axisLine(x1, y1, x2, y2) {
  return `<line x1="${round2(x1)}" y1="${round2(y1)}" x2="${round2(x2)}" y2="${round2(y2)}" stroke="#9ca3af" stroke-width="1"/>`;
}

function emptyText(lay) {
  return textEl(lay.plotX + lay.plotW / 2, lay.plotY + lay.plotH / 2, 'нет данных', {
    anchor: 'middle',
    size: 14,
    fill: '#6b7280',
  });
}

function axisLabels(config, lay) {
  const parts = [];
  if (config.xLabel) {
    parts.push(
      textEl(lay.plotX + lay.plotW / 2, lay.height - 8, labelOf(config.xLabel), {
        anchor: 'middle',
        size: 12,
        fill: '#374151',
      }),
    );
  }
  if (config.yLabel) {
    parts.push(
      `<text x="0" y="0" transform="translate(14 ${round2(lay.plotY + lay.plotH / 2)}) rotate(-90)" text-anchor="middle" font-size="12" fill="#374151">${escapeXml(labelOf(config.yLabel))}</text>`,
    );
  }
  return parts;
}

function titleEl(lay, title) {
  if (!title) return '';
  return textEl(lay.width / 2, 20, title, {
    anchor: 'middle',
    size: 16,
    weight: 600,
    fill: '#111827',
  });
}

export function lineChart(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const title = labelOf(cfg.title);
  const lay = layoutOf(cfg, title);
  const formatX = makeFormatter(cfg.formatX);
  const formatY = makeFormatter(cfg.formatY);
  const series = Array.isArray(cfg.series)
    ? cfg.series.filter((item) => item && typeof item === 'object')
    : [];

  const xs = [];
  const ys = [];
  const prepared = series.map((item, index) => {
    const rawPoints = Array.isArray(item.points) ? item.points : [];
    const points = [];
    for (const point of rawPoints) {
      if (!point || !finiteNumber(point.x) || !finiteNumber(point.y)) continue;
      points.push({ x: point.x, y: point.y });
      xs.push(point.x);
      ys.push(point.y);
    }
    points.sort((a, b) => a.x - b.x);
    return {
      label: labelOf(item.label),
      color: colorOf(item, index),
      dashed: item.dashed === true,
      markers: item.markers !== false,
      points,
    };
  });

  const xDomain = resolveDomain(extent(xs), cfg.xMin, cfg.xMax);
  const yDomain = resolveDomain(extent(ys), cfg.yMin, cfg.yMax);
  const xSpan = xDomain.max - xDomain.min;
  const ySpan = yDomain.max - yDomain.min;

  const sx = (value) => lay.plotX + ((value - xDomain.min) / xSpan) * lay.plotW;
  const sy = (value) => lay.plotY + lay.plotH - ((value - yDomain.min) / ySpan) * lay.plotH;

  const aria = ariaLabel(title, prepared.map((item) => item.label));
  const parts = [svgOpen(lay, aria)];
  const titleMarkup = titleEl(lay, title);
  if (titleMarkup) parts.push(titleMarkup);

  const xTicks = niceTicks(xDomain.min, xDomain.max, cfg.xTicks);
  const yTicks = niceTicks(yDomain.min, yDomain.max, cfg.yTicks);

  for (const tick of xTicks) {
    const px = sx(tick);
    parts.push(gridLine(px, lay.plotY, px, lay.plotY + lay.plotH));
  }
  for (const tick of yTicks) {
    const py = sy(tick);
    parts.push(gridLine(lay.plotX, py, lay.plotX + lay.plotW, py));
  }

  parts.push(axisLine(lay.plotX, lay.plotY, lay.plotX, lay.plotY + lay.plotH));
  parts.push(axisLine(lay.plotX, lay.plotY + lay.plotH, lay.plotX + lay.plotW, lay.plotY + lay.plotH));

  for (const item of prepared) {
    if (item.points.length >= 2) {
      const pointString = item.points
        .map((point) => `${round2(sx(point.x))},${round2(sy(point.y))}`)
        .join(' ');
      const dash = item.dashed ? ' stroke-dasharray="5 4"' : '';
      parts.push(
        `<polyline points="${pointString}" fill="none" stroke="${escapeXml(item.color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${dash}/>`,
      );
    }
    if (item.markers) {
      for (const point of item.points) {
        parts.push(
          `<circle cx="${round2(sx(point.x))}" cy="${round2(sy(point.y))}" r="3" fill="${escapeXml(item.color)}"/>`,
        );
      }
    }
  }

  for (const tick of xTicks) {
    parts.push(
      textEl(sx(tick), lay.plotY + lay.plotH + 16, formatX(tick), {
        anchor: 'middle',
        size: 11,
        fill: '#4b5563',
      }),
    );
  }
  for (const tick of yTicks) {
    parts.push(
      textEl(lay.plotX - 8, sy(tick) + 4, formatY(tick), {
        anchor: 'end',
        size: 11,
        fill: '#4b5563',
      }),
    );
  }

  parts.push(...axisLabels(cfg, lay));

  const totalPoints = prepared.reduce((sum, item) => sum + item.points.length, 0);
  if (totalPoints === 0) parts.push(emptyText(lay));

  parts.push(buildLegend(prepared, lay));
  parts.push('</svg>');
  return parts.join('');
}

function truncateLabel(text, maxChars) {
  const value = labelOf(text);
  if (value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(1, maxChars - 1))}…`;
}

export function barChart(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const title = labelOf(cfg.title);
  const lay = layoutOf(cfg, title);
  const formatY = makeFormatter(cfg.formatY);
  const categories = Array.isArray(cfg.categories) ? cfg.categories.map(labelOf) : [];
  const series = Array.isArray(cfg.series)
    ? cfg.series.filter((item) => item && typeof item === 'object')
    : [];

  const prepared = series.map((item, index) => ({
    label: labelOf(item.label),
    color: colorOf(item, index),
    values: Array.isArray(item.values) ? item.values : [],
  }));

  let dataMin = Infinity;
  let dataMax = -Infinity;
  let hasData = false;
  for (const item of prepared) {
    for (const value of item.values) {
      if (!finiteNumber(value)) continue;
      hasData = true;
      if (value < dataMin) dataMin = value;
      if (value > dataMax) dataMax = value;
    }
  }

  let yMinValue = finiteNumber(cfg.yMin) ? cfg.yMin : hasData ? Math.min(0, dataMin) : 0;
  let yMaxValue = finiteNumber(cfg.yMax) ? cfg.yMax : hasData ? Math.max(0, dataMax) : 1;
  if (yMaxValue <= yMinValue && hasData && dataMin === 0 && dataMax === 0) {
    yMaxValue = 1;
  }
  const yDomain = resolveDomain({ min: 0, max: 0, has: false }, yMinValue, yMaxValue);
  const ySpan = yDomain.max - yDomain.min;
  const sy = (value) => lay.plotY + lay.plotH - ((value - yDomain.min) / ySpan) * lay.plotH;

  const aria = ariaLabel(title, prepared.map((item) => item.label));
  const parts = [svgOpen(lay, aria)];
  const titleMarkup = titleEl(lay, title);
  if (titleMarkup) parts.push(titleMarkup);

  const yTicks = niceTicks(yDomain.min, yDomain.max, cfg.yTicks);
  for (const tick of yTicks) {
    const py = sy(tick);
    parts.push(gridLine(lay.plotX, py, lay.plotX + lay.plotW, py));
  }

  parts.push(axisLine(lay.plotX, lay.plotY, lay.plotX, lay.plotY + lay.plotH));
  parts.push(axisLine(lay.plotX, lay.plotY + lay.plotH, lay.plotX + lay.plotW, lay.plotY + lay.plotH));

  const empty = categories.length === 0 || prepared.length === 0;
  if (!empty) {
    const categoryCount = categories.length;
    const seriesCount = prepared.length;
    const groupWidth = lay.plotW / categoryCount;
    const padding = groupWidth * 0.15;
    const usable = Math.max(0, groupWidth - padding * 2);
    const slot = usable / seriesCount;
    const barWidth = Math.max(0.5, slot * 0.9);
    const baselineValue = Math.min(Math.max(0, yDomain.min), yDomain.max);

    for (let c = 0; c < categoryCount; c += 1) {
      for (let s = 0; s < seriesCount; s += 1) {
        const value = prepared[s].values[c];
        if (!finiteNumber(value)) continue;
        const topValue = Math.max(value, baselineValue);
        const bottomValue = Math.min(value, baselineValue);
        const top = sy(topValue);
        const bottom = sy(bottomValue);
        const height = Math.max(0, bottom - top);
        const x = lay.plotX + c * groupWidth + padding + s * slot + (slot - barWidth) / 2;
        parts.push(
          `<rect x="${round2(x)}" y="${round2(top)}" width="${round2(barWidth)}" height="${round2(height)}" fill="${escapeXml(prepared[s].color)}"/>`,
        );
      }
    }

    const maxChars = Math.max(3, Math.floor((groupWidth - 4) / (11 * 0.56)));
    for (let c = 0; c < categoryCount; c += 1) {
      parts.push(
        textEl(
          lay.plotX + c * groupWidth + groupWidth / 2,
          lay.plotY + lay.plotH + 16,
          truncateLabel(categories[c], maxChars),
          { anchor: 'middle', size: 11, fill: '#4b5563' },
        ),
      );
    }
  }

  for (const tick of yTicks) {
    parts.push(
      textEl(lay.plotX - 8, sy(tick) + 4, formatY(tick), {
        anchor: 'end',
        size: 11,
        fill: '#4b5563',
      }),
    );
  }

  parts.push(...axisLabels(cfg, lay));

  if (empty) parts.push(emptyText(lay));

  parts.push(buildLegend(prepared, lay));
  parts.push('</svg>');
  return parts.join('');
}
