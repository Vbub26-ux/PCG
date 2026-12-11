/**
 * Создаёт пустой объект статистики операций.
 *
 * @returns {{adds: number, subs: number, muls: number, divs: number, cmps: number, iterations: number}}
 */
export function createOpStats() {
  return { adds: 0, subs: 0, muls: 0, divs: 0, cmps: 0, iterations: 0 };
}

/**
 * Прибавляет счётчики source к target (мутирует target).
 *
 * @param {{adds: number, subs: number, muls: number, divs: number, cmps: number, iterations: number}} target
 * @param {{adds?: number, subs?: number, muls?: number, divs?: number, cmps?: number, iterations?: number}} source
 * @returns {typeof target}
 */
export function mergeOpStats(target, source) {
  if (!target || !source) return target;
  target.adds += source.adds || 0;
  target.subs += source.subs || 0;
  target.muls += source.muls || 0;
  target.divs += source.divs || 0;
  target.cmps += source.cmps || 0;
  target.iterations += source.iterations || 0;
  return target;
}

/**
 * Возвращает независимую копию статистики.
 *
 * @param {{adds?: number, subs?: number, muls?: number, divs?: number, cmps?: number, iterations?: number}} stats
 * @returns {{adds: number, subs: number, muls: number, divs: number, cmps: number, iterations: number}}
 */
export function cloneOpStats(stats) {
  const s = stats || {};
  return {
    adds: s.adds || 0,
    subs: s.subs || 0,
    muls: s.muls || 0,
    divs: s.divs || 0,
    cmps: s.cmps || 0,
    iterations: s.iterations || 0,
  };
}

/**
 * Сумма арифметических операций и сравнений (без итераций).
 *
 * @param {{adds?: number, subs?: number, muls?: number, divs?: number, cmps?: number}} stats
 * @returns {number}
 */
export function opStatsTotal(stats) {
  if (!stats) return 0;
  return (stats.adds || 0) + (stats.subs || 0) + (stats.muls || 0)
    + (stats.divs || 0) + (stats.cmps || 0);
}

/**
 * Увеличивает один счётчик статистики.
 * Алгоритмы могут вызывать это для наглядности или писать stats.adds += 1 напрямую.
 *
 * @param {object} stats
 * @param {'adds'|'subs'|'muls'|'divs'|'cmps'|'iterations'} field
 * @param {number} [amount=1]
 * @returns {object} тот же объект stats
 */
export function bumpStat(stats, field, amount = 1) {
  if (stats && typeof stats[field] === 'number') {
    stats[field] += amount;
  }
  return stats;
}

/**
 * Компактная строка статистики.
 * Пример: `+12 −4 ×8 ÷2, сравн. 15`.
 *
 * @param {{adds?: number, subs?: number, muls?: number, divs?: number, cmps?: number, iterations?: number}} stats
 * @returns {string}
 */
export function formatOpStats(stats) {
  const s = stats || {};
  const base = `+${s.adds || 0} −${s.subs || 0} ×${s.muls || 0} ÷${s.divs || 0}`;
  let text = `${base}, сравн. ${s.cmps || 0}`;
  if (s.iterations) text += `, итер. ${s.iterations}`;
  return text;
}
