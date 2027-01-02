/* ---------- 评论区：成分检测（按需 + 缓存 + 限速，避免风控） ---------- */
var COMP_CACHE_PREFIX = 'bili_comp_';
var compMem = {};
var compQueue = [];
var compPending = {};
var compBusy = false;
var compLastRequestAt = 0;

function sleepMs(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function getCompCache(mid) {
  if (compMem[mid]) return compMem[mid];
  try {
    var data = JSON.parse(localStorage.getItem(COMP_CACHE_PREFIX + mid) || 'null');
    if (!data) return null;
    var valid = data.expires ? Date.now() < data.expires : (data.ts && Date.now() - data.ts < 24 * 3600 * 1000);
    if (valid) {
      compMem[mid] = data.tags || [];
      return compMem[mid];
    }
  } catch (e) {}
  return null;
}
function setCompCache(mid, tags, ttlMs) {
  if (ttlMs && ttlMs < 24 * 3600 * 1000) {
    try { localStorage.setItem(COMP_CACHE_PREFIX + mid, JSON.stringify({ expires: Date.now() + ttlMs, tags: tags })); } catch (e) {}
    return;
  }
  compMem[mid] = tags;
  try { localStorage.setItem(COMP_CACHE_PREFIX + mid, JSON.stringify({ ts: Date.now(), tags: tags })); } catch (e) {}
}
function renderBadgesFor(mid, tags) {
  var items = document.querySelectorAll('.comment-item[data-mid="' + mid + '"]');
  for (var i = 0; i < items.length; i++) {
    var box = items[i].querySelector('.comment-badges');
    if (!box) continue;
    if (!tags || !tags.length) { box.innerHTML = ''; box.classList.add('is-empty'); continue; }
    box.classList.remove('is-empty');
    box.innerHTML = tags.map(function (tag) {
      var icon = tag.icon || '';
      var iconHtml = '';
      if (icon && (icon.indexOf('http') === 0 || icon.indexOf('data:') === 0)) {
        iconHtml = '<img referrerpolicy="no-referrer" src="' + esc(icon) + '" alt="">';
      } else if (icon) {
        iconHtml = '<span class="emoji">' + esc(icon) + '</span>';
      }
      return '<span class="comp-tag">' + iconHtml + esc(tag.name) + '</span>';
    }).join('');
    box.scrollLeft = 0;
  }
}
function scheduleComposition(mid) {
  if (!mid) return;
  var cached = getCompCache(mid);
  if (cached) { renderBadgesFor(mid, cached); return; }
  if (compPending[mid]) return;
  compPending[mid] = true;
  compQueue.push(mid);
  processCompQueue();
}
async function throttleComp(ms) {
  var wait = compLastRequestAt + ms - Date.now();
  if (wait > 0) await sleepMs(wait);
  compLastRequestAt = Date.now();
}
async function processCompQueue() {
  if (compBusy) return;
  compBusy = true;
  while (compQueue.length) {
    var mid = compQueue.shift();
    try {
      var tags = [];
      for (var b = 0; b < CHECKERS.length; b++) {
        var br = CHECKERS[b];
        if (br.blacklist && br.blacklist.indexOf(Number(mid)) >= 0) {
          tags.push({ name: br.displayName, icon: br.displayIcon || '' });
        }
      }
      // 关注列表：只取第 1 页
      var followingMids = [];
      try {
        await throttleComp(320);
        var fj = await fetchJson('https://api.bilibili.com/x/relation/followings', { vmid: mid, pn: 1 }, true);
        if (fj.code === 0 && fj.data && fj.data.list) {
          followingMids = fj.data.list.map(function (x) { return x.mid; });
        }
      } catch (e) {}
      // 空间动态：只取第 1 页，关键词匹配
      var dynText = '';
      try {
        await throttleComp(320);
        var dj = await fetchJson('https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space', { host_mid: mid }, true);
        if (dj.code === 0 && dj.data && dj.data.items) dynText = JSON.stringify(dj.data.items);
      } catch (e) {}
      for (var i = 0; i < CHECKERS.length; i++) {
        var rule = CHECKERS[i];
        if (!rule.displayName) continue;
        var hit = false;
        if (rule.followings && rule.followings.length && followingMids.length) {
          for (var f = 0; f < rule.followings.length; f++) {
            if (followingMids.indexOf(Number(rule.followings[f])) >= 0) { hit = true; break; }
          }
        }
        if (!hit && rule.keywords && rule.keywords.length && dynText) {
          for (var k = 0; k < rule.keywords.length; k++) {
            var kw = rule.keywords[k];
            if (kw && dynText.indexOf(kw) >= 0) { hit = true; break; }
          }
        }
        if (hit && !tags.some(function (t) { return t.name === rule.displayName; })) {
          tags.push({ name: rule.displayName, icon: rule.displayIcon || '' });
        }
      }
      setCompCache(mid, tags);
      renderBadgesFor(mid, tags);
    } catch (e) {
      setCompCache(mid, [], 5 * 60 * 1000);
    } finally {
      delete compPending[mid];
    }
  }
  compBusy = false;
}

/* ---------- 评论区：懒加载观察器（只处理进入视口的评论/回复） ---------- */
var replyObserver = null;
var badgeObserver = null;
var detailBadgeObserver = null;
function ensureCommentObservers() {
  if (!replyObserver) {
    replyObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var box = entry.target;
        var rootRpid = box.getAttribute('data-root');
        var oid = currentAid();
        if (entry.isIntersecting) {
          box.dataset.visible = '1';
          if (box.dataset.loaded) return;
          if (isFastCommentScroll('overlay')) return;
          loadRootReplies(box, 1);
        } else {
          delete box.dataset.visible;
          if (oid && rootRpid) {
            var key = 'reply:' + replyCacheKey(oid, rootRpid, 1, REPLY_PS);
            commentQueueCancel(function (e) { return e.key === key && e.cancellable; });
          }
        }
      });
    }, { root: overlayScroll, rootMargin: '300px 0px' });
  }
  if (!badgeObserver) {
    badgeObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        if (isFastCommentScroll('overlay')) return;
        var el = entry.target;
        badgeObserver.unobserve(el);
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      });
    }, { root: overlayScroll, rootMargin: '60px 0px' });
  }
  if (!detailBadgeObserver) {
    detailBadgeObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        if (isFastCommentScroll('detail')) return;
        var el = entry.target;
        detailBadgeObserver.unobserve(el);
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      });
    }, { root: detailScroll, rootMargin: '60px 0px' });
  }
}
function activateCommentEl(el) {
  ensureCommentObservers();
  var mid = el.getAttribute('data-mid');
  if (mid) badgeObserver.observe(el);
}
function activateDetailEl(el) {
  ensureCommentObservers();
  var mid = el.getAttribute('data-mid');
  if (mid) detailBadgeObserver.observe(el);
}
function resetCommentObservers() {
  if (replyObserver) replyObserver.disconnect();
  if (badgeObserver) badgeObserver.disconnect();
  if (detailBadgeObserver) detailBadgeObserver.disconnect();
}
/* 快速滑动检测：毫秒间掠过大量评论时不立即加载回复/成分等资源，等滚动停下再处理可见项 */
var commentScrollTrack = {
  overlay: { y: 0, t: 0, fastUntil: 0, timer: 0 },
  detail: { y: 0, t: 0, fastUntil: 0, timer: 0 },
  float: { y: 0, t: 0, fastUntil: 0, timer: 0 }
};
function trackCommentScroll(kind, container) {
  var tr = commentScrollTrack[kind];
  var now = performance.now();
  var y = container.scrollTop;
  if (tr.t && now - tr.t < 160) {
    var dy = Math.abs(y - tr.y);
    var dt = Math.max(1, now - tr.t);
    if (dy > 120 || dy / dt > 1.8) tr.fastUntil = now + 220;
  }
  tr.y = y;
  tr.t = now;
  clearTimeout(tr.timer);
  tr.timer = setTimeout(function () {
    tr.fastUntil = 0;
    onCommentScrollSettle(kind);
  }, 150);
}
function isFastCommentScroll(kind) {
  var tr = commentScrollTrack[kind || 'overlay'];
  return !!(tr && tr.fastUntil > performance.now());
}
function processVisibleCommentWork() {
  ensureCommentObservers();
  if (state.overlayOpen && !state.detailOpen && !panelComments.hidden) {
    var rootRect = overlayScroll.getBoundingClientRect();
    Array.prototype.forEach.call(commentList.querySelectorAll('.comment-replies'), function (box) {
      if (box.dataset.loaded || box.dataset.loading) return;
      var r = box.getBoundingClientRect();
      if (r.bottom >= rootRect.top - 300 && r.top <= rootRect.bottom + 300) {
        box.dataset.visible = '1';
        loadRootReplies(box, 1);
      }
    });
    Array.prototype.forEach.call(commentList.querySelectorAll('.comment-item[data-mid]'), function (el) {
      var r = el.getBoundingClientRect();
      if (r.bottom >= rootRect.top - 60 && r.top <= rootRect.bottom + 60) {
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      }
    });
  }
  if (state.detailOpen) {
    var dRect = detailScroll.getBoundingClientRect();
    Array.prototype.forEach.call(detailReplies.querySelectorAll('.comment-item[data-mid]'), function (el) {
      var r = el.getBoundingClientRect();
      if (r.bottom >= dRect.top - 60 && r.top <= dRect.bottom + 60) {
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      }
    });
  }
  if (vpFloatList && vpFloatComments && !vpFloatComments.hidden) {
    var fRect = vpFloatList.getBoundingClientRect();
    Array.prototype.forEach.call(vpFloatList.querySelectorAll('.comment-replies'), function (box) {
      if (box.dataset.loaded || box.dataset.loading) return;
      var r = box.getBoundingClientRect();
      if (r.bottom >= fRect.top - 220 && r.top <= fRect.bottom + 220) {
        box.dataset.visible = '1';
        loadRootReplies(box, 1);
      }
    });
    Array.prototype.forEach.call(vpFloatList.querySelectorAll('.comment-item[data-mid]'), function (el) {
      var r = el.getBoundingClientRect();
      if (r.bottom >= fRect.top - 60 && r.top <= fRect.bottom + 60) {
        var mid = el.getAttribute('data-mid');
        if (mid) scheduleComposition(mid);
      }
    });
  }
}

/* ---------- 评论区：渲染（根评论 + 回复预览；两种排序共用） ---------- */
function markReplyContainer(rootRpid, reply) {
  var hasReplies = (reply.rcount || reply.count || 0) > 0 || (reply.replies && reply.replies.length > 0);
  if (!hasReplies) return null;
  var box = document.createElement('div');
  box.className = 'comment-replies';
  box.setAttribute('data-root', String(rootRpid));
  // 随根评论一起立即预载回复（不再等滚动进入视口才加载）
  box.innerHTML = '<div class="reply-loading"><span class="spinner"></span> 回复加载中…</div>';
  return box;
}
function createRootCommentWrap(r, index, observeList, boxes) {
  var rpid = String(r.rpid);
  state.rootMap[rpid] = r;
  var wrap = document.createElement('div');
  wrap.className = 'comment-root-wrap';
  wrap.setAttribute('data-cidx', String(index));
  wrap.setAttribute('data-root-rpid', rpid);
  var item = renderCommentItem(r);
  item.classList.add('comment-root');
  item.setAttribute('data-root-rpid', rpid);
  item.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.comment-replies, .comment-badges, .comment-actions, .comment-act, .show-replies-btn, .comment-expand-row')) return;
    openCommentDetail(rpid);
  });
  wrap.appendChild(item);
  if (observeList) observeList.push(item);
  var box = markReplyContainer(rpid, r);
  if (box) {
    wrap.appendChild(box);
    if (boxes) boxes.push(box);
  }
  return { wrap: wrap, item: item, box: box };
}
function ensureCommentTopSpacer() {
  var sp = document.getElementById('commentTopSpacer');
  if (!sp) {
    sp = document.createElement('div');
    sp.id = 'commentTopSpacer';
    sp.className = 'comment-top-spacer';
    commentList.insertBefore(sp, commentList.firstChild);
  }
  sp.style.height = (state.commentPrunedHeight || 0) + 'px';
  return sp;
}
function appendRootComments(replies, treeMode, startIndex) {
  ensureCommentTopSpacer();
  if (typeof startIndex !== 'number') startIndex = Math.max(0, (state.commentReplies ? state.commentReplies.length : replies.length) - replies.length);
  var frag = document.createDocumentFragment();
  var observeList = [];
  var boxes = [];
  replies.forEach(function (r, i) {
    var res = createRootCommentWrap(r, startIndex + i, observeList, boxes);
    frag.appendChild(res.wrap);
  });
  commentList.appendChild(frag);
  observeList.forEach(activateCommentEl);
  if (boxes.length) {
    boxes.forEach(queueReplyPreviewLoad);
  }
}
function collectCommentEls(root, out) {
  if (root.classList && root.classList.contains('comment-item')) out.push(root);
  Array.prototype.forEach.call(root.querySelectorAll('.comment-item'), function (el) { out.push(el); });
}
function attachReplyClick(item, rootRpid) {
  item.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.comment-badges, .comment-actions, .comment-act, .comment-expand-row')) return;
    openCommentDetail(rootRpid);
  });
}
/* 关联顺序：按 parent -> children 递归建树（Reddit 式树状：连续主干线 + 分支折叠） */
var detailCollapsed = {};
function setReplyNodeCollapsed(node, rpid, thread, tip, toggle, collapsed) {
  if (collapsed) detailCollapsed[rpid] = true; else delete detailCollapsed[rpid];
  node.classList.toggle('tree-collapsed', collapsed);
  thread.hidden = collapsed;
  tip.hidden = !collapsed;
  toggle.classList.toggle('collapsed', collapsed);
  toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  toggle.setAttribute('aria-label', collapsed ? '展开回复' : '折叠回复');
}
function replyAuthorMid(r) {
  if (!r) return '';
  if (r.mid != null) return String(r.mid);
  var m = r.member || {};
  if (m.mid != null) return String(m.mid);
  if (m.vmid != null) return String(m.vmid);
  return '';
}
function buildReplyTree(replies, rootRpid) {
  var rootId = String(rootRpid);
  var byRpid = {};
  replies.forEach(function (r) { byRpid[String(r.rpid)] = r; });
  var rawChildren = {};
  replies.forEach(function (r) {
    var parent = String(r.parent);
    if (parent === rootId || !byRpid[parent]) parent = rootId;
    if (!rawChildren[parent]) rawChildren[parent] = [];
    rawChildren[parent].push(r);
  });
  /* 重复参与者扁平化：2~3 人互相回复形成长链时，不再继续增加嵌套层级 */
  var rootReply = (state.rootMap && state.rootMap[rootId]) || null;
  var rootMid = replyAuthorMid(rootReply);
  var displayParent = {};
  var walking = {};
  function normalize(parentId, ancestors) {
    var list = rawChildren[parentId] || [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var rid = String(r.rpid);
      if (walking[rid]) continue;
      walking[rid] = 1;
      var mid = replyAuthorMid(r);
      var repeatIdx = -1;
      if (mid) {
        for (var ai = ancestors.length - 1; ai >= 0; ai--) {
          if (ancestors[ai].mid === mid) { repeatIdx = ai; break; }
        }
      }
      var dp = parentId;
      if (repeatIdx >= 0 && ancestors.length >= 2) {
        dp = repeatIdx === 0 ? rootId : ancestors[repeatIdx - 1].rpid;
      }
      if (dp === rid) dp = rootId;
      displayParent[rid] = dp;
      normalize(rid, ancestors.concat([{ rpid: rid, mid: mid }]));
      delete walking[rid];
    }
  }
  normalize(rootId, [{ rpid: rootId, mid: rootMid }]);
  var childrenMap = {};
  replies.forEach(function (r) {
    var rid = String(r.rpid);
    var parent = displayParent[rid];
    if (!parent || parent === rid) parent = rootId;
    if (!childrenMap[parent]) childrenMap[parent] = [];
    childrenMap[parent].push(r);
  });
  function sortByTime(arr) {
    return arr.slice().sort(function (a, b) { return (a.ctime || 0) - (b.ctime || 0); });
  }
  Object.keys(childrenMap).forEach(function (k) { childrenMap[k] = sortByTime(childrenMap[k]); });
  /* 折叠时需要提示的隐藏回复总数（包含所有后代） */
  function countSubtree(rpid) {
    var kids = childrenMap[String(rpid)];
    if (!kids || !kids.length) return 0;
    var n = 0;
    for (var i = 0; i < kids.length; i++) n += 1 + countSubtree(String(kids[i].rpid));
    return n;
  }
  function build(r, depth) {
    var rpid = String(r.rpid);
    var node = document.createElement('div');
    node.className = 'reply-node';
    node.setAttribute('data-rpid', rpid);
    node.setAttribute('data-depth', String(depth));
    var item = renderCommentItem(r, { sub: true, rootRpid: rootRpid });
    attachReplyClick(item, rootRpid);
    node.appendChild(item);
    var kids = childrenMap[rpid];
    if (kids && kids.length) {
      var childDepth = depth + 1;
      var thread = document.createElement('div');
      thread.className = 'reply-thread' + (childDepth >= 4 ? ' tree-deep' : '');
      thread.setAttribute('data-depth', String(childDepth));
      kids.forEach(function (kid) { thread.appendChild(build(kid, childDepth)); });
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'reply-toggle';
      toggle.setAttribute('aria-label', '折叠回复');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.innerHTML = '<span class="reply-toggle-icon"></span>';
      var tip = document.createElement('button');
      tip.type = 'button';
      tip.className = 'reply-collapsed-tip';
      tip.hidden = true;
      tip.innerHTML = '<span class="reply-collapsed-arrow">▸</span><span>' + countSubtree(rpid) + ' 条回复已折叠</span>';
      toggle.addEventListener('click', function (e) {
        e.stopPropagation();
        setReplyNodeCollapsed(node, rpid, thread, tip, toggle, !detailCollapsed[rpid]);
      });
      tip.addEventListener('click', function (e) {
        e.stopPropagation();
        setReplyNodeCollapsed(node, rpid, thread, tip, toggle, false);
      });
      node.appendChild(toggle);
      node.appendChild(thread);
      node.appendChild(tip);
      if (detailCollapsed[rpid]) setReplyNodeCollapsed(node, rpid, thread, tip, toggle, true);
    }
    return node;
  }
  var thread = document.createElement('div');
  thread.className = 'reply-thread';
  thread.setAttribute('data-depth', '1');
  (childrenMap[String(rootRpid)] || []).forEach(function (r) { thread.appendChild(build(r, 1)); });
  return thread;
}
/* 时间顺序：回复平铺按时间排，同样用贯穿线 */
function buildReplyFlatThread(replies, rootRpid) {
  var thread = document.createElement('div');
  thread.className = 'reply-thread';
  replies.slice().sort(function (a, b) { return (a.ctime || 0) - (b.ctime || 0); }).forEach(function (r) {
    var node = document.createElement('div');
    node.className = 'reply-node';
    var item = renderCommentItem(r, { sub: true, rootRpid: rootRpid });
    attachReplyClick(item, rootRpid);
    node.appendChild(item);
    thread.appendChild(node);
  });
  return thread;
}
/* 主列表回复预览：只展示点赞最多的前 3 条 */
function buildPreviewThread(topReplies, rootRpid) {
  var thread = document.createElement('div');
  thread.className = 'reply-thread';
  topReplies.forEach(function (r) {
    var node = document.createElement('div');
    node.className = 'reply-node';
    var item = renderCommentItem(r, { sub: true, rootRpid: rootRpid });
    attachReplyClick(item, rootRpid);
    node.appendChild(item);
    thread.appendChild(node);
  });
  return thread;
}

/* ---------- 评论请求统一队列（P0 用户点击 > P1 回复预取 > P2 主评论预取） ---------- */
var REPLY_PS = 15;
// 评论主接口改为时间序（mode=2）游标翻页，单页约返回 29~30 条
var ROOT_PS = 30;
// 本地热门排序：首屏补拉到 4 页（约 110+ 条）作为初始排序池；滚动加载设页数上限与请求间隔
var ROOT_INITIAL_PAGES = 4;
var ROOT_MAX_AUTO_PAGES = 40;
var ROOT_REQ_GAP_MS = 700;
var commentRootLastReqAt = 0;
var commentRootGapTimer = 0;
var commentPreloadGen = 0;
var replyCache = {};
var rootPageCache = {};
var commentQueue = {
  running: null,
  pending: [],
  byKey: {},
  seq: 0,
  scope: 0,
  pausedUntil: 0,
  riskLevel: 0,
  lastBackoffAt: 0,
  lastSuccessAt: 0
};
function currentAid() {
  if (state.flowCommentCtx && state.flowCommentCtx.aid) return state.flowCommentCtx.aid;
  return state.videoData && state.videoData.aid;
}
function replyCacheKey(oid, rootRpid, page, ps) {
  return String(oid) + ':' + String(rootRpid) + ':' + page + ':' + (ps || REPLY_PS);
}
function rootPageKey(aid, treeMode, page) {
  return aid + ':' + (treeMode ? 'tree' : 'time') + ':' + page;
}
/* ---------- 长按评论正文：直接写入系统剪贴板（无确认弹窗） ---------- */
(function initCommentLongPressCopy() {
  var timer = 0, sx = 0, sy = 0, target = null, suppressClick = false;
  function cancel() {
    if (timer) { clearTimeout(timer); timer = 0; }
    target = null;
  }
  function rawText(el) {
    var item = el && el.closest ? el.closest('.comment-item') : null;
    if (item && typeof item._origMsg === 'string' && item._origMsg) return item._origMsg;
    return el ? String(el.textContent || '').trim() : '';
  }
  document.addEventListener('touchstart', function (e) {
    suppressClick = false;
    cancel();
    if (!e.touches || e.touches.length !== 1) return;
    var t = e.target && e.target.closest ? e.target.closest('.comment-text') : null;
    if (!t) return;
    target = t;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    timer = setTimeout(function () {
      timer = 0;
      if (!target || !document.body.contains(target)) return;
      var text = rawText(target);
      if (!text) return;
      suppressClick = true;
      var ok = false;
      try {
        if (window.AndroidBridge && window.AndroidBridge.copyText) {
          window.AndroidBridge.copyText(text);
          ok = true;
        }
      } catch (err) {}
      if (!ok) {
        try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text); } catch (err2) {}
      }
      try { if (navigator.vibrate) navigator.vibrate(12); } catch (err3) {}
      showToast('已复制评论');
    }, 450);
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!timer) return;
    var p = e.touches && e.touches[0];
    if (!p) return;
    if (Math.abs(p.clientX - sx) > 10 || Math.abs(p.clientY - sy) > 10) cancel();
  }, { passive: true });
  document.addEventListener('touchend', function () { if (timer) cancel(); }, { passive: true });
  document.addEventListener('touchcancel', cancel, { passive: true });
  document.addEventListener('click', function (e) {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
})();

/* ---------- 评论文本内存预存：只存内存（不落盘），打开视频时秒算热度，图片/表情/回复预览照常懒加载 ---------- */
var COMMENT_MEM_TTL = 10 * 60 * 1000;
var COMMENT_MEM_MAX = 8;
var commentMemoryPrefetch = {};
var commentPrefetchQueue = [];
var commentPrefetchWorker = false;
var commentPrefetchLastReqAt = 0;

function commentMemTrim(keepAid) {
  var now = Date.now();
  Object.keys(commentMemoryPrefetch).forEach(function (k) {
    var e = commentMemoryPrefetch[k];
    if (!e) return;
    if (keepAid !== k && now - (e.ts || 0) > COMMENT_MEM_TTL) {
      e.canceled = true;
      delete commentMemoryPrefetch[k];
    }
  });
  while (Object.keys(commentMemoryPrefetch).length > COMMENT_MEM_MAX) {
    var oldest = null;
    Object.keys(commentMemoryPrefetch).forEach(function (k) {
      if (k === keepAid) return;
      var e = commentMemoryPrefetch[k];
      if (!oldest || (e.ts || 0) < (commentMemoryPrefetch[oldest].ts || 0)) oldest = k;
    });
    if (!oldest) break;
    commentMemoryPrefetch[oldest].canceled = true;
    delete commentMemoryPrefetch[oldest];
  }
}
function commentMemoryPrefetchDropBvid(bvid) {
  if (!bvid) return;
  Object.keys(commentMemoryPrefetch).forEach(function (k) {
    var e = commentMemoryPrefetch[k];
    if (e && e.bvid === bvid) {
      e.canceled = true;
      delete commentMemoryPrefetch[k];
    }
  });
}
function commentMemoryPrefetchClear() {
  Object.keys(commentMemoryPrefetch).forEach(function (k) {
    if (commentMemoryPrefetch[k]) commentMemoryPrefetch[k].canceled = true;
  });
  commentMemoryPrefetch = {};
  commentPrefetchQueue = [];
}
function commentCardVisibleInfo(bvid) {
  try {
    var cards = document.querySelectorAll('#feed .card[data-bvid]');
    var vh = window.innerHeight || 800;
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-bvid') !== bvid) continue;
      var r = cards[i].getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      var visTop = Math.max(r.top, 0), visBottom = Math.min(r.bottom, vh);
      var ratio = Math.max(0, visBottom - visTop) / r.height;
      if (ratio < 0.35) return null;
      return { ratio: ratio, dist: Math.abs((r.top + r.bottom) / 2 - vh / 2) };
    }
  } catch (e) {}
  return null;
}
function commentMemoryPrefetchForVisibleCards() {
  if (typeof state === 'undefined' || state.activeTab !== 'home' || state.overlayOpen || state.liveRoomOpen) return;
  var cards = document.querySelectorAll('#feed .card[data-bvid]');
  var vh = window.innerHeight || 800;
  var visible = [];
  for (var i = 0; i < cards.length; i++) {
    var r = cards[i].getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    var visTop = Math.max(r.top, 0), visBottom = Math.min(r.bottom, vh);
    var ratio = Math.max(0, visBottom - visTop) / r.height;
    if (ratio < 0.35) continue;
    visible.push({ bvid: cards[i].getAttribute('data-bvid'), dist: Math.abs((r.top + r.bottom) / 2 - vh / 2) });
  }
  visible.sort(function (a, b) { return a.dist - b.dist; });
  visible.slice(0, 3).forEach(function (item, rank) {
    if (!item.bvid) return;
    var rec = typeof getValidVideoPrefetch === 'function' ? getValidVideoPrefetch(item.bvid) : null;
    if (rec && rec.view && rec.view.aid) {
      commentMemoryPrefetchKick(rec.view, rank);
    } else if (rec && rec.viewP) {
      rec.viewP.then(function (v) {
        if (v && v.aid) commentMemoryPrefetchKick(v, rank);
      });
    }
  });
}
function commentMemoryVisibleRank(bvid) {
  try {
    var cards = document.querySelectorAll('#feed .card[data-bvid]');
    var vh = window.innerHeight || 800;
    var list = [];
    for (var i = 0; i < cards.length; i++) {
      var r = cards[i].getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      var visTop = Math.max(r.top, 0), visBottom = Math.min(r.bottom, vh);
      var ratio = Math.max(0, visBottom - visTop) / r.height;
      if (ratio < 0.35) continue;
      list.push({ bvid: cards[i].getAttribute('data-bvid'), dist: Math.abs((r.top + r.bottom) / 2 - vh / 2) });
    }
    list.sort(function (a, b) { return a.dist - b.dist; });
    for (var k = 0; k < list.length; k++) if (list[k].bvid === bvid) return k;
  } catch (e) {}
  return -1;
}
function commentMemoryPrefetchOnView(view) {
  if (!view || !view.aid || !view.bvid) return;
  var rank = commentMemoryVisibleRank(view.bvid);
  if (rank < 0) return;
  commentMemoryPrefetchKick(view, rank);
}
function commentPrefetchEnqueueNext(job, entry) {
  var cur = entry.cursor || {};
  if (cur.is_end) { entry.done = true; return; }
  var nextPage = job.page + 1;
  if (nextPage > (entry.targetPages || 1)) { entry.done = true; return; }
  var pr = cur.pagination_reply || {};
  var off = pr.next_offset || '';
  if (!off) { entry.done = true; return; }
  commentPrefetchQueue.push({ aid: entry.aid, treeMode: job.treeMode, page: nextPage, offset: off });
}
function commentMemoryPrefetchKick(view, rank) {
  if (!view || !view.aid) return;
  var aid = String(view.aid);
  var now = Date.now();
  var treeMode = settings.commentOrder === 'tree';
  var wantPages = rank === 0 && treeMode ? ROOT_INITIAL_PAGES : 1;
  var entry = commentMemoryPrefetch[aid];
  if (entry && !entry.canceled && now - entry.ts < COMMENT_MEM_TTL) {
    entry.ts = now;
    if (wantPages > entry.targetPages) {
      entry.targetPages = wantPages;
      if (entry.done && entry.cursor && !entry.cursor.is_end) {
        var pr = entry.cursor.pagination_reply || {};
        var off = pr.next_offset || '';
        if (off && entry.maxPage < wantPages) {
          entry.done = false;
          commentPrefetchQueue.push({ aid: aid, treeMode: true, page: entry.maxPage + 1, offset: off, targetPages: wantPages });
          commentPrefetchPump();
        }
      }
    }
    return;
  }
  entry = {
    aid: aid, bvid: view.bvid || '', ts: now,
    pages: {}, maxPage: 0, targetPages: wantPages, cursor: null, done: false, canceled: false
  };
  commentMemoryPrefetch[aid] = entry;
  commentMemTrim(aid);
  commentPrefetchQueue.push({ aid: aid, treeMode: true, page: 1, offset: '', targetPages: wantPages });
  commentPrefetchPump();
}
function commentPrefetchPump() {
  if (commentPrefetchWorker) return;
  var job = commentPrefetchQueue.shift();
  if (!job) return;
  var entry = commentMemoryPrefetch[job.aid];
  if (!entry || entry.canceled) { commentPrefetchPump(); return; }
  if (!commentCardVisibleInfo(entry.bvid)) {
    entry.canceled = true;
    delete commentMemoryPrefetch[job.aid];
    commentPrefetchPump();
    return;
  }
  commentPrefetchWorker = true;
  var wait = Math.max(0, ROOT_REQ_GAP_MS - (Date.now() - commentPrefetchLastReqAt));
  setTimeout(function () {
    commentPrefetchLastReqAt = Date.now();
    var params = { oid: job.aid, type: 1, mode: 2, plat: 1, ps: ROOT_PS, pagination_str: JSON.stringify({ offset: job.offset || '' }) };
    apiGet('https://api.bilibili.com/x/v2/reply/wbi/main', params, { wbi: true, timeoutMs: 15000 }).then(function (data) {
      commentPrefetchWorker = false;
      var cur = (data && data.cursor) || {};
      var rec = { replies: (data && data.replies) || [], cursor: cur };
      var e = commentMemoryPrefetch[job.aid];
      if (!e || e.canceled) { commentPrefetchPump(); return; }
      e.pages[job.page] = rec;
      e.maxPage = Math.max(e.maxPage || 0, job.page);
      e.cursor = cur;
      e.ts = Date.now();
      commentPrefetchEnqueueNext(job, e);
      commentPrefetchPump();
    }, function () {
      commentPrefetchWorker = false;
      var e = commentMemoryPrefetch[job.aid];
      if (e) e.done = true;
      commentPrefetchPump();
    });
  }, wait);
}
function commentMemorySeedRootCache(aid, treeMode) {
  var entry = commentMemoryPrefetch[String(aid)];
  if (!entry || entry.canceled || !entry.pages) return false;
  if (Date.now() - entry.ts > COMMENT_MEM_TTL) {
    delete commentMemoryPrefetch[String(aid)];
    return false;
  }
  var any = false;
  for (var p = 1; p <= (entry.maxPage || 0); p++) {
    var rec = entry.pages[p];
    if (!rec) continue;
    var key = 'root:' + rootPageKey(aid, treeMode, p);
    if (!rootPageCache[key]) rootPageCache[key] = rec;
    any = true;
  }
  entry.ts = Date.now();
  return any;
}
/* 首页滚动后对进入视口的卡片补触发评论预存（低频率节流） */
var commentMemVisTimer = 0;
window.addEventListener('scroll', function () {
  if (commentMemVisTimer) return;
  commentMemVisTimer = setTimeout(function () {
    commentMemVisTimer = 0;
    try { commentMemoryPrefetchForVisibleCards(); } catch (e) {}
  }, 480);
}, { passive: true });

function commentQueueIsRiskError(err) {
  if (!err) return false;
  if (err.code === -352 || err.code === -412 || err.code === -509) return true;
  if (err.httpStatus === 412 || err.httpStatus === 429 || err.httpStatus === 509) return true;
  return err.kind === 'timeout';
}
function commentQueueNoteSuccess() {
  commentQueue.lastSuccessAt = Date.now();
  if (commentQueue.riskLevel && Date.now() - commentQueue.lastBackoffAt > 30000) commentQueue.riskLevel = 0;
}
function commentQueueNoteFailure(err) {
  if (!err || err.kind === 'abort' || err.kind === 'backoff') return;
  if (!commentQueueIsRiskError(err)) return;
  commentQueue.riskLevel = Math.min((commentQueue.riskLevel || 0) + 1, 6);
  var base = Math.min(30000 * Math.pow(2, commentQueue.riskLevel - 1), 300000);
  commentQueue.pausedUntil = Date.now() + base * (1 + Math.random() * 0.2);
  commentQueue.lastBackoffAt = Date.now();
}
function commentQueuePump() {
  if (commentQueue.running) {
    var next = commentQueue.pending[0];
    if (next && next.priority === 0 && commentQueue.running.priority > 0 && commentQueue.running.cancellable) {
      var cur = commentQueue.running;
      cur.aborted = true;
      try { cur.controller.abort(); } catch (e) {}
    }
    return;
  }
  var entry = commentQueue.pending.shift();
  if (!entry) return;
  if (entry.scope !== commentQueue.scope) {
    delete commentQueue.byKey[entry.key];
    entry.resolve(null);
    return commentQueuePump();
  }
  if (entry.priority > 0 && Date.now() < commentQueue.pausedUntil) {
    delete commentQueue.byKey[entry.key];
    var be = new Error('风控退避中');
    be.kind = 'backoff';
    entry.reject(be);
    return commentQueuePump();
  }
  entry.state = 'running';
  entry.aborted = false;
  entry.controller = new AbortController();
  commentQueue.running = entry;
  Promise.resolve().then(function () {
    return entry.run(entry.controller.signal);
  }).then(function (res) {
    if (commentQueue.running === entry) commentQueue.running = null;
    delete commentQueue.byKey[entry.key];
    commentQueueNoteSuccess();
    entry.resolve(res);
    commentQueuePump();
  }, function (err) {
    if (commentQueue.running === entry) commentQueue.running = null;
    if (entry.aborted) {
      if (entry.canceled) {
        delete commentQueue.byKey[entry.key];
        entry.resolve(null);
      } else if (entry.scope === commentQueue.scope) {
        entry.state = 'pending';
        entry.aborted = false;
        commentQueue.pending.push(entry);
        commentQueue.pending.sort(function (a, b) { return a.priority - b.priority || a.seq - b.seq; });
      } else {
        delete commentQueue.byKey[entry.key];
        entry.resolve(null);
      }
      commentQueuePump();
      return;
    }
    delete commentQueue.byKey[entry.key];
    commentQueueNoteFailure(err);
    entry.reject(err);
    commentQueuePump();
  });
}
function commentQueuePush(task) {
  task.priority = task.priority || 0;
  task.scope = task.scope == null ? commentQueue.scope : task.scope;
  var existing = commentQueue.byKey[task.key];
  if (existing) {
    if (task.priority < existing.priority) existing.priority = task.priority;
    if (task.priority === 0) existing.cancellable = false;
    return existing.promise;
  }
  if (task.scope !== commentQueue.scope) return Promise.resolve(null);
  if (task.priority > 0 && Date.now() < commentQueue.pausedUntil) {
    var be = new Error('风控退避中');
    be.kind = 'backoff';
    return Promise.reject(be);
  }
  var entry = {
    key: task.key, priority: task.priority, seq: ++commentQueue.seq, scope: task.scope,
    run: task.run, cancellable: task.cancellable !== false && task.priority > 0,
    state: 'pending', controller: null, aborted: false, promise: null, resolve: null, reject: null
  };
  entry.promise = new Promise(function (resolve, reject) { entry.resolve = resolve; entry.reject = reject; });
  commentQueue.byKey[task.key] = entry;
  commentQueue.pending.push(entry);
  commentQueue.pending.sort(function (a, b) { return a.priority - b.priority || a.seq - b.seq; });
  commentQueuePump();
  return entry.promise;
}
function commentQueueCancel(predicate) {
  for (var i = commentQueue.pending.length - 1; i >= 0; i--) {
    var e = commentQueue.pending[i];
    if (e.cancellable && predicate(e)) {
      commentQueue.pending.splice(i, 1);
      delete commentQueue.byKey[e.key];
      e.resolve(null);
    }
  }
  var r = commentQueue.running;
  if (r && r.cancellable && predicate(r)) {
    r.aborted = true;
    r.canceled = true;
    try { r.controller.abort(); } catch (e) {}
  }
}
function commentQueueReset() {
  commentQueue.scope += 1;
  var r = commentQueue.running;
  if (r) { r.aborted = true; try { r.controller.abort(); } catch (e) {} }
  commentQueue.running = null;
  commentQueue.pending.forEach(function (e) { delete commentQueue.byKey[e.key]; e.resolve(null); });
  commentQueue.pending = [];
  commentQueue.byKey = {};
  commentQueue.pausedUntil = 0;
  commentQueue.riskLevel = 0;
  commentQueue.lastBackoffAt = 0;
  commentRootLastReqAt = 0;
  commentPreloadGen += 1;
  state.commentPreloading = false;
  state.commentTreeGesture = false;
  cancelCommentAnchorSettle();
  clearTimeout(commentRootGapTimer);
  commentRootGapTimer = 0;
  replyCache = {};
  rootPageCache = {};
}
function enqueueReplyFetch(oid, rootRpid, page, priority) {
  var ps = REPLY_PS;
  var key = 'reply:' + replyCacheKey(oid, rootRpid, page, ps);
  if (replyCache[key]) return Promise.resolve(replyCache[key]);
  return commentQueuePush({
    key: key,
    priority: priority == null ? 0 : priority,
    scope: commentQueue.scope,
    run: async function (signal) {
      var data = await apiGet('https://api.bilibili.com/x/v2/reply/reply', {
        oid: oid, type: 1, root: rootRpid, ps: ps, pn: page
      }, { signal: signal, timeoutMs: 15000 });
      var replies = (data && data.replies) || [];
      var count = (data && data.page && data.page.count) || replies.length;
      var rec = { replies: replies, count: count };
      replyCache[key] = rec;
      return rec;
    }
  });
}
function enqueueRootPage(aid, page, treeMode, priority, offset) {
  var ps = ROOT_PS;
  var off = offset == null ? '' : String(offset);
  var key = 'root:' + rootPageKey(aid, treeMode, page);
  if (rootPageCache[key]) return Promise.resolve(rootPageCache[key]);
  return commentQueuePush({
    key: key,
    priority: priority == null ? 0 : priority,
    scope: commentQueue.scope,
    run: async function (signal) {
      /* 主评论统一按时间序（mode=2）拉取 + 游标分页：/wbi/main 忽略 pn，
         翻页必须带 pagination_str={"offset": next_offset}；热门/关联顺序由本地热度公式重排 */
      commentRootLastReqAt = Date.now();
      var data = await apiGet('https://api.bilibili.com/x/v2/reply/wbi/main', {
        oid: aid, type: 1, mode: 2, plat: 1, ps: ps,
        pagination_str: JSON.stringify({ offset: off })
      }, { wbi: true, signal: signal, timeoutMs: 15000 });
      var rec = { replies: (data && data.replies) || [], cursor: (data && data.cursor) || {} };
      rootPageCache[key] = rec;
      return rec;
    }
  });
}
function clearReplyCacheForRoot(oid, rootRpid) {
  var prefix = 'reply:' + String(oid) + ':' + String(rootRpid) + ':';
  Object.keys(replyCache).forEach(function (k) { if (k.indexOf(prefix) === 0) delete replyCache[k]; });
  delete state.subCache[rootRpid];
}
var replyPreviewInflight = {};
var replyPrefetchQueue = [];
var replyPrefetchActive = 0;
var REPLY_PREFETCH_CONCURRENCY = 4;
function fetchReplyPreviewDirect(oid, rootRpid) {
  var key = 'reply:' + replyCacheKey(oid, rootRpid, 1, REPLY_PS);
  if (replyCache[key]) return Promise.resolve(replyCache[key]);
  if (replyPreviewInflight[key]) return replyPreviewInflight[key];
  var p = apiGet('https://api.bilibili.com/x/v2/reply/reply', {
    oid: oid, type: 1, root: rootRpid, ps: REPLY_PS, pn: 1
  }, { timeoutMs: 15000 }).then(function (data) {
    var replies = (data && data.replies) || [];
    var count = (data && data.page && data.page.count) || replies.length;
    var rec = { replies: replies, count: count };
    replyCache[key] = rec;
    delete replyPreviewInflight[key];
    return rec;
  }, function (err) {
    delete replyPreviewInflight[key];
    throw err;
  });
  replyPreviewInflight[key] = p;
  return p;
}
function pumpReplyPrefetch() {
  while (replyPrefetchActive < REPLY_PREFETCH_CONCURRENCY && replyPrefetchQueue.length) {
    var box = replyPrefetchQueue.shift();
    if (!box) continue;
    box._prefetchQueued = false;
    if (!box.isConnected || box.dataset.loaded || box.dataset.loading) continue;
    replyPrefetchActive++;
    (function (b) {
      var done = function () { replyPrefetchActive = Math.max(0, replyPrefetchActive - 1); pumpReplyPrefetch(); };
      loadRootReplies(b, 1).then(done, done);
    })(box);
  }
}
function queueReplyPreviewLoad(box) {
  if (!box || box.dataset.loaded || box.dataset.loading || box._prefetchQueued) return;
  box._prefetchQueued = true;
  replyPrefetchQueue.push(box);
  pumpReplyPrefetch();
}
async function loadRootReplies(box, priority) {
  if (!box || box.dataset.loaded || box.dataset.loading) return;
  var oid = currentAid();
  var rootRpid = box.getAttribute('data-root');
  var token = state.loadToken;
  if (!oid || !rootRpid) return;
  box.dataset.loading = '1';
  try {
    var res = (priority === 1)
      ? await fetchReplyPreviewDirect(oid, rootRpid)
      : await enqueueReplyFetch(oid, rootRpid, 1, priority == null ? 0 : priority);
    if (token !== state.loadToken || (!state.overlayOpen && !state.flowCommentCtx) || !document.body.contains(box)) return;
    if (!res) return;
    state.subCache[rootRpid] = { oid: oid, replies: res.replies.slice(), page: 1, total: res.count };
    renderPreviewBox(box, rootRpid);
    box.dataset.loaded = '1';
  } catch (e) {
    if (token === state.loadToken && (state.overlayOpen || state.flowCommentCtx) && document.body.contains(box)) {
      box.innerHTML = '<div class="reply-loading">回复加载失败</div>';
    }
  } finally {
    delete box.dataset.loading;
  }
}
function renderPreviewBox(box, rootRpid) {
  var cache = state.subCache[rootRpid];
  var oldBoxH = 0;
  try { oldBoxH = box.isConnected ? (box.offsetHeight || 0) : 0; } catch (e) {}
  if (!cache || !cache.replies.length) {
    if (box.parentNode) {
      var removedAbove = false;
      try {
        if (oldBoxH > 0 && overlayScroll) {
          removedAbove = box.getBoundingClientRect().bottom < overlayScroll.getBoundingClientRect().top + 4;
        }
      } catch (e) {}
      box.parentNode.removeChild(box);
      if (removedAbove && overlayScroll) {
        overlayScroll.scrollTop = Math.max(0, overlayScroll.scrollTop - oldBoxH);
        if (commentAnchorSettle && commentAnchorSettle.scroller === overlayScroll) commentAnchorSettle.lastSet = overlayScroll.scrollTop;
      }
    }
    return;
  }
  box.innerHTML = '';
  var totalReplies = Number(cache.total) || cache.replies.length;
  var maxLike = 0;
  cache.replies.forEach(function (r) { if ((Number(r.like) || 0) > maxLike) maxLike = Number(r.like) || 0; });
  if (totalReplies <= 3) {
    // 有且仅有 3 条（或更少）回复：直接全部展示，无需进入评论详情
    box.appendChild(buildPreviewThread(cache.replies.slice(0, totalReplies), rootRpid));
  } else {
    if (maxLike > 15) {
      var top = cache.replies.slice().sort(function (a, b) { return (b.like || 0) - (a.like || 0); }).slice(0, 3);
      box.appendChild(buildPreviewThread(top, rootRpid));
    }
    var btn = document.createElement('button');
    btn.className = 'show-replies-btn';
    btn.textContent = '共 ' + formatCount(totalReplies) + ' 条回复 · 查看全部 ›';
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      openCommentDetail(rootRpid);
    });
    box.appendChild(btn);
  }
  var els = [];
  collectCommentEls(box, els);
  els.forEach(activateCommentEl);
  /* 回复预览异步撑高时，若该块在视口上方则补偿滚动，避免下方内容/锚点被顶走 */
  try {
    if (overlayScroll && box.isConnected) {
      var newBoxH = box.offsetHeight || 0;
      if (oldBoxH > 0 && newBoxH !== oldBoxH && box.getBoundingClientRect().bottom < overlayScroll.getBoundingClientRect().top + 4) {
        overlayScroll.scrollTop += (newBoxH - oldBoxH);
        if (commentAnchorSettle && commentAnchorSettle.scroller === overlayScroll) commentAnchorSettle.lastSet = overlayScroll.scrollTop;
      }
    }
  } catch (e) {}
}

/* ---------- 评论详情页（独立页面：完整回复 + 贯穿树状线） ---------- */
var commentDetail = document.getElementById('commentDetail');
var commentDetailBackdrop = document.getElementById('commentDetailBackdrop');
var detailScroll = document.getElementById('detailScroll');
var detailRoot = document.getElementById('detailRoot');
var detailReplies = document.getElementById('detailReplies');
var detailCount = document.getElementById('detailCount');
var detailBack = document.getElementById('detailBack');
var detailRootRpid = null;
var commentDetailPinned = false;
var commentDetailPrevScroll = 0;

/* 普通视频页打开评论详情：播放中把播放器与弹幕栏置顶常驻；暂停时最小化为返回视频小栏 */
function syncCommentDetailPinnedState() {
  if (!commentDetailPinned) return;
  var vo = document.getElementById('videoOverlay');
  if (!vo || !vo.classList.contains('detail-pinned')) return;
  var paused = !!(typeof videoEl !== 'undefined' && videoEl && videoEl.paused);
  if (vo) vo.classList.toggle('detail-paused', paused);
  commentDetail.classList.toggle('detail-paused', paused);
  var topPx = 44;
  if (!paused) {
    try {
      var pr = vpPlayerWrap.getBoundingClientRect();
      var dm = document.querySelector('#videoOverlay .dm-bar');
      var dr = dm ? dm.getBoundingClientRect() : null;
      if (dr && dr.bottom > pr.bottom) topPx = dr.bottom;
      else if (dr && dr.height > 0) topPx = pr.bottom;
      else topPx = pr.bottom;
    } catch (e) { topPx = 0; }
  }
  commentDetail.style.setProperty('--pinned-video-top', Math.max(0, Math.round(topPx)) + 'px');
}
function pinVideoForCommentDetail() {
  if (commentDetailPinned) {
    var voNow = document.getElementById('videoOverlay');
    if (voNow && voNow.classList.contains('detail-pinned')) return;
    commentDetailPinned = false;
  }
  if (!state.overlayOpen || state.flowCommentCtx) return;
  var vo = document.getElementById('videoOverlay');
  if (!vo || vo.hidden) return;
  if (typeof player !== 'undefined' && player && player.fullscreen) return;
  if (typeof overlayScroll === 'undefined' || !overlayScroll) return;
  if (typeof vpPlayerWrap === 'undefined' || !vpPlayerWrap) return;
  commentDetailPrevScroll = overlayScroll.scrollTop || 0;
  overlayScroll.scrollTop = 0;
  vo.classList.remove('detail-closing');
  vo.classList.add('detail-pinned');
  commentDetail.classList.add('with-pinned-video');
  commentDetailPinned = true;
  syncCommentDetailPinnedState();
}
function unpinVideoFromCommentDetail() {
  if (!commentDetailPinned) return;
  commentDetailPinned = false;
  var vo = document.getElementById('videoOverlay');
  if (vo) vo.classList.remove('detail-pinned', 'detail-paused', 'detail-closing');
  commentDetail.classList.remove('with-pinned-video', 'detail-paused');
  try { commentDetail.style.removeProperty('--pinned-video-top'); } catch (e) {}
  if (commentDetailPrevScroll != null) {
    try { if (typeof overlayScroll !== 'undefined' && overlayScroll) overlayScroll.scrollTop = commentDetailPrevScroll || 0; } catch (e) {}
    commentDetailPrevScroll = null;
  }
}
if (typeof videoEl !== 'undefined' && videoEl) {
  videoEl.addEventListener('play', function () { if (commentDetailPinned) syncCommentDetailPinnedState(); });
  videoEl.addEventListener('pause', function () { if (commentDetailPinned) syncCommentDetailPinnedState(); });
}

function closeCommentDetail(immediate) {
  if (!state.detailOpen) return false;
  state.detailOpen = false;
  if (typeof syncNativeStatusBar === 'function') {
    var darkCtx = (typeof flowState !== 'undefined' && flowState && flowState.open)
      || (typeof player !== 'undefined' && player && player.fullscreen);
    syncNativeStatusBar(!!darkCtx);
  }
  if (detailBadgeObserver) detailBadgeObserver.disconnect();
  if (commentDetailBackdrop) commentDetailBackdrop.hidden = true;
  if (immediate) {
    commentDetail.classList.remove('show');
    commentDetail.hidden = true;
    unpinVideoFromCommentDetail();
    if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
    return true;
  }
  commentDetail.classList.remove('show');
  // 返回时立即恢复视频页作为滑出底层，避免透明置顶态露出首页推荐；详情保持在视频页上层滑出
  var vo = document.getElementById('videoOverlay');
  if (vo) {
    vo.classList.remove('detail-pinned', 'detail-paused');
    vo.classList.add('detail-closing');
  }
  if (commentDetailPrevScroll != null) {
    try { if (typeof overlayScroll !== 'undefined' && overlayScroll) overlayScroll.scrollTop = commentDetailPrevScroll || 0; } catch (e) {}
    commentDetailPrevScroll = null;
  }
  setTimeout(function () {
    if (!state.detailOpen) {
      commentDetail.hidden = true;
      unpinVideoFromCommentDetail();
      if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
    }
  }, 300);
  return true;
}
function openCommentDetail(rootRpid) {
  var root = state.rootMap[String(rootRpid)];
  if (!root) return;
  detailRootRpid = String(rootRpid);
  state.detailRootRpid = detailRootRpid;
  state.detailOpen = true;
  state.detailPageLoading = false;
  // 评论详情页头会延伸进状态栏（主题浅色/白色背景），状态栏图标按主题明暗显示
  if (typeof syncNativeStatusBar === 'function') syncNativeStatusBar(false);
  // 先铺实底垫层，再滑入详情：避免置顶透明视频层下透出首页推荐
  if (commentDetailBackdrop) commentDetailBackdrop.hidden = false;
  commentDetail.hidden = false;
  void commentDetail.offsetWidth;
  commentDetail.classList.add('show');
  if (typeof updateCommentComposerBar === 'function') updateCommentComposerBar();
  pinVideoForCommentDetail();
  detailScroll.scrollTop = 0;
  detailRoot.innerHTML = '';
  detailRoot.appendChild(renderCommentItem(root));
  detailCount.textContent = '';
  detailReplies.innerHTML = '';
  detailCollapsed = {};
  scheduleComposition(String(root.mid || (root.member && root.member.mid) || ''));
  renderDetailReplies();
  ensureDetailRepliesLoaded(detailRootRpid);
}
function renderDetailReplies() {
  var rootRpid = state.detailRootRpid;
  var cache = state.subCache[rootRpid];
  detailReplies.innerHTML = '';
  if (!cache) {
    detailReplies.innerHTML = '<div class="reply-loading" style="padding:14px 4px"><span class="spinner"></span> 回复加载中…</div>';
    return;
  }
  detailCount.textContent = '共 ' + formatCount(cache.total || cache.replies.length) + ' 条回复';
  if (!cache.replies.length) {
    detailReplies.innerHTML = '<div class="empty-tip">暂无回复</div><div class="detail-end-tip">已经到底啦~</div>';
    return;
  }
  var treeMode = settings.commentOrder === 'tree';
  detailReplies.appendChild(treeMode ? buildReplyTree(cache.replies, rootRpid) : buildReplyFlatThread(cache.replies, rootRpid));
  var els = [];
  collectCommentEls(detailReplies, els);
  els.forEach(activateDetailEl);
  if (state.detailPageLoading) {
    var loading = document.createElement('div');
    loading.className = 'reply-loading';
    loading.innerHTML = '<span class="spinner"></span> 加载更多回复…';
    detailReplies.appendChild(loading);
  } else if (cache.replies.length >= (cache.total || 0)) {
    var endTip = document.createElement('div');
    endTip.className = 'detail-end-tip';
    endTip.textContent = '已经到底啦~';
    detailReplies.appendChild(endTip);
  }
  requestAnimationFrame(function () {
    if (state.detailOpen) autoLoadMoreDetailReplies();
  });
}
async function ensureDetailRepliesLoaded(rootRpid) {
  var oid = currentAid();
  if (!oid) return;
  var token = state.loadToken;
  var cached = replyCache['reply:' + replyCacheKey(oid, rootRpid, 1, REPLY_PS)];
  if (cached) {
    state.subCache[rootRpid] = { oid: oid, replies: cached.replies.slice(), page: 1, total: cached.count };
    renderDetailReplies();
    return;
  }
  if (state.subCache[rootRpid] && state.subCache[rootRpid].oid === oid) {
    renderDetailReplies();
    return;
  }
  try {
    var res = await enqueueReplyFetch(oid, rootRpid, 1, 0);
    if (token !== state.loadToken || detailRootRpid !== rootRpid) return;
    state.subCache[rootRpid] = res ? { oid: oid, replies: res.replies.slice(), page: 1, total: res.count } : { oid: oid, replies: [], page: 1, total: 0 };
    renderDetailReplies();
  } catch (e) {
    if (token === state.loadToken && detailRootRpid === rootRpid) {
      detailReplies.innerHTML = '<div class="reply-loading" style="padding:14px 4px">回复加载失败</div>';
    }
  }
}
function autoLoadMoreDetailReplies() {
  if (!state.detailOpen || state.detailPageLoading) return;
  if (isFastCommentScroll('detail')) return;
  var rootRpid = state.detailRootRpid;
  var cache = state.subCache[rootRpid];
  if (!rootRpid || !cache || !cache.replies) return;
  if (cache.replies.length >= (cache.total || 0)) return;
  var dist = detailScroll.scrollHeight - detailScroll.scrollTop - detailScroll.clientHeight;
  if (dist > detailScroll.clientHeight * 2) return;
  loadMoreDetailReplies();
}
async function loadMoreDetailReplies() {
  var rootRpid = state.detailRootRpid;
  var cache = state.subCache[rootRpid];
  var oid = currentAid();
  if (!rootRpid || !cache || !oid || state.detailPageLoading) return;
  var nextPage = cache.page + 1;
  var token = state.loadToken;
  state.detailPageLoading = true;
  try {
    var res = await enqueueReplyFetch(oid, rootRpid, nextPage, 0);
    if (token !== state.loadToken || detailRootRpid !== rootRpid || !res) {
      if (token === state.loadToken && detailRootRpid === rootRpid) state.detailPageLoading = false;
      return;
    }
    var existing = {};
    cache.replies.forEach(function (r) { existing[String(r.rpid)] = true; });
    res.replies.forEach(function (r) { if (!existing[String(r.rpid)]) cache.replies.push(r); });
    cache.page = nextPage;
    cache.total = res.count;
    state.detailPageLoading = false;
    renderDetailReplies();
  } catch (e) {
    state.detailPageLoading = false;
    renderDetailReplies();
    showToast('回复加载失败');
  }
}
var detailScrollRaf = 0;
detailScroll.addEventListener('scroll', function () {
  trackCommentScroll('detail', detailScroll);
  if (isFastCommentScroll('detail')) return;
  if (detailScrollRaf) return;
  detailScrollRaf = requestAnimationFrame(function () {
    detailScrollRaf = 0;
    autoLoadMoreDetailReplies();
  });
}, { passive: true });
detailBack.addEventListener('click', function () { closeCommentDetail(); });
/* ---------- 本地热门排序（时间序拉取 → 本地热度公式重排） ---------- */
function commentReplyStats(r) {
  var R = Math.max(0, Number(r && (r.rcount != null ? r.rcount : r.count)) || 0);
  var t0 = Number(r && r.ctime) || 0;
  var t1 = t0;
  var nowSec = Date.now() / 1000;
  var recentCut = nowSec - 7 * 86400;
  var seenLocal = {};
  var r7 = 0;
  function scan(list) {
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x) continue;
      var ct = Number(x.ctime) || 0;
      var id = String(x.rpid || '');
      if (ct > t1) t1 = ct;
      if (ct >= recentCut && id && !seenLocal[id]) { seenLocal[id] = 1; r7++; }
    }
  }
  scan(r && r.replies);
  var cache = state.subCache && r ? state.subCache[String(r.rpid)] : null;
  if (cache && cache.replies) scan(cache.replies);
  return { total: R, t0: t0, t1: t1, r7: r7 };
}
function commentHotScore(r) {
  var st = commentReplyStats(r);
  var nowSec = Date.now() / 1000;
  var L = Math.max(0, Number(r && r.like) || 0);
  var R = st.total;
  var age0 = Math.max(0, (nowSec - st.t0) / 86400);
  /* 点赞作为主排序分：1 + ln(1+L)，1 赞明显高于 0 赞，高赞不会被低赞靠时间/回复翻过去 */
  var likeBase = 1 + Math.log(1 + L);
  /* 时间/回复只做小幅加性修正，不翻转点赞档位；与点赞轻度联动（有点赞时加成略高） */
  var engage = 0.55 + 0.45 * Math.min(1, L / 10);
  var replyBonus = 0.12 * Math.log(1 + R) * (0.35 + 0.65 * (L / (L + 5)));
  var freshBonus = 0.18 * Math.exp(-age0 / 10) * engage;
  var activeBonus = 0;
  if (R > 0) {
    var age1 = Math.max(0, (nowSec - st.t1) / 86400);
    activeBonus = (0.10 * Math.exp(-age1 / 3) + 0.12 * (1 - Math.exp(-st.r7 / 5))) * engage;
  }
  r._hotScore = likeBase + replyBonus + freshBonus + activeBonus;
  r._hotT1 = st.t1;
  r._hotLike = L;
  return r._hotScore;
}
function compareHotComments(a, b) {
  var sa = a._hotScore != null ? a._hotScore : commentHotScore(a);
  var sb = b._hotScore != null ? b._hotScore : commentHotScore(b);
  if (sb !== sa) return sb - sa;
  var ta = a._hotT1 || 0, tb = b._hotT1 || 0;
  if (tb !== ta) return tb - ta;
  return (Number(b.like) || 0) - (Number(a.like) || 0);
}
function sortCommentsForDisplay(list, treeMode) {
  if (!list || list.length < 2) return list;
  if (treeMode) {
    list.forEach(commentHotScore);
    list.sort(compareHotComments);
  } else {
    list.sort(function (a, b) {
      var d = (Number(b.ctime) || 0) - (Number(a.ctime) || 0);
      if (d) return d;
      return (Number(b.rpid) || 0) - (Number(a.rpid) || 0);
    });
  }
  if (typeof activityPinnedFirstSort === 'function') activityPinnedFirstSort(list);
  return list;
}
/* 抓取当前视口顶部附近的根评论作为重排锚点，避免重排/重绘后阅读位置跳动 */
function captureCommentAnchor() {
  if (!overlayScroll || !commentList) return null;
  var wraps = commentList.querySelectorAll('.comment-root-wrap');
  if (!wraps.length) return null;
  var rootRect = overlayScroll.getBoundingClientRect();
  /* 只有用户已经真正滚到评论区（评论区顶部进入视口上半区）才维持锚点；
     仅在屏幕底部看到几行评论（刚打开视频/停在视频信息区）时不锚定，避免重排/补拉把整页浏览位置拉到评论区深处 */
  var listRect = commentList.getBoundingClientRect();
  if (listRect.top > rootRect.top + rootRect.height * 0.35) return null;
  for (var i = 0; i < wraps.length; i++) {
    var r = wraps[i].getBoundingClientRect();
    if (r.bottom < rootRect.top + 40) continue;
    if (r.top > rootRect.bottom) return null;
    return {
      rpid: wraps[i].getAttribute('data-root-rpid'),
      offset: r.top - rootRect.top,
      scroller: overlayScroll
    };
  }
  return null;
}
/* 关联/热门模式：按当前 state.commentReplies 顺序整体重绘根评论（保留滚动锚点与窗口清理） */
function rebuildRootCommentList(treeMode, anchor) {
  if (!commentList) return;
  ensureCommentTopSpacer();
  var sp = document.getElementById('commentTopSpacer');
  Array.prototype.slice.call(commentList.querySelectorAll('.comment-root-wrap')).forEach(function (n) {
    if (n.parentNode) n.parentNode.removeChild(n);
  });
  var oldLoading = document.getElementById('commentAutoLoading');
  if (oldLoading) oldLoading.remove();
  state.commentPrunedBefore = 0;
  state.commentPrunedHeight = 0;
  state.commentWrapHeights = {};
  if (sp) sp.style.height = '0px';
  var list = state.commentReplies || [];
  if (!list.length) return;
  var aid = currentAid();
  var frag = document.createDocumentFragment();
  var observeList = [];
  var boxes = [];
  list.forEach(function (r, idx) {
    var res = createRootCommentWrap(r, idx, observeList, boxes);
    var rpid = String(r.rpid);
    if (res.box && state.subCache[rpid] && state.subCache[rpid].oid === aid) {
      res.box.dataset.loaded = '1';
      renderPreviewBox(res.box, rpid);
    }
    frag.appendChild(res.wrap);
  });
  commentList.insertBefore(frag, sp ? sp.nextSibling : commentList.firstChild);
  observeList.forEach(activateCommentEl);
  boxes.forEach(queueReplyPreviewLoad);
  if (state.commentPageLoading) updateCommentLoadingIndicator();
  if (anchor && anchor.rpid && anchor.scroller) {
    var el = commentList.querySelector('.comment-root-wrap[data-root-rpid="' + anchor.rpid + '"]');
    if (el) {
      var newOffset = el.getBoundingClientRect().top - anchor.scroller.getBoundingClientRect().top;
      anchor.scroller.scrollTop += (newOffset - anchor.offset);
      scheduleCommentAnchorSettle(anchor.scroller, anchor.rpid, anchor.offset);
    }
  }
  updateCommentWindow();
  updateCommentTreeMoreBtn();
}
/* 重排后短时间内可能有回复预览/表情图片异步撑高，若用户未手动滚动则持续把锚点校正回原视口偏移 */
var commentAnchorSettle = null;
var commentAnchorSettleTimer = 0;
function cancelCommentAnchorSettle() {
  clearTimeout(commentAnchorSettleTimer);
  commentAnchorSettleTimer = 0;
  commentAnchorSettle = null;
}
function scheduleCommentAnchorSettle(scroller, rpid, targetOffset) {
  cancelCommentAnchorSettle();
  commentAnchorSettle = { scroller: scroller, rpid: rpid, target: targetOffset, lastSet: scroller.scrollTop, until: Date.now() + 4500 };
  var tick = function () {
    var st = commentAnchorSettle;
    if (!st) return;
    if (Date.now() > st.until) { commentAnchorSettle = null; return; }
    /* 用户已手动滚动则停止校正 */
    if (Math.abs(st.scroller.scrollTop - st.lastSet) > 4) { commentAnchorSettle = null; return; }
    var el = commentList.querySelector('.comment-root-wrap[data-root-rpid="' + st.rpid + '"]');
    if (!el) { commentAnchorSettle = null; return; }
    var off = el.getBoundingClientRect().top - st.scroller.getBoundingClientRect().top;
    var delta = off - st.target;
    if (Math.abs(delta) > 1) {
      st.scroller.scrollTop += delta;
      st.lastSet = st.scroller.scrollTop;
    }
    commentAnchorSettleTimer = setTimeout(tick, 220);
  };
  commentAnchorSettleTimer = setTimeout(tick, 220);
}
function showCommentLoadCapTip() {
  if (document.getElementById('commentLoadCapTip')) return;
  var tip = document.createElement('div');
  tip.id = 'commentLoadCapTip';
  tip.className = 'empty-tip';
  tip.textContent = '已加载较多评论，先看到这里～';
  commentList.appendChild(tip);
}
/* 关联/热门模式：重排会让新加载的评论插入上方，底部提供「加载更多评论」明确入口并防止自动级联请求 */
function updateCommentTreeMoreBtn() {
  if (!commentList) return;
  var btn = document.getElementById('commentTreeMoreBtn');
  var treeMode = settings.commentOrder === 'tree';
  var rp = state.commentReplies || [];
  var cur = state.commentCursor || {};
  var nextPage = (state.commentPage || 1) + 1;
  var show = treeMode && rp.length > 0 && !cur.is_end && nextPage <= ROOT_MAX_AUTO_PAGES && !state.flowCommentCtx;
  if (!show) {
    if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
    return;
  }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'commentTreeMoreBtn';
    btn.className = 'load-more comment-tree-more';
    btn.addEventListener('click', function () {
      if (state.commentPageLoading || state.commentPreloading) return;
      state.commentTreeGesture = true;
      commentScrollTrack.overlay.fastUntil = 0;
      commentScrollTrack.float.fastUntil = 0;
      autoLoadMoreRootComments();
    });
  }
  if (btn.parentNode !== commentList || btn !== commentList.lastElementChild) {
    commentList.appendChild(btn);
  }
  btn.disabled = !!(state.commentPageLoading || state.commentPreloading);
  btn.textContent = state.commentPreloading ? '正在加载更早的评论…' : (state.commentPageLoading ? '加载评论中…' : '加载更多评论');
}
/* 关联/热门模式下首屏补拉若干页时间序评论，作为本地热门排序的初始池（限速串行） */
function startInitialRootPrefetch(aid, token, treeMode, fromPage, fromOffset) {
  if (!treeMode || !aid) return;
  var gen = ++commentPreloadGen;
  state.commentPreloading = true;
  updateCommentTreeMoreBtn();
  var targetPage = Math.min(ROOT_INITIAL_PAGES, ROOT_MAX_AUTO_PAGES);
  var page = fromPage || 2;
  var offset = fromOffset == null ? '' : fromOffset;
  var collected = [];
  var lastCursor = null;
  var lastPage = state.commentPage || 1;
  function finishApply() {
    if (gen !== commentPreloadGen) return;
    state.commentPreloading = false;
    updateCommentTreeMoreBtn();
    if (token !== state.loadToken || settings.commentOrder !== 'tree' || state.flowCommentCtx) return;
    if (lastCursor) {
      state.commentCursor = lastCursor;
      state.commentPage = Math.max(state.commentPage || 1, lastPage);
    }
    if (!collected.length) return;
    var unique = [];
    collected.forEach(function (r) {
      var id = String(r && r.rpid || '');
      if (!id || state.commentSeen[id]) return;
      state.commentSeen[id] = true;
      unique.push(r);
    });
    if (!unique.length) return;
    var anchor = captureCommentAnchor();
    state.commentReplies = (state.commentReplies || []).concat(unique);
    sortCommentsForDisplay(state.commentReplies, true);
    rebuildRootCommentList(true, anchor);
    if (vpFloatComments && !vpFloatComments.hidden) renderFloatComments();
  }
  function next() {
    if (gen !== commentPreloadGen) return;
    if (token !== state.loadToken || settings.commentOrder !== 'tree' || !state.overlayOpen) {
      state.commentPreloading = false;
      updateCommentTreeMoreBtn();
      return;
    }
    if (page > targetPage) { finishApply(); return; }
    /* 内存预存命中的页已在 rootPageCache 中，无需等请求间隔，立即继续合并排序 */
    if (!rootPageCache['root:' + rootPageKey(aid, true, page)]) {
      var wait = ROOT_REQ_GAP_MS - (Date.now() - commentRootLastReqAt);
      if (wait > 0) { setTimeout(next, wait); return; }
    }
    var p = page;
    enqueueRootPage(aid, p, true, 2, offset).then(function (rec) {
      if (gen !== commentPreloadGen) return;
      if (!rec) { finishApply(); return; }
      var rs = rec.replies || [];
      var cur = rec.cursor || {};
      lastCursor = cur;
      lastPage = p;
      for (var i = 0; i < rs.length; i++) collected.push(rs[i]);
      if (cur.is_end) { finishApply(); return; }
      var pr = cur.pagination_reply || {};
      offset = pr.next_offset || '';
      page++;
      if (!offset || page > targetPage) { finishApply(); return; }
      next();
    }, function () {
      finishApply();
    });
  }
  if (rootPageCache['root:' + rootPageKey(aid, true, page)]) next();
  else setTimeout(next, 350);
}
/* 设置里切换「时间顺序优先 / 关联顺序优先」后立即按本地数据重排重绘 */
function applyCommentOrderSetting() {
  if (!state.overlayOpen || !state.commentReplies || !state.commentReplies.length) return;
  if (state.flowCommentCtx) return;
  var treeMode = settings.commentOrder === 'tree';
  var anchor = captureCommentAnchor();
  sortCommentsForDisplay(state.commentReplies, treeMode);
  rebuildRootCommentList(treeMode, anchor);
  if (vpFloatComments && !vpFloatComments.hidden) renderFloatComments();
  if (treeMode && (state.commentPage || 1) < ROOT_INITIAL_PAGES) {
    var cur = state.commentCursor || {};
    var pr = cur.pagination_reply || {};
    var off = pr.next_offset || '';
    if (!cur.is_end && off) {
      commentPreloadGen += 1;
      state.commentPreloading = false;
      startInitialRootPrefetch(currentAid(), state.loadToken, true, (state.commentPage || 1) + 1, off);
    }
  }
}
function applyRootPage(rec, page, aid, token, treeMode) {
  if (token !== state.loadToken) return;
  var replies = (rec && rec.replies) || [];
  var cursor = (rec && rec.cursor) || {};
  state.commentCursor = cursor;
  state.commentPage = Math.max(state.commentPage || 1, page);
  if (page === 1) {
    commentPreloadGen += 1;
    state.commentPreloading = false;
    state.commentTreeGesture = false;
    clearTimeout(commentRootGapTimer);
    commentRootGapTimer = 0;
    state.commentPageLoading = false;
    state.commentPrunedBefore = 0;
    state.commentPrunedHeight = 0;
    state.commentWrapHeights = {};
    state.commentGen = (state.commentGen || 0) + 1;
    state.commentReplies = [];
    state.commentSeen = {};
    state.rootMap = {};
    state.subCache = {};
    var total = cursor.all_count != null ? cursor.all_count : replies.length;
    commentCount.textContent = total > 0 ? ' ' + formatCount(total) : '';
    commentList.innerHTML = '';
    var pinnedExist = typeof activityGetPinnedForAid === 'function' && activityGetPinnedForAid(aid).length > 0;
    if (!replies.length && !pinnedExist) {
      var empty = document.createElement('div');
      empty.className = 'empty-tip';
      empty.textContent = '暂无评论';
      commentList.appendChild(empty);
      return;
    }
  }
  var unique = [];
  replies.forEach(function (r) {
    var id = String(r.rpid);
    if (!id || state.commentSeen[id]) return;
    state.commentSeen[id] = true;
    unique.push(r);
  });
  if (page === 1 && typeof activityMergePinnedIntoList === 'function') {
    activityMergePinnedIntoList(unique, aid);
    unique.forEach(function (r) { if (r && r.rpid != null) state.commentSeen[String(r.rpid)] = true; });
    if (typeof activityPinnedFirstSort === 'function') activityPinnedFirstSort(unique);
  }
  if (!unique.length) {
    /* 后续页没有新评论（接口到底/重复页）：标记结束，避免停在底部反复请求同一页 */
    if (page > 1) state.commentCursor = Object.assign({}, cursor, { is_end: true });
    updateCommentLoadingIndicator();
    return;
  }
  if (treeMode) {
    /* 关联/热门顺序：合并后按本地热度公式整体排序重绘（保持视口锚点） */
    var anchor = captureCommentAnchor();
    state.commentReplies = state.commentReplies.concat(unique);
    sortCommentsForDisplay(state.commentReplies, true);
    rebuildRootCommentList(true, anchor);
  } else {
    var baseIndex = state.commentReplies.length;
    state.commentReplies = state.commentReplies.concat(unique);
    appendRootComments(unique, treeMode, baseIndex);
    updateCommentLoadingIndicator();
    updateCommentWindow();
  }
  if (vpFloatComments && !vpFloatComments.hidden) renderFloatComments();
  updateCommentTreeMoreBtn();
  requestAnimationFrame(function () {
    if (state.overlayOpen && token === state.loadToken) autoLoadMoreRootComments();
  });
}
async function fetchComments(aid, token, page) {
  page = page || 1;
  var treeMode = settings.commentOrder === 'tree';
  /* 命中内存预存的评论文本：直接灌入 rootPageCache，跳过网络等待，马上本地算热度 */
  try { commentMemorySeedRootCache(aid, treeMode); } catch (e) {}
  var reqGen = 0;
  if (page === 1) {
    state.commentGen = (state.commentGen || 0) + 1;
    reqGen = state.commentGen;
  }
  try {
    var rec = await enqueueRootPage(aid, page, treeMode, 0, '');
    if (token !== state.loadToken || !rec) return;
    if (page === 1 && reqGen !== (state.commentGen || 0)) return;
    applyRootPage(rec, page, aid, token, treeMode);
    if (page === 1 && treeMode) {
      var cur0 = (rec && rec.cursor) || {};
      var pr0 = cur0.pagination_reply || {};
      var off0 = pr0.next_offset || '';
      if (!cur0.is_end && off0) startInitialRootPrefetch(aid, token, true, 2, off0);
    }
  } catch (e) {
    if (token !== state.loadToken) return;
    if (page === 1 && reqGen !== (state.commentGen || 0)) return;
    if (page === 1) {
      commentList.innerHTML = '<div class="empty-tip">评论加载失败：' + esc(e.message || '网络错误') + '</div>';
    } else {
      state.commentPageLoading = false;
      updateCommentLoadingIndicator();
      showToast('评论加载失败：' + (e.message || '网络错误'));
    }
  }
}
/* 自动加载评论（无需按钮）+ 上方 DOM 清理 / 上滑恢复 */
function updateCommentLoadingIndicator() {
  var old = document.getElementById('commentAutoLoading');
  if (old) old.remove();
  if (state.commentPageLoading) {
    var div = document.createElement('div');
    div.id = 'commentAutoLoading';
    div.className = 'p-loading';
    div.style.padding = '10px 0';
    div.innerHTML = '<span class="spinner"></span><span>加载更多评论…</span>';
    commentList.appendChild(div);
  }
  updateCommentTreeMoreBtn();
}
function restoreRootCommentAt(idx) {
  var r = state.commentReplies[idx];
  if (!r) return null;
  var res = createRootCommentWrap(r, idx, null, null);
  if (res.box) {
    var rpid = String(r.rpid);
    var oid = currentAid();
    var cache = state.subCache[rpid];
    if (cache && cache.oid === oid) {
      res.box.dataset.loaded = '1';
      renderPreviewBox(res.box, rpid);
    } else {
      queueReplyPreviewLoad(res.box);
    }
  }
  activateCommentEl(res.item);
  return res;
}
function updateCommentWindow() {
  if (!state.overlayOpen || state.detailOpen || panelComments.hidden) return;
  if (!state.commentReplies || !state.commentReplies.length) return;
  var sp = ensureCommentTopSpacer();
  var rootRect = overlayScroll.getBoundingClientRect();
  var wrapH = (state.commentWrapHeights = state.commentWrapHeights || {});
  var removed = 0;
  while (removed < 10) {
    var first = commentList.querySelector('.comment-root-wrap');
    if (!first) break;
    var idx = Number(first.getAttribute('data-cidx'));
    if (isNaN(idx) || idx !== (state.commentPrunedBefore || 0)) break;
    var rect = first.getBoundingClientRect();
    if (rect.bottom > rootRect.top - 800) break;
    var h = first.offsetHeight || Math.round(rect.height);
    wrapH[idx] = h;
    state.commentPrunedBefore = idx + 1;
    state.commentPrunedHeight = (state.commentPrunedHeight || 0) + h;
    sp.style.height = state.commentPrunedHeight + 'px';
    if (first.parentNode) first.parentNode.removeChild(first);
    removed++;
  }
  var restored = 0;
  while (restored < 6 && (state.commentPrunedBefore || 0) > 0) {
    var sr = sp.getBoundingClientRect();
    if (sr.bottom <= rootRect.top - 400) break;
    var prevIdx = state.commentPrunedBefore - 1;
    var res = restoreRootCommentAt(prevIdx);
    if (!res) break;
    commentList.insertBefore(res.wrap, sp.nextSibling);
    var oldH = wrapH[prevIdx];
    if (oldH == null) oldH = res.wrap.offsetHeight || 0;
    state.commentPrunedHeight = Math.max(0, (state.commentPrunedHeight || 0) - oldH);
    state.commentPrunedBefore = prevIdx;
    sp.style.height = state.commentPrunedHeight + 'px';
    restored++;
  }
  if ((state.commentPrunedBefore || 0) > 0 && !state.commentWindowRaf) {
    var sr2 = sp.getBoundingClientRect();
    if (sr2.bottom > rootRect.top - 400) {
      state.commentWindowRaf = requestAnimationFrame(function () {
        state.commentWindowRaf = 0;
        updateCommentWindow();
      });
    }
  }
}
function autoLoadMoreRootComments() {
  if (!state.overlayOpen) return;
  var useFloat = !!(vpFloatComments && !vpFloatComments.hidden && vpFloatList);
  if (!useFloat && (state.detailOpen || panelComments.hidden)) return;
  if (state.commentPageLoading || state.commentPreloading) return;
  var treeMode = settings.commentOrder === 'tree';
  /* 热门/关联模式重排后底部位置不变，必须由用户手势或底部按钮触发，避免自动级联批量请求 */
  if (treeMode && !state.commentTreeGesture) return;
  if (isFastCommentScroll(useFloat ? 'float' : 'overlay')) return;
  var aid = currentAid();
  if (!aid) return;
  var cursor = state.commentCursor;
  if (!cursor || cursor.is_end || !state.commentReplies || !state.commentReplies.length) return;
  var scroller = useFloat ? vpFloatList : overlayScroll;
  var dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  if (dist > scroller.clientHeight * 2) return;
  var nextPage = (state.commentPage || 1) + 1;
  if (nextPage > ROOT_MAX_AUTO_PAGES) {
    if (treeMode) state.commentTreeGesture = false;
    showCommentLoadCapTip();
    updateCommentTreeMoreBtn();
    return;
  }
  var token = state.loadToken;
  var gen = state.commentGen || 0;
  var pr = cursor.pagination_reply || {};
  var offset = pr.next_offset || '';
  var cachedKey = 'root:' + rootPageKey(aid, treeMode, nextPage);
  if (rootPageCache[cachedKey]) {
    if (treeMode) state.commentTreeGesture = false;
    applyRootPage(rootPageCache[cachedKey], nextPage, aid, token, treeMode);
    updateCommentWindow();
    return;
  }
  /* 请求间隔限速：未到间隔则等一会儿再触发（仍会重新检查是否还在底部） */
  var wait = ROOT_REQ_GAP_MS - (Date.now() - commentRootLastReqAt);
  if (wait > 0) {
    clearTimeout(commentRootGapTimer);
    commentRootGapTimer = setTimeout(function () {
      commentRootGapTimer = 0;
      if (token === state.loadToken) autoLoadMoreRootComments();
    }, wait);
    return;
  }
  if (treeMode) state.commentTreeGesture = false;
  state.commentPageLoading = true;
  updateCommentLoadingIndicator();
  var finish = function (rec) {
    if (token !== state.loadToken || gen !== (state.commentGen || 0)) return;
    state.commentPageLoading = false;
    updateCommentLoadingIndicator();
    if (!rec) return;
    applyRootPage(rec, nextPage, aid, token, treeMode);
    updateCommentWindow();
  };
  enqueueRootPage(aid, nextPage, treeMode, 2, offset).then(function (rec) {
    finish(rec);
  }, function () {
    finish(null);
  });
}
function onCommentScrollSettle(kind) {
  if (kind === 'overlay') {
    if (!state.overlayOpen || state.detailOpen || panelComments.hidden) return;
    updateCommentWindow();
    autoLoadMoreRootComments();
    processVisibleCommentWork();
  } else if (kind === 'detail') {
    if (!state.detailOpen) return;
    autoLoadMoreDetailReplies();
    processVisibleCommentWork();
  } else if (kind === 'float') {
    if (!vpFloatComments || vpFloatComments.hidden) return;
    autoLoadMoreRootComments();
    processVisibleCommentWork();
  }
}
var commentScrollRaf = 0;
overlayScroll.addEventListener('scroll', function () {
  trackCommentScroll('overlay', overlayScroll);
  if (!state.overlayOpen || state.detailOpen) return;
  if (commentScrollRaf) return;
  commentScrollRaf = requestAnimationFrame(function () {
    commentScrollRaf = 0;
    updateCommentWindow();
    autoLoadMoreRootComments();
  });
}, { passive: true });
/* 记录用户手势：热门/关联模式每次手势最多自动加载一页，避免滚动锚定导致的自动级联 */
overlayScroll.addEventListener('touchstart', function () {
  state.commentTreeGesture = true;
}, { passive: true });
if (vpFloatList) {
  vpFloatList.addEventListener('touchstart', function () {
    state.commentTreeGesture = true;
  }, { passive: true });
}

async function fetchRelated(bvid, token) {
  try {
    var list = await apiGet('https://api.bilibili.com/x/web-interface/archive/related', { bvid: bvid });
    if (token !== state.loadToken) return;
    var html = (list || []).filter(function (it) { return it.bvid && it.bvid !== bvid; }).slice(0, 20).map(function (it) {
      return '<div class="rel-item" data-bvid="' + esc(it.bvid) + '">' +
        '<div class="rel-thumb">' +
          '<img loading="lazy" referrerpolicy="no-referrer" src="' + esc(httpsUrl(it.pic || '')) + '" alt="">' +
          '<span class="duration">' + esc(formatDuration(it.duration)) + '</span>' +
        '</div>' +
        '<div class="rel-info">' +
          '<div class="rel-title">' + esc(it.title || '') + '</div>' +
          '<div class="rel-meta"><span>UP · ' + esc((it.owner && it.owner.name) || '') + '</span><span>▶ ' + esc(formatCount(it.stat && it.stat.view)) + '</span></div>' +
        '</div>' +
      '</div>';
    }).join('');
    relatedList.innerHTML = html || '<div class="empty-tip">暂无推荐</div>';
    Array.prototype.forEach.call(relatedList.querySelectorAll('.rel-item'), function (item) {
      item.addEventListener('click', function () {
        var next = item.getAttribute('data-bvid');
        if (!next || next === state.currentBvid) return;
        var relImg = item.querySelector('.rel-thumb img');
        var prevBvid = state.currentBvid;
        state.currentBvid = next;
        overlayScroll.scrollTop = 0;
        resetVideoPage();
        if (prevBvid && typeof releaseVideoPrefetchForBvid === 'function') releaseVideoPrefetchForBvid(prevBvid);
        setVideoCover(relImg ? (relImg.currentSrc || relImg.src) : '');
        loadVideoPage(next);
      });
    });
  } catch (e) {
    if (token !== state.loadToken) return;
    relatedList.innerHTML = '<div class="empty-tip">推荐加载失败</div>';
  }
}

