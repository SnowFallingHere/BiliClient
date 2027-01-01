/* ============ 合集 / 分P 选集（与推荐、评论区共用标签栏） ============ */
var collectionPanelEl = document.getElementById('collectionPanel');
var collectionState = { model: null, expanded: {}, pendingTab: '' };

function collTrimTitle(t) {
  return String(t == null ? '' : t).trim();
}
/* 统一分P 结构：{ cid, page, title, duration } */
function collPagesOf(obj) {
  var arr = (obj && Array.isArray(obj.pages) && obj.pages.length) ? obj.pages : ((obj && obj.page) ? [obj.page] : []);
  return arr.map(function (p, i) {
    var pno = Number(p && p.page) || (i + 1);
    var cid = p && p.cid != null ? String(p.cid) : '';
    if (!cid) return null;
    return {
      cid: cid,
      page: pno,
      title: collTrimTitle(p && p.part) || ('分P ' + pno),
      duration: Number(p && p.duration) || 0
    };
  }).filter(Boolean);
}
/* 由 view 响应构建模型：优先 UP 合集（ugc_season），否则纯分P 选集（pages>1）；都没有则返回 null */
function buildCollectionModel(view) {
  if (!view) return null;
  var curBvid = String(view.bvid || '');
  var curCid = String(view.cid == null ? '' : view.cid);
  var pages = collPagesOf(view);
  var season = view.ugc_season;
  var sections = [];
  if (season && Array.isArray(season.sections)) {
    season.sections.forEach(function (sec) {
      var eps = (sec && Array.isArray(sec.episodes)) ? sec.episodes : [];
      var items = [];
      eps.forEach(function (ep) {
        if (!ep || !ep.bvid) return;
        var epPages = collPagesOf(ep);
        items.push({
          bvid: String(ep.bvid),
          cid: String(ep.cid != null ? ep.cid : (epPages[0] ? epPages[0].cid : '')),
          title: collTrimTitle(ep.title || (ep.arc && ep.arc.title)),
          duration: Number(ep.arc && ep.arc.duration) || Number(ep.page && ep.page.duration) || 0,
          cover: httpsUrl((ep.arc && ep.arc.pic) || ''),
          pages: epPages.length > 1 ? epPages : []
        });
      });
      if (items.length) sections.push({ title: collTrimTitle(sec.title), items: items });
    });
  }
  if (sections.length) {
    var total = 0, curIdx = -1;
    sections.forEach(function (s) {
      s.items.forEach(function (it) {
        total += 1;
        if (curIdx < 0 && it.bvid === curBvid) curIdx = total - 1;
      });
    });
    return {
      mode: 'season',
      title: collTrimTitle(season.title) || '合集',
      total: total,
      currentIndex: curIdx,
      currentBvid: curBvid,
      currentCid: curCid,
      sections: sections
    };
  }
  if (pages.length > 1) {
    var curPageIdx = 0;
    for (var i = 0; i < pages.length; i++) {
      if (pages[i].cid === curCid) { curPageIdx = i; break; }
    }
    return {
      mode: 'pages',
      title: '视频选集',
      total: pages.length,
      currentIndex: curPageIdx,
      currentBvid: curBvid,
      currentCid: curCid,
      pages: pages
    };
  }
  return null;
}

function collPlayIcon() {
  return '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.2-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5z"/></svg>';
}
function collChevronIcon() {
  return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
}
function collDurHtml(sec) {
  var n = Number(sec) || 0;
  return n > 0 ? esc(formatDuration(n)) : '';
}
function collPagesHtml(item, curCid, isCurItem) {
  var html = '';
  item.pages.forEach(function (p) {
    var active = isCurItem && p.cid === curCid;
    html += '<div class="coll-page' + (active ? ' active' : '') + '" data-bvid="' + esc(item.bvid) + '" data-cid="' + esc(p.cid) + '">' +
      '<span class="coll-playing-slot">' + (active ? collPlayIcon() : '') + '</span>' +
      '<span class="coll-page-idx">P' + esc(String(p.page)) + '</span>' +
      '<span class="coll-page-title">' + esc(p.title) + '</span>' +
      '<span class="coll-page-dur">' + collDurHtml(p.duration) + '</span>' +
    '</div>';
  });
  return html;
}
function collSeasonHtml(model) {
  var out = '';
  var multiSections = model.sections.length > 1;
  model.sections.forEach(function (sec) {
    if (multiSections && sec.title) out += '<div class="coll-section">' + esc(sec.title) + '</div>';
    sec.items.forEach(function (it) {
      var isCur = it.bvid === model.currentBvid;
      var multi = it.pages.length > 1;
      var expanded = multi && (collectionState.expanded[it.bvid] != null ? collectionState.expanded[it.bvid] : isCur);
      out += '<div class="coll-item' + (isCur ? ' active' : '') + (multi ? ' multi' : '') + (expanded ? ' expanded' : '') + '">' +
        '<div class="coll-row" data-bvid="' + esc(it.bvid) + '" data-cid="' + esc(it.cid) + '">' +
          '<span class="coll-playing-slot">' + (isCur ? collPlayIcon() : '') + '</span>' +
          '<span class="coll-row-title">' + esc(it.title || '未命名视频') + '</span>' +
          '<span class="coll-row-dur">' + collDurHtml(it.duration) + '</span>' +
          (multi ? '<span class="coll-row-arrow" data-role="expand" data-bvid="' + esc(it.bvid) + '" role="button" aria-label="展开分P">' + collChevronIcon() + '</span>' : '') +
        '</div>' +
        (multi ? '<div class="coll-pages"' + (expanded ? '' : ' hidden') + '>' + collPagesHtml(it, model.currentCid, isCur) + '</div>' : '') +
      '</div>';
    });
  });
  return out;
}
function collPagesModeHtml(model) {
  var out = '';
  model.pages.forEach(function (p) {
    var active = p.cid === model.currentCid;
    out += '<div class="coll-item' + (active ? ' active' : '') + '">' +
      '<div class="coll-row coll-row-page" data-bvid="' + esc(model.currentBvid) + '" data-cid="' + esc(p.cid) + '">' +
        '<span class="coll-playing-slot">' + (active ? collPlayIcon() : '') + '</span>' +
        '<span class="coll-page-idx">P' + esc(String(p.page)) + '</span>' +
        '<span class="coll-row-title">' + esc(p.title) + '</span>' +
        '<span class="coll-row-dur">' + collDurHtml(p.duration) + '</span>' +
      '</div>' +
    '</div>';
  });
  return out;
}
function collRenderModel() {
  var model = collectionState.model;
  if (!collectionPanelEl || !model) return;
  var countText;
  if (model.mode === 'season') {
    countText = (model.currentIndex >= 0 ? String(model.currentIndex + 1) : '–') + '/' + model.total;
  } else {
    countText = String(model.currentIndex + 1) + '/' + model.total;
  }
  collectionPanelEl.innerHTML =
    '<div class="coll-head">' +
      '<div class="coll-title">' + esc(model.title) + '</div>' +
      '<div class="coll-count">（' + esc(countText) + '）</div>' +
    '</div>' +
    '<div class="coll-list">' + (model.mode === 'season' ? collSeasonHtml(model) : collPagesModeHtml(model)) + '</div>';
}
function renderCollectionPanel(view) {
  var model = buildCollectionModel(view);
  collectionState.model = model;
  collectionState.expanded = {};
  if (!collectionPanelEl) return;
  if (!model) {
    collectionState.pendingTab = '';
    collectionPanelEl.innerHTML = '';
    if (tabCollectionBtn) tabCollectionBtn.hidden = true;
    setTab(currentVpTab);
    return;
  }
  if (tabCollectionBtn) tabCollectionBtn.hidden = false;
  collRenderModel();
  var wantTab = collectionState.pendingTab || currentVpTab;
  collectionState.pendingTab = '';
  setTab(wantTab);
}
function resetCollectionPanel() {
  collectionState.model = null;
  collectionState.expanded = {};
  if (collectionPanelEl) collectionPanelEl.innerHTML = '';
  if (tabCollectionBtn) tabCollectionBtn.hidden = true;
}

/* 合集/分P 内切换视频或分P（覆盖层内直接换流） */
function switchVideoViaCollection(nextBvid, nextCid) {
  if (!nextBvid) return;
  nextCid = String(nextCid == null ? '' : nextCid);
  var curBvid = String(state.currentBvid || '');
  var curCid = String((state.videoData && state.videoData.cid) || '');
  if (nextBvid === curBvid && nextCid === curCid) return;
  var cover = '';
  var model = collectionState.model;
  if (model && model.mode === 'season') {
    model.sections.forEach(function (s) {
      s.items.forEach(function (it) {
        if (!cover && it.bvid === nextBvid) cover = it.cover || '';
      });
    });
  }
  if (curBvid && typeof releaseVideoPrefetchForBvid === 'function') releaseVideoPrefetchForBvid(curBvid);
  state.currentBvid = nextBvid;
  overlayScroll.scrollTop = 0;
  /* 从合集页内切集/切分P 时保持在合集标签，方便连续选集 */
  collectionState.pendingTab = currentVpTab === 'collection' ? 'collection' : '';
  resetVideoPage();
  setVideoCover(cover || findCoverForBvid(nextBvid));
  loadVideoPage(nextBvid, nextCid);
}

if (collectionPanelEl) {
  collectionPanelEl.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var exp = t.closest('.coll-row-arrow');
    if (exp) {
      e.stopPropagation();
      var model = collectionState.model;
      var eb = exp.getAttribute('data-bvid');
      if (!model || !eb) return;
      var cur = collectionState.expanded[eb];
      if (cur == null) cur = (eb === model.currentBvid);
      collectionState.expanded[eb] = !cur;
      collRenderModel();
      return;
    }
    var pageEl = t.closest('.coll-page');
    if (pageEl) {
      switchVideoViaCollection(pageEl.getAttribute('data-bvid'), pageEl.getAttribute('data-cid'));
      return;
    }
    var row = t.closest('.coll-row');
    if (row) {
      var rb = row.getAttribute('data-bvid');
      /* 合集模式下点击当前集行不跳转（分P 请点下方分P 行） */
      if (!row.classList.contains('coll-row-page') && rb === String(state.currentBvid || '')) return;
      switchVideoViaCollection(rb, row.getAttribute('data-cid'));
    }
  });
}
