import {
  createLocaleState,
  translate,
  type Listener,
  type Params,
} from '../../../modules/localization/i18n.ts';
export { translate };
const browserLanguages = () => {
  if (typeof window === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
};

const client = typeof window !== 'undefined';
const state = /* @__PURE__ */ createLocaleState(
  browserLanguages,
  client
    ? {
        getItem: (key) => window.localStorage.getItem(key),
        setItem: (key, value) => window.localStorage.setItem(key, value),
        removeItem: (key) => window.localStorage.removeItem(key),
      }
    : null,
);
export const locale = () => state.locale();
export const preference = () => state.preference();
export const setLocale = (value: unknown) => state.setLocale(value);
export const onLocaleChange = (fn: Listener) => state.onLocaleChange(fn);
export const refreshLocale = () => state.refresh();

export function t(source: string, params?: Params) {
  return translate(locale(), source, params);
}
