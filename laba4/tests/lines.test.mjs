import test from 'node:test';
import assert from 'node:assert/strict';

import { VirtualGrid } from '../js/core/virtualGrid.js';
import { RasterEngine } from '../js/core/rasterEngine.js';

const OFFSET = 50;
const SIZE = 101;

function collect(algorithm, x0, y0, x1, y1, width = SIZE, height = SIZE) {
  const grid = new VirtualGrid(width, height);
  algorithm(grid, x0 + OFFSET, y0 + OFFSET, x1 + OFFSET, y1 + OFFSET);
  const pixels = [];
  grid.forEachFilled((x, y, intensity) => pixels.push([x, y, intensity]));
  return { grid, pixels };
}

function key(x, y) {
  return `${x},${y}`;
}

function pixelSet(algorithm, x0, y0, x1, y1) {
  const { pixels } = collect(algorithm, x0, y0, x1, y1);
  return new Set(pixels.map(([x, y]) => key(x, y)));
}

function assertEndpoint(set, x, y) {
  assert.ok(set.has(key(x + OFFSET, y + OFFSET)), `нет конца (${x}, ${y})`);
}

function sortedPixels(pixels) {
  const dx = pixels[pixels.length - 1][0] - pixels[0][0];
  const dy = pixels[pixels.length - 1][1] - pixels[0][1];
  const dominantX = Math.abs(dx) >= Math.abs(dy);
  return [...pixels].sort((a, b) => (
    dominantX ? (a[0] - b[0] || a[1] - b[1]) : (a[1] - b[1] || a[0] - b[0])
  ));
}

function assertNoGaps(pixels) {
  const ordered = sortedPixels(pixels);
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const next = ordered[i];
    const chebyshev = Math.max(Math.abs(next[0] - prev[0]), Math.abs(next[1] - prev[1]));
    assert.ok(chebyshev <= 1, `разрыв между ${prev} и ${next}`);
  }
}

function assertMonotonic(pixels) {
  const ordered = sortedPixels(pixels);
  const dx = ordered[ordered.length - 1][0] - ordered[0][0];
  const dy = ordered[ordered.length - 1][1] - ordered[0][1];
  const dominantX = Math.abs(dx) >= Math.abs(dy);
  for (let i = 1; i < ordered.length; i += 1) {
    const prev = ordered[i - 1];
    const next = ordered[i];
    if (dominantX) assert.ok(next[0] >= prev[0]);
    else assert.ok(next[1] >= prev[1]);
  }
}

const OCTANT_PAIRS = [
  [0, 0, 17, 4],
  [0, 0, 4, 17],
  [0, 0, -4, 17],
  [0, 0, -17, 4],
  [0, 0, -17, -4],
  [0, 0, -4, -17],
  [0, 0, 4, -17],
  [0, 0, 17, -4],
];

test('Брезенхем: все 8 октантов, концы, обратимость, без разрывов', () => {
  for (const [x0, y0, x1, y1] of OCTANT_PAIRS) {
    const forward = collect(RasterEngine.bresenhamLine, x0, y0, x1, y1);
    const reverse = pixelSet(RasterEngine.bresenhamLine, x1, y1, x0, y0);
    const forwardSet = new Set(forward.pixels.map(([x, y]) => key(x, y)));

    assertEndpoint(forwardSet, x0, y0);
    assertEndpoint(forwardSet, x1, y1);
    assert.deepEqual([...forwardSet].sort(), [...reverse].sort());
    assertNoGaps(forward.pixels);
    assertMonotonic(forward.pixels);
  }
});

test('Брезенхем: случайные отрезки во всех направлениях', () => {
  let state = 0x12345678;
  const rng = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const int = (min, max) => min + Math.floor(rng() * (max - min + 1));

  for (let i = 0; i < 300; i += 1) {
    const x0 = int(-25, 25);
    const y0 = int(-25, 25);
    const x1 = int(-25, 25);
    const y1 = int(-25, 25);
    if (x0 === x1 && y0 === y1) continue;

    const forward = collect(RasterEngine.bresenhamLine, x0, y0, x1, y1);
    const forwardSet = new Set(forward.pixels.map(([x, y]) => key(x, y)));
    const reverseSet = pixelSet(RasterEngine.bresenhamLine, x1, y1, x0, y0);

    assertEndpoint(forwardSet, x0, y0);
    assertEndpoint(forwardSet, x1, y1);
    assert.deepEqual([...forwardSet].sort(), [...reverseSet].sort());
    assertNoGaps(forward.pixels);
    assertMonotonic(forward.pixels);
  }
});

test('DDA и пошаговый: концы и отклонение от Брезенхема не больше 1', () => {
  for (const [x0, y0, x1, y1] of OCTANT_PAIRS) {
    const bres = collect(RasterEngine.bresenhamLine, x0, y0, x1, y1);
    const dda = collect(RasterEngine.ddaLine, x0, y0, x1, y1);
    const step = collect(RasterEngine.stepwiseLine, x0, y0, x1, y1);

    for (const result of [bres, dda, step]) {
      const set = new Set(result.pixels.map(([x, y]) => key(x, y)));
      assertEndpoint(set, x0, y0);
      assertEndpoint(set, x1, y1);
    }

    const dominantX = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
    const map = (pixels) => {
      const m = new Map();
      for (const [x, y] of pixels) {
        if (dominantX) m.set(x, y);
        else m.set(y, x);
      }
      return m;
    };
    const bresMap = map(bres.pixels);
    const ddaMap = map(dda.pixels);
    const stepMap = map(step.pixels);

    assert.equal(ddaMap.size, bresMap.size);
    assert.equal(stepMap.size, bresMap.size);
    for (const [coordinate, value] of bresMap) {
      assert.ok(Math.abs(ddaMap.get(coordinate) - value) <= 1);
      assert.ok(Math.abs(stepMap.get(coordinate) - value) <= 1);
    }
  }
});

test('особые случаи: горизонталь, вертикаль, диагональ, точка', () => {
  const algorithms = [
    RasterEngine.stepwiseLine,
    RasterEngine.ddaLine,
    RasterEngine.bresenhamLine,
  ];
  const cases = [
    [0, 0, 20, 0, 21],
    [0, 0, 0, 20, 21],
    [0, 0, 20, 20, 21],
    [0, 0, 0, 0, 1],
    [0, 0, -20, 0, 21],
  ];

  for (const algorithm of algorithms) {
    for (const [x0, y0, x1, y1, expected] of cases) {
      const { pixels } = collect(algorithm, x0, y0, x1, y1);
      assert.equal(pixels.length, expected);
      const set = new Set(pixels.map(([x, y]) => key(x, y)));
      assertEndpoint(set, x0, y0);
      assertEndpoint(set, x1, y1);
      assertNoGaps(pixels);
    }
  }
});

test('все алгоритмы отвергают цель без setPixel', () => {
  assert.throws(() => RasterEngine.stepwiseLine({}, 0, 0, 1, 1), TypeError);
  assert.throws(() => RasterEngine.ddaLine({}, 0, 0, 1, 1), TypeError);
  assert.throws(() => RasterEngine.bresenhamLine({}, 0, 0, 1, 1), TypeError);
  assert.throws(() => RasterEngine.wuLine({}, 0, 0, 1, 1), TypeError);
  assert.throws(() => RasterEngine.bresenhamCircle({}, 0, 0, 2), TypeError);
  assert.throws(() => RasterEngine.castlePitewayEllipse({}, 0, 0, 2, 1), TypeError);
  assert.throws(() => RasterEngine.castlePitewayArc({}, 0, 0, 2, 1, 0, 1), TypeError);
});
