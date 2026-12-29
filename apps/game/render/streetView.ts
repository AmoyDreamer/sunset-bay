import * as T from 'three';
import type { DistrictView } from './districtView.ts';

// The camera has already updated its projection and world matrices. Normalize
// detail distances by the projected size of one metre at the centre of the view.
export class StreetView {
  readonly frustum = new T.Frustum();
  readonly eye = new T.Vector3();
  private readonly clip = new T.Matrix4();
  scale = 1;
  walls: DistrictView | undefined;

  readonly software: boolean;

  constructor(software = false) {
    this.software = software;
  }

  update(camera: T.PerspectiveCamera, height: number) {
    this.walls = undefined;
    this.eye.copy(camera.position);
    this.frustum.setFromProjectionMatrix(
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    this.scale = T.MathUtils.clamp((height * camera.projectionMatrix.elements[5]) / 600, 0.75, 2);
    return this;
  }
}

// Source batches are static, world-space street furniture with live colors.
// Never reorder their matrices: the traffic controller addresses bulbs by slot.
// Allocate packed buffers only on devices that need them.
export function streetInstances(
  scene: T.Scene,
  sources: T.InstancedMesh[],
  range: number,
  simplified?: T.BufferGeometry,
  fullRange = 0,
  horizon?: { geometry: T.BufferGeometry; from: number },
) {
  const first = sources[0]!;
  const geometry = first.geometry;
  const capacity = sources.reduce((total, m) => total + m.count, 0);
  const matrix = new T.Matrix4(),
    sphere = new T.Sphere(),
    color = new T.Color(),
    previousMatrix = new T.Matrix4(),
    previousColor = new T.Color();
  function buffer(geometry: T.BufferGeometry) {
    const mesh = new T.InstancedMesh(geometry, first.material, capacity);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.setColorAt(0, color);
    mesh.instanceColor!.setUsage(T.DynamicDrawUsage);
    scene.add(mesh);
    let count = 0,
      matrices = false,
      colors = false;
    return {
      mesh,
      append() {
        // A changing traffic light must not dirty the transforms of the
        // entire street. Both source and destination hold Float32 values.
        mesh.getMatrixAt(count, previousMatrix);
        mesh.getColorAt(count, previousColor);
        if (!matrix.equals(previousMatrix)) {
          mesh.setMatrixAt(count, matrix);
          matrices = true;
        }
        if (!color.equals(previousColor)) {
          mesh.setColorAt(count, color);
          colors = true;
        }
        count++;
      },
      upload() {
        mesh.visible = count > 0;
        mesh.count = count;
        if (matrices) updatePrefix(mesh.instanceMatrix, count * 16);
        if (colors) updatePrefix(mesh.instanceColor!, count * 3);
        count = 0;
        matrices = colors = false;
      },
    };
  }
  let close: ReturnType<typeof buffer> | undefined,
    far: ReturnType<typeof buffer> | undefined,
    skyline: ReturnType<typeof buffer> | undefined;
  return (view?: StreetView) => {
    if (!view) {
      if (close) close.mesh.visible = false;
      if (far) far.mesh.visible = false;
      if (skyline) skyline.mesh.visible = false;
      for (const m of sources) m.visible = true;
      return;
    }
    close ??= buffer(geometry);
    if (simplified) far ??= buffer(simplified);
    if (horizon) skyline ??= buffer(horizon.geometry);
    const limit = range * view.scale;
    const near = fullRange * view.scale;
    const outer = horizon ? horizon.from * view.scale : Infinity;

    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    for (const m of sources) {
      m.visible = false;
      if (!m.boundingSphere) m.computeBoundingSphere();
      const batch = m.boundingSphere!;
      if (
        view.eye.distanceToSquared(batch.center) > (limit + batch.radius) ** 2 ||
        !view.frustum.intersectsSphere(batch)
      )
        continue;
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, matrix);
        sphere.copy(geometry.boundingSphere!).applyMatrix4(matrix);
        const d = view.eye.distanceToSquared(sphere.center);
        if (d > (limit + sphere.radius) ** 2 || !view.frustum.intersectsSphere(sphere)) continue;
        if (view.walls?.hides(view.eye, sphere)) continue;
        const dest =
          skyline && d > (outer + sphere.radius) ** 2
            ? skyline
            : far && d > (near + sphere.radius) ** 2
              ? far
              : close;
        m.getColorAt(i, color);
        dest.append();
      }
    }
    close.upload();
    far?.upload();
    skyline?.upload();
  };
}

// A later frame may expose a previously hidden suffix. Include pending
// changes even when this frame uses fewer elements.
export function updatePrefix(attribute: T.BufferAttribute, count: number) {
  const size = Math.max(count, attribute.updateRanges[0]?.count ?? 0);
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, size);
  attribute.needsUpdate = true;
}

// Static coastal batches follow the shoreline. Reject contiguous runs in
// world space without changing triangle order, normals or the wave contour.
// Keep one upload per mesh and restore its original topology for photos.
export function coastalStrips(
  geometry: T.BufferGeometry,
  outline: T.BufferAttribute | null = null,
  padding = 0.05,
) {
  const position = geometry.attributes.position!;
  const length = outline?.count ?? position.count;
  const stride = 48 * 3;
  const bounds: T.Box3[] = [];
  const sphere = new T.Sphere();
  const runs = new Uint32Array(Math.ceil(length / stride));
  let packed: T.BufferAttribute | undefined;
  function prepare() {
    const point = new T.Vector3();
    for (let i = 0; i < length; i += stride) {
      const box = new T.Box3();
      for (let j = i; j < Math.min(i + stride, length); j++) {
        box.expandByPoint(point.fromBufferAttribute(position, outline ? outline.getX(j) : j));
      }
      bounds.push(box.expandByScalar(padding));
    }
    const data = position.count >= 65535 ? new Uint32Array(length) : new Uint16Array(length);
    return new T.BufferAttribute(data, 1).setUsage(T.DynamicDrawUsage);
  }
  return (view?: StreetView) => {
    if (!view) {
      geometry.setIndex(null);
      geometry.setDrawRange(0, Infinity);
      return;
    }
    packed ??= prepare();
    let count = 0,
      changed = false;
    for (let i = 0; i < bounds.length; i++) {
      const box = bounds[i]!;
      if (!view.frustum.intersectsBox(box) || view.walls?.hides(view.eye, box.getBoundingSphere(sphere)))
        continue;
      const end = Math.min((i + 1) * stride, length);
      const start = i * stride;
      const slot = count / stride;
      if (runs[slot] !== i + 1) {
        runs[slot] = i + 1;
        if (outline) packed.array.set(outline.array.subarray(start, end), count);
        else for (let j = start; j < end; j++) packed.array[count + j - start] = j;
        changed = true;
      }
      count += end - start;
    }
    geometry.setDrawRange(0, count);
    geometry.setIndex(packed);
    if (changed) updatePrefix(packed, count);
  };
}
