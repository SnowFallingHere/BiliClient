/* ============ 材质引擎：Glass / Acrylic / Mica × 五参数 → CSS 变量 ============
 * 三材质（毛玻璃/亚克力/云母）各自独立保存 { feather 羽化, frost 磨砂, dim 暗淡, edge 边缘高亮, refract 局部扭曲 }
 * 与性能档位 glass(off/light/full) 正交：off 关闭动态项，light 乘 0.55，full 全量。
 * 输出一组 CSS 变量供全站统一磨砂配方引用；全部静态，零逐帧成本。
 * 云母：采样当前页面背景一次生成低分辨率静态纹理（--mat-mica-bg）。
 * 折射：低频 turbulence 位移纹理层（overlay 混合），静态近似"局部放大扭曲"，不引入实时滤镜。
 */
var MATERIAL_DEFAULTS = {
  glass: { feather: 60, frost: 55, dim: 40, edge: 55, refract: 45 },
  acrylic: { feather: 40, frost: 55, dim: 50, edge: 35, refract: 20 },
  mica: { feather: 15, frost: 15, dim: 70, edge: 10, refract: 0 }
};
var materialState = { mat: 'acrylic', p: { feather: 40, frost: 55, dim: 50, edge: 35, refract: 20 } };

function matClamp(v) {
  v = Number(v);
  if (!isFinite(v)) v = 50;
  return Math.max(0, Math.min(100, Math.round(v)));
}
function matNormName(v) {
  return v === 'glass' || v === 'mica' ? v : 'acrylic';
}
function matEnsureParams() {
  settings.glassMaterial = matNormName(settings.glassMaterial);
  if (!settings.materialParams || typeof settings.materialParams !== 'object') settings.materialParams = {};
  var m = settings.glassMaterial;
  var d = MATERIAL_DEFAULTS[m];
  var u = settings.materialParams[m] || {};
  var out = {};
  for (var k in d) {
    out[k] = u[k] != null ? matClamp(u[k]) : d[k];
  }
  settings.materialParams[m] = out;
  materialState.mat = m;
  materialState.p = out;
  return out;
}
/* SVG 工具：磨砂噪点（细颗粒，alpha 由参数驱动）与低频折射纹理 */
function matNoiseUri(alpha) {
  var a = Math.max(0, Math.min(0.16, alpha)).toFixed(3);
  return "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 " + a + " 0'/%3E%3C/filter%3E%3Crect width='96' height='96' filter='url(%23n)'/%3E%3C/svg%3E\")";
}
function matRefractUri(alpha) {
  var a = Math.max(0, Math.min(0.5, alpha)).toFixed(3);
  /* 低频中性灰湍流 + 极低 alpha（0.07R+0.045G ≈ 峰值 0.115 + 参数）：
     overlay 混合下只产生柔和明暗扭曲纹路，不会发白 */
  return "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='320'%3E%3Cfilter id='r'%3E%3CfeTurbulence type='turbulence' baseFrequency='0.011 0.016' numOctaves='2' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0.07 0.045 0 0 " + a + "'/%3E%3C/filter%3E%3Crect width='320' height='320' filter='url(%23r)'/%3E%3C/svg%3E\")";
}
function matRgba(r, g, b, a) {
  return 'rgba(' + r + ',' + g + ',' + b + ',' + (Math.max(0, Math.min(1, a)).toFixed(3)) + ')';
}
/* 云母底纹采样：当前页面背景图 → 低分辨率模糊静态纹理 */
var matMicaSeq = 0;
function materialRefreshMica() {
  var root = document.documentElement;
  if (materialState.mat !== 'mica' || settings.glass === 'off') {
    root.style.setProperty('--mat-mica-bg', 'none');
    return;
  }
  var token = ++matMicaSeq;
  var src = '';
  try {
    if (typeof resolvePageBgSrc === 'function') {
      var key = typeof currentBgPageKey === 'function' ? currentBgPageKey() : 'home';
      src = resolvePageBgSrc(key) || '';
      if (src && src.then) {
        src.then(function (u) { if (token === matMicaSeq) matBuildMica(u, token); });
        return;
      }
    }
    matBuildMica(src, token);
  } catch (e) {
    root.style.setProperty('--mat-mica-bg', 'none');
  }
}
function matBuildMica(src, token) {
  var root = document.documentElement;
  var bd0 = document.getElementById('micaBackdrop');
  if (!src) {
    root.style.setProperty('--mat-mica-bg', 'none');
    if (bd0) bd0.style.backgroundImage = '';
    return;
  }
  var img = new Image();
  if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  img.onload = function () {
    if (token !== matMicaSeq) return;
    try {
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (!iw || !ih) { root.style.setProperty('--mat-mica-bg', 'none'); return; }
      /* 按手机视口比例（约 0.53）做 cover 裁切采样：生成"已经是整图构图"的底纹，
         CSS 端配 fixed attachment 后所有表面对齐同一块底色，不再是局部放大 */
      var cw = 64, ch = 120;
      var ta = cw / ch, va = iw / ih;
      var sx = 0, sy = 0, sw = iw, sh = ih;
      if (va > ta) { sw = ih * ta; sx = (iw - sw) / 2; }
      else if (va < ta) { sh = iw / ta; sy = (ih - sh) / 2; }
      var c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      var cx = c.getContext('2d');
      if (typeof cx.filter === 'string') cx.filter = 'blur(6px) saturate(1.05)';
      cx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
      var url = c.toDataURL('image/jpeg', 0.72);
      root.style.setProperty('--mat-mica-bg', 'url("' + url + '")');
      var bd = document.getElementById('micaBackdrop');
      if (bd) bd.style.backgroundImage = 'url("' + url + '")';
    } catch (e) {
      root.style.setProperty('--mat-mica-bg', 'none');
    }
  };
  img.onerror = function () {
    if (token === matMicaSeq) {
      root.style.setProperty('--mat-mica-bg', 'none');
      var bd2 = document.getElementById('micaBackdrop');
      if (bd2) bd2.style.backgroundImage = '';
    }
  };
  img.src = src;
}
/* 主入口：把 材质×参数×档位×主题 计算成 CSS 变量 */
function applyMaterial() {
  var root = document.documentElement;
  matEnsureParams();
  var p = materialState.p;
  var mat = materialState.mat;
  root.setAttribute('data-mat', mat);
  var dark = root.getAttribute('data-base') === 'dark';
  var glass = settings.glass || 'off';
  /* 档位系数：off 关闭全部动态质感项；light 轻量；full 全量 */
  var dyn = glass === 'full' ? 1 : (glass === 'light' ? 0.55 : 0);
  var offBoost = glass === 'off' ? 16 : (glass === 'light' ? -4 : 0);

  /* 磨砂 → 噪点透明度：亮色主题噪点会把白底拉灰，强度压低到约 1/3 */
  var noiseA = (p.frost / 100) * 0.10 * (glass === 'off' ? 0.5 : (glass === 'light' ? 0.75 : 1)) * (dark ? 1 : 0.32);
  root.style.setProperty('--fx-noise', matNoiseUri(noiseA));
  /* 暗淡 → 压暗叠层：只在暗色主题叠加；亮色主题叠黑会在白底上形成灰膜（顶栏/卡片发灰的根因），统一为 0 */
  var dimA = dark ? (p.dim / 100) * 0.5 : 0;
  root.style.setProperty('--mat-dim-a', dimA.toFixed(3));
  /* 边缘高亮 → 顶部 specular 层 + 1px 亮线 */
  var edgeA = (p.edge / 100) * 0.4 * dyn;
  root.style.setProperty('--mat-edge-a', edgeA.toFixed(3));
  root.style.setProperty('--mat-spec-layer', edgeA > 0.02
    ? 'linear-gradient(to bottom,' + matRgba(255, 255, 255, edgeA * 0.34) + ',' + matRgba(255, 255, 255, 0) + ' 34%)'
    : 'none');
  /* 局部放大扭曲 → 低频折射纹理层（overlay 混合，表面不平整感） */
  var refractA = (p.refract / 100) * 0.16 * dyn;
  root.style.setProperty('--mat-refract-layer', refractA > 0.012 ? matRefractUri(refractA) : 'none');
  /* 羽化 → 边缘向内柔焦渐晕（inset shadow 同色系，绝不裁切文字内容） */
  root.style.setProperty('--mat-feather-px', Math.round((p.feather / 100) * 22 * dyn) + 'px');
  root.style.setProperty('--mat-feather-shade', dark
    ? matRgba(0, 0, 0, (p.feather / 100) * 0.26 * (dyn || 0.4))
    : matRgba(255, 255, 255, (p.feather / 100) * 0.2 * (dyn || 0.4)));
  /* 角色透明度：材质基线 × 档位 × 暗淡调制 × 主题补偿 */
  var base = mat === 'glass' ? { nav: 56, card: 72, float: 46, replies: 28 }
    : mat === 'mica' ? { nav: 82, card: 90, float: 76, replies: 52 }
      : { nav: 68, card: 80, float: 60, replies: 38 };
  /* 亮色主题抬高不透明度下限：面板/卡片接近实体同色，避免透底后与页面背景产生色差；暗色保留材质透感 */
  function roleA(b, minLight) {
    var v = b + offBoost + (p.dim - 50) * 0.16 + (dark ? 0 : 14);
    if (!dark) v = Math.max(minLight, v);
    return Math.max(22, Math.min(dark ? 97 : 99, Math.round(v))) + '%';
  }
  root.style.setProperty('--alpha-nav', roleA(base.nav, 96));
  root.style.setProperty('--alpha-card', roleA(base.card, 97));
  root.style.setProperty('--alpha-float', roleA(base.float, 92));
  root.style.setProperty('--alpha-replies', roleA(base.replies, 86));
  /* 氛围光开启时面板更透一档（透出画布光） */
  var ambOn = settings.ambient !== 'off';
  var ambDelta = ambOn ? 10 : 0;
  function roleA2(b) {
    var v = b + offBoost + (p.dim - 50) * 0.16 + (dark ? 0 : 6) - ambDelta;
    return Math.max(20, Math.min(95, Math.round(v))) + '%';
  }
  root.style.setProperty('--alpha-nav-amb', roleA2(base.nav));
  root.style.setProperty('--alpha-card-amb', roleA2(base.card));
  /* 云母底纹 */
  materialRefreshMica();
  /* 屏幕方向/尺寸变化：底纹按新视口比例重新生成 */
  if (!materialState._resizeBound) {
    materialState._resizeBound = true;
    var rzT = 0;
    window.addEventListener('resize', function () {
      clearTimeout(rzT);
      rzT = setTimeout(function () { if (materialState.mat === 'mica') materialRefreshMica(); }, 300);
    }, { passive: true });
  }
  /* 氛围光模糊半径联动（磨砂参数映射画布内 blur） */
  if (typeof ambientSync === 'function') ambientSync();
  window.__matDebug = function () {
    return { mat: materialState.mat, p: materialState.p, glass: settings.glass, dark: dark };
  };
}
