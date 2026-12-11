import {
  EPS,
  nearlyEqual,
  nearlyZero,
  less,
  lessEq,
  greater,
  clamp,
} from './epsilon.js';
import {
  OUT_LEFT,
  OUT_RIGHT,
  OUT_BOTTOM,
  OUT_TOP,
  rectOutcode,
  segmentOutcodeMask,
  segmentAabb,
  aabbOverlap,
  normalizeRect,
} from './aabb.js';
import { createOpStats, mergeOpStats } from './stats.js';

/**
 * Метаданные алгоритмов отсечения отрезка.
 * @type {ReadonlyArray<{id: string, label: string, kind: 'structural'|'parametric'|'midpoint', description: string, complexity: string}>}
 */
export const SEGMENT_ALGORITHMS = Object.freeze([
  Object.freeze({
    id: 'sutherland-cohen',
    label: 'Сазерленд–Коэн',
    kind: 'structural',
    description: 'Коды областей для концов и последовательное отсечение по граням окна.',
    complexity: 'O(1), не более 8 итераций',
  }),
  Object.freeze({
    id: 'liang-barsky',
    label: 'Лианг–Барски',
    kind: 'parametric',
    description: 'Параметрическое отсечение через четыре неравенства p·t ≤ q.',
    complexity: 'O(1), один проход по четырём границам',
  }),
  Object.freeze({
    id: 'cyrus-beck',
    label: 'Сайрус–Бек',
    kind: 'parametric',
    description: 'Отсечение выпуклым многоугольником через внутренние нормали граней.',
    complexity: 'O(1), один проход по четырём граням',
  }),
  Object.freeze({
    id: 'midpoint',
    label: 'Средней точки',
    kind: 'midpoint',
    description: 'Рекурсивное деление отрезка пополам и бисекция границы окна.',
    complexity: 'O(log 1/ε) на каждую границу',
  }),
]);

const PARAM_TOL = 1e-12;
const MERGE_EPS = 1e-9;
const MAX_BISECT = 64;
const MAX_DEPTH = 64;
const MAX_NODES = 8192;

/**
 * Собирает результат отсечения в едином формате.
 *
 * @param {boolean} visible
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {'inside'|'outside'|'clipped'|'degenerate'} reason
 * @param {object} stats
 * @param {{start:number,end:number}} [outcodes]
 * @returns {object}
 */
function makeResult(visible, segments, reason, stats, outcodes) {
  const result = { visible, segments, reason, stats };
  if (outcodes) result.outcodes = outcodes;
  return result;
}

/**
 * Формирует отрезок-точку для вырожденного входа.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} code
 * @param {object} stats
 * @returns {object}
 */
function pointResult(x, y, code, stats) {
  const outcodes = { start: code, end: code };
  if (code === 0) {
    return makeResult(true, [{ x1: x, y1: y, x2: x, y2: y }], 'degenerate', stats, outcodes);
  }
  return makeResult(false, [], 'outside', stats, outcodes);
}

/**
 * Проверяет, что видимый результат стал точкой (например, отрезок касается угла).
 *
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {object} stats
 * @returns {boolean}
 */
function resultIsPoint(ax, ay, bx, by, stats) {
  const dx = bx - ax;
  const dy = by - ay;
  stats.subs += 2;
  stats.cmps += 2;
  return nearlyZero(dx) && nearlyZero(dy);
}

/**
 * Отсечение отрезка алгоритмом Сазерленда–Коэна.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {{visible:boolean,segments:Array,reason:string,stats:object,outcodes:{start:number,end:number}}}
 */
export function clipSutherlandCohen(x1, y1, x2, y2, rect) {
  const r = normalizeRect(rect);
  const stats = createOpStats();

  const dx0 = x2 - x1;
  const dy0 = y2 - y1;
  stats.subs += 2;
  stats.cmps += 2;
  if (nearlyZero(dx0) && nearlyZero(dy0)) {
    const code = rectOutcode(x1, y1, r, stats);
    return pointResult(x1, y1, code, stats);
  }

  let ax = x1;
  let ay = y1;
  let bx = x2;
  let by = y2;
  let code1 = rectOutcode(ax, ay, r, stats);
  let code2 = rectOutcode(bx, by, r, stats);
  const outcodes = { start: code1, end: code2 };
  let clipped = false;

  for (let i = 0; i < 8; i += 1) {
    stats.iterations += 1;
    stats.cmps += 2;
    if ((code1 | code2) === 0) {
      if (!clipped) {
        return makeResult(true, [{ x1: ax, y1: ay, x2: bx, y2: by }], 'inside', stats, outcodes);
      }
      if (resultIsPoint(ax, ay, bx, by, stats)) {
        return makeResult(true, [{ x1: ax, y1: ay, x2: ax, y2: ay }], 'degenerate', stats, outcodes);
      }
      return makeResult(true, [{ x1: ax, y1: ay, x2: bx, y2: by }], 'clipped', stats, outcodes);
    }
    if ((code1 & code2) !== 0) {
      return makeResult(false, [], 'outside', stats, outcodes);
    }

    const out = code1 !== 0 ? code1 : code2;
    const dx = bx - ax;
    const dy = by - ay;
    stats.subs += 2;
    let ix;
    let iy;

    if (out & OUT_TOP) {
      stats.cmps += 1;
      if (nearlyZero(dy)) return makeResult(false, [], 'outside', stats, outcodes);
      const t = (r.maxY - ay) / dy;
      stats.subs += 1;
      stats.divs += 1;
      ix = ax + dx * t;
      stats.muls += 1;
      stats.adds += 1;
      iy = r.maxY;
    } else if (out & OUT_BOTTOM) {
      stats.cmps += 1;
      if (nearlyZero(dy)) return makeResult(false, [], 'outside', stats, outcodes);
      const t = (r.minY - ay) / dy;
      stats.subs += 1;
      stats.divs += 1;
      ix = ax + dx * t;
      stats.muls += 1;
      stats.adds += 1;
      iy = r.minY;
    } else if (out & OUT_RIGHT) {
      stats.cmps += 1;
      if (nearlyZero(dx)) return makeResult(false, [], 'outside', stats, outcodes);
      const t = (r.maxX - ax) / dx;
      stats.subs += 1;
      stats.divs += 1;
      iy = ay + dy * t;
      stats.muls += 1;
      stats.adds += 1;
      ix = r.maxX;
    } else {
      stats.cmps += 1;
      if (nearlyZero(dx)) return makeResult(false, [], 'outside', stats, outcodes);
      const t = (r.minX - ax) / dx;
      stats.subs += 1;
      stats.divs += 1;
      iy = ay + dy * t;
      stats.muls += 1;
      stats.adds += 1;
      ix = r.minX;
    }

    clipped = true;
    if (out === code1) {
      ax = ix;
      ay = iy;
      code1 = rectOutcode(ax, ay, r, stats);
    } else {
      bx = ix;
      by = iy;
      code2 = rectOutcode(bx, by, r, stats);
    }
  }

  return makeResult(false, [], 'outside', stats, outcodes);
}

/**
 * Отсечение отрезка алгоритмом Лианга–Барски.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {{visible:boolean,segments:Array,reason:string,stats:object,outcodes:{start:number,end:number}}}
 */
export function clipLiangBarsky(x1, y1, x2, y2, rect) {
  const r = normalizeRect(rect);
  const stats = createOpStats();
  const dx = x2 - x1;
  const dy = y2 - y1;
  stats.subs += 2;
  stats.cmps += 2;

  const startCode = rectOutcode(x1, y1, r, stats);
  const endCode = rectOutcode(x2, y2, r, stats);
  const outcodes = { start: startCode, end: endCode };

  if (nearlyZero(dx) && nearlyZero(dy)) {
    if (startCode === 0) return pointResult(x1, y1, 0, stats);
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.minX, r.maxX - x1, y1 - r.minY, r.maxY - y1];
  stats.subs += 4;

  let t0 = 0;
  let t1 = 1;

  for (let i = 0; i < 4; i += 1) {
    stats.iterations += 1;
    stats.cmps += 1;
    if (nearlyZero(p[i])) {
      stats.cmps += 1;
      if (less(q[i], 0)) return makeResult(false, [], 'outside', stats, outcodes);
      continue;
    }

    const t = q[i] / p[i];
    stats.divs += 1;
    stats.cmps += 1;
    if (less(p[i], 0)) {
      stats.cmps += 1;
      if (greater(t, t0)) t0 = t;
    } else {
      stats.cmps += 1;
      if (less(t, t1)) t1 = t;
    }
    stats.cmps += 1;
    if (greater(t0, t1)) return makeResult(false, [], 'outside', stats, outcodes);
  }

  const nx1 = x1 + t0 * dx;
  const ny1 = y1 + t0 * dy;
  const nx2 = x1 + t1 * dx;
  const ny2 = y1 + t1 * dy;
  stats.muls += 2;
  stats.adds += 2;

  if (resultIsPoint(nx1, ny1, nx2, ny2, stats)) {
    return makeResult(true, [{ x1: nx1, y1: ny1, x2: nx1, y2: ny1 }], 'degenerate', stats, outcodes);
  }

  const reason = (startCode === 0 && endCode === 0) ? 'inside' : 'clipped';
  return makeResult(true, [{ x1: nx1, y1: ny1, x2: nx2, y2: ny2 }], reason, stats, outcodes);
}

/**
 * Отсечение отрезка алгоритмом Сайруса–Бека.
 * Окно рассматривается как выпуклый многоугольник с внутренними нормалями.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {{visible:boolean,segments:Array,reason:string,stats:object,outcodes:{start:number,end:number}}}
 */
export function clipCyrusBeck(x1, y1, x2, y2, rect) {
  const r = normalizeRect(rect);
  const stats = createOpStats();
  const dx = x2 - x1;
  const dy = y2 - y1;
  stats.subs += 2;
  stats.cmps += 2;

  const startCode = rectOutcode(x1, y1, r, stats);
  const endCode = rectOutcode(x2, y2, r, stats);
  const outcodes = { start: startCode, end: endCode };

  if (nearlyZero(dx) && nearlyZero(dy)) {
    if (startCode === 0) return pointResult(x1, y1, 0, stats);
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  const edges = [
    { nx: 1, ny: 0, ex: r.minX, ey: r.minY },
    { nx: -1, ny: 0, ex: r.maxX, ey: r.minY },
    { nx: 0, ny: 1, ex: r.minX, ey: r.minY },
    { nx: 0, ny: -1, ex: r.minX, ey: r.maxY },
  ];

  let t0 = 0;
  let t1 = 1;

  for (let i = 0; i < 4; i += 1) {
    const edge = edges[i];
    stats.iterations += 1;
    stats.muls += 2;
    stats.adds += 1;
    const p = edge.nx * dx + edge.ny * dy;
    stats.subs += 2;
    stats.muls += 2;
    stats.adds += 1;
    const q = edge.nx * (x1 - edge.ex) + edge.ny * (y1 - edge.ey);

    stats.cmps += 1;
    if (nearlyZero(p)) {
      stats.cmps += 1;
      if (less(q, 0)) return makeResult(false, [], 'outside', stats, outcodes);
      continue;
    }

    const t = -q / p;
    stats.divs += 1;
    stats.cmps += 1;
    if (greater(p, 0)) {
      stats.cmps += 1;
      if (greater(t, t0)) t0 = t;
    } else {
      stats.cmps += 1;
      if (less(t, t1)) t1 = t;
    }
    stats.cmps += 1;
    if (greater(t0, t1)) return makeResult(false, [], 'outside', stats, outcodes);
  }

  const nx1 = x1 + t0 * dx;
  const ny1 = y1 + t0 * dy;
  const nx2 = x1 + t1 * dx;
  const ny2 = y1 + t1 * dy;
  stats.muls += 2;
  stats.adds += 2;

  if (resultIsPoint(nx1, ny1, nx2, ny2, stats)) {
    return makeResult(true, [{ x1: nx1, y1: ny1, x2: nx1, y2: ny1 }], 'degenerate', stats, outcodes);
  }

  const reason = (startCode === 0 && endCode === 0) ? 'inside' : 'clipped';
  return makeResult(true, [{ x1: nx1, y1: ny1, x2: nx2, y2: ny2 }], reason, stats, outcodes);
}

/**
 * Отсечение отрезка методом средней точки.
 * Используются коды областей, рекурсивное деление и бисекция границы.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {{visible:boolean,segments:Array,reason:string,stats:object,outcodes:{start:number,end:number}}}
 */
export function clipMidpoint(x1, y1, x2, y2, rect) {
  const r = normalizeRect(rect);
  const stats = createOpStats();
  const dx = x2 - x1;
  const dy = y2 - y1;
  stats.subs += 2;
  stats.cmps += 2;

  const startCode = rectOutcode(x1, y1, r, stats);
  const endCode = rectOutcode(x2, y2, r, stats);
  const outcodes = { start: startCode, end: endCode };

  if (nearlyZero(dx) && nearlyZero(dy)) {
    if (startCode === 0) return pointResult(x1, y1, 0, stats);
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  stats.cmps += 2;
  if (startCode === 0 && endCode === 0) {
    return makeResult(true, [{ x1, y1, x2, y2 }], 'inside', stats, outcodes);
  }
  if ((startCode & endCode) !== 0) {
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  stats.cmps += 1;
  if (!aabbOverlap(segmentAabb(x1, y1, x2, y2), r)) {
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  const pointAt = (t) => {
    stats.muls += 2;
    stats.adds += 2;
    return { x: x1 + t * dx, y: y1 + t * dy };
  };

  const refineClippedPoint = (point, t) => {
    const margin = EPS * 4;
    let bestPoint = null;
    let bestDelta = Infinity;
    const consider = (axis, bound) => {
      const delta = axis === 'x' ? dx : dy;
      stats.cmps += 1;
      if (nearlyZero(delta, PARAM_TOL)) return;
      const origin = axis === 'x' ? x1 : y1;
      const tEdge = (bound - origin) / delta;
      stats.divs += 1;
      stats.cmps += 2;
      if (tEdge < -PARAM_TOL || tEdge > 1 + PARAM_TOL) return;
      const ex = axis === 'x' ? bound : x1 + tEdge * dx;
      const ey = axis === 'x' ? y1 + tEdge * dy : bound;
      stats.muls += 2;
      stats.adds += 2;
      stats.cmps += 4;
      if (ex < r.minX - EPS || ex > r.maxX + EPS
        || ey < r.minY - EPS || ey > r.maxY + EPS) return;
      const d = Math.abs(tEdge - t);
      stats.subs += 1;
      if (d < bestDelta) {
        bestDelta = d;
        bestPoint = { x: ex, y: ey };
      }
    };
    stats.cmps += 2;
    if (point.x <= r.minX + margin) consider('x', r.minX);
    stats.cmps += 2;
    if (point.x >= r.maxX - margin) consider('x', r.maxX);
    stats.cmps += 2;
    if (point.y <= r.minY + margin) consider('y', r.minY);
    stats.cmps += 2;
    if (point.y >= r.maxY - margin) consider('y', r.maxY);
    if (bestPoint) return bestPoint;
    return { x: clamp(point.x, r.minX, r.maxX), y: clamp(point.y, r.minY, r.maxY) };
  };

  const intervals = [];
  let nodes = 0;

  const bisect = (insideT, outsideT) => {
    let lo = insideT;
    let hi = outsideT;
    for (let i = 0; i < MAX_BISECT; i += 1) {
      stats.iterations += 1;
      const mid = (lo + hi) / 2;
      stats.adds += 1;
      stats.divs += 1;
      const p = pointAt(mid);
      const code = rectOutcode(p.x, p.y, r, stats);
      if (code === 0) lo = mid;
      else hi = mid;
      stats.cmps += 1;
      if (Math.abs(hi - lo) <= PARAM_TOL) break;
    }
    stats.adds += 1;
    stats.divs += 1;
    return (lo + hi) / 2;
  };

  const subdivide = (ta, pa, ca, tb, pb, cb, depth) => {
    nodes += 1;
    stats.iterations += 1;
    if (nodes > MAX_NODES || depth > MAX_DEPTH) return;

    stats.cmps += 2;
    if (ca === 0 && cb === 0) {
      intervals.push([ta, tb]);
      return;
    }
    if ((ca & cb) !== 0) return;

    if (ca === 0 || cb === 0) {
      if (ca === 0) {
        const t = bisect(ta, tb);
        intervals.push([ta, t]);
      } else {
        const t = bisect(tb, ta);
        intervals.push([t, tb]);
      }
      return;
    }

    const tm = (ta + tb) / 2;
    stats.adds += 1;
    stats.divs += 1;
    const pm = pointAt(tm);
    const cm = rectOutcode(pm.x, pm.y, r, stats);

    stats.cmps += 2;
    if (aabbOverlap(segmentAabb(pa.x, pa.y, pm.x, pm.y), r)) {
      subdivide(ta, pa, ca, tm, pm, cm, depth + 1);
    }
    if (aabbOverlap(segmentAabb(pm.x, pm.y, pb.x, pb.y), r)) {
      subdivide(tm, pm, cm, tb, pb, cb, depth + 1);
    }
  };

  subdivide(0, { x: x1, y: y1 }, startCode, 1, { x: x2, y: y2 }, endCode, 0);

  if (intervals.length === 0) {
    return makeResult(false, [], 'outside', stats, outcodes);
  }

  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (let i = 0; i < intervals.length; i += 1) {
    const part = intervals[i];
    if (merged.length === 0) {
      merged.push([part[0], part[1]]);
      continue;
    }
    const last = merged[merged.length - 1];
    stats.cmps += 1;
    if (lessEq(part[0], last[1], MERGE_EPS)) {
      stats.cmps += 1;
      if (part[1] > last[1]) last[1] = part[1];
    } else {
      merged.push([part[0], part[1]]);
    }
  }

  let best = merged[0];
  for (let i = 1; i < merged.length; i += 1) {
    stats.cmps += 1;
    if ((merged[i][1] - merged[i][0]) > (best[1] - best[0])) best = merged[i];
  }

  const t0 = clamp(best[0], 0, 1);
  const t1 = clamp(best[1], 0, 1);
  let p0 = pointAt(t0);
  let p1 = pointAt(t1);
  stats.cmps += 2;
  if (startCode !== 0) p0 = refineClippedPoint(p0, t0);
  if (endCode !== 0) p1 = refineClippedPoint(p1, t1);

  if (resultIsPoint(p0.x, p0.y, p1.x, p1.y, stats)) {
    return makeResult(true, [{ x1: p0.x, y1: p0.y, x2: p0.x, y2: p0.y }], 'degenerate', stats, outcodes);
  }

  return makeResult(
    true,
    [{ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y }],
    'clipped',
    stats,
    outcodes,
  );
}

/**
 * Соответствие идентификатора алгоритма и функции отсечения.
 */
export const SEGMENT_ALGORITHM_MAP = Object.freeze({
  'sutherland-cohen': clipSutherlandCohen,
  'liang-barsky': clipLiangBarsky,
  'cyrus-beck': clipCyrusBeck,
  midpoint: clipMidpoint,
});

/**
 * Универсальный диспетчер отсечения.
 *
 * @param {string} algorithmId
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {{visible:boolean,segments:Array,reason:string,stats:object,outcodes:{start:number,end:number}}}
 * @throws {Error} если алгоритм неизвестен
 */
export function clipSegment(algorithmId, x1, y1, x2, y2, rect) {
  const fn = SEGMENT_ALGORITHM_MAP[algorithmId];
  if (typeof fn !== 'function') {
    throw new Error(`Unknown segment clipping algorithm: ${algorithmId}`);
  }
  return fn(x1, y1, x2, y2, rect);
}

/**
 * Отсекает набор отрезков выбранным алгоритмом.
 * По умолчанию включён быстрый AABB-префильтр; его можно отключить через options.prefilter = false.
 *
 * @param {string} algorithmId
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {{prefilter?: boolean}} [options]
 * @returns {{results:Array, stats:object, visibleCount:number, candidates:number}}
 */
export function clipAllSegments(algorithmId, segments, rect, options = {}) {
  const r = normalizeRect(rect);
  const list = Array.isArray(segments) ? segments : [];
  const prefilter = options.prefilter !== false;
  const results = [];
  const stats = createOpStats();
  let visibleCount = 0;
  let candidates = 0;

  for (let i = 0; i < list.length; i += 1) {
    const seg = list[i];
    if (prefilter) {
      const preStats = createOpStats();
      const mask = segmentOutcodeMask(seg.x1, seg.y1, seg.x2, seg.y2, r, preStats);
      mergeOpStats(stats, preStats);
      if (mask.reject) {
        results.push({
          visible: false,
          segments: [],
          reason: 'outside',
          stats: preStats,
          outcodes: { start: mask.code1, end: mask.code2 },
        });
        continue;
      }
      candidates += 1;
    } else {
      candidates += 1;
    }

    const result = clipSegment(algorithmId, seg.x1, seg.y1, seg.x2, seg.y2, r);
    results.push(result);
    mergeOpStats(stats, result.stats);
    if (result.visible) visibleCount += 1;
  }

  return { results, stats, visibleCount, candidates };
}
