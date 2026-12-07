import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSelectionOutline } from '../src/viewport/selectionOutline.js';

function mesh(id, x = 0) {
  const result = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  result.userData.shapeId = id;
  result.position.x = x;
  return result;
}

test('outlines follow selected meshes and selected cutout previews without altering the model', () => {
  const parent = new THREE.Group();
  const model = new THREE.Group();
  model.position.set(3, 0, 0);
  const a = mesh('a', 2);
  const b = mesh('b', 8);
  const plate = mesh(undefined);
  model.add(a, b, plate);
  const ghosts = new THREE.Group();
  const ghost = mesh(undefined, -4);
  ghosts.add(ghost);
  parent.add(model, ghosts);
  const outline = createSelectionOutline(parent);
  const overlays = parent.getObjectByName('Selection outlines');

  outline.update(model, null, new Set(['a']));
  assert.equal(overlays.children.length, 1);
  assert.equal(overlays.children[0].position.x, 5);
  assert.equal(model.children.length, 3);

  let disposed = false;
  overlays.children[0].geometry.addEventListener('dispose', () => { disposed = true; });
  outline.update(model, ghosts, new Set(['a', 'b']));
  assert.equal(disposed, true);
  assert.deepEqual(overlays.children.map((line) => line.position.x), [5, 11, -4]);

  b.visible = false;
  outline.update(model, null, new Set(['b']));
  assert.equal(overlays.children.length, 0);
  const faces = new THREE.Group();
  const face = mesh('face', 4);
  faces.add(face);
  parent.add(faces);
  outline.update(model, null, new Set(['face']), faces);
  assert.equal(overlays.children.length, 1);
  assert.equal(overlays.children[0].position.x, 4);
  outline.dispose();
  assert.equal(parent.getObjectByName('Selection outlines'), undefined);
  assert.equal(model.children.length, 3);
  for (const object of [a, b, plate, ghost, face]) {
    object.geometry.dispose();
    object.material.dispose();
  }
});
