import test from 'node:test';
import assert from 'node:assert/strict';

import { VirtualGrid } from '../js/core/virtualGrid.js';
import { RasterEngine } from '../js/core/rasterEngine.js';

const OFFSET = 50;
const SIZE = 101;

function draw(x0, y0, x1, y1) {
  const grid = new VirtualGrid(SIZE, SIZE);
  const result = RasterEngine.wuLine(grid, x0 + OFFSET, y0 + OFFSET, x1 + OFFSET, y1 + OFFSET);
  return { grid, result };
}

function column(grid, x) {
  const values = [];
  for (let y = 0; y < grid.height; y += 1) {
    const value = grid.getPixel(x, y);
    if (value > 0) values.push([y, value]);
  }
  return values;
}

function row(grid, y) {
  const values = [];
  for (let x = 0; x < grid.width; x += 1) {
    const value = grid.getPixel(x, y);
    if (value > 0) values.push([x, value]);
  }
  return values;
}

function assertEndpoint(grid, x, y) {
  assert.ok(Math.abs(grid.getPixel(x + OFFSET, y + OFFSET) - 1) < 1e-6);
}

test('Ву: концы полной интенсивности, пологая линия', () => {
  const { grid } = draw(0, 0, 20, 7);
  assertEndpoint(grid, 0, 0);
  assertEndpoint(grid, 20, 7);

  for (let x = 1; x < 20; x += 1) {
    const values = column(grid, x + OFFSET);
    assert.ok(values.length >= 1 && values.length <= 2, `столбец ${x}: ${values.length}`);
    const sum = values.reduce((acc, [, value]) => acc + value, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `сумма в столбце ${x} = ${sum}`);
    if (values.length === 2) {
      assert.equal(Math.abs(values[0][0] - values[1][0]), 1);
    }
  }
});

test('Ву: крутая линия, два пикселя в строке', () => {
  const { grid } = draw(0, 0, 7, 20);
  assertEndpoint(grid, 0, 0);
  assertEndpoint(grid, 7, 20);

  for (let y = 1; y < 20; y += 1) {
    const values = row(grid, y + OFFSET);
    assert.ok(values.length >= 1 && values.length <= 2, `строка ${y}: ${values.length}`);
    const sum = values.reduce((acc, [, value]) => acc + value, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `сумма в строке ${y} = ${sum}`);
  }
});

test('Ву: все интенсивности в [0, 1]', () => {
  const { grid } = draw(-13, -7, 17, 12);
  grid.forEachFilled((x, y, intensity) => {
    assert.ok(intensity >= 0 && intensity <= 1);
  });
});

test('Ву: обращение линии даёт ту же картину', () => {
  const forward = draw(-9, -4, 14, 11).grid;
  const reverse = draw(14, 11, -9, -4).grid;

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const a = forward.getPixel(x, y);
      const b = reverse.getPixel(x, y);
      assert.ok(Math.abs(a - b) < 1e-6, `пиксель (${x}, ${y}): ${a} vs ${b}`);
    }
  }
});

test('Ву: горизонталь, вертикаль и точка', () => {
  const horizontal = draw(0, 5, 20, 5).grid;
  assertEndpoint(horizontal, 0, 5);
  assertEndpoint(horizontal, 20, 5);
  for (let x = 0; x <= 20; x += 1) {
    assert.ok(Math.abs(horizontal.getPixel(x + OFFSET, 5 + OFFSET) - 1) < 1e-6);
  }

  const vertical = draw(5, 0, 5, 20).grid;
  assertEndpoint(vertical, 5, 0);
  assertEndpoint(vertical, 5, 20);
  for (let y = 0; y <= 20; y += 1) {
    assert.ok(Math.abs(vertical.getPixel(5 + OFFSET, y + OFFSET) - 1) < 1e-6);
  }

  const point = draw(5, 5, 5, 5);
  assert.ok(Math.abs(point.grid.getPixel(5 + OFFSET, 5 + OFFSET) - 1) < 1e-6);
  assert.equal(point.grid.countFilled(), 1);
});
