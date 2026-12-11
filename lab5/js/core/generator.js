import { EPS, less, greater } from './epsilon.js';
import { normalizeRect } from './aabb.js';

/** Семя генератора по умолчанию: "LAB5" в ASCII. */
export const DEFAULT_SEED = 0x4c414235;

const TWO_PI = Math.PI * 2;

/**
 * Детерминированный генератор псевдослучайных чисел mulberry32.
 *
 * @param {number} seed
 * @returns {() => number} функция, возвращающая число в [0, 1)
 */
export function createRng(seed) {
  let state = (Number(seed) || 0) >>> 0;
  return function rng() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Выбирает длину отрезка с учётом longBias.
 *
 * @param {() => number} rng
 * @param {number} minLength
 * @param {number} maxLength
 * @param {number} limit максимально допустимая длина
 * @param {number} longBias
 * @returns {number}
 */
function pickLength(rng, minLength, maxLength, limit, longBias) {
  const lo = Math.max(0, Math.min(minLength, maxLength));
  const hi = Math.max(lo, maxLength);
  let desired;
  if (longBias > 0 && rng() < longBias) {
    const base = Math.min(limit, hi);
    desired = base * (0.5 + 0.5 * rng());
  } else {
    desired = lo + rng() * (hi - lo);
  }
  return Math.min(desired, limit);
}

/**
 * Возвращает максимальную длину вдоль направления, помещающуюся в bounds.
 *
 * @param {number} ux
 * @param {number} uy
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} b
 * @returns {number}
 */
function maxLengthAlong(ux, uy, b) {
  const spanX = b.maxX - b.minX;
  const spanY = b.maxY - b.minY;
  let limit = Infinity;
  if (Math.abs(ux) > EPS) limit = Math.min(limit, spanX / Math.abs(ux));
  if (Math.abs(uy) > EPS) limit = Math.min(limit, spanY / Math.abs(uy));
  if (!Number.isFinite(limit)) limit = 0;
  return Math.max(0, limit);
}

/**
 * Строит равномерно распределённый отрезок так, чтобы оба конца были в bounds.
 *
 * @param {() => number} rng
 * @param {object} b
 * @param {number} minLength
 * @param {number} maxLength
 * @param {number} longBias
 * @returns {{x1:number,y1:number,x2:number,y2:number}}
 */
function uniformSegment(rng, b, minLength, maxLength, longBias) {
  const angle = rng() * TWO_PI;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const limit = maxLengthAlong(ux, uy, b);
  const length = pickLength(rng, minLength, maxLength, limit, longBias);

  let xlo = Math.max(b.minX, b.minX - length * ux);
  let xhi = Math.min(b.maxX, b.maxX - length * ux);
  if (greater(xlo, xhi, EPS)) {
    const tmp = xlo;
    xlo = xhi;
    xhi = tmp;
  }
  let ylo = Math.max(b.minY, b.minY - length * uy);
  let yhi = Math.min(b.maxY, b.maxY - length * uy);
  if (greater(ylo, yhi, EPS)) {
    const tmp = ylo;
    ylo = yhi;
    yhi = tmp;
  }

  const x1 = xlo + rng() * (xhi - xlo);
  const y1 = ylo + rng() * (yhi - ylo);
  let x2 = x1 + length * ux;
  let y2 = y1 + length * uy;
  if (less(x2, b.minX, EPS)) x2 = b.minX;
  else if (greater(x2, b.maxX, EPS)) x2 = b.maxX;
  if (less(y2, b.minY, EPS)) y2 = b.minY;
  else if (greater(y2, b.maxY, EPS)) y2 = b.maxY;
  return { x1, y1, x2, y2 };
}

/**
 * Генерирует детерминированный набор случайных отрезков.
 *
 * @param {number} count
 * @param {{seed?:number,bounds?:object,minLength?:number,maxLength?:number,longBias?:number}} [options]
 * @returns {Array<{x1:number,y1:number,x2:number,y2:number}>}
 */
export function generateSegments(count, options = {}) {
  const n = Number.isInteger(count) && count > 0 ? count : 0;
  const rng = createRng(options.seed === undefined ? DEFAULT_SEED : options.seed);
  const b = normalizeRect(options.bounds || {
    minX: 0, minY: 0, maxX: 1000, maxY: 1000,
  });
  const minLength = Number.isFinite(options.minLength) ? options.minLength : 4;
  const maxLength = Number.isFinite(options.maxLength) ? options.maxLength : 40;
  const longBias = Number.isFinite(options.longBias)
    ? Math.max(0, Math.min(1, options.longBias))
    : 0;

  const segments = new Array(n);
  for (let i = 0; i < n; i += 1) {
    segments[i] = uniformSegment(rng, b, minLength, maxLength, longBias);
  }
  return segments;
}

/**
 * Стандартное нормальное число через преобразование Бокса—Мюллера.
 *
 * @param {() => number} rng
 * @returns {number}
 */
function gaussian(rng) {
  let u = rng();
  while (u <= EPS) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TWO_PI * v);
}

/**
 * Генерирует отрезки, сгруппированные в несколько гауссовых кластеров.
 * Детерминированно зависит от seed.
 *
 * @param {number} count
 * @param {{seed?:number,bounds?:object,clusters?:number,clusterSpread?:number,minLength?:number,maxLength?:number,longBias?:number}} [options]
 * @returns {Array<{x1:number,y1:number,x2:number,y2:number}>}
 */
export function generateClusteredSegments(count, options = {}) {
  const n = Number.isInteger(count) && count > 0 ? count : 0;
  const rng = createRng(options.seed === undefined ? DEFAULT_SEED : options.seed);
  const b = normalizeRect(options.bounds || {
    minX: 0, minY: 0, maxX: 1000, maxY: 1000,
  });
  const minLength = Number.isFinite(options.minLength) ? options.minLength : 4;
  const maxLength = Number.isFinite(options.maxLength) ? options.maxLength : 40;
  const longBias = Number.isFinite(options.longBias)
    ? Math.max(0, Math.min(1, options.longBias))
    : 0;
  const clusterCount = Number.isInteger(options.clusters) && options.clusters > 0
    ? options.clusters
    : 8;
  const spread = Number.isFinite(options.clusterSpread)
    ? Math.max(EPS, options.clusterSpread)
    : 0.08;

  const spanX = b.maxX - b.minX;
  const spanY = b.maxY - b.minY;
  const sigma = spread * Math.min(spanX, spanY);

  const centers = new Array(clusterCount);
  for (let i = 0; i < clusterCount; i += 1) {
    centers[i] = {
      x: b.minX + rng() * spanX,
      y: b.minY + rng() * spanY,
    };
  }

  const segments = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const center = centers[Math.floor(rng() * clusterCount)];
    let x1 = center.x + gaussian(rng) * sigma;
    let y1 = center.y + gaussian(rng) * sigma;
    if (less(x1, b.minX, EPS)) x1 = b.minX;
    else if (greater(x1, b.maxX, EPS)) x1 = b.maxX;
    if (less(y1, b.minY, EPS)) y1 = b.minY;
    else if (greater(y1, b.maxY, EPS)) y1 = b.maxY;

    const angle = rng() * TWO_PI;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    let limit = Infinity;
    if (ux > EPS) limit = Math.min(limit, (b.maxX - x1) / ux);
    else if (ux < -EPS) limit = Math.min(limit, (b.minX - x1) / ux);
    if (uy > EPS) limit = Math.min(limit, (b.maxY - y1) / uy);
    else if (uy < -EPS) limit = Math.min(limit, (b.minY - y1) / uy);
    if (!Number.isFinite(limit)) limit = 0;
    limit = Math.max(0, limit);

    const length = pickLength(rng, minLength, maxLength, limit, longBias);
    let x2 = x1 + length * ux;
    let y2 = y1 + length * uy;
    if (less(x2, b.minX, EPS)) x2 = b.minX;
    else if (greater(x2, b.maxX, EPS)) x2 = b.maxX;
    if (less(y2, b.minY, EPS)) y2 = b.minY;
    else if (greater(y2, b.maxY, EPS)) y2 = b.maxY;

    segments[i] = { x1, y1, x2, y2 };
  }
  return segments;
}
