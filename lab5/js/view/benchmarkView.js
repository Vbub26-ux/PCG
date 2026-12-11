import { runSpatialBenchmark } from '../core/benchmark.js';
import { SEGMENT_ALGORITHMS } from '../core/segmentClip.js';
import { DEFAULT_SEED } from '../core/generator.js';
import { lineChart, barChart, injectSvg } from './charts.js';

const DEFAULT_DEPTHS = [4, 6, 8, 10, 12];
const DEFAULT_DENSITIES = [0.02, 0.1, 0.25, 0.5, 1];
const STAGE_LABELS = {
  byDepth: 'по глубине',
  byDensity: 'по плотности',
  byCount: 'по количеству',
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n), min, max);
}

function formatMs(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(2).replace('.', ',')} с`;
  }
  return `${value.toFixed(1).replace('.', ',')} мс`;
}

function formatInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('ru-RU');
}

function formatNum(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

function parseNumberList(text, options = {}) {
  const { integer = false, clamp: range } = options;
  const tokens = String(text === null || text === undefined ? '' : text)
    .split(/[\s,;]+/)
    .filter((token) => token.length > 0);
  const values = [];
  for (const token of tokens) {
    const n = Number(token);
    if (!Number.isFinite(n)) continue;
    let value = integer ? Math.trunc(n) : n;
    if (range) value = clamp(value, range[0], range[1]);
    values.push(value);
  }
  return values;
}

function algorithmLabel(id) {
  const found = SEGMENT_ALGORITHMS.find((item) => item.id === id);
  return found ? found.label : id;
}

function sampleQueriesFor(count) {
  if (count <= 100000) return 120;
  if (count <= 250000) return 80;
  return 60;
}

/**
 * Инициализирует интерфейс бенчмарка lab #5.
 *
 * @param {Document|Element} [root]
 * @returns {{start:Function}|undefined}
 */
export function initBenchmarkView(root = document) {
  if (!root || typeof root.querySelector !== 'function') return undefined;

  const el = (selector) => root.querySelector(selector);

  const countEl = el('#bench-count');
  const depthsEl = el('#bench-depths');
  const densitiesEl = el('#bench-densities');
  const seedEl = el('#bench-seed');
  const algorithmEl = el('#bench-algorithm');
  const repeatsEl = el('#bench-repeats');
  const maxItemsEl = el('#bench-maxitems');
  const startEl = el('#bench-start');
  const cancelEl = el('#bench-cancel');
  const downloadEl = el('#bench-download');
  const progressEl = el('#bench-progress');
  const statusEl = el('#bench-status');
  const summaryEl = el('#bench-summary');
  const depthBody = el('#bench-depth-body');
  const densityBody = el('#bench-density-body');
  const countBody = el('#bench-count-body');
  const chartDepth = el('#chart-depth');
  const chartDensity = el('#chart-density');
  const chartCount = el('#chart-count');

  let worker = null;
  let lastResult = null;
  let runId = 0;
  let running = false;

  if (algorithmEl && 'innerHTML' in algorithmEl) {
    algorithmEl.innerHTML = SEGMENT_ALGORITHMS
      .map((item) => `<option value="${item.id}">${item.label}</option>`)
      .join('');
    algorithmEl.value = 'sutherland-cohen';
    if (!algorithmEl.value) {
      algorithmEl.value = SEGMENT_ALGORITHMS[0] ? SEGMENT_ALGORITHMS[0].id : '';
    }
  }

  function setStatus(text, tone = 'info') {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = `bench-status bench-${tone}`;
  }

  function setBusy(busy) {
    running = Boolean(busy);
    if (startEl) startEl.disabled = running;
    if (cancelEl) cancelEl.disabled = !running;
    if (downloadEl) downloadEl.disabled = running || !lastResult;
  }

  function setProgress(percent) {
    if (!progressEl) return;
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    progressEl.value = value;
  }

  function cleanupWorker() {
    if (worker) {
      try {
        worker.terminate();
      } catch (_error) {
        /* noop */
      }
      worker = null;
    }
  }

  function readConfig() {
    const count = Number(countEl ? countEl.value : NaN);
    let depths = parseNumberList(depthsEl ? depthsEl.value : '', { integer: true });
    if (depths.length === 0) depths = DEFAULT_DEPTHS.slice();
    let densities = parseNumberList(densitiesEl ? densitiesEl.value : '', { clamp: [0, 1] });
    if (densities.length === 0) densities = DEFAULT_DENSITIES.slice();

    let seed = Number(seedEl ? seedEl.value : NaN);
    if (!Number.isFinite(seed)) seed = DEFAULT_SEED;

    const algorithm = algorithmEl && algorithmEl.value
      ? algorithmEl.value
      : 'sutherland-cohen';
    const repeats = clampInt(repeatsEl ? repeatsEl.value : 3, 1, 7, 3);
    const maxItems = clampInt(maxItemsEl ? maxItemsEl.value : 16, 1, 128, 16);

    return {
      valid: Number.isFinite(count) && count > 0 && depths.length > 0 && densities.length > 0,
      config: {
        count,
        depths,
        densities,
        seed,
        algorithm,
        repeats,
        maxItems,
        sampleQueries: sampleQueriesFor(count),
        seriesDepth: 10,
        seriesDensity: 0.25,
      },
    };
  }

  function renderSummary(result) {
    if (!summaryEl || !result) return;
    const meta = result.meta || {};
    const totals = result.totals || {};
    const cards = [
      ['Отрезков', formatInt(meta.count)],
      ['Алгоритм', algorithmLabel(meta.algorithm)],
      ['Повторов', formatInt(meta.repeats)],
      ['Запросов на прогон', formatInt(meta.sampleQueries)],
      ['Построение', formatMs(totals.buildMs)],
      ['Поиск', formatMs(totals.queryMs)],
      ['Отсечение', formatMs(totals.clipMs)],
      ['Кандидатов', formatInt(totals.candidates)],
      ['Видимых', formatInt(totals.visible)],
      ['Запросов всего', formatInt(totals.queries)],
    ];
    summaryEl.innerHTML = `<div class="bench-stat-grid">${cards
      .map(
        ([label, value]) => `<div class="bench-stat-card"><span class="bench-stat-label">${label}</span><span class="bench-stat-value">${value}</span></div>`,
      )
      .join('')}</div>`;
  }

  function renderTables(result) {
    const series = result && result.series ? result.series : {};
    const byDepth = Array.isArray(series.byDepth) ? series.byDepth : [];
    const byDensity = Array.isArray(series.byDensity) ? series.byDensity : [];
    const byCount = Array.isArray(series.byCount) ? series.byCount : [];

    if (depthBody) {
      depthBody.innerHTML = byDepth
        .map(
          (r) => `<tr><td>${formatInt(r.depth)}</td><td>${formatInt(r.nodes)}</td><td>${formatMs(r.buildMs)}</td><td>${formatMs(r.queryMs)}</td><td>${formatMs(r.clipMs)}</td><td>${formatInt(r.candidates)}</td><td>${formatInt(r.visitedNodes)}</td></tr>`,
        )
        .join('');
    }
    if (densityBody) {
      densityBody.innerHTML = byDensity
        .map(
          (r) => `<tr><td>${formatNum(r.density, 3)}</td><td>${formatMs(r.queryMs)}</td><td>${formatMs(r.clipMs)}</td><td>${formatInt(r.candidates)}</td></tr>`,
        )
        .join('');
    }
    if (countBody) {
      countBody.innerHTML = byCount
        .map(
          (r) => `<tr><td>${formatInt(r.count)}</td><td>${formatInt(r.nodes)}</td><td>${formatMs(r.buildMs)}</td><td>${formatMs(r.queryMs)}</td><td>${formatMs(r.clipMs)}</td><td>${formatInt(r.candidates)}</td></tr>`,
        )
        .join('');
    }
  }

  function renderCharts(result) {
    const series = result && result.series ? result.series : {};
    const byDepth = Array.isArray(series.byDepth) ? series.byDepth : [];
    const byDensity = Array.isArray(series.byDensity) ? series.byDensity : [];
    const byCount = Array.isArray(series.byCount) ? series.byCount : [];

    injectSvg(chartDepth, lineChart({
      title: 'Время от глубины квадродерева',
      xLabel: 'Глубина дерева',
      yLabel: 'мс',
      series: [
        { label: 'Поиск (query)', points: byDepth.map((r) => ({ x: r.depth, y: r.queryMs })) },
        { label: 'Отсечение', points: byDepth.map((r) => ({ x: r.depth, y: r.clipMs })) },
      ],
    }));

    injectSvg(chartDensity, lineChart({
      title: 'Время от плотности',
      xLabel: 'Плотность запроса (доля площади)',
      yLabel: 'мс',
      series: [
        { label: 'Поиск (query)', points: byDensity.map((r) => ({ x: r.density, y: r.queryMs })) },
        { label: 'Отсечение', points: byDensity.map((r) => ({ x: r.density, y: r.clipMs })) },
      ],
    }));

    injectSvg(chartCount, lineChart({
      title: 'Время от количества отрезков',
      xLabel: 'Число отрезков',
      yLabel: 'мс',
      series: [
        { label: 'Поиск (query)', points: byCount.map((r) => ({ x: r.count, y: r.queryMs })) },
        { label: 'Отсечение', points: byCount.map((r) => ({ x: r.count, y: r.clipMs })) },
      ],
    }));
  }

  function finish(result) {
    cleanupWorker();
    setBusy(false);
    setProgress(100);
    lastResult = result;
    if (downloadEl) downloadEl.disabled = false;

    const totals = result && result.totals ? result.totals : {};
    const meta = result && result.meta ? result.meta : {};
    setStatus(
      `Готово: ${formatInt(meta.count || totals.segments)} отрезков, ${formatInt(totals.queries)} запросов.`,
      'ok',
    );
    renderSummary(result);
    renderTables(result);
    renderCharts(result);
  }

  function fail(message) {
    cleanupWorker();
    setBusy(false);
    if (downloadEl) downloadEl.disabled = !lastResult;
    setStatus(`Ошибка: ${message || 'не удалось выполнить замер'}`, 'error');
  }

  function onProgress(progress) {
    if (!progress) return;
    const total = Number(progress.total) || 1;
    const index = Number(progress.index) || 0;
    setProgress((index / total) * 100);
    const stage = STAGE_LABELS[progress.stage] || progress.stage || 'замер';
    setStatus(`Замер: ${stage} ${index + 1}/${total}`, 'info');
  }

  function runInWorker(config) {
    const id = ++runId;
    try {
      worker = new Worker(new URL('./benchmarkWorker.js', import.meta.url), {
        type: 'module',
      });
    } catch (error) {
      worker = null;
      runFallback(config);
      return;
    }

    worker.onmessage = (event) => {
      const data = event && event.data ? event.data : {};
      if (data.id !== undefined && data.id !== id) return;
      if (data.type === 'progress') {
        onProgress(data.progress);
      } else if (data.type === 'result') {
        finish(data.result);
      } else if (data.type === 'error') {
        fail(data.message);
      }
    };
    worker.onerror = (event) => {
      fail(event && event.message ? event.message : 'сбой Worker');
    };
    worker.postMessage({ type: 'run', config, id });
  }

  function runFallback(config) {
    setTimeout(() => {
      try {
        const result = runSpatialBenchmark(config, onProgress);
        finish(result);
      } catch (error) {
        fail(error && error.message ? error.message : String(error));
      }
    }, 0);
  }

  function start() {
    if (running) return;
    const { valid, config } = readConfig();
    if (!valid) {
      setStatus('Проверьте параметры: количество и списки не должны быть пустыми.', 'error');
      return;
    }

    cleanupWorker();
    lastResult = null;
    setBusy(true);
    if (downloadEl) downloadEl.disabled = true;
    setProgress(0);
    setStatus('Построение индекса и замер…', 'info');

    if (typeof Worker !== 'undefined') {
      runInWorker(config);
    } else {
      runFallback(config);
    }
  }

  function cancel() {
    if (!running) return;
    cleanupWorker();
    setBusy(false);
    setStatus('Отменено', 'warning');
  }

  function download() {
    if (!lastResult) return;
    try {
      const blob = new Blob([JSON.stringify(lastResult, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `lab5-benchmark-${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (_error) {
      setStatus('Не удалось сохранить результат.', 'error');
    }
  }

  if (startEl) startEl.addEventListener('click', start);
  if (cancelEl) cancelEl.addEventListener('click', cancel);
  if (downloadEl) downloadEl.addEventListener('click', download);

  if (cancelEl) cancelEl.disabled = true;
  if (downloadEl) downloadEl.disabled = true;
  if (progressEl) progressEl.value = 0;
  setStatus('Готов к запуску. Набор по умолчанию — 500 000 отрезков.', 'info');

  return { start, cancel, download };
}
