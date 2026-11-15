import { ImageBuffer } from '../core/imageBuffer.js';
import {
  computeAllHistograms,
  histogramStats,
  linearContrast,
  autoLinearContrast,
  equalizeHistogram,
  clahe,
  sharpnessMetric,
} from '../core/histogram.js';
import {
  gaussianBlur,
  boxBlur,
  laplacianSharpen,
  unsharpMask,
  highBoost,
  highPass,
  sharpen3x3,
  sobelGradient,
} from '../core/filters.js';
import {
  supportsParallel,
  parallelGaussianBlur,
  parallelUnsharpMask,
} from '../core/parallel.js';

const detectedCores = typeof navigator !== 'undefined' && navigator
  ? Number(navigator.hardwareConcurrency)
  : NaN;

export const MAX_THREADS = Number.isFinite(detectedCores) && detectedCores > 0
  ? Math.max(1, Math.min(16, Math.trunc(detectedCores)))
  : 8;

export const DEFAULT_THREADS = Math.max(1, Math.min(4, MAX_THREADS));

export const EDGE_MODES = Object.freeze(['clamp', 'reflect', 'mirror', 'wrap', 'zero']);

const EDGE_OPTIONS = Object.freeze({
  clamp: 'Продолжение края (clamp)',
  reflect: 'Отражение с повтором края (reflect)',
  mirror: 'Отражение без повтора края (mirror)',
  wrap: 'Циклический перенос (wrap)',
  zero: 'Нули за границей (zero)',
});

const RGB_LUMA_OPTIONS = Object.freeze({
  rgb: 'RGB — независимо по каналам',
  luma: 'Luma — только яркость',
});

const CLAHE_MODE_OPTIONS = Object.freeze({
  hsv: 'HSV — яркость V, цвет сохраняется',
  gray: 'Ч/б — эквализация яркости',
  rgb: 'RGB — независимо по каналам',
});

export const PARAM_DEFS = Object.freeze({
  sigma: {
    label: 'σ (сигма) гауссова ядра',
    type: 'range',
    min: 0.3,
    max: 8,
    step: 0.1,
    default: 1.2,
    unit: 'px',
  },
  radius: {
    label: 'Радиус ядра',
    type: 'range',
    min: 0,
    max: 15,
    step: 1,
    default: 4,
    unit: 'px',
  },
  amount: {
    label: 'Сила усиления высоких частот',
    type: 'range',
    min: 0,
    max: 5,
    step: 0.1,
    default: 1.5,
    unit: '×',
  },
  threshold: {
    label: 'Порог шума (не усиливать слабые перепады)',
    type: 'range',
    min: 0,
    max: 64,
    step: 1,
    default: 0,
    unit: 'ур.',
  },
  edge: {
    label: 'Обработка краёв',
    type: 'select',
    default: 'reflect',
    options: EDGE_OPTIONS,
  },
  lumaOnly: {
    label: 'Только яркость (luma), цвет сохраняется',
    type: 'checkbox',
    default: true,
  },
  threads: {
    label: 'Потоков для параллельного размытия',
    type: 'range',
    min: 1,
    max: MAX_THREADS,
    step: 1,
    default: DEFAULT_THREADS,
    unit: 'шт.',
  },
  strength: {
    label: 'Сила повышения резкости',
    type: 'range',
    min: 0,
    max: 4,
    step: 0.1,
    default: 1,
    unit: '×',
  },
  amplify: {
    label: 'Усиление деталей',
    type: 'range',
    min: 0.5,
    max: 6,
    step: 0.1,
    default: 2,
    unit: '×',
  },
  black: {
    label: 'Чёрная точка (вход)',
    type: 'range',
    min: 0,
    max: 254,
    step: 1,
    default: 0,
    unit: 'ур.',
  },
  white: {
    label: 'Белая точка (вход)',
    type: 'range',
    min: 1,
    max: 255,
    step: 1,
    default: 255,
    unit: 'ур.',
  },
  clipPercent: {
    label: 'Отсечение хвостов гистограммы',
    type: 'range',
    min: 0,
    max: 10,
    step: 0.1,
    default: 0.5,
    unit: '%',
  },
  mode: {
    label: 'Пространство обработки',
    type: 'select',
    default: 'rgb',
    options: RGB_LUMA_OPTIONS,
  },
  perChannel: {
    label: 'Строить границы отдельно для R, G, B',
    type: 'checkbox',
    default: true,
  },
  tilesX: {
    label: 'Тайлов по горизонтали',
    type: 'range',
    min: 1,
    max: 16,
    step: 1,
    default: 8,
    unit: 'шт.',
  },
  tilesY: {
    label: 'Тайлов по вертикали',
    type: 'range',
    min: 1,
    max: 16,
    step: 1,
    default: 8,
    unit: 'шт.',
  },
  clipLimit: {
    label: 'Предел отсечения CLAHE',
    type: 'range',
    min: 0,
    max: 10,
    step: 0.1,
    default: 2,
    unit: '×',
  },
});

export const GROUP_LABELS = Object.freeze({
  sharp: 'Повышение резкости',
  hist: 'Гистограммы и контраст',
  analysis: 'Анализ краёв',
  aux: 'Вспомогательные фильтры',
});

export const METHODS = Object.freeze({
  unsharp: {
    id: 'unsharp',
    group: 'sharp',
    label: 'Unsharp Mask — контурное усиление',
    shortLabel: 'Unsharp Mask',
    description: 'Гауссово размытие даёт оценку низких частот. Разность «оригинал − размытие» усиливает контуры и микродетали; порог защищает шум, режим luma не меняет цветность.',
    defaults: Object.freeze({
      sigma: 1.2,
      radius: 3,
      amount: 1.5,
      threshold: 0,
      edge: 'reflect',
      lumaOnly: true,
      threads: DEFAULT_THREADS,
    }),
    params: Object.freeze(['sigma', 'radius', 'amount', 'threshold', 'edge', 'lumaOnly', 'threads']),
  },
  laplacian4: {
    id: 'laplacian4',
    group: 'sharp',
    label: 'Лапласиан, 4-связная окрестность',
    shortLabel: 'Лапласиан 4',
    description: 'Дискретный лапласиан по четырём соседям выделяет перепады по горизонтали и вертикали. Результат добавляется к исходнику с выбранной силой.',
    defaults: Object.freeze({ strength: 0.8, edge: 'reflect', lumaOnly: true }),
    params: Object.freeze(['strength', 'edge', 'lumaOnly']),
  },
  laplacian8: {
    id: 'laplacian8',
    group: 'sharp',
    label: 'Лапласиан, 8-связная окрестность',
    shortLabel: 'Лапласиан 8',
    description: 'Лапласиан по восьми соседям учитывает и диагональные перепады. Даёт более полное выделение контуров, но сильнее подчёркивает шум.',
    defaults: Object.freeze({ strength: 0.5, edge: 'reflect', lumaOnly: true }),
    params: Object.freeze(['strength', 'edge', 'lumaOnly']),
  },
  highBoost: {
    id: 'highBoost',
    group: 'sharp',
    label: 'High-Boost — усиление высоких частот',
    shortLabel: 'High-Boost',
    description: 'Обобщённое контурное усиление: к исходнику добавляется высокочастотная составляющая с коэффициентом amount. При больших значениях подчёркивает текстуры и шум.',
    defaults: Object.freeze({
      sigma: 1.5,
      radius: 4,
      amount: 2,
      threshold: 0,
      edge: 'reflect',
      lumaOnly: true,
      threads: DEFAULT_THREADS,
    }),
    params: Object.freeze(['sigma', 'radius', 'amount', 'threshold', 'edge', 'lumaOnly', 'threads']),
  },
  sharpen3x3: {
    id: 'sharpen3x3',
    group: 'sharp',
    label: 'Резкость 3×3 (крест)',
    shortLabel: 'Резкость 3×3',
    description: 'Компактное ядро 5·центр − сумма четырёх соседей. Простой и быстрый вариант повышения резкости с одним параметром силы.',
    defaults: Object.freeze({ strength: 1, edge: 'reflect', lumaOnly: true }),
    params: Object.freeze(['strength', 'edge', 'lumaOnly']),
  },
  highPass: {
    id: 'highPass',
    group: 'sharp',
    label: 'High-pass — визуализация деталей',
    shortLabel: 'High-pass',
    description: 'Показывает только высокочастотную составляющую как серую карту с уровнем 128. Удобно для анализа деталей, шума и артефактов сжатия.',
    defaults: Object.freeze({ sigma: 1.8, radius: 4, amplify: 2, edge: 'reflect' }),
    params: Object.freeze(['sigma', 'radius', 'amplify', 'edge']),
  },
  linear: {
    id: 'linear',
    group: 'hist',
    label: 'Линейное контрастирование',
    shortLabel: 'Линейный контраст',
    description: 'Растягивает диапазон [black, white] на полный интервал 0…255. Значения ниже чёрной точки отсекаются, выше белой — прижимаются к белому.',
    defaults: Object.freeze({ black: 0, white: 255, mode: 'rgb' }),
    params: Object.freeze(['black', 'white', 'mode']),
    modeOptions: RGB_LUMA_OPTIONS,
  },
  autoLevels: {
    id: 'autoLevels',
    group: 'hist',
    label: 'Автоконтраст по процентилям',
    shortLabel: 'Автоконтраст',
    description: 'Автоматически находит чёрную и белую точки по процентилям гистограммы, отбрасывая хвосты. Параметр perChannel включает независимую настройку каналов.',
    defaults: Object.freeze({ clipPercent: 0.5, mode: 'rgb', perChannel: true }),
    params: Object.freeze(['clipPercent', 'mode', 'perChannel']),
    modeOptions: RGB_LUMA_OPTIONS,
  },
  equalizeRGB: {
    id: 'equalizeRGB',
    group: 'hist',
    label: 'Эквализация гистограммы по RGB',
    shortLabel: 'Эквализация RGB',
    description: 'Строит отдельную CDF для каналов R, G и B. Выравнивает распределение яркостей, но может заметно изменить цветовой баланс.',
    defaults: Object.freeze({}),
    params: Object.freeze([]),
  },
  equalizeHSV: {
    id: 'equalizeHSV',
    group: 'hist',
    label: 'Эквализация V в HSV',
    shortLabel: 'Эквализация HSV',
    description: 'Переводит пиксели в HSV, эквализует только яркость V и возвращает цвет. Тон и насыщенность сохраняются, контраст усиливается без сдвига оттенков.',
    defaults: Object.freeze({}),
    params: Object.freeze([]),
  },
  equalizeGray: {
    id: 'equalizeGray',
    group: 'hist',
    label: 'Эквализация яркости (ч/б)',
    shortLabel: 'Эквализация ч/б',
    description: 'Эквализует яркость luma и выдаёт чёрно-белое изображение. Полезно для анализа структуры и подготовки к бинаризации.',
    defaults: Object.freeze({}),
    params: Object.freeze([]),
  },
  clahe: {
    id: 'clahe',
    group: 'hist',
    label: 'CLAHE — адаптивная эквализация',
    shortLabel: 'CLAHE',
    description: 'Делит изображение на тайлы, ограничивает рост гистограммы clipLimit и билинейно интерполирует LUT между соседними тайлами. Усиливает локальный контраст без глобальных пересветов.',
    defaults: Object.freeze({ tilesX: 8, tilesY: 8, clipLimit: 2, mode: 'hsv' }),
    params: Object.freeze(['tilesX', 'tilesY', 'clipLimit', 'mode']),
    modeOptions: CLAHE_MODE_OPTIONS,
  },
  sobelEdges: {
    id: 'sobelEdges',
    group: 'analysis',
    label: 'Карта градиента Собеля',
    shortLabel: 'Sobel градиент',
    description: 'Вычисляет модуль градиента |G| = √(Gx² + Gy²) по оператору Собеля и нормирует его в оттенки серого. Яркие пиксели соответствуют сильным перепадам.',
    defaults: Object.freeze({ edge: 'reflect' }),
    params: Object.freeze(['edge']),
  },
  sobelDirection: {
    id: 'sobelDirection',
    group: 'analysis',
    label: 'Карта направлений Собеля',
    shortLabel: 'Sobel направления',
    description: 'Кодирует угол градиента atan2(Gy, Gx) в оттенок HSV, а его модуль — в яркость. Цвет показывает ориентацию контура, насыщенность — силу перепада.',
    defaults: Object.freeze({ edge: 'reflect' }),
    params: Object.freeze(['edge']),
  },
  gaussianBlur: {
    id: 'gaussianBlur',
    group: 'aux',
    label: 'Гауссово размытие (справочно)',
    shortLabel: 'Гауссово размытие',
    description: 'Свёртка с гауссовым ядром, разделённая на горизонтальный и вертикальный проходы. Служит базой для unsharp mask и high-boost; может считаться в пуле воркеров.',
    defaults: Object.freeze({ sigma: 1.5, radius: 4, edge: 'reflect', threads: DEFAULT_THREADS }),
    params: Object.freeze(['sigma', 'radius', 'edge', 'threads']),
  },
  boxBlur: {
    id: 'boxBlur',
    group: 'aux',
    label: 'Box blur — прямоугольное усреднение',
    shortLabel: 'Box blur',
    description: 'Простое усреднение по квадратному окну. Быстрое справочное размытие для сравнения с гауссовым и проверки режимов обработки краёв.',
    defaults: Object.freeze({ radius: 2, edge: 'reflect' }),
    params: Object.freeze(['radius', 'edge']),
  },
});

function cloneParams(params) {
  const out = {};
  for (const [key, value] of Object.entries(params)) out[key] = value;
  return out;
}

function messageOf(error) {
  if (typeof error === 'string' && error) return error;
  if (error && error.message) return error.message;
  return 'неизвестная ошибка';
}

function tick() {
  return new Promise((resolve) => { setTimeout(resolve, 0); });
}

function now() {
  if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isImageBuffer(value) {
  return Boolean(
    value
    && Number.isInteger(value.width)
    && Number.isInteger(value.height)
    && value.width > 0
    && value.height > 0
    && value.data
    && value.data.length === value.width * value.height * 4,
  );
}

function sameParams(a, b) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function parseParam(name, value, def, meta) {
  if (def.type === 'checkbox') {
    return value === true || value === 1 || value === 'true' || value === 'on' || value === '1';
  }
  if (def.type === 'select') {
    const options = (meta && meta.modeOptions && name === 'mode')
      ? meta.modeOptions
      : def.options;
    const text = String(value);
    if (options && !Object.prototype.hasOwnProperty.call(options, text)) {
      throw new Error(`Недопустимое значение параметра ${name}: ${text}`);
    }
    return text;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`Параметр ${name} должен быть числом`);
  }
  const min = Number.isFinite(def.min) ? def.min : numeric;
  const max = Number.isFinite(def.max) ? def.max : numeric;
  const clamped = Math.min(max, Math.max(min, numeric));
  const step = Number.isFinite(def.step) && def.step > 0 ? def.step : 1;
  const snapped = Math.round((clamped - min) / step) * step + min;
  const decimals = (String(step).split('.')[1] || '').length;
  return Number(snapped.toFixed(Math.min(6, decimals)));
}

export class Lab3Model {
  constructor() {
    const initialMethod = 'unsharp';
    const meta = METHODS[initialMethod];
    this._listeners = new Set();
    this._runToken = 0;
    this._state = {
      source: null,
      result: null,
      sourceMeta: null,
      resultMeta: null,
      method: initialMethod,
      params: cloneParams(meta.defaults),
      status: 'idle',
      progress: 0,
      progressLabel: '',
      error: null,
      dirty: false,
      elapsedMs: 0,
      threadsUsed: 0,
      lastMethodLabel: meta.label,
      sourceHistograms: null,
      resultHistograms: null,
      sourceStats: null,
      resultStats: null,
    };
  }

  subscribe(fn) {
    if (typeof fn !== 'function') throw new TypeError('subscribe expects a function');
    this._listeners.add(fn);
    return () => {
      this._listeners.delete(fn);
    };
  }

  _emit() {
    const snapshot = this.getState();
    for (const fn of this._listeners) {
      try {
        fn(snapshot);
      } catch (error) {
        if (typeof console !== 'undefined' && console.error) {
          console.error('Lab3Model subscriber failed:', error);
        }
      }
    }
  }

  getState() {
    const s = this._state;
    return {
      source: s.source,
      result: s.result,
      sourceMeta: s.sourceMeta ? { ...s.sourceMeta } : null,
      resultMeta: s.resultMeta ? { ...s.resultMeta } : null,
      method: s.method,
      params: { ...s.params },
      status: s.status,
      progress: s.progress,
      progressLabel: s.progressLabel,
      error: s.error,
      dirty: s.dirty,
      elapsedMs: s.elapsedMs,
      threadsUsed: s.threadsUsed,
      lastMethodLabel: s.lastMethodLabel,
      sourceHistograms: s.sourceHistograms,
      resultHistograms: s.resultHistograms,
      sourceStats: s.sourceStats ? { ...s.sourceStats } : null,
      resultStats: s.resultStats ? { ...s.resultStats } : null,
    };
  }

  setMethod(id) {
    const meta = METHODS[id];
    if (!meta) throw new Error(`Неизвестный метод: ${id}`);
    const previousThreads = this._state.params.threads;
    const params = cloneParams(meta.defaults);
    if (Object.prototype.hasOwnProperty.call(params, 'threads')
      && Number.isFinite(Number(previousThreads))) {
      params.threads = Math.max(1, Math.min(MAX_THREADS, Math.trunc(Number(previousThreads))));
    }
    this._runToken += 1;
    this._state.method = id;
    this._state.params = params;
    this._state.result = null;
    this._state.resultMeta = null;
    this._state.resultHistograms = null;
    this._state.resultStats = null;
    this._state.status = 'idle';
    this._state.progress = 0;
    this._state.progressLabel = '';
    this._state.error = null;
    this._state.dirty = true;
    this._state.elapsedMs = 0;
    this._state.threadsUsed = 0;
    this._state.lastMethodLabel = meta.label;
    this._emit();
    return this.getState();
  }

  setParam(name, value) {
    const meta = METHODS[this._state.method];
    if (!meta.params.includes(name)) {
      throw new Error(`Параметр ${name} не относится к методу ${this._state.method}`);
    }
    const def = PARAM_DEFS[name];
    if (!def) throw new Error(`Неизвестный параметр: ${name}`);
    const parsed = parseParam(name, value, def, meta);
    if (this._state.params[name] === parsed) return this.getState();
    this._state.params = { ...this._state.params, [name]: parsed };
    this._state.dirty = true;
    this._state.error = null;
    this._emit();
    return this.getState();
  }

  setSource(imageBuffer, meta = {}) {
    if (!isImageBuffer(imageBuffer)) {
      throw new TypeError('setSource ожидает ImageBuffer с корректными width, height и data');
    }
    const histograms = computeAllHistograms(imageBuffer);
    const stats = {
      ...histogramStats(histograms.luma),
      sharpness: sharpnessMetric(imageBuffer),
    };
    this._runToken += 1;
    this._state.source = imageBuffer;
    this._state.sourceMeta = {
      ...meta,
      name: meta.name || 'изображение',
      width: imageBuffer.width,
      height: imageBuffer.height,
    };
    this._state.sourceHistograms = histograms;
    this._state.sourceStats = stats;
    this._state.result = null;
    this._state.resultMeta = null;
    this._state.resultHistograms = null;
    this._state.resultStats = null;
    this._state.status = 'idle';
    this._state.progress = 0;
    this._state.progressLabel = '';
    this._state.error = null;
    this._state.dirty = false;
    this._state.elapsedMs = 0;
    this._state.threadsUsed = 0;
    this._emit();
    return this.getState();
  }

  _setProgress(progress, label) {
    this._state.progress = Math.max(0, Math.min(1, progress));
    this._state.progressLabel = label || '';
    this._emit();
  }

  _parallelProgress(expectedThreads) {
    return (done, total, info) => {
      if (info === 'sync' || info instanceof Error) {
        this._state.threadsUsed = 1;
      } else {
        this._state.threadsUsed = expectedThreads;
      }
      const fraction = total > 0 ? done / total : 0;
      const suffix = this._state.threadsUsed === 1
        ? 'синхронно'
        : `потоков: ${this._state.threadsUsed}`;
      this._setProgress(0.12 + 0.72 * fraction, `Параллельная свёртка · ${suffix} · ${done}/${total}`);
    };
  }

  _syncResult(methodId, image, params) {
    switch (methodId) {
      case 'laplacian4':
        return laplacianSharpen(image, {
          neighbors: 4,
          strength: params.strength,
          edge: params.edge,
          lumaOnly: params.lumaOnly,
        });
      case 'laplacian8':
        return laplacianSharpen(image, {
          neighbors: 8,
          strength: params.strength,
          edge: params.edge,
          lumaOnly: params.lumaOnly,
        });
      case 'sharpen3x3':
        return sharpen3x3(image, {
          strength: params.strength,
          edge: params.edge,
          lumaOnly: params.lumaOnly,
        });
      case 'highPass':
        return highPass(image, {
          sigma: params.sigma,
          radius: params.radius,
          amplify: params.amplify,
          edge: params.edge,
        });
      case 'linear':
        return linearContrast(image, {
          black: params.black,
          white: params.white,
          mode: params.mode,
        });
      case 'autoLevels':
        return autoLinearContrast(image, {
          clipPercent: params.clipPercent,
          mode: params.mode,
          perChannel: params.perChannel,
        });
      case 'equalizeRGB':
        return equalizeHistogram(image, { mode: 'rgb' });
      case 'equalizeHSV':
        return equalizeHistogram(image, { mode: 'hsv' });
      case 'equalizeGray':
        return equalizeHistogram(image, { mode: 'gray' });
      case 'clahe':
        return clahe(image, {
          tilesX: params.tilesX,
          tilesY: params.tilesY,
          clipLimit: params.clipLimit,
          mode: params.mode,
        });
      case 'sobelEdges':
        return sobelGradient(image, { edge: params.edge }).magnitude;
      case 'sobelDirection':
        return sobelGradient(image, { edge: params.edge }).directionMap;
      case 'boxBlur':
        return boxBlur(image, { radius: params.radius, edge: params.edge });
      case 'gaussianBlur':
        return gaussianBlur(image, {
          sigma: params.sigma,
          radius: params.radius,
          edge: params.edge,
        });
      case 'unsharp':
        return unsharpMask(image, {
          sigma: params.sigma,
          radius: params.radius,
          amount: params.amount,
          threshold: params.threshold,
          edge: params.edge,
          lumaOnly: params.lumaOnly,
        });
      case 'highBoost':
        return highBoost(image, {
          sigma: params.sigma,
          radius: params.radius,
          amount: params.amount,
          threshold: params.threshold,
          edge: params.edge,
          lumaOnly: params.lumaOnly,
        });
      default:
        throw new Error(`Нет реализации для метода ${methodId}`);
    }
  }

  async _runMethod(methodId, image, params) {
    const parallelCapable = methodId === 'unsharp'
      || methodId === 'highBoost'
      || methodId === 'gaussianBlur';
    const expectedThreads = Math.max(1, Math.min(params.threads || 1, image.height));
    const useParallel = parallelCapable && params.threads > 1 && supportsParallel();

    this._state.threadsUsed = useParallel ? expectedThreads : 1;

    if (!useParallel) {
      await tick();
      this._setProgress(0.35, parallelCapable ? 'Синхронная свёртка в одном потоке…' : 'Выполнение в главном потоке…');
      await tick();
      return this._syncResult(methodId, image, params);
    }

    const onProgress = this._parallelProgress(expectedThreads);
    try {
      if (methodId === 'gaussianBlur') {
        return await parallelGaussianBlur(image, {
          sigma: params.sigma,
          radius: params.radius,
          edge: params.edge,
          threads: params.threads,
          onProgress,
        });
      }
      return await parallelUnsharpMask(image, {
        sigma: params.sigma,
        radius: params.radius,
        amount: params.amount,
        threshold: params.threshold,
        edge: params.edge,
        lumaOnly: params.lumaOnly,
        threads: params.threads,
        onProgress,
      });
    } catch (error) {
      this._state.threadsUsed = 1;
      this._setProgress(0.45, 'Параллельный запуск не удался — повтор синхронно…');
      await tick();
      return this._syncResult(methodId, image, params);
    }
  }

  async apply() {
    if (!this._state.source) {
      return this.getState();
    }
    if (this._state.status === 'processing') {
      return this.getState();
    }

    const token = ++this._runToken;
    const methodId = this._state.method;
    const methodMeta = METHODS[methodId];
    const params = { ...this._state.params };
    const image = this._state.source;
    const started = now();

    this._state.status = 'processing';
    this._state.progress = 0.02;
    this._state.progressLabel = 'Подготовка параметров…';
    this._state.error = null;
    this._state.threadsUsed = 0;
    this._emit();

    await tick();
    if (token !== this._runToken) return this.getState();

    try {
      this._setProgress(0.08, `Метод: ${methodMeta.shortLabel}`);
      const output = await this._runMethod(methodId, image, params);
      if (token !== this._runToken) return this.getState();
      if (!isImageBuffer(output)) {
        throw new Error('фильтр вернул некорректный результат');
      }

      await tick();
      if (token !== this._runToken) return this.getState();

      this._state.progress = 0.88;
      this._state.progressLabel = 'Постобработка: гистограмма и статистика…';
      this._emit();
      await tick();
      if (token !== this._runToken) return this.getState();

      const histograms = computeAllHistograms(output);
      const stats = {
        ...histogramStats(histograms.luma),
        sharpness: sharpnessMetric(output),
      };
      const elapsed = Math.max(0, now() - started);

      this._state.result = output;
      this._state.resultHistograms = histograms;
      this._state.resultStats = stats;
      this._state.resultMeta = {
        name: this._state.sourceMeta ? this._state.sourceMeta.name : 'изображение',
        width: output.width,
        height: output.height,
        method: methodId,
        label: methodMeta.label,
        shortLabel: methodMeta.shortLabel,
        elapsedMs: elapsed,
        threadsUsed: this._state.threadsUsed,
      };
      this._state.status = 'ready';
      this._state.progress = 1;
      this._state.progressLabel = 'Готово';
      this._state.error = null;
      this._state.elapsedMs = elapsed;
      this._state.lastMethodLabel = methodMeta.label;
      this._state.dirty = !sameParams(params, this._state.params) || this._state.method !== methodId;
      this._emit();
      return this.getState();
    } catch (error) {
      if (token !== this._runToken) return this.getState();
      this._state.status = 'error';
      this._state.progress = 0;
      this._state.progressLabel = 'Ошибка';
      this._state.error = `Не удалось выполнить «${methodMeta.shortLabel}»: ${messageOf(error)}`;
      this._state.dirty = true;
      this._emit();
      return this.getState();
    }
  }

  reset() {
    this._runToken += 1;
    this._state.result = null;
    this._state.resultMeta = null;
    this._state.resultHistograms = null;
    this._state.resultStats = null;
    this._state.status = 'idle';
    this._state.progress = 0;
    this._state.progressLabel = '';
    this._state.error = null;
    this._state.dirty = false;
    this._state.elapsedMs = 0;
    this._state.threadsUsed = 0;
    this._emit();
    return this.getState();
  }

  commitResult() {
    if (!this._state.result) return this.getState();
    const result = this._state.result;
    const resultMeta = this._state.resultMeta;
    const previousName = this._state.sourceMeta ? this._state.sourceMeta.name : 'изображение';
    const histograms = computeAllHistograms(result);
    const stats = {
      ...histogramStats(histograms.luma),
      sharpness: sharpnessMetric(result),
    };

    this._runToken += 1;
    this._state.source = result;
    this._state.sourceMeta = {
      name: previousName,
      width: result.width,
      height: result.height,
      label: resultMeta ? resultMeta.label : this._state.lastMethodLabel,
      method: resultMeta ? resultMeta.method : this._state.method,
      committed: true,
    };
    this._state.sourceHistograms = histograms;
    this._state.sourceStats = stats;
    this._state.result = null;
    this._state.resultMeta = null;
    this._state.resultHistograms = null;
    this._state.resultStats = null;
    this._state.status = 'idle';
    this._state.progress = 0;
    this._state.progressLabel = '';
    this._state.error = null;
    this._state.dirty = false;
    this._state.elapsedMs = 0;
    this._state.threadsUsed = 0;
    this._emit();
    return this.getState();
  }
}
