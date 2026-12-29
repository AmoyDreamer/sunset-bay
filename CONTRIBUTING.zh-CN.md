# 参与落日湾开发

[English](CONTRIBUTING.md) · **简体中文**

第一次修改可先看[本地开发指南](docs/zh-CN/DEVELOPMENT.md)。[架构说明](docs/zh-CN/ARCHITECTURE.md)介绍游戏如何运行，[测试速查表](docs/zh-CN/DEVELOPMENT.md#改动与定向测试)列出各模块对应的测试文件。

## 报告问题

安全问题请通过[私密渠道](SECURITY.zh-CN.md)报告。提交原创内容即表示同意按[项目 MIT 许可](LICENSE)授权。请单独列出第三方内容，并保留其许可与署名。提交第三方内容前请先核对[授权和分发范围](docs/zh-CN/OPEN_SOURCE.md)，确认有权贡献代码、素材和截图。

请写出最短复现步骤、预期结果和实际结果。附上游戏版本、操作系统、浏览器版本与输入设备，并注明使用离线单人、同浏览器多窗口、局域网还是公网房间。

- 画面问题请附视口尺寸、画质、天气、所在街区或场馆，以及出现异常时的截图或控制台首条错误。
- 联机问题请注明人数、自己是否房主、是否启用好友直连，若涉及掉线，请补充断线前后的操作。分享前遮住邀请码、邀请链接、会话凭据和网络地址。
- 存档问题请说明是新开游戏还是读取了旧存档。先备份原存档，只提供复现问题所需的字段，并用虚构数据替换个人信息。

## 署名与历史检查

提交会长期保存作者和提交者信息。请在 GitHub 的邮箱设置中复制自己的 `noreply` 地址，用 `git config --local user.email` 后接该地址来设置当前仓库。检查 `git config --local user.name` 是否为你愿意公开的署名。开放中的拉取请求可能使用不同的身份生成试合并提交。

- 提交前运行 `npm run check:identity`，检查 Git 实际使用的作者和提交者邮箱地址。合著、签署和审核署名也使用 GitHub 隐私邮箱。
- 推送前运行 `npm run check:history`。它需要完整的 Git 检出，检查当前提交及其祖先、署名、提交说明和每个历史文件。删除文件不能清除旧提交中的信息。浅克隆先运行 `git fetch --unshallow`。仅下载源码 ZIP 的玩家无需运行 Git 检查。
- 贡献分支从本仓库当前 main 创建。不要合并其他项目的根提交或复制历史归档。发现邮箱或凭据问题时先停止推送，按[安全报告指南](SECURITY.zh-CN.md)处理。CI 发生在推送后，无法撤回已经传出仓库的内容。

### 保护当前克隆

先审阅安装脚本和检查逻辑，再在可信的工作副本中运行 `npm run privacy:install`，安装或更新本地 `commit-msg` 和 `pre-push` 钩子。钩子使用保存在 Git 钩子目录中的检查脚本快照，运行时需能找到 Node.js 26。安装脚本会保留自定义钩子路径和其他钩子。检查逻辑或素材清单更新后请重新安装。卸载时只删除这两个已安装的钩子文件和同目录的 `bay-privacy` 文件夹。

第一个钩子检查 Git 实际使用的署名和拟提交的说明。第二个检查本次推送中所有待发送的对象和目标引用名，即使推送的是其他分支或标签也会检查。推送受阻时，本地改动仍会保留。本地钩子可以跳过，也无法拦截 GitHub 生成的合并提交。合并前请按[维护者检查步骤](docs/zh-CN/OPEN_SOURCE.md#核对已合并的拉取请求)操作。

## 准备改动

在仓库根目录使用 Node.js 26，先运行 `npm run check:source`，再用 `npm ci --ignore-scripts` 安装依赖。一次改动尽量解决一个问题。修复缺陷时，先在 `tests/integration/` 增加能复现问题的 Vitest 用例，或在 `tests/e2e/` 增加 Playwright Test 场景，再验证修复。

- 使用严格模式 TypeScript、ES 模块、UTF-8、LF 和两个空格缩进。遵循项目的 Oxlint 与 Prettier 配置。可用 `npx prettier --write modules/simulation/sim.ts tests/integration/sim.test.ts` 格式化指定文件，将路径换为实际改动。全局 `npm run format` 会改写整个项目中未被忽略的文件。
- 编辑源码、模板和构建脚本。提交依赖变化时同步更新 `package-lock.json`。不要提交 `node_modules/`、`SunsetBay.html`、`RoomServer.mjs`、`dist/`、`artifacts/` 或本机配置与凭据。
- 调整玩法时要兼容已有存档，验证暂停和继续功能，并防止重复领奖。改房间规则时同时检查内存房间与 Worker，覆盖重连、延迟到达的数据包和重复提交。新增数据库迁移时同步检查 `tests/fixtures/room-db.ts`。
- 保留单文件离线运行能力。新增素材请说明来源、许可和加工方式，按需更新 [素材记录](assets/CREDITS.zh-CN.md)、[第三方声明](THIRD_PARTY.txt) 和构建时内嵌的声明。

## 维护双语文档

- 从[文档目录](docs/README.zh-CN.md)找到两种语言的页面。英文为默认版本，根目录文档、文档目录和素材说明的中文文件使用 `.zh-CN.md` 后缀。专题指南在 `docs/en/` 和 `docs/zh-CN/` 下使用相同文件名。新指南要同时加入两份目录。每页在一级标题下放置指向另一语言同一页的相对链接。正文链接应留在当前语言内。
- 翻译完整段落、表格、替代文字和操作说明。保留对应的标题层级、列表、代码、数值和链接目标，章节锚点使用目标语言。核对菜单名称、条件、警告和操作顺序。表单字段和选项顺序也要一致。只维护一份英文 `AGENTS.md`，保留许可原文。更改素材说明后运行 `npm run notices` 并复核差异。
- 安装依赖后运行 `npm run check:docs`。它会检查文档结构、站内链接、章节锚点、npm 脚本名和两版文档的内容指纹。外部链接只比对目标，不访问网站。请逐段对照两种语言和源码，有条件时按文档实际操作。指纹一致并不能说明翻译准确。更新复核记录后，运行 `npm test -- tests/integration/docs.test.ts`，对照游戏数据核验玩家指南中的章节名、地图目的地、奖励和时限。
- 先格式化改动的文件。两版均已复核后，用 `npm run docs:sync -- README.md` 更新指定文档的记录。可传入多个英文路径。若仅修正一侧的错别字，请先确认另一侧仍准确，再附加 `--reviewed`。拉取请求默认使用英文模板。使用[中文模板](.github/PULL_REQUEST_TEMPLATE/zh-CN.md)时，可在创建页面的网址中加入查询参数 `template=zh-CN.md`。用 `npm run docs:sync -- .github/pull_request_template.md` 同步两份模板。再次运行 `npm run check:docs`，将两种语言的修改和 `docs/translations.json` 一同提交。持续集成只读检查，不会自动更新指纹。

## 验证和审查改动

仓库公开后请遵循[受保护分支流程](docs/zh-CN/DEVELOPMENT.md#公开后的维护)。创建拉取请求前先核对邮箱隐私，保留贡献者署名，等待必需的评审和检查通过。

私有筹备期间，维护者采用[本地审查与合并](docs/zh-CN/DEVELOPMENT.md#不创建拉取请求的本地审查与合并)。先运行 `npm run review:prepare`，逐条审查提交，再选择合并路径。仅快进本地分支时使用 `npm run merge:local`。明确获得推送授权后，可对 GitHub 私有仓库运行 `npm run merge:doctor` 和 `npm run merge:safe`。保留原有拉取请求，这条流程不新建拉取请求。

用 `npm run verify` 跑静态检查、Node 和 workerd 上的 Vitest 测试、三种产物构建和产物冒烟测试。按改动补充验证。

| 改动               | 建议附带的验证                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 画面、菜单或输入   | 首次用 `npx playwright install --only-shell chromium` 安装浏览器，构建后运行 `npm run test:browser`。提供同一机位或同一视口的前后截图                   |
| 联机、冲刺赛或计时 | 构建网页、局域网服务和 Worker 后，运行 `npm run test:room`、`npm run test:room -- --worker` 和 `npm run replay`。比较测试结果，并用两个窗口复现联机流程 |
| 分发与打包         | 在系统安装 `zip`、`unzip` 后运行 `npm run release:pack`，参阅[发布指南](docs/zh-CN/RELEASING.md)                                                        |

审查时请写清玩家遇到的问题、改动范围、复现与验证步骤。列出实际运行的命令和结果，注明未验证的设备或模式。若涉及存档、房间协议或数据库结构变化，请说明对玩家与运营者的影响。操作或规则变化请同步更新[玩法](docs/zh-CN/PLAY.md)或[联机](docs/zh-CN/ONLINE.md)说明。
