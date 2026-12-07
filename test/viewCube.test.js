import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCameraViews, cubeDirection } from '../src/viewCube/cameraViews.js';

function setup() {
  const camera = new THREE.PerspectiveCamera(42, 2, 0.5, 5000);
  camera.position.set(0, 10, 100);
  const controls = {
    object: camera,
    target: new THREE.Vector3(2, 3, 4),
    enableDamping: true,
    update() { this.object.lookAt(this.target); },
    dispatchEvent() {},
  };
  controls.update();
  const views = createCameraViews(camera, controls);
  views.resize(800, 400);
  return { views, controls };
}

test('cube hit regions distinguish faces, edges and corners on each axis', () => {
  assert.deepEqual(cubeDirection(new THREE.Vector3(0.1, 0.2, 0.5), new THREE.Vector3(0, 0, 1)).toArray(), [0, 0, 1]);
  assert.deepEqual(cubeDirection(new THREE.Vector3(-0.45, 0.1, 0.5), new THREE.Vector3(0, 0, 1)).toArray(), [-1, 0, 1]);
  assert.deepEqual(cubeDirection(new THREE.Vector3(0.5, -0.45, -0.4), new THREE.Vector3(1, 0, 0)).toArray(), [1, -1, -1]);
});

test('projection changes preserve target, apparent scale, and aspect on resize', () => {
  const { views, controls } = setup();
  const distance = views.camera.position.distanceTo(controls.target);
  const height = 2 * distance * Math.tan(THREE.MathUtils.degToRad(21));
  views.setMode('orthographic');
  assert.equal(views.camera, controls.object);
  assert.ok(views.camera.isOrthographicCamera);
  assert.ok(Math.abs((views.camera.top - views.camera.bottom) - height) < 1e-9);
  views.resize(300, 600);
  assert.ok(Math.abs((views.camera.right - views.camera.left) / height - 0.5) < 1e-9);
  views.camera.zoom = 2;
  views.setMode('perspective');
  assert.ok(views.camera.isPerspectiveCamera);
  assert.ok(Math.abs(views.camera.position.distanceTo(controls.target) - distance / 2) < 1e-9);
});

test('hybrid mode uses orthographic faces and perspective edges, corners and orbit', () => {
  const { views, controls } = setup();
  views.setMode('hybrid');
  const distance = views.camera.position.distanceTo(controls.target);
  views.orient(new THREE.Vector3(0, 1, 0));
  assert.ok(views.camera.isOrthographicCamera);
  assert.ok(Math.abs(views.camera.position.distanceTo(controls.target) - distance) < 1e-9);
  views.orient(new THREE.Vector3(1, 1, 0));
  assert.ok(views.camera.isPerspectiveCamera);
  const direction = views.camera.position.clone().sub(controls.target).normalize();
  assert.ok(direction.distanceTo(new THREE.Vector3(1, 1, 0).normalize()) < 1e-9);
  views.orient(new THREE.Vector3(-1, -1, -1));
  assert.ok(views.camera.isPerspectiveCamera);
  views.orient(new THREE.Vector3(0, 0, -1));
  views.beginOrbit();
  assert.ok(views.camera.isPerspectiveCamera);
  views.setMode('orthographic');
  views.orient(new THREE.Vector3(1, 1, 1));
  assert.ok(views.camera.isOrthographicCamera);
});
