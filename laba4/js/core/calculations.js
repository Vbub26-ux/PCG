import { castlePitewayParabola, castlePitewayHyperbola } from './castlePiteway.js';

const TAU = Math.PI * 2;
const TRACE_REACH = 256;

/**
 * Служебная функция: добавляет строку, пока не достигнут лимит.
 * @param {object[]} rows
 * @param {object} row
 * @param {number} limit
 * @returns {void}
 */
function pushRow(rows, row, limit) {
  if (rows.length < limit) rows.push(row);
}

/**
 * @param {number} value
 * @param {number} [digits=3]
 * @returns {string}
 */
function fixed(value, digits = 3) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

const OPPOSITE_DECISION = Object.freeze({
  E: 'W',
  W: 'E',
  N: 'S',
  S: 'N',
  NE: 'SW',
  SW: 'NE',
  NW: 'SE',
  SE: 'NW',
  '—': '—',
});

/**
 * @param {string} decision
 * @returns {string}
 */
function oppositeDecision(decision) {
  return OPPOSITE_DECISION[decision] || decision;
}

/**
 * Трассировка пошагового алгоритма.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceStepwiseLine(x0, y0, x1, y1, limit = 120) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const dominant = adx >= ady ? 'x' : 'y';
  const totalSteps = Math.max(adx, ady) + 1;
  const rows = [];

  if (dominant === 'x') {
    const step = dx >= 0 ? 1 : -1;
    const slope = dx === 0 ? 0 : dy / dx;
    for (let k = 0; k < totalSteps; k += 1) {
      const x = x0 + step * k;
      const yFloat = y0 + slope * (x - x0);
      pushRow(rows, {
        i: k,
        dominant,
        x,
        yFloat,
        y: Math.round(yFloat),
        xFloat: x,
        decision: `x += ${step}; y = round(${fixed(yFloat)})`,
      }, limit);
    }
  } else {
    const step = dy >= 0 ? 1 : -1;
    const slope = dy === 0 ? 0 : dx / dy;
    for (let k = 0; k < totalSteps; k += 1) {
      const y = y0 + step * k;
      const xFloat = x0 + slope * (y - y0);
      pushRow(rows, {
        i: k,
        dominant,
        x: Math.round(xFloat),
        y,
        xFloat,
        yFloat: y,
        decision: `y += ${step}; x = round(${fixed(xFloat)})`,
      }, limit);
    }
  }

  return {
    algorithm: 'stepwiseLine',
    title: 'Пошаговый алгоритм (прямая)',
    formula: dominant === 'x'
      ? 'm = (y1 − y0) / (x1 − x0); y = round(y0 + m·(x − x0))'
      : 'm = (x1 − x0) / (y1 − y0); x = round(x0 + m·(y − y0))',
    params: { x0, y0, x1, y1, dominant: dominant === 'x' ? 'X' : 'Y' },
    columns: dominant === 'x'
      ? [
        { key: 'i', label: 'i', align: 'right' },
        { key: 'x', label: 'x', align: 'right' },
        { key: 'yFloat', label: 'y (дробн.)', align: 'right', digits: 3 },
        { key: 'y', label: 'y (округл.)', align: 'right' },
        { key: 'decision', label: 'Решение', align: 'left' },
      ]
      : [
        { key: 'i', label: 'i', align: 'right' },
        { key: 'xFloat', label: 'x (дробн.)', align: 'right', digits: 3 },
        { key: 'x', label: 'x (округл.)', align: 'right' },
        { key: 'y', label: 'y', align: 'right' },
        { key: 'decision', label: 'Решение', align: 'left' },
      ],
    rows,
    totalSteps,
    truncated: totalSteps > rows.length,
    note: `Ведущая ось ${dominant === 'x' ? 'X' : 'Y'}: по ней шаг 1, вторая координата округляется.`,
  };
}

/**
 * Трассировка ЦДА.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceDdaLine(x0, y0, x1, y1, limit = 120) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const totalSteps = steps + 1;
  const rows = [];
  const xInc = steps === 0 ? 0 : dx / steps;
  const yInc = steps === 0 ? 0 : dy / steps;
  let xFloat = x0;
  let yFloat = y0;

  for (let i = 0; i < totalSteps; i += 1) {
    if (i > 0) {
      xFloat += xInc;
      yFloat += yInc;
      if (i === steps) {
        xFloat = x1;
        yFloat = y1;
      }
    }
    pushRow(rows, {
      i,
      xFloat,
      yFloat,
      x: Math.round(xFloat),
      y: Math.round(yFloat),
    }, limit);
  }

  return {
    algorithm: 'ddaLine',
    title: 'Цифровой дифференциальный анализатор (ЦДА)',
    formula: 'steps = max(|dx|, |dy|); x += dx/steps; y += dy/steps; x = round(x); y = round(y)',
    params: { x0, y0, x1, y1, steps },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'xFloat', label: 'x (дробн.)', align: 'right', digits: 4 },
      { key: 'yFloat', label: 'y (дробн.)', align: 'right', digits: 4 },
      { key: 'x', label: 'x (округл.)', align: 'right' },
      { key: 'y', label: 'y (округл.)', align: 'right' },
    ],
    rows,
    totalSteps,
    truncated: totalSteps > rows.length,
    note: `Число шагов ${steps}; накопленные приращения dx/steps = ${fixed(xInc, 4)}, dy/steps = ${fixed(yInc, 4)}.`,
  };
}

/**
 * Трассировка целочисленного Брезенхема для прямой.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceBresenhamLine(x0, y0, x1, y1, limit = 120) {
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
  const swapped = bx < ax || (bx === ax && by < ay);
  if (swapped) {
    [ax, bx] = [bx, ax];
    [ay, by] = [by, ay];
  }

  const dx = Math.abs(bx - ax);
  const sx = ax < bx ? 1 : -1;
  const dy = -Math.abs(by - ay);
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  let x = ax;
  let y = ay;
  const rows = [];
  let totalSteps = 0;

  for (;;) {
    const e2 = 2 * err;
    const xStep = e2 >= dy;
    const yStep = e2 <= dx;
    let decision = '—';
    if (xStep && yStep) {
      decision = sy > 0 ? (sx > 0 ? 'SE' : 'SW') : (sx > 0 ? 'NE' : 'NW');
    } else if (xStep) {
      decision = sx > 0 ? 'E' : 'W';
    } else if (yStep) {
      decision = sy > 0 ? 'S' : 'N';
    }

    const row = {
      i: totalSteps,
      x,
      y,
      err,
      e2,
      decision,
    };
    if (swapped) rows.push(row);
    else pushRow(rows, row, limit);
    totalSteps += 1;

    if (x === bx && y === by) break;
    if (xStep) {
      err += dy;
      x += sx;
    }
    if (yStep) {
      err += dx;
      y += sy;
    }
  }

  let visibleRows = rows;
  if (swapped) {
    // Движок строит обратимый набор от левого конца; таблицу разворачиваем
    // обратно к порядку исходных аргументов (x0, y0) → (x1, y1).
    const reversed = [];
    for (let j = 0; j < rows.length; j += 1) {
      const row = rows[rows.length - 1 - j];
      const nextCanonical = rows[rows.length - 2 - j];
      reversed.push({
        i: j,
        x: row.x,
        y: row.y,
        err: row.err,
        e2: row.e2,
        decision: nextCanonical ? oppositeDecision(nextCanonical.decision) : '—',
      });
    }
    visibleRows = reversed;
  }

  return {
    algorithm: 'bresenhamLine',
    title: 'Алгоритм Брезенхема (прямая)',
    formula: 'dx = |x1−x0|; dy = −|y1−y0|; err = dx + dy; e2 = 2·err; переходы по e2 ≥ dy и e2 ≤ dx',
    params: { x0, y0, x1, y1, dx, dy: Math.abs(y1 - y0), swapped },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'y', label: 'y', align: 'right' },
      { key: 'err', label: 'err', align: 'right' },
      { key: 'e2', label: 'e2', align: 'right' },
      { key: 'decision', label: 'Решение', align: 'left' },
    ],
    rows: visibleRows.slice(0, limit),
    totalSteps,
    truncated: totalSteps > Math.min(limit, visibleRows.length),
    note: swapped
      ? 'Пиксели строятся от левого конца для обратимости; таблица развёрнута к исходному порядку концов.'
      : 'Целочисленная форма покрывает все 8 октантов; концы отрезка включаются.',
  };
}

/**
 * Трассировка целочисленной окружности (первый октант).
 *
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceBresenhamCircle(cx, cy, r, limit = 120) {
  const rows = [];
  let totalSteps = 0;

  if (!(r >= 0) || !Number.isFinite(r)) {
    return {
      algorithm: 'bresenhamCircle',
      title: 'Алгоритм Брезенхема (окружность)',
      formula: 'x = 0; y = r; p = 1 − r; пока x ≤ y: p < 0 → E, иначе → SE',
      params: { cx, cy, r },
      columns: [],
      rows,
      totalSteps,
      truncated: false,
      note: 'Отрицательный радиус не выводит пикселей.',
    };
  }

  const radius = Math.round(r);
  let x = 0;
  let y = radius;
  let p = 1 - radius;

  if (radius === 0) {
    rows.push({ i: 0, x, y, p, decision: 'центр' });
    totalSteps = 1;
  } else {
    while (x <= y) {
      pushRow(rows, {
        i: totalSteps,
        x,
        y,
        p,
        decision: p < 0 ? 'E' : 'SE',
      }, limit);
      totalSteps += 1;
      x += 1;
      if (p < 0) {
        p += 2 * x + 1;
      } else {
        y -= 1;
        p += 2 * (x - y) + 1;
      }
    }
  }

  return {
    algorithm: 'bresenhamCircle',
    title: 'Алгоритм Брезенхема (окружность)',
    formula: 'x = 0; y = r; p = 1 − r; пока x ≤ y: p < 0 → E (p += 2x+1), иначе → SE (p += 2(x−y)+1)',
    params: { cx, cy, r: radius },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'y', label: 'y', align: 'right' },
      { key: 'p', label: 'p', align: 'right' },
      { key: 'decision', label: 'Решение', align: 'left' },
    ],
    rows,
    totalSteps,
    truncated: totalSteps > rows.length,
    note: 'Показан только первый октант; остальные 7 получаются восемью симметричными точками.',
  };
}

/**
 * Трассировка сглаженной линии Ву.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceWuLine(x0, y0, x1, y1, limit = 120) {
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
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
  const startX = Math.round(ax);
  const endX = Math.round(bx);
  const rows = [];
  let totalSteps = 0;

  const addRow = (row) => {
    pushRow(rows, row, limit);
    totalSteps += 1;
  };

  if (x0 === x1 && y0 === y1) {
    addRow({
      i: 0,
      x: startX,
      yFloat: ay,
      yFloor: Math.round(ay),
      fraction: 0,
      intensityLower: 1,
      intensityUpper: 0,
      steep,
      decision: 'точка',
    });
  } else {
    addRow({
      i: 0,
      x: startX,
      yFloat: ay,
      yFloor: Math.round(ay),
      fraction: 0,
      intensityLower: 1,
      intensityUpper: 0,
      steep,
      decision: 'конец (полная интенсивность)',
    });

    for (let x = startX + 1; x < endX; x += 1) {
      const yFloat = ay + gradient * (x - ax);
      const yFloor = Math.floor(yFloat);
      const fraction = yFloat - yFloor;
      addRow({
        i: totalSteps,
        x,
        yFloat,
        yFloor,
        fraction,
        intensityLower: 1 - fraction,
        intensityUpper: fraction,
        steep,
        decision: fraction === 0 ? 'точно в пикселе' : 'два пикселя',
      });
    }

    addRow({
      i: totalSteps,
      x: endX,
      yFloat: by,
      yFloor: Math.round(by),
      fraction: 0,
      intensityLower: 1,
      intensityUpper: 0,
      steep,
      decision: 'конец (полная интенсивность)',
    });
  }

  return {
    algorithm: 'wuLine',
    title: 'Сглаженная линия Ву',
    formula: 'y = y0 + gradient·(x − x0); f = y − floor(y); Iнижн = 1 − f; Iверх = f',
    params: { x0, y0, x1, y1, steep, gradient },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'yFloat', label: 'y (дробн.)', align: 'right', digits: 3 },
      { key: 'yFloor', label: 'floor(y)', align: 'right' },
      { key: 'fraction', label: 'f', align: 'right', digits: 3 },
      { key: 'intensityLower', label: 'I нижн.', align: 'right', digits: 3 },
      { key: 'intensityUpper', label: 'I верх.', align: 'right', digits: 3 },
    ],
    rows,
    totalSteps,
    truncated: totalSteps > rows.length,
    note: steep
      ? 'Линия крутая: оси x и y обменяны, поэтому x в таблице — координата вдоль исходной оси Y.'
      : 'Линия пологая: для каждого внутреннего x выводятся два соседних пикселя с суммой интенсивностей 1.',
  };
}

/**
 * Трассировка целочисленного эллипса Кастла–Питвея.
 * Показана одна из четырёх симметричных точек на итерацию.
 *
 * @param {number} cx
 * @param {number} cy
 * @param {number} rx
 * @param {number} ry
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceCastlePiteway(cx, cy, rx, ry, limit = 120) {
  const radiusX = Math.abs(Math.round(rx));
  const radiusY = Math.abs(Math.round(ry));
  const rows = [];
  let totalSteps = 0;

  if (radiusX === 0 || radiusY === 0) {
    const length = 2 * (radiusX === 0 ? radiusY : radiusX) + 1;
    return {
      algorithm: 'castlePiteway',
      title: 'Кастл–Питвей (эллипс/дуга)',
      formula: 'вырожденный эллипс: rx = 0 или ry = 0 даёт отрезок',
      params: { cx, cy, rx, ry },
      columns: [
        { key: 'i', label: 'i', align: 'right' },
        { key: 'x', label: 'x', align: 'right' },
        { key: 'y', label: 'y', align: 'right' },
        { key: 'decision', label: 'Решение', align: 'left' },
      ],
      rows: [{ i: 0, x: cx, y: cy, decision: 'вырожденный эллипс → отрезок' }],
      totalSteps: length,
      truncated: length > 1,
      note: 'При нулевом радиусе строится отрезок по второй оси.',
    };
  }

  const swapped = radiusY > radiusX;
  const workX = swapped ? radiusY : radiusX;
  const workY = swapped ? radiusX : radiusY;
  const mapX = (x, y) => (swapped ? cx + (y - cy) : x);
  const mapY = (x, y) => (swapped ? cy + (x - cx) : y);

  let x0 = cx - workX;
  let x1 = cx + workX;
  let y0 = cy - workY;
  let y1 = cy + workY;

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

  do {
    const e2 = 2 * err;
    const xStep = e2 >= dx || 2 * err > dy;
    const yStep = e2 <= dy;
    const decision = xStep && yStep ? 'SE' : xStep ? 'E' : yStep ? 'S' : '—';
    const region = xStep === yStep ? 'смешанный' : xStep ? 'x-доминирующий' : 'y-доминирующий';
    pushRow(rows, {
      i: totalSteps,
      x: mapX(x1, y0),
      y: mapY(x1, y0),
      err,
      e2,
      region,
      decision,
    }, limit);
    totalSteps += 1;

    if (yStep) {
      y0 += 1;
      y1 -= 1;
      dy += a;
      err += dy;
    }
    if (xStep) {
      x0 += 1;
      x1 -= 1;
      dx += b1;
      err += dx;
    }
  } while (x0 <= x1);

  while (y0 - y1 < b) {
    const px = x0 - 1;
    const py = y0;
    pushRow(rows, {
      i: totalSteps,
      x: mapX(px, py),
      y: mapY(px, py),
      err,
      e2: 2 * err,
      region: 'плоский кончик',
      decision: 'flat',
    }, limit);
    totalSteps += 1;
    y0 += 1;
    y1 -= 1;
  }

  return {
    algorithm: 'castlePiteway',
    title: 'Кастл–Питвей (эллипс/дуга)',
    formula: 'целочисленная ошибка err; шаг по y при e2 ≤ dy, шаг по x при e2 ≥ dx; 4 симметричные точки',
    params: { cx, cy, rx: radiusX, ry: radiusY, swapped },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'y', label: 'y', align: 'right' },
      { key: 'err', label: 'err', align: 'right' },
      { key: 'e2', label: 'e2', align: 'right' },
      { key: 'region', label: 'Область', align: 'left' },
      { key: 'decision', label: 'Решение', align: 'left' },
    ],
    rows,
    totalSteps,
    truncated: totalSteps > rows.length,
    note: swapped
      ? 'Высокий эллипс транспонируется к широкому; показана одна из четырёх симметричных точек за итерацию.'
      : 'Показана одна из четырёх симметричных точек за итерацию; остальные получаются отражениями.',
  };
}

/**
 * Собирает уникальные пиксели конического сечения, не завися от DOM.
 * Повторные выводы в одну клетку отбрасываются, порядок сохраняется.
 *
 * @param {(target: {setPixel: (x: number, y: number, intensity?: number) => void}) => void} draw
 * @param {number} minX
 * @param {number} maxX
 * @param {number} minY
 * @param {number} maxY
 * @returns {Array<[number, number]>}
 */
function collectConic(draw, minX, maxX, minY, maxY) {
  const points = [];
  const seen = new Set();
  const bounds = { minX, maxX, minY, maxY };
  const target = {
    setPixel(x, y, intensity = 1) {
      if (!(intensity > 0)) return;
      const px = Math.round(x);
      const py = Math.round(y);
      const key = `${px},${py}`;
      if (seen.has(key)) return;
      seen.add(key);
      points.push([px, py]);
    },
  };
  draw(target, bounds);
  return points;
}

/**
 * Трассировка параболы Кастла–Питвея.
 *
 * @param {number} cx
 * @param {number} cy
 * @param {number} p
 * @param {0|1|2|3} [direction=0]
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceCastlePitewayParabola(cx, cy, p, direction = 0, limit = 120) {
  const centerX = Math.round(Number(cx));
  const centerY = Math.round(Number(cy));
  const focal = Math.abs(Math.round(Number(p)));
  const dir = ((Math.round(Number(direction)) % 4) + 4) % 4 || 0;

  const points = collectConic(
    (target, bounds) => castlePitewayParabola(target, centerX, centerY, focal, dir, bounds),
    centerX - TRACE_REACH,
    centerX + TRACE_REACH,
    centerY - TRACE_REACH,
    centerY + TRACE_REACH,
  );

  const rows = [];
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    let branch = 'вершина';
    if (dir === 0 || dir === 1) {
      if (y > centerY) branch = 'верхняя';
      else if (y < centerY) branch = 'нижняя';
    } else if (x > centerX) {
      branch = 'правая';
    } else if (x < centerX) {
      branch = 'левая';
    }
    pushRow(rows, { i, x, y, branch }, limit);
  }

  const formula = dir === 0
    ? '(y − cy)² = 4p(x − cx), ветви вправо'
    : dir === 1
      ? '(y − cy)² = −4p(x − cx), ветви влево'
      : dir === 2
        ? '(x − cx)² = 4p(y − cy), ветви вверх'
        : '(x − cx)² = −4p(y − cy), ветви вниз';

  return {
    algorithm: 'parabolaCastle',
    title: 'Кастл–Питвей (парабола)',
    formula: `${formula}; знак целочисленной ошибки средней точки выбирает соседний пиксель`,
    params: { cx: centerX, cy: centerY, p: focal, direction: dir },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'y', label: 'y', align: 'right' },
      { key: 'branch', label: 'Ветвь', align: 'left' },
    ],
    rows,
    totalSteps: points.length,
    truncated: points.length > rows.length,
    note: 'Показаны уникальные пиксели обеих симметричных ветвей; вершина выводится один раз. Кривая неограничена и обрезана рамкой трассировки.',
  };
}

/**
 * Трассировка гиперболы Кастла–Питвея.
 *
 * @param {number} cx
 * @param {number} cy
 * @param {number} a
 * @param {number} b
 * @param {0|1} [axis=0]
 * @param {number} [limit=120]
 * @returns {object}
 */
export function traceCastlePitewayHyperbola(cx, cy, a, b, axis = 0, limit = 120) {
  const centerX = Math.round(Number(cx));
  const centerY = Math.round(Number(cy));
  const semiA = Math.abs(Math.round(Number(a)));
  const semiB = Math.abs(Math.round(Number(b)));
  const orient = Math.round(Number(axis)) === 1 ? 1 : 0;

  const points = collectConic(
    (target, bounds) => castlePitewayHyperbola(target, centerX, centerY, semiA, semiB, orient, bounds),
    centerX - TRACE_REACH,
    centerX + TRACE_REACH,
    centerY - TRACE_REACH,
    centerY + TRACE_REACH,
  );

  const rows = [];
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    let branch = 'вершина';
    if (orient === 0) {
      if (x > centerX) branch = 'правая';
      else if (x < centerX) branch = 'левая';
    } else if (y > centerY) {
      branch = 'верхняя';
    } else if (y < centerY) {
      branch = 'нижняя';
    }
    pushRow(rows, { i, x, y, branch }, limit);
  }

  const formula = orient === 0
    ? '(x − cx)²/a² − (y − cy)²/b² = 1, две ветви вдоль горизонтальной оси'
    : '(y − cy)²/a² − (x − cx)²/b² = 1, две ветви вдоль вертикальной оси';

  return {
    algorithm: 'hyperbolaCastle',
    title: 'Кастл–Питвей (гипербола)',
    formula: `${formula}; две области с целочисленной ошибкой средней точки`,
    params: { cx: centerX, cy: centerY, a: semiA, b: semiB, axis: orient },
    columns: [
      { key: 'i', label: 'i', align: 'right' },
      { key: 'x', label: 'x', align: 'right' },
      { key: 'y', label: 'y', align: 'right' },
      { key: 'branch', label: 'Ветвь', align: 'left' },
    ],
    rows,
    totalSteps: points.length,
    truncated: points.length > rows.length,
    note: 'За итерацию выводятся четыре симметричные точки; показаны уникальные пиксели обеих ветвей. Кривая неограничена и обрезана рамкой трассировки.',
  };
}

export { TAU };
