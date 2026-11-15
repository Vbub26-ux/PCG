import { ImageBuffer, edgeIndex } from './imageBuffer.js';
import { rgbToHsv, hsvToRgb } from './color.js';

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function makeGaussianKernel1D(sigma, radius = null) {
  const s = Math.max(1e-6, Number(sigma) || 0);
  const r = radius === null || radius === undefined
    ? Math.max(1, Math.ceil(3 * s))
    : Math.max(0, Math.trunc(radius));
  const size = 2 * r + 1;
  const kernel = new Float64Array(size);
  const denom = 2 * s * s;
  let sum = 0;
  for (let i = 0; i < size; i += 1) {
    const d = i - r;
    const v = Math.exp(-(d * d) / denom);
    kernel[i] = v;
    sum += v;
  }
  if (sum > 0) {
    for (let i = 0; i < size; i += 1) kernel[i] /= sum;
  }
  return { kernel, radius: r };
}

export function makeBoxKernel1D(radius) {
  const r = Math.max(0, Math.trunc(radius));
  const size = 2 * r + 1;
  const kernel = new Float64Array(size);
  const v = 1 / size;
  for (let i = 0; i < size; i += 1) kernel[i] = v;
  return { kernel, radius: r };
}

function inferRadius(kernel, radius) {
  if (radius !== null && radius !== undefined) return Math.max(0, Math.trunc(radius));
  const size = Math.round(Math.sqrt(kernel.length));
  return Math.max(0, Math.trunc((size - 1) / 2));
}

export function convolve2D(image, kernel, { radius = null, edge = 'reflect' } = {}) {
  const r = inferRadius(kernel, radius);
  const size = 2 * r + 1;
  if (kernel.length !== size * size) {
    throw new RangeError('kernel size does not match radius');
  }
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        const iy = edgeIndex(y + dy, height, edge);
        if (iy < 0) continue;
        const krow = (dy + r) * size + r;
        const rowOffset = iy * width;
        for (let dx = -r; dx <= r; dx += 1) {
          const ix = edgeIndex(x + dx, width, edge);
          if (ix < 0) continue;
          const k = kernel[krow + dx];
          const p = (rowOffset + ix) * 4;
          sr += k * data[p];
          sg += k * data[p + 1];
          sb += k * data[p + 2];
        }
      }
      const p = (y * width + x) * 4;
      out[p] = clampByte(sr);
      out[p + 1] = clampByte(sg);
      out[p + 2] = clampByte(sb);
      out[p + 3] = data[p + 3];
    }
  }
  return new ImageBuffer(width, height, out);
}

function separableConvolve(image, kernel, radius, edge) {
  const { width, height, data } = image;
  const temp = new Float32Array(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let dx = -radius; dx <= radius; dx += 1) {
        const ix = edgeIndex(x + dx, width, edge);
        if (ix < 0) continue;
        const k = kernel[dx + radius];
        const p = (row + ix) * 4;
        sr += k * data[p];
        sg += k * data[p + 1];
        sb += k * data[p + 2];
      }
      const t = (row + x) * 3;
      temp[t] = sr;
      temp[t + 1] = sg;
      temp[t + 2] = sb;
    }
  }

  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const iy = edgeIndex(y + dy, height, edge);
        if (iy < 0) continue;
        const k = kernel[dy + radius];
        const t = (iy * width + x) * 3;
        sr += k * temp[t];
        sg += k * temp[t + 1];
        sb += k * temp[t + 2];
      }
      const p = (row + x) * 4;
      out[p] = clampByte(sr);
      out[p + 1] = clampByte(sg);
      out[p + 2] = clampByte(sb);
      out[p + 3] = data[p + 3];
    }
  }
  return new ImageBuffer(width, height, out);
}

export function gaussianBlur(image, { sigma = 1.2, radius = null, edge = 'reflect' } = {}) {
  const { kernel, radius: r } = makeGaussianKernel1D(sigma, radius);
  return separableConvolve(image, kernel, r, edge);
}

export function boxBlur(image, { radius = 1, edge = 'reflect' } = {}) {
  const { kernel, radius: r } = makeBoxKernel1D(radius);
  return separableConvolve(image, kernel, r, edge);
}

export function laplacianSharpen(image, {
  neighbors = 4,
  strength = 1.0,
  edge = 'reflect',
  lumaOnly = true,
} = {}) {
  if (neighbors !== 4 && neighbors !== 8) {
    throw new Error('neighbors must be 4 or 8');
  }
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const lum = lumaOnly ? image.luma() : null;
  const centerWeight = neighbors === 4 ? 4 : 8;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const p = i * 4;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumL = 0;

      const visit = (ix, iy) => {
        if (ix < 0 || iy < 0) return;
        const idx = iy * width + ix;
        if (lumaOnly) {
          sumL += lum[idx];
        } else {
          const q = idx * 4;
          sumR += data[q];
          sumG += data[q + 1];
          sumB += data[q + 2];
        }
      };

      if (neighbors === 4) {
        visit(edgeIndex(x - 1, width, edge), y);
        visit(edgeIndex(x + 1, width, edge), y);
        visit(x, edgeIndex(y - 1, height, edge));
        visit(x, edgeIndex(y + 1, height, edge));
      } else {
        for (let dy = -1; dy <= 1; dy += 1) {
          const iy = edgeIndex(y + dy, height, edge);
          if (iy < 0) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            visit(edgeIndex(x + dx, width, edge), iy);
          }
        }
      }

      if (lumaOnly) {
        const lap = sumL - centerWeight * lum[i];
        const delta = strength * lap;
        out[p] = clampByte(data[p] + delta);
        out[p + 1] = clampByte(data[p + 1] + delta);
        out[p + 2] = clampByte(data[p + 2] + delta);
      } else {
        out[p] = clampByte(data[p] + strength * (sumR - centerWeight * data[p]));
        out[p + 1] = clampByte(data[p + 1] + strength * (sumG - centerWeight * data[p + 1]));
        out[p + 2] = clampByte(data[p + 2] + strength * (sumB - centerWeight * data[p + 2]));
      }
      out[p + 3] = data[p + 3];
    }
  }
  return new ImageBuffer(width, height, out);
}

function highFrequencyBoost(image, {
  sigma = 1.2,
  radius = null,
  amount = 1.0,
  threshold = 0,
  edge = 'reflect',
  lumaOnly = true,
} = {}) {
  const blurred = gaussianBlur(image, { sigma, radius, edge });
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const n = width * height;
  const cutoff = Math.abs(threshold);

  if (lumaOnly) {
    const lum = image.luma();
    const blurLum = blurred.luma();
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      let diff = lum[i] - blurLum[i];
      if (Math.abs(diff) < cutoff) diff = 0;
      const delta = amount * diff;
      out[p] = clampByte(data[p] + delta);
      out[p + 1] = clampByte(data[p + 1] + delta);
      out[p + 2] = clampByte(data[p + 2] + delta);
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  for (let p = 0; p < data.length; p += 4) {
    for (let c = 0; c < 3; c += 1) {
      let diff = data[p + c] - blurred.data[p + c];
      if (Math.abs(diff) < cutoff) diff = 0;
      out[p + c] = clampByte(data[p + c] + amount * diff);
    }
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

export function unsharpMask(image, {
  sigma = 1.2,
  radius = null,
  amount = 1.0,
  threshold = 0,
  edge = 'reflect',
  lumaOnly = true,
} = {}) {
  return highFrequencyBoost(image, { sigma, radius, amount, threshold, edge, lumaOnly });
}

export function highBoost(image, {
  sigma = 1.2,
  radius = null,
  amount = 1.0,
  threshold = 0,
  edge = 'reflect',
  lumaOnly = true,
} = {}) {
  return highFrequencyBoost(image, { sigma, radius, amount, threshold, edge, lumaOnly });
}

export function highPass(image, { sigma = 1.2, radius = null, edge = 'reflect', amplify = 1.0 } = {}) {
  const { width, height, data } = image;
  const lum = image.luma();
  const blurred = gaussianBlur(image, { sigma, radius, edge });
  const blurLum = blurred.luma();
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0, p = 0; i < lum.length; i += 1, p += 4) {
    const v = clampByte(128 + amplify * (lum[i] - blurLum[i]));
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}

export function sharpen3x3(image, { strength = 1.0, edge = 'reflect', lumaOnly = true } = {}) {
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);

  function neighborSum(getValue, x, y) {
    let sum = 0;
    const l = edgeIndex(x - 1, width, edge);
    const r = edgeIndex(x + 1, width, edge);
    const u = edgeIndex(y - 1, height, edge);
    const d = edgeIndex(y + 1, height, edge);
    if (l >= 0) sum += getValue(y * width + l);
    if (r >= 0) sum += getValue(y * width + r);
    if (u >= 0) sum += getValue(u * width + x);
    if (d >= 0) sum += getValue(d * width + x);
    return sum;
  }

  if (lumaOnly) {
    const lum = image.luma();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        const p = i * 4;
        const sharpened = 5 * lum[i] - neighborSum((idx) => lum[idx], x, y);
        const delta = strength * (sharpened - lum[i]);
        out[p] = clampByte(data[p] + delta);
        out[p + 1] = clampByte(data[p + 1] + delta);
        out[p + 2] = clampByte(data[p + 2] + delta);
        out[p + 3] = data[p + 3];
      }
    }
    return new ImageBuffer(width, height, out);
  }

  function channelValue(idx, c) {
    return data[idx * 4 + c];
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const p = i * 4;
      for (let c = 0; c < 3; c += 1) {
        const sharpened = 5 * data[p + c] - neighborSum((idx) => channelValue(idx, c), x, y);
        out[p + c] = clampByte(data[p + c] + strength * (sharpened - data[p + c]));
      }
      out[p + 3] = data[p + 3];
    }
  }
  return new ImageBuffer(width, height, out);
}

export function sobelGradient(image, { edge = 'reflect' } = {}) {
  const { width, height, data } = image;
  const lum = image.luma();
  const n = width * height;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const magnitude = new Float32Array(n);
  const angle = new Float32Array(n);
  let maxMag = 0;

  const sample = (x, y) => {
    const ix = edgeIndex(x, width, edge);
    const iy = edgeIndex(y, height, edge);
    if (ix < 0 || iy < 0) return 0;
    return lum[iy * width + ix];
  };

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
      const i = y * width + x;
      gx[i] = sx;
      gy[i] = sy;
      const m = Math.hypot(sx, sy);
      magnitude[i] = m;
      if (m > maxMag) maxMag = m;
      angle[i] = Math.atan2(sy, sx);
    }
  }

  const magData = new Uint8ClampedArray(data.length);
  const dirData = new Uint8ClampedArray(data.length);
  const inv = maxMag > 0 ? 1 / maxMag : 0;

  for (let i = 0, p = 0; i < n; i += 1, p += 4) {
    const norm = magnitude[i] * inv;
    const m = clampByte(norm * 255);
    magData[p] = m;
    magData[p + 1] = m;
    magData[p + 2] = m;
    magData[p + 3] = data[p + 3];

    let hue = (angle[i] * 180) / Math.PI;
    if (hue < 0) hue += 360;
    const [r, g, b] = hsvToRgb(hue, 1, norm);
    dirData[p] = r;
    dirData[p + 1] = g;
    dirData[p + 2] = b;
    dirData[p + 3] = 255;
  }

  return {
    magnitude: new ImageBuffer(width, height, magData),
    angle,
    directionMap: new ImageBuffer(width, height, dirData),
  };
}

export function convolveStripeRGBA(stripe, width, stripeHeight, kernel1D, radius, edge, coreStart, coreRows) {
  if (!stripe || stripe.length !== width * stripeHeight * 4) {
    throw new RangeError('stripe length does not match width and stripeHeight');
  }
  const r = Math.max(0, Math.trunc(radius));
  if (kernel1D.length !== 2 * r + 1) {
    throw new RangeError('kernel length does not match radius');
  }
  if (!Number.isInteger(coreStart) || !Number.isInteger(coreRows) || coreStart < 0 || coreRows < 0 || coreStart + coreRows > stripeHeight) {
    throw new RangeError('invalid core range');
  }

  const temp = new Float32Array(width * stripeHeight * 3);
  for (let sy = 0; sy < stripeHeight; sy += 1) {
    const row = sy * width;
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let dx = -r; dx <= r; dx += 1) {
        const ix = edgeIndex(x + dx, width, edge);
        if (ix < 0) continue;
        const k = kernel1D[dx + r];
        const p = (row + ix) * 4;
        sr += k * stripe[p];
        sg += k * stripe[p + 1];
        sb += k * stripe[p + 2];
      }
      const t = (row + x) * 3;
      temp[t] = sr;
      temp[t + 1] = sg;
      temp[t + 2] = sb;
    }
  }

  const out = new Uint8ClampedArray(width * coreRows * 4);
  for (let oy = 0; oy < coreRows; oy += 1) {
    const sy = coreStart + oy;
    const row = sy * width;
    const outRow = (oy * width) * 4;
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        let iy = sy + dy;
        if (iy < 0 || iy >= stripeHeight) {
          if (edge === 'zero') continue;
          iy = iy < 0 ? 0 : stripeHeight - 1;
        }
        const k = kernel1D[dy + r];
        const t = (iy * width + x) * 3;
        sr += k * temp[t];
        sg += k * temp[t + 1];
        sb += k * temp[t + 2];
      }
      const p = outRow + x * 4;
      out[p] = clampByte(sr);
      out[p + 1] = clampByte(sg);
      out[p + 2] = clampByte(sb);
      out[p + 3] = stripe[(row + x) * 4 + 3];
    }
  }
  return out;
}
