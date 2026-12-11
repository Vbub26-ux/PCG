import { VirtualGrid } from '../core/virtualGrid.js';
import { RasterEngine } from '../core/rasterEngine.js';
import {
  traceStepwiseLine,
  traceDdaLine,
  traceBresenhamLine,
  traceBresenhamCircle,
  traceWuLine,
  traceCastlePiteway,
  traceCastlePitewayParabola,
  traceCastlePitewayHyperbola,
} from '../core/calculations.js';

/**
 * Модель лабораторной работы 4.
 *
 * Модуль полностью независим от DOM: он хранит состояние интерфейса,
 * проверяет и ограничивает параметры, строит виртуальный растр, вызывает
 * вычислительное ядро и возвращает готовый payload для представления.
 */

const TAU = Math.PI * 2;

const ROMAN = Object.freeze(['I', 'II', 'III', 'IV']);

export const GRID_SIZES = Object.freeze([
  Object.freeze({ id: '41x29', width: 41, height: 29, label: '41 × 29' }),
  Object.freeze({ id: '49x33', width: 49, height: 33, label: '49 × 33' }),
  Object.freeze({ id: '65x41', width: 65, height: 41, label: '65 × 41' }),
]);

export const PARAM_DEFS = Object.freeze({
  x0: Object.freeze({ label: 'x₀', min: -60, max: 60, step: 1, default: -6, unit: 'px' }),
  y0: Object.freeze({ label: 'y₀', min: -60, max: 60, step: 1, default: 0, unit: 'px' }),
  x1: Object.freeze({ label: 'x₁', min: -60, max: 60, step: 1, default: 9, unit: 'px' }),
  y1: Object.freeze({ label: 'y₁', min: -60, max: 60, step: 1, default: 4, unit: 'px' }),
  cx: Object.freeze({ label: 'x центра', min: -60, max: 60, step: 1, default: 0, unit: 'px' }),
  cy: Object.freeze({ label: 'y центра', min: -60, max: 60, step: 1, default: 0, unit: 'px' }),
  r: Object.freeze({ label: 'радиус r', min: 0, max: 40, step: 1, default: 9, unit: 'px' }),
  rx: Object.freeze({ label: 'радиус rx', min: 0, max: 40, step: 1, default: 12, unit: 'px' }),
  ry: Object.freeze({ label: 'радиус ry', min: 0, max: 40, step: 1, default: 7, unit: 'px' }),
  start: Object.freeze({ label: 'начальный угол', min: -720, max: 720, step: 1, default: 20, unit: '°' }),
  end: Object.freeze({ label: 'конечный угол', min: -720, max: 720, step: 1, default: 250, unit: '°' }),
  p: Object.freeze({ label: 'фокальный параметр p', min: 1, max: 40, step: 1, default: 8, unit: 'px' }),
  dir: Object.freeze({ label: 'направление', min: 0, max: 3, step: 1, default: 0 }),
  a: Object.freeze({ label: 'полуось a', min: 1, max: 40, step: 1, default: 12, unit: 'px' }),
  b: Object.freeze({ label: 'полуось b', min: 1, max: 40, step: 1, default: 8, unit: 'px' }),
  axis: Object.freeze({ label: 'ось', min: 0, max: 1, step: 1, default: 0 }),
});

export const PRIMITIVES = Object.freeze({
  line: Object.freeze({
    id: 'line',
    label: 'Отрезок',
    shortLabel: 'отрезок',
    algorithms: Object.freeze(['stepwise', 'dda', 'bresenham', 'wu']),
  }),
  circle: Object.freeze({
    id: 'circle',
    label: 'Окружность',
    shortLabel: 'окружность',
    algorithms: Object.freeze(['circleBresenham']),
  }),
  ellipse: Object.freeze({
    id: 'ellipse',
    label: 'Эллипс',
    shortLabel: 'эллипс',
    algorithms: Object.freeze(['ellipseCastle']),
  }),
  arc: Object.freeze({
    id: 'arc',
    label: 'Дуга',
    shortLabel: 'дуга',
    algorithms: Object.freeze(['arcCastle']),
  }),
  parabola: Object.freeze({
    id: 'parabola',
    label: 'Парабола',
    shortLabel: 'парабола',
    algorithms: Object.freeze(['parabolaCastle']),
  }),
  hyperbola: Object.freeze({
    id: 'hyperbola',
    label: 'Гипербола',
    shortLabel: 'гипербола',
    algorithms: Object.freeze(['hyperbolaCastle']),
  }),
});

export const ALGORITHMS = Object.freeze({
  stepwise: Object.freeze({
    id: 'stepwise',
    primitive: 'line',
    label: 'Пошаговый',
    shortLabel: 'Пошаговый',
    color: '#0f9d8c',
    complexity: 'O(max(|Δx|, |Δy|))',
    description:
      'Выбирается ведущая ось: по ней шаг ровно 1, вторая координата пересчитывается по уравнению прямой и округляется. Просто, но требует вещественного деления и округления на каждом шаге.',
  }),
  dda: Object.freeze({
    id: 'dda',
    primitive: 'line',
    label: 'ЦДА (DDA)',
    shortLabel: 'ЦДА',
    color: '#0891b2',
    complexity: 'O(max(|Δx|, |Δy|))',
    description:
      'Цифровой дифференциальный анализатор: число шагов равно max(|Δx|, |Δy|), координаты меняются на вещественные приращения dx/steps и dy/steps, затем округляются.',
  }),
  bresenham: Object.freeze({
    id: 'bresenham',
    primitive: 'line',
    label: 'Брезенхем',
    shortLabel: 'Брезенхем',
    color: '#2f6bff',
    complexity: 'O(max(|Δx|, |Δy|))',
    description:
      'Целочисленный алгоритм с накоплением ошибки: решение принимается по знаку err и удвоенной ошибке e2. Покрывает все восемь октантов без вещественной арифметики.',
  }),
  wu: Object.freeze({
    id: 'wu',
    primitive: 'line',
    label: 'Ву (сглаживание)',
    shortLabel: 'Ву',
    color: '#7c3aed',
    complexity: 'O(max(|Δx|, |Δy|))',
    description:
      'Сглаженная линия Xiaolin Wu. Для каждого шага выводятся два соседних пикселя с интенсивностями 1 − f и f, поэтому наклонная линия выглядит мягче. В сетке интенсивность видна как непрозрачность.',
  }),
  circleBresenham: Object.freeze({
    id: 'circleBresenham',
    primitive: 'circle',
    label: 'Брезенхем (окружность)',
    shortLabel: 'Брезенхем',
    color: '#f97316',
    complexity: 'O(r)',
    description:
      'Целочисленный алгоритм средней точки для окружности. Строится первый октант по критерию p, а остальные семь получаются восемью симметричными отражениями.',
  }),
  ellipseCastle: Object.freeze({
    id: 'ellipseCastle',
    primitive: 'ellipse',
    label: 'Кастл–Питвей (эллипс)',
    shortLabel: 'Кастл–Питвей',
    color: '#8b5cf6',
    complexity: 'O(max(rx, ry))',
    description:
      'Целочисленный midpoint-алгоритм Кастла–Питвея для конического сечения. За итерацию выводятся четыре симметричные точки; высокие эллипсы транспонируются для устойчивости.',
  }),
  arcCastle: Object.freeze({
    id: 'arcCastle',
    primitive: 'arc',
    label: 'Кастл–Питвей (дуга)',
    shortLabel: 'Кастл–Питвей',
    color: '#ec4899',
    complexity: 'O(max(rx, ry))',
    description:
      'Тот же целочисленный эллипс, но на растр попадают только точки, нормированный угол которых лежит в диапазоне [start, end]. Обход — против часовой стрелки, углы заданы в градусах.',
  }),
  parabolaCastle: Object.freeze({
    id: 'parabolaCastle',
    primitive: 'parabola',
    label: 'Кастл–Питвей (парабола)',
    shortLabel: 'Кастл–Питвей',
    color: '#15803d',
    complexity: 'O(√(p·range))',
    description:
      'Целочисленный midpoint-алгоритм Кастла–Питвея для параболы: знак ошибки между кандидатными пикселями выбирает следующий пиксель, sin/cos и sqrt в цикле не используются. Ветви неограничены и обрезаются рамкой растра.',
  }),
  hyperbolaCastle: Object.freeze({
    id: 'hyperbolaCastle',
    primitive: 'hyperbola',
    label: 'Кастл–Питвей (гипербола)',
    shortLabel: 'Кастл–Питвей',
    color: '#dc2626',
    complexity: 'O(max(a, b, range))',
    description:
      'Целочисленный midpoint-алгоритм Кастла–Питвея для гиперболы. Кривая делится на две области (вблизи вершин и дальше от них), за итерацию выводятся четыре симметричные точки; ветви неограничены и обрезаются рамкой растра.',
  }),
});

export const PRESETS = Object.freeze([
  Object.freeze({
    id: 'line-bresenham-report',
    label: 'Отрезок (−6, 0) → (9, 4), Брезенхем',
    shortLabel: 'Пример из отчёта · Брезенхем',
    primitive: 'line',
    algorithm: 'bresenham',
    gridSize: '41x29',
    params: Object.freeze({ x0: -6, y0: 0, x1: 9, y1: 4 }),
  }),
  Object.freeze({
    id: 'line-wu-report',
    label: 'Тот же отрезок, сглаживание Ву',
    shortLabel: 'Тот же отрезок · Ву',
    primitive: 'line',
    algorithm: 'wu',
    gridSize: '41x29',
    params: Object.freeze({ x0: -6, y0: 0, x1: 9, y1: 4 }),
  }),
  Object.freeze({
    id: 'line-stepwise-octants',
    label: 'Пошаговый: длинный отрезок через октанты',
    shortLabel: 'Пошаговый · длинный отрезок',
    primitive: 'line',
    algorithm: 'stepwise',
    gridSize: '41x29',
    params: Object.freeze({ x0: -15, y0: -9, x1: 14, y1: 10 }),
  }),
  Object.freeze({
    id: 'line-dda-steep',
    label: 'ЦДА: крутой отрезок',
    shortLabel: 'ЦДА · крутой отрезок',
    primitive: 'line',
    algorithm: 'dda',
    gridSize: '41x29',
    params: Object.freeze({ x0: 4, y0: -13, x1: 10, y1: 14 }),
  }),
  Object.freeze({
    id: 'circle-r9',
    label: 'Окружность r = 9, Брезенхем',
    shortLabel: 'Окружность r = 9',
    primitive: 'circle',
    algorithm: 'circleBresenham',
    gridSize: '41x29',
    params: Object.freeze({ cx: 0, cy: 0, r: 9 }),
  }),
  Object.freeze({
    id: 'ellipse-12x7',
    label: 'Эллипс 12 × 7, Кастл–Питвей',
    shortLabel: 'Эллипс 12 × 7',
    primitive: 'ellipse',
    algorithm: 'ellipseCastle',
    gridSize: '41x29',
    params: Object.freeze({ cx: 0, cy: 0, rx: 12, ry: 7 }),
  }),
  Object.freeze({
    id: 'arc-12x7',
    label: 'Дуга 12 × 7, 20°–250°',
    shortLabel: 'Дуга 12 × 7, 20°–250°',
    primitive: 'arc',
    algorithm: 'arcCastle',
    gridSize: '41x29',
    params: Object.freeze({ cx: 0, cy: 0, rx: 12, ry: 7, start: 20, end: 250 }),
  }),
  Object.freeze({
    id: 'parabola-p8-right',
    label: 'Парабола p = 8, ветви вправо',
    shortLabel: 'Парабола p = 8',
    primitive: 'parabola',
    algorithm: 'parabolaCastle',
    gridSize: '41x29',
    params: Object.freeze({ cx: -10, cy: 0, p: 8, dir: 0 }),
  }),
  Object.freeze({
    id: 'hyperbola-12x7',
    label: 'Гипербола a = 12, b = 7, горизонтальная ось',
    shortLabel: 'Гипербола 12 × 7',
    primitive: 'hyperbola',
    algorithm: 'hyperbolaCastle',
    gridSize: '41x29',
    params: Object.freeze({ cx: 0, cy: 0, a: 12, b: 7, axis: 0 }),
  }),
]);

export const DEFAULT_PARAMS = Object.freeze({
  x0: -6,
  y0: 0,
  x1: 9,
  y1: 4,
  cx: 0,
  cy: 0,
  r: 9,
  rx: 12,
  ry: 7,
  start: 20,
  end: 250,
  p: 8,
  dir: 0,
  a: 12,
  b: 8,
  axis: 0,
});

const RUNNERS = Object.freeze({
  stepwise: (target, p) => RasterEngine.stepwiseLine(target, p.x0, p.y0, p.x1, p.y1),
  dda: (target, p) => RasterEngine.ddaLine(target, p.x0, p.y0, p.x1, p.y1),
  bresenham: (target, p) => RasterEngine.bresenhamLine(target, p.x0, p.y0, p.x1, p.y1),
  wu: (target, p) => RasterEngine.wuLine(target, p.x0, p.y0, p.x1, p.y1),
  circleBresenham: (target, p) => RasterEngine.bresenhamCircle(target, p.cx, p.cy, p.r),
  ellipseCastle: (target, p) => RasterEngine.castlePitewayEllipse(target, p.cx, p.cy, p.rx, p.ry),
  arcCastle: (target, p) => RasterEngine.castlePitewayArc(
    target,
    p.cx,
    p.cy,
    p.rx,
    p.ry,
    (p.start * Math.PI) / 180,
    (p.end * Math.PI) / 180,
  ),
  parabolaCastle: (target, p, bounds) => RasterEngine.castlePitewayParabola(
    target,
    p.cx,
    p.cy,
    p.p,
    p.dir,
    bounds,
  ),
  hyperbolaCastle: (target, p, bounds) => RasterEngine.castlePitewayHyperbola(
    target,
    p.cx,
    p.cy,
    p.a,
    p.b,
    p.axis,
    bounds,
  ),
});

const TRACERS = Object.freeze({
  stepwise: (p) => traceStepwiseLine(p.x0, p.y0, p.x1, p.y1),
  dda: (p) => traceDdaLine(p.x0, p.y0, p.x1, p.y1),
  bresenham: (p) => traceBresenhamLine(p.x0, p.y0, p.x1, p.y1),
  wu: (p) => traceWuLine(p.x0, p.y0, p.x1, p.y1),
  circleBresenham: (p) => traceBresenhamCircle(p.cx, p.cy, p.r),
  ellipseCastle: (p) => traceCastlePiteway(p.cx, p.cy, p.rx, p.ry),
  arcCastle: (p) => traceCastlePiteway(p.cx, p.cy, p.rx, p.ry),
  parabolaCastle: (p) => traceCastlePitewayParabola(p.cx, p.cy, p.p, p.dir),
  hyperbolaCastle: (p) => traceCastlePitewayHyperbola(p.cx, p.cy, p.a, p.b, p.axis),
});

function now() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clampParam(name, value) {
  const def = PARAM_DEFS[name];
  if (!def) return undefined;
  const numeric = Number(value);
  const safe = Number.isFinite(numeric) ? numeric : def.default;
  return clamp(Math.round(safe), def.min, def.max);
}

function normalizeParams(input) {
  const source = input && typeof input === 'object' ? input : {};
  const params = {};
  for (const name of Object.keys(PARAM_DEFS)) {
    params[name] = clampParam(name, source[name]);
  }
  return params;
}

function quadrantRoman(index) {
  return ROMAN[clamp(index, 0, 3)];
}

function describePosition(primitiveId, params) {
  if (primitiveId === 'line') {
    const dx = params.x1 - params.x0;
    const dy = params.y1 - params.y0;
    if (dx === 0 && dy === 0) return 'точка · центр растра';
    const degrees = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const octant = Math.floor(degrees / 45);
    const quadrant = Math.floor(degrees / 90);
    return `октант ${octant} из 8 · ${quadrantRoman(quadrant)} квадрант`;
  }
  if (primitiveId === 'circle') {
    return 'все 4 квадранта · 8-кратная симметрия';
  }
  if (primitiveId === 'ellipse') {
    return 'все 4 квадранта · 4 точки за итерацию';
  }
  if (primitiveId === 'parabola') {
    const labels = ['ветви вправо', 'ветви влево', 'ветви вверх', 'ветви вниз'];
    return `${labels[params.dir] || labels[0]} · симметрия относительно оси`;
  }
  if (primitiveId === 'hyperbola') {
    return params.axis === 1
      ? 'две ветви · вертикальная ось'
      : 'две ветви · горизонтальная ось';
  }
  const rawSweep = params.end - params.start;
  if (Math.abs(rawSweep) >= 360) return 'полный эллипс · все 4 квадранта';
  let sweep = rawSweep % 360;
  if (sweep < 0) sweep += 360;
  const start = ((params.start % 360) + 360) % 360;
  const quadrants = new Set();
  const samples = Math.max(1, Math.ceil(sweep));
  for (let step = 0; step <= samples; step += 1) {
    const angle = (start + (sweep * step) / samples) % 360;
    quadrants.add(Math.floor(angle / 90));
  }
  const list = Array.from(quadrants).sort((a, b) => a - b).map(quadrantRoman).join(', ');
  return `дуга ${Math.round(params.start)}°…${Math.round(params.end)}° · квадранты ${list}`;
}

function baseState() {
  const firstPreset = PRESETS[0];
  return {
    primitive: firstPreset.primitive,
    algorithm: firstPreset.algorithm,
    params: { ...DEFAULT_PARAMS, ...firstPreset.params },
    gridSize: firstPreset.gridSize,
    zoom: 20,
    showGrid: true,
    showAxes: true,
    showLabels: true,
    presetId: firstPreset.id,
  };
}

function normalizeState(input) {
  const fallback = baseState();
  const source = input && typeof input === 'object' ? input : {};
  const primitive = PRIMITIVES[source.primitive] ? source.primitive : fallback.primitive;
  const allowedAlgorithms = PRIMITIVES[primitive].algorithms;
  const algorithm = allowedAlgorithms.includes(source.algorithm)
    ? source.algorithm
    : allowedAlgorithms[0];
  const gridSize = GRID_SIZES.some((item) => item.id === source.gridSize)
    ? source.gridSize
    : fallback.gridSize;
  const zoomNumber = Number(source.zoom);
  const zoom = Number.isFinite(zoomNumber) ? clamp(Math.round(zoomNumber), 10, 40) : fallback.zoom;
  return {
    primitive,
    algorithm,
    params: normalizeParams(source.params || fallback.params),
    gridSize,
    zoom,
    showGrid: source.showGrid !== false,
    showAxes: source.showAxes !== false,
    showLabels: source.showLabels !== false,
    presetId: typeof source.presetId === 'string' ? source.presetId : 'custom',
  };
}

export function createInitialState() {
  return normalizeState(baseState());
}

export class RasterModel {
  /**
   * @param {object} [initialState]
   */
  constructor(initialState) {
    this.state = normalizeState(initialState || baseState());
    this.listeners = new Set();
  }

  /** @returns {object} копия состояния */
  getState() {
    return {
      ...this.state,
      params: { ...this.state.params },
    };
  }

  /**
   * @param {(state: object, reason: string) => void} listener
   * @returns {() => void} отписка
   */
  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function');
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _notify(reason) {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot, reason);
    }
  }

  setPrimitive(id) {
    const primitive = PRIMITIVES[id];
    if (!primitive) return false;
    if (this.state.primitive === id) return false;
    this.state.primitive = id;
    if (!primitive.algorithms.includes(this.state.algorithm)) {
      this.state.algorithm = primitive.algorithms[0];
    }
    this.state.presetId = 'custom';
    this._notify('primitive');
    return true;
  }

  setAlgorithm(id) {
    const algorithm = ALGORITHMS[id];
    if (!algorithm) return false;
    if (!PRIMITIVES[this.state.primitive].algorithms.includes(id)) return false;
    if (this.state.algorithm === id) return false;
    this.state.algorithm = id;
    this.state.presetId = 'custom';
    this._notify('algorithm');
    return true;
  }

  setParam(name, value) {
    if (!PARAM_DEFS[name]) return false;
    const next = clampParam(name, value);
    if (this.state.params[name] === next) return false;
    this.state.params[name] = next;
    this.state.presetId = 'custom';
    this._notify('param');
    return true;
  }

  setParams(partial) {
    if (!partial || typeof partial !== 'object') return false;
    let changed = false;
    for (const [name, value] of Object.entries(partial)) {
      if (!PARAM_DEFS[name]) continue;
      const next = clampParam(name, value);
      if (this.state.params[name] !== next) {
        this.state.params[name] = next;
        changed = true;
      }
    }
    if (changed) {
      this.state.presetId = 'custom';
      this._notify('param');
    }
    return changed;
  }

  setGridSize(id) {
    if (!GRID_SIZES.some((item) => item.id === id)) return false;
    if (this.state.gridSize === id) return false;
    this.state.gridSize = id;
    this.state.presetId = 'custom';
    this._notify('grid');
    return true;
  }

  setZoom(value) {
    const numeric = Number(value);
    const next = Number.isFinite(numeric) ? clamp(Math.round(numeric), 10, 40) : this.state.zoom;
    if (this.state.zoom === next) return false;
    this.state.zoom = next;
    this._notify('zoom');
    return true;
  }

  setToggle(name, value) {
    const key = name === 'grid' ? 'showGrid' : name === 'axes' ? 'showAxes' : name === 'labels' ? 'showLabels' : null;
    if (!key) return false;
    const next = Boolean(value);
    if (this.state[key] === next) return false;
    this.state[key] = next;
    this._notify('toggle');
    return true;
  }

  applyPreset(identifier) {
    const index = typeof identifier === 'number'
      ? identifier
      : PRESETS.findIndex((preset) => preset.id === identifier);
    const preset = PRESETS[index];
    if (!preset) return false;
    this.state.primitive = preset.primitive;
    this.state.algorithm = preset.algorithm;
    this.state.gridSize = preset.gridSize || this.state.gridSize;
    this.state.params = normalizeParams({ ...DEFAULT_PARAMS, ...preset.params });
    this.state.presetId = preset.id;
    this._notify('preset');
    return true;
  }

  cyclePreset() {
    const currentIndex = PRESETS.findIndex((preset) => preset.id === this.state.presetId);
    const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % PRESETS.length;
    return this.applyPreset(nextIndex);
  }

  reset() {
    this.state = createInitialState();
    this._notify('reset');
    return this.getState();
  }

  /**
   * Строит виртуальный растр и трассировку для текущего состояния.
   *
   * @returns {object} payload: { ok, error, state, primitive, algorithm, params,
   *   grid, width, height, minX, minY, maxX, maxY, stats, trace, traceNoteExtra }
   */
  build() {
    const state = this.getState();
    const primitive = PRIMITIVES[state.primitive];
    const algorithm = ALGORITHMS[state.algorithm] || ALGORITHMS[primitive.algorithms[0]];
    const size = GRID_SIZES.find((item) => item.id === state.gridSize) || GRID_SIZES[0];
    const width = size.width;
    const height = size.height;
    const minX = -Math.floor(width / 2);
    const minY = -Math.floor(height / 2);
    const maxX = minX + width - 1;
    const maxY = minY + height - 1;

    const grid = new VirtualGrid(width, height);
    const target = {
      setPixel(x, y, intensity = 1) {
        grid.setPixel(Math.round(x) - minX, Math.round(y) - minY, intensity);
      },
    };

    let plots = 0;
    let elapsedMs = 0;
    let error = null;
    const startedAt = now();
    try {
      const result = RUNNERS[algorithm.id](target, state.params, {
        minX,
        maxX,
        minY,
        maxY,
      });
      plots = Number(result && result.plots) || 0;
    } catch (caught) {
      error = caught && caught.message ? caught.message : String(caught);
    }
    elapsedMs = Math.max(0, now() - startedAt);

    let trace = null;
    try {
      trace = TRACERS[algorithm.id](state.params);
    } catch (caught) {
      if (!error) {
        error = caught && caught.message ? caught.message : String(caught);
      }
    }

    const stats = {
      filled: grid.countFilled(),
      plots,
      totalSteps: trace ? trace.totalSteps : 0,
      rowsShown: trace ? trace.rows.length : 0,
      elapsedMs,
      position: describePosition(state.primitive, state.params),
      complexity: algorithm.complexity,
      grid: `${width} × ${height}`,
      gridRange: `x ∈ [${minX}; ${maxX}], y ∈ [${minY}; ${maxY}]`,
      cells: width * height,
    };

    const traceNoteExtra = state.primitive === 'arc'
      ? 'Таблица трассировки показывает итерации полного эллипса; на растр попадают только точки, лежащие внутри заданного углового диапазона.'
      : '';

    return {
      ok: !error,
      error,
      state,
      primitive,
      algorithm,
      params: { ...state.params },
      grid,
      width,
      height,
      minX,
      minY,
      maxX,
      maxY,
      stats,
      trace,
      traceNoteExtra,
    };
  }
}

export { TAU };
