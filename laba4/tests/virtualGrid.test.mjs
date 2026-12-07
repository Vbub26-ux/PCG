import test from 'node:test';
import assert from 'node:assert/strict';

import { VirtualGrid } from '../js/core/virtualGrid.js';
import { assertRasterTarget, clamp01 } from '../js/core/rasterTarget.js';

test('clamp01 ограничивает значения и отбрасывает нечисла', () => {
  assert.equal(clamp01(-1), 0);
  assert.equal(clamp01(0), 0);
  assert.equal(clamp01(0.25), 0.25);
  assert.equal(clamp01(1), 1);
  assert.equal(clamp01(2), 1);
  assert.equal(clamp01(NaN), 0);
  assert.equal(clamp01(Infinity), 0);
});

test('assertRasterTarget проверяет контракт setPixel', () => {
  assert.doesNotThrow(() => assertRasterTarget({ setPixel() {} }));
  assert.throws(() => assertRasterTarget(null), TypeError);
  assert.throws(() => assertRasterTarget({}), TypeError);
  assert.throws(() => assertRasterTarget({ setPixel: 42 }), TypeError);
});

test('VirtualGrid проверяет размеры', () => {
  assert.throws(() => new VirtualGrid(0, 10), RangeError);
  assert.throws(() => new VirtualGrid(10, 0), RangeError);
  assert.throws(() => new VirtualGrid(1.5, 10), RangeError);
  assert.throws(() => new VirtualGrid(10, -2), RangeError);
  assert.throws(() => new VirtualGrid('10', 10), RangeError);
  const grid = new VirtualGrid(3, 2);
  assert.equal(grid.width, 3);
  assert.equal(grid.height, 2);
  assert.equal(grid.data.length, 6);
});

test('VirtualGrid: границы, ограничение и максимум интенсивности', () => {
  const grid = new VirtualGrid(4, 3);
  grid.setPixel(0, 0, 0.4);
  grid.setPixel(0, 0, 0.2);
  assert.ok(Math.abs(grid.getPixel(0, 0) - 0.4) < 1e-6);
  grid.setPixel(0, 0, 0.9);
  assert.ok(Math.abs(grid.getPixel(0, 0) - 0.9) < 1e-6);
  grid.setPixel(0, 0, 0.1);
  assert.ok(Math.abs(grid.getPixel(0, 0) - 0.9) < 1e-6);

  grid.setPixel(1, 1, 5);
  assert.equal(grid.getPixel(1, 1), 1);
  grid.setPixel(2, 1, -3);
  assert.equal(grid.getPixel(2, 1), 0);

  grid.setPixel(-1, 0, 1);
  grid.setPixel(4, 0, 1);
  grid.setPixel(0, 3, 1);
  grid.setPixel(1.5, 1, 1);
  assert.equal(grid.countFilled(), 2);

  assert.equal(grid.getPixel(-1, 0), 0);
  assert.equal(grid.getPixel(4, 0), 0);
  assert.equal(grid.getPixel(0, 3), 0);
  assert.equal(grid.getPixel(1.5, 1), 0);
  assert.equal(grid.isFilled(0, 0), true);
  assert.equal(grid.isFilled(2, 2), false);
});

test('VirtualGrid: clear, clone, countFilled, forEachFilled, toRows', () => {
  const grid = new VirtualGrid(3, 2);
  grid.setPixel(0, 0, 0.5);
  grid.setPixel(2, 1, 1);

  assert.equal(grid.countFilled(), 2);
  const visited = [];
  grid.forEachFilled((x, y, intensity) => visited.push([x, y, intensity]));
  assert.deepEqual(visited, [[0, 0, 0.5], [2, 1, 1]]);

  assert.deepEqual(grid.toRows(), [[0.5, 0, 0], [0, 0, 1]]);

  const copy = grid.clone();
  copy.setPixel(1, 1, 1);
  assert.equal(grid.getPixel(1, 1), 0);
  assert.equal(copy.getPixel(1, 1), 1);
  assert.equal(copy.countFilled(), 3);

  grid.clear();
  assert.equal(grid.countFilled(), 0);

  grid.clear(0.25);
  assert.equal(grid.countFilled(), 6);
  assert.equal(grid.getPixel(1, 0), 0.25);
});
