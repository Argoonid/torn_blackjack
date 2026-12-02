// ==UserScript==
// @name         Torn BJ Suite v1.7 (Modular Neon UI + Interactive Dealer + Button Advisor + 39 SFX)
// @namespace    torn.bj.suite
// @version      1.7.1
// @description  Modular Torn Blackjack suite: animated dealer mascot, button-glow advisor, live balance auto-base, neon felt, wheel & 39 SFX
// @updateURL    https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/torn-bj-suite.user.js
// @downloadURL  https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/torn-bj-suite.user.js
// @require      https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/src/strategy.js?v=1.6.2
// @require      https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/src/wheel.js?v=1.6.4
// @require      https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/src/audio.js?v=1.6.3
// @require      https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/src/ui.js?v=1.6.2
// @require      https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/src/dealer.js?v=1.7.1
// @match        https://www.torn.com/page.php?sid=blackjack*
// @match        https://www.torn.com/loader.php?sid=blackjack*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      *
// ==/UserScript==

(function () {
  'use strict';

  const BJ = window.__BJ_SUITE__ || {};
  const CFG = {
    API_BASE: 'https://torn-bj-api.argentumintime.workers.dev',
    API_KEY: GM_getValue('bj_api_key', ''),
    THEME_CSS_URL: 'https://argoonid.github.io/torn_blackjack/dist/theme.css',
    CATALOG_URL: 'https://argoonid.github.io/torn_blackjack/dist/catalog.json',
    SFX_CONFIG_URL: 'https://argoonid.github.io/torn_blackjack/dist/sfx-events.json',
    DEALER_SPRITE_URL: 'https://argoonid.github.io/torn_blackjack/dist/dealer/dealer_sprites.webp',
    MAX_TABLE_CAP: 100_000_000,
    TARGET_STEPS: 9,
    HIGH_STEP_THRESHOLD: 4,
    MAX_SIMULTANEOUS_VOICES: 6,
  };

  let currentTag = GM_getValue('bj_active_tag', 'acc_1');
  const getAccVal = (field, def) => GM_getValue(`bj:${currentTag}:${field}`, def);
  const setAccVal = (field, val) => GM_setValue(`bj:${currentTag}:${field}`, val);

  function quickHash(str) {
    let h = 2166136261;
    const s = String(str) + ':torn_bj_local_salt';
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }

  const state = {
    accountTag: currentTag, accountMismatch: false,
    deficit: 0, baseBet: 10_000, autoBase: true, targetSteps: CFG.TARGET_STEPS,
    betCap: CFG.MAX_TABLE_CAP, balance: null, tokens: null,
    sessionTokensSpent: 0, sessionRefills: 0, streak: 0,
    lastWasPlayerBj: false, lastWasDealerBj: false,
    activeDeck: 'default', allowOverlap: false, sfxMuted: false,
    graphiteTheme: true, focusOnPanelOpen: true, manualFocus: false,
    hudCollapsed: false, hudHidden: false, hudPos: null,
    catalog: { decks: { default: { name: 'Стандартная Torn', enabled: false } } },
    sfxConfig: { maxDurationMs: 7000, baseUrl: '', events: {} },
    round: null, lastProcessedGameId: null,
    adviceText: 'Жду раздачу...', adviceType: 'neutral', lastEventLabel: '—',
  };

  function loadLocalAccountState(tag) {
    currentTag = tag;
    state.accountTag = tag;
    state.accountMismatch = false;
    state.deficit = Number(getAccVal('deficit', 0)) || 0;
    state.baseBet = Number(getAccVal('base_bet', 10_000)) || 10_000;
    state.autoBase = Boolean(getAccVal('auto_base', true));
    state.targetSteps = Number(getAccVal('target_steps', CFG.TARGET_STEPS)) || CFG.TARGET_STEPS;
    state.streak = Number(getAccVal('streak', 0)) || 0;
    const tok = getAccVal('last_tokens', null);
    state.tokens = tok === null ? null : Number(tok);
    state.lastWasPlayerBj = Boolean(getAccVal('b2b_player_bj', false));
    state.lastWasDealerBj = Boolean(getAccVal('b2b_dealer_bj', false));
    state.activeDeck = getAccVal('deck', 'default');
    state.allowOverlap = Boolean(getAccVal('allow_overlap', false));
    state.sfxMuted = Boolean(getAccVal('sfx_muted', false));
    state.graphiteTheme = Boolean(getAccVal('graphite_theme', true));
    state.focusOnPanelOpen = Boolean(getAccVal('focus_on_panel', true));
    state.manualFocus = false;
    state.hudCollapsed = Boolean(getAccVal('hud_collapsed', false));
    state.hudHidden = Boolean(getAccVal('hud_hidden', false));
    state.hudPos = getAccVal('hud_pos', null);
    state.sessionTokensSpent = 0; state.sessionRefills = 0;
    state.round = null; state.lastProcessedGameId = null;
  }
  loadLocalAccountState(currentTag);

  function readDomBalance() {
    const side = document.querySelector('#user-money');
    if (side) {
      const dm = side.getAttribute('data-money');
      const v = dm !== null ? Number(dm) : Number((side.textContent || '').replace(/[^\d]/g, ''));
      if (!Number.isNaN(v) && v >= 0) return v;
    }
    const inp = document.querySelector('.blackjack-wrap input.bet[data-money]');
    if (inp) {
      const v = Number(inp.getAttribute('data-money'));
      if (!Number.isNaN(v) && v >= 0) return v;
    }
    return null;
  }

  function recalcBaseIfAuto(force = false) {
    if (state.balance === null) return;
    if (!force && (!state.autoBase || state.deficit > 0)) return;
    const nextBase = BJ.strategy.computeSafeBaseFromBalance(state, CFG);
    if (nextBase !== state.baseBet) {
      state.baseBet = nextBase;
      setAccVal('base_bet', state.baseBet);
    }
  }

  function syncBalanceFromDom() {
    const bal = readDomBalance();
    if (bal === null) return;
    const changed = state.balance !== bal;
    state.balance = bal;
    recalcBaseIfAuto(false);
    if (changed) BJ.ui?.render();
  }

  function verifyAccountBinding(rawUserId) {
    if (!rawUserId) return true;
    const h = quickHash(rawUserId);
    const saved = getAccVal('uid_hash', null);
    if (!saved) { setAccVal('uid_hash', h); state.accountMismatch = false; return true; }
    state.accountMismatch = saved !== h;
    return !state.accountMismatch;
  }

  function apiReq(method, path, body = null) {
    return new Promise((resolve) => {
      if ((state.accountMismatch && method === 'POST') || !CFG.API_KEY) return resolve(null);
      GM_xmlhttpRequest({
        method, url: `${CFG.API_BASE}${path}`,
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': CFG.API_KEY },
        data: body ? JSON.stringify(body) : undefined,
        onload: (r) => { try { resolve(r.status >= 200 && r.status < 300 ? JSON.parse(r.responseText) : null); } catch { resolve(null); } },
        onerror: () => resolve(null),
      });
    });
  }

  function fetchText(url) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'GET', url: `${url}?t=${Date.now()}`,
        onload: (r) => resolve(r.status >= 200 && r.status < 300 ? r.responseText : null),
        onerror: () => resolve(null),
      });
    });
  }

  async function fetchJson(url) {
    const txt = await fetchText(url);
    try { return txt ? JSON.parse(txt) : null; } catch { return null; }
  }

  function handleTokensUpdate(newTokens, isNewRoundStart) {
    if (typeof newTokens !== 'number' || Number.isNaN(newTokens)) return;
    const prev = state.tokens;
    if (prev !== null) {
      const expected = isNewRoundStart ? prev - 1 : prev;
      if (newTokens > expected) {
        const added = newTokens - expected;
        state.sessionRefills += 1;
        BJ.audio.fireEvent('refill_detected', `+${added} токенов`);
        apiReq('POST', '/token-event', { account_tag: state.accountTag, event_type: 'refill_or_reset', tokens_before: prev, tokens_after: newTokens, tokens_added: added });
      }
      if (isNewRoundStart) state.sessionTokensSpent += 1;
    }
    state.tokens = newTokens;
    setAccVal('last_tokens', newTokens);
  }

  function handleOutgoingAction(rawBody) {
    if (!state.round || !rawBody) return;
    const body = String(rawBody).toLowerCase(), r = state.round;
    if (body.includes('double')) {
      r.doubled = true;
      if (!r.lastSoft && r.lastScore === 11) { r.doubledOn11 = true; BJ.audio.fireEvent('act_double_11'); }
      else if (!r.lastSoft && r.lastScore === 10) BJ.audio.fireEvent('act_double_10');
    } else if (body.includes('split')) {
      r.splited = 1;
      if (r.isPairAces) BJ.audio.fireEvent('act_split_aces');
    } else if (body.includes('hit') && !r.lastSoft && r.lastScore >= 15 && r.lastScore <= 20) {
      BJ.audio.fireEvent('act_hit_suicide');
    }
  }

  function processBlackjackPayload(rawText) {
    try {
      const db = JSON.parse(rawText)?.DB;
      if (!db) return;

      const games = Array.isArray(db.currentGame) ? db.currentGame : [];
      const primary = games[0] || {};
      if (primary.userID) verifyAccountBinding(primary.userID);
      if (typeof db.user?.money === 'number') state.balance = db.user.money;

      const gameId = primary.ID || null;
      const sumBet = games.reduce((a, g) => a + (Number(g.betAmount) || 0), 0);
      const sumBasic = games.reduce((a, g) => a + (Number(g.basicBet ?? g.betAmount) || 0), 0);
      const sumPot = games.reduce((a, g) => a + (Number(g.currentPot) || 0), 0);
      const isSplited = games.length > 1 || Number(primary.splited) > 0 ? 1 : 0;
      const pHand = db.player?.hand || [], dHand = db.dealer?.hand || [];
      const pScore = db.player?.score || 0, dScore = db.dealer?.score || 0;
      const isSoft = pScore !== (db.player?.lowestScore ?? pScore);

      if (db.result === 'gameStarted' && gameId && state.round?.id !== gameId) {
        BJ.wheel.hide();
        handleTokensUpdate(db.user?.tokens, true);
        const r0 = BJ.strategy.parseCardRank(pHand[0]), r1 = BJ.strategy.parseCardRank(pHand[1]);
        const isPairAces = pHand.length === 2 && r0 === 11 && r1 === 11;
        const isPair8 = pHand.length === 2 && r0 === 8 && r1 === 8;

        state.round = {
          id: gameId, startBalance: (db.user?.money ?? 0) + sumBet, initialBet: sumBet,
          doubled: false, doubledOn11: false, splited: isSplited, isPairAces,
          deckShuffled: Boolean(db.deckShuffled), lastScore: pScore, lastSoft: isSoft, lastHandLen: pHand.length,
        };

        const dealEvs = [];
        if (isPairAces) dealEvs.push({ tag: 'deal_pair_aces' });
        else if (isPair8) dealEvs.push({ tag: 'deal_pair_8' });
        else if (!isSoft && pScore === 11) dealEvs.push({ tag: 'deal_11' });
        else if (pScore === 20) dealEvs.push({ tag: 'deal_20' });
        else if (!isSoft && (pScore === 15 || pScore === 16) && dScore >= 10) dealEvs.push({ tag: 'deal_doom' });
        if (BJ.strategy.getProgressionStep(state) >= 5) dealEvs.push({ tag: 'high_stakes_start' });
        if (db.deckShuffled) dealEvs.push({ tag: 'deck_shuffled' });
        if (dealEvs.length && db.roundNotEnded) BJ.audio.fireBest(dealEvs);
      } else {
        handleTokensUpdate(db.user?.tokens, false);
        if (state.round) {
          const r = state.round;
          if (sumBet > r.initialBet && !isSplited) r.doubled = true;
          if (isSplited) r.splited = 1;
          if (db.roundNotEnded && pHand.length > r.lastHandLen) {
            if (pHand.length === 5 && pScore <= 21) BJ.audio.fireEvent('charlie_5_tension');
            else if (pHand.length >= 3 && pScore === 21) BJ.audio.fireEvent('hit_perfect_21');
          }
          r.lastScore = pScore; r.lastSoft = isSoft; r.lastHandLen = pHand.length;
        }
      }

      if (db.roundNotEnded) {
        const adv = BJ.strategy.computeOptimalMove(db, state, CFG);
        state.adviceText = adv.text; state.adviceType = adv.type;
        BJ.strategy.highlightButton(adv.step);
        setTimeout(() => BJ.strategy.highlightButton(adv.step), 90);
        BJ.dealer?.onRound({ pScore, pHandLen: pHand.length, doubled: Boolean(state.round?.doubled) });
      }

      if (db.roundNotEnded === false && gameId && gameId !== state.lastProcessedGameId) {
        state.lastProcessedGameId = gameId;
        BJ.strategy.highlightButton(null);

        const r = state.round?.id === gameId ? state.round : {};
        const startBal = r.startBalance ?? ((db.user?.money ?? 0) + sumBet - sumPot);
        const endBal = db.user?.money ?? startBal;
        let delta = endBal - startBal;
        const resLow = String(db.result || '').toLowerCase();
        if (Math.abs(delta) > Math.max(sumBet, sumPot, 1) * 5) {
          delta = resLow.includes('won') ? sumPot - sumBet : (resLow.includes('draw') || resLow.includes('push')) ? 0 : resLow.includes('surrender') ? -Math.round(sumBet / 2) : -sumBet;
        }

        const prevDeficit = state.deficit, prevStreak = state.streak;
        if (delta > 0) { state.deficit = Math.max(0, state.deficit - delta); state.streak = state.streak >= 0 ? state.streak + 1 : 1; }
        else if (delta < 0) { state.deficit += Math.abs(delta); state.streak = state.streak <= 0 ? state.streak - 1 : -1; }
        setAccVal('deficit', state.deficit); setAccVal('streak', state.streak);
        recalcBaseIfAuto(false);

        const isPlayerBj = !isSplited && pHand.length === 2 && pScore === 21 && delta > 0;
        const isDealerBj = dHand.length === 2 && dScore === 21 && delta < 0;
        const isCharlie = pHand.length >= 6 && pScore <= 21 && delta > 0;
        const isSurrender = resLow.includes('surrender');

        BJ.dealer?.onOutcome({ delta, isPlayerBj, isDealerBj, isCharlie, isSurrender, doubled: Boolean(r.doubled), pScore, dScore, prevStreak, prevDeficit });

        const evs = [];
        if (isSurrender) evs.push({ tag: 'tactical_surr', sub: `-$${Math.abs(delta).toLocaleString()}` });
        else {
          if (isPlayerBj && state.lastWasPlayerBj) evs.push({ tag: 'player_bj_b2b', sub: 'BACK-TO-BACK BJ!' });
          if (isDealerBj && state.lastWasDealerBj) evs.push({ tag: 'dealer_bj_b2b', sub: '2x ДИЛЕР BJ ПОДРЯД' });
          if (r.doubledOn11 && pHand.length === 3) {
            if (pScore === 21) evs.push({ tag: 'double_11_god', sub: '11 → 21!' });
            else if (pScore <= 15) evs.push({ tag: 'double_11_brick', sub: `11 → ${pScore}` });
          }
          if (delta > 0) {
            if (isCharlie) evs.push({ tag: 'charlie_6', sub: '6-Card Charlie!' });
            if (isPlayerBj) evs.push({ tag: 'player_bj', sub: 'Natural 21' });
            if (prevStreak <= -5 && state.deficit === 0) evs.push({ tag: 'epic_comeback', sub: `Снял ${Math.abs(prevStreak)}L!` });
            else if ((prevDeficit >= 1_000_000 && state.deficit === 0) || delta >= 5_000_000) evs.push({ tag: 'big_save', sub: `+$${delta.toLocaleString()}` });
            if (isSplited && delta >= sumBasic * 1.5) evs.push({ tag: 'split_sweep', sub: 'Обе руки в плюс' });
            if (pScore <= 16 && dScore > 21) evs.push({ tag: 'win_trash_hand', sub: `Победа с ${pScore}` });
            if (dScore <= 21 && pScore === dScore + 1) evs.push({ tag: 'win_1_point', sub: `${pScore} vs ${dScore}` });
            if (state.streak >= 5) evs.push({ tag: 'streak_win_5', sub: `Винстрик x${state.streak}` });
            else if (state.streak === 3) evs.push({ tag: 'streak_win_3', sub: '3 победы подряд' });
          } else if (delta === 0) {
            if (isSplited) evs.push({ tag: 'split_push', sub: 'Сплит 1-1' });
            else if (r.doubled) evs.push({ tag: 'double_push_robbery', sub: `Дабл в пуш (${pScore})` });
            else if (pScore >= 20) evs.push({ tag: 'push_robbery', sub: `Пуш на ${pScore}` });
          } else {
            if (isDealerBj) evs.push({ tag: 'dealer_bj', sub: 'Дилер BJ' });
            if (dHand.length >= 4 && (dScore === 20 || dScore === 21)) evs.push({ tag: 'dealer_4card_miracle', sub: `${dScore} из ${dHand.length} карт` });
            if (isSplited && delta <= -sumBasic * 1.5) evs.push({ tag: 'split_funeral', sub: 'Обе руки слиты' });
            if (pScore === 22) evs.push({ tag: 'bust_22', sub: 'Перебор 22' });
            if (pScore === 20 && dScore === 21) evs.push({ tag: 'lose_with_20', sub: '20 против 21' });
            if (r.doubled) evs.push({ tag: 'double_pain', sub: `Дабл -$${Math.abs(delta).toLocaleString()}` });
            if (state.streak <= -7) evs.push({ tag: 'streak_lose_7', sub: `Лузстрик x${Math.abs(state.streak)}` });
            else if (state.streak <= -4) evs.push({ tag: 'streak_lose_4', sub: `Лузстрик x${Math.abs(state.streak)}` });
          }
        }

        state.lastWasPlayerBj = isPlayerBj; state.lastWasDealerBj = isDealerBj;
        setAccVal('b2b_player_bj', isPlayerBj); setAccVal('b2b_dealer_bj', isDealerBj);

        const chosenTag = evs.length ? BJ.audio.fireBest(evs) : (delta > 0 ? 'win_plain' : delta < 0 ? 'loss_plain' : 'push_plain');
        state.adviceText = delta > 0 ? `Итог: +$${delta.toLocaleString()}` : delta < 0 ? `Итог: -$${Math.abs(delta).toLocaleString()}` : 'Итог: Push ($0)';
        state.adviceType = delta > 0 ? 'good' : delta < 0 ? 'warn' : 'neutral';

        apiReq('POST', '/hand', {
          account_tag: state.accountTag, torn_game_id: gameId, bet_amount: sumBet, basic_bet: sumBasic, current_pot: sumPot,
          balance_before: startBal, balance_after: endBal, delta, result_raw: String(db.result || 'unknown'), event_tag: chosenTag,
          player_hand: pHand, dealer_hand: dHand, player_score: pScore, dealer_score: dScore,
          splited: r.splited || isSplited, deck_shuffled: Boolean(r.deckShuffled || db.deckShuffled),
          tokens_after: state.tokens, new_deficit: state.deficit, base_bet: state.baseBet, bet_cap: CFG.MAX_TABLE_CAP,
          current_streak: state.streak, lose_streak_abs: state.streak < 0 ? Math.abs(state.streak) : 0,
        });
        state.round = null;
      }

      BJ.ui.render();
      BJ.ui.scheduleTableSync();
    } catch {}
  }

  async function syncFromNeon() {
    const remote = await apiReq('GET', `/state/${encodeURIComponent(state.accountTag)}`);
    if (!remote) return;
    state.deficit = Number(remote.current_deficit) || 0;
    if (!state.autoBase && remote.base_bet) state.baseBet = Number(remote.base_bet);
    state.streak = Number(remote.current_streak) || 0;
    if (remote.tokens_last != null) state.tokens = Number(remote.tokens_last);
    if (remote.active_deck) state.activeDeck = remote.active_deck;
    recalcBaseIfAuto(false);
    setAccVal('deficit', state.deficit); setAccVal('base_bet', state.baseBet);
    setAccVal('streak', state.streak); setAccVal('deck', state.activeDeck);
    BJ.ui.populateSelects(); BJ.ui.applyDeckSkin(state.activeDeck); BJ.ui.render();
    BJ.dealer?.syncFromState();
  }

  try {
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const origOpen = win.XMLHttpRequest.prototype.open, origSend = win.XMLHttpRequest.prototype.send;
    win.XMLHttpRequest.prototype.open = function (m, url) { try { this.__bjUrl = typeof url === 'string' ? url : ''; } catch {} return origOpen.apply(this, arguments); };
    win.XMLHttpRequest.prototype.send = function (body) {
      try {
        if (this.__bjUrl?.includes('sid=blackjackData')) {
          handleOutgoingAction(body);
          this.addEventListener('load', function () { if (this.status === 200 && this.responseText) processBlackjackPayload(this.responseText); });
        }
      } catch {}
      return origSend.apply(this, arguments);
    };
  } catch {}

  GM_registerMenuCommand('♠ Показать / Скрыть HUD', () => BJ.ui?.toggleHidden());
  GM_registerMenuCommand('🔑 Задать API Key (Neon)', async () => {
    const val = prompt('Введи API_KEY для синхронизации с Neon (пусто — выключить):', CFG.API_KEY);
    if (val === null) return;
    CFG.API_KEY = val.trim();
    GM_setValue('bj_api_key', CFG.API_KEY);
    await syncFromNeon();
  });

  let themeStyleEl = null;
  const cachedCss = GM_getValue('bj_theme_css_cache', '');
  if (cachedCss) themeStyleEl = GM_addStyle(cachedCss);

  window.addEventListener('DOMContentLoaded', async () => {
    try {
      const ctx = {
        state, CFG, setAccVal, apiReq, syncFromNeon, syncBalanceFromDom, recalcBaseIfAuto,
        addStyle: GM_addStyle, setClipboard: GM_setClipboard,
        switchAccount: (nextTag) => { GM_setValue('bj_active_tag', nextTag); loadLocalAccountState(nextTag); BJ.dealer?.syncFromState(); },
      };
      BJ.audio.init(ctx);
      BJ.ui.mount(ctx);
      BJ.dealer?.mount(ctx);

      syncBalanceFromDom();
      setTimeout(syncBalanceFromDom, 500);
      window.addEventListener('focus', syncBalanceFromDom);
      const moneyEl = document.querySelector('#user-money');
      if (moneyEl) new MutationObserver(syncBalanceFromDom).observe(moneyEl, { childList: true, characterData: true, subtree: true, attributes: true });

      const [freshCss, cat, sfx] = await Promise.all([fetchText(CFG.THEME_CSS_URL), fetchJson(CFG.CATALOG_URL), fetchJson(CFG.SFX_CONFIG_URL)]);
      if (freshCss && freshCss !== cachedCss) {
        themeStyleEl?.remove();
        themeStyleEl = GM_addStyle(freshCss);
        GM_setValue('bj_theme_css_cache', freshCss);
      }
      if (cat) state.catalog = cat;
      if (sfx) state.sfxConfig = sfx;
      BJ.ui.populateSelects(); BJ.ui.applyDeckSkin(state.activeDeck); BJ.ui.scheduleTableSync();
      await syncFromNeon();
    } catch {}
  });
})();