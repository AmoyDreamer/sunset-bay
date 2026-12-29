import type { WebGLRenderer } from 'three';
import type { Vehicle } from '../../modules/simulation/sim.ts';

declare global {
  interface Window {
    driveSession: ReturnType<typeof installDriver>;
  }
}

// Installed before the game script in an isolated browser context. Observe Three's
// final canvas pass only. Shadow, probe, reflection and postprocess targets don't count.
export function installDriver(seat: number) {
  localStorage.setItem(
    'sunset-bay-v1',
    JSON.stringify({
      cash: 1250,
      owned: [true, false, false],
      selected: 0,
      colors: [0, 2, 1],
      records: {},
      tapes: [],
      quality: 1,
      audio: false,
      radio: 0,
      night: false,
      weather: 1,
    }),
  );
  // Count explicit allocation/release pairs without keeping the handles alive.
  const gl = WebGL2RenderingContext.prototype;
  const { createBuffer, deleteBuffer, getProgramParameter } = gl;
  const owned = new WeakSet<WebGLBuffer>();
  let buffers = 0;
  gl.createBuffer = function () {
    const buffer = createBuffer.call(this);
    if (buffer) {
      buffers++;
      owned.add(buffer);
    }
    return buffer;
  };
  gl.deleteBuffer = function (buffer) {
    if (buffer && owned.delete(buffer)) buffers--;
    deleteBuffer.call(this, buffer);
  };
  const tools = new EventTarget();
  Object.assign(window, { __THREE_DEVTOOLS__: tools });
  let renderer: WebGLRenderer, car: Readonly<Vehicle> | undefined;
  let started = 0,
    last = 0,
    longestPass = 0,
    lost = 0;
  let meters = 0,
    turns = 0,
    resets = 0,
    lastX = 0,
    lastZ = 0;
  let longestTask = 0,
    tasks = 0;
  // Preserve an offset for each peak so different stalls in the same
  // sample are not mistaken for one event. No extra WebGL calls.
  let passStart = 0,
    taskStart = 0,
    inRender = false;
  let slowestProgramRead: { start: number; ms: number; parameter: number; inRender: boolean } | null = null;
  gl.getProgramParameter = function (program, parameter) {
    if (!started) return getProgramParameter.call(this, program, parameter);
    const before = performance.now();
    const value = getProgramParameter.call(this, program, parameter);
    const ms = performance.now() - before;
    if (ms >= 8 && (!slowestProgramRead || ms > slowestProgramRead.ms))
      slowestProgramRead = { start: before - started, ms, parameter, inRender };
    return value;
  };
  // Timestamp the existing callback, without scheduling an extra frame. A
  // timer-driven submission has no rAF split. Keep it distinct from zero.
  let callback = 0;
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) =>
    request((ts) => {
      callback = performance.now();
      try {
        fn(ts);
      } finally {
        callback = 0;
      }
    });
  let longestGap: {
    ms: number;
    end: number;
    beforeCallbackMs: number | null;
    callbackMs: number | null;
  } | null = null;
  const gaps: number[] = [];
  addEventListener('webglcontextlost', () => lost++, true);
  tools.addEventListener('observe', (event) => {
    const view = (event as CustomEvent<WebGLRenderer & { isWebGLRenderer?: boolean }>).detail;
    if (!view.isWebGLRenderer) return;
    renderer = view;
    const draw = view.render.bind(view);
    let attached = false;
    view.render = (scene, camera) => {
      if (!attached) {
        // Only the local driving model has detailed brakes on the street.
        const hero = scene.getObjectByName('calipers')?.parent;
        if (hero) {
          attached = true;
          hero.userData.update = new Proxy(hero.userData.update, {
            apply(update, self, args) {
              if (args[6]) car = args[6];
              return Reflect.apply(update, self, args);
            },
          });
        }
      }
      const start = performance.now();
      inRender = true;
      try {
        draw(scene, camera);
      } finally {
        inRender = false;
      }
      if (!started || !car) return;
      const end = performance.now();
      if (end - start > longestPass) {
        longestPass = end - start;
        passStart = start - started;
      }
      if (view.getRenderTarget()) return;
      const gap = end - last;
      gaps.push(gap);
      if (!longestGap || gap > longestGap.ms) {
        longestGap = {
          ms: gap,
          end: end - started,
          beforeCallbackMs: callback >= last ? callback - last : null,
          callbackMs: callback >= last ? end - callback : null,
        };
      }
      const step = Math.hypot(car.x - lastX, car.z - lastZ);
      if (step <= Math.max(0.6, gap * 0.06)) meters += step;
      last = end;
      lastX = car.x;
      lastZ = car.z;
    };
  });

  // Drive around four intersections using the normal keyboard and recovery paths.
  const west = 360 + 90 * (seat % 4),
    extent = 360 + 90 * (seat % 3);
  const pressed = new Set<string>();
  function key(code: string, down: boolean) {
    if (pressed.has(code) === down) return;
    if (down) pressed.add(code);
    else pressed.delete(code);
    dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
  }
  let leg = 0,
    stuck = 0,
    control = 0;
  function drive(now: number) {
    requestAnimationFrame(drive);
    if (!car || now - control < 40) return;
    control = now;
    const { x, z, speed, yaw, yawRate, steer } = car;
    const ahead = [z + extent, x + west, extent - z, -x][leg]!;
    const sides = [-x, extent + z, x + west, extent - z];
    const side = sides[leg]!;
    if (ahead <= 6.3 && Math.abs(side) < 11) {
      leg = (leg + 1) % 4;
      turns++;
      return;
    }
    const delta =
      (-leg * Math.PI) / 2 + Math.atan2(side, Math.min(20, Math.max(6, Math.abs(speed) * 0.83))) - yaw;
    const error = Math.atan2(Math.sin(delta), Math.cos(delta)) - 0.26 * yawRate - 0.11 * steer;
    const cruise =
      Math.abs(error) > 0.48 || Math.abs(side) > 5 || ahead < 14 ? 7 : ahead < 35 ? 12 : 17 + seat * 0.5;
    key('KeyA', error < -0.028);
    key('KeyD', error > 0.028);
    key('KeyW', speed < cruise);
    key('KeyS', speed > cruise + 2);
    if (Math.abs(speed) >= 0.8 && Math.abs(side) <= 17 && ahead >= -10) stuck = 0;
    else if (!stuck) stuck = now;
    else if (now - stuck > 1700) {
      key('KeyR', true);
      key('KeyR', false);
      const distances = sides.map(Math.abs);
      leg = distances.indexOf(Math.min(...distances));
      resets++;
      stuck = 0;
    }
  }

  const session = {
    ready: () => !!car,
    device() {
      const ctx = renderer.getContext();
      const ext = ctx.getExtension('WEBGL_debug_renderer_info');
      return ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    },
    start() {
      if (!car) throw new Error('Local driving model was not observed');
      lastX = car.x;
      lastZ = car.z;
      started = last = performance.now();
      new PerformanceObserver((entries) => {
        for (const task of entries.getEntries()) {
          tasks++;
          if (task.duration > longestTask) {
            longestTask = task.duration;
            taskStart = task.startTime - started;
          }
        }
      }).observe({ type: 'longtask' });
      requestAnimationFrame(drive);
    },
    sample() {
      const now = performance.now(),
        ms = now - started;
      gaps.sort((a, b) => a - b);
      const stats = {
        ms,
        submissions: gaps.length,
        fps: (gaps.length * 1000) / ms,
        p95: gaps[Math.ceil(gaps.length * 0.95) - 1] ?? 0,
        maxGap: Math.max(gaps.at(-1) ?? 0, now - last),
        longestGap,
        over100: gaps.filter((gap) => gap >= 100).length,
        longestPass,
        passStart,
        slowestProgramRead,
        tasks,
        longestTask,
        taskStart,
        meters,
        turns,
        resets,
        lost,
        hidden: document.hidden,
        buffers,
        ...renderer.info.memory,
        programs: renderer.info.programs?.length,
        programReferences: renderer.info.programs?.reduce((sum, p) => sum + p.usedTimes, 0),
        shadows: renderer.shadowMap.enabled,
      };
      started = now;
      gaps.length = 0;
      longestGap = null;
      slowestProgramRead = null;
      passStart = taskStart = 0;
      meters = turns = resets = tasks = longestTask = longestPass = 0;
      return stats;
    },
  };
  window.driveSession = session;
  return session;
}
