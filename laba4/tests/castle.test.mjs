import test from 'node:test';
import assert from 'node:assert/strict';

import { VirtualGrid } from '../js/core/virtualGrid.js';
import { RasterEngine } from '../js/core/rasterEngine.js';

const CENTER = 120;
const SIZE = 241;
const TAU = Math.PI * 2;

function ellipsePoints(rx, ry) {
  const grid = new VirtualGrid(SIZE, SIZE);
  const result = RasterEngine.castlePitewayEllipse(grid, CENTER, CENTER, rx, ry);
  const points = [];
  grid.forEachFilled((x, y, intensity) => points.push([x - CENTER, y - CENTER, intensity]));
  return { grid, points, result };
}

function pointSet(points) {
  return new Set(points.map(([x, y]) => `${x},${y}`));
}

function maxImplicitError(points, rx, ry) {
  let max = 0;
  for (const [x, y] of points) {
    const value = Math.abs((x * x) / (rx * rx) + (y * y) / (ry * ry) - 1);
    if (value > max) max = value;
  }
  return max;
}

function normalizeAngle(value) {
  let angle = value % TAU;
  if (angle < 0) angle += TAU;
  return angle;
}

function inArc(angle, start, end) {
  let sweep = end - start;
  if (sweep >= TAU) return true;
  if (sweep < 0) sweep += TAU;
  if (sweep >= TAU) return true;
  let delta = (angle - start) % TAU;
  if (delta < 0) delta += TAU;
  return delta <= sweep + 1e-9;
}

test('эллипс: близость к уравнению и все квадранты', () => {
  const rx = 14;
  const ry = 9;
  const { points } = ellipsePoints(rx, ry);
  assert.ok(points.length > 20);
  assert.ok(maxImplicitError(points, rx, ry) <= 0.25);

  const quadrants = new Set();
  for (const [x, y] of points) {
    assert.ok(Math.abs(x) <= rx && Math.abs(y) <= ry);
    if (x > 0 && y > 0) quadrants.add('I');
    if (x < 0 && y > 0) quadrants.add('II');
    if (x < 0 && y < 0) quadrants.add('III');
    if (x > 0 && y < 0) quadrants.add('IV');
  }
  assert.deepEqual([...quadrants].sort(), ['I', 'II', 'III', 'IV']);
});

test('эллипс: rx != ry и отрицательные радиусы эквивалентны abs', () => {
  const normal = pointSet(ellipsePoints(20, 11).points);
  const negative = pointSet(ellipsePoints(-20, -11).points);
  assert.deepEqual([...normal].sort(), [...negative].sort());
  assert.ok(normal.size > 0);
});

test('эллипс: плоский (ry = 1, rx = 50) и высокий (rx = 1, ry = 50)', () => {
  const flat = ellipsePoints(50, 1);
  assert.ok(flat.points.length > 100);
  assert.ok(maxImplicitError(flat.points, 50, 1) <= 0.5);
  const flatSet = pointSet(flat.points);
  assert.ok(flatSet.has('50,0'));
  assert.ok(flatSet.has('-50,0'));
  assert.ok(flatSet.has('0,1'));
  assert.ok(flatSet.has('0,-1'));

  const tall = ellipsePoints(1, 50);
  assert.ok(tall.points.length > 100);
  assert.ok(maxImplicitError(tall.points, 1, 50) <= 0.5);
  const tallSet = pointSet(tall.points);
  assert.ok(tallSet.has('0,50'));
  assert.ok(tallSet.has('0,-50'));
  assert.ok(tallSet.has('1,0'));
  assert.ok(tallSet.has('-1,0'));
});

test('эллипс: вырожденные радиусы дают отрезки', () => {
  const verticalGrid = new VirtualGrid(101, 101);
  const vertical = RasterEngine.castlePitewayEllipse(verticalGrid, 50, 50, 0, 20);
  assert.equal(vertical.plots, 41);
  assert.equal(verticalGrid.countFilled(), 41);
  for (let y = 30; y <= 70; y += 1) {
    assert.equal(verticalGrid.getPixel(50, y), 1);
    assert.equal(verticalGrid.getPixel(49, y), 0);
  }

  const horizontalGrid = new VirtualGrid(101, 101);
  const horizontal = RasterEngine.castlePitewayEllipse(horizontalGrid, 50, 50, 20, 0);
  assert.equal(horizontal.plots, 41);
  for (let x = 30; x <= 70; x += 1) {
    assert.equal(horizontalGrid.getPixel(x, 50), 1);
  }

  const pointGrid = new VirtualGrid(5, 5);
  const point = RasterEngine.castlePitewayEllipse(pointGrid, 2, 2, 0, 0);
  assert.equal(point.plots, 1);
  assert.equal(pointGrid.getPixel(2, 2), 1);
  assert.equal(pointGrid.countFilled(), 1);
});

test('дуга: полная развёртка 2π совпадает с эллипсом', () => {
  const rx = 20;
  const ry = 12;
  const full = pointSet(ellipsePoints(rx, ry).points);
  const arcGrid = new VirtualGrid(SIZE, SIZE);
  RasterEngine.castlePitewayArc(arcGrid, CENTER, CENTER, rx, ry, 0, TAU);
  const arc = new Set();
  arcGrid.forEachFilled((x, y) => arc.add(`${x - CENTER},${y - CENTER}`));
  assert.deepEqual([...arc].sort(), [...full].sort());

  const wider = new VirtualGrid(SIZE, SIZE);
  RasterEngine.castlePitewayArc(wider, CENTER, CENTER, rx, ry, 1, TAU + 2);
  const widerSet = new Set();
  wider.forEachFilled((x, y) => widerSet.add(`${x - CENTER},${y - CENTER}`));
  assert.deepEqual([...widerSet].sort(), [...full].sort());
});

test('дуга: точки лежат только в заданном угловом диапазоне', () => {
  const rx = 24;
  const ry = 15;
  const cases = [
    [0, Math.PI / 2],
    [0, Math.PI],
    [Math.PI / 4, (3 * Math.PI) / 2],
    [(3 * Math.PI) / 2, Math.PI / 2],
  ];

  for (const [start, end] of cases) {
    const grid = new VirtualGrid(SIZE, SIZE);
    const result = RasterEngine.castlePitewayArc(grid, CENTER, CENTER, rx, ry, start, end);
    assert.ok(result.plots > 0);
    let count = 0;
    grid.forEachFilled((x, y) => {
      const nx = (x - CENTER) / rx;
      const ny = (y - CENTER) / ry;
      const angle = Math.atan2(ny, nx);
      assert.ok(inArc(normalizeAngle(angle), start, end), `угол ${angle} вне [${start}, ${end}]`);
      count += 1;
    });
    assert.ok(count > 0);
  }
});

test('дуга: квадрант 0..π/2 действительно первый квадрант', () => {
  const grid = new VirtualGrid(SIZE, SIZE);
  RasterEngine.castlePitewayArc(grid, CENTER, CENTER, 20, 12, 0, Math.PI / 2);
  const full = new VirtualGrid(SIZE, SIZE);
  RasterEngine.castlePitewayEllipse(full, CENTER, CENTER, 20, 12);
  assert.ok(grid.countFilled() < full.countFilled());

  grid.forEachFilled((x, y) => {
    assert.ok(x >= CENTER, `x=${x} левее центра`);
    assert.ok(y >= CENTER, `y=${y} выше центра`);
  });
  assert.ok(grid.countFilled() > 3);
});

test('дуга: вырожденные радиусы не падают и дают отрезок', () => {
  const grid = new VirtualGrid(101, 101);
  const result = RasterEngine.castlePitewayArc(grid, 50, 50, 0, 20, 0, Math.PI);
  assert.equal(result.plots, 41);
  assert.equal(grid.countFilled(), 41);
  for (let y = 30; y <= 70; y += 1) {
    assert.equal(grid.getPixel(50, y), 1);
  }
});
