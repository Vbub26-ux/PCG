/**
 * Ограничивает значение диапазоном [0, 1].
 * Нечисловые значения приводятся к 0.
 *
 * @param {number} value исходная интенсивность
 * @returns {number} значение в диапазоне [0, 1]
 */
export function clamp01(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

/**
 * @typedef {Object} IRasterTarget
 * @property {(x: number, y: number, intensity: number) => void} setPixel
 */

/**
 * Проверяет, что объект пригоден в качестве растровой цели.
 * Цель обязана иметь метод setPixel(x, y, intensity).
 *
 * @param {unknown} target проверяемый объект
 * @returns {void}
 * @throws {TypeError} если контракт IRasterTarget не выполнен
 */
export function assertRasterTarget(target) {
  if (!target || typeof target.setPixel !== 'function') {
    throw new TypeError('raster target must provide setPixel(x, y, intensity)');
  }
}
