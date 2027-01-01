# 发布与回退

[English](../en/RELEASING.md) · **简体中文**

启用 GitHub Actions 后，[工作流](../../.github/workflows/ci.yml)在面向 main 的 PR、main 推送、正式三段版本标签推送以及手动运行时执行验证。该工作流仅在推送标签时发布 GitHub Release。仓库可见性决定谁可以下载发行包。试玩站点、线上房间和生产数据库由运营者另行维护。

## 权限与费用

- 正常推送、PR 和手动验证均使用标准 Linux 运行器、只读仓库权限及临时测试数据。验证任务最多运行 20 分钟。普通构建在运行器上打包自检，不将截图、日志文件或游戏包作为工作流产物上传。平台本身的任务日志依然可能保留。
- 发行任务限时 5 分钟。只有推送新建的正式版本附注标签才可能发布。标签必须与包版本一致，且直接指向远端 `main` 最新且已审查的提交。手动运行只执行验证。公开前，请按账户可用功能设置分支与标签保护，限制发行权限。标签对象中的名称必须与推送的标签名一致。请将标签直接指向提交。
- 私有筹备阶段在 [Dependabot 配置](../../.github/dependabot.yml)中将普通版本更新的 PR 上限暂设为 0，以免自动创建新一轮构建。安全更新使用独立配置，验证任务继续运行 npm 审计。开放协作时保持这两项设置不变。开启自动创建 PR 的功能前需另行授权。
- 私有仓库的工作流会使用账户额度。无论仓库是否公开，启用自动任务或重跑前都要确认授权，检查剩余计算额度、存储和计费限制。无法确认零额外费用时，只运行本地验证。任务超时和短期保留不能替代账户的支出限制。

## 命名与历史

- 在仓库根目录运行 `npm pkg get description keywords`。将 [package.json](../../package.json) 中的英文 `description` 用作 GitHub **About** 简介，将 `keywords` 用作 **Topics** 主题。保存后核对简介和主题集合。网站字段留空，以便独立管理部署。GitHub 将这些设置与源码分开保存。

- 界面只显示当前语言的游戏名。仓库路径、包名、存档键、联机协议与既有下载文件名保持兼容。发行标题只写标签，如 `v1.0.0`。发行说明默认使用英文，链接到对应的简体中文版本记录。两种语言的正文分开维护。标签工作流也遵循这一约定。发布前请复核生成的文案。
- 游戏、Worker 和压缩包名称统一使用 [package.json](../../package.json) 中的版本号。核对[版本记录](../../CHANGELOG.zh-CN.md)与锁文件中的版本号。使用提交编号和校验和确定回退目标。
- 以存档、联机协议和服务接口为兼容性边界。兼容修复递增修订号，兼容的新玩法递增次版本号。破坏兼容性的改动递增主版本号并说明迁移方法。参考[语义化版本](https://semver.org/lang/zh-CN/)。
- 更新展示标题或说明可以直接编辑 Release。修改已发布的软件要发新版本，保留原标签、下载文件与摘要。详见 [GitHub 发布管理](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)。

## 本地复现

请在 Linux 或 macOS 上使用完整的 Git 克隆，准备 Node.js 26、npm、zip 和 unzip。以下命令按 CI 主要检查的顺序排列。审计、首次安装依赖和下载浏览器需要联网。单独的 Gitleaks 扫描步骤见[开源前检查](OPEN_SOURCE.md)。

```sh
npm run check:history
npm run check:source
npm ci --ignore-scripts --no-audit
npm audit --audit-level=moderate
npm run check:docs
npm run verify
npm run replay
npm run test:soak
npm run test:soak -- --profile=interconnect
npm run test:soak -- --profile=serialized
npx playwright install --only-shell chromium
npm run test:e2e
npm run test:software
npm run release:pack
npm run check:deployment -- --release
```

如果新装的 Linux 系统缺少浏览器依赖，请执行 `npx playwright install --with-deps --only-shell chromium`。离线页面须小于 3 MiB，Worker 经 gzip 压缩后须小于 2 MiB。`npm run release:pack` 会在临时目录重新构建网页、局域网服务和 Worker，与已测试的文件逐字节比较。发现差异时打包会停止。请重新运行 `npm run verify`，如果差异仍然存在，再排查原因。打包还会检查压缩包内容、解压后的文档链接和部署地址。只从 `artifacts/release/` 选择本次构建的四个文件。

| 文件                          | 用途                                                                 |
| ----------------------------- | -------------------------------------------------------------------- |
| `SunsetBay.html`              | 单文件离线游戏，用支持 WebGL 2 的浏览器打开                          |
| `sunset-bay-1.0.0.zip`        | 离线网页、局域网服务器、macOS 启动器、双语玩法与联机指南、自检与许可 |
| `sunset-bay-worker-1.0.0.zip` | 内嵌网页的 Worker、D1 SQL 迁移、双语指南、自检与许可                 |
| `SHA256SUMS`                  | 上述三个文件的 SHA-256 摘要                                          |

将四个文件放在同一目录，在该目录执行 `sha256sum --check SHA256SUMS`，macOS 可用 `shasum -a 256 -c SHA256SUMS`。标签指向包含构建脚本、素材和锁文件的源码提交。重新构建前请按锁文件安装依赖。依赖目录、编译产物和运行数据均留在版本库之外。

验证构建能否复现时，请使用相同的操作系统、Node.js、依赖和 ZIP 工具，在另一目录重新构建同一提交，并比较两份 `SHA256SUMS`。打包时会统一 ZIP 条目的 UTC 时间戳和权限，只有 `Start-LAN.command` 需要执行权限。压缩包内的时间戳不代表发行日期。校验下载文件时请使用对应发行版随附的清单。

## 应急发行

私有仓库和公开仓库均可在本地导出并演练恢复。**应急流程仅允许向私有仓库实际发布。** 仓库公开后，保留本地候选包，待[标签发行工作流](#从提交到发行)获准且可用后再发布。不要取消任何必需检查。

使用来源可信、已检出目标提交且没有未提交改动的仓库、Node.js 26 和[本机 Docker 环境](DEVELOPMENT.md#用-docker-在本机运行-ci)。保留分支和标签保护。以下命令无需 GitHub 凭据。安装和审计依赖仍需联网。导出成功后，将命令输出的摘要赋给 `RECEIPT`，并在导出目录之外独立保存。

```sh
npm run release:prepare
npm run release:local
npm run release:verify -- "$RECEIPT"
npm run release:drill -- "$RECEIPT"
```

### 选择发行路径

`npm run release:prepare` 只报告路径，不执行构建。`npm run release:auto` 在两条路径上都运行完整的本地检查。本地路径还会导出发行包。托管路径在本地检查通过后停止，等待授权后按下文的标签工作流操作。两条路径都不会推送引用、启动 Actions、发布或部署。需要直接导出时使用 `npm run release:local`。

两条路径选择命令都可传入账户核查文件，例如 `npm run release:prepare -- "$REVIEW"` 或 `npm run release:auto -- "$REVIEW"`。在仓库之外保存本地 JSON 文件。将示例值全部换成当前账单页面的读数、准确的仓库名和 UTC 核查时间。确认超额预算为零且启用了阻断，并核实当前 [Linux 费率](https://docs.github.com/en/billing/concepts/product-billing/github-actions)。文件内不得写入凭据。

```json
{
  "repository": "owner/repo",
  "checkedAt": "2026-12-25T12:00:00Z",
  "includedUSD": 12,
  "usedUSD": 12,
  "linuxUSDPerMinute": 0.006,
  "freeStorageMiB": 400,
  "zeroBudgetBlocksUsage": true
}
```

仅在选择这项可选查询时，通过环境变量提供具有个人 Plan 读取权限的 `BAY_BILLING_TOKEN`。仅凭[用量汇总](https://docs.github.com/en/rest/billing/usage)无法确认个人账户的剩余额度或超额阻断状态。工具对比本月账户总用量金额与页面读数，取较高值。规划时按标准 Linux 计算 60 分钟，并预留 64 MiB 存储。证据缺失、核查超过 15 分钟或不在当前 UTC 月份、数据不可用、产生计费或余额不足时都会选择本地导出。此结果用于估算，推送前仍需重新核实账户。

### 核对导出结果并演练恢复

[启动脚本](../../tools/ci/docker.sh)执行全套测试和归档扫描，无需挂载宿主目录即可传回已通过测试的原始文件。四个固定发行文件和本地记录 `release-manifest.json` 会保存到 `artifacts/emergency/RECEIPT/`。记录关联版本、提交、Git 树、测试数量、合作剧情修订号、日志摘要和文件摘要。只有在可信机器上独立保存摘要，才能据此检测替换。摘要不具备签名效力。不要上传本地记录或仅凭目录名认定验证通过。丢失摘要或源码变化后需重跑全套验证。

演练使用内存中的 GitHub 模拟服务和临时文件，模拟上传响应丢失，恢复草稿，检查重复发布防护，破坏 Worker 副本并还原之前保存的整套文件。要演练回退到其他已发行版本，运行 `npm run release:drill -- "$RECEIPT" "$PREVIOUS_DIR" "$PREVIOUS_VERSION" "$PREVIOUS_SUMS_SHA256"`。依次提供含四份原始文件的目录、不带 `v` 的版本号及独立记录的 `SHA256SUMS` 文件摘要。演练不会改动生产数据库和站点。线上回退前需另行核实迁移兼容性。

### 实际发布需单独授权

`npm run release:publish -- "$RECEIPT"` 默认只执行离线演练。实际发布需要准确的私有仓库名和已存在的附注标签对象 ID，远端 main 必须指向同一提交。先获取最新引用并复核标签、版本和权限。推送 main 或标签可能触发常规工作流并消耗计算额度。应安排唯一的发布者，并在使用本路径前确认托管发行已停止。标签缺失或必需检查受阻时，保留候选包并按仓库规则处理。工具不会创建或移动 Git 引用。

只有获得实际操作授权后，才使用仅限目标仓库、具有 Contents 写入权限的专用 `BAY_RELEASE_TOKEN`。将 `REPO` 设为准确的所有者和仓库名，将 `TAG_OBJECT` 设为已复核的附注标签对象 ID。此私有发行流程中，唯一能写入远端发行版的命令是 `npm run release:publish -- "$RECEIPT" --apply "$REPO" "$TAG_OBJECT"`。使用 `npm run release:verify -- "$RECEIPT" --remote "$REPO" "$TAG_OBJECT"` 只读核对远端结果。凭据不得进入 Docker、源码、命令参数或日志。

响应丢失时先检查[发行版与草稿](https://docs.github.com/en/rest/releases/releases)，沿用原来的验证摘要。匹配的草稿只补传缺少的文件。工具在发布前后都会重新下载并逐字节核对。若已有完全相同的正式发行版，工具不会写入。遇到其他草稿、附件不完整、重复记录或标签变化时会停止。恢复时不要删除标签或替换已发布的文件。进程异常终止后，先确认没有活跃发布者，才可移除 Git 公共目录下空的 `bay-publish.lock` 目录。这把锁只覆盖当前仓库和关联工作树。

## 从提交到发行

在[开源检查](OPEN_SOURCE.md)中核对源码、归档、素材与许可。从当前分支构建的 Worker 包含[独立自检说明](WORKER.md)、检查脚本和内存数据库适配器。打包脚本逐项核对压缩包内容与原文件，并在各自独立的临时目录中运行自检。已发布的附件保持原样。

推送发行标签前，在本仓库的**设置 → 常规 → 发行版**中确认已**启用发行版不可变性**，并保留分支和标签保护。无法确认时请停止操作。工作流没有管理员令牌，无法预先检查这项设置。[GitHub 在发布时锁定标签和附件](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)。请在草稿阶段备齐所有文件。修复已发布的软件时应使用新版本号。

1. 下次发行时运行 `npm version patch --no-git-tag-version` 或选择合适的版本增量。最终验收前，更新中英文 README，在[版本记录](../../CHANGELOG.zh-CN.md)中标明发行日期，核对两种语言的版本号和下载文件名。运行 CI 前按[翻译维护流程](../../CONTRIBUTING.zh-CN.md#维护双语文档)更新复核记录。
2. 公开后遵循[受保护分支流程](DEVELOPMENT.md#公开后的维护)。合并通过检查的改动，在干净的 main 上执行 `git pull --ff-only`。根据所选发行流程，确认 `git log -1` 与 Actions 验证的提交或本地发行回执中的提交一致。标签名必须与包版本完全一致，格式为 `vMAJOR.MINOR.PATCH`。
3. 从 `package.json` 读取发行版本号，标签和发行包统一使用该版本号。先检查标签创建者的署名，再用 `git ls-remote --tags origin` 确认远端尚无同名标签。单独获得发行授权后方可推送新建的附注标签。推送前再次核对远端 `main` 并检查标签。发行完成前保持主分支最新提交不变。若有变动，停止操作并重新审查。禁止移动已有标签。

```sh
set -eu
npm run check:identity
git fetch --no-tags origin refs/heads/main
test "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)"
tag=$(node -p '"v" + require("./package.json").version')
git tag -a "$tag" -m "$tag"
npm run check:history -- --all-refs
git push --no-follow-tags origin "refs/tags/$tag"
```

4. 只读任务 `verify` 重新执行全套检查，包括六人网络测试、房主交接、合作结局、局域网双语房间和 Worker 恢复测试。只有推送新标签才会将通过检查的四个文件传给 `release`。中间产物保留 1 天，已发布的附件可继续下载。
5. 只有 `release` 具有 `contents: write` 权限。该任务使用临时令牌，不检出源码，也不执行项目脚本。它核对单独传递的清单摘要、三个游戏包的摘要、远端 `main` 和附注标签，再创建与本次运行关联的草稿。任务核对机器人身份、草稿编号以及每个附件的文件名、上传状态、大小和摘要，四个文件全部匹配后才按编号发布。
6. 只读任务 `verify-release` 检查标签和 GitHub 签发的发行证明。它重新下载四个文件，逐一与证明核对，再校验清单和各个游戏包的摘要。另请确认未登录时可以下载，并离线打开游戏。

### 核验不可变发行版

原始发行版 `v1.0.0` 早于这项保护措施，没有发行签名证明。请保留原版，使用校验和与独立构建结果核验该版本。

核验后续不可变发行版时，将四个文件下载到同一个空目录，把 `tag` 设为包含前缀 `v` 的完整标签名。使用已登录 GitHub 的新版 [GitHub 命令行工具](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/secure-your-dependencies/verify-release-integrity)，在该目录中运行以下命令。

```sh
set -eu
: "${tag:?}"
version=${tag#v}
gh release verify "$tag" --repo AmoyDreamer/sunset-bay
for file in SunsetBay.html "sunset-bay-$version.zip" "sunset-bay-worker-$version.zip" SHA256SUMS; do
  gh release verify-asset "$tag" "$file" --repo AmoyDreamer/sunset-bay
done
```

发行证明将标签、提交和上传的附件关联起来。要确认源码能否生成完全相同的文件，仍需独立构建。GitHub 自动生成的 ZIP 和 TAR.GZ 源码包应另行解压，与标签对应的 Git 文件树逐项比对。

### 恢复中断的发行流程

- 请求超时后，重试前先查看已发布的发行版和草稿。如果上次留下的草稿与原工作流的运行记录一致，重跑该次运行中失败的任务，只补传缺失的文件。若记录冲突、引用变动或文件不符，应停止操作。禁止覆盖附件或重建标签。
- 已发布且匹配的不可变发行版无需再次写入。即使验证失败，发布也可能已经成功。如果自动重试后仍未取得签名证明，只重跑 `verify-release`。若持续失败，应查明原因后再推荐下载。

运行 `npm test -- tests/integration/release-workflow.test.ts`，使用本地测试数据演练发布、恢复和验证。测试会模拟 GitHub 的响应。下次获得授权正式发行时，仍需核验实际权限和签名。

## 公网服务和回退

- 先按[独立部署指南](DEPLOYMENT.md)在隔离环境验证同源房间。GitHub Release 不会自动更新任何站点。
- 部署后执行[部署验收](DEPLOYMENT.md#验证部署结果)，记录版本号、摘要及通过轮数。在验收和房间测试均通过前，保留已验证的回退副本及其配置。
- 发布前备份数据并记录当前版本。用两个独立浏览器完成建房、加入、断线重连、接力结算和离开。按[联机指南](ONLINE.md)核对房主交接流程，并确认所有玩家看到的游戏版本均与预期一致。生产凭据只交给托管平台，切勿写入构建物或仓库。
- 局域网回退时同时恢复页面和服务器。公网回退前先确认数据库兼容性，再恢复上一个已验证的 Worker 及其站点配置，并验收该构建。遇到不兼容的迁移，先暂停写入，在隔离环境中验证修复或备份恢复方案，保护新增记录。
- 发行包扫描覆盖当前构建，CI 扫描当前检出提交可追溯的历史。发布前另行审查其他分支、标签、发行附件、工作流日志和第三方许可。
