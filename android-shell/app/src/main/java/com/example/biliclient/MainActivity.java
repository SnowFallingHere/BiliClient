package com.example.biliclient;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.util.Log;
import android.util.TypedValue;
import android.view.Display;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;

import java.util.HashMap;
import java.util.Map;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {

    private static final String HOME_URL = "https://www.bilibili.com";
    // 伪装成桌面 Chrome：让 B 站返回桌面版页面，避免移动页的「App内打开」等引导弹窗；
    // 手机屏幕上的排版适配由 assets/adapt.js 注入处理
    private static final String DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/126.0.0.0 Safari/537.36";
    // 视频播放页：官方桌面页（带官方播放器与评论区）+ adapt-video.js 魔改排版
    private static final Pattern VIDEO_URL_PATTERN =
            Pattern.compile("^https?://(?:www\\.|m\\.)?bilibili\\.com/video/(BV[0-9A-Za-z]{10})(?:[/?#]|$)");

    private WebView webView;
    private FrameLayout root;
    // 原生首帧开屏层（图片 + LOGO 掠过动画），由 WebView 内 splashOverlay 接管后移除
    private SplashOverlayView splashOverlayView;
    private long splashLaunchAt = 0;

    // hdslb 图片专用客户端：以 no-store 转发，避免图片长期占用 WebView 磁盘 HTTP 缓存
    // 防御原则：拦截只在「确信能成功」时生效；任何异常/失败一律返回 null 回退 WebView 默认加载，绝不影响图片显示
    private okhttp3.OkHttpClient imageClient;
    private int imgInterceptFailStreak = 0;
    private static final int IMG_INTERCEPT_MAX_FAIL = 5;

    private WebResourceResponse interceptImageNoStore(String url) {
        // 连续失败达到阈值：本次会话彻底停用拦截，全部走默认加载
        if (imgInterceptFailStreak >= IMG_INTERCEPT_MAX_FAIL) return null;
        okhttp3.Response resp = null;
        try {
            synchronized (this) {
                if (imageClient == null) {
                    imageClient = new okhttp3.OkHttpClient.Builder()
                            .connectTimeout(8, java.util.concurrent.TimeUnit.SECONDS)
                            .readTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
                            .build();
                }
            }
            okhttp3.Request req = new okhttp3.Request.Builder()
                    .url(url)
                    .header("User-Agent", DESKTOP_UA)
                    .header("Referer", "https://www.bilibili.com/")
                    .build();
            resp = imageClient.newCall(req).execute();
            okhttp3.ResponseBody body = resp.body();
            // 非 2xx：不自己造错误响应，交给 WebView 原路径处理
            if (body == null || !resp.isSuccessful()) {
                if (body != null) body.close();
                imgInterceptFailStreak = 0;
                return null;
            }
            String mime = resp.header("Content-Type", "application/octet-stream");
            if (mime != null) {
                int sc = mime.indexOf(';');
                if (sc > 0) mime = mime.substring(0, sc).trim();
            }
            // HTTP/2 响应没有 reason phrase，空串会让 WebResourceResponse 抛异常
            String reason = resp.message();
            if (reason == null || reason.length() == 0) reason = "OK";
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store, no-cache, must-revalidate");
            headers.put("Pragma", "no-cache");
            headers.put("Access-Control-Allow-Origin", "*");
            imgInterceptFailStreak = 0;
            return new WebResourceResponse(mime, null, resp.code(), reason, headers, body.byteStream());
        } catch (Exception e) {
            imgInterceptFailStreak++;
            if (resp != null) {
                try { okhttp3internalClose(resp); } catch (Exception ignored) {}
            }
            return null;
        }
    }

    private static void okhttp3internalClose(okhttp3.Response r) {
        okhttp3.ResponseBody b = r.body();
        if (b != null) b.close();
    }

    // 扫码登录浮层
    private FrameLayout loginOverlay;
    private ImageView qrImageView;
    private TextView qrStatusText;
    private boolean polling = false;
    private int qrSession = 0;
    private String currentQrKey = null;

    // 登录态与账号信息
    private final Map<String, String> activeCookies = new HashMap<>();
    private boolean loggedIn = false;
    private String accountName = "";
    private String accountMid = "";
    private int accountCoins = -1;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService authExecutor = Executors.newSingleThreadExecutor();
    private String adaptScript;
    private String adaptVideoScript;
    private boolean localUiLoaded = false;

    // 媒体音量 / 窗口亮度（视频手势桥接）
    private AudioManager audioManager;
    private volatile float savedWindowBrightness = Float.NaN;
    private volatile boolean windowBrightnessOverridden = false;
    private volatile int currentBrightnessPercent = -1;
    // 后台播放：暂停 WebView 前询问 JS，若开启后台播放则保持媒体继续并持有短暂唤醒锁
    private boolean webViewPaused = false;
    private PowerManager.WakeLock backgroundWakeLock;
    private MediaProxyServer mediaProxyServer;

    // 高刷新率跟随提示（不改显示模式，只跟随系统当前刷新率）
    private boolean uiResumed = false;
    private DisplayManager displayManager;
    private DisplayManager.DisplayListener displayRefreshListener;

    // 网页文件选择（背景图本地图片）
    private static final int FILE_CHOOSER_REQ = 4321;
    private android.webkit.ValueCallback<android.net.Uri[]> filePathCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        splashLaunchAt = android.os.SystemClock.uptimeMillis();

        // 供 Chrome DevTools / chrome://inspect 调试 WebView 内容（仅 debug 构建开启，正式包关闭）
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        adaptScript = loadAsset("adapt.js");
        adaptVideoScript = loadAsset("adapt-video.js");

        root = new FrameLayout(this);
        // 与 CSS 深色背景 #0f1114 保持一致：避免 WebView 默认白底/夜间绿膜透出，导致页面背景偏绿
        root.setBackgroundColor(0xFF0F1114);
        webView = new WebView(this);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setBackgroundColor(0xFF0F1114);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // 原生开屏层压在 WebView 之上：第一帧就显示开屏图与 LOGO 动画，WebView 自己画好开屏后通知移除
        try {
            splashOverlayView = new SplashOverlayView(this, splashLaunchAt);
            root.addView(splashOverlayView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            mainHandler.postDelayed(() -> hideNativeSplash(), 6000);
        } catch (Exception e) {
            splashOverlayView = null;
        }

        setContentView(root);
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        // Android 13+ 通知运行时权限：后台播放常驻通知/锁屏控制需要
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1003);
                }
            } catch (Exception ignored) {
            }
        }
        try {
            displayManager = (DisplayManager) getSystemService(Context.DISPLAY_SERVICE);
            if (displayManager != null) {
                displayRefreshListener = new DisplayManager.DisplayListener() {
                    @Override
                    public void onDisplayAdded(int displayId) {
                    }

                    @Override
                    public void onDisplayRemoved(int displayId) {
                    }

                    @Override
                    public void onDisplayChanged(int displayId) {
                        syncRefreshHint();
                    }
                };
                displayManager.registerDisplayListener(displayRefreshListener, mainHandler);
            }
        } catch (Exception ignored) {
        }

        // 自绘 UI 通过原生桥触发扫码登录 / 账号管理
        webView.addJavascriptInterface(new AccountBridge(), "AndroidBridge");

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(DESKTOP_UA);
        // 自绘 UI 为移动端固定布局，关闭缩放避免误触放大
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        // 页面已自带 CSS 黑夜模式，关闭 WebView 算法自动暗色，避免它在页面上再叠一层偏绿的暗色膜
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
            try {
                settings.setAlgorithmicDarkeningAllowed(false);
            } catch (Throwable ignored) {
            }
        } else {
            try {
                settings.setForceDark(WebSettings.FORCE_DARK_OFF);
            } catch (Throwable ignored) {
            }
        }

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
                // 只接住 target=_blank / window.open 的视频链接；广告、活动等弹窗一律拦截不入主界面
                final WebView temp = new WebView(MainActivity.this);
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        String url = request.getUrl().toString();
                        if (isVideoUrl(url)) {
                            handleNavigation(webView, url);
                        }
                        temp.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<android.net.Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) {
                    try { filePathCallback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                filePathCallback = callback;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("image/*");
                    startActivityForResult(Intent.createChooser(intent, "选择图片"), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleNavigation(view, request.getUrl().toString());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                // 本地自绘 UI 的附属资源（hls.js 等）：https://bili.local/xxx -> assets/ui/xxx
                String url = request.getUrl().toString();
                final String prefix = "https://bili.local/";
                if (localUiLoaded && url.startsWith(prefix)) {
                    String path = url.substring(prefix.length());
                    int queryIndex = path.indexOf('?');
                    if (queryIndex >= 0) {
                        path = path.substring(0, queryIndex);
                    }
                    try {
                        InputStream in = getAssets().open("ui/" + path);
                        String mime = "application/octet-stream";
                        String encoding = null;
                        if (path.endsWith(".js")) {
                            mime = "application/javascript";
                            encoding = "UTF-8";
                        } else if (path.endsWith(".css")) {
                            mime = "text/css";
                            encoding = "UTF-8";
                        }
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Cache-Control", "no-cache, no-store, must-revalidate");
                        headers.put("Pragma", "no-cache");
                        headers.put("Expires", "0");
                        return new WebResourceResponse(mime, encoding, 200, "OK", headers, in);
                    } catch (IOException e) {
                        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
                    }
                }
                String imgHost = request.getUrl().getHost();
                if (imgHost != null && (imgHost.equals("hdslb.com") || imgHost.endsWith(".hdslb.com"))) {
                    return interceptImageNoStore(url);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (localUiLoaded) {
                    // 自绘 UI 页面不需要注入官方页面适配脚本
                    return;
                }
                // 视频页走魔改脚本（视频置顶 + 标题/标签 + 评论/推荐切换），其余页面走桌面适配
                String script = isVideoUrl(url) ? adaptVideoScript : adaptScript;
                if (script != null && !script.isEmpty()) {
                    view.evaluateJavascript(script, null);
                }
            }
        });

        // 恢复加密保存的登录 Cookie，并在加载页面前同步到 WebView
        Map<String, String> saved = CookieVault.load(this);
        if (!saved.isEmpty()) {
            activeCookies.putAll(saved);
            loggedIn = saved.containsKey("SESSDATA");
            BiliAuth.syncToWebView(saved);
        }

        // 自绘 UI（首页推荐流 + 视频播放页），数据/资源全部来自 B 站 API
        loadLocalUi();

        if (!saved.isEmpty()) {
            // 启动时校验登录态，处理 -101 失效
            validateStoredLogin(new HashMap<>(saved));
        } else {
            showLoginOverlay();
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private synchronized MediaProxyServer getMediaProxyServer() {
        if (mediaProxyServer == null) {
            try {
                mediaProxyServer = new MediaProxyServer(DESKTOP_UA);
            } catch (Exception e) {
                Log.w("BiliMediaProxy", "start failed: " + e.getMessage());
                mediaProxyServer = null;
            }
        }
        return mediaProxyServer;
    }

    /** 供本地自绘 UI 调用的原生账号入口 + 视频手势桥接 */
    private class AccountBridge {
        @android.webkit.JavascriptInterface
        public void openLogin() {
            runOnUiThread(() -> showLoginOverlay());
        }

        @android.webkit.JavascriptInterface
        public void openAccount() {
            runOnUiThread(() -> showAccountDialog());
        }

        @android.webkit.JavascriptInterface
        public int getVolumePercent() {
            return getMediaVolumePercent();
        }

        @android.webkit.JavascriptInterface
        public int setVolumePercent(int percent) {
            return setMediaVolumePercent(percent);
        }

        @android.webkit.JavascriptInterface
        public int getWindowBrightnessPercent() {
            return getWindowBrightnessPercentValue();
        }

        @android.webkit.JavascriptInterface
        public int setWindowBrightnessPercent(int percent) {
            int p = Math.max(0, Math.min(100, percent));
            applyWindowBrightnessValue(p);
            return p;
        }

        @android.webkit.JavascriptInterface
        public void restoreWindowBrightness() {
            restoreWindowBrightnessValue();
        }

        @android.webkit.JavascriptInterface
        public float getDisplayRefreshRate() {
            try {
                Display display = getCurrentDisplay();
                if (display != null && display.getMode() != null) {
                    return display.getMode().getRefreshRate();
                }
            } catch (Exception ignored) {
            }
            return 0f;
        }

        @android.webkit.JavascriptInterface
        public void startBackgroundAudio(String url, int positionMs, String title, String artist) {
            if (url == null || url.isEmpty()) return;
            MainActivity.this.startBackgroundAudio(url, positionMs, title, artist);
        }

        @android.webkit.JavascriptInterface
        public int stopBackgroundAudio() {
            return MainActivity.this.stopBackgroundAudio();
        }

        @android.webkit.JavascriptInterface
        public void armBackgroundAudio(String title, String artist) {
            PlaybackService.armAudio(MainActivity.this, title, artist);
        }

        @android.webkit.JavascriptInterface
        public void disarmBackgroundAudio() {
            PlaybackService.disarmAudio(MainActivity.this);
        }

        @android.webkit.JavascriptInterface
        public void copyText(String text) {
            if (text == null || text.isEmpty()) return;
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("BiliClient", text));
            } catch (Exception ignored) {
            }
        }

        @android.webkit.JavascriptInterface
        public void saveSplashImage(String dataUrl) {
            SplashOverlayView.saveImage(MainActivity.this, dataUrl);
            runOnUiThread(() -> {
                if (splashOverlayView != null) splashOverlayView.reloadConfig();
            });
        }

        @android.webkit.JavascriptInterface
        public void saveSplashLogo(String dataUrl, int logicalW, int logicalH) {
            SplashOverlayView.saveLogo(MainActivity.this, dataUrl, logicalW, logicalH);
            runOnUiThread(() -> {
                if (splashOverlayView != null) splashOverlayView.reloadConfig();
            });
        }

        @android.webkit.JavascriptInterface
        public void saveSplashConfig(String json) {
            SplashOverlayView.saveConfig(MainActivity.this, json);
            runOnUiThread(() -> {
                if (splashOverlayView != null) splashOverlayView.reloadConfig();
            });
        }

        @android.webkit.JavascriptInterface
        public int getLaunchElapsedMs() {
            try {
                if (splashLaunchAt <= 0) return 0;
                long d = android.os.SystemClock.uptimeMillis() - splashLaunchAt;
                if (d < 0) d = 0;
                if (d > 60000) d = 60000;
                return (int) d;
            } catch (Exception e) {
                return 0;
            }
        }

        @android.webkit.JavascriptInterface
        public void hideNativeSplash() {
            runOnUiThread(() -> MainActivity.this.hideNativeSplash());
        }

        @android.webkit.JavascriptInterface
        public String readAsset(String path) {
            try {
                if (path == null || path.isEmpty()) return "";
                return loadAsset("ui/" + path);
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public String listExternalPlugins() {
            try {
                return PluginStore.list(MainActivity.this);
            } catch (Exception e) {
                return "[]";
            }
        }

        @android.webkit.JavascriptInterface
        public String readExternalPlugin(String fileName) {
            try {
                return PluginStore.read(MainActivity.this, fileName);
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public long getCacheSizeBytes() {
            try {
                long size = dirSizeBytes(getCacheDir());
                return size;
            } catch (Exception e) {
                return 0;
            }
        }

        @android.webkit.JavascriptInterface
        public void clearCache() {
            try {
                runOnUiThread(() -> {
                    try { if (webView != null) webView.clearCache(true); } catch (Exception ignored) {}
                });
                deleteChildren(getCacheDir());
            } catch (Exception ignored) {}
        }

        @android.webkit.JavascriptInterface
        public String proxyMediaUrl(String url) {
            try {
                MediaProxyServer server = getMediaProxyServer();
                if (server == null) return "";
                String out = server.registerMediaUrl(url);
                return out == null ? "" : out;
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public String proxyMediaUrls(String urlsJson) {
            try {
                MediaProxyServer server = getMediaProxyServer();
                if (server == null) return "";
                java.util.ArrayList<String> urls = new java.util.ArrayList<>();
                org.json.JSONArray arr = new org.json.JSONArray(urlsJson);
                for (int i = 0; i < arr.length(); i++) {
                    String u = arr.optString(i, "");
                    if (!u.isEmpty()) urls.add(u);
                }
                String out = server.registerMediaUrls(urls);
                return out == null ? "" : out;
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public String prefetchMediaStart(String urlsJson, int maxBytes) {
            try {
                MediaProxyServer server = getMediaProxyServer();
                if (server == null) return "";
                java.util.ArrayList<String> urls = new java.util.ArrayList<>();
                org.json.JSONArray arr = new org.json.JSONArray(urlsJson);
                for (int i = 0; i < arr.length(); i++) {
                    String u = arr.optString(i, "");
                    if (!u.isEmpty()) urls.add(u);
                }
                String out = server.prefetchMediaStart(urls, maxBytes);
                return out == null ? "" : out;
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public String proxyHlsUrl(String url) {
            try {
                MediaProxyServer server = getMediaProxyServer();
                if (server == null) return "";
                String out = server.registerHlsUrl(url);
                return out == null ? "" : out;
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public void releaseMediaProxy(String proxyUrl) {
            try {
                MediaProxyServer server = mediaProxyServer;
                if (server != null) server.releaseProxyUrl(proxyUrl);
            } catch (Exception ignored) {}
        }

        @android.webkit.JavascriptInterface
        public String getMediaProxyStats() {
            try {
                MediaProxyServer server = mediaProxyServer;
                return server == null ? "{}" : server.statsJson();
            } catch (Exception e) {
                return "{}";
            }
        }

        /**
         * 原生 API POST 通道：仅用于被浏览器端风控拦截的写操作（如投币）。
         * Cookie 取自 WebView CookieManager（与页面登录态一致），UA 与 Referer 可完整指定。
         * 返回原始 JSON 字符串，失败时返回 {"code":-1,"message":"..."}。
         */
        @android.webkit.JavascriptInterface
        public String rawApiPost(String url, String body, String referer) {
            try {
                if (url == null || !url.startsWith("https://api.bilibili.com/")
                        && !url.startsWith("https://api.live.bilibili.com/")) {
                    return "{\"code\":-1,\"message\":\"illegal url\"}";
                }
                String cookie = android.webkit.CookieManager.getInstance().getCookie(url);
                okhttp3.Request.Builder rb = new okhttp3.Request.Builder().url(url)
                        .header("User-Agent", DESKTOP_UA)
                        .header("Referer", referer == null || referer.length() == 0 ? "https://www.bilibili.com/" : referer)
                        .header("Origin", "https://www.bilibili.com")
                        .header("Accept", "application/json, text/plain, */*")
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .post(okhttp3.RequestBody.create(
                                body == null ? "" : body,
                                okhttp3.MediaType.parse("application/x-www-form-urlencoded")));
                if (cookie != null && cookie.length() > 0) rb.header("Cookie", cookie);
                okhttp3.Response resp = imageClient.newCall(rb.build()).execute();
                String text = resp.body() == null ? "" : resp.body().string();
                resp.close();
                return text;
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "native error" : e.getMessage()
                        .replace("\\", "\\\\").replace("\"", "\\\"");
                return "{\"code\":-1,\"message\":\"" + msg + "\"}";
            }
        }

        @android.webkit.JavascriptInterface
        public void downloadImage(final String url, final String filename) {
            if (url == null || url.trim().isEmpty()) {
                notifyImageDownload(false, "图片地址为空");
                return;
            }
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    String fixed = url.trim();
                    if (fixed.startsWith("//")) fixed = "https:" + fixed;
                    if (!fixed.startsWith("http://") && !fixed.startsWith("https://")) {
                        throw new IOException("不支持的图片地址");
                    }
                    URL u = new URL(fixed);
                    conn = (HttpURLConnection) u.openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(20000);
                    conn.setInstanceFollowRedirects(true);
                    conn.setRequestProperty("User-Agent", DESKTOP_UA);
                    conn.setRequestProperty("Referer", "https://www.bilibili.com/");
                    conn.connect();
                    int code = conn.getResponseCode();
                    if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
                    String mime = conn.getContentType();
                    if (mime != null) {
                        int semi = mime.indexOf(';');
                        if (semi >= 0) mime = mime.substring(0, semi);
                        mime = mime.trim();
                    }
                    if (mime == null || !mime.startsWith("image/")) {
                        String lower = fixed.toLowerCase();
                        if (lower.contains(".png")) mime = "image/png";
                        else if (lower.contains(".webp")) mime = "image/webp";
                        else if (lower.contains(".gif")) mime = "image/gif";
                        else mime = "image/jpeg";
                    }
                    String safeName = filename == null ? "" : filename.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1F]", "_").trim();
                    if (safeName.isEmpty()) safeName = "bili_comment_" + System.currentTimeMillis();
                    if (!safeName.contains(".")) {
                        if ("image/png".equals(mime)) safeName += ".png";
                        else if ("image/webp".equals(mime)) safeName += ".webp";
                        else if ("image/gif".equals(mime)) safeName += ".gif";
                        else safeName += ".jpg";
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Images.Media.MIME_TYPE, mime);
                        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/BiliClient");
                        values.put(MediaStore.Images.Media.IS_PENDING, 1);
                        Uri uri = MainActivity.this.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                        if (uri == null) throw new IOException("无法创建相册文件");
                        try (InputStream is = conn.getInputStream(); OutputStream os = MainActivity.this.getContentResolver().openOutputStream(uri)) {
                            if (os == null) throw new IOException("无法写入相册");
                            byte[] buf = new byte[8192];
                            int n;
                            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
                            os.flush();
                        }
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.Images.Media.IS_PENDING, 0);
                        MainActivity.this.getContentResolver().update(uri, done, null, null);
                        notifyImageDownload(true, "原图已保存到相册/Pictures/BiliClient");
                    } else {
                        File dir = MainActivity.this.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                        if (dir == null) dir = new File(MainActivity.this.getFilesDir(), "Pictures");
                        if (!dir.exists()) dir.mkdirs();
                        File outFile = new File(dir, safeName);
                        try (InputStream is = conn.getInputStream(); OutputStream os = new FileOutputStream(outFile)) {
                            byte[] buf = new byte[8192];
                            int n;
                            while ((n = is.read(buf)) > 0) os.write(buf, 0, n);
                            os.flush();
                        }
                        android.media.MediaScannerConnection.scanFile(MainActivity.this, new String[]{outFile.getAbsolutePath()}, new String[]{mime}, null);
                        notifyImageDownload(true, "原图已保存：" + outFile.getAbsolutePath());
                    }
                } catch (Exception e) {
                    notifyImageDownload(false, "下载失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
            }).start();
        }
    }

    private void notifyImageDownload(boolean ok, String msg) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__onImageDownloadResult&&window.__onImageDownloadResult("
                    + (ok ? "true" : "false") + "," + JSONObject.quote(msg) + ")";
            try { webView.evaluateJavascript(js, null); } catch (Exception ignored) {}
        });
    }

    private long dirSizeBytes(java.io.File dir) {
        if (dir == null || !dir.exists()) return 0;
        long total = 0;
        java.io.File[] files = dir.listFiles();
        if (files == null) return 0;
        for (java.io.File f : files) {
            if (f == null) continue;
            if (f.isDirectory()) total += dirSizeBytes(f);
            else total += f.length();
        }
        return total;
    }

    private void deleteChildren(java.io.File dir) {
        if (dir == null || !dir.exists()) return;
        java.io.File[] files = dir.listFiles();
        if (files == null) return;
        for (java.io.File f : files) {
            if (f == null) continue;
            try {
                if (f.isDirectory()) {
                    deleteChildren(f);
                    f.delete();
                } else {
                    f.delete();
                }
            } catch (Exception ignored) {}
        }
    }

    private Display getCurrentDisplay() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Display d = getDisplay();
                if (d != null) return d;
            }
            return getWindowManager().getDefaultDisplay();
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 高刷新率跟随：非省电且前台时，取屏幕支持的最高刷新率请求给窗口，
     * 避免系统自适应留在 60Hz、WebView 被钉在 60Hz；退后台/省电时恢复系统默认。
     */
    private void syncRefreshHint() {
        try {
            boolean powerSave = false;
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) powerSave = pm.isPowerSaveMode();
            float best = 0f;
            Display display = getCurrentDisplay();
            if (display != null) {
                try {
                    Display.Mode[] modes = display.getSupportedModes();
                    if (modes != null) {
                        for (Display.Mode mode : modes) {
                            if (mode != null && mode.getRefreshRate() > best) best = mode.getRefreshRate();
                        }
                    }
                } catch (Exception ignored) {
                }
                if (display.getMode() != null) {
                    best = Math.max(best, display.getMode().getRefreshRate());
                }
            }
            float target = (uiResumed && !powerSave && best > 60.5f) ? best : 0f;
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            if (Math.abs(lp.preferredRefreshRate - target) < 0.05f) return;
            lp.preferredRefreshRate = target;
            getWindow().setAttributes(lp);
        } catch (Exception ignored) {
        }
    }

    // ---------------- 媒体音量 / 窗口亮度（供视频手势桥接） ----------------

    private int getMediaVolumePercent() {
        try {
            AudioManager am = audioManager != null ? audioManager : (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return 0;
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return 0;
            return Math.round(cur * 100f / max);
        } catch (Exception e) {
            return 0;
        }
    }

    private int setMediaVolumePercent(int percent) {
        try {
            percent = Math.max(0, Math.min(100, percent));
            AudioManager am = audioManager != null ? audioManager : (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return percent;
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return 0;
            int idx = Math.round(max * percent / 100f);
            am.setStreamVolume(AudioManager.STREAM_MUSIC, idx, 0);
            return Math.round(idx * 100f / max);
        } catch (Exception e) {
            return percent;
        }
    }

    private int readSystemBrightnessPercent() {
        try {
            int v = android.provider.Settings.System.getInt(
                    getContentResolver(), android.provider.Settings.System.SCREEN_BRIGHTNESS, 128);
            return Math.max(0, Math.min(100, Math.round(v * 100f / 255f)));
        } catch (Exception e) {
            return 50;
        }
    }

    private int getWindowBrightnessPercentValue() {
        if (windowBrightnessOverridden) {
            return currentBrightnessPercent >= 0 ? currentBrightnessPercent : 50;
        }
        return readSystemBrightnessPercent();
    }

    private void applyWindowBrightnessValue(int percent) {
        percent = Math.max(0, Math.min(100, percent));
        currentBrightnessPercent = percent;
        final float value = 0.01f + (percent / 100f) * 0.99f;
        runOnUiThread(() -> {
            try {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                if (!windowBrightnessOverridden) {
                    savedWindowBrightness = lp.screenBrightness;
                }
                windowBrightnessOverridden = true;
                lp.screenBrightness = value;
                getWindow().setAttributes(lp);
            } catch (Exception ignored) {
            }
        });
    }

    private void restoreWindowBrightnessValue() {
        if (!windowBrightnessOverridden) return;
        final float restore = Float.isNaN(savedWindowBrightness)
                ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : savedWindowBrightness;
        runOnUiThread(() -> {
            try {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.screenBrightness = restore;
                getWindow().setAttributes(lp);
            } catch (Exception ignored) {
            }
        });
        windowBrightnessOverridden = false;
        currentBrightnessPercent = -1;
        savedWindowBrightness = Float.NaN;
    }

    // ---------------- 页面路由与 UA 切换 ----------------

    private boolean isVideoUrl(String url) {
        return url != null && VIDEO_URL_PATTERN.matcher(url).find();
    }

    private String toDesktopVideoUrl(String url) {
        Matcher matcher = VIDEO_URL_PATTERN.matcher(url);
        if (!matcher.find()) {
            return url;
        }
        String bvid = matcher.group(1);
        int queryIndex = url.indexOf('?');
        String query = queryIndex >= 0 ? url.substring(queryIndex) : "";
        return "https://www.bilibili.com/video/" + bvid + query;
    }

    private String desktopizeUrl(String url) {
        if (url.startsWith("https://m.bilibili.com/")) {
            return "https://www.bilibili.com/" + url.substring("https://m.bilibili.com/".length());
        }
        if (url.startsWith("http://m.bilibili.com/")) {
            return "https://www.bilibili.com/" + url.substring("http://m.bilibili.com/".length());
        }
        return url;
    }

    /**
     * 统一路由：全程桌面 UA；视频页统一到 www.bilibili.com/video/BVxxx（官方桌面视频页，带官方播放器和评论区），
     * m 站的页面地址还原回 www。
     */
    private boolean handleNavigation(WebView view, String url) {
        if (!(url.startsWith("http://") || url.startsWith("https://"))) {
            // 自定义 scheme 直接拦截
            return true;
        }
        localUiLoaded = false;
        if (isVideoUrl(url)) {
            String desktopUrl = toDesktopVideoUrl(url);
            if (!desktopUrl.equals(url)) {
                view.loadUrl(desktopUrl);
                return true;
            }
            return false;
        }
        String desktopUrl = desktopizeUrl(url);
        if (!desktopUrl.equals(url)) {
            view.loadUrl(desktopUrl);
            return true;
        }
        return false;
    }

    private String loadAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = in.read(buffer)) > 0) {
                out.write(buffer, 0, count);
            }
            return out.toString("UTF-8");
        } catch (IOException e) {
            Log.w("MainActivity", "load asset failed: " + name, e);
            return null;
        }
    }

    private void loadLocalUi() {
        String html = loadAsset("ui/index.html");
        if (html == null || html.isEmpty()) {
            localUiLoaded = false;
            webView.loadUrl(HOME_URL);
            return;
        }
        localUiLoaded = true;
        // baseUrl 设为 B 站主域：页面 origin 与官方一致，fetch api.bilibili.com 可带 Cookie 且不被 CORS 拦截
        webView.loadDataWithBaseURL("https://www.bilibili.com/", html, "text/html", "utf-8", null);
    }

    private void refreshWebUi() {
        if (webView == null) {
            return;
        }
        if (localUiLoaded) {
            loadLocalUi();
        } else {
            webView.reload();
        }
    }

    // ---------------- 扫码登录浮层 ----------------

    private void ensureOverlay() {
        if (loginOverlay != null) {
            return;
        }
        loginOverlay = new FrameLayout(this);
        loginOverlay.setBackgroundColor(0xCC000000);
        loginOverlay.setClickable(true);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int padding = dp(20);
        card.setPadding(padding, padding, padding, padding);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(0xFFFFFFFF);
        cardBg.setCornerRadius(dp(16));
        card.setBackground(cardBg);

        TextView title = new TextView(this);
        title.setText("扫码登录");
        title.setTextSize(18);
        title.setTextColor(0xFF222222);
        title.setTypeface(null, Typeface.BOLD);
        card.addView(title, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        qrImageView = new ImageView(this);
        qrImageView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int qrSize = dp(260);
        LinearLayout.LayoutParams qrLp = new LinearLayout.LayoutParams(qrSize, qrSize);
        qrLp.topMargin = dp(14);
        card.addView(qrImageView, qrLp);

        qrStatusText = new TextView(this);
        qrStatusText.setTextSize(13);
        qrStatusText.setTextColor(0xFF666666);
        qrStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(qrSize, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusLp.topMargin = dp(10);
        card.addView(qrStatusText, statusLp);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        Button refreshButton = new Button(this);
        refreshButton.setText("刷新二维码");
        refreshButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        refreshButton.setAllCaps(false);
        refreshButton.setOnClickListener(v -> startQrSession());
        Button skipButton = new Button(this);
        skipButton.setText("暂不登录");
        skipButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        skipButton.setAllCaps(false);
        skipButton.setOnClickListener(v -> hideLoginOverlay());
        buttons.addView(refreshButton, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        buttons.addView(skipButton, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams buttonsLp = new LinearLayout.LayoutParams(
                dp(280), ViewGroup.LayoutParams.WRAP_CONTENT);
        buttonsLp.topMargin = dp(6);
        card.addView(buttons, buttonsLp);

        FrameLayout.LayoutParams cardLp =
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        loginOverlay.addView(card, cardLp);

        root.addView(loginOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showLoginOverlay() {
        ensureOverlay();
        loginOverlay.setVisibility(View.VISIBLE);
        startQrSession();
    }

    private void hideLoginOverlay() {
        polling = false;
        qrSession++;
        if (loginOverlay != null) {
            loginOverlay.setVisibility(View.GONE);
        }
    }

    /** 申请新二维码并开始轮询 */
    private void startQrSession() {
        if (loginOverlay == null) {
            return;
        }
        polling = true;
        currentQrKey = null;
        qrImageView.setImageDrawable(null);
        qrStatusText.setText("正在获取二维码…");
        final int session = ++qrSession;

        authExecutor.execute(() -> {
            try {
                BiliAuth.Response res = BiliAuth.qrGenerate();
                JSONObject json = res.json();
                JSONObject data = json.optJSONObject("data");
                if (json.optInt("code", -1) != 0 || data == null) {
                    throw new IllegalStateException(json.optString("message", "生成二维码失败"));
                }
                final String url = data.optString("url");
                final String qrKey = data.optString("qrcode_key");
                final Bitmap bitmap = BiliAuth.encodeQr(url, 600);
                mainHandler.post(() -> {
                    if (session != qrSession || !polling) {
                        return;
                    }
                    currentQrKey = qrKey;
                    qrImageView.setImageBitmap(bitmap);
                    qrStatusText.setText("请使用 B站 手机客户端扫码登录");
                    schedulePoll(session, 2000);
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        qrStatusText.setText("获取二维码失败：" + e.getMessage() + "，请点击刷新");
                    }
                });
            }
        });
    }

    private void schedulePoll(int session, long delayMs) {
        mainHandler.postDelayed(() -> {
            if (session != qrSession || !polling || loginOverlay == null
                    || loginOverlay.getVisibility() != View.VISIBLE) {
                return;
            }
            final String qrKey = currentQrKey;
            if (qrKey == null) {
                return;
            }
            authExecutor.execute(() -> handlePollResult(session, qrKey));
        }, delayMs);
    }

    private void handlePollResult(int session, String qrKey) {
        try {
            BiliAuth.Response res = BiliAuth.qrPoll(qrKey);
            JSONObject json = res.json();
            JSONObject data = json.optJSONObject("data");
            int outerCode = json.optInt("code", -1);
            int status = data != null ? data.optInt("code", -1) : -1;

            if (outerCode != 0) {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        qrStatusText.setText("轮询失败：" + json.optString("message") + "，正在重试…");
                        schedulePoll(session, 2500);
                    }
                });
                return;
            }
            if (status == 86101) {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        qrStatusText.setText("请使用 B站 手机客户端扫码登录");
                        schedulePoll(session, 2000);
                    }
                });
            } else if (status == 86090) {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        qrStatusText.setText("已扫码，请在手机上确认登录");
                        schedulePoll(session, 2000);
                    }
                });
            } else if (status == 86038) {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        polling = false;
                        qrStatusText.setText("二维码已过期，请点击「刷新二维码」");
                    }
                });
            } else if (status == 0) {
                finishQrLogin(session, res);
            } else {
                mainHandler.post(() -> {
                    if (session == qrSession) {
                        schedulePoll(session, 2000);
                    }
                });
            }
        } catch (Exception e) {
            mainHandler.post(() -> {
                if (session == qrSession) {
                    qrStatusText.setText("网络异常，正在重试…");
                    schedulePoll(session, 2500);
                }
            });
        }
    }

    private void finishQrLogin(int session, BiliAuth.Response pollResponse) {
        Map<String, String> cookies = BiliAuth.extractLoginCookies(pollResponse);
        if (!cookies.containsKey("SESSDATA") || !cookies.containsKey("bili_jct")) {
            mainHandler.post(() -> {
                if (session == qrSession) {
                    qrStatusText.setText("登录返回缺少 Cookie，请点击刷新重试");
                }
            });
            return;
        }

        // 持久化（Keystore 加密）+ 同步到 WebView
        CookieVault.save(this, cookies);
        BiliAuth.syncToWebView(cookies);

        // 拉取个人空间信息
        JSONObject navData = null;
        try {
            navData = BiliAuth.nav(cookies).json().optJSONObject("data");
        } catch (Exception ignored) {
            // 登录已成功，用户信息稍后可从面板重新查看
        }
        final JSONObject userInfo = navData;
        mainHandler.post(() -> {
            if (session != qrSession) {
                return;
            }
            polling = false;
            activeCookies.clear();
            activeCookies.putAll(cookies);
            applyAccountInfo(userInfo);
            if (!loggedIn) {
                // nav 没拿到时至少标记为已登录，Cookie 已写入
                loggedIn = true;
            }
            hideLoginOverlay();
            refreshWebUi();
            String tip = loggedIn
                    ? "登录成功：" + (accountName.isEmpty() ? "已登录" : accountName)
                    : "登录成功";
            Toast.makeText(MainActivity.this, tip, Toast.LENGTH_SHORT).show();
        });
    }

    private void applyAccountInfo(JSONObject data) {
        if (data == null) {
            return;
        }
        if (data.has("isLogin")) {
            loggedIn = data.optBoolean("isLogin", false);
        }
        if (!data.optString("uname", "").isEmpty()) {
            accountName = data.optString("uname");
        }
        long mid = data.optLong("mid", 0);
        if (mid > 0) {
            accountMid = String.valueOf(mid);
        }
        if (data.has("money")) {
            accountCoins = data.optInt("money", -1);
        }
    }

    // ---------------- 登录态校验 / 账号面板 ----------------

    private void validateStoredLogin(Map<String, String> cookies) {
        authExecutor.execute(() -> {
            try {
                JSONObject nav = BiliAuth.nav(cookies).json();
                int code = nav.optInt("code", -1);
                final JSONObject data = nav.optJSONObject("data");
                if (code == 0 && data != null && data.optBoolean("isLogin", false)) {
                    mainHandler.post(() -> applyAccountInfo(data));
                } else if (code == -101) {
                    // 登录态失效：清掉本地与 WebView 中的登录 Cookie，重新扫码
                    CookieVault.clear(this);
                    BiliAuth.clearFromWebView(cookies);
                    mainHandler.post(() -> {
                        activeCookies.clear();
                        loggedIn = false;
                        accountName = "";
                        accountMid = "";
                        accountCoins = -1;
                        Toast.makeText(this, "登录已失效，请重新扫码登录", Toast.LENGTH_SHORT).show();
                        showLoginOverlay();
                    });
                }
            } catch (Exception ignored) {
                // 网络异常时保留本地登录态，下次启动/重新扫码即可恢复校验
            }
        });
    }

    private void showAccountDialog() {
        AlertDialog.Builder builder = new AlertDialog.Builder(this);
        builder.setTitle("账号");
        if (loggedIn) {
            StringBuilder message = new StringBuilder();
            message.append("用户名：").append(accountName.isEmpty() ? "（未获取）" : accountName).append('\n');
            message.append("UID：").append(accountMid.isEmpty() ? "（未获取）" : accountMid);
            if (accountCoins >= 0) {
                message.append('\n').append("硬币：").append(accountCoins);
            }
            builder.setMessage(message.toString());
            builder.setPositiveButton("退出登录", (dialog, which) -> logout());
            builder.setNeutralButton("重新扫码", (dialog, which) -> showLoginOverlay());
            builder.setNegativeButton("关闭", null);
        } else {
            builder.setMessage("未登录");
            builder.setPositiveButton("扫码登录", (dialog, which) -> showLoginOverlay());
            builder.setNegativeButton("关闭", null);
        }
        builder.show();
    }

    private void logout() {
        Map<String, String> cookies = new HashMap<>(activeCookies);
        if (cookies.isEmpty()) {
            // 兜底：至少清掉常用登录 Cookie
            for (String name : new String[]{"SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"}) {
                cookies.put(name, "");
            }
        }
        CookieVault.clear(this);
        BiliAuth.clearFromWebView(cookies);
        activeCookies.clear();
        loggedIn = false;
        accountName = "";
        accountMid = "";
        accountCoins = -1;
        refreshWebUi();
        Toast.makeText(this, "已退出登录", Toast.LENGTH_SHORT).show();
    }

    // ---------------- Activity 生命周期 ----------------

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    private void acquireBackgroundWakeLock() {
        try {
            if (backgroundWakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm == null) return;
                backgroundWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BiliClient:bgplay");
                backgroundWakeLock.setReferenceCounted(false);
            }
            if (!backgroundWakeLock.isHeld()) backgroundWakeLock.acquire();
        } catch (Exception ignored) {
        }
    }

    private void releaseBackgroundWakeLock() {
        try {
            if (backgroundWakeLock != null && backgroundWakeLock.isHeld()) backgroundWakeLock.release();
        } catch (Exception ignored) {
        }
    }

    private void hideNativeSplash() {
        SplashOverlayView v = splashOverlayView;
        if (v == null) return;
        splashOverlayView = null;
        try {
            if (root != null) root.removeView(v);
        } catch (Exception ignored) {
        }
    }

    // 后台播放音频：WebView 退后台会自动暂停 <video>，
    // 改用前台服务（PlaybackService）播放同一路音频流，避免锁屏/后台被系统冻结或清理
    private void startBackgroundAudio(final String url, final int positionMs, final String title, final String artist) {
        PlaybackService.startAudio(this, url, positionMs, title, artist);
    }

    private int stopBackgroundAudio() {
        int pos = PlaybackService.stopAndGetPosition(this);
        releaseBackgroundWakeLock();
        return pos;
    }

    @Override
    protected void onPause() {
        super.onPause();
        uiResumed = false;
        restoreWindowBrightnessValue();
        syncRefreshHint();
        if (webView != null) {
            if (localUiLoaded) {
                final WebView wv = webView;
                wv.evaluateJavascript("window.__onHostPause && window.__onHostPause('host')", null);
                wv.evaluateJavascript(
                        "(function(){try{return !!(window.__shouldKeepBackgroundPlay && window.__shouldKeepBackgroundPlay());}catch(e){return false;}})()",
                        value -> {
                            if (uiResumed) return;
                            if ("true".equals(value)) {
                                acquireBackgroundWakeLock();
                            } else {
                                webViewPaused = true;
                                wv.onPause();
                            }
                        });
            } else {
                webViewPaused = true;
                webView.onPause();
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        uiResumed = true;
        releaseBackgroundWakeLock();
        if (webView != null && webViewPaused) {
            webViewPaused = false;
            webView.onResume();
        }
        syncRefreshHint();
        if (localUiLoaded && webView != null) {
            webView.evaluateJavascript("window.__onHostResume && window.__onHostResume('host')", null);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (loginOverlay != null && loginOverlay.getVisibility() == View.VISIBLE) {
            hideLoginOverlay();
            return;
        }
        if (localUiLoaded && webView != null) {
            // 先让自绘 UI 处理返回（关闭视频页），未处理再退出
            webView.evaluateJavascript(
                    "(function(){try{return !!(window.__handleBack && window.__handleBack());}catch(e){return false;}})()",
                    value -> {
                        if (!"true".equals(value)) {
                            exitByBack();
                        }
                    });
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @SuppressWarnings("deprecation")
    private void exitByBack() {
        super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ) {
            if (filePathCallback != null) {
                android.net.Uri[] result = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    result = new android.net.Uri[]{ data.getData() };
                }
                try { filePathCallback.onReceiveValue(result); } catch (Exception ignored) {}
                filePathCallback = null;
            }
        }
    }

    @Override
    protected void onDestroy() {
        polling = false;
        uiResumed = false;
        stopBackgroundAudio();
        releaseBackgroundWakeLock();
        restoreWindowBrightnessValue();
        syncRefreshHint();
        try {
            if (displayManager != null && displayRefreshListener != null) {
                displayManager.unregisterDisplayListener(displayRefreshListener);
            }
        } catch (Exception ignored) {
        }
        mainHandler.removeCallbacksAndMessages(null);
        synchronized (this) {
            if (mediaProxyServer != null) {
                mediaProxyServer.shutdown();
                mediaProxyServer = null;
            }
        }
        authExecutor.shutdownNow();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
