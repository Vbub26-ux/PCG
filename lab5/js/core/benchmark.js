import { generateSegments, createRng, DEFAULT_SEED } from './generator.js';
import { buildSegmentQuadtree, querySegmentCandidates } from './quadtree.js';
import { clipSegmentsByIndices } from './batch.js';

const defaultNow = (typeof performance !== 'undefined'
  && performance
  && typeof performance.now === 'function')
  ? () => performance.now()
  : () => Date.now();

/**
 * Перемешивает seed, чтобы независимые наборы запросов были детерминированы.
 *
 * @param {number} seed
 * @param {number} salt
 * @returns {number}
 */
function mixSeed(seed, salt) {
  let h = ((seed >>> 0) ^ (salt >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Медиана массива чисел.
 *
 * @param {number[]} values
 * @returns {number}
 */
function median(values) {
  if (!values || values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Нормализует описание мира.
 *
 * @param {object} world
 * @returns {{minX:number,minY:number,maxX:number,maxY:number}}
 */
function normalizeWorld(world) {
  const w = world && typeof world === 'object' ? world : {};
  const minX = Number.isFinite(w.minX) ? w.minX : 0;
  const minY = Number.isFinite(w.minY) ? w.minY : 0;
  const maxX = Number.isFinite(w.maxX) ? w.maxX : 1000;
  const maxY = Number.isFinite(w.maxY) ? w.maxY : 1000;
  return {
    minX: Math.min(minX, maxX),
    minY: Math.min(minY, maxY),
    maxX: Math.max(minX, maxX),
    maxY: Math.max(minY, maxY),
  };
}

/**
 * Строит детерминированный набор прямоугольников запроса заданной плотности.
 * Плотность — доля площади мира, покрываемая прямоугольником запроса.
 *
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} world
 * @param {number} density
 * @param {number} sampleQueries
 * @param {number} seed
 * @returns {Array<{minX:number,minY:number,maxX:number,maxY:number}>}
 */
function buildQueries(world, density, sampleQueries, seed) {
  const count = Number.isInteger(sampleQueries) && sampleQueries > 0 ? sampleQueries : 0;
  const spanX = world.maxX - world.minX;
  const spanY = world.maxY - world.minY;
  const area = spanX * spanY;
  const d = Math.max(0, Math.min(1, Number.isFinite(density) ? density : 0));
  const targetArea = d * area;
  let width = 0;
  let height = 0;
  if (targetArea > 0 && spanX > 0 && spanY > 0) {
    const aspect = spanX / spanY;
    width = Math.min(spanX, Math.sqrt(targetArea * aspect));
    height = Math.min(spanY, width / aspect);
    if (height > spanY) height = spanY;
    if (width > spanX) width = spanX;
  }
  const maxXOffset = Math.max(0, spanX - width);
  const maxYOffset = Math.max(0, spanY - height);
  const rng = createRng(mixSeed(seed, 0x51ed270b));
  const queries = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = world.minX + rng() * maxXOffset;
    const y = world.minY + rng() * maxYOffset;
    queries[i] = {
      minX: x,
      minY: y,
      maxX: x + width,
      maxY: y + height,
    };
  }
  return queries;
}

/**
 * Один цикл измерений: запросы + отсечение кандидатов для каждого запроса.
 *
 * @param {object} tree
 * @param {Array} segments
 * @param {Array} queries
 * @param {string} algorithm
 * @param {number} repeats
 * @param {() => number} now
 * @returns {{queryMs:number,clipMs:number,candidates:number,visitedNodes:number,visible:number}}
 */
function measureRound(tree, segments, queries, algorithm, repeats, now) {
  const queryTimes = [];
  const clipTimes = [];
  const candidateCounts = [];
  const visitedCounts = [];
  const visibleCounts = [];

  for (let r = 0; r < repeats; r += 1) {
    let queryMs = 0;
    let clipMs = 0;
    let candidates = 0;
    let visited = 0;
    let visible = 0;

    for (let qi = 0; qi < queries.length; qi += 1) {
      const rect = queries[qi];
      const t0 = now();
      const found = querySegmentCandidates(tree, segments, rect);
      const t1 = now();
      queryMs += t1 - t0;
      visited += found.visitedNodes;
      candidates += found.indices.length;

      if (found.indices.length > 0) {
        const clipped = clipSegmentsByIndices(algorithm, segments, found.indices, rect, {
          prefilter: true,
          collect: false,
        });
        visible += clipped.visibleCount;
      }
      const t2 = now();
      clipMs += t2 - t1;
    }

    queryTimes.push(queryMs);
    clipTimes.push(clipMs);
    candidateCounts.push(candidates);
    visitedCounts.push(visited);
    visibleCounts.push(visible);
  }

  return {
    queryMs: median(queryTimes),
    clipMs: median(clipTimes),
    candidates: median(candidateCounts),
    visitedNodes: median(visitedCounts),
    visible: median(visibleCounts),
  };
}

/**
 * Синхронный пространственный бенчмарк квадродерева и пакетного отсечения.
 * Работает и в Node, и в браузере; не использует DOM и модули Node.
 *
 * @param {{count?:number,depths?:number[],densities?:number[],seed?:number,world?:object,repeats?:number,algorithm?:string,sampleQueries?:number,seriesDepth?:number,seriesDensity?:number,maxItems?:number}} [config]
 * @param {(progress:{stage:string,index:number,total:number}) => void} [onProgress]
 * @returns {object}
 */
export function runSpatialBenchmark(config = {}, onProgress) {
  const now = defaultNow;
  const count = Number.isInteger(config.count) && config.count > 0 ? config.count : 200000;
  const depths = Array.isArray(config.depths) && config.depths.length > 0
    ? config.depths.filter((d) => Number.isInteger(d) && d >= 0)
    : [4, 6, 8, 10, 12];
  const densities = Array.isArray(config.densities) && config.densities.length > 0
    ? config.densities.filter((d) => Number.isFinite(d)).map((d) => Math.max(0, Math.min(1, d)))
    : [0.02, 0.1, 0.25, 0.5, 1];
  const seed = config.seed === undefined ? DEFAULT_SEED : config.seed;
  const world = normalizeWorld(config.world || { minX: 0, minY: 0, maxX: 1000, maxY: 1000 });
  const repeats = Number.isInteger(config.repeats) && config.repeats > 0 ? config.repeats : 3;
  const algorithm = typeof config.algorithm === 'string' ? config.algorithm : 'sutherland-cohen';
  const sampleQueries = Number.isInteger(config.sampleQueries) && config.sampleQueries > 0
    ? config.sampleQueries
    : 120;
  const seriesDepth = Number.isInteger(config.seriesDepth) ? config.seriesDepth : 10;
  const seriesDensity = Number.isFinite(config.seriesDensity) ? config.seriesDensity : 0.25;
  const maxItems = Number.isInteger(config.maxItems) && config.maxItems > 0 ? config.maxItems : 16;

  const counts = [
    Math.max(1, Math.floor(count / 4)),
    Math.max(1, Math.floor(count / 2)),
    count,
    Math.max(1, Math.floor(count * 2)),
  ];

  const totalSteps = depths.length + densities.length + counts.length;
  let progressIndex = 0;
  const report = (stage) => {
    if (typeof onProgress === 'function') {
      onProgress({ stage, index: progressIndex, total: totalSteps });
    }
    progressIndex += 1;
  };

  const mainSegments = generateSegments(count, { seed, bounds: world });
  const queryCache = new Map();
  const queriesFor = (density) => {
    const key = density;
    let queries = queryCache.get(key);
    if (!queries) {
      queries = buildQueries(world, density, sampleQueries, mixSeed(seed, Math.round(density * 10000)));
      queryCache.set(key, queries);
    }
    return queries;
  };

  const totals = {
    segments: count,
    buildMs: 0,
    queryMs: 0,
    clipMs: 0,
    candidates: 0,
    visible: 0,
    queries: 0,
  };

  const byDepth = [];
  const depthQueries = queriesFor(seriesDensity);
  for (let i = 0; i < depths.length; i += 1) {
    const depth = depths[i];
    const t0 = now();
    const tree = buildSegmentQuadtree(mainSegments, {
      bounds: world,
      maxDepth: depth,
      maxItems,
    });
    const buildMs = now() - t0;
    const measured = measureRound(tree, mainSegments, depthQueries, algorithm, repeats, now);
    const stats = tree.stats;
    byDepth.push({
      depth,
      buildMs,
      nodes: stats.nodes,
      queryMs: measured.queryMs,
      clipMs: measured.clipMs,
      candidates: measured.candidates,
      visitedNodes: measured.visitedNodes,
    });
    totals.buildMs += buildMs;
    totals.queryMs += measured.queryMs;
    totals.clipMs += measured.clipMs;
    totals.candidates += measured.candidates;
    totals.visible += measured.visible;
    totals.queries += sampleQueries * repeats;
    report('byDepth');
  }

  const byDensity = [];
  const densityTree = buildSegmentQuadtree(mainSegments, {
    bounds: world,
    maxDepth: seriesDepth,
    maxItems,
  });
  for (let i = 0; i < densities.length; i += 1) {
    const density = densities[i];
    const measured = measureRound(
      densityTree,
      mainSegments,
      queriesFor(density),
      algorithm,
      repeats,
      now,
    );
    byDensity.push({
      density,
      queryMs: measured.queryMs,
      clipMs: measured.clipMs,
      candidates: measured.candidates,
    });
    totals.queryMs += measured.queryMs;
    totals.clipMs += measured.clipMs;
    totals.candidates += measured.candidates;
    totals.visible += measured.visible;
    totals.queries += sampleQueries * repeats;
    report('byDensity');
  }

  const byCount = [];
  for (let i = 0; i < counts.length; i += 1) {
    const seriesCount = counts[i];
    const segments = seriesCount === count
      ? mainSegments
      : generateSegments(seriesCount, { seed, bounds: world });
    const t0 = now();
    const tree = buildSegmentQuadtree(segments, {
      bounds: world,
      maxDepth: seriesDepth,
      maxItems,
    });
    const buildMs = now() - t0;
    const measured = measureRound(
      tree,
      segments,
      queriesFor(seriesDensity),
      algorithm,
      repeats,
      now,
    );
    byCount.push({
      count: seriesCount,
      buildMs,
      queryMs: measured.queryMs,
      clipMs: measured.clipMs,
      nodes: tree.stats.nodes,
      candidates: measured.candidates,
    });
    totals.buildMs += buildMs;
    totals.queryMs += measured.queryMs;
    totals.clipMs += measured.clipMs;
    totals.candidates += measured.candidates;
    totals.visible += measured.visible;
    totals.queries += sampleQueries * repeats;
    report('byCount');
  }

  return {
    meta: {
      count,
      world,
      algorithm,
      generatedAt: new Date().toISOString(),
      repeats,
      sampleQueries,
    },
    series: { byDepth, byDensity, byCount },
    totals,
  };
}
