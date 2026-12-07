import { renderMarkdown, extractHeadings } from './markdown.js';

const content = document.getElementById('doc-content');
const toc = document.getElementById('toc');
const errorPanel = document.getElementById('doc-error');
const errorDetails = document.getElementById('doc-error-details');
const rawLink = document.getElementById('md-raw-link');
const docTitle = document.getElementById('doc-title');

/**
 * Возвращает абсолютный URL запрошенного Markdown-файла.
 * По умолчанию открывается README.md рядом с doc-viewer.html.
 *
 * @returns {URL}
 */
function getSourceUrl() {
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('src') || 'README.md';
  return new URL(requested, document.baseURI);
}

/**
 * @param {URL} url
 * @returns {boolean}
 */
function isExternal(url) {
  return (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.origin !== window.location.origin;
}

/**
 * Переписывает ссылки и изображения относительно URL исходного Markdown.
 *
 * Благодаря этому:
 * - README.md и docs/REPORT.md открываются внутри doc-viewer.html;
 * - image `docs/analysis/x.svg` из README и `analysis/x.svg` из REPORT
 *   разрешаются в правильные файлы laba4/...;
 * - внешние ссылки открываются в новой вкладке.
 *
 * @param {URL} sourceUrl
 */
function rewriteLinks(sourceUrl) {
  content.querySelectorAll('a[href]').forEach((link) => {
    const original = link.getAttribute('href');
    if (!original || original.startsWith('#')) return;

    let resolved;
    try {
      resolved = new URL(original, sourceUrl);
    } catch (error) {
      return;
    }

    if (/\.(md|markdown)$/i.test(resolved.pathname)) {
      link.setAttribute(
        'href',
        'doc-viewer.html?src=' + encodeURIComponent(resolved.href)
      );
    } else {
      link.setAttribute('href', resolved.href);
    }

    if (isExternal(resolved)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener');
    }
  });

  content.querySelectorAll('img[src]').forEach((image) => {
    const original = image.getAttribute('src');
    if (!original || original.startsWith('data:')) return;
    try {
      image.setAttribute('src', new URL(original, sourceUrl).href);
    } catch (error) {
      /* оставляем исходный src */
    }
  });
}

/**
 * Строит вложенное оглавление по заголовкам Markdown.
 *
 * @param {{level: number, text: string, id: string}[]} headings
 */
function buildToc(headings) {
  if (!headings.length) {
    toc.hidden = true;
    return;
  }

  const list = document.createElement('ul');
  const stack = [{ level: 0, list }];
  const linksById = new Map();

  headings.forEach((heading) => {
    const level = Math.max(1, Math.min(6, heading.level));

    while (stack.length > 1 && level <= stack[stack.length - 1].level) {
      stack.pop();
    }

    const parent = stack[stack.length - 1];
    const item = document.createElement('li');
    item.className = 'toc-level-' + level;

    const link = document.createElement('a');
    link.href = '#' + heading.id;
    link.textContent = heading.text;
    linksById.set(heading.id, link);

    item.appendChild(link);
    parent.list.appendChild(item);

    const childList = document.createElement('ul');
    item.appendChild(childList);
    stack.push({ level, list: childList });
  });

  toc.querySelector('.toc-list')?.remove();
  const nav = document.createElement('div');
  nav.className = 'toc-list';
  nav.appendChild(list);
  toc.appendChild(nav);
  toc.hidden = false;

  setupActiveHeading(headings, linksById);
}

/**
 * Подсвечивает в оглавлении заголовок, который сейчас виден.
 *
 * @param {{id: string}[]} headings
 * @param {Map<string, HTMLAnchorElement>} linksById
 */
function setupActiveHeading(headings, linksById) {
  let activeLink = null;

  const activate = (id) => {
    const link = linksById.get(id);
    if (!link || link === activeLink) return;
    if (activeLink) activeLink.classList.remove('active');
    link.classList.add('active');
    activeLink = link;
  };

  if (headings.length) activate(headings[0].id);

  if (!('IntersectionObserver' in window)) return;

  const observed = headings
    .map((heading) => document.getElementById(heading.id))
    .filter(Boolean);

  const visible = new Set();

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      });

      const firstVisible = headings.find((heading) => visible.has(heading.id));
      if (firstVisible) activate(firstVisible.id);
    },
    { rootMargin: '-12% 0px -72% 0px', threshold: [0, 1] }
  );

  observed.forEach((element) => observer.observe(element));
}

/**
 * @param {unknown} error
 */
function showError(error) {
  content.hidden = true;
  toc.hidden = true;
  errorPanel.hidden = false;

  const details = error && error.message ? error.message : String(error);
  if (errorDetails) errorDetails.textContent = details;
}

async function loadDocument() {
  const sourceUrl = getSourceUrl();

  if (rawLink) rawLink.href = sourceUrl.href;

  try {
    if (window.location.protocol === 'file:') {
      throw new Error('fetch недоступен для протокола file:// — нужен локальный HTTP-сервер');
    }

    const response = await fetch(sourceUrl, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error('HTTP ' + response.status + ' ' + (response.statusText || ''));
    }

    const markdownText = await response.text();
    const headings = extractHeadings(markdownText);

    content.innerHTML = renderMarkdown(markdownText);
    content.hidden = false;

    rewriteLinks(sourceUrl);

    const firstHeading = headings.find((heading) => heading.level === 1) || headings[0];
    if (firstHeading) {
      if (docTitle) docTitle.textContent = firstHeading.text;
      document.title = 'Документация — ' + firstHeading.text;
    }

    buildToc(headings);
  } catch (error) {
    showError(error);
  }
}

loadDocument();
