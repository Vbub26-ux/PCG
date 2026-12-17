import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TRANSFORM,
  DEFAULT_VIEW,
  SceneModel,
  formatNumber,
} from '../js/model/sceneModel.js';
import { identity, isIdentity, transformPoint } from '../js/core/matrix.js';
import { orthographicProject, projectionBounds } from '../js/core/projection.js';
import { LETTER_B } from '../js/core/geometry.js';

function close(a, b, eps = 1e-9) {
  assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
}

function closePoint(a, b, eps = 1e-9) {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i += 1) close(a[i], b[i], eps);
}

test('значения по умолчанию и snapshot', () => {
  assert.deepEqual(DEFAULT_TRANSFORM.scale, [1, 1, 1]);
  assert.deepEqual(DEFAULT_TRANSFORM.translation, [0, 0, 0]);
  assert.deepEqual(DEFAULT_TRANSFORM.axis, [1, 1, 0]);
  assert.deepEqual(DEFAULT_TRANSFORM.point, [0, 0, 0]);
  assert.equal(DEFAULT_TRANSFORM.angleDeg, 0);
  assert.deepEqual(DEFAULT_VIEW, { yawDeg: -28, pitchDeg: 16, cameraDistance: 18 });

  const model = new SceneModel();
  const snap = model.snapshot();
  assert.equal(snap.geometry, LETTER_B);
  assert.equal(snap.hasTransform, false);
  assert.equal(snap.showOriginal, false);
  assert.equal(snap.transformedVertices.length, 42);
  assert.ok(isIdentity(snap.matrices.final));
  assert.deepEqual(snap.matrices.final, identity());
  assert.deepEqual(snap.view, { yawDeg: -28, pitchDeg: 16, cameraDistance: 18 });
  assert.equal(snap.baseVertices.length, 42);
  assert.equal(snap.edges.length, 63);
  assert.equal(snap.baseBounds.maxY, 3);
  assert.equal(snap.bounds.maxY, 3);
  for (const planeId of ['xy', 'xz', 'yz']) {
    assert.equal(snap.projections[planeId].length, 42);
    assert.equal(snap.baseProjections[planeId].length, 42);
  }
});

test('setTransformParams: масштаб и перенос', () => {
  const model = new SceneModel();
  const snap = model.setTransformParams({ scale: [2, 2, 2], translation: [1, 2, 3] });
  assert.equal(snap.hasTransform, true);
  const expected = [
    [2, 0, 0, 1],
    [0, 2, 0, 2],
    [0, 0, 2, 3],
    [0, 0, 0, 1],
  ];
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) close(snap.matrices.final[i][j], expected[i][j]);
  }
  assert.deepEqual(snap.transform.scale, [2, 2, 2]);
  assert.deepEqual(snap.transform.translation, [1, 2, 3]);
  closePoint(transformPoint(snap.matrices.final, [1, 0, 0]), [3, 2, 3]);
  closePoint(transformPoint(snap.matrices.final, snap.baseVertices[0]), [1 + 2 * -1.8, 2 + 2 * 3, 3 + 2 * 0.55]);
});

test('поворот вокруг произвольной оси через точку и ошибки', () => {
  const model = new SceneModel();
  const snap = model.setTransformParams({
    axis: [0, 0, 1],
    point: [1, 0, 0],
    angleDeg: 90,
  });
  closePoint(transformPoint(snap.matrices.final, [1, 0, 0]), [1, 0, 0]);
  closePoint(transformPoint(snap.matrices.final, [2, 0, 0]), [1, 1, 0]);
  closePoint(transformPoint(snap.matrices.final, [1, 5, 0]), [-4, 0, 0]);
  assert.equal(snap.hasTransform, true);

  assert.throws(() => model.setTransformParams({ axis: [0, 0, 0] }), RangeError);
  assert.throws(() => model.setTransformParams({ scale: [1, 2] }), RangeError);
  assert.throws(() => model.setTransformParams({ translation: [0, NaN, 0] }), RangeError);
  assert.throws(() => model.setTransformParams({ angleDeg: Infinity }), RangeError);
  assert.throws(() => model.setTransformParams(null), RangeError);
  // Ошибочный вызов не должен менять состояние.
  assert.deepEqual(model.snapshot().transform.axis, [0, 0, 1]);
  assert.deepEqual(model.snapshot().transform.point, [1, 0, 0]);
});

test('resetTransform возвращает единичную матрицу', () => {
  const model = new SceneModel();
  model.setTransformParams({ scale: [2, 3, 4], translation: [1, 2, 3], angleDeg: 45 });
  const snap = model.resetTransform();
  assert.equal(snap.hasTransform, false);
  assert.ok(isIdentity(snap.matrices.final));
  assert.deepEqual(snap.transform, {
    scale: [1, 1, 1], translation: [0, 0, 0], axis: [1, 1, 0], point: [0, 0, 0], angleDeg: 0,
  });
});

test('setView: клампинг pitch и cameraDistance, нормализация yaw', () => {
  const model = new SceneModel();
  assert.equal(model.setView({ pitchDeg: 200 }).view.pitchDeg, 89);
  assert.equal(model.setView({ pitchDeg: -200 }).view.pitchDeg, -89);
  assert.equal(model.setView({ cameraDistance: 1 }).view.cameraDistance, 6);
  assert.equal(model.setView({ cameraDistance: 1000 }).view.cameraDistance, 60);
  const yaw = model.setView({ yawDeg: 200 }).view.yawDeg;
  assert.ok(Number.isFinite(yaw) && yaw > -180 && yaw <= 180);
  close(yaw, -160);
  assert.throws(() => model.setView({ pitchDeg: NaN }), RangeError);
  const reset = model.resetView();
  assert.deepEqual(reset.view, { yawDeg: -28, pitchDeg: 16, cameraDistance: 18 });
});

test('setShowOriginal', () => {
  const model = new SceneModel();
  assert.equal(model.setShowOriginal(true).showOriginal, true);
  assert.equal(model.setShowOriginal(false).showOriginal, false);
});

test('проекции соответствуют transformedVertices', () => {
  const model = new SceneModel();
  const snap = model.setTransformParams({
    scale: [1.5, 1, 1],
    translation: [0, 0, 2],
    axis: [1, 1, 0],
    point: [0, 0, 0],
    angleDeg: 30,
  });
  for (const planeId of ['xy', 'xz', 'yz']) {
    assert.deepEqual(snap.projections[planeId], orthographicProject(snap.transformedVertices, planeId));
    assert.deepEqual(snap.baseProjections[planeId], orthographicProject(snap.baseVertices, planeId));
  }
  const snapAgain = model.snapshot();
  assert.deepEqual(snapAgain.projections.xz, snap.projections.xz);
  const pb = projectionBounds(snap.projections.xy);
  assert.ok(pb.width > 0 && pb.height > 0);
  assert.equal(pb.width, snap.bounds.maxX - snap.bounds.minX);
});

test('snapshot не разделяет мутабельные массивы с моделью', () => {
  const model = new SceneModel();
  const snap = model.snapshot();
  snap.transform.scale[0] = 99;
  snap.transform.translation[0] = 99;
  snap.transform.axis[0] = 99;
  snap.transform.point[0] = 99;
  snap.view.yawDeg = 99;
  snap.baseVertices[0][0] = 99;
  snap.transformedVertices[0][0] = 99;
  snap.edges[0][0] = 99;
  snap.matrices.final[0][0] = 99;
  snap.projections.xy[0][0] = 99;
  snap.bounds.minX = 99;

  const again = model.snapshot();
  assert.deepEqual(again.transform, {
    scale: [1, 1, 1], translation: [0, 0, 0], axis: [1, 1, 0], point: [0, 0, 0], angleDeg: 0,
  });
  assert.equal(again.view.yawDeg, -28);
  assert.equal(again.baseVertices[0][0], -1.8);
  assert.equal(again.transformedVertices[0][0], -1.8);
  assert.equal(again.edges[0][0], 0);
  assert.equal(again.matrices.final[0][0], 1);
  assert.equal(again.projections.xy[0][0], -1.8);
  assert.equal(again.bounds.minX, -1.8);
  assert.equal(LETTER_B.vertices[0][0], -1.8);
});

test('formatNumber', () => {
  assert.equal(formatNumber(1.23456), '1.235');
  assert.equal(formatNumber(1.2), '1.2');
  assert.equal(formatNumber(-0), '0');
  assert.equal(formatNumber(-0.0001), '0');
  assert.equal(formatNumber(2, 3), '2');
  assert.equal(formatNumber(1.5000), '1.5');
  assert.equal(formatNumber(-3.14159, 2), '-3.14');
});
