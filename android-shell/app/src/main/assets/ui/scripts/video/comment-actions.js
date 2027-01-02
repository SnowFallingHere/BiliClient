/* ============ 评论操作：赞 / 踩 / 回复弹窗 ============ */
var replySheetMask = document.getElementById('replySheetMask');
var replySheetTitle = document.getElementById('replySheetTitle');
var replySheetTarget = document.getElementById('replySheetTarget');
var replySheetClose = document.getElementById('replySheetClose');
var replyInput = document.getElementById('replyInput');
var replySendBtn = document.getElementById('replySendBtn');
var replySheetTip = document.getElementById('replySheetTip');
var replyTarget = null;
var replySending = false;

async function postForm(url, params) {
  var body = new URLSearchParams();
  Object.keys(params).forEach(function (k) { body.set(k, String(params[k])); });
  var res = await fetch(url, {
    method: 'POST', credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  var json = await res.json();
  if (json.code !== 0) throw new Error((json.message || '请求失败') + ' (' + json.code + ')');
  return json.data;
}

function updateCommentActionUI(item) {
  var st = getCommentActionState(item);
  var likeBtn = item.querySelector('.comment-act.like');
  var dislikeBtn = item.querySelector('.comment-act.dislike');
  if (likeBtn) {
    likeBtn.classList.toggle('active', st.liked);
    var cnt = likeBtn.querySelector('.act-count');
    if (cnt) cnt.textContent = formatCount(st.like);
  }
  if (dislikeBtn) dislikeBtn.classList.toggle('active', st.disliked);
  item.setAttribute('data-like', String(st.like));
  item.setAttribute('data-liked', st.liked ? '1' : '0');
}

async function toggleCommentLike(item, btn) {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var oid = currentAid();
  if (!oid) return;
  var rpid = item.getAttribute('data-rpid');
  var st = getCommentActionState(item);
  var next = !st.liked;
  btn.disabled = true;
  try {
    if (next && st.disliked) {
      try {
        await postForm('https://api.bilibili.com/x/v2/reply/hate', {
          oid: oid, type: 1, rpid: rpid, action: 0, csrf: csrf
        });
      } catch (e) {}
      st.disliked = false;
    }
    await postForm('https://api.bilibili.com/x/v2/reply/action', {
      oid: oid, type: 1, rpid: rpid, action: next ? 1 : 0, csrf: csrf
    });
    st.liked = next;
    st.like = Math.max(0, st.like + (next ? 1 : -1));
    updateCommentActionUI(item);
  } catch (e) {
    showToast((next ? '点赞' : '取消点赞') + '失败：' + (e.message || e));
  } finally {
    btn.disabled = false;
  }
}

async function toggleCommentDislike(item, btn) {
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再操作'); return; }
  var oid = currentAid();
  if (!oid) return;
  var rpid = item.getAttribute('data-rpid');
  var st = getCommentActionState(item);
  var next = !st.disliked;
  btn.disabled = true;
  try {
    if (next && st.liked) {
      try {
        await postForm('https://api.bilibili.com/x/v2/reply/action', {
          oid: oid, type: 1, rpid: rpid, action: 0, csrf: csrf
        });
      } catch (e) {}
      st.liked = false;
      st.like = Math.max(0, st.like - 1);
    }
    await postForm('https://api.bilibili.com/x/v2/reply/hate', {
      oid: oid, type: 1, rpid: rpid, action: next ? 1 : 0, csrf: csrf
    });
    st.disliked = next;
    updateCommentActionUI(item);
  } catch (e) {
    showToast((next ? '点踩' : '取消点踩') + '失败：' + (e.message || e));
  } finally {
    btn.disabled = false;
  }
}

function openReplySheet(item) {
  var rpid = item.getAttribute('data-rpid');
  var rootRpid = item.getAttribute('data-root-rpid') || rpid;
  var unameEl = item.querySelector('.comment-uname');
  var textEl = item.querySelector('.comment-text');
  var uname = unameEl ? unameEl.textContent : '';
  replyTarget = { rpid: rpid, rootRpid: rootRpid, uname: uname };
  replySheetTitle.textContent = '回复 @' + (uname || '匿名用户');
  replySheetTarget.textContent = textEl ? textEl.textContent.slice(0, 80) : '';
  replySheetTarget.hidden = !replySheetTarget.textContent;
  replyInput.value = '';
  replyInput.disabled = false;
  replySendBtn.disabled = false;
  replySendBtn.textContent = '发送';
  replySheetTip.textContent = '';
  replySheetMask.hidden = false;
  void replySheetMask.offsetWidth;
  replySheetMask.classList.add('show');
  setTimeout(function () { try { replyInput.focus(); } catch (e) {} }, 240);
}

function closeReplySheet() {
  if (!replySheetMask || replySheetMask.hidden) return false;
  replySheetMask.classList.remove('show');
  setTimeout(function () {
    if (!replySheetMask.classList.contains('show')) replySheetMask.hidden = true;
  }, 240);
  try { replyInput.blur(); } catch (e) {}
  return true;
}

function refreshRepliesAfterReply(rootRpid) {
  rootRpid = String(rootRpid);
  var oid = currentAid();
  if (!oid) return;
  if (state.detailOpen && String(detailRootRpid) === rootRpid) {
    clearReplyCacheForRoot(oid, rootRpid);
    renderDetailReplies();
    ensureDetailRepliesLoaded(rootRpid);
    return;
  }
  var listEl = state.flowCommentCtx && flowCommentListEl ? flowCommentListEl : commentList;
  var box = listEl.querySelector('.comment-replies[data-root="' + rootRpid + '"]');
  if (!box) {
    var rootItem = listEl.querySelector('.comment-item[data-root-rpid="' + rootRpid + '"]');
    if (rootItem && rootItem.parentNode) {
      box = document.createElement('div');
      box.className = 'comment-replies';
      box.setAttribute('data-root', rootRpid);
      rootItem.parentNode.insertBefore(box, rootItem.nextSibling);
    }
  }
  if (!box) return;
  clearReplyCacheForRoot(oid, rootRpid);
  box.dataset.loaded = '';
  delete box.dataset.loading;
  box.innerHTML = '<div class="reply-loading"><span class="spinner"></span> 展开回复…</div>';
  loadRootReplies(box, 0);
}

async function sendReply() {
  if (replySending || !replyTarget) return;
  var msg = replyInput.value.trim();
  if (!msg) { replySheetTip.textContent = '请输入回复内容'; return; }
  var csrf = getCookie('bili_jct');
  if (!csrf) {
    replySheetTip.textContent = '请先登录后再回复';
    showToast('请先登录后再回复');
    return;
  }
  var replyOid = currentAid();
  if (!replyOid) {
    replySheetTip.textContent = '视频信息缺失';
    return;
  }
  replySending = true;
  replySendBtn.disabled = true;
  replySendBtn.textContent = '发送中…';
  replySheetTip.textContent = '';
  var target = replyTarget;
  try {
    var addRes = await postForm('https://api.bilibili.com/x/v2/reply/add', {
      oid: replyOid,
      type: 1,
      root: target.rootRpid,
      parent: target.rpid,
      message: msg,
      plat: 1,
      csrf: csrf
    });
    if (typeof activityRecordOwnReply === 'function') {
      var ctx = typeof activityContextVideo === 'function' ? activityContextVideo() : {};
      var rpid = addRes && (addRes.rpid || addRes.rpid_str || (addRes.reply && (addRes.reply.rpid || addRes.reply.rpid_str)));
      if (rpid) {
        activityRecordOwnReply({
          rpid: String(rpid),
          root: target.rootRpid,
          parent: target.rpid,
          targetName: target.uname,
          bvid: ctx.bvid || '',
          aid: replyOid,
          message: msg,
          videoTitle: ctx.title || '',
          cover: ctx.pic || '',
          ctime: Math.floor(Date.now() / 1000)
        });
      }
    }
    replySending = false;
    replyInput.value = '';
    closeReplySheet();
    showToast('回复已发送');
    refreshRepliesAfterReply(target.rootRpid);
  } catch (e) {
    replySending = false;
    replySendBtn.disabled = false;
    replySendBtn.textContent = '发送';
    var errMsg = e.message || String(e);
    replySheetTip.textContent = '发送失败：' + errMsg;
    showToast('回复失败：' + errMsg);
  }
}

function handleCommentActClick(e) {
  var btn = e.target && e.target.closest ? e.target.closest('.comment-act') : null;
  if (!btn) return;
  e.stopPropagation();
  e.preventDefault();
  var item = btn.closest('.comment-item');
  if (!item) return;
  var act = btn.getAttribute('data-act');
  if (act === 'reply') openReplySheet(item);
  else if (act === 'like') toggleCommentLike(item, btn);
  else if (act === 'dislike') toggleCommentDislike(item, btn);
}
document.addEventListener('click', handleCommentActClick, true);
replySheetClose.addEventListener('click', function () { closeReplySheet(); });
replySheetMask.addEventListener('click', function (e) { if (e.target === replySheetMask) closeReplySheet(); });
replySendBtn.addEventListener('click', sendReply);
replyInput.addEventListener('input', function () {
  if (replySheetTip.textContent) replySheetTip.textContent = '';
});
replyInput.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { e.preventDefault(); closeReplySheet(); }
});

