# BiliClient API 文档

> 版本：v0.3（2027-01-01）
> 范围：当前 `android-shell` 工程已实现并接入的全部 B 站 Web / 直播 / 弹幕接口。
> 说明：以下接口均为 B 站网页端与 App 使用的非公开 HTTP/WebSocket 接口，仅用于自用客户端；请控制请求频率，不要高频刷接口。

---

## 0. 快速索引

| 模块 | 方法 | 接口 | 签名 | 代码位置 |
|---|---|---|---|---|
| 登录 | GET | `passport.bilibili.com/x/passport-login/web/qrcode/generate` | 否 | [BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L120-L122) |
| 登录 | GET | `passport.bilibili.com/x/passport-login/web/qrcode/poll` | 否 | [BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L125-L127) |
| 账号 | GET | `api.bilibili.com/x/web-interface/nav` | 否 | [BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L130-L132) / [index.html](android-shell/app/src/main/assets/ui/index.html#L1155-L1174) |
| 指纹 | GET | `api.bilibili.com/x/frontend/finger/spi` | 否 | [fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L254-L296) |
| 指纹 | POST | `api.bilibili.com/bapis/bilibili.api.ticket.v1.Ticket/GenWebTicket` | HMAC-SHA256 | [fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L231-L252) |
| 指纹 | POST | `api.bilibili.com/x/internal/gaia-gateway/ExClimbWuzhi` | 指纹 payload | [fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L190-L229) |
| 互动 | POST | `api.bilibili.com/x/web-interface/coin/add` | csrf + gaia 参数 | [actions.js](android-shell/app/src/main/assets/ui/scripts/video/actions.js#L102-L149) |
| 首页 | GET | `api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd` | WBI | [index.html](android-shell/app/src/main/assets/ui/index.html#L1298-L1321) |
| 视频 | GET | `api.bilibili.com/x/web-interface/view` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L1638-L1667) |
| 视频 | GET | `api.bilibili.com/x/player/wbi/playurl` | WBI | [index.html](android-shell/app/src/main/assets/ui/index.html#L1669-L1691) |
| 视频 | GET | `api.bilibili.com/x/tag/archive/tags` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L1693-L1705) |
| 视频 | GET | `api.bilibili.com/x/web-interface/archive/related` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L2305-L2336) |
| 评论 | GET | `api.bilibili.com/x/v2/reply/wbi/main` | WBI | [index.html](android-shell/app/src/main/assets/ui/index.html#L2250-L2287) |
| 评论 | GET | `api.bilibili.com/x/v2/reply/reply` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L2084-L2092) |
| 成分 | GET | `api.bilibili.com/x/relation/followings` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L1810-L1818) |
| 成分 | GET | `api.bilibili.com/x/polymer/web-dynamic/v1/feed/space` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L1819-L1825) |
| 视频弹幕 | GET | `api.bilibili.com/x/v1/dm/list.so` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L2379-L2396) |
| 视频弹幕 | POST | `api.bilibili.com/x/v2/dm/post` | csrf | [index.html](android-shell/app/src/main/assets/ui/index.html#L2489-L2526) |
| 直播 | GET | `api.live.bilibili.com/xlive/web-interface/v1/index/getList` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L2568-L2604) |
| 直播 | GET | `api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo` | 否 | [index.html](android-shell/app/src/main/assets/ui/index.html#L2671-L2731) |
| 直播弹幕 | GET | `api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo` | WBI | [index.html](android-shell/app/src/main/assets/ui/index.html#L2843-L2880) |
| 直播弹幕 | WS | `wss://{host}:{wss_port}/sub` | token/csrf | [index.html](android-shell/app/src/main/assets/ui/index.html#L2749-L2900) |
| 直播分区 | GET | `api.live.bilibili.com/room/v1/Area/getList?need_web=1` | 否 | [live.js](android-shell/app/src/main/assets/ui/scripts/live/live.js) 分区树（一级分区名内置为 `LIVE_AREAS`） |
| 直播排行 | GET | `api.live.bilibili.com/xlive/general-interface/v1/rank/getOnlineGoldRank` | 否 | [live.js](android-shell/app/src/main/assets/ui/scripts/live/live.js) 贡献榜（高能榜） |
| 直播排行 | GET | `api.live.bilibili.com/xlive/app-room/v2/guardTab/topList` | 否 | [live.js](android-shell/app/src/main/assets/ui/scripts/live/live.js) 大航海榜 |

---

## 1. 架构与通用约定

### 1.1 运行环境

- 客户端为 Android WebView 壳，页面由本地加载：`loadDataWithBaseURL("https://www.bilibili.com/", html, ...)`（[MainActivity.java](android-shell/app/src/main/java/com/example/biliclient/MainActivity.java#L309-L319)），因此页面 origin 与 B 站主域一致，页面内 `fetch(..., { credentials: 'include' })` 会自动带上 B 站 Cookie，且不会被 CORS 拦截。
- 页面内请求统一走 `fetchJson` / `apiGet`（[index.html](android-shell/app/src/main/assets/ui/index.html#L1016-L1061)）：
  - `fetchJson(url, params, allowAnyCode)`：拼接 query 后 `fetch`，`credentials: 'include'`，默认 `code !== 0` 直接抛 `Error(message + ' (code)')`。
  - `apiGet(url, params, { wbi: true })`：可选 WBI 签名后请求，返回 `json.data`。
- 原生层（扫码登录 / 启动校验 / 账号面板）使用 `HttpURLConnection`（[BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L54-L101)），手动携带 Cookie，UA 为 Pixel 8 移动 Chrome，带 `Referer: https://www.bilibili.com/` 与 `Origin: https://www.bilibili.com`。
- WebView UA 伪装为桌面 Chrome（[MainActivity.java](android-shell/app/src/main/java/com/example/biliclient/MainActivity.java#L48-L50)）。

### 1.2 响应格式

普通 HTTP JSON 接口统一返回：

```json
{ "code": 0, "message": "0", "data": { } }
```

- `code === 0` 为成功；失败时 `message` 为错误描述。
- `code === -101` 表示未登录 / 登录态失效（`nav` 接口）。
- `apiGet(url, params)` 调用方直接拿到 `data`；`fetchJson` 传入 `allowAnyCode=true` 时由调用方自行判断 `code`（用于 `nav`、`followings`、`web-dynamic` 等）。
- `dm/list.so` 返回 XML 文本而不是 JSON（见 §5.1）。

### 1.3 Cookie 与登录态

登录 Cookie 集合（只保留业务登录 Cookie，不保存 buvid 等噪音）：

| Cookie | 用途 |
|---|---|
| `SESSDATA` | 登录会话凭证 |
| `bili_jct` | CSRF Token；所有需要写操作的接口/WebSocket 发送都从 `document.cookie` 取 `getCookie('bili_jct')` 传入 `csrf` 字段 |
| `DedeUserID` | 用户 UID；直播 WebSocket 认证与发弹幕时读取 |
| `DedeUserID__ckMd5` | 登录辅助校验 |
| `sid` | 登录辅助会话标识 |

- 存储：`CookieVault` 使用 Android Keystore 的 AES-256-GCM 密钥（别名 `biliclient_cookie_key`）加密后写入 SharedPreferences `bili_auth` 的 `cookies_enc`（[CookieVault.java](android-shell/app/src/main/java/com/example/biliclient/CookieVault.java#L23-L73)），不落明文。
- 注入 WebView：`BiliAuth.syncToWebView` 把 Cookie 设置到 `https://www.bilibili.com` / `https://m.bilibili.com`，Domain `.bilibili.com`、Path `/`（[BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L196-L205)）。
- 清理：退出登录或启动校验 `nav` 返回 `-101` 时，`CookieVault.clear` 并 `BiliAuth.clearFromWebView` 清除过期 Cookie。
- 页面内读取 Cookie：`getCookie(name)`（[index.html](android-shell/app/src/main/assets/ui/index.html#L893-L900)）。

### 1.4 WBI 签名（`wbi: true` 的接口必须）

实现见 [index.html](android-shell/app/src/main/assets/ui/index.html#L1001-L1061)。

1. **取密钥**：请求 `GET https://api.bilibili.com/x/web-interface/nav`，从 `data.wbi_img.img_url` / `data.wbi_img.sub_url` 的文件名取 32 位 key（去掉 `.png` 后缀）。结果缓存 **12 小时**（`wbiKeyCache`）。
2. **mixinKey**：把 `imgKey + subKey` 拼成 64 字符字符串，按固定重排表取前 32 位：

```
MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52]
```

3. **加参数**：在业务参数基础上追加 `wts = Math.round(Date.now() / 1000)`。
4. **计算 `w_rid`**：
   - 过滤掉 `undefined` / `null` / `''` 的参数；
   - 按 key 字典序升序排序；
   - 每个 key/value 用 `encodeURIComponent(String(v).replace(/[!'()*]/g, ''))` 编码；
   - 拼成 `k1=v1&k2=v2...` 后追加 `mixinKey`；
   - `w_rid = md5(query + mixinKey)`（页面内置纯 JS MD5 实现）。
5. 最终请求带上原参数 + `wts` + `w_rid`。

> 注意：`getDanmuInfo` 不签名会返回 `-352`（风控校验失败），必须 WBI 签名。

### 1.5 频控、懒加载与缓存

| 策略 | 说明 |
|---|---|
| 子回复限速 | 全局串行队列，每次请求间隔 ≥ 300ms（`subLastAt`，[index.html](android-shell/app/src/main/assets/ui/index.html#L2093-L2113)） |
| 成分检测限速 | 全局串行队列，每次请求间隔 ≥ 320ms（`throttleComp`，[index.html](android-shell/app/src/main/assets/ui/index.html#L1792-L1854)） |
| 成分缓存 | `localStorage` 前缀 `bili_comp_`，按 `mid` 缓存 24 小时（失败缓存 5 分钟）；每用户最多拉 关注 1 页 + 动态 1 页 |
| 懒加载 | 主列表回复预览、成分检测均在评论进入视口时才触发（`IntersectionObserver`） |
| WBI 密钥缓存 | 12 小时 |
| 请求竞态 | `loadToken`（视频页）、`detailToken` / `detailRootRpid`（详情页）、`liveToken`（直播页）、`dmState.token`（弹幕）等递增 token 丢弃过期响应 |
| 直播首页 | 首次进入加载一次，`liveLoaded` 后不重复拉取（支持强制刷新 `force`） |

### 1.6 本地资源与原生桥（非 B 站接口）

- 图片 URL 统一经 `httpsUrl()` 处理：`//xxx` → `https://xxx`，`http://` → `https://`（[index.html](android-shell/app/src/main/assets/ui/index.html#L866-L870)）。
- 本地资源通过 `https://bili.local/` 前缀由 `MainActivity.shouldInterceptRequest` 映射到 `assets/ui/`（[MainActivity.java](android-shell/app/src/main/java/com/example/biliclient/MainActivity.java#L162-L188)）：
  - `hls.min.js`：hls.js 1.7.5（本地打包，用于直播 HLS）。
  - `checkers.js`：成分检测规则数据 `window.BILI_CHECKERS`（51 条规则，仅作规则数据，GPLv3 来源、自用）。
- 原生桥 `window.AndroidBridge`（[MainActivity.java](android-shell/app/src/main/java/com/example/biliclient/MainActivity.java#L229-L239)）：
  - `openLogin()`：打开扫码登录浮层；
  - `openAccount()`：打开账号面板（用户名 / UID / 硬币 / 退出登录 / 重新扫码）。

---

## 2. 登录与账号

### 2.1 申请登录二维码

- **GET** `https://passport.bilibili.com/x/passport-login/web/qrcode/generate`
- Auth：无（原生 HttpURLConnection，10s 超时，`Referer/Origin: https://www.bilibili.com`）
- 请求参数：无
- 响应（关键字段）：

```json
{
  "code": 0,
  "message": "0",
  "data": {
    "url": "https://www.bilibili.com/h5/account...",  // 二维码内容
    "qrcode_key": "xxxxxxxx"                          // 用于后续轮询
  }
}
```

- 使用：`BiliAuth.qrGenerate()` 取 `data.url` 用 ZXing `QRCodeWriter` 生成 600×600 位图展示；`data.qrcode_key` 用于轮询。

### 2.2 轮询扫码状态

- **GET** `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key={qrcode_key}`
- Auth：无
- 轮询节奏：获取二维码后每 2s 轮询；外层 `code !== 0` 或异常时 2.5s 重试。
- 响应 `data.code` 含义：

| `data.code` | 含义 | 客户端处理 |
|---|---|---|
| `86101` | 未扫码 | 继续轮询 |
| `86090` | 已扫码，待手机确认 | 更新文案，继续轮询 |
| `86038` | 二维码已过期 | 停止轮询，提示点击刷新 |
| `0` | 登录成功 | 提取 Cookie，保存并刷新 UI |

- 登录成功响应 `data.url` 为跨域跳转 URL，其 query 中包含登录 Cookie 参数（`SESSDATA`、`bili_jct`、`DedeUserID`、`DedeUserID__ckMd5`、`sid`）；`BiliAuth.extractLoginCookies` 同时解析 `Set-Cookie` 响应头与 `data.url` 的 query，并只保留上述 5 个 Cookie（[BiliAuth.java](android-shell/app/src/main/java/com/example/biliclient/BiliAuth.java#L138-L176)）。
- 登录成功后：加密保存 Cookie → 同步到 WebView → 调 `nav` 拉取用户信息 → 重新加载本地 UI。

### 2.3 用户信息 / WBI 密钥

- **GET** `https://api.bilibili.com/x/web-interface/nav`
- Auth：Cookie（登录态）
- 请求参数：无（注意：WBI 签名本身也用该接口取密钥，调用时**不**签名）
- 响应（关键字段）：

```json
{
  "code": 0,
  "data": {
    "isLogin": true,
    "mid": 123456,
    "uname": "用户名",
    "face": "https://i0.hdslb.com/bfs/face/xxx.jpg",
    "money": 123,
    "level_info": { "current_level": 5 },
    "vip": { "label": { "text": "年度大会员" } },
    "wbi_img": {
      "img_url": "https://i0.hdslb.com/bfs/wbi/xxxxxxxx.png",
      "sub_url": "https://i0.hdslb.com/bfs/wbi/yyyyyyyy.png"
    }
  }
}
```

- `code === -101`：未登录或登录失效（启动校验时清本地 Cookie 并重新弹扫码）。
- 客户端使用：
  - Java：`validateStoredLogin`（启动校验）、`finishQrLogin`（登录后拉取信息）；
  - JS：`loadUserInfo`（个人页 / 顶栏头像，`allowAnyCode=true`）；
  - `getWbiMixinKey`（提取 `wbi_img` 密钥）。

### 2.4 设备指纹 Cookie 自举（fingerprint.js）

实现集中在 [fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L254-L296)（index.html 在 net.js 之后加载），`init()` 启动时调用 `ensureBuvid()`：先 spi 取 buvid，再补齐指纹 Cookie，最后后台触发激活与 bili_ticket（均不阻塞启动，写操作前会兜底等待）。

**(1) 获取 buvid3 / buvid4**

- **GET** `https://api.bilibili.com/x/frontend/finger/spi`
- Auth：Cookie（`credentials: 'include'`，`cache: 'no-store'`）
- 请求参数：无
- 响应：`data.b_3`（buvid3）、`data.b_4`（buvid4）。
- 处理：对应 Cookie 缺失时手动写入 `.bilibili.com`（365 天）——`buvid3` 同时写 `b_nut`（当前秒级时间戳）。本应用不加载官方页面，官方不会通过响应种 Cookie，只能这样自举。

**(2) 补齐真实浏览器会带的指纹 Cookie**（均写 `.bilibili.com`，已存在则跳过，365 天）

| Cookie | 生成方式（[fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L7-L76)） |
|---|---|
| `uuid` | `8-4-4-4-12` 随机段（字符集 `1-9A-F` + 二字串 `10`）+ 秒级时间戳后 5 位（右补零）+ `infoc`；**必须与 ExClimbWuzhi payload 的 `df35` 一致** |
| `b_lsid` | 8 位随机大写 hex + `_` + 秒级时间戳 hex 大写 |
| `buvid_fp` | `murmur3_x64_128(navigator.userAgent, seed=31)` 的 32 位 hex（JS BigInt 实现，已与 Python mmh3 库对照 101 例一致） |

### 2.5 获取 bili_ticket

- **POST** `https://api.bilibili.com/bapis/bilibili.api.ticket.v1.Ticket/GenWebTicket`（[fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L231-L252)）
- Auth：Cookie；query 传参、无 body
- Query 参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `key_id` | `ec02` | 固定 |
| `hexsign` | `HMAC-SHA256(key='XgwSnGZ1p', msg='ts' + 秒级时间戳)` hex | WebCrypto `crypto.subtle` 实现 |
| `context[ts]` | 秒级时间戳 | |
| `csrf` | `bili_jct`（未登录可为空） | |

- 响应 `data.ticket` → 写 Cookie `bili_ticket`（3 天）+ `bili_ticket_expires`；调试状态 `window.__biliTicket`。失败静默不影响主流程。

### 2.6 buvid3 激活（gaia 设备指纹上报，写操作风控前置）

- **POST** `https://api.bilibili.com/x/internal/gaia-gateway/ExClimbWuzhi`（[fingerprint.js](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L190-L229)，`activateBuvid3Once` 单例 Promise）
- Auth：Cookie（必须已带 buvid3）；`Content-Type: application/json`；`referrer: https://www.bilibili.com/`
- Body：`{"payload":"<指纹对象 JSON 字符串>"}`——payload 对象先 `JSON.stringify`，再作为字符串包一层。
- 成功返回 `code: 0`，服务端将该 buvid3 标记为已激活（一次性）。成功后写 localStorage `buvid3_activated_v1`（`{b: buvid3, t}`）防重复激活；失败不缓存、写操作前自动重试。调试状态 `window.__buvidActivation`。
- payload 字段为 4 位 hex 混淆码（[buildExClimbWuzhiPayload](android-shell/app/src/main/assets/ui/scripts/core/fingerprint.js#L78-L188)），结构取自真实浏览器捕获样本，UA/uuid/时间戳/语言/时区取运行时值，其余按 WebView 桌面 UA 对应的 Windows 桌面环境构造：

顶层：

| 字段 | 值（样本） | 含义 |
|---|---|---|
| `3064` | `1` | |
| `5062` | `String(Date.now())` | 毫秒时间戳 |
| `03bf` | `https%3A%2F%2Fwww.bilibili.com%2F` | URL 编码来源页 |
| `39c8` | `333.1007.fp.risk` | 采集场景 ID |
| `34f1` / `d402` / `654a` | `""` | |
| `6e7c` | `1699x794` | 尺寸串 |
| `3c43` | 对象 | 指纹明细（下表） |
| `54ef` | JSON 字符串 | 首页 AB 实验配置（`uniq_page_id` 换当前毫秒） |
| `8b94` | `""` | |
| `df35` | `uuid` Cookie 值 | **必须与 Cookie 一致** |
| `07a4` | `zh-CN` | 语言 |
| `5f45` | `null` | |
| `db46` | `0` | |

`3c43` 子对象：

| 字段 | 值（样本） | 含义 |
|---|---|---|
| `2673`/`641c`/`8a1c`/`ed31`/`72bd`/`097b` | `0` | |
| `5766`/`1c57` | `32` | 色深 |
| `6527` | `0` | |
| `7003`/`807e`/`75b8`/`3b21` | `1` | |
| `b8ce` | `navigator.userAgent` | **必须与请求 UA 一致** |
| `07a4` | `zh-CN` | 语言 |
| `0bd0` | `20` | |
| `748e` / `d61f` | `[960,1707]` / `[912,1707]` | 屏幕 / 窗口 |
| `fc9d` | `-480` | `getTimezoneOffset()` |
| `6aa9` | `Asia/Shanghai` | 时区 |
| `d52f` | `not available` | 音频指纹（不可用时） |
| `adca` | `Win32` | `navigator.platform` |
| `80c9` | 5 项 PDF 插件数组 | `navigator.plugins` |
| `13ab` / `bfe9` | base64 尾串 | canvas / WebGL 指纹片段 |
| `a3c1` | 字符串数组 | WebGL 扩展与参数 |
| `6bc5` | `Google Inc. (NVIDIA)~ANGLE (...)` | WebGL vendor~renderer |
| `52cd` | `[0,0,0]` | |
| `a658` | Windows 字体列表 | 字体枚举 |
| `d02f` | `124.04347527516074` | 音频指纹浮点 |

> 实测结论：激活成功只是投币过 gaia 的**前置条件**，不充分——coin/add 还必须带官方页同款风控参数（见 §8.5），两条都满足后投币 code=0。

---

## 3. 首页推荐

### 3.1 首页推荐流

- **GET** `https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd`
- Auth：Cookie；**需要 WBI 签名**（`{ wbi: true }`）
- 请求参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `web_location` | `1430650` | 页面位置标识 |
| `y_num` | `4` | 首页每行数量（请求参数） |
| `fresh_type` | `4` | 刷新类型 |
| `feed_version` | `V8` | 推荐流版本 |
| `fresh_idx_1h` | `1` | 近 1 小时刷新序号 |
| `fetch_row` | `1` | 拉取行数 |
| `fresh_idx` | 递增整数 | 每次拉取自增 1（`state.freshIdx`） |
| `brush` | `0` | 是否刷新 |
| `homepage_ver` | `1` | 首页版本 |
| `ps` | `12` | 每页条数 |

- 响应 `data.item[]` 关键字段：

```json
{
  "bvid": "BV1xx...", "cid": 123456,
  "title": "标题", "pic": "http://i0.hdslb.com/...",
  "owner": { "name": "UP主" },
  "stat": { "view": 10000, "danmaku": 100 },
  "duration": 123
}
```

- 客户端过滤规则（`isAdOrNonVideo`）：
  - 丢弃 `is_ad` 或存在 `ad_info` 的条目；
  - 丢弃 `card_type` 存在且 `!== 'av'` 的条目；
  - 丢弃 `business_info.business_type` 非空的条目；
  - 按 `bvid` 去重（`state.seen`）。
- 消费逻辑：`fetchFeedPage()` 一次拉取入 `state.buffer`；`takeVideos(n)` 不足时最多重试 5 页；`item` 为空则标记 `exhausted`。UI 每批展示 7 个卡片，第 1 个横跨两栏。

---

## 4. 视频与评论

### 4.1 视频详情

- **GET** `https://api.bilibili.com/x/web-interface/view`
- Auth：Cookie；无需 WBI
- 请求参数：`bvid`（如 `BV1xx...`）
- 响应 `data` 关键字段：

```json
{
  "bvid": "BV1xx...", "aid": 123456, "cid": 789012,
  "title": "视频标题", "pic": "http://i0.hdslb.com/...",
  "owner": { "name": "UP主" },
  "stat": { "view": 100000, "danmaku": 2000 },
  "pubdate": 1700000000
}
```

- 用途：`aid` 用于评论接口 `oid`；`cid` 用于 `playurl`、弹幕拉取 / 发送；其余用于视频页标题、UP 主、播放、弹幕数、发布时间与封面 poster。

### 4.2 获取播放地址

- **GET** `https://api.bilibili.com/x/player/wbi/playurl`
- Auth：Cookie；**WBI 签名**
- 请求参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `bvid` | 视频 BV 号 | |
| `cid` | 视频 cid | |
| `qn` | `80` | 清晰度（1080P） |
| `fnval` | `1` | 请求 MP4（durl）单段格式 |
| `fnver` | `0` | |
| `fourk` | `0` | 不请求 4K |

- 响应 `data.durl[0].url` 为视频文件地址，直接赋值给 `<video>` 播放（`videoEl.src = url; videoEl.load(); videoEl.play()`）。未获取到 URL 时提示「未获取到播放地址」。

### 4.3 视频标签

- **GET** `https://api.bilibili.com/x/tag/archive/tags`
- Auth：Cookie；无需 WBI
- 请求参数：`bvid`
- 响应 `data` 为数组：`[{ tag_name, name, ... }]`；客户端取前 8 个展示，空数组/异常隐藏标签栏。

### 4.4 相关推荐

- **GET** `https://api.bilibili.com/x/web-interface/archive/related`
- Auth：Cookie；无需 WBI
- 请求参数：`bvid`
- 响应 `data` 为数组：

```json
{
  "bvid": "BV1yy...", "title": "推荐标题",
  "pic": "http://i0.hdslb.com/...",
  "duration": 100,
  "owner": { "name": "UP主" },
  "stat": { "view": 5000 }
}
```

- 客户端过滤掉当前视频自身 `bvid`，最多取 20 条；点击推荐项切换当前播放视频（重置页面后重新 `loadVideoPage`）。

### 4.5 根评论列表（主评论区）

- **GET** `https://api.bilibili.com/x/v2/reply/wbi/main`
- Auth：Cookie；**WBI 签名**
- 请求参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `oid` | 视频 `aid` | 评论区对象 ID |
| `type` | `1` | 1 = 视频 |
| `mode` | `3` | 评论排序模式 |
| `plat` | `1` | 平台标识 |
| `ps` | `10` / `20` | 每页数量：关联顺序优先（`tree`）时 10；时间顺序优先（`time`）时 20 |
| `pn` | 页码，从 1 开始 | |

- 响应关键字段：

```json
{
  "data": {
    "replies": [
      {
        "rpid": 123456789, "parent": 0, "mid": 10001,
        "ctime": 1700000000, "like": 123, "rcount": 12,
        "content": { "message": "评论正文" },
        "member": { "uname": "用户名", "avatar": "https://...", "mid": 10001 },
        "reply_control": { "location": "IP属地：上海" }
      }
    ],
    "cursor": { "all_count": 999, "is_end": false, "next": 0, "prev": 0 }
  }
}
```

- 客户端处理：
  - `cursor.all_count` 显示评论区总数；`cursor.is_end === false` 时显示「加载更多评论」，`pn` 递增。
  - 根评论存入 `state.rootMap[rpid]`；`rcount`（或 `count`）> 0 或有 `replies` 时创建回复预览容器并在进入视口时懒加载回复。
  - `reply_control.location` 即 IP 属地（「IP属地：xx」）。
  - 根评论字段 `rpid`、`parent`、`mid`、`ctime`、`like`、`content.message`、`member.uname/avatar`、`reply_control.location` 用于渲染。

### 4.6 楼中楼回复列表

- **GET** `https://api.bilibili.com/x/v2/reply/reply`
- Auth：Cookie；**无需 WBI**
- 请求参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `oid` | 视频 `aid` | |
| `type` | `1` | 1 = 视频 |
| `root` | 根评论 `rpid` | 该根评论下的全部回复 |
| `ps` | `20` | 每页数量 |
| `pn` | 页码，从 1 开始 | |

- 响应关键字段：

```json
{
  "data": {
    "replies": [ /* 结构同根评论，另含 parent 字段指向父回复 rpid */ ],
    "page": { "count": 12, "num": 1, "size": 20 }
  }
}
```

- 客户端缓存：`state.subCache[rootRpid] = { replies: [], page, total: count }`。
- 主列表预览：只显示按 `like` 降序前 3 条；点击按钮/评论进入评论详情页。
- 评论详情：`关联顺序优先` 时按 `parent -> children` 递归建树（找不到父节点时回退到 `root`）；`时间顺序优先` 时按 `ctime` 升序平铺。`replies.length < total` 时显示「加载更多回复」，`pn + 1` 拉取并追加去重。
- 限速：全局串行、间隔 ≥ 300ms（见 §1.5）。

### 4.7 成分检测（评论标签）

对进入视口的评论按 UID 触发，每个 UID 最多请求以下 2 个接口各 1 页，间隔 ≥ 320ms，结果按 UID 缓存 24h。

**(1) 关注列表（仅第 1 页）**

- **GET** `https://api.bilibili.com/x/relation/followings`
- Auth：Cookie（`allowAnyCode=true`，失败静默）
- 请求参数：`vmid={mid}`、`pn=1`
- 响应：`code === 0` 时 `data.list[].mid` 组成该用户关注的 UID 列表。

**(2) 空间动态（仅第 1 页）**

- **GET** `https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space`
- Auth：Cookie（`allowAnyCode=true`，失败静默）
- 请求参数：`host_mid={mid}`
- 响应：`code === 0` 时取 `data.items`，`JSON.stringify` 后用于关键词匹配。

**规则匹配**：

- 规则来自 `assets/ui/checkers.js` 的 `window.BILI_CHECKERS`（51 条），每条包含 `displayName`、`displayIcon`，以及以下匹配条件：
  - `blacklist`：数组内出现该 UID `mid` 即命中；
  - `followings`：上述关注列表 `mid` 命中数组内任一 UID 即命中；
  - `keywords`：动态 JSON 文本包含任一关键词即命中。
- 命中后渲染为评论用户下方的单行横向滚动标签 `.comment-badges`（图标 + 名称）；无命中则不显示。
- 缓存：`localStorage['bili_comp_' + mid]`，成功缓存 24h，失败缓存 5min；命中标签也缓存，减少重复请求。

### 4.8 评论写操作：赞 / 踩 / 回复

三者均为 `POST`，`Content-Type: application/x-www-form-urlencoded`，`credentials: 'include'`，必须登录且 `csrf = getCookie('bili_jct')`。响应 `code === 0` 成功。

**(1) 点赞 / 取消点赞**

- `POST https://api.bilibili.com/x/v2/reply/action`
- 表单字段：`oid`（视频 aid）、`type=1`、`rpid`（目标评论 rpid）、`action`（`1` 点赞 / `0` 取消）、`csrf`。

**(2) 点踩 / 取消点踩**

- `POST https://api.bilibili.com/x/v2/reply/hate`
- 表单字段：`oid`、`type=1`、`rpid`、`action`（`1` 点踩 / `0` 取消）、`csrf`。
- 赞与踩互斥：客户端在切换时会尽力调用另一接口的 `action=0` 取消，并同步本地状态。

**(3) 发表回复**

- `POST https://api.bilibili.com/x/v2/reply/add`
- 表单字段：`oid`（视频 aid）、`type=1`、`root`（根评论 rpid；回复根评论时 `root=parent=根评论 rpid`，回复楼中楼时 `root=根评论 rpid, parent=目标回复 rpid`）、`parent`、`message`、`plat=1`、`csrf`。
- 成功后客户端会刷新对应根评论的回复列表（主列表刷新该根评论的预览框；详情页重新拉取该根回复第 1 页）。

**评论表情**

- 评论 `/x/v2/reply/wbi/main` 与 `/x/v2/reply/reply` 返回的 `content.emote` 为 `{ "[表情名]": { url, width, height, ... } }` 映射；客户端渲染正文时把命中的 `[表情名]` 替换为表情图片（`url` 经 `httpsUrl()` 处理为 https），未命中的保留原文。

---

## 5. 视频弹幕

### 5.1 拉取弹幕列表（XML）

- **GET** `https://api.bilibili.com/x/v1/dm/list.so?oid={cid}`
- Auth：Cookie（`credentials: 'include'`）
- 请求参数：`oid = 视频 cid`
- 响应类型：**XML 文本**（不是 JSON），结构：

```xml
<d p="12.345,1,25,16777215,1700000000,0,abc123,456789">弹幕内容</d>
```

`p` 属性逗号分隔字段，客户端实际使用前 4 个：

| 下标 | 字段 | 说明 |
|---|---|---|
| 0 | `progress` | 出现时间（秒，浮点） |
| 1 | `mode` | 弹幕模式：1~3 滚动，4 底部，5 顶部，6 逆向，7 高级，8 代码，9 BAS |
| 2 | `fontsize` | 字号（默认 25） |
| 3 | `color` | 颜色（十进制整数，默认 `16777215` = 白色） |

- 解析规则（`parseDanmakuXml`，[index.html](android-shell/app/src/main/assets/ui/index.html#L2358-L2378)）：
  - 用 `/<d p="([^"]+)">([\s\S]*?)<\/d>/g` 提取；
  - XML 实体解码 `&amp; &lt; &gt; &quot; &#39;`；
  - 跳过 `mode` 为 7 / 8 / 9 的弹幕；空文本跳过；
  - 按 `time` 升序排序。
- 播放：按 `<video>` 的 `currentTime` 通过 `requestAnimationFrame` 调度显示（提前 2s 内丢弃过期弹幕）；`mode 4/5` 固定底部/顶部居中 4 秒，其余在轨道中从右向左滚动；用户拖动进度（时间跳变 > 1.5s 或回退 > 0.3s）时清空当前弹幕并重新定位索引。

### 5.2 发送视频弹幕

- **POST** `https://api.bilibili.com/x/v2/dm/post`
- Auth：Cookie；`Content-Type: application/x-www-form-urlencoded`；`csrf` 必须等于 `bili_jct` Cookie
- 表单字段：

| 字段 | 值 | 说明 |
|---|---|---|
| `type` | `1` | 1 = 视频弹幕 |
| `oid` | 视频 `cid` | |
| `msg` | 弹幕文本 | |
| `bvid` | 视频 BV 号 | |
| `progress` | `Math.round(videoEl.currentTime * 1000)` | 出现时间（毫秒） |
| `mode` | `1` | 滚动弹幕 |
| `fontsize` | `25` | 字号 |
| `color` | `16777215` | 白色 |
| `csrf` | `getCookie('bili_jct')` | 未登录时提示「请先登录后再发送弹幕」 |

- 响应：`code === 0` 成功，清空输入框、Toast「弹幕已发送」，并把该弹幕加入本地列表立即显示；`code !== 0` 抛出 `message` 提示「发送失败：...」。
- 状态：**接口已实现；开发助手未替用户在其账号上实测公开发送**。

---

## 6. 直播

### 6.1 直播首页列表

- **GET** `https://api.live.bilibili.com/xlive/web-interface/v1/index/getList`
- Auth：Cookie；无需 WBI
- 请求参数：`platform=web`
- 响应关键字段：

```json
{
  "data": {
    "room_list": [
      {
        "list": [
          {
            "roomid": 12345, "title": "直播间标题",
            "uname": "主播名", "face": "https://...",
            "cover": "https://...", "keyframe": "...", "user_cover": "...",
            "online": 12345, "area_v2_name": "分区名",
            "area_v2_parent_name": "父分区", "is_ad": false
          }
        ]
      }
    ]
  }
}
```

- 客户端处理：遍历所有模块的 `list`，过滤 `!roomid` 或 `is_ad`，按 `roomid` 去重；封面取 `cover || keyframe || user_cover`；最多保留 60 个房间展示。

### 6.2 获取直播间播放地址

- **GET** `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo`
- Auth：Cookie；无需 WBI
- 请求参数：

| 参数 | 值 | 说明 |
|---|---|---|
| `room_id` | 房间号 | |
| `protocol` | `0,1` | 请求协议：0=flv，1=hls |
| `format` | `0,1,2` | 格式：0=flv，1=ts，2=fmp4 |
| `codec` | `0,1` | 编码：0=avc，1=hevc |
| `qn` | `10000` | 原画 |
| `platform` | `web` | |
| `ptype` | `8` | |
| `dolby` | `5` | |
| `panorama` | `1` | |

- 响应：`data.playurl_info.playurl.stream[] → format[] → codec[]`，每项包含：
  - `base_url`：流基础地址；
  - `url_info[0].host`：域名（含协议，如 `https://xxx`）；
  - `url_info[0].extra`：附加 query 参数；
  - 完整地址 = `host + base_url + extra`。
- 客户端优先选择 `protocol_name === 'http_hls'` 的地址，否则退回第一个可用地址。
- 播放：
  - 若 `window.Hls && Hls.isSupported()`，使用 hls.js（`enableWorker: true`），`loadSource(url)` + `attachMedia(lrVideo)`；致命 `MEDIA_ERROR` 时尝试 `recoverMediaError()`，其他错误提示「直播流播放失败」；
  - 否则直接 `lrVideo.src = url` 原生播放（移动端 HLS 回退）。

### 6.3 获取弹幕服务器信息（WBI）

- **GET** `https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo`
- Auth：Cookie；**必须 WBI 签名**
- 业务参数 + 签名字段：

| 参数 | 值 | 说明 |
|---|---|---|
| `id` | `room.roomid` | 房间号 |
| `type` | `0` | |
| `web_location` | `444.8` | 页面位置标识 |
| `wts` | 自动 | WBI 时间戳 |
| `w_rid` | 自动 | WBI 签名 |

- 响应关键字段：

```json
{
  "code": 0,
  "data": {
    "token": "xxxx",
    "host_list": [
      { "host": "broadcastlv.chat.bilibili.com", "port": 2243, "wss_port": 443, "ws_port": 2244 }
    ]
  }
}
```

- 未签名直接请求返回 `-352`。
- 取 `host_list[0]` 的 `host` + `wss_port` 拼接 `wss://{host}:{wss_port}/sub`；缺失时兜底 `broadcastlv.chat.bilibili.com:443`。

### 6.4 直播弹幕 WebSocket 协议

- 地址：`wss://{host}:{wss_port}/sub`
- `ws.binaryType = 'arraybuffer'`
- **包结构（大端，16 字节头 + body）**：

| 偏移 | 类型 | 字段 | 值/说明 |
|---|---|---|---|
| 0 | uint32 | `total` | 整包长度（16 + body 长度） |
| 4 | uint16 | `headerLen` | 固定 `16` |
| 6 | uint16 | `protoVer` | 协议版本：1 明文 JSON；2 zlib；3 brotli；0 原始 |
| 8 | uint32 | `op` | 操作码（见下表） |
| 12 | uint32 | `ver` | 固定 `1` |
| 16 | bytes | `body` | 负载 |

- **操作码**：

| op | 方向 | 含义 | 客户端行为 |
|---|---|---|---|
| `7` | 客户端 → 服务器 | 认证 | 连接建立后发送一次 JSON：`{ uid: Number(getCookie('DedeUserID') || 0), roomid: Number(roomid), protover: 2, platform: 'web', type: 2, key: data.token }` |
| `2` | 客户端 → 服务器 | 心跳 | 每 30s 发送一次（body 任意，客户端发 `"[object Object]"`） |
| `8` | 服务器 → 客户端 | 认证回复 | 仅计数调试 |
| `5` | 服务器 → 客户端 | 消息 | 按 `protoVer` 解压后解析 JSON 或递归处理子包 |

- **接收处理**（`processLiveBuffer`，[index.html](android-shell/app/src/main/assets/ui/index.html#L2767-L2810)）：
  - 循环解析每个 16 字节头；非法长度则中断；
  - `op === 5`：
    - `protoVer === 2`：`DecompressionStream('deflate')` 解压（zlib）后递归解析；
    - `protoVer === 3`：`DecompressionStream('brotli')` 解压后递归解析；
    - 其他：UTF-8 解码 JSON 交给 `handleLiveMessageObj`。
- **消息处理**（`handleLiveMessageObj`）：

| `cmd` | 字段来源 | 展示 |
|---|---|---|
| `DANMU_MSG`（或 `DANMU_MSG:*`） | `info[2][1]` 用户名、`info[1]` 文本 | 用户名 + 弹幕文本 |
| `SEND_GIFT` | `data.uname`、`data.giftName`、`data.num` | 「xx 投喂 礼物 ×N」 |
| `INTERACT_WORD` | `data.uname` | 「xx 进入直播间」 |
| `SUPER_CHAT_MESSAGE` | `data.price`、`data.user_info.uname`、`data.message` | 「[SC ¥价格] 用户名：内容」 |

- 聊天区最多保留 80 条；新消息仅在原本接近底部时自动滚到底。
- 断线重连：`onclose` 且仍在当前房间且未主动关闭时，3s 后重新走 `getDanmuInfo → WebSocket` 流程；切换房间或关闭直播页时清理定时器并关闭连接。

### 6.5 发送直播弹幕（WebSocket）

- 通过已认证的 WebSocket 发送 `op = 5` 的 JSON 包（`encodeWsPacket(5, JSON.stringify(payload), 1)`）：

```json
{
  "color": 16777215,
  "fontsize": 25,
  "mode": 1,
  "msg": "弹幕内容",
  "rnd": 1700000000,
  "roomid": 12345,
  "bubble": 0,
  "csrf": "bili_jct cookie 值",
  "uid": 123456
}
```

- 前置校验：`bili_jct` 与 `DedeUserID` 都存在（否则「请先登录后再发送弹幕」），WebSocket `readyState === 1`（否则「弹幕尚未连接」）。
- 状态：**协议已实现；开发助手未替用户在其账号上实测公开发送**。

### 6.6 直播分区列表

- **GET** `https://api.live.bilibili.com/room/v1/Area/getList?need_web=1`
- Auth：无需 Cookie；`code === 0`，`data` 为一级分区数组，每项 `{ id, name, list: [{ id, parent_id, name, parent_name, pic, area_type }] }`。
- 实测（2027-01）：共 **12 个一级分区 / 463 个二级分区**：网游(2, 117)、手游(3, 206)、单机游戏(6, 91)、娱乐(1, 5)、电台(5, 3)、虚拟主播(9, 7)、聊天室(14, 3)、生活(10, 11)、知识(11, 8)、赛事(13, 2)、互动玩法(15, 5)、购物(16, 5)。另有 `xlive/web-interface/v1/index/getWebAreaList?source_id=2` 返回同一分区树。
- 客户端处理：`live.js` 内置 12 个一级分区名 `LIVE_AREAS`（与首页流 `area_v2_parent_name` 一致），顶部 chips 为「全部 + 12 个一级分区」，点击按 `room.areaParent` 过滤当前推荐流候选；`index/getList` 的 `room_list` 每个房间带 `area_v2_name` / `area_v2_parent_name` / `watched_show.num` / `online`。
- 已知限制：按分区拉取**全量**直播间的 `xlive/web-interface/v1/second/getListByArea?sort=online|livetime`（以及 `second/getList`、`getInfoByRoom`）在 PC 裸请求下返回 `-352` 风控（带 buvid Cookie / WBI 签名仍 -352），因此分区筛选目前基于首页推荐流候选（约 100 间），推荐流里没有的分区会显示空态提示。

### 6.7 直播排行数据（贡献榜 / 大航海榜）

- **贡献榜（高能榜）**：**GET** `https://api.live.bilibili.com/xlive/general-interface/v1/rank/getOnlineGoldRank`
  - 参数：`roomId`（房间号）、`ruid`（主播 uid，缺省可用 roomId 兜底）、`page=1`、`pageSize=20`（最大 50）。
  - 实测不传 `ruid` 返回 `-400`；不传 `pageSize`/`page` 以外参数正常返回 `code: 0`。
  - 响应 `data`：`onlineNum`（实时在线观众数，如 37962，`onlineNumText` 可能显示「3万+」）、`OnlineRankItem[]`（`uid/name/face/score/guard_level/wealth_level`）、`value_text`（「贡献值」）、`tips_text`（「投喂、点赞、发弹幕均可上榜」）。
  - 口径说明：`score` 为**贡献值**（礼物投喂 + 点赞 + 弹幕互动综合），只返回前 N 名（客户端取 Top20 求和作为榜单排序指标、列表展示「贡献值」与在线人数）。
- **大航海榜**：**GET** `https://api.live.bilibili.com/xlive/app-room/v2/guardTab/topList`
  - 参数：`roomid`、`ruid`、`page=1`。
  - 响应 `data.info.num` 为大航海人数（总督/提督/舰长总数）；`data.top3` / `data.list[]` 为 `uid/username/face/guard_level/rank` 等。
- 客户端处理（`live.js`）：榜单候选池取当前首页流按 `online` 降序 Top 16；贡献榜 / 大航海榜按需懒加载（每房 1 请求，并发 2，单个超时 8s，内存缓存 90s，下拉刷新清空缓存）；人气榜直接用 `online` 排序无需额外请求；列表展示排名、主播头像/昵称、分区、看过人数或在线人数、标题与指标值，点击行进入直播间。

---

## 7. 错误处理与已知限制

### 7.1 错误处理约定

- 普通请求失败：
  - 首页推荐：显示错误提示并可重试 / 下拉刷新；
  - 视频页：标题显示「加载失败」、播放器遮罩提示错误信息；
  - 评论加载失败：显示「评论加载失败：...」或「回复加载失败」；
  - 标签 / 相关推荐 / 成分检测：失败时隐藏或静默，不阻塞主流程；
  - 直播列表：显示「直播加载失败：...，点击重试」；
  - 直播流 / 弹幕连接：遮罩或聊天区提示失败。
- 未登录拦截：发送视频弹幕 / 直播弹幕前检查 `bili_jct`（直播弹幕还检查 `DedeUserID`）。

### 7.2 当前未接入 / 后续计划

v0.1 列出的搜索、历史记录、稍后再看、收藏夹、关注列表、点赞/投币/收藏写操作均已实现（见 §8）。尚未接入（按需再补）：

- 直播历史
- 完整分区直播列表（依赖被 -352 风控的 `second/getListByArea`，当前分区筛选只基于推荐流候选）
- 番剧、课程等非视频稿件类型

### 7.3 风险与注意事项

- 所有接口均为 B 站 Web 端 / 客户端私有接口，字段与风控策略可能随时调整；接口返回 `-352`、`-412`、`-101` 等 code 时需检查 WBI 签名、请求频率与登录态。
- WBI 签名依赖 `nav` 返回的 `wbi_img`，密钥会轮换；客户端已做 12 小时缓存。
- 评论回复拉取与成分检测已做懒加载 + 串行限速 + 缓存，避免高频请求。
- `checkers.js` 规则数据来自 GPLv3 来源（`js/7.js`），仅作自用规则数据；`hls.min.js` 为本地打包的 hls.js 1.7.5。
- 发送弹幕 / 评论等公开写操作需用户自行确认后操作，开发助手不代为发送。

---

## 8. 功能扩展新增接口（v0.2）

### 8.1 视频搜索（WBI）

- **GET** `https://api.bilibili.com/x/web-interface/wbi/search/type`（WBI 签名）
- 参数：

| 参数 | 说明 |
|---|---|
| `search_type` | `video` |
| `keyword` | 单个关键词；多关键词由客户端按空白拆分为多组，各自独立请求与展示 |
| `page` / `page_size` | 页码 / 每页 20 |
| `order` | `totalrank`（综合）、`click`（最多播放）、`dm`（最多弹幕）、`pubdate`（最新发布） |
| `duration` | `0` 全部、`1` <10 分钟、`2` 10–30、`3` 30–60、`4` >60 分钟 |
| `pubtime_begin_s` / `pubtime_end_s` | 上传时间范围（秒）；先发服务端参数，返回后按 `pubdate` 本地校验兜底 |

- 响应 `data.result[]`（视频条目）：`bvid`、`title`（可能含 `<em class="keyword">` 高亮，客户端剥离后转义）、`pic`、`author`、`play`、`video_review`（弹幕数）、`duration`、`pubdate`、`is_ad`、`ad_info`；`data.numResults/numPages` 用于统计与是否还有下一页。
- 过滤：仅按 `is_ad` / `ad_info` 识别广告；最低弹幕数仅对当前已加载结果本地过滤并标注。

### 8.2 视频字幕 / AI 字幕

- **GET** `https://api.bilibili.com/x/player/wbi/v2`（WBI 签名）
- 参数：`aid`、`cid`、`bvid`；WBI 失败时降级尝试一次 `/x/player/v2`（同参数）。
- 响应关键路径：`data.subtitle.subtitles[]`，字段 `lan`、`lan_doc`、`subtitle_url` / `subtitle_url_v2`、`ai_type`、`ai_status`、`type`。空数组表示无字幕。
- 字幕内容 URL 返回 JSON：`{ "body": [{ "from": 秒, "to": 秒, "content": "文本" }] }`；客户端解析后按 `from` 排序，按 `video.currentTime` 二分查找同步显示；每轨按播放器 session 缓存，切轨/切视频自动取消旧请求。
- 轨道由返回动态生成（原始中文/English/AI 字幕/AI 翻译等）；只消费 B 站已有字幕轨，不做外部翻译。

### 8.3 评论预取队列

- 回复分页统一 `ps=10`：`/x/v2/reply/reply?oid=&type=1&root=&ps=10&pn=`。
- 客户端统一请求队列：`P0` 用户点击（抢占）> `P1` 根评论进入视口前预取第一页回复（前 10 条）> `P2` 主评论接近底部半屏预取下一页。
- 缓存键：回复 `oid:rootRpid:page:ps`，主评论页 `aid:mode:page`；切视频清空队列与缓存。
- 风控退避：`-352 / -412 / -509`、HTTP 412/429/509、超时触发指数退避（30s 起、上限 5 分钟、带 0~20% 抖动），退避期间停止 P1/P2 自动预取，P0 手动重试不受阻。

### 8.4 个人主页（历史 / 稍后再看 / 收藏夹 / 关注）

- **历史记录**：`GET https://api.bilibili.com/x/web-interface/history/cursor`（Cookie）
  - 参数：`business=archive`、`ps=20`、`max`、`view_at`（首次为 0；后续取返回 `data.cursor.max` / `data.cursor.view_at`）。
  - 响应 `data.list[]`：`title`、`cover`、`author_name`、`duration`、`progress`、`view_at`、`history{oid,bvid,cid,business}`；`data.cursor{count,max,view_at}`。
- **上报观看进度（写入历史记录）**：`POST https://api.bilibili.com/x/v2/history/report`（Cookie + csrf）
  - 字段：`aid`、`cid`、`progress`（秒）、`platform=android`、`csrf`。
  - 客户端播放中每 15 秒（首次约 4 秒）上报一次，暂停 / 结束 / 切视频 / 关闭视频页时补报；成功后失效个人页历史缓存，下次进入自动刷新。
- **稍后再看**：`GET https://api.bilibili.com/x/v2/history/toview`（Cookie）→ `data.list[]`：`bvid`、`title`、`pic`、`duration`、`owner.name`、`stat{view,danmaku}`、`progress`。
- **收藏夹列表**：`GET https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid={mid}`（Cookie）→ `data.list[]`：`id/fid`、`title`、`media_count`、`cover`。
- **收藏夹内容**：`GET https://api.bilibili.com/x/v3/fav/resource/list`（Cookie）
  - 参数：`media_id`、`pn`、`ps=20`、`platform=web`、`order=mtime`、`type=0`、`tid=0`。
  - 响应 `data.medias[]`：`bvid`、`title`、`cover`、`duration`、`upper.name`、`cnt_info{play,danmaku}`；`data.has_more`、`data.info.media_count`。
- **关注列表**：`GET https://api.bilibili.com/x/relation/followings`（Cookie）参数 `vmid={mid}`、`pn`、`ps=20`、`order=desc`、`order_type=attention` → `data.total`、`data.list[]`：`mid`、`uname`、`face`、`sign`、`vip`、`official_verify`。

### 8.5 视频互动（点赞 / 投币 / 收藏）

所有写操作均为 `POST` 表单（`csrf=bili_jct`），计数来自 `/x/web-interface/view` 的 `stat.like / stat.coin / stat.favorite`。

- **点赞 / 取消**：`POST https://api.bilibili.com/x/web-interface/archive/like`，字段 `aid`、`like=1/0`、`csrf`。
- **投币**：`POST https://api.bilibili.com/x/web-interface/coin/add?x-bili-locale-json={...}&x-bili-device-req-json={...}`（[sendVideoCoin](android-shell/app/src/main/assets/ui/scripts/video/actions.js#L102-L149)）
  - **URL query（gaia 必带，缺失即 `-401 非法访问`，2027-01 真机抓包实证；buvid3 已激活、UA/Referer/Cookie 全对也不行）**：
    - `x-bili-locale-json` = `{"c_locale":{"language":"zh","script":"Hans"},"always_translate":false}`（URL 编码）
    - `x-bili-device-req-json` = `{"platform":"web","device":"pc","spmid":"333.788","mobi_app":"web_cn"}`（URL 编码）
  - 表单字段：`aid`、`multiply=1/2`、`select_like=0/1`、`cross_domain=true`、`from_spmid=`（空）、`spmid=333.788.0.0`、`statistics={"appId":100,"platform":5}`（URL 编码）、`eab_x=1`、`ramval=12`、`source=web_normal`、`ga=1`、`csrf`。
  - 通道：优先原生 `AndroidBridge.rawApiPost`（CookieManager 全量 Cookie + 桌面 UA + 完整视频页 Referer/Origin）；无桥时回退 WebView `postForm`（同样参数）。
  - 前置：发送前 `await activateBuvid3Once()` 兜底确保 buvid3 已激活（§2.6）。
  - 实测（2027-01-01，真机）：4 视频 × 1 币全部 `code=0`，含自绘 UI 端到端。
- **收藏 / 取消收藏**：`POST https://api.bilibili.com/x/v3/fav/resource/deal`，字段 `rid=aid`、`type=2`、`add_media_ids={收藏夹id}` 或 `del_media_ids={收藏夹id}`、`csrf`；收藏夹列表复用 §8.4 的 `fav/folder/created/list-all`。
- **已收藏查询**：`GET https://api.bilibili.com/x/v2/fav/video/favoured?aid={aid}&csid=0`（Cookie）→ `data.favoured`，用于已收藏视频的高亮标记。
- **状态回填（尽力而为）**：`GET /x/web-interface/archive/relation?aid=`（是否已赞）、`GET /x/web-interface/archive/coins?aid=`（是否已投币），返回非 0 时忽略。

---

## 9. 变更记录

| 日期 | 版本 | 说明 |
|---|---|---|
| 2026-12-31 | v0.1 | 首版：覆盖登录、推荐、视频、评论（含收齐树状 UI 相关评论接口）、视频弹幕、直播首页 / 播放 / 弹幕 WebSocket 及发送接口 |
| 2026-12-31 | v0.2 | 新增视频搜索（含筛选参数）、视频字幕 / AI 字幕接口、评论预取队列与退避约定；补充播放器手势的原生音量/窗口亮度桥接说明 |
| 2027-01-01 | v0.3 | 新增 §2.4~2.6 设备指纹自举（uuid / b_lsid / buvid_fp / bili_ticket）与 buvid3 激活 ExClimbWuzhi payload 全字段；投币接口补齐 gaia 必带参数（`x-bili-locale-json` / `x-bili-device-req-json` + body 扩展字段，-401「非法访问」根因）；已收藏查询接口；更新快速索引与未接入清单 |
