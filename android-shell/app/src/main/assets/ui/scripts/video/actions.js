/* ---------- 视频互动：点赞 / 投币 / 收藏 ---------- */
var vpLikeBtn = document.getElementById('vpLikeBtn');
var vpCoinBtn = document.getElementById('vpCoinBtn');
var vpFavBtn = document.getElementById('vpFavBtn');
var vpLikeCount = document.getElementById('vpLikeCount');
var vpCoinCount = document.getElementById('vpCoinCount');
var vpFavCount = document.getElementById('vpFavCount');
var coinMask = document.getElementById('coinMask');
var coinClose = document.getElementById('coinClose');
var coinAlsoLike = document.getElementById('coinAlsoLike');
var favMask = document.getElementById('favMask');
var favClose = document.getElementById('favClose');
var favListEl = document.getElementById('favList');
var favRemoveBtn = document.getElementById('favRemoveBtn');
var videoAct = { aid: 0, session: 0, liked: false, coined: false, faved: false, favFolderId: null, like: 0, coin: 0, fav: 0 };
function renderVideoActions() {
  vpLikeCount.textContent = formatCount(videoAct.like || 0);
  vpCoinCount.textContent = formatCount(videoAct.coin || 0);
  vpFavCount.textContent = formatCount(videoAct.fav || 0);
  vpLikeBtn.classList.toggle('active', !!videoAct.liked);
  vpCoinBtn.classList.toggle('active', !!videoAct.coined);
  vpFavBtn.classList.toggle('active', !!videoAct.faved);
  if (typeof renderFlowActions === 'function') renderFlowActions();
}
function initVideoActions(view) {
  var stat = (view && view.stat) || {};
  videoAct = {
    aid: view ? view.aid : 0,
    session: player.session,
    liked: false,
    coined: false,
    faved: false,
    favFolderId: null,
    like: Number(stat.like) || 0,
    coin: Number(stat.coin) || 0,
    fav: Number(stat.favorite) || 0
  };
  renderVideoActions();
  hydrateVideoActionState(videoAct.aid, videoAct.session);
}
async function hydrateVideoActionState(aid, session) {
  if (!aid) return;
  try {
    var r = await fetchJson('https://api.bilibili.com/x/web-interface/archive/relation', { aid: aid }, true, { timeoutMs: 10000 });
    if (videoAct.aid === aid && player.session === session && r && r.code === 0 && r.data) {
      if (r.data.like != null) {
        videoAct.liked = Number(r.data.like) === 1 || r.data.like === true;
        renderVideoActions();
      }
    }
  } catch (e) {}
  try {
    var c = await fetchJson('https://api.bilibili.com/x/web-interface/archive/coins', { aid: aid }, true, { timeoutMs: 10000 });
    if (videoAct.aid === aid && player.session === session && c && c.code === 0 && c.data) {
      if (Number(c.data.multiply) > 0) {
        videoAct.coined = true;
        renderVideoActions();
      }
    }
  } catch (e) {}
  try {
    var fv = await fetchJson('https://api.bilibili.com/x/v2/fav/video/favoured', { aid: aid, csid: 0 }, true, { timeoutMs: 10000 });
    if (videoAct.aid === aid && player.session === session && fv && fv.code === 0 && fv.data && fv.data.favoured) {
      videoAct.faved = true;
      renderVideoActions();
    }
  } catch (e) {}
}
function showMaskEl(mask) {
  mask.hidden = false;
  void mask.offsetWidth;
  mask.classList.add('show');
}
function hideMaskEl(mask) {
  mask.classList.remove('show');
  setTimeout(function () { if (!mask.classList.contains('show')) mask.hidden = true; }, 240);
}
async function toggleVideoLike() {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var aid = videoAct.aid;
  if (!aid) return;
  var next = !videoAct.liked;
  try {
    await postForm('https://api.bilibili.com/x/web-interface/archive/like', { aid: aid, like: next ? 1 : 0, csrf: csrf });
    if (videoAct.aid !== aid) return;
    videoAct.liked = next;
    videoAct.like = Math.max(0, videoAct.like + (next ? 1 : -1));
    renderVideoActions();
  } catch (e) {
    showToast((next ? '点赞' : '取消点赞') + '失败：' + (e.message || e));
  }
}
function openCoinSheet() {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  if (!videoAct.aid) return;
  if (videoAct.coined) { showToast('你已经给这个视频投过币了'); return; }
  coinAlsoLike.checked = !videoAct.liked;
  showMaskEl(coinMask);
}
async function sendVideoCoin(multiply) {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var aid = videoAct.aid;
  if (!aid) return;
  var selectLike = coinAlsoLike.checked ? 1 : 0;
  try {
    // 投币前兜底确保 buvid3 已通过 gaia 指纹激活（启动时已后台尝试，此处等待/重试）
    try { await activateBuvid3Once(); } catch (e0) {}
    // 投币请求必须携带官方页同款 gaia/locale 参数，缺失会被风控拦（-401 非法访问）；
    // 参数结构与官方投币面板请求逐字段一致（真机抓包验证 code=0）
    var localeQ = '?x-bili-locale-json=' + encodeURIComponent('{"c_locale":{"language":"zh","script":"Hans"},"always_translate":false}')
      + '&x-bili-device-req-json=' + encodeURIComponent('{"platform":"web","device":"pc","spmid":"333.788","mobi_app":"web_cn"}');
    var coinUrl = 'https://api.bilibili.com/x/web-interface/coin/add' + localeQ;
    var stats = encodeURIComponent('{"appId":100,"platform":5}');
    var viewBvid = player && player.bvid ? player.bvid : '';
    var referer = viewBvid ? ('https://www.bilibili.com/video/' + viewBvid + '/') : 'https://www.bilibili.com/';
    var coinBody = 'aid=' + aid + '&multiply=' + multiply + '&select_like=' + selectLike
      + '&cross_domain=true&from_spmid=&spmid=333.788.0.0&statistics=' + stats
      + '&eab_x=1&ramval=12&source=web_normal&ga=1&csrf=' + encodeURIComponent(csrf);
    // 原生通道：完整官方视频页 Referer + CookieManager 全量 Cookie + 桌面 UA
    var raw = window.AndroidBridge && window.AndroidBridge.rawApiPost ? window.AndroidBridge.rawApiPost(coinUrl, coinBody, referer) : null;
    var json;
    if (raw != null) {
      json = JSON.parse(raw);
      if (json.code !== 0) throw new Error((json.message || '请求失败') + ' (' + json.code + ')');
    } else {
      await postForm(coinUrl, {
        aid: aid, multiply: multiply, select_like: selectLike,
        cross_domain: 'true', from_spmid: '', spmid: '333.788.0.0',
        statistics: '{"appId":100,"platform":5}',
        eab_x: '1', ramval: '12', source: 'web_normal', ga: '1', csrf: csrf
      });
    }
    if (videoAct.aid !== aid) return;
    hideMaskEl(coinMask);
    videoAct.coined = true;
    videoAct.coin += multiply;
    if (selectLike && !videoAct.liked) {
      videoAct.liked = true;
      videoAct.like += 1;
    }
    renderVideoActions();
    showToast('已投 ' + multiply + ' 币');
  } catch (e) {
    showToast('投币失败：' + (e.message || e));
  }
}
async function openFavSheet() {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  if (!videoAct.aid) return;
  favListEl.innerHTML = '<div class="p-loading"><span class="spinner"></span><span>收藏夹加载中…</span></div>';
  favRemoveBtn.hidden = !(videoAct.faved && videoAct.favFolderId);
  showMaskEl(favMask);
  try {
    var mid = (state.userInfo && state.userInfo.mid) || getCookie('DedeUserID') || '';
    // 带 rid/type 时每个收藏夹返回 fav_state（1 = 该视频已在此夹），用于高亮与取消收藏
    var json = await fetchJson('https://api.bilibili.com/x/v3/fav/folder/created/list-all', { up_mid: mid, type: 2, rid: videoAct.aid }, false, { timeoutMs: 12000 });
    var list = (json.data && json.data.list) || [];
    if (!list.length) { favListEl.innerHTML = '<div class="p-empty">暂无收藏夹</div>'; return; }
    var favedRow = null;
    favListEl.innerHTML = list.map(function (f) {
      var fid = f.id != null ? f.id : f.fid;
      var faved = Number(f.fav_state) === 1;
      if (faved && !favedRow) favedRow = String(fid);
      return '<button type="button" class="fav-row' + (faved ? ' fav-row-on' : '') + '" data-fid="' + esc(String(fid)) + '" data-fav="' + (faved ? '1' : '0') + '">' +
        (f.cover ? '<img loading="lazy" referrerpolicy="no-referrer" src="' + esc(httpsUrl(f.cover)) + '" alt="">' : '<div class="p-folder-cover"></div>') +
        '<span class="fav-title">' + esc(f.title || '未命名收藏夹') + '</span>' +
        (faved ? '<span class="fav-state-tag">已收藏</span>' : '') +
        '<span class="fav-num">' + esc(formatCount(f.media_count || 0)) + ' 个</span></button>';
    }).join('');
    if (favedRow && !videoAct.favFolderId) { videoAct.faved = true; videoAct.favFolderId = favedRow; favRemoveBtn.hidden = false; renderVideoActions(); }
  } catch (e) {
    favListEl.innerHTML = '<div class="p-empty">收藏夹加载失败：' + esc(e.message || '') + '</div>';
  }
}
async function addToFavFolder(fid) {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var aid = videoAct.aid;
  try {
    await postForm('https://api.bilibili.com/x/v3/fav/resource/deal', { rid: aid, type: 2, add_media_ids: fid, csrf: csrf });
    if (videoAct.aid !== aid) return;
    var was = videoAct.faved;
    videoAct.faved = true;
    videoAct.favFolderId = String(fid);
    if (!was) videoAct.fav += 1;
    var row = favListEl.querySelector('.fav-row[data-fid="' + String(fid).replace(/"/g, '\\"') + '"]');
    if (row) {
      row.setAttribute('data-fav', '1');
      row.classList.add('fav-row-on');
      if (!row.querySelector('.fav-state-tag')) {
        var tag = document.createElement('span');
        tag.className = 'fav-state-tag';
        tag.textContent = '已收藏';
        row.insertBefore(tag, row.querySelector('.fav-num'));
      }
    }
    favRemoveBtn.hidden = false;
    hideMaskEl(favMask);
    renderVideoActions();
    showToast('已收藏');
  } catch (e) {
    showToast('收藏失败：' + (e.message || e));
  }
}
async function removeFromFav() {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  if (!videoAct.faved || !videoAct.favFolderId) return;
  var aid = videoAct.aid;
  try {
    await postForm('https://api.bilibili.com/x/v3/fav/resource/deal', { rid: aid, type: 2, del_media_ids: videoAct.favFolderId, csrf: csrf });
    if (videoAct.aid !== aid) return;
    videoAct.faved = false;
    videoAct.favFolderId = null;
    videoAct.fav = Math.max(0, videoAct.fav - 1);
    hideMaskEl(favMask);
    renderVideoActions();
    showToast('已取消收藏');
  } catch (e) {
    showToast('取消收藏失败：' + (e.message || e));
  }
}
vpLikeBtn.addEventListener('click', toggleVideoLike);
vpCoinBtn.addEventListener('click', openCoinSheet);
vpFavBtn.addEventListener('click', openFavSheet);
coinClose.addEventListener('click', function () { hideMaskEl(coinMask); });
coinMask.addEventListener('click', function (e) { if (e.target === coinMask) hideMaskEl(coinMask); });
Array.prototype.forEach.call(coinMask.querySelectorAll('.coin-btn'), function (b) {
  b.addEventListener('click', function () { sendVideoCoin(Number(b.getAttribute('data-multiply')) || 1); });
});
favClose.addEventListener('click', function () { hideMaskEl(favMask); });
favMask.addEventListener('click', function (e) { if (e.target === favMask) hideMaskEl(favMask); });
favListEl.addEventListener('click', function (e) {
  var row = e.target && e.target.closest ? e.target.closest('.fav-row[data-fid]') : null;
  if (!row) return;
  // toggle 语义：已收藏的夹点击即取消收藏，未收藏的夹点击即添加
  if (row.getAttribute('data-fav') === '1') {
    removeFromFavFolder(row.getAttribute('data-fid'), row);
  } else {
    addToFavFolder(row.getAttribute('data-fid'));
  }
});
async function removeFromFavFolder(fid, row) {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var aid = videoAct.aid;
  try {
    await postForm('https://api.bilibili.com/x/v3/fav/resource/deal', { rid: aid, type: 2, del_media_ids: fid, csrf: csrf });
    if (videoAct.aid !== aid) return;
    videoAct.faved = false;
    videoAct.favFolderId = null;
    videoAct.fav = Math.max(0, videoAct.fav - 1);
    if (row) {
      row.setAttribute('data-fav', '0');
      row.classList.remove('fav-row-on');
      var tag = row.querySelector('.fav-state-tag');
      if (tag) tag.remove();
    }
    favRemoveBtn.hidden = true;
    renderVideoActions();
    showToast('已取消收藏');
  } catch (e) {
    showToast('取消收藏失败：' + (e.message || e));
  }
}
favRemoveBtn.addEventListener('click', removeFromFav);

/* 评论正文转义 + @用户名 高亮 + 表情图片（content.emote） */
function formatCommentText(msg, emoteMap) {
  var s = String(msg == null ? '' : msg);
  function renderText(text) {
    var re = /@([^\s@:：,，。.!！?？;；()（）\[\]【】<>《》"“”'‘’]{1,30})/g;
    var out = '', last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      out += '<span class="mention">@' + esc(m[1]) + '</span>';
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  if (!emoteMap || typeof emoteMap !== 'object') return renderText(s);
  var tokenMap = {};
  Object.keys(emoteMap).forEach(function (k) {
    var em = emoteMap[k];
    if (!k || !em || !em.url) return;
    tokenMap[k] = em;
    if (k.charAt(0) !== '[') tokenMap['[' + k + ']'] = em;
  });
  var tokens = Object.keys(tokenMap).sort(function (a, b) { return b.length - a.length; });
  if (!tokens.length) return renderText(s);
  var re = new RegExp(tokens.map(function (t) {
    return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('|'), 'g');
  var out = '', last = 0, m;
  while ((m = re.exec(s))) {
    var token = m[0];
    var em = tokenMap[token];
    if (!em || !em.url) continue;
    out += renderText(s.slice(last, m.index));
    out += '<img class="comment-emote" referrerpolicy="no-referrer" src="' + esc(httpsUrl(em.url)) + '" alt="' + esc(token) + '">';
    last = m.index + m[0].length;
  }
  return out + renderText(s.slice(last));
}
function truncateCommentMessage(msg, limit) {
  var arr = Array.from(String(msg == null ? '' : msg));
  if (arr.length <= limit) return null;
  var out = arr.slice(0, limit).join('');
  // 避免把 B 站表情 token（如 [吃瓜]）从中间截断
  var open = out.lastIndexOf('[');
  if (open >= 0 && out.indexOf(']', open) < 0) out = out.slice(0, open);
  return out.replace(/\s+$/, '') + '…';
}
function commentPictureOriginalUrl(raw) {
  var u = httpsUrl(raw || '');
  if (!u) return '';
  // 去掉 B 站图片处理后缀（如 @100w_100h.webp），下载原图时使用原始地址
  return u.replace(/@[^/?#]+(?=(?:\?|#|$))/, '');
}
function renderCommentPictures(pics) {
  if (!Array.isArray(pics) || !pics.length) return '';
  var html = '';
  var count = 0;
  pics.forEach(function (p) {
    if (!p) return;
    var raw = p.img_src || p.img_url || p.url || p.src || '';
    var src = httpsUrl(raw);
    if (!src) return;
    var original = commentPictureOriginalUrl(raw) || src;
    html += '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(src) + '" data-original="' + esc(original) + '" alt="">';
    count++;
  });
  return count ? '<div class="comment-pictures">' + html + '</div>' : '';
}

/* 评论点赞 / 点踩的本地状态（按 rpid 缓存，重渲染不丢失） */
var commentActionCache = {};
function getCommentActionState(item) {
  var rpid = item.getAttribute('data-rpid');
  if (commentActionCache[rpid]) return commentActionCache[rpid];
  var st = {
    liked: item.getAttribute('data-liked') === '1',
    disliked: false,
    like: Number(item.getAttribute('data-like') || 0)
  };
  commentActionCache[rpid] = st;
  return st;
}

/* 认证类型高亮：官方/机构认证浅蓝，个人认证（含视频 UP 主）金黄 */
function userVerifyClassName(user, fallbackPersonal) {
  var ov = user && user.official_verify;
  var t = ov ? Number(ov.type) : -1;
  if (t === 1) return ' verify-official';
  if (t === 0 || fallbackPersonal) return ' verify-personal';
  return '';
}

/* 大会员 / 官方认证标识（数据来自评论 member 字段） */
function renderLevelBadge(level, senior, extraClass) {
  var lv = Number(level) || 0;
  if (lv <= 0) return '';
  var tone = lv <= 2 ? 'lv-gray' : (lv <= 4 ? 'lv-orange' : 'lv-gold');
  var seniorOn = !!senior;
  return '<span class="level-badge ' + tone + (seniorOn ? ' hardcore' : '') + (extraClass ? ' ' + extraClass : '') + '" title="LV' + lv + (seniorOn ? ' · 硬核会员' : '') + '"><span class="lv-num">LV' + lv + '</span></span>';
}
function renderUserBadges(member) {
  var html = '';
  var vip = member && member.vip;
  if (vip) {
    var vipType = Number(vip.vipType) || 0;
    var vipStatus = Number(vip.vipStatus) || 0;
    if (vipStatus === 1 && vipType > 0) {
      var vipText = (vip.label && vip.label.text) || (vipType === 2 ? '年度大会员' : '大会员');
      html += '<span class="user-badge vip">' + esc(vipText) + '</span>';
    }
  }
  var ov = member && member.official_verify;
  if (ov) {
    var ovType = Number(ov.type);
    if (ovType === 0 || ovType === 1) {
      var verifyText = ovType === 1 ? '机构认证' : '个人认证';
      html += '<span class="user-badge verify" title="' + esc(ov.desc || verifyText) + '">✓ ' + verifyText + '</span>';
    }
  }
  return html;
}

function renderCommentItem(reply, opts) {
  opts = opts || {};
  var member = reply.member || {};
  var content = reply.content || {};
  var avatar = httpsUrl(member.avatar || member.face || '');
  var mid = reply.mid || member.mid || '';
  var rpid = String(reply.rpid || '');
  var rootRpid = String(opts.rootRpid || rpid);
  var loc = (reply.reply_control && reply.reply_control.location) || '';
  var owner = (opts.ownerMid != null) ? { mid: opts.ownerMid } : (state.videoData && state.videoData.owner);
  var isUp = !!(owner && owner.mid && String(mid) === String(owner.mid));
  var ownMid = (state.userInfo && state.userInfo.mid) || getCookie('DedeUserID') || '';
  var isSelf = !!(ownMid && String(mid) === String(ownMid));
  var verifyClass = userVerifyClassName(member, isUp);
  var cachedAct = commentActionCache[rpid];
  var liked = cachedAct ? cachedAct.liked : Number(reply.action) === 1;
  var disliked = cachedAct ? cachedAct.disliked : false;
  var likeCount = cachedAct ? cachedAct.like : (Number(reply.like) || 0);
  var el = document.createElement('div');
  el.className = 'comment-item' + (opts.sub ? ' sub' : '') + (isUp ? ' is-up' : '') + (isSelf ? ' is-self' : '');
  el.setAttribute('data-mid', String(mid));
  el.setAttribute('data-rpid', rpid);
  el.setAttribute('data-root-rpid', rootRpid);
  el.setAttribute('data-like', String(likeCount));
  el.setAttribute('data-liked', liked ? '1' : '0');
  var footLeft = esc(formatDate(reply.ctime));
  if (loc) footLeft += ' · ' + esc(loc);
  var msgText = content.message || '';
  var memberLevel = member.level_info ? member.level_info.current_level : 0;
  var memberSenior = Number(member.is_senior_member) === 1;
  el.innerHTML =
    '<img class="comment-avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(avatar) + '" alt="">' +
    '<div class="comment-main">' +
      '<div class="comment-user">' +
        '<span class="comment-uname' + verifyClass + '">' + esc(member.uname || '匿名用户') + '</span>' +
        renderLevelBadge(memberLevel, memberSenior) +
        renderUserBadges(member) +
        (reply._ownPinned ? '<span class="my-pin-badge">我的评论 · 置顶</span>' : '') +
      '</div>' +
      '<div class="comment-badges"><span class="comp-tag comp-tag-placeholder">成分分析中…</span></div>' +
      '<div class="comment-text"></div>' +
      renderCommentPictures(content.pictures) +
      '<div class="comment-foot">' +
        '<span class="comment-meta-left">' + footLeft + '</span>' +
        '<span class="comment-actions">' +
          '<button type="button" class="comment-act like' + (liked ? ' active' : '') + '" data-act="like" aria-label="赞">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>' +
            '<span class="act-count">' + esc(formatCount(likeCount)) + '</span>' +
          '</button>' +
          '<button type="button" class="comment-act dislike' + (disliked ? ' active' : '') + '" data-act="dislike" aria-label="踩">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z"/><path d="M17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>' +
          '</button>' +
          '<button type="button" class="comment-act reply" data-act="reply" aria-label="回复">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
            '<span>回复</span>' +
          '</button>' +
        '</span>' +
      '</div>' +
    '</div>';
  Array.prototype.forEach.call(el.querySelectorAll('.comment-avatar, .comment-uname'), function (target) {
    target.addEventListener('click', function (ev) {
      ev.stopPropagation();
      ev.preventDefault();
      if (mid) openUserProfilePage(String(mid));
    });
  });
  el._origMsg = msgText;
  el._origEmote = content.emote;
  el._translatedLang = 'zh';
  applyCommentDisplayText(el, msgText, content.emote);
  if (i18nState.lang !== 'zh') queueCommentTranslation(el);
  return el;
}
function applyCommentDisplayText(el, msgText, emoteMap) {
  if (!el) return;
  var textEl = el.querySelector('.comment-text');
  if (!textEl) return;
  var foldedMsg = truncateCommentMessage(msgText, 60);
  var fullHtml = formatCommentText(msgText, emoteMap);
  var shownHtml = foldedMsg ? formatCommentText(foldedMsg, emoteMap) : fullHtml;
  textEl.innerHTML = shownHtml;
  var row = el.querySelector('.comment-expand-row');
  if (foldedMsg) {
    if (!row) {
      row = document.createElement('div');
      row.className = 'comment-expand-row';
      row.innerHTML = '<button type="button" class="comment-expand-btn" aria-expanded="false">展开</button>';
      textEl.parentNode.insertBefore(row, textEl.nextSibling);
    }
    var btn = row.querySelector('.comment-expand-btn');
    if (btn) {
      btn.textContent = '展开';
      btn.setAttribute('aria-expanded', 'false');
      btn.onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var expanded = btn.getAttribute('aria-expanded') === 'true';
        textEl.innerHTML = expanded ? shownHtml : fullHtml;
        btn.textContent = expanded ? '展开' : '收起';
        btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      };
    }
  } else if (row) {
    row.remove();
  }
}

