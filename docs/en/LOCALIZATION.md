# Localizing and testing Sunset Bay

**English** · [简体中文](../zh-CN/LOCALIZATION.md)

The game offers English and Simplified Chinese menus and subtitles. The page title, wordmark and menus use only the name for the selected language. Release titles match Git tags. Vehicle models, city emblems on license plates and nicknames stay the same. The page bundles translations and fonts for offline use. The documentation opens in English by default. The game uses the preferences below.

## Switch languages

Press **Esc** or tap Pause and choose a language from the globe at the top right. Multiplayer has the same control. Select **Use browser language** to restore automatic selection. See the [player guide](PLAY.md).

1. At startup, the [browser adapter](../../apps/game/ui/locale.ts) passes storage and language preferences to the [language module](../../modules/localization/i18n.ts), which reads `sunset-bay-language` and ignores unsupported values. Selecting automatic mode clears the stored preference if permitted. If saving or clearing fails, the change still takes effect and the menu shows **For this session only**.
2. In automatic mode, use the first supported language in `navigator.languages` or check `navigator.language` if the list is empty. The base tag `zh` selects Simplified Chinese even for Traditional Chinese preferences. The base tag `en` selects English in every region. For example, French followed by British English and Chinese selects English. If nothing matches, use Simplified Chinese.
3. The [page shell](../../apps/game/ui/shell.ts) listens for `languagechange`. Only automatic mode follows changes to the browser’s language preferences. Switching updates `html.lang`, the title and accessible labels while retaining the active menu tab and scroll position. Other open tabs keep their selection until reloading the saved preference.

## Display and multiplayer protocol boundaries

| Data                                | Convention                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Districts, landmarks and collisions | [City generation](../../apps/game/render/expansion.ts) retains internal names and coordinates. Translate at draw time only. Use internal names for district checks.                                                                                                                                   |
| Story and quick messages            | The [room client](../../apps/game/network/network.ts) and [direct protocol](../../modules/protocol/datagram.ts) retain `chapter`, `line` and `cue` numbers. Recipients translate locally. Keep each line number tied to the same dialogue in both languages. Let the layout wrap longer translations. |
| Identity, progress and rewards      | Leave nicknames, room codes and identifiers intact. Keep language out of invitations, team conditions, results and the `sunset-bay-v1` save. Switching preserves the current connection.                                                                                                              |
| Errors                              | Preserve LAN and Worker response formats. The client translates known errors. Add English text and regression tests for new server errors.                                                                                                                                                            |
| Signs and interiors                 | Translate when repainting textures. Remove listeners when disposing of temporary scenes. Redrawing must never issue rewards, start timers or send game messages.                                                                                                                                      |

## Add a string

Chinese source text serves as both the current key and the fallback. Choose [UI](../../modules/localization/locales/ui.ts), [story and venues](../../modules/localization/locales/story.ts), [city and residents](../../modules/localization/locales/city.ts) or [multiplayer](../../modules/localization/locales/multiplayer.ts) by content. Define each entry once. Update the English catalog and call sites whenever Chinese changes.

In this example, `direction` is the catalog key for a complete sentence with a `{place}` placeholder.

```js
t(direction, { place: t(venues[id].name) });
```

- Translate full sentences. Keep named arguments and reorder as needed. Use `translate(language, source, params)` in tests and output requiring an explicit language.
- Replace all occurrences of each placeholder in a single pass. Never interpret player input as a key or insert it as HTML. Draw nicknames with `textContent` or canvas. Format currency with `money` and preserve rewards, time and units.
- When adding static buttons, check [HTML](../../apps/game/index.html) and `shell.ts` together. Translate frequently rendered UI while drawing. Refresh cached panels and canvases using `onLocaleChange`. Never use cached translations to make gameplay decisions.
- For a third language, first organize the catalogs by language. Extend language detection, the selector, wordmarks, number formats and fonts. List each language by its own name. Review compact layouts that depend on `locale() === 'en'` and English-only styles. Expose the option after full testing.

## Verification

After installing the project dependencies, run `npx playwright install --only-shell chromium` if the required Chromium headless shell is missing.

```sh
npm test -- tests/integration/i18n.test.ts tests/integration/locale-coverage.test.ts tests/integration/multilingual-room.test.ts
npm run build
npm run test:browser
npm run test:room
```

- [Coverage tests](../../tests/integration/locale-coverage.test.ts) check client literals, HTML labels and Worker errors. The tests list exceptions for plates, internal scene names and split wordmarks. Supply English with each new visible Chinese string.
- [Catalog tests](../../tests/integration/i18n.test.ts) check preferences, storage failures, placeholders, duplicate entries, chapters, endings, landmarks and missions. [Room tests](../../tests/integration/multilingual-room.test.ts) check two-way subtitles, messages, reconnection, errors and results.
- The [offline browser test](../../tests/e2e/browser-smoke.ts) checks startup, the map, six English menus and switching back to Chinese. The [two-player test](../../tests/e2e/browser-room.ts) runs the packaged service on loopback. The host and guest join in separate browser contexts. The guest switches from English to Chinese and back to English via automatic mode before starting co-op. The test checks the room code, both original connections and the first chapter title in each language.
- To test online logic run `npm run cloud` followed by `npm run test:room -- --worker`. The local bundled Worker handles both clients’ HTTP requests against in-memory SQLite. No data goes to live rooms.
- On small screens, check both orientations, long nicknames and long subtitles. Change languages in the garage and multiplayer menus. For resident conversations and venue games, switch before opening the interaction and again after closing it. Check navigation, rewards, timers, progress and input focus. After deployment, test invitations and reconnection on separate networks.

## Check layouts in both languages

Test touch controls in portrait (320 × 640 and 390 × 844) and landscape (852 × 393). In each language, measure the gap from the right edge of the wordmark to the left edge of the toolbar. Check that the pause menu, language picker and update status remain readable without horizontal scrolling.

The [map](../../apps/game/ui/map.ts) fits English labels to the text up to a limit of 268 canvas units. Use `measureText` with the active font and check the longest labels against nearby markers. Repeat when changing fonts, browsers or devices.

See W3C guidance on [translation length](https://www.w3.org/International/articles/article-text-size) and [language preferences](https://www.w3.org/International/questions/qa-site-conneg) for layout and selection. For story data and tests see Microsoft on [game localization](https://learn.microsoft.com/en-us/globalization/localization/localize-games) and [pseudolocalization](https://learn.microsoft.com/en-us/globalization/methodology/pseudolocalization).
