import { test, expect, vi, afterEach } from 'vitest';
import { gameFixture, savedSession } from '../fixtures/game.ts';
import { fresh, vehicle, startRun } from '../../modules/simulation/sim.ts';
import { stateOf, episodes } from '../../modules/simulation/plot.ts';
import { streets, lanternSave, routes, type Journal } from '../../modules/simulation/lantern.ts';
import { fieldGuide } from '../../apps/game/gameplay/lantern.ts';
import { setLocale } from '../../apps/game/ui/locale.ts';

// Mount the actual notebook and its handlers without simulating WebGL or
// a network. The offline browser suite checks the same controls on the page.
function mount(log: Partial<Journal> = {}) {
  class Node {
    id = '';
    textContent = '';
    className = '';
    dataset = {};
    classList = { add: vi.fn(), remove: vi.fn() };
    children: Node[] = [];
    onclick = () => {};
    focus = vi.fn();
    remove = vi.fn();
    close = vi.fn();
    showModal = vi.fn();
    before = vi.fn();
    setAttribute = vi.fn();
    append(...children: Node[]) {
      this.children.push(...children);
    }
    replaceChildren() {
      this.children = [];
    }
    querySelector(selector: string) {
      return this.children.find((el) => '.' + el.className === selector);
    }
  }
  const root = new Node();
  const nodes = new Map<string, Node>();
  const node = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, new Node());
    return nodes.get(id)!;
  };
  vi.stubGlobal('document', { createElement: () => new Node(), getElementById: node });
  const car = vehicle(),
    save = savedSession(fresh());
  save.story = stateOf({ chapter: 1, active: false });
  save.lantern = lanternSave(log);
  const g = gameFixture({
    save,
    car,
    p: car,
    run: startRun(-1),
    foot: false,
    inside: null,
    heat: 0,
    chapter: null,
    goal: null,
  });
  const network = { busy: false };
  const room = { spot: { x: 0, z: 0 }, exit: { x: 0, z: 7.6 } };
  Object.assign(g, {
    network,
    social: { target: null },
    story: {
      deactivate() {
        g.chapter = null;
      },
      room: () => room,
      sync: vi.fn(),
      go(i: number) {
        g.inside = i;
        g.foot = true;
        g.p = vehicle(0, 0);
      },
    },
  });
  const store = vi.fn();
  const halt = vi.fn();
  const audio = { cue: vi.fn(), stopSignal: vi.fn() };
  const guide = fieldGuide(g, {
    persist: store,
    place: (p) => {
      g.inside = null;
      g.p = vehicle(p.x, p.z);
      g.foot = false;
    },
    toast: vi.fn(),
    halt,
    clear: vi.fn(),
    audio,
  });
  const tick = (dt = 0.3) => {
    g.action = null;
    guide.update(dt, true);
  };
  function button(id: string) {
    const b = node('answers').children.find((el) => el.id === 'case-' + id);
    expect(b, 'missing ' + id).toBeTruthy();
    return b!;
  }
  const click = (id: string) => button(id).onclick();
  function travel(id: string) {
    root.replaceChildren();
    guide.menu(root as unknown as HTMLElement, vi.fn(), true);
    const row = root.children[0]!.children.find((el) => el.id === 'notes-go-' + id);
    expect(row).toBeDefined();
    row!.onclick();
    tick();
  }
  return { g, network, guide, log: g.save.lantern!, tick, button, click, travel, store, halt, node, audio };
}
test('the two messages can be compared in either order and stop on exit', () => {
  const { travel, guide, click, node, audio, store } = mount();
  travel('desk');
  expect(guide.interact()).toBe(true);
  click('compare');
  expect(audio.cue.mock.calls).toEqual([['rain'], ['hoist']]);
  click('rain');
  click('hear');
  expect(audio.cue.mock.calls.slice(2)).toEqual([['rain'], ['hoist']]);
  setLocale('en');
  expect(audio.stopSignal).toHaveBeenCalledTimes(1);
  expect(node('sentence').textContent).toContain('crane');
  click('rain');
  node('talkClose').onclick();
  expect(audio.stopSignal).toHaveBeenCalledTimes(2);
  setLocale('zh-CN');
  expect(audio.stopSignal).toHaveBeenCalledTimes(2);
  expect(store).not.toHaveBeenCalled();
});

test('a dock inspection is optional, local and only records one confirmed handover', () => {
  const { g, travel, guide, click, button, node, tick, store, log } = mount({ trail: ['desk'] });
  travel('port');
  expect(guide.interact()).toBe(false);
  g.foot = true;
  tick();
  expect(guide.interact()).toBe(true);
  const panel = () => node('answers').children.map((b) => b.id);
  expect(panel()).not.toContain('case-hint');
  click('booth04');
  click('booth09');
  expect(panel()).not.toContain('case-hint');
  click('chart');
  click('hint');
  click('chart');
  node('talkClose').onclick();
  expect(store).not.toHaveBeenCalled();
  expect(log.trail).toEqual(['desk']);
  expect(guide.interact()).toBe(true);
  expect(panel()).not.toContain('case-hint');
  const check = button('booth07');
  check.onclick();
  check.onclick();
  click('close');
  expect(log.trail).toEqual(['desk', 'port']);
  expect(store).toHaveBeenCalledTimes(1);
  expect(guide.interact()).toBe(false);
});

test('the dockside counter is reachable on foot without extending into the opposite block', () => {
  const { travel, guide, g, tick, node, store } = mount({ trail: ['desk'] });
  travel('port');
  // Travel parks 3.6 metres off the route. Check the radial boundary
  // independently from that lateral offset.
  g.p.x = streets.port.x;
  for (const dz of [70, 25, -32, 5]) {
    g.p.z = streets.port.z + dz;
    tick();
    expect(guide.objective()?.detail).toMatch(Math.abs(dz) > 25 ? /吊机|crane/ : /停稳|Pull over/);
    expect(guide.interact()).toBe(false);
  }
  g.p.z = streets.port.z;
  g.foot = true;
  for (const dx of [-10, -12, -5, 5, 11, -23]) {
    g.p.x = streets.port.x + dx;
    tick();
    const accepted = guide.interact();
    expect(accepted, String(dx)).toBe(dx >= -12 && dx <= 5);
    if (accepted) node('talkClose').onclick();
  }
  expect(store).not.toHaveBeenCalled();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test('the first correct booth choice records the handover once without a hint or a chart', () => {
  const { g, travel, guide, button, tick, store, log } = mount({ trail: ['desk'] });
  travel('port');
  g.foot = true;
  tick();
  expect(guide.interact()).toBe(true);
  const handover = button('booth07');
  handover.onclick();
  handover.onclick();
  expect(log.trail).toEqual(['desk', 'port']);
  expect(store).toHaveBeenCalledTimes(1);
});

test('a join during preview cancels the write and restores the old result if the join fails', () => {
  const { travel, guide, click, store, log, network, audio, g } = mount({
    trail: routes[0].slice(0, 5),
    reply: 'message',
  });
  travel('answer');
  expect(guide.interact()).toBe(true);
  click('crew');
  click('porch');
  network.busy = true;
  click('confirm');
  expect(g.dialogue).toBe(false);
  expect(guide.reply).toBeNull();
  expect(store).not.toHaveBeenCalled();
  expect(audio.cue).not.toHaveBeenCalled();
  network.busy = false;
  expect(guide.reply).toBe('message');
  expect(log.trail).toEqual(routes[0].slice(0, 5));
});

for (const reply of ['message', 'porch'] as const) {
  test('only a confirmed ' + reply + ' replaces the previous hotel reply', () => {
    const previous = reply === 'message' ? 'porch' : 'message';
    const { travel, guide, click, node, store, log, network, audio, halt, tick } = mount({
      trail: routes[0].slice(0, 5),
      reply: previous,
    });
    setLocale('zh-CN');
    travel('answer');
    const preview = () => {
      expect(guide.interact()).toBe(true);
      click('crew');
      click(reply);
      return node('sentence').textContent;
    };
    const intent = preview();
    click('back');
    node('talkClose').onclick();
    expect(log.reply).toBe(previous);
    expect(store).not.toHaveBeenCalled();
    expect(preview()).toBe(intent);
    // The backdrop is paused. Only confirmation should request a new desk frame.
    halt.mockClear();
    click('confirm');
    expect(halt).toHaveBeenCalledTimes(1);
    expect(node('sentence').textContent).not.toBe(intent);
    expect(guide.reply).toBe(reply);
    expect(log.reply).toBe(reply);
    const saved = structuredClone(log);
    const cue = reply === 'porch' ? 'pulse' : 'recorder';
    expect(audio.cue).toHaveBeenLastCalledWith(cue);
    click('again');
    expect(audio.cue).toHaveBeenCalledTimes(2);
    expect(halt).toHaveBeenCalledTimes(1);
    expect(audio.cue).toHaveBeenLastCalledWith(cue);
    setLocale('en');
    expect(node('sentence').textContent).toContain(reply === 'porch' ? 'short' : 'Tonight');
    click('close');
    network.busy = true;
    tick();
    expect(guide.reply).toBeNull();
    expect(guide.interact()).toBe(false);
    network.busy = false;
    tick();
    expect(guide.reply).toBe(reply);
    expect(guide.interact()).toBe(true);
    expect(audio.cue).toHaveBeenCalledTimes(3);
    click('close');
    expect(log).toEqual(saved);
    expect(store).toHaveBeenCalledTimes(1);
    setLocale('auto');
  });
}
test('a failed save keeps the reply in this session without claiming it was saved', () => {
  const { g, travel, guide, click, node, store } = mount({ trail: routes[0].slice(0, 5) });
  travel('answer');
  expect(guide.interact()).toBe(true);
  click('crew');
  click('message');
  store.mockImplementationOnce(() => {
    g.saveError = true;
  });
  setLocale('zh-CN');
  click('confirm');
  expect(node('speakerName').textContent).toBe('未保存');
  expect(guide.reply).toBe('message');
  setLocale('en');
  click('again');
  expect(node('speakerName').textContent).toBe('Not saved');
  expect(store).toHaveBeenCalledTimes(1);
  click('close');
  setLocale('auto');
});

for (const route of routes)
  for (const reply of ['message', 'porch'] as const) {
    test('restore each checkpoint with ' + route[2] + ' first and ' + reply, () => {
      let log = lanternSave();
      for (const stop of route) {
        const app = mount(JSON.parse(JSON.stringify(log)));
        const { guide, g, travel, tick, click, store, node } = app;
        travel(stop);
        if (g.inside === null) {
          expect(guide.interact()).toBe(false);
          g.foot = true;
        }
        tick();
        expect(guide.objective()?.name).toBeTruthy();
        expect(guide.interact()).toBe(true);
        node('talkClose').onclick();
        expect(app.log).toEqual(log);
        expect(guide.interact()).toBe(true);
        switch (stop) {
          case 'desk':
            click('compare');
            click('hint');
            click('even');
            click('long');
            click('hear');
            click('match');
            break;
          case 'port':
            click('booth04');
            click('booth09');
            click('booth07');
            click(route[2]);
            expect(guide.focus).toBe(route[2]);
            break;
          case 'airport':
            if (route[2] === 'airport') click('tag0');
            click('tag1');
            click('tag3');
            break;
          case 'towers':
            click('read');
            click('←');
            click('→');
            click('align');
            click('read');
            if (route[2] === 'towers') click('frame');
            click('frame');
            click('read');
            break;
          case 'gallery':
            click('overlap');
            click('swap');
            setLocale('en');
            expect(node('sentence').textContent).toContain('AP');
            setLocale('zh-CN');
            expect(node('sentence').textContent).toContain('原件');
            setLocale('auto');
            click('overlap');
            click('earlier');
            for (let i = 0; i < 4; i++) click('later');
            click('overlap');
            break;
          case 'answer': {
            click('pan');
            click('wen');
            click('crew');
            click('porch');
            click('back');
            click(reply);
            expect(app.log.reply).toBeNull();
            const old = app.button('confirm');
            old.onclick();
            old.onclick();
            expect(app.log.reply).toBe(reply);
            click('again');
            break;
          }
        }
        if (stop !== 'port') click('close');
        expect(store).toHaveBeenCalledTimes(1);
        expect(g.dialogue).toBe(false);
        expect(g.save.cash).toBe(fresh().cash);
        log = app.log;
      }
      const { travel, guide, click, store } = mount(log);
      travel('answer');
      expect(guide.interact()).toBe(true);
      click('close');
      expect(store).not.toHaveBeenCalled();
    });
  }
for (const id of ['wind', 'echo'] as const) {
  test(id + ' respects refusal, weather, room entry and the recorded result', () => {
    const { g, network, tick, guide, click, log, node, travel } = mount();
    g.p = vehicle(streets[id].x, streets[id].z);
    g.foot = true;
    g.save.weather = 0;
    g.save.night = id === 'echo';
    tick();
    expect(guide.objective()).toBeNull();
    g.save.night = !g.save.night;
    network.busy = true;
    tick();
    expect(guide.interact()).toBe(false);
    network.busy = false;
    tick();
    expect(guide.interact()).toBe(true);
    click('decline');
    tick(120);
    expect(guide.interact()).toBe(false);
    g.p.z += 120;
    tick();
    g.p.z -= 120;
    tick();
    expect(guide.interact()).toBe(true);
    click('accept');
    expect(log.accepted).toBe(id);
    g.save.night = !g.save.night;
    node('talkClose').onclick();
    guide.suspend();
    network.busy = true;
    tick();
    expect(g.goal).toBeNull();
    expect(guide.interact()).toBe(false);
    network.busy = false;
    travel(id);
    g.foot = true;
    tick();
    expect(guide.interact()).toBe(true);
    if (id === 'wind') {
      click('west0');
      click('east1');
      click('east0');
      click('east1');
    } else {
      click('hear');
      click('east');
      click('focus');
      click('west');
      click('west');
      click('focus');
    }
    click('close');
    expect(log.seen).toEqual([id]);
    tick();
    expect(guide.sign).toBe(id);
    expect(guide.interact()).toBe(false);
    travel(id);
    g.foot = true;
    tick();
    expect(guide.interact()).toBe(true);
    click('close');
    expect(log.accepted).toBeNull();
  });
}
test('adaptive prompts follow active controls and suspend on a connection attempt', () => {
  const { guide, g, network, tick } = mount();
  g.chapter = episodes[0]!;
  g.save.story = stateOf();
  g.goal = { x: -11, z: 35 };
  setLocale('en');
  tick();
  expect(guide.guidance()).toContain('Follow gold');
  g.p.z = 35;
  tick();
  expect(guide.guidance()).toContain('Get out');
  guide.miss();
  guide.miss();
  tick();
  expect(guide.guidance()).toContain('tap once');
  g.pad = true;
  g.car.speed = 12;
  tick();
  expect(guide.guidance()).toContain('LT');
  g.pad = false;
  g.touch = true;
  g.p.z += 90;
  tick();
  expect(guide.guidance()).toContain('↑');
  g.foot = true;
  tick();
  expect(guide.guidance()).toContain('Walk');
  guide.walked();
  expect(guide.greeting()).toBeTruthy();
  g.p = vehicle(-11, 35);
  tick();
  expect(guide.guidance()).toContain('Go inside');
  guide.drove();
  expect(guide.greeting()).toBeNull();
  guide.arrival();
  expect(guide.greeting()).toBeTruthy();
  g.inside = 0;
  g.p = vehicle(0, 6);
  tick();
  expect(guide.guidance()).toContain('reception');
  g.p.z = 0;
  tick();
  expect(guide.guidance()).toContain('Pan');
  network.busy = true;
  expect(guide.guidance()).toBe('');
  expect(guide.greeting()).toBeNull();
  setLocale('auto');
});
