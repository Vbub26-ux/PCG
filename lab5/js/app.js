/**
 * Точка сборки приложения лабораторной работы №5.
 *
 * Связывает ClipModel с SceneView (canvas) и PanelView (панель управления),
 * коалесцирует пересборку кадра через requestAnimationFrame и подключает
 * интерфейс бенчмарка. Без сторонних зависимостей, только ES-модули.
 */

import { ClipModel, SAMPLE_TEXT, POLYGON_SAMPLE_TEXT } from './model/clipModel.js';
import { SceneView } from './view/sceneView.js';
import { PanelView } from './view/panelView.js';
import { initBenchmarkView } from './view/benchmarkView.js';

/** Текст для пустого показателя координат курсора. */
const EMPTY_COORD = '—';

/**
 * Форматирует координату: не более 3 знаков после запятой, запятая как
 * десятичный разделитель, хвостовые нули отброшены.
 * @param {number} value
 * @returns {string}
 */
function fmtCoord(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return EMPTY_COORD;
  let text = n.toFixed(3);
  if (text.indexOf('.') >= 0) text = text.replace(/0+$/, '').replace(/\.$/, '');
  if (text === '-0') text = '0';
  return text.replace('.', ',');
}

/**
 * Извлекает человекочитаемое сообщение из ошибки.
 * @param {unknown} error
 * @returns {string}
 */
function messageOf(error) {
  if (error && typeof error === 'object' && 'message' in error) {
    return String(error.message);
  }
  return String(error);
}

function start() {
  const canvas = document.getElementById('scene-canvas');
  if (!canvas) return;

  const model = new ClipModel();

  let rafId = 0;
  let scheduled = false;

  const scene = new SceneView(canvas, {
    onRectChange(rect) {
      try {
        model.setRect(rect);
      } catch (error) {
        console.error(error);
      }
      scheduleRebuild();
    },
    onCursor(point) {
      const readout = document.getElementById('cursor-coords');
      if (!readout) return;
      if (!point) {
        readout.textContent = EMPTY_COORD;
        return;
      }
      let text = `x = ${fmtCoord(point.x)}, y = ${fmtCoord(point.y)}`;
      if (point.insideRect) text += ' · в окне';
      readout.textContent = text;
    },
  });

  const panel = new PanelView(document, {
    onModeChange(mode) {
      try {
        model.setMode(mode);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onSegmentAlgorithm(id) {
      try {
        model.setSegmentAlgorithm(id);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onPolygonAlgorithm(id) {
      try {
        model.setPolygonAlgorithm(id);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onRectChange(rect) {
      try {
        model.setRect(rect);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onFitView() {
      try {
        scene.resize();
        rebuildNow();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onLoadSegments(text) {
      try {
        const r = model.loadSegmentsFromText(text);
        if (!r.ok) {
          panel.setStatus('Ошибка разбора: ' + r.error, 'error');
          return;
        }
        rebuildNow();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onLoadSample() {
      try {
        panel.setSegmentsText(SAMPLE_TEXT);
        const r = model.loadSegmentsFromText(SAMPLE_TEXT);
        if (!r.ok) {
          panel.setStatus('Ошибка примера: ' + r.error, 'error');
          return;
        }
        rebuildNow();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onGenerate(cfg) {
      try {
        const config = cfg || {};
        const count = Math.max(1, Math.round(Number(config.count) || 2000));
        const seed = Number.isFinite(Number(config.seed)) ? Number(config.seed) : undefined;
        const clustered = !!config.clustered;
        const clusters = Math.max(1, Math.round(Number(config.clusters) || 10));

        panel.setStatus(`Генерация ${count} отрезков…`, 'ok');

        setTimeout(() => {
          try {
            model.generateSegments(count, { seed, clustered, clusters });
            rebuildNow();
          } catch (error) {
            console.error(error);
            panel.setStatus('Ошибка: ' + messageOf(error), 'error');
          }
        }, 0);
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onBigData(count) {
      const n = Math.max(1, Math.round(Number(count) || 500000));
      panel.setBusy(true);
      panel.setStatus(
        `Генерация ${n.toLocaleString('ru-RU')} отрезков и построение индекса…`,
        'ok',
      );
      setTimeout(() => {
        try {
          model.generateBigData(n);
          rebuildNow();
        } catch (error) {
          console.error(error);
          panel.setStatus('Ошибка: ' + messageOf(error), 'error');
        } finally {
          panel.setBusy(false);
        }
      }, 0);
    },

    onPolygonPreset(id) {
      try {
        model.setPolygonPreset(id);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onLoadPolygonText(text) {
      try {
        const r = model.loadPolygonsFromText(text);
        if (!r.ok) {
          panel.setStatus('Ошибка контуров: ' + r.error, 'error');
          return;
        }
        rebuildNow();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onLoadPolygonSample() {
      try {
        panel.setPolygonText(POLYGON_SAMPLE_TEXT);
        const r = model.loadPolygonsFromText(POLYGON_SAMPLE_TEXT);
        if (!r.ok) {
          panel.setStatus('Ошибка примера контуров: ' + r.error, 'error');
          return;
        }
        rebuildNow();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onOptionsChange(partial) {
      try {
        model.setOptions(partial);
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onQuadtreeDepthChange(depth) {
      try {
        model.setOptions({ quadtreeDepth: depth });
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onRebuildIndex() {
      try {
        if (typeof model.rebuildIndex === 'function') {
          model.rebuildIndex();
        } else {
          model.setOptions({
            quadtreeDepth: model.options ? model.options.quadtreeDepth : 10,
          });
        }
        scheduleRebuild();
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },

    onRunCases() {
      try {
        const rows = model.runDegenerateCases();
        panel.renderCases(rows);
        const pass = rows.filter((r) => r.pass).length;
        panel.setStatus(
          `Вырожденные случаи: ${pass}/${rows.length} пройдено.`,
          pass === rows.length ? 'ok' : 'warn',
        );
      } catch (error) {
        console.error(error);
        panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      }
    },
  });

  /**
   * Планирует пересборку кадра в следующем анимационном кадре.
   * Повторные вызовы до срабатывания коалесцируются.
   */
  function scheduleRebuild() {
    if (scheduled) return;
    scheduled = true;
    const run = () => {
      scheduled = false;
      rafId = 0;
      rebuildNow();
    };
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(run);
    } else {
      rafId = setTimeout(run, 16);
    }
  }

  /**
   * Строит паспорт кадра и отрисовывает сцену и панель.
   * @returns {object|null} payload или null при ошибке
   */
  function rebuildNow() {
    try {
      const payload = model.build();
      scene.render(payload);
      panel.render(payload);
      return payload;
    } catch (error) {
      console.error(error);
      panel.setStatus('Ошибка: ' + messageOf(error), 'error');
      return null;
    }
  }

  panel.init();
  panel.setSegmentsText(SAMPLE_TEXT);
  panel.setPolygonText(POLYGON_SAMPLE_TEXT);
  rebuildNow();

  try {
    initBenchmarkView(document);
  } catch (error) {
    console.error('Не удалось инициализировать бенчмарк:', error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start);
} else {
  start();
}
