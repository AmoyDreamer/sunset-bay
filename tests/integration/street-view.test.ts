import { DistrictView } from '../../apps/game/render/districtView.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { StreetView, streetInstances, coastalStrips } from '../../apps/game/render/streetView.ts';

test('street compaction keeps edge intersections, live signal colors and immutable source slots', () => {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 1000);
  const view = new StreetView();
  const source = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), 5);
  const points = [
    [0, 0, 20],
    [10.6, 0, -10],
    [0, 0, -18],
    [36, 0, -10],
    [0, 0, -850],
  ] as const;
  for (const [i, p] of points.entries()) {
    source.setMatrixAt(i, new T.Matrix4().makeTranslation(p[0], p[1], p[2]));
    source.setColorAt(i, new T.Color(i, 0, 0));
  }
  const original = source.instanceMatrix.array.slice();
  const update = streetInstances(scene, [source], 250, new T.BoxGeometry(0.99, 1, 1), 32);
  function visible(yaw: number, height = 600) {
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    view.update(camera, height);
    update(view);
    const result: [number, boolean][] = [];
    for (const m of scene.children) {
      if (!(m instanceof T.InstancedMesh) || !m.visible) continue;
      for (let i = 0; i < m.count; i++) {
        const color = new T.Color();
        m.getColorAt(i, color);
        result.push([color.r, m.geometry === source.geometry]);
      }
    }
    return result;
  }
  assert.deepEqual(visible(0), [
    [1, true],
    [2, true],
  ]);
  const close = scene.children[0] as T.InstancedMesh;
  const versions = () => [close.instanceMatrix.version, close.instanceColor!.version];
  const matrixVersion = close.instanceMatrix.version;
  const colorVersion = close.instanceColor!.version;
  visible(0);
  assert.deepEqual(versions(), [matrixVersion, colorVersion], 'stable slots must not upload again');
  source.setColorAt(1, new T.Color(8, 0, 0));
  assert.deepEqual(visible(0), [
    [8, true],
    [2, true],
  ]);
  assert.deepEqual(versions(), [matrixVersion, colorVersion + 1], 'a signal updates color only');
  source.setColorAt(1, new T.Color(1, 0, 0));
  assert.deepEqual(visible(Math.PI), [[0, true]]);
  assert.ok(close.instanceMatrix.version > matrixVersion);
  assert.equal(close.instanceMatrix.updateRanges[0]?.count, 32, 'a pending two-slot write survives a turn');
  source.setColorAt(2, new T.Color(9, 0, 0));
  assert.deepEqual(visible(0), [
    [1, true],
    [9, true],
  ]);
  camera.position.z = 35;
  assert.deepEqual(visible(0), [
    [0, true],
    [1, false],
    [9, false],
    [3, false],
  ]);
  assert.deepEqual(visible(0, 1200), [
    [0, true],
    [1, true],
    [9, true],
    [3, true],
  ]);
  update();
  assert.ok(source.visible && scene.children.every((m) => !m.visible));
  assert.deepEqual(source.instanceMatrix.array, original);
  assert.equal(source.count, 5);
});

test('shoreline strips preserve partial spans and restore full geometry when the camera turns', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100);
  const view = new StreetView();
  const mesh = new T.BufferGeometry();
  const p: number[] = [];
  for (const z of [-12, 12]) for (let i = 0; i < 48; i++) p.push(-1, 0, z, 1, 0, z, 0, 1, z);
  // A partial last strip crosses the frustum edge. No individual corner
  // needs to be on screen for this triangle to matter.
  p.push(-40, 0, -10, 40, 0, -10, 0, 40, -10);
  mesh.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  const indices = Array.from({ length: p.length / 3 }, (_, i) => i);
  // The far outline references a subset of the original
  // vertices. Exclude the first group and retain the partial final group.
  const outline = new T.Uint16BufferAttribute(indices.slice(144), 1);
  for (const source of [null, new T.Uint32BufferAttribute(indices, 1), outline]) {
    const sequence = source === outline ? indices.slice(144) : indices;
    const visible =
      source === outline ? indices.slice(288) : [...indices.slice(0, 144), ...indices.slice(288)];
    const update = coastalStrips(mesh, source);
    function draw(yaw: number) {
      camera.rotation.y = yaw;
      camera.updateMatrixWorld();
      update(view.update(camera, 300));
      return Array.from(mesh.index!.array.slice(0, mesh.drawRange.count));
    }
    assert.deepEqual(draw(0), visible);
    const index = mesh.index!;
    const version = index.version;
    draw(0);
    assert.equal(index.version, version);
    assert.deepEqual(draw(Math.PI), indices.slice(144, 288));
    assert.equal(mesh.index, index);
    assert.deepEqual(draw(0), visible);
    if (source) assert.deepEqual(Array.from(source.array), sequence);
    update();
    assert.equal(mesh.index, null);
    assert.equal(mesh.drawRange.count, Infinity);
  }
});

test('district clipping requires a common occluder and respects the actual triangle winding', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 100);
  const view = new StreetView();
  const city = new DistrictView();
  city.add(-12, -10, -1, -10, -5, 10);
  city.add(1, -10, 12, -10, -5, 10);
  const mesh = new T.BufferGeometry();
  const triangles = [
    [-7, 0, -20, -4, 0, -20, -6, 2, -20], // behind the left wall
    [-5, 0, -20, 5, 0, -20, 6, 2, -20], // two walls with a gap
    [2, 0, -20, 5, 0, -20, 4, 2, -20], // touches the silhouette
    [1, 0, -6, 4, 0, -6, 2, 2, -6], // in front
    [1, 0, -6, 2, 2, -6, 4, 0, -6], // reversed winding
    [25, 0, -20, 29, 0, -20, 26, 2, -20], // beyond the right plane
    [7, 0, -20, 9, 0, -20, 8, 1, -20], // behind the right wall
    [-1, 0, 10, 0, 2, 10, 1, 0, 10], // visible on turning around
  ];
  mesh.setAttribute('position', new T.Float32BufferAttribute(triangles.flat(), 3));
  const indices = triangles.flatMap((_, i) => [3 * i, 3 * i + 1, 3 * i + 2]);
  const source = new T.Uint16BufferAttribute(indices, 1);
  const target = source.clone();
  function draw(yaw: number) {
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    city.prepare(view.update(camera, 300));
    const count = city.filter(view, mesh, source, target);
    return Array.from(target.array.slice(0, count));
  }
  assert.deepEqual(draw(0), indices.slice(3, 12));
  const version = target.version;
  draw(0);
  assert.equal(target.version, version);
  assert.deepEqual(draw(Math.PI), indices.slice(21));
  camera.position.z = -15;
  assert.deepEqual(draw(0), indices.slice(0, 9));
  assert.deepEqual(Array.from(source.array), indices);
});

test('continuous storefronts hide ground-level and high details, even across floor seams', () => {
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 160);
  camera.position.y = 2;
  camera.updateMatrixWorld();
  const view = new StreetView().update(camera, 300);
  function visible(floor: number) {
    const city = new DistrictView();
    city.add(-10, -10, 10, -10, 0, 4.4);
    city.add(-10, -10, 10, -10, floor, 12);
    city.prepare(view);
    const p = new T.BufferGeometry();
    p.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [-1, 1, -20, 1, 1, -20, 1, 3, -20, -1, 5, -20, 1, 5, -20, 1, 9, -20, -1, 1, -6, 1, 1, -6, 1, 4, -6],
        3,
      ),
    );
    const source = new T.Uint16BufferAttribute([0, 1, 2, 3, 4, 5, 6, 7, 8], 1);
    const output = source.clone();
    const count = city.filter(view, p, source, output);
    return Array.from(output.array.slice(0, count));
  }
  assert.deepEqual(visible(4.38), [6, 7, 8]);
  assert.deepEqual(visible(4.42), [3, 4, 5, 6, 7, 8]);
});

test('software street batches skip only instances fully covered by a single solid wall', () => {
  const buildings = new DistrictView();
  buildings.add(-12, -10, -1, -10, -5, 10);
  buildings.add(1, -10, 12, -10, -5, 10);
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 120);
  camera.updateMatrixWorld();
  const points = [
    [-7, 0, -20], // covered
    [0, 0, -20], // open gap
    [5, 0, -8], // before the wall
    [3, 0, -20], // edge of a wind-swept crown
    [7, 9, -20], // above the roof line
    [7, 0, -20], // covered by the other wall
    [5, 0, -11], // straddles the wall plane
  ] as const;
  const source = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshBasicMaterial(), points.length);
  for (const [i, [x, y, z]] of points.entries()) {
    source.setMatrixAt(i, new T.Matrix4().makeTranslation(x, y, z));
    source.setColorAt(i, new T.Color(i, 0, 0));
  }
  const scene = new T.Scene();
  const update = streetInstances(scene, [source], 100);
  const view = new StreetView(true);
  function draw(v: StreetView, prepare = true) {
    v.update(camera, 300);
    if (prepare) buildings.prepare(v);
    update(v);
    const mesh = scene.children[0] as T.InstancedMesh;
    return Array.from({ length: mesh.count }, (_, i) => mesh.instanceColor!.getX(i));
  }
  const all = points.map((_, i) => i);
  assert.deepEqual(draw(view), [1, 2, 3, 4, 6]);
  assert.deepEqual(draw(new StreetView()), all);
  assert.deepEqual(draw(view, false), all, 'a reused camera must not retain stale occlusion');
  source.setColorAt(0, new T.Color(12, 0, 0));
  camera.position.x = 9;
  camera.updateMatrixWorld();
  assert.ok(draw(view).includes(12), 'a newly visible signal uses its latest color');
  update();
  assert.ok(source.visible);
});

test('only an entirely hidden coastal run can be omitted, including at a camera change', () => {
  const walls = new DistrictView();
  walls.add(-12, -10, -1, -10, -5, 10);
  const camera = new T.PerspectiveCamera(90, 1, 0.1, 120);
  camera.updateMatrixWorld();
  const geometry = new T.BufferGeometry();
  const p: number[] = [];
  for (let i = 0; i < 48; i++) p.push(-7, 0, -20, -6, 0, -20, -7, 1, -20);
  p.push(-7, 0, -20, 0, 0, -20, -7, 1, -20);
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  const update = coastalStrips(geometry);
  const view = new StreetView(true).update(camera, 300);
  walls.prepare(view);
  update(view);
  assert.equal(geometry.drawRange.count, 3);
  assert.deepEqual(Array.from(geometry.index!.array.slice(0, 3)), [144, 145, 146]);
  update(view.update(camera, 300));
  assert.equal(geometry.drawRange.count, p.length / 3);
  update();
  assert.equal(geometry.index, null);
});
