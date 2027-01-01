(function () {
  'use strict';

  var STYLE_ID = 'bili-mobile-adapt-style';
  // B 站桌面版最小布局宽度是 1100px，按 1100 作为视口宽度整页等比缩放到手机屏幕，消除横向滚动
  var VIEWPORT = 'width=1100';

  function force(selector, styles) {
    var nodes = document.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      for (var prop in styles) {
        if (Object.prototype.hasOwnProperty.call(styles, prop) && el.style.getPropertyValue(prop) !== styles[prop]) {
          el.style.setProperty(prop, styles[prop], 'important');
        }
      }
    }
  }

  function ensureViewport() {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'viewport');
      (document.head || document.documentElement).appendChild(meta);
    }
    if (meta.getAttribute('content') !== VIEWPORT) {
      meta.setAttribute('content', VIEWPORT);
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '/* 顶栏在视频页等固定布局下会宽出 20px，统一收进视口 */',
      '.bili-header__menu { width: 100% !important; max-width: 100vw !important; box-sizing: border-box !important; }',
      '/* 首页推荐：4 列改 2 列，卡片与标题放大 */',
      '.container.is-version8 { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; width: 100% !important; }',
      '.container.is-version8 .bili-video-card { width: auto !important; }',
      '.container.is-version8 .bili-video-card__info--tit { font-size: 20px !important; line-height: 1.35 !important; }',
      '.container.is-version8 .recommended-swipe { width: 100% !important; }',
      '.container.is-version8 .recommended-swipe-shim { grid-template-columns: 1fr 1fr !important; width: 100% !important; }',
      '.container.is-version8 .recommended-swipe-core, .container.is-version8 .recommended-swipe-body, .container.is-version8 .recommended-swipe-body-normal, .container.is-version8 .carousel-container { width: 100% !important; }',
      '/* 视频页标题放大（只改文字，不碰官方播放器结构） */',
      '.video-info-title { font-size: 24px !important; line-height: 1.35 !important; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function hideDownloadEntries() {
    var entries = document.querySelectorAll('.left-entry__item, .download-client-trigger');
    for (var i = 0; i < entries.length; i++) {
      var el = entries[i];
      if (el.style.getPropertyValue('display') === 'none') {
        continue;
      }
      if (el.classList.contains('download-client-trigger') || (el.textContent || '').indexOf('下载客户端') >= 0) {
        el.style.setProperty('display', 'none', 'important');
      }
    }
  }

  // 视频页保持官方页面与官方播放器原样，只做顶部布局约束，不做任何播放器尺寸改写
  function fixVideoHeaderOverflow() {
    force('#mirror-vdcon', { 'box-sizing': 'border-box' });
  }

  function apply() {
    if (!document.body) {
      return;
    }
    ensureViewport();
    ensureStyle();
    hideDownloadEntries();
    fixVideoHeaderOverflow();
  }

  // 首次注入 + 短延迟重试（Vue 内容可能晚于 onPageFinished 渲染）
  apply();
  setTimeout(apply, 400);
  setTimeout(apply, 1200);

  // SPA 路由切换后重新应用
  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function () {
      var result = original.apply(this, arguments);
      setTimeout(apply, 300);
      return result;
    };
  });
  window.addEventListener('popstate', function () {
    setTimeout(apply, 300);
  });

  // 低频兜底：样式节点被框架重建时补齐
  setInterval(function () {
    if (!document.getElementById(STYLE_ID)) {
      ensureStyle();
    }
    hideDownloadEntries();
  }, 1500);
})();
