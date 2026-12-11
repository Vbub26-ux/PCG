import { clipSegment } from './segmentClip.js';
import { segmentOutcodeMask, segmentAabb, aabbOverlap, normalizeRect } from './aabb.js';
import { createOpStats, mergeOpStats } from './stats.js';

/**
 * Быстрый префильтр: общие внешние биты кодов концов и пересечение AABB.
 *
 * @param {{x1:number,y1:number,x2:number,y2:number}} seg
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {object} stats
 * @returns {boolean} true, если отрезок гарантированно снаружи
 */
function rejectsByPrefilter(seg, rect, stats) {
  const mask = segmentOutcodeMask(seg.x1, seg.y1, seg.x2, seg.y2, rect, stats);
  if (mask.reject) return true;
  stats.cmps += 4;
  return !aabbOverlap(segmentAabb(seg.x1, seg.y1, seg.x2, seg.y2), rect);
}

/**
 * Пакетное отсечение выбранных индексов с AABB/outcode-префильтром.
 *
 * @param {string} algorithmId
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {number[]} indices
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {{prefilter?:boolean,collect?:boolean}} [options]
 * @returns {{results:Array<{index:number,visible:boolean,segments:Array,reason:string,stats:object}>,visibleCount:number,candidates:number,rejectedByPrefilter:number,total:number,stats:object}}
 */
export function clipSegmentsByIndices(algorithmId, segments, indices, rect, options = {}) {
  const r = normalizeRect(rect);
  const list = Array.isArray(segments) ? segments : [];
  const source = Array.isArray(indices) ? indices : [];
  const prefilter = options.prefilter !== false;
  const collect = options.collect !== false;

  const stats = createOpStats();
  const results = [];
  let visibleCount = 0;
  let candidates = 0;
  let rejectedByPrefilter = 0;
  const total = source.length;

  for (let k = 0; k < total; k += 1) {
    const index = source[k];
    const seg = list[index];
    if (!seg) {
      rejectedByPrefilter += 1;
      continue;
    }

    let preStats = null;
    if (prefilter) {
      preStats = collect ? createOpStats() : stats;
      const rejected = rejectsByPrefilter(seg, r, preStats);
      if (collect) mergeOpStats(stats, preStats);
      if (rejected) {
        rejectedByPrefilter += 1;
        if (collect) {
          results.push({
            index,
            visible: false,
            segments: [],
            reason: 'outside',
            stats: preStats,
          });
        }
        continue;
      }
      candidates += 1;
    } else {
      candidates += 1;
    }

    const result = clipSegment(algorithmId, seg.x1, seg.y1, seg.x2, seg.y2, r);
    mergeOpStats(stats, result.stats);
    if (result.visible) visibleCount += 1;

    if (collect) {
      const entryStats = preStats ? mergeOpStats(preStats, result.stats) : result.stats;
      results.push({
        index,
        visible: result.visible,
        segments: result.segments,
        reason: result.reason,
        stats: entryStats,
      });
    }
  }

  return {
    results,
    visibleCount,
    candidates,
    rejectedByPrefilter,
    total,
    stats,
  };
}

/**
 * Удобная обёртка: отсекает все отрезки, строя индексный массив 0..n-1.
 *
 * @param {string} algorithmId
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {{prefilter?:boolean,collect?:boolean}} [options]
 * @returns {{results:Array,visibleCount:number,candidates:number,rejectedByPrefilter:number,total:number,stats:object}}
 */
export function clipAllWithIndex(algorithmId, segments, rect, options = {}) {
  const list = Array.isArray(segments) ? segments : [];
  const indices = new Array(list.length);
  for (let i = 0; i < list.length; i += 1) indices[i] = i;
  return clipSegmentsByIndices(algorithmId, list, indices, rect, options);
}
