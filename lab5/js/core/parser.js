import { isFiniteNumber } from './epsilon.js';
import { normalizeRect } from './aabb.js';

/**
 * Удаляет комментарий из строки. Поддерживаются `#` и `//`.
 *
 * @param {string} line
 * @returns {string}
 */
function stripComment(line) {
  let cut = line.length;
  const hash = line.indexOf('#');
  if (hash >= 0) cut = Math.min(cut, hash);
  const slash = line.indexOf('//');
  if (slash >= 0) cut = Math.min(cut, slash);
  return line.slice(0, cut);
}

/**
 * Читает число из токена и проверяет его конечность.
 *
 * @param {{text: string, line: number}} token
 * @param {string} label
 * @returns {number}
 * @throws {Error} если токен не является конечным числом
 */
function readNumber(token, label) {
  const value = Number(token.text);
  if (!Number.isFinite(value)) {
    throw new Error(`Строка ${token.line}: ${label} должно быть числом, получено "${token.text}"`);
  }
  return value;
}

/**
 * Разбирает входной формат лабораторной работы:
 *
 * ```
 * n
 * x1 y1 x2 y2
 * ...
 * minX minY maxX maxY
 * ```
 *
 * Поддерживаются комментарии `#` и `//`, пустые строки и произвольные
 * пробелы. Порядок чисел важен, но привязка к строкам не требуется.
 *
 * @param {string} text
 * @returns {{segments: Array<{x1:number,y1:number,x2:number,y2:number}>, rect: {minX:number,minY:number,maxX:number,maxY:number}, warnings: string[]}}
 * @throws {Error} при некорректном количестве отрезков, нечисловом токене или лишних данных
 */
export function parseInput(text) {
  const source = typeof text === 'string' ? text : String(text ?? '');
  const lines = source.split(/\r?\n/);
  const tokens = [];

  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripComment(lines[i]).trim();
    if (!cleaned) continue;
    const parts = cleaned.split(/\s+/);
    for (let j = 0; j < parts.length; j += 1) {
      tokens.push({ text: parts[j], line: i + 1 });
    }
  }

  if (tokens.length === 0) {
    throw new Error('Входные данные пусты: ожидалось число отрезков и прямоугольник');
  }

  const first = tokens[0];
  const count = Number(first.text);
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`Строка ${first.line}: ожидалось целое неотрицательное число отрезков, получено "${first.text}"`);
  }

  const expected = 1 + count * 4 + 4;
  if (tokens.length < expected) {
    const lastLine = tokens[tokens.length - 1].line;
    throw new Error(`Недостаточно данных: при n = ${count} ожидалось ${expected} чисел, найдено ${tokens.length} (до строки ${lastLine})`);
  }
  if (tokens.length > expected) {
    const extra = tokens[expected];
    throw new Error(`Строка ${extra.line}: лишние данные после прямоугольника ("${extra.text}")`);
  }

  const segments = [];
  let index = 1;
  for (let i = 0; i < count; i += 1) {
    const x1 = readNumber(tokens[index], `x1 отрезка ${i + 1}`);
    index += 1;
    const y1 = readNumber(tokens[index], `y1 отрезка ${i + 1}`);
    index += 1;
    const x2 = readNumber(tokens[index], `x2 отрезка ${i + 1}`);
    index += 1;
    const y2 = readNumber(tokens[index], `y2 отрезка ${i + 1}`);
    index += 1;
    segments.push({ x1, y1, x2, y2 });
  }

  const minX = readNumber(tokens[index], 'minX прямоугольника');
  index += 1;
  const minY = readNumber(tokens[index], 'minY прямоугольника');
  index += 1;
  const maxX = readNumber(tokens[index], 'maxX прямоугольника');
  index += 1;
  const maxY = readNumber(tokens[index], 'maxY прямоугольника');

  const warnings = [];
  if (minX > maxX || minY > maxY) {
    warnings.push('Границы прямоугольника были перепутаны и нормализованы.');
  }
  const rect = normalizeRect({ minX, minY, maxX, maxY });

  return { segments, rect, warnings };
}

/**
 * Сериализует данные обратно во входной формат.
 *
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @returns {string}
 * @throws {TypeError} если координаты отрезка или прямоугольника некорректны
 */
export function serializeInput(segments, rect) {
  const list = Array.isArray(segments) ? segments : [];
  const normalized = normalizeRect(rect);
  const lines = [String(list.length)];

  for (let i = 0; i < list.length; i += 1) {
    const seg = list[i];
    if (!seg || !isFiniteNumber(seg.x1) || !isFiniteNumber(seg.y1)
      || !isFiniteNumber(seg.x2) || !isFiniteNumber(seg.y2)) {
      throw new TypeError(`segment ${i} must contain finite x1, y1, x2, y2`);
    }
    lines.push(`${seg.x1} ${seg.y1} ${seg.x2} ${seg.y2}`);
  }

  lines.push(`${normalized.minX} ${normalized.minY} ${normalized.maxX} ${normalized.maxY}`);
  return `${lines.join('\n')}\n`;
}
