/** さいきよ2 - 内蔵 机モジュール（横書き固定・設定の書体/折り返し連動・右フリック仮の戻す箱・共通コピーモーダル連携） */

import { saveShelf } from './db.js';

export function initDeskModule({
  onSavedToShelf,
  onOpenCopyModal,
  onDeselectCards,
  onCloseDesk,
  getOneLine
} = {}) {
  let deckCards = [];      // 机に持ち込まれている全カード（並び順保持）
  let trayCardIds = [];    // 仮の戻す箱に入っているカードID（未確定のまま保持）
  let orderedCards = [];   // 仕上げ画面へ渡した確定リスト
  let finalResultText = '';
  let currentShelfId = null;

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
    speedY: 0,
    lastFrameTime: 0,
    rafId: null
  };

  const DOM = {
    panel: document.getElementById('panel-desk'),
    screenSort: document.getElementById('desk-screen-sort'),
    screenFinish: document.getElementById('desk-screen-finish'),
    sortArea: document.getElementById('desk-sort-area'),
    scrollbar: document.getElementById('desk-custom-scrollbar'),
    thumb: document.getElementById('desk-custom-thumb'),
    btnToFinish: document.getElementById('desk-btn-to-finish'),
    previewArea: document.getElementById('desk-preview-area'),
    inputTitle: document.getElementById('desk-shelf-title'),
    inputMemo: document.getElementById('desk-shelf-memo'),
    inputTags: document.getElementById('desk-shelf-tags'),
    btnBackSort: document.getElementById('desk-btn-back-sort'),
    btnCopy: document.getElementById('desk-btn-copy'),
    btnSaveShelf: document.getElementById('desk-btn-save-shelf'),
    tray: document.getElementById('desk-tray'),
    trayItems: document.getElementById('desk-tray-items'),
    btnTrayRemove: document.getElementById('btn-desk-tray-remove')
  };

  function isOneLineEnabled() {
    return Boolean(getOneLine && getOneLine());
  }

  function syncDisplayPrefs() {
    const oneLine = isOneLineEnabled();
    DOM.sortArea.querySelectorAll('.desk-tanzaku').forEach(el => {
      el.classList.toggle('is-oneline', oneLine);
    });
    requestAnimationFrame(updateCustomScrollbar);
  }

  function syncDeckOrderFromDOM() {
    const visibleCards = Array.from(DOM.sortArea.children)
      .filter(el => el.classList.contains('desk-tanzaku') && !el.classList.contains('dragging'))
      .map(el => el._cardData)
      .filter(Boolean);

    const cardMap = new Map(deckCards.map(c => [c.id, c]));
    const trayCards = trayCardIds.map(id => cardMap.get(id)).filter(Boolean);
    deckCards = [...visibleCards, ...trayCards];
  }

  function renderTray() {
    if (!DOM.tray || !DOM.trayItems) return;

    const isSortScreen = DOM.screenSort.classList.contains('active');
    const cardMap = new Map(deckCards.map(c => [c.id, c]));
    trayCardIds = trayCardIds.filter(id => cardMap.has(id));

    DOM.trayItems.innerHTML = '';

    if (!isSortScreen || trayCardIds.length === 0) {
      DOM.tray.classList.remove('open');
      DOM.tray.setAttribute('aria-hidden', 'true');
      return;
    }

    // 実行ボタン最下部固定・新しい項目を上方向へ積む
    [...trayCardIds].reverse().forEach(id => {
      const card = cardMap.get(id);
      if (!card) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'return-tray-item';
      const firstLine = (card.content || '').replace(/\s+/g, ' ').trim();
      btn.textContent = firstLine || '（空のカード）';
      btn.title = 'タップで並べ替え一覧へ戻す';
      btn.addEventListener('click', () => {
        syncDeckOrderFromDOM();
        trayCardIds = trayCardIds.filter(tid => tid !== id);
        renderSortArea();
      });
      DOM.trayItems.appendChild(btn);
    });

    DOM.tray.classList.add('open');
    DOM.tray.setAttribute('aria-hidden', 'false');
  }

  function showScreen(target) {
    DOM.screenSort.classList.toggle('active', target === 'sort');
    DOM.screenFinish.classList.toggle('active', target === 'finish');
    renderTray();
    if (target === 'sort') requestAnimationFrame(updateCustomScrollbar);
  }

  function updateListNumbers() {
    const items = Array.from(DOM.sortArea.querySelectorAll('.desk-tanzaku:not(.dragging)'));
    items.forEach((el, idx) => {
      const numEl = el.querySelector('.desk-item-num');
      if (numEl) numEl.textContent = String(idx + 1);
    });
  }

  function updateCustomScrollbar() {
    if (!DOM.scrollbar || !DOM.thumb || !DOM.panel.classList.contains('active') || !DOM.screenSort.classList.contains('active')) {
      if (DOM.scrollbar) DOM.scrollbar.style.display = 'none';
      return;
    }

    const sH = DOM.sortArea.scrollHeight;
    const cH = DOM.sortArea.clientHeight;
    if (sH <= cH) {
      DOM.scrollbar.style.display = 'none';
      return;
    }

    DOM.scrollbar.style.display = 'block';
    const thumbH = Math.max(24, (cH / sH) * cH);
    const ratio = Math.min(1, DOM.sortArea.scrollTop / (sH - cH));
    DOM.thumb.style.height = `${thumbH}px`;
    DOM.thumb.style.top = `${ratio * (cH - thumbH)}px`;
  }

  DOM.sortArea.addEventListener('scroll', () => requestAnimationFrame(updateCustomScrollbar));
  window.addEventListener('resize', () => requestAnimationFrame(updateCustomScrollbar));

  // --- 短冊の右フリック検出（カード内側から右フリックで仮の戻す箱へ投入） ---
  function attachRightFlickToTanzaku(tanzaku, cardId) {
    let tracking = false;
    let startX = 0;
    let startY = 0;
    let pointerId = null;

    tanzaku.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('.desk-drag-handle')) return;
      if (drag.isDragging) return;
      tracking = true;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
    });

    tanzaku.addEventListener('pointermove', (e) => {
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

    const finishFlick = (e) => {
      if (!tracking || e.pointerId !== pointerId) return;
      tracking = false;
      pointerId = null;
      if (drag.isDragging) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (dx >= 56 && dx > Math.abs(dy) * 1.35 && !trayCardIds.includes(cardId)) {
        syncDeckOrderFromDOM();
        trayCardIds.push(cardId);
        if (navigator.vibrate) navigator.vibrate(20);
        renderSortArea();
      }
    };

    tanzaku.addEventListener('pointerup', finishFlick);
    tanzaku.addEventListener('pointercancel', () => {
      tracking = false;
      pointerId = null;
    });
  }

  // --- D&D（250ms長押し・抜け殻・時間ベース穏やかエッジスクロール） ---
  function handlePointerDown(e, tanzaku) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    drag.item = tanzaku;
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.isDragging = false;
    drag.timer = setTimeout(() => startDrag(e), 250);

    document.addEventListener('pointermove', checkThreshold, { passive: true });
    document.addEventListener('pointerup', cancelPreDrag);
    document.addEventListener('pointercancel', cancelPreDrag);
  }

  function checkThreshold(e) {
    if (!drag.item || drag.isDragging) return;
    if (Math.abs(e.clientX - drag.startX) > 10 || Math.abs(e.clientY - drag.startY) > 10) {
      cancelPreDrag();
    }
  }

  function cancelPreDrag() {
    clearTimeout(drag.timer);
    drag.timer = null;
    drag.item = null;
    document.removeEventListener('pointermove', checkThreshold);
    document.removeEventListener('pointerup', cancelPreDrag);
    document.removeEventListener('pointercancel', cancelPreDrag);
  }

  function startDrag(e) {
    if (!drag.item) return;
    drag.isDragging = true;
    document.removeEventListener('pointermove', checkThreshold);
    document.removeEventListener('pointerup', cancelPreDrag);
    document.removeEventListener('pointercancel', cancelPreDrag);

    const rect = drag.item.getBoundingClientRect();
    drag.origLeft = rect.left;
    drag.offsetY = e.clientY - rect.top;
    drag.lastY = e.clientY;

    drag.placeholder = document.createElement('div');
    drag.placeholder.className = 'desk-placeholder';
    drag.placeholder.style.height = `${rect.height}px`;
    DOM.sortArea.insertBefore(drag.placeholder, drag.item);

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

    const checkX = drag.origLeft + drag.item.offsetWidth / 2;
    const checkY = drag.lastY;

    const elements = document.elementsFromPoint(checkX, checkY);
    const target = elements.find(
      el => el.classList && el.classList.contains('desk-tanzaku') && el.parentNode === DOM.sortArea
    );

    if (target && target !== drag.placeholder && target !== drag.item) {
      const targetRect = target.getBoundingClientRect();
      if (checkY < targetRect.top + targetRect.height / 2) {
        DOM.sortArea.insertBefore(drag.placeholder, target);
      } else {
        DOM.sortArea.insertBefore(drag.placeholder, target.nextSibling);
      }
    }
  }

  function stepAutoScroll(now) {
    if (!drag.isDragging || drag.speedY === 0) {
      drag.rafId = null;
      drag.lastFrameTime = 0;
      return;
    }
    if (!drag.lastFrameTime) drag.lastFrameTime = now;
    const dt = Math.min(0.05, (now - drag.lastFrameTime) / 1000);
    drag.lastFrameTime = now;

    DOM.sortArea.scrollTop += drag.speedY * dt;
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

    const areaRect = DOM.sortArea.getBoundingClientRect();
    const dragRect = drag.item.getBoundingClientRect();
    const threshold = 70;
    const minSpeed = 70;
    const maxSpeed = 300;

    drag.speedY = 0;

    if (dragRect.top < areaRect.top + threshold) {
      const over = Math.max(0, (areaRect.top + threshold) - dragRect.top);
      const ratio = Math.min(1, over / threshold);
      drag.speedY = -(minSpeed + (maxSpeed - minSpeed) * ratio * ratio);
    } else if (dragRect.bottom > areaRect.bottom - threshold) {
      const over = Math.max(0, dragRect.bottom - (areaRect.bottom - threshold));
      const ratio = Math.min(1, over / threshold);
      drag.speedY = minSpeed + (maxSpeed - minSpeed) * ratio * ratio;
    }

    if (drag.speedY !== 0 && !drag.rafId) {
      drag.lastFrameTime = 0;
      drag.rafId = requestAnimationFrame(stepAutoScroll);
    }

    checkIntersection();
  }

  function handlePointerUp() {
    if (!drag.isDragging || !drag.item) return;

    drag.speedY = 0;
    if (drag.rafId) {
      cancelAnimationFrame(drag.rafId);
      drag.rafId = null;
    }
    drag.lastFrameTime = 0;

    DOM.sortArea.insertBefore(drag.item, drag.placeholder);
    drag.placeholder.remove();
    drag.placeholder = null;

    drag.item.classList.remove('dragging');
    drag.item.style.cssText = '';

    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerup', handlePointerUp);
    document.removeEventListener('pointercancel', handlePointerUp);

    drag.item = null;
    drag.isDragging = false;

    updateListNumbers();
    syncDeckOrderFromDOM();
    updateCustomScrollbar();
  }

  function renderSortArea() {
    const traySet = new Set(trayCardIds);
    const visibleCards = deckCards.filter(c => !traySet.has(c.id));
    const oneLine = isOneLineEnabled();

    DOM.sortArea.innerHTML = '';

    visibleCards.forEach((card, index) => {
      const tanzaku = document.createElement('div');
      tanzaku.className = 'desk-tanzaku' + (oneLine ? ' is-oneline' : '');
      tanzaku._cardData = card;

      const numDiv = document.createElement('div');
      numDiv.className = 'desk-item-num';
      numDiv.textContent = String(index + 1);

      const textDiv = document.createElement('div');
      textDiv.className = 'desk-tanzaku-text';
      textDiv.textContent = card.content;

      const handle = document.createElement('div');
      handle.className = 'desk-drag-handle';
      handle.innerHTML = '&#9776;';
      handle.addEventListener('pointerdown', (e) => handlePointerDown(e, tanzaku));

      tanzaku.appendChild(numDiv);
      tanzaku.appendChild(textDiv);
      tanzaku.appendChild(handle);
      attachRightFlickToTanzaku(tanzaku, card.id);
      DOM.sortArea.appendChild(tanzaku);
    });

    if (DOM.btnToFinish) {
      DOM.btnToFinish.disabled = visibleCards.length === 0;
    }

    renderTray();
    requestAnimationFrame(updateCustomScrollbar);
  }

  // --- 仮の戻す箱：「選択からはずす」実行 ---
  if (DOM.btnTrayRemove) {
    DOM.btnTrayRemove.addEventListener('click', () => {
      if (trayCardIds.length === 0) return;
      syncDeckOrderFromDOM();

      const removedIds = [...trayCardIds];
      const removedSet = new Set(removedIds);
      deckCards = deckCards.filter(c => !removedSet.has(c.id));
      trayCardIds = [];

      if (onDeselectCards) onDeselectCards(removedIds);

      if (deckCards.length === 0) {
        renderTray();
        DOM.panel.classList.remove('active');
        if (onCloseDesk) onCloseDesk();
        return;
      }

      renderSortArea();
    });
  }

  // --- ボタンイベント ---
  DOM.btnToFinish.addEventListener('click', () => {
    const els = Array.from(DOM.sortArea.children).filter(
      el => el.classList.contains('desk-tanzaku') && !el.classList.contains('dragging')
    );
    if (els.length === 0) return;

    orderedCards = els.map(el => el._cardData);
    finalResultText = orderedCards.map(c => c.content).join('\n\n');
    DOM.previewArea.textContent = finalResultText;
    showScreen('finish');
  });

  DOM.btnBackSort.addEventListener('click', () => showScreen('sort'));

  DOM.btnCopy.addEventListener('click', async () => {
    if (orderedCards.length === 0) return;
    if (onOpenCopyModal) {
      onOpenCopyModal(orderedCards);
      return;
    }
    if (!finalResultText) return;
    try {
      await navigator.clipboard.writeText(finalResultText);
      alert('コピーしました。');
    } catch (_) {
      alert('コピーに失敗しました。');
    }
  });

  DOM.btnSaveShelf.addEventListener('click', async () => {
    if (orderedCards.length === 0) return;

    const now = Date.now();
    if (!currentShelfId) currentShelfId = now;

    const firstClean = orderedCards[0].content.replace(/\s+/g, '');
    const title = DOM.inputTitle.value.trim() || firstClean.slice(0, 5) || '無題';
    const memo = DOM.inputMemo.value;
    const tags = DOM.inputTags.value
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(t => (t.startsWith('#') ? t : '#' + t));

    const items = orderedCards.map(c => ({
      id: c.id,
      content: c.content,
      memo: c.memo || '',
      tags: Array.isArray(c.tags) ? [...c.tags] : [],
      lastupdated: c.lastupdated || c.id
    }));

    const shelf = {
      id: currentShelfId,
      title,
      memo,
      tags,
      items,
      order: currentShelfId,
      lastupdated: now
    };

    try {
      await saveShelf(shelf);
      trayCardIds = [];
      deckCards = [];
      renderTray();
      if (onSavedToShelf) await onSavedToShelf();
      alert('書庫へ保管しました。');
      DOM.panel.classList.remove('active');
      if (onCloseDesk) onCloseDesk();
    } catch (err) {
      console.error(err);
      alert('書庫への保管に失敗しました。');
    }
  });

  return {
    open(cards) {
      if (!Array.isArray(cards) || cards.length === 0) return;
      currentShelfId = null;

      // 既存の並び順と未確定トレイ状態を、渡された選択カードと突き合わせて保持
      const incomingMap = new Map(cards.map(c => [c.id, c]));
      const preserved = deckCards
        .filter(c => incomingMap.has(c.id))
        .map(c => incomingMap.get(c.id));
      const preservedIds = new Set(preserved.map(c => c.id));
      const added = cards.filter(c => !preservedIds.has(c.id));

      deckCards = [...preserved, ...added];
      trayCardIds = trayCardIds.filter(id => incomingMap.has(id));
      orderedCards = [];
      finalResultText = '';

      DOM.inputTitle.value = '';
      DOM.inputMemo.value = '';
      DOM.inputTags.value = '';
      renderSortArea();
      showScreen('sort');
      DOM.panel.classList.add('active');
    },
    syncDisplayPrefs
  };
}
