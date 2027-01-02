# BiliClient

一款基于 Android WebView 壳 + 纯自绘前端的第三方哔哩哔哩客户端。所有页面 UI 均为本地自绘（视频播放与弹幕除外），仅通过 B 站官方 API 拉取数据与媒体资源，不加载官方 B 站网页。

> ⚠️ 本项目为个人学习/自用项目，与哔哩哔哩官方无关，不提供破解大会员、付费内容、DRM 或验证码等逆向功能。请控制请求频率，避免触发账号风控。

## 下载安装

下载最新 `BiliClient-x.y.z-release.apk`（优先 GitHub Releases，蓝奏云为备用镜像）：

- **GitHub Releases**：[https://github.com/SnowFallingHere/BiliClient/releases/latest](https://github.com/SnowFallingHere/BiliClient/releases/latest)
- **蓝奏云**：[https://wwauf.lanzouw.com/b0o0surbg](https://wwauf.lanzouw.com/b0o0surbg)（访问密码：`7aev`）

安装时需允许「未知来源应用」；部分系统如弹出 Play Protect 或纯净模式提示，选择继续安装即可。App 内更新优先走蓝奏云（国内直连），失败时自动回退 GitHub Releases。

当前版本：**v1.0.7**（正式签名，Release 构建，安装包不内置任何插件）

## 截图

| 首页 | 视频 | 评论 |
|---|---|---|
| ![首页](docs/media/shots/home.png) | ![视频](docs/media/shots/video-page.png) | ![评论](docs/media/shots/comments.png) |

| 直播 | 搜索 | 个人 |
|---|---|---|
| ![直播](docs/media/shots/live.png) | ![搜索](docs/media/shots/search.png) | ![个人](docs/media/shots/profile.png) |

## 功能特性

- **本地自绘 UI**：首页推荐、直播、搜索、个人主页、视频详情、评论区等全部由本地 HTML/CSS/JS 绘制；卡片封面左上角显示 UP 主头像与名称，头像可点击进入个人主页
- **扫码登录**：原生层调起二维码，登录态 Cookie 通过 Android Keystore 加密存储，注入 WebView 后页面内请求自动携带
- **设备指纹自举**：启动时通过 `finger/spi` 获取 buvid 系列 Cookie，完成 `GenWebTicket` 与 `ExClimbWuzhi` 激活，使投币等写操作正常执行（详见 [BiliClient-API.md](BiliClient-API.md)）
- **视频播放**：本地 `127.0.0.1` 媒体代理（`Cache-Control: no-store`，不落盘），内存 LRU 预取与 moov 元数据完整预取加速起播；支持倍速、循环、全屏、后台播放
- **评论区**：时间顺序 / 关联顺序（本地热门排序公式）两种模式；长按评论正文直接复制原文；评论文本支持内存预存，打开视频后立即本地排序；打开评论详情时视频与弹幕栏置顶常驻；从评论进入他人主页会暂停视频
- **合集与分 P**：视频页「合集」栏目合并展示 UP 主合集与分 P 选集；不属于任何合集/分 P 时自动隐藏
- **互动操作**：点赞、投币、收藏均带乐观更新与失败回滚，投币遵循官方 gaia 参数规范
- **弹幕**：开关、透明度、区域、屏蔽词、字号自定义（10~35px），弹幕层按播放器区域裁剪
- **AI 配音（原声翻译）**：识别视频支持的 AI 原声翻译语言（如 English / 日本語），在视频设置中切换，通过 DASH 音频流与原视频画面同步播放
- **开屏与主题**：自定义开屏图/位置/缩放/遮罩，原生首帧直出并带 LOGO 归位顶栏动画；亮暗主题全量变量化、页面独立背景（静态图/GIF，烘焙缓存）、视频氛围光
- **全局材质系统**：Glass / Acrylic / Mica 三种材质，各自独立参数（羽化、磨砂、调光、描边、局部扭曲），支持 off / light / full 性能档位
- **性能优化**：统一 fx 特效调度、伪玻璃体系（取消组件级实时 backdrop-filter）、IntersectionObserver 管理离屏动画、接口统一 `cache: 'no-store'`

## 技术栈

| 层 | 技术 |
|---|---|
| 原生壳 | Java + Android Gradle，WebView 加载本地自绘页面与资源 |
| 前端 | 原生 HTML/CSS/JavaScript（无框架），WBI 签名、媒体代理、弹幕与评论渲染 |
| 媒体 | 本地 HTTP 代理（`MediaProxyServer`）+ hls.js |
| 存储 | Android Keystore (AES-256-GCM) 加密 Cookie、SharedPreferences、内存缓存 |

## 项目结构

```
android-shell/
├── app/src/main/java/com/example/biliclient/   # 原生层
│   ├── MainActivity.java                       # WebView 壳与桥接
│   ├── BiliAuth.java                          # 扫码登录 / Cookie 同步
│   ├── CookieVault.java                       # Keystore 加密存储
│   ├── MediaProxyServer.java                  # 本地媒体代理
│   ├── PlaybackService.java                   # 后台播放前台服务
│   └── SplashOverlayView.java                 # 原生首帧开屏层
└── app/src/main/assets/ui/                    # 自绘前端
    ├── index.html
    ├── scripts/                                # core / ui / video / live 模块
    └── styles/                                 # base/layout/video/comments/effects ...
bili-api/                                      # Node.js 接口调试工具（参考用）
BiliClient-API.md                              # API 与设备指纹/投币/评论规范文档
```

## 自行构建

前置：JDK 17、Android SDK（platform 34+ / build-tools 34），在 `android-shell/local.properties` 配置本机 SDK 路径（不入库）。

```bash
cd android-shell
# Debug 构建
./gradlew assembleDebug
# Release 构建
./gradlew assembleRelease
```

Release 签名：在 `android-shell/app/` 下创建不入库的 `keystore.properties`：

```properties
storeFile=your-release.jks
storePassword=******
keyAlias=your_alias
keyPassword=******
```

未提供签名文件时仍可构建 Debug 版，Release 构建不会自动签名。签名密钥与 `keystore.properties` 不随仓库分发。

### 版本号与发布规则

- **每次推送 / 发布必须自动将版本号加 0.01**：版本号末位递增一位，即 `1.0.0 → 1.0.1 → 1.0.2`，同时 `versionCode` 自动 +1。
- 发布使用 `node scripts/lanzou-release.mjs`：脚本会自动将 `android-shell/app/build.gradle` 的版本号 +0.01、构建 Release APK，并上传到蓝奏云固定分享文件夹，更新 `local-secrets/lanzou-latest.json`（登录会话与凭据只保存在本地 `local-secrets/`，不提交到仓库）。
- 同时创建 GitHub Release 并上传同名 APK 附件（`gh release create vX.Y.Z BiliClient-X.Y.Z-release.apk`）；App 内更新两个源都会检查并取较高版本，同版本优先蓝奏云（国内直连），下载或解析失败时自动切换到另一源重试（蓝奏云 ⇄ GitHub 双向回退）。

## 外置插件（可选）

安装包**不内置任何插件**，但保留插件加载框架，支持从应用插件目录动态加载 `.js` 插件（首次启动 App 会自动创建目录）：

```bash
# 先启动一次 App 让应用创建 plugins 目录，然后推送插件文件
adb push bili_collection_manager.js /sdcard/Android/data/com.example.biliclient/files/plugins/
```

推入后打开「设置 → 插件」点「刷新插件」即可看到并启用；也可重启 App 自动发现。插件文件只保存在手机本地，不会进入 APK 或本仓库。

## 说明与声明

- 本项目为个人学习/自用项目，不破解大会员、付费内容、DRM 或验证码体系，仅使用官方公开接口与扫码登录。
- 安装包**不内置任何插件**，仅保留插件加载框架（见上方「外置插件」）。
- 登录 Cookie 仅保存在本机，不随仓库分发；请控制接口请求频率，避免触发风控。
- 接口可能随 B 站调整而变化，相关记录见 [BiliClient-API.md](BiliClient-API.md)。

## 致谢

- [BewlyBewly](https://github.com/BewlyBewly/BewlyBewly)（MIT）— 设计风格与前端结构参考

## 免责声明

项目中所有商标、接口数据与媒体资源版权归上海宽娱数码科技有限公司（哔哩哔哩）所有。本项目仅供学习交流使用，使用过程中产生的一切账号风险由使用者自行承担。
