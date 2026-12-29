import type { PadDevice, PadState } from './pad.ts';
interface Active {
  device: PadDevice;
  state: PadState;
  index: number;
  id: string | undefined;
  same: boolean;
  rank: number;
}
import { readPad, rumble, stopRumble } from './pad.ts';

// Browsers can return fresh objects on every poll, and leave holes on disconnect.
// Prefer the current driver in a tie. Tiny drift should not lock out a second pad.
function select(devices: ArrayLike<PadDevice | null>, current: Active | null): Active | null {
  let best: Active | null = null;
  for (let i = 0; i < devices.length; i++) {
    try {
      const device = devices[i];
      const state = readPad(device);
      if (!device || !state) continue;
      const index = device.index ?? i;
      const id = device.id;
      const same = current?.index === index && current.id === id;
      let activity = 0;
      for (const value of Object.values(state)) {
        if (Math.abs(Number(value)) > 0.08) {
          activity = 2;
          break;
        }
        if (value) activity = 1;
      }
      const rank = activity * 2 + Number(same);
      if (!best || rank > best.rank) best = { device, state, index, id, same, rank };
      if (rank === 5) break;
    } catch {
      // A stale device getter must not mask the rest of the list.
    }
  }
  return best;
}

export function createPadInput() {
  let current: Active | null = null,
    previous: PadState | null | undefined = null,
    interrupted = false,
    vibrating: PadDevice | null = null;

  function stop() {
    if (vibrating) stopRumble(vibrating);
    vibrating = null;
  }

  function poll(source?: { getGamepads?(): ArrayLike<PadDevice | null> } | null) {
    let next = null;
    try {
      next = select(source?.getGamepads?.() ?? [], current);
    } catch {
      // SecurityError in a restricted document, or access revoked mid-session.
    }
    if (!next?.same) stop();
    // On focus/permission recovery a held button isn't a new press.
    previous = next?.same ? current?.state : interrupted ? next?.state : null;
    if (next) interrupted = false;
    else if (current) interrupted = true;
    current = next;
    return current?.state ?? null;
  }

  return {
    poll,
    stop,
    get device() {
      return current?.device ?? null;
    },
    edge: (field: keyof PadState) => !!current?.state[field] && !previous?.[field],
    hit(strength: number) {
      if (!current) return;
      vibrating = current.device;
      rumble(current.device, strength);
    },
  };
}
