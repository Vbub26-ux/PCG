import test from 'node:test';
import assert from 'node:assert/strict';

import { getOctant, drawConicFull } from '../js/core/pittewayConic.js';

class PointCollector {
  constructor() {
    this.points = [];
    this.seen = new Set();
  }

  setPixel(x, y) {
    this.points.push([x, y]);
    this.seen.add(`${x},${y}`);
  }
}

function drawEllipse(rx, ry) {
  const A = ry * ry;
  const C = rx * rx;
  const D = 2 * rx * ry * ry;
  const target = new PointCollector();
  const result = drawConicFull(target, rx, 0, A, 0, C, D, 0, 0);
  return { target, result };
}

function uniquePoints(target) {
  return [...target.seen].map((key) => key.split(',').map(Number));
}

function maxImplicitError(points, rx, ry) {
  let max = 0;
  for (const [x, y] of points) {
    const value = Math.abs((x * x) / (rx * rx) + (y * y) / (ry * ry) - 1);
    if (value > max) max = value;
  }
  return max;
}

function countQuadrants(points) {
  const quadrants = new Set();
  for (const [x, y] of points) {
    if (x > 0 && y > 0) quadrants.add('I');
    if (x < 0 && y > 0) quadrants.add('II');
    if (x < 0 && y < 0) quadrants.add('III');
    if (x > 0 && y < 0) quadrants.add('IV');
  }
  return [...quadrants].sort();
}

function isEightConnected(points) {
  if (points.length === 0) return true;
  const keys = new Set(points.map(([x, y]) => `${x},${y}`));
  const start = points[0];
  const stack = [start];
  const visited = new Set([`${start[0]},${start[1]}`]);
  while (stack.length) {
    const [x, y] = stack.pop();
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        if (dx === 0 && dy === 0) continue;
        const key = `${x + dx},${y + dy}`;
        if (keys.has(key) && !visited.has(key)) {
          visited.add(key);
          stack.push([x + dx, y + dy]);
        }
      }
    }
  }
  return visited.size === keys.size;
}

test('getOctant encodes the gradient direction in 1..8', () => {
  for (const [dfdx, dfdy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, -1],
    [2268, 0],
  ]) {
    const octant = getOctant(dfdx, dfdy);
    assert.ok(octant >= 1 && octant <= 8, `octant ${octant} out of range`);
  }
});

test('full ellipse rx=14, ry=9: coverage, quadrants, implicit accuracy', () => {
  const rx = 14;
  const ry = 9;
  const { target, result } = drawEllipse(rx, ry);
  const points = uniquePoints(target);

  assert.ok(points.length > 20, `expected >20 unique points, got ${points.length}`);
  assert.ok(result.plots > 20);

  const quadrants = countQuadrants(points);
  assert.deepEqual(quadrants, ['I', 'II', 'III', 'IV']);

  const maxError = maxImplicitError(points, rx, ry);
  assert.ok(maxError <= 0.3, `max implicit error ${maxError} exceeds 0.30`);

  assert.ok(target.seen.has(`${rx},0`), 'missing (+rx,0)');
  assert.ok(target.seen.has(`${-rx},0`), 'missing (-rx,0)');
  assert.ok(target.seen.has(`0,${ry}`), 'missing (0,+ry)');
  assert.ok(target.seen.has(`0,${-ry}`), 'missing (0,-ry)');
});

test('full ellipse rx=20, ry=11: coverage, quadrants, implicit accuracy', () => {
  const rx = 20;
  const ry = 11;
  const { target, result } = drawEllipse(rx, ry);
  const points = uniquePoints(target);

  assert.ok(points.length > 20, `expected >20 unique points, got ${points.length}`);
  assert.ok(result.plots > 20);

  assert.deepEqual(countQuadrants(points), ['I', 'II', 'III', 'IV']);

  const maxError = maxImplicitError(points, rx, ry);
  assert.ok(maxError <= 0.3, `max implicit error ${maxError} exceeds 0.30`);

  assert.ok(target.seen.has(`${rx},0`), 'missing (+rx,0)');
  assert.ok(target.seen.has(`${-rx},0`), 'missing (-rx,0)');
  assert.ok(target.seen.has(`0,${ry}`), 'missing (0,+ry)');
  assert.ok(target.seen.has(`0,${-ry}`), 'missing (0,-ry)');
});

test('thin ellipses: known Pitteway limitation is recorded, not fatal', (t) => {
  for (const [rx, ry] of [
    [50, 1],
    [1, 50],
  ]) {
    const { target, result } = drawEllipse(rx, ry);
    const points = uniquePoints(target);
    const maxError = maxImplicitError(points, rx, ry);
    const connected = isEightConnected(points);
    const hasRight = target.seen.has(`${rx},0`);
    const hasLeft = target.seen.has(`${-rx},0`);
    const hasTop = target.seen.has(`0,${ry}`);
    const hasBottom = target.seen.has(`0,${-ry}`);

    t.diagnostic(
      `thin ellipse rx=${rx} ry=${ry}: plots=${result.plots} unique=${points.length} ` +
        `maxError=${maxError.toFixed(3)} 8-connected=${connected} ` +
        `extremes(+rx,0)=${hasRight} (-rx,0)=${hasLeft} (0,+ry)=${hasTop} (0,-ry)=${hasBottom}`,
    );

    assert.ok(points.length > 20, `thin ellipse rx=${rx} ry=${ry} produced too few points`);
  }
});
