// Ортогональные проекции на координатные плоскости и вспомогательный поворот камеры.

export const PROJECTION_PLANES = Object.freeze([
  Object.freeze({
    id: 'xy',
    title: 'Oxy',
    horizontal: 'x',
    vertical: 'y',
    depth: 'z',
    description: 'Вид сверху — проекция на плоскость Oxy (вдоль оси Z)',
  }),
  Object.freeze({
    id: 'xz',
    title: 'Oxz',
    horizontal: 'x',
    vertical: 'z',
    depth: 'y',
    description: 'Вид спереди — проекция на плоскость Oxz (вдоль оси Y)',
  }),
  Object.freeze({
    id: 'yz',
    title: 'Oyz',
    horizontal: 'y',
    vertical: 'z',
    depth: 'x',
    description: 'Вид сбоку — проекция на плоскость Oyz (вдоль оси X)',
  }),
]);

export const PROJECTION_PLANE_MAP = Object.freeze(
  Object.fromEntries(PROJECTION_PLANES.map((plane) => [plane.id, plane]))
);

// Проекция точек [x, y, z] на плоскость плоскости planeId.
export function orthographicProject(points, planeId) {
  if (!PROJECTION_PLANE_MAP[planeId]) {
    throw new RangeError(`Неизвестная плоскость проекции: ${planeId}`);
  }
  switch (planeId) {
    case 'xy':
      return points.map(([x, y]) => [x, y]);
    case 'xz':
      return points.map(([x, , z]) => [x, z]);
    case 'yz':
      return points.map(([, y, z]) => [y, z]);
    default:
      throw new RangeError(`Неизвестная плоскость проекции: ${planeId}`);
  }
}

// Габариты двумерного набора точек; для пустого массива возвращает нули.
export function projectionBounds(points2d) {
  if (!Array.isArray(points2d) || points2d.length === 0) {
    return { minU: 0, maxU: 0, minV: 0, maxV: 0, width: 0, height: 0, centerU: 0, centerV: 0 };
  }
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [u, v] of points2d) {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return {
    minU, maxU, minV, maxV,
    width: maxU - minU,
    height: maxV - minV,
    centerU: (minU + maxU) / 2,
    centerV: (minV + maxV) / 2,
  };
}

// Поворот точки для орбитальной камеры: сначала вокруг Y на yaw, затем вокруг X на pitch.
export function orbitPoint(point, yawRad, pitchRad) {
  const [x, y, z] = point;
  const cosYaw = Math.cos(yawRad);
  const sinYaw = Math.sin(yawRad);
  const x1 = x * cosYaw + z * sinYaw;
  const z1 = -x * sinYaw + z * cosYaw;
  const cosPitch = Math.cos(pitchRad);
  const sinPitch = Math.sin(pitchRad);
  const y2 = y * cosPitch - z1 * sinPitch;
  const z2 = y * sinPitch + z1 * cosPitch;
  return [x1, y2, z2];
}
