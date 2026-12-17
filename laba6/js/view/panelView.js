// DOM-панель управления: поля параметров, пресеты оси, вывод матриц и статуса.

import { formatNumber } from '../model/sceneModel.js';

const PRESET_AXES = Object.freeze({
  x: Object.freeze([1, 0, 0]),
  y: Object.freeze([0, 1, 0]),
  z: Object.freeze([0, 0, 1]),
});

const EPSILON = 1e-6;

function messageOf(error) {
  if (typeof error === 'string' && error) return error;
  if (error && error.message) return error.message;
  return 'неизвестная ошибка';
}

function formatVector(vector, digits = 3) {
  if (!Array.isArray(vector)) return '';
  return vector.map((value) => formatNumber(value, digits)).join('; ');
}

function minusSign(text) {
  return String(text).replace('-', '\u2212');
}

export class PanelView {
  /**
   * @param {Document|Element} [root]
   * @param {object} [handlers]
   */
  constructor(root = typeof document !== 'undefined' ? document : null, handlers = {}) {
    const fallbackDoc = typeof document !== 'undefined' ? document : null;
    this.root = root || fallbackDoc;
    this.doc = this.root && this.root.nodeType === 9
      ? this.root
      : (this.root && this.root.ownerDocument) || fallbackDoc;
    this.handlers = handlers && typeof handlers === 'object' ? handlers : {};

    this.el = {
      error: this._byId('transform-error'),
      showOriginal: this._byId('show-original'),
      resetTransform: this._byId('reset-transform'),
      resetView: this._byId('reset-view'),
      cameraDistance: this._byId('camera-distance'),
      cameraDistanceValue: this._byId('camera-distance-value'),
      statusLine: this._byId('status-line'),
      viewReadout: this._byId('view-readout'),
      axisNote: this._byId('axis-note'),
      finalMatrix: this._byId('final-matrix'),
      intermediateMatrices: this._byId('intermediate-matrices'),
      boundsInfo: this._byId('bounds-info'),
      objectInfo: this._byId('object-info'),
    };

    this.fields = {
      scale: [this._byId('scale-x'), this._byId('scale-y'), this._byId('scale-z')],
      translation: [this._byId('trans-x'), this._byId('trans-y'), this._byId('trans-z')],
      axis: [this._byId('rot-ax'), this._byId('rot-ay'), this._byId('rot-az')],
      point: [this._byId('rot-px'), this._byId('rot-py'), this._byId('rot-pz')],
      angle: this._byId('rot-angle'),
    };

    this.presets = [];
    if (this.root && typeof this.root.querySelectorAll === 'function') {
      this.presets = Array.from(this.root.querySelectorAll('[data-axis-preset]'));
    }

    this._bind();
  }

  /* ------------------------------ поиск ------------------------------- */

  _byId(id) {
    if (!this.root) return null;
    if (typeof this.root.getElementById === 'function') return this.root.getElementById(id);
    if (typeof this.root.querySelector === 'function') return this.root.querySelector(`#${id}`);
    return null;
  }

  _create(tag, className = '') {
    if (!this.doc || typeof this.doc.createElement !== 'function') return null;
    const node = this.doc.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  /* ------------------------------ события ----------------------------- */

  _on(element, type, handler) {
    if (!element || typeof element.addEventListener !== 'function') return;
    element.addEventListener(type, (event) => {
      try {
        handler(event);
      } catch (error) {
        this.setError(messageOf(error));
      }
    });
  }

  _call(name, ...args) {
    const fn = this.handlers && this.handlers[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (error) {
      this.setError(messageOf(error));
      return undefined;
    }
  }

  _bind() {
    const transformInputs = [
      ...this.fields.scale,
      ...this.fields.translation,
      ...this.fields.axis,
      ...this.fields.point,
      this.fields.angle,
    ];
    for (const input of transformInputs) {
      this._on(input, 'input', () => this._readTransform());
    }

    for (const preset of this.presets) {
      this._on(preset, 'click', () => {
        const name = preset.getAttribute('data-axis-preset') || '';
        this._applyPreset(name);
      });
    }

    this._on(this.el.showOriginal, 'change', (event) => {
      const target = event && event.target ? event.target : this.el.showOriginal;
      this._call('onShowOriginal', Boolean(target && target.checked));
    });

    this._on(this.el.resetTransform, 'click', () => {
      this._call('onResetTransform');
    });

    this._on(this.el.resetView, 'click', () => {
      this._call('onResetView');
    });

    this._on(this.el.cameraDistance, 'input', (event) => {
      const input = (event && event.target) || this.el.cameraDistance;
      if (!input) return;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      if (this.el.cameraDistanceValue) {
        this.el.cameraDistanceValue.textContent = formatNumber(value, 1);
      }
      this._call('onCameraDistance', value);
    });
  }

  _readNumber(input) {
    if (!input) return null;
    const raw = String(input.value == null ? '' : input.value).trim();
    if (raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  _readVector(inputs) {
    if (!Array.isArray(inputs) || inputs.length !== 3) return null;
    const result = [];
    for (const input of inputs) {
      const value = this._readNumber(input);
      if (value === null) return null;
      result.push(value);
    }
    return result;
  }

  _readTransform() {
    try {
      const scale = this._readVector(this.fields.scale);
      const translation = this._readVector(this.fields.translation);
      const axis = this._readVector(this.fields.axis);
      const point = this._readVector(this.fields.point);
      const angleDeg = this._readNumber(this.fields.angle);

      if (!scale || !translation || !axis || !point || angleDeg === null) {
        this.setError('Все параметры преобразования должны быть конечными числами.');
        return;
      }

      if (Math.hypot(axis[0], axis[1], axis[2]) <= 1e-9) {
        this.setError('Ось вращения не может быть нулевой.');
        this._updatePresets(axis);
        return;
      }

      this.setError('');
      this._updatePresets(axis);
      this._call('onTransformChange', {
        scale,
        translation,
        axis,
        point,
        angleDeg,
      });
    } catch (error) {
      this.setError(messageOf(error));
    }
  }

  _applyPreset(name) {
    const axis = PRESET_AXES[name];
    if (!axis) return;
    this._writeVector(this.fields.axis, axis);
    this._updatePresets(axis);
    this._readTransform();
  }

  _writeVector(inputs, vector) {
    if (!Array.isArray(inputs)) return;
    for (let i = 0; i < inputs.length; i += 1) {
      const input = inputs[i];
      if (input && i < vector.length) input.value = String(vector[i]);
    }
  }

  _updatePresets(axis) {
    if (!this.presets.length) return;
    let unit = null;
    if (Array.isArray(axis) && axis.length === 3 && axis.every((value) => Number.isFinite(value))) {
      const length = Math.hypot(axis[0], axis[1], axis[2]);
      if (length > 1e-9) unit = axis.map((value) => value / length);
    }

    for (const preset of this.presets) {
      const name = preset.getAttribute('data-axis-preset') || '';
      const target = PRESET_AXES[name];
      const active = Boolean(
        unit
        && target
        && Math.abs(unit[0] - target[0]) < EPSILON
        && Math.abs(unit[1] - target[1]) < EPSILON
        && Math.abs(unit[2] - target[2]) < EPSILON,
      );
      if (preset.classList) preset.classList.toggle('is-active', active);
    }
  }

  /* ------------------------------ ошибка ------------------------------ */

  setError(message) {
    const element = this.el.error;
    if (!element) return;
    const text = message ? String(message) : '';
    if (text) {
      element.hidden = false;
      element.textContent = text;
    } else {
      element.hidden = true;
      element.textContent = '';
    }
  }

  /* ------------------------------ отрисовка --------------------------- */

  _isFocused(input) {
    if (!input) return false;
    const active = this.doc && this.doc.activeElement;
    return Boolean(active && active === input);
  }

  _syncField(input, value) {
    if (!input) return;
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    if (this._isFocused(input)) return;
    input.value = formatNumber(value, 6);
  }

  _syncVector(inputs, vector) {
    if (!Array.isArray(inputs) || !Array.isArray(vector)) return;
    for (let i = 0; i < inputs.length; i += 1) {
      this._syncField(inputs[i], vector[i]);
    }
  }

  _buildMatrixTable(matrix, compact = false) {
    if (!Array.isArray(matrix) || matrix.length === 0) return null;
    const table = this._create('table', compact ? 'matrix-table compact' : 'matrix-table');
    if (!table) return null;
    const isHomogeneous = matrix.length === 4
      && matrix.every((row) => Array.isArray(row) && row.length === 4);

    for (let i = 0; i < matrix.length; i += 1) {
      const row = matrix[i];
      if (!Array.isArray(row)) continue;
      const isLastRow = isHomogeneous && i === matrix.length - 1;
      const tr = this._create('tr', isLastRow ? 'matrix-last-row' : '');
      if (!tr) continue;
      for (let j = 0; j < row.length; j += 1) {
        const isLastCol = isHomogeneous && j === row.length - 1;
        const td = this._create('td', isLastCol ? 'matrix-last-col' : '');
        if (!td) continue;
        td.textContent = formatNumber(row[j]);
        tr.appendChild(td);
      }
      table.appendChild(tr);
    }
    return table;
  }

  _renderFinalMatrix(matrix) {
    const container = this.el.finalMatrix;
    if (!container) return;
    container.textContent = '';
    const table = this._buildMatrixTable(matrix, false);
    if (table) container.appendChild(table);
  }

  _renderIntermediateMatrices(matrices) {
    const container = this.el.intermediateMatrices;
    if (!container) return;
    container.textContent = '';

    const source = matrices && typeof matrices === 'object' ? matrices : {};
    let rotation3x3 = [];
    const axisRotation = source.axisRotation;
    if (Array.isArray(axisRotation)) {
      rotation3x3 = axisRotation.slice(0, 3).map((row) => (
        Array.isArray(row) ? row.slice(0, 3) : []
      ));
    }

    const blocks = [
      ['Масштаб S (4×4)', source.scale],
      ['Поворот вокруг оси R(n, θ) (3×3)', rotation3x3],
      ['Поворот вокруг оси через точку T(P)·R·T(−P) (4×4)', source.rotation],
      ['Перенос T (4×4)', source.translation],
    ];

    for (const [title, matrix] of blocks) {
      const table = this._buildMatrixTable(matrix, true);
      if (!table) continue;
      const block = this._create('div', 'matrix-block');
      if (!block) continue;
      const heading = this._create('p', 'matrix-block-title');
      if (heading) heading.textContent = title;
      if (heading) block.appendChild(heading);
      block.appendChild(table);
      container.appendChild(block);
    }
  }

  render(snapshot) {
    if (!snapshot) return;
    const transform = snapshot.transform || {};

    this._syncVector(this.fields.scale, transform.scale);
    this._syncVector(this.fields.translation, transform.translation);
    this._syncVector(this.fields.axis, transform.axis);
    this._syncVector(this.fields.point, transform.point);
    this._syncField(this.fields.angle, transform.angleDeg);
    this._updatePresets(transform.axis);

    if (this.el.showOriginal) {
      this.el.showOriginal.checked = Boolean(snapshot.showOriginal);
    }

    const view = snapshot.view || {};
    if (this.el.cameraDistance && Number.isFinite(view.cameraDistance)) {
      this.el.cameraDistance.value = String(view.cameraDistance);
    }
    if (this.el.cameraDistanceValue && Number.isFinite(view.cameraDistance)) {
      this.el.cameraDistanceValue.textContent = formatNumber(view.cameraDistance, 1);
    }

    const geometry = snapshot.geometry || {};
    const vertexCount = Array.isArray(geometry.vertices)
      ? geometry.vertices.length
      : (Array.isArray(snapshot.transformedVertices) ? snapshot.transformedVertices.length : 0);
    const edgeCount = Array.isArray(geometry.edges)
      ? geometry.edges.length
      : (Array.isArray(snapshot.edges) ? snapshot.edges.length : 0);

    if (this.el.objectInfo) {
      const letter = geometry.title || 'Б';
      this.el.objectInfo.textContent = `Буква «${letter}» · ${vertexCount} вершины · ${edgeCount} ребра`;
    }

    if (this.el.statusLine) {
      const state = snapshot.hasTransform ? 'преобразован' : 'исходный объект';
      this.el.statusLine.textContent = `Каркас: ${vertexCount} вершины · ${edgeCount} ребра · ${state}`;
    }

    if (this.el.viewReadout) {
      const yawText = minusSign(formatNumber(view.yawDeg || 0, 1));
      const pitchText = minusSign(formatNumber(view.pitchDeg || 0, 1));
      const distanceText = formatNumber(view.cameraDistance || 0, 1);
      this.el.viewReadout.textContent = `yaw = ${yawText}° · pitch = ${pitchText}° · D = ${distanceText}`;
    }

    if (this.el.axisNote) {
      const axis = Array.isArray(transform.axis) ? transform.axis : [0, 0, 0];
      const point = Array.isArray(transform.point) ? transform.point : [0, 0, 0];
      const angle = formatNumber(transform.angleDeg || 0, 1);
      this.el.axisNote.textContent = `Ось n = (${formatVector(axis)}), точка P = (${formatVector(point)}), угол θ = ${angle}°. Итог: M = T · R_точки · S.`;
    }

    const matrices = snapshot.matrices || {};
    this._renderFinalMatrix(matrices.final);
    this._renderIntermediateMatrices(matrices);

    if (this.el.boundsInfo && snapshot.bounds) {
      const bounds = snapshot.bounds;
      const size = Array.isArray(bounds.size)
        ? bounds.size
        : [
          bounds.maxX - bounds.minX,
          bounds.maxY - bounds.minY,
          bounds.maxZ - bounds.minZ,
        ];
      this.el.boundsInfo.textContent = `Габариты: X ${formatNumber(bounds.minX)}..${formatNumber(bounds.maxX)} · `
        + `Y ${formatNumber(bounds.minY)}..${formatNumber(bounds.maxY)} · `
        + `Z ${formatNumber(bounds.minZ)}..${formatNumber(bounds.maxZ)} · `
        + `размер ${formatNumber(size[0])} × ${formatNumber(size[1])} × ${formatNumber(size[2])}`;
    }
  }
}
