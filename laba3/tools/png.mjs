import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function readChunks(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('decodePNG expects a Buffer');
  }
  if (buffer.length < 8 || PNG_SIGNATURE.some((v, i) => buffer[i] !== v)) {
    throw new Error('not a PNG file: signature mismatch');
  }

  const chunks = [];
  let offset = 8;
  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      throw new Error('truncated PNG chunk header');
    }
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) {
      throw new Error(`truncated PNG chunk ${type}`);
    }
    chunks.push({ type, data: buffer.subarray(dataStart, dataEnd) });
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }
  return chunks;
}

export function decodePNG(buffer) {
  const chunks = readChunks(buffer);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  if (!ihdr || ihdr.data.length !== 13) {
    throw new Error('PNG is missing a valid IHDR chunk');
  }

  const width = ihdr.data.readUInt32BE(0);
  const height = ihdr.data.readUInt32BE(4);
  const bitDepth = ihdr.data[8];
  const colorType = ihdr.data[9];
  const compression = ihdr.data[10];
  const filterMethod = ihdr.data[11];
  const interlace = ihdr.data[12];

  if (width < 1 || height < 1) {
    throw new Error('PNG has invalid dimensions');
  }
  if (bitDepth !== 8) {
    throw new Error(`unsupported PNG bit depth: ${bitDepth} (only 8-bit is supported)`);
  }
  if (colorType !== 2 && colorType !== 6) {
    throw new Error(`unsupported PNG color type: ${colorType} (only RGB=2 and RGBA=6 are supported)`);
  }
  if (compression !== 0) {
    throw new Error(`unsupported PNG compression method: ${compression}`);
  }
  if (filterMethod !== 0) {
    throw new Error(`unsupported PNG filter method: ${filterMethod}`);
  }
  if (interlace !== 0) {
    throw new Error(`unsupported PNG interlace method: ${interlace} (interlaced PNGs are not supported)`);
  }

  const channels = colorType === 6 ? 4 : 3;
  const rowBytes = width * channels;
  const expected = height * (rowBytes + 1);
  const idat = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  if (idat.length === 0) {
    throw new Error('PNG contains no IDAT data');
  }

  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (error) {
    throw new Error(`failed to inflate PNG image data: ${error.message}`);
  }
  if (raw.length !== expected) {
    throw new Error(`unexpected inflated PNG size: got ${raw.length}, expected ${expected}`);
  }

  const pixels = new Uint8Array(height * rowBytes);
  const bpp = channels;
  let pos = 0;

  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos];
    pos += 1;
    if (filter > 4) {
      throw new Error(`unsupported PNG filter type ${filter} in row ${y}`);
    }
    const rowStart = y * rowBytes;
    const prevStart = rowStart - rowBytes;

    for (let x = 0; x < rowBytes; x += 1) {
      const value = raw[pos];
      pos += 1;
      const a = x >= bpp ? pixels[rowStart + x - bpp] : 0;
      const b = y > 0 ? pixels[prevStart + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[prevStart + x - bpp] : 0;

      let reconstructed;
      if (filter === 0) reconstructed = value;
      else if (filter === 1) reconstructed = value + a;
      else if (filter === 2) reconstructed = value + b;
      else if (filter === 3) reconstructed = value + ((a + b) >> 1);
      else reconstructed = value + paeth(a, b, c);

      pixels[rowStart + x] = reconstructed & 255;
    }
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, src = 0, dst = 0; i < width * height; i += 1, src += channels, dst += 4) {
    rgba[dst] = pixels[src];
    rgba[dst + 1] = pixels[src + 1];
    rgba[dst + 2] = pixels[src + 2];
    rgba[dst + 3] = channels === 4 ? pixels[src + 3] : 255;
  }

  return { width, height, data: rgba };
}

function lumaVariance(data, width, height) {
  const n = width * height;
  let sum = 0;
  let sumSq = 0;
  for (let p = 0; p < data.length; p += 4) {
    const v = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

function runSelfTest() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const manifestPath = join(root, 'images', 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  let failures = 0;

  for (const item of manifest) {
    const filePath = join(root, 'images', item.file);
    try {
      const decoded = decodePNG(readFileSync(filePath));
      const variance = lumaVariance(decoded.data, decoded.width, decoded.height);
      const rgbaLengthOk = decoded.data.length === decoded.width * decoded.height * 4;
      const alphaOk = decoded.data.every((_, i) => i % 4 !== 3 || decoded.data[i] === 255);
      if (!rgbaLengthOk) throw new Error('RGBA buffer length mismatch');
      if (!alphaOk) throw new Error('RGB image did not decode to opaque alpha');
      if (decoded.width !== 900 || decoded.height !== 600) {
        throw new Error(`unexpected dimensions ${decoded.width}x${decoded.height}`);
      }
      if (!(variance > 1)) throw new Error(`image variance too low: ${variance}`);
      console.log(`ok ${item.file} ${decoded.width}x${decoded.height} lumaVariance=${variance.toFixed(2)}`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${item.file}: ${error.message}`);
    }
  }

  if (failures > 0) {
    throw new Error(`PNG self-test failed for ${failures} image(s)`);
  }
  console.log(`PNG self-test passed for ${manifest.length} images`);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  runSelfTest();
}
