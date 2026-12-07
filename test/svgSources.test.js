import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { nextSvgId, parseSource, parseSources, svgSourceName } from '../src/svgSources.js';
import { itemBounds } from '../src/itemTransform.js';
import { buildModelGroup, disposeGroup } from '../src/svgPipeline.js';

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
  const buildOptions = { targetWidth: 80, defaultDepth: 4, overlapMode: 'raw', wireframe: false, selectedShapeIds: new Set() };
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
  const buildOptions = { targetWidth: 80, defaultDepth: 4, selectedShapeIds: new Set([item.id]) };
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
