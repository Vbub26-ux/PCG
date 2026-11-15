export function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function rgbToHsv(r, g, b) {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rf) {
      h = 60 * (((gf - bf) / d) % 6);
    } else if (max === gf) {
      h = 60 * ((bf - rf) / d + 2);
    } else {
      h = 60 * ((rf - gf) / d + 4);
    }
  }
  if (h < 0) h += 360;
  if (h >= 360) h -= 360;

  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function hsvToRgb(h, s, v) {
  let hh = h % 360;
  if (hh < 0) hh += 360;
  const ss = Math.min(1, Math.max(0, s));
  const vv = Math.min(1, Math.max(0, v));

  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let rf = 0;
  let gf = 0;
  let bf = 0;
  if (hh < 60) {
    rf = c; gf = x;
  } else if (hh < 120) {
    rf = x; gf = c;
  } else if (hh < 180) {
    gf = c; bf = x;
  } else if (hh < 240) {
    gf = x; bf = c;
  } else if (hh < 300) {
    rf = x; bf = c;
  } else {
    rf = c; bf = x;
  }

  return [
    Math.round((rf + m) * 255),
    Math.round((gf + m) * 255),
    Math.round((bf + m) * 255),
  ];
}
