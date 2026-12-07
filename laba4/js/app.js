import { RasterModel } from './model/rasterModel.js';
import { RasterView } from './view/rasterView.js';
import { GridPainter } from './view/gridPainter.js';
import { initBenchmarkView } from './view/benchmarkView.js';

const BUILD_DELAYS = Object.freeze({
  param: 180,
  zoom: 80,
  primitive: 0,
  algorithm: 0,
  grid: 0,
  toggle: 0,
  preset: 0,
  reset: 0,
});

function formatTime(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value >= 1000) return `${(value / 1000).toFixed(2).replace('.', ',')} с`;
  if (value >= 1) return `${value.toFixed(2).replace('.', ',')} мс`;
  if (value < 0.001) return '< 0,001 мс';
  return `${value.toFixed(3).replace('.', ',')} мс`;
}

function messageOf(error) {
  if (typeof error === 'string' && error) return error;
  if (error && error.message) return error.message;
  return 'неизвестная ошибка';
}

function startApplication() {
  const model = new RasterModel();
  const view = new RasterView(document);
  const painter = new GridPainter(view.el.canvas);

  let rebuildTimer = null;
  let lastPayload = null;
  let hoverFrame = 0;
  let pendingPointer = null;

  function rebuildNow() {
    if (rebuildTimer) {
      clearTimeout(rebuildTimer);
      rebuildTimer = null;
    }
    const payload = model.build();
    lastPayload = payload;
    view.render(payload);
    painter.render(payload, view.getCanvasOptions(payload));

    if (payload.ok) {
      view.setStatus(
        `${payload.primitive.label} · ${payload.algorithm.label}: ${payload.stats.filled.toLocaleString('ru-RU')} уникальных пикселей, `
          + `${payload.stats.plots.toLocaleString('ru-RU')} вызовов setPixel, `
          + `${payload.stats.totalSteps.toLocaleString('ru-RU')} шагов, ${formatTime(payload.stats.elapsedMs)}.`,
        'ok',
      );
    } else {
      view.setStatus(`Не удалось построить растр: ${payload.error}`, 'error');
    }
    return payload;
  }

  function scheduleRebuild(reason) {
    if (rebuildTimer) clearTimeout(rebuildTimer);
    const delay = Object.prototype.hasOwnProperty.call(BUILD_DELAYS, reason)
      ? BUILD_DELAYS[reason]
      : 180;
    rebuildTimer = setTimeout(() => {
      rebuildTimer = null;
      rebuildNow();
    }, delay);
  }

  function flushRebuild() {
    return rebuildNow();
  }

  function handlePointerMove(event) {
    pendingPointer = { x: event.clientX, y: event.clientY };
    if (hoverFrame) return;
    const requestFrame = typeof window.requestAnimationFrame === 'function'
      ? window.requestAnimationFrame.bind(window)
      : (callback) => window.setTimeout(callback, 16);
    hoverFrame = requestFrame(() => {
      hoverFrame = 0;
      if (!pendingPointer) return;
      const point = painter.clientToWorld(pendingPointer.x, pendingPointer.y);
      pendingPointer = null;
      painter.setHover(point);
      view.setHover(point);
    });
  }

  function handlePointerLeave() {
    pendingPointer = null;
    if (hoverFrame) {
      const cancelFrame = typeof window.cancelAnimationFrame === 'function'
        ? window.cancelAnimationFrame.bind(window)
        : window.clearTimeout.bind(window);
      cancelFrame(hoverFrame);
      hoverFrame = 0;
    }
    painter.setHover({ inside: false });
    view.setHover({ inside: false });
  }

  function handleCanvasClick(event) {
    const point = painter.clientToWorld(event.clientX, event.clientY);
    if (!point.inside) return;
    const state = model.getState();
    if (state.primitive === 'line') {
      if (event.shiftKey) {
        model.setParams({ x0: point.worldX, y0: point.worldY });
      } else {
        model.setParams({ x1: point.worldX, y1: point.worldY });
      }
    } else {
      model.setParams({ cx: point.worldX, cy: point.worldY });
    }
    flushRebuild();
    if (lastPayload && lastPayload.ok) {
      const action = state.primitive === 'line'
        ? (event.shiftKey ? 'Начало отрезка' : 'Конец отрезка')
        : 'Центр фигуры';
      view.setStatus(`${action}: (${point.worldX}; ${point.worldY}). ${lastPayload.algorithm.label}: ${lastPayload.stats.filled} пикселей, ${lastPayload.stats.totalSteps} шагов.`, 'ok');
    }
  }

  function downloadPng() {
    const canvas = view.el.canvas;
    if (!lastPayload) {
      view.setStatus('Сначала постройте растр, затем скачивайте PNG.', 'error');
      return;
    }
    if (typeof canvas.toBlob !== 'function') {
      const text = 'Браузер не поддерживает canvas.toBlob(), поэтому PNG нельзя сохранить. Используйте современный браузер.';
      view.setStatus(text, 'error');
      if (typeof window.alert === 'function') window.alert(text);
      return;
    }
    const name = `laba4-${lastPayload.primitive.id}-${lastPayload.algorithm.id}-${lastPayload.width}x${lastPayload.height}.png`;
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          const text = 'Не удалось сформировать PNG: canvas.toBlob() вернул пустой результат.';
          view.setStatus(text, 'error');
          if (typeof window.alert === 'function') window.alert(text);
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.rel = 'noopener';
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        view.setStatus(`PNG сохранён: ${name}.`, 'ok');
      }, 'image/png');
    } catch (error) {
      const text = `Не удалось сохранить PNG: ${messageOf(error)}`;
      view.setStatus(text, 'error');
      if (typeof window.alert === 'function') window.alert(text);
    }
  }

  view.bind({
    onPrimitive: (id) => model.setPrimitive(id),
    onAlgorithm: (id) => model.setAlgorithm(id),
    onParam: (name, value) => model.setParam(name, value),
    onGridSize: (id) => model.setGridSize(id),
    onZoom: (value) => model.setZoom(value),
    onToggle: (name, value) => model.setToggle(name, value),
    onPreset: (id) => model.applyPreset(id),
    onBuild: () => flushRebuild(),
    onReset: () => model.reset(),
    onExample: () => model.cyclePreset(),
    onDownload: () => downloadPng(),
  });

  model.subscribe((state, reason) => {
    scheduleRebuild(reason);
  });

  view.el.canvas.addEventListener('pointermove', handlePointerMove);
  view.el.canvas.addEventListener('pointerleave', handlePointerLeave);
  view.el.canvas.addEventListener('click', handleCanvasClick);

  view.setHover({ inside: false });
  flushRebuild();

  const benchmarkRoot = document.getElementById('benchmark-root');
  if (benchmarkRoot) {
    try {
      const result = initBenchmarkView(document.getElementById('benchmark-root'), { archiveUrl: 'docs/analysis/results.json' });
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          console.error('Не удалось инициализировать бенчмарк:', error);
        });
      }
    } catch (error) {
      console.error('Не удалось инициализировать бенчмарк:', error);
    }
  }
}

function boot() {
  try {
    startApplication();
  } catch (error) {
    console.error(error);
    const status = document.getElementById('status-line');
    if (status) {
      status.className = 'status-line status-line--error';
      status.textContent = `Не удалось запустить приложение: ${messageOf(error)}. Откройте страницу через локальный HTTP-сервер.`;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
