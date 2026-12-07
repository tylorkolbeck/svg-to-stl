import * as THREE from 'three';

export function removeDegenerateTriangles(mesh, tolerance = 1e-5) {
  const geometry = mesh.geometry;
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const start = geometry.drawRange.start;
  const count = Math.min(geometry.drawRange.count, (index ? index.count : positions.count) - start);
  if (!index || count % 3 !== 0) return false;
  mesh.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const retained = [];
  for (let i = start; i < start + count; i += 3) {
    const indices = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const vertices = indices.map((vertex) => {
      point.fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
      return [point.x, point.y, point.z].map((value) => Math.round(value / tolerance)).join(',');
    });
    if (new Set(vertices).size === 3) retained.push(...indices);
  }
  if (count > 0 && retained.length === 0) return false;
  if (retained.length !== count) {
    geometry.setIndex(retained);
    geometry.clearGroups();
    geometry.addGroup(0, retained.length, 0);
    geometry.setDrawRange(0, retained.length);
    geometry.boundingBox = new THREE.Box3();
    for (const vertex of retained) {
      geometry.boundingBox.expandByPoint(point.fromBufferAttribute(positions, vertex));
    }
    geometry.boundingSphere = null;
  }
  return true;
}

export function isWatertightMesh(mesh, tolerance = 1e-5) {
  const geometry = mesh.geometry;
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const start = geometry.drawRange.start;
  const count = Math.min(geometry.drawRange.count, (index ? index.count : positions.count) - start);
  if (count === 0) return true;
  if (count % 3 !== 0) return false;
  mesh.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const key = (i) => {
    point.fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    if (![point.x, point.y, point.z].every(Number.isFinite)) return null;
    return [point.x, point.y, point.z].map((value) => Math.round(value / tolerance)).join(',');
  };
  const edges = new Map();
  for (let i = start; i < start + count; i += 3) {
    const vertices = [key(i), key(i + 1), key(i + 2)];
    if (vertices.some((vertex) => vertex === null) || new Set(vertices).size !== 3) return false;
    for (let j = 0; j < 3; j++) {
      const a = vertices[j];
      const b = vertices[(j + 1) % 3];
      const forward = a < b;
      const edge = forward ? `${a}|${b}` : `${b}|${a}`;
      const entry = edges.get(edge) || { count: 0, direction: 0 };
      entry.count++;
      entry.direction += forward ? 1 : -1;
      edges.set(edge, entry);
    }
  }
  return [...edges.values()].every((edge) => edge.count === 2 && edge.direction === 0);
}
