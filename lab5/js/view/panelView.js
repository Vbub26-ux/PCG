/**
 * Панель управления и статистики лабораторной работы №5.
 *
 * Модуль связывает элементы index.html (toolbar, контролы, таблицы) с
 * обработчиками приложения и отрисовывает паспорт кадра ClipModel.build() в
 * DOM. Все обращения к элементам защищены: отсутствие узла не роняет панель.
 */

import { SEGMENT_ALGORITHMS } from '../core/segmentClip.js';
import { POLYGON_ALGORITHMS } from '../core/polygonClip.js';
import { POLYGON_PRESET_IDS, POLYGON_PRESET_LABELS } from '../model/clipModel.js';
import { formatOpStats } from '../core/stats.js';

const KIND_LABELS = {
  structural: 'структурный',
  parametric: 'параметрический',
  midpoint: 'средней точки',
  general: 'общий (невыпуклый)',
  'convex-window': 'выпуклое окно',
};

/** Форматирование миллисекунд: 0,42 мс / 12,3 мс / 1,20 с. */
function formatMs(ms) {
  const v = Number(ms);
  if (!Number.isFinite(v)) return '—';
  if (v >= 1000) return `${(v / 1000).toFixed(2).replace('.', ',')} с`;
  if (v < 10) return `${v.toFixed(2).replace('.', ',')} мс`;
  return `${v.toFixed(1).replace('.', ',')} мс`;
}

function formatInt(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '0';
  return Math.round(v).toLocaleString('ru-RU');
}

function formatArea(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '0,00';
  return v.toFixed(2).replace('.', ',');
}

function formatDim(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 1e6) / 1e6);
}

function opsTotal(stats) {
  if (!stats) return 0;
  return (stats.adds || 0) + (stats.subs || 0) + (stats.muls || 0)
    + (stats.divs || 0) + (stats.cmps || 0);
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class PanelView {
  /**
   * @param {Document|Element} [root]
   * @param {object} [handlers]
   */
  constructor(root = document, handlers = {}) {
    this.root = root || document;
    this.handlers = handlers && typeof handlers === 'object' ? handlers : {};
    this.doc = this.root && this.root.nodeType === 9 ? this.root : (this.root.ownerDocument || document);
    this._wired = false;
  }

  /* ------------------------------ утилиты --------------------------- */

  $(selector) {
    try { return this.root.querySelector ? this.root.querySelector(selector) : null; } catch (err) { return null; }
  }

  _call(name, ...args) {
    const fn = this.handlers[name];
    if (typeof fn === 'function') fn(...args);
  }

  _el(tag, className, text) {
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  _setHidden(el, hidden) {
    if (!el) return;
    if ('hidden' in el) el.hidden = hidden;
    if (el.classList) el.classList.toggle('hidden', hidden);
  }

  _setActive(el, active) {
    if (!el) return;
    if (el.classList) el.classList.toggle('is-active', active);
    el.setAttribute('aria-selected', active ? 'true' : 'false');
  }

  /* ------------------------------ init ------------------------------ */

  init() {
    if (this._wired) return;
    this._wired = true;

    this._populateSelect('#segment-algorithm-select', SEGMENT_ALGORITHMS, (a) => a.label);
    this._populateSelect('#polygon-algorithm-select', POLYGON_ALGORITHMS, (a) => a.label);
    this._populatePreset();

    // Переключение режимов.
    const btnSeg = this.$('#mode-segments');
    const btnPoly = this.$('#mode-polygons');
    const bindMode = (el) => {
      if (!el) return;
      el.addEventListener('click', () => {
        const mode = el.getAttribute('data-mode') || el.dataset.mode || 'segments';
        this._setActive(btnSeg, mode === 'segments');
        this._setActive(btnPoly, mode === 'polygons');
        this._call('onModeChange', mode);
      });
    };
    bindMode(btnSeg);
    bindMode(btnPoly);

    const segSelect = this.$('#segment-algorithm-select');
    if (segSelect) segSelect.addEventListener('change', () => this._call('onSegmentAlgorithm', segSelect.value));
    const polySelect = this.$('#polygon-algorithm-select');
    if (polySelect) polySelect.addEventListener('change', () => this._call('onPolygonAlgorithm', polySelect.value));

    this._on('#apply-rect', 'click', () => {
      const rect = this._readRect();
      if (rect) this._call('onRectChange', rect);
    });
    this._on('#fit-view', 'click', () => this._call('onFitView'));

    this._on('#load-data', 'click', () => {
      const ta = this.$('#input-data');
      this._call('onLoadSegments', ta ? ta.value : '');
    });
    this._on('#load-sample', 'click', () => this._call('onLoadSample'));

    this._on('#generate-button', 'click', () => {
      const count = this._intValue('#gen-count', 2000);
      const seed = this._intValue('#gen-seed', 1280262965);
      const clusteredEl = this.$('#gen-clustered');
      const clusters = this._intValue('#gen-cluster-count', 10);
      this._call('onGenerate', {
        count,
        seed,
        clustered: !!(clusteredEl && clusteredEl.checked),
        clusters,
      });
    });

    this._on('#bigdata-button', 'click', () => {
      const sel = this.$('#bigdata-count');
      this._call('onBigData', sel ? Number(sel.value) : 1000000);
    });

    this._on('#apply-polygon-preset', 'click', () => {
      const sel = this.$('#polygon-preset');
      if (sel) this._call('onPolygonPreset', sel.value);
    });
    this._on('#load-polygon-data', 'click', () => {
      const ta = this.$('#polygon-data');
      this._call('onLoadPolygonText', ta ? ta.value : '');
    });
    this._on('#load-polygon-sample', 'click', () => this._call('onLoadPolygonSample'));

    // Чекбоксы опций.
    const optionMap = {
      '#opt-prefilter': 'prefilter',
      '#opt-quadtree': 'useQuadtree',
      '#opt-show-quadtree': 'showQuadtree',
      '#opt-show-source': 'showSource',
      '#opt-show-grid': 'showGrid',
    };
    for (const selector of Object.keys(optionMap)) {
      const el = this.$(selector);
      if (!el) continue;
      el.addEventListener('change', () => {
        const partial = {};
        partial[optionMap[selector]] = !!el.checked;
        this._call('onOptionsChange', partial);
      });
    }

    this._on('#quadtree-depth', 'change', (el) => {
      this._call('onQuadtreeDepthChange', Number(el.value));
    });
    this._on('#rebuild-index', 'click', () => this._call('onRebuildIndex'));
    this._on('#run-cases', 'click', () => this._call('onRunCases'));
  }

  _on(selector, event, handler) {
    const el = this.$(selector);
    if (!el) return;
    el.addEventListener(event, () => handler(el));
  }

  _intValue(selector, fallback) {
    const el = this.$(selector);
    if (!el) return fallback;
    const v = Math.round(Number(el.value));
    return Number.isFinite(v) ? v : fallback;
  }

  _populateSelect(selector, items, labelFn) {
    const select = this.$(selector);
    if (!select) return;
    select.textContent = '';
    for (const item of items) {
      const opt = this._el('option', null, labelFn(item));
      opt.value = item.id;
      select.appendChild(opt);
    }
  }

  _populatePreset() {
    const select = this.$('#polygon-preset');
    if (!select) return;
    select.textContent = '';
    for (const id of POLYGON_PRESET_IDS) {
      const opt = this._el('option', null, POLYGON_PRESET_LABELS[id] || id);
      opt.value = id;
      select.appendChild(opt);
    }
  }

  _readRect() {
    const keys = ['minX', 'minY', 'maxX', 'maxY'];
    const ids = { minX: '#win-minx', minY: '#win-miny', maxX: '#win-maxx', maxY: '#win-maxy' };
    const rect = {};
    for (const key of keys) {
      let el = this.$(`[data-rect="${key}"]`);
      if (!el) el = this.$(ids[key]);
      if (!el) return null;
      const v = Number(el.value);
      if (!Number.isFinite(v)) return null;
      rect[key] = v;
    }
    return rect;
  }

  /* ------------------------------ render ---------------------------- */

  render(payload) {
    if (!payload) return;
    const mode = payload.mode === 'polygons' ? 'polygons' : 'segments';
    const options = payload.options || {};
    const algorithm = payload.algorithm || {};

    // Видимость секций режима.
    this._setHidden(this.$('#segments-controls'), mode !== 'segments');
    this._setHidden(this.$('#polygons-controls'), mode !== 'polygons');
    this._setHidden(this.$('#segments-data-section'), mode !== 'segments');
    this._setHidden(this.$('#polygons-data-section'), mode !== 'polygons');
    this._setActive(this.$('#mode-segments'), mode === 'segments');
    this._setActive(this.$('#mode-polygons'), mode === 'polygons');

    // Подсказка алгоритма.
    const hint = this.$('#algorithm-hint');
    if (hint) {
      let text = `${algorithm.label || ''} — ${algorithm.description || ''}`.trim();
      if (algorithm.complexity) text += ` (${algorithm.complexity})`;
      hint.textContent = text;
    }

    this._syncWindowInputs(payload.rect || {});
    this._syncOptions(options);

    this._renderBadge(payload);
    this._renderStats(payload);
    this._renderCompare(payload);
    this._renderQuadtree(payload);
    this._renderWarnings(payload);
    this._renderLegend(payload);
    this._renderStatus(payload);
  }

  _syncWindowInputs(rect) {
    const ids = { minX: '#win-minx', minY: '#win-miny', maxX: '#win-maxx', maxY: '#win-maxy' };
    for (const key of Object.keys(ids)) {
      const el = this.$(ids[key]);
      if (!el) continue;
      if (this.doc.activeElement === el) continue;
      if (rect[key] !== undefined) el.value = formatDim(rect[key]);
    }
  }

  _syncOptions(options) {
    const map = {
      '#opt-prefilter': 'prefilter',
      '#opt-quadtree': 'useQuadtree',
      '#opt-show-quadtree': 'showQuadtree',
      '#opt-show-source': 'showSource',
      '#opt-show-grid': 'showGrid',
    };
    for (const selector of Object.keys(map)) {
      const el = this.$(selector);
      if (!el) continue;
      el.checked = !!options[map[selector]];
    }
    const depth = this.$('#quadtree-depth');
    if (depth && this.doc.activeElement !== depth && options.quadtreeDepth !== undefined) {
      depth.value = String(options.quadtreeDepth);
    }
  }

  _renderBadge(payload) {
    const badge = this.$('#dataset-badge');
    if (!badge) return;
    if (payload.mode === 'polygons') {
      const count = payload.polygons && Array.isArray(payload.polygons.input)
        ? payload.polygons.input.length : 0;
      badge.textContent = `Многоугольники · ${count} конт.`;
      return;
    }
    const seg = payload.segments || {};
    const total = Number(seg.total) || 0;
    let text = `${formatInt(total)} отрезков`;
    if (seg.bigData) text += ' · BIG DATA';
    badge.textContent = text;
  }

  _stat(container, label, value) {
    if (!container) return;
    const card = this._el('div', 'stat');
    card.appendChild(this._el('span', 'stat-label', label));
    card.appendChild(this._el('span', 'stat-value', value));
    container.appendChild(card);
  }

  _kindLabel(kind) {
    return KIND_LABELS[kind] || kind || '';
  }

  _renderStats(payload) {
    const grid = this.$('#stats-grid');
    if (!grid) return;
    grid.textContent = '';
    const algorithm = payload.algorithm || {};
    const timing = payload.timing || {};
    const options = payload.options || {};

    if (payload.mode === 'polygons') {
      const polygons = payload.polygons || {};
      const input = Array.isArray(polygons.input) ? polygons.input : [];
      const output = Array.isArray(polygons.output) ? polygons.output : [];
      const notes = Array.isArray(polygons.notes) ? polygons.notes : [];

      this._stat(grid, 'Алгоритм', `${algorithm.label || ''} (${this._kindLabel(algorithm.kind)})`);
      this._stat(grid, 'Входных контуров', formatInt(input.length));
      this._stat(grid, 'Выходных контуров', formatInt(output.length));

      let area = 0;
      let holes = false;
      for (const loop of output) {
        if (loop) {
          area += Number(loop.area) || 0;
          if (loop.isHole) holes = true;
        }
      }
      this._stat(grid, 'Площадь результата', `${formatArea(area)}${holes ? ' · есть дырки' : ''}`);
      this._stat(grid, 'Операций', formatInt(opsTotal(payload.stats)));
      this._stat(grid, 'Время отсечения', formatMs(timing.clipMs));
      this._stat(grid, 'Примечаний алгоритма', formatInt(notes.length));
      return;
    }

    const segments = payload.segments || {};
    const stats = payload.stats || {};
    const visible = Array.isArray(segments.visible) ? segments.visible : [];

    this._stat(grid, 'Алгоритм', `${algorithm.label || ''} (${this._kindLabel(algorithm.kind)})`);
    this._stat(grid, 'Исходных отрезков', formatInt(segments.total));
    this._stat(grid, 'Кандидатов после индекса', formatInt(segments.candidates));
    this._stat(grid, 'Отсечено AABB-префильтром', formatInt(segments.rejectedByPrefilter));
    this._stat(grid, 'Видимых отрезков', formatInt(segments.visibleCount));
    this._stat(grid, 'Видимых фрагментов', formatInt(visible.length));
    this._stat(grid, 'Арифметических операций', formatInt(opsTotal(stats)));
    this._stat(grid, 'Умножений / делений', `${formatInt(stats.muls)} / ${formatInt(stats.divs)}`);
    this._stat(grid, 'Время отсечения', formatMs(timing.clipMs));
    this._stat(grid, 'Полное время кадра', formatMs(timing.totalMs));
  }

  _renderCompare(payload) {
    const body = this.$('#compare-body');
    const note = this.$('#compare-note');
    if (!body) return;
    body.textContent = '';

    const compare = payload.mode === 'segments' && Array.isArray(payload.compare)
      ? payload.compare : [];
    if (payload.mode !== 'segments' || compare.length === 0) {
      const tr = this._el('tr');
      const td = this._el('td', 'empty-row', 'Сравнение доступно в режиме отрезков');
      td.colSpan = 6;
      tr.appendChild(td);
      body.appendChild(tr);
      if (note) note.textContent = '';
      return;
    }

    const activeId = payload.algorithm ? payload.algorithm.id : null;
    for (const item of compare) {
      const tr = this._el('tr');
      if (item.id === activeId && tr.classList) tr.classList.add('is-active');
      tr.appendChild(this._el('td', null, item.label));
      tr.appendChild(this._el('td', null, this._kindLabel(item.kind)));
      tr.appendChild(this._el('td', null, formatInt(item.total)));
      tr.appendChild(this._el('td', null, formatInt(item.stats ? item.stats.muls : 0)));
      tr.appendChild(this._el('td', null, formatInt(item.stats ? item.stats.divs : 0)));
      tr.appendChild(this._el('td', null, formatInt(item.visibleCount)));
      body.appendChild(tr);
    }

    if (note) {
      const first = compare[0];
      const segTotal = payload.segments ? payload.segments.total : 0;
      const sampleSize = first.sampleSize;
      note.textContent = first.sampled
        ? `Оценка на выборке ${formatInt(sampleSize)} из ${formatInt(segTotal)} отрезков (AABB-префильтр отключён для чистоты замера).`
        : `Замер на всех ${formatInt(segTotal)} отрезках (AABB-префильтр отключён для чистоты замера).`;
    }
  }

  _renderQuadtree(payload) {
    const info = this.$('#quadtree-info');
    if (!info) return;
    info.textContent = '';
    const spatial = payload.spatial || {};

    if (!spatial.enabled) {
      info.textContent = 'Квадродерево выключено — используется полный перебор O(N).';
      return;
    }

    const grid = this._el('div', 'quadtree-grid');
    this._stat(grid, 'Узлов', formatInt(spatial.nodes));
    this._stat(grid, 'Листьев', formatInt(spatial.leaves));
    this._stat(grid, 'Макс. глубина', formatInt(spatial.maxDepthReached));
    this._stat(grid, 'Кандидатов', formatInt(spatial.candidates));
    this._stat(grid, 'Посещено узлов', formatInt(spatial.visitedNodes));
    this._stat(grid, 'Проверено элементов', formatInt(spatial.testedItems));
    this._stat(grid, 'Построение', formatMs(spatial.buildMs));
    this._stat(grid, 'Отсечение', formatMs(payload.timing ? payload.timing.clipMs : 0));
    info.appendChild(grid);
  }

  _renderWarnings(payload) {
    const list = this.$('#warning-list');
    if (!list) return;
    list.textContent = '';
    const warnings = Array.isArray(payload.warnings) ? payload.warnings.slice() : [];
    if (payload.polygons && Array.isArray(payload.polygons.notes)) {
      for (const note of payload.polygons.notes) warnings.push(note);
    }
    for (const text of warnings) {
      if (!text) continue;
      const item = this._el('p', 'warning-item');
      item.innerHTML = escapeHtml(text);
      list.appendChild(item);
    }
  }

  _renderLegend(payload) {
    const legend = this.$('#canvas-legend');
    if (!legend) return;
    legend.textContent = '';

    const chip = (color, text) => {
      const span = this._el('span', 'legend-chip');
      span.style.display = 'inline-flex';
      span.style.alignItems = 'center';
      span.style.gap = '6px';
      span.style.marginRight = '12px';
      span.style.font = '12px system-ui, sans-serif';
      span.style.color = '#334155';
      const dot = this._el('i');
      dot.style.display = 'inline-block';
      dot.style.width = '10px';
      dot.style.height = '10px';
      dot.style.borderRadius = '3px';
      dot.style.background = color;
      span.appendChild(dot);
      span.appendChild(this.doc.createTextNode(text));
      legend.appendChild(span);
    };

    if (payload.mode === 'polygons') {
      chip('#94a3b8', 'субъект');
      chip('#2f6bff', 'результат');
      chip('#f59e0b', 'окно');
      return;
    }

    chip('#b9c6e6', 'исходные');
    chip('#2f6bff', 'видимые');
    chip('#f59e0b', 'окно');
    if (payload.options && payload.options.showQuadtree) chip('#7c3aed', 'узлы дерева');
  }

  _renderStatus(payload) {
    const algorithm = payload.algorithm || {};
    const timing = payload.timing || {};

    if (payload.mode === 'polygons') {
      const output = payload.polygons && Array.isArray(payload.polygons.output)
        ? payload.polygons.output : [];
      let area = 0;
      for (const loop of output) area += loop ? (Number(loop.area) || 0) : 0;
      this.setStatus(
        `${algorithm.label || ''}: ${output.length} контур(ов), площадь ${formatArea(area)}, ${formatMs(timing.clipMs)}.`,
        'ok',
      );
      return;
    }

    const segments = payload.segments || {};
    const visibleCount = Number(segments.visibleCount) || 0;
    const total = Number(segments.total) || 0;
    let text = `${algorithm.label || ''}: видно ${formatInt(visibleCount)} из ${formatInt(total)} отрезков, ${formatMs(timing.clipMs)}`;
    if (segments.bigData) text += ' · BIG DATA';
    text += '.';
    this.setStatus(text, visibleCount === 0 ? 'warn' : 'ok');
  }

  /* -------------------------- публичные методы ---------------------- */

  setStatus(text, tone = 'ok') {
    const el = this.$('#status-line');
    if (!el) return;
    el.textContent = String(text == null ? '' : text);
    el.className = `status-line status-${tone}`;
  }

  setBusy(busy) {
    const ids = ['#apply-rect', '#generate-button', '#bigdata-button', '#load-data', '#run-cases', '#rebuild-index'];
    for (const selector of ids) {
      const el = this.$(selector);
      if (el) el.disabled = !!busy;
    }
    if (this.doc && this.doc.body) this.doc.body.style.cursor = busy ? 'progress' : '';
  }

  renderCases(rows) {
    const body = this.$('#cases-body');
    if (!body) return;
    body.textContent = '';
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
      if (!row) continue;
      const tr = this._el('tr');
      if (row.detail) tr.setAttribute('title', String(row.detail));
      tr.appendChild(this._el('td', null, row.name));
      tr.appendChild(this._el('td', null, row.expected));
      tr.appendChild(this._el('td', null, row.actual));
      const passTd = this._el('td', row.pass ? 'ok' : 'fail', row.pass ? '✓' : '✗');
      tr.appendChild(passTd);
      body.appendChild(tr);
    }
  }

  setSegmentsText(text) {
    const ta = this.$('#input-data');
    if (ta) ta.value = String(text == null ? '' : text);
  }

  setPolygonText(text) {
    const ta = this.$('#polygon-data');
    if (ta) ta.value = String(text == null ? '' : text);
  }

  getSegmentsText() {
    const ta = this.$('#input-data');
    return ta ? ta.value : '';
  }

  getPolygonText() {
    const ta = this.$('#polygon-data');
    return ta ? ta.value : '';
  }
}

export default PanelView;
