export type Language = 'zh-CN' | 'en';
export type Preference = Language | 'auto';
export type Params = Record<string, unknown>;
export type Listener = (language: Language) => void;
interface LocaleStorage {
  getItem(key: string): string | null | undefined;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
import ui from './locales/ui.ts';
import story from './locales/story.ts';
import multiplayer from './locales/multiplayer.ts';
import city from './locales/city.ts';

// The source text is also the offline fallback. No locale, name or translation
// participates in room identity, save validation or the simulation.
export const catalogs = { ui, story, multiplayer, city };
const english: Record<string, string> = /* @__PURE__ */ Object.assign(
  /* @__PURE__ */ Object.create(null),
  city,
  story,
  multiplayer,
  ui,
);
export const preferenceKey = 'sunset-bay-language';
export const supported = ['zh-CN', 'en'];

export function detectLocale(languages: readonly unknown[] = []): Language {
  for (const tag of languages) {
    if (typeof tag !== 'string') continue;
    const base = tag.trim().split(/[-_]/)[0]!.toLowerCase();
    if (base === 'en') return 'en';
    if (base === 'zh') return 'zh-CN';
  }
  return 'zh-CN';
}

const valid = (value: unknown): value is Preference =>
  value === 'auto' || value === 'en' || value === 'zh-CN';
export function createLocaleState(languages: () => readonly unknown[], storage?: LocaleStorage | null) {
  let preference: Preference = 'auto';
  try {
    const saved = storage?.getItem(preferenceKey);
    if (valid(saved)) preference = saved;
  } catch {
    // Private browsing and local file URLs can deny access to storage.
  }
  const resolve = () => (preference === 'auto' ? detectLocale(languages()) : preference);
  let current = resolve();
  const listeners = new Set<Listener>();
  function refresh(force = false) {
    const next = resolve();
    if (!force && next === current) return;
    current = next;
    for (const fn of listeners) fn(current);
  }
  return {
    locale: () => current,
    preference: () => preference,
    refresh,
    setLocale(value: unknown) {
      if (!valid(value)) return false;
      const changed = preference !== value;
      preference = value;
      let saved = true;
      try {
        if (value === 'auto') storage?.removeItem(preferenceKey);
        else storage?.setItem(preferenceKey, value);
      } catch {
        saved = false;
      }
      refresh(changed);
      return saved;
    },
    onLocaleChange(fn: Listener) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function translate(language: string, source: string, params?: Params) {
  if (typeof source !== 'string') return source;
  const value = language === 'en' ? (english[source] ?? source) : source;
  if (!params) return value;
  return value.replace(/\{([a-zA-Z]\w*)\}/g, (token: string, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : token,
  );
}
