import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LETTER_B,
  LETTER_B_CONTOURS,
  LETTER_B_VERTICES,
  LETTER_B_EDGES,
  EXTRUSION_HALF_DEPTH,
  bounds3D,
} from '../js/core/geometry.js';

test('контуры: 13 внешних и 8 внутренних точек', () => {
  assert.equal(LETTER_B_CONTOURS.outer.length, 13);
  assert.equal(LETTER_B_CONTOURS.counter.length, 8);
  assert.equal(EXTRUSION_HALF_DEPTH, 0.55);
});

test('42 вершины, 63 ребра, все числа конечны и индексы валидны', () => {
  assert.equal(LETTER_B_VERTICES.length, 42);
  assert.equal(LETTER_B_EDGES.length, 63);
  for (const vertex of LETTER_B_VERTICES) {
    assert.equal(vertex.length, 3);
    for (const value of vertex) assert.ok(Number.isFinite(value));
  }
  for (const [i, j] of LETTER_B_EDGES) {
    assert.ok(Number.isInteger(i) && Number.isInteger(j));
    assert.ok(i >= 0 && i < 42 && j >= 0 && j < 42);
    assert.notEqual(i, j, 'self-loop недопустим');
  }
});

test('нет дубликатов рёбер, включая обратные', () => {
  const seen = new Set();
  for (const [i, j] of LETTER_B_EDGES) {
    const key = i < j ? `${i}-${j}` : `${j}-${i}`;
    assert.equal(seen.has(key), false, `дубликат ребра ${key}`);
    seen.add(key);
  }
  assert.equal(seen.size, 63);
});

test('границы буквы и парность front/back', () => {
  const b = bounds3D(LETTER_B_VERTICES);
  assert.ok(Math.abs(b.minX - -1.8) < 1e-9);
  assert.ok(Math.abs(b.maxX - 1.8) < 1e-9);
  assert.ok(Math.abs(b.minY - -3.0) < 1e-9);
  assert.ok(Math.abs(b.maxY - 3.0) < 1e-9);
  assert.ok(Math.abs(b.minZ - -0.55) < 1e-9);
  assert.ok(Math.abs(b.maxZ - 0.55) < 1e-9);
  assert.deepEqual(b.size.map((v) => Math.round(v * 100) / 100), [3.6, 6, 1.1]);
  assert.equal(LETTER_B_VERTICES.length, 2 * 21);
  assert.equal(LETTER_B_EDGES.length, 3 * 21);
  for (let k = 0; k < 21; k += 1) {
    const front = LETTER_B_VERTICES[2 * k];
    const back = LETTER_B_VERTICES[2 * k + 1];
    assert.ok(Math.abs(front[0] - back[0]) < 1e-12);
    assert.ok(Math.abs(front[1] - back[1]) < 1e-12);
    assert.ok(Math.abs(front[2] + back[2]) < 1e-12);
    assert.ok(Math.abs(front[2] - EXTRUSION_HALF_DEPTH) < 1e-12);
    assert.ok(Math.abs(back[2] + EXTRUSION_HALF_DEPTH) < 1e-12);
  }
});

test('LETTER_B: метаданные и заморозка', () => {
  assert.equal(LETTER_B.id, 'letter-b');
  assert.equal(LETTER_B.title, 'Б');
  assert.equal(LETTER_B.subtitle, 'Буква «Б» — первая буква фамилии Бубнов');
  assert.equal(LETTER_B.vertices, LETTER_B_VERTICES);
  assert.equal(LETTER_B.edges, LETTER_B_EDGES);
  assert.equal(LETTER_B.depth, EXTRUSION_HALF_DEPTH);
  assert.ok(Object.isFrozen(LETTER_B));
  assert.ok(Object.isFrozen(LETTER_B_VERTICES));
  assert.ok(Object.isFrozen(LETTER_B_EDGES));
});

test('bounds3D: пустой массив даёт нули', () => {
  assert.deepEqual(bounds3D([]), {
    minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0,
    center: [0, 0, 0], size: [0, 0, 0],
  });
  const b = bounds3D([[0, 0, 0], [2, 4, 6]]);
  assert.deepEqual(b.center, [1, 2, 3]);
  assert.deepEqual(b.size, [2, 4, 6]);
});
