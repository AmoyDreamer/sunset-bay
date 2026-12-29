import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  directViewport,
  fitBuffer,
  renderBudget,
  softwareRenderer,
} from '../../apps/game/render/renderBudget.ts';
import { makeLens } from '../../apps/game/render/lens.ts';
import { paintProbe } from '../../apps/game/render/reflections.ts';

function run(budget: ReturnType<typeof renderBudget>, count: number, ms: number) {
  const changes = [];
  for (let i = 0; i < count; i++) {
    if (budget.sample(ms)) changes.push(budget.quality());
  }
  return changes;
}

test('software rendering starts low, while masked and hardware devices start at the chosen preset', () => {
  const gl = (name: string, debug = true) =>
    ({
      RENDERER: 1,
      getExtension: () => (debug ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
      getParameter: (id: number) => (id === 2 || !debug ? name : 'WebKit WebGL'),
    }) as unknown as WebGL2RenderingContext;
  for (const name of [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
    'llvmpipe (LLVM 17.0.6, 256 bits)',
    'Microsoft Basic Render Driver',
  ]) {
    const budget = renderBudget(2, softwareRenderer(gl(name)));
    assert.equal(budget.quality(), 0);
    assert.equal(budget.quality(true), 2);
  }
  assert.equal(softwareRenderer(gl('Software Rasterizer', false)), true);
  assert.equal(softwareRenderer(gl('WebKit WebGL', false)), false);
  assert.equal(softwareRenderer(gl('ANGLE (Apple, ANGLE Metal Renderer: Apple M2)')), false);
});

test('adaptive direct rendering retains an in-budget canvas, while manual and oversized changes resize once', () => {
  const resize = vi.fn();
  const renderer = { getPixelRatio: () => 1, setDrawingBufferSize: resize };
  // A busy GPU can stall separately on both canvas dimension writes.
  assert.equal(fitBuffer(renderer, 880, 540, 0, 1, true), true);
  assert.equal(fitBuffer(renderer, 880, 540, 1, 1, true), false);
  assert.equal(resize.mock.calls.length, 0);
  assert.equal(fitBuffer(renderer, 880, 540, 0, 1, false), false);
  assert.deepEqual(resize.mock.calls, [[880, 540, 0.86]]);
  resize.mockClear();
  assert.equal(fitBuffer(renderer, 1920, 1080, 0, 1, true), false);
  assert.deepEqual(resize.mock.calls, [[1920, 1080, Math.sqrt(1.45e6 / (1920 * 1080))]]);
  resize.mockClear();
  fitBuffer(renderer, 1280, 720, 2, 1.5, false);
  fitBuffer(renderer, 1280, 720, 1, 2, true);
  assert.deepEqual(resize.mock.calls, [
    [1280, 720, 1.5],
    [1280, 720, 1.3],
  ]);
});

test('sustained pressure shrinks the viewport without rewriting an in-budget drawing buffer', () => {
  for (const [width, height, ratio] of [
    [1100, 650, 1.25],
    [880, 540, 1],
    [977, 581, 1.3],
  ] as const) {
    const canvas = {
      width: Math.floor(width * ratio),
      height: Math.floor(height * ratio),
      style: { transform: '' },
    };
    const resize = vi.fn();
    const viewport = vi.fn();
    const renderer = {
      domElement: canvas,
      getPixelRatio: () => ratio,
      setViewport: viewport,
      setDrawingBufferSize: resize,
    } as unknown as T.WebGLRenderer;
    assert.equal(fitBuffer(renderer, width, height, 0, ratio, true), true);
    const w = Math.floor(width * 0.86),
      h = Math.floor(height * 0.86);
    const camera = new T.PerspectiveCamera(65, width / height);
    const original = camera.projectionMatrix.clone();
    assert.equal(directViewport(renderer, camera, width, height, true), h + 1);
    // A one-pixel filtering border must not pan or shrink the visible frame.
    for (const point of [new T.Vector3(), new T.Vector3(2, 3, -1)]) {
      point.z -= 5;
      const a = point.clone().applyMatrix4(original);
      const b = point.clone().project(camera);
      assert.ok(Math.abs((a.x + 1) * w - (b.x + 1) * (w + 1)) < 1e-8);
      assert.ok(Math.abs((a.y + 1) * h - (b.y + 1) * (h + 1)) < 1e-8);
    }
    assert.equal(camera.aspect, width / height);
    const [x, y, vw, vh] = viewport.mock.calls[0]!;
    // Three rounds on setViewport and floors when rebinding the canvas.
    for (const integer of [Math.round, Math.floor])
      assert.deepEqual([x, y, integer(vw * ratio), integer(vh * ratio)], [0, 0, w + 1, h + 1]);
    assert.equal(canvas.style.transform, 'scale(' + canvas.width / w + ', ' + canvas.height / h + ')');
    assert.equal(directViewport(renderer, camera, width, height, false), 0);
    assert.ok(camera.projectionMatrix.equals(original));
    assert.deepEqual(viewport.mock.calls[1], [0, 0, width, height]);
    assert.equal(canvas.style.transform, '');
    assert.equal(resize.mock.calls.length, 0);
  }
});

test('slow play lowers one tier at a time, with longer recovery and a hard user ceiling', () => {
  const budget = renderBudget(2, false);
  assert.equal(budget.quality(), 2);
  assert.deepEqual(run(budget, 39, 50), []);
  assert.equal(budget.sample(50), true);
  assert.equal(budget.quality(), 1);
  assert.deepEqual(run(budget, 80, 50), [0]);
  assert.equal(budget.quality(true), 2);
  assert.deepEqual(run(budget, 408, 30), []);
  assert.deepEqual(run(budget, 550, 20), []);
  assert.deepEqual(run(budget, 50, 20), [1]);
  assert.deepEqual(run(budget, 1200, 20), [2]);
  assert.deepEqual(run(renderBudget(1, true), 1800, 20), [1]);
  assert.deepEqual(run(renderBudget(0, false), 1800, 20), []);
});

test('pause boundaries and isolated long frames do not add up to sustained pressure', () => {
  const budget = renderBudget(1, false);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(run(budget, 30, 50), []);
    budget.reset();
  }
  for (let i = 0; i < 4; i++) {
    assert.equal(budget.sample(10_000), false);
    assert.deepEqual(run(budget, 40, 20), []);
  }
  assert.equal(budget.quality(), 1);
});

test('an explicit selection takes effect immediately and stays in force during the session', () => {
  const budget = renderBudget(1, true);
  budget.select(2);
  assert.equal(budget.quality(), 2);
  assert.deepEqual(run(budget, 200, 100), []);
  assert.equal(budget.quality(true), 2);
  budget.select(0);
  assert.equal(budget.quality(true), 0);
});

test('paint reflections rest after six faces even when the capture itself exceeded the dwell time', () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const scene = new T.Scene();
  const reflectionStrength = { value: 1 };
  scene.userData.surface = { reflectionStrength };
  const hero = new T.Group();
  const panel = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  panel.name = 'bodywork';
  hero.add(panel);
  const faces: number[] = [];
  const renderer = {
    shadowMap: { autoUpdate: true },
    coordinateSystem: T.WebGLCoordinateSystem,
    extensions: { has: () => false },
    getRenderTarget: () => null,
    setRenderTarget(target: unknown, face: number) {
      if (target) faces.push(face);
    },
    render() {
      assert.equal(hero.visible, false);
      assert.equal(reflectionStrength.value, 0);
    },
  };
  const probe = paintProbe(renderer as unknown as T.WebGLRenderer, scene);
  function draw(ms: number, q = 1) {
    now = ms;
    probe(hero, q, { x: 0, z: 0, speed: 10 }, true, 0, false);
    assert.equal(renderer.shadowMap.autoUpdate, true);
    assert.equal(hero.visible, true);
    assert.equal(reflectionStrength.value, 1);
  }
  for (let i = 0; i < 6; i++) draw(i * 60);
  assert.deepEqual(faces, [0, 1, 2, 3, 4, 5]);
  assert.ok(panel.material.envMap instanceof T.CubeTexture);
  draw(360);
  draw(480);
  assert.equal(faces.length, 6);
  for (let i = 0; i < 6; i++) draw(540 + i * 60);
  assert.equal(faces.length, 12);
  hero.position.x = 15;
  draw(900);
  assert.equal(faces.length, 12);
  draw(960);
  assert.equal(faces.length, 13);
  draw(1020, 0);
  assert.equal(panel.material.envMap, null);
  assert.equal(faces.length, 13);
});

test('compact geometry is reserved for automatic low quality under sustained load', () => {
  const slow = renderBudget(0, false);
  assert.equal(slow.compact(), false);
  run(slow, 5, 1000);
  slow.reset();
  run(slow, 5, 1000);
  assert.equal(slow.compact(), false);
  run(slow, 5, 1000);
  assert.equal(slow.compact(), true);
  assert.equal(slow.compact(true), false);
  run(slow, 599, 20);
  assert.equal(slow.compact(), true);
  slow.sample(20);
  assert.equal(slow.compact(), false);
  const software = renderBudget(1, true);
  assert.equal(software.compact(), true);
  assert.equal(software.compact(true), false);
  software.select(0);
  run(software, 100, 200);
  assert.equal(software.compact(), false);
});

test('auto quality prepares the direct path once, one slow window before switching', () => {
  const prepare = vi.fn();
  const budget = renderBudget(2, false, prepare);
  run(budget, 40, 50);
  assert.equal(budget.quality(), 1);
  run(budget, 19, 50);
  assert.equal(prepare.mock.calls.length, 0);
  assert.equal(budget.sample(50), false);
  assert.equal(budget.quality(), 1);
  assert.equal(prepare.mock.calls.length, 1);
  budget.reset();
  run(budget, 39, 50);
  assert.equal(budget.quality(), 1);
  assert.equal(budget.sample(50), true);
  assert.equal(budget.quality(), 0);
  assert.equal(prepare.mock.calls.length, 1);
});

test('software, a manual preset, fast frames and one stall do not compile alternate shaders', () => {
  const prepare = vi.fn();
  run(renderBudget(2, true, prepare), 100, 50);
  const manual = renderBudget(1, false, prepare);
  manual.select(1);
  run(manual, 80, 50);
  const auto = renderBudget(1, false, prepare);
  auto.sample(7400);
  run(auto, 120, 16);
  assert.equal(prepare.mock.calls.length, 0);
});

test('direct software frames skip HDR sample queries and photos reuse the supported counts', () => {
  for (const supported of [null, new Int32Array([]), new Int32Array([2]), new Int32Array([4, 2])]) {
    const scene = new T.Scene();
    scene.userData.surface = {
      mirrorMap: {},
      mirrorMatrix: {},
      wet: {},
      time: {},
      rain: {},
      reflectionStrength: {},
    };
    const samples = vi.fn(() => supported);
    const gl = { RENDERBUFFER: 1, RGBA16F: 2, SAMPLES: 3, getInternalformatParameter: samples };
    const targets: number[] = [];
    const renderer = {
      getContext: () => gl,
      extensions: { has: () => supported !== null },
      domElement: { width: 960, height: 600 },
      setRenderTarget(target: T.WebGLRenderTarget | null) {
        if (target?.depthTexture) targets.push(target.samples);
      },
      render() {},
    } as unknown as T.WebGLRenderer;
    const lens = makeLens(renderer, scene);
    const draw = (quality: number) => {
      lens.resize(quality);
      lens.render(scene, new T.PerspectiveCamera(), 0, 0, 0, 0, 0, 0);
    };
    draw(0);
    assert.equal(samples.mock.calls.length, 0);
    draw(1);
    draw(0);
    draw(2);
    assert.deepEqual(samples.mock.calls, supported ? [[1, 2, 3]] : []);
    const limit = supported ? Math.max(0, ...supported) : 4;
    assert.deepEqual(targets, [Math.min(2, limit), limit]);
  }
});

test('a multiplayer lobby prepares the balanced fallback once without spending a slow window', () => {
  const prepare = vi.fn();
  const budget = renderBudget(1, false, prepare);
  budget.prepare();
  budget.reset();
  budget.prepare();
  assert.equal(prepare.mock.calls.length, 1);
  assert.deepEqual(run(budget, 39, 50), []);
  assert.equal(budget.sample(50), true);
  assert.equal(budget.quality(), 0);
  assert.equal(prepare.mock.calls.length, 1);
  const manual = renderBudget(1, false, prepare);
  manual.select(1);
  for (const other of [
    manual,
    renderBudget(0, false, prepare),
    renderBudget(1, true, prepare),
    renderBudget(2, false, prepare),
  ])
    other.prepare();
  assert.equal(prepare.mock.calls.length, 1);
});
