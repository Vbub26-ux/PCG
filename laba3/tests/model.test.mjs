import test from 'node:test';
import assert from 'node:assert/strict';

import { ImageBuffer } from '../js/core/imageBuffer.js';
import {
  METHODS,
  PARAM_DEFS,
  MAX_THREADS,
  DEFAULT_THREADS,
  EDGE_MODES,
  Lab3Model,
} from '../js/model/lab3Model.js';

function makeTestImage(width = 36, height = 24) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      const base = Math.round(58 + (x * 138) / Math.max(1, width - 1) + ((y % 5) * 4));
      data[p] = Math.min(255, base + 24);
      data[p + 1] = Math.min(255, base + 7);
      data[p + 2] = Math.max(0, base - 18);
      data[p + 3] = 255;
    }
  }
  return new ImageBuffer(width, height, data);
}

function histSum(hist) {
  let sum = 0;
  for (let i = 0; i < hist.length; i += 1) sum += hist[i];
  return sum;
}

test('metadata exposes all methods, parameters and thread limits', () => {
  assert.ok(Number.isInteger(MAX_THREADS));
  assert.ok(MAX_THREADS >= 1 && MAX_THREADS <= 16);
  assert.ok(DEFAULT_THREADS >= 1 && DEFAULT_THREADS <= MAX_THREADS);
  assert.deepEqual([...EDGE_MODES], ['clamp', 'reflect', 'mirror', 'wrap', 'zero']);

  for (const method of Object.values(METHODS)) {
    assert.ok(method.id, 'method id');
    assert.ok(method.group);
    assert.ok(method.label);
    assert.ok(method.shortLabel);
    assert.ok(method.description);
    assert.ok(method.defaults && typeof method.defaults === 'object');
    assert.ok(Array.isArray(method.params));
    for (const name of method.params) {
      assert.ok(PARAM_DEFS[name], `${method.id}: missing PARAM_DEFS for ${name}`);
      const def = PARAM_DEFS[name];
      assert.ok(['range', 'checkbox', 'select'].includes(def.type));
      assert.ok(def.label);
      assert.ok(Object.prototype.hasOwnProperty.call(method.defaults, name), `${method.id}: default ${name}`);
    }
  }

  for (const name of ['unsharp', 'laplacian4', 'laplacian8', 'highBoost', 'sharpen3x3', 'highPass',
    'linear', 'autoLevels', 'equalizeRGB', 'equalizeHSV', 'equalizeGray', 'clahe',
    'sobelEdges', 'sobelDirection', 'gaussianBlur', 'boxBlur']) {
    assert.ok(METHODS[name], `method ${name}`);
  }
  assert.equal(METHODS.unsharp.group, 'sharp');
  assert.equal(METHODS.clahe.group, 'hist');
  assert.equal(METHODS.sobelDirection.group, 'analysis');
  assert.equal(METHODS.gaussianBlur.group, 'aux');
  assert.ok(PARAM_DEFS.edge.options.reflect);
  assert.ok(PARAM_DEFS.edge.options.mirror);
});

test('setSource computes histograms and statistics and clears the result', () => {
  const model = new Lab3Model();
  const image = makeTestImage(36, 24);
  model.setSource(image, { name: 'synthetic.png', origin: 'test' });

  const state = model.getState();
  assert.equal(state.source, image);
  assert.equal(state.result, null);
  assert.equal(state.status, 'idle');
  assert.equal(state.dirty, false);
  assert.equal(state.sourceMeta.name, 'synthetic.png');
  assert.equal(state.sourceMeta.width, 36);
  assert.equal(state.sourceMeta.height, 24);
  assert.equal(state.sourceStats.total, 36 * 24);
  assert.ok(state.sourceStats.std > 0);
  assert.ok(state.sourceStats.entropy > 0);
  assert.ok(Number.isFinite(state.sourceStats.sharpness));

  for (const channel of ['luma', 'r', 'g', 'b', 'v']) {
    assert.ok(state.sourceHistograms[channel] instanceof Uint32Array);
    assert.equal(state.sourceHistograms[channel].length, 256);
    assert.equal(histSum(state.sourceHistograms[channel]), 36 * 24);
  }
});

test('linear method applies, returns histograms/stats and clears dirty', async () => {
  const model = new Lab3Model();
  const image = makeTestImage();
  model.setSource(image, { name: 'linear.png' });

  model.setMethod('linear');
  let state = model.getState();
  assert.equal(state.method, 'linear');
  assert.equal(state.result, null);
  assert.equal(state.dirty, true);
  assert.deepEqual(state.params, { black: 0, white: 255, mode: 'rgb' });

  model.setParam('black', 40);
  model.setParam('white', 205);
  state = model.getState();
  assert.equal(state.params.black, 40);
  assert.equal(state.params.white, 205);
  assert.equal(state.dirty, true);
  assert.equal(state.result, null);

  state = await model.apply();
  assert.equal(state.status, 'ready');
  assert.equal(state.dirty, false);
  assert.ok(state.result instanceof ImageBuffer);
  assert.equal(state.result.width, image.width);
  assert.equal(state.result.height, image.height);
  assert.equal(state.elapsedMs, state.resultMeta.elapsedMs);
  assert.ok(state.elapsedMs >= 0);
  assert.equal(state.threadsUsed, 1);
  assert.equal(state.resultMeta.method, 'linear');
  assert.equal(state.resultMeta.label, METHODS.linear.label);
  assert.equal(state.resultMeta.name, 'linear.png');
  assert.equal(state.lastMethodLabel, METHODS.linear.label);
  assert.equal(state.resultStats.total, image.width * image.height);
  assert.ok(Number.isFinite(state.resultStats.sharpness));
  assert.equal(histSum(state.resultHistograms.luma), image.width * image.height);
  assert.ok(state.result.data.some((value, index) => value !== image.data[index]));
});

test('setParam clamps range values and parses checkbox values', () => {
  const model = new Lab3Model();
  model.setSource(makeTestImage());
  model.setMethod('linear');
  model.setParam('black', 999);
  model.setParam('white', -20);
  assert.equal(model.getState().params.black, PARAM_DEFS.black.max);
  assert.equal(model.getState().params.white, PARAM_DEFS.white.min);

  model.setMethod('autoLevels');
  model.setParam('perChannel', 'false');
  assert.equal(model.getState().params.perChannel, false);
  model.setParam('perChannel', 'on');
  assert.equal(model.getState().params.perChannel, true);

  assert.throws(() => model.setParam('sigma', 1), /не относится/);
  assert.throws(() => model.setMethod('does-not-exist'), /Неизвестный метод/);
});

test('reset keeps source and clears result; commitResult promotes result', async () => {
  const model = new Lab3Model();
  const image = makeTestImage();
  model.setSource(image, { name: 'commit.png' });
  model.setMethod('linear');
  model.setParam('black', 30);
  model.setParam('white', 220);
  await model.apply();

  let state = model.getState();
  const resultData = Array.from(state.result.data);
  assert.equal(state.status, 'ready');

  state = model.reset();
  assert.equal(state.result, null);
  assert.equal(state.resultHistograms, null);
  assert.equal(state.resultStats, null);
  assert.equal(state.resultMeta, null);
  assert.equal(state.status, 'idle');
  assert.equal(state.dirty, false);
  assert.equal(state.source, image);

  await model.apply();
  state = model.getState();
  assert.equal(state.status, 'ready');
  const committedData = Array.from(state.result.data);

  state = model.commitResult();
  assert.equal(state.result, null);
  assert.equal(state.resultMeta, null);
  assert.equal(state.resultHistograms, null);
  assert.equal(state.resultStats, null);
  assert.equal(state.status, 'idle');
  assert.equal(state.dirty, false);
  assert.ok(state.source instanceof ImageBuffer);
  assert.deepEqual(Array.from(state.source.data), committedData);
  assert.deepEqual(Array.from(state.source.data), resultData);
  assert.equal(state.sourceMeta.committed, true);
  assert.equal(state.sourceMeta.name, 'commit.png');
  assert.equal(state.sourceStats.total, image.width * image.height);
  assert.equal(histSum(state.sourceHistograms.luma), image.width * image.height);

  const unchanged = model.commitResult();
  assert.equal(unchanged.source, state.source);
});

test('switching method clears result, keeps threads and offers fresh defaults', async () => {
  const model = new Lab3Model();
  const image = makeTestImage();
  model.setSource(image);
  model.setParam('threads', 2);
  assert.equal(model.getState().params.threads, 2);

  model.setMethod('unsharp');
  model.setParam('amount', 2.4);
  await model.apply();
  let state = model.getState();
  assert.ok(state.result);

  state = model.setMethod('highBoost');
  assert.equal(state.method, 'highBoost');
  assert.equal(state.result, null);
  assert.equal(state.resultHistograms, null);
  assert.equal(state.resultStats, null);
  assert.equal(state.dirty, true);
  assert.equal(state.status, 'idle');
  assert.equal(state.params.threads, 2);
  assert.equal(state.params.amount, METHODS.highBoost.defaults.amount);
  assert.equal(state.source, image);
  assert.ok(state.sourceHistograms);
});

test('parallel-only methods fall back honestly to one thread in Node', async () => {
  const model = new Lab3Model();
  model.setSource(makeTestImage(28, 20));
  model.setMethod('unsharp');
  model.setParam('threads', 4);
  const state = await model.apply();
  assert.equal(state.status, 'ready');
  assert.equal(state.threadsUsed, 1);
  assert.equal(state.resultMeta.threadsUsed, 1);
  assert.ok(state.result);
});

test('subscribe delivers snapshots and unsubscribe stops notifications', () => {
  const model = new Lab3Model();
  const events = [];
  const unsubscribe = model.subscribe((state) => events.push(state.method));
  model.setMethod('linear');
  model.setMethod('clahe');
  assert.deepEqual(events, ['linear', 'clahe']);

  unsubscribe();
  model.setMethod('boxBlur');
  assert.deepEqual(events, ['linear', 'clahe']);
});

test('apply without a source is a safe no-op', async () => {
  const model = new Lab3Model();
  const state = await model.apply();
  assert.equal(state.status, 'idle');
  assert.equal(state.source, null);
  assert.equal(state.result, null);
});
