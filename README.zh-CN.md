# 落日湾

[English](README.md) · **简体中文**

[玩法指南](docs/zh-CN/PLAY.md) · [独立部署](docs/zh-CN/DEPLOYMENT.md) · [存档与隐私](docs/zh-CN/PRIVACY.md) · [参与开发](CONTRIBUTING.zh-CN.md) · [版本历史](CHANGELOG.zh-CN.md)

七年前，渡轮「白鹭」在台风夜搁浅。今晚，鹈鹕酒店来电，说父亲在前台给你留了一个包裹。沿雨后的海岸大道开车去找潘姨，或约上朋友，从机场一路接力到峡谷。

![落日湾 实机画面，红色跑车停在酒店与摩天轮之间，路面映着落日余晖](docs/coast.jpg)

**越过海岸线** 包含 288 个街区、9 处可进入的场馆和六章主线剧情。单人模式可完全离线游玩。每间房最多容纳 6 人，玩家共享城市交通，可以一起推进剧情、挑战空港接力和风暴复电，或在海岸冲刺中竞速。

**剧情精选** · 是谁总打电话到鹈鹕酒店，问门口的灯还亮不亮？在[《留灯》](docs/zh-CN/PLAY.md#留灯)中，循着录音追查到北岬货港。回到酒店后，先预览回信或门廊灯号，再确认选择。下次到前台，看看夜班的人怎么答复你。这个支线故事可以跳过，联机时会暂停。

**[下载 v1.0.0](https://github.com/AmoyDreamer/sunset-bay/releases/tag/v1.0.0)** · 首个开源正式版。单人游玩只需下载 `SunsetBay.html`。局域网和自建联机服务各有独立压缩包，详见[发行说明与文件校验](CHANGELOG.zh-CN.md)。

## 直接试玩

已有 `SunsetBay.html` 时，用支持 WebGL 2 的浏览器打开即可离线驾驶。首次从源码运行请看[从源码启动](#从源码启动)。跨网络组队时，请打开房主发来的邀请链接，或在同一个自建站点会合。**WASD** 驾驶与步行，**F** 上下车或互动，**M** 打开地图，**J** 查看任务，**L** 创建或加入房间。

- [玩法与六章攻略](docs/zh-CN/PLAY.md)涵盖键盘、手柄、触屏、存档与任务。
- [联机指南](docs/zh-CN/ONLINE.md)介绍公网房间、同浏览器联机和局域网组队。加入时请选择与房主相同的联机方式，并使用同一站点、同一服务器或同一浏览器配置。
- 在[文档目录](docs/README.zh-CN.md)中查阅玩法、开发、运维、许可和发布指南。

### 语言与组队

游戏支持简体中文和英文。首次打开时，游戏会按顺序选用浏览器偏好中第一个支持的语言。没有匹配项时使用简体中文。按 **Esc** 或点右上角暂停图标，在菜单右上角的地球图标处切换，选择「跟随浏览器」可恢复自动识别。两种语言的玩家可以加入同一个房间，各自阅读任务、剧情字幕和快捷消息。

公网和局域网房间断线后，请保持页面开启，等待游戏尝试重连。房主掉线时，其他在线玩家可以接任。席位过期前用原会话重连成功，才能保留原身份。在「同浏览器多窗口」模式下，关闭建房窗口会结束房间。开房前可在暂停菜单核对版本。开发者可查阅[本地化与验证指南](docs/zh-CN/LOCALIZATION.md)。

## 从源码启动

请使用 Node.js 26 和 npm，安装时保留开发依赖。首次安装需要连接 npm 注册表。试玩不需要云端账户、密钥或数据库。在仓库根目录执行以下命令。

```sh
npm run check:source
npm ci --ignore-scripts
npm run build
npm start
```

开发 TypeScript 客户端时，安装依赖后运行 `npm run dev`。Vite 在本机回环地址提供页面，修改源码后整页刷新。开发时要联机，请在另一个终端保留 `npm start`，使用 8787 端口。按[开发指南](docs/zh-CN/DEVELOPMENT.md)安装测试浏览器后，运行 `npm run verify:full` 执行完整本地检查。

在本机 Ubuntu 容器中执行主分支检查，请运行 `npm run ci:docker`。环境要求和六人专项检查见[本地 CI 指南](docs/zh-CN/DEVELOPMENT.md#用-docker-在本机运行-ci)。本地导出验证和恢复演练见[应急发行](docs/zh-CN/RELEASING.md#应急发行)。远端应急发行仅适用于私有仓库。仓库公开后，按[公开维护流程](docs/zh-CN/DEVELOPMENT.md#公开后的维护)操作。

浏览器打开 <http://127.0.0.1:8787/>。改动源码后重新构建并重启服务。在可信局域网内可以改用 `npm run lan`。要跨网络联机，按[独立部署指南](docs/zh-CN/DEPLOYMENT.md)运行 Worker。网页、房间请求和邀请链接使用同一个站点，构建时无需填写域名。

本地服务运行时按 **L** 打开联机面板。用两个窗口选择「联机服务器」，一个建房，另一个输入房间码加入。第一次贡献前先阅读[署名与历史检查](CONTRIBUTING.zh-CN.md#署名与历史检查)。

## 从哪里开始改

| 目标                     | 入口                                                                                                                                      | 验证                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 了解帧循环、渲染与驾驶   | [客户端](apps/game/main.ts)、[模拟](modules/simulation/sim.ts)                                                                            | `npm test -- tests/integration/sim.test.ts tests/integration/transmission.test.ts`                                 |
| 调整场馆、剧情与合作任务 | [场馆](apps/game/gameplay/interiors.ts)、[剧情](modules/simulation/plot.ts)、[合作](modules/room/operations.ts)                           | `npm test -- tests/integration/venues.test.ts tests/integration/plot.test.ts tests/integration/operations.test.ts` |
| 修改网络协议与房间       | [协议](modules/protocol/protocol.ts)、[局域网服务](apps/lan/server.ts)、[Worker](apps/worker/worker.ts)、[迁移](drizzle/0000_players.sql) | `npm test -- tests/integration/server.test.ts tests/integration/cloud.test.ts`                                     |
| 检查完整提交             | [Agent 指南](AGENTS.md)、[开发文档](docs/zh-CN/DEVELOPMENT.md)、[贡献指南](CONTRIBUTING.zh-CN.md)                                         | `npm run verify`                                                                                                   |

[架构文档](docs/zh-CN/ARCHITECTURE.md)说明模拟、渲染、房间状态和传输层如何协作。[验收指南](docs/zh-CN/VALIDATION.md)介绍玩法、性能和联机的检查方法。[GitHub Actions](.github/workflows/ci.yml) 会检查提交历史、署名邮箱、敏感信息、许可和部署地址，并回放网络故障、验证离线游戏与双语联机、生成并测试发行包。合并请求须与 `main` 保持同步，并通过 `verify` 检查。只有新建的正式版本标签通过验证后，工作流才会创建发行版。站点由运营者[独立更新](docs/zh-CN/RELEASING.md)。

## 许可

在设置中展开「素材来源与许可」即可离线查看许可全文。提交代码或再分发前请阅读[开源检查](docs/zh-CN/OPEN_SOURCE.md)。安全问题请按[私密报告流程](SECURITY.zh-CN.md)反馈。

本项目原创源码采用 [MIT](LICENSE)。依赖、内嵌代码和字体保留各自的[第三方许可](THIRD_PARTY.txt)。天空与路面贴图来自 Poly Haven，详见[素材来源与 CC0 许可](assets/CREDITS.zh-CN.md)。
