import type { SessionSave } from '../../apps/game/state.ts';
import type { Round } from '../../apps/game/gameplay/outings.ts';
import { gameFixture, savedSession } from '../fixtures/game.ts';
import { test, vi } from 'vitest';
import { fieldGuide } from '../../apps/game/gameplay/lantern.ts';
import assert from 'node:assert/strict';
import { translate } from '../../modules/localization/i18n.ts';
import * as T from 'three';
import { venues, makeInterior } from '../../apps/game/gameplay/interiors.ts';
import { buildCity } from '../../apps/game/render/buildings.ts';
import { buildExpansion } from '../../apps/game/render/expansion.ts';
import { streets } from '../../apps/game/render/world.ts';
import { streets as approaches, type Reply } from '../../modules/simulation/lantern.ts';
import { campaign } from '../../apps/game/gameplay/story.ts';
import { vehicle, resolve, dist, fresh, loadGame, startRun } from '../../modules/simulation/sim.ts';
import {
  newRound,
  instructions,
  play,
  meter,
  awardStamp,
  completeBonus,
  stampsOf,
} from '../../apps/game/gameplay/outings.ts';

// Exercise real scenes and game state transitions. Only DOM and raster output
// are replaced in Node, including the canvas used by the dialogue buttons.
const noop = () => {};
const ctx = new Proxy(
  {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    measureText: () => ({ width: 90 }),
  },
  { get: (obj, key) => Reflect.get(obj, key) || noop },
);
function element() {
  return {
    get firstElementChild() {
      return this.children[0];
    },
    getContext: () => ctx,
    children: [] as HTMLElement[],
    open: false,
    appendChild(c: HTMLElement) {
      this.children.push(c);
    },
    replaceChildren() {
      this.children = [];
    },
    focus: noop,
    remove: noop,
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  };
}
const nodes = new Map();
const byId = (id: string) => {
  if (!nodes.has(id)) nodes.set(id, element());
  return nodes.get(id);
};
Object.defineProperty(globalThis, 'document', {
  value: { createElement: element, getElementById: byId },
  writable: true,
  configurable: true,
});

test('the hotel restores only the local reply after a failed join, recovery or another visit', () => {
  const scene = new T.Scene(),
    car = vehicle(),
    person = vehicle();
  const motion = { matches: false };
  vi.stubGlobal('matchMedia', () => motion);
  const g = gameFixture({
    save: { ...fresh(), story: { active: false } },
    car,
    p: car,
    run: startRun(-1),
    heat: 0,
  });
  const network = { busy: false };
  Object.assign(g, { network });
  const services = {
    scene,
    car,
    person,
    people: new T.Group(),
    clear: noop,
    toast: noop,
    halt: noop,
    audio: { cue: vi.fn(), stopSignal: noop },
    persist: vi.fn(),
    resetPolice: noop,
    place: noop,
  };
  try {
    g.story = campaign(g, services);
    g.guide = fieldGuide(g, services);
    const strip = scene.getObjectByName('hotel-porch') as T.Mesh<T.BoxGeometry, T.MeshBasicMaterial>;
    const color = () => strip.material.color.getHex();
    const neutral = color();
    const log = g.save.lantern!;
    const outside = (time: number) => {
      g.time = time;
      g.story.render(0, false);
      return color();
    };
    g.story.go(0);
    assert.equal(outside(0), neutral);
    log.reply = 'porch';
    const bright = outside(0);
    assert.notEqual(bright, neutral);
    assert.notEqual(outside(0.25), bright);
    motion.matches = true;
    assert.equal(outside(0.25), bright);
    network.busy = true;
    assert.equal(outside(0), neutral);
    network.busy = false;
    assert.equal(outside(0), bright);
    g.story.enter(0);
    const hotel = g.story.room();
    const tape = hotel.scene.getObjectByName('reply-message')!;
    const light = hotel.scene.getObjectByName('reply-porch')!;
    assert.ok(tape && light && !tape.visible && !light.visible);
    const objects = hotel.scene.children.slice();
    const other = objects.filter((o) => o !== tape && o !== light);
    const visible = other.map((o) => o.visible);
    const check = (expected: Reply | null) => {
      g.story.render(0, false);
      assert.equal(tape.visible, expected === 'message');
      assert.equal(light.visible, expected === 'porch');
      assert.deepEqual(
        other.map((o) => o.visible),
        visible,
      );
      assert.deepEqual(hotel.scene.children, objects);
    };
    for (let i = 0; i < 10; i++) {
      const reply = i % 2 ? 'message' : 'porch';
      log.reply = reply;
      check(reply);
      network.busy = true;
      check(null);
      g.story.exit();
      g.story.enter(0);
      assert.equal(g.story.room(), hotel);
      check(null);
      network.busy = false;
      check(reply);
    }
    assert.ok(services.audio.cue.mock.calls.every(([cue]) => cue === 'switch'));
    assert.equal(services.persist.mock.calls.length, 0);
    g.story.exit();
    assert.equal(outside(0), neutral);
    g.story.enter(1);
    assert.equal(g.story.room().scene.getObjectByName('reply-message'), undefined);
    assert.equal(g.story.room().scene.getObjectByName('reply-porch'), undefined);
    g.story.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('all nine venue doors align with buildings and provide clear parking, exit and walking paths', () => {
  const world = new T.Scene();
  const buildings = [...buildCity(world).colliders, ...buildExpansion(world).colliders];
  const obstacles = [...buildings, ...streets(world)];
  world.updateMatrixWorld(true);
  // Parking and both door clearances use the actual expansion city colliders.
  for (const target of Object.values(approaches)) {
    for (const dx of [0, 3.6, 1.87, 5.33]) {
      const before = vehicle(target.x + dx, target.z);
      const actual = { ...before };
      resolve(actual, obstacles, dx !== 3.6);
      assert.ok(dist(before, actual) < 0.01, 'blocked notebook approach at ' + actual.x + ',' + actual.z);
    }
  }
  assert.ok(venues.length >= 9);
  assert.equal(new Set(venues.map((v) => v.name)).size, venues.length);
  for (const [i, v] of venues.entries()) {
    assert.ok(
      buildings.some((b) => Math.abs(b.x + b.w / 2 - v.x) < 1.5 && Math.abs(b.z - v.z) < b.d / 2),
      translate('en', v.name) + ' has no building behind the door',
    );
    // Physics alone cannot detect a rendered wall covering the glass.
    for (const leaf of [-0.81, 0.81]) {
      const ray = new T.Raycaster(
        new T.Vector3(v.x + 1.45, 1.61, v.z + leaf),
        new T.Vector3(-1, 0, 0),
        0,
        1.67,
      );
      assert.equal(
        ray.intersectObject(world, true).length,
        0,
        translate('en', v.name) + ' has an obstructed door',
      );
    }
    const parked = i === 1 ? vehicle(-86.4, -62) : vehicle(v.x + 8.1, v.z, Math.PI);
    const car = { ...parked };
    resolve(car, obstacles);
    assert.ok(dist(car, parked) < 0.01, translate('en', v.name) + ' parking space blocked');
    for (let x = v.x + 1.45; x < v.x + 6.45; x += 0.19) {
      const person = vehicle(x, v.z);
      resolve(person, obstacles, true);
      assert.ok(dist(person, { x, z: v.z }) < 0.01, translate('en', v.name) + ' entrance blocked at ' + x);
    }
  }
});

for (const [id, venue] of venues.entries()) {
  test(`${translate('en', venue.name)} has connected paths, valid models and animations`, () => {
    const room = makeInterior(id);
    room.update(1 / 60, 1);
    room.update(1 / 60, 10);
    room.scene.updateMatrixWorld();
    let count = 0;
    room.scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      count++;
      assert.ok(o.matrixWorld.elements.every(Number.isFinite));
      for (const a of Object.values((o.geometry as T.BufferGeometry).attributes))
        assert.ok(a.array.every(Number.isFinite));
      if (o instanceof T.InstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
    });
    assert.ok(count > 10);
    for (let z = room.spot.z; z <= room.exit.z + 0.1; z += 0.1) {
      const p = vehicle(0, z);
      resolve(p, room.colliders, true);
      assert.ok(dist(p, { x: 0, z }) < 0.001, 'path blocked at ' + z);
    }
    assert.ok(dist(room.spawn, room.exit) > 1.18);
    assert.ok(dist(room.spawn, room.spot) > 2.55);
  });
}

function win(r: Round) {
  const click = (i: number) => play(r, i);
  if (r.id === 3) {
    for (const order of r.orders) {
      click(0);
      order.forEach(click);
    }
  } else if (r.id === 4) {
    play(r, 0, 0);
    for (let i = 0; i < 3; i++) {
      const t: number = r.start! + r.target[i]! * [1300, 1110, 955][i]!;
      assert.ok(meter(r, t).inside);
      play(r, 0, t);
    }
  } else if (r.id === 5) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4 && r.steps[i] !== 0; j++) click(i);
  } else if (r.id === 6) {
    const up = r.lost[0] === 0 ? 0 : 1,
      down = 1 - up;
    [up, 3, 3, 3, down, down, up, up, 3, 3, 3].forEach(click);
  } else if (r.id === 7) {
    for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) if (r.tiles[j]! > r.tiles[j + 1]!) click(j);
  } else {
    for (const { water, sun } of r.crops) {
      const mist = 12 - water - sun;
      const drops = (water - mist) / 3;
      for (let i = 0; i < 4; i++) click(i < mist ? 2 : i < mist + drops ? 0 : 1);
    }
  }
  assert.ok(r.won, 'expected a solution for ' + r.id);
}

test('all six venue challenges have solvable starts and preserve state on invalid input', () => {
  let seed = 0;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let id = 3; id < venues.length; id++)
    for (let j = 0; j < 60; j++) {
      const round = newRound(id, random),
        copy = structuredClone(round);
      assert.ok(instructions(round).options.length);
      play(round, -1);
      play(round, 500);
      assert.deepEqual(round, copy);
      win(round);
    }
});

test('challenges recover from incorrect orders, early presses, coral contact and seedling mix errors', () => {
  const coffee = newRound(3, () => 0.01);
  play(coffee, 0);
  play(coffee, 1);
  assert.ok(coffee.reading && coffee.index === 0);
  win(coffee);
  const arcade = newRound(4);
  play(arcade, 1, 0);
  play(arcade, 0, 0);
  assert.ok(arcade.slow && arcade.hits === 0);
  play(arcade, 1, 0);
  win(arcade);
  const tank = newRound(6);
  play(tank, 3);
  assert.equal(tank.diver, 7);
  assert.equal(tank.moves, 0);
  win(tank);
  const garden = newRound(8);
  for (let j = 0; j < 4; j++) play(garden, 0);
  assert.equal(garden.moves, 0);
  assert.equal(garden.index, 0);
  win(garden);
});

test('first wins and collection rewards pay once even after reloading and replaying', () => {
  assert.deepEqual(stampsOf(['3', 0, 2, 3, 3, 4, 500]), [3, 4]);
  const save = fresh();
  let expected = save.cash;
  for (let id = 3; id < venues.length; id++) {
    const r = newRound(id);
    assert.equal(awardStamp(save, r), 0);
    win(r);
    expected += venues[id]!.reward! + (id === venues.length - 1 ? completeBonus : 0);
    awardStamp(save, r);
    assert.equal(save.cash, expected);
    assert.equal(awardStamp(save, r), 0);
  }
  const loaded = loadGame({ getItem: () => JSON.stringify(save) });
  for (let id = 3; id < venues.length; id++) {
    const r = newRound(id);
    win(r);
    assert.equal(awardStamp(loaded, r), 0);
  }
  assert.equal(loaded.cash, expected);
  assert.equal(savedSession(loaded).venueStamps.length, 6);
});

test('players can navigate to a new venue, enter on foot, abandon and retry, earn a badge and leave', () => {
  const scene = new T.Scene(),
    car = vehicle(),
    person = vehicle();
  const g = gameFixture({
    save: { ...fresh(), story: { active: false } },
    foot: false,
    car,
    p: car,
    run: startRun(-1),
    heat: 0,
  });
  let persisted: SessionSave | undefined;
  const s = campaign(g, {
    scene,
    car,
    person,
    people: new T.Group(),
    clear: noop,
    toast: noop,
    halt: noop,
    audio: { cue: noop },
    persist() {
      persisted = structuredClone(g.save);
    },
    resetPolice: noop,
    place: (point) => Object.assign(car, point),
  });
  s.go(6);
  assert.ok(s.interact());
  assert.equal(g.inside, 6);
  assert.ok(!s.interact());
  Object.assign(person, s.room().spot);
  assert.ok(s.interact());
  assert.ok(g.dialogue);
  byId('talkClose').onclick();
  assert.ok(!g.dialogue && !g.paused);
  assert.equal(g.save.venueStamps.length, 0);
  const rng = Math.random;
  try {
    Math.random = () => 0.88;
    assert.ok(s.interact());
  } finally {
    Math.random = rng;
  }
  const answers = () => byId('answers').children;
  for (const i of [0, 3, 3, 3, 1, 1, 0, 0, 3, 3, 3]) answers()[i].onclick();
  assert.deepEqual(persisted!.venueStamps, [6]);
  assert.equal(persisted!.cash, fresh().cash + venues[6]!.reward!);
  assert.deepEqual(g.goal, s.room().exit);
  answers()[1].onclick();
  assert.ok(!g.dialogue && !g.paused);
  Object.assign(person, s.room().exit);
  assert.ok(s.interact());
  assert.equal(g.inside, null);
  assert.ok(g.foot && dist(g.p, venues[6]!) < 2);
  for (let i = 0; i < 3; i++) {
    s.go(i);
    assert.ok(s.interact());
    assert.equal(g.inside, i);
    assert.deepEqual(g.goal, s.room().spot);
    Object.assign(person, s.room().spot);
    assert.ok(s.interact());
    answers()[0].onclick();
    s.update(0, 0);
    assert.deepEqual(g.goal, s.room().exit);
    Object.assign(person, s.room().exit);
    assert.ok(s.interact());
    assert.equal(g.inside, null);
  }
});
