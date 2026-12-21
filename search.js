/** さいきよ2 - ギアチェンジ式検索モジュール（検索 → 推敲 → 解除 / 表示中・すべて範囲切替 / AND・OR複合検索） */

import { formatDateWithWeekday } from './ui.js';

export function initSearchModule({ getVisibleCardIds, onSearchStateChanged, onClearInputs }) {
  let mode = 'idle'; // 'idle' | 'searching' | 'suiko'
  let scope = 'filtered'; // 'filtered'（表示中） | 'all'（すべて）
  const suikoVisibleIds = new Set();
  let debounceTimer = null;

  const DOM = {
    inputContent: document.getElementById('input-content'),
    inputTags: document.getElementById('input-tags'),
    btnSearch: document.getElementById('btn-search'),
    banner: document.getElementById('search-mode-banner'),
    bannerText: document.getElementById('search-banner-text'),
    btnBannerScope: document.getElementById('btn-search-banner-scope'),
    btnBannerFix: document.getElementById('btn-search-banner-fix'),
    btnBannerReset: document.getElementById('btn-search-banner-reset')
  };

  function normalizeQuery(str) {
    return (str || '')
      .replace(/[｜│❘]/g, '|')
      .replace(/\u3000/g, ' ')
      .toLowerCase();
  }

  function splitOrGroups(normalizedStr) {
    return normalizedStr
      .split('|')
      .map(group => group.trim().split(/\s+/).filter(Boolean))
      .filter(terms => terms.length > 0);
  }

  function updateUI(matchedCount = 0) {
    if (DOM.btnSearch) {
      DOM.btnSearch.classList.remove('is-searching', 'is-suiko');
      if (mode === 'idle') {
        DOM.btnSearch.setAttribute('aria-label', '検索');
      } else if (mode === 'searching') {
        DOM.btnSearch.setAttribute('aria-label', '固定');
        DOM.btnSearch.classList.add('is-searching');
      } else if (mode === 'suiko') {
        DOM.btnSearch.setAttribute('aria-label', '解除');
        DOM.btnSearch.classList.add('is-suiko');
      }
    }

    if (DOM.banner) {
      if (mode === 'idle') {
        DOM.banner.style.display = 'none';
      } else if (mode === 'searching') {
        DOM.banner.style.display = 'flex';
        if (DOM.bannerText) {
          DOM.bannerText.style.display = 'none';
          DOM.bannerText.textContent = '';
        }
        if (DOM.btnBannerScope) {
          DOM.btnBannerScope.style.display = 'inline-block';
          DOM.btnBannerScope.textContent = scope === 'all' ? '対象：すべて' : '対象：表示中';
          DOM.btnBannerScope.classList.toggle('is-all-scope', scope === 'all');
        }
        if (DOM.btnBannerFix) DOM.btnBannerFix.style.display = 'inline-block';
      } else if (mode === 'suiko') {
        DOM.banner.style.display = 'flex';
        if (DOM.bannerText) {
          DOM.bannerText.style.display = '';
          DOM.bannerText.textContent = '固定して新規に書き込み';
        }
        if (DOM.btnBannerScope) DOM.btnBannerScope.style.display = 'none';
        if (DOM.btnBannerFix) DOM.btnBannerFix.style.display = 'none';
      }
    }
  }

  function filterCards(cards) {
    if (mode === 'idle') return cards;

    if (mode === 'suiko') {
      return cards.filter(c => suikoVisibleIds.has(c.id));
    }

    const cGroups = splitOrGroups(normalizeQuery(DOM.inputContent.value));
    const tGroups = splitOrGroups(normalizeQuery(DOM.inputTags.value));

    if (cGroups.length === 0 && tGroups.length === 0) return cards;

    return cards.filter(card => {
      const content = (card.content || '').toLowerCase();
      const memo = (card.memo || '').toLowerCase();
      const dateStr = formatDateWithWeekday(card.id).toLowerCase();
      const tagsList = Array.isArray(card.tags) ? card.tags : [];
      const tagsJoined = tagsList.join(' ').toLowerCase();
      const tagsNoHash = tagsList.map(t => t.replace(/^#/, '')).join(' ').toLowerCase();

      const cMatch = cGroups.length === 0 || cGroups.some(andTerms =>
        andTerms.every(term =>
          content.includes(term) || memo.includes(term) || dateStr.includes(term)
        )
      );

      const tMatch = tGroups.length === 0 || tGroups.some(andTerms =>
        andTerms.every(term => {
          const bare = term.replace(/^#/, '');
          return tagsJoined.includes(term) || (bare && tagsNoHash.includes(bare));
        })
      );

      return cMatch && tMatch;
    });
  }

  function enterSearching() {
    mode = 'searching';
    scope = 'filtered';
    suikoVisibleIds.clear();
    onSearchStateChanged({ forceBottom: false, preserveScroll: false });
  }

  function enterSuiko() {
    const visibleIds = getVisibleCardIds();
    suikoVisibleIds.clear();
    visibleIds.forEach(id => suikoVisibleIds.add(id));
    mode = 'suiko';
    DOM.inputContent.value = '';
    DOM.inputTags.value = '';
    if (onClearInputs) onClearInputs();
    onSearchStateChanged({ forceBottom: false, preserveScroll: true });
  }

  function reset({ clearInputs = true, silent = false } = {}) {
    clearTimeout(debounceTimer);
    mode = 'idle';
    scope = 'filtered';
    suikoVisibleIds.clear();
    if (clearInputs) {
      DOM.inputContent.value = '';
      DOM.inputTags.value = '';
      if (onClearInputs) onClearInputs();
    }
    if (!silent) {
      onSearchStateChanged({ forceBottom: true, preserveScroll: false });
    } else {
      updateUI(0);
    }
  }

  function cycleMode() {
    if (mode === 'idle') {
      enterSearching();
    } else if (mode === 'searching') {
      enterSuiko();
    } else {
      reset({ clearInputs: true });
    }
  }

  function toggleScope() {
    if (mode !== 'searching') return;
    scope = scope === 'all' ? 'filtered' : 'all';
    onSearchStateChanged({ forceBottom: false, preserveScroll: false });
  }

  function handleCardCreated(newCardId) {
    if (mode === 'searching') {
      mode = 'idle';
      scope = 'filtered';
      suikoVisibleIds.clear();
      return 'exited_search';
    } else if (mode === 'suiko') {
      suikoVisibleIds.add(newCardId);
      return 'added_suiko';
    }
    return 'idle';
  }

  function handleDebouncedInput() {
    if (mode !== 'searching') return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onSearchStateChanged({ forceBottom: false, preserveScroll: false });
    }, 250);
  }

  if (DOM.btnSearch) DOM.btnSearch.addEventListener('click', cycleMode);
  if (DOM.inputContent) DOM.inputContent.addEventListener('input', handleDebouncedInput);
  if (DOM.inputTags) DOM.inputTags.addEventListener('input', handleDebouncedInput);

  if (DOM.btnBannerScope) {
    DOM.btnBannerScope.addEventListener('click', toggleScope);
  }
  if (DOM.btnBannerFix) {
    DOM.btnBannerFix.addEventListener('click', () => {
      if (mode === 'searching') enterSuiko();
    });
  }
  if (DOM.btnBannerReset) {
    DOM.btnBannerReset.addEventListener('click', () => {
      reset({ clearInputs: true });
    });
  }

  return {
    filterCards,
    updateUI,
    handleCardCreated,
    reset,
    isActive: () => mode !== 'idle',
    getMode: () => mode,
    getScope: () => scope
  };
}
