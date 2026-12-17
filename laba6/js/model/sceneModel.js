// Модель состояния сцены без привязки к DOM.

import {
  buildTransform,
  isIdentity,
  transformPoints,
} from '../core/matrix.js';
import { LETTER_B, bounds3D } from '../core/geometry.js';
import {
  orthographicProject,
  PROJECTION_PLANE_MAP,
} from '../core/projection.js';

export const DEFAULT_TRANSFORM = Object.freeze({
  scale: Object.freeze([1, 1, 1]),
  translation: Object.freeze([0, 0, 0]),
  axis: Object.freeze([1, 1, 0]),
  point: Object.freeze([0, 0, 0]),
  angleDeg: 0,
});

export const DEFAULT_VIEW = Object.freeze({
  yawDeg: -28,
  pitchDeg: 16,
  cameraDistance: 18,
});

const MIN_PITCH = -89;
const MAX_PITCH = 89;
const MIN_DISTANCE = 6;
const MAX_DISTANCE = 60;

// Форматирование числа: без -0, без хвостовых нулей, десятичная точка.
export function formatNumber(value, digits = 3) {
  if (!Number.isFinite(value)) return String(value);
  const factor = 10 ** digits;
  let rounded = Math.round(value * factor) / factor;
  if (Object.is(rounded, -0) || Math.abs(rounded) < 1e-12) rounded = 0;
  return String(rounded);
}

function validateVector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new RangeError(`Параметр ${name} должен быть массивом из трёх чисел`);
  }
  for (const component of value) {
    if (typeof component !== 'number' || !Number.isFinite(component)) {
      throw new RangeError(`Параметр ${name} должен состоять из конечных чисел`);
    }
  }
  return [value[0], value[1], value[2]];
}

function normalizeYaw(deg) {
  let normalized = ((deg + 180) % 360 + 360) % 360 - 180;
  if (normalized <= -180) normalized += 360;
  return normalized;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export class SceneModel {
  constructor(geometry = LETTER_B) {
    this.geometry = geometry;
    this.transform = {
      scale: [...DEFAULT_TRANSFORM.scale],
      translation: [...DEFAULT_TRANSFORM.translation],
      axis: [...DEFAULT_TRANSFORM.axis],
      point: [...DEFAULT_TRANSFORM.point],
      angleDeg: DEFAULT_TRANSFORM.angleDeg,
    };
    this.view = { ...DEFAULT_VIEW };
    this.showOriginal = false;
  }

  setTransformParams(partial) {
    if (!partial || typeof partial !== 'object') {
      throw new RangeError('Ожидается объект параметров преобразования');
    }
    const next = {
      scale: [...this.transform.scale],
      translation: [...this.transform.translation],
      axis: [...this.transform.axis],
      point: [...this.transform.point],
      angleDeg: this.transform.angleDeg,
    };
    if ('scale' in partial) next.scale = validateVector3(partial.scale, 'scale');
    if ('translation' in partial) next.translation = validateVector3(partial.translation, 'translation');
    if ('axis' in partial) {
      next.axis = validateVector3(partial.axis, 'axis');
      if (Math.hypot(...next.axis) <= 1e-9) {
        throw new RangeError('Ось вращения не может быть нулевой');
      }
    }
    if ('point' in partial) next.point = validateVector3(partial.point, 'point');
    if ('angleDeg' in partial) {
      if (typeof partial.angleDeg !== 'number' || !Number.isFinite(partial.angleDeg)) {
        throw new RangeError('Параметр angleDeg должен быть конечным числом');
      }
      next.angleDeg = partial.angleDeg;
    }
    this.transform = next;
    return this.snapshot();
  }

  setView(partial) {
    if (!partial || typeof partial !== 'object') {
      throw new RangeError('Ожидается объект параметров вида');
    }
    const next = { ...this.view };
    if ('yawDeg' in partial) {
      if (typeof partial.yawDeg !== 'number' || !Number.isFinite(partial.yawDeg)) {
        throw new RangeError('Параметр yawDeg должен быть конечным числом');
      }
      next.yawDeg = normalizeYaw(partial.yawDeg);
    }
    if ('pitchDeg' in partial) {
      if (typeof partial.pitchDeg !== 'number' || !Number.isFinite(partial.pitchDeg)) {
        throw new RangeError('Параметр pitchDeg должен быть конечным числом');
      }
      next.pitchDeg = clamp(partial.pitchDeg, MIN_PITCH, MAX_PITCH);
    }
    if ('cameraDistance' in partial) {
      if (typeof partial.cameraDistance !== 'number' || !Number.isFinite(partial.cameraDistance)) {
        throw new RangeError('Параметр cameraDistance должен быть конечным числом');
      }
      next.cameraDistance = clamp(partial.cameraDistance, MIN_DISTANCE, MAX_DISTANCE);
    }
    this.view = next;
    return this.snapshot();
  }

  setShowOriginal(flag) {
    this.showOriginal = Boolean(flag);
    return this.snapshot();
  }

  resetTransform() {
    this.transform = {
      scale: [...DEFAULT_TRANSFORM.scale],
      translation: [...DEFAULT_TRANSFORM.translation],
      axis: [...DEFAULT_TRANSFORM.axis],
      point: [...DEFAULT_TRANSFORM.point],
      angleDeg: DEFAULT_TRANSFORM.angleDeg,
    };
    return this.snapshot();
  }

  resetView() {
    this.view = { ...DEFAULT_VIEW };
    return this.snapshot();
  }

  snapshot() {
    const { scale, translation, axis, point, angleDeg } = this.transform;
    const {
      scaleMatrix,
      axisRotationMatrix,
      rotationMatrix,
      translationMatrix,
      final,
    } = buildTransform({ scale, translation, axis, point, angleDeg });

    const baseVertices = this.geometry.vertices;
    const transformedVertices = transformPoints(final, baseVertices);
    const edges = this.geometry.edges;

    const projections = {};
    const baseProjections = {};
    for (const planeId of Object.keys(PROJECTION_PLANE_MAP)) {
      projections[planeId] = orthographicProject(transformedVertices, planeId);
      baseProjections[planeId] = orthographicProject(baseVertices, planeId);
    }

    return {
      geometry: this.geometry,
      transform: {
        scale: [...scale],
        translation: [...translation],
        axis: [...axis],
        point: [...point],
        angleDeg,
      },
      matrices: {
        scale: scaleMatrix,
        axisRotation: axisRotationMatrix,
        rotation: rotationMatrix,
        translation: translationMatrix,
        final,
      },
      view: { ...this.view },
      showOriginal: this.showOriginal,
      baseVertices: baseVertices.map((vertex) => [...vertex]),
      transformedVertices,
      edges: edges.map((edge) => [...edge]),
      bounds: bounds3D(transformedVertices),
      baseBounds: bounds3D(baseVertices),
      projections,
      baseProjections,
      hasTransform: !isIdentity(final),
    };
  }
}

