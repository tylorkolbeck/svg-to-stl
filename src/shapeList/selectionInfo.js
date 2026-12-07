import { isSketch, sketchDepth, sketchOriginOffset } from '../geometry/sketchTransform.js';

export function selectionInfo(items, selectedIds, defaultDepth) {
  const selected = items.filter((item) => selectedIds.has(item.id));
  if (!selected.length) return null;
  const commonValue = (getValue) => {
    const first = getValue(selected[0]);
    return selected.every((item) => getValue(item) === first) ? first : null;
  };
  return {
    count: selected.length,
    height: commonValue((item) => isSketch(item) ? Number(sketchDepth(item).toPrecision(14)) : item.customDepth ?? defaultDepth),
    zOffset: commonValue((item) => isSketch(item) ? sketchOriginOffset(item).z : item.zOffset ?? 0),
  };
}

export function formatSelectionInfo(info) {
  const format = (value) => value === null ? 'Mixed' : `${Number(value.toFixed(3))} mm`;
  return `${info.count} selected \u2022 H: ${format(info.height)} \u2022 Z offset: ${format(info.zOffset)}`;
}
