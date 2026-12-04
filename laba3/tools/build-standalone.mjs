#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderMarkdown } from '../js/docs/markdown.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readBuffer(rel) {
  return fs.readFileSync(path.join(ROOT, rel));
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function write(rel, data) {
  const target = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
}

function posixJoin(...parts) {
  return path.posix.normalize(path.posix.join(...parts));
}

/* ----------------------------- D1. Static docs ---------------------------- */

const DOC_SOURCES = ['README.md', 'docs/REPORT.md', 'docs/analysis/summary.md', 'docs/analysis/results.md'];
const existingDocs = DOC_SOURCES.filter(exists);
const generatedDocs = new Map();
for (const source of existingDocs) {
  generatedDocs.set(source, source.replace(/\.md$/i, '.html'));
}
const generatedSet = new Set(generatedDocs.keys());

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function firstHeadingText(markdown, fallback) {
  const match = /^[ \t]*#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(markdown);
  if (!match) return fallback;
  return match[1]
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim() || fallback;
}

function resolveDocHref(href, sourceDir) {
  let base = href;
  let suffix = '';
  const hashIndex = base.indexOf('#');
  if (hashIndex >= 0) {
    suffix = base.slice(hashIndex) + suffix;
    base = base.slice(0, hashIndex);
  }
  const queryIndex = base.indexOf('?');
  if (queryIndex >= 0) {
    suffix = base.slice(queryIndex) + suffix;
    base = base.slice(0, queryIndex);
  }
  if (/^(?:https?:|mailto:|data:|javascript:|vbscript:)/i.test(base)) return null;
  if (!/\.md$/i.test(base)) return null;
  const resolved = posixJoin(sourceDir || '.', base);
  if (!generatedSet.has(resolved)) return null;
  return { base: base.replace(/\.md$/i, '.html'), suffix };
}

function rewriteDocLinks(html, sourceFile) {
  const sourceDir = path.posix.dirname(sourceFile);
  return html.replace(/href="([^"]*)"/g, (match, href) => {
    const resolved = resolveDocHref(href, sourceDir);
    if (!resolved) return match;
    return 'href="' + resolved.base + resolved.suffix + '"';
  });
}

function buildDocs() {
  if (existingDocs.length === 0) return [];
  const docCss = readText('css/doc.css');
  const made = [];
  for (const source of existingDocs) {
    const markdown = readText(source);
    const html = renderMarkdown(markdown);
    const depth = source.split('/').length - 1;
    const appHref = depth === 0 ? 'index.html' : '../'.repeat(depth) + 'index.html';
    const sourceName = path.posix.basename(source);
    const title = firstHeadingText(markdown, sourceName);
    const body = rewriteDocLinks(html, source);
    const doc = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(title)}</title>
  <style>
${docCss}
  </style>
  <style>
    .doc-topbar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; max-width: 960px; margin: 0 auto; padding: 12px 20px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
    .doc-topbar a { color: #2f6bff; text-decoration: none; font-weight: 600; }
    .doc-topbar a:hover { text-decoration: underline; }
    .doc-topbar .doc-source-note { color: #64748b; }
  </style>
</head>
<body>
  <nav class="doc-topbar" aria-label="Навигация документа">
    <a href="${appHref}">← К приложению</a>
    <span class="doc-source-note">Исходный Markdown: ${escapeHtml(sourceName)}</span>
  </nav>
  <article class="doc-content">
${body}
  </article>
</body>
</html>
`;
    write(generatedDocs.get(source), doc);
    made.push(generatedDocs.get(source));
  }
  return made;
}

/* -------------------------- D2. Standalone app ---------------------------- */

function resolveModuleId(importer, specifier) {
  if (!specifier.startsWith('.')) return specifier;
  return posixJoin(path.posix.dirname(importer), specifier);
}

function parseImportClause(clause) {
  const text = clause.trim();
  const result = { defaultName: null, namespace: null, named: [] };
  let rest = text;
  if (rest.startsWith('*')) {
    const ns = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(rest);
    if (ns) result.namespace = ns[1];
    return result;
  }
  if (rest.startsWith('{')) {
    const named = parseNamedSpecifiers(rest);
    result.named.push(...named);
    return result;
  }
  const commaIndex = rest.indexOf(',');
  if (commaIndex < 0) {
    const name = /^([A-Za-z_$][\w$]*)$/.exec(rest);
    if (name) result.defaultName = name[1];
    return result;
  }
  result.defaultName = rest.slice(0, commaIndex).trim();
  rest = rest.slice(commaIndex + 1).trim();
  if (rest.startsWith('{')) {
    result.named.push(...parseNamedSpecifiers(rest));
  } else if (rest.startsWith('*')) {
    const ns = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(rest);
    if (ns) result.namespace = ns[1];
  }
  return result;
}

function parseNamedSpecifiers(text) {
  const inner = text.replace(/^\{/, '').replace(/\}$/, '');
  const parts = inner.split(',').map((part) => part.trim()).filter(Boolean);
  const named = [];
  for (const part of parts) {
    const asMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part);
    if (asMatch) {
      named.push({ imported: asMatch[1], local: asMatch[2] });
      continue;
    }
    const plain = /^([A-Za-z_$][\w$]*)$/.exec(part);
    if (plain) named.push({ imported: plain[1], local: plain[1] });
  }
  return named;
}

function collectModuleGraph(entry) {
  const order = [];
  const seen = new Set();

  const walk = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    const source = readText(id);
    const imports = extractImports(source);
    for (const item of imports) {
      const resolved = resolveModuleId(id, item.source);
      if (resolved.startsWith('js/docs/')) continue;
      walk(resolved);
    }
    order.push({ id, source });
  };

  walk(entry);
  return order;
}

function extractImports(source) {
  const imports = [];
  const fromRe = /\bimport\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/g;
  let match;
  while ((match = fromRe.exec(source))) {
    imports.push({ clause: match[1].trim(), source: match[3], index: match.index, length: match[0].length });
  }
  const sideRe = /\bimport\s+(['"])([^'"]+)\1\s*;?/g;
  while ((match = sideRe.exec(source))) {
    if (imports.some((item) => match.index >= item.index && match.index < item.index + item.length)) continue;
    imports.push({ clause: '', source: match[2], index: match.index, length: match[0].length });
  }
  imports.sort((a, b) => b.index - a.index);
  return imports;
}

function collectExports(source) {
  const exports = [];
  const exportRe = /\bexport\s+(async\s+function|function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  let match;
  while ((match = exportRe.exec(source))) {
    exports.push({ exported: match[2], local: match[2] });
  }
  const listRe = /\bexport\s*\{([\s\S]*?)\}\s*;?/g;
  while ((match = listRe.exec(source))) {
    for (const part of match[1].split(',')) {
      const spec = part.trim();
      if (!spec) continue;
      const asMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(spec);
      if (asMatch) exports.push({ exported: asMatch[2], local: asMatch[1] });
      else if (/^[A-Za-z_$][\w$]*$/.test(spec)) exports.push({ exported: spec, local: spec });
    }
  }
  return exports;
}

function transformModule(id, source) {
  let code = source.replace(/\bimport\.meta\.url\b/g, 'document.baseURI');

  const replacements = [];
  for (const item of extractImports(code)) {
    const resolvedId = resolveModuleId(id, item.source);
    let replacement = '';
    if (!item.clause) {
      replacement = `__require(${JSON.stringify(resolvedId)});`;
    } else {
      const parsed = parseImportClause(item.clause);
      const statements = [];
      if (parsed.defaultName) {
        statements.push(`const ${parsed.defaultName} = __require(${JSON.stringify(resolvedId)}).default;`);
      }
      if (parsed.namespace) {
        statements.push(`const ${parsed.namespace} = __require(${JSON.stringify(resolvedId)});`);
      }
      if (parsed.named.length) {
        const bindings = parsed.named.map(({ imported, local }) => (imported === local ? imported : `${imported}: ${local}`));
        statements.push(`const { ${bindings.join(', ')} } = __require(${JSON.stringify(resolvedId)});`);
      }
      replacement = statements.join(' ');
    }
    replacements.push({ index: item.index, length: item.length, replacement });
  }
  for (const item of replacements.sort((a, b) => b.index - a.index)) {
    code = code.slice(0, item.index) + item.replacement + code.slice(item.index + item.length);
  }

  const exports = collectExports(code);
  code = code.replace(/\bexport\s+(async\s+function|function\*?|class|const|let|var)\b/g, '$1');
  code = code.replace(/\bexport\s*\{[\s\S]*?\}\s*;?/g, '');

  const tail = exports.map(({ exported, local }) => `  __exports.${exported} = ${local};`).join('\n');
  return `__define(${JSON.stringify(id)}, function (__exports, __require) {\n${code}\n${tail ? tail + '\n' : ''}});\n`;
}

function buildBundle(entry) {
  const modules = collectModuleGraph(entry);
  const registry = `var __modules = Object.create(null);
var __cache = Object.create(null);
function __define(id, factory) { __modules[id] = factory; }
function __require(id) {
  if (__cache[id]) return __cache[id].exports;
  if (!__modules[id]) throw new Error('Module not found: ' + id);
  var module = { exports: {} };
  __cache[id] = module;
  __modules[id](module.exports, __require);
  return module.exports;
}
`;
  const body = modules.map(({ id, source }) => transformModule(id, source)).join('\n');
  return {
    count: modules.length,
    code: `${registry}${body}\n__require(${JSON.stringify(entry)});\n`,
  };
}

function pngDataUrl(rel) {
  return 'data:image/png;base64,' + readBuffer(rel).toString('base64');
}

function buildStandalone() {
  const bundle = buildBundle('js/app.js');
  const html = readText('index.html');
  const css = readText('css/style.css');
  const manifest = JSON.parse(readText('images/manifest.json'));

  const imageFiles = fs.readdirSync(path.join(ROOT, 'images'))
    .filter((name) => /\.png$/i.test(name))
    .sort();

  const demoUrls = {};
  for (const name of imageFiles) {
    demoUrls[name] = pngDataUrl(`images/${name}`);
  }

  const manifestJson = JSON.stringify(manifest).replace(/</g, '\\u003c');
  const demoJson = JSON.stringify(demoUrls).replace(/</g, '\\u003c');
  const inlineBundle = bundle.code.replace(/<\/script/gi, '<\\/script');

  let out = html.replace(
    '  <link rel="stylesheet" href="css/style.css">',
    '  <style>\n' + css + '\n  </style>',
  );
  out = out.replace(
    /  <script>\s*if \(window\.location\.protocol === 'file:'\)[\s\S]*?<\/script>\n/,
    '',
  );
  out = out.replace(
    '<script type="module" src="js/app.js"></script>',
    `<script>window.__LAB3_STANDALONE__ = true;</script>
  <script>window.__LAB3_MANIFEST__ = ${manifestJson};</script>
  <script>window.__LAB3_DEMO_URLS__ = ${demoJson};</script>
  <script>
${inlineBundle}
  </script>`,
  );
  out = out.replace(
    /<title>[^<]*<\/title>/,
    '<title>Лабораторная работа 3 — автономная версия</title>',
  );
  out = out.replace(
    /(<p class="subtitle">[\s\S]*?<\/p>)/,
    '$1\n        <p class="standalone-badge">Автономная версия (работает без сервера)</p>',
  );
  out = out.replace(
    '</head>',
    '  <style>.standalone-badge { display: inline-block; margin: 8px 0 0; padding: 3px 10px; border-radius: 999px; background: rgba(47, 107, 255, 0.12); color: #2f6bff; font-size: 12px; font-weight: 600; }</style>\n</head>',
  );

  write('standalone.html', out);
  return { bundleCount: bundle.count, imageCount: imageFiles.length, size: Buffer.byteLength(out) };
}

/* --------------------------------- Run ----------------------------------- */

const docs = buildDocs();
const standalone = buildStandalone();

console.log('Сгенерированы документы:');
for (const doc of docs) console.log('  - ' + doc);
console.log(`Модулей в бандле: ${standalone.bundleCount}`);
console.log(`Изображений: ${standalone.imageCount}`);
console.log(`standalone.html: ${(standalone.size / 1024 / 1024).toFixed(2)} МБ (${standalone.size} байт)`);
