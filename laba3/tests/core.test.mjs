import test from 'node:test';
import assert from 'node:assert/strict';

import { ImageBuffer, edgeIndex } from '../js/core/imageBuffer.js';
import { luma, rgbToHsv, hsvToRgb } from '../js/core/color.js';
import {
  CHANNELS,
  computeHistogram,
  computeAllHistograms,
  histogramStats,
  buildEqualizationLUT,
  applyLUT,
  linearContrast,
  autoLinearContrast,
  equalizeHistogram,
  clahe,
  sharpnessMetric,
} from '../js/core/histogram.js';
import {
  makeGaussianKernel1D,
  makeBoxKernel1D,
  convolve2D,
  gaussianBlur,
  boxBlur,
  laplacianSharpen,
  unsharpMask,
  highBoost,
  highPass,
  sharpen3x3,
  sobelGradient,
  convolveStripeRGBA,
} from '../js/core/filters.js';
import {
  supportsParallel,
  BlurWorkerPool,
  parallelGaussianBlur,
  parallelUnsharpMask,
} from '../js/core/parallel.js';

function makeLcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeImage(width, height, fn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const v = fn(x, y, i);
      const p = i * 4;
      if (Array.isArray(v)) {
        data[p] = v[0];
        data[p + 1] = v[1];
        data[p + 2] = v[2];
        data[p + 3] = v.length > 3 ? v[3] : 255;
      } else {
        data[p] = v;
        data[p + 1] = v;
        data[p + 2] = v;
        data[p + 3] = 255;
      }
    }
  }
  return new ImageBuffer(width, height, data);
}

function maxChannelDiff(a, b) {
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let max = 0;
  for (let p = 0; p < a.data.length; p += 4) {
    for (let c = 0; c < 3; c += 1) {
      max = Math.max(max, Math.abs(a.data[p + c] - b.data[p + c]));
    }
  }
  return max;
}

function localContrast(image) {
  const lum = image.luma();
  let sum = 0;
  let count = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 1; x < image.width; x += 1) {
      sum += Math.abs(lum[y * image.width + x] - lum[y * image.width + x - 1]);
      count += 1;
    }
  }
  return sum / count;
}

function meanLuma(image) {
  const lum = image.luma();
  let sum = 0;
  for (let i = 0; i < lum.length; i += 1) sum += lum[i];
  return sum / lum.length;
}

function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

test('edgeIndex implements clamp/reflect/mirror/wrap/zero for size 5', () => {
  const indices = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
  assert.deepEqual(indices.map((i) => edgeIndex(i, 5, 'clamp')), [0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 4]);
  assert.deepEqual(indices.map((i) => edgeIndex(i, 5, 'reflect')), [4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 4]);
  assert.deepEqual(indices.map((i) => edgeIndex(i, 5, 'mirror')), [3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3]);
  assert.deepEqual(indices.map((i) => edgeIndex(i, 5, 'wrap')), [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0]);
  assert.deepEqual(indices.map((i) => edgeIndex(i, 5, 'zero')), [-1, -1, -1, -1, -1, 0, 1, 2, 3, 4, -1]);

  const size7 = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
  assert.deepEqual(size7.map((i) => edgeIndex(i, 7, 'reflect')), [4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(size7.map((i) => edgeIndex(i, 7, 'mirror')), [5, 4, 3, 2, 1, 0, 1, 2, 3, 4, 5]);

  assert.equal(edgeIndex(-1, 7, 'reflect'), 0);
  assert.equal(edgeIndex(7, 7, 'reflect'), 6);
  assert.equal(edgeIndex(-1, 7, 'mirror'), 1);
  assert.equal(edgeIndex(7, 7, 'mirror'), 5);

  for (const mode of ['clamp', 'reflect', 'mirror', 'wrap', 'zero']) {
    assert.equal(edgeIndex(-1, 1, mode), mode === 'zero' ? -1 : 0);
    assert.equal(edgeIndex(0, 1, mode), 0);
    assert.equal(edgeIndex(1, 1, mode), mode === 'zero' ? -1 : 0);
  }
});

test('ImageBuffer pixel access, grayscale conversion, luma and cloning', () => {
  const data = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 128,
  ]);
  const image = ImageBuffer.fromRGBA(2, 1, data);
  assert.deepEqual(image.getPixel(0, 0), [255, 0, 0, 255]);
  assert.deepEqual(image.getPixel(1, 0), [0, 255, 0, 128]);

  image.setPixel(0, 0, 10, 20, 30);
  assert.deepEqual(image.getPixel(0, 0), [10, 20, 30, 255]);
  const lum = image.luma();
  assert.equal(lum.length, 2);
  assert.ok(Math.abs(lum[0] - luma(10, 20, 30)) < 1e-5);

  const gray = ImageBuffer.fromGray(2, 1, new Uint8Array([0, 255]));
  assert.deepEqual(gray.getPixel(0, 0), [0, 0, 0, 255]);
  assert.deepEqual(gray.getPixel(1, 0), [255, 255, 255, 255]);

  const clone = image.clone();
  assert.notEqual(clone.data, image.data);
  clone.setPixel(1, 0, 1, 2, 3, 4);
  assert.deepEqual(image.getPixel(1, 0), [0, 255, 0, 128]);

  const copy = image.toRGBA();
  assert.notEqual(copy, image.data);
  copy[0] = 99;
  assert.equal(image.getPixel(0, 0)[0], 10);
});

test('RGB <-> HSV round-trip stays within one intensity level', () => {
  const values = [0, 32, 64, 96, 128, 160, 192, 224, 255];
  for (const r of values) {
    for (const g of values) {
      for (const b of values) {
        const [h, s, v] = rgbToHsv(r, g, b);
        assert.ok(h >= 0 && h < 360);
        assert.ok(s >= 0 && s <= 1);
        assert.ok(v >= 0 && v <= 1);
        const [rr, gg, bb] = hsvToRgb(h, s, v);
        assert.ok(Math.abs(rr - r) <= 1, `r ${r} -> ${rr}`);
        assert.ok(Math.abs(gg - g) <= 1, `g ${g} -> ${gg}`);
        assert.ok(Math.abs(bb - b) <= 1, `b ${b} -> ${bb}`);
      }
    }
  }
  assert.deepEqual(hsvToRgb(360, 1, 1), hsvToRgb(0, 1, 1));
  assert.deepEqual(hsvToRgb(720, 1, 1), hsvToRgb(0, 1, 1));
});

test('histograms count every pixel and stats are sane', () => {
  const rand = makeLcg(12345);
  const image = makeImage(64, 48, () => [
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
  ]);
  const all = computeAllHistograms(image);
  const total = 64 * 48;
  assert.deepEqual(Object.keys(all).sort(), [...CHANNELS].sort());
  for (const channel of CHANNELS) {
    let sum = 0;
    for (let i = 0; i < 256; i += 1) sum += all[channel][i];
    assert.equal(sum, total);
    const direct = computeHistogram(image, channel);
    assert.deepEqual(Array.from(direct), Array.from(all[channel]));
  }

  const stats = histogramStats(all.luma);
  assert.equal(stats.total, total);
  assert.ok(stats.min >= 0 && stats.max <= 255);
  assert.ok(stats.mean >= stats.min && stats.mean <= stats.max);
  assert.ok(stats.std > 0);
  assert.ok(stats.entropy > 0 && stats.entropy <= 8);
  assert.ok(stats.p1 <= stats.median);
  assert.ok(stats.median <= stats.p99);

  const empty = histogramStats(new Uint32Array(256));
  assert.deepEqual(empty, {
    total: 0, mean: 0, std: 0, min: 0, max: 0, median: 0, p1: 0, p99: 0, entropy: 0,
  });
});

test('linear contrast maps bounds, clamps, and auto contrast expands range', () => {
  const image = makeImage(6, 1, (x) => [0, 50, 100, 150, 200, 255][x]);
  const mapped = linearContrast(image, { black: 50, white: 200 });
  const values = [];
  for (let x = 0; x < 6; x += 1) values.push(mapped.getPixel(x, 0)[0]);
  assert.deepEqual(values, [0, 0, 85, 170, 255, 255]);

  const low = makeImage(64, 48, (x) => Math.round(100 + (x * 50) / 63));
  const before = histogramStats(computeHistogram(low, 'luma')).std;
  const expanded = autoLinearContrast(low, { clipPercent: 0.5 });
  const after = histogramStats(computeHistogram(expanded, 'luma')).std;
  assert.ok(after > before, `std ${before} -> ${after}`);

  const shared = autoLinearContrast(low, { clipPercent: 0, perChannel: false });
  assert.ok(histogramStats(computeHistogram(shared, 'luma')).std > before);

  const shifted = makeImage(4, 1, (x) => [50, 100, 150, 200][x]);
  const clippedZero = autoLinearContrast(shifted, { clipPercent: 0 });
  assert.equal(clippedZero.getPixel(0, 0)[0], 0);
  assert.equal(clippedZero.getPixel(3, 0)[0], 255);
});

test('histogram equalization spans the range, is monotone, and keeps HSV hue', () => {
  const gradient = makeImage(64, 48, (x, y) => Math.round(64 + ((x + y) * 128) / 110));
  const equalized = equalizeHistogram(gradient, { mode: 'gray' });
  const stats = histogramStats(computeHistogram(equalized, 'luma'));
  assert.ok(stats.min <= 1, `min=${stats.min}`);
  assert.ok(stats.max >= 254, `max=${stats.max}`);

  const lut = buildEqualizationLUT(computeHistogram(gradient, 'luma'));
  for (let i = 1; i < 256; i += 1) assert.ok(lut[i] >= lut[i - 1]);

  const flat = ImageBuffer.fromGray(16, 8, new Uint8Array(16 * 8).fill(77));
  const flatEqualized = equalizeHistogram(flat, { mode: 'gray' });
  assert.deepEqual(flatEqualized.getPixel(3, 3), [77, 77, 77, 255]);

  const colored = makeImage(48, 32, (x, y) => {
    const shade = 70 + ((x * 3 + y) % 120);
    if (x < 16) return [shade + 80, 60, 60];
    if (x < 32) return [60, shade + 70, 70];
    return [70, 70, shade + 90];
  });
  const rgbEq = equalizeHistogram(colored, { mode: 'rgb' });
  const hsvEq = equalizeHistogram(colored, { mode: 'hsv' });
  assert.ok(maxChannelDiff(rgbEq, hsvEq) > 0);

  for (const [x, y] of [[4, 4], [20, 10], [40, 20], [10, 25], [28, 6], [44, 3]]) {
    const before = rgbToHsv(...colored.getPixel(x, y).slice(0, 3));
    const after = rgbToHsv(...hsvEq.getPixel(x, y).slice(0, 3));
    if (after[1] > 0.05 && after[2] > 0.05) {
      assert.ok(hueDistance(before[0], after[0]) < 8, `hue ${before[0]} -> ${after[0]}`);
    }
  }
});

test('CLAHE is deterministic, local-contrast improving, and handles awkward sizes', () => {
  const textLike = makeImage(61, 47, (x, y) => {
    const glyph = (x % 7 < 2 || y % 6 < 2 || ((x * y) % 29 < 4)) ? 24 : 0;
    return 108 + glyph + Math.round((x * 12) / 60);
  });
  const before = localContrast(textLike);
  const once = clahe(textLike, { tilesX: 8, tilesY: 8, clipLimit: 2, mode: 'gray' });
  const twice = clahe(textLike, { tilesX: 8, tilesY: 8, clipLimit: 2, mode: 'gray' });
  const after = localContrast(once);
  assert.ok(after > before, `local contrast ${before} -> ${after}`);
  assert.deepEqual(Array.from(once.data), Array.from(twice.data));

  for (const p of once.data) assert.ok(Number.isFinite(p) && p >= 0 && p <= 255);

  const constant = makeImage(17, 13, () => [128, 128, 128]);
  for (const mode of ['gray', 'hsv', 'rgb']) {
    const out = clahe(constant, { tilesX: 4, tilesY: 4, clipLimit: 2, mode });
    for (let i = 0; i < out.data.length; i += 4) {
      assert.equal(out.data[i], 128);
      assert.equal(out.data[i + 1], 128);
      assert.equal(out.data[i + 2], 128);
    }
  }

  const singleTile = clahe(textLike, { tilesX: 1, tilesY: 1, clipLimit: 0, mode: 'gray' });
  for (const p of singleTile.data) assert.ok(p >= 0 && p <= 255);

  const tiny = clahe(makeImage(1, 1, () => [40, 50, 60]), { tilesX: 8, tilesY: 8, mode: 'hsv' });
  assert.deepEqual(tiny.getPixel(0, 0), [40, 50, 60, 255]);
});

test('separable Gaussian and box blurs match generic 2D convolution', () => {
  const rand = makeLcg(777);
  const image = makeImage(32, 24, () => [
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
  ]);

  const g = makeGaussianKernel1D(1.0, 2);
  const outer = new Float64Array(g.kernel.length * g.kernel.length);
  for (let y = 0; y < g.kernel.length; y += 1) {
    for (let x = 0; x < g.kernel.length; x += 1) {
      outer[y * g.kernel.length + x] = g.kernel[y] * g.kernel[x];
    }
  }
  const genericGauss = convolve2D(image, outer, { radius: g.radius, edge: 'reflect' });
  const sepGauss = gaussianBlur(image, { sigma: 1.0, radius: 2, edge: 'reflect' });
  assert.ok(maxChannelDiff(genericGauss, sepGauss) <= 2);

  const b = makeBoxKernel1D(1);
  const boxOuter = new Float64Array(9);
  for (let y = 0; y < 3; y += 1) {
    for (let x = 0; x < 3; x += 1) boxOuter[y * 3 + x] = b.kernel[y] * b.kernel[x];
  }
  const genericBox = convolve2D(image, boxOuter, { radius: 1, edge: 'reflect' });
  const sepBox = boxBlur(image, { radius: 1, edge: 'reflect' });
  assert.ok(maxChannelDiff(genericBox, sepBox) <= 2);
});

test('all edge modes are finite and reflect/clamp differ near borders', () => {
  const rand = makeLcg(4242);
  const image = makeImage(16, 12, () => [
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
  ]);
  const outputs = {};
  for (const mode of ['clamp', 'reflect', 'mirror', 'wrap', 'zero']) {
    const blurred = boxBlur(image, { radius: 2, edge: mode });
    let changed = false;
    for (let i = 0; i < blurred.data.length; i += 1) {
      assert.ok(Number.isFinite(blurred.data[i]));
      if (blurred.data[i] !== image.data[i]) changed = true;
    }
    assert.ok(changed, `${mode} should change the image`);
    outputs[mode] = blurred;
  }
  assert.ok(maxChannelDiff(outputs.reflect, outputs.clamp) > 0);
  assert.ok(maxChannelDiff(outputs.mirror, outputs.reflect) > 0);
});

test('Laplacian, unsharp mask and high boost increase sharpness', () => {
  const pattern = makeImage(64, 48, (x, y) => {
    const v = ((x % 16 < 4) !== (y % 12 < 4) || (x * y) % 41 < 5) ? 210 : 45;
    return v;
  });
  const blurred = gaussianBlur(pattern, { sigma: 1.5, radius: 4 });
  const before = sharpnessMetric(blurred);
  assert.ok(before > 0);

  const variants = [
    laplacianSharpen(blurred, { neighbors: 4, strength: 2.5 }),
    laplacianSharpen(blurred, { neighbors: 8, strength: 2.0 }),
    unsharpMask(blurred, { sigma: 1.2, radius: 3, amount: 2.0, threshold: 0 }),
    highBoost(blurred, { sigma: 1.2, radius: 3, amount: 2.0 }),
  ];
  for (const out of variants) {
    assert.ok(sharpnessMetric(out) > before);
    for (const p of out.data) assert.ok(p >= 0 && p <= 255);
  }

  const rgbSharp = sharpen3x3(blurred, { strength: 1.5, lumaOnly: false });
  assert.ok(sharpnessMetric(rgbSharp) > before);

  const hp = highPass(blurred, { sigma: 1.2, radius: 3, amplify: 2 });
  for (let i = 0; i < hp.data.length; i += 4) {
    assert.equal(hp.data[i], hp.data[i + 1]);
    assert.equal(hp.data[i], hp.data[i + 2]);
  }
});

test('Sobel angles match edge orientation and direction map is valid RGBA', () => {
  const vertical = makeImage(32, 24, (x) => (x < 16 ? 0 : 255));
  const v = sobelGradient(vertical, { edge: 'reflect' });
  const va = v.angle[12 * 32 + 16];
  assert.ok(Math.abs(Math.sin(va)) < 1e-3, `vertical sin=${Math.sin(va)}`);
  assert.ok(Math.abs(Math.cos(va)) > 0.999, `vertical cos=${Math.cos(va)}`);

  const horizontal = makeImage(32, 24, (x, y) => (y < 12 ? 0 : 255));
  const h = sobelGradient(horizontal, { edge: 'reflect' });
  const hb = h.angle[12 * 32 + 16];
  const ht = h.angle[11 * 32 + 16];
  assert.ok(Math.abs(Math.abs(hb) - Math.PI / 2) < 1e-3, `horizontal bottom=${hb}`);
  assert.ok(Math.abs(Math.abs(ht) - Math.PI / 2) < 1e-3, `horizontal top=${ht}`);

  assert.equal(v.directionMap.data.length, 32 * 24 * 4);
  assert.equal(v.angle.length, 32 * 24);
  for (let p = 0; p < v.directionMap.data.length; p += 4) {
    assert.equal(v.directionMap.data[p + 3], 255);
    for (let c = 0; c < 3; c += 1) {
      assert.ok(v.directionMap.data[p + c] >= 0 && v.directionMap.data[p + c] <= 255);
    }
  }
});

test('convolveStripeRGBA matches full separable blur for an interior stripe', () => {
  const rand = makeLcg(31);
  const image = makeImage(32, 24, () => [
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
  ]);
  const { kernel, radius } = makeGaussianKernel1D(1.0, 2);
  const coreStart = 5;
  const coreRows = 10;
  const stripeHeight = coreRows + 2 * radius;
  const stripe = new Uint8ClampedArray(32 * stripeHeight * 4);
  for (let sy = 0; sy < stripeHeight; sy += 1) {
    const sourceY = coreStart + sy - radius;
    assert.ok(sourceY >= 0 && sourceY < 24);
    stripe.set(
      image.data.subarray(sourceY * 32 * 4, (sourceY + 1) * 32 * 4),
      sy * 32 * 4,
    );
  }

  const core = convolveStripeRGBA(stripe, 32, stripeHeight, kernel, radius, 'reflect', radius, coreRows);
  assert.equal(core.length, 32 * coreRows * 4);
  const full = gaussianBlur(image, { sigma: 1.0, radius: 2 });
  let max = 0;
  for (let oy = 0; oy < coreRows; oy += 1) {
    const fullRow = (coreStart + oy) * 32 * 4;
    const coreRow = oy * 32 * 4;
    for (let x = 0; x < 32 * 4; x += 1) {
      max = Math.max(max, Math.abs(core[coreRow + x] - full.data[fullRow + x]));
    }
  }
  assert.ok(max <= 1, `max stripe difference ${max}`);
});

test('core is DOM-free and parallel API falls back safely in Node', async () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(typeof document, 'undefined');
  assert.equal(supportsParallel(), false);

  const rand = makeLcg(909);
  const image = makeImage(40, 30, () => [
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
    Math.floor(rand() * 256),
  ]);

  let progressCalls = 0;
  const par = await parallelGaussianBlur(image, {
    sigma: 1.0,
    radius: 2,
    threads: 4,
    onProgress: () => { progressCalls += 1; },
  });
  const ref = gaussianBlur(image, { sigma: 1.0, radius: 2 });
  assert.ok(maxChannelDiff(par, ref) <= 1);
  assert.ok(progressCalls >= 1);

  const parSharp = await parallelUnsharpMask(image, {
    sigma: 1.0,
    radius: 2,
    amount: 1.5,
    threads: 3,
  });
  const refSharp = unsharpMask(image, { sigma: 1.0, radius: 2, amount: 1.5 });
  assert.ok(maxChannelDiff(parSharp, refSharp) <= 1);

  const pool = new BlurWorkerPool(2);
  const poolOut = await pool.blur(image, { sigma: 1.0, radius: 2 });
  pool.terminate();
  assert.ok(maxChannelDiff(poolOut, ref) <= 1);
});

test('LUT application and histogram helpers behave at degenerate inputs', () => {
  const image = makeImage(3, 1, (x) => [[10, 20, 30], [40, 50, 60], [70, 80, 90]][x]);
  const identity = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i += 1) identity[i] = i;
  assert.equal(maxChannelDiff(applyLUT(image, identity, { mode: 'rgb' }), image), 0);
  const lumaOut = applyLUT(image, identity, { mode: 'luma' });
  assert.equal(maxChannelDiff(lumaOut, image), 0);

  const emptyLut = buildEqualizationLUT(new Uint32Array(256));
  assert.deepEqual(Array.from(emptyLut), Array.from(identity));

  const mean = meanLuma(image);
  assert.ok(mean > 0 && mean < 255);
});
