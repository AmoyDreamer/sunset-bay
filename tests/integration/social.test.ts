import { gameFixture } from '../fixtures/game.ts';
import { fresh, vehicle, startRun } from '../../modules/simulation/sim.ts';
import type { Game } from '../../apps/game/state.ts';
import type { Point } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { jumpHeight, makePerson } from '../../apps/game/render/people.ts';
import { makeSocial, socialState } from '../../apps/game/gameplay/social.ts';

function visit(saved?: unknown) {
  const crowd = [0, 1, 2].map((local, i) => ({
    local,
    poseAction: '',
    x: 12,
    z: i * 33,
    body: new T.Group(),
    crossing: 0,
    alert: 0,
    asked: -Infinity,
    witness: -Infinity,
    talkUntil: 0,
  }));
  const g = gameFixture({
    p: { ...vehicle(), x: 11, z: 0, speed: 0, yaw: 0 },
    car: { ...vehicle(), x: 6, z: 0 },
    save: { ...fresh(), cash: 1000, social: saved },
    inside: null,
    foot: true,
    time: 0,
    run: startRun(-1),
    life: {
      crowd,
      neighbor: (p: Point) => crowd.find((c) => Math.hypot(p.x - c.x, p.z - c.z) < 2.55),
    } as Game['life'],
  });
  const events: string[] = [];
  const social = makeSocial(g, {
    persist: () => events.push('save'),
    toast: (s) => events.push(s),
    audio: { cue: (s) => events.push(s) },
  });
  const step = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 90); i++) {
      if (!g.paused) g.time += 1 / 90;
      social.update(1 / 90);
    }
  };
  return { g, social, crowd, step, events };
}

test('resident profiles filter invalid records and retain previous encounters', () => {
  assert.deepEqual(socialState({ met: [0, -1, 8, 0, 1.2, '1', 50000], duets: {} }), {
    met: [0, 8],
    duets: [],
    delivered: [],
  });
  const { g, social, crowd, step, events } = visit();
  assert(social.act('wave'));
  assert.equal(crowd[0]!.poseAction, 'wave');
  assert.equal(g.p.yaw, Math.PI / 2);
  assert(crowd[0]!.talkUntil > g.time);
  assert.deepEqual(g.save.social.met, [0]);
  step(2);
  assert.equal(social.pose.action, 'idle');
  social.act('wave');
  assert.match(events.at(-1)!, /又见面/);
  assert.equal(g.save.cash, 1000);
  step(1);
  social.act('dance');
  assert.equal(crowd[0]!.poseAction, 'dance');
  g.p.speed = 1;
  step(0.1);
  assert.equal(social.pose.action, 'idle');
});

test('jumps charge, rise and land under gravity, crouching limits speed and pause freezes movement', () => {
  const { g, social, step } = visit();
  assert(social.act('jump'));
  assert.equal(jumpHeight(0), 0);
  step(0.45);
  assert(social.air > 0.59 && social.air < 0.61);
  assert(!social.act('jump'));
  assert(!social.act('rest'));
  const current = social.air;
  g.paused = true;
  step(4);
  assert.equal(social.air, current);
  g.paused = false;
  step(0.65);
  assert.equal(social.air, 0);
  assert.equal(social.pose.action, 'idle');
  social.act('crouch');
  assert(social.limit < 1.5);
  step(8);
  assert.equal(social.pose.action, 'crouch');
  social.act('crouch');
  assert.equal(social.limit, Infinity);
  social.act('rest');
  g.foot = false;
  step(0.1);
  assert.equal(social.pose.action, 'idle');
  assert(!social.act('wave'));
  g.foot = true;
  g.inside = 0;
  step(0.2);
  assert(!social.act('game'));
  assert(social.act('dance'));
});

test('the four-beat sequence requires the right order and cannot pay twice after a reload', () => {
  const { g, social, crowd, step } = visit();
  assert(social.act('game'));
  assert.match(social.hint, /第 1 拍/);
  for (let i = 0; i < 4; i++) {
    const requested = crowd[0]!.poseAction;
    assert(social.act(requested));
    step(1);
  }
  assert.equal(crowd[0]!.poseAction, 'cheer');
  assert.equal(g.save.cash, 1180);
  assert.deepEqual(g.save.social.duets, [0]);
  const again = visit(g.save.social);
  assert(again.social.act('game'));
  for (let i = 0; i < 4; i++) {
    again.social.act(again.crowd[0]!.poseAction);
    again.step(1);
  }
  assert.equal(again.g.save.cash, 1000);
});

test('the four-beat challenge handles mistakes, timeouts, voluntary exits and traffic hazards', () => {
  for (const cancel of ['miss', 'timeout', 'cancel', 'walk', 'alert']) {
    const { g, social, crowd, step } = visit();
    social.act('game');
    if (cancel === 'miss') {
      assert.equal(crowd[0]!.poseAction, 'wave');
      social.act('crouch');
      social.act('crouch');
    }
    if (cancel === 'timeout') step(5.2);
    if (cancel === 'cancel') social.act('cancel');
    if (cancel === 'walk') g.p.z = 15;
    if (cancel === 'alert') crowd[0]!.alert = 0.3;
    step(0.2);
    assert.doesNotMatch(social.hint, /第 1 拍/);
    assert.equal(g.save.cash, 1000);
    assert(crowd[0]!.talkUntil <= g.time);
  }
});

test('deliveries track the recipient without replacing story navigation and pay only nearby on foot', () => {
  const { g, social, crowd, step } = visit();
  const original = (g.goal = { x: 11, z: -118 });
  assert(social.act('favor'));
  assert.equal(social.target, crowd[1]);
  assert.equal(crowd[1]!.body.children.length, 1);
  assert(!social.act('favor'));
  crowd[1]!.z += 7;
  g.p.z = 40;
  g.foot = false;
  step(1);
  assert(!social.act('favor'));
  assert.equal(social.target.z, 40);
  g.foot = true;
  step(0.2);
  assert.match(social.hint, /交给/);
  assert.equal(crowd[1]!.poseAction, 'wave');
  assert(social.act('wave'));
  assert.equal(social.target, null);
  assert.equal(crowd[1]!.body.children.length, 0);
  assert.equal(g.save.cash, 1280);
  assert.deepEqual(g.save.social.delivered, [0]);
  assert.equal(g.goal, original);
  g.p.z = 0;
  assert(!social.act('favor'));
  g.p.z = 40;
  assert(social.act('favor'));
  social.act('cancel');
  assert.equal(social.target, null);
  assert.equal(g.save.cash, 1280);
});

test('skins share geometry but not skeletons and animation changes preserve limb and ground contact', () => {
  const first = makePerson(),
    second = makePerson();
  const skin = first.children[0] as T.SkinnedMesh,
    peer = second.children[0];
  assert(skin instanceof T.SkinnedMesh && peer instanceof T.SkinnedMesh);
  assert.equal(skin.geometry, peer.geometry);
  assert.notEqual(skin.skeleton, peer.skeleton);
  const bone = (name: string) => skin.skeleton.getBoneByName(name)!;
  const vertex = new T.Vector3();
  function floor(name: string) {
    let low = Infinity;
    const index = skin.geometry.attributes.skinIndex!;
    for (let i = 0; i < index.count; i++) {
      if (skin.skeleton.bones[index.getX(i)]!.name !== name) continue;
      low = Math.min(low, skin.getVertexPosition(i, vertex).y);
    }
    return low;
  }
  function play(action: string, length: number, speed = 0) {
    for (let i = 0; i < length; i++) first.userData.update(1 / 60, speed, i / 60, { action, t: i / 60 });
    first.updateMatrixWorld(true);
    assert(skin.skeleton.bones.every((b: T.Bone) => b.matrixWorld.elements.every(Number.isFinite)));
  }
  play('wave', 60);
  assert(bone('wristR').getWorldPosition(vertex).y > 1.56);
  assert(peer.skeleton.getBoneByName('wristR')!.getWorldPosition(vertex).y < 1);
  play('jump', 28);
  assert(floor('footL') > 0.57 && floor('footR') > 0.57);
  play('crouch', 100);
  assert(bone('hips').position.y < 0.64);
  assert(Math.abs(floor('footL')) < 0.003);
  play('rest', 150);
  assert(bone('hips').position.y < 0.13);
  assert(Math.abs(floor('wristR')) < 0.042);
  play('dance', 120);
  play('cheer', 90);
  play('idle', 90, 6.9);
  play('idle', 90);
  assert(Math.abs(floor('footL')) < 0.003 && Math.abs(floor('footR')) < 0.003);
});
