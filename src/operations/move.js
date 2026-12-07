import { getTransform, itemOriginOffset, itemUnitsPerMm, translateTransform } from '../itemTransform.js';
import { getSketchTransform, isSafeSketchPlacement, isSketch } from '../geometry/sketchTransform.js';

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
 * A single item's values are offsets of its origin from its imported position.
 * A multi-item move uses relative offsets and preserves spacing.
 */
export const moveOperation = {
  id: 'move',
  label: 'Move',

  start(items, { svgPerMm }) {
    const entries = items.map((item) => ({
      item,
      transform: getTransform(item),
      zOffset: Number(item.zOffset) || 0,
      transform3d: item.transform3d,
      sketchTransform: isSketch(item) ? getSketchTransform(item) : null,
    }));
    const initialValue = items.length === 1
      ? itemOriginOffset(items[0], itemUnitsPerMm(items[0], svgPerMm))
      : { x: 0, y: 0, z: 0 };
    const apply = (values) => {
      const parsed = parseMoveOffsets(values);
      if (!parsed.ok) return parsed;
      const { x, y, z } = parsed.offsets;
      const sketchTransforms = entries.map((entry) => entry.sketchTransform && ({
        ...entry.sketchTransform,
        tx: entry.sketchTransform.tx + x - initialValue.x,
        ty: entry.sketchTransform.ty + y - initialValue.y,
        tz: entry.sketchTransform.tz + z - initialValue.z,
      }));
      if (sketchTransforms.some((transform, index) =>
        transform && !isSafeSketchPlacement(entries[index].item, transform))) {
        return { ok: false, error: 'The resulting move is too large.' };
      }
      for (const [index, entry] of entries.entries()) {
        if (entry.sketchTransform) {
          entry.item.transform3d = sketchTransforms[index];
          continue;
        }
        const units = itemUnitsPerMm(entry.item, svgPerMm);
        entry.item.transform = translateTransform(
          entry.transform,
          (x - initialValue.x) * units,
          (y - initialValue.y) * units
        );
        entry.item.zOffset = entry.zOffset + z - initialValue.z;
      }
      return parsed;
    };

    return {
      initialValue,
      preview: apply,
      commit: apply,
      cancel() {
        for (const entry of entries) {
          if (entry.sketchTransform) {
            if (entry.transform3d === undefined) delete entry.item.transform3d;
            else entry.item.transform3d = entry.transform3d;
            continue;
          }
          entry.item.transform = entry.transform;
          entry.item.zOffset = entry.zOffset;
        }
      },
    };
  },
};
