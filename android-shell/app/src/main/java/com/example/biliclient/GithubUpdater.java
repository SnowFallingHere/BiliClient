package com.example.biliclient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** GitHub Releases 更新源：读取仓库最新 release 的 APK 附件信息（稳定直链，无验证页/风控）。 */
public class GithubUpdater {
    private static final String UA = "Thi-BiliBili-Client";
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .followRedirects(true)
            .build();

    public static String latestApkJson(String repo) {
        JSONObject result = new JSONObject();
        try {
            if (repo == null || !repo.matches("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")) {
                result.put("ok", false);
                result.put("error", "仓库地址无效");
                return result.toString();
            }
            Request req = new Request.Builder()
                    .url("https://api.github.com/repos/" + repo + "/releases/latest")
                    .header("User-Agent", UA)
                    .header("Accept", "application/vnd.github+json")
                    .build();
            Response resp = CLIENT.newCall(req).execute();
            String bodyText;
            try {
                ResponseBody body = resp.body();
                if (!resp.isSuccessful() || body == null) {
                    result.put("ok", false);
                    result.put("error", "GitHub HTTP " + resp.code());
                    return result.toString();
                }
                bodyText = body.string();
            } finally {
                try { resp.close(); } catch (Exception ignored) {}
            }
            JSONObject release = new JSONObject(bodyText);
            String tag = release.optString("tag_name", "");
            String version = tag.startsWith("v") || tag.startsWith("V") ? tag.substring(1) : tag;
            String htmlUrl = release.optString("html_url", "");
            String notes = release.optString("body", "");
            JSONArray assets = release.optJSONArray("assets");
            String bestUrl = "";
            String bestName = "";
            long bestSize = 0;
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.optJSONObject(i);
                    if (a == null) continue;
                    String name = a.optString("name", "");
                    String url = a.optString("browser_download_url", "");
                    if (name.isEmpty() || url.isEmpty() || !name.toLowerCase().endsWith(".apk")) continue;
                    boolean better = bestUrl.isEmpty()
                            || (name.toLowerCase().contains("release") && !bestName.toLowerCase().contains("release"));
                    if (better) {
                        bestName = name;
                        bestUrl = url;
                        bestSize = a.optLong("size", 0);
                    }
                }
            }
            if (version.isEmpty() || bestUrl.isEmpty()) {
                result.put("ok", false);
                result.put("error", "未找到 GitHub Release 安装包");
                return result.toString();
            }
            result.put("ok", true);
            result.put("version", version);
            result.put("tagName", tag);
            result.put("name", bestName);
            result.put("size", bestSize);
            result.put("apkUrl", bestUrl);
            result.put("releaseUrl", htmlUrl);
            result.put("notes", notes);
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
}
