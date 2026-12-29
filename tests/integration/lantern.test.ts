import { test, expect } from 'vitest';
import { fresh, loadGame } from '../../modules/simulation/sim.ts';
import {
  lanternSave,
  leads,
  record,
  restart,
  routes,
  opportunity,
  eligible,
  Assist,
  offers,
  firstExposure,
  tags,
  aligned,
} from '../../modules/simulation/lantern.ts';

for (const route of routes)
  for (const answer of ['message', 'porch'] as const) {
    test('investigate ' + route[2] + ' first, leave ' + answer + ' and revisit', () => {
      let log = lanternSave();
      expect(record(log, 'gallery')).toBe(false);
      expect(record(log, 'answer', answer)).toBe(false);
      for (const point of route) {
        expect(leads(log)).toContain(point);
        if (point === 'airport') expect(tags(log)).toHaveLength(route[2] === 'towers' ? 2 : 4);
        if (point === 'towers') expect(firstExposure(log)).toBe(route[2] === 'airport' ? 1 : 0);
        if (point === 'answer') expect(record(log, point)).toBe(false);
        expect(record(log, point, point === 'answer' ? answer : undefined)).toBe(true);
        expect(record(log, point, answer)).toBe(false);
        expect(lanternSave(JSON.parse(JSON.stringify(log)))).toEqual(log);
        log = lanternSave(log);
      }
      expect(leads(log)).toEqual([]);
      expect(log.reply).toBe(answer);
      restart(log);
      expect(log.reply).toBe(answer);
      expect(leads(log)).toEqual(['desk']);
    });
  }
test('invalid case notes cannot overwrite the original save or grant progress', () => {
  const base = { ...fresh(), story: { chapter: 6, badges: [0, 1] }, tapes: [0, 5], cash: 919 };
  for (const data of [
    null,
    {},
    4,
    { trail: ['port'] },
    { trail: ['desk', 'desk'] },
    { trail: routes[0], reply: 'invalid' },
    { trail: 'bad', seen: 12 },
  ]) {
    const loaded = loadGame({ getItem: () => JSON.stringify({ ...base, lantern: data }) });
    expect(loaded).toMatchObject(base);
    expect(lanternSave(data)).toEqual(lanternSave());
  }
  expect(aligned(-1, 1)).toBe(true);
  expect(aligned(2, 0)).toBe(false);
});
for (const id of ['wind', 'echo'] as const) {
  test(id + ' offer is local, optional, persists on acceptance and never farms a reward', () => {
    const log = lanternSave(),
      gate = offers();
    const weather = id === 'wind' ? 2 : 0;
    expect(eligible(id, false, weather)).toBe(true);
    expect(eligible(id, true, 0)).toBe(id === 'wind');
    expect(eligible(id, false, 1)).toBe(id === 'echo');
    expect(opportunity(gate, log, id, 0, false)).toBe(false);
    expect(opportunity(gate, log, id, 1, true)).toBe(true);
    gate.decline(id, 2);
    expect(opportunity(gate, log, id, 123, true)).toBe(false);
    gate.leave(id);
    expect(opportunity(gate, log, id, 121, true)).toBe(false);
    expect(opportunity(gate, log, id, 122, true)).toBe(true);
    log.accepted = id;
    expect(opportunity(gate, log, id, 300, false)).toBe(false);
    expect(lanternSave(log).accepted).toBe(id);
    expect(record(log, id)).toBe(true);
    expect(record(log, id)).toBe(false);
    expect(lanternSave(log).seen).toEqual([id]);
    expect(opportunity(gate, log, id, 301, true)).toBe(false);
  });
}
test('hints count active time and repeated failed interactions per action', () => {
  const help = new Assist();
  expect(help.tick('drive', 19)).toBe(false);
  expect(help.tick('drive', 0)).toBe(false);
  expect(help.tick('drive', 1)).toBe(true);
  expect(help.tick('walk', 0)).toBe(false);
  help.miss();
  expect(help.tick('walk', 0)).toBe(false);
  help.miss();
  expect(help.tick('walk', 0)).toBe(true);
  expect(help.tick('', 0)).toBe(false);
});
