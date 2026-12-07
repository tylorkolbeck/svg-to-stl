import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createShapeNameEditor } from '../src/shapeList/shapeName.js';
import { createVisibilityButton } from '../src/shapeList/visibility.js';
import { selectionInfo, formatSelectionInfo } from '../src/shapeList/selectionInfo.js';
import { createSourceTree } from '../src/shapeList/sourceTree.js';
import { deleteItems } from '../src/shapeList/deleteItems.js';

test('deleting selected mixed items preserves other items and removes cutout references', () => {
  const source = { id: 'svg-1' };
  const svg = { id: 'svg-1-shape-1', source };
  const cube = { id: 'primitive-1', primitive: { type: 'cube' } };
  const other = { id: 'svg-1-shape-2', source };
  const cutter = {
    id: 'sketch-1', points: [], depth: 1,
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
    cutoutTargets: [svg.id, cube.id, other.id],
  };
  const state = {
    model: { items: [svg, cube, other, cutter] },
    selectedShapeIds: new Set([svg.id, cube.id, other.id]),
    lastSelectedShapeId: svg.id,
  };
  assert.equal(deleteItems(state, new Set([svg.id, cube.id])), true);
  assert.deepEqual(state.model.items, [other, cutter]);
  assert.deepEqual(source.deletedShapeIds, [svg.id]);
  assert.deepEqual(cutter.cutoutTargets, [other.id]);
  assert.deepEqual([...state.selectedShapeIds], [other.id]);
  assert.equal(state.lastSelectedShapeId, null);
  assert.equal(deleteItems(state, new Set(['missing'])), false);
});

test('SVG tree parents expose their count and toggle without changing children', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    let toggles = 0;
    const child = document.createElement('div');
    const source = { id: 'svg-1', name: 'Many shapes', visible: true };
    const callbacks = { onToggle: () => toggles++, onRename: () => {}, onVisibilityChange: () => {} };
    const collapsed = createSourceTree(source, [], 500, true, callbacks);
    assert.equal(collapsed.querySelector('.shape-source-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(collapsed.querySelector('.shape-source-count').textContent, '500');
    assert.equal(collapsed.querySelector('.shape-source-children'), null);
    collapsed.querySelector('.shape-source-toggle').click();
    assert.equal(toggles, 1);
    const expanded = createSourceTree(source, [child], 1, false, callbacks);
    assert.equal(expanded.querySelector('.shape-source-toggle').getAttribute('aria-expanded'), 'true');
    assert.equal(expanded.querySelector('.shape-source-children').firstChild, child);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});

test('SVG parent name and visibility controls operate independently of collapse', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const source = { id: 'svg-1', name: 'Artwork', visible: true };
    let renames = 0;
    let visibilityChanges = 0;
    let toggles = 0;
    const tree = createSourceTree(source, [], 2, true, {
      onToggle: () => toggles++, onRename: () => renames++, onVisibilityChange: () => visibilityChanges++,
    });

    document.body.append(tree);
    tree.querySelector('.shape-rename-btn').click();
    const input = tree.querySelector('input');
    assert.equal(input.getAttribute('aria-label'), 'SVG name');
    input.value = '   ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(tree.querySelector('[role="alert"]').textContent, 'Enter an SVG name.');
    input.value = ' Renamed ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(source.name, 'Renamed');
    assert.equal(renames, 1);
    assert.equal(tree.querySelector('.shape-source-toggle').getAttribute('aria-label'), 'Expand Renamed');
    const eye = tree.querySelector('.shape-visibility-btn');
    assert.equal(eye.getAttribute('aria-label'), 'Visibility for Renamed');
    eye.click();
    assert.equal(source.visible, false);
    assert.equal(eye.getAttribute('aria-pressed'), 'false');
    assert.equal(visibilityChanges, 1);
    assert.equal(toggles, 0);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});

test('SVG body conversion is available for collapsed sources and disabled without faces', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    let conversions = 0;
    const callbacks = { onToggle() {}, onVisibilityChange() {}, onMakeBodies: () => conversions++ };
    const source = { id: 'svg-1', name: 'Artwork', visible: true };
    const tree = createSourceTree(source, [], 2, true, { ...callbacks, canMakeBodies: true });
    const button = tree.querySelector('[aria-label="Make bodies from Artwork"]');
    button.click();
    assert.equal(conversions, 1);
    const disabled = createSourceTree(source, [], 2, true, callbacks);
    disabled.querySelector('[aria-label="Make bodies from Artwork"]').click();
    assert.equal(conversions, 1);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});

test('visibility eye toggles the item without selecting its row', () => {
  const dom = new JSDOM('<!doctype html><body><div id="row"></div></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const item = { label: 'Part', visible: true };
    let changes = 0;
    let selections = 0;
    const row = document.getElementById('row');
    row.addEventListener('click', () => selections++);
    const button = createVisibilityButton(item, () => changes++);
    row.append(button);
    assert.equal(button.getAttribute('aria-label'), 'Visibility for Part');
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(button.title, 'Hide Part');
    button.click();
    assert.equal(item.visible, false);
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    assert.equal(button.title, 'Show Part');
    assert.ok(button.querySelector('path[d="M3 3l18 18"]'));
    button.click();
    assert.equal(item.visible, true);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(changes, 2);
    assert.equal(selections, 0);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});

test('selection information uses effective heights and reports mixed values', () => {
  const items = [
    { id: 'a', customDepth: null, zOffset: 0 },
    { id: 'b', customDepth: 4, zOffset: -2 },
  ];
  assert.equal(selectionInfo(items, new Set(), 4), null);
  const one = selectionInfo(items, new Set(['a']), 4);
  assert.equal(formatSelectionInfo(one), '1 selected \u2022 H: 4 mm \u2022 Z offset: 0 mm');
  const both = selectionInfo(items, new Set(['a', 'b']), 4);
  assert.equal(both.height, 4);
  assert.equal(both.zOffset, null);
  items[1].customDepth = 7;
  assert.match(formatSelectionInfo(selectionInfo(items, new Set(['a', 'b']), 4)), /H: Mixed/);
  const sketch = {
    id: 'sketch-1', depth: 0, points: [],
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0] },
  };
  assert.equal(selectionInfo([sketch], new Set([sketch.id]), 4).height, 0);
  sketch.depth = 9;
  assert.equal(selectionInfo([sketch], new Set([sketch.id]), 4).height, 9);
});

test('part renaming commits, cancels and rejects empty names', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const previousDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const item = { label: 'Original' };
    let changes = 0;
    const editor = createShapeNameEditor(item, () => { changes++; });
    document.body.append(editor);
    editor.querySelector('button').click();
    let input = editor.querySelector('input');
    input.value = '  New name  ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(changes, 1);
    editor.querySelector('button').click();
    input = editor.querySelector('input');
    input.value = '   ';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(editor.querySelector('[role="alert"]').textContent, 'Enter a part name.');
    input.value = 'Cancelled';
    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(item.label, 'New name');
    assert.equal(changes, 1);
  } finally {
    globalThis.document = previousDocument;
    dom.window.close();
  }
});
