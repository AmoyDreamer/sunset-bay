# 开源前检查

[English](../en/OPEN_SOURCE.md) · **简体中文**

每次审查针对一个确定的提交及其构建产物。公开仓库、发布软件和部署站点分别决策。

## 权利与素材

| 随包内容                    | 来源和许可                                                                                                                                 | 分发时的处理                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| 原创代码                    | [项目 MIT 许可](../../LICENSE)                                                                                                             | 保留版权及完整许可。仅对有权授权的内容声明 MIT。                                             |
| Three.js 及所用扩展         | [Three.js](https://github.com/mrdoob/three.js) 的 MIT 许可                                                                                 | 页面内保留许可全文。Worker 嵌入同一页面。                                                    |
| 局域网 WebSocket 服务       | [ws](https://github.com/websockets/ws) 的 MIT 许可                                                                                         | 服务脚本中保留项目和 ws 的完整声明。                                                         |
| Three.js 内嵌的三角剖分代码 | [Mapbox Earcut 3.0.2](https://github.com/mapbox/earcut/blob/v3.0.2/LICENSE) · [ISC](../../licenses/earcut.txt)                             | 独立页面、Worker 内嵌页面和两份 ZIP 的许可清单都应保留完整声明。                             |
| ws 改编的队列               | [async-limiter](https://github.com/STRML/async-limiter/blob/v1.0.1/LICENSE) · [MIT](../../licenses/async-limiter.txt)                      | 将上游声明保留在局域网服务脚本及两份 ZIP 的许可清单中。                                      |
| Barlow Condensed            | [The Barlow Project Authors](https://github.com/jpt/barlow) 的 [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/) | 随软件原样嵌入 Fontsource 的 WOFF2，保留作者声明与 OFL 全文。字体仍按 OFL 分发，不单独出售。 |
| 天空与路面                  | [Poly Haven 素材许可](https://polyhaven.com/license)为 CC0，具体作者和处理见[素材记录](../../assets/CREDITS.zh-CN.md)                      | 保留来源。仅使用素材本身，网站预览图、标志与页面文本不能一并推定为 CC0。                     |
| 截图、程序建模与音频        | 仓库内游戏截图及代码生成的内容                                                                                                             | 检查截图、文件元数据和可见标识。保留画面中所含第三方组件的适用许可。                         |

本项目采用 [MIT](https://opensource.org/license/mit) 的范围不延伸到字体等独立第三方作品。编译、测试和静态检查工具单独安装。若改为将工具或新库打进发行物，需要另外核对许可。扫描无法判断上传者是否拥有授权，也不确认游戏名称、商标或肖像权。

核对新增素材的原始来源、作者、许可版本、修改方式和适用的保留名称条款。先人工复核，再更新[文件指纹](../../assets/inventory.json)。依赖或署名变更后，运行 `npm run notices`，逐行复核[第三方声明](../../THIRD_PARTY.txt)。此命令不会替换经审核的素材指纹。玩家可在「设置」下展开「素材来源与许可」，离线时也可查阅。检查依赖中复制或改编的代码。先与对应版本的上游原文核对 `licenses/` 中的许可，再复核测试用的 SHA-256 指纹和实际发布文件。

两份[素材来源](../../assets/CREDITS.zh-CN.md)文档中，语言切换链接与 `---` 之间的共同署名须完全一致。各语言的说明写在分隔线下方。清单保留许可原文，共同署名只收录一次。两个 ZIP 包都分别附带中英文说明文件。

### 内嵌代码与着色器

本次复核覆盖 Three.js r187 [渲染器](https://github.com/mrdoob/three.js/tree/r187/src/renderers/shaders)中的 109 个着色器片段和 18 个着色器库文件。即便显卡从未执行某段代码，只要它以字符串形式进入发行包，也需要复核。游戏的着色器材质和编译钩子位于 `apps/game/render` 和 `apps/game/gameplay/life.ts`。`lens.ts` 中的噪声使用了 Jorge Jimenez 介绍的交错梯度噪声公式。

- `Ray.js` 的射线与线段距离算法注明了来源 [Geometric Tools](https://github.com/pmjoniak/GeometricTools/blob/ae6e933f9ab3a5474d830700ea8d9445cc78ef4b/GTEngine/Include/Mathematics/GteDistRaySegment.h)。请保留 David Eberly 的署名和 [Boost 软件许可证 1.0](../../licenses/geometric-tools.txt)。
- 物理光照着色器改编了 [LTC 多边形光源算法](https://github.com/selfshadow/ltc_code/blob/31e5e96b54f98f33098f8503003119ba2231a1c6/webgl/shaders/ltc/ltc_quad.fs)。请保留 [LTC 声明](../../licenses/ltc.txt)中的论文引用、许可条件和免责声明。
- Three.js 根据 [Filament](https://github.com/google/filament/blob/4ba9a34739acd325f3fad13cbd5fde3ca8b33eac/shaders/src/surface_brdf.fs) 改编了 `D_Charlie` 和 `V_Neubelt`。请保留改编说明和 [Apache 2.0 许可条款](../../licenses/filament.txt)。对于 EON 漫反射模型，出于审慎考虑，也保留[参考实现](https://github.com/jamportz/EON-diffuse/blob/3745d9b895316b585451a4ba541a7f3015cdf6bd/main.glsl)的 [MIT 声明](../../licenses/eon.txt)。

游戏没有启用[抖动](https://github.com/mrdoob/three.js/pull/11076#issuecomment-290235904)、[透射](https://github.com/mrdoob/three.js/pull/21884)或色调映射，包括 [AgX](https://github.com/mrdoob/three.js/pull/27366#issuecomment-1858811094) 和 [PBR Neutral](https://github.com/KhronosGroup/ToneMapping/blob/180b1a7bddec33f73fe41712a2963cc3ad8e5547/.reuse/dep5)。抖动示例 MslGR8 的单独再分发条款尚未核实。[Vite 构建](../../vite.config.ts)排除了这些未使用的实现，已安装的依赖保持原样。启用这些功能或升级 Three.js 前，请重新核对来源和许可。

运行 `npm test -- tests/integration/distribution.test.ts` 和 `npm run verify:full`。检查离线页面、Worker 返回的页面和两个 ZIP 包的许可清单。将保留的着色器代码与实际渲染效果同已审查的构建进行对比。

## 检查源码和构建

在干净的主分支检出目录中执行以下命令。需要 Node.js 26、npm、zip 和 unzip，审计命令需要访问 npm 注册表。

```sh
npm run check:source
npm ci --ignore-scripts --no-audit
npm audit --audit-level=moderate
npm audit signatures
npm run verify
npm run release:pack
```

- Git 索引检查会拦截强制跟踪的本地配置、符号链接、未经审核的文件类型和压缩包。请将 `wrangler.json`、`wrangler.jsonc`、`wrangler.toml` 和本机专用设置保存在仓库外。历史检查还会标记后来删除的本地设置、测试报告和游戏构建产物。无 Git 元数据的源码包仍可验证锁文件、许可声明、素材和构建。不要打包整个工作目录。
- 每个 npm 压缩包的下载地址都必须指向官方注册表，并与锁文件中的包名和版本一致。核对 SHA-512 完整性记录并审核安装钩子。CI 禁用依赖安装脚本，审计也涵盖开发依赖。请单独对当前平台安装的包运行签名检查，分别核对来源证明和已知安全公告。
- npm 的版本覆盖规则只对当前锁定的 Miniflare 版本生效，让它复用局域网服务端已修复安全问题的 `ws` 包。升级 Miniflare 时移除该规则，用 `npm ls ws --all` 检查实际安装的版本，再运行完整依赖审计和 Worker 测试。
- CI 在安装前对索引导出目录运行固定版本的 Gitleaks，上传前递归检查发行 ZIP。扫描工具用固定 SHA-256 核对，命中时停止，不回显值。另行扫描当前 HEAD 可达的提交历史，包含中途加入后又删除的内容。其他远端引用、发行页和附件需要单独核对。依赖、工具和素材更新都应检查变更来源。
- 打包脚本将两个 ZIP 分别解压到独立的空目录，核对两种语言指南中的本地链接都能在各自的包内打开。局域网包执行 `node scripts/check-lan.mjs`，只监听本机回环地址。云端包执行 `node scripts/check-worker.mjs`，使用内存数据库，详见 [Worker 自检](WORKER.md)。按[完整发行流程](RELEASING.md)补跑浏览器与弱网用例。联网功能只在本地测试环境中验证。

替换图片时，核对来源和许可，更新素材清单，并单独检查 Git 历史中的文件。仅在许可中已核验的版权行允许公开邮箱。升级 ws 或其内嵌组件时如遇作者署名变化，先与上游许可逐行核对，再在 `tools/checks/check-deployment.ts` 更新该行的指纹，保留必要署名，避免放行整个邮箱域名。

## 独立源码基线

在完整克隆中运行 `npm run check:history`，核对根提交是否唯一并检查提交元数据和文件。固定根提交时，从独立核验的来源获取完整提交编号。用该编号运行 `git config --local sunsetbay.root "$TRUSTED_ROOT"`，或设置环境变量 `BAY_HISTORY_ROOT`。启用 GitHub Actions 前，将仓库变量 `BAY_HISTORY_ROOT` 设为相同编号。未独立固定根提交时，检查可以推断出共同的根，却无法识别整段历史已被另一段单根历史替换。CI 还会运行 Gitleaks。解压源码包后即可安装依赖、构建和测试，无需 Git 元数据。

在完整、最新的独立克隆中另跑 `npm run check:history -- --all-refs`。它会检查本地可见的分支、远端跟踪引用、标签说明和提交身份，直接读取历史中的文件对象，即使后续删除，或 Git 将文本显示为二进制差异也会检查。对比 `git ls-remote --refs origin` 和本地引用，另行检查本机未检出的拉取请求、讨论和其他网页内容。CI 默认检查当前提交及祖先，避免无关的开发分支干扰正常验证。 对每个附注标签，检查其内部名称与引用名是否一致，以及目标是否直接指向提交。嵌套标签无法通过此项检查，需单独复核。

改变可见性前要重新核对所有引用、PR 讨论、Actions 日志和产物，确认提交署名、公开许可与素材授权。检查[存档与联机隐私](PRIVACY.md)，设置实际可接收报告的渠道，并核对每个用户可见的链接。公开后用未登录状态验证文档、构建和下载入口。仓库可见性与 npm 的 `private` 防误发标志互相独立。

## 核对已合并的拉取请求

私有筹备期间采用[本地合并流程](DEVELOPMENT.md#不创建拉取请求的本地审查与合并)。公开后遵循[受保护分支流程](DEVELOPMENT.md#公开后的维护)。已有拉取请求继续单独审查。`refs/pull/*/merge` 消失无法证明旧试合并提交已清理。登录后按已知编号核验，用仍可正常读取的提交确认访问权限。不要在公开记录中写入相关编号或原始响应。

保留贡献者署名，邮箱使用 GitHub 提供的 `noreply` 地址。[邮箱隐私设置](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address)适用于整个账号的网页编辑和合并。[推送拦截](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/blocking-command-line-pushes-that-expose-your-personal-email-address)会检查最新提交的作者邮箱是否属于该账号的私密邮箱。两项设置都无法追溯修改已存在的 Git 对象。

合并前确认审核过的分支头和基线、必需的检查结果，以及实际作者和提交者。仓库规则允许时，优先快进到审核过的提交。如需本地合并，推送前先检查生成的提交，并测试对应的源码树。托管平台无法保证署名符合预期时，请勿使用该合并方式。始终遵守仓库规则。参见[本地保护](../../CONTRIBUTING.zh-CN.md#保护当前克隆)。

合并后和公开仓库前，重新完整克隆仓库，确认 GitHub CLI 默认指向待审查的仓库。在可信的工作副本中，用已登录的 GitHub CLI 和能传递管道失败状态的 Shell 执行以下只读核对。凭据留在 Docker 之外。不要记录或上传 JSON 数据。

```sh
git fetch origin --tags
npm run check:history -- --all-refs
gh api --paginate --slurp 'repos/{owner}/{repo}/pulls?state=closed&base=main&per_page=100' | npm run check:pulls
```

最后一条命令检查已关闭拉取请求的标题和说明，并确认每条合并记录指向的提交都能从刚拉取的主分支追溯到。即使所有 Git 引用都通过检查，[拉取请求](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request)仍可能保留被替换的合并提交。另行复核未关闭的拉取请求、评论、评审和时间线事件。引用缺失或异常时应调查原因，解决前保持仓库私有。如已公开，暂停受影响的合并与发行。如涉及敏感信息，请按 [GitHub 清理指南](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)处理，只提供标识符和数据类型。处理后重新验证拉取请求、时间线和旧提交接口。

## 公开时核对仓库设置

- [更改可见性](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility)可能会公开此前的 Actions 日志。请在 GitHub 上核对工作流运行列表，包括重跑记录和可下载文件。一并检查仓库简介、网站字段、发行版和发行草稿。
- 按当前套餐和仓库可见性确认[规则集可用范围](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)。接受改动前，禁止强推或删除 `main`，要求通过拉取请求合并，只允许维护者创建发行标签，禁止修改和删除标签。获准试运行后，将可信工作流的 `verify` 设为必需检查。更改可见性后，检查规则是否真正生效。无法落实保护时暂停合并。
- 另获授权并确认不会产生额外费用后，启用[依赖图和 Dependabot 告警](https://docs.github.com/en/code-security/getting-started/github-security-features)。除非另获批准，安全更新和常规版本更新均不自动创建拉取请求。启用额外扫描或 CI 前请核对费用。
- 公开后经授权启用[私密漏洞报告](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)，确认 **Security** 页面出现报告入口，并持续更新[安全策略](../../SECURITY.zh-CN.md)。

## 验证源码包

完整克隆并核对所有远端分支与标签后，可用已核验的 [Gitleaks CLI](https://github.com/gitleaks/gitleaks) 在本机补查历史。先确认 HEAD 指向待审查的提交，工作区干净，且已按上文的命令构建该提交的发行包。下面的命令将源码 ZIP 写入临时目录，并扫描已构建的发行包，不会推送或发布。

```sh
set -eu
test -z "$(git status --porcelain)"
test "$(git rev-parse --is-shallow-repository)" = false
git for-each-ref --format='%(refname)' refs/remotes refs/tags
npm run check:history -- --all-refs
gitleaks git . --log-opts=--all --redact=100 --ignore-gitleaks-allow
out=$(mktemp -d)
git archive --format=zip --prefix=source/ --output="$out/source.zip" HEAD
gitleaks dir "$out" --max-archive-depth 3 --redact=100 --ignore-gitleaks-allow
gitleaks dir artifacts/release --max-archive-depth 3 --redact=100 --ignore-gitleaks-allow
```

Git 差异扫描可能遗漏压缩包中的文件。另行扫描 ZIP、发行附件与日志，检查作者邮箱、提交说明、链接、截图和部署标识。将源码解压到空目录，对照已审查的提交核对路径和文件内容，再在该目录中安装依赖，重新构建并测试。
