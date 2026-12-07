import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import { createOperations } from '../src/operations/index.js';
import { createScaleUi } from '../src/operations/scaleUi.js';

function setup(cameraPosition = [20, 20, 20], onCommit = () => {}) {
  const { window } = new JSDOM('<button id="scale-btn"></button><div id="host"><div id="canvas"></div></div>');
  globalThis.window = window;
  globalThis.document = window.document;
  const canvasWrap = document.querySelector('#canvas');
  canvasWrap.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 400 });
  const holder = new THREE.Group();
  const zUpGroup = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  mesh.userData.shapeId = 'a';
  zUpGroup.add(mesh);
  holder.add(zUpGroup);
  const item = {
    id: 'a', customDepth: 10, zOffset: 0,
    contour: [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 5, y: 5 }, { x: -5, y: 5 }],
  };
  const camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 100);
  camera.position.set(...cameraPosition);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  const controls = { mouseButtons: {}, addEventListener() {} };
  const ui = createScaleUi({
    operations: createOperations(),
    state: { zUpGroup, ghostGroup: new THREE.Group(), faceGroup: new THREE.Group(), selectedShapeIds: new Set(['a']) },
    getCamera: () => camera, controls, renderer: { domElement: canvasWrap }, modelHolder: holder, canvasWrap,
    getAdditionalSelectionGroup: () => new THREE.Group(),
    getItems: () => [item], getContext: () => ({ defaultDepth: 10 }), getAnchor: () => null,
    onStart() {}, refresh() {}, onCommit,
  });
  ui.start();
  const panel = document.querySelector('.extrude-panel');
  const values = () => Object.fromEntries(['x', 'y', 'z'].map((axis) =>
    [axis, panel.querySelector(`[data-axis="${axis}"]`).valueAsNumber]));
  const drag = (handle, dx, dy) => {
    handle.setPointerCapture = () => {};
    handle.hasPointerCapture = () => false;
    for (const [type, x, y] of [['pointerdown', 200, 200], ['pointermove', 200 + dx, 200 + dy], ['pointerup', 200 + dx, 200 + dy]]) {
      const event = new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      handle.dispatchEvent(event);
    }
  };
  return { document, ui, item, values, drag };
}

test('notifies history only after a successful operation commit', () => {
  let commits = 0;
  const { document, ui } = setup([20, 20, 20], () => { commits++; });
  const input = document.querySelector('[data-axis="x"]');
  input.value = '0';
  ui.finish(true, false);
  assert.equal(commits, 0);
  input.value = '2';
  input.dispatchEvent(new window.Event('input'));
  assert.equal(commits, 0);
  ui.finish(true, false);
  assert.equal(commits, 1);
  ui.start();
  ui.cancel(false);
  assert.equal(commits, 1);
});

for (const axis of ['x', 'y', 'z']) {
  test(`dragging the ${axis.toUpperCase()} scale handle changes only that axis when unlocked`, () => {
    const { document, ui, item, values, drag } = setup();
    const uniform = document.querySelector('[data-uniform]');
    uniform.checked = false;
    uniform.dispatchEvent(new window.Event('change'));
    const handle = document.querySelector(`[aria-label="Drag to scale along ${axis.toUpperCase()}"]`);
    assert.equal(handle.hidden, false);
    const angle = parseFloat(handle.style.getPropertyValue('--angle'));
    drag(handle, 70 * Math.cos(angle), 70 * Math.sin(angle));
    assert.deepEqual(values(), { x: axis === 'x' ? 2 : 1, y: axis === 'y' ? 2 : 1, z: axis === 'z' ? 2 : 1 });
    ui.finish(true, false);
    assert.equal(axis === 'z' ? item.customDepth : item.transform[`s${axis}`], 2 * (axis === 'z' ? 10 : 1));
  });
}

test('uniform axis drag scales all factors, clamps inward dragging, and cancel restores the shape', () => {
  const { document, ui, item, values, drag } = setup();
  const handle = document.querySelector('[aria-label="Drag to scale along X"]');
  const angle = parseFloat(handle.style.getPropertyValue('--angle'));
  drag(handle, 70 * Math.cos(angle), 70 * Math.sin(angle));
  assert.deepEqual(values(), { x: 2, y: 2, z: 2 });
  drag(handle, -140 * Math.cos(angle), -140 * Math.sin(angle));
  assert.deepEqual(values(), { x: 0.02, y: 0.02, z: 0.02 });
  ui.cancel(false);
  assert.equal(item.customDepth, 10);
  assert.deepEqual(item.transform, { sx: 1, sy: 1, tx: 0, ty: 0 });
});

test('axes projecting in the same direction remain separately draggable', () => {
  const { document, ui, values, drag } = setup([0, 20, -20]);
  const uniform = document.querySelector('[data-uniform]');
  uniform.checked = false;
  uniform.dispatchEvent(new window.Event('change'));
  const y = document.querySelector('[aria-label="Drag to scale along Y"]');
  const z = document.querySelector('[aria-label="Drag to scale along Z"]');
  assert.ok(Math.abs(parseFloat(y.style.getPropertyValue('--angle')) - parseFloat(z.style.getPropertyValue('--angle'))) < 1e-8);
  assert.ok(Math.hypot(parseFloat(y.style.left) - parseFloat(z.style.left),
    parseFloat(y.style.top) - parseFloat(z.style.top)) >= 50);
  const angle = parseFloat(y.style.getPropertyValue('--angle'));
  drag(y, 70 * Math.cos(angle), 70 * Math.sin(angle));
  assert.deepEqual(values(), { x: 1, y: 2, z: 1 });
  drag(z, 70 * Math.cos(angle), 70 * Math.sin(angle));
  assert.deepEqual(values(), { x: 1, y: 2, z: 2 });
  ui.cancel(false);
});

test('the yellow handle still scales every axis when uniform is unchecked', () => {
  const { document, ui, values } = setup();
  const uniform = document.querySelector('[data-uniform]');
  uniform.checked = false;
  uniform.dispatchEvent(new window.Event('change'));
  const handle = document.querySelector('[aria-label="Drag away from or toward the centre to scale"]');
  // The selection center is (200, 200); begin the radial drag away from it.
  handle.setPointerCapture = () => {};
  handle.hasPointerCapture = () => false;
  for (const [type, x] of [['pointerdown', 250], ['pointermove', 300], ['pointerup', 300]]) {
    const event = new window.MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 200 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    handle.dispatchEvent(event);
  }
  assert.deepEqual(values(), { x: 2, y: 2, z: 2 });
  ui.cancel(false);
});
