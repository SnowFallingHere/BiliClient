/* ============ 插件系统（内置插件默认安装，可启用 / 停用 / 删除） ============ */
var PLUGIN_STATE_KEY = 'bili_plugins_v1';
/* 安装包不内置任何插件：从应用插件目录（外部 files/plugins 或内部 files/plugins）动态发现 .js 插件 */
var BUILTIN_PLUGINS = [];
function pluginExternalCatalog() {
  var arr = [];
  try {
    if (window.AndroidBridge && window.AndroidBridge.listExternalPlugins) {
      var raw = window.AndroidBridge.listExternalPlugins() || '[]';
      var list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach(function (it) {
          if (!it || !it.name || !/\.js$/i.test(it.name)) return;
          var base = String(it.name).replace(/\.js$/i, '');
          var id = base.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
          if (!id) id = 'plugin';
          var title = it.title || base.replace(/_/g, ' ');
          var desc = (it.desc ? String(it.desc) : '') + ' · 外置插件（放入应用 files/plugins 目录）';
          arr.push({ id: id, name: title, desc: desc, file: 'ext:' + it.name, external: true });
        });
      }
    }
  } catch (e) {}
  return arr;
}
function pluginRefreshCatalog() {
  var next = pluginExternalCatalog();
  BUILTIN_PLUGINS.length = 0;
  next.forEach(function (p) { BUILTIN_PLUGINS.push(p); });
  return next;
}
pluginRefreshCatalog();
var pluginState = (function () {
  try { return JSON.parse(localStorage.getItem(PLUGIN_STATE_KEY) || '{}') || {}; } catch (e) { return {}; }
})();
function pluginGetEntry(id) {
  var st = pluginState[id];
  if (!st) { st = { installed: true, enabled: false, deleted: false }; pluginState[id] = st; }
  if (st.installed === false && !st.deleted) st.installed = true;
  return st;
}
function pluginSaveState() {
  try { localStorage.setItem(PLUGIN_STATE_KEY, JSON.stringify(pluginState)); } catch (e) {}
}
function pluginRowsHtml() {
  pluginRefreshCatalog();
  var rows = '';
  BUILTIN_PLUGINS.forEach(function (p) {
    var st = pluginGetEntry(p.id);
    if (st.deleted) return;
    rows += '<div class="plugin-row" data-plugin-row="' + esc(p.id) + '">' +
      '<div class="plugin-main"><div class="plugin-name">' + esc(p.name) + '</div><div class="plugin-desc">' + esc(p.desc) + '</div></div>' +
      '<button type="button" class="dm-switch' + (st.enabled ? ' on' : '') + '" data-plugin-toggle="' + esc(p.id) + '" role="switch" aria-checked="' + (st.enabled ? 'true' : 'false') + '" aria-label="启用插件"></button>' +
      '<button type="button" class="plugin-del" data-plugin-delete="' + esc(p.id) + '">删除</button>' +
    '</div>';
  });
  return rows || '<div class="p-empty" style="padding:10px 0">暂无插件</div>';
}
function pluginRefreshRowsUi() {
  var wrap = document.getElementById('pluginSettings');
  if (wrap) wrap.innerHTML = pluginRowsHtml();
}
function applyPluginHomeCapsule() {
  // App 端已取消悬浮胶囊，插件入口统一由顶栏可视化按钮提供
}
function renderPluginTopEntries() {
  var entries = [];
  Object.keys(pluginRuntime.topEntries || {}).forEach(function (pid) {
    if (!pluginEnabled(pid)) return;
    var e = pluginRuntime.topEntries[pid];
    if (e) entries.push(e);
  });
  entries = entries.slice(0, 3);
  var defaultIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h3a2 2 0 0 1 2 2v3M20 14v3a2 2 0 0 1-2 2h-3M10 20H7a2 2 0 0 1-2-2v-3M4 10V7a2 2 0 0 1 2-2h3"/><circle cx="12" cy="12" r="2.5"/></svg>';
  var homeHtml = '', vpHtml = '';
  entries.forEach(function (e) {
    var icon = e.icon || defaultIcon;
    var title = esc(e.title || e.label || '插件');
    homeHtml += '<button type="button" class="plugin-top-btn" data-plugin-top="' + esc(e.pluginId) + '" title="' + title + '" aria-label="' + title + '">' +
      icon + '<span class="plugin-top-btn-label">' + esc(e.label || '插件') + '</span></button>';
    vpHtml += '<button type="button" class="plugin-top-btn" data-plugin-top="' + esc(e.pluginId) + '" title="' + title + '" aria-label="' + title + '">' + icon + '</button>';
  });
  var homeEl = document.getElementById('homePluginEntries');
  if (homeEl) { homeEl.innerHTML = homeHtml; homeEl.hidden = !entries.length; }
  var vpEl = document.getElementById('vpPluginEntries');
  if (vpEl) { vpEl.innerHTML = vpHtml; vpEl.hidden = !entries.length; }
}
(function bindPluginTopEntries() {
  ['homePluginEntries', 'vpPluginEntries'].forEach(function (cid) {
    var box = document.getElementById(cid);
    if (!box) return;
    box.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-plugin-top]') : null;
      if (!btn) return;
      e.stopPropagation();
      var pid = btn.getAttribute('data-plugin-top');
      var entry = pluginRuntime.topEntries && pluginRuntime.topEntries[pid];
      if (entry && typeof entry.onClick === 'function') {
        try { entry.onClick(); } catch (err) {}
      }
    });
  });
})();
function renderPluginVideoActions() {
  var box = document.getElementById('vpPluginActions');
  if (!box) return;
  var entries = [];
  Object.keys(pluginRuntime.videoActions || {}).forEach(function (key) {
    var e = pluginRuntime.videoActions[key];
    if (!e || !pluginEnabled(e.pluginId)) return;
    entries.push(e);
  });
  entries.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  box.innerHTML = entries.map(function (e) {
    var active = false;
    try { active = !!(e.isActive && e.isActive()); } catch (err) { active = false; }
    var title = esc(e.title || e.label || '插件');
    return '<button type="button" class="vp-act plugin-vp-act' + (active ? ' active' : '') + '" data-plugin-video-act="' + esc(e.pluginId + ':' + e.id) + '" title="' + title + '" aria-label="' + title + '">' +
      (e.icon || '') + '<span class="vp-act-label">' + esc(e.label || '插件') + '</span></button>';
  }).join('');
}
(function bindPluginVideoActions() {
  var box = document.getElementById('vpPluginActions');
  if (!box) return;
  box.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-plugin-video-act]') : null;
    if (!btn) return;
    e.stopPropagation();
    var key = btn.getAttribute('data-plugin-video-act');
    var entry = pluginRuntime.videoActions && pluginRuntime.videoActions[key];
    if (entry && typeof entry.onClick === 'function') {
      try { entry.onClick(btn); } catch (err) {}
    }
  });
})();
function pluginRefreshDock() {
  if (!pluginDockListEl) return;
  var html = '';
  BUILTIN_PLUGINS.forEach(function (p) {
    if (!pluginEnabled(p.id)) return;
    html += '<button type="button" class="plugin-dock-btn" data-plugin-dock="' + esc(p.id) + '">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h3a2 2 0 0 1 2 2v3M20 14v3a2 2 0 0 1-2 2h-3M10 20H7a2 2 0 0 1-2-2v-3M4 10V7a2 2 0 0 1 2-2h3"/><circle cx="12" cy="12" r="2.5"/></svg>' +
      '<span>' + esc(p.name) + '</span></button>';
  });
  if (!html) html = '<div class="plugin-dock-empty">暂无已启用插件</div>';
  pluginDockListEl.innerHTML = html;
  Array.prototype.forEach.call(pluginDockListEl.querySelectorAll('[data-plugin-dock]'), function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var id = btn.getAttribute('data-plugin-dock');
      openPluginMenu(id);
    });
  });
}
function openPluginDock() {
  if (!pluginDockEl || !pluginDockListEl) return;
  pluginRefreshDock();
  pluginDockEl.hidden = false;
  void pluginDockEl.offsetWidth;
  pluginDockEl.classList.add('show');
}
function closePluginDock() {
  if (!pluginDockEl || pluginDockEl.hidden) return;
  pluginDockEl.classList.remove('show');
  setTimeout(function () {
    if (pluginDockEl && !pluginDockEl.classList.contains('show')) pluginDockEl.hidden = true;
  }, 240);
}
function openPluginMenu(pluginId) {
  if (!pluginMenuMaskEl || !pluginMenuBodyEl) return;
  var plugin = null;
  for (var i = 0; i < BUILTIN_PLUGINS.length; i++) {
    if (BUILTIN_PLUGINS[i].id === pluginId) { plugin = BUILTIN_PLUGINS[i]; break; }
  }
  if (pluginMenuTitleEl) pluginMenuTitleEl.textContent = plugin ? plugin.name : '插件菜单';
  var cmds = [];
  if (pluginRuntime.activeId === pluginId && pluginRuntime.window) cmds = pluginRuntime.commands || [];
  var html = '';
  cmds.forEach(function (cmd, idx) {
    html += '<button type="button" class="plugin-menu-item" data-plugin-cmd="' + idx + '">' + esc(cmd.name || ('菜单项 ' + (idx + 1))) + '</button>';
  });
  if (!html) html = '<div class="plugin-menu-empty">' + (pluginEnabled(pluginId) ? '插件尚未注册菜单项（或仍在加载中）' : '插件未启用') + '</div>';
  pluginMenuBodyEl.innerHTML = html;
  Array.prototype.forEach.call(pluginMenuBodyEl.querySelectorAll('[data-plugin-cmd]'), function (btn) {
    btn.addEventListener('click', function () {
      var idx = Number(btn.getAttribute('data-plugin-cmd'));
      var fn = cmds[idx] && cmds[idx].fn;
      closePluginMenu();
      if (typeof fn === 'function') {
        setTimeout(function () { try { fn(); } catch (e) {} }, 40);
      }
    });
  });
  pluginMenuMaskEl.hidden = false;
  void pluginMenuMaskEl.offsetWidth;
  pluginMenuMaskEl.classList.add('show');
}
function closePluginMenu() {
  if (!pluginMenuMaskEl || pluginMenuMaskEl.hidden) return false;
  pluginMenuMaskEl.classList.remove('show');
  setTimeout(function () {
    if (pluginMenuMaskEl && !pluginMenuMaskEl.classList.contains('show')) pluginMenuMaskEl.hidden = true;
  }, 240);
  return true;
}
if (pluginMenuCloseEl) pluginMenuCloseEl.addEventListener('click', function () { closePluginMenu(); });
if (pluginMenuMaskEl) pluginMenuMaskEl.addEventListener('click', function (e) {
  if (e.target === pluginMenuMaskEl) closePluginMenu();
});
if (pluginDockEl) {
  document.addEventListener('pointerdown', function (e) {
    if (pluginDockEl.hidden || !pluginDockEl.classList.contains('show')) return;
    if (pluginDockEl.contains(e.target)) return;
    if (bottomNav && bottomNav.contains(e.target)) return;
    closePluginDock();
  }, true);
}
/* 底部切换栏按住向右滑动呼出 / 向左滑动收起插件坞 */
(function bindDockSwipe() {
  if (!bottomNav) return;
  var startX = 0, startY = 0, tracking = false, swiped = false;
  bottomNav.addEventListener('touchstart', function (e) {
    if (!e.touches || e.touches.length !== 1) { tracking = false; return; }
    tracking = true; swiped = false;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  }, { passive: true });
  bottomNav.addEventListener('touchmove', function (e) {
    if (!tracking || !e.touches || e.touches.length !== 1) return;
    var dx = e.touches[0].clientX - startX;
    var dy = e.touches[0].clientY - startY;
    if (Math.abs(dy) > 55) { tracking = false; return; }
    if (Math.abs(dx) > 36) {
      tracking = false; swiped = true;
      if (dx > 0) openPluginDock(); else closePluginDock();
    }
  }, { passive: true });
  bottomNav.addEventListener('touchend', function () {
    tracking = false;
    if (swiped) setTimeout(function () { swiped = false; }, 60);
  }, { passive: true });
  bottomNav.addEventListener('click', function (e) {
    if (!swiped) return;
    e.preventDefault();
    e.stopPropagation();
    swiped = false;
  }, true);
})();
var pluginCodeCache = {};
var pluginDockEl = document.getElementById('pluginDock');
var pluginDockListEl = document.getElementById('pluginDockList');
var pluginMenuMaskEl = document.getElementById('pluginMenuMask');
var pluginMenuTitleEl = document.getElementById('pluginMenuTitle');
var pluginMenuBodyEl = document.getElementById('pluginMenuBody');
var pluginMenuCloseEl = document.getElementById('pluginMenuClose');
var pluginRuntime = {
  api: null, window: null, doc: null, location: null, history: null,
  loc: { path: '/', search: '', hash: '' },
  timerIds: [], timeoutIds: [], listeners: [], commands: [],
  topEntries: {}, videoActions: {},
  view: null, activeId: '', loading: false, token: 0
};
function pluginEnabled(id) {
  var st = pluginGetEntry(id);
  return st.installed !== false && !st.deleted && !!st.enabled;
}
function pluginEnsureHost() {
  if (window.BiliPluginHost) return window.BiliPluginHost;
  var host = {
    version: 1,
    _onOpen: [], _onClose: [], _onEvent: [], _onDestroy: [],
    onVideoOpen: function (fn) { if (typeof fn === 'function') this._onOpen.push(fn); },
    onVideoClose: function (fn) { if (typeof fn === 'function') this._onClose.push(fn); },
    onVideoEvent: function (fn) { if (typeof fn === 'function') this._onEvent.push(fn); },
    onDestroy: function (fn) { if (typeof fn === 'function') this._onDestroy.push(fn); },
    getVideoInfo: function () { return pluginRuntime.view ? Object.assign({}, pluginRuntime.view) : null; },
    getVideoEl: function () { return videoEl; },
    getOverlayRoot: function () { return videoOverlay; },
    mountLayer: function (el) {
      var root = document.getElementById('vpPluginLayer');
      if (!root) { root = document.createElement('div'); root.id = 'vpPluginLayer'; document.body.appendChild(root); }
      if (el) root.appendChild(el);
      return root;
    },
    showToast: showToast,
    registerTopEntry: function (entry) {
      if (!entry || !pluginRuntime.activeId) return;
      pluginRuntime.topEntries[pluginRuntime.activeId] = {
        pluginId: pluginRuntime.activeId,
        label: entry.label || '插件',
        title: entry.title || entry.label || '插件',
        icon: entry.icon || '',
        onClick: typeof entry.onClick === 'function' ? entry.onClick : null
      };
      renderPluginTopEntries();
    },
    clearTopEntry: function () {
      if (!pluginRuntime.activeId) return;
      delete pluginRuntime.topEntries[pluginRuntime.activeId];
      renderPluginTopEntries();
    },
    registerVideoAction: function (entry) {
      if (!entry || !pluginRuntime.activeId) return;
      pluginRuntime.videoActions[pluginRuntime.activeId + ':' + (entry.id || 'action')] = {
        pluginId: pluginRuntime.activeId,
        id: entry.id || 'action',
        label: entry.label || '插件',
        title: entry.title || entry.label || '插件',
        icon: entry.icon || '',
        order: Number(entry.order) || 0,
        onClick: typeof entry.onClick === 'function' ? entry.onClick : null,
        isActive: typeof entry.isActive === 'function' ? entry.isActive : null
      };
      renderPluginVideoActions();
    },
    clearVideoAction: function () {
      if (!pluginRuntime.activeId) return;
      Object.keys(pluginRuntime.videoActions).forEach(function (k) {
        if (k.indexOf(pluginRuntime.activeId + ':') === 0) delete pluginRuntime.videoActions[k];
      });
      renderPluginVideoActions();
    },
    refreshVideoActions: function () { renderPluginVideoActions(); },
    request: function (url, opts) { return fetch(url, opts || {}); },
    play: function () { if (videoEl.currentSrc && videoEl.paused) { var p = videoEl.play(); if (p && p.catch) p.catch(function () {}); } },
    pause: function () { if (videoEl.currentSrc && !videoEl.paused) videoEl.pause(); },
    seek: function (sec) { if (isFinite(sec)) { try { videoEl.currentTime = Number(sec); } catch (e) {} } },
    getTime: function () { return Number(videoEl.currentTime) || 0; },
    getDuration: function () { return Number(videoEl.duration) || 0; },
    setFullscreen: function (on) { setFullscreen(!!on); },
    isFullscreen: function () { return !!player.fullscreen; },
    storage: {
      get: function (key, def) {
        try {
          var raw = localStorage.getItem('bili_plugin_shared_' + key);
          if (raw === null) return def;
          var o = JSON.parse(raw);
          return (o && 'v' in o) ? o.v : def;
        } catch (e) { return def; }
      },
      set: function (key, value) {
        try { localStorage.setItem('bili_plugin_shared_' + key, JSON.stringify({ v: value })); } catch (e) {}
      },
      remove: function (key) { try { localStorage.removeItem('bili_plugin_shared_' + key); } catch (e) {} }
    }
  };
  window.BiliPluginHost = host;
  return host;
}
function pluginApplyFakeUrl(url) {
  var s = String(url || '');
  var m = s.match(/\/video\/(BV[0-9A-Za-z]+)/);
  if (!m) return;
  var pm = s.match(/[?&]p=(\d+)/);
  var p = pm ? Math.max(0, parseInt(pm[1], 10) - 1) : 0;
  pluginRuntime.loc.path = '/video/' + m[1];
  pluginRuntime.loc.search = pm ? '?p=' + (p + 1) : '';
  pluginRuntime.loc.hash = '';
  if (state.overlayOpen && state.currentBvid === m[1]) return;
  // 从插件列表/偏好点击视频：直接进入视频覆盖层，并收起插件面板
  try {
    var closeBtn = document.querySelector('#bili-force-drawer.active .drawer-close');
    if (closeBtn) closeBtn.click();
  } catch (e) {}
  if (!state.overlayOpen) {
    openVideoOverlay(m[1], null, '');
  } else {
    state.currentBvid = m[1];
    overlayScroll.scrollTop = 0;
    resetVideoPage();
    loadVideoPage(m[1]);
  }
}
function pluginSyncSyntheticDom(view, pages) {
  var old = document.getElementById('bili-plugin-pod-list');
  if (old) old.remove();
  var list = document.createElement('div');
  list.id = 'bili-plugin-pod-list';
  list.className = 'video-pod__list';
  list.style.display = 'none';
  var firstCid = (pages && pages[0] && pages[0].cid) ? pages[0].cid : view.cid;
  list.innerHTML = '<div class="pod-item" data-key="' + esc(String(firstCid || '')) + '"><span class="title-txt">' + esc(view.title || '') + '</span><span class="duration"></span></div>';
  var hostRoot = document.getElementById('vpPlayerWrap') || document.body;
  hostRoot.appendChild(list);
}
function pluginSetInitialState(view, pages) {
  if (!pluginRuntime.window) return;
  if (!view) {
    pluginRuntime.window.__INITIAL_STATE__ = { videoData: null };
    var oldList = document.getElementById('bili-plugin-pod-list');
    if (oldList) oldList.remove();
    return;
  }
  var bv = view.bvid || state.currentBvid || '';
  var pv = pages && pages.length ? pages : [{ cid: view.cid, page: 1, part: view.title || '', duration: Number(view.duration) || 0 }];
  pluginRuntime.window.__INITIAL_STATE__ = {
    videoData: {
      bvid: bv,
      aid: view.aid,
      cid: view.cid,
      title: view.title || '',
      duration: Number(view.duration) || 0,
      pages: pv,
      ugc_season: view.ugc_season || null
    }
  };
  pluginSyncSyntheticDom(view, pv);
}
function pluginMakeDocumentProxy() {
  var docVars = {};
  var listeners = [];
  pluginRuntime.listeners = listeners;
  return new Proxy(document, {
    get: function (t, p) {
      if (p === 'hidden') return 'hidden' in docVars ? docVars.hidden : false;
      if (p === 'visibilityState') return 'visibilityState' in docVars ? docVars.visibilityState : 'visible';
      if (p === 'addEventListener') {
        return function (type, fn, opts) {
          listeners.push([type, fn, opts]);
          return t.addEventListener(type, fn, opts);
        };
      }
      if (p === 'removeEventListener') {
        return function (type, fn, opts) {
          listeners = listeners.filter(function (x) { return !(x[0] === type && x[1] === fn); });
          pluginRuntime.listeners = listeners;
          return t.removeEventListener(type, fn, opts);
        };
      }
      var v = t[p];
      return typeof v === 'function' ? v.bind(t) : v;
    },
    set: function (t, p, v) {
      if (p === 'hidden' || p === 'visibilityState') { docVars[p] = v; return true; }
      t[p] = v;
      return true;
    },
    defineProperty: function (t, p, desc) {
      if (p === 'hidden' || p === 'visibilityState') {
        docVars[p] = desc && desc.get ? desc.get() : undefined;
        Object.defineProperty(docVars, p, {
          configurable: true,
          get: desc && desc.get ? desc.get : undefined,
          set: desc && desc.set ? desc.set : undefined
        });
        return true;
      }
      return Reflect.defineProperty(t, p, desc);
    }
  });
}
function pluginInject(plugin, code, view) {
  var host = pluginEnsureHost();
  pluginRuntime.activeId = plugin.id;
  pluginRuntime.commands = [];
  var hasVideo = !!(view && (view.bvid || state.currentBvid));
  var bv = (view && (view.bvid || state.currentBvid)) || state.currentBvid || '';
  pluginRuntime.loc = { path: hasVideo ? '/video/' + bv : '/', search: '', hash: '' };
  pluginRuntime.location = {
    get href() { return 'https://www.bilibili.com' + pluginRuntime.loc.path + pluginRuntime.loc.search + pluginRuntime.loc.hash; },
    set href(v) { pluginApplyFakeUrl(v); },
    get pathname() { return pluginRuntime.loc.path; },
    get search() { return pluginRuntime.loc.search; },
    get hash() { return pluginRuntime.loc.hash; },
    get origin() { return 'https://www.bilibili.com'; },
    get host() { return 'www.bilibili.com'; },
    get hostname() { return 'www.bilibili.com'; },
    get protocol() { return 'https:'; },
    toString: function () { return this.href; }
  };
  var fakeHistory = {
    pushState: function (s, t, url) { if (url) pluginApplyFakeUrl(url); },
    replaceState: function (s, t, url) { if (url) pluginApplyFakeUrl(url); },
    back: function () {}, forward: function () {}, go: function () {}
  };
  pluginRuntime.history = fakeHistory;
  var pluginWindow = new EventTarget();
  pluginRuntime.window = pluginWindow;
  pluginWindow.self = pluginWindow;
  pluginWindow.document = null; // filled after doc proxy
  pluginWindow.location = pluginRuntime.location;
  pluginWindow.history = fakeHistory;
  pluginWindow.localStorage = localStorage;
  pluginWindow.sessionStorage = sessionStorage;
  pluginWindow.fetch = window.fetch.bind(window);
  pluginWindow.name = '';
  pluginWindow.BiliPluginHost = host;
  pluginWindow.getComputedStyle = window.getComputedStyle.bind(window);
  pluginWindow.setInterval = pluginSetInterval;
  pluginWindow.clearInterval = pluginClearInterval;
  pluginWindow.setTimeout = pluginSetTimeout;
  pluginWindow.clearTimeout = pluginClearTimeout;
  Object.defineProperty(pluginWindow, 'innerWidth', { get: function () { return window.innerWidth; } });
  Object.defineProperty(pluginWindow, 'innerHeight', { get: function () { return window.innerHeight; } });
  var docProxy = pluginMakeDocumentProxy();
  pluginRuntime.doc = docProxy;
  pluginWindow.document = docProxy;
  pluginSetInitialState(view, view && view.pages);
  var gmPrefix = 'bili_plugin_' + plugin.id + '_';
  function gmGet(key, def) {
    try {
      var raw = localStorage.getItem(gmPrefix + key);
      if (raw === null) return def;
      var o = JSON.parse(raw);
      return (o && 'v' in o) ? o.v : def;
    } catch (e) { return def; }
  }
  function gmSet(key, value) {
    try { localStorage.setItem(gmPrefix + key, JSON.stringify({ v: value })); } catch (e) {}
  }
  function gmDelete(key) {
    try { localStorage.removeItem(gmPrefix + key); } catch (e) {}
  }
  function hostSeed(obj) {
    if (!obj || typeof obj !== 'object') return;
    Object.keys(obj).forEach(function (k) {
      try {
        if (localStorage.getItem(gmPrefix + k) === null) {
          localStorage.setItem(gmPrefix + k, JSON.stringify({ v: obj[k] }));
        }
      } catch (e) {}
    });
  }
  function gmRegister(name, fn) {
    pluginRuntime.commands.push({ name: name, fn: fn });
    return pluginRuntime.commands.length;
  }
  function gmNotify(opt) {
    try { showToast((opt && (opt.text || opt.title)) || ''); } catch (e) {}
  }
  function FakeStorage() {}
  FakeStorage.prototype.getItem = function () { return null; };
  FakeStorage.prototype.setItem = function () {};
  FakeStorage.prototype.removeItem = function () {};
  var patched = code
    .replace(/#bilibili-player/g, '#vpPlayerWrap')
    .replace(/\.bpx-player-video-wrap/g, '#vpPlayerInner')
    .replace(/h1\.video-title/g, '#vpTitle')
    .replace(/\.video-info-container h1/g, '#vpTitle');
  var runner = new Function(
    'window', 'document', 'location', 'history', 'localStorage', 'sessionStorage', 'Storage', 'indexedDB',
    'fetch', 'XMLHttpRequest', 'Response', 'SourceBuffer', 'unsafeWindow',
    'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_registerMenuCommand', 'GM_notification',
    'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame',
    '__BILI_HOST_SEED__',
    patched
  );
  var realFetch = window.fetch.bind(window);
  var realXHR = window.XMLHttpRequest;
  var realResponse = window.Response;
  var realSourceBuffer = window.SourceBuffer;
  runner(
    pluginWindow, docProxy, pluginRuntime.location, fakeHistory, localStorage, sessionStorage, FakeStorage, indexedDB,
    realFetch, realXHR, realResponse, realSourceBuffer, pluginWindow,
    gmGet, gmSet, gmDelete, gmRegister, gmNotify,
    pluginSetInterval, pluginClearInterval, pluginSetTimeout, pluginClearTimeout,
    window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window),
    hostSeed
  );
  try {
    if (host && host._onOpen) host._onOpen.forEach(function (fn) { try { fn(host.getVideoInfo()); } catch (e) {} });
  } catch (e) {}
  renderPluginVideoActions();
}
function pluginSetInterval(fn, ms) {
  var id = window.setInterval(fn, ms);
  pluginRuntime.timerIds.push(id);
  return id;
}
function pluginClearInterval(id) {
  try { window.clearInterval(id); } catch (e) {}
}
function pluginSetTimeout(fn, ms) {
  var id = window.setTimeout(function () {
    pluginRuntime.timeoutIds = pluginRuntime.timeoutIds.filter(function (x) { return x !== id; });
    try { fn(); } catch (e) {}
  }, ms);
  pluginRuntime.timeoutIds.push(id);
  return id;
}
function pluginClearTimeout(id) {
  try { window.clearTimeout(id); } catch (e) {}
}
function pluginDispose() {
  pluginRuntime.token += 1;
  try { closePluginMenu(); closePluginDock(); } catch (e) {}
  pluginRuntime.timerIds.forEach(function (id) { try { window.clearInterval(id); } catch (e) {} });
  pluginRuntime.timeoutIds.forEach(function (id) { try { window.clearTimeout(id); } catch (e) {} });
  pluginRuntime.listeners.forEach(function (x) {
    try { document.removeEventListener(x[0], x[1], x[2]); } catch (e) {}
  });
  try {
    if (window.BiliPluginHost && pluginRuntime.window) {
      // destroy hooks
      var host = window.BiliPluginHost;
      if (host._onDestroy) host._onDestroy.forEach(function (fn) { try { fn(); } catch (e) {} });
    }
  } catch (e) {}
  try {
    Array.prototype.forEach.call(document.querySelectorAll('[id^="bili-force"], #bili-prefer-pop, #__bili_list_beauty_signal, #bili-plugin-pod-list, #bili-force-drawer-styles, .bili-title-star'), function (el) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
  } catch (e) {}
  pluginRuntime.window = null;
  pluginRuntime.doc = null;
  pluginRuntime.view = null;
  pluginRuntime.activeId = '';
  pluginRuntime.timerIds = [];
  pluginRuntime.timeoutIds = [];
  pluginRuntime.listeners = [];
  pluginRuntime.loading = false;
  pluginRuntime.topEntries = {};
  pluginRuntime.videoActions = {};
  renderPluginTopEntries();
  renderPluginVideoActions();
}
function pluginLoadSource(plugin) {
  if (pluginCodeCache[plugin.id]) return Promise.resolve(pluginCodeCache[plugin.id]);
  if (plugin.external) {
    try {
      if (window.AndroidBridge && window.AndroidBridge.readExternalPlugin) {
        var fn = String(plugin.file || '').replace(/^ext:/, '');
        var txt = window.AndroidBridge.readExternalPlugin(fn);
        if (txt) { pluginCodeCache[plugin.id] = txt; return Promise.resolve(txt); }
      }
    } catch (e) {}
    return Promise.reject(new Error('插件文件读取失败'));
  }
  try {
    if (window.AndroidBridge && window.AndroidBridge.readAsset) {
      var assetTxt = window.AndroidBridge.readAsset(plugin.file);
      if (assetTxt) { pluginCodeCache[plugin.id] = assetTxt; return Promise.resolve(assetTxt); }
    }
  } catch (e) {}
  return fetch(plugin.file).then(function (r) { return r.text(); }).then(function (t) {
    pluginCodeCache[plugin.id] = t;
    return t;
  });
}
function pluginNotifyLocationChange() {
  try {
    if (pluginRuntime.window) pluginRuntime.window.dispatchEvent(new PopStateEvent('popstate'));
  } catch (e) {}
}
function pluginStart(plugin, view) {
  if (!plugin || pluginRuntime.window || pluginRuntime.loading) return;
  pluginRuntime.loading = true;
  var token = ++pluginRuntime.token;
  pluginLoadSource(plugin).then(function (code) {
    if (token !== pluginRuntime.token || !pluginEnabled(plugin.id)) {
      pluginRuntime.loading = false;
      return;
    }
    pluginRuntime.loading = false;
    try {
      pluginInject(plugin, code, view);
    } catch (e) {
      console.warn('插件加载失败', e);
      try { showToast('插件加载失败：' + (e && e.message || e)); } catch (err) {}
    }
  }).catch(function () {
    pluginRuntime.loading = false;
  });
}
function pluginInitGlobal() {
  pluginRefreshCatalog();
  pluginRuntime.loc = { path: '/', search: '', hash: '' };
  pluginRuntime.view = null;
  var plugin = null;
  for (var i = 0; i < BUILTIN_PLUGINS.length; i++) {
    if (pluginEnabled(BUILTIN_PLUGINS[i].id)) { plugin = BUILTIN_PLUGINS[i]; break; }
  }
  if (plugin) pluginStart(plugin, state.overlayOpen ? state.videoData : null);
  applyPluginHomeCapsule();
}
function pluginUpdateNoVideo() {
  pluginRuntime.view = null;
  pluginRuntime.loc = { path: '/', search: '', hash: '' };
  if (pluginRuntime.window) {
    pluginSetInitialState(null, null);
    pluginNotifyLocationChange();
  }
}
function pluginUpdateVideo(view) {
  if (!view) return;
  var bv = view.bvid || state.currentBvid || '';
  var pages = (view.pages && view.pages.length) ? view.pages : [{ cid: view.cid, page: 1, part: view.title || '', duration: Number(view.duration) || 0 }];
  var cid = view.cid;
  pluginRuntime.view = {
    bvid: bv, aid: view.aid, cid: cid, title: view.title || '',
    up: (view.owner && view.owner.name) || '', pic: httpsUrl(view.pic || ''),
    duration: Number(view.duration) || 0
  };
  pluginRuntime.loc = { path: '/video/' + bv, search: '', hash: '' };
  if (pluginRuntime.window) {
    pluginSetInitialState(view, pages);
    pluginSyncSyntheticDom(view, pages);
    // 让插件脚本立刻感知地址切换并重置
    pluginNotifyLocationChange();
    renderPluginVideoActions();
    return;
  }
  var plugin = null;
  for (var i = 0; i < BUILTIN_PLUGINS.length; i++) {
    if (pluginEnabled(BUILTIN_PLUGINS[i].id)) { plugin = BUILTIN_PLUGINS[i]; break; }
  }
  if (plugin) pluginStart(plugin, view);
}

var MAT_PARAM_LABELS = [
  ['feather', '羽化'], ['frost', '磨砂'], ['dim', '暗淡'],
  ['edge', '边缘高亮'], ['refract', '局部放大扭曲']
];
function materialParamHtml() {
  if (typeof matEnsureParams === 'function') matEnsureParams();
  else return '';
  var p = settings.materialParams[settings.glassMaterial];
  var rows = '';
  for (var i = 0; i < MAT_PARAM_LABELS.length; i++) {
    var k = MAT_PARAM_LABELS[i][0], label = MAT_PARAM_LABELS[i][1];
    rows += '<div class="setting-range-row"><span>' + label + '</span>' +
      '<input type="range" class="mat-param-input" data-key="' + k + '" min="0" max="100" step="1" value="' + p[k] + '">' +
      '<em class="mat-param-val" data-key="' + k + '">' + p[k] + '</em></div>';
  }
  rows += '<div class="mat-preview" aria-hidden="true">' +
    '<div class="mat-preview-card">卡片</div>' +
    '<div class="mat-preview-float">悬浮面板</div>' +
    '<div class="mat-preview-reply">评论</div>' +
    '</div>' +
    '<div class="nick-setting-row"><button type="button" class="nick-setting-btn" id="matResetBtn">恢复当前材质默认参数</button></div>' +
    '<div class="setting-tip">毛玻璃重透明与折射，亚克力重细腻磨砂，云母重沉稳底色（采样页面背景）；三种材质参数互相独立保存</div>';
  return rows;
}
function syncMaterialParamInputs() {
  if (typeof matEnsureParams !== 'function') return;
  matEnsureParams();
  var p = settings.materialParams[settings.glassMaterial];
  Array.prototype.forEach.call(document.querySelectorAll('.mat-param-input'), function (inp) {
    var k = inp.getAttribute('data-key');
    inp.value = p[k];
    var em = document.querySelector('.mat-param-val[data-key="' + k + '"]');
    if (em) em.textContent = String(p[k]);
  });
}
var SETTINGS_FOLDERS_KEY = 'bili_settings_folders_v1';
function settingsFoldersState() {
  try {
    var raw = JSON.parse(localStorage.getItem(SETTINGS_FOLDERS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) { return {}; }
}
function settingsFolderOpen(id) {
  var st = settingsFoldersState();
  if (Object.prototype.hasOwnProperty.call(st, id)) return !!st[id];
  return id === 'account';
}
function settingsFolderSetOpen(id, open) {
  var st = settingsFoldersState();
  st[id] = !!open;
  try { localStorage.setItem(SETTINGS_FOLDERS_KEY, JSON.stringify(st)); } catch (e) {}
}
function settingsFolderHtml(id, title, desc, body) {
  var open = settingsFolderOpen(id);
  return '<section class="settings-folder' + (open ? ' open' : '') + '" data-settings-folder="' + id + '">' +
    '<button type="button" class="settings-folder-head" aria-expanded="' + (open ? 'true' : 'false') + '">' +
      '<span class="settings-folder-head-main">' +
        '<span class="settings-folder-title">' + esc(title) + '</span>' +
        '<span class="settings-folder-desc">' + esc(desc || '') + '</span>' +
      '</span>' +
      '<span class="settings-folder-arrow" aria-hidden="true">›</span>' +
    '</button>' +
    '<div class="settings-folder-body"><div class="settings-card">' + body + '</div></div>' +
  '</section>';
}
function settingsCardHtml() {
  var loggedIn = !!(typeof state !== 'undefined' && state.userInfo);
  var accountBody;
  if (loggedIn) {
    var u = state.userInfo;
    accountBody =
      '<div class="setting-row">' +
        '<div class="setting-label">当前账号</div>' +
        '<div class="setting-tip" id="accountCurrentInfo" style="margin-top:4px">' + esc(u.uname || '') + (u.mid ? ' · UID ' + esc(String(u.mid)) : '') + '</div>' +
      '</div>';
  } else {
    accountBody =
      '<div class="setting-row">' +
        '<button type="button" class="profile-action primary" id="accountLoginBtn" style="width:100%">手机号验证码 / 扫码登录</button>' +
        '<div class="setting-tip">手机号验证码登录直接调用 B站官方接口；如遇风控可改用扫码登录</div>' +
      '</div>';
  }

  var interactBody =
    '<div class="setting-row">' +
      '<div class="setting-label">评论排序（二选一）</div>' +
      '<div class="segmented" id="commentOrderSetting">' +
        '<button class="seg-btn" data-order="time">时间顺序优先</button>' +
        '<button class="seg-btn" data-order="tree">关联顺序优先</button>' +
      '</div>' +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">置顶我发布的评论（持久化记录 BV）</div>' +
      settingsSegHtml('pinOwnComments', settings.pinOwnComments === 'off' ? 'off' : 'on', [['on', '开启'], ['off', '关闭']]) +
      '<div class="setting-label" style="margin-top:2px">检测我的评论/回复的新回复与点赞</div>' +
      settingsSegHtml('notifyOwnActivity', settings.notifyOwnActivity === 'off' ? 'off' : 'on', [['on', '开启'], ['off', '关闭']]) +
      '<div class="setting-label" style="margin-top:2px">检测关注 UP 主更新视频与开播</div>' +
      settingsSegHtml('notifyFollowUpdates', settings.notifyFollowUpdates === 'off' ? 'off' : 'on', [['on', '开启'], ['off', '关闭']]) +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">消息已读后不再高亮铃铛</div>' +
      settingsSegHtml('msgReadNoHighlight', settings.msgReadNoHighlight === 'off' ? 'off' : 'on', [['on', '开启'], ['off', '关闭']]) +
      '<div class="setting-label" style="margin-top:2px">进入消息分栏自动标为已读</div>' +
      settingsSegHtml('msgAutoReadTab', settings.msgAutoReadTab === 'off' ? 'off' : 'on', [['on', '开启'], ['off', '关闭']]) +
    '</div>';

  var appearanceBody =
    '<div class="setting-row">' +
      '<div class="setting-label">主题（更多主题）</div>' +
      settingsSegHtml('theme', settings.theme || 'light', [['light', '浅色'], ['dark', '深色'], ['bluewhite', '蓝白'], ['deepblue', '深蓝'], ['matcha', '抹茶']]) +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">昵称美化</div>' +
      settingsSegHtml('nickEffect', settings.nickEffect || 'off', [['off', '关闭'], ['rainbow', '彩虹流光'], ['mono', '单色流光'], ['glow', '荧光脉动']]) +
      '<div class="setting-range-row"><span>颜色</span><input type="color" id="nickColorInput" value="' + esc(settings.nickColor || '#FF69B4') + '"><span>速度</span><input type="range" id="nickSpeedInput" min="1" max="10" step="1" value="' + esc(settings.nickSpeed || 5) + '"><em id="nickSpeedVal">' + esc(settings.nickSpeed || 5) + '</em></div>' +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">自定义昵称布局（仅客户端显示，不改动官方昵称）</div>' +
      '<div class="nick-setting-row">' +
        '<span class="nick-setting-state" id="nickLayoutState">已关闭</span>' +
        '<button type="button" class="nick-setting-btn" id="nickLayoutToggleBtn">启用</button>' +
        '<button type="button" class="nick-setting-btn primary" id="nickLayoutEditBtn">编辑布局</button>' +
      '</div>' +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">开屏图片替换</div>' +
      '<div class="splash-setting-row">' +
        '<div id="splashPreviewBox" class="splash-preview-box"><img id="splashPreview" class="splash-preview" alt=""><div id="splashPreviewMask" class="splash-preview-mask" aria-hidden="true"></div><div id="splashPreviewLogo" class="splash-preview-logo">哔哩哔哩</div></div>' +
        '<div class="splash-setting-actions"><button type="button" id="splashChooseBtn">选择图片</button><button type="button" id="splashClearBtn">恢复默认</button></div>' +
      '</div>' +
      '<input type="file" id="splashFileInput" accept="image/*" hidden>' +
      '<div class="splash-adjust">' +
        '<div class="setting-label">开屏显示方式</div>' +
        settingsSegHtml('splashFit', settings.splashFit === 'contain' ? 'contain' : 'cover', [['cover', '全屏覆盖'], ['contain', '完整显示']]) +
        '<div class="setting-range-row"><span>缩放</span><input type="range" id="splashScaleInput" min="100" max="220" step="1" value="' + esc(settings.splashScale || 100) + '"><em id="splashScaleVal">' + ((Number(settings.splashScale) || 100) / 100).toFixed(2) + '×</em></div>' +
        '<div class="setting-range-row"><span>水平</span><input type="range" id="splashPosXInput" min="0" max="100" step="1" value="' + esc(settings.splashPosX != null ? settings.splashPosX : 50) + '"><em id="splashPosXVal">' + esc(settings.splashPosX != null ? settings.splashPosX : 50) + '%</em></div>' +
        '<div class="setting-range-row"><span>垂直</span><input type="range" id="splashPosYInput" min="0" max="100" step="1" value="' + esc(settings.splashPosY != null ? settings.splashPosY : 50) + '"><em id="splashPosYVal">' + esc(settings.splashPosY != null ? settings.splashPosY : 50) + '%</em></div>' +
        '<div class="setting-label" style="margin-top:6px">LOGO 位置（可直接在预览框里拖动 LOGO）</div>' +
        '<div class="setting-range-row"><span>水平</span><input type="range" id="splashLogoXInput" min="0" max="100" step="1" value="' + esc(settings.splashLogoX != null ? settings.splashLogoX : 50) + '"><em id="splashLogoXVal">' + esc(settings.splashLogoX != null ? settings.splashLogoX : 50) + '%</em></div>' +
        '<div class="setting-range-row"><span>垂直</span><input type="range" id="splashLogoYInput" min="0" max="100" step="1" value="' + esc(settings.splashLogoY != null ? settings.splashLogoY : 50) + '"><em id="splashLogoYVal">' + esc(settings.splashLogoY != null ? settings.splashLogoY : 50) + '%</em></div>' +
        '<div class="setting-label" style="margin-top:6px">开屏磨砂玻璃遮罩</div>' +
        settingsSegHtml('splashMask', settings.splashMask === 'on' ? 'on' : 'off', [['off', '关闭'], ['on', '开启']]) +
        '<div class="setting-range-row"><span>磨砂</span><input type="range" id="splashFrostInput" min="0" max="100" step="1" value="' + esc(settings.splashFrost != null ? settings.splashFrost : 35) + '"><em id="splashFrostVal">' + esc(settings.splashFrost != null ? settings.splashFrost : 35) + '%</em></div>' +
        '<div class="setting-range-row"><span>暗淡</span><input type="range" id="splashDimInput" min="0" max="80" step="1" value="' + esc(settings.splashDim != null ? settings.splashDim : 25) + '"><em id="splashDimVal">' + esc(settings.splashDim != null ? settings.splashDim : 25) + '%</em></div>' +
        '<div class="setting-label" style="margin-top:6px">开屏结束动画</div>' +
        settingsSegHtml('splashExit', settings.splashExit || 'fade', [['none', '直接消失'], ['fade', '渐隐'], ['up', '向上飞走'], ['down', '向下飞走']]) +
      '</div>' +
      '<div class="setting-tip">预览框按当前手机屏幕比例模拟真实显示效果；拖动图片调整显示范围，拖动 LOGO 调整 LOGO 位置；下次启动生效</div>' +
    '</div>';

  var materialBody =
    '<div class="setting-row">' +
      '<div class="setting-label">视频氛围光（全局：视频帧模糊背景 + 半透明磨砂）</div>' +
      settingsSegHtml('ambient', settings.ambient === 'off' ? 'off' : 'on', [['off', '无'], ['on', '全局']]) +
      '<div class="setting-label" style="margin-top:2px">氛围光刷新帧率（仅播放中抽帧，性能可调）</div>' +
      settingsSegHtml('ambientFps', String(settings.ambientFps || 10), [['10', '10 帧'], ['25', '25 帧'], ['32', '32 帧']]) +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">全局材质（毛玻璃 / 亚克力 / 云母）</div>' +
      settingsSegHtml('glassMaterial', settings.glassMaterial || 'acrylic', [['glass', '毛玻璃'], ['acrylic', '亚克力'], ['mica', '云母']]) +
      '<div class="setting-label" style="margin-top:2px">性能档位（off 关闭动态质感 / light 轻量 / full 全量）</div>' +
      settingsSegHtml('glass', settings.glass || 'off', [['off', '关闭'], ['light', '轻量'], ['full', '全局']]) +
      '<div class="setting-label" style="margin-top:6px">材质参数（每种材质独立保存）</div>' +
      materialParamHtml() +
    '</div>';

  var backgroundBody =
    '<div class="setting-row" id="pageBgSettings">' + pageBgRowsHtml() + '</div>';

  var generalBody =
    '<div class="setting-row">' +
      '<div class="setting-label">语言（全局界面文字）</div>' +
      settingsSegHtml('language', settings.language || 'zh', [['zh', '中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어']]) +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">个人主页 UID（隐藏后不在主页显示）</div>' +
      settingsSegHtml('hideUid', settings.hideUid === 'on' ? 'on' : 'off', [['off', '显示'], ['on', '隐藏']]) +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">储存空间</div>' +
      '<div class="storage-row"><span id="storageUsageText">计算中…</span><button type="button" id="storageRefreshBtn">刷新</button><button type="button" id="storageClearBtn">清理缓存</button></div>' +
    '</div>' +
    '<div class="setting-row" style="margin-top:12px">' +
      '<div class="setting-label">媒体代理状态（调试）</div>' +
      '<div class="setting-tip" id="mediaProxyStatsText">暂无数据</div>' +
    '</div>';

  var pluginBody =
    '<div class="setting-row" id="pluginSettings">' + pluginRowsHtml() + '</div>' +
    '<div class="nick-setting-row" style="margin-top:6px"><button type="button" class="nick-setting-btn" id="pluginRefreshBtn">刷新插件</button></div>' +
    '<div class="setting-tip">安装包不内置插件：把 .js 插件放到 /Android/data/com.example.biliclient/files/plugins/（可用 adb push）后点刷新</div>';

  var aboutBody = (typeof updateSettingsSectionHtml === 'function' ? updateSettingsSectionHtml() : '<div class="setting-tip">暂无更新信息</div>');

  var logoutHtml = loggedIn
    ? '<div class="settings-logout-wrap">' +
        '<button type="button" class="settings-logout-btn" id="settingsLogoutBtn">退出登录</button>' +
      '</div>'
    : '';

  return settingsFolderHtml('account', '账号与登录', loggedIn ? '当前登录账号' : '手机号验证码 / 扫码登录', accountBody) +
    settingsFolderHtml('interact', '互动与消息', '评论排序、置顶、评论与关注动态检测', interactBody) +
    settingsFolderHtml('appearance', '外观与主题', '主题、昵称美化、自定义布局、开屏图', appearanceBody) +
    settingsFolderHtml('material', '材质与氛围光', '氛围光帧率、毛玻璃 / 亚克力 / 云母参数', materialBody) +
    settingsFolderHtml('background', '页面背景', '首页 / 直播 / 个人 / 搜索页独立背景', backgroundBody) +
    settingsFolderHtml('general', '通用与存储', '语言、UID 隐藏、缓存与媒体代理', generalBody) +
    settingsFolderHtml('plugins', '插件', '外置插件管理与刷新', pluginBody) +
    settingsFolderHtml('about', '关于与更新', '版本信息、蓝奏云更新检测', aboutBody) +
    logoutHtml;
}
function bindSettings() {
  Array.prototype.forEach.call(document.querySelectorAll('.settings-folder-head'), function (head) {
    head.addEventListener('click', function () {
      var folder = head.closest ? head.closest('.settings-folder') : null;
      if (!folder) return;
      var id = folder.getAttribute('data-settings-folder') || '';
      var open = !folder.classList.contains('open');
      folder.classList.toggle('open', open);
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (id) settingsFolderSetOpen(id, open);
    });
  });
  var seg = document.getElementById('commentOrderSetting');
  if (seg) {
    Array.prototype.forEach.call(seg.querySelectorAll('.seg-btn'), function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-order') === settings.commentOrder);
      btn.addEventListener('click', function () {
        settings.commentOrder = btn.getAttribute('data-order');
        saveSettings();
        Array.prototype.forEach.call(seg.querySelectorAll('.seg-btn'), function (b) {
          b.classList.toggle('active', b === btn);
        });
        if (typeof applyCommentOrderSetting === 'function') applyCommentOrderSetting();
        showToast('评论排序：' + (settings.commentOrder === 'tree' ? '关联顺序优先' : '时间顺序优先'));
      });
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-setting-group]'), function (groupEl) {
    var key = groupEl.getAttribute('data-setting-group');
    Array.prototype.forEach.call(groupEl.querySelectorAll('.seg-btn'), function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-val') === String(settings[key]));
      btn.addEventListener('click', function () {
        var val = btn.getAttribute('data-val');
        settings[key] = key === 'ambientFps' ? Number(val) : val;
        saveSettings();
        Array.prototype.forEach.call(groupEl.querySelectorAll('.seg-btn'), function (b) {
          b.classList.toggle('active', b === btn);
        });
        if (key === 'language') {
          applyLanguage(settings.language);
        }
        if (key === 'splashFit' || key === 'splashMask') {
          applySplashStyle();
        }
        if (key === 'theme') {
          applyTheme(settings.theme, true);
        }
        if (key === 'hideUid' && state.activeTab === 'profile' && typeof renderProfile === 'function') {
          renderProfile();
        }
        applyVisualSettings();
        if (key === 'ambient' || key === 'ambientFps') {
          if (typeof ambientSync === 'function') ambientSync();
        }
        if (key === 'glassMaterial' || key === 'glass') {
          syncMaterialParamInputs();
        }
        if (typeof onActivitySettingChanged === 'function') onActivitySettingChanged(key);
      });
    });
  });
  var colorInput = document.getElementById('nickColorInput');
  if (colorInput) {
    colorInput.addEventListener('input', function () {
      settings.nickColor = colorInput.value || '#FF69B4';
      saveSettings();
      applyVisualSettings();
    });
  }
  var speedInput = document.getElementById('nickSpeedInput');
  if (speedInput) {
    speedInput.addEventListener('input', function () {
      settings.nickSpeed = Math.max(1, Math.min(10, Number(speedInput.value) || 5));
      var lbl = document.getElementById('nickSpeedVal');
      if (lbl) lbl.textContent = String(settings.nickSpeed);
      saveSettings();
      applyVisualSettings();
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.mat-param-input'), function (inp) {
    inp.addEventListener('input', function () {
      var k = inp.getAttribute('data-key');
      var v = Math.max(0, Math.min(100, Number(inp.value) || 0));
      if (typeof matEnsureParams !== 'function') return;
      matEnsureParams();
      settings.materialParams[settings.glassMaterial][k] = v;
      saveSettings();
      if (typeof applyMaterial === 'function') applyMaterial();
      var em = document.querySelector('.mat-param-val[data-key="' + k + '"]');
      if (em) em.textContent = String(v);
    });
  });
  var matResetBtn = document.getElementById('matResetBtn');
  if (matResetBtn) {
    matResetBtn.addEventListener('click', function () {
      if (typeof matEnsureParams !== 'function') return;
      delete settings.materialParams[settings.glassMaterial];
      saveSettings();
      if (typeof applyMaterial === 'function') applyMaterial();
      syncMaterialParamInputs();
      showToast('已恢复 ' + ({ glass: '毛玻璃', acrylic: '亚克力', mica: '云母' }[settings.glassMaterial] || '材质') + '默认参数');
    });
  }
  var accountLoginBtn = document.getElementById('accountLoginBtn');
  if (accountLoginBtn) {
    accountLoginBtn.addEventListener('click', function () {
      if (window.AndroidBridge && window.AndroidBridge.openLogin) window.AndroidBridge.openLogin();
    });
  }
  var settingsLogoutBtn = document.getElementById('settingsLogoutBtn');
  if (settingsLogoutBtn) {
    settingsLogoutBtn.addEventListener('click', function () {
      if (window.AndroidBridge && window.AndroidBridge.requestLogout) window.AndroidBridge.requestLogout();
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-bg-edit]'), function (btn) {
    btn.addEventListener('click', function () { openBgEditor(btn.getAttribute('data-bg-edit')); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-bg-clear]'), function (btn) {
    btn.addEventListener('click', function () { clearPageBg(btn.getAttribute('data-bg-clear')); });
  });
  var nickLayoutEdit = document.getElementById('nickLayoutEditBtn');
  if (nickLayoutEdit) nickLayoutEdit.addEventListener('click', openNickLayoutEditor);
  var nickLayoutToggle = document.getElementById('nickLayoutToggleBtn');
  if (nickLayoutToggle) nickLayoutToggle.addEventListener('click', toggleNickLayoutEnabled);
  Array.prototype.forEach.call(document.querySelectorAll('[data-plugin-toggle]'), function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-plugin-toggle');
      if (!id) return;
      var st = pluginGetEntry(id);
      st.enabled = !st.enabled;
      st.installed = true;
      st.deleted = false;
      pluginSaveState();
      btn.classList.toggle('on', st.enabled);
      btn.setAttribute('aria-checked', st.enabled ? 'true' : 'false');
      if (!st.enabled) pluginDispose();
      else {
        pluginInitGlobal();
        if (state.overlayOpen && state.videoData) pluginUpdateVideo(state.videoData);
      }
      applyPluginHomeCapsule();
      showToast(st.enabled ? '插件已启用' : '插件已停用');
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-plugin-delete]'), function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-plugin-delete');
      if (!id) return;
      var st = pluginGetEntry(id);
      st.enabled = false;
      st.installed = false;
      st.deleted = true;
      pluginSaveState();
      pluginDispose();
      var row = btn.closest ? btn.closest('.plugin-row') : btn.parentNode;
      if (row && row.parentNode) row.parentNode.removeChild(row);
      var wrap = document.getElementById('pluginSettings');
      if (wrap && !wrap.querySelector('.plugin-row')) wrap.innerHTML = '<div class="p-empty" style="padding:10px 0">暂无插件</div>';
      showToast('插件已删除');
    });
  });
  var pluginRefreshBtn = document.getElementById('pluginRefreshBtn');
  if (pluginRefreshBtn) pluginRefreshBtn.addEventListener('click', function () {
    pluginCodeCache = {};
    pluginRefreshCatalog();
    pluginRefreshRowsUi();
    var hasEnabled = BUILTIN_PLUGINS.some(function (p) { var st = pluginState[p.id]; return st && st.enabled && !st.deleted; });
    if (hasEnabled) {
      pluginDispose();
      pluginInitGlobal();
      if (state.overlayOpen && state.videoData) pluginUpdateVideo(state.videoData);
    }
    showToast('插件列表已刷新');
  });
  var storageRefreshBtn = document.getElementById('storageRefreshBtn');
  if (storageRefreshBtn) storageRefreshBtn.addEventListener('click', refreshStorageSummary);
  var storageClearBtn = document.getElementById('storageClearBtn');
  if (storageClearBtn) storageClearBtn.addEventListener('click', clearStorageCache);
  var splashChooseBtn = document.getElementById('splashChooseBtn');
  var splashFileInput = document.getElementById('splashFileInput');
  if (splashChooseBtn && splashFileInput) {
    splashChooseBtn.addEventListener('click', function () { splashFileInput.value = ''; splashFileInput.click(); });
    splashFileInput.addEventListener('change', handleSplashFileChange);
  }
  var splashClearBtn = document.getElementById('splashClearBtn');
  if (splashClearBtn) splashClearBtn.addEventListener('click', function () {
    try { localStorage.removeItem(SPLASH_IMAGE_KEY); } catch (e) {}
    if (typeof syncNativeSplashImage === 'function') syncNativeSplashImage('');
    refreshSplashSettingUI();
    applySplashImage();
    showToast('已恢复默认开屏图片');
  });
  bindSplashAdjustInputs();
  bindSplashPreviewDrag();
  applySplashPreviewAspect();
  refreshStorageSummary();
  refreshSplashSettingUI();
  refreshNickLayoutSettingUI();
}
function applySplashPreviewAspect() {
  var vw = Math.max(1, window.innerWidth || 412);
  var vh = Math.max(1, window.innerHeight || 818);
  var w = 132;
  var h = Math.round(w * vh / vw);
  h = Math.max(70, Math.min(340, h));
  var boxEl = document.getElementById('splashPreviewBox');
  if (boxEl) { boxEl.style.width = w + 'px'; boxEl.style.height = h + 'px'; }
}
function syncSplashInputs() {
  var scale = document.getElementById('splashScaleInput');
  if (scale) scale.value = String(Math.max(100, Math.min(220, Number(settings.splashScale) || 100)));
  var lbl = document.getElementById('splashScaleVal');
  if (lbl) lbl.textContent = ((Math.max(100, Math.min(220, Number(settings.splashScale) || 100))) / 100).toFixed(2) + '×';
  var px = document.getElementById('splashPosXInput');
  if (px) px.value = String(settings.splashPosX != null ? settings.splashPosX : 50);
  var lpx = document.getElementById('splashPosXVal');
  if (lpx) lpx.textContent = (settings.splashPosX != null ? settings.splashPosX : 50) + '%';
  var py = document.getElementById('splashPosYInput');
  if (py) py.value = String(settings.splashPosY != null ? settings.splashPosY : 50);
  var lpy = document.getElementById('splashPosYVal');
  if (lpy) lpy.textContent = (settings.splashPosY != null ? settings.splashPosY : 50) + '%';
  var lx = document.getElementById('splashLogoXInput');
  if (lx) lx.value = String(settings.splashLogoX != null ? settings.splashLogoX : 50);
  var llx = document.getElementById('splashLogoXVal');
  if (llx) llx.textContent = (settings.splashLogoX != null ? settings.splashLogoX : 50) + '%';
  var ly = document.getElementById('splashLogoYInput');
  if (ly) ly.value = String(settings.splashLogoY != null ? settings.splashLogoY : 50);
  var lly = document.getElementById('splashLogoYVal');
  if (lly) lly.textContent = (settings.splashLogoY != null ? settings.splashLogoY : 50) + '%';
  var sf = document.getElementById('splashFrostInput');
  if (sf) sf.value = String(settings.splashFrost != null ? settings.splashFrost : 35);
  var lsf = document.getElementById('splashFrostVal');
  if (lsf) lsf.textContent = (settings.splashFrost != null ? settings.splashFrost : 35) + '%';
  var sd = document.getElementById('splashDimInput');
  if (sd) sd.value = String(settings.splashDim != null ? settings.splashDim : 25);
  var lsd = document.getElementById('splashDimVal');
  if (lsd) lsd.textContent = (settings.splashDim != null ? settings.splashDim : 25) + '%';
}
function bindSplashPreviewDrag() {
  var box = document.getElementById('splashPreviewBox');
  if (!box || box._splashDragBound) return;
  box._splashDragBound = true;
  var drag = null;
  function pt(e) {
    if (e.touches && e.touches.length) return e.touches[0];
    return e;
  }
  function start(e) {
    if (box.hidden) return;
    if (e.touches && e.touches.length !== 1) return;
    var p = pt(e);
    var isLogo = !!(e.target && e.target.closest && e.target.closest('#splashPreviewLogo'));
    drag = {
      mode: isLogo ? 'logo' : 'image',
      x: p.clientX, y: p.clientY,
      px: settings.splashPosX != null ? Number(settings.splashPosX) : 50,
      py: settings.splashPosY != null ? Number(settings.splashPosY) : 50,
      lx: settings.splashLogoX != null ? Number(settings.splashLogoX) : 50,
      ly: settings.splashLogoY != null ? Number(settings.splashLogoY) : 50
    };
    box.classList.add('dragging');
    if (e.cancelable) e.preventDefault();
  }
  function move(e) {
    if (!drag) return;
    var p = pt(e);
    var r = box.getBoundingClientRect();
    var dx = p.clientX - drag.x;
    var dy = p.clientY - drag.y;
    if (drag.mode === 'logo') {
      settings.splashLogoX = Math.round(Math.max(0, Math.min(100, drag.lx + dx / Math.max(1, r.width) * 100)));
      settings.splashLogoY = Math.round(Math.max(0, Math.min(100, drag.ly + dy / Math.max(1, r.height) * 100)));
    } else {
      settings.splashPosX = Math.round(Math.max(0, Math.min(100, drag.px - dx / Math.max(1, r.width) * 100)));
      settings.splashPosY = Math.round(Math.max(0, Math.min(100, drag.py - dy / Math.max(1, r.height) * 100)));
    }
    syncSplashInputs();
    applySplashStyle();
    if (e.cancelable) e.preventDefault();
  }
  function end() {
    if (!drag) return;
    drag = null;
    box.classList.remove('dragging');
    saveSettings();
  }
  box.addEventListener('touchstart', start, { passive: false });
  box.addEventListener('touchmove', move, { passive: false });
  box.addEventListener('touchend', end, { passive: true });
  box.addEventListener('touchcancel', end, { passive: true });
  box.addEventListener('mousedown', start);
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', end);
}
function bindSplashAdjustInputs() {
  var scaleInput = document.getElementById('splashScaleInput');
  if (scaleInput) {
    scaleInput.addEventListener('input', function () {
      settings.splashScale = Math.max(100, Math.min(220, Number(scaleInput.value) || 100));
      var lbl = document.getElementById('splashScaleVal');
      if (lbl) lbl.textContent = (settings.splashScale / 100).toFixed(2) + '×';
      saveSettings();
      applySplashStyle();
    });
  }
  var pxInput = document.getElementById('splashPosXInput');
  if (pxInput) {
    pxInput.addEventListener('input', function () {
      settings.splashPosX = Math.max(0, Math.min(100, Number(pxInput.value) || 0));
      var lbl = document.getElementById('splashPosXVal');
      if (lbl) lbl.textContent = settings.splashPosX + '%';
      saveSettings();
      applySplashStyle();
    });
  }
  var pyInput = document.getElementById('splashPosYInput');
  if (pyInput) {
    pyInput.addEventListener('input', function () {
      settings.splashPosY = Math.max(0, Math.min(100, Number(pyInput.value) || 0));
      var lbl = document.getElementById('splashPosYVal');
      if (lbl) lbl.textContent = settings.splashPosY + '%';
      saveSettings();
      applySplashStyle();
    });
  }
  var lxInput = document.getElementById('splashLogoXInput');
  if (lxInput) {
    lxInput.addEventListener('input', function () {
      settings.splashLogoX = Math.max(0, Math.min(100, Number(lxInput.value) || 0));
      var lbl = document.getElementById('splashLogoXVal');
      if (lbl) lbl.textContent = settings.splashLogoX + '%';
      saveSettings();
      applySplashStyle();
    });
  }
  var lyInput = document.getElementById('splashLogoYInput');
  if (lyInput) {
    lyInput.addEventListener('input', function () {
      settings.splashLogoY = Math.max(0, Math.min(100, Number(lyInput.value) || 0));
      var lbl = document.getElementById('splashLogoYVal');
      if (lbl) lbl.textContent = settings.splashLogoY + '%';
      saveSettings();
      applySplashStyle();
    });
  }
  var frostInput = document.getElementById('splashFrostInput');
  if (frostInput) {
    frostInput.addEventListener('input', function () {
      settings.splashFrost = Math.max(0, Math.min(100, Number(frostInput.value) || 0));
      var lbl = document.getElementById('splashFrostVal');
      if (lbl) lbl.textContent = settings.splashFrost + '%';
      saveSettings();
      applySplashStyle();
    });
  }
  var dimInput = document.getElementById('splashDimInput');
  if (dimInput) {
    dimInput.addEventListener('input', function () {
      settings.splashDim = Math.max(0, Math.min(80, Number(dimInput.value) || 0));
      var lbl = document.getElementById('splashDimVal');
      if (lbl) lbl.textContent = settings.splashDim + '%';
      saveSettings();
      applySplashStyle();
    });
  }
}
function refreshMediaProxyStatsUI() {
  var el = document.getElementById('mediaProxyStatsText');
  if (!el) return;
  var s = getMediaProxyStats();
  if (!s || !s.port) { el.textContent = '媒体代理未启动'; return; }
  el.textContent = '端口 ' + s.port
    + ' · 活动 ' + (s.activeMediaRequests || 0)
    + ' · 总请求 ' + (s.totalRequests || 0)
    + ' · HLS ' + (s.hlsPlaylistRequests || 0)
    + ' · 已转发 ' + ((Number(s.bytesOut) || 0) / 1048576).toFixed(1) + 'MB'
    + ' · token ' + (s.tokens || 0);
}
function openSettingsPage() {
  if (!settingsPageEl) return;
  settingsBodyEl.innerHTML = settingsCardHtml();
  bindSettings();
  settingsPageEl.hidden = false;
  if (settingsScrollEl) settingsScrollEl.scrollTop = 0;
  refreshMediaProxyStatsUI();
  if (typeof updateRenderUI === 'function') updateRenderUI();
}
function closeSettingsPage() {
  if (!settingsPageEl || settingsPageEl.hidden) return false;
  settingsPageEl.hidden = true;
  return true;
}
if (settingsBackBtn) settingsBackBtn.addEventListener('click', function () { closeSettingsPage(); });

