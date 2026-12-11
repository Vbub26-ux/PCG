import { ALGORITHMS, GRID_SIZES, PRESETS, PRIMITIVES } from '../model/rasterModel.js';

function formatInteger(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return Math.round(number).toLocaleString('ru-RU');
}

function formatTime(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value >= 1000) return `${(value / 1000).toFixed(2).replace('.', ',')} с`;
  if (value >= 1) return `${value.toFixed(2).replace('.', ',')} мс`;
  if (value < 0.001) return '< 0,001 мс';
  return `${value.toFixed(3).replace('.', ',')} мс`;
}

function formatCellValue(value, column) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '—';
    if (column && column.digits !== undefined) {
      return value.toFixed(column.digits).replace('.', ',');
    }
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(3).replace('.', ',');
  }
  return String(value);
}

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export class RasterView {
  /**
   * @param {Document} doc
   */
  constructor(doc) {
    if (!doc) throw new Error('RasterView требует document');
    this.doc = doc;
    this.callbacks = {};
    this.hover = null;
    this.lastPayload = null;
    this.lastPrimitive = null;

    const id = (value) => doc.getElementById(value);
    this.el = {
      algorithmSelect: id('algorithm-select'),
      algorithmHint: id('algorithm-hint'),
      paramsLine: id('params-line'),
      paramsCircle: id('params-circle'),
      paramsEllipse: id('params-ellipse'),
      paramsArc: id('params-arc'),
      paramsParabola: id('params-parabola'),
      paramsHyperbola: id('params-hyperbola'),
      gridSize: id('grid-size'),
      zoomRange: id('zoom-range'),
      zoomReadout: id('zoom-readout'),
      toggleGrid: id('toggle-grid'),
      toggleAxes: id('toggle-axes'),
      toggleLabels: id('toggle-labels'),
      presetSelect: id('preset-select'),
      btnBuild: id('btn-build'),
      btnReset: id('btn-reset'),
      btnExample: id('btn-example'),
      btnDownload: id('btn-download'),
      statusLine: id('status-line'),
      canvas: id('raster-canvas'),
      canvasScroll: id('canvas-scroll'),
      hoverReadout: id('hover-readout'),
      legendSwatch: id('legend-swatch'),
      legendLabel: id('legend-label'),
      statFilled: id('stat-filled'),
      statPlots: id('stat-plots'),
      statSteps: id('stat-steps'),
      statTime: id('stat-time'),
      statPosition: id('stat-position'),
      statComplexity: id('stat-complexity'),
      statGrid: id('stat-grid'),
      traceFormula: id('trace-formula'),
      traceNote: id('trace-note'),
      traceCaption: id('trace-caption'),
      traceTable: id('trace-table'),
      traceTableWrap: id('trace-table-wrap'),
      traceEmpty: id('trace-empty'),
      traceThead: id('trace-thead'),
      traceTbody: id('trace-tbody'),
    };

    if (!this.el.canvas) throw new Error('RasterView не нашёл #raster-canvas');

    this.paramInputs = Array.from(doc.querySelectorAll('[data-param]')).map((input) => ({
      name: input.dataset.param,
      input,
    }));
    this.paramGroups = Array.from(doc.querySelectorAll('[data-param-group]'));
    this.tabs = Array.from(doc.querySelectorAll('#primitive-tabs [data-primitive]'));

    this._buildGridSizeOptions();
    this._buildPresetOptions();
    this._attachEvents();
  }

  bind(callbacks = {}) {
    this.callbacks = { ...this.callbacks, ...callbacks };
    return this;
  }

  _emit(name, ...args) {
    const callback = this.callbacks[name];
    if (typeof callback === 'function') callback(...args);
  }

  _buildGridSizeOptions() {
    const select = this.el.gridSize;
    if (!select) return;
    const fragment = this.doc.createDocumentFragment();
    for (const size of GRID_SIZES) {
      const option = element(this.doc, 'option', null, size.label);
      option.value = size.id;
      fragment.append(option);
    }
    select.replaceChildren(fragment);
  }

  _buildPresetOptions() {
    const select = this.el.presetSelect;
    if (!select) return;
    const fragment = this.doc.createDocumentFragment();
    const custom = element(this.doc, 'option', null, 'Свой набор');
    custom.value = 'custom';
    fragment.append(custom);
    for (const preset of PRESETS) {
      const option = element(this.doc, 'option', null, preset.label);
      option.value = preset.id;
      fragment.append(option);
    }
    select.replaceChildren(fragment);
  }

  _buildAlgorithmOptions(primitiveId) {
    const select = this.el.algorithmSelect;
    if (!select) return;
    const primitive = PRIMITIVES[primitiveId];
    const fragment = this.doc.createDocumentFragment();
    for (const algorithmId of primitive.algorithms) {
      const algorithm = ALGORITHMS[algorithmId];
      const option = element(this.doc, 'option', null, algorithm.label);
      option.value = algorithmId;
      fragment.append(option);
    }
    select.replaceChildren(fragment);
  }

  _attachEvents() {
    for (const tab of this.tabs) {
      tab.addEventListener('click', () => this._emit('onPrimitive', tab.dataset.primitive));
      tab.addEventListener('keydown', (event) => {
        const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
        if (!keys.includes(event.key)) return;
        event.preventDefault();
        const index = this.tabs.indexOf(tab);
        let next = index;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + this.tabs.length) % this.tabs.length;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % this.tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = this.tabs.length - 1;
        const target = this.tabs[next];
        target.focus();
        target.click();
      });
    }
    if (this.el.algorithmSelect) {
      this.el.algorithmSelect.addEventListener('change', () => {
        this._emit('onAlgorithm', this.el.algorithmSelect.value);
      });
    }
    for (const { name, input } of this.paramInputs) {
      const emit = () => this._emit('onParam', name, input.value);
      input.addEventListener('input', emit);
      if (input.tagName === 'SELECT') input.addEventListener('change', emit);
    }
    if (this.el.gridSize) {
      this.el.gridSize.addEventListener('change', () => this._emit('onGridSize', this.el.gridSize.value));
    }
    if (this.el.zoomRange) {
      this.el.zoomRange.addEventListener('input', () => {
        if (this.el.zoomReadout) this.el.zoomReadout.textContent = `${this.el.zoomRange.value} px / клетка`;
        this._updateRangeFill();
        this._emit('onZoom', this.el.zoomRange.value);
      });
    }
    const toggles = [
      ['grid', this.el.toggleGrid],
      ['axes', this.el.toggleAxes],
      ['labels', this.el.toggleLabels],
    ];
    for (const [name, input] of toggles) {
      if (!input) continue;
      input.addEventListener('change', () => this._emit('onToggle', name, input.checked));
    }
    if (this.el.presetSelect) {
      this.el.presetSelect.addEventListener('change', () => {
        const value = this.el.presetSelect.value;
        if (value && value !== 'custom') this._emit('onPreset', value);
      });
    }
    if (this.el.btnBuild) this.el.btnBuild.addEventListener('click', () => this._emit('onBuild'));
    if (this.el.btnReset) this.el.btnReset.addEventListener('click', () => this._emit('onReset'));
    if (this.el.btnExample) this.el.btnExample.addEventListener('click', () => this._emit('onExample'));
    if (this.el.btnDownload) this.el.btnDownload.addEventListener('click', () => this._emit('onDownload'));
  }

  _updateRangeFill() {
    const input = this.el.zoomRange;
    if (!input) return;
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const fraction = max > min ? ((value - min) / (max - min)) * 100 : 50;
    input.style.setProperty('--fill', `${Math.max(0, Math.min(100, fraction))}%`);
  }

  _setInputValue(input, value) {
    const text = String(value);
    if (input.value === text) return;
    const active = this.doc.activeElement;
    if (active === input) return;
    if (active && active.dataset && active.dataset.param === input.dataset.param) return;
    input.value = text;
  }

  /**
   * @param {object} payload результат RasterModel.build()
   */
  render(payload) {
    if (!payload) return;
    this.lastPayload = payload;
    const state = payload.state;

    for (const tab of this.tabs) {
      const active = tab.dataset.primitive === state.primitive;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
    }

    if (this.lastPrimitive !== state.primitive) {
      this._buildAlgorithmOptions(state.primitive);
      this.lastPrimitive = state.primitive;
    }
    if (this.el.algorithmSelect) this.el.algorithmSelect.value = state.algorithm;
    if (this.el.algorithmHint) this.el.algorithmHint.textContent = payload.algorithm.description;

    for (const group of this.paramGroups) {
      group.hidden = group.dataset.paramGroup !== state.primitive;
    }
    for (const { name, input } of this.paramInputs) {
      this._setInputValue(input, state.params[name]);
    }

    if (this.el.gridSize) this.el.gridSize.value = state.gridSize;
    if (this.el.zoomRange) {
      this.el.zoomRange.value = String(state.zoom);
      this._updateRangeFill();
    }
    if (this.el.zoomReadout) this.el.zoomReadout.textContent = `${state.zoom} px / клетка`;
    if (this.el.toggleGrid) this.el.toggleGrid.checked = state.showGrid;
    if (this.el.toggleAxes) this.el.toggleAxes.checked = state.showAxes;
    if (this.el.toggleLabels) this.el.toggleLabels.checked = state.showLabels;
    if (this.el.presetSelect) {
      const known = PRESETS.some((preset) => preset.id === state.presetId);
      this.el.presetSelect.value = known ? state.presetId : 'custom';
    }

    if (this.el.legendSwatch) this.el.legendSwatch.style.background = payload.algorithm.color;
    if (this.el.legendLabel) {
      this.el.legendLabel.textContent = `${payload.primitive.label} · ${payload.algorithm.label}`;
    }

    if (this.el.statFilled) this.el.statFilled.textContent = formatInteger(payload.stats.filled);
    if (this.el.statPlots) this.el.statPlots.textContent = formatInteger(payload.stats.plots);
    if (this.el.statSteps) this.el.statSteps.textContent = formatInteger(payload.stats.totalSteps);
    if (this.el.statTime) this.el.statTime.textContent = formatTime(payload.stats.elapsedMs);
    if (this.el.statPosition) this.el.statPosition.textContent = payload.stats.position;
    if (this.el.statComplexity) this.el.statComplexity.textContent = payload.stats.complexity;
    if (this.el.statGrid) {
      this.el.statGrid.textContent = `${payload.stats.grid} · ${formatInteger(payload.stats.cells)} ячеек`;
      this.el.statGrid.title = payload.stats.gridRange;
    }

    this._renderTrace(payload);
  }

  _renderTrace(payload) {
    const trace = payload.trace;
    const table = this.el.traceTable;
    const wrap = this.el.traceTableWrap;
    const empty = this.el.traceEmpty;

    if (!trace || !Array.isArray(trace.columns) || trace.columns.length === 0) {
      if (table) table.hidden = true;
      if (wrap) wrap.hidden = true;
      if (empty) empty.hidden = false;
      if (this.el.traceFormula) this.el.traceFormula.textContent = '—';
      if (this.el.traceNote) this.el.traceNote.textContent = payload.traceNoteExtra || 'Для этого набора параметров трассировка не построена.';
      if (this.el.traceCaption) this.el.traceCaption.textContent = 'Таблица шагов недоступна.';
      return;
    }

    if (table) table.hidden = false;
    if (wrap) wrap.hidden = false;
    if (empty) empty.hidden = true;

    if (this.el.traceFormula) this.el.traceFormula.textContent = trace.formula || '—';
    if (this.el.traceNote) {
      const notes = [trace.note, payload.traceNoteExtra].filter(Boolean);
      this.el.traceNote.textContent = notes.join(' ');
    }

    const hiddenSteps = Math.max(0, Number(trace.totalSteps) - trace.rows.length);
    if (this.el.traceCaption) {
      const suffix = trace.truncated
        ? ` Таблица усечена: ещё ${formatInteger(hiddenSteps)} шагов не показано.`
        : ' Показаны все шаги.';
      this.el.traceCaption.textContent = `${trace.title}. Всего шагов: ${formatInteger(trace.totalSteps)}.${suffix}`;
    }

    if (this.el.traceThead) {
      const headRow = element(this.doc, 'tr');
      for (const column of trace.columns) {
        const th = element(this.doc, 'th', null, column.label);
        th.scope = 'col';
        th.style.textAlign = column.align === 'left' ? 'left' : 'right';
        headRow.append(th);
      }
      this.el.traceThead.replaceChildren(headRow);
    }

    if (this.el.traceTbody) {
      const fragment = this.doc.createDocumentFragment();
      for (const row of trace.rows) {
        const tr = element(this.doc, 'tr');
        for (const column of trace.columns) {
          const td = element(this.doc, 'td', null, formatCellValue(row[column.key], column));
          td.style.textAlign = column.align === 'left' ? 'left' : 'right';
          tr.append(td);
        }
        fragment.append(tr);
      }
      if (trace.rows.length === 0) {
        const tr = element(this.doc, 'tr', 'trace-empty-row');
        const td = element(this.doc, 'td', null, 'Нет шагов для отображения.');
        td.colSpan = trace.columns.length;
        tr.append(td);
        fragment.append(tr);
      } else if (trace.truncated) {
        const tr = element(this.doc, 'tr', 'trace-truncated');
        const td = element(this.doc, 'td', null, `… ещё ${formatInteger(hiddenSteps)} шагов не показано`);
        td.colSpan = trace.columns.length;
        tr.append(td);
        fragment.append(tr);
      }
      this.el.traceTbody.replaceChildren(fragment);
    }
  }

  /**
   * @param {string} message
   * @param {'idle'|'info'|'ok'|'error'} [tone='info']
   */
  setStatus(message, tone = 'info') {
    const line = this.el.statusLine;
    if (!line) return;
    line.textContent = message;
    line.className = `status-line status-line--${tone}`;
  }

  /**
   * @param {{inside: boolean, worldX?: number, worldY?: number, gx?: number, gy?: number}|null} hover
   */
  setHover(hover) {
    this.hover = hover;
    const readout = this.el.hoverReadout;
    if (!readout) return;
    if (!hover || !hover.inside) {
      readout.textContent = 'Наведите курсор на растр, чтобы увидеть мировые координаты клетки.';
      readout.classList.remove('is-active');
      return;
    }
    const primitive = this.lastPayload ? this.lastPayload.primitive.id : 'line';
    const hint = primitive === 'line'
      ? 'клик — конечная точка, Shift+клик — начальная'
      : 'клик — центр фигуры';
    readout.textContent = `x = ${hover.worldX}, y = ${hover.worldY} · индекс (${hover.gx}; ${hover.gy}) · ${hint}`;
    readout.classList.add('is-active');
  }

  /**
   * @param {object} [payload]
   * @returns {{zoom: number, showGrid: boolean, showAxes: boolean, showLabels: boolean, hover: object|null}}
   */
  getCanvasOptions(payload = this.lastPayload) {
    const state = payload ? payload.state : null;
    return {
      zoom: state ? state.zoom : 20,
      showGrid: state ? state.showGrid : true,
      showAxes: state ? state.showAxes : true,
      showLabels: state ? state.showLabels : true,
      hover: this.hover,
    };
  }
}

export default RasterView;
