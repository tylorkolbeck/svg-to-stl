import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../src/history.js';

test('undo, redo, no-op edits, branching and the history limit', () => {
  let state = { items: [] };
  let availability;
  const history = createHistory({
    capture: () => structuredClone(state),
    restore: (value) => { state = value; },
    onChange: (value) => { availability = value; },
    limit: 2,
  });
  history.reset();
  assert.deepEqual(availability, { canUndo: false, canRedo: false });
  assert.equal(history.record(), false);
  state.items.push('one');
  history.record();
  state.items.push('two');
  history.record();
  state.items.push('three');
  history.record();
  assert.equal(history.undo(), true);
  assert.deepEqual(state.items, ['one', 'two']);
  assert.equal(history.undo(), true);
  assert.deepEqual(state.items, ['one']);
  assert.equal(history.undo(), false);
  assert.equal(history.redo(), true);
  assert.deepEqual(state.items, ['one', 'two']);
  state.items.push('new');
  history.record();
  assert.equal(history.redo(), false);
  history.reset();
  assert.deepEqual(availability, { canUndo: false, canRedo: false });
});

test('failed restoration leaves history available for retry', () => {
  let state = 0;
  let fail = true;
  const history = createHistory({
    capture: () => state,
    restore: (value) => {
      if (fail) throw new Error('restore failed');
      state = value;
    },
  });
  history.reset();
  state = 1;
  history.record();
  assert.throws(() => history.undo(), /restore failed/);
  fail = false;
  assert.equal(history.undo(), true);
  assert.equal(state, 0);
});

test('saved history state follows undo, redo, branching and reset', () => {
  let state = 'initial';
  const history = createHistory({ capture: () => state, restore: (value) => { state = value; }, limit: 1 });
  history.reset();
  assert.equal(history.isDirty(), true);
  history.markSaved();
  assert.equal(history.isDirty(), false);
  state = 'edited';
  assert.equal(history.isDirty(), true);
  history.record();
  history.undo();
  assert.equal(history.isDirty(), false);
  history.redo();
  assert.equal(history.isDirty(), true);
  history.markSaved();
  state = 'other';
  history.record();
  history.undo();
  assert.equal(history.isDirty(), false);
  state = 'branch';
  history.record();
  assert.equal(history.isDirty(), true);
  history.reset();
  assert.equal(history.isDirty(), true);
});
