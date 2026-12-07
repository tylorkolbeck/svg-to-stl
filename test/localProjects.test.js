import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalProjects } from '../src/localProjects.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('local projects persist independently and renames update the same project', () => {
  const storage = memoryStorage();
  let next = 0;
  const library = createLocalProjects(storage, () => `id-${++next}`);
  const first = library.save({ name: 'Same', content: 1 });
  const second = library.save({ name: 'Same', content: 2 });
  library.save({ name: 'Renamed', content: 3 }, first);
  assert.deepEqual(createLocalProjects(storage).list(), [
    { id: first, project: { name: 'Renamed', content: 3 } },
    { id: second, project: { name: 'Same', content: 2 } },
  ]);
  assert.throws(() => library.save({ name: 'Missing' }, 'missing'), /no longer exists/);
});

test('storage failures and corrupt libraries do not silently overwrite data', () => {
  const storage = memoryStorage();
  storage.setItem('svg-to-stl.projects', '{broken');
  const library = createLocalProjects(storage, () => 'id');
  assert.throws(() => library.save({ name: 'New' }));
  assert.equal(storage.getItem('svg-to-stl.projects'), '{broken');
  storage.setItem('svg-to-stl.projects', JSON.stringify([{ id: 'a', project: { name: 'A' } }, { id: 'a', project: { name: 'B' } }]));
  assert.throws(() => library.list(), /invalid/);
  const unavailable = createLocalProjects({ getItem: () => null, setItem: () => { throw new Error('quota'); } });
  assert.throws(() => unavailable.save({ name: 'New' }), /quota/);
});

test('previews persist with their project and are replaced on save; legacy entries still load', () => {
  const storage = memoryStorage();
  const library = createLocalProjects(storage, () => 'id');
  const id = library.save({ name: 'Legacy' });
  assert.equal(library.list()[0].preview, undefined);
  library.save({ name: 'Legacy' }, id, 'first-preview');
  assert.equal(library.list()[0].preview, 'first-preview');
  library.save({ name: 'Renamed' }, id, 'new-preview');
  assert.deepEqual(library.list(), [{ id, project: { name: 'Renamed' }, preview: 'new-preview' }]);
});
