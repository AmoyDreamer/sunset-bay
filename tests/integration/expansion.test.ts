import type { Game } from '../../apps/game/state.ts';
import type { Point } from '../../modules/simulation/sim.ts';
import { gameFixture } from '../fixtures/game.ts';
import { compile } from '../fixtures/graphics.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildExpansion, parcel } from '../../apps/game/render/expansion.ts';
import { level, signal, streetLife } from '../../apps/game/gameplay/life.ts';
import { mapDraw, mapTarget } from '../../apps/game/ui/map.ts';
import { venues } from '../../apps/game/gameplay/interiors.ts';
import { makeSocial } from '../../apps/game/gameplay/social.ts';
import { streets } from '../../apps/game/render/world.ts';
import {
  angle,
  cars,
  cityBounds,
  district,
  destinations,
  dist,
  drive,
  fresh,
  grid,
  landmarks,
  projectRoad,
  resolve,
  route,
  startRun,
  vehicle,
  wrap,
} from '../../modules/simulation/sim.ts';

const noop = () => {};
const paint = new Proxy(
  {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 90 }),
  },
  { get: (obj, k) => Reflect.get(obj, k) || noop },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => paint }) },
  writable: true,
  configurable: true,
});
const scene = new T.Scene(),
  expansion = buildExpansion(scene);
const near = grid([...streets(new T.Scene()), ...expansion.colliders]);
const { west, east, north, south } = cityBounds;
const dt = 1 / 60;
test('drive from the hotel to the lights through ordinary traffic without travel', () => {
  const life = streetLife(new T.Scene()),
    keys = new Set<string>();
  const driver = vehicle(-5, 35, 0);
  const port = landmarks[0]!.approach;
  // Skip the departure and perpendicular projection. Steer through every junction.
  const path = route(driver, port).slice(2);
  let speed = 0,
    impacts = 0;
  for (let step = 0; step < 12000; step++) {
    let target = path[0]!;
    if (path.length > 1 && dist(driver, target) < 9) {
      path.shift();
      target = path[0]!;
    }
    const remain = dist(driver, target);
    if (path.length === 1 && remain < 2 && Math.abs(driver.speed) < 0.3) break;
    const heading = wrap(angle(driver, target) - driver.yaw);
    const desired =
      path.length === 1
        ? Math.min(12, Math.max(0, remain - 0.8))
        : Math.min(14, Math.max(6, (remain - 4) * 0.45));
    const error = desired - driver.speed;
    drive(driver, keys, dt, cars[0]!, 0.68, {
      steer: heading * 1.8,
      gas: Math.max(0, error * 0.55),
      brake: Math.max(0, -error * 0.45),
    });
    resolve(driver, near(driver.x, driver.z, 4));
    life.update(dt, step * dt, driver, true, false, near, () => impacts++);
    speed = Math.max(speed, driver.speed);
  }
  assert.ok(dist(driver, port) < 2 && Math.abs(driver.speed) < 0.3);
  assert.ok(speed > 10);
  assert.equal(impacts, 0);
}, 30000);

test('a driver can get out on either side and reach the front of the dock booth', () => {
  const { x, z } = landmarks[0]!.approach;
  const booth = expansion.colliders.find((o) => o.z === z && o.x < x && o.x > x - 16);
  assert.ok(booth && booth.d >= 6 && booth.h! >= 4.93);
  for (const dx of [-1.73, 1.73, -10, -12]) {
    const p = vehicle(x + dx, z);
    resolve(p, near(p.x, p.z), true);
    assert.equal(p.x, x + dx);
    assert.equal(p.z, z);
  }
  const inside = vehicle(booth.x + booth.w / 2 - 0.1, z);
  resolve(inside, near(inside.x, inside.z), true);
  assert.ok(inside.x > booth.x + booth.w / 2);
});
const sections = [
  '北岬货港',
  '灯塔海岸',
  '西桥广场',
  '长风公园',
  '松岭花园',
  '白帆南湾',
  '云港机场',
  '滨河新城',
  '赤岩峡谷',
  '海角工业区',
  '南湾度假区',
];

test('the 48 original and 240 new blocks leave clear driving and walking space on both sides', () => {
  const cells = new Map(expansion.blocks.map(({ x, z, kind }) => [x + ',' + z, kind]));
  assert.equal(expansion.blocks.length, 240);
  assert.equal(cells.size, 240);
  const old = expansion.blocks.filter((p) => p.x > -1080 && Math.abs(p.z) < 540);
  assert.equal(old.length, 96);
  const names = new Set(expansion.blocks.map(district));
  assert.deepEqual(names, new Set(sections));
  let core = 0;
  for (let x = west + 45; x < east; x += 90)
    for (let z = north + 45; z < south; z += 90) {
      if (x > -540 && Math.abs(z) < 360) {
        assert.equal(parcel(x, z), 'core');
        assert(!cells.has(x + ',' + z));
        core++;
      } else assert.equal(cells.get(x + ',' + z), parcel(x, z));
    }
  assert.equal(core, 48);
  const clearance = (n: number, span: number) => Math.abs(n - Math.round(n / 90) * 90) - span / 2;
  for (const { x, z, w, d, h } of expansion.colliders) {
    assert(w > 0 && d > 0 && h! > 0);
    assert(clearance(x, w) > 12.5 && clearance(z, d) > 12.5, JSON.stringify({ x, z, w, d }));
  }
  for (const [x, z, kind] of [
    [-1035, -495, 'crane'],
    [-765, -135, 'stadium'],
    [-45, -495, 'lighthouse'],
    [-45, 495, 'pool'],
    [-1395, -495, 'terminal'],
    [-1305, -45, 'twins'],
    [-1395, 495, 'arch'],
    [-675, -675, 'wind'],
    [-405, 675, 'hotel'],
  ] as const)
    assert.equal(parcel(x, z), kind);
});

test('matrices, atlases and lighting materials stay valid as distant geometry is culled', () => {
  let total = 0,
    whiteTiles = 0,
    materials = new Set<T.MeshLambertMaterial>();
  scene.traverse((m) => {
    if (!(m instanceof T.InstancedMesh)) return;
    materials.add(m.material);
    assert(Number.isFinite(m.boundingSphere!.radius));
    const attr = m.geometry.attributes;
    for (const data of [m.instanceMatrix, m.instanceColor, attr.finishKind, attr.tileRect]) {
      assert.equal(data.count, m.count);
      assert(data.array.every(Number.isFinite));
    }
    for (let i = 0; i < m.count; i++) {
      const uv = attr.tileRect;
      assert(
        uv.getX(i) >= 0 && uv.getY(i) >= 0 && uv.getX(i) + uv.getZ(i) <= 1 && uv.getY(i) + uv.getW(i) <= 1,
      );
      // A local sign must not stretch the solid swatch used across the city.
      if (uv.getX(i) < 0.25 && uv.getY(i) >= 0.75) {
        assert.equal(uv.getW(i), uv.getZ(i), 'keep the white tile square');
        whiteTiles++;
      }
    }
    total += m.count;
  });
  assert.ok(whiteTiles > 0);
  // Keep a single building atlas for all lots. Foliage alone has a cutout
  // material, since its depth and shadow passes must respect the leaf mask.
  assert.equal(materials.size, 2);
  const masonry = [...materials].filter((mat) => mat.alphaTest === 0);
  const foliage = [...materials].filter((mat) => mat.alphaTest > 0);
  assert.equal(masonry.length, 1);
  assert.equal(foliage.length, 1);
  assert.equal(foliage[0]!.side, T.DoubleSide);
  assert(foliage[0]!.map instanceof T.CanvasTexture && foliage[0]!.map.image.width >= 256);
  const shader = compile(masonry[0]!);
  assert.match(shader.vertexShader, /tileRect.xy/);
  assert.match(shader.fragmentShader, /uNight/);
  assert.match(shader.fragmentShader, /shopWindow/);
  assert(shader.uniforms.shopArt!.value.isCanvasTexture);
  assert.equal(shader.uniforms.shopArt!.value, scene.userData.shopAtlas);
  const countAt = (p: Point, mix: number) => {
    expansion.update(mix, p);
    assert.equal(shader.uniforms.uNight!.value, mix);
    let visible = 0;
    scene.traverseVisible((m) => {
      if (m instanceof T.InstancedMesh) visible += m.count;
    });
    return visible;
  };
  const center = countAt(vehicle(-720, 20), 1);
  const shore = countAt(vehicle(), 0);
  assert(center > shore * 2 && center < total && shore > 0);
});

test('recessed doors at three new venues keep handles and glass visible', () => {
  scene.updateMatrixWorld(true);
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(-1, 0, 0), 0, 4);
  for (const v of venues.slice(6)) {
    expansion.update(0, v);
    for (const side of [-0.8, 0, 0.8]) {
      ray.ray.origin.set(v.x + 1.45, 1.7, v.z + side);
      const hit = ray.intersectObjects(scene.children, true)[0];
      assert(hit!.distance > 1.85 && hit!.distance < 2.15, v.name);
    }
    ray.ray.origin.set(v.x + 1.45, 1.7, v.z + 2.8);
    assert(ray.intersectObjects(scene.children, true)[0]!.distance < 1.51);
  }
});

test('driving past the old west, north and south edges meets no invisible walls or height jumps', () => {
  const keys = new Set(['KeyW']);
  for (const [x, z, yaw] of [
    [-495, -3.5, -Math.PI / 2],
    [-176.5, -315, 0],
    [-183.5, 315, Math.PI],
  ] as const) {
    const p = vehicle(x, z, yaw);
    for (let i = 0; i < 300; i++) {
      drive(p, keys, dt, cars[0]!);
      assert.equal(resolve(p, near(p.x, p.z, 4)), 0);
      assert.equal(level(p.x, p.z), 0);
    }
    assert(dist(p, { x, z }) > 100);
  }
  assert.equal(level(west - 11, 42), 0.12);
  assert.equal(level(-40, south + 11), 0.12);
  assert.equal(level(-40, north - 11), 0.12);
});

test('routes to landmarks and nine venues turn only at intersections in the expanded network', () => {
  const destinations = [
    ...landmarks.map((m) => m.approach),
    ...venues,
    { x: west, z: north },
    { x: west, z: south },
  ];
  for (const start of destinations)
    for (const end of destinations) {
      const path = route(start, end);
      assert(dist(path[0]!, start) < 0.01 && dist(path.at(-1)!, end) < 0.01);
      for (const q of path.slice(1, -1)) {
        assert(q.x >= west && q.x <= east && q.z >= north && q.z <= south);
        assert(dist(projectRoad(q), q) < 0.001);
      }
      for (let i = 2; i < path.length - 1; i++) {
        const a = path[i - 1],
          b = path[i];
        assert((a!.x === b!.x && a!.x % 90 === 0) || (a!.z === b!.z && a!.z % 90 === 0));
      }
    }
});

test('new areas have two-way traffic and pedestrians with unique IDs and reachable starting points', () => {
  const life = streetLife(new T.Scene());
  const ids = new Set(life.crowd.map((c) => c.local));
  assert.equal(ids.size, life.crowd.length);
  assert(ids.size >= 150 && [...ids].every(Number.isInteger));
  for (const name of sections) {
    assert(
      life.traffic.some((c) => c.sign && district(c) === name),
      name,
    );
    assert(
      life.crowd.some((c) => district(c) === name),
      name,
    );
  }
  for (const along of [true, false])
    for (let road = along ? west : north; road <= (along ? east : south); road += 90) {
      const drivers = life.traffic.filter((c) => c.along === along && c.road === road);
      assert(drivers.some((c) => c.sign === 1) && drivers.some((c) => c.sign === -1));
    }
  for (const c of life.crowd) {
    const p = vehicle(c.x, c.z);
    resolve(p, near(c.x, c.z), true);
    assert(dist(p, c) < 0.001);
  }
});

test('cross-street pedestrians wait for their own signal and reach the other side', () => {
  const life = streetLife(new T.Scene()),
    c = life.crowd.find((c) => c.across);
  life.crowd.splice(0, life.crowd.length, c!);
  life.traffic.length = 0;
  Object.assign(c!, { x: -888, z: 11.6, center: -855, home: 11.6, road: 0, canCross: true, sign: -1 });
  const p = vehicle();
  assert.equal(signal(19, -900, 0), -1);
  life.update(dt, 19, p, false, false, near, noop);
  assert.equal(c!.mode, 'wait');
  assert.equal(signal(30, -900, 0), 1);
  for (let i = 0; i < 485; i++) {
    life.update(dt, 30 + i * dt, p, false, false, near, noop);
    if (i === 120) assert.equal(c!.mode, 'cross');
  }
  assert(c!.z < -11.5 && c!.sign === 1 && !c!.crossing);
});

test('aquarium pedestrians turn to dance and break away when danger approaches', () => {
  const life = streetLife(new T.Scene());
  const c = life.crowd.filter((c) => !c.across).sort((a, b) => dist(a, venues[6]!) - dist(b, venues[6]!))[0];
  const origin = { x: c!.x, z: c!.z };
  const p = vehicle(c!.x + 1.5, c!.z),
    g = gameFixture({ p, life, time: 1, save: fresh(), foot: true });
  assert.equal(life.neighbor(p), c);
  let pose;
  c!.body.userData.update = (_dt: number, _speed: number, _time: number, action: unknown) => {
    pose = action;
  };
  const social = makeSocial(g);
  assert(social.act('dance'));
  for (let i = 0; i < 45; i++) {
    g.time += dt;
    life.update(dt, g.time, p, false, false, near, noop);
    social.update(dt);
  }
  assert.equal(c!.mode, 'talk');
  assert.equal(pose!.action, 'dance');
  assert(Math.abs(pose!.t - 0.75) < 0.01);
  assert(dist(c!, origin) < 0.001 && Math.abs(wrap(angle(c!, p) - c!.yaw)) < 0.02);
  const car = { ...vehicle(c!.x, c!.z + 7), speed: 14 };
  life.update(dt, g.time + dt, car, true, false, near, noop);
  assert.equal(c!.mode, 'evade');
  assert.equal(pose, undefined);
});

test('map clicks invert marker projection and off-map delivery directions preserve navigation', () => {
  const texts: string[] = [],
    calls: [string, number, number, number?, number?][] = [];
  const context = new Proxy(
    {
      fillText: (text: string) => texts.push(text),
      translate: (x: number, z: number) => calls.push(['translate', x, z]),
      scale: (x: number, z: number) => calls.push(['scale', x, z]),
      strokeRect: (x: number, z: number, w: number, h: number) => calls.push(['rect', x, z, w, h]),
    },
    { get: (obj, k) => Reflect.get(obj, k) ?? noop },
  );
  const canvas = { width: 936, getContext: () => context };
  const goal = { x: -720, z: 0 };
  const state = {
    goal,
    life: { police: [] },
    p: vehicle(),
    save: fresh(),
    run: startRun(-1),
    time: 1,
    cameraYaw: 1,
    social: { target: venues[6] },
  };
  mapDraw(canvas as unknown as HTMLCanvasElement, state as unknown as Game, true);
  const scale = calls.find((c) => c[0] === 'scale')![1];
  const [, dx, dz] = calls.filter((c) => c[0] === 'translate')[1]!;
  for (const [i, v] of venues.entries()) {
    assert(texts.includes(String(i + 1)));
    const q = mapTarget(0.5 + ((v.x + dx) * scale) / canvas.width, 0.5 + ((v.z + dz) * scale) / canvas.width);
    assert(dist(q, v) < 0.01);
  }
  for (const v of destinations) {
    assert(texts.includes(v.name));
    const q = mapTarget(0.5 + ((v.x + dx) * scale) / canvas.width, 0.5 + ((v.z + dz) * scale) / canvas.width);
    assert(dist(q, v) < 0.01);
  }
  assert(mapTarget(0, 0).x <= west && mapTarget(0, 0).z <= north);
  assert(mapTarget(1, 1).x >= east && mapTarget(1, 1).z >= south);
  const envelopes = () => calls.filter((c) => c[0] === 'rect' && c[3] === 1.18).length;
  assert.equal(envelopes(), 1);
  calls.length = 0;
  mapDraw(canvas as unknown as HTMLCanvasElement, state as unknown as Game, false);
  assert.equal(envelopes(), 2);
  assert.equal(state.goal, goal);
});

test('police spawn at district edges and follow roads toward a stationary car', () => {
  const life = streetLife(new T.Scene());
  const p = vehicle(west + 3.5, north + 20, Math.PI);
  const start = life.update(dt, 0, p, true, true, near, noop);
  assert(start > 22 && start < 100);
  let closest = start;
  for (let i = 1; i < 600; i++) {
    const range = life.update(dt, i * dt, p, true, true, near, noop);
    closest = Math.min(closest, range);
  }
  assert(closest < 8);
});

test('parking is safe at five landmarks and the arch, runway and bridge remain passable', () => {
  function clear(x: number, z: number, yaw = 0, foot = false) {
    const p = vehicle(x, z, yaw);
    resolve(p, near(x, z, 4), foot);
    assert(dist(p, { x, z }) < 0.0001, JSON.stringify({ x, z, foot }));
  }
  for (const { approach } of destinations)
    for (const lane of [-3.5, 0, 3.5]) clear(approach.x + lane, approach.z);
  for (let x = -1439; x <= -1351; x += 0.4) clear(x, 495, -Math.PI / 2);
  for (let z = -683; z <= -217; z += 0.8) clear(-1485, z);
  for (let z = -57; z <= -33; z += 0.2) clear(-1305, z, 0, true);
});

test('power stations, meetup and remaining relay legs stay distinct from personal routes', () => {
  const labels: string[] = [],
    strokes: string[] = [];
  const ctx = new Proxy(
    {
      fillText: (t: string) => labels.push(t),
      stroke() {
        strokes.push(Reflect.get(this, 'strokeStyle'));
      },
    },
    { get: (o, k) => Reflect.get(o, k) ?? noop },
  );
  const canvas = { width: 936, getContext: () => ctx };
  const gridRoute = [
    { x: -720, z: -630 },
    { x: -540, z: -630 },
    { x: -630, z: -675 },
  ];
  const game = {
    p: vehicle(-630, -555),
    time: 1,
    life: { police: [] },
    run: startRun(-1),
    save: fresh(),
    path: gridRoute,
    goal: gridRoute[1],
    team: { kind: 'grid', gate: 0, pads: ['west'] },
  };
  mapDraw(canvas as unknown as HTMLCanvasElement, game as unknown as Game, true);
  for (const t of ['西站 ✓', '东站', '会合点']) assert(labels.includes(t));
  assert(strokes.includes('#ffda43'));
  labels.length = 0;
  game.team = { kind: 'grid', gate: 1, pads: [] };
  game.goal = gridRoute[2];
  mapDraw(canvas as unknown as HTMLCanvasElement, game as unknown as Game, true);
  assert(labels.includes('东站 ✓') && labels.includes('西站 ✓'));
  labels.length = 0;
  strokes.length = 0;
  game.team = { kind: 'relay', gate: 2, pads: [] };
  game.path = [-450, -270, -45, 225, 495].map((z) => ({ x: -1350, z }));
  game.goal = game.path[2];
  mapDraw(canvas as unknown as HTMLCanvasElement, game as unknown as Game, true);
  assert.deepEqual(
    labels.filter((v) => /棒/.test(v)),
    ['第3棒', '第4棒', '第5棒'],
  );
  assert(strokes.includes('#77fce0d9') && strokes.includes('#ffda43'));
});

test('opaque sectors cast shadows without the color atlas while cutouts retain their masks', () => {
  const box = scene.getObjectByName('box') as T.InstancedMesh<T.BufferGeometry, T.MeshLambertMaterial>;
  const crown = scene.getObjectByName('crown') as typeof box;
  const atlas = box.material.map;
  assert.ok(atlas && crown.material.map);
  const camera = new T.PerspectiveCamera();
  function shadow(mesh: typeof box, alphaTest = mesh.material.alphaTest, alphaHash = false) {
    const depth = new T.MeshDepthMaterial({ map: mesh.material.map, alphaTest, alphaHash });
    mesh.onBeforeShadow({} as T.WebGLRenderer, scene, camera, camera, mesh.geometry, depth, new T.Group());
    return depth.map;
  }
  assert.equal(shadow(box), null);
  assert.equal(box.material.map, atlas);
  assert.equal(shadow(crown), crown.material.map);
  assert.equal(shadow(box, 0.5), atlas);
  assert.equal(shadow(box, 0, true), atlas);
});
