/* ---------- 多语言：内置常用词 + B 站 Index-Translate 免费接口翻译其余 UI 文案 ---------- */
var I18N_CACHE_KEY = 'bili_i18n_cache_v1';
var I18N_LANG_NAMES = { en: 'English', ja: 'Japanese', ko: 'Korean' };
var I18N_BUILTIN = {
  en: {
    '哔哩哔哩': 'bilibili', '首页': 'Home', '直播': 'Live', '个人': 'Me', '设置': 'Settings',
    '通用': 'General', '外观与实验': 'Appearance & Experiments', '插件': 'Plugins',
    '语言（全局界面文字）': 'Language (UI)', '储存空间': 'Storage', '开屏图片替换': 'Splash Image',
    '刷新': 'Refresh', '清理缓存': 'Clear Cache', '选择图片': 'Choose Image', '恢复默认': 'Reset',
    '返回': 'Back', '完成': 'Done', '关注': 'Follow', '已关注': 'Following',
    '点赞': 'Like', '投币': 'Coin', '收藏': 'Favorite', '偏好': 'Prefer', '评论': 'Comments',
    '发送': 'Send', '回复': 'Reply', '展开': 'More', '收起': 'Less'
  },
  ja: {
    '哔哩哔哩': 'ビリビリ', '首页': 'ホーム', '直播': 'ライブ', '个人': 'マイ', '设置': '設定',
    '通用': '一般', '外观与实验': '外観と実験', '插件': 'プラグイン',
    '语言（全局界面文字）': '言語（UI）', '储存空间': 'ストレージ', '开屏图片替换': 'スプラッシュ画像',
    '刷新': '更新', '清理缓存': 'キャッシュ削除', '选择图片': '画像を選択', '恢复默认': 'デフォルトに戻す',
    '返回': '戻る', '完成': '完了', '关注': 'フォロー', '已关注': 'フォロー中',
    '点赞': 'いいね', '投币': 'コイン', '收藏': 'お気に入り', '偏好': '優先', '评论': 'コメント',
    '发送': '送信', '回复': '返信', '展开': '展開', '收起': '閉じる'
  },
  ko: {
    '哔哩哔哩': '빌리빌리', '首页': '홈', '直播': '라이브', '个人': '내 정보', '设置': '설정',
    '通用': '일반', '外观与实验': '외관 및 실험', '插件': '플러그인',
    '语言（全局界面文字）': '언어(UI)', '储存空间': '저장 공간', '开屏图片替换': '스플래시 이미지',
    '刷新': '새로고침', '清理缓存': '캐시 정리', '选择图片': '이미지 선택', '恢复默认': '기본값',
    '返回': '뒤로', '完成': '완료', '关注': '팔로우', '已关注': '팔로잉',
    '点赞': '좋아요', '投币': '코인', '收藏': '즐겨찾기', '偏好': '선호', '评论': '댓글',
    '发送': '보내기', '回复': '답글', '展开': '더보기', '收起': '접기'
  }
};
var i18nCache = (function () {
  try { return JSON.parse(localStorage.getItem(I18N_CACHE_KEY) || '{}') || {}; } catch (e) { return {}; }
})();
var i18nState = { lang: 'zh', applying: false, refreshing: false, busy: false, queue: [], queued: {}, flushTimer: 0, refreshTimer: 0, failedUntil: 0, observer: null };
var i18nNodeState = new WeakMap();
var i18nPhState = new WeakMap();
function i18nSaveCache() { try { localStorage.setItem(I18N_CACHE_KEY, JSON.stringify(i18nCache)); } catch (e) {} }
function i18nExcluded(el) {
  if (!el || !el.closest) return false;
  return !!el.closest('.no-i18n,#dmToggle,[data-setting-group="language"],.card-title,.card-meta,.comment-text,.comment-user,.comment-badges,.comment-replies,.comment-actions,.vp-title,.vp-meta,.flow-title,.flow-meta,.flow-up-name,.flow-up-name-row,.up-name,.up-sign,.up-uid,.up-col-name,.up-col-desc,.p-title,.p-meta,.p-follow-main,.search-title,.search-meta,.rel-info,.lr-info,.user-content,script,style,noscript,textarea,select');
}
function i18nGetTranslated(lang, key) {
  var c = i18nCache[lang] || {};
  if (c[key]) return c[key];
  if (I18N_BUILTIN[lang] && I18N_BUILTIN[lang][key]) return I18N_BUILTIN[lang][key];
  return '';
}
function i18nQueueKey(lang, key) {
  if (!key || !lang || lang === 'zh') return;
  var qk = lang + '\u0001' + key;
  if (i18nState.queued[qk]) return;
  i18nState.queued[qk] = true;
  i18nState.queue.push({ lang: lang, key: key });
  clearTimeout(i18nState.flushTimer);
  i18nState.flushTimer = setTimeout(i18nFlush, 110);
}
function i18nRequest(lang, keys) {
  var prompt = 'Translate this JSON array of UI strings into ' + (I18N_LANG_NAMES[lang] || lang) + '. Keep the same array length and order. Output only the JSON array of translated strings, no explanation, no markdown:\n' + JSON.stringify(keys);
  return fetch('https://index-translate.bilibili.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'Index-Translate-2B',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
      max_tokens: 2048,
      chat_template_kwargs: { enable_thinking: false }
    })
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(function (res) {
    var content = (res && res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content) || '';
    content = String(content).replace(/^[\s\S]*?<\/think>/, '').trim();
    var arr = null;
    try { arr = JSON.parse(content); } catch (e) {
      var m = content.match(/\[[\s\S]*\]/);
      if (m) { try { arr = JSON.parse(m[0]); } catch (e2) {} }
    }
    if (!Array.isArray(arr) || arr.length !== keys.length) throw new Error('翻译结果格式异常');
    var map = {};
    keys.forEach(function (k, i) { if (typeof arr[i] === 'string') map[k] = arr[i].trim(); });
    return map;
  });
}
function i18nFlush() {
  if (i18nState.busy || !i18nState.queue.length) return;
  if (i18nState.failedUntil && Date.now() < i18nState.failedUntil) return;
  var lang = i18nState.queue[0].lang;
  if (lang !== i18nState.lang) {
    i18nState.queue = i18nState.queue.filter(function (it) { return it.lang === i18nState.lang; });
    if (!i18nState.queue.length) return;
    lang = i18nState.queue[0].lang;
  }
  var keys = [];
  while (i18nState.queue.length && keys.length < 30) {
    var it = i18nState.queue.shift();
    if (it.lang !== lang) continue;
    keys.push(it.key);
  }
  if (!keys.length) return;
  i18nState.busy = true;
  i18nRequest(lang, keys).then(function (map) {
    i18nState.busy = false;
    if (!i18nCache[lang]) i18nCache[lang] = {};
    Object.keys(map).forEach(function (k) { i18nCache[lang][k] = map[k]; delete i18nState.queued[lang + '\u0001' + k]; });
    i18nSaveCache();
    if (i18nState.lang === lang) i18nRefreshDocument();
    if (i18nState.queue.length) setTimeout(i18nFlush, 40);
  }, function () {
    i18nState.busy = false;
    keys.forEach(function (k) { delete i18nState.queued[lang + '\u0001' + k]; });
    i18nState.failedUntil = Date.now() + 30000;
  });
}
function i18nApplyTextNode(node, lang) {
  var cur = node.nodeValue || '';
  var rec = i18nNodeState.get(node);
  if (lang === 'zh') {
    if (rec && rec.applied === cur) node.nodeValue = rec.original;
    i18nNodeState.delete(node);
    return;
  }
  var orig = (rec && rec.applied === cur) ? rec.original : cur;
  if (!orig || !/[\u4e00-\u9fff]/.test(orig)) return;
  var m = orig.match(/^(\s*)([\s\S]*?)(\s*)$/);
  var key = m[2];
  if (!key) return;
  var tr = i18nGetTranslated(lang, key);
  if (tr) {
    var nv = m[1] + tr + m[3];
    if (node.nodeValue !== nv) {
      i18nState.applying = true;
      node.nodeValue = nv;
      i18nState.applying = false;
    }
    i18nNodeState.set(node, { lang: lang, original: orig, applied: nv });
  } else {
    i18nNodeState.set(node, { lang: lang, original: orig, applied: cur });
    i18nQueueKey(lang, key);
  }
}
function i18nRefreshDocument() {
  if (i18nState.refreshing || !document.body) return;
  i18nState.refreshing = true;
  try {
    var lang = i18nState.lang;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var nodes = [];
    var n;
    while ((n = walker.nextNode())) {
      var p = n.parentElement;
      if (!p || i18nExcluded(p)) continue;
      var val = n.nodeValue || '';
      if (!i18nNodeState.has(n) && !/[\u4e00-\u9fff]/.test(val)) continue;
      nodes.push(n);
    }
    for (var i = 0; i < nodes.length; i++) i18nApplyTextNode(nodes[i], lang);
    // placeholder 属性也跟随语言
    var phEls = document.querySelectorAll('input[placeholder],textarea[placeholder]');
    for (var j = 0; j < phEls.length; j++) {
      var el = phEls[j];
      var curPh = el.getAttribute('placeholder') || '';
      var rec = i18nPhState.get(el);
      if (lang === 'zh') {
        if (rec && rec.applied === curPh) el.setAttribute('placeholder', rec.original);
        i18nPhState.delete(el);
        continue;
      }
      var origPh = (rec && rec.applied === curPh) ? rec.original : curPh;
      if (!origPh || !/[\u4e00-\u9fff]/.test(origPh)) continue;
      var trPh = i18nGetTranslated(lang, origPh);
      if (trPh) {
        if (curPh !== trPh) el.setAttribute('placeholder', trPh);
        i18nPhState.set(el, { lang: lang, original: origPh, applied: trPh });
      } else {
        i18nPhState.set(el, { lang: lang, original: origPh, applied: curPh });
        i18nQueueKey(lang, origPh);
      }
    }
  } finally {
    i18nState.refreshing = false;
  }
  if (typeof navSyncLiquid === 'function') navSyncLiquid();
}
function i18nSetupObserver() {
  if (i18nState.observer || !document.body || !window.MutationObserver) return;
  i18nState.observer = new MutationObserver(function () {
    if (i18nState.applying || i18nState.lang === 'zh') return;
    clearTimeout(i18nState.refreshTimer);
    i18nState.refreshTimer = setTimeout(function () {
      i18nRefreshDocument();
      refreshAllContentTranslations();
    }, 80);
  });
  i18nState.observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
function applyLanguage(lang) {
  lang = (lang === 'en' || lang === 'ja' || lang === 'ko') ? lang : 'zh';
  i18nState.lang = lang;
  commentTransState.queue = [];
  commentTransState.queued = {};
  commentTransState.failedUntil = 0;
  commentTransState.failCount = 0;
  clearTimeout(commentTransState.timer);
  try { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang; } catch (e) {}
  if (lang === 'zh') {
    i18nState.queue = [];
    i18nState.queued = {};
    i18nRefreshDocument();
    refreshAllContentTranslations();
    return;
  }
  i18nSetupObserver();
  i18nRefreshDocument();
  refreshAllContentTranslations();
}

/* ---------- 评论 / 回复正文 / 视频标题 AI 翻译（Index-Translate，按语言缓存） ---------- */
var COMMENT_TRANS_KEY = 'bili_i18n_comment_cache_v1';
var commentTransCache = (function () {
  try { return JSON.parse(localStorage.getItem(COMMENT_TRANS_KEY) || '{}') || {}; } catch (e) { return {}; }
})();
var commentTransState = { queue: [], queued: {}, busy: false, failedUntil: 0, failCount: 0, timer: 0 };
function saveCommentTransCache() {
  try { localStorage.setItem(COMMENT_TRANS_KEY, JSON.stringify(commentTransCache)); } catch (e) {}
}
function getCommentTrans(lang, text) {
  return (commentTransCache[lang] && commentTransCache[lang][text]) || '';
}
function commentTransRequest(lang, texts) {
  var prompt = 'Translate this JSON array of Chinese texts (video titles and user comments) into ' + (I18N_LANG_NAMES[lang] || lang) + '. Keep the same array length and order. Translate every element into the target language. Output only the JSON array of translated strings, no explanation, no markdown:\n' + JSON.stringify(texts);
  var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  var timeoutId = 0;
  var opts = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'Index-Translate-2B',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
      max_tokens: 4096,
      chat_template_kwargs: { enable_thinking: false }
    })
  };
  if (ctrl) {
    opts.signal = ctrl.signal;
    timeoutId = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 25000);
  }
  return fetch('https://index-translate.bilibili.com/v1/chat/completions', opts).then(function (r) {
    clearTimeout(timeoutId);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }, function (err) {
    clearTimeout(timeoutId);
    throw err;
  }).then(function (res) {
    var content = (res && res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content) || '';
    content = String(content).replace(/^[\s\S]*?<\/think>/, '').trim();
    var arr = null;
    try { arr = JSON.parse(content); } catch (e) {
      var m = content.match(/\[[\s\S]*\]/);
      if (m) { try { arr = JSON.parse(m[0]); } catch (e2) {} }
    }
    if (!Array.isArray(arr) || arr.length !== texts.length) throw new Error('翻译结果格式异常');
    var map = {};
    texts.forEach(function (t, i) { if (typeof arr[i] === 'string') map[t] = arr[i].trim(); });
    return map;
  });
}
function enqueueContentTranslation(lang, msg) {
  if (!msg || !lang || lang === 'zh') return;
  var key = lang + '\u0001' + msg;
  if (!commentTransState.queued[key]) {
    commentTransState.queued[key] = true;
    commentTransState.queue.push({ lang: lang, msg: msg });
  }
  var delay = commentTransState.failedUntil && commentTransState.failedUntil > Date.now()
    ? Math.max(120, commentTransState.failedUntil - Date.now() + 60)
    : 160;
  clearTimeout(commentTransState.timer);
  commentTransState.timer = setTimeout(commentTransFlush, delay);
}
function commentTransFlush() {
  if (commentTransState.busy || !commentTransState.queue.length) return;
  var lang = i18nState.lang;
  if (lang === 'zh') { commentTransState.queue = []; return; }
  var wait = commentTransState.failedUntil ? commentTransState.failedUntil - Date.now() : 0;
  if (wait > 0) {
    clearTimeout(commentTransState.timer);
    commentTransState.timer = setTimeout(commentTransFlush, wait + 60);
    return;
  }
  commentTransState.queue = commentTransState.queue.filter(function (it) { return it.lang === lang; });
  if (!commentTransState.queue.length) return;
  var batch = [], chars = 0;
  while (commentTransState.queue.length && batch.length < 8) {
    var it = commentTransState.queue.shift();
    if (it.lang !== lang) continue;
    if (batch.length && chars + it.msg.length > 2600) {
      commentTransState.queue.unshift(it);
      break;
    }
    batch.push(it.msg);
    chars += it.msg.length;
  }
  if (!batch.length) return;
  commentTransState.busy = true;
  commentTransRequest(lang, batch).then(function (map) {
    commentTransState.busy = false;
    commentTransState.failCount = 0;
    commentTransState.failedUntil = 0;
    if (!commentTransCache[lang]) commentTransCache[lang] = {};
    batch.forEach(function (msg) {
      if (map[msg]) commentTransCache[lang][msg] = map[msg];
      delete commentTransState.queued[lang + '\u0001' + msg];
    });
    saveCommentTransCache();
    if (i18nState.lang === lang) refreshAllContentTranslations();
    if (commentTransState.queue.length) {
      clearTimeout(commentTransState.timer);
      commentTransState.timer = setTimeout(commentTransFlush, 220);
    }
  }, function () {
    commentTransState.busy = false;
    if (i18nState.lang === lang) {
      var retry = batch.filter(function (msg) {
        return commentTransState.queued[lang + '\u0001' + msg];
      }).map(function (msg) { return { lang: lang, msg: msg }; });
      commentTransState.queue = retry.concat(commentTransState.queue);
      commentTransState.failCount++;
      var delay = Math.min(8000, 1200 * Math.pow(1.8, commentTransState.failCount - 1));
      commentTransState.failedUntil = Date.now() + delay;
      clearTimeout(commentTransState.timer);
      commentTransState.timer = setTimeout(commentTransFlush, delay + 60);
    } else {
      batch.forEach(function (msg) { delete commentTransState.queued[lang + '\u0001' + msg]; });
      if (commentTransState.queue.length) setTimeout(commentTransFlush, 60);
    }
  });
}
function queueCommentTranslation(el) {
  if (!el || !el._origMsg) return;
  var lang = i18nState.lang;
  if (lang === 'zh') return;
  var msg = el._origMsg;
  if (!msg || !/[\u4e00-\u9fff]/.test(msg)) {
    if (el._translatedLang !== 'zh') {
      el._translatedLang = 'zh';
      applyCommentDisplayText(el, msg, el._origEmote);
    }
    return;
  }
  if (el._translatedLang === lang) return;
  var cached = getCommentTrans(lang, msg);
  if (cached) {
    el._translatedLang = lang;
    applyCommentDisplayText(el, cached, el._origEmote);
    return;
  }
  enqueueContentTranslation(lang, msg);
}
function applyCardTitleDisplay(el, text) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
}
function refreshAllCommentTranslations() {
  if (!document.body) return;
  var lang = i18nState.lang;
  var els = document.querySelectorAll('.comment-item');
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    if (!el._origMsg) continue;
    if (lang === 'zh') {
      if (el._translatedLang !== 'zh') {
        el._translatedLang = 'zh';
        applyCommentDisplayText(el, el._origMsg, el._origEmote);
      }
      continue;
    }
    var cached = getCommentTrans(lang, el._origMsg);
    if (cached) {
      if (el._translatedLang !== lang) {
        el._translatedLang = lang;
        applyCommentDisplayText(el, cached, el._origEmote);
      }
    } else {
      if (el._translatedLang && el._translatedLang !== 'zh') {
        el._translatedLang = 'zh';
        applyCommentDisplayText(el, el._origMsg, el._origEmote);
      }
      queueCommentTranslation(el);
    }
  }
}
function refreshAllContentTranslations() {
  if (!document.body) return;
  var lang = i18nState.lang;
  refreshAllCommentTranslations();
  var titles = document.querySelectorAll('.card-title');
  for (var i = 0; i < titles.length; i++) {
    var el = titles[i];
    if (!el._origTitle) el._origTitle = (el.textContent || '').trim();
    var orig = el._origTitle;
    if (!orig) continue;
    if (lang === 'zh') {
      if (el._translatedLang !== 'zh') {
        el._translatedLang = 'zh';
        applyCardTitleDisplay(el, orig);
      }
      continue;
    }
    if (!/[\u4e00-\u9fff]/.test(orig)) {
      if (el._translatedLang !== 'zh') {
        el._translatedLang = 'zh';
        applyCardTitleDisplay(el, orig);
      }
      continue;
    }
    var cached = getCommentTrans(lang, orig);
    if (cached) {
      if (el._translatedLang !== lang) {
        el._translatedLang = lang;
        applyCardTitleDisplay(el, cached);
      }
    } else {
      if (el._translatedLang && el._translatedLang !== 'zh') {
        el._translatedLang = 'zh';
        applyCardTitleDisplay(el, orig);
      }
      enqueueContentTranslation(lang, orig);
    }
  }
}
applySplashImage();
applyLanguage(settings.language || 'zh');
function applyVisualSettings() {
  var root = document.documentElement;
  root.setAttribute('data-ambient', settings.ambient === 'off' ? 'off' : 'on');
  root.setAttribute('data-glass', settings.glass || 'off');
  if (typeof applyMaterial === 'function') applyMaterial();
  root.setAttribute('data-nick-effect', settings.nickEffect || 'off');
  root.style.setProperty('--nick-color', settings.nickColor || '#FF69B4');
  var speed = Math.max(1, Math.min(10, Number(settings.nickSpeed) || 5));
  root.style.setProperty('--nick-dur', (9 - speed * 0.8).toFixed(1) + 's');
  if (typeof ambientSync === 'function') ambientSync();
  /* glass 档位影响 GIF 背景静态/动态策略，档位切换时重应用页面背景 */
  if (typeof applyPageBackground === 'function') applyPageBackground();
}
/* 背景编辑器事件绑定 */
bgUrlApply.addEventListener('click', function () {
  if (!bgEditorState) return;
  var val = bgUrlInput.value.trim();
  if (!val) { showToast('请输入图片地址'); return; }
  if (bgEditorState.tempUrl) { try { URL.revokeObjectURL(bgEditorState.tempUrl); } catch (e) {} bgEditorState.tempUrl = ''; }
  bgEditorState.src = httpsUrl(val);
  bgEditorState.srcType = 'url';
  bgEditorState.url = val;
  bgEditorState.localBlob = null;
  bgEditorState.isGif = /\.gif(\?|#|$)/i.test(val);
  if (typeof refreshBgGifRow === 'function') refreshBgGifRow();
  renderBgEditorPreview();
});
bgPickLocal.addEventListener('click', function () { bgFileInput.click(); });
bgFileInput.addEventListener('change', function () {
  if (!bgEditorState) return;
  var file = bgFileInput.files && bgFileInput.files[0];
  if (!file) return;
  if (bgEditorState.tempUrl) { try { URL.revokeObjectURL(bgEditorState.tempUrl); } catch (e) {} }
  var u = URL.createObjectURL(file);
  bgEditorState.tempUrl = u;
  bgEditorState.src = u;
  bgEditorState.srcType = 'idb';
  bgEditorState.localBlob = file;
  bgEditorState.url = '';
  bgEditorState.isGif = file.type === 'image/gif';
  if (typeof refreshBgGifRow === 'function') refreshBgGifRow();
  renderBgEditorPreview();
});
function bindBgRange(el, key) {
  el.addEventListener('input', function () {
    if (!bgEditorState) return;
    var v = Number(el.value);
    if (!isFinite(v)) return;
    bgEditorState.draft[key] = v;
    renderBgEditorPreview();
  });
}
bindBgRange(bgScale, 'scale');
bindBgRange(bgX, 'x');
bindBgRange(bgY, 'y');
bindBgRange(bgOpacity, 'opacity');
bindBgRange(bgBlur, 'blur');
bindBgRange(bgDim, 'dim');
bgResetBtn.addEventListener('click', function () {
  if (!bgEditorState) return;
  bgEditorState.draft = Object.assign({}, BG_DEFAULTS);
  renderBgEditorPreview();
});
bgSaveBtn.addEventListener('click', function () { saveBgEditor(); });
bgClearBtn.addEventListener('click', function () {
  if (!bgEditorState) return;
  var page = bgEditorState.page;
  closeBgEditor();
  clearPageBg(page);
});
bgEditorCloseBtn.addEventListener('click', function () { closeBgEditor(); });
bgEditorMask.addEventListener('click', function (e) { if (e.target === bgEditorMask) closeBgEditor(); });

