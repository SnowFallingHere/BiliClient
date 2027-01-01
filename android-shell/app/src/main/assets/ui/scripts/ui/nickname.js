/* ============ 自定义昵称布局（仅客户端渲染，不改动官方昵称数据） ============ */
var NICK_LAYOUT_KEY = 'bili_nick_layout_v1';
var nickLayoutStored = null;
var nickEditorState = null;
var nickDragState = null;
var nickLayoutMaskEl = document.getElementById('nickLayoutMask');
var nickLayoutCloseBtn = document.getElementById('nickLayoutClose');
var nickLayoutEffectSel = document.getElementById('nickLayoutEffect');
var nickLayoutColorRow = document.getElementById('nickLayoutColorRow');
var nickLayoutEffectColor = document.getElementById('nickLayoutEffectColor');
var nickLayoutEffectSpeed = document.getElementById('nickLayoutEffectSpeed');
var nickLayoutEffectSpeedVal = document.getElementById('nickLayoutEffectSpeedVal');
var nickLayoutEnabledCheck = document.getElementById('nickLayoutEnabled');
var nickLayoutColsEl = document.getElementById('nickLayoutCols');
var nickLayoutPreviewEl = document.getElementById('nickLayoutPreview');
var nickLayoutPropsEl = document.getElementById('nickLayoutProps');
var nickBlockTextInput = document.getElementById('nickBlockText');
var nickBlockColorInput = document.getElementById('nickBlockColor');
var nickBlockSizeInput = document.getElementById('nickBlockSize');
var nickBlockRotateInput = document.getElementById('nickBlockRotate');
var nickBlockDeleteBtn = document.getElementById('nickBlockDelete');
var nickLayoutAddColBtn = document.getElementById('nickLayoutAddCol');
var nickLayoutAddBlockBtn = document.getElementById('nickLayoutAddBlock');
var nickLayoutResetBtn = document.getElementById('nickLayoutReset');
var nickLayoutCancelBtn = document.getElementById('nickLayoutCancel');
var nickLayoutSaveBtn = document.getElementById('nickLayoutSave');

function nickUid(prefix) {
  return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}
function nickHex(v, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : (fallback || '#FF69B4');
}
function nickNum(v, def, min, max) {
  var n = Number(v);
  if (!isFinite(n)) n = def;
  if (n < min) n = min;
  if (n > max) n = max;
  return n;
}
function normalizeNickLayout(o) {
  o = o && typeof o === 'object' ? o : {};
  var effect = ['none', 'rainbow', 'mono', 'glow'].indexOf(o.effect) >= 0 ? o.effect : 'none';
  var cols = Array.isArray(o.columns) ? o.columns : [];
  var out = {
    enabled: !!o.enabled,
    effect: effect,
    effectColor: nickHex(o.effectColor),
    effectSpeed: Math.round(nickNum(o.effectSpeed, 5, 1, 10)),
    columns: []
  };
  cols.forEach(function (c) {
    if (!c || typeof c !== 'object') return;
    var col = {
      id: c.id ? String(c.id) : nickUid('col'),
      width: /^\d+(\.\d+)?%$/.test(String(c.width || '')) ? String(c.width) : '100%',
      blocks: []
    };
    (Array.isArray(c.blocks) ? c.blocks : []).forEach(function (b) {
      if (!b || typeof b !== 'object') return;
      col.blocks.push({
        id: b.id ? String(b.id) : nickUid('blk'),
        text: b.text == null ? '' : String(b.text).slice(0, 24),
        x: nickNum(b.x, 0, -40, 260),
        y: nickNum(b.y, 8, -30, 110),
        color: nickHex(b.color),
        fontSize: Math.round(nickNum(b.fontSize, 22, 8, 80)),
        rotation: nickNum(b.rotation, 0, -180, 180)
      });
    });
    out.columns.push(col);
  });
  if (!out.columns.length) {
    out.columns.push({ id: nickUid('col'), width: '100%', blocks: [] });
  }
  return out;
}
function makeDefaultNickLayout() {
  var name = (state && state.userInfo && state.userInfo.uname) || '自定义昵称';
  return {
    enabled: false,
    effect: 'none',
    effectColor: '#FF69B4',
    effectSpeed: 5,
    columns: [{
      id: nickUid('col'),
      width: '100%',
      blocks: [{
        id: nickUid('blk'),
        text: String(name).slice(0, 24),
        x: 2, y: 8, color: '#FF69B4', fontSize: 22, rotation: 0
      }]
    }]
  };
}
(function loadNickLayout() {
  try {
    var raw = localStorage.getItem(NICK_LAYOUT_KEY);
    if (!raw) return;
    var o = JSON.parse(raw);
    if (o && Array.isArray(o.columns)) nickLayoutStored = normalizeNickLayout(o);
  } catch (e) {}
})();
function cloneNickLayout(o) {
  try { return JSON.parse(JSON.stringify(o)); } catch (e) { return normalizeNickLayout(o); }
}
function getNickLayout() {
  if (nickEditorState && nickEditorState.draft) return nickEditorState.draft;
  if (nickLayoutStored) return nickLayoutStored;
  return makeDefaultNickLayout();
}
function nickEffectDuration(layout) {
  var speed = nickNum(layout && layout.effectSpeed, 5, 1, 10);
  return (9 - speed * 0.8).toFixed(1) + 's';
}
function refreshNickLayoutSettingUI() {
  var stateEl = document.getElementById('nickLayoutState');
  var toggleBtn = document.getElementById('nickLayoutToggleBtn');
  var on = !!(getNickLayout() && getNickLayout().enabled);
  if (stateEl) stateEl.textContent = on ? '已启用（仅客户端）' : '已关闭';
  if (toggleBtn) toggleBtn.textContent = on ? '关闭' : '启用';
}
function applyProfileNickLayout() {
  var wrap = document.querySelector('.profile-name-wrap');
  if (!wrap) return;
  var pn = wrap.querySelector('.profile-name');
  var stage = document.getElementById('profileNickStage');
  if (!stage) return;
  var layout = getNickLayout();
  if (!layout || !layout.enabled) {
    stage.hidden = true;
    stage.innerHTML = '';
    if (pn) pn.hidden = false;
    return;
  }
  if (pn) pn.hidden = true;
  stage.hidden = false;
  stage.innerHTML = '';
  var container = document.createElement('div');
  stage.appendChild(container);
  renderNickLayoutInto(container, layout, false);
}
function renderNickLayoutInto(container, layout, interactive) {
  var effect = ['none', 'rainbow', 'mono', 'glow'].indexOf(layout.effect) >= 0 ? layout.effect : 'none';
  container.className = 'nick-layout nick-effect-' + effect;
  container.style.setProperty('--nick-duration', nickEffectDuration(layout));
  container.style.setProperty('--nick-fx-color', nickHex(layout.effectColor));
  var duration = parseFloat(nickEffectDuration(layout));
  (layout.columns || []).forEach(function (col, colIdx) {
    var colEl = document.createElement('div');
    colEl.className = 'nick-col';
    colEl.style.width = col.width || '100%';
    colEl.dataset.colIndex = String(colIdx);
    (col.blocks || []).forEach(function (block) {
      var span = document.createElement('span');
      span.className = 'nick-block';
      span.textContent = block.text == null ? '' : String(block.text);
      span.dataset.blockId = block.id;
      span.dataset.colIndex = String(colIdx);
      span.style.left = (Number(block.x) || 0) + 'px';
      span.style.top = (Number(block.y) || 0) + 'px';
      span.style.color = nickHex(block.color);
      span.style.fontSize = (Number(block.fontSize) || 22) + 'px';
      span.style.transform = 'rotate(' + (Number(block.rotation) || 0) + 'deg)';
      if (effect === 'rainbow' || effect === 'mono') {
        var delay = -((Number(block.x) || 0) / 400) * duration;
        span.style.animationDelay = delay.toFixed(2) + 's';
      }
      if (interactive) {
        if (nickEditorState && nickEditorState.selected &&
            nickEditorState.selected.colIdx === colIdx && nickEditorState.selected.blockId === block.id) {
          span.classList.add('selected');
        }
        span.addEventListener('pointerdown', function (e) {
          onNickBlockPointerDown(e, colIdx, block.id);
        });
      }
      colEl.appendChild(span);
    });
    container.appendChild(colEl);
  });
}
function findNickBlock(colIdx, blockId) {
  if (!nickEditorState) return null;
  var col = nickEditorState.draft.columns[colIdx];
  if (!col) return null;
  for (var i = 0; i < col.blocks.length; i++) {
    if (col.blocks[i].id === blockId) return col.blocks[i];
  }
  return null;
}
function renderNickCols() {
  if (!nickLayoutColsEl || !nickEditorState) return;
  var cols = nickEditorState.draft.columns;
  if (nickEditorState.activeCol == null || nickEditorState.activeCol >= cols.length) nickEditorState.activeCol = 0;
  nickLayoutColsEl.innerHTML = '';
  cols.forEach(function (col, i) {
    var tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'nick-col-tag' + (i === nickEditorState.activeCol ? ' active' : '');
    tag.dataset.index = String(i);
    var label = document.createElement('span');
    label.textContent = '列' + (i + 1) + '（' + col.blocks.length + '）';
    tag.appendChild(label);
    var del = document.createElement('span');
    del.className = 'nick-col-del';
    del.textContent = '×';
    del.addEventListener('click', function (e) {
      e.stopPropagation();
      deleteNickCol(i);
    });
    tag.appendChild(del);
    tag.addEventListener('click', function () {
      if (!nickEditorState) return;
      nickEditorState.activeCol = i;
      renderNickCols();
    });
    nickLayoutColsEl.appendChild(tag);
  });
}
function renderNickPreview() {
  if (!nickLayoutPreviewEl || !nickEditorState) return;
  nickLayoutPreviewEl.innerHTML = '';
  var container = document.createElement('div');
  nickLayoutPreviewEl.appendChild(container);
  renderNickLayoutInto(container, nickEditorState.draft, true);
}
function updateNickEffectColorVisibility() {
  if (!nickLayoutColorRow || !nickEditorState) return;
  nickLayoutColorRow.hidden = nickEditorState.draft.effect === 'rainbow';
}
function syncNickEditorControls() {
  if (!nickEditorState) return;
  var d = nickEditorState.draft;
  if (nickLayoutEffectSel) nickLayoutEffectSel.value = d.effect;
  if (nickLayoutEffectColor) nickLayoutEffectColor.value = nickHex(d.effectColor);
  if (nickLayoutEffectSpeed) nickLayoutEffectSpeed.value = String(d.effectSpeed);
  if (nickLayoutEffectSpeedVal) nickLayoutEffectSpeedVal.textContent = String(d.effectSpeed);
  if (nickLayoutEnabledCheck) nickLayoutEnabledCheck.checked = !!d.enabled;
  updateNickEffectColorVisibility();
}
function clearNickSelection() {
  if (!nickEditorState) return;
  nickEditorState.selected = null;
  if (nickLayoutPropsEl) nickLayoutPropsEl.hidden = true;
  if (nickLayoutPreviewEl) {
    Array.prototype.forEach.call(nickLayoutPreviewEl.querySelectorAll('.nick-block.selected'), function (el) {
      el.classList.remove('selected');
    });
  }
}
function selectNickBlock(colIdx, blockId) {
  if (!nickEditorState) return;
  var block = findNickBlock(colIdx, blockId);
  if (!block) return;
  nickEditorState.selected = { colIdx: colIdx, blockId: blockId };
  nickEditorState.activeCol = colIdx;
  renderNickCols();
  if (nickLayoutPreviewEl) {
    Array.prototype.forEach.call(nickLayoutPreviewEl.querySelectorAll('.nick-block'), function (el) {
      el.classList.toggle('selected',
        el.dataset.blockId === blockId && Number(el.dataset.colIndex) === colIdx);
    });
  }
  if (nickLayoutPropsEl) {
    nickLayoutPropsEl.hidden = false;
    nickLayoutPropsEl.dataset.colIndex = String(colIdx);
    nickLayoutPropsEl.dataset.blockId = blockId;
  }
  if (nickBlockTextInput) nickBlockTextInput.value = block.text;
  if (nickBlockColorInput) nickBlockColorInput.value = nickHex(block.color);
  if (nickBlockSizeInput) nickBlockSizeInput.value = String(block.fontSize);
  if (nickBlockRotateInput) nickBlockRotateInput.value = String(block.rotation);
}
function updateNickPreviewBlock(block, colIdx) {
  if (!nickLayoutPreviewEl) return;
  var span = nickLayoutPreviewEl.querySelector('.nick-block[data-block-id="' + block.id + '"][data-col-index="' + colIdx + '"]');
  if (!span) return;
  span.textContent = block.text;
  span.style.color = nickHex(block.color);
  span.style.fontSize = block.fontSize + 'px';
  span.style.transform = 'rotate(' + block.rotation + 'deg)';
}
function onNickBlockPointerDown(e, colIdx, blockId) {
  if (!nickEditorState) return;
  e.preventDefault();
  e.stopPropagation();
  selectNickBlock(colIdx, blockId);
  var block = findNickBlock(colIdx, blockId);
  if (!block) return;
  nickDragState = {
    block: block,
    colIdx: colIdx,
    startX: e.clientX,
    startY: e.clientY,
    origX: Number(block.x) || 0,
    origY: Number(block.y) || 0,
    el: e.currentTarget
  };
  window.addEventListener('pointermove', onNickBlockPointerMove);
  window.addEventListener('pointerup', onNickBlockPointerEnd);
  window.addEventListener('pointercancel', onNickBlockPointerEnd);
}
function onNickBlockPointerMove(e) {
  if (!nickDragState || !nickEditorState) return;
  var dx = e.clientX - nickDragState.startX;
  var dy = e.clientY - nickDragState.startY;
  var block = nickDragState.block;
  block.x = Math.round(nickNum(nickDragState.origX + dx, 0, -40, 260));
  block.y = Math.round(nickNum(nickDragState.origY + dy, 0, -30, 110));
  if (nickDragState.el) {
    nickDragState.el.style.left = block.x + 'px';
    nickDragState.el.style.top = block.y + 'px';
  }
  applyProfileNickLayout();
}
function onNickBlockPointerEnd() {
  window.removeEventListener('pointermove', onNickBlockPointerMove);
  window.removeEventListener('pointerup', onNickBlockPointerEnd);
  window.removeEventListener('pointercancel', onNickBlockPointerEnd);
  nickDragState = null;
}
function deleteNickCol(idx) {
  if (!nickEditorState) return;
  var cols = nickEditorState.draft.columns;
  if (cols.length <= 1) { showToast('至少保留一个分栏'); return; }
  cols.splice(idx, 1);
  var w = (100 / cols.length).toFixed(2) + '%';
  cols.forEach(function (c) { c.width = w; });
  if (nickEditorState.selected && nickEditorState.selected.colIdx === idx) {
    clearNickSelection();
  } else if (nickEditorState.selected && nickEditorState.selected.colIdx > idx) {
    nickEditorState.selected.colIdx--;
  }
  if (nickEditorState.activeCol >= cols.length) nickEditorState.activeCol = cols.length - 1;
  renderNickCols();
  renderNickPreview();
  applyProfileNickLayout();
}
function addNickCol() {
  if (!nickEditorState) return;
  var cols = nickEditorState.draft.columns;
  cols.push({ id: nickUid('col'), width: '100%', blocks: [] });
  var w = (100 / cols.length).toFixed(2) + '%';
  cols.forEach(function (c) { c.width = w; });
  nickEditorState.activeCol = cols.length - 1;
  renderNickCols();
  renderNickPreview();
  applyProfileNickLayout();
}
function addNickBlock() {
  if (!nickEditorState) return;
  var cols = nickEditorState.draft.columns;
  if (!cols.length) return;
  var ci = Math.max(0, Math.min(cols.length - 1, nickEditorState.activeCol || 0));
  var col = cols[ci];
  var n = col.blocks.length;
  var block = {
    id: nickUid('blk'),
    text: '新文本',
    x: Math.max(-40, Math.min(260, 8 + (n % 4) * 12)),
    y: Math.max(-30, Math.min(110, 8 + (n % 5) * 16)),
    color: nickHex(nickEditorState.draft.effectColor),
    fontSize: 22,
    rotation: 0
  };
  col.blocks.push(block);
  renderNickCols();
  renderNickPreview();
  selectNickBlock(ci, block.id);
  applyProfileNickLayout();
}
function openNickLayoutEditor() {
  if (nickEditorState) { if (nickLayoutMaskEl) nickLayoutMaskEl.hidden = false; return; }
  var base = nickLayoutStored ? cloneNickLayout(nickLayoutStored) : makeDefaultNickLayout();
  base = normalizeNickLayout(base);
  base.enabled = true;
  nickEditorState = { draft: base, activeCol: 0, selected: null };
  clearNickSelection();
  syncNickEditorControls();
  renderNickCols();
  renderNickPreview();
  applyProfileNickLayout();
  if (nickLayoutMaskEl) nickLayoutMaskEl.hidden = false;
}
function closeNickLayoutEditor() {
  nickEditorState = null;
  nickDragState = null;
  window.removeEventListener('pointermove', onNickBlockPointerMove);
  window.removeEventListener('pointerup', onNickBlockPointerEnd);
  window.removeEventListener('pointercancel', onNickBlockPointerEnd);
  if (nickLayoutMaskEl) nickLayoutMaskEl.hidden = true;
  applyProfileNickLayout();
}
function resetNickLayoutDraft() {
  if (!nickEditorState) return;
  var keepEnabled = nickLayoutEnabledCheck ? !!nickLayoutEnabledCheck.checked : true;
  var def = makeDefaultNickLayout();
  def.enabled = keepEnabled;
  nickEditorState.draft = normalizeNickLayout(def);
  nickEditorState.activeCol = 0;
  nickEditorState.selected = null;
  clearNickSelection();
  syncNickEditorControls();
  renderNickCols();
  renderNickPreview();
  applyProfileNickLayout();
}
function saveNickLayoutEditor() {
  if (!nickEditorState) return;
  var d = normalizeNickLayout(nickEditorState.draft);
  d.enabled = nickLayoutEnabledCheck ? !!nickLayoutEnabledCheck.checked : true;
  nickLayoutStored = d;
  try { localStorage.setItem(NICK_LAYOUT_KEY, JSON.stringify(d)); } catch (e) {}
  nickEditorState = null;
  nickDragState = null;
  window.removeEventListener('pointermove', onNickBlockPointerMove);
  window.removeEventListener('pointerup', onNickBlockPointerEnd);
  window.removeEventListener('pointercancel', onNickBlockPointerEnd);
  if (nickLayoutMaskEl) nickLayoutMaskEl.hidden = true;
  applyProfileNickLayout();
  refreshNickLayoutSettingUI();
  showToast(d.enabled ? '自定义昵称布局已保存并启用' : '自定义昵称布局已保存（未启用）');
}
function toggleNickLayoutEnabled() {
  var layout = cloneNickLayout(getNickLayout());
  layout = normalizeNickLayout(layout);
  layout.enabled = !layout.enabled;
  nickLayoutStored = layout;
  try { localStorage.setItem(NICK_LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {}
  applyProfileNickLayout();
  refreshNickLayoutSettingUI();
  showToast(layout.enabled ? '已启用自定义昵称布局' : '已关闭自定义昵称布局');
}
if (nickLayoutEffectSel) nickLayoutEffectSel.addEventListener('change', function () {
  if (!nickEditorState) return;
  nickEditorState.draft.effect = ['none', 'rainbow', 'mono', 'glow'].indexOf(nickLayoutEffectSel.value) >= 0 ? nickLayoutEffectSel.value : 'none';
  updateNickEffectColorVisibility();
  renderNickPreview();
  applyProfileNickLayout();
});
if (nickLayoutEffectColor) nickLayoutEffectColor.addEventListener('input', function () {
  if (!nickEditorState) return;
  nickEditorState.draft.effectColor = nickHex(nickLayoutEffectColor.value);
  renderNickPreview();
  applyProfileNickLayout();
});
if (nickLayoutEffectSpeed) nickLayoutEffectSpeed.addEventListener('input', function () {
  if (!nickEditorState) return;
  nickEditorState.draft.effectSpeed = Math.round(nickNum(nickLayoutEffectSpeed.value, 5, 1, 10));
  if (nickLayoutEffectSpeedVal) nickLayoutEffectSpeedVal.textContent = String(nickEditorState.draft.effectSpeed);
  renderNickPreview();
  applyProfileNickLayout();
});
if (nickLayoutEnabledCheck) nickLayoutEnabledCheck.addEventListener('change', function () {
  if (!nickEditorState) return;
  nickEditorState.draft.enabled = !!nickLayoutEnabledCheck.checked;
  applyProfileNickLayout();
});
if (nickLayoutAddColBtn) nickLayoutAddColBtn.addEventListener('click', addNickCol);
if (nickLayoutAddBlockBtn) nickLayoutAddBlockBtn.addEventListener('click', addNickBlock);
if (nickLayoutResetBtn) nickLayoutResetBtn.addEventListener('click', resetNickLayoutDraft);
if (nickLayoutSaveBtn) nickLayoutSaveBtn.addEventListener('click', saveNickLayoutEditor);
if (nickLayoutCancelBtn) nickLayoutCancelBtn.addEventListener('click', closeNickLayoutEditor);
if (nickLayoutCloseBtn) nickLayoutCloseBtn.addEventListener('click', closeNickLayoutEditor);
if (nickLayoutMaskEl) nickLayoutMaskEl.addEventListener('click', function (e) {
  if (e.target === nickLayoutMaskEl) closeNickLayoutEditor();
});
// 选中文本块后属性面板保持显示，不因点击空白/合成 click 事件而清除
if (nickBlockTextInput) nickBlockTextInput.addEventListener('input', function () {
  if (!nickEditorState || !nickEditorState.selected) return;
  var sel = nickEditorState.selected;
  var block = findNickBlock(sel.colIdx, sel.blockId);
  if (!block) return;
  block.text = nickBlockTextInput.value.slice(0, 24);
  updateNickPreviewBlock(block, sel.colIdx);
  applyProfileNickLayout();
});
if (nickBlockColorInput) nickBlockColorInput.addEventListener('input', function () {
  if (!nickEditorState || !nickEditorState.selected) return;
  var sel = nickEditorState.selected;
  var block = findNickBlock(sel.colIdx, sel.blockId);
  if (!block) return;
  block.color = nickHex(nickBlockColorInput.value);
  updateNickPreviewBlock(block, sel.colIdx);
  applyProfileNickLayout();
});
if (nickBlockSizeInput) nickBlockSizeInput.addEventListener('input', function () {
  if (!nickEditorState || !nickEditorState.selected) return;
  var sel = nickEditorState.selected;
  var block = findNickBlock(sel.colIdx, sel.blockId);
  if (!block) return;
  block.fontSize = Math.round(nickNum(nickBlockSizeInput.value, 22, 8, 80));
  updateNickPreviewBlock(block, sel.colIdx);
  applyProfileNickLayout();
});
if (nickBlockRotateInput) nickBlockRotateInput.addEventListener('input', function () {
  if (!nickEditorState || !nickEditorState.selected) return;
  var sel = nickEditorState.selected;
  var block = findNickBlock(sel.colIdx, sel.blockId);
  if (!block) return;
  block.rotation = nickNum(nickBlockRotateInput.value, 0, -180, 180);
  updateNickPreviewBlock(block, sel.colIdx);
  applyProfileNickLayout();
});
if (nickBlockDeleteBtn) nickBlockDeleteBtn.addEventListener('click', function () {
  if (!nickEditorState || !nickEditorState.selected) return;
  var sel = nickEditorState.selected;
  var col = nickEditorState.draft.columns[sel.colIdx];
  if (!col) return;
  col.blocks = col.blocks.filter(function (b) { return b.id !== sel.blockId; });
  clearNickSelection();
  renderNickCols();
  renderNickPreview();
  applyProfileNickLayout();
});
