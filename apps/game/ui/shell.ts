import { element } from './elements.ts';
import { locale, onLocaleChange, preference, refreshLocale, setLocale, t } from './locale.ts';

// Capture only the static shell, before the first game frame. Never translate
// a player's name, invitation code or dialogue by scanning the live DOM.
export function initShell() {
  const labels = Array.from(
    document.querySelectorAll<HTMLElement>(
      '#load,#photo span,#photo button,#tuner .signal,#menu header .eyebrow,#menu nav button,#play span,#reset,#menuTitle,#gesture,#hand,#interact',
    ),
    (node) => [node, node.textContent] as const,
  );
  const attributes = ['title', 'aria-label'].flatMap((name) =>
    Array.from(
      document.querySelectorAll('[' + name + ']'),
      (node) => [node, name, node.getAttribute(name)!] as const,
    ),
  );
  const select = element('language');
  const notice = element('languageNotice');
  function render() {
    const en = locale() === 'en';
    document.documentElement.lang = locale();
    document.title = t('落日湾');
    for (const wordmark of document.querySelectorAll('.brand > span')) {
      wordmark.firstChild!.nodeValue = en ? 'Sunset ' : '落日';
      wordmark.lastElementChild!.textContent = en ? 'Bay' : '湾';
    }
    for (const [node, source] of labels) {
      node.textContent = t(source, node.dataset);
      // The HUD caches its last frame and may have written to these buttons.
      if ('_html' in node) delete node._html;
    }
    for (const [node, attribute, source] of attributes) node.setAttribute(attribute, t(source));
    select.options[0]!.textContent = t('跟随浏览器');
    select.value = preference();
    select.title = t('语言');
    element('languageName').textContent = en ? 'English' : '简体中文';
    notice.textContent = t('仅本次有效');
  }
  select.addEventListener('change', () => {
    notice.hidden = setLocale(select.value);
  });
  render();
  onLocaleChange(render);
  window.addEventListener('languagechange', refreshLocale);
}
