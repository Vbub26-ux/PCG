import { assertRasterTarget } from './rasterTarget.js';
import {
  castlePitewayArc,
  castlePitewayEllipse,
  castlePitewayParabola,
  castlePitewayHyperbola,
} from './castlePiteway.js';

export {
  castlePitewayArc,
  castlePitewayEllipse,
  castlePitewayParabola,
  castlePitewayHyperbola,
};

/**
 * Пошаговый алгоритм по ведущей оси.
 *
 * Для каждой целочисленной координаты ведущей оси вторая координата
 * вычисляется напрямую по уравнению прямой и округляется. Один пиксель
 * на шаг ведущей оси, концы отрезка включаются. Работает во всех
 * восьми октантах.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{plots: number}}
 */
export function stepwiseLine(target, x0, y0, x1, y1) {
  assertRasterTarget(target);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  let plots = 0;

  if (adx >= ady) {
    // Ведущая ось X: x меняется на 1, y = round(y0 + m·(x − x0)).
    const step = dx >= 0 ? 1 : -1;
    const slope = dx === 0 ? 0 : dy / dx;
    const count = adx + 1;
    for (let k = 0; k < count; k += 1) {
      const x = x0 + step * k;
      const yFloat = y0 + slope * (x - x0);
      target.setPixel(x, Math.round(yFloat), 1);
      plots += 1;
    }
  } else {
    // Ведущая ось Y: y меняется на 1, x = round(x0 + (dx/dy)·(y − y0)).
    const step = dy >= 0 ? 1 : -1;
    const slope = dy === 0 ? 0 : dx / dy;
    const count = ady + 1;
    for (let k = 0; k < count; k += 1) {
      const y = y0 + step * k;
      const xFloat = x0 + slope * (y - y0);
      target.setPixel(Math.round(xFloat), y, 1);
      plots += 1;
    }
  }

  return { plots };
}

/**
 * Цифровой дифференциальный анализатор (DDA).
 *
 * Число шагов равно max(|dx|, |dy|), приращения вещественные,
 * на каждом шаге координаты округляются. Концы включаются.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{plots: number}}
 */
export function ddaLine(target, x0, y0, x1, y1) {
  assertRasterTarget(target);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  let plots = 0;

  if (steps === 0) {
    target.setPixel(Math.round(x0), Math.round(y0), 1);
    return { plots: 1 };
  }

  const xInc = dx / steps;
  const yInc = dy / steps;
  let x = x0;
  let y = y0;
  target.setPixel(Math.round(x), Math.round(y), 1);
  plots += 1;

  for (let i = 1; i <= steps; i += 1) {
    x += xInc;
    y += yInc;
    // Последняя точка задаётся точно, чтобы накопленная ошибка не сдвинула конец.
    if (i === steps) {
      x = x1;
      y = y1;
    }
    target.setPixel(Math.round(x), Math.round(y), 1);
    plots += 1;
  }
  return { plots };
}

/**
 * Обобщённый целочисленный алгоритм Брезенхема для отрезка.
 *
 * Используется форма с dx = |dx|, dy = −|dy| и ошибкой err = dx + dy;
 * проверяются оба условия e2 >= dy и e2 <= dx, что автоматически
 * покрывает все восемь октантов. Концы включаются.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{plots: number}}
 */
export function bresenhamLine(target, x0, y0, x1, y1) {
  assertRasterTarget(target);
  // Канонизируем порядок концов, чтобы обращение отрезка давало ровно тот
  // же набор пикселей (классический Брезенхем на ничьих не симметричен).
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
  if (bx < ax || (bx === ax && by < ay)) {
    [ax, bx] = [bx, ax];
    [ay, by] = [by, ay];
  }

  let x = ax;
  let y = ay;
  const dx = Math.abs(bx - ax);
  const sx = ax < bx ? 1 : -1;
  const dy = -Math.abs(by - ay);
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  let plots = 0;

  for (;;) {
    target.setPixel(x, y, 1);
    plots += 1;
    if (x === bx && y === by) break;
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
 * Целочисленный алгоритм средней точки для окружности.
 *
 * Строится первый октант, остальные семь получаются восемью
 * симметричными отражениями. r < 0 — нет вывода; r = 0 — центр.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @returns {{plots: number}}
 */
export function bresenhamCircle(target, cx, cy, r) {
  assertRasterTarget(target);
  if (!(r >= 0) || !Number.isFinite(r)) return { plots: 0 };
  const radius = Math.round(r);
  if (radius === 0) {
    target.setPixel(cx, cy, 1);
    return { plots: 1 };
  }

  let x = 0;
  let y = radius;
  let p = 1 - radius;
  let plots = 0;

  while (x <= y) {
    plots += plotCircle8(target, cx, cy, x, y);
    x += 1;
    if (p < 0) {
      p += 2 * x + 1;
    } else {
      y -= 1;
      p += 2 * (x - y) + 1;
    }
  }

  return { plots };
}

/**
 * Сглаженная линия Xiaolin Wu.
 *
 * Для каждой внутренней координаты ведущей оси выводятся два соседних
 * пикселя с интенсивностями 1 − f и f, где f — дробная часть точного
 * значения. Концы выводятся с полной интенсивностью. Крутизна и
 * направление нормализуются обменом осей, поэтому алгоритм корректен
 * для горизонтальных, вертикальных, крутых и пологих отрезков.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {{plots: number}}
 */
export function wuLine(target, x0, y0, x1, y1) {
  assertRasterTarget(target);
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;

  if (ax === bx && ay === by) {
    target.setPixel(ax, ay, 1);
    return { plots: 1 };
  }

  const steep = Math.abs(by - ay) > Math.abs(bx - ax);
  if (steep) {
    [ax, ay] = [ay, ax];
    [bx, by] = [by, bx];
  }
  if (ax > bx) {
    [ax, bx] = [bx, ax];
    [ay, by] = [by, ay];
  }

  const dx = bx - ax;
  const gradient = dx === 0 ? 0 : (by - ay) / dx;
  let plots = 0;

  const plot = (x, y, intensity) => {
    target.setPixel(x, y, intensity);
    plots += 1;
  };

  const startX = Math.round(ax);
  const endX = Math.round(bx);

  // Концы — с полной интенсивностью.
  if (steep) {
    plot(Math.round(ay), startX, 1);
    plot(Math.round(by), endX, 1);
  } else {
    plot(startX, Math.round(ay), 1);
    plot(endX, Math.round(by), 1);
  }

  for (let x = startX + 1; x < endX; x += 1) {
    const yFloat = ay + gradient * (x - ax);
    const yFloor = Math.floor(yFloat);
    const fraction = yFloat - yFloor;
    if (steep) {
      plot(yFloor, x, 1 - fraction);
      plot(yFloor + 1, x, fraction);
    } else {
      plot(x, yFloor, 1 - fraction);
      plot(x, yFloor + 1, fraction);
    }
  }

  return { plots };
}

/**
 * Восемь симметричных точек окружности.
 *
 * @param {import('./rasterTarget.js').IRasterTarget} target
 * @param {number} cx
 * @param {number} cy
 * @param {number} x
 * @param {number} y
 * @returns {number} всегда 8 (число попыток вывода)
 */
function plotCircle8(target, cx, cy, x, y) {
  target.setPixel(cx + x, cy + y, 1);
  target.setPixel(cx - x, cy + y, 1);
  target.setPixel(cx + x, cy - y, 1);
  target.setPixel(cx - x, cy - y, 1);
  target.setPixel(cx + y, cy + x, 1);
  target.setPixel(cx - y, cy + x, 1);
  target.setPixel(cx + y, cy - x, 1);
  target.setPixel(cx - y, cy - x, 1);
  return 8;
}

/**
 * Публичный замороженный фасад растрового движка.
 * Все методы возвращают { plots } — число попыток вывода пикселей.
 */
export const RasterEngine = Object.freeze({
  stepwiseLine,
  ddaLine,
  bresenhamLine,
  bresenhamCircle,
  wuLine,
  castlePitewayEllipse,
  castlePitewayArc,
  castlePitewayParabola,
  castlePitewayHyperbola,
});
