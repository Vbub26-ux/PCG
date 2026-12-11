import test from 'node:test';
import assert from 'node:assert/strict';

import { runSpatialBenchmark } from '../js/core/benchmark.js';

const TINY = {
  count: 60,
  depths: [3, 5],
  densities: [0.1, 0.5, 1],
  seed: 4242,
  world: { minX: 0, minY: 0, maxX: 200, maxY: 200 },
  repeats: 2,
  algorithm: 'sutherland-cohen',
  sampleQueries: 5,
  seriesDepth: 4,
  seriesDensity: 0.25,
};

function assertFiniteNonNegative(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} должно быть конечным, получено ${value}`);
    assert.ok(value >= 0, `${path} должно быть неотрицательным, получено ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertFiniteNonNegative(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      assertFiniteNonNegative(value[key], `${path}.${key}`);
    }
  }
}

test('бенчмарк возвращает корректную структуру на малой конфигурации', () => {
  const result = runSpatialBenchmark(TINY);

  assert.equal(result.meta.count, 60);
  assert.equal(result.meta.algorithm, 'sutherland-cohen');
  assert.equal(result.meta.repeats, 2);
  assert.equal(result.meta.sampleQueries, 5);
  assert.equal(result.meta.world.maxX, 200);
  assert.equal(typeof result.meta.generatedAt, 'string');

  assert.equal(result.series.byDepth.length, TINY.depths.length);
  assert.equal(result.series.byDensity.length, TINY.densities.length);
  assert.equal(result.series.byCount.length, 4);

  for (let i = 0; i < result.series.byDepth.length; i += 1) {
    const row = result.series.byDepth[i];
    assert.equal(row.depth, TINY.depths[i]);
    assert.ok(row.nodes >= 1);
    for (const key of ['buildMs', 'queryMs', 'clipMs', 'candidates', 'visitedNodes']) {
      assert.equal(typeof row[key], 'number');
    }
  }

  for (let i = 0; i < result.series.byDensity.length; i += 1) {
    const row = result.series.byDensity[i];
    assert.equal(row.density, TINY.densities[i]);
    for (const key of ['queryMs', 'clipMs', 'candidates']) {
      assert.equal(typeof row[key], 'number');
    }
  }

  for (const row of result.series.byCount) {
    assert.ok(row.count >= 1);
    assert.ok(row.nodes >= 1);
    for (const key of ['buildMs', 'queryMs', 'clipMs', 'candidates']) {
      assert.equal(typeof row[key], 'number');
    }
  }

  assertFiniteNonNegative(result);
  assert.equal(result.totals.segments, 60);
  assert.ok(result.totals.queries > 0);
});

test('бенчмарк сообщает о прогрессе', () => {
  const calls = [];
  runSpatialBenchmark(TINY, (progress) => calls.push(progress));
  assert.equal(calls.length, TINY.depths.length + TINY.densities.length + 4);
  assert.deepEqual(calls.map((c) => c.stage), [
    'byDepth', 'byDepth',
    'byDensity', 'byDensity', 'byDensity',
    'byCount', 'byCount', 'byCount', 'byCount',
  ]);
  for (let i = 0; i < calls.length; i += 1) {
    assert.equal(calls[i].index, i);
    assert.equal(calls[i].total, calls.length);
  }
});

test('бенчмарк детерминирован по кандидатам и структуре', () => {
  const a = runSpatialBenchmark(TINY);
  const b = runSpatialBenchmark(TINY);
  assert.deepEqual(
    a.series.byDepth.map((row) => [row.depth, row.nodes, row.candidates]),
    b.series.byDepth.map((row) => [row.depth, row.nodes, row.candidates]),
  );
  assert.deepEqual(
    a.series.byDensity.map((row) => [row.density, row.candidates]),
    b.series.byDensity.map((row) => [row.density, row.candidates]),
  );
  assert.deepEqual(
    a.series.byCount.map((row) => [row.count, row.nodes, row.candidates]),
    b.series.byCount.map((row) => [row.count, row.nodes, row.candidates]),
  );
});
