import * as T from 'three';
import assert from 'node:assert/strict';
export function namedMesh(parent: T.Object3D, name: string) {
  const child = parent.getObjectByName(name);
  assert(child instanceof T.Mesh && !Array.isArray(child.material), name);
  return child as T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>;
}
export function batchGeometry(scene: T.Scene) {
  const batch = scene.children.find(
    (child): child is T.Mesh<T.InstancedBufferGeometry> =>
      child instanceof T.Mesh && child.geometry instanceof T.InstancedBufferGeometry,
  );
  assert(batch);
  return batch.geometry;
}
// The tested callbacks patch shader text and uniforms without touching a GPU.
export function compile(material: T.Material) {
  const shader = { ...T.ShaderLib.lambert, uniforms: {} } as Parameters<T.Material['onBeforeCompile']>[0];
  material.onBeforeCompile(shader, {} as T.WebGLRenderer);
  return shader;
}
