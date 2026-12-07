const DEFAULT_WIDTH = 820;
const DEFAULT_HEIGHT = 420;
const FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
const PALETTE = Object.freeze(['#0f766e', '#0e7490', '#1d4ed8', '#7c3aed', '#ea580c']);
const AXIS_COLOR = '#475569';
const GRID_COLOR = '#e2e8f0';
const TEXT_COLOR = '#0f172a';
const MUTED_COLOR = '#64748b';

export function escapeXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function asFinite(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asString(value) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function asDigits(value, fallback) {
  const parsed = asFinite(value);
  if (parsed === null) return fallback;
  return Math.max(0, Math.min(6, Math.trunc(parsed)));
}

function clampNumber(value, fallback, min, max) {
  const parsed = asFinite(value);
  if (parsed === null) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function safeColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value)
    ? value
    : fallback;
}

function formatNumber(value, digits) {
  if (value === null) return '—';
  const precision = asDigits(digits, 0);
  try {
    return value.toLocaleString('ru-RU', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
  } catch {
    return value.toFixed(precision);
  }
}

function coord(value) {
  return Number(value.toFixed(2));
}

function niceScale(maxValue, tickCount = 5) {
  const safeMax = asFinite(maxValue);
  const max = safeMax !== null && safeMax > 0 ? safeMax : 1;
  const target = Math.max(2, Math.min(10, Math.trunc(tickCount) || 5));
  const rough = max / target;
  const power = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / power;
  let stepBase = 10;
  if (normalized <= 1) stepBase = 1;
  else if (normalized <= 2) stepBase = 2;
  else if (normalized <= 2.5) stepBase = 2.5;
  else if (normalized <= 5) stepBase = 5;
  const step = stepBase * power;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let value = 0; value <= top + step * 0.5; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return { max: top, ticks };
}

function pickTicks(values, limit = 8) {
  const unique = [...new Set(values.filter((value) => asFinite(value) !== null))].sort((a, b) => a - b);
  if (unique.length <= limit) return unique;
  const result = [];
  for (let index = 0; index < limit; index += 1) {
    const sourceIndex = Math.round((index * (unique.length - 1)) / (limit - 1));
    result.push(unique[sourceIndex]);
  }
  return [...new Set(result)];
}

function layoutLegend(entries, width, rightMargin, leftMargin) {
  const items = [];
  const startX = leftMargin;
  let x = startX;
  let y = 46;
  let wraps = 0;
  entries.forEach((entry) => {
    const label = asString(entry.label);
    const itemWidth = 24 + Math.max(2, label.length) * 6.8;
    if (x > startX && x + itemWidth > width - rightMargin) {
      x = startX;
      y += 17;
      wraps += 1;
    }
    items.push(`<g><rect x="${coord(x)}" y="${coord(y - 9)}" width="16" height="4" rx="2" fill="${safeColor(entry.color, PALETTE[0])}"/><text x="${coord(x + 22)}" y="${coord(y - 4)}" font-size="11" fill="${MUTED_COLOR}">${escapeXml(label)}</text></g>`);
    x += itemWidth;
  });
  return { markup: items.join(''), top: 78 + wraps * 17 };
}

function emptyChartSvg({ title = '', width, height, message = 'Недостаточно данных для графика' }) {
  const w = clampNumber(width, DEFAULT_WIDTH, 320, 1600);
  const h = clampNumber(height, DEFAULT_HEIGHT, 260, 900);
  const label = swapText(title || message);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeXml(label)}" font-family="${FONT_STACK}" class="bench-chart-svg" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">`,
    `<rect width="${w}" height="${h}" fill="#ffffff"/>`,
    title ? `<text x="${coord(w / 2)}" y="${coord(h / 2 - 12)}" text-anchor="middle" font-size="16" font-weight="700" fill="${TEXT_COLOR}">${escapeXml(title)}</text>` : '',
    `<text x="${coord(w / 2)}" y="${coord(h / 2 + 14)}" text-anchor="middle" font-size="13" fill="${MUTED_COLOR}">${escapeXml(message)}</text>`,
    '</svg>',
  ].join('');
}

function swapText(value) {
  return asString(value) || 'График';
}

export function lineChartSvg(options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  const width = clampNumber(source.width, DEFAULT_WIDTH, 320, 1600);
  const height = clampNumber(source.height, DEFAULT_HEIGHT, 280, 900);
  const title = asString(source.title);
  const xLabel = asString(source.xLabel);
  const yLabel = asString(source.yLabel);
  const xDigits = asDigits(source.xDigits, 0);
  const yDigits = asDigits(source.yDigits, 2);

  const rawX = Array.isArray(source.xValues) ? source.xValues : [];
  const xValues = rawX.map(asFinite).filter((value) => value !== null);

  const rawSeries = Array.isArray(source.series) ? source.series : [];
  const series = [];
  rawSeries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const values = Array.isArray(entry.values) ? entry.values : [];
    if (!values.length) return;
    series.push({
      label: asString(entry.label) || `Серия ${index + 1}`,
      color: safeColor(entry.color, PALETTE[index % PALETTE.length]),
      values,
    });
  });

  if (!xValues.length || !series.length) {
    return emptyChartSvg({ title, width, height, message: 'Недостаточно данных для графика' });
  }

  const leftMargin = 78;
  const rightMargin = 28;
  const legend = layoutLegend(series, width, rightMargin, leftMargin);
  const topMargin = legend.top;
  const bottomMargin = 64;
  const plotWidth = Math.max(1, width - leftMargin - rightMargin);
  const plotHeight = Math.max(1, height - topMargin - bottomMargin);

  let maxY = 0;
  series.forEach((item) => {
    const limit = Math.min(xValues.length, item.values.length);
    for (let index = 0; index < limit; index += 1) {
      const value = asFinite(item.values[index]);
      if (value !== null && value > maxY) maxY = value;
    }
  });

  const scale = niceScale(maxY > 0 ? maxY : 1, 5);
  const xMin = Math.min(...xValues);
  const xMax = Math.max(...xValues);
  const xSpan = xMax - xMin;
  const xPos = (value) => (
    xSpan === 0
      ? leftMargin + plotWidth / 2
      : leftMargin + ((value - xMin) / xSpan) * plotWidth
  );
  const yPos = (value) => topMargin + plotHeight - (Math.max(0, value) / scale.max) * plotHeight;
  const plotBottom = topMargin + plotHeight;

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title || 'Линейный график')}" font-family="${FONT_STACK}" class="bench-chart-svg" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">`);
  parts.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  if (title) {
    parts.push(`<text x="${leftMargin}" y="26" font-size="16" font-weight="700" fill="${TEXT_COLOR}">${escapeXml(title)}</text>`);
  }
  parts.push(legend.markup);

  scale.ticks.forEach((tick) => {
    const y = coord(yPos(tick));
    parts.push(`<line x1="${leftMargin}" y1="${y}" x2="${leftMargin + plotWidth}" y2="${y}" stroke="${GRID_COLOR}" stroke-width="1"${tick === 0 ? '' : ' stroke-dasharray="4 4"'}/>`);
    parts.push(`<text x="${leftMargin - 12}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="11" fill="${MUTED_COLOR}">${escapeXml(formatNumber(tick, yDigits))}</text>`);
  });

  const ticks = pickTicks(xValues, 8);
  ticks.forEach((tick) => {
    const x = coord(xPos(tick));
    parts.push(`<line x1="${x}" y1="${topMargin}" x2="${x}" y2="${plotBottom}" stroke="${GRID_COLOR}" stroke-width="1" stroke-dasharray="3 5"/>`);
    const anchor = x < leftMargin + 18 ? 'start' : x > leftMargin + plotWidth - 18 ? 'end' : 'middle';
    parts.push(`<text x="${x}" y="${plotBottom + 20}" text-anchor="${anchor}" font-size="11" fill="${MUTED_COLOR}">${escapeXml(formatNumber(tick, xDigits))}</text>`);
  });

  parts.push(`<line x1="${leftMargin}" y1="${plotBottom}" x2="${leftMargin + plotWidth}" y2="${plotBottom}" stroke="${AXIS_COLOR}" stroke-width="1.4"/>`);
  parts.push(`<line x1="${leftMargin}" y1="${topMargin}" x2="${leftMargin}" y2="${plotBottom}" stroke="${AXIS_COLOR}" stroke-width="1.4"/>`);

  series.forEach((item) => {
    const points = [];
    const limit = Math.min(xValues.length, item.values.length);
    for (let index = 0; index < limit; index += 1) {
      const value = asFinite(item.values[index]);
      if (value === null) continue;
      points.push({
        x: xPos(xValues[index]),
        y: yPos(value),
        xValue: xValues[index],
        yValue: value,
      });
    }
    if (!points.length) return;
    const path = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${coord(point.x)} ${coord(point.y)}`)
      .join(' ');
    parts.push(`<path d="${path}" fill="none" stroke="${item.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
    points.forEach((point) => {
      const tooltip = `${item.label}: ${formatNumber(point.xValue, xDigits)} → ${formatNumber(point.yValue, yDigits)}`;
      parts.push(`<circle cx="${coord(point.x)}" cy="${coord(point.y)}" r="3.6" fill="${item.color}" stroke="#ffffff" stroke-width="1.4"><title>${escapeXml(tooltip)}</title></circle>`);
    });
  });

  if (yLabel) {
    parts.push(`<text transform="translate(20 ${coord(topMargin + plotHeight / 2)}) rotate(-90)" text-anchor="middle" font-size="12" fill="${AXIS_COLOR}">${escapeXml(yLabel)}</text>`);
  }
  if (xLabel) {
    parts.push(`<text x="${coord(leftMargin + plotWidth / 2)}" y="${height - 14}" text-anchor="middle" font-size="12" fill="${AXIS_COLOR}">${escapeXml(xLabel)}</text>`);
  }

  parts.push('</svg>');
  return parts.join('');
}

export function barChartSvg(options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  const width = clampNumber(source.width, DEFAULT_WIDTH, 320, 1600);
  const height = clampNumber(source.height, DEFAULT_HEIGHT, 300, 900);
  const title = asString(source.title);
  const xLabel = asString(source.xLabel);
  const yLabel = asString(source.yLabel);
  const yDigits = asDigits(source.yDigits, 2);
  const xDigits = asDigits(source.xDigits, 0);

  const labels = Array.isArray(source.labels) ? source.labels : [];
  const values = Array.isArray(source.values) ? source.values : [];
  const colors = Array.isArray(source.colors) ? source.colors : [];

  const bars = [];
  const count = Math.min(labels.length, values.length);
  for (let index = 0; index < count; index += 1) {
    const value = asFinite(values[index]);
    if (value === null) continue;
    bars.push({
      label: asString(labels[index]) || `#${index + 1}`,
      value,
      color: safeColor(colors[index], PALETTE[index % PALETTE.length]),
    });
  }

  if (!bars.length) {
    return emptyChartSvg({ title, width, height, message: 'Недостаточно данных для графика' });
  }

  const leftMargin = 78;
  const rightMargin = 28;
  const legend = layoutLegend(bars, width, rightMargin, leftMargin);
  const topMargin = legend.top;
  const bottomMargin = 66;
  const plotWidth = Math.max(1, width - leftMargin - rightMargin);
  const plotHeight = Math.max(1, height - topMargin - bottomMargin);
  const plotBottom = topMargin + plotHeight;

  let maxY = 0;
  bars.forEach((bar) => {
    if (bar.value > maxY) maxY = bar.value;
  });
  const scale = niceScale(maxY > 0 ? maxY : 1, 5);
  const yPos = (value) => topMargin + plotHeight - (Math.max(0, value) / scale.max) * plotHeight;

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title || 'Столбчатый график')}" font-family="${FONT_STACK}" class="bench-chart-svg" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block">`);
  parts.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  if (title) {
    parts.push(`<text x="${leftMargin}" y="26" font-size="16" font-weight="700" fill="${TEXT_COLOR}">${escapeXml(title)}</text>`);
  }
  parts.push(legend.markup);

  scale.ticks.forEach((tick) => {
    const y = coord(yPos(tick));
    parts.push(`<line x1="${leftMargin}" y1="${y}" x2="${leftMargin + plotWidth}" y2="${y}" stroke="${GRID_COLOR}" stroke-width="1"${tick === 0 ? '' : ' stroke-dasharray="4 4"'}/>`);
    parts.push(`<text x="${leftMargin - 12}" y="${y}" text-anchor="end" dominant-baseline="middle" font-size="11" fill="${MUTED_COLOR}">${escapeXml(formatNumber(tick, yDigits))}</text>`);
  });

  const step = plotWidth / bars.length;
  const barWidth = Math.min(124, Math.max(18, step * 0.56));
  bars.forEach((bar, index) => {
    const centerX = leftMargin + step * (index + 0.5);
    const x = centerX - barWidth / 2;
    const y = yPos(bar.value);
    const barHeight = Math.max(0, plotBottom - y);
    const tooltip = `${bar.label}: ${formatNumber(bar.value, yDigits)}`;
    parts.push(`<rect x="${coord(x)}" y="${coord(y)}" width="${coord(barWidth)}" height="${coord(barHeight)}" rx="4" fill="${bar.color}" opacity="0.9"><title>${escapeXml(tooltip)}</title></rect>`);
    if (barHeight > 2) {
      parts.push(`<text x="${coord(centerX)}" y="${coord(y - 7)}" text-anchor="middle" font-size="12" font-weight="600" fill="${TEXT_COLOR}">${escapeXml(formatNumber(bar.value, yDigits))}</text>`);
    } else {
      parts.push(`<text x="${coord(centerX)}" y="${coord(y - 7)}" text-anchor="middle" font-size="12" font-weight="600" fill="${MUTED_COLOR}">${escapeXml(formatNumber(bar.value, yDigits))}</text>`);
    }
    const label = bar.label.length > 18 ? `${bar.label.slice(0, 17)}…` : bar.label;
    parts.push(`<text x="${coord(centerX)}" y="${plotBottom + 20}" text-anchor="middle" font-size="11" fill="${AXIS_COLOR}">${escapeXml(label)}</text>`);
  });

  parts.push(`<line x1="${leftMargin}" y1="${plotBottom}" x2="${leftMargin + plotWidth}" y2="${plotBottom}" stroke="${AXIS_COLOR}" stroke-width="1.4"/>`);
  parts.push(`<line x1="${leftMargin}" y1="${topMargin}" x2="${leftMargin}" y2="${plotBottom}" stroke="${AXIS_COLOR}" stroke-width="1.4"/>`);

  if (yLabel) {
    parts.push(`<text transform="translate(20 ${coord(topMargin + plotHeight / 2)}) rotate(-90)" text-anchor="middle" font-size="12" fill="${AXIS_COLOR}">${escapeXml(yLabel)}</text>`);
  }
  if (xLabel) {
    parts.push(`<text x="${coord(leftMargin + plotWidth / 2)}" y="${height - 14}" text-anchor="middle" font-size="12" fill="${AXIS_COLOR}">${escapeXml(xLabel)}</text>`);
  }

  parts.push('</svg>');
  return parts.join('');
}
