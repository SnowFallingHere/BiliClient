package com.example.biliclient;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.util.Base64;
import android.view.View;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;

/**
 * 原生首帧开屏层：在 WebView 加载完成前直接显示用户开屏图 + LOGO 掠过动画，
 * 之后由 WebView 内 splashOverlay 无缝接管并移除本层。
 * LOGO 优先使用 WebView 预渲染并同步过来的透明 PNG（与页面字体完全一致），无图时回退系统 800 字重字体绘制。
 */
public class SplashOverlayView extends View {

    private static final String PREFS = "bili_native_splash";
    private static final String KEY_CFG = "cfg";
    private static final String KEY_LOGO_W = "logoW";
    private static final String KEY_LOGO_H = "logoH";
    private static final String IMG_NAME = "splash_bg.jpg";
    private static final String LOGO_NAME = "splash_logo.png";
    private static final String LOGO_TEXT = "哔哩哔哩";

    private final float density;

    private boolean contain = false;
    private float userScale = 1f;
    private float posX = 0.5f;
    private float posY = 0.5f;
    private boolean maskOn = false;
    private float frost = 0.35f;
    private float dim = 0.25f;
    private float logoX = 0.5f;
    private float logoY = 0.5f;
    private int accent = 0xFFFB7299;

    private Bitmap bg;
    private boolean hasImage = false;
    private Bitmap logoBmp;
    private float logoLogicalW = 0f;
    private float logoLogicalH = 0f;

    private final Matrix bmpMatrix = new Matrix();
    private final Paint bmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
    private final Paint logoBmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG | Paint.ANTI_ALIAS_FLAG);
    private final Paint tintPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint logoPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Rect srcRect = new Rect();
    private final RectF dstRect = new RectF();

    public SplashOverlayView(Context ctx, long launchStartUptime) {
        super(ctx);
        density = ctx.getResources().getDisplayMetrics().density;
        Typeface tf;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            tf = Typeface.create(Typeface.SANS_SERIF, 800, false);
        } else {
            tf = Typeface.create("sans-serif-black", Typeface.BOLD);
        }
        logoPaint.setTypeface(tf);
        logoPaint.setTextSize(30f * density);
        logoPaint.setLetterSpacing(2f / 30f);
        logoPaint.setShadowLayer(14f * density, 0f, 2f * density, 0x73000000);
        loadConfig(ctx);
        loadBitmap(ctx);
        loadLogoBitmap(ctx);
    }

    static File imageFile(Context ctx) {
        return new File(ctx.getFilesDir(), IMG_NAME);
    }

    static File logoFile(Context ctx) {
        return new File(ctx.getFilesDir(), LOGO_NAME);
    }

    static void saveConfig(Context ctx, String json) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            sp.edit().putString(KEY_CFG, json == null ? "" : json).apply();
        } catch (Exception ignored) {
        }
    }

    static void saveImage(Context ctx, String dataUrl) {
        writeDataUrl(ctx, IMG_NAME, dataUrl);
    }

    static void saveLogo(Context ctx, String dataUrl, int logicalW, int logicalH) {
        writeDataUrl(ctx, LOGO_NAME, dataUrl);
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            sp.edit().putFloat(KEY_LOGO_W, Math.max(0f, logicalW)).putFloat(KEY_LOGO_H, Math.max(0f, logicalH)).apply();
        } catch (Exception ignored) {
        }
    }

    private static void writeDataUrl(Context ctx, String name, String dataUrl) {
        try {
            File f = new File(ctx.getFilesDir(), name);
            if (dataUrl == null || dataUrl.isEmpty()) {
                if (f.exists()) f.delete();
                return;
            }
            int idx = dataUrl.indexOf(',');
            String b64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            File tmp = new File(ctx.getFilesDir(), name + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
                fos.flush();
            }
            if (f.exists()) f.delete();
            if (!tmp.renameTo(f)) {
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    fos.write(bytes);
                }
                tmp.delete();
            }
        } catch (Exception ignored) {
        }
    }

    public void reloadConfig() {
        Context ctx = getContext();
        loadConfig(ctx);
        loadLogoBitmap(ctx);
        postInvalidateOnAnimation();
    }

    private int parseColorSafe(String s, int fallback) {
        try {
            if (s == null) return fallback;
            s = s.trim();
            if (s.startsWith("#")) return Color.parseColor(s);
            if (s.startsWith("rgb")) {
                String[] parts = s.substring(s.indexOf('(') + 1, s.indexOf(')')).split(",");
                if (parts.length >= 3) {
                    int r = Integer.parseInt(parts[0].trim());
                    int g = Integer.parseInt(parts[1].trim());
                    int b = Integer.parseInt(parts[2].trim());
                    return Color.rgb(r, g, b);
                }
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private void loadConfig(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = sp.getString(KEY_CFG, "");
            if (raw == null || raw.isEmpty()) return;
            JSONObject o = new JSONObject(raw);
            contain = "contain".equals(o.optString("fit", "cover"));
            userScale = Math.max(1f, Math.min(2.2f, (float) o.optDouble("scale", 100) / 100f));
            posX = Math.max(0f, Math.min(1f, (float) o.optDouble("posX", 50) / 100f));
            posY = Math.max(0f, Math.min(1f, (float) o.optDouble("posY", 50) / 100f));
            maskOn = o.optBoolean("maskOn", false);
            frost = Math.max(0f, Math.min(1f, (float) o.optDouble("frost", 35) / 100f));
            dim = Math.max(0f, Math.min(0.8f, (float) o.optDouble("dim", 25) / 100f));
            logoX = Math.max(0f, Math.min(1f, (float) o.optDouble("logoX", 50) / 100f));
            logoY = Math.max(0f, Math.min(1f, (float) o.optDouble("logoY", 50) / 100f));
            accent = parseColorSafe(o.optString("accent", "#FB7299"), 0xFFFB7299);
        } catch (Exception ignored) {
        }
    }

    private void loadBitmap(Context ctx) {
        try {
            File f = imageFile(ctx);
            if (f.exists() && f.length() > 0) {
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                bg = BitmapFactory.decodeFile(f.getAbsolutePath(), opts);
                hasImage = bg != null;
            }
        } catch (Exception ignored) {
            bg = null;
            hasImage = false;
        }
    }

    private void loadLogoBitmap(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            float lw = sp.getFloat(KEY_LOGO_W, 0f);
            float lh = sp.getFloat(KEY_LOGO_H, 0f);
            File f = logoFile(ctx);
            if (f.exists() && f.length() > 0 && lw > 0 && lh > 0) {
                Bitmap b = BitmapFactory.decodeFile(f.getAbsolutePath());
                if (b != null) {
                    logoBmp = b;
                    logoLogicalW = lw;
                    logoLogicalH = lh;
                    return;
                }
            }
        } catch (Exception ignored) {
        }
        logoBmp = null;
        logoLogicalW = 0f;
        logoLogicalH = 0f;
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        updateBitmapMatrix(w, h);
    }

    private void updateBitmapMatrix(int w, int h) {
        if (bg == null || w <= 0 || h <= 0) return;
        float iw = bg.getWidth(), ih = bg.getHeight();
        if (iw <= 0 || ih <= 0) return;
        float base = contain ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
        float fitW = iw * base, fitH = ih * base;
        float offX = (w - fitW) * posX;
        float offY = (h - fitH) * posY;
        bmpMatrix.reset();
        bmpMatrix.postScale(base, base);
        bmpMatrix.postTranslate(offX, offY);
        bmpMatrix.postScale(userScale, userScale, w / 2f, h / 2f);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        int w = getWidth(), h = getHeight();
        canvas.drawColor(Color.BLACK);
        if (hasImage && bg != null) {
            updateBitmapMatrix(w, h);
            try {
                canvas.drawBitmap(bg, bmpMatrix, bmpPaint);
            } catch (Exception ignored) {
            }
        }
        if (maskOn) {
            int da = Math.round(dim * 255f);
            if (da > 0) {
                tintPaint.setColor(Color.argb(da, 0, 0, 0));
                canvas.drawRect(0, 0, w, h, tintPaint);
            }
            int fa = Math.round(frost * 0.28f * 255f);
            if (fa > 0) {
                tintPaint.setColor(Color.argb(fa, 255, 255, 255));
                canvas.drawRect(0, 0, w, h, tintPaint);
            }
        }
        drawLogo(canvas, w, h);
    }

    /* 静态 LOGO：与 WebView 内的 LOGO 位置/大小一致，退场动画改由 WebView 内归位顶栏完成 */
    private void drawLogo(Canvas canvas, int w, int h) {
        if (w <= 0 || h <= 0) return;
        float cx = w * logoX;
        float cy = h * logoY;
        if (logoBmp != null && logoLogicalW > 0f && logoLogicalH > 0f) {
            float dw = logoLogicalW * density;
            float dh = logoLogicalH * density;
            dstRect.set(cx - dw / 2f, cy - dh / 2f, cx + dw / 2f, cy + dh / 2f);
            srcRect.set(0, 0, logoBmp.getWidth(), logoBmp.getHeight());
            logoBmpPaint.setAlpha(255);
            try {
                canvas.drawBitmap(logoBmp, srcRect, dstRect, logoBmpPaint);
            } catch (Exception ignored) {
            }
            return;
        }
        /* 回退：无预渲染图时用接近 CSS 的 800 字重文字绘制 */
        logoPaint.setColor(accent);
        logoPaint.setAlpha(255);
        Paint.FontMetrics fm = logoPaint.getFontMetrics();
        float baseline = -(fm.ascent + fm.descent) / 2f;
        float textW = logoPaint.measureText(LOGO_TEXT);
        canvas.save();
        canvas.translate(cx, cy);
        canvas.drawText(LOGO_TEXT, -textW / 2f, baseline, logoPaint);
        canvas.restore();
    }
}
