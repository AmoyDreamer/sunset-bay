# 落日湾独立部署

[English](../en/DEPLOYMENT.md) · **简体中文**

同一份游戏可以离线游玩、在局域网开房，也可以部署到自己的 HTTPS 站点。公网联机使用当前页面的来源，由协议、主机和端口共同决定。构建时无需填写域名、数据库标识或生产凭据。

## 先在本机运行

从源码构建需要 Node.js 26 和 npm。在仓库根目录运行以下命令。

```sh
npm run check:source
npm ci --ignore-scripts
npm run build
```

- **离线单人**　用支持 WebGL 2 的浏览器直接打开 `SunsetBay.html`。无需启动服务器。
- **本机房间**　运行 `npm start`，用两个窗口打开 <http://127.0.0.1:8787/>，按 **L** 选「联机服务器」。一方建房，另一方用六位邀请码加入。网页和 `/ws` 由同一个进程提供。
- **可信局域网**　如果本机游戏服务正在运行，先按 **Ctrl+C** 停止，再执行 `npm run lan`。所有玩家打开终端显示的同一个局域网地址。不要将未加密的 HTTP 和 WebSocket 服务暴露到公网。

已有局域网发行包时，解压后直接按[联机指南](ONLINE.md)启动，无需安装 npm 依赖。当前源码打包的局域网版自带 `scripts/check-lan.mjs`。可在解压目录执行 `node scripts/check-lan.mjs`，用回环端口验证网页、两名玩家入房和合作剧情同步。自检结束会关闭服务。

## 本地验证公网模式

以下步骤使用打包后的 Worker 和内存中的 SQLite 数据库，在本机验证网页、房间和数据迁移。首次运行浏览器测试前需安装匹配的 Chromium 版本。安装依赖和浏览器可能需要下载文件，测试本身无需云端账号或生产数据库。

```sh
npm run verify
npx playwright install --only-shell chromium
npm run test:room -- --worker
```

`npm run cloud` 会重新构建游戏页面并生成 `dist/server/index.js`。构建脚本将带有 `bay-live` 标记的页面副本嵌入 [Worker](../../apps/worker/worker.ts)，不上传任何文件。只把根目录的 `SunsetBay.html` 放到静态托管服务无法提供公网房间。

## 接入自己的站点

从当前主分支打包的 Worker ZIP 随附[部署说明和自检](WORKER.md)。在空目录解压，执行 `node scripts/check-worker.mjs` 即可在没有原仓库、依赖目录和云账号时验证联机。确认退出码为 `0`，并看到以 `✓ Packaged Worker` 开头的成功提示，再继续部署。

使用支持 ES 模块 Worker 与 D1 数据库绑定的环境。已有 Worker 发行包时，可从包内取得入口和迁移文件。先核对服务额度、请求限制和数据备份，在独立测试环境操作。

1. 准备此环境专用的 D1 数据库。新库依次执行 [0000_players.sql](../../drizzle/0000_players.sql)、[0001_city.sql](../../drizzle/0001_city.sql)、[0002_presence.sql](../../drizzle/0002_presence.sql)。已有库先备份，再核对迁移记录，只补未执行的脚本。可用 `PRAGMA table_info(bay_players)` 确认存在 `city`、`crew`、`direct`、`signals`、`main_thread`。
2. 在托管平台将数据库绑定为 `DB`，让 Worker 通过 `env.DB` 访问。测试与生产使用不同的数据库。账号、实例标识、域名路由和部署凭据由运营者在仓库外管理。
3. 将 `dist/server/index.js` 设为 ES 模块入口。把 `GET` 和 `HEAD` 请求的 `/`、`/index.html`、`/version.json`、`/favicon.ico`、`/robots.txt`、`/sitemap.xml` 以及 `POST /api/room` 交给同一个 Worker。反向代理需保留请求方法、JSON 请求体、`Content-Type` 和 `X-Bay`。 请直接响应 `/api/room` 请求。游戏会拒绝该接口的重定向，发送房间请求时也不携带 Cookie。操作席位时使用房间凭据。
4. 打开站点，按 **L** 选「公网房间」。也可在站点根路径后加 `#online` 打开大厅。邀请链接使用 `location.origin` 和房间码，普通同步与后台保活请求都发往当前站点的 `/api/room`。切换域名无需重新打包。独立数据库之间不共享房间，浏览器也按来源分别保存个人进度。

## 验证部署结果

将内嵌页面和服务一起部署。对游戏页面、版本清单、爬虫文件、房间响应和错误响应，遵守 `Cache-Control: no-store` 与 `CDN-Cache-Control: no-store`。移除冲突的代理规则，必要时清除已有缓存。只有 `/favicon.ico` 使用 `public, max-age=86400`。站点地图只列出根页面，并从请求推导站点来源。两个页面入口和清单都需保留 `X-Bay-Version` 和 `X-Bay-SHA256`。摘要对应添加托管标记前的单文件 HTML。查询参数无法指定 Worker 版本。

Worker 在 `/version.json` 返回 `version` 和 `sha256`。对照 `package.json` 检查版本号，对照已核验的独立文件检查摘要。

经授权完成部署后，切换到对应源码，将已核验的 `SunsetBay.html` 放在根目录。在本机命令行通过私有变量 `BAY_ORIGIN` 提供 HTTPS 来源，排除凭据、路径、查询参数和片段。先核对流量和请求额度。以下命令最多发起 72 次只读请求，不访问房间，也不跟随重定向。

```sh
printf '%s\n' "$BAY_ORIGIN" | npm run check:rollout
```

验收工具读取清单，核对 `/`、`/index.html` 和 `/?v=…` 的完整游戏内容，并检查图标与爬虫文件。它还会像客户端提示更新前那样，检查 `/` 和 `/index.html` 的 `HEAD` 响应头。每个请求超时为 20 秒。连续 3 轮通过才算成功，每轮间隔 30 秒，最多 8 轮。任何不匹配都会重新计数。默认要求 HTML 完全一致。如果平台在 `</body>` 前插入已审查的脚本，可用相同输入执行 `npm run check:rollout -- --allow-host-scripts`。该选项允许在此处额外插入最多 8192 字节，不验证这些脚本的内容。

退出码非零表示部署尚未通过验收。请先检查部署的代码、运行时变量、响应头和代理规则。验收通过只代表取样线路的结果。有条件时请换用其他网络复核，并实测房间。玩家可以先玩完这一局，退出房间后再刷新，或等下次打开站点。

回退时请恢复上一个已验证的 Worker 及其站点配置，使用对应版本的源码和流程复核。

## 上线前核对

- 反向代理需保留浏览器发送的 `Origin` 请求头和外部协议、主机及端口。房间接口要求请求体类型为 `application/json`，游戏页面发出的请求必须同源。非浏览器客户端可以不带来源头，运营者还需单独配置访问控制、容量和用量上限。默认中继无需第三方直连服务。玩家自行启用好友直连后才会使用外部 STUN。

- 用两个浏览器环境分别选择中文和英文。房主复制邀请链接，核对协议、主机和端口与当前页面一致。队友加入、准备，共同进入合作剧情后依次离开。不要把邀请链接、会话凭据或真实站点地址贴到仓库和 CI 日志中。
- 看不到「公网房间」时，检查首页是否由 Worker 返回，页面中应有 `meta[name="bay-live"]`。建房失败时先核对请求路径、`DB` 绑定和迁移记录。排查时只记录状态码与必要的步骤。
- `npm run verify` 包含部署地址检查。`npm run release:pack` 另查当前发行包，需安装 `zip` 和 `unzip`。可用 `npm run check:deployment -- --release` 复查。标签、附件和工作流日志另行审查，详见[发布与回退](RELEASING.md)。
