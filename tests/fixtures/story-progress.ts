import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import type { Team } from '../../modules/room/team.ts';
import { episodes } from '../../modules/simulation/plot.ts';

// Polls deliver snapshots, not a history. A driver can start before the
// first snapshot of a driving chapter reaches every seat. Accept exactly
// that transition, never an arbitrary later revision, retry or checkpoint.
export function agreedStory(target: Team, seats: readonly (Team | null | undefined)[]) {
  const current = seats[0];
  if (!current || !seats.every((seat) => isDeepStrictEqual(seat, current))) return null;
  if (isDeepStrictEqual(current, target)) return current;
  if (target.kind || !episodes[target.chapter]?.path || target.start !== null || target.gate !== 0)
    return null;
  if (!Number.isFinite(current.start) || !current.driver) return null;
  const started = {
    ...target,
    rev: target.rev + 1,
    start: current.changed,
    changed: current.changed,
    driver: current.driver,
  };
  return isDeepStrictEqual(current, started) ? current : null;
}

// A short throttle press leaves the host stationary while SwiftShader
// completes 21 draws. The chase can legitimately catch the host after
// seven seconds of pressure. Check the referee's decisions in order.
export function assertChaseLaunch(entered: Team, decisions: readonly { op: unknown; team: Team }[]) {
  const [roll, retry] = decisions;
  assert.ok(roll && roll.op === 'roll' && roll.team.start !== null, 'Expected one accepted launch');
  assert.ok(episodes[entered.chapter]?.chase && entered.start === null);
  assert.deepEqual(agreedStory(entered, [roll.team]), roll.team);
  if (decisions.length === 1) return;
  assert.equal(decisions.length, 2);
  assert.ok(retry && retry.op === 'retry', 'Only a chase reset may follow the launch');
  const { changed } = retry.team;
  assert.ok(changed - roll.team.start >= 7000, 'Reset before seven seconds of chase pressure');
  assert.deepEqual(retry.team, {
    ...roll.team,
    rev: roll.team.rev + 1,
    changed,
    start: null,
    fail: roll.team.fail + 1,
  });
}
