const BEFORE_COLOR = '#3b6ef6';
const AFTER_COLOR = '#d97706';

function histogramMean(hist) {
  if (!hist) return null;
  let total = 0;
  let weighted = 0;
  for (let i = 0; i < hist.length; i += 1) {
    total += hist[i];
    weighted += i * hist[i];
  }
  return total > 0 ? weighted / total : null;
}

function formatMean(value) {
  return value == null ? '—' : value.toFixed(1).replace('.', ',');
}

function drawAxes(ctx, area, channelLabel, logScale) {
  const { left, top, width, height } = area;
  ctx.save();
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.strokeStyle = 'rgba(148, 163, 184, .28)';
  ctx.lineWidth = 1;

  for (let i = 0; i <= 4; i += 1) {
    const y = Math.round(top + (height * i) / 4) + 0.5;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + width, y);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const ticks = [0, 64, 128, 192, 255];
  for (const tick of ticks) {
    const x = left + (tick / 255) * width;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, top);
    ctx.lineTo(Math.round(x) + 0.5, top + height);
    ctx.stroke();
    ctx.fillText(String(tick), x, top + height + 8);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#475569';
  ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillText(`Канал: ${channelLabel || 'luma'}`, left, 8);

  if (logScale) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#b45309';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    ctx.fillText('логарифмическая шкала', left + width, 8);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillText('уровень яркости 0…255', left + width / 2, top + height + 26);
  ctx.restore();
}

function drawBars(ctx, hist, area, maxWeight, weightOf, { fill, topLine }) {
  if (!hist) return;
  const { left, top, width, height } = area;
  const barWidth = width / 256;
  const drawWidth = Math.max(1, barWidth - 0.45);

  ctx.save();
  ctx.fillStyle = fill;
  for (let i = 0; i < 256; i += 1) {
    const value = weightOf(hist[i]);
    if (value <= 0) continue;
    const h = (value / maxWeight) * height;
    const x = left + i * barWidth;
    const y = top + height - h;
    ctx.fillRect(x, y, drawWidth, h);
  }

  if (topLine) {
    ctx.fillStyle = topLine;
    for (let i = 0; i < 256; i += 1) {
      const value = weightOf(hist[i]);
      if (value <= 0) continue;
      const h = (value / maxWeight) * height;
      const x = left + i * barWidth;
      const y = top + height - h;
      ctx.fillRect(x, y, drawWidth, Math.min(1.6, h));
    }
  }
  ctx.restore();
}

function drawMeanMarker(ctx, mean, area, color, labelY, label) {
  if (mean == null) return;
  const { left, top, width, height } = area;
  const x = left + (mean / 255) * width;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, top);
  ctx.lineTo(Math.round(x) + 0.5, top + height);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, top + 1);
  ctx.lineTo(x - 4, top - 5);
  ctx.lineTo(x + 4, top - 5);
  ctx.closePath();
  ctx.fill();

  ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.textAlign = x < left + width * 0.7 ? 'left' : 'right';
  ctx.textBaseline = 'top';
  const labelX = ctx.textAlign === 'left' ? x + 6 : x - 6;
  ctx.fillText(`${label} μ=${formatMean(mean)}`, labelX, labelY);
  ctx.restore();
}

export function drawHistogram(canvas, beforeHist, afterHist, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const channelLabel = options.channelLabel || 'luma';
  const logScale = Boolean(options.logScale);
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio
    ? Math.max(1, Math.min(3, window.devicePixelRatio))
    : 1;

  const parentWidth = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
  const cssWidth = Math.max(300, Math.floor(canvas.clientWidth || parentWidth || 680));
  const cssHeight = Math.max(200, Math.floor(canvas.clientHeight || 280));
  const pixelWidth = Math.round(cssWidth * dpr);
  const pixelHeight = Math.round(cssHeight * dpr);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  if (!beforeHist && !afterHist) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Загрузите изображение, чтобы построить гистограмму', cssWidth / 2, cssHeight / 2);
    return;
  }

  const area = {
    left: 48,
    top: 34,
    width: Math.max(40, cssWidth - 48 - 18),
    height: Math.max(40, cssHeight - 34 - 48),
  };

  const weightOf = logScale
    ? (count) => (count > 0 ? Math.log1p(count) : 0)
    : (count) => count;

  let maxWeight = 0;
  for (const hist of [beforeHist, afterHist]) {
    if (!hist) continue;
    for (let i = 0; i < hist.length; i += 1) {
      const value = weightOf(hist[i]);
      if (value > maxWeight) maxWeight = value;
    }
  }
  if (!(maxWeight > 0)) maxWeight = 1;

  drawAxes(ctx, area, channelLabel, logScale);

  drawBars(ctx, beforeHist, area, maxWeight, weightOf, {
    fill: 'rgba(59, 110, 246, .32)',
    topLine: 'rgba(59, 110, 246, .8)',
  });
  drawBars(ctx, afterHist, area, maxWeight, weightOf, {
    fill: 'rgba(217, 119, 6, .18)',
    topLine: 'rgba(217, 119, 6, .95)',
  });

  const beforeMean = histogramMean(beforeHist);
  const afterMean = histogramMean(afterHist);
  if (beforeHist) drawMeanMarker(ctx, beforeMean, area, BEFORE_COLOR, 34, 'до');
  if (afterHist) drawMeanMarker(ctx, afterMean, area, AFTER_COLOR, 49, 'после');

  if (beforeHist && !afterHist) {
    ctx.save();
    ctx.fillStyle = 'rgba(59, 110, 246, .85)';
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('после — нет результата', area.left + area.width, 34);
    ctx.restore();
  }
}
