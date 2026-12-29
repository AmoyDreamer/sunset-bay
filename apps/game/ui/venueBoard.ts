import type { AudioEngine } from '../state.ts';

import type { Round } from '../gameplay/outings.ts';
type BoardUI = {
  button: (title: string, action: () => void, primary: boolean) => HTMLButtonElement;
  line: HTMLElement;
  name: HTMLElement;
  buttons: HTMLElement;
  audio: Pick<AudioEngine, 'cue'>;
  done: () => void;
};
import { t, locale, onLocaleChange } from './locale.ts';
import { ingredients, planets, instructions, meter, play } from '../gameplay/outings.ts';

const gold = '#ffe480',
  sky = '#8ae8f8',
  rose = '#ff90b0',
  white = '#fffcf6',
  tau = 2 * Math.PI;
const colors = [gold, sky, rose];
function rect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string | CanvasGradient,
) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
function arc(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, stroke = 0) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  if (stroke) {
    c.lineWidth = stroke;
    c.strokeStyle = color;
    c.stroke();
  } else {
    c.fillStyle = color;
    c.fill();
  }
}
function label(
  c: CanvasRenderingContext2D,
  s: string | number,
  x: number,
  y: number,
  size: number,
  color = white,
  maxWidth = 300,
) {
  c.fillStyle = color;
  c.font = 'bold ' + size + 'px Arial, PingFang SC, sans-serif';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText(String(s), x, y, maxWidth);
}
function path(c: CanvasRenderingContext2D, color: string, ...p: number[]) {
  c.beginPath();
  c.moveTo(p[0]!, p[1]!);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i]!, p[i + 1]!);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

// The gallery puzzle uses the same original painted panel as its exhibition.
export function paintBay(c: CanvasRenderingContext2D, w: number, h: number, palette = 0) {
  c.save();
  c.scale(w / 1024, h / 256);
  const themes = [
    ['#546bb2', '#ed818d', '#ffd473', '#105874', '#07374b'],
    ['#17384d', '#188fa7', '#fdd7a1', '#536b80', '#102339'],
    ['#202749', '#664486', '#ed749e', '#3c4586', '#151d3f'],
  ][palette % 3]!;
  const a = c.createLinearGradient(0, 0, 0, 165);
  themes.slice(0, 3).forEach((p, i) => a.addColorStop(i * 0.5, p));
  rect(c, 0, 0, 1024, 256, a);
  arc(c, 265, 99, 69, '#ffedb5');
  for (let i = 0; i < 3; i++) {
    const x = 460 + i * 54,
      y = 47 + 17 * Math.sin(i * 4);
    path(c, themes[4]!, x - 20, y - 9, x, y - 1, x + 20, y - 11, x, y + 6);
  }
  rect(c, 0, 156, 1024, 130, themes[3]!);
  for (let i = 0; i < 50; i++)
    rect(c, 190 + Math.sin(i * 1.33) * 53, 156 + i * 2, 121 - i * 1.8, 1, '#ffce81');
  path(c, themes[4]!, 0, 105, 69, 149, 180, 158, 388, 220, 463, 256, 0, 256);
  for (let i = 0; i < 24; i++) {
    const y = 156 + Math.sin(i * 0.31) * 3,
      x = 638 + i * 17,
      h = 15 + Math.sin(i * 8) * 9 + i * 1.3;
    rect(c, x, y - h, 18, h + 1, themes[4]!);
  }
  path(c, '#fff3e2', 763, 26, 763, 176, 663, 176);
  path(c, '#ff965d', 772, 73, 843, 181, 772, 176);
  path(c, '#f15755', 638, 182, 861, 188, 822, 208, 668, 204);
  for (let i = 0; i < 21; i++) rect(c, i * 49, 212 + 17 * Math.sin(i), 83, 2, '#fde7b994');
  for (const x of [63, 114, 932, 1012]) {
    const y = x < 200 ? 38 : 56;
    const green = themes[4]!;
    path(c, green, x - 14, 202, x - 4, y, x + 1, y, x + 3, 200);
    for (const j of [-1, 1])
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.moveTo(x, y);
        c.quadraticCurveTo(x + 32 * j, y - 61 + i * 20, x + j * (30 + i * 30), y + 6 + i * 22);
        c.quadraticCurveTo(x + 25 * j, y - 30 + i * 18, x, y + 12);
        c.fill();
      }
  }
  c.restore();
}

function paintGame(c: CanvasRenderingContext2D, r: Round, now: number, reference?: HTMLCanvasElement) {
  const w = 1024,
    h = 256;
  rect(c, 0, 0, w, h, '#111c30');
  for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 32) rect(c, x, y, 2, 2, '#394961');
  switch (r.id) {
    case 3: {
      const count = r.orders[r.index]!.length;
      (r.reading ? r.orders[r.index]! : Array.from({ length: count }, (_, i) => r.served[i])).forEach(
        (id, i) => {
          const x = 512 + (i - (count - 1) * 0.5) * 196;
          const tone = (id === undefined ? undefined : colors[id]) || '#36465c';
          // The English ingredients need a wider tile at phone scale.
          const wide = locale() === 'en';
          if (wide) {
            rect(c, x - 42, 52, 84, 98, tone);
            for (const sign of [-1, 1]) arc(c, x + sign * 42, 101, 49, tone);
          } else arc(c, x, 101, 61, tone);
          label(
            c,
            id === undefined ? '?' : t(ingredients[id]!),
            x,
            103,
            wide ? 34 : 40,
            id === undefined ? '#aec1df' : '#182332',
            160,
          );
          label(c, String(i + 1), x, 208, 37, tone);
        },
      );
      break;
    }
    case 4: {
      const { pos, goal, half, inside } = meter(r, now);
      for (let i = 0; i < 3; i++)
        arc(c, 446 + i * 66, 53, 18, i < r.hits ? gold : '#576175', i < r.hits ? 0 : 4);
      rect(c, 48, 131, 928, 48, '#41506d');
      rect(c, 48 + (goal - half) * 928, 119, half * 1856, 72, gold);
      const x = 48 + pos * 928;
      path(c, sky, x - 21, 90, x + 21, 90, x, 119);
      rect(c, x - 8, 110, 16, 97, inside ? '#dd456b' : white);
      break;
    }
    case 5: {
      r.steps.forEach((v, i) => {
        const x = 174 + 333 * i,
          angle = (v * Math.PI) / 2;
        arc(c, x, 119, 77, '#58708b', 4);
        arc(c, x, 119, 15, gold);
        arc(c, x, 42, 26, white, 3);
        arc(c, x + 77 * Math.sin(angle), 119 - 77 * Math.cos(angle), 18, colors[i]!);
        label(c, t(planets[i]!), x, 222, 36, colors[i]);
      });
      break;
    }
    case 6: {
      for (let i = 0; i < 21; i++) {
        const x = 125 + (i % 7) * 129,
          y = 49 + Math.floor(i / 7) * 79;
        rect(c, x - 61, y - 36, 122, 72, '#184662');
        if (r.reefs.includes(i)) {
          path(c, '#a78a72', x - 41, y + 23, x - 11, y - 31, x + 7, y, x + 24, y - 12, x + 43, y + 23);
        } else if (i === r.diver) {
          arc(c, x, y, 29, gold);
          rect(c, x - 19, y - 13, 38, 19, '#1c3245');
          arc(c, x + 6, y - 6, 5, white);
        } else if (r.lost.includes(i)) {
          arc(c, x, y - 7, 22, rose);
          rect(c, x - 25, y, 50, 20, '#184662');
          for (let k = -1; k <= 1; k++) rect(c, x + 12 * k - 3, y, 6, 22, rose);
        }
      }
      break;
    }
    case 7:
      for (let i = 0; i < 4; i++) {
        c.drawImage(reference!, 256 * r.tiles[i]!, 0, 256, 256, i * 256 + 3, 0, 250, 256);
        arc(c, i * 256 + 128, 219, 29, '#19253feb');
        label(c, String(i + 1), i * 256 + 128, 221, 37);
      }
      break;
    case 8: {
      const { water, sun } = r.crops[r.index]!;
      (
        [
          [r.water, water, '水分', sky],
          [r.sun, sun, '光照', gold],
        ] as const
      ).forEach(([value, target, title, color], i) => {
        const y = 73 + 112 * i;
        label(c, t(title), 98, y, 43, color, 144);
        for (let j = 0; j < 12; j++) rect(c, 176 + j * 52, y - 25, 45, 50, j < value ? color : '#2c3c56');
        const x = 172 + target * 52;
        path(c, white, x - 11, y - 46, x + 11, y - 46, x, y - 28);
        label(c, value + ' / ' + target, 913, y, 41, value > target ? rose : white);
      });
      break;
    }
  }
}

// Text equivalents stay in the same polite live region as the instructions.
function describe(r: Round) {
  const list = (items: (number | string)[], separator = '、') =>
    items.join(locale() === 'en' ? ', ' : separator);
  if (r.id === 3)
    return (
      list(
        (r.reading ? r.orders[r.index]! : r.served).map((k: number) => t(ingredients[k]!)),
        '，',
      ) || t('开始配料')
    );
  if (r.id === 4) return t('目标在横轴的 {percent}% 处。', { percent: Math.round(r.target[r.hits]! * 100) });
  if (r.id === 5)
    return t('由内向外，行星依次在{positions}方', {
      positions: list(r.steps.map((k: number) => t(['上', '右', '下', '左'][k]!))),
    });
  if (r.id === 6) {
    const cell = (i: number) => t('{row} 行 {col} 列', { row: 1 + Math.floor(i / 7), col: 1 + (i % 7) });
    return t('你在{player}。水母在{jellies}。礁石在{reefs}', {
      player: cell(r.diver),
      jellies: list(r.lost.map(cell)),
      reefs: list(r.reefs.map(cell)),
    });
  }
  if (r.id === 7)
    return t('从左到右显示{panels}', {
      panels: list(
        r.tiles.map((k: number) => t(['左岸椰树', '日落与鸟', '帆船船头', '船尾与右岸椰树'][k]!)),
        '，',
      ),
    });
  const goal = r.crops[r.index]!;
  return t('水分 {water}，目标 {waterTarget}。光照 {light}，目标 {lightTarget}', {
    water: r.water,
    waterTarget: goal.water,
    light: r.sun,
    lightTarget: goal.sun,
  });
}

// Reuse the dialogue buttons so keyboard focus, gamepad and touch all use
// the same event handlers. Only the timing game requests additional frames.
export function showBoard(round: Round, { button, line, name, buttons, audio, done }: BoardUI) {
  const doc = document;
  const canvas = doc.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  canvas.setAttribute?.(
    'style',
    'display:block;width:100%;height:auto;max-height:28vh;object-fit:contain;margin:8px auto 0;border-radius:8px',
  );
  canvas.setAttribute?.('role', 'img');
  const c = canvas.getContext('2d')!;
  let reference: HTMLCanvasElement | undefined;
  if (round.id === 7) {
    reference = doc.createElement('canvas');
    reference.width = 1024;
    reference.height = 256;
    paintBay(reference.getContext('2d')!, 1024, 256);
  }
  let frame: number | undefined,
    closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    unsubscribe();
    if (frame !== undefined) cancelAnimationFrame(frame);
    doc.removeEventListener?.('keydown', arrows);
    canvas.remove?.();
  };
  function arrows(e: KeyboardEvent) {
    if (closed || e.ctrlKey || e.altKey || e.metaKey) return;
    const actions = [...buttons.children] as HTMLButtonElement[];
    const number = Number(e.key) - 1;
    if (actions[number]) {
      e.preventDefault();
      if (!e.repeat) press(number);
      return;
    }
    const i = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code);
    if (round.id !== 6) {
      if (i === 2 || i === 3) {
        e.preventDefault();
        const at = Math.max(0, actions.indexOf(doc.activeElement as HTMLButtonElement));
        actions[(at + (i === 2 ? -1 : 1) + actions.length) % actions.length]!.focus();
      }
      return;
    }
    if (i >= 0) {
      e.preventDefault();
      if (!e.repeat) press(i);
    }
  }
  function press(i: number) {
    if (closed) return;
    const progress = () =>
      'index' in round
        ? round.index
        : round.id === 4
          ? round.hits
          : round.id === 6
            ? 3 - round.lost.length
            : 0;
    const priorStage = progress();
    play(round, i, performance.now());
    if (round.won) {
      stop();
      done();
      return;
    }
    if (progress() > priorStage) audio.cue('passed');
    redraw(i);
  }
  function redraw(focus = 0) {
    const { text, options } = instructions(round);
    name.textContent = t(round.message) || text;
    line.textContent = round.message ? text : '';
    line.appendChild(canvas);
    canvas.setAttribute?.('aria-label', describe(round));
    buttons.replaceChildren();
    let focused: HTMLButtonElement | undefined;
    options.forEach((title, i) => {
      const b = button(title, () => press(i), options.length === 1 || (round.id === 4 && i === 0));
      if (i === Math.min(options.length - 1, focus)) focused = b;
    });
    focused?.focus();
    paintGame(c, round, performance.now(), reference);
    if (round.id === 4 && frame === undefined && round.start !== null) {
      const tick = (now: number) => {
        if (closed) return;
        paintGame(c, round, now);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
  }
  const unsubscribe = onLocaleChange(() => {
    if (!closed) redraw(Math.max(0, [...buttons.children].indexOf(doc.activeElement as HTMLButtonElement)));
  });
  doc.addEventListener?.('keydown', arrows);
  redraw();
  return stop;
}
