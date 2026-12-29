import assert from 'node:assert/strict';
import { cleanState } from '../../modules/protocol/protocol.ts';
import type { Incoming, State } from '../../apps/game/network/packets.ts';
export function sampleState(fields: Partial<State> = {}): State {
  const car = { x: -180, z: 45, yaw: 0 };
  const state = cleanState({
    ...car,
    car,
    speed: 0,
    foot: false,
    inside: null,
    model: 0,
    paint: 0,
    ...fields,
  });
  assert(state);
  return state;
}
export function expectMessage<T extends Incoming['t']>(
  message: Incoming | undefined,
  kind: T,
): Extract<Incoming, { t: T }> {
  assert.equal(message?.t, kind);
  return message as Extract<Incoming, { t: T }>;
}
