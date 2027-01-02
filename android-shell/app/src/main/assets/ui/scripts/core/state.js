/* ============ 全局状态 ============ */
var state = {
  activeTab: 'home',
  // 首页
  freshIdx: 0,
  batchCount: 0,
  buffer: [],
  seen: {},
  loading: false,
  exhausted: false,
  // 视频页
  overlayOpen: false,
  currentBvid: null,
  videoData: null,
  commentPage: 1,
  commentReplies: [],
  commentSeen: {},
  commentGen: 0,
  commentCursor: null,
  commentPageLoading: false,
  commentPrunedBefore: 0,
  commentPrunedHeight: 0,
  commentWrapHeights: {},
  detailPageLoading: false,
  loadToken: 0,
  rootMap: {},
  subCache: {},
  detailOpen: false,
  detailRootRpid: null,
  detailToken: 0,
  // 直播
  liveRooms: [],
  liveLoaded: false,
  liveLoading: false,
  liveRoomOpen: false,
  liveToken: 0,
  currentRoom: null,
  liveArea: 'all',
  liveMode: 'rooms',
  liveRankType: 'online',
  liveRankToken: 0,
  // 用户
  userInfo: null
};

/* ============ DOM 引用 ============ */
var appEl = document.getElementById('app');
var brandBtn = document.getElementById('brandBtn');
var avatarBtn = document.getElementById('avatarBtn');
var avatarImg = document.getElementById('avatarImg');
var avatarFallback = document.getElementById('avatarFallback');
var pullIndicator = document.getElementById('pullIndicator');
var pullText = document.getElementById('pullText');
var pullSpinner = pullIndicator.querySelector('.spinner');
var bottomNav = document.getElementById('bottomNav');
var navLiquidEl = document.getElementById('navLiquid');
var navBtns = Array.prototype.slice.call(document.querySelectorAll('.nav-btn'));
var homeView = document.getElementById('homeView');
var liveView = document.getElementById('liveView');
var profileView = document.getElementById('profileView');
var feedEl = document.getElementById('feed');
var sentinel = document.getElementById('feedSentinel');
var liveGrid = document.getElementById('liveGrid');
var liveSentinel = document.getElementById('liveSentinel');
var profileContent = document.getElementById('profileContent');
/* 图片占位淡入：固定占位尺寸，加载完成后覆盖显示，避免图片加载阻塞滚动 */
document.addEventListener('load', function (e) {
  var t = e.target;
  if (!t || t.tagName !== 'IMG' || !t.classList || t.classList.contains('img-loaded')) return;
  if (t.matches && t.matches('.thumb-wrap img, .up-overlay .up-ava, .comment-avatar, .comment-pictures img, .p-thumb img, .search-thumb img, .rel-thumb img, .p-follow-avatar, .up-avatar, .up-col-cover, .up-col-vthumb')) {
    t.classList.add('img-loaded');
  }
}, true);
var settingsPageEl = document.getElementById('settingsPage');
var settingsBodyEl = document.getElementById('settingsBody');
var settingsScrollEl = document.getElementById('settingsScroll');
var settingsBackBtn = document.getElementById('settingsBack');

