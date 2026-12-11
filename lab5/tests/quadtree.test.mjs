import test from 'node:test';
import assert from 'node:assert/strict';

import { Quadtree, buildSegmentQuadtree, querySegmentCandidates } from '../js/core/quadtree.js';
import { segmentAabb, aabbOverlap } from '../js/core/aabb.js';
import { generateSegments, generateClusteredSegments, createRng } from '../js/core/generator.js';
import { clipSegmentsByIndices, clipAllWithIndex } from '../js/core/batch.js';
import { clipAllSegments } from '../js/core/segmentClip.js';

const WORLD = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

function sorted(values) {
  return values.slice().sort((a, b) => a - b);
}

function bruteForce(segments, rect) {
  const indices = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (aabbOverlap(segmentAabb(seg.x1, seg.y1, seg.x2, seg.y2), rect)) {
      indices.push(i);
    }
  }
  return indices;
}

test('пустое дерево: size 0 и пустой запрос', () => {
  const tree = new Quadtree(WORLD);
  assert.equal(tree.size, 0);
  const q = tree.query({ minX: 10, minY: 10, maxX: 20, maxY: 20 });
  assert.deepEqual(q.indices, []);
  assert.equal(q.testedItems, 0);
  assert.equal(q.acceptedItems, 0);
  assert.ok(q.visitedNodes >= 1);
});

test('вставка и запрос одного элемента', () => {
  const tree = new Quadtree(WORLD);
  assert.equal(tree.insert(42, { minX: 10, minY: 10, maxX: 20, maxY: 20 }), true);
  assert.equal(tree.size, 1);
  const hit = tree.query({ minX: 5, minY: 5, maxX: 15, maxY: 15 });
  assert.deepEqual(hit.indices, [42]);
  assert.equal(hit.acceptedItems, 1);
  const miss = tree.query({ minX: 50, minY: 50, maxX: 60, maxY: 60 });
  assert.deepEqual(miss.indices, []);
});

test('касание границы считается пересечением', () => {
  const tree = new Quadtree(WORLD);
  tree.insert(0, { minX: 10, minY: 10, maxX: 20, maxY: 20 });
  assert.deepEqual(tree.query({ minX: 20, minY: 20, maxX: 30, maxY: 30 }).indices, [0]);
  assert.deepEqual(tree.query({ minX: 10, minY: 0, maxX: 10, maxY: 10 }).indices, [0]);
  assert.deepEqual(tree.query({ minX: 20.001, minY: 20, maxX: 30, maxY: 30 }).indices, []);
});

test('элемент хранится ровно один раз', () => {
  const segments = generateSegments(400, { seed: 1, bounds: WORLD });
  const tree = buildSegmentQuadtree(segments, { bounds: WORLD });
  const all = tree.query(WORLD);
  assert.equal(all.indices.length, segments.length);
  assert.equal(new Set(all.indices).size, segments.length);
  assert.equal(tree.size, segments.length);
  const stats = tree.stats;
  assert.equal(stats.items, segments.length);
});

test('подразбиение: запросы совпадают с полным перебором', () => {
  const segments = generateSegments(600, { seed: 123, bounds: WORLD, longBias: 0.2 });
  const tree = buildSegmentQuadtree(segments, { bounds: WORLD, maxDepth: 10, maxItems: 8 });
  const rng = createRng(99);
  for (let k = 0; k < 80; k += 1) {
    const x = rng() * 90;
    const y = rng() * 90;
    const w = rng() * 20;
    const h = rng() * 20;
    const rect = { minX: x, minY: y, maxX: x + w, maxY: y + h };
    const got = sorted(tree.query(rect).indices);
    const expected = sorted(bruteForce(segments, rect));
    assert.deepEqual(got, expected);
  }
});

test('длинный отрезок, пересекающий корень', () => {
  const tree = new Quadtree(WORLD, { maxItems: 1, maxDepth: 8 });
  const long = { x1: -20, y1: 50, x2: 120, y2: 50 };
  assert.equal(tree.insertSegment(0, long), true);
  const q = tree.query({ minX: 45, minY: 45, maxX: 55, maxY: 55 });
  assert.deepEqual(q.indices, [0]);
});

test('элемент вне корня игнорируется', () => {
  const tree = new Quadtree(WORLD);
  assert.equal(tree.insert(7, { minX: 200, minY: 200, maxX: 210, maxY: 210 }), false);
  assert.equal(tree.size, 0);
  assert.deepEqual(tree.query(WORLD).indices, []);
});

test('статистика дерева содержит ожидаемые поля', () => {
  const tree = new Quadtree(WORLD, { maxDepth: 6, maxItems: 4 });
  for (let i = 0; i < 64; i += 1) {
    tree.insert(i, { minX: i % 100, minY: (i * 3) % 100, maxX: (i % 100) + 1, maxY: ((i * 3) % 100) + 1 });
  }
  const stats = tree.stats;
  assert.equal(typeof stats.nodes, 'number');
  assert.equal(typeof stats.leaves, 'number');
  assert.equal(stats.items, tree.size);
  assert.equal(stats.depthLimit, 6);
  assert.equal(stats.maxItemsPerNode, 4);
  assert.ok(stats.nodes >= 1);
  assert.ok(stats.leaves >= 1);
  assert.ok(stats.maxDepthReached <= 6);
});

test('clear сбрасывает дерево', () => {
  const tree = buildSegmentQuadtree(generateSegments(50, { seed: 5, bounds: WORLD }), { bounds: WORLD });
  assert.ok(tree.size > 0);
  tree.clear();
  assert.equal(tree.size, 0);
  assert.deepEqual(tree.query(WORLD).indices, []);
});

test('генератор детерминирован и укладывается в границы', () => {
  const a = generateSegments(100, { seed: 77, bounds: WORLD });
  const b = generateSegments(100, { seed: 77, bounds: WORLD });
  const c = generateSegments(100, { seed: 78, bounds: WORLD });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (const seg of a) {
    for (const v of [seg.x1, seg.y1, seg.x2, seg.y2]) {
      assert.ok(v >= WORLD.minX - 1e-7 && v <= WORLD.maxX + 1e-7);
    }
  }

  const ca = generateClusteredSegments(80, { seed: 3, bounds: WORLD, clusters: 5 });
  const cb = generateClusteredSegments(80, { seed: 3, bounds: WORLD, clusters: 5 });
  assert.deepEqual(ca, cb);
  for (const seg of ca) {
    for (const v of [seg.x1, seg.y1, seg.x2, seg.y2]) {
      assert.ok(v >= WORLD.minX - 1e-7 && v <= WORLD.maxX + 1e-7);
    }
  }
});

test('префильтр отбрасывает далёкий отрезок без запуска алгоритма', () => {
  const rect = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  const segments = [{ x1: 1000, y1: 1000, x2: 1001, y2: 1001 }];
  const out = clipSegmentsByIndices('sutherland-cohen', segments, [0], rect);
  assert.equal(out.total, 1);
  assert.equal(out.candidates, 0);
  assert.equal(out.rejectedByPrefilter, 1);
  assert.equal(out.visibleCount, 0);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0].index, 0);
  assert.equal(out.results[0].visible, false);
  assert.equal(out.results[0].reason, 'outside');
  assert.equal(out.results[0].stats.iterations, 0);

  const silent = clipSegmentsByIndices('sutherland-cohen', segments, [0], rect, { collect: false });
  assert.deepEqual(silent.results, []);
  assert.equal(silent.rejectedByPrefilter, 1);
});

test('пакетное отсечение совпадает с обычным и с отключённым префильтром', () => {
  const rect = { minX: 20, minY: 20, maxX: 80, maxY: 80 };
  const segments = generateSegments(300, { seed: 2024, bounds: WORLD, longBias: 0.15 });
  const reference = clipAllSegments('sutherland-cohen', segments, rect, { prefilter: true });
  const indexed = clipAllWithIndex('sutherland-cohen', segments, rect);
  const noPrefilter = clipAllWithIndex('sutherland-cohen', segments, rect, { prefilter: false });

  assert.equal(indexed.total, segments.length);
  assert.equal(indexed.visibleCount, reference.visibleCount);
  assert.equal(indexed.candidates, reference.candidates);
  assert.equal(noPrefilter.visibleCount, reference.visibleCount);

  for (const entry of indexed.results) {
    assert.equal(entry.index >= 0 && entry.index < segments.length, true);
    if (entry.visible) {
      assert.equal(entry.reason === 'inside' || entry.reason === 'clipped' || entry.reason === 'degenerate', true);
      assert.ok(entry.segments.length >= 1);
    }
  }
});

test('querySegmentCandidates фильтрует по AABB самих отрезков', () => {
  const segments = generateSegments(200, { seed: 8, bounds: WORLD });
  const tree = buildSegmentQuadtree(segments, { bounds: WORLD });
  const rect = { minX: 30, minY: 30, maxX: 60, maxY: 60 };
  const found = querySegmentCandidates(tree, segments, rect);
  assert.deepEqual(sorted(found.indices), sorted(bruteForce(segments, rect)));
  assert.equal(found.acceptedItems, found.indices.length);
});
