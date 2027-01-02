/* ============ 他人主页（公开视角） / 关注 / 缓存 ============ */
var UP_CACHE_PREFIX = 'bili_up_profile_v1_';
var UP_CACHE_INDEX = 'bili_up_profile_index_v1';
var UP_CACHE_TTL = 10 * 60 * 1000;
var UP_PAGE_SIZE = 30;
var userProfilePage = document.getElementById('userProfilePage');
var upScrollEl = document.getElementById('upScroll');
var upBodyEl = document.getElementById('upBody');
var upBackBtn = document.getElementById('upBackBtn');
var upSelfTag = document.getElementById('upSelfTag');
var upPageTitle = document.getElementById('upPageTitle');
function upEmptyVideos() {
  return { items: [], page: 0, hasMore: false, total: 0, loaded: false, loading: false, error: '', ts: 0 };
}
var upProfileState = {
  visible: false, mid: '', token: 0, isSelf: false, selfView: false,
  info: null, stat: null, relationAttr: 0, followed: false,
  live: null,
  infoLoading: false, infoError: '', cache: null,
  tab: 'videos', order: 'pubdate', signExpanded: false,
  videos: { pubdate: upEmptyVideos(), click: upEmptyVideos() },
  collections: { loaded: false, loading: false, error: '', items: [], ts: 0 },
  expandedCollections: {},
  followBusy: false
};
function upOwnMid() {
  return String((state.userInfo && state.userInfo.mid) || getCookie('DedeUserID') || '');
}
function upAttrFollowed(attr) {
  return (Number(attr || 0) & 2) !== 0;
}
function upCacheRead(mid) {
  try {
    var obj = JSON.parse(localStorage.getItem(UP_CACHE_PREFIX + mid) || 'null');
    return obj && typeof obj === 'object' ? obj : null;
  } catch (e) { return null; }
}
function upTouchCacheIndex(mid) {
  try {
    var arr = JSON.parse(localStorage.getItem(UP_CACHE_INDEX) || '[]');
    if (!Array.isArray(arr)) arr = [];
    arr = [String(mid)].concat(arr.filter(function (x) { return String(x) !== String(mid); }));
    while (arr.length > 20) {
      var old = arr.pop();
      try { localStorage.removeItem(UP_CACHE_PREFIX + old); } catch (e) {}
    }
    localStorage.setItem(UP_CACHE_INDEX, JSON.stringify(arr));
  } catch (e) {}
}
function upWriteCacheObj(mid, obj) {
  if (!mid || !obj) return;
  try {
    localStorage.setItem(UP_CACHE_PREFIX + mid, JSON.stringify(obj));
    upTouchCacheIndex(mid);
  } catch (e) {}
}
function upPersistHeader() {
  var st = upProfileState;
  if (!st.mid || !st.cache) return;
  st.cache.headerTs = Date.now();
  if (st.info) st.cache.info = st.info;
  if (st.stat) st.cache.stat = st.stat;
  st.cache.relationAttr = Number(st.relationAttr) || 0;
  upWriteCacheObj(st.mid, st.cache);
}
function upPersistVideos(order) {
  var st = upProfileState;
  if (!st.mid || !st.cache) return;
  var v = st.videos[order];
  if (!v || !v.loaded) return;
  if (!st.cache.videos || typeof st.cache.videos !== 'object') st.cache.videos = {};
  st.cache.videos[order] = {
    ts: v.ts || Date.now(), items: v.items, page: v.page,
    hasMore: !!v.hasMore, total: v.total || v.items.length
  };
  upWriteCacheObj(st.mid, st.cache);
}
function upPersistCollections() {
  var st = upProfileState;
  if (!st.mid || !st.cache) return;
  st.cache.collections = { ts: st.collections.ts || Date.now(), items: st.collections.items || [] };
  upWriteCacheObj(st.mid, st.cache);
}
function upRestoreVideoState(cached) {
  var v = upEmptyVideos();
  if (cached && Array.isArray(cached.items)) {
    v.items = cached.items;
    v.page = Number(cached.page) || (cached.items.length ? 1 : 0);
    v.hasMore = !!cached.hasMore;
    v.total = Number(cached.total) || cached.items.length;
    v.loaded = true;
    v.ts = Number(cached.ts) || 0;
  }
  return v;
}
function upRestoreStateFromCache(mid, cache) {
  var st = upProfileState;
  st.cache = cache || {};
  st.info = cache && cache.info ? cache.info : null;
  st.stat = cache && cache.stat ? cache.stat : null;
  st.relationAttr = cache ? (Number(cache.relationAttr) || 0) : 0;
  st.followed = upAttrFollowed(st.relationAttr);
  st.videos.pubdate = upRestoreVideoState(cache && cache.videos && cache.videos.pubdate);
  st.videos.click = upRestoreVideoState(cache && cache.videos && cache.videos.click);
  st.collections = { loaded: false, loading: false, error: '', items: [], ts: 0 };
  if (cache && cache.collections && Array.isArray(cache.collections.items)) {
    st.collections.loaded = true;
    st.collections.items = cache.collections.items;
    st.collections.ts = Number(cache.collections.ts) || 0;
  }
}
function upVideoCardHtml(it) {
  var dur = (typeof it.length === 'string' && it.length) ? it.length : formatDuration(it.length || 0);
  return '<div class="card up-vcard" data-up-video="' + esc(it.bvid) + '">' +
    '<div class="thumb-wrap">' +
      '<img loading="lazy" referrerpolicy="no-referrer" src="' + esc(it.pic) + '" alt="">' +
      '<span class="duration">' + esc(dur) + '</span>' +
    '</div>' +
    '<div class="card-body">' +
      '<div class="card-title">' + esc(it.title) + '</div>' +
      '<div class="card-meta"><span class="up-play">▶ ' + esc(formatCount(it.play)) + '</span><span>' + esc(formatDate(it.created)) + '</span></div>' +
    '</div>' +
  '</div>';
}
function upCurrentVideoState() {
  return upProfileState.videos[upProfileState.order] || upEmptyVideos();
}
function upRenderLiveCapsule() {
  var host = document.getElementById('upLiveCapsuleHost');
  if (!host) return;
  var live = upProfileState.live;
  if (!live || !live.live || !live.roomid) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  if (!host.firstChild) {
    host.innerHTML = '<button type="button" class="up-live-capsule" id="upLiveCapsule" aria-label="正在直播，进入直播间">' +
      '<span class="up-live-capsule-dot"></span><span>正在直播，进入直播间</span></button>';
  }
  host.hidden = false;
}
function upLoadLiveStatus(mid, token) {
  if (typeof getUpLiveInfo !== 'function') return;
  Promise.resolve(getUpLiveInfo(mid)).then(function (info) {
    if (token !== upProfileState.token || !upProfileState.visible || upProfileState.mid !== String(mid)) return;
    upProfileState.live = info && info.live ? info : null;
    upRenderLiveCapsule();
  }, function () {});
}
function upOpenLiveRoom() {
  var st = upProfileState;
  var live = st.live;
  if (!live || !live.live || !live.roomid) return;
  if (typeof openLiveRoom !== 'function') return;
  var info = st.info || {};
  openLiveRoom({
    roomid: live.roomid,
    title: live.title || '',
    uname: info.name || '',
    face: httpsUrl(info.face || ''),
    uid: st.mid,
    cover: live.cover || '',
    online: live.online || 0,
    area: live.area || ''
  });
}
function upRenderHeader() {
  var host = document.getElementById('upHeaderHost');
  if (!host) return;
  var st = upProfileState;
  if (!st.info) {
    if (st.infoLoading) {
      host.innerHTML = '<div class="up-state"><span class="spinner"></span><span>加载用户资料…</span></div>';
    } else {
      host.innerHTML = '<div class="up-state"><span>' + esc(st.infoError || '用户资料加载失败') + '</span><button type="button" data-up-retry="header">重新加载</button></div>';
    }
    return;
  }
  var info = st.info;
  var face = httpsUrl(info.face || '');
  var verifyClass = userVerifyClassName({ official_verify: info.official || null }, false);
  var vipText = '';
  var vip = info.vip || {};
  if (Number(vip.type) > 0 && Number(vip.status) === 1 && vip.label && vip.label.text) vipText = vip.label.text;
  var signText = String(info.sign || '').trim();
  var canExpand = signText.length > 42 || signText.split('\n').length > 2;
  var signHtml = signText
    ? '<div class="up-sign' + (canExpand && !st.signExpanded ? ' clamped' : '') + (canExpand ? ' expandable' : '') + '" data-up-sign>' + esc(signText) + '</div>'
    : '<div class="up-sign up-sign-empty">暂无个性签名</div>';
  var following = st.stat && st.stat.following != null ? st.stat.following : (info.attention != null ? info.attention : null);
  var follower = st.stat && st.stat.follower != null ? st.stat.follower : (info.fans != null ? info.fans : null);
  var vst = upCurrentVideoState();
  var thirdLabel = '投稿';
  var thirdVal = info.like_num != null ? info.like_num : (vst.total || info.archive_count || null);
  if (info.like_num != null) thirdLabel = '获赞';
  var followHtml = '';
  if (!st.isSelf) {
    followHtml = '<button type="button" class="up-follow-btn' + (st.followed ? ' following' : '') + '" id="upFollowBtn"' + (st.followBusy ? ' disabled' : '') + '>' + (st.followed ? '已关注' : '关注') + '</button>';
  }
  host.innerHTML =
    '<div class="up-card">' +
      '<div class="up-head-row">' +
        '<img class="up-avatar" referrerpolicy="no-referrer" src="' + esc(face) + '" alt="">' +
        '<div class="up-head-main">' +
          '<div class="up-name-row">' +
            '<span class="up-name' + verifyClass + '">' + esc(info.name || '未知用户') + '</span>' +
            ((typeof hardcoreStatus === 'function' && hardcoreStatus(st.mid || info.mid) === true)
              ? '<span class="user-badge hardcore">硬核会员</span>' : '') +
            (vipText ? '<span class="user-badge vip">' + esc(vipText) + '</span>' : '') +
          '</div>' +
          (settings.hideUid === 'on' ? '' : '<div class="up-uid">UID ' + esc(info.mid || st.mid) + (info.level != null ? ' · LV' + esc(info.level) : '') + '</div>') +
        '</div>' +
        followHtml +
      '</div>' +
      signHtml +
      '<div class="up-stats">' +
        '<div class="up-stat"><b>' + esc(following != null ? formatCount(following) : '--') + '</b><span>关注</span></div>' +
        '<div class="up-stat"><b id="upFollowerNum">' + esc(follower != null ? formatCount(follower) : '--') + '</b><span>粉丝</span></div>' +
        '<div class="up-stat"><b>' + esc(thirdVal != null ? formatCount(thirdVal) : '--') + '</b><span>' + thirdLabel + '</span></div>' +
      '</div>' +
    '</div>';
  if (typeof hardcoreRefresh === 'function') hardcoreRefresh(st.mid || info.mid);
}
function upRenderTabs() {
  var host = document.getElementById('upTabs');
  if (!host) return;
  host.innerHTML =
    '<button type="button" class="up-tab' + (upProfileState.tab === 'videos' ? ' active' : '') + '" data-up-tab="videos">投稿</button>' +
    '<button type="button" class="up-tab' + (upProfileState.tab === 'collections' ? ' active' : '') + '" data-up-tab="collections">合集</button>';
}
function upUpdateSentinel() {
  var s = document.getElementById('upSentinel');
  if (!s) return;
  var vst = upCurrentVideoState();
  if (vst.loading && vst.items.length) {
    s.style.display = 'flex';
    s.innerHTML = '<span class="spinner"></span><span>加载中…</span>';
  } else if (vst.error && vst.items.length) {
    s.style.display = 'flex';
    s.innerHTML = '<span data-up-retry="more" style="color:var(--accent)">加载失败，点击重试</span>';
  } else if (vst.hasMore) {
    s.style.display = 'flex';
    s.innerHTML = '<span>继续上滑加载更多</span>';
  } else if (vst.items.length) {
    s.style.display = 'flex';
    s.innerHTML = '<span>没有更多了</span>';
  } else {
    s.style.display = 'none';
    s.innerHTML = '';
  }
}
function upRenderVideosTab() {
  var host = document.getElementById('upTabBody');
  if (!host) return;
  var st = upProfileState;
  var vst = st.videos[st.order];
  var html = '<div class="up-list-head">' +
    '<span class="up-list-title">投稿' + (vst.loaded && vst.total ? ' ' + esc(formatCount(vst.total)) : '') + '</span>' +
    '<div class="up-sort">' +
      '<button type="button" class="up-sort-btn' + (st.order === 'pubdate' ? ' active' : '') + '" data-up-order="pubdate">最新</button>' +
      '<button type="button" class="up-sort-btn' + (st.order === 'click' ? ' active' : '') + '" data-up-order="click">最热</button>' +
    '</div>' +
  '</div>';
  if (vst.loading && !vst.items.length) {
    html += '<div class="up-state"><span class="spinner"></span><span>投稿加载中…</span></div>';
  } else if (vst.error && !vst.items.length) {
    html += '<div class="up-state"><span>' + esc(vst.error) + '</span><button type="button" data-up-retry="videos">重新加载</button></div>';
  } else if (!vst.items.length && vst.loaded) {
    html += '<div class="up-state">该用户暂无公开投稿</div>';
  } else {
    html += '<div class="feed up-feed" id="upVideoGrid">' + vst.items.map(upVideoCardHtml).join('') + '</div>' +
      '<div class="sentinel" id="upSentinel"></div>';
  }
  host.innerHTML = html;
  upUpdateSentinel();
}
function upRenderCollectionsTab() {
  var host = document.getElementById('upTabBody');
  if (!host) return;
  var cst = upProfileState.collections;
  if (cst.loading && !cst.items.length) {
    host.innerHTML = '<div class="up-state"><span class="spinner"></span><span>合集加载中…</span></div>';
    return;
  }
  if (cst.error && !cst.items.length) {
    host.innerHTML = '<div class="up-state"><span>' + esc(cst.error) + '</span><button type="button" data-up-retry="collections">重新加载</button></div>';
    return;
  }
  if (!cst.items.length && cst.loaded) {
    host.innerHTML = '<div class="up-state">暂无公开合集</div>';
    return;
  }
  var html = '<div class="up-col-list">';
  cst.items.forEach(function (col, idx) {
    var expanded = !!upProfileState.expandedCollections[col.id || idx];
    var archivesHtml = (col.archives && col.archives.length)
      ? col.archives.map(function (a) {
          return '<div class="up-col-video" data-up-video="' + esc(a.bvid) + '">' +
            '<img class="up-col-vthumb" loading="lazy" referrerpolicy="no-referrer" src="' + esc(a.pic) + '" alt="">' +
            '<div class="up-col-vmain"><div class="up-col-vtitle">' + esc(a.title) + '</div>' +
            '<div class="up-col-vmeta">▶ ' + esc(formatCount(a.play)) + (a.duration ? ' · ' + esc(formatDuration(a.duration)) : '') + '</div></div>' +
          '</div>';
        }).join('')
      : '<div class="up-col-vmeta" style="padding:10px 0">该合集暂无可显示的投稿</div>';
    html += '<div class="up-col-card' + (expanded ? ' expanded' : '') + '" data-up-col-index="' + idx + '">' +
      '<button type="button" class="up-col-head" data-up-col-toggle="' + idx + '">' +
        (col.cover ? '<img class="up-col-cover" loading="lazy" referrerpolicy="no-referrer" src="' + esc(col.cover) + '" alt="">' : '<div class="up-col-cover"></div>') +
        '<div class="up-col-info">' +
          '<div class="up-col-name">' + esc((col.kind === 'season' ? '合集 · ' : '系列 · ') + col.name) + '</div>' +
          '<div class="up-col-meta">' + esc(col.total || (col.archives && col.archives.length) || 0) + ' 个视频</div>' +
          (col.desc ? '<div class="up-col-desc">' + esc(col.desc) + '</div>' : '') +
        '</div>' +
        '<span class="up-col-arrow">▾</span>' +
      '</button>' +
      '<div class="up-col-videos"' + (expanded ? '' : ' hidden') + '>' + archivesHtml + '</div>' +
    '</div>';
  });
  html += '</div>';
  host.innerHTML = html;
}
function upRenderTabBody() {
  if (upProfileState.tab === 'collections') upRenderCollectionsTab();
  else upRenderVideosTab();
}
function upRenderAll() {
  upRenderHeader();
  upRenderTabs();
  upRenderTabBody();
}
function upUpdateFollowUI() {
  var st = upProfileState;
  var btn = document.getElementById('upFollowBtn');
  if (btn) {
    btn.classList.toggle('following', st.followed);
    btn.textContent = st.followed ? '已关注' : '关注';
    btn.disabled = !!st.followBusy;
  }
  var f = document.getElementById('upFollowerNum');
  if (f) f.textContent = st.stat && st.stat.follower != null ? formatCount(st.stat.follower) : '--';
}
async function fetchUpHeader(mid, token, silent) {
  var st = upProfileState;
  if (!silent) {
    st.infoLoading = true;
    st.infoError = '';
    upRenderHeader();
  }
  try {
    var infoP = apiGet('https://api.bilibili.com/x/space/wbi/acc/info', { mid: mid }, { wbi: true, timeoutMs: 12000 });
    var statP = apiGet('https://api.bilibili.com/x/relation/stat', { vmid: mid }, { timeoutMs: 10000 }).catch(function () { return null; });
    var relP = fetchJson('https://api.bilibili.com/x/relation', { fid: mid }, true, { timeoutMs: 10000 }).catch(function () { return null; });
    var info = await infoP;
    if (token !== st.token || !st.visible || st.mid !== String(mid)) return;
    st.info = info || null;
    st.infoLoading = false;
    st.infoError = '';
    /* acc/info 自带 is_senior_member（硬核会员），直接写入缓存，免重复请求 */
    if (info && typeof hardcoreSeed === 'function' && info.is_senior_member !== undefined) {
      hardcoreSeed(String(mid), Number(info.is_senior_member) === 1);
    }
    upRenderHeader();
    var pair = await Promise.all([statP, relP]);
    if (token !== st.token || !st.visible || st.mid !== String(mid)) return;
    if (pair[0]) st.stat = pair[0];
    var rel = pair[1];
    if (rel && rel.code === 0 && rel.data) {
      st.relationAttr = Number(rel.data.attribute) || 0;
      st.followed = upAttrFollowed(st.relationAttr);
    }
    upPersistHeader();
    upRenderHeader();
  } catch (e) {
    if (token !== st.token || !st.visible || st.mid !== String(mid)) return;
    st.infoLoading = false;
    if (!silent || !st.info) st.infoError = e && e.message ? e.message : '加载失败';
    upRenderHeader();
  }
}
function upAppendVideoCards(items) {
  var grid = document.getElementById('upVideoGrid');
  if (!grid) { upRenderVideosTab(); return; }
  var tmp = document.createElement('div');
  tmp.innerHTML = items.map(upVideoCardHtml).join('');
  while (tmp.firstChild) grid.appendChild(tmp.firstChild);
}
async function loadUpVideos(mid, token, order, page, opts) {
  opts = opts || {};
  var st = upProfileState;
  var vst = st.videos[order];
  if (!vst || vst.loading) return;
  if (page > 1 && !vst.hasMore) return;
  var silent = !!opts.silent && vst.items.length > 0;
  vst.loading = true;
  vst.error = '';
  if (!silent) {
    if (page <= 1) upRenderVideosTab();
    else upUpdateSentinel();
  }
  try {
    var data = await apiGet('https://api.bilibili.com/x/space/wbi/arc/search', {
      mid: mid, pn: page, ps: UP_PAGE_SIZE, order: order
    }, { wbi: true, timeoutMs: 15000 });
    if (token !== st.token || !st.visible || st.mid !== String(mid)) { vst.loading = false; return; }
    var list = (data && data.list && data.list.vlist) || [];
    var total = Number(data && data.page && data.page.count) || 0;
    var mapped = list.map(function (v) {
      return {
        bvid: v.bvid || '', title: v.title || '', pic: httpsUrl(v.pic || ''),
        play: Number(v.play) || 0, created: Number(v.created) || 0,
        length: v.length || (v.duration != null ? Number(v.duration) : 0)
      };
    }).filter(function (x) { return x.bvid; });
    if (page > 1) vst.items = vst.items.concat(mapped); else vst.items = mapped;
    vst.page = page;
    vst.total = total || vst.items.length;
    vst.hasMore = mapped.length > 0 && (total ? vst.items.length < total : mapped.length >= UP_PAGE_SIZE);
    vst.loaded = true;
    vst.loading = false;
    vst.ts = Date.now();
    vst.error = '';
    upPersistVideos(order);
    if (st.tab === 'videos' && st.order === order) {
      if (page > 1) { upAppendVideoCards(mapped); upUpdateSentinel(); }
      else upRenderVideosTab();
      upRenderHeader();
    }
  } catch (e) {
    if (token !== st.token || !st.visible || st.mid !== String(mid)) { vst.loading = false; return; }
    vst.loading = false;
    vst.error = e && e.message ? e.message : '加载失败';
    if (st.tab === 'videos' && st.order === order) {
      if (page > 1) upUpdateSentinel(); else upRenderVideosTab();
    }
  }
}
function upMapCollection(raw, kind) {
  var meta = (raw && raw.meta) || {};
  var archives = (raw && Array.isArray(raw.archives) ? raw.archives : []).map(function (a) {
    return {
      bvid: a.bvid || '', title: a.title || '', pic: httpsUrl(a.pic || ''),
      play: Number(a.stat && a.stat.view) || 0, duration: Number(a.duration) || 0
    };
  }).filter(function (x) { return x.bvid; });
  return {
    id: kind + '_' + (meta.season_id || meta.series_id || meta.name || Math.random()),
    kind: kind,
    name: meta.name || meta.title || '合集',
    cover: httpsUrl(meta.cover || (archives[0] && archives[0].pic) || ''),
    desc: meta.description || '',
    total: Number(meta.total) || archives.length,
    archives: archives
  };
}
async function loadUpCollections(mid, token, silent) {
  var st = upProfileState;
  var cst = st.collections;
  if (cst.loading) return;
  var hideLoading = !!silent && cst.items.length > 0;
  cst.loading = true;
  cst.error = '';
  if (!hideLoading && st.tab === 'collections') upRenderCollectionsTab();
  try {
    var json = await fetchJson('https://api.bilibili.com/x/polymer/web-space/seasons_series_list', {
      mid: mid, page_num: 1, page_size: 20
    }, true, { timeoutMs: 12000 });
    if (token !== st.token || !st.visible || st.mid !== String(mid)) { cst.loading = false; return; }
    if (json.code !== 0) throw new Error(json.message || ('请求失败 (' + json.code + ')'));
    var lists = (json.data && json.data.items_lists) || {};
    var items = [];
    (lists.seasons_list || []).forEach(function (s) { if (s && s.meta) items.push(upMapCollection(s, 'season')); });
    (lists.series_list || []).forEach(function (s) { if (s && s.meta) items.push(upMapCollection(s, 'series')); });
    cst.items = items;
    cst.loaded = true;
    cst.loading = false;
    cst.error = '';
    cst.ts = Date.now();
    upPersistCollections();
    if (st.tab === 'collections') upRenderCollectionsTab();
  } catch (e) {
    if (token !== st.token || !st.visible || st.mid !== String(mid)) { cst.loading = false; return; }
    cst.loading = false;
    cst.error = e && e.message ? e.message : '加载失败';
    if (st.tab === 'collections') upRenderCollectionsTab();
  }
}
async function toggleUpFollow() {
  var st = upProfileState;
  if (!st.info || st.isSelf || st.followBusy) return;
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var mid = st.mid;
  var target = !st.followed;
  var prevAttr = st.relationAttr;
  var prevStat = st.stat ? Object.assign({}, st.stat) : null;
  st.followBusy = true;
  st.followed = target;
  st.relationAttr = target ? (prevAttr === 6 ? 6 : 2) : 0;
  if (st.stat) {
    var cur = Number(st.stat.follower) || 0;
    st.stat.follower = Math.max(0, cur + (target ? 1 : -1));
  }
  upUpdateFollowUI();
  upPersistHeader();
  try {
    await postForm('https://api.bilibili.com/x/relation/modify', {
      fid: mid, act: target ? 1 : 2, re_src: 11, csrf: csrf
    });
    if (upProfileState.mid === mid && upProfileState.visible) {
      showToast(target ? '已关注' : '已取消关注');
    }
  } catch (e) {
    if (upProfileState.mid === mid && upProfileState.visible) {
      st.followed = !target;
      st.relationAttr = prevAttr;
      st.stat = prevStat;
      upPersistHeader();
      upUpdateFollowUI();
      showToast((target ? '关注' : '取消关注') + '失败：' + (e && e.message ? e.message : e));
    }
  } finally {
    if (upProfileState.mid === mid) {
      st.followBusy = false;
      if (upProfileState.visible) upUpdateFollowUI();
    }
  }
}
function openVideoFromUpProfile(bvid) {
  if (!bvid) return;
  if (userProfilePage) userProfilePage.classList.add('under-video');
  if (state.overlayOpen) {
    state.currentBvid = bvid;
    overlay.hidden = false;
    overlayScroll.scrollTop = 0;
    resetVideoPage();
    setVideoCover(findCoverForBvid(bvid));
    loadVideoPage(bvid);
  } else {
    openVideoOverlay(bvid, null, '');
  }
}
function openUserProfilePage(mid, opts) {
  mid = String(mid == null ? '' : mid).trim();
  if (!/^\d+$/.test(mid)) return;
  opts = opts || {};
  /* 进入他人主页时暂停视频（从评论区/评论详情进入同样生效，返回后保持暂停） */
  try {
    if (typeof videoEl !== 'undefined' && videoEl && !videoEl.paused) videoEl.pause();
  } catch (e) {}
  try { closePluginMenu && closePluginMenu(); } catch (e) {}
  try { closePluginDock && closePluginDock(); } catch (e) {}
  var st = upProfileState;
  st.token += 1;
  var token = st.token;
  st.visible = true;
  st.mid = mid;
  st.selfView = !!opts.selfView;
  st.isSelf = upOwnMid() === mid;
  st.infoLoading = false;
  st.infoError = '';
  st.live = null;
  upRenderLiveCapsule();
  st.tab = 'videos';
  st.order = 'pubdate';
  st.signExpanded = false;
  st.expandedCollections = {};
  st.followBusy = false;
  st.collections = { loaded: false, loading: false, error: '', items: [], ts: 0 };
  st.videos = { pubdate: upEmptyVideos(), click: upEmptyVideos() };
  var cache = upCacheRead(mid);
  upRestoreStateFromCache(mid, cache);
  if (userProfilePage) {
    userProfilePage.classList.remove('under-video');
    /* 评论详情页（z-index 310）之上打开时抬高层级，避免被评论详情盖住 */
    userProfilePage.classList.toggle('above-detail', !!state.detailOpen);
    userProfilePage.hidden = false;
  }
  if (upSelfTag) upSelfTag.hidden = !st.isSelf;
  if (upPageTitle) upPageTitle.textContent = st.isSelf ? '我的主页 · 他人视角' : '用户主页';
  if (upBodyEl) {
    upBodyEl.innerHTML = '<div id="upHeaderHost"></div><div class="up-tabs" id="upTabs"></div><div id="upTabBody"></div>';
  }
  if (upScrollEl) upScrollEl.scrollTop = 0;
  upRenderAll();
  var now = Date.now();
  var headerFresh = !!(cache && cache.headerTs && now - cache.headerTs < UP_CACHE_TTL);
  if (!cache || !cache.info) {
    fetchUpHeader(mid, token, false);
  } else if (!headerFresh) {
    fetchUpHeader(mid, token, true);
  }
  upLoadLiveStatus(mid, token);
  var vst = st.videos[st.order];
  if (!vst.loaded) {
    loadUpVideos(mid, token, st.order, 1);
  } else if (!vst.ts || now - vst.ts >= UP_CACHE_TTL) {
    loadUpVideos(mid, token, st.order, 1, { silent: true });
  }
}
function closeUserProfilePage() {
  if (!userProfilePage || userProfilePage.hidden) return false;
  upProfileState.visible = false;
  upProfileState.token += 1;
  upProfileState.live = null;
  upRenderLiveCapsule();
  userProfilePage.hidden = true;
  userProfilePage.classList.remove('under-video');
  userProfilePage.classList.remove('above-detail');
  return true;
}
if (upBackBtn) upBackBtn.addEventListener('click', function () { closeUserProfilePage(); });
var upPageHeaderEl = userProfilePage ? userProfilePage.querySelector('.up-page-header') : null;
if (upPageHeaderEl) upPageHeaderEl.addEventListener('click', function (e) {
  var cap = e.target && e.target.closest ? e.target.closest('#upLiveCapsule') : null;
  if (!cap) return;
  e.stopPropagation();
  upOpenLiveRoom();
});
if (upBodyEl) {
  upBodyEl.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var st = upProfileState;
    var retry = t.closest('[data-up-retry]');
    if (retry) {
      var kind = retry.getAttribute('data-up-retry');
      if (kind === 'header') fetchUpHeader(st.mid, st.token, false);
      else if (kind === 'videos') loadUpVideos(st.mid, st.token, st.order, 1);
      else if (kind === 'collections') loadUpCollections(st.mid, st.token, false);
      else if (kind === 'more') loadUpVideos(st.mid, st.token, st.order, upCurrentVideoState().page + 1);
      return;
    }
    if (t.closest('.up-follow-btn')) { toggleUpFollow(); return; }
    var signEl = t.closest('.up-sign.expandable');
    if (signEl) {
      st.signExpanded = !st.signExpanded;
      upRenderHeader();
      return;
    }
    var tabBtn = t.closest('[data-up-tab]');
    if (tabBtn) {
      var tab = tabBtn.getAttribute('data-up-tab');
      if (tab !== 'videos' && tab !== 'collections') return;
      st.tab = tab;
      upRenderTabs();
      upRenderTabBody();
      if (upScrollEl) upScrollEl.scrollTop = 0;
      if (tab === 'collections') {
        var cst = st.collections;
        if (!cst.loading && (!cst.loaded || !cst.ts || Date.now() - cst.ts >= UP_CACHE_TTL)) {
          loadUpCollections(st.mid, st.token, cst.loaded && cst.items.length > 0);
        }
      }
      return;
    }
    var orderBtn = t.closest('[data-up-order]');
    if (orderBtn) {
      var order = orderBtn.getAttribute('data-up-order');
      if (order !== 'pubdate' && order !== 'click') return;
      if (st.order === order) return;
      st.order = order;
      if (upScrollEl) upScrollEl.scrollTop = 0;
      upRenderTabBody();
      var ov = st.videos[order];
      if (!ov.loading && (!ov.loaded || !ov.ts || Date.now() - ov.ts >= UP_CACHE_TTL)) {
        loadUpVideos(st.mid, st.token, order, 1, { silent: ov.loaded && ov.items.length > 0 });
      }
      return;
    }
    var colToggle = t.closest('[data-up-col-toggle]');
    if (colToggle) {
      var idx = colToggle.getAttribute('data-up-col-toggle');
      var card = colToggle.closest('.up-col-card');
      var col = st.collections.items[Number(idx)];
      if (!card || !col) return;
      var key = col.id || idx;
      var expanded = !card.classList.contains('expanded');
      card.classList.toggle('expanded', expanded);
      upProfileState.expandedCollections[key] = expanded;
      var box = card.querySelector('.up-col-videos');
      if (box) box.hidden = !expanded;
      return;
    }
    var vcard = t.closest('[data-up-video]');
    if (vcard) {
      openVideoFromUpProfile(vcard.getAttribute('data-up-video'));
      return;
    }
  });
}
if (upScrollEl) {
  upScrollEl.addEventListener('scroll', function () {
    var st = upProfileState;
    if (!st.visible || st.tab !== 'videos') return;
    var vst = st.videos[st.order];
    if (!vst || !vst.loaded || vst.loading || !vst.hasMore) return;
    if (upScrollEl.scrollHeight - upScrollEl.scrollTop - upScrollEl.clientHeight < 260) {
      loadUpVideos(st.mid, st.token, st.order, vst.page + 1);
    }
  }, { passive: true });
}
/* 我的主页：双击头像进入自己的公开视角（他人视角） */
(function bindOwnProfileDoubleTap() {
  var lastTap = 0;
  profileContent.addEventListener('click', function (e) {
    var av = e.target && e.target.closest ? e.target.closest('.profile-avatar') : null;
    if (!av || av.classList.contains('profile-avatar-placeholder')) return;
    var now = Date.now();
    if (now - lastTap < 360) {
      lastTap = 0;
      var u = state.userInfo;
      if (u && u.mid) openUserProfilePage(String(u.mid), { selfView: true });
    } else {
      lastTap = now;
    }
  });
})();

