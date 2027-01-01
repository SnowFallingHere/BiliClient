package com.example.biliclient;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 外置插件存储：插件不随 APK 打包，由用户通过 ADB 或文件管理器放入应用目录后按需加载。
 * 优先读取应用外部文件目录（/sdcard/Android/data/<pkg>/files/plugins），
 * 其次读取内部目录（files/plugins，debug 可用 run-as 写入）。
 */
public class PluginStore {

    private static final Pattern NAME_PATTERN = Pattern.compile("@name\\s+([^\\r\\n]+)");

    private static List<File> pluginDirs(Context ctx) {
        List<File> dirs = new ArrayList<>();
        try {
            File ext = ctx.getExternalFilesDir(null);
            if (ext != null) {
                File p = new File(ext, "plugins");
                if (!p.exists()) p.mkdirs();
                dirs.add(p);
            }
        } catch (Exception ignored) {
        }
        try {
            File p = new File(ctx.getFilesDir(), "plugins");
            if (!p.exists()) p.mkdirs();
            dirs.add(p);
        } catch (Exception ignored) {
        }
        return dirs;
    }

    public static String list(Context ctx) {
        JSONArray arr = new JSONArray();
        Set<String> seen = new HashSet<>();
        try {
            for (int d = 0; d < pluginDirs(ctx).size(); d++) {
                File dir = pluginDirs(ctx).get(d);
                File[] files = dir.listFiles();
                if (files == null) continue;
                for (File f : files) {
                    if (f == null || !f.isFile()) continue;
                    String name = f.getName();
                    if (name.startsWith(".") || !name.toLowerCase(Locale.ROOT).endsWith(".js")) continue;
                    if (seen.contains(name)) continue;
                    try {
                        if (f.length() <= 0) continue;
                        seen.add(name);
                        JSONObject o = new JSONObject();
                        o.put("name", name);
                        o.put("title", parseTitle(f, name));
                        o.put("size", f.length());
                        o.put("mtime", f.lastModified());
                        o.put("desc", formatSize(f.length()));
                        arr.put(o);
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    public static String read(Context ctx, String fileName) {
        try {
            if (fileName == null || fileName.isEmpty()) return "";
            String safe = new File(fileName).getName();
            if (!safe.equals(fileName) || safe.contains("..") || !safe.toLowerCase(Locale.ROOT).endsWith(".js")) return "";
            for (File dir : pluginDirs(ctx)) {
                File f = new File(dir, safe);
                if (f.isFile() && f.length() > 0) {
                    return readText(f);
                }
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    private static String readText(File f) throws Exception {
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String parseTitle(File f, String fileName) {
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while (total < 512 * 1024 && (n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                total += n;
            }
            if (total > 0) {
                String head = new String(out.toByteArray(), StandardCharsets.UTF_8);
                Matcher m = NAME_PATTERN.matcher(head);
                if (m.find()) {
                    String t = m.group(1).trim();
                    if (!t.isEmpty()) return t;
                }
            }
        } catch (Exception ignored) {
        }
        String base = fileName;
        if (base.toLowerCase(Locale.ROOT).endsWith(".js")) base = base.substring(0, base.length() - 3);
        return base.replace('_', ' ');
    }

    private static String formatSize(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return String.format(Locale.ROOT, "%.1f KB", bytes / 1024.0);
        return String.format(Locale.ROOT, "%.2f MB", bytes / (1024.0 * 1024.0));
    }
}
