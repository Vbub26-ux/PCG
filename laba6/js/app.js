// Связывание модели сцены с представлениями и DOM-панелью.

import { SceneModel } from './model/sceneModel.js';
import { SceneView } from './view/sceneView.js';
import { ProjectionView } from './view/projectionView.js';
import { PanelView } from './view/panelView.js';

function messageOf(error) {
  if (typeof error === 'string' && error) return error;
  if (error && error.message) return error.message;
  return 'неизвестная ошибка';
}

function startApplication() {
  const model = new SceneModel();
  let latestSnapshot = null;
  let pending = false;
  let panel = null;

  const requestFrame = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    ? window.requestAnimationFrame.bind(window)
    : (callback) => setTimeout(callback, 16);

  function renderSnapshot(snapshot) {
    if (!snapshot) return;
    sceneView.render(snapshot);
    for (const view of projectionViews) view.render(snapshot);
    if (panel) panel.render(snapshot);
  }

  function planRender() {
    if (pending) return;
    pending = true;
    requestFrame(() => {
      pending = false;
      if (latestSnapshot) renderSnapshot(latestSnapshot);
    });
  }

  function apply(mutator) {
    try {
      const snapshot = mutator(model);
      latestSnapshot = snapshot;
      if (panel) panel.setError('');
      planRender();
      return snapshot;
    } catch (error) {
      if (panel) panel.setError(messageOf(error));
      return null;
    }
  }

  panel = new PanelView(document, {
    onTransformChange: (params) => apply((m) => m.setTransformParams(params)),
    onShowOriginal: (flag) => apply((m) => m.setShowOriginal(flag)),
    onResetTransform: () => apply((m) => m.resetTransform()),
    onResetView: () => apply((m) => m.resetView()),
    onCameraDistance: (value) => apply((m) => m.setView({ cameraDistance: value })),
  });

  const sceneView = new SceneView(document.getElementById('scene-canvas'), {
    onViewChange: (partial) => apply((m) => m.setView(partial)),
  });

  const projectionViews = [
    new ProjectionView(document.getElementById('proj-xy'), 'xy'),
    new ProjectionView(document.getElementById('proj-xz'), 'xz'),
    new ProjectionView(document.getElementById('proj-yz'), 'yz'),
  ];

  latestSnapshot = model.snapshot();
  if (panel) panel.setError('');
  renderSnapshot(latestSnapshot);
}

function boot() {
  try {
    startApplication();
  } catch (error) {
    console.error(error);
    const status = document.getElementById('status-line');
    if (status) {
      status.className = 'status-line status-line--error';
      status.textContent = `Не удалось запустить приложение: ${messageOf(error)}. Откройте страницу через локальный HTTP-сервер.`;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
