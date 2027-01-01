/* ============ MD5（WBI 签名需要） ============ */
function md5(input) {
  var bin = unescape(encodeURIComponent(String(input)));
  var len = bin.length;
  var bitLen = len * 8;
  var total = (((len + 8) >> 6) + 1) << 6;
  var buf = new Uint8Array(total);
  for (var i = 0; i < len; i++) buf[i] = bin.charCodeAt(i);
  buf[len] = 0x80;
  var dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, bitLen >>> 0, true);
  dv.setUint32(total - 4, Math.floor(bitLen / 0x100000000), true);

  var K = new Int32Array(64);
  for (var t = 0; t < 64; t++) K[t] = Math.floor(Math.abs(Math.sin(t + 1)) * 0x100000000) | 0;
  var S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
  var h1 = 0x67452301, h2 = 0xefcdab89 | 0, h3 = 0x98badcfe | 0, h4 = 0x10325476;
  for (var chunk = 0; chunk < total; chunk += 64) {
    var M = new Uint32Array(16);
    for (var j = 0; j < 16; j++) M[j] = dv.getUint32(chunk + j * 4, true);
    var A = h1, B = h2, C = h3, D = h4;
    for (var r = 0; r < 64; r++) {
      var F, g;
      if (r < 16) { F = (B & C) | (~B & D); g = r; }
      else if (r < 32) { F = (D & B) | (~D & C); g = (5 * r + 1) % 16; }
      else if (r < 48) { F = B ^ C ^ D; g = (3 * r + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * r) % 16; }
      F = (F + A + K[r] + M[g]) | 0;
      A = D; D = C; C = B;
      B = (B + ((F << S[r]) | (F >>> (32 - S[r])))) | 0;
    }
    h1 = (h1 + A) | 0; h2 = (h2 + B) | 0; h3 = (h3 + C) | 0; h4 = (h4 + D) | 0;
  }
  function hexLE(v) {
    var s = '';
    for (var i = 0; i < 4; i++) {
      var b = (v >>> (i * 8)) & 0xFF;
      s += (b < 16 ? '0' : '') + b.toString(16);
    }
    return s;
  }
  return hexLE(h1) + hexLE(h2) + hexLE(h3) + hexLE(h4);
}

/* ============ WBI 签名与请求 ============ */
var MIXIN_TAB = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52];
var wbiKeyCache = null;

/* B 站 API 域名：fetch 统一使用 cache:'no-store'，避免 JSON 响应写入 WebView 磁盘 HTTP Cache */
function isBiliApiCacheHost(hostname) {
  var h = String(hostname || '').toLowerCase();
  return h === 'api.bilibili.com' || h === 'api.live.bilibili.com';
}
/* 轻量调试统计（仅内存，不落盘、不打逐条日志）：window.__biliApiFetchStats */
window.__biliApiFetchStats = { requests: 0, noStore: 0, ok: 0, fail: 0, totalMs: 0, statuses: {} };

function extractWbiKey(url) {
  var m = /\/([^/]+)\.png$/.exec(url || '');
  return m ? m[1] : '';
}
function genMixinKey(imgKey, subKey) {
  var raw = imgKey + subKey, out = '';
  for (var i = 0; i < 32; i++) out += raw[MIXIN_TAB[i]] || '';
  return out;
}
function encodeWbiParam(v) {
  return encodeURIComponent(String(v).replace(/[!'()*]/g, ''));
}
async function fetchJson(url, params, allowAnyCode, opts) {
  opts = opts || {};
  var u = new URL(url);
  if (params) {
    Object.keys(params).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === '') return;
      u.searchParams.set(k, String(v));
    });
  }
  var fetchOpts = { credentials: 'include', headers: { Accept: 'application/json, text/plain, */*' } };
  var noStore = isBiliApiCacheHost(u.hostname);
  if (noStore) fetchOpts.cache = 'no-store';
  var stats = window.__biliApiFetchStats;
  stats.requests++;
  if (noStore) stats.noStore++;
  var controller = null;
  var timedOut = false;
  var timer = 0;
  var externalSignal = opts.signal;
  if (externalSignal || opts.timeoutMs) {
    controller = new AbortController();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', function () { try { controller.abort(); } catch (e) {} }, { once: true });
    }
    if (opts.timeoutMs) {
      timer = setTimeout(function () { timedOut = true; try { controller.abort(); } catch (e) {} }, opts.timeoutMs);
    }
    fetchOpts.signal = controller.signal;
  }
  var res;
  var t0 = performance.now();
  try {
    res = await fetch(u.toString(), fetchOpts);
  } catch (err) {
    if (timer) clearTimeout(timer);
    stats.fail++;
    stats.totalMs += performance.now() - t0;
    var e1 = new Error(err && err.name === 'AbortError' ? (timedOut ? '请求超时' : '请求已取消') : ((err && err.message) || '网络错误'));
    e1.kind = externalSignal && externalSignal.aborted ? 'abort' : (timedOut ? 'timeout' : 'network');
    throw e1;
  }
  if (timer) clearTimeout(timer);
  if (!res.ok) {
    stats.fail++;
    stats.totalMs += performance.now() - t0;
    stats.statuses[res.status] = (stats.statuses[res.status] || 0) + 1;
    var e2 = new Error('HTTP ' + res.status);
    e2.kind = 'http';
    e2.httpStatus = res.status;
    throw e2;
  }
  var json = await res.json();
  stats.ok++;
  stats.totalMs += performance.now() - t0;
  if (!allowAnyCode && json.code !== 0) {
    var e3 = new Error((json.message || '请求失败') + ' (' + json.code + ')');
    e3.kind = 'api';
    e3.code = json.code;
    throw e3;
  }
  return json;
}
async function getWbiMixinKey() {
  if (wbiKeyCache && Date.now() - wbiKeyCache.ts < 12 * 3600 * 1000) return wbiKeyCache.mixinKey;
  var json = await fetchJson('https://api.bilibili.com/x/web-interface/nav', null, true);
  var img = json && json.data && json.data.wbi_img;
  if (!img || !img.img_url || !img.sub_url) throw new Error('WBI 密钥获取失败');
  var mixinKey = genMixinKey(extractWbiKey(img.img_url), extractWbiKey(img.sub_url));
  wbiKeyCache = { mixinKey: mixinKey, ts: Date.now() };
  return mixinKey;
}
async function signWbi(params) {
  var mixinKey = await getWbiMixinKey();
  var all = Object.assign({}, params);
  all.wts = Math.round(Date.now() / 1000);
  var query = Object.keys(all).sort().filter(function (k) {
    var v = all[k];
    return v !== undefined && v !== null && v !== '';
  }).map(function (k) {
    return encodeWbiParam(k) + '=' + encodeWbiParam(all[k]);
  }).join('&');
  all.w_rid = md5(query + mixinKey);
  return all;
}
async function apiGet(url, params, opts) {
  opts = opts || {};
  var finalParams = params || {};
  if (opts.wbi) finalParams = await signWbi(params || {});
  var json = await fetchJson(url, finalParams, false, { signal: opts.signal, timeoutMs: opts.timeoutMs || 15000 });
  return json.data;
}

