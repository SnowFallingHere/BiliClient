/* ============ 直播首页 & 直播页 ============ */
var liveRoomOverlay = document.getElementById('liveRoomOverlay');
var lrScroll = document.getElementById('lrScroll');
var lrVideo = document.getElementById('lrVideo');
var lrCover = document.getElementById('lrCover');
var lrMask = document.getElementById('lrMask');
var lrTitle = document.getElementById('lrTitle');
var lrMeta = document.getElementById('lrMeta');
var lrBack = document.getElementById('lrBack');
var liveHls = null;
var liveProxyUrl = '';

function destroyLiveHls() {
  if (liveHls) {
    try { liveHls.stopLoad(); } catch (e) {}
    try { liveHls.detachMedia(); } catch (e) {}
    try { liveHls.destroy(); } catch (e) {}
    liveHls = null;
  }
  if (liveProxyUrl) {
    releaseMediaProxyUrl(liveProxyUrl);
    liveProxyUrl = '';
  }
}

/* ============ UP 主直播状态查询（仅按需查询，带内存缓存与低并发队列） ============ */
var UP_LIVE_TTL = 5 * 60 * 1000;
var UP_LIVE_FAIL_TTL = 45 * 1000;
var UP_LIVE_CONCURRENCY = 2;
var upLiveCache = {};
var upLivePending = {};
var upLiveQueue = [];
var upLiveActive = 0;
function upLiveCacheFresh(entry) {
  if (!entry) return false;
  return Date.now() - entry.ts < (entry.ok ? UP_LIVE_TTL : UP_LIVE_FAIL_TTL);
}
function pumpUpLiveQueue() {
  while (upLiveActive < UP_LIVE_CONCURRENCY && upLiveQueue.length) {
    (function (job) {
      upLiveActive++;
      apiGet('https://api.live.bilibili.com/room/v1/Room/getRoomInfoOld', { mid: job.mid }, { timeoutMs: 8000 }).then(function (d) {
        var live = !!(d && Number(d.liveStatus) === 1 && Number(d.roomid) > 0);
        var info = {
          live: live,
          roomid: Number(d && d.roomid) || 0,
          title: (d && d.title) || '',
          cover: httpsUrl((d && d.cover) || ''),
          online: Number(d && d.online) || 0,
          area: ''
        };
        upLiveCache[job.mid] = { ts: Date.now(), ok: true, data: info };
        job.resolve(info);
      }, function () {
        upLiveCache[job.mid] = { ts: Date.now(), ok: false, data: null };
        job.resolve(null);
      }).then(function () {
        upLiveActive--;
        delete upLivePending[job.mid];
        pumpUpLiveQueue();
      });
    })(upLiveQueue.shift());
  }
}
function getUpLiveInfo(mid, force) {
  mid = String(mid == null ? '' : mid).trim();
  if (!/^\d+$/.test(mid)) return Promise.resolve(null);
  var cached = upLiveCache[mid];
  if (!force && upLiveCacheFresh(cached)) return Promise.resolve(cached.data);
  if (upLivePending[mid]) return upLivePending[mid];
  var p = new Promise(function (resolve) {
    upLiveQueue.push({ mid: mid, resolve: resolve });
    pumpUpLiveQueue();
  });
  upLivePending[mid] = p;
  return p;
}
/* 视频卡片红点：仅对进入视口的卡片查询直播状态 */
var cardLiveObserver = null;
function applyCardLiveDot(el, info) {
  if (!el) return;
  var dot = el.querySelector('.up-live-dot');
  if (!dot) return;
  if (info && info.live) dot.hidden = false;
}
function ensureCardLiveObserver() {
  if (cardLiveObserver) return cardLiveObserver;
  if (typeof IntersectionObserver !== 'function') return null;
  cardLiveObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      var el = entry.target;
      cardLiveObserver.unobserve(el);
      var mid = el.__upLiveMid;
      if (!mid) return;
      getUpLiveInfo(mid).then(function (info) {
        if (info && info.live) applyCardLiveDot(el, info);
      });
    });
  }, { rootMargin: '80px 0px', threshold: 0.05 });
  return cardLiveObserver;
}
function observeCardLiveDot(el, mid) {
  if (!el) return;
  mid = String(mid == null ? '' : mid).trim();
  if (!/^\d+$/.test(mid)) return;
  el.__upLiveMid = mid;
  var cached = upLiveCache[mid];
  if (upLiveCacheFresh(cached) && cached.ok) {
    applyCardLiveDot(el, cached.data);
    return;
  }
  if (typeof IntersectionObserver !== 'function') {
    getUpLiveInfo(mid).then(function (info) { applyCardLiveDot(el, info); });
    return;
  }
  var obs = ensureCardLiveObserver();
  if (obs) obs.observe(el);
}
function resetCardLiveObserver() {
  if (cardLiveObserver) {
    try { cardLiveObserver.disconnect(); } catch (e) {}
    cardLiveObserver = null;
  }
}

function setLrMask(text, withSpinner) {
  lrMask.innerHTML = '';
  if (withSpinner) lrMask.appendChild(makeSpinner());
  if (text) {
    var span = document.createElement('span');
    span.textContent = text;
    lrMask.appendChild(span);
  }
  lrMask.classList.add('show');
}
function hideLrMask() { lrMask.classList.remove('show'); }
lrVideo.addEventListener('playing', function () { lrVideo.classList.add('vp-video-ready'); hideLrMask(); lrCover.style.display = 'none'; });
lrVideo.addEventListener('canplay', function () {
  if (lrVideo.readyState >= 2) lrVideo.classList.add('vp-video-ready');
  hideLrMask();
  lrCover.style.display = 'none';
});
lrVideo.addEventListener('waiting', function () { if (lrVideo.currentSrc && state.liveRoomOpen) setLrMask('缓冲中…', true); });
lrVideo.addEventListener('error', function () { lrVideo.classList.remove('vp-video-ready'); if (state.liveRoomOpen && lrVideo.getAttribute('src')) setLrMask('直播流加载失败', false); });

async function loadLiveHome(force) {
  if (state.liveLoading) return;
  if (state.liveLoaded && !force) return;
  state.liveLoading = true;
  setSentinelLoading(liveSentinel, '直播加载中…');
  try {
    var json = await fetchJson('https://api.live.bilibili.com/xlive/web-interface/v1/index/getList', { platform: 'web' }, false);
    var modules = (json.data && json.data.room_list) || [];
    var rooms = [];
    var seenRoom = {};
    modules.forEach(function (m) {
      (m.list || []).forEach(function (r) {
        if (!r || !r.roomid || r.is_ad) return;
        if (seenRoom[r.roomid]) return;
        seenRoom[r.roomid] = true;
        rooms.push({
          roomid: r.roomid,
          title: r.title || '',
          uname: r.uname || '',
          face: httpsUrl(r.face || ''),
          uid: String(r.uid || ''),
          cover: httpsUrl(r.cover || r.keyframe || r.user_cover || ''),
          online: r.online || 0,
          area: r.area_v2_name || r.area_v2_parent_name || ''
        });
      });
    });
    state.liveRooms = rooms.slice(0, 60);
    state.liveLoaded = true;
    state.liveLoading = false;
    renderLiveRooms();
    liveSentinel.style.display = 'none';
  } catch (e) {
    state.liveLoading = false;
    liveSentinel.innerHTML = '<span>直播加载失败：' + esc(e.message || '') + '，点击重试</span>';
    liveSentinel.onclick = function () { liveSentinel.onclick = null; loadLiveHome(true); };
  }
}
function renderLiveRooms() {
  var frag = document.createDocumentFragment();
  state.liveRooms.forEach(function (r, idx) {
    var el = document.createElement('article');
    el.className = 'card live-card';
    if (idx < 12) {
      el.classList.add('feed-in');
      el.style.setProperty('--card-delay', (idx * 42) + 'ms');
    }
    el.innerHTML =
      '<div class="thumb-wrap">' +
        '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(r.cover) + '" alt="">' +
        '<div class="up-overlay"' + (r.uid ? ' data-up-mid="' + esc(r.uid) + '"' : '') + '>' +
          (r.face ? '<img class="up-ava" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(r.face) + '" alt="">' : '') +
          '<span class="up-name">' + esc(r.uname) + '</span>' +
        '</div>' +
        '<span class="duration live-badge">' + esc(formatCount(r.online)) + '</span>' +
      '</div>' +
      '<div class="card-body">' +
        '<div class="card-title">' + esc(r.title) + '</div>' +
        '<div class="card-meta">' +
          '<span class="card-stats"><span>' + esc(r.area) + '</span></span>' +
        '</div>' +
      '</div>';
    el.addEventListener('click', function (e) {
      /* 整个 UP 角标（头像 + 昵称 + 留白）可点，进入主播个人主页；卡片其它区域仍打开直播间 */
      var badge = e.target && e.target.closest ? e.target.closest('.up-overlay') : null;
      if (badge) {
        var mid = badge.getAttribute('data-up-mid');
        if (mid && /^\d+$/.test(mid) && typeof openUserProfilePage === 'function') {
          e.stopPropagation();
          openUserProfilePage(mid);
          return;
        }
      }
      openLiveRoom(r);
    });
    frag.appendChild(el);
  });
  liveGrid.innerHTML = '';
  liveGrid.appendChild(frag);
}

function openLiveRoom(room) {
  if (state.liveRoomOpen) return;
  state.liveRoomOpen = true;
  state.currentRoom = room;
  updateBottomNav();
  lrScroll.scrollTop = 0;
  lrTitle.textContent = room.title || '';
  lrMeta.innerHTML =
    (room.uname ? '<span class="up">' + esc(room.uname) + '</span>' : '') +
    (room.area ? '<span>' + esc(room.area) + '</span>' : '') +
    (room.online ? '<span>● ' + esc(formatCount(room.online)) + '</span>' : '');
  lrCover.src = room.cover || '';
  lrCover.style.display = 'block';
  destroyLiveHls();
  lrVideo.classList.remove('vp-video-ready');
  try { lrVideo.pause(); lrVideo.removeAttribute('src'); lrVideo.load(); } catch (e) {}
  setLrMask('直播连接中…', true);
  var above = (typeof searchState !== 'undefined' && searchState.visible) ||
    (typeof upProfileState !== 'undefined' && upProfileState.visible);
  liveRoomOverlay.classList.toggle('above-page', !!above);
  liveRoomOverlay.hidden = false;
  void liveRoomOverlay.offsetWidth;
  liveRoomOverlay.classList.add('show');
  var token = ++state.liveToken;
  loadLivePlayUrl(room, token);
  connectLiveDanmaku(room, token);
}
function closeLiveRoom() {
  if (!state.liveRoomOpen) return false;
  state.liveRoomOpen = false;
  state.liveToken++;
  destroyLiveHls();
  disconnectLiveDanmaku();
  lrVideo.classList.remove('vp-video-ready');
  try {
    lrVideo.pause();
    lrVideo.removeAttribute('src');
    lrVideo.load();
  } catch (e) {}
  hideLrMask();
  liveRoomOverlay.classList.remove('show');
  setTimeout(function () {
    if (!state.liveRoomOpen) {
      liveRoomOverlay.hidden = true;
      liveRoomOverlay.classList.remove('above-page');
    }
  }, 340);
  updateBottomNav();
  return true;
}
async function loadLivePlayUrl(room, token) {
  try {
    var json = await fetchJson('https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo', {
      room_id: room.roomid,
      protocol: '0,1',
      format: '0,1,2',
      codec: '0,1',
      qn: 10000,
      platform: 'web',
      ptype: 8,
      dolby: 5,
      panorama: 1
    }, false);
    if (token !== state.liveToken || !state.liveRoomOpen) return;
    var playurl = json.data && json.data.playurl_info && json.data.playurl_info.playurl;
    var streams = (playurl && playurl.stream) || [];
    var hlsUrl = '';
    var fallbackUrl = '';
    streams.forEach(function (st) {
      (st.format || []).forEach(function (f) {
        (f.codec || []).forEach(function (cd) {
          var u = cd.url_info && cd.url_info[0];
          if (!u) return;
          var full = u.host + cd.base_url + (u.extra || '');
          if (st.protocol_name === 'http_hls' && !hlsUrl) hlsUrl = full;
          if (!fallbackUrl) fallbackUrl = full;
        });
      });
    });
    var url = hlsUrl || fallbackUrl;
    if (!url) throw new Error('未获取到直播流');
    if (token !== state.liveToken || !state.liveRoomOpen) return;
    destroyLiveHls();
    lrVideo.classList.remove('vp-video-ready');
    var useLiveHls = !!(hlsUrl && window.Hls && window.Hls.isSupported());
    if (useLiveHls) {
      var hlsProxy = mediaProxyHlsUrl(hlsUrl);
      liveProxyUrl = hlsProxy.indexOf('127.0.0.1:') >= 0 ? hlsProxy : '';
      liveHls = new window.Hls({
        enableWorker: true,
        maxBufferLength: 20,
        maxMaxBufferLength: 45,
        maxBufferSize: 32 * 1024 * 1024,
        backBufferLength: 20,
        startFragPrefetch: true,
        fetchSetup: function (context, initParams) {
          var opts = Object.assign({}, initParams || {});
          opts.cache = 'no-store';
          return new Request(context.url, opts);
        }
      });
      liveHls.on(window.Hls.Events.ERROR, function (evt, data) {
        try {
          window.__lastLiveHlsError = {
            fatal: !!(data && data.fatal), type: data && data.type, details: data && data.details,
            reason: data && data.reason, url: data && data.url,
            response: data && data.response ? { code: data.response.code, text: String(data.response.data || '').slice(0, 300) } : null,
            frag: data && data.frag ? { url: data.frag.url, relurl: data.frag.relurl } : null
          };
          window.__liveHlsErrors = window.__liveHlsErrors || [];
          window.__liveHlsErrors.push(Object.assign({ t: Date.now() }, window.__lastLiveHlsError));
          if (window.__liveHlsErrors.length > 30) window.__liveHlsErrors.shift();
        } catch (e) {}
        if (!data || !data.fatal) return;
        if (token !== state.liveToken || !state.liveRoomOpen) return;
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          try { liveHls.recoverMediaError(); return; } catch (e) {}
        }
        setLrMask('直播流播放失败：' + (data.details || data.type || ''), false);
      });
      liveHls.on(window.Hls.Events.MANIFEST_PARSED, function () {
        if (token !== state.liveToken || !state.liveRoomOpen) return;
        var p = lrVideo.play();
        if (p && p.catch) p.catch(function () {});
      });
      liveHls.loadSource(hlsProxy);
      liveHls.attachMedia(lrVideo);
    } else {
      var fallbackPlayUrl = hlsUrl ? mediaProxyHlsUrl(hlsUrl) : (fallbackUrl ? mediaProxyMediaUrl(fallbackUrl) : '');
      liveProxyUrl = fallbackPlayUrl.indexOf('127.0.0.1:') >= 0 ? fallbackPlayUrl : '';
      lrVideo.src = fallbackPlayUrl;
      lrVideo.load();
      var p2 = lrVideo.play();
      if (p2 && p2.catch) p2.catch(function () {});
    }
  } catch (e) {
    if (token !== state.liveToken) return;
    setLrMask('直播流加载失败：' + (e.message || ''), false);
  }
}
/* ============ 直播弹幕：WebSocket 连接 / 显示 / 发送 ============ */
var lrChat = document.getElementById('lrChat');
var lrInput = document.getElementById('lrInput');
var lrSendBtn = document.getElementById('lrSendBtn');
var liveChat = { ws: null, hbTimer: null, reconnectTimer: null, closed: false, stats: { packets: 0, op5: 0, op8: 0, inflateErr: 0, jsonErr: 0, lastErr: '', cmds: {}, sample: '' } };
var textEncoder = new TextEncoder();

function clearLiveChat() { lrChat.innerHTML = ''; }
function appendLiveChat(html, cls) {
  var nearBottom = lrChat.scrollHeight - lrChat.scrollTop - lrChat.clientHeight < 40;
  var el = document.createElement('div');
  el.className = 'lr-msg' + (cls ? ' ' + cls : '');
  el.innerHTML = html;
  lrChat.appendChild(el);
  while (lrChat.children.length > 80) lrChat.removeChild(lrChat.firstChild);
  if (nearBottom) lrChat.scrollTop = lrChat.scrollHeight;
}
function encodeWsPacket(op, body, protoVer) {
  var payload = typeof body === 'string' ? textEncoder.encode(body) : body;
  var total = 16 + payload.length;
  var buf = new ArrayBuffer(total);
  var dv = new DataView(buf);
  dv.setUint32(0, total, false);
  dv.setUint16(4, 16, false);
  dv.setUint16(6, protoVer || 1, false);
  dv.setUint32(8, op, false);
  dv.setUint32(12, 1, false);
  new Uint8Array(buf, 16).set(payload);
  return buf;
}
async function inflateZlibBytes(bytes) {
  var ds = new DecompressionStream('deflate');
  var stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function processLiveBuffer(bytes) {
  var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  var offset = 0;
  while (offset + 16 <= bytes.byteLength) {
    var total = dv.getUint32(offset, false);
    var headerLen = dv.getUint16(offset + 4, false);
    var protoVer = dv.getUint16(offset + 6, false);
    var op = dv.getUint32(offset + 8, false);
    if (total < 16 || offset + total > bytes.byteLength) break;
    var body = bytes.slice(offset + headerLen, offset + total);
    offset += total;
    liveChat.stats.packets++;
    if (op === 8) liveChat.stats.op8++;
    if (op === 5) {
      liveChat.stats.op5++;
      if (protoVer === 2) {
        try {
          var inflated = await inflateZlibBytes(body);
          await processLiveBuffer(inflated);
        } catch (e) {
          liveChat.stats.inflateErr++;
          liveChat.stats.lastErr = String(e).slice(0, 80);
        }
      } else if (protoVer === 3) {
        try {
          var ds = new DecompressionStream('brotli');
          var st = new Blob([body]).stream().pipeThrough(ds);
          var inf = new Uint8Array(await new Response(st).arrayBuffer());
          await processLiveBuffer(inf);
        } catch (e) {
          liveChat.stats.inflateErr++;
          liveChat.stats.lastErr = 'brotli:' + String(e).slice(0, 80);
        }
      } else {
        try {
          var obj = JSON.parse(new TextDecoder('utf-8').decode(body));
          handleLiveMessageObj(obj);
        } catch (e) {
          liveChat.stats.jsonErr++;
        }
      }
    }
  }
}
function handleLiveMessageObj(obj) {
  if (!obj || !obj.cmd) return;
  var cmd = String(obj.cmd);
  var cmdKey = cmd.split(':')[0];
  liveChat.stats.cmds[cmdKey] = (liveChat.stats.cmds[cmdKey] || 0) + 1;
  if (!liveChat.stats.sample && cmdKey === 'DANMU_MSG') liveChat.stats.sample = JSON.stringify(obj).slice(0, 320);
  if (cmd === 'DANMU_MSG' || cmd.indexOf('DANMU_MSG:') === 0) {
    var info = obj.info || [];
    var uname = (info[2] && info[2][1]) || '';
    var text = info[1] || '';
    appendLiveChat('<span class="u">' + esc(uname) + '</span>' + esc(text));
  } else if (cmd === 'SEND_GIFT') {
    var d = obj.data || {};
    appendLiveChat(esc(d.uname || '') + ' 投喂 ' + esc(d.giftName || '礼物') + ' ×' + esc(d.num || 1), 'gift');
  } else if (cmd === 'INTERACT_WORD') {
    var dd = obj.data || {};
    appendLiveChat(esc(dd.uname || '') + ' 进入直播间', 'enter');
  } else if (cmd === 'SUPER_CHAT_MESSAGE') {
    var sd = obj.data || {};
    var su = (sd.user_info && sd.user_info.uname) || '';
    appendLiveChat('[SC ¥' + esc(sd.price || '') + '] ' + esc(su) + '：' + esc(sd.message || ''), 'gift');
  }
}
function disconnectLiveDanmaku() {
  liveChat.closed = true;
  if (liveChat.hbTimer) { clearInterval(liveChat.hbTimer); liveChat.hbTimer = null; }
  if (liveChat.reconnectTimer) { clearTimeout(liveChat.reconnectTimer); liveChat.reconnectTimer = null; }
  if (liveChat.ws) {
    try { liveChat.ws.onclose = null; liveChat.ws.onmessage = null; liveChat.ws.close(); } catch (e) {}
    liveChat.ws = null;
  }
}
async function connectLiveDanmaku(room, token) {
  disconnectLiveDanmaku();
  liveChat.closed = false;
  clearLiveChat();
  try {
    var params = await signWbi({ id: room.roomid, type: 0, web_location: '444.8' });
    var json = await fetchJson('https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo', params, false);
    if (token !== state.liveToken || !state.liveRoomOpen) return;
    var info = json.data || {};
    var hostInfo = (info.host_list && info.host_list[0]) || { host: 'broadcastlv.chat.bilibili.com', wss_port: 443 };
    var url = 'wss://' + hostInfo.host + ':' + hostInfo.wss_port + '/sub';
    var ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    liveChat.ws = ws;
    ws.onopen = function () {
      if (token !== state.liveToken || liveChat.closed) { ws.close(); return; }
      var uid = Number(getCookie('DedeUserID') || 0);
      var auth = { uid: uid, roomid: Number(room.roomid), protover: 2, platform: 'web', type: 2, key: info.token || '' };
      ws.send(encodeWsPacket(7, JSON.stringify(auth), 1));
      if (liveChat.hbTimer) clearInterval(liveChat.hbTimer);
      liveChat.hbTimer = setInterval(function () {
        if (ws.readyState === 1) ws.send(encodeWsPacket(2, '[object Object]', 1));
      }, 30000);
      appendLiveChat('已连接直播间弹幕', 'sys');
    };
    ws.onmessage = function (ev) { processLiveBuffer(new Uint8Array(ev.data)); };
    ws.onclose = function () {
      if (liveChat.hbTimer) { clearInterval(liveChat.hbTimer); liveChat.hbTimer = null; }
      if (liveChat.closed || token !== state.liveToken || !state.liveRoomOpen) return;
      liveChat.reconnectTimer = setTimeout(function () {
        if (!liveChat.closed && token === state.liveToken && state.liveRoomOpen) connectLiveDanmaku(room, token);
      }, 3000);
    };
    ws.onerror = function () {};
  } catch (e) {
    appendLiveChat('弹幕连接失败：' + esc(e.message || ''), 'sys');
  }
}
function sendLiveDanmaku() {
  var msg = lrInput.value.trim();
  if (!msg) return;
  var csrf = getCookie('bili_jct');
  var uid = Number(getCookie('DedeUserID') || 0);
  if (!csrf || !uid) { showToast('请先登录后再发送弹幕'); return; }
  if (!state.currentRoom) return;
  var ws = liveChat.ws;
  if (!ws || ws.readyState !== 1) { showToast('弹幕尚未连接'); return; }
  var payload = {
    color: 16777215, fontsize: 25, mode: 1, msg: msg,
    rnd: Math.floor(Date.now() / 1000),
    roomid: Number(state.currentRoom.roomid),
    bubble: 0, csrf: csrf, uid: uid
  };
  ws.send(encodeWsPacket(5, JSON.stringify(payload), 1));
  lrInput.value = '';
}
lrSendBtn.addEventListener('click', sendLiveDanmaku);
lrInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendLiveDanmaku(); } });

lrBack.addEventListener('click', function () { closeLiveRoom(); });

