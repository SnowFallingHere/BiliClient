# BiliClient

一款基于 Android WebView 壳 + 纯自绘前端的第三方哔哩哔哩客户端。所有页面 UI 均为本地自绘（视频播放与弹幕除外），仅通过 B 站官方 API 拉取数据与媒体资源，不加载官方 B 站网页。

> ⚠️ 本项目为个人学习/自用项目，与哔哩哔哩官方无关，亦不提供任何破解、去广告之外的逆向功能。请勿高频请求接口，避免触发风控。

## 下载安装

从 [Releases](https://github.com/SnowFallingHere/BiliClient/releases) 页面下载 `BiliClient-1.0.0-release.apk`，安装时需允许「未知来源应用」。

当前版本：**v1.0.0**（正式签名，Release 构建）

## 功能特性

- **本地自绘 UI**：首页推荐、直播、搜索、个人主页、视频详情、评论区等全部由本地 HTML/CSS/JS 绘制，仅播放器与弹幕使用官方资源
- **扫码登录**：原生层调起二维码，登录态 Cookie 通过 Android Keystore 加密存储，注入 WebView 后页面内 `fetch` 自动携带
- **设备指纹自举**：启动时通过 `finger/spi` 获取 buvid 系列 Cookie，完成 `GenWebTicket` 与 `ExClimbWuzhi` 激活，使投币等写操作可正常执行（详见 [BiliClient-API.md](BiliClient-API.md)）
- **视频播放**：DASH 流 + 本地 127.0.0.1 媒体代理，内存 LRU 预取（单视频 8MB / 全局 64MB），无磁盘持久缓存，moov 元数据完整预取以加速起播
- **评论体系**：时间序 / 关联树序两种排序模式可切换，长串互答自动扁平化，长按评论直接复制原文
- **互动操作**：点赞、投币、收藏均带乐观更新与失败回滚，投币走官方 gaia 参数规范
- **全局材质系统**：Glass / Acrylic / Mica 三种材质，各自独立参数（羽化、磨砂、调光、描边、局部扭曲），支持 off / light / full 性能档位
- **主题与氛围**：亮暗主题全量变量化、页面背景可逐页自定义（静态图/GIF/位置/缩放/透明度/模糊）、视频氛围光（降采样 Canvas + 限帧）
- **性能优化**：统一 fx 特效调度、伪玻璃体系（取消组件级实时 backdrop-filter）、IntersectionObserver 管理离屏动画、API 请求统一 `cache: 'no-store'`

## 技术栈

| 层 | 技术 |
|---|---|
| 原生壳 | Java + Android Gradle，WebView 以 `https://www.bilibili.com/` 为 base URL 加载本地页面 |
| 前端 | 原生 HTML/CSS/JavaScript（无框架），WBI 签名、DASH 播放、WebSocket 直播弹幕 |
| 媒体 | 本地 HTTP 代理（`MediaProxyServer`）+ hls.js |
| 存储 | Android Keystore (AES-256-GCM) 加密 Cookie、SharedPreferences、内存缓存 |

## 项目结构

```
android-shell/
├── app/src/main/java/com/example/biliclient/   # 原生层
│   ├── MainActivity.java                       # WebView 壳
│   ├── BiliAuth.java                          # 扫码登录 / Cookie 同步
│   ├── CookieVault.java                       # Keystore 加密存储
│   ├── MediaProxyServer.java                  # 本地媒体代理
│   └── PlaybackService.java                    # 后台播放
└── app/src/main/assets/ui/                    # 自绘前端
    ├── index.html
    ├── scripts/                                # core / ui / video / live 模块
    └── styles/                                 # base/layout/video/comments/effects ...
bili-api/                                      # Node.js 接口调试工具（参考用）
BiliClient-API.md                              # API 与设备指纹规范文档
```

## 自行构建

前置：Android SDK（API 33+）、JDK 17。

```bash
cd android-shell
./gradlew assembleRelease
# 产物：app/build/outputs/apk/release/
```

说明：`app/keystore.properties` 与签名密钥不随仓库分发；自行构建时可在 `app/build.gradle` 中替换为自己的密钥配置。

## 致谢

- [BewlyBewly](https://github.com/hakibate/bewlybewly)（MIT）— 设计风格与前端结构参考

## 免责声明

项目中所有商标、接口数据与媒体资源版权归上海宽娱数码科技有限公司（哔哩哔哩）所有。本项目仅供学习交流使用，使用过程中产生的一切账号风险由使用者自行承担。
