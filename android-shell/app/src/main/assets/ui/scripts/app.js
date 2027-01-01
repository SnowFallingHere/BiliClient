/* ============ 全局返回处理（供 Android 返回键调用） ============ */
window.__handleBack = function () {
  if (typeof closeImageViewer === 'function' && closeImageViewer()) return true;
  /* 他人主页若显示在评论详情之上（从评论详情打开），返回应先关主页；under-video 时让下层视频先返回 */
  if (userProfilePage && !userProfilePage.hidden && !userProfilePage.classList.contains('under-video')) {
    if (closeUserProfilePage()) return true;
  }
  if (state.detailOpen) {
    closeCommentDetail();
    return true;
  }
  if (typeof closeFlowComments === 'function' && closeFlowComments()) return true;
  if (typeof closeFlowMode === 'function' && closeFlowMode()) return true;
  if (closePluginMenu && closePluginMenu()) return true;
  if (pluginDockEl && !pluginDockEl.hidden) { closePluginDock(); return true; }
  if (closeReplySheet()) return true;
  if (vpMoreMask && !vpMoreMask.hidden) {
    closeVpMoreSheet();
    return true;
  }
  if (dmSheetMask && !dmSheetMask.hidden) {
    closeDmSheet();
    return true;
  }
  if (bgEditorMask && !bgEditorMask.hidden) {
    closeBgEditor();
    return true;
  }
  if (nickLayoutMaskEl && !nickLayoutMaskEl.hidden) {
    closeNickLayoutEditor();
    return true;
  }
  if (searchState && searchState.visible) {
    closeSearch();
    return true;
  }
  if (closeSettingsPage()) return true;
  if (state.liveRoomOpen) {
    closeLiveRoom();
    return true;
  }
  if (state.overlayOpen && vpPlayerWrap.classList.contains('vp-fullscreen')) {
    setFullscreen(false);
    return true;
  }
  if (state.overlayOpen) {
    closeVideoOverlay();
    return true;
  }
  if (state.activeTab !== 'home') {
    switchTab('home');
    return true;
  }
  return false;
};

/* ============ 帧间隔调试探针（不建 UI，默认不记录） ============ */
window.__biliPerf = (function () {
  var recording = false, raf = 0, last = 0, intervals = [], dropped = 0, startedAt = 0, durationMs = 0;
  function stop() {
    recording = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  function tick(ts) {
    if (!recording) return;
    if (last) {
      var d = ts - last;
      if (d > 100) dropped++; else intervals.push(d);
    }
    last = ts;
    if (durationMs > 0 && ts - startedAt >= durationMs) { stop(); return; }
    raf = requestAnimationFrame(tick);
  }
  function start(ms) {
    stop();
    recording = true;
    intervals = [];
    dropped = 0;
    last = 0;
    startedAt = performance.now();
    durationMs = Number(ms) || 0;
    raf = requestAnimationFrame(tick);
  }
  function percentile(sorted, p) {
    if (!sorted.length) return 0;
    var i = Math.min(sorted.length - 1, Math.floor(sorted.length * p / 100));
    return +sorted[i].toFixed(2);
  }
  function stats() {
    var arr = intervals.slice().sort(function (a, b) { return a - b; });
    var sum = 0;
    for (var i = 0; i < arr.length; i++) sum += arr[i];
    var out = {
      samples: arr.length, dropped: dropped,
      avg: arr.length ? +(sum / arr.length).toFixed(2) : 0,
      min: arr.length ? +arr[0].toFixed(2) : 0,
      max: arr.length ? +arr[arr.length - 1].toFixed(2) : 0,
      p50: percentile(arr, 50), p90: percentile(arr, 90), p95: percentile(arr, 95),
      le8_4: 0, le11_2: 0, le16_8: 0, le33_4: 0, gt33_4: 0
    };
    arr.forEach(function (d) {
      if (d <= 8.4) out.le8_4++;
      if (d <= 11.2) out.le11_2++;
      if (d <= 16.8) out.le16_8++;
      if (d <= 33.4) out.le33_4++;
      else out.gt33_4++;
    });
    return out;
  }
  function env() {
    var refresh = 0;
    try {
      if (window.AndroidBridge && window.AndroidBridge.getDisplayRefreshRate) {
        refresh = Number(window.AndroidBridge.getDisplayRefreshRate()) || 0;
      }
    } catch (e) {}
    return {
      dpr: window.devicePixelRatio || 1,
      screenW: screen.width, screenH: screen.height,
      innerW: window.innerWidth, innerH: window.innerHeight,
      hidden: document.hidden,
      displayRefreshRate: refresh
    };
  }
  return { start: start, stop: stop, stats: stats, env: env, isRecording: function () { return recording; } };
})();

/* ============ 初始化 ============ */
/* ensureBuvid（buvid 自举 + gaia 激活）已迁至 scripts/core/fingerprint.js */

async function init() {
  updateBottomNav();
  if (typeof syncNativeSplash === 'function') { try { syncNativeSplash(); } catch (e) {} }
  if (typeof applyVisualSettings === 'function') applyVisualSettings();
  if (typeof applyPageBackground === 'function') applyPageBackground();
  setTimeout(hideSplashOverlay, 2600);
  try {
    await ensureBuvid();
    loadUserInfo();
    await loadNextBatch();
    if (typeof pluginInitGlobal === 'function') pluginInitGlobal();
  } finally {
    hideSplashOverlay();
  }
}
init();
