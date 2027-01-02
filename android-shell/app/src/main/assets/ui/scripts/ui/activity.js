/* ============ 我的评论置顶 / 消息中心 / 个人动态检测 ============ */
var MY_ACTIVITY_KEY = 'bili_my_activity_v1';
var ACTIVITY_MSG_KEY = 'bili_notifications_v1';
var ACTIVITY_CHECK_INTERVAL = 10 * 60 * 1000;
var ACTIVITY_MSG_MAX = 200;

function activityLoadStore() {
  var def = { comments: [], replies: [], knownVideoByUp: {}, knownLive: {}, videoBaselineDone: false, liveBaselineDone: false };
  try {
    var raw = JSON.parse(localStorage.getItem(MY_ACTIVITY_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      def.comments = Array.isArray(raw.comments) ? raw.comments : [];
      def.replies = Array.isArray(raw.replies) ? raw.replies : [];
      def.knownVideoByUp = raw.knownVideoByUp && typeof raw.knownVideoByUp === 'object' ? raw.knownVideoByUp : {};
      def.knownLive = raw.knownLive && typeof raw.knownLive === 'object' ? raw.knownLive : {};
      def.videoBaselineDone = !!raw.videoBaselineDone;
      def.liveBaselineDone = !!raw.liveBaselineDone;
    }
  } catch (e) {}
  return def;
}
var activityStore = activityLoadStore();
function activitySaveStore() {
  try { localStorage.setItem(MY_ACTIVITY_KEY, JSON.stringify(activityStore)); } catch (e) {}
}
function activityLoadMessages() {
  try {
    var raw = JSON.parse(localStorage.getItem(ACTIVITY_MSG_KEY) || 'null');
    if (raw && Array.isArray(raw.items)) return raw;
  } catch (e) {}
  return { items: [] };
}
var activityMessages = activityLoadMessages();
function activitySaveMessages() {
  try { localStorage.setItem(ACTIVITY_MSG_KEY, JSON.stringify(activityMessages)); } catch (e) {}
}
function activityNowSec() { return Math.floor(Date.now() / 1000); }
function activityOwnMid() {
  return String((state.userInfo && state.userInfo.mid) || getCookie('DedeUserID') || '');
}
function activityContextVideo() {
  if (state.flowCommentCtx) {
    var it = typeof flowCurrentItem === 'function' ? flowCurrentItem() : null;
    return {
      bvid: (it && it.bvid) || '',
      aid: String((state.flowCommentCtx && state.flowCommentCtx.aid) || (it && it.aid) || ''),
      title: (it && it.title) || '',
      pic: (it && it.pic) || '',
      owner: (it && it.owner) || ''
    };
  }
  var vd = state.videoData || {};
  return {
    bvid: vd.bvid || state.currentBvid || '',
    aid: String(vd.aid || ''),
    title: vd.title || '',
    pic: httpsUrl(vd.pic || ''),
    owner: (vd.owner && vd.owner.name) || ''
  };
}
function activityRecordOwnComment(info) {
  if (!info || !info.bvid || !info.rpid) return;
  var rpid = String(info.rpid);
  if (activityStore.comments.some(function (x) { return String(x.rpid) === rpid; })) return;
  var u = state.userInfo || {};
  activityStore.comments.unshift({
    rpid: rpid,
    bvid: info.bvid,
    aid: String(info.aid || ''),
    message: info.message || '',
    pictures: info.pictures || [],
    videoTitle: info.videoTitle || '',
    cover: httpsUrl(info.cover || ''),
    ctime: Number(info.ctime) || activityNowSec(),
    like: 0,
    replyCount: 0,
    seenReplies: {},
    uname: info.uname || u.uname || '',
    face: info.face || u.face || '',
    level: info.level != null ? info.level : (u.level || 0)
  });
  if (activityStore.comments.length > 100) activityStore.comments.length = 100;
  activitySaveStore();
  updateActivityBadges();
}
function activityRecordOwnReply(info) {
  if (!info || !info.bvid || !info.rpid) return;
  var rpid = String(info.rpid);
  if (activityStore.replies.some(function (x) { return String(x.rpid) === rpid; })) return;
  activityStore.replies.unshift({
    rpid: rpid,
    root: String(info.root || ''),
    parent: String(info.parent || ''),
    targetName: info.targetName || '',
    bvid: info.bvid,
    aid: String(info.aid || ''),
    message: info.message || '',
    videoTitle: info.videoTitle || '',
    cover: httpsUrl(info.cover || ''),
    ctime: Number(info.ctime) || activityNowSec(),
    like: 0,
    replyCount: 0,
    seenReplies: {}
  });
  if (activityStore.replies.length > 200) activityStore.replies.length = 200;
  activitySaveStore();
  updateActivityBadges();
}
function activitySyntheticComment(rec) {
  var u = state.userInfo || {};
  return {
    rpid: rec.rpid,
    oid: rec.aid,
    type: 1,
    mid: String((u.mid) || activityOwnMid() || ''),
    rpid_str: String(rec.rpid),
    ctime: Number(rec.ctime) || 0,
    like: Number(rec.like) || 0,
    rcount: Number(rec.replyCount) || 0,
    _ownPinned: true,
    member: {
      mid: String(u.mid || activityOwnMid() || ''),
      uname: rec.uname || u.uname || '我',
      avatar: httpsUrl(rec.face || u.face || ''),
      level_info: { current_level: Number(rec.level != null ? rec.level : (u.level || 0)) },
      is_senior_member: (typeof hardcoreStatus === 'function' && hardcoreStatus(u.mid) === true) ? 1 : 0
    },
    content: { message: rec.message || '', pictures: rec.pictures || [] }
  };
}
function activityGetPinnedForAid(aid) {
  if (settings.pinOwnComments === 'off') return [];
  aid = String(aid || '');
  if (!aid) return [];
  return activityStore.comments.filter(function (rec) {
    return String(rec.aid) === aid || (!rec.aid && rec.bvid && state.videoData && rec.bvid === state.videoData.bvid);
  }).sort(function (a, b) { return (Number(b.ctime) || 0) - (Number(a.ctime) || 0); });
}
function activityMergePinnedIntoList(list, aid) {
  if (!list || !aid) return list;
  var pinned = activityGetPinnedForAid(aid);
  if (!pinned.length) return list;
  var byRpid = {};
  list.forEach(function (x) { if (x && x.rpid != null) byRpid[String(x.rpid)] = x; });
  var add = [];
  pinned.forEach(function (rec) {
    var ex = byRpid[String(rec.rpid)];
    if (ex) {
      ex._ownPinned = true;
      return;
    }
    var syn = activitySyntheticComment(rec);
    syn._ownPinned = true;
    add.push(syn);
  });
  if (add.length) {
    for (var i = add.length - 1; i >= 0; i--) list.unshift(add[i]);
  }
  return list;
}
function activityPinnedFirstSort(list) {
  if (!list || !list.length) return list;
  var pinned = list.filter(function (x) { return x && x._ownPinned; });
  if (!pinned.length) return list;
  var rest = list.filter(function (x) { return !(x && x._ownPinned); });
  pinned.sort(function (a, b) { return (Number(b.ctime) || 0) - (Number(a.ctime) || 0); });
  list.length = 0;
  pinned.forEach(function (x) { list.push(x); });
  rest.forEach(function (x) { list.push(x); });
  return list;
}

/* ---------- 消息数据 ---------- */
function activityAddNotification(n) {
  if (!n || !n.id) return false;
  if (activityMessages.items.some(function (x) { return String(x.id) === String(n.id); })) return false;
  var item = {
    id: String(n.id),
    type: n.type || 'up_video',
    title: n.title || '',
    text: n.text || '',
    ts: Number(n.ts) || Date.now(),
    read: false,
    bvid: n.bvid || '',
    aid: n.aid || '',
    cover: n.cover || '',
    rpid: n.rpid || '',
    rootRpid: n.rootRpid || '',
    targetRpid: n.targetRpid || '',
    ownRpid: n.ownRpid || '',
    ownKind: n.ownKind || '',
    actorName: n.actorName || '',
    actorMid: n.actorMid || '',
    actorAvatar: n.actorAvatar || '',
    videoTitle: n.videoTitle || '',
    ownText: n.ownText || '',
    room: n.room || null
  };
  activityMessages.items.unshift(item);
  if (activityMessages.items.length > ACTIVITY_MSG_MAX) activityMessages.items.length = ACTIVITY_MSG_MAX;
  activitySaveMessages();
  updateActivityBadges();
  return true;
}
function activityCategoryOf(n) {
  if (!n) return 'all';
  if (n.type === 'like') return 'like';
  if (n.type === 'reply') return 'reply';
  return 'all';
}
function activityUnreadCount(cat) {
  var count = 0;
  activityMessages.items.forEach(function (n) {
    if (n.read) return;
    if (cat && activityCategoryOf(n) !== cat) return;
    count++;
  });
  return count;
}
function activityHasAnyMessage() { return activityMessages.items.length > 0; }
// 顶栏铃铛是否高亮：默认已读后不再高亮（无未读即取消高亮）；设置关闭时沿用“有消息就高亮”
function activityBellHighlighted() {
  if (settings.msgReadNoHighlight === 'off') return activityHasAnyMessage();
  return activityUnreadCount() > 0;
}
var activityMsgTab = 'all';

/* ---------- 个人页 / 底部导航徽标 ---------- */
function updateActivityBadges() {
  var unread = activityUnreadCount();
  var navBtn = document.querySelector('.nav-btn[data-tab="profile"]');
  if (navBtn) {
    var badge = navBtn.querySelector('.nav-activity-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-activity-badge';
      navBtn.appendChild(badge);
    }
    badge.hidden = unread <= 0;
    badge.textContent = unread > 99 ? '99+' : String(unread);
  }
  var bellBtn = document.getElementById('topMsgBtn');
  if (bellBtn) {
    bellBtn.classList.toggle('has-msg', activityBellHighlighted());
    var b2 = document.getElementById('topMsgBadge');
    if (b2) {
      b2.hidden = unread <= 0;
      b2.textContent = unread > 99 ? '99+' : String(unread);
    }
  }
  var msgPage = document.getElementById('msgPage');
  if (msgPage && !msgPage.hidden && !activityRenderingPanel) {
    renderMsgPage();
  }
  var panel = document.getElementById('profilePanel');
  if (panel && typeof profileState !== 'undefined' && profileState.tab === 'msg' && !activityRenderingPanel) {
    renderActivityMessagePanel(panel);
  }
}
var activityRenderingPanel = false;
/* 我原来的评论/回复内容：新消息自带 ownText；旧消息按 ownRpid 从本地记录回查 */
function activityOwnTextFor(n) {
  if (!n) return '';
  if (n.ownText) return n.ownText;
  var rpid = String(n.ownRpid || '');
  if (!rpid) return '';
  var i;
  for (i = 0; i < activityStore.comments.length; i++) {
    if (String(activityStore.comments[i].rpid) === rpid) return activityStore.comments[i].message || '';
  }
  for (i = 0; i < activityStore.replies.length; i++) {
    if (String(activityStore.replies[i].rpid) === rpid) return activityStore.replies[i].message || '';
  }
  return '';
}
function activityMsgVideoRowHtml(n) {
  var title = n.videoTitle || '';
  var cover = httpsUrl(n.cover || '');
  if (!title && !cover) return '';
  return '<span class="msg-item-video">' +
    (cover ? '<span class="msg-item-cover"><img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(cover) + '" alt=""></span>' : '') +
    (title ? '<span class="msg-item-vtitle">' + esc(title) + '</span>' : '') +
  '</span>';
}
function activityMsgItemHtml(n) {
  var cat = activityCategoryOf(n);
  var icon = cat === 'like' ? '赞' : (cat === 'reply' ? '回复' : (n.type === 'up_live' ? '直播' : '投稿'));
  var iconClass = cat === 'like' ? 'like' : (cat === 'reply' ? 'reply' : (n.type === 'up_live' ? 'live' : 'video'));
  var timeText = formatDate(Math.floor((n.ts || 0) / 1000));
  var avatar = httpsUrl(n.actorAvatar || '');
  var avatarMid = String(n.actorMid || '');
  var avatarHtml = avatar
    ? '<span class="msg-item-avatar-link"' + (avatarMid ? ' data-mid="' + esc(avatarMid) + '"' : '') + '>' +
        '<img class="msg-item-avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(avatar) + '" alt="">' +
      '</span>'
    : '<span class="msg-item-icon ' + iconClass + '">' + icon + '</span>';
  var videoHtml = activityMsgVideoRowHtml(n);
  var ownText = activityOwnTextFor(n);
  var quoteHtml = ownText
    ? '<span class="msg-item-quote"><span class="msg-item-quote-label">我：</span>' + esc(ownText) + '</span>'
    : '';
  var bodyText = n.text || '';
  if (videoHtml && bodyText && (bodyText === n.videoTitle || bodyText === n.actorName + '：' + n.videoTitle)) bodyText = '';
  var textHtml = bodyText ? '<span class="msg-item-text">' + esc(bodyText) + '</span>' : '';
  return '<button type="button" class="msg-item' + (n.read ? '' : ' unread') + '" data-msg-id="' + esc(n.id) + '">' +
    '<span class="msg-item-avatar-wrap">' + avatarHtml + '</span>' +
    '<span class="msg-item-main">' +
      '<span class="msg-item-head">' +
        '<span class="msg-item-title">' + esc(n.title || '') + '</span>' +
        '<span class="msg-item-time">' + esc(timeText) + '</span>' +
      '</span>' +
      videoHtml +
      quoteHtml +
      textHtml +
    '</span>' +
    (!n.read ? '<span class="msg-item-dot"></span>' : '') +
  '</button>';
}
function renderActivityMessagePanel(panel) {
  if (!panel) return;
  activityRenderingPanel = true;
  // 当前分栏进入即视为已读（可在设置里关闭：关闭后需点开某条消息才标已读）
  if (settings.msgAutoReadTab !== 'off') {
    var changed = false;
    activityMessages.items.forEach(function (n) {
      if (!n.read && activityCategoryOf(n) === activityMsgTab) { n.read = true; changed = true; }
    });
    if (changed) activitySaveMessages();
  }
  var tabs = [['all', '综合'], ['like', '赞'], ['reply', '回复']];
  var tabsHtml = tabs.map(function (t) {
    var un = activityUnreadCount(t[0]);
    return '<button type="button" class="msg-tab' + (activityMsgTab === t[0] ? ' active' : '') + '" data-msg-tab="' + t[0] + '">' + t[1] +
      (un > 0 ? '<span class="msg-tab-dot"></span>' : '') + '</button>';
  }).join('');
  var items = activityMessages.items.filter(function (n) { return activityCategoryOf(n) === activityMsgTab; });
  var body = items.length
    ? items.map(activityMsgItemHtml).join('')
    : '<div class="p-empty">' + (activityMsgTab === 'all' ? '暂无 UP 主更新或开播消息' : (activityMsgTab === 'like' ? '暂无新的点赞消息' : '暂无新的回复消息')) + '</div>';
  panel.innerHTML = '<div class="p-list-card msg-center">' +
    '<div class="msg-tabs" role="tablist">' + tabsHtml + '</div>' +
    '<div class="msg-list">' + body + '</div>' +
  '</div>';
  activityRenderingPanel = false;
  updateActivityBadgesExceptPanel();
}
function updateActivityBadgesExceptPanel() {
  var unread = activityUnreadCount();
  var navBtn = document.querySelector('.nav-btn[data-tab="profile"]');
  if (navBtn) {
    var badge = navBtn.querySelector('.nav-activity-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-activity-badge';
      navBtn.appendChild(badge);
    }
    badge.hidden = unread <= 0;
    badge.textContent = unread > 99 ? '99+' : String(unread);
  }
  var bellBtn = document.getElementById('topMsgBtn');
  if (bellBtn) {
    bellBtn.classList.toggle('has-msg', activityBellHighlighted());
    var b2 = document.getElementById('topMsgBadge');
    if (b2) {
      b2.hidden = unread <= 0;
      b2.textContent = unread > 99 ? '99+' : String(unread);
    }
  }
}

/* ---------- 独立消息页（顶栏铃铛入口，不进入个人主页） ---------- */
function renderMsgPage() {
  var body = document.getElementById('msgBody');
  if (!body) return;
  var clearBtn = document.getElementById('msgClearBtn');
  if (clearBtn) clearBtn.hidden = !activityMessages.items.length || !(typeof state !== 'undefined' && state.userInfo);
  if (!(typeof state !== 'undefined' && state.userInfo)) {
    body.innerHTML = '<div class="p-list-card msg-center">' +
      '<div class="p-empty">登录后查看消息</div>' +
      '<button type="button" class="profile-action primary" id="msgPageLoginBtn" style="width:100%">手机号验证码 / 扫码登录</button>' +
    '</div>';
    var lb = document.getElementById('msgPageLoginBtn');
    if (lb) lb.addEventListener('click', function () {
      if (window.AndroidBridge && window.AndroidBridge.openLogin) window.AndroidBridge.openLogin();
    });
    return;
  }
  renderActivityMessagePanel(body);
}
function openMsgPage() {
  var page = document.getElementById('msgPage');
  if (!page) return;
  renderMsgPage();
  page.hidden = false;
  var sc = document.getElementById('msgScroll');
  if (sc) sc.scrollTop = 0;
  if (typeof runActivityCheck === 'function') runActivityCheck(false);
  if (typeof updateGlobalBackButton === 'function') updateGlobalBackButton();
  else if (typeof scheduleGlobalBackUpdate === 'function') scheduleGlobalBackUpdate();
}
function closeMsgPage() {
  var page = document.getElementById('msgPage');
  if (!page || page.hidden) return false;
  page.hidden = true;
  if (typeof updateGlobalBackButton === 'function') updateGlobalBackButton();
  return true;
}
var msgBackBtn = document.getElementById('msgBackBtn');
if (msgBackBtn) msgBackBtn.addEventListener('click', function () { closeMsgPage(); });
/* 消息页右上角「清空记录」：两次点击确认，防误触 */
var msgClearBtn = document.getElementById('msgClearBtn');
var msgClearTimer = 0;
function msgClearConfirmReset() {
  if (!msgClearBtn) return;
  msgClearBtn.classList.remove('confirming');
  msgClearBtn.textContent = '清空记录';
}
if (msgClearBtn) {
  msgClearBtn.addEventListener('click', function () {
    if (msgClearBtn.classList.contains('confirming')) {
      clearTimeout(msgClearTimer);
      msgClearConfirmReset();
      activityMessages.items = [];
      activitySaveMessages();
      activityMsgTab = 'all';
      updateActivityBadges();
      var page = document.getElementById('msgPage');
      if (page && !page.hidden) renderMsgPage();
      if (typeof showToast === 'function') showToast('消息记录已清空');
      return;
    }
    msgClearBtn.classList.add('confirming');
    msgClearBtn.textContent = '再点一次确认清空';
    clearTimeout(msgClearTimer);
    msgClearTimer = setTimeout(msgClearConfirmReset, 2600);
  });
}

/* ---------- 检测我的评论 / 回复 ---------- */
function sleepActivity(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function activityRootOf(rec, kind) {
  if (kind === 'comment') return String(rec.rpid);
  return String(rec.root || rec.parent || rec.rpid);
}
var activityVideoMetaCache = {};
async function activityFetchVideoMeta(aid, bvid) {
  var key = String(aid || bvid || '');
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(activityVideoMetaCache, key)) return activityVideoMetaCache[key];
  activityVideoMetaCache[key] = null;
  try {
    var params = aid ? { aid: aid } : { bvid: bvid };
    var res = await fetchJson('https://api.bilibili.com/x/web-interface/view', params, false, { timeoutMs: 10000 });
    if (res && res.code === 0 && res.data) {
      var meta = { title: res.data.title || '', cover: httpsUrl(res.data.pic || '') };
      activityVideoMetaCache[key] = meta;
      return meta;
    }
  } catch (e) {}
  return null;
}
async function activityCheckOwnComments() {
  var tasks = [];
  activityStore.comments.forEach(function (rec) {
    if (rec && rec.rpid && rec.aid) tasks.push({ kind: 'comment', rec: rec, aid: rec.aid, root: activityRootOf(rec, 'comment') });
  });
  activityStore.replies.forEach(function (rec) {
    if (rec && rec.rpid && rec.aid) tasks.push({ kind: 'reply', rec: rec, aid: rec.aid, root: activityRootOf(rec, 'reply') });
  });
  if (!tasks.length) return;
  // 历史记录可能缺少视频标题/封面：补全一次，供消息列表显示视频可视化信息
  var metaTries = 0;
  for (var mi = 0; mi < tasks.length && metaTries < 8; mi++) {
    var mrec = tasks[mi].rec;
    if (mrec.videoTitle && mrec.cover) continue;
    metaTries++;
    var vmeta = await activityFetchVideoMeta(mrec.aid, mrec.bvid);
    if (vmeta) {
      if (!mrec.videoTitle) mrec.videoTitle = vmeta.title;
      if (!mrec.cover) mrec.cover = vmeta.cover;
      activitySaveStore();
    }
  }
  var groups = {};
  tasks.forEach(function (t) {
    var key = String(t.aid) + ':' + t.root;
    if (!groups[key]) groups[key] = { aid: t.aid, root: t.root, tasks: [] };
    groups[key].tasks.push(t);
  });
  var keys = Object.keys(groups).slice(0, 12);
  var ownMid = activityOwnMid();
  for (var gi = 0; gi < keys.length; gi++) {
    if (gi > 0) await sleepActivity(450);
    var g = groups[keys[gi]];
    var data;
    try {
      data = await apiGet('https://api.bilibili.com/x/v2/reply/reply', {
        oid: g.aid, type: 1, root: g.root, pn: 1, ps: 20
      }, { timeoutMs: 12000 });
    } catch (e) { continue; }
    if (!data) continue;
    var rootReply = data.root || null;
    var replies = Array.isArray(data.replies) ? data.replies : [];
    g.tasks.forEach(function (task) {
      var rec = task.rec;
      if (!rec.seenReplies || typeof rec.seenReplies !== 'object') rec.seenReplies = {};
      if (task.kind === 'comment') {
        if (rootReply) {
          var oldLike = Number(rec.like) || 0;
          var newLike = Number(rootReply.like) || 0;
          rec.like = newLike;
          rec.replyCount = Number((data.page && data.page.count) || replies.length) || rec.replyCount || 0;
          if (newLike > oldLike) {
            activityAddNotification({
              id: 'like:' + rec.rpid + ':' + newLike,
              type: 'like',
              title: '你的评论收到了新的赞',
              text: '当前 ' + newLike + ' 赞',
              bvid: rec.bvid,
              aid: rec.aid,
              rpid: rec.rpid,
              rootRpid: rec.rpid,
              targetRpid: rec.rpid,
              ownRpid: rec.rpid,
              ownKind: 'comment',
              cover: rec.cover || '',
              videoTitle: rec.videoTitle || '',
              ownText: rec.message || '',
              ts: Date.now()
            });
          }
        }
        replies.forEach(function (r) {
          if (!r || r.rpid == null) return;
          var rid = String(r.rpid);
          if (rec.seenReplies[rid]) return;
          rec.seenReplies[rid] = 1;
          if (ownMid && String(r.mid) === ownMid) return;
          var member = r.member || {};
          var content = r.content || {};
          activityAddNotification({
            id: 'reply:' + rid,
            type: 'reply',
            title: (member.uname || '有人') + ' 回复了你的评论',
            text: content.message || '',
            bvid: rec.bvid,
            aid: rec.aid,
            rpid: rec.rpid,
            rootRpid: rec.rpid,
            targetRpid: rid,
            ownRpid: rec.rpid,
            ownKind: 'comment',
            actorName: member.uname || '',
            actorMid: String(r.mid || member.mid || ''),
            actorAvatar: member.avatar ? httpsUrl(member.avatar) : '',
            cover: rec.cover || '',
            videoTitle: rec.videoTitle || '',
            ownText: rec.message || '',
            ts: (Number(r.ctime) || 0) * 1000 || Date.now()
          });
        });
      } else {
        var own = null;
        if (rootReply && String(rootReply.rpid) === String(rec.rpid)) own = rootReply;
        if (!own) {
          for (var i = 0; i < replies.length; i++) {
            if (String(replies[i].rpid) === String(rec.rpid)) { own = replies[i]; break; }
          }
        }
        if (own) {
          var oldLike2 = Number(rec.like) || 0;
          var newLike2 = Number(own.like) || 0;
          rec.like = newLike2;
          if (newLike2 > oldLike2) {
            activityAddNotification({
              id: 'like:' + rec.rpid + ':' + newLike2,
              type: 'like',
              title: '你的回复收到了新的赞',
              text: '当前 ' + newLike2 + ' 赞',
              bvid: rec.bvid,
              aid: rec.aid,
              rpid: rec.rpid,
              rootRpid: task.root,
              targetRpid: rec.rpid,
              ownRpid: rec.rpid,
              ownKind: 'reply',
              cover: rec.cover || '',
              videoTitle: rec.videoTitle || '',
              ownText: rec.message || '',
              ts: Date.now()
            });
          }
        }
        replies.forEach(function (r) {
          if (!r || r.rpid == null) return;
          if (String(r.parent) !== String(rec.rpid)) return;
          var rid = String(r.rpid);
          if (rec.seenReplies[rid]) return;
          rec.seenReplies[rid] = 1;
          if (ownMid && String(r.mid) === ownMid) return;
          var member = r.member || {};
          var content = r.content || {};
          activityAddNotification({
            id: 'reply:' + rid,
            type: 'reply',
            title: (member.uname || '有人') + ' 回复了你的回复',
            text: content.message || '',
            bvid: rec.bvid,
            aid: rec.aid,
            rpid: rec.rpid,
            rootRpid: task.root,
            targetRpid: rid,
            ownRpid: rec.rpid,
            ownKind: 'reply',
            actorName: member.uname || '',
            actorMid: String(r.mid || member.mid || ''),
            actorAvatar: member.avatar ? httpsUrl(member.avatar) : '',
            cover: rec.cover || '',
            videoTitle: rec.videoTitle || '',
            ownText: rec.message || '',
            ts: (Number(r.ctime) || 0) * 1000 || Date.now()
          });
        });
      }
    });
  }
  activitySaveStore();
}

/* ---------- 检测关注 UP 主视频更新 / 开播 ---------- */
function activityLatestVideoPerUp(items) {
  var map = {};
  (items || []).forEach(function (it) {
    try {
      if (!it) return;
      var major = it.modules && it.modules.module_dynamic && it.modules.module_dynamic.major;
      var arch = major && major.archive;
      var author = (it.modules && it.modules.module_author) || {};
      if (!arch || !arch.bvid || !arch.title) return;
      var mid = String(author.mid || '');
      if (!mid) return;
      if (map[mid]) return;
      map[mid] = {
        mid: mid,
        name: author.name || '',
        face: httpsUrl(author.face || ''),
        bvid: arch.bvid,
        title: arch.title,
        cover: httpsUrl(arch.cover || arch.pic || '')
      };
    } catch (e) {}
  });
  return map;
}
function activityNormalizeLiveList(data) {
  var out = [];
  var list = [];
  if (data) {
    if (Array.isArray(data.list)) list = data.list;
    else if (Array.isArray(data.rooms)) list = data.rooms;
    else if (Array.isArray(data.items)) list = data.items;
    else if (data.data && Array.isArray(data.data.list)) list = data.data.list;
  }
  list.forEach(function (r) {
    if (!r) return;
    var roomid = Number(r.roomid || r.room_id || r.id) || 0;
    if (!roomid) return;
    out.push({
      roomid: roomid,
      title: r.title || '',
      uname: r.uname || '',
      face: httpsUrl(r.face || r.uface || ''),
      uid: String(r.uid || r.mid || ''),
      cover: httpsUrl(r.cover || r.user_cover || r.keyframe || ''),
      online: Number(r.online) || 0,
      area: r.area_v2_name || r.area_name || r.area || ''
    });
  });
  return out;
}
async function activityCheckFollowUpdates() {
  if (!activityOwnMid() || !getCookie('bili_jct') && !getCookie('SESSDATA')) return;
  // 关注动态视频
  try {
    var dyn = await fetchJson('https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all', {
      type: 'all', offset: '', timezone_offset: '-480'
    }, true, { timeoutMs: 15000 });
    if (dyn && dyn.code === 0 && dyn.data && Array.isArray(dyn.data.items)) {
      var latest = activityLatestVideoPerUp(dyn.data.items);
      var mids = Object.keys(latest);
      if (!activityStore.videoBaselineDone) {
        mids.forEach(function (mid) {
          activityStore.knownVideoByUp[mid] = { bvid: latest[mid].bvid, ts: Date.now() };
        });
        activityStore.videoBaselineDone = true;
      } else {
        mids.forEach(function (mid) {
          var item = latest[mid];
          var known = activityStore.knownVideoByUp[mid];
          if (!known) {
            activityStore.knownVideoByUp[mid] = { bvid: item.bvid, ts: Date.now() };
            return;
          }
          if (String(known.bvid) !== String(item.bvid)) {
            known.bvid = item.bvid;
            known.ts = Date.now();
            activityAddNotification({
              id: 'upv:' + item.bvid,
              type: 'up_video',
              title: (item.name || '关注的UP主') + ' 更新了视频',
              text: item.title,
              bvid: item.bvid,
              cover: item.cover,
              videoTitle: item.title,
              actorName: item.name || '',
              actorMid: item.mid || '',
              actorAvatar: item.face || '',
              ts: Date.now()
            });
          }
        });
      }
      activitySaveStore();
    }
  } catch (e) {}
  // 关注开播
  try {
    var liveRooms = [];
    var lj = await fetchJson('https://api.live.bilibili.com/xlive/web-ucenter/user/following', {
      page: 1, page_size: 10, ignoreRecord: 1, hit_ab: true
    }, true, { timeoutMs: 15000 });
    if (lj && lj.code === 0 && lj.data) {
      var llist = Array.isArray(lj.data.list) ? lj.data.list : [];
      llist.forEach(function (r) {
        if (!r) return;
        if (Number(r.live_status) !== 1) return;
        var roomid = Number(r.roomid || r.room_id) || 0;
        if (!roomid) return;
        liveRooms.push({
          roomid: roomid,
          title: r.title || '',
          uname: r.uname || '',
          face: httpsUrl(r.face || ''),
          uid: String(r.uid || ''),
          cover: httpsUrl(r.cover || r.user_cover || r.keyframe || r.face || ''),
          online: Number(r.online) || 0,
          area: r.area_v2_name || r.area_name || ''
        });
      });
      var curMap = {};
      liveRooms.forEach(function (r) { curMap[String(r.roomid)] = r; });
      if (!activityStore.liveBaselineDone) {
        Object.keys(curMap).forEach(function (rid) { activityStore.knownLive[rid] = 1; });
        activityStore.liveBaselineDone = true;
      } else {
        var addedLive = false;
        Object.keys(curMap).forEach(function (rid) {
          if (activityStore.knownLive[rid]) return;
          var r = curMap[rid];
          var ok = activityAddNotification({
            id: 'uplive:' + rid + ':' + Math.floor(Date.now() / 3600000),
            type: 'up_live',
            title: (r.uname || '你关注的UP主') + ' 开播了',
            text: r.title || '',
            room: r,
            cover: r.cover || '',
            videoTitle: r.title || '',
            actorName: r.uname || '',
            actorMid: r.uid || '',
            actorAvatar: r.face || '',
            ts: Date.now()
          });
          if (ok) addedLive = true;
        });
        activityStore.knownLive = {};
        Object.keys(curMap).forEach(function (rid) { activityStore.knownLive[rid] = 1; });
        activitySaveStore();
        if (addedLive) showToast('你关注的UP主开播了');
      }
    }
  } catch (e) {}
}
var activityChecking = false;
var activityLastCheckAt = 0;
async function runActivityCheck(force) {
  if (activityChecking) return;
  if (!force && Date.now() - activityLastCheckAt < ACTIVITY_CHECK_INTERVAL) return;
  if (!activityOwnMid()) return;
  activityChecking = true;
  try {
    if (settings.notifyOwnActivity !== 'off') await activityCheckOwnComments();
    if (settings.notifyFollowUpdates !== 'off') await activityCheckFollowUpdates();
    activityLastCheckAt = Date.now();
    updateActivityBadges();
  } catch (e) {}
  activityChecking = false;
}
function activityMarkCategoryRead(cat) {
  var changed = false;
  activityMessages.items.forEach(function (n) {
    if (!n.read && activityCategoryOf(n) === cat) { n.read = true; changed = true; }
  });
  if (changed) activitySaveMessages();
}
function activityFindMessage(id) {
  for (var i = 0; i < activityMessages.items.length; i++) {
    if (String(activityMessages.items[i].id) === String(id)) return activityMessages.items[i];
  }
  return null;
}
async function activityWaitFor(fn, timeoutMs) {
  var start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if (fn()) return true; } catch (e) {}
    await sleepActivity(160);
  }
  return false;
}
function activityHighlightElement(el) {
  if (!el) return;
  var txt = el.classList && el.classList.contains('comment-text') ? el : el.querySelector('.comment-text');
  if (txt) {
    txt.classList.add('trace-highlight-text');
    txt.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } else {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}
async function activityOpenTrace(n) {
  if (!n) return;
  if (n.cover && typeof releaseAllVideoPrefetch === 'function') releaseAllVideoPrefetch();
  try {
    if (!state.overlayOpen) await openVideoOverlay(n.bvid, null, n.cover || '');
  } catch (e) {}
  if (!n.rootRpid) return;
  var aid = n.aid || (state.videoData && state.videoData.aid);
  if (!aid) return;
  var rootRpid = String(n.rootRpid);
  var targetRpid = String(n.targetRpid || n.rpid || rootRpid);
  var foundRoot = await activityWaitFor(function () { return !!state.rootMap[rootRpid]; }, 6000);
  if (!foundRoot) {
    try {
      var data = await apiGet('https://api.bilibili.com/x/v2/reply/reply', {
        oid: aid, type: 1, root: rootRpid, pn: 1, ps: 20
      }, { timeoutMs: 10000 });
      if (data && data.root) {
        state.rootMap[rootRpid] = data.root;
        foundRoot = true;
      }
    } catch (e) {}
  }
  if (!foundRoot) return;
  // 目标是根评论（自己的顶层评论）时优先在主评论列表定位；找不到则进评论详情定位
  if (targetRpid === rootRpid) {
    await sleepActivity(350);
    var rootEl = commentList.querySelector('.comment-item[data-rpid="' + targetRpid + '"]');
    if (rootEl) {
      activityHighlightElement(rootEl);
      return;
    }
  }
  // 打开评论详情并定位到目标回复
  try { openCommentDetail(rootRpid); } catch (e) { return; }
  await sleepActivity(500);
  var el = detailReplies.querySelector('.comment-item[data-rpid="' + targetRpid + '"]');
  if (!el && detailRoot.querySelector('.comment-item[data-rpid="' + targetRpid + '"]')) el = detailRoot.querySelector('.comment-item[data-rpid="' + targetRpid + '"]');
  if (!el) {
    // 尝试补拉详情页回复（最多 3 页）
    try {
      var cache = state.subCache[rootRpid];
      if (cache) {
        for (var p = 2; p <= 3 && !el; p++) {
          var more = await apiGet('https://api.bilibili.com/x/v2/reply/reply', {
            oid: aid, type: 1, root: rootRpid, pn: p, ps: 20
          }, { timeoutMs: 10000 });
          var list = (more && more.replies) || [];
          if (!list.length) break;
          var seen = {};
          cache.replies.forEach(function (r) { seen[String(r.rpid)] = 1; });
          list.forEach(function (r) { if (!seen[String(r.rpid)]) cache.replies.push(r); });
          if (typeof renderDetailReplies === 'function') renderDetailReplies();
          el = detailReplies.querySelector('.comment-item[data-rpid="' + targetRpid + '"]');
        }
      }
    } catch (e) {}
  }
  if (el) {
    activityHighlightElement(el);
  } else {
    await sleepActivity(500);
    el = detailReplies.querySelector('.comment-item[data-rpid="' + targetRpid + '"]') ||
      detailRoot.querySelector('.comment-item[data-rpid="' + targetRpid + '"]');
    if (el) activityHighlightElement(el);
  }
}
function openActivityNotification(id) {
  var n = activityFindMessage(id);
  if (!n) return;
  n.read = true;
  activitySaveMessages();
  updateActivityBadges();
  if (n.type === 'up_live' && n.room && typeof openLiveRoom === 'function') {
    openLiveRoom(n.room);
    return;
  }
  if (n.type === 'up_video') {
    try { openVideoOverlay(n.bvid, null, n.cover || ''); } catch (e) {}
    return;
  }
  activityOpenTrace(n);
}

/* ---------- 初始化 ---------- */
function initActivityCenter() {
  updateActivityBadges();
  setInterval(function () {
    if (!document.hidden) runActivityCheck(false);
  }, 2 * 60 * 1000);
  setTimeout(function () { if (!document.hidden) runActivityCheck(true); }, 8000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) runActivityCheck(false);
  });
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var msgTab = t.closest('.msg-tab');
    if (msgTab) {
      e.preventDefault();
      var cat = msgTab.getAttribute('data-msg-tab');
      if (cat && cat !== activityMsgTab) {
        activityMsgTab = cat;
        if (settings.msgAutoReadTab !== 'off') activityMarkCategoryRead(cat);
        var msgPage = document.getElementById('msgPage');
        var msgBody = document.getElementById('msgBody');
        if (msgPage && msgBody && !msgPage.hidden) {
          renderActivityMessagePanel(msgBody);
        } else {
          var panel = document.getElementById('profilePanel');
          if (panel) renderActivityMessagePanel(panel);
        }
      }
      return;
    }
    var msgAvatar = t.closest('.msg-item-avatar-link');
    if (msgAvatar) {
      var amid = msgAvatar.getAttribute('data-mid');
      if (amid && typeof openUserProfilePage === 'function') {
        e.preventDefault();
        openUserProfilePage(amid);
        return;
      }
    }
    var msgItem = t.closest('.msg-item');
    if (msgItem) {
      e.preventDefault();
      var id = msgItem.getAttribute('data-msg-id');
      if (id) openActivityNotification(id);
    }
  });
}
function onActivitySettingChanged(key) {
  if (key === 'pinOwnComments') {
    if (typeof refreshCommentsAfterTopLevelPost === 'function') {
      // 仅重绘当前视频评论区即可
      if (state.overlayOpen && !state.detailOpen) {
        try { commentQueueReset(); fetchComments(currentAid(), state.loadToken, 1); } catch (e) {}
      }
    }
  }
  if (key === 'notifyOwnActivity' || key === 'notifyFollowUpdates') {
    if (key === 'notifyOwnActivity' && settings.notifyOwnActivity !== 'off') runActivityCheck(true);
    if (key === 'notifyFollowUpdates' && settings.notifyFollowUpdates !== 'off') runActivityCheck(true);
  }
  if (key === 'msgReadNoHighlight' || key === 'msgAutoReadTab') {
    updateActivityBadges();
    var mp = document.getElementById('msgPage');
    if (mp && !mp.hidden) renderMsgPage();
  }
}
