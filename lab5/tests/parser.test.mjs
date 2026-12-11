import test from 'node:test';
import assert from 'node:assert/strict';

import { parseInput, serializeInput } from '../js/core/parser.js';

test('parses the assignment sample format', () => {
  const text = [
    '3',
    '-5 5 5 5',
    '1 1 9 9',
    '5 -5 5 15',
    '0 0 10 10',
  ].join('\n');
  const { segments, rect, warnings } = parseInput(text);
  assert.deepEqual(segments, [
    { x1: -5, y1: 5, x2: 5, y2: 5 },
    { x1: 1, y1: 1, x2: 9, y2: 9 },
    { x1: 5, y1: -5, x2: 5, y2: 15 },
  ]);
  assert.deepEqual(rect, { minX: 0, minY: 0, maxX: 10, maxY: 10 });
  assert.deepEqual(warnings, []);
});

test('supports # and // comments, blank lines and extra whitespace', () => {
  const text = [
    '# leading hash comment',
    '// leading slash comment',
    '   1   # one segment   ',
    ' -1.5\t2.25    3.5  -4.75 // inline comment',
    '',
    '   # before the rectangle',
    '-10.5   -20\t30.25    40',
    '   ',
  ].join('\n');
  const { segments, rect, warnings } = parseInput(text);
  assert.deepEqual(segments, [{ x1: -1.5, y1: 2.25, x2: 3.5, y2: -4.75 }]);
  assert.deepEqual(rect, { minX: -10.5, minY: -20, maxX: 30.25, maxY: 40 });
  assert.deepEqual(warnings, []);
});

test('accepts zero segments', () => {
  const { segments, rect, warnings } = parseInput('0\n0 0 10 10\n');
  assert.deepEqual(segments, []);
  assert.deepEqual(rect, { minX: 0, minY: 0, maxX: 10, maxY: 10 });
  assert.deepEqual(warnings, []);
});

test('warns and normalizes swapped rectangle bounds', () => {
  const { rect, warnings } = parseInput('0\n10 5 0 -5');
  assert.deepEqual(rect, { minX: 0, minY: -5, maxX: 10, maxY: 5 });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /перепут/i);
});

test('rejects too few tokens', () => {
  assert.throws(() => parseInput('2\n0 0 1 1\n0 0 1 1'), /Недостаточно/);
});

test('rejects extra tokens after the rectangle', () => {
  assert.throws(() => parseInput('0\n0 0 10 10 5'), /лишние/);
});

test('rejects non-numeric count and coordinates', () => {
  assert.throws(() => parseInput('abc\n0 0 10 10'), /целое/);
  assert.throws(() => parseInput('1\n0 0 x 1\n0 0 10 10'), /числом/);
});

test('rejects non-integer and negative segment counts', () => {
  assert.throws(() => parseInput('1.5\n0 0 0 0\n0 0 10 10'), /целое/);
  assert.throws(() => parseInput('-2\n0 0 10 10'), /целое/);
  assert.throws(() => parseInput('one\n0 0 10 10'), /целое/);
});

test('serializeInput -> parseInput round trip', () => {
  const segments = [
    { x1: -1.5, y1: 2.25, x2: 3.5, y2: -4.75 },
    { x1: 0, y1: 0, x2: 10, y2: 10 },
    { x1: -1e-7, y1: 3, x2: 4, y2: 5 },
  ];
  const rect = { minX: -10.5, minY: -20, maxX: 30.25, maxY: 40 };
  const text = serializeInput(segments, rect);
  const parsed = parseInput(text);
  assert.deepEqual(parsed.segments, segments);
  assert.deepEqual(parsed.rect, rect);
  assert.deepEqual(parsed.warnings, []);
});

test('serializeInput -> parseInput round trip for zero segments', () => {
  const text = serializeInput([], { minX: 2, minY: 3, maxX: 4, maxY: 5 });
  const parsed = parseInput(text);
  assert.deepEqual(parsed.segments, []);
  assert.deepEqual(parsed.rect, { minX: 2, minY: 3, maxX: 4, maxY: 5 });
});

test('rejects non-finite rectangle values', () => {
  assert.throws(() => parseInput('0\n0 0 Infinity 10'), /числом/);
  assert.throws(() => parseInput('0\n0 0 NaN 10'), /числом/);
  assert.throws(
    () => serializeInput([], { minX: 0, minY: 0, maxX: NaN, maxY: 10 }),
    TypeError,
  );
  assert.throws(
    () => serializeInput([], { minX: 0, minY: 0, maxX: Infinity, maxY: 10 }),
    TypeError,
  );
});
