import * as THREE from 'three';
import { depthFromDrag, mmPerPixel } from './extrude.js';

const $ = (id) => document.getElementById(id);

/**
 * Viewport UI for the extrude operation: the value panel, the draggable arrow, and the
 * pointer/keyboard handling that applies or cancels it. Operation rules live in ./extrude.js.
 *
 * @param {object} deps
 * @param {object} deps.operations      Manager from createOperations().
 * @param {object} deps.state           App state (selection, parsed items, zUpGroup, ghostGroup).
 * @param {() => object} deps.getCamera
 * @param {object} deps.controls        OrbitControls; middle-drag pans while extruding.
 * @param {object} deps.renderer
 * @param {object} deps.modelHolder     Group holding the model (rotated from Z-up to the Y-up scene).
 * @param {HTMLElement} deps.canvasWrap
 * @param {() => number} deps.getDefaultDepth
 * @param {() => {x: number, y: number} | null} deps.getAnchor  Last pointer position, used to place the panel.
 * @param {() => void} deps.refresh     Re-render the shape list and rebuild the mesh.
 * @param {() => void} deps.onStart
 */
export function createExtrudeUi(deps) {
  const { operations, state, getCamera, controls, renderer, modelHolder, canvasWrap } = deps;
  const panel = $('extrude-panel');
  const input = $('extrude-depth');
  const handle = $('extrude-handle');
  const errorEl = $('extrude-error');
  let session = null;

  function anchorInCanvas(rect) {
    const anchor = session.anchor;
    return {
      x: (anchor?.x ?? rect.left + rect.width / 2) - rect.left,
      y: (anchor?.y ?? rect.top + rect.height / 2) - rect.top,
    };
  }

  function positionPanel(force = false) {
    const rect = canvasWrap.getBoundingClientRect();
    const { x, y } = anchorInCanvas(rect);
    const panelWidth = panel.offsetWidth;
    const panelHeight = panel.offsetHeight;
    const arrow = handle.getBoundingClientRect();
    const arrowLeft = arrow.left - rect.left;
    const arrowTop = arrow.top - rect.top;
    const overlap = (left, top) =>
      Math.max(0, Math.min(left + panelWidth, arrowLeft + arrow.width) - Math.max(left, arrowLeft)) *
      Math.max(0, Math.min(top + panelHeight, arrowTop + arrow.height) - Math.max(top, arrowTop));
    if (!force && overlap(parseFloat(panel.style.left), parseFloat(panel.style.top)) === 0) return;

    const clampX = (value) => Math.max(0, Math.min(rect.width - panelWidth, value));
    const clampY = (value) => Math.max(0, Math.min(rect.height - panelHeight, value));
    const candidates = [
      [x + 24, y], [x - panelWidth - 24, y],
      [x + 24, y - panelHeight - 24], [x - panelWidth - 24, y - panelHeight - 24],
    ].map(([left, top]) => [clampX(left), clampY(top)]);
    candidates.sort((a, b) => overlap(...a) - overlap(...b));
    panel.style.left = `${candidates[0][0]}px`;
    panel.style.top = `${candidates[0][1]}px`;
  }

  function positionHandle() {
    const camera = getCamera();
    const bounds = new THREE.Box3();
    modelHolder.updateWorldMatrix(true, true);
    camera.updateMatrixWorld();
    for (const child of state.zUpGroup.children) {
      if (state.selectedShapeIds.has(child.userData.shapeId)) {
        bounds.union(new THREE.Box3().setFromObject(child));
      }
    }
    for (const child of state.ghostGroup.children) {
      bounds.union(new THREE.Box3().setFromObject(child));
    }

    const rect = canvasWrap.getBoundingClientRect();
    let { x, y } = anchorInCanvas(rect);
    if (!bounds.isEmpty()) {
      const top = bounds.getCenter(new THREE.Vector3());
      top.y = bounds.max.y;
      top.project(camera);
      x = (top.x + 1) * rect.width / 2;
      y = (1 - top.y) * rect.height / 2;
    }
    handle.style.left = `${Math.max(20, Math.min(rect.width - 20, x))}px`;
    handle.style.top = `${Math.max(72, Math.min(rect.height, y))}px`;
  }

  function reposition(force = false) {
    if (!session) return;
    positionHandle();
    positionPanel(force);
  }

  function showError(message) {
    errorEl.textContent = message;
    positionPanel(true);
  }

  function preview(value) {
    const result = operations.preview(value);
    if (!result.ok) {
      showError(result.error);
      return false;
    }
    errorEl.textContent = '';
    deps.refresh();
    return true;
  }

  function start() {
    if (session) return;
    const items = (state.parsed?.items || []).filter((item) => state.selectedShapeIds.has(item.id));
    const operation = operations.start('extrude', items, { defaultDepth: deps.getDefaultDepth() });
    if (!operation) return;
    session = {
      anchor: deps.getAnchor(),
      drag: null,
      previousMiddleButton: controls.mouseButtons.MIDDLE,
    };
    deps.onStart();
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    input.value = operation.initialValue;
    errorEl.textContent = '';
    panel.classList.remove('hidden');
    handle.classList.remove('hidden');
    reposition(true);
    input.focus();
    input.select();
  }

  function finish(apply, focusCanvas = true) {
    if (!session) return;
    if (apply) {
      const result = operations.commit(input.valueAsNumber);
      if (!result.ok) {
        showError(result.error);
        input.focus();
        return;
      }
    } else {
      operations.cancel();
    }
    deps.refresh();
    if (session.drag && handle.hasPointerCapture(session.drag.pointerId)) {
      handle.releasePointerCapture(session.drag.pointerId);
    }
    controls.mouseButtons.MIDDLE = session.previousMiddleButton;
    session = null;
    panel.classList.add('hidden');
    handle.classList.add('hidden');
    if (focusCanvas) renderer.domElement.focus({ preventScroll: true });
  }

  function cancel(focusCanvas = true) {
    if (!session) return false;
    finish(false, focusCanvas);
    return true;
  }

  /** Handles Enter/Escape while active. Returns true when the key event was consumed. */
  function handleKeydown(e) {
    if (!session || (e.key !== 'Escape' && e.key !== 'Enter')) return false;
    e.preventDefault();
    e.stopPropagation();
    finish(e.key === 'Enter');
    return true;
  }

  $('extrude-btn').addEventListener('click', start);
  $('extrude-apply').addEventListener('click', () => finish(true));
  $('extrude-cancel').addEventListener('click', () => finish(false));
  input.addEventListener('input', () => {
    if (session) preview(input.valueAsNumber);
  });

  handle.addEventListener('pointerdown', (e) => {
    if (!session || e.button !== 0) return;
    const depth = input.valueAsNumber;
    if (!preview(depth)) {
      input.focus();
      return;
    }
    e.preventDefault();
    const rect = canvasWrap.getBoundingClientRect();
    const camera = getCamera();
    session.drag = {
      pointerId: e.pointerId,
      startY: e.clientY,
      initialDepth: depth,
      mmPerPixel: camera.isOrthographicCamera
        ? (camera.top - camera.bottom) / (camera.zoom * rect.height)
        : mmPerPixel(camera.position.distanceTo(controls.target), camera.fov, rect.height),
    };
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener('pointermove', (e) => {
    const drag = session?.drag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const depth = depthFromDrag(drag.initialDepth, drag.startY - e.clientY, drag.mmPerPixel);
    if (depth !== input.valueAsNumber) {
      input.value = depth;
      preview(depth);
    }
  });

  function endDrag(e) {
    if (!session?.drag || session.drag.pointerId !== e.pointerId) return;
    session.drag = null;
    if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
    input.focus();
    input.select();
  }
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);

  window.addEventListener('resize', () => reposition(true));
  controls.addEventListener('change', () => reposition());

  return {
    get active() {
      return session !== null;
    },
    start,
    finish,
    cancel,
    reposition,
    handleKeydown,
  };
}
