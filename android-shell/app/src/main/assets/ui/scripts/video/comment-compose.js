/* ============ 评论区发表评论：悬浮入口 + 编辑面板（官方免费表情 / 图片上传） ============ */
var COMMENT_EMOJI_IDS = [1, 53, 2, 3];
var commentComposeMask = document.getElementById('commentComposeMask');
var commentComposeCloseBtn = document.getElementById('commentComposeClose');
var commentComposeInput = document.getElementById('commentComposeInput');
var commentComposeImagesEl = document.getElementById('commentComposeImages');
var commentComposeTip = document.getElementById('commentComposeTip');
var commentComposeSendBtn = document.getElementById('commentComposeSend');
var commentEmojiBtn = document.getElementById('commentEmojiBtn');
var commentImageBtn = document.getElementById('commentImageBtn');
var commentImageInput = document.getElementById('commentImageInput');
var commentEmojiPanel = document.getElementById('commentEmojiPanel');
var commentEmojiTabs = document.getElementById('commentEmojiTabs');
var commentEmojiGrid = document.getElementById('commentEmojiGrid');
var commentComposeBar = document.getElementById('commentComposerBar');
var commentComposerTrigger = document.getElementById('commentComposerTrigger');
var commentComposeSending = false;
var commentComposeImageFile = null;
var commentComposeImageUrl = '';
var commentComposerCollapseTimer = 0;
var commentEmojiCache = { loaded: false, loading: false, packages: [], error: '' };
var commentEmojiActivePkg = 0;

function commentComposerContext() {
  if (state.detailOpen) return 'detail';
  if (typeof flowState !== 'undefined' && flowState.open && typeof flowCommentMaskEl !== 'undefined' && flowCommentMaskEl &&
      !flowCommentMaskEl.hidden && flowCommentMaskEl.classList.contains('show')) return 'flow';
  if (state.overlayOpen && typeof panelComments !== 'undefined' && panelComments && !panelComments.hidden &&
      !(typeof searchState !== 'undefined' && searchState.visible)) return 'video';
  return '';
}
function expandCommentComposer() {
  if (commentComposerCollapseTimer) {
    clearTimeout(commentComposerCollapseTimer);
    commentComposerCollapseTimer = 0;
  }
  if (commentComposeBar) commentComposeBar.classList.remove('collapsed');
}
function collapseCommentComposer() {
  if (!commentComposeBar || commentComposeBar.hidden) return;
  commentComposeBar.classList.add('collapsed');
}
function updateCommentComposerBar() {
  if (!commentComposeBar) return;
  var ctx = commentComposerContext();
  if (!ctx) {
    commentComposeBar.hidden = true;
    commentComposeBar.classList.remove('collapsed');
    commentComposeBar.removeAttribute('data-ctx');
    return;
  }
  if (commentComposeBar.getAttribute('data-ctx') !== ctx) {
    commentComposeBar.setAttribute('data-ctx', ctx);
    expandCommentComposer();
  }
  commentComposeBar.style.zIndex = ctx === 'detail' ? '312' : (ctx === 'flow' ? '290' : '106');
  commentComposeBar.hidden = false;
}
function noteCommentComposerScroll() {
  if (!commentComposerContext()) return;
  collapseCommentComposer();
  if (commentComposerCollapseTimer) clearTimeout(commentComposerCollapseTimer);
  commentComposerCollapseTimer = setTimeout(function () {
    commentComposerCollapseTimer = 0;
    if (commentComposerContext()) expandCommentComposer();
  }, 600);
}
function bindComposerScroll(el) {
  if (!el || el.__ccScrollBound) return;
  el.__ccScrollBound = true;
  el.addEventListener('scroll', noteCommentComposerScroll, { passive: true });
}
bindComposerScroll(typeof overlayScroll !== 'undefined' ? overlayScroll : null);
bindComposerScroll(typeof detailScroll !== 'undefined' ? detailScroll : null);
bindComposerScroll(typeof flowCommentScrollEl !== 'undefined' ? flowCommentScrollEl : null);

function updateCommentComposeImageUI() {
  if (!commentComposeImagesEl) return;
  if (!commentComposeImageUrl) {
    commentComposeImagesEl.hidden = true;
    commentComposeImagesEl.innerHTML = '';
    return;
  }
  commentComposeImagesEl.hidden = false;
  commentComposeImagesEl.innerHTML = '<div class="cc-image-item">' +
    '<img src="' + esc(commentComposeImageUrl) + '" alt="已选图片">' +
    '<button type="button" class="cc-image-remove" id="commentImageRemove" aria-label="移除图片">×</button>' +
  '</div>';
}
function clearCommentComposeImage() {
  commentComposeImageFile = null;
  if (commentComposeImageUrl) {
    try { URL.revokeObjectURL(commentComposeImageUrl); } catch (e) {}
    commentComposeImageUrl = '';
  }
  if (commentImageInput) commentImageInput.value = '';
  updateCommentComposeImageUI();
}
function renderCommentEmojiPanel() {
  if (!commentEmojiPanel || commentEmojiPanel.hidden) return;
  var cache = commentEmojiCache;
  if (cache.loading && !cache.loaded) {
    if (commentEmojiTabs) commentEmojiTabs.innerHTML = '';
    if (commentEmojiGrid) commentEmojiGrid.innerHTML = '<div class="comment-emoji-empty">表情加载中…</div>';
    return;
  }
  if (cache.error && !cache.loaded) {
    if (commentEmojiTabs) commentEmojiTabs.innerHTML = '';
    if (commentEmojiGrid) commentEmojiGrid.innerHTML = '<div class="comment-emoji-empty">' + esc(cache.error) + '</div>';
    return;
  }
  var pkgs = cache.packages || [];
  if (!pkgs.length) {
    if (commentEmojiTabs) commentEmojiTabs.innerHTML = '';
    if (commentEmojiGrid) commentEmojiGrid.innerHTML = '<div class="comment-emoji-empty">' + esc(cache.error || '暂无可用表情') + '</div>';
    return;
  }
  if (commentEmojiActivePkg < 0 || commentEmojiActivePkg >= pkgs.length) commentEmojiActivePkg = 0;
  if (commentEmojiTabs) {
    commentEmojiTabs.innerHTML = pkgs.map(function (p, idx) {
      return '<button type="button" class="comment-emoji-tab' + (idx === commentEmojiActivePkg ? ' active' : '') + '" data-emoji-pkg="' + idx + '">' + esc(p.text) + '</button>';
    }).join('');
  }
  if (commentEmojiGrid) {
    var emotes = pkgs[commentEmojiActivePkg].emotes || [];
    commentEmojiGrid.innerHTML = emotes.map(function (em, idx) {
      return '<button type="button" class="comment-emoji-item" data-emoji-idx="' + idx + '" aria-label="' + esc(em.text) + '">' +
        '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(em.url) + '" alt="' + esc(em.text) + '">' +
      '</button>';
    }).join('');
  }
}
async function loadCommentEmojis() {
  var cache = commentEmojiCache;
  if (cache.loaded || cache.loading) return;
  cache.loading = true;
  cache.error = '';
  renderCommentEmojiPanel();
  try {
    var data = await apiGet('https://api.bilibili.com/x/emote/package', {
      business: 'reply',
      ids: COMMENT_EMOJI_IDS.join(',')
    }, { timeoutMs: 10000 });
    var list = (data && data.packages) || [];
    var byId = {};
    list.forEach(function (p) { if (p && p.id != null) byId[String(p.id)] = p; });
    var pkgs = [];
    COMMENT_EMOJI_IDS.forEach(function (id) {
      var p = byId[String(id)];
      if (!p || !p.emote || !p.emote.length) return;
      var emotes = [];
      p.emote.forEach(function (em) {
        if (!em || !em.text || !em.url) return;
        emotes.push({ text: String(em.text), url: httpsUrl(String(em.url)) });
      });
      if (emotes.length) pkgs.push({ id: p.id, text: p.text || '表情', emotes: emotes });
    });
    cache.packages = pkgs;
    cache.loaded = true;
    cache.loading = false;
    cache.error = pkgs.length ? '' : '暂无可用表情';
  } catch (e) {
    cache.loading = false;
    cache.loaded = false;
    cache.error = '表情加载失败：' + ((e && e.message) || '网络错误');
  }
  renderCommentEmojiPanel();
}
function insertCommentEmoji(text) {
  if (!commentComposeInput || !text) return;
  var ta = commentComposeInput;
  var start = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
  var end = ta.selectionEnd != null ? ta.selectionEnd : start;
  var next = ta.value.slice(0, start) + text + ta.value.slice(end);
  if (next.length > 1000) {
    if (commentComposeTip) commentComposeTip.textContent = '评论最多 1000 字';
    return;
  }
  ta.value = next;
  var pos = start + text.length;
  try { ta.focus(); ta.setSelectionRange(pos, pos); } catch (e) {}
  if (commentComposeTip) commentComposeTip.textContent = '';
}
function openCommentCompose() {
  if (!commentComposeMask) return;
  if (!currentAid()) {
    showToast('视频信息尚未加载完成');
    return;
  }
  commentComposeMask.hidden = false;
  void commentComposeMask.offsetWidth;
  commentComposeMask.classList.add('show');
  if (commentComposeTip) commentComposeTip.textContent = '';
  if (commentComposeSendBtn) {
    commentComposeSendBtn.disabled = false;
    commentComposeSendBtn.textContent = '发送';
  }
  if (commentEmojiPanel) commentEmojiPanel.hidden = true;
  if (commentEmojiBtn) commentEmojiBtn.classList.remove('active');
  updateCommentComposeImageUI();
  setTimeout(function () { try { commentComposeInput.focus(); } catch (e) {} }, 240);
}
function closeCommentCompose() {
  if (!commentComposeMask || commentComposeMask.hidden) return false;
  commentComposeMask.classList.remove('show');
  setTimeout(function () {
    if (commentComposeMask && !commentComposeMask.classList.contains('show')) commentComposeMask.hidden = true;
  }, 240);
  if (commentEmojiPanel) commentEmojiPanel.hidden = true;
  if (commentEmojiBtn) commentEmojiBtn.classList.remove('active');
  try { commentComposeInput.blur(); } catch (e) {}
  return true;
}
async function uploadCommentPicture(file, csrf) {
  var fd = new FormData();
  fd.append('file_up', file, file.name || ('comment-' + Date.now() + '.jpg'));
  fd.append('biz', 'new_dyn');
  fd.append('category', 'daily');
  fd.append('csrf', csrf);
  var res;
  try {
    res = await fetch('https://api.bilibili.com/x/dynamic/feed/draw/upload_bfs', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      body: fd
    });
  } catch (e) {
    throw new Error('图片上传网络错误');
  }
  if (!res.ok) throw new Error('图片上传失败 HTTP ' + res.status);
  var json = await res.json();
  if (json.code !== 0) throw new Error((json.message || '图片上传失败') + ' (' + json.code + ')');
  if (!json.data || !json.data.image_url) throw new Error('图片上传返回异常');
  return json.data;
}
function refreshCommentsAfterTopLevelPost() {
  var aid = currentAid();
  if (!aid) return;
  try {
    if (typeof commentMemoryPrefetch !== 'undefined' && commentMemoryPrefetch) delete commentMemoryPrefetch[String(aid)];
  } catch (e) {}
  if (typeof flowState !== 'undefined' && flowState.open && state.flowCommentCtx) {
    if (state.detailOpen) closeCommentDetail(true);
    if (typeof commentQueueReset === 'function') commentQueueReset();
    var item = typeof flowCurrentItem === 'function' ? flowCurrentItem() : null;
    if (item && typeof openFlowComments === 'function') openFlowComments(item);
    updateCommentComposerBar();
    return;
  }
  if (state.detailOpen) closeCommentDetail(true);
  if (typeof commentQueueReset === 'function') commentQueueReset();
  if (state.overlayOpen && typeof fetchComments === 'function') fetchComments(aid, state.loadToken, 1);
  updateCommentComposerBar();
}
async function sendTopLevelComment() {
  if (commentComposeSending) return;
  var msg = commentComposeInput ? commentComposeInput.value.trim() : '';
  if (!msg) {
    if (commentComposeTip) commentComposeTip.textContent = commentComposeImageFile ? '请填写评论内容（暂不支持纯图片）' : '请输入评论内容';
    return;
  }
  var csrf = getCookie('bili_jct');
  if (!csrf) {
    if (commentComposeTip) commentComposeTip.textContent = '请先登录后再评论';
    showToast('请先登录后再评论');
    return;
  }
  var oid = currentAid();
  if (!oid) {
    if (commentComposeTip) commentComposeTip.textContent = '视频信息缺失';
    return;
  }
  commentComposeSending = true;
  if (commentComposeSendBtn) {
    commentComposeSendBtn.disabled = true;
    commentComposeSendBtn.textContent = commentComposeImageFile ? '上传中…' : '发送中…';
  }
  if (commentComposeTip) commentComposeTip.textContent = '';
  try {
    var pictures = [];
    if (commentComposeImageFile) {
      var up = await uploadCommentPicture(commentComposeImageFile, csrf);
      pictures.push({
        img_src: up.image_url,
        img_width: Number(up.image_width) || 0,
        img_height: Number(up.image_height) || 0,
        img_size: Number(up.img_size) || 0,
        ai_gen_pic: Number(up.ai_gen_pic) || 0
      });
      if (commentComposeSendBtn) commentComposeSendBtn.textContent = '发送中…';
    }
    var params = { oid: oid, type: 1, message: msg, plat: 1, csrf: csrf };
    if (pictures.length) params.pictures = JSON.stringify(pictures);
    var addRes = await postForm('https://api.bilibili.com/x/v2/reply/add', params);
    if (typeof activityRecordOwnComment === 'function') {
      var vctx = typeof activityContextVideo === 'function' ? activityContextVideo() : {};
      var newRpid = addRes && (addRes.rpid || addRes.rpid_str || (addRes.reply && (addRes.reply.rpid || addRes.reply.rpid_str)));
      if (newRpid) {
        activityRecordOwnComment({
          rpid: String(newRpid),
          bvid: vctx.bvid || '',
          aid: oid,
          message: msg,
          pictures: pictures,
          videoTitle: vctx.title || '',
          cover: vctx.pic || '',
          ctime: Math.floor(Date.now() / 1000)
        });
      }
    }
    commentComposeSending = false;
    if (commentComposeInput) commentComposeInput.value = '';
    clearCommentComposeImage();
    if (commentComposeTip) commentComposeTip.textContent = '';
    if (commentComposeSendBtn) {
      commentComposeSendBtn.disabled = false;
      commentComposeSendBtn.textContent = '发送';
    }
    closeCommentCompose();
    showToast('评论已发送');
    refreshCommentsAfterTopLevelPost();
  } catch (e) {
    commentComposeSending = false;
    var errMsg = (e && e.message) || String(e);
    if (commentComposeSendBtn) {
      commentComposeSendBtn.disabled = false;
      commentComposeSendBtn.textContent = '发送';
    }
    if (commentComposeTip) commentComposeTip.textContent = '发送失败：' + errMsg;
    showToast('评论失败：' + errMsg);
  }
}

if (commentComposerTrigger) commentComposerTrigger.addEventListener('click', function (e) {
  e.stopPropagation();
  openCommentCompose();
});
if (commentComposeCloseBtn) commentComposeCloseBtn.addEventListener('click', function () { closeCommentCompose(); });
if (commentComposeMask) commentComposeMask.addEventListener('click', function (e) {
  if (e.target === commentComposeMask) closeCommentCompose();
});
if (commentComposeSendBtn) commentComposeSendBtn.addEventListener('click', sendTopLevelComment);
if (commentComposeInput) commentComposeInput.addEventListener('input', function () {
  if (commentComposeTip && commentComposeTip.textContent) commentComposeTip.textContent = '';
});
if (commentComposeInput) commentComposeInput.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { e.preventDefault(); closeCommentCompose(); }
});
if (commentEmojiBtn) commentEmojiBtn.addEventListener('click', function () {
  if (!commentEmojiPanel) return;
  var show = commentEmojiPanel.hidden;
  commentEmojiPanel.hidden = !show;
  commentEmojiBtn.classList.toggle('active', show);
  if (show) {
    renderCommentEmojiPanel();
    if (!commentEmojiCache.loaded) loadCommentEmojis();
  }
});
if (commentEmojiTabs) commentEmojiTabs.addEventListener('click', function (e) {
  var btn = e.target && e.target.closest ? e.target.closest('[data-emoji-pkg]') : null;
  if (!btn) return;
  commentEmojiActivePkg = Number(btn.getAttribute('data-emoji-pkg')) || 0;
  renderCommentEmojiPanel();
});
if (commentEmojiGrid) commentEmojiGrid.addEventListener('click', function (e) {
  var btn = e.target && e.target.closest ? e.target.closest('.comment-emoji-item') : null;
  if (!btn) return;
  var pkgs = commentEmojiCache.packages || [];
  var pkg = pkgs[commentEmojiActivePkg];
  var idx = Number(btn.getAttribute('data-emoji-idx'));
  if (!pkg || !pkg.emotes || !pkg.emotes[idx]) return;
  insertCommentEmoji(pkg.emotes[idx].text);
});
if (commentImageBtn && commentImageInput) {
  commentImageBtn.addEventListener('click', function () { commentImageInput.click(); });
  commentImageInput.addEventListener('change', function () {
    var file = commentImageInput.files && commentImageInput.files[0];
    if (!file) return;
    if (!/^image\//i.test(file.type || '')) {
      if (commentComposeTip) commentComposeTip.textContent = '请选择图片文件';
      commentImageInput.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      if (commentComposeTip) commentComposeTip.textContent = '图片过大（最多 10MB）';
      commentImageInput.value = '';
      return;
    }
    clearCommentComposeImage();
    commentComposeImageFile = file;
    try { commentComposeImageUrl = URL.createObjectURL(file); } catch (e) { commentComposeImageUrl = ''; }
    updateCommentComposeImageUI();
    if (commentComposeTip) commentComposeTip.textContent = '';
    commentImageInput.value = '';
  });
}
if (commentComposeImagesEl) commentComposeImagesEl.addEventListener('click', function (e) {
  var btn = e.target && e.target.closest ? e.target.closest('#commentImageRemove') : null;
  if (!btn) return;
  e.preventDefault();
  clearCommentComposeImage();
  if (commentComposeTip) commentComposeTip.textContent = '';
});
updateCommentComposerBar();
