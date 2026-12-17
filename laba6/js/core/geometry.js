// Геометрия каркасной буквы «Б» с выдавливанием по оси Z.

export const LETTER_B_CONTOURS = Object.freeze({
  outer: Object.freeze([
    Object.freeze([-1.8, 3.0]),
    Object.freeze([1.8, 3.0]),
    Object.freeze([1.8, 2.1]),
    Object.freeze([-0.8, 2.1]),
    Object.freeze([-0.8, 1.0]),
    Object.freeze([1.15, 1.0]),
    Object.freeze([1.6, 0.78]),
    Object.freeze([1.8, 0.25]),
    Object.freeze([1.8, -2.2]),
    Object.freeze([1.65, -2.66]),
    Object.freeze([1.2, -2.92]),
    Object.freeze([0.55, -3.0]),
    Object.freeze([-1.8, -3.0]),
  ]),
  counter: Object.freeze([
    Object.freeze([-0.05, 0.22]),
    Object.freeze([0.62, 0.22]),
    Object.freeze([0.92, 0.0]),
    Object.freeze([1.04, -0.42]),
    Object.freeze([1.04, -1.8]),
    Object.freeze([0.9, -2.2]),
    Object.freeze([0.55, -2.48]),
    Object.freeze([-0.05, -2.48]),
  ]),
});

export const EXTRUSION_HALF_DEPTH = 0.55;

// Все 2D-точки в порядке обхода: сначала внешний контур, затем внутренний просвет.
const ALL_CONTOUR_POINTS = [...LETTER_B_CONTOURS.outer, ...LETTER_B_CONTOURS.counter];

// Вершины: для каждой 2D-точки сначала передняя (z = +depth), затем задняя (z = -depth).
const vertices = [];
for (const [x, y] of ALL_CONTOUR_POINTS) {
  vertices.push([x, y, EXTRUSION_HALF_DEPTH]);
  vertices.push([x, y, -EXTRUSION_HALF_DEPTH]);
}

export const LETTER_B_VERTICES = Object.freeze(
  vertices.map((vertex) => Object.freeze(vertex))
);

// Рёбра: контур спереди, контур сзади и связи передняя-задняя вершина для каждой точки.
const edges = [];
const contourSizes = [LETTER_B_CONTOURS.outer.length, LETTER_B_CONTOURS.counter.length];
let offset = 0;
for (const size of contourSizes) {
  for (let k = 0; k < size; k += 1) {
    const current = offset + k;
    const next = offset + ((k + 1) % size);
    edges.push([current * 2, next * 2]);
  }
  for (let k = 0; k < size; k += 1) {
    const current = offset + k;
    const next = offset + ((k + 1) % size);
    edges.push([current * 2 + 1, next * 2 + 1]);
  }
  for (let k = 0; k < size; k += 1) {
    const current = offset + k;
    edges.push([current * 2, current * 2 + 1]);
  }
  offset += size;
}

export const LETTER_B_EDGES = Object.freeze(
  edges.map((edge) => Object.freeze(edge))
);

export const LETTER_B = Object.freeze({
  id: 'letter-b',
  title: 'Б',
  subtitle: 'Буква «Б» — первая буква фамилии Бубнов',
  vertices: LETTER_B_VERTICES,
  edges: LETTER_B_EDGES,
  depth: EXTRUSION_HALF_DEPTH,
});

// Габаритный параллелепипед набора точек; для пустого массива возвращает нули.
export function bounds3D(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return {
      minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0,
      center: [0, 0, 0], size: [0, 0, 0],
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, y, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX, maxX, minY, maxY, minZ, maxZ,
    center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
  };
}
