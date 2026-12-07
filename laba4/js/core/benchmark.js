import { RasterEngine } from './rasterEngine.js';
import { VirtualGrid } from './virtualGrid.js';

/**
 * Набор алгоритмов растеризации отрезка для бенчмарка.
 * Поле run — чистая функция движка, не зависящая от интерфейса.
 */
export const LINE_ALGORITHMS = Object.freeze([
  { id: 'stepwise', label: 'Пошаговый', run: RasterEngine.stepwiseLine },
  { id: 'dda', label: 'ЦДА', run: RasterEngine.ddaLine },
  { id: 'bresenham', label: 'Брезенхем', run: RasterEngine.bresenhamLine },
  { id: 'wu', label: 'Ву', run: RasterEngine.wuLine },
]);

/**
 * Алгоритм окружности для бенчмарка.
 */
export const CIRCLE_ALGORITHM = Object.freeze({
  id: 'bresenhamCircle',
  label: 'Брезенхем (окружность)',
  run: RasterEngine.bresenhamCircle,
});

/**
 * Параметры бенчмарка по умолчанию.
 */
export const DEFAULT_BENCHMARK = Object.freeze({
  width: 1024,
  height: 1024,
  lineCount: 100000,
  circleCount: 50000,
  seed: 0x4c414234,
  repetitions: 1,
  lengthCount: 20000,
  lengths: Object.freeze([8, 16, 32, 64, 128, 256, 512]),
  counts: Object.freeze([1000, 5000, 10000, 25000, 50000, 100000]),
  circleCounts: Object.freeze([500, 1000, 2500, 5000, 10000, 25000, 50000]),
});

const TAU = Math.PI * 2;

/**
 * Запускает синхронный бенчмарк чистой растеризации.
 *
 * Время измеряется высокоточным таймером (performance.now, если доступен,
 * иначе Date.now). Для основного набора берётся медиана из repetitions
 * прогонов; очистка сетки и подсчёт пикселей выполняются вне таймера.
 * Одна и та же сетка переиспользуется для всех примитивов.
 *
 * @param {Partial<typeof DEFAULT_BENCHMARK>} [options={}]
 * @param {{onProgress?: (progress: {phase: string, done: number, total: number, message?: string}) => void}} [hooks={}]
 * @returns {object} результат бенчмарка
 */
export function runBenchmark(options = {}, hooks = {}) {
  const config = normalizeConfig(options);
  const rng = createRng(config.seed);
  const grid = new VirtualGrid(config.width, config.height);
  const progress = typeof hooks.onProgress === 'function' ? hooks.onProgress : null;

  const report = (phase, done, total, message) => {
    if (!progress) return;
    try {
      progress({ phase, done, total, message });
    } catch {
      // Ошибки пользовательского прогресс-хука не должны ломать бенчмарк.
    }
  };

  report('generate', 0, 3, 'Генерация линий');
  const maxLineCount = Math.max(config.lineCount, ...config.counts, 1);
  const lines = generateLines(rng, config, maxLineCount);
  const octants = countOctants(lines, config.lineCount);

  report('generate', 1, 3, 'Генерация окружностей');
  const maxCircleCount = Math.max(config.circleCount, ...config.circleCounts, 1);
  const circles = generateCircles(rng, config, maxCircleCount);

  report('generate', 2, 3, 'Генерация линий фиксированной длины');
  const lengthSets = config.lengths.map((length) => (
    generateFixedLengthLines(rng, config, length, config.lengthCount)
  ));

  report('generate', 3, 3, 'Генерация завершена');

  const mainLines = lines.slice(0, config.lineCount);
  const mainCircles = circles.slice(0, config.circleCount);

  // Прогрев алгоритмов вне таймера.
  warmupLines(grid, mainLines);
  warmupCircles(grid, mainCircles);

  report('main', 0, 4 + 1, 'Основной набор: линии');
  const lineResults = [];
  for (let index = 0; index < LINE_ALGORITHMS.length; index += 1) {
    const algorithm = LINE_ALGORITHMS[index];
    const totalMs = measureMedian(grid, () => runLines(grid, algorithm.run, mainLines), config.repetitions);
    const pixels = grid.countFilled();
    lineResults.push({
      id: algorithm.id,
      label: algorithm.label,
      totalMs,
      perPrimitiveUs: (totalMs * 1000) / Math.max(1, config.lineCount),
      pixels,
      pixelsPerPrimitive: pixels / Math.max(1, config.lineCount),
    });
    report('main', index + 1, 4 + 1, `Линии: ${algorithm.label}`);
  }

  report('main', 4, 5, 'Основной набор: окружности');
  const circleTotalMs = measureMedian(grid, () => runCircles(grid, mainCircles), config.repetitions);
  const circlePixels = grid.countFilled();
  let totalRadius = 0;
  for (let i = 0; i < mainCircles.length; i += 1) totalRadius += mainCircles[i].r;
  const circleResults = [{
    id: CIRCLE_ALGORITHM.id,
    label: CIRCLE_ALGORITHM.label,
    totalMs: circleTotalMs,
    perPrimitiveUs: (circleTotalMs * 1000) / Math.max(1, config.circleCount),
    pixels: circlePixels,
    totalRadius,
    meanRadius: totalRadius / Math.max(1, mainCircles.length),
  }];
  report('main', 5, 5, 'Основной набор завершён');

  // Серия по количеству линий.
  const countSeries = {
    counts: [...config.counts],
    lines: Object.fromEntries(LINE_ALGORITHMS.map((algorithm) => [algorithm.id, []])),
    circles: [],
  };
  const seriesTotal = config.counts.length * LINE_ALGORITHMS.length
    + config.circleCounts.length
    + config.lengths.length * LINE_ALGORITHMS.length;
  let seriesDone = 0;

  for (const count of config.counts) {
    const subset = lines.slice(0, count);
    for (const algorithm of LINE_ALGORITHMS) {
      countSeries.lines[algorithm.id].push(
        measureOnce(grid, () => runLines(grid, algorithm.run, subset)),
      );
      seriesDone += 1;
      report('countSeries', seriesDone, seriesTotal, `Серия count: ${count}, ${algorithm.label}`);
    }
  }

  for (const count of config.circleCounts) {
    const subset = circles.slice(0, count);
    countSeries.circles.push(measureOnce(grid, () => runCircles(grid, subset)));
    seriesDone += 1;
    report('countSeries', seriesDone, seriesTotal, `Серия count: окружности ${count}`);
  }

  // Серия по длине линий при фиксированном количестве.
  const lengthSeries = {
    lengths: [...config.lengths],
    lines: Object.fromEntries(LINE_ALGORITHMS.map((algorithm) => [algorithm.id, []])),
  };

  for (let i = 0; i < config.lengths.length; i += 1) {
    const subset = lengthSets[i];
    for (const algorithm of LINE_ALGORITHMS) {
      lengthSeries.lines[algorithm.id].push(
        measureOnce(grid, () => runLines(grid, algorithm.run, subset)),
      );
      seriesDone += 1;
      report('lengthSeries', seriesDone, seriesTotal, `Серия length: ${config.lengths[i]} px, ${algorithm.label}`);
    }
  }

  const byId = Object.fromEntries(lineResults.map((item) => [item.id, item]));
  const bresenhamMs = byId.bresenham.totalMs;
  const ddaMs = byId.dda.totalMs;
  const wuMs = byId.wu.totalMs;
  const stepwiseMs = byId.stepwise.totalMs;

  const linePixelsAvg = lineResults.reduce((sum, item) => sum + item.pixels, 0) / lineResults.length;
  const circleRadiusAvg = circleResults[0].meanRadius;

  return {
    generatedAt: new Date().toISOString(),
    config,
    lines: lineResults,
    circles: circleResults,
    countSeries,
    lengthSeries,
    octants,
    meta: {
      timing: 'median',
      repetitions: config.repetitions,
      lineCount: config.lineCount,
      circleCount: config.circleCount,
      linePixelsAvg,
      circlePixels: circlePixels,
      circleRadiusAvg,
      stepwiseVsBresenham: safeRatio(stepwiseMs, bresenhamMs),
      ddaVsBresenham: safeRatio(ddaMs, bresenhamMs),
      wuVsBresenham: safeRatio(wuMs, bresenhamMs),
      circlePerPrimitiveUs: circleResults[0].perPrimitiveUs,
      octantsCovered: octants.filter((value) => value > 0).length,
    },
  };
}

/**
 * @param {Partial<typeof DEFAULT_BENCHMARK>} options
 * @returns {typeof DEFAULT_BENCHMARK}
 */
function normalizeConfig(options) {
  const merged = { ...DEFAULT_BENCHMARK, ...(options || {}) };
  return {
    ...merged,
    width: positiveInt(merged.width, DEFAULT_BENCHMARK.width),
    height: positiveInt(merged.height, DEFAULT_BENCHMARK.height),
    lineCount: positiveInt(merged.lineCount, DEFAULT_BENCHMARK.lineCount),
    circleCount: positiveInt(merged.circleCount, DEFAULT_BENCHMARK.circleCount),
    seed: Number.isFinite(merged.seed) ? (merged.seed >>> 0) : DEFAULT_BENCHMARK.seed,
    repetitions: positiveInt(merged.repetitions, DEFAULT_BENCHMARK.repetitions),
    lengthCount: positiveInt(merged.lengthCount, DEFAULT_BENCHMARK.lengthCount),
    lengths: normalizeNumberList(merged.lengths, DEFAULT_BENCHMARK.lengths, 1),
    counts: normalizeNumberList(merged.counts, DEFAULT_BENCHMARK.counts, 1),
    circleCounts: normalizeNumberList(merged.circleCounts, DEFAULT_BENCHMARK.circleCounts, 1),
  };
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveInt(value, fallback) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number >= 1 ? number : fallback;
}

/**
 * @param {unknown} value
 * @param {readonly number[]} fallback
 * @param {number} minimum
 * @returns {number[]}
 */
function normalizeNumberList(value, fallback, minimum) {
  const source = Array.isArray(value) ? value : fallback;
  const list = source
    .map((item) => Math.floor(Number(item)))
    .filter((item) => Number.isFinite(item) && item >= minimum);
  return list.length > 0 ? list : [...fallback];
}

/**
 * Mulberry32: детерминированный ГПСЧ с 32-битным состоянием.
 * @param {number} seed
 * @returns {() => number}
 */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {() => number} rng
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function randomInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * Направление внутри октанта 0..7 (по 45°).
 * @param {number} octant
 * @param {() => number} rng
 * @returns {[number, number]}
 */
function octantDirection(octant, rng) {
  const angle = octant * (Math.PI / 4) + rng() * (Math.PI / 4);
  return [Math.cos(angle), Math.sin(angle)];
}

/**
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {number} номер октанта 0..7
 */
function octantOf(x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steep = Math.abs(dy) > Math.abs(dx);
  if (!steep) {
    if (dx >= 0) return dy >= 0 ? 0 : 7;
    return dy >= 0 ? 3 : 4;
  }
  if (dx >= 0) return dy >= 0 ? 1 : 6;
  return dy >= 0 ? 2 : 5;
}

/**
 * @param {{x0:number,y0:number,x1:number,y1:number}[]} lines
 * @param {number} count
 * @returns {number[]}
 */
function countOctants(lines, count) {
  const counts = new Array(8).fill(0);
  const limit = Math.min(count, lines.length);
  for (let i = 0; i < limit; i += 1) {
    const line = lines[i];
    counts[octantOf(line.x0, line.y0, line.x1, line.y1)] += 1;
  }
  return counts;
}

/**
 * Генерирует «веер» линий вокруг центра сетки.
 * @param {() => number} rng
 * @param {typeof DEFAULT_BENCHMARK} config
 * @param {number} count
 * @returns {{x0:number,y0:number,x1:number,y1:number}[]}
 */
function generateLines(rng, config, count) {
  const { width, height } = config;
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const jitter = Math.min(32, Math.max(0, Math.floor(Math.min(width, height) * 0.05)));
  const maxLength = Math.max(2, Math.min(320, Math.floor(Math.min(width, height) / 2)));
  const minLength = Math.min(12, maxLength);
  const lines = [];

  for (let i = 0; i < count; i += 1) {
    const octant = i % 8;
    const [ux, uy] = octantDirection(octant, rng);
    const startX = clampInt(Math.round(centerX + (rng() * 2 - 1) * jitter), 0, width - 1);
    const startY = clampInt(Math.round(centerY + (rng() * 2 - 1) * jitter), 0, height - 1);
    const wanted = randomInt(rng, minLength, Math.max(minLength, maxLength));
    const maxT = maxRayLength(startX, startY, ux, uy, width, height);
    const length = Math.max(1, Math.min(wanted, maxT));
    const endX = clampInt(Math.round(startX + ux * length), 0, width - 1);
    const endY = clampInt(Math.round(startY + uy * length), 0, height - 1);
    lines.push({ x0: startX, y0: startY, x1: endX, y1: endY });
  }
  return lines;
}

/**
 * Линии фиксированной длины, центрированные в сетке.
 * @param {() => number} rng
 * @param {typeof DEFAULT_BENCHMARK} config
 * @param {number} length
 * @param {number} count
 * @returns {{x0:number,y0:number,x1:number,y1:number}[]}
 */
function generateFixedLengthLines(rng, config, length, count) {
  const { width, height } = config;
  const centerX = (width - 1) / 2;
  const centerY = (height - 1) / 2;
  const maxFit = Math.max(1, Math.floor(2 * Math.min(centerX, centerY)));
  const effective = Math.min(length, maxFit);
  const lines = [];

  for (let i = 0; i < count; i += 1) {
    const octant = i % 8;
    const [ux, uy] = octantDirection(octant, rng);
    const half = effective / 2;
    const startX = clampInt(Math.round(centerX - ux * half), 0, width - 1);
    const startY = clampInt(Math.round(centerY - uy * half), 0, height - 1);
    const endX = clampInt(Math.round(centerX + ux * half), 0, width - 1);
    const endY = clampInt(Math.round(centerY + uy * half), 0, height - 1);
    lines.push({ x0: startX, y0: startY, x1: endX, y1: endY });
  }
  return lines;
}

/**
 * Окружности со случайными центрами и радиусами, целиком внутри сетки.
 * @param {() => number} rng
 * @param {typeof DEFAULT_BENCHMARK} config
 * @param {number} count
 * @returns {{cx:number,cy:number,r:number}[]}
 */
function generateCircles(rng, config, count) {
  const { width, height } = config;
  const maxRadius = Math.max(0, Math.min(200, Math.floor(Math.min(width, height) / 4)));
  const circles = [];
  for (let i = 0; i < count; i += 1) {
    const r = maxRadius >= 1 ? randomInt(rng, 1, maxRadius) : 0;
    const minX = r;
    const maxX = width - 1 - r;
    const minY = r;
    const maxY = height - 1 - r;
    const cx = minX <= maxX ? randomInt(rng, minX, maxX) : Math.floor((width - 1) / 2);
    const cy = minY <= maxY ? randomInt(rng, minY, maxY) : Math.floor((height - 1) / 2);
    circles.push({ cx, cy, r });
  }
  return circles;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number} ux
 * @param {number} uy
 * @param {number} width
 * @param {number} height
 * @returns {number}
 */
function maxRayLength(x, y, ux, uy, width, height) {
  let t = Infinity;
  if (ux > 1e-12) t = Math.min(t, (width - 1 - x) / ux);
  else if (ux < -1e-12) t = Math.min(t, (0 - x) / ux);
  if (uy > 1e-12) t = Math.min(t, (height - 1 - y) / uy);
  else if (uy < -1e-12) t = Math.min(t, (0 - y) / uy);
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clampInt(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * @param {() => number} rng
 * @returns {number} отношение или 0
 */
function safeRatio(value, base) {
  if (!(base > 0) || !Number.isFinite(value)) return 0;
  return value / base;
}

/**
 * @returns {number} миллисекунды
 */
function nowMs() {
  const perf = globalThis.performance;
  if (perf && typeof perf.now === 'function') return perf.now();
  return Date.now();
}

/**
 * @param {VirtualGrid} grid
 * @param {(target: VirtualGrid, x0:number, y0:number, x1:number, y1:number) => unknown} run
 * @param {{x0:number,y0:number,x1:number,y1:number}[]} lines
 * @returns {void}
 */
function runLines(grid, run, lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    run(grid, line.x0, line.y0, line.x1, line.y1);
  }
}

/**
 * @param {VirtualGrid} grid
 * @param {{cx:number,cy:number,r:number}[]} circles
 * @returns {void}
 */
function runCircles(grid, circles) {
  for (let i = 0; i < circles.length; i += 1) {
    const circle = circles[i];
    CIRCLE_ALGORITHM.run(grid, circle.cx, circle.cy, circle.r);
  }
}

/**
 * @param {VirtualGrid} grid
 * @param {{x0:number,y0:number,x1:number,y1:number}[]} lines
 * @returns {void}
 */
function warmupLines(grid, lines) {
  const count = Math.min(500, lines.length);
  for (let i = 0; i < LINE_ALGORITHMS.length; i += 1) {
    grid.clear();
    const algorithm = LINE_ALGORITHMS[i];
    for (let j = 0; j < count; j += 1) {
      const line = lines[j];
      algorithm.run(grid, line.x0, line.y0, line.x1, line.y1);
    }
  }
  grid.clear();
}

/**
 * @param {VirtualGrid} grid
 * @param {{cx:number,cy:number,r:number}[]} circles
 * @returns {void}
 */
function warmupCircles(grid, circles) {
  const count = Math.min(200, circles.length);
  grid.clear();
  for (let i = 0; i < count; i += 1) {
    const circle = circles[i];
    CIRCLE_ALGORITHM.run(grid, circle.cx, circle.cy, circle.r);
  }
  grid.clear();
}

/**
 * Один замер; очистка сетки — вне таймера.
 * @param {() => void} body
 * @returns {number} миллисекунды
 */
function measureOnce(grid, body) {
  grid.clear();
  const start = nowMs();
  body();
  return nowMs() - start;
}

/**
 * Медиана repetitions прогонов.
 * @param {VirtualGrid} grid
 * @param {() => void} body
 * @param {number} repetitions
 * @returns {number}
 */
function measureMedian(grid, body, repetitions) {
  const samples = [];
  for (let i = 0; i < repetitions; i += 1) {
    samples.push(measureOnce(grid, body));
  }
  samples.sort((a, b) => a - b);
  const middle = samples.length >> 1;
  if (samples.length % 2 === 1) return samples[middle];
  return (samples[middle - 1] + samples[middle]) / 2;
}

export { nowMs };
