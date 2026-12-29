# 落日湾的本地化与验证

[English](../en/LOCALIZATION.md) · **简体中文**

游戏提供英文和简体中文两套界面与字幕。页面标题、字标和菜单只显示所选语言的游戏名。发行标题与 Git 标签一致。车款、车牌上的城市标记和昵称保持原样。译文和字体随页面打包，离线也能切换。文档默认显示英文，游戏按以下规则选择语言。

## 玩家如何切换

按 **Esc** 或点暂停按钮，在右上角地球图标处选择语言。联机页也有同一入口。点「跟随浏览器」恢复自动选择。操作说明见[玩法指南](PLAY.md)。

1. 启动时，[浏览器适配器](../../apps/game/ui/locale.ts)将存储接口和浏览器语言偏好传给[语言模块](../../modules/localization/i18n.ts)，由后者读取 `sunset-bay-language`，忽略不支持的值。切回自动模式时，游戏会尝试清除已保存的偏好。如果保存或清除失败，切换仍然生效，菜单会提示「仅本次有效」。
2. 自动模式按 `navigator.languages` 的顺序选择首个支持的语言。列表为空时，改查 `navigator.language`。主语言标签为 `zh` 时使用简体中文，包括偏好繁体中文的情况。主语言标签为 `en` 时，无论地区都使用英文。例如，偏好依次为法语、英式英语、中文时，游戏会选择英文。全部不匹配时使用简体中文。
3. [页面初始化模块](../../apps/game/ui/shell.ts)监听浏览器的 `languagechange`。只有自动模式跟随浏览器语言偏好的变化。切换后更新 `html.lang`、标题和无障碍标签。当前菜单保留页签和滚动位置。已打开的其他标签页维持各自的选择，重新加载时再读取已保存的偏好。

## 显示层和联机协议的边界

| 数据             | 约定                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 街区、地标和碰撞 | [城市生成](../../apps/game/render/expansion.ts)继续使用原有内部名称与坐标。只在绘制时翻译。不要用已翻译的文字做街区判断。                                                                                                    |
| 剧情和快捷消息   | [房间客户端](../../apps/game/network/network.ts)与[直连协议](../../modules/protocol/datagram.ts)沿用 `chapter`、`line` 和 `cue` 编号。接收方在本地显示译文。同一编号在两种语言中应对应同一句对白，较长的译文由界面自动换行。 |
| 身份、进度和奖励 | 不翻译昵称、房间码或标识符，不把语言写入邀请链接、组队条件、结算或 `sunset-bay-v1` 存档。切换不重新入房。                                                                                                                    |
| 报错             | 局域网与 Worker 保持原有返回格式。客户端翻译已知错误，新增服务端错误时同步补全英文与回归测试。                                                                                                                               |
| 路牌和室内标识   | 在贴图重绘时翻译，销毁临时场景时注销监听。重绘不得重新发奖、倒计时或发送游戏消息。                                                                                                                                           |

## 增加一句文案

中文原文既是当前词条键也是缺词时的回退文本。按内容选择[界面](../../modules/localization/locales/ui.ts)、[故事和场馆](../../modules/localization/locales/story.ts)、[城市和居民](../../modules/localization/locales/city.ts)或[多人](../../modules/localization/locales/multiplayer.ts)。每个词条只定义一次。修改中文时同步更新英文表和使用处。

下面的 `direction` 是词库中的完整句子键，包含 `{place}` 占位符。

```js
t(direction, { place: t(venues[id].name) });
```

- 翻译完整句子。保留具名参数，允许调整语序。可独立传入语言的 `translate(language, source, params)` 用于测试和需要明确语言的输出。
- 一次扫描替换所有匹配的占位符，不再解析替换后的内容。不要把玩家输入当词条或 HTML 插入。昵称应使用 `textContent` 或画布绘制。金额用 `money`，不改变奖励金额、时间或单位。
- 新增静态按钮时同步检查 [HTML](../../apps/game/index.html) 和 `shell.ts`。高频界面在渲染时取词，缓存面板和画布用 `onLocaleChange` 更新。游戏逻辑不得依赖缓存的译文。
- 增加第三种语言时，先按语言组织词表，再扩展语言识别、选择器、字标、数字格式和字体。选择器中每种语言都用自己的语言显示名称。检查以 `locale() === 'en'` 为条件的紧凑排版及英文专用样式。完整测试通过后再开放新语言选项。

## 验证

安装项目依赖后，如果本机还没有所需的 Chromium 无头浏览器，先运行 `npx playwright install --only-shell chromium`。

```sh
npm test -- tests/integration/i18n.test.ts tests/integration/locale-coverage.test.ts tests/integration/multilingual-room.test.ts
npm run build
npm run test:browser
npm run test:room
```

- [覆盖测试](../../tests/integration/locale-coverage.test.ts)检查客户端字面量、HTML 标签和 Worker 的报错。车牌、内部场景名和分段字标的例外列在测试文件中。新增中文显示文本时须同时提供英文。
- [词条测试](../../tests/integration/i18n.test.ts)检查偏好、存储失败、占位符、重复词条、章节、结局、地标和任务资料。[房间测试](../../tests/integration/multilingual-room.test.ts)检查双向字幕、短讯、重连、错误和结算。
- [离线浏览器测试](../../tests/e2e/browser-smoke.ts)检查启动、地图、六个英文菜单和切回中文的操作。[双人测试](../../tests/e2e/browser-room.ts)在本机回环地址启动打包后的服务。房主与队员在相互隔离的浏览器上下文中加入房间。队员先从英文切到中文，再通过自动模式切回英文，随后两人进入合作剧情。测试核对房间码、两条原有连接和两种语言下的第一章标题。
- 验证公网版逻辑时，先执行 `npm run cloud`，再运行 `npm run test:room -- --worker`。两个客户端的 HTTP 请求由本地打包的 Worker 处理，数据库使用内存 SQLite。不向线上房间发送数据。
- 在小屏设备上检查横竖屏布局、长昵称和长字幕。在车库和联机菜单中切换语言。测试居民对话和场馆小游戏时，分别在进入前和退出后切换。核对导航、奖励、倒计时、任务进度和输入焦点。部署后再用不同网络的设备测试邀请和重连。

## 检查双语布局

分别在竖屏（320 × 640 和 390 × 844）与横屏（852 × 393）下测试触控。切换语言后，测量游戏字标右缘到工具栏左缘的间距。确认暂停菜单、语言选择器和更新状态均可直接阅读，无须横向滚动。

[地图](../../apps/game/ui/map.ts)上的英文标签按文字宽度调整，最多占 268 个画布单位。用当前字体调用 `measureText`，检查最长标签与相邻标记是否重叠。更换字体、浏览器或设备后重新测量。

布局与语言选择参考 [W3C 的译文长度指南](https://www.w3.org/International/articles/article-text-size) 和 [语言偏好建议](https://www.w3.org/International/questions/qa-site-conneg)。剧情资料与测试方法参考微软的[游戏本地化指南](https://learn.microsoft.com/en-us/globalization/localization/localize-games)和[伪本地化指南](https://learn.microsoft.com/en-us/globalization/methodology/pseudolocalization)。
