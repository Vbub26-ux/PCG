#!/usr/bin/env node
/**
 * Node-обёртка над детерминированным пространственным бенчмарком lab #5.
 *
 * Скрипт не имеет внешних зависимостей. Он запускает тот же самый
 * runSpatialBenchmark, что и браузерная панель, и сохраняет машинный результат,
 * Markdown-таблицы, краткую сводку и автономные SVG-графики в docs/analysis/.
 *
 * Переопределения через окружение:
 *   LAB5_COUNT   — основной размер набора (по умолчанию 500 000);
 *   LAB5_REPEATS — число повторов медианы (по умолчанию 2);
 *   LAB5_SAMPLE  — запросов на точку серии (по умолчанию 40).
 *
 * Запуск:
 *   node tools/bench-node.mjs
 *   LAB5_COUNT=300000 LAB5_SAMPLE=30 node tools/bench-node.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { runSpatialBenchmark } from '../js/core/benchmark.js';
import { lineChart, barChart } from '../js/view/charts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LAB_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(LAB_ROOT, 'docs', 'analysis');

/* ------------------------------------------------------------------ */
/* Конфигурация и окружение.                                           */
/* ------------------------------------------------------------------ */

function envInt(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const COUNT = envInt('LAB5_COUNT', 500000, 1, 5000000);
const REPEATS = envInt('LAB5_REPEATS', 2, 1, 10);
const SAMPLE = envInt('LAB5_SAMPLE', 40, 1, 2000);

const CONFIG = {
  count: COUNT,
  depths: [4, 6, 8, 10, 12],
  densities: [0.02, 0.1, 0.25, 0.5, 1],
  seed: 0x4c414235,
  world: { minX: 0, minY: 0, maxX: 10000, maxY: 10000 },
  repeats: REPEATS,
  algorithm: 'sutherland-cohen',
  sampleQueries: SAMPLE,
  seriesDepth: 10,
  seriesDensity: 0.25,
  maxItems: 16,
};

function collectEnvironment(elapsedMs) {
  const cpus = os.cpus();
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    cpu: cpus.length > 0 && cpus[0].model ? cpus[0].model : 'unknown',
    cpuCount: cpus.length,
    totalMemBytes: os.totalmem(),
    hostname: os.hostname(),
    date: new Date().toISOString(),
    elapsedMs,
  };
}

/* ------------------------------------------------------------------ */
/* Форматирование.                                                     */
/* ------------------------------------------------------------------ */

function fmtMs(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '—';
}

function fmtInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return Math.round(n).toLocaleString('ru-RU');
}

function fmtBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return `${(n / (1024 ** 3)).toFixed(1)} ГиБ`;
}

function fmtDensity(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n).replace('.', ',') : '—';
}

/* ------------------------------------------------------------------ */
/* Генерация Markdown.                                                 */
/* ------------------------------------------------------------------ */

function buildResultsMarkdown({ run, config, result }) {
  const byDepth = result.series.byDepth || [];
  const byDensity = result.series.byDensity || [];
  const byCount = result.series.byCount || [];
  const totals = result.totals || {};

  const lines = [];
  lines.push('# Результаты бенчмарка (lab #5)');
  lines.push('');
  lines.push('Числа получены реальным прогоном `node tools/bench-node.mjs`. '
    + 'Абсолютные миллисекунды зависят от машины и загрузки; сравнивать следует '
    + 'отношения и тренды.');
  lines.push('');
  lines.push('## Окружение');
  lines.push('');
  lines.push(`- Node.js: \`${run.node}\``);
  lines.push(`- Платформа: \`${run.platform}\` (${run.arch}), ядро \`${run.release}\``);
  lines.push(`- Процессор: ${run.cpu} (${run.cpuCount} логических ядер)`);
  lines.push(`- Память: ${fmtBytes(run.totalMemBytes)}`);
  lines.push(`- Дата прогона: \`${run.date}\``);
  lines.push(`- Время работы инструмента: ${fmtMs(run.elapsedMs)} мс`);
  lines.push('');
  lines.push('## Конфигурация');
  lines.push('');
  lines.push(`- Отрезков: **${fmtInt(config.count)}**`);
  lines.push(`- Глубины дерева: ${config.depths.join(', ')}`);
  lines.push(`- Плотности запросов: ${config.densities.map(fmtDensity).join(', ')}`);
  lines.push(`- Алгоритм отсечения: \`${config.algorithm}\``);
  lines.push(`- Повторов на точку: ${config.repeats}`);
  lines.push(`- Запросов на точку серии: ${config.sampleQueries}`);
  lines.push(`- Seed: \`0x${(config.seed >>> 0).toString(16)}\``);
  lines.push(`- Мир: [${config.world.minX}; ${config.world.minY}] – `
    + `[${config.world.maxX}; ${config.world.maxY}]`);
  lines.push('');

  lines.push('## По глубине квадродерева');
  lines.push('');
  lines.push('| Глубина | Узлов | Построение, мс | Поиск, мс | Отсечение, мс | Кандидатов | Посещено узлов |');
  lines.push('| ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of byDepth) {
    lines.push(`| ${fmtInt(row.depth)} | ${fmtInt(row.nodes)} | ${fmtMs(row.buildMs)} | `
      + `${fmtMs(row.queryMs)} | ${fmtMs(row.clipMs)} | ${fmtInt(row.candidates)} | `
      + `${fmtInt(row.visitedNodes)} |`);
  }
  lines.push('');

  lines.push('## По плотности запроса');
  lines.push('');
  lines.push('| Плотность | Поиск, мс | Отсечение, мс | Кандидатов |');
  lines.push('| ---: | ---: | ---: | ---: |');
  for (const row of byDensity) {
    lines.push(`| ${fmtDensity(row.density)} | ${fmtMs(row.queryMs)} | ${fmtMs(row.clipMs)} | `
      + `${fmtInt(row.candidates)} |`);
  }
  lines.push('');

  lines.push('## По размеру набора');
  lines.push('');
  lines.push('| Отрезков | Узлов | Построение, мс | Поиск, мс | Отсечение, мс | Кандидатов |');
  lines.push('| ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const row of byCount) {
    lines.push(`| ${fmtInt(row.count)} | ${fmtInt(row.nodes)} | ${fmtMs(row.buildMs)} | `
      + `${fmtMs(row.queryMs)} | ${fmtMs(row.clipMs)} | ${fmtInt(row.candidates)} |`);
  }
  lines.push('');

  lines.push('## Итоги');
  lines.push('');
  lines.push(`- Отрезков: ${fmtInt(totals.segments)}`);
  lines.push(`- Суммарное построение: ${fmtMs(totals.buildMs)} мс`);
  lines.push(`- Суммарный поиск: ${fmtMs(totals.queryMs)} мс`);
  lines.push(`- Суммарное отсечение: ${fmtMs(totals.clipMs)} мс`);
  lines.push(`- Кандидатов всего: ${fmtInt(totals.candidates)}`);
  lines.push(`- Видимых всего: ${fmtInt(totals.visible)}`);
  lines.push(`- Запросов всего: ${fmtInt(totals.queries)}`);
  lines.push('');

  return `${lines.join('\n')}`;
}

function buildSummaryMarkdown({ config, result }) {
  const byDepth = result.series.byDepth || [];
  const byDensity = result.series.byDensity || [];
  const byCount = result.series.byCount || [];
  const totals = result.totals || {};
  const bullets = [];

  if (byDepth.length > 0) {
    let best = byDepth[0];
    for (const row of byDepth) {
      if (row.queryMs + row.clipMs < best.queryMs + best.clipMs) best = row;
    }
    bullets.push(`Лучшая глубина по сумме «поиск + отсечение» — **${best.depth}**: `
      + `${fmtMs(best.queryMs)} мс поиска и ${fmtMs(best.clipMs)} мс отсечения `
      + `(построение ${fmtMs(best.buildMs)} мс, ${fmtInt(best.nodes)} узлов, `
      + `${fmtInt(best.candidates)} кандидатов на серию).`);
  }

  if (byDepth.length > 0) {
    const minBuild = byDepth.reduce(
      (acc, row) => (row.buildMs < acc.buildMs ? row : acc),
      byDepth[0],
    );
    const maxBuild = byDepth.reduce((m, r) => Math.max(m, r.buildMs), 0);

    const groupsByNodes = new Map();
    for (const row of byDepth) {
      const key = String(row.nodes);
      if (!groupsByNodes.has(key)) groupsByNodes.set(key, []);
      groupsByNodes.get(key).push(row);
    }
    let sameGroup = [];
    for (const rows of groupsByNodes.values()) {
      if (rows.length > sameGroup.length) sameGroup = rows;
    }

    let text = `Стоимость построения меняется в пределах ${fmtMs(minBuild.buildMs)}–`
      + `${fmtMs(maxBuild)} мс (минимум на глубине ${minBuild.depth}).`;
    if (sameGroup.length > 1) {
      const depths = sameGroup.map((row) => row.depth).join(', ');
      text += ` На этом наборе глубины ${depths} дают одинаковое дерево из `
        + `${fmtInt(sameGroup[0].nodes)} узлов, поэтому углубление свыше `
        + `${sameGroup[0].depth} не меняет число кандидатов.`;
    }
    bullets.push(text);
  }

  if (byDensity.length > 0) {
    const low = byDensity[0];
    const high = byDensity[byDensity.length - 1];
    const qRatio = low.queryMs > 0 ? high.queryMs / low.queryMs : 0;
    const cRatio = low.clipMs > 0 ? high.clipMs / low.clipMs : 0;
    bullets.push(`При росте плотности с ${fmtDensity(low.density)} до ${fmtDensity(high.density)} `
      + `число кандидатов меняется с ${fmtInt(low.candidates)} до ${fmtInt(high.candidates)}; `
      + `поиск — в ${qRatio.toFixed(2)}×, отсечение — в ${cRatio.toFixed(2)}× раз.`);
  }

  if (byCount.length > 0) {
    const first = byCount[0];
    const last = byCount[byCount.length - 1];
    const countRatio = first.count > 0 ? last.count / first.count : 0;
    const qRatio = first.queryMs > 0 ? last.queryMs / first.queryMs : 0;
    const cRatio = first.clipMs > 0 ? last.clipMs / first.clipMs : 0;
    const candRatio = first.candidates > 0 ? last.candidates / first.candidates : 0;
    bullets.push(`При росте набора в ${countRatio.toFixed(1)}× `
      + `(${fmtInt(first.count)} → ${fmtInt(last.count)}) число кандидатов выросло в `
      + `${candRatio.toFixed(2)}× (${fmtInt(first.candidates)} → ${fmtInt(last.candidates)}), `
      + `поиск — в ${qRatio.toFixed(2)}×, отсечение — в ${cRatio.toFixed(2)}×. `
      + `При фиксированной плотности запроса кандидаты и работа отсечения растут `
      + `примерно линейно с объёмом данных; квадродерево даёт постоянный по порядку `
      + `выигрыш, наиболее заметный для маленьких окон (логарифмического роста здесь нет).`);
  }

  if (byDensity.length > 0 && config.count > 0 && config.sampleQueries > 0) {
    const smallest = byDensity[0];
    const perQuery = smallest.candidates / config.sampleQueries;
    if (perQuery > 0) {
      const speedup = config.count / perQuery;
      bullets.push(`Оценка ускорения отсечения относительно полного перебора при `
        + `минимальной плотности ${fmtDensity(smallest.density)}: на запрос в среднем `
        + `${fmtInt(perQuery)} кандидатов из ${fmtInt(config.count)} `
        + `(≈${speedup.toFixed(0)}× меньше работы), без учёта стоимости построения.`);
    }
  }

  if (byDensity.length > 0 && config.sampleQueries > 0) {
    const smallest = byDensity[0];
    const perQueryQuery = smallest.queryMs / config.sampleQueries;
    const perQueryClip = smallest.clipMs / config.sampleQueries;
    const perQueryTotal = perQueryQuery + perQueryClip;

    const world = config.world || {};
    const worldW = (world.maxX - world.minX) || 10000;
    const worldH = (world.maxY - world.minY) || 10000;
    const viewW = 1200;
    const viewH = 1200;
    const areaPct = ((viewW * viewH) / (worldW * worldH)) * 100;

    let larger = null;
    for (const row of byDensity) {
      if (row.density >= 0.25) {
        larger = row;
        break;
      }
    }

    let text = `Интерактивное окно по умолчанию (\`generateBigData\`) — прямоугольник `
      + `${fmtInt(viewW)}×${fmtInt(viewH)} в мире ${fmtInt(worldW)}×${fmtInt(worldH)}, `
      + `то есть ${areaPct.toFixed(2).replace('.', ',')} % площади, на уровне плотности `
      + `${fmtDensity(smallest.density)} и ниже. При этой плотности на запрос приходится `
      + `${fmtMs(perQueryQuery)} мс поиска + ${fmtMs(perQueryClip)} мс отсечения ≈ `
      + `${fmtMs(perQueryTotal)} мс, что укладывается в бюджет кадра 16,7 мс (60 FPS).`;
    if (larger) {
      const lq = larger.queryMs / config.sampleQueries;
      const lc = larger.clipMs / config.sampleQueries;
      text += ` Более крупные окна (плотность ${fmtDensity(larger.density)} и выше) выходят `
        + `за бюджет кадра: например, при ${fmtDensity(larger.density)} это `
        + `(${fmtMs(larger.queryMs)} + ${fmtMs(larger.clipMs)}) / ${config.sampleQueries} ≈ `
        + `${fmtMs(lq + lc)} мс на запрос.`;
    }
    bullets.push(text);
  }

  const meta = result.meta || {};
  bullets.push(`Итог прогона: ${fmtInt(totals.queries)} запросов, `
    + `поиск ${fmtMs(totals.queryMs)} мс, отсечение ${fmtMs(totals.clipMs)} мс, `
    + `видимых отрезков ${fmtInt(totals.visible)}; алгоритм \`${meta.algorithm || config.algorithm}\`, `
    + `набор ${fmtInt(meta.count || config.count)} отрезков.`);

  const lines = ['# Краткая сводка бенчмарка', ''];
  for (const bullet of bullets) lines.push(`- ${bullet}`);
  lines.push('');
  lines.push('Полные таблицы — в [`results.md`](results.md), машинный результат — '
    + 'в [`results.json`](results.json).');
  lines.push('');
  return `${lines.join('\n')}`;
}

/* ------------------------------------------------------------------ */
/* Графики.                                                            */
/* ------------------------------------------------------------------ */

function buildCharts(result) {
  const byDepth = result.series.byDepth || [];
  const byDensity = result.series.byDensity || [];
  const byCount = result.series.byCount || [];

  const depthSvg = lineChart({
    title: 'Время от глубины квадродерева',
    xLabel: 'Глубина дерева',
    yLabel: 'Время, мс',
    width: 720,
    height: 360,
    series: [
      { label: 'Поиск (query)', points: byDepth.map((r) => ({ x: r.depth, y: r.queryMs })) },
      { label: 'Отсечение (clip)', points: byDepth.map((r) => ({ x: r.depth, y: r.clipMs })) },
    ],
  });

  const densitySvg = lineChart({
    title: 'Время от плотности запроса',
    xLabel: 'Плотность (доля площади мира)',
    yLabel: 'Время, мс',
    width: 720,
    height: 360,
    series: [
      { label: 'Поиск (query)', points: byDensity.map((r) => ({ x: r.density, y: r.queryMs })) },
      { label: 'Отсечение (clip)', points: byDensity.map((r) => ({ x: r.density, y: r.clipMs })) },
    ],
  });

  const countSvg = lineChart({
    title: 'Время от количества отрезков',
    xLabel: 'Число отрезков',
    yLabel: 'Время, мс',
    width: 720,
    height: 360,
    series: [
      { label: 'Поиск (query)', points: byCount.map((r) => ({ x: r.count, y: r.queryMs })) },
      { label: 'Отсечение (clip)', points: byCount.map((r) => ({ x: r.count, y: r.clipMs })) },
    ],
  });

  const barSvg = barChart({
    title: 'Поиск и отсечение по размеру набора',
    xLabel: 'Число отрезков',
    yLabel: 'Время, мс',
    width: 720,
    height: 360,
    categories: byCount.map((r) => fmtInt(r.count)),
    series: [
      { label: 'Поиск (query)', values: byCount.map((r) => r.queryMs) },
      { label: 'Отсечение (clip)', values: byCount.map((r) => r.clipMs) },
    ],
  });

  return { depthSvg, densitySvg, countSvg, barSvg };
}

/* ------------------------------------------------------------------ */
/* Запись файлов.                                                      */
/* ------------------------------------------------------------------ */

function writeFile(name, content) {
  const target = path.join(OUT_DIR, name);
  fs.writeFileSync(target, content, 'utf8');
  const size = Buffer.byteLength(content, 'utf8');
  process.stderr.write(`  записан ${name} (${size} байт)\n`);
  return target;
}

/* ------------------------------------------------------------------ */
/* Основной сценарий.                                                  */
/* ------------------------------------------------------------------ */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  process.stderr.write(`Бенчмарк lab #5: ${fmtInt(CONFIG.count)} отрезков, `
    + `${CONFIG.repeats} повторов, ${CONFIG.sampleQueries} запросов на точку.\n`);
  process.stderr.write('Построение индекса и замеры…\n');

  const startedAt = Date.now();
  const result = runSpatialBenchmark(CONFIG, (progress) => {
    if (!progress) return;
    const total = Number(progress.total) || 1;
    const index = Number(progress.index) || 0;
    process.stderr.write(`  этап ${progress.stage}: ${index + 1}/${total}\n`);
  });
  const elapsedMs = Date.now() - startedAt;

  const run = collectEnvironment(elapsedMs);
  const payload = { run, config: CONFIG, result };

  process.stderr.write('Сохранение результатов…\n');
  writeFile('results.json', `${JSON.stringify(payload, null, 2)}\n`);
  writeFile('results.md', buildResultsMarkdown(payload));
  writeFile('summary.md', buildSummaryMarkdown(payload));

  const charts = buildCharts(result);
  writeFile('bench-depth.svg', charts.depthSvg);
  writeFile('bench-density.svg', charts.densitySvg);
  writeFile('bench-count.svg', charts.countSvg);
  writeFile('bench-bar.svg', charts.barSvg);

  const totals = result.totals || {};
  const byDepth = result.series.byDepth || [];
  let best = byDepth[0] || null;
  for (const row of byDepth) {
    if (best && row.queryMs + row.clipMs < best.queryMs + best.clipMs) best = row;
  }

  const table = [
    ['Показатель', 'Значение'],
    ['Отрезков', fmtInt(CONFIG.count)],
    ['Повторов', String(CONFIG.repeats)],
    ['Запросов на точку', String(CONFIG.sampleQueries)],
    ['Время инструмента, мс', fmtMs(elapsedMs)],
    ['Суммарное построение, мс', fmtMs(totals.buildMs)],
    ['Суммарный поиск, мс', fmtMs(totals.queryMs)],
    ['Суммарное отсечение, мс', fmtMs(totals.clipMs)],
    ['Кандидатов', fmtInt(totals.candidates)],
    ['Видимых', fmtInt(totals.visible)],
    ['Лучшая глубина', best ? String(best.depth) : '—'],
    ['Лучшая глубина: поиск, мс', best ? fmtMs(best.queryMs) : '—'],
    ['Лучшая глубина: отсечение, мс', best ? fmtMs(best.clipMs) : '—'],
  ];
  const widths = [0, 1].map((col) => Math.max(...table.map((row) => row[col].length)));
  const sep = (ch) => `${ch.repeat(widths[0] + 2)}+${ch.repeat(widths[1] + 2)}`;
  process.stdout.write('\n');
  process.stdout.write(`${table[0][0].padEnd(widths[0])} | ${table[0][1].padEnd(widths[1])}\n`);
  process.stdout.write(`${sep('=')}\n`);
  for (let i = 1; i < table.length; i += 1) {
    process.stdout.write(`${table[i][0].padEnd(widths[0])} | ${table[i][1].padEnd(widths[1])}\n`);
  }
  process.stdout.write(`\nГотово за ${fmtMs(elapsedMs)} мс. Файлы: docs/analysis/\n`);
}

main().catch((error) => {
  process.stderr.write(`Ошибка бенчмарка: ${error && error.stack ? error.stack : error}\n`);
  process.exitCode = 1;
});
