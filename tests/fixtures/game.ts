import type { Game, SessionSave } from '../../apps/game/state.ts';
import type { Save } from '../../modules/simulation/sim.ts';
// Unit tests mount one subsystem at a time. The subsystem fills in its own state on startup.
type Subsystems = 'network' | 'city' | 'life' | 'social' | 'story';
export function gameFixture(
  initial: Partial<Omit<Game, Subsystems | 'save'>> & { save: Save; life?: Game['life'] },
) {
  return initial as Game;
}
export function savedSession(save: Save): SessionSave {
  return save as SessionSave;
}
