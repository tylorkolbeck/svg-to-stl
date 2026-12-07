import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import * as THREE from 'three';
import { createSketchUi } from '../src/geometry/sketchUi.js';

function setup(camera) {
  const { window } = new JSDOM('<div id="host"></div><canvas tabindex="0"></canvas>');
  const { document } = window;
  const canvas = document.querySelector('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
  const holder = new THREE.Group();
  const state = { model: { items: [] }, selectedShapeIds: new Set(), zUpGroup: new THREE.Group() };
  holder.add(state.zUpGroup);
  const controls = { mouseButtons: { MIDDLE: THREE.MOUSE.DOLLY } };
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const ui = createSketchUi({
    state, renderer: { domElement: canvas }, controls, getCamera: () => camera,
    holder, host: document.querySelector('#host'), onStart() {}, onActivityChange() {},
    onChange() { ui.renderList(); },
  });
  const click = (x, y) => canvas.dispatchEvent(new window.MouseEvent('pointerdown', {
    bubbles: true, button: 0, clientX: x, clientY: y,
  }));
  const move = (x, y) => canvas.dispatchEvent(new window.MouseEvent('pointermove', {
    bubbles: true, clientX: x, clientY: y,
  }));
  return { document, state, ui, controls, click, move };
}

for (const camera of [
  new THREE.PerspectiveCamera(60, 1, 0.1, 100),
  new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100),
]) {
  test(`draws, dimensions and closes a profile with ${camera.type}`, () => {
    const { document, state, ui, controls, click, move } = setup(camera);
    ui.start();
    assert.equal(controls.mouseButtons.MIDDLE, THREE.MOUSE.PAN);
    click(60, 60);
    move(140, 60);
    const input = document.querySelector('[data-length]');
    input.value = '3';
    input.focus();
    ui.handleKeydown(new document.defaultView.KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    click(140, 140);
    click(60, 60);
    assert.equal(state.model.items.length, 1);
    const [a, b] = state.model.items[0].points;
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - 3) < 1e-8);
    assert.equal(state.model.items[0].depth, 0);
    assert.equal(controls.mouseButtons.MIDDLE, THREE.MOUSE.DOLLY);
    assert.equal(ui.overlayGroup.children.length, 1);
    const depth = document.querySelector('.sketch-item input');
    depth.value = '4';
    document.querySelector('.sketch-item button').click();
    assert.equal(state.model.items[0].depth, 4);
    assert.equal(ui.overlayGroup.children.length, 0);
  });
}

test('rejects invalid edits and cancels an unfinished profile', () => {
  const { document, state, ui, click } = setup(new THREE.PerspectiveCamera(60, 1, 0.1, 100));
  ui.start();
  click(60, 60);
  click(140, 60);
  click(140, 140);
  click(60, 60);
  document.querySelector('.sketch-item textarea').value = '0, 0\n2, 0\n1, 0';
  document.querySelector('.sketch-item button').click();
  assert.match(document.querySelector('.sketch-item [role="alert"]').textContent, /area|overlap/);
  assert.equal(state.model.items[0].points.length, 3);
  ui.start();
  click(50, 50);
  assert.equal(ui.cancel(false), true);
  assert.equal(state.model.items.length, 1);
});

test('undoing a sketch point keeps drawing and does not change the model', () => {
  const { state, ui, click } = setup(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100));
  ui.start();
  click(60, 60);
  click(140, 60);
  assert.equal(ui.undoPoint(), true);
  assert.equal(ui.undoPoint(), true);
  assert.equal(ui.undoPoint(), false);
  assert.equal(ui.active, true);
  assert.equal(state.model.items.length, 0);
});

test('does not close when the requested length misses the starting point', () => {
  const { document, state, ui, click } = setup(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100));
  ui.start();
  click(60, 60);
  click(140, 60);
  click(140, 140);
  document.querySelector('[data-length]').value = '2';
  click(60, 60);
  assert.equal(state.model.items.length, 0);
  assert.match(document.querySelector('[data-error]').textContent, /closing length/);
  document.querySelector('[data-length]').value = '';
  click(60, 60);
  assert.equal(state.model.items.length, 1);
});

test('selects a fixed plane from a model face', () => {
  const { document, state, ui, click } = setup(new THREE.PerspectiveCamera(60, 1, 0.1, 100));
  const cube = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 2), new THREE.MeshBasicMaterial());
  state.zUpGroup.add(cube);
  ui.start();
  const select = document.querySelector('[data-plane]');
  select.value = 'face';
  select.dispatchEvent(new document.defaultView.Event('change'));
  click(100, 100);
  assert.match(document.querySelector('[data-hint]').textContent, /first point/);
  click(70, 70);
  click(130, 70);
  click(130, 130);
  click(70, 70);
  assert.equal(state.model.items.length, 1);
  const plane = state.model.items[0].plane;
  assert.ok(Math.abs(plane.origin[2] - 1) < 1e-8);
  cube.position.z = 5;
  assert.ok(Math.abs(plane.origin[2] - 1) < 1e-8);
  cube.geometry.dispose();
  cube.material.dispose();
});

test('exposes visible faces for selection and excludes hidden sketches', () => {
  const { state, ui } = setup(new THREE.PerspectiveCamera(60, 1, 0.1, 100));
  const sketch = {
    id: 'sketch-1', label: 'Sketch', color: '#123456', visible: true, depth: 0,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }],
  };
  state.model.items.push(sketch);
  state.selectedShapeIds.add(sketch.id);
  ui.refreshOverlay();
  assert.equal(ui.overlayGroup.children[0].userData.shapeId, sketch.id);
  sketch.visible = false;
  ui.refreshOverlay();
  assert.equal(ui.overlayGroup.children.length, 0);
  sketch.depth = 2;
  sketch.visible = true;
  ui.refreshOverlay();
  assert.equal(ui.overlayGroup.children.length, 0);
});

test('adding and deleting a sketch preserves other model items', () => {
  const { document, state, ui, click } = setup(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100));
  const svgItem = { id: 'shape-1' };
  state.model.items.push(svgItem);
  ui.start();
  click(60, 60);
  click(140, 60);
  click(140, 140);
  click(60, 60);
  assert.deepEqual(state.model.items.map((item) => item.id), ['shape-1', 'sketch-1']);
  const buttons = document.querySelectorAll('.sketch-item button');
  buttons[1].click();
  assert.deepEqual(state.model.items, [svgItem]);
});

test('cutout target checklist and extrusion direction update the sketch', () => {
  const { document, state, ui } = setup(new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100));
  const cut = {
    id: 'sketch-1', label: 'Cutter', color: '#123456', visible: true, depth: 4, role: 'cutout',
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 0, y: 2 }],
  };
  state.model.items.push({ id: 'primitive-1', label: 'Cube', visible: true }, cut);
  ui.renderList();
  const cubeLabel = [...document.querySelectorAll('.sketch-targets label')]
    .find((label) => label.textContent === 'Cube');
  const checkbox = cubeLabel.querySelector('input');
  checkbox.checked = true;
  checkbox.dispatchEvent(new document.defaultView.Event('change'));
  assert.deepEqual(cut.cutoutTargets, ['primitive-1']);
  const reverse = document.querySelector('.sketch-reverse input');
  reverse.checked = true;
  reverse.dispatchEvent(new document.defaultView.Event('change'));
  assert.equal(cut.reverse, true);
});
