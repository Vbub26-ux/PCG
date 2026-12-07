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
