import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { JSDOM } from 'jsdom';
import { buildGridPositions, createBuildPlate, normalizePlateSize, PLATE_LIMITS } from '../src/viewport/buildPlate.js';
import { buildModelGroup, parseSvgShapes } from '../src/svgPipeline.js';

test('plate size is clamped and falls back for invalid input', () => {
  assert.deepEqual(normalizePlateSize({ width: '256', height: 5 }), { width: 256, height: PLATE_LIMITS.min });
  assert.deepEqual(normalizePlateSize({ width: 99999, height: 'abc' }), { width: PLATE_LIMITS.max, height: 200 });
  assert.deepEqual(normalizePlateSize(undefined), { width: 200, height: 200 });
});

test('grid covers the plate at 10 mm spacing', () => {
  const positions = buildGridPositions({ width: 40, height: 20 });
  const lines = positions.length / 6;
  assert.equal(lines, 5 + 3);
  assert.equal(Math.max(...positions.filter((_, i) => i % 3 === 0)), 20);
  assert.equal(Math.max(...positions.filter((_, i) => i % 3 === 2)), 10);
});

test('resizing the plate rescales the surface and never touches model geometry', () => {
  const { window } = new JSDOM('');
  globalThis.DOMParser = window.DOMParser;
  globalThis.XMLSerializer = window.XMLSerializer;
  const parsed = parseSvgShapes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="30" height="20"/></svg>', 12, false);
  const before = buildModelGroup(parsed, { defaultDepth: 4 }).dimensions;

  const scene = new THREE.Scene();
  const plate = createBuildPlate(scene);
  plate.setSize({ width: 300, height: 120 });
  const surface = scene.children.find((child) => child.isMesh);
  assert.deepEqual([surface.scale.x, surface.scale.y], [300, 120]);
  assert.deepEqual(plate.getSize(), { width: 300, height: 120 });

  assert.deepEqual(buildModelGroup(parsed, { defaultDepth: 4 }).dimensions, before);
  assert.deepEqual(before, { width: 30, height: 20, depth: 4 });
});
