import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { decodePNG } from './png.mjs';
import { ImageBuffer, edgeIndex } from '../js/core/imageBuffer.js';
import {
  highBoost,
  highPass,
  laplacianSharpen,
  sharpen3x3,
  sobelGradient,
  unsharpMask,
} from '../js/core/filters.js';
import {
  autoLinearContrast,
  clahe,
  computeHistogram,
  equalizeHistogram,
  linearContrast,
  sharpnessMetric,
  histogramStats,
} from '../js/core/histogram.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IMAGES_DIR = join(ROOT, 'images');
const ANALYSIS_DIR = join(ROOT, 'docs', 'analysis');
const MANIFEST_PATH = join(IMAGES_DIR, 'manifest.json');

const SVG_WIDTH = 900;
const SVG_HEIGHT = 300;
const AMBER = '#d97706';
const TEAL = '#0e7490';
const GRAY = '#6b7280';
const DARK = '#1f2937';
const GRID = '#e5e7eb';
const BORDER = '#d1d5db';

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
}

function fmt(value, digits = 2) {
  return Number(value).toFixed(digits);
}

function pct(value, digits = 1) {
  return `${fmt(value, digits)}%`;
}

function ratio(after, before) {
  if (!(before > 0)) return '—';
  return `${fmt(after / before, 2)}×`;
}

function deltaText(before, after, digits = 2) {
  const diff = after - before;
  return `${fmt(before, digits)} → ${fmt(after, digits)} (${diff >= 0 ? '+' : ''}${fmt(diff, digits)})`;
}

function xmlEscape(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function localContrast(image, block = 16) {
  const { width, height } = image;
  const lum = image.luma();
  let total = 0;
  let blocks = 0;
  for (let y0 = 0; y0 < height; y0 += block) {
    const y1 = Math.min(height, y0 + block);
    for (let x0 = 0; x0 < width; x0 += block) {
      const x1 = Math.min(width, x0 + block);
      let sum = 0;
      let sumSq = 0;
      let n = 0;
      for (let y = y0; y < y1; y += 1) {
        const row = y * width;
        for (let x = x0; x < x1; x += 1) {
          const v = lum[row + x];
          sum += v;
          sumSq += v * v;
          n += 1;
        }
      }
      const mean = sum / n;
      const variance = Math.max(0, sumSq / n - mean * mean);
      total += Math.sqrt(variance);
      blocks += 1;
    }
  }
  return blocks > 0 ? total / blocks : 0;
}


function rawSobelMetrics(image) {
  const { width, height } = image;
  const lum = image.luma();
  const sample = (x, y) => lum[edgeIndex(y, height, 'reflect') * width + edgeIndex(x, width, 'reflect')];
  let sum = 0;
  let sumSq = 0;
  let strong = 0;
  let max = 0;
  const n = width * height;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = sample(x - 1, y - 1);
      const b = sample(x, y - 1);
      const c = sample(x + 1, y - 1);
      const d = sample(x - 1, y);
      const f = sample(x + 1, y);
      const g = sample(x - 1, y + 1);
      const h = sample(x, y + 1);
      const k = sample(x + 1, y + 1);
      const sx = -a + c - 2 * d + 2 * f - g + k;
      const sy = -a - 2 * b - c + g + 2 * h + k;
      const magnitude = Math.hypot(sx, sy);
      sum += magnitude;
      sumSq += magnitude * magnitude;
      if (magnitude > 128) strong += 1;
      if (magnitude > max) max = magnitude;
    }
  }
  const mean = sum / n;
  return {
    mean: round(mean, 3),
    std: round(Math.sqrt(Math.max(0, sumSq / n - mean * mean)), 3),
    strongEdgeRatio: round(strong / n, 4),
    max: round(max, 3),
  };
}

function imageMetrics(image) {
  const hist = computeHistogram(image, 'luma');
  const hs = histogramStats(hist);
  const total = image.width * image.height;
  const data = image.data;
  let r = 0;
  let g = 0;
  let b = 0;
  let saturation = 0;
  let clipped = 0;

  for (let p = 0; p < data.length; p += 4) {
    const rr = data[p];
    const gg = data[p + 1];
    const bb = data[p + 2];
    r += rr;
    g += gg;
    b += bb;
    if (rr === 0 || rr === 255) clipped += 1;
    if (gg === 0 || gg === 255) clipped += 1;
    if (bb === 0 || bb === 255) clipped += 1;
    const max = Math.max(rr, gg, bb);
    const min = Math.min(rr, gg, bb);
    saturation += max === 0 ? 0 : (max - min) / max;
  }

  const stats = {
    mean: round(hs.mean, 3),
    std: round(hs.std, 3),
    min: hs.min,
    max: hs.max,
    p1: hs.p1,
    p99: hs.p99,
    median: hs.median,
    entropy: round(hs.entropy, 4),
    sharpness: round(sharpnessMetric(image), 3),
    localContrast: round(localContrast(image), 3),
    atMinPercent: round((hist[0] / total) * 100, 3),
    atMaxPercent: round((hist[255] / total) * 100, 3),
    channelClipPercent: round((clipped / (total * 3)) * 100, 3),
    channelMeans: {
      r: round(r / total, 3),
      g: round(g / total, 3),
      b: round(b / total, 3),
    },
    meanSaturation: round(saturation / total, 4),
  };

  return { stats, hist };
}

const SHARPENING_METHODS = [
  {
    id: 'unsharp',
    label: 'unsharpMask',
    params: { sigma: 1.4, radius: 4, amount: 1.2, threshold: 0, lumaOnly: true },
    run: (image) => unsharpMask(image, { sigma: 1.4, radius: 4, amount: 1.2, threshold: 0, lumaOnly: true }),
  },
  {
    id: 'laplacian',
    label: 'laplacianSharpen',
    params: { neighbors: 4, strength: 1, lumaOnly: true },
    run: (image) => laplacianSharpen(image, { neighbors: 4, strength: 1, lumaOnly: true }),
  },
  {
    id: 'highboost',
    label: 'highBoost',
    params: { sigma: 1.4, radius: 4, amount: 2, threshold: 0, lumaOnly: true },
    run: (image) => highBoost(image, { sigma: 1.4, radius: 4, amount: 2, threshold: 0, lumaOnly: true }),
  },
  {
    id: 'sharpen3x3',
    label: 'sharpen3x3',
    params: { strength: 1, lumaOnly: true },
    run: (image) => sharpen3x3(image, { strength: 1, lumaOnly: true }),
  },
  {
    id: 'highpass',
    label: 'highPass',
    params: { sigma: 1.4, radius: 4, amplify: 1.5 },
    run: (image) => highPass(image, { sigma: 1.4, radius: 4, amplify: 1.5 }),
  },
];

function contrastMethods(sourceStats) {
  return [
    {
      id: 'linear-p1p99',
      label: 'linearContrast p1/p99',
      params: { black: sourceStats.p1, white: sourceStats.p99, mode: 'luma' },
      run: (image) => linearContrast(image, {
        black: sourceStats.p1,
        white: sourceStats.p99,
        mode: 'luma',
      }),
    },
    {
      id: 'auto-linear',
      label: 'autoLinearContrast 0.5%',
      params: { clipPercent: 0.5, perChannel: true, mode: 'rgb' },
      run: (image) => autoLinearContrast(image, { clipPercent: 0.5, perChannel: true }),
    },
    {
      id: 'equalize-rgb',
      label: 'equalizeHistogram RGB',
      params: { mode: 'rgb' },
      run: (image) => equalizeHistogram(image, { mode: 'rgb' }),
    },
    {
      id: 'equalize-hsv',
      label: 'equalizeHistogram HSV',
      params: { mode: 'hsv' },
      run: (image) => equalizeHistogram(image, { mode: 'hsv' }),
    },
    {
      id: 'equalize-gray',
      label: 'equalizeHistogram gray',
      params: { mode: 'gray' },
      run: (image) => equalizeHistogram(image, { mode: 'gray' }),
    },
    {
      id: 'clahe',
      label: 'CLAHE HSV 8×8',
      params: { tilesX: 8, tilesY: 8, clipLimit: 2, mode: 'hsv' },
      run: (image) => clahe(image, { tilesX: 8, tilesY: 8, clipLimit: 2, mode: 'hsv' }),
    },
  ];
}

function keyFor(file, methodId) {
  return `${file}::${methodId}`;
}

function makeOutputStats(sourceStats, resultStats) {
  return {
    mean: round(resultStats.mean - sourceStats.mean, 3),
    std: round(resultStats.std - sourceStats.std, 3),
    entropy: round(resultStats.entropy - sourceStats.entropy, 4),
    sharpness: round(resultStats.sharpness - sourceStats.sharpness, 3),
    localContrast: round(resultStats.localContrast - sourceStats.localContrast, 3),
  };
}

function main() {
  mkdirSync(ANALYSIS_DIR, { recursive: true });

  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error('images/manifest.json must contain a non-empty array');
  }

  const images = [];
  const baseMetrics = new Map();
  const baseEntries = [];
  const histCache = new Map();
  const results = [];
  const resultsByKey = new Map();

  for (const item of manifest) {
    const filePath = join(IMAGES_DIR, item.file);
    if (!existsSync(filePath)) {
      throw new Error(`missing image: ${filePath}`);
    }
    const decoded = decodePNG(readFileSync(filePath));
    const image = new ImageBuffer(decoded.width, decoded.height, decoded.data);
    const metrics = imageMetrics(image);
    images.push({ item, image });
    baseMetrics.set(item.file, metrics);
    histCache.set(item.file, metrics.hist);

    const entry = {
      kind: 'base',
      image: item.file,
      title: item.title,
      tag: item.tag,
      recommended: item.recommended,
      width: image.width,
      height: image.height,
      stats: metrics.stats,
    };
    baseEntries.push(entry);
    results.push(entry);
  }

  function runMethod(record, method, kind) {
    const source = baseMetrics.get(record.item.file).stats;
    const resultKey = keyFor(record.item.file, method.id);
    const started = performance.now();
    const output = method.run(record.image);
    const elapsedMs = round(performance.now() - started, 2);
    const metrics = imageMetrics(output);
    histCache.set(resultKey, metrics.hist);

    const entry = {
      kind,
      image: record.item.file,
      tag: record.item.tag,
      method: method.id,
      methodLabel: method.label,
      params: method.params,
      elapsedMs,
      width: output.width,
      height: output.height,
      source,
      result: metrics.stats,
      delta: makeOutputStats(source, metrics.stats),
    };
    results.push(entry);
    resultsByKey.set(resultKey, entry);
    return entry;
  }

  for (const record of images) {
    for (const method of SHARPENING_METHODS) {
      runMethod(record, method, 'sharpening');
    }
    for (const method of contrastMethods(baseMetrics.get(record.item.file).stats)) {
      runMethod(record, method, 'contrast');
    }
  }

  const sobelEntries = new Map();
  for (const record of images) {
    const source = baseMetrics.get(record.item.file).stats;
    const started = performance.now();
    const gradient = sobelGradient(record.image);
    const elapsedMs = round(performance.now() - started, 2);
    const metrics = imageMetrics(gradient.magnitude);

    let strong = 0;
    let sx = 0;
    let sy = 0;
    const bins = new Uint32Array(36);
    const magData = gradient.magnitude.data;
    for (let i = 0, p = 0; i < gradient.angle.length; i += 1, p += 4) {
      const magnitude = magData[p];
      if (magnitude > 8) {
        strong += 1;
        const angle = gradient.angle[i];
        sx += Math.cos(angle);
        sy += Math.sin(angle);
        let hue = ((angle * 180) / Math.PI + 360) % 360;
        bins[Math.min(35, Math.floor(hue / 10))] += 1;
      }
    }
    let occupied = 0;
    let directionEntropy = 0;
    for (let i = 0; i < bins.length; i += 1) {
      if (bins[i] > 0) {
        occupied += 1;
        const p = bins[i] / Math.max(1, strong);
        directionEntropy -= p * Math.log2(p);
      }
    }
    const coherence = strong > 0 ? Math.hypot(sx, sy) / strong : 0;
    const meanDirectionDeg = strong > 0 ? ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360 : 0;
    const raw = rawSobelMetrics(record.image);

    const entry = {
      kind: 'sobel',
      image: record.item.file,
      tag: record.item.tag,
      method: 'sobel',
      methodLabel: 'sobelGradient',
      params: { edge: 'reflect' },
      elapsedMs,
      width: gradient.magnitude.width,
      height: gradient.magnitude.height,
      source,
      result: metrics.stats,
      delta: makeOutputStats(source, metrics.stats),
      metrics: {
        meanGradient: raw.mean,
        gradientStd: raw.std,
        strongEdgeRatio: raw.strongEdgeRatio,
        maxGradient: raw.max,
        meanMagnitudeNormalized: metrics.stats.mean,
        directionCoverage: round(occupied / bins.length, 4),
        directionEntropyBits: round(directionEntropy, 4),
        meanDirectionDeg: round(meanDirectionDeg, 2),
        directionCoherence: round(coherence, 4),
      },
    };
    results.push(entry);
    resultsByKey.set(keyFor(record.item.file, 'sobel'), entry);
    histCache.set(keyFor(record.item.file, 'sobel'), metrics.hist);
    sobelEntries.set(record.item.file, entry);
  }

  const noisyRecord = images.find((record) => record.item.file === 'detail-noisy.png');
  const noisyThreshold12 = (() => {
    if (!noisyRecord) return null;
    const started = performance.now();
    const output = unsharpMask(noisyRecord.image, {
      sigma: 1.4,
      radius: 4,
      amount: 1.2,
      threshold: 12,
      lumaOnly: true,
    });
    const elapsedMs = round(performance.now() - started, 2);
    const metrics = imageMetrics(output);
    return {
      elapsedMs,
      stats: metrics.stats,
      hist: metrics.hist,
      source: baseMetrics.get(noisyRecord.item.file).stats,
    };
  })();

  const chartDefs = [
    {
      file: 'lowcontrast-linear.svg',
      image: 'detail-lowcontrast.png',
      method: 'auto-linear',
      title: 'Низкий контраст: линейное растяжение',
      afterLabel: 'autoLinearContrast (0.5%)',
      color: AMBER,
    },
    {
      file: 'lowcontrast-equalize-hsv.svg',
      image: 'detail-lowcontrast.png',
      method: 'equalize-hsv',
      title: 'Низкий контраст: эквализация HSV',
      afterLabel: 'equalizeHistogram (HSV)',
      color: AMBER,
    },
    {
      file: 'lowcontrast-clahe.svg',
      image: 'detail-lowcontrast.png',
      method: 'clahe',
      title: 'Низкий контраст: CLAHE',
      afterLabel: 'CLAHE HSV 8×8, clip=2',
      color: AMBER,
    },
    {
      file: 'dark-equalize-hsv.svg',
      image: 'detail-dark.png',
      method: 'equalize-hsv',
      title: 'Тень: эквализация HSV',
      afterLabel: 'equalizeHistogram (HSV)',
      color: AMBER,
    },
    {
      file: 'dark-clahe.svg',
      image: 'detail-dark.png',
      method: 'clahe',
      title: 'Тень: CLAHE',
      afterLabel: 'CLAHE HSV 8×8, clip=2',
      color: AMBER,
    },
    {
      file: 'blurred-unsharp.svg',
      image: 'detail-blurred.png',
      method: 'unsharp',
      title: 'Размытие: unsharp mask',
      afterLabel: 'unsharpMask (σ=1.4, amount=1.2)',
      color: AMBER,
    },
    {
      file: 'blurred-laplacian.svg',
      image: 'detail-blurred.png',
      method: 'laplacian',
      title: 'Размытие: лапласиан',
      afterLabel: 'laplacianSharpen (4 соседа)',
      color: AMBER,
    },
    {
      file: 'gradient-linear.svg',
      image: 'gradient-narrow.png',
      method: 'auto-linear',
      title: 'Градиент: линейное растяжение',
      afterLabel: 'autoLinearContrast (0.5%)',
      color: AMBER,
    },
    {
      file: 'gradient-equalize-hsv.svg',
      image: 'gradient-narrow.png',
      method: 'equalize-hsv',
      title: 'Градиент: эквализация HSV',
      afterLabel: 'equalizeHistogram (HSV)',
      color: AMBER,
    },
    {
      file: 'mixed-clahe.svg',
      image: 'detail-mixed.png',
      method: 'clahe',
      title: 'Смешанное: CLAHE',
      afterLabel: 'CLAHE HSV 8×8, clip=2',
      color: AMBER,
    },
  ];

  const chartEntries = [];

  for (const def of chartDefs) {
    const before = baseMetrics.get(def.image);
    const entry = resultsByKey.get(keyFor(def.image, def.method));
    if (!entry) throw new Error(`chart result not found: ${def.image} / ${def.method}`);
    const after = {
      hist: histCache.get(keyFor(def.image, def.method)),
      stats: entry.result,
      label: def.afterLabel,
      shortLabel: def.afterLabel,
      color: def.color,
    };
    const svg = renderHistogramSVG({
      title: def.title,
      before: { hist: before.hist, stats: before.stats, label: 'исходник' },
      afters: [after],
      imageTitle: manifest.find((item) => item.file === def.image)?.title ?? def.image,
    });
    writeFileSync(join(ANALYSIS_DIR, def.file), svg, 'utf8');
    chartEntries.push({
      file: def.file,
      image: def.image,
      method: def.method,
      before: before.stats,
      after: entry.result,
      elapsedMs: entry.elapsedMs,
    });
  }

  if (noisyRecord && noisyThreshold12) {
    const before = baseMetrics.get(noisyRecord.item.file);
    const threshold0 = resultsByKey.get(keyFor(noisyRecord.item.file, 'unsharp'));
    const svg = renderHistogramSVG({
      title: 'Шум: unsharp и порог',
      before: { hist: before.hist, stats: before.stats, label: 'исходник' },
      afters: [
        {
          hist: histCache.get(keyFor(noisyRecord.item.file, 'unsharp')),
          stats: threshold0.result,
          label: 'threshold=0',
          shortLabel: 'thr=0',
          color: AMBER,
        },
        {
          hist: noisyThreshold12.hist,
          stats: noisyThreshold12.stats,
          label: 'threshold=12',
          shortLabel: 'thr=12',
          color: TEAL,
        },
      ],
      imageTitle: noisyRecord.item.title,
    });
    writeFileSync(join(ANALYSIS_DIR, 'noisy-unsharp.svg'), svg, 'utf8');
    chartEntries.push({
      file: 'noisy-unsharp.svg',
      image: noisyRecord.item.file,
      method: 'unsharp-threshold',
      before: before.stats,
      after: threshold0.result,
      afterThreshold12: noisyThreshold12.stats,
      elapsedMs: threshold0.elapsedMs,
    });
  }

  const generatedAt = new Date().toISOString();
  const payload = {
    metadata: {
      lab: 'laba3',
      generatedAt,
      node: process.version,
      timing: 'single run per method, performance.now, no warm-up',
      imageCount: manifest.length,
      methodCount: SHARPENING_METHODS.length + contrastMethods(baseMetrics.get(manifest[0].file).stats).length + 1,
      metrics: {
        std: 'standard deviation of luma histogram (global contrast)',
        entropy: 'Shannon entropy of luma histogram, bits (0..8)',
        sharpness: 'variance of 4-neighbor Laplacian of luma',
        localContrast: 'mean standard deviation inside 16x16 luma blocks',
        channelClipPercent: 'share of RGB channel values equal to 0 or 255',
      },
    },
    results,
    charts: chartEntries,
  };

  writeFileSync(join(ANALYSIS_DIR, 'results.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  const markdown = buildResultsMarkdown({
    manifest,
    baseEntries,
    resultsByKey,
    sobelEntries,
    noisyThreshold12,
    generatedAt,
    chartEntries,
  });
  writeFileSync(join(ANALYSIS_DIR, 'results.md'), markdown, 'utf8');

  const summary = buildSummaryMarkdown({ baseMetrics, resultsByKey, noisyThreshold12, sobelEntries });
  writeFileSync(join(ANALYSIS_DIR, 'summary.md'), summary, 'utf8');

  const elapsedTotal = results.reduce((sum, entry) => sum + (entry.elapsedMs ?? 0), 0);
  console.log(`decoded ${manifest.length} images`);
  console.log(`benchmark entries: ${results.length} (${results.length - baseEntries.length} computed)`);
  console.log(`measured method time: ${fmt(elapsedTotal / 1000, 2)} s`);
  console.log(`output: ${ANALYSIS_DIR}`);
}

function renderHistogramSVG({ title, before, afters, imageTitle }) {
  const width = SVG_WIDTH;
  const height = SVG_HEIGHT;
  const left = 58;
  const right = 22;
  const bottom = 38;
  const lineCount = afters.length > 1 ? 2 : 1;
  const top = lineCount > 1 ? 80 : 68;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const baseY = top + plotHeight;

  const allSeries = [before, ...afters];
  let maxCount = 1;
  for (const series of allSeries) {
    for (let i = 0; i < 256; i += 1) {
      if (series.hist[i] > maxCount) maxCount = series.hist[i];
    }
  }
  const scale = Math.sqrt(maxCount);
  const yFor = (count) => baseY - (Math.sqrt(Math.max(0, count)) / scale) * plotHeight;
  const xFor = (value) => left + (value / 255) * plotWidth;

  const beforePath = areaPath(before.hist, left, plotWidth, baseY, yFor);
  const subtitle = [
    `до: μ=${fmt(before.stats.mean, 2)}, σ=${fmt(before.stats.std, 2)}, H=${fmt(before.stats.entropy, 2)}`,
    ...afters.map((series) => `${series.shortLabel}: μ=${fmt(series.stats.mean, 2)}, σ=${fmt(series.stats.std, 2)}, H=${fmt(series.stats.entropy, 2)}`),
  ];

  const lines = [];
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="chart-title chart-desc" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif">`);
  lines.push(`  <title id="chart-title">${xmlEscape(title)} — гистограмма яркости</title>`);
  lines.push(`  <desc id="chart-desc">${xmlEscape(`${imageTitle}. ${subtitle.join('. ')}. Ось X: яркость 0–255. Ось Y: корень из числа пикселей, нормированный.`)}</desc>`);
  lines.push(`  <rect width="${width}" height="${height}" fill="#ffffff"/>`);
  lines.push(`  <text x="24" y="28" font-size="17" font-weight="700" fill="${DARK}">${xmlEscape(title)}</text>`);
  if (lineCount === 1) {
    lines.push(`  <text x="24" y="48" font-size="11.5" fill="#4b5563">${xmlEscape(subtitle[0])} → ${xmlEscape(subtitle[1])}</text>`);
  } else {
    lines.push(`  <text x="24" y="47" font-size="11.5" fill="#4b5563">${xmlEscape(subtitle[0])}</text>`);
    lines.push(`  <text x="24" y="63" font-size="11.5" fill="#4b5563">${xmlEscape(subtitle.slice(1).join(' · '))}</text>`);
  }

  lines.push(`  <rect x="${left}" y="${top}" width="${plotWidth}" height="${plotHeight}" fill="#ffffff" stroke="#e5e7eb"/>`);

  for (const tick of [0, 64, 128, 192, 255]) {
    const x = xFor(tick);
    lines.push(`  <line x1="${x.toFixed(1)}" y1="${top}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="${GRID}" stroke-width="1"/>`);
    lines.push(`  <text x="${x.toFixed(1)}" y="${baseY + 19}" text-anchor="middle" font-size="11" fill="#6b7280">${tick}</text>`);
  }
  lines.push(`  <line x1="${left}" y1="${baseY}" x2="${left + plotWidth}" y2="${baseY}" stroke="${BORDER}" stroke-width="1.2"/>`);
  lines.push(`  <line x1="${left}" y1="${top}" x2="${left}" y2="${baseY}" stroke="${BORDER}" stroke-width="1.2"/>`);
  lines.push(`  <text x="${left + 6}" y="${top + 14}" font-size="10" fill="#9ca3af">√count</text>`);
  lines.push(`  <text x="${left + plotWidth}" y="${baseY + 33}" text-anchor="end" font-size="10" fill="#9ca3af">яркость 0–255</text>`);

  lines.push(`  <path d="${beforePath}" fill="#9ca3af" fill-opacity="0.42" stroke="#6b7280" stroke-width="0.7" stroke-opacity="0.7"/>`);
  for (const series of afters) {
    lines.push(`  <path d="${stepLinePath(series.hist, left, plotWidth, yFor)}" fill="none" stroke="${series.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
  }

  const meanGroups = [{ stats: before.stats, color: GRAY }, ...afters.map((series) => ({ stats: series.stats, color: series.color }))];
  for (const group of meanGroups) {
    const x = xFor(Math.max(0, Math.min(255, group.stats.mean)));
    lines.push(`  <line x1="${x.toFixed(1)}" y1="${top}" x2="${x.toFixed(1)}" y2="${baseY}" stroke="${group.color}" stroke-width="1" stroke-dasharray="3 4" stroke-opacity="0.72"/>`);
    lines.push(`  <path d="M ${(x - 4).toFixed(1)} ${top} L ${(x + 4).toFixed(1)} ${top} L ${x.toFixed(1)} ${top + 8} Z" fill="${group.color}" fill-opacity="0.9"/>`);
  }

  const legendWidth = 148;
  const legendX = left + plotWidth - legendWidth - 10;
  const legendY = top + 10;
  const legendHeight = 22 + allSeries.length * 18;
  lines.push(`  <rect x="${legendX}" y="${legendY}" width="${legendWidth}" height="${legendHeight}" rx="6" fill="#ffffff" fill-opacity="0.92" stroke="#e5e7eb"/>`);
  lines.push(`  <rect x="${legendX + 10}" y="${legendY + 10}" width="16" height="9" fill="#9ca3af" fill-opacity="0.55" stroke="#6b7280" stroke-width="0.7"/>`);
  lines.push(`  <text x="${legendX + 32}" y="${legendY + 18}" font-size="10.5" fill="#374151">до: ${xmlEscape(before.label)}</text>`);
  afters.forEach((series, index) => {
    const y = legendY + 34 + index * 18;
    lines.push(`  <line x1="${legendX + 10}" y1="${y}" x2="${legendX + 30}" y2="${y}" stroke="${series.color}" stroke-width="2.2" stroke-linecap="round"/>`);
    lines.push(`  <text x="${legendX + 34}" y="${y + 3.5}" font-size="10.5" fill="#374151">${xmlEscape(series.label)}</text>`);
  });

  lines.push('</svg>');
  return `${lines.join('\n')}\n`;
}

function areaPath(hist, left, plotWidth, baseY, yFor) {
  const parts = [`M ${left.toFixed(1)} ${baseY.toFixed(1)}`];
  for (let i = 0; i < 256; i += 1) {
    const x0 = left + (i / 256) * plotWidth;
    const x1 = left + ((i + 1) / 256) * plotWidth;
    const y = yFor(hist[i]);
    parts.push(`L ${x0.toFixed(1)} ${y.toFixed(1)}`);
    parts.push(`L ${x1.toFixed(1)} ${y.toFixed(1)}`);
  }
  parts.push(`L ${(left + plotWidth).toFixed(1)} ${baseY.toFixed(1)} Z`);
  return parts.join(' ');
}

function stepLinePath(hist, left, plotWidth, yFor) {
  const parts = [`M ${left.toFixed(1)} ${yFor(hist[0]).toFixed(1)}`];
  for (let i = 0; i < 256; i += 1) {
    const x1 = left + ((i + 1) / 256) * plotWidth;
    parts.push(`L ${x1.toFixed(1)} ${yFor(hist[i]).toFixed(1)}`);
  }
  return parts.join(' ');
}

function bestSharpeningId(resultsByKey, file) {
  let best = null;
  for (const method of SHARPENING_METHODS) {
    if (method.id === 'highpass') continue;
    const entry = resultsByKey.get(keyFor(file, method.id));
    if (!entry) continue;
    const before = Math.max(entry.source.sharpness, 1e-9);
    const gain = (entry.result.sharpness - entry.source.sharpness) / before;
    if (!best || gain > best.gain) best = { id: method.id, gain };
  }
  return best?.id ?? null;
}

function bestContrastId(resultsByKey, file, contrastIds) {
  let best = null;
  for (const id of contrastIds) {
    const entry = resultsByKey.get(keyFor(file, id));
    if (!entry) continue;
    const gain = entry.result.std - entry.source.std;
    if (!best || gain > best.gain) best = { id, gain };
  }
  return best?.id ?? null;
}

function buildResultsMarkdown({ manifest, baseEntries, resultsByKey, sobelEntries, noisyThreshold12, generatedAt, chartEntries }) {
  const lines = [];
  lines.push('# Анализ фильтров и гистограмм — laba3');
  lines.push('');
  lines.push(`Сгенерировано: \`${generatedAt}\`. Все значения получены одним прогоном на Node ${process.version}; время — \`performance.now()\`, без прогрева.`);
  lines.push('');
  lines.push('Метрики: `σ` — стандартное отклонение яркости (глобальный контраст), `H` — энтропия гистограммы яркости (0–8 бит), `резкость` — дисперсия лапласиана яркости, `локальный контраст` — среднее σ в блоках 16×16, `клип` — доля RGB-каналов со значением 0 или 255.');
  lines.push('');
  lines.push('## 1. Базовые тестовые изображения');
  lines.push('');
  lines.push('| Файл | Тег | Размер | μ | σ | min / max | H | Резкость | Локальный контраст |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const entry of baseEntries) {
    lines.push(`| \`${entry.image}\` | ${entry.tag} | ${entry.width}×${entry.height} | ${fmt(entry.stats.mean)} | ${fmt(entry.stats.std)} | ${entry.stats.min} / ${entry.stats.max} | ${fmt(entry.stats.entropy, 3)} | ${fmt(entry.stats.sharpness, 1)} | ${fmt(entry.stats.localContrast, 2)} |`);
  }
  lines.push('');

  lines.push('## 2. Усиление резкости');
  lines.push('');
  lines.push('Параметры: `unsharpMask` — σ=1.4, radius=4, amount=1.2, threshold=0, lumaOnly; `laplacianSharpen` — 4 соседа, strength=1; `highBoost` — σ=1.4, radius=4, amount=2; `sharpen3x3` — strength=1; `highPass` — σ=1.4, radius=4, amplify=1.5.');
  lines.push('');
  lines.push('Жирным со ★ отмечен лучший метод усиления по относительному приросту резкости среди `unsharpMask`, `laplacianSharpen`, `highBoost`, `sharpen3x3`; `highPass` — визуализация высоких частот и в выборе лучшего не участвует.');
  lines.push('');
  lines.push('| Изображение | Метод | σ: до → после (Δ) | Резкость: до → после (Δ) | t, мс |');
  lines.push('| --- | --- | ---: | ---: | ---: |');
  for (const item of manifest) {
    const best = bestSharpeningId(resultsByKey, item.file);
    for (const method of SHARPENING_METHODS) {
      const entry = resultsByKey.get(keyFor(item.file, method.id));
      const label = method.id === best ? `**${method.label} ★**` : method.label;
      lines.push(`| \`${item.file}\` | ${label} | ${deltaText(entry.source.std, entry.result.std)} | ${deltaText(entry.source.sharpness, entry.result.sharpness, 1)} | ${fmt(entry.elapsedMs, 1)} |`);
    }
  }
  lines.push('');

  const contrastIds = ['linear-p1p99', 'auto-linear', 'equalize-rgb', 'equalize-hsv', 'clahe'];
  const contrastLabels = {
    'linear-p1p99': 'linearContrast p1/p99',
    'auto-linear': 'autoLinearContrast 0.5%',
    'equalize-rgb': 'equalizeHistogram RGB',
    'equalize-hsv': 'equalizeHistogram HSV',
    'equalize-gray': 'equalizeHistogram gray',
    clahe: 'CLAHE HSV 8×8',
  };
  lines.push('## 3. Контраст и гистограммы');
  lines.push('');
  lines.push('Жирным со ★ отмечен наибольший прирост σ среди `linearContrast`, `autoLinearContrast`, `equalizeHistogram RGB`, `equalizeHistogram HSV` и `CLAHE`; `equalizeHistogram gray` показан для полноты.');
  lines.push('');
  lines.push('| Изображение | Метод | σ: до → после (Δ) | p1 / p99 после | H: до → после (Δ) | Клип, % | t, мс |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const item of manifest) {
    const best = bestContrastId(resultsByKey, item.file, contrastIds);
    for (const id of ['linear-p1p99', 'auto-linear', 'equalize-rgb', 'equalize-hsv', 'equalize-gray', 'clahe']) {
      const entry = resultsByKey.get(keyFor(item.file, id));
      const label = id === best ? `**${contrastLabels[id]} ★**` : contrastLabels[id];
      lines.push(`| \`${item.file}\` | ${label} | ${deltaText(entry.source.std, entry.result.std)} | ${entry.result.p1} / ${entry.result.p99} | ${deltaText(entry.source.entropy, entry.result.entropy, 3)} | ${fmt(entry.result.channelClipPercent)} | ${fmt(entry.elapsedMs, 1)} |`);
    }
  }
  lines.push('');

  lines.push('## 4. Ключевые наблюдения');
  lines.push('');
  for (const bullet of buildObservations({ resultsByKey, sobelEntries, noisyThreshold12 })) {
    lines.push(`- ${bullet}`);
  }
  lines.push('');

  lines.push('## 5. Гистограммы яркости');
  lines.push('');
  for (const chart of chartEntries) {
    lines.push(`### ${chart.file.replace('.svg', '')}`);
    lines.push('');
    lines.push(`![${chart.file}](${chart.file})`);
    lines.push('');
  }

  lines.push('## 6. Sobel');
  lines.push('');
  lines.push('| Изображение | t, мс | Средний \\|∇\\| | σ \\|∇\\| | Strong edge ratio (\\|∇\\|>128) | Покрытие направлений | H направлений, бит | Когерентность |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const item of manifest) {
    const entry = sobelEntries.get(item.file);
    lines.push(`| \`${item.file}\` | ${fmt(entry.elapsedMs, 1)} | ${fmt(entry.metrics.meanGradient)} | ${fmt(entry.metrics.gradientStd)} | ${fmt(entry.metrics.strongEdgeRatio, 3)} | ${fmt(entry.metrics.directionCoverage, 3)} | ${fmt(entry.metrics.directionEntropyBits, 3)} | ${fmt(entry.metrics.directionCoherence, 3)} |`);
  }
  lines.push('');

  return `${lines.join('\n')}\n`;
}

function channelSpread(stats) {
  const values = [stats.channelMeans.r, stats.channelMeans.g, stats.channelMeans.b];
  return Math.max(...values) - Math.min(...values);
}

function buildObservations({ resultsByKey, sobelEntries, noisyThreshold12 }) {
  const get = (file, id) => resultsByKey.get(keyFor(file, id));
  const bullets = [];

  const lcLin = get('detail-lowcontrast.png', 'auto-linear');
  const lcLinCurve = get('detail-lowcontrast.png', 'linear-p1p99');
  bullets.push(`Линейное растяжение на \`detail-lowcontrast.png\` расширяет узкую гистограмму: σ ${fmt(lcLin.source.std)} → ${fmt(lcLin.result.std)} (${ratio(lcLin.result.std, lcLin.source.std)}), H ${fmt(lcLin.source.entropy)} → ${fmt(lcLin.result.entropy)}. При p1/p99-границах получаем p1/p99 = ${lcLinCurve.result.p1}/${lcLinCurve.result.p99} и клип ${pct(lcLinCurve.result.channelClipPercent)}; у autoLinearContrast (0.5%) клип ${pct(lcLin.result.channelClipPercent)} — края отсекаются, зато диапазон используется полностью.`);

  const lcEqHsv = get('detail-lowcontrast.png', 'equalize-hsv');
  const lcEqGray = get('detail-lowcontrast.png', 'equalize-gray');
  bullets.push(`Эквализация HSV выравнивает гистограмму: на \`detail-lowcontrast.png\` H ${fmt(lcEqHsv.source.entropy)} → ${fmt(lcEqHsv.result.entropy)}, σ ${fmt(lcEqHsv.source.std)} → ${fmt(lcEqHsv.result.std)}. Это агрессивный глобальный вариант: он заполняет пустые уровни, но вместе с деталями поднимает и шум.`);

  const eqRgb = get('detail-lowcontrast.png', 'equalize-rgb');
  const beforeSpread = channelSpread(lcEqHsv.source);
  const rgbSpread = channelSpread(eqRgb.result);
  const hsvSpread = channelSpread(lcEqHsv.result);
  bullets.push(`Цветовой баланс на \`detail-lowcontrast.png\`: разброс средних RGB до ${fmt(beforeSpread)}, после equalize RGB ${fmt(rgbSpread)}, после equalize HSV ${fmt(hsvSpread)}; насыщенность ${fmt(lcEqHsv.source.meanSaturation, 3)} → ${fmt(eqRgb.result.meanSaturation, 3)} для RGB и ${fmt(lcEqHsv.result.meanSaturation, 3)} для HSV. RGB-эквализация обрабатывает каналы независимо и сдвигает баланс, HSV меняет только V и сохраняет оттенок.`);

  const darkClahe = get('detail-dark.png', 'clahe');
  bullets.push(`CLAHE (8×8, clip=2) на \`detail-dark.png\` поднимает локальный контраст с ${fmt(darkClahe.source.localContrast)} до ${fmt(darkClahe.result.localContrast)} и резкость с ${fmt(darkClahe.source.sharpness, 1)} до ${fmt(darkClahe.result.sharpness, 1)}; глобальные σ ${fmt(darkClahe.source.std)} → ${fmt(darkClahe.result.std)}, H ${fmt(darkClahe.source.entropy)} → ${fmt(darkClahe.result.entropy)}. Усиление идёт прежде всего по локальной составляющей.`);

  const overClahe = get('detail-overexposed.png', 'clahe');
  const mixedClahe = get('detail-mixed.png', 'clahe');
  bullets.push(`На \`detail-overexposed.png\` CLAHE даёт локальный контраст ${fmt(overClahe.source.localContrast)} → ${fmt(overClahe.result.localContrast)} и резкость ${fmt(overClahe.source.sharpness, 1)} → ${fmt(overClahe.result.sharpness, 1)}; на \`detail-mixed.png\` — ${fmt(mixedClahe.source.localContrast)} → ${fmt(mixedClahe.result.localContrast)} и ${fmt(mixedClahe.source.sharpness, 1)} → ${fmt(mixedClahe.result.sharpness, 1)}, при p1/p99 = ${mixedClahe.result.p1}/${mixedClahe.result.p99} (у equalize HSV — ${get('detail-mixed.png', 'equalize-hsv').result.p1}/${get('detail-mixed.png', 'equalize-hsv').result.p99}). Края не растягиваются принудительно, адаптация остаётся локальной.`);

  const blurUnsharp = get('detail-blurred.png', 'unsharp');
  bullets.push(`unsharpMask на \`detail-blurred.png\` повышает резкость ${fmt(blurUnsharp.source.sharpness, 1)} → ${fmt(blurUnsharp.result.sharpness, 1)} (${ratio(blurUnsharp.result.sharpness, blurUnsharp.source.sharpness)}), σ ${fmt(blurUnsharp.source.std)} → ${fmt(blurUnsharp.result.std)}. Умеренный amount=1.2 восстанавливает микроконтраст, не разгоняя σ так сильно, как highBoost.`);

  const blurLap = get('detail-blurred.png', 'laplacian');
  const noisyLap = get('detail-noisy.png', 'laplacian');
  const noisyUnsharp = get('detail-noisy.png', 'unsharp');
  bullets.push(`laplacianSharpen на \`detail-blurred.png\` даёт резкость ${fmt(blurLap.source.sharpness, 1)} → ${fmt(blurLap.result.sharpness, 1)} при σ ${fmt(blurLap.result.std)} (у unsharpMask резкость ${fmt(blurUnsharp.result.sharpness, 1)}, σ ${fmt(blurUnsharp.result.std)}); на шумном \`detail-noisy.png\` лапласиан резче, но σ ${fmt(noisyLap.result.std)} против ${fmt(noisyUnsharp.result.std)} и клип ${pct(noisyLap.result.channelClipPercent)} против ${pct(noisyUnsharp.result.channelClipPercent)} — шум и ореолы усиливаются заметнее.`);

  const blurBoost = get('detail-blurred.png', 'highboost');
  bullets.push(`highBoost (amount=2) на \`detail-blurred.png\` усиливает сильнее: резкость ${fmt(blurBoost.source.sharpness, 1)} → ${fmt(blurBoost.result.sharpness, 1)} против ${fmt(blurUnsharp.result.sharpness, 1)} у unsharpMask, σ ${fmt(blurBoost.result.std)} против ${fmt(blurUnsharp.result.std)}. Это вариант для сильного размытия, но с большим риском ореолов и шума.`);

  const noisy0 = get('detail-noisy.png', 'unsharp');
  if (noisyThreshold12) {
    const drop = (1 - noisyThreshold12.stats.sharpness / noisy0.result.sharpness) * 100;
    bullets.push(`На \`detail-noisy.png\` unsharp с threshold=0 даёт резкость ${fmt(noisy0.source.sharpness, 1)} → ${fmt(noisy0.result.sharpness, 1)}, σ ${fmt(noisy0.source.std)} → ${fmt(noisy0.result.std)}, клип ${pct(noisy0.result.channelClipPercent)}; с threshold=12 — резкость ${fmt(noisyThreshold12.stats.sharpness, 1)} (−${fmt(drop, 1)}%), σ ${fmt(noisyThreshold12.stats.std)}, клип ${pct(noisyThreshold12.stats.channelClipPercent)}. Порог отсекает слабые перепады, но при сильном шуме выигрыш умеренный.`);
  }

  const sharpSobel = sobelEntries.get('detail-sharp.png');
  const blurSobel = sobelEntries.get('detail-blurred.png');
  bullets.push(`Sobel различает резкость по абсолютной магнитуде: средний |∇| на \`detail-sharp.png\` ${fmt(sharpSobel.metrics.meanGradient)} против ${fmt(blurSobel.metrics.meanGradient)} на \`detail-blurred.png\`, strong edge ratio (|∇|>128) ${fmt(sharpSobel.metrics.strongEdgeRatio, 3)} против ${fmt(blurSobel.metrics.strongEdgeRatio, 3)}. Карта направлений пригодна как диагностическая метрика, а не как фильтр улучшения.`);

  return bullets;
}

function buildSummaryMarkdown({ baseMetrics, resultsByKey, noisyThreshold12, sobelEntries }) {
  const get = (file, id) => resultsByKey.get(keyFor(file, id));
  const lines = [];

  lines.push('# Краткое резюме — laba3');
  lines.push('');
  lines.push('## Что измеряли');
  lines.push('');
  lines.push('- **σ (std)** — стандартное отклонение яркости: глобальный контраст. Рост σ означает расширение яркостного диапазона.');
  lines.push('- **H (энтропия)** — энтропия Шеннона гистограммы яркости в битах (0–8): насколько равномерно заняты уровни яркости.');
  lines.push('- **Резкость** — дисперсия отклика лапласиана по яркости: выше значение — больше высокочастотных перепадов.');
  lines.push('- **Локальный контраст** — среднее σ в блоках 16×16; дополняет глобальную σ для оценки CLAHE.');
  lines.push('- **Клип** — доля RGB-каналов со значением 0 или 255: цена расширения диапазона.');
  lines.push('');

  lines.push('## Таблица ключевых результатов');
  lines.push('');
  lines.push('| Сцена | Метод | σ: до → после | H: до → после | Резкость: до → после | Клип, % |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: |');

  const rows = [
    {
      scene: 'Низкий контраст\n`detail-lowcontrast.png`',
      entries: [
        ['линейное (auto)', get('detail-lowcontrast.png', 'auto-linear')],
        ['equalize HSV', get('detail-lowcontrast.png', 'equalize-hsv')],
        ['CLAHE', get('detail-lowcontrast.png', 'clahe')],
      ],
    },
    {
      scene: 'Тень\n`detail-dark.png`',
      entries: [
        ['equalize HSV', get('detail-dark.png', 'equalize-hsv')],
        ['CLAHE', get('detail-dark.png', 'clahe')],
      ],
    },
    {
      scene: 'Размытие\n`detail-blurred.png`',
      entries: [
        ['unsharpMask', get('detail-blurred.png', 'unsharp')],
        ['laplacianSharpen', get('detail-blurred.png', 'laplacian')],
      ],
    },
    {
      scene: 'Смешанное\n`detail-mixed.png`',
      entries: [['CLAHE', get('detail-mixed.png', 'clahe')]],
    },
    {
      scene: 'Шум\n`detail-noisy.png`',
      entries: [
        ['unsharp thr=0', get('detail-noisy.png', 'unsharp')],
        ['unsharp thr=12', noisyThreshold12 ? { source: noisyThreshold12.source, result: noisyThreshold12.stats } : null],
      ],
    },
  ];

  for (const row of rows) {
    const entries = row.entries.filter(([, entry]) => entry);
    lines.push(`| ${row.scene.replace('\n', '<br>')} | ${entries.map(([label]) => label).join('<br>')} | ${entries.map(([, entry]) => deltaText(entry.source.std, entry.result.std)).join('<br>')} | ${entries.map(([, entry]) => deltaText(entry.source.entropy, entry.result.entropy, 2)).join('<br>')} | ${entries.map(([, entry]) => deltaText(entry.source.sharpness, entry.result.sharpness, 1)).join('<br>')} | ${entries.map(([, entry]) => fmt(entry.result.channelClipPercent)).join('<br>')} |`);
  }
  lines.push('');

  lines.push('## Выводы');
  lines.push('');
  lines.push(`- **Линейное растяжение** — для узких гистограмм: на \`detail-lowcontrast.png\` σ ${fmt(get('detail-lowcontrast.png', 'auto-linear').source.std)} → ${fmt(get('detail-lowcontrast.png', 'auto-linear').result.std)}, но клип ${pct(get('detail-lowcontrast.png', 'auto-linear').result.channelClipPercent)}; p1/p99-вариант предсказуемее по отсечению.`);
  lines.push(`- **Эквализация HSV** — для глобальной яркости в цветных сценах: H ${fmt(get('detail-lowcontrast.png', 'equalize-hsv').source.entropy)} → ${fmt(get('detail-lowcontrast.png', 'equalize-hsv').result.entropy)}; в отличие от RGB-эквализации не разъезжаются каналы и сохраняется оттенок.`);
  lines.push(`- **CLAHE** — для теней, пересветов и смешанных сцен: на \`detail-dark.png\` локальный контраст ${fmt(get('detail-dark.png', 'clahe').source.localContrast)} → ${fmt(get('detail-dark.png', 'clahe').result.localContrast)}, на \`detail-mixed.png\` ${fmt(get('detail-mixed.png', 'clahe').source.localContrast)} → ${fmt(get('detail-mixed.png', 'clahe').result.localContrast)}; на mixed p1/p99 = ${get('detail-mixed.png', 'clahe').result.p1}/${get('detail-mixed.png', 'clahe').result.p99} против ${get('detail-mixed.png', 'equalize-hsv').result.p1}/${get('detail-mixed.png', 'equalize-hsv').result.p99} у equalize HSV — адаптация локальная, без принудительного растяжения краёв.`);
  lines.push(`- **unsharpMask** — базовое повышение резкости: на \`detail-blurred.png\` резкость ${fmt(get('detail-blurred.png', 'unsharp').source.sharpness, 1)} → ${fmt(get('detail-blurred.png', 'unsharp').result.sharpness, 1)} при умеренной σ; для шумных сцен обязателен threshold (на \`detail-noisy.png\` thr=12 даёт σ ${noisyThreshold12 ? fmt(noisyThreshold12.stats.std) : '—'}).`);
  lines.push(`- **laplacianSharpen** — когда нужен максимальный акцент на контурах: резкость на \`detail-blurred.png\` ${fmt(get('detail-blurred.png', 'laplacian').result.sharpness, 1)} против ${fmt(get('detail-blurred.png', 'unsharp').result.sharpness, 1)} у unsharp; на \`detail-noisy.png\` σ ${fmt(get('detail-noisy.png', 'laplacian').result.std)} против ${fmt(get('detail-noisy.png', 'unsharp').result.std)} и клип ${pct(get('detail-noisy.png', 'laplacian').result.channelClipPercent)} против ${pct(get('detail-noisy.png', 'unsharp').result.channelClipPercent)} — шум и ореолы сильнее.`);
  lines.push(`- **highBoost** — для сильного размытия: резкость на \`detail-blurred.png\` ${fmt(get('detail-blurred.png', 'highboost').result.sharpness, 1)}, но σ ${fmt(get('detail-blurred.png', 'highboost').result.std)}; применять осторожно и локально.`);
  lines.push(`- **Sobel** — диагностика, а не улучшение: средний |∇| ${fmt(sobelEntries.get('detail-sharp.png').metrics.meanGradient)} на резком изображении против ${fmt(sobelEntries.get('detail-blurred.png').metrics.meanGradient)} на размытом, strong edge ratio ${fmt(sobelEntries.get('detail-sharp.png').metrics.strongEdgeRatio, 3)} против ${fmt(sobelEntries.get('detail-blurred.png').metrics.strongEdgeRatio, 3)}.`);
  lines.push('');

  return `${lines.join('\n')}\n`;
}

main();
