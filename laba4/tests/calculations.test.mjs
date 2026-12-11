import test from 'node:test';
import assert from 'node:assert/strict';

import {
  traceStepwiseLine,
  traceDdaLine,
  traceBresenhamLine,
  traceBresenhamCircle,
  traceWuLine,
  traceCastlePiteway,
  traceCastlePitewayParabola,
  traceCastlePitewayHyperbola,
} from '../js/core/calculations.js';

function assertTraceBasics(trace, algorithm) {
  assert.equal(trace.algorithm, algorithm);
  assert.equal(typeof trace.title, 'string');
  assert.equal(typeof trace.formula, 'string');
  assert.ok(trace.params && typeof trace.params === 'object');
  assert.ok(Array.isArray(trace.columns) && trace.columns.length > 0);
  assert.ok(Array.isArray(trace.rows) && trace.rows.length > 0);
  assert.ok(Number.isInteger(trace.totalSteps) && trace.totalSteps >= 0);
  assert.equal(typeof trace.truncated, 'boolean');
  assert.equal(typeof trace.note, 'string');
}

test('пошаговый: строки, ведущая ось и концы', () => {
  const horizontal = traceStepwiseLine(0, 0, 10, 3);
  assertTraceBasics(horizontal, 'stepwiseLine');
  assert.equal(horizontal.totalSteps, 11);
  assert.equal(horizontal.rows.length, 11);
  assert.equal(horizontal.rows[0].x, 0);
  assert.equal(horizontal.rows[0].y, 0);
  assert.equal(horizontal.rows[10].x, 10);
  assert.equal(horizontal.rows[10].y, 3);
  assert.equal(horizontal.rows[3].dominant, 'x');
  assert.ok(horizontal.columns.some((column) => column.key === 'yFloat'));

  const vertical = traceStepwiseLine(0, 0, 3, 10);
  assert.equal(vertical.totalSteps, 11);
  assert.equal(vertical.rows[10].x, 3);
  assert.equal(vertical.rows[10].y, 10);
  assert.equal(vertical.rows[3].dominant, 'y');
  assert.ok(vertical.columns.some((column) => column.key === 'xFloat'));
});

test('ЦДА: вещественные координаты и концы', () => {
  const trace = traceDdaLine(0, 0, 10, 3);
  assertTraceBasics(trace, 'ddaLine');
  assert.equal(trace.totalSteps, 11);
  assert.equal(trace.rows[0].xFloat, 0);
  assert.equal(trace.rows[0].yFloat, 0);
  assert.equal(trace.rows[10].x, 10);
  assert.equal(trace.rows[10].y, 3);
  assert.equal(typeof trace.rows[5].xFloat, 'number');
  assert.equal(typeof trace.rows[5].yFloat, 'number');
  assert.ok(trace.columns.some((column) => column.key === 'xFloat'));
  assert.ok(trace.columns.some((column) => column.key === 'yFloat'));
});

test('Брезенхем: err/e2 и концы', () => {
  const trace = traceBresenhamLine(0, 0, 10, 3);
  assertTraceBasics(trace, 'bresenhamLine');
  assert.equal(trace.rows[0].x, 0);
  assert.equal(trace.rows[0].y, 0);
  const last = trace.rows[trace.rows.length - 1];
  assert.equal(last.x, 10);
  assert.equal(last.y, 3);
  assert.equal(typeof last.err, 'number');
  assert.equal(typeof last.e2, 'number');
  assert.ok(trace.rows.some((row) => row.decision === 'E' || row.decision === 'SE'));
  assert.ok(trace.columns.some((column) => column.key === 'err'));
  assert.ok(trace.columns.some((column) => column.key === 'e2'));
});

test('окружность: только первый октант', () => {
  const trace = traceBresenhamCircle(0, 0, 9);
  assertTraceBasics(trace, 'bresenhamCircle');
  assert.ok(trace.totalSteps > 0);
  assert.equal(trace.rows.length, trace.totalSteps);
  for (const row of trace.rows) {
    assert.ok(row.x >= 0 && row.y >= 0 && row.x <= row.y);
    assert.equal(typeof row.p, 'number');
    assert.ok(row.decision === 'E' || row.decision === 'SE');
  }
  assert.match(trace.note, /октант/);
  assert.ok(trace.columns.some((column) => column.key === 'p'));
});

test('Ву: дробная часть и пара интенсивностей', () => {
  const trace = traceWuLine(0, 0, 20, 7);
  assertTraceBasics(trace, 'wuLine');
  assert.equal(trace.rows[0].intensityLower, 1);
  assert.equal(trace.rows[0].intensityUpper, 0);
  const interior = trace.rows.filter((row) => row.decision === 'два пикселя');
  assert.ok(interior.length > 0);
  for (const row of trace.rows) {
    assert.equal(typeof row.yFloat, 'number');
    assert.equal(typeof row.fraction, 'number');
    assert.ok(Math.abs(row.intensityLower + row.intensityUpper - 1) < 1e-9);
  }
  assert.ok(trace.columns.some((column) => column.key === 'fraction'));
  assert.ok(trace.columns.some((column) => column.key === 'intensityLower'));
});

test('Кастл–Питвей: строки, колонки и начальная точка', () => {
  const trace = traceCastlePiteway(0, 0, 12, 7);
  assertTraceBasics(trace, 'castlePiteway');
  assert.ok(trace.totalSteps > 0);
  assert.equal(trace.rows.length, trace.totalSteps);
  assert.equal(trace.rows[0].x, 12);
  assert.equal(trace.rows[0].y, 0);
  assert.equal(typeof trace.rows[0].err, 'number');
  assert.equal(typeof trace.rows[0].e2, 'number');
  assert.ok(trace.columns.some((column) => column.key === 'decision'));
  assert.ok(trace.columns.some((column) => column.key === 'err'));
});

test('Брезенхем: трассировка сохраняет порядок исходных концов', () => {
  const trace = traceBresenhamLine(10, 3, 0, 0, 100);
  assert.equal(trace.rows[0].x, 10);
  assert.equal(trace.rows[0].y, 3);
  const last = trace.rows[trace.rows.length - 1];
  assert.equal(last.x, 0);
  assert.equal(last.y, 0);
  assert.equal(trace.totalSteps, 11);
  assert.equal(trace.truncated, false);
});

test('лимит строк и признак truncated', () => {
  const line = traceBresenhamLine(0, 0, 1000, 0, 10);
  assert.equal(line.rows.length, 10);
  assert.equal(line.totalSteps, 1001);
  assert.equal(line.truncated, true);

  const dda = traceDdaLine(0, 0, 1000, 10, 7);
  assert.equal(dda.rows.length, 7);
  assert.equal(dda.totalSteps, 1001);
  assert.equal(dda.truncated, true);

  const wu = traceWuLine(0, 0, 1000, 10, 7);
  assert.equal(wu.rows.length, 7);
  assert.equal(wu.truncated, true);

  const ellipse = traceCastlePiteway(0, 0, 100, 60, 5);
  assert.equal(ellipse.rows.length, 5);
  assert.equal(ellipse.truncated, true);
});

test('парабола Кастла–Питвея: структура трассировки', () => {
  const trace = traceCastlePitewayParabola(0, 0, 8, 0);
  assertTraceBasics(trace, 'parabolaCastle');
  assert.equal(trace.title, 'Кастл–Питвей (парабола)');
  assert.ok(trace.totalSteps > trace.rows.length ? trace.truncated : !trace.truncated);
  assert.equal(trace.rows.length, Math.min(trace.totalSteps, 120));
  assert.ok(trace.columns.some((column) => column.key === 'branch'));
  assert.ok(trace.columns.some((column) => column.key === 'x'));
  assert.ok(trace.columns.some((column) => column.key === 'y'));
  assert.equal(trace.rows[0].x, 0);
  assert.equal(trace.rows[0].y, 0);
  assert.equal(trace.rows[0].branch, 'вершина');
  assert.ok(trace.rows.some((row) => row.branch === 'верхняя'));
  assert.ok(trace.rows.some((row) => row.branch === 'нижняя'));

  const left = traceCastlePitewayParabola(0, 0, 8, 1);
  assert.equal(left.params.direction, 1);
  const up = traceCastlePitewayParabola(0, 0, 8, 2, 10);
  assert.equal(up.rows.length, 10);
  assert.equal(up.truncated, true);
  assert.ok(up.rows.some((row) => row.branch === 'правая' || row.branch === 'левая'));
});

test('гипербола Кастла–Питвея: структура трассировки', () => {
  const trace = traceCastlePitewayHyperbola(0, 0, 12, 7, 0);
  assertTraceBasics(trace, 'hyperbolaCastle');
  assert.equal(trace.title, 'Кастл–Питвей (гипербола)');
  assert.equal(trace.rows.length, Math.min(trace.totalSteps, 120));
  assert.ok(trace.totalSteps > 0);
  assert.ok(trace.columns.some((column) => column.key === 'branch'));
  assert.ok(trace.rows.some((row) => row.branch === 'правая'));
  assert.ok(trace.rows.some((row) => row.branch === 'левая'));

  const vertical = traceCastlePitewayHyperbola(0, 0, 12, 7, 1);
  assert.equal(vertical.params.axis, 1);
  assert.ok(vertical.rows.some((row) => row.branch === 'верхняя'));
  assert.ok(vertical.rows.some((row) => row.branch === 'нижняя'));

  const limited = traceCastlePitewayHyperbola(0, 0, 40, 40, 0, 5);
  assert.equal(limited.rows.length, 5);
  assert.equal(limited.truncated, true);
});

test('конические сечения: трассировка детерминирована', () => {
  const parabolaA = traceCastlePitewayParabola(-10, 0, 8, 0);
  const parabolaB = traceCastlePitewayParabola(-10, 0, 8, 0);
  assert.deepEqual(parabolaA.rows, parabolaB.rows);
  const hyperbolaA = traceCastlePitewayHyperbola(0, 0, 12, 7, 0);
  const hyperbolaB = traceCastlePitewayHyperbola(0, 0, 12, 7, 0);
  assert.deepEqual(hyperbolaA.rows, hyperbolaB.rows);
});
