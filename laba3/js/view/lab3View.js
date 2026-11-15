import {
  METHODS,
  PARAM_DEFS,
  GROUP_LABELS,
} from '../model/lab3Model.js';
import { drawHistogram } from './histogramChart.js';

const CHANNELS = ['luma', 'r', 'g', 'b', 'v'];
const CHANNEL_LABELS = {
  luma: 'яркость (luma)',
  r: 'красный (R)',
  g: 'зелёный (G)',
  b: 'синий (B)',
  v: 'яркость V (HSV)',
};
const STAT_METRICS = [
  { key: 'mean', label: 'Средняя яркость', digits: 2 },
  { key: 'std', label: 'СКО (среднеквадратичный контраст)', digits: 2 },
  { key: 'minmax', label: 'Диапазон min – max', digits: 0 },
  { key: 'median', label: 'Медиана', digits: 0 },
  { key: 'p1p99', label: 'Процентили P1 – P99', digits: 0 },
  { key: 'entropy', label: 'Энтропия, бит', digits: 2 },
  { key: 'sharpness', label: 'Резкость: дисперсия лапласиана', digits: 2 },
];

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function basename(path) {
  if (!path) return '';
  return String(path).split(/[\\/]/).pop();
}

function formatNumber(value, digits = 2) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 1000) {
    return value.toLocaleString('ru-RU', { maximumFractionDigits: 0 });
  }
  return value.toFixed(digits).replace('.', ',');
}

function formatMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2).replace('.', ',')} с`;
  return `${Math.round(ms)} мс`;
}

function plural(count, forms) {
  const n = Math.abs(Math.trunc(count)) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (n1 === 1) return forms[0];
  if (n1 >= 2 && n1 <= 4) return forms[1];
  return forms[2];
}

function threadsText(count) {
  if (!count || count < 1) return 'неизвестно';
  return `${count} ${plural(count, ['поток', 'потока', 'потоков'])}`;
}

function formatParamValue(def, value) {
  if (value === null || value === undefined || value === '') return '—';
  if (def.type === 'checkbox') return value ? 'включено' : 'выключено';
  if (typeof value === 'number') {
    const step = Number.isFinite(def.step) ? def.step : 1;
    const decimals = step < 1 ? Math.min(3, (String(step).split('.')[1] || '').length) : 0;
    const text = value.toFixed(decimals).replace('.', ',');
    return def.unit ? `${text} ${def.unit}` : text;
  }
  return String(value);
}

function rangeFill(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const fraction = max > min ? ((value - min) / (max - min)) * 100 : 50;
  input.style.setProperty('--fill', `${Math.max(0, Math.min(100, fraction))}%`);
}

export class Lab3View {
  constructor(doc) {
    if (!doc) throw new Error('Lab3View требует document');
    this.doc = doc;
    this.callbacks = {};
    this.ui = {
      channel: 'luma',
      logScale: false,
      zoom: 'fit',
      renderedMethod: null,
      lastError: null,
      lastDrawnSource: undefined,
      lastDrawnResult: undefined,
      drawnCanvasBefore: null,
      drawnCanvasAfter: null,
      paramEls: new Map(),
      statsCells: new Map(),
      helpOpen: false,
      previousFocus: null,
      channelButtons: [],
    };

    const id = (value) => doc.getElementById(value);
    this.el = {
      methodSelect: id('method-select'),
      methodDescription: id('method-description'),
      params: id('param-controls'),
      fileInput: id('file-input'),
      dropzone: id('dropzone'),
      btnApply: id('btn-apply'),
      btnReset: id('btn-reset'),
      btnCommit: id('btn-commit'),
      btnSave: id('btn-save'),
      btnSaveCompare: id('btn-save-compare'),
      progressBlock: id('progress-block'),
      progressTrack: id('progress-track'),
      progressBar: id('progress-bar'),
      progressLabel: id('progress-label'),
      statusLine: id('status-line'),
      dirtyWarning: id('dirty-warning'),
      gallery: id('gallery'),
      galleryCount: id('gallery-count'),
      canvasBefore: id('canvas-before'),
      canvasAfter: id('canvas-after'),
      beforeMeta: id('before-meta'),
      afterMeta: id('after-meta'),
      resultMeta: id('result-meta'),
      channelTabs: id('channel-tabs'),
      logScale: id('log-scale'),
      zoomSelect: id('zoom-select'),
      histCanvas: id('histogram-canvas'),
      histCaption: id('hist-caption'),
      statsBody: id('stats-body'),
      helpModal: id('help-modal'),
      helpClose: id('help-close'),
      btnHelp: id('btn-help'),
      toastRegion: id('toast-region'),
    };

    this.el.channelButtons = Array.from(
      doc.querySelectorAll('#channel-tabs [data-channel]'),
    );
    this._buildMethodSelect();
    this._buildStatsTable();
    this._attachEvents();
  }

  bind(callbacks = {}) {
    this.callbacks = { ...this.callbacks, ...callbacks };
    return this;
  }

  _buildMethodSelect() {
    const select = this.el.methodSelect;
    if (!select) return;
    select.replaceChildren();
    const groups = new Map();
    for (const method of Object.values(METHODS)) {
      if (!groups.has(method.group)) groups.set(method.group, []);
      groups.get(method.group).push(method);
    }
    for (const [group, methods] of groups) {
      const optgroup = element(this.doc, 'optgroup');
      optgroup.label = GROUP_LABELS[group] || group;
      for (const method of methods) {
        const option = element(this.doc, 'option', null, method.label);
        option.value = method.id;
        optgroup.append(option);
      }
      select.append(optgroup);
    }
  }

  _buildStatsTable() {
    const body = this.el.statsBody;
    if (!body) return;
    body.replaceChildren();
    this.ui.statsCells.clear();
    for (const metric of STAT_METRICS) {
      const row = element(this.doc, 'tr');
      const head = element(this.doc, 'th', null, metric.label);
      head.scope = 'row';
      const before = element(this.doc, 'td', 'stat-before', '—');
      const after = element(this.doc, 'td', 'stat-after', '—');
      row.append(head, before, after);
      body.append(row);
      this.ui.statsCells.set(metric.key, { before, after, metric });
    }
  }

  _attachEvents() {
    const { el } = this;

    if (el.methodSelect) {
      el.methodSelect.addEventListener('change', () => {
        if (this.callbacks.onMethod) this.callbacks.onMethod(el.methodSelect.value);
      });
    }

    if (el.fileInput) {
      el.fileInput.addEventListener('change', () => {
        const file = el.fileInput.files && el.fileInput.files[0];
        if (file && this.callbacks.onFile) this.callbacks.onFile(file);
        el.fileInput.value = '';
      });
    }

    if (el.dropzone) {
      const openPicker = (event) => {
        if (event.target && event.target.closest && event.target.closest('label, input, a')) return;
        if (el.fileInput) el.fileInput.click();
      };
      el.dropzone.addEventListener('click', openPicker);
      el.dropzone.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (el.fileInput) el.fileInput.click();
        }
      });
    }

    const hasFiles = (event) => Boolean(
      event.dataTransfer
      && Array.from(event.dataTransfer.types || []).includes('Files'),
    );
    const clearDrag = () => {
      this.doc.body.classList.remove('is-dragover');
      if (el.dropzone) el.dropzone.classList.remove('dragover');
    };

    this.doc.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      this.doc.body.classList.add('is-dragover');
      if (el.dropzone) el.dropzone.classList.add('dragover');
    });
    this.doc.addEventListener('dragleave', (event) => {
      if (event.relatedTarget === null) clearDrag();
    });
    this.doc.addEventListener('drop', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      clearDrag();
      const file = event.dataTransfer && event.dataTransfer.files
        ? event.dataTransfer.files[0]
        : null;
      if (!file) return;
      if (!/^image\//.test(file.type)) {
        this.toast('Перетащите файл изображения (PNG, JPEG, WebP или GIF).', 'error');
        return;
      }
      if (this.callbacks.onFile) this.callbacks.onFile(file);
    });

    const click = (node, name) => {
      if (!node) return;
      node.addEventListener('click', () => {
        if (this.callbacks[name]) this.callbacks[name]();
      });
    };
    click(el.btnApply, 'onApply');
    click(el.btnReset, 'onReset');
    click(el.btnCommit, 'onCommit');
    click(el.btnSave, 'onSave');
    click(el.btnSaveCompare, 'onSave');

    if (el.zoomSelect) {
      el.zoomSelect.addEventListener('change', () => this.setZoom(el.zoomSelect.value));
    }
    if (el.logScale) {
      el.logScale.addEventListener('change', () => this.setLogScale(el.logScale.checked));
    }

    for (const button of el.channelButtons) {
      button.addEventListener('click', () => this.setChannel(button.dataset.channel));
    }
    if (el.channelTabs) {
      el.channelTabs.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const current = Math.max(0, CHANNELS.indexOf(this.ui.channel));
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const next = (current + delta + CHANNELS.length) % CHANNELS.length;
        this.setChannel(CHANNELS[next]);
        const button = el.channelButtons.find((item) => item.dataset.channel === CHANNELS[next]);
        if (button) button.focus();
      });
    }

    if (el.btnHelp) {
      el.btnHelp.addEventListener('click', () => this._requestHelp(true));
    }
    if (el.helpClose) {
      el.helpClose.addEventListener('click', () => this._requestHelp(false));
    }
    if (el.helpModal) {
      el.helpModal.addEventListener('click', (event) => {
        if (event.target === el.helpModal) this._requestHelp(false);
      });
      this.doc.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && this.ui.helpOpen) this._requestHelp(false);
      });
    }

    const scenarios = Array.from(this.doc.querySelectorAll('[data-scenario-file]'));
    for (const node of scenarios) {
      node.addEventListener('click', () => {
        if (!this.callbacks.onScenario) return;
        this.callbacks.onScenario({
          file: node.dataset.scenarioFile,
          method: node.dataset.scenarioMethod || null,
        });
      });
    }
  }

  _requestHelp(open) {
    if (this.callbacks.onHelp) {
      this.callbacks.onHelp(open);
      return;
    }
    if (open) this.openHelp();
    else this.closeHelp();
  }

  openHelp() {
    if (!this.el.helpModal) return;
    this.ui.previousFocus = this.doc.activeElement;
    this.el.helpModal.hidden = false;
    this.el.helpModal.setAttribute('aria-hidden', 'false');
    this.doc.body.classList.add('no-scroll');
    this.ui.helpOpen = true;
    if (this.el.helpClose) {
      try {
        this.el.helpClose.focus({ preventScroll: true });
      } catch (error) {
        this.el.helpClose.focus();
      }
    }
  }

  closeHelp() {
    if (!this.el.helpModal) return;
    this.el.helpModal.hidden = true;
    this.el.helpModal.setAttribute('aria-hidden', 'true');
    this.doc.body.classList.remove('no-scroll');
    this.ui.helpOpen = false;
    if (this.ui.previousFocus && typeof this.ui.previousFocus.focus === 'function') {
      try {
        this.ui.previousFocus.focus({ preventScroll: true });
      } catch (error) {
        this.ui.previousFocus.focus();
      }
    }
    this.ui.previousFocus = null;
  }

  setChannel(channel) {
    if (!CHANNELS.includes(channel) || channel === this.ui.channel) return;
    this.ui.channel = channel;
    this._syncChannelTabs();
    this._drawCurrentHistogram();
    if (this.callbacks.onChannel) this.callbacks.onChannel(channel);
  }

  setLogScale(flag) {
    this.ui.logScale = Boolean(flag);
    if (this.el.logScale) this.el.logScale.checked = this.ui.logScale;
    this._drawCurrentHistogram();
    if (this.callbacks.onLogScale) this.callbacks.onLogScale(this.ui.logScale);
  }

  setZoom(level) {
    this.ui.zoom = ['fit', '100', '200'].includes(level) ? level : 'fit';
    if (this.el.zoomSelect) this.el.zoomSelect.value = this.ui.zoom;
    this._applyZoom();
    if (this.callbacks.onZoom) this.callbacks.onZoom(this.ui.zoom);
  }

  _syncChannelTabs() {
    for (const button of this.el.channelButtons) {
      const active = button.dataset.channel === this.ui.channel;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
    }
  }

  _drawCurrentHistogram() {
    if (!this._lastState) return;
    this._drawHistogram(this._lastState);
  }

  _drawHistogram(state) {
    if (!this.el.histCanvas) return;
    const before = state.sourceHistograms
      ? state.sourceHistograms[this.ui.channel]
      : null;
    const after = state.resultHistograms
      ? state.resultHistograms[this.ui.channel]
      : null;
    drawHistogram(this.el.histCanvas, before, after, {
      channelLabel: CHANNEL_LABELS[this.ui.channel],
      logScale: this.ui.logScale,
    });
    if (this.el.histCaption) {
      let text;
      if (!state.source) {
        text = 'Гистограмма появится после загрузки изображения или выбора демо.';
      } else if (!after) {
        text = `Канал «${CHANNEL_LABELS[this.ui.channel]}»: показано только исходное распределение. Пунктир — среднее значение.`;
      } else {
        text = `Канал «${CHANNEL_LABELS[this.ui.channel]}»: синий — до, янтарный — после. Пунктирные линии отмечают средние значения.`;
      }
      this.el.histCaption.textContent = text;
    }
  }

  _renderParams(state) {
    const meta = METHODS[state.method];
    const container = this.el.params;
    if (!container || !meta) return;

    if (this.ui.renderedMethod !== state.method) {
      this.ui.renderedMethod = state.method;
      this.ui.paramEls.clear();
      container.replaceChildren();

      if (meta.params.length === 0) {
        container.append(element(
          this.doc,
          'p',
          'params-empty',
          'У этого метода нет настраиваемых параметров — нажмите «Выполнить».',
        ));
      }

      for (const name of meta.params) {
        const def = PARAM_DEFS[name];
        if (!def) continue;
        const row = element(this.doc, 'div', 'param');
        const inputId = `param-${name}`;
        const outputId = `param-${name}-value`;

        if (def.type === 'checkbox') {
          const label = element(this.doc, 'label', 'param-check');
          const input = element(this.doc, 'input');
          input.type = 'checkbox';
          input.id = inputId;
          input.checked = Boolean(state.params[name]);
          const text = element(this.doc, 'span', 'param-check-label', def.label);
          label.append(input, text);
          row.append(label);
          input.addEventListener('change', () => {
            if (this.callbacks.onParam) this.callbacks.onParam(name, input.checked);
          });
          this.ui.paramEls.set(name, { input, output: null, def });
          container.append(row);
          continue;
        }

        const head = element(this.doc, 'div', 'param-head');
        const label = element(this.doc, 'label', null, def.label);
        label.htmlFor = inputId;
        head.append(label);

        if (def.type === 'select') {
          const select = element(this.doc, 'select', 'param-select');
          select.id = inputId;
          const options = (name === 'mode' && meta.modeOptions)
            ? meta.modeOptions
            : def.options;
          for (const [value, text] of Object.entries(options || {})) {
            const option = element(this.doc, 'option', null, text);
            option.value = value;
            select.append(option);
          }
          select.value = String(state.params[name]);
          row.append(head, select);
          select.addEventListener('change', () => {
            if (this.callbacks.onParam) this.callbacks.onParam(name, select.value);
          });
          this.ui.paramEls.set(name, { input: select, output: null, def });
          container.append(row);
          continue;
        }

        const output = element(this.doc, 'output', 'param-value');
        output.id = outputId;
        output.htmlFor = inputId;
        output.textContent = formatParamValue(def, state.params[name]);
        head.append(output);

        const input = element(this.doc, 'input', 'param-range');
        input.type = 'range';
        input.id = inputId;
        input.min = String(def.min);
        input.max = String(def.max);
        input.step = String(def.step);
        input.value = String(state.params[name]);
        input.setAttribute('aria-valuetext', output.textContent);
        rangeFill(input);

        input.addEventListener('input', () => {
          output.textContent = formatParamValue(def, Number(input.value));
          input.setAttribute('aria-valuetext', output.textContent);
          rangeFill(input);
          if (this.callbacks.onParam) this.callbacks.onParam(name, Number(input.value));
        });
        input.addEventListener('change', () => {
          if (this.callbacks.onParam) this.callbacks.onParam(name, Number(input.value));
        });

        row.append(head, input);
        this.ui.paramEls.set(name, { input, output, def });
        container.append(row);
      }
    }

    for (const [name, record] of this.ui.paramEls) {
      const value = state.params[name];
      const { input, output, def } = record;
      if (!input) continue;
      if (def.type === 'checkbox') {
        if (input.checked !== Boolean(value)) input.checked = Boolean(value);
      } else if (def.type === 'select') {
        if (input.value !== String(value)) input.value = String(value);
      } else {
        if (this.doc.activeElement !== input && Number(input.value) !== Number(value)) {
          input.value = String(value);
          rangeFill(input);
        }
        if (output) {
          const text = formatParamValue(def, value);
          if (output.textContent !== text) output.textContent = text;
          input.setAttribute('aria-valuetext', text);
        }
      }
    }
  }

  _setControlsBusy(processing) {
    if (this.el.methodSelect) this.el.methodSelect.disabled = processing;
    for (const record of this.ui.paramEls.values()) {
      if (record.input) record.input.disabled = processing;
    }
    if (this.el.params) this.el.params.classList.toggle('is-busy', processing);
  }

  _applyZoom() {
    const scale = this.ui.zoom === '100' ? 1 : this.ui.zoom === '200' ? 2 : null;
    for (const canvas of [this.el.canvasBefore, this.el.canvasAfter]) {
      if (!canvas) continue;
      if (scale) {
        const width = Number(canvas.dataset.naturalWidth) || canvas.width;
        const height = Number(canvas.dataset.naturalHeight) || canvas.height;
        canvas.style.width = `${width * scale}px`;
        canvas.style.height = `${height * scale}px`;
      } else {
        canvas.style.width = '100%';
        canvas.style.height = 'auto';
      }
    }
  }

  _drawPlaceholder(canvas, width, height, text) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(255, 255, 255, .84)';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(148, 163, 184, .5)';
    ctx.setLineDash([8, 8]);
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, width - 28, height - 28);
    ctx.setLineDash([]);

    const size = Math.max(15, Math.min(28, Math.round(width / 32)));
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.fillText(text, width / 2, height / 2 - size * 0.4);
    ctx.fillStyle = '#94a3b8';
    ctx.font = `500 ${Math.max(11, Math.round(size * 0.55))}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
    ctx.fillText('Загрузите изображение или выберите демонстрацию', width / 2, height / 2 + size * 1.05);
  }

  _drawCanvas(canvas, image, emptyWidth, emptyHeight, placeholder) {
    if (!canvas) return;
    const width = image ? image.width : emptyWidth;
    const height = image ? image.height : emptyHeight;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.dataset.naturalWidth = String(width);
    canvas.dataset.naturalHeight = String(height);

    if (!image) {
      this._drawPlaceholder(canvas, width, height, placeholder);
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    try {
      const imageData = new ImageData(image.data, image.width, image.height);
      ctx.putImageData(imageData, 0, 0);
    } catch (error) {
      ctx.fillStyle = '#fee2e2';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#b91c1c';
      ctx.font = '16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Не удалось показать изображение', width / 2, height / 2);
    }
  }

  _drawImages(state) {
    const source = state.source;
    const result = state.result;
    const fallbackWidth = source ? source.width : 900;
    const fallbackHeight = source ? source.height : 560;
    const beforeCanvas = this.el.canvasBefore;
    const afterCanvas = this.el.canvasAfter;

    const canvasChanged = this.ui.drawnCanvasBefore !== beforeCanvas
      || this.ui.drawnCanvasAfter !== afterCanvas;
    const canvasEmpty = (canvas) => !canvas || canvas.width === 0 || canvas.height === 0;

    if (canvasChanged || this.ui.lastDrawnSource !== source || canvasEmpty(beforeCanvas)) {
      this._drawCanvas(
        beforeCanvas,
        source,
        fallbackWidth,
        fallbackHeight,
        'Исходное изображение не загружено',
      );
      this.ui.lastDrawnSource = source;
    }
    if (canvasChanged || this.ui.lastDrawnResult !== result || canvasEmpty(afterCanvas)) {
      this._drawCanvas(
        afterCanvas,
        result,
        fallbackWidth,
        fallbackHeight,
        'Результат появится здесь',
      );
      this.ui.lastDrawnResult = result;
    }
    this.ui.drawnCanvasBefore = beforeCanvas;
    this.ui.drawnCanvasAfter = afterCanvas;

    if (this.el.beforeMeta) {
      this.el.beforeMeta.textContent = source
        ? `${source.width} × ${source.height}`
        : '—';
    }
    if (this.el.afterMeta) {
      this.el.afterMeta.textContent = result
        ? `${result.width} × ${result.height}`
        : '—';
    }
    this._applyZoom();
  }

  _renderStats(state) {
    for (const { before, after, metric } of this.ui.statsCells.values()) {
      const sourceStats = state.sourceStats;
      const resultStats = state.resultStats;
      let beforeText = '—';
      let afterText = '—';
      if (sourceStats) {
        if (metric.key === 'minmax') {
          beforeText = `${Math.round(sourceStats.min)} – ${Math.max(sourceStats.min, sourceStats.max)}`;
        } else if (metric.key === 'p1p99') {
          beforeText = `${Math.round(sourceStats.p1)} – ${Math.round(sourceStats.p99)}`;
        } else {
          beforeText = formatNumber(sourceStats[metric.key], metric.digits);
        }
      }
      if (resultStats) {
        if (metric.key === 'minmax') {
          afterText = `${Math.round(resultStats.min)} – ${Math.max(resultStats.min, resultStats.max)}`;
        } else if (metric.key === 'p1p99') {
          afterText = `${Math.round(resultStats.p1)} – ${Math.round(resultStats.p99)}`;
        } else {
          afterText = formatNumber(resultStats[metric.key], metric.digits);
        }
      }
      if (before.textContent !== beforeText) before.textContent = beforeText;
      if (after.textContent !== afterText) after.textContent = afterText;
    }
  }

  _renderStatus(state) {
    const processing = state.status === 'processing';
    const source = state.source;
    let text = 'Загрузите изображение или выберите демо из галереи.';
    let tone = 'idle';

    if (state.status === 'error' && state.error) {
      text = state.error;
      tone = 'error';
    } else if (processing) {
      text = state.progressLabel || 'Обработка изображения…';
      tone = 'processing';
    } else if (state.status === 'ready' && state.resultMeta) {
      text = `Готово · ${formatMs(state.elapsedMs)} · ${threadsText(state.threadsUsed)}`;
      tone = 'ready';
    } else if (source && state.sourceMeta) {
      text = `Исходник: ${state.sourceMeta.name} · ${source.width} × ${source.height}`;
      tone = 'idle';
    }

    if (this.el.statusLine) {
      this.el.statusLine.textContent = text;
      this.el.statusLine.className = `status-line status-line--${tone}`;
    }

    if (this.el.progressBlock) {
      const show = processing || (state.progress > 0 && state.progress < 1);
      this.el.progressBlock.hidden = !show;
      const percent = Math.round(state.progress * 100);
      if (this.el.progressBar) this.el.progressBar.style.width = `${percent}%`;
      if (this.el.progressTrack) {
        this.el.progressTrack.setAttribute('aria-valuenow', String(percent));
        this.el.progressTrack.setAttribute('aria-valuetext', state.progressLabel || `${percent}%`);
      }
      if (this.el.progressLabel) {
        this.el.progressLabel.textContent = state.progressLabel
          ? `${state.progressLabel} · ${percent}%`
          : `${percent}%`;
      }
    }

    if (this.el.dirtyWarning) {
      this.el.dirtyWarning.hidden = !(state.dirty && source && !processing);
    }

    if (this.el.resultMeta) {
      if (state.resultMeta) {
        const meta = state.resultMeta;
        this.el.resultMeta.textContent = [
          meta.shortLabel || meta.label || meta.method,
          formatMs(meta.elapsedMs),
          threadsText(meta.threadsUsed),
          `${meta.width} × ${meta.height}`,
        ].join(' · ');
      } else if (processing) {
        this.el.resultMeta.textContent = 'Результат пересчитывается…';
      } else {
        this.el.resultMeta.textContent = 'Результат ещё не рассчитан.';
      }
    }
  }

  _renderButtons(state) {
    const processing = state.status === 'processing';
    const hasSource = Boolean(state.source);
    const hasResult = Boolean(state.result);
    if (this.el.btnApply) this.el.btnApply.disabled = !hasSource || processing;
    for (const button of [this.el.btnReset, this.el.btnCommit, this.el.btnSave, this.el.btnSaveCompare]) {
      if (button) button.disabled = !hasResult || processing;
    }
    this._setControlsBusy(processing);
  }

  renderGallery(items, activeFile) {
    if (!this.el.gallery) return;
    const active = basename(activeFile);
    this.el.gallery.replaceChildren();
    if (this.el.galleryCount) {
      this.el.galleryCount.textContent = items && items.length
        ? `${items.length} ${plural(items.length, ['изображение', 'изображения', 'изображений'])}`
        : 'нет данных';
    }

    if (!items || items.length === 0) {
      this.el.gallery.append(element(
        this.doc,
        'p',
        'gallery-empty',
        'Список демонстраций недоступен. Запустите python3 -m http.server в каталоге laba3 и откройте страницу по HTTP.',
      ));
      return;
    }

    for (const item of items) {
      const card = element(this.doc, 'button', 'gallery-card');
      card.type = 'button';
      card.dataset.file = item.file;
      const isActive = basename(item.file) === active;
      if (isActive) {
        card.classList.add('is-active');
        card.setAttribute('aria-pressed', 'true');
      } else {
        card.setAttribute('aria-pressed', 'false');
      }
      card.title = item.description || item.title || item.file;

      const imgWrap = element(this.doc, 'span', 'gallery-thumb');
      const img = element(this.doc, 'img');
      img.src = `images/${item.file}`;
      img.alt = item.title || item.file;
      img.loading = 'lazy';
      img.decoding = 'async';
      imgWrap.append(img);

      const body = element(this.doc, 'span', 'gallery-body');
      const title = element(this.doc, 'span', 'gallery-title', item.title || item.file);
      const meta = element(this.doc, 'span', 'gallery-meta');
      if (item.tag) meta.append(element(this.doc, 'span', 'tag', item.tag));
      const recommended = METHODS[item.recommended];
      if (recommended) {
        meta.append(element(
          this.doc,
          'span',
          'gallery-rec',
          `→ ${recommended.shortLabel}`,
        ));
      }
      body.append(title, meta);
      if (item.description) {
        body.append(element(this.doc, 'span', 'gallery-desc', item.description));
      }

      card.append(imgWrap, body);
      card.addEventListener('click', () => {
        if (this.callbacks.onDemo) this.callbacks.onDemo(item.file);
      });
      this.el.gallery.append(card);
    }
  }

  render(state) {
    this._lastState = state;
    const meta = METHODS[state.method];

    if (this.el.methodSelect && this.el.methodSelect.value !== state.method) {
      this.el.methodSelect.value = state.method;
    }
    if (this.el.methodDescription) {
      this.el.methodDescription.textContent = meta ? meta.description : '';
    }

    this._renderParams(state);
    this._renderButtons(state);
    this._renderStatus(state);
    this._drawImages(state);
    this._syncChannelTabs();
    if (this.el.logScale) this.el.logScale.checked = this.ui.logScale;
    if (this.el.zoomSelect) this.el.zoomSelect.value = this.ui.zoom;
    this._drawHistogram(state);
    this._renderStats(state);

    if (state.status === 'error' && state.error) {
      if (this.ui.lastError !== state.error) {
        this.ui.lastError = state.error;
        this.toast(state.error, 'error');
      }
    } else {
      this.ui.lastError = null;
    }
  }

  toast(message, type = 'info') {
    if (!this.el.toastRegion || !message) return;
    const toast = element(this.doc, 'div', `toast toast--${type}`);
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const text = element(this.doc, 'span', 'toast-text', String(message));
    const close = element(this.doc, 'button', 'toast-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть уведомление');
    close.addEventListener('click', () => this._dismissToast(toast));
    toast.append(text, close);
    this.el.toastRegion.append(toast);

    const lifetime = type === 'error' ? 9000 : 5500;
    setTimeout(() => this._dismissToast(toast), lifetime);
  }

  _dismissToast(toast) {
    if (!toast || !toast.parentNode) return;
    toast.classList.add('is-leaving');
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 180);
  }
}
