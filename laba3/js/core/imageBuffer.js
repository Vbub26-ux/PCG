import { luma as lumaAt } from './color.js';

const EDGE_MODES = new Set(['clamp', 'reflect', 'mirror', 'wrap', 'zero']);

export function edgeIndex(index, size, mode = 'reflect') {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError('size must be an integer >= 1');
  }
  if (!EDGE_MODES.has(mode)) {
    throw new Error(`unknown edge mode: ${mode}`);
  }

  const i = Math.trunc(index);

  if (size === 1) {
    return mode === 'zero' && (i < 0 || i >= 1) ? -1 : 0;
  }

  if (mode === 'clamp') {
    return i < 0 ? 0 : i >= size ? size - 1 : i;
  }
  if (mode === 'zero') {
    return i < 0 || i >= size ? -1 : i;
  }
  if (mode === 'wrap') {
    return ((i % size) + size) % size;
  }
  if (mode === 'reflect') {
    // Half-sample symmetric reflection (edge value repeated), size 5:
    // ... 3 2 1 0 | 0 1 2 3 4 | 3 2 ...
    const period = 2 * size;
    let m = ((i % period) + period) % period;
    if (m >= size) m = period - 1 - m;
    return m;
  }

  // Whole-sample symmetric reflection (edge value not repeated), size 5:
  // ... 4 3 2 1 | 0 1 2 3 4 | 3 2 ...
  const period = 2 * (size - 1);
  let m = ((i % period) + period) % period;
  if (m >= size) m = period - m;
  return m;
}

export class ImageBuffer {
  constructor(width, height, data) {
    if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
      throw new RangeError('width and height must be integers >= 1');
    }
    const expected = width * height * 4;
    if (!data || data.length !== expected) {
      throw new RangeError(`RGBA data must have length ${expected}`);
    }
    this.width = width;
    this.height = height;
    this.data = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data);
  }

  static fromRGBA(width, height, data) {
    return new ImageBuffer(width, height, data);
  }

  static fromGray(width, height, gray) {
    if (!gray || gray.length !== width * height) {
      throw new RangeError(`gray data must have length ${width * height}`);
    }
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
      const v = gray[i];
      rgba[p] = v;
      rgba[p + 1] = v;
      rgba[p + 2] = v;
      rgba[p + 3] = 255;
    }
    return new ImageBuffer(width, height, rgba);
  }

  clone() {
    return new ImageBuffer(this.width, this.height, new Uint8ClampedArray(this.data));
  }

  getPixel(x, y) {
    const p = (y * this.width + x) * 4;
    return [this.data[p], this.data[p + 1], this.data[p + 2], this.data[p + 3]];
  }

  setPixel(x, y, r, g, b, a = 255) {
    const p = (y * this.width + x) * 4;
    this.data[p] = r;
    this.data[p + 1] = g;
    this.data[p + 2] = b;
    this.data[p + 3] = a;
  }

  luma() {
    const out = new Float32Array(this.width * this.height);
    const d = this.data;
    for (let i = 0, p = 0; i < out.length; i += 1, p += 4) {
      out[i] = lumaAt(d[p], d[p + 1], d[p + 2]);
    }
    return out;
  }

  toRGBA() {
    return new Uint8ClampedArray(this.data);
  }
}
