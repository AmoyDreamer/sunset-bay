# 本地开发

[English](../en/DEVELOPMENT.md) · **简体中文**

在仓库根目录运行以下命令。使用 **Node.js 26** 和 npm。开发依赖包括 Vite、Vitest、esbuild、Oxlint、TypeScript、Prettier 和 Playwright，安装时保留 `devDependencies`。本地单人游戏和房间测试无需公网账号或云端凭据。本机缺少 `zip` 或 `unzip` 时会跳过压缩包回归测试，CI 和发行打包需要这两个工具。

## 第一次启动

```sh
node --version
npm run check:source
npm ci --ignore-scripts
npm run build
npm start
```

打开终端显示的网址，默认是 <http://127.0.0.1:8787/>。使用新存档时，应该能看到停在海岸大道上的汽车和小地图。按 **M** 打开城市地图，点选道路后应返回驾驶画面并显示导航。在终端按 **Ctrl+C** 停止服务。操作说明见 [玩法指南](PLAY.md)。

也可以直接用支持 WebGL 2 的浏览器打开根目录生成的 `SunsetBay.html`。本地文件与 HTTP 页面可能使用不同的存档空间。排查进度问题时保持打开方式、浏览器配置和端口一致。

## 改完代码怎样看效果

日常开发客户端时，在第二个终端运行 `npm run dev`。Vite 会打印回环地址，并将 `/ws` 代理到 8787 端口。即使没有启动该服务器，也可以单人游玩。整页刷新会重建游戏循环、WebGL 上下文、音频和房间连接，修改代码后请重新加入房间。验证打包页面时使用下表中的构建命令。局域网服务器在每次请求时重新读取 `SunsetBay.html`。

| 改动                                        | 在第二个终端执行            | 如何确认                                                |
| ------------------------------------------- | --------------------------- | ------------------------------------------------------- |
| 客户端、样式、贴图                          | `node tools/build/build.ts` | 刷新页面。只改离线单页时也可用这条命令                  |
| `apps/lan/server.ts` 或 Node 房间共用的逻辑 | `npm run build`             | 停止服务，再运行 `npm start` 并创建新房间测试           |
| `apps/worker/worker.ts` 或公网协议          | `npm run cloud`             | 查看 `dist/server/index.js`，用本地 Worker 测试验证行为 |
| 共享逻辑或构建流程                          | `npm run verify`            | 验证网页、房间服务和 Worker 三份产物                    |

调试局域网房间时，先在本机打开两个窗口，按 **L**，都选「联机服务器」。一个窗口创建房间，另一个用六位邀请码加入，准备后由房主发起活动。需要让同一可信网络中的其他设备加入时才用 `npm run lan`，它会监听所有 IPv4 接口。更多连接方式见 [联机指南](ONLINE.md)。

## 测试与检查

先运行与改动相关的测试。[测试速查表](#改动与定向测试) 列出了源码和测试的对应关系，[架构说明](ARCHITECTURE.md) 解释了帧循环、存档和房间状态的归属。测试名称统一使用英文。下面的第二条命令筛选位置更新与弃赛请求同时到达的用例。

```sh
npm test -- tests/integration/environment.test.ts tests/integration/venues.test.ts
npm test -- -t "preserves a forfeit" tests/integration/cloud.test.ts
```

提交前执行 `npm run verify`。它按以下顺序运行，遇错停止。修复后可先重跑失败的步骤。

| 步骤                              | 验证内容                                                                                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:source`            | 检查源码树、依赖和内嵌素材，再扫描源码中的部署地址                                                                                                                                                              |
| `node tools/checks/notices.ts`    | 根据已安装的依赖和素材署名生成许可声明，与 `THIRD_PARTY.txt` 比对，不改写文件                                                                                                                                   |
| `npm run check`                   | 依次运行 `npm run check:docs`、`npm run lint`、`npm run typecheck`、`npm run format:check`。Oxlint 要求零警告。[编译检查](../../tools/checks/boundaries.ts)在对应的 TypeScript 环境中检查每个文件并限制依赖方向 |
| `npm run test:coverage`           | Vitest 在 Node 上使用[内存 SQLite](../../tests/fixtures/room-db.ts)，在本地 workerd 上执行 D1 迁移测试。V8 统计包含未被导入的业务文件                                                                           |
| `npm run build`                   | 生成 `SunsetBay.html` 和 `RoomServer.mjs`                                                                                                                                                                       |
| `node tools/build/build-cloud.ts` | 在本地将上一步构建的 HTML 嵌入 Worker，复用同一份页面                                                                                                                                                           |
| `npm run smoke`                   | 核对内嵌字体、贴图和许可，用临时回环端口测试打包后的双人 WebSocket 房间，再在进程内用 Worker 完成五棒接力。无需浏览器                                                                                           |
| `npm run check:deployment`        | 扫描源码、文档和构建产物中写死的部署地址                                                                                                                                                                        |

单独跑 `smoke` 或 `check:deployment` 前先执行 `npm run build` 和 `npm run cloud`。两者都会写入同一份 HTML，顺序执行可避免产物不一致。

浏览器测试、六人模拟、冲刺回放和发行打包都需要在 `npm run verify` 之外单独执行。打包与自建站点检查见[独立部署](DEPLOYMENT.md)。

运行 `npm test` 执行不统计覆盖率的 Vitest 测试，开发时可用 `npm run test:watch` 持续检查。`npm run test:coverage` 将报告写入 `coverage/`。覆盖率下限为语句 80%、分支 71%、函数 75%、行 81%，详见 [Vitest 配置](../../vitest.config.ts)。

在 `city.test.ts` 和 `plot.test.ts` 中，Vitest 为每条完整驾驶路线预留 60 秒的实际执行时间。共享运行器采集覆盖率时，这些用例可能超过默认的 15 秒。模拟仍以 90 Hz 推进，沿用原有帧数上限和任务时限。帧耗时请用独立的 GPU 基准测试测量。

## 用 Docker 在本机运行 CI

开发时先做定向测试，推送前在本机跑完整检查，使用 [GitHub Actions](../../.github/workflows/ci.yml) 做云端验收需另行授权。本地命令不消耗 Actions 额度，不会更新 GitHub 检查状态，也不会创建发行版或部署游戏。

使用包含完整历史的 Git 仓库、Bash、tar、npm 和已启动的本地 Docker 引擎。Linux、macOS 或 WSL 上的 Docker 需要提供 Buildx。选择使用 Unix 套接字和内置构建器的本地上下文，取消设置 `DOCKER_HOST`。第一次构建需联网下载公开工具和 Chromium，每次运行都要安装并审计锁文件中的 npm 依赖。宿主机无需安装测试浏览器或项目依赖，也无需提供 GitHub 令牌。

```sh
npm run ci:docker
npm run ci:docker -- HEAD
npm run ci:docker -- --software HEAD
```

- 第一条命令测试已跟踪文件的当前内容，包含已暂存和未暂存的修改。先检查新文件，再对需要测试的文件执行 `git add -N`。若仍有未被忽略的未跟踪文件，命令会停止。
- 第二条命令只测试已提交的内容。将 `HEAD` 替换为祖先提交，即可用当前测试工具复测该版本。只复测来源可信且 Node 和 Playwright 版本兼容的代码。
- 第三条命令在前置检查后构建游戏和 Worker，只运行[六人软件渲染检查](#单独测量软件渲染)。省略 `HEAD` 即可测试本地改动。专项通过后，推送前仍需运行完整检查。

[启动脚本](../../tools/ci/docker.sh)构建[工具镜像](../../tools/ci/Dockerfile)时不传入项目源码。它通过标准输入传送当前分支历史的 Git 包及可选的改动补丁。临时容器使用普通用户运行，不挂载项目目录，也不对外开放端口。[验证脚本](../../tools/ci/verify.sh)检查历史、源码、许可和部署地址，用 Gitleaks 扫描历史及从索引导出的文件，禁用安装脚本后安装依赖，执行依赖审计、双语检查和 `npm run verify:full`，最后扫描打包产物。日志输出到终端。测试产物只保存在容器内，退出时一并清理。

镜像固定使用 Ubuntu 26.04、Node.js 26.15.0 和 npm 11.21.3。构建镜像时先按锁文件校验 Playwright 安装程序，再安装无头浏览器和系统依赖。验证任务使用 2 个逻辑 CPU，内存上限为 8 GiB，共享内存为 2 GiB。镜像就绪后开始计算 20 分钟时限。退出码 124 表示超时，请先检查失败步骤和 Docker 资源，再决定是否重试。

日常测试使用引擎的原生架构。在支持 x64 模拟的 ARM 设备上，可运行 `DOCKER_DEFAULT_PLATFORM=linux/amd64 npm run ci:docker -- HEAD` 辅助排查。仅在此模式下，启动脚本会解除容器内的栈大小限制，让用 Go 编写的扫描器能在 QEMU 下启动。8 GiB 内存上限和测试时限保持不变。模拟执行可能导致超时。若检查失败，请在原生 x64 环境复核，最终以托管运行器的验收结果为准。请分别核对画面完成情况、剧情进度和帧率。

## 公开后的维护

从最新的 `main` 开始，遵循[仓库保护规则](OPEN_SOURCE.md#公开时核对仓库设置)。远端操作尚未获准或 CI 费用未确认时，只在本地工作。

1. 推送前检查 [Git 署名与历史](../../CONTRIBUTING.zh-CN.md#署名与历史检查)。创建拉取请求前，即使只建草稿，也要核对发起账号的邮箱隐私设置。托管平台可能在评审前就通过试合并暴露邮箱。无法确认时应停止操作，私下联系维护者。
2. 先审查脚本、工作流变更和依赖，再运行相关代码。在干净的候选提交上运行 `npm run ci:docker -- HEAD`，不要传入凭据。获准后只推送开发分支，向 `main` 提交拉取请求并附上测试结果。不要使用 `[skip ci]`，跳过工作流可能导致必需检查一直处于等待状态。
3. 核对基准提交、开发分支最新提交、预期合并后的源码树、评审批准情况及当前版本必需的 `verify` 结果。任一分支有更新，都要重新审查和测试。使用符合仓库规则且能保留署名的合并方式。不得为合并而放宽保护。
4. 合并后拉取生成的提交，比对实际源码树与已审查的源码树，核对作者、提交者、按规则要求的签名及合并后的检查结果。发行前执行[拉取请求审查](OPEN_SOURCE.md#核对已合并的拉取请求)。如有不符，立即停止，涉及敏感信息时通过[私密渠道](../../SECURITY.zh-CN.md)报告。

## 不创建拉取请求的本地审查与合并

私有筹备期间，请在可信克隆中使用独立开发分支。正式合并之前，GitHub 就可能生成[试合并提交](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request)，本地钩子无法控制它的作者署名。这条流程不创建拉取请求，不更改账号或仓库设置，也不能清理以前的试合并记录。

1. 运行项目命令前，先检查不熟悉的脚本、依赖和 CI 改动。运行 `git fetch --no-tags origin main` 获取基准提交。本地 `main` 与 `origin/main` 必须一致。保持当前开发分支工作区干净，其他工作树也不能检出主分支。
2. 运行 `npm run review:prepare`（别名为 `npm run merge:prepare`）。它会执行 `npm run privacy:check` 中的署名和历史检查，核对能否快进并检查空白字符，随后显示改动范围和审查编号。按照提示在本机逐条审阅提交，检查中间改动、测试、生成文件、迁移和兼容性风险。必要时请另一位审查者复核，审查意见私下留存。编号绑定基准提交、待合并提交、源码树、分支和远端，无法证明有人审阅过差异。
3. 运行 `npm run merge:local`，审阅后输入完整编号。非交互环境可用下方命令传入已审阅的编号。工具对指定提交执行完整 Docker CI，核对测试结果和源码树后再次检查分支。只有主分支未被占用且原提交未变时，才会快进本地主分支。工作区仍在开发分支。默认不请求 GitHub。
4. 将工具打印的回执摘要单独保存。用下方第二条命令核验回执、主分支头和本地可见引用的历史。请用对应步骤得到的值替换命令中的变量。

```sh
npm run merge:local -- "$REVIEW_ID"
npm run merge:verify -- "$RECEIPT"
```

### 可选的远端更新

**仅限私有仓库。** 远端更新工具会拒绝 `.github/workflows` 下的改动。遇到此类变更应停止操作，单独审查工作流维护方案并取得授权，保留现有防护。未获远端写入授权时，使用上面的本地命令。需要更新远端时，直接在已审查的开发分支运行 `npm run merge:safe`，不要提前快进本地主分支。拉取和推送应使用同一个 GitHub SSH 地址。使用远端尚不存在的开发分支名，已审查的最新提交标题须含 `[skip ci]`。用 `npm run privacy:install` 安装已审查的钩子。保留拉取请求功能和账号设置。

1. 在可信的 Mac 上为当前仓库创建[细粒度访问令牌](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)。选择仓库所有者和 **Only select repositories**，仅勾选目标仓库。有效期设为 90 天或更短。仅向 Metadata、Contents、Pull requests 和 Actions 授予读取权限。不要授予账号权限或写入权限。在 GitHub 上核对授权范围。读取成功无法证明令牌没有额外权限。
2. 在私密终端执行 `npm run merge:setup`。核对显示的 `OWNER/REPO` 后，在系统的隐藏密码提示下输入令牌。钥匙串中的服务名为 `sunset-bay-merge-readonly`，账号为仓库全名。录入命令不会覆盖已有条目，保存后会自动运行自检。macOS 提示时，核对请求并仅允许本次读取。不要把令牌放进聊天、命令行参数、日志、文件或容器。只允许可信代码接触凭据。
3. 运行 `npm run merge:doctor` 检查项目指定的 Node 版本、Git 署名、历史、钩子、本地 Linux Docker 引擎与构建器、SSH 读取权限和 GitHub API。此命令不测试写权限。用 `npm run merge:doctor -- --local` 可跳过 GitHub、SSH 和钥匙串。其他平台可用密钥管理器仅为本次进程注入细粒度令牌 `BAY_MERGE_TOKEN`。macOS 仅读取钥匙串。访问失败时，排除原因后重新自检。轮换时先在 GitHub 撤销旧令牌，仅删除“钥匙串访问”中对应的条目，再重新运行录入命令。

获得明确的推送授权后运行 `npm run merge:safe`，复核显示的目标和提交，再输入完整审查编号。直接按回车可取消。已授权的非交互流程可用 `npm run merge:safe -- "$REVIEW_ID"`。原有的 `npm run merge:local -- "$REVIEW_ID" --push OWNER/REPO` 仍可使用。API 客户端只读取指定仓库，Git 使用独立的推送凭据。

仓库必须为私有，`main` 未受保护，没有待合并的拉取请求，且只有一个启用中、内容未变的 `ci.yml` 工作流。完整 Docker CI 前后都会核对基准和开发分支。推送前钩子检查两个分支的原值。一次 `git push --atomic` 同时创建开发分支并快进主分支，不推送标签。推送后立即核对远端两个分支、源码树、作者和提交者的原始邮箱、拉取请求状态、工作流及本次提交的运行记录，等待 30 秒再次核验，通过后才快进本地主分支。安全合并命令还会验证回执。以后的事件和外部集成仍可能触发任务。禁止绕过必需检查。

若要求完全不使用云端，请使用一次性克隆，唯一远端设为本地裸仓库的绝对路径。让本地主分支及其跟踪引用指向同一基准，安装钩子，复核该克隆生成的审查编号，再运行 `npm run merge:safe -- --rehearsal "$REVIEW_ID"`。演练会执行真实的 Docker 全套测试和 Git 原子推送，拒绝 GitHub 地址，不访问 GitHub 仓库或钥匙串。用 `npm test -- tests/integration/merge.test.ts tests/integration/history.test.ts` 运行隔离回归测试，使用模拟凭据和服务响应。

### 失败恢复

Docker 通过后，保存推送前打印的回执摘要。Git 公共目录中的回执只记录验收情况，不能证明推送成功，也不能授权重试。遇到中断时，先确认没有合并进程运行，再清理遗留的 `bay-merge.lock` 目录。用 `git ls-remote --heads origin` 查看两个分支，运行 `npm run merge:verify -- "$RECEIPT"` 进行只读复核。

如果远端两个分支均与回执匹配，而本地主分支仍指向原基准，保持已审查的开发分支干净并运行 `npm run merge:recover -- "$RECEIPT"`。恢复命令会重复核验，必要时刷新跟踪引用，只能快进本地主分支，不会推送。若任一分支不匹配、回执被改动、出现云端运行或基准有变，请停止并排查。再次尝试前需重新审查并取得授权。禁止强推或自动重复推送。

## 改动与定向测试

可在 `apps/game/` 和 `modules/` 下按文件名查找源码。测试列的每个名字对应 `tests/integration/<name>.test.ts`。

| 改动                       | 先查源码                                                                                                                       | 定向测试                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 语言、字幕、词条           | `i18n.ts`、`locale.ts`、`shell.ts`、`locales/`                                                                                 | `i18n`、`locale-coverage`、`multilingual-room`，另跑两项浏览器测试                                              |
| 驾驶、轮胎、变速、碰撞     | `sim.ts`、`cars.ts`、`main.ts`、`tireFeedback.ts`                                                                              | `sim`、`dynamics`、`vehicle-dynamics`、`transmission`、`contact`、`pedals`、`tire-feedback`、`impact-feedback`  |
| 键鼠、触控、手柄、菜单     | `main.ts`、`pad.ts`、`padInput.ts`、`menu.ts`、`hud.ts`、`index.html`、`style.css`                                             | `pad`、`pad-session`、`haptics`，另做浏览器验证                                                                 |
| 镜头、反射、特效、声音     | `renderBudget.ts`、`lens.ts`、`reflections.ts`、`effects.ts`、`audio.ts`、`tireFeedback.ts`                                    | `renderBudget`、`environment`、`tire-feedback`、`impact-feedback`，另在浏览器实测画面与声音                     |
| 地形、建筑、地图、导航     | `world.ts`、`buildings.ts`、`expansion.ts`、`coast.ts`、`map.ts`、`sim.ts`                                                     | `city`、`environment`、`expansion`、`venues`                                                                    |
| 居民、车流、追捕、社交     | `life.ts`、`people.ts`、`social.ts`                                                                                            | `city`、`traffic-behavior`、`pedestrian-safety`、`social`                                                       |
| 个人剧情、室内、集章、存档 | `plot.ts`、`story.ts`、`interiors.ts`、`places.ts`、`outings.ts`、`venueBoard.ts`、`sim.ts`                                    | `plot`、`venues`、`sim`                                                                                         |
| 房间、重连、比赛、合作     | `network.ts`、`hub.ts`、`packets.ts`、`protocol.ts`、`team.ts`、`operations.ts`、`apps/lan/server.ts`、`apps/worker/worker.ts` | `network-packets`、`lobby-connection`、`server`、`cloud`、`team`、`six-player-story`、`operations`              |
| 快照、直连、插值           | `internet.ts`、`presence-worker.ts`、`fast.ts`、`datagram.ts`、`motion.ts`、`cityLink.ts`、`streampack.ts`                     | `cloud-transport`、`presence-worker`、`datagram`、`motion-prediction`、`cityLink`、`cloud`、`pedestrian-safety` |
| 文档、翻译与发行包         | `tools/checks/check-docs.ts`、`tools/release/package-release.ts` 和 `tools/release/release-files.ts`                           | `docs`、`distribution`、`release-files`、`release-workflow`                                                     |
| 平台边界与入房校验         | `tools/checks/boundaries.ts`、`apps/worker/worker.ts`                                                                          | `boundaries`、`tests/worker/room.test.ts`                                                                       |

## 按改动追加验证

### 画面与操作

先运行 `npm run build` 重新生成 `SunsetBay.html` 和 `RoomServer.mjs`。首次运行或 Playwright 升级后安装匹配的 Chromium 无头浏览器。

```sh
npx playwright install --only-shell chromium
npm run test:browser
npm run test:room
npm run cloud
npm run test:room -- --worker
npm run test:room -- --fallback
```

安装 Chromium 后，运行 `npm run test:e2e` 执行 Playwright Test 的离线、手柄、真机记录器、局域网、Worker、无心跳线程回退、Vite 开发环境和十轮入房、离房及刷新测试。`npm run verify:full` 会先准备构建产物，还包括覆盖率、冲刺回放、三组六人模拟、六个客户端的软件渲染回归和打包。GPU 基准测试单独运行。失败时先修复并重跑出错的步骤。浏览器测试禁用自动重试。

如需在本机加测 WebKit，先执行一次 `npx playwright install webkit`，再运行 `npm run cloud` 和 `npm run test:room -- --webkit`。测试让房主卡顿九秒，同时中断位置同步和保活。队友必须接管房间，双方恢复原席位和原章节，原房主不能抢回房间，任何一端都不能重新入房。WebKit 在页面阻塞时可能延迟后台线程的网络请求。Chromium 另行验证队友卡顿期间持续在线。CI 执行 Chromium 测试。

Chromium 的 Worker 测试项目和 WebKit 测试项目都会运行[第五章浏览器测试](../../tests/e2e/chapter-order.ts)。一个浏览器接收脚本提供的六人名单。较早的请求带回第五章起步进度，随后的新名单仍显示第四章。Chromium 用英文、WebKit 用简体中文检查游戏内任务标题和大厅。只有较新的名单可以改变房主。运行 `npm test -- tests/integration/chapter-order.test.ts` 可检查时间戳相同、指令重试和场次切换的情况。

运行 `npm run test:room -- --fallback` 验证[第五章加速起步](../../tests/e2e/chapter-start.ts)。一个使用 SwiftShader 且禁用 Web Worker 的客户端加入模拟的六人房间。测试暂缓动画回调，保留定时器和网络轮询。第一个用例在首次绘制街景前按下 W。第二个用例先让渲染器提交静止画面，再次暂缓动画回调，然后按下 W。计时器必须在静止画面的同步对象确认完成后，提交一帧行驶画面。按下 W 前车辆必须静止，随后必须向前移动，在发送 8 份新位置样本之前发出一次有效的 `roll`，并通过共用的房间裁判逻辑。测试按顺序核对裁判接受的每条指令。短按油门后车辆会逐渐停下，慢速设备采集画面期间房主可能被截停。起步后只允许房主在至少 7 秒后合法重试一次。剧情场次和检查点必须保持不变，起步时间清空，失败次数加一。重复起步、通过检查点或过早重试都会让测试失败。房间收到起步请求时，玩家必须已经能看到正数车速。暂停动画回调期间，计时器必须且只能提交一帧场景画面，且此时车速必须为正。即使尚未收到队友位置，DOM 观察器也必须在提交前检测到正数车速。起步期间不得链接新的着色器程序。下一帧必须等该帧的同步对象发出完成信号。恢复动画回调后，在 352 × 216 的绘图缓冲区上，前三帧场景各自提交的三角形数量都必须大于 40,000 且小于 120,000。计时结束后，测试会核对绘图缓冲区尺寸、确认抗锯齿已开启并检查 WebGL 错误。测试跟踪游戏自身的 WebGL 同步对象。每次查询的超时值必须为零，上一个同步对象确认完成后才能提交下一帧。日志从恢复动画回调时开始计时，包含等待先前绘制完成的时间。每个 `workMs` 样本从首个非空三角形绘制调用开始，到首次查询确认绘制完成为止，包含 CPU 提交与等待下次查询的时间。单独记录恢复回调后新提交的首帧完成耗时，再统计后续 20 个帧间隔的中位数、第 95 百分位数和最大值。提交重叠、阻塞等待或强制等待渲染完成都会让测试失败。请在同一设备和相近负载下比较耗时。帧率需单独测量。运行 `npm test -- tests/integration/simulation-clock.test.ts tests/integration/frame-queue.test.ts` 检查时钟和渲染队列。

运行 `npm test -- tests/integration/hosting.test.ts tests/integration/rollout.test.ts tests/integration/updates.test.ts` 检查缓存策略、新旧构建交替、探测失败和更新提示。[浏览器测试](../../tests/e2e/updates.ts)在 Chromium 和 WebKit 上验证双语提示和网络异常，并确认页面只加载一次。`npm run smoke` 在内存中针对打包后的 Worker 运行部署验收，测试中跳过实际等待。CI 无需访问线上站点。

检查城市手记时，运行 `npm test -- tests/integration/lantern.test.ts tests/integration/notebook.test.ts tests/integration/venues.test.ts tests/integration/expansion.test.ts`。测试会逐站恢复证据，覆盖路线、回应、街头见闻、带车流驾驶模拟、碰撞和联机挂起。另检查十次进出酒店时的两件前台道具与门廊灯，覆盖减少动态效果和入房失败。构建后，`npm run test:browser` 包括首小时检查和模拟标准手柄。运行 `BAY_NOTES_MATRIX=1 npx playwright test --project=offline tests/e2e/lantern.ts` 覆盖两种语言、两条路线和两种回应。中文使用键鼠，英文全程使用模拟触控。完整组合覆盖首次直接答对、错选后纠正、预览、确认、重载和回放。中文用例还会在回访后切换到英文。设置 `BAY_NOTES_SHOTS=1` 可在本机为每组保存五张截图。脚本无法判断初次游玩的玩家理解了什么。

重新构建后运行 `npm run test:browser`。[首小时测试](../../tests/e2e/first-hour.ts)会读取不含手记数据的存档，写入首条记录后重新加载。测试还覆盖步行或驾车到店，并在十次进出期间监测监听器、定时器、帧缓冲和振荡器。回访时分别验证两种回应。帧率由独立基准测量。

[浏览器脚本](../../tests/e2e/browser-smoke.ts) 以离线方式打开单文件。桌面布局为 960 × 600，SwiftShader 用 480 × 300 的绘图缓冲区，首帧像素检查最多等待 180 秒。脚本检查 WebGL 2 画面、小地图、地图选点、暂停、设置和恢复。页面异常、控制台错误或 HTTP 请求会使检查失败。页面测试失败时脚本会尝试保存 `artifacts/browser-smoke.png`。真实设备帧率、手柄、触控和音频需另外实测。

离线检查也会切到英文、遍历六个菜单页并恢复自动选择。[双人联机测试](../../tests/e2e/browser-room.ts)需要先运行 `npm run build`。测试启动临时回环服务器，用同一浏览器的两个独立上下文验证语言自动识别、建房、切换语言、准备和进入合作章节。全过程使用本地测试昵称，不访问公网房间。在 `npm run cloud` 后执行 `npm run test:room -- --worker`，在本机以打包后的 Worker 和内存数据库复测同一流程。词条约束见[本地化指南](LOCALIZATION.md)。

### 连续驾驶

在本机运行[持续驾驶测试](../../tests/e2e/endurance.ts)。对比时使用同一台设备和同一款浏览器，每次只运行一组配置。默认单人运行 1 分钟。`BAY_PLAYERS` 可设为 1 或 6，`BAY_MINUTES` 可设为 1 到 120 的整数。省略 `BROWSER_CHANNEL` 时使用 Playwright 的 Chromium。小时级长测不在 CI 中执行。

```sh
npm run build
BROWSER_CHANNEL=chrome BAY_MINUTES=60 BAY_PLAYERS=1 npm run bench:endurance
BROWSER_CHANNEL=chrome BAY_MINUTES=60 BAY_PLAYERS=6 npm run bench:endurance
```

[自动驾驶脚本](../../tests/fixtures/observe-session.ts) 通过键盘事件沿街区行驶，碰撞受阻后也使用游戏自带的复位键。脚本只读取本地车辆状态，不写入坐标。六人测试在同一台设备上启动三个浏览器进程和六个独立上下文，使用中英文界面及打包版本的本机回环服务器。缺少房间更新、重连、人数不足、房主变化、图形上下文丢失或整分钟未移动都会使测试失败。

每次运行会覆盖 `artifacts/endurance/1-player.jsonl` 或 `artifacts/endurance/6-player.jsonl`。先确认末尾有 `complete` 记录。数据按席位和分钟拆分，时间单位为毫秒，堆内存和后备存储以字节计，估算里程以米计。帧率只统计提交到最终画布的画面，排除离屏绘制。设置 `BAY_REQUIRE_HARDWARE=1` 后，任一席位使用软件渲染或无法识别渲染器都会使测试失败。GPU 完成确认请使用真机工具。各席位的 `longestGap` 记录已结束的最长提交间隔及其结束时间，分别列出进入动画回调前的等待时间和回调开始至提交的耗时。回调外提交时，两项均为空。采样边界上仍未结束的间隔也计入 `maxGap`。排查卡顿时，对照主线程长任务、耗时最长的单次渲染以及相邻画面提交的最大间隔。用 `taskStart` 和 `passStart` 判断耗时最长的任务和渲染是否重叠。`slowestProgramRead` 记录原有 `getProgramParameter` 调用中耗时至少 8 毫秒且最慢的一次、查询参数编号及调用是否发生在渲染期间。没有达到阈值的调用时，该值为 null。各项起始时间相对于本次采样窗口的起点。延迟上报的长任务可能出现负偏移。

对比每 5 分钟和测试结束时标有 `gc` 的样本。强制垃圾回收可能影响下一个采样区间。在相同画质下重走同一路线后，检查几何体、纹理、缓冲区数量和程序引用数。初期增长可能来自新进入视野的资源。如果重复经过同一区域后仍持续增长，就需要设计针对性测试。这些计数无法反映显存总占用。

### 对比渲染版本

升级 Three.js 时，先核对锁文件和已安装包的原始许可，运行 `npm run notices` 后复核 `THIRD_PARTY.txt`。浏览器冒烟测试会进入拍照模式，强制启用阴影渲染，再返回驾驶。WebGL 绘制错误和阴影贴图警告都会使测试失败。

在同一台支持硬件加速的设备上分别构建基线和待测版本，关闭其他高负载程序。在待测版本目录运行以下命令，参数为可信的基线单文件路径。

```sh
BROWSER_CHANNEL=chrome BAY_ROUNDS=5 npm run test:render -- ../baseline/SunsetBay.html
```

[对比脚本](../../tests/e2e/render-benchmark.ts)交替运行两个版本，覆盖日落湿路、夜雨和晴天干路。它固定随机种子和模拟步长，按真实时间记录每轮驾驶的 180 个帧间隔，核对渲染设备、分辨率以及车速和挡位的变化。为发现重复补光，停车或行驶画面的平均亮度偏移超过 5 个灰阶（满量程 255）时脚本会停止，需人工对照原图。

候选版本在每个采样帧中必须恰好更新一次室外场景世界矩阵。`workP95` 为游戏回调耗时的第 95 百分位数。`firstSteerMs` 从脚本在回调开始前发出右转指令算起，计至首次观察到前轮转动的回调结束。测试另行记录车速表首次显示非零车速的时间。这些计时不包括输入设备延迟或屏幕显示时间。

省略路径可单独测当前版本。检测到软件渲染时，游戏会从最低画质开始。要比较三档画质，请启用硬件加速。

运行 `npm test -- tests/integration/street-view.test.ts tests/integration/environment.test.ts tests/integration/renderBudget.test.ts` 检查逐实例裁剪、遮挡物之间的空隙、海岸边界、被遮挡的海面、道路纹理采样、内容未变时的索引缓冲区、西区实例的颜色和图集坐标、信号灯颜色、远近细节、自动恢复和镜头转回后的场景还原。第五章静态场景简化后，提交的三角形数量须低于原来的 16%，绘制调用次数须低于原来的 35%。这两项统计不含角色和特效。交互对照测试应使用相同的构建设置、存档、浏览器、视口和渲染后端。分别检查仪表、首次显示车辆运动的画面和已完成的场景帧。仅凭 DOM 更新或动画回调无法判断玩家何时看到新画面。

提供对照版本并运行至少 5 轮时，每个场景的 P95 帧间隔中位数增幅不得超过 5%，到达 HUD 的耗时中位数增幅不得超过 10%。 `artifacts/render/` 保存首轮停车和行驶画面，并将所有轮次的数据汇总到同一份 `results.json`。对照阴影、车漆、路面反射和远景，分别比较首次启动、各轮帧率、帧间隔 P95 和最长卡顿。启动值从页面导航计至 HUD 开始显示，包含着色器编译等本机开销。遇到尖峰应在全新浏览器进程复测。结果受显卡、缓存和刷新率影响，不能直接用不同机器的绝对帧率判定回归。

### 单独测量软件渲染

先执行 `npm run cloud`，再用 `npm run test:software` 复现 CI 中的单轮回归。CI 与 `npm run verify:full` 会启动六个禁用后台心跳线程的客户端，从大厅直接切入第五章。切换前，六份房间快照必须一致确认同样的六名在线玩家和同一位房主。准备阶段可能已经发生过房主交接。测试根据首次入房回执定位房主所在的页面，此后固定由该席位操作、提交行驶画面和发出合作指令。房主按下油门后，必须在 24 秒内起步、看到车速变化，六席也须在这段时间内进入第五章。六席共用 CPU，绘制进展单独检查。等房主完成行驶画面、其余五席各完成一帧后，六席都须再完成一帧，且在观察期后半段均有绘制完成。第 24 秒首次检查，必要时每秒复查一次，六席共用 90 秒上限。测量期间必须保持原来的六人在线，房主不变，合作起步结果一致。任何阶段重复加入都会导致测试失败。日志记录各席首帧和最近一帧的完成时间及完成帧数，以及房主按键、仪表响应、起步请求、停车、行驶画面提交和完成的时间。这项检查不设帧率目标。

每轮先按住 W 约 750 毫秒。在共享运行器上，车辆可能在上一帧完成前就已滑停。仅六人 CI 检查可短按方向上键维持低速，前提是服务端已接受起步、车速为正且同步对象仍未就绪。上一帧完成、提交行驶画面、车辆停止或首次按 W 已满 12 秒，任一条件满足后就不再补油。日志记录补油次数。重复起步、停车后才提交首个行驶画面或通过检查点均会导致测试失败。所有时限仍从首次按键算起。下方八秒对比测试只使用 W。

硬件对比会拒绝软件渲染器和无法识别的渲染器，记录动画回调间隔和车速首次大于零的耗时。测试软件渲染时，先在本机构建，再逐项运行下列命令。只使用可信的基线文件。三套基准都交替调整两个版本的运行顺序，默认运行 3 轮，支持 1 至 10 轮。省略路径可单独测试当前构建。

```sh
npm run cloud
BAY_ROUNDS=5 npm run bench:solo -- ../baseline/SunsetBay.html
BAY_ROUNDS=8 npm run bench:six -- ../baseline/SunsetBay.html
```

[软件渲染测试](../../tests/e2e/software-benchmark.ts)每次启动全新的 Chromium 进程，启用 SwiftShader 和抗锯齿，在游戏中禁用 Web Worker。测试使用本机房间服务和内存 SQLite，每个请求增加 120 毫秒延迟。单人驾驶使用 352 × 216 的绘图缓冲区。六人测试使用 3 个浏览器进程，每位玩家拥有独立的上下文，语言中英文交替。在后半程的轮次中，每个进程先创建第二组队员的上下文。房主、语言和绘图尺寸保持不变。每个进程中的两名玩家使用相同的缓冲区尺寸，分别为 448 × 260、390 × 234 或 352 × 216。所有客户端必须保持在线、同步第五章起步状态并各自完成至少 2 帧。这组测试衡量同机资源竞争。请用网络测试验证链路条件和房主迁移。

房主按住 W 约 750 毫秒。[探针](../../tests/fixtures/observe-drive.ts)观察车速变化、着色器程序链接和游戏已有的同步栅栏。探针在进入第四章前启动。返回大厅时只重置菜单时间戳，起步时仍可识别上一章未完成的绘制。[指标计算](../../tests/fixtures/performance.ts)只统计按键后 8 秒内开始并完成的绘制。首个行驶帧要求提交时车速大于零。其完成耗时包含等待轮询成功的时间，无法反映屏幕实际显示的时刻。分别对照车速表、绘制提交和完成时间。逐人检查最长帧间隔以及包含窗口首尾的最长无新帧时间。只计算已完成帧之间的间隔可能漏掉未完成绘制引起的卡顿。队友可能先进入街道。`inFlightAtKey` 单独记录房主按下 W 时已开始、尚未确认完成的绘制，时间相对于按键时刻。该帧不计入吞吐量或窗口内首帧。每个席位（包括车辆静止的队友）都有 `opening`，将首个完成帧的耗时拆分为首次绘制三角形前的时间、提交耗时和提交后的等待时间。`lastBusyMs` 表示从提交到最后一次查询仍未就绪的时长。`pollGapMs` 是从该次查询（若无则从提交）到确认完成的间隔，给出计时误差的上限，其中可能包含调度延迟。若没有帧完成，`opening` 为 null。对照页面开始导航到所有人填好昵称、到房主首个行驶帧完成的两段耗时，检查卡顿是否转移到了启动阶段。

分别检查 `artifacts/solo/results.json` 和 `artifacts/six/results.json`。将所有席位完成的总帧数除以全部席位的总采样秒数，得到平均帧率。提供基线且至少运行 5 轮时，单客户端平均帧率和帧率中位数的降幅均不得超过 10%，首个行驶帧耗时和 P95 帧间隔的中位数增幅均不得超过 10%。六人计时仅用于诊断。检查异常值并在同一台空闲机器上复测。CI 验证帧统计、可见性、章节起步和联机规则，避免依赖运行机器的速度。

如需测量环境本身的波动，构建后运行 `BAY_ROUNDS=8 npm run bench:six -- ./SunsetBay.html`，让同一份文件与自身对照。保存结果后，另行与上一版构建比较。保留失败记录和未完成的配对。每席的 `phases` 会累加各个已完成帧的绘制前耗时、提交耗时、提交至最后一次未就绪查询的时间和此后至确认完成的间隔。加上 `tailMs` 即为完整采样窗口。若查询延迟，就无法确定 GPU 完成绘制的准确时刻。

用 `BAY_ISOLATED=1 BAY_ROUNDS=2 npm run bench:six` 检查共享浏览器进程对首帧的影响。此模式在同一台机器上启动六个浏览器进程，会占用更多内存。默认模式下，1 号与 4 号、2 号与 5 号、3 号与 6 号席位分别共享进程。将每对席位的前两帧完成时间与 `artifacts/six-isolated/results.json` 中的结果对照。房间设置、语言组合、创建顺序和分辨率保持一致。请与默认压力测试和多台独立设备的结果分开统计。叠加快速切章时，结果写入 `artifacts/six-isolated-quick/`。

用 `BAY_QUICK_START=1 npm run bench:six` 复测快速切章。此模式取消大厅额外的 1.4 秒等待，结果单独写入 `artifacts/six-quick/`。只比较相同模式。查看 `slowestSubmission`，区分提交前的等待、绘制提交和随后等待栅栏确认的时间。即使提交跨过窗口末尾也记录耗时。对照同一席位的 `queries` 检查着色器日志读取和至少 8 毫秒的程序参数查询。每项从房主按键起计时。最长帧间隔的分解见 `slowestGap`，它可能对应另一次绘制。

### 排查联机准备超时

先运行 `npm test -- tests/integration/lobby-connection.test.ts`。用例让服务端继续运行，客户端暂停 8.8 秒，再分别让心跳或点击先于排队的房间消息执行。正常运行时连续 8.5 秒未收到消息仍会重连。长时间卡顿恢复后，客户端只给排队消息一次最长 1.5 秒的处理机会。连接明确关闭时立即进入重连流程，收到包含本人的新名单后才恢复操作。

再运行 `npm run build` 和 `npm run test:room`。局域网用例让英文队员按住准备按钮，中文房主下车再回到大厅。队员看到 `On foot` 后才松开按钮。测试 Worker 时，先运行 `npm run cloud`，再运行 `npm run test:room -- --worker`。这个用例使用普通单击。两条路径都检查只发出一次准备指令，双方看到准备状态，房主可以开始合作。

| 最后一条可见信号                      | 优先检查                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 按住准备后名单未更新                  | 房主是否成功下车、移动快照是否到达                                                             |
| 松开按钮后没有 `sent ready=true`      | 按钮是否被替换、WebSocket 是否已关闭、发送队列是否拥堵                                         |
| 已发送但两端没有都出现 `2/true/false` | 日志中的三个值依次表示在线人数、队员是否准备、合作是否开始。检查服务端裁定、连接变化和快照顺序 |
| 两端都显示队员已准备，但房主无法开局  | 检查队员能否取消准备、房主名单中该队员是否显示已准备，以及房主的开局按钮是否可用               |

页面崩溃、连接关闭或重新入房会立即使测试失败。保留相对时间和状态变化即可。排查时不要打印完整网络帧、邀请码或令牌，也不要自动补点会切换准备状态的按钮。

### 复现卡顿和离房延迟

运行 `npm test -- tests/integration/cloud-transport.test.ts tests/integration/presence-worker.test.ts tests/integration/cloud.test.ts tests/integration/lobby-connection.test.ts tests/integration/renderBudget.test.ts`。模拟时钟覆盖延迟到达的超时回调、持续断网、保活上限、准备指令与保活并发、取消连接和重连期间退出。切换画质的测试还检查单次长帧、暂停、自动恢复和手动选择。

先用 `npm run cloud` 构建 Worker，再运行 `npm run test:room -- --worker` 强制使用 SwiftShader。双语玩家进入合作第一章后，脚本用本地同步请求暂停英文队员主线程 9 秒。中文房主必须在 7.8 秒在线阈值之后仍收到两人在线的名单。脚本还会检查队员恢复正常同步、双方各入房一次、离开后可见建房按钮、服务端逐人确认退出及最终席位为零。日志中的 `sent leave` 和 `leave acknowledged` 分别表示请求发出和服务确认，可与菜单可见性分开排查。

用同一构建运行 `npm run test:room -- --fallback`，在两个页面上禁用 Web Worker。测试等到英文队员发出新样本后，先阻塞其主线程 2053 毫秒，再紧接着阻塞 9000 毫秒，随后对中文房主重复相同操作。每次对方都必须观察到至少 10 秒没有新样本，期间没有后台保活。两人必须持续在线，房主、身份及章节均保持不变。暂停的玩家恢复后，必须收到包含新采样的名单。真正断网时，降级模式在 13 秒后将该席位标为离线。席位仍在 24 秒后过期。

测试只模拟主线程阻塞。操作系统挂起整个浏览器时，后台线程也可能停下。评估实际流畅度时请在相同的设备、分辨率和视角下比较连续帧间隔。进入大厅所用时间还包含载入资源和着色器编译。

### 手柄和震动

`npm run gamepad:check` 生成可离线打开的手柄检测页 `artifacts/gamepad-check.html`，页面控件为中文。页面不会上传读数，不存储设备信息，只在点击轻振或重振时发出短促测试指令。游戏和检测页共用 [pad.ts](../../apps/game/input/pad.ts)。`npm run test:gamepad` 使用隔离的模拟设备验证检测页，`npm run test:browser` 在游戏中验证第二只手柄接管、权限中断、双扳机制动及松开 LT 后起步。

1. 用 USB 或蓝牙连接设备，聚焦页面并按一下手柄按键。分别记录系统、浏览器版本、连接方式、手柄型号和映射支持情况，不记录设备序列号。如果无法识别按键布局，且手柄支持标准模式，请切换到该模式。
2. 试按 RT、LT 并观察单独和同时按下的读数，确认松手归零。检查摇杆、按键，再切换设备和断开重连。
3. 从左到右依次点「轻振」「重振」「停止」，手持设备记录两次震感和停振情况。接口返回值只能说明指令的执行结果。窗口失焦时，页面应暂停检测并请求停振。
4. 用相同浏览器在游戏里分别测试轻擦与侧滑撞墙。方向、扳机与手刹松开后，再切换另一只手柄。若浏览器拒绝手柄访问，检查键盘能否继续控制。

接口参考 [Gamepad 规范](https://www.w3.org/TR/gamepad/)、[设备列表与权限](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getGamepads)和[震动执行器](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator)。

### 六人满房与弱网模拟

在本机启动六个独立的大厅客户端。每个客户端走实际的公网轮询、重连、城市快照和剧情协议。[测试脚本](../../tests/scenarios/room-soak.ts) 拦截进程内的 `fetch`，把请求交给构建出的 Worker 和内存 SQLite。脚本用简化的测试界面代替游戏界面，并模拟 592 个城市实体。无需公网地址、账号、付费服务器或外部数据库。浏览器渲染、WebRTC 直连和生产数据库延迟另行验证。

```sh
npm run cloud
npm run test:soak
npm run test:soak -- --profile=interconnect
npm run test:soak -- --profile=serialized
npm run test:soak -- --profile=interconnect --seconds=10800 --seed=514
npm run test:soak -- --seconds=10800 --seed=903
npm run test:soak -- --seconds=600 --realtime
```

CI 默认用模拟时钟推进 540 秒，让六名玩家各当一轮房主，步长 25 毫秒。`--seconds` 支持 75 至 86400 秒，`--realtime` 使用真实计时器。用相同种子复现各席位的扰动序列，默认值 903。真实计时下操作系统调度也会影响请求顺序。

| 席位 | 合成链路        | 基准往返时延 | 单向均匀抖动 | 同步请求丢失概率 |
| ---- | --------------- | -----------: | -----------: | ---------------: |
| 0    | 同城固网 A      |        42 ms |        ±8 ms |               0% |
| 1    | 省际固网 A      |        92 ms |       ±23 ms |               1% |
| 2    | 跨省互联 A 与 B |       165 ms |       ±45 ms |               2% |
| 3    | 跨网移动 B 与 C |       275 ms |      ±105 ms |               4% |
| 4    | 跨境互联 C 与 D |       460 ms |      ±170 ms |               7% |
| 5    | 远距离漫游 D    |       790 ms |      ±330 ms |              10% |

A 至 D 仅标识假设的网络。参数用于验证行为，不能推断实际地区或运营商服务质量。上下行延迟分别抽样。每次同步按表中概率决定是否丢失，若丢失，则等概率丢弃上行请求或下行响应。此处模拟应用层请求或响应丢失，未模拟底层 TCP 重传。脚本还会刻意丢弃指定的剧情回执。

每轮从准备、开局到完成六章，轮换两种结局。脚本在服务端确认玩家通过检查点后丢弃这次回执，随后让房主断网 14.5 秒。其余五人必须确认同一名新房主并继续任务，旧房主必须以原身份返回，六端须对房主、进度、结局达成一致，并恢复城市帧。每轮间隔约 90 秒，剩余时间不足一轮时维持房间同步，退出后检查席位清零。

日志中的时间单位是毫秒。`election` 是从房主断网到其余五人确认同一位新房主的时间。`recovery` 是从网络恢复到六人的名单、房主和剧情进度一致的时间。`p95` 是各席位收到含房间快照的响应时，往返耗时的第 95 百分位数。`lost` 统计模拟链路丢失的次数，`blocked` 统计断网期间受阻的请求数，`missingAcks` 统计主动丢弃的剧情回执数。`reconnects` 必须等于计划断线次数 `cycles`，否则测试失败。并发争抢目标、延迟到达的前房主指令和退出时的写入冲突另见 `npm test -- tests/integration/six-player-story.test.ts`。

#### 六路切换

CI 另跑一次 `--profile=interconnect`。六席在每轮合作开始后同时切换到各自的另一条合成链路，已发请求沿用原时延。两组路径的上行时延为 16 至 514 毫秒，下行为 28 至 603 毫秒，单向抖动按路径取 ±8 至 ±116 毫秒。具体数值见脚本中的 `routes`。这组场景用连续丢弃两次同步请求或响应替代随机丢失，区分 `lostUp` 和 `lostDown`。每轮三席丢上行、三席丢下行。丢失发生在应用请求层。

`switchMs` 从切网算到房主收到新响应且五个队友均应用了最后一次丢失之后生成的城市帧。每轮还检查合作进度、房主断线与原身份重连，最后检查总重连数、轮换次序和清场。

这组场景还会在每轮的第一个驾驶检查点丢弃前两次提交（`droppedClaims`）。第三次提交到达服务端并推进剧情，但响应不返回。客户端须从房间快照得知进度已更新，在 5.3 秒超时前取消旧请求（`retiredClaims`），并保持六人在线、房主不变。随后才注入计划内的房主断网。定向复现可运行 `npm test -- tests/integration/cloud-transport.test.ts`。

房主迁移后，暂缓一名玩家的轮询，直到另一名玩家在第五章起步。延迟的玩家必须从进度 8 直接追到 10，每轮记录一次已确认的跳转（`skippedStarts`）。轮询可能错过进度 9，因此要比较六人当前的完整剧情快照。只接受同一场次的预期章节入口或紧接着的起步状态。检查点、重试次数、章节或结局不符时，检查失败。这一步沿用原有的 9 秒时限。

#### 位置请求排队

使用 `--profile=serialized` 时，房间满员后六条上行链路分别每 1,250 毫秒放行一次同步请求。模拟链路另外引入 200 至 335 毫秒的往返时延。已取消的请求仍占用原定的发送时段。指令和退出请求无需排队。这组测试用排队替代随机丢包，每轮仍会丢弃一次检查点确认并让房主断网。CI 检查每个席位是否实际发生过排队，以及最长等待时间（`maxQueue`）加上 335 毫秒后是否仍低于 5,300 毫秒的请求时限。

单独复现时运行 `npm test -- tests/integration/cloud-backpressure.test.ts`。测试只限制六条链路中的两条。其中一组往返时延为 800 毫秒，首位队友在 5.5 秒后入房，再过 6 秒其余四人加入。测试检查位置数据的新鲜度、其他四条链路的同步连续性和网络恢复后的更新频率。突然降速时，已在途的请求仍可能超时。

#### 真实异地复核

仅在取得参与者同意且有可用的免费线路时进行。使用六台独立联网设备，按席位记录粗略地区、运营商、接入方式、版本、语言和是否直连。禁用测试脚本的延迟注入。单一出口、多标签页或 VPN 不能证明跨运营商覆盖。

让六人同房，确认满房限制和准备状态。合作进入第二章后，让一名队员切换网络。再让房主断网约 12 秒，其他五人保持在线并推进到第三章。分别记录房主交接时间、恢复网络到身份确认的时间、六端恢复同一进度的时间和最终退出结果。逐轮轮换房主，比较中英文界面。先确认剩余免费用量再延长测试。记录中排除房间码、令牌、精确地址和原始网络帧。

运行 `npm run field:check`，在游戏旁离线打开 `artifacts/field-check.html`。每个席位使用一份记录器，约定与房间码无关的四位测试编号、原房主席位和统一的地区、运营商代号。保持游戏在前台。若用另一台设备记录，联网事件只反映记录设备的状态。按统一口令标记房主断网和恢复时刻。其余五人在恢复前分别标记房主交接和进入第三章。刷新前每人保存一份 JSON，失败也要记录。

打开协调员面板，选择同一轮的六份文件。记录器会拒绝混用版本、编号、原房主或重复席位。它会比对新房主和结局，并按每台设备的手动标记分别计算耗时。确认项缺失、房主断网时长超出 10 至 15 秒，或地区、运营商、语言任一项少于两种时，会提示记录不完整。记录器不能核实所填线路，也不读取游戏数据或上传记录。谨慎解读转入后台后的计时。每轮换用新编号。

### 在六台设备上测量驾驶响应

1. 运行 `npm run field:kit`。在可信局域网的主机上运行 `node artifacts/field/RoomServer.mjs --lan`。六台设备都打开该进程显示的同一个局域网地址。按 **L**，在“联机服务器”模式下创建或加入同一房间。无需公网服务。测试后按 **Ctrl+C** 停服。普通游戏和发行包不包含记录面板。
2. 六辆车在同一章节或自由驾驶中停稳。打开菜单中的“驾驶测试”，输入本轮专用的四位编号和各不相同的 1 至 6 号席位。编号不得使用房间码。只有实体设备上仅运行一个席位时才勾选确认。点“准备”，回到游戏。等待统一口令，同时按住 **W**、**↑** 或触屏油门。保持同样的按压时长、路线和画质。每台设备从本机输入开始记录 8 秒。保持前台，不要暂停或切章。
3. 再次打开菜单，点“保存 JSON”。在本机离线打开 `artifacts/field/field-check.html`，展开协调员面板，在“驾驶测试”下选中六份 `drive-*.json` 文件。记录包括构建指纹、轮次、席位、语言、章节、房间状态、渲染类型、实际画质档位、计数和相对计时。记录器不上传数据，不保存玩家标识、地址、GPU 型号或绝对时间。构建、轮次和章节必须相同。将格式相同的记录一起导入。各设备的时钟彼此独立。
4. 对比仪表首次变化、首个行驶帧提交、首次确认 GPU 完成行驶帧、最慢提交和最长空白间隔。P95 按帧提交间隔计算。软件渲染复用游戏已有的栅栏。硬件模式下，工具在后续绘制前以非阻塞方式查询栅栏，一次可能确认多帧。确认时间含轮询延迟，无法反映屏幕实际显示时间。对于相邻两次确认之间的最大间隔，`details.gap` 会记录其终点相对本机输入的时间、间隔内游戏动画回调之间最长的空档和提交帧数。空档可能与 GPU 争用、浏览器调度或其他任务有关。不同格式的旧记录请分批汇总。仅记录提交的样本请单独比较。注意实际画质档位有无变化。六份记录都有效、识别出硬件加速且确认行驶帧完成，汇总才会标明六席均为硬件加速。浏览器隐藏渲染器时无法确认。
5. 房间状态约每 200 毫秒采样一次，短暂变化可能漏记。缺人、切后台、暂停、断线、房主变化、探测失败或未测得起步时请保留记录并重测。设备独立性由玩家声明，工具无法核实物理设备或确认六份记录来自同一房间。使用上面的手动记录器单独测试断线和房主迁移。

构建真机工具后，在支持硬件加速的电脑上运行 `BROWSER_CHANNEL=chrome npx --no-install playwright test --project=field-hardware` 可完整演练。此本机检查启动六个客户端，用中英文进入合作剧情第一章，从静止起步，离线核对六份导出文件。结果写入 `artifacts/field-hardware.json`，设备独立性保持未确认。另一个离线页面会向画质控制器提供慢速回调的时间戳，在像素比为 1.25 时检查视口、拍照取景和窗口尺寸变化。只有六人测试提供计时数据。实地测试请使用六台实体设备。

### 冲刺与网络时序

`npm run replay` 用[已记录的冲刺轨迹](../../tests/scenarios/sprint.json)测试两组丢包和抖动，各运行 1,000 次。先检查基准赛能完成，再比较改动前后的 `finished`、`rejected`、`missing`。两组使用相同的随机种子序列。丢失率为 5%、抖动上限为 300 毫秒时，至少应有 999 次有效完赛。丢失率为 12%、抖动上限为 600 毫秒时，至少应有 990 次。任何样本缺失或任一组未达标都会使 CI 失败。若要调整门槛，请先核对轨迹和规则变化。

### 本地发行包

运行 `npm run verify` 后，执行 `npm run release:pack` 将重新构建的文件与已测试的文件比对，确认一致后打包。请先安装 `zip` 和 `unzip`。在 `artifacts/release/` 查看单文件游戏、两份 ZIP 和 `SHA256SUMS`。具体流程见[发布指南](RELEASING.md)。

## 常见问题

- 找不到 `RoomServer.mjs` 或主页返回 503 时，先运行 `npm run build`，确认服务器和 HTML 在同一目录。打开 `apps/game/index.html` 只会得到尚未注入脚本的模板。
- 8787 端口已被占用时，可在 macOS 或 Linux 运行 `PORT=8790 npm start`。使用 PowerShell 时先执行 `$env:PORT='8790'`，再执行 `npm start`。
- 如果有仪表但场景空白，打开开发者工具检查 WebGL 2 和着色器编译错误，确认浏览器启用了硬件加速。
- 如果没有声音，先点击画面或按驾驶键，让浏览器允许启动音频，再用 **V** 检查静音状态。
