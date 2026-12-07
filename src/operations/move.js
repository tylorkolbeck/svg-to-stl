import { getTransform, translateTransform } from '../itemTransform.js';

export const AXES = ['x', 'y', 'z'];

export function parseMoveOffsets(values) {
  for (const axis of AXES) {
    if (!Number.isFinite(values?.[axis])) {
      return { ok: false, error: 'Enter a number for X, Y and Z.' };
    }
  }
  return { ok: true, offsets: { x: values.x, y: values.y, z: values.z } };
}

/**
 * Millimetres moved along an axis by dragging an on-screen arrow.
 * `axisPxPerMm` is the axis' screen-space direction scaled to pixels per millimetre.
 */
export function axisDragDelta(mouseDx, mouseDy, axisPxPerMm) {
  const lengthSquared = axisPxPerMm.x ** 2 + axisPxPerMm.y ** 2;
  if (lengthSquared < 1e-9) return 0;
  const mm = (mouseDx * axisPxPerMm.x + mouseDy * axisPxPerMm.y) / lengthSquared;
  return Math.round(mm * 10) / 10;
}

/**
 * Moves every selected item by the same X/Y/Z offset in millimetres.
 * X/Y shift the shape's transform; Z shifts its Z offset. Offsets are relative to the start of the operation.
 */
export const moveOperation = {
  id: 'move',
  label: 'Move',

  start(items, { svgPerMm }) {
    const entries = items.map((item) => ({
      item,
      transform: getTransform(item),
      zOffset: Number(item.zOffset) || 0,
    }));
    const apply = (values) => {
      const parsed = parseMoveOffsets(values);
      if (!parsed.ok) return parsed;
      const { x, y, z } = parsed.offsets;
      for (const entry of entries) {
        entry.item.transform = translateTransform(entry.transform, x * svgPerMm, y * svgPerMm);
        entry.item.zOffset = entry.zOffset + z;
      }
      return parsed;
    };

    return {
      initialValue: { x: 0, y: 0, z: 0 },
      preview: apply,
      commit: apply,
      cancel() {
        for (const entry of entries) {
          entry.item.transform = entry.transform;
          entry.item.zOffset = entry.zOffset;
        }
      },
    };
  },
};
