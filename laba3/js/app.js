import { ImageBuffer } from './core/imageBuffer.js';
import { METHODS, Lab3Model } from './model/lab3Model.js';
import { Lab3View } from './view/lab3View.js';

const MAX_PIXELS = 24_000_000;
const STANDALONE = typeof window !== 'undefined' && window.__LAB3_STANDALONE__ === true;

const FALLBACK_GALLERY = [
  {
    file: 'detail-sharp.png',
    title: 'Эталон: резкий детальный сюжет',
    tag: 'эталон',
    recommended: 'unsharp',
  },
  {
    file: 'detail-blurred.png',
    title: 'Размытие: потеря микродеталей',
    tag: 'размытие',
    recommended: 'unsharp',
  },
  {
    file: 'detail-noisy.png',
    title: 'Шум: гауссов цветной шум',
    tag: 'шум',
    recommended: 'unsharp',
  },
  {
    file: 'detail-lowcontrast.png',
    title: 'Низкий контраст: узкая гистограмма',
    tag: 'низкий контраст',
    recommended: 'linear',
  },
  {
    file: 'detail-dark.png',
    title: 'Тень: недоэкспонированная сцена',
    tag: 'тень',
    recommended: 'clahe',
  },
  {
    file: 'detail-overexposed.png',
    title: 'Пересвет: выбитые света',
    tag: 'пересвет',
    recommended: 'clahe',
  },
  {
    file: 'detail-mixed.png',
    title: 'Смешанное: контраст, размытие и шум',
    tag: 'смешанное',
    recommended: 'clahe',
  },
  {
    file: 'gradient-narrow.png',
    title: 'Градиент: узкий диапазон',
    tag: 'градиент',
    recommended: 'equalizeHSV',
  },
  {
    file: 'text-lowcontrast.png',
    title: 'Текст: тонкие линии на сером',
    tag: 'текст',
    recommended: 'clahe',
  },
];

const model = new Lab3Model();
const view = new Lab3View(document);

let manifest = [];
let activeFile = null;
let loadSequence = 0;

function basename(path) {
  if (!path) return '';
  return String(path).split(/[\\/]/).pop();
}

function messageOf(error) {
  if (typeof error === 'string' && error) return error;
  if (error && error.message) return error.message;
  return 'неизвестная ошибка';
}

function threadsRu(count) {
  const n = Math.abs(Math.trunc(count)) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return `${count} потоков`;
  if (n1 === 1) return `${count} поток`;
  if (n1 >= 2 && n1 <= 4) return `${count} потока`;
  return `${count} потоков`;
}

function findItem(file) {
  const name = basename(file);
  return manifest.find((item) => basename(item.file) === name) || null;
}

function updateGallery() {
  view.renderGallery(manifest, activeFile);
}

async function loadManifest() {
  if (typeof window !== 'undefined' && Array.isArray(window.__LAB3_MANIFEST__) && window.__LAB3_MANIFEST__.length > 0) {
    return window.__LAB3_MANIFEST__;
  }
  try {
    const response = await fetch('images/manifest.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('manifest.json пуст или имеет неверный формат');
    }
    return data;
  } catch (error) {
    view.toast(
      `Не удалось прочитать images/manifest.json (${messageOf(error)}). Показан встроенный список демонстраций. Запускайте приложение через HTTP: python3 -m http.server.`,
      'error',
    );
    return FALLBACK_GALLERY;
  }
}

function imageElement(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('браузер не смог декодировать изображение'));
    image.src = url;
  });
}

function sourceSize(source) {
  const width = Number(source.naturalWidth || source.width);
  const height = Number(source.naturalHeight || source.height);
  if (!(width > 0) || !(height > 0)) {
    throw new Error('не удалось определить размеры изображения');
  }
  return { width, height };
}

function bufferFromSource(source, name) {
  const { width, height } = sourceSize(source);
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas 2D недоступен в этом браузере');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);

  if (scale < 1) {
    view.toast(
      `Изображение уменьшено с ${width} × ${height} до ${targetWidth} × ${targetHeight}: лимит ${Math.round(MAX_PIXELS / 1_000_000)} Мп.`,
      'info',
    );
  }

  return new ImageBuffer(targetWidth, targetHeight, imageData.data);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('не удалось прочитать файл изображения'));
    reader.onabort = () => reject(new Error('чтение файла изображения прервано'));
    reader.readAsDataURL(file);
  });
}

async function bufferFromBlob(blob, name) {
  let source = null;
  let objectUrl = null;
  try {
    if (STANDALONE) {
      const dataUrl = await fileToDataUrl(blob);
      source = await imageElement(dataUrl);
      return bufferFromSource(source, name);
    }
    if (typeof createImageBitmap === 'function') {
      try {
        source = await createImageBitmap(blob);
      } catch (error) {
        source = null;
      }
    }
    if (!source) {
      objectUrl = URL.createObjectURL(blob);
      source = await imageElement(objectUrl);
    }
    return bufferFromSource(source, name);
  } finally {
    if (source && typeof source.close === 'function') source.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function bufferFromUrl(url, name) {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    return await bufferFromBlob(blob, name);
  } catch (fetchError) {
    let image = null;
    try {
      image = await imageElement(url);
      return bufferFromSource(image, name);
    } catch (imageError) {
      throw new Error(`${messageOf(fetchError)}; ${messageOf(imageError)}`);
    }
  }
}

function setLoadedSource(buffer, name, demo) {
  const match = findItem(name);
  activeFile = match ? match.file : null;
  model.setSource(buffer, {
    name,
    width: buffer.width,
    height: buffer.height,
    demo: Boolean(demo),
  });
  updateGallery();
}

async function loadDemo(file, methodOverride = null) {
  const sequence = ++loadSequence;
  const item = findItem(file) || { file, recommended: null };
  activeFile = item.file || file;
  updateGallery();

  try {
    const name = basename(item.file || file);
    let buffer;
    if (STANDALONE && window.__LAB3_DEMO_URLS__ && window.__LAB3_DEMO_URLS__[name]) {
      const image = await imageElement(window.__LAB3_DEMO_URLS__[name]);
      buffer = bufferFromSource(image, name);
    } else {
      buffer = await bufferFromUrl(`images/${name}`, name);
    }
    if (sequence !== loadSequence) return;
    setLoadedSource(buffer, name, true);

    const method = methodOverride || item.recommended;
    if (method && METHODS[method]) {
      model.setMethod(method);
    }
    await model.apply();
    if (sequence !== loadSequence) return;
    const state = model.getState();
    if (state.status === 'error') {
      view.toast(state.error || 'Не удалось выполнить обработку демонстрации.', 'error');
    }
  } catch (error) {
    if (sequence !== loadSequence) return;
    view.toast(`Не удалось загрузить демонстрацию «${basename(file)}»: ${messageOf(error)}`, 'error');
  }
}

async function handleFile(file) {
  if (!file) return;
  const looksLikeImage = /^image\//.test(file.type)
    || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name || '');
  if (!looksLikeImage) {
    view.toast('Выберите файл изображения: PNG, JPEG, WebP, GIF или BMP.', 'error');
    return;
  }

  const sequence = ++loadSequence;
  try {
    const buffer = await bufferFromBlob(file, file.name || 'изображение');
    if (sequence !== loadSequence) return;
    activeFile = null;
    setLoadedSource(buffer, file.name || 'изображение', false);
    view.toast(
      `Загружено: ${file.name || 'изображение'} · ${buffer.width} × ${buffer.height}`,
      'success',
    );
  } catch (error) {
    if (sequence !== loadSequence) return;
    view.toast(`Не удалось открыть изображение: ${messageOf(error)}`, 'error');
  }
}

async function handleApply() {
  const state = model.getState();
  if (!state.source || state.status === 'processing') return;
  await model.apply();
  const next = model.getState();
  if (next.status === 'ready') {
    view.toast(
      `«${next.lastMethodLabel}» готово за ${Math.round(next.elapsedMs)} мс · ${threadsRu(next.threadsUsed)}.`,
      'success',
    );
  }
}

function handleReset() {
  if (!model.getState().result) return;
  model.reset();
  view.toast('Результат сброшен. Исходное изображение сохранено.', 'info');
}

function handleCommit() {
  const state = model.getState();
  if (!state.result) return;
  model.commitResult();
  activeFile = null;
  updateGallery();
  view.toast('Результат принят как новое исходное изображение. Метод можно применить повторно.', 'success');
}

function safeBaseName(name) {
  return String(name || 'изображение')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '') || 'изображение';
}

function handleSave() {
  const state = model.getState();
  if (!state.result) {
    view.toast('Сначала выполните обработку — сохранять пока нечего.', 'error');
    return;
  }
  const result = state.result;
  const canvas = document.createElement('canvas');
  canvas.width = result.width;
  canvas.height = result.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    view.toast('canvas 2D недоступен — сохранение невозможно.', 'error');
    return;
  }
  ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0);

  const sourceName = state.sourceMeta ? state.sourceMeta.name : 'изображение';
  const method = state.resultMeta ? state.resultMeta.method : state.method;
  const fileName = `${safeBaseName(sourceName)}_${method}.png`;

  canvas.toBlob((blob) => {
    if (!blob) {
      view.toast('Браузер не смог сформировать PNG.', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    view.toast(`Сохранено: ${fileName}`, 'success');
  }, 'image/png');
}

view.bind({
  onFile: handleFile,
  onDemo: (file) => { loadDemo(file); },
  onMethod: (id) => {
    try {
      model.setMethod(id);
    } catch (error) {
      view.toast(messageOf(error), 'error');
    }
  },
  onParam: (name, value) => {
    try {
      model.setParam(name, value);
    } catch (error) {
      view.toast(messageOf(error), 'error');
    }
  },
  onApply: handleApply,
  onReset: handleReset,
  onCommit: handleCommit,
  onSave: handleSave,
  onChannel: () => {},
  onLogScale: () => {},
  onZoom: () => {},
  onHelp: (open) => {
    if (open) view.openHelp();
    else view.closeHelp();
  },
  onScenario: ({ file, method }) => {
    if (!file) return;
    loadDemo(file, method);
  },
});

model.subscribe((state) => view.render(state));
view.render(model.getState());

window.lab3 = { model, view };

async function init() {
  manifest = await loadManifest();
  updateGallery();

  const preferred = manifest.find((item) => basename(item.file) === 'detail-blurred.png')
    || manifest[0];
  if (!preferred) {
    view.toast('В списке демонстраций нет изображений. Загрузите файл вручную.', 'error');
    return;
  }
  const method = basename(preferred.file) === 'detail-blurred.png'
    ? 'unsharp'
    : preferred.recommended;
  await loadDemo(preferred.file, method);
}

init().catch((error) => {
  view.toast(`Не удалось запустить приложение: ${messageOf(error)}`, 'error');
});
