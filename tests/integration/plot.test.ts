import { gameFixture, savedSession } from '../fixtures/game.ts';

import { test } from 'vitest';
import assert from 'node:assert/strict';
import { translate } from '../../modules/localization/i18n.ts';
import * as T from 'three';
import {
  episodes,
  finales,
  evidence,
  beat,
  stateOf,
  trip,
  routeTick,
} from '../../modules/simulation/plot.ts';
import { campaign } from '../../apps/game/gameplay/story.ts';
import {
  cars,
  vehicle,
  drive,
  angle,
  wrap,
  dist,
  grid,
  resolve,
  fresh,
  loadGame,
  startRun,
} from '../../modules/simulation/sim.ts';
import { signal, streetLife } from '../../apps/game/gameplay/life.ts';
import { streets } from '../../apps/game/render/world.ts';
import { buildCity } from '../../apps/game/render/buildings.ts';
import { buildCoast } from '../../apps/game/render/coast.ts';

const noop = () => {};
const ctx = new Proxy(
  {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createLinearGradient: () => ({ addColorStop: noop }),
    measureText: () => ({ width: 90 }),
  },
  { get: (obj, key) => Reflect.get(obj, key) || noop },
);

// The dialogue UI only needs these DOM operations. Chapter logic, button
// callbacks, room models, road geometry and vehicle physics are the game code.
const ui = new Map();
function element() {
  return {
    get firstElementChild() {
      return this.children[0] ?? null;
    },
    children: [] as HTMLElement[],
    open: false,
    getContext: () => ctx,
    focus: noop,
    showModal: noop,
    close: noop,
    appendChild(child: HTMLElement) {
      this.children.push(child);
    },
    replaceChildren() {
      this.children.length = 0;
    },
  };
}
const byId = (id: string) => {
  if (!ui.has(id)) ui.set(id, element());
  return ui.get(id);
};
Object.defineProperty(globalThis, 'document', {
  value: { createElement: element, getElementById: byId },
  writable: true,
  configurable: true,
});
const answers = () => byId('answers').children;
const next = () => answers()[0].onclick();
const restore = (save: unknown) => savedSession(loadGame({ getItem: () => JSON.stringify(save) }));
const timed = episodes[2]!,
  chase = episodes[4]!;

function session(save = fresh(), police: { reset: () => void } | null = null) {
  const car = vehicle(),
    person = vehicle();
  const g = gameFixture({ save, car, foot: false, p: car, time: 0, run: startRun(-1), heat: 0 });
  let snapshot: ReturnType<typeof restore> | undefined;
  const story = campaign(g, {
    scene: new T.Scene(),
    people: new T.Group(),
    car,
    person,
    clear: noop,
    toast: noop,
    audio: { cue: noop },
    halt: noop,
    persist() {
      snapshot = restore(g.save);
    },
    resetPolice() {
      police?.reset();
    },
    place(pt) {
      story.exit();
      Object.assign(car, vehicle(pt.x, pt.z, pt.yaw));
      g.p = car;
      g.foot = false;
    },
  });
  return {
    g,
    story,
    snapshot: () => {
      assert(snapshot);
      return snapshot;
    },
  };
}

test('six chapters retain venues, tuning and endings and four dialogue chapters skip racing', () => {
  assert.equal(episodes.length, 6);
  assert.equal(new Set(episodes.map((e) => e.title)).size, 6);
  assert.deepEqual(
    episodes.filter((e) => e.venue !== undefined).map((e) => e.venue),
    [0, 1, 2],
  );
  assert.equal(episodes[3]!.point, evidence);
  assert.deepEqual(
    episodes.filter((e) => e.path).map((e) => e.path!.length),
    [4, 5],
  );
  assert.deepEqual(
    episodes
      .flatMap((e) => e.lines || [])
      .map((line) => line[2])
      .filter(Boolean),
    ['tune', 'choice'],
  );
  assert.equal(finales.length, 2);
  assert.notEqual(finales[0]!.name, finales[1]!.name);
  assert.notDeepEqual(finales[0]!.lines, finales[1]!.lines);
  for (const e of episodes.filter((e) => !e.path)) {
    const attempt = trip();
    assert.equal(routeTick(e, attempt, { ...vehicle(), speed: 30 }, 100, true, 0), undefined);
    assert.deepEqual(attempt, trip());
  }
});

test('saves preserve progress and cash and replay unlocks another ending without paying twice', () => {
  let save = savedSession(fresh());
  const total = episodes.reduce((sum, e) => sum + e.reward, 0);
  for (const ending of [0, 1, 0]) {
    save.story = stateOf({ ...save.story, chapter: 0, active: true });
    for (const [i, episode] of episodes.entries()) {
      const paidBefore = save.story.paid;
      const gain = beat(save.story, ending);
      assert.equal(gain, paidBefore > i ? 0 : episode.reward);
      save.cash += gain;
      save = restore(save);
      save.story = stateOf(save.story);
      assert.equal(save.story.chapter, i + 1);
      assert.equal(save.story.active, i < 5);
    }
    assert.equal(save.cash, fresh().cash + total);
    assert.equal(save.story.ending, ending);
    assert.equal(save.story.paid, 6);
    assert.equal(beat(save.story), 0);
  }
  assert.deepEqual(save.story.badges, [0, 1]);
});

test('new, legacy and corrupt saves restore independent valid chapter states', () => {
  const empty = { chapter: 0, active: true, badges: [], ending: 0, paid: 0 };
  assert.deepEqual(stateOf(), empty);
  assert.deepEqual(stateOf(null), empty);
  assert.deepEqual(stateOf({ chapter: '5', badges: '1', paid: -3, ending: -2 }), empty);
  assert.deepEqual(stateOf({ chapter: 4, active: false, badges: [1, 1, 2, '0'], ending: 1 }), {
    chapter: 4,
    active: false,
    badges: [1],
    paid: 4,
    ending: 1,
  });
  assert.equal(stateOf({ chapter: 6, active: true }).active, false);
  assert.equal(stateOf({ chapter: 8 }).chapter, 0);
  assert.equal(stateOf({ chapter: 1, paid: 99 }).paid, 6);
  const prior = stateOf();
  prior.badges.push(0);
  assert.deepEqual(stateOf(), empty);
});

test('a paused story reloads at the current chapter start and replay preserves paid chapters', () => {
  const play = session({ ...fresh(), story: { chapter: 2 } });
  play.story.resume();
  play.g.car.speed = 6;
  play.story.update(8, Infinity);
  assert.equal(play.g.attempt.clock, 8);
  play.story.deactivate();
  assert.equal(play.g.chapter, null);
  const loaded = session(play.snapshot());
  assert.equal(loaded.story.current(), null);
  loaded.story.resume();
  assert.equal(loaded.story.current(), timed);
  assert.equal(dist(loaded.g.car, timed.start!), 0);
  assert.deepEqual(loaded.g.attempt, trip());
  loaded.story.resume(true);
  assert.equal(loaded.g.chapter, episodes[0]);
  assert.equal(loaded.g.save.story.paid, 2);
  assert.ok(loaded.g.foot);
});

test('tuning must lock before chapter three and rain start, with no timer on foot or at rest', () => {
  const { g, story, snapshot } = session({ ...fresh(), story: { chapter: 1 } });
  story.resume();
  assert.ok(story.interact());
  assert.equal(g.inside, 1);
  Object.assign(g.p, story.room().spot);
  assert.ok(story.interact());
  next();
  next();
  next();
  const [minus, readout, plus, lock] = answers();
  lock.onclick();
  assert.equal(g.save.story.chapter, 1);
  assert.equal(answers()[1], readout);
  minus.onclick();
  for (let i = 0; i < 8; i++) plus.onclick();
  assert.equal(readout.textContent, '98.6 MHz');
  lock.onclick();
  next();
  next();
  assert.equal(snapshot().night, true);
  assert.equal(snapshot().weather, 2);
  assert.equal(g.chapter, timed);
  g.p.speed = 4;
  story.update(80, Infinity);
  assert.deepEqual(g.attempt, trip());
  story.resume();
  story.update(80, Infinity);
  assert.deepEqual(g.attempt, trip());
});

test('the locker opens only on foot nearby and canceling dialogue leaves chapter progress intact', () => {
  const { g, story } = session({ ...fresh(), story: { chapter: 3 } });
  story.resume();
  Object.assign(g.p, evidence);
  assert.equal(story.interact(), false);
  g.foot = true;
  g.p = vehicle(evidence.x - 1.3, evidence.z);
  assert.equal(story.interact(), true);
  byId('talkClose').onclick();
  assert.equal(g.chapter, episodes[3]);
  assert.equal(story.interact(), true);
  for (let i = 0; i < episodes[3]!.lines!.length; i++) next();
  assert.equal(g.chapter, chase);
  assert.equal(g.storyHunt, false);
});

for (const [i, ending] of finales.entries()) {
  test(`${translate('en', ending.choice)} survives the radio epilogue and reload`, () => {
    const { g, story, snapshot } = session({ ...fresh(), story: { chapter: 5 } });
    story.resume();
    assert.ok(story.interact());
    Object.assign(g.p, story.room().spot);
    assert.ok(story.interact());
    for (let at = 0; at < episodes[5]!.lines!.length - 1; at++) next();
    assert.equal(answers()[i].textContent, ending.choice);
    answers()[i].onclick();
    for (const [, text] of ending.lines) {
      assert.equal(byId('sentence').textContent, text);
      next();
    }
    assert.equal(g.chapter, null);
    assert.equal(g.dialogue, false);
    const loaded = session(snapshot());
    assert.deepEqual(loaded.g.save.story.badges, [i]);
    assert.equal(loaded.g.save.story.ending, i);
    assert.equal(loaded.story.current(), null);
    loaded.story.resume();
    assert.equal(loaded.g.chapter, episodes[0]);
    assert.equal(loaded.g.save.story.paid, 6);
  });
}

test('reversing can start the clock, gates require driving in order and the deadline is inclusive', () => {
  const r = trip();
  const tick = (index: number, speed: number, dt: number, driving: boolean) =>
    routeTick(timed, r, { ...timed.path![index]!, speed }, dt, driving, 0);
  tick(0, 6, 100, false);
  tick(0, 0.65, 100, true);
  assert.deepEqual(r, trip());
  tick(2, -2, 1, true);
  assert.equal(r.moving, true);
  assert.equal(r.index, 0);
  tick(0, 4, 1, false);
  assert.equal(r.clock, 2);
  assert.equal(r.index, 0);
  for (let i = 0; i < 3; i++) assert.equal(tick(i, 8, 1, true), 'point');
  assert.equal(tick(3, 8, 60, true), 'done');
  assert.equal(r.clock, timed.limit);
  assert.equal(r.pressure, 0);
  assert.equal(tick(3, 8, 1, true), undefined);
  assert.equal(r.index, 4);
});

test('exiting after launch leaves the timer running and a late finish resets the chapter', () => {
  const r = trip();
  for (let i = 0; i < 3; i++) routeTick(timed, r, { ...timed.path![i]!, speed: 8 }, 1, true, Infinity);
  assert.equal(routeTick(timed, r, { ...evidence, speed: 0 }, 62, false, Infinity), undefined);
  assert.equal(routeTick(timed, r, { ...timed.path![3]!, speed: 5 }, 0.01, true, Infinity), 'fail');
  assert.equal(r.index, 3);
  assert.equal(routeTick(timed, r, vehicle(), 1, true, Infinity), undefined);
  const { g, story } = session({ ...fresh(), story: { chapter: 2 } });
  story.resume();
  g.p.speed = 9;
  story.update(66, Infinity);
  assert.equal(g.chapter, timed);
  assert.equal(dist(g.p, timed.start!), 0);
  assert.equal(g.save.cash, fresh().cash);
  assert.deepEqual(g.attempt, trip());
});

test('seven seconds of slow close pursuit resets the chapter and separation or speed eases pressure', () => {
  const { g, story } = session({ ...fresh(), story: { chapter: 4 } });
  story.resume();
  story.update(10, 3);
  assert.equal(g.storyHunt, false);
  g.p.speed = 6;
  story.update(5, 3);
  const run = g.attempt;
  assert.equal(g.storyHunt, true);
  assert.equal(run.pressure, 5);
  g.p.speed = 13;
  story.update(1, 3);
  assert.equal(run.pressure, 4.3);
  g.p.speed = 0;
  story.update(1, 30);
  assert.ok(Math.abs(run.pressure - 3.6) < 1e-8);
  story.update(3.5, 3);
  assert.equal(run.done, true);
  assert.equal(run.pressure, 7);
  assert.deepEqual(g.attempt, trip());
  assert.equal(g.storyHunt, false);
  assert.equal(g.chapter, chase);
  assert.equal(g.p.speed, 0);
  assert.equal(g.save.cash, fresh().cash);
});

const cityScene = new T.Scene();
const city = buildCity(cityScene),
  coast = buildCoast(cityScene);
const near = grid([...streets(cityScene), ...city.colliders, ...coast.colliders]);
city.update(1);
coast.update(0, 0, 1);

test('traffic and lights share a cycle with correct colors, yellow and all-red intervals', () => {
  const junctions: [number, number, boolean][] = [];
  cityScene.userData.lights(0, (t: number, x: number, z: number, across: boolean) => {
    junctions.push([x, z, across]);
    return signal(t, x, z, across);
  });
  assert.deepEqual(new Set(junctions.map((cell) => cell[2])), new Set([true, false]));
  const sectors = cityScene.children.filter(
    (m): m is T.InstancedMesh => m instanceof T.InstancedMesh && (m.instanceColor?.version ?? 0) > 0,
  );
  assert.ok(sectors.length > 1, 'signal batches must be independently culled');
  const lights: { mesh: T.InstancedMesh; offset: number }[] = [];
  const position = new T.Matrix4();
  for (const mesh of sectors) {
    assert.equal(mesh.count % 3, 0);
    mesh.computeBoundingSphere();
    assert.ok(mesh.boundingSphere!.radius < 250);
    for (let i = 0; i < mesh.count; i += 3) {
      mesh.getMatrixAt(i, position);
      const [x, z, across] = junctions[lights.length]!;
      const dx = Math.abs(position.elements[12] - x),
        dz = Math.abs(position.elements[14] - z);
      assert.ok(Math.abs((across ? dx : dz) - 11) < 0.01);
      assert.ok(Math.abs((across ? dz : dx) - 5.05) < 0.01);
      lights.push({ mesh, offset: i });
    }
  }
  assert.equal(lights.length, 1220);
  assert.equal(lights.length, junctions.length);
  const color = new T.Color(),
    phases = new Set<number>();
  for (let tick = 1; tick <= 48; tick++) {
    const t = tick / 2;
    cityScene.userData.lights(t, signal);
    junctions.forEach(([x, z, across], i) => {
      const phase = signal(t, x, z, across);
      phases.add(phase);
      assert.ok(phase < 0 || signal(t, x, z, !across) < 0);
      for (let lamp = 0; lamp < 3; lamp++) {
        lights[i]!.mesh.getColorAt(lights[i]!.offset + lamp, color);
        const expected = lamp === 1 - phase ? [0x51ffb1, 0xffb126, 0xff3334][lamp] : 0x3b2939;
        assert.equal(color.getHex(), expected);
      }
    });
  }
  assert.deepEqual([...phases].sort(), [-1, 0, 1]);
  assert.equal(signal(11.5, 0, 0), -1);
  assert.equal(signal(11.5, 0, 0, true), -1);
});

test('story starts, route markers and the interaction point at locker two are reachable', () => {
  for (const episode of [timed, chase]) {
    for (const pt of [episode.start!, ...episode.path!]) {
      const p = vehicle(pt.x, pt.z, 'yaw' in pt ? Number(pt.yaw) : 0);
      resolve(p, near(pt.x, pt.z, 4));
      assert.ok(dist(pt, p) < 0.5);
    }
  }
  const spot = vehicle(evidence.x - 1.32, evidence.z);
  resolve(spot, near(spot.x, spot.z), true);
  assert.ok(dist(spot, evidence) < 3.6);
});

for (const id of [2, 4]) {
  const episode = episodes[id];
  // V8 coverage slows full-city replays on shared runners. Keep the 90 Hz frame cap and game clock independent.
  test(
    `chapter ${id + 1} (${translate('en', episode!.title)}) is drivable on a rainy night`,
    { timeout: 60_000 },
    () => {
      const life = streetLife(new T.Scene());
      const { g, story, snapshot } = session(
        {
          ...fresh(),
          weather: 2,
          night: true,
          story: { chapter: id },
        },
        life,
      );
      story.resume();
      const p = g.car,
        run = g.attempt,
        dt = 1 / 90;
      let target = 0,
        hits = 0,
        pursuit = false,
        queued = false;
      // As in main.tick, feed only keyboard commands to the stock car. The AI
      // driver targets the junction centre even after reaching its checkpoint ring.
      for (let frame = 0; !run.done && frame < 90 * 100; frame++) {
        g.time += dt;
        if (dist(p, episode!.path![target]!) < 6 && target < episode!.path!.length - 1) target++;
        const point = episode!.path![target];
        const delta = wrap(angle(p, point!) - p.yaw);
        const remaining = Math.max(dist(p, point!) - 7, 0);
        const limit = Math.abs(delta) > 0.55 ? 9 : Math.min(42, Math.sqrt(81 + 30 * remaining));
        const keys = new Set<string>();
        if (p.speed < limit) keys.add('KeyW');
        if (p.speed > limit + 1) keys.add('KeyS');
        if (Math.abs(delta) > 0.02) keys.add(delta > 0 ? 'KeyD' : 'KeyA');
        drive(p, keys, dt, cars[0]!, 1);
        const range = life.update(dt, g.time, p, true, g.storyHunt, near, () => hits++, p);
        resolve(p, near(p.x, p.z, 4));
        cityScene.userData.lights(g.time, signal);
        pursuit ||= Number.isFinite(range);
        queued ||= life.traffic.some((c) => c.mode === 'queued' && c.v === 0);
        story.update(dt, range);
      }
      console.info(
        JSON.stringify({ seconds: +run.clock.toFixed(2), checkpoints: run.index, hits, pursuit, queued }),
      );
      assert.equal(run.done, true);
      assert.equal(run.index, episode!.path!.length);
      assert.equal(p.wet, 1);
      assert.equal(queued, true);
      assert.equal(pursuit, !!episode!.chase);
      assert.ok(run.clock <= (episode!.limit ?? Infinity) && run.pressure < 7);
      assert.equal(g.chapter, episodes[id + 1]);
      assert.equal(snapshot().cash, fresh().cash + episode!.reward);
      assert.equal(snapshot().story.chapter, id + 1);
      assert.equal(g.storyHunt, false);
      assert.ok(life.police.every((c) => !c.body.visible));
      assert.equal(snapshot().weather, id === 4 ? 1 : 2);
    },
  );
}

test('teammates can retry with a paused host and repeated results preserve dialogue and rewards', () => {
  for (const kind of ['grid', 'relay'] as const) {
    const { g, story } = session(),
      sent: Record<string, unknown>[] = [];
    g.network = {
      ...g.network,
      host: false,
      playerId: 'p',
      members: ['p', 'b'],
      now: () => 128000,
      sendTeam: (m) => sent.push({ ...m }),
    };
    const event = {
      changed: 100,
      driver: 'p',
      fail: 0,
      ending: null,
      id: 'round',
      kind,
      rev: 3,
      chapter: 0,
      gate: 0,
      pads: [],
      start: 100,
    };
    story.applyTeam(event, 1);
    story.update(0.02, Infinity);
    assert.equal(sent.at(-1)?.op, 'retry');
    const done = { ...event, rev: 4, chapter: 6, elapsed: 34555 };
    story.applyTeam(done, 1);
    const paid = g.save.cash;
    assert.equal(g.save.opsBest![kind], 34555);
    g.dialogue = true;
    story.applyTeam(done, 1);
    story.applyTeam(done, 1);
    assert.equal(g.dialogue, true);
    assert.equal(g.save.cash, paid);
  }
});
