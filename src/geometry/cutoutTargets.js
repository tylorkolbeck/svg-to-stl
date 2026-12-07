import { isSketch } from './sketchTransform.js';

export const BASE_PLATE_TARGET = '@base-plate';

export function pruneCutoutTargets(items, removedIds = []) {
  const validIds = new Set([BASE_PLATE_TARGET, ...items.map((item) => item.id)]);
  for (const id of removedIds) validIds.delete(id);
  let removed = 0;
  for (const item of items) {
    if (isSketch(item) && item.cutoutTargets) {
      const previousCount = item.cutoutTargets.length;
      item.cutoutTargets = item.cutoutTargets.filter((id) => validIds.has(id) && id !== item.id);
      removed += previousCount - item.cutoutTargets.length;
    }
  }
  return removed;
}
