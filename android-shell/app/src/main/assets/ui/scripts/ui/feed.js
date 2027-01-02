/* ============ 首页推荐流 ============ */
function setSentinelLoading(el, text) {
  el.style.display = 'flex';
  el.innerHTML = '';
  el.appendChild(makeSpinner());
  var span = document.createElement('span');
  span.textContent = text;
  el.appendChild(span);
}
function isAdOrNonVideo(it) {
  if (!it || it.goto !== 'av' || !it.bvid) return true;
  if (it.is_ad || it.ad_info) return true;
  if (it.card_type && it.card_type !== 'av') return true;
  if (it.business_info && it.business_info.business_type) return true;
  return false;
}
function normalizeVideo(it) {
  var st = it.stat || {};
  return {
    bvid: it.bvid,
    aid: it.aid || 0,
    cid: it.cid,
    title: it.title || '',
    pic: httpsUrl(it.pic || ''),
    owner: (it.owner && it.owner.name) || '',
    ownerFace: httpsUrl((it.owner && it.owner.face) || ''),
    ownerMid: String((it.owner && it.owner.mid) || it.mid || ''),
    views: st.view || 0,
    danmaku: st.danmaku || it.danmaku || 0,
    reply: st.reply || it.reply || 0,
    pubdate: Number(it.pubdate || it.ctime || 0) || 0,
    duration: it.duration || 0
  };
}
/* 首页卡片热度标签：爆 / 热 / 高互动（最多 2 个；高互动与主热度标签并排时优先保留高互动） */
function computeVideoBadges(v) {
  if (!v) return [];
  var now = Math.floor(Date.now() / 1000);
  var pub = Number(v.pubdate) || 0;
  if (pub > 1e12) pub = Math.floor(pub / 1000);
  var ageH = pub > 0 ? Math.max(0, (now - pub) / 3600) : Infinity;
  var views = Number(v.views) || 0;
  var dm = Number(v.danmaku) || 0;
  var reply = Number(v.reply) || 0;
  var list = [];
  if (pub > 0 && ageH <= 6 && views >= 10000) list.push({ key: 'boom', label: '爆' });
  if (pub > 0 && ageH <= 72 && views >= 100000) list.push({ key: 'hot', label: '热' });
  if (dm + reply >= 1000) list.push({ key: 'interact', label: '高互动' });
  if (list.length > 2) {
    var inter = list.filter(function (x) { return x.key === 'interact'; })[0];
    var primary = list.filter(function (x) { return x.key !== 'interact'; })[0];
    return inter && primary ? [primary, inter] : list.slice(0, 2);
  }
  return list;
}
/* 爆 / 热 标签放封面右上角，与左上角 UP 主昵称角标同高；高互动保留在底部统计行右侧，避免两个标签挤在一起被截断 */
function videoThumbBadgesHtml(v) {
  var list = computeVideoBadges(v);
  var pick = list.filter(function (b) { return b.key === 'boom'; })[0] ||
    list.filter(function (b) { return b.key === 'hot'; })[0];
  if (!pick) return '';
  return '<span class="card-thumb-badges"><span class="card-badge ' + pick.key + '">' + esc(pick.label) + '</span></span>';
}
function videoMetaBadgesHtml(v) {
  var list = computeVideoBadges(v).filter(function (b) { return b.key === 'interact'; });
  if (!list.length) return '';
  return '<span class="card-badges">' + list.map(function (b) {
    return '<span class="card-badge ' + b.key + '">' + esc(b.label) + '</span>';
  }).join('') + '</span>';
}
function updateCardBadgesDom(el, v) {
  if (!el || !el.isConnected) return;
  var thumb = el.querySelector('.thumb-wrap');
  if (thumb) {
    var oldThumb = thumb.querySelector('.card-thumb-badges');
    var thumbHtml = videoThumbBadgesHtml(v);
    if (oldThumb) {
      if (!thumbHtml) oldThumb.remove();
      else oldThumb.outerHTML = thumbHtml;
    } else if (thumbHtml) {
      var durationEl = thumb.querySelector('.duration');
      if (durationEl) durationEl.insertAdjacentHTML('beforebegin', thumbHtml);
      else thumb.insertAdjacentHTML('beforeend', thumbHtml);
    }
  }
  var meta = el.querySelector('.card-meta');
  if (!meta) return;
  var old = meta.querySelector('.card-badges');
  var html = videoMetaBadgesHtml(v);
  if (old) {
    if (!html) old.remove();
    else old.outerHTML = html;
  } else if (html) {
    meta.insertAdjacentHTML('beforeend', html);
  }
}
/* 首页推荐接口的 stat 没有评论数：复用已有视频预取返回的 view.stat.reply 补齐（不新增请求） */
function enrichCardBadgesFromPrefetch(el, v) {
  if (!el || !v || !v.bvid) return;
  var rec = typeof getValidVideoPrefetch === 'function' ? getValidVideoPrefetch(v.bvid) : null;
  if (!rec) return;
  function apply(view) {
    if (!el.isConnected || !view) return;
    var st = view.stat || {};
    if (st.reply != null) v.reply = Number(st.reply) || 0;
    if (!v.danmaku && st.danmaku != null) v.danmaku = Number(st.danmaku) || 0;
    if (!v.views && st.view != null) v.views = Number(st.view) || 0;
    if (view.pubdate && !v.pubdate) v.pubdate = Number(view.pubdate) || 0;
    updateCardBadgesDom(el, v);
  }
  if (rec.view) apply(rec.view);
  else if (rec.viewP) {
    try { rec.viewP.then(apply, function () {}); } catch (e) {}
  }
}
async function fetchFeedPage() {
  state.freshIdx += 1;
  var data = await apiGet('https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd', {
    web_location: 1430650,
    y_num: 4,
    fresh_type: 4,
    feed_version: 'V8',
    fresh_idx_1h: 1,
    fetch_row: 1,
    fresh_idx: state.freshIdx,
    brush: 0,
    homepage_ver: 1,
    ps: 12
  }, { wbi: true });
  var items = (data && data.item) || [];
  if (!items.length) state.exhausted = true;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (isAdOrNonVideo(it)) continue;
    if (state.seen[it.bvid]) continue;
    state.seen[it.bvid] = true;
    state.buffer.push(normalizeVideo(it));
  }
}
async function takeVideos(count) {
  var tries = 0;
  while (state.buffer.length < count && tries < 5 && !state.exhausted) {
    await fetchFeedPage();
    tries++;
  }
  return state.buffer.splice(0, count);
}
function createCardEl(v, featured) {
  var el = document.createElement('article');
  el.className = 'card' + (featured ? ' featured' : '');
  el.dataset.bvid = v.bvid;
  el._video = v;
  el.innerHTML =
    '<div class="thumb-wrap">' +
      '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(v.pic) + '" alt="">' +
      '<div class="up-overlay"' + (v.ownerMid ? ' data-up-mid="' + esc(v.ownerMid) + '"' : '') + '>' +
        (v.ownerFace ? '<img class="up-ava" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(v.ownerFace) + '" alt="">' : '') +
        '<span class="up-name">' + esc(v.owner) + '</span>' +
        '<span class="up-live-dot" hidden></span>' +
      '</div>' +
      '<span class="duration">' + esc(formatDuration(v.duration)) + '</span>' +
      videoThumbBadgesHtml(v) +
    '</div>' +
    '<div class="card-body">' +
      '<div class="card-title">' + esc(v.title) + '</div>' +
      '<div class="card-meta">' +
        '<span class="card-stats"><span>▶ ' + esc(formatCount(v.views)) + '</span><span>弹 ' + esc(formatCount(v.danmaku)) + '</span></span>' +
        videoMetaBadgesHtml(v) +
      '</div>' +
    '</div>';
  el.addEventListener('click', function (e) {
    /* 整个 UP 角标（头像 + 昵称 + 留白）可点，进入 UP 个人主页；卡片其它区域仍打开视频 */
    var badge = e.target && e.target.closest ? e.target.closest('.up-overlay') : null;
    if (badge) {
      var mid = badge.getAttribute('data-up-mid');
      if (mid && /^\d+$/.test(mid) && typeof openUserProfilePage === 'function') {
        e.stopPropagation();
        openUserProfilePage(mid);
        return;
      }
    }
    var rect = el.querySelector('.thumb-wrap').getBoundingClientRect();
    openVideoOverlay(v.bvid, rect, v.pic);
  });
  if (typeof observeCardLiveDot === 'function') observeCardLiveDot(el, v.ownerMid);
  setupUpNameAnim(el);
  return el;
}
/* 首页卡片 UP 昵称展开动画：默认收起只露头像，每 5 秒展开显示昵称 3 秒；
   仅对进入视口的卡片计时，随机错开相位避免满屏同时展开 */
var upNameAnimObserver = null;
function setupUpNameAnim(el) {
  var overlay = el.querySelector('.up-overlay');
  if (!overlay) return;
  if (typeof IntersectionObserver !== 'function') {
    overlay.classList.add('up-open');
    return;
  }
  var COLLAPSED_MS = 5000;
  var EXPANDED_MS = 3000;
  var st = { timer: 0, visible: false, running: false };
  el.__upNameState = st;
  st.cycle = function (delay) {
    if (!st.visible || !st.running) return;
    clearTimeout(st.timer);
    st.timer = setTimeout(function () {
      if (!st.visible || !st.running) return;
      if (document.hidden) { st.cycle(COLLAPSED_MS); return; }
      overlay.classList.add('up-open');
      st.timer = setTimeout(function () {
        if (!st.visible || !st.running) return;
        overlay.classList.remove('up-open');
        st.cycle(COLLAPSED_MS);
      }, EXPANDED_MS);
    }, delay);
  };
  st.start = function () {
    if (st.running) return;
    st.running = true;
    st.cycle(Math.floor(Math.random() * COLLAPSED_MS));
  };
  st.stop = function () {
    st.running = false;
    clearTimeout(st.timer);
    overlay.classList.remove('up-open');
  };
  if (!upNameAnimObserver) {
    upNameAnimObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var s = en.target.__upNameState;
        if (!s) return;
        s.visible = en.isIntersecting;
        if (s.visible) s.start();
        else s.stop();
      });
    }, { rootMargin: '60px 0px' });
  }
  upNameAnimObserver.observe(el);
}
function resetUpNameObserver() {
  if (upNameAnimObserver) {
    try { upNameAnimObserver.disconnect(); } catch (e) {}
    upNameAnimObserver = null;
  }
  if (feedEl) {
    var cards = feedEl.querySelectorAll('.card');
    for (var i = 0; i < cards.length; i++) {
      var st = cards[i].__upNameState;
      if (st && st.stop) st.stop();
    }
  }
}
/* 首页偶尔混入直播卡片：缓存直播间池，每 7 个视频一批按概率尝试插入 1 张，不增加常规请求频率 */
var homeLivePool = { ts: 0, rooms: [], loading: false };
var HOME_LIVE_CHANCE = 0.55;
function fetchHomeLiveRoom() {
  if (homeLivePool.rooms.length) return Promise.resolve(homeLivePool.rooms.shift());
  if (homeLivePool.loading) return Promise.resolve(null);
  if (Date.now() - homeLivePool.ts < 60 * 1000) return Promise.resolve(null);
  homeLivePool.loading = true;
  return fetchJson('https://api.live.bilibili.com/xlive/web-interface/v1/index/getList', { platform: 'web' }, false).then(function (json) {
    homeLivePool.loading = false;
    homeLivePool.ts = Date.now();
    var modules = (json && json.data && json.data.room_list) || [];
    var rooms = [];
    var seen = {};
    modules.forEach(function (m) {
      (m.list || []).forEach(function (r) {
        if (!r || !r.roomid || r.is_ad) return;
        if (seen[r.roomid]) return;
        seen[r.roomid] = true;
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
    // 去重并打散，避免每次都是同一张
    for (var i = rooms.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = rooms[i]; rooms[i] = rooms[j]; rooms[j] = tmp;
    }
    homeLivePool.rooms = rooms.slice(0, 20);
    return homeLivePool.rooms.shift() || null;
  }, function () {
    homeLivePool.loading = false;
    homeLivePool.ts = Date.now();
    return null;
  });
}
function createHomeLiveCardEl(room, batchIdx) {
  var el = document.createElement('article');
  el.className = 'card home-live-card feed-in';
  el.dataset.roomid = String(room.roomid || '');
  el.dataset.batch = String(batchIdx);
  el.innerHTML =
    '<div class="home-live-thumb">' +
      '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(room.cover) + '" alt="">' +
      '<span class="home-live-tag"><i></i>直播中</span>' +
      '<span class="home-live-viewers">人气 ' + esc(formatCount(room.online)) + '</span>' +
    '</div>' +
    '<div class="home-live-info">' +
      '<div class="home-live-title">' + esc(room.title) + '</div>' +
      '<div class="home-live-up">' +
        (room.face ? '<img class="home-live-ava" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(room.face) + '" alt="">' : '') +
        '<span class="home-live-uname">' + esc(room.uname) + '</span>' +
        (room.area ? '<span class="home-live-area">' + esc(room.area) + '</span>' : '') +
      '</div>' +
    '</div>';
  el.addEventListener('click', function (e) {
    var badge = e.target && e.target.closest ? e.target.closest('.home-live-up') : null;
    if (badge && room.uid && /^\d+$/.test(room.uid) && typeof openUserProfilePage === 'function') {
      e.stopPropagation();
      openUserProfilePage(room.uid);
      return;
    }
    if (typeof openLiveRoom === 'function') openLiveRoom(room);
  });
  return el;
}
function maybeAppendHomeLiveCard(gen, batchIdx) {
  if (gen !== feedGen) return;
  if (Math.random() >= HOME_LIVE_CHANCE) return;
  fetchHomeLiveRoom().then(function (room) {
    if (!room || gen !== feedGen) return;
    var el = createHomeLiveCardEl(room, batchIdx);
    el.style.setProperty('--card-delay', '40ms');
    feedEl.appendChild(el);
  });
}
function appendBatch(videos) {
  var frag = document.createDocumentFragment();
  var batchIdx = state.batchCount;
  if (state.batchCount > 0) {
    var div = document.createElement('div');
    div.className = 'batch-divider';
    div.innerHTML = '<span>新的推荐</span>';
    frag.appendChild(div);
  }
  videos.forEach(function (v, i) {
    // 每批七个：第一个横跨两栏，其余依次排位
    var cardEl = createCardEl(v, i === 0);
    cardEl.dataset.batch = String(batchIdx);
    cardEl.classList.add('feed-in');
    cardEl.style.setProperty('--card-delay', (i * 55) + 'ms');
    frag.appendChild(cardEl);
  });
  state.batchCount++;
  feedEl.appendChild(frag);
  if (batchIdx > 0) releaseFeedOldBatchPrefetch(batchIdx);
  prefetchBatchVideos(videos, 30);
  setTimeout(function () {
    videos.forEach(function (v) {
      if (!v || !v.bvid) return;
      var el = feedEl.querySelector('.card[data-bvid="' + v.bvid + '"]');
      if (el) enrichCardBadgesFromPrefetch(el, v);
    });
  }, 80);
  maybeAppendHomeLiveCard(feedGen, batchIdx);
  setTimeout(function () {
    if (typeof commentMemoryPrefetchForVisibleCards === 'function') commentMemoryPrefetchForVisibleCards();
  }, 500);
}
var feedGen = 0;
async function loadNextBatch() {
  if (state.loading) return;
  state.loading = true;
  var gen = feedGen;
  sentinel.style.display = 'flex';
  setSentinelLoading(sentinel, '加载中…');
  try {
    var videos = await takeVideos(7);
    if (gen !== feedGen) return;
    if (!videos.length) {
      sentinel.style.display = 'flex';
      sentinel.innerHTML = '<span>没有更多了</span>';
      return;
    }
    appendBatch(videos);
    setSentinelLoading(sentinel, '加载中…');
  } catch (e) {
    if (gen !== feedGen) return;
    sentinel.innerHTML = '<span>加载失败：' + esc(e.message || '网络错误') + '，点击重试</span>';
    sentinel.onclick = function () { sentinel.onclick = null; loadNextBatch(); };
  } finally {
    if (gen === feedGen) state.loading = false;
  }
  if (gen !== feedGen) return;
  // 内容不足一屏时继续加载
  setTimeout(function () {
    if (gen === feedGen && !state.overlayOpen && state.activeTab === 'home' && document.documentElement.scrollHeight <= window.innerHeight + 80) {
      loadNextBatch();
    }
  }, 60);
}
function resetFeed() {
  feedGen++;
  if (typeof releaseAllVideoPrefetch === 'function') releaseAllVideoPrefetch();
  state.freshIdx = 0;
  state.batchCount = 0;
  state.buffer = [];
  state.seen = {};
  state.exhausted = false;
  state.loading = false;
  if (typeof resetCardLiveObserver === 'function') resetCardLiveObserver();
  resetUpNameObserver();
  feedEl.innerHTML = '';
  return loadNextBatch();
}
/* ============ 播放地址预取 + 前10秒内存预取（代理层缓存，不落盘） ============ */
var videoStartPrefetch = {};
var VIDEO_PREFETCH_TTL = 180000;
var VIDEO_PREFETCH_MAX = 24;
var PREFETCH_JOB_CONCURRENCY = 4;
var prefetchEpoch = 0;
var prefetchJobQueue = [];
var prefetchJobRunning = 0;
var PREFETCH_MAX_BYTES = 8 * 1024 * 1024;
function computePrefetchBytes(playurl, view) {
  var durl = playurl && playurl.durl && playurl.durl[0];
  if (!durl) return 0;
  var size = Number(durl.size) || 0;
  var durMs = Number(durl.length) || Number(playurl.timelength) || (Number(view && view.duration) * 1000) || 0;
  var wantMs = 10000;
  var bytes;
  if (size > 0 && durMs > 0) {
    bytes = Math.ceil(size * Math.min(wantMs, durMs) / durMs);
    bytes = Math.ceil(bytes * 1.06);
    if (bytes > size) bytes = size;
  } else {
    bytes = 2.5 * 1024 * 1024;
  }
  bytes = Math.max(64 * 1024, Math.min(PREFETCH_MAX_BYTES, Math.round(bytes)));
  return bytes;
}
function prefetchTrim() {
  var keys = Object.keys(videoStartPrefetch);
  if (keys.length <= VIDEO_PREFETCH_MAX) return;
  keys.sort(function (a, b) { return (videoStartPrefetch[a].ts || 0) - (videoStartPrefetch[b].ts || 0); });
  while (keys.length > VIDEO_PREFETCH_MAX) {
    var k = keys.shift();
    var old = videoStartPrefetch[k];
    delete videoStartPrefetch[k];
    if (old && old.proxyUrl && typeof releaseMediaProxyUrl === 'function') releaseMediaProxyUrl(old.proxyUrl);
  }
}
function resolvePrefetchPromises(rec, view, playurl) {
  if (!rec) return;
  if (rec._resolveView) {
    rec._resolveView(view === undefined ? (rec.view || null) : view);
    rec._resolveView = null;
  }
  if (rec._resolvePlayurl) {
    rec._resolvePlayurl(playurl === undefined ? (rec.playurl || null) : playurl);
    rec._resolvePlayurl = null;
  }
}
function enqueuePrefetchJob(rec, bvid, urgent) {
  var job = { rec: rec, bvid: bvid, urgent: !!urgent };
  if (urgent) prefetchJobQueue.unshift(job);
  else prefetchJobQueue.push(job);
  pumpPrefetchJobs();
}
function prioritizeVideoPrefetch(bvid) {
  if (!bvid) return;
  var rec = videoStartPrefetch[bvid];
  if (!rec || rec._jobStarted) return;
  for (var i = 0; i < prefetchJobQueue.length; i++) {
    if (prefetchJobQueue[i].rec === rec) {
      prefetchJobQueue.splice(i, 1);
      break;
    }
  }
  prefetchJobQueue.unshift({ rec: rec, bvid: bvid, urgent: true });
  pumpPrefetchJobs();
}
function pumpPrefetchJobs() {
  while (prefetchJobQueue.length) {
    var job = prefetchJobQueue[0];
    if (!job.rec || job.rec.gen !== prefetchEpoch || videoStartPrefetch[job.bvid] !== job.rec || job.rec._jobStarted) {
      prefetchJobQueue.shift();
      resolvePrefetchPromises(job.rec, null, null);
      continue;
    }
    if (!job.urgent && prefetchJobRunning >= PREFETCH_JOB_CONCURRENCY) break;
    prefetchJobQueue.shift();
    job.rec._jobStarted = true;
    prefetchJobRunning++;
    runPrefetchJob(job).then(function () {
      prefetchJobRunning--;
      pumpPrefetchJobs();
    }, function () {
      prefetchJobRunning--;
      pumpPrefetchJobs();
    });
  }
}
async function runPrefetchJob(job) {
  var rec = job.rec;
  var bvid = job.bvid;
  function valid() {
    return rec.gen === prefetchEpoch && videoStartPrefetch[bvid] === rec;
  }
  var view = null;
  var data = null;
  try {
    try {
      view = await apiGet('https://api.bilibili.com/x/web-interface/view', { bvid: bvid }, { timeoutMs: 12000 });
    } catch (e) {}
    if (rec.gen !== prefetchEpoch) return;
    rec.view = view || null;
    if (rec._resolveView) {
      rec._resolveView(rec.view);
      rec._resolveView = null;
    }
    if (!valid() || !view || !view.cid) return;
    /* 可见卡片的评论文本内存预存（不阻塞本任务，图片/表情仍懒加载） */
    if (typeof commentMemoryPrefetchOnView === 'function') {
      try { commentMemoryPrefetchOnView(view); } catch (e) {}
    }
    try {
      data = await apiGet('https://api.bilibili.com/x/player/wbi/playurl', {
        bvid: view.bvid || bvid, cid: view.cid, qn: 80, fnval: 1, fnver: 0, fourk: 0
      }, { wbi: true, timeoutMs: 15000 });
    } catch (e) {}
    if (rec.gen !== prefetchEpoch) return;
    rec.playurl = data || null;
    if (rec._resolvePlayurl) {
      rec._resolvePlayurl(rec.playurl);
      rec._resolvePlayurl = null;
    }
    if (!valid() || !data) return;
    var durl = data.durl && data.durl[0];
    var urls = collectMediaPlayUrls(durl);
    if (!urls.length) return;
    var bytes = computePrefetchBytes(data, view);
    if (bytes <= 0) return;
    var proxy = mediaProxyPrefetchStart(urls, bytes);
    if (!proxy) return;
    if (!valid()) {
      releaseMediaProxyUrl(proxy);
      return;
    }
    rec.proxyUrl = proxy;
    rec.prefetchBytes = bytes;
  } finally {
    resolvePrefetchPromises(rec, rec.view || null, rec.playurl || null);
  }
}
function prefetchVideoStart(bvid, urgent) {
  if (!bvid || typeof apiGet !== 'function') return null;
  var now = Date.now();
  var rec = videoStartPrefetch[bvid];
  if (rec && now - rec.ts < VIDEO_PREFETCH_TTL) {
    if (urgent) prioritizeVideoPrefetch(bvid);
    return rec;
  }
  var epoch = prefetchEpoch;
  rec = {
    ts: now, gen: epoch, bvid: bvid,
    view: null, viewP: null, playurl: null, playurlP: null,
    proxyUrl: '', prefetchBytes: 0, _jobStarted: false
  };
  rec.viewP = new Promise(function (resolve) { rec._resolveView = resolve; });
  rec.playurlP = new Promise(function (resolve) { rec._resolvePlayurl = resolve; });
  videoStartPrefetch[bvid] = rec;
  prefetchTrim();
  enqueuePrefetchJob(rec, bvid, !!urgent);
  return rec;
}
function getValidVideoPrefetch(bvid) {
  if (!bvid) return null;
  var rec = videoStartPrefetch[bvid];
  if (!rec) return null;
  if (Date.now() - rec.ts > VIDEO_PREFETCH_TTL) {
    if (rec.proxyUrl) releaseMediaProxyUrl(rec.proxyUrl);
    delete videoStartPrefetch[bvid];
    return null;
  }
  return rec;
}
function forgetVideoPrefetchProxy(proxyUrl) {
  if (!proxyUrl) return;
  Object.keys(videoStartPrefetch).forEach(function (k) {
    var rec = videoStartPrefetch[k];
    if (rec && rec.proxyUrl === proxyUrl) {
      rec.proxyUrl = '';
      rec.prefetchBytes = 0;
    }
  });
}
function releaseVideoPrefetchForBvid(bvid) {
  if (!bvid) return;
  var key = String(bvid);
  var rec = videoStartPrefetch[key];
  if (!rec) return;
  delete videoStartPrefetch[key];
  var proxy = rec.proxyUrl;
  rec.proxyUrl = '';
  rec.prefetchBytes = 0;
  resolvePrefetchPromises(rec, null, null);
  if (proxy) releaseMediaProxyUrl(proxy);
}
function releaseFeedOldBatchPrefetch(currentBatchIdx) {
  if (!feedEl) return;
  var cards = feedEl.querySelectorAll('.card[data-batch]');
  for (var i = 0; i < cards.length; i++) {
    var batch = Number(cards[i].getAttribute('data-batch'));
    if (batch < currentBatchIdx) {
      var bvid = cards[i].getAttribute('data-bvid');
      if (bvid) {
        releaseVideoPrefetchForBvid(bvid);
        if (typeof commentMemoryPrefetchDropBvid === 'function') commentMemoryPrefetchDropBvid(bvid);
      }
    }
  }
}
function releaseAllVideoPrefetch() {
  if (typeof commentMemoryPrefetchClear === 'function') commentMemoryPrefetchClear();
  prefetchEpoch++;
  var old = videoStartPrefetch;
  videoStartPrefetch = {};
  Object.keys(old).forEach(function (k) {
    var rec = old[k];
    if (!rec) return;
    if (rec.proxyUrl) releaseMediaProxyUrl(rec.proxyUrl);
    resolvePrefetchPromises(rec, null, null);
  });
  var queued = prefetchJobQueue;
  prefetchJobQueue = [];
  queued.forEach(function (job) { resolvePrefetchPromises(job.rec, null, null); });
}
async function fetchViewWithPrefetch(bvid) {
  var rec = getValidVideoPrefetch(bvid);
  if (rec) {
    if (rec.view) return rec.view;
    if (rec.viewP) {
      try { var v = await rec.viewP; if (v) return v; } catch (e) {}
    }
  }
  return apiGet('https://api.bilibili.com/x/web-interface/view', { bvid: bvid });
}
async function fetchPlayurlWithPrefetch(view) {
  var bvid = view && (view.bvid || '');
  var rec = bvid ? getValidVideoPrefetch(bvid) : null;
  if (rec) {
    if (rec.playurl) return rec.playurl;
    if (rec.playurlP) {
      try { var d = await rec.playurlP; if (d) return d; } catch (e) {}
    }
  }
  return apiGet('https://api.bilibili.com/x/player/wbi/playurl', {
    bvid: view.bvid, cid: view.cid, qn: 80, fnval: 1, fnver: 0, fourk: 0
  }, { wbi: true, timeoutMs: 15000 });
}
function prefetchBatchVideos(videos, delay) {
  setTimeout(function () {
    if (state.activeTab !== 'home' || state.overlayOpen || state.liveRoomOpen) return;
    (videos || []).forEach(function (v) {
      if (v && v.bvid) prefetchVideoStart(v.bvid);
    });
  }, delay == null ? 300 : delay);
}
function prefetchFirstVisibleCard() {
  if (state.activeTab !== 'home' || state.overlayOpen || state.liveRoomOpen) return;
  if (!feedEl) return;
  var cards = feedEl.querySelectorAll('.card[data-bvid]');
  var hits = 0;
  for (var i = 0; i < cards.length && hits < 2; i++) {
    var r = cards[i].getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
    var bvid = cards[i].getAttribute('data-bvid');
    if (!bvid) continue;
    prefetchVideoStart(bvid);
    hits++;
  }
}

// 滚动到接近底部时加载下一批 7 个
var scrollScheduled = false;
window.addEventListener('scroll', function () {
  if (scrollScheduled) return;
  scrollScheduled = true;
  requestAnimationFrame(function () {
    scrollScheduled = false;
    if (state.loading || state.overlayOpen || state.liveRoomOpen || state.activeTab !== 'home') return;
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 600) {
      loadNextBatch();
    }
  });
}, { passive: true });

/* ============ 下拉刷新（顶部下滑超过阈值触发） + 首页下滑保持进入流视频 ============ */
var pull = { startY: 0, dist: 0, active: false, refreshing: false };
var PULL_THRESHOLD = 62;
var PULL_DEAD_ZONE = 96; // 顶部下滑先走一段空白缓冲，超过后才显示刷新指示
function setPullVisual(y, visible) {
  if (!visible) {
    pullIndicator.classList.remove('visible');
    pullIndicator.style.transform = 'translate(-50%, -26px) scale(0.9)';
    return;
  }
  pullIndicator.classList.add('visible');
  pullIndicator.style.transition = 'none';
  pullIndicator.style.transform = 'translate(-50%, ' + Math.round(y) + 'px) scale(1)';
}
document.addEventListener('touchstart', function (e) {
  if ((state.activeTab !== 'home' && state.activeTab !== 'live') || state.overlayOpen || state.liveRoomOpen || pull.refreshing) return;
  /* 全屏浮层（设置页/背景编辑器等）打开时，触摸属于浮层自身，不得触发下拉刷新/长按进流 */
  if (typeof settingsPage !== 'undefined' && settingsPage && !settingsPage.hidden) return;
  if (typeof bgEditorMask !== 'undefined' && bgEditorMask && !bgEditorMask.hidden) return;
  if (e.touches.length !== 1) return;
  if (window.scrollY > 0) return;
  if (typeof flowState !== 'undefined' && flowState.open) return;
  pull.startY = e.touches[0].clientY;
  pull.active = true;
  pull.dist = 0;
  if (state.activeTab === 'home') {
    flowHoldReset(false);
    flowHold.active = true;
    flowHold.touchId = e.touches[0].identifier;
    flowHold.startY = e.touches[0].clientY;
    flowHold.card = flowHoldCardAt(e.target);
    if (!flowHold.card) flowHold.active = false;
  }
}, { passive: true });
document.addEventListener('touchmove', function (e) {
  if (!pull.active) return;
  var t = null;
  if (e.touches && e.touches.length) {
    for (var i = 0; i < e.touches.length; i++) {
      if (flowHold.active && e.touches[i].identifier === flowHold.touchId) { t = e.touches[i]; break; }
    }
    if (!t) t = e.touches[0];
  }
  if (!t) return;
  if (flowHold.active && !flowHold.triggered) {
    var fdy = t.clientY - flowHold.startY;
    if (fdy >= FLOW_HOLD_START_DIST) {
      if (!flowHold.startedAt) flowHoldBegin();
    } else if (flowHold.startedAt && fdy < FLOW_HOLD_MIN_DIST) {
      flowHoldCancel();
    }
  }
  var dy = t.clientY - pull.startY;
  var raw = dy - PULL_DEAD_ZONE;
  if (flowHold.startedAt && e.cancelable) e.preventDefault();
  if (raw <= 0) {
    pull.dist = 0;
    pullSpinner.style.display = 'none';
    setPullVisual(0, false);
    return;
  }
  if (e.cancelable) e.preventDefault();
  pull.dist = Math.min(raw * 0.52, 88);
  pullSpinner.style.display = 'none';
  pullText.textContent = pull.dist >= PULL_THRESHOLD ? '松开刷新' : '下拉刷新';
  setPullVisual(pull.dist * 0.55 - 8, true);
}, { passive: false });
function endPull() {
  if (flowHold.active && !flowHold.triggered) {
    flowHoldCancel();
    flowHoldReset(false);
  }
  if (!pull.active) return;
  pull.active = false;
  pullIndicator.style.transition = '';
  if (pull.dist >= PULL_THRESHOLD && !pull.refreshing) {
    pull.refreshing = true;
    pullSpinner.style.display = 'inline-block';
    pullText.textContent = '刷新中…';
    pullIndicator.classList.add('visible');
    pullIndicator.style.transform = 'translate(-50%, 18px) scale(1)';
    var refreshTask = state.activeTab === 'live' ? loadLiveHome(true) : resetFeed();
    Promise.resolve(refreshTask).then(function () {
      pull.refreshing = false;
      pullSpinner.style.display = 'none';
      pull.dist = 0;
      setPullVisual(0, false);
    }).catch(function () {
      pull.refreshing = false;
      pullSpinner.style.display = 'none';
      setPullVisual(0, false);
    });
  } else {
    pull.dist = 0;
    setPullVisual(0, false);
  }
}
document.addEventListener('touchend', endPull, { passive: true });
document.addEventListener('touchcancel', endPull, { passive: true });

