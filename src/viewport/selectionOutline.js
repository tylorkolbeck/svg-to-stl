import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

export function createSelectionOutline(parent) {
  const group = new THREE.Group();
  group.name = 'Selection outlines';
  parent.add(group);
  const material = new LineMaterial({
    color: 0xff9500,
    linewidth: 2.5,
    depthTest: true,
    depthWrite: false,
  });

  function clear() {
    while (group.children.length) {
      const line = group.children[0];
      group.remove(line);
      line.geometry.dispose();
    }
  }

  function addMesh(mesh) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, 30);
    const geometry = new LineSegmentsGeometry().fromEdgesGeometry(edges);
    edges.dispose();
    const line = new LineSegments2(geometry, material);
    mesh.updateWorldMatrix(true, false);
    group.updateWorldMatrix(true, false);
    const relativeMatrix = new THREE.Matrix4().copy(group.matrixWorld).invert().multiply(mesh.matrixWorld);
    relativeMatrix.decompose(line.position, line.quaternion, line.scale);
    line.renderOrder = 10;
    group.add(line);
  }

  function update(model, ghosts, selectedIds, otherMeshes = null, faces = null) {
    clear();
    if (model) {
      for (const mesh of model.children) {
        if (mesh.isMesh && mesh.visible && selectedIds.has(mesh.userData.shapeId)) addMesh(mesh);
      }
      if (otherMeshes) {
        for (const mesh of otherMeshes.children) {
          if (mesh.isMesh && mesh.visible && selectedIds.has(mesh.userData.shapeId)) addMesh(mesh);
        }
        if (faces) {
          for (const mesh of faces.children) {
            if (mesh.isMesh && mesh.visible && selectedIds.has(mesh.userData.shapeId)) addMesh(mesh);
          }
        }
      }
    }
    if (ghosts) {
      for (const mesh of ghosts.children) {
        if (mesh.isMesh && mesh.visible) addMesh(mesh);
      }
    }
  }

  function dispose() {
    clear();
    material.dispose();
    parent.remove(group);
  }

  return { update, dispose };
}
