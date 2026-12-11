/**
 * Отсечение многоугольника прямоугольным окном алгоритмом Уайлера–Атертона
 * (лабораторная 5, core).
 *
 * Субъект может быть невыпуклым и задаваться несколькими контурами (дырки
 * трактуются по правилу even-odd, как и в Greiner–Hormann). Окно — прямоугольник.
 *
 * Реализация строит двусвязные циклические списки вершин и точек пересечения
 * для каждого контура субъекта и для окна, вставляет пересечения в порядке
 * параметра вдоль обоих границ и обходит контуры, чередуя участки, лежащие
 * внутри окна и внутри субъекта. Все сравнения координат выполняются через
 * единый допуск EPS.
 *
 * Формат результата полностью совпадает с функцией Greiner–Hormann:
 * { loops, stats, algorithm: 'weiler-atherton', notes }.
 */

import {
  EPS,
  pointKey,
  clamp,
  lessEq,
  greater,
} from './epsilon.js';
import { createOpStats, mergeOpStats } from './stats.js';
import {
  clipPolygonGreinerHormann,
  cleanLoop,
  rectLoop,
  polygonArea,
  ensureOrientation,
  pointInPolygonEvenOdd,
  loopHasSelfIntersection,
} from './polygonClip.js';

/* ------------------------------------------------------------------ */
/* Геометрические примитивы со счётчиками операций.                    */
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

function clonePoint(p) {
  return { x: p.x, y: p.y };
}

function insideRectPoint(p, rect, eps, stats) {
  if (stats) stats.cmps += 4;
  return p.x >= rect.minX - eps && p.x <= rect.maxX + eps
    && p.y >= rect.minY - eps && p.y <= rect.maxY + eps;
}

function pushUniquePoint(list, p, eps) {
  const key = pointKey(p.x, p.y, eps);
  for (const q of list) {
    if (pointKey(q.x, q.y, eps) === key) return;
  }
  list.push({ x: p.x, y: p.y });
}

/**
 * Пересечения двух отрезков, включая касания концами и коллинеарные
 * наложения. Возвращает 0, 1 или 2 точки.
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
      if (stats) {
        stats.muls += 2;
        stats.adds += 2;
      }
      result.push({ x: a.x + tt * rx, y: a.y + tt * ry });
    }
    return result;
  }

  // Отрезки параллельны. Если не коллинеарны — пересечений нет.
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

/* ------------------------------------------------------------------ */
/* Двусвязные циклические списки.                                      */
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

/* ------------------------------------------------------------------ */
/* Классификация дуг и обход.                                          */
/* ------------------------------------------------------------------ */

/**
 * Середина дуги node -> node.next. Как и в Greiner–Hormann, проверять
 * принадлежность по концу дуги нельзя: конец может лежать на границе.
 */
function arcMidpoint(node, stats) {
  if (stats) {
    stats.adds += 2;
    stats.muls += 1;
  }
  return { x: (node.x + node.next.x) / 2, y: (node.y + node.next.y) / 2 };
}

/**
 * Обход с чередованием: на дуге субъекта проверяем, что она внутри окна,
 * на дуге окна — что она внутри субъекта. В точке, где дуга уходит наружу,
 * переключаемся на парный узел другого списка.
 */
function traverse(start, subject, rect, eps, stats, visited, maxSteps, notes) {
  const out = [];
  const localSeen = new Set();
  let cur = start;
  let first = true;
  let steps = 0;

  const forwardInside = (node) => {
    const mid = arcMidpoint(node, stats);
    if (node.side === 'subject') {
      return insideRectPoint(mid, rect, eps, stats);
    }
    return pointInPolygonEvenOdd(mid, [subject], eps);
  };

  while (true) {
    if (out.length > 0 && cur === start) break;
    if (cur.isIntersection && localSeen.has(cur)) break;
    if (steps > maxSteps) {
      notes.push('WA traversal exceeded step limit (degenerate topology)');
      return null;
    }
    steps += 1;

    if (cur.isIntersection) {
      localSeen.add(cur);
      visited.add(cur);
      if (cur.neighbor) visited.add(cur.neighbor);
    }
    out.push(cur);

    if (!cur.isIntersection) {
      cur = cur.next;
      continue;
    }

    if (first) {
      first = false;
      cur = cur.next;
      continue;
    }

    if (forwardInside(cur)) {
      cur = cur.next;
      continue;
    }

    const paired = cur.neighbor;
    if (!paired) break;
    if (paired === start) break;
    cur = paired.next;
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Результат.                                                          */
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

/* ------------------------------------------------------------------ */
/* Отсечение одного контура.                                           */
/* ------------------------------------------------------------------ */

/**
 * Возвращает массив контуров-точек либо null, если обход не удался и нужен
 * запасной алгоритм.
 */
function clipSingleLoop(cleaned, rect, eps, stats, notes, loopIndex) {
  const originalArea = polygonArea(cleaned);
  const desired = originalArea >= 0 ? 1 : -1;

  let allInside = true;
  for (const p of cleaned) {
    stats.iterations += 1;
    if (!insideRectPoint(p, rect, eps, stats)) {
      allInside = false;
      break;
    }
  }
  if (allInside) {
    return [cleaned.slice()];
  }

  // Самопересекающийся субъект не разложен на простые контуры: надёжнее
  // отдать его запасному алгоритму, чем строить некорректную топологию.
  if (loopHasSelfIntersection(cleaned, eps, stats)) {
    notes.push(`loop ${loopIndex}: WA self-intersection; using GH fallback`);
    return null;
  }

  // WA удобнее выполнять для согласованно ориентированных (CCW) контуров.
  const subject = ensureOrientation(cleaned, 1);
  const clipPoints = rectLoop(rect);
  const n = subject.length;

  // Поиск всех пересечений и дедупликация по pointKey.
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
    // Пересечений нет: либо субъект содержит окно, либо они не пересекаются
    // (случай «субъект внутри окна» обработан выше).
    let rectInside = true;
    for (const c of clipPoints) {
      stats.iterations += 1;
      if (!pointInPolygonEvenOdd(c, [subject], eps)) {
        rectInside = false;
        break;
      }
    }
    if (rectInside) {
      const oriented = ensureOrientation(clipPoints, desired);
      return [oriented];
    }
    return [];
  }

  const subjectNodes = subject.map((p) => makeNode(p.x, p.y, eps, 'subject'));
  const clipNodes = clipPoints.map((p) => makeNode(p.x, p.y, eps, 'clip'));
  linkCircular(subjectNodes);
  linkCircular(clipNodes);

  const origSubject = new Map();
  for (const node of subjectNodes) origSubject.set(node.key, node);
  const origClip = new Map();
  for (const node of clipNodes) origClip.set(node.key, node);

  // Вставка пересечений в список субъекта.
  const subjectByEdge = Array.from({ length: n }, () => []);
  for (const rec of records) {
    if (!origSubject.has(rec.key)) subjectByEdge[rec.subjectEdge].push(rec);
  }
  const insertedSubject = new Map();
  for (let i = 0; i < n; i += 1) {
    const list = subjectByEdge[i];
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

  // Вставка пересечений в список окна.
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
  let pairingFailed = false;
  for (const rec of records) {
    const sNode = origSubject.get(rec.key) || insertedSubject.get(rec.key);
    const cNode = origClip.get(rec.key) || insertedClip.get(rec.key);
    if (!sNode || !cNode) {
      pairingFailed = true;
      continue;
    }
    sNode.isIntersection = true;
    cNode.isIntersection = true;
    if (sNode.neighbor && sNode.neighbor !== cNode) {
      notes.push(`loop ${loopIndex}: WA several intersections collapsed at ${rec.key}`);
      pairingFailed = true;
      continue;
    }
    sNode.neighbor = cNode;
    cNode.neighbor = sNode;
  }
  if (pairingFailed) {
    notes.push(`loop ${loopIndex}: WA pairing incomplete; using GH fallback`);
    return null;
  }

  const subjectIntersections = subjectNodes
    .concat(Array.from(insertedSubject.values()))
    .filter((node) => node.isIntersection);

  const visited = new Set();
  const totalNodes = subjectNodes.length + clipNodes.length
    + insertedSubject.size + insertedClip.size;
  const maxSteps = totalNodes * 4 + 16;
  const produced = [];

  for (const sNode of subjectIntersections) {
    if (visited.has(sNode)) continue;
    const cNode = sNode.neighbor;
    if (!cNode) continue;

    let start = null;
    const sMid = arcMidpoint(sNode, stats);
    if (insideRectPoint(sMid, rect, eps, stats)) {
      start = sNode;
    } else {
      const cMid = arcMidpoint(cNode, stats);
      if (pointInPolygonEvenOdd(cMid, [subject], eps)) {
        start = cNode;
      }
    }

    if (!start) {
      visited.add(sNode);
      visited.add(cNode);
      continue;
    }

    visited.add(sNode);
    visited.add(cNode);
    const rawLoop = traverse(start, subject, rect, eps, stats, visited, maxSteps, notes);
    if (rawLoop === null) {
      return null;
    }
    const points = cleanLoop(rawLoop, eps);
    if (points.length >= 3) {
      produced.push(ensureOrientation(points, desired));
    }
  }

  if (produced.length === 0) {
    notes.push(`loop ${loopIndex}: WA produced no components`);
    return null;
  }
  return produced;
}

/* ------------------------------------------------------------------ */
/* Публичная точка входа.                                              */
/* ------------------------------------------------------------------ */

/**
 * Отсечение набора even-odd контуров прямоугольным окном алгоритмом
 * Уайлера–Атертона.
 *
 * @param {Array<Array<{x:number,y:number}>>} subjectLoops
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {{eps?:number}} [options]
 * @returns {{loops:Array<{points:Array<{x:number,y:number}>,area:number,isHole:boolean,orientation:number}>,stats:{adds:number,subs:number,muls:number,divs:number,cmps:number,iterations:number},algorithm:string,notes:string[]}}
 */
export function clipPolygonWeilerAtherton(subjectLoops, rect, options = {}) {
  const eps = options && typeof options.eps === 'number' ? options.eps : EPS;
  const stats = createOpStats();
  const notes = [];
  const loops = [];

  if (!Array.isArray(subjectLoops)) {
    notes.push('subjectLoops is not an array');
    return { loops, stats, algorithm: 'weiler-atherton', notes };
  }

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

    const result = clipSingleLoop(cleaned, rect, eps, stats, notes, li);
    if (result === null) {
      // Безопасный откат к существующему Greiner–Hormann.
      const fallback = clipPolygonGreinerHormann([cleaned], rect, { eps });
      mergeOpStats(stats, fallback.stats);
      for (const note of fallback.notes) notes.push(note);
      for (const loop of fallback.loops) loops.push(loop);
      continue;
    }

    for (const points of result) {
      const cleanedLoop = cleanLoop(points, eps);
      if (cleanedLoop.length >= 3) {
        loops.push(makeLoopResult(cleanedLoop));
      } else {
        notes.push(`loop ${li}: degenerate WA component dropped`);
      }
    }
  }

  return { loops, stats, algorithm: 'weiler-atherton', notes };
}

export default clipPolygonWeilerAtherton;
