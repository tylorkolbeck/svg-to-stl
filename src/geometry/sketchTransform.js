import * as THREE from 'three';

export const isSketch = (item) => Boolean(item?.plane && Array.isArray(item.points));

export function getSketchTransform(item) {
  return item.transform3d ?? { sx: 1, sy: 1, sz: 1, tx: 0, ty: 0, tz: 0 };
}

export function isValidSketchTransform(transform) {
  return Boolean(transform) && typeof transform === 'object' &&
    ['sx', 'sy', 'sz'].every((key) => Number.isFinite(transform[key]) && transform[key] > 0) &&
    ['tx', 'ty', 'tz'].every((key) => Number.isFinite(transform[key]));
}

export function sketchExtrusionVector(item, transform = getSketchTransform(item)) {
  const u = new THREE.Vector3(...item.plane.u);
  const v = new THREE.Vector3(...item.plane.v);
  const normal = u.cross(v);
  if (item.reverse) normal.negate();
  return normal.multiply(new THREE.Vector3(transform.sx, transform.sy, transform.sz));
}

export function sketchDepth(item, transform = getSketchTransform(item)) {
  return item.depth * sketchExtrusionVector(item, transform).length();
}

export function sketchOriginOffset(item) {
  const transform = getSketchTransform(item);
  const [x, y, z] = item.plane.origin;
  return {
    x: Number((x * (transform.sx - 1) + transform.tx).toPrecision(14)),
    y: Number((y * (transform.sy - 1) + transform.ty).toPrecision(14)),
    z: Number((z * (transform.sz - 1) + transform.tz).toPrecision(14)),
  };
}

export function sketchWorldBounds(item) {
  const transform = getSketchTransform(item);
  const origin = new THREE.Vector3(...item.plane.origin);
  const u = new THREE.Vector3(...item.plane.u);
  const v = new THREE.Vector3(...item.plane.v);
  const normal = new THREE.Vector3().crossVectors(u, v);
  if (item.reverse) normal.negate();
  const scale = new THREE.Vector3(transform.sx, transform.sy, transform.sz);
  const translation = new THREE.Vector3(transform.tx, transform.ty, transform.tz);
  const bounds = new THREE.Box3();
  for (const point of item.points) {
    const base = origin.clone().addScaledVector(u, point.x).addScaledVector(v, point.y);
    bounds.expandByPoint(base.clone().multiply(scale).add(translation));
    bounds.expandByPoint(base.addScaledVector(normal, item.depth).multiply(scale).add(translation));
  }
  return bounds;
}

export function isSafeSketchPlacement(item, transform = getSketchTransform(item)) {
  if (!isValidSketchTransform(transform)) return false;
  const bounds = sketchWorldBounds({ ...item, transform3d: transform });
  return [...bounds.min.toArray(), ...bounds.max.toArray()].every((value) =>
    Number.isFinite(value) && Number.isFinite(Math.fround(value)));
}

export function applySketchTransform(mesh, item) {
  const transform = getSketchTransform(item);
  mesh.scale.set(transform.sx, transform.sy, transform.sz);
  mesh.position.set(transform.tx, transform.ty, transform.tz);
}
