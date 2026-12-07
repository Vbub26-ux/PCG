import { runBenchmark } from './benchmark.js';

self.onmessage = (event) => {
  const data = event.data || {};
  const id = data.id;
  try {
    const result = runBenchmark(data.options || {}, {
      onProgress: (progress) => {
        self.postMessage({ id, type: 'progress', progress });
      },
    });
    self.postMessage({ id, type: 'done', result });
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    self.postMessage({ id, type: 'error', message });
  }
};
