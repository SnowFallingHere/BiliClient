/* ============ 设置（持久化） ============ */
var SETTINGS_KEY = 'bili_settings';
var settings = (function () {
  var defaults = {
    commentOrder: 'time', subtitleSize: 18, subtitleBg: 0.45, subtitleY: 96, subtitlePref: '',
    ambient: 'on', ambientFps: 10, glass: 'off', nickEffect: 'off', nickColor: '#FF69B4', nickSpeed: 5,
    glassMaterial: 'acrylic',
    materialParams: {
      glass: { feather: 60, frost: 55, dim: 40, edge: 55, refract: 45 },
      acrylic: { feather: 40, frost: 55, dim: 50, edge: 35, refract: 20 },
      mica: { feather: 15, frost: 15, dim: 70, edge: 10, refract: 0 }
    },
    danmakuSize: 'medium', danmakuFontSize: 25, danmakuArea: 'all', danmakuBlockRepeated: true, danmakuBlockWords: '', danmakuOpacity: 1,
    playerLoop: false, playerBackgroundPlay: false, playerDubLang: '', floatCommentsSide: 'right', pluginHomeCapsule: true,
    language: 'zh', splashFit: 'cover', splashScale: 100, splashPosX: 50, splashPosY: 50,
    splashLogoX: 50, splashLogoY: 50, splashMask: 'off', splashFrost: 35, splashDim: 25, splashExit: 'fade',
    hideUid: 'off', theme: 'light',
    pinOwnComments: 'on', notifyOwnActivity: 'on', notifyFollowUpdates: 'on',
    msgReadNoHighlight: 'on', msgAutoReadTab: 'on'
  };
  try {
    var raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
    var s = Object.assign(defaults, raw);
    if (!raw.theme) {
      var legacyTheme = '';
      try { legacyTheme = localStorage.getItem('bili_theme') || ''; } catch (e) {}
      if (legacyTheme === 'light' || legacyTheme === 'dark' || legacyTheme === 'bluewhite' || legacyTheme === 'deepblue' || legacyTheme === 'matcha') s.theme = legacyTheme;
    }
    // 兼容旧版“仅播放器 / 含评论区”：氛围光只有 无 / 全局 两档
    if (s.ambient !== 'off') s.ambient = 'on';
    s.ambientFps = Number(s.ambientFps);
    if (s.ambientFps !== 10 && s.ambientFps !== 25 && s.ambientFps !== 32) s.ambientFps = 10;
    // 弹幕字号 10~35：旧版小/中/大预设迁移为像素值，新值统一夹取范围
    if (raw.danmakuFontSize == null) {
      s.danmakuFontSize = raw.danmakuSize === 'small' ? 18 : (raw.danmakuSize === 'large' ? 30 : 25);
    } else {
      s.danmakuFontSize = Math.round(Number(raw.danmakuFontSize));
      if (!isFinite(s.danmakuFontSize)) s.danmakuFontSize = 25;
    }
    s.danmakuFontSize = Math.max(10, Math.min(35, s.danmakuFontSize));
    return s;
  } catch (e) {
    return defaults;
  }
})();
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
}
var CHECKERS = window.BILI_CHECKERS || [];

/* ============ 主题（基础明暗 + 设置里可选更多主题：在 CSS 里加 [data-theme="xxx"] 即可） ============ */
var THEMES = ['light', 'dark', 'bluewhite', 'deepblue', 'matcha'];
function syncThemeSettingUI(name) {
  var group = document.querySelector('[data-setting-group="theme"]');
  if (!group) return;
  Array.prototype.forEach.call(group.querySelectorAll('.seg-btn'), function (b) {
    b.classList.toggle('active', b.getAttribute('data-val') === name);
  });
}
/* 透明状态栏（Android 原生注入 --safe-top）：把状态栏高度同步到 CSS 变量；
   syncNativeStatusBar(darkSurface=true) 表示当前是全屏深色内容（流视频/全屏视频/看图/评论详情），强制浅色状态栏图标 */
function syncNativeSafeArea() {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getSafeAreaTop === 'function') {
      var top = Number(window.AndroidBridge.getSafeAreaTop()) || 0;
      if (top > 0) document.documentElement.style.setProperty('--safe-top', top + 'px');
    }
  } catch (e) {}
}
function syncNativeStatusBar(darkSurface) {
  var darkBase = document.documentElement.getAttribute('data-base') === 'dark';
  var darkIcons = darkSurface ? false : !darkBase;
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.setStatusBarStyle === 'function') {
      window.AndroidBridge.setStatusBarStyle(darkIcons);
    }
  } catch (e) {}
}
function applyTheme(name, animate, noPersist) {
  if (THEMES.indexOf(name) < 0) name = 'light';
  if (animate) {
    document.documentElement.classList.add('theme-anim');
    setTimeout(function () { document.documentElement.classList.remove('theme-anim'); }, 300);
  }
  document.documentElement.setAttribute('data-theme', name);
  document.documentElement.setAttribute('data-base', (name === 'dark' || name === 'deepblue') ? 'dark' : 'light');
  syncNativeSafeArea();
  syncNativeStatusBar(false);
  if (typeof applyMaterial === 'function') applyMaterial();
  if (typeof syncNativeSplash === 'function') { try { syncNativeSplash(); } catch (e) {} }
  settings.theme = name;
  try { localStorage.setItem('bili_theme', name); } catch (e) {}
  if (!noPersist) saveSettings();
  syncThemeSettingUI(name);
}
function toggleTheme() {
  // 双击哔哩哔哩只提供基础明暗切换，不循环额外主题
  var base = document.documentElement.getAttribute('data-base') || (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  applyTheme(base === 'dark' ? 'light' : 'dark', true);
}
(function initTheme() {
  var saved = settings.theme || 'light';
  applyTheme(saved, false, true);
})();

