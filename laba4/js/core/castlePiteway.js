import { assertRasterTarget } from './rasterTarget.js';

const TAU = Math.PI * 2;

/**
 * Целочисленный алгоритм средней точки для конического сечения
 * (эллипса) в духе Pitteway (1967), Van Aken и Zingl.
 *
 * Реализована целочисленная форма растеризации эллипса по ограничивающему
 * прямоугольнику из работы Alois Zingl «A Rasterizing Algorithm for
 * Drawing Curves» (2012). Это именно midpoint/conic-подход: решение
 * принимается по знаку целочисленной ошибки, а не по параметрическим
 * sin/cos. Алгоритм устойчив для вытянутых (flat) и высоких (tall)
 * эллипсов, включая радиусы 0 и 1.
 *
 * Точки строятся сразу во всех четырёх квадрантах; центр может быть
 * любым целочисленным растровым пикселем.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} rx
 * @param {number} ry
 * @returns {{plots: number}} число попыток вывода пикселей
 */
export function castlePitewayEllipse(target, cx, cy, rx, ry) {
  assertRasterTarget(target);
  const centerX = Math.round(cx);
  const centerY = Math.round(cy);
  const radiusX = normalizeRadius(rx);
  const radiusY = normalizeRadius(ry);
  return drawEllipseInteger(target, centerX, centerY, radiusX, radiusY, null);
}

/**
 * Дуга того же целочисленного эллипса. Позиции пикселей остаются
 * растровыми; принадлежность дуге проверяется по нормированному углу
 * эллипса atan2((y-cy)/ry, (x-cx)/rx). Углы заданы в радианах,
 * обход — против часовой стрелки. Если end < start, к развёртке
 * добавляется 2π. Развёртка >= 2π даёт полный эллипс.
 *
 * Для вырожденных радиусов (rx = 0 или ry = 0) рисуется полная линия,
 * поскольку нормированный угол эллипса не определён.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} rx
 * @param {number} ry
 * @param {number} startAngle
 * @param {number} endAngle
 * @returns {{plots: number}}
 */
export function castlePitewayArc(target, cx, cy, rx, ry, startAngle, endAngle) {
  assertRasterTarget(target);
  const centerX = Math.round(cx);
  const centerY = Math.round(cy);
  const radiusX = normalizeRadius(rx);
  const radiusY = normalizeRadius(ry);

  if (radiusX === 0 || radiusY === 0) {
    return drawEllipseInteger(target, centerX, centerY, radiusX, radiusY, null);
  }

  let sweep = Number(endAngle) - Number(startAngle);
  if (!Number.isFinite(sweep)) {
    sweep = TAU;
  }
  if (sweep >= TAU) {
    return drawEllipseInteger(target, centerX, centerY, radiusX, radiusY, null);
  }
  if (sweep < 0) sweep += TAU;
  if (sweep >= TAU) {
    return drawEllipseInteger(target, centerX, centerY, radiusX, radiusY, null);
  }

  const start = Number(startAngle);
  const filter = (x, y) => {
    const angle = Math.atan2((y - centerY) / radiusY, (x - centerX) / radiusX);
    let delta = (angle - start) % TAU;
    if (delta < 0) delta += TAU;
    return delta <= sweep + 1e-9;
  };

  return drawEllipseInteger(target, centerX, centerY, radiusX, radiusY, filter);
}

/**
 * Парабола как коническое сечение в целочисленном midpoint-стиле.
 *
 * Метод Pitteway (1967) применим не только к эллипсу, но и к любым
 * каноническим коническим сечениям. Парабола и гипербола — два других
 * невырожденных представителя этого семейства, поэтому они строятся
 * тем же принципом: решение принимается по знаку целочисленной ошибки,
 * вычисленной в середине между двумя кандидатными пикселями.
 *
 * Каноническая парабола (y − cy)² = 4p(x − cx) строится по одному
 * целочисленному шагу на строку; знак ошибки решает, сдвигается ли
 * абсцисса. Обе симметричные ветви выводятся отражением относительно
 * оси, вершина выводится ровно один раз. Кривая неограничена, поэтому
 * обход всегда останавливается по bounds (или по щедрой рамке по
 * умолчанию) и дополнительно клипуется самим target.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx координата вершины по x
 * @param {number} cy координата вершины по y
 * @param {number} p положительный фокальный параметр (пиксели)
 * @param {0|1|2|3} [direction=0] 0 — вправо, 1 — влево, 2 — вверх, 3 — вниз
 * @param {{minX?: number, maxX?: number, minY?: number, maxY?: number}} [bounds]
 * @returns {{plots: number}}
 */
export function castlePitewayParabola(target, cx, cy, p, direction = 0, bounds) {
  assertRasterTarget(target);
  const centerX = Math.round(Number(cx));
  const centerY = Math.round(Number(cy));
  const focal = normalizeRadius(p);
  const dir = normalizeDirection(direction);

  if (focal <= 0) {
    target.setPixel(centerX, centerY, 1);
    return { plots: 1 };
  }

  const box = resolveBounds(bounds, centerX, centerY);
  const alongX = dir === 0 || dir === 1;
  const uLimit = Math.floor(Math.max(
    0,
    alongX
      ? (dir === 0 ? box.maxX - centerX : centerX - box.minX)
      : (dir === 2 ? box.maxY - centerY : centerY - box.minY),
  ));
  const vLimit = Math.floor(Math.max(
    0,
    alongX
      ? Math.min(centerY - box.minY, box.maxY - centerY)
      : Math.min(centerX - box.minX, box.maxX - centerX),
  ));

  const emit = (u, v) => {
    if (dir === 0) return plotMaybe(target, centerX + u, centerY + v, null);
    if (dir === 1) return plotMaybe(target, centerX - u, centerY + v, null);
    if (dir === 2) return plotMaybe(target, centerX + v, centerY + u, null);
    return plotMaybe(target, centerX + v, centerY - u, null);
  };

  let plots = emit(0, 0);
  let u = 0;
  let v = 0;

  // Область 1: вблизи вершины преобладает шаг по y (кривая почти
  // вертикальна), абсцисса подтягивается по целочисленной ошибке.
  let error = 1 - 2 * focal;
  const switchRow = 2 * focal;

  while (v < vLimit && v < switchRow) {
    if (error > 0) {
      u += 1;
      error -= 4 * focal;
    }
    v += 1;
    error += 2 * v + 1;
    if (u > uLimit) break;
    plots += emit(u, v);
    plots += emit(u, -v);
  }

  // Область 2: дальше кривая почти горизонтальна, поэтому шаг идёт
  // по x, а ордината подтягивается по ошибке.
  if (v < vLimit && u < uLimit && v >= switchRow) {
    error = (2 * v + 1) * (2 * v + 1) - 16 * focal * (u + 1);

    while (u < uLimit) {
      if (error < 0) {
        v += 1;
        error += 8 * v;
      }
      u += 1;
      error -= 16 * focal;
      if (v > vLimit) break;
      plots += emit(u, v);
      plots += emit(u, -v);
    }
  }

  return { plots };
}

/**
 * Гипербола как коническое сечение в целочисленном midpoint-стиле.
 *
 * Уравнение горизонтальной гиперболы
 *   (x − cx)²/a² − (y − cy)²/b² = 1,
 * вертикальной — (y − cy)²/a² − (x − cx)²/b² = 1.
 * Как и у эллипса, кривая делится на две области: вблизи вершин
 * преобладает шаг по y, дальше — по x. Решение в каждой области
 * принимается по знаку целочисленной ошибки в середине между двумя
 * кандидатными пикселями (Pitteway, 1967). Обе ветви строятся
 * симметрией: за итерацию выводятся четыре точки.
 *
 * Кривая неограничена, поэтому обход останавливается по bounds
 * (или по щедрой рамке по умолчанию) и клипуется target.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} a положительная полуось вдоль поперечной оси
 * @param {number} b положительная полуось вдоль сопряжённой оси
 * @param {0|1} [axis=0] 0 — горизонтальная ось, 1 — вертикальная
 * @param {{minX?: number, maxX?: number, minY?: number, maxY?: number}} [bounds]
 * @returns {{plots: number}}
 */
export function castlePitewayHyperbola(target, cx, cy, a, b, axis = 0, bounds) {
  assertRasterTarget(target);
  const centerX = Math.round(Number(cx));
  const centerY = Math.round(Number(cy));
  const semiA = normalizeRadius(a);
  const semiB = normalizeRadius(b);
  const orient = normalizeAxis(axis);

  if (semiA === 0 && semiB === 0) {
    target.setPixel(centerX, centerY, 1);
    return { plots: 1 };
  }
  if (semiA === 0) {
    if (orient === 0) {
      return drawLineInteger(target, centerX, centerY - semiB, centerX, centerY + semiB, null);
    }
    return drawLineInteger(target, centerX - semiB, centerY, centerX + semiB, centerY, null);
  }
  if (semiB === 0) {
    let plots = 0;
    if (orient === 0) {
      plots += plotMaybe(target, centerX + semiA, centerY, null);
      plots += plotMaybe(target, centerX - semiA, centerY, null);
    } else {
      plots += plotMaybe(target, centerX, centerY + semiA, null);
      plots += plotMaybe(target, centerX, centerY - semiA, null);
    }
    return { plots };
  }

  const box = resolveBounds(bounds, centerX, centerY);
  const uLimit = Math.floor(Math.max(0, orient === 0
    ? Math.min(box.maxX - centerX, centerX - box.minX)
    : Math.min(box.maxY - centerY, centerY - box.minY)));
  const vLimit = Math.floor(Math.max(0, orient === 0
    ? Math.min(box.maxY - centerY, centerY - box.minY)
    : Math.min(box.maxX - centerX, centerX - box.minX)));

  const emit4 = (u, v) => {
    let count = 0;
    if (orient === 0) {
      count += plotMaybe(target, centerX + u, centerY + v, null);
      count += plotMaybe(target, centerX - u, centerY + v, null);
      count += plotMaybe(target, centerX + u, centerY - v, null);
      count += plotMaybe(target, centerX - u, centerY - v, null);
    } else {
      count += plotMaybe(target, centerX + v, centerY + u, null);
      count += plotMaybe(target, centerX - v, centerY + u, null);
      count += plotMaybe(target, centerX + v, centerY - u, null);
      count += plotMaybe(target, centerX - v, centerY - u, null);
    }
    return count;
  };

  let plots = 0;
  if (orient === 0) {
    plots += plotMaybe(target, centerX + semiA, centerY, null);
    plots += plotMaybe(target, centerX - semiA, centerY, null);
  } else {
    plots += plotMaybe(target, centerX, centerY + semiA, null);
    plots += plotMaybe(target, centerX, centerY - semiA, null);
  }

  const a2 = semiA * semiA;
  const b2 = semiB * semiB;

  // Область 1: вблизи вершин шаг по y, абсцисса подтягивается по ошибке.
  let u = semiA;
  let v = 0;
  let error = b2 * (2 * u + 1) * (2 * u + 1)
    - 4 * a2 * (v + 1) * (v + 1)
    - 4 * a2 * b2;

  while (v < vLimit && b2 * u >= a2 * v) {
    if (error < 0) {
      u += 1;
      error += 8 * b2 * u;
    }
    v += 1;
    error -= 4 * a2 * (2 * v + 1);
    if (u > uLimit) break;
    plots += emit4(u, v);
  }

  // Область 2: дальше шаг по x, ордината подтягивается по ошибке.
  if (v < vLimit && u < uLimit) {
    error = 4 * b2 * (u + 1) * (u + 1)
      - a2 * (2 * v + 1) * (2 * v + 1)
      - 4 * a2 * b2;

    while (u < uLimit) {
      if (error > 0) {
        v += 1;
        error -= 8 * a2 * v;
      }
      u += 1;
      error += 4 * b2 * (2 * u + 1);
      if (v > vLimit) break;
      plots += emit4(u, v);
    }
  }

  return { plots };
}

/**
 * @param {number} value
 * @returns {number}
 */
function normalizeRadius(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  return Math.abs(Math.round(v));
}

/**
 * Целочисленная растеризация эллипса по Zingl.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} rx
 * @param {number} ry
 * @param {((x: number, y: number) => boolean)|null} filter
 * @returns {{plots: number}}
 */
function drawEllipseInteger(target, cx, cy, rx, ry, filter) {
  if (rx === 0 && ry === 0) {
    target.setPixel(cx, cy, 1);
    return { plots: 1 };
  }
  if (rx === 0) {
    return drawLineInteger(target, cx, cy - ry, cx, cy + ry, filter);
  }
  if (ry === 0) {
    return drawLineInteger(target, cx - rx, cy, cx + rx, cy, filter);
  }

  // Zingl устойчивее всего работает, когда «ширина» не меньше «высоты».
  // Для высоких эллипсов транспонируем оси и возвращаем координаты обратно.
  const swapped = ry > rx;
  const radiusX = swapped ? ry : rx;
  const radiusY = swapped ? rx : ry;

  let x0 = cx - radiusX;
  let x1 = cx + radiusX;
  let y0 = cy - radiusY;
  let y1 = cy + radiusY;

  let a = Math.abs(x1 - x0);
  let b = Math.abs(y1 - y0);
  let b1 = b & 1;
  let dx = 4 * (1 - a) * b * b;
  let dy = 4 * (b1 + 1) * a * a;
  let err = dx + dy + b1 * a * a;

  if (x0 > x1) {
    x0 = x1;
    x1 += a;
  }
  if (y0 > y1) y0 = y1;
  y0 += (b + 1) >> 1;
  y1 = y0 - b1;
  a *= 8 * a;
  b1 = 8 * b * b;

  let plots = 0;
  const emit = (x, y) => {
    if (swapped) {
      plots += plotMaybe(target, cx + (y - cy), cy + (x - cx), filter);
    } else {
      plots += plotMaybe(target, x, y, filter);
    }
  };

  do {
    emit(x1, y0);
    emit(x0, y0);
    emit(x0, y1);
    emit(x1, y1);

    const e2 = 2 * err;
    if (e2 <= dy) {
      y0 += 1;
      y1 -= 1;
      dy += a;
      err += dy;
    }
    if (e2 >= dx || 2 * err > dy) {
      x0 += 1;
      x1 -= 1;
      dx += b1;
      err += dx;
    }
  } while (x0 <= x1);

  // Zingl: для очень плоских эллипсов цикл может остановиться раньше
  // времени; дотягиваем горизонтальные «кончики».
  while (y0 - y1 < b) {
    emit(x0 - 1, y0);
    emit(x1 + 1, y0);
    y0 += 1;
    emit(x0 - 1, y1);
    emit(x1 + 1, y1);
    y1 -= 1;
  }

  return { plots };
}

/**
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x
 * @param {number} y
 * @param {((x: number, y: number) => boolean)|null} filter
 * @returns {number}
 */
function plotMaybe(target, x, y, filter) {
  if (filter && !filter(x, y)) return 0;
  target.setPixel(x, y, 1);
  return 1;
}

/**
 * Аварийная линия для вырожденных радиусов: целочисленный Брезенхем.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {((x: number, y: number) => boolean)|null} filter
 * @returns {{plots: number}}
 */
function drawLineInteger(target, x0, y0, x1, y1, filter) {
  let dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  let dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  let plots = 0;
  for (;;) {
    plots += plotMaybe(target, x, y, filter);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return { plots };
}

/**
 * Приводит направление параболы к 0..3.
 *
 * @param {number} value
 * @returns {0|1|2|3}
 */
function normalizeDirection(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  return ((Math.round(v) % 4) + 4) % 4;
}

/**
 * Приводит ось гиперболы к 0 или 1.
 *
 * @param {number} value
 * @returns {0|1}
 */
function normalizeAxis(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v) === 1 ? 1 : 0;
}

/**
 * Разворачивает необязательные границы в конечную рамку. По умолчанию
 * берётся щедрая рамка ±1024 вокруг центра: этого достаточно для UI,
 * а неограниченные ветви всё равно клипуются target.
 *
 * @param {{minX?: number, maxX?: number, minY?: number, maxY?: number}|undefined} bounds
 * @param {number} cx
 * @param {number} cy
 * @returns {{minX: number, maxX: number, minY: number, maxY: number}}
 */
function resolveBounds(bounds, cx, cy) {
  const source = bounds && typeof bounds === 'object' ? bounds : {};
  const pick = (value, fallback) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  };
  return {
    minX: pick(source.minX, cx - 1024),
    maxX: pick(source.maxX, cx + 1024),
    minY: pick(source.minY, cy - 1024),
    maxY: pick(source.maxY, cy + 1024),
  };
}
