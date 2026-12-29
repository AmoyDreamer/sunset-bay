import { driveLabels } from '../../modules/localization/locales/field.ts';
import type { Game } from './state.ts';
import { element as $ } from './ui/elements.ts';
import { locale, onLocaleChange } from './ui/locale.ts';
import { driveWindow, watchDraws, type DriveRecord } from './fieldTiming.ts';

// Only the local field kit includes this UI. Never collect addresses, identity,
// raw clocks, save data, WebGL strings or room identifiers in a record.
export function fieldMeter(
  g: Game,
  build: string,
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  backend: NonNullable<DriveRecord['details']>['backend'],
) {
  let observer: ReturnType<typeof watchDraws> | undefined;
  let quality: number | 'mixed' | null = null;
  const panel = document.createElement('details');
  panel.style.cssText = 'margin:12px 0;padding:12px;background:#101423;border-radius:12px;line-height:1.6';
  panel.innerHTML = `<summary id="fieldTitle" style="cursor:pointer"></summary>
    <p id="fieldHelp"></p>
    <label><span id="fieldBatchLabel"></span> <input id="fieldBatch" inputmode="numeric" maxlength="4" size="5"></label>
    <label><span id="fieldSeatLabel"></span> <select id="fieldSeat"></select></label>
    <label style="display:block"><input type="checkbox" id="fieldDevice"> <span id="fieldConfirm"></span></label>
    <button id="fieldArm"></button> <button id="fieldSave" hidden></button>
    <div role="status" id="fieldStatus"></div>`;
  $('menu').querySelector('nav')!.before(panel);
  const batch = panel.querySelector<HTMLInputElement>('#fieldBatch')!;
  const device = panel.querySelector<HTMLInputElement>('#fieldDevice')!;
  const seat = panel.querySelector<HTMLSelectElement>('#fieldSeat')!;
  for (let i = 1; i <= 6; i++) seat.add(new Option(String(i)));
  const arm = panel.querySelector<HTMLButtonElement>('#fieldArm')!;
  const save = panel.querySelector<HTMLButtonElement>('#fieldSave')!;
  let invalid: 'invalid' | 'park' | undefined;
  let armed = false,
    stable = true,
    full = false;
  let record: DriveRecord | undefined;
  let active: ReturnType<typeof driveWindow> | undefined;
  let origin = 0,
    start = 0;
  const elapsed = () => Math.floor(performance.now() - origin);
  const rolling = () => Math.abs(g.car.speed) * 3.6 >= 0.5;
  const parked = () => !g.foot && !g.ride && !g.dialogue && g.inside === null && !rolling();
  function show() {
    const copy = driveLabels[locale()];
    $('fieldTitle').textContent = copy.title + (active ? ' ●' : armed ? ' ▸' : record ? ' ✓' : '');
    $('fieldHelp').textContent = copy.help;
    $('fieldBatchLabel').textContent = copy.batch;
    $('fieldSeatLabel').textContent = copy.seat;
    $('fieldConfirm').textContent = copy.device;
    arm.textContent = armed ? copy.cancel : copy.arm;
    arm.disabled = !!active;
    for (const node of [batch, seat, device]) node.disabled = armed || !!active;
    save.hidden = !record;
    save.textContent = copy.save;
    $('fieldStatus').textContent = invalid
      ? copy[invalid]
      : armed
        ? copy.ready
        : active
          ? copy.recording
          : record
            ? (record.full && record.stable ? copy.full : copy.interrupted) +
              ' · ' +
              record.frames +
              (record.mode === 'fence' ? copy.completed : copy.submitted)
            : '';
  }
  arm.onclick = () => {
    invalid = !/^\d{4}$/.test(batch.value) ? 'invalid' : !armed && !parked() ? 'park' : undefined;
    if (!invalid) {
      armed = !armed;
      record = undefined;
    }
    show();
  };
  save.onclick = () => {
    if (!record) return;
    const link = document.createElement('a');
    link.download = 'drive-' + record.batch + '-' + record.seat + '.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(record)], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  function interrupted() {
    if (active) stable = false;
  }
  document.addEventListener('visibilitychange', interrupted);
  window.addEventListener('offline', interrupted);
  $('world').addEventListener('webglcontextlost', interrupted);
  const pause = new MutationObserver(interrupted);
  const dial = new MutationObserver(() => {
    if (active && Number($('speed').textContent) > 0) active.dial(elapsed());
  });
  function begin() {
    if (!armed || g.paused || document.hidden) return;
    if (!parked()) {
      armed = false;
      invalid = 'park';
      show();
      return;
    }
    origin = performance.now();
    armed = false;
    const sample = driveWindow('fenceSync' in gl ? 'fence' : 'submit');
    quality = null;
    // Reuse the game's software fence. Only accelerated paths need a probe.
    if (backend !== 'software' && 'fenceSync' in gl) observer = watchDraws(gl, sample.complete, interrupted);
    active = sample;
    const members = g.network.members.sort().join();
    const team = g.team?.id;
    const chapter = () => (g.team ? g.team.chapter + 1 : 0);
    const settings = {
      batch: batch.value,
      seat: Number(seat.value),
      independent: device.checked,
      host: g.network.host,
      language: locale(),
      chapter: chapter(),
      build,
    };
    full = stable = true;
    function check() {
      const ids = g.network.members;
      if (ids.length !== 6) full = false;
      if (
        !g.network.online ||
        members !== ids.sort().join() ||
        settings.host !== g.network.host ||
        team !== g.team?.id ||
        settings.chapter !== chapter() ||
        g.paused ||
        g.foot ||
        g.ride ||
        g.dialogue ||
        g.inside !== null ||
        document.hidden
      )
        stable = false;
    }
    check();
    const interval = setInterval(check, 200);
    pause.observe($('menu'), { attributeFilter: ['open'] });
    dial.observe($('speed'), { childList: true, subtree: true, characterData: true });
    setTimeout(() => {
      clearInterval(interval);
      dial.disconnect();
      pause.disconnect();
      observer?.dispose();
      observer = undefined;
      check();
      record = {
        ...settings,
        ...sample.result(),
        stable,
        full,
        details: { backend, quality, ...sample.pacing(), gap: sample.gap() },
      };
      active = undefined;
      show();
    }, 8000);
    show();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey && ['KeyW', 'ArrowUp'].includes(e.code)) begin();
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as Element).closest?.('[data-key="KeyW"]')) begin();
    },
    true,
  );
  onLocaleChange(show);
  show();
  return {
    frameStart() {
      active?.frameStart(elapsed());
    },
    frameEnd() {
      active?.frameEnd(elapsed());
    },
    beforeDraw(tier: number) {
      if (!active) return;
      observer?.poll(elapsed());
      start = elapsed();
      if (start < 8000) quality = quality === null || quality === tier ? tier : 'mixed';
    },
    submitted() {
      if (!active) return;
      const end = elapsed();
      active.submit(start, end, rolling());
      if (end < 8000) observer?.submit();
    },
    completed(ok: boolean) {
      if (!ok) interrupted();
      else active?.complete(elapsed());
    },
  };
}
