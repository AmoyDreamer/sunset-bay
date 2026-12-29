import type { RaceRow } from '../../modules/protocol/protocol.ts';
// Source: a 5.0 Chrome sprint, second lane with nitro. Time is in milliseconds
// relative to the last sample at rest, followed by x, z and speed (SI).
// No invitation, player name, server ticket or network address is recorded.
import samples from './sprint.json' with { type: 'json' };
import { raceSample } from '../../modules/protocol/protocol.ts';
import assert from 'node:assert/strict';

function run(seed: number, dropped: number, spread: number) {
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const arrivals = (samples as [number, number, number, number][])
    .map(([dt, x, z, speed]) => ({
      time: dt + 250 + Math.round(random() * spread),
      p: { x, z, speed, stamp: dt + 1, inside: null, foot: false },
    }))
    .filter(() => random() >= dropped)
    .sort((a, b) => a.time - b.time);
  const row: RaceRow = { id: 'lane2', cp: 0, ms: null, dnf: false };
  const room = { race: { start: 0, end: 45000, rows: [row] } };
  const player = { id: row.id, sample: { x: 1, z: 45, time: 0, stamp: 0, credit: 10 } };
  // The hosted room rejects stale writes before the race judge sees them.
  for (const { time, p } of arrivals) {
    if (p.stamp <= player.sample.stamp) continue;
    raceSample(room, player, p, time);
    if (row.dnf || row.ms != null) break;
  }
  return row;
}
assert.ok(run(1, 0, 0).ms! > 0);
for (const [dropped, spread, minimum] of [
  [0.05, 300, 999],
  [0.12, 600, 990],
] as const) {
  let finished = 0,
    rejected = 0;
  for (let i = 1; i <= 1000; i++) {
    const r = run(i, dropped, spread);
    if (r.ms != null) finished++;
    else if (r.dnf) rejected++;
  }
  console.log({ dropped, spread, finished, rejected, missing: 1000 - finished - rejected });
  assert.equal(1000 - finished - rejected, 0, 'Every sprint must finish or be rejected');
  assert.ok(finished >= minimum, `Sprint regression at ${spread} ms jitter: ${finished}/1000 < ${minimum}`);
}
