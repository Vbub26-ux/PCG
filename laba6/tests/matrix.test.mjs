import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EPS,
  identity,
  multiply,
  multiplyMany,
  translation,
  scaling,
  normalizeVector,
  degreesToRadians,
  rotationAxis,
  rotationAroundAxis,
  transformPoint,
  transformPoints,
  buildTransform,
  isIdentity,
} from '../js/core/matrix.js';

function close(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `${actual} != ${expected}`);
}

function closePoint(actual, expected, eps = 1e-9) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i += 1) {
    close(actual[i], expected[i], eps);
  }
}

function transpose(m) {
  return m.map((row, i) => row.map((_, j) => m[j][i]));
}

test('identity и multiply', () => {
  const id = identity();
  assert.ok(isIdentity(id));
  assert.equal(EPS, 1e-9);
  const t = translation(1, 2, 3);
  const product = multiply(id, t);
  assert.deepEqual(product, t);
  assert.deepEqual(multiplyMany(), id);
  assert.deepEqual(multiplyMany(t, scaling(2, 2, 2)), multiply(t, scaling(2, 2, 2)));
});

test('translation и scaling не коммутируют', () => {
  const s = scaling(2, 2, 2);
  const t = translation(1, 2, 3);
  closePoint(transformPoint(multiply(s, t), [1, 0, 0]), [4, 4, 6]);
  closePoint(transformPoint(multiply(t, s), [1, 0, 0]), [3, 2, 3]);
});

test('rotationAxis вокруг Z на 90 градусов', () => {
  const r = rotationAxis([0, 0, 1], degreesToRadians(90));
  closePoint(transformPoint(r, [1, 0, 0]), [0, 1, 0]);
  closePoint(transformPoint(r, [0, 1, 0]), [-1, 0, 0]);
  closePoint(transformPoint(r, [0, 0, 5]), [0, 0, 5]);
});

test('rotationAxis вокруг произвольной оси ортогональна и det ≈ 1', () => {
  const r = rotationAxis([1, 2, 3], degreesToRadians(37));
  const rt = transpose(r);
  const rr = multiply(r, rt);
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      close(rr[i][j], i === j ? 1 : 0, 1e-9);
    }
  }
  const v = transformPoint(r, [1, 2, 3]);
  const n = normalizeVector([1, 2, 3]);
  const dot = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  close(dot, Math.hypot(1, 2, 3), 1e-9);
  const len = Math.hypot(...v);
  close(len, Math.hypot(1, 2, 3), 1e-9);
  const det =
    r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) -
    r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) +
    r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
  close(det, 1, 1e-9);
});

test('normalizeVector и ошибки', () => {
  closePoint(normalizeVector([0, 3, 4]), [0, 0.6, 0.8]);
  assert.throws(() => normalizeVector([0, 0, 0]), RangeError);
});

test('rotationAxis: нулевая ось бросает RangeError с сообщением', () => {
  assert.throws(
    () => rotationAxis([0, 0, 0], 1),
    (err) => err instanceof RangeError && err.message === 'Ось вращения не может быть нулевой'
  );
});

test('rotationAroundAxis фиксирует точку на оси и вращает вокруг неё', () => {
  const m = rotationAroundAxis([1, 0, 0], [0, 0, 1], degreesToRadians(90));
  closePoint(transformPoint(m, [1, 0, 0]), [1, 0, 0]);
  closePoint(transformPoint(m, [2, 0, 0]), [1, 1, 0]);
  closePoint(transformPoint(m, [1, 5, 0]), [-4, 0, 0]);
});

test('buildTransform: порядок применения T · R_точка · S', () => {
  const built = buildTransform({
    scale: [2, 2, 2],
    translation: [1, 2, 3],
    angleDeg: 0,
  });
  closePoint(transformPoint(built.final, [1, 0, 0]), [3, 2, 3]);
  const { final, translationMatrix, rotationMatrix, scaleMatrix } = buildTransform({
    scale: [2, 2, 2],
    translation: [1, 2, 3],
    axis: [0, 0, 1],
    point: [1, 0, 0],
    angleDeg: 90,
  });
  assert.deepEqual(final, multiplyMany(translationMatrix, rotationMatrix, scaleMatrix));
  closePoint(transformPoint(final, [1, 0, 0]), [2, 3, 3]);
  closePoint(transformPoint(final, [1.5, 0, 0]), [2, 4, 3]);
  assert.throws(() => buildTransform({ axis: [0, 0, 0], angleDeg: 10 }), RangeError);
});

test('transformPoints и isIdentity', () => {
  const pts = transformPoints(translation(1, 1, 1), [[0, 0, 0], [1, 2, 3]]);
  closePoint(pts[0], [1, 1, 1]);
  closePoint(pts[1], [2, 3, 4]);
  assert.equal(isIdentity(identity()), true);
  assert.equal(isIdentity(translation(1e-6, 0, 0)), false);
});
