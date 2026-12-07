import { isSafeSketchPlacement, isSketch, sketchDepth, sketchExtrusionVector } from '../geometry/sketchTransform.js';

export const MIN_EXTRUDE_DEPTH = 0.2;

export function parseExtrudeDepth(value) {
  const depth = Number(value);
  if (value === '' || value === null || !Number.isFinite(depth) || depth < MIN_EXTRUDE_DEPTH) {
    return { ok: false, error: `Enter a height of at least ${MIN_EXTRUDE_DEPTH} mm.` };
  }
  return { ok: true, depth };
}

/** Millimetres of model space covered by one screen pixel at the orbit target distance. */
export function mmPerPixel(cameraDistance, fovDegrees, viewportHeight) {
  return 2 * cameraDistance * Math.tan((fovDegrees * Math.PI) / 360) / viewportHeight;
}

/** Depth after dragging the arrow `deltaY` pixels upward, snapped to 0.1 mm and clamped to the minimum. */
export function depthFromDrag(initialDepth, deltaY, pixelScale) {
  const raw = initialDepth + deltaY * pixelScale;
  return Math.max(MIN_EXTRUDE_DEPTH, Math.round(raw * 10) / 10);
}

/**
 * Sets one absolute extrusion height for every selected item.
 * `preview` can be called repeatedly; `commit` keeps the last valid height; `cancel` restores the originals.
 */
export const extrudeOperation = {
  id: 'extrude',
  label: 'Extrude',

  start(items, { defaultDepth }) {
    const entries = items.map((item) => ({
      item,
      originalDepth: isSketch(item) ? item.depth : item.customDepth,
      factor: isSketch(item) ? sketchExtrusionVector(item).length() : null,
    }));
    const apply = (value) => {
      const parsed = parseExtrudeDepth(value);
      if (!parsed.ok) return parsed;
      if (entries.some((entry) => entry.factor !== null &&
          (!Number.isFinite(parsed.depth / entry.factor) || !(parsed.depth / entry.factor > 0) ||
           !isSafeSketchPlacement({ ...entry.item, depth: parsed.depth / entry.factor })))) {
        return { ok: false, error: 'The resulting sketch extrusion is invalid.' };
      }
      for (const entry of entries) {
        if (entry.factor !== null) entry.item.depth = parsed.depth / entry.factor;
        else entry.item.customDepth = parsed.depth;
      }
      return parsed;
    };

    return {
      initialValue: isSketch(items[0]) ? sketchDepth(items[0]) || defaultDepth : items[0].customDepth || defaultDepth,
      preview: apply,
      commit: apply,
      cancel() {
        for (const entry of entries) {
          if (entry.factor !== null) entry.item.depth = entry.originalDepth;
          else entry.item.customDepth = entry.originalDepth;
        }
      },
    };
  },
};
