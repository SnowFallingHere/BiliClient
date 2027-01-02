/* ============ 独立搜索页 ============ */
var SEARCH_HISTORY_KEY = 'bili_search_history';
var searchPage = document.getElementById('searchPage');
var searchScrollEl = document.getElementById('searchScroll');
var searchResultsEl = document.getElementById('searchResults');
var searchEmptyEl = document.getElementById('searchEmpty');
var searchMoreBtn = document.getElementById('searchMore');
var searchInput = document.getElementById('searchInput');
var searchClearBtn = document.getElementById('searchClear');
var searchSubmitBtn = document.getElementById('searchSubmit');
var searchBackBtn = document.getElementById('searchBack');
var searchSuggestEl = document.getElementById('searchSuggest');
var searchFilterNote = document.getElementById('searchFilterNote');
var searchTabsEl = document.getElementById('searchTabs');
var searchFiltersEl = document.getElementById('searchFilters');
var searchState = {
  visible: false,
  query: '',
  groups: [],
  tab: 'all',
  filters: { order: 'totalrank', duration: 0, timeDays: 0, minDm: 0 },
  liveOrder: 'relevance',
  seq: 0,
  abort: null,
  scrollTop: 0,
  fromVideo: false,
  videoSession: 0,
  returnWhenVideoCloses: false,
  loading: false
};
function loadSearchHistory() {
  try {
    var a = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function addSearchHistory(q) {
  var list = loadSearchHistory().filter(function (x) { return x !== q; });
  list.unshift(q);
  list = list.slice(0, 10);
  try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list)); } catch (e) {}
}
function decodeSearchTitle(s) {
  return String(s || '').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, function (m, n) { try { return String.fromCharCode(Number(n)); } catch (e) { return m; } });
}
function parseSearchDuration(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  var s = String(v || '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  var parts = s.split(':').map(Number);
  if (parts.some(function (x) { return !isFinite(x); })) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}
function normalizeSearchItem(it) {
  var dm = Number(it.video_review);
  if (!isFinite(dm)) dm = Number(it.danmaku) || 0;
  return {
    bvid: it.bvid,
    title: decodeSearchTitle(it.title || ''),
    pic: httpsUrl(it.pic || ''),
    author: it.author || (it.owner && it.owner.name) || '',
    play: Number(it.play) || 0,
    dm: dm,
    pubdate: Number(it.pubdate) || 0,
    duration: parseSearchDuration(it.duration)
  };
}
function searchItemIsAd(it) {
  if (!it) return true;
  if (it.is_ad === 1 || it.is_ad === true) return true;
  if (it.ad_info && typeof it.ad_info === 'object' && Object.keys(it.ad_info).length) return true;
  if (it.ad_info && typeof it.ad_info !== 'object' && it.ad_info) return true;
  return false;
}
function normalizeSearchLiveItem(it, relRank) {
  return {
    roomid: Number(it.roomid) || 0,
    uid: String(it.uid || it.mid || ''),
    title: decodeSearchTitle(it.title || ''),
    uname: decodeSearchTitle(it.uname || ''),
    face: httpsUrl(it.uface || ''),
    cover: httpsUrl(it.cover || it.user_cover || it.keyframe || it.pic || ''),
    online: Number(it.online) || 0,
    area: it.area_v2_name || it.area || it.cate_name || '',
    live_status: it.live_status,
    relRank: relRank
  };
}
function searchLiveToRoom(it) {
  return {
    roomid: it.roomid,
    title: it.title || '',
    uname: it.uname || '',
    face: it.face || '',
    uid: it.uid || '',
    cover: it.cover || '',
    online: it.online || 0,
    area: it.area || ''
  };
}
function renderSearchLiveCard(it, compact) {
  return '<div class="search-live-card' + (compact ? ' compact' : '') + '" data-roomid="' + esc(it.roomid) + '" data-uid="' + esc(it.uid) + '">' +
    '<div class="search-live-thumb">' +
      '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(it.cover) + '" alt="">' +
      '<span class="live-pill"><i class="live-pill-dot"></i>直播中</span>' +
      '<span class="live-viewers">观众 ' + esc(formatCount(it.online)) + '</span>' +
    '</div>' +
    '<div class="search-live-info">' +
      '<div class="search-live-title">' + esc(it.title) + '</div>' +
      '<div class="search-live-up">' +
        (it.face ? '<img class="sl-ava" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(it.face) + '" alt="">' : '') +
        '<span class="sl-uname">' + esc(it.uname) + '</span>' +
        (it.area ? '<span class="sl-area">' + esc(it.area) + '</span>' : '') +
      '</div>' +
      '<div class="search-live-meta"><span class="live-now"><i></i>正在直播</span><span class="live-count">人气 ' + esc(formatCount(it.online)) + '</span></div>' +
    '</div>' +
  '</div>';
}
function sortSearchLiveItems(items) {
  var order = searchState.liveOrder;
  return items.slice().sort(function (a, b) {
    if (order === 'popular') return (b.online || 0) - (a.online || 0) || (a.relRank || 0) - (b.relRank || 0);
    return (a.relRank || 0) - (b.relRank || 0);
  });
}
function searchHasStrongLiveIntent() {
  var q = String(searchState.query || '').trim().toLowerCase();
  if (!q) return false;
  if (/(直播|直播间|主播|开播|首播|生放送|live)/i.test(q)) return true;
  var groups = searchState.groups || [];
  for (var gi = 0; gi < groups.length; gi++) {
    var g = groups[gi];
    var kw = String(g.keyword || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!kw) continue;
    var items = g.liveItems || [];
    for (var li = 0; li < items.length && li < 4; li++) {
      var un = String(items[li].uname || '').trim().toLowerCase().replace(/\s+/g, '');
      if (un && un === kw) return true;
    }
  }
  return false;
}
function renderSearchLiveStrip(g, limit) {
  if (!g) return '';
  var items = g.liveItems || [];
  if (!items.length) return '';
  var sorted = sortSearchLiveItems(items).slice(0, limit || 6);
  return '<div class="search-live-block search-live-strip-block">' +
    '<div class="search-live-head">' +
      '<span class="sl-title"><i class="live-head-dot"></i>相关直播</span>' +
      (g.liveTotal ? '<span class="sl-total">' + esc(formatCount(g.liveTotal)) + '</span>' : '') +
      '<button type="button" class="sl-more" data-search-tab="live">全部直播 ›</button>' +
    '</div>' +
    '<div class="search-live-strip">' + sorted.map(function (it) { return renderSearchLiveCard(it, true); }).join('') + '</div>' +
  '</div>';
}
var searchFilterCollapseTimer = 0;
function updateSearchFilterSpace() {
  var h = 0;
  try {
    if (searchFiltersEl && !searchFiltersEl.hidden) h = searchFiltersEl.offsetHeight || 0;
  } catch (e) { h = 0; }
  if (searchScrollEl) searchScrollEl.style.setProperty('--search-filter-space', h + 'px');
}
function expandSearchFilters() {
  if (searchFilterCollapseTimer) {
    clearTimeout(searchFilterCollapseTimer);
    searchFilterCollapseTimer = 0;
  }
  if (searchFiltersEl) searchFiltersEl.classList.remove('collapsed');
}
function collapseSearchFilters() {
  if (!searchFiltersEl || searchFiltersEl.hidden) return;
  searchFiltersEl.classList.add('collapsed');
}
function syncSearchTabUI() {
  if (searchTabsEl) {
    Array.prototype.forEach.call(searchTabsEl.querySelectorAll('[data-search-tab]'), function (b) {
      var active = b.getAttribute('data-search-tab') === searchState.tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }
  if (searchFiltersEl) searchFiltersEl.hidden = searchState.tab === 'live';
  updateSearchFilterSpace();
}
function switchSearchTab(tab) {
  if (tab !== 'all' && tab !== 'video' && tab !== 'live') return;
  if (searchState.tab === tab) return;
  searchState.tab = tab;
  syncSearchTabUI();
  expandSearchFilters();
  updateSearchFilterSpace();
  if (searchScrollEl) searchScrollEl.scrollTop = 0;
  renderSearchResults();
}
function renderSearchLiveBlock(g) {
  if (!g) return '';
  var items = g.liveItems || [];
  if (!items.length && g.liveStatus !== 'loading' && g.liveStatus !== 'error') return '';
  if (!items.length && g.liveStatus === 'loading') {
    return '<div class="search-live-block"><div class="search-live-head"><span class="sl-title"><i class="live-head-dot"></i>相关直播</span><span class="sl-total">直播加载中…</span></div></div>';
  }
  if (!items.length && g.liveStatus === 'error') {
    return '<div class="search-live-block"><div class="search-live-head"><span class="sl-title"><i class="live-head-dot"></i>相关直播</span><span class="sl-total">直播加载失败</span></div></div>';
  }
  var order = searchState.liveOrder;
  var sorted = sortSearchLiveItems(items);
  var sortBtns = '<div class="search-live-sort">' +
    '<button type="button" data-live-order="relevance" class="' + (order === 'relevance' ? 'active' : '') + '">相关度</button>' +
    '<button type="button" data-live-order="popular" class="' + (order === 'popular' ? 'active' : '') + '">观众数</button>' +
  '</div>';
  return '<div class="search-live-block">' +
    '<div class="search-live-head">' +
      '<span class="sl-title"><i class="live-head-dot"></i>相关直播</span>' +
      (g.liveTotal ? '<span class="sl-total">' + esc(formatCount(g.liveTotal)) + ' 个直播间</span>' : '') +
      sortBtns +
    '</div>' +
    '<div class="search-live-list">' + sorted.map(function (it) { return renderSearchLiveCard(it, false); }).join('') + '</div>' +
  '</div>';
}
function appendSearchLiveItems(g, items) {
  items.forEach(function (it) {
    var key = String(it.roomid || '');
    if (!key || g.liveSeen[key]) return;
    g.liveSeen[key] = true;
    g.liveItems.push(it);
  });
}
function syncFilterUI() {
  var f = searchState.filters;
  Array.prototype.forEach.call(document.querySelectorAll('#searchOrderRow button'), function (b) { b.classList.toggle('active', b.getAttribute('data-order') === f.order); });
  Array.prototype.forEach.call(document.querySelectorAll('#searchDurationRow button'), function (b) { b.classList.toggle('active', Number(b.getAttribute('data-duration')) === f.duration); });
  Array.prototype.forEach.call(document.querySelectorAll('#searchTimeRow button'), function (b) { b.classList.toggle('active', Number(b.getAttribute('data-time')) === f.timeDays); });
  Array.prototype.forEach.call(document.querySelectorAll('#searchDmRow button'), function (b) { b.classList.toggle('active', Number(b.getAttribute('data-min-dm')) === f.minDm); });
}
function renderSearchSuggest() {
  if (!searchState.visible) return;
  var q = searchInput.value.trim();
  var hist = loadSearchHistory();
  var list = q ? hist.filter(function (h) { return h !== q && h.toLowerCase().indexOf(q.toLowerCase()) >= 0; }) : hist;
  if (!list.length) { searchSuggestEl.hidden = true; searchSuggestEl.innerHTML = ''; return; }
  searchSuggestEl.innerHTML = '<div class="search-suggest-title">' + (q ? '搜索建议' : '最近搜索') + '</div><div class="search-suggest-list">' +
    list.slice(0, 10).map(function (h) { return '<button type="button" class="search-chip" data-q="' + esc(h) + '">' + esc(h) + '</button>'; }).join('') + '</div>';
  searchSuggestEl.hidden = false;
}
function hideSearchSuggest() { searchSuggestEl.hidden = true; }
function searchVideoItemHtml(item) {
  return '<div class="search-item" data-bvid="' + esc(item.bvid) + '">' +
    '<div class="search-thumb"><img loading="lazy" referrerpolicy="no-referrer" src="' + esc(item.pic) + '" alt=""><span class="duration">' + esc(formatDuration(item.duration)) + '</span></div>' +
    '<div class="search-info"><div class="search-title">' + esc(item.title) + '</div>' +
    '<div class="search-meta"><span class="sm-up">UP · ' + esc(item.author) + '</span><span>▶ ' + esc(formatCount(item.play)) + '</span><span>弹 ' + esc(formatCount(item.dm)) + '</span><span>' + esc(formatDate(item.pubdate)) + '</span></div></div>' +
  '</div>';
}
function searchEmptyText(tab) {
  if (tab === 'live') return '没有找到相关直播';
  if (tab === 'video') return '没有找到相关视频';
  return '没有找到相关内容';
}
function renderSearchResults() {
  syncSearchTabUI();
  var f = searchState.filters;
  var tab = searchState.tab || 'all';
  var strongLive = tab === 'all' && searchHasStrongLiveIntent();
  var html = '';
  var totalVisible = 0;
  var anyMore = false;
  searchState.groups.forEach(function (g) {
    var liveCount = (g.liveItems || []).length;
    var visible = g.results.filter(function (it) { return !f.minDm || it.dm >= f.minDm; });
    if (tab === 'live') {
      if (g.liveStatus === 'loading' && !liveCount) {
        html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">直播搜索中…</span></div>';
        return;
      }
      if (g.liveStatus === 'error' && !liveCount) {
        html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">直播加载失败：' + esc(g.liveError || '') + '</span></div>';
        return;
      }
      totalVisible += liveCount;
      if (g.liveHasMore) anyMore = true;
      html += '<div class="search-group" data-gidx="' + g.index + '">' +
        '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">共约 ' + esc(formatCount(g.liveTotal || liveCount)) + ' 个直播间 · 已加载 ' + liveCount + ' 个</span></div>' +
        renderSearchLiveBlock(g) +
      '</div>';
      return;
    }
    if (tab === 'video') {
      if (g.status === 'loading' && !g.results.length) {
        html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">搜索中…</span></div>';
        return;
      }
      if (g.error && !g.results.length) {
        html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">加载失败：' + esc(g.error) + '</span></div>';
        return;
      }
      totalVisible += visible.length;
      if (g.hasMore) anyMore = true;
      html += '<div class="search-group" data-gidx="' + g.index + '">' +
        '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">' +
        (f.minDm
          ? '筛选后 ' + visible.length + ' / 已加载 ' + g.results.length + ' 条'
          : '共约 ' + formatCount(g.total || g.results.length) + ' 条 · 已加载 ' + g.results.length + ' 条') +
        '</span></div>';
      if (!visible.length) {
        html += '<div class="search-empty">' + (f.minDm ? '当前已加载结果中没有满足弹幕数条件的视频' : '没有找到相关视频') + '</div>';
      } else {
        visible.forEach(function (item) { html += searchVideoItemHtml(item); });
      }
      html += '</div>';
      return;
    }
    /* 综合：视频为主；直播默认横向条插在前两条视频之后，强直播意图时少量前置 */
    if (g.status === 'loading' && !g.results.length && !liveCount) {
      html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">搜索中…</span></div>';
      return;
    }
    if (g.error && !g.results.length && !liveCount) {
      html += '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">加载失败：' + esc(g.error) + '</span></div>';
      return;
    }
    totalVisible += visible.length + liveCount;
    if (g.hasMore || g.liveHasMore) anyMore = true;
    html += '<div class="search-group" data-gidx="' + g.index + '">' +
      '<div class="search-group-head"><span class="sg-kw">' + esc(g.keyword) + '</span><span class="sg-count">' +
      (f.minDm
        ? '筛选后 ' + visible.length + ' / 已加载 ' + g.results.length + ' 条'
        : '共约 ' + formatCount(g.total || g.results.length) + ' 条 · 已加载 ' + g.results.length + ' 条') +
      '</span></div>';
    if (strongLive) html += renderSearchLiveStrip(g, 4);
    if (g.status === 'loading' && !g.results.length) {
      html += '<div class="search-empty search-video-loading"><span class="spinner"></span>视频搜索中…</div>';
      if (!strongLive && liveCount) html += renderSearchLiveStrip(g, 6);
    } else if (!visible.length) {
      if (liveCount) {
        if (!strongLive) html += renderSearchLiveStrip(g, 6);
      } else {
        html += '<div class="search-empty">' + (f.minDm ? '当前已加载结果中没有满足弹幕数条件的视频' : '没有找到相关视频') + '</div>';
      }
    } else {
      visible.forEach(function (item, vi) {
        html += searchVideoItemHtml(item);
        if (!strongLive && vi === 1 && liveCount) html += renderSearchLiveStrip(g, 6);
      });
      if (!strongLive && visible.length === 1 && liveCount) html += renderSearchLiveStrip(g, 6);
    }
    html += '</div>';
  });
  searchResultsEl.innerHTML = html;
  searchFilterNote.textContent = f.minDm ? '弹幕数仅过滤当前已加载结果' : '';
  searchMoreBtn.hidden = !anyMore || searchState.loading;
  searchMoreBtn.disabled = !!searchState.loading;
  searchMoreBtn.textContent = searchState.loading ? '加载中…' : '加载更多';
  var noGroups = !searchState.groups.length;
  var allLoaded = searchState.groups.every(function (g) { return tab === 'live' ? g.liveStatus !== 'loading' : g.status !== 'loading'; });
  if (noGroups && !searchState.loading) {
    searchEmptyEl.hidden = false;
    searchEmptyEl.textContent = searchState.query ? searchEmptyText(tab) : '输入关键词开始搜索';
  } else if (!searchState.loading && allLoaded && totalVisible === 0) {
    searchEmptyEl.hidden = false;
    searchEmptyEl.textContent = searchEmptyText(tab);
  } else {
    searchEmptyEl.hidden = true;
  }
}
function abortSearchRequest() {
  if (searchState.abort) {
    try { searchState.abort.abort(); } catch (e) {}
    searchState.abort = null;
  }
}
async function requestSearchPage(group, page, signal) {
  var f = searchState.filters;
  var params = { search_type: 'video', keyword: group.keyword, page: page, page_size: 20, order: f.order };
  if (f.duration > 0) params.duration = f.duration;
  if (f.timeDays > 0) {
    var now = Math.floor(Date.now() / 1000);
    params.pubtime_begin_s = now - f.timeDays * 86400;
    params.pubtime_end_s = now;
  }
  var data = await apiGet('https://api.bilibili.com/x/web-interface/wbi/search/type', params, { wbi: true, signal: signal, timeoutMs: 15000 });
  var list = Array.isArray(data && data.result) ? data.result : [];
  var minTs = f.timeDays > 0 ? Math.floor(Date.now() / 1000) - f.timeDays * 86400 : 0;
  var items = [];
  list.forEach(function (it) {
    if (searchItemIsAd(it) || !it.bvid) return;
    if (minTs && Number(it.pubdate) && Number(it.pubdate) < minTs) return;
    items.push(normalizeSearchItem(it));
  });
  var numPages = data && data.numPages != null ? Number(data.numPages) : null;
  var hasMore = numPages != null ? (isFinite(numPages) && page < numPages) : list.length >= 20;
  return { items: items, hasMore: hasMore, total: Number(data && data.numResults) || items.length };
}
async function requestSearchLivePage(group, page, signal) {
  var data = await apiGet('https://api.bilibili.com/x/web-interface/wbi/search/type', {
    search_type: 'live_room', keyword: group.keyword, page: page, page_size: 20
  }, { wbi: true, signal: signal, timeoutMs: 15000 });
  var list = Array.isArray(data && data.result) ? data.result : [];
  var base = (page - 1) * 20;
  var items = [];
  list.forEach(function (it, idx) {
    if (!it || !it.roomid) return;
    if (searchItemIsAd(it) || it.is_ad) return;
    if (it.live_status != null && Number(it.live_status) !== 1) return;
    var norm = normalizeSearchLiveItem(it, base + idx);
    if (!norm.roomid) return;
    items.push(norm);
  });
  var numPages = data && data.numPages != null ? Number(data.numPages) : null;
  var hasMore = numPages != null ? (isFinite(numPages) && page < numPages) : list.length >= 20;
  return { items: items, hasMore: hasMore, total: Number(data && data.numResults) || items.length };
}
function resetSearchGroups(groups) {
  groups.forEach(function (g, idx) {
    g.index = idx; g.page = 1; g.results = []; g.seen = {}; g.hasMore = true; g.status = 'idle'; g.error = ''; g.total = 0;
    g.livePage = 1; g.liveItems = []; g.liveSeen = {}; g.liveHasMore = true; g.liveStatus = 'idle'; g.liveError = ''; g.liveTotal = 0;
  });
  searchState.groups = groups;
}
function appendSearchItems(g, items) {
  items.forEach(function (it) {
    if (g.seen[it.bvid]) return;
    g.seen[it.bvid] = true;
    g.results.push(it);
  });
}
async function submitSearch() {
  var raw = searchInput.value.trim();
  if (!raw) { renderSearchSuggest(); return; }
  var keywords = raw.split(/[\s\u3000]+/).filter(Boolean);
  if (!keywords.length) return;
  addSearchHistory(raw);
  hideSearchSuggest();
  abortSearchRequest();
  var seq = ++searchState.seq;
  var controller = new AbortController();
  searchState.abort = controller;
  searchState.query = raw;
  searchState.loading = true;
  resetSearchGroups(keywords.map(function (k) { return { keyword: k }; }));
  searchState.scrollTop = 0;
  searchScrollEl.scrollTop = 0;
  expandSearchFilters();
  renderSearchResults();
  for (var i = 0; i < searchState.groups.length; i++) {
    if (seq !== searchState.seq) return;
    var g = searchState.groups[i];
    g.status = 'loading';
    g.liveStatus = 'loading';
    renderSearchResults();
    var videoTask = requestSearchPage(g, 1, controller.signal).then(
      function (r) { return { ok: true, res: r }; },
      function (e) { return { ok: false, err: e }; }
    );
    var liveTask = requestSearchLivePage(g, 1, controller.signal).then(
      function (r) { return { ok: true, res: r }; },
      function (e) { return { ok: false, err: e }; }
    );
    var pair = await Promise.all([videoTask, liveTask]);
    if (seq !== searchState.seq) return;
    var vOut = pair[0], lOut = pair[1];
    if (vOut.ok && vOut.res) {
      appendSearchItems(g, vOut.res.items);
      g.total = vOut.res.total;
      g.hasMore = vOut.res.hasMore;
      g.status = 'done';
      g.error = '';
    } else {
      if (vOut.err && vOut.err.kind === 'abort') return;
      g.status = 'error';
      g.error = (vOut.err && vOut.err.message) || '加载失败';
    }
    if (lOut.ok && lOut.res) {
      appendSearchLiveItems(g, lOut.res.items);
      g.liveTotal = lOut.res.total;
      g.liveHasMore = lOut.res.hasMore;
      g.liveStatus = 'done';
      g.liveError = '';
    } else {
      if (lOut.err && lOut.err.kind === 'abort') return;
      g.liveStatus = 'error';
      g.liveError = (lOut.err && lOut.err.message) || '加载失败';
    }
    renderSearchResults();
  }
  if (seq !== searchState.seq) return;
  searchState.loading = false;
  renderSearchResults();
}
async function loadMoreSearch() {
  if (searchState.loading) return;
  var tab = searchState.tab || 'all';
  var pending = searchState.groups.filter(function (g) {
    if (tab === 'live') return g.liveHasMore;
    if (tab === 'video') return g.hasMore;
    return g.hasMore || g.liveHasMore;
  });
  if (!pending.length) return;
  abortSearchRequest();
  var seq = searchState.seq;
  var controller = new AbortController();
  searchState.abort = controller;
  searchState.loading = true;
  renderSearchResults();
  for (var i = 0; i < pending.length; i++) {
    if (seq !== searchState.seq) return;
    var g = pending[i];
    var tasks = [];
    if (g.hasMore && tab !== 'live') {
      tasks.push((function (group) {
        return requestSearchPage(group, group.page + 1, controller.signal).then(
          function (r) {
            if (seq !== searchState.seq || !r) return;
            group.page += 1;
            appendSearchItems(group, r.items);
            group.total = r.total;
            group.hasMore = r.hasMore;
            group.status = 'done';
            group.error = '';
          },
          function (e) {
            if (seq !== searchState.seq || (e && e.kind === 'abort')) return;
            group.error = (e && e.message) || '加载失败';
          }
        );
      })(g));
    }
    if (g.liveHasMore && tab !== 'video') {
      tasks.push((function (group) {
        return requestSearchLivePage(group, group.livePage + 1, controller.signal).then(
          function (r) {
            if (seq !== searchState.seq || !r) return;
            group.livePage += 1;
            appendSearchLiveItems(group, r.items);
            group.liveTotal = r.total;
            group.liveHasMore = r.hasMore;
            group.liveStatus = 'done';
            group.liveError = '';
          },
          function (e) {
            if (seq !== searchState.seq || (e && e.kind === 'abort')) return;
            group.liveError = (e && e.message) || '加载失败';
          }
        );
      })(g));
    }
    if (tasks.length) await Promise.all(tasks);
    if (seq !== searchState.seq) return;
    renderSearchResults();
  }
  if (seq !== searchState.seq) return;
  searchState.loading = false;
  renderSearchResults();
}
function openSearch(keyword, opts) {
  opts = opts || {};
  var freshOpen = false;
  if (!searchState.visible) {
    if (state.overlayOpen) {
      searchState.fromVideo = true;
      searchState.videoSession = player.session;
      playerSuspend('search');
    } else {
      searchState.fromVideo = false;
      freshOpen = true;
    }
    searchState.visible = true;
    searchPage.hidden = false;
    if (freshOpen) {
      // 每次从首页/顶栏重新打开搜索页都从顶部重新拉取，避免展示上次驻留的旧结果
      searchState.scrollTop = 0;
      searchScrollEl.scrollTop = 0;
    } else {
      searchScrollEl.scrollTop = searchState.scrollTop;
    }
    expandSearchFilters();
    updateSearchFilterSpace();
    if (typeof applyPageBackground === 'function') applyPageBackground();
  }
  syncFilterUI();
  syncSearchTabUI();
  if (keyword != null && String(keyword).trim()) {
    searchInput.value = String(keyword).trim();
    searchState.scrollTop = 0;
    searchScrollEl.scrollTop = 0;
    submitSearch();
  } else if (freshOpen && String(searchState.query || '').trim()) {
    searchInput.value = searchState.query;
    searchClearBtn.hidden = !searchInput.value;
    searchState.scrollTop = 0;
    searchScrollEl.scrollTop = 0;
    submitSearch();
  } else {
    searchInput.value = searchState.query || '';
    searchClearBtn.hidden = !searchInput.value;
    if (!searchState.groups.length || freshOpen) renderSearchResults();
    renderSearchSuggest();
    setTimeout(function () { try { searchInput.focus(); } catch (e) {} }, 120);
  }
}
function closeSearch() {
  if (!searchState.visible) return false;
  searchState.scrollTop = searchScrollEl.scrollTop;
  searchState.visible = false;
  searchPage.hidden = true;
  expandSearchFilters();
  hideSearchSuggest();
  abortSearchRequest();
  if (searchState.loading) {
    searchState.loading = false;
    searchState.groups.forEach(function (g) { if (g.status === 'loading') g.status = 'idle'; });
  }
  if (searchState.fromVideo && state.overlayOpen && player.session === searchState.videoSession) {
    playerResume('search');
  }
  searchState.fromVideo = false;
  if (typeof applyPageBackground === 'function') applyPageBackground();
  return true;
}
function reopenSearchAfterVideo() {
  if (!searchState.returnWhenVideoCloses) return;
  searchState.returnWhenVideoCloses = false;
  searchState.visible = true;
  searchPage.hidden = false;
  searchScrollEl.scrollTop = searchState.scrollTop;
  if (typeof applyPageBackground === 'function') applyPageBackground();
}
function openVideoFromSearch(bvid) {
  if (!bvid) return;
  searchState.scrollTop = searchScrollEl.scrollTop;
  searchState.visible = false;
  searchPage.hidden = true;
  searchState.fromVideo = false;
  searchState.returnWhenVideoCloses = true;
  if (typeof applyPageBackground === 'function') applyPageBackground();
  if (state.overlayOpen) {
    var searchCover = findCoverForBvid(bvid);
    state.currentBvid = bvid;
    overlayScroll.scrollTop = 0;
    resetVideoPage();
    setVideoCover(searchCover);
    loadVideoPage(bvid);
  } else {
    openVideoOverlay(bvid, null, findCoverForBvid(bvid));
  }
}
document.getElementById('searchBtn').addEventListener('click', function () { openSearch('', { source: 'home' }); });
vpTags.addEventListener('click', function (e) {
  var b = e.target && e.target.closest ? e.target.closest('.vp-tag') : null;
  if (!b) return;
  e.stopPropagation();
  var tag = b.getAttribute('data-tag');
  if (tag) openSearch(tag, { source: 'video' });
});
if (searchTabsEl) searchTabsEl.addEventListener('click', function (e) {
  var btn = e.target && e.target.closest ? e.target.closest('[data-search-tab]') : null;
  if (!btn) return;
  switchSearchTab(btn.getAttribute('data-search-tab'));
});
searchBackBtn.addEventListener('click', function () { closeSearch(); });
searchSubmitBtn.addEventListener('click', function () { submitSearch(); });
searchInput.addEventListener('keydown', function (e) {
  if (e.key === 'Enter') { e.preventDefault(); submitSearch(); }
});
searchInput.addEventListener('input', function () {
  searchClearBtn.hidden = !searchInput.value;
  if (searchInput.value.trim()) searchState.query = searchInput.value.trim();
  renderSearchSuggest();
});
searchInput.addEventListener('focus', renderSearchSuggest);
searchClearBtn.addEventListener('click', function () {
  searchInput.value = '';
  searchClearBtn.hidden = true;
  searchSuggestEl.hidden = true;
  searchInput.focus();
  renderSearchSuggest();
});
searchSuggestEl.addEventListener('click', function (e) {
  var chip = e.target && e.target.closest ? e.target.closest('.search-chip') : null;
  if (!chip) return;
  searchInput.value = chip.getAttribute('data-q') || '';
  submitSearch();
});
document.getElementById('searchFilters').addEventListener('click', function (e) {
  var btn = e.target && e.target.closest ? e.target.closest('button') : null;
  if (!btn) return;
  var f = searchState.filters;
  var changedRequest = false;
  if (btn.hasAttribute('data-order')) {
    var o = btn.getAttribute('data-order');
    if (f.order !== o) { f.order = o; changedRequest = true; }
  } else if (btn.hasAttribute('data-duration')) {
    var d = Number(btn.getAttribute('data-duration'));
    if (f.duration !== d) { f.duration = d; changedRequest = true; }
  } else if (btn.hasAttribute('data-time')) {
    var t = Number(btn.getAttribute('data-time'));
    if (f.timeDays !== t) { f.timeDays = t; changedRequest = true; }
  } else if (btn.hasAttribute('data-min-dm')) {
    f.minDm = Number(btn.getAttribute('data-min-dm'));
    syncFilterUI();
    renderSearchResults();
    return;
  }
  syncFilterUI();
  if (changedRequest && searchState.query) submitSearch();
});
searchMoreBtn.addEventListener('click', function () { loadMoreSearch(); });
searchScrollEl.addEventListener('scroll', function () {
  if (searchFiltersEl && !searchFiltersEl.hidden) {
    collapseSearchFilters();
    if (searchFilterCollapseTimer) clearTimeout(searchFilterCollapseTimer);
    searchFilterCollapseTimer = setTimeout(function () {
      searchFilterCollapseTimer = 0;
      if (searchState.visible) expandSearchFilters();
    }, 600);
  }
  if (searchState.loading) return;
  var dist = searchScrollEl.scrollHeight - searchScrollEl.scrollTop - searchScrollEl.clientHeight;
  if (dist < 120) loadMoreSearch();
}, { passive: true });
searchResultsEl.addEventListener('click', function (e) {
  if (!e.target || !e.target.closest) return;
  var tabBtn = e.target.closest('[data-search-tab]');
  if (tabBtn) {
    switchSearchTab(tabBtn.getAttribute('data-search-tab'));
    return;
  }
  var orderBtn = e.target.closest('[data-live-order]');
  if (orderBtn) {
    var nextOrder = orderBtn.getAttribute('data-live-order');
    if (nextOrder && nextOrder !== searchState.liveOrder) {
      searchState.liveOrder = nextOrder;
      renderSearchResults();
    }
    return;
  }
  var liveCard = e.target.closest('.search-live-card');
  if (liveCard) {
    var rid = liveCard.getAttribute('data-roomid');
    var liveItem = null;
    for (var gi = 0; gi < searchState.groups.length && !liveItem; gi++) {
      var arr = searchState.groups[gi].liveItems || [];
      for (var li = 0; li < arr.length; li++) {
        if (String(arr[li].roomid) === String(rid)) { liveItem = arr[li]; break; }
      }
    }
    if (liveItem && typeof openLiveRoom === 'function') openLiveRoom(searchLiveToRoom(liveItem));
    return;
  }
  var item = e.target.closest('.search-item');
  if (!item) return;
  openVideoFromSearch(item.getAttribute('data-bvid'));
});
searchInput.addEventListener('blur', function () {
  setTimeout(function () { if (!searchPage.contains(document.activeElement)) hideSearchSuggest(); }, 150);
});

/* 首页左滑进入搜索（避开屏幕左右边缘，避免与系统返回手势冲突） */
var homeSwipe = { tracking: false, locked: false, startX: 0, startY: 0, suppressClickUntil: 0 };
(function bindHomeSwipe() {
  homeView.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { homeSwipe.tracking = false; return; }
    if (state.activeTab !== 'home' || state.overlayOpen || state.liveRoomOpen || searchState.visible || state.detailOpen) return;
    var t = e.touches[0];
    var edge = 28;
    if (t.clientX < edge || t.clientX > window.innerWidth - edge) return;
    if (t.clientY < 56) return;
    homeSwipe.tracking = true;
    homeSwipe.locked = false;
    homeSwipe.startX = t.clientX;
    homeSwipe.startY = t.clientY;
  }, { passive: true });
  homeView.addEventListener('touchmove', function (e) {
    if (!homeSwipe.tracking || e.touches.length !== 1) return;
    var t = e.touches[0];
    var dx = t.clientX - homeSwipe.startX;
    var dy = t.clientY - homeSwipe.startY;
    if (!homeSwipe.locked) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        homeSwipe.locked = true;
        pull.active = false;
        pull.dist = 0;
        if (typeof setPullVisual === 'function') setPullVisual(0, false);
      } else {
        homeSwipe.tracking = false;
        return;
      }
    }
    if (homeSwipe.locked) {
      if (e.cancelable) e.preventDefault();
      if (dx <= -64) {
        homeSwipe.tracking = false;
        homeSwipe.locked = false;
        homeSwipe.suppressClickUntil = Date.now() + 350;
        openSearch('', { source: 'home' });
      }
    }
  }, { passive: false });
  function endHomeSwipe() {
    homeSwipe.tracking = false;
    homeSwipe.locked = false;
  }
  homeView.addEventListener('touchend', endHomeSwipe, { passive: true });
  homeView.addEventListener('touchcancel', endHomeSwipe, { passive: true });
  homeView.addEventListener('click', function (e) {
    if (Date.now() < homeSwipe.suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
})();

