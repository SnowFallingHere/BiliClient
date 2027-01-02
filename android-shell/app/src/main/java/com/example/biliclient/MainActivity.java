package com.example.biliclient;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.pm.ActivityInfo;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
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
import android.provider.Settings;
import android.text.InputType;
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
import android.widget.EditText;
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
    // GitHub 更新包下载与安装
    private volatile boolean updateDownloading = false;
    private Uri pendingInstallUri = null;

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

    private void updateDownloadStatusToJs(final String status, final String detail) {
        try {
            if (webView == null) return;
            String safeDetail = detail == null ? "" : detail.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ").replace("\r", " ");
            final String js = "window.__onUpdateDownloadStatus && window.__onUpdateDownloadStatus('" + status + "','" + safeDetail + "')";
            webView.post(() -> {
                try {
                    WebView wv = webView;
                    if (wv != null) {
                        wv.evaluateJavascript(js, null);
                    }
                } catch (Exception ignored) {
                }
            });
        } catch (Exception ignored) {
        }
    }

    private void startUpdateApkDownload(final String url, final String fileName, final String fallbackFolderUrl, final String fallbackPwd) {
        if (updateDownloading) {
            updateDownloadStatusToJs("downloading", "");
            try { Toast.makeText(MainActivity.this, "更新包正在下载中", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
            return;
        }
        updateDownloading = true;
        updateDownloadStatusToJs("downloading", "");
        try { Toast.makeText(MainActivity.this, "已开始下载更新包，完成后自动调起安装", Toast.LENGTH_LONG).show(); } catch (Exception ignored) {}
        new Thread(() -> downloadUpdateApkFromDirect(url, null, fallbackFolderUrl, fallbackPwd)).start();
    }

    /** 蓝奏云主下载源：解析分享页直链后下载；解析或下载失败时自动切到 fallbackUrl（GitHub 备用直链）。 */
    private void startLanzouUpdateDownload(final String filePageUrl, final String fallbackUrl) {
        if (updateDownloading) {
            updateDownloadStatusToJs("downloading", "");
            try { Toast.makeText(MainActivity.this, "更新包正在下载中", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
            return;
        }
        updateDownloading = true;
        updateDownloadStatusToJs("downloading", "");
        try { Toast.makeText(MainActivity.this, "正在解析蓝奏云更新包…", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
        new Thread(() -> {
            try {
                String direct = LanzouUpdater.resolveDirectUrl(filePageUrl);
                if (direct == null || direct.isEmpty()) throw new IOException("未解析到下载地址");
                Log.i("BiliUpdate", "lanzou direct: " + direct.substring(0, Math.min(90, direct.length())));
                downloadUpdateApkFromDirect(direct, fallbackUrl, null, null);
            } catch (Exception e) {
                final String reason = e.getMessage() == null ? "蓝奏云解析失败" : e.getMessage();
                if (fallbackUrl != null && fallbackUrl.startsWith("https://")) {
                    Log.i("BiliUpdate", "lanzou resolve failed (" + reason + "), trying direct fallback");
                    updateDownloadStatusToJs("downloading", "");
                    mainHandler.post(() -> {
                        try { Toast.makeText(MainActivity.this, "蓝奏云解析失败，正在切换备用源…", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
                    });
                    downloadUpdateApkFromDirect(fallbackUrl, null, null, null);
                    return;
                }
                updateDownloading = false;
                updateDownloadStatusToJs("failed", reason);
                mainHandler.post(() -> {
                    try { Toast.makeText(MainActivity.this, "更新包解析失败：" + reason, Toast.LENGTH_LONG).show(); } catch (Exception ignored) {}
                });
            }
        }).start();
    }

    private void downloadUpdateApkFromDirect(final String url, final String fallbackUrl, final String fallbackFolderUrl, final String fallbackPwd) {
        okhttp3.Response lastResp = null;
        File tmp = null;
        try {
            String currentUrl = url == null ? "" : url.trim();
            if (!currentUrl.startsWith("http://") && !currentUrl.startsWith("https://")) {
                throw new IOException("下载地址无效");
            }
            File target = UpdateApkProvider.getUpdateFile(MainActivity.this);
            File dir = target.getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            tmp = new File(dir, target.getName() + ".part");
            // 主源（GitHub）在国内可能连不上/很慢：超时别拖太久，尽快切换到蓝奏云备用源
            okhttp3.OkHttpClient client = new okhttp3.OkHttpClient.Builder()
                    .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
                    .readTimeout(25, java.util.concurrent.TimeUnit.SECONDS)
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .build();
            boolean gotApk = false;
            for (int attempt = 0; attempt < 2 && !gotApk; attempt++) {
                okhttp3.Request req = new okhttp3.Request.Builder().url(currentUrl)
                        .header("User-Agent", DESKTOP_UA)
                        .header("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*")
                        // 关键：带上 Accept-Language 才会被蓝奏云当作真实浏览器直接 302 到 APK；缺省会被拦到“验证并下载”页
                        .header("Accept-Language", "zh-CN,zh;q=0.9")
                        .header("Referer", "https://wwauf.lanzouw.com/")
                        .build();
                okhttp3.Response resp = client.newCall(req).execute();
                lastResp = resp;
                if (!resp.isSuccessful()) throw new IOException("HTTP " + resp.code());
                okhttp3.ResponseBody body = resp.body();
                if (body == null) throw new IOException("下载内容为空");
                byte[] head = new byte[4];
                int headLen = 0;
                long total = 0;
                try (InputStream is = body.byteStream(); FileOutputStream os = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = is.read(buf)) > 0) {
                        if (headLen < 4) {
                            int take = Math.min(4 - headLen, n);
                            System.arraycopy(buf, 0, head, headLen, take);
                            headLen += take;
                        }
                        os.write(buf, 0, n);
                        total += n;
                        if (total > 80L * 1024 * 1024) throw new IOException("安装包过大");
                    }
                    os.flush();
                } finally {
                    try { body.close(); } catch (Exception ignored) {}
                }
                Log.i("BiliUpdate", "fetch code=" + resp.code() + " ct=" + resp.header("Content-Type") + " total=" + total
                        + " final=" + resp.request().url().host());
                if (total <= 0) throw new IOException("下载内容为空");
                if (headLen >= 2 && head[0] == 0x50 && head[1] == 0x4B) {
                    gotApk = true;
                    break;
                }
                if (headLen >= 1 && head[0] == '<') {
                    // 蓝奏云“验证并下载”二次校验页：解析页面脚本并完成校验，换最终直链后再下一次
                    String html = readTextFile(tmp);
                    String host = new java.net.URL(currentUrl).getHost();
                    StringBuilder ck = new StringBuilder();
                    for (String raw : resp.headers("Set-Cookie")) {
                        if (raw == null || raw.isEmpty()) continue;
                        String pair = raw.split(";", 2)[0].trim();
                        int eq = pair.indexOf('=');
                        if (eq <= 0) continue;
                        String domain = "";
                        java.util.regex.Matcher dm = java.util.regex.Pattern
                                .compile("(?i);\\s*domain=([^;]+)").matcher(raw);
                        if (dm.find()) domain = dm.group(1).trim();
                        if (domain.startsWith(".")) domain = domain.substring(1);
                        if (!domain.isEmpty() && host != null && !host.equalsIgnoreCase(domain)
                                && !host.toLowerCase().endsWith("." + domain.toLowerCase())) {
                            continue;
                        }
                        if (ck.length() > 0) ck.append("; ");
                        ck.append(pair);
                    }
                    String verified = LanzouUpdater.resolveVerifiedUrl(currentUrl, html, ck.toString());
                    if (verified == null || verified.isEmpty()) {
                        throw new IOException("蓝奏云验证未通过，请稍后重试");
                    }
                    currentUrl = verified;
                    tmp.delete();
                    continue;
                }
                throw new IOException("下载内容不是有效安装包，请重试");
            }
            if (!gotApk) throw new IOException("下载内容不是有效安装包，请重试");
            if (target.exists()) target.delete();
            if (!tmp.renameTo(target)) {
                try (InputStream in = new java.io.FileInputStream(tmp); FileOutputStream out = new FileOutputStream(target)) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.flush();
                }
                tmp.delete();
            }
            updateDownloading = false;
            updateDownloadStatusToJs("done", "");
            mainHandler.post(() -> launchApkInstaller(UpdateApkProvider.getContentUri(MainActivity.this)));
        } catch (Exception e) {
            final String reason = e.getMessage() == null ? "网络错误" : e.getMessage();
            if (tmp != null) {
                try { tmp.delete(); } catch (Exception ignored) {}
            }
            // 主源下载失败（超时/被断开/内容异常）：先试备用直链（蓝奏云主源 → GitHub 备源），再试备用文件夹（GitHub 主源 → 蓝奏云备源）
            if (fallbackUrl != null && fallbackUrl.startsWith("https://")) {
                Log.i("BiliUpdate", "primary download failed (" + reason + "), trying direct fallback");
                updateDownloadStatusToJs("downloading", "");
                mainHandler.post(() -> {
                    try { Toast.makeText(MainActivity.this, "主下载源失败，正在切换备用源…", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
                });
                downloadUpdateApkFromDirect(fallbackUrl, null, null, null);
                return;
            }
            if (fallbackFolderUrl != null && fallbackFolderUrl.startsWith("https://")) {
                Log.i("BiliUpdate", "primary download failed (" + reason + "), trying lanzou fallback");
                try {
                    updateDownloadStatusToJs("downloading", "");
                    mainHandler.post(() -> {
                        try { Toast.makeText(MainActivity.this, "主下载源失败，正在切换蓝奏云备用源…", Toast.LENGTH_SHORT).show(); } catch (Exception ignored) {}
                    });
                    JSONObject info = new JSONObject(LanzouUpdater.latestApkJson(fallbackFolderUrl, fallbackPwd));
                    String pageUrl = info.optString("filePageUrl", "");
                    String direct = pageUrl.isEmpty() ? "" : LanzouUpdater.resolveDirectUrl(pageUrl);
                    if (direct != null && !direct.isEmpty()) {
                        Log.i("BiliUpdate", "lanzou fallback direct obtained");
                        downloadUpdateApkFromDirect(direct, null, null, null);
                        return;
                    }
                    Log.w("BiliUpdate", "lanzou fallback unavailable: " + info.optString("error", "no direct"));
                } catch (Exception fe) {
                    Log.w("BiliUpdate", "lanzou fallback error: " + fe);
                }
            }
            updateDownloading = false;
            updateDownloadStatusToJs("failed", reason);
            mainHandler.post(() -> {
                try { Toast.makeText(MainActivity.this, "更新包下载失败：" + reason, Toast.LENGTH_LONG).show(); } catch (Exception ignored) {}
            });
        } finally {
            try { if (lastResp != null) lastResp.close(); } catch (Exception ignored) {}
        }
    }

    private static String readTextFile(File f) {
        try (InputStream in = new java.io.FileInputStream(f)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private void launchApkInstaller(Uri uri) {
        try {
            if (uri == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                boolean canInstall = getPackageManager().canRequestPackageInstalls();
                if (!canInstall) {
                    pendingInstallUri = uri;
                    Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                    settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(settings);
                    Toast.makeText(this, "请允许安装未知应用，返回后将自动继续安装", Toast.LENGTH_LONG).show();
                    return;
                }
            }
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(uri, UpdateApkProvider.MIME_APK);
            install.setClipData(ClipData.newRawUri("apk", uri));
            install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(install);
        } catch (Exception e) {
            try {
                Toast.makeText(this, "无法调起安装器：" + (e.getMessage() == null ? "未知错误" : e.getMessage()), Toast.LENGTH_LONG).show();
            } catch (Exception ignored) {
            }
        }
    }

    // 登录浮层（扫码 / 手机号验证码）
    private FrameLayout loginOverlay;
    private LinearLayout qrPanel;
    private LinearLayout smsPanel;
    private Button qrTabBtn;
    private Button smsTabBtn;
    private ImageView qrImageView;
    private TextView qrStatusText;
    private EditText smsPhoneInput;
    private EditText smsCodeInput;
    private Button smsSendBtn;
    private Button smsLoginBtn;
    private TextView smsStatusText;
    private boolean smsMode = false;
    private boolean smsSending = false;
    private boolean smsLogging = false;
    private String smsCaptchaKey = "";
    private int smsCountdown = 0;
    private Runnable smsCountdownRunnable;
    private boolean polling = false;
    private int qrSession = 0;
    private String currentQrKey = null;
    // 极验安全验证浮层（短信验证码前置风控）
    private FrameLayout captchaOverlay;
    private WebView captchaWebView;
    private String pendingSmsTel = "";
    private String pendingCaptchaToken = "";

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
    // 透明状态栏 + 内容延伸到状态栏下方：状态栏高度（设备 px），通过 --safe-top 传给页面
    private volatile int safeAreaTopPx = 0;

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

    /* ---------------- 透明状态栏 / 顶部延伸到状态栏下方 ---------------- */
    @SuppressWarnings("deprecation")
    private void setupEdgeToEdgeTop() {
        try {
            android.view.Window w = getWindow();
            w.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            w.clearFlags(android.view.WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            w.setStatusBarColor(android.graphics.Color.TRANSPARENT);
            View decor = w.getDecorView();
            int flags = decor.getSystemUiVisibility();
            flags &= ~View.SYSTEM_UI_FLAG_FULLSCREEN;
            // 仅顶部延伸到状态栏下方；底部导航栏仍由系统保留，不改变底部安全区
            flags |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
            decor.setSystemUiVisibility(flags);
        } catch (Throwable ignored) {
        }
        try {
            safeAreaTopPx = statusBarHeightPx();
            getWindow().getDecorView().setOnApplyWindowInsetsListener((v, insets) -> {
                int top;
                if (Build.VERSION.SDK_INT >= 30) {
                    top = insets.getInsets(android.view.WindowInsets.Type.statusBars()).top;
                } else {
                    top = insets.getSystemWindowInsetTop();
                }
                if (top > 0 && top != safeAreaTopPx) {
                    safeAreaTopPx = top;
                    pushSafeAreaTop();
                }
                return insets;
            });
        } catch (Throwable ignored) {
        }
        // 初始默认浅色图标（深色内容/深色主题由页面 JS 通过 setStatusBarStyle 纠正）
        applyStatusBarIconStyle(false);
    }

    private int statusBarHeightPx() {
        int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (resId > 0) {
            try {
                int v = getResources().getDimensionPixelSize(resId);
                if (v > 0) return v;
            } catch (Exception ignored) {
            }
        }
        return dp(24);
    }

    private int safeAreaTopCss() {
        int px = safeAreaTopPx > 0 ? safeAreaTopPx : statusBarHeightPx();
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0) density = 3f;
        return Math.max(0, Math.round(px / density));
    }

    /** 把状态栏高度（CSS px）写入页面 --safe-top：顶栏/页头据此下移内容，同时背景延伸到状态栏后方 */
    private void pushSafeAreaTop() {
        try {
            WebView wv = webView;
            if (wv == null) return;
            int css = safeAreaTopCss();
            String js = "(function(){try{document.documentElement.style.setProperty('--safe-top','" + css + "px');}catch(e){}})()";
            wv.post(() -> {
                try {
                    WebView cur = webView;
                    if (cur != null) cur.evaluateJavascript(js, null);
                } catch (Exception ignored) {
                }
            });
        } catch (Exception ignored) {
        }
    }

    /** 状态栏图标深浅：darkIcons=true 深色图标（浅色主题），false 浅色图标（深色主题 / 全屏深色内容） */
    @SuppressWarnings("deprecation")
    private void applyStatusBarIconStyle(boolean darkIcons) {
        try {
            android.view.Window w = getWindow();
            if (Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsetsController c = w.getInsetsController();
                if (c != null) {
                    c.setSystemBarsAppearance(darkIcons ? android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0,
                            android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
                }
            } else {
                View decor = w.getDecorView();
                int flags = decor.getSystemUiVisibility();
                flags |= View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
                if (darkIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                decor.setSystemUiVisibility(flags);
            }
        } catch (Throwable ignored) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        splashLaunchAt = android.os.SystemClock.uptimeMillis();
        setupEdgeToEdgeTop();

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
                    // 自绘 UI 页面不需要注入官方页面适配脚本，只同步状态栏安全区高度
                    pushSafeAreaTop();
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

        /** 设置页底部「退出登录」入口：先弹确认框，防止误触 */
        @android.webkit.JavascriptInterface
        public void requestLogout() {
            runOnUiThread(() -> {
                if (!loggedIn) return;
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("退出登录")
                        .setMessage("确定要退出当前账号吗？")
                        .setPositiveButton("退出登录", (dialog, which) -> logout())
                        .setNegativeButton("取消", null)
                        .show();
            });
        }

        /** 视频最大化时请求系统横/竖屏；mode: landscape / portrait / auto */
        @android.webkit.JavascriptInterface
        public void setScreenOrientation(final String mode) {
            runOnUiThread(() -> {
                try {
                    if ("landscape".equals(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else if ("portrait".equals(mode)) {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                    } else {
                        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    }
                } catch (Exception ignored) {
                }
            });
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
        public String getAppVersionName() {
            try {
                String v = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
                return v == null ? "" : v;
            } catch (Exception e) {
                return "";
            }
        }

        @android.webkit.JavascriptInterface
        public void downloadAndInstallUpdate(final String url, final String fileName, final String fallbackFolderUrl, final String fallbackPwd) {
            runOnUiThread(() -> {
                try {
                    if (url == null || !url.startsWith("https://")) {
                        updateDownloadStatusToJs("failed", "更新地址无效");
                        Toast.makeText(MainActivity.this, "更新地址无效", Toast.LENGTH_LONG).show();
                        return;
                    }
                    startUpdateApkDownload(url, fileName, fallbackFolderUrl, fallbackPwd);
                } catch (Exception e) {
                    updateDownloadStatusToJs("failed", e.getMessage() == null ? "无法开始下载" : e.getMessage());
                    try {
                        Toast.makeText(MainActivity.this, "无法开始下载：" + (e.getMessage() == null ? "未知错误" : e.getMessage()), Toast.LENGTH_LONG).show();
                    } catch (Exception ignored) {
                    }
                }
            });
        }

        @android.webkit.JavascriptInterface
        public String githubCheckUpdate(String repo) {
            try {
                return GithubUpdater.latestApkJson(repo);
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"GitHub 检测失败\"}";
            }
        }

        @android.webkit.JavascriptInterface
        public String lanzouCheckUpdate(String folderUrl, String pwd) {
            try {
                return LanzouUpdater.latestApkJson(folderUrl, pwd);
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"" + (e.getMessage() == null ? "检测失败" : e.getMessage().replace("\"", "\\\"")) + "\"}";
            }
        }

        @android.webkit.JavascriptInterface
        public void downloadAndInstallLanzouUpdate(final String filePageUrl, final String fallbackUrl) {
            runOnUiThread(() -> {
                try {
                    if (filePageUrl == null || !filePageUrl.startsWith("https://")) {
                        updateDownloadStatusToJs("failed", "更新地址无效");
                        Toast.makeText(MainActivity.this, "更新地址无效", Toast.LENGTH_LONG).show();
                        return;
                    }
                    String fb = (fallbackUrl != null && fallbackUrl.startsWith("https://")) ? fallbackUrl : "";
                    startLanzouUpdateDownload(filePageUrl, fb);
                } catch (Exception e) {
                    updateDownloadStatusToJs("failed", e.getMessage() == null ? "无法开始下载" : e.getMessage());
                }
            });
        }

        @android.webkit.JavascriptInterface
        public int getSafeAreaTop() {
            return safeAreaTopCss();
        }

        @android.webkit.JavascriptInterface
        public void setStatusBarStyle(final boolean darkIcons) {
            runOnUiThread(() -> applyStatusBarIconStyle(darkIcons));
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

    // ---------------- 登录浮层（扫码 / 手机号验证码） ----------------

    private Button makeLoginTab(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setAllCaps(false);
        b.setPadding(dp(8), dp(6), dp(8), dp(6));
        b.setBackgroundColor(0x00000000);
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        return b;
    }

    private void styleLoginTab(Button b, boolean active) {
        if (b == null) return;
        b.setTextColor(active ? 0xFFFFFFFF : 0xFF9AA0A6);
        b.setTypeface(null, active ? Typeface.BOLD : Typeface.NORMAL);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setAllCaps(false);
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(12));
        gd.setColor(active ? 0xFFFB7299 : 0x14FFFFFF);
        b.setBackground(gd);
    }

    /** 生成圆角输入框背景（半透明深底 + 细描边） */
    private GradientDrawable inputFieldBg(boolean focused) {
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(12));
        gd.setColor(0x14FFFFFF);
        gd.setStroke(dp(1), focused ? 0xFFFB7299 : 0x28FFFFFF);
        return gd;
    }

    /** 生成主操作按钮背景（粉色实心） */
    private GradientDrawable primaryBtnBg() {
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(12));
        gd.setColor(0xFFFB7299);
        return gd;
    }

    /** 生成次要按钮背景（透明 + 描边） */
    private GradientDrawable secondaryBtnBg() {
        GradientDrawable gd = new GradientDrawable();
        gd.setCornerRadius(dp(12));
        gd.setColor(0x0FFFFFFF);
        gd.setStroke(dp(1), 0x30FFFFFF);
        return gd;
    }

    private void ensureOverlay() {
        if (loginOverlay != null) {
            return;
        }
        loginOverlay = new FrameLayout(this);
        loginOverlay.setBackgroundColor(0xE6000000);
        loginOverlay.setClickable(true);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int padding = dp(20);
        card.setPadding(padding, dp(22), padding, dp(18));
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(0xF21E1E26);
        cardBg.setCornerRadius(dp(20));
        cardBg.setStroke(dp(1), 0x1FFFFFFF);
        card.setBackground(cardBg);

        TextView title = new TextView(this);
        title.setText("登录 Thi-BiliBili");
        title.setTextSize(19);
        title.setTextColor(0xFFFFFFFF);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleLp.bottomMargin = dp(16);
        card.addView(title, titleLp);

        // 分段标签容器
        LinearLayout tabs = new LinearLayout(this);
        tabs.setOrientation(LinearLayout.HORIZONTAL);
        tabs.setGravity(Gravity.CENTER);
        GradientDrawable tabsBg = new GradientDrawable();
        tabsBg.setCornerRadius(dp(14));
        tabsBg.setColor(0x14FFFFFF);
        tabs.setBackground(tabsBg);
        smsTabBtn = makeLoginTab("手机号登录");
        qrTabBtn = makeLoginTab("扫码登录");
        smsTabBtn.setOnClickListener(v -> setLoginMode(true));
        qrTabBtn.setOnClickListener(v -> setLoginMode(false));
        tabs.addView(smsTabBtn, new LinearLayout.LayoutParams(0, dp(40), 1f));
        tabs.addView(qrTabBtn, new LinearLayout.LayoutParams(0, dp(40), 1f));
        LinearLayout.LayoutParams tabsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tabsLp.bottomMargin = dp(18);
        card.addView(tabs, tabsLp);

        // ---------- 扫码面板 ----------
        LinearLayout qrPanelInner = new LinearLayout(this);
        qrPanelInner.setOrientation(LinearLayout.VERTICAL);
        qrPanelInner.setGravity(Gravity.CENTER_HORIZONTAL);
        qrPanel = qrPanelInner;

        qrImageView = new ImageView(this);
        qrImageView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int qrSize = dp(200);
        // 二维码白底容器
        GradientDrawable qrBoxBg = new GradientDrawable();
        qrBoxBg.setColor(0xFFFFFFFF);
        qrBoxBg.setCornerRadius(dp(12));
        qrImageView.setBackground(qrBoxBg);
        qrImageView.setPadding(dp(10), dp(10), dp(10), dp(10));
        LinearLayout.LayoutParams qrLp = new LinearLayout.LayoutParams(qrSize, qrSize);
        qrPanel.addView(qrImageView, qrLp);

        qrStatusText = new TextView(this);
        qrStatusText.setTextSize(13);
        qrStatusText.setTextColor(0xFFAAAAAA);
        qrStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusLp.topMargin = dp(12);
        qrPanel.addView(qrStatusText, statusLp);

        Button refreshButton = new Button(this);
        refreshButton.setText("刷新二维码");
        refreshButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        refreshButton.setTextColor(0xFFFFFFFF);
        refreshButton.setAllCaps(false);
        refreshButton.setBackground(secondaryBtnBg());
        refreshButton.setMinHeight(0);
        refreshButton.setMinimumHeight(0);
        refreshButton.setPadding(dp(12), dp(10), dp(12), dp(10));
        refreshButton.setOnClickListener(v -> startQrSession());
        LinearLayout.LayoutParams refreshLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        refreshLp.topMargin = dp(14);
        qrPanel.addView(refreshButton, refreshLp);

        Button skipButtonQr = new Button(this);
        skipButtonQr.setText("暂不登录");
        skipButtonQr.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        skipButtonQr.setTextColor(0xFF888888);
        skipButtonQr.setAllCaps(false);
        skipButtonQr.setBackground(new GradientDrawable());
        skipButtonQr.setMinHeight(0);
        skipButtonQr.setMinimumHeight(0);
        skipButtonQr.setPadding(dp(12), dp(10), dp(12), dp(10));
        skipButtonQr.setOnClickListener(v -> hideLoginOverlay());
        LinearLayout.LayoutParams skipQrLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        skipQrLp.topMargin = dp(4);
        qrPanel.addView(skipButtonQr, skipQrLp);

        card.addView(qrPanel, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // ---------- 手机号面板 ----------
        LinearLayout smsPanelInner = new LinearLayout(this);
        smsPanelInner.setOrientation(LinearLayout.VERTICAL);
        smsPanelInner.setVisibility(View.GONE);
        smsPanel = smsPanelInner;

        // 手机号输入区标签
        TextView phoneLabel = new TextView(this);
        phoneLabel.setText("手机号");
        phoneLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        phoneLabel.setTextColor(0xFF9AA0A6);
        phoneLabel.setPadding(dp(4), 0, 0, dp(6));
        smsPanel.addView(phoneLabel, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        smsPhoneInput = new EditText(this);
        smsPhoneInput.setHint("请输入 11 位手机号");
        smsPhoneInput.setHintTextColor(0xFF6B7078);
        smsPhoneInput.setTextColor(0xFFFFFFFF);
        smsPhoneInput.setInputType(InputType.TYPE_CLASS_PHONE);
        smsPhoneInput.setSingleLine(true);
        smsPhoneInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        smsPhoneInput.setPadding(dp(14), dp(14), dp(14), dp(14));
        smsPhoneInput.setBackground(inputFieldBg(true));
        smsPhoneInput.setMinHeight(0);
        smsPhoneInput.setMinimumHeight(0);
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        smsPanel.addView(smsPhoneInput, inputLp);

        // 验证码输入区标签
        TextView codeLabel = new TextView(this);
        codeLabel.setText("短信验证码");
        codeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        codeLabel.setTextColor(0xFF9AA0A6);
        codeLabel.setPadding(dp(4), dp(16), 0, dp(6));
        smsPanel.addView(codeLabel, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout codeRow = new LinearLayout(this);
        codeRow.setOrientation(LinearLayout.HORIZONTAL);
        codeRow.setGravity(Gravity.CENTER_VERTICAL);
        smsCodeInput = new EditText(this);
        smsCodeInput.setHint("6 位验证码");
        smsCodeInput.setHintTextColor(0xFF6B7078);
        smsCodeInput.setTextColor(0xFFFFFFFF);
        smsCodeInput.setInputType(InputType.TYPE_CLASS_NUMBER);
        smsCodeInput.setSingleLine(true);
        smsCodeInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        smsCodeInput.setPadding(dp(14), dp(14), dp(14), dp(14));
        smsCodeInput.setBackground(inputFieldBg(true));
        smsCodeInput.setMinHeight(0);
        smsCodeInput.setMinimumHeight(0);
        smsSendBtn = new Button(this);
        smsSendBtn.setText("获取验证码");
        smsSendBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        smsSendBtn.setTextColor(0xFFFB7299);
        smsSendBtn.setAllCaps(false);
        smsSendBtn.setBackground(secondaryBtnBg());
        smsSendBtn.setMinHeight(0);
        smsSendBtn.setMinimumHeight(0);
        smsSendBtn.setPadding(dp(12), dp(14), dp(12), dp(14));
        smsSendBtn.setOnClickListener(v -> startSmsSend());
        codeRow.addView(smsCodeInput, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams sendBtnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sendBtnLp.leftMargin = dp(8);
        codeRow.addView(smsSendBtn, sendBtnLp);
        smsPanel.addView(codeRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        smsStatusText = new TextView(this);
        smsStatusText.setTextSize(12);
        smsStatusText.setTextColor(0xFFFB7299);
        smsStatusText.setPadding(dp(4), dp(10), dp(4), dp(2));
        smsPanel.addView(smsStatusText, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        smsLoginBtn = new Button(this);
        smsLoginBtn.setText("登 录");
        smsLoginBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        smsLoginBtn.setTextColor(0xFFFFFFFF);
        smsLoginBtn.setTypeface(null, Typeface.BOLD);
        smsLoginBtn.setAllCaps(false);
        smsLoginBtn.setBackground(primaryBtnBg());
        smsLoginBtn.setMinHeight(0);
        smsLoginBtn.setMinimumHeight(0);
        smsLoginBtn.setPadding(dp(12), dp(14), dp(12), dp(14));
        smsLoginBtn.setOnClickListener(v -> startSmsLogin());
        LinearLayout.LayoutParams loginBtnLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        loginBtnLp.topMargin = dp(14);
        smsPanel.addView(smsLoginBtn, loginBtnLp);

        TextView smsTip = new TextView(this);
        smsTip.setText("收不到验证码？可切换到扫码登录");
        smsTip.setTextSize(11);
        smsTip.setTextColor(0xFF777777);
        smsTip.setGravity(Gravity.CENTER);
        smsTip.setPadding(dp(4), dp(10), dp(4), dp(2));
        smsPanel.addView(smsTip, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button smsSkip = new Button(this);
        smsSkip.setText("暂不登录");
        smsSkip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        smsSkip.setTextColor(0xFF888888);
        smsSkip.setAllCaps(false);
        smsSkip.setBackground(new GradientDrawable());
        smsSkip.setMinHeight(0);
        smsSkip.setMinimumHeight(0);
        smsSkip.setPadding(dp(12), dp(8), dp(12), dp(8));
        smsSkip.setOnClickListener(v -> hideLoginOverlay());
        LinearLayout.LayoutParams skipLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        skipLp.topMargin = dp(2);
        smsPanel.addView(smsSkip, skipLp);

        card.addView(smsPanel, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        FrameLayout.LayoutParams cardLp =
                new FrameLayout.LayoutParams(dp(320), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        loginOverlay.addView(card, cardLp);

        root.addView(loginOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void setLoginMode(boolean sms) {
        smsMode = sms;
        if (qrPanel != null) qrPanel.setVisibility(sms ? View.GONE : View.VISIBLE);
        if (smsPanel != null) smsPanel.setVisibility(sms ? View.VISIBLE : View.GONE);
        styleLoginTab(smsTabBtn, sms);
        styleLoginTab(qrTabBtn, !sms);
        if (sms) {
            polling = false;
            qrSession++;
        } else if (loginOverlay != null && loginOverlay.getVisibility() == View.VISIBLE) {
            startQrSession();
        }
    }

    private void startSmsCountdown() {
        stopSmsCountdown();
        smsCountdown = 60;
        if (smsSendBtn != null) {
            smsSendBtn.setEnabled(false);
            smsSendBtn.setText("60s 后重发");
        }
        smsCountdownRunnable = new Runnable() {
            @Override
            public void run() {
                if (smsCountdown <= 0) {
                    stopSmsCountdown();
                    if (smsSendBtn != null) {
                        smsSendBtn.setEnabled(true);
                        smsSendBtn.setText("获取验证码");
                    }
                    return;
                }
                if (smsSendBtn != null) smsSendBtn.setText(smsCountdown + "s 后重发");
                smsCountdown--;
                mainHandler.postDelayed(this, 1000);
            }
        };
        mainHandler.postDelayed(smsCountdownRunnable, 1000);
    }

    private void stopSmsCountdown() {
        if (smsCountdownRunnable != null) {
            mainHandler.removeCallbacks(smsCountdownRunnable);
            smsCountdownRunnable = null;
        }
        smsCountdown = 0;
    }

    private void startSmsSend() {
        if (smsSending || smsCountdown > 0 || smsMode == false) return;
        final String tel = smsPhoneInput != null ? smsPhoneInput.getText().toString().trim() : "";
        if (!tel.matches("^1[3-9]\\d{9}$")) {
            if (smsStatusText != null) smsStatusText.setText("请输入正确的 11 位手机号");
            return;
        }
        smsSending = true;
        if (smsSendBtn != null) {
            smsSendBtn.setEnabled(false);
            smsSendBtn.setText("发送中…");
        }
        if (smsStatusText != null) smsStatusText.setText("正在准备安全验证…");
        // 短信接口强制要求极验风控参数：先申请 challenge，再在验证浮层里让用户完成验证
        authExecutor.execute(() -> {
            try {
                BiliAuth.Response res = BiliAuth.captcha("main_web");
                JSONObject json = res.json();
                final int code = json.optInt("code", -1);
                JSONObject data = json.optJSONObject("data");
                final String type = data != null ? data.optString("type", "") : "";
                final String token = data != null ? data.optString("token", "") : "";
                JSONObject geetest = data != null ? data.optJSONObject("geetest") : null;
                final String gt = geetest != null ? geetest.optString("gt", "") : "";
                final String challenge = geetest != null ? geetest.optString("challenge", "") : "";
                final String message = json.optString("message", "");
                mainHandler.post(() -> {
                    if (code != 0) {
                        smsSending = false;
                        resetSmsSendButton();
                        if (smsStatusText != null) smsStatusText.setText("发送失败：" + (message.isEmpty() ? ("code " + code) : message));
                        return;
                    }
                    if (!"geetest".equals(type) || gt.isEmpty() || challenge.isEmpty()) {
                        smsSending = false;
                        resetSmsSendButton();
                        if (smsStatusText != null) smsStatusText.setText("暂不支持该安全验证方式，请改用扫码登录");
                        return;
                    }
                    pendingSmsTel = tel;
                    pendingCaptchaToken = token;
                    if (smsStatusText != null) smsStatusText.setText("请完成安全验证");
                    showCaptchaOverlay(gt, challenge);
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    smsSending = false;
                    resetSmsSendButton();
                    if (smsStatusText != null) smsStatusText.setText("发送失败：" + (e.getMessage() == null ? "网络错误" : e.getMessage()));
                });
            }
        });
    }

    private void resetSmsSendButton() {
        if (smsSendBtn != null) {
            smsSendBtn.setEnabled(true);
            smsSendBtn.setText("获取验证码");
        }
    }

    /** 展示极验安全验证浮层（全屏 WebView 承载极验官方 JS 组件） */
    private void showCaptchaOverlay(String gt, String challenge) {
        ensureCaptchaOverlay();
        String html = loadAsset("ui/captcha.html");
        if (html == null || html.isEmpty()) {
            smsSending = false;
            resetSmsSendButton();
            if (smsStatusText != null) smsStatusText.setText("安全验证页面缺失，请更新应用");
            return;
        }
        JSONObject params = new JSONObject();
        try {
            params.put("gt", gt == null ? "" : gt);
            params.put("challenge", challenge == null ? "" : challenge);
        } catch (Exception ignored) {
        }
        html = html.replace("__CAPTCHA_PARAMS__", params.toString());
        // baseUrl 用 https 源，极验组件默认按 location.protocol 拼 https 接口
        captchaWebView.loadDataWithBaseURL("https://passport.bilibili.com/", html, "text/html", "UTF-8", null);
        captchaOverlay.setVisibility(View.VISIBLE);
    }

    private void ensureCaptchaOverlay() {
        if (captchaOverlay != null) return;
        captchaOverlay = new FrameLayout(this);
        captchaOverlay.setBackgroundColor(0xFF1E1E26);
        captchaOverlay.setClickable(true);

        captchaWebView = new WebView(this);
        captchaWebView.setBackgroundColor(0xFF1E1E26);
        captchaWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings cs = captchaWebView.getSettings();
        cs.setJavaScriptEnabled(true);
        cs.setDomStorageEnabled(true);
        cs.setSupportZoom(false);
        cs.setBuiltInZoomControls(false);
        cs.setDisplayZoomControls(false);
        cs.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        // 极验按 UA 判断是否渲染移动端样式，这里保持 WebView 默认移动 UA
        captchaWebView.addJavascriptInterface(new CaptchaBridge(), "BiliCaptchaBridge");
        captchaWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });
        captchaOverlay.addView(captchaWebView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        TextView cancelBtn = new TextView(this);
        cancelBtn.setText("取消");
        cancelBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        cancelBtn.setTextColor(0xFFAAAAAA);
        cancelBtn.setPadding(dp(16), dp(34), dp(16), dp(12));
        cancelBtn.setOnClickListener(v -> cancelCaptcha());
        FrameLayout.LayoutParams cancelLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.START);
        captchaOverlay.addView(cancelBtn, cancelLp);

        root.addView(captchaOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void hideCaptchaOverlay() {
        if (captchaOverlay != null) captchaOverlay.setVisibility(View.GONE);
        if (captchaWebView != null) {
            try {
                captchaWebView.loadUrl("about:blank");
            } catch (Exception ignored) {
            }
        }
    }

    private void cancelCaptcha() {
        hideCaptchaOverlay();
        if (smsSending) {
            smsSending = false;
            resetSmsSendButton();
            if (smsStatusText != null) smsStatusText.setText("已取消安全验证");
        }
    }

    private class CaptchaBridge {
        @android.webkit.JavascriptInterface
        public void onEvent(final String kind, final String payload) {
            runOnUiThread(() -> {
                JSONObject obj;
                try {
                    obj = new JSONObject(payload == null || payload.isEmpty() ? "{}" : payload);
                } catch (Exception e) {
                    obj = new JSONObject();
                }
                if ("success".equals(kind)) {
                    final String challenge = obj.optString("challenge", "");
                    final String validate = obj.optString("validate", "");
                    final String seccode = obj.optString("seccode", "");
                    hideCaptchaOverlay();
                    if (challenge.isEmpty() || validate.isEmpty() || seccode.isEmpty()) {
                        smsSending = false;
                        resetSmsSendButton();
                        if (smsStatusText != null) smsStatusText.setText("安全验证结果异常，请重试");
                        return;
                    }
                    sendSmsWithCaptcha(pendingSmsTel, pendingCaptchaToken, challenge, validate, seccode);
                } else if ("close".equals(kind)) {
                    cancelCaptcha();
                } else {
                    String msg = obj.optString("message", "安全验证失败");
                    hideCaptchaOverlay();
                    smsSending = false;
                    resetSmsSendButton();
                    if (smsStatusText != null) smsStatusText.setText("安全验证失败：" + msg);
                }
            });
        }
    }

    private void sendSmsWithCaptcha(final String tel, final String token, final String challenge,
                                    final String validate, final String seccode) {
        if (smsStatusText != null) smsStatusText.setText("正在发送验证码…");
        authExecutor.execute(() -> {
            try {
                BiliAuth.Response res = BiliAuth.smsSend(tel, "86", token, challenge, validate, seccode, new HashMap<>(activeCookies));
                JSONObject json = res.json();
                final int code = json.optInt("code", -1);
                final String message = json.optString("message", "");
                JSONObject data = json.optJSONObject("data");
                final String captchaKey = data != null ? data.optString("captcha_key", "") : "";
                mainHandler.post(() -> {
                    smsSending = false;
                    if (code == 0) {
                        smsCaptchaKey = captchaKey;
                        if (smsStatusText != null) smsStatusText.setText("验证码已发送，请查收短信");
                        startSmsCountdown();
                    } else {
                        if (smsStatusText != null) smsStatusText.setText("发送失败：" + (message.isEmpty() ? ("code " + code) : message));
                        resetSmsSendButton();
                    }
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    smsSending = false;
                    if (smsStatusText != null) smsStatusText.setText("发送失败：" + (e.getMessage() == null ? "网络错误" : e.getMessage()));
                    resetSmsSendButton();
                });
            }
        });
    }

    private void startSmsLogin() {
        if (smsLogging || smsMode == false) return;
        final String tel = smsPhoneInput != null ? smsPhoneInput.getText().toString().trim() : "";
        final String code = smsCodeInput != null ? smsCodeInput.getText().toString().trim() : "";
        if (!tel.matches("^1[3-9]\\d{9}$")) {
            if (smsStatusText != null) smsStatusText.setText("请输入正确的 11 位手机号");
            return;
        }
        if (!code.matches("^\\d{4,8}$")) {
            if (smsStatusText != null) smsStatusText.setText("请输入短信验证码");
            return;
        }
        smsLogging = true;
        if (smsLoginBtn != null) smsLoginBtn.setEnabled(false);
        if (smsStatusText != null) smsStatusText.setText("正在登录…");
        authExecutor.execute(() -> {
            try {
                BiliAuth.Response res = BiliAuth.smsLogin(tel, code, "86", smsCaptchaKey, new HashMap<>(activeCookies));
                JSONObject json = res.json();
                int codeNum = json.optInt("code", -1);
                if (codeNum != 0) {
                    final String msg = json.optString("message", "code " + codeNum);
                    mainHandler.post(() -> {
                        smsLogging = false;
                        if (smsLoginBtn != null) smsLoginBtn.setEnabled(true);
                        if (smsStatusText != null) smsStatusText.setText("登录失败：" + msg);
                    });
                    return;
                }
                Map<String, String> cookies = BiliAuth.extractLoginCookies(res);
                if (!cookies.containsKey("SESSDATA") || !cookies.containsKey("bili_jct")) {
                    mainHandler.post(() -> {
                        smsLogging = false;
                        if (smsLoginBtn != null) smsLoginBtn.setEnabled(true);
                        if (smsStatusText != null) smsStatusText.setText("登录返回缺少 Cookie，请重试");
                    });
                    return;
                }
                smsLogging = false;
                completeLoginWithCookies(cookies);
            } catch (Exception e) {
                mainHandler.post(() -> {
                    smsLogging = false;
                    if (smsLoginBtn != null) smsLoginBtn.setEnabled(true);
                    if (smsStatusText != null) smsStatusText.setText("登录失败：" + (e.getMessage() == null ? "网络错误" : e.getMessage()));
                });
            }
        });
    }

    private void showLoginOverlay() {
        ensureOverlay();
        loginOverlay.setVisibility(View.VISIBLE);
        // 默认直接展示手机号验证码登录，扫码登录保留在右侧标签
        setLoginMode(true);
    }

    private void hideLoginOverlay() {
        polling = false;
        qrSession++;
        stopSmsCountdown();
        smsSending = false;
        smsLogging = false;
        hideCaptchaOverlay();
        if (smsLoginBtn != null) smsLoginBtn.setEnabled(true);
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

        if (session != qrSession) {
            return;
        }
        completeLoginWithCookies(cookies);
    }

    private void completeLoginWithCookies(Map<String, String> cookies) {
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
            builder.setNeutralButton("重新登录", (dialog, which) -> showLoginOverlay());
            builder.setNegativeButton("关闭", null);
        } else {
            builder.setMessage("未登录");
            builder.setPositiveButton("手机号验证码 / 扫码登录", (dialog, which) -> showLoginOverlay());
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
        if (pendingInstallUri != null && Build.VERSION.SDK_INT >= 26) {
            try {
                if (getPackageManager().canRequestPackageInstalls()) {
                    Uri u = pendingInstallUri;
                    pendingInstallUri = null;
                    launchApkInstaller(u);
                }
            } catch (Exception ignored) {
            }
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (captchaOverlay != null && captchaOverlay.getVisibility() == View.VISIBLE) {
            cancelCaptcha();
            return;
        }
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
