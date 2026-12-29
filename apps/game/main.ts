import { fieldMeter } from './field.ts';
import { StreetView } from './render/streetView.ts';
import type { Game, SessionSave } from './state.ts';
import type { Point, Position } from '../../modules/simulation/sim.ts';
import type { PadState } from './input/pad.ts';
import { element as $ } from './ui/elements.ts';
import { t, onLocaleChange } from './ui/locale.ts';
import { initShell } from './ui/shell.ts';
import { paintProbe } from './render/reflections.ts';
import { frameQueue } from './render/frameQueue.ts';
import {
  directViewport,
  fitBuffer,
  renderBudget,
  rendererBackend,
  softwareRenderer,
} from './render/renderBudget.ts';
import { cityLink } from './network/cityLink.ts';
import { buildExpansion } from './render/expansion.ts';
import { simulationClock } from './gameplay/simulationClock.ts';
import { makeSocial } from './gameplay/social.ts';
import * as T from 'three';
import { makeLens } from './render/lens.ts';
import { drivingKeys } from './input/drivingKeys.ts';
import { createPadInput } from './input/padInput.ts';
import { tireFeedback } from './tireFeedback.ts';
import { fieldGuide } from './gameplay/lantern.ts';
import { booth } from '../../modules/simulation/lantern.ts';
import { campaign } from './gameplay/story.ts';
import { makeNetwork, tagSprite } from './network/network.ts';
import { signal } from './gameplay/life.ts';
import { buildCity } from './render/buildings.ts';
import { buildCoast } from './render/coast.ts';
import { makeCar } from './render/cars.ts';
import { makePerson } from './render/people.ts';
import { horizon, streets } from './render/world.ts';
import { level, streetLife, markers, trails } from './gameplay/life.ts';
import { dashboard, instruments } from './ui/hud.ts';
import { menu, money, radio } from './ui/menu.ts';
import { makeEffects } from './render/effects.ts';
import { sound } from './audio.ts';
import {
  advance,
  canArrest,
  tapes,
  cars,
  clamp,
  damp,
  dist,
  drive,
  fresh,
  grid,
  loadGame,
  missions,
  paints,
  recoveryPoint,
  resolve,
  startRun,
  vehicle,
  wrap,
} from '../../modules/simulation/sim.ts';

declare const BAY_FIELD_BUILD: string;
const pi = Math.PI;
initShell();
async function launch() {
  const renderer = new T.WebGLRenderer({
    canvas: $('world'),
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  // First use can query three driver logs per program synchronously.
  // Keep diagnostics in Vite and audit linked programs in the browser tests.
  renderer.debug.checkShaderErrors = !import.meta.env.PROD;
  // Read the driver name before the sky's environment filter queues GPU work.
  const gl = renderer.getContext();
  const software = softwareRenderer(gl);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(55, 1, 0.075, 1800);
  const loader = new T.TextureLoader();
  [scene.userData.skyPhoto, scene.userData.paving] = await Promise.all(
    ['BAY_SKY_TEXTURE', 'BAY_ROAD_TEXTURE'].map(async (src) => {
      const t = await loader.loadAsync(src);
      t.colorSpace = T.SRGBColorSpace;
      return t;
    }),
  );
  const sky = horizon(scene, renderer),
    street = streets(scene),
    city = buildCity(scene),
    extra = buildExpansion(scene),
    coast = buildCoast(scene);
  const nearby = grid([...extra.colliders, ...city.colliders, ...coast.colliders, ...street]);
  let save: SessionSave,
    saveError = false;
  try {
    save = loadGame(localStorage) as SessionSave;
  } catch {
    save = fresh() as SessionSave;
    saveError = true;
  }
  const fx = makeEffects(scene, !software),
    life = streetLife(scene),
    people = makePerson(),
    mark = markers(scene, save),
    drawTracks = trails(scene),
    hud = dashboard(),
    audio = sound(save);
  scene.add(people);
  people.visible = false;
  const car = vehicle(),
    person = vehicle(),
    controls = drivingKeys(),
    keys = controls.keys;
  const g = {
    car,
    p: car,
    save,
    saveError,
    touch: matchMedia('(pointer: coarse)').matches,
    life,
    foot: false,
    ride: null,
    cameraMode: 0,
    cameraYaw: 0.287,
    paused: false,
    time: 0,
    run: startRun(-1),
    goal: null,
    shake: 0,
    heat: 0,
    hunting: false,
    tipsUntil: 5,
    messageUntil: 0,
  } as Game;
  let hero: ReturnType<typeof makeCar>,
    orbit: { x: number; y: number; id: number } | null = null,
    pitchOffset = 0,
    waitCam = 0,
    zoom = 0,
    started = false,
    hitUntil = 0,
    range = Infinity,
    followY = 0;
  let lastDraw = 0,
    drawPaused = true,
    resizePending = false,
    night = +save.night,
    photo = false,
    photoY = 0,
    priorCamera: { yaw: number; zoom: number; pitch: number };
  const garage = new Map<string, ReturnType<typeof makeCar>>();
  const streetView = new StreetView(software);
  const fenced = software && 'fenceSync' in gl;
  const field = BAY_FIELD_BUILD ? fieldMeter(g, BAY_FIELD_BUILD, gl, rendererBackend(gl)) : undefined;
  const queue = fenced ? frameQueue(gl, field?.completed) : null;
  let preparation = queue;
  const budget = renderBudget(save.quality, software, () => {
    if (!('fenceSync' in gl)) return;
    preparation ??= frameQueue(gl);
    void preparation.prepareDirect(renderer, g.roomScene || scene, camera).catch(() => {
      console.warn('Direct shader preparation failed. Falling back to on-demand compilation.');
    });
  });
  const lens = makeLens(renderer, scene);
  const probe = paintProbe(renderer, scene);
  // Outdoor transforms are sampled once per world frame. The paint probe,
  // reflected street and main camera all see that same pose. Interiors
  // have their own scene and keep Three's automatic updates.
  scene.matrixWorldAutoUpdate = false;
  if (![0, 1, 2].includes(save.weather)) save.weather = 1;
  let wet = [0, 0.68, 1][save.weather]!,
    rain = +(save.weather === 2);
  const controller = createPadInput();
  const canLaunch = () =>
    g.team && !g.paused && !document.hidden && !g.foot && !g.ride && budget.compact(photo);
  const simulation = simulationClock({
    tick,
    paused: () => g.paused,
    fallback: () => !document.hidden && (!!g.network?.code || budget.compact()),
    responsive: () => budget.compact() && !g.foot && !g.ride,
    indicate() {
      instruments(g);
      // Let input, the dial and room traffic run before a heavy street draw.
      // A regular frame can consume the launch or a deferred request first.
      if (queue && canLaunch() && queue.launchReady(car.speed)) {
        setTimeout(() => {
          if (!canLaunch() || !queue.launchReady(car.speed)) return;
          drawWorld(performance.now());
          gl.flush();
        }, 0);
      }
    },
    poll: pollPad,
  });
  const currentTires = () => tireFeedback(car, wet, !g.foot && !g.paused && !g.ride && g.inside === null);
  const resetPolice = () => {
    life.reset();
    g.heat = 0;
    g.hunting = false;
    range = Infinity;
    g.run.held = 0;
  };
  const halt = () => {
    zoom = 0;
    pitchOffset = 0;
    waitCam = 0;
    g.shake = 0;
    drawPaused = true;
  };
  function place(pt: Position) {
    story.exit();
    g.ride = null;
    Object.assign(car, vehicle(pt.x, pt.z, pt.yaw));
    g.cameraYaw = pt.yaw;
    g.foot = false;
    g.p = car;
    halt();
  }
  $('context').onclick = () => {
    interact();
    $('context').blur();
  };
  const story = campaign(g, {
    scene,
    person,
    people,
    car,
    persist,
    clear,
    toast,
    audio,
    halt,
    place,
    resetPolice,
  });
  g.story = story;
  g.city = cityLink(g);
  g.social = makeSocial(g, { toast, persist, audio });
  const guide = (g.guide = fieldGuide(g, {
    persist,
    clear,
    halt,
    place,
    toast,
    audio,
    show: mark.encounter,
  }));
  function weather() {
    if (g.city.linked && !g.city.leader) {
      toast('昼夜和天气由房主切换');
      return;
    }
    save.weather = (save.weather + 1) % 3;
    if (g.paused) {
      wet = [0, 0.68, 1][save.weather]!;
      rain = +(save.weather === 2);
    }
    persist();
    drawPaused = true;
    toast(['晴朗', '雨后', '阵雨'][save.weather]!);
  }
  function persist() {
    try {
      localStorage.setItem(
        'sunset-bay-v1',
        JSON.stringify(g.city?.saved ? { ...save, ...g.city.saved } : save),
      );
    } catch {
      g.saveError = true;
    }
  }
  function toast(msg: string, secs = 2.45) {
    $('toast').textContent = t(msg);
    g.messageUntil = g.time + secs;
  }
  function refresh() {
    const i = save.selected,
      k = i + '-' + save.colors[i];
    if (hero) scene.remove(hero);
    if (!garage.has(k)) garage.set(k, makeCar(paints[save.colors[i]!]!, cars[i]!.type, true));
    hero = garage.get(k)!;
    scene.add(hero);
    car.speed = clamp(car.speed, -11, cars[i]!.v);
    persist();
    drawPaused = true;
  }
  let retainedBuffer = false;
  let viewportHeight = 0;
  function fit(capture = false, adaptive = false) {
    resizePending = false;
    const w = innerWidth,
      h = innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const q = budget.quality(photo || capture);
    const density = capture && q === 2 ? Math.max(devicePixelRatio, 1.5) : devicePixelRatio;
    if (viewportHeight) viewportHeight = directViewport(renderer, camera, w, h, false);
    retainedBuffer = fitBuffer(renderer, w, h, q, density, adaptive);
    lens.resize(q);
    renderer.shadowMap.enabled = q > 0;
    renderer.shadowMap.type = T.PCFShadowMap;
    drawPaused = true;
  }
  function clear() {
    controller.stop();
    controls.clear();
    orbit = null;
    document.querySelectorAll<HTMLElement>('.pressed').forEach((b) => b.classList.remove('pressed'));
    lastDraw = 0;
    simulation.reset();
    budget.reset();
    audio.update(car, g.foot, range, g.paused);
  }
  function recover(atStart = false) {
    if (g.team && !atStart) return story.rally();
    if (g.network?.racing && !atStart) {
      toast('联机比赛中无法复位');
      return;
    }
    story.exit();
    if (g.chapter?.path && !atStart) {
      resetPolice();
      story.resume();
      toast('已回到本章起点');
      return;
    }
    g.ride = null;
    const point = atStart ? vehicle() : recoveryPoint(g.p);
    const yaw = point.yaw;
    Object.assign(car, point);
    g.p = car;
    g.foot = false;
    g.cameraYaw = yaw;
    waitCam = 0;
    pitchOffset = 0;
    zoom = 0;
    followY = 0;
    g.tipsUntil = g.time + 2;
    g.shake = 0;
    drawPaused = true;
    if (!atStart) toast('已回到公路');
  }
  function roam(reset = false) {
    guide.suspend();
    story.exit();
    story.deactivate();
    if (g.ride) finishRide();
    if (!reset && g.run.id === -1) {
      g.goal = null;
      return;
    }
    g.run = startRun(-1);
    g.goal = null;
    g.heat = 0;
    g.hunting = false;
    life.reset();
    g.messageUntil = 0;
  }
  function restart(id: number) {
    roam(true);
    g.run = startRun(id);
    recover(true);
    g.goal = missions[id]!.path[0]!;
    g.cameraYaw = 0.049;
    toast(t(missions[id]!.name) + ' · ' + t(id === 2 ? '保持距离，甩开警车' : '踩下油门出发'));
  }
  function pin(pt: Point) {
    roam();
    g.goal = pt;
    toast('导航已开启');
  }
  function audioToggle() {
    save.audio = !save.audio;
    audio.start();
    persist();
    audio.update(car, g.foot, range, g.paused);
    toast(save.audio ? '声音已开启' : '已静音');
  }
  function station() {
    save.radio = (save.radio + 1) % 3;
    if (save.radio && !save.audio) audioToggle();
    audio.start();
    persist();
    toast(t('车载电台') + ' · ' + t(radio[save.radio]!));
  }
  function cam() {
    g.cameraMode = (g.cameraMode + 1) % 3;
    pitchOffset = 0;
    zoom = 0;
    drawPaused = true;
    toast(['追尾视角', '高位视角', '近景视角'][g.cameraMode]!, 1.2);
  }
  // The observation camera rides just outside a cabin, clear of the wheel truss.
  function board() {
    if (g.heat > 0) {
      toast('先甩开警车再登舱');
      return;
    }
    const nearbyPier = g.foot && dist(person, { x: 37, z: -40 }) < 8;
    roam();
    if (!nearbyPier) {
      Object.assign(car, vehicle(4, -40, 0));
      Object.assign(person, vehicle(37, -40, -pi / 2));
    }
    g.foot = true;
    g.p = person;
    person.speed = 0;
    g.cameraYaw = -1.71;
    pitchOffset = 0;
    g.ride = { start: g.time, index: Math.round(((-pi / 2 - g.time * 0.085) * 10) / pi) };
    clear();
    audio.cue('switch');
    toast('海湾摩天轮 · 拖动环顾，随时可以下舱', 3);
  }
  function finishRide() {
    g.ride = null;
    g.cameraYaw = -pi / 2;
    person.yaw = -pi / 2;
    pitchOffset = 0;
    toast('已回到金砂海滩 · R 返回座驾');
  }
  function interact() {
    if (g.team?.kind && !g.paused) {
      ui.open('online');
      return;
    }
    if (g.network?.racing) {
      toast('竞速中请保持驾驶');
      return;
    }
    if (g.paused) return;
    audio.start();
    if (guide.interact() || story.interact()) return;
    if (g.inside !== null) {
      guide.miss();
      toast('靠近互动点或出口后按 F');
      return;
    }
    if (g.ride) {
      finishRide();
      return;
    }
    if (g.canBoard) {
      board();
      return;
    }
    if (!g.foot) {
      if (Math.abs(car.speed) > 3) {
        guide.miss();
        toast('减速至 10 km/h 以下再下车');
        return;
      }
      let success = false;
      for (const k of [-1, 1]) {
        const pos = vehicle(
          car.x + k * 1.73 * Math.cos(car.yaw),
          car.z + k * 1.73 * Math.sin(car.yaw),
          car.yaw,
        );
        const test = { ...pos };
        resolve(test, nearby(pos.x, pos.z), true);
        if (dist(test, pos) < 0.25) {
          Object.assign(person, test);
          success = true;
          break;
        }
      }
      if (!success) {
        toast('车门被挡住了，向前开一点');
        return;
      }
      car.speed = 0;
      car.boost = false;
      car.braking = false;
      car.steer = 0;
      car.slide = 0;
      if (!g.save.story.chapter && g.goal) {
        if (dist(car, vehicle()) < 2 || dist(g.goal, car) > 32) guide.walked();
        else guide.drove();
      }
      g.p = person;
      g.foot = true;
      g.cameraYaw = car.yaw;
      g.messageUntil = 0;
    } else {
      if (dist(car, person) > 4.5) {
        guide.miss();
        toast('靠近车辆再上车，或按 R 回到公路');
        return;
      }
      g.foot = false;
      g.p = car;
      g.cameraYaw = car.yaw;
    }
    controls.sample(false);
    zoom = 0;
    pitchOffset = 0;
    g.tipsUntil = g.time + 4.5;
    audio.cue('switch');
  }
  function toggleNight() {
    if (g.city.linked && !g.city.leader) {
      toast('昼夜和天气由房主切换');
      return;
    }
    save.night = !save.night;
    if (g.paused || photo) night = +save.night;
    drawPaused = true;
    persist();
  }
  function togglePhoto() {
    photo = !photo;
    if (budget.quality() !== save.quality) fit();
    $('hud').hidden = photo;
    $('photo').hidden = !photo;
    if (photo) {
      priorCamera = { yaw: g.cameraYaw, zoom, pitch: pitchOffset };
      photoY = 0;
      g.paused = true;
      clear();
    } else {
      g.cameraYaw = priorCamera.yaw;
      zoom = priorCamera.zoom;
      pitchOffset = priorCamera.pitch;
      g.paused = false;
      clear();
      audio.start();
    }
    drawPaused = true;
  }
  $('exit').onclick = togglePhoto;
  $('light').onclick = toggleNight;
  $('shutter').onclick = () => {
    // On a 1x monitor, render a higher resolution still without raising the cost
    // of everyday driving. Respect the same pixel budget as the fine preset.
    const large = save.quality === 2 && devicePixelRatio < 1.5;
    try {
      if (large) fit(true);
      render(0);
      const link = document.createElement('a');
      link.download = t('落日湾') + '-' + Date.now() + '.png';
      link.href = $('world').toDataURL('image/png');
      link.click();
    } finally {
      if (large) {
        fit();
        render(0);
      }
    }
    $('shutter').textContent = t('已导出');
    setTimeout(() => ($('shutter').textContent = t('保存照片')), 1700);
  };
  const ui = menu(g, {
    weather,
    resumeStory: () => {
      if (g.team) return story.rally();
      roam(true);
      story.resume();
    },
    landmark: (point: Point & { name: string }) => {
      roam(true);
      resetPolice();
      place({ ...point, x: point.x + 3.6, yaw: 0 });
      toast(t('已抵达 · {place}', { place: t(point.name) }));
    },
    travel: (i) => {
      const follow = g.chapter?.venue === i;
      roam(true);
      if (follow) story.resume();
      else story.go(i);
    },
    leaveRoom: () => story.exit(),
    clear,
    board,
    night: toggleNight,
    photo: togglePhoto,
    wake: () => {
      audio.start();
      g.tipsUntil = g.time + 2.5;
    },
    recover: () => recover(),
    restart,
    roam,
    pin,
    car: refresh,
    cam,
    audio: audioToggle,
    radio: station,
    quality: () => {
      budget.select(save.quality);
      fit();
      persist();
    },
  });
  const inLobby = () => $('menu').open && $('menu').dataset.page === 'online';
  g.network = makeNetwork({
    scene,
    g,
    toast,
    teamChange(next, seat, leavingRoom = false) {
      const changed =
        next?.id !== g.team?.id || next?.chapter !== g.team?.chapter || next?.fail !== g.team?.fail;
      const reset = changed && (g.team || (next && next.chapter < 6));
      const fromLobby = !!reset && inLobby();
      if (reset) {
        if (photo) togglePhoto();
        if ($('menu').open && !(leavingRoom && inLobby())) ui.close();
        if (g.dialogue) $('talkClose').click();
        if (g.ride) finishRide();
        g.result = null;
        g.goal = null;
        g.run = startRun(-1);
        g.social.act('cancel');
      }
      story.applyTeam(next, seat);
      // Reset after the route places the player. Otherwise the first
      // driving input can still be waiting on the old on-foot timer.
      if (reset) clear();
      if (changed && next?.start === null && g.chapter?.path && !g.foot && budget.compact()) {
        queue?.beginDrive(performance.now(), fromLobby);
      } else if (changed) queue?.cancelDrive();
    },
    recover: () => {
      if (photo) togglePhoto();
      if (g.dialogue) {
        $('talkClose').click();
      }
      if ($('menu').open) ui.close();
      roam(true);
      recover(true);
      clear();
      g.messageUntil = 0;
    },
  });
  onLocaleChange(() => {
    // Update the overlay immediately. The next world frame will pick up
    // translated signs without blocking the lobby on a full WebGL render.
    g.messageUntil = 0;
    if (g.paused && !photo) hud(g, camera);
  });
  function endRun(state: string) {
    const r = g.run,
      m = missions[r.id]!,
      won = state === 'won',
      record = save.records[r.id];
    if (won) {
      save.cash += m.reward;
      save.records[r.id] = Math.min(record || Infinity, r.elapsed);
      persist();
    }
    g.result = {
      title: won ? '任务完成' : m.chase ? '被警车截停' : '时间耗尽',
      name: m.name,
      get status() {
        return won
          ? t('{time} 秒 · + {reward}', { time: r.elapsed.toFixed(1), reward: money(m.reward) }) +
              (!record || r.elapsed < record ? ' · ' + t('个人新纪录') : '')
          : t('可以重试或自由探索');
      },
    };
    g.hunting = false;
    g.heat = 0;
    life.reset();
    g.goal = null;
    car.speed = 0;
    person.speed = 0;
    car.boost = false;
    audio.cue(state);
    ui.open('jobs');
  }
  function impact(v: number) {
    if (v < 4 || hitUntil > g.time) return;
    const strength = clamp(v / 28, 0, 1);
    g.shake = clamp(v * 0.013, 0.08, 0.36);
    hitUntil = g.time + 0.5;
    fx.impact(car, v);
    audio.cue('hit', strength);
    controller.hit(strength);
  }
  function crash(speed: number) {
    impact(speed);
    if (g.run.id !== -1 || g.chapter || g.network.racing || speed < 11) return;
    g.heat = 22;
    toast('撞击车辆 · 甩开警车');
  }
  function walk(dt: number) {
    let f = +(keys.has('KeyW') || keys.has('ArrowUp')) - +(keys.has('KeyS') || keys.has('ArrowDown'));
    let r = +(keys.has('KeyD') || keys.has('ArrowRight')) - +(keys.has('KeyA') || keys.has('ArrowLeft'));
    if (pad && !r && !f) {
      f = -pad.walkZ;
      r = pad.walkX;
    }
    const mag = Math.min(1, Math.hypot(f, r));
    const m = keys.has('ShiftLeft') || keys.has('ShiftRight') || pad?.boost;
    let target = g.cameraYaw + Math.atan2(r, f);
    if (f || r) person.yaw += wrap(target - person.yaw) * (1 - Math.exp(-dt * 19));
    person.speed = damp(
      person.speed,
      r || f ? mag * (g.inside !== null ? (m ? 4.5 : 2.4) : m ? 6.9 : 2.95) : 0,
      13,
      dt,
    );
    person.speed = Math.min(person.speed, g.social.limit);
    person.x += Math.sin(person.yaw) * person.speed * dt;
    person.z -= Math.cos(person.yaw) * person.speed * dt;
    if (g.inside !== null) {
      resolve(person, story.room().colliders, true);
      return;
    }
    const dx = person.x - car.x,
      dz = person.z - car.z,
      h = Math.cos(car.yaw),
      s = Math.sin(car.yaw);
    const local = { x: dx * h + dz * s, z: dz * h - dx * s, yaw: 0, speed: 0 };
    resolve(local, [{ x: 0, z: 0, w: 2, d: 4.45 }], true);
    person.x = car.x + h * local.x - s * local.z;
    person.z = car.z + h * local.z + s * local.x;
  }
  function cityStep(dt: number, idle = false) {
    const p = g.p;
    const indoor = g.inside !== null;
    const others = g.network.outside;
    if (g.city.following) return indoor || idle ? Infinity : g.city.follow(dt, crash);
    const view = indoor ? car : idle ? { ...p, speed: 0 } : p;
    const hunt = !indoor && g.hunting;
    // Keep the view at the host, even if the chase moves to a teammate.
    // Chase the lead driver rather than arresting an idle host at the start.
    let target: (Position & { speed: number; turnRate?: number; yawRate?: number }) | undefined = hunt
      ? view
      : others.find((o) => o.hunt && !o.foot);
    if (g.team && g.chapter?.chase && g.team.start != null) {
      const next = g.chapter.path[g.team.gate];
      const runners: (Position & { speed: number; turnRate?: number; yawRate?: number })[] = others.filter(
        (o) => !o.foot,
      );
      if (!indoor && !g.foot) runners.push(view);
      const cost = (o: Point & { speed: number }) => dist(o, next!) - Math.min(42, Math.abs(o.speed)) * 1.5;
      target = runners.sort((a, b) => cost(a) - cost(b))[0] || target;
    }
    const result = life.update(
      dt,
      g.time,
      view,
      !idle && !indoor && !g.foot && !g.network.racing,
      !!target && !g.network.racing,
      nearby,
      crash,
      car,
      others,
      target,
    );
    g.pursuitSpeed = target?.speed;
    return target === view || g.team ? result : Infinity;
  }
  let focused = document.hasFocus();
  window.addEventListener('focus', () => {
    focused = true;
  });

  function tick(dt: number) {
    g.time += dt;
    g.social.update(dt);
    wet = damp(wet, [0, 0.68, 1][save.weather]!, 1.4, dt);
    rain = damp(rain, +(save.weather === 2), 1.6, dt);
    night = clamp(night + (save.night ? 1 : -1) * dt * 0.89, 0, 1);
    const spin = +keys.has('KeyE') - +keys.has('KeyQ') || pad?.look || 0;
    if (spin) {
      g.cameraYaw = wrap(g.cameraYaw + spin * dt * 2.4);
      waitCam = 0.86;
    }
    const p = g.p,
      r = g.run;
    const driving = !g.ride && !g.foot && !g.network.locked;
    const input = controls.sample(driving);
    if (g.ride) {
      if (g.time - g.ride.start > (2 * pi) / 0.085) finishRide();
    } else if (g.foot) walk(dt);
    else if (driving) drive(car, input, dt, cars[save.selected]!, wet, pad);
    if (g.inside !== null) {
      if (g.city.leader) cityStep(dt, true);
      g.canBoard = false;
      story.update(dt, Infinity);
      if (!g.team) guide.update(dt, focused);
      return;
    }
    g.canBoard =
      !g.ride &&
      !g.chapter &&
      g.foot &&
      g.run.id === -1 &&
      g.heat <= 0 &&
      dist(person, { x: 37, z: -40 }) < 8 &&
      dist(person, car) > 4.5;
    const hunt = g.storyHunt || g.heat > 0 || (r.id === 2 && r.moving && !r.ended);
    g.hunting = hunt;
    range = cityStep(dt);
    if (g.network.racing) for (const c of life.traffic) c.body.visible = false;
    const force = resolve(p, nearby(p.x, p.z, 4), g.foot);
    if (!g.foot) impact(force);
    g.shake = Math.max(0, g.shake - dt * 1.3);
    const state = advance(r, p, dt, canArrest(range, p));
    if (state === 'passed') {
      g.goal = missions[r.id]!.path[r.stage]!;
      audio.cue(state);
      toast(
        t('通过检查点  {current} / {total}', { current: r.stage, total: missions[r.id]!.path.length }),
        1.3,
      );
    } else if (state) endRun(state);
    story.update(dt, range);
    if (!g.team) guide.update(dt, focused);
    if (r.id === -1 && !g.chapter) {
      if (g.heat > 0) {
        g.heat = Math.max(0, g.heat - dt * (range > 25 ? 1 : 0.28));
        r.held = clamp(r.held + (canArrest(range, p) ? dt : -0.65 * dt), 0, 7);
        if (r.held >= 7) {
          g.heat = 0;
          recover(true);
          toast('被截停 · 已返回海岸大道');
        } else if (!g.heat) toast('已摆脱追捕');
        if (!g.heat) r.held = 0;
      }
      if (!guide.focus && g.goal && !tapes.includes(g.goal) && dist(p, g.goal) < (g.foot ? 3.3 : 7)) {
        g.goal = null;
        toast('已抵达目的地');
        audio.cue('passed');
      }
    }
    mark(p, g.chapter && !g.path ? null : g.goal, g.time, (i) => {
      if (g.goal === tapes[i]) g.goal = null;
      save.tapes.push(i);
      save.cash += 250;
      persist();
      toast(t('找到磁带  {count} / 12   ·   + $ 250', { count: save.tapes.length }));
      audio.cue('tape');
    });
    drawTracks(car, currentTires().tracks);
  }
  let opening = 1;
  let sway = 0,
    brakePitch = 0;
  function positionCamera(dt: number) {
    const p = g.p,
      v = Math.abs(p.speed),
      foot = g.foot,
      mode = g.cameraMode;
    waitCam = Math.max(0, waitCam - dt);
    if (!photo && !orbit && !waitCam && !foot && v > 0.45) {
      const lead = clamp((p.yawRate || 0) * 0.064, -0.088, 0.088);
      g.cameraYaw += wrap(p.yaw + lead - g.cameraYaw) * (1 - Math.exp(-dt * (v < 10 ? 8.7 : 6.8)));
      pitchOffset = damp(pitchOffset, 0, 4, dt);
    }
    if (g.dialogue && $('talk').dataset.stop === 'port') {
      // Frame the actual dispatch board above the notebook. The pedestrian,
      // car and free-look heading stay put, including on narrow screens.
      people.visible = false;
      const distance = Math.max(8, 7 / camera.aspect);
      camera.position.set(booth.x + booth.w / 2 + distance, 3.55, booth.z);
      camera.lookAt(booth.x + booth.w / 2, 3.55 - 0.2 * distance, booth.z);
      camera.fov = Math.max(54, (2 * Math.atan(5.55 / (distance * camera.aspect)) * 180) / pi);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      return;
    }
    if (g.dialogue && $('talk').dataset.stop === 'towers') {
      people.visible = false;
      camera.position.set(p.x, 1.65, p.z);
      camera.lookAt(-1305, 12, -45);
      camera.fov = 62;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      return;
    }
    if (g.inside !== null) {
      const yaw = g.cameraYaw,
        dx = -Math.sin(yaw),
        dz = Math.cos(yaw);
      let d = photo ? clamp(2.5 + zoom, 1.3, 6) : [2.35, 3.35, 1.65][mode]!;
      for (const ob of story.room().colliders) {
        if ((ob.h ?? Infinity) < 1.52) continue;
        const a = (ob.x - ob.w / 2 - 0.14 - p.x) / (dx || 0.00001),
          b = (ob.x + ob.w / 2 + 0.14 - p.x) / (dx || 0.00001),
          c = (ob.z - ob.d / 2 - 0.14 - p.z) / (dz || 0.00001),
          f = (ob.z + ob.d / 2 + 0.14 - p.z) / (dz || 0.00001);
        const hit = Math.max(Math.min(a, b), Math.min(c, f));
        if (hit > 0 && hit < Math.min(Math.max(a, b), Math.max(c, f)))
          d = Math.min(d, Math.max(0.12, hit - 0.12));
      }
      people.visible = d > 1.03 && !g.dialogue;
      const h = g.dialogue
        ? 1.62
        : photo
          ? clamp(1.87 + photoY, 0.38, 4.7)
          : d < 1
            ? 1.63
            : mode === 1
              ? 2.46
              : 1.94;
      camera.position.set(p.x + dx * d, h, p.z + dz * d);
      if (g.dialogue && g.inside === 0 && $('talk').dataset.stop) {
        camera.position.set(0.62, 1.68, 0.14);
        camera.lookAt(-0.28, 0.89, -1.85);
        camera.fov = 57;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        return;
      }
      camera.rotation.set(
        g.dialogue ? -0.08 : -pitchOffset - (d < 1 ? 0.04 : mode === 1 ? 0.29 : 0.19),
        -yaw,
        0,
        'YXZ',
      );
      camera.fov = g.dialogue ? 48 : camera.aspect < 0.88 ? 79 : 65;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      return;
    }
    if (g.ride) {
      const a = 0.085 * g.time + (g.ride.index * pi) / 10;
      const shift = 15 * Math.cos(a),
        elevation = 18.84 + 15 * Math.sin(a);
      camera.position.set(57 + shift * Math.cos(0.53) - 3.8, elevation, -40 + shift * Math.sin(0.53) + 6.7);
      g.p.yaw = g.cameraYaw;
      camera.rotation.set(-0.045 - elevation * 0.008 - pitchOffset, -g.cameraYaw, 0, 'YXZ');
      camera.fov = 64;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      return;
    }
    if (
      foot ||
      mode ||
      photo ||
      v > 0.15 ||
      g.network.code ||
      Math.abs(p.z - 45) > 0.05 ||
      Math.abs(g.cameraYaw - 0.287) > 0.04
    )
      opening = damp(opening, 0, 8, dt);
    const intro = !foot && !mode && !photo ? opening : 0;
    const narrow = clamp((1.2 - camera.aspect) * 1.3, 0, 1);
    let d = (foot ? [4.5, 6, 2.6] : [6.72, 9.5, 5.4])[mode]! + 0.013 * v + narrow * (foot ? 1.1 : 2.8) + zoom;
    let h = (foot ? [2.19, 3.3, 1.8] : [2.1, 4.65, 1.79])[mode]! + 0.016 * v + narrow * 0.71;
    if (photo) {
      h = clamp(h + photoY, 0.25, 9);
      d = clamp(d, foot ? 1.36 : 3.1, 16);
    }
    d -= intro * 0.49;
    h -= intro * 0.46;
    const yaw = keys.has('KeyX') ? p.yaw + pi : g.cameraYaw,
      dx = -Math.sin(yaw),
      dz = Math.cos(yaw);
    // Shorten the boom near walls, then raise it above the player if space is scarce.
    for (const ob of nearby(p.x, p.z, 15)) {
      if (ob.post || (ob.h ?? Infinity) < 1.8) continue;
      const a = ob.w * 0.5 + 0.22,
        b = ob.d * 0.5 + 0.22;
      const x0 = (ob.x - a - p.x) / (dx || 0.00001),
        x1 = (ob.x + a - p.x) / (dx || 0.00001);
      const z0 = (ob.z - b - p.z) / (dz || 0.00001),
        z1 = (ob.z + b - p.z) / (dz || 0.00001);
      const entry = Math.max(Math.min(x0, x1), Math.min(z0, z1)),
        exit = Math.min(Math.max(x0, x1), Math.max(z0, z1));
      if (entry > 0 && entry < exit && entry < d) d = Math.max(0.18, entry - 0.13);
    }
    const close = clamp(1 - d / (foot ? 3 : 5.3), 0, 1);
    if (foot) people.visible = d > 0.88;
    h += close * (foot ? 0 : 1.7);
    let pitch =
      (foot ? [0.195, 0.315, 0.115] : [0.088, 0.294, 0.077])[mode]! +
      pitchOffset +
      narrow * (innerHeight < 720 ? 0.139 : 0.055) +
      close * (foot ? 0.19 : 1.0);
    if (photo) pitch = Math.atan2(h - (foot ? 0.93 : 0.85), d);
    followY = damp(followY, level(p.x, p.z) + (foot ? g.social.air * 0.37 : 0), 7, dt);
    sway = damp(sway, foot || photo ? 0 : clamp((p.lateralG || 0) * 0.011, -0.015, 0.015), 5, dt);
    brakePitch = damp(
      brakePitch,
      foot || photo ? 0 : (p.brakePressure || 0) * Math.min(1, v * 0.08) * 0.016,
      8,
      dt,
    );
    pitch += brakePitch - intro * 0.06;
    const shake = photo ? 0 : g.shake;
    camera.position.set(p.x + d * dx, h + followY + shake * (Math.random() - 0.5), p.z + d * dz);
    camera.rotation.set(
      -pitch,
      -yaw,
      shake * (Math.random() - 0.5) * 0.065 + (foot ? 0 : -car.steer * v * 0.00038 - sway),
      'YXZ',
    );
    camera.fov = damp(camera.fov, 55 - intro * 3 + narrow * 11 + v * 0.14 + (car.boost ? 8 : 0), 6, dt);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function render(dt: number, driveDt = dt) {
    people.visible = g.foot && !g.ride;
    if (g.foot) {
      people.position.set(person.x, g.inside !== null ? 0 : level(person.x, person.z), person.z);
      people.rotation.y = -person.yaw;
      people.userData.update(dt, person.speed, g.time, g.social.pose);
    }
    hero.position.set(car.x, level(car.x, car.z), car.z);
    hero.rotation.y = -car.yaw;
    hero.userData.update(driveDt, car.speed, car.steer, car.braking, g.time, car.boost, car);
    positionCamera(driveDt);
    story.render(dt, photo);

    g.network.update(dt, camera);
    scene.userData.lights(g.city.time(), signal);
    const view =
      budget.compact(photo) && !g.roomScene
        ? streetView.update(camera, viewportHeight || renderer.domElement.height)
        : undefined;
    if (software) {
      hero.userData.wheelView(view?.eye);
      scene.userData.roadFilter(!!view);
    }
    sky(camera, g.time, night, rain, !!view);
    // Prepare this camera's solid walls before packing street instances.
    city.update(night, view);
    scene.userData.foliage(g.p, budget.quality(photo), view);
    extra.update(night, g.p, view);
    coast.update(dt, g.city.time(), night, view);
    const tires = currentTires();
    fx.update(dt, car, tires, level, night, g.time);
    if (!g.roomScene) {
      scene.updateMatrixWorld();
      if (budget.quality(photo) && wet > 0.005) hero.readTailLights(scene.userData.surface.tailLamps.value);
    }
    mark.show(false);
    probe(
      hero,
      budget.quality(photo),
      car,
      g.inside === null && !g.ride && camera.position.distanceToSquared(hero.position) < 900,
      night + 0.5 * rain,
      photo,
    );
    mark.show(!photo);
    if (queue) feedback(tires);
    field?.beforeDraw(budget.quality(photo));
    lens.render(
      g.roomScene || scene,
      camera,
      g.time,
      night,
      wet,
      rain,
      g.foot ? 0 : Math.abs(car.speed),
      photo && !g.ride ? camera.position.distanceTo(g.foot ? people.position : hero.position) : 0,
    );
    queue?.submitted(car.speed);
    field?.submitted();
    if (!queue) feedback(tires);
  }
  function feedback(tires = currentTires()) {
    hud(g, camera);
    audio.ambience(g, wet, rain);
    audio.update(car, g.foot, range, g.paused, tires);
  }
  const moveKeys = [
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyW',
    'KeyS',
    'KeyA',
    'KeyD',
    'KeyQ',
    'KeyE',
    'KeyX',
    'Space',
    'ShiftLeft',
    'ShiftRight',
  ];
  window.addEventListener('keydown', (e) => {
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      g.dialogue ||
      ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as Element).tagName)
    )
      return;
    if (photo) {
      if ((e.code === 'Escape' || e.code === 'KeyH') && !e.repeat) togglePhoto();
      if (e.code === 'KeyN' && !e.repeat) toggleNight();
      return;
    }
    if (g.paused) {
      if (['KeyM', 'KeyG', 'KeyJ', 'KeyP', 'KeyL', 'KeyK'].includes(e.code) && !e.repeat) ui.close();
      return;
    }
    if (document.activeElement?.tagName === 'BUTTON' && ['Space', 'Enter'].includes(e.code)) return;
    const gesture = g.foot && !g.ride && { KeyT: 'wave', KeyZ: 'crouch', Space: 'jump' }[e.code];
    if (gesture) {
      e.preventDefault();
      if (!e.repeat) {
        audio.start();
        g.social.act(gesture);
        started = true;
      }
      return;
    }
    if (moveKeys.includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) audio.start();
      if (!e.repeat) controls.press(e.code);
      started = true;
      return;
    }
    if (e.repeat) return;
    audio.start();
    if (['Escape', 'KeyP', 'KeyJ', 'KeyM', 'KeyG', 'KeyL', 'KeyK'].includes(e.code)) {
      e.preventDefault();
      ui.open({ KeyM: 'map', KeyG: 'garage', KeyL: 'online', KeyK: 'social' }[e.code] || 'jobs');
      return;
    }
    if (g.network.code && /^Digit[1-4]$/.test(e.code)) {
      g.network.signal(Number(e.code.slice(-1)));
      return;
    }
    const act: Record<string, () => void> = {
      KeyY: weather,
      KeyH: togglePhoto,
      KeyN: toggleNight,
      KeyF: interact,
      KeyR: () => recover(),
      KeyB: station,
      KeyV: audioToggle,
      KeyC: cam,
    };
    if (act[e.code]) {
      e.preventDefault();
      act[e.code]!();
    }
  });
  window.addEventListener('keyup', (e) => controls.release(e.code));
  window.addEventListener('blur', () => {
    focused = false;
    releasePad();
    clear();
    if (started && !g.paused && !g.network.code) ui.open();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      releasePad();
      clear();
      if (started && !g.paused && !g.network.code) ui.open();
      audio.silence();
    }
  });
  window.addEventListener('resize', () => {
    // Resizing the drawing buffer clears it. Defer until the next world draw.
    resizePending = drawPaused = true;
  });
  $('world').addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    g.paused = true;
    clear();
    $('boot').hidden = false;
    $('load').textContent = t('显卡连接中断，正在恢复…');
  });
  $('world').addEventListener('webglcontextrestored', () => location.reload());
  $('world').onpointerdown = (e) => {
    if (g.paused && !photo) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    orbit = { id: e.pointerId, x: e.clientX, y: e.clientY };
    audio.start();
  };
  $('world').onpointermove = (e) => {
    if (orbit && e.pointerId === orbit.id) {
      g.cameraYaw -= (e.clientX - orbit.x) * 0.0058;
      if (photo && !g.ride) photoY = clamp(photoY + (e.clientY - orbit.y) * 0.014, -4, 6);
      else pitchOffset = clamp(pitchOffset - (e.clientY - orbit.y) * 0.003, -0.31, 0.28);
      orbit.x = e.clientX;
      orbit.y = e.clientY;
      waitCam = 1.2;
    }
  };
  $('world').onlostpointercapture = () => (orbit = null);
  $('world').onwheel = (e) => {
    if (photo) zoom = clamp(zoom + e.deltaY * 0.008, -6, 9);
    else if (!g.paused) zoom = clamp(zoom + e.deltaY * 0.005, -0.75, 3);
  };
  $('audio').onclick = (e) => {
    audioToggle();
    (e.currentTarget as HTMLElement).blur();
  };
  $('interact').onclick = (e) => {
    interact();
    (e.currentTarget as HTMLElement).blur();
  };
  document.querySelectorAll<HTMLElement>('[data-key]').forEach((b) => {
    b.onpointerdown = (e: PointerEvent) => {
      e.preventDefault();
      if (g.foot && b.dataset.key === 'Space') {
        g.social.act('jump');
        return;
      }
      b.setPointerCapture(e.pointerId);
      controls.press(b.dataset.key!, e.pointerId);
      b.classList.add('pressed');
      started = true;
      audio.start();
    };
    b.onpointerup =
      b.onpointercancel =
      b.onlostpointercapture =
        (e: PointerEvent) => {
          const code = b.dataset.key!;
          controls.release(code, e.pointerId, e.type !== 'pointerup');
          if (!controls.touching(code)) b.classList.remove('pressed');
        };
  });
  let pad: PadState | null = null,
    stickLatch = 0;
  function releasePad() {
    pad = controller.poll(null);
    g.pad = false;
    stickLatch = 0;
  }
  function pollPad() {
    if (document.hidden || !document.hasFocus()) return releasePad();
    pad = controller.poll(navigator);
    g.pad = !!pad;
    if (!pad) {
      stickLatch = 0;
      return;
    }
    const edge = controller.edge;
    if (photo) {
      if (edge('pause')) togglePhoto();
      return;
    }
    if (g.dialogue) {
      if ($('talk').dataset.stop && edge('pause')) {
        $('talkClose').click();
        return;
      }
      const opts = [...$('answers').querySelectorAll<HTMLElement>('button')];
      const side = Math.abs(pad.walkX) > 0.58 ? Math.sign(pad.walkX) : 0;
      if (side && !stickLatch && opts.length) {
        const i = opts.indexOf(document.activeElement as HTMLElement);
        opts[(i + side + opts.length) % opts.length]!.focus();
      }
      stickLatch = side;
      if (edge('interact') || edge('boost'))
        (opts.find((el) => el === document.activeElement) || opts[0])?.click();
      return;
    }
    if (edge('pause')) {
      if (g.paused) ui.close();
      else ui.open();
      return;
    }
    if (g.paused && $('menu').dataset.page === 'jobs' && !g.network.busy) {
      const direction = Math.abs(pad.walkZ) > 0.6 ? Math.sign(pad.walkZ) : 0;
      if (direction && !stickLatch) {
        const options = [...$('panel').querySelectorAll<HTMLElement>('button:enabled,summary')];
        const current = options.indexOf(document.activeElement as HTMLElement);
        options[current < 0 ? 0 : (current + direction + options.length) % options.length]?.focus();
      }
      stickLatch = direction;
      if (
        (edge('interact') || edge('boost')) &&
        document.activeElement instanceof HTMLElement &&
        $('panel').contains(document.activeElement)
      )
        document.activeElement.click();
      return;
    }
    if (g.paused) return;
    if (!started && (pad.gas || pad.brake || pad.interact || pad.walkZ || pad.steer)) {
      audio.start();
      started = true;
    }
    if (g.foot && edge('handbrake')) g.social.act('jump');
    else if (edge('interact')) interact();
    else if (edge('camera')) cam();
    else if (edge('reset')) recover();
  }
  function drawWorld(now: number) {
    if (resizePending) fit();
    else if (!g.paused && !document.hidden && lastDraw) {
      if (budget.sample(now - lastDraw)) fit(false, true);
      // Still slow after removing effects: apply the original pixel target
      // with the existing compact geometry transition.
      else if (retainedBuffer && budget.compact()) {
        viewportHeight = directViewport(renderer, camera, innerWidth, innerHeight, true);
        retainedBuffer = false;
      }
    }
    const dt = lastDraw ? Math.min((now - lastDraw) / 1000, 0.1) : 1 / 60;
    lastDraw = now;
    const elapsed = simulation.drawDelta(dt);
    const driveDt = !g.foot && budget.compact() ? elapsed : dt;
    if (g.paused) render(0);
    else render(dt, driveDt);
    drawPaused = false;
  }
  let ambient = 0;
  let streetPrepared = false;
  function frame(now: number) {
    field?.frameStart();
    pollPad();
    preparation?.pollPreparation(!queue || (g.paused && inLobby()));
    if (!g.network.peers.size) streetPrepared = false;
    if (g.paused && g.city.leader && now - ambient > 31) {
      const dt = Math.min((now - ambient) * 0.001, 0.075);
      g.time += dt;
      if (g.ride) g.ride.start += dt;
      cityStep(dt, true);
      ambient = now;
    } else if (!g.paused) ambient = now;
    // A teleport may invalidate the view while the room menu still covers
    // it. Keep polling the room below and redraw when the player returns.
    if (!g.paused || photo || (drawPaused && !inLobby())) {
      if (!g.paused) simulation.frame(now);
      const defer =
        !g.paused &&
        !photo &&
        g.team &&
        !g.foot &&
        budget.compact() &&
        queue?.deferStationary(performance.now(), car.speed, car.throttle);
      if (!defer && (!queue || queue.ready())) {
        drawWorld(queue ? performance.now() : now);
      } else {
        if (!defer && lastDraw && canLaunch()) queue?.deferred(performance.now());
        // Keep input feedback live. A skipped draw must not count as a
        // fast frame or consume a pending resize, teleport or menu redraw.
        g.network.update(0, camera);
        feedback();
      }
    } else {
      g.network.update(0, camera);
      ui.refreshLock();
      if (inLobby() && g.network.peers.size && !streetPrepared && (!queue || queue.ready())) {
        streetPrepared = true;
        // compileAsync selects materials synchronously. Use a paused lobby
        // before players start driving, without gating room readiness.
        if (!queue) budget.prepare();
        else
          void queue.prepareStreet(renderer, scene, camera).catch(() => {
            console.warn('Street shader preparation failed. Falling back to on-demand compilation.');
          });
      }
    }
    requestAnimationFrame(frame);
    field?.frameEnd();
  }
  if (g.chapter?.path || g.chapter?.point || (g.save.story.chapter > 0 && g.chapter)) story.resume();
  refresh();
  fit();
  tick(1 / 90);
  render(0.3);
  if (queue) {
    void queue.prepareLaunch(renderer, scene, camera, [mark.veil, fx.particles, tagSprite()]).catch(() => {
      console.warn('Launch shader preparation failed. Falling back to on-demand compilation.');
    });
  }
  drawPaused = false;
  $('hud').hidden = false;
  $('boot').hidden = true;
  if (g.network.invite) ui.open('online');
  requestAnimationFrame(frame);
}
requestAnimationFrame(async () => {
  try {
    await launch();
  } catch (e) {
    console.error(e);
    $('load').textContent = t('游戏启动失败。请使用已开启硬件加速、支持 WebGL 2 的浏览器重新打开。');
  }
});
