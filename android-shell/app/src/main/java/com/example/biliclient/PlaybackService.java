package com.example.biliclient;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 后台音频播放前台服务：
 * - mediaPlayback 前台服务 + 常驻通知（播放/暂停、关闭），避免退后台/锁屏后被系统冻结或清理
 * - MediaSession 接入锁屏与通知控制
 * - 音频焦点（来电/其他应用播放/耳机拔出自动暂停）、PARTIAL_WAKE_LOCK
 */
public class PlaybackService extends Service implements AudioManager.OnAudioFocusChangeListener {

    private static final String TAG = "BiliPlayback";
    public static final String ACTION_START = "com.example.biliclient.playback.START";
    public static final String ACTION_TOGGLE = "com.example.biliclient.playback.TOGGLE";
    public static final String ACTION_STOP = "com.example.biliclient.playback.STOP";
    public static final String ACTION_ARM = "com.example.biliclient.playback.ARM";
    public static final String ACTION_DISARM = "com.example.biliclient.playback.DISARM";
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_POS = "pos";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    private static final String CHANNEL_ID = "playback";
    private static final int NOTIF_ID = 1001;
    private static final String DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/126.0.0.0 Safari/537.36";

    private static volatile PlaybackService instance;
    private static volatile int lastEndedPosMs = -1;
    /* startForegroundService 已发出但服务尚未执行 onStartCommand 的窗口期标记：
       此时若立即 stopService 会触发 ForegroundServiceDidNotStartInTimeException，
       改为标记待停，等服务真正启动并调用 startForeground 后再安全退出 */
    private static volatile boolean startInFlight = false;
    private static volatile boolean stopBeforeStart = false;

    private MediaPlayer player;
    private boolean prepared = false;
    private boolean playing = false;
    private boolean pausedByFocusLoss = false;
    private PowerManager.WakeLock wakeLock;
    private MediaSession mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean noisyRegistered = false;

    private String currentUrl = "";
    private int startPosMs = 0;
    private String mediaTitle = "";
    private String mediaArtist = "";
    private int generation = 0;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent != null && AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                pausedByFocusLoss = false;
                pausePlayback(false);
            }
        }
    };

    /** 前台播放中预先拉起前台服务（带常驻通知），退后台/锁屏时可直接切入音频，避免后台启动限制 */
    public static void armAudio(Context ctx, String title, String artist) {
        if (ctx == null) return;
        Intent i = new Intent(ctx, PlaybackService.class);
        i.setAction(ACTION_ARM);
        i.putExtra(EXTRA_TITLE, title == null ? "" : title);
        i.putExtra(EXTRA_ARTIST, artist == null ? "" : artist);
        PlaybackService existing = instance;
        if (existing != null) {
            try { ctx.startService(i); } catch (Exception e) { Log.w(TAG, "armAudio(deliver) failed", e); }
            return;
        }
        startInFlight = true;
        stopBeforeStart = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception e) {
            startInFlight = false;
            stopBeforeStart = false;
            Log.w(TAG, "armAudio failed", e);
        }
    }

    /** 前台暂停/退出播放：撤掉预拉起的就绪通知（后台音频进行中不处理，由 stopAndGetPosition 负责） */
    public static void disarmAudio(Context ctx) {
        PlaybackService svc = instance;
        if (svc == null) {
            if (startInFlight) stopBeforeStart = true;
            return;
        }
        runOnMainSync(() -> {
            if (svc.player == null && !svc.playing) svc.shutdown(true);
        });
    }

    private static void runOnMainSync(Runnable r) {
        if (r == null) return;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            r.run();
            return;
        }
        CountDownLatch latch = new CountDownLatch(1);
        try {
            new Handler(Looper.getMainLooper()).post(() -> {
                try { r.run(); } finally { latch.countDown(); }
            });
            latch.await(1200, TimeUnit.MILLISECONDS);
        } catch (Exception ignored) {}
    }

    public static void startAudio(Context ctx, String url, int positionMs, String title, String artist) {
        if (ctx == null || url == null || url.isEmpty()) return;
        lastEndedPosMs = -1;
        Intent i = new Intent(ctx, PlaybackService.class);
        i.setAction(ACTION_START);
        i.putExtra(EXTRA_URL, url);
        i.putExtra(EXTRA_POS, Math.max(0, positionMs));
        i.putExtra(EXTRA_TITLE, title == null ? "" : title);
        i.putExtra(EXTRA_ARTIST, artist == null ? "" : artist);
        PlaybackService existing = instance;
        if (existing != null) {
            /* 服务已在前台运行（预拉起或正在播放）：直接投递指令，退后台状态下也允许 */
            try { ctx.startService(i); return; } catch (Exception e) { Log.w(TAG, "startAudio(deliver) failed", e); }
        }
        startInFlight = true;
        stopBeforeStart = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception e) {
            startInFlight = false;
            stopBeforeStart = false;
            Log.w(TAG, "startAudio failed", e);
        }
    }

    /** 停止后台播放并返回当前播放进度（毫秒，未知为 -1） */
    public static int stopAndGetPosition(Context ctx) {
        final PlaybackService svc = instance;
        if (svc != null) {
            int pos = svc.currentPositionMs();
            runOnMainSync(() -> svc.shutdown(true));
            return pos;
        }
        if (startInFlight) {
            /* 服务还没跑起来：只打待停标记，等它 startForeground 后自行退出，避免系统抛异常 */
            stopBeforeStart = true;
            lastEndedPosMs = -1;
            return -1;
        }
        int ended = lastEndedPosMs;
        lastEndedPosMs = -1;
        if (ctx != null) {
            try { ctx.stopService(new Intent(ctx, PlaybackService.class)); } catch (Exception ignored) {}
        }
        return ended;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        try { audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE); } catch (Exception ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        instance = this;
        String action = intent == null ? null : intent.getAction();
        if (ACTION_START.equals(action)) {
            startInFlight = false;
            String url = intent.getStringExtra(EXTRA_URL);
            int pos = intent.getIntExtra(EXTRA_POS, 0);
            String title = intent.getStringExtra(EXTRA_TITLE);
            String artist = intent.getStringExtra(EXTRA_ARTIST);
            handleStart(url, pos, title, artist);
        } else if (ACTION_ARM.equals(action)) {
            startInFlight = false;
            handleArm(intent.getStringExtra(EXTRA_TITLE), intent.getStringExtra(EXTRA_ARTIST));
        } else if (ACTION_DISARM.equals(action)) {
            if (player == null && !playing) shutdown(true);
        } else if (ACTION_TOGGLE.equals(action)) {
            if (playing) {
                pausedByFocusLoss = false;
                pausePlayback(false);
            } else {
                resumePlayback();
            }
        } else if (ACTION_STOP.equals(action)) {
            shutdown(true);
        } else {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    /* 前台观看时预拉起：只挂常驻通知与标题，不加载音频（真正退后台才切音频） */
    private void handleArm(String title, String artist) {
        mediaTitle = (title == null || title.trim().isEmpty()) ? "正在播放" : title.trim();
        mediaArtist = artist == null ? "" : artist.trim();
        if (player != null || playing) {
            updateMetadata();
            updateNotification();
            return;
        }
        ensureChannel();
        ensureSession();
        updateMetadata();
        startForegroundCompat(buildNotification());
        if (stopBeforeStart) {
            stopBeforeStart = false;
            shutdown(true);
            return;
        }
        updatePlaybackState();
        updateNotification();
        if (mediaSession != null) {
            try { mediaSession.setActive(false); } catch (Exception ignored) {}
        }
    }

    private void handleStart(String url, int pos, String title, String artist) {
        if (url == null || url.isEmpty()) {
            mediaTitle = "正在播放";
            mediaArtist = "";
            ensureChannel();
            startForegroundCompat(buildNotification());
            shutdown(true);
            return;
        }
        currentUrl = url;
        startPosMs = Math.max(0, pos);
        mediaTitle = (title == null || title.trim().isEmpty()) ? "正在播放" : title.trim();
        mediaArtist = artist == null ? "" : artist.trim();
        ensureChannel();
        ensureSession();
        updateMetadata();
        /* 必须尽快进入前台（startForegroundService 5 秒限制） */
        startForegroundCompat(buildNotification());
        if (stopBeforeStart) {
            stopBeforeStart = false;
            shutdown(true);
            return;
        }
        releasePlayerOnly();
        final int gen = ++generation;
        prepared = false;
        playing = false;
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioStreamType(AudioManager.STREAM_MUSIC);
            Map<String, String> headers = new HashMap<>();
            headers.put("Referer", "https://www.bilibili.com/");
            headers.put("User-Agent", DESKTOP_UA);
            mp.setDataSource(this, Uri.parse(url), headers);
            mp.setOnPreparedListener(p -> {
                if (gen != generation) return;
                prepared = true;
                try { if (startPosMs > 0) p.seekTo(startPosMs); } catch (Exception ignored) {}
                if (requestFocus()) {
                    beginPlay(mp);
                } else {
                    updatePlaybackState();
                    updateNotification();
                }
            });
            mp.setOnCompletionListener(p -> {
                if (gen != generation) return;
                try { lastEndedPosMs = p.getDuration(); } catch (Exception ignored) {}
                shutdown(true);
            });
            mp.setOnErrorListener((p, what, extra) -> {
                if (gen == generation) shutdown(true);
                return true;
            });
            player = mp;
            mp.prepareAsync();
            updatePlaybackState();
            updateNotification();
        } catch (Exception e) {
            Log.w(TAG, "player setup failed", e);
            shutdown(true);
        }
    }

    private void beginPlay(MediaPlayer mp) {
        try {
            mp.start();
            playing = true;
            acquireWakeLock();
            registerNoisy();
            updatePlaybackState();
            updateNotification();
        } catch (Exception e) {
            playing = false;
        }
    }

    private void pausePlayback(boolean abandonFocus) {
        if (player != null && prepared) {
            try { if (player.isPlaying()) player.pause(); } catch (Exception ignored) {}
        }
        playing = false;
        releaseWakeLock();
        if (abandonFocus) abandonAudioFocus();
        updatePlaybackState();
        updateNotification();
    }

    private void resumePlayback() {
        if (player == null || !prepared) return;
        if (!requestFocus()) return;
        pausedByFocusLoss = false;
        try {
            player.start();
            playing = true;
            acquireWakeLock();
            registerNoisy();
            updatePlaybackState();
            updateNotification();
        } catch (Exception ignored) {
        }
    }

    private int currentPositionMs() {
        try {
            if (player != null && prepared) return Math.max(0, player.getCurrentPosition());
        } catch (Exception ignored) {}
        return startPosMs;
    }

    private void shutdown(boolean removeNotification) {
        if (lastEndedPosMs < 0) {
            try { lastEndedPosMs = currentPositionMs(); } catch (Exception ignored) {}
        }
        generation++;
        startInFlight = false;
        stopBeforeStart = false;
        playing = false;
        prepared = false;
        releasePlayerOnly();
        releaseWakeLock();
        unregisterNoisy();
        abandonAudioFocus();
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
            }
        } catch (Exception ignored) {}
        mediaSession = null;
        if (removeNotification) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE);
                else stopForeground(true);
            } catch (Exception ignored) {}
        }
        if (instance == this) instance = null;
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            shutdown(false);
        }
        try {
            if (wakeLock != null) wakeLock = null;
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    /* ---------------- 媒体会话 / 通知 ---------------- */

    private void ensureSession() {
        if (mediaSession == null) {
            mediaSession = new MediaSession(this, "BiliClientPlayback");
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    resumePlayback();
                }

                @Override
                public void onPause() {
                    pausedByFocusLoss = false;
                    pausePlayback(false);
                }

                @Override
                public void onStop() {
                    shutdown(true);
                }
            });
        }
        try { mediaSession.setActive(true); } catch (Exception ignored) {}
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        try {
            MediaMetadata md = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, mediaTitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, mediaArtist)
                    .build();
            mediaSession.setMetadata(md);
        } catch (Exception ignored) {}
    }

    private boolean isArmed() {
        return player == null && !playing;
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        try {
            boolean armed = isArmed();
            int st = playing ? PlaybackState.STATE_PLAYING
                    : (prepared ? PlaybackState.STATE_PAUSED
                    : (armed ? PlaybackState.STATE_NONE : PlaybackState.STATE_BUFFERING));
            long actions = armed ? 0 : (PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP);
            PlaybackState pb = new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(st, currentPositionMs(), playing ? 1.0f : 0f)
                    .build();
            mediaSession.setPlaybackState(pb);
        } catch (Exception ignored) {}
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "后台播放", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("视频后台音频播放与锁屏控制");
                ch.setShowBadge(false);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            } catch (Exception ignored) {}
        }
    }

    private Notification buildNotification() {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b = new Notification.Builder(this, CHANNEL_ID);
        else b = new Notification.Builder(this);
        boolean armed = isArmed();
        String text = armed
                ? ((mediaArtist.isEmpty() ? "" : mediaArtist + " · ") + "后台播放已就绪")
                : (mediaArtist.isEmpty() ? "BiliClient 后台播放" : mediaArtist);
        b.setSmallIcon(R.drawable.ic_stat_playback)
                .setContentTitle(mediaTitle.isEmpty() ? "正在播放" : mediaTitle)
                .setContentText(text)
                .setOngoing(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT);
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (launch != null) b.setContentIntent(PendingIntent.getActivity(this, 0, launch, piFlags));
        } catch (Exception ignored) {}
        Intent stopIntent = new Intent(this, PlaybackService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 2, stopIntent, piFlags);
        Icon closeIcon = Icon.createWithResource(this, R.drawable.ic_notif_close);
        if (!armed) {
            Intent toggleIntent = new Intent(this, PlaybackService.class).setAction(ACTION_TOGGLE);
            PendingIntent togglePi = PendingIntent.getService(this, 1, toggleIntent, piFlags);
            Icon toggleIcon = Icon.createWithResource(this, playing ? R.drawable.ic_notif_pause : R.drawable.ic_notif_play);
            b.addAction(new Notification.Action.Builder(toggleIcon, playing ? "暂停" : "继续", togglePi).build());
        }
        b.addAction(new Notification.Action.Builder(closeIcon, "关闭", stopPi).build());
        try {
            Notification.MediaStyle style = new Notification.MediaStyle();
            if (mediaSession != null) style.setMediaSession(mediaSession.getSessionToken());
            style.setShowActionsInCompactView(0);
            b.setStyle(style);
        } catch (Exception ignored) {}
        return b.build();
    }

    private void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification());
        } catch (Exception ignored) {}
    }

    private void startForegroundCompat(Notification n) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, n);
            }
        } catch (Exception e) {
            try { startForeground(NOTIF_ID, n); } catch (Exception ignored) {}
        }
    }

    /* ---------------- 播放器 / 唤醒锁 / 音频焦点 ---------------- */

    private void releasePlayerOnly() {
        MediaPlayer mp = player;
        player = null;
        if (mp != null) {
            try { if (mp.isPlaying()) mp.stop(); } catch (Exception ignored) {}
            try { mp.reset(); } catch (Exception ignored) {}
            try { mp.release(); } catch (Exception ignored) {}
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm == null) return;
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BiliClient:bgplay");
                wakeLock.setReferenceCounted(false);
            }
            if (!wakeLock.isHeld()) wakeLock.acquire();
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
    }

    private void registerNoisy() {
        if (noisyRegistered) return;
        try {
            registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
            noisyRegistered = true;
        } catch (Exception ignored) {}
    }

    private void unregisterNoisy() {
        if (!noisyRegistered) return;
        try { unregisterReceiver(noisyReceiver); } catch (Exception ignored) {}
        noisyRegistered = false;
    }

    private boolean requestFocus() {
        try {
            if (audioManager == null) audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager == null) return true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                            .build();
                    focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                            .setAudioAttributes(attrs)
                            .setOnAudioFocusChangeListener(this)
                            .build();
                }
                return audioManager.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            }
            return audioManager.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
                    == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } catch (Exception e) {
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonAudioFocus() {
        try {
            if (audioManager == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (focusRequest != null) audioManager.abandonAudioFocusRequest(focusRequest);
            } else {
                audioManager.abandonAudioFocus(this);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onAudioFocusChange(int focusChange) {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            pausedByFocusLoss = false;
            pausePlayback(true);
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (playing) {
                pausedByFocusLoss = true;
                pausePlayback(false);
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            try { if (player != null) player.setVolume(0.25f, 0.25f); } catch (Exception ignored) {}
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            try { if (player != null) player.setVolume(1f, 1f); } catch (Exception ignored) {}
            if (pausedByFocusLoss) {
                pausedByFocusLoss = false;
                resumePlayback();
            }
        }
    }
}
