import { ImageBuffer, edgeIndex } from './imageBuffer.js';
import { luma as lumaAt, rgbToHsv, hsvToRgb } from './color.js';

export const CHANNELS = ['luma', 'r', 'g', 'b', 'v'];

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function channelOffset(channel) {
  if (channel === 'r') return 0;
  if (channel === 'g') return 1;
  if (channel === 'b') return 2;
  return -1;
}

export function computeHistogram(image, channel = 'luma') {
  if (!CHANNELS.includes(channel)) {
    throw new Error(`unknown histogram channel: ${channel}`);
  }
  const hist = new Uint32Array(256);
  const d = image.data;
  const n = image.width * image.height;

  if (channel === 'luma') {
    const lum = image.luma();
    for (let i = 0; i < n; i += 1) {
      hist[clampByte(lum[i])] += 1;
    }
    return hist;
  }

  if (channel === 'v') {
    for (let p = 0; p < d.length; p += 4) {
      const v = Math.max(d[p], d[p + 1], d[p + 2]);
      hist[v] += 1;
    }
    return hist;
  }

  const off = channelOffset(channel);
  for (let p = off; p < d.length; p += 4) {
    hist[d[p]] += 1;
  }
  return hist;
}

export function computeAllHistograms(image) {
  const hist = {
    luma: new Uint32Array(256),
    r: new Uint32Array(256),
    g: new Uint32Array(256),
    b: new Uint32Array(256),
    v: new Uint32Array(256),
  };
  const lum = image.luma();
  const d = image.data;
  for (let i = 0, p = 0; i < lum.length; i += 1, p += 4) {
    hist.luma[clampByte(lum[i])] += 1;
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];
    hist.r[r] += 1;
    hist.g[g] += 1;
    hist.b[b] += 1;
    hist.v[Math.max(r, g, b)] += 1;
  }
  return hist;
}

function histogramPercentile(hist, total, fraction) {
  if (total <= 0) return 0;
  if (fraction <= 0) {
    for (let i = 0; i < 256; i += 1) {
      if (hist[i] > 0) return i;
    }
    return 0;
  }
  const target = total * fraction;
  let cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    if (cumulative >= target) return i;
  }
  return 255;
}

export function histogramStats(hist) {
  let total = 0;
  let weighted = 0;
  for (let i = 0; i < 256; i += 1) {
    total += hist[i];
    weighted += i * hist[i];
  }

  if (total === 0) {
    return {
      total: 0,
      mean: 0,
      std: 0,
      min: 0,
      max: 0,
      median: 0,
      p1: 0,
      p99: 0,
      entropy: 0,
    };
  }

  const mean = weighted / total;
  let variance = 0;
  let min = 0;
  let max = 0;
  let entropy = 0;
  let foundMin = false;

  for (let i = 0; i < 256; i += 1) {
    const count = hist[i];
    if (count === 0) continue;
    if (!foundMin) {
      min = i;
      foundMin = true;
    }
    max = i;
    const diff = i - mean;
    variance += diff * diff * count;
    const p = count / total;
    entropy -= p * Math.log2(p);
  }

  return {
    total,
    mean,
    std: Math.sqrt(variance / total),
    min,
    max,
    median: histogramPercentile(hist, total, 0.5),
    p1: histogramPercentile(hist, total, 0.01),
    p99: histogramPercentile(hist, total, 0.99),
    entropy,
  };
}

export function buildEqualizationLUT(hist, total = null) {
  const n = total === null ? hist.reduce((sum, count) => sum + count, 0) : total;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) lut[i] = i;
  if (n <= 0) return lut;

  let cdfMin = 0;
  let cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    if (cumulative > 0) {
      cdfMin = cumulative;
      break;
    }
  }

  const denom = n - cdfMin;
  if (denom <= 0) return lut;

  cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    lut[i] = clampByte((255 * (cumulative - cdfMin)) / denom);
  }
  return lut;
}

export function applyLUT(image, lut, { mode = 'rgb' } = {}) {
  if (mode !== 'rgb' && mode !== 'luma') {
    throw new Error(`unsupported LUT mode: ${mode}`);
  }
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const n = width * height;

  if (mode === 'rgb') {
    for (let p = 0; p < data.length; p += 4) {
      out[p] = lut[data[p]];
      out[p + 1] = lut[data[p + 1]];
      out[p + 2] = lut[data[p + 2]];
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const oldLuma = lumaAt(data[p], data[p + 1], data[p + 2]);
    const mapped = lut[clampByte(oldLuma)];
    const delta = mapped - oldLuma;
    out[p] = clampByte(data[p] + delta);
    out[p + 1] = clampByte(data[p + 1] + delta);
    out[p + 2] = clampByte(data[p + 2] + delta);
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

function linearMap(black, white) {
  const lut = new Uint8ClampedArray(256);
  if (white <= black) {
    for (let i = 0; i < 256; i += 1) lut[i] = i;
    return lut;
  }
  for (let i = 0; i < 256; i += 1) {
    lut[i] = clampByte(((i - black) * 255) / (white - black));
  }
  return lut;
}

export function linearContrast(image, { black = 0, white = 255, mode = 'rgb' } = {}) {
  if (mode !== 'rgb' && mode !== 'luma') {
    throw new Error(`unsupported contrast mode: ${mode}`);
  }
  if (white <= black) {
    return image.clone();
  }
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const n = width * height;
  const scale = 255 / (white - black);

  if (mode === 'rgb') {
    for (let p = 0; p < data.length; p += 4) {
      out[p] = clampByte((data[p] - black) * scale);
      out[p + 1] = clampByte((data[p + 1] - black) * scale);
      out[p + 2] = clampByte((data[p + 2] - black) * scale);
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const oldLuma = lumaAt(data[p], data[p + 1], data[p + 2]);
    const delta = clampByte((oldLuma - black) * scale) - oldLuma;
    out[p] = clampByte(data[p] + delta);
    out[p + 1] = clampByte(data[p + 1] + delta);
    out[p + 2] = clampByte(data[p + 2] + delta);
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

export function autoLinearContrast(image, { clipPercent = 0.5, mode = 'rgb', perChannel = true } = {}) {
  const clip = Math.min(20, Math.max(0, clipPercent)) / 100;
  const { width, height } = image;

  if (mode === 'luma') {
    const hist = computeHistogram(image, 'luma');
    const total = width * height;
    const black = histogramPercentile(hist, total, clip);
    const white = histogramPercentile(hist, total, 1 - clip);
    return linearContrast(image, { black, white, mode: 'luma' });
  }
  if (mode !== 'rgb') {
    throw new Error(`unsupported contrast mode: ${mode}`);
  }

  if (!perChannel) {
    const hist = computeHistogram(image, 'luma');
    const total = width * height;
    const black = histogramPercentile(hist, total, clip);
    const white = histogramPercentile(hist, total, 1 - clip);
    return linearContrast(image, { black, white, mode: 'rgb' });
  }

  const channels = ['r', 'g', 'b'];
  const luts = channels.map((ch) => {
    const hist = computeHistogram(image, ch);
    const total = width * height;
    const black = histogramPercentile(hist, total, clip);
    const white = histogramPercentile(hist, total, 1 - clip);
    return linearMap(black, white);
  });

  const out = new Uint8ClampedArray(image.data.length);
  const d = image.data;
  for (let p = 0; p < d.length; p += 4) {
    out[p] = luts[0][d[p]];
    out[p + 1] = luts[1][d[p + 1]];
    out[p + 2] = luts[2][d[p + 2]];
    out[p + 3] = d[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

export function equalizeHistogram(image, { mode = 'hsv' } = {}) {
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const n = width * height;

  if (mode === 'rgb') {
    const luts = ['r', 'g', 'b'].map((ch) => buildEqualizationLUT(computeHistogram(image, ch)));
    for (let p = 0; p < data.length; p += 4) {
      out[p] = luts[0][data[p]];
      out[p + 1] = luts[1][data[p + 1]];
      out[p + 2] = luts[2][data[p + 2]];
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  if (mode === 'gray') {
    const lut = buildEqualizationLUT(computeHistogram(image, 'luma'));
    const lum = image.luma();
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      const v = lut[clampByte(lum[i])];
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  if (mode !== 'hsv') {
    throw new Error(`unsupported equalization mode: ${mode}`);
  }

  const lut = buildEqualizationLUT(computeHistogram(image, 'v'));
  for (let p = 0; p < data.length; p += 4) {
    const [h, s, v] = rgbToHsv(data[p], data[p + 1], data[p + 2]);
    const [r, g, b] = hsvToRgb(h, s, lut[clampByte(v * 255)] / 255);
    out[p] = r;
    out[p + 1] = g;
    out[p + 2] = b;
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

function tileBounds(size, tiles) {
  const requested = Math.trunc(Number(tiles));
  const safe = Number.isFinite(requested) && requested > 0 ? requested : 1;
  const count = Math.max(1, Math.min(safe, size));
  const bounds = new Int32Array(count + 1);
  for (let t = 0; t <= count; t += 1) {
    bounds[t] = Math.floor((t * size) / count);
  }
  for (let t = 1; t <= count; t += 1) {
    if (bounds[t] <= bounds[t - 1]) bounds[t] = bounds[t - 1] + 1;
  }
  bounds[count] = size;
  return bounds;
}

function tileLUT(hist, tilePixels, clipLimit) {
  const lut = new Uint8ClampedArray(256);
  let distinct = 0;
  let minBin = 256;
  let maxBin = -1;
  for (let i = 0; i < 256; i += 1) {
    if (hist[i] > 0) {
      distinct += 1;
      if (i < minBin) minBin = i;
      maxBin = i;
    }
  }
  if (distinct <= 1) {
    for (let i = 0; i < 256; i += 1) lut[i] = i;
    return lut;
  }

  const clip = clipLimit <= 0 ? Infinity : Math.max(1, Math.round((clipLimit * tilePixels) / 256));
  let excess = 0;
  for (let i = 0; i < 256; i += 1) {
    if (hist[i] > clip) {
      excess += hist[i] - clip;
      hist[i] = clip;
    }
  }

  if (excess > 0) {
    // Keep the redistribution inside the occupied intensity range so empty bins do not
    // dilute the CDF (important for very low-contrast tiles).
    const span = maxBin - minBin + 1;
    const base = Math.floor(excess / span);
    const remainder = excess % span;
    for (let i = minBin; i <= maxBin; i += 1) hist[i] += base;
    for (let i = 0; i < remainder; i += 1) hist[minBin + i] += 1;
  }

  let cdfMin = 0;
  let cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    if (cumulative > 0) {
      cdfMin = cumulative;
      break;
    }
  }
  const denom = tilePixels - cdfMin;
  if (denom <= 0) {
    for (let i = 0; i < 256; i += 1) lut[i] = i;
    return lut;
  }

  cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    lut[i] = clampByte((255 * (cumulative - cdfMin)) / denom);
  }
  return lut;
}

function claheValues(values, width, height, tilesX, tilesY, clipLimit) {
  const bx = tileBounds(width, tilesX);
  const by = tileBounds(height, tilesY);
  const nx = bx.length - 1;
  const ny = by.length - 1;
  const luts = new Array(nx * ny);

  for (let ty = 0; ty < ny; ty += 1) {
    const y0 = by[ty];
    const y1 = by[ty + 1];
    for (let tx = 0; tx < nx; tx += 1) {
      const x0 = bx[tx];
      const x1 = bx[tx + 1];
      const hist = new Uint32Array(256);
      for (let y = y0; y < y1; y += 1) {
        const row = y * width;
        for (let x = x0; x < x1; x += 1) {
          hist[clampByte(values[row + x])] += 1;
        }
      }
      luts[ty * nx + tx] = tileLUT(hist, (x1 - x0) * (y1 - y0), clipLimit);
    }
  }

  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    let gy = ((y + 0.5) * ny) / height - 0.5;
    gy = Math.min(ny - 1, Math.max(0, gy));
    const ty0 = Math.floor(gy);
    const ty1 = Math.min(ny - 1, ty0 + 1);
    const fy = gy - ty0;

    for (let x = 0; x < width; x += 1) {
      let gx = ((x + 0.5) * nx) / width - 0.5;
      gx = Math.min(nx - 1, Math.max(0, gx));
      const tx0 = Math.floor(gx);
      const tx1 = Math.min(nx - 1, tx0 + 1);
      const fx = gx - tx0;

      const v = clampByte(values[y * width + x]);
      const a = luts[ty0 * nx + tx0][v];
      const b = luts[ty0 * nx + tx1][v];
      const c = luts[ty1 * nx + tx0][v];
      const d = luts[ty1 * nx + tx1][v];
      const top = a + (b - a) * fx;
      const bottom = c + (d - c) * fx;
      out[y * width + x] = clampByte(top + (bottom - top) * fy);
    }
  }
  return out;
}

export function clahe(image, { tilesX = 8, tilesY = 8, clipLimit = 2.0, mode = 'hsv' } = {}) {
  const { width, height, data } = image;
  const n = width * height;
  const out = new Uint8ClampedArray(data.length);

  if (mode === 'rgb') {
    const channels = [0, 1, 2].map((off) => {
      const values = new Float32Array(n);
      for (let i = 0, p = off; i < n; i += 1, p += 4) values[i] = data[p];
      return claheValues(values, width, height, tilesX, tilesY, clipLimit);
    });
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      out[p] = channels[0][i];
      out[p + 1] = channels[1][i];
      out[p + 2] = channels[2][i];
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  let values;
  if (mode === 'gray') {
    values = image.luma();
  } else if (mode === 'hsv') {
    values = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      values[i] = Math.max(data[p], data[p + 1], data[p + 2]);
    }
  } else {
    throw new Error(`unsupported CLAHE mode: ${mode}`);
  }

  const mapped = claheValues(values, width, height, tilesX, tilesY, clipLimit);

  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    if (mode === 'gray') {
      const v = mapped[i];
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
    } else {
      const [h, s] = rgbToHsv(data[p], data[p + 1], data[p + 2]);
      const [r, g, b] = hsvToRgb(h, s, mapped[i] / 255);
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
    }
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

export function sharpnessMetric(image) {
  const { width, height } = image;
  const lum = image.luma();
  let sum = 0;
  let sumSq = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const c = lum[y * width + x];
      const l = lum[y * width + edgeIndex(x - 1, width, 'reflect')];
      const r = lum[y * width + edgeIndex(x + 1, width, 'reflect')];
      const u = lum[edgeIndex(y - 1, height, 'reflect') * width + x];
      const d = lum[edgeIndex(y + 1, height, 'reflect') * width + x];
      const lap = l + r + u + d - 4 * c;
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const n = width * height;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}
