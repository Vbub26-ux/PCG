import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CIRCLE_ALGORITHM,
  DEFAULT_BENCHMARK,
  LINE_ALGORITHMS,
  runBenchmark,
} from '../js/core/benchmark.js';

const SMALL = {
  width: 128,
  height: 128,
  lineCount: 10000,
  circleCount: 400,
  seed: 12345,
  repetitions: 1,
  lengthCount: 10,
  lengths: [4, 8],
  counts: [10, 20, 10000],
  circleCounts: [5, 10, 400],
};

test('конфигурация бенчмарка содержит ожидаемые алгоритмы', () => {
  assert.deepEqual(LINE_ALGORITHMS.map((item) => item.id), ['stepwise', 'dda', 'bresenham', 'wu']);
  assert.equal(CIRCLE_ALGORITHM.id, 'bresenhamCircle');
  assert.equal(DEFAULT_BENCHMARK.lineCount, 100000);
  assert.equal(DEFAULT_BENCHMARK.circleCount, 50000);
  assert.deepEqual(DEFAULT_BENCHMARK.counts, [1000, 5000, 10000, 25000, 50000, 100000]);
  assert.deepEqual(DEFAULT_BENCHMARK.circleCounts, [500, 1000, 2500, 5000, 10000, 25000, 50000]);
  assert.deepEqual(DEFAULT_BENCHMARK.lengths, [8, 16, 32, 64, 128, 256, 512]);
});

test('малый бенчмарк: структура, детерминизм, все октанты', () => {
  const first = runBenchmark(SMALL);

  assert.equal(typeof first.generatedAt, 'string');
  assert.ok(!Number.isNaN(Date.parse(first.generatedAt)));
  assert.equal(first.lines.length, 4);
  assert.equal(first.circles.length, 1);
  assert.equal(first.config.width, 128);
  assert.equal(first.config.seed, 12345);
  assert.equal(first.lines.map((item) => item.id).join(','), 'stepwise,dda,bresenham,wu');

  for (const item of [...first.lines, ...first.circles]) {
    assert.ok(Number.isFinite(item.totalMs) && item.totalMs >= 0);
    assert.ok(Number.isFinite(item.perPrimitiveUs) && item.perPrimitiveUs >= 0);
    assert.ok(Number.isFinite(item.pixels) && item.pixels > 0);
  }
  for (const item of first.lines) {
    assert.ok(Number.isFinite(item.pixelsPerPrimitive));
    assert.ok(item.pixelsPerPrimitive > 0);
  }
  assert.ok(first.circles[0].meanRadius > 0);
  assert.ok(first.circles[0].totalRadius > 0);

  assert.deepEqual(first.countSeries.counts, SMALL.counts);
  for (const algorithm of LINE_ALGORITHMS) {
    assert.equal(first.countSeries.lines[algorithm.id].length, SMALL.counts.length);
    assert.equal(first.lengthSeries.lines[algorithm.id].length, SMALL.lengths.length);
  }
  assert.equal(first.countSeries.circles.length, SMALL.circleCounts.length);
  assert.deepEqual(first.lengthSeries.lengths, SMALL.lengths);

  assert.equal(first.octants.length, 8);
  for (const count of first.octants) assert.ok(count > 0);
  assert.equal(first.meta.octantsCovered, 8);
  assert.ok(first.meta.linePixelsAvg > 0);
  assert.ok(first.meta.ddaVsBresenham >= 0);
  assert.ok(first.meta.wuVsBresenham >= 0);
  assert.ok(first.meta.stepwiseVsBresenham >= 0);
  assert.equal(first.meta.timing, 'median');
  assert.equal(first.meta.repetitions, 1);

  const second = runBenchmark(SMALL);
  assert.deepEqual(
    first.lines.map((item) => item.pixels),
    second.lines.map((item) => item.pixels),
  );
  assert.deepEqual(first.circles[0].pixels, second.circles[0].pixels);
  assert.deepEqual(first.octants, second.octants);
});

test('прогресс-хук вызывается с корректной структурой', () => {
  const events = [];
  runBenchmark({ ...SMALL, lineCount: 100, counts: [10], circleCount: 20, circleCounts: [5], lengthCount: 5 }, {
    onProgress(progress) {
      events.push(progress);
    },
  });
  assert.ok(events.length > 0);
  for (const event of events) {
    assert.equal(typeof event.phase, 'string');
    assert.ok(Number.isFinite(event.done));
    assert.ok(Number.isFinite(event.total));
  }
  assert.ok(events.some((event) => event.phase === 'main'));
  assert.ok(events.some((event) => event.phase === 'countSeries'));
  assert.ok(events.some((event) => event.phase === 'lengthSeries'));
});

test('ядро не обращается к DOM', () => {
  assert.equal(typeof document, 'undefined');
  assert.equal(typeof window, 'undefined');
});
