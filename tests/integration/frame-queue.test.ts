import assert from 'node:assert/strict';
import { test } from 'vitest';
import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { frameQueue } from '../../apps/game/render/frameQueue.ts';

function gpu() {
  let result = 0;
  const trace: string[] = [];
  const fence = {};
  const gl = {
    TIMEOUT_EXPIRED: 1,
    CONDITION_SATISFIED: 2,
    WAIT_FAILED: 3,
    SYNC_GPU_COMMANDS_COMPLETE: 4,
    ALREADY_SIGNALED: 5,
    isContextLost: () => false,
    flush: () => trace.push('flush'),
    fenceSync(condition: number, flags: number) {
      assert.equal(condition, 4);
      assert.equal(flags, 0);
      trace.push('submit');
      return fence;
    },
    clientWaitSync(previous: unknown, flags: number, timeout: number) {
      assert.equal(previous, fence);
      assert.deepEqual([flags, timeout], [0, 0]);
      trace.push('probe');
      return result;
    },
    deleteSync(previous: unknown) {
      assert.equal(previous, fence);
      trace.push('release');
    },
  };
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    trace,
    status(value: number) {
      result = value;
    },
  };
}

test('busy software GPU defers additional world draws without waiting or queuing more fences', () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  assert.ok(queue.ready());
  queue.submitted(0);
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.ready(), false);
  assert.equal(queue.ready(), false);
  status(gl.CONDITION_SATISFIED);
  assert.ok(queue.ready());
  assert.ok(queue.ready());
  assert.deepEqual(trace, ['submit', 'probe', 'probe', 'probe', 'release']);
});

test('a failed fence cannot freeze play, and explicit draws replace the pending frame', () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  queue.submitted(0);
  queue.submitted(0);
  status(gl.WAIT_FAILED);
  assert.equal(queue.ready(), true);
  assert.deepEqual(trace, ['submit', 'release', 'submit', 'probe', 'release']);
  gl.fenceSync = () => null;
  queue.submitted(0);
  assert.equal(queue.ready(), true);
});

test('street shader diagnostics run after compilation and skip a lost graphics context', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const events: string[] = [];
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  status(gl.ALREADY_SIGNALED);
  let lost = false;
  gl.isContextLost = () => lost;
  const renderer = {
    async compileAsync(stage: Scene, view: PerspectiveCamera) {
      assert.equal(stage, scene);
      assert.equal(view, camera);
      await Promise.resolve();
      events.push('compiled');
    },
    info: { programs: [{ getUniforms: () => events.push('checked') }] },
    getContext: () => gl,
  } as unknown as WebGLRenderer;
  await queue.prepareStreet(renderer, scene, camera);
  queue.pollPreparation();
  lost = true;
  await queue.prepareStreet(renderer, scene, camera);
  queue.pollPreparation();
  assert.deepEqual(events, ['compiled', 'checked', 'compiled']);
  assert.deepEqual(trace, ['submit', 'flush', 'probe', 'release']);
});

test('a software driving transition folds immediate movement into the first draw without starving parked cars', () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  assert.equal(queue.deferStationary(10, 0), false);
  queue.beginDrive(100);
  assert.equal(queue.deferStationary(96, 0), true);
  assert.equal(queue.deferStationary(116, 0.01), true);
  assert.equal(queue.deferStationary(125, -0.4), false);
  assert.equal(queue.deferStationary(135, 0), false, 'a stop must not re-arm the gate');
  queue.submitted(-0.4);
  status(gl.TIMEOUT_EXPIRED);
  queue.beginDrive(200);
  assert.equal(queue.deferStationary(240, 0), true);
  assert.equal(queue.deferStationary(250, 0), false);
  assert.equal(queue.ready(), false, 'the input window never replaces the pending fence');
  status(gl.CONDITION_SATISFIED);
  assert.equal(queue.ready(), true);
  assert.deepEqual(trace, ['submit', 'probe', 'probe', 'release']);
});

test('a late lobby close yields one callback for input before a parked view takes the only slot', () => {
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  queue.beginDrive(0, true);
  assert.equal(queue.deferStationary(124, 0), true);
  assert.equal(queue.launchReady(0), false);
  assert.equal(queue.launchReady(0.3), true);
  queue.submitted(0.3, 145);
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.ready(), false);
  assert.deepEqual(trace, ['submit', 'probe']);
  queue.beginDrive(200, true);
  assert.equal(queue.deferStationary(325, 0), true);
  assert.equal(queue.deferStationary(340, 0), false, 'no second hold for a parked guest');
  queue.beginDrive(400, true);
  assert.equal(queue.deferStationary(410, 0), true);
  assert.equal(queue.deferStationary(450, 0), false, 'normal callbacks retain the original deadline');
  queue.beginDrive(500, true);
  assert.equal(queue.deferStationary(510, -1), false);
  queue.beginDrive(600, true);
  queue.cancelDrive();
  assert.equal(queue.deferStationary(620, 0), false);
});

test('pedal pressure at a late animation callback gets time for the first visible physics steps', () => {
  const { gl } = gpu();
  const queue = frameQueue(gl);
  queue.beginDrive(100);
  // The fourth chapter's last frame finishes 65 ms into the new route.
  // The engine is responding, but the speed still rounds down to zero.
  assert.equal(queue.deferStationary(165, 0.08, 0.4), true);
  assert.equal(queue.deferStationary(176, 0.16, 0.6), false);
  assert.equal(queue.deferStationary(180, 0, 0.6), false);
  queue.beginDrive(300);
  assert.equal(queue.deferStationary(390, 0, 1), true);
  assert.equal(queue.deferStationary(400, 0, 1), false, 'a blocked car must still draw');
  assert.equal(queue.deferStationary(410, 0, 1), false);
});

test('a delayed compositor allows one moving launch from the input timer, never a second pending draw', () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  assert.equal(queue.launchReady(3), false);
  queue.submitted(0);
  queue.beginDrive(10);
  assert.equal(queue.launchReady(0.01), false, 'the timer cannot spend the launch on a parked view');
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.launchReady(1), false);
  assert.equal(queue.deferStationary(40, 1), false);
  status(gl.CONDITION_SATISFIED);
  assert.equal(queue.launchReady(-1), true);
  queue.submitted(-1);
  assert.equal(queue.launchReady(30), false);
  assert.deepEqual(trace, ['submit', 'probe', 'probe', 'release', 'submit']);
  queue.beginDrive(200);
  queue.submitted(1);
  assert.equal(queue.launchReady(1), false, 'a regular frame consumes the same launch');
});

test('a stalled launch can refresh its pose once after the previous draw completes', () => {
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  queue.beginDrive(0);
  queue.submitted(2, 120);
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.launchReady(3, 469), false);
  assert.deepEqual(trace, ['submit'], 'leave normal animation pacing alone');
  assert.equal(queue.launchReady(3, 470), false);
  status(gl.CONDITION_SATISFIED);
  // Input and physics kept running. Show the final pose even if the car stopped.
  assert.equal(queue.launchReady(0, 7100), true);
  assert.equal(queue.launchReady(0, 7101), true, 'the scheduled callback must recheck readiness');
  queue.submitted(0, 7102);
  assert.equal(queue.launchReady(4, 10000), false, 'no background draw loop');
  assert.deepEqual(trace, ['submit', 'probe', 'probe', 'release', 'submit']);
});

test('animation, cancellation and a new route supersede a delayed launch refresh', () => {
  for (const path of ['animation', 'cancel', 'replace']) {
    const { gl, status, trace } = gpu();
    const queue = frameQueue(gl);
    status(gl.ALREADY_SIGNALED);
    queue.beginDrive(0);
    queue.submitted(-1, 12);
    assert.ok(queue.launchReady(-1, 400));
    if (path === 'animation') queue.submitted(-2, 402);
    if (path === 'cancel') queue.cancelDrive();
    if (path === 'replace') queue.beginDrive(402);
    assert.equal(queue.launchReady(path === 'replace' ? 0 : -2, 1000), false);
    assert.equal(trace.filter((event) => event === 'release').length, 1);
  }
});

test('deferred animation requests coalesce without driving the renderer from a timer', () => {
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  status(gl.ALREADY_SIGNALED);
  queue.beginDrive(10);
  queue.submitted(0, 75);
  queue.deferred(75);
  assert.equal(queue.launchReady(0, 500), false, 'still waiting for real movement');
  assert.ok(queue.launchReady(2, 510));
  queue.submitted(2, 515);
  assert.ok(queue.ready());
  queue.submitted(4, 671);
  assert.equal(queue.launchReady(4, 1021), false, 'no animation request to resume');
  queue.deferred(1030);
  queue.deferred(1060);
  assert.equal(queue.launchReady(3, 1409), false, 'wait for a gap in animation callbacks');
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.launchReady(4, 1410), false);
  status(gl.CONDITION_SATISFIED);
  assert.ok(queue.launchReady(2, 1760));
  queue.submitted(2, 1761);
  assert.equal(queue.launchReady(3, 2000), false);
  assert.equal(trace.filter((event) => event === 'release').length, 3);
});

test('a busy refresh backs off without delaying normal callbacks or the initial throttle', () => {
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  queue.beginDrive(0);
  queue.submitted(1, 100);
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.launchReady(1, 450), false);
  for (const now of [466, 482, 550, 799]) assert.equal(queue.launchReady(1, now), false);
  assert.deepEqual(trace, ['submit', 'probe']);
  assert.equal(queue.launchReady(1, 800), false);
  // Callbacks have resumed. Even a very old draw must not enable timer
  // probes while the browser keeps asking the GPU for the same frame.
  for (const now of [820, 1000, 1200, 1400]) {
    queue.deferred(now);
    assert.equal(queue.launchReady(1, now + 100), false);
  }
  assert.deepEqual(trace, ['submit', 'probe', 'probe']);
  status(gl.CONDITION_SATISFIED);
  assert.equal(queue.ready(), true, 'an animation callback need not wait for the timer');
  queue.submitted(1, 1502);
  queue.deferred(1540);
  assert.equal(queue.launchReady(1, 1889), false);
  assert.equal(queue.launchReady(1, 1890), true);
  queue.beginDrive(1891);
  assert.equal(queue.launchReady(0, 1892), false);
  assert.equal(queue.launchReady(-1, 1893), true);
});

test('a parked submission leaves one timer launch for late throttle after the fence clears', () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  queue.beginDrive(0);
  assert.equal(queue.deferStationary(50, 0), false);
  queue.submitted(0);
  assert.equal(queue.launchReady(0), false);
  assert.deepEqual(trace, ['submit'], 'no timer polling at rest');
  status(gl.TIMEOUT_EXPIRED);
  assert.equal(queue.launchReady(1), false);
  status(gl.ALREADY_SIGNALED);
  assert.equal(queue.launchReady(1), true);
  queue.submitted(1);
  assert.equal(queue.launchReady(1), false);
  assert.deepEqual(trace, ['submit', 'probe', 'probe', 'release', 'submit']);
});

test('sub-display motion cannot consume the launch, and leaving the route cancels it', () => {
  const { gl, status } = gpu();
  const queue = frameQueue(gl);
  status(gl.CONDITION_SATISFIED);
  queue.beginDrive(10);
  queue.submitted(-0.1);
  assert.equal(queue.launchReady(-0.1), false);
  assert.equal(queue.launchReady(-0.2), true);
  queue.cancelDrive();
  assert.equal(queue.launchReady(-0.2), false, 'recheck before a queued callback draws');
  queue.beginDrive(200);
  queue.cancelDrive();
  assert.equal(queue.deferStationary(205, 0), false);
});

test.each(['ready', 'lost', 'failed'] as const)(
  'lobby street diagnostics yield to a busy GPU and release their fence when %s',
  async (result) => {
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    const compiled: Scene[] = [];
    const { gl, status, trace } = gpu();
    status(gl.TIMEOUT_EXPIRED);
    const renderer = {
      async compileAsync(effect: Scene, view: PerspectiveCamera) {
        assert.equal(view, camera);
        await Promise.resolve();
        compiled.push(effect);
      },
      info: { programs: [{ getUniforms: () => trace.push('checked') }] },
      getContext: () => gl,
    } as unknown as WebGLRenderer;
    const queue = frameQueue(gl);
    await queue.prepareStreet(renderer, scene, camera);
    assert.deepEqual(compiled, [scene]);
    queue.pollPreparation();
    assert.deepEqual(trace, ['submit', 'flush', 'probe']);
    assert.ok(queue.ready(), 'loading the street must not block world submission');
    if (result === 'lost') gl.isContextLost = () => true;
    status(result === 'failed' ? gl.WAIT_FAILED : gl.CONDITION_SATISFIED);
    queue.pollPreparation();
    queue.pollPreparation();
    assert.deepEqual(trace, [
      'submit',
      'flush',
      'probe',
      ...(result === 'lost' ? [] : ['probe']),
      'release',
      ...(result === 'ready' ? ['checked'] : []),
    ]);
  },
);

test('a newer warm-up retires the previous fence and skips departed or uncompiled peers', async () => {
  const { gl, status, trace } = gpu();
  const queue = frameQueue(gl);
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const programs = [{ getUniforms: () => trace.push('departed') }];
  const renderer = { compileAsync: async () => scene, info: { programs } } as unknown as WebGLRenderer;
  await queue.prepareStreet(renderer, scene, camera);
  programs.push({ getUniforms: () => trace.push('present') });
  await queue.prepareStreet(renderer, scene, camera);
  programs.shift();
  programs.push({ getUniforms: () => trace.push('late') });
  status(gl.CONDITION_SATISFIED);
  queue.pollPreparation();
  assert.deepEqual(trace, ['submit', 'flush', 'submit', 'release', 'flush', 'probe', 'release', 'present']);
});

test('a world draw submitted after compilation also drains before shader diagnostics', async () => {
  const { gl, trace } = gpu();
  const queue = frameQueue(gl);
  const renderer = {
    compileAsync: async () => {},
    info: { programs: [{ getUniforms: () => trace.push('checked') }] },
  } as unknown as WebGLRenderer;
  const shader = {},
    world = {};
  gl.fenceSync = () => shader;
  await queue.prepareStreet(renderer, new Scene(), new PerspectiveCamera());
  gl.fenceSync = () => world;
  queue.submitted(0);
  let busy = true;
  gl.clientWaitSync = (ticket, flags, timeout) => {
    assert.deepEqual([flags, timeout], [0, 0]);
    return ticket === world && busy ? gl.TIMEOUT_EXPIRED : gl.CONDITION_SATISFIED;
  };
  gl.deleteSync = (ticket) => trace.push(ticket === world ? 'world' : 'shader');
  queue.pollPreparation();
  assert.deepEqual(trace, ['flush']);
  busy = false;
  queue.pollPreparation();
  assert.deepEqual(trace, ['flush', 'world', 'shader', 'checked']);
});

test('the field recorder sees a world fence exactly once, never a timeout or preparation fence', async () => {
  const { gl, status } = gpu();
  const confirmations: boolean[] = [];
  const queue = frameQueue(gl, (ok) => confirmations.push(ok));
  status(gl.ALREADY_SIGNALED);
  await queue.prepareStreet(
    { compileAsync: async () => {}, info: { programs: [] } } as unknown as WebGLRenderer,
    new Scene(),
    new PerspectiveCamera(),
  );
  queue.pollPreparation();
  queue.submitted(0);
  status(gl.TIMEOUT_EXPIRED);
  queue.ready();
  assert.deepEqual(confirmations, []);
  status(gl.CONDITION_SATISFIED);
  queue.ready();
  queue.ready();
  queue.submitted(0);
  status(gl.WAIT_FAILED);
  queue.ready();
  assert.deepEqual(confirmations, [true, false]);
});

test('prepare launch programs together after the opening view, even without a peer pose', async () => {
  const { gl, trace } = gpu();
  const queue = frameQueue(gl);
  const scene = new Scene();
  const effects = [new Scene(), new Scene(), new Scene()];
  const camera = new PerspectiveCamera();
  const programs = [{ getUniforms: () => trace.push('unrelated') }];
  const renderer = {
    async compileAsync(object: Scene, view: PerspectiveCamera, target: Scene) {
      assert.equal(target, scene);
      assert.equal(view, camera);
      const index = effects.indexOf(object);
      trace.push('queued' + index);
      programs.push({ getUniforms: () => trace.push('ready' + index) });
      await Promise.resolve();
      trace.push('compiled' + index);
    },
    info: { programs },
  } as unknown as WebGLRenderer;
  await queue.prepareLaunch(renderer, scene, camera, effects);
  assert.deepEqual(trace, [
    'queued0',
    'queued1',
    'queued2',
    'compiled0',
    'compiled1',
    'compiled2',
    'ready0',
    'ready1',
    'ready2',
  ]);
});

test('background preparation ignores late arrivals, removed programs and context loss', async () => {
  for (const lost of [false, true]) {
    const { gl, trace } = gpu();
    const queue = frameQueue(gl);
    const programs: { getUniforms: () => number }[] = [];
    const renderer = {
      info: { programs },
      async compileAsync() {
        programs.push(
          { getUniforms: () => trace.push('departed') },
          { getUniforms: () => trace.push('current') },
        );
      },
    } as unknown as WebGLRenderer;
    const pending = queue.prepareLaunch(renderer, new Scene(), new PerspectiveCamera(), [new Scene()]);
    programs.shift();
    programs.push({ getUniforms: () => trace.push('later') });
    gl.isContextLost = () => lost;
    await pending;
    assert.deepEqual(trace, lost ? [] : ['current']);
  }
});

test('direct rendering prepares shadowless variants without changing the current frame', async () => {
  const { gl, trace, status } = gpu();
  const queue = frameQueue(gl);
  const shadowMap = { enabled: true };
  const renderer = {
    shadowMap,
    info: { programs: [{ getUniforms: () => trace.push('checked') }] },
    async compileAsync() {
      assert.equal(shadowMap.enabled, false);
      await Promise.resolve();
      assert.equal(shadowMap.enabled, true);
    },
  } as unknown as WebGLRenderer;
  const camera = new PerspectiveCamera(),
    scene = new Scene();
  const pending = queue.prepareDirect(renderer, scene, camera);
  assert.ok(shadowMap.enabled);
  await pending;
  status(gl.TIMEOUT_EXPIRED);
  queue.pollPreparation();
  assert.deepEqual(trace, ['submit', 'flush', 'probe']);
  status(gl.CONDITION_SATISFIED);
  queue.pollPreparation();
  assert.deepEqual(trace, ['submit', 'flush', 'probe', 'probe', 'release', 'checked']);
  renderer.compileAsync = () => {
    throw new Error('compile failed');
  };
  await assert.rejects(queue.prepareDirect(renderer, scene, camera), /compile failed/);
  assert.ok(shadowMap.enabled);
});

test('a lobby warm-up finishing during play retires its own fence without reflecting programs', async () => {
  const { gl, trace } = gpu();
  const observed: boolean[] = [];
  const queue = frameQueue(gl, (ok) => observed.push(ok));
  const renderer = {
    compileAsync: async () => {},
    info: { programs: [{ getUniforms: () => trace.push('blocking read') }] },
  } as unknown as WebGLRenderer;
  const shader = {},
    world = {};
  gl.fenceSync = () => world;
  const pending = queue.prepareStreet(renderer, new Scene(), new PerspectiveCamera());
  queue.submitted(0);
  gl.fenceSync = () => shader;
  gl.deleteSync = (fence) => trace.push(fence === world ? 'world' : 'shader');
  await pending;
  gl.clientWaitSync = (fence, flags, timeout) => {
    assert.deepEqual([flags, timeout], [0, 0]);
    trace.push(fence === world ? 'poll world' : 'poll shader');
    return gl.CONDITION_SATISFIED;
  };
  queue.pollPreparation(false);
  queue.pollPreparation();
  assert.deepEqual(trace, ['flush', 'shader']);
  assert.deepEqual(observed, []);
  assert.equal(queue.ready(), true);
  assert.deepEqual(observed, [true]);
  assert.equal(trace.at(-1), 'world');
});
