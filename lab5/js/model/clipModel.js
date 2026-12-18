/**
 * Модельный слой лабораторной работы №5: отсечение отрезков и многоугольников.
 *
 * Модуль не зависит от DOM (никаких document/window/canvas). Он связывает
 * готовое вычислительное ядро (js/core/*) с интерфейсом приложения: хранит
 * состояние (режим, алгоритмы, окно, данные), строит паспорт отрисовки и
 * собирает статистику. Единственный побочный эффект — кэш квадродерева.
 */

import { EPS, nearlyEqual, isFiniteNumber, clamp } from '../core/epsilon.js';
import { normalizeRect } from '../core/aabb.js';
import {
  createOpStats,
  cloneOpStats,
  opStatsTotal,
} from '../core/stats.js';
import { parseInput } from '../core/parser.js';
import {
  generateSegments as genSegments,
  generateClusteredSegments as genClusteredSegments,
} from '../core/generator.js';
import {
  SEGMENT_ALGORITHMS,
  clipSegment,
  clipAllSegments,
  clipSutherlandCohen,
  clipLiangBarsky,
} from '../core/segmentClip.js';
import { clipSegmentsByIndices, clipAllWithIndex } from '../core/batch.js';
import { buildSegmentQuadtree, querySegmentCandidates } from '../core/quadtree.js';
import {
  POLYGON_ALGORITHMS,
  clipPolygon,
  polygonArea,
  loopsTotalArea,
} from '../core/polygonClip.js';
import { clipPolygonWeilerAtherton } from '../core/weilerAtherton.js';

/** Режимы работы модели. */
export const MODES = Object.freeze({ SEGMENTS: 'segments', POLYGONS: 'polygons' });

/** Входные данные из задания: 8 отрезков и окно 0 0 10 10. */
export const SAMPLE_TEXT = `8
-5 5 5 5
1 1 9 9
5 -5 5 15
-5 -5 15 15
-5 5 5 -5
0 2 0 8
10 2 10 8
5 5 5 5
0 0 10 10
`;

/** Порядок идентификаторов полигональных пресетов. */
export const POLYGON_PRESET_IDS = Object.freeze([
  'l-shape',
  'u-shape',
  'star',
  'hole',
  'figure-eight',
  'comb',
]);

/** Русские подписи полигональных пресетов. */
export const POLYGON_PRESET_LABELS = Object.freeze({
  'l-shape': 'L-образ (вогнутый)',
  'u-shape': 'U-образ (распад на 2 части)',
  star: 'Звезда (невыпуклая)',
  hole: 'Квадрат с дырой',
  'figure-eight': 'Восьмёрка (самопересечение)',
  comb: 'Гребёнка (много зубьев)',
});

/** Семя по умолчанию: "LAB5" в ASCII. */
const DEFAULT_SEED = 0x4c414235;

/** Допуск для проверок в runDegenerateCases. */
const DEGENERATE_TOL = 1e-6;

/**
 * Замер времени без зависимости от браузерного API.
 * @returns {number} миллисекунды
 */
const now = (() => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return () => performance.now();
  }
  return () => Date.now();
})();

/* ------------------------------------------------------------------ */
/* Пресеты многоугольников и текстовый формат.                         */
/* ------------------------------------------------------------------ */

function cloneLoops(loops) {
  return loops.map((loop) => loop.map((p) => ({ x: p.x, y: p.y })));
}

/**
 * Возвращает НОВУЮ глубокую копию контуров пресета.
 * Все координаты подобраны так, чтобы фигура пересекала окно 0 0 10 10.
 *
 * @param {string} id
 * @returns {Array<Array<{x:number,y:number}>>}
 * @throws {Error} если id неизвестен
 */
export function presetLoops(id) {
  if (id === 'l-shape') {
    return cloneLoops([[
      { x: -5, y: -5 },
      { x: 15, y: -5 },
      { x: 15, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 15 },
      { x: -5, y: 15 },
    ]]);
  }

  if (id === 'u-shape') {
    return cloneLoops([[
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 10 },
      { x: 0, y: 10 },
    ]]);
  }

  if (id === 'star') {
    // 5-конечная звезда: 10 вершин, чередование внешнего и внутреннего радиусов.
    const centerX = 5;
    const centerY = 5;
    const outer = 11;
    const inner = 4.5;
    const startAngle = -Math.PI / 2;
    const points = [];
    for (let i = 0; i < 10; i += 1) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = startAngle + (i * Math.PI) / 5;
      points.push({
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle),
      });
    }
    return [points];
  }

  if (id === 'hole') {
    let outer = [
      { x: -2, y: -2 },
      { x: 12, y: -2 },
      { x: 12, y: 12 },
      { x: -2, y: 12 },
    ];
    let inner = [
      { x: 2, y: 2 },
      { x: 2, y: 8 },
      { x: 8, y: 8 },
      { x: 8, y: 2 },
    ];
    // Внешний контур должен быть CCW (площадь > 0), дырка — CW (площадь < 0).
    if (polygonArea(outer) < 0) outer = outer.slice().reverse();
    if (polygonArea(inner) > 0) inner = inner.slice().reverse();
    return cloneLoops([outer, inner]);
  }

  if (id === 'figure-eight') {
    return cloneLoops([[
      { x: -5, y: 2 },
      { x: 5, y: 8 },
      { x: 5, y: 2 },
      { x: -5, y: 8 },
    ]]);
  }

  if (id === 'comb') {
    return cloneLoops([[
      { x: -6, y: -4 },
      { x: 16, y: -4 },
      { x: 16, y: 14 },
      { x: 12, y: 14 },
      { x: 12, y: 2 },
      { x: 10, y: 2 },
      { x: 10, y: 14 },
      { x: 8, y: 14 },
      { x: 8, y: 2 },
      { x: 6, y: 2 },
      { x: 6, y: 14 },
      { x: 4, y: 14 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 14 },
      { x: -6, y: 14 },
    ]]);
  }

  throw new Error(`Неизвестный пресет многоугольника: ${id}`);
}

/** Удаляет комментарий (# или //) из строки. */
function stripComment(line) {
  let cut = line.length;
  const hash = line.indexOf('#');
  if (hash >= 0) cut = Math.min(cut, hash);
  const slash = line.indexOf('//');
  if (slash >= 0) cut = Math.min(cut, slash);
  return line.slice(0, cut);
}

/**
 * Разбирает текстовый формат многоугольников.
 *
 * Формат (токены, переводы строк необязательны):
 *   L                 — число контуров;
 *   K                 — число вершин контура, затем K пар "x y";
 *   ... (повтор для каждого контура)
 *   minX minY maxX maxY — окно отсечения.
 *
 * Поддерживаются комментарии `#` и `//`, пустые строки и любые пробелы.
 *
 * @param {string} text
 * @returns {{loops: Array<Array<{x:number,y:number}>>, rect:{minX:number,minY:number,maxX:number,maxY:number}, warnings:string[]}}
 * @throws {Error} русскоязычное сообщение при некорректном вводе
 */
export function parsePolygonText(text) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const lines = source.split(/\r?\n/);
  const tokens = [];
  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripComment(lines[i]).trim();
    if (!cleaned) continue;
    const parts = cleaned.split(/\s+/);
    for (let j = 0; j < parts.length; j += 1) tokens.push({ text: parts[j], line: i + 1 });
  }

  if (tokens.length === 0) {
    throw new Error('Входные данные пусты: ожидалось число контуров и окно');
  }

  let index = 0;
  const readNumber = (label) => {
    const token = tokens[index];
    if (!token) throw new Error(`Недостаточно данных: ожидалось ${label}`);
    index += 1;
    const value = Number(token.text);
    if (!Number.isFinite(value)) {
      throw new Error(`Строка ${token.line}: ${label} должно быть числом, получено "${token.text}"`);
    }
    return value;
  };

  const first = tokens[0];
  const loopCount = Number(first.text);
  if (!Number.isInteger(loopCount) || loopCount < 0) {
    throw new Error(`Строка ${first.line}: ожидалось целое неотрицательное число контуров, получено "${first.text}"`);
  }
  index = 1;

  const loops = [];
  const warnings = [];
  for (let li = 0; li < loopCount; li += 1) {
    const countToken = tokens[index];
    if (!countToken) {
      throw new Error(`Недостаточно данных: ожидалось число вершин контура ${li + 1}`);
    }
    const count = Number(countToken.text);
    if (!Number.isInteger(count) || count < 0) {
      throw new Error(`Строка ${countToken.line}: ожидалось целое неотрицательное число вершин контура ${li + 1}, получено "${countToken.text}"`);
    }
    index += 1;

    const loop = [];
    for (let k = 0; k < count; k += 1) {
      const x = readNumber(`x вершины ${k + 1} контура ${li + 1}`);
      const y = readNumber(`y вершины ${k + 1} контура ${li + 1}`);
      loop.push({ x, y });
    }
    if (loop.length < 3) {
      warnings.push(`Контур ${li + 1} содержит меньше 3 вершин.`);
    }
    loops.push(loop);
  }

  const minX = readNumber('minX прямоугольника');
  const minY = readNumber('minY прямоугольника');
  const maxX = readNumber('maxX прямоугольника');
  const maxY = readNumber('maxY прямоугольника');

  const extra = tokens[index];
  if (extra) {
    throw new Error(`Строка ${extra.line}: лишние данные после прямоугольника ("${extra.text}")`);
  }

  if (minX > maxX || minY > maxY) {
    warnings.push('Границы прямоугольника были перепутаны и нормализованы.');
  }
  const rect = normalizeRect({ minX, minY, maxX, maxY });

  return { loops, rect, warnings };
}

/**
 * Сериализует контуры и окно в текстовый формат parsePolygonText.
 * Обратный к parsePolygonText (round-trip).
 *
 * @param {Array<Array<{x:number,y:number}>>} loops
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {string}
 * @throws {TypeError} при некорректных координатах
 */
export function serializePolygonInput(loops, rect) {
  const list = Array.isArray(loops) ? loops : [];
  const normalized = normalizeRect(rect);
  const lines = [String(list.length)];

  for (let li = 0; li < list.length; li += 1) {
    const loop = Array.isArray(list[li]) ? list[li] : [];
    lines.push(String(loop.length));
    for (let k = 0; k < loop.length; k += 1) {
      const p = loop[k];
      if (!p || !isFiniteNumber(p.x) || !isFiniteNumber(p.y)) {
        throw new TypeError(`loop ${li} point ${k} must contain finite x, y`);
      }
      lines.push(`${p.x} ${p.y}`);
    }
  }

  lines.push(`${normalized.minX} ${normalized.minY} ${normalized.maxX} ${normalized.maxY}`);
  return `${lines.join('\n')}\n`;
}

/** Эталонный пример: пресет "hole" в окне 0 0 10 10. */
export const POLYGON_SAMPLE_TEXT = serializePolygonInput(
  presetLoops('hole'),
  { minX: 0, minY: 0, maxX: 10, maxY: 10 },
);

/* ------------------------------------------------------------------ */
/* Вспомогательные функции модели.                                     */
/* ------------------------------------------------------------------ */

function cloneRect(rect) {
  return { minX: rect.minX, minY: rect.minY, maxX: rect.maxX, maxY: rect.maxY };
}

function cloneOptions(options) {
  return { ...options };
}

/** Расширяет прямоугольник на frac его размера с каждой стороны (не меньше 1). */
function expandRect(rect, frac) {
  const spanX = rect.maxX - rect.minX;
  const spanY = rect.maxY - rect.minY;
  const padX = Math.max(1, spanX * frac);
  const padY = Math.max(1, spanY * frac);
  return {
    minX: rect.minX - padX,
    minY: rect.minY - padY,
    maxX: rect.maxX + padX,
    maxY: rect.maxY + padY,
  };
}

function segmentText(seg) {
  if (!seg) return 'нет';
  return `(${fmt(seg.x1)},${fmt(seg.y1)})-(${fmt(seg.x2)},${fmt(seg.y2)})`;
}

function fmt(v) {
  if (!Number.isFinite(v)) return String(v);
  const rounded = Math.round(v * 1e6) / 1e6;
  return String(rounded);
}

function segNear(seg, expected, tol = DEGENERATE_TOL) {
  if (!seg) return false;
  return nearlyEqual(seg.x1, expected.x1, tol)
    && nearlyEqual(seg.y1, expected.y1, tol)
    && nearlyEqual(seg.x2, expected.x2, tol)
    && nearlyEqual(seg.y2, expected.y2, tol);
}

function segIsPointAt(seg, x, y, tol = DEGENERATE_TOL) {
  if (!seg) return false;
  return nearlyEqual(seg.x1, x, tol) && nearlyEqual(seg.y1, y, tol)
    && nearlyEqual(seg.x2, x, tol) && nearlyEqual(seg.y2, y, tol);
}

function collectTreeItemsBounds(segments) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let has = false;
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    if (!s) continue;
    has = true;
    if (s.x1 < minX) minX = s.x1;
    if (s.x2 < minX) minX = s.x2;
    if (s.y1 < minY) minY = s.y1;
    if (s.y2 < minY) minY = s.y2;
    if (s.x1 > maxX) maxX = s.x1;
    if (s.x2 > maxX) maxX = s.x2;
    if (s.y1 > maxY) maxY = s.y1;
    if (s.y2 > maxY) maxY = s.y2;
  }
  return has ? { minX, minY, maxX, maxY } : null;
}

/* ------------------------------------------------------------------ */
/* Класс модели.                                                       */
/* ------------------------------------------------------------------ */

/** Модель состояния лабораторной работы №5. */
export class ClipModel {
  /**
   * @param {object} [options] необязательные переопределения опций.
   */
  constructor(options = {}) {
    this.mode = MODES.SEGMENTS;
    this.segmentAlgorithm = 'sutherland-cohen';
    this.polygonAlgorithm = 'weiler-atherton';
    this.rect = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    this.segments = [];
    this.polygonLoops = presetLoops('l-shape');
    this.options = {
      prefilter: true,
      useQuadtree: false,
      showQuadtree: false,
      showSource: true,
      showGrid: true,
      quadtreeDepth: 10,
      maxItems: 16,
    };
    if (options && typeof options === 'object') this._applyOptions(options);

    this.bigData = false;
    this.worldOverride = null;

    this._segmentsVersion = 0;
    this._tree = null;
    this._treeVersion = -1;
    this._treeOptions = '';
    this._lastTreeBuildMs = 0;
    this._lastParseWarnings = [];

    // Стартовые данные — те же, что и при явной загрузке текста.
    this._loadSegments(SAMPLE_TEXT);
    this.mode = MODES.SEGMENTS;
  }

  /* -------------------------- состояние --------------------------- */

  /**
   * Снимок состояния для интерфейса.
   * @returns {object}
   */
  getState() {
    return {
      mode: this.mode,
      segmentAlgorithm: this.segmentAlgorithm,
      polygonAlgorithm: this.polygonAlgorithm,
      rect: cloneRect(this.rect),
      options: cloneOptions(this.options),
      segmentCount: this.segments.length,
      polygonLoopCount: this.polygonLoops.length,
      world: cloneRect(this._worldBounds()),
      bigData: this.bigData,
    };
  }

  /* -------------------------- загрузка ---------------------------- */

  _loadSegments(text) {
    try {
      const parsed = parseInput(text);
      this.segments = parsed.segments;
      this.rect = parsed.rect;
      this.mode = MODES.SEGMENTS;
      this.bigData = false;
      this.worldOverride = null;
      this._lastParseWarnings = parsed.warnings.slice();
      this._bumpVersion();
      return { ok: true, warnings: parsed.warnings.slice() };
    } catch (error) {
      this._lastParseWarnings = [];
      return { ok: false, error: error.message };
    }
  }

  /**
   * Загружает отрезки из текста в формате задания.
   * @param {string} text
   * @returns {{ok:true,warnings:string[]}|{ok:false,error:string}}
   */
  loadSegmentsFromText(text) {
    return this._loadSegments(text);
  }

  /**
   * Устанавливает отрезки напрямую, пропуская некорректные записи.
   * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
   */
  setSegments(segments) {
    const list = Array.isArray(segments) ? segments : [];
    const clean = [];
    for (let i = 0; i < list.length; i += 1) {
      const s = list[i];
      if (!s) continue;
      if (isFiniteNumber(s.x1) && isFiniteNumber(s.y1)
        && isFiniteNumber(s.x2) && isFiniteNumber(s.y2)) {
        clean.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 });
      }
    }
    this.segments = clean;
    this.mode = MODES.SEGMENTS;
    this.bigData = false;
    this.worldOverride = null;
    this._lastParseWarnings = [];
    this._bumpVersion();
  }

  /**
   * Устанавливает окно отсечения.
   * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
   */
  setRect(rect) {
    this.rect = normalizeRect(rect);
  }

  /**
   * Переключает режим работы.
   * @param {'segments'|'polygons'} mode
   * @throws {Error} при неизвестном режиме
   */
  setMode(mode) {
    if (mode !== MODES.SEGMENTS && mode !== MODES.POLYGONS) {
      throw new Error(`Неизвестный режим: ${mode}`);
    }
    this.mode = mode;
  }

  /**
   * Выбирает алгоритм отсечения отрезков.
   * @param {string} id
   * @throws {Error} если алгоритм неизвестен
   */
  setSegmentAlgorithm(id) {
    if (!SEGMENT_ALGORITHMS.some((a) => a.id === id)) {
      throw new Error(`Неизвестный алгоритм отсечения отрезков: ${id}`);
    }
    this.segmentAlgorithm = id;
  }

  /**
   * Выбирает алгоритм отсечения многоугольников.
   * @param {string} id
   * @throws {Error} если алгоритм неизвестен
   */
  setPolygonAlgorithm(id) {
    if (!POLYGON_ALGORITHMS.some((a) => a.id === id)) {
      throw new Error(`Неизвестный алгоритм отсечения многоугольников: ${id}`);
    }
    this.polygonAlgorithm = id;
  }

  /**
   * Обновляет опции отображения/ускорения.
   * @param {Partial<typeof ClipModel.prototype.options>} partial
   */
  setOptions(partial) {
    if (!partial || typeof partial !== 'object') return;
    const next = this._applyOptions(partial);
    if (next.treeChanged) this._invalidateTree();
  }

  /** Применяет допустимые поля опций, возвращает сведения об изменениях. */
  _applyOptions(partial) {
    const prevDepth = this.options.quadtreeDepth;
    const prevMaxItems = this.options.maxItems;
    const boolKeys = ['prefilter', 'useQuadtree', 'showQuadtree', 'showSource', 'showGrid'];
    for (const key of boolKeys) {
      if (Object.prototype.hasOwnProperty.call(partial, key)) {
        this.options[key] = Boolean(partial[key]);
      }
    }
    if (Object.prototype.hasOwnProperty.call(partial, 'quadtreeDepth')) {
      const v = Math.round(Number(partial.quadtreeDepth));
      if (Number.isFinite(v)) this.options.quadtreeDepth = clamp(v, 0, 20);
    }
    if (Object.prototype.hasOwnProperty.call(partial, 'maxItems')) {
      const v = Math.round(Number(partial.maxItems));
      if (Number.isFinite(v)) this.options.maxItems = Math.max(1, v);
    }
    if (partial.useQuadtree === false) this.options.showQuadtree = false;
    if (this.options.showQuadtree) this.options.useQuadtree = true;
    return {
      treeChanged: prevDepth !== this.options.quadtreeDepth
        || prevMaxItems !== this.options.maxItems,
    };
  }

  /* ------------------------- генерация ---------------------------- */

  /**
   * Генерирует случайный набор отрезков вокруг текущего окна.
   * @param {number} count
   * @param {{seed?:number,clustered?:boolean,clusters?:number,bounds?:object,minLength?:number,maxLength?:number,longBias?:number,clusterSpread?:number}} [opts]
   * @returns {number} фактическое число отрезков
   */
  generateSegments(count, opts = {}) {
    const n = Number.isInteger(count) && count > 0 ? count : 0;
    const seed = opts.seed === undefined ? DEFAULT_SEED : opts.seed;
    const bounds = opts.bounds ? normalizeRect(opts.bounds) : expandRect(this.rect, 0.5);
    const common = {
      seed,
      bounds,
      minLength: opts.minLength,
      maxLength: opts.maxLength,
      longBias: opts.longBias,
    };
    let list;
    if (opts.clustered) {
      list = genClusteredSegments(n, {
        ...common,
        clusters: opts.clusters,
        clusterSpread: opts.clusterSpread,
      });
    } else {
      list = genSegments(n, common);
    }
    this.segments = list;
    this.mode = MODES.SEGMENTS;
    this.bigData = false;
    this.worldOverride = null;
    this._lastParseWarnings = [];
    this._bumpVersion();
    return list.length;
  }

  /**
   * Генерирует большой набор в мировом квадрате 0..10000 и включает квадродерево.
   * @param {number} count
   * @returns {{count:number, world:object, rect:object}}
   */
  generateBigData(count) {
    const raw = Math.round(Number(count));
    const n = Number.isFinite(raw) && raw >= 1 ? raw : 1;
    const world = { minX: 0, minY: 0, maxX: 10000, maxY: 10000 };
    const clusters = Math.max(8, Math.round(Math.sqrt(n) / 4));
    const list = genClusteredSegments(n, {
      seed: DEFAULT_SEED,
      bounds: world,
      minLength: 2,
      maxLength: 60,
      longBias: 0.15,
      clusters,
      clusterSpread: 0.12,
    });
    this.segments = list;
    this.worldOverride = { ...world };
    this.bigData = true;
    this.rect = { minX: 4400, minY: 4400, maxX: 5600, maxY: 5600 };
    this.options.useQuadtree = true;
    this.mode = MODES.SEGMENTS;
    this._lastParseWarnings = [];
    this._bumpVersion();
    return { count: list.length, world: { ...world }, rect: cloneRect(this.rect) };
  }

  /* ------------------------ многоугольники ------------------------ */

  /**
   * Загружает пресет многоугольника (окно не меняется).
   * @param {string} id
   */
  setPolygonPreset(id) {
    this.polygonLoops = presetLoops(id);
    this.mode = MODES.POLYGONS;
    this.bigData = false;
    this.worldOverride = null;
    this._lastParseWarnings = [];
    this._invalidateTree();
  }

  /**
   * Загружает многоугольники из текста.
   * @param {string} text
   * @returns {{ok:true,warnings:string[]}|{ok:false,error:string}}
   */
  loadPolygonsFromText(text) {
    try {
      const parsed = parsePolygonText(text);
      this.polygonLoops = parsed.loops;
      this.rect = parsed.rect;
      this.mode = MODES.POLYGONS;
      this.bigData = false;
      this.worldOverride = null;
      this._lastParseWarnings = parsed.warnings.slice();
      this._invalidateTree();
      return { ok: true, warnings: parsed.warnings.slice() };
    } catch (error) {
      this._lastParseWarnings = [];
      return { ok: false, error: error.message };
    }
  }

  /** Очищает набор отрезков. */
  clearDataset() {
    this.segments = [];
    this.bigData = false;
    this.worldOverride = null;
    this._lastParseWarnings = [];
    this._bumpVersion();
  }

  /* ------------------------- геометрия ---------------------------- */

  /**
   * Объединение окна и всей геометрии с полями.
   * @returns {{minX:number,minY:number,maxX:number,maxY:number}}
   */
  _worldBounds() {
    if (this.bigData && this.worldOverride) {
      return normalizeRect(this.worldOverride);
    }
    let minX = this.rect.minX;
    let minY = this.rect.minY;
    let maxX = this.rect.maxX;
    let maxY = this.rect.maxY;

    for (let i = 0; i < this.segments.length; i += 1) {
      const s = this.segments[i];
      if (!s) continue;
      if (s.x1 < minX) minX = s.x1;
      if (s.x2 < minX) minX = s.x2;
      if (s.y1 < minY) minY = s.y1;
      if (s.y2 < minY) minY = s.y2;
      if (s.x1 > maxX) maxX = s.x1;
      if (s.x2 > maxX) maxX = s.x2;
      if (s.y1 > maxY) maxY = s.y1;
      if (s.y2 > maxY) maxY = s.y2;
    }
    for (let li = 0; li < this.polygonLoops.length; li += 1) {
      const loop = this.polygonLoops[li];
      if (!Array.isArray(loop)) continue;
      for (let k = 0; k < loop.length; k += 1) {
        const p = loop[k];
        if (!p) continue;
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }

    const pad = Math.max(1, 0.08 * Math.max(maxX - minX, maxY - minY));
    return normalizeRect({
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    });
  }

  _invalidateTree() {
    this._tree = null;
    this._treeVersion = -1;
    this._treeOptions = '';
    this._lastTreeBuildMs = 0;
  }

  _bumpVersion() {
    this._segmentsVersion += 1;
    this._invalidateTree();
  }

  /**
   * Строит или возвращает закэшированное квадродерево.
   * @returns {import('../core/quadtree.js').Quadtree|null}
   */
  _ensureTree() {
    if (!this.options.useQuadtree) {
      this._lastTreeBuildMs = 0;
      return null;
    }
    const key = `${this.options.quadtreeDepth}|${this.options.maxItems}`;
    if (this._tree && this._treeVersion === this._segmentsVersion && this._treeOptions === key) {
      this._lastTreeBuildMs = 0;
      return this._tree;
    }
    const tight = collectTreeItemsBounds(this.segments);
    const bounds = tight || this._worldBounds();
    const started = now();
    const tree = buildSegmentQuadtree(this.segments, {
      bounds,
      maxDepth: this.options.quadtreeDepth,
      maxItems: this.options.maxItems,
    });
    this._lastTreeBuildMs = now() - started;
    this._tree = tree;
    this._treeVersion = this._segmentsVersion;
    this._treeOptions = key;
    return tree;
  }

  /**
   * Статистика текущего кэшированного дерева для интерфейса.
   * @returns {object|null}
   */
  getSpatialInfo() {
    if (!this._tree) return null;
    return { ...this._tree.stats, bounds: cloneRect(this._tree.bounds) };
  }

  /**
   * Принудительно сбрасывает кэш квадродерева.
   * Следующий build() построит индекс заново.
   * @returns {boolean}
   */
  rebuildIndex() {
    this._invalidateTree();
    return true;
  }

  /**
   * Обходит дерево и собирает прямоугольники узлов для оверлея.
   * @param {import('../core/quadtree.js').Quadtree} tree
   * @returns {Array<{minX:number,minY:number,maxX:number,maxY:number,depth:number}>|null}
   */
  _collectCells(tree) {
    if (!this.options.showQuadtree || !tree) return null;
    const cells = [];
    const cap = 4000;
    const stack = [tree.root];
    while (stack.length > 0 && cells.length < cap) {
      const node = stack.pop();
      if (!node) continue;
      cells.push({ minX: node.minX, minY: node.minY, maxX: node.maxX, maxY: node.maxY, depth: node.depth });
      if (node.children && cells.length < cap) {
        for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]);
      }
    }
    return cells;
  }

  /* ------------------------- алгоритмы ---------------------------- */

  _segmentAlgorithmMeta(id) {
    const meta = SEGMENT_ALGORITHMS.find((a) => a.id === id);
    if (!meta) return { id, label: id, description: '', kind: 'unknown' };
    const out = { id: meta.id, label: meta.label, description: meta.description, kind: meta.kind };
    if (meta.complexity) out.complexity = meta.complexity;
    return out;
  }

  _polygonAlgorithmMeta(id) {
    const meta = POLYGON_ALGORITHMS.find((a) => a.id === id);
    if (!meta) return { id, label: id, description: '', kind: 'unknown' };
    return { id: meta.id, label: meta.label, description: meta.description, kind: meta.kind };
  }

  /**
   * Сравнивает алгоритмы на текущем наборе (с детерминированной выборкой).
   * @param {string[]} [ids]
   * @returns {Array<{id:string,label:string,kind:string,stats:object,total:number,visibleCount:number,sampled:boolean,sampleSize:number}>}
   */
  _compareSegmentAlgorithms(ids) {
    const allIds = ['sutherland-cohen', 'liang-barsky', 'cyrus-beck', 'midpoint'];
    const wanted = Array.isArray(ids) && ids.length > 0 ? ids : allIds;
    const totalSegs = this.segments.length;
    let sample;
    let sampled;
    if (totalSegs <= 20000) {
      sample = this.segments;
      sampled = false;
    } else {
      const sampleSize = 5000;
      sample = new Array(sampleSize);
      for (let i = 0; i < sampleSize; i += 1) {
        const idx = Math.floor((i * totalSegs) / sampleSize);
        sample[i] = this.segments[idx];
      }
      sampled = true;
    }
    const sampleSize = sample.length;

    const rows = [];
    for (const id of wanted) {
      const meta = SEGMENT_ALGORITHMS.find((a) => a.id === id);
      let stats = createOpStats();
      let visibleCount = 0;
      try {
        const result = clipAllSegments(id, sample, this.rect, { prefilter: false });
        stats = cloneOpStats(result.stats);
        visibleCount = result.visibleCount;
      } catch (error) {
        stats = createOpStats();
        visibleCount = 0;
      }
      rows.push({
        id,
        label: meta ? meta.label : id,
        kind: meta ? meta.kind : 'unknown',
        stats,
        total: opStatsTotal(stats),
        visibleCount,
        sampled,
        sampleSize,
      });
    }
    return rows;
  }

  /**
   * Публичное сравнение алгоритмов на текущих отрезках.
   * @param {string[]} [ids] по умолчанию все четыре алгоритма.
   * @returns {Array<object>}
   */
  compareSegmentAlgorithms(ids) {
    return this._compareSegmentAlgorithms(ids);
  }

  /* --------------------------- build ------------------------------ */

  /**
   * Паспорт кадра для отрисовки. Горячий путь: минимум копирований.
   * @returns {object}
   */
  build() {
    const totalStart = now();

    if (this.mode === MODES.POLYGONS) {
      return this._buildPolygons(totalStart);
    }
    return this._buildSegments(totalStart);
  }

  _buildSegments(totalStart) {
    const rect = cloneRect(this.rect);
    const world = cloneRect(this._worldBounds());
    const options = cloneOptions(this.options);
    const algorithm = this._segmentAlgorithmMeta(this.segmentAlgorithm);

    let clip;
    let candidates;
    let spatial;
    let clipMs = 0;

    if (options.useQuadtree) {
      const tree = this._ensureTree();
      const buildMs = this._lastTreeBuildMs;
      const treeStats = tree ? tree.stats : {
        nodes: 0, leaves: 0, items: 0, maxDepthReached: 0, depthLimit: 0, maxItemsPerNode: 0,
      };
      const query = tree
        ? querySegmentCandidates(tree, this.segments, rect)
        : { indices: [], visitedNodes: 0, testedItems: 0, acceptedItems: 0 };
      const indices = query.indices;
      candidates = indices.length;

      const clipStart = now();
      clip = clipSegmentsByIndices(this.segmentAlgorithm, this.segments, indices, rect, {
        prefilter: options.prefilter,
        collect: true,
      });
      clipMs = now() - clipStart;

      spatial = {
        enabled: true,
        nodes: treeStats.nodes,
        leaves: treeStats.leaves,
        depth: treeStats.depthLimit,
        maxDepthReached: treeStats.maxDepthReached,
        candidates,
        visitedNodes: query.visitedNodes,
        testedItems: query.testedItems,
        acceptedItems: query.acceptedItems,
        buildMs,
        cells: this._collectCells(tree),
      };
    } else {
      const clipStart = now();
      clip = clipAllWithIndex(this.segmentAlgorithm, this.segments, rect, {
        prefilter: options.prefilter,
        collect: true,
      });
      clipMs = now() - clipStart;
      candidates = clip.candidates;
      spatial = {
        enabled: false,
        nodes: 0,
        leaves: 0,
        depth: 0,
        maxDepthReached: 0,
        candidates: 0,
        visitedNodes: 0,
        testedItems: 0,
        acceptedItems: 0,
        buildMs: 0,
        cells: null,
      };
    }

    const visible = [];
    for (let i = 0; i < clip.results.length; i += 1) {
      const entry = clip.results[i];
      if (!entry.visible) continue;
      for (let k = 0; k < entry.segments.length; k += 1) {
        const s = entry.segments[k];
        visible.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 });
      }
    }

    const compare = this._compareSegmentAlgorithms();

    return {
      ok: true,
      mode: MODES.SEGMENTS,
      rect,
      world,
      options,
      algorithm,
      segments: {
        source: this.segments,
        visible,
        total: this.segments.length,
        visibleCount: clip.visibleCount,
        bigData: this.bigData,
        showSource: options.showSource,
        candidates,
        rejectedByPrefilter: clip.rejectedByPrefilter,
      },
      polygons: null,
      stats: clip.stats,
      compare,
      spatial,
      timing: { clipMs, totalMs: now() - totalStart },
      warnings: this._lastParseWarnings.slice(),
      degenerate: null,
    };
  }

  _buildPolygons(totalStart) {
    const rect = cloneRect(this.rect);
    const world = cloneRect(this._worldBounds());
    const options = cloneOptions(this.options);
    const algorithm = this._polygonAlgorithmMeta(this.polygonAlgorithm);

    const clipStart = now();
    const result = clipPolygon(this.polygonAlgorithm, this.polygonLoops, rect);
    const clipMs = now() - clipStart;

    return {
      ok: true,
      mode: MODES.POLYGONS,
      rect,
      world,
      options,
      algorithm,
      segments: null,
      polygons: {
        input: this.polygonLoops,
        output: result.loops,
        notes: result.notes,
      },
      stats: result.stats,
      compare: [],
      spatial: {
        enabled: false,
        nodes: 0,
        leaves: 0,
        depth: 0,
        maxDepthReached: 0,
        candidates: 0,
        visitedNodes: 0,
        testedItems: 0,
        acceptedItems: 0,
        buildMs: 0,
        cells: null,
      },
      timing: { clipMs, totalMs: now() - totalStart },
      warnings: this._lastParseWarnings.slice(),
      degenerate: null,
    };
  }

  /* ------------------------ вырожденные ---------------------------- */

  /**
   * Набор контрольных вырожденных случаев для таблицы интерфейса.
   * Используется фиксированное окно 0 0 10 10 ради детерминизма.
   * @returns {Array<{name:string,detail:string,expected:string,actual:string,pass:boolean}>}
   */
  runDegenerateCases() {
    const R = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    const rectLabel = 'окно 0 0 10 10';
    const rows = [];

    const row = (name, detail, expected, fn) => {
      const base = { name, detail, expected, actual: '', pass: false };
      try {
        const result = fn();
        base.actual = result.actual;
        base.pass = Boolean(result.pass);
      } catch (error) {
        base.actual = `ошибка: ${error.message}`;
        base.pass = false;
      }
      rows.push(base);
    };

    // 1. Отрезок ровно на каждой границе остаётся видимым и неизменным.
    const boundaries = [
      { name: 'левая', x1: 0, y1: 2, x2: 0, y2: 8 },
      { name: 'правая', x1: 10, y1: 2, x2: 10, y2: 8 },
      { name: 'нижняя', x1: 2, y1: 0, x2: 8, y2: 0 },
      { name: 'верхняя', x1: 2, y1: 10, x2: 8, y2: 10 },
    ];
    for (const b of boundaries) {
      row(
        `Граница: ${b.name}`,
        `${rectLabel}; отрезок (${b.x1},${b.y1})-(${b.x2},${b.y2})`,
        `видим, ${segmentText(b)} (оба алгоритма)`,
        () => {
          const lb = clipLiangBarsky(b.x1, b.y1, b.x2, b.y2, R);
          const sc = clipSutherlandCohen(b.x1, b.y1, b.x2, b.y2, R);
          const ok = lb.visible && sc.visible
            && segNear(lb.segments[0], b) && segNear(sc.segments[0], b);
          return {
            actual: `LB: ${lb.visible ? segmentText(lb.segments[0]) : 'невидим'}; SC: ${sc.visible ? segmentText(sc.segments[0]) : 'невидим'}`,
            pass: ok,
          };
        },
      );
    }

    // 2. Нулевые отрезки в углах видимы, снаружи — нет.
    const corners = [[0, 0], [10, 0], [0, 10], [10, 10]];
    for (const [x, y] of corners) {
      row(
        `Точка в углу (${x},${y})`,
        `${rectLabel}; нулевой отрезок`,
        `видима точка (${x},${y})`,
        () => {
          const lb = clipLiangBarsky(x, y, x, y, R);
          const sc = clipSutherlandCohen(x, y, x, y, R);
          const ok = lb.visible && sc.visible
            && segIsPointAt(lb.segments[0], x, y) && segIsPointAt(sc.segments[0], x, y);
          return {
            actual: `LB: ${lb.visible ? segmentText(lb.segments[0]) : 'невидим'}; SC: ${sc.visible ? segmentText(sc.segments[0]) : 'невидим'}`,
            pass: ok,
          };
        },
      );
    }
    row(
      'Точка снаружи (11,5)',
      `${rectLabel}; нулевой отрезок`,
      'невидима',
      () => {
        const lb = clipLiangBarsky(11, 5, 11, 5, R);
        const sc = clipSutherlandCohen(11, 5, 11, 5, R);
        return {
          actual: `LB: ${lb.visible ? 'видим' : 'невидим'}; SC: ${sc.visible ? 'видим' : 'невидим'}`,
          pass: !lb.visible && !sc.visible,
        };
      },
    );

    // 3. Касание угла даёт точку в угле.
    row(
      'Касание угла (0,0)',
      `${rectLabel}; отрезок (-5,5)-(5,-5) проходит только через угол`,
      'видима точка (0,0)',
      () => {
        const lb = clipLiangBarsky(-5, 5, 5, -5, R);
        const sc = clipSutherlandCohen(-5, 5, 5, -5, R);
        const ok = lb.visible && sc.visible
          && segIsPointAt(lb.segments[0], 0, 0) && segIsPointAt(sc.segments[0], 0, 0);
        return {
          actual: `LB: ${lb.visible ? segmentText(lb.segments[0]) : 'невидим'}; SC: ${sc.visible ? segmentText(sc.segments[0]) : 'невидим'}`,
          pass: ok,
        };
      },
    );

    // 4. Параллельный отрезок чуть снаружи/внутри.
    row(
      'Параллель чуть снаружи',
      `${rectLabel}; отрезок y = 10 + 1e-3`,
      'невидим',
      () => {
        const lb = clipLiangBarsky(-2, 10 + 1e-3, 12, 10 + 1e-3, R);
        return {
          actual: lb.visible ? segmentText(lb.segments[0]) : 'невидим',
          pass: !lb.visible,
        };
      },
    );
    row(
      'Параллель чуть внутри',
      `${rectLabel}; отрезок y = 10 - 1e-3`,
      'видим, (0,9.999)-(10,9.999)',
      () => {
        const lb = clipLiangBarsky(-2, 10 - 1e-3, 12, 10 - 1e-3, R);
        const expected = { x1: 0, y1: 10 - 1e-3, x2: 10, y2: 10 - 1e-3 };
        return {
          actual: lb.visible ? segmentText(lb.segments[0]) : 'невидим',
          pass: lb.visible && segNear(lb.segments[0], expected),
        };
      },
    );

    // 5. Ромб с вершинами на гранях окна: площадь пересечения 25.
    row(
      'Ромб через грани окна',
      `${rectLabel}; субъект (0,0),(5,-5),(10,0),(5,5)`,
      'площадь 25.00',
      () => {
        const subject = [[
          { x: 0, y: 0 },
          { x: 5, y: -5 },
          { x: 10, y: 0 },
          { x: 5, y: 5 },
        ]];
        const result = clipPolygonWeilerAtherton(subject, R);
        const area = loopsTotalArea(result.loops);
        return {
          actual: `площадь ${area.toFixed(2)}`,
          pass: Math.abs(Math.abs(area) - 25) <= DEGENERATE_TOL,
        };
      },
    );

    // 6. Рёбра субъекта коллинеарны рёбрам окна: площадь пересечения 100.
    row(
      'Коллинеарные рёбра окна',
      `${rectLabel}; субъект (-2,0),(12,0),(12,10),(-2,10)`,
      'площадь 100.00',
      () => {
        const subject = [[
          { x: -2, y: 0 },
          { x: 12, y: 0 },
          { x: 12, y: 10 },
          { x: -2, y: 10 },
        ]];
        const result = clipPolygonWeilerAtherton(subject, R);
        const area = loopsTotalArea(result.loops);
        return {
          actual: `площадь ${area.toFixed(2)}`,
          pass: Math.abs(Math.abs(area) - 100) <= DEGENERATE_TOL,
        };
      },
    );

    return rows;
  }
}

export default ClipModel;

// Служебные экспорты, полезные внешним агентам (не входят в обязательный API).
export { EPS, polygonArea };
