/** さいきよ2 - メイン司令塔（常時ヘッダー / 表示条件記憶・非表示タグ・全貫通検索・タイムマシン一時解除 / 工房 / 内蔵机） */

import {
  initDB,
  saveCard,
  loadAllCards,
  getCard,
  bulkSaveCards,
  saveShelf
} from './db.js';
import { createTankaCard, updateSelectionBarUI, formatDateWithWeekday } from './ui.js';
import { initShelfModule, downloadTextFile } from './shelf.js';
import { initDataManagerModule } from './dataManager.js';
import { initSearchModule } from './search.js';
import { initSettingsModule } from './settings.js';
import { initDeskModule } from './desk.js';

const SCROLL_POS_KEY = 'saikiyo2_scroll_pos';
const DISPLAY_FILTER_KEY = 'saikiyo2_display_filter';
const HELPER_TAGS_KEY = 'saikiyo2_helper_tags';
const LEGACY_DEFAULT_HELPER_TAGS = ['#メモ', '#控', '#保留', '#済'];
const DEFAULT_HELPER_TAGS = ['#作品', '#アーカイブ', '#既発表', '#未発表', '#メモ', '#日記'];
const TAG_NASHI_LABEL = 'タグなし';

const state = {
  filterDateFrom: '',
  filterDateTo: '',
  filterTagQuery: '',
  hiddenTagQuery: '',
  timeMachineActive: false,
  helperTags: [...DEFAULT_HELPER_TAGS],
  tagEditScope: 'filtered',     // 'filtered'（表示期間対象） | 'all'（全期間対象）
  jsonExportTarget: 'displayed', // 'displayed'（表示中） | 'selected'（選択中）
  selectedIds: new Set(),
  lastRenderedIds: [],
  editingCardId: null,
  batchOriginalTags: new Set(),
  activeWing: null              // null | 'display' | 'shelf'
};

const DOM = {
  timeline: document.getElementById('timeline'),
  btnOpenDisplay: document.getElementById('btn-open-display'),
  btnTop: document.getElementById('btn-top'),
  btnOpenShelf: document.getElementById('btn-open-shelf'),
  btnFab: document.getElementById('btn-fab'),
  // 右端選択ドック
  selectionDock: document.getElementById('selection-dock'),
  selectionCount: document.getElementById('selection-count'),
  btnSelectAll: document.getElementById('btn-select-all'),
  btnBatchEdit: document.getElementById('btn-batch-edit'),
  btnToDesk: document.getElementById('btn-to-desk'),
  btnCancelSelection: document.getElementById('btn-cancel-selection'),
  // 入力コンソール
  consoleArea: document.getElementById('console-area'),
  inputContent: document.getElementById('input-content'),
  inputTags: document.getElementById('input-tags'),
  btnSearch: document.getElementById('btn-search'),
  btnSend: document.getElementById('btn-send'),
  // カード編集パネル
  panelEdit: document.getElementById('panel-edit'),
  editPanelTitle: document.getElementById('edit-panel-title'),
  editTimestampGroup: document.getElementById('edit-timestamp-group'),
  editTimestamp: document.getElementById('edit-timestamp'),
  editContentView: document.getElementById('edit-content-view'),
  editMemo: document.getElementById('edit-memo'),
  editTags: document.getElementById('edit-tags'),
  editTagsHint: document.getElementById('edit-tags-hint'),
  editHelperTags: document.getElementById('edit-helper-tags'),
  btnDeleteEdit: document.getElementById('btn-delete-edit'),
  btnCopyEdit: document.getElementById('btn-copy-edit'),
  btnShelfEdit: document.getElementById('btn-shelf-edit'),
  btnSaveEdit: document.getElementById('btn-save-edit'),
  // 机パネル
  panelDesk: document.getElementById('panel-desk'),
  // ウィングパネル
  panelDisplay: document.getElementById('panel-display'),
  panelShelf: document.getElementById('panel-shelf'),
  // 表示パネル内コントロール
  displayStatus: document.getElementById('display-status'),
  filterDateFrom: document.getElementById('filter-date-from'),
  filterDateFromPicker: document.getElementById('filter-date-from-picker'),
  filterDateTo: document.getElementById('filter-date-to'),
  filterDateToPicker: document.getElementById('filter-date-to-picker'),
  btnClearDate: document.getElementById('btn-clear-date'),
  filterTagInput: document.getElementById('filter-tag-input'),
  btnClearTag: document.getElementById('btn-clear-tag'),
  filterHelperTags: document.getElementById('filter-helper-tags'),
  filterActiveTags: document.getElementById('filter-active-tags'),
  hiddenTagInput: document.getElementById('hidden-tag-input'),
  btnClearHiddenTag: document.getElementById('btn-clear-hidden-tag'),
  hiddenHelperTags: document.getElementById('hidden-helper-tags'),
  hiddenActiveTags: document.getElementById('hidden-active-tags'),
  timemachineDate: document.getElementById('timemachine-date'),
  btnTimemachineGo: document.getElementById('btn-timemachine-go'),
  btnTimemachineBack: document.getElementById('btn-timemachine-back'),
  // 工房内コントロール
  workshopNewHelperTag: document.getElementById('workshop-new-helper-tag'),
  btnWorkshopAddHelperTag: document.getElementById('btn-workshop-add-helper-tag'),
  workshopHelperTagList: document.getElementById('workshop-helper-tag-list'),
  tagEditFrom: document.getElementById('tag-edit-from'),
  tagEditTo: document.getElementById('tag-edit-to'),
  btnTagReplace: document.getElementById('btn-tag-replace'),
  tagEditAdd: document.getElementById('tag-edit-add'),
  btnTagAdd: document.getElementById('btn-tag-add'),
  tagEditActiveList: document.getElementById('tag-edit-active-list'),
  btnJsonTargetDisplayed: document.getElementById('btn-json-target-displayed'),
  btnJsonTargetSelected: document.getElementById('btn-json-target-selected'),
  workshopExportFilename: document.getElementById('workshop-export-filename'),
  workshopExportFilenameHint: document.getElementById('workshop-export-filename-hint'),
  btnWorkshopExportShare: document.getElementById('btn-workshop-export-share'),
  btnWorkshopExportFile: document.getElementById('btn-workshop-export-file')
};

// --- ユーティリティ ---
function normalizeTagToken(raw) {
  const t = String(raw || '').trim();
  if (!t) return '';
  return t.startsWith('#') ? t : '#' + t;
}

function isTagNashiToken(tok) {
  return tok === 'タグなし' || tok === 'タグ無し';
}

function parseFlexibleDateToIso(raw) {
  const s = String(raw || '')
    .trim()
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[／．－ー―‐]/g, '/')
    .replace(/[年月]/g, '/')
    .replace(/日/g, '')
    .replace(/\s+/g, '');
  if (!s) return '';

  let y, m, d;
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    y = Number(compact[1]);
    m = Number(compact[2]);
    d = Number(compact[3]);
  } else {
    const parts = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if (!parts) return '';
    y = Number(parts[1]);
    m = Number(parts[2]);
    d = Number(parts[3]);
  }

  if (m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return '';
  }

  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatIsoToSlash(iso) {
  const valid = parseFlexibleDateToIso(iso);
  return valid ? valid.replace(/-/g, '/') : '';
}

function makeTimestampStr() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const hm = `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `${ymd}_${hm}`;
}

function updateDynamicDatePlaceholders() {
  const d = new Date();
  const y = String(d.getFullYear());
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (DOM.filterDateFrom) {
    DOM.filterDateFrom.placeholder = `${y}${m}${day}`;
  }
  if (DOM.filterDateTo) {
    DOM.filterDateTo.placeholder = `${y}/${m}/${day}`;
  }
  if (DOM.workshopExportFilenameHint) {
    DOM.workshopExportFilenameHint.textContent = `空欄だと ${makeTimestampStr()}.txt のように日付になります。`;
  }
}

function loadDisplayFilterState() {
  try {
    const saved = JSON.parse(localStorage.getItem(DISPLAY_FILTER_KEY));
    if (saved && typeof saved === 'object') {
      state.filterDateFrom = typeof saved.filterDateFrom === 'string'
        ? parseFlexibleDateToIso(saved.filterDateFrom)
        : '';
      state.filterDateTo = typeof saved.filterDateTo === 'string'
        ? parseFlexibleDateToIso(saved.filterDateTo)
        : '';
      state.filterTagQuery = typeof saved.filterTagQuery === 'string' ? saved.filterTagQuery : '';
      state.hiddenTagQuery = typeof saved.hiddenTagQuery === 'string' ? saved.hiddenTagQuery : '';
    }
  } catch (_) {}
}

function saveDisplayFilterState() {
  try {
    localStorage.setItem(DISPLAY_FILTER_KEY, JSON.stringify({
      filterDateFrom: state.filterDateFrom,
      filterDateTo: state.filterDateTo,
      filterTagQuery: state.filterTagQuery,
      hiddenTagQuery: state.hiddenTagQuery
    }));
  } catch (_) {}
}

function loadHelperTags() {
  try {
    const saved = JSON.parse(localStorage.getItem(HELPER_TAGS_KEY));
    if (Array.isArray(saved)) {
      const normalized = Array.from(new Set(saved.map(normalizeTagToken).filter(Boolean)));
      const isLegacyDefault =
        normalized.length === LEGACY_DEFAULT_HELPER_TAGS.length &&
        normalized.every((t, i) => t === LEGACY_DEFAULT_HELPER_TAGS[i]);
      if (isLegacyDefault) {
        state.helperTags = [...DEFAULT_HELPER_TAGS];
        saveHelperTags();
      } else {
        state.helperTags = normalized;
      }
      return;
    }
  } catch (_) {}
  state.helperTags = [...DEFAULT_HELPER_TAGS];
}

function saveHelperTags() {
  try {
    localStorage.setItem(HELPER_TAGS_KEY, JSON.stringify(state.helperTags));
  } catch (_) {}
}

// --- 全タグ入力欄への # 自動付与（改行・2行目・IME変換対応） ---
function applyAutoHashToValue(value, cursorPos, allowTagNashi = false) {
  let result = '';
  let newCursor = cursorPos;
  const regex = /(\s+|[^\s]+)/g;
  let match;

  while ((match = regex.exec(value)) !== null) {
    const token = match[0];
    const start = match.index;

    if (/^\s+$/.test(token)) {
      result += token;
      continue;
    }

    let replaced = token;
    const isPipe = /^[|｜│❘]+$/.test(token);
    const isTagNashi = allowTagNashi && isTagNashiToken(token);
    const isHashedTagNashi = allowTagNashi && (token === '#タグ無し' || token === '#タグなし');

    if (isHashedTagNashi) {
      replaced = token.slice(1);
      if (cursorPos > start) newCursor -= 1;
    } else if (!isPipe && !isTagNashi && !token.startsWith('#')) {
      replaced = '#' + token;
      if (cursorPos >= start) newCursor += 1;
    }

    result += replaced;
  }

  return {
    value: result,
    cursor: Math.max(0, Math.min(result.length, newCursor))
  };
}

function attachAutoHash(el, { allowTagNashi = false } = {}) {
  if (!el) return;
  let composing = false;

  const format = (keepCursor) => {
    const pos = el.selectionStart ?? el.value.length;
    const { value, cursor } = applyAutoHashToValue(el.value, pos, allowTagNashi);
    if (value !== el.value) {
      el.value = value;
      if (keepCursor && document.activeElement === el) {
        try {
          el.setSelectionRange(cursor, cursor);
        } catch (_) {}
      }
    }
  };

  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => {
    composing = false;
    format(true);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  el.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    format(true);
  });
  el.addEventListener('blur', () => format(false));
}

attachAutoHash(DOM.inputTags);
attachAutoHash(DOM.editTags);
attachAutoHash(DOM.filterTagInput, { allowTagNashi: true });
attachAutoHash(DOM.hiddenTagInput, { allowTagNashi: true });
attachAutoHash(DOM.workshopNewHelperTag);
attachAutoHash(DOM.tagEditFrom);
attachAutoHash(DOM.tagEditTo);
attachAutoHash(DOM.tagEditAdd);
attachAutoHash(document.getElementById('desk-shelf-tags'));
attachAutoHash(document.getElementById('input-bulk-tags'));

// --- サブモジュール初期化 ---
const settingsModule = initSettingsModule({
  onDisplayPrefsChanged: async (opts) => {
    await renderTimeline(opts);
  }
});

const shelfModule = initShelfModule({
  onTimelineUpdated: () => renderTimeline({ forceBottom: true }),
  onShelfCountChanged: () => dataManagerModule.updateStats(),
  onCloseWings: closeAllWings
});

const dataManagerModule = initDataManagerModule({
  onDataChanged: async () => {
    await renderTimeline({ preserveScroll: true });
    await shelfModule.renderList();
  },
  onCardsDeleted: async (deletedIdSet) => {
    deletedIdSet.forEach(id => state.selectedIds.delete(id));
    updateSelectionBar();
    await renderTimeline({ preserveScroll: true });
  }
});

const searchModule = initSearchModule({
  getVisibleCardIds: () => state.lastRenderedIds,
  onClearInputs: () => adjustTimelinePadding({ allowAutoScroll: false }),
  onSearchStateChanged: async (opts = {}) => {
    await renderTimeline(opts);
    if (state.activeWing === 'display') await renderDisplayPanel();
  }
});

const deskModule = initDeskModule({
  onSavedToShelf: async () => {
    state.selectedIds.clear();
    DOM.timeline.querySelectorAll('.card-check').forEach(chk => { chk.checked = false; });
    updateSelectionBar();
    await shelfModule.renderList();
    await dataManagerModule.updateStats();
  }
});

// --- 全貫通検索判定 ---
function isFullPenetrationSearchActive() {
  const mode = searchModule.getMode();
  if (mode === 'suiko') return true;
  if (mode === 'searching') {
    const cVal = DOM.inputContent ? DOM.inputContent.value.trim() : '';
    const tVal = DOM.inputTags ? DOM.inputTags.value.trim() : '';
    return Boolean(cVal || tVal);
  }
  return false;
}

// --- スクロール位置判定・記憶 ---
function getSortOrder() {
  return settingsModule.getDisplayPrefs().sortOrder || 'asc';
}

function isTimelineAtLatest() {
  if (getSortOrder() === 'desc') {
    return DOM.timeline.scrollTop <= 40;
  }
  return (DOM.timeline.scrollHeight - DOM.timeline.scrollTop) <= (DOM.timeline.clientHeight + 40);
}

let scrollSaveTimer = null;
DOM.timeline.addEventListener('scroll', () => {
  if (hasActiveFilter() || state.timeMachineActive) return;
  clearTimeout(scrollSaveTimer);
  scrollSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SCROLL_POS_KEY, String(DOM.timeline.scrollTop));
    } catch (_) {}
  }, 120);
});

// --- パネル・ウィング制御（ヘッダー常時表示・戻る全廃対応） ---
function hasActiveFilter() {
  return Boolean(
    isFullPenetrationSearchActive() ||
    state.filterDateFrom ||
    state.filterDateTo ||
    state.filterTagQuery.trim() ||
    state.hiddenTagQuery.trim()
  );
}

function isFullPanelOpen() {
  return (
    (DOM.panelEdit && DOM.panelEdit.classList.contains('active')) ||
    (DOM.panelDesk && DOM.panelDesk.classList.contains('active'))
  );
}

function closeFullPanels() {
  if (DOM.panelEdit) DOM.panelEdit.classList.remove('active');
  if (DOM.editMemo) DOM.editMemo.disabled = false;
  if (DOM.panelDesk) DOM.panelDesk.classList.remove('active');
}

function updateHeaderButtons() {
  DOM.btnOpenDisplay.classList.toggle('is-active', state.activeWing === 'display' && !isFullPanelOpen());
  DOM.btnOpenShelf.classList.toggle('is-active', state.activeWing === 'shelf' && !isFullPanelOpen());
}

async function openWing(wingName) {
  closeFullPanels();
  DOM.panelDisplay.classList.remove('active');
  DOM.panelShelf.classList.remove('active');
  state.activeWing = wingName;

  if (wingName === 'display') {
    DOM.panelDisplay.classList.add('active');
    await renderDisplayPanel();
  } else if (wingName === 'shelf') {
    DOM.panelShelf.classList.add('active');
    await shelfModule.open();
    await dataManagerModule.updateStats();
  }
  updateHeaderButtons();
}

function closeAllWings() {
  openWing(null);
}

DOM.btnOpenDisplay.addEventListener('click', () => {
  if (isFullPanelOpen()) {
    openWing('display');
    return;
  }
  if (state.activeWing === 'display') closeAllWings();
  else openWing('display');
});

DOM.btnOpenShelf.addEventListener('click', () => {
  if (isFullPanelOpen()) {
    openWing('shelf');
    return;
  }
  if (state.activeWing === 'shelf') closeAllWings();
  else openWing('shelf');
});

DOM.btnTop.addEventListener('click', () => {
  const wasOverlayOpen = isFullPanelOpen() || Boolean(state.activeWing);
  closeAllWings();
  if (!wasOverlayOpen) {
    const targetTop = getSortOrder() === 'desc' ? 0 : DOM.timeline.scrollHeight;
    DOM.timeline.scrollTo({ top: targetTop, behavior: 'smooth' });
  }
});

// --- トグル式ヘルプタグ共通処理 ---
function parseTokensFromInput(value) {
  return String(value || '')
    .replace(/[｜│❘]/g, '|')
    .replace(/ /g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isSameToken(tok, targetToken, { allowBare = false } = {}) {
  if (isTagNashiToken(targetToken)) {
    return isTagNashiToken(tok);
  }
  const lt = tok.toLowerCase();
  const lowerTarget = targetToken.toLowerCase();
  if (lt === lowerTarget) return true;
  if (allowBare && lowerTarget.startsWith('#') && ('#' + lt) === lowerTarget) return true;
  return false;
}

function hasTokenInInput(value, targetToken, { allowBare = false } = {}) {
  const tokens = parseTokensFromInput(value);
  return tokens.some(tok => isSameToken(tok, targetToken, { allowBare }));
}

function toggleTokenInInput(value, targetToken, { allowBare = false } = {}) {
  const tokens = parseTokensFromInput(value);
  const exists = hasTokenInInput(value, targetToken, { allowBare });

  let nextTokens;
  if (exists) {
    nextTokens = tokens.filter(tok => !isSameToken(tok, targetToken, { allowBare }));
    // 孤立した | を整理
    const cleaned = [];
    nextTokens.forEach(tok => {
      if (tok === '|' && (cleaned.length === 0 || cleaned[cleaned.length - 1] === '|')) return;
      cleaned.push(tok);
    });
    if (cleaned[cleaned.length - 1] === '|') cleaned.pop();
    nextTokens = cleaned;
  } else {
    nextTokens = [...tokens, targetToken];
  }
  return nextTokens.join(' ');
}

function renderEditHelperTags() {
  if (!DOM.editHelperTags) return;
  DOM.editHelperTags.innerHTML = '';

  state.helperTags.forEach(tag => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'helper-tag';
    btn.textContent = tag;
    if (hasTokenInInput(DOM.editTags.value, tag, { allowBare: true })) {
      btn.classList.add('is-active');
    }
    btn.addEventListener('click', () => {
      DOM.editTags.value = toggleTokenInInput(DOM.editTags.value, tag, { allowBare: true });
      syncEditHelperTagStates();
    });
    DOM.editHelperTags.appendChild(btn);
  });
}

function syncEditHelperTagStates() {
  if (!DOM.editHelperTags) return;
  DOM.editHelperTags.querySelectorAll('.helper-tag').forEach(btn => {
    const active = hasTokenInInput(DOM.editTags.value, btn.textContent, { allowBare: true });
    btn.classList.toggle('is-active', active);
  });
}

function renderFilterAndHiddenHelperTags() {
  const chipList = [...state.helperTags, TAG_NASHI_LABEL];

  if (DOM.filterHelperTags) {
    DOM.filterHelperTags.innerHTML = '';
    chipList.forEach(tag => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip';
      btn.textContent = tag;
      const allowBare = !isTagNashiToken(tag);
      if (hasTokenInInput(state.filterTagQuery, tag, { allowBare })) {
        btn.classList.add('active');
      }
      btn.addEventListener('click', async () => {
        state.timeMachineActive = false;
        state.filterTagQuery = toggleTokenInInput(DOM.filterTagInput.value, tag, { allowBare });
        DOM.filterTagInput.value = state.filterTagQuery;
        saveDisplayFilterState();
        await applyFilterAndRefresh();
      });
      DOM.filterHelperTags.appendChild(btn);
    });
  }

  if (DOM.hiddenHelperTags) {
    DOM.hiddenHelperTags.innerHTML = '';
    chipList.forEach(tag => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip';
      btn.textContent = tag;
      const allowBare = !isTagNashiToken(tag);
      if (hasTokenInInput(state.hiddenTagQuery, tag, { allowBare })) {
        btn.classList.add('active');
      }
      btn.addEventListener('click', async () => {
        state.timeMachineActive = false;
        state.hiddenTagQuery = toggleTokenInInput(DOM.hiddenTagInput.value, tag, { allowBare });
        DOM.hiddenTagInput.value = state.hiddenTagQuery;
        saveDisplayFilterState();
        await applyFilterAndRefresh();
      });
      DOM.hiddenHelperTags.appendChild(btn);
    });
  }
}

function renderActiveTagToggleList(container, sortedTags, currentQuery, onToggle) {
  if (!container) return;
  container.innerHTML = '';
  if (sortedTags.length === 0) {
    container.innerHTML = '<span style="color:var(--muted-color); font-size:var(--ui-small);">タグはありません。</span>';
    return;
  }
  sortedTags.forEach(([tag, count]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-chip';
    btn.textContent = `${tag} (${count})`;
    if (hasTokenInInput(currentQuery, tag, { allowBare: true })) {
      btn.classList.add('active');
    }
    btn.addEventListener('click', () => onToggle(tag));
    container.appendChild(btn);
  });
}

function renderWorkshopHelperTagList() {
  if (!DOM.workshopHelperTagList) return;
  DOM.workshopHelperTagList.innerHTML = '';

  if (state.helperTags.length === 0) {
    DOM.workshopHelperTagList.innerHTML = '<span style="color:var(--muted-color); font-size:var(--ui-small);">ヘルプタグはありません。</span>';
    return;
  }

  state.helperTags.forEach(tag => {
    const wrap = document.createElement('span');
    wrap.className = 'helper-tag-chip-wrap';

    const label = document.createElement('span');
    label.className = 'helper-tag-chip-label';
    label.textContent = tag;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'helper-tag-
