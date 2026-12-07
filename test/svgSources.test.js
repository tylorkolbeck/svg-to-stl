import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { nextSvgId, parseSource, parseSources, svgSourceName } from '../src/svgSources.js';
import { itemBounds } from '../src/itemTransform.js';
import { buildModelGroup, disposeGroup } from '../src/svgPipeline.js';
import { makeSvgBodies } from '../src/geometry/svgFaces.js';
import { extrudeOperation } from '../src/operations/extrude.js';
import { scaleOperation } from '../src/operations/scale.js';

const { window } = new JSDOM('');
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const options = { curveSegments: 12, flipY: false, includeStrokes: true };
const svg = (x, width) => `<svg xmlns="http://www.w3.org/2000/svg"><rect x="${x}" width="${width}" height="${width / 2}"/></svg>`;

test('SVG parent defaults to the filename without its extension', () => {
  assert.equal(svgSourceName('my.art.SvG'), 'my.art');
  assert.equal(svgSourceName('drawing'), 'drawing');
  assert.equal(svgSourceName('.svg'), 'SVG');
});

test('multiple SVGs retain unique children and share a stable scene coordinate frame', () => {
  const first = { id: 'svg-1', name: 'first', svgText: svg(10, 100), flipY: false };
  const a = parseSource(first, options);
  first.bounds = a.sourceBounds;
  a.items[0].transform.tx = 20;
  const second = { id: 'svg-2', name: 'second', svgText: svg(1000, 10), flipY: false };
  const b = parseSource(second, options, a.bounds);
  second.bounds = b.sourceBounds;
  assert.equal(nextSvgId([first, second]), 'svg-3');
  assert.equal(a.items[0].id, 'svg-1-shape-1');
  assert.equal(b.items[0].id, 'svg-2-shape-1');
  assert.equal(b.items[0].sourceId, 'svg-2');
  assert.deepEqual(itemBounds(b.items[0]), { minX: 10, maxX: 110, minY: 0, maxY: 50 });
  assert.equal(itemBounds(a.items[0]).minX, 30);
  const restored = parseSources([first, second], options, a.bounds);
  assert.deepEqual(restored.items.map((item) => item.id), ['svg-1-shape-1', 'svg-2-shape-1']);
  assert.deepEqual(itemBounds(restored.items[1]), itemBounds(b.items[0]));
});

test('legacy shape IDs stay intact alongside newly imported sources', () => {
  const legacy = { id: 'svg-1', name: 'old', svgText: svg(0, 10), legacyIds: true, flipY: false };
  const first = parseSource(legacy, options);
  legacy.bounds = first.sourceBounds;
  const modern = { id: 'svg-2', name: 'new', svgText: svg(0, 10), flipY: false };
  modern.bounds = parseSource(modern, options).sourceBounds;
  assert.deepEqual(parseSources([legacy, modern], options, first.bounds).items.map((item) => item.id),
    ['shape-1', 'svg-2-shape-1']);
});

test('deleted SVG parts stay deleted on reparse and do not affect other sources', () => {
  const markup = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><rect x="12" width="5" height="5"/></svg>';
  const source = { id: 'svg-1', name: 'first', svgText: markup, flipY: false,
    deletedShapeIds: ['svg-1-shape-1'] };
  const other = { id: 'svg-2', name: 'second', svgText: markup, flipY: false };
  const ids = (settings) => parseSources([source, other], settings).items.map((item) => item.id);
  assert.deepEqual(ids(options), ['svg-1-shape-2', 'svg-2-shape-1', 'svg-2-shape-2']);
  assert.deepEqual(ids({ ...options, curveSegments: 20 }), ids(options));
  source.legacyIds = true;
  source.deletedShapeIds = ['shape-1'];
  assert.deepEqual(ids(options), ['shape-2', 'svg-2-shape-1', 'svg-2-shape-2']);
});

test('flipping a source with an offset viewbox keeps it centered', () => {
  const source = { id: 'svg-1', name: 'offset', flipY: false,
    svgText: '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="200" width="10" height="5"/></svg>' };
  const first = parseSource(source, options);
  source.bounds = first.sourceBounds;
  const flipped = parseSource(source, { ...options, flipY: true }, first.bounds);
  assert.deepEqual(itemBounds(flipped.items[0]), itemBounds(first.items[0]));
});

test('parent visibility hides geometry without changing child visibility or other sources', () => {
  const markup = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><rect x="12" width="5" height="5"/></svg>';
  const source = { id: 'svg-1', name: 'first', svgText: markup, flipY: false, visible: true };
  const other = { id: 'svg-2', name: 'other', svgText: svg(0, 10), flipY: false, visible: true };
  const model = parseSources([source, other], options);
  model.items[1].visible = false;
  const buildOptions = { defaultDepth: 4, overlapMode: 'raw', wireframe: false, selectedShapeIds: new Set() };
  const visibleIds = () => {
    const built = buildModelGroup(model, buildOptions);
    const ids = built.group.children.map((mesh) => mesh.userData.shapeId);
    disposeGroup(built.group);
    disposeGroup(built.ghostGroup);
    return ids;
  };
  assert.deepEqual(visibleIds(), ['svg-1-shape-1', 'svg-2-shape-1']);
  source.visible = false;
  assert.deepEqual(visibleIds(), ['svg-2-shape-1']);
  assert.deepEqual(model.items.slice(0, 2).map((item) => item.visible), [true, false]);
  source.visible = true;
  assert.deepEqual(visibleIds(), ['svg-1-shape-1', 'svg-2-shape-1']);
});

test('hiding a parent suppresses selected cutout previews', () => {
  const source = { id: 'svg-1', name: 'cutout', svgText: svg(0, 10), flipY: false, visible: true };
  const model = parseSources([source], options);
  const item = model.items[0];
  item.role = 'cutout';
  const buildOptions = { defaultDepth: 4, selectedShapeIds: new Set([item.id]) };
  const previewCount = () => {
    const built = buildModelGroup(model, buildOptions);
    const count = built.ghostGroup.children.length;
    disposeGroup(built.group);
    disposeGroup(built.ghostGroup);
    return count;
  };
  assert.ok(previewCount() > 0);
  source.visible = false;
  assert.equal(previewCount(), 0);
});

test('imported faces keep holes and transforms, are not exported, and extrude independently', () => {
  const source = { id: 'svg-1', name: 'ring', flipY: false, visible: true, importAsFaces: true,
    svgText: '<svg xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M0 0H10V10H0Z M2 2H8V8H2Z"/><rect x="12" width="4" height="4"/></svg>' };
  const model = parseSources([source], options);
  assert.deepEqual(model.items.map((item) => item.customDepth), [0, 0]);
  assert.equal(model.items[0].holes.length, 1);
  model.items[0].transform.tx = 3;
  model.items[0].zOffset = 2;
  const buildOptions = { defaultDepth: 4, overlapMode: 'raw', selectedShapeIds: new Set() };
  let built = buildModelGroup(model, buildOptions);
  assert.equal(built.group.children.length, 0);
  assert.equal(built.triangles, 0);
  assert.equal(built.faceGroup.children.length, 2);
  assert.equal(built.faceGroup.children[0].position.z, 2);
  assert.ok(built.faceGroup.children[0].children[0].isLineSegments);
  disposeGroup(built.group); disposeGroup(built.ghostGroup); disposeGroup(built.faceGroup);
  const extrusion = extrudeOperation.start([model.items[0]], { defaultDepth: 4 });
  assert.equal(extrusion.initialValue, 4);
  extrusion.preview(7);
  extrusion.cancel();
  assert.equal(model.items[0].customDepth, 0);
  extrusion.commit(7);
  built = buildModelGroup(model, buildOptions);
  assert.equal(built.group.children.length, 1);
  assert.equal(built.faceGroup.children.length, 1);
  assert.ok(built.triangles > 0);
  disposeGroup(built.group); disposeGroup(built.ghostGroup); disposeGroup(built.faceGroup);
  assert.equal(makeSvgBodies(model.items, source.id, 4), 1);
  assert.deepEqual(model.items.map((item) => item.customDepth), [7, 4]);
});

test('face scaling, visibility and automatic conversion preserve other sources and bodies', () => {
  const first = { id: 'svg-1', name: 'first', svgText: svg(0, 10), flipY: false, importAsFaces: true, visible: true };
  const second = { id: 'svg-2', name: 'second', svgText: svg(0, 10), flipY: false, importAsFaces: true, visible: true };
  const model = parseSources([first, second], options);
  const face = model.items[0];
  scaleOperation.start([face], { defaultDepth: 4 }).commit({ x: 2, y: 1, z: 2 });
  assert.equal(face.customDepth, 0);
  first.visible = false;
  let built = buildModelGroup(model, { defaultDepth: 4, overlapMode: 'raw' });
  assert.deepEqual(built.faceGroup.children.map((mesh) => mesh.userData.shapeId), ['svg-2-shape-1']);
  disposeGroup(built.group); disposeGroup(built.ghostGroup); disposeGroup(built.faceGroup);
  assert.throws(() => makeSvgBodies(model.items, first.id, 0), /height/);
  assert.equal(makeSvgBodies(model.items, first.id, 4), 1);
  assert.equal(model.items[1].customDepth, 0);
  first.visible = true;
  built = buildModelGroup(model, { defaultDepth: 4, overlapMode: 'raw' });
  assert.equal(built.group.children.length, 1);
  assert.equal(built.faceGroup.children.length, 1);
  disposeGroup(built.group); disposeGroup(built.ghostGroup); disposeGroup(built.faceGroup);
});

test('flat SVG cutouts do not subtract until extruded', () => {
  const source = { id: 'svg-1', name: 'cut', flipY: false, importAsFaces: true,
    svgText: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><rect x="2" y="2" width="4" height="4"/></svg>' };
  const model = parseSources([source], options);
  model.items[0].customDepth = 4;
  model.items[1].role = 'cutout';
  const built = buildModelGroup(model, { defaultDepth: 4, overlapMode: 'raw', wireframe: false });
  assert.equal(built.group.children.length, 1);
  assert.equal(built.ghostGroup.children.length, 0);
  assert.equal(built.faceGroup.children.length, 1);
  assert.deepEqual(built.errors, []);
  disposeGroup(built.group); disposeGroup(built.ghostGroup); disposeGroup(built.faceGroup);
});
