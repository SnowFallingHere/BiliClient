/* ============ 全局返回处理（供 Android 返回键调用） ============ */
function handleBackInternal() {
  if (typeof closeImageViewer === 'function' && closeImageViewer()) return true;
  if (typeof closeCommentCompose === 'function' && closeCommentCompose()) return true;
  /* 直播间可从直播页、搜索页、个人主页进入；位于上层时优先关闭直播间本身 */
  if (state.liveRoomOpen) {
    closeLiveRoom();
    return true;
  }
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
  if (typeof coinMask !== 'undefined' && coinMask && !coinMask.hidden && typeof hideMaskEl === 'function') {
    hideMaskEl(coinMask);
    return true;
  }
  if (typeof favMask !== 'undefined' && favMask && !favMask.hidden && typeof hideMaskEl === 'function') {
    hideMaskEl(favMask);
    return true;
  }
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
  if (state.overlayOpen && vpPlayerWrap.classList.contains('vp-fullscreen')) {
    setFullscreen(false);
    return true;
  }
  if (state.overlayOpen) {
    closeVideoOverlay();
    return true;
  }
  if (typeof closeMsgPage === 'function' && closeMsgPage()) return true;
  if (state.activeTab !== 'home') {
    switchTab('home');
    return true;
  }
  return false;
}

/* ============ 全局返回按钮（沉浸式全屏层的悬浮返回圆钮） ============ */
var globalBackBtnEl = document.getElementById('globalBackBtn');
function navElOpen(id) {
  var el = document.getElementById(id);
  return !!el && !el.hidden;
}
function navBackDepth() {
  var d = 0;
  if (navElOpen('imageViewer')) d++;
  if (navElOpen('commentComposeMask')) d++;
  if (typeof state !== 'undefined' && state.liveRoomOpen) d++;
  if (typeof userProfilePage !== 'undefined' && userProfilePage && !userProfilePage.hidden) d++;
  if (typeof state !== 'undefined' && state.detailOpen) d++;
  if (typeof flowCommentMaskEl !== 'undefined' && flowCommentMaskEl && !flowCommentMaskEl.hidden) d++;
  if (typeof flowState !== 'undefined' && flowState && flowState.open) d++;
  if (navElOpen('pluginMenuMask')) d++;
  if (navElOpen('pluginDock')) d++;
  if (navElOpen('replySheetMask')) d++;
  if (navElOpen('vpMoreMask')) d++;
  if (navElOpen('dmSheetMask')) d++;
  if (navElOpen('coinMask')) d++;
  if (navElOpen('favMask')) d++;
  if (navElOpen('bgEditorMask')) d++;
  if (navElOpen('nickLayoutMask')) d++;
  if (typeof searchState !== 'undefined' && searchState && searchState.visible) d++;
  else if (typeof searchState !== 'undefined' && searchState && searchState.returnWhenVideoCloses) d++;
  if (navElOpen('settingsPage')) d++;
  if (navElOpen('msgPage')) d++;
  if (typeof state !== 'undefined' && state.overlayOpen && typeof player !== 'undefined' && player && player.fullscreen) d++;
  if (typeof state !== 'undefined' && state.overlayOpen) d++;
  return d;
}
/* 页内自带返回箭头的浅色页头页（搜索 / 消息 / 设置 / 他人主页 / 评论详情）：
   这些页面隐藏悬浮返回圆钮，改用页头内的小号返回箭头，避免压住标题；
   视频页 / 图片查看 / 直播 / 流视频以及各类弹层仍使用悬浮圆钮 */
function topLayerUsesInPageBack() {
  if (navElOpen('imageViewer')) return false;
  if (navElOpen('commentComposeMask')) return false;
  if (navElOpen('replySheetMask')) return false;
  if (navElOpen('coinMask')) return false;
  if (navElOpen('favMask')) return false;
  if (navElOpen('vpMoreMask')) return false;
  if (navElOpen('dmSheetMask')) return false;
  if (navElOpen('pluginMenuMask')) return false;
  if (navElOpen('pluginDock')) return false;
  if (navElOpen('bgEditorMask')) return false;
  if (navElOpen('nickLayoutMask')) return false;
  if (typeof state !== 'undefined' && state.liveRoomOpen) return false;
  if (typeof flowState !== 'undefined' && flowState && flowState.open) return false;
  // 页头页按实际叠放高低判断：评论详情 / 他人主页 / 设置 / 搜索 都盖在视频层之上，
  // 从视频叠上来时 video 层仍处于打开状态，必须先判这些页才不会出现两个返回按钮
  if (typeof state !== 'undefined' && state.detailOpen) return true;
  if (typeof userProfilePage !== 'undefined' && userProfilePage && !userProfilePage.hidden
      && !userProfilePage.classList.contains('under-video')) return true;
  if (navElOpen('settingsPage')) return true;
  if (typeof searchState !== 'undefined' && searchState && searchState.visible) return true;
  if (typeof state !== 'undefined' && state.overlayOpen) return false;
  if (navElOpen('msgPage')) return true;
  return false;
}
var globalBackTimer = 0;
function updateGlobalBackButton() {
  if (globalBackTimer) { clearTimeout(globalBackTimer); globalBackTimer = 0; }
  if (!globalBackBtnEl) return;
  var depth = navBackDepth();
  var inPage = depth > 0 && topLayerUsesInPageBack();
  globalBackBtnEl.hidden = depth <= 0 || inPage;
}
function scheduleGlobalBackUpdate() {
  if (globalBackTimer) return;
  globalBackTimer = setTimeout(function () {
    globalBackTimer = 0;
    updateGlobalBackButton();
  }, 60);
}
window.__updateGlobalBack = updateGlobalBackButton;
window.__handleBack = function () {
  var handled = handleBackInternal();
  updateGlobalBackButton();
  setTimeout(updateGlobalBackButton, 90);
  setTimeout(updateGlobalBackButton, 380);
  return handled;
};
if (globalBackBtnEl) {
  globalBackBtnEl.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    window.__handleBack();
  });
}
(function observeGlobalBackLayers() {
  if (typeof MutationObserver === 'function') {
    var ids = ['settingsPage', 'msgPage', 'searchPage', 'videoOverlay', 'commentDetail', 'flowOverlay', 'flowCommentMask',
      'liveRoomOverlay', 'userProfilePage', 'replySheetMask', 'coinMask', 'favMask', 'vpMoreMask', 'dmSheetMask',
      'pluginMenuMask', 'pluginDock', 'bgEditorMask', 'nickLayoutMask', 'commentComposeMask', 'imageViewer'];
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      try {
        new MutationObserver(scheduleGlobalBackUpdate).observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] });
      } catch (e) {}
    });
  }
  setInterval(scheduleGlobalBackUpdate, 900);
  updateGlobalBackButton();
})();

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
  if (typeof initUpdateChecker === 'function') initUpdateChecker();
  if (typeof initActivityCenter === 'function') initActivityCenter();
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
