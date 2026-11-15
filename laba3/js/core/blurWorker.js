import { convolveStripeRGBA } from './filters.js';

self.onmessage = (event) => {
  try {
    const {
      stripe,
      width,
      stripeHeight,
      kernel,
      radius,
      edge,
      coreStart,
      coreRows,
    } = event.data;
    const data = convolveStripeRGBA(
      stripe,
      width,
      stripeHeight,
      kernel,
      radius,
      edge,
      coreStart,
      coreRows,
    );
    self.postMessage({ ok: true, data }, [data.buffer]);
  } catch (error) {
    self.postMessage({ ok: false, error: error && error.message ? error.message : String(error) });
  }
};
