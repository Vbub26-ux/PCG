/**
 * Отсечение многоугольников прямоугольником (лабораторная 5, core).
 *
 * Модуль не зависит от DOM и сторонних библиотек. Поддерживаются три
 * алгоритма:
 *   - Sutherland–Hodgman (4 отсекающие плоскости, простой и предсказуемый,
 *     но для невыпуклого субъекта может давать вырожденные соединительные
 *     рёбра);
 *   - Greiner–Hormann (общий алгоритм с двусвязными списками, умеет
 *     возвращать несколько несвязных компонент и дырки);
 *   - Уайлер–Атертон (двусвязные списки с чередующимся обходом, см.
 *     weilerAtherton.js).
 *
 * Семантика заливки — even-odd: несколько входных контуров считаются
 * чередующимися областями, ориентация контуров не используется для
 * определения дырок. Все выходные контуры возвращаются, рендерер должен
 * рисовать их через ctx.fill('evenodd').
 */

import {
  EPS,
  nearlyEqual,
  nearlyZero,
  less,
  lessEq,
  greater,
  greaterEq,
  clamp,
  pointKey,
} from './epsilon.js';
import { createOpStats, mergeOpStats, bumpStat } from './stats.js';
import { clipPolygonWeilerAtherton } from './weilerAtherton.js';

/** Метаданные алгоритмов для UI. */
export const POLYGON_ALGORITHMS = Object.freeze([
  Object.freeze({
    id: 'sutherland-hodgman',
    label: 'Sutherland–Hodgman',
    description:
      'Классическое отсечение выпуклым окном по четырём полуплоскостям. '
      + 'Устойчиво к любым входным контурам, но у невыпуклых фигур может '
      + 'оставлять вырожденные соединительные рёбра.',
    kind: 'convex-window',
  }),
  Object.freeze({
    id: 'greiner-hormann',
    label: 'Greiner–Hormann',
    description:
      'Отсечение произвольного (в том числе невыпуклого и самопересекающегося) '
      + 'субъекта прямоугольником с построением списков пересечений. '
      + 'Возвращает несколько компонент и сохраняет even-odd дырки.',
    kind: 'general',
  }),
  Object.freeze({
    id: 'weiler-atherton',
    label: 'Уайлер–Атертон',
    description:
      'Отсечение произвольного невыпуклого субъекта прямоугольником через '
      + 'двусвязные списки вершин и пересечений с чередующимся обходом '
      + 'внутри окна и внутри субъекта. Возвращает несколько компонент '
      + 'и сохраняет even-odd дырки.',
    kind: 'general',
  }),
]);

const ALIASES = new Map([
  ['sutherland-hodgman', 'sutherland-hodgman'],
  ['sutherland_hodgman', 'sutherland-hodgman'],
  ['sh', 'sutherland-hodgman'],
  ['greiner-hormann', 'greiner-hormann'],
  ['greiner_hormann', 'greiner-hormann'],
  ['gh', 'greiner-hormann'],
  ['weiler-atherton', 'weiler-atherton'],
  ['weiler_atherton', 'weiler-atherton'],
  ['wa', 'weiler-atherton'],
]);

/* ------------------------------------------------------------------ */
/* Небольшие геометрические примитивы со счётчиками операций.          */
/* ------------------------------------------------------------------ */

function cross2(ax, ay, bx, by, stats) {
  if (stats) {
    stats.muls += 2;
    stats.subs += 1;
  }
  return ax * by - ay * bx;
}

function dot2(ax, ay, bx, by, stats) {
  if (stats) {
    stats.muls += 2;
    stats.adds += 1;
  }
  return ax * bx + ay * by;
}

function distance(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

function clonePoint(p) {
  return { x: p.x, y: p.y };
}

function isFinitePoint(p) {
  return p && typeof p.x === 'number' && typeof p.y === 'number'
    && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Дважды ориентированная площадь (shoelace). */
function signedArea2(points, stats) {
  let sum = 0;
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (stats) {
      stats.muls += 2;
      stats.subs += 1;
    }
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/**
 * Ориентированная площадь контура (shoelace).
 * Положительная — CCW, отрицательная — CW, в системе координат с осью Y вверх.
 */
export function polygonArea(points, stats) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  return signedArea2(points, stats) / 2;
}

/** Возвращает новый контур с желаемой ориентацией (+1 CCW, -1 CW). */
export function ensureOrientation(points, desired) {
  const loop = Array.isArray(points) ? points.map(clonePoint) : [];
  if (loop.length < 3) return loop;
  const area = polygonArea(loop);
  const current = area >= 0 ? 1 : -1;
  if (desired === 0 || area === 0) return loop;
  return current === (desired < 0 ? -1 : 1) ? loop : loop.reverse();
}

/** Расстояние от точки до прямей a–b (без деления на длину). */
function lineDistanceExceeds(p, a, b, eps) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= eps) return false;
  const dist = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
  return dist > eps;
}

/** Лежит ли точка на отрезке a–b с допуском eps. */
function pointOnSegment(p, a, b, eps) {
  if (lineDistanceExceeds(p, a, b, eps)) return false;
  return p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps
    && p.y >= Math.min(a.y, b.y) - eps && p.y <= Math.max(a.y, b.y) + eps;
}

/**
 * Удаляет последовательные дубликаты и избыточные коллинеарные вершины.
 * Возвращает новый массив точек. Замыкающая точка (равная первой) удаляется.
 */
export function cleanLoop(points, eps = EPS) {
  if (!Array.isArray(points)) return [];
  let pts = [];
  for (const raw of points) {
    if (!isFinitePoint(raw)) continue;
    const p = { x: raw.x, y: raw.y };
    if (pts.length === 0) {
      pts.push(p);
      continue;
    }
    const last = pts[pts.length - 1];
    if (!nearlyEqual(last.x, p.x, eps) || !nearlyEqual(last.y, p.y, eps)) {
      pts.push(p);
    }
  }
  while (pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (nearlyEqual(first.x, last.x, eps) && nearlyEqual(first.y, last.y, eps)) {
      pts.pop();
    } else {
      break;
    }
  }
  if (pts.length < 3) return pts;

  let changed = true;
  let guard = 0;
  while (changed && pts.length >= 3 && guard < pts.length * 2 + 4) {
    changed = false;
    guard += 1;
    const keep = [];
    const n = pts.length;
    for (let i = 0; i < n; i += 1) {
      const prev = pts[(i + n - 1) % n];
      const cur = pts[i];
      const next = pts[(i + 1) % n];
      const v1x = cur.x - prev.x;
      const v1y = cur.y - prev.y;
      const v2x = next.x - cur.x;
      const v2y = next.y - cur.y;
      const sameDirection = v1x * v2x + v1y * v2y > 0;
      const collinear = !lineDistanceExceeds(cur, prev, next, eps);
      if (collinear && sameDirection) {
        changed = true;
        continue;
      }
      keep.push(cur);
    }
    pts = keep;
  }
  return pts;
}

/**
 * Проверяет, содержит ли контур самопересечения (включая самокасания
 * несмежных рёбер и коллинеарные наложения). Такие контуры не раскладываются
 * на простые циклы в рамках Greiner–Hormann и Уайлера–Атертона, поэтому
 * вызывающий код применяет безопасный запасной вариант.
 *
 * @param {Array<{x:number,y:number}>} points
 * @param {number} [eps=EPS]
 * @param {object|null} [stats]
 * @returns {boolean}
 */
export function loopHasSelfIntersection(points, eps = EPS, stats = null) {
  if (!Array.isArray(points)) return false;
  const n = points.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 1; j < n; j += 1) {
      // Смежные рёбра делят вершину и не считаются самопересечением.
      if (j === i) continue;
      if (j === (i + 1) % n) continue;
      if ((j + 1) % n === i) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (segmentSegmentIntersections(a, b, c, d, eps, stats).length > 0) {
        return true;
      }
    }
  }
  return false;
}

/** CCW-контур прямоугольника: (minX,minY) → (maxX,minY) → (maxX,maxY) → (minX,maxY). */
export function rectLoop(rect) {
  return [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];
}

/** Точка внутри прямоугольника или на границе. */
function insideRectPoint(p, rect, eps, stats) {
  if (stats) stats.cmps += 4;
  return greaterEq(p.x, rect.minX, eps) && lessEq(p.x, rect.maxX, eps)
    && greaterEq(p.y, rect.minY, eps) && lessEq(p.y, rect.maxY, eps);
}

/**
 * Классификация точки для одного контура методом трассировки луча.
 * Возвращает { inside, boundary }. Граница считается принадлежащей контуру.
 */
function pointInLoopDetail(point, loop, eps, stats) {
  let inside = false;
  const n = loop.length;
  if (n < 3) return { inside: false, boundary: false };
  for (let i = 0; i < n; i += 1) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    if (stats) stats.iterations += 1;
    if (pointOnSegment(point, a, b, eps)) {
      return { inside: true, boundary: true };
    }
    const aAbove = greater(a.y, point.y, eps);
    const bAbove = greater(b.y, point.y, eps);
    if (aAbove !== bAbove) {
      if (stats) stats.cmps += 1;
      const dy = b.y - a.y;
      if (nearlyZero(dy, eps)) continue;
      const t = (point.y - a.y) / dy;
      const xInt = a.x + t * (b.x - a.x);
      if (stats) {
        stats.divs += 1;
        stats.muls += 1;
        stats.adds += 1;
        stats.subs += 1;
      }
      if (greater(xInt, point.x, eps)) {
        inside = !inside;
      } else if (nearlyEqual(xInt, point.x, eps)) {
        return { inside: true, boundary: true };
      }
    }
  }
  return { inside, boundary: false };
}

/**
 * Even-odd принадлежность точки набору контуров.
 * Граница любого контура считается «внутри».
 */
export function pointInPolygonEvenOdd(point, loops, eps = EPS) {
  if (!Array.isArray(loops)) return false;
  let inside = false;
  for (const loop of loops) {
    if (!Array.isArray(loop) || loop.length < 3) continue;
    const detail = pointInLoopDetail(point, loop, eps, null);
    if (detail.boundary) return true;
    if (detail.inside) inside = !inside;
  }
  return inside;
}

/** Суммарная ориентированная площадь набора контуров (дырки вычитаются). */
export function loopsTotalArea(loops) {
  if (!Array.isArray(loops)) return 0;
  let total = 0;
  for (const item of loops) {
    const points = Array.isArray(item) ? item : item && item.points;
    if (Array.isArray(points)) total += polygonArea(points);
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Пересечения отрезков.                                               */
/* ------------------------------------------------------------------ */

function pushUniquePoint(list, p, eps) {
  const key = pointKey(p.x, p.y, eps);
  for (const q of list) {
    if (pointKey(q.x, q.y, eps) === key) return;
  }
  list.push({ x: p.x, y: p.y });
}

/**
 * Пересечения двух отрезков, включая касания концами и коллинеарные
 * наложения. Возвращает массив точек (обычно 0, 1 или 2).
 */
function segmentSegmentIntersections(a, b, c, d, eps, stats) {
  const result = [];
  if (stats) stats.iterations += 1;
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const qx = c.x - a.x;
  const qy = c.y - a.y;
  if (stats) stats.subs += 4;

  const lenR = Math.hypot(rx, ry);
  const lenS = Math.hypot(sx, sy);
  if (lenR <= eps || lenS <= eps) return result;

  const rxs = cross2(rx, ry, sx, sy, stats);
  const qpr = cross2(qx, qy, rx, ry, stats);
  const angleTol = eps * lenR * lenS;
  const lineTol = eps * lenR;

  if (!lessEq(Math.abs(rxs), angleTol, 0)) {
    const qps = cross2(qx, qy, sx, sy, stats);
    const t = qps / rxs;
    const u = qpr / rxs;
    if (stats) {
      stats.divs += 2;
      stats.cmps += 4;
    }
    const tTol = eps / Math.max(1, lenR);
    const uTol = eps / Math.max(1, lenS);
    if (t >= -tTol && t <= 1 + tTol && u >= -uTol && u <= 1 + uTol) {
      const tt = clamp(t, 0, 1);
      const p = { x: a.x + tt * rx, y: a.y + tt * ry };
      if (stats) {
        stats.muls += 2;
        stats.adds += 2;
      }
      result.push(p);
    }
    return result;
  }

  // Параллельны. Если не коллинеарны — пересечений нет.
  if (greater(Math.abs(qpr), lineTol, 0)) return result;

  const rr = dot2(rx, ry, rx, ry, stats);
  const ss = dot2(sx, sy, sx, sy, stats);
  if (rr <= eps * eps || ss <= eps * eps) return result;

  const projTol = eps / Math.max(1, lenR);
  for (const p of [c, d]) {
    const t = dot2(p.x - a.x, p.y - a.y, rx, ry, stats) / rr;
    if (stats) stats.divs += 1;
    if (t >= -projTol && t <= 1 + projTol) {
      const tt = clamp(t, 0, 1);
      pushUniquePoint(result, { x: a.x + tt * rx, y: a.y + tt * ry }, eps);
    }
  }
  const projTolS = eps / Math.max(1, lenS);
  for (const p of [a, b]) {
    const u = dot2(p.x - c.x, p.y - c.y, sx, sy, stats) / ss;
    if (stats) stats.divs += 1;
    if (u >= -projTolS && u <= 1 + projTolS) {
      pushUniquePoint(result, p, eps);
    }
  }
  return result;
}

function paramOnSegment(a, b, p, stats) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dot2(dx, dy, dx, dy, stats);
  if (len2 <= EPS * EPS) return 0;
  const t = dot2(p.x - a.x, p.y - a.y, dx, dy, stats) / len2;
  if (stats) stats.divs += 1;
  return clamp(t, 0, 1);
}

/**
 * Проверяет, пересекается ли набор even-odd контуров с прямоугольником.
 * Касание границы считается пересечением.
 */
export function polygonsOverlapRect(loops, rect, eps = EPS) {
  if (!Array.isArray(loops)) return false;
  const rectPts = rectLoop(rect);
  for (const loop of loops) {
    if (!Array.isArray(loop) || loop.length < 1) continue;
    for (const p of loop) {
      if (insideRectPoint(p, rect, eps, null)) return true;
    }
    for (const c of rectPts) {
      if (pointInPolygonEvenOdd(c, [loop], eps)) return true;
    }
    for (let i = 0; i < loop.length; i += 1) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      for (let j = 0; j < 4; j += 1) {
        const c = rectPts[j];
        const d = rectPts[(j + 1) % 4];
        if (segmentSegmentIntersections(a, b, c, d, eps, null).length > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Результат и общие утилиты.                                          */
/* ------------------------------------------------------------------ */

function makeLoopResult(points) {
  const area = polygonArea(points);
  const orientation = area >= 0 ? 1 : -1;
  return {
    points: points.map(clonePoint),
    area,
    isHole: orientation === -1,
    orientation,
  };
}

function emptyResult(algorithm, notes) {
  return {
    loops: [],
    stats: createOpStats(),
    algorithm,
    notes: notes || [],
  };
}

/* ------------------------------------------------------------------ */
/* Sutherland–Hodgman.                                                 */
/* ------------------------------------------------------------------ */

function shInside(p, edge, eps, stats) {
  if (stats) stats.cmps += 1;
  switch (edge.axis) {
    case 'x':
      return edge.keepGreater ? greaterEq(p.x, edge.bound, eps) : lessEq(p.x, edge.bound, eps);
    case 'y':
      return edge.keepGreater ? greaterEq(p.y, edge.bound, eps) : lessEq(p.y, edge.bound, eps);
    default:
      return false;
  }
}

function shIntersect(prev, cur, edge, eps, stats) {
  if (edge.axis === 'x') {
    const denom = cur.x - prev.x;
    if (nearlyZero(denom, eps)) return null;
    const t = clamp((edge.bound - prev.x) / denom, 0, 1);
    if (stats) {
      stats.subs += 1;
      stats.divs += 1;
      stats.muls += 1;
      stats.adds += 1;
    }
    return { x: edge.bound, y: prev.y + t * (cur.y - prev.y) };
  }
  const denom = cur.y - prev.y;
  if (nearlyZero(denom, eps)) return null;
  const t = clamp((edge.bound - prev.y) / denom, 0, 1);
  if (stats) {
    stats.subs += 1;
    stats.divs += 1;
    stats.muls += 1;
    stats.adds += 1;
  }
  return { x: prev.x + t * (cur.x - prev.x), y: edge.bound };
}

function shClipAgainstEdge(points, edge, eps, stats) {
  const out = [];
  const n = points.length;
  if (n === 0) return out;
  let prev = points[n - 1];
  let prevInside = shInside(prev, edge, eps, stats);
  for (let i = 0; i < n; i += 1) {
    if (stats) stats.iterations += 1;
    const cur = points[i];
    const curInside = shInside(cur, edge, eps, stats);
    if (curInside) {
      if (!prevInside) {
        const p = shIntersect(prev, cur, edge, eps, stats);
        if (p) out.push(p);
      }
      out.push(clonePoint(cur));
    } else if (prevInside) {
      const p = shIntersect(prev, cur, edge, eps, stats);
      if (p) out.push(p);
    }
    prev = cur;
    prevInside = curInside;
  }
  return out;
}

/**
 * Отсечение Sutherland–Hodgman.
 *
 * Каждый входной контур обрабатывается независимо. Для невыпуклых контуров
 * результат может содержать вырожденные «мостики» — это известное свойство
 * алгоритма, приемлемое для сравнения с Greiner–Hormann.
 */
export function clipPolygonSutherlandHodgman(subjectLoops, rect, options = {}) {
  const eps = options && typeof options.eps === 'number' ? options.eps : EPS;
  const stats = createOpStats();
  const notes = [];
  const loops = [];

  if (!Array.isArray(subjectLoops)) {
    notes.push('subjectLoops is not an array');
    return { loops, stats, algorithm: 'sutherland-hodgman', notes };
  }

  const edges = [
    { axis: 'x', bound: rect.minX, keepGreater: true, name: 'left' },
    { axis: 'x', bound: rect.maxX, keepGreater: false, name: 'right' },
    { axis: 'y', bound: rect.minY, keepGreater: true, name: 'bottom' },
    { axis: 'y', bound: rect.maxY, keepGreater: false, name: 'top' },
  ];

  for (let li = 0; li < subjectLoops.length; li += 1) {
    const raw = subjectLoops[li];
    if (!Array.isArray(raw)) {
      notes.push(`loop ${li}: skipped, not an array`);
      continue;
    }
    let points = cleanLoop(raw, eps);
    if (points.length < 3) {
      notes.push(`loop ${li}: skipped, fewer than 3 distinct points`);
      continue;
    }
    for (const edge of edges) {
      points = shClipAgainstEdge(points, edge, eps, stats);
      if (points.length === 0) break;
    }
    points = cleanLoop(points, eps);
    if (points.length >= 3) {
      loops.push(makeLoopResult(points));
    } else {
      notes.push(`loop ${li}: empty after clipping`);
    }
  }

  return { loops, stats, algorithm: 'sutherland-hodgman', notes };
}

/* ------------------------------------------------------------------ */
/* Greiner–Hormann.                                                    */
/* ------------------------------------------------------------------ */

function makeNode(x, y, eps, side) {
  return {
    x,
    y,
    key: pointKey(x, y, eps),
    side,
    next: null,
    prev: null,
    isIntersection: false,
    neighbor: null,
  };
}

function linkCircular(nodes) {
  const n = nodes.length;
  for (let i = 0; i < n; i += 1) {
    nodes[i].next = nodes[(i + 1) % n];
    nodes[i].prev = nodes[(i + n - 1) % n];
  }
}

function insertAfter(anchor, node) {
  node.prev = anchor;
  node.next = anchor.next;
  anchor.next.prev = node;
  anchor.next = node;
}

function nodeForwardInsideClip(node, rect, eps, stats) {
  return insideRectPoint(node, rect, eps, stats);
}

function nodeForwardInsideSubject(node, subject, eps, stats) {
  const detail = pointInLoopDetail(node, subject, eps, stats);
  return detail.inside || detail.boundary;
}

/**
 * Середина дуги node -> node.next.
 *
 * Проверять «внутри ли другое тело» по одному концу дуги нельзя: конец может
 * лежать ровно на границе (вершина на ребре окна, коллинеарное наложение) и
 * тогда касание ошибочно принимается за вход внутрь. Середина дуги между
 * соседними пересечениями всегда лежит строго по одну сторону границы и даёт
 * корректную классификацию.
 */
function arcMidpoint(node, stats) {
  if (stats) {
    stats.adds += 2;
    stats.muls += 1;
  }
  return { x: (node.x + node.next.x) / 2, y: (node.y + node.next.y) / 2 };
}

/** Находится ли дуга от данного узла внутри другого полигона. */
function forwardInsideNode(node, rect, subject, eps, stats) {
  const mid = arcMidpoint(node, stats);
  if (node.side === 'subject') {
    return insideRectPoint(mid, rect, eps, stats);
  }
  const detail = pointInLoopDetail(mid, subject, eps, stats);
  return detail.inside || detail.boundary;
}

/**
 * Строит один выходной цикл, начиная с узла-пересечения start.
 *
 * Идём вперёд по текущему списку, пока очередное ребро лежит внутри другого
 * полигона. В точке выхода (ребро уже снаружи, а парное ребро — внутри)
 * переключаемся на парный узел. Такое правило, в отличие от безусловного
 * переключения в каждом пересечении, корректно обрабатывает касания и
 * коллинеарные участки границы прямоугольника.
 */
function traverseGhLoop(start, visited, maxSteps, notes, rect, subject, eps, stats) {
  const out = [];
  let cur = start;
  let first = true;
  let steps = 0;
  // Локальное множество уже пройденных узлов-пересечений. Замыкание цикла
  // возможно не только на стартовом узле, но и на любом ранее пройденном
  // пересечении (например, когда ребро окна целиком совпадает с ребром
  // субъекта и стартовый узел — не первый узел найденного цикла).
  const localSeen = new Set();

  while (true) {
    if (out.length > 0 && cur === start) break;
    if (cur.isIntersection && localSeen.has(cur)) break;
    if (steps > maxSteps) {
      notes.push('GH traversal exceeded step limit (degenerate topology)');
      break;
    }
    steps += 1;
    if (cur.isIntersection) localSeen.add(cur);
    out.push(cur);

    if (cur.isIntersection) {
      visited.add(cur);
      if (cur.neighbor) visited.add(cur.neighbor);
      if (first) {
        first = false;
        cur = cur.next;
        continue;
      }

      if (forwardInsideNode(cur, rect, subject, eps, stats)) {
        cur = cur.next;
        continue;
      }

      const paired = cur.neighbor;
      if (!paired) break;
      visited.add(paired);
      if (paired === start) break;

      if (forwardInsideNode(paired, rect, subject, eps, stats)) {
        cur = paired.next;
        continue;
      }

      // Касание снаружи: продолжать по этой границе не имеет смысла.
      notes.push('GH tangential intersection without a forward inside arc');
      break;
    }
    cur = cur.next;
  }
  return out;
}

/**
 * Отсечение Greiner–Hormann прямоугольным окном (clip = прямоугольник CCW).
 *
 * Ограничения реализации:
 *  - самопересекающиеся контуры не раскладываются на простые циклы; для них
 *    применяется запасной Sutherland–Hodgman с записью в notes;
 *  - совпадающие пересечения в одной точке дедуплицируются по pointKey;
 *  - при патологической вырожденности, если циклы не построены, применяется
 *    запасной Sutherland–Hodgman с записью в notes.
 */
export function clipPolygonGreinerHormann(subjectLoops, rect, options = {}) {
  const eps = options && typeof options.eps === 'number' ? options.eps : EPS;
  const stats = createOpStats();
  const notes = [];
  const outLoops = [];

  if (!Array.isArray(subjectLoops)) {
    notes.push('subjectLoops is not an array');
    return { loops: outLoops, stats, algorithm: 'greiner-hormann', notes };
  }

  const clipPoints = rectLoop(rect);

  for (let li = 0; li < subjectLoops.length; li += 1) {
    const raw = subjectLoops[li];
    if (!Array.isArray(raw)) {
      notes.push(`loop ${li}: skipped, not an array`);
      continue;
    }
    const cleaned = cleanLoop(raw, eps);
    if (cleaned.length < 3) {
      notes.push(`loop ${li}: skipped, fewer than 3 distinct points`);
      continue;
    }

    const originalArea = polygonArea(cleaned);
    const desiredOrientation = originalArea >= 0 ? 1 : -1;

    let allInside = true;
    for (const p of cleaned) {
      stats.iterations += 1;
      if (!insideRectPoint(p, rect, eps, stats)) {
        allInside = false;
        break;
      }
    }
    if (allInside) {
      outLoops.push(makeLoopResult(cleaned));
      continue;
    }

    // Самопересекающийся контур не раскладывается списками GH на простые
    // циклы. Для него безопасно применяем Sutherland–Hodgman: он даёт
    // корректную площадь even-odd области (ценой возможных мостиков).
    if (loopHasSelfIntersection(cleaned, eps, stats)) {
      notes.push(`loop ${li}: self-intersection; using SH fallback`);
      const fallback = clipPolygonSutherlandHodgman([cleaned], rect, { eps });
      mergeOpStats(stats, fallback.stats);
      for (const note of fallback.notes) notes.push(note);
      for (const loop of fallback.loops) outLoops.push(loop);
      continue;
    }

    // Для GH оба полигона должны быть CCW. Ориентация результата будет
    // восстановлена по исходному контуру.
    const subject = desiredOrientation < 0 ? cleaned.slice().reverse() : cleaned.slice();
    const n = subject.length;

    const subjectNodes = subject.map((p) => makeNode(p.x, p.y, eps, 'subject'));
    const clipNodes = clipPoints.map((p) => makeNode(p.x, p.y, eps, 'clip'));
    linkCircular(subjectNodes);
    linkCircular(clipNodes);

    const origSubject = new Map();
    for (const node of subjectNodes) origSubject.set(node.key, node);
    const origClip = new Map();
    for (const node of clipNodes) origClip.set(node.key, node);

    const recordMap = new Map();
    for (let i = 0; i < n; i += 1) {
      const a = subject[i];
      const b = subject[(i + 1) % n];
      for (let j = 0; j < 4; j += 1) {
        const c = clipPoints[j];
        const d = clipPoints[(j + 1) % 4];
        const hits = segmentSegmentIntersections(a, b, c, d, eps, stats);
        for (const p of hits) {
          const key = pointKey(p.x, p.y, eps);
          if (recordMap.has(key)) continue;
          recordMap.set(key, {
            key,
            point: { x: p.x, y: p.y },
            subjectEdge: i,
            clipEdge: j,
            subjectAlpha: paramOnSegment(a, b, p, stats),
            clipAlpha: paramOnSegment(c, d, p, stats),
          });
        }
      }
    }
    const records = Array.from(recordMap.values());

    if (records.length === 0) {
      let rectInside = true;
      for (const c of clipPoints) {
        stats.iterations += 1;
        if (!pointInPolygonEvenOdd(c, [cleaned], eps)) {
          rectInside = false;
          break;
        }
      }
      if (rectInside) {
        outLoops.push(makeLoopResult(clipPoints));
      }
      continue;
    }

    // Вставка новых узлов в список субъекта.
    const subjectByUserEdge = Array.from({ length: n }, () => []);
    for (const rec of records) {
      if (!origSubject.has(rec.key)) subjectByUserEdge[rec.subjectEdge].push(rec);
    }
    const insertedSubject = new Map();
    for (let i = 0; i < n; i += 1) {
      const list = subjectByUserEdge[i];
      list.sort((a, b) => a.subjectAlpha - b.subjectAlpha);
      let anchor = subjectNodes[i];
      for (const rec of list) {
        if (insertedSubject.has(rec.key)) continue;
        const node = makeNode(rec.point.x, rec.point.y, eps, 'subject');
        insertAfter(anchor, node);
        insertedSubject.set(rec.key, node);
        anchor = node;
      }
    }

    // Вставка новых узлов в список клипа.
    const clipByEdge = Array.from({ length: 4 }, () => []);
    for (const rec of records) {
      if (!origClip.has(rec.key)) clipByEdge[rec.clipEdge].push(rec);
    }
    const insertedClip = new Map();
    for (let j = 0; j < 4; j += 1) {
      const list = clipByEdge[j];
      list.sort((a, b) => a.clipAlpha - b.clipAlpha);
      let anchor = clipNodes[j];
      for (const rec of list) {
        if (insertedClip.has(rec.key)) continue;
        const node = makeNode(rec.point.x, rec.point.y, eps, 'clip');
        insertAfter(anchor, node);
        insertedClip.set(rec.key, node);
        anchor = node;
      }
    }

    // Связывание парных пересечений.
    for (const rec of records) {
      const sNode = origSubject.get(rec.key) || insertedSubject.get(rec.key);
      const cNode = origClip.get(rec.key) || insertedClip.get(rec.key);
      if (!sNode || !cNode) continue;
      sNode.isIntersection = true;
      cNode.isIntersection = true;
      if (sNode.neighbor && sNode.neighbor !== cNode) {
        notes.push(`loop ${li}: several intersections collapsed at ${rec.key}`);
        continue;
      }
      sNode.neighbor = cNode;
      cNode.neighbor = sNode;
    }

    const subjectIntersections = subjectNodes.concat(Array.from(insertedSubject.values()))
      .filter((node) => node.isIntersection);

    const visited = new Set();
    const totalNodes = subjectNodes.length + clipNodes.length
      + insertedSubject.size + insertedClip.size;
    const maxSteps = totalNodes * 4 + 16;
    const produced = [];
    const traversalNotesStart = notes.length;

    for (const startSubject of subjectIntersections) {
      if (visited.has(startSubject)) continue;
      if (!startSubject.neighbor) continue;

      let start = null;
      if (nodeForwardInsideClip(startSubject.next, rect, eps, stats)) {
        start = startSubject;
      } else {
        const clipNode = startSubject.neighbor;
        if (nodeForwardInsideSubject(clipNode.next, subject, eps, stats)) {
          start = clipNode;
        }
      }
      if (!start) {
        notes.push(`loop ${li}: degenerate touch at intersection, skipped`);
        visited.add(startSubject);
        visited.add(startSubject.neighbor);
        continue;
      }

      visited.add(startSubject);
      visited.add(startSubject.neighbor);
      const rawLoop = traverseGhLoop(start, visited, maxSteps, notes, rect, subject, eps, stats);
      const points = cleanLoop(rawLoop, eps);
      if (points.length >= 3) {
        produced.push(points);
      } else {
        notes.push(`loop ${li}: degenerate GH component dropped`);
      }
    }

    const traversalFailed = notes.slice(traversalNotesStart)
      .some((note) => note.includes('step limit'));

    if (produced.length === 0 || traversalFailed) {
      notes.push(traversalFailed
        ? `loop ${li}: GH topology degenerate; using SH fallback`
        : `loop ${li}: GH produced no components; using SH fallback`);
      const fallback = clipPolygonSutherlandHodgman([cleaned], rect, { eps });
      mergeOpStats(stats, fallback.stats);
      for (const note of fallback.notes) notes.push(note);
      for (const loop of fallback.loops) outLoops.push(loop);
      continue;
    }

    for (const points of produced) {
      const oriented = originalArea === 0
        ? points
        : ensureOrientation(points, desiredOrientation);
      outLoops.push(makeLoopResult(oriented));
    }
  }

  return { loops: outLoops, stats, algorithm: 'greiner-hormann', notes };
}

/* ------------------------------------------------------------------ */
/* Диспетчер.                                                          */
/* ------------------------------------------------------------------ */

/**
 * Универсальная точка входа.
 * @param {string} algorithmId
 * @param {Array<Array<{x:number,y:number}>>} subjectLoops
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {{eps?:number}} [options]
 */
export function clipPolygon(algorithmId, subjectLoops, rect, options = {}) {
  const id = ALIASES.get(String(algorithmId || '').toLowerCase());
  if (id === 'sutherland-hodgman') {
    return clipPolygonSutherlandHodgman(subjectLoops, rect, options);
  }
  if (id === 'greiner-hormann') {
    return clipPolygonGreinerHormann(subjectLoops, rect, options);
  }
  if (id === 'weiler-atherton') {
    return clipPolygonWeilerAtherton(subjectLoops, rect, options);
  }
  throw new Error(`Unknown polygon clipping algorithm: ${algorithmId}`);
}

export default clipPolygon;
