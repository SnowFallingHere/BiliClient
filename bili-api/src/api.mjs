// B站公开 Web API 封装（对应开发计划阶段 2 的接口清单）

const API = 'https://api.bilibili.com';
const PASSPORT = 'https://passport.bilibili.com';

/** 接口清单（供 CLI list / 文档对照） */
export const ENDPOINTS = [
  { name: 'nav', method: 'GET', url: `${API}/x/web-interface/nav`, wbi: false, desc: '登录态与 WBI 密钥（wbi_img）' },
  { name: 'buvid', method: 'GET', url: `${API}/x/frontend/finger/spi`, wbi: false, desc: '获取 buvid3 / buvid4' },
  { name: 'view', method: 'GET', url: `${API}/x/web-interface/view`, wbi: false, desc: '视频信息（含 cid）' },
  { name: 'playurl', method: 'GET', url: `${API}/x/player/wbi/playurl`, wbi: true, desc: '播放地址（fnval=4048 取 DASH）' },
  { name: 'coin', method: 'POST', url: `${API}/x/web-interface/coin/add`, wbi: false, desc: '投币（需登录 + csrf）' },
  { name: 'like', method: 'POST', url: `${API}/x/web-interface/archive/like`, wbi: false, desc: '点赞（需登录 + csrf）' },
  { name: 'fav', method: 'POST', url: `${API}/x/v3/fav/resource/deal`, wbi: false, desc: '收藏（需登录 + csrf）' },
  { name: 'fav-folders', method: 'GET', url: `${API}/x/v3/fav/folder/created/list-all`, wbi: false, desc: '收藏夹列表' },
  { name: 'recommend', method: 'GET', url: `${API}/x/web-interface/wbi/index/top/feed/rcmd`, wbi: true, desc: '首页推荐' },
  { name: 'search', method: 'GET', url: `${API}/x/web-interface/wbi/search/type`, wbi: true, desc: '搜索视频' },
  { name: 'popular', method: 'GET', url: `${API}/x/web-interface/popular`, wbi: false, desc: '热门' },
  { name: 'ranking', method: 'GET', url: `${API}/x/web-interface/ranking/v2`, wbi: false, desc: '排行榜' },
  { name: 'qr-generate', method: 'GET', url: `${PASSPORT}/x/passport-login/web/qrcode/generate`, wbi: false, desc: '扫码登录二维码' },
  { name: 'qr-poll', method: 'GET', url: `${PASSPORT}/x/passport-login/web/qrcode/poll`, wbi: false, desc: '扫码登录轮询' },
];

export function getNav(client) {
  return client.get(`${API}/x/web-interface/nav`);
}

export function getVideoView(client, bvid) {
  return client.get(`${API}/x/web-interface/view`, { bvid });
}

export function getPlayurl(client, { bvid, cid, qn = 80, fnval = 4048, fnver = 0, fourk = 1 } = {}) {
  return client.get(
    `${API}/x/player/wbi/playurl`,
    { bvid, cid, qn, fnval, fnver, fourk },
    { wbi: true },
  );
}

export function coinAdd(client, { bvid, multiply = 1, selectLike = false } = {}) {
  return client.post(`${API}/x/web-interface/coin/add`, {
    bvid,
    multiply,
    select_like: selectLike ? 1 : 0,
    cross_domain: 'true',
  });
}

export function archiveLike(client, { bvid, like = 1 } = {}) {
  // like=1 点赞，like=2 取消点赞
  return client.post(`${API}/x/web-interface/archive/like`, { bvid, like });
}

export function favResourceDeal(client, { rid, type = 2, addMediaIds = '', delMediaIds = '' } = {}) {
  return client.post(`${API}/x/v3/fav/resource/deal`, {
    rid,
    type,
    add_media_ids: addMediaIds,
    del_media_ids: delMediaIds,
  });
}

export function getFavFolders(client, upMid) {
  return client.get(`${API}/x/v3/fav/folder/created/list-all`, { up_mid: upMid });
}

export function getRecommend(client) {
  return client.get(
    `${API}/x/web-interface/wbi/index/top/feed/rcmd`,
    {
      web_location: 1430650,
      y_num: 4,
      fresh_type: 4,
      feed_version: 'V8',
      fresh_idx_1h: 1,
      fetch_row: 1,
      fresh_idx: 1,
      brush: 0,
      homepage_ver: 1,
      ps: 12,
    },
    { wbi: true },
  );
}

export function searchVideo(client, { keyword, page = 1, pageSize = 20, order = 'totalrank' } = {}) {
  return client.get(
    `${API}/x/web-interface/wbi/search/type`,
    { search_type: 'video', keyword, page, page_size: pageSize, order },
    { wbi: true },
  );
}

export function getPopular(client, { pn = 1, ps = 20 } = {}) {
  return client.get(`${API}/x/web-interface/popular`, { pn, ps });
}

export function getRanking(client, { rid = 0, type = 'all' } = {}) {
  return client.get(`${API}/x/web-interface/ranking/v2`, { rid, type });
}

export function qrGenerate(client) {
  return client.get(`${PASSPORT}/x/passport-login/web/qrcode/generate`);
}

export function qrPoll(client, qrcodeKey) {
  return client.get(`${PASSPORT}/x/passport-login/web/qrcode/poll`, { qrcode_key: qrcodeKey });
}

/** 扫码登录成功后，把轮询结果里 crossDomain url 上的 Cookie 参数写入客户端并落盘 */
export async function applyLoginResult(client, pollResponse) {
  const loginUrl = pollResponse?.data?.url;
  if (loginUrl) {
    const params = new URL(loginUrl).searchParams;
    for (const name of ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']) {
      const value = params.get(name);
      if (value) client.cookies.set(name, value);
    }
  }
  await client.saveCookies();
}
