import { EPS, isFiniteNumber, less, lessEq, greater, greaterEq } from './epsilon.js';

/** Точка левее прямоугольника. */
export const OUT_LEFT = 1;
/** Точка правее прямоугольника. */
export const OUT_RIGHT = 2;
/** Точка ниже прямоугольника (y < minY). */
export const OUT_BOTTOM = 4;
/** Точка выше прямоугольника (y > maxY). */
export const OUT_TOP = 8;

/**
 * Вычисляет код области точки относительно прямоугольника.
 * Точки на границе считаются принадлежащими прямоугольнику (код 0).
 *
 * @param {number} x
 * @param {number} y
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} rect
 * @param {{cmps: number}} [stats] необязательный счётчик сравнений
 * @returns {number}
 */
export function rectOutcode(x, y, rect, stats) {
  let code = 0;
  if (less(x, rect.minX)) code |= OUT_LEFT;
  else if (greater(x, rect.maxX)) code |= OUT_RIGHT;
  if (less(y, rect.minY)) code |= OUT_BOTTOM;
  else if (greater(y, rect.maxY)) code |= OUT_TOP;
  if (stats && typeof stats.cmps === 'number') stats.cmps += 4;
  return code;
}

/**
 * Быстрая проверка полного отсечения отрезка по кодам концов.
 * Если у обоих концов есть общий внешний бит, отрезок гарантированно снаружи.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} rect
 * @param {{cmps: number}} [stats]
 * @returns {boolean}
 */
export function segmentTrivialReject(x1, y1, x2, y2, rect, stats) {
  const c1 = rectOutcode(x1, y1, rect, stats);
  const c2 = rectOutcode(x2, y2, rect, stats);
  if (stats && typeof stats.cmps === 'number') stats.cmps += 1;
  return (c1 & c2) !== 0;
}

/**
 * Возвращает коды концов и общую маску отсечения.
 * Поле reject истинно, если отрезок гарантированно вне прямоугольника.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} rect
 * @param {{cmps: number}} [stats]
 * @returns {{code1: number, code2: number, mask: number, reject: boolean}}
 */
export function segmentOutcodeMask(x1, y1, x2, y2, rect, stats) {
  const code1 = rectOutcode(x1, y1, rect, stats);
  const code2 = rectOutcode(x2, y2, rect, stats);
  const mask = code1 & code2;
  if (stats && typeof stats.cmps === 'number') stats.cmps += 1;
  return { code1, code2, mask, reject: mask !== 0 };
}

/**
 * Строит AABB отрезка.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {{minX: number, minY: number, maxX: number, maxY: number}}
 */
export function segmentAabb(x1, y1, x2, y2) {
  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2),
  };
}

/**
 * Проверяет пересечение двух AABB. Касание считается пересечением.
 *
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} a
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function aabbOverlap(a, b, eps = EPS) {
  return !less(a.maxX, b.minX, eps)
    && !less(b.maxX, a.minX, eps)
    && !less(a.maxY, b.minY, eps)
    && !less(b.maxY, a.minY, eps);
}

/**
 * Проверяет, лежит ли точка внутри AABB или на его границе.
 *
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} aabb
 * @param {number} x
 * @param {number} y
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function aabbContainsPoint(aabb, x, y, eps = EPS) {
  return greaterEq(x, aabb.minX, eps)
    && lessEq(x, aabb.maxX, eps)
    && greaterEq(y, aabb.minY, eps)
    && lessEq(y, aabb.maxY, eps);
}

/**
 * Нормализует прямоугольник: сортирует min/max и проверяет конечность чисел.
 *
 * @param {{minX: number, minY: number, maxX: number, maxY: number}} rect
 * @returns {{minX: number, minY: number, maxX: number, maxY: number}}
 * @throws {TypeError} если прямоугольник или его координаты некорректны
 */
export function normalizeRect(rect) {
  if (!rect || typeof rect !== 'object') {
    throw new TypeError('rect must be an object {minX, minY, maxX, maxY}');
  }
  const { minX, minY, maxX, maxY } = rect;
  if (!isFiniteNumber(minX) || !isFiniteNumber(minY)
    || !isFiniteNumber(maxX) || !isFiniteNumber(maxY)) {
    throw new TypeError('rect coordinates must be finite numbers');
  }
  return {
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
  };
}

/** Псевдоним normalizeRect для AABB-ориентированного кода. */
export const normalizeAabb = normalizeRect;
/** Псевдоним segmentAabb. */
export const aabbOfSegment = segmentAabb;
/** Псевдоним segmentAabb. */
export const segmentBounds = segmentAabb;
/** Псевдоним aabbContainsPoint. */
export const aabbContains = aabbContainsPoint;
