/** さいきよ2 - メイン司令塔（立体すりガラスヘッダー / 表示条件記憶・非表示タグ・検索範囲切替・タイムマシン一時解除 / 工房 / 書庫backup統合 / 内蔵机＆仮の戻す箱・設定連動 / 共通コピーモーダル / #うみべり受け口） */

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
const COPY_PREFS_KEY = 'saikiyo2_copy_prefs';
const UMI_IMPORT_KEY = 'saikiyo2_import_umiberi';
const UMI_IMPORT_TAG = '#うみべり';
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
  tagEditScope: 'filtered',      // 'filtered'（表示期間対象） | 'all'（全期間対象）
  jsonExportTarget: 'displayed', // 'displayed'（表示中） | 'selected'（選択中）
  selectedIds: new Set(),
  lastRenderedIds: [],
  editingCardId: null,
  batchOriginalTags: new Set(),
  activeWing: null               // null | 'display' | 'shelf'
};

const DOM = {
  timeline: document.getElementById('timeline'),
  btnOpenDisplay: document.getElementById('btn-open-display'),
  btnTop: document.getElementById('btn-top'),
  btnOpenShelf: document.getElementById('btn-open-shelf'),
  btnFab: document.getElementById('btn-fab'),
  // 右端選択ドック
  selectionDock: document.getElementById('selection-dock'),
  btnDockDelete: document.getElementById('btn-dock-delete'),
  btnDockCopy: document.getElementById('btn-dock-copy'),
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
  // 共通コピー選択モーダル
  modalCopy: document.getElementById('modal-copy'),
  copyModalSubtitle: document.getElementById('copy-modal-subtitle'),
  btnCopyModalShare: document.getElementById('btn-copy-modal-share'),
  btnCopyModalExec: document.getElementById('btn-copy-modal-exec'),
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
  // 書庫 backup 内・部分バックアップ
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
    const parts = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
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

// --- うみべりからの1首受け口（#うみべり強制付与） ---
async function consumeUmiImport() {
  let raw = null;
  try {
    raw = localStorage.getItem(UMI_IMPORT_KEY);
    if (raw !== null) localStorage.removeItem(UMI_IMPORT_KEY);
  } catch (_) {
    return false;
  }
  if (!raw) return false;

  let content = '';
  let memo = '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.content === 'string') {
      content = parsed.content.trim();
      memo = typeof parsed.memo === 'string' ? parsed.memo.trim() : '';
    } else {
      content = String(raw).trim();
    }
  } catch (_) {
    content = String(raw).trim();
  }

  if (!content) return false;

  const now = Date.now();
  await saveCard({
    id: now,
    content,
    memo,
    tags: [UMI_IMPORT_TAG],
    lastupdated: now
  });
  return true;
}

// --- 共通コピー選択モーダル（B案：日時・本文・メモ・タグのON/OFF記憶） ---
const copyModalState = {
  cards: [],
  prefs: { date: false, content: true, memo: false, tags: false }
};

function loadCopyPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(COPY_PREFS_KEY));
    if (saved && typeof saved === 'object') {
      copyModalState.prefs = {
        date: Boolean(saved.date),
        content: saved.content !== undefined ? Boolean(saved.content) : true,
        memo: Boolean(saved.memo),
        tags: Boolean(saved.tags)
      };
    }
  } catch (_) {}
}

function saveCopyPrefs() {
  try {
    localStorage.setItem(COPY_PREFS_KEY, JSON.stringify(copyModalState.prefs));
  } catch (_) {}
}

function syncCopyModalUI() {
  if (!DOM.modalCopy) return;
  const p = copyModalState.prefs;
  DOM.modalCopy.querySelectorAll('[data-copy-field]').forEach(btn => {
    const field = btn.dataset.copyField;
    btn.classList.toggle('active', Boolean(p[field]));
  });
  const anySelected = p.date || p.content || p.memo || p.tags;
  if (DOM.btnCopyModalShare) {
    DOM.btnCopyModalShare.disabled = !anySelected;
  }
  if (DOM.btnCopyModalExec) {
    DOM.btnCopyModalExec.disabled = !anySelected;
  }
}

function formatCardsForCopy(cards, prefs) {
  const blocks = [];
  cards.forEach(card => {
    if (!card) return;
    const lines = [];
    if (prefs.date && card.id) {
      lines.push(formatDateWithWeekday(card.id));
    }
    if (prefs.content && typeof card.content === 'string' && card.content.length > 0) {
      lines.push(card.content);
    }
    if (prefs.memo && typeof card.memo === 'string' && card.memo.trim()) {
      lines.push(card.memo.trim());
    }
    if (prefs.tags && Array.isArray(card.tags) && card.tags.length > 0) {
      const tagStr = card.tags.filter(Boolean).join(' ');
      if (tagStr) lines.push(tagStr);
    }
    if (lines.length > 0) {
      blocks.push(lines.join('\n'));
    }
  });
  return blocks.join('\n\n');
}

function openCopyModal(cards, { subtitle } = {}) {
  if (!Array.isArray(cards) || cards.length === 0) return;
  copyModalState.cards = cards;
  loadCopyPrefs();
  if (DOM.copyModalSubtitle) {
    DOM.copyModalSubtitle.textContent = subtitle || `対象：${cards.length}枚（選択した項目を改行で連結します）`;
  }
  syncCopyModalUI();
  if (DOM.modalCopy) {
    DOM.modalCopy.style.display = 'flex';
    DOM.modalCopy.setAttribute('aria-hidden', 'false');
  }
}

function closeCopyModal() {
  if (DOM.modalCopy) {
    DOM.modalCopy.style.display = 'none';
    DOM.modalCopy.setAttribute('aria-hidden', 'true');
  }
  copyModalState.cards = [];
}

if (DOM.modalCopy) {
  DOM.modalCopy.querySelectorAll('[data-copy-field]').forEach(btn => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.copyField;
      if (!(field in copyModalState.prefs)) return;
      copyModalState.prefs[field] = !copyModalState.prefs[field];
      saveCopyPrefs();
      syncCopyModalUI();
    });
  });

  DOM.modalCopy.addEventListener('click', (e) => {
    if (e.target === DOM.modalCopy) closeCopyModal();
  });
}

if (DOM.btnCopyModalShare) {
  DOM.btnCopyModalShare.addEventListener('click', async () => {
    const text = formatCardsForCopy(copyModalState.cards, copyModalState.prefs);
    if (!text) {
      alert('共有対象の文字がありません。');
      return;
    }
    if (!navigator.share) {
      alert('このブラウザでは共有機能を利用できません。');
      return;
    }
    try {
      await navigator.share({ text });
      closeCopyModal();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      alert('共有に失敗しました。');
    }
  });
}

if (DOM.btnCopyModalExec) {
  DOM.btnCopyModalExec.addEventListener('click', async () => {
    const text = formatCardsForCopy(copyModalState.cards, copyModalState.prefs);
    if (!text) {
      alert('コピー対象の文字がありません。');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      closeCopyModal();
      alert('コピーしました。');
    } catch (_) {
      alert('コピーに失敗しました。');
    }
  });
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
let deskModule = null;

const settingsModule = initSettingsModule({
  onDisplayPrefsChanged: async (opts) => {
    await renderTimeline(opts);
    if (deskModule) deskModule.syncDisplayPrefs();
  }
});

const shelfModule = initShelfModule({
  onTimelineUpdated: () => renderTimeline({ forceBottom: true }),
  onShelfCountChanged: () => dataManagerModule.updateStats(),
  onCloseWings: closeAllWings,
  onOpenCopyModal: openCopyModal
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

deskModule = initDeskModule({
  onSavedToShelf: async () => {
    state.selectedIds.clear();
    DOM.timeline.querySelectorAll('.card-check').forEach(chk => { chk.checked = false; });
    updateSelectionBar();
    await shelfModule.renderList();
    await dataManagerModule.updateStats();
  },
  onOpenCopyModal: openCopyModal,
  onDeselectCards: (removedIds) => {
    const removedSet = new Set(removedIds);
    removedSet.forEach(id => state.selectedIds.delete(id));
    DOM.timeline.querySelectorAll('.card').forEach(el => {
      const id = Number(el.dataset.id);
      if (removedSet.has(id)) {
        const chk = el.querySelector('.card-check');
        if (chk) chk.checked = false;
      }
    });
    updateSelectionBar();
  },
  onCloseDesk: () => {
    updateHeaderButtons();
  },
  getOneLine: () => Boolean(settingsModule.getDisplayPrefs().oneLine)
});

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
    searchModule.isActive() ||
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
  shelfModule.exitReadingRoom();
  DOM.panelDisplay.classList.remove('active');
  DOM.panelShelf.classList.remove('active');
  state.activeWing = wingName;

  if (wingName === 'display') {
    DOM.panelDisplay.classList.add('active');
    await renderDisplayPanel();
  } else if (wingName === 'shelf') {
    DOM.panelShelf.classList.add('active');
    updateDynamicDatePlaceholders();
    updatePartialBackupTargetLabels(state.lastRenderedIds.length);
    document.querySelectorAll('[data-json-target]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.jsonTarget === state.jsonExportTarget);
    });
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
    .replace(/\u3000/g, ' ')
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
    del.className = 'helper-tag-chip-del';
    del.textContent = '−';
    del.title = `${tag} を削除`;
    del.addEventListener('click', () => {
      state.helperTags = state.helperTags.filter(t => t !== tag);
      saveHelperTags();
      renderAllHelperTagUIs();
    });

    wrap.appendChild(label);
    wrap.appendChild(del);
    DOM.workshopHelperTagList.appendChild(wrap);
  });
}

function renderAllHelperTagUIs() {
  renderWorkshopHelperTagList();
  renderFilterAndHiddenHelperTags();
  renderEditHelperTags();
}
function addWorkshopHelperTag() {
  if (!DOM.workshopNewHelperTag) return;
  const raw = DOM.workshopNewHelperTag.value.replace(/\r?\n/g, '').trim().split(/\s+/)[0] || '';
  const tag = normalizeTagToken(raw);
  if (!tag) {
    alert('タグを入力してください。');
    return;
  }
  if (!state.helperTags.includes(tag)) {
    state.helperTags.push(tag);
    saveHelperTags();
  }
  DOM.workshopNewHelperTag.value = '';
  renderAllHelperTagUIs();
}

if (DOM.btnWorkshopAddHelperTag) {
  DOM.btnWorkshopAddHelperTag.addEventListener('click', addWorkshopHelperTag);
}
if (DOM.workshopNewHelperTag) {
  let workshopTagComposing = false;
  DOM.workshopNewHelperTag.addEventListener('compositionstart', () => {
    workshopTagComposing = true;
  });
  DOM.workshopNewHelperTag.addEventListener('compositionend', () => {
    workshopTagComposing = false;
  });
  DOM.workshopNewHelperTag.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (workshopTagComposing || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      addWorkshopHelperTag();
    }
  });
}

if (DOM.workshopExportFilename) {
  let exportNameComposing = false;
  DOM.workshopExportFilename.addEventListener('compositionstart', () => {
    exportNameComposing = true;
  });
  DOM.workshopExportFilename.addEventListener('compositionend', () => {
    exportNameComposing = false;
  });
  DOM.workshopExportFilename.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (exportNameComposing || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
    }
  });
}

// --- 期間・表示タグ・非表示タグ絞り込み＆検索範囲切替ロジック ---
function extractExplicitFilterInfo(rawQuery) {
  const tokens = parseTokensFromInput(rawQuery);
  const explicitTags = new Set();
  let explicitTagNashi = false;
  tokens.forEach(tok => {
    if (tok === '|') return;
    if (isTagNashiToken(tok)) {
      explicitTagNashi = true;
      return;
    }
    explicitTags.add((tok.startsWith('#') ? tok : '#' + tok).toLowerCase());
  });
  return { explicitTags, explicitTagNashi };
}

function extractHiddenInfo(rawQuery) {
  const tokens = parseTokensFromInput(rawQuery);
  const hiddenTags = new Set();
  let hideTagNashi = false;
  tokens.forEach(tok => {
    if (tok === '|') return;
    if (isTagNashiToken(tok)) {
      hideTagNashi = true;
      return;
    }
    hiddenTags.add((tok.startsWith('#') ? tok : '#' + tok).toLowerCase());
  });
  return { hiddenTags, hideTagNashi };
}

function matchTagQuery(card, rawQuery) {
  const normalized = (rawQuery || '')
    .replace(/[｜│❘]/g, '|')
    .replace(/\u3000/g, ' ')
    .trim();
  if (!normalized) return true;

  const orGroups = normalized
    .split('|')
    .map(g => g.trim().split(/\s+/).filter(Boolean))
    .filter(terms => terms.length > 0);
  if (orGroups.length === 0) return true;

  const cardTags = Array.isArray(card.tags) ? card.tags : [];
  const lowerTags = cardTags.map(t => t.toLowerCase());

  return orGroups.some(andTerms =>
    andTerms.every(term => {
      if (isTagNashiToken(term)) {
        return cardTags.length === 0;
      }
      const withHash = (term.startsWith('#') ? term : '#' + term).toLowerCase();
      return lowerTags.includes(withHash);
    })
  );
}

function applyDisplayFilters(allCards) {
  // タイムマシン一時解除中は全期間・全タグを表示
  if (state.timeMachineActive) {
    return [...allCards];
  }

  let result = [...allCards];

  if (state.filterDateFrom) {
    const fromTs = new Date(`${state.filterDateFrom}T00:00:00`).getTime();
    if (!Number.isNaN(fromTs)) result = result.filter(c => c.id >= fromTs);
  }

  if (state.filterDateTo) {
    const toTs = new Date(`${state.filterDateTo}T23:59:59.999`).getTime();
    if (!Number.isNaN(toTs)) result = result.filter(c => c.id <= toTs);
  }

  if (state.filterTagQuery.trim()) {
    result = result.filter(c => matchTagQuery(c, state.filterTagQuery));
  }

  const { hiddenTags, hideTagNashi } = extractHiddenInfo(state.hiddenTagQuery);
  if (hiddenTags.size > 0 || hideTagNashi) {
    const { explicitTags, explicitTagNashi } = extractExplicitFilterInfo(state.filterTagQuery);
    const activeHidden = new Set([...hiddenTags].filter(t => !explicitTags.has(t)));
    const activeHideTagNashi = hideTagNashi && !explicitTagNashi;

    if (activeHidden.size > 0 || activeHideTagNashi) {
      result = result.filter(c => {
        const cardTags = Array.isArray(c.tags) ? c.tags : [];
        if (activeHideTagNashi && cardTags.length === 0) return false;
        const lowerTags = cardTags.map(t => t.toLowerCase());
        return !lowerTags.some(t => activeHidden.has(t));
      });
    }
  }

  return result;
}

function filterCards(allCards) {
  const mode = searchModule.getMode();

  // 推敲固定中は確定メンバー＋新規追加カードを維持表示
  if (mode === 'suiko') {
    return searchModule.filterCards([...allCards]);
  }

  // 検索中はバナーの範囲設定（対象：表示中 ／ 対象：すべて）に従う
  if (mode === 'searching') {
    const baseCards = searchModule.getScope() === 'all'
      ? [...allCards]
      : applyDisplayFilters(allCards);
    return searchModule.filterCards(baseCards);
  }

  return applyDisplayFilters(allCards);
}

function updatePartialBackupTargetLabels(displayedCount) {
  if (DOM.btnJsonTargetDisplayed) {
    DOM.btnJsonTargetDisplayed.textContent = `表示中 (${displayedCount})`;
  }
  if (DOM.btnJsonTargetSelected) {
    DOM.btnJsonTargetSelected.textContent = `選択中 (${state.selectedIds.size})`;
  }
}

// --- 表示パネル描画（期間・タグ・非表示タグ・工房） ---
async function renderDisplayPanel() {
  const allCards = await loadAllCards();
  const filtered = filterCards(allCards);

  if (DOM.displayStatus) {
    DOM.displayStatus.textContent = `${filtered.length}／${allCards.length}`;
  }

  updatePartialBackupTargetLabels(filtered.length);

  if (DOM.filterDateFrom && document.activeElement !== DOM.filterDateFrom) {
    DOM.filterDateFrom.value = formatIsoToSlash(state.filterDateFrom);
  }
  if (DOM.filterDateFromPicker) {
    DOM.filterDateFromPicker.value = state.filterDateFrom;
  }
  if (DOM.filterDateTo && document.activeElement !== DOM.filterDateTo) {
    DOM.filterDateTo.value = formatIsoToSlash(state.filterDateTo);
  }
  if (DOM.filterDateToPicker) {
    DOM.filterDateToPicker.value = state.filterDateTo;
  }

  if (DOM.filterTagInput.value !== state.filterTagQuery) {
    DOM.filterTagInput.value = state.filterTagQuery;
  }
  if (DOM.hiddenTagInput && DOM.hiddenTagInput.value !== state.hiddenTagQuery) {
    DOM.hiddenTagInput.value = state.hiddenTagQuery;
  }

  renderAllHelperTagUIs();

  // 全カードの使用中タグ集計（表示するタグ・表示しないタグの折りたたみ一覧用）
  const allTagCounts = new Map();
  allCards.forEach(c => {
    (Array.isArray(c.tags) ? c.tags : []).forEach(t => {
      allTagCounts.set(t, (allTagCounts.get(t) || 0) + 1);
    });
  });
  const sortedAllTags = Array.from(allTagCounts.entries()).sort((a, b) => b[1] - a[1]);

  renderActiveTagToggleList(
    DOM.filterActiveTags,
    sortedAllTags,
    state.filterTagQuery,
    async (tag) => {
      state.timeMachineActive = false;
      state.filterTagQuery = toggleTokenInInput(DOM.filterTagInput.value, tag, { allowBare: true });
      DOM.filterTagInput.value = state.filterTagQuery;
      saveDisplayFilterState();
      await applyFilterAndRefresh();
    }
  );

  renderActiveTagToggleList(
    DOM.hiddenActiveTags,
    sortedAllTags,
    state.hiddenTagQuery,
    async (tag) => {
      state.timeMachineActive = false;
      state.hiddenTagQuery = toggleTokenInInput(DOM.hiddenTagInput.value, tag, { allowBare: true });
      DOM.hiddenTagInput.value = state.hiddenTagQuery;
      saveDisplayFilterState();
      await applyFilterAndRefresh();
    }
  );

  document.querySelectorAll('[data-tag-edit-scope]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tagEditScope === state.tagEditScope);
  });

  // 工房・すでにつけたタグを書き換える：対象範囲内の使用中タグ一覧
  const scopeCards = state.tagEditScope === 'all' ? allCards : filtered;
  const tagCounts = new Map();
  scopeCards.forEach(c => {
    (Array.isArray(c.tags) ? c.tags : []).forEach(t => {
      tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    });
  });

  DOM.tagEditActiveList.innerHTML = '';
  const sortedTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]);
  if (sortedTags.length === 0) {
    DOM.tagEditActiveList.innerHTML = '<span style="color:var(--muted-color); font-size:var(--ui-small);">タグはありません。</span>';
  } else {
    sortedTags.forEach(([tag, count]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip';
      btn.textContent = `${tag} (${count})`;
      btn.addEventListener('click', () => {
        DOM.tagEditFrom.value = tag;
      });
      DOM.tagEditActiveList.appendChild(btn);
    });
  }
}

// --- 期間・表示タグ・非表示タグ入力イベント ---
async function applyFilterAndRefresh() {
  await renderTimeline({ forceBottom: true });
  await renderDisplayPanel();
}

function bindDateField(textEl, pickerEl, stateKey) {
  let timer = null;

  const commitText = async (normalizeText) => {
    const raw = (textEl.value || '').replace(/\r?\n/g, '').trim();
    if (textEl.value.includes('\n')) {
      textEl.value = raw;
    }

    if (!raw) {
      const changed = state[stateKey] !== '';
      state.timeMachineActive = false;
      state[stateKey] = '';
      if (pickerEl) pickerEl.value = '';
      saveDisplayFilterState();
      if (changed) await applyFilterAndRefresh();
      return;
    }

    const iso = parseFlexibleDateToIso(raw);
    if (!iso) return;

    const changed = state[stateKey] !== iso;
    state.timeMachineActive = false;
    state[stateKey] = iso;
    if (pickerEl) pickerEl.value = iso;
    if (normalizeText) textEl.value = formatIsoToSlash(iso);
    saveDisplayFilterState();
    if (changed) await applyFilterAndRefresh();
  };

  if (textEl) {
    textEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(timer);
        commitText(true);
      }
    });
    textEl.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => commitText(false), 200);
    });
    textEl.addEventListener('blur', () => {
      clearTimeout(timer);
      commitText(true);
    });
  }

  if (pickerEl) {
    pickerEl.addEventListener('change', async () => {
      const iso = parseFlexibleDateToIso(pickerEl.value);
      state.timeMachineActive = false;
      state[stateKey] = iso;
      if (textEl) textEl.value = formatIsoToSlash(iso);
      saveDisplayFilterState();
      await applyFilterAndRefresh();
    });
  }
}

bindDateField(DOM.filterDateFrom, DOM.filterDateFromPicker, 'filterDateFrom');
bindDateField(DOM.filterDateTo, DOM.filterDateToPicker, 'filterDateTo');

DOM.btnClearDate.addEventListener('click', async () => {
  state.timeMachineActive = false;
  state.filterDateFrom = '';
  state.filterDateTo = '';
  if (DOM.filterDateFrom) DOM.filterDateFrom.value = '';
  if (DOM.filterDateFromPicker) DOM.filterDateFromPicker.value = '';
  if (DOM.filterDateTo) DOM.filterDateTo.value = '';
  if (DOM.filterDateToPicker) DOM.filterDateToPicker.value = '';
  saveDisplayFilterState();
  await applyFilterAndRefresh();
});

let tagFilterTimer = null;
DOM.filterTagInput.addEventListener('input', () => {
  state.timeMachineActive = false;
  state.filterTagQuery = DOM.filterTagInput.value;
  saveDisplayFilterState();
  clearTimeout(tagFilterTimer);
  tagFilterTimer = setTimeout(applyFilterAndRefresh, 200);
});

DOM.btnClearTag.addEventListener('click', async () => {
  state.timeMachineActive = false;
  state.filterTagQuery = '';
  DOM.filterTagInput.value = '';
  saveDisplayFilterState();
  await applyFilterAndRefresh();
});

let hiddenTagTimer = null;
if (DOM.hiddenTagInput) {
  DOM.hiddenTagInput.addEventListener('input', () => {
    state.timeMachineActive = false;
    state.hiddenTagQuery = DOM.hiddenTagInput.value;
    saveDisplayFilterState();
    clearTimeout(hiddenTagTimer);
    hiddenTagTimer = setTimeout(applyFilterAndRefresh, 200);
  });
}

if (DOM.btnClearHiddenTag) {
  DOM.btnClearHiddenTag.addEventListener('click', async () => {
    state.timeMachineActive = false;
    state.hiddenTagQuery = '';
    if (DOM.hiddenTagInput) DOM.hiddenTagInput.value = '';
    saveDisplayFilterState();
    await applyFilterAndRefresh();
  });
}

// --- 工房：すでにつけたタグを書き換えるイベント ---
document.querySelectorAll('[data-tag-edit-scope]').forEach(btn => {
  btn.addEventListener('click', async () => {
    state.tagEditScope = btn.dataset.tagEditScope;
    await renderDisplayPanel();
  });
});

async function getTagEditTargets() {
  const allCards = await loadAllCards();
  return state.tagEditScope === 'all' ? allCards : filterCards(allCards);
}

DOM.btnTagReplace.addEventListener('click', async () => {
  const fromTag = normalizeTagToken(DOM.tagEditFrom.value);
  const toTag = normalizeTagToken(DOM.tagEditTo.value);
  if (!fromTag) {
    alert('対象タグを入力してください。');
    return;
  }

  const targets = await getTagEditTargets();
  const matched = targets.filter(c => Array.isArray(c.tags) && c.tags.includes(fromTag));
  if (matched.length === 0) {
    alert(`対象範囲に「${fromTag}」の付いたカードはありません。`);
    return;
  }

  const scopeLabel = state.tagEditScope === 'all' ? '全期間' : '表示期間';
  const actionLabel = toTag
    ? `「${fromTag}」→「${toTag}」へ置換`
    : `「${fromTag}」を削除`;

  if (!confirm(`${scopeLabel}の ${matched.length}枚 に対して、${actionLabel}しますか？`)) return;

  const now = Date.now();
  const updated = matched.map(c => {
    const next = [];
    (c.tags || []).forEach(t => {
      if (t === fromTag) {
        if (toTag && !next.includes(toTag)) next.push(toTag);
      } else if (!next.includes(t)) {
        next.push(t);
      }
    });
    return { ...c, tags: next, lastupdated: now };
  });

  await bulkSaveCards(updated);
  DOM.tagEditFrom.value = '';
  DOM.tagEditTo.value = '';
  await renderTimeline({ preserveScroll: true });
  await renderDisplayPanel();
  alert(`完了しました (${updated.length}枚)。`);
});

DOM.btnTagAdd.addEventListener('click', async () => {
  const addTags = DOM.tagEditAdd.value
    .trim()
    .split(/\s+/)
    .map(normalizeTagToken)
    .filter(Boolean);

  if (addTags.length === 0) {
    alert('追加するタグを入力してください。');
    return;
  }

  const targets = await getTagEditTargets();
  if (targets.length === 0) {
    alert('対象のカードがありません。');
    return;
  }

  const scopeLabel = state.tagEditScope === 'all' ? '全期間' : '表示期間';
  if (!confirm(`${scopeLabel}の ${targets.length}枚 に ${addTags.join(' ')} を追加しますか？`)) return;

  const now = Date.now();
  const updated = [];
  targets.forEach(c => {
    const current = Array.isArray(c.tags) ? [...c.tags] : [];
    let changed = false;
    addTags.forEach(t => {
      if (!current.includes(t)) {
        current.push(t);
        changed = true;
      }
    });
    if (changed) {
      updated.push({ ...c, tags: current, lastupdated: now });
    }
  });

  if (updated.length > 0) await bulkSaveCards(updated);
  DOM.tagEditAdd.value = '';
  await renderTimeline({ preserveScroll: true });
  await renderDisplayPanel();
  alert(`タグを追加しました (${updated.length}枚)。`);
});

// --- 書庫 backup：部分バックアップ（表示中／選択中のカードを .txt で保存・共有） ---
document.querySelectorAll('[data-json-target]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.jsonExportTarget = btn.dataset.jsonTarget;
    document.querySelectorAll('[data-json-target]').forEach(el => {
      el.classList.toggle('active', el.dataset.jsonTarget === state.jsonExportTarget);
    });
  });
});

function buildPartialBackupFileName() {
  const raw = DOM.workshopExportFilename
    ? DOM.workshopExportFilename.value.replace(/[\r\n]/g, '').trim()
    : '';
  const sanitized = raw.replace(/[\\\/:*?"<>|]/g, '').trim();
  if (!sanitized) {
    return `${makeTimestampStr()}.txt`;
  }
  return /\.txt$/i.test(sanitized) ? sanitized : `${sanitized}.txt`;
}

async function buildWorkshopPartialBackup() {
  let cards = [];
  if (state.jsonExportTarget === 'selected') {
    cards = await getSelectedCardsOrdered();
    if (cards.length === 0) {
      alert('チェック選択中のカードがありません。');
      return null;
    }
  } else {
    const allCards = await loadAllCards();
    const map = new Map(allCards.map(c => [c.id, c]));
    cards = state.lastRenderedIds.map(id => map.get(id)).filter(Boolean);
    if (cards.length === 0) {
      alert('表示中のカードがありません。');
      return null;
    }
  }

  const payload = {
    app: 'saikiyo2',
    version: 2,
    type: 'card_pack',
    exportedAt: Date.now(),
    cards,
    shelves: []
  };
  const textStr = JSON.stringify(payload, null, 2);
  const fileName = buildPartialBackupFileName();
  return { textStr, fileName, count: cards.length };
}

if (DOM.btnWorkshopExportShare) {
  DOM.btnWorkshopExportShare.addEventListener('click', async () => {
    const exp = await buildWorkshopPartialBackup();
    if (!exp) return;

    const file = new File([exp.textStr], exp.fileName, { type: 'text/plain' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'さいきよ2 部分バックアップ',
          text: `カード ${exp.count}枚`
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    downloadTextFile(exp.textStr, exp.fileName);
    alert(`ファイルを保存しました (${exp.count}枚)。`);
  });
}

if (DOM.btnWorkshopExportFile) {
  DOM.btnWorkshopExportFile.addEventListener('click', async () => {
    const exp = await buildWorkshopPartialBackup();
    if (!exp) return;
    downloadTextFile(exp.textStr, exp.fileName);
  });
}

// --- タイムマシン（でかける：記憶済み条件を壊さず一時全期間切替 ／ かえる：元の条件へ戻して最新へ） ---
DOM.btnTimemachineGo.addEventListener('click', async () => {
  const val = DOM.timemachineDate.value;
  if (!val) {
    alert('日付を指定してください。');
    return;
  }

  state.timeMachineActive = true;
  searchModule.reset({ clearInputs: true, silent: true });

  await renderTimeline({ preserveScroll: false });

  const cards = Array.from(DOM.timeline.querySelectorAll('.card'));
  const sortOrder = getSortOrder();
  let targetEl = null;

  if (sortOrder === 'asc') {
    const targetTs = new Date(`${val}T00:00:00`).getTime();
    targetEl = cards.find(el => Number(el.dataset.id) >= targetTs) || cards[cards.length - 1];
  } else {
    const targetTs = new Date(`${val}T23:59:59.999`).getTime();
    targetEl = cards.find(el => Number(el.dataset.id) <= targetTs) || cards[cards.length - 1];
  }

  if (!targetEl) {
    alert('タイムラインにカードがありません。');
    return;
  }

  closeAllWings();
  targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

DOM.btnTimemachineBack.addEventListener('click', async () => {
  state.timeMachineActive = false;
  await renderTimeline({ forceBottom: true });
  closeAllWings();
  const targetTop = getSortOrder() === 'desc' ? 0 : DOM.timeline.scrollHeight;
  DOM.timeline.scrollTo({ top: targetTop, behavior: 'smooth' });
});

// --- コンソール＆タイムライン ---
function adjustTimelinePadding({ allowAutoScroll = true } = {}) {
  const wasAtLatest = isTimelineAtLatest();
  const isConsoleOpen = DOM.consoleArea.classList.contains('open');
  const pad = isConsoleOpen ? Math.max(DOM.consoleArea.offsetHeight + 16, 120) : 110;
  DOM.timeline.style.paddingBottom = `${pad}px`;

  if (allowAutoScroll && wasAtLatest && getSortOrder() === 'asc' && state.selectedIds.size === 0) {
    DOM.timeline.scrollTop = DOM.timeline.scrollHeight;
  }
}

window.addEventListener('resize', () => adjustTimelinePadding({ allowAutoScroll: true }));
DOM.inputContent.addEventListener('input', () => adjustTimelinePadding({ allowAutoScroll: true }));

function openInputConsole() {
  const wasAtLatest = isTimelineAtLatest();
  DOM.btnFab.style.display = 'none';
  DOM.consoleArea.classList.add('open');
  adjustTimelinePadding({ allowAutoScroll: wasAtLatest });
  setTimeout(() => DOM.inputContent.focus(), 100);
  history.pushState({ state: 'inputMode' }, '');
}

function closeInputConsole() {
  DOM.consoleArea.classList.remove('open');
  if (state.selectedIds.size === 0) {
    DOM.btnFab.style.display = 'flex';
  }
  adjustTimelinePadding({ allowAutoScroll: false });
  DOM.inputContent.blur();
  DOM.inputTags.blur();
}

DOM.btnFab.addEventListener('click', openInputConsole);

window.addEventListener('popstate', () => {
  if (DOM.consoleArea.classList.contains('open')) closeInputConsole();
});

function handleCheckboxChange(cardId, isChecked) {
  if (isChecked) {
    state.selectedIds.add(cardId);
    if (DOM.consoleArea.classList.contains('open')) history.back();
  } else {
    state.selectedIds.delete(cardId);
  }
  updateSelectionBar();
}

function updateSelectionBar() {
  updateSelectionBarUI(state.selectedIds.size, DOM);
  updatePartialBackupTargetLabels(state.lastRenderedIds.length);
}

async function renderTimeline({ forceBottom = false, preserveScroll = false } = {}) {
  const prevScroll = DOM.timeline.scrollTop;
  const wasAtLatest = isTimelineAtLatest();

  const allCards = await loadAllCards();
  DOM.timeline.innerHTML = '';

  const displayCards = filterCards(allCards);
  const sortOrder = getSortOrder();
  displayCards.sort((a, b) => (sortOrder === 'desc' ? b.id - a.id : a.id - b.id));
  state.lastRenderedIds = displayCards.map(c => c.id);

  const displayPrefs = settingsModule.getDisplayPrefs();
  displayCards.forEach(card => {
    const cardElement = createTankaCard(card, {
      isSelected: state.selectedIds.has(card.id),
      displayPrefs,
      onCheckChange: handleCheckboxChange,
      onOpenEdit: openEditPanel
    });
    DOM.timeline.appendChild(cardElement);
  });

  searchModule.updateUI(displayCards.length);
  updatePartialBackupTargetLabels(displayCards.length);

  if (preserveScroll) {
    DOM.timeline.scrollTop = prevScroll;
  } else if (forceBottom || wasAtLatest) {
    DOM.timeline.scrollTop = sortOrder === 'desc' ? 0 : DOM.timeline.scrollHeight;
  } else {
    DOM.timeline.scrollTop = prevScroll;
  }
}

async function getSelectedCardsOrdered() {
  const cards = (await Promise.all(Array.from(state.selectedIds).map(id => getCard(id)))).filter(Boolean);
  const sortOrder = getSortOrder();
  cards.sort((a, b) => (sortOrder === 'desc' ? b.id - a.id : a.id - b.id));
  return cards;
}

if (DOM.btnDockCopy) {
  DOM.btnDockCopy.addEventListener('click', async () => {
    if (state.selectedIds.size === 0) return;
    const cards = await getSelectedCardsOrdered();
    if (cards.length === 0) return;
    openCopyModal(cards);
  });
}

if (DOM.btnDockDelete) {
  DOM.btnDockDelete.addEventListener('click', async () => {
    if (state.selectedIds.size === 0) return;
    const cards = await getSelectedCardsOrdered();
    if (cards.length === 0) return;
    if (!confirm(`選択中の ${cards.length}枚 をゴミ箱へ移しますか？\n※書庫の取り込み→ゴミ箱からいつでも戻せます。`)) return;
    await dataManagerModule.moveCardsToTrash(cards);
    state.selectedIds.clear();
    updateSelectionBar();
    await renderTimeline({ preserveScroll: true });
  });
}

DOM.btnSelectAll.addEventListener('click', () => {
  DOM.timeline.querySelectorAll('.card').forEach(el => {
    const id = Number(el.dataset.id);
    if (!Number.isNaN(id)) {
      state.selectedIds.add(id);
      const chk = el.querySelector('.card-check');
      if (chk) chk.checked = true;
    }
  });
  updateSelectionBar();
});

DOM.btnCancelSelection.addEventListener('click', () => {
  state.selectedIds.clear();
  DOM.timeline.querySelectorAll('.card-check').forEach(chk => { chk.checked = false; });
  updateSelectionBar();
});

DOM.btnToDesk.addEventListener('click', async () => {
  if (state.selectedIds.size === 0) return;
  const cards = await getSelectedCardsOrdered();
  if (cards.length === 0) return;
  deskModule.open(cards);
  updateHeaderButtons();
});

DOM.btnSend.addEventListener('click', async () => {
  const content = DOM.inputContent.value.trim();
  if (!content) return;

  const tags = DOM.inputTags.value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(t => (t.startsWith('#') ? t : '#' + t));

  const now = Date.now();
  await saveCard({ id: now, content, memo: '', tags, lastupdated: now });

  DOM.inputContent.value = '';
  DOM.inputTags.value = '';
  adjustTimelinePadding({ allowAutoScroll: false });

  const searchResult = searchModule.handleCardCreated(now);
  await renderTimeline({ forceBottom: searchResult !== 'added_suiko' });
});

// --- カード編集・一括編集パネル ---
function openEditPanel(card) {
  state.editingCardId = card.id;
  state.batchOriginalTags.clear();
  DOM.editPanelTitle.textContent = 'カード編集';
  DOM.editTimestamp.style.display = '';
  DOM.editTimestamp.textContent = formatDateWithWeekday(card.id);
  DOM.editContentView.innerText = card.content;
  DOM.editMemo.disabled = false;
  DOM.editMemo.value = card.memo || '';
  DOM.editTags.value = Array.isArray(card.tags) ? card.tags.join(' ') : '';
  DOM.editTagsHint.style.display = 'none';
  renderEditHelperTags();
  DOM.panelEdit.classList.add('active');
  updateHeaderButtons();
}

DOM.editTags.addEventListener('input', syncEditHelperTagStates);

DOM.btnBatchEdit.addEventListener('click', async () => {
  if (state.selectedIds.size === 0) return;
  const cards = await getSelectedCardsOrdered();
  if (cards.length === 0) return;

  state.editingCardId = 'batch';
  DOM.editPanelTitle.textContent = `一括編集 (${cards.length}枚)`;
  DOM.editTimestamp.style.display = 'none';
  DOM.editTimestamp.textContent = '';
  DOM.editContentView.innerText = cards.map(c => c.content).join('\n---\n');
  DOM.editMemo.value = '※複数選択時はメモを編集できません';
  DOM.editMemo.disabled = true;

  const unionTags = new Set();
  cards.forEach(c => {
    if (Array.isArray(c.tags)) {
      c.tags.forEach(t => {
        const cleaned = String(t).trim();
        if (cleaned) unionTags.add(cleaned.startsWith('#') ? cleaned : '#' + cleaned);
      });
    }
  });

  state.batchOriginalTags = new Set(unionTags);
  DOM.editTags.value = Array.from(unionTags).join(' ');
  DOM.editTagsHint.textContent = '消したタグだけ削除され、足したタグだけ追加されます（各カード固有のタグは保持）。';
  DOM.editTagsHint.style.display = 'block';
  renderEditHelperTags();
  DOM.panelEdit.classList.add('active');
  updateHeaderButtons();
});

DOM.btnSaveEdit.addEventListener('click', async () => {
  const newTagsInput = DOM.editTags.value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(t => (t.startsWith('#') ? t : '#' + t));
  const now = Date.now();

  if (state.editingCardId === 'batch') {
    const newTagSet = new Set(newTagsInput);
    const origTagSet = state.batchOriginalTags;
    const tagsToRemove = new Set([...origTagSet].filter(t => !newTagSet.has(t)));
    const tagsToAdd = new Set([...newTagSet].filter(t => !origTagSet.has(t)));

    const updatedCards = (await Promise.all(Array.from(state.selectedIds).map(async (id) => {
      const card = await getCard(id);
      if (!card) return null;
      const currentTags = Array.isArray(card.tags) ? card.tags : [];
      const nextTags = currentTags.filter(t => !tagsToRemove.has(t));
      tagsToAdd.forEach(t => {
        if (!nextTags.includes(t)) nextTags.push(t);
      });
      card.tags = nextTags;
      card.lastupdated = now;
      return card;
    }))).filter(Boolean);

    await bulkSaveCards(updatedCards);
    state.selectedIds.clear();
    state.batchOriginalTags.clear();
    updateSelectionBar();
  } else {
    const card = await getCard(state.editingCardId);
    if (card) {
      card.memo = DOM.editMemo.value;
      card.tags = Array.from(new Set(newTagsInput));
      card.lastupdated = now;
      await saveCard(card);
    }
  }

  await renderTimeline({ preserveScroll: true });
  closeFullPanels();
  updateHeaderButtons();
});

DOM.btnCopyEdit.addEventListener('click', async () => {
  if (state.editingCardId === 'batch') {
    const cards = await getSelectedCardsOrdered();
    if (cards.length === 0) return;
    openCopyModal(cards);
  } else {
    const card = await getCard(state.editingCardId);
    if (!card) return;
    const currentTags = Array.from(new Set(
      DOM.editTags.value
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(t => (t.startsWith('#') ? t : '#' + t))
    ));
    openCopyModal([{
      id: card.id,
      content: card.content,
      memo: DOM.editMemo.value,
      tags: currentTags
    }]);
  }
});

// 原本をタイムラインに残したまま書庫へコピー保管
DOM.btnShelfEdit.addEventListener('click', async () => {
  const now = Date.now();
  const inputTags = DOM.editTags.value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(t => (t.startsWith('#') ? t : '#' + t));

  if (state.editingCardId === 'batch') {
    const cards = await getSelectedCardsOrdered();
    if (cards.length === 0) return;

    const title = cards[0].content.replace(/\s+/g, '').slice(0, 5) || '無題';
    const items = cards.map(c => ({
      id: c.id,
      content: c.content,
      memo: c.memo || '',
      tags: Array.isArray(c.tags) ? [...c.tags] : [],
      lastupdated: c.lastupdated || c.id
    }));

    await saveShelf({ id: now, title, memo: '', tags: inputTags, items, order: now, lastupdated: now });
  } else {
    const card = await getCard(state.editingCardId);
    if (!card) return;

    const title = card.content.replace(/\s+/g, '').slice(0, 5) || '無題';
    const currentMemo = DOM.editMemo.value;
    const snapshot = {
      id: card.id,
      content: card.content,
      memo: currentMemo,
      tags: inputTags,
      lastupdated: card.lastupdated || card.id
    };

    await saveShelf({ id: now, title, memo: currentMemo, tags: inputTags, items: [snapshot], order: now, lastupdated: now });
  }

  alert('書庫へ保管しました。');
});

// ゴミ箱へ移動（ローカルストレージ隔離箱へ退避）
DOM.btnDeleteEdit.addEventListener('click', async () => {
  if (state.editingCardId === 'batch') {
    const cards = await getSelectedCardsOrdered();
    if (cards.length === 0) return;
    if (!confirm(`選択中の ${cards.length}枚 をゴミ箱へ移しますか？\n※書庫の取り込み→ゴミ箱からいつでも戻せます。`)) return;
    await dataManagerModule.moveCardsToTrash(cards);
    state.selectedIds.clear();
  } else {
    const card = await getCard(state.editingCardId);
    if (!card) return;
    if (!confirm('このカードをゴミ箱へ移しますか？\n※書庫の取り込み→ゴミ箱からいつでも戻せます。')) return;
    await dataManagerModule.moveCardsToTrash([card]);
    state.selectedIds.delete(card.id);
  }

  updateSelectionBar();
  await renderTimeline({ preserveScroll: true });
  closeFullPanels();
  updateHeaderButtons();
});

// --- 起動処理 ---
window.addEventListener('DOMContentLoaded', async () => {
  settingsModule.load();
  loadDisplayFilterState();
  loadHelperTags();
  loadCopyPrefs();
  updateDynamicDatePlaceholders();
  renderAllHelperTagUIs();
  await initDB();
  await dataManagerModule.migrateLegacyTrash();

  const importedFromUmi = await consumeUmiImport();

  adjustTimelinePadding({ allowAutoScroll: false });
  await renderTimeline({ forceBottom: true });

  if (importedFromUmi) {
    alert(`うみべりから1首受け取りました（${UMI_IMPORT_TAG}）。`);
  } else if (!hasActiveFilter()) {
    const savedScroll = localStorage.getItem(SCROLL_POS_KEY);
    if (savedScroll !== null) {
      const pos = parseInt(savedScroll, 10);
      if (!Number.isNaN(pos)) DOM.timeline.scrollTop = pos;
    }
  }

  updateHeaderButtons();
});
