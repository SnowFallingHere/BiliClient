/* ============ 硬核会员判定 ============
 * 官方字段：空间 acc/info 与评论 member 均带 is_senior_member（1=硬核会员，即 LV6 通过硬核测试，
 * 页面表现为等级图标带 _flash 后缀）。按 mid 缓存到 localStorage（7 天）；
 * hardcoreStatus(mid): true=硬核 / false=非硬核 / null=未知（触发异步查询）。
 */
var HARDCORE_CACHE_KEY = 'bili_hardcore_v1';
var HARDCORE_TTL_MS = 7 * 24 * 3600 * 1000;
var hardcoreCache = (function () {
  try {
    var o = JSON.parse(localStorage.getItem(HARDCORE_CACHE_KEY) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
})();
var hardcorePending = {};
function hardcoreSave() {
  try { localStorage.setItem(HARDCORE_CACHE_KEY, JSON.stringify(hardcoreCache)); } catch (e) {}
}
function hardcoreStatus(mid) {
  mid = String(mid || '');
  if (!mid) return null;
  var e = hardcoreCache[mid];
  if (!e || typeof e.v !== 'boolean') return null;
  if (Date.now() - (Number(e.t) || 0) > HARDCORE_TTL_MS) return null;
  return e.v;
}
function hardcoreApply(mid) {
  try {
    var selfMid = String((state.userInfo && state.userInfo.mid) || '');
    if (selfMid === mid && typeof renderProfile === 'function' && state.activeTab === 'profile') {
      renderProfile();
    }
    if (typeof upProfileState !== 'undefined' && String(upProfileState.mid || '') === mid && typeof upRenderHeader === 'function') {
      upRenderHeader();
    }
  } catch (e) {}
}
/* 从已有接口数据直接写入（如他人主页 acc/info 已携带 is_senior_member，免二次请求） */
function hardcoreSeed(mid, senior) {
  mid = String(mid || '');
  if (!mid) return;
  if (hardcoreStatus(mid) !== null) return;
  hardcoreCache[mid] = { v: !!senior, t: Date.now() };
  hardcoreSave();
  delete hardcorePending[mid];
  hardcoreApply(mid);
}
function hardcoreRefresh(mid) {
  mid = String(mid || '');
  if (!mid) return;
  if (hardcoreStatus(mid) !== null) return;
  if (hardcorePending[mid]) return;
  hardcorePending[mid] = Date.now();
  apiGet('https://api.bilibili.com/x/space/wbi/acc/info', { mid: mid }, { wbi: true, timeoutMs: 10000 })
    .then(function (d) {
      delete hardcorePending[mid];
      if (!d || d.is_senior_member === undefined) return;
      hardcoreCache[mid] = { v: Number(d.is_senior_member) === 1, t: Date.now() };
      hardcoreSave();
      hardcoreApply(mid);
    })
    .catch(function () { delete hardcorePending[mid]; });
}
