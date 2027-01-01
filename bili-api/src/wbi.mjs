import { createHash } from 'node:crypto';

// WBI 重排映射表（参考 BewlyCat src/background/wbiSign.ts）
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
  14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54,
  21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

export function extractKeyFromUrl(url) {
  const match = /\/([^/]+)\.png$/.exec(url ?? '');
  return match ? match[1] : '';
}

export function generateMixinKey(imgKey, subKey) {
  const raw = imgKey + subKey;
  let mixinKey = '';
  for (let i = 0; i < 32; i++) {
    mixinKey += raw[MIXIN_KEY_ENC_TAB[i]] ?? '';
  }
  return mixinKey;
}

// WBI 要求：先去 !'()* 字符，再做 URL 编码
function encodeWbiParam(value) {
  return encodeURIComponent(String(value).replace(/[!'()*]/g, ''));
}

/**
 * 给参数附加 wts 与 w_rid。
 * @param {Record<string, unknown>} params 原始查询参数
 * @param {string} mixinKey generateMixinKey 的结果
 * @param {number} now 可注入的当前时间（毫秒），便于单测
 */
export function addWbiSign(params, mixinKey, now = Date.now()) {
  const wts = Math.round(now / 1000);
  const signParams = { ...params, wts };

  const query = Object.keys(signParams)
    .sort()
    .filter((key) => {
      const value = signParams[key];
      // 过滤空值，保留 0 和 false
      return value !== undefined && value !== null && value !== '';
    })
    .map((key) => `${encodeWbiParam(key)}=${encodeWbiParam(signParams[key])}`)
    .join('&');

  const w_rid = createHash('md5').update(query + mixinKey).digest('hex');
  return { ...signParams, w_rid };
}
