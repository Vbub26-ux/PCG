#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import process from 'node:process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const parsedPort = Number.parseInt(process.env.PORT || '8000', 10);
const BASE_PORT = Number.isFinite(parsedPort) ? parsedPort : 8000;
const MAX_PORT = BASE_PORT + 20;
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json5': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

const NO_STORE_TYPES = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.json5',
  '.md',
]);

function contentTypeFor(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function sendError(res, statusCode, message, headOnly = false) {
  const body = `${statusCode} ${message}\n`;
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(headOnly ? undefined : body);
}

function resolveRequestPath(requestUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
  } catch {
    return null;
  }

  let resolved = path.resolve(ROOT, '.' + pathname);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    return null;
  }

  return resolved;
}

function handleRequest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('405 Method Not Allowed\n');
    return;
  }

  const headOnly = req.method === 'HEAD';
  const resolved = resolveRequestPath(req.url || '/');
  if (!resolved) {
    sendError(res, 400, 'Bad Request', headOnly);
    return;
  }

  fs.stat(resolved, (statErr, stats) => {
    if (statErr) {
      sendError(res, 404, 'Not Found', headOnly);
      return;
    }

    let target = resolved;
    if (stats.isDirectory()) {
      target = path.join(resolved, 'index.html');
      if (!target.startsWith(ROOT + path.sep)) {
        sendError(res, 404, 'Not Found', headOnly);
        return;
      }
    }

    fs.stat(target, (fileErr, fileStats) => {
      if (fileErr || !fileStats.isFile()) {
        sendError(res, 404, 'Not Found', headOnly);
        return;
      }

      const ext = path.extname(target).toLowerCase();
      const headers = {
        'Content-Type': contentTypeFor(target),
        'Content-Length': fileStats.size,
        'Cache-Control': NO_STORE_TYPES.has(ext) ? 'no-store' : 'public, max-age=3600',
      };

      res.writeHead(200, headers);
      if (headOnly) {
        res.end();
        return;
      }

      const stream = fs.createReadStream(target);
      stream.on('error', () => {
        if (!res.headersSent) {
          sendError(res, 500, 'Internal Server Error');
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  });
}

function openBrowser(url) {
  if (process.env.NO_OPEN === '1') return;

  try {
    let child;
    if (process.platform === 'darwin') {
      child = spawn('open', [url], { stdio: 'ignore', detached: true });
    } else if (process.platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      });
    } else {
      child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    }
    child.on('error', () => {});
    child.unref();
  } catch {
    // Never crash if the browser cannot be opened.
  }
}

const server = http.createServer(handleRequest);
server.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

let currentPort = BASE_PORT;
let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (signal) console.log(`\nПолучен ${signal}, остановка сервера...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

function onListenError(err) {
  server.removeListener('error', onListenError);

  if (err && err.code === 'EADDRINUSE') {
    console.warn(`Порт ${currentPort} занят, пробую ${currentPort + 1}...`);
    currentPort += 1;
    setImmediate(tryListen);
    return;
  }
  console.error(`Ошибка сервера: ${err && err.message ? err.message : err}`);
  process.exit(1);
}

function tryListen() {
  if (!Number.isFinite(currentPort) || currentPort > MAX_PORT) {
    console.error(
      `Не удалось запустить сервер: порты ${BASE_PORT}-${MAX_PORT} заняты.\n` +
        `Задайте другой порт, например: PORT=9000 node serve.mjs`
    );
    process.exit(1);
  }

  server.once('error', onListenError);

  server.listen(currentPort, HOST, () => {
    server.removeListener('error', onListenError);
    const url = `http://${HOST}:${currentPort}/`;
    console.log(`Приложение запущено: ${url}`);
    console.log('Остановить: Ctrl+C');
    openBrowser(url);
  });
}

tryListen();
