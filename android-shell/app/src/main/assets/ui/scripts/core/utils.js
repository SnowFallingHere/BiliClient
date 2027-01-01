/* ============ 工具函数 ============ */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function httpsUrl(u) {
  if (!u) return '';
  if (u.indexOf('//') === 0) return 'https:' + u;
  return u.replace(/^http:\/\//, 'https://');
}
function formatCount(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(n);
}
function formatDuration(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  function p(x) { return x < 10 ? '0' + x : String(x); }
  return h > 0 ? h + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
}
function formatDate(ts) {
  if (!ts) return '';
  var d = new Date(ts * 1000);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}
function makeSpinner() {
  var el = document.createElement('span');
  el.className = 'spinner';
  return el;
}
function getCookie(name) {
  var parts = (document.cookie || '').split('; ');
  for (var i = 0; i < parts.length; i++) {
    var idx = parts[i].indexOf('=');
    if (idx > 0 && parts[i].slice(0, idx) === name) return parts[i].slice(idx + 1);
  }
  return '';
}
var toastTimer = null;
function showToast(text) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    el.classList.remove('show');
    setTimeout(function () { if (!el.classList.contains('show')) el.hidden = true; }, 240);
  }, 2000);
}
/* 媒体地址转本机 127.0.0.1 no-store 流式代理；桥不可用时退回原地址 */
function mediaProxyMediaUrls(urls) {
  var list = [];
  if (Array.isArray(urls)) {
    urls.forEach(function (u) { if (u && list.indexOf(u) < 0) list.push(String(u)); });
  } else if (urls) {
    list.push(String(urls));
  }
  if (!list.length) return '';
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.proxyMediaUrls === 'function') {
      var proxiedMore = window.AndroidBridge.proxyMediaUrls(JSON.stringify(list));
      if (proxiedMore) return proxiedMore;
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.proxyMediaUrl === 'function') {
      var proxied = window.AndroidBridge.proxyMediaUrl(list[0]);
      if (proxied) return proxied;
    }
  } catch (e) {}
  return list[0];
}
function mediaProxyPrefetchStart(urls, maxBytes) {
  var list = [];
  if (Array.isArray(urls)) {
    urls.forEach(function (u) { if (u && list.indexOf(String(u)) < 0) list.push(String(u)); });
  } else if (urls) {
    list.push(String(urls));
  }
  if (!list.length) return '';
  var cap = Math.max(64 * 1024, Math.min(8 * 1024 * 1024, Math.round(Number(maxBytes) || 0)));
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.prefetchMediaStart === 'function') {
      var proxied = window.AndroidBridge.prefetchMediaStart(JSON.stringify(list), cap);
      if (proxied) return proxied;
    }
  } catch (e) {}
  return '';
}
function mediaProxyMediaUrl(url) {
  if (!url) return url;
  var out = mediaProxyMediaUrls([url]);
  return out || url;
}
function collectMediaPlayUrls(durl) {
  var list = [];
  if (!durl) return list;
  if (durl.url) list.push(durl.url);
  var backups = durl.backup_url || durl.backupUrl;
  if (Array.isArray(backups)) {
    backups.forEach(function (u) { if (u && list.indexOf(u) < 0) list.push(u); });
  }
  return list;
}
function mediaProxyHlsUrl(url) {
  if (!url) return url;
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.proxyHlsUrl === 'function') {
      var proxied = window.AndroidBridge.proxyHlsUrl(String(url));
      if (proxied) return proxied;
    }
  } catch (e) {}
  return url;
}
function releaseMediaProxyUrl(proxyUrl) {
  if (!proxyUrl || String(proxyUrl).indexOf('127.0.0.1:') < 0) return;
  var s = String(proxyUrl);
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.releaseMediaProxy === 'function') {
      window.AndroidBridge.releaseMediaProxy(s);
    }
  } catch (e) {}
  try {
    if (typeof forgetVideoPrefetchProxy === 'function') forgetVideoPrefetchProxy(s);
  } catch (e) {}
}
function getMediaProxyStats() {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge.getMediaProxyStats === 'function') {
      return JSON.parse(window.AndroidBridge.getMediaProxyStats() || '{}') || {};
    }
  } catch (e) {}
  return {};
}

