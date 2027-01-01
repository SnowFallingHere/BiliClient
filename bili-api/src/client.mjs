import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addWbiSign, extractKeyFromUrl, generateMixinKey } from './wbi.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_COOKIE_FILE = path.join(ROOT, 'cookies.local.json');
const WBI_CACHE_FILE = path.join(ROOT, '.cache', 'wbi.json');
const WBI_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export class BiliApiError extends Error {
  constructor(code, message, data) {
    super(`[${code}] ${message}`);
    this.name = 'BiliApiError';
    this.code = code;
    this.data = data;
  }
}

/** 读取 Cookie：支持 cookies.local.json 与环境变量 BILI_COOKIE（"a=b; c=d"） */
export async function loadCookies(cookieFile = DEFAULT_COOKIE_FILE) {
  const cookies = {};
  const envCookie = process.env.BILI_COOKIE;
  if (envCookie) {
    for (const part of envCookie.split(';')) {
      const index = part.indexOf('=');
      if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    }
  }
  try {
    const raw = await readFile(cookieFile, 'utf8');
    Object.assign(cookies, JSON.parse(raw));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return cookies;
}

export class BiliClient {
  constructor({ cookieFile = DEFAULT_COOKIE_FILE, cookies = {}, userAgent = DEFAULT_UA, minIntervalMs = 350, verbose = false } = {}) {
    this.cookieFile = cookieFile;
    this.cookies = new Map(
      Object.entries(cookies).filter(([, value]) => value !== undefined && value !== null && value !== ''),
    );
    this.userAgent = userAgent;
    this.minIntervalMs = minIntervalMs;
    this.verbose = verbose;
    this.lastRequestAt = 0;
    this.wbiKeys = null;
    this.wbiKeyPromise = null;
  }

  /** 创建客户端：加载 Cookie 并确保有 buvid3（匿名接口也需要） */
  static async create(options = {}) {
    const cookieFile = options.cookieFile ?? DEFAULT_COOKIE_FILE;
    const cookies = await loadCookies(cookieFile);
    const client = new BiliClient({ ...options, cookieFile, cookies });
    await client.ensureBuvid();
    return client;
  }

  get loggedIn() {
    return this.cookies.has('SESSDATA');
  }

  get csrf() {
    return this.cookies.get('bili_jct') ?? '';
  }

  async saveCookies() {
    if (!this.cookieFile) return;
    await writeFile(this.cookieFile, JSON.stringify(Object.fromEntries(this.cookies), null, 2), 'utf8');
  }

  async ensureBuvid() {
    if (this.cookies.get('buvid3')) return;
    const res = await this.rawFetch('https://api.bilibili.com/x/frontend/finger/spi');
    if (res?.code === 0 && res.data) {
      if (res.data.b_3) this.cookies.set('buvid3', res.data.b_3);
      if (res.data.b_4) this.cookies.set('buvid4', res.data.b_4);
      await this.saveCookies().catch(() => {});
    }
  }

  absorbSetCookie(header) {
    const pair = header.split(';')[0];
    const index = pair.indexOf('=');
    if (index <= 0) return;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!value || /^(deleted|expired)$/i.test(value)) {
      this.cookies.delete(name);
    } else {
      this.cookies.set(name, value);
    }
  }

  async throttle() {
    const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.lastRequestAt = Date.now();
  }

  async rawFetch(url, { method = 'GET', headers = {}, body } = {}) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      await this.throttle();
      try {
        const cookieHeader = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
        const requestHeaders = {
          'User-Agent': this.userAgent,
          Referer: 'https://www.bilibili.com/',
          Origin: 'https://www.bilibili.com',
          Accept: 'application/json, text/plain, */*',
          ...headers,
        };
        if (cookieHeader) requestHeaders.Cookie = cookieHeader;

        const res = await fetch(url, { method, headers: requestHeaders, body, redirect: 'follow' });

        const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
        for (const header of setCookies) this.absorbSetCookie(header);

        const text = await res.text();
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error(`非 JSON 响应（HTTP ${res.status}）：${text.slice(0, 120)}`);
        }
        if (this.verbose) {
          console.error(`[http] ${method} ${url} -> code=${json.code} ${json.message ?? ''}`);
        }
        return json;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
  }

  async signWbi(params) {
    const keys = await this.getWbiKeys();
    return addWbiSign(params, generateMixinKey(keys.imgKey, keys.subKey));
  }

  async getWbiKeys() {
    const mode = this.loggedIn ? 'auth' : 'anon';
    if (this.wbiKeys && this.wbiKeys.mode === mode && Date.now() - this.wbiKeys.timestamp < WBI_CACHE_TTL_MS) {
      return this.wbiKeys;
    }
    if (this.wbiKeyPromise) return this.wbiKeyPromise;

    this.wbiKeyPromise = (async () => {
      // 1) 文件缓存（登录态与匿名态分开缓存，BewlyCat 同样区分）
      try {
        const cache = JSON.parse(await readFile(WBI_CACHE_FILE, 'utf8'));
        const entry = cache[mode];
        if (entry && Date.now() - entry.timestamp < WBI_CACHE_TTL_MS) {
          this.wbiKeys = { ...entry, mode };
          return this.wbiKeys;
        }
      } catch {
        // 忽略缓存缺失/损坏
      }

      // 2) nav 接口获取（未登录时 code=-101 也可能带 wbi_img）
      const nav = await this.rawFetch('https://api.bilibili.com/x/web-interface/nav');
      const wbiImg = nav?.data?.wbi_img;
      if (!wbiImg?.img_url || !wbiImg?.sub_url) {
        throw new BiliApiError(nav?.code ?? -1, '获取 WBI 密钥失败：nav 未返回 wbi_img', nav);
      }
      const entry = {
        imgKey: extractKeyFromUrl(wbiImg.img_url),
        subKey: extractKeyFromUrl(wbiImg.sub_url),
        timestamp: Date.now(),
        mode,
      };
      this.wbiKeys = entry;

      try {
        await mkdir(path.dirname(WBI_CACHE_FILE), { recursive: true });
        let cache = {};
        try {
          cache = JSON.parse(await readFile(WBI_CACHE_FILE, 'utf8'));
        } catch {
          // 忽略
        }
        cache[mode] = entry;
        await writeFile(WBI_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
      } catch {
        // 缓存写入失败不影响请求
      }
      return entry;
    })().finally(() => {
      this.wbiKeyPromise = null;
    });

    return this.wbiKeyPromise;
  }

  /** GET 请求；options.wbi=true 时自动附加 wts/w_rid */
  async get(url, params = {}, options = {}) {
    let finalParams = params;
    if (options.wbi) finalParams = await this.signWbi(params);

    const target = new URL(url);
    for (const [key, value] of Object.entries(finalParams)) {
      if (value === undefined || value === null || value === '') continue;
      target.searchParams.set(key, String(value));
    }
    return this.rawFetch(target.toString(), { method: 'GET', headers: options.headers });
  }

  /** POST 表单请求；默认附带 csrf=bili_jct */
  async post(url, body = {}, options = {}) {
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined || value === null || value === '') continue;
      form.set(key, String(value));
    }
    if (options.csrf !== false) form.set('csrf', this.csrf);

    return this.rawFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...options.headers },
      body: form.toString(),
    });
  }
}

export function assertOk(json, label = '接口') {
  if (!json || json.code !== 0) {
    throw new BiliApiError(json?.code ?? -1, `${label}失败：${json?.message ?? '未知错误'}`, json);
  }
  return json.data;
}
