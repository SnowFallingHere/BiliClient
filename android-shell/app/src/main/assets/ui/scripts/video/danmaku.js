/* ============ 视频弹幕：拉取 / 显示 / 发送 ============ */
var dmLayer = document.getElementById('dmLayer');
var dmToggle = document.getElementById('dmToggle');
var dmInput = document.getElementById('dmInput');
var dmSendBtn = document.getElementById('dmSendBtn');
var dmSettingsBtn = document.getElementById('dmSettingsBtn');
var dmSettingsPop = document.getElementById('dmSettingsPop');
var dmSheetMask = document.getElementById('dmSheetMask');
var dmSheetClose = document.getElementById('dmSheetClose');
var dmState = { enabled: true, list: [], index: 0, active: [], lanes: [], lastTime: 0, raf: 0, token: 0 };

function clearDmLayer() {
  dmLayer.innerHTML = '';
  dmState.active = [];
  dmState.index = 0;
  dmState.lanes = [];
  dmState.lastTime = 0;
}
function clearActiveDanmaku() {
  for (var x = 0; x < dmState.active.length; x++) {
    var ae = dmState.active[x].el;
    if (ae && ae.parentNode) ae.parentNode.removeChild(ae);
  }
  dmState.active = [];
  dmState.lanes = [];
}
function applyDanmakuOpacity() {
  var v = Number(settings.danmakuOpacity);
  if (!isFinite(v) || v <= 0) v = 1;
  dmLayer.style.opacity = String(Math.max(0.2, Math.min(1, v)));
}
applyDanmakuOpacity();
function getDanmakuFontSize() {
  var v = Number(settings.danmakuFontSize);
  if (!isFinite(v)) v = 25;
  return Math.max(10, Math.min(35, Math.round(v)));
}
function danmakuBlocked(text) {
  var s = String(text || '').trim();
  if (!s) return true;
  var raw = settings && settings.danmakuBlockWords ? String(settings.danmakuBlockWords) : '';
  if (raw.trim()) {
    var words = raw.split(/[,，\n]+/);
    var lower = s.toLowerCase();
    for (var i = 0; i < words.length; i++) {
      var kw = words[i].trim().toLowerCase();
      if (kw && lower.indexOf(kw) >= 0) return true;
    }
  }
  if (!settings || settings.danmakuBlockRepeated !== false) {
    var compact = s.replace(/[\s!！?？.。~～,，、]+/g, '');
    var chars = Array.prototype.slice.call(compact);
    if (chars.length >= 3) {
      var counts = {};
      var maxCount = 0;
      for (var j = 0; j < chars.length; j++) {
        counts[chars[j]] = (counts[chars[j]] || 0) + 1;
        if (counts[chars[j]] > maxCount) maxCount = counts[chars[j]];
      }
      if (maxCount / chars.length >= 0.8) return true;
    }
  }
  return false;
}
function dmSegHtml(group, current, options) {
  return '<div class="segmented">' + options.map(function (o) {
    return '<button type="button" class="seg-btn' + (current === o[0] ? ' active' : '') +
      '" data-dm-group="' + group + '" data-val="' + o[0] + '">' + o[1] + '</button>';
  }).join('') + '</div>';
}
function renderDmSettingsPop() {
  if (!dmSettingsPop) return;
  var fontSize = getDanmakuFontSize();
  var area = settings.danmakuArea || 'all';
  var repeat = settings.danmakuBlockRepeated !== false;
  var opacityVal = Number(settings.danmakuOpacity);
  if (!isFinite(opacityVal) || opacityVal <= 0) opacityVal = 1;
  opacityVal = Math.max(0.2, Math.min(1, opacityVal));
  var opacityPct = Math.round(opacityVal * 100);
  dmSettingsPop.innerHTML =
    '<div class="dm-set-row"><div class="setting-label">字号（10 ~ 35）</div>' +
      '<div class="dm-opacity-row"><input type="range" id="dmFontSizeInput" min="10" max="35" step="1" value="' + fontSize + '"><em id="dmFontSizeVal">' + fontSize + 'px</em></div>' +
    '</div>' +
    '<div class="dm-set-row"><div class="setting-label">透明度</div>' +
      '<div class="dm-opacity-row"><input type="range" id="dmOpacityInput" min="20" max="100" step="5" value="' + opacityPct + '"><em id="dmOpacityVal">' + opacityPct + '%</em></div>' +
    '</div>' +
    '<div class="dm-set-row"><div class="setting-label">显示范围</div>' +
      dmSegHtml('danmakuArea', area, [['top', '上半'], ['bottom', '下半'], ['all', '全部']]) +
    '</div>' +
    '<div class="dm-set-row dm-set-switch-row">' +
      '<span class="setting-label">屏蔽重复刷屏（如 hhhhhhhhhh、啊啊啊）</span>' +
      '<button type="button" class="dm-switch' + (repeat ? ' on' : '') + '" id="dmBlockRepeatBtn" role="switch" aria-checked="' + (repeat ? 'true' : 'false') + '" aria-label="屏蔽重复刷屏"></button>' +
    '</div>' +
    '<div class="dm-set-row"><div class="setting-label">屏蔽词（包含即隐藏，逗号分隔）</div>' +
      '<input type="text" class="dm-block-input" id="dmBlockWordsInput" placeholder="例如：666，哈哈哈" autocomplete="off" value="' + esc(settings.danmakuBlockWords || '') + '">' +
    '</div>' +
    '<div class="dm-set-tip">修改立即生效，仅影响本机显示</div>';
}
function stopDmLoop() {
  if (dmState.raf) { cancelAnimationFrame(dmState.raf); dmState.raf = 0; }
}
function decodeXmlEntities(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function parseDanmakuXml(xml) {
  var list = [];
  var re = /<d p="([^"]+)">([\s\S]*?)<\/d>/g;
  var m;
  while ((m = re.exec(xml))) {
    var parts = m[1].split(',');
    var text = decodeXmlEntities(m[2]).trim();
    if (!text) continue;
    var mode = Number(parts[1]) || 1;
    if (mode === 7 || mode === 8 || mode === 9) continue;
    list.push({
      time: parseFloat(parts[0]) || 0,
      mode: mode,
      fontsize: Number(parts[2]) || 25,
      color: Number(parts[3]) || 16777215,
      text: text
    });
  }
  list.sort(function (a, b) { return a.time - b.time; });
  return list;
}
async function loadDanmaku(cid, token) {
  dmState.token = token;
  dmState.list = [];
  dmState.active = [];
  dmState.index = 0;
  dmState.lanes = [];
  dmState.lastTime = 0;
  dmLayer.innerHTML = '';
  try {
    var res = await fetch('https://api.bilibili.com/x/v1/dm/list.so?oid=' + cid, { credentials: 'include', cache: 'no-store' });
    var xml = await res.text();
    if (token !== dmState.token) return;
    dmState.list = parseDanmakuXml(xml);
  } catch (e) {
    dmState.list = [];
  }
  startDmLoop();
}
function spawnDanmaku(item, t, W, H) {
  if (!dmState.enabled) return;
  if (danmakuBlocked(item.text)) return;
  var el = document.createElement('div');
  el.className = 'dm-item';
  el.textContent = item.text;
  el.style.color = '#' + ('000000' + (item.color || 16777215).toString(16)).slice(-6);
  /* 自定义字号 10~35px，统一覆盖弹幕自带的 18/25 字号 */
  var fontSize = getDanmakuFontSize();
  el.style.fontSize = fontSize + 'px';
  var laneHeight = fontSize + 10;
  var area = settings.danmakuArea || 'all';
  var areaTop = 0, areaHeight = H;
  if (area === 'top') areaHeight = H * 0.5;
  else if (area === 'bottom') { areaTop = H * 0.5; areaHeight = H - areaTop; }
  if (item.mode === 4 || item.mode === 5) {
    el.style.left = '50%';
    el.style.transform = 'translateX(-50%)';
    var staticTop = item.mode === 5
      ? (areaTop + 6)
      : Math.max(areaTop + 6, areaTop + areaHeight - fontSize - 12);
    el.style.top = staticTop + 'px';
    dmLayer.appendChild(el);
    dmState.active.push({ el: el, type: 'static', startTime: t });
    return;
  }
  var lanes = Math.max(1, Math.floor((areaHeight - 8) / laneHeight));
  el.style.transform = 'translateX(' + W + 'px)';
  el.style.top = '6px';
  dmLayer.appendChild(el);
  var width = el.offsetWidth || 80;
  var chosen = -1;
  for (var l = 0; l < lanes; l++) {
    if (!dmState.lanes[l] || dmState.lanes[l] <= t) { chosen = l; break; }
  }
  if (chosen < 0) {
    dmLayer.removeChild(el);
    return;
  }
  var speed = (W + width + 30) / 8;
  dmState.lanes[chosen] = t + (width + 36) / speed;
  el.style.top = (areaTop + 6 + chosen * laneHeight) + 'px';
  dmState.active.push({ el: el, type: 'scroll', startTime: t, speed: speed, width: width });
}
function startDmLoop() {
  stopDmLoop();
  function frame() {
    if (!state.overlayOpen) { dmState.raf = 0; return; }
    dmState.raf = requestAnimationFrame(frame);
    if (!dmState.enabled) return;
    var t = videoEl.currentTime || 0;
    if (dmState.lastTime && (t < dmState.lastTime - 0.3 || t > dmState.lastTime + 1.5)) {
      for (var x = 0; x < dmState.active.length; x++) {
        var ae = dmState.active[x].el;
        if (ae && ae.parentNode) ae.parentNode.removeChild(ae);
      }
      dmState.active = [];
      dmState.lanes = [];
      dmState.index = 0;
      while (dmState.index < dmState.list.length && dmState.list[dmState.index].time < t) dmState.index++;
    }
    dmState.lastTime = t;
    var W = dmLayer.clientWidth, H = dmLayer.clientHeight;
    if (!W || !H) return;
    while (dmState.index < dmState.list.length && dmState.list[dmState.index].time <= t) {
      var item = dmState.list[dmState.index++];
      if (t - item.time > 2) continue;
      spawnDanmaku(item, t, W, H);
    }
    for (var i = dmState.active.length - 1; i >= 0; i--) {
      var a = dmState.active[i];
      var elapsed = t - a.startTime;
      if (a.type === 'scroll') {
        var px = W - elapsed * a.speed;
        if (px < -a.width) {
          if (a.el.parentNode) a.el.parentNode.removeChild(a.el);
          dmState.active.splice(i, 1);
          continue;
        }
        a.el.style.transform = 'translateX(' + Math.round(px) + 'px)';
      } else if (elapsed > 4) {
        if (a.el.parentNode) a.el.parentNode.removeChild(a.el);
        dmState.active.splice(i, 1);
      }
    }
  }
  dmState.raf = requestAnimationFrame(frame);
}
dmToggle.addEventListener('click', function () {
  dmState.enabled = !dmState.enabled;
  dmToggle.classList.toggle('active', dmState.enabled);
  dmLayer.style.display = dmState.enabled ? 'block' : 'none';
  if (!dmState.enabled) clearActiveDanmaku();
});
function openDmSheet() {
  if (!dmSheetMask || !dmSettingsPop) return;
  renderDmSettingsPop();
  dmSheetMask.hidden = false;
  void dmSheetMask.offsetWidth;
  dmSheetMask.classList.add('show');
}
function closeDmSheet() {
  if (!dmSheetMask || dmSheetMask.hidden) return false;
  dmSheetMask.classList.remove('show');
  setTimeout(function () {
    if (!dmSheetMask.classList.contains('show')) dmSheetMask.hidden = true;
  }, 240);
  return true;
}
function hideDmSheetNow() {
  if (!dmSheetMask) return;
  dmSheetMask.classList.remove('show');
  dmSheetMask.hidden = true;
}
if (dmSettingsBtn && dmSettingsPop && dmSheetMask) {
  dmSettingsBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    openDmSheet();
  });
  if (dmSheetClose) dmSheetClose.addEventListener('click', function () { closeDmSheet(); });
  dmSheetMask.addEventListener('click', function (e) {
    if (e.target === dmSheetMask) closeDmSheet();
  });
  dmSettingsPop.addEventListener('click', function (e) {
    e.stopPropagation();
    var seg = e.target && e.target.closest ? e.target.closest('.seg-btn') : null;
    if (seg) {
      var group = seg.getAttribute('data-dm-group');
      var val = seg.getAttribute('data-val');
      if (group === 'danmakuSize') settings.danmakuSize = val;
      else if (group === 'danmakuArea') settings.danmakuArea = val;
      saveSettings();
      var segWrap = seg.parentNode;
      Array.prototype.forEach.call(segWrap.querySelectorAll('.seg-btn'), function (b) {
        b.classList.toggle('active', b === seg);
      });
      clearActiveDanmaku();
      return;
    }
    var sw = e.target && e.target.closest ? e.target.closest('#dmBlockRepeatBtn') : null;
    if (sw) {
      settings.danmakuBlockRepeated = !(settings.danmakuBlockRepeated !== false);
      saveSettings();
      sw.classList.toggle('on', settings.danmakuBlockRepeated);
      sw.setAttribute('aria-checked', settings.danmakuBlockRepeated ? 'true' : 'false');
      clearActiveDanmaku();
    }
  });
  dmSettingsPop.addEventListener('input', function (e) {
    if (!e.target) return;
    if (e.target.id === 'dmFontSizeInput') {
      var fsz = Math.max(10, Math.min(35, Math.round(Number(e.target.value) || 25)));
      settings.danmakuFontSize = fsz;
      saveSettings();
      var fem = document.getElementById('dmFontSizeVal');
      if (fem) fem.textContent = fsz + 'px';
      clearActiveDanmaku();
      return;
    }
    if (e.target.id === 'dmOpacityInput') {
      var op = Math.max(20, Math.min(100, Number(e.target.value) || 100)) / 100;
      settings.danmakuOpacity = op;
      saveSettings();
      applyDanmakuOpacity();
      var em = document.getElementById('dmOpacityVal');
      if (em) em.textContent = Math.round(op * 100) + '%';
      return;
    }
    if (e.target.id !== 'dmBlockWordsInput') return;
    settings.danmakuBlockWords = e.target.value;
    saveSettings();
    clearActiveDanmaku();
  });
  dmSettingsPop.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); try { e.target.blur(); } catch (err) {} }
  });
}
async function sendVideoDanmaku() {
  var msg = dmInput.value.trim();
  if (!msg) return;
  var csrf = getCookie('bili_jct');
  if (!csrf) { showToast('请先登录后再发送弹幕'); return; }
  if (!state.videoData) return;
  try {
    var body = new URLSearchParams();
    body.set('type', '1');
    body.set('oid', String(state.videoData.cid));
    body.set('msg', msg);
    body.set('bvid', state.videoData.bvid);
    body.set('progress', String(Math.round((videoEl.currentTime || 0) * 1000)));
    body.set('mode', '1');
    body.set('fontsize', '25');
    body.set('color', '16777215');
    body.set('csrf', csrf);
    var res = await fetch('https://api.bilibili.com/x/v2/dm/post', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    var json = await res.json();
    if (json.code !== 0) throw new Error(json.message || '发送失败');
    dmInput.value = '';
    showToast('弹幕已发送');
    var t = videoEl.currentTime || 0;
    dmState.list.push({ time: t, mode: 1, fontsize: 25, color: 16777215, text: msg });
    dmState.list.sort(function (a, b) { return a.time - b.time; });
    if (dmState.enabled) {
      var W = dmLayer.clientWidth, H = dmLayer.clientHeight;
      if (W && H) spawnDanmaku({ time: t, mode: 1, fontsize: 25, color: 16777215, text: msg }, t, W, H);
    }
  } catch (e) {
    showToast('发送失败：' + (e.message || e));
  }
}
dmSendBtn.addEventListener('click', sendVideoDanmaku);
dmInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendVideoDanmaku(); } });

tabRelatedBtn.addEventListener('click', function () { setTab('related'); });
tabCommentsBtn.addEventListener('click', function () {
  var already = currentVpTab === 'comments';
  setTab('comments');
  if (already && overlayScroll) {
    try { overlayScroll.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { overlayScroll.scrollTop = 0; }
  }
});
if (tabCollectionBtn) tabCollectionBtn.addEventListener('click', function () { setTab('collection'); });
vpBack.addEventListener('click', function () {
  if (vpPlayerWrap.classList.contains('vp-fullscreen')) { setFullscreen(false); return; }
  closeVideoOverlay();
});

