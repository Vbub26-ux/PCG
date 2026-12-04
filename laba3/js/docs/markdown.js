const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

const FENCE_RE = /^\s*(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const HR_RE = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const LIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const DELIM_CELL_RE = /^:?-{3,}:?$/;

let slugState = new Map();

function normalizeLines(markdownText) {
  return String(markdownText == null ? '' : markdownText)
    .replace(/\r\n?/g, '\n')
    .split('\n');
}

function transliterate(value) {
  return Array.from(String(value).toLowerCase())
    .map((char) => (Object.prototype.hasOwnProperty.call(CYRILLIC, char) ? CYRILLIC[char] : char))
    .join('');
}

function makeSlug(text) {
  let base = transliterate(text)
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!base) base = 'section';

  let id = base;
  let counter = 1;
  while (slugState.has(id)) {
    counter += 1;
    id = base + '-' + counter;
  }
  slugState.set(id, true);
  return id;
}

function plainText(markdown) {
  return String(markdown)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|[^\w*])\*([^*]+)\*/g, '$1$2')
    .replace(/(^|[^\w])_([^_]+)_/g, '$1$2')
    .replace(/<((?:https?:\/\/|mailto:)[^>]+)>/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeUrl(value) {
  const url = String(value).trim();
  if (/^(?:javascript|vbscript|data):/i.test(url)) return '#';
  return value;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(rawText) {
  const tokens = [];
  let tokenId = 0;

  const stash = (html) => {
    const key = '\u0000T' + tokenId + '\u0000';
    tokenId += 1;
    tokens.push(html);
    return key;
  };

  let text = String(rawText == null ? '' : rawText);

  text = text.replace(/(`+)([\s\S]*?)\1/g, (match, ticks, code) => {
    const trimmed = code.replace(/^ /, '').replace(/ $/, '');
    return stash('<code>' + escapeHtml(trimmed) + '</code>');
  });

  text = text.replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, (match, url) => {
    const safeUrl = escapeHtml(url);
    const safeText = escapeHtml(url);
    return stash('<a href="' + safeUrl + '">' + safeText + '</a>');
  });

  text = escapeHtml(text);

  text = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+?)(?:\s+&quot;([\s\S]*?)&quot;)?\)/g,
    (match, alt, url, title) => {
      const titleAttr = title ? ' title="' + title + '"' : '';
      return stash('<img src="' + sanitizeUrl(url) + '" alt="' + alt + '"' + titleAttr + ' loading="lazy">');
    }
  );

  text = text.replace(
    /\[([^\]]+)\]\(([^)\s]+?)(?:\s+&quot;([\s\S]*?)&quot;)?\)/g,
    (match, label, url, title) => {
      const titleAttr = title ? ' title="' + title + '"' : '';
      return stash('<a href="' + sanitizeUrl(url) + '"' + titleAttr + '>' + label + '</a>');
    }
  );

  text = text.replace(/\*\*([^*\n]+?)\*\*/g, (match, inner) => stash('<strong>' + inner + '</strong>'));
  text = text.replace(/__([^_\n]+?)__/g, (match, inner) => stash('<strong>' + inner + '</strong>'));
  text = text.replace(/~~([^~\n]+?)~~/g, (match, inner) => stash('<del>' + inner + '</del>'));

  text = text.replace(
    /(^|[^\w*])\*([^*\n]+?)\*(?=[^\w*]|$)/g,
    (match, prefix, inner) => prefix + stash('<em>' + inner + '</em>')
  );
  text = text.replace(
    /(^|[^\w])_([^_\n]+?)_(?=[^\w]|$)/g,
    (match, prefix, inner) => prefix + stash('<em>' + inner + '</em>')
  );

  let result = text;
  let guard = 0;
  while (/\u0000T\d+\u0000/.test(result) && guard < 50) {
    result = result.replace(/\u0000T(\d+)\u0000/g, (match, index) => tokens[Number(index)] || '');
    guard += 1;
  }
  return result;
}

function leadingIndent(line) {
  let width = 0;
  for (const char of line) {
    if (char === ' ') width += 1;
    else if (char === '\t') width += 4;
    else break;
  }
  return width;
}

function matchList(line) {
  const match = LIST_RE.exec(line);
  if (!match) return null;
  const marker = match[2];
  const ordered = /^\d/.test(marker);
  return {
    indent: leadingIndent(match[1]),
    ordered,
    start: ordered ? parseInt(marker, 10) : 1,
    text: match[3]
  };
}

function splitTableRow(row) {
  let value = String(row).trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);

  const cells = [];
  let current = '';
  let inCode = false;
  let tickLength = 0;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];

    if (char === '\\' && value[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }

    if (char === '`') {
      let run = 1;
      while (value[index + run] === '`') run += 1;
      if (!inCode) {
        inCode = true;
        tickLength = run;
      } else if (run === tickLength) {
        inCode = false;
        tickLength = 0;
      }
      current += value.slice(index, index + run);
      index += run - 1;
      continue;
    }

    if (char === '|' && !inCode) {
      cells.push(current);
      current = '';
      continue;
    }

    current += char;
  }

  cells.push(current);
  return cells;
}

function isTableStart(lines, index) {
  if (index + 1 >= lines.length) return false;
  const header = lines[index];
  const delimiter = lines[index + 1];
  if (!header || !header.includes('|') || !delimiter || !delimiter.includes('|')) return false;
  const cells = splitTableRow(delimiter).map((cell) => cell.trim());
  return cells.length > 0 && cells.every((cell) => DELIM_CELL_RE.test(cell));
}

function alignment(cell) {
  const value = cell.trim();
  const left = value.startsWith(':');
  const right = value.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return '';
}

function renderList(lines, start) {
  const first = matchList(lines[start]);
  const baseIndent = first.indent;
  const ordered = first.ordered;
  const tag = ordered ? 'ol' : 'ul';
  const startAttr = ordered && first.start !== 1 ? ' start="' + first.start + '"' : '';

  let html = '<' + tag + startAttr + '>';
  let index = start;

  while (index < lines.length) {
    const item = matchList(lines[index]);
    if (!item || item.indent < baseIndent) break;
    if (item.indent > baseIndent || item.ordered !== ordered) break;

    let content = item.text;
    let isTask = false;
    let taskChecked = false;
    const task = /^\[([ xX])\][ \t]+([\s\S]*)$/.exec(content);
    if (task) {
      isTask = true;
      taskChecked = task[1].toLowerCase() === 'x';
      content = task[2];
    }

    const checkbox = isTask
      ? '<input type="checkbox" disabled' + (taskChecked ? ' checked' : '') + '> '
      : '';

    let itemHtml = '<li' + (isTask ? ' class="task-item"' : '') + '>' + checkbox + renderInline(content);
    index += 1;

    while (index < lines.length) {
      const nested = matchList(lines[index]);
      if (nested && nested.indent > baseIndent) {
        const child = renderList(lines, index);
        itemHtml += child.html;
        index = child.next;
        continue;
      }
      break;
    }

    itemHtml += '</li>';
    html += itemHtml;
  }

  html += '</' + tag + '>';
  return { html, next: index };
}

function isBlockStart(lines, index) {
  const line = lines[index];
  if (FENCE_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (/^[ \t]*>/.test(line)) return true;
  if (matchList(line)) return true;
  if (isTableStart(lines, index)) return true;
  return false;
}

function renderTable(lines, start) {
  const headerCells = splitTableRow(lines[start]);
  const alignments = splitTableRow(lines[start + 1]).map(alignment);
  let index = start + 2;
  const bodyRows = [];

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim() || !line.includes('|')) break;
    if (isBlockStart(lines, index)) break;
    bodyRows.push(splitTableRow(line));
    index += 1;
  }

  const columnCount = headerCells.length;

  const alignAttr = (column) => {
    const value = alignments[column] || '';
    return value ? ' class="align-' + value + '"' : '';
  };

  let html = '<div class="table-wrap"><table><thead><tr>';
  for (let column = 0; column < columnCount; column += 1) {
    html += '<th' + alignAttr(column) + '>' + renderInline((headerCells[column] || '').trim()) + '</th>';
  }
  html += '</tr></thead>';

  if (bodyRows.length) {
    html += '<tbody>';
    for (const row of bodyRows) {
      html += '<tr>';
      for (let column = 0; column < columnCount; column += 1) {
        html += '<td' + alignAttr(column) + '>' + renderInline((row[column] || '').trim()) + '</td>';
      }
      html += '</tr>';
    }
    html += '</tbody>';
  }

  html += '</table></div>';
  return { html, next: index };
}

function parseBlocks(lines) {
  const output = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const fenceToken = fence[1];
      const fenceChar = fenceToken[0];
      const fenceLength = fenceToken.length;
      const info = fence[2].trim();
      const language = info.split(/\s+/)[0].replace(/[^\w+-]/g, '');
      const codeLines = [];
      index += 1;

      while (index < lines.length) {
        const closing = FENCE_RE.exec(lines[index]);
        if (closing && closing[1][0] === fenceChar && closing[1].length >= fenceLength) {
          index += 1;
          break;
        }
        codeLines.push(lines[index]);
        index += 1;
      }

      const classAttr = language ? ' class="language-' + language + '"' : '';
      output.push(
        '<pre class="doc-code"><code' + classAttr + '>' +
        escapeHtml(codeLines.join('\n')) +
        '</code></pre>'
      );
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const id = makeSlug(plainText(text));
      output.push(
        '<h' + level + ' id="' + id + '">' + renderInline(text) + '</h' + level + '>'
      );
      index += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      output.push('<hr>');
      index += 1;
      continue;
    }

    if (/^[ \t]*>/.test(line)) {
      const quoteLines = [];
      while (index < lines.length && /^[ \t]*>/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^[ \t]*>[ \t]?/, ''));
        index += 1;
      }
      output.push('<blockquote>' + parseBlocks(quoteLines) + '</blockquote>');
      continue;
    }

    if (isTableStart(lines, index)) {
      const table = renderTable(lines, index);
      output.push(table.html);
      index = table.next;
      continue;
    }

    if (matchList(line)) {
      const list = renderList(lines, index);
      output.push(list.html);
      index = list.next;
      continue;
    }

    const paragraph = [];
    while (index < lines.length) {
      const current = lines[index];
      if (!current.trim()) break;
      if (paragraph.length > 0 && isBlockStart(lines, index)) break;
      paragraph.push(current.trim());
      index += 1;
    }
    output.push('<p>' + renderInline(paragraph.join(' ')) + '</p>');
  }

  return output.join('\n');
}

export function renderMarkdown(markdownText) {
  slugState = new Map();
  const lines = normalizeLines(markdownText);
  return parseBlocks(lines);
}

export function extractHeadings(markdownText) {
  slugState = new Map();
  const lines = normalizeLines(markdownText);
  const headings = [];
  let openFence = null;

  for (const line of lines) {
    const fence = FENCE_RE.exec(line);
    if (fence) {
      if (!openFence) {
        openFence = { char: fence[1][0], length: fence[1].length };
        continue;
      }
      if (fence[1][0] === openFence.char && fence[1].length >= openFence.length) {
        openFence = null;
      }
      continue;
    }
    if (openFence) continue;

    const heading = HEADING_RE.exec(line);
    if (!heading) continue;
    const text = plainText(heading[2]);
    headings.push({
      level: heading[1].length,
      text,
      id: makeSlug(text)
    });
  }

  return headings;
}
