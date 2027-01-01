/* ============ 全站特效调度 fx：统一滚动状态 / 可见性暂停 / 性能降级 ============
 * 全站唯一的滚动状态机与装饰动画调度器。
 * - document 捕获阶段单监听收集所有滚动容器（scroll 不冒泡但捕获路径可达），避免各模块重复挂 scroll
 * - html 根状态类：.is-scrolling / .page-hidden / .performance-low（CSS 据此暂停动画/降级特效）
 * - IntersectionObserver 暂停视口外装饰动画（等级条扫光 / [data-fx-anim]）
 * - 模块通过 fx.onScrollStart / fx.onScrollEnd 订阅滚动事件（如氛围光停抓帧）
 * - 仅滚动期间运行轻量帧率采样，长帧过多时置 .performance-low
 */
var fx = (function () {
  var root = document.documentElement;
  var st = {
    scrolling: false,
    hidden: document.hidden,
    low: false,
    endTimer: 0,
    startCbs: [],
    endCbs: []
  };

  function fire(cbs) {
    for (var i = 0; i < cbs.length; i++) {
      try { cbs[i](); } catch (e) {}
    }
  }

  function endScroll() {
    st.endTimer = 0;
    if (!st.scrolling) return;
    st.scrolling = false;
    root.classList.remove('is-scrolling');
    fire(st.endCbs);
  }

  function onScrollCapture() {
    if (st.hidden) return;
    if (!st.scrolling) {
      st.scrolling = true;
      root.classList.add('is-scrolling');
      fire(st.startCbs);
      perfResume();
    }
    clearTimeout(st.endTimer);
    st.endTimer = setTimeout(endScroll, 200);
  }

  /* 单一捕获监听覆盖全页所有滚动容器 + 主文档滚动 */
  document.addEventListener('scroll', onScrollCapture, { capture: true, passive: true });

  /* 生命周期：WebView 后台时结束滚动状态并暂停装饰动画 */
  document.addEventListener('visibilitychange', function () {
    st.hidden = document.hidden;
    root.classList.toggle('page-hidden', st.hidden);
    if (st.hidden) {
      clearTimeout(st.endTimer);
      st.endTimer = 0;
      if (st.scrolling) endScroll();
      perfPause();
    }
  });

  /* ---------- 装饰动画可见性管理 ---------- */
  /* 观察对象：等级条扫光(.level-badge.hardcore::after) 与标记了 data-fx-anim 的节点。
     离开视口加 .fx-out（CSS: animation-play-state: paused），重新进入移除。 */
  var DECOR_SEL = '.level-badge.hardcore, [data-fx-anim]';
  var io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var el = entries[i].target;
        if (entries[i].isIntersecting) {
          if (el.classList.contains('fx-out')) el.classList.remove('fx-out');
        } else if (!el.classList.contains('fx-out')) {
          el.classList.add('fx-out');
        }
      }
    }, { rootMargin: '90px 0px' });
  }
  function scanDecor() {
    if (!io) return;
    var list;
    try { list = document.querySelectorAll(DECOR_SEL); } catch (e) { return; }
    for (var i = 0; i < list.length; i++) {
      if (!list[i].__fxObs && list[i].isConnected) {
        list[i].__fxObs = true;
        io.observe(list[i]);
      }
    }
  }
  function unobserveSubtree(node) {
    if (!io) return;
    var all;
    if (node.__fxObs) { node.__fxObs = false; io.unobserve(node); }
    if (node.querySelectorAll) {
      try { all = node.querySelectorAll(DECOR_SEL); } catch (e) { return; }
      for (var i = 0; i < all.length; i++) {
        if (all[i].__fxObs) { all[i].__fxObs = false; io.unobserve(all[i]); }
      }
    }
  }
  var scanTimer = 0;
  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(function () { scanTimer = 0; scanDecor(); }, 260);
  }
  if ('MutationObserver' in window && document.body) {
    var mo = new MutationObserver(function (muts) {
      var touched = false;
      for (var i = 0; i < muts.length; i++) {
        var rm = muts[i].removedNodes;
        for (var j = 0; j < rm.length; j++) {
          if (rm[j].nodeType === 1) { unobserveSubtree(rm[j]); touched = true; }
        }
        if (muts[i].addedNodes.length) touched = true;
      }
      if (touched) scheduleScan();
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  scanDecor();

  /* ---------- 滚动期轻量帧率采样 → performance-low ---------- */
  /* 平均帧间隔 > 26ms 持续 2 轮 → 降级；恢复 < 18ms 持续 3 轮 → 解除。仅在滚动期间采样。 */
  var perf = { raf: 0, last: 0, samples: [], lowStreak: 0, okStreak: 0 };
  function perfTick(ts) {
    perf.raf = 0;
    if (!st.scrolling || st.hidden) { perf.last = 0; perf.samples.length = 0; return; }
    if (perf.last) {
      var d = ts - perf.last;
      if (d > 0 && d < 250) {
        perf.samples.push(d);
        if (perf.samples.length > 40) perf.samples.shift();
      }
    }
    perf.last = ts;
    if (perf.samples.length >= 24) {
      var sum = 0;
      for (var i = 0; i < perf.samples.length; i++) sum += perf.samples[i];
      var avg = sum / perf.samples.length;
      if (avg > 26) {
        perf.lowStreak++; perf.okStreak = 0;
        if (perf.lowStreak >= 2 && !st.low) {
          st.low = true;
          root.classList.add('performance-low');
        }
      } else if (avg < 18) {
        perf.okStreak++; perf.lowStreak = 0;
        if (perf.okStreak >= 3 && st.low) {
          st.low = false;
          root.classList.remove('performance-low');
        }
      }
    }
    perf.raf = requestAnimationFrame(perfTick);
  }
  function perfResume() {
    perf.last = 0;
    perf.samples.length = 0;
    if (!perf.raf) perf.raf = requestAnimationFrame(perfTick);
  }
  function perfPause() {
    if (perf.raf) { cancelAnimationFrame(perf.raf); perf.raf = 0; }
    perf.last = 0;
    perf.samples.length = 0;
  }

  var api = {
    isScrolling: function () { return st.scrolling; },
    isHidden: function () { return st.hidden; },
    isLow: function () { return st.low; },
    onScrollStart: function (fn) { if (typeof fn === 'function') st.startCbs.push(fn); },
    onScrollEnd: function (fn) { if (typeof fn === 'function') st.endCbs.push(fn); },
    rescan: scheduleScan
  };
  window.__fxDebug = function () {
    return {
      scrolling: st.scrolling, hidden: st.hidden, low: st.low,
      observed: io ? ioCount() : -1
    };
  };
  function ioCount() {
    var n = 0;
    var list = document.querySelectorAll(DECOR_SEL);
    for (var i = 0; i < list.length; i++) if (list[i].__fxObs) n++;
    return n;
  }
  return api;
})();
