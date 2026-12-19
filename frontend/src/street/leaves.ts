import * as THREE from 'three';

/** Leaves are lit as one round crown instead of a thousand flat cards. */
export function roundNormals(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const center = geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
  const position = geometry.getAttribute('position');
  const normals = new Float32Array(position.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) v.fromBufferAttribute(position, i).sub(center).normalize().toArray(normals, i * 3);
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}
