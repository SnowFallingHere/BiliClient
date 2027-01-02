/* ============ 评论图片查看器：放大 / 缩放 / 拖动 / 下载原图 ============ */
(function () {
  var viewer = document.getElementById('imageViewer');
  var stage = document.getElementById('imageViewerStage');
  var img = document.getElementById('imageViewerImg');
  var closeBtn = document.getElementById('imageViewerClose');
  var dlBtn = document.getElementById('imageViewerDownload');
  var hint = document.getElementById('imageViewerHint');
  if (!viewer || !stage || !img) return;
  var MAX_SCALE = 5;
  var st = {
    open: false, url: '', scale: 1, tx: 0, ty: 0,
    pinchDist: 0, pinchScale: 1, pinchTx: 0, pinchTy: 0, pinchMidX: 0, pinchMidY: 0,
    dragX: 0, dragY: 0, moved: false, downTime: 0, downX: 0, downY: 0,
    lastTap: 0, hideTimer: 0, closeTimer: 0, dlTimer: 0
  };
  function center() {
    var r = stage.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }
  function applyTransform(animate) {
    img.style.transition = animate ? 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    img.style.transform = 'translate3d(' + st.tx.toFixed(2) + 'px,' + st.ty.toFixed(2) + 'px,0) scale(' + st.scale.toFixed(4) + ')';
  }
  function clampPan() {
    if (st.scale <= 1.001) {
      st.scale = 1; st.tx = 0; st.ty = 0;
      return;
    }
    var c = center();
    var iw = img.clientWidth || c.w;
    var ih = img.clientHeight || c.h;
    var maxX = Math.max(0, (iw * st.scale - c.w) / 2);
    var maxY = Math.max(0, (ih * st.scale - c.h) / 2);
    if (st.tx > maxX) st.tx = maxX; else if (st.tx < -maxX) st.tx = -maxX;
    if (st.ty > maxY) st.ty = maxY; else if (st.ty < -maxY) st.ty = -maxY;
  }
  function zoomAt(newScale, cx, cy, animate) {
    newScale = Math.max(1, Math.min(MAX_SCALE, newScale));
    var c = center();
    var px = (cx == null ? c.x : cx) - c.x;
    var py = (cy == null ? c.y : cy) - c.y;
    st.tx = px * (st.scale - newScale) + st.tx;
    st.ty = py * (st.scale - newScale) + st.ty;
    st.scale = newScale;
    clampPan();
    applyTransform(animate);
  }
  function setupPinch(a, b) {
    st.pinchDist = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    st.pinchScale = st.scale;
    st.pinchTx = st.tx;
    st.pinchTy = st.ty;
    st.pinchMidX = (a.clientX + b.clientX) / 2;
    st.pinchMidY = (a.clientY + b.clientY) / 2;
  }
  function isBtnTarget(target) {
    return !!(target && target.closest && target.closest('.image-viewer-btn'));
  }
  viewer.addEventListener('touchstart', function (e) {
    if (!st.open || isBtnTarget(e.target)) return;
    if (e.cancelable) e.preventDefault();
    var ts = e.touches || [];
    if (ts.length >= 2) {
      setupPinch(ts[0], ts[1]);
      st.moved = true;
    } else if (ts.length === 1) {
      var t = ts[0];
      st.downTime = Date.now();
      st.downX = t.clientX; st.downY = t.clientY;
      st.dragX = t.clientX; st.dragY = t.clientY;
      st.moved = false;
      st.pinchDist = 0;
    }
  }, { passive: false });
  viewer.addEventListener('touchmove', function (e) {
    if (!st.open || isBtnTarget(e.target)) return;
    if (e.cancelable) e.preventDefault();
    var ts = e.touches || [];
    if (ts.length >= 2) {
      if (!st.pinchDist) setupPinch(ts[0], ts[1]);
      var a = ts[0], b = ts[1];
      var dist = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
      var midX = (a.clientX + b.clientX) / 2;
      var midY = (a.clientY + b.clientY) / 2;
      var newScale = Math.max(1, Math.min(MAX_SCALE, st.pinchScale * (dist / st.pinchDist)));
      var c = center();
      var p0x = st.pinchMidX - c.x, p0y = st.pinchMidY - c.y;
      var p1x = midX - c.x, p1y = midY - c.y;
      st.scale = newScale;
      st.tx = p1x - (p0x - st.pinchTx) * (newScale / st.pinchScale);
      st.ty = p1y - (p0y - st.pinchTy) * (newScale / st.pinchScale);
      clampPan();
      applyTransform(false);
      return;
    }
    if (ts.length === 1 && st.scale > 1.001) {
      var t = ts[0];
      var dx = t.clientX - st.dragX, dy = t.clientY - st.dragY;
      if (Math.abs(t.clientX - st.downX) > 6 || Math.abs(t.clientY - st.downY) > 6) st.moved = true;
      st.tx += dx; st.ty += dy;
      st.dragX = t.clientX; st.dragY = t.clientY;
      clampPan();
      applyTransform(false);
    }
  }, { passive: false });
  function onTouchEnd(e) {
    if (!st.open) return;
    var ts = e.touches || [];
    if (ts.length === 0) {
      var now = Date.now();
      var wasTap = (now - st.downTime) < 350 && !st.moved && !st.pinchDist;
      if (wasTap) {
        if (st.lastTap && now - st.lastTap < 450) {
          zoomAt(st.scale > 1.2 ? 1 : 2.5, st.downX, st.downY, true);
          st.lastTap = 0;
        } else {
          st.lastTap = now;
        }
      }
      st.pinchDist = 0;
      st.moved = false;
    } else if (ts.length === 1) {
      // 双指松开一根后，重置单指拖动与点击起点，避免跳动
      st.dragX = ts[0].clientX; st.dragY = ts[0].clientY;
      st.downX = ts[0].clientX; st.downY = ts[0].clientY;
      st.downTime = Date.now();
      st.pinchDist = 0;
      st.moved = true;
    }
  }
  viewer.addEventListener('touchend', onTouchEnd, { passive: true });
  viewer.addEventListener('touchcancel', onTouchEnd, { passive: true });
  viewer.addEventListener('wheel', function (e) {
    if (!st.open) return;
    if (e.cancelable) e.preventDefault();
    var f = e.deltaY < 0 ? 1.18 : (1 / 1.18);
    zoomAt(st.scale * f, e.clientX, e.clientY, false);
  }, { passive: false });
  viewer.addEventListener('dblclick', function (e) {
    if (!st.open || isBtnTarget(e.target)) return;
    e.preventDefault();
    zoomAt(st.scale > 1.2 ? 1 : 2.5, e.clientX, e.clientY, true);
  });
  img.addEventListener('load', function () {
    if (!st.open) return;
    applyTransform(false);
  });

  function filenameFromUrl(url) {
    try {
      var clean = String(url).split('#')[0].split('?')[0];
      var base = clean.substring(clean.lastIndexOf('/') + 1);
      try { base = decodeURIComponent(base); } catch (e) {}
      base = base.replace(/[\\/:*?"<>|\x00-\x1F]/g, '_').trim();
      if (!base) base = 'bili_comment_' + Date.now();
      if (!/\.[a-zA-Z0-9]{2,5}$/.test(base)) base += '.jpg';
      if (base.length > 80) {
        var ext = base.match(/\.[a-zA-Z0-9]{2,5}$/);
        base = base.slice(0, 72) + (ext ? ext[0] : '.jpg');
      }
      return base;
    } catch (e) {
      return 'bili_comment_' + Date.now() + '.jpg';
    }
  }
  function setDownloadBusy(busy) {
    if (!dlBtn) return;
    dlBtn.disabled = !!busy;
    dlBtn.textContent = busy ? '下载中…' : '下载原图';
  }
  function openImageViewer(url, alt) {
    if (!url || !viewer) return;
    clearTimeout(st.closeTimer);
    st.open = true;
    st.url = url;
    st.scale = 1; st.tx = 0; st.ty = 0;
    st.lastTap = 0; st.moved = false; st.pinchDist = 0;
    img.style.transition = 'none';
    img.style.transform = 'translate3d(0,0,0) scale(1)';
    img.alt = alt || '';
    img.src = url;
    setDownloadBusy(false);
    viewer.hidden = false;
    document.body.classList.add('image-viewer-open');
    if (typeof syncNativeStatusBar === 'function') syncNativeStatusBar(true);
    void viewer.offsetWidth;
    viewer.classList.add('show');
    if (hint) {
      hint.classList.remove('hide');
      clearTimeout(st.hideTimer);
      st.hideTimer = setTimeout(function () { hint.classList.add('hide'); }, 2200);
    }
  }
  function closeImageViewer() {
    if (!st.open) return false;
    st.open = false;
    viewer.classList.remove('show');
    viewer.hidden = true;
    document.body.classList.remove('image-viewer-open');
    if (typeof syncNativeStatusBar === 'function') {
      var darkCtx = (typeof flowState !== 'undefined' && flowState && flowState.open)
        || (typeof player !== 'undefined' && player && player.fullscreen)
        || (typeof state !== 'undefined' && state.detailOpen && typeof flowState !== 'undefined' && flowState && flowState.open);
      syncNativeStatusBar(!!darkCtx);
    }
    clearTimeout(st.hideTimer);
    clearTimeout(st.dlTimer);
    clearTimeout(st.closeTimer);
    setDownloadBusy(false);
    img.removeAttribute('src');
    return true;
  }
  window.openImageViewer = openImageViewer;
  window.closeImageViewer = closeImageViewer;
  if (closeBtn) closeBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    closeImageViewer();
  });
  if (dlBtn) dlBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (!st.url || dlBtn.disabled) return;
    var url = st.url;
    var name = filenameFromUrl(url);
    if (window.AndroidBridge && typeof window.AndroidBridge.downloadImage === 'function') {
      setDownloadBusy(true);
      clearTimeout(st.dlTimer);
      st.dlTimer = setTimeout(function () { if (st.open) setDownloadBusy(false); }, 25000);
      try {
        window.AndroidBridge.downloadImage(url, name);
        showToast('开始下载原图…');
      } catch (err) {
        setDownloadBusy(false);
        showToast('下载失败：' + ((err && err.message) || err));
      }
    } else {
      showToast('当前环境不支持直接下载');
    }
  });
  window.__onImageDownloadResult = function (ok, msg) {
    clearTimeout(st.dlTimer);
    setDownloadBusy(false);
    showToast(msg || (ok ? '原图已保存' : '下载失败'));
  };
  // 捕获阶段打开查看器，避免触发评论详情跳转
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var pic = t.closest('.comment-pictures img');
    if (!pic) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var url = pic.getAttribute('data-original') || pic.currentSrc || pic.src || '';
    openImageViewer(url, pic.getAttribute('alt') || '');
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!st.open) return;
    if (e.key === 'Escape') closeImageViewer();
  });
})();
