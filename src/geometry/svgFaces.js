import * as THREE from 'three';

export function isSvgFace(item) {
  return Boolean(item.sourceId) && item.customDepth === 0;
}

export function makeSvgBodies(items, sourceId, depth) {
  if (!Number.isFinite(depth) || depth < 0.2) throw new Error('Body height must be at least 0.2 mm.');
  let converted = 0;
  for (const item of items) {
    if (item.sourceId === sourceId && isSvgFace(item)) {
      item.customDepth = depth;
      converted++;
    }
  }
  return converted;
}

export function createSvgFace(shape, item) {
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
    color: item.role === 'cutout' ? 0xef4444 : item.color,
    side: THREE.DoubleSide, transparent: true, opacity: 0.65,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  mesh.position.z = item.zOffset;
  mesh.userData.shapeId = item.id;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),
    new THREE.LineBasicMaterial({ color: 0x333333, depthTest: true }));
  edges.position.z = 0.02;
  mesh.add(edges);
  return mesh;
}
