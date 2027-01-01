/* ---------- 视频氛围光（全局：按设定帧率抽取视频帧，低分辨率画布内完成模糊+亮度，放大作为整页背景） ----------
 * 性能策略（fx 治理）：
 * - backing store 约 1/8 屏高（120px），CSS 显示尺寸不变，模糊/亮度在画布内 ctx.filter 完成，CSS 不再全尺寸 blur
 * - 帧率按 glass 档位收敛：off=静态一帧 / light=min(用户,8) / full=min(用户,20)
 * - 优先 requestVideoFrameCallback（带间隔节流），不支持时回退 rAF；源切换用代数 token 防旧回调污染
 * - 滚动期间（fx.isScrolling）立即停抓帧：保留最后一帧、不清画布、停 rAF/rvfc；滚动结束后平滑恢复
 */
var ambientLayerEl = document.getElementById('vpAmbientLayer');
var ambientCanvasEl = document.getElementById('vpAmbientCanvas');
var ambientBarCanvasEl = document.getElementById('vpBarCanvas');
var ambientBarCtx = null;
var ambientState = {
  raf: 0, rvfc: 0, running: false, gen: 0,
  ctx: null, lastTs: 0, hasFrame: false, draws: 0, lastDrawAt: 0,
  scrollHold: false
};
/* ctx.filter 能力检测：不支持时给 html 加 fx-ambient-cssblur，由 CSS 回退 blur */
var ambientCtxFilterOk = (function () {
  try {
    var c = document.createElement('canvas').getContext('2d');
    return c && typeof c.filter === 'string';
  } catch (e) { return false; }
})();
if (!ambientCtxFilterOk) document.documentElement.classList.add('fx-ambient-cssblur');

function ambientEnabled() {
  return !!(settings && settings.ambient !== 'off' && state.overlayOpen);
}
/* glass 档位帧率上限：off 静态、light 8、full 20；用户选择 10/25/32 会被上限收敛 */
function ambientFpsValue() {
  var glass = settings && settings.glass;
  if (glass === 'off') return 0;
  var cap = glass === 'full' ? 20 : 8;
  var f = Number(settings && settings.ambientFps);
  if (f !== 10 && f !== 25 && f !== 32) f = 10;
  return Math.min(f, cap);
}
function ambientCanLoop() {
  return !!(ambientEnabled() && ambientFpsValue() > 0 && videoEl && !videoEl.paused &&
    !videoEl.ended && !document.hidden && !(player && player.suspended) && !ambientState.scrollHold);
}
function ambientEnsureCanvas() {
  if (!ambientCanvasEl) return;
  var vw = Math.max(1, window.innerWidth || 412);
  var vh = Math.max(1, window.innerHeight || 818);
  // 氛围光抽帧约屏高 1/7（≈120px，约 1/6~1/8 区间），模糊已在画布内完成，CSS 仅放大显示
  var ch = 120;
  var cw = Math.max(1, Math.round(ch * vw / vh));
  if (ambientCanvasEl.width !== cw || ambientCanvasEl.height !== ch) {
    ambientCanvasEl.width = cw;
    ambientCanvasEl.height = ch;
    ambientState.ctx = null;
    ambientState.hasFrame = false;
  }
}
function ambientFilterCss() {
  // 画布空间模糊半径随「磨砂」参数联动（material.js 计算），低分辨率 backing 放大后柔和过渡
  var frost = materialState && isFinite(materialState.p && materialState.p.frost) ? materialState.p.frost : 55;
  var blur = 2 + (frost / 100) * 3;
  var dark = document.documentElement.getAttribute('data-base') === 'dark';
  return 'blur(' + blur.toFixed(1) + 'px) brightness(' + (dark ? '0.58' : '0.82') + ')';
}
function ambientDrawFrame() {
  if (!ambientEnabled() || !ambientCanvasEl || !videoEl) return false;
  if (videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) return false;
  ambientEnsureCanvas();
  try {
    if (!ambientState.ctx) ambientState.ctx = ambientCanvasEl.getContext('2d');
    var ctx = ambientState.ctx;
    var cw = ambientCanvasEl.width, ch = ambientCanvasEl.height;
    var vw = videoEl.videoWidth, vh = videoEl.videoHeight;
    var ta = cw / ch, va = vw / vh;
    var sx = 0, sy = 0, sw = vw, sh = vh;
    // 居中裁切铺满背景（cover），画布内一次性完成模糊 + 压暗
    if (va > ta) { sw = vh * ta; sx = (vw - sw) / 2; }
    else if (va < ta) { sh = vw / ta; sy = (vh - sh) / 2; }
    if (ambientCtxFilterOk) ctx.filter = ambientFilterCss();
    ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, cw, ch);
    if (ambientCtxFilterOk) ctx.filter = 'none';
    if (ambientBarCanvasEl) {
      if (ambientBarCanvasEl.width !== cw || ambientBarCanvasEl.height !== ch) {
        ambientBarCanvasEl.width = cw;
        ambientBarCanvasEl.height = ch;
        ambientBarCtx = null;
      }
      if (!ambientBarCtx) ambientBarCtx = ambientBarCanvasEl.getContext('2d');
      if (ambientBarCtx) {
        try { ambientBarCtx.drawImage(ambientCanvasEl, 0, 0); } catch (e) {}
      }
    }
    ambientState.hasFrame = true;
    ambientState.draws += 1;
    ambientState.lastDrawAt = Date.now();
    return true;
  } catch (e) {
    return false;
  }
}
/* ---------- 循环调度：rvfc 优先（按视频帧到来，节流至目标帧率），降级 rAF ---------- */
function ambientStopLoop() {
  ambientState.running = false;
  if (ambientState.raf) {
    cancelAnimationFrame(ambientState.raf);
    ambientState.raf = 0;
  }
  // rvfc 无取消 API：置 running=false，回调检查后代入
  ambientState.rvfc = 0;
  ambientState.lastTs = 0;
}
function ambientSchedule() {
  if (!ambientState.running || !ambientCanLoop()) { ambientState.running = false; return; }
  if (videoEl && typeof videoEl.requestVideoFrameCallback === 'function') {
    if (!ambientState.rvfc) {
      ambientState.rvfc = 1;
      videoEl.requestVideoFrameCallback(ambientOnVideoFrame);
    }
  } else if (!ambientState.raf) {
    ambientState.raf = requestAnimationFrame(ambientRafStep);
  }
}
function ambientOnVideoFrame(now) {
  ambientState.rvfc = 0;
  if (!ambientState.running || !ambientCanLoop()) { ambientState.running = false; return; }
  var interval = 1000 / ambientFpsValue();
  if (!ambientState.lastTs) ambientState.lastTs = now - interval;
  if (now - ambientState.lastTs >= interval - 1) {
    ambientState.lastTs = now;
    ambientDrawFrame();
  }
  ambientSchedule();
}
function ambientRafStep(ts) {
  ambientState.raf = 0;
  if (!ambientState.running || !ambientCanLoop()) { ambientState.running = false; return; }
  var interval = 1000 / ambientFpsValue();
  if (!ambientState.lastTs) ambientState.lastTs = ts - interval;
  if (ts - ambientState.lastTs >= interval - 1) {
    ambientState.lastTs = ts;
    ambientDrawFrame();
  }
  ambientState.raf = requestAnimationFrame(ambientRafStep);
}
function ambientStartLoop() {
  if (ambientState.running || !ambientCanLoop()) return;
  ambientState.running = true;
  ambientState.gen += 1;
  ambientSchedule();
}
/* ---------- 滚动联动：滚动即停抓帧（保留最后一帧），停滚 200ms 后由 fx 回调恢复 ---------- */
if (window.fx) {
  fx.onScrollStart(function () {
    if (!ambientEnabled()) return;
    ambientState.scrollHold = true;
    ambientStopLoop(); // 保留最后一帧，不清空画布
  });
  fx.onScrollEnd(function () {
    if (!ambientEnabled()) return;
    ambientState.scrollHold = false;
    if (ambientCanLoop()) ambientStartLoop();
  });
}
function ambientSync() {
  var on = ambientEnabled();
  if (ambientLayerEl) ambientLayerEl.hidden = !on;
  if (!on) {
    ambientStopLoop();
    ambientState.hasFrame = false;
    return;
  }
  ambientEnsureCanvas();
  ambientDrawFrame();
  ambientStopLoop();
  if (ambientCanLoop()) ambientStartLoop();
}
function ambientCleanup() {
  ambientStopLoop();
  ambientState.scrollHold = false;
  ambientState.hasFrame = false;
  if (ambientLayerEl) ambientLayerEl.hidden = true;
}
window.__ambientDebug = function () {
  return {
    on: ambientEnabled(), fps: ambientFpsValue(),
    layerHidden: ambientLayerEl ? ambientLayerEl.hidden : null,
    canvas: ambientCanvasEl ? { w: ambientCanvasEl.width, h: ambientCanvasEl.height } : null,
    draws: ambientState.draws, hasFrame: ambientState.hasFrame, lastDrawAt: ambientState.lastDrawAt,
    raf: !!ambientState.raf, rvfc: !!ambientState.rvfc, running: ambientState.running,
    scrollHold: ambientState.scrollHold, ctxFilter: ambientCtxFilterOk,
    videoPaused: videoEl ? videoEl.paused : null,
    readyState: videoEl ? videoEl.readyState : null,
    suspended: !!(player && player.suspended)
  };
};
videoEl.addEventListener('loadeddata', function () {
  // 换源：递增代数使旧 rvfc/回调失效，再同步新帧
  ambientState.gen += 1;
  ambientSync();
});
videoEl.addEventListener('canplay', ambientSync);
videoEl.addEventListener('playing', ambientSync);
videoEl.addEventListener('play', ambientSync);
videoEl.addEventListener('pause', ambientSync);
videoEl.addEventListener('ended', ambientSync);
videoEl.addEventListener('seeked', ambientSync);
window.addEventListener('resize', function () {
  if (!ambientEnabled()) return;
  ambientEnsureCanvas();
  ambientSync();
});
