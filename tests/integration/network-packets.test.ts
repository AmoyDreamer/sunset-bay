import { expect, test } from 'vitest';
import { cloudReply, isPacket } from '../../apps/game/network/packets.ts';

test('ignore invalid replies before admitting a player or applying a room revision', () => {
  const joined = { t: 'joined', code: 'ABCDEF', id: 'test', token: 'temporary' };
  const room = { t: 'room', time: 12, players: [{ id: 'test' }] };
  expect(cloudReply({ joined, room })).toEqual({ joined, room });
  expect(isPacket({ ...joined, token: undefined })).toBe(true);
  for (const value of [
    null,
    {},
    { joined: { ...joined, id: null } },
    { room: { ...room, players: [null] } },
    { room: { ...room, team: { rev: 1 } } },
    { room: { ...room, seeds: { test: { session: 7 } } } },
    { room: { ...room, players: Array(7).fill({ id: 'test' }) } },
  ]) {
    expect(() => cloudReply(value)).toThrow();
  }
});

test('validate progress before indexing story routes and rendering room text', () => {
  const room = { t: 'room', time: 12, players: [{ id: 'test' }] };
  const relay = { chapter: 0, kind: 'relay', gate: 1, pads: [] };
  const grid = { ...relay, kind: 'grid', pads: [null, 'test'] };
  for (const team of [
    { chapter: 2, gate: 1 },
    { chapter: 6, gate: 0, ending: 1 },
    relay,
    grid,
    { ...relay, chapter: 6, gate: 5, elapsed: 11000 },
  ])
    expect(isPacket({ ...room, team })).toBe(true);
  for (const team of [
    { chapter: -1, gate: 0 },
    { chapter: 7, gate: 0 },
    { chapter: 6, gate: 0, ending: 2 },
    { chapter: 2, gate: 99 },
    { ...relay, kind: 'unknown' },
    { ...relay, gate: '1' },
    { ...relay, gate: 5 },
    { ...grid, pads: 'test' },
    { ...grid, start: 'late' },
    { ...grid, chapter: 6, elapsed: '00' },
  ])
    expect(isPacket({ ...room, team })).toBe(false);
  const race = { rows: [{ id: 'test', cp: 0, x: 4, ms: null }] };
  expect(isPacket({ ...room, race })).toBe(true);
  for (const rows of [undefined, [null], Array(7).fill(race.rows[0]), [{ ...race.rows[0], cp: -1 }]])
    expect(isPacket({ ...room, race: { rows } })).toBe(false);
});
