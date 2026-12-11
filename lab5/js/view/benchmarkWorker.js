import { runSpatialBenchmark } from '../core/benchmark.js';

self.addEventListener('message', (event) => {
  const data = event && event.data ? event.data : {};
  if (data.type !== 'run') return;
  const { config, id } = data;
  try {
    const result = runSpatialBenchmark(config, (progress) => {
      self.postMessage({ type: 'progress', id, progress });
    });
    self.postMessage({ type: 'result', id, result });
  } catch (error) {
    self.postMessage({
      type: 'error',
      id,
      message: error && error.message ? error.message : String(error),
    });
  }
});
