package com.example.biliclient;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** 用 Android Keystore 中的 AES-GCM 密钥加密保存登录 Cookie，不落明文 */
public final class CookieVault {

    private static final String TAG = "CookieVault";
    private static final String KEY_ALIAS = "biliclient_cookie_key";
    private static final String PREFS_NAME = "bili_auth";
    private static final String KEY_CIPHERTEXT = "cookies_enc";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private CookieVault() {
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEY_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    public static synchronized void save(Context context, Map<String, String> cookies) {
        try {
            JSONObject json = new JSONObject();
            for (Map.Entry<String, String> entry : cookies.entrySet()) {
                json.put(entry.getKey(), entry.getValue());
            }
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] iv = cipher.getIV();
            byte[] encrypted = cipher.doFinal(json.toString().getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[1 + iv.length + encrypted.length];
            combined[0] = (byte) iv.length;
            System.arraycopy(iv, 0, combined, 1, iv.length);
            System.arraycopy(encrypted, 0, combined, 1 + iv.length, encrypted.length);
            prefs(context).edit()
                    .putString(KEY_CIPHERTEXT, Base64.encodeToString(combined, Base64.NO_WRAP))
                    .apply();
        } catch (Exception e) {
            // 加密失败就不落盘，避免退化成明文存储
            Log.w(TAG, "save failed", e);
        }
    }

    public static synchronized Map<String, String> load(Context context) {
        Map<String, String> result = new HashMap<>();
        String encoded = prefs(context).getString(KEY_CIPHERTEXT, null);
        if (encoded == null || encoded.isEmpty()) {
            return result;
        }
        try {
            byte[] combined = Base64.decode(encoded, Base64.NO_WRAP);
            int ivLength = combined[0] & 0xFF;
            if (ivLength <= 0 || combined.length <= 1 + ivLength) {
                return result;
            }
            byte[] iv = new byte[ivLength];
            byte[] encrypted = new byte[combined.length - 1 - ivLength];
            System.arraycopy(combined, 1, iv, 0, ivLength);
            System.arraycopy(combined, 1 + ivLength, encrypted, 0, encrypted.length);

            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            String jsonText = new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
            JSONObject json = new JSONObject(jsonText);
            Iterator<String> keys = json.keys();
            while (keys.hasNext()) {
                String name = keys.next();
                result.put(name, json.optString(name));
            }
        } catch (Exception e) {
            Log.w(TAG, "load failed, clearing", e);
            clear(context);
            result.clear();
        }
        return result;
    }

    public static synchronized void clear(Context context) {
        prefs(context).edit().remove(KEY_CIPHERTEXT).apply();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }
}
