import type { Draw } from './performance.ts';

declare global {
  interface Window {
    driveTrace: {
      key: number;
      dial: number;
      stopped: number;
      waiting: boolean;
      entry: number;
      up: number;
      links: number[];
      queries: { call: string; start: number; ms: number; parameter?: number }[];
      draws: Draw[];
      fault: boolean;
      dialBeforeDraw: boolean;
    };
  }
}

// Use the game's existing fences. No extra callbacks, readbacks or synchronization.
export function observeDrive() {
  const now = () => Math.round(performance.timeOrigin + performance.now());
  const trace: Window['driveTrace'] = {
    key: 0,
    dial: 0,
    stopped: 0,
    waiting: false,
    entry: 0,
    up: 0,
    links: [],
    queries: [],
    draws: [],
    fault: false,
    dialBeforeDraw: false,
  };
  window.driveTrace = trace;
  const speed = document.getElementById('speed')!;
  addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'KeyW' && !trace.key) trace.key = now();
    },
    true,
  );
  addEventListener(
    'keyup',
    (e) => {
      if (e.code === 'KeyW') trace.up = now();
    },
    true,
  );
  const menu = document.querySelector<HTMLDialogElement>('#menu')!;
  new MutationObserver(() => {
    if (!menu.open && !trace.entry) trace.entry = now();
  }).observe(menu, { attributes: true, attributeFilter: ['open'] });
  new MutationObserver(() => {
    if (!trace.key) return;
    const moving = Number(speed.textContent) > 0;
    if (moving && !trace.dial) trace.dial = now();
    if (!moving && trace.dial && !trace.stopped) trace.stopped = now();
  }).observe(speed, { childList: true, subtree: true, characterData: true });
  const gl = document.querySelector<HTMLCanvasElement>('#world')!.getContext('webgl2')!;
  // Time only the driver's existing synchronous shader queries. A linked
  // program may still perform first-use checks during a later world draw.
  function watch<T extends unknown[], R>(call: string, read: (...args: T) => R) {
    return (...args: T) => {
      const start = now();
      const value = read.apply(gl, args);
      const ms = now() - start;
      if (call !== 'getProgramParameter') trace.queries.push({ call, start, ms });
      else if (ms >= 8 && typeof args[1] === 'number')
        trace.queries.push({ call, start, ms, parameter: args[1] });
      return value;
    };
  }
  gl.getProgramInfoLog = watch('getProgramInfoLog', gl.getProgramInfoLog);
  gl.getShaderInfoLog = watch('getShaderInfoLog', gl.getShaderInfoLog);
  gl.getProgramParameter = watch('getProgramParameter', gl.getProgramParameter);
  const link = gl.linkProgram;
  gl.linkProgram = (program) => {
    trace.links.push(now());
    link.call(gl, program);
  };
  const {
    drawArrays,
    drawElements,
    drawElementsInstanced,
    drawArraysInstanced,
    fenceSync,
    clientWaitSync,
    finish,
  } = gl;
  let sawMotion = false;
  let start = 0,
    triangles = 0,
    pending: WebGLSync | null = null;
  function count(mode: number, vertices: number, instances = 1) {
    if (mode !== gl.TRIANGLES || !vertices || !instances) return;
    if (!triangles) start = now();
    triangles += (vertices * instances) / 3;
  }
  gl.drawArrays = (...a) => {
    count(a[0], a[2]);
    drawArrays.call(gl, ...a);
  };
  gl.drawElements = (...a) => {
    count(a[0], a[1]);
    drawElements.call(gl, ...a);
  };
  gl.drawArraysInstanced = (...a) => {
    count(a[0], a[2], a[3]);
    drawArraysInstanced.call(gl, ...a);
  };
  gl.drawElementsInstanced = (...a) => {
    count(a[0], a[1], a[4]);
    drawElementsInstanced.call(gl, ...a);
  };
  gl.finish = () => {
    trace.fault = true;
    finish.call(gl);
  };
  gl.fenceSync = (...a) => {
    const sync = fenceSync.call(gl, ...a);
    if (triangles) {
      if (!sync || pending) trace.fault = true;
      const kph = Number(speed.textContent);
      if (!sawMotion && kph > 0) {
        trace.dialBeforeDraw = trace.dial > 0;
        sawMotion = true;
      }
      pending = sync;
      trace.draws.push({
        start,
        submit: now(),
        done: null,
        busy: null,
        speed: kph,
        triangles,
      });
      triangles = 0;
    }
    return sync;
  };
  gl.clientWaitSync = (...a) => {
    const status = clientWaitSync.call(gl, ...a);
    if (a[2] !== 0 || status === gl.WAIT_FAILED) trace.fault = true;
    // A previous street draw can already be in flight when the probe starts.
    if (trace.key) trace.waiting = status === gl.TIMEOUT_EXPIRED;
    if (a[0] === pending) {
      const row = trace.draws.at(-1)!;
      if (status === gl.TIMEOUT_EXPIRED) row.busy = now();
      else if (status === gl.CONDITION_SATISFIED || status === gl.ALREADY_SIGNALED) {
        row.done = now();
        pending = null;
      }
    }
    return status;
  };
}
