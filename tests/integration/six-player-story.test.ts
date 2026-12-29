import type { Session } from '../../apps/game/network/packets.ts';
type Player = Session & { id: string; name: string };
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { episodes } from '../../modules/simulation/plot.ts';
import { handle } from '../../apps/worker/worker.ts';
import { database } from '../fixtures/room-db.ts';

function position({ x = 0, z = 0 } = {}, foot = false, inside: number | null = null) {
  return { x, z, yaw: 0, foot, inside, speed: 0, model: 0, paint: 0, car: { x, z, yaw: 0 } };
}

for (const ending of [0, 1]) {
  test('six-player story survives delayed retries, handovers and conflicting ending ' + ending, async () => {
    const db = database();
    let now = 100_000;
    const send = ({ code, token }: Session, command = {}) =>
      handle(db, { code, token, t: 'sync', ...command }, now);
    const players: Player[] = [];
    async function join(name: string) {
      const { joined } = await handle(db, { t: 'join', name, code: players[0]?.code || '' }, ++now);
      assert.ok(joined);
      players.push({ ...joined, name });
    }
    for (const name of ['岚', 'Riley', '林', 'Kai', '黎', 'Ava']) await join(name);
    const [host, successor] = players;

    async function start() {
      await Promise.all(players.slice(1).map((p) => send(p, { t: 'ready', value: true })));
      const { room } = await send(players[0]!, { t: 'team', op: 'start' });
      assert.equal(room!.players.length, 6);
      assert.ok(room!.players.every((p) => p.online && !p.ready));
      assert.equal(room!.team!.rev, 1);
      assert.equal(room!.team!.chapter, 0);
      return room!.team;
    }
    let team = await start();
    const run = team!.id;
    async function converge(online = players) {
      const replies = await Promise.all(online.map((p) => send(p)));
      for (const { room } of replies) {
        assert.deepEqual(room!.team, team, 'each member must see the same committed revision');
        assert.equal(room!.host, online[0]!.id);
        assert.deepEqual(
          room!.players.filter((p) => p.online).map((p) => p.id),
          online.map((p) => p.id),
        );
      }
    }

    // All contenders read the same revision before the first database batch
    // commits. Deliver a duplicate after the winner's acknowledgement was lost.
    async function compete(fields: object, chapter: number, gate: number, online = players) {
      const command = { t: 'team', run, rev: team!.rev, ...fields };
      // Vary arrival order so all six seats, not just the host, take a turn.
      const offset = team!.rev % online.length;
      const order = [...online.slice(offset), ...online.slice(0, offset)];
      const replies = await Promise.all(order.map((p) => send(p, command)));
      const winner = replies[0]!.room!.team;
      assert.equal(winner!.id, run);
      assert.equal(winner!.rev, team!.rev + 1, 'one objective must consume exactly one revision');
      assert.equal(winner!.chapter, chapter);
      assert.equal(winner!.gate, gate);
      assert.equal(winner!.changed, now);
      assert.equal(winner!.driver, order[0]!.name);
      for (const reply of replies) assert.deepEqual(reply.room!.team, winner);
      team = winner;
      now += 3200;
      const retry = await send(order[0]!, command);
      assert.deepEqual(retry.room!.team, team, 'a delayed duplicate cannot advance or reset the timer');
      await converge(online);
    }

    for (const [chapter, e] of episodes.slice(0, -1).entries()) {
      assert.equal(team!.chapter, chapter);
      if (!e.path) {
        await compete({ op: 'scene', p: position(e.point, true, e.venue! ?? null) }, chapter + 1, 0);
        continue;
      }
      await compete({ op: 'roll', p: position(e.start) }, chapter, 0);
      const startTime = team!.start;
      assert.equal(startTime, team!.changed);
      for (const [index, point] of e.path.entries()) {
        const gate = { op: 'gate', index, p: position(point) };
        const last: boolean = index === e.path.length - 1;
        if (chapter === 2 && index === 1) {
          // Stop only the host's heartbeats. Their reservation is still valid.
          const online = players.slice(1);
          for (let i = 0; i < 2; i++) {
            now += 4400;
            await Promise.all(online.map((p) => send(p)));
          }
          await converge(online);
          const delayed = { t: 'team', run, rev: team!.rev, ...gate };
          assert.ok((await send(host!, delayed)).error, 'an offline seat cannot claim the next gate');
          await compete(gate, chapter, index + 1, online);
          const resumed = await send(host!, { t: 'join' });
          assert.equal(resumed.joined!.id, host!.id);
          assert.deepEqual(resumed.room!.team, team);
          assert.equal(resumed.room!.host, successor!.id, 'returning must not trigger a second handover');
          players.push(players.shift()!);
          assert.ok((await send(host!, { t: 'team', op: 'stop', run })).error);
          assert.deepEqual((await send(host!, delayed)).room!.team, team);
          await converge();
        } else {
          await compete(gate, last ? chapter + 1 : chapter, last ? 0 : index + 1);
        }
        assert.equal(team!.start, last ? null : startTime);
      }
    }

    assert.equal(team!.chapter, 5);
    assert.equal(team!.rev, 15, 'start, three scenes, two driving starts and nine gates');
    const choice = { t: 'team', run, rev: team!.rev, op: 'scene', p: position({}, true, episodes[5]!.venue) };
    const oldChoice = { ...choice, choice: 1 - ending };
    // The former host's choice has read the roster, but has not committed
    // yet when leave removes the seat. The original revision must survive.
    const [lateReply, exit] = await Promise.all([send(host!, oldChoice), send(host!, { t: 'leave' })]);
    assert.ok(exit.left);
    assert.ok(lateReply.expired && !lateReply.room, 'the former seat cannot receive a fresh roster');
    assert.equal(players.pop()!.id, host!.id);
    await join('安');
    await converge();
    assert.ok((await send(host!, oldChoice)).expired, 'the former host cannot vote from a released seat');

    // The first valid final choice wins. The other five disagree and retry.
    const [first, ...others] = await Promise.all(
      players.map((p) => send(p, p === successor ? { ...choice, choice: ending } : oldChoice)),
    );
    team = first!.room!.team;
    assert.equal(team!.id, run);
    assert.equal(team!.rev, 16);
    assert.equal(team!.chapter, 6);
    assert.equal(team!.driver, successor!.name);
    assert.equal(team!.ending, ending);
    for (const reply of others) assert.deepEqual(reply.room!.team, team);
    now += 5300;
    for (const player of players.slice(1)) assert.ok((await send(player, oldChoice)).error);
    await converge();

    team = await start();
    assert.notEqual(team!.id, run);
    assert.equal(team!.ending, null);
    assert.ok((await send(successor!, oldChoice)).error);
    await converge();
  });
}
