import {
  getTransform,
  itemUnitsPerMm,
  scaleTransformAbout,
  selectionWorldBounds,
} from '../itemTransform.js';
import { getSketchTransform, isSafeSketchPlacement, isSketch, sketchDepth, sketchWorldBounds } from '../geometry/sketchTransform.js';
import { MIN_EXTRUDE_DEPTH } from './extrude.js';
import { AXES } from './move.js';

export const MIN_SCALE_FACTOR = 0.01;

export function parseScaleFactors(values) {
  for (const axis of AXES) {
    const factor = values?.[axis];
    if (!Number.isFinite(factor) || factor < MIN_SCALE_FACTOR) {
      return { ok: false, error: `Enter a scale factor of at least ${MIN_SCALE_FACTOR}.` };
    }
  }
  return { ok: true, factors: { x: values.x, y: values.y, z: values.z } };
}

/** Result of editing one axis: with uniform scaling every axis follows it. */
export function withAxisValue(factors, axis, value, uniform) {
  return uniform ? { x: value, y: value, z: value } : { ...factors, [axis]: value };
}

/** Multiplies every factor by the same ratio, rounded to 0.01, so non-uniform proportions are kept. */
export function scaleFactorsByRatio(factors, ratio) {
  const round = (value) => Math.max(MIN_SCALE_FACTOR, Math.round(value * ratio * 100) / 100);
  return { x: round(factors.x), y: round(factors.y), z: round(factors.z) };
}

/** Scale ratio when a handle is dragged from `startDistance` to `distance` away from the pivot, in pixels. */
export function scaleRatioFromDrag(startDistance, distance) {
  if (!(startDistance > 0)) return 1;
  return Math.max(MIN_SCALE_FACTOR, distance / startDistance);
}

/**
 * Scales the selection about the centre of its XY footprint; Z scales height and
 * Z offsets about the lowest selected Z offset so the selection stays on the build plate.
 * Factors are relative to the start of the operation (1 = unchanged).
 */
export const scaleOperation = {
  id: 'scale',
  label: 'Scale',

  start(items, { defaultDepth, svgPerMm = 1, svgCenter = { x: 0, y: 0 }, zBase = 0 }) {
    const bounds = selectionWorldBounds(items, svgPerMm, svgCenter);
    const pivot = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const zBottom = Math.min(...items.map((item) =>
      isSketch(item) ? sketchWorldBounds(item).min.z - zBase : Number(item.zOffset) || 0));
    const entries = items.map((item) => ({
      item,
      transform: getTransform(item),
      customDepth: item.customDepth,
      zOffset: Number(item.zOffset) || 0,
      transform3d: item.transform3d,
      sketchTransform: isSketch(item) ? getSketchTransform(item) : null,
    }));

    const restore = (entry) => {
      if (entry.sketchTransform) {
        if (entry.transform3d === undefined) delete entry.item.transform3d;
        else entry.item.transform3d = entry.transform3d;
        return;
      }
      entry.item.transform = entry.transform;
      entry.item.customDepth = entry.customDepth;
      entry.item.zOffset = entry.zOffset;
    };

    const apply = (values) => {
      const parsed = parseScaleFactors(values);
      if (!parsed.ok) return parsed;
      const { x, y, z } = parsed.factors;
      const sketchTransforms = entries.map((entry) => {
        if (!entry.sketchTransform) return null;
        const original = entry.sketchTransform;
        const zPivot = zBottom + zBase;
        return {
          sx: original.sx * x, sy: original.sy * y, sz: original.sz * z,
          tx: pivot.x + x * (original.tx - pivot.x),
          ty: pivot.y + y * (original.ty - pivot.y),
          tz: zPivot + z * (original.tz - zPivot),
        };
      });
      for (const [index, entry] of entries.entries()) {
        const transform = sketchTransforms[index];
        if (transform && !isSafeSketchPlacement(entry.item, transform)) {
          return { ok: false, error: 'The resulting sketch scale is too large.' };
        }
        if (transform && (!Number.isFinite(sketchDepth(entry.item, transform)) ||
            (entry.item.depth > 0 && sketchDepth(entry.item, transform) + 1e-10 < MIN_EXTRUDE_DEPTH))) {
          return { ok: false, error: `Scaled sketch extrusions must be at least ${MIN_EXTRUDE_DEPTH} mm.` };
        }
      }
      for (const [index, entry] of entries.entries()) {
        restore(entry);
        if (entry.sketchTransform) {
          entry.item.transform3d = sketchTransforms[index];
          continue;
        }
        const units = itemUnitsPerMm(entry.item, svgPerMm);
        const center = entry.item.primitive ? { x: 0, y: 0 } : svgCenter;
        const localPivot = { x: pivot.x * units + center.x, y: pivot.y * units + center.y };
        entry.item.transform = scaleTransformAbout(entry.transform, localPivot, x, y);
        if (z !== 1) {
          const depth = entry.customDepth ?? defaultDepth;
          entry.item.customDepth = Math.max(MIN_EXTRUDE_DEPTH, depth * z);
          entry.item.zOffset = zBottom + (entry.zOffset - zBottom) * z;
        }
      }
      return parsed;
    };

    return {
      initialValue: { x: 1, y: 1, z: 1 },
      preview: apply,
      commit: apply,
      cancel() {
        entries.forEach(restore);
      },
    };
  },
};
