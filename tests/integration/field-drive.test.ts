import { driveLabels } from '../../modules/localization/locales/field.ts';
import { expect, test } from 'vitest';
import { rendererClass } from '../../apps/game/render/renderBudget.ts';
import { watchDraws, driveWindow, type DriveRecord } from '../../apps/game/fieldTiming.ts';
import { combineDrives } from '../scenarios/field-drive-results.ts';

function record(seat: number): DriveRecord {
  const sample = driveWindow('fence');
  sample.dial(88);
  sample.submit(658, 3595, true);
  sample.complete(3786);
  sample.submit(3810, 3812, true);
  sample.complete(5000);
  return {
    ...sample.result(),
    seat,
    batch: '0318',
    build: '0011223344556677',
    host: seat === 1,
    chapter: 5,
    independent: false,
    full: true,
    stable: true,
    language: seat % 2 ? 'zh-CN' : 'en',
  };
}

test('a field sample separates first motion, confirmation, submission cost and boundary silence', () => {
  expect(record(1)).toMatchObject({
    frames: 2,
    dialMs: 88,
    submitMs: 3595,
    firstMs: 3786,
    maxDrawMs: 2937,
    silenceMs: 3786,
    worstMs: 1214,
  });
  const sample = driveWindow('fence');
  sample.complete(10); // previous view
  sample.submit(100, 110, false);
  sample.complete(250);
  sample.submit(450, 600, true);
  sample.complete(8000);
  sample.dial(8010);
  expect(sample.result()).toMatchObject({
    frames: 1,
    firstMs: null,
    submitMs: 600,
    dialMs: null,
    worstMs: null,
    silenceMs: 7750,
  });
  const hardware = driveWindow('submit');
  hardware.submit(20, 25, true);
  hardware.submit(7990, 8800, true);
  expect(hardware.result()).toMatchObject({
    frames: 1,
    submitMs: 25,
    firstMs: null,
    silenceMs: 7975,
    maxDrawMs: 810,
  });
});

test('six matching local windows never certify device independence or merge incompatible clocks', () => {
  const rows = [1, 2, 3, 4, 5, 6].map(record);
  expect(combineDrives(rows)).toMatchObject({ eligible: true, declaredIndependent: false });
  expect(combineDrives(rows.map((r) => ({ ...r, independent: true })))).toMatchObject({
    declaredIndependent: true,
  });
  for (const change of [
    { full: false },
    { stable: false },
    { host: false },
    { dialMs: null },
    { firstMs: null },
  ]) {
    expect(combineDrives([{ ...rows[0], ...change }, ...rows.slice(1)]).eligible).toBe(false);
  }
  for (const change of [
    { seat: 2 },
    { build: 'deadbeefdeadbeef' },
    { batch: '9090' },
    { chapter: 3 },
    { extra: 'secret' },
    { frames: -1 },
    { mode: 'submit' },
    { firstMs: 1 },
    { dialMs: 8000 },
    { language: 'xx' },
    { stable: 'false' },
  ]) {
    expect(() => combineDrives([{ ...rows[0], ...change }, ...rows.slice(1)])).toThrow();
  }
  expect(() => combineDrives(rows.slice(0, 5))).toThrow();
});

test('masked names, software rasterizers and hardware have distinct evidence', () => {
  for (const name of ['', 'WebKit WebGL', 'Mozilla', 'ANGLE', 'Unknown', 'WebGL 2.0', 'unrecognized'])
    expect(rendererClass(name)).toBe('unknown');
  for (const name of [
    'ANGLE Metal Renderer: Apple M4',
    'Adreno (TM) 640',
    'ANGLE (Intel, Intel UHD Graphics)',
    'NVIDIA GeForce RTX',
  ])
    expect(rendererClass(name)).toBe('hardware');
  for (const name of ['ANGLE (Apple, SwiftShader)', 'llvmpipe', 'Microsoft Basic Render Driver'])
    expect(rendererClass(name)).toBe('software');
});

test('the kit confirms queued draws in order without waiting or counting a parked frame as motion', () => {
  const sample = driveWindow('fence');
  const released: number[] = [];
  let next = 0,
    status = 0;
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    ALREADY_SIGNALED: 2,
    CONDITION_SATISFIED: 3,
    TIMEOUT_EXPIRED: 0,
    WAIT_FAILED: 4,
    fenceSync: () => ++next,
    deleteSync: (id: number) => released.push(id),
    clientWaitSync: (_: unknown, flags: number, timeout: number) => {
      expect([flags, timeout]).toEqual([0, 0]);
      return status;
    },
  } as unknown as WebGL2RenderingContext;
  let failures = 0;
  const watch = watchDraws(gl, sample.complete, () => failures++);
  sample.submit(0, 5, false);
  watch.submit();
  watch.poll(20);
  sample.submit(20, 25, true);
  watch.submit();
  expect(sample.result().frames).toBe(0);
  status = 3;
  watch.poll(42);
  expect(sample.result()).toMatchObject({ frames: 2, firstMs: 42, submitMs: 25 });
  expect(sample.pacing()).toEqual({ submissions: 2, p95Ms: 20 });
  watch.submit();
  status = 4;
  watch.poll(50);
  watch.submit();
  watch.dispose();
  expect(failures).toBe(1);
  expect(sample.result().frames).toBe(2);
  expect(released).toEqual([1, 2, 3]);

  const pending = watchDraws(gl, sample.complete, () => failures++);
  for (let i = 0; i < 20; i++) pending.submit();
  expect(failures).toBe(2);
  expect(next).toBeLessThan(23);
  pending.dispose();
  const last = watchDraws(gl, sample.complete, () => failures++);
  last.submit();
  last.dispose();
  expect(new Set(released).size).toBe(next);
  expect(released.length).toBe(next);
});

test('a failed fence cannot be confirmed and pacing excludes the open boundary', () => {
  const sample = driveWindow('fence');
  sample.submit(0, 5, true);
  sample.submit(7990, 8000, true);
  const gl = { fenceSync: () => null } as unknown as WebGL2RenderingContext;
  let failed = 0;
  const watch = watchDraws(gl, sample.complete, () => failed++);
  watch.submit();
  watch.poll(25);
  watch.dispose();
  expect(failed).toBe(1);
  expect(sample.pacing()).toEqual({ submissions: 1, p95Ms: null });
  expect(sample.result()).toMatchObject({ firstMs: null, frames: 0, silenceMs: 8000, maxDrawMs: 10 });
});

test('hardware results require six valid confirmations, separate from self-reported independence', () => {
  const details = { backend: 'hardware', submissions: 3, p95Ms: 97, quality: 2 };
  const rows = [1, 2, 3, 4, 5, 6].map((i) => ({ ...record(i), details }));
  expect(combineDrives(rows)).toMatchObject({ hardware: true, declaredIndependent: false });
  expect(combineDrives(rows.map((r) => record(r.seat))).hardware).toBe(false);
  const submitted = rows.map((r) => ({
    ...r,
    details: { ...details, submissions: 2 },
    mode: 'submit',
    firstMs: null,
  }));
  expect(combineDrives(submitted).hardware).toBe(false);
  for (const change of [
    { stable: false },
    { firstMs: null },
    { details: { ...details, backend: 'unknown' } },
    { details: { ...details, backend: 'software' } },
  ])
    expect(combineDrives([{ ...rows[0], ...change }, ...rows.slice(1)]).hardware).toBe(false);
  for (const bad of [
    null,
    undefined,
    {},
    { ...details, gpu: 'secret' },
    { ...details, backend: 'other' },
    { ...details, submissions: 1 },
    { ...details, p95Ms: null },
    { ...details, p95Ms: 8000 },
    { ...details, quality: 3 },
  ])
    expect(() => combineDrives([{ ...rows[0], details: bad }, ...rows.slice(1)])).toThrow();
  expect(() => combineDrives([record(1), ...rows.slice(1)])).toThrow();
});

test('both field panels have the same nonempty labels', () => {
  const { en, 'zh-CN': zh } = driveLabels;
  assertLabels(en, zh);
  function assertLabels(left: Record<string, string>, right: Record<string, string>) {
    expect(Object.keys(left).sort()).toEqual(Object.keys(right).sort());
    for (const key of Object.keys(left)) {
      expect(left[key]).toMatch(/^[^\p{Script=Han}]+$/u);
      expect(right[key]).toMatch(/\p{Script=Han}/u);
    }
  }
});

test('the longest confirmation gap retains its own callback pause, even across a batch', () => {
  const sample = driveWindow('fence');
  expect(sample.gap()).toBeNull();
  sample.submit(10, 15, true);
  sample.complete(50);
  sample.submit(51, 55, true);
  sample.frameEnd(58);
  sample.frameStart(100);
  sample.submit(109, 112, true);
  sample.frameEnd(115);
  sample.frameStart(880);
  sample.complete(900);
  sample.complete(900);
  sample.submit(901, 920, true);
  sample.frameEnd(925);
  sample.frameStart(1705);
  sample.complete(1710);
  sample.submit(1712, 1714, true);
  sample.complete(8000);
  expect(sample.result()).toMatchObject({ frames: 4, worstMs: 850 });
  expect(sample.gap()).toEqual({ endMs: 900, betweenMs: 765, submissions: 2 });
});

test('a timer completion clips an outstanding callback pause to each gap', () => {
  const sample = driveWindow('fence');
  sample.frameEnd(1);
  sample.submit(10, 20, true);
  sample.complete(200);
  sample.submit(210, 215, true);
  sample.complete(300);
  sample.frameStart(405);
  sample.submit(410, 415, true);
  sample.complete(440);
  expect(sample.gap()).toEqual({ endMs: 440, betweenMs: 105, submissions: 1 });
});

test('gap diagnostics are bounded and cannot mix with older six-seat records', () => {
  const gap = { endMs: 5000, betweenMs: 1200, submissions: 1 };
  const details = { backend: 'hardware', submissions: 2, p95Ms: 217, quality: 1, gap };
  const rows = [1, 2, 3, 4, 5, 6].map((i) => ({ ...record(i), details }));
  expect(combineDrives(rows).hardware).toBe(true);
  for (const bad of [
    null,
    undefined,
    { ...gap, extra: 1 },
    { ...gap, endMs: 1200 },
    { ...gap, endMs: 8000 },
    { ...gap, betweenMs: 1215 },
    { ...gap, submissions: 3 },
  ])
    expect(() =>
      combineDrives([{ ...rows[0], details: { ...details, gap: bad } }, ...rows.slice(1)]),
    ).toThrow();
  const older = { backend: 'hardware', submissions: 2, p95Ms: 217, quality: 1 };
  expect(() => combineDrives([{ ...rows[0], details: older }, ...rows.slice(1)])).toThrow();
});
