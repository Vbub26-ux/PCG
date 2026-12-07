import { clamp01 } from './rasterTarget.js';

/**
 * Виртуальный монохромный растр.
 *
 * Каждая ячейка хранит интенсивность [0, 1] в Float32Array. Наложение
 * штрихов не стирает более сильную компоненту: сохраняется максимум
 * интенсивностей. Это важно для сглаженных линий Ву и пересекающихся
 * примитивов.
 */
export class VirtualGrid {
  /**
   * @param {number} width ширина в пикселях (целое >= 1)
   * @param {number} height высота в пикселях (целое >= 1)
   */
  constructor(width, height) {
    if (!Number.isInteger(width) || width < 1) {
      throw new RangeError('width must be an integer >= 1');
    }
    if (!Number.isInteger(height) || height < 1) {
      throw new RangeError('height must be an integer >= 1');
    }
    this.width = width;
    this.height = height;
    /** @type {Float32Array} */
    this.data = new Float32Array(width * height);
  }

  /**
   * Записывает интенсивность в целочисленную растровую координату.
   * Координаты вне растра игнорируются, интенсивность ограничивается
   * диапазоном [0, 1], хранится максимум из старого и нового значений.
   *
   * @param {number} x
   * @param {number} y
   * @param {number} [intensity=1]
   * @returns {void}
   */
  setPixel(x, y, intensity = 1) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const value = clamp01(intensity);
    if (value <= 0) return;
    const index = y * this.width + x;
    const previous = this.data[index];
    if (value > previous) this.data[index] = value;
  }

  /**
   * @param {number} x
   * @param {number} y
   * @returns {number} интенсивность или 0 вне растра
   */
  getPixel(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return 0;
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.data[y * this.width + x];
  }

  /**
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  isFilled(x, y) {
    return this.getPixel(x, y) > 0;
  }

  /**
   * @param {number} [value=0] интенсивность заполнения (ограничивается [0, 1])
   * @returns {void}
   */
  clear(value = 0) {
    this.data.fill(clamp01(value));
  }

  /**
   * @returns {VirtualGrid} независимая копия растра
   */
  clone() {
    const copy = new VirtualGrid(this.width, this.height);
    copy.data.set(this.data);
    return copy;
  }

  /**
   * @returns {number} количество пикселей с интенсивностью > 0
   */
  countFilled() {
    const data = this.data;
    let count = 0;
    for (let i = 0; i < data.length; i += 1) {
      if (data[i] > 0) count += 1;
    }
    return count;
  }

  /**
   * Обходит заполненные пиксели в порядке строк.
   *
   * @param {(x: number, y: number, intensity: number) => void} callback
   * @returns {void}
   */
  forEachFilled(callback) {
    const { width, height, data } = this;
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const value = data[row + x];
        if (value > 0) callback(x, y, value);
      }
    }
  }

  /**
   * Возвращает матрицу интенсивностей по строкам.
   *
   * @returns {number[][]}
   */
  toRows() {
    const rows = [];
    for (let y = 0; y < this.height; y += 1) {
      const row = new Array(this.width);
      const offset = y * this.width;
      for (let x = 0; x < this.width; x += 1) {
        row[x] = this.data[offset + x];
      }
      rows.push(row);
    }
    return rows;
  }
}
