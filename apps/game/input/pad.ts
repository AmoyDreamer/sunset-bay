interface Motor {
  effects?: readonly string[];
  playEffect?(
    mode: 'dual-rumble',
    params: { duration: number; weakMagnitude: number; strongMagnitude: number },
  ): unknown;
  pulse?(power: number, duration: number): unknown;
  reset?(): unknown;
}
export interface PadDevice extends Motor {
  readonly id?: string;
  readonly index?: number;
  readonly connected?: boolean;
  readonly mapping?: string;
  readonly axes?: ArrayLike<number> | undefined;
  readonly buttons?: { readonly [index: number]: number | { value?: number; pressed?: boolean } };
  readonly vibrationActuator?: Motor | null;
  readonly hapticActuators?: ArrayLike<Motor | null>;
}
export type PadState = NonNullable<ReturnType<typeof readPad>>;
// Web Gamepad "standard" layout. Inputs are read-only snapshots. Button
// edges belong to the caller, so this also works across fixed simulation steps.
function unit(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;
}

function axis(value: number, deadZone: number) {
  const magnitude = Math.abs(value);
  return magnitude <= deadZone ? 0 : (Math.sign(value) * (magnitude - deadZone)) / (1 - deadZone);
}

export function readPad(gamepad?: PadDevice | null) {
  if (
    !gamepad ||
    gamepad.connected === false ||
    (gamepad.mapping !== undefined && gamepad.mapping !== 'standard')
  )
    return null;
  const { axes, buttons } = gamepad;
  if (!axes || !buttons) return null;

  const x = unit(axes[0]),
    z = unit(axes[1]);
  const radius = Math.hypot(x, z);
  const scale = radius > 0.16 ? axis(Math.min(1, radius), 0.16) / radius : 0;
  function value(i: number) {
    const button = buttons![i];
    return unit(typeof button === 'number' ? button : (button?.value ?? (button?.pressed ? 1 : 0)));
  }
  const down = (i: number) => {
    const button = buttons[i];
    return (typeof button !== 'number' && button?.pressed === true) || value(i) >= 0.5;
  };
  const trigger = (i: number) => axis(Math.max(0, value(i)), 0.04);
  return {
    steer: axis(x, 0.14),
    gas: trigger(7),
    brake: trigger(6),
    boost: down(0),
    handbrake: down(1),
    look: axis(unit(axes[2]), 0.16),
    walkX: scale ? x * scale : 0,
    walkZ: scale ? z * scale : 0,
    interact: down(2),
    camera: down(3),
    reset: down(8),
    pause: down(9),
  };
}

// Pick one output before dispatch. A late rejection or "preempted" result
// must never restart vibration after a pause or controller change.
function actuator(source: PadDevice) {
  try {
    const motors = [source.vibrationActuator, ...Array.from(source.hapticActuators ?? []), source];
    const dual = motors.find(
      (m) => typeof m?.playEffect === 'function' && (!m.effects || m.effects.includes('dual-rumble')),
    );
    if (dual) return { motor: dual, mode: 'dual-rumble' };
    const single = motors.find((m) => typeof m?.pulse === 'function');
    if (single) return { motor: single, mode: 'pulse' };
  } catch {
    // Reading a detached actuator can throw even if the buttons still work.
  }
  return null;
}

export function vibrationMode(source: PadDevice) {
  return actuator(source)?.mode ?? '';
}

async function vibrate(source: PadDevice, level: number) {
  try {
    if (!source || (level && source.connected === false)) return false;
    const output = actuator(source);
    if (!output) return false;
    const { motor, mode } = output;
    if (!level && typeof motor.reset === 'function') {
      await motor.reset();
      return true;
    }
    const duration = level ? Math.round(45 + 120 * level) : 0;
    const weakMagnitude = level ? 0.16 + 0.5 * level : 0;
    const strongMagnitude = 0.8 * level;
    const result =
      mode === 'dual-rumble'
        ? await motor.playEffect!('dual-rumble', { duration, weakMagnitude, strongMagnitude })
        : await motor.pulse!(Math.max(weakMagnitude, strongMagnitude), duration);
    return result !== false && result !== 'preempted';
  } catch {
    return false;
  }
}

export function rumble(source: PadDevice, strength: unknown) {
  const level = unit(strength);
  if (level > 0) return vibrate(source, level);
}

export function stopRumble(source: PadDevice) {
  return vibrate(source, 0);
}
