/**
 * Допуск для геометрических сравнений.
 * Все проверки координат выполняются через него, а не через точное ===.
 */
export const EPS = 1e-7;

/**
 * Проверяет равенство двух чисел с допуском.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function nearlyEqual(a, b, eps = EPS) {
  return Math.abs(a - b) <= eps;
}

/**
 * Проверяет, что число близко к нулю.
 *
 * @param {number} a
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function nearlyZero(a, eps = EPS) {
  return Math.abs(a) <= eps;
}

/**
 * Строгое сравнение a < b с допуском.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function less(a, b, eps = EPS) {
  return a < b - eps;
}

/**
 * Нестрогое сравнение a <= b с допуском.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function lessEq(a, b, eps = EPS) {
  return a <= b + eps;
}

/**
 * Строгое сравнение a > b с допуском.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function greater(a, b, eps = EPS) {
  return a > b + eps;
}

/**
 * Нестрогое сравнение a >= b с допуском.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} [eps=EPS]
 * @returns {boolean}
 */
export function greaterEq(a, b, eps = EPS) {
  return a >= b - eps;
}

/**
 * Ограничивает значение диапазоном [min, max].
 * Если границы перепутаны, они меняются местами.
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  let lo = Number(min);
  let hi = Number(max);
  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  const v = Number(value);
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/**
 * Проверяет, что значение является конечным числом.
 *
 * @param {unknown} v
 * @returns {boolean}
 */
export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Возвращает строковый ключ точки, квантованный по eps.
 * Удобен для удаления дубликатов вершин.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} [eps=EPS]
 * @returns {string}
 */
export function pointKey(x, y, eps = EPS) {
  const e = eps > 0 ? eps : EPS;
  const qx = Math.round(x / e);
  const qy = Math.round(y / e);
  return `${qx},${qy}`;
}
