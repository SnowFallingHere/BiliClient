/* ============ 应用更新：GitHub Releases 主渠道 + 蓝奏云备用，每 30 分钟检查一次 ============ */
var APP_UPDATE_REPO = 'SnowFallingHere/BiliClient';
var LANZOU_FOLDER_URL = 'https://wwauf.lanzouw.com/b0o0surbg';
var LANZOU_FOLDER_PWD = '7aev';
var APP_UPDATE_INTERVAL = 30 * 60 * 1000;
var APP_UPDATE_DISMISS_KEY = 'bili_update_dismissed_v1';
var appUpdateState = {
  currentVersion: '',
  latestVersion: '',
  tagName: '',
  source: '',
  releaseUrl: '',
  releaseNotes: '',
  apkUrl: '',
  apkName: '',
  apkSize: 0,
  githubUrl: '',
  publishedAt: '',
  status: 'idle',
  error: '',
  lastCheckedAt: 0
};
function updateCurrentVersion() {
  if (appUpdateState.currentVersion) return appUpdateState.currentVersion;
  var v = '';
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getAppVersionName === 'function') {
      v = String(window.AndroidBridge.getAppVersionName() || '');
    }
  } catch (e) {}
  v = String(v || '1.0.0').trim().replace(/^v/i, '');
  appUpdateState.currentVersion = v || '1.0.0';
  return appUpdateState.currentVersion;
}
function parseVersionNums(v) {
  var m = String(v || '').match(/\d+/g);
  return m ? m.map(function (x) { return Number(x) || 0; }) : [0];
}
function compareAppVersions(a, b) {
  var pa = parseVersionNums(a), pb = parseVersionNums(b);
  var len = Math.max(pa.length, pb.length);
  for (var i = 0; i < len; i++) {
    var d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}
function updatePickApkAsset(release) {
  var assets = (release && Array.isArray(release.assets)) ? release.assets : [];
  var apks = assets.filter(function (a) {
    return a && a.name && /\.apk$/i.test(String(a.name)) && a.browser_download_url;
  });
  if (!apks.length) return null;
  for (var i = 0; i < apks.length; i++) {
    if (/release/i.test(String(apks[i].name))) return apks[i];
  }
  return apks[0];
}
function updateDismissedVersion() {
  try { return localStorage.getItem(APP_UPDATE_DISMISS_KEY) || ''; } catch (e) { return ''; }
}
function updateSetDismissedVersion(v) {
  try {
    if (v) localStorage.setItem(APP_UPDATE_DISMISS_KEY, String(v));
    else localStorage.removeItem(APP_UPDATE_DISMISS_KEY);
  } catch (e) {}
}
function formatUpdateSize(bytes) {
  var n = Number(bytes) || 0;
  if (!n) return '';
  if (n >= 1048576) return (n / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}
function formatUpdateTime(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  function p(x) { return x < 10 ? '0' + x : String(x); }
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function fetchLatestGithubRelease() {
  return new Promise(function (resolve, reject) {
    try {
      if (!window.AndroidBridge || typeof window.AndroidBridge.githubCheckUpdate !== 'function') {
        reject(new Error('当前环境不支持 GitHub 更新检测'));
        return;
      }
      var raw = window.AndroidBridge.githubCheckUpdate(APP_UPDATE_REPO);
      var info = JSON.parse(raw || '{}');
      if (!info || !info.ok) {
        reject(new Error((info && info.error) || 'GitHub 更新检测失败'));
        return;
      }
      resolve(info);
    } catch (e) {
      reject(e);
    }
  });
}
function fetchLatestLanzouRelease() {
  return new Promise(function (resolve, reject) {
    try {
      if (!window.AndroidBridge || typeof window.AndroidBridge.lanzouCheckUpdate !== 'function') {
        reject(new Error('当前环境不支持蓝奏云更新检测'));
        return;
      }
      var raw = window.AndroidBridge.lanzouCheckUpdate(LANZOU_FOLDER_URL, LANZOU_FOLDER_PWD);
      var info = JSON.parse(raw || '{}');
      if (!info || !info.ok) {
        reject(new Error((info && info.error) || '蓝奏云更新检测失败'));
        return;
      }
      resolve(info);
    } catch (e) {
      reject(e);
    }
  });
}
function applyUpdateInfo(source, info, opts) {
  var latest = String((info && info.version) || '').trim().replace(/^v/i, '') || updateCurrentVersion();
  appUpdateState.latestVersion = latest;
  appUpdateState.tagName = String((info && info.tagName) || ('v' + latest));
  appUpdateState.source = source;
  appUpdateState.releaseUrl = source === 'github' ? String((info && info.releaseUrl) || '') : LANZOU_FOLDER_URL;
  appUpdateState.releaseNotes = source === 'github' ? String((info && info.notes) || '') : '';
  appUpdateState.publishedAt = '';
  appUpdateState.apkUrl = String(source === 'github' ? ((info && info.apkUrl) || '') : ((info && info.filePageUrl) || ''));
  appUpdateState.apkName = String((info && info.name) || '');
  appUpdateState.apkSize = source === 'github' ? (Number(info && info.size) || 0) : 0;
  appUpdateState.githubUrl = '';
  appUpdateState.lastCheckedAt = Date.now();
  if (compareAppVersions(latest, updateCurrentVersion()) > 0) {
    appUpdateState.status = appUpdateState.apkUrl ? 'available' : 'noasset';
  } else {
    appUpdateState.status = 'latest';
    updateSetDismissedVersion('');
  }
  updateRenderUI();
  if (opts && opts.manual) {
    if (appUpdateState.status === 'latest') showToast('已是最新版本 v' + updateCurrentVersion());
    else if (appUpdateState.status === 'noasset') showToast('发现新版本，但未找到安装包');
  }
  return appUpdateState;
}
function checkForAppUpdate(opts) {
  opts = opts || {};
  if (appUpdateState.status === 'checking') return Promise.resolve(appUpdateState);
  appUpdateState.status = 'checking';
  appUpdateState.error = '';
  updateRenderUI();
  function fail(err) {
    var msg = (err && err.name === 'AbortError') ? '请求超时' : ((err && err.message) || '网络错误');
    appUpdateState.status = 'error';
    appUpdateState.error = msg;
    appUpdateState.lastCheckedAt = Date.now();
    updateRenderUI();
    if (opts.manual) showToast('检查更新失败：' + msg);
    return appUpdateState;
  }
  // 蓝奏云为主渠道（国内通用），GitHub Releases 为备用/保底：
  // 两个源都查、任一失败不影响；版本号更高的优先，同版本优先蓝奏云；下载失败时由原生侧自动切到另一源
  var lanzouTask = fetchLatestLanzouRelease().then(function (info) { return { source: 'lanzou', info: info }; }, function () { return null; });
  var githubTask = fetchLatestGithubRelease().then(function (info) { return { source: 'github', info: info }; }, function () { return null; });
  return Promise.all([lanzouTask, githubTask]).then(function (arr) {
    var l = arr[0], g = arr[1];
    if (!l && !g) throw new Error('无法连接更新源');
    var gUrl = (g && g.info && g.info.apkUrl) ? String(g.info.apkUrl) : '';
    var picked;
    if (l && g) {
      var lLatest = String((l.info && l.info.version) || '').trim().replace(/^v/i, '');
      var gLatest = String((g.info && g.info.version) || '').trim().replace(/^v/i, '');
      picked = compareAppVersions(gLatest, lLatest) > 0 ? g : l;
    } else {
      picked = l || g;
    }
    var st = applyUpdateInfo(picked.source, picked.info, opts);
    if (st.status === 'available' || st.status === 'noasset') appUpdateState.githubUrl = gUrl;
    return st;
  }).catch(fail);
}
function startUpdateDownload() {
  if (appUpdateState.status !== 'available' || !appUpdateState.apkUrl) {
    showToast('当前没有可用更新包');
    return;
  }
  if (!window.AndroidBridge || typeof window.AndroidBridge.downloadAndInstallUpdate !== 'function'
      || typeof window.AndroidBridge.downloadAndInstallLanzouUpdate !== 'function') {
    showToast('当前环境不支持应用内更新');
    return;
  }
  appUpdateState.status = 'downloading';
  appUpdateState.error = '';
  updateRenderUI();
  try {
    if (appUpdateState.source === 'github') {
      window.AndroidBridge.downloadAndInstallUpdate(appUpdateState.apkUrl, appUpdateState.apkName, LANZOU_FOLDER_URL, LANZOU_FOLDER_PWD);
    } else {
      window.AndroidBridge.downloadAndInstallLanzouUpdate(appUpdateState.apkUrl, appUpdateState.githubUrl || '');
    }
  } catch (e) {
    appUpdateState.status = 'downloadError';
    appUpdateState.error = (e && e.message) || '无法开始下载';
    updateRenderUI();
    showToast('无法开始下载：' + appUpdateState.error);
  }
}
window.__onUpdateDownloadStatus = function (state, detail) {
  if (state === 'downloading') {
    appUpdateState.status = 'downloading';
  } else if (state === 'done') {
    appUpdateState.status = 'available';
    showToast('更新包已下载，正在调起系统安装');
  } else if (state === 'failed') {
    appUpdateState.status = 'downloadError';
    appUpdateState.error = detail || '下载失败';
    showToast('更新包下载失败：' + appUpdateState.error);
  }
  updateRenderUI();
};
function updateBannerShouldShow() {
  if (appUpdateState.status !== 'available' || !appUpdateState.latestVersion) return false;
  if (updateDismissedVersion() === appUpdateState.latestVersion) return false;
  return true;
}
function updateRenderBanner() {
  var banner = document.getElementById('updateBanner');
  if (!banner) return;
  if (!updateBannerShouldShow()) {
    banner.hidden = true;
    return;
  }
  var txt = document.getElementById('updateBannerText');
  if (txt) {
    var extra = appUpdateState.apkSize ? (' · ' + formatUpdateSize(appUpdateState.apkSize)) : '';
    var srcLabel = appUpdateState.source === 'github' ? 'GitHub' : '蓝奏云';
    txt.textContent = '发现新版本 v' + appUpdateState.latestVersion + extra + ' · ' + srcLabel;
  }
  banner.hidden = false;
}
function updateRenderSettingsUI() {
  var verEl = document.getElementById('appVersionText');
  if (verEl) verEl.textContent = 'v' + updateCurrentVersion();
  var stEl = document.getElementById('updateStatusText');
  var checkBtn = document.getElementById('updateCheckBtn');
  var dlBtn = document.getElementById('updateDownloadBtn');
  var s = appUpdateState.status;
  var text = '每 30 分钟自动检查更新（蓝奏云 / GitHub）';
  if (s === 'checking') text = '正在检查更新…';
  else if (s === 'latest') {
    text = '已是最新版本 v' + updateCurrentVersion();
    if (appUpdateState.lastCheckedAt) text += ' · 上次检查 ' + formatUpdateTime(appUpdateState.lastCheckedAt);
  } else if (s === 'available') {
    var extra = appUpdateState.apkSize ? (' · ' + formatUpdateSize(appUpdateState.apkSize)) : '';
    var srcLabel = appUpdateState.source === 'github' ? 'GitHub' : '蓝奏云';
    text = '发现新版本 v' + appUpdateState.latestVersion + extra + ' · ' + srcLabel;
  } else if (s === 'noasset') {
    text = '发现新版本 v' + appUpdateState.latestVersion + '，但未找到安装包';
  } else if (s === 'downloading') {
    text = '正在下载更新包，完成后将自动调起系统安装';
  } else if (s === 'downloadError') {
    text = '更新包下载失败：' + (appUpdateState.error || '请重试');
  } else if (s === 'error') {
    text = '检查失败：' + (appUpdateState.error || '网络错误');
  }
  if (stEl) stEl.textContent = text;
  if (checkBtn) {
    checkBtn.disabled = (s === 'checking' || s === 'downloading');
    checkBtn.textContent = s === 'checking' ? '检查中…' : '检查更新';
  }
  if (dlBtn) {
    var showDownload = (s === 'available');
    dlBtn.hidden = !showDownload;
    dlBtn.disabled = (s === 'downloading');
    dlBtn.textContent = s === 'downloading' ? '下载中…' : '下载并安装';
  }
}
function updateRenderUI() {
  updateRenderBanner();
  updateRenderSettingsUI();
}
function updateSettingsSectionHtml() {
  return '<div class="settings-subtitle">关于与更新</div>' +
    '<div class="setting-row" style="margin-top:4px">' +
      '<div class="setting-label">当前版本 <span id="appVersionText">v' + esc(updateCurrentVersion()) + '</span></div>' +
      '<div class="setting-tip" id="updateStatusText">每 30 分钟自动检查更新（蓝奏云 / GitHub）</div>' +
      '<div class="nick-setting-row">' +
        '<button type="button" class="nick-setting-btn" id="updateCheckBtn">检查更新</button>' +
        '<button type="button" class="nick-setting-btn primary" id="updateDownloadBtn" hidden>下载并安装</button>' +
      '</div>' +
    '</div>';
}
function initUpdateChecker() {
  if (window.__updateCheckerInited) return;
  window.__updateCheckerInited = true;
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest('#updateCheckBtn')) {
      e.preventDefault();
      checkForAppUpdate({ manual: true });
      return;
    }
    if (t.closest('#updateDownloadBtn') || t.closest('#updateBannerAction')) {
      e.preventDefault();
      startUpdateDownload();
      return;
    }
    if (t.closest('#updateBannerClose')) {
      e.preventDefault();
      if (appUpdateState.latestVersion) updateSetDismissedVersion(appUpdateState.latestVersion);
      updateRenderUI();
    }
  });
  updateRenderUI();
  setTimeout(function () {
    if (!document.hidden) checkForAppUpdate({});
  }, 5000);
  setInterval(function () {
    if (document.hidden) return;
    if (Date.now() - appUpdateState.lastCheckedAt >= APP_UPDATE_INTERVAL) checkForAppUpdate({});
  }, 60 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (Date.now() - appUpdateState.lastCheckedAt >= APP_UPDATE_INTERVAL) checkForAppUpdate({});
  });
}
