import { expect, test } from 'vitest';
import { combine, parseSeat, stages } from '../scenarios/field-results.ts';

function sample(seat: number) {
  return {
    format: 1,
    version: '1.0.0',
    batch: '0428',
    seat,
    host: 1,
    region: seat < 4 ? 1 : 2,
    carrier: (seat % 2) + 1,
    access: 'wifi',
    device: 'phone',
    language: seat < 4 ? 'en' : 'zh-CN',
    direct: false,
    independent: true,
    ending: 1,
    outcome: 'ok',
    successor: 2,
    marks:
      seat === 1
        ? [0, 5000, 9000, 21000, 21500, 23000, 60000, 63000]
        : [0, 5000, 9000, 17000, 19000, 21000, 21500, 23000, 60000, 63000],
    hidden: 0,
    offline: 0,
    online: 0,
  };
}

const round = () => [1, 2, 3, 4, 5, 6].map(sample);

test('field reports use local intervals and exclude the isolated host from election observations', () => {
  expect(stages(1, 1)).not.toContain('elected');
  const rows = round();
  rows[3]!.marks[3] = 18000;
  expect(combine(rows, '1.0.0')).toMatchObject({
    result: 'consistent',
    electionMs: 9000,
    recoveryMs: 2000,
    identityMs: 500,
    isolationMs: 12000,
  });
});

test('a missing, repeated or mixed seat cannot establish six independent observations', () => {
  const rows = round();
  for (const invalid of [
    rows.slice(1),
    [...rows.slice(1), rows[5]],
    [...rows.slice(1), { ...sample(1), batch: '0429' }],
  ]) {
    expect(() => combine(invalid, '1.0.0')).toThrow();
  }
  expect(() => combine(rows, '1.0.1')).toThrow();
  expect(
    combine(
      rows.map((r) => ({ ...r, carrier: 1 })),
      '1.0.0',
    ).result,
  ).toBe('incomplete');
  expect(
    combine(
      rows.map((r) => ({ ...r, independent: false })),
      '1.0.0',
    ).result,
  ).toBe('incomplete');
});

test('missing evidence, an interrupted test and disagreements are visible', () => {
  for (const [change, result] of [
    [{ outcome: 'unknown', marks: [] }, 'incomplete'],
    [{ marks: [0, 1000] }, 'incomplete'],
    [{ outcome: 'identity', marks: [] }, 'issue'],
    [{ ending: 2 }, 'issue'],
    [{ successor: 3 }, 'issue'],
  ] as const) {
    expect(combine([{ ...sample(1), ...change }, ...round().slice(1)], '1.0.0').result).toBe(result);
  }
});

test('field imports reject unexpected data and invalid timings without printing the input', () => {
  for (const change of [
    { note: 'private' },
    { carrier: 'unknown' },
    { seat: 7 },
    { marks: [0, 6, 4] },
    { marks: [0, -1] },
    { outcome: 'private' },
    { hidden: NaN },
    { successor: 1 },
  ]) {
    expect(() => parseSeat({ ...sample(1), ...change }, '1.0.0')).toThrow(/^Invalid seat record$/);
  }
});
