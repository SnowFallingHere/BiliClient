import { BiliClient, BiliApiError, assertOk } from './client.mjs';
import * as api from './api.mjs';
import { runVerify } from './verify.mjs';

const USAGE = `用法：node src/cli.mjs <命令> [参数]

命令：
  verify                       匿名/登录态接口自检（不执行投币等写操作）
  nav                          登录态与 WBI 密钥
  view <bvid>                  视频信息
  playurl <bvid> [--cid N]     播放地址（DASH，自动补 cid）
  recommend                    首页推荐
  search <keyword>             搜索视频
  hot                          热门
  ranking                      排行榜
  like <bvid> [--undo]         点赞 / 取消点赞（需登录）
  coin <bvid> [--multiply 1|2] [--like]  投币（需登录，会消耗硬币）
  fav <bvid> --add <media_id> | --del <media_id>  收藏 / 取消收藏（需登录）
  qr-login                     扫码登录并保存 Cookie（阶段 3 的接口验证）
  list                         接口清单

通用选项：--cookie-file <path>  --raw  --verbose`;

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        options[key] = true;
      } else {
        options[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

async function printResult(promise) {
  const json = await promise;
  console.log(JSON.stringify(json, null, 2));
  if (json.code !== 0) process.exitCode = 1;
}

function summarizePlayurl(r) {
  if (r.code !== 0) return r;
  const dash = r.data?.dash;
  return {
    code: r.code,
    message: r.message,
    quality: r.data?.quality,
    format: r.data?.format,
    timelength: r.data?.timelength,
    accept_quality: r.data?.accept_quality,
    accept_description: r.data?.accept_description,
    dash: dash
      ? {
          duration: dash.duration,
          video: (dash.video ?? []).map((v) => ({
            id: v.id,
            codecs: v.codecs,
            width: v.width,
            height: v.height,
            bandwidth: v.bandwidth,
            mimeType: v.mimeType,
            host: (() => {
              try {
                return new URL(v.baseUrl).host;
              } catch {
                return '';
              }
            })(),
          })),
          audio: (dash.audio ?? []).map((a) => ({
            id: a.id,
            codecs: a.codecs,
            bandwidth: a.bandwidth,
            mimeType: a.mimeType,
          })),
        }
      : null,
    durlCount: r.data?.durl?.length ?? 0,
  };
}

async function qrLogin(client) {
  const gen = await api.qrGenerate(client);
  assertOk(gen, '生成二维码');
  const { url, qrcode_key: qrcodeKey } = gen.data;
  console.log('请用 B站手机客户端扫描二维码内容（阶段 3 会在 App 内绘制二维码，这里先输出二维码链接）：');
  console.log(url);
  console.log(`qrcode_key=${qrcodeKey}，等待扫码…（Ctrl+C 取消）`);

  const deadline = Date.now() + 180_000;
  let lastStatus = null;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const poll = await api.qrPoll(client, qrcodeKey);
    if (poll.code !== 0) {
      console.log(`轮询失败：code=${poll.code} ${poll.message}`);
      return false;
    }
    const status = poll.data?.code;
    if (status === 86101) {
      if (lastStatus !== status) console.log('· 未扫码');
    } else if (status === 86090) {
      if (lastStatus !== status) console.log('· 已扫码，请在手机上确认');
    } else if (status === 86038) {
      console.log('· 二维码已过期，请重新运行 qr-login');
      return false;
    } else if (status === 0) {
      await api.applyLoginResult(client, poll);
      const nav = await api.getNav(client);
      console.log(`登录成功：${nav.data?.uname ?? ''}（mid=${nav.data?.mid ?? ''}），Cookie 已保存到 ${client.cookieFile}`);
      return true;
    } else {
      console.log(`未知状态 code=${status}`);
    }
    lastStatus = status;
  }
  console.log('等待超时');
  return false;
}

async function main() {
  const { positional, options } = parseArgs(process.argv.slice(2));
  const [command, ...args] = positional;
  if (!command || command === 'help' || options.help) {
    console.log(USAGE);
    return;
  }
  if (command === 'list') {
    for (const e of api.ENDPOINTS) {
      console.log(`${e.name.padEnd(12)} ${e.method.padEnd(5)} ${e.wbi ? 'WBI' : '   '} ${e.url}  // ${e.desc}`);
    }
    return;
  }

  const client = await BiliClient.create({
    cookieFile: options['cookie-file'] ? String(options['cookie-file']) : undefined,
    verbose: Boolean(options.verbose),
  });

  try {
    switch (command) {
      case 'verify': {
        const ok = await runVerify(client);
        if (!ok) process.exitCode = 1;
        break;
      }
      case 'nav': {
        const r = await api.getNav(client);
        console.log(
          JSON.stringify(
            {
              code: r.code,
              message: r.message,
              isLogin: r.data?.isLogin,
              uname: r.data?.uname,
              mid: r.data?.mid,
              wbi_img: r.data?.wbi_img,
            },
            null,
            2,
          ),
        );
        break;
      }
      case 'view': {
        const r = args[0] ? await api.getVideoView(client, args[0]) : { code: -1, message: '缺少 bvid' };
        if (options.raw || r.code !== 0) {
          await printResult(Promise.resolve(r));
        } else {
          console.log(
            JSON.stringify(
              {
                code: r.code,
                bvid: r.data.bvid,
                aid: r.data.aid,
                cid: r.data.cid,
                title: r.data.title,
                desc: r.data.desc,
                duration: r.data.duration,
                owner: r.data.owner,
                stat: r.data.stat,
                pages: r.data.pages?.map((p) => ({ cid: p.cid, part: p.part, duration: p.duration })),
              },
              null,
              2,
            ),
          );
        }
        break;
      }
      case 'playurl': {
        const bvid = args[0];
        if (!bvid) throw new Error('用法：playurl <bvid> [--cid N] [--qn 80]');
        let cid = options.cid;
        if (!cid) {
          const view = await api.getVideoView(client, bvid);
          assertOk(view, '视频信息');
          cid = view.data.cid;
        }
        const r = await api.getPlayurl(client, { bvid, cid, qn: options.qn ? Number(options.qn) : 80 });
        console.log(JSON.stringify(summarizePlayurl(r), null, 2));
        if (r.code !== 0) process.exitCode = 1;
        break;
      }
      case 'recommend': {
        const r = await api.getRecommend(client);
        if (r.code !== 0 || options.raw) {
          await printResult(Promise.resolve(r));
        } else {
          const items = r.data?.item ?? [];
          console.log(`推荐 ${items.length} 条：`);
          for (const it of items.slice(0, 8)) {
            console.log(`- ${it.bvid}  ${it.title}  UP:${it.owner?.name ?? ''}  ${it.duration ?? ''}`);
          }
        }
        break;
      }
      case 'search': {
        const keyword = args.join(' ');
        if (!keyword) throw new Error('用法：search <keyword>');
        const r = await api.searchVideo(client, { keyword, pageSize: options.raw ? 20 : 8 });
        if (r.code !== 0 || options.raw) {
          await printResult(Promise.resolve(r));
        } else {
          const list = r.data?.result ?? [];
          console.log(`搜索「${keyword}」共 ${r.data?.numResults ?? list.length} 条，前 ${list.length} 条：`);
          for (const it of list) {
            console.log(`- ${it.bvid}  ${String(it.title).replace(/<[^>]+>/g, '')}  UP:${it.author}`);
          }
        }
        break;
      }
      case 'hot': {
        const r = await api.getPopular(client, { ps: options.raw ? 20 : 8 });
        if (r.code !== 0 || options.raw) {
          await printResult(Promise.resolve(r));
        } else {
          const list = r.data?.list ?? [];
          console.log(`热门 ${list.length} 条：`);
          for (const it of list) console.log(`- ${it.bvid}  ${it.title}  UP:${it.owner?.name ?? ''}`);
        }
        break;
      }
      case 'ranking': {
        const r = await api.getRanking(client);
        if (r.code !== 0 || options.raw) {
          await printResult(Promise.resolve(r));
        } else {
          const list = r.data?.list ?? [];
          console.log(`排行榜 ${list.length} 条：`);
          for (const it of list.slice(0, 8)) console.log(`- ${it.bvid}  ${it.title}`);
        }
        break;
      }
      case 'like': {
        const bvid = args[0];
        if (!bvid) throw new Error('用法：like <bvid> [--undo]');
        await printResult(api.archiveLike(client, { bvid, like: options.undo ? 2 : 1 }));
        break;
      }
      case 'coin': {
        const bvid = args[0];
        if (!bvid) throw new Error('用法：coin <bvid> [--multiply 1|2] [--like]');
        const multiply = options.multiply ? Number(options.multiply) : 1;
        await printResult(api.coinAdd(client, { bvid, multiply, selectLike: Boolean(options.like) }));
        break;
      }
      case 'fav': {
        const bvid = args[0];
        if (!bvid) throw new Error('用法：fav <bvid> --add <media_id> | --del <media_id>');
        const body = { rid: bvid };
        if (options.add) body.addMediaIds = String(options.add);
        if (options.del) body.delMediaIds = String(options.del);
        if (!body.addMediaIds && !body.delMediaIds) throw new Error('需要 --add 或 --del 指定收藏夹 ID');
        await printResult(api.favResourceDeal(client, body));
        break;
      }
      case 'qr-login': {
        await qrLogin(client);
        break;
      }
      default:
        console.log(`未知命令：${command}\n\n${USAGE}`);
        process.exitCode = 1;
    }
  } catch (err) {
    if (err instanceof BiliApiError) {
      console.error(`接口返回错误：${err.message}`);
      if (err.code === -101) {
        console.error('提示：该接口需要登录。请把登录 Cookie（至少 SESSDATA、bili_jct）写入 cookies.local.json，或设置环境变量 BILI_COOKIE。');
      } else if (err.code === -352 || err.code === -412) {
        console.error('提示：触发风控，请降低请求频率，稍后再试。');
      }
    } else {
      console.error(err.stack ?? String(err));
    }
    process.exitCode = 1;
  }
}

main();
