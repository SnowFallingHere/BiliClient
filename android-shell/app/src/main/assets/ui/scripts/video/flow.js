/* ============ 流视频模式：首页长按卡片拖到顶部进入，全屏竖滑无限浏览 ============ */
var flowOverlay = document.getElementById('flowOverlay');
var flowTrack = document.getElementById('flowTrack');
var flowVideo = document.getElementById('flowVideo');
var flowMask = document.getElementById('flowMask');
var flowBgImg = document.getElementById('flowBgImg');
/* 流视频背景：静态封面一次性绘入 32×64 低分辨率画布（画布内 blur+压暗），切换视频不重复处理大图 */
var flowBgPainted = {};
function flowSetBgCanvas(canvasEl, url) {
  if (!canvasEl) return;
  var ctx = null;
  try { ctx = canvasEl.getContext('2d'); } catch (e) { ctx = null; }
  if (!ctx) return;
  if (!url) {
    if (flowBgPainted[canvasEl.id] !== '') {
      flowBgPainted[canvasEl.id] = '';
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }
    return;
  }
  if (flowBgPainted[canvasEl.id] === url) return; // 同图不重绘
  flowBgPainted[canvasEl.id] = url;
  var img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.onload = function () {
    if (flowBgPainted[canvasEl.id] !== url) return;
    try {
      var cw = canvasEl.width, ch = canvasEl.height;
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (!iw || !ih) return;
      var ta = cw / ch, va = iw / ih;
      var sx = 0, sy = 0, sw = iw, sh = ih;
      if (va > ta) { sw = ih * ta; sx = (iw - sw) / 2; }
      else if (va < ta) { sh = iw / ta; sy = (ih - sh) / 2; }
      ctx.clearRect(0, 0, cw, ch);
      if (typeof ctx.filter === 'string') ctx.filter = 'blur(2px) brightness(0.55)';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
      if (typeof ctx.filter === 'string') ctx.filter = 'none';
    } catch (e) {}
  };
  img.src = url;
}
var flowTitleEl = document.getElementById('flowTitle');
var flowMetaEl = document.getElementById('flowMeta');
var flowPrevEl = document.getElementById('flowPrev');
var flowNextEl = document.getElementById('flowNext');
var flowPrevBg = document.getElementById('flowPrevBg');
var flowPrevTitle = document.getElementById('flowPrevTitle');
var flowPrevMeta = document.getElementById('flowPrevMeta');
var flowNextBg = document.getElementById('flowNextBg');
var flowNextTitle = document.getElementById('flowNextTitle');
var flowNextMeta = document.getElementById('flowNextMeta');
var flowHintEl = document.getElementById('flowHint');
var flowSeekHudEl = document.getElementById('flowSeekHud');
var flowProgressEl = document.getElementById('flowProgress');
var flowProgressFillEl = document.getElementById('flowProgressFill');
var flowProgressTimeEl = document.getElementById('flowProgressTime');
var flowCenterIcon = document.getElementById('flowCenterIcon');
var flowCloseBtn = document.getElementById('flowClose');
var flowLikeBtn = document.getElementById('flowLikeBtn');
var flowCoinBtn = document.getElementById('flowCoinBtn');
var flowFavBtn = document.getElementById('flowFavBtn');
var flowCommentBtn = document.getElementById('flowCommentBtn');
var flowLikeCount = document.getElementById('flowLikeCount');
var flowCoinCount = document.getElementById('flowCoinCount');
var flowFavCount = document.getElementById('flowFavCount');
var flowCommentCount = document.getElementById('flowCommentCount');
var flowCommentMaskEl = document.getElementById('flowCommentMask');
var flowCommentListEl = document.getElementById('flowCommentList');
var flowCommentTotalEl = document.getElementById('flowCommentTotal');
var flowCommentCloseBtn = document.getElementById('flowCommentClose');
var flowCommentScrollEl = document.getElementById('flowCommentScroll');
var flowUpRow = document.getElementById('flowUpRow');
var flowUpAvatar = document.getElementById('flowUpAvatar');
var flowUpName = document.getElementById('flowUpName');
var flowUpLevel = document.getElementById('flowUpLevel');
var flowUpFans = document.getElementById('flowUpFans');
var flowUpFollowBtn = document.getElementById('flowUpFollowBtn');
var flowUpCache = {};
var flowState = {
  open: false, list: [], index: 0, token: 0, playToken: 0,
  loading: false, exhausted: false, freshIdx: 0, seen: {}, emptyFetches: 0,
  portraitPool: [], portraitSeen: {}, portraitRanked: false, portraitPopPage: 1,
  portraitExhausted: false, portraitPromise: null, portraitDue: 1,
  animating: false, animToken: 0, hintTimer: 0, iconTimer: 0, enterTimer: 0,
  commentToken: 0, commentRaf: 0, commentGen: 0, commentPage: 1, commentCursor: null,
  commentLoading: false, commentExhausted: false, commentSeen: {}, commentIndex: 0,
  pendingResumeTime: 0
};
function flowCurrentItem() { return flowState.list[flowState.index] || null; }
function renderFlowActions() {
  if (!flowLikeBtn) return;
  var it = flowCurrentItem();
  if (!it) return;
  var hasAct = !!(it.aid && videoAct.aid === it.aid);
  flowLikeBtn.classList.toggle('active', hasAct && !!videoAct.liked);
  flowCoinBtn.classList.toggle('active', hasAct && !!videoAct.coined);
  flowFavBtn.classList.toggle('active', hasAct && !!videoAct.faved);
  if (flowLikeCount) flowLikeCount.textContent = formatCount(hasAct ? (videoAct.like || 0) : (it.like || 0));
  if (flowCoinCount) flowCoinCount.textContent = formatCount(hasAct ? (videoAct.coin || 0) : (it.coin || 0));
  if (flowFavCount) flowFavCount.textContent = formatCount(hasAct ? (videoAct.fav || 0) : (it.fav || 0));
  if (flowCommentCount) flowCommentCount.textContent = formatCount(it.replyCount || 0);
}
function flowReadyItemForAction() {
  var it = flowCurrentItem();
  if (!it) return null;
  if (!it.aid || videoAct.aid !== it.aid) { showToast('数据加载中，请稍候'); return null; }
  return it;
}
function flowScheduleVisibleComps() {
  if (!flowCommentListEl || !flowCommentScrollEl) return;
  var box = flowCommentScrollEl.getBoundingClientRect();
  var els = flowCommentListEl.querySelectorAll('.comment-item[data-mid]');
  var seen = {};
  for (var i = 0; i < els.length; i++) {
    var r = els[i].getBoundingClientRect();
    if (r.bottom < box.top - 60 || r.top > box.bottom + 60) continue;
    var mid = els[i].getAttribute('data-mid');
    if (!mid || seen[mid]) continue;
    seen[mid] = true;
    scheduleComposition(mid);
  }
}
function closeFlowComments() {
  if (!flowCommentMaskEl || flowCommentMaskEl.hidden) return false;
  if (state.detailOpen && state.flowCommentCtx) closeCommentDetail(true);
  flowCommentMaskEl.classList.remove('show');
  if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
  flowState.commentToken += 1;
  flowState.commentGen += 1;
  flowState.commentRaf = 0;
  flowState.commentLoading = false;
  state.flowCommentCtx = null;
  if (!state.overlayOpen) {
    state.rootMap = {};
    state.subCache = {};
  }
  setTimeout(function () {
    if (flowCommentMaskEl && !flowCommentMaskEl.classList.contains('show')) {
      flowCommentMaskEl.hidden = true;
      if (flowOverlay && !flowState.open) flowOverlay.classList.remove('flow-comments-open');
      else if (flowOverlay && flowCommentMaskEl.hidden) flowOverlay.classList.remove('flow-comments-open');
    }
  }, 240);
  return true;
}
function appendFlowCommentRoots(replies, treeMode, token) {
  if (token !== flowState.commentToken || !flowCommentListEl) return 0;
  var unique = [];
  (replies || []).forEach(function (r) {
    var id = String(r && r.rpid || '');
    if (!id || flowState.commentSeen[id]) return;
    flowState.commentSeen[id] = true;
    unique.push(r);
  });
  if (!unique.length) return 0;
  var frag = document.createDocumentFragment();
  var observeList = [];
  var boxes = [];
  unique.forEach(function (r) {
    var res = createRootCommentWrap(r, flowState.commentIndex++, observeList, boxes);
    frag.appendChild(res.wrap);
  });
  flowCommentListEl.appendChild(frag);
  observeList.forEach(activateCommentEl);
  if (boxes.length) boxes.forEach(queueReplyPreviewLoad);
  return unique.length;
}
function flowLoadMoreComments() {
  if (!state.flowCommentCtx || flowState.commentLoading || flowState.commentExhausted) return;
  if (!flowCommentScrollEl) return;
  var cursor = flowState.commentCursor;
  if (!cursor || cursor.is_end) return;
  if (flowCommentScrollEl.scrollHeight - flowCommentScrollEl.scrollTop - flowCommentScrollEl.clientHeight > Math.max(260, flowCommentScrollEl.clientHeight * 1.5)) return;
  var token = flowState.commentToken;
  var gen = flowState.commentGen;
  var aid = state.flowCommentCtx.aid;
  var page = (flowState.commentPage || 1) + 1;
  if (page > ROOT_MAX_AUTO_PAGES) { flowState.commentExhausted = true; return; }
  var treeMode = settings.commentOrder === 'tree';
  var wait = ROOT_REQ_GAP_MS - (Date.now() - commentRootLastReqAt);
  if (wait > 0) {
    var waitTok = flowState.commentToken;
    setTimeout(function () {
      if (waitTok === flowState.commentToken && state.flowCommentCtx) flowLoadMoreComments();
    }, wait + 30);
    return;
  }
  flowState.commentLoading = true;
  var offset = (cursor.pagination_reply && cursor.pagination_reply.next_offset) || '';
  enqueueRootPage(aid, page, treeMode, 1, offset).then(function (rec) {
    if (token !== flowState.commentToken || gen !== flowState.commentGen || !state.flowCommentCtx) return;
    flowState.commentLoading = false;
    flowState.commentPage = page;
    flowState.commentCursor = (rec && rec.cursor) || {};
    if (flowState.commentCursor.is_end) flowState.commentExhausted = true;
    var added = appendFlowCommentRoots((rec && rec.replies) || [], treeMode, token);
    if (!added) flowState.commentExhausted = true;
    if (added && flowCommentScrollEl && flowCommentScrollEl.scrollHeight - flowCommentScrollEl.scrollTop - flowCommentScrollEl.clientHeight < 120) {
      setTimeout(flowLoadMoreComments, 60);
    }
  }, function () {
    flowState.commentLoading = false;
  });
}
function openFlowComments(item) {
  if (!item || !flowCommentMaskEl) return;
  if (!item.aid) { showToast('评论加载中，请稍候'); return; }
  if (state.detailOpen) closeCommentDetail(true);
  state.flowCommentCtx = { aid: item.aid, bvid: item.bvid || '', title: item.title || '', pic: item.pic || '', ownerMid: item.ownerMid || 0, ownerName: item.owner || '' };
  state.rootMap = {};
  state.subCache = {};
  flowState.commentPage = 1;
  flowState.commentCursor = null;
  flowState.commentLoading = false;
  flowState.commentExhausted = false;
  flowState.commentSeen = {};
  flowState.commentIndex = 0;
  flowState.commentGen = (flowState.commentGen || 0) + 1;
  if (typeof commentQueueReset === 'function') commentQueueReset();
  if (flowOverlay) flowOverlay.classList.add('flow-comments-open');
  flowCommentMaskEl.hidden = false;
  void flowCommentMaskEl.offsetWidth;
  flowCommentMaskEl.classList.add('show');
  if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
  if (flowCommentScrollEl) flowCommentScrollEl.scrollTop = 0;
  if (flowCommentTotalEl) flowCommentTotalEl.textContent = '';
  flowCommentListEl.innerHTML = '<div class="p-loading"><span class="spinner"></span><span>评论加载中…</span></div>';
  var token = ++flowState.commentToken;
  var gen = flowState.commentGen;
  var treeMode = settings.commentOrder === 'tree';
  enqueueRootPage(item.aid, 1, treeMode, 0, '').then(function (rec) {
    if (token !== flowState.commentToken || gen !== flowState.commentGen || !flowState.open || !flowCommentMaskEl || flowCommentMaskEl.hidden) return;
    var replies = (rec && rec.replies) || [];
    if (typeof activityMergePinnedIntoList === 'function') {
      activityMergePinnedIntoList(replies, item.aid);
      if (typeof activityPinnedFirstSort === 'function') activityPinnedFirstSort(replies);
    }
    var cursor = (rec && rec.cursor) || {};
    var total = cursor.all_count != null ? Number(cursor.all_count) : replies.length;
    item.replyCount = total;
    renderFlowActions();
    flowState.commentCursor = cursor;
    if (flowCommentTotalEl) flowCommentTotalEl.textContent = total > 0 ? ' ' + formatCount(total) : '';
    if (!replies.length) {
      flowCommentListEl.innerHTML = '<div class="empty-tip">暂无评论</div>';
      return;
    }
    flowCommentListEl.innerHTML = '';
    appendFlowCommentRoots(replies, treeMode, token);
    flowScheduleVisibleComps();
    if (!cursor.is_end) setTimeout(flowLoadMoreComments, 80);
  }).catch(function (e) {
    if (token !== flowState.commentToken) return;
    flowCommentListEl.innerHTML = '<div class="empty-tip">评论加载失败：' + esc((e && e.message) || '网络错误') + '</div>';
  });
}
function applyFlowViewData(item, view) {
  if (!item || !view) return;
  item.cid = view.cid || item.cid;
  item.aid = view.aid || item.aid;
  if (view.title) item.title = view.title;
  if (view.pic) item.pic = httpsUrl(view.pic);
  if (view.owner) {
    item.owner = view.owner.name || item.owner;
    item.ownerMid = view.owner.mid || item.ownerMid;
    if (view.owner.face) item.ownerFace = httpsUrl(view.owner.face);
  }
  var st = view.stat || {};
  if (st.view != null) item.views = Number(st.view) || 0;
  if (st.like != null) item.like = Number(st.like) || 0;
  if (st.coin != null) item.coin = Number(st.coin) || 0;
  if (st.favorite != null) item.fav = Number(st.favorite) || 0;
  if (st.reply != null) item.replyCount = Number(st.reply) || 0;
  item._viewLoaded = true;
}
function flowMetaText(item) {
  if (!item) return '';
  var parts = [];
  if (item.owner) parts.push('UP · ' + item.owner);
  if (item.views != null) parts.push('▶ ' + formatCount(item.views));
  return parts.join('  ·  ');
}
function flowSetPreview(bgEl, titleEl, metaEl, item) {
  flowSetBgCanvas(bgEl, item && item.pic ? item.pic : '');
  if (titleEl) titleEl.textContent = item ? (item.title || '') : '';
  if (metaEl) metaEl.textContent = flowMetaText(item);
}
function flowRenderSlides() {
  var list = flowState.list;
  var idx = flowState.index;
  var cur = list[idx] || {};
  flowSetBgCanvas(flowBgImg, cur.pic || '');
  if (flowTitleEl) flowTitleEl.textContent = cur.title || '';
  if (flowMetaEl) flowMetaEl.textContent = flowMetaText(cur);
  var prev = list[idx - 1] || null;
  var next = list[idx + 1] || null;
  if (flowPrevEl) flowPrevEl.style.visibility = prev ? 'visible' : 'hidden';
  if (flowNextEl) flowNextEl.style.visibility = next ? 'visible' : 'hidden';
  if (prev) flowSetPreview(flowPrevBg, flowPrevTitle, flowPrevMeta, prev);
  if (next) flowSetPreview(flowNextBg, flowNextTitle, flowNextMeta, next);
  flowRenderUpBlock(cur);
  if (cur && cur.bvid) flowLoadUpInfo(cur);
  renderFlowActions();
}
function applyFlowUpRecord(item, rec) {
  if (!item || !rec) return;
  var info = rec.info || null;
  var stat = rec.stat || null;
  if (info) {
    if (info.name) item.owner = info.name;
    if (info.face) item.ownerFace = httpsUrl(info.face);
    if (info.level != null) item.ownerLevel = Number(info.level) || 0;
    item.ownerSenior = Number(info.is_senior_member) === 1;
  }
  if (stat && stat.follower != null) item.ownerFans = Number(stat.follower) || 0;
  if (rec.attr != null) {
    item.ownerAttr = Number(rec.attr) || 0;
    item.ownerFollowed = (item.ownerAttr & 2) !== 0;
  }
  item._upLoaded = true;
}
function flowRenderUpBlock(item) {
  if (!flowUpRow) return;
  if (!item || !(item.ownerMid || item.owner || item.ownerFace)) {
    flowUpRow.hidden = true;
    return;
  }
  flowUpRow.hidden = false;
  if (flowUpName) flowUpName.textContent = item.owner || 'UP主';
  if (flowUpAvatar) {
    if (item.ownerFace) {
      if (flowUpAvatar.getAttribute('src') !== item.ownerFace) flowUpAvatar.src = item.ownerFace;
      flowUpAvatar.style.display = '';
    } else {
      flowUpAvatar.style.display = 'none';
    }
  }
  if (flowUpLevel) flowUpLevel.innerHTML = renderLevelBadge(item.ownerLevel || 0, !!item.ownerSenior);
  if (flowUpFans) {
    flowUpFans.textContent = item.ownerFans != null ? ('粉丝 ' + formatCount(item.ownerFans)) : (item._upLoading ? '资料加载中…' : '');
  }
  if (flowUpFollowBtn) {
    var selfMid = upOwnMid();
    var isSelf = !!(selfMid && item.ownerMid && String(selfMid) === String(item.ownerMid));
    flowUpFollowBtn.hidden = isSelf || !item.ownerMid;
    flowUpFollowBtn.classList.toggle('following', !!item.ownerFollowed);
    flowUpFollowBtn.textContent = item.ownerFollowed ? '已关注' : '关注';
    flowUpFollowBtn.disabled = !!item._upBusy;
  }
}
function flowLoadUpInfo(item) {
  if (!item || !item.ownerMid) return;
  var mid = String(item.ownerMid);
  if (item._upLoaded || item._upLoading) return;
  if (flowUpCache[mid]) {
    applyFlowUpRecord(item, flowUpCache[mid]);
    if (flowCurrentItem() === item) flowRenderUpBlock(item);
    return;
  }
  var cached = upCacheRead(mid);
  if (cached && cached.info && cached.headerTs && Date.now() - cached.headerTs < UP_CACHE_TTL) {
    var rec = { info: cached.info, stat: cached.stat, attr: cached.relationAttr != null ? cached.relationAttr : null };
    flowUpCache[mid] = rec;
    applyFlowUpRecord(item, rec);
    if (flowCurrentItem() === item) flowRenderUpBlock(item);
    return;
  }
  item._upLoading = true;
  flowRenderUpBlock(item);
  Promise.all([
    apiGet('https://api.bilibili.com/x/space/wbi/acc/info', { mid: mid }, { wbi: true, timeoutMs: 10000 }).catch(function () { return null; }),
    apiGet('https://api.bilibili.com/x/relation/stat', { vmid: mid }, { timeoutMs: 10000 }).catch(function () { return null; }),
    fetchJson('https://api.bilibili.com/x/relation', { fid: mid }, true, { timeoutMs: 10000 }).catch(function () { return null; })
  ]).then(function (arr) {
    item._upLoading = false;
    var rec2 = {
      info: arr[0] || null,
      stat: arr[1] || null,
      attr: (arr[2] && arr[2].code === 0 && arr[2].data) ? (Number(arr[2].data.attribute) || 0) : null
    };
    flowUpCache[mid] = rec2;
    applyFlowUpRecord(item, rec2);
    if (flowCurrentItem() === item) flowRenderUpBlock(item);
  }, function () {
    item._upLoading = false;
    if (flowCurrentItem() === item) flowRenderUpBlock(item);
  });
}
function flowShowLoading(text) {
  if (!flowMask) return;
  flowMask.innerHTML = '<span class="spinner"></span><span>' + esc(text || '加载中…') + '</span>';
  flowMask.classList.add('show');
}
function flowShowError(text) {
  if (!flowMask) return;
  flowMask.innerHTML = '<span>' + esc(text || '加载失败') + '</span>';
  flowMask.classList.add('show');
}
function flowHideMask() {
  if (flowMask) flowMask.classList.remove('show');
}
function flowShowHint(text, ms) {
  if (!flowHintEl) return;
  flowHintEl.textContent = text || '';
  flowHintEl.classList.add('show');
  clearTimeout(flowState.hintTimer);
  flowState.hintTimer = setTimeout(function () {
    if (flowHintEl) flowHintEl.classList.remove('show');
  }, ms || 2200);
}
function flowFlashCenter(html) {
  if (!flowCenterIcon) return;
  flowCenterIcon.innerHTML = html || '';
  flowCenterIcon.classList.add('show');
  clearTimeout(flowState.iconTimer);
  flowState.iconTimer = setTimeout(function () {
    if (flowCenterIcon) flowCenterIcon.classList.remove('show');
  }, 480);
}
function flowTogglePlay() {
  if (!flowVideo || !flowVideo.currentSrc) return;
  if (flowVideo.paused) {
    var p = flowVideo.play();
    if (p && p.catch) p.catch(function () {});
  } else {
    flowVideo.pause();
  }
  flowFlashCenter(flowVideo.paused ? VP_ICON_PLAY : VP_ICON_PLAY);
}
/* 流视频竖屏补充：桌面推荐流几乎全是 16:9，按需从热门/排行榜挑出竖屏视频混排 */
async function flowFetchPortraitSource() {
  var token = flowState.token;
  var list = [];
  if (!flowState.portraitRanked) {
    flowState.portraitRanked = true;
    var rankData = await apiGet('https://api.bilibili.com/x/web-interface/ranking/v2', { rid: 0, type: 'all' }, { timeoutMs: 15000 });
    if (token !== flowState.token || !flowState.open) return;
    list = (rankData && rankData.list) || [];
  } else {
    var pn = flowState.portraitPopPage++;
    if (pn > 5) { flowState.portraitExhausted = true; return; }
    var popData = await apiGet('https://api.bilibili.com/x/web-interface/popular', { pn: pn, ps: 50 }, { timeoutMs: 15000 });
    if (token !== flowState.token || !flowState.open) return;
    list = (popData && popData.list) || [];
    if (!list.length) { flowState.portraitExhausted = true; return; }
  }
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!it || !it.bvid || it.is_ad || it.ad_info) continue;
    var dim = it.dimension || {};
    var w = Number(dim.width) || 0, h = Number(dim.height) || 0;
    var rot = Number(dim.rotate) || 0;
    if (rot === 90 || rot === 270) { var t = w; w = h; h = t; }
    if (!(w > 0 && h > w)) continue;
    if (flowState.seen[it.bvid] || flowState.portraitSeen[it.bvid]) continue;
    flowState.portraitSeen[it.bvid] = true;
    var v = normalizeVideo(it);
    v._portrait = true;
    flowState.portraitPool.push(v);
  }
}
function flowEnsurePortraitPool() {
  if (flowState.portraitPool.length >= 4 || flowState.portraitExhausted) return Promise.resolve();
  if (flowState.portraitPromise) return flowState.portraitPromise;
  var p = flowFetchPortraitSource().catch(function () {}).then(function () {
    if (flowState.portraitPromise === p) flowState.portraitPromise = null;
  });
  flowState.portraitPromise = p;
  return p;
}
function flowAppendPortraitIfDue() {
  if (flowState.portraitDue > 0) flowState.portraitDue--;
  if (flowState.portraitDue > 0) return false;
  if (!flowState.portraitPool.length) return false;
  var picked = null;
  while (flowState.portraitPool.length) {
    var cand = flowState.portraitPool.shift();
    if (cand && cand.bvid && !flowState.seen[cand.bvid]) { picked = cand; break; }
  }
  flowState.portraitDue = 4;
  if (!picked) return false;
  flowState.seen[picked.bvid] = true;
  picked._portrait = true;
  flowState.list.push(picked);
  return true;
}
async function flowFetchMore() {
  if (flowState.loading || flowState.exhausted) return;
  flowState.loading = true;
  try {
    flowState.freshIdx += 1;
    var portraitTask = flowEnsurePortraitPool();
    var data = await apiGet('https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd', {
      web_location: 1430650,
      y_num: 4,
      fresh_type: 4,
      feed_version: 'V8',
      fresh_idx_1h: 1,
      fetch_row: 1,
      fresh_idx: flowState.freshIdx,
      brush: 0,
      homepage_ver: 1,
      ps: 12
    }, { wbi: true, timeoutMs: 15000 });
    var items = (data && data.item) || [];
    if (!items.length) flowState.exhausted = true;
    try { await portraitTask; } catch (e) {}
    var added = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (isAdOrNonVideo(it)) continue;
      if (flowState.seen[it.bvid]) continue;
      flowState.seen[it.bvid] = true;
      flowState.list.push(normalizeVideo(it));
      added++;
      if (flowAppendPortraitIfDue()) added++;
    }
    if (added > 0) flowState.emptyFetches = 0;
    else if (items.length > 0) {
      flowState.emptyFetches = (flowState.emptyFetches || 0) + 1;
      if (flowState.emptyFetches >= 3) flowState.exhausted = true;
    }
    if (flowState.open) {
      flowRenderSlides();
      flowPrefetchNext();
    }
  } catch (e) {}
  flowState.loading = false;
}
var flowProxyUrl = '';
async function flowLoadVideo(item, token) {
  if (!item || !flowState.open) return;
  flowHideSeekHud();
  flowStopAccelerate();
  if (flowOverlay) flowOverlay.classList.remove('flow-portrait');
  try { flowVideo.playbackRate = 1; } catch (e) {}
  flowShowLoading('加载中…');
  flowVideo.classList.remove('vp-video-ready');
  try { flowVideo.pause(); } catch (e) {}
  if (flowProxyUrl) {
    releaseMediaProxyUrl(flowProxyUrl);
    flowProxyUrl = '';
  }
  try {
    var bvid = item.bvid;
    if (typeof prioritizeVideoPrefetch === 'function') prioritizeVideoPrefetch(bvid);
    var viewP = null;
    if (!item._viewLoaded) {
      viewP = fetchViewWithPrefetch(bvid).then(function (view) {
        if (token !== flowState.playToken || !flowState.open) return null;
        applyFlowViewData(item, view);
        if (flowState.list[flowState.index] === item) {
          flowRenderSlides();
          initVideoActions(view);
        }
        return view;
      }).catch(function () { return null; });
    }
    var cid = item.cid;
    if (!cid) {
      await viewP;
      if (token !== flowState.playToken || !flowState.open) return;
      cid = item.cid;
    }
    if (!cid) throw new Error('未获取到视频信息');
    var data = await fetchPlayurlWithPrefetch({ bvid: bvid, cid: cid });
    if (token !== flowState.playToken || !flowState.open) return;
    var durl = data && data.durl && data.durl[0];
    var playUrls = collectMediaPlayUrls(durl);
    if (!playUrls.length) throw new Error('未获取到播放地址');
    var proxyUrl = mediaProxyMediaUrls(playUrls);
    if (!proxyUrl) proxyUrl = playUrls[0];
    if (flowProxyUrl && flowProxyUrl !== proxyUrl) releaseMediaProxyUrl(flowProxyUrl);
    flowProxyUrl = proxyUrl.indexOf('127.0.0.1:') >= 0 ? proxyUrl : '';
    var resumeAt = Number(flowState.pendingResumeTime) || 0;
    flowState.pendingResumeTime = 0;
    flowVideo.src = proxyUrl;
    flowVideo.currentTime = 0;
    flowVideo.load();
    if (resumeAt > 0.3 && token === flowState.playToken) {
      var applyResume = function () {
        if (token !== flowState.playToken || !flowState.open) return;
        try { flowVideo.currentTime = resumeAt; } catch (e) {}
      };
      if (flowVideo.readyState >= 1) applyResume();
      else flowVideo.addEventListener('loadedmetadata', applyResume, { once: true });
    }
    var p = flowVideo.play();
    if (p && p.catch) p.catch(function () {});
    setTimeout(flowPrefetchNext, 700);
  } catch (e) {
    if (token === flowState.playToken && flowState.open) {
      flowShowError('播放失败，上滑看下一个');
    }
  }
}
function flowH() {
  return (flowOverlay && flowOverlay.clientHeight) || window.innerHeight || 1;
}
function flowPrefetchNext() {
  if (!flowState.open || typeof prefetchVideoStart !== 'function') return;
  var start = Math.max(0, flowState.index - 2);
  if (typeof releaseVideoPrefetchForBvid === 'function') {
    for (var j = 0; j < start; j++) {
      var old = flowState.list[j];
      if (old && old.bvid) releaseVideoPrefetchForBvid(old.bvid);
    }
  }
  for (var i = start; i < flowState.list.length; i++) {
    var it = flowState.list[i];
    if (it && it.bvid) prefetchVideoStart(it.bvid, i === flowState.index);
  }
}
/* will-change: transform 仅在拖动/转场期间临时开启（fx-moving 类），结束即释放 */
var flowTrackMoveTimer = 0;
function flowTrackMoving(ms) {
  if (!flowTrack) return;
  if (flowTrackMoveTimer) clearTimeout(flowTrackMoveTimer);
  flowTrack.classList.add('fx-moving');
  flowTrackMoveTimer = setTimeout(function () {
    flowTrackMoveTimer = 0;
    flowTrack.classList.remove('fx-moving');
  }, ms || 260);
}
function flowSnapBack() {
  if (!flowTrack) return;
  flowTrackMoving(280);
  flowTrack.style.transition = 'transform 0.22s cubic-bezier(0.22, 0.61, 0.36, 1)';
  flowTrack.style.transform = 'translate3d(0,0,0)';
  var tok = ++flowState.animToken;
  setTimeout(function () {
    if (tok === flowState.animToken && flowTrack) flowTrack.style.transition = 'none';
  }, 240);
}
function flowAnimateTo(dir) {
  if (flowState.animating || !flowState.open) return;
  var curIdx = flowState.index;
  var target = curIdx + dir;
  if (target < 0 || target >= flowState.list.length) { flowSnapBack(); return; }
  flowState.animating = true;
  var h = flowH();
  var tok = ++flowState.animToken;
  flowTrackMoving(320);
  flowTrack.style.transition = 'transform 0.24s cubic-bezier(0.22, 0.61, 0.36, 1)';
  flowTrack.style.transform = 'translate3d(0,' + (-dir * h) + 'px,0)';
  setTimeout(function () {
    if (!flowState.open || tok !== flowState.animToken) return;
    flowState.index += dir;
    flowState.animating = false;
    flowTrack.style.transition = 'none';
    flowTrack.style.transform = 'translate3d(0,0,0)';
    closeFlowComments();
    flowRenderSlides();
    flowLoadVideo(flowState.list[flowState.index], ++flowState.playToken);
    flowPrefetchNext();
    if (flowState.index >= flowState.list.length - 3) flowFetchMore();
  }, 250);
}
function flowTryNext() {
  if (flowState.animating) return;
  if (!flowState.list[flowState.index + 1]) {
    flowSnapBack();
    if (!flowState.loading && !flowState.exhausted) {
      flowShowHint('正在加载下一个…', 1400);
      flowFetchMore();
    } else if (flowState.exhausted) {
      flowShowHint('没有更多了', 1200);
    }
    return;
  }
  flowAnimateTo(1);
}
function flowTryPrev() {
  if (flowState.animating) return;
  if (flowState.index <= 0) { flowSnapBack(); return; }
  flowAnimateTo(-1);
}
/* 从普通视频播放页一键切到流视频：沿用当前视频信息与播放进度 */
function openFlowFromCurrentVideo() {
  var view = (typeof state !== 'undefined' && state.videoData) ? state.videoData : null;
  if (!view || !view.bvid) { showToast('视频信息加载中，请稍候'); return; }
  var cur = 0;
  try { cur = Number(videoEl.currentTime) || 0; } catch (e) {}
  var st = view.stat || {};
  var owner = view.owner || {};
  var item = {
    bvid: state.currentBvid || view.bvid,
    aid: view.aid || 0,
    cid: view.cid || 0,
    title: view.title || '',
    pic: httpsUrl(view.pic || ''),
    owner: owner.name || '',
    ownerMid: owner.mid || 0,
    ownerFace: httpsUrl(owner.face || ''),
    views: st.view || 0,
    danmaku: st.danmaku || 0,
    duration: view.duration || 0,
    like: st.like || 0,
    coin: st.coin || 0,
    fav: st.favorite || 0,
    replyCount: st.reply || 0,
    resumeTime: cur,
    _viewLoaded: true
  };
  if (state.overlayOpen) {
    if (typeof player !== 'undefined' && player.fullscreen && typeof setFullscreen === 'function') setFullscreen(false);
    closeVideoOverlay();
  }
  enterFlowMode(item);
}
function enterFlowMode(video) {
  if (!video || !video.bvid) return;
  var item = {
    bvid: video.bvid, aid: video.aid || 0, cid: video.cid || 0,
    title: video.title || '', pic: video.pic || '',
    owner: video.owner || '', ownerMid: video.ownerMid || 0, ownerFace: video.ownerFace || '',
    views: video.views || 0, danmaku: video.danmaku || 0, duration: video.duration || 0,
    like: video.like || 0, coin: video.coin || 0, fav: video.fav || 0,
    replyCount: video.replyCount || 0, _viewLoaded: !!video._viewLoaded
  };
  flowState.pendingResumeTime = Number(video.resumeTime) || 0;
  flowState.open = true;
  if (typeof syncNativeStatusBar === 'function') syncNativeStatusBar(true);
  flowState.token += 1;
  flowState.playToken += 1;
  flowState.animToken += 1;
  flowState.animating = false;
  flowState.loading = false;
  flowState.exhausted = false;
  flowState.emptyFetches = 0;
  flowState.freshIdx = 0;
  flowState.portraitPool = [];
  flowState.portraitSeen = {};
  flowState.portraitRanked = false;
  flowState.portraitPopPage = 1;
  flowState.portraitExhausted = false;
  flowState.portraitPromise = null;
  flowState.portraitDue = 1;
  flowState.list = [item];
  flowState.index = 0;
  flowState.seen = {};
  flowState.seen[item.bvid] = true;
  document.body.classList.add('flow-open');
  if (flowOverlay) {
    flowOverlay.hidden = false;
    flowOverlay.classList.remove('flow-enter');
    void flowOverlay.offsetWidth;
    flowOverlay.classList.add('flow-enter');
    clearTimeout(flowState.enterTimer);
    flowState.enterTimer = setTimeout(function () {
      if (flowOverlay) flowOverlay.classList.remove('flow-enter');
    }, 520);
  }
  if (flowTrack) {
    flowTrack.style.transition = 'none';
    flowTrack.style.transform = 'translate3d(0,0,0)';
  }
  flowRenderSlides();
  flowShowHint('上滑切换 · 点击暂停 · 横滑快进/快退 · 长按下半屏加速', 2800);
  if (typeof releaseAllVideoPrefetch === 'function') releaseAllVideoPrefetch();
  flowPrefetchNext();
  flowLoadVideo(item, ++flowState.playToken);
  flowFetchMore();
}
function closeFlowMode() {
  if (!flowState.open) return false;
  if (state.detailOpen) closeCommentDetail(true);
  closeFlowComments();
  state.flowCommentCtx = null;
  if (flowOverlay) flowOverlay.classList.remove('flow-comments-open');
  flowState.open = false;
  if (typeof syncNativeStatusBar === 'function') {
    var darkCtx = (typeof player !== 'undefined' && player && player.fullscreen) || (typeof state !== 'undefined' && state.detailOpen);
    syncNativeStatusBar(!!darkCtx);
  }
  flowState.token += 1;
  flowState.playToken += 1;
  flowState.animToken += 1;
  flowState.pendingResumeTime = 0;
  flowHideSeekHud();
  flowStopAccelerate();
  flowTouch.holdConsumed = false;
  if (flowOverlay) flowOverlay.classList.remove('flow-portrait');
  clearTimeout(flowState.hintTimer);
  clearTimeout(flowState.iconTimer);
  clearTimeout(flowState.enterTimer);
  if (flowOverlay) {
    flowOverlay.classList.remove('flow-enter');
    flowOverlay.hidden = true;
  }
  document.body.classList.remove('flow-open');
  if (flowVideo) flowVideo.classList.remove('vp-video-ready');
  try { flowVideo.pause(); } catch (e) {}
  try { flowVideo.removeAttribute('src'); flowVideo.load(); } catch (e) {}
  if (flowProxyUrl) {
    releaseMediaProxyUrl(flowProxyUrl);
    flowProxyUrl = '';
  }
  if (typeof releaseAllVideoPrefetch === 'function') releaseAllVideoPrefetch();
  if (flowTrack) {
    flowTrack.style.transition = 'none';
    flowTrack.style.transform = 'translate3d(0,0,0)';
  }
  flowHideMask();
  return true;
}
/* 流视频手势：竖向跟手切换 + 单击暂停 + 横向拖动快进/快退 + 长按下半屏 2× 加速 */
var flowTouch = { active: false, id: null, sx: 0, sy: 0, dx: 0, dy: 0, t: 0, dragging: false, axis: 0, seeking: false, seekBase: 0, seekTarget: 0, seekSpan: 0, holdTimer: 0, accelerate: false, accelRaf: 0, holdConsumed: false };
function flowTouchPoint(e) {
  if (!e.touches) return null;
  for (var i = 0; i < e.touches.length; i++) {
    if (e.touches[i].identifier === flowTouch.id) return e.touches[i];
  }
  return e.touches[0] || null;
}
function flowFormatSeekTime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  function p(x) { return x < 10 ? '0' + x : String(x); }
  return h > 0 ? (h + ':' + p(m) + ':' + p(s)) : (p(m) + ':' + p(s));
}
function flowHideSeekHud() {
  if (flowSeekHudEl) flowSeekHudEl.hidden = true;
}
function flowShowSeekHud(target, base) {
  if (!flowSeekHudEl) return;
  var dur = Number(flowVideo && flowVideo.duration);
  var delta = Math.round(target - base);
  var label = delta === 0 ? '进度不变' : (delta > 0 ? '快进 +' + delta + 's' : '快退 ' + delta + 's');
  var cur = '目标 ' + flowFormatSeekTime(target) + (isFinite(dur) && dur > 0 ? ' / ' + flowFormatSeekTime(dur) : '');
  flowSeekHudEl.innerHTML = esc(label) + '<small>' + esc(cur) + '</small>';
  flowSeekHudEl.hidden = false;
}
function flowUpdateHorizontalSeek(dx) {
  if (!flowVideo || !isFinite(flowVideo.duration) || flowVideo.duration <= 0) return;
  if (!flowTouch.seekSpan) {
    flowTouch.seekSpan = Math.max(30, Math.min(180, flowVideo.duration * 0.2));
  }
  var width = Math.max(1, (flowOverlay && flowOverlay.clientWidth) || window.innerWidth || 360);
  var delta = (dx / width) * flowTouch.seekSpan;
  var target = Math.max(0, Math.min(flowVideo.duration, flowTouch.seekBase + delta));
  flowTouch.seekTarget = target;
  flowTouch.seeking = true;
  flowShowSeekHud(target, flowTouch.seekBase);
}
/* 手机竖屏比例视频：顶部与 APP 顶部贴齐 */
function flowApplyVideoFit() {
  if (!flowOverlay || !flowVideo) return;
  var w = Number(flowVideo.videoWidth) || 0;
  var h = Number(flowVideo.videoHeight) || 0;
  flowOverlay.classList.toggle('flow-portrait', w > 0 && h > w * 1.05);
}
/* 长按下半屏 2× 加速：显示进度条 */
var FLOW_HOLD_MS = 450;
var FLOW_HOLD_SPEED = 2;
var FLOW_TOUCH_SLOP = 14; /* 长按期间容忍的手指抖动（CSS px），超过才判定为滑动 */
function flowUpdateAccelProgress() {
  if (!flowVideo || !flowProgressEl) return;
  var cur = Number(flowVideo.currentTime) || 0;
  var dur = Number(flowVideo.duration);
  var ratio = (isFinite(dur) && dur > 0) ? Math.max(0, Math.min(1, cur / dur)) : 0;
  if (flowProgressFillEl) flowProgressFillEl.style.transform = 'scaleX(' + ratio + ')';
  if (flowProgressTimeEl) {
    flowProgressTimeEl.textContent = flowFormatSeekTime(cur) + (isFinite(dur) && dur > 0 ? ' / ' + flowFormatSeekTime(dur) : '');
  }
}
function flowCancelHoldTimer() {
  if (flowTouch.holdTimer) { clearTimeout(flowTouch.holdTimer); flowTouch.holdTimer = 0; }
}
function flowStartAccelerate() {
  if (!flowVideo || !flowState.open || flowTouch.accelerate) return;
  flowTouch.holdConsumed = true;
  if (flowVideo.paused) return;
  flowTouch.accelerate = true;
  try { flowVideo.playbackRate = FLOW_HOLD_SPEED; } catch (e) {}
  if (flowProgressFillEl) flowProgressFillEl.style.transform = 'scaleX(0)';
  if (flowProgressEl) flowProgressEl.hidden = false;
  flowUpdateAccelProgress();
  if (flowTouch.accelRaf) cancelAnimationFrame(flowTouch.accelRaf);
  var tick = function () {
    if (!flowTouch.accelerate) return;
    flowUpdateAccelProgress();
    flowTouch.accelRaf = requestAnimationFrame(tick);
  };
  flowTouch.accelRaf = requestAnimationFrame(tick);
}
function flowStopAccelerate() {
  flowCancelHoldTimer();
  if (flowTouch.accelRaf) { cancelAnimationFrame(flowTouch.accelRaf); flowTouch.accelRaf = 0; }
  if (flowProgressEl) flowProgressEl.hidden = true;
  if (!flowTouch.accelerate) return;
  flowTouch.accelerate = false;
  try { if (flowVideo) flowVideo.playbackRate = 1; } catch (e) {}
}
if (flowOverlay) {
  /* 屏蔽长按视频触发的系统上下文菜单（否则真机上会被打断/弹菜单） */
  flowOverlay.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  flowOverlay.addEventListener('touchstart', function (e) {
    if (!flowState.open || flowState.animating) return;
    if (e.target && e.target.closest && e.target.closest('#flowClose, #flowCommentMask, #flowRail, #flowUpFollowBtn')) return;
    if (!e.touches || e.touches.length !== 1) return;
    var t = e.touches[0];
    flowTouch.active = true;
    flowTouch.id = t.identifier;
    flowTouch.sx = t.clientX; flowTouch.sy = t.clientY;
    flowTouch.dx = 0; flowTouch.dy = 0;
    flowTouch.t = performance.now();
    flowTouch.dragging = false;
    flowTouch.axis = 0;
    flowTouch.seeking = false;
    flowTouch.seekBase = flowVideo ? (Number(flowVideo.currentTime) || 0) : 0;
    flowTouch.seekTarget = flowTouch.seekBase;
    flowTouch.seekSpan = 0;
    flowHideSeekHud();
    flowStopAccelerate();
    flowTouch.holdConsumed = false;
    /* 长按下半屏 2× 加速 */
    if (flowTouch.sy > flowH() * 0.5) {
      flowTouch.holdTimer = setTimeout(function () {
        flowTouch.holdTimer = 0;
        if (!flowTouch.active || flowTouch.axis || flowTouch.dragging || flowTouch.seeking) return;
        flowStartAccelerate();
      }, FLOW_HOLD_MS);
    }
  }, { passive: true });
  flowOverlay.addEventListener('touchmove', function (e) {
    if (!flowTouch.active) return;
    var t = flowTouchPoint(e);
    if (!t) return;
    var dx = t.clientX - flowTouch.sx;
    var dy = t.clientY - flowTouch.sy;
    flowTouch.dx = dx; flowTouch.dy = dy;
    /* 已进入长按加速：忽略手指微小抖动，保持 2× 直到松手 */
    if (flowTouch.accelerate) {
      if (e.cancelable) e.preventDefault();
      return;
    }
    if (!flowTouch.axis) {
      if (Math.abs(dx) < FLOW_TOUCH_SLOP && Math.abs(dy) < FLOW_TOUCH_SLOP) return;
      if (flowTouch.holdTimer) flowCancelHoldTimer();
      flowTouch.axis = Math.abs(dy) >= Math.abs(dx) ? 'v' : 'h';
      if (flowTouch.axis === 'v') flowTouch.dragging = true;
    }
    if (flowTouch.axis === 'h') {
      if (e.cancelable) e.preventDefault();
      flowUpdateHorizontalSeek(dx);
      return;
    }
    if (flowTouch.axis !== 'v') return;
    if (e.cancelable) e.preventDefault();
    var allow = dy < 0 ? !!flowState.list[flowState.index + 1] : (dy > 0 && flowState.index > 0);
    var eff = allow ? dy : dy * 0.22;
    flowTrackMoving();
    flowTrack.style.transition = 'none';
    flowTrack.style.transform = 'translate3d(0,' + eff + 'px,0)';
  }, { passive: false });
  flowOverlay.addEventListener('touchend', function () {
    if (!flowTouch.active) return;
    flowTouch.active = false;
    flowStopAccelerate();
    if (flowTouch.holdConsumed) {
      flowTouch.holdConsumed = false;
      return;
    }
    if (!flowState.open) { flowHideSeekHud(); return; }
    var dx = flowTouch.dx, dy = flowTouch.dy;
    var dt = Math.max(1, performance.now() - flowTouch.t);
    if (flowTouch.seeking && flowTouch.axis === 'h') {
      var target = flowTouch.seekTarget;
      var delta = Math.round(target - flowTouch.seekBase);
      try { flowVideo.currentTime = target; } catch (e) {}
      flowTouch.seeking = false;
      flowHideSeekHud();
      if (Math.abs(delta) >= 1) {
        flowShowHint((delta > 0 ? '快进 ' : '快退 ') + Math.abs(delta) + 's', 1200);
        flowFlashCenter(delta > 0 ? '⏩' : '⏪');
      }
      return;
    }
    if (!flowTouch.dragging) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 500) flowTogglePlay();
      return;
    }
    flowTouch.dragging = false;
    var threshold = Math.min(130, flowH() * 0.16);
    var quick = Math.abs(dy) / dt > 0.55 && Math.abs(dy) > 36;
    if (Math.abs(dy) > threshold || quick) {
      if (dy < 0) flowTryNext(); else flowTryPrev();
    } else {
      flowSnapBack();
    }
  }, { passive: true });
  flowOverlay.addEventListener('touchcancel', function () {
    if (!flowTouch.active) return;
    flowTouch.active = false;
    flowTouch.dragging = false;
    flowTouch.seeking = false;
    flowTouch.holdConsumed = false;
    flowStopAccelerate();
    flowHideSeekHud();
    if (flowState.open) flowSnapBack();
  }, { passive: true });
}
if (flowCloseBtn) flowCloseBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  closeFlowMode();
});
if (flowLikeBtn) flowLikeBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  if (flowReadyItemForAction()) toggleVideoLike();
});
if (flowCoinBtn) flowCoinBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  if (flowReadyItemForAction()) openCoinSheet();
});
if (flowFavBtn) flowFavBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  if (flowReadyItemForAction()) openFavSheet();
});
if (flowCommentBtn) flowCommentBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  var it = flowCurrentItem();
  if (it) openFlowComments(it);
});
if (flowUpFollowBtn) flowUpFollowBtn.addEventListener('click', async function (e) {
  e.stopPropagation();
  var item = flowCurrentItem();
  if (!item || !item.ownerMid || item._upBusy) return;
  var selfMid = upOwnMid();
  if (selfMid && String(selfMid) === String(item.ownerMid)) return;
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var target = !item.ownerFollowed;
  var prevAttr = item.ownerAttr || 0;
  var prevFans = item.ownerFans;
  item._upBusy = true;
  item.ownerFollowed = target;
  item.ownerAttr = target ? (prevAttr === 6 ? 6 : 2) : 0;
  if (item.ownerFans != null) item.ownerFans = Math.max(0, item.ownerFans + (target ? 1 : -1));
  flowRenderUpBlock(item);
  try {
    await postForm('https://api.bilibili.com/x/relation/modify', {
      fid: item.ownerMid, act: target ? 1 : 2, re_src: 11, csrf: csrf
    });
    var cache = flowUpCache[String(item.ownerMid)];
    if (cache) cache.attr = item.ownerAttr;
    showToast(target ? '已关注' : '已取消关注');
  } catch (err) {
    item.ownerFollowed = !target;
    item.ownerAttr = prevAttr;
    item.ownerFans = prevFans;
    showToast((target ? '关注' : '取消关注') + '失败：' + ((err && err.message) || err));
  } finally {
    item._upBusy = false;
    if (flowCurrentItem() === item) flowRenderUpBlock(item);
  }
});
if (flowCommentCloseBtn) flowCommentCloseBtn.addEventListener('click', function (e) {
  e.stopPropagation();
  closeFlowComments();
});
if (flowCommentMaskEl) flowCommentMaskEl.addEventListener('click', function (e) {
  if (e.target === flowCommentMaskEl) closeFlowComments();
});
if (flowCommentScrollEl) flowCommentScrollEl.addEventListener('scroll', function () {
  if (flowState.commentRaf) return;
  flowState.commentRaf = requestAnimationFrame(function () {
    flowState.commentRaf = 0;
    flowScheduleVisibleComps();
    flowLoadMoreComments();
  });
}, { passive: true });
if (flowVideo) {
  flowVideo.addEventListener('playing', function () { flowVideo.classList.add('vp-video-ready'); flowHideMask(); });
  flowVideo.addEventListener('canplay', function () { if (flowVideo.currentSrc) flowHideMask(); });
  flowVideo.addEventListener('waiting', function () { if (flowVideo.currentSrc) flowShowLoading('缓冲中…'); });
  flowVideo.addEventListener('error', function () { flowVideo.classList.remove('vp-video-ready'); if (flowState.open && flowVideo.getAttribute('src')) flowShowError('播放失败，上滑看下一个'); });
  flowVideo.addEventListener('loadedmetadata', function () { flowApplyVideoFit(); });
}
/* 首页顶部下滑保持 0.8 秒：流视频页面从上方滑下进入（取消原长按拖动设计） */
var FLOW_HOLD_START_DIST = 18;
var FLOW_HOLD_MIN_DIST = 8;
var FLOW_HOLD_DURATION = 800;
var suppressFeedClickUntil = 0;
var flowHold = {
  active: false, touchId: null, startY: 0, card: null,
  startedAt: 0, raf: 0, triggered: false
};
var flowHoldTip = document.getElementById('flowHoldTip');
var flowHoldText = document.getElementById('flowHoldText');
var flowHoldBar = document.getElementById('flowHoldBar');
var flowHoldCount = document.getElementById('flowHoldCount');
var flowHoldHideTimer = 0;
function feedVideoFromCard(card) {
  if (!card) return null;
  if (card._video) return card._video;
  var bvid = card.getAttribute('data-bvid');
  if (!bvid) return null;
  var img = card.querySelector('.thumb-wrap img');
  var titleEl = card.querySelector('.card-title');
  var upEl = card.querySelector('.card-meta .up');
  return {
    bvid: bvid, cid: 0,
    title: titleEl ? titleEl.textContent.trim() : '',
    pic: img ? (img.currentSrc || img.src || '') : '',
    owner: upEl ? upEl.textContent.replace(/^UP\s*·\s*/, '').trim() : '',
    views: 0, danmaku: 0, duration: 0
  };
}
function flowHoldCardAt(target) {
  /* 只认真正的首页卡片：不做兜底查询，否则设置页等浮层里的手势会被错误安到 feed 卡片上 */
  return target && target.closest ? target.closest('#feed .card') : null;
}
function flowHoldTipShow(show) {
  if (!flowHoldTip) return;
  if (show) {
    clearTimeout(flowHoldHideTimer);
    flowHoldTip.hidden = false;
    void flowHoldTip.offsetWidth;
    flowHoldTip.classList.add('show');
  } else {
    flowHoldTip.classList.remove('show', 'ready');
    clearTimeout(flowHoldHideTimer);
    flowHoldHideTimer = setTimeout(function () {
      if (!flowHoldTip.classList.contains('show')) flowHoldTip.hidden = true;
    }, 230);
  }
}
function flowHoldPaint(elapsed) {
  var p = Math.max(0, Math.min(1, elapsed / FLOW_HOLD_DURATION));
  if (flowHoldBar) flowHoldBar.style.width = (p * 100).toFixed(1) + '%';
  if (flowHoldCount) flowHoldCount.textContent = Math.max(0, (FLOW_HOLD_DURATION - elapsed) / 1000).toFixed(1) + 's';
}
function flowHoldSetPhase(ready) {
  if (!flowHoldText) return;
  var key = ready ? '正在进入流视频…' : '保持下滑进入流视频';
  var lang = (typeof i18nState !== 'undefined' && i18nState.lang) ? i18nState.lang : 'zh';
  var text = key;
  if (lang !== 'zh') {
    var tr = (typeof i18nGetTranslated === 'function') ? i18nGetTranslated(lang, key) : '';
    if (!tr && typeof i18nQueueKey === 'function') i18nQueueKey(lang, key);
    if (tr) text = tr;
  }
  if (flowHoldText.textContent !== text) flowHoldText.textContent = text;
}
function flowHoldStopRaf() {
  if (flowHold.raf) { cancelAnimationFrame(flowHold.raf); flowHold.raf = 0; }
}
function flowHoldTick() {
  flowHold.raf = 0;
  if (!flowHold.active || !flowHold.startedAt) return;
  var elapsed = performance.now() - flowHold.startedAt;
  flowHoldPaint(elapsed);
  if (elapsed >= FLOW_HOLD_DURATION) { flowHoldTrigger(); return; }
  flowHold.raf = requestAnimationFrame(flowHoldTick);
}
function flowHoldBegin() {
  if (flowHold.startedAt || flowHold.triggered) return;
  flowHold.startedAt = performance.now();
  flowHoldTipShow(true);
  flowHoldSetPhase(false);
  flowHoldPaint(0);
  flowHoldStopRaf();
  flowHold.raf = requestAnimationFrame(flowHoldTick);
}
function flowHoldCancel() {
  flowHoldStopRaf();
  flowHold.startedAt = 0;
  if (flowHoldTip) {
    flowHoldTip.classList.remove('ready');
    flowHoldTipShow(false);
  }
  if (flowHoldBar) flowHoldBar.style.width = '0%';
}
function flowHoldReset(hardHide) {
  clearTimeout(flowHoldHideTimer);
  flowHoldStopRaf();
  flowHold.active = false;
  flowHold.touchId = null;
  flowHold.startY = 0;
  flowHold.card = null;
  flowHold.startedAt = 0;
  flowHold.triggered = false;
  if (flowHoldTip) {
    if (hardHide) {
      flowHoldTip.classList.remove('show', 'ready');
      flowHoldTip.hidden = true;
    } else {
      flowHoldTipShow(false);
    }
  }
  if (hardHide && flowHoldBar) flowHoldBar.style.width = '0%';
}
function flowHoldTrigger() {
  if (flowHold.triggered) return;
  flowHold.triggered = true;
  flowHoldStopRaf();
  flowHold.active = false;
  var card = flowHold.card;
  var video = card ? feedVideoFromCard(card) : null;
  pull.active = false;
  pull.dist = 0;
  setPullVisual(0, false);
  flowHoldPaint(FLOW_HOLD_DURATION);
  flowHoldSetPhase(true);
  if (flowHoldTip) flowHoldTip.classList.add('ready');
  suppressFeedClickUntil = Date.now() + 1200;
  try { if (navigator.vibrate) navigator.vibrate(14); } catch (e) {}
  clearTimeout(flowHoldHideTimer);
  flowHoldHideTimer = setTimeout(function () {
    if (flowHoldTip) {
      flowHoldTip.classList.remove('show', 'ready');
      flowHoldTip.hidden = true;
    }
    if (flowHoldBar) flowHoldBar.style.width = '0%';
  }, 260);
  flowHold.card = null;
  if (video) enterFlowMode(video);
}
if (feedEl) {
  feedEl.addEventListener('click', function (e) {
    if (Date.now() < suppressFeedClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  feedEl.addEventListener('contextmenu', function (e) {
    var card = e.target && e.target.closest ? e.target.closest('.card') : null;
    if (card) e.preventDefault();
  }, true);
  feedEl.addEventListener('dragstart', function (e) {
    if (e.target && e.target.closest && e.target.closest('.card')) e.preventDefault();
  });
  feedEl.addEventListener('selectstart', function (e) {
    if (e.target && e.target.closest && e.target.closest('.card')) e.preventDefault();
  });
}

