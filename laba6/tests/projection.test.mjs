import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROJECTION_PLANES,
  PROJECTION_PLANE_MAP,
  orthographicProject,
  projectionBounds,
  orbitPoint,
} from '../js/core/projection.js';

test('PROJECTION_PLANES и карта по id', () => {
  assert.equal(PROJECTION_PLANES.length, 3);
  assert.deepEqual(PROJECTION_PLANES.map((p) => p.id), ['xy', 'xz', 'yz']);
  assert.equal(PROJECTION_PLANE_MAP.xy.title, 'Oxy');
  assert.equal(PROJECTION_PLANE_MAP.xz.title, 'Oxz');
  assert.equal(PROJECTION_PLANE_MAP.yz.title, 'Oyz');
  assert.equal(PROJECTION_PLANE_MAP.xy.horizontal, 'x');
  assert.equal(PROJECTION_PLANE_MAP.xy.vertical, 'y');
  assert.equal(PROJECTION_PLANE_MAP.xz.depth, 'y');
});

test('orthographicProject для xy, xz, yz', () => {
  const pts = [[1, 2, 3], [-4, 5, -6]];
  assert.deepEqual(orthographicProject(pts, 'xy'), [[1, 2], [-4, 5]]);
  assert.deepEqual(orthographicProject(pts, 'xz'), [[1, 3], [-4, -6]]);
  assert.deepEqual(orthographicProject(pts, 'yz'), [[2, 3], [5, -6]]);
  assert.throws(() => orthographicProject(pts, 'ab'), RangeError);
  assert.throws(() => orthographicProject(pts, 'unknown'), RangeError);
});

test('projectionBounds', () => {
  assert.deepEqual(projectionBounds([]), {
    minU: 0, maxU: 0, minV: 0, maxV: 0, width: 0, height: 0, centerU: 0, centerV: 0,
  });
  assert.deepEqual(projectionBounds([[-1, 2], [3, -4], [1, 0]]), {
    minU: -1, maxU: 3, minV: -4, maxV: 2, width: 4, height: 6, centerU: 1, centerV: -1,
  });
});

test('orbitPoint: нулевые углы и поворот yaw на 90 градусов', () => {
  assert.deepEqual(orbitPoint([1, 2, 3], 0, 0), [1, 2, 3]);
  const p = orbitPoint([0, 0, 1], Math.PI / 2, 0);
  assert.ok(Math.abs(p[0] - 1) < 1e-9);
  assert.ok(Math.abs(p[1]) < 1e-9);
  assert.ok(Math.abs(p[2]) < 1e-9);
  const q = orbitPoint([0, 1, 0], Math.PI / 2, Math.PI / 2);
  assert.ok(Math.abs(q[0]) < 1e-9);
  assert.ok(Math.abs(q[1]) < 1e-9);
  assert.ok(Math.abs(q[2] - 1) < 1e-9);
});
