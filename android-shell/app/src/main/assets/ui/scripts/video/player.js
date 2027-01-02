/* ============ 视频播放页 ============ */
var overlay = document.getElementById('videoOverlay');
var overlayScroll = document.getElementById('vpScroll');
var videoEl = document.getElementById('vpVideo');
var playerMask = document.getElementById('vpPlayerMask');
var vpTitle = document.getElementById('vpTitle');
var vpMeta = document.getElementById('vpMeta');
if (vpMeta) {
  vpMeta.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.vp-up-link') : null;
    if (!btn) return;
    var mid = btn.getAttribute('data-up-mid');
    if (mid) openUserProfilePage(mid);
  });
}
var vpTags = document.getElementById('vpTags');
var tabRelatedBtn = document.getElementById('tabRelatedBtn');
var tabCommentsBtn = document.getElementById('tabCommentsBtn');
var tabCollectionBtn = document.getElementById('tabCollectionBtn');
var tabIndicator = document.getElementById('tabIndicator');
var panelRelated = document.getElementById('panelRelated');
var panelComments = document.getElementById('panelComments');
var panelCollection = document.getElementById('panelCollection');
var relatedList = document.getElementById('relatedList');
var commentList = document.getElementById('commentList');
var commentCount = document.getElementById('commentCount');
var vpBack = document.getElementById('vpBack');
var vpPlayerWrap = document.getElementById('vpPlayerWrap');
var vpTapLayer = document.getElementById('vpTapLayer');
var vpCenterPlay = document.getElementById('vpCenterPlay');
var vpCenterFlash = document.getElementById('vpCenterFlash');
var vpCtrl = document.getElementById('vpCtrl');
var vpSeek = document.getElementById('vpSeek');
var vpSeekFill = document.getElementById('vpSeekFill');
var vpPlayBtn = document.getElementById('vpPlayBtn');
var vpTime = document.getElementById('vpTime');
var vpMuteBtn = document.getElementById('vpMuteBtn');
var vpFullBtn = document.getElementById('vpFullBtn');
var vpFlowBtn = document.getElementById('vpFlowBtn');
var vpMoreBtn = document.getElementById('vpMoreBtn');
var vpMoreMask = document.getElementById('vpMoreMask');
var vpMoreBody = document.getElementById('vpMoreBody');
var vpMoreClose = document.getElementById('vpMoreClose');
var vpCoverImg = document.getElementById('vpCoverImg');
var vpFloatComments = document.getElementById('vpFloatComments');
var vpFloatList = document.getElementById('vpFloatList');
var vpFloatClose = document.getElementById('vpFloatClose');
var overlayAnim = null;

/* ---------- 统一播放器状态层（字幕 / 手势 / HUD / 亮度统一读写 player） ---------- */
var player = {
  session: 0,
  bvid: '',
  aid: 0,
  cid: 0,
  status: 'idle',          // idle | loading | ready | playing | paused | ended | error
  fullscreen: false,
  controlsShown: false,
  seeking: false,
  duration: 0,
  currentTime: 0,
  gesture: null,
  hud: null,
  subtitle: null,
  brightness: null,
  suspended: null,         // { reason, wasPlaying, session }
  backgroundPlay: false,
  bgAudioActive: false,
  pendingBgResume: false,
  autoFullscreen: false,
  videoRatio: 0,
  timers: { controls: 0, flash: 0, flashOff: 0 }
};
/* ---------- 视频页画幅适配：竖屏/手机比例视频按实际比例放大播放器 ---------- */
function vpVideoPortraitRatio(w, h, rotate) {
  w = Number(w) || 0;
  h = Number(h) || 0;
  var sw = (Math.abs(Math.round((Number(rotate) || 0) / 90)) % 2) === 1;
  if (sw) { var t = w; w = h; h = t; }
  if (!(w > 0 && h > 0)) return 0;
  return h / w;
}
function updateVpOverlayMetrics() {
  if (!overlay) return;
  try {
    var dm = overlay.querySelector('.dm-bar');
    var h = dm ? dm.offsetHeight : 0;
    if (h > 0) overlay.style.setProperty('--vp-dm-bar-h', h + 'px');
  } catch (e) {}
}
function updateVpPortraitPlayerHeight() {
  if (!overlay) return;
  updateVpOverlayMetrics();
  var ratio = Number(player.videoRatio) || 0;
  if (!(ratio > 1.05)) return;
  var vw = window.innerWidth || document.documentElement.clientWidth || 412;
  var vh = window.innerHeight || document.documentElement.clientHeight || 818;
  // 竖屏视频连同下方弹幕栏最多占半屏，给评论区留出足够空间
  var dmBar = document.querySelector('#videoOverlay .dm-bar');
  var dmH = dmBar ? dmBar.offsetHeight : 0;
  if (!dmH) dmH = 52;
  var maxH = Math.max(120, Math.floor(vh * 0.5) - dmH);
  var h = Math.min(vw * ratio, maxH);
  overlay.style.setProperty('--vp-player-h', Math.max(120, Math.round(h)) + 'px');
  overlay.classList.add('vp-portrait');
}
function applyVpPlayerAspect(w, h, rotate) {
  var ratio = vpVideoPortraitRatio(w, h, rotate);
  if (!(ratio > 1.05)) {
    player.videoRatio = 0;
    if (overlay) {
      overlay.classList.remove('vp-portrait');
      overlay.style.removeProperty('--vp-player-h');
    }
    return;
  }
  player.videoRatio = ratio;
  updateVpPortraitPlayerHeight();
}
function resetVpPlayerAspect() {
  player.videoRatio = 0;
  if (overlay) {
    overlay.classList.remove('vp-portrait');
    overlay.style.removeProperty('--vp-player-h');
  }
}
function playerIsCurrent(session) { return !!session && session === player.session; }
function playerBeginSession(bvid) {
  player.session += 1;
  player.bvid = bvid || '';
  player.aid = 0;
  player.cid = 0;
  player.status = 'loading';
  player.fullscreen = false;
  player.seeking = false;
  player.duration = 0;
  player.currentTime = 0;
  player.gesture = null;
  player.hud = null;
  player.subtitle = null;
  player.brightness = null;
  player.suspended = null;
  player.backgroundPlay = false;
  player.bgAudioActive = false;
  player.pendingBgResume = false;
  player.autoFullscreen = false;
  if (typeof cleanupPlayerExtras === 'function') cleanupPlayerExtras('begin');
  return player.session;
}
function playerEndSession(reason) {
  if (player.session) player.session += 1;
  player.status = 'idle';
  player.fullscreen = false;
  player.seeking = false;
  player.gesture = null;
  player.hud = null;
  player.subtitle = null;
  player.brightness = null;
  player.suspended = null;
  if (player.backgroundPlay || player.bgAudioActive) {
    try {
      if (window.AndroidBridge && window.AndroidBridge.stopBackgroundAudio) window.AndroidBridge.stopBackgroundAudio();
    } catch (e) {}
  }
  disarmBackgroundService();
  player.backgroundPlay = false;
  player.bgAudioActive = false;
  player.pendingBgResume = false;
  player.autoFullscreen = false;
  if (typeof cleanupPlayerExtras === 'function') cleanupPlayerExtras(reason || 'end');
}
function playerSuspend(reason) {
  if (player.suspended) return;
  var wasPlaying = !videoEl.paused && !!videoEl.currentSrc;
  player.suspended = { reason: reason || 'host', wasPlaying: wasPlaying, session: player.session };
  if (wasPlaying) { try { videoEl.pause(); } catch (e) {} }
  if (typeof pausePlayerExtras === 'function') pausePlayerExtras(reason || 'host');
}
function playerResume(reason) {
  var info = player.suspended;
  if (!info) {
    if (typeof resumePlayerExtras === 'function') resumePlayerExtras(reason || 'resume');
    return;
  }
  if (reason && reason !== info.reason) return;
  player.suspended = null;
  if (typeof resumePlayerExtras === 'function') resumePlayerExtras(info.reason);
  if (info.reason === 'search' && info.wasPlaying && info.session === player.session && state.overlayOpen && videoEl.currentSrc) {
    var p = videoEl.play();
    if (p && p.catch) p.catch(function () {});
  }
}
/* 前台播放时预拉起后台播放前台服务（仅开启后台播放时）：退后台/锁屏可直接切入音频，避免后台启动前台服务被系统拒绝 */
function bgPlayInfo() {
  var vd = state.videoData || {};
  return { title: vd.title || '', artist: (vd.owner && vd.owner.name) || '' };
}
function armBackgroundService() {
  if (!(settings && settings.playerBackgroundPlay)) return;
  if (!state.overlayOpen || player.backgroundPlay || player.suspended) return;
  if (!videoEl.currentSrc || videoEl.paused) return;
  if (!(window.AndroidBridge && window.AndroidBridge.armBackgroundAudio)) return;
  try {
    var info = bgPlayInfo();
    window.AndroidBridge.armBackgroundAudio(info.title, info.artist);
  } catch (e) {}
}
function disarmBackgroundService() {
  if (!(window.AndroidBridge && window.AndroidBridge.disarmBackgroundAudio)) return;
  try { window.AndroidBridge.disarmBackgroundAudio(); } catch (e) {}
}
/* 后台音频转回前台视频：恢复播放可能在 WebView 尚不可见时被拒绝，挂起后重试直到真正播放 */
function playerKickPendingResume() {
  if (!player.pendingBgResume) return;
  if (!state.overlayOpen) { player.pendingBgResume = false; return; }
  if (!videoEl.paused) { player.pendingBgResume = false; return; }
  if (!videoEl.currentSrc) return;
  var p = videoEl.play();
  if (p && p.catch) p.catch(function () {});
  updateTimeUI();
}
window.__onHostPause = function (reason) {
  if (!state.overlayOpen) return;
  if (player.backgroundPlay) return;
  // 开启后台播放且当前正在播放：转为原生音频后台播放，避免 WebView 进入后台自动暂停视频
  if (settings && settings.playerBackgroundPlay && videoEl.currentSrc && !videoEl.paused) {
    player.backgroundPlay = true;
    if (window.AndroidBridge && window.AndroidBridge.startBackgroundAudio) {
      try {
        var vdBg = state.videoData || {};
        var upBg = (vdBg.owner && vdBg.owner.name) || '';
        var bgAudioUrl = videoEl.currentSrc;
        if (playerDub && playerDub.audio && playerDub.proxyUrl) bgAudioUrl = playerDub.proxyUrl;
        window.AndroidBridge.startBackgroundAudio(
          bgAudioUrl,
          Math.round((videoEl.currentTime || 0) * 1000),
          vdBg.title || '',
          upBg
        );
        player.bgAudioActive = true;
        try { videoEl.pause(); } catch (e) {}
        return;
      } catch (e) {
        player.bgAudioActive = false;
      }
    }
    return;
  }
  playerSuspend(reason || 'host');
};
window.__onHostResume = function (reason) {
  if (!state.overlayOpen) return;
  if (player.backgroundPlay) {
    var posMs = -1;
    if (window.AndroidBridge && window.AndroidBridge.stopBackgroundAudio) {
      try { posMs = Number(window.AndroidBridge.stopBackgroundAudio()); } catch (e) { posMs = -1; }
    }
    player.backgroundPlay = false;
    player.bgAudioActive = false;
    if (posMs >= 0 && isFinite(posMs)) {
      var sec = posMs / 1000;
      if (sec > 0) { try { videoEl.currentTime = sec; } catch (e) {} }
    }
    if (videoEl.currentSrc) {
      player.pendingBgResume = true;
      playerKickPendingResume();
      setTimeout(playerKickPendingResume, 150);
      setTimeout(playerKickPendingResume, 500);
      setTimeout(playerKickPendingResume, 1200);
    }
    updateTimeUI();
    if (typeof resumePlayerExtras === 'function') resumePlayerExtras('host');
    return;
  }
  if (player.suspended && player.suspended.reason === (reason || 'host')) playerResume(reason || 'host');
  else if (!player.suspended && typeof resumePlayerExtras === 'function') resumePlayerExtras('host');
  playerKickPendingResume();
  if (player.pendingBgResume) setTimeout(playerKickPendingResume, 220);
};
window.__shouldKeepBackgroundPlay = function () {
  return !!(player.backgroundPlay || (settings && settings.playerBackgroundPlay && state.overlayOpen && videoEl.currentSrc && !videoEl.paused));
};
document.addEventListener('visibilitychange', function () {
  if (document.hidden) window.__onHostPause('host');
  else window.__onHostResume('host');
});
window.__playerDebug = function () {
  return {
    session: player.session, bvid: player.bvid, aid: player.aid, cid: player.cid,
    status: player.status, fullscreen: player.fullscreen, seeking: player.seeking,
    controlsShown: player.controlsShown, duration: player.duration, currentTime: player.currentTime,
    gesture: player.gesture ? player.gesture.state : 'idle',
    subtitle: player.subtitle ? { currentId: player.subtitle.currentId, tracks: player.subtitle.tracks.length } : null
  };
};

/* ---------- 自定义播放器控件（已移除原生 controls，避免两套控制层叠加） ---------- */
var VP_ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.2-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5z"/></svg>';
var VP_ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';

function renderPlayerChrome() {
  var paused = player.status !== 'playing';
  var loading = player.status === 'loading' || player.status === 'idle' || player.status === 'error';
  vpPlayerWrap.classList.toggle('is-paused', paused);
  vpPlayerWrap.classList.toggle('is-loading', loading);
  vpPlayerWrap.classList.toggle('is-playing', !paused);
  if (overlay) overlay.classList.toggle('is-playing', !paused);
  if (document.body) document.body.classList.toggle('vp-playing', !paused && !!(state && state.overlayOpen));
  vpPlayerWrap.classList.toggle('vp-fullscreen', !!player.fullscreen);
  vpFullBtn.classList.toggle('is-full', !!player.fullscreen);
  vpFullBtn.setAttribute('aria-label', player.fullscreen ? '退出全屏' : '全屏');
  if (vpPlayBtn) vpPlayBtn.setAttribute('aria-label', paused ? '播放' : '暂停');
}
function playerSetStatus(status) {
  player.status = status;
  renderPlayerChrome();
  if (status === 'paused' || status === 'ended') showControls(false);
  else if (status === 'playing') showControls(true);
}
function showControls(autoHide) {
  player.controlsShown = true;
  vpCtrl.classList.add('show');
  vpPlayerWrap.classList.add('controls-shown');
  clearTimeout(player.timers.controls);
  if (autoHide && !videoEl.paused) {
    player.timers.controls = setTimeout(function () {
      if (!videoEl.paused && !player.seeking) hideControls();
    }, 3200);
  }
}
function hideControls() {
  clearTimeout(player.timers.controls);
  player.controlsShown = false;
  vpCtrl.classList.remove('show');
  vpPlayerWrap.classList.remove('controls-shown');
}
function updatePlayUI() {
  if (player.bgAudioActive) return;
  var status;
  if (videoEl.ended) status = 'ended';
  else if (videoEl.paused) status = 'paused';
  else status = 'playing';
  playerSetStatus(status);
}
function flashCenter(kind) {
  clearTimeout(player.timers.flash);
  clearTimeout(player.timers.flashOff);
  vpCenterFlash.innerHTML = VP_ICON_PLAY;
  vpPlayerWrap.classList.add('vp-flashing');
  vpCenterFlash.classList.add('show');
  player.timers.flash = setTimeout(function () {
    vpCenterFlash.classList.remove('show');
    player.timers.flashOff = setTimeout(function () {
      vpPlayerWrap.classList.remove('vp-flashing');
    }, 230);
  }, 420);
}
function updateTimeUI() {
  var dur = videoEl.duration;
  if (!isFinite(dur) || dur <= 0) dur = 0;
  var cur = videoEl.currentTime || 0;
  player.duration = dur;
  player.currentTime = cur;
  if (!player.seeking) {
    var pct = dur ? Math.min(100, Math.max(0, cur / dur * 100)) : 0;
    vpSeek.value = String(Math.round(pct * 10));
    if (vpSeekFill) vpSeekFill.style.setProperty('--vp-progress-num', String(pct / 100));
  }
  vpTime.textContent = formatDuration(cur) + ' / ' + formatDuration(dur);
  if (typeof updateSubtitleAt === 'function') updateSubtitleAt();
}
function updateMuteUI() {
  if (!vpMuteBtn) return;
  var muted = (playerDub && playerDub.audio) ? !!playerDub.audio.muted : (videoEl.muted || videoEl.volume === 0);
  vpMuteBtn.classList.toggle('muted', muted);
  vpMuteBtn.setAttribute('aria-label', muted ? '取消静音' : '静音');
}
function togglePlay() {
  if (!videoEl.currentSrc) return;
  if (Date.now() < (gesture.suppressClickUntil || 0)) return;
  if (videoEl.paused) {
    var p = videoEl.play();
    if (p && p.catch) p.catch(function () {});
    flashCenter('play');
  } else {
    videoEl.pause();
    flashCenter('pause');
  }
  showControls(!videoEl.paused);
}
function seekFromSlider() {
  var dur = videoEl.duration;
  if (!isFinite(dur) || dur <= 0) return;
  var pct = Number(vpSeek.value) / 1000;
  var t = pct * dur;
  videoEl.currentTime = t;
  player.currentTime = t;
  if (vpSeekFill) vpSeekFill.style.setProperty('--vp-progress-num', String(pct));
  vpTime.textContent = formatDuration(t) + ' / ' + formatDuration(dur);
  if (typeof updateSubtitleAt === 'function') updateSubtitleAt();
}
function applyHostOrientation(landscape) {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.setScreenOrientation === 'function') {
      window.AndroidBridge.setScreenOrientation(landscape ? 'landscape' : 'portrait');
    }
  } catch (e) {}
}
function setFullscreen(on, fromAuto) {
  var enable = typeof on === 'boolean' ? on : !player.fullscreen;
  if (!fromAuto) player.autoFullscreen = false;
  else if (enable) player.autoFullscreen = true;
  var changed = player.fullscreen !== enable;
  player.fullscreen = enable;
  if (!fromAuto && changed) applyHostOrientation(enable);
  renderPlayerChrome();
  if (!enable && typeof setFloatCommentsOpen === 'function') setFloatCommentsOpen(false);
  if (typeof onPlayerFullscreenChange === 'function') onPlayerFullscreenChange(enable);
  if (typeof syncNativeStatusBar === 'function') {
    var darkCtx = enable || (typeof flowState !== 'undefined' && flowState && flowState.open)
      || (typeof state !== 'undefined' && state.detailOpen && typeof commentDetailPinned !== 'undefined' && commentDetailPinned);
    syncNativeStatusBar(!!darkCtx);
  }
  showControls(!videoEl.paused);
}
function syncOrientationFullscreen() {
  if (!state.overlayOpen) return;
  updateVpOverlayMetrics();
  updateVpPortraitPlayerHeight();
  var landscape = window.innerWidth > window.innerHeight;
  if (landscape) {
    if (!player.fullscreen) setFullscreen(true, true);
  } else if (player.autoFullscreen) {
    player.autoFullscreen = false;
    if (player.fullscreen) setFullscreen(false);
  }
}
function setVideoCover(url) {
  if (!vpCoverImg) return;
  var u = httpsUrl(url || '');
  if (u) {
    if (vpCoverImg.getAttribute('src') !== u) vpCoverImg.src = u;
    vpCoverImg.hidden = false;
  } else {
    vpCoverImg.hidden = true;
    vpCoverImg.removeAttribute('src');
  }
}
function hideVideoCover() {
  if (vpCoverImg && !vpCoverImg.hidden) vpCoverImg.hidden = true;
}
function applyFloatCommentsSide() {
  if (!vpFloatComments) return;
  var side = settings.floatCommentsSide === 'left' ? 'left' : 'right';
  vpFloatComments.classList.toggle('side-left', side === 'left');
  vpFloatComments.classList.toggle('side-right', side === 'right');
}
var floatReplyObserver = null;
var floatBadgeObserver = null;
function ensureFloatObservers() {
  if (!vpFloatList) return;
  if (!floatReplyObserver) {
    floatReplyObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var box = entry.target;
        var rootRpid = box.getAttribute('data-root');
        var oid = currentAid();
        if (entry.isIntersecting) {
          box.dataset.visible = '1';
          if (box.dataset.loaded) return;
          if (isFastCommentScroll('float')) return;
          loadRootReplies(box, 1);
        } else {
          delete box.dataset.visible;
          if (oid && rootRpid) {
            var key = 'reply:' + replyCacheKey(oid, rootRpid, 1, REPLY_PS);
            commentQueueCancel(function (e) { return e.key === key && e.cancellable; });
          }
        }
      });
    }, { root: vpFloatList, rootMargin: '220px 0px' });
  }
  if (!floatBadgeObserver) {
    floatBadgeObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        if (isFastCommentScroll('float')) return;
        var el = entry.target;
        floatBadgeObserver.unobserve(el);
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      });
    }, { root: vpFloatList, rootMargin: '60px 0px' });
  }
}
function renderFloatComments() {
  if (!vpFloatList) return;
  vpFloatList.innerHTML = '';
  var list = state.commentReplies || [];
  if (!list.length) {
    vpFloatList.innerHTML = '<div class="empty-tip">暂无评论</div>';
    return;
  }
  ensureFloatObservers();
  var frag = document.createDocumentFragment();
  var items = [], boxes = [];
  list.forEach(function (r, i) {
    var res = createRootCommentWrap(r, i, items, boxes);
    frag.appendChild(res.wrap);
  });
  vpFloatList.appendChild(frag);
  items.forEach(function (el) {
    var mid = el.getAttribute('data-mid');
    if (mid) floatBadgeObserver.observe(el);
  });
  boxes.forEach(queueReplyPreviewLoad);
}
if (vpFloatList) {
  vpFloatList.addEventListener('scroll', function () {
    trackCommentScroll('float', vpFloatList);
    if (isFastCommentScroll('float')) return;
    autoLoadMoreRootComments();
  }, { passive: true });
}
function setFloatCommentsOpen(on) {
  if (!vpFloatComments) return;
  if (on && !player.fullscreen) on = false;
  if (on) {
    applyFloatCommentsSide();
    renderFloatComments();
    vpFloatComments.hidden = false;
  } else {
    vpFloatComments.hidden = true;
  }
}
function toggleFloatComments() {
  if (!player.fullscreen || !vpFloatComments) return;
  setFloatCommentsOpen(vpFloatComments.hidden);
  showControls(!videoEl.paused);
}
function resetPlayerUI() {
  clearTimeout(player.timers.controls);
  clearTimeout(player.timers.flash);
  clearTimeout(player.timers.flashOff);
  player.seeking = false;
  player.controlsShown = false;
  hideControls();
  vpCenterFlash.classList.remove('show');
  vpPlayerWrap.classList.remove('vp-flashing');
  player.status = 'paused';
  player.fullscreen = false;
  player.duration = 0;
  player.currentTime = 0;
  renderPlayerChrome();
  vpSeek.value = '0';
  if (vpSeekFill) vpSeekFill.style.setProperty('--vp-progress-num', '0');
  vpTime.textContent = '00:00 / 00:00';
  if (vpMuteBtn) vpMuteBtn.classList.toggle('muted', videoEl.muted || videoEl.volume === 0);
  if (typeof resetPausedMiniBar === 'function') resetPausedMiniBar();
}

/* 视频单击：显示/隐藏控制栏；双击：播放/暂停（仅双击暂停） */
var videoTap = { lastAt: 0, singleTimer: 0 };
vpTapLayer.addEventListener('click', function () {
  if (Date.now() < (gesture.suppressClickUntil || 0)) return;
  var now = Date.now();
  if (now - videoTap.lastAt <= 320) {
    clearTimeout(videoTap.singleTimer);
    videoTap.singleTimer = 0;
    videoTap.lastAt = 0;
    togglePlay();
    return;
  }
  videoTap.lastAt = now;
  clearTimeout(videoTap.singleTimer);
  videoTap.singleTimer = setTimeout(function () {
    videoTap.singleTimer = 0;
    videoTap.lastAt = 0;
    if (player.fullscreen && vpFloatComments && !vpFloatComments.hidden) {
      setFloatCommentsOpen(false);
      return;
    }
    if (player.controlsShown) hideControls();
    else showControls(!videoEl.paused);
  }, 320);
});
/* 全屏双指滑动：呼出 / 收起悬浮评论区 */
var floatSwipe = { tracking: false, fired: false, startX: 0, startY: 0 };
vpTapLayer.addEventListener('touchstart', function (e) {
  if (!player.fullscreen || !e.touches || e.touches.length < 2) {
    if (!e.touches || e.touches.length < 2) floatSwipe.tracking = false;
    return;
  }
  floatSwipe.tracking = true;
  floatSwipe.fired = false;
  floatSwipe.startX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
  floatSwipe.startY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
}, { passive: true });
vpTapLayer.addEventListener('touchmove', function (e) {
  if (!player.fullscreen || !floatSwipe.tracking || floatSwipe.fired || !e.touches || e.touches.length < 2) return;
  var x = (e.touches[0].clientX + e.touches[1].clientX) / 2;
  var y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
  if (Math.abs(x - floatSwipe.startX) > 40 || Math.abs(y - floatSwipe.startY) > 40) {
    floatSwipe.fired = true;
    floatSwipe.tracking = false;
    gesture.suppressClickUntil = Date.now() + 400;
    toggleFloatComments();
  }
}, { passive: true });
vpTapLayer.addEventListener('touchend', function (e) {
  if (!e.touches || e.touches.length < 2) floatSwipe.tracking = false;
}, { passive: true });
if (vpFloatClose) vpFloatClose.addEventListener('click', function (e) {
  e.stopPropagation();
  setFloatCommentsOpen(false);
});
applyFloatCommentsSide();
window.addEventListener('resize', syncOrientationFullscreen);
window.addEventListener('orientationchange', function () {
  setTimeout(syncOrientationFullscreen, 120);
});
vpCenterPlay.addEventListener('click', function (e) { e.stopPropagation(); togglePlay(); });
if (vpPlayBtn) vpPlayBtn.addEventListener('click', function (e) { e.stopPropagation(); togglePlay(); });
if (vpMuteBtn) vpMuteBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  if (playerDub && playerDub.audio) {
    playerDub.userMuted = !playerDub.userMuted;
    playerDub.audio.muted = playerDub.userMuted;
    videoEl.muted = true;
  } else {
    videoEl.muted = !videoEl.muted;
  }
  updateMuteUI();
  showControls(!videoEl.paused);
});
vpFullBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  setFullscreen();
});
if (vpFlowBtn) {
  vpFlowBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (typeof openFlowFromCurrentVideo === 'function') openFlowFromCurrentVideo();
  });
}
/* ---------- B站 AI 原声翻译（AI 配音）：原声 MP4 静音播放画面 + DASH 音频轨同步播放 ---------- */
var playerDub = {
  languages: [],
  lang: '',
  audio: null,
  proxyUrl: '',
  userMuted: false,
  hasDub: false,
  pending: false,
  fetchSeq: 0
};
function stopPlayerDubAudio(restoreMute) {
  playerDub.fetchSeq += 1;
  playerDub.pending = false;
  var a = playerDub.audio;
  playerDub.audio = null;
  if (a) {
    try { a.pause(); } catch (e) {}
    try { a.removeAttribute('src'); } catch (e) {}
    try { a.load(); } catch (e) {}
  }
  if (playerDub.proxyUrl) {
    releaseMediaProxyUrl(playerDub.proxyUrl);
    playerDub.proxyUrl = '';
  }
  playerDub.hasDub = false;
  if (restoreMute) {
    try { videoEl.muted = !!playerDub.userMuted; } catch (e) {}
    updateMuteUI();
  }
}
function syncDubAudioToVideo(forceSeek) {
  var a = playerDub.audio;
  if (!a || !state.overlayOpen) return;
  if (forceSeek && isFinite(videoEl.currentTime)) {
    try { if (Math.abs((a.currentTime || 0) - (videoEl.currentTime || 0)) > 0.08) a.currentTime = videoEl.currentTime || 0; } catch (e) {}
  }
  if (videoEl.paused) {
    try { if (!a.paused) a.pause(); } catch (e) {}
  } else if (a.readyState >= 1) {
    try {
      if (a.paused) {
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }
}
function fallbackPlayerDubToOriginal() {
  stopPlayerDubAudio(true);
  playerDub.lang = '';
  showToast('AI 配音加载失败，已切回原声');
  if (vpMoreMask && !vpMoreMask.hidden) renderVpMoreSheet();
}
function startPlayerDub(lang, cid, userMuted) {
  stopPlayerDubAudio(false);
  var seq = ++playerDub.fetchSeq;
  var token = state.loadToken;
  var bvid = (state.videoData && state.videoData.bvid) || state.currentBvid || '';
  if (!lang || !bvid || !cid) { fallbackPlayerDubToOriginal(); return; }
  playerDub.lang = lang;
  playerDub.hasDub = true;
  playerDub.pending = true;
  playerDub.userMuted = !!userMuted;
  videoEl.muted = true;
  updateMuteUI();
  apiGet('https://api.bilibili.com/x/player/wbi/playurl', {
    bvid: bvid, cid: cid, qn: 80, fnval: 16, fnver: 0, fourk: 0, cur_language: lang
  }, { wbi: true, timeoutMs: 15000 }).then(function (data) {
    if (seq !== playerDub.fetchSeq || token !== state.loadToken || !state.overlayOpen) return;
    var list = (data && data.dash && data.dash.audio) || [];
    if (!list.length || (data.cur_language && data.cur_language !== lang)) {
      fallbackPlayerDubToOriginal();
      return;
    }
    list.sort(function (a, b) { return (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0); });
    var pick = list[0];
    var urls = [];
    var base = pick.baseUrl || pick.base_url || '';
    if (base) urls.push(base);
    var backups = pick.backupUrl || pick.backup_url || [];
    if (Array.isArray(backups)) backups.forEach(function (u) { if (u && urls.indexOf(u) < 0) urls.push(u); });
    if (!urls.length) { fallbackPlayerDubToOriginal(); return; }
    var proxy = mediaProxyMediaUrls(urls);
    var audio = new Audio();
    audio.preload = 'auto';
    audio.muted = !!playerDub.userMuted;
    playerDub.audio = audio;
    playerDub.proxyUrl = proxy && proxy.indexOf('127.0.0.1:') >= 0 ? proxy : '';
    audio.addEventListener('loadedmetadata', function () {
      if (audio !== playerDub.audio) return;
      playerDub.pending = false;
      try { audio.currentTime = videoEl.currentTime || 0; } catch (e) {}
      syncDubAudioToVideo(false);
      updateMuteUI();
    });
    audio.addEventListener('error', function () {
      if (audio !== playerDub.audio) return;
      fallbackPlayerDubToOriginal();
    });
    audio.src = proxy;
    audio.load();
  }, function () {
    if (seq !== playerDub.fetchSeq) return;
    fallbackPlayerDubToOriginal();
  });
}
function applyPlayerDubLanguage(lang) {
  lang = lang || '';
  if (!lang) {
    stopPlayerDubAudio(true);
    playerDub.lang = '';
    return;
  }
  var supported = false;
  for (var i = 0; i < playerDub.languages.length; i++) {
    if (playerDub.languages[i].lang === lang) { supported = true; break; }
  }
  if (!supported) {
    showToast('该视频暂不支持此 AI 配音');
    playerDub.lang = '';
    stopPlayerDubAudio(true);
    return;
  }
  var cid = state.videoData && state.videoData.cid;
  var prevMuted = playerDub.hasDub ? playerDub.userMuted : (videoEl.muted || false);
  startPlayerDub(lang, cid, prevMuted);
}
function applyPlayerDubMeta(data, token) {
  var info = data && data.language;
  var items = (info && info.support && Array.isArray(info.items)) ? info.items.filter(function (it) { return it && it.lang; }) : [];
  playerDub.languages = items;
  var pref = settings.playerDubLang || '';
  var chosen = '';
  for (var i = 0; i < items.length; i++) {
    if (items[i].lang === pref) { chosen = pref; break; }
  }
  playerDub.lang = chosen;
  if (!chosen) {
    stopPlayerDubAudio(true);
  } else {
    var cid = (state.videoData && state.videoData.cid) || (chosen && 0);
    startPlayerDub(chosen, cid, videoEl.muted || false);
  }
  if (vpMoreMask && !vpMoreMask.hidden) renderVpMoreSheet();
}
videoEl.addEventListener('play', function () {
  if (!playerDub.audio) return;
  syncDubAudioToVideo(true);
  setTimeout(function () { syncDubAudioToVideo(false); }, 120);
});
videoEl.addEventListener('playing', function () {
  if (playerDub.audio) syncDubAudioToVideo(true);
});
videoEl.addEventListener('pause', function () {
  if (playerDub.audio) { try { playerDub.audio.pause(); } catch (e) {} }
});
videoEl.addEventListener('waiting', function () {
  if (playerDub.audio) { try { playerDub.audio.pause(); } catch (e) {} }
});
videoEl.addEventListener('seeking', function () {
  if (playerDub.audio) syncDubAudioToVideo(true);
});
videoEl.addEventListener('seeked', function () {
  if (playerDub.audio) syncDubAudioToVideo(true);
});
videoEl.addEventListener('timeupdate', function () {
  var a = playerDub.audio;
  if (!a || a.readyState < 1 || videoEl.paused) return;
  if (Math.abs((a.currentTime || 0) - (videoEl.currentTime || 0)) > 0.45) {
    try { a.currentTime = videoEl.currentTime || 0; } catch (e) {}
  }
});

/* 更多视频设置：上滑抽屉（循环播放 / 后台播放 / 字幕） */
function applyPlayerOptions() {
  try { videoEl.loop = !!(settings && settings.playerLoop); } catch (e) {}
}
function renderVpMoreSheet() {
  if (!vpMoreBody) return;
  var st = player.subtitle;
  var tracks = (st && st.tracks) ? st.tracks : [];
  var currentId = st ? st.currentId : null;
  var html =
    '<div class="vp-more-section">' +
      '<div class="vp-more-section-title">播放</div>' +
      '<div class="vp-more-row"><span class="setting-label">循环播放</span>' +
        '<button type="button" class="dm-switch' + (settings.playerLoop ? ' on' : '') + '" data-vp-opt="playerLoop" role="switch" aria-checked="' + (settings.playerLoop ? 'true' : 'false') + '" aria-label="循环播放"></button>' +
      '</div>' +
      '<div class="vp-more-row"><span class="setting-label">后台播放</span>' +
        '<button type="button" class="dm-switch' + (settings.playerBackgroundPlay ? ' on' : '') + '" data-vp-opt="playerBackgroundPlay" role="switch" aria-checked="' + (settings.playerBackgroundPlay ? 'true' : 'false') + '" aria-label="后台播放"></button>' +
      '</div>' +
      '<div class="vp-more-row"><span class="setting-label">全屏悬浮评论区</span>' +
        '<div class="segmented vp-side-seg">' +
          '<button type="button" class="seg-btn' + (settings.floatCommentsSide === 'left' ? ' active' : '') + '" data-vp-side="left">左侧</button>' +
          '<button type="button" class="seg-btn' + (settings.floatCommentsSide !== 'left' ? ' active' : '') + '" data-vp-side="right">右侧</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  if (playerDub.languages && playerDub.languages.length) {
    html +=
      '<div class="vp-more-section">' +
        '<div class="vp-more-section-title">AI 配音（原声翻译）</div>' +
        '<div class="vp-sub-tracks">' +
          '<button type="button" class="vp-sub-track-btn' + (!playerDub.lang ? ' active' : '') + '" data-dub-lang="">原声</button>';
    playerDub.languages.forEach(function (it) {
      html += '<button type="button" class="vp-sub-track-btn' + (playerDub.lang === it.lang ? ' active' : '') + '" data-dub-lang="' + esc(it.lang) + '">' +
        esc(it.title || it.lang) + '</button>';
    });
    html += '</div></div>';
  }
  html +=
    '<div class="vp-more-section">' +
      '<div class="vp-more-section-title">字幕</div>';
  if (!tracks.length) {
    html += '<div class="vp-sub-empty">当前视频暂无可用字幕</div>';
  } else {
    html += '<div class="vp-sub-tracks">' +
      '<button type="button" class="vp-sub-track-btn' + (!currentId ? ' active' : '') + '" data-sub-id="">无字幕</button>';
    tracks.forEach(function (tr) {
      html += '<button type="button" class="vp-sub-track-btn' + (currentId === tr.id ? ' active' : '') + '" data-sub-id="' + esc(tr.id) + '">' +
        esc(tr.label) + (tr.isTrans ? '<small>翻译</small>' : (tr.isAI ? '<small>AI</small>' : '')) + '</button>';
    });
    html += '</div>';
  }
  var sizeVal = Number(settings.subtitleSize) || 18;
  var bgPct = Math.round((isFinite(Number(settings.subtitleBg)) ? Number(settings.subtitleBg) : 0.45) * 100);
  var yVal = Number(settings.subtitleY);
  if (!isFinite(yVal)) yVal = 96;
  html +=
    '<div class="vp-sub-style-row"><span>字号</span><input type="range" data-sub-set="size" min="14" max="28" step="1" value="' + sizeVal + '"><em>' + sizeVal + '</em></div>' +
    '<div class="vp-sub-style-row"><span>背景</span><input type="range" data-sub-set="bg" min="0" max="80" step="5" value="' + bgPct + '"><em>' + bgPct + '%</em></div>' +
    '<div class="vp-sub-style-row"><span>位置</span><input type="range" data-sub-set="y" min="12" max="130" step="2" value="' + yVal + '"><em>' + yVal + '</em></div>' +
    '</div>';
  vpMoreBody.innerHTML = html;
}
function openVpMoreSheet() {
  if (!vpMoreMask || !vpMoreBody) return;
  renderVpMoreSheet();
  vpMoreMask.hidden = false;
  void vpMoreMask.offsetWidth;
  vpMoreMask.classList.add('show');
}
function closeVpMoreSheet() {
  if (!vpMoreMask || vpMoreMask.hidden) return false;
  vpMoreMask.classList.remove('show');
  setTimeout(function () {
    if (!vpMoreMask.classList.contains('show')) vpMoreMask.hidden = true;
  }, 240);
  return true;
}
function hideVpMoreSheetNow() {
  if (!vpMoreMask) return;
  vpMoreMask.classList.remove('show');
  vpMoreMask.hidden = true;
}
if (vpMoreBtn && vpMoreMask && vpMoreBody) {
  vpMoreBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    openVpMoreSheet();
  });
  if (vpMoreClose) vpMoreClose.addEventListener('click', function () { closeVpMoreSheet(); });
  vpMoreMask.addEventListener('click', function (e) {
    if (e.target === vpMoreMask) closeVpMoreSheet();
  });
  vpMoreBody.addEventListener('click', function (e) {
    var sw = e.target && e.target.closest ? e.target.closest('[data-vp-opt]') : null;
    if (sw) {
      var key = sw.getAttribute('data-vp-opt');
      if (key !== 'playerLoop' && key !== 'playerBackgroundPlay') return;
      settings[key] = !settings[key];
      saveSettings();
      applyPlayerOptions();
      sw.classList.toggle('on', !!settings[key]);
      sw.setAttribute('aria-checked', settings[key] ? 'true' : 'false');
      if (key === 'playerBackgroundPlay') {
        if (settings[key]) armBackgroundService();
        else disarmBackgroundService();
      }
      showToast(key === 'playerLoop'
        ? (settings.playerLoop ? '已开启循环播放' : '已关闭循环播放')
        : (settings.playerBackgroundPlay ? '已开启后台播放' : '已关闭后台播放'));
      return;
    }
    var sideBtn = e.target && e.target.closest ? e.target.closest('[data-vp-side]') : null;
    if (sideBtn) {
      settings.floatCommentsSide = sideBtn.getAttribute('data-vp-side') === 'left' ? 'left' : 'right';
      saveSettings();
      applyFloatCommentsSide();
      var segWrap = sideBtn.parentNode;
      if (segWrap) Array.prototype.forEach.call(segWrap.querySelectorAll('.seg-btn'), function (b) {
        b.classList.toggle('active', b === sideBtn);
      });
      return;
    }
    var dubBtn = e.target && e.target.closest ? e.target.closest('[data-dub-lang]') : null;
    if (dubBtn) {
      var dubLang = dubBtn.getAttribute('data-dub-lang') || '';
      settings.playerDubLang = dubLang;
      saveSettings();
      applyPlayerDubLanguage(dubLang);
      renderVpMoreSheet();
      return;
    }
    var trackBtn = e.target && e.target.closest ? e.target.closest('.vp-sub-track-btn') : null;
    if (trackBtn) {
      var id = trackBtn.getAttribute('data-sub-id') || null;
      if (!id) {
        settings.subtitlePref = 'off';
      } else {
        var st = player.subtitle;
        var track = null;
        if (st && st.tracks) {
          for (var i = 0; i < st.tracks.length; i++) { if (st.tracks[i].id === id) { track = st.tracks[i]; break; } }
        }
        settings.subtitlePref = track ? (subtitleTrackLangKey(track) || 'off') : 'off';
      }
      saveSettings();
      setSubtitleTrack(id);
      renderVpMoreSheet();
    }
  });
  vpMoreBody.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var key = el.getAttribute('data-sub-set');
    if (!key) return;
    if (key === 'size') settings.subtitleSize = Number(el.value) || 18;
    else if (key === 'bg') settings.subtitleBg = (Number(el.value) || 0) / 100;
    else if (key === 'y') settings.subtitleY = Number(el.value) || 96;
    saveSettings();
    applySubtitleStyle();
    var em = el.parentNode ? el.parentNode.querySelector('em') : null;
    if (em) {
      if (key === 'bg') em.textContent = Math.round((Number(settings.subtitleBg) || 0) * 100) + '%';
      else if (key === 'size') em.textContent = String(settings.subtitleSize);
      else em.textContent = String(settings.subtitleY);
    }
  });
}
vpSeek.addEventListener('input', function () {
  player.seeking = true;
  seekFromSlider();
  showControls(false);
});
vpSeek.addEventListener('change', function () {
  player.seeking = false;
  showControls(!videoEl.paused);
});
['pointerdown', 'touchstart'].forEach(function (evt) {
  vpSeek.addEventListener(evt, function () { player.seeking = true; showControls(false); }, { passive: true });
});
['pointerup', 'pointercancel', 'touchend', 'touchcancel'].forEach(function (evt) {
  vpSeek.addEventListener(evt, function () {
    if (!player.seeking) return;
    player.seeking = false;
    showControls(!videoEl.paused);
  }, { passive: true });
});
videoEl.addEventListener('loadedmetadata', function () {
  updateTimeUI();
  if (state.overlayOpen && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
    applyVpPlayerAspect(videoEl.videoWidth, videoEl.videoHeight, 0);
  }
});
videoEl.addEventListener('durationchange', updateTimeUI);
videoEl.addEventListener('timeupdate', updateTimeUI);
videoEl.addEventListener('play', updatePlayUI);
videoEl.addEventListener('loadeddata', function () {
  updateTimeUI();
});
videoEl.addEventListener('playing', function () {
  player.pendingBgResume = false;
  videoEl.classList.add('vp-video-ready');
  hidePlayerMask();
  hideVideoCover();
  updateTimeUI();
  armBackgroundService();
});
videoEl.addEventListener('pause', function () {
  if (player.backgroundPlay || player.pendingBgResume) return;
  disarmBackgroundService();
});
videoEl.addEventListener('pause', updatePlayUI);
videoEl.addEventListener('ended', updatePlayUI);
videoEl.addEventListener('volumechange', updateMuteUI);
videoEl.addEventListener('canplay', function () { hidePlayerMask(); updatePlayUI(); });
videoEl.addEventListener('seeked', function () { if (typeof updateSubtitleAt === 'function') updateSubtitleAt(); });
videoEl.addEventListener('waiting', function () { if (videoEl.currentSrc) setPlayerMask('缓冲中…', true); });
videoEl.addEventListener('error', function () { player.status = 'error'; renderPlayerChrome(); if (state.overlayOpen) setPlayerMask('视频加载失败', false); });

function setPlayerMask(text, withSpinner) {
  playerMask.innerHTML = '';
  if (withSpinner) playerMask.appendChild(makeSpinner());
  if (text) {
    var span = document.createElement('span');
    span.textContent = text;
    playerMask.appendChild(span);
  }
  playerMask.classList.add('show');
}
function hidePlayerMask() { playerMask.classList.remove('show'); }

var currentPlayProxyUrl = '';
function stopVideo() {
  try { stopPlayerDubAudio(true); } catch (e) {}
  try {
    videoEl.pause();
    if (videoEl.hasAttribute('src')) {
      videoEl.removeAttribute('src');
      videoEl.removeAttribute('poster');
      videoEl.load();
    }
  } catch (e) {}
  if (currentPlayProxyUrl) {
    releaseMediaProxyUrl(currentPlayProxyUrl);
    currentPlayProxyUrl = '';
  }
  hideVideoCover();
  if (typeof setFloatCommentsOpen === 'function') setFloatCommentsOpen(false);
  hidePlayerMask();
  playerEndSession('stop');
  resetPlayerUI();
}

/* ---------- 视频字幕（B 站已有字幕 / AI 字幕 / AI 翻译轨，不做外部 AI 翻译） ---------- */
var vpSubtitle = document.getElementById('vpSubtitle');
var vpSubText = vpSubtitle.querySelector('.vp-sub-text');

function subtitleTrackLangKey(track) {
  if (!track) return '';
  var lan = String(track.lan || '').toLowerCase();
  var label = String(track.label || '');
  var doc = String(track.lan_doc || '');
  if (/^en/i.test(lan) || /english|英语/i.test(label) || /english|英语/i.test(doc)) return 'en';
  if (/^zh/i.test(lan) || /中文|汉语|chinese/i.test(label) || /中文|汉语|chinese/i.test(doc)) return 'zh';
  if (/^ja/i.test(lan) || /日本語|日语|japanese/i.test(label)) return 'ja';
  return lan ? lan.replace(/^ai-/i, '').split(/[-_]/)[0] : '';
}
function pickSubtitleTrackForPref(tracks, pref) {
  if (!tracks || !tracks.length || !pref || pref === 'off') return null;
  var cands = tracks.filter(function (t) { return subtitleTrackLangKey(t) === pref; });
  if (!cands.length) return null;
  for (var i = 0; i < cands.length; i++) {
    if (!cands[i].isAI && !cands[i].isTrans) return cands[i];
  }
  for (var j = 0; j < cands.length; j++) {
    if (!cands[j].isTrans) return cands[j];
  }
  return cands[0];
}
function ensureSubtitleState() {
  if (!player.subtitle) {
    player.subtitle = { tracks: [], currentId: null, cues: {}, trackReqSeq: 0, raf: 0, lastText: '', fetchAbort: null };
  }
  return player.subtitle;
}
function applySubtitleStyle() {
  var size = Number(settings.subtitleSize) || 18;
  var bg = Number(settings.subtitleBg);
  if (!isFinite(bg)) bg = 0.45;
  var y = Number(settings.subtitleY);
  if (!isFinite(y)) y = 96;
  vpSubtitle.style.setProperty('--sub-size', size + 'px');
  vpSubtitle.style.setProperty('--sub-bg', String(bg));
  vpSubtitle.style.setProperty('--sub-y', y + 'px');
}
function hideSubtitleText() {
  vpSubtitle.hidden = true;
  vpSubText.textContent = '';
}
function stopSubtitleLoop() {
  var st = player.subtitle;
  if (st && st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
}
function cleanupSubtitle() {
  var st = player.subtitle;
  if (st) {
    stopSubtitleLoop();
    st.trackReqSeq = (st.trackReqSeq || 0) + 1;
    if (st.fetchAbort) { try { st.fetchAbort.abort(); } catch (e) {} st.fetchAbort = null; }
  }
  player.subtitle = null;
  hideSubtitleText();
}
function findSubtitleCue(cues, t) {
  if (!cues || !cues.length) return '';
  var lo = 0, hi = cues.length - 1, idx = -1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (cues[mid].from <= t) { idx = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  if (idx < 0) return '';
  var texts = [];
  for (var i = idx; i >= 0 && i >= idx - 4; i--) {
    if (cues[i].to > t) texts.unshift(cues[i].content);
  }
  return texts.join('\n');
}
function updateSubtitleAt() {
  var st = player.subtitle;
  if (!st || !st.currentId) {
    if (!vpSubtitle.hidden) hideSubtitleText();
    return;
  }
  var cues = st.cues[st.currentId];
  if (!cues) return;
  var text = findSubtitleCue(cues, videoEl.currentTime || 0);
  if (st.lastText === text) return;
  st.lastText = text;
  if (!text) {
    vpSubtitle.hidden = true;
    vpSubText.textContent = '';
  } else {
    vpSubText.textContent = text;
    vpSubtitle.hidden = false;
  }
}
function startSubtitleLoop() {
  var st = player.subtitle;
  if (!st) return;
  stopSubtitleLoop();
  function tick() {
    if (!player.subtitle || player.subtitle !== st) return;
    if (videoEl.paused || videoEl.ended) { st.raf = 0; return; }
    st.raf = requestAnimationFrame(tick);
    updateSubtitleAt();
  }
  if (!videoEl.paused) st.raf = requestAnimationFrame(tick);
}
function renderSubMenu() {
  if (vpMoreMask && !vpMoreMask.hidden) renderVpMoreSheet();
}
async function loadSubtitleCuesForTrack(track, st, psession, token) {
  var controller = new AbortController();
  if (st.fetchAbort) { try { st.fetchAbort.abort(); } catch (e) {} }
  st.fetchAbort = controller;
  var timer = setTimeout(function () { try { controller.abort(); } catch (e) {} }, 12000);
  try {
    var res = await fetch(track.url, { credentials: 'omit', signal: controller.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var json = await res.json();
    var body = Array.isArray(json && json.body) ? json.body : [];
    var cues = [];
    body.forEach(function (c) {
      var from = Number(c && c.from);
      var to = Number(c && c.to);
      var content = String(c && c.content != null ? c.content : '').trim();
      if (!isFinite(from) || !isFinite(to) || to <= from || !content) return;
      cues.push({ from: from, to: to, content: content });
    });
    cues.sort(function (a, b) { return a.from - b.from; });
    return cues;
  } finally {
    clearTimeout(timer);
    if (st.fetchAbort === controller) st.fetchAbort = null;
  }
}
function setSubtitleTrack(id) {
  var st = ensureSubtitleState();
  var track = null;
  if (id) {
    for (var i = 0; i < st.tracks.length; i++) { if (st.tracks[i].id === id) { track = st.tracks[i]; break; } }
  }
  st.trackReqSeq += 1;
  var reqSeq = st.trackReqSeq;
  if (st.fetchAbort) { try { st.fetchAbort.abort(); } catch (e) {} st.fetchAbort = null; }
  if (!track) {
    st.currentId = null;
    stopSubtitleLoop();
    hideSubtitleText();
    renderSubMenu();
    return;
  }
  st.currentId = track.id;
  renderSubMenu();
  var psession = player.session;
  var token = state.loadToken;
  if (st.cues[track.id]) {
    st.lastText = '';
    updateSubtitleAt();
    startSubtitleLoop();
    return;
  }
  loadSubtitleCuesForTrack(track, st, psession, token).then(function (cues) {
    if (!playerIsCurrent(psession) || state.loadToken !== token || !player.subtitle || player.subtitle !== st || st.trackReqSeq !== reqSeq || st.currentId !== track.id) return;
    st.cues[track.id] = cues;
    st.lastText = '';
    updateSubtitleAt();
    startSubtitleLoop();
  }).catch(function (err) {
    if (!playerIsCurrent(psession) || state.loadToken !== token || !player.subtitle || player.subtitle !== st || st.trackReqSeq !== reqSeq) return;
    if (err && err.name === 'AbortError') return;
    st.currentId = null;
    hideSubtitleText();
    renderSubMenu();
    showToast('字幕加载失败');
  });
}
async function fetchSubtitles(view, token) {
  if (!view || !view.aid || !view.cid) return;
  var psession = player.session;
  var data = null;
  try {
    data = await apiGet('https://api.bilibili.com/x/player/wbi/v2', { aid: view.aid, cid: view.cid, bvid: view.bvid || player.bvid }, { wbi: true, timeoutMs: 12000 });
  } catch (e1) {
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    try {
      data = await apiGet('https://api.bilibili.com/x/player/v2', { aid: view.aid, cid: view.cid, bvid: view.bvid || player.bvid }, { timeoutMs: 12000 });
    } catch (e2) { return; }
  }
  if (token !== state.loadToken || !playerIsCurrent(psession)) return;
  var subs = data && data.subtitle && Array.isArray(data.subtitle.subtitles) ? data.subtitle.subtitles : [];
  var tracks = [];
  subs.forEach(function (tr, idx) {
    if (!tr) return;
    var url = tr.subtitle_url || tr.subtitle_url_v2 || '';
    if (!url) return;
    var lan = String(tr.lan || '');
    var doc = String(tr.lan_doc || '');
    var isAI = /^ai-/i.test(lan) || Number(tr.ai_type) > 0 || /自动生成|AI字幕|ai-i18n|ai-zh/i.test(doc) || /(^|[\s(（])AI([)）\s]|$)/.test(doc);
    var isTrans = /翻译|translat/i.test(doc);
    var label = doc || lan || ('字幕 ' + (idx + 1));
    if (isAI && !isTrans && !/AI/i.test(label)) label += '（AI字幕）';
    if (isTrans && !/翻译|translat/i.test(label)) label += '（AI翻译）';
    if (!doc && !isAI && !isTrans) {
      if (/^zh/i.test(lan)) label = '中文（原始）';
      else if (/^en/i.test(lan)) label = 'English（原始）';
      else label = (lan || '字幕') + '（原始）';
    }
    tracks.push({ id: 'trk' + idx, lan: lan, lan_doc: doc, url: httpsUrl(url), label: label, isAI: isAI, isTrans: isTrans });
  });
  var st = ensureSubtitleState();
  st.tracks = tracks;
  st.currentId = null;
  st.cues = {};
  st.lastText = '';
  st.trackReqSeq += 1;
  if (!tracks.length) {
    hideSubtitleText();
    renderSubMenu();
    return;
  }
  applySubtitleStyle();
  var pref = settings.subtitlePref || '';
  var match = pickSubtitleTrackForPref(tracks, pref);
  if (match) {
    setSubtitleTrack(match.id);
    renderSubMenu();
    return;
  }
  renderSubMenu();
  updateSubtitleAt();
}
videoEl.addEventListener('play', function () {
  updateSubtitleAt();
  startSubtitleLoop();
});
videoEl.addEventListener('playing', function () {
  updateSubtitleAt();
  startSubtitleLoop();
});
videoEl.addEventListener('pause', function () {
  stopSubtitleLoop();
  updateSubtitleAt();
});
videoEl.addEventListener('ended', function () {
  stopSubtitleLoop();
  updateSubtitleAt();
});

/* 播放器扩展生命周期钩子（字幕 / 手势 / HUD / 亮度 / 氛围光统一在这里清理） */
function cleanupPlayerExtras(reason) {
  cleanupSubtitle();
  if (typeof cleanupGestures === 'function') cleanupGestures(reason);
  if (typeof resetPausedMiniBar === 'function') resetPausedMiniBar();
  if (typeof ambientCleanup === 'function') ambientCleanup();
}
function pausePlayerExtras(reason) {
  stopSubtitleLoop();
  if (typeof ambientStopLoop === 'function') ambientStopLoop();
  if (typeof pauseGestures === 'function') pauseGestures(reason);
}
function resumePlayerExtras(reason) {
  if (player.subtitle && player.subtitle.currentId) {
    updateSubtitleAt();
    if (!videoEl.paused) startSubtitleLoop();
  }
  if (typeof ambientSync === 'function') ambientSync();
  if (typeof resumeGestures === 'function') resumeGestures(reason);
}
function onPlayerFullscreenChange(enable) {
  applySubtitleStyle();
  if (typeof handleFullscreenForExtras === 'function') handleFullscreenForExtras(enable);
}

/* ---------- 视频画面手势（左半：长按快退/上下滑音量；右半：长按快进/上下滑亮度） ---------- */
var vpPlayerInner = document.getElementById('vpPlayerInner');
var vpHud = document.getElementById('vpHud');
var vpHudText = '';
var gesture = {
  pointerId: null,
  state: 'idle',            // idle | pressing | vertical | longpress | cancel
  side: 0,                  // -1 左半（音量/快退），+1 右半（亮度/快进）
  startX: 0, startY: 0, startTime: 0,
  longTimer: 0, raf: 0, longStartAt: 0, baseTime: 0, maxDur: 0, seekTarget: 0, lastSeekAt: 0,
  verticalStartY: 0, verticalBase: 0,
  suppressClickUntil: 0
};
function showHud(text) {
  if (vpHudText === text && !vpHud.hidden) return;
  vpHudText = text;
  vpHud.textContent = text;
  vpHud.hidden = false;
}
function hideHud() {
  vpHudText = '';
  vpHud.hidden = true;
}
function bridgeGetVolume() {
  if (window.AndroidBridge && window.AndroidBridge.getVolumePercent) {
    try {
      var v = Number(window.AndroidBridge.getVolumePercent());
      if (isFinite(v)) return Math.max(0, Math.min(100, Math.round(v)));
    } catch (e) {}
  }
  return Math.round((videoEl.muted ? 0 : videoEl.volume) * 100);
}
function bridgeSetVolume(pct) {
  pct = Math.max(0, Math.min(100, Math.round(pct)));
  if (window.AndroidBridge && window.AndroidBridge.setVolumePercent) {
    try { window.AndroidBridge.setVolumePercent(pct); return; } catch (e) {}
  }
  try {
    videoEl.volume = pct / 100;
    if (pct > 0) videoEl.muted = false;
    updateMuteUI();
  } catch (e) {}
}
function bridgeGetBrightness() {
  if (window.AndroidBridge && window.AndroidBridge.getWindowBrightnessPercent) {
    try {
      var v = Number(window.AndroidBridge.getWindowBrightnessPercent());
      if (isFinite(v)) return Math.max(0, Math.min(100, Math.round(v)));
    } catch (e) {}
  }
  if (player.brightness && player.brightness.percent != null) return player.brightness.percent;
  return 60;
}
function applyPlayerBrightness(pct) {
  pct = Math.max(0, Math.min(100, Math.round(pct)));
  if (!player.brightness) player.brightness = { percent: pct, overridden: false, fallback: false };
  player.brightness.percent = pct;
  if (window.AndroidBridge && window.AndroidBridge.setWindowBrightnessPercent) {
    try {
      window.AndroidBridge.setWindowBrightnessPercent(pct);
      player.brightness.overridden = true;
      player.brightness.fallback = false;
      return;
    } catch (e) {}
  }
  try { videoEl.style.filter = 'brightness(' + (0.45 + 0.75 * pct / 100).toFixed(2) + ')'; } catch (e) {}
  player.brightness.overridden = true;
  player.brightness.fallback = true;
}
function restorePlayerBrightness() {
  if (!player.brightness || !player.brightness.overridden) return;
  if (player.brightness.fallback) {
    try { videoEl.style.filter = ''; } catch (e) {}
  }
  if (window.AndroidBridge && window.AndroidBridge.restoreWindowBrightness) {
    try { window.AndroidBridge.restoreWindowBrightness(); } catch (e) {}
  }
  player.brightness.overridden = false;
  player.brightness.fallback = false;
}
function cancelActiveGesture() {
  clearTimeout(gesture.longTimer);
  if (gesture.raf) { cancelAnimationFrame(gesture.raf); gesture.raf = 0; }
  try {
    if (gesture.pointerId !== null && vpTapLayer.releasePointerCapture) vpTapLayer.releasePointerCapture(gesture.pointerId);
  } catch (e) {}
  gesture.state = 'idle';
  gesture.pointerId = null;
  player.gesture = null;
  hideHud();
}
function cleanupGestures(reason) {
  cancelActiveGesture();
  restorePlayerBrightness();
  player.brightness = null;
}
function pauseGestures(reason) {
  cancelActiveGesture();
  if (player.brightness && player.brightness.overridden) {
    restorePlayerBrightness();
    player.brightness.tempRestored = true;
  }
}
function resumeGestures(reason) {
  if (player.brightness && player.brightness.tempRestored) {
    player.brightness.tempRestored = false;
    applyPlayerBrightness(player.brightness.percent);
  }
}
function handleFullscreenForExtras(enable) {
  cancelActiveGesture();
  if (typeof resetPausedMiniBar === 'function') resetPausedMiniBar();
}
function seekOffsetForHeld(ms) {
  var s = Math.max(0, ms / 1000);
  if (s <= 1) return 8 * s;
  if (s <= 2) return 8 + 20 * (s - 1);
  return 28 + 45 * (s - 2);
}
function startGestureSeek() {
  gesture.longStartAt = performance.now();
  gesture.baseTime = videoEl.currentTime || 0;
  gesture.maxDur = (isFinite(videoEl.duration) && videoEl.duration > 0) ? videoEl.duration : 0;
  gesture.seekTarget = gesture.baseTime;
  gesture.lastSeekAt = 0;
  function step() {
    if (gesture.state !== 'longpress') return;
    var now = performance.now();
    var held = now - gesture.longStartAt;
    var offset = seekOffsetForHeld(held);
    var target = gesture.baseTime + gesture.side * offset;
    var limit = gesture.maxDur > 0 ? Math.max(0, gesture.maxDur - 0.05) : target;
    target = Math.max(0, Math.min(limit, target));
    gesture.seekTarget = target;
    if (now - gesture.lastSeekAt >= 100) {
      gesture.lastSeekAt = now;
      try { videoEl.currentTime = target; } catch (e) {}
      updateTimeUI();
    }
    showHud((gesture.side < 0 ? '快退 ' : '快进 ') + formatDuration(target) + ' (' + (gesture.side < 0 ? '-' : '+') + Math.round(offset) + 's)');
    gesture.raf = requestAnimationFrame(step);
  }
  gesture.raf = requestAnimationFrame(step);
}
function finishGestureSeek() {
  if (gesture.raf) { cancelAnimationFrame(gesture.raf); gesture.raf = 0; }
  try { videoEl.currentTime = gesture.seekTarget; } catch (e) {}
  updateTimeUI();
  if (typeof updateSubtitleAt === 'function') updateSubtitleAt();
}
var vpActiveTouchCount = 0;
vpTapLayer.addEventListener('touchstart', function (e) {
  vpActiveTouchCount = e.touches ? e.touches.length : 1;
  if (vpActiveTouchCount > 1) {
    cancelActiveGesture();
    gesture.suppressClickUntil = Date.now() + 350;
  }
}, { passive: true, capture: true });
vpTapLayer.addEventListener('touchend', function (e) {
  vpActiveTouchCount = e.touches ? e.touches.length : 0;
}, { passive: true, capture: true });
vpTapLayer.addEventListener('touchcancel', function (e) {
  vpActiveTouchCount = e.touches ? e.touches.length : 0;
}, { passive: true, capture: true });
vpTapLayer.addEventListener('pointerdown', function (e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (vpActiveTouchCount > 1) return;
  if (!videoEl.currentSrc || gesture.state !== 'idle') return;
  var rect = vpPlayerInner.getBoundingClientRect();
  var ctrlTop = rect.top + (vpCtrl.offsetTop || 0);
  if (e.clientY >= ctrlTop) return;
  if (e.clientX < 24 || e.clientX > window.innerWidth - 24) return;
  gesture.pointerId = e.pointerId;
  gesture.state = 'pressing';
  gesture.side = e.clientX < rect.left + rect.width / 2 ? -1 : 1;
  gesture.startX = e.clientX;
  gesture.startY = e.clientY;
  gesture.startTime = performance.now();
  gesture.seekTarget = videoEl.currentTime || 0;
  player.gesture = gesture;
  try { vpTapLayer.setPointerCapture(e.pointerId); } catch (err) {}
  clearTimeout(gesture.longTimer);
  var pid = e.pointerId;
  gesture.longTimer = setTimeout(function () {
    if (gesture.state !== 'pressing' || gesture.pointerId !== pid) return;
    gesture.state = 'longpress';
    startGestureSeek();
  }, 400);
});
vpTapLayer.addEventListener('pointermove', function (e) {
  if (vpActiveTouchCount > 1) {
    if (gesture.state !== 'idle') cancelActiveGesture();
    return;
  }
  if (gesture.state === 'idle' || e.pointerId !== gesture.pointerId) return;
  if (gesture.state === 'pressing') {
    var dx = e.clientX - gesture.startX;
    var dy = e.clientY - gesture.startY;
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    clearTimeout(gesture.longTimer);
    if (Math.abs(dy) > Math.abs(dx)) {
      gesture.state = 'vertical';
      gesture.verticalStartY = e.clientY;
      if (gesture.side < 0) {
        gesture.verticalBase = bridgeGetVolume();
        showHud('音量 ' + gesture.verticalBase + '%');
      } else {
        gesture.verticalBase = bridgeGetBrightness();
        showHud('亮度 ' + gesture.verticalBase + '%');
      }
    } else {
      gesture.state = 'cancel';
      hideHud();
    }
    return;
  }
  if (gesture.state === 'vertical') {
    var delta = Math.round((gesture.verticalStartY - e.clientY) / 4);
    var pct = Math.max(0, Math.min(100, gesture.verticalBase + delta));
    if (gesture.side < 0) {
      bridgeSetVolume(pct);
      showHud('音量 ' + pct + '%');
    } else {
      applyPlayerBrightness(pct);
      showHud('亮度 ' + pct + '%');
    }
  }
});
function endVideoGesture(e) {
  if (gesture.state === 'idle') return;
  if (e && e.pointerId !== undefined && gesture.pointerId !== null && e.pointerId !== gesture.pointerId) return;
  clearTimeout(gesture.longTimer);
  var st = gesture.state;
  if (st === 'longpress') {
    finishGestureSeek();
    gesture.suppressClickUntil = Date.now() + 350;
  } else if (st === 'vertical' || st === 'cancel') {
    gesture.suppressClickUntil = Date.now() + 350;
  }
  if (gesture.raf) { cancelAnimationFrame(gesture.raf); gesture.raf = 0; }
  try {
    if (e && gesture.pointerId !== null && vpTapLayer.hasPointerCapture && vpTapLayer.hasPointerCapture(gesture.pointerId)) {
      vpTapLayer.releasePointerCapture(gesture.pointerId);
    }
  } catch (err) {}
  gesture.state = 'idle';
  gesture.pointerId = null;
  player.gesture = null;
  hideHud();
}
vpTapLayer.addEventListener('pointerup', endVideoGesture);
vpTapLayer.addEventListener('pointercancel', endVideoGesture);
vpTapLayer.addEventListener('lostpointercapture', function (e) {
  if (gesture.state !== 'idle' && gesture.pointerId === e.pointerId) endVideoGesture(e);
});

/* ---------- 暂停时下滑评论区：播放器平滑收成「返回视频」小栏 ---------- */
var vpMiniBar = document.getElementById('vpMiniBar');
var vpContent = document.getElementById('vpContent');
var miniContentTimer = 0;
var miniScrollRaf = 0;
var MINI_COLLAPSE_AT = 56;
var MINI_EXPAND_AT = 16;
var pausedScrollBase = 0;
function clearMiniContentFx() {
  clearTimeout(miniContentTimer);
  miniContentTimer = 0;
  if (vpContent) {
    vpContent.style.transition = '';
    vpContent.style.transform = '';
    vpContent.style.willChange = '';
  }
}
function setMiniBar(on) {
  on = !!on;
  if (vpPlayerWrap.classList.contains('vp-mini') === on) return;
  if (overlay) overlay.classList.toggle('vp-mini-mode', on);
  var delta = Math.max(0, Math.round(vpPlayerWrap.offsetHeight || (window.innerWidth * 9 / 16)) - 44);
  if (vpContent && delta > 0) {
    // FLIP：布局高度只切换一次，视觉位移用 transform 合成层补间，避免每帧重排整页评论
    clearTimeout(miniContentTimer);
    vpContent.style.transition = 'none';
    vpContent.style.transform = '';
    void vpContent.offsetHeight;
    vpContent.style.willChange = 'transform';
    vpContent.style.transform = 'translate3d(0,' + (on ? delta : -delta) + 'px,0)';
    vpPlayerWrap.classList.toggle('vp-mini', on);
    void vpContent.offsetHeight;
    vpContent.style.transition = 'transform 0.24s cubic-bezier(0.22, 0.61, 0.36, 1)';
    vpContent.style.transform = 'translate3d(0,0,0)';
    miniContentTimer = setTimeout(clearMiniContentFx, 270);
  } else {
    vpPlayerWrap.classList.toggle('vp-mini', on);
  }
}
function resetPausedMiniBar() {
  if (miniScrollRaf) { cancelAnimationFrame(miniScrollRaf); miniScrollRaf = 0; }
  setMiniBar(false);
}
function updatePausedMiniBar() {
  if (!state.overlayOpen || player.fullscreen) { setMiniBar(false); return; }
  if (!videoEl.paused) { setMiniBar(false); return; }
  var scrollTop = overlayScroll.scrollTop;
  if (vpPlayerWrap.classList.contains('vp-mini')) {
    if (scrollTop <= pausedScrollBase + MINI_EXPAND_AT) setMiniBar(false);
  } else if (scrollTop >= pausedScrollBase + MINI_COLLAPSE_AT) {
    setMiniBar(true);
  }
}
overlayScroll.addEventListener('scroll', function () {
  if (!state.overlayOpen || player.fullscreen || !videoEl.paused) return;
  if (miniScrollRaf) return;
  miniScrollRaf = requestAnimationFrame(function () {
    miniScrollRaf = 0;
    updatePausedMiniBar();
  });
}, { passive: true });
vpMiniBar.addEventListener('click', function (e) {
  e.stopPropagation();
  resetPausedMiniBar();
  overlayScroll.scrollTop = 0;
  if (videoEl.currentSrc && videoEl.paused) {
    var p = videoEl.play();
    if (p && p.catch) p.catch(function () {});
    flashCenter('play');
  }
  showControls(true);
});
videoEl.addEventListener('play', resetPausedMiniBar);
videoEl.addEventListener('pause', function () {
  // 记录暂停时的滚动位置：暂停本身不自动收起，只有暂停后继续下滑才收起
  pausedScrollBase = overlayScroll.scrollTop;
});

function animateOverlayIn(rect) {
  if (overlayAnim) { try { overlayAnim.cancel(); } catch (e) {} overlayAnim = null; }
  overlay.style.transformOrigin = '0 0';
  var vw = window.innerWidth, vh = window.innerHeight;
  if (!rect || !rect.width || !rect.height) {
    overlayAnim = overlay.animate(
      [{ opacity: 0, transform: 'translateY(24px) scale(0.96)' }, { opacity: 1, transform: 'none' }],
      { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
    );
    return;
  }
  var sx = rect.width / vw, sy = rect.height / vh;
  overlayAnim = overlay.animate(
    [
      { transform: 'translate(' + rect.left + 'px, ' + rect.top + 'px) scale(' + sx + ', ' + sy + ')', opacity: 0.55 },
      { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1 }
    ],
    { duration: 380, easing: 'cubic-bezier(0.22, 0.85, 0.24, 1)' }
  );
  overlayAnim.onfinish = function () { overlayAnim = null; };
}

var currentVpTab = 'comments';
function setTab(tab) {
  /* 合集标签按视频动态显隐；隐藏时回退到评论区 */
  var hasCollection = !!(tabCollectionBtn && !tabCollectionBtn.hidden);
  if (tab === 'collection' && !hasCollection) tab = 'comments';
  var visible = ['related', 'comments'];
  if (hasCollection) visible.push('collection');
  if (visible.indexOf(tab) < 0) tab = 'comments';
  currentVpTab = tab;
  tabRelatedBtn.classList.toggle('active', tab === 'related');
  tabCommentsBtn.classList.toggle('active', tab === 'comments');
  if (tabCollectionBtn) tabCollectionBtn.classList.toggle('active', tab === 'collection');
  panelRelated.hidden = tab !== 'related';
  panelComments.hidden = tab !== 'comments';
  if (panelCollection) panelCollection.hidden = tab !== 'collection';
  var n = visible.length;
  var idx = visible.indexOf(tab);
  tabIndicator.style.width = (100 / n) + '%';
  tabIndicator.style.transform = 'translateX(' + (idx * 100) + '%)';
  if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
}

function resetVideoPage() {
  if (typeof historyReportFlush === 'function') historyReportFlush();
  if (typeof clearMiniContentFx === 'function') clearMiniContentFx();
  resetVpPlayerAspect();
  if (videoEl) videoEl.classList.remove('vp-video-ready');
  vpPlayerWrap.classList.remove('vp-mini');
  if (overlay) overlay.classList.remove('vp-mini-mode');
  hideVpMoreSheetNow();
  hideDmSheetNow();
  vpTitle.textContent = '加载中…';
  vpMeta.innerHTML = '';
  vpTags.innerHTML = '';
  vpTags.style.display = 'none';
  vpTags.hidden = true;
  commentCount.textContent = '';
  if (typeof resetCollectionPanel === 'function') resetCollectionPanel();
  setTab('comments');
  commentList.innerHTML = '';
  var tip = document.createElement('div');
  tip.className = 'empty-tip';
  tip.appendChild(makeSpinner());
  var span = document.createElement('span');
  span.textContent = '评论加载中…';
  tip.appendChild(span);
  commentList.appendChild(tip);
  relatedList.innerHTML = '';
  state.rootMap = {};
  state.subCache = {};
  state.commentPage = 1;
  state.commentCursor = null;
  state.commentReplies = [];
  state.commentSeen = {};
  state.commentGen = (state.commentGen || 0) + 1;
  state.commentPageLoading = false;
  state.commentPrunedBefore = 0;
  state.commentPrunedHeight = 0;
  state.commentWrapHeights = {};
  state.detailPageLoading = false;
  if (typeof commentQueueReset === 'function') commentQueueReset();
  if (typeof setFloatCommentsOpen === 'function') setFloatCommentsOpen(false);
  closeCommentDetail(true);
  resetCommentObservers();
  stopDmLoop();
  clearDmLayer();
  dmInput.value = '';
  stopVideo();
  setPlayerMask('', true);
}

function findCoverForBvid(bvid) {
  if (!bvid) return '';
  var list = [
    '.card[data-bvid="' + bvid + '"] .thumb-wrap img',
    '.p-item[data-bvid="' + bvid + '"] .p-thumb img',
    '.search-item[data-bvid="' + bvid + '"] .search-thumb img',
    '.rel-item[data-bvid="' + bvid + '"] .rel-thumb img'
  ];
  for (var i = 0; i < list.length; i++) {
    var img = document.querySelector(list[i]);
    if (img && (img.currentSrc || img.src)) return img.currentSrc || img.src;
  }
  return '';
}
async function openVideoOverlay(bvid, rect, coverUrl) {
  if (state.overlayOpen) return;
  state.overlayOpen = true;
  state.currentBvid = bvid;
  document.body.classList.add('no-scroll');
  overlay.hidden = false;
  overlayScroll.scrollTop = 0;
  if (typeof collectionState !== 'undefined') collectionState.pendingTab = '';
  resetVideoPage();
  updateVpOverlayMetrics();
  setVideoCover(coverUrl || findCoverForBvid(bvid));
  animateOverlayIn(rect);
  updateBottomNav();
  syncOrientationFullscreen();
  await loadVideoPage(bvid);
}

function closeVideoOverlay() {
  if (!state.overlayOpen) return false;
  if (player.fullscreen) setFullscreen(false);
  if (typeof pluginUpdateNoVideo === 'function') pluginUpdateNoVideo();
  if (typeof historyReportFlush === 'function') historyReportFlush();
  hideVpMoreSheetNow();
  hideDmSheetNow();
  state.overlayOpen = false;
  if (document.body) document.body.classList.remove('vp-playing');
  state.loadToken++;
  if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
  stopDmLoop();
  stopVideo();
  if (typeof releaseVideoPrefetchForBvid === 'function' && state.currentBvid) {
    releaseVideoPrefetchForBvid(state.currentBvid);
  }
  updateBottomNav();
  if (overlayAnim) { try { overlayAnim.cancel(); } catch (e) {} overlayAnim = null; }

  var thumb = feedEl.querySelector('.card[data-bvid="' + state.currentBvid + '"] .thumb-wrap');
  var rect = thumb ? thumb.getBoundingClientRect() : null;
  var done = function () {
    if (state.overlayOpen) return;
    overlay.hidden = true;
    overlay.style.transform = '';
    document.body.classList.remove('no-scroll');
    if (userProfilePage) userProfilePage.classList.remove('under-video');
    if (typeof reopenSearchAfterVideo === 'function') reopenSearchAfterVideo();
    if (typeof applyPageBackground === 'function') applyPageBackground();
  };
  if (rect && rect.width > 0 && rect.bottom > 10 && rect.top < window.innerHeight - 10) {
    var vw = window.innerWidth, vh = window.innerHeight;
    var sx = Math.max(0.05, rect.width / vw), sy = Math.max(0.05, rect.height / vh);
    var a = overlay.animate(
      [
        { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1 },
        { transform: 'translate(' + rect.left + 'px, ' + rect.top + 'px) scale(' + sx + ', ' + sy + ')', opacity: 0.35 }
      ],
      { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
    );
    a.onfinish = done;
    a.oncancel = done;
  } else {
    var b = overlay.animate(
      [{ opacity: 1, transform: 'translateY(0) scale(1)' }, { opacity: 0, transform: 'translateY(24px) scale(0.97)' }],
      { duration: 220, easing: 'ease' }
    );
    b.onfinish = done;
    b.oncancel = done;
  }
  return true;
}

/* ---------- 观看历史上报：播放时同步到 B 站历史记录 ---------- */
var historyReporter = { timer: 0, lastPos: -1, lastAt: 0, inflight: false, session: 0 };
function historyReportInfo() {
  var v = state.videoData;
  if (!v || !v.aid || !v.cid) return null;
  var csrf = getCookie('bili_jct');
  if (!csrf) return null;
  return { aid: v.aid, cid: v.cid, csrf: csrf };
}
function historyReportSend(force) {
  var info = historyReportInfo();
  if (!info) return;
  var cur = Number(videoEl.currentTime) || 0;
  var dur = Number(state.videoData.duration) || 0;
  if (dur > 0 && cur > dur) cur = dur;
  var pos = Math.floor(cur);
  if (pos < 1) return;
  var now = Date.now();
  if (!force && historyReporter.inflight) return;
  if (!force && pos === historyReporter.lastPos) return;
  if (!force && now - historyReporter.lastAt < 8000) return;
  historyReporter.lastPos = pos;
  historyReporter.lastAt = now;
  historyReporter.inflight = true;
  var token = historyReporter.session;
  postForm('https://api.bilibili.com/x/v2/history/report', {
    aid: info.aid, cid: info.cid, progress: pos, platform: 'android', csrf: info.csrf
  }).then(function () {
    if (token === historyReporter.session) historyReporter.inflight = false;
    try { if (profileState && profileState.history) profileState.history.loaded = false; } catch (e) {}
  }, function () {
    if (token === historyReporter.session) historyReporter.inflight = false;
  });
}
function historyReportSchedule(delay) {
  clearTimeout(historyReporter.timer);
  if (!state.overlayOpen) return;
  historyReporter.timer = setTimeout(function () {
    historyReporter.timer = 0;
    if (!state.overlayOpen) return;
    if (!videoEl.paused && !videoEl.ended) {
      historyReportSend(false);
      historyReportSchedule(15000);
    }
  }, delay == null ? 4000 : delay);
}
function historyReportReset() {
  historyReporter.session += 1;
  clearTimeout(historyReporter.timer);
  historyReporter.timer = 0;
  historyReporter.lastPos = -1;
  historyReporter.lastAt = 0;
  historyReporter.inflight = false;
}
function historyReportFlush() {
  historyReportSend(true);
  historyReportReset();
}
videoEl.addEventListener('play', function () {
  historyReportSchedule(historyReporter.lastPos >= 0 ? 15000 : 4000);
});
videoEl.addEventListener('pause', function () {
  clearTimeout(historyReporter.timer);
  historyReporter.timer = 0;
  if (!videoEl.ended) historyReportSend(true);
});
videoEl.addEventListener('ended', function () {
  clearTimeout(historyReporter.timer);
  historyReporter.timer = 0;
  historyReportSend(true);
});
videoEl.addEventListener('seeked', function () {
  if (state.overlayOpen && historyReportInfo()) historyReportSend(true);
});

async function loadVideoPage(bvid, targetCid) {
  var token = ++state.loadToken;
  if (typeof prioritizeVideoPrefetch === 'function') prioritizeVideoPrefetch(bvid);
  var psession = playerBeginSession(bvid);
  applyPlayerOptions();
  try {
    var view = await fetchViewWithPrefetch(bvid);
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    /* 指定分P：把 view.cid/duration 切到目标分P（克隆以免污染预取缓存） */
    if (targetCid) {
      var tpages = (view && view.pages) || [];
      for (var tpi = 0; tpi < tpages.length; tpi++) {
        if (String(tpages[tpi].cid) === String(targetCid)) {
          if (String(tpages[tpi].cid) !== String(view.cid)) {
            view = Object.assign({}, view, { cid: tpages[tpi].cid, duration: tpages[tpi].duration || view.duration });
            /* 预取的 playurl 属于原分P，释放后按新 cid 重新取流 */
            if (typeof releaseVideoPrefetchForBvid === 'function') releaseVideoPrefetchForBvid(bvid);
          }
          break;
        }
      }
    }
    state.videoData = view;
    player.aid = view.aid;
    player.cid = view.cid;
    player.bvid = view.bvid || bvid;
    var dim = view && view.dimension;
    if (dim && dim.width && dim.height) applyVpPlayerAspect(dim.width, dim.height, dim.rotate || 0);
    else resetVpPlayerAspect();
    state.commentPage = 1;
    state.commentReplies = [];
    state.commentSeen = {};
    state.commentGen = (state.commentGen || 0) + 1;
    state.commentPageLoading = false;
    state.commentPrunedBefore = 0;
    state.commentPrunedHeight = 0;
    state.commentWrapHeights = {};
    state.rootMap = {};
    state.subCache = {};
    if (typeof pluginUpdateVideo === 'function') pluginUpdateVideo(view);

    vpTitle.textContent = view.title || '';
    var ownerMid = (view.owner && view.owner.mid) || '';
    vpMeta.innerHTML =
      '<button type="button" class="up vp-up-link" data-up-mid="' + esc(ownerMid) + '" aria-label="查看UP主主页">UP · ' + esc((view.owner && view.owner.name) || '') + '<span class="vp-up-link-arrow">›</span></button>' +
      '<span>▶ ' + esc(formatCount(view.stat && view.stat.view)) + '</span>' +
      '<span>弹 ' + esc(formatCount(view.stat && view.stat.danmaku)) + '</span>' +
      '<span>' + esc(formatDate(view.pubdate)) + '</span>';
    var poster = httpsUrl(view.pic || '');
    if (poster) {
      if (vpCoverImg && (vpCoverImg.hidden || !vpCoverImg.getAttribute('src'))) setVideoCover(poster);
    }
    initVideoActions(view);
    if (typeof renderCollectionPanel === 'function') renderCollectionPanel(view);

    fetchTags(bvid, token);
    fetchComments(view.aid, token);
    fetchRelated(bvid, token);
    loadPlayurl(view, token);
    loadDanmaku(view.cid, token);
    if (typeof fetchSubtitles === 'function') fetchSubtitles(view, token);
  } catch (e) {
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    player.status = 'error';
    renderPlayerChrome();
    vpTitle.textContent = '加载失败';
    vpMeta.innerHTML = '<span>' + esc(e.message || '网络错误') + '</span>';
    setPlayerMask('视频信息获取失败：' + (e.message || ''), false);
  }
}

async function loadPlayurl(view, token) {
  var psession = player.session;
  try {
    var data = await fetchPlayurlWithPrefetch(view);
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    /* 解析该视频是否支持 B站 AI 原声翻译配音，并按用户偏好切轨 */
    try { applyPlayerDubMeta(data, token); } catch (e) {}
    var durl = data && data.durl && data.durl[0];
    var playUrls = collectMediaPlayUrls(durl);
    if (!playUrls.length) throw new Error('未获取到播放地址');
    setPlayerMask('', true);
    videoEl.classList.remove('vp-video-ready');
    var proxyUrl = mediaProxyMediaUrls(playUrls);
    if (!proxyUrl) proxyUrl = playUrls[0];
    if (currentPlayProxyUrl && currentPlayProxyUrl !== proxyUrl) releaseMediaProxyUrl(currentPlayProxyUrl);
    currentPlayProxyUrl = proxyUrl.indexOf('127.0.0.1:') >= 0 ? proxyUrl : '';
    videoEl.src = proxyUrl;
    videoEl.load();
    var p = videoEl.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    setPlayerMask('播放失败：' + (e.message || ''), false);
  }
}

async function fetchTags(bvid, token) {
  var psession = player.session;
  try {
    var tags = await apiGet('https://api.bilibili.com/x/tag/archive/tags', { bvid: bvid });
    if (token !== state.loadToken || !playerIsCurrent(psession)) return;
    if (!tags || !tags.length) { vpTags.style.display = 'none'; vpTags.hidden = true; return; }
    var names = tags.map(function (t) { return t.tag_name || t.name || ''; }).filter(Boolean);
    if (!names.length) { vpTags.style.display = 'none'; vpTags.hidden = true; return; }
    var oldToggle = vpMeta.querySelector('.vp-tag-toggle');
    if (oldToggle) oldToggle.remove();
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'vp-tag-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<span>标签 · ' + names.length + '</span><span class="tag-arrow">▸</span>';
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = vpTags.hidden;
      vpTags.hidden = !open;
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    vpMeta.appendChild(toggle);
    vpTags.innerHTML = names.map(function (name) {
      return '<button type="button" class="vp-tag" data-tag="' + esc(name) + '">' + esc(name) + '</button>';
    }).join('');
    /* 分类标签默认收起，点「标签 · N」展开 */
    vpTags.hidden = true;
    vpTags.style.display = '';
  } catch (e) {
    if (token === state.loadToken) { vpTags.style.display = 'none'; vpTags.hidden = true; }
  }
}

