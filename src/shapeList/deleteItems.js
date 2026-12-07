import { pruneCutoutTargets } from '../geometry/cutoutTargets.js';

export function deleteItems(state, ids) {
  const removed = state.model.items.filter((item) => ids.has(item.id));
  if (!removed.length) return false;

  for (const item of removed) {
    if (item.source) {
      item.source.deletedShapeIds ||= [];
      if (!item.source.deletedShapeIds.includes(item.id)) item.source.deletedShapeIds.push(item.id);
    }
    state.selectedShapeIds.delete(item.id);
    if (state.lastSelectedShapeId === item.id) state.lastSelectedShapeId = null;
  }
  state.model.items = state.model.items.filter((item) => !ids.has(item.id));
  pruneCutoutTargets(state.model.items);
  return true;
}
