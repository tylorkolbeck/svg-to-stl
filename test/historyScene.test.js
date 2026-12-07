import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Vector2 } from 'three';
import { createHistory } from '../src/history.js';
import { reviveHistoryScene } from '../src/historyScene.js';
import { parseSources } from '../src/svgSources.js';
import { deleteItems } from '../src/shapeList/deleteItems.js';
import { buildModelGroup, disposeGroup } from '../src/svgPipeline.js';

test('restored SVG parts keep source references and usable geometry', () => {
  const { window } = new JSDOM('');
  globalThis.DOMParser = window.DOMParser;
  const source = {
    id: 'svg-1', name: 'test', flipY: false, visible: true,
    svgText: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>',
  };
  const options = { curveSegments: 12, flipY: false, includeStrokes: true };
  const state = {
    svgSources: [source], model: parseSources([source], options),
    selectedShapeIds: new Set(), lastSelectedShapeId: null,
  };
  const history = createHistory({
    capture: () => structuredClone({ svgSources: state.svgSources, model: state.model }),
    restore: (snapshot) => Object.assign(state, reviveHistoryScene(snapshot)),
  });
  history.reset();
  deleteItems(state, new Set(['svg-1-shape-1']));
  history.record();
  history.undo();
  const item = state.model.items[0];
  assert.equal(item.source, state.svgSources[0]);
  assert.ok(item.contour[0] instanceof Vector2);
  const built = buildModelGroup(state.model, {
    defaultDepth: 4, overlapMode: 'raw', wireframe: false, selectedShapeIds: new Set(),
  });
  assert.equal(built.group.children.length, 1);
  disposeGroup(built.group);
  disposeGroup(built.ghostGroup);
  deleteItems(state, new Set([item.id]));
  assert.deepEqual(state.svgSources[0].deletedShapeIds, [item.id]);
  assert.equal(parseSources(state.svgSources, options, state.model.bounds).items.length, 0);
});
