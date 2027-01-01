/* ============ 设备指纹自举与 buvid3 激活（解决写操作 -401 风控） ============ */
/* 背景：B 站投币/点赞等写操作经 gaia 风控，未激活的 buvid3 统一返回 -401「非法访问」。
   官方浏览器首次访问时会由 fp.risk 脚本采集设备指纹并 POST ExClimbWuzhi 激活 buvid3。
   本应用不加载官方页面，指纹按 WebView 桌面 UA 对应的 Windows 桌面环境构造（参照真实通过样本），
   其中 UA / 语言 / 时区 / uuid / 时间戳取真实运行时值，保证与请求头一致。 */

function genBiliUuid() {
  // 官方 uuid Cookie 格式：8-4-4-4-12 随机段 + 秒级时间戳尾缀(右补零5位) + "infoc"
  var mp = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'B', 'C', 'D', 'E', 'F', '10'];
  var pck = [8, 4, 4, 4, 12];
  function part(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += mp[Math.floor(Math.random() * mp.length)];
    return s;
  }
  var tail = String(Math.floor(Date.now() / 1000) % 100000);
  while (tail.length < 5) tail += '0';
  return pck.map(part).join('-') + tail + 'infoc';
}

function genBLsid() {
  var s = '';
  for (var i = 0; i < 8; i++) s += '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
  return s + '_' + Math.floor(Date.now() / 1000).toString(16).toUpperCase();
}

/* MurmurHash3 x64 128（官方 buvid_fp 算法：fp = murmur3(UA, seed=31) 的 32 位 hex） */
function buvidFpFromUa(ua) {
  try {
    var MOD = 1n << 64n, MASK = MOD - 1n;
    var C1 = 0x87c37b91114253d5n, C2 = 0x4cf5ad432745937fn;
    var C3 = 0x52dce729n, C4 = 0x38495ab5n;
    function rotl(x, k) { return ((x << BigInt(k)) | (x >> BigInt(64 - k))) & MASK; }
    function fmix(k) {
      k ^= k >> 33n; k = (k * 0xff51afd7ed558ccdn) & MASK;
      k ^= k >> 33n; k = (k * 0xc4ceb9fe1a85ec53n) & MASK;
      k ^= k >> 33n;
      return k;
    }
    var bytes = [];
    for (var i = 0; i < ua.length; i++) bytes.push(ua.charCodeAt(i) & 0xff);
    var nb = Math.floor(bytes.length / 16);
    var h1 = 31n, h2 = 31n, j;
    for (var b = 0; b < nb; b++) {
      var bk1 = 0n, bk2 = 0n;
      for (j = 0; j < 8; j++) bk1 |= BigInt(bytes[b * 16 + j]) << BigInt(8 * j);
      for (j = 0; j < 8; j++) bk2 |= BigInt(bytes[b * 16 + 8 + j]) << BigInt(8 * j);
      bk1 = (bk1 * C1) & MASK; bk1 = rotl(bk1, 31); bk1 = (bk1 * C2) & MASK; h1 ^= bk1;
      h1 = (rotl(h1, 27) + h2) * 5n + C3; h1 &= MASK;
      bk2 = (bk2 * C2) & MASK; bk2 = rotl(bk2, 33); bk2 = (bk2 * C1) & MASK; h2 ^= bk2;
      h2 = (rotl(h2, 31) + h1) * 5n + C4; h2 &= MASK;
    }
    var tl = bytes.length - nb * 16;
    if (tl > 0) {
      var tk1 = 0n, tk2 = 0n;
      if (tl >= 9) {
        for (var k = tl - 1; k >= 8; k--) tk2 |= BigInt(bytes[nb * 16 + k]) << BigInt(8 * (k - 8));
        tk2 = (tk2 * C2) & MASK; tk2 = rotl(tk2, 33); tk2 = (tk2 * C1) & MASK; h2 ^= tk2;
      }
      // k1 只取尾块前 8 字节（与官方算法一致：read[0..7] 对应 bit 0..56）
      var k1max = tl >= 8 ? 7 : tl - 1;
      for (var m = k1max; m >= 0; m--) tk1 |= BigInt(bytes[nb * 16 + m]) << BigInt(8 * m);
      tk1 = (tk1 * C1) & MASK; tk1 = rotl(tk1, 31); tk1 = (tk1 * C2) & MASK; h1 ^= tk1;
    }
    // 长度异或：官方循环末尾的空读分支对所有输入都会执行 h ^= 总长度
    h1 ^= BigInt(bytes.length); h2 ^= BigInt(bytes.length);
    h1 = (h1 + h2) % MOD; h2 = (h2 + h1) % MOD;
    h1 = fmix(h1); h2 = fmix(h2);
    h1 = (h1 + h2) % MOD; h2 = (h2 + h1) % MOD;
    function hex16(v) { var s = v.toString(16); while (s.length < 16) s = '0' + s; return s; }
    return hex16(h1) + hex16(h2);
  } catch (e) {
    return '';
  }
}

/* ExClimbWuzhi payload：结构与字段名取自真实捕获样本，仅 UA/uuid/时间戳/语言/时区取运行时值 */
function buildExClimbWuzhiPayload(userAgent, uuid) {
  var tz = 'Asia/Shanghai';
  try { tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || tz; } catch (e) {}
  var tzOff = -480;
  try { tzOff = new Date().getTimezoneOffset(); } catch (e) {}
  var lang = 'zh-CN';
  try { lang = navigator.language || lang; } catch (e) {}
  var nowMs = Date.now();
  var pdfNames = ['PDF Viewer', 'Chrome PDF Viewer', 'Chromium PDF Viewer', 'Microsoft Edge PDF Viewer', 'WebKit built-in PDF'];
  var winFonts = 'Arial,Arial Black,Arial Narrow,Book Antiqua,Bookman Old Style,Calibri,Cambria,Cambria Math,Century,Century Gothic,Century Schoolbook,Comic Sans MS,Consolas,Courier,Courier New,Georgia,Helvetica,Impact,Lucida Bright,Lucida Calligraphy,Lucida Console,Lucida Fax,Lucida Handwriting,Lucida Sans,Lucida Sans Typewriter,Lucida Sans Unicode,Microsoft Sans Serif,Monotype Corsiva,MS Gothic,MS PGothic,MS Reference Sans Serif,MS Sans Serif,MS Serif,Palatino Linotype,Segoe Print,Segoe Script,Segoe UI,Segoe UI Light,Segoe UI Semibold,Segoe UI Symbol,Tahoma,Times,Times New Roman,Trebuchet MS,Verdana,Wingdings,Wingdings 2,Wingdings 3'.split(',');
  var webglInfo = [
    'extensions:ANGLE_instanced_arrays;EXT_blend_minmax;EXT_clip_control;EXT_color_buffer_half_float;EXT_depth_clamp;EXT_disjoint_timer_query;EXT_float_blend;EXT_frag_depth;EXT_polygon_offset_clamp;EXT_shader_texture_lod;EXT_texture_compression_bptc;EXT_texture_compression_rgtc;EXT_texture_filter_anisotropic;EXT_texture_mirror_clamp_to_edge;EXT_sRGB;KHR_parallel_shader_compile;OES_element_index_uint;OES_fbo_render_mipmap;OES_standard_derivatives;OES_texture_float;OES_texture_float_linear;OES_texture_half_float;OES_texture_half_float_linear;OES_vertex_array_object;WEBGL_blend_func_extended;WEBGL_color_buffer_float;WEBGL_compressed_texture_s3tc;WEBGL_compressed_texture_s3tc_srgb;WEBGL_debug_renderer_info;WEBGL_debug_shaders;WEBGL_depth_texture;WEBGL_draw_buffers;WEBGL_lose_context;WEBGL_multi_draw;WEBGL_polygon_mode',
    'webgl aliased line width range:[1, 1]',
    'webgl aliased point size range:[1, 1024]',
    'webgl alpha bits:8',
    'webgl antialiasing:yes',
    'webgl blue bits:8',
    'webgl depth bits:24',
    'webgl green bits:8',
    'webgl max anisotropy:16',
    'webgl max combined texture image units:32',
    'webgl max cube map texture size:16384',
    'webgl max fragment uniform vectors:1024',
    'webgl max render buffer size:16384',
    'webgl max texture image units:16',
    'webgl max texture size:16384',
    'webgl max varying vectors:30',
    'webgl max vertex attribs:16',
    'webgl max vertex texture image units:16',
    'webgl max vertex uniform vectors:4095',
    'webgl max viewport dims:[32767, 32767]',
    'webgl red bits:8',
    'webgl renderer:WebKit WebGL',
    'webgl shading language version:WebGL GLSL ES 1.0 (OpenGL ES GLSL ES 1.0 Chromium)',
    'webgl stencil bits:0',
    'webgl vendor:WebKit',
    'webgl version:WebGL 1.0 (OpenGL ES 2.0 Chromium)',
    'webgl unmasked vendor:Google Inc. (NVIDIA)',
    'webgl unmasked renderer:ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'webgl vertex shader high float precision:23',
    'webgl vertex shader high float precision rangeMin:127',
    'webgl vertex shader high float precision rangeMax:127',
    'webgl vertex shader medium float precision:23',
    'webgl vertex shader medium float precision rangeMin:127',
    'webgl vertex shader medium float precision rangeMax:127',
    'webgl vertex shader low float precision:23',
    'webgl vertex shader low float precision rangeMin:31',
    'webgl vertex shader low float precision rangeMax:30',
    'webgl fragment shader high float precision:23',
    'webgl fragment shader high float precision rangeMin:127',
    'webgl fragment shader high float precision rangeMax:127',
    'webgl fragment shader medium float precision:23',
    'webgl fragment shader medium float precision rangeMin:127',
    'webgl fragment shader medium float precision rangeMax:127',
    'webgl fragment shader low float precision:23',
    'webgl fragment shader low float precision rangeMin:31',
    'webgl fragment shader low float precision rangeMax:30'
  ];
  var abCfg = '{"b_ut":"","home_version":"V8","in_new_ab":true,"ab_version":{"for_ai_home_version":"V8","in_theme_version":"OPEN","enable_web_push":"DISABLE","enable_ai_floor_api":"ENABLE","enable_shortcut_key":"DISABLE","rcmd_timeout_config":"550","home_performance_opt":"ssr_fetch_opt","infra_projection":"OFF"},"ab_split_num":{"for_ai_home_version":54,"in_theme_version":30,"enable_web_push":10,"enable_ai_floor_api":137,"enable_shortcut_key":54,"rcmd_timeout_config":49,"home_performance_opt":49,"infra_projection":49},"uniq_page_id":"' + nowMs + '","is_modern":true}';
  return {
    '3064': 1,
    '5062': String(nowMs),
    '03bf': 'https%3A%2F%2Fwww.bilibili.com%2F',
    '39c8': '333.1007.fp.risk',
    '34f1': '',
    'd402': '',
    '654a': '',
    '6e7c': '1699x794',
    '3c43': {
      '2673': 0,
      '5766': 32,
      '6527': 0,
      '7003': 1,
      '807e': 1,
      'b8ce': userAgent,
      '641c': 0,
      '07a4': lang,
      '1c57': 32,
      '0bd0': 20,
      '748e': [960, 1707],
      'd61f': [912, 1707],
      'fc9d': tzOff,
      '6aa9': tz,
      '75b8': 1,
      '3b21': 1,
      '8a1c': 0,
      'd52f': 'not available',
      'adca': 'Win32',
      '80c9': pdfNames.map(function (n) {
        return [n, 'Portable Document Format', [['application/pdf', 'pdf'], ['text/pdf', 'pdf']]];
      }),
      '13ab': 'EPQAAAAASUVORK5CYII=',
      'bfe9': '//TgNIfAAAAAZJREFUAwBde+3wgcxEHQAAAABJRU5ErkJggg==',
      'a3c1': webglInfo,
      '6bc5': 'Google Inc. (NVIDIA)~ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ed31': 0,
      '72bd': 0,
      '097b': 0,
      '52cd': [0, 0, 0],
      'a658': winFonts,
      'd02f': '124.04347527516074'
    },
    '54ef': abCfg,
    '8b94': '',
    'df35': uuid,
    '07a4': lang,
    '5f45': null,
    'db46': 0
  };
}

/* buvid3 激活（gaia 设备指纹上报，成功 code=0）。单例 Promise：启动时后台触发，写操作前可 await 兜底 */
var buvidActivatePromise = null;
function activateBuvid3Once() {
  if (buvidActivatePromise) return buvidActivatePromise;
  buvidActivatePromise = (async function () {
    var buvid3 = getCookie('buvid3');
    if (!buvid3) return;
    var flag = null;
    try { flag = JSON.parse(localStorage.getItem('buvid3_activated_v1') || 'null'); } catch (e) {}
    if (flag && flag.b === buvid3) {
      window.__buvidActivation = { skipped: true, since: flag.t };
      return;
    }
    try {
      var uuid = getCookie('uuid') || genBiliUuid();
      var body = JSON.stringify({ payload: JSON.stringify(buildExClimbWuzhiPayload(navigator.userAgent, uuid)) });
      var res = await fetch('https://api.bilibili.com/x/internal/gaia-gateway/ExClimbWuzhi', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*' },
        referrer: 'https://www.bilibili.com/',
        body: body
      });
      var json = null;
      try { json = await res.json(); } catch (e2) {}
      var code = json && typeof json.code === 'number' ? json.code : -1;
      window.__buvidActivation = { ts: Date.now(), code: code, message: (json && json.message) || '', http: res.status };
      if (code === 0) {
        try { localStorage.setItem('buvid3_activated_v1', JSON.stringify({ b: buvid3, t: Date.now() })); } catch (e3) {}
      } else {
        buvidActivatePromise = null; // 允许写操作前重试
      }
    } catch (e) {
      window.__buvidActivation = { ts: Date.now(), error: String((e && e.message) || e) };
      buvidActivatePromise = null;
    }
  })();
  return buvidActivatePromise;
}

/* bili_ticket：真实浏览器常态 Cookie（GenWebTicket，HMAC-SHA256 签名），失败不影响主流程 */
async function fetchBiliTicket() {
  try {
    if (!window.crypto || !window.crypto.subtle) return;
    var ts = Math.floor(Date.now() / 1000);
    var enc = new TextEncoder();
    var key = await window.crypto.subtle.importKey('raw', enc.encode('XgwSnGZ1p'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    var sig = await window.crypto.subtle.sign('HMAC', key, enc.encode('ts' + ts));
    var hex = '';
    new Uint8Array(sig).forEach(function (b) { hex += (b < 16 ? '0' : '') + b.toString(16); });
    var res = await fetch('https://api.bilibili.com/bapis/bilibili.api.ticket.v1.Ticket/GenWebTicket?key_id=ec02&hexsign=' + hex
      + '&context[ts]=' + ts + '&csrf=' + encodeURIComponent(getCookie('bili_jct') || ''), {
      method: 'POST', credentials: 'include', cache: 'no-store', referrer: 'https://www.bilibili.com/'
    });
    var json = await res.json();
    window.__biliTicket = { ts: Date.now(), code: json && json.code };
    if (json && json.code === 0 && json.data && json.data.ticket) {
      var exp = new Date(Date.now() + 3 * 24 * 3600 * 1000).toUTCString();
      document.cookie = 'bili_ticket=' + encodeURIComponent(json.data.ticket) + '; domain=.bilibili.com; path=/; expires=' + exp;
      document.cookie = 'bili_ticket_expires=' + (ts + 3 * 24 * 3600) + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
  } catch (e) {}
}

async function ensureBuvid() {
  try {
    var res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', { credentials: 'include', cache: 'no-store' });
    var json = await res.json();
    // B 站投币/点赞等写操作的风控校验要求请求携带 buvid3/buvid4 设备指纹 Cookie；
    // 本应用不加载官方页面，官方不会通过响应种 Cookie，改由 finger/spi 的 JSON 结果手动写入
    var d = json && json.data;
    var exp = new Date(Date.now() + 365 * 24 * 3600 * 1000).toUTCString();
    if (d && d.b_3 && !getCookie('buvid3')) {
      document.cookie = 'buvid3=' + encodeURIComponent(d.b_3) + '; domain=.bilibili.com; path=/; expires=' + exp;
      document.cookie = 'b_nut=' + Math.floor(Date.now() / 1000) + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
    if (d && d.b_4 && !getCookie('buvid4')) {
      document.cookie = 'buvid4=' + encodeURIComponent(d.b_4) + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
    // 补齐真实浏览器会携带的指纹类 Cookie（uuid 与 ExClimbWuzhi payload 的 df35 必须一致）
    if (!getCookie('uuid')) {
      document.cookie = 'uuid=' + encodeURIComponent(genBiliUuid()) + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
    if (!getCookie('b_lsid')) {
      document.cookie = 'b_lsid=' + encodeURIComponent(genBLsid()) + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
    if (!getCookie('buvid_fp')) {
      var fp = buvidFpFromUa(navigator.userAgent);
      if (fp) document.cookie = 'buvid_fp=' + fp + '; domain=.bilibili.com; path=/; expires=' + exp;
    }
  } catch (e) {}
  // 激活 buvid3 + 领 bili_ticket 均后台执行，不阻塞启动；投币等写操作前会 await activateBuvid3Once 兜底
  activateBuvid3Once();
  fetchBiliTicket();
}
