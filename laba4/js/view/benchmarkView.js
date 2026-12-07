import { runBenchmark, DEFAULT_BENCHMARK } from '../core/benchmark.js';
import { lineChartSvg, barChartSvg } from './charts.js';

const SEED_DEFAULT = 0x4c414234;
const LINE_ORDER = Object.freeze(['stepwise', 'dda', 'bresenham', 'wu']);
const LINE_LABELS = Object.freeze({
  stepwise: 'Пошаговый',
  dda: 'ЦДА',
  bresenham: 'Брезенхем',
  wu: 'Ву',
  bresenhamCircle: 'Брезенхем (окружность)',
});
const COLORS = Object.freeze({
  stepwise: '#0f766e',
  dda: '#0e7490',
  bresenham: '#1d4ed8',
  wu: '#7c3aed',
  circle: '#ea580c',
});

const FULL_LENGTHS = [...DEFAULT_BENCHMARK.lengths];
const PRESETS = Object.freeze({
  full: Object.freeze({
    label: 'Полный (100 000 / 50 000)',
    lineCount: DEFAULT_BENCHMARK.lineCount,
    circleCount: DEFAULT_BENCHMARK.circleCount,
    lengthCount: DEFAULT_BENCHMARK.lengthCount,
    counts: Object.freeze([...DEFAULT_BENCHMARK.counts]),
    circleCounts: Object.freeze([...DEFAULT_BENCHMARK.circleCounts]),
    lengths: Object.freeze([...FULL_LENGTHS]),
  }),
  medium: Object.freeze({
    label: 'Средний (50 000 / 10 000)',
    lineCount: 50000,
    circleCount: 10000,
    lengthCount: 10000,
    counts: Object.freeze([1000, 5000, 10000, 25000, 50000]),
    circleCounts: Object.freeze([500, 1000, 2500, 5000, 10000]),
    lengths: Object.freeze([...FULL_LENGTHS]),
  }),
  quick: Object.freeze({
    label: 'Быстрый (10 000 / 2 000)',
    lineCount: 10000,
    circleCount: 2000,
    lengthCount: 4000,
    counts: Object.freeze([500, 1000, 2500, 5000, 10000]),
    circleCounts: Object.freeze([200, 500, 1000, 2000]),
    lengths: Object.freeze([...FULL_LENGTHS]),
  }),
});

const PHASE_INFO = Object.freeze({
  generate: { label: 'Генерация', start: 0, weight: 0.08 },
  main: { label: 'Основной набор', start: 0.08, weight: 0.37 },
  countSeries: { label: 'Серия по количеству', start: 0.45, weight: 0.33 },
  lengthSeries: { label: 'Серия по длине', start: 0.78, weight: 0.22 },
});

const instances = new WeakMap();

export function initBenchmarkView(root, { archiveUrl = 'docs/analysis/results.json' } = {}) {
  if (!root || typeof root !== 'object' || typeof root.innerHTML !== 'string') {
    throw new TypeError('initBenchmarkView: ожидается DOM-элемент');
  }

  const existing = instances.get(root);
  if (existing) return existing;

  const state = {
    archiveUrl: typeof archiveUrl === 'string' && archiveUrl.trim() ? archiveUrl : 'docs/analysis/results.json',
    current: null,
    environment: null,
    source: null,
    running: false,
    destroyed: false,
    cancelRequested: false,
    usedMainThread: false,
    worker: null,
    runId: null,
    fallbackTimer: null,
    hideTimer: null,
    counter: 0,
    elements: null,
  };

  renderShell(root);
  const elements = {
    preset: root.querySelector('[data-role="preset"]'),
    seed: root.querySelector('[data-role="seed"]'),
    repetitions: root.querySelector('[data-role="repetitions"]'),
    run: root.querySelector('[data-role="run"]'),
    cancel: root.querySelector('[data-role="cancel"]'),
    download: root.querySelector('[data-role="download"]'),
    progress: root.querySelector('[data-role="progress"]'),
    phase: root.querySelector('[data-role="phase"]'),
    percent: root.querySelector('[data-role="percent"]'),
    fill: root.querySelector('[data-role="fill"]'),
    bar: root.querySelector('[data-role="bar"]'),
    note: root.querySelector('[data-role="note"]'),
    status: root.querySelector('[data-role="status"]'),
    warning: root.querySelector('[data-role="warning"]'),
    output: root.querySelector('[data-role="output"]'),
  };
  state.elements = elements;

  const api = {
    run: runBenchmarkFromUi,
    loadArchive,
    destroy,
  };

  bindEvents();
  instances.set(root, api);
  loadArchiveInternal(true);

  return api;

  function bindEvents() {
    elements.run.addEventListener('click', runBenchmarkFromUi);
    elements.cancel.addEventListener('click', cancelRun);
    elements.download.addEventListener('click', downloadJson);
    elements.seed.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        runBenchmarkFromUi();
      }
    });
  }

  function renderShell(container) {
    container.innerHTML = `
<div class="bench" data-bench-view>
  <header class="bench-header">
    <div class="bench-heading">
      <h2 id="benchmark-title" class="bench-title">Стресс-тест производительности</h2>
      <p class="bench-subtitle">100 000 отрезков и 50 000 окружностей на растре 1024×1024 — полный стресс-тест базовых растровых алгоритмов.</p>
    </div>
    <span class="bench-badge">все 8 октантов</span>
  </header>

  <div class="bench-controls">
    <label class="bench-field">
      <span class="bench-field-label">Набор</span>
      <select class="bench-input" data-role="preset">
        <option value="full" selected>Полный (100 000 / 50 000)</option>
        <option value="medium">Средний (50 000 / 10 000)</option>
        <option value="quick">Быстрый (10 000 / 2 000)</option>
      </select>
    </label>
    <label class="bench-field">
      <span class="bench-field-label">Seed</span>
      <input class="bench-input" data-role="seed" type="text" inputmode="numeric" spellcheck="false" autocomplete="off" value="1279345204" title="0x4c414234" aria-label="Seed бенчмарка, десятичный или 0x…">
      <span class="bench-hint" aria-hidden="true">0x4c414234</span>
    </label>
    <label class="bench-field">
      <span class="bench-field-label">Повторы</span>
      <select class="bench-input" data-role="repetitions">
        <option value="1" selected>1 (интерактивно)</option>
        <option value="3">3 (медиана)</option>
      </select>
    </label>
    <div class="bench-actions">
      <button class="bench-button bench-button--primary" type="button" data-role="run">Запустить</button>
      <button class="bench-button" type="button" data-role="cancel" disabled>Отменить</button>
      <button class="bench-button bench-button--ghost" type="button" data-role="download" disabled>Скачать JSON</button>
    </div>
  </div>

  <div class="bench-progress" data-role="progress" hidden>
    <div class="bench-progress-head">
      <span class="bench-progress-phase" data-role="phase">Генерация</span>
      <span class="bench-progress-percent" data-role="percent">0 %</span>
    </div>
    <div class="bench-progress-track" data-role="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="Прогресс бенчмарка">
      <div class="bench-progress-fill" data-role="fill"></div>
    </div>
    <p class="bench-progress-note" data-role="note" hidden></p>
  </div>

  <p class="bench-status" data-role="status" role="status">Загрузка архивного прогона…</p>
  <p class="bench-warning" data-role="warning" role="status" hidden></p>

  <div class="bench-output" data-role="output">
    <div class="bench-empty">
      <p class="bench-empty-title">Загрузка архивного прогона…</p>
      <p class="bench-muted">Показан последний сохранённый результат; после запуска он заменится текущим замером.</p>
    </div>
  </div>
</div>`;
  }

  function runBenchmarkFromUi() {
    if (state.running || state.destroyed) return;
    const options = buildOptions();

    state.running = true;
    state.cancelRequested = false;
    state.usedMainThread = false;
    clearHideTimer();
    setWarning('');
    setStatus('Выполняется стресс-тест…');
    setBusy(true);
    showProgress();
    applyProgress({ phase: 'generate', done: 0, total: 1, message: 'Подготовка данных…' });
    startWorkerRun(options);
  }

  function buildOptions() {
    const selected = elements.preset.value;
    const preset = PRESETS[selected] || PRESETS.full;
    let seed = parseSeed(elements.seed.value);
    if (seed === null) {
      seed = SEED_DEFAULT;
      elements.seed.value = String(SEED_DEFAULT);
    }
    const repetitions = elements.repetitions.value === '3' ? 3 : 1;

    return {
      width: DEFAULT_BENCHMARK.width,
      height: DEFAULT_BENCHMARK.height,
      lineCount: preset.lineCount,
      circleCount: preset.circleCount,
      seed,
      repetitions,
      lengthCount: preset.lengthCount,
      lengths: [...preset.lengths],
      counts: [...preset.counts],
      circleCounts: [...preset.circleCounts],
    };
  }

  function parseSeed(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return SEED_DEFAULT;
    if (/^0x[0-9a-f]+$/i.test(text)) {
      const parsed = Number.parseInt(text.slice(2), 16);
      return Number.isFinite(parsed) ? parsed >>> 0 : null;
    }
    if (/^\d+$/.test(text)) {
      const parsed = Number.parseInt(text, 10);
      return Number.isFinite(parsed) ? parsed >>> 0 : null;
    }
    return null;
  }

  function startWorkerRun(options) {
    const id = `bench-${Date.now()}-${state.counter += 1}`;
    state.runId = id;
    let worker;
    try {
      if (typeof Worker !== 'function') throw new Error('Worker не поддерживается браузером');
      worker = new Worker(new URL('../core/benchmarkWorker.js', import.meta.url), { type: 'module' });
    } catch (error) {
      state.runId = null;
      startMainThreadFallback(options, describeError(error));
      return;
    }

    state.worker = worker;
    let settled = false;

    const abandonWorker = () => {
      if (state.worker === worker) {
        try {
          worker.terminate();
        } catch {}
        state.worker = null;
      }
      if (state.runId === id) state.runId = null;
    };

    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      const reason = event && event.message ? event.message : 'worker не загрузился';
      const current = state.runId === id && state.running;
      abandonWorker();
      if (current) startMainThreadFallback(options, reason);
    };

    worker.onmessage = (event) => {
      const data = event && event.data;
      if (!data || data.id !== id) return;
      if (state.runId !== id || !state.running) return;
      if (data.type === 'progress') {
        applyProgress(data.progress);
        return;
      }
      if (settled) return;
      if (data.type === 'done') {
        settled = true;
        if (state.running) finishRun(data.result);
        return;
      }
      if (data.type === 'error') {
        settled = true;
        if (!state.running) return;
        abandonWorker();
        startMainThreadFallback(options, data.message || 'неизвестная ошибка worker');
      }
    };

    try {
      worker.postMessage({ id, options });
    } catch (error) {
      if (settled) return;
      settled = true;
      abandonWorker();
      if (state.running) startMainThreadFallback(options, describeError(error));
    }
  }

  function startMainThreadFallback(options, reason) {
    if (!state.running) return;
    state.usedMainThread = true;
    const detail = describeError(reason);
    setWarning(`Worker не смог выполнить прогон (${detail}). Бенчмарк выполняется в основном потоке — вкладка может не отвечать до завершения.`);
    setStatus('Выполняется в основном потоке…');

    state.fallbackTimer = setTimeout(() => {
      state.fallbackTimer = null;
      if (state.destroyed || !state.running) return;
      try {
        const result = runBenchmark(options, {
          onProgress: (progress) => {
            if (state.running) applyProgress(progress);
          },
        });
        if (!state.running) return;
        finishRun(result);
      } catch (error) {
        if (!state.running) return;
        finishError(describeError(error));
      }
    }, 80);
  }

  function finishRun(result) {
    cleanupWorker();
    if (!result || typeof result !== 'object') {
      finishError('бенчмарк вернул пустой результат');
      return;
    }

    state.running = false;
    state.cancelRequested = false;
    state.current = result;
    state.environment = currentEnvironment();
    state.source = 'current';
    renderCurrent();
    setStatus(describeCurrentStatus(state.environment));
    if (state.usedMainThread) {
      setWarning('Бенчмарк выполнен в основном потоке. Результат корректен, но интерфейс был занят во время замера.');
    } else {
      setWarning('');
    }
    setBusy(false);
    finishProgress();
  }

  function finishError(message) {
    cleanupWorker();
    state.running = false;
    state.cancelRequested = false;
    clearHideTimer();
    hideProgress();
    setBusy(false);
    const detail = describeError(message);
    setWarning(`Не удалось выполнить прогон: ${detail}`);
    if (state.current) {
      setStatus('Прогон завершился ошибкой. Показан предыдущий результат.');
    } else {
      elements.output.innerHTML = renderRunError(detail);
      setStatus('Прогон завершился ошибкой.');
    }
  }

  function cancelRun() {
    if (!state.running) return;
    state.cancelRequested = true;
    state.running = false;
    cleanupWorker();
    if (state.fallbackTimer !== null) {
      clearTimeout(state.fallbackTimer);
      state.fallbackTimer = null;
    }
    clearHideTimer();
    hideProgress();
    setBusy(false);
    setWarning('');
    if (state.current) {
      setStatus(`Прогон отменён. Показан ${state.source === 'archive' ? 'архивный' : 'текущий'} результат.`);
    } else {
      setStatus('Прогон отменён.');
      elements.output.innerHTML = `<div class="bench-empty"><p class="bench-empty-title">Прогон отменён</p><p class="bench-muted">Запустите тест снова, чтобы получить результат.</p></div>`;
    }
  }

  function cleanupWorker() {
    if (state.worker) {
      try {
        state.worker.terminate();
      } catch {}
      state.worker = null;
    }
    state.runId = null;
  }

  async function loadArchive() {
    return loadArchiveInternal(false);
  }

  async function loadArchiveInternal(auto) {
    const url = state.archiveUrl;
    try {
      if (typeof fetch !== 'function') throw new Error('fetch недоступен в этом окружении');
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const archive = normalizeArchive(payload);
      if (!archive) throw new Error('неожиданный формат файла результатов');
      if (state.destroyed || state.running) return false;
      if (auto && state.source === 'current') return true;

      state.current = archive.result;
      state.environment = archive.environment;
      state.source = 'archive';
      renderCurrent();
      setStatus(describeArchiveStatus(archive));
      setWarning('');
      updateDownloadState();
      return true;
    } catch (error) {
      if (state.destroyed || state.running) return false;
      if (auto && state.source === 'current') return false;
      const message = describeError(error);
      if (!state.current) {
        elements.output.innerHTML = renderArchiveError(message, state.archiveUrl);
        setStatus('Архивный прогон недоступен. Можно запустить тест вручную.');
      } else {
        setWarning(`Не удалось обновить архивный прогон: ${message}`);
      }
      updateDownloadState();
      return false;
    }
  }

  function renderCurrent() {
    if (!state.current) {
      elements.output.innerHTML = `<div class="bench-empty"><p class="bench-empty-title">Пока нет результатов</p><p class="bench-muted">Запустите бенчмарк кнопкой «Запустить».</p></div>`;
      return;
    }
    elements.output.innerHTML = renderResult(state.current, state.source);
  }

  function setStatus(text) {
    if (elements.status) elements.status.textContent = String(text == null ? '' : text);
  }

  function setWarning(text) {
    if (!elements.warning) return;
    if (!text) {
      elements.warning.hidden = true;
      elements.warning.textContent = '';
      return;
    }
    elements.warning.hidden = false;
    elements.warning.textContent = text;
  }

  function setBusy(busy) {
    elements.preset.disabled = busy;
    elements.seed.disabled = busy;
    elements.repetitions.disabled = busy;
    elements.run.disabled = busy;
    elements.cancel.disabled = !busy;
    elements.download.disabled = busy || !state.current;
  }

  function updateDownloadState() {
    if (!elements.download) return;
    elements.download.disabled = state.running || !state.current;
  }

  function showProgress() {
    elements.progress.hidden = false;
  }

  function hideProgress() {
    elements.progress.hidden = true;
    elements.fill.style.width = '0%';
    elements.percent.textContent = '0 %';
    elements.phase.textContent = 'Генерация';
    elements.bar.setAttribute('aria-valuenow', '0');
    elements.note.textContent = '';
    elements.note.hidden = true;
  }

  function clearHideTimer() {
    if (state.hideTimer !== null) {
      clearTimeout(state.hideTimer);
      state.hideTimer = null;
    }
  }

  function finishProgress() {
    elements.progress.hidden = false;
    elements.phase.textContent = 'Готово';
    elements.percent.textContent = '100 %';
    elements.fill.style.width = '100%';
    elements.bar.setAttribute('aria-valuenow', '100');
    elements.note.textContent = '';
    elements.note.hidden = true;
    clearHideTimer();
    state.hideTimer = setTimeout(() => {
      state.hideTimer = null;
      if (!state.running) hideProgress();
    }, 1100);
  }

  function applyProgress(progress) {
    if (!progress || typeof progress !== 'object') return;
    const info = PHASE_INFO[progress.phase];
    const percent = phasePercent(progress.phase, progress.done, progress.total);
    const message = typeof progress.message === 'string' ? progress.message : '';
    elements.phase.textContent = info ? info.label : 'Выполняется';
    elements.percent.textContent = `${Math.round(percent)} %`;
    elements.fill.style.width = `${percent}%`;
    elements.bar.setAttribute('aria-valuenow', String(Math.round(percent)));
    elements.note.textContent = message;
    elements.note.hidden = message === '';
  }

  function downloadJson() {
    if (!state.current) return;
    const payload = {};
    if (state.environment) payload.environment = state.environment;
    payload.result = state.current;

    let json;
    try {
      json = JSON.stringify(payload, null, 2);
    } catch (error) {
      setWarning(`Не удалось сериализовать результат: ${describeError(error)}`);
      return;
    }

    if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setWarning('Скачивание недоступно в этом окружении.');
      return;
    }

    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `benchmark-${state.source === 'current' ? 'run' : 'archive'}-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  function destroy() {
    state.destroyed = true;
    state.running = false;
    state.cancelRequested = true;
    clearHideTimer();
    if (state.fallbackTimer !== null) {
      clearTimeout(state.fallbackTimer);
      state.fallbackTimer = null;
    }
    cleanupWorker();
    instances.delete(root);
    root.innerHTML = '';
  }
}

function toFinite(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function pickNumber(...values) {
  for (const value of values) {
    const parsed = toFinite(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumber(value, digits = 0) {
  const number = toFinite(value);
  if (number === null) return '—';
  const precision = Math.max(0, Math.min(6, Math.trunc(digits)));
  try {
    return number.toLocaleString('ru-RU', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
  } catch {
    return number.toFixed(precision);
  }
}

function formatMs(value) {
  const number = toFinite(value);
  return number === null ? '—' : `${formatNumber(number, 2)} мс`;
}

function formatUs(value) {
  const number = toFinite(value);
  return number === null ? '—' : `${formatNumber(number, 3)} мкс`;
}

function formatRatio(value) {
  const number = toFinite(value);
  return number === null ? '—' : `${formatNumber(number, 2)}×`;
}

function formatSeed(value) {
  const number = toFinite(value);
  if (number === null) return '—';
  return `0x${(number >>> 0).toString(16).padStart(8, '0')}`;
}

function formatDateTime(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function describeError(error) {
  if (!error) return 'неизвестная ошибка';
  if (typeof error === 'string') return error;
  if (typeof error.message === 'string' && error.message) return error.message;
  try {
    return String(error);
  } catch {
    return 'неизвестная ошибка';
  }
}

function normalizeArchive(payload) {
  if (!isObject(payload)) return null;
  const result = isObject(payload.result) ? payload.result : payload;
  if (!isObject(result)) return null;
  const looksLikeResult = Array.isArray(result.lines)
    || Array.isArray(result.circles)
    || isObject(result.countSeries)
    || isObject(result.lengthSeries)
    || isObject(result.meta);
  if (!looksLikeResult) return null;
  return {
    environment: isObject(payload.environment) && payload.environment !== result ? payload.environment : null,
    result,
  };
}

function currentEnvironment() {
  const environment = { date: new Date().toISOString() };
  if (typeof navigator !== 'undefined') {
    if (navigator.userAgent) environment.userAgent = navigator.userAgent;
    if (navigator.platform) environment.platform = navigator.platform;
    const cores = toFinite(navigator.hardwareConcurrency);
    if (cores !== null) environment.cores = cores;
  }
  return environment;
}

function describeArchiveStatus(archive) {
  const environment = archive.environment || {};
  const result = archive.result || {};
  const parts = ['Источник: архивный прогон'];
  const date = formatDateTime(environment.date || result.generatedAt);
  if (date) parts.push(date);
  if (environment.node) parts.push(`Node.js ${environment.node}`);
  if (environment.cpu) parts.push(String(environment.cpu));
  else if (environment.platform) parts.push(`${environment.platform}${environment.arch ? ` / ${environment.arch}` : ''}`);
  return parts.join(' · ');
}

function describeCurrentStatus(environment) {
  const parts = ['Источник: текущий прогон'];
  const date = formatDateTime(environment && environment.date);
  if (date) parts.push(date);
  const cores = environment ? toFinite(environment.cores) : null;
  if (cores !== null) parts.push(`${formatNumber(cores, 0)} ядер`);
  parts.push('браузер');
  return parts.join(' · ');
}

function findLine(result, id) {
  const lines = Array.isArray(result && result.lines) ? result.lines : [];
  return lines.find((item) => isObject(item) && item.id === id) || null;
}

function algorithmLabel(result, id) {
  const lines = Array.isArray(result && result.lines) ? result.lines : [];
  const circles = Array.isArray(result && result.circles) ? result.circles : [];
  const found = lines.find((item) => isObject(item) && item.id === id)
    || circles.find((item) => isObject(item) && item.id === id);
  if (found && found.label) return String(found.label);
  return LINE_LABELS[id] || String(id);
}

function ratioFor(result, id) {
  const meta = isObject(result && result.meta) ? result.meta : {};
  const metaKey = `${id}VsBresenham`;
  const metaValue = toFinite(meta[metaKey]);
  if (metaValue !== null) return metaValue;

  const target = findLine(result, id);
  const base = findLine(result, 'bresenham');
  const targetMs = target ? toFinite(target.totalMs) : null;
  const baseMs = base ? toFinite(base.totalMs) : null;
  if (targetMs === null || baseMs === null || baseMs <= 0) return null;
  return targetMs / baseMs;
}

function ratioPhrase(name, ratio) {
  if (ratio === null || !(ratio > 0) || !Number.isFinite(ratio)) return '';
  const slower = ratio >= 1;
  const value = slower ? ratio : 1 / ratio;
  return `${name} ${slower ? 'медленнее' : 'быстрее'} Брезенхема в ${formatRatio(value)}`;
}

function phasePercent(phase, done, total) {
  const info = PHASE_INFO[phase];
  if (!info) return 0;
  const finished = toFinite(done);
  const all = toFinite(total);
  const local = finished !== null && all !== null && all > 0
    ? Math.max(0, Math.min(1, finished / all))
    : 0;
  return Math.min(100, Math.max(0, (info.start + info.weight * local) * 100));
}

function renderResult(result, source) {
  const meta = isObject(result.meta) ? result.meta : {};
  const config = isObject(result.config) ? result.config : {};
  const lines = Array.isArray(result.lines) ? result.lines.filter(isObject) : [];
  const circles = Array.isArray(result.circles) ? result.circles.filter(isObject) : [];
  const lineCount = pickNumber(config.lineCount, meta.lineCount) ?? DEFAULT_BENCHMARK.lineCount;
  const circleCount = pickNumber(config.circleCount, meta.circleCount) ?? DEFAULT_BENCHMARK.circleCount;

  return `<div class="bench-result" data-source="${source === 'current' ? 'current' : 'archive'}">
    ${renderRunMeta(result, source)}
    ${renderSummary(result, { lines, circles, meta, lineCount, circleCount })}
    ${renderCallout(result)}
    ${renderCharts(result, { lineCount, circleCount, config })}
    ${renderTables(result, { lines, circles, meta, config, lineCount, circleCount })}
    <p class="bench-footnote">Числа зависят от машины, загрузки и JIT-прогрева; сравнивайте отношения и порядок величин, а не абсолютные миллисекунды.</p>
  </div>`;
}

function renderRunMeta(result, source) {
  const config = isObject(result.config) ? result.config : {};
  const meta = isObject(result.meta) ? result.meta : {};
  const parts = [];
  const width = pickNumber(config.width);
  const height = pickNumber(config.height);
  if (width !== null && height !== null) {
    parts.push(`Растр ${formatNumber(width, 0)}×${formatNumber(height, 0)}`);
  }
  if (toFinite(config.seed) !== null) parts.push(`seed ${formatSeed(config.seed)}`);
  const repetitions = pickNumber(meta.repetitions, config.repetitions);
  if (repetitions !== null) {
    parts.push(`повторов ${formatNumber(repetitions, 0)}`);
    if (repetitions > 1 && meta.timing === 'median') parts.push('медианное время');
    else if (repetitions === 1) parts.push('одно измерение');
  }
  if (!parts.length) parts.push(source === 'current' ? 'Текущий прогон' : 'Архивный прогон');
  return `<p class="bench-run-meta">${parts.map((part) => escapeHtml(part)).join(' · ')}</p>`;
}

function renderSummary(result, { lines, circles, meta, lineCount, circleCount }) {
  const bresenham = lines.find((item) => item.id === 'bresenham') || null;
  const dda = lines.find((item) => item.id === 'dda') || null;
  const wu = lines.find((item) => item.id === 'wu') || null;
  const circle = circles[0] || null;

  const bresMs = bresenham ? toFinite(bresenham.totalMs) : null;
  const bresUs = bresenham ? toFinite(bresenham.perPrimitiveUs) : null;
  const circleMs = circle ? toFinite(circle.totalMs) : null;
  const circleUs = circle ? toFinite(circle.perPrimitiveUs) : null;
  const ddaRatio = ratioFor(result, 'dda');
  const wuRatio = ratioFor(result, 'wu');
  const octants = Array.isArray(result.octants) ? result.octants.map(toFinite).filter((value) => value !== null) : [];
  const metaCovered = toFinite(meta.octantsCovered);
  const hasOctantData = octants.length > 0 || metaCovered !== null;
  const covered = metaCovered !== null
    ? metaCovered
    : octants.filter((value) => value > 0).length;

  const cards = [];
  cards.push(summaryCard(
    `Брезенхем · ${formatNumber(lineCount, 0)} линий`,
    bresMs === null ? '—' : `${escapeHtml(formatNumber(bresMs, 2))} <span class="bench-summary-unit">мс</span>`,
    bresUs === null ? 'нет данных' : `${formatNumber(bresUs, 3)} мкс/отрезок`,
  ));
  cards.push(summaryCard(
    'ЦДА / Брезенхем',
    ddaRatio === null ? '—' : escapeHtml(formatRatio(ddaRatio)),
    dda && bresenham ? `${formatMs(dda.totalMs)} / ${formatMs(bresenham.totalMs)}` : 'нет данных',
  ));
  cards.push(summaryCard(
    'Ву / Брезенхем',
    wuRatio === null ? '—' : escapeHtml(formatRatio(wuRatio)),
    wu && bresenham ? `${formatMs(wu.totalMs)} / ${formatMs(bresenham.totalMs)}` : 'нет данных',
  ));
  cards.push(summaryCard(
    `Окружности · ${formatNumber(circleCount, 0)}`,
    circleMs === null ? '—' : `${escapeHtml(formatNumber(circleMs, 2))} <span class="bench-summary-unit">мс</span>`,
    circleUs === null ? 'нет данных' : `${formatNumber(circleUs, 3)} мкс/окружность`,
  ));
  cards.push(summaryCard(
    'Покрытие октантов',
    hasOctantData ? `${formatNumber(covered, 0)} <span class="bench-summary-unit">/ 8</span>` : '—',
    !hasOctantData ? 'нет данных' : covered === 8 ? 'все направления веера' : `покрыто ${formatNumber(covered, 0)} из 8`,
  ));

  return `<div class="bench-summary">${cards.join('')}</div>`;
}

function summaryCard(label, valueHtml, note) {
  return `<article class="bench-summary-card">
    <p class="bench-summary-label">${escapeHtml(label)}</p>
    <p class="bench-summary-value">${valueHtml}</p>
    <p class="bench-summary-note">${escapeHtml(note)}</p>
  </article>`;
}

function renderCallout(result) {
  const ddaRatio = ratioFor(result, 'dda');
  const wuRatio = ratioFor(result, 'wu');
  const stepRatio = ratioFor(result, 'stepwise');
  if (ddaRatio === null && wuRatio === null) return '';

  const phrases = [];
  const ddaPhrase = ratioPhrase('ЦДА', ddaRatio);
  if (ddaPhrase) phrases.push(ddaPhrase);
  const wuPhrase = ratioPhrase('Ву', wuRatio);
  if (wuPhrase) phrases.push(wuPhrase);
  if (!phrases.length) return '';

  const head = phrases.map((phrase) => `<strong>${escapeHtml(phrase)}</strong>`).join(', а ');
  const stepNote = stepRatio !== null
    ? `Пошаговый в этом прогоне дал ${formatRatio(stepRatio)} от времени Брезенхема.`
    : '';

  return `<aside class="bench-callout" role="note">
    <p class="bench-callout-head">${head}.</p>
    <p class="bench-callout-text">ЦДА ведёт координаты в числах с плавающей точкой и округляет их на каждом шаге, тогда как Брезенхем накапливает целочисленную ошибку. Ву дополнительно считает интенсивности и записывает до двух пикселей на шаг — поэтому он дороже.</p>
    ${stepNote ? `<p class="bench-callout-text">${escapeHtml(stepNote)}</p>` : ''}
  </aside>`;
}

function renderCharts(result, { lineCount, circleCount, config }) {
  const countSeries = isObject(result.countSeries) ? result.countSeries : {};
  const lengthSeries = isObject(result.lengthSeries) ? result.lengthSeries : {};
  const countValues = Array.isArray(countSeries.counts) ? countSeries.counts : [];
  const countMap = isObject(countSeries.lines) ? countSeries.lines : {};
  const lengthValues = Array.isArray(lengthSeries.lengths) ? lengthSeries.lengths : [];
  const lengthMap = isObject(lengthSeries.lines) ? lengthSeries.lines : {};

  const countEntries = lineSeriesEntries(result, countMap);
  const lengthEntries = lineSeriesEntries(result, lengthMap);

  const countChart = countValues.length && countEntries.length
    ? lineChartSvg({
      title: 'Линии: время от количества',
      xLabel: 'Количество линий',
      yLabel: 'Время, мс',
      xValues: countValues,
      series: countEntries,
      xDigits: 0,
      yDigits: 2,
    })
    : chartEmpty('Нет данных для графика времени от количества.');

  const lengthChart = lengthValues.length && lengthEntries.length
    ? lineChartSvg({
      title: 'Линии: время от длины',
      xLabel: 'Длина отрезка, px',
      yLabel: 'Время, мс',
      xValues: lengthValues,
      series: lengthEntries,
      xDigits: 0,
      yDigits: 2,
    })
    : chartEmpty('Нет данных для графика времени от длины.');

  const circleCounts = Array.isArray(config.circleCounts) ? config.circleCounts : [...DEFAULT_BENCHMARK.circleCounts];
  const circleTimes = Array.isArray(countSeries.circles) ? countSeries.circles : [];
  const circleSeries = circleTimes.length
    ? [{ label: 'Окружности', color: COLORS.circle, values: circleTimes }]
    : [];
  const circleChart = circleCounts.length && circleSeries.length
    ? lineChartSvg({
      title: 'Окружности: время от количества',
      xLabel: 'Количество окружностей',
      yLabel: 'Время, мс',
      xValues: circleCounts,
      series: circleSeries,
      xDigits: 0,
      yDigits: 2,
    })
    : chartEmpty('Нет данных для графика окружностей.');

  const barItems = LINE_ORDER
    .map((id) => ({ id, item: findLine(result, id) }))
    .filter(({ item }) => item && toFinite(item.totalMs) !== null);
  const barChart = barItems.length
    ? barChartSvg({
      title: `${formatNumber(lineCount, 0)} линий: суммарное время`,
      xLabel: 'Алгоритм',
      yLabel: 'Время, мс',
      labels: barItems.map(({ id }) => algorithmLabel(result, id)),
      values: barItems.map(({ item }) => item.totalMs),
      colors: barItems.map(({ id }) => COLORS[id]),
      xDigits: 0,
      yDigits: 2,
    })
    : chartEmpty('Нет данных для столбчатого графика.');

  return `<section class="bench-section">
    <div class="bench-section-head">
      <h3 class="bench-section-title">Графики</h3>
      <p class="bench-section-note">Время в миллисекундах; меньше — лучше. Наведите на точку или столбец, чтобы увидеть точное значение.</p>
    </div>
    <div class="bench-grid bench-grid--charts">
      ${chartCard(countChart)}
      ${chartCard(lengthChart)}
      ${chartCard(circleChart)}
      ${chartCard(barChart, `${formatNumber(lineCount, 0)} отрезков · ${formatNumber(circleCount, 0)} окружностей`)}
    </div>
  </section>`;
}

function lineSeriesEntries(result, map) {
  return LINE_ORDER
    .map((id) => ({
      label: algorithmLabel(result, id),
      color: COLORS[id],
      values: Array.isArray(map[id]) ? map[id] : [],
    }))
    .filter((entry) => entry.values.length > 0);
}

function chartCard(svg, caption = '') {
  return `<figure class="bench-chart-card">${svg}${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`;
}

function chartEmpty(text) {
  return `<div class="bench-chart-empty" role="note">${escapeHtml(text)}</div>`;
}

function renderTables(result, { lines, circles, meta, config, lineCount, circleCount }) {
  const lineTable = renderLineTable(result, lines);
  const circleTable = renderCircleTable(circles, meta);
  const countTable = renderCountTable(result);
  const lengthTable = renderLengthTable(result, config);
  const circleCountTable = renderCircleCountTable(result, config);
  const octantTable = renderOctantTable(result);

  return `<section class="bench-section">
    <div class="bench-section-head">
      <h3 class="bench-section-title">Таблицы замеров</h3>
      <p class="bench-section-note">Основной набор, серии по количеству и длине, распределение отрезков по октантам.</p>
    </div>
    <div class="bench-grid bench-grid--tables">
      ${tableBlock(`Линии · ${formatNumber(lineCount, 0)} отрезков`, 'Суммарное время и удельная стоимость по алгоритмам.', lineTable)}
      ${tableBlock(`Окружности · ${formatNumber(circleCount, 0)}`, 'Брезенхем для окружностей: время, пиксели и средний радиус.', circleTable)}
    </div>
    <div class="bench-grid bench-grid--series">
      ${tableBlock('Серия по количеству линий', 'Время в миллисекундах для фиксированных подмножеств.', countTable)}
      ${tableBlock('Серия по длине', `По ${formatNumber(pickNumber(config.lengthCount) ?? DEFAULT_BENCHMARK.lengthCount, 0)} линий на каждую длину.`, lengthTable)}
      ${tableBlock('Серия по количеству окружностей', 'Время и удельная стоимость для роста числа окружностей.', circleCountTable)}
    </div>
    <div class="bench-grid bench-grid--tables">
      ${tableBlock('Распределение по октантам', 'Покрытие всех восьми направлений веера.', octantTable)}
    </div>
  </section>`;
}

function tableBlock(title, description, body) {
  return `<article class="bench-block">
    <header class="bench-block-head">
      <h4 class="bench-block-title">${escapeHtml(title)}</h4>
      <p class="bench-block-note">${escapeHtml(description)}</p>
    </header>
    ${body}
  </article>`;
}

function renderLineTable(result, lines) {
  if (!lines.length) return emptyInline('Нет данных о линиях.');
  const bresenham = lines.find((item) => item.id === 'bresenham') || null;
  const bresMs = bresenham ? toFinite(bresenham.totalMs) : null;
  const head = ['Алгоритм', 'Всего, мс', 'мкс/отрезок', 'Пикселей', 'Пикс./отрезок', 'К Брезенхему'];
  const rows = lines.map((item) => {
    const totalMs = toFinite(item.totalMs);
    const ratio = totalMs !== null && bresMs !== null && bresMs > 0 ? totalMs / bresMs : null;
    const highlight = item.id === 'bresenham' ? ' class="bench-row--highlight"' : '';
    return `<tr${highlight}>
      <th scope="row" class="bench-cell-name">${escapeHtml(item.label || algorithmLabel(result, item.id))}</th>
      <td class="bench-num">${formatMs(item.totalMs)}</td>
      <td class="bench-num">${formatUs(item.perPrimitiveUs)}</td>
      <td class="bench-num">${formatNumber(item.pixels, 0)}</td>
      <td class="bench-num">${formatNumber(item.pixelsPerPrimitive, 2)}</td>
      <td class="bench-num">${formatRatio(ratio)}</td>
    </tr>`;
  }).join('');
  return renderTable(head, rows);
}

function renderCircleTable(circles, meta) {
  if (!circles.length) return emptyInline('Нет данных об окружностях.');
  const head = ['Алгоритм', 'Всего, мс', 'мкс/окружность', 'Пикселей', 'Средний радиус'];
  const rows = circles.map((item) => {
    const meanRadius = pickNumber(item.meanRadius, meta.circleRadiusAvg);
    return `<tr>
      <th scope="row" class="bench-cell-name">${escapeHtml(item.label || LINE_LABELS[item.id] || item.id)}</th>
      <td class="bench-num">${formatMs(item.totalMs)}</td>
      <td class="bench-num">${formatUs(item.perPrimitiveUs)}</td>
      <td class="bench-num">${formatNumber(item.pixels, 0)}</td>
      <td class="bench-num">${meanRadius === null ? '—' : `${formatNumber(meanRadius, 2)} px`}</td>
    </tr>`;
  }).join('');
  return renderTable(head, rows);
}

function renderCountTable(result) {
  const series = isObject(result.countSeries) ? result.countSeries : {};
  const counts = Array.isArray(series.counts) ? series.counts : [];
  const map = isObject(series.lines) ? series.lines : {};
  if (!counts.length) return emptyInline('Нет данных серии по количеству.');
  const head = ['Количество линий', ...LINE_ORDER.map((id) => algorithmLabel(result, id))];
  const rows = counts.map((count, index) => {
    const highlight = index === counts.length - 1 ? ' class="bench-row--highlight"' : '';
    const cells = LINE_ORDER.map((id) => {
      const values = Array.isArray(map[id]) ? map[id] : [];
      return `<td class="bench-num">${formatMs(values[index])}</td>`;
    }).join('');
    return `<tr${highlight}><th scope="row" class="bench-num">${formatNumber(count, 0)}</th>${cells}</tr>`;
  }).join('');
  return renderTable(head, rows);
}

function renderLengthTable(result, config) {
  const series = isObject(result.lengthSeries) ? result.lengthSeries : {};
  const lengths = Array.isArray(series.lengths)
    ? series.lengths
    : Array.isArray(config.lengths) ? config.lengths : [];
  const map = isObject(series.lines) ? series.lines : {};
  if (!lengths.length) return emptyInline('Нет данных серии по длине.');
  const head = ['Длина, px', ...LINE_ORDER.map((id) => algorithmLabel(result, id))];
  const rows = lengths.map((length, index) => {
    const highlight = index === lengths.length - 1 ? ' class="bench-row--highlight"' : '';
    const cells = LINE_ORDER.map((id) => {
      const values = Array.isArray(map[id]) ? map[id] : [];
      return `<td class="bench-num">${formatMs(values[index])}</td>`;
    }).join('');
    return `<tr${highlight}><th scope="row" class="bench-num">${formatNumber(length, 0)}</th>${cells}</tr>`;
  }).join('');
  return renderTable(head, rows);
}

function renderCircleCountTable(result, config) {
  const series = isObject(result.countSeries) ? result.countSeries : {};
  const counts = Array.isArray(config.circleCounts) ? config.circleCounts : [...DEFAULT_BENCHMARK.circleCounts];
  const times = Array.isArray(series.circles) ? series.circles : [];
  if (!counts.length || !times.length) return emptyInline('Нет данных серии по окружностям.');
  const head = ['Количество окружностей', 'Время, мс', 'мкс/окружность'];
  const rows = counts.map((count, index) => {
    const time = toFinite(times[index]);
    const countNumber = toFinite(count);
    const per = time !== null && countNumber !== null && countNumber > 0
      ? (time * 1000) / countNumber
      : null;
    const highlight = index === counts.length - 1 ? ' class="bench-row--highlight"' : '';
    return `<tr${highlight}>
      <th scope="row" class="bench-num">${formatNumber(count, 0)}</th>
      <td class="bench-num">${formatMs(time)}</td>
      <td class="bench-num">${formatUs(per)}</td>
    </tr>`;
  }).join('');
  return renderTable(head, rows);
}

function renderOctantTable(result) {
  const raw = Array.isArray(result.octants) ? result.octants : [];
  const octants = raw.map(toFinite).filter((value) => value !== null);
  if (!octants.length) return emptyInline('Нет данных о распределении по октантам.');
  const total = octants.reduce((sum, value) => sum + value, 0);
  const head = ['Октант', 'Линий', 'Доля'];
  const rows = octants.map((count, index) => {
    const share = total > 0 ? (count / total) * 100 : null;
    return `<tr>
      <th scope="row" class="bench-num">#${index}</th>
      <td class="bench-num">${formatNumber(count, 0)}</td>
      <td class="bench-num">${share === null ? '—' : `${formatNumber(share, 1)} %`}</td>
    </tr>`;
  }).join('');
  const footer = `<tr class="bench-row--total">
    <th scope="row">Всего</th>
    <td class="bench-num">${formatNumber(total, 0)}</td>
    <td class="bench-num">${total > 0 ? '100,0 %' : '—'}</td>
  </tr>`;
  return renderTable(head, rows, footer);
}

function renderTable(head, rows, footer = '') {
  const headHtml = head.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join('');
  return `<div class="bench-table-wrap">
    <table class="bench-table">
      <thead><tr>${headHtml}</tr></thead>
      <tbody>${rows}${footer}</tbody>
    </table>
  </div>`;
}

function emptyInline(text) {
  return `<p class="bench-empty-inline">${escapeHtml(text)}</p>`;
}

function renderArchiveError(message, url) {
  return `<div class="bench-empty">
    <p class="bench-empty-title">Архивный прогон недоступен</p>
    <p>Не удалось загрузить <code>${escapeHtml(url)}</code>: ${escapeHtml(message)}.</p>
    <p class="bench-muted">Это нормально при открытии через <code>file://</code> или если файл ещё не сгенерирован. Нажмите «Запустить», чтобы выполнить стресс-тест прямо в браузере.</p>
  </div>`;
}

function renderRunError(message) {
  return `<div class="bench-empty">
    <p class="bench-empty-title">Прогон завершился ошибкой</p>
    <p>${escapeHtml(message)}.</p>
    <p class="bench-muted">Попробуйте уменьшить набор или запустить тест повторно.</p>
  </div>`;
}
