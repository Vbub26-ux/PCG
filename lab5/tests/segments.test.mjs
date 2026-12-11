import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clipSutherlandCohen,
  clipLiangBarsky,
  clipCyrusBeck,
  clipMidpoint,
  clipSegment,
  SEGMENT_ALGORITHMS,
  SEGMENT_ALGORITHM_MAP,
} from '../js/core/segmentClip.js';
import { EPS } from '../js/core/epsilon.js';

const RECT = Object.freeze({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
const TOL = 1e-6;

const ALGORITHMS = [
  ['sutherland-cohen', clipSutherlandCohen],
  ['liang-barsky', clipLiangBarsky],
  ['cyrus-beck', clipCyrusBeck],
  ['midpoint', clipMidpoint],
];

function runAll(x1, y1, x2, y2, rect = RECT) {
  return ALGORITHMS.map(([id, fn]) => ({ id, result: fn(x1, y1, x2, y2, rect) }));
}

function singleSegment(result, id) {
  assert.equal(result.segments.length, 1, `${id}: expected exactly one segment`);
  return result.segments[0];
}

function assertSegmentClose(actual, expected, tol, label) {
  assert.ok(Math.abs(actual.x1 - expected.x1) <= tol, `${label}: x1 ${actual.x1} != ${expected.x1}`);
  assert.ok(Math.abs(actual.y1 - expected.y1) <= tol, `${label}: y1 ${actual.y1} != ${expected.y1}`);
  assert.ok(Math.abs(actual.x2 - expected.x2) <= tol, `${label}: x2 ${actual.x2} != ${expected.x2}`);
  assert.ok(Math.abs(actual.y2 - expected.y2) <= tol, `${label}: y2 ${actual.y2} != ${expected.y2}`);
}

function assertVisibleCase(x1, y1, x2, y2, expected, rect = RECT, tol = TOL) {
  const label = `(${x1},${y1})-(${x2},${y2})`;
  for (const { id, result } of runAll(x1, y1, x2, y2, rect)) {
    assert.equal(result.visible, true, `${id} ${label}: expected visible`);
    assert.equal(Number.isInteger(result.outcodes.start), true, `${id}: start outcode`);
    assert.equal(Number.isInteger(result.outcodes.end), true, `${id}: end outcode`);
    assertSegmentClose(singleSegment(result, id), expected, tol, `${id} ${label}`);
  }
}

function assertInvisibleCase(x1, y1, x2, y2, rect = RECT) {
  const label = `(${x1},${y1})-(${x2},${y2})`;
  for (const { id, result } of runAll(x1, y1, x2, y2, rect)) {
    assert.equal(result.visible, false, `${id} ${label}: expected invisible`);
    assert.deepEqual(result.segments, [], `${id} ${label}: expected no segments`);
  }
}

function assertInsideWindow(seg, rect = RECT, eps = EPS) {
  assert.ok(seg.x1 >= rect.minX - eps && seg.x1 <= rect.maxX + eps, `x1 ${seg.x1} outside`);
  assert.ok(seg.x2 >= rect.minX - eps && seg.x2 <= rect.maxX + eps, `x2 ${seg.x2} outside`);
  assert.ok(seg.y1 >= rect.minY - eps && seg.y1 <= rect.maxY + eps, `y1 ${seg.y1} outside`);
  assert.ok(seg.y2 >= rect.minY - eps && seg.y2 <= rect.maxY + eps, `y2 ${seg.y2} outside`);
}

function assertStatsSane(result, label) {
  const fields = ['adds', 'subs', 'muls', 'divs', 'cmps', 'iterations'];
  for (const field of fields) {
    assert.equal(Number.isInteger(result.stats[field]), true, `${label}: ${field} must be an integer`);
    assert.ok(result.stats[field] >= 0, `${label}: ${field} must be non-negative`);
  }
}

test('fully inside segment keeps its endpoints', () => {
  assertVisibleCase(1, 1, 9, 9, { x1: 1, y1: 1, x2: 9, y2: 9 });
  assertVisibleCase(3, 7, 8, 2, { x1: 3, y1: 7, x2: 8, y2: 2 });
});

test('fully outside segment on each side is rejected', () => {
  assertInvisibleCase(-5, 2, -1, 8); // left
  assertInvisibleCase(11, 2, 15, 8); // right
  assertInvisibleCase(2, 11, 8, 15); // above
  assertInvisibleCase(2, -5, 8, -1); // below
});

test('segment crossing each window edge is clipped analytically', () => {
  assertVisibleCase(-5, 5, 5, 5, { x1: 0, y1: 5, x2: 5, y2: 5 }); // left
  assertVisibleCase(5, 5, 15, 5, { x1: 5, y1: 5, x2: 10, y2: 5 }); // right
  assertVisibleCase(5, 5, 5, 15, { x1: 5, y1: 5, x2: 5, y2: 10 }); // top
  assertVisibleCase(5, -5, 5, 5, { x1: 5, y1: 0, x2: 5, y2: 5 }); // bottom
});

test('segment crossing two opposite corners is clipped analytically', () => {
  assertVisibleCase(-5, -5, 15, 15, { x1: 0, y1: 0, x2: 10, y2: 10 });
  assertVisibleCase(-5, 15, 15, -5, { x1: 0, y1: 10, x2: 10, y2: 0 });
});

test('segment tangent to a corner becomes a point on that corner', () => {
  const corners = [
    [-5, 5, 5, -5, 0, 0],
    [-5, 5, 5, 15, 0, 10],
    [5, -5, 15, 5, 10, 0],
    [5, 15, 15, 5, 10, 10],
  ];
  for (const [x1, y1, x2, y2, cx, cy] of corners) {
    const label = `tangent (${cx},${cy})`;
    for (const { id, result } of runAll(x1, y1, x2, y2)) {
      assert.equal(result.visible, true, `${id} ${label}: expected visible`);
      const seg = singleSegment(result, id);
      assertSegmentClose(seg, { x1: cx, y1: cy, x2: cx, y2: cy }, TOL, `${id} ${label}`);
      assert.ok(Math.abs(seg.x2 - seg.x1) <= EPS, `${id} ${label}: must be a point`);
      assert.ok(Math.abs(seg.y2 - seg.y1) <= EPS, `${id} ${label}: must be a point`);
    }
  }
});

test('segment exactly on every boundary stays visible and unchanged', () => {
  const boundaries = [
    [0, 2, 0, 8],
    [10, 2, 10, 8],
    [2, 0, 8, 0],
    [2, 10, 8, 10],
  ];
  for (const [x1, y1, x2, y2] of boundaries) {
    assertVisibleCase(x1, y1, x2, y2, { x1, y1, x2, y2 }, RECT, EPS);
  }
});

test('zero-length points are classified by position', () => {
  const inside = [[5, 5], [0, 5], [10, 5], [5, 0], [5, 10],
    [0, 0], [10, 0], [0, 10], [10, 10]];
  for (const [x, y] of inside) {
    for (const { id, result } of runAll(x, y, x, y)) {
      assert.equal(result.visible, true, `${id}: point (${x},${y}) must be visible`);
      assertSegmentClose(singleSegment(result, id), { x1: x, y1: y, x2: x, y2: y }, EPS, `${id} point (${x},${y})`);
    }
  }
  const outside = [[-1, 5], [11, 5], [5, -1], [5, 11], [-1, -1], [11, 11]];
  for (const [x, y] of outside) {
    for (const { id, result } of runAll(x, y, x, y)) {
      assert.equal(result.visible, false, `${id}: point (${x},${y}) must be invisible`);
      assert.deepEqual(result.segments, [], `${id}: point (${x},${y}) must produce no segments`);
    }
  }
});

test('parallel segments just outside and just inside are handled', () => {
  const d = 1e-3;
  assertInvisibleCase(-2, 10 + d, 12, 10 + d); // just above
  assertInvisibleCase(-2, -d, 12, -d); // just below
  assertInvisibleCase(-d, -2, -d, 12); // just left
  assertInvisibleCase(10 + d, -2, 10 + d, 12); // just right
  assertVisibleCase(-2, 10 - d, 12, 10 - d, { x1: 0, y1: 10 - d, x2: 10, y2: 10 - d });
  assertVisibleCase(-2, d, 12, d, { x1: 0, y1: d, x2: 10, y2: d });
  assertVisibleCase(d, -2, d, 12, { x1: d, y1: 0, x2: d, y2: 10 });
  assertVisibleCase(10 - d, -2, 10 - d, 12, { x1: 10 - d, y1: 0, x2: 10 - d, y2: 10 });
});

test('long segment from far outside through the window to far outside', () => {
  const far = 1e6;
  assertVisibleCase(-far, -far, far, far, { x1: 0, y1: 0, x2: 10, y2: 10 });
  assertVisibleCase(-far, 5, far, 5, { x1: 0, y1: 5, x2: 10, y2: 5 });
});

test('all algorithms agree on 600 random segments', () => {
  let seed = 0x5eed1234;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let i = 0; i < 600; i += 1) {
    const x1 = next() * 200 - 50;
    const y1 = next() * 200 - 50;
    const x2 = next() * 200 - 50;
    const y2 = next() * 200 - 50;
    const results = runAll(x1, y1, x2, y2);
    const reference = results[0];
    const label = `random #${i} (${x1},${y1})-(${x2},${y2})`;

    for (const { id, result } of results) {
      assert.equal(result.visible, reference.result.visible, `${label}: ${id} visibility mismatch`);
      if (!result.visible) {
        assert.deepEqual(result.segments, [], `${label}: ${id} must have no segments`);
        continue;
      }
      const seg = singleSegment(result, id);
      assertInsideWindow(seg);
      const ref = reference.result.segments[0];
      assertSegmentClose(seg, { x1: ref.x1, y1: ref.y1, x2: ref.x2, y2: ref.y2 }, TOL, `${label}: ${id} endpoint mismatch`);
    }
  }
});

test('statistics counters are sane and iterations run for clipped cases', () => {
  const cases = [
    [1, 1, 9, 9],
    [-5, 5, 5, 5],
    [5, 5, 15, 5],
    [5, 5, 5, -5],
    [-5, -5, 15, 15],
    [-5, 5, 5, -5],
  ];
  for (const [x1, y1, x2, y2] of cases) {
    for (const { id, result } of runAll(x1, y1, x2, y2)) {
      assertStatsSane(result, `${id} (${x1},${y1})-(${x2},${y2})`);
      if (result.visible && result.reason !== 'inside') {
        assert.ok(result.stats.iterations > 0, `${id}: iterations must be positive for clipped case`);
      }
    }
  }
});

test('dispatcher forwards to each algorithm and rejects unknown ids', () => {
  const params = [-5, 5, 5, 5];
  for (const [id, fn] of ALGORITHMS) {
    assert.equal(SEGMENT_ALGORITHM_MAP[id], fn);
    const direct = fn(...params, RECT);
    const viaDispatcher = clipSegment(id, ...params, RECT);
    assert.deepEqual(viaDispatcher, direct, `${id}: dispatcher must match direct call`);
  }
  const ids = SEGMENT_ALGORITHMS.map((a) => a.id);
  assert.deepEqual(ids.slice().sort(), ALGORITHMS.map(([id]) => id).sort());
  assert.throws(() => clipSegment('nope', ...params, RECT), /Unknown/);
});
