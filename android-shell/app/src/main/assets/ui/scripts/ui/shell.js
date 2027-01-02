/* ============ 底部导航 / 页面切换 ============ */
function refreshBottomNavPaint() {
  if (!bottomNav) return;
  // 长时间观看视频后 WebView 可能丢失底部栏的合成层纹理，重新显示时强制重排并重绘图标
  var icons = bottomNav.querySelectorAll('.nav-icon');
  for (var i = 0; i < icons.length; i++) {
    icons[i].style.animation = 'none';
    void icons[i].offsetWidth;
    icons[i].style.animation = '';
  }
  void bottomNav.offsetWidth;
  if (typeof navSyncLiquid === 'function') navSyncLiquid();
}
function updateBottomNav() {
  // 仅首页 / 直播首页 / 个人首页显示；进入视频页或直播页时隐藏
  var hide = state.overlayOpen || state.liveRoomOpen;
  var wasHidden = bottomNav.classList.contains('hidden-nav');
  bottomNav.classList.toggle('hidden-nav', hide);
  if (wasHidden && !hide) refreshBottomNavPaint();
  if (hide && typeof closePluginDock === 'function') closePluginDock();
  if (typeof applyPluginHomeCapsule === 'function') applyPluginHomeCapsule();
}
/* 底部切换栏液滴牵拉指示器 */
var navLiquid = { raf: 0, cur: null, token: 0, popTimer: 0 };
function navBtnByTab(tab) {
  for (var i = 0; i < navBtns.length; i++) {
    if (navBtns[i].getAttribute('data-tab') === tab) return navBtns[i];
  }
  return null;
}
function navBtnBox(btn) {
  if (!btn || !bottomNav) return null;
  var nr = bottomNav.getBoundingClientRect();
  var br = btn.getBoundingClientRect();
  if (!nr.width || !br.width) return null;
  return {
    x: br.left - nr.left - bottomNav.clientLeft,
    y: br.top - nr.top - bottomNav.clientTop,
    w: br.width, h: br.height
  };
}
function navSetLiquid(box) {
  if (!navLiquidEl || !box) return;
  navLiquidEl.style.width = box.w + 'px';
  navLiquidEl.style.height = box.h + 'px';
  navLiquidEl.style.transform = 'translate3d(' + box.x + 'px,' + box.y + 'px,0)';
  navLiquid.cur = { x: box.x, y: box.y, w: box.w, h: box.h };
}
function navSyncLiquid() {
  if (!bottomNav || !navLiquidEl || navLiquid.raf) return;
  var active = bottomNav.querySelector('.nav-btn.active') || navBtns[0];
  var box = navBtnBox(active);
  if (box) navSetLiquid(box);
}
function navLiquidAnimate(fromTab, toTab) {
  if (!navLiquidEl || !bottomNav) return;
  var fromBtn = navBtnByTab(fromTab);
  var toBtn = navBtnByTab(toTab);
  var target = navBtnBox(toBtn);
  if (!target) return;
  if (!fromBtn || fromTab === toTab) {
    navSetLiquid(target);
    return;
  }
  var from = navLiquid.cur || navBtnBox(fromBtn) || target;
  cancelAnimationFrame(navLiquid.raf);
  navLiquid.raf = 0;
  var token = ++navLiquid.token;
  var startTs = 0;
  var dist = Math.abs(target.x - from.x);
  var travelDur = Math.max(300, Math.min(500, 250 + dist * 0.65));
  var settleDur = 340;
  var total = travelDur + settleDur;
  var moveRight = (target.x + target.w / 2) >= (from.x + from.w / 2);
  var targetCx = target.x + target.w / 2;
  var targetCy = target.y + target.h / 2;
  function step(ts) {
    if (token !== navLiquid.token) return;
    if (!startTs) startTs = ts;
    var elapsed = ts - startTs;
    var box;
    if (elapsed < travelDur) {
      var tt = elapsed / travelDur;
      var lead = 1 - Math.pow(1 - tt, 3);
      var trailP = Math.max(0, (tt - 0.14) / 0.86);
      var trail = 1 - Math.pow(1 - trailP, 2.2);
      var fromL = from.x, fromR = from.x + from.w;
      var toL = target.x, toR = target.x + target.w;
      var l, r;
      if (moveRight) {
        r = fromR + (toR - fromR) * lead;
        l = fromL + (toL - fromL) * trail;
      } else {
        l = fromL + (toL - fromL) * lead;
        r = fromR + (toR - fromR) * trail;
      }
      var w = Math.max(24, r - l);
      var h = from.h + (target.h - from.h) * lead;
      var neck = Math.max(0, w - Math.max(from.w, target.w));
      var squash = Math.min(7, neck * 0.085);
      var y = from.y + (target.y - from.y) * lead + squash / 2;
      box = { x: l, y: y, w: w, h: Math.max(28, h - squash) };
    } else {
      var p = Math.min(1, (elapsed - travelDur) / settleDur);
      var wob = Math.sin(p * Math.PI * 2.5) * (1 - p) * 0.055;
      var w2 = target.w * (1 + wob);
      var h2 = target.h * (1 - wob * 0.65);
      box = { x: targetCx - w2 / 2, y: targetCy - h2 / 2, w: w2, h: h2 };
    }
    navSetLiquid(box);
    if (elapsed < total) {
      navLiquid.raf = requestAnimationFrame(step);
    } else {
      navLiquid.raf = 0;
      navSetLiquid(target);
    }
  }
  navLiquid.raf = requestAnimationFrame(step);
}
function navPopButton(btn) {
  if (!btn) return;
  btn.classList.remove('nav-pop');
  void btn.offsetWidth;
  btn.classList.add('nav-pop');
  clearTimeout(navLiquid.popTimer);
  navLiquid.popTimer = setTimeout(function () { btn.classList.remove('nav-pop'); }, 560);
}
/* 个人主页进入过渡：头像飞行放大 + 其余项浮出 */
var profileEnterAnim = { flyer: null, token: 0, finishTimer: 0, revealTimer: 0 };
function cancelProfileEnterAnim() {
  profileEnterAnim.token += 1;
  clearTimeout(profileEnterAnim.finishTimer);
  clearTimeout(profileEnterAnim.revealTimer);
  if (profileEnterAnim.flyer) {
    if (profileEnterAnim.flyer.parentNode) profileEnterAnim.flyer.parentNode.removeChild(profileEnterAnim.flyer);
    profileEnterAnim.flyer = null;
  }
  if (profileContent) profileContent.classList.remove('profile-enter-hidden', 'profile-items-reveal');
  if (avatarBtn) avatarBtn.style.visibility = '';
}
function startProfileLeave(sourceRect) {
  if (!sourceRect || !sourceRect.width || !sourceRect.height || !avatarBtn) return;
  var targetRect = avatarBtn.getBoundingClientRect();
  if (!targetRect.width || !targetRect.height) return;
  var token = ++profileEnterAnim.token;
  clearTimeout(profileEnterAnim.finishTimer);
  if (profileEnterAnim.flyer) {
    if (profileEnterAnim.flyer.parentNode) profileEnterAnim.flyer.parentNode.removeChild(profileEnterAnim.flyer);
    profileEnterAnim.flyer = null;
  }
  avatarBtn.style.visibility = 'hidden';
  var flyer = document.createElement('div');
  flyer.className = 'profile-avatar-flyer';
  var face = (state.userInfo && state.userInfo.face) || ((!avatarImg.hidden && avatarImg.getAttribute('src')) ? avatarImg.src : '');
  if (face) {
    var img = document.createElement('img');
    img.src = face;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    flyer.appendChild(img);
  } else {
    var fb = document.createElement('span');
    fb.className = 'avatar-fallback';
    fb.textContent = '登';
    flyer.appendChild(fb);
  }
  flyer.style.width = sourceRect.width + 'px';
  flyer.style.height = sourceRect.height + 'px';
  flyer.style.transform = 'translate(' + sourceRect.left + 'px, ' + sourceRect.top + 'px) scale(1)';
  document.body.appendChild(flyer);
  profileEnterAnim.flyer = flyer;
  flyer.getBoundingClientRect();
  var scale = targetRect.width / sourceRect.width;
  flyer.style.transform = 'translate(' + targetRect.left + 'px, ' + targetRect.top + 'px) scale(' + scale + ')';
  profileEnterAnim.finishTimer = setTimeout(function () {
    if (token !== profileEnterAnim.token) return;
    if (profileEnterAnim.flyer) {
      if (profileEnterAnim.flyer.parentNode) profileEnterAnim.flyer.parentNode.removeChild(profileEnterAnim.flyer);
      profileEnterAnim.flyer = null;
    }
    if (avatarBtn) avatarBtn.style.visibility = '';
  }, 300);
}
function finishProfileEnter(token) {
  if (token !== profileEnterAnim.token) return;
  if (profileEnterAnim.flyer) {
    if (profileEnterAnim.flyer.parentNode) profileEnterAnim.flyer.parentNode.removeChild(profileEnterAnim.flyer);
    profileEnterAnim.flyer = null;
  }
  clearTimeout(profileEnterAnim.finishTimer);
  var items = profileContent.querySelectorAll(
    '.profile-card .profile-name-wrap, .profile-card .profile-stats, ' +
    '.profile-card > .profile-action, .profile-tabs, #profilePanel, ' +
    '#profileContent > .settings-card'
  );
  for (var i = 0; i < items.length; i++) {
    items[i].style.animationDelay = (i * 28) + 'ms';
  }
  profileContent.classList.remove('profile-enter-hidden');
  profileContent.classList.add('profile-items-reveal');
  profileEnterAnim.revealTimer = setTimeout(function () {
    if (token !== profileEnterAnim.token) return;
    profileContent.classList.remove('profile-items-reveal');
    for (var j = 0; j < items.length; j++) items[j].style.animationDelay = '';
  }, 650);
}
function startProfileEnter(sourceRect) {
  var token = profileEnterAnim.token;
  profileContent.classList.add('profile-enter-hidden');
  renderProfile();
  var target = profileContent.querySelector('.profile-avatar');
  if (!target) {
    profileContent.classList.remove('profile-enter-hidden');
    return;
  }
  var targetRect = target.getBoundingClientRect();
  if (!targetRect.width || !targetRect.height) {
    profileContent.classList.remove('profile-enter-hidden');
    return;
  }
  var flyer = document.createElement('div');
  flyer.className = 'profile-avatar-flyer';
  var face = (!avatarImg.hidden && avatarImg.getAttribute('src')) ? avatarImg.src : '';
  if (face) {
    var img = document.createElement('img');
    img.src = face;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    flyer.appendChild(img);
  } else {
    var fb = document.createElement('span');
    fb.className = 'avatar-fallback';
    fb.textContent = '登';
    flyer.appendChild(fb);
  }
  flyer.style.width = targetRect.width + 'px';
  flyer.style.height = targetRect.height + 'px';
  var scale = sourceRect.width / targetRect.width;
  flyer.style.transform =
    'translate(' + sourceRect.left + 'px, ' + sourceRect.top + 'px) scale(' + scale + ')';
  document.body.appendChild(flyer);
  profileEnterAnim.flyer = flyer;
  // 触发初始布局后再过渡到目标位置
  flyer.getBoundingClientRect();
  flyer.style.transform =
    'translate(' + targetRect.left + 'px, ' + targetRect.top + 'px) scale(1)';
  profileEnterAnim.finishTimer = setTimeout(function () {
    finishProfileEnter(token);
  }, 300);
}
function switchTab(tab) {
  if (tab !== 'home' && tab !== 'live' && tab !== 'profile') return;
  var oldTab = state.activeTab;
  var enteringProfile = tab === 'profile' && state.activeTab !== 'profile';
  var leavingProfile = state.activeTab === 'profile' && tab !== 'profile';
  var profileAvatarRect = null;
  if (leavingProfile) {
    var pa = profileContent.querySelector('.profile-avatar');
    if (pa) profileAvatarRect = pa.getBoundingClientRect();
  }
  var avatarSourceRect = null;
  if (enteringProfile) {
    cancelProfileEnterAnim();
    avatarSourceRect = avatarBtn.getBoundingClientRect();
  } else if (tab !== 'profile') {
    cancelProfileEnterAnim();
  }
  state.activeTab = tab;
  appEl.classList.toggle('profile-page', tab === 'profile');
  homeView.hidden = tab !== 'home';
  liveView.hidden = tab !== 'live';
  profileView.hidden = tab !== 'profile';
  navBtns.forEach(function (btn) {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tab);
  });
  if (oldTab === 'home' && tab !== 'home' && typeof releaseAllVideoPrefetch === 'function') {
    releaseAllVideoPrefetch();
  }
  if (tab !== oldTab) {
    navLiquidAnimate(oldTab, tab);
    navPopButton(navBtnByTab(tab));
  } else {
    navSyncLiquid();
  }
  updateBottomNav();
  window.scrollTo(0, 0);
  if (tab === 'live') loadLiveHome(false);
  if (tab === 'profile') {
    if (enteringProfile && avatarSourceRect && avatarSourceRect.width > 0) {
      startProfileEnter(avatarSourceRect);
    } else {
      renderProfile();
    }
  } else if (leavingProfile && profileAvatarRect && profileAvatarRect.width > 0) {
    startProfileLeave(profileAvatarRect);
  }
  if (typeof applyPageBackground === 'function') applyPageBackground();
  if (tab === 'home' && typeof prefetchFirstVisibleCard === 'function') {
    setTimeout(prefetchFirstVisibleCard, 350);
  }
}
var navRefreshBusy = false;
function triggerNavRefresh(tab) {
  if (navRefreshBusy || (typeof pull !== 'undefined' && pull.refreshing)) return;
  if (tab === 'home' && typeof resetFeed !== 'function') return;
  if (tab === 'live' && typeof loadLiveHome !== 'function') return;
  navRefreshBusy = true;
  if (typeof pull !== 'undefined') pull.refreshing = true;
  if (pullIndicator && pullSpinner && pullText) {
    pullIndicator.style.transition = '';
    pullIndicator.classList.add('visible');
    pullSpinner.style.display = 'inline-block';
    pullText.textContent = '刷新中…';
    pullIndicator.style.transform = 'translate(-50%, 18px) scale(1)';
  }
  var finish = function () {
    navRefreshBusy = false;
    if (typeof pull !== 'undefined') { pull.refreshing = false; pull.dist = 0; }
    if (typeof setPullVisual === 'function') {
      setPullVisual(0, false);
    } else if (pullIndicator) {
      pullIndicator.classList.remove('visible');
    }
    if (pullSpinner) pullSpinner.style.display = 'none';
  };
  var task;
  try {
    task = tab === 'live' ? loadLiveHome(true) : resetFeed();
  } catch (e) {
    finish();
    return;
  }
  Promise.resolve(task).then(finish, finish);
}
navBtns.forEach(function (btn) {
  btn.addEventListener('click', function () {
    var tab = btn.getAttribute('data-tab');
    if (tab === state.activeTab) {
      if (tab === 'home' || tab === 'live') {
        navPopButton(btn);
        triggerNavRefresh(tab);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    switchTab(tab);
  });
});
navSyncLiquid();
window.addEventListener('resize', navSyncLiquid);
avatarBtn.addEventListener('click', function () { switchTab('profile'); });
var topMsgBtn = document.getElementById('topMsgBtn');
if (topMsgBtn) {
  topMsgBtn.addEventListener('click', function () {
    if (typeof openMsgPage === 'function') openMsgPage();
  });
}

// 双击左上角品牌标题切换黑夜模式
var lastBrandTap = 0;
brandBtn.addEventListener('click', function () {
  var now = Date.now();
  if (now - lastBrandTap < 320) {
    lastBrandTap = 0;
    toggleTheme();
  } else {
    lastBrandTap = now;
  }
});

/* ============ 用户信息 / 个人主页 ============ */
async function loadUserInfo() {
  try {
    var json = await fetchJson('https://api.bilibili.com/x/web-interface/nav', null, true);
    if (json && json.code === 0 && json.data && json.data.isLogin) {
      var d = json.data;
      state.userInfo = {
        mid: d.mid,
        uname: d.uname,
        face: httpsUrl(d.face || ''),
        money: d.money,
        level: d.level_info ? d.level_info.current_level : null,
        vip: d.vip && d.vip.label ? (d.vip.label.text || '') : '',
        follower: null
      };
      /* 粉丝数（nav 不含，补充拉取 relation/stat，失败不阻塞主页渲染）；
         参数名必须是 vmid（mid 会 -400），按原版空间页真实请求带上 web_location */
      try {
        var rel = await fetchJson('https://api.bilibili.com/x/relation/stat', { vmid: d.mid, web_location: '333.1387' }, false, { timeoutMs: 8000 });
        if (rel && rel.code === 0 && rel.data && state.userInfo && String(state.userInfo.mid) === String(d.mid)) {
          state.userInfo.follower = Number(rel.data.follower) || 0;
          if (state.activeTab === 'profile') renderProfile();
        }
      } catch (e2) { /* 粉丝数可选 */ }
    } else {
      state.userInfo = null;
    }
  } catch (e) { /* 保持原状态 */ }
  updateAvatar();
  if (state.activeTab === 'profile') renderProfile();
}
function updateAvatar() {
  var u = state.userInfo;
  if (u && u.face) {
    avatarImg.src = u.face;
    avatarImg.hidden = false;
    avatarFallback.hidden = true;
  } else {
    avatarImg.hidden = true;
    avatarFallback.hidden = false;
  }
}
avatarImg.addEventListener('error', function () {
  avatarImg.hidden = true;
  avatarFallback.hidden = false;
});
