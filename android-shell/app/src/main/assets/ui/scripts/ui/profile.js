/* ============ 个人主页：历史 / 稍后再看 / 收藏夹 / 关注 ============ */
function profileDefaultState(uid) {
  return {
    uid: String(uid || ''),
    tab: 'history',
    history: { loaded: false, loading: false, items: [], cursor: null, hasMore: true, error: '' },
    toview: { loaded: false, loading: false, items: [], error: '' },
    favFolders: { loaded: false, loading: false, items: [], error: '' },
    favCurrent: null,
    favMedia: { fid: null, loaded: false, loading: false, items: [], page: 0, hasMore: false, total: 0, error: '' },
    followings: { loaded: false, loading: false, items: [], page: 0, hasMore: true, total: 0, error: '' }
  };
}
var profileState = profileDefaultState('');
function profileSpinnerHtml(text) {
  return '<div class="p-loading"><span class="spinner"></span><span>' + esc(text || '加载中…') + '</span></div>';
}
function profileEmptyHtml(text) {
  return '<div class="p-empty">' + esc(text || '暂无内容') + '</div>';
}
function profileVideoItemHtml(it) {
  var progressPct = 0;
  if (it.progress > 0 && it.duration > 0) progressPct = Math.min(100, Math.round(it.progress / it.duration * 100));
  return '<div class="p-item" data-bvid="' + esc(it.bvid) + '">' +
    '<div class="p-thumb"><img loading="lazy" referrerpolicy="no-referrer" src="' + esc(it.pic) + '" alt="">' +
      '<span class="duration">' + esc(formatDuration(it.duration)) + '</span>' +
      (progressPct > 0 ? '<span class="p-progress" style="width:' + progressPct + '%"></span>' : '') +
    '</div>' +
    '<div class="p-info"><div class="p-title">' + esc(it.title) + '</div>' +
      '<div class="p-meta">' +
        (it.author ? '<span class="p-up">UP · ' + esc(it.author) + '</span>' : '') +
        (it.play != null ? '<span>▶ ' + esc(formatCount(it.play)) + '</span>' : '') +
        (it.dm != null ? '<span>弹 ' + esc(formatCount(it.dm)) + '</span>' : '') +
        (it.extra ? '<span>' + esc(it.extra) + '</span>' : '') +
      '</div>' +
    '</div>' +
  '</div>';
}
function renderHistoryPanel(panel) {
  var st = profileState.history;
  if (st.loading && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileSpinnerHtml('历史记录加载中…') + '</div>'; return; }
  if (st.error && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('历史记录加载失败：' + st.error) + '</div>'; return; }
  if (!st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('暂无观看历史') + '</div>'; return; }
  var html = '<div class="p-list-card"><div class="p-list-head"><span>历史记录</span><span class="p-muted">已加载 ' + st.items.length + ' 条</span></div>';
  html += st.items.map(profileVideoItemHtml).join('');
  if (st.hasMore) html += '<button type="button" class="p-loadmore" data-pmore="history">' + (st.loading ? '加载中…' : '加载更多') + '</button>';
  html += '</div>';
  panel.innerHTML = html;
}
function renderToviewPanel(panel) {
  var st = profileState.toview;
  if (st.loading && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileSpinnerHtml('稍后再看加载中…') + '</div>'; return; }
  if (st.error && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('稍后再看加载失败：' + st.error) + '</div>'; return; }
  if (!st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('稍后再看是空的') + '</div>'; return; }
  var html = '<div class="p-list-card"><div class="p-list-head"><span>稍后再看</span><span class="p-muted">' + st.items.length + ' 个视频</span></div>';
  html += st.items.map(profileVideoItemHtml).join('') + '</div>';
  panel.innerHTML = html;
}
function renderFavPanel(panel) {
  if (profileState.favCurrent) {
    var fm = profileState.favMedia;
    var head = '<div class="p-list-head"><button type="button" class="p-back" data-pbackfav="1" aria-label="返回收藏夹">‹</button><span>' + esc(profileState.favCurrent.title || '收藏夹') + '</span><span class="p-muted">共 ' + formatCount(fm.total || fm.items.length) + ' 条</span></div>';
    if (fm.loading && !fm.items.length) { panel.innerHTML = '<div class="p-list-card">' + head + profileSpinnerHtml('收藏内容加载中…') + '</div>'; return; }
    if (fm.error && !fm.items.length) { panel.innerHTML = '<div class="p-list-card">' + head + profileEmptyHtml('收藏内容加载失败：' + fm.error) + '</div>'; return; }
    if (!fm.items.length) { panel.innerHTML = '<div class="p-list-card">' + head + profileEmptyHtml('收藏夹是空的') + '</div>'; return; }
    var html = '<div class="p-list-card">' + head + fm.items.map(profileVideoItemHtml).join('');
    if (fm.hasMore) html += '<button type="button" class="p-loadmore" data-pmore="fav">' + (fm.loading ? '加载中…' : '加载更多') + '</button>';
    html += '</div>';
    panel.innerHTML = html;
    return;
  }
  var st = profileState.favFolders;
  if (st.loading && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileSpinnerHtml('收藏夹加载中…') + '</div>'; return; }
  if (st.error && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('收藏夹加载失败：' + st.error) + '</div>'; return; }
  if (!st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('暂无收藏夹') + '</div>'; return; }
  var fh = '<div class="p-list-card"><div class="p-list-head"><span>我的收藏夹</span><span class="p-muted">' + st.items.length + ' 个</span></div>';
  st.items.forEach(function (f) {
    var fid = f.id != null ? f.id : f.fid;
    fh += '<div class="p-folder-item" data-fid="' + esc(String(fid)) + '" data-ftitle="' + esc(f.title || '') + '">' +
      (f.cover ? '<img class="p-folder-cover" loading="lazy" referrerpolicy="no-referrer" src="' + esc(httpsUrl(f.cover)) + '" alt="">' : '<div class="p-folder-cover"></div>') +
      '<div class="p-folder-title">' + esc(f.title || '未命名收藏夹') + '</div>' +
      '<div class="p-folder-count">' + esc(formatCount(f.media_count || 0)) + ' 个</div></div>';
  });
  fh += '</div>';
  panel.innerHTML = fh;
}
function renderFollowingsPanel(panel) {
  var st = profileState.followings;
  if (st.loading && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileSpinnerHtml('关注列表加载中…') + '</div>'; return; }
  if (st.error && !st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('关注列表加载失败：' + st.error) + '</div>'; return; }
  if (!st.items.length) { panel.innerHTML = '<div class="p-list-card">' + profileEmptyHtml('暂无关注') + '</div>'; return; }
  var html = '<div class="p-list-card"><div class="p-list-head"><span>关注</span><span class="p-muted">共 ' + formatCount(st.total || st.items.length) + ' 人</span></div>';
  st.items.forEach(function (u) {
    var badges = '';
    var vip = u.vip;
    if (vip && Number(vip.vipStatus) === 1 && Number(vip.vipType) > 0) {
      var vt = (vip.label && vip.label.text) || (Number(vip.vipType) === 2 ? '年度大会员' : '大会员');
      badges += '<span class="p-follow-badge">' + esc(vt) + '</span>';
    }
    var ov = u.official_verify;
    if (ov && (Number(ov.type) === 0 || Number(ov.type) === 1)) {
      badges += '<span class="p-follow-badge">' + (Number(ov.type) === 1 ? '机构认证' : '个人认证') + '</span>';
    }
    html += '<div class="p-follow-item" data-follow-mid="' + esc(u.mid || '') + '" role="button" tabindex="0">' +
      '<img class="p-follow-avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + esc(httpsUrl(u.face || '')) + '" alt="">' +
      '<div class="p-follow-main"><div class="p-follow-name"><span class="p-follow-uname' + userVerifyClassName(u, false) + '">' + esc(u.uname || '') + '</span>' + badges + '</div>' +
      '<div class="p-follow-sign">' + esc(u.sign || '这个人很懒，什么都没写') + '</div></div></div>';
  });
  if (st.hasMore) html += '<button type="button" class="p-loadmore" data-pmore="follow">' + (st.loading ? '加载中…' : '加载更多') + '</button>';
  html += '</div>';
  panel.innerHTML = html;
}
function renderProfilePanel() {
  var panel = document.getElementById('profilePanel');
  if (!panel) return;
  Array.prototype.forEach.call(profileContent.querySelectorAll('.profile-tab'), function (b) {
    b.classList.toggle('active', b.getAttribute('data-ptab') === profileState.tab);
  });
  if (profileState.tab === 'history') {
    renderHistoryPanel(panel);
    if (!profileState.history.loaded && !profileState.history.loading) loadProfileHistory(false);
    return;
  }
  if (profileState.tab === 'toview') {
    renderToviewPanel(panel);
    if (!profileState.toview.loaded && !profileState.toview.loading) loadProfileToview();
    return;
  }
  if (profileState.tab === 'fav') {
    renderFavPanel(panel);
    if (profileState.favCurrent) {
      if (!profileState.favMedia.loaded && !profileState.favMedia.loading) loadProfileFavMedia(false);
    } else if (!profileState.favFolders.loaded && !profileState.favFolders.loading) {
      loadProfileFavFolders();
    }
    return;
  }
  if (profileState.tab === 'follow') {
    renderFollowingsPanel(panel);
    if (!profileState.followings.loaded && !profileState.followings.loading) loadProfileFollowings(false);
    return;
  }
  if (profileState.tab === 'msg') {
    if (typeof renderActivityMessagePanel === 'function') renderActivityMessagePanel(panel);
    if (typeof runActivityCheck === 'function') runActivityCheck(false);
    return;
  }
}
async function loadProfileHistory(more) {
  var st = profileState.history;
  if (st.loading) return;
  if (more && !st.hasMore) return;
  st.loading = true;
  st.error = '';
  if (profileState.tab === 'history') renderProfilePanel();
  try {
    var params = { business: 'archive', ps: 20 };
    if (more && st.cursor) {
      params.max = st.cursor.max != null ? st.cursor.max : 0;
      params.view_at = st.cursor.view_at != null ? st.cursor.view_at : 0;
    } else {
      params.max = 0;
      params.view_at = 0;
    }
    var json = await fetchJson('https://api.bilibili.com/x/web-interface/history/cursor', params, false, { timeoutMs: 15000 });
    var data = json.data || {};
    var list = (data.list || []).filter(function (it) {
      return it && it.history && it.history.bvid && (!it.history.business || it.history.business === 'archive');
    }).map(function (it) {
      var h = it.history || {};
      return {
        bvid: h.bvid, cid: h.cid || it.cid || 0,
        title: it.title || '', pic: httpsUrl(it.cover || it.pic || ''),
        author: it.author_name || '', duration: Number(it.duration) || 0,
        progress: Number(it.progress) || 0,
        extra: it.view_at ? formatDate(it.view_at) + ' 观看' : ''
      };
    });
    if (more) st.items = st.items.concat(list); else st.items = list;
    st.cursor = data.cursor || null;
    var total = data.cursor && data.cursor.count != null ? Number(data.cursor.count) : null;
    st.hasMore = list.length >= 20 && (total == null || st.items.length < total);
    st.loaded = true;
  } catch (e) {
    if (!more) st.items = [];
    st.error = e.message || '加载失败';
  }
  st.loading = false;
  if (profileState.tab === 'history') renderProfilePanel();
}
async function loadProfileToview() {
  var st = profileState.toview;
  if (st.loading || st.loaded) return;
  st.loading = true;
  st.error = '';
  if (profileState.tab === 'toview') renderProfilePanel();
  try {
    var json = await fetchJson('https://api.bilibili.com/x/v2/history/toview', null, false, { timeoutMs: 15000 });
    var data = json.data || {};
    st.items = (data.list || []).map(function (it) {
      return {
        bvid: it.bvid || '', title: it.title || '',
        pic: httpsUrl(it.pic || ''),
        author: (it.owner && it.owner.name) || (it.upper && it.upper.name) || '',
        duration: Number(it.duration) || 0,
        play: it.stat ? it.stat.view : null,
        dm: it.stat ? it.stat.danmaku : null,
        progress: Number(it.progress) || 0,
        extra: Number(it.progress) > 0 ? '看到 ' + formatDuration(it.progress) : ''
      };
    }).filter(function (x) { return x.bvid; });
    st.loaded = true;
  } catch (e) {
    st.error = e.message || '加载失败';
  }
  st.loading = false;
  if (profileState.tab === 'toview') renderProfilePanel();
}
async function loadProfileFavFolders() {
  var st = profileState.favFolders;
  if (st.loading || st.loaded) return;
  st.loading = true;
  st.error = '';
  if (profileState.tab === 'fav') renderProfilePanel();
  try {
    var json = await fetchJson('https://api.bilibili.com/x/v3/fav/folder/created/list-all', { up_mid: profileState.uid }, false, { timeoutMs: 15000 });
    var data = json.data || {};
    st.items = data.list || [];
    st.loaded = true;
  } catch (e) {
    st.error = e.message || '加载失败';
  }
  st.loading = false;
  if (profileState.tab === 'fav') renderProfilePanel();
}
async function loadProfileFavMedia(more) {
  var folder = profileState.favCurrent;
  var st = profileState.favMedia;
  if (!folder || st.loading) return;
  if (more && !st.hasMore) return;
  var nextPage = more ? (st.page + 1) : 1;
  st.loading = true;
  st.error = '';
  if (profileState.tab === 'fav') renderProfilePanel();
  try {
    var json = await fetchJson('https://api.bilibili.com/x/v3/fav/resource/list', {
      media_id: folder.fid, pn: nextPage, ps: 20, platform: 'web', order: 'mtime', type: 0, tid: 0
    }, false, { timeoutMs: 15000 });
    var data = json.data || {};
    var list = (data.medias || []).filter(function (m) { return m && m.bvid; }).map(function (m) {
      return {
        bvid: m.bvid, title: m.title || '',
        pic: httpsUrl(m.cover || ''),
        author: m.upper ? m.upper.name : '',
        duration: Number(m.duration) || 0,
        play: m.cnt_info ? m.cnt_info.play : null,
        dm: m.cnt_info ? m.cnt_info.danmaku : null
      };
    });
    if (more) st.items = st.items.concat(list); else st.items = list;
    st.page = nextPage;
    st.hasMore = !!data.has_more;
    st.total = data.info && data.info.media_count != null ? Number(data.info.media_count) : st.items.length;
    st.loaded = true;
  } catch (e) {
    st.error = e.message || '加载失败';
  }
  st.loading = false;
  if (profileState.tab === 'fav') renderProfilePanel();
}
async function loadProfileFollowings(more) {
  var st = profileState.followings;
  if (st.loading) return;
  if (more && !st.hasMore) return;
  var nextPage = more ? (st.page + 1) : 1;
  st.loading = true;
  st.error = '';
  if (profileState.tab === 'follow') renderProfilePanel();
  try {
    var json = await fetchJson('https://api.bilibili.com/x/relation/followings', {
      vmid: profileState.uid, pn: nextPage, ps: 20, order: 'desc', order_type: 'attention'
    }, true, { timeoutMs: 15000 });
    if (json.code !== 0) throw new Error(json.message || ('请求失败 (' + json.code + ')'));
    var data = json.data || {};
    var list = data.list || [];
    if (more) st.items = st.items.concat(list); else st.items = list;
    st.page = nextPage;
    st.total = Number(data.total) || st.items.length;
    st.hasMore = list.length >= 20 && st.items.length < (st.total || Infinity);
    st.loaded = true;
  } catch (e) {
    st.error = e.message || '加载失败';
  }
  st.loading = false;
  if (profileState.tab === 'follow') renderProfilePanel();
}
function bindProfileEvents() {
  if (profileContent._profileBound) return;
  profileContent._profileBound = true;
  profileContent.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tabBtn = t.closest('.profile-tab');
    if (tabBtn) {
      var tab = tabBtn.getAttribute('data-ptab');
      if (tab && tab !== profileState.tab) {
        profileState.tab = tab;
        renderProfilePanel();
      }
      return;
    }
    var followItem = t.closest('.p-follow-item[data-follow-mid]');
    if (followItem) {
      var fmid = followItem.getAttribute('data-follow-mid');
      if (fmid) openUserProfilePage(fmid);
      return;
    }
    var item = t.closest('.p-item[data-bvid]');
    if (item) {
      var bv = item.getAttribute('data-bvid');
      var pimg = item.querySelector('.p-thumb img');
      if (bv) openVideoOverlay(bv, null, pimg ? (pimg.currentSrc || pimg.src) : '');
      return;
    }
    var more = t.closest('[data-pmore]');
    if (more) {
      var m = more.getAttribute('data-pmore');
      if (m === 'history') loadProfileHistory(true);
      else if (m === 'fav') loadProfileFavMedia(true);
      else if (m === 'follow') loadProfileFollowings(true);
      return;
    }
    var backFav = t.closest('[data-pbackfav]');
    if (backFav) {
      profileState.favCurrent = null;
      profileState.favMedia = { fid: null, loaded: false, loading: false, items: [], page: 0, hasMore: false, total: 0, error: '' };
      renderProfilePanel();
      return;
    }
    var folder = t.closest('.p-folder-item[data-fid]');
    if (folder) {
      var fid = folder.getAttribute('data-fid');
      var ftitle = folder.getAttribute('data-ftitle') || '收藏夹';
      profileState.favCurrent = { fid: fid, title: ftitle };
      profileState.favMedia = { fid: fid, loaded: false, loading: false, items: [], page: 0, hasMore: false, total: 0, error: '' };
      renderProfilePanel();
    }
  });
}
function profileGearHtml() {
  return '<button type="button" class="profile-gear" id="profileSettingsBtn" aria-label="设置">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/></svg>' +
  '</button>';
}
function renderProfile() {
  var u = state.userInfo;
  if (!u) {
    profileContent.innerHTML =
      '<div class="profile-card">' +
        profileGearHtml() +
        '<div class="profile-head">' +
          '<div class="profile-avatar profile-avatar-placeholder">登</div>' +
          '<div class="profile-name-wrap">' +
            '<div class="profile-name">未登录</div>' +
            '<div class="profile-nick-stage" id="profileNickStage" hidden></div>' +
            '<div class="profile-uid">登录后同步评论与个人数据</div>' +
          '</div>' +
        '</div>' +
        '<button class="profile-action primary" id="loginBtn">手机号验证码 / 扫码登录</button>' +
      '</div>';
    applyProfileNickLayout();
    var gearBtn = document.getElementById('profileSettingsBtn');
    if (gearBtn) gearBtn.addEventListener('click', openSettingsPage);
    var loginBtn = document.getElementById('loginBtn');
    if (loginBtn) {
      loginBtn.addEventListener('click', function () {
        if (window.AndroidBridge && window.AndroidBridge.openLogin) window.AndroidBridge.openLogin();
      });
    }
    return;
  }
  if (!profileState || profileState.uid !== String(u.mid)) profileState = profileDefaultState(u.mid);
  if (profileState.tab === 'settings') profileState.tab = 'history';
  profileContent.innerHTML =
    '<div class="profile-card">' +
      profileGearHtml() +
      '<div class="profile-head">' +
        '<div class="profile-avatar-wrap">' +
          '<img class="profile-avatar" referrerpolicy="no-referrer" src="' + esc(u.face) + '" alt="">' +
          (typeof hardcoreStatus === 'function' && hardcoreStatus(u.mid) === true
            ? '<div class="profile-title-badge">硬核会员</div>' : '') +
        '</div>' +
        '<div class="profile-name-wrap">' +
          '<div class="profile-name">' + esc(u.uname) + '</div>' +
          '<div class="profile-nick-stage" id="profileNickStage" hidden></div>' +
          (settings.hideUid === 'on' ? '' : '<div class="profile-uid">UID ' + esc(u.mid) + '</div>') +
        '</div>' +
      '</div>' +
      '<div class="profile-stats">' +
        '<div class="pstat"><b>' + esc(u.money != null ? u.money : '--') + '</b><span>硬币</span></div>' +
        '<div class="pstat"><b>' + (u.level != null ? 'LV' + esc(u.level) : '--') + '</b><span>等级</span></div>' +
        '<div class="pstat"><b>' + (u.follower != null ? esc(formatCount(u.follower)) : '…') + '</b><span>粉丝</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="profile-tabs" id="profileTabs">' +
      '<button type="button" class="profile-tab' + (profileState.tab === 'history' ? ' active' : '') + '" data-ptab="history">历史</button>' +
      '<button type="button" class="profile-tab' + (profileState.tab === 'toview' ? ' active' : '') + '" data-ptab="toview">稍后再看</button>' +
      '<button type="button" class="profile-tab' + (profileState.tab === 'fav' ? ' active' : '') + '" data-ptab="fav">收藏夹</button>' +
      '<button type="button" class="profile-tab' + (profileState.tab === 'follow' ? ' active' : '') + '" data-ptab="follow">关注</button>' +
    '</div>' +
    '<div id="profilePanel" class="profile-panel"></div>';
  applyProfileNickLayout();
  bindProfileEvents();
  renderProfilePanel();
  if (typeof hardcoreRefresh === 'function') hardcoreRefresh(u.mid);
  var gearBtn = document.getElementById('profileSettingsBtn');
  if (gearBtn) gearBtn.addEventListener('click', openSettingsPage);
  if (typeof updateActivityBadges === 'function') updateActivityBadges();
}