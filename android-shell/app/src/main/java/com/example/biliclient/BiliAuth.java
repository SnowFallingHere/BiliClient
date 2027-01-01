package com.example.biliclient;

import android.graphics.Bitmap;
import android.webkit.CookieManager;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 登录相关的最小原生网络实现：扫码登录（generate/poll）、nav 用户信息、Cookie 与 WebView 同步 */
public final class BiliAuth {

    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/126.0.0.0 Mobile Safari/537.36";

    private static final String[] AUTH_COOKIE_NAMES = {
            "SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"
    };

    private BiliAuth() {
    }

    public static final class Response {
        public final int httpCode;
        public final String body;
        public final Map<String, String> setCookies;

        Response(int httpCode, String body, Map<String, String> setCookies) {
            this.httpCode = httpCode;
            this.body = body;
            this.setCookies = setCookies;
        }

        public JSONObject json() throws Exception {
            return new JSONObject(body);
        }
    }

    private static Response request(String url, Map<String, String> cookies) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", UA);
        conn.setRequestProperty("Referer", "https://www.bilibili.com/");
        conn.setRequestProperty("Origin", "https://www.bilibili.com");
        conn.setRequestProperty("Accept", "application/json, text/plain, */*");
        if (cookies != null && !cookies.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            for (Map.Entry<String, String> entry : cookies.entrySet()) {
                if (sb.length() > 0) {
                    sb.append("; ");
                }
                sb.append(entry.getKey()).append('=').append(entry.getValue());
            }
            conn.setRequestProperty("Cookie", sb.toString());
        }

        int httpCode = conn.getResponseCode();
        InputStream in = (httpCode >= 200 && httpCode < 400) ? conn.getInputStream() : conn.getErrorStream();
        StringBuilder body = new StringBuilder();
        if (in != null) {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                char[] buffer = new char[4096];
                int count;
                while ((count = reader.read(buffer)) > 0) {
                    body.append(buffer, 0, count);
                }
            }
        }

        Map<String, String> setCookies = new HashMap<>();
        Map<String, List<String>> headers = conn.getHeaderFields();
        if (headers != null) {
            for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
                if (entry.getKey() != null && entry.getKey().equalsIgnoreCase("Set-Cookie") && entry.getValue() != null) {
                    for (String raw : entry.getValue()) {
                        absorbSetCookie(setCookies, raw);
                    }
                }
            }
        }
        conn.disconnect();
        return new Response(httpCode, body.toString(), setCookies);
    }

    private static void absorbSetCookie(Map<String, String> target, String raw) {
        if (raw == null || raw.isEmpty()) {
            return;
        }
        String pair = raw.split(";", 2)[0];
        int index = pair.indexOf('=');
        if (index <= 0) {
            return;
        }
        String name = pair.substring(0, index).trim();
        String value = pair.substring(index + 1).trim();
        if (!value.isEmpty()) {
            target.put(name, value);
        }
    }

    /** 1) 申请二维码：data.url 为二维码内容，data.qrcode_key 用于轮询 */
    public static Response qrGenerate() throws Exception {
        return request("https://passport.bilibili.com/x/passport-login/web/qrcode/generate", null);
    }

    /** 2) 轮询扫码状态：data.code 86101 未扫码 / 86090 已扫码待确认 / 86038 已过期 / 0 成功 */
    public static Response qrPoll(String qrcodeKey) throws Exception {
        return request("https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=" + qrcodeKey, null);
    }

    /** 3) 用户信息（code=-101 表示未登录/登录失效） */
    public static Response nav(Map<String, String> cookies) throws Exception {
        return request("https://api.bilibili.com/x/web-interface/nav", cookies);
    }

    /**
     * 从轮询成功响应里提取登录 Cookie：
     * 优先 Set-Cookie，其次 crossDomain url 上的原始参数（保留原样百分号编码，和浏览器一致）。
     */
    public static Map<String, String> extractLoginCookies(Response pollResponse) {
        Map<String, String> result = new HashMap<>(pollResponse.setCookies);
        try {
            JSONObject data = pollResponse.json().optJSONObject("data");
            String url = data != null ? data.optString("url", "") : "";
            int queryStart = url.indexOf('?');
            if (queryStart >= 0) {
                String query = url.substring(queryStart + 1);
                int hash = query.indexOf('#');
                if (hash >= 0) {
                    query = query.substring(0, hash);
                }
                for (String pair : query.split("&")) {
                    int eq = pair.indexOf('=');
                    if (eq <= 0) {
                        continue;
                    }
                    String key = pair.substring(0, eq);
                    String value = pair.substring(eq + 1);
                    for (String name : AUTH_COOKIE_NAMES) {
                        if (name.equals(key) && !value.isEmpty()) {
                            result.put(name, value);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // 解析失败则只用 Set-Cookie
        }
        // 只保留业务登录 Cookie，避免把 buvid 等噪音写进加密存储
        Map<String, String> filtered = new HashMap<>();
        for (String name : AUTH_COOKIE_NAMES) {
            String value = result.get(name);
            if (value != null && !value.isEmpty()) {
                filtered.put(name, value);
            }
        }
        return filtered;
    }

    /** 把二维码内容编码成位图 */
    public static Bitmap encodeQr(String content, int size) throws Exception {
        Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
        hints.put(EncodeHintType.MARGIN, 1);
        hints.put(EncodeHintType.CHARACTER_SET, "UTF-8");
        BitMatrix matrix = new QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, size, size, hints);
        int[] pixels = new int[size * size];
        for (int y = 0; y < size; y++) {
            int rowOffset = y * size;
            for (int x = 0; x < size; x++) {
                pixels[rowOffset + x] = matrix.get(x, y) ? 0xFF000000 : 0xFFFFFFFF;
            }
        }
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        bitmap.setPixels(pixels, 0, size, 0, 0, size, size);
        return bitmap;
    }

    /** 把登录 Cookie 注入 WebView（.bilibili.com 全域生效） */
    public static void syncToWebView(Map<String, String> cookies) {
        CookieManager cookieManager = CookieManager.getInstance();
        for (Map.Entry<String, String> entry : cookies.entrySet()) {
            String header = entry.getKey() + "=" + entry.getValue() + "; Domain=.bilibili.com; Path=/";
            cookieManager.setCookie("https://www.bilibili.com", header);
            cookieManager.setCookie("https://m.bilibili.com", header);
        }
        cookieManager.flush();
    }

    /** 从 WebView 中清除登录 Cookie */
    public static void clearFromWebView(Map<String, String> cookies) {
        CookieManager cookieManager = CookieManager.getInstance();
        for (String name : cookies.keySet()) {
            String expired = name + "=; Domain=.bilibili.com; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
            cookieManager.setCookie("https://www.bilibili.com", expired);
            cookieManager.setCookie("https://m.bilibili.com", expired);
        }
        cookieManager.flush();
    }
}
