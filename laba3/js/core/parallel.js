import { ImageBuffer, edgeIndex } from './imageBuffer.js';
import { makeGaussianKernel1D, gaussianBlur } from './filters.js';

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function supportsParallel() {
  if (typeof window !== 'undefined' && (window.__LAB3_STANDALONE__ === true || window.location.protocol === 'file:')) return false;
  return typeof Worker === 'function' && typeof window !== 'undefined';
}

export class BlurWorkerPool {
  constructor(threads = 4) {
    this.threads = Math.max(1, Math.trunc(threads) || 1);
    this.workers = [];
  }

  ensureWorkers(count) {
    while (this.workers.length < count) {
      const url = new URL('./blurWorker.js', import.meta.url);
      this.workers.push(new Worker(url, { type: 'module' }));
    }
  }

  runChunk(worker, payload) {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.onmessage = null;
        worker.onerror = null;
      };
      worker.onmessage = (event) => {
        const message = event.data;
        if (message && message.ok) {
          cleanup();
          resolve(message.data);
        } else {
          cleanup();
          reject(new Error(message && message.error ? message.error : 'worker failed'));
        }
      };
      worker.onerror = (event) => {
        cleanup();
        reject(event instanceof Error ? event : new Error(event && event.message ? event.message : 'worker error'));
      };
      worker.postMessage(payload, [payload.stripe.buffer, payload.kernel.buffer]);
    });
  }

  async blur(image, { sigma = 1.2, radius = null, edge = 'reflect', onProgress = null } = {}) {
    const { kernel, radius: r } = makeGaussianKernel1D(sigma, radius);
    const workerCount = Math.min(this.threads, image.height);

    if (!supportsParallel() || workerCount <= 1) {
      const out = gaussianBlur(image, { sigma, radius: r, edge });
      if (onProgress) onProgress(1, 1, 'sync');
      return out;
    }

    this.ensureWorkers(workerCount);
    const activeWorkers = Math.min(this.workers.length, image.height);
    const rowsPerChunk = Math.ceil(image.height / activeWorkers);
    const chunks = [];
    for (let start = 0; start < image.height; start += rowsPerChunk) {
      chunks.push({ start, rows: Math.min(rowsPerChunk, image.height - start) });
    }

    const { width, height, data } = image;
    const outData = new Uint8ClampedArray(data.length);
    let completed = 0;

    try {
      await Promise.all(chunks.map((chunk, index) => {
        const stripeHeight = chunk.rows + 2 * r;
        const stripe = new Uint8ClampedArray(width * stripeHeight * 4);
        for (let sy = 0; sy < stripeHeight; sy += 1) {
          const sourceY = chunk.start + sy - r;
          const iy = edgeIndex(sourceY, height, edge);
          if (iy < 0) continue;
          const sourceOffset = iy * width * 4;
          const targetOffset = sy * width * 4;
          stripe.set(data.subarray(sourceOffset, sourceOffset + width * 4), targetOffset);
        }

        const payload = {
          stripe,
          width,
          stripeHeight,
          kernel: new Float64Array(kernel),
          radius: r,
          edge,
          coreStart: r,
          coreRows: chunk.rows,
        };

        return this.runChunk(this.workers[index], payload).then((coreData) => {
          const core = new Uint8ClampedArray(coreData);
          outData.set(core, chunk.start * width * 4);
          completed += 1;
          if (onProgress) onProgress(completed, chunks.length);
        });
      }));
    } catch (error) {
      this.terminate();
      const out = gaussianBlur(image, { sigma, radius: r, edge });
      if (onProgress) onProgress(chunks.length, chunks.length, error);
      return out;
    }

    return new ImageBuffer(width, height, outData);
  }

  terminate() {
    for (const worker of this.workers) {
      worker.terminate();
    }
    this.workers = [];
  }
}

export async function parallelGaussianBlur(image, {
  sigma = 1.2,
  radius = null,
  edge = 'reflect',
  threads = 4,
  onProgress = null,
} = {}) {
  const pool = new BlurWorkerPool(threads);
  try {
    return await pool.blur(image, { sigma, radius, edge, onProgress });
  } finally {
    pool.terminate();
  }
}

export async function parallelUnsharpMask(image, {
  sigma = 1.2,
  radius = null,
  amount = 1.0,
  threshold = 0,
  edge = 'reflect',
  lumaOnly = true,
  threads = 4,
  onProgress = null,
} = {}) {
  const blurred = await parallelGaussianBlur(image, { sigma, radius, edge, threads, onProgress });
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const n = width * height;
  const cutoff = Math.abs(threshold);

  if (lumaOnly) {
    const lum = image.luma();
    const blurLum = blurred.luma();
    for (let i = 0, p = 0; i < n; i += 1, p += 4) {
      let diff = lum[i] - blurLum[i];
      if (Math.abs(diff) < cutoff) diff = 0;
      const delta = amount * diff;
      out[p] = clampByte(data[p] + delta);
      out[p + 1] = clampByte(data[p + 1] + delta);
      out[p + 2] = clampByte(data[p + 2] + delta);
      out[p + 3] = data[p + 3];
    }
    return new ImageBuffer(width, height, out);
  }

  for (let p = 0; p < data.length; p += 4) {
    for (let c = 0; c < 3; c += 1) {
      let diff = data[p + c] - blurred.data[p + c];
      if (Math.abs(diff) < cutoff) diff = 0;
      out[p + c] = clampByte(data[p + c] + amount * diff);
    }
    out[p + 3] = data[p + 3];
  }
  return new ImageBuffer(width, height, out);
}
