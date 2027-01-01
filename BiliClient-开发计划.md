# B站第三方客户端 App 开发计划

## 1. 目标与边界

### 1.1 目标
做一个自用的 B 站第三方 Android 客户端，功能包括：
- 首页推荐、搜索、视频播放
- 登录（扫码）、投币、点赞、收藏
- 历史/稍后再看/收藏夹等个人内容
- UI 借鉴 BewlyCat 的现代化风格

### 1.2 边界（明确不做）
- 不做任何"破解"：不绕过大会员、付费内容、DRM、版权限制
- 不破解登录验证码体系：只走官方公开的扫码登录
- 不绕开开源许可证：借鉴的外部代码保留原作者署名与许可证声明
- 不做高频刷接口，控制请求频率，避免账号风控

### 1.3 参考项目
- **BewlyCat**（https://github.com/keleus/BewlyCat）：B 站浏览器扩展，Vue 3 + Vite + TS + UnoCSS
  - 可借鉴：`src/api` 的接口封装、WBI 签名实现、UI 组件结构与样式
  - 不可直接照搬：扩展依赖的 `chrome.*` API，需要替换为 Capacitor/Web 等价实现
  - 注意：遵守其开源许可证，自用可改，公开分发需保留署名
  - **许可证提醒（已核对 LICENSE）**：BewlyCat 现为自定义协议（MIT + 附加限制），明确禁止将本项目或衍生代码封装/集成到移动 App、独立客户端。因此不能把它的源码搬进本工程，只能借鉴设计风格与交互思路；需要复用的参考代码请改用 MIT 协议的 **BewlyBewly**（https://github.com/BewlyBewly/BewlyBewly）并保留 MIT 署名

---

## 2. 技术选型

### 方案 A（主推）：Capacitor + Vue 3 + Vite + TypeScript
- 前端用 Vue 3 + UnoCSS，参考 BewlyCat 的视觉风格与布局思路；代码需自写或取自 MIT 协议的 BewlyBewly（BewlyCat 的 LICENSE 禁止用于移动 App，不能直接复制其代码）
- 打包成 Android APK（Capacitor 生成原生壳）
- 开发时浏览器 HMR 看 UI，模拟器/真机通过 `adb reverse` 直连开发服务器
- 播放：先 WebView 嵌入 B 站移动页播放器；后续可换原生 ExoPlayer

### 方案 B（备选）：原生 Kotlin + Jetpack Compose
- 完全原生，性能好，但要自己重写全部 UI 与网络层，开发量大

### 方案 C（最轻量）：WebView 套壳 + 注入 JS
- 直接加载 B 站移动页，注入 JS 做增强（类似现有油猴脚本）
- 最快出第一版，适合先验证流程

**结论：先方案 C 出最小可跑版本跑通模拟器/真机安装链路，再迁移到方案 A。**

---

## 3. 环境准备

| 项目 | 要求 |
|---|---|
| OS | Windows（当前环境） |
| Node.js | LTS 版本（已有） |
| JDK | JDK 17（Android Studio 自带） |
| Android Studio | 最新稳定版（含 SDK + 模拟器） |
| Android SDK | API 34+ |
| adb | 随 SDK platform-tools 安装 |
| 模拟器 | AVD 选带 Google API 的 x86_64 镜像 |

校验命令：
```
adb devices                  # 确认设备/模拟器在线
adb install app-debug.apk    # 确认能装包
node -v && npm -v            # 前端环境
```

---

## 4. 阶段计划

### 阶段 0：环境与模拟器
- [x] 安装 Android SDK（cmdline-tools 命令行安装，未装 Android Studio），下载 SDK Platform 34+、Platform-Tools
- [x] 创建 AVD 模拟器（x86_64, Google API 镜像）
- [x] 启动模拟器，`adb devices` 能看到 `emulator-5554`
- [x] 验证 `adb install` 一个空壳 APK 成功
- **验收**：模拟器可正常安装、启动、看 logcat

### 阶段 1：工程初始化（方案 C 套壳）
- [x] 新建 Android 工程（包名例：`com.example.biliclient`，不要用 B 站官方包名）
- [x] MainActivity 放 WebView，加载 `https://m.bilibili.com`
- [x] 配置 WebView：JS 开启、UA、DOMStorage、CookieManager
- [x] `adb install` 到模拟器，能打开并播放一个视频
- **验收**：模拟器里 WebView 打开 B 站并播放成功

### 阶段 2：接口逆向（公开 API 整理）
- [ ] 抓包工具：电脑端 DevTools / Fiddler / mitmproxy，抓 Web 端请求
- [x] 梳理接口清单（见 `bili-api/src/api.mjs` 的 `ENDPOINTS`，可用 `node src/cli.mjs list` 查看）：
  - 登录：`/x/passport-login/web/qrcode/generate`、`/x/passport-login/web/qrcode/poll`
  - 视频信息：`/x/web-interface/view`
  - 播放地址：`/x/player/wbi/playurl`（`fnval=4048` 取 DASH）
  - 投币：`/x/web-interface/coin/add`
  - 点赞：`/x/web-interface/archive/like`
  - 收藏：`/x/v3/fav/resource/deal`
  - 推荐/搜索/热门等
- [x] 实现 **WBI 签名**：`w_rid + wts`（算法公开，BewlyCat 有现成实现）
- [x] 处理必要 cookie：`SESSDATA`、`buvid3`、`bili_jct`（csrf）；`bili_ticket` 暂未接入（当前接口未强制要求）
- [x] 参考 BewlyCat 的 api 模块（已对照 `src/background/wbiSign.ts` 的 WBI 实现）
- **验收**：脚本/Postman 能带 cookie 调通视频信息、playurl、投币（测试账号）
  - 当前进度：`node src/cli.mjs verify` 匿名 8/8 通过（视频信息、playurl、推荐、搜索、热门、排行榜等）；投币/点赞/收藏在未登录时均正确返回 `-101`，待填入测试账号 Cookie 后执行 `coin` 实测

### 阶段 3：登录
- [x] 实现扫码登录（二维码生成 + 轮询）
- [x] Cookie 持久化存储（本地加密或 Android Keystore）
- [x] 登录态失效处理（-101）
- **验收**：App 内扫码登录成功，能获取个人空间信息
  - 已验收：模拟器扫码登录成功（LetMeSleepInHour / UID 327239767），加密 Cookie 落盘，重启 App 保持登录，账号面板显示用户名/UID/硬币（2053），WebView 内已同步登录态

### 阶段 4：UI 开发（方案 A 迁移）
> UI 边界（已确认）：**视频播放、评论使用官方页面/官方能力**（不做改写，保持官方播放器原样）；**首页、搜索、我的、稍后再看、历史等页面自写 UI**，直接用 API 数据渲染，避开官方页面的广告与 App 引导。
- [ ] 初始化 Capacitor + Vue 3 + Vite + TS 工程
- [ ] 引入 UnoCSS，参考 BewlyCat 风格（代码自写或取自 MIT 的 BewlyBewly）做主题
- [ ] 自写页面：首页、搜索、我的、稍后再看、历史（Vue + API 数据）；播放页与评论走官方页面（WebView 嵌入官方视频页）
- [ ] 开发模式可视化调试：浏览器 HMR + `adb reverse tcp:5173 tcp:5173`
- [ ] Capacitor 打包 Android，模拟器验证
- **验收**：模拟器里 UI 可用，主要页面跑通

### 阶段 5：播放
- [ ] 解析 DASH（playurl），获取音视频流
- [ ] 方案一：WebView 内嵌 B 站移动页播放器（最快）
- [ ] 方案二：ExoPlayer 原生播放 DASH（体验好，开发量大）
- [ ] 处理 Referer/UA 校验、清晰度切换
- **验收**：视频能从 0:00 正常起播、可切换清晰度

### 阶段 6：互动功能
- [ ] 投币（长按/按钮 + 数量选择 1/2）
- [ ] 点赞、收藏
- [ ] 请求限速与重试，处理风控码（-352 等）
- **验收**：测试账号投币/点赞成功，日志无风控报错

### 阶段 6.5：用户脚本插件系统（已有 JS 迁移）
- [ ] 实现 `@match` 通配符匹配与 `@run-at` 三种注入时机（document-start / document-end / document-idle）
- [ ] 实现 GM API 兼容层（见第 6 节）
- [ ] 先把 `1.js` 作为内置插件跑进 WebView（验证 GM_getValue / unsafeWindow 沙箱）
- [ ] 依次接入 `2.js` ~ `5.js`，提供插件列表/开关 UI
- **验收**：WebView 打开 B 站视频页，1.js 侧边按钮正常、强制归零生效（0:00 起播）

### 阶段 7：真机安装
- [ ] 生成自己的签名 keystore（release 签名）
- [ ] 出 release APK
- [ ] 真机 USB 调试 `adb install -r app-release.apk`
- [ ] 或无线调试 `adb pair`（Android 11+）
- [ ] 手机端设置：允许未知来源安装 / 关闭纯净模式 / Play Protect 选"仍要安装"
- **验收**：真机安装成功并可正常使用

---

## 5. 关键技术与注意点

### 5.1 WBI 签名
- 参数：`w_rid`、`wts`
- 逻辑：对 query 按 key 排序拼接 + `mixinKey`（由 `img_key + sub_key` 截取）→ md5 → 得到 `w_rid`
- mixinKey 的 img_key / sub_key 从 `/x/web-interface/nav` 获取，注意缓存有效期

### 5.2 风控
- 同一 IP/账号短时间高频请求会返回 `-352`
- 对策：接口限速、失败退避、复用 cookie/buvid、不要并发猛刷
- 不要伪造设备指纹批量注册/模拟器集中跑（会被识别）

### 5.3 Android 安装检查（不是"许可证"）
- APK 必须签名：开发用 debug 自动签名，正式用自己 keystore
- 浏览器/文件管理器下载安装：需允许"安装未知应用"
- `adb install` 不弹未知来源确认，直接装
- Play Protect 对自签 APK 会提示"未通过验证"→ 点"仍要安装"
- 国产 ROM 的"纯净模式"需手动关闭
- 包名不要用官方 `tv.danmaku.bili`，避免冲突/校验

### 5.4 许可证
- 参考/复用代码的项目（BewlyBewly，MIT）保留其 LICENSE 与署名
- BewlyCat 的 LICENSE 禁止将代码用于移动 App/独立客户端，仅可作为设计风格参考，不复制其源码
- 自用不涉及分发；若公开分发需完整遵循对应开源协议

---

## 6. 用户脚本插件系统（GM 兼容层）

### 6.1 目标
把现有 B 站用户脚本作为「内置插件」加载进 App 的 WebView，保持脚本原样可跑；同时提供插件管理界面（开关/排序/导入自定义脚本）。

### 6.2 现有脚本清单

| 文件 | 名称 | @run-at | @match | 依赖的 GM API |
|---|---|---|---|---|
| 1.js | B站合集列表管理器 | document-start | `*://www.bilibili.com/*` | GM_getValue / GM_setValue / GM_deleteValue / GM_registerMenuCommand / GM_notification |
| 2.js | B站个人面板美化 | document-end | `*://*.bilibili.com/*` | GM_addStyle / GM_registerMenuCommand / GM_setValue / GM_getValue |
| 3.js | B站导航栏自定义 | document-end | `*://*.bilibili.com/*` | GM_registerMenuCommand / GM_setValue / GM_getValue |
| 4.js | B站视频观看次数统计 | document-end | `*://www.bilibili.com/video/*` | GM_registerMenuCommand / GM_xmlhttpRequest / GM_getValue / GM_setValue（+ 原生 IndexedDB） |
| 5.js | B站视频数据一览 | document-idle | `*://www.bilibili.com/*` | GM_registerMenuCommand / GM_getValue / GM_setValue / GM_xmlhttpRequest |
| xxt.js | 超星学习通助手 | document-end | `*.chaoxing.com` 等 | 非 B 站，不纳入本 App |

### 6.3 注入架构
- WebView 开启 `javaScriptEnabled`、`domStorageEnabled`，通过 `addJavascriptInterface` 提供原生桥
- 注入时机：
  - **document-start**：优先用 `WebViewCompat.addDocumentStartedJavaScript`（androidx.webkit），在页面脚本执行前注入；降级方案 `onPageStarted` + `evaluateJavascript`
  - **document-end**：`onPageFinished` 或 DOMContentLoaded 时注入
  - **document-idle**：document-end 后延迟一小段再注入
- URL 匹配：自己实现 `@match` 通配符（`*://*.bilibili.com/*` 这类）与 `@exclude` 排除
- 注入内容：脚本元数据（解析 `==UserScript==` 头部）+ 源码

### 6.4 GM API 映射

| GM API | 实现方式 |
|---|---|
| GM_getValue / GM_setValue / GM_deleteValue | 经 JS Bridge 存到 Android SharedPreferences（以脚本 id 隔离命名空间）；同步接口需预加载进内存缓存 |
| GM_registerMenuCommand / GM_unregisterMenuCommand | 注册到 App 的「用户脚本菜单」（悬浮按钮/顶部菜单弹出条目） |
| GM_notification | Android Toast 或系统通知 |
| GM_addStyle | 创建 `<style>` 插入 document.head |
| GM_xmlhttpRequest | 走原生 OkHttp（不受 WebView CORS 限制），共享 WebView CookieManager 的 cookie |
| GM_info | 从脚本元数据构造（name/version/scriptHandler 等） |
| unsafeWindow | 真实的页面 window |
| @require | 按顺序加载远程/本地依赖后再执行主脚本 |

### 6.5 沙箱与兼容性（重点）
- 猴油脚本跑在**沙箱 world**：脚本里的 `window` 与 `unsafeWindow`（页面 window）是两个对象。1.js 依赖这一点（`window.__biliForceZeroEnabled` 只写沙箱、`_global.__biliListManagerBuild` 写 unsafeWindow 才能被页面读到）
- Android WebView 没有多 world，需要用**包装函数模拟沙箱**：

```js
(function (window, unsafeWindow, GM_getValue, GM_setValue, /* ... */) {
  // 这里跑原脚本源码；window 是代理对象
})(sandboxWindow, realWindow, /* ... */);
```

  - `sandboxWindow` 用 `Proxy` 实现：读/写走沙箱对象；未命中时回退到真实 window；DOM API（document 等）直接透传真实对象
  - 这样脚本对 `window` 的私有赋值不会污染页面，对 `unsafeWindow` 的写入页面可读，与油猴行为一致
- 4.js 的 IndexedDB 在 WebView 同源下可直接用，无需额外处理
- 脚本里的 `alert` / `console` 正常透传

### 6.6 插件管理
- 设置页：插件列表（名称/版本/@match/@run-at）、开关、排序、导入/删除自定义脚本
- 调试：查看每个插件的注入日志与异常；可在开发者模式里用 `chrome://inspect` 或 WebView `console` 回调排查

---

## 7. 风险与回退

| 风险 | 应对 |
|---|---|
| B 站接口变动/升级版本 | 日志与抓包对照，接口层单独封装便于改 |
| 风控封号 | 限速、不刷接口、测试用专门账号 |
| 登录失效 | Cookie 刷新/扫码重登流程 |
| WebView 播放兼容性 | 保持 UA 与 B 站一致，必要时嵌入移动页 |
| 模拟器 ARM 镜像性能差 | 用 x86_64 镜像，或直接真机调试 |

---

## 8. 里程碑（按阶段验收，不做时间承诺）

1. M1：模拟器可安装空壳 App
2. M2：WebView 可播放 B 站视频
3. M3：接口层打通（视频信息/playurl）
4. M4：扫码登录可用
5. M5：Vue UI 版 App 跑通首页+播放
6. M6：投币/点赞/收藏可用
7. M7：用户脚本插件系统跑通，1.js~5.js 可加载
8. M8：真机安装成功
