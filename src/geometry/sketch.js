import * as THREE from 'three';
import { getSketchTransform, isSafeSketchPlacement, isValidSketchTransform, sketchDepth } from './sketchTransform.js';

const EPSILON = 1e-8;

function vector3(value) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new Error('Sketch plane vectors must contain three finite numbers.');
  }
  return new THREE.Vector3(...value);
}

export function sketchFrame(plane) {
  if (!plane || typeof plane !== 'object') throw new Error('Sketch plane is missing.');
  const origin = vector3(plane.origin);
  const u = vector3(plane.u);
  const v = vector3(plane.v);
  if (Math.abs(u.length() - 1) > 1e-6 || Math.abs(v.length() - 1) > 1e-6 ||
      Math.abs(u.dot(v)) > 1e-6) {
    throw new Error('Sketch plane axes must be orthonormal.');
  }
  return { origin, u, v, normal: new THREE.Vector3().crossVectors(u, v) };
}

export function planeFromNormal(origin, normal) {
  if (!origin || !normal ||
      ![origin.x, origin.y, origin.z, normal.x, normal.y, normal.z].every(Number.isFinite) ||
      normal.lengthSq() < EPSILON) {
    throw new Error('Cannot create a sketch plane from this face.');
  }
  const n = normal.clone().normalize();
  const reference = Math.abs(n.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(reference, n).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return { origin: origin.toArray(), u: u.toArray(), v: v.toArray() };
}

export function rayToSketchPoint(ray, plane) {
  const { origin, u, v, normal } = sketchFrame(plane);
  const hit = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin), new THREE.Vector3());
  if (!hit) return null;
  const offset = hit.sub(origin);
  return { x: offset.dot(u), y: offset.dot(v) };
}

export function sketchPointToWorld(point, plane) {
  const { origin, u, v } = sketchFrame(plane);
  return origin.addScaledVector(u, point.x).addScaledVector(v, point.y);
}

export function pointAtLength(start, direction, length) {
  if (!Number.isFinite(length) || length <= 0) throw new Error('Enter a length greater than zero.');
  const dx = direction.x - start.x;
  const dy = direction.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance < EPSILON) throw new Error('Move the pointer to set a direction.');
  return { x: start.x + dx * length / distance, y: start.y + dy * length / distance };
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function onSegment(a, b, p) {
  return Math.abs(cross(a, b, p)) <= EPSILON &&
    p.x >= Math.min(a.x, b.x) - EPSILON && p.x <= Math.max(a.x, b.x) + EPSILON &&
    p.y >= Math.min(a.y, b.y) - EPSILON && p.y <= Math.max(a.y, b.y) + EPSILON;
}

function intersects(a, b, c, d) {
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (((abC > EPSILON && abD < -EPSILON) || (abC < -EPSILON && abD > EPSILON)) &&
      ((cdA > EPSILON && cdB < -EPSILON) || (cdA < -EPSILON && cdB > EPSILON))) return true;
  return onSegment(a, b, c) || onSegment(a, b, d) ||
    onSegment(c, d, a) || onSegment(c, d, b);
}

export function validateProfile(points) {
  if (!Array.isArray(points) || points.length < 3 ||
      points.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    throw new Error('A profile needs at least three finite points.');
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < EPSILON) {
      throw new Error('Profile edges must have a nonzero length.');
    }
  }
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const previous = points[(i + points.length - 1) % points.length];
    if (Math.abs(cross(previous, a, b)) <= EPSILON &&
        (previous.x - a.x) * (b.x - a.x) + (previous.y - a.y) * (b.y - a.y) > 0) {
      throw new Error('Profile edges must not overlap.');
    }
    twiceArea += a.x * b.y - b.x * a.y;
    for (let j = i + 1; j < points.length; j++) {
      if (j === i + 1 || (i === 0 && j === points.length - 1)) continue;
      if (intersects(a, b, points[j], points[(j + 1) % points.length])) {
        throw new Error('Profile edges must not intersect.');
      }
    }
  }
  if (Math.abs(twiceArea) < EPSILON) throw new Error('Profile must enclose an area.');
  return points;
}

export function validateSketch(sketch) {
  if (!sketch || typeof sketch.id !== 'string' || !/^sketch-\d+$/.test(sketch.id) ||
      typeof sketch.label !== 'string' || !sketch.label.trim() ||
      typeof sketch.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(sketch.color) ||
      !(sketch.visible === undefined || typeof sketch.visible === 'boolean') ||
      !(sketch.reverse === undefined || typeof sketch.reverse === 'boolean') ||
      !(sketch.role === undefined || ['solid', 'cutout'].includes(sketch.role)) ||
      !(sketch.cutoutTargets === undefined || (Array.isArray(sketch.cutoutTargets) &&
        sketch.cutoutTargets.every((id) => typeof id === 'string' && id && id !== sketch.id) &&
        new Set(sketch.cutoutTargets).size === sketch.cutoutTargets.length)) ||
      !Number.isFinite(sketch.depth) || sketch.depth < 0 ||
      !(sketch.transform3d === undefined || isValidSketchTransform(sketch.transform3d))) {
    throw new Error('Invalid sketch definition.');
  }
  sketchFrame(sketch.plane);
  validateProfile(sketch.points);
  if (!isSafeSketchPlacement(sketch)) throw new Error('Sketch coordinates or transform are too large.');
  const physicalDepth = sketchDepth(sketch, getSketchTransform(sketch));
  if (!Number.isFinite(physicalDepth) || (sketch.depth > 0 && physicalDepth + 1e-10 < 0.2)) {
    throw new Error('Extrusion must be zero or at least 0.2 mm.');
  }
  const geometry = createSketchGeometry(sketch.plane, sketch.points, sketch.depth, sketch.reverse);
  geometry.dispose();
  return sketch;
}

export function createSketchGeometry(plane, points, depth = 0, reverse = false) {
  const { origin, u, v, normal } = sketchFrame(plane);
  validateProfile(points);
  if (!Number.isFinite(depth) || depth < 0) {
    throw new Error('Extrusion must be a nonnegative number.');
  }
  const shape = new THREE.Shape();
  shape.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) shape.lineTo(point.x, point.y);
  shape.closePath();
  const geometry = depth === 0
    ? new THREE.ShapeGeometry(shape)
    : new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  if (reverse && depth > 0) geometry.translate(0, 0, -depth);
  const matrix = new THREE.Matrix4().makeBasis(u, v, normal).setPosition(origin);
  geometry.applyMatrix4(matrix);
  if (!Array.from(geometry.attributes.position.array).every(Number.isFinite)) {
    geometry.dispose();
    throw new Error('Sketch coordinates or extrusion are too large.');
  }
  geometry.computeVertexNormals();
  return geometry;
}
