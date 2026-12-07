import * as THREE from 'three';
import {
  createSketchGeometry, planeFromNormal, pointAtLength, rayToSketchPoint,
  sketchPointToWorld, validateProfile, validateSketch,
} from './sketch.js';
import { applySketchTransform, getSketchTransform, isSketch, sketchDepth, sketchExtrusionVector } from './sketchTransform.js';
import { isItemVisible } from '../itemVisibility.js';

const PLANES = {
  xy: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
  xz: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] },
  yz: { origin: [0, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
};

export function createSketchUi({
  state, renderer, controls, getCamera, holder, host, onChange, onStart, onActivityChange,
  isEditing = () => false, onTargetsChange = onChange,
}) {
  const doc = host.ownerDocument;
  const canvas = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const overlays = new THREE.Group();
  holder.add(overlays);
  const panel = doc.createElement('section');
  panel.className = 'sketch-panel';
  panel.innerHTML = `
    <div class="sketch-heading"><strong>Sketches</strong>
      <button type="button" class="secondary sm" data-start>Draw lines</button></div>
    <div data-drawing hidden>
      <label>Sketch plane
        <select data-plane>
          <option value="xy">XY (build plate)</option>
          <option value="xz">XZ</option>
          <option value="yz">YZ</option>
          <option value="face">Select model face</option>
        </select>
      </label>
      <label>Next length (mm, optional)
        <input type="number" step="any" min="0" data-length />
      </label>
      <p data-hint></p>
      <button type="button" class="secondary sm" data-undo>Undo line</button>
      <button type="button" class="secondary sm" data-cancel>Cancel</button>
      <div class="sketch-error" role="alert" data-error></div>
    </div>
    <div data-list></div>`;
  host.append(panel);
  const drawing = panel.querySelector('[data-drawing]');
  const planeSelect = panel.querySelector('[data-plane]');
  const length = panel.querySelector('[data-length]');
  const hint = panel.querySelector('[data-hint]');
  const error = panel.querySelector('[data-error]');
  const list = panel.querySelector('[data-list]');
  let session = null;

  function disposeOverlay() {
    while (overlays.children.length) {
      const object = overlays.children[0];
      overlays.remove(object);
      object.geometry.dispose();
      object.material.dispose();
    }
  }

  function refreshOverlay() {
    disposeOverlay();
    for (const sketch of state.model.items.filter(isSketch)) {
      if (sketch.depth !== 0 || sketch.visible === false) continue;
      const mesh = new THREE.Mesh(createSketchGeometry(sketch.plane, sketch.points),
        new THREE.MeshBasicMaterial({
          color: sketch.color, side: THREE.DoubleSide, transparent: true, opacity: 0.55,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        }));
      mesh.userData.sketchId = sketch.id;
      mesh.userData.shapeId = sketch.id;
      applySketchTransform(mesh, sketch);
      overlays.add(mesh);
    }
    if (!session?.plane || !session.points.length) return;
    const points = session.points.map((point) => sketchPointToWorld(point, session.plane));
    if (session.pointer) {
      const last = session.points[session.points.length - 1];
      const value = length.valueAsNumber;
      const directionLength = Math.hypot(session.pointer.x - last.x, session.pointer.y - last.y);
      const preview = length.value !== '' && Number.isFinite(value) && value > 0 && directionLength >= 1e-8
        ? pointAtLength(last, session.pointer, value)
        : session.pointer;
      points.push(sketchPointToWorld(preview, session.plane));
    }
    if (points.length > 1) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color: 0xffaa33, depthTest: false }));
      line.renderOrder = 20;
      overlays.add(line);
    }
    const marker = new THREE.Points(new THREE.BufferGeometry().setFromPoints(points.slice(0, session.points.length)),
      new THREE.PointsMaterial({ color: 0xffaa33, size: 8, sizeAttenuation: false, depthTest: false }));
    marker.renderOrder = 21;
    overlays.add(marker);
  }

  function message(text = '') { error.textContent = text; }
  function updateHint() {
    hint.textContent = !session.plane
      ? 'Click a planar model face.'
      : session.points.length
        ? 'Click to add a line. Click the first point to close. Enter places a typed length.'
        : 'Click to place the first point.';
  }

  function screenRay(event) {
    const rect = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const camera = getCamera();
    camera.updateMatrixWorld();
    holder.updateWorldMatrix(true, true);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.clone().applyMatrix4(new THREE.Matrix4().copy(holder.matrixWorld).invert());
  }

  function findFace(event) {
    screenRay(event);
    const hits = raycaster.intersectObjects([...state.zUpGroup.children, ...(state.faceGroup?.children || []), ...overlays.children], false);
    const hit = hits.find((entry) => entry.object.isMesh && entry.face);
    if (!hit) throw new Error('Click a visible model face.');
    const origin = holder.worldToLocal(hit.point.clone());
    const normal = hit.face.normal.clone().applyNormalMatrix(
      new THREE.Matrix3().getNormalMatrix(new THREE.Matrix4().copy(holder.matrixWorld).invert().multiply(hit.object.matrixWorld))
    ).normalize();
    return planeFromNormal(origin, normal);
  }

  function nearFirst(event) {
    if (session.points.length < 3) return false;
    const first = sketchPointToWorld(session.points[0], session.plane);
    holder.localToWorld(first);
    first.project(getCamera());
    const rect = canvas.getBoundingClientRect();
    return Math.hypot(event.clientX - (rect.left + (first.x + 1) * rect.width / 2),
      event.clientY - (rect.top + (1 - first.y) * rect.height / 2)) <= 10;
  }

  function finishProfile() {
    validateProfile(session.points);
    const ids = new Set(state.model.items.map((item) => item.id));
    let number = 1;
    while (ids.has(`sketch-${number}`)) number++;
    const sketch = {
      id: `sketch-${number}`, label: `Sketch ${number}`, color: '#3b82f6', visible: true,
      plane: session.plane, points: session.points.map((point) => ({ ...point })), depth: 0,
    };
    validateSketch(sketch);
    state.model.items.push(sketch);
    finish(false);
    onChange();
  }

  function addPoint(point, close = false) {
    if (close) {
      if (length.value !== '') {
        const target = Number(length.value);
        const last = session.points[session.points.length - 1];
        const first = session.points[0];
        if (!Number.isFinite(target) || target <= 0 ||
            Math.abs(Math.hypot(first.x - last.x, first.y - last.y) - target) > 1e-6) {
          throw new Error('The closing length does not reach the first point. Clear or correct it.');
        }
      }
      finishProfile();
      return;
    }
    const last = session.points[session.points.length - 1];
    if (last && length.value !== '') point = pointAtLength(last, point, Number(length.value));
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1e-8) {
      throw new Error('Line length must be greater than zero.');
    }
    session.points.push(point);
    planeSelect.disabled = true;
    session.pointer = point;
    length.value = '';
    message();
    updateHint();
    refreshOverlay();
    onActivityChange();
  }

  function finish(focusCanvas = true) {
    if (!session) return false;
    controls.mouseButtons.MIDDLE = session.previousMiddleButton;
    session = null;
    planeSelect.disabled = false;
    drawing.hidden = true;
    panel.querySelector('[data-start]').disabled = false;
    message();
    refreshOverlay();
    onActivityChange();
    if (focusCanvas) canvas.focus({ preventScroll: true });
    return true;
  }

  function start() {
    if (session) return;
    onStart();
    session = {
      plane: PLANES[planeSelect.value] || null, points: [], pointer: null,
      previousMiddleButton: controls.mouseButtons.MIDDLE,
    };
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    onActivityChange();
    drawing.hidden = false;
    panel.querySelector('[data-start]').disabled = true;
    length.value = '';
    message();
    updateHint();
    canvas.focus({ preventScroll: true });
  }

  function handleKeydown(event) {
    if (!session) return false;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      finish();
      return true;
    }
    if (event.key === 'Enter' && doc.activeElement === length) {
      event.preventDefault();
      event.stopImmediatePropagation();
      try {
        if (!session.points.length || !session.pointer) throw new Error('Place a start point and move the pointer first.');
        if (length.value === '') throw new Error('Enter a length first.');
        addPoint(session.pointer);
      } catch (err) { message(err.message); }
      return true;
    }
    return false;
  }

  function undoPoint() {
    if (!session || !session.points.length) return false;
    session.points.pop();
    planeSelect.disabled = session.points.length > 0;
    message();
    updateHint();
    refreshOverlay();
    onActivityChange();
    return true;
  }

  panel.querySelector('[data-start]').addEventListener('click', start);
  length.addEventListener('input', () => { if (session) refreshOverlay(); });
  panel.querySelector('[data-cancel]').addEventListener('click', () => finish());
  panel.querySelector('[data-undo]').addEventListener('click', undoPoint);
  planeSelect.addEventListener('change', () => {
    if (!session) return;
    session.plane = PLANES[planeSelect.value] || null;
    session.points = [];
    session.pointer = null;
    message();
    updateHint();
    refreshOverlay();
    onActivityChange();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (!session || event.button !== 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try {
      if (!session.plane) {
        session.plane = findFace(event);
        message();
        updateHint();
      } else {
        const point = rayToSketchPoint(screenRay(event), session.plane);
        if (!point) throw new Error('The view ray does not intersect the sketch plane.');
        addPoint(point, nearFirst(event));
      }
    } catch (err) { message(err.message); }
  }, true);
  canvas.addEventListener('pointermove', (event) => {
    if (!session?.plane || !session.points.length) return;
    session.pointer = rayToSketchPoint(screenRay(event), session.plane);
    refreshOverlay();
  });

  function renderList() {
    list.replaceChildren();
    for (const sketch of state.model.items.filter(isSketch)) {
      const item = doc.createElement('div');
      item.className = 'sketch-item';
      const title = doc.createElement('strong');
      title.textContent = sketch.label;
      const depthLabel = doc.createElement('label');
      depthLabel.textContent = 'Extrusion (mm; 0 = face)';
      const depth = doc.createElement('input');
      depth.type = 'number';
      depth.min = '0';
      depth.step = 'any';
      depth.value = Number(sketchDepth(sketch).toPrecision(14));
      depth.disabled = isEditing();
      depthLabel.append(depth);
      const reverseLabel = doc.createElement('label');
      reverseLabel.className = 'sketch-reverse';
      const reverse = doc.createElement('input');
      reverse.type = 'checkbox';
      reverse.checked = sketch.reverse === true;
      reverse.disabled = isEditing();
      reverse.addEventListener('change', () => {
        sketch.reverse = reverse.checked;
        onTargetsChange();
      });
      reverseLabel.append(reverse, doc.createTextNode('Reverse extrusion direction'));
      const pointsLabel = doc.createElement('label');
      pointsLabel.textContent = 'Vertices (x, y in mm; one per line)';
      const points = doc.createElement('textarea');
      points.rows = Math.min(8, sketch.points.length);
      points.value = sketch.points.map((point) => `${point.x}, ${point.y}`).join('\n');
      points.disabled = isEditing();
      pointsLabel.append(points);
      const itemError = doc.createElement('div');
      itemError.className = 'sketch-error';
      itemError.setAttribute('role', 'alert');
      const apply = doc.createElement('button');
      apply.type = 'button';
      apply.className = 'secondary sm';
      apply.textContent = 'Apply';
      apply.disabled = isEditing();
      apply.addEventListener('click', () => {
        try {
          const nextPoints = points.value.trim().split('\n').map((line) => {
            const values = line.split(',').map((part) => part.trim());
            if (values.length !== 2 || values.some((value) => value === '')) throw new Error('Enter one x, y pair per line.');
            return { x: Number(values[0]), y: Number(values[1]) };
          });
          const factor = sketchExtrusionVector(sketch, getSketchTransform(sketch)).length();
          const next = { ...sketch, points: nextPoints, depth: depth.valueAsNumber / factor };
          validateSketch(next);
          Object.assign(sketch, next);
          onChange();
        } catch (err) { itemError.textContent = err.message; }
      });
      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.className = 'secondary sm';
      remove.textContent = 'Delete';
      remove.disabled = isEditing();
      remove.addEventListener('click', () => {
        state.model.items = state.model.items.filter((entry) => entry !== sketch);
        onChange();
      });
      item.append(title, depthLabel, reverseLabel, pointsLabel, apply, remove, itemError);
      if (sketch.role === 'cutout') {
        const targets = doc.createElement('fieldset');
        targets.className = 'sketch-targets';
        const legend = doc.createElement('legend');
        legend.textContent = 'Cutout targets';
        targets.append(legend);
        const note = doc.createElement('p');
        const updateNote = () => {
          note.textContent = sketch.depth === 0
            ? 'Extrude this face to create a cutout body.'
            : !sketch.cutoutTargets?.length ? 'Select targets to enable subtraction.' : '';
        };
        const choices = [
          ...state.model.items.filter((candidate) => candidate !== sketch).map((candidate) => ({
            id: candidate.id,
            label: `${candidate.label}${candidate.role === 'cutout' ? ' (cutout)' :
              isSketch(candidate) && candidate.depth === 0 ? ' (face)' :
                !isItemVisible(candidate) ? ' (hidden)' : ''}`,
            available: candidate.role !== 'cutout' && !(isSketch(candidate) && candidate.depth === 0),
          })),
        ];
        for (const choice of choices) {
          const label = doc.createElement('label');
          const checkbox = doc.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.checked = (sketch.cutoutTargets || []).includes(choice.id);
          checkbox.disabled = isEditing() || (!choice.available && !checkbox.checked);
          checkbox.addEventListener('change', () => {
            const ids = new Set(sketch.cutoutTargets || []);
            if (checkbox.checked) ids.add(choice.id);
            else ids.delete(choice.id);
            sketch.cutoutTargets = [...ids];
            checkbox.disabled = !choice.available && !checkbox.checked;
            updateNote();
            onTargetsChange();
          });
          label.append(checkbox, doc.createTextNode(choice.label));
          targets.append(label);
        }
        updateNote();
        targets.append(note);
        item.append(targets);
      }
      list.append(item);
    }
    refreshOverlay();
  }

  return {
    get active() { return Boolean(session); },
    get canUndoPoint() { return Boolean(session?.points.length); },
    start,
    cancel: finish,
    undoPoint,
    handleKeydown,
    reposition() {},
    renderList,
    refreshOverlay,
    get overlayGroup() { return overlays; },
  };
}
