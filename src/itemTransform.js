import { isSketch, sketchOriginOffset, sketchWorldBounds } from './geometry/sketchTransform.js';

/**
 * Per-shape XY transform stored on each item as `{ sx, sy, tx, ty }`, in SVG units
 * (the same space as `item.contour`): `p' = (sx * x + tx, sy * y + ty)`.
 * Scales and translations compose without rotation, so this stays closed under both.
 */
export const identityTransform = () => ({ sx: 1, sy: 1, tx: 0, ty: 0 });

export const getTransform = (item) => item.transform ?? identityTransform();

export const itemUnitsPerMm = (item, svgPerMm) => item.primitive ? 1 : svgPerMm;

export function transformPoint(transform, x, y) {
  return [x * transform.sx + transform.tx, y * transform.sy + transform.ty];
}

export function translateTransform(transform, dx, dy) {
  return { ...transform, tx: transform.tx + dx, ty: transform.ty + dy };
}

/** Scales by `fx`/`fy` about `pivot`, applied after the existing transform. */
export function scaleTransformAbout(transform, pivot, fx, fy) {
  return {
    sx: transform.sx * fx,
    sy: transform.sy * fy,
    tx: pivot.x + fx * (transform.tx - pivot.x),
    ty: pivot.y + fy * (transform.ty - pivot.y),
  };
}

export function itemBounds(item) {
  const transform = getTransform(item);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of item.contour) {
    const [x, y] = transformPoint(transform, point.x, point.y);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Position of the original XY bounding-box center relative to its imported position, in mm. */
export function itemOriginOffset(item, svgPerMm) {
  if (isSketch(item)) return sketchOriginOffset(item);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of item.contour) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const x = (minX + maxX) / 2;
  const y = (minY + maxY) / 2;
  const [transformedX, transformedY] = transformPoint(getTransform(item), x, y);
  return {
    x: Number(((transformedX - x) / svgPerMm).toPrecision(14)),
    y: Number(((transformedY - y) / svgPerMm).toPrecision(14)),
    z: item.zOffset ?? 0,
  };
}

export function selectionBounds(items) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const item of items) {
    const b = itemBounds(item);
    bounds.minX = Math.min(bounds.minX, b.minX);
    bounds.minY = Math.min(bounds.minY, b.minY);
    bounds.maxX = Math.max(bounds.maxX, b.maxX);
    bounds.maxY = Math.max(bounds.maxY, b.maxY);
  }
  return bounds;
}

export function selectionWorldBounds(items, svgPerMm, svgCenter) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const item of items) {
    if (isSketch(item)) {
      const box = sketchWorldBounds(item);
      bounds.minX = Math.min(bounds.minX, box.min.x);
      bounds.minY = Math.min(bounds.minY, box.min.y);
      bounds.maxX = Math.max(bounds.maxX, box.max.x);
      bounds.maxY = Math.max(bounds.maxY, box.max.y);
      continue;
    }
    const b = itemBounds(item);
    const units = itemUnitsPerMm(item, svgPerMm);
    const center = item.primitive ? { x: 0, y: 0 } : svgCenter;
    bounds.minX = Math.min(bounds.minX, (b.minX - center.x) / units);
    bounds.maxX = Math.max(bounds.maxX, (b.maxX - center.x) / units);
    bounds.minY = Math.min(bounds.minY, (b.minY - center.y) / units);
    bounds.maxY = Math.max(bounds.maxY, (b.maxY - center.y) / units);
  }
  return bounds;
}

export function isValidTransform(value) {
  return Boolean(value) && typeof value === 'object' &&
    Number.isFinite(value.sx) && value.sx > 0 &&
    Number.isFinite(value.sy) && value.sy > 0 &&
    Number.isFinite(value.tx) && Number.isFinite(value.ty);
}
