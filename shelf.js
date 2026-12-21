/** さいきよ2 - 書庫モジュール（×全廃・右フリック仮の戻す箱・閲覧室HUD・共通コピーモーダル統一・D&D・たてがき連携・全体バックアップ） */

import {
  saveCard,
  loadAllCards,
  bulkSaveCards,
  loadAllShelves,
  getShelf,
  bulkSaveShelves,
  deleteShelf
} from './db.js';
import { formatDateWithWeekday } from './ui.js';

const TATEGAKI_TRANSFER_KEY = 'saikiyo2_tategaki_payload';

function makeTimestampStr() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const hm = `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `${ymd}_${hm}`;
}

export function downloadTextFile(jsonStr, fileName) {
  const blob = new Blob([jsonStr], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function shareOrDownload(jsonStr, fileName, title, text) {
  const file = new File([jsonStr], fileName, { type: 'text/plain' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  downloadTextFile(jsonStr, fileName);
  alert('ファイルとして保存しました。');
}

function prependTitleToMemo(title, memo) {
  const cleanTitle = String(title || '').trim();
  const cleanMemo = String(memo || '').trim();
  if (!cleanTitle || cleanTitle === '無題') return cleanMemo;
  if (!cleanMemo) return cleanTitle;
  const firstLine = cleanMemo.split(/\r?\n/)[0].trim();
  if (firstLine === cleanTitle) return cleanMemo;
  return `${cleanTitle}\n${cleanMemo}`;
}

// 閲覧室即コピー：共通コピーモーダル準拠（タイトル → 日時 → 本文 → メモ → タグ）
function buildReadingRoomCopyText(shelf) {
  const sections = [];

  const headerLines = [];
  const title = (shelf.title || '').trim();
  if (title) headerLines.push(title);
  if (shelf.id) headerLines.push(formatDateWithWeekday(shelf.id));
  if (headerLines.length > 0) sections.push(headerLines.join('\n'));

  const items = Array.isArray(shelf.items) ? shelf.items : [];
  const bodyBlock = items.map(i => i.content).filter(Boolean).join('\n\n');
  if (bodyBlock) sections.push(bodyBlock);

  const footerLines = [];
  if (shelf.memo && shelf.memo.trim()) {
    footerLines.push(shelf.memo.trim());
  }
  if (Array.isArray(shelf.tags) && shelf.tags.length > 0) {
    const tagStr = shelf.tags.filter(Boolean).join(' ');
    if (tagStr) footerLines.push(tagStr);
  }
  if (footerLines.length > 0) sections.push(footerLines.join('\n'));

  return sections.join('\n\n');
}

export function initShelfModule({ onTimelineUpdated, onShelfCountChanged, onCloseWings, onOpenCopyModal }) {
  let currentDetailShelfId = null;
  let trayShelfIds = []; // 未確定のまま画面を離れても保持
  let suppressNextRowClick = false;

  const drag = {
    item: null,
    placeholder: null,
    isDragging: false,
    timer: null,
    startX: 0,
    startY: 0,
    origLeft: 0,
    offsetY: 0,
    lastY: 0,
    lastMoveTime: 0,
    scrollSpeedPxPerSec: 0,
    lastFrameTime: 0,
    rafId: null
  };

  const DOM = {
    panelShelf: document.getElementById('panel-shelf'),
    shelfListView: document.getElementById('shelf-list-view'),
    shelfList: document.getElementById('shelf-list'),
    shelfTray: document.getElementById('shelf-tray'),
    shelfTrayItems: document.getElementById('shelf-tray-items'),
    btnTrayScatter: document.getElementById('btn-shelf-tray-scatter'),
    btnTrayBlock: document.getElementById('btn-shelf-tray-block'),
    shelfDetailView: document.getElementById('shelf-detail-view'),
    shelfReadingContent: document.getElementById('shelf-reading-content'),
    shelfReadingHud: document.getElementById('shelf-reading-hud'),
    shelfDetailTitle: document.getElementById('shelf-detail-title'),
    shelfDetailMeta: document.getElementById('shelf-detail-meta'),
    shelfDetailMemo: document.getElementById('shelf-detail-memo'),
    shelfDetailItems: document.getElementById('shelf-detail-items'),
    btnShelfBackList: document.getElementById('btn-shelf-back-list'),
    btnShelfTategaki: document.getElementById('btn-shelf-tategaki'),
    btnShelfCopy: document.getElementById('btn-shelf-copy'),
    shelfExportFilename: document.getElementById('shelf-export-filename'),
    shelfExportFilenameHint: document.getElementById('shelf-export-filename-hint'),
    btnExportShare: document.getElementById('btn-export-share'),
    btnExportFile: document.getElementById('btn-export-file')
  };

  function updateFullBackupFilenameHint() {
    if (DOM.shelfExportFilenameHint) {
      DOM.shelfExportFilenameHint.textContent = `空欄だと ${makeTimestampStr()}.txt のように日付になります。`;
    }
  }

  function buildFullBackupFileName() {
    const raw = DOM.shelfExportFilename
      ? DOM.shelfExportFilename.value.replace(/[\r\n]/g, '').trim()
      : '';
    const sanitized = raw.replace(/[\\\/:*?"<>|]/g, '').trim();
    if (!sanitized) {
      return `${makeTimestampStr()}.txt`;
    }
    return /\.txt$/i.test(sanitized) ? sanitized : `${sanitized}.txt`;
  }

  if (DOM.shelfExportFilename) {
    let shelfExportNameComposing = false;
    DOM.shelfExportFilename.addEventListener('compositionstart', () => {
      shelfExportNameComposing = true;
    });
    DOM.shelfExportFilename.addEventListener('compositionend', () => {
      shelfExportNameComposing = false;
    });
    DOM.shelfExportFilename.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        if (shelfExportNameComposing || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
      }
    });
  }

  // --- 閲覧室 HUD 制御（アニメーションなし即時切替） ---
  function setReadingHudVisible(visible) {
    if (!DOM.shelfReadingHud) return;
    DOM.shelfReadingHud.classList.toggle('open', visible);
    DOM.shelfReadingHud.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  function toggleReadingHud() {
    if (!DOM.shelfReadingHud) return;
    const isOpen = DOM.shelfReadingHud.classList.contains('open');
    setReadingHudVisible(!isOpen);
  }

  function exitReadingRoom() {
    setReadingHudVisible(false);
    document.body.classList.remove('is-reading-room');
    if (DOM.panelShelf) DOM.panelShelf.classList.remove('is-reading-room');
    if (DOM.shelfDetailView) DOM.shelfDetailView.style.display = 'none';
    if (DOM.shelfListView) DOM.shelfListView.style.display = 'block';
    currentDetailShelfId = null;
  }

  // --- 仮の戻す箱（右下揃え・タップで元へ戻す） ---
  async function renderTray(shelvesCache = null) {
    if (!DOM.shelfTray || !DOM.shelfTrayItems) return;

    const shelves = shelvesCache || await loadAllShelves();
    const shelfMap = new Map(shelves.map(s => [s.id, s]));

    // DBに存在しないIDを掃除
    trayShelfIds = trayShelfIds.filter(id => shelfMap.has(id));

    DOM.shelfTrayItems.innerHTML = '';

    if (trayShelfIds.length === 0) {
      DOM.shelfTray.classList.remove('open');
      DOM.shelfTray.setAttribute('aria-hidden', 'true');
      return;
    }

    // 実行ボタン最下部固定・新しい項目を上方向へ積む
    [...trayShelfIds].reverse().forEach(id => {
      const shelf = shelfMap.get(id);
      if (!shelf) return;
      const items = Array.isArray(shelf.items) ? shelf.items : [];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'return-tray-item';
      btn.textContent = items.length > 1
        ? `${shelf.title || '無題'} (${items.length})`
        : (shelf.title || '無題');
      btn.title = 'タップで書棚へ戻す';
      btn.addEventListener('click', async () => {
        trayShelfIds = trayShelfIds.filter(tid => tid !== id);
        await renderList();
      });
      DOM.shelfTrayItems.appendChild(btn);
    });

    DOM.shelfTray.classList.add('open');
    DOM.shelfTray.setAttribute('aria-hidden', 'false');
  }

  // --- 右フリック検出（カード内側からの右フリックで仮の戻す箱へ投入） ---
  function attachRightFlickToRow(row, shelfId) {
    let tracking = false;
    let startX = 0;
    let startY = 0;
    let pointerId = null;

    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('.shelf-handle')) return;
      if (drag.isDragging) return;
      tracking = true;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
    });

    row.addEventListener('pointermove', (e) => {
      if (!tracking || e.pointerId !== pointerId) return;
      if (drag.isDragging) {
        tracking = false;
        return;
      }
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      // 縦スクロール意図なら追跡解除
      if (Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) {
        tracking = false;
      }
    }, { passive: true });

    const finishFlick = async (e) => {
      if (!tracking || e.pointerId !== pointerId) return;
      tracking = false;
      pointerId = null;
      if (drag.isDragging) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (dx >= 56 && dx > Math.abs(dy) * 1.35) {
        suppressNextRowClick = true;
        setTimeout(() => { suppressNextRowClick = false; }, 260);
        if (!trayShelfIds.includes(shelfId)) {
          trayShelfIds.push(shelfId);
          if (navigator.vibrate) navigator.vibrate(20);
          await renderList();
        }
      }
    };

    row.addEventListener('pointerup', finishFlick);
    row.addEventListener('pointercancel', () => {
      tracking = false;
      pointerId = null;
    });
  }

  async function renderList() {
    if (!DOM.shelfList) return;
    const shelves = await loadAllShelves();
    shelves.sort((a, b) => (a.order ?? a.id) - (b.order ?? b.id));

    await renderTray(shelves);

    const traySet = new Set(trayShelfIds);
    const visibleShelves = shelves.filter(s => !traySet.has(s.id));

    DOM.shelfList.innerHTML = '';

    if (shelves.length === 0) {
      DOM.shelfList.innerHTML = '<div class="shelf-empty">書庫は空です。カード編集の「書庫へ」または「机へ」から保管できます。</div>';
      return;
    }

    if (visibleShelves.length === 0) {
      DOM.shelfList.innerHTML = '<div class="shelf-empty">すべて右下の戻す箱に入っています。箱内の項目をタップすると書棚へ戻ります。</div>';
      return;
    }

    visibleShelves.forEach(shelf => {
      const items = Array.isArray(shelf.items) ? shelf.items : [];
      const isList = items.length > 1;

      const row = document.createElement('div');
      row.className = 'shelf-row' + (isList ? ' is-list' : '');
      row.dataset.id = shelf.id;

      const main = document.createElement('div');
      main.className = 'shelf-row-main';

      const titleEl = document.createElement('div');
      titleEl.className = 'shelf-row-title';
      titleEl.textContent = shelf.title || '無題';

      const metaEl = document.createElement('div');
      metaEl.className = 'shelf-row-meta';
      const dateStr = formatDateWithWeekday(shelf.id);
      const tagStr = Array.isArray(shelf.tags) && shelf.tags.length > 0 ? '  ' + shelf.tags.join(' ') : '';
      metaEl.textContent = isList
        ? `${items.length}枚 / ${dateStr}${tagStr}`
        : `${dateStr}${tagStr}`;

      main.appendChild(titleEl);
      main.appendChild(metaEl);
      main.addEventListener('click', () => {
        if (drag.isDragging || suppressNextRowClick) return;
        openDetail(shelf.id);
      });

      const controls = document.createElement('div');
      controls.className = 'shelf-row-controls';

      const handle = document.createElement('div');
      handle.className = 'shelf-handle';
      handle.innerHTML = '&#9776;';
      handle.addEventListener('pointerdown', (e) => handlePointerDown(e, row));

      controls.appendChild(handle);

      row.appendChild(main);
      row.appendChild(controls);
      attachRightFlickToRow(row, shelf.id);
      DOM.shelfList.appendChild(row);
    });
  }

  // --- D&D（ハンドル長押し並べ替え） ---
  function handlePointerDown(e, row) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    drag.item = row;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.isDragging = false;
    drag.timer = setTimeout(() => startDrag(e), 250);

    document.addEventListener('pointermove', checkDragThreshold, { passive: true });
    document.addEventListener('pointerup', cancelPreDrag);
    document.addEventListener('pointercancel', cancelPreDrag);
  }

  function checkDragThreshold(e) {
    if (!drag.item || drag.isDragging) return;
    if (Math.abs(e.clientX - drag.startX) > 10 || Math.abs(e.clientY - drag.startY) > 10) {
      cancelPreDrag();
    }
  }

  function cancelPreDrag() {
    clearTimeout(drag.timer);
    drag.timer = null;
    drag.item = null;
    document.removeEventListener('pointermove', checkDragThreshold);
    document.removeEventListener('pointerup', cancelPreDrag);
    document.removeEventListener('pointercancel', cancelPreDrag);
  }

  function startDrag(e) {
    if (!drag.item) return;
    drag.isDragging = true;
    document.removeEventListener('pointermove', checkDragThreshold);
    document.removeEventListener('pointerup', cancelPreDrag);
    document.removeEventListener('pointercancel', cancelPreDrag);

    const rect = drag.item.getBoundingClientRect();
    drag.origLeft = rect.left;
    drag.offsetY = e.clientY - rect.top;
    drag.lastY = e.clientY;

    drag.placeholder = document.createElement('div');
    drag.placeholder.className = 'shelf-placeholder';
    drag.placeholder.style.height = `${rect.height}px`;
    DOM.shelfList.insertBefore(drag.placeholder, drag.item);

    drag.item.classList.add('dragging');
    drag.item.style.width = `${rect.width}px`;
    drag.item.style.height = `${rect.height}px`;
    drag.item.style.left = `${rect.left}px`;
    drag.item.style.top = `${rect.top}px`;

    document.body.appendChild(drag.item);
    if (navigator.vibrate) navigator.vibrate(35);

    document.addEventListener('pointermove', handlePointerMove, { passive: false });
    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('pointercancel', handlePointerUp);
  }

  function checkIntersection() {
    if (!drag.item || !drag.placeholder) return;
    const checkX = drag.origLeft + (drag.item.offsetWidth / 2);
    const checkY = drag.lastY;
    const elements = document.elementsFromPoint(checkX, checkY);
    const target = elements.find(
      el => el.classList && el.classList.contains('shelf-row') && el.parentNode === DOM.shelfList
    );

    if (target && target !== drag.placeholder && target !== drag.item) {
      const targetRect = target.getBoundingClientRect();
      if (checkY < targetRect.top + targetRect.height / 2) {
        DOM.shelfList.insertBefore(drag.placeholder, target);
      } else {
        DOM.shelfList.insertBefore(drag.placeholder, target.nextSibling);
      }
    } else if (!target) {
      const listRect = DOM.shelfList.getBoundingClientRect();
      if (checkY > listRect.bottom) {
        DOM.shelfList.appendChild(drag.placeholder);
      } else if (checkY < listRect.top && DOM.shelfList.firstChild) {
        DOM.shelfList.insertBefore(drag.placeholder, DOM.shelfList.firstChild);
      }
    }
  }

  function stepAutoScroll(now) {
    if (!drag.isDragging || drag.scrollSpeedPxPerSec === 0) {
      drag.rafId = null;
      drag.lastFrameTime = 0;
      return;
    }
    if (!drag.lastFrameTime) drag.lastFrameTime = now;
    const dt = Math.min(0.05, (now - drag.lastFrameTime) / 1000);
    drag.lastFrameTime = now;

    DOM.panelShelf.scrollTop += drag.scrollSpeedPxPerSec * dt;
    checkIntersection();
    drag.rafId = requestAnimationFrame(stepAutoScroll);
  }

  function handlePointerMove(e) {
    if (!drag.isDragging || !drag.item) return;
    e.preventDefault();

    const now = Date.now();
    if (now - drag.lastMoveTime < 16) return;
    drag.lastMoveTime = now;

    drag.lastY = e.clientY;
    drag.item.style.left = `${drag.origLeft}px`;
    drag.item.style.top = `${e.clientY - drag.offsetY}px`;

    const panelRect = DOM.panelShelf.getBoundingClientRect();
    const dragRect = drag.item.getBoundingClientRect();
    const threshold = 72;
    const minSpeed = 70;
    const maxSpeed = 300;

    if (dragRect.top < panelRect.top + threshold) {
      const over = Math.max(0, (panelRect.top + threshold) - dragRect.top);
      const ratio = Math.min(1, over / threshold);
      drag.scrollSpeedPxPerSec = -(minSpeed + (maxSpeed - minSpeed) * ratio * ratio);
    } else if (dragRect.bottom > panelRect.bottom - threshold) {
      const over = Math.max(0, dragRect.bottom - (panelRect.bottom - threshold));
      const ratio = Math.min(1, over / threshold);
      drag.scrollSpeedPxPerSec = minSpeed + (maxSpeed - minSpeed) * ratio * ratio;
    } else {
      drag.scrollSpeedPxPerSec = 0;
    }

    if (drag.scrollSpeedPxPerSec !== 0 && !drag.rafId) {
      drag.lastFrameTime = 0;
      drag.rafId = requestAnimationFrame(stepAutoScroll);
    }

    checkIntersection();
  }

  async function handlePointerUp() {
    if (!drag.isDragging || !drag.item) return;

    drag.scrollSpeedPxPerSec = 0;
    if (drag.rafId) {
      cancelAnimationFrame(drag.rafId);
      drag.rafId = null;
    }
    drag.lastFrameTime = 0;

    DOM.shelfList.insertBefore(drag.item, drag.placeholder);
    drag.placeholder.remove();
    drag.placeholder = null;

    drag.item.classList.remove('dragging');
    drag.item.style.cssText = '';

    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerup', handlePointerUp);
    document.removeEventListener('pointercancel', handlePointerUp);

    drag.item = null;
    drag.isDragging = false;

    const visibleIds = Array.from(DOM.shelfList.querySelectorAll('.shelf-row')).map(el => Number(el.dataset.id));
    const orderedIds = [...visibleIds, ...trayShelfIds];
    const shelves = (await Promise.all(orderedIds.map(id => getShelf(id)))).filter(Boolean);
    shelves.forEach((shelf, idx) => {
      shelf.order = idx + 1;
    });
    await bulkSaveShelves(shelves);
  }

  // --- 閲覧室を開く ---
  async function openDetail(shelfId) {
    const shelf = await getShelf(shelfId);
    if (!shelf) return;

    currentDetailShelfId = shelf.id;
    DOM.shelfDetailTitle.textContent = shelf.title || '無題';

    const items = Array.isArray(shelf.items) ? shelf.items : [];
    const dateStr = formatDateWithWeekday(shelf.id);
    const tagStr = Array.isArray(shelf.tags) && shelf.tags.length > 0 ? '  ' + shelf.tags.join(' ') : '';
    DOM.shelfDetailMeta.textContent = items.length > 1
      ? `${items.length}枚 / ${dateStr}${tagStr}`
      : `${dateStr}${tagStr}`;

    if (shelf.memo && shelf.memo.trim()) {
      DOM.shelfDetailMemo.style.display = 'block';
      DOM.shelfDetailMemo.textContent = shelf.memo;
    } else {
      DOM.shelfDetailMemo.style.display = 'none';
    }

    DOM.shelfDetailItems.innerHTML = '';
    items.forEach((item, idx) => {
      const cardEl = document.createElement('div');
      cardEl.className = 'shelf-detail-card';

      const bodyEl = document.createElement('div');
      bodyEl.className = 'shelf-detail-card-body';
      bodyEl.textContent = item.content;

      const subEl = document.createElement('div');
      subEl.className = 'shelf-detail-card-sub';
      const itemDate = formatDateWithWeekday(item.id);
      const itemTags = Array.isArray(item.tags) && item.tags.length > 0 ? '  ' + item.tags.join(' ') : '';
      subEl.textContent = items.length > 1
        ? `${idx + 1}. ${itemDate}${itemTags}`
        : `${itemDate}${itemTags}`;

      cardEl.appendChild(bodyEl);
      cardEl.appendChild(subEl);
      DOM.shelfDetailItems.appendChild(cardEl);
    });

    DOM.shelfListView.style.display = 'none';
    DOM.shelfDetailView.style.display = 'block';
    document.body.classList.add('is-reading-room');
    if (DOM.panelShelf) DOM.panelShelf.classList.add('is-reading-room');
    setReadingHudVisible(false);
    DOM.shelfDetailView.scrollTop = 0;
  }

  // 閲覧室：画面タップで下部操作帯トグル／スクロールで自動非表示
  if (DOM.shelfReadingContent) {
    DOM.shelfReadingContent.addEventListener('click', () => {
      const sel = window.getSelection ? String(window.getSelection()) : '';
      if (sel && sel.trim().length > 0) return;
      toggleReadingHud();
    });
  }

  if (DOM.shelfDetailView) {
    DOM.shelfDetailView.addEventListener('scroll', () => {
      if (DOM.shelfReadingHud && DOM.shelfReadingHud.classList.contains('open')) {
        setReadingHudVisible(false);
      }
    }, { passive: true });
  }

  if (DOM.btnShelfBackList) {
    DOM.btnShelfBackList.addEventListener('click', (e) => {
      e.stopPropagation();
      exitReadingRoom();
    });
  }

  if (DOM.btnShelfTategaki) {
    DOM.btnShelfTategaki.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!currentDetailShelfId) return;
      const shelf = await getShelf(currentDetailShelfId);
      if (!shelf || !Array.isArray(shelf.items) || shelf.items.length === 0) return;

      const text = shelf.items.map(i => i.content).join('\n\n');
      try {
        localStorage.setItem(TATEGAKI_TRANSFER_KEY, JSON.stringify({
          text,
          title: shelf.title || '無題',
          sentAt: Date.now()
        }));
      } catch (_) {}

      location.href = 'tategaki.html';
    });
  }

  // 閲覧室コピー：共通コピーモーダルへ統一
  if (DOM.btnShelfCopy) {
    DOM.btnShelfCopy.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!currentDetailShelfId) return;
      const shelf = await getShelf(currentDetailShelfId);
      if (!shelf || !Array.isArray(shelf.items) || shelf.items.length === 0) return;

      setReadingHudVisible(false);
      if (onOpenCopyModal) {
        onOpenCopyModal(shelf.items);
        return;
      }

      const text = buildReadingRoomCopyText(shelf);
      try {
        await navigator.clipboard.writeText(text);
        alert('コピーしました。');
      } catch (_) {
        alert('コピーに失敗しました。');
      }
    });
  }

  // --- 仮の戻す箱：TL戻し2択（バラバラ／まとめて） ---
  async function allocateUniqueIds(count) {
    const existing = await loadAllCards();
    const idSet = new Set(existing.map(c => c.id));
    let cursor = Date.now();
    const ids = [];
    for (let i = 0; i < count; i++) {
      while (idSet.has(cursor)) cursor++;
      idSet.add(cursor);
      ids.push(cursor);
      cursor++;
    }
    return ids;
  }

  if (DOM.btnTrayScatter) {
    DOM.btnTrayScatter.addEventListener('click', async () => {
      if (trayShelfIds.length === 0) return;
      const shelves = (await Promise.all(trayShelfIds.map(id => getShelf(id)))).filter(Boolean);
      if (shelves.length === 0) return;

      const flatEntries = [];
      shelves.forEach(shelf => {
        const items = Array.isArray(shelf.items) ? shelf.items : [];
        items.forEach(item => {
          flatEntries.push({ shelf, item });
        });
      });

      if (flatEntries.length > 0) {
        const ids = await allocateUniqueIds(flatEntries.length);
        const newCards = flatEntries.map(({ shelf, item }, idx) => ({
          id: ids[idx],
          content: item.content,
          memo: prependTitleToMemo(shelf.title, item.memo || ''),
          tags: Array.isArray(item.tags) ? [...item.tags] : [],
          lastupdated: ids[idx]
        }));
        await bulkSaveCards(newCards);
      }

      await Promise.all(shelves.map(s => deleteShelf(s.id)));
      trayShelfIds = [];

      await renderList();
      if (onShelfCountChanged) await onShelfCountChanged();
      if (onTimelineUpdated) await onTimelineUpdated();
      if (onCloseWings) onCloseWings();
      alert(`バラバラにしてタイムラインへ戻しました (${flatEntries.length}枚)。`);
    });
  }

  if (DOM.btnTrayBlock) {
    DOM.btnTrayBlock.addEventListener('click', async () => {
      if (trayShelfIds.length === 0) return;
      const shelves = (await Promise.all(trayShelfIds.map(id => getShelf(id)))).filter(Boolean);
      if (shelves.length === 0) return;

      const validShelves = shelves.filter(s => Array.isArray(s.items) && s.items.length > 0);
      if (validShelves.length > 0) {
        const ids = await allocateUniqueIds(validShelves.length);
        const blockCards = validShelves.map((shelf, idx) => ({
          id: ids[idx],
          content: shelf.items.map(i => i.content).join('\n\n'),
          memo: prependTitleToMemo(shelf.title, shelf.memo || ''),
          tags: Array.isArray(shelf.tags) ? [...shelf.tags] : [],
          lastupdated: ids[idx]
        }));
        await bulkSaveCards(blockCards);
      }

      await Promise.all(shelves.map(s => deleteShelf(s.id)));
      trayShelfIds = [];

      await renderList();
      if (onShelfCountChanged) await onShelfCountChanged();
      if (onTimelineUpdated) await onTimelineUpdated();
      if (onCloseWings) onCloseWings();
      alert(`まとめてタイムラインへ戻しました (${validShelves.length}枚)。`);
    });
  }

  // --- 全体バックアップ ---
  async function buildFullBackupPayload() {
    const [cards, shelves] = await Promise.all([loadAllCards(), loadAllShelves()]);
    return {
      app: 'saikiyo2',
      version: 2,
      exportedAt: Date.now(),
      cards,
      shelves
    };
  }

  if (DOM.btnExportShare) {
    DOM.btnExportShare.addEventListener('click', async () => {
      const payload = await buildFullBackupPayload();
      const jsonStr = JSON.stringify(payload, null, 2);
      const fileName = buildFullBackupFileName();
      await shareOrDownload(
        jsonStr,
        fileName,
        'さいきよ2 全体バックアップ',
        `カード ${payload.cards.length}枚 ／ 書庫 ${payload.shelves.length}`
      );
    });
  }

  if (DOM.btnExportFile) {
    DOM.btnExportFile.addEventListener('click', async () => {
      const payload = await buildFullBackupPayload();
      const jsonStr = JSON.stringify(payload, null, 2);
      downloadTextFile(jsonStr, buildFullBackupFileName());
    });
  }

  updateFullBackupFilenameHint();

  return {
    async open() {
      exitReadingRoom();
      updateFullBackupFilenameHint();
      await renderList();
    },
    exitReadingRoom,
    renderList
  };
}
