const steering = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'];

// Keyboard codes and numeric pointer IDs can hold the same control.
// Preserve a short tap only until the next physics sample. A released
// pedal, boost or handbrake must never be replayed.
export function drivingKeys() {
  const keys = new Set<string>();
  const held = new Map<string | number, string>();
  let tap: string | undefined;
  return {
    keys,
    press(code: string, source: string | number = code) {
      if (held.has(source)) return;
      if (steering.includes(code)) tap = steering.some((key) => keys.has(key)) ? undefined : code;
      held.set(source, code);
      keys.add(code);
    },
    release(code: string, source: string | number = code, cancelled = false) {
      if (held.get(source) !== code) return;
      held.delete(source);
      if (cancelled && code === tap) tap = undefined;
      for (const other of held.values()) if (other === code) return;
      keys.delete(code);
    },
    touching(code: string) {
      for (const [source, name] of held) if (typeof source === 'number' && name === code) return true;
      return false;
    },
    sample(driving: boolean): ReadonlySet<string> {
      const code = tap;
      tap = undefined;
      if (driving && code && !keys.has(code)) return new Set(keys).add(code);
      return keys;
    },
    clear() {
      tap = undefined;
      held.clear();
      keys.clear();
    },
  };
}
