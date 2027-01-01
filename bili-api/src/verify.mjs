import * as api from './api.mjs';

const FALLBACK_BVID = 'BV1Yw22znEgh';

export async function runVerify(client) {
  const results = [];
  const check = async (name, fn) => {
    const started = Date.now();
    try {
      const detail = await fn();
      results.push({ name, ok: true });
      console.log(`✅ ${name}${detail ? ' — ' + detail : ''} (${Date.now() - started}ms)`);
      return true;
    } catch (err) {
      results.push({ name, ok: false });
      console.log(`❌ ${name} — ${err.message}`);
      return false;
    }
  };

  console.log(`登录态：${client.loggedIn ? '已登录（含 SESSDATA）' : '未登录（匿名）'}\n`);

  let sampleBvid = null;
  let sampleCid = null;

  await check('buvid3 Cookie', () => {
    const value = client.cookies.get('buvid3');
    if (!value) throw new Error('缺少 buvid3');
    return `buvid3=${value.slice(0, 12)}…`;
  });

  await check('nav 用户信息 / WBI 密钥', async () => {
    const r = await api.getNav(client);
    if (r.code !== 0 && r.code !== -101) throw new Error(`code=${r.code} ${r.message}`);
    if (!r.data?.wbi_img?.img_url) throw new Error('nav 未返回 wbi_img');
    if (r.code === -101) return '匿名（code=-101 属正常，已拿到 wbi_img）';
    return `已登录：${r.data.uname}（mid=${r.data.mid}）`;
  });

  await check('首页推荐 feed（WBI）', async () => {
    const r = await api.getRecommend(client);
    if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
    const items = r.data?.item ?? [];
    if (!items.length) throw new Error('item 为空');
    sampleBvid = items[0].bvid ?? null;
    return `返回 ${items.length} 条，首条：${items[0].title}`;
  });

  await check('热门', async () => {
    const r = await api.getPopular(client);
    if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
    const list = r.data?.list ?? [];
    if (!list.length) throw new Error('list 为空');
    sampleBvid ??= list[0].bvid ?? null;
    return `返回 ${list.length} 条，首条：${list[0].title}`;
  });

  await check('搜索视频（WBI）', async () => {
    const r = await api.searchVideo(client, { keyword: 'B站', page: 1, pageSize: 5 });
    if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
    const list = r.data?.result ?? [];
    if (!list.length) throw new Error('result 为空');
    return `返回 ${list.length} 条，首条：${String(list[0].title).replace(/<[^>]+>/g, '')}`;
  });

  await check('排行榜', async () => {
    const r = await api.getRanking(client);
    if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
    const list = r.data?.list ?? [];
    if (!list.length) throw new Error('list 为空');
    return `返回 ${list.length} 条，首条：${list[0].title}`;
  });

  const match = /BV[0-9A-Za-z]{10}/.exec(sampleBvid ?? '');
  sampleBvid = match ? match[0] : FALLBACK_BVID;

  const viewOk = await check(`视频信息 ${sampleBvid}`, async () => {
    const r = await api.getVideoView(client, sampleBvid);
    if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
    sampleCid = r.data.cid;
    return `${r.data.title}｜UP：${r.data.owner?.name}｜时长 ${r.data.duration}s｜cid=${sampleCid}`;
  });

  if (viewOk) {
    await check(`播放地址 playurl（DASH，cid=${sampleCid}）`, async () => {
      const r = await api.getPlayurl(client, { bvid: sampleBvid, cid: sampleCid, qn: 80 });
      if (r.code !== 0) throw new Error(`code=${r.code} ${r.message}`);
      const video = r.data?.dash?.video ?? [];
      const audio = r.data?.dash?.audio ?? [];
      if (!video.length) throw new Error('dash.video 为空');
      const best = video.reduce((a, b) => (b.bandwidth > a.bandwidth ? b : a));
      return `画质 ${r.data.quality}，视频流 ${video.length} 条 / 音频流 ${audio.length} 条，最高 ${best.width}x${best.height} ${best.codecs}`;
    });
  }

  console.log(
    `\n写操作（投币/点赞/收藏）：${
      client.loggedIn
        ? '已带登录 Cookie，可手动执行 coin / like / fav 命令实测'
        : '未登录，无法实测；需在 cookies.local.json 或 BILI_COOKIE 中提供 SESSDATA + bili_jct'
    }`,
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  return failed.length === 0;
}
