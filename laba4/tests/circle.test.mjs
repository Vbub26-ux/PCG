import test from 'node:test';
import assert from 'node:assert/strict';

import { VirtualGrid } from '../js/core/virtualGrid.js';
import { RasterEngine } from '../js/core/rasterEngine.js';

const CENTER = 100;

function circlePoints(cx, cy, r) {
  const grid = new VirtualGrid(201, 201);
  const result = RasterEngine.bresenhamCircle(grid, cx, cy, r);
  const points = [];
  grid.forEachFilled((x, y) => points.push([x - cx, y - cy]));
  return { grid, points, result };
}

function relativeSet(points) {
  return new Set(points.map(([x, y]) => `${x},${y}`));
}

test('окружность: 8-кратная симметрия для r = 9 и r = 25', () => {
  for (const r of [9, 25]) {
    const { points } = circlePoints(CENTER, CENTER, r);
    const set = relativeSet(points);
    assert.ok(points.length > 0);

    for (const [x, y] of points) {
      const expected = [
        [x, y], [-x, y], [x, -y], [-x, -y],
        [y, x], [-y, x], [y, -x], [-y, -x],
      ];
      for (const [sx, sy] of expected) {
        assert.ok(set.has(`${sx},${sy}`), `нет симметричной точки для (${x}, ${y})`);
      }
    }
  }
});

test('окружность: точки близки к уравнению x² + y² = r²', () => {
  for (const r of [1, 2, 5, 40, 80]) {
    const { points } = circlePoints(CENTER, CENTER, r);
    for (const [x, y] of points) {
      const error = Math.abs(x * x + y * y - r * r);
      assert.ok(error <= 2 * r, `r=${r}, точка (${x}, ${y}), ошибка ${error}`);
    }
  }
});

test('окружность: r = 0, отрицательный и большой радиусы', () => {
  const zero = circlePoints(CENTER, CENTER, 0);
  assert.equal(zero.points.length, 1);
  assert.deepEqual(zero.points[0], [0, 0]);
  assert.equal(zero.result.plots, 1);

  const negative = circlePoints(CENTER, CENTER, -5);
  assert.equal(negative.points.length, 0);
  assert.equal(negative.result.plots, 0);

  const large = circlePoints(CENTER, CENTER, 80);
  assert.ok(large.points.length > 100);
  for (const [x, y] of large.points) {
    assert.ok(Math.abs(x) <= 80 && Math.abs(y) <= 80);
  }
});

test('окружность: повторный вывод не меняет картину (максимум интенсивности)', () => {
  const grid = new VirtualGrid(51, 51);
  RasterEngine.bresenhamCircle(grid, 25, 25, 12);
  const before = grid.countFilled();
  RasterEngine.bresenhamCircle(grid, 25, 25, 12);
  const after = grid.countFilled();
  assert.equal(before, after);
  assert.ok(before > 0);
  grid.forEachFilled((x, y, intensity) => assert.equal(intensity, 1));
});
