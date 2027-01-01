package com.example.biliclient;

import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import okhttp3.Call;
import okhttp3.ConnectionPool;
import okhttp3.Dispatcher;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * 本机媒体代理：只监听 127.0.0.1，负责把 B 站 CDN 的渐进流/HLS 分片以 no-store 流式转发给 WebView。
 * 不落盘、不整文件读入内存，支持单区间 Range、取消连接和 HLS 播放列表重写。
 */
public class MediaProxyServer {
    private static final String TAG = "BiliMediaProxy";
    private static final long TOKEN_TTL_MS = 2 * 60 * 60 * 1000L;
    private static final int MAX_TOKENS = 4000;
    private static final int MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
    private static final int COPY_BUFFER = 64 * 1024;
    private static final int MAX_PREFETCH_PER_ITEM = 8 * 1024 * 1024;
    private static final int MIN_PREFETCH_PER_ITEM = 64 * 1024;
    private static final long MAX_PREFETCH_MEMORY = 64L * 1024 * 1024;
    private static final int PREFETCH_INITIAL_CAP = 512 * 1024;

    private final String userAgent;
    private final OkHttpClient client;
    private final ServerSocket serverSocket;
    private final int port;
    private final ExecutorService acceptExecutor = Executors.newSingleThreadExecutor(r -> daemon(r, "MediaProxyAccept"));
    private final ExecutorService workerExecutor = Executors.newCachedThreadPool(r -> daemon(r, "MediaProxyWorker"));
    private final AtomicBoolean running = new AtomicBoolean(true);
    private final SecureRandom random = new SecureRandom();
    private final ConcurrentHashMap<String, Entry> entries = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> urlToToken = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, java.util.Set<String>> parentChildren = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, Call>> activeCalls = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, PrefetchCache> prefetchCaches = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Call> prefetchCalls = new ConcurrentHashMap<>();
    private final Object prefetchBudgetLock = new Object();
    private final AtomicInteger prefetchCount = new AtomicInteger(0);
    private final AtomicInteger prefetchHits = new AtomicInteger(0);
    private final AtomicLong prefetchBytes = new AtomicLong(0);
    private final AtomicInteger prefetchEvictions = new AtomicInteger(0);
    private final AtomicInteger activeConnections = new AtomicInteger(0);
    private final AtomicInteger totalRequests = new AtomicInteger(0);
    private final AtomicInteger hlsPlaylistRequests = new AtomicInteger(0);
    private final AtomicInteger activeMediaRequests = new AtomicInteger(0);
    private final AtomicLong totalBytesOut = new AtomicLong(0);
    private final AtomicLong totalUpstreamBytes = new AtomicLong(0);
    private final AtomicInteger requestSeq = new AtomicInteger(0);
    private final AtomicLong cancelledCalls = new AtomicLong(0);

    private static Thread daemon(Runnable r, String name) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        return t;
    }

    private static class PrefetchCache {
        final String token;
        final int maxBytes;
        final int requestedBytes;
        volatile int targetBytes;
        byte[] data = new byte[0];
        int length = 0;
        volatile long totalLen = -1;
        volatile String contentType;
        volatile boolean done;
        volatile boolean aborted;
        volatile long lastAccessAt;

        PrefetchCache(String token, int maxBytes, int requestedBytes) {
            this.token = token;
            this.maxBytes = maxBytes;
            this.requestedBytes = requestedBytes;
            this.targetBytes = requestedBytes;
            this.lastAccessAt = System.currentTimeMillis();
        }
    }

    public static class Entry {
        final List<String> urls;
        volatile String selectedUrl;
        final boolean playlist;
        final String key;
        final String parentToken;
        final long createdAt;
        volatile long lastAccessAt;
        volatile long expiresAt;

        Entry(List<String> urls, boolean playlist, String key, String parentToken) {
            this.urls = new java.util.concurrent.CopyOnWriteArrayList<>(urls);
            this.selectedUrl = urls.get(0);
            this.playlist = playlist;
            this.key = key;
            this.parentToken = parentToken;
            this.createdAt = System.currentTimeMillis();
            this.lastAccessAt = this.createdAt;
            this.expiresAt = this.createdAt + TOKEN_TTL_MS;
        }
    }

    public MediaProxyServer(String userAgent) throws IOException {
        this.userAgent = (userAgent == null || userAgent.isEmpty())
                ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
                : userAgent;
        Dispatcher dispatcher = new Dispatcher();
        dispatcher.setMaxRequests(64);
        dispatcher.setMaxRequestsPerHost(16);
        this.client = new OkHttpClient.Builder()
                .dispatcher(dispatcher)
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(25, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .followRedirects(true)
                .followSslRedirects(true)
                .retryOnConnectionFailure(true)
                .connectionPool(new ConnectionPool(32, 5, TimeUnit.MINUTES))
                .addNetworkInterceptor(chain -> {
                    // 域名白名单只用于注册入口；这里只拦截内网/本机地址，
                    // 允许 B 站 CDN 302 到 PCDN 边缘域（yirujs/mountaintoys 等轮换域名）
                    Request req = chain.request();
                    if (isPrivateOrLocal(req.url().host())) {
                        throw new IOException("blocked private upstream host: " + req.url().host());
                    }
                    return chain.proceed(req);
                })
                .build();
        this.serverSocket = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
        this.port = serverSocket.getLocalPort();
        acceptExecutor.execute(this::acceptLoop);
    }

    public int getPort() {
        return port;
    }

    public void shutdown() {
        if (!running.compareAndSet(true, false)) return;
        try { serverSocket.close(); } catch (Exception ignored) {}
        for (ConcurrentHashMap<String, Call> map : activeCalls.values()) {
            for (Call c : map.values()) {
                try { c.cancel(); } catch (Exception ignored) {}
            }
        }
        activeCalls.clear();
        for (Call c : prefetchCalls.values()) {
            try { c.cancel(); } catch (Exception ignored) {}
        }
        prefetchCalls.clear();
        prefetchCaches.clear();
        entries.clear();
        urlToToken.clear();
        parentChildren.clear();
        workerExecutor.shutdownNow();
        acceptExecutor.shutdownNow();
    }

    private void acceptLoop() {
        while (running.get()) {
            try {
                Socket socket = serverSocket.accept();
                if (!running.get()) { closeQuietly(socket); break; }
                workerExecutor.execute(() -> handleConnection(socket));
            } catch (Exception e) {
                if (running.get()) Log.w(TAG, "accept error: " + e.getMessage());
                else break;
            }
        }
    }

    private void handleConnection(Socket socket) {
        int connId = activeConnections.incrementAndGet();
        int reqId = requestSeq.incrementAndGet();
        String requestId = "r" + reqId;
        Call call = null;
        String token = null;
        Entry entry = null;
        boolean countedMedia = false;
        long startedAt = System.currentTimeMillis();
        long sentBytes = 0;
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(20000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) { writeText(out, 400, "Bad Request", "text/plain", "bad request"); return; }
            String method = parts[0].toUpperCase(Locale.US);
            String target = parts[1];
            Map<String, String> headers = new HashMap<>();
            String line;
            int headerCount = 0;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                if (++headerCount > 100) break;
                int colon = line.indexOf(':');
                if (colon > 0) {
                    headers.put(line.substring(0, colon).trim().toLowerCase(Locale.US), line.substring(colon + 1).trim());
                }
            }
            if ("OPTIONS".equals(method)) {
                writePreflight(out);
                return;
            }
            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                writeText(out, 405, "Method Not Allowed", "text/plain", "method not allowed");
                return;
            }
            String path = target;
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            boolean isPlaylistEndpoint = false;
            if (path.startsWith("/media/")) {
                token = path.substring("/media/".length());
            } else if (path.startsWith("/hls/")) {
                token = path.substring("/hls/".length());
                if (token.endsWith(".m3u8")) token = token.substring(0, token.length() - 5);
                isPlaylistEndpoint = true;
            } else {
                writeText(out, 404, "Not Found", "text/plain", "not found");
                return;
            }
            if (token == null || token.isEmpty() || token.length() > 96) {
                writeText(out, 404, "Not Found", "text/plain", "invalid token");
                return;
            }
            entry = entries.get(token);
            if (entry == null || entry.expiresAt < System.currentTimeMillis()) {
                if (entry != null) removeEntry(token, entry);
                writeText(out, 404, "Not Found", "text/plain", "token expired");
                return;
            }
            if (entry.playlist != isPlaylistEndpoint) {
                // 允许用媒体端点访问播放列表会被拒绝，保持 token 类型一致
                writeText(out, 404, "Not Found", "text/plain", "token type mismatch");
                return;
            }
            entry.lastAccessAt = System.currentTimeMillis();
            totalRequests.incrementAndGet();
            if (entry.playlist) {
                hlsPlaylistRequests.incrementAndGet();
                handlePlaylist(out, method, entry, token, requestId);
                return;
            }
            activeMediaRequests.incrementAndGet();
            countedMedia = true;
            String range = headers.get("range");
            if (tryServePrefetched(out, method, range, token, requestId, entry, startedAt)) {
                return;
            }
            // 记录当前继续使用的候选集合
            String ifRange = headers.get("if-range");
            List<String> candidates = new ArrayList<>();
            if (entry.selectedUrl != null) candidates.add(entry.selectedUrl);
            for (String cu : entry.urls) {
                if (cu != null && !candidates.contains(cu)) candidates.add(cu);
            }
            Response resp = null;
            Call usedCall = null;
            Exception lastErr = null;
            for (int ci = 0; ci < candidates.size(); ci++) {
                String targetUrl = candidates.get(ci);
                Request.Builder rb = new Request.Builder()
                        .url(targetUrl)
                        .header("User-Agent", userAgent)
                        .header("Referer", "https://www.bilibili.com/")
                        .header("Accept-Encoding", "identity")
                        .header("Connection", "close");
                if (range != null && !range.isEmpty()) rb.header("Range", range);
                if (ifRange != null && !ifRange.isEmpty()) rb.header("If-Range", ifRange);
                Call tryCall = client.newCall(rb.build());
                String callKey = requestId + "_" + ci;
                registerCall(token, callKey, tryCall);
                try {
                    Response tryResp = tryCall.execute();
                    int tc = tryResp.code();
                    if (tc == 200 || tc == 206 || tc == 416) {
                        resp = tryResp;
                        usedCall = tryCall;
                        entry.selectedUrl = targetUrl;
                        break;
                    }
                    closeQuietly(tryResp.body());
                    lastErr = new IOException("upstream HTTP " + tc);
                } catch (Exception ce) {
                    lastErr = ce;
                }
                unregisterCall(token, callKey);
                dropBadCandidate(entry, targetUrl);
            }
            call = usedCall;
            if (resp == null) {
                throw lastErr != null ? lastErr : new IOException("no upstream candidate");
            }
            if (call != null) registerCall(token, requestId, call);
            int upstreamCode = resp.code();
            String upstreamHost = resp.request().url().host();
            ResponseBody body = resp.body();
            long upstreamLen = body != null ? body.contentLength() : -1L;
            String contentType = resp.header("Content-Type");
            if (contentType == null || contentType.isEmpty()) contentType = guessContentType(entry.selectedUrl != null ? entry.selectedUrl : entry.urls.get(0));
            String upstreamRange = resp.header("Content-Range");
            String acceptRanges = resp.header("Accept-Ranges");

            RangeSpec spec = parseRange(range);
            long[] slice = null;
            int outCode;
            String outRange = null;
            long outLen = -1;

            if (range != null && !range.isEmpty() && spec != null && upstreamCode == 200) {
                // CDN 没有按 Range 返回时，在本机对流式响应做偏移切分，绝不能把完整 200 错标 206
                long total = upstreamLen;
                long start = spec.start >= 0 ? spec.start : (total >= 0 ? Math.max(0, total - spec.suffix) : -1);
                long end = spec.end >= 0 ? spec.end : (total >= 0 ? total - 1 : -1);
                if (total >= 0) {
                    if (start < 0 || start >= total || (spec.end >= 0 && spec.end < start)) {
                        writeRangeNotSatisfiable(out, total);
                        closeQuietly(body);
                        return;
                    }
                    end = Math.min(end < 0 ? total - 1 : end, total - 1);
                    slice = new long[]{start, end};
                    outCode = 206;
                    outRange = "bytes " + start + "-" + end + "/" + total;
                    outLen = end - start + 1;
                } else if (start == 0 && spec.end < 0) {
                    outCode = 200;
                    outLen = upstreamLen;
                } else {
                    Log.w(TAG, requestId + " CDN ignored Range with unknown length, token=" + shortToken(token));
                    writeText(out, 416, "Range Not Satisfiable", "text/plain", "range unavailable");
                    closeQuietly(body);
                    return;
                }
            } else if (upstreamCode == 206) {
                outCode = 206;
                outRange = upstreamRange;
                outLen = upstreamLen;
                if (outLen < 0 && upstreamRange != null) outLen = parseContentRangeLength(upstreamRange);
            } else if (upstreamCode == 416) {
                String cr = resp.header("Content-Range");
                writeRangeNotSatisfiable(out, parseContentRangeTotal(cr));
                closeQuietly(body);
                return;
            } else if (upstreamCode >= 200 && upstreamCode < 300) {
                outCode = upstreamCode;
                outLen = upstreamLen;
            } else {
                writeText(out, 502, "Bad Gateway", "text/plain", "upstream HTTP " + upstreamCode);
                closeQuietly(body);
                return;
            }

            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 ").append(outCode).append(' ')
                    .append(outCode == 206 ? "Partial Content" : (outCode == 200 ? "OK" : "OK")).append("\r\n");
            writeCommonHeaders(head, contentType, outCode == 206 || acceptRanges != null);
            if (outRange != null) head.append("Content-Range: ").append(outRange).append("\r\n");
            if (outLen >= 0) head.append("Content-Length: ").append(outLen).append("\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            out.flush();

            if ("HEAD".equals(method)) {
                closeQuietly(body);
                return;
            }
            if (body == null) { out.flush(); return; }
            InputStream stream = body.byteStream();
            long bufferCap = Long.MAX_VALUE;
            if (slice != null) {
                long skip = slice[0];
                while (skip > 0) {
                    long s = stream.skip(skip);
                    if (s <= 0) {
                        if (stream.read() < 0) break;
                        s = 1;
                    }
                    skip -= s;
                }
                bufferCap = slice[1] - slice[0] + 1;
            } else if (outLen >= 0) {
                bufferCap = outLen;
            }
            byte[] buf = new byte[COPY_BUFFER];
            long remaining = bufferCap;
            while (remaining > 0) {
                int want = (int) Math.min(buf.length, remaining);
                int n = stream.read(buf, 0, want);
                if (n < 0) break;
                out.write(buf, 0, n);
                sentBytes += n;
                totalBytesOut.addAndGet(n);
                totalUpstreamBytes.addAndGet(n);
                remaining -= n;
            }
            out.flush();
            Log.d(TAG, requestId + " media token=" + shortToken(token) + " host=" + upstreamHost
                    + " range=" + (range == null ? "-" : range) + " status=" + outCode
                    + " type=" + contentType + " len=" + outLen + " rangeOut=" + (outRange == null ? "-" : outRange)
                    + " bytes=" + sentBytes + " ms=" + (System.currentTimeMillis() - startedAt));
        } catch (Exception e) {
            if (call != null) {
                try { call.cancel(); } catch (Exception ignored) {}
                cancelledCalls.incrementAndGet();
            }
            Log.d(TAG, requestId + " aborted token=" + (token == null ? "-" : shortToken(token))
                    + " bytes=" + sentBytes + " ms=" + (System.currentTimeMillis() - startedAt)
                    + " err=" + e.getClass().getSimpleName() + ":" + e.getMessage());
        } finally {
            if (call != null && token != null) unregisterCall(token, requestId);
            if (countedMedia) activeMediaRequests.decrementAndGet();
            activeConnections.decrementAndGet();
            closeQuietly(socket);
        }
    }

    private boolean tryServePrefetched(OutputStream out, String method, String rangeHeader,
                                       String token, String requestId, Entry entry, long startedAt) {
        PrefetchCache cache = prefetchCaches.get(token);
        if (cache == null) return false;
        byte[] data;
        int len;
        long total;
        String contentType;
        synchronized (prefetchBudgetLock) {
            if (prefetchCaches.get(token) != cache) return false;
            data = cache.data;
            len = cache.length;
            total = cache.totalLen;
            contentType = cache.contentType;
        }
        if (len <= 0 || total <= 0) return false;
        boolean partial = rangeHeader != null && !rangeHeader.isEmpty();
        RangeSpec spec = parseRange(rangeHeader);
        long start;
        long end;
        if (partial) {
            if (spec == null) return false; // 多区间等异常请求交给上游原样处理
            start = spec.start >= 0 ? spec.start : Math.max(0, total - spec.suffix);
            end = spec.end >= 0 ? spec.end : total - 1;
            if (start < 0 || start >= total || end < start) return false;
            if (end >= total) end = total - 1;
        } else {
            start = 0;
            end = total - 1;
        }
        if (start >= len) return false; // 请求范围不在预取前缀内，直接回退上游
        cache.lastAccessAt = System.currentTimeMillis();
        if (contentType == null || contentType.isEmpty()) {
            contentType = guessContentType(entry.selectedUrl != null ? entry.selectedUrl : entry.urls.get(0));
        }
        long outLen = end - start + 1;
        int outCode = partial ? 206 : 200;
        String outRange = partial ? ("bytes " + start + "-" + end + "/" + total) : null;
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(outCode).append(' ')
                .append(outCode == 206 ? "Partial Content" : "OK").append("\r\n");
        writeCommonHeaders(head, contentType, true);
        if (outRange != null) head.append("Content-Range: ").append(outRange).append("\r\n");
        head.append("Content-Length: ").append(outLen).append("\r\n");
        head.append("Connection: close\r\n\r\n");

        Response upResp = null;
        Call upCall = null;
        String callKey = null;
        long sent = 0;
        try {
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            out.flush();
            if ("HEAD".equals(method)) {
                prefetchHits.incrementAndGet();
                return true;
            }
            long prefixEnd = Math.min(end, len - 1);
            int prefixBytes = (int) (prefixEnd - start + 1);
            if (prefixBytes > 0) {
                out.write(data, (int) start, prefixBytes);
                sent += prefixBytes;
                totalBytesOut.addAndGet(prefixBytes);
            }
            prefetchHits.incrementAndGet();
            long remStart = Math.max(start, len);
            if (remStart <= end) {
                long remNeed = end - remStart + 1;
                List<String> candidates = new ArrayList<>();
                if (entry.selectedUrl != null) candidates.add(entry.selectedUrl);
                for (String cu : entry.urls) {
                    if (cu != null && !candidates.contains(cu)) candidates.add(cu);
                }
                for (int ci = 0; ci < candidates.size(); ci++) {
                    String targetUrl = candidates.get(ci);
                    Request req = new Request.Builder()
                            .url(targetUrl)
                            .header("User-Agent", userAgent)
                            .header("Referer", "https://www.bilibili.com/")
                            .header("Accept-Encoding", "identity")
                            .header("Connection", "close")
                            .header("Range", "bytes=" + remStart + "-" + end)
                            .build();
                    Call tryCall = client.newCall(req);
                    String key = requestId + "_pf" + ci;
                    registerCall(token, key, tryCall);
                    try {
                        Response r = tryCall.execute();
                        int c = r.code();
                        if (c == 200 || c == 206) {
                            upResp = r;
                            upCall = tryCall;
                            callKey = key;
                            entry.selectedUrl = targetUrl;
                            break;
                        }
                        closeQuietly(r.body());
                    } catch (Exception ce) {
                        Log.d(TAG, requestId + " prefetch remainder failed host=" + safeHost(targetUrl) + " err=" + ce.getMessage());
                    }
                    unregisterCall(token, key);
                }
                if (upResp == null) throw new IOException("prefetch remainder upstream unavailable");
                ResponseBody ub = upResp.body();
                if (ub == null) throw new IOException("prefetch remainder empty body");
                InputStream stream = ub.byteStream();
                long skip;
                if (upResp.code() == 206) {
                    long rs = parseContentRangeStart(upResp.header("Content-Range"));
                    if (rs < 0) rs = remStart;
                    if (rs > remStart) throw new IOException("unexpected upstream range start " + rs);
                    skip = remStart - rs;
                } else {
                    skip = remStart; // 上游忽略 Range 返回 200，从完整流跳过已缓存前缀
                }
                skipFully(stream, skip);
                byte[] buf = new byte[COPY_BUFFER];
                long remaining = remNeed;
                while (remaining > 0) {
                    int want = (int) Math.min(buf.length, remaining);
                    int n = stream.read(buf, 0, want);
                    if (n < 0) break;
                    out.write(buf, 0, n);
                    sent += n;
                    totalBytesOut.addAndGet(n);
                    totalUpstreamBytes.addAndGet(n);
                    remaining -= n;
                }
            }
            out.flush();
            Log.d(TAG, requestId + " prefetched token=" + shortToken(token)
                    + " range=" + (rangeHeader == null ? "-" : rangeHeader)
                    + " status=" + outCode + " len=" + outLen + " cached=" + prefixBytes
                    + " bytes=" + sent + " ms=" + (System.currentTimeMillis() - startedAt));
            return true;
        } catch (Exception e) {
            if (upCall != null) {
                try { upCall.cancel(); } catch (Exception ignored) {}
                cancelledCalls.incrementAndGet();
            }
            Log.d(TAG, requestId + " prefetched aborted token=" + shortToken(token)
                    + " bytes=" + sent + " ms=" + (System.currentTimeMillis() - startedAt)
                    + " err=" + e.getClass().getSimpleName() + ":" + e.getMessage());
            return true;
        } finally {
            if (callKey != null) unregisterCall(token, callKey);
            if (upResp != null) closeQuietly(upResp.body());
        }
    }

    private void handlePlaylist(OutputStream out, String method, Entry entry, String token, String requestId) throws IOException {
        Call call = null;
        String tokenKey = token;
        try {
            Request req = new Request.Builder()
                    .url(entry.urls.get(0))
                    .header("User-Agent", userAgent)
                    .header("Referer", "https://www.bilibili.com/")
                    .header("Accept-Encoding", "identity")
                    .build();
            call = client.newCall(req);
            registerCall(tokenKey, requestId, call);
            Response resp = call.execute();
            if (!resp.isSuccessful()) {
                writeText(out, 502, "Bad Gateway", "text/plain", "playlist HTTP " + resp.code());
                closeQuietly(resp.body());
                return;
            }
            ResponseBody body = resp.body();
            String raw = readLimited(body, MAX_PLAYLIST_BYTES);
            closeQuietly(body);
            String baseUrl = resp.request().url().toString();
            String rewritten = rewritePlaylist(raw, baseUrl, token);
            if (!entries.containsKey(token)) {
                releaseChildren(token);
                writeTextBestEffort(out, 404, "Not Found", "text/plain", "token released");
                return;
            }
            byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
            StringBuilder head = new StringBuilder();
            head.append("HTTP/1.1 200 OK\r\n");
            writeCommonHeaders(head, "application/vnd.apple.mpegurl", true);
            head.append("Content-Length: ").append(bytes.length).append("\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            if (!"HEAD".equals(method)) out.write(bytes);
            out.flush();
            Log.d(TAG, requestId + " hls token=" + shortToken(token) + " host=" + resp.request().url().host()
                    + " bytes=" + bytes.length + " ms=0");
        } catch (Exception e) {
            writeTextBestEffort(out, 502, "Bad Gateway", "text/plain", "playlist error");
            Log.d(TAG, requestId + " hls aborted token=" + shortToken(token) + " err=" + e.getMessage());
        } finally {
            unregisterCall(tokenKey, requestId);
        }
    }

    private String rewritePlaylist(String content, String baseUrl, String parentToken) {
        String[] lines = content.split("\\r?\\n", -1);
        StringBuilder sb = new StringBuilder(content.length() + 256);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                sb.append(line);
            } else if (trimmed.startsWith("#")) {
                sb.append(rewriteUriAttributes(line, baseUrl, parentToken));
            } else {
                String proxied = proxyForUrl(resolveUrl(baseUrl, trimmed), isPlaylistUrl(trimmed), parentToken);
                sb.append(proxied != null ? proxied : line);
            }
            if (i < lines.length - 1) sb.append('\n');
        }
        return sb.toString();
    }

    private String rewriteUriAttributes(String line, String baseUrl, String parentToken) {
        String upper = line.toUpperCase(Locale.US);
        if (!upper.contains("URI=\"")) return line;
        StringBuilder sb = new StringBuilder(line.length() + 80);
        int idx = 0;
        while (true) {
            int p = line.indexOf("URI=\"", idx);
            if (p < 0) {
                sb.append(line.substring(idx));
                break;
            }
            sb.append(line, idx, p + 5);
            int end = line.indexOf('"', p + 5);
            if (end < 0) {
                sb.append(line.substring(p + 5));
                break;
            }
            String uri = line.substring(p + 5, end);
            String resolved = resolveUrl(baseUrl, uri);
            boolean playlist = upper.contains("EXT-X-MEDIA")
                    || upper.contains("EXT-X-I-FRAME-STREAM-INF")
                    || isPlaylistUrl(uri);
            String proxied = proxyForUrl(resolved, playlist, parentToken);
            sb.append(proxied != null ? proxied : uri);
            idx = end;
        }
        return sb.toString();
    }

    private String resolveUrl(String base, String ref) {
        try {
            if (ref == null || ref.isEmpty()) return null;
            if (ref.startsWith("data:") || ref.startsWith("skd:")) return null;
            return new java.net.URL(new java.net.URL(base), ref).toString();
        } catch (Exception e) {
            return null;
        }
    }

    private boolean isPlaylistUrl(String url) {
        if (url == null) return false;
        String clean = url;
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        int h = clean.indexOf('#');
        if (h >= 0) clean = clean.substring(0, h);
        return clean.toLowerCase(Locale.US).endsWith(".m3u8");
    }

    private String proxyForUrl(String url, boolean playlist, String parentToken) {
        if (url == null || url.isEmpty()) return null;
        try {
            java.net.URL u = new java.net.URL(url);
            if (!isAllowedUrl(u)) return null;
        } catch (Exception e) {
            return null;
        }
        List<String> urls = new ArrayList<>();
        urls.add(url);
        String token = registerUrls(urls, playlist, parentToken);
        if (token == null) return null;
        return "http://127.0.0.1:" + port + (playlist ? "/hls/" : "/media/") + token + (playlist ? ".m3u8" : "");
    }

    public String registerMediaUrl(String url) {
        if (!validUpstreamUrl(url)) return null;
        List<String> urls = new ArrayList<>();
        urls.add(url);
        String token = registerUrls(urls, false, null);
        return token == null ? null : "http://127.0.0.1:" + port + "/media/" + token;
    }

    public String registerMediaUrls(List<String> rawUrls) {
        List<String> urls = new ArrayList<>();
        if (rawUrls != null) {
            for (String u : rawUrls) {
                if (validUpstreamUrl(u) && !urls.contains(u)) urls.add(u);
            }
        }
        if (urls.isEmpty()) return null;
        String token = registerUrls(urls, false, null);
        return token == null ? null : "http://127.0.0.1:" + port + "/media/" + token;
    }

    public String registerHlsUrl(String url) {
        if (!validUpstreamUrl(url)) return null;
        List<String> urls = new ArrayList<>();
        urls.add(url);
        String token = registerUrls(urls, true, null);
        return token == null ? null : "http://127.0.0.1:" + port + "/hls/" + token + ".m3u8";
    }

    /** 注册代理地址并预取开头 maxBytes 字节到内存，播放时同一 token 直接命中 */
    public String prefetchMediaStart(List<String> rawUrls, int maxBytes) {
        String proxy = registerMediaUrls(rawUrls);
        if (proxy == null) return null;
        int slash = proxy.lastIndexOf('/');
        if (slash < 0 || slash + 1 >= proxy.length()) return proxy;
        String token = proxy.substring(slash + 1);
        startPrefetch(token, maxBytes);
        return proxy;
    }

    private void startPrefetch(String token, int maxBytes) {
        Entry entry = entries.get(token);
        if (entry == null || entry.playlist) return;
        int requested = Math.max(MIN_PREFETCH_PER_ITEM, Math.min(maxBytes, MAX_PREFETCH_PER_ITEM));
        PrefetchCache cache = new PrefetchCache(token, MAX_PREFETCH_PER_ITEM, requested);
        PrefetchCache prev = prefetchCaches.putIfAbsent(token, cache);
        if (prev != null) return;
        prefetchCount.incrementAndGet();
        workerExecutor.execute(() -> runPrefetch(token, cache));
    }

    private void runPrefetch(String token, PrefetchCache cache) {
        Call call = null;
        try {
            Entry entry = entries.get(token);
            if (entry == null || entry.playlist) return;
            List<String> candidates = new ArrayList<>();
            if (entry.selectedUrl != null) candidates.add(entry.selectedUrl);
            for (String cu : entry.urls) {
                if (cu != null && !candidates.contains(cu)) candidates.add(cu);
            }
            Response resp = null;
            for (String targetUrl : candidates) {
                if (cache.aborted || !running.get() || prefetchCaches.get(token) != cache) return;
                Request req = new Request.Builder()
                        .url(targetUrl)
                        .header("User-Agent", userAgent)
                        .header("Referer", "https://www.bilibili.com/")
                        .header("Accept-Encoding", "identity")
                        .header("Range", "bytes=0-" + (cache.maxBytes - 1))
                        .header("Connection", "close")
                        .build();
                call = client.newCall(req);
                prefetchCalls.put(token, call);
                try {
                    Response r = call.execute();
                    int code = r.code();
                    if (code == 200 || code == 206) {
                        resp = r;
                        entry.selectedUrl = targetUrl;
                        break;
                    }
                    closeQuietly(r.body());
                    dropBadCandidate(entry, targetUrl);
                } catch (Exception ce) {
                    Log.d(TAG, "prefetch attempt failed token=" + shortToken(token) + " host=" + safeHost(targetUrl) + " err=" + ce.getMessage());
                    dropBadCandidate(entry, targetUrl);
                } finally {
                    prefetchCalls.remove(token, call);
                    call = null;
                }
            }
            if (resp == null) return;
            ResponseBody body = resp.body();
            if (body == null) return;
            String ct = resp.header("Content-Type");
            if (ct == null || ct.isEmpty()) {
                ct = guessContentType(entry.selectedUrl != null ? entry.selectedUrl : candidates.get(0));
            }
            long total = -1;
            if (resp.code() == 206) total = parseContentRangeTotal(resp.header("Content-Range"));
            if (total < 0) total = body.contentLength();
            synchronized (prefetchBudgetLock) {
                if (prefetchCaches.get(token) != cache || cache.aborted) {
                    closeQuietly(body);
                    return;
                }
                cache.contentType = ct;
                cache.totalLen = total;
            }
            InputStream is = body.byteStream();
            byte[] buf = new byte[COPY_BUFFER];
            long fetched = 0;
            boolean moovChecked = false;
            while (fetched < cache.targetBytes) {
                if (cache.aborted || !running.get() || prefetchCaches.get(token) != cache) break;
                int want = (int) Math.min(buf.length, cache.targetBytes - fetched);
                int n = is.read(buf, 0, want);
                if (n < 0) break;
                if (!appendPrefetch(token, cache, buf, n)) break;
                fetched += n;
                prefetchBytes.addAndGet(n);
                totalUpstreamBytes.addAndGet(n);
                if (!moovChecked && cache.length >= 40) {
                    long moovEnd = parseMoovEnd(cache.data, cache.length);
                    if (moovEnd >= 0) {
                        moovChecked = true;
                        long target = (long) cache.requestedBytes + moovEnd + 16 * 1024;
                        int capped = (int) Math.min(cache.maxBytes, Math.max(cache.requestedBytes, target));
                        if (total > 0 && capped > total) capped = (int) Math.min(total, Integer.MAX_VALUE);
                        cache.targetBytes = capped;
                    } else if (moovEnd == -3 && cache.length >= 1024 * 1024) {
                        moovChecked = true; // 头部结构异常，按原 10 秒目标预取
                    }
                }
            }
            closeQuietly(body);
            Log.d(TAG, "prefetch done token=" + shortToken(token) + " host=" + safeHost(entry.selectedUrl)
                    + " bytes=" + fetched + " total=" + total + " target=" + cache.targetBytes + " type=" + ct);
        } catch (Exception e) {
            if (call != null) {
                try { call.cancel(); } catch (Exception ignored) {}
            }
            Log.d(TAG, "prefetch aborted token=" + shortToken(token) + " err=" + e.getClass().getSimpleName() + ":" + e.getMessage());
        } finally {
            synchronized (prefetchBudgetLock) {
                cache.done = true;
            }
        }
    }

    private boolean appendPrefetch(String token, PrefetchCache cache, byte[] src, int n) {
        synchronized (prefetchBudgetLock) {
            if (cache.aborted || prefetchCaches.get(token) != cache) return false;
            int oldLen = cache.length;
            int copy = Math.min(n, cache.maxBytes - oldLen);
            if (copy <= 0) return false;
            int newLen = oldLen + copy;
            if (newLen > cache.data.length) {
                int newCap = cache.data.length <= 0 ? PREFETCH_INITIAL_CAP : cache.data.length * 2;
                if (newCap < newLen) newCap = newLen;
                if (newCap > cache.maxBytes) newCap = cache.maxBytes;
                long totalCap = 0;
                for (Map.Entry<String, PrefetchCache> en : prefetchCaches.entrySet()) {
                    if (!token.equals(en.getKey())) totalCap += en.getValue().data.length;
                }
                long projected = totalCap + newCap;
                if (projected > MAX_PREFETCH_MEMORY) {
                    evictPrefetchOthers(token, projected - MAX_PREFETCH_MEMORY);
                }
                cache.data = Arrays.copyOf(cache.data, newCap);
            }
            System.arraycopy(src, 0, cache.data, oldLen, copy);
            cache.length = newLen;
            cache.lastAccessAt = System.currentTimeMillis();
            return true;
        }
    }

    private void evictPrefetchOthers(String keepToken, long needFree) {
        List<Map.Entry<String, PrefetchCache>> list = new ArrayList<>(prefetchCaches.entrySet());
        list.sort((a, b) -> Long.compare(a.getValue().lastAccessAt, b.getValue().lastAccessAt));
        long freed = 0;
        for (Map.Entry<String, PrefetchCache> en : list) {
            if (freed >= needFree) break;
            if (keepToken.equals(en.getKey())) continue;
            PrefetchCache c = en.getValue();
            long cap = c.data.length;
            c.aborted = true;
            c.data = new byte[0];
            c.length = 0;
            c.done = true;
            prefetchCaches.remove(en.getKey(), c);
            cancelPrefetchCall(en.getKey());
            prefetchEvictions.incrementAndGet();
            freed += cap;
        }
    }

    private void cancelPrefetchCall(String token) {
        Call c = prefetchCalls.remove(token);
        if (c != null) {
            try { c.cancel(); } catch (Exception ignored) {}
        }
    }

    private void dropPrefetch(String token) {
        PrefetchCache c = prefetchCaches.remove(token);
        if (c != null) {
            synchronized (prefetchBudgetLock) {
                c.aborted = true;
                c.data = new byte[0];
                c.length = 0;
                c.done = true;
            }
        }
        cancelPrefetchCall(token);
    }

    /** 解析 MP4 顶层层级：找到 moov 时返回其结束偏移；-1 表示还需更多字节；-3 表示结构异常 */
    private static long parseMoovEnd(byte[] data, int len) {
        int off = 0;
        while (off + 8 <= len) {
            long size = ((long) (data[off] & 0xff) << 24)
                    | ((long) (data[off + 1] & 0xff) << 16)
                    | ((long) (data[off + 2] & 0xff) << 8)
                    | (long) (data[off + 3] & 0xff);
            String type = new String(data, off + 4, 4, StandardCharsets.ISO_8859_1);
            int header = 8;
            if (size == 1) {
                if (off + 16 > len) return -1;
                size = 0;
                for (int i = 0; i < 8; i++) size = (size << 8) | (data[off + 8 + i] & 0xffL);
                header = 16;
            } else if (size == 0) {
                return -1;
            }
            if (size < header) return -3;
            if ("moov".equals(type)) return (long) off + size;
            if ((long) off + size > len) return -1;
            off += (int) size;
            if (off > MAX_PREFETCH_PER_ITEM) return -3;
        }
        return -1;
    }

    private void dropBadCandidate(Entry entry, String url) {
        if (entry == null || url == null) return;
        synchronized (entry) {
            if (entry.urls.size() <= 1) return;
            if (entry.urls.remove(url)) {
                if (url.equals(entry.selectedUrl) && !entry.urls.isEmpty()) {
                    entry.selectedUrl = entry.urls.get(0);
                }
            }
        }
    }

    private static String safeHost(String url) {
        if (url == null) return "-";
        try { return new java.net.URL(url).getHost(); } catch (Exception e) { return "-"; }
    }

    private boolean validUpstreamUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            return isAllowedUrl(new java.net.URL(url));
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isAllowedUrl(java.net.URL u) {
        String scheme = u.getProtocol();
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return false;
        String host = u.getHost();
        if (host == null || host.isEmpty()) return false;
        // 注册入口同样只拒本机/内网：B 站 playurl 可能直接返回 PCDN 边缘域（轮换、无法枚举）
        return !isPrivateOrLocal(host);
    }

    static boolean isAllowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.US);
        if (h.equals("localhost") || h.equals("127.0.0.1") || h.equals("::1")) return false;
        if (h.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) return false;
        String[] allowed = {
                "bilivideo.com", "bilivideo.cn", "hdslb.com", "akamaized.net",
                "szbdyd.com", "bilicdn1.com", "biliapi.net", "bilibili.com"
        };
        for (String a : allowed) {
            if (h.equals(a) || h.endsWith("." + a)) return true;
        }
        return false;
    }

    /** 上游跳转目标只要不是本机/内网地址即可放行（B 站 PCDN 边缘域名持续轮换，无法枚举） */
    static boolean isPrivateOrLocal(String host) {
        if (host == null || host.isEmpty()) return true;
        String h = host.toLowerCase(Locale.US);
        if (h.equals("localhost") || h.equals("::1") || h.endsWith(".local")) return true;
        if (h.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) {
            String[] p = h.split("\\.");
            int a = Integer.parseInt(p[0]);
            int b = p.length > 1 ? Integer.parseInt(p[1]) : -1;
            if (a == 127 || a == 10 || a == 0) return true;
            if (a == 169 && b == 254) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
            if (a == 192 && b == 168) return true;
            return false;
        }
        if (h.startsWith("fd") || h.startsWith("fe80:")) return true;
        return false;
    }

    private String registerUrls(List<String> urls, boolean playlist, String parentToken) {
        if (urls == null || urls.isEmpty()) return null;
        if (parentToken != null && !entries.containsKey(parentToken)) return null;
        purgeExpired();
        long now = System.currentTimeMillis();
        String primary = urls.get(0);
        String key = (playlist ? "P:" : "M:") + primary;
        String existing = urlToToken.get(key);
        if (existing != null) {
            Entry old = entries.get(existing);
            if (old != null && old.expiresAt >= now) {
                old.lastAccessAt = now;
                if (parentToken != null && !parentToken.equals(old.parentToken)) {
                    parentChildren.computeIfAbsent(parentToken, k -> ConcurrentHashMap.newKeySet()).add(existing);
                }
                return existing;
            }
            if (old != null) removeEntry(existing, old);
            else urlToToken.remove(key, existing);
        }
        byte[] bytes = new byte[18];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Entry entry = new Entry(urls, playlist, key, parentToken);
        entries.put(token, entry);
        urlToToken.put(key, token);
        if (parentToken != null) {
            parentChildren.computeIfAbsent(parentToken, k -> ConcurrentHashMap.newKeySet()).add(token);
        }
        if (entries.size() > MAX_TOKENS) purgeOldest();
        return token;
    }

    private void removeEntry(String token, Entry entry) {
        entries.remove(token, entry);
        if (entry != null && entry.key != null) urlToToken.remove(entry.key, token);
        dropPrefetch(token);
        java.util.Set<String> kids = parentChildren.remove(token);
        if (kids != null) {
            for (String child : kids) {
                Entry ce = entries.get(child);
                if (ce != null) removeEntry(child, ce);
            }
        }
    }

    private void purgeExpired() {
        long now = System.currentTimeMillis();
        for (Map.Entry<String, Entry> e : entries.entrySet()) {
            if (e.getValue().expiresAt < now) removeEntry(e.getKey(), e.getValue());
        }
    }

    private void purgeOldest() {
        if (entries.size() <= MAX_TOKENS) return;
        List<Map.Entry<String, Entry>> list = new ArrayList<>(entries.entrySet());
        list.sort((a, b) -> Long.compare(a.getValue().lastAccessAt, b.getValue().lastAccessAt));
        int remove = Math.max(1, entries.size() - MAX_TOKENS + 200);
        for (int i = 0; i < list.size() && i < remove; i++) {
            removeEntry(list.get(i).getKey(), list.get(i).getValue());
        }
    }

    public void releaseProxyUrl(String proxyUrl) {
        if (proxyUrl == null) return;
        String token = null;
        try {
            java.net.URL u = new java.net.URL(proxyUrl);
            String path = u.getPath();
            if (path.startsWith("/media/")) token = path.substring("/media/".length());
            else if (path.startsWith("/hls/")) {
                token = path.substring("/hls/".length());
                if (token.endsWith(".m3u8")) token = token.substring(0, token.length() - 5);
            }
        } catch (Exception ignored) {}
        if (token == null || token.isEmpty()) return;
        releaseTokenInternal(token);
    }

    private void releaseTokenInternal(String token) {
        Entry e = entries.remove(token);
        if (e != null && e.key != null) urlToToken.remove(e.key, token);
        cancelCallsForToken(token);
        dropPrefetch(token);
        releaseChildren(token);
    }

    private void releaseChildren(String token) {
        java.util.Set<String> kids = parentChildren.remove(token);
        if (kids != null) {
            for (String child : kids) releaseTokenInternal(child);
        }
        // 并发注册可能绕过 parentChildren，补扫一次 parentToken 归属
        for (Map.Entry<String, Entry> en : entries.entrySet()) {
            if (token.equals(en.getValue().parentToken)) {
                releaseTokenInternal(en.getKey());
            }
        }
    }

    private void cancelCallsForToken(String token) {
        ConcurrentHashMap<String, Call> map = activeCalls.remove(token);
        if (map != null) {
            for (Call c : map.values()) {
                try { c.cancel(); } catch (Exception ignored) {}
                cancelledCalls.incrementAndGet();
            }
        }
    }

    private void registerCall(String token, String requestId, Call call) {
        activeCalls.computeIfAbsent(token, k -> new ConcurrentHashMap<>()).put(requestId, call);
    }

    private void unregisterCall(String token, String requestId) {
        ConcurrentHashMap<String, Call> map = activeCalls.get(token);
        if (map != null) {
            map.remove(requestId);
            if (map.isEmpty()) activeCalls.remove(token, map);
        }
    }

    public String statsJson() {
        try {
            purgeExpired();
            JSONObject o = new JSONObject();
            o.put("port", port);
            o.put("running", running.get());
            o.put("tokens", entries.size());
            o.put("activeConnections", activeConnections.get());
            o.put("activeMediaRequests", activeMediaRequests.get());
            o.put("totalRequests", totalRequests.get());
            o.put("hlsPlaylistRequests", hlsPlaylistRequests.get());
            o.put("bytesOut", totalBytesOut.get());
            o.put("upstreamBytes", totalUpstreamBytes.get());
            o.put("cancelledCalls", cancelledCalls.get());
            o.put("prefetchItems", prefetchCaches.size());
            o.put("prefetchCount", prefetchCount.get());
            o.put("prefetchHits", prefetchHits.get());
            o.put("prefetchBytes", prefetchBytes.get());
            o.put("prefetchEvictions", prefetchEvictions.get());
            long mem = 0;
            for (PrefetchCache pc : prefetchCaches.values()) {
                synchronized (prefetchBudgetLock) {
                    mem += pc.length;
                }
            }
            o.put("prefetchMemoryBytes", mem);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private static class RangeSpec {
        long start = -1;
        long end = -1;
        long suffix = -1;
    }

    private static RangeSpec parseRange(String header) {
        if (header == null) return null;
        String h = header.trim();
        if (!h.toLowerCase(Locale.US).startsWith("bytes=")) return null;
        String spec = h.substring(6).trim();
        if (spec.indexOf(',') >= 0) return null; // 多区间按 RFC 可忽略 Range，返回完整 200
        int dash = spec.indexOf('-');
        if (dash < 0) return null;
        String a = spec.substring(0, dash).trim();
        String b = spec.substring(dash + 1).trim();
        try {
            RangeSpec r = new RangeSpec();
            if (a.isEmpty()) {
                if (b.isEmpty()) return null;
                r.suffix = Long.parseLong(b);
                return r.suffix > 0 ? r : null;
            }
            r.start = Long.parseLong(a);
            if (r.start < 0) return null;
            if (!b.isEmpty()) {
                r.end = Long.parseLong(b);
                if (r.end < r.start) return null;
            }
            return r;
        } catch (Exception e) {
            return null;
        }
    }

    private static long parseContentRangeTotal(String cr) {
        if (cr == null) return -1;
        int slash = cr.lastIndexOf('/');
        if (slash < 0) return -1;
        try {
            String total = cr.substring(slash + 1).trim();
            if ("*".equals(total)) return -1;
            return Long.parseLong(total);
        } catch (Exception e) {
            return -1;
        }
    }

    private static long parseContentRangeStart(String cr) {
        if (cr == null) return -1;
        try {
            String h = cr.trim();
            if (h.toLowerCase(Locale.US).startsWith("bytes ")) h = h.substring(6).trim();
            int slash = h.indexOf('/');
            if (slash >= 0) h = h.substring(0, slash).trim();
            int dash = h.indexOf('-');
            if (dash < 0) return -1;
            return Long.parseLong(h.substring(0, dash).trim());
        } catch (Exception e) {
            return -1;
        }
    }

    private static void skipFully(InputStream stream, long skip) throws IOException {
        while (skip > 0) {
            long s = stream.skip(skip);
            if (s <= 0) {
                if (stream.read() < 0) break;
                s = 1;
            }
            skip -= s;
        }
    }

    private static long parseContentRangeLength(String cr) {
        if (cr == null) return -1;
        try {
            String h = cr.trim();
            if (h.toLowerCase(Locale.US).startsWith("bytes ")) h = h.substring(6).trim();
            int slash = h.indexOf('/');
            if (slash >= 0) h = h.substring(0, slash).trim();
            int dash = h.indexOf('-');
            if (dash < 0) return -1;
            long s = Long.parseLong(h.substring(0, dash).trim());
            long e = Long.parseLong(h.substring(dash + 1).trim());
            return e >= s ? e - s + 1 : -1;
        } catch (Exception e) {
            return -1;
        }
    }

    private static String guessContentType(String url) {
        String clean = url.toLowerCase(Locale.US);
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        if (clean.endsWith(".mp4") || clean.endsWith(".m4s") || clean.endsWith(".m4v")) return "video/mp4";
        if (clean.endsWith(".flv")) return "video/x-flv";
        if (clean.endsWith(".ts")) return "video/mp2t";
        if (clean.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
        if (clean.endsWith(".webm")) return "video/webm";
        return "application/octet-stream";
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream(128);
        int c;
        int count = 0;
        while ((c = in.read()) >= 0) {
            if (++count > 8192) throw new IOException("header line too long");
            if (c == '\n') break;
            if (c != '\r') baos.write(c);
        }
        if (c < 0 && baos.size() == 0) return null;
        return new String(baos.toByteArray(), StandardCharsets.ISO_8859_1);
    }

    private static String readLimited(ResponseBody body, int max) throws IOException {
        if (body == null) return "";
        InputStream is = body.byteStream();
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = is.read(buf)) >= 0) {
            if (baos.size() + n > max) throw new IOException("playlist too large");
            baos.write(buf, 0, n);
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeCommonHeaders(StringBuilder head, String contentType, boolean acceptRanges) {
        head.append("Content-Type: ").append(contentType == null ? "application/octet-stream" : contentType).append("\r\n");
        head.append("Cache-Control: no-store, no-cache, must-revalidate\r\n");
        head.append("Pragma: no-cache\r\n");
        head.append("Expires: 0\r\n");
        if (acceptRanges) head.append("Accept-Ranges: bytes\r\n");
        head.append("Access-Control-Allow-Origin: *\r\n");
        head.append("Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n");
        head.append("Access-Control-Allow-Headers: Range, If-Range, Content-Type\r\n");
        head.append("Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges, Content-Type\r\n");
    }

    private void writePreflight(OutputStream out) throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 204 No Content\r\n");
        writeCommonHeaders(head, null, true);
        head.append("Content-Length: 0\r\nConnection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.flush();
    }

    private void writeRangeNotSatisfiable(OutputStream out, long total) throws IOException {
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 416 Range Not Satisfiable\r\n");
        writeCommonHeaders(head, "text/plain", true);
        if (total >= 0) head.append("Content-Range: bytes */").append(total).append("\r\n");
        byte[] body = "range not satisfiable".getBytes(StandardCharsets.UTF_8);
        head.append("Content-Length: ").append(body.length).append("\r\nConnection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.write(body);
        out.flush();
    }

    private void writeText(OutputStream out, int code, String reason, String type, String text) throws IOException {
        byte[] body = text.getBytes(StandardCharsets.UTF_8);
        StringBuilder head = new StringBuilder();
        head.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n");
        writeCommonHeaders(head, type, true);
        head.append("Content-Length: ").append(body.length).append("\r\nConnection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.write(body);
        out.flush();
    }

    private void writeTextBestEffort(OutputStream out, int code, String reason, String type, String text) {
        try { writeText(out, code, reason, type, text); } catch (Exception ignored) {}
    }

    private static void closeQuietly(ResponseBody body) {
        if (body != null) { try { body.close(); } catch (Exception ignored) {} }
    }

    private static void closeQuietly(Socket s) {
        if (s != null) { try { s.close(); } catch (Exception ignored) {} }
    }

    private static String shortToken(String token) {
        if (token == null) return "-";
        return token.length() <= 6 ? token : token.substring(0, 6);
    }
}
