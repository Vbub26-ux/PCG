/**
 * Тесты отсечения многоугольников (лабораторная 5).
 *
 * Запуск: node --test tests/polygon.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  POLYGON_ALGORITHMS,
  clipPolygon,
  clipPolygonGreinerHormann,
  clipPolygonSutherlandHodgman,
  polygonArea,
  loopsTotalArea,
} from '../js/core/polygonClip.js';
import { clipPolygonWeilerAtherton } from '../js/core/weilerAtherton.js';

const TOL = 1e-6;

const rect = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

const square = (minX, minY, maxX, maxY) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];

const reverse = (points) => points.slice().reverse();

const algorithms = [
  ['Greiner–Hormann', clipPolygonGreinerHormann],
  ['Уайлер–Атертон', clipPolygonWeilerAtherton],
];

function areaResult(result) {
  return loopsTotalArea(result.loops);
}

function assertResultShape(result, algorithm) {
  assert.equal(result.algorithm, algorithm);
  assert.ok(Array.isArray(result.loops));
  assert.ok(Array.isArray(result.notes));
  assert.ok(result.stats && typeof result.stats === 'object');
  for (const field of ['adds', 'subs', 'muls', 'divs', 'cmps', 'iterations']) {
    assert.equal(typeof result.stats[field], 'number');
  }
  for (const loop of result.loops) {
    assert.ok(Array.isArray(loop.points));
    assert.equal(typeof loop.area, 'number');
    assert.equal(typeof loop.isHole, 'boolean');
    assert.ok(loop.orientation === 1 || loop.orientation === -1);
  }
}

for (const [label, fn] of algorithms) {
  const algorithm = label === 'Greiner–Hormann' ? 'greiner-hormann' : 'weiler-atherton';

  test(`${label}: прямоугольник целиком внутри субъекта`, () => {
    const subject = [square(-5, -5, 15, 15)];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.ok(result.loops.length >= 1);
    // Пересечение равно самому окну.
    assert.ok(Math.abs(areaResult(result) - 100) <= TOL);
    const clipArea = Math.max(...result.loops.map((loop) => loop.area));
    assert.ok(Math.abs(clipArea - 100) <= TOL);
  });

  test(`${label}: субъект целиком внутри окна возвращается без изменений`, () => {
    const subject = [square(1, 1, 9, 9)];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.equal(result.loops.length, 1);
    assert.deepEqual(result.loops[0].points, subject[0]);
    assert.ok(Math.abs(areaResult(result) - 64) <= TOL);
  });

  test(`${label}: субъект целиком снаружи окна`, () => {
    const subject = [square(20, 20, 30, 30)];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.equal(result.loops.length, 0);
    assert.ok(Math.abs(areaResult(result)) <= TOL);
  });

  test(`${label}: невыпуклый L-образ, площадь совпадает с аналитической`, () => {
    // L-образ: внешний квадрат 20×20 без верхнего правого выреза 11×11.
    // Пересечение с окном [0,10]²: 100 − 6·6 = 64.
    const subject = [[
      { x: -5, y: -5 },
      { x: 15, y: -5 },
      { x: 15, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 15 },
      { x: -5, y: 15 },
    ]];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.ok(Math.abs(areaResult(result) - 64) <= TOL);
  });

  test(`${label}: невыпуклый U-образ распадается на две компоненты`, () => {
    // U-образ с перекладиной ниже окна: пересечение даёт две отдельные
    // вертикальные «ножки» 2×6 каждая.
    const window = { minX: 0, minY: 4, maxX: 8, maxY: 12 };
    const subject = [[
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 10 },
      { x: 0, y: 10 },
    ]];
    const result = fn(subject, window);
    assertResultShape(result, algorithm);
    assert.ok(result.loops.length >= 2, `ожидалось >= 2 контуров, получено ${result.loops.length}`);
    assert.ok(Math.abs(areaResult(result) - 24) <= TOL);
    for (const loop of result.loops) {
      assert.ok(Math.abs(Math.abs(loop.area) - 12) <= TOL);
    }
  });

  test(`${label}: прямоугольная дырка сохраняется по even-odd`, () => {
    // Внешний квадрат −2..12 (CCW), дырка 2..8 (CW).
    const outer = square(-2, -2, 12, 12);
    const hole = reverse(square(2, 2, 8, 8));
    assert.ok(polygonArea(hole) < 0);
    const result = fn([outer, hole], rect);
    assertResultShape(result, algorithm);
    // Пересечение: окно 100 минус дырка 6×6=36.
    assert.ok(Math.abs(areaResult(result) - 64) <= TOL);
    const negative = result.loops.filter((loop) => loop.area < 0);
    assert.equal(negative.length, 1);
    assert.ok(Math.abs(negative[0].area + 36) <= TOL);
  });

  test(`${label}: самопересекающаяся «восьмёрка» не бросает и даёт конечную площадь`, () => {
    const subject = [[
      { x: -5, y: 2 },
      { x: 5, y: 8 },
      { x: 5, y: 2 },
      { x: -5, y: 8 },
    ]];
    let result;
    assert.doesNotThrow(() => {
      result = fn(subject, rect);
    });
    assertResultShape(result, algorithm);
    assert.ok(Number.isFinite(areaResult(result)));
    assert.ok(result.loops.length >= 1);
    // Правая доля «восьмёрки» — треугольник с вертикальным основанием 6
    // и высотой 5: площадь 15. Левая доля лежит вне окна.
    assert.ok(Math.abs(Math.abs(areaResult(result)) - 15) <= TOL);
  });

  test(`${label}: вершины ровно на границе и в углах окна`, () => {
    // Ромб с вершинами в углах (0,0) и (10,0); верхняя половина — треугольник
    // площадью 25.
    const subject = [[
      { x: 0, y: 0 },
      { x: 5, y: -5 },
      { x: 10, y: 0 },
      { x: 5, y: 5 },
    ]];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.ok(Math.abs(areaResult(result) - 25) <= TOL);
  });

  test(`${label}: рёбра окна проходят точно через вершины субъекта`, () => {
    // Субъект шире окна, его верхнее и нижнее рёбра коллинеарны рёбрам окна.
    const subject = [[
      { x: -2, y: 0 },
      { x: 12, y: 0 },
      { x: 12, y: 10 },
      { x: -2, y: 10 },
    ]];
    const result = fn(subject, rect);
    assertResultShape(result, algorithm);
    assert.ok(Math.abs(areaResult(result) - 100) <= TOL);
  });
}

test('GH и WA согласуются по площади на детерминированных невыпуклых случаях', () => {
  // Детерминированный генератор «звезды» без самопересечений.
  const seeded = (() => {
    let seed = 0x12345678;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
  })();

  const cases = [];
  for (let k = 0; k < 40; k += 1) {
    const cx = -2 + seeded() * 14;
    const cy = -2 + seeded() * 14;
    const count = 3 + Math.floor(seeded() * 8);
    const rotation = seeded() * Math.PI * 2;
    const points = [];
    for (let i = 0; i < count; i += 1) {
      const angle = rotation + (Math.PI * 2 * i) / count;
      const radius = 1 + seeded() * 8;
      points.push({
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
      });
    }
    cases.push([points]);
  }

  for (const subject of cases) {
    const gh = clipPolygonGreinerHormann(subject, rect);
    const wa = clipPolygonWeilerAtherton(subject, rect);
    assert.ok(Math.abs(areaResult(gh) - areaResult(wa)) <= TOL);
    // Если WA сообщает о вырожденности, он обязан безопасно вернуть результат.
    if (wa.notes.length > 0) {
      assert.ok(Array.isArray(wa.loops));
    }
  }
});

test('диспетчеризация: WA доступен по идентификатору и алиасам', () => {
  const ids = POLYGON_ALGORITHMS.map((item) => item.id);
  assert.ok(ids.includes('weiler-atherton'));
  assert.ok(ids.includes('greiner-hormann'));
  assert.ok(ids.includes('sutherland-hodgman'));

  const subject = [square(1, 1, 9, 9)];
  for (const alias of ['weiler-atherton', 'weiler_atherton', 'wa']) {
    const result = clipPolygon(alias, subject, rect);
    assert.equal(result.algorithm, 'weiler-atherton');
    assert.ok(Math.abs(areaResult(result) - 64) <= TOL);
  }
});

test('Sutherland–Hodgman продолжает работать как раньше', () => {
  const result = clipPolygonSutherlandHodgman([square(1, 1, 9, 9)], rect);
  assert.equal(result.algorithm, 'sutherland-hodgman');
  assert.ok(Math.abs(areaResult(result) - 64) <= TOL);
});
