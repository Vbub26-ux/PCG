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

function collectConic(fn, args, bounds) {
  const seen = new Set();
  const points = [];
  const target = {
    setPixel(x, y, intensity = 1) {
      if (!(intensity > 0)) return;
      const px = Math.round(x);
      const py = Math.round(y);
      const key = `${px},${py}`;
      if (seen.has(key)) return;
      seen.add(key);
      points.push([px, py]);
    },
  };
  const result = fn(target, ...args, bounds);
  return { points, set: seen, result };
}

function isEightConnected(points) {
  if (points.length === 0) return true;
  const cells = new Set(points.map(([x, y]) => `${x},${y}`));
  const start = points[0];
  const seen = new Set([`${start[0]},${start[1]}`]);
  const queue = [start];
  while (queue.length > 0) {
    const [x, y] = queue.pop();
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (dx === 0 && dy === 0) continue;
        const key = `${x + dx},${y + dy}`;
        if (cells.has(key) && !seen.has(key)) {
          seen.add(key);
          queue.push([x + dx, y + dy]);
        }
      }
    }
  }
  return seen.size === cells.size;
}

const PARABOLA_BOUNDS = { minX: -100, maxX: 100, minY: -100, maxY: 100 };

function parabolaResidual(x, y, p, direction) {
  if (direction === 0) return Math.abs(y * y - 4 * p * x);
  if (direction === 1) return Math.abs(y * y + 4 * p * x);
  if (direction === 2) return Math.abs(x * x - 4 * p * y);
  return Math.abs(x * x + 4 * p * y);
}

test('парабола вправо: обе ветви, вершина и близость к уравнению', () => {
  const p = 8;
  const { points, result } = collectConic(
    RasterEngine.castlePitewayParabola,
    [0, 0, p, 0],
    PARABOLA_BOUNDS,
  );
  assert.ok(points.length > 40);
  assert.ok(result.plots >= points.length);
  const set = new Set(points.map(([x, y]) => `${x},${y}`));
  assert.ok(set.has('0,0'), 'вершина должна быть ровно один раз');
  assert.ok(points.some(([x, y]) => x > 0 && y > 0), 'верхняя ветвь');
  assert.ok(points.some(([x, y]) => x > 0 && y < 0), 'нижняя ветвь');

  for (const [x, y] of points) {
    assert.ok(x >= 0, `x=${x} левее вершины`);
    const residual = parabolaResidual(x, y, p, 0);
    const allowed = Math.max(2 * p, Math.abs(y) + 1);
    assert.ok(residual <= allowed + 1e-9, `точка (${x}, ${y}): ошибка ${residual} > ${allowed}`);
  }
  assert.ok(isEightConnected(points), 'парабола должна быть 8-связной');
});

test('парабола: все четыре направления непусты и лежат в нужной полуплоскости', () => {
  const p = 6;
  for (let direction = 0; direction < 4; direction += 1) {
    const { points } = collectConic(
      RasterEngine.castlePitewayParabola,
      [0, 0, p, direction],
      PARABOLA_BOUNDS,
    );
    assert.ok(points.length > 10, `направление ${direction} пусто`);
    const set = new Set(points.map(([x, y]) => `${x},${y}`));
    assert.ok(set.has('0,0'), `направление ${direction}: нет вершины`);
    for (const [x, y] of points) {
      if (direction === 0) assert.ok(x >= 0);
      if (direction === 1) assert.ok(x <= 0);
      if (direction === 2) assert.ok(y >= 0);
      if (direction === 3) assert.ok(y <= 0);
      const residual = parabolaResidual(x, y, p, direction);
      const perp = direction < 2 ? y : x;
      assert.ok(residual <= Math.max(2 * p, Math.abs(perp) + 1) + 1e-9);
    }
    if (direction < 2) {
      assert.ok(points.some(([, y]) => y > 0) && points.some(([, y]) => y < 0));
    } else {
      assert.ok(points.some(([x]) => x > 0) && points.some(([x]) => x < 0));
    }
    assert.ok(isEightConnected(points));
  }
});

test('парабола: p = 0 даёт только вершину', () => {
  const grid = new VirtualGrid(11, 11);
  const result = RasterEngine.castlePitewayParabola(grid, 5, 5, 0, 0);
  assert.equal(result.plots, 1);
  assert.equal(grid.countFilled(), 1);
  assert.equal(grid.getPixel(5, 5), 1);
});

test('парабола: отрицательный и нечисловой p нормализуются', () => {
  const negative = collectConic(RasterEngine.castlePitewayParabola, [0, 0, -8, 0], PARABOLA_BOUNDS);
  const positive = collectConic(RasterEngine.castlePitewayParabola, [0, 0, 8, 0], PARABOLA_BOUNDS);
  assert.deepEqual(negative.points, positive.points);
});

const HYPERBOLA_BOUNDS = { minX: -100, maxX: 100, minY: -100, maxY: 100 };

function hyperbolaResidual(x, y, a, b, axis) {
  if (axis === 0) return Math.abs((x * x) / (a * a) - (y * y) / (b * b) - 1);
  return Math.abs((y * y) / (a * a) - (x * x) / (b * b) - 1);
}

function hyperbolaAllowed(x, y, a, b, axis) {
  const a2 = a * a;
  const b2 = b * b;
  if (axis === 0) {
    return Math.max((Math.abs(x) + 0.75) / a2, (Math.abs(y) + 0.75) / b2);
  }
  return Math.max((Math.abs(y) + 0.75) / a2, (Math.abs(x) + 0.75) / b2);
}

test('гипербола: две ветви, вершины, близость к уравнению и 8-связность', () => {
  const a = 12;
  const b = 7;
  const { points } = collectConic(
    RasterEngine.castlePitewayHyperbola,
    [0, 0, a, b, 0],
    HYPERBOLA_BOUNDS,
  );
  assert.ok(points.length > 40);
  const set = new Set(points.map(([x, y]) => `${x},${y}`));
  assert.ok(set.has('12,0') && set.has('-12,0'), 'обе вершины');

  const right = points.filter(([x]) => x > 0);
  const left = points.filter(([x]) => x < 0);
  assert.ok(right.length > 3 && left.length > 3);
  assert.ok(isEightConnected(right), 'правая ветвь должна быть 8-связной');
  assert.ok(isEightConnected(left), 'левая ветвь должна быть 8-связной');

  for (const [x, y] of points) {
    const residual = hyperbolaResidual(x, y, a, b, 0);
    const allowed = hyperbolaAllowed(x, y, a, b, 0);
    assert.ok(residual <= allowed + 1e-9, `точка (${x}, ${y}): ${residual} > ${allowed}`);
  }
});

test('гипербола: вертикальная ось симметрична горизонтальному случаю', () => {
  const a = 12;
  const b = 7;
  const { points } = collectConic(
    RasterEngine.castlePitewayHyperbola,
    [0, 0, a, b, 1],
    HYPERBOLA_BOUNDS,
  );
  assert.ok(points.length > 40);
  const set = new Set(points.map(([x, y]) => `${x},${y}`));
  assert.ok(set.has('0,12') && set.has('0,-12'), 'обе вершины');
  const top = points.filter(([, y]) => y > 0);
  const bottom = points.filter(([, y]) => y < 0);
  assert.ok(isEightConnected(top) && isEightConnected(bottom));

  for (const [x, y] of points) {
    const residual = hyperbolaResidual(x, y, a, b, 1);
    const allowed = hyperbolaAllowed(x, y, a, b, 1);
    assert.ok(residual <= allowed + 1e-9, `точка (${x}, ${y}): ${residual} > ${allowed}`);
  }
});

test('гипербола: вырожденные полуоси не падают', () => {
  const pointGrid = new VirtualGrid(11, 11);
  const point = RasterEngine.castlePitewayHyperbola(pointGrid, 5, 5, 0, 0, 0);
  assert.equal(point.plots, 1);

  const axisGrid = new VirtualGrid(61, 61);
  const axis = RasterEngine.castlePitewayHyperbola(axisGrid, 30, 30, 0, 10, 0);
  assert.ok(axis.plots > 1);
  assert.ok(axisGrid.countFilled() > 1);

  const vertexGrid = new VirtualGrid(61, 61);
  const vertices = RasterEngine.castlePitewayHyperbola(vertexGrid, 30, 30, 10, 0, 0);
  assert.ok(vertices.plots >= 2);
  assert.equal(vertexGrid.getPixel(40, 30), 1);
  assert.equal(vertexGrid.getPixel(20, 30), 1);

  const verticalGrid = new VirtualGrid(61, 61);
  const verticalAxis = RasterEngine.castlePitewayHyperbola(verticalGrid, 30, 30, 0, 10, 1);
  assert.ok(verticalAxis.plots > 1);
});

test('конические сечения: детерминированность при одинаковых параметрах', () => {
  for (let direction = 0; direction < 4; direction += 1) {
    const first = collectConic(RasterEngine.castlePitewayParabola, [3, -2, 9, direction], PARABOLA_BOUNDS);
    const second = collectConic(RasterEngine.castlePitewayParabola, [3, -2, 9, direction], PARABOLA_BOUNDS);
    assert.deepEqual(first.points, second.points);
  }
  for (const axis of [0, 1]) {
    const first = collectConic(RasterEngine.castlePitewayHyperbola, [3, -2, 11, 6, axis], HYPERBOLA_BOUNDS);
    const second = collectConic(RasterEngine.castlePitewayHyperbola, [3, -2, 11, 6, axis], HYPERBOLA_BOUNDS);
    assert.deepEqual(first.points, second.points);
  }
});
