/* ============ 外观设置 + 按页面背景 ============ */
var PAGE_BG_PAGES = [
  { key: 'home', label: '首页' },
  { key: 'live', label: '直播首页' },
  { key: 'profile', label: '个人主页' },
  { key: 'search', label: '搜索页' }
];
var PAGE_BG_KEY = 'bili_page_bg_v1';
var pageBgConfig = (function () {
  try {
    var o = JSON.parse(localStorage.getItem(PAGE_BG_KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
})();
function savePageBgConfig() {
  try { localStorage.setItem(PAGE_BG_KEY, JSON.stringify(pageBgConfig)); } catch (e) {}
}
var pageBgUrlCache = {};
var pageBgApplySeq = 0;
/* GIF 静态化缓存：page → 首帧位图 dataURL（会话内复用，不重复解码 GIF） */
var pageBgStaticCache = {};
/* 背景烘焙缓存：把 scale/位移/模糊/暗度一次性绘入视口尺寸位图（JPEG blob），切页只显示静态图，
   运行期不再有 filter/transform；内存表 + IndexedDB（key: bakedbg:<page>, 值 {sig, blob}）持久化。 */
var pageBgBakedMem = {};      // page -> { sig, url }
var pageBgBakedPending = {};  // page -> 正在烘焙的 sig
var pageBgBakedShownSig = ''; // 当前已上屏的烘焙 sig
var pageBgLayer = document.getElementById('pageBgLayer');
var pageBgImg = document.getElementById('pageBgImg');
var pageBgDim = document.getElementById('pageBgDim');
var bgEditorMask = document.getElementById('bgEditorMask');
var bgEditorTitle = document.getElementById('bgEditorTitle');
var bgEditorImg = document.getElementById('bgEditorImg');
var bgEditorDim = document.getElementById('bgEditorDim');
var bgUrlInput = document.getElementById('bgUrlInput');
var bgUrlApply = document.getElementById('bgUrlApply');
var bgPickLocal = document.getElementById('bgPickLocal');
var bgFileInput = document.getElementById('bgFileInput');
var bgScale = document.getElementById('bgScale');
var bgX = document.getElementById('bgX');
var bgY = document.getElementById('bgY');
var bgOpacity = document.getElementById('bgOpacity');
var bgBlur = document.getElementById('bgBlur');
var bgDim = document.getElementById('bgDim');
var bgScaleVal = document.getElementById('bgScaleVal');
var bgXVal = document.getElementById('bgXVal');
var bgYVal = document.getElementById('bgYVal');
var bgOpacityVal = document.getElementById('bgOpacityVal');
var bgBlurVal = document.getElementById('bgBlurVal');
var bgDimVal = document.getElementById('bgDimVal');
var bgResetBtn = document.getElementById('bgReset');
var bgClearBtn = document.getElementById('bgClear');
var bgSaveBtn = document.getElementById('bgSave');
var bgEditorCloseBtn = document.getElementById('bgEditorClose');
var bgGifRow = document.getElementById('bgGifRow');
var bgGifAnimated = document.getElementById('bgGifAnimated');
var bgEditorState = null;
var BG_DEFAULTS = { scale: 1, x: 0, y: 0, opacity: 1, blur: 0, dim: 0.25 };

function openBgDb() {
  return new Promise(function (resolve, reject) {
    if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
    var req = indexedDB.open('bili_assets', 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains('bg')) db.createObjectStore('bg');
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error('idb error')); };
  });
}
function idbBgOp(mode, fn) {
  return openBgDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('bg', mode);
      var store = tx.objectStore('bg');
      var req = fn(store);
      tx.oncomplete = function () { resolve(req ? req.result : undefined); };
      tx.onerror = function () { reject(tx.error || new Error('idb tx error')); };
      tx.onabort = function () { reject(tx.error || new Error('idb abort')); };
    });
  });
}
function putBgBlob(key, blob) { return idbBgOp('readwrite', function (store) { return store.put(blob, key); }); }
function getBgBlob(key) { return idbBgOp('readonly', function (store) { return store.get(key); }); }
function deleteBgBlob(key) { return idbBgOp('readwrite', function (store) { return store.delete(key); }); }

function applyBgTransform(img, dim, cfg) {
  cfg = cfg || {};
  var scale = Number(cfg.scale);
  if (!isFinite(scale) || scale <= 0) scale = 1;
  var x = Number(cfg.x) || 0;
  var y = Number(cfg.y) || 0;
  var opacity = cfg.opacity != null && isFinite(Number(cfg.opacity)) ? Number(cfg.opacity) : 1;
  var blur = Number(cfg.blur) || 0;
  var dimV = cfg.dim != null && isFinite(Number(cfg.dim)) ? Number(cfg.dim) : 0.25;
  img.style.transform = 'translate(calc(-50% + ' + x + '%), calc(-50% + ' + y + '%)) scale(' + scale.toFixed(3) + ')';
  img.style.opacity = String(opacity);
  img.style.filter = blur > 0 ? 'blur(' + blur + 'px)' : 'none';
  dim.style.background = 'rgba(0, 0, 0, ' + dimV + ')';
}
async function resolvePageBgSrc(page) {
  var cfg = pageBgConfig[page];
  if (!cfg) return '';
  if (cfg.srcType === 'url' && cfg.url) return httpsUrl(cfg.url);
  if (cfg.srcType === 'idb') {
    if (pageBgUrlCache[page]) return pageBgUrlCache[page];
    try {
      var blob = await getBgBlob(page);
      if (blob) {
        var u = URL.createObjectURL(blob);
        pageBgUrlCache[page] = u;
        return u;
      }
    } catch (e) {}
  }
  return '';
}
function currentBgPageKey() {
  if (searchState && searchState.visible) return 'search';
  return state.activeTab || 'home';
}
function bgCfgIsGif(cfg) {
  if (!cfg) return false;
  if (cfg.isGif) return true;
  return cfg.srcType === 'url' && /\.gif(\?|#|$)/i.test(cfg.url || '');
}
/* GIF 静态化：抽取首帧绘入低分辨率位图（失败/跨域污染时回退原图） */
function staticizeGif(page, src, needCors) {
  if (pageBgStaticCache[page]) return Promise.resolve(pageBgStaticCache[page]);
  return new Promise(function (resolve) {
    var img = new Image();
    if (needCors) img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = function () {
      try {
        var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        if (!iw || !ih) { resolve(''); return; }
        var h = Math.min(720, ih);
        var w = Math.max(1, Math.round(h * iw / ih));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        var url = c.toDataURL('image/png');
        pageBgStaticCache[page] = url;
        resolve(url);
      } catch (e) { resolve(''); }
    };
    img.onerror = function () { resolve(''); };
    img.src = src;
  });
}
function refreshBgGifRow() {
  if (!bgEditorState || !bgGifRow) return;
  bgGifRow.hidden = !bgEditorState.isGif;
}
/* ---------------- 背景烘焙：视口尺寸静态位图 ----------------
 * 把「cover 构图 + scale/位移 + blur + opacity + dim」按 CSS 语义一次性绘入 canvas：
 *   - 元素框=视口，object-fit:cover 居中铺满 → 以 (x%, y%) 平移后的视口中心为基准再绕中心 scale；
 *   - CSS filter 在 transform 前作用于元素局部坐标 → 画布模糊半径 = blur * scale * 像素比；
 *   - 先铺黑底（.page-bg-layer 背景黑）再按 opacity 绘制、最后叠 dim 暗度层。
 * 输出 JPEG blob；跨域图被污染时返回 null（回退现有实时 CSS 路径）。 */
function bakedBgSig(page, cfg) {
  var vw = Math.max(1, window.innerWidth || 412);
  var vh = Math.max(1, window.innerHeight || 818);
  var dpr = Math.round(Math.min(window.devicePixelRatio || 1, 2) * 10);
  return [page, cfg.scale, cfg.x, cfg.y, cfg.opacity, cfg.blur, cfg.dim, cfg.srcType,
    cfg.url || '', cfg.gifAnimated ? 1 : 0, cfg.rev || 0, vw, vh, dpr].join('|');
}
function bakeBgGraphic(src, cfg) {
  return new Promise(function (resolve) {
    try {
      var vw = Math.max(1, window.innerWidth || 412);
      var vh = Math.max(1, window.innerHeight || 818);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var cw = Math.max(1, Math.round(vw * dpr));
      var ch = Math.max(1, Math.round(vh * dpr));
      var maxEdge = 1800;
      if (Math.max(cw, ch) > maxEdge) {
        var k = maxEdge / Math.max(cw, ch);
        cw = Math.max(1, Math.round(cw * k));
        ch = Math.max(1, Math.round(ch * k));
      }
      var img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = function () {
        try {
          var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
          if (!iw || !ih) { resolve(null); return; }
          var c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          var ctx = c.getContext('2d');
          if (!ctx) { resolve(null); return; }
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, cw, ch);
          var scale = Number(cfg.scale);
          if (!isFinite(scale) || scale <= 0) scale = 1;
          var x = Number(cfg.x) || 0, y = Number(cfg.y) || 0;
          var opacity = cfg.opacity != null && isFinite(Number(cfg.opacity)) ? Number(cfg.opacity) : 1;
          var blur = Number(cfg.blur) || 0;
          var dimV = cfg.dim != null && isFinite(Number(cfg.dim)) ? Number(cfg.dim) : 0.25;
          var kx = cw / vw, ky = ch / vh;
          var cover = Math.max(vw / iw, vh / ih);
          var total = cover * scale;
          var cx = (vw / 2 + x / 100 * vw) * kx;
          var cy = (vh / 2 + y / 100 * vh) * ky;
          var dw = iw * total * kx, dh = ih * total * ky;
          ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
          if (blur > 0) {
            try { ctx.filter = 'blur(' + (blur * scale * kx).toFixed(1) + 'px)'; } catch (e) {}
          }
          ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
          try { ctx.filter = 'none'; } catch (e) {}
          ctx.globalAlpha = 1;
          if (dimV > 0) {
            ctx.fillStyle = 'rgba(0,0,0,' + dimV + ')';
            ctx.fillRect(0, 0, cw, ch);
          }
          if (c.toBlob) {
            c.toBlob(function (blob) { resolve(blob || null); }, 'image/jpeg', 0.88);
          } else {
            resolve(null);
          }
        } catch (e) { resolve(null); }
      };
      img.onerror = function () { resolve(null); };
      img.src = src;
    } catch (e) { resolve(null); }
  });
}
function setBakedBgMem(page, sig, url) {
  var old = pageBgBakedMem[page];
  if (old && old.url && old.url !== url) { try { URL.revokeObjectURL(old.url); } catch (e) {} }
  pageBgBakedMem[page] = { sig: sig, url: url };
}
function showBakedBg(token, page, sig, url) {
  if (token !== pageBgApplySeq || currentBgPageKey() !== page) return;
  pageBgBakedShownSig = sig;
  if (pageBgImg.getAttribute('src') !== url) pageBgImg.src = url;
  pageBgImg.style.transform = 'translate(-50%, -50%)';
  pageBgImg.style.opacity = '1';
  pageBgImg.style.filter = 'none';
  pageBgDim.style.background = 'rgba(0, 0, 0, 0)';
  pageBgLayer.hidden = false;
}
function invalidateBakedBg(page) {
  var m = pageBgBakedMem[page];
  if (m) {
    if (m.url) { try { URL.revokeObjectURL(m.url); } catch (e) {} }
    delete pageBgBakedMem[page];
  }
  delete pageBgBakedPending[page];
  pageBgBakedShownSig = '';
  try { deleteBgBlob('bakedbg:' + page).catch(function () {}); } catch (e) {}
}
function ensureBakedBg(token, page, cfg, vsrc) {
  var sig = bakedBgSig(page, cfg);
  var mem = pageBgBakedMem[page];
  if (mem && mem.sig === sig) {
    showBakedBg(token, page, sig, mem.url);
    return;
  }
  /* 烘焙完成前：优先继续显示旧烘焙图（避免闪），没有则走原有实时 CSS 路径兜底 */
  if (mem && mem.url) {
    showBakedBg(token, page, sig, mem.url);
  } else {
    pageBgImg.src = vsrc;
    applyBgTransform(pageBgImg, pageBgDim, cfg);
    pageBgLayer.hidden = false;
  }
  if (pageBgBakedPending[page] === sig) return;
  pageBgBakedPending[page] = sig;
  /* 1) IndexedDB 命中（重启免重烤） */
  getBgBlob('bakedbg:' + page).then(function (rec) {
    if (rec && rec.sig === sig && rec.blob) {
      var u = URL.createObjectURL(rec.blob);
      setBakedBgMem(page, sig, u);
      delete pageBgBakedPending[page];
      showBakedBg(token, page, sig, u);
      return;
    }
    /* 2) 未命中：现烤并持久化 */
    bakeBgGraphic(vsrc, cfg).then(function (blob) {
      delete pageBgBakedPending[page];
      if (!blob) return;
      var u = URL.createObjectURL(blob);
      setBakedBgMem(page, sig, u);
      putBgBlob('bakedbg:' + page, { sig: sig, blob: blob }).catch(function () {});
      showBakedBg(token, page, sig, u);
    });
  }).catch(function () {
    /* IDB 不可用：直接现烤（不持久化） */
    bakeBgGraphic(vsrc, cfg).then(function (blob) {
      delete pageBgBakedPending[page];
      if (!blob) return;
      var u = URL.createObjectURL(blob);
      setBakedBgMem(page, sig, u);
      showBakedBg(token, page, sig, u);
    });
  });
}
function applyPageBackground() {
  var key = currentBgPageKey();
  var cfg = pageBgConfig[key];
  /* 标记当前页是否使用自定义背景图：供顶栏切换为无色半透明磨砂样式（见 effects.css） */
  try {
    if (cfg) document.documentElement.setAttribute('data-page-bg', 'on');
    else document.documentElement.removeAttribute('data-page-bg');
  } catch (e) {}
  if (!cfg) {
    pageBgLayer.hidden = true;
    pageBgImg.removeAttribute('src');
    pageBgDim.style.background = 'rgba(0, 0, 0, 0)';
    pageBgBakedShownSig = '';
    searchPage.classList.remove('bg-transparent');
    return;
  }
  if (key === 'search') {
    pageBgLayer.style.zIndex = '139';
    searchPage.classList.add('bg-transparent');
  } else {
    pageBgLayer.style.zIndex = '0';
    searchPage.classList.remove('bg-transparent');
  }
  var token = ++pageBgApplySeq;
  resolvePageBgSrc(key).then(function (src) {
    if (token !== pageBgApplySeq || currentBgPageKey() !== key) return;
    if (!src) { pageBgLayer.hidden = true; return; }
    var isGif = bgCfgIsGif(cfg) || /\.gif(\?|#|$)/i.test(src);
    var animateGif = isGif && !!cfg.gifAnimated && settings.glass === 'full';
    if (animateGif) {
      /* 动态 GIF 必须实时播放，无法烘焙：走原路径并限制 blur 半径 */
      pageBgImg.src = src;
      applyBgTransform(pageBgImg, pageBgDim, Object.assign({}, cfg, { blur: Math.min(Number(cfg.blur) || 0, 4) }));
      pageBgLayer.hidden = false;
      pageBgBakedShownSig = '';
      return;
    }
    if (isGif) {
      /* GIF 默认截帧静态化 → 对首帧走烘焙缓存 */
      staticizeGif(key, src, cfg.srcType === 'url').then(function (u) {
        if (token !== pageBgApplySeq || currentBgPageKey() !== key) return;
        if (u) {
          ensureBakedBg(token, key, cfg, u);
        } else {
          /* 静态化失败（跨域污染等）：回退动态 GIF，但限制 blur 半径 */
          pageBgImg.src = src;
          applyBgTransform(pageBgImg, pageBgDim, Object.assign({}, cfg, { blur: Math.min(Number(cfg.blur) || 0, 4) }));
          pageBgLayer.hidden = false;
          pageBgBakedShownSig = '';
        }
      });
      return;
    }
    ensureBakedBg(token, key, cfg, src);
  });
  /* 云母材质：页面背景变化后重新采样底纹 */
  if (typeof materialRefreshMica === 'function' && settings.glassMaterial === 'mica') {
    setTimeout(function () { materialRefreshMica(); }, 60);
  }
}
/* 旋屏 / 窗口尺寸变化：烘焙图按新视口重生成 */
var pageBgResizeTimer = 0;
window.addEventListener('resize', function () {
  clearTimeout(pageBgResizeTimer);
  pageBgResizeTimer = setTimeout(function () {
    pageBgBakedShownSig = '';
    applyPageBackground();
  }, 260);
}, { passive: true });
function bgPageLabel(key) {
  for (var i = 0; i < PAGE_BG_PAGES.length; i++) {
    if (PAGE_BG_PAGES[i].key === key) return PAGE_BG_PAGES[i].label;
  }
  return '页面';
}
function renderBgEditorPreview() {
  if (!bgEditorState) return;
  var d = bgEditorState.draft;
  bgScale.value = String(d.scale);
  bgX.value = String(d.x);
  bgY.value = String(d.y);
  bgOpacity.value = String(d.opacity);
  bgBlur.value = String(d.blur);
  bgDim.value = String(d.dim);
  bgScaleVal.textContent = Number(d.scale).toFixed(2) + 'x';
  bgXVal.textContent = Math.round(d.x) + '%';
  bgYVal.textContent = Math.round(d.y) + '%';
  bgOpacityVal.textContent = Math.round(d.opacity * 100) + '%';
  bgBlurVal.textContent = Math.round(d.blur) + 'px';
  bgDimVal.textContent = Math.round(d.dim * 100) + '%';
  if (bgEditorState.src) {
    if (bgEditorImg.getAttribute('src') !== bgEditorState.src) bgEditorImg.src = bgEditorState.src;
    bgEditorImg.hidden = false;
  } else {
    bgEditorImg.hidden = true;
    bgEditorImg.removeAttribute('src');
  }
  applyBgTransform(bgEditorImg, bgEditorDim, d);
}
function openBgEditor(page) {
  var cfg = pageBgConfig[page] || {};
  bgEditorState = {
    page: page,
    isGif: bgCfgIsGif(cfg),
    draft: {
      scale: cfg.scale != null && isFinite(Number(cfg.scale)) ? Number(cfg.scale) : BG_DEFAULTS.scale,
      x: cfg.x != null && isFinite(Number(cfg.x)) ? Number(cfg.x) : BG_DEFAULTS.x,
      y: cfg.y != null && isFinite(Number(cfg.y)) ? Number(cfg.y) : BG_DEFAULTS.y,
      opacity: cfg.opacity != null && isFinite(Number(cfg.opacity)) ? Number(cfg.opacity) : BG_DEFAULTS.opacity,
      blur: cfg.blur != null && isFinite(Number(cfg.blur)) ? Number(cfg.blur) : BG_DEFAULTS.blur,
      dim: cfg.dim != null && isFinite(Number(cfg.dim)) ? Number(cfg.dim) : BG_DEFAULTS.dim
    },
    src: '',
    srcType: cfg.srcType || '',
    url: cfg.url || '',
    localBlob: null,
    tempUrl: ''
  };
  bgEditorTitle.textContent = '调整背景 · ' + bgPageLabel(page);
  bgUrlInput.value = cfg.srcType === 'url' ? (cfg.url || '') : '';
  bgFileInput.value = '';
  if (bgGifAnimated) bgGifAnimated.checked = !!cfg.gifAnimated;
  refreshBgGifRow();
  renderBgEditorPreview();
  bgEditorMask.hidden = false;
  resolvePageBgSrc(page).then(function (src) {
    if (!bgEditorState || bgEditorState.page !== page || bgEditorState.src) return;
    if (src) { bgEditorState.src = src; renderBgEditorPreview(); }
  });
}
function closeBgEditor() {
  if (bgEditorState && bgEditorState.tempUrl) {
    try { URL.revokeObjectURL(bgEditorState.tempUrl); } catch (e) {}
  }
  bgEditorState = null;
  bgEditorMask.hidden = true;
}
function refreshSettingsBgRows() {
  PAGE_BG_PAGES.forEach(function (p) {
    var row = document.querySelector('[data-bg-row="' + p.key + '"]');
    if (!row) return;
    var stateEl = row.querySelector('.bg-page-state');
    if (stateEl) stateEl.textContent = pageBgConfig[p.key] ? '已设置' : '未设置';
  });
}
function clearPageBg(page) {
  if (pageBgConfig[page]) delete pageBgConfig[page];
  savePageBgConfig();
  if (pageBgUrlCache[page]) {
    try { URL.revokeObjectURL(pageBgUrlCache[page]); } catch (e) {}
    delete pageBgUrlCache[page];
  }
  if (pageBgStaticCache[page]) delete pageBgStaticCache[page];
  invalidateBakedBg(page);
  applyPageBackground();
  refreshSettingsBgRows();
  showToast('已清除背景');
  deleteBgBlob(page).catch(function () {});
}
async function saveBgEditor() {
  if (!bgEditorState) return;
  if (!bgEditorState.src) { showToast('请先选择图片或输入地址'); return; }
  var st = bgEditorState;
  var cfg = Object.assign({}, st.draft, {
    srcType: st.srcType,
    isGif: !!st.isGif,
    gifAnimated: !!st.isGif && !!bgGifAnimated && bgGifAnimated.checked
  });
  cfg.url = st.srcType === 'url' ? st.url : '';
  cfg.rev = Date.now(); // 配置版本号：烘焙缓存失效依据
  if (st.srcType === 'idb' && st.localBlob) {
    try { await putBgBlob(st.page, st.localBlob); } catch (e) { showToast('本地图片保存失败'); return; }
  }
  if (st.srcType === 'idb' && pageBgUrlCache[st.page]) {
    try { URL.revokeObjectURL(pageBgUrlCache[st.page]); } catch (e) {}
    delete pageBgUrlCache[st.page];
  }
  pageBgConfig[st.page] = cfg;
  savePageBgConfig();
  invalidateBakedBg(st.page);
  closeBgEditor();
  applyPageBackground();
  refreshSettingsBgRows();
  showToast('背景已保存');
}

function settingsSegHtml(group, current, options) {
  return '<div class="segmented" data-setting-group="' + group + '">' +
    options.map(function (o) {
      return '<button type="button" class="seg-btn' + (current === o[0] ? ' active' : '') + '" data-val="' + o[0] + '">' + esc(o[1]) + '</button>';
    }).join('') + '</div>';
}
function pageBgRowsHtml() {
  return PAGE_BG_PAGES.map(function (p) {
    var set = !!pageBgConfig[p.key];
    return '<div class="bg-page-row" data-bg-row="' + p.key + '">' +
      '<span class="bg-page-name">' + esc(p.label) + '</span>' +
      '<span class="bg-page-state">' + (set ? '已设置' : '未设置') + '</span>' +
      '<button type="button" data-bg-edit="' + p.key + '">调整</button>' +
      '<button type="button" data-bg-clear="' + p.key + '">清除</button>' +
    '</div>';
  }).join('');
}
