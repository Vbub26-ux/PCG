/**
 * Pitteway implicit-conic rasterization (octant-based incremental tracking).
 *
 * Faithful JavaScript port of the `Conic` / `GetOctant` routines from
 * jvanaken1/conic-draw (conic.cpp), adapted from Foley & van Dam,
 * "Computer Graphics: Principles and Practice", 2nd ed., 1990, pp. 945-961.
 *
 * The conic is the implicit curve
 *
 *     S(x, y) = A*x^2 + B*x*y + C*y^2 + D*x + E*y + F = 0
 *
 * `drawConicArc` follows one arc from (xs, ys) to (xe, ye). `drawConicFull`
 * traces the whole conic by passing the same start and end point.
 *
 * Coefficients are expected to be integers for the shapes used by the lab.
 * The reference algorithm performs C++ integer division (truncation toward
 * zero) at several points; `Math.trunc` reproduces that behaviour exactly.
 */

/**
 * Determine the octant of the gradient (dfdx, dfdy) using the encoding of the
 * reference implementation. Returns a value in 1..8.
 *
 * @param {number} dfdx partial derivative with respect to x
 * @param {number} dfdy partial derivative with respect to y
 * @returns {number} octant code 1..8
 */
export function getOctant(dfdx, dfdy) {
  let oct = 0;
  if (dfdx < 0) {
    oct = 7;
    dfdx = -dfdx;
  }
  if (dfdy > 0) {
    oct ^= 3;
    dfdy = -dfdy;
  }
  if (dfdx > -dfdy) {
    oct ^= 1;
  }
  return ++oct;
}

/**
 * @typedef {Object} IRasterTarget
 * @property {(x: number, y: number, intensity: number) => void} setPixel
 */

/**
 * Draw a single conic arc from (xs, ys) to (xe, ye).
 *
 * @param {IRasterTarget} target raster target with setPixel(x, y, intensity)
 * @param {number} xs start x (integer)
 * @param {number} ys start y (integer)
 * @param {number} xe end x (integer)
 * @param {number} ye end y (integer)
 * @param {number} A quadratic coefficient of x^2
 * @param {number} B quadratic coefficient of x*y
 * @param {number} C quadratic coefficient of y^2
 * @param {number} D linear coefficient of x
 * @param {number} E linear coefficient of y
 * @param {number} F constant term
 * @param {{filter?: (x: number, y: number) => boolean, maxSteps?: number}} [options]
 * @returns {{plots: number}} number of pixels written
 */
export function drawConicArc(target, xs, ys, xe, ye, A, B, C, D, E, F, options = {}) {
  const filter = options.filter;
  const maxSteps = Number.isFinite(options.maxSteps) ? options.maxSteps : 1_000_000;

  let x, y, swap, octant, octantCount, pixelCount;
  let dxsquare, dysquare, dxdiag, dydiag;
  let d, u, v, k1, k2, k3, dSdx, dSdy;

  let plots = 0;
  let steps = 0;

  const drawPixel = (px, py) => {
    if (typeof filter === 'function' && !filter(px, py)) return;
    target.setPixel(px, py, 1);
    plots += 1;
  };

  // Straight Bresenham fallback used to reach the endpoint after the final
  // octant. Counts each plotted pixel.
  const drawLine = (x0, y0, x1, y1) => {
    let cx = Math.trunc(x0);
    let cy = Math.trunc(y0);
    const ex = Math.trunc(x1);
    const ey = Math.trunc(y1);
    const dx = Math.abs(ex - cx);
    const dy = -Math.abs(ey - cy);
    const sx = cx < ex ? 1 : -1;
    const sy = cy < ey ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      drawPixel(cx, cy);
      if (cx === ex && cy === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        cx += sx;
      }
      if (e2 <= dx) {
        err += dx;
        cy += sy;
      }
    }
  };

  octant = getOctant(D, E);
  if (xs !== xe || ys !== ye) {
    x = xe - xs;
    y = ye - ys;
    dSdx = 2 * A * x + B * y + D;
    dSdy = B * x + 2 * C * y + E;
    octantCount = getOctant(dSdx, dSdy) - octant;
    if (octantCount < 0) octantCount += 8;
  } else {
    octantCount = 8;
  }

  dxdiag = 1;
  dydiag = 1;
  dxsquare = 0;
  dysquare = 0;
  if ((octant + 1) & 4) {
    D = -D;
    dxdiag = -1;
  }
  if ((octant - 1) & 4) {
    E = -E;
    dydiag = -1;
  }
  if ((octant - 1) & 2) B = -B;

  if (octant & 2) {
    dysquare = dydiag;
    swap = A;
    A = C;
    C = swap;
    swap = D;
    D = E;
    E = swap;
  } else {
    dxsquare = dxdiag;
  }

  A *= 4;
  B *= 4;
  C *= 4;
  D *= 4;
  E *= 4;
  F *= 4;

  d = A + Math.trunc(B / 2) + Math.trunc(C / 4) + D + Math.trunc(E / 2) + F;
  u = A + Math.trunc(B / 2) + D;
  v = A + Math.trunc(B / 2) + D + E;
  k1 = 2 * A;
  k2 = 2 * A + B;
  k3 = 2 * A + 2 * B + 2 * C;
  if (!(octant & 1)) {
    d = -d;
    k1 = -k1;
    u = -u;
    k2 = -k2;
    v = -v;
    k3 = -k3;
  }

  x = xs;
  y = ys;
  pixelCount = -1;

  for (;;) {
    if (!octantCount) {
      if (octant & 2) pixelCount = 1 + Math.abs(ye - y);
      else pixelCount = 1 + Math.abs(xe - x);
    }
    while ((u > 0 || (octant & 1)) && (v < 0 || (~octant & 1))) {
      drawPixel(x, y);
      if (++steps > maxSteps) return { plots };
      if (--pixelCount === 0) return { plots };
      if (d < 0) {
        x += dxsquare;
        y += dysquare;
        u += k1;
        v += k2;
        d += u;
      } else {
        x += dxdiag;
        y += dydiag;
        u += k2;
        v += k3;
        d += v;
      }
    }
    if (--octantCount < 0) {
      drawLine(x, y, xe, ye);
      return { plots };
    }
    if (++octant & 1) {
      d = -d - u + v - k1 + k2;
      v = -2 * u + v - k1 + k2;
      u = -u - k1 + k2;
      k3 = -4 * k1 + 4 * k2 - k3;
      k2 = -2 * k1 + k2;
      k1 = -k1;
      swap = dxdiag;
      dxdiag = -dydiag;
      dydiag = swap;
    } else {
      d = -d + u - Math.trunc(v / 2) + Math.trunc(k2 / 2) - Math.trunc((3 * k3) / 8);
      u = u - v + Math.trunc(k2 / 2) - Math.trunc(k3 / 2);
      v = -v + k2 - Math.trunc(k3 / 2);
      k1 = -k1 + 2 * k2 - k3;
      k2 = k2 - k3;
      k3 = -k3;
      swap = dxsquare;
      dxsquare = -dysquare;
      dysquare = swap;
    }
  }
}

/**
 * Draw a complete conic by tracing an arc whose start and end coincide.
 *
 * @param {IRasterTarget} target raster target with setPixel(x, y, intensity)
 * @param {number} x0 start/end x (integer)
 * @param {number} y0 start/end y (integer)
 * @param {number} A quadratic coefficient of x^2
 * @param {number} B quadratic coefficient of x*y
 * @param {number} C quadratic coefficient of y^2
 * @param {number} D linear coefficient of x
 * @param {number} E linear coefficient of y
 * @param {number} F constant term
 * @param {{filter?: (x: number, y: number) => boolean, maxSteps?: number}} [options]
 * @returns {{plots: number}} number of pixels written
 */
export function drawConicFull(target, x0, y0, A, B, C, D, E, F, options = {}) {
  return drawConicArc(target, x0, y0, x0, y0, A, B, C, D, E, F, options);
}
