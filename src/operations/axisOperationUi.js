import * as THREE from 'three';

const $ = (id) => document.getElementById(id);

const MODEL_AXES = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

/**
 * Picks the panel corner nearest the anchor that overlaps the obstacles (handles) the least.
 * All rectangles are `{left, top, width, height}` in the same coordinate space.
 */
export function choosePanelPosition({ anchor, bounds, panel, obstacles }) {
  const overlap = (left, top) =>
    obstacles.reduce((total, o) =>
      total +
      Math.max(0, Math.min(left + panel.width, o.left + o.width) - Math.max(left, o.left)) *
      Math.max(0, Math.min(top + panel.height, o.top + o.height) - Math.max(top, o.top)), 0);
  const clampX = (value) => Math.max(0, Math.min(bounds.width - panel.width, value));
  const clampY = (value) => Math.max(0, Math.min(bounds.height - panel.height, value));
  const candidates = [
    [anchor.x + 24, anchor.y], [anchor.x - panel.width - 24, anchor.y],
    [anchor.x + 24, anchor.y - panel.height - 24], [anchor.x - panel.width - 24, anchor.y - panel.height - 24],
  ].map(([left, top]) => [clampX(left), clampY(top)]);
  candidates.sort((a, b) => overlap(...a) - overlap(...b));
  return { left: candidates[0][0], top: candidates[0][1], overlap: overlap(...candidates[0]) };
}

/**
 * Shared viewport UI for operations edited as one value per X/Y/Z axis (move, scale): the
 * panel, its inputs, draggable handles, and Enter/Esc handling. Operation rules live in the
 * operation modules; this only wires them to the DOM.
 *
 * @param {object} deps       Same shape as createExtrudeUi's deps, plus `getContext()` for the operation.
 * @param {object} config
 * @param {string} config.id            Registered operation id.
 * @param {string} config.title         Panel heading.
 * @param {string} config.buttonId      HUD button that starts the operation.
 * @param {string} config.unit          Shown beside each axis label (e.g. "mm", "×").
 * @param {number|string} config.step   Input step.
 * @param {number|string} [config.min]  Input minimum.
 * @param {boolean} [config.uniform]    Show a "Uniform" checkbox that keeps all axes equal.
 * @param {(items: object[]) => string} [config.describe]  Explain the input values for this selection.
 * @param {(layout) => object[]} config.buildHandles  Returns `{key, x, y, angle?, color, label}` per handle, in canvas pixels.
 * @param {(handle, layout, values, e, uniform:boolean) => object|null} config.beginDrag  Returns drag state, or null to ignore.
 * @param {(drag, e) => {x:number,y:number,z:number}} config.dragValues  Values for the current pointer position.
 * @param {(values:object, axis:string, value:number, uniform:boolean) => object} [config.editAxis]  Required with `uniform`.
 */
export function createAxisOperationUi(deps, config) {
  const { operations, state, getCamera, controls, renderer, modelHolder, canvasWrap } = deps;
  const host = canvasWrap.parentElement;
  const { id } = config;
  const axes = ['x', 'y', 'z'];
  const panel = document.createElement('div');
  panel.className = 'extrude-panel hidden';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', config.title);
  panel.innerHTML = `
    <strong class="op-title">${config.title}</strong>
    ${config.describe ? '<div class="op-description"></div>' : ''}
    ${axes.map((axis) => `
      <label class="op-field">${axis.toUpperCase()} <span class="op-unit">${config.unit}</span>
        <input type="number" data-axis="${axis}" step="${config.step}" ${config.min !== undefined ? `min="${config.min}"` : ''} />
      </label>`).join('')}
    ${config.uniform ? '<label class="op-uniform"><input type="checkbox" data-uniform checked /> Uniform</label>' : ''}
    <div class="extrude-actions">
      <button type="button" class="secondary sm" data-apply>Apply</button>
      <button type="button" class="secondary sm" data-cancel>Cancel</button>
    </div>
    <span class="extrude-error" role="alert"></span>`;
  host.appendChild(panel);
  const inputs = Object.fromEntries(axes.map((axis) => [axis, panel.querySelector(`[data-axis="${axis}"]`)]));
  const uniformBox = panel.querySelector('[data-uniform]');
  const errorEl = panel.querySelector('.extrude-error');
  const handleEls = new Map();
  let session = null;

  const readValues = () => ({ x: inputs.x.valueAsNumber, y: inputs.y.valueAsNumber, z: inputs.z.valueAsNumber });
  const writeValues = (values) => axes.forEach((axis) => { inputs[axis].value = values[axis]; });

  function computeLayout() {
    const camera = getCamera();
    const box = new THREE.Box3();
    modelHolder.updateWorldMatrix(true, true);
    camera.updateMatrixWorld();
    for (const child of state.zUpGroup.children) {
      if (state.selectedShapeIds.has(child.userData.shapeId)) box.union(new THREE.Box3().setFromObject(child));
    }
    for (const child of deps.getAdditionalSelectionGroup().children) {
      if (child.isMesh && state.selectedShapeIds.has(child.userData.shapeId)) {
        box.union(new THREE.Box3().setFromObject(child));
      }
    }
    for (const child of state.ghostGroup.children) box.union(new THREE.Box3().setFromObject(child));
    for (const child of state.faceGroup.children) {
      if (state.selectedShapeIds.has(child.userData.shapeId)) box.union(new THREE.Box3().setFromObject(child));
    }
    if (box.isEmpty()) return null;

    const rect = canvasWrap.getBoundingClientRect();
    const project = (world) => {
      const p = world.clone().project(camera);
      return { x: (p.x + 1) * rect.width / 2, y: (1 - p.y) * rect.height / 2 };
    };
    const centerWorld = box.getCenter(new THREE.Vector3());
    const center = project(centerWorld);
    const axisPxPerMm = (axis) => {
      const dir = MODEL_AXES[axis].clone().transformDirection(modelHolder.matrixWorld);
      const end = project(centerWorld.clone().addScaledVector(dir, 10));
      return { x: (end.x - center.x) / 10, y: (end.y - center.y) / 10 };
    };
    return { rect, box, project, center, axisPxPerMm };
  }

  function placeHandles(layout) {
    const specs = layout ? config.buildHandles(layout) : [];
    for (const [key, el] of handleEls) el.hidden = !specs.some((spec) => spec.key === key && !spec.hidden);
    for (const spec of specs) {
      const el = handleEls.get(spec.key);
      if (spec.hidden) continue;
      el.style.left = `${Math.max(16, Math.min(layout.rect.width - 16, spec.x))}px`;
      el.style.top = `${Math.max(72, Math.min(layout.rect.height - 16, spec.y))}px`;
      el.style.setProperty('--angle', `${spec.angle ?? 0}rad`);
    }
  }

  function placePanel(layout, force) {
    const rect = canvasWrap.getBoundingClientRect();
    const obstacles = [...handleEls.values()].filter((el) => !el.hidden).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - rect.left, top: r.top - rect.top, width: r.width, height: r.height };
    });
    const anchor = session.anchor
      ? { x: session.anchor.x - rect.left, y: session.anchor.y - rect.top }
      : { x: rect.width / 2, y: rect.height / 2 };
    const current = { left: parseFloat(panel.style.left), top: parseFloat(panel.style.top) };
    const size = { width: panel.offsetWidth, height: panel.offsetHeight };
    if (!force) {
      const stillClear = obstacles.every((o) =>
        current.left + size.width <= o.left || o.left + o.width <= current.left ||
        current.top + size.height <= o.top || o.top + o.height <= current.top);
      if (stillClear) return;
    }
    const spot = choosePanelPosition({ anchor, bounds: rect, panel: size, obstacles });
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
  }

  function reposition(force = false) {
    if (!session) return;
    const layout = computeLayout();
    placeHandles(layout);
    placePanel(layout, force);
  }

  function showError(message) {
    errorEl.textContent = message;
    reposition(true);
  }

  function preview() {
    const result = operations.preview(readValues());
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
    const items = deps.getItems().filter((item) => state.selectedShapeIds.has(item.id));
    const operation = operations.start(id, items, deps.getContext());
    if (!operation) return;
    if (config.describe) panel.querySelector('.op-description').textContent = config.describe(items);
    session = { anchor: deps.getAnchor(), drag: null, previousMiddleButton: controls.mouseButtons.MIDDLE };
    deps.onStart();
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    writeValues(operation.initialValue);
    errorEl.textContent = '';

    const layout = computeLayout();
    for (const spec of config.buildHandles(layout ?? { axisPxPerMm: () => ({ x: 0, y: 0 }), center: { x: 0, y: 0 }, rect: { width: 0, height: 0 } })) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'op-handle';
      el.style.setProperty('--handle-color', spec.color);
      el.title = spec.label;
      el.setAttribute('aria-label', spec.label);
      el.innerHTML = spec.round
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /></svg>'
        : '<svg viewBox="0 0 48 24" aria-hidden="true"><path d="M2 8h28V2l16 10-16 10v-6H2Z" /></svg>';
      el.addEventListener('pointerdown', (e) => onHandleDown(spec.key, e));
      el.addEventListener('pointermove', onHandleMove);
      el.addEventListener('pointerup', endDrag);
      el.addEventListener('pointercancel', endDrag);
      host.appendChild(el);
      handleEls.set(spec.key, el);
    }

    panel.classList.remove('hidden');
    reposition(true);
    const first = inputs.x;
    first.focus();
    first.select();
  }

  function teardown() {
    for (const el of handleEls.values()) el.remove();
    handleEls.clear();
    controls.mouseButtons.MIDDLE = session.previousMiddleButton;
    session = null;
    panel.classList.add('hidden');
  }

  function finish(apply, focusCanvas = true) {
    if (!session) return;
    if (apply) {
      const result = operations.commit(readValues());
      if (!result.ok) {
        showError(result.error);
        return;
      }
    } else {
      operations.cancel();
    }
    deps.refresh();
    teardown();
    if (apply) deps.onCommit?.();
    if (focusCanvas) renderer.domElement.focus({ preventScroll: true });
  }

  function cancel(focusCanvas = true) {
    if (!session) return false;
    finish(false, focusCanvas);
    return true;
  }

  function handleKeydown(e) {
    if (!session || (e.key !== 'Escape' && e.key !== 'Enter')) return false;
    e.preventDefault();
    e.stopPropagation();
    finish(e.key === 'Enter');
    return true;
  }

  function onHandleDown(key, e) {
    if (!session || e.button !== 0) return;
    if (!preview()) return;
    const layout = computeLayout();
    if (!layout) return;
    const drag = config.beginDrag(key, layout, readValues(), e, Boolean(uniformBox?.checked));
    if (!drag) return;
    e.preventDefault();
    session.drag = { ...drag, pointerId: e.pointerId, element: e.currentTarget };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onHandleMove(e) {
    const drag = session?.drag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    writeValues(config.dragValues(drag, e));
    preview();
  }

  function endDrag(e) {
    if (!session?.drag || session.drag.pointerId !== e.pointerId) return;
    const { element } = session.drag;
    session.drag = null;
    if (element.hasPointerCapture(e.pointerId)) element.releasePointerCapture(e.pointerId);
    inputs.x.focus();
  }

  $(config.buttonId).addEventListener('click', start);
  panel.querySelector('[data-apply]').addEventListener('click', () => finish(true));
  panel.querySelector('[data-cancel]').addEventListener('click', () => finish(false));
  for (const axis of axes) {
    inputs[axis].addEventListener('input', () => {
      if (!session) return;
      const uniform = Boolean(uniformBox?.checked);
      if (uniform && Number.isFinite(inputs[axis].valueAsNumber)) {
        writeValues(config.editAxis(readValues(), axis, inputs[axis].valueAsNumber, true));
      }
      preview();
    });
  }
  uniformBox?.addEventListener('change', () => {
    if (!session || !uniformBox.checked) return;
    const value = inputs.x.valueAsNumber;
    if (Number.isFinite(value)) writeValues({ x: value, y: value, z: value });
    preview();
  });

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
