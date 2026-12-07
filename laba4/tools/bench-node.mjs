import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arch, cpus, platform, release, totalmem } from 'node:os';

import { runBenchmark } from '../js/core/benchmark.js';
import { VirtualGrid } from '../js/core/virtualGrid.js';
import { RasterEngine } from '../js/core/rasterEngine.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ANALYSIS_DIR = join(ROOT, 'docs', 'analysis');

const COLORS = {
  stepwise: '#9a3412',
  dda: '#0e7490',
  bresenham: '#1d4ed8',
  wu: '#7c3aed',
  circle: '#b45309',
  grid: '#e5e7eb',
  axis: '#374151',
  text: '#1f2937',
  muted: '#6b7280',
  background: '#ffffff',
  panel: '#f8fafc',
};

const LINE_ORDER = ['stepwise', 'dda', 'bresenham', 'wu'];

function fmt(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function round(value, digits = 3) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pct(value, total) {
  if (!(total > 0)) return '0.0%';
  return `${((value / total) * 100).toFixed(1)}%`;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function niceCeil(value) {
  if (!(value > 0) || !Number.isFinite(value)) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const normalized = value / base;
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return nice * base;
}

function progressToStderr(progress) {
  const { phase, done, total, message } = progress;
  process.stderr.write(`[bench] ${phase} ${done}/${total}${message ? ` — ${message}` : ''}\n`);
}

function lineResultsById(result) {
  return Object.fromEntries(result.lines.map((item) => [item.id, item]));
}

function mainTable(result) {
  const byId = lineResultsById(result);
  const base = byId.bresenham.totalMs;
  const rows = result.lines.map((item) => [
    item.label,
    fmt(item.totalMs, 2),
    fmt(item.perPrimitiveUs, 3),
    String(item.pixels),
    fmt(item.pixelsPerPrimitive, 2),
    base > 0 ? `${fmt(item.totalMs / base, 2)}×` : '—',
  ]);
  return [
    `| Алгоритм | Всего, мс | мкс/примитив | Пикселей | Пикс./примитив | К Брезенхему |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function circleTable(result) {
  return [
    `| Алгоритм | Всего, мс | мкс/примитив | Пикселей | Пикс./примитив | Средний радиус |`,
    `| --- | ---: | ---: | ---: | ---: | ---: |`,
    ...result.circles.map((item) => (
      `| ${item.label} | ${fmt(item.totalMs, 2)} | ${fmt(item.perPrimitiveUs, 3)} | ${item.pixels} | ${fmt(item.pixels / Math.max(1, result.config.circleCount), 2)} | ${fmt(item.meanRadius, 2)} |`
    )),
  ].join('\n');
}

function countSeriesTable(result) {
  const header = ['Количество', ...LINE_ORDER.map((id) => {
    const item = result.lines.find((line) => line.id === id);
    return `${item ? item.label : id}, мс`;
  })];
  const separator = ['---:', ...LINE_ORDER.map(() => '---:')];
  const rows = result.countSeries.counts.map((count, index) => [
    String(count),
    ...LINE_ORDER.map((id) => fmt(result.countSeries.lines[id][index], 2)),
  ]);
  return [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function lengthSeriesTable(result) {
  const header = ['Длина, px', ...LINE_ORDER.map((id) => {
    const item = result.lines.find((line) => line.id === id);
    return `${item ? item.label : id}, мс`;
  })];
  const separator = ['---:', ...LINE_ORDER.map(() => '---:')];
  const rows = result.lengthSeries.lengths.map((length, index) => [
    String(length),
    ...LINE_ORDER.map((id) => fmt(result.lengthSeries.lines[id][index], 2)),
  ]);
  return [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

function circleSeriesTable(result) {
  return [
    `| Количество | Время, мс |`,
    `| ---: | ---: |`,
    ...result.config.circleCounts.map((count, index) => (
      `| ${count} | ${fmt(result.countSeries.circles[index], 2)} |`
    )),
  ].join('\n');
}

function octantTable(result) {
  const total = result.octants.reduce((sum, value) => sum + value, 0);
  return [
    `| Октант | Линий | Доля |`,
    `| ---: | ---: | ---: |`,
    ...result.octants.map((count, index) => `| ${index} | ${count} | ${pct(count, total)} |`),
  ].join('\n');
}

function buildResultsMd(result, environment, elapsedMs) {
  const byId = lineResultsById(result);
  const bres = byId.bresenham.totalMs;
  const dda = byId.dda.totalMs;
  const wu = byId.wu.totalMs;
  const stepwise = byId.stepwise.totalMs;

  return `# Бенчмарк растровых алгоритмов (лабораторная работа 4)

## Методика

- Виртуальный растр ${result.config.width}×${result.config.height}, \`Float32Array\`, интенсивность 0…1.
- Основной набор: ${result.config.lineCount.toLocaleString('ru-RU')} отрезков и ${result.config.circleCount.toLocaleString('ru-RU')} окружностей.
- Время снимается \`performance.now()\` (fallback — \`Date.now()\`); для основного набора берётся медиана из ${result.config.repetitions} прогонов.
- Очистка растра и подсчёт пикселей выполняются вне измеряемого интервала; перед основным набором — прогрев.
- Отрезки — «веер» вокруг центра сетки, длина 12…320 px, все 8 октантов; окружности — случайные центры и радиусы 1…200.
- Серии по количеству и длине выполняются по одному замеру на точку; ГПСЧ детерминированный (seed = 0x${(result.config.seed >>> 0).toString(16)}).
- Один и тот же растр переиспользуется для всех примитивов; наложение штрихов хранит максимум интенсивности, поэтому \`pixels\` — число уникальных закрашенных пикселей.

## Основная таблица: линии (${result.config.lineCount.toLocaleString('ru-RU')})

${mainTable(result)}

## Основная таблица: окружности (${result.config.circleCount.toLocaleString('ru-RU')})

${circleTable(result)}

## Серия по количеству линий

${countSeriesTable(result)}

## Серия по длине линий (${result.config.lengthCount.toLocaleString('ru-RU')} линий на точку)

${lengthSeriesTable(result)}

## Серия по количеству окружностей

${circleSeriesTable(result)}

## Распределение по октантам

${octantTable(result)}

Все 8 октантов покрыты: ${result.meta.octantsCovered}/8.

## Сводные отношения

- Брезенхем: ${fmt(bres, 2)} мс, ${fmt(byId.bresenham.perPrimitiveUs, 3)} мкс/линия.
- ЦДА / Брезенхем: ${fmt(dda / bres, 2)}×.
- Пошаговый / Брезенхем: ${fmt(stepwise / bres, 2)}×.
- Ву / Брезенхем: ${fmt(wu / bres, 2)}×.
- Окружность: ${fmt(result.circles[0].totalMs, 2)} мс, ${fmt(result.circles[0].perPrimitiveUs, 3)} мкс/окружность.

## Машина и окружение

- Node.js: ${environment.node}
- Платформа: ${environment.platform} ${environment.release}, ${environment.arch}
- Процессор: ${environment.cpu}, ядер: ${environment.cores}
- Память: ${environment.memoryGb} ГБ
- Дата: ${environment.date}
- Полный прогон инструмента: ${fmt(elapsedMs, 1)} мс.

Числа зависят от машины, загрузки и JIT-прогрева; сравнивать имеет смысл отношения и порядок величин.
`;
}

function buildSummaryMd(result) {
  const byId = lineResultsById(result);
  const bres = byId.bresenham;
  const dda = byId.dda;
  const wu = byId.wu;
  const stepwise = byId.stepwise;
  const circle = result.circles[0];
  const counts = result.countSeries.counts;
  const bresSeries = result.countSeries.lines.bresenham;
  const lengths = result.lengthSeries.lengths;
  const bresLengths = result.lengthSeries.lines.bresenham;
  const minOctant = Math.min(...result.octants);
  const maxOctant = Math.max(...result.octants);
  const scaleRatio = bresSeries[0] > 0
    ? bresSeries[bresSeries.length - 1] / bresSeries[0]
    : 0;
  const countRatio = counts[counts.length - 1] / counts[0];
  const lengthRatio = bresLengths[bresLengths.length - 1] / Math.max(1e-9, bresLengths[0]);
  const lengthScale = lengths[lengths.length - 1] / lengths[0];

  return `# Краткие выводы

- На ${result.config.lineCount.toLocaleString('ru-RU')} линиях Брезенхем занял **${fmt(bres.totalMs, 2)} мс** (${fmt(bres.perPrimitiveUs, 3)} мкс/линия); это базовая целочисленная точка отсчёта.
- ЦДА занял **${fmt(dda.totalMs, 2)} мс** — **${fmt(dda.totalMs / bres.totalMs, 2)}×** к Брезенхему. ${dda.totalMs >= bres.totalMs
    ? 'Вещественные приращения и \`Math.round\` дороже целочисленных переходов, как и ожидалось.'
    : 'На этой машине ЦДА оказался быстрее: ветвления Брезенхема на ничьих и разброс направлений стоят дороже двух \`Math.round\`; это честно зафиксированный фактический результат.'}
- Пошаговый алгоритм занял **${fmt(stepwise.totalMs, 2)} мс** — **${fmt(stepwise.totalMs / bres.totalMs, 2)}×** к Брезенхему. ${stepwise.totalMs >= bres.totalMs
    ? 'Прямое вычисление координаты по уравнению прямой проигрывает инкрементальному целочисленному варианту.'
    : 'Прямое вычисление по уравнению прямой на этой машине обогнало Брезенхем; вклад вносит предсказуемая арифметика без ветвлений.'}
- Сглаженная линия Ву заняла **${fmt(wu.totalMs, 2)} мс** — **${fmt(wu.totalMs / bres.totalMs, 2)}×** к Брезенхему; overhead ожидаем: на внутренний шаг выводятся два пикселя и вычисляется дробная часть.
- Окружность Брезенхема: **${fmt(circle.totalMs, 2)} мс** на ${result.config.circleCount.toLocaleString('ru-RU')} окружностей, **${fmt(circle.perPrimitiveUs, 3)} мкс/окружность**, средний радиус ${fmt(circle.meanRadius, 2)} px.
- Покрыты все 8 октантов: минимум **${minOctant}**, максимум **${maxOctant}** линий на октант в основном наборе.
- При росте числа линий с ${counts[0].toLocaleString('ru-RU')} до ${counts[counts.length - 1].toLocaleString('ru-RU')} (в ${fmt(countRatio, 1)}×) время Брезенхема выросло в **${fmt(scaleRatio, 1)}×**.
- При росте длины с ${lengths[0]} до ${lengths[lengths.length - 1]} px (в ${fmt(lengthScale, 1)}×) время Брезенхема на фиксированном количестве линий выросло в **${fmt(lengthRatio, 1)}×**.
- Пиксельная ёмкость растра учитывает наложения через максимум интенсивности, поэтому \`pixels\` — уникальные закрашенные пиксели, а не суммарное число шагов.
- Все замеры детерминированы по seed; абсолютные миллисекунды зависят от машины, отношения устойчивее.
`;
}

/**
 * Линейный график без внешних зависимостей.
 * @param {object} config
 * @returns {string}
 */
function lineChartSvg({ title, xLabel, yLabel, xValues, series, yDigits = 2, xDigits = 0 }) {
  const width = 940;
  const height = 440;
  const margin = { top: 72, right: 210, bottom: 78, left: 82 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const left = margin.left;
  const top = margin.top;
  const right = left + plotWidth;
  const bottom = top + plotHeight;

  const allY = series.flatMap((item) => item.values).filter(Number.isFinite);
  const yMax = niceCeil(Math.max(0.001, ...allY));
  const xMin = Math.min(...xValues);
  const xMax = Math.max(...xValues);
  const xPad = xMin === xMax ? 1 : (xMax - xMin) * 0.03;
  const lo = xMin - xPad;
  const hi = xMax + xPad;

  const sx = (value) => left + ((value - lo) / (hi - lo)) * plotWidth;
  const sy = (value) => bottom - (value / yMax) * plotHeight;

  const yTicks = 5;
  const ySteps = Array.from({ length: yTicks + 1 }, (_, index) => (yMax / yTicks) * index);
  const xSteps = xValues.length <= 8
    ? xValues
    : Array.from({ length: 6 }, (_, index) => xMin + ((xMax - xMin) / 5) * index);

  const grid = [
    ...ySteps.map((value) => `<line x1="${left}" y1="${sy(value)}" x2="${right}" y2="${sy(value)}" stroke="${COLORS.grid}" stroke-width="1"/>`),
    ...ySteps.map((value) => `<text x="${left - 10}" y="${sy(value) + 4}" text-anchor="end" font-size="12" fill="${COLORS.muted}">${escapeXml(value.toFixed(yDigits))}</text>`),
    ...xSteps.map((value) => `<line x1="${sx(value)}" y1="${top}" x2="${sx(value)}" y2="${bottom}" stroke="${COLORS.grid}" stroke-width="1"/>`),
    ...xSteps.map((value) => `<text x="${sx(value)}" y="${bottom + 24}" text-anchor="middle" font-size="12" fill="${COLORS.muted}">${escapeXml(Number(value).toFixed(xDigits))}</text>`),
  ].join('\n');

  const paths = series.map((item) => {
    const color = COLORS[item.id] || COLORS.text;
    const points = item.values.map((value, index) => `${sx(xValues[index])},${sy(value)}`).join(' ');
    const dots = item.values.map((value, index) => (
      `<circle cx="${sx(xValues[index])}" cy="${sy(value)}" r="4" fill="${color}"/>`
    )).join('');
    return `<g>
  <polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
  ${dots}
</g>`;
  }).join('\n');

  const legend = series.map((item, index) => {
    const color = COLORS[item.id] || COLORS.text;
    const y = top + 10 + index * 30;
    return `<g>
  <line x1="${right + 24}" y1="${y}" x2="${right + 56}" y2="${y}" stroke="${color}" stroke-width="3"/>
  <circle cx="${right + 40}" cy="${y}" r="4" fill="${color}"/>
  <text x="${right + 66}" y="${y + 5}" font-size="13" fill="${COLORS.text}">${escapeXml(item.label)}</text>
</g>`;
  }).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<rect width="${width}" height="${height}" fill="${COLORS.background}"/>
<rect x="${left}" y="${top}" width="${plotWidth}" height="${plotHeight}" fill="${COLORS.panel}" stroke="${COLORS.grid}"/>
<text x="${left}" y="34" font-size="20" font-weight="700" fill="${COLORS.text}">${escapeXml(title)}</text>
<text x="${left}" y="56" font-size="13" fill="${COLORS.muted}">Все замеры — миллисекунды; меньше — лучше.</text>
${grid}
<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="${COLORS.axis}" stroke-width="1.6"/>
<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="${COLORS.axis}" stroke-width="1.6"/>
<text x="${left + plotWidth / 2}" y="${height - 22}" text-anchor="middle" font-size="14" fill="${COLORS.text}">${escapeXml(xLabel)}</text>
<text transform="translate(24 ${top + plotHeight / 2}) rotate(-90)" text-anchor="middle" font-size="14" fill="${COLORS.text}">${escapeXml(yLabel)}</text>
${paths}
${legend}
</svg>
`;
}

/**
 * Столбчатая диаграмма.
 * @param {object} config
 * @returns {string}
 */
function barChartSvg({ title, xLabel, yLabel, labels, values, colors }) {
  const width = 900;
  const height = 440;
  const margin = { top: 74, right: 60, bottom: 88, left: 82 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const left = margin.left;
  const top = margin.top;
  const bottom = top + plotHeight;
  const right = left + plotWidth;
  const yMax = niceCeil(Math.max(0.001, ...values));
  const sy = (value) => bottom - (value / yMax) * plotHeight;
  const slot = plotWidth / values.length;
  const barWidth = Math.min(110, slot * 0.56);
  const yTicks = 5;

  const grid = Array.from({ length: yTicks + 1 }, (_, index) => {
    const value = (yMax / yTicks) * index;
    return `<line x1="${left}" y1="${sy(value)}" x2="${right}" y2="${sy(value)}" stroke="${COLORS.grid}" stroke-width="1"/>
<text x="${left - 10}" y="${sy(value) + 4}" text-anchor="end" font-size="12" fill="${COLORS.muted}">${escapeXml(value.toFixed(2))}</text>`;
  }).join('\n');

  const bars = values.map((value, index) => {
    const center = left + slot * (index + 0.5);
    const x = center - barWidth / 2;
    const y = sy(value);
    const color = colors[index] || COLORS.bresenham;
    return `<g>
  <rect x="${x}" y="${y}" width="${barWidth}" height="${bottom - y}" rx="4" fill="${color}" opacity="0.88"/>
  <text x="${center}" y="${y - 10}" text-anchor="middle" font-size="13" font-weight="600" fill="${COLORS.text}">${escapeXml(value.toFixed(2))}</text>
  <text x="${center}" y="${bottom + 26}" text-anchor="middle" font-size="13" fill="${COLORS.text}">${escapeXml(labels[index])}</text>
</g>`;
  }).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<rect width="${width}" height="${height}" fill="${COLORS.background}"/>
<rect x="${left}" y="${top}" width="${plotWidth}" height="${plotHeight}" fill="${COLORS.panel}" stroke="${COLORS.grid}"/>
<text x="${left}" y="34" font-size="20" font-weight="700" fill="${COLORS.text}">${escapeXml(title)}</text>
<text x="${left}" y="56" font-size="13" fill="${COLORS.muted}">Суммарное время генерации; меньше — лучше.</text>
${grid}
<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="${COLORS.axis}" stroke-width="1.6"/>
<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="${COLORS.axis}" stroke-width="1.6"/>
${bars}
<text x="${left + plotWidth / 2}" y="${height - 22}" text-anchor="middle" font-size="14" fill="${COLORS.text}">${escapeXml(xLabel)}</text>
<text transform="translate(24 ${top + plotHeight / 2}) rotate(-90)" text-anchor="middle" font-size="14" fill="${COLORS.text}">${escapeXml(yLabel)}</text>
</svg>
`;
}

/**
 * Пример растра: сетка, оси, подписи и пиксели, полученные движком.
 * @param {object} config
 * @returns {string}
 */
function rasterExampleSvg({ title, subtitle, points, minX, maxX, minY, maxY, color }) {
  const columns = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const cell = Math.max(20, Math.min(42, Math.floor(760 / Math.max(columns, rows))));
  const left = 82;
  const top = 92;
  const width = left + columns * cell + 54;
  const height = top + rows * cell + 78;

  const sx = (x) => left + (x - minX) * cell;
  const sy = (y) => top + (maxY - y) * cell;
  const tickStep = cell >= 32 ? 1 : cell >= 24 ? 2 : 5;

  const grid = [];
  for (let x = minX; x <= maxX; x += 1) {
    const px = sx(x);
    grid.push(`<line x1="${px}" y1="${top}" x2="${px}" y2="${top + rows * cell}" stroke="${COLORS.grid}" stroke-width="1"/>`);
    if (x % tickStep === 0 || x === 0) {
      grid.push(`<text x="${px + cell / 2}" y="${top + rows * cell + 20}" text-anchor="middle" font-size="12" fill="${COLORS.muted}">${x}</text>`);
    }
  }
  for (let y = minY; y <= maxY; y += 1) {
    const py = sy(y);
    grid.push(`<line x1="${left}" y1="${py}" x2="${left + columns * cell}" y2="${py}" stroke="${COLORS.grid}" stroke-width="1"/>`);
    if (y % tickStep === 0 || y === 0) {
      grid.push(`<text x="${left - 10}" y="${py + cell / 2 + 4}" text-anchor="end" font-size="12" fill="${COLORS.muted}">${y}</text>`);
    }
  }

  const axes = [];
  if (minX <= 0 && maxX >= 0) {
    axes.push(`<line x1="${sx(0)}" y1="${top}" x2="${sx(0)}" y2="${top + rows * cell}" stroke="${COLORS.axis}" stroke-width="2"/>`);
  }
  if (minY <= 0 && maxY >= 0) {
    axes.push(`<line x1="${left}" y1="${sy(0)}" x2="${left + columns * cell}" y2="${sy(0)}" stroke="${COLORS.axis}" stroke-width="2"/>`);
  }

  const pixels = points.map(([x, y]) => (
    `<rect x="${sx(x) + 2}" y="${sy(y) + 2}" width="${cell - 4}" height="${cell - 4}" rx="2" fill="${color}" opacity="0.92"/>`
  )).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<rect width="${width}" height="${height}" fill="${COLORS.background}"/>
<text x="${left}" y="36" font-size="20" font-weight="700" fill="${COLORS.text}">${escapeXml(title)}</text>
<text x="${left}" y="58" font-size="13" fill="${COLORS.muted}">${escapeXml(subtitle)}</text>
<rect x="${left}" y="${top}" width="${columns * cell}" height="${rows * cell}" fill="${COLORS.panel}" stroke="${COLORS.grid}"/>
${grid.join('\n')}
${axes.join('\n')}
${pixels}
<text x="${left + columns * cell + 12}" y="${sy(0) + 4}" font-size="13" fill="${COLORS.text}">x</text>
<text x="${sx(0) + 8}" y="${top - 10}" font-size="13" fill="${COLORS.text}">y</text>
<text x="${left}" y="${height - 22}" font-size="13" fill="${COLORS.muted}">Закрашенные клетки — пиксели, реально выведенные движком.</text>
</svg>
`;
}

function collectExampleLine() {
  const minX = -8;
  const maxX = 11;
  const minY = -3;
  const maxY = 7;
  const grid = new VirtualGrid(maxX - minX + 1, maxY - minY + 1);
  const result = RasterEngine.bresenhamLine(grid, -6 - minX, 0 - minY, 9 - minX, 4 - minY);
  const points = [];
  grid.forEachFilled((x, y) => points.push([x + minX, y + minY]));
  return { points, minX, maxX, minY, maxY, result };
}

function collectExampleCircle() {
  const minX = -11;
  const maxX = 11;
  const minY = -11;
  const maxY = 11;
  const grid = new VirtualGrid(maxX - minX + 1, maxY - minY + 1);
  const result = RasterEngine.bresenhamCircle(grid, -minX, -minY, 9);
  const points = [];
  grid.forEachFilled((x, y) => points.push([x + minX, y + minY]));
  return { points, minX, maxX, minY, maxY, result };
}

function main() {
  mkdirSync(ANALYSIS_DIR, { recursive: true });

  const startedAt = Date.now();
  const result = runBenchmark({ repetitions: 3 }, { onProgress: progressToStderr });
  const elapsedMs = Date.now() - startedAt;

  const environment = {
    node: process.version,
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0] ? cpus()[0].model : 'unknown',
    cores: cpus().length,
    release: release(),
    memoryGb: round(totalmem() / (1024 ** 3), 1),
    date: new Date().toISOString(),
  };

  writeFileSync(
    join(ANALYSIS_DIR, 'results.json'),
    `${JSON.stringify({ environment, result }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(join(ANALYSIS_DIR, 'results.md'), buildResultsMd(result, environment, elapsedMs), 'utf8');
  writeFileSync(join(ANALYSIS_DIR, 'summary.md'), buildSummaryMd(result), 'utf8');

  const lineSeries = LINE_ORDER.map((id) => {
    const item = result.lines.find((line) => line.id === id);
    return { id, label: item ? item.label : id, values: result.countSeries.lines[id] };
  });
  writeFileSync(
    join(ANALYSIS_DIR, 'bench-lines-count.svg'),
    lineChartSvg({
      title: 'Линии: время от количества примитивов',
      xLabel: 'Количество линий',
      yLabel: 'Время, мс',
      xValues: result.countSeries.counts,
      series: lineSeries,
    }),
    'utf8',
  );

  const lengthSeries = LINE_ORDER.map((id) => {
    const item = result.lines.find((line) => line.id === id);
    return { id, label: item ? item.label : id, values: result.lengthSeries.lines[id] };
  });
  writeFileSync(
    join(ANALYSIS_DIR, 'bench-lines-length.svg'),
    lineChartSvg({
      title: 'Линии: время от длины при фиксированном количестве',
      xLabel: 'Длина линии, px',
      yLabel: 'Время, мс',
      xValues: result.lengthSeries.lengths,
      series: lengthSeries,
    }),
    'utf8',
  );

  writeFileSync(
    join(ANALYSIS_DIR, 'bench-circles-count.svg'),
    lineChartSvg({
      title: 'Окружности: время от количества',
      xLabel: 'Количество окружностей',
      yLabel: 'Время, мс',
      xValues: result.config.circleCounts,
      series: [{
        id: 'circle',
        label: result.circles[0].label,
        values: result.countSeries.circles,
      }],
    }),
    'utf8',
  );

  writeFileSync(
    join(ANALYSIS_DIR, 'bench-bar.svg'),
    barChartSvg({
      title: `100 000 линий: суммарное время`,
      xLabel: 'Алгоритм',
      yLabel: 'Время, мс',
      labels: result.lines.map((item) => item.label),
      values: result.lines.map((item) => item.totalMs),
      colors: result.lines.map((item) => COLORS[item.id]),
    }),
    'utf8',
  );

  const lineExample = collectExampleLine();
  writeFileSync(
    join(ANALYSIS_DIR, 'example-line.svg'),
    rasterExampleSvg({
      title: 'Пример линии Брезенхема: (-6, 0) → (9, 4)',
      subtitle: `Точек: ${lineExample.points.length}; целочисленный обобщённый Брезенхем.`,
      points: lineExample.points,
      minX: lineExample.minX,
      maxX: lineExample.maxX,
      minY: lineExample.minY,
      maxY: lineExample.maxY,
      color: COLORS.bresenham,
    }),
    'utf8',
  );

  const circleExample = collectExampleCircle();
  writeFileSync(
    join(ANALYSIS_DIR, 'example-circle.svg'),
    rasterExampleSvg({
      title: 'Пример окружности Брезенхема: центр (0, 0), r = 9',
      subtitle: `Точек на растре: ${circleExample.points.length}; восемь симметричных отражений.`,
      points: circleExample.points,
      minX: circleExample.minX,
      maxX: circleExample.maxX,
      minY: circleExample.minY,
      maxY: circleExample.maxY,
      color: COLORS.circle,
    }),
    'utf8',
  );

  process.stderr.write(`\nГотово за ${fmt(elapsedMs, 1)} мс. Файлы записаны в ${ANALYSIS_DIR}\n`);
}

main();
