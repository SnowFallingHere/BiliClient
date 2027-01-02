package com.example.biliclient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.FormBody;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** 蓝奏云固定文件夹更新检测与下载直链解析。所有解析都在本地完成，不加载官方页面 UI。 */
public class LanzouUpdater {
    private static final String UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .followRedirects(true)
            .build();

    private static String getText(String url, String referer) throws IOException {
        Request.Builder rb = new Request.Builder().url(url).header("User-Agent", UA)
                .header("Accept", "text/html,application/json,*/*");
        if (referer != null && !referer.isEmpty()) rb.header("Referer", referer);
        Response resp = CLIENT.newCall(rb.build()).execute();
        try {
            ResponseBody body = resp.body();
            if (!resp.isSuccessful() || body == null) throw new IOException("HTTP " + resp.code());
            return body.string();
        } finally {
            resp.close();
        }
    }

    private static String postForm(String url, FormBody form, String referer) throws IOException {
        Request.Builder rb = new Request.Builder().url(url).header("User-Agent", UA)
                .header("Accept", "application/json,text/plain,*/*");
        if (referer != null && !referer.isEmpty()) rb.header("Referer", referer);
        rb.post(form);
        Response resp = CLIENT.newCall(rb.build()).execute();
        try {
            ResponseBody body = resp.body();
            if (!resp.isSuccessful() || body == null) throw new IOException("HTTP " + resp.code());
            return body.string();
        } finally {
            resp.close();
        }
    }

    private static String match(String text, String regex, int group) {
        try {
            Matcher m = Pattern.compile(regex, Pattern.DOTALL).matcher(text);
            if (m.find()) return m.group(group);
        } catch (Exception ignored) {
        }
        return "";
    }

    /**
     * 蓝奏云分享页会把 t/k 等签名变量随机改名（如 ibj8m7/_hhko0 会变成 ibh487/_hfga0）。
     * 这里按 data 对象里的 't':变量名 / 'k':变量名 反查变量值，避免固定变量名失效。
     */
    private static String findJsVarValue(String html, String key, String fallbackRegex) {
        try {
            Matcher km = Pattern.compile("['\"]" + Pattern.quote(key) + "['\"]\\s*:\\s*([A-Za-z_$][A-Za-z0-9_$]*)").matcher(html);
            if (km.find()) {
                String name = km.group(1);
                String val = match(html, "var\\s+" + Pattern.quote(name) + "\\s*=\\s*['\"]([^'\"]+)['\"]", 1);
                if (!val.isEmpty()) return val;
            }
        } catch (Exception ignored) {
        }
        return fallbackRegex == null ? "" : match(html, fallbackRegex, 1);
    }

    private static int compareVersions(String a, String b) {
        String[] pa = a.split("\\.");
        String[] pb = b.split("\\.");
        int n = Math.max(pa.length, pb.length);
        for (int i = 0; i < n; i++) {
            int va = i < pa.length ? parseIntSafe(pa[i]) : 0;
            int vb = i < pb.length ? parseIntSafe(pb[i]) : 0;
            if (va != vb) return va > vb ? 1 : -1;
        }
        return 0;
    }

    private static int parseIntSafe(String s) {
        try { return Integer.parseInt(s); } catch (Exception e) { return 0; }
    }

    /** 读取蓝奏云固定分享文件夹，返回最新 APK 信息 JSON。 */
    public static String latestApkJson(String folderUrl, String pwd) {
        JSONObject result = new JSONObject();
        try {
            if (folderUrl == null || !folderUrl.startsWith("https://")) {
                result.put("ok", false);
                result.put("error", "分享地址无效");
                return result.toString();
            }
            String html = getText(folderUrl, "");
            String t = findJsVarValue(html, "t", "var\\s+[A-Za-z_$][A-Za-z0-9_$]*\\s*=\\s*'(\\d{9,12})'");
            String k = findJsVarValue(html, "k", "var\\s+[A-Za-z_$][A-Za-z0-9_$]*\\s*=\\s*'([a-fA-F0-9]{32})'");
            String fid = match(html, "ajaxfolder\\.php\\?file=(\\d+)", 1);
            if (fid.isEmpty()) fid = match(html, "file=(\\d+)", 1);
            String uid = match(html, "['\"]uid['\"]\\s*:\\s*['\"]?(\\d+)", 1);
            String puid = match(html, "['\"]puid['\"]\\s*:\\s*['\"]([^'\"]+)['\"]", 1);
            if (t.isEmpty() || k.isEmpty() || fid.isEmpty() || uid.isEmpty() || puid.isEmpty()) {
                result.put("ok", false);
                result.put("error", "分享页参数解析失败（t=" + (t.isEmpty() ? "0" : "1")
                        + ", k=" + (k.isEmpty() ? "0" : "1")
                        + ", fid=" + (fid.isEmpty() ? "0" : "1")
                        + ", uid=" + (uid.isEmpty() ? "0" : "1")
                        + ", puid=" + (puid.isEmpty() ? "0" : "1") + "）");
                return result.toString();
            }
            FormBody form = new FormBody.Builder()
                    .add("lx", "2").add("fid", fid).add("uid", uid).add("puid", puid)
                    .add("pg", "1").add("rep", "0").add("t", t).add("k", k)
                    .add("up", "1").add("ls", "1").add("pwd", pwd == null ? "" : pwd)
                    .build();
            String jsonText = postForm("https://apifile2.woozooo.com/ajaxfolder.php?file=" + fid, form, folderUrl);
            JSONObject root = new JSONObject(jsonText);
            if (root.optInt("zt", 0) != 1) {
                result.put("ok", false);
                result.put("error", root.optString("info", "分享文件夹访问失败"));
                return result.toString();
            }
            JSONArray list = root.optJSONArray("text");
            String bestVersion = "";
            String bestName = "";
            String bestId = "";
            String bestSize = "";
            Pattern verPat = Pattern.compile("BiliClient-(\\d+(?:\\.\\d+)*)-release\\.apk", Pattern.CASE_INSENSITIVE);
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    JSONObject item = list.optJSONObject(i);
                    if (item == null) continue;
                    String name = item.optString("name_all", item.optString("name", ""));
                    Matcher m = verPat.matcher(name);
                    if (!m.find()) continue;
                    String ver = m.group(1);
                    if (bestVersion.isEmpty() || compareVersions(ver, bestVersion) > 0) {
                        bestVersion = ver;
                        bestName = name;
                        bestId = item.optString("id", "");
                        bestSize = item.optString("size", "");
                    }
                }
            }
            if (bestVersion.isEmpty() || bestId.isEmpty()) {
                result.put("ok", false);
                result.put("error", "未找到 BiliClient 安装包");
                return result.toString();
            }
            String origin = "";
            Matcher om = Pattern.compile("^(https://[^/]+)").matcher(folderUrl);
            if (om.find()) origin = om.group(1);
            result.put("ok", true);
            result.put("version", bestVersion);
            result.put("name", bestName);
            result.put("shareId", bestId);
            result.put("size", bestSize);
            result.put("filePageUrl", origin + "/" + bestId);
            return result.toString();
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("error", e.getMessage() == null ? "网络错误" : e.getMessage());
            } catch (Exception ignored) {
            }
            return result.toString();
        }
    }

    /** 解析蓝奏云单文件分享页，返回可下载的直链。 */
    public static String resolveDirectUrl(String filePageUrl) throws Exception {
        if (filePageUrl == null || !filePageUrl.startsWith("https://")) return "";
        String html = getText(filePageUrl, "");
        String fid = match(html, "var\\s+fid\\s*=\\s*(\\d+)", 1);
        if (fid.isEmpty()) fid = match(html, "ajaxfiles\\.php\\?file=(\\d+)", 1);
        String ifr = match(html, "<iframe[^>]+src=[\"']([^\"']+)[\"']", 1);
        if (fid.isEmpty() || ifr.isEmpty()) return "";
        String fnUrl = new java.net.URL(new java.net.URL(filePageUrl), ifr).toString();
        String fnHtml = getText(fnUrl, filePageUrl);
        String wp = findJsVarValue(fnHtml, "sign", "var\\s+wp_sign\\s*=\\s*'([^']+)'");
        String aj = findJsVarValue(fnHtml, "websignkey", "var\\s+ajaxdata\\s*=\\s*'([^']+)'");
        if (wp.isEmpty() || aj.isEmpty()) return "";
        String origin = "";
        Matcher om = Pattern.compile("^(https://[^/]+)").matcher(filePageUrl);
        if (om.find()) origin = om.group(1);
        FormBody form = new FormBody.Builder()
                .add("action", "downprocess")
                .add("websignkey", aj).add("signs", aj).add("sign", wp)
                .add("websign", "").add("kd", "1").add("ves", "1")
                .build();
        String jsonText = postForm(origin + "/ajaxfiles.php?file=" + fid, form, fnUrl);
        JSONObject root = new JSONObject(jsonText);
        if (root.optInt("zt", 0) != 1) return "";
        String dom = root.optString("dom", "");
        String url = root.optString("url", "");
        if (dom.isEmpty() || url.isEmpty()) return "";
        return dom + "/file/" + url;
    }
}
