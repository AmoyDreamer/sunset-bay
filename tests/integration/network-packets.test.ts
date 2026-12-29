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
