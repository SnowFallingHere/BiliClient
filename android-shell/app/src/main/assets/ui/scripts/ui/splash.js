/* ============ 开屏图片 / 储存空间 / 多语言 UI 翻译 ============ */
var SPLASH_IMAGE_KEY = 'bili_splash_image_v1';
function formatBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}
function localStorageBytes() {
  var total = 0;
  try {
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i) || '';
      var v = localStorage.getItem(k) || '';
      total += (k.length + v.length) * 2;
    }
  } catch (e) {}
  return total;
}
async function refreshStorageSummary() {
  var el = document.getElementById('storageUsageText');
  if (!el) return;
  var ls = localStorageBytes();
  var cache = 0;
  try {
    if (window.AndroidBridge && window.AndroidBridge.getCacheSizeBytes) {
      cache = Number(window.AndroidBridge.getCacheSizeBytes()) || 0;
    }
  } catch (e) {}
  if (!cache && navigator.storage && navigator.storage.estimate) {
    try {
      var est = await navigator.storage.estimate();
      cache = Math.max(0, (Number(est.usage) || 0) - ls);
    } catch (e) {}
  }
  el.textContent = '本地数据 ' + formatBytes(ls) + ' · 缓存 ' + formatBytes(cache);
}
function clearStorageCache() {
  var removed = 0;
  try {
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var k = localStorage.key(i) || '';
      if (k.indexOf('bili_comp_') === 0 || k.indexOf('bili_up_profile_v1_') === 0 || k === 'bili_up_profile_index_v1') {
        localStorage.removeItem(k);
        removed++;
      }
    }
  } catch (e) {}
  try {
    if (window.AndroidBridge && window.AndroidBridge.clearCache) window.AndroidBridge.clearCache();
  } catch (e) {}
  refreshStorageSummary();
  showToast(removed ? '已清理缓存（' + removed + ' 项）' : '已清理缓存');
}
function applySplashStyle() {
  var fit = settings.splashFit === 'contain' ? 'contain' : 'cover';
  var scale = Math.max(100, Math.min(220, Number(settings.splashScale) || 100)) / 100;
  var px = Math.max(0, Math.min(100, settings.splashPosX != null ? Number(settings.splashPosX) : 50));
  var py = Math.max(0, Math.min(100, settings.splashPosY != null ? Number(settings.splashPosY) : 50));
  var pos = px + '% ' + py + '%';
  ['splashImg', 'splashPreview'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.style.objectFit = fit;
    el.style.objectPosition = pos;
    el.style.transform = scale !== 1 ? 'scale(' + scale.toFixed(3) + ')' : '';
  });
  var lx = Math.max(0, Math.min(100, settings.splashLogoX != null ? Number(settings.splashLogoX) : 50));
  var ly = Math.max(0, Math.min(100, settings.splashLogoY != null ? Number(settings.splashLogoY) : 50));
  ['splashDefault', 'splashPreviewLogo'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.style.left = lx + '%';
    el.style.top = ly + '%';
    el.style.transform = 'translate(-50%, -50%)';
  });
  var maskOn = settings.splashMask === 'on';
  var frost = Math.max(0, Math.min(100, settings.splashFrost != null ? Number(settings.splashFrost) : 35));
  var dim = Math.max(0, Math.min(80, settings.splashDim != null ? Number(settings.splashDim) : 25));
  var tint = maskOn ? (frost / 100 * 0.28) : 0;
  var dimAlpha = maskOn ? (dim / 100) : 0;
  [
    { id: 'splashMask', blur: frost / 100 * 20 },
    { id: 'splashPreviewMask', blur: frost / 100 * 10 }
  ].forEach(function (item) {
    var el = document.getElementById(item.id);
    if (!el) return;
    el.classList.toggle('on', maskOn);
    el.style.backgroundColor = 'rgba(0, 0, 0, ' + dimAlpha.toFixed(3) + ')';
    el.style.backgroundImage = maskOn
      ? 'linear-gradient(rgba(255, 255, 255, ' + tint.toFixed(3) + '), rgba(255, 255, 255, ' + tint.toFixed(3) + '))'
      : 'none';
    var bf = maskOn ? 'blur(' + item.blur.toFixed(1) + 'px) saturate(1.15)' : 'none';
    el.style.backdropFilter = bf;
    el.style.webkitBackdropFilter = bf;
  });
  syncNativeSplash();
}
/* ---------- 原生首帧开屏：同步图片/参数到原生 SplashOverlayView，并做动画衔接 ---------- */
var splashNativeHandedOff = false;
function splashAccentColor() {
  try {
    var c = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    if (c) return c;
  } catch (e) {}
  return '#FB7299';
}
/* 用 WebView 同款字体/字重/字距/阴影/主题色把 LOGO 预渲染成透明 PNG 同步给原生，保证首帧字体完全一致 */
var splashNativeLogoAccent = '';
var splashNativeLogoUrl = '';
function syncNativeSplashLogo(force) {
  if (!(window.AndroidBridge && window.AndroidBridge.saveSplashLogo)) return;
  var accent = splashAccentColor();
  if (!force && splashNativeLogoUrl && accent === splashNativeLogoAccent) return;
  try {
    var def = document.getElementById('splashDefault');
    var cs = def ? getComputedStyle(def) : null;
    var weight = (cs && cs.fontWeight) || '800';
    if (weight === 'bold') weight = '700';
    var sizePx = parseFloat((cs && cs.fontSize) || '30') || 30;
    var family = (cs && cs.fontFamily) || 'sans-serif';
    var ls = cs && cs.letterSpacing && cs.letterSpacing !== 'normal' ? parseFloat(cs.letterSpacing) : 2;
    if (!isFinite(ls)) ls = 2;
    var color = (cs && cs.color) || accent;
    var text = '哔哩哔哩';
    var ratio = Math.max(2, Math.min(4, window.devicePixelRatio || 3));
    var probe = document.createElement('canvas').getContext('2d');
    probe.font = weight + ' ' + sizePx + 'px ' + family;
    try { probe.letterSpacing = ls + 'px'; } catch (e) {}
    var textW = probe.measureText(text).width;
    var pad = Math.ceil(sizePx);
    var lw = Math.ceil(textW + pad * 2);
    var lh = Math.ceil(sizePx * 1.2 + pad * 2);
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(lw * ratio));
    cv.height = Math.max(1, Math.round(lh * ratio));
    var ctx = cv.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.font = weight + ' ' + sizePx + 'px ' + family;
    try { ctx.letterSpacing = ls + 'px'; } catch (e) {}
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 2;
    ctx.fillText(text, lw / 2, lh / 2);
    var url = cv.toDataURL('image/png');
    window.AndroidBridge.saveSplashLogo(url, lw, lh);
    splashNativeLogoUrl = url;
    splashNativeLogoAccent = accent;
  } catch (e) {}
}
function syncNativeSplash() {
  try { syncNativeSplashLogo(false); } catch (e) {}
  if (!(window.AndroidBridge && window.AndroidBridge.saveSplashConfig)) return;
  try {
    var hasImg = false;
    try { hasImg = !!localStorage.getItem(SPLASH_IMAGE_KEY); } catch (e) {}
    var lgx = Math.max(0, Math.min(100, settings.splashLogoX != null ? Number(settings.splashLogoX) : 50));
    var lgy = Math.max(0, Math.min(100, settings.splashLogoY != null ? Number(settings.splashLogoY) : 50));
    window.AndroidBridge.saveSplashConfig(JSON.stringify({
      hasImage: hasImg,
      fit: settings.splashFit === 'contain' ? 'contain' : 'cover',
      scale: Math.max(100, Math.min(220, Number(settings.splashScale) || 100)),
      posX: Math.max(0, Math.min(100, settings.splashPosX != null ? Number(settings.splashPosX) : 50)),
      posY: Math.max(0, Math.min(100, settings.splashPosY != null ? Number(settings.splashPosY) : 50)),
      maskOn: settings.splashMask === 'on',
      frost: Math.max(0, Math.min(100, settings.splashFrost != null ? Number(settings.splashFrost) : 35)),
      dim: Math.max(0, Math.min(80, settings.splashDim != null ? Number(settings.splashDim) : 25)),
      logoX: lgx, logoY: lgy,
      accent: splashAccentColor()
    }));
  } catch (e) {}
}
function syncNativeSplashImage(src) {
  if (!(window.AndroidBridge && window.AndroidBridge.saveSplashImage)) return;
  try { window.AndroidBridge.saveSplashImage(src || ''); } catch (e) {}
  syncNativeSplash();
}
/* 等开屏图在 WebView 内真正解码并绘制完成后再收起原生层，避免中间露出深色底闪黑 */
function waitSplashImageReady(img) {
  return new Promise(function (resolve) {
    if (!img || img.hidden || !img.getAttribute('src')) { resolve(); return; }
    var settled = false;
    function done() { if (settled) return; settled = true; resolve(); }
    function afterDecode() {
      try {
        if (img.decode) img.decode().then(done, done);
        else done();
      } catch (e) { done(); }
    }
    if (img.complete && img.naturalWidth > 0) { afterDecode(); return; }
    img.addEventListener('load', afterDecode, { once: true });
    img.addEventListener('error', done, { once: true });
    setTimeout(done, 700);
  });
}
function handoffNativeSplashWhenReady() {
  if (!(window.AndroidBridge && window.AndroidBridge.hideNativeSplash)) return;
  var img = document.getElementById('splashImg');
  waitSplashImageReady(img).then(function () {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          try { window.AndroidBridge.hideNativeSplash(); } catch (e) {}
        });
      });
    });
  });
}
function applySplashImage() {
  var img = document.getElementById('splashImg');
  var def = document.getElementById('splashDefault');
  if (!img || !def) return;
  var src = '';
  try { src = localStorage.getItem(SPLASH_IMAGE_KEY) || ''; } catch (e) {}
  if (src) {
    img.src = src;
    img.hidden = false;
  } else {
    img.hidden = true;
    img.removeAttribute('src');
  }
  // LOGO 始终显示在开屏图片/默认背景之上
  def.hidden = false;
  applySplashStyle();
  /* 首次启动：老数据迁移（同步开屏图到原生）+ 等 WebView 开屏绘制完成后收起原生层，避免衔接闪黑 */
  if (!splashNativeHandedOff) {
    syncNativeSplashImage(src || '');
    var sp = document.getElementById('splashOverlay');
    if (sp && !sp.hidden && !sp.classList.contains('hide')) {
      splashNativeHandedOff = true;
      handoffNativeSplashWhenReady();
    }
  }
}
function refreshSplashSettingUI() {
  var prev = document.getElementById('splashPreview');
  var box = document.getElementById('splashPreviewBox');
  if (!prev || !box) return;
  var src = '';
  try { src = localStorage.getItem(SPLASH_IMAGE_KEY) || ''; } catch (e) {}
  if (src) {
    prev.src = src;
    prev.hidden = false;
  } else {
    prev.hidden = true;
    prev.removeAttribute('src');
  }
  box.hidden = false;
  applySplashStyle();
  applySplashPreviewAspect();
  syncSplashInputs();
}
function handleSplashFileChange(e) {
  var file = e && e.target && e.target.files && e.target.files[0];
  if (!file) return;
  if (!/^image\//.test(file.type || '')) { showToast('请选择图片文件'); return; }
  var reader = new FileReader();
  reader.onload = function () {
    var dataUrl = String(reader.result || '');
    var img = new Image();
    img.onload = function () {
      try {
        var maxSide = 2160;
        var w = img.naturalWidth || img.width || 1;
        var h = img.naturalHeight || img.height || 1;
        var scale = Math.min(1, maxSide / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = ch;
        cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        var out = cv.toDataURL('image/jpeg', 0.84);
        try {
          localStorage.setItem(SPLASH_IMAGE_KEY, out);
        } catch (err) {
          out = cv.toDataURL('image/jpeg', 0.6);
          localStorage.setItem(SPLASH_IMAGE_KEY, out);
        }
        syncNativeSplashImage(out);
        refreshSplashSettingUI();
        applySplashImage();
        showToast('开屏图片已更新，下次启动生效');
      } catch (err) {
        showToast('图片保存失败：' + ((err && err.message) || err));
      }
    };
    img.onerror = function () { showToast('图片读取失败'); };
    img.src = dataUrl;
  };
  reader.onerror = function () { showToast('图片读取失败'); };
  reader.readAsDataURL(file);
}
/* 测量顶栏品牌文字自身的文字框（不含 padding），作为 LOGO 飞行终点 */
function measureBrandTextRect(brand) {
  try {
    var range = document.createRange();
    range.selectNodeContents(brand);
    var rects = range.getClientRects();
    if (rects && rects.length) {
      var r = rects[0];
      if (r.width > 1 && r.height > 1) return r;
    }
    var rr = brand.getBoundingClientRect();
    if (rr.width > 1 && rr.height > 1) return rr;
  } catch (e) {}
  return null;
}
var splashDocking = false;
function hideSplashOverlay() {
  var sp = document.getElementById('splashOverlay');
  if (!sp || sp.hidden || splashDocking) return;
  var inner = document.getElementById('splashLogoInner');
  var brand = document.getElementById('brandBtn');
  var sr = inner ? inner.getBoundingClientRect() : null;
  var tr = brand && brand.offsetParent !== null ? measureBrandTextRect(brand) : null;
  var vh = window.innerHeight || 800;
  var canDock = !!(inner && brand && sr && tr && sr.width > 1 && sr.height > 1 &&
    tr.width > 1 && tr.height > 1 && tr.top >= 0 && tr.bottom <= vh);
  if (canDock) {
    /* LOGO 归位顶栏：背景图淡出露出页面，LOGO 从开屏位置/大小平滑过渡到 #brandBtn，落位后交还真实品牌 */
    splashDocking = true;
    var dx = (tr.left + tr.width / 2) - (sr.left + sr.width / 2);
    var dy = (tr.top + tr.height / 2) - (sr.top + sr.height / 2);
    var sc = tr.width / sr.width;
    brand.classList.add('splash-brand-hidden');
    sp.classList.add('dock-exit');
    sp.style.pointerEvents = 'none';
    var anim = null;
    try {
      anim = inner.animate(
        [{ transform: 'translate(0px, 0px) scale(1)' }, { transform: 'translate(' + dx.toFixed(2) + 'px, ' + dy.toFixed(2) + 'px) scale(' + sc.toFixed(4) + ')' }],
        { duration: 560, easing: 'cubic-bezier(0.22, 0.72, 0.24, 1)', fill: 'forwards' }
      );
    } catch (e) { anim = null; }
    var settled = false;
    var done = function () {
      if (settled || !splashDocking) return;
      settled = true;
      splashDocking = false;
      try { if (anim && anim.cancel) anim.cancel(); } catch (e) {}
      brand.classList.remove('splash-brand-hidden');
      sp.hidden = true;
      sp.classList.remove('dock-exit', 'hide', 'splash-exit-up', 'splash-exit-down');
      sp.style.pointerEvents = '';
    };
    if (anim && anim.finished && anim.finished.then) anim.finished.then(done, done);
    setTimeout(done, 680);
    return;
  }
  /* 退化：顶栏不可测量时走原淡出/飞走逻辑 */
  var mode = settings.splashExit || 'fade';
  if (mode === 'none') {
    sp.hidden = true;
    return;
  }
  sp.style.pointerEvents = 'none';
  sp.classList.remove('hide', 'splash-exit-up', 'splash-exit-down');
  if (mode === 'up') sp.classList.add('splash-exit-up');
  else if (mode === 'down') sp.classList.add('splash-exit-down');
  else sp.classList.add('hide');
  setTimeout(function () {
    sp.hidden = true;
    sp.classList.remove('hide', 'splash-exit-up', 'splash-exit-down');
    sp.style.pointerEvents = '';
  }, mode === 'fade' ? 300 : 400);
}

