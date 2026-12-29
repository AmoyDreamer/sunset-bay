import { DistrictView } from '../../apps/game/render/districtView.ts';
import { StreetView } from '../../apps/game/render/streetView.ts';
import { namedMesh, compile as inject } from '../fixtures/graphics.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { streets, trackSun } from '../../apps/game/render/world.ts';
import { buildCity } from '../../apps/game/render/buildings.ts';
import { buildCoast } from '../../apps/game/render/coast.ts';
import { buildExpansion } from '../../apps/game/render/expansion.ts';

// Geometry, scene links and shader injection are real. Only the Canvas2D
// rasterizer and WebGL driver are absent on the Node runner.
const context = new Proxy(
  {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  },
  { get: (obj, k) => Reflect.get(obj, k) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => context }) },
  writable: true,
  configurable: true,
});
const scene = new T.Scene();
scene.userData.skyPhoto = new T.Texture();
scene.userData.paving = new T.Texture();
streets(scene);
const coast = buildCoast(scene);
const city = buildCity(scene);
const expansion = buildExpansion(scene);

test('both districts share window textures and sky reflections with day and night lighting', () => {
  const core = scene.children.find((mesh) => mesh.name === 'District');
  const district = scene.children.find((obj) => obj.name.startsWith('西岸 '));
  const west = district!.children.find((mesh) => mesh instanceof T.Mesh && !mesh.material.alphaTest);
  assert(core instanceof T.Mesh && west instanceof T.Mesh);
  const first = inject(core.material);
  const second = inject(west.material);
  assert.match(first.fragmentShader, /shopWindow/);
  assert.match(second.fragmentShader, /shopWindow/);
  assert.strictEqual(first.uniforms.shopArt!.value, second.uniforms.shopArt!.value);
  assert.strictEqual(first.uniforms.skymap!.value, scene.userData.skyPhoto);
  assert.strictEqual(second.uniforms.skymap!.value, scene.userData.skyPhoto);
  for (const level of [0, 0.46, 1, 0]) {
    city.update(level);
    expansion.update(level, { x: -700, z: 20 });
    assert.equal(first.uniforms.uCityNight!.value, level);
    assert.equal(second.uniforms.uNight!.value, level);
  }
});

test('batched palm crowns retain wind animation and transparent leaf shadows until culled', () => {
  const palms = scene.children.filter(
    (mesh): mesh is T.InstancedMesh<T.BufferGeometry, T.Material> =>
      mesh instanceof T.InstancedMesh && mesh.material.alphaTest > 0,
  );
  assert(palms.length > 0);
  assert.equal(new Set(palms.map((p) => p.geometry)).size, 1);
  const model = palms[0];
  const g = model!.geometry;
  assert(g.index!.count / 3 < 1200);
  assert(g.getAttribute('normal').array.every(Number.isFinite));
  assert(g.getAttribute('uv').array.every((u: number) => u >= 0 && u <= 1));
  assert.strictEqual(inject(model!.material).uniforms.palmTime, scene.userData.surface.time);
  scene.userData.foliage(model!.boundingSphere!.center);
  assert(model!.visible && model!.castShadow);
  const { x, z } = model!.boundingSphere!.center;
  const matrix = model!.instanceMatrix;
  scene.userData.foliage({ x: x + 220, z }, 0);
  assert.ok(model!.visible && model!.geometry.index!.count < g.index!.count / 2);
  assert.equal(model!.instanceMatrix, matrix);
  scene.userData.foliage({ x, z }, 0);
  assert.equal(model!.geometry, g);
  scene.userData.foliage({ x: x + 220, z }, 2);
  assert.equal(model!.geometry, g);
  scene.userData.foliage({ x: 1500, z: 1500 });
  assert(palms.every((p) => !p.visible && !p.castShadow));
});

test('wave triangles face upward as time, rain and daylight change', () => {
  const ocean = scene.children.find(
    (m): m is T.Mesh<T.BufferGeometry, T.ShaderMaterial> =>
      m instanceof T.Mesh && !!m.material?.uniforms?.swells,
  );
  const g = ocean!.geometry;
  const uni = ocean!.material.uniforms;
  assert.strictEqual(uni.rain, scene.userData.surface.rain);
  assert.strictEqual(uni.skyReflection!.value, scene.userData.skyPhoto);
  const pos = g.getAttribute('position');
  assert(pos.array.every(Number.isFinite));
  const index = g.index!.array;
  assert(index.length / 3 < 50000);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2];
    const area =
      (pos.getZ(b!) - pos.getZ(a!)) * (pos.getX(c!) - pos.getX(a!)) -
      (pos.getX(b!) - pos.getX(a!)) * (pos.getZ(c!) - pos.getZ(a!));
    assert(area > 0);
  }
  coast.update(1 / 60, 12.5, 0.78);
  assert.equal(uni.phase!.value, 12.5);
  assert.equal(uni.nightMix!.value, 0.78);
});

test('asphalt meets sand without gaps and 288 sidewalk instances cover every block', () => {
  scene.updateMatrixWorld(true);
  const extents = (m: T.Object3D) => {
    const bounds = new T.Box3().setFromObject(m);
    return [bounds.min.x, bounds.max.x, bounds.min.z, bounds.max.z].map(Math.round);
  };
  assert.deepEqual(extents(scene.userData.road), [-1634, 14, -734, 734]);
  assert.deepEqual(extents(scene.getObjectByName('Beach')!), [14, 53, -734, 734]);
  const pavements = scene.getObjectByName('Pavement');
  assert(pavements instanceof T.InstancedMesh);
  assert.equal(pavements.count, 288);
  const transform = new T.Matrix4(),
    blocks = new Set();
  for (let i = 0; i < pavements.count; i++) {
    pavements.getMatrixAt(i, transform);
    blocks.add([transform.elements[12], transform.elements[14]].join(','));
  }
  for (let x = -1575; x < 0; x += 90) for (let z = -675; z < 720; z += 90) assert(blocks.has(x + ',' + z));
});

test('ridges and boats remain outside the expanded drivable area', () => {
  scene.updateMatrixWorld(true);
  let boats = 0,
    underwater = 0;
  const outside = (x: number, z: number) => x < -1634 || x > 45 || Math.abs(z) > 734;
  scene.traverse((m) => {
    if (m.name === 'Offshore vessel') {
      boats++;
      const box = new T.Box3().setFromObject(m);
      for (const a of [box.min, box.max]) for (const b of [box.min, box.max]) assert(outside(a.x, b.z));
    }
  });
  assert(boats >= 19);
  const p = namedMesh(scene, 'Offshore ridges').geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    assert(outside(p.getX(i), p.getZ(i)));
    if (p.getY(i) < -1) underwater++;
  }
  assert(underwater > p.count * 0.1);
});

test('planes and turbines follow game time and distant aerial views load around the camera', () => {
  const airport = { x: -1395, z: -495 };
  const shore = { x: 0, z: 45 };
  const flight = scene.getObjectByName('云港航班');
  const clock = scene.userData.surface.time;
  clock.value = 0;
  expansion.update(0, airport);
  assert(flight!.visible);
  const start = flight!.position.clone();
  assert.equal(start.x, -1485);
  assert(start.y > 30 && start.z < -200);
  expansion.update(0, shore);
  assert(!flight!.visible);
  scene.userData.aerial = { ...airport, y: 130 };
  clock.value = 9;
  expansion.update(0, shore);
  assert(flight!.visible);
  assert(flight!.position.distanceTo(start) > 100);
  scene.userData.aerial = null;
  const wind = { x: -675, z: -675 };
  expansion.update(0, wind);
  let blades: T.InstancedMesh | undefined;
  scene.traverseVisible((m) => {
    if (m.name === 'blade' && m instanceof T.InstancedMesh) blades = m;
  });
  assert(blades);
  const fixed = blades.instanceMatrix.array.slice();
  expansion.update(1, wind);
  assert.deepEqual(blades.instanceMatrix.array, fixed);
  clock.value += 0.5;
  expansion.update(1, wind);
  assert.notDeepEqual(blades.instanceMatrix.array, fixed);
});

test('a low-end street view trims real city batches and restores the full scene after a turn', () => {
  const camera = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  const hardware = new StreetView();
  const software = new StreetView(true);
  const original = scene.userData.viewer;
  scene.userData.viewer = camera.position;
  const road = { x: -3.6, z: -270 };
  camera.position.set(road.x, 2.1, road.z - 6.72);
  function draw(compact: boolean, yaw = Math.PI, view = hardware) {
    camera.rotation.set(-0.088, -yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    view.update(camera, 216);
    city.update(0, compact ? view : undefined);
    scene.userData.foliage(road, 0, compact ? view : undefined);
    coast.update(0, 0, 0, compact ? view : undefined);
    expansion.update(0, road, compact ? view : undefined);
    scene.updateMatrixWorld(true);
    let triangles = 0,
      calls = 0;
    scene.traverseVisible((mesh) => {
      if (!(mesh instanceof T.Mesh) || (mesh.frustumCulled && !view.frustum.intersectsObject(mesh))) return;
      const geometry = mesh.geometry as T.BufferGeometry;
      triangles +=
        (Math.min(geometry.drawRange.count, geometry.index?.count ?? geometry.attributes.position!.count) *
          (mesh instanceof T.InstancedMesh ? mesh.count : 1)) /
        3;
      calls++;
    });
    return { triangles, calls };
  }
  try {
    const full = draw(false);
    const districts = scene.children.filter((o): o is T.Mesh => o instanceof T.Mesh && o.name === 'District');
    const indexes = districts.map((d) => d.geometry.index!);
    const ocean = scene.children.find(
      (m): m is T.Mesh => m instanceof T.Mesh && !!m.material?.uniforms?.swells,
    )!;
    const waves = ocean.geometry.index!;
    const peaks = namedMesh(scene, 'Offshore ridges').geometry;
    const compact = draw(true);
    const reduced = districts.filter((d, i) => d.geometry.index !== indexes[i]);
    assert.ok(
      reduced.some((d) => d.visible),
      'distant visible blocks should use the same attributes with fewer faces',
    );
    for (const mesh of districts) {
      const { center } = mesh.geometry.boundingSphere!;
      const index = indexes[districts.indexOf(mesh)]!;
      if (center.distanceTo(camera.position) < 90) assert.equal(mesh.geometry.index, index);
      assert.ok(mesh.geometry.index!.count <= index.count);
    }
    assert.ok(ocean.geometry.index!.count < waves.count / 4);
    for (const g of [ocean.geometry, peaks]) {
      assert.ok(g.index!.array.every((i) => i < g.attributes.position!.count));
      assert.equal(g.index!.count % 3, 0);
    }
    camera.position.x = 41;
    draw(true);
    assert.equal(ocean.geometry.index, waves);
    camera.position.x = road.x;
    assert.ok(compact.triangles < full.triangles * 0.16, JSON.stringify({ full, compact }));
    assert.ok(compact.calls < full.calls * 0.35, JSON.stringify({ full, compact }));
    assert.ok(draw(true, 0).triangles > 10000);
    const occluded = draw(true, Math.PI, software);
    assert.ok(occluded.triangles < compact.triangles, 'The chapter start has hidden street instances');
    const nearby = districts.filter(
      (m) =>
        m.visible &&
        software.frustum.intersectsSphere(m.geometry.boundingSphere!) &&
        m.geometry.boundingSphere!.center.distanceTo(camera.position) < 90,
    );
    assert.ok(nearby.length > 0);
    for (const m of nearby) {
      const geometry = m.geometry;
      const fullIndex = indexes[districts.indexOf(m)]!;
      assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < fullIndex.count);
      assert.equal(geometry.drawRange.count % 3, 0);
      // Keep original triangles in painter order. Never substitute a distant model.
      const filtered = geometry.index!.array;
      let j = 0;
      for (let i = 0; i < geometry.drawRange.count; i += 3) {
        while (
          j < fullIndex.count &&
          (fullIndex.array[j] !== filtered[i] ||
            fullIndex.array[j + 1] !== filtered[i + 1] ||
            fullIndex.array[j + 2] !== filtered[i + 2])
        )
          j += 3;
        assert.ok(j < fullIndex.count);
        j += 3;
      }
    }
    assert.ok(draw(true, 0, software).triangles > 10000);
    assert.deepEqual(draw(true, Math.PI, software), occluded);
    assert.deepEqual(draw(true), compact);
    assert.deepEqual(draw(false), full);
    assert.equal(peaks.index, null);
    assert.equal(ocean.geometry.index, waves);
    districts.forEach((m, i) => assert.equal(m.geometry.index, indexes[i]));
  } finally {
    scene.userData.viewer = original;
  }
});

test('west-side instances behind a wall return with their own transform, tint and atlas coordinates', () => {
  const camera = new T.PerspectiveCamera(70, 1.6, 0.075, 1800);
  camera.position.set(-990, 2, -360);
  camera.updateMatrixWorld();
  const view = new StreetView(true);
  const wall = new DistrictView();
  wall.add(-1002, -370, -978, -370, 0, 12);
  function visible(covered: boolean) {
    view.update(camera, 216);
    if (covered) wall.prepare(view);
    expansion.update(0, camera.position, view);
    const result: number[][] = [];
    scene.traverseVisible((m) => {
      if (!(m instanceof T.InstancedMesh) || !m.parent?.name.startsWith('西岸 ')) return;
      const { finishKind, tileRect } = m.geometry.attributes;
      for (let i = 0; i < m.count; i++) {
        const row: number[] = [];
        for (const attr of [m.instanceMatrix, m.instanceColor, finishKind, tileRect])
          row.push(...attr.array.subarray(i * attr.itemSize, (i + 1) * attr.itemSize));
        result.push(row);
      }
    });
    return result;
  }
  try {
    const open = visible(false);
    const clipped = visible(true);
    assert.ok(clipped.length > 0 && clipped.length < open.length);
    assert.deepEqual(visible(false), open);
  } finally {
    expansion.update(0, camera.position);
  }
});

test('software asphalt reuses a mipmapped sampler across materials and restores full filtering for photos', () => {
  const asphalt = scene.userData.paving as T.Texture;
  const road = scene.userData.road.material as T.MeshPhongMaterial;
  assert.equal(asphalt.anisotropy, 12);
  assert.equal(road.map, asphalt);
  const core = scene.getObjectByName('District');
  assert.ok(core instanceof T.Mesh);
  const detail = inject(core.material).uniforms.concreteDetail!;
  assert.equal(detail.value, asphalt);
  scene.userData.roadFilter(true);
  const compact = road.map!;
  assert.notEqual(compact, asphalt);
  assert.equal(detail.value, compact);
  assert.equal(compact.source, asphalt.source);
  assert.equal(compact.minFilter, T.LinearMipmapLinearFilter);
  assert.equal(compact.anisotropy, 1);
  assert.equal(road.bumpMap, compact);
  assert.deepEqual(compact.repeat, asphalt.repeat);
  assert.equal(asphalt.anisotropy, 12);
  scene.userData.roadFilter(false);
  assert.equal(road.map, asphalt);
  assert.equal(road.bumpMap, asphalt);
  assert.equal(detail.value, asphalt);
  scene.userData.roadFilter(true);
  assert.equal(road.map, compact);
  scene.userData.roadFilter(false);
});

test('west-side batches trim offscreen instances without swapping colors or atlas tiles on turns', () => {
  const camera = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  const road = { x: -720, z: 0 };
  camera.position.set(road.x, 2.1, road.z);
  const view = new StreetView();
  const matrix = new T.Matrix4();
  const center = new T.Vector3();
  const color = new T.Color();

  function draw(yaw: number, compact: boolean) {
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    view.update(camera, 216);
    expansion.update(0, road, compact ? view : undefined);
    scene.updateMatrixWorld(true);
    const visible: string[] = [];
    let submitted = 0;
    scene.traverseVisible((mesh) => {
      if (!(mesh instanceof T.InstancedMesh) || !mesh.geometry.hasAttribute('tileRect')) return;
      if (mesh.frustumCulled && !view.frustum.intersectsObject(mesh)) return;
      const tiles = mesh.geometry.getAttribute('tileRect');
      const finish = mesh.geometry.getAttribute('finishKind');
      submitted += mesh.count;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        matrix.premultiply(mesh.matrixWorld);
        // Centers inside the view must survive regardless of the conservative
        // bound used to keep objects straddling a frustum edge.
        if (!view.frustum.containsPoint(center.setFromMatrixPosition(matrix))) continue;
        mesh.getColorAt(i, color);
        visible.push(
          [
            ...matrix.elements,
            ...color.toArray(),
            tiles.getX(i),
            tiles.getY(i),
            tiles.getZ(i),
            tiles.getW(i),
            finish.getX(i),
          ].join(','),
        );
      }
    });
    return { submitted, visible: visible.sort() };
  }

  const front = draw(0, false);
  const rear = draw(Math.PI, false);
  for (const [yaw, full] of [
    [0, front],
    [Math.PI, rear],
    [0, front],
  ] as const) {
    const compact = draw(yaw, true);
    assert.ok(full.visible.length > 100);
    assert.ok(
      compact.submitted < full.submitted * 0.8,
      `${compact.submitted} of ${full.submitted} submitted`,
    );
    assert.deepEqual(compact.visible, full.visible);
  }
  assert.deepEqual(draw(0, false), front);
  assert.deepEqual(draw(Math.PI, false), rear);
});

test('very distant palms keep every frond and its live wind without tessellating the fold', () => {
  const eye = { x: -3.6, z: -276.72 };
  const camera = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  camera.position.set(eye.x, 2.1, eye.z);
  camera.rotation.set(-0.088, Math.PI, 0, 'YXZ');
  camera.updateMatrixWorld();
  const view = new StreetView().update(camera, 216);
  function palms() {
    return scene.children.filter(
      (m): m is T.InstancedMesh<T.BufferGeometry, T.MeshLambertMaterial> =>
        m instanceof T.InstancedMesh && m.visible && m.material.alphaTest > 0,
    );
  }
  try {
    scene.userData.foliage(eye, 0, view);
    const batches = palms();
    assert.equal(batches.length, 3);
    const [distant, , near] = batches.sort((a, b) => a.geometry.index!.count - b.geometry.index!.count);
    assert.ok(distant!.count > 20 && distant!.geometry.index!.count <= 80 * 3);
    assert.equal(distant!.material, near!.material);
    assert.equal(inject(distant!.material).uniforms.palmTime!, scene.userData.surface.time);
    const g = distant!.geometry;
    const uv = g.getAttribute('uv');
    assert.equal(
      Array.from({ length: uv.count }, (_, i) => uv.getX(i) === 1 && uv.getY(i) === 1).filter(Boolean).length,
      20,
    );
    assert.ok(g.index!.array.every((i) => i < uv.count));
    assert.ok(g.getAttribute('normal').array.every(Number.isFinite));
    const matrix = new T.Matrix4();
    for (let i = 0; i < distant!.count; i++) {
      distant!.getMatrixAt(i, matrix);
      assert.ok(camera.position.distanceTo(new T.Vector3().setFromMatrixPosition(matrix)) > 80);
    }
    scene.userData.foliage(eye, 2);
    assert.ok(palms().every((m) => m.geometry === near!.geometry));
    scene.userData.foliage(eye, 0, view);
    assert.ok(palms().includes(distant!));
  } finally {
    scene.userData.foliage(eye, 2);
  }
});

test('the compact ocean skips water under land while preserving open water on all four sides', () => {
  const ocean = scene.children.find(
    (m): m is T.Mesh<T.BufferGeometry, T.ShaderMaterial> =>
      m instanceof T.Mesh && !!m.material?.uniforms?.swells,
  )!;
  const g = ocean.geometry,
    full = g.index!;
  const camera = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  const view = new StreetView();
  function covers(x: number, z: number) {
    const p = g.getAttribute('position');
    const indices = g.index!.array;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!,
        b = indices[i + 1]!,
        c = indices[i + 2]!;
      const inside = (j: number, k: number) =>
        (p.getZ(k) - p.getZ(j)) * (x - p.getX(j)) >= (p.getX(k) - p.getX(j)) * (z - p.getZ(j));
      if (inside(a, b) && inside(b, c) && inside(c, a)) return true;
    }
    return false;
  }
  function draw(x: number, y: number, z: number) {
    camera.position.set(x, y, z);
    camera.updateMatrixWorld();
    coast.update(0, 0, 0, view.update(camera, 260));
  }
  try {
    draw(-3, 2, -270);
    for (const x of [-1630, -720, 0, 41])
      for (const z of [-730, 0, 730]) assert.ok(!covers(x, z), 'Covered land ' + x + ' ' + z);
    for (const x of [-1650, -120, 0, 44, 46, 280])
      for (const z of [-780, -741, -721, 21, 720, 741, 780]) {
        if (x >= -1634 && x < 44 && Math.abs(z) <= 734) continue;
        assert.ok(covers(x, z), 'Missing ocean at ' + x + ' ' + z);
      }
    const inland = g.index;
    draw(-20, 2, 739);
    assert.ok(covers(0, 0));
    draw(0, -1, 0);
    assert.ok(covers(0, 0));
    draw(-3, 2, -270);
    assert.equal(g.index, inland);
  } finally {
    coast.update(0, 0, 0);
  }
  assert.equal(g.index, full);
});

test('road specular highlights share the albedo sample', () => {
  const road = inject(scene.userData.road.material);
  assert.match(road.fragmentShader, /sampledDiffuseColor\.r/);
  assert.doesNotMatch(road.fragmentShader, /texture2D\(map,\s*vMapUv\)/);
});

test('the distant wheel keeps all twenty moving cabins and restores their frames up close', () => {
  const stand = scene.children.find(
    (m) => m.position.x === 57 && m.position.z === -40 && m instanceof T.Group,
  )!;
  const cars = stand.children.filter((m): m is T.InstancedMesh => m instanceof T.InstancedMesh);
  assert.equal(cars.length, 3);
  const cabin = cars[0]!;
  const cam = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  const view = new StreetView();
  const full = cabin.geometry.getAttribute('position').count;
  function at(z: number, t: number) {
    cam.position.set(57, 2, z);
    cam.updateMatrixWorld();
    coast.update(0, t, 0, view.update(cam, 216));
    return Math.min(full, cabin.geometry.index?.count ?? Infinity, cabin.geometry.drawRange.count);
  }
  try {
    const far = at(220, 1);
    assert.ok(far >= 36 && far < full / 2);
    const matrices = cabin.instanceMatrix.array.slice();
    assert.equal(at(220, 2), far);
    assert.notDeepEqual(cabin.instanceMatrix.array, matrices);
    assert.ok(cars.every((c) => c.count === 20));
    assert.equal(at(-20, 3), full);
    assert.equal(at(220, 4), far);
  } finally {
    coast.update(0, 0, 0);
  }
  assert.equal(cabin.geometry.index, null);
  assert.equal(cabin.geometry.drawRange.count, Infinity);
});

test('software coast proxies share lit paint, keep silhouettes and restore the original mesh', () => {
  const stand = scene.children.find(
    (m) => m.position.x === 57 && m.position.z === -40 && m instanceof T.Group,
  )!;
  const steel: T.Mesh[] = [];
  stand.traverse((m) => {
    if (m instanceof T.Mesh && !(m instanceof T.InstancedMesh) && m.material.isMeshLambertMaterial)
      steel.push(m);
  });
  assert.equal(steel.length, 2);
  const paint = steel[0]!.material;
  const huts = scene.children.filter(
    (m): m is T.Mesh => m instanceof T.Mesh && m.material === paint && m.castShadow,
  );
  const cam = new T.PerspectiveCamera(55, 880 / 540, 0.075, 1800);
  const view = new StreetView(true);
  function draw(z: number, active?: StreetView) {
    cam.position.set(57, 2, z);
    cam.updateMatrixWorld();
    coast.update(0, 2, 0.6, active?.update(cam, 260));
  }
  try {
    draw(220, view);
    const flat = steel[0]!.material as T.MeshLambertMaterial;
    assert.notEqual(flat, paint);
    assert.ok(flat.isMeshLambertMaterial && flat.vertexColors && flat.fog && flat.side === T.DoubleSide);
    assert.ok(huts.some((m) => m.visible && m.material === flat && m.geometry.drawRange.count > 0));
    const indices = steel.map((m) => m.geometry.index!);
    for (const [i, mesh] of steel.entries()) {
      const index = indices[i]!;
      const full = mesh.geometry.getAttribute('position').count;
      assert.equal(mesh.material, flat);
      assert.ok(index.count >= 300 && index.count < full * 0.7);
      assert.equal(index.count % 3, 0);
      assert.ok(index.array.every((n) => n < full));
    }
    draw(-15, view);
    assert.ok(steel.every((m) => m.material === paint && !m.geometry.index));
    draw(220, view);
    assert.ok(steel.every((m, i) => m.geometry.index === indices[i]));
    draw(220, new StreetView());
    assert.ok(steel.every((m) => m.material === paint && !m.geometry.index));
  } finally {
    draw(220);
  }
  assert.ok([...steel, ...huts].every((m) => m.material === paint && !m.geometry.index));
});

test('static shadow edges stay on the same texels when the chase camera crosses cells', () => {
  const light = new T.DirectionalLight();
  const follow = trackSun(light);
  const position = new T.Vector3(8, 1, -9);
  let previous: T.Vector3 | undefined;
  for (const [x, z] of [
    [0, 0],
    [0, 3],
    [3, 3],
    [-360, 45],
    [720, -645],
    [0, 0],
  ] as const) {
    follow(x, z);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    light.shadow.updateMatrices(light);
    const uv = position.clone().applyMatrix4(light.shadow.matrix);
    if (previous)
      for (const axis of ['x', 'y'] as const) {
        const delta: number = (uv[axis] - previous[axis]) * light.shadow.mapSize[axis];
        assert.ok(Math.abs(delta - Math.round(delta)) < 1e-7, 'sub-texel jump ' + delta);
      }
    assert.ok(light.target.position.distanceTo(new T.Vector3(x, 0, z)) < 0.05);
    assert.ok(
      light.position
        .clone()
        .sub(light.target.position)
        .distanceTo(new T.Vector3(36, 33, -117)) < 1e-8,
    );
    previous = uv;
  }
});

test('the street shader binds two real lamps only in its wet reflection branch', () => {
  const shader = inject(scene.userData.road.material);
  const values = shader.uniforms.tailLamps!.value;
  assert.equal(values.length, 2);
  assert.ok(values.every((lamp: T.Vector4) => lamp.isVector4 && lamp.w === 0));
  assert.strictEqual(values, scene.userData.surface.tailLamps.value);
  assert.match(shader.fragmentShader, /if\(reflectionStrength>\.5\)[^]*lampGlint\(tailLamps\[0\]/);
});
