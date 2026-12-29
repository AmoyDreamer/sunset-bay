import type { PadState } from '../../apps/game/input/pad.ts';
/* global document, window, requestAnimationFrame, Option */
import { readPad, rumble, stopRumble, vibrationMode } from '../../apps/game/input/pad.ts';

const byId = (id: string) => document.getElementById(id)!;
const device = byId('device') as HTMLSelectElement;
const state = byId('state');
const feedback = byId('feedback');
const axes = (
  [
    ['gas', 'RT 油门'],
    ['brake', 'LT 制动 / 倒车'],
    ['steer', '左摇杆 · 转向'],
    ['look', '右摇杆 · 视角'],
    ['walkX', '步行 · 左右'],
    ['walkZ', '步行 · 前后'],
  ] as const
).map(([key, label]) => {
  const pedal = key === 'gas' || key === 'brake';
  const row = document.createElement('div');
  row.innerHTML = `<span>${label}</span><div class="track ${pedal ? '' : 'center'}"><i></i></div>
    <output id="${key}" aria-label="${label}" aria-live="off"></output>`;
  byId('axes').append(row);
  return { key, pedal, bar: row.querySelector('i')!, output: byId(key) as HTMLOutputElement };
});
const buttons = byId('buttons').querySelectorAll('li');

function display(values: Partial<PadState> = {}) {
  for (const { key, pedal, bar, output } of axes) {
    const v = values[key] || 0;
    const text = Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2);
    if (output.value === text) continue;
    output.value = text;
    bar.style.left = (pedal ? 0 : 50 + Math.min(0, v) * 50) + '%';
    bar.style.width = Math.abs(v) * (pedal ? 100 : 50) + '%';
  }
  for (const button of buttons) {
    const active = String(!!values[button.id as keyof PadState]);
    if (button.dataset.active !== active) button.dataset.active = active;
  }
}

const motorNames: Record<string, string> = { 'dual-rumble': '双马达接口', pulse: '单通道接口' };

let focused = document.hasFocus();
let current: Gamepad | undefined, roster: string, requested: Gamepad | undefined;
let generation = 0;
function message(action: string, text: string) {
  feedback.dataset.action = action;
  feedback.textContent = text;
}
function stop() {
  generation++;
  const pad = requested || current;
  if (pad) stopRumble(pad);
  requested = undefined;
  message('stop', '已请求停振。');
}
const labels = {
  empty: '等待手柄 · 请按一下手柄上的按键',
  ready: '已连接 · 标准映射',
  unsupported: '不支持这种映射 · 请切到标准手柄模式',
  paused: '检测已暂停 · 请回到此窗口',
  blocked: '无法访问手柄 · 请检查浏览器支持和权限',
};
function show(status: keyof typeof labels, pad?: Gamepad, values?: PadState) {
  const motor = pad && motorNames[vibrationMode(pad)];
  if (requested && (requested.index !== pad?.index || !motor)) stop();
  current = pad;
  if (state.dataset.state !== status) {
    state.dataset.state = status;
    state.textContent = labels[status];
  }
  const description = motor || (pad ? '未检测到震动接口' : '震动不可用');
  if (byId('motor').textContent !== description) {
    byId('motor').textContent = description;
    for (const key of ['light', 'heavy', 'stop']) (byId(key) as HTMLButtonElement).disabled = !motor;
  }
  display(values);
}

function poll() {
  if (!focused || document.hidden) return show('paused');
  try {
    const pads = Array.from(navigator.getGamepads()).filter(
      (p): p is Gamepad => !!p && p.connected !== false,
    );
    const signature = pads.map((p) => p.index + '/' + p.mapping).join(',');
    if (signature !== roster) {
      const previous = device.value;
      device.replaceChildren();
      for (const p of pads) device.add(new Option('手柄 ' + (p.index + 1), String(p.index)));
      if (!pads.length) device.add(new Option('未连接', ''));
      if (pads.some((p) => String(p.index) === previous)) device.value = previous;
      device.disabled = pads.length < 2;
      roster = signature;
    }
    const pad = pads.find((p) => String(p.index) === device.value);
    if (!pad) return show('empty');
    const values = readPad(pad);
    if (!values) return show('unsupported');
    show('ready', pad, values);
  } catch {
    show('blocked');
  }
}

async function sample(action: string, strength: number) {
  const index = current?.index;
  poll();
  if (!current || current.index !== index || (byId(action) as HTMLButtonElement).disabled) return;
  requested = current;
  const attempt = ++generation;
  message(action, action === 'light' ? '已请求轻振，请凭手感确认。' : '已请求重振，请凭手感确认。');
  if (!(await rumble(requested, strength)) && attempt === generation) {
    message('failed', '震动请求未完成，请检查手柄连接、浏览器权限与震动设置。');
  }
}
byId('light').onclick = () => sample('light', 0.2);
byId('heavy').onclick = () => sample('heavy', 1);
byId('stop').onclick = stop;
device.onchange = poll;
window.addEventListener('gamepaddisconnected', (e) => {
  if (current && current.index === e.gamepad.index) show('empty');
});
function focusChanged() {
  focused = document.hasFocus();
  poll();
}
function suspend() {
  focused = false;
  show('paused');
}
window.addEventListener('blur', suspend);
window.addEventListener('focus', focusChanged);
window.addEventListener('pagehide', suspend);
window.addEventListener('pageshow', focusChanged);
document.addEventListener('visibilitychange', focusChanged);
function frame() {
  poll();
  requestAnimationFrame(frame);
}
frame();
