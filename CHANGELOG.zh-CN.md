# 落日湾版本记录

[English](CHANGELOG.md) · **简体中文**

## 尚未发布

- 今后的发行版将在发布时锁定标签和四个下载文件。请参阅[如何核验发行签名证明和下载文件](docs/zh-CN/RELEASING.md#核验不可变发行版)。`v1.0.0` 的原始下载文件保持不变。

## 1.0.0 · 2027-01-01

这是《落日湾》的首个开源正式版。[前往发行页](https://github.com/AmoyDreamer/sunset-bay/releases/tag/v1.0.0)，按游玩方式选择文件。

### 游玩亮点

- **探索城市**　驾车或步行穿过 288 个街区，进入 9 处室内场所，体验六章主线。在[《留灯》](docs/zh-CN/PLAY.md#留灯)中选择回应方式，再回到酒店了解后续。
- **组队游玩**　每个[房间](docs/zh-CN/ONLINE.md)最多可容纳 6 人，支持合作任务、接力和竞速。每名玩家均可选择英文或简体中文。
- **离线游玩与自建服务**　打开 `SunsetBay.html` 即可离线单人游玩。[搭建服务器](docs/zh-CN/DEPLOYMENT.md)后可通过局域网或公网联机。进度保存在浏览器中。

### 下载与运行

- **离线单人**　用支持 WebGL 2 的浏览器打开 `SunsetBay.html`，无需安装或启动服务器。
- **局域网联机**　将 `sunset-bay-1.0.0.zip` 解压到空目录。房主使用 Node.js 22 或更高版本运行 `node scripts/check-lan.mjs`。自检通过后，在可信局域网内运行 `node RoomServer.mjs --lan`，其他玩家用浏览器打开终端显示的地址。
- **自建联机服务**　将 `sunset-bay-worker-1.0.0.zip` 解压到另一个空目录。使用 Node.js 24 运行 `node scripts/check-worker.mjs`，按[服务端指南](docs/zh-CN/WORKER.md)确认自检完成。自检使用内存数据库，不会部署服务。

### 校验下载文件

运行前，先用同一发行页的 `SHA256SUMS` 核对所选文件的 SHA-256 摘要。若下载了全部三个文件，请将它们与校验清单放在同一目录下，在 macOS 上执行 `shasum -a 256 -c SHA256SUMS`，在 Linux 上执行 `sha256sum --check SHA256SUMS`。如有不匹配，请停止运行并重新下载。GitHub 自动生成的源码压缩包不在校验清单内。

### 开发与再分发

- 原创代码采用 [MIT 许可](LICENSE)。两个压缩包均附[第三方许可声明](THIRD_PARTY.txt)和独立的中英文素材说明。
- 从源码构建需要 Node.js 26 和 npm。请按[开发指南](docs/zh-CN/DEVELOPMENT.md)安装锁定依赖并运行测试。
