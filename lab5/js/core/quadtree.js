import { EPS, lessEq, greaterEq } from './epsilon.js';
import { aabbOverlap, segmentAabb, normalizeRect } from './aabb.js';

/**
 * Создаёт узел квадродерева.
 *
 * @param {number} minX
 * @param {number} minY
 * @param {number} maxX
 * @param {number} maxY
 * @param {number} depth
 * @returns {{minX:number,minY:number,maxX:number,maxY:number,depth:number,items:Array<{index:number,bbox:{minX:number,minY:number,maxX:number,maxY:number}}>,children:Array|null}}
 */
function createNode(minX, minY, maxX, maxY, depth) {
  return { minX, minY, maxX, maxY, depth, items: [], children: null };
}

/**
 * Пространственный индекс на квадродереве для пакетного отсечения отрезков.
 * Каждый элемент хранится ровно один раз — в самом глубоком узле, который
 * полностью содержит его AABB. Узлы с числом элементов больше maxItems
 * дробятся на четыре потомка до достижения maxDepth.
 */
export class Quadtree {
  /**
   * @param {{minX:number,minY:number,maxX:number,maxY:number}} bounds
   * @param {{maxDepth?:number,maxItems?:number}} [options]
   */
  constructor(bounds, options = {}) {
    const normalized = normalizeRect(bounds);
    this.bounds = normalized;
    const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0
      ? options.maxDepth
      : 12;
    const maxItems = Number.isInteger(options.maxItems) && options.maxItems > 0
      ? options.maxItems
      : 16;
    this.maxDepth = maxDepth;
    this.maxItems = maxItems;
    this._reset();
  }

  /** Сбрасывает дерево к состоянию с одним пустым корнем. */
  _reset() {
    const b = this.bounds;
    this.root = createNode(b.minX, b.minY, b.maxX, b.maxY, 0);
    this._size = 0;
    this._nodes = 1;
    this._leaves = 1;
    this._maxDepthReached = 0;
  }

  /** Очищает дерево, сохраняя границы и параметры. */
  clear() {
    this._reset();
  }

  /** Количество вставленных элементов. */
  get size() {
    return this._size;
  }

  /**
   * Статистика структуры дерева.
   *
   * @returns {{nodes:number,leaves:number,items:number,maxDepthReached:number,depthLimit:number,maxItemsPerNode:number}}
   */
  get stats() {
    return {
      nodes: this._nodes,
      leaves: this._leaves,
      items: this._size,
      maxDepthReached: this._maxDepthReached,
      depthLimit: this.maxDepth,
      maxItemsPerNode: this.maxItems,
    };
  }

  /**
   * Находит потомка узла, который полностью содержит AABB.
   *
   * @param {object} node
   * @param {{minX:number,minY:number,maxX:number,maxY:number}} bbox
   * @returns {object|null}
   */
  _childContaining(node, bbox) {
    if (!node.children) return null;
    const mx = (node.minX + node.maxX) / 2;
    const my = (node.minY + node.maxY) / 2;
    let col = -1;
    if (lessEq(bbox.maxX, mx, EPS)) col = 0;
    else if (greaterEq(bbox.minX, mx, EPS)) col = 1;
    if (col < 0) return null;
    let row = -1;
    if (lessEq(bbox.maxY, my, EPS)) row = 0;
    else if (greaterEq(bbox.minY, my, EPS)) row = 1;
    if (row < 0) return null;
    return node.children[row * 2 + col];
  }

  /**
   * Создаёт четырёх потомков и перераспределяет элементы текущего узла.
   *
   * @param {object} node
   */
  _subdivide(node) {
    const mx = (node.minX + node.maxX) / 2;
    const my = (node.minY + node.maxY) / 2;
    const depth = node.depth + 1;
    node.children = [
      createNode(node.minX, node.minY, mx, my, depth),
      createNode(mx, node.minY, node.maxX, my, depth),
      createNode(node.minX, my, mx, node.maxY, depth),
      createNode(mx, my, node.maxX, node.maxY, depth),
    ];
    this._nodes += 4;
    this._leaves += 3;
    if (depth > this._maxDepthReached) this._maxDepthReached = depth;

    const items = node.items;
    node.items = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const child = this._childContaining(node, item.bbox);
      if (child) child.items.push(item);
      else node.items.push(item);
    }

    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (child.items.length > this.maxItems && child.depth < this.maxDepth) {
        this._subdivide(child);
      }
    }
  }

  /**
   * Вставляет элемент с индексом и AABB.
   * Если AABB не пересекается с корнем, элемент игнорируется.
   *
   * @param {number} index
   * @param {{minX:number,minY:number,maxX:number,maxY:number}} bbox
   * @returns {boolean} true, если элемент добавлен
   */
  insert(index, bbox) {
    if (!bbox || !aabbOverlap(bbox, this.bounds, EPS)) return false;
    let node = this.root;
    let child = this._childContaining(node, bbox);
    while (child) {
      node = child;
      child = this._childContaining(node, bbox);
    }
    node.items.push({ index, bbox });
    this._size += 1;
    if (node.depth < this.maxDepth
      && node.items.length > this.maxItems
      && !node.children) {
      this._subdivide(node);
    }
    return true;
  }

  /**
   * Вставляет отрезок, используя его AABB.
   *
   * @param {number} index
   * @param {{x1:number,y1:number,x2:number,y2:number}} segment
   * @returns {boolean}
   */
  insertSegment(index, segment) {
    if (!segment) return false;
    return this.insert(index, segmentAabb(segment.x1, segment.y1, segment.x2, segment.y2));
  }

  /**
   * Возвращает индексы элементов, чьи AABB пересекаются с прямоугольником.
   * Касание границы считается пересечением.
   *
   * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
   * @returns {{indices:number[],visitedNodes:number,testedItems:number,acceptedItems:number}}
   */
  query(rect) {
    const indices = [];
    let visitedNodes = 0;
    let testedItems = 0;
    let acceptedItems = 0;
    const root = this.root;
    if (!aabbOverlap(root, rect, EPS)) {
      return { indices, visitedNodes, testedItems, acceptedItems };
    }

    const stack = [root];
    while (stack.length > 0) {
      const node = stack.pop();
      visitedNodes += 1;

      const items = node.items;
      for (let i = 0; i < items.length; i += 1) {
        testedItems += 1;
        const item = items[i];
        if (aabbOverlap(item.bbox, rect, EPS)) {
          acceptedItems += 1;
          indices.push(item.index);
        }
      }

      const children = node.children;
      if (children) {
        for (let i = 0; i < children.length; i += 1) {
          const child = children[i];
          if (aabbOverlap(child, rect, EPS)) stack.push(child);
        }
      }
    }

    return { indices, visitedNodes, testedItems, acceptedItems };
  }

  /**
   * Строит дерево по массиву отрезков.
   * Границы берутся из options.bounds либо из объединения AABB отрезков.
   *
   * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
   * @param {{bounds?:object,maxDepth?:number,maxItems?:number}} [options]
   * @returns {Quadtree}
   */
  static fromSegments(segments, options = {}) {
    const list = Array.isArray(segments) ? segments : [];
    let bounds = options.bounds;
    if (!bounds) {
      if (list.length === 0) {
        bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      } else {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < list.length; i += 1) {
          const seg = list[i];
          const bb = segmentAabb(seg.x1, seg.y1, seg.x2, seg.y2);
          if (bb.minX < minX) minX = bb.minX;
          if (bb.minY < minY) minY = bb.minY;
          if (bb.maxX > maxX) maxX = bb.maxX;
          if (bb.maxY > maxY) maxY = bb.maxY;
        }
        bounds = { minX, minY, maxX, maxY };
      }
    }
    const tree = new Quadtree(bounds, {
      maxDepth: options.maxDepth,
      maxItems: options.maxItems,
    });
    for (let i = 0; i < list.length; i += 1) {
      tree.insertSegment(i, list[i]);
    }
    return tree;
  }
}

/**
 * Строит квадродерево по массиву отрезков.
 *
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {{bounds?:object,maxDepth?:number,maxItems?:number}} [options]
 * @returns {Quadtree}
 */
export function buildSegmentQuadtree(segments, options = {}) {
  return Quadtree.fromSegments(segments, options);
}

/**
 * Запрашивает кандидатов и дополнительно проверяет AABB самих отрезков.
 *
 * @param {Quadtree} tree
 * @param {Array<{x1:number,y1:number,x2:number,y2:number}>} segments
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} rect
 * @param {object} [options]
 * @returns {{indices:number[],visitedNodes:number,testedItems:number,acceptedItems:number}}
 */
export function querySegmentCandidates(tree, segments, rect, options = {}) {
  const query = tree.query(rect);
  const source = query.indices;
  const indices = [];
  for (let i = 0; i < source.length; i += 1) {
    const index = source[i];
    const seg = segments[index];
    if (!seg) continue;
    const bb = segmentAabb(seg.x1, seg.y1, seg.x2, seg.y2);
    if (aabbOverlap(bb, rect, EPS)) indices.push(index);
  }
  return {
    indices,
    visitedNodes: query.visitedNodes,
    testedItems: query.testedItems,
    acceptedItems: indices.length,
  };
}
