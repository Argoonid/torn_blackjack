// ==UserScript==
// @name         Torn BJ Suite v1.1 (Neon + Isolated Accs + 39 SFX Events + Wheel)
// @namespace    torn.bj.suite
// @version      1.1.0
// @updateURL    https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/torn-bj-suite.user.js
// @downloadURL  https://raw.githubusercontent.com/Argoonid/torn_blackjack/main/torn-bj-suite.user.js
// @match        https://www.torn.com/page.php?sid=blackjack*
// @match        https://www.torn.com/page.php?sid=blackjack*
// @match        https://www.torn.com/loader.php?sid=blackjack*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      *
// ==/UserScript==

(function () {
  'use strict';

  // ================= КОНФИГУРАЦИЯ =================
  const CFG = {
    API_BASE: '[https://YOUR-WORKER.workers.dev',
    API_KEY: GM_getValue('bj_api_key', ''),
    CATALOG_URL: 'https://argoonid.github.io/torn_blackjack/dist/catalog.json',
    SFX_CONFIG_URL: 'https://argoonid.github.io/torn_blackjack/dist/sfx-events.json',
    MAX_TABLE_CAP: 100_000_000,
    TARGET_STEPS: 12,
    HIGH_STEP_THRESHOLD: 4,
    MAX_SIMULTANEOUS_VOICES: 6,
  };

  // ================= ИЗОЛИРОВАННОЕ ХРАНИЛИЩЕ ПО АККАУНТУ =================
  let currentTag = GM_getValue('bj_active_tag', 'acc_1');
  const k = (field, tag = currentTag) => `bj:${tag}:${field}`;
  const getAccVal = (field, def) => GM_getValue(k(field), def);
  const setAccVal = (field, val) => GM_setValue(k(field), val);

  // Локальный необратимый хеш userID (никогда не покидает браузер)
  function quickHash(str) {
    let h = 2166136261;
    const s = String(str) + ':torn_bj_local_salt';
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  // ================= СОСТОЯНИЕ ТЕКУЩЕГО АККАУНТА =================
  const state = {
    accountTag: currentTag,
    accountMismatch: false, // Блокирует запись в Neon, если в браузере другой Torn userID
    deficit: 0,
    baseBet: 10_000,
    betCap: CFG.MAX_TABLE_CAP,
    balance: null,
    tokens: null,
    sessionTokensSpent: 0,
    sessionRefills: 0,
    streak: 0,
    lastWasPlayerBj: false,
    lastWasDealerBj: false,
    activeDeck: 'default',
    allowOverlap: false,
    sfxMuted: false,

    catalog: { decks: { default: { name: 'Стандартная Torn', enabled: false } } },
    sfxConfig: { maxDurationMs: 5000, baseUrl: '', events: {} },

    round: null,
    lastProcessedGameId: null,
    adviceText: 'Жду раздачу...',
    adviceType: 'neutral',
    lastEventLabel: '—',
  };

  function loadLocalAccountState(tag) {
    currentTag = tag;
    state.accountTag = tag;
    state.accountMismatch = false;
    state.deficit = Number(getAccVal('deficit', 0)) || 0;
    state.baseBet = Number(getAccVal('base_bet', 10_000)) || 10_000;
    state.streak = Number(getAccVal('streak', 0)) || 0;
    const tok = getAccVal('last_tokens', null);
    state.tokens = tok === null ? null : Number(tok);
    state.lastWasPlayerBj = Boolean(getAccVal('b2b_player_bj', false));
    state.lastWasDealerBj = Boolean(getAccVal('b2b_dealer_bj', false));
    state.activeDeck = getAccVal('deck', 'default');
    state.allowOverlap = Boolean(getAccVal('allow_overlap', false));
    state.sfxMuted = Boolean(getAccVal('sfx_muted', false));
    state.sessionTokensSpent = 0;
    state.sessionRefills = 0;
    state.round = null;
    state.lastProcessedGameId = null;
  }

  loadLocalAccountState(currentTag);

  function verifyAccountBinding(rawUserId) {
    if (!rawUserId) return true;
    const h = quickHash(rawUserId);
    const saved = getAccVal('uid_hash', null);
    if (!saved) {
      setAccVal('uid_hash', h);
      state.accountMismatch = false;
      return true;
    }
    if (saved !== h) {
      state.accountMismatch = true;
      return false;
    }
    state.accountMismatch = false;
    return true;
  }

  // ================= API КЛИЕНТ =================
  function apiReq(method, path, body = null) {
    return new Promise((resolve) => {
      try {
        if (state.accountMismatch && method === 'POST') return resolve(null);
        if (!CFG.API_BASE || CFG.API_BASE.includes('YOUR-WORKER')) return resolve(null);
        GM_xmlhttpRequest({
          method,
          url: `${CFG.API_BASE}${path}`,
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': CFG.API_KEY },
          data: body ? JSON.stringify(body) : undefined,
          onload: (res) => {
            try { resolve(res.status >= 200 && res.status < 300 ? JSON.parse(res.responseText) : null); }
            catch { resolve(null); }
          },
          onerror: () => resolve(null),
        });
      } catch { resolve(null); }
    });
  }

  function fetchJson(url) {
    return new Promise((resolve) => {
      try {
        if (!url || url.includes('ТВОЙ_ЛОГИН')) return resolve(null);
        GM_xmlhttpRequest({
          method: 'GET',
          url: `${url}?t=${Date.now()}`,
          onload: (r) => { try { resolve(JSON.parse(r.responseText)); } catch { resolve(null); } },
          onerror: () => resolve(null),
        });
      } catch { resolve(null); }
    });
  }

  // ================= АУДИО ДВИЖОК (Shuffle Bag + Ручное Наложение + Hard Cut 5с) =================
  const audioBags = {};
  const lastFiredAt = {};
  const activeVoices = []; // { audio, priority, stopTimer, fadeInterval }

  function stopVoice(v) {
    try {
      if (v.stopTimer) clearTimeout(v.stopTimer);
      if (v.fadeInterval) clearInterval(v.fadeInterval);
      v.audio.pause();
      v.audio.currentTime = 0;
    } catch {}
    const idx = activeVoices.indexOf(v);
    if (idx !== -1) activeVoices.splice(idx, 1);
  }

  function stopAllVoices() {
    while (activeVoices.length > 0) stopVoice(activeVoices[0]);
  }

  function pickSoundFile(eventTag, rawFiles) {
    const valid = (rawFiles || []).filter((f) => typeof f === 'string' && f.trim() && !f.startsWith('TODO_'));
    if (valid.length === 0) return null;

    if (!audioBags[eventTag] || audioBags[eventTag].length === 0) {
      const copy = [...valid];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      audioBags[eventTag] = copy;
    }
    const name = audioBags[eventTag].pop();
    if (/^https?:\/\//i.test(name)) return name;
    const base = String(state.sfxConfig.baseUrl || '').replace(/\/+$/, '');
    return `${base}/${name.replace(/^\/+/, '')}`;
  }

  function fireEvent(eventTag, subtitle = '') {
    try {
      const evCfg = state.sfxConfig.events?.[eventTag];
      if (!evCfg) return false;

      const now = Date.now();
      const cdMs = (Number(evCfg.cooldown) || 0) * 1000;
      if (cdMs > 0 && lastFiredAt[eventTag] && now - lastFiredAt[eventTag] < cdMs) return false;
      if (Math.random() > (evCfg.chance ?? 1.0)) return false;

      lastFiredAt[eventTag] = now;
      state.lastEventLabel = evCfg.label || eventTag;

      const playAudioNow = () => {
        if (state.sfxMuted) return;
        const url = pickSoundFile(eventTag, evCfg.files);
        if (!url) return;

        const prio = Number(evCfg.priority) || 10;

        if (!state.allowOverlap) {
          // Режим режиссёра: максимум один голос; перебиваем только если приоритет >= текущего
          if (activeVoices.length > 0) {
            const topPrio = Math.max(...activeVoices.map((v) => v.priority));
            if (prio < topPrio) return;
            stopAllVoices();
          }
        } else if (activeVoices.length >= CFG.MAX_SIMULTANEOUS_VOICES) {
          // Режим наложения: освобождаем самый старый слот, чтобы не хрипел микшер
          stopVoice(activeVoices[0]);
        }

        const audio = new Audio(url);
        audio.volume = 0.88;
        const maxMs = Math.min(5000, Number(state.sfxConfig.maxDurationMs) || 5000);
        const fadeMs = 240;

        const voice = { audio, priority: prio, stopTimer: null, fadeInterval: null };
        activeVoices.push(voice);

        audio.addEventListener('ended', () => stopVoice(voice), { once: true });
        audio.addEventListener('error', () => stopVoice(voice), { once: true });

        // Жёсткая обрезка на 5.0 секундах с плавным fade-out
        voice.stopTimer = setTimeout(() => {
          const steps = 6;
          const startVol = audio.volume;
          let step = 0;
          voice.fadeInterval = setInterval(() => {
            step++;
            audio.volume = Math.max(0, startVol * (1 - step / steps));
            if (step >= steps) stopVoice(voice);
          }, fadeMs / steps);
        }, Math.max(300, maxMs - fadeMs));

        audio.play().catch(() => stopVoice(voice));
      };

      if (evCfg.wheel) {
        triggerWheel(evCfg.wheelSector || 'УСАТЫЙ ПИДОРАС', subtitle || evCfg.label, playAudioNow);
      } else {
        playAudioNow();
      }
      return true;
    } catch { return false; }
  }

  function fireBestEvent(candidates) {
    // Из списка сработавших событий выбирает одно с наивысшим priority
    const ranked = candidates
      .filter(Boolean)
      .map((c) => ({ ...c, prio: state.sfxConfig.events?.[c.tag]?.priority ?? 0 }))
      .sort((a, b) => b.prio - a.prio);
    for (const c of ranked) {
      if (fireEvent(c.tag, c.sub)) return c.tag;
    }
    return ranked[0]?.tag || 'plain';
  }

  // ================= РЕЗИНОВЫЙ СКИН-ДВИЖОК КОЛОДЫ =================
  let deckStyleEl = null;

  function applyDeckSkin(deckId) {
    try {
      if (deckStyleEl) deckStyleEl.remove();
      const deck = state.catalog.decks?.[deckId];
      if (!deck || !deck.enabled) return;

      deckStyleEl = GM_addStyle(`
        .d [class*="card-spades-"]   { background-image: url("${deck.spades}") !important; background-size: 112px 1976px !important; }
        .d [class*="card-hearts-"]   { background-image: url("${deck.hearts}") !important; background-size: 112px 1976px !important; }
        .d [class*="card-diamonds-"] { background-image: url("${deck.diamonds}") !important; background-size: 112px 1976px !important; }
        .d [class*="card-clubs-"]    { background-image: url("${deck.clubs}") !important; background-size: 112px 1976px !important; }
        .d .card-back                { background-image: url("${deck.back}") !important; background-size: 90px 130px !important; }
        @media screen and (max-width: 386px) {
          .r [class*="card-spades-"]   { background-image: url("${deck.spades}") !important; background-size: 57px 1001px !important; }
          .r [class*="card-hearts-"]   { background-image: url("${deck.hearts}") !important; background-size: 57px 1001px !important; }
          .r [class*="card-diamonds-"] { background-image: url("${deck.diamonds}") !important; background-size: 57px 1001px !important; }
          .r [class*="card-clubs-"]    { background-image: url("${deck.clubs}") !important; background-size: 57px 1001px !important; }
          .r .card-back                { background-image: url("${deck.back}") !important; background-size: 45px 65px !important; }
        }
      `);
    } catch {}
  }

  // ================= ПАРЯЩЕЕ КОЛЕСО УДАЧИ =================
  const WHEEL_SECTORS = [
    { label: 'УСАТЫЙ ПИДОРАС', color: '#8b0029' },
    { label: 'МОШЕННИК',       color: '#1b1d36' },
    { label: 'СТЕРВА',         color: '#5a1242' },
    { label: 'ЧМО',            color: '#1e272e' },
    { label: 'ЛОХ',            color: '#3c1642' },
    { label: 'МРАЗЬ УСАТАЯ',   color: '#6b0f1a' },
    { label: 'ВЫТАЩИЛ!',       color: '#0f4c3a' },
    { label: 'СЮДА БЛЯ!',      color: '#145a32' },
  ];

  let wheelTimer = null;
  let wheelRotation = 0;

  function hideWheel() {
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = null; }
    const el = document.getElementById('bj-wheel-overlay');
    if (el) el.classList.remove('active');
  }

  function triggerWheel(sectorLabel, subtitle, onStopCallback) {
    try {
      let idx = WHEEL_SECTORS.findIndex((s) => s.label === sectorLabel);
      if (idx === -1) idx = 0;

      const el = document.getElementById('bj-wheel-overlay');
      const rotor = document.getElementById('bj-wheel-rotor');
      const banner = document.getElementById('bj-wheel-banner');
      if (!el || !rotor || !banner) {
        if (onStopCallback) onStopCallback();
        return;
      }

      const anchor = document.querySelector('.dealer-cards, [class*="dealer"], .blackjack-wrap, #blackjack') || document.body;
      const rect = anchor.getBoundingClientRect();
      el.style.left = `${Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2))}px`;
      el.style.top = `${Math.max(110, Math.min(window.innerHeight - 160, rect.top + 30))}px`;

      const sliceDeg = 360 / WHEEL_SECTORS.length;
      const sectorCenter = idx * sliceDeg + sliceDeg / 2;
      const jitter = (Math.random() - 0.5) * (sliceDeg * 0.45);
      const targetMod = (180 - sectorCenter + jitter + 360) % 360;
      const currentMod = ((wheelRotation % 360) + 360) % 360;
      wheelRotation += 720 + ((targetMod - currentMod + 360) % 360);

      banner.textContent = '';
      banner.classList.remove('show');
      el.classList.add('active');
      rotor.style.transform = `rotate(${wheelRotation}deg)`;

      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        banner.textContent = subtitle ? `${WHEEL_SECTORS[idx].label} · ${subtitle}` : WHEEL_SECTORS[idx].label;
        banner.classList.add('show');
        if (onStopCallback) onStopCallback();
        wheelTimer = setTimeout(() => el.classList.remove('active'), 1900);
      }, 1150);
    } catch {}
  }

  // ================= СТРАТЕГИЯ TORN + КАЛЬКУЛЯТОР =================
  function parseCardRank(cardStr) {
    const r = String(cardStr || '').split('-')[1];
    if (r === 'A') return 11;
    if (['K', 'Q', 'J', '10'].includes(r)) return 10;
    return parseInt(r, 10) || 0;
  }

  function getProgressionStep() {
    if (state.deficit <= 0 || state.baseBet <= 0) return 1;
    return Math.max(2, Math.ceil(Math.log2(state.deficit / state.baseBet)) + 2);
  }

  function computeOptimalMove(db) {
    const acts = new Set(db.availableActions || []);
    const pHand = db.player?.hand || [];
    const pScore = db.player?.score || 0;
    const isSoft = db.player?.score !== db.player?.lowestScore;
    const dScore = db.dealer?.score || 0;
    const highStep = getProgressionStep() >= CFG.HIGH_STEP_THRESHOLD;

    if (pHand.length === 0 || dScore === 0) return { text: 'Ожидание', type: 'neutral' };
    if (acts.has('insurance') && acts.size <= 2) return { text: 'БЕЗ СТРАХОВКИ', type: 'warn' };

    if (pHand.length === 5) {
      if (pScore <= 15) return { text: 'HIT (6-Card Charlie!)', type: 'good' };
      if (pScore === 16) return (dScore >= 4 && dScore <= 6) ? { text: 'STAND', type: 'neutral' } : { text: 'HIT (6CC)', type: 'good' };
      if (pScore === 17) return (dScore >= 9) ? { text: 'HIT (6CC vs 9/10/A)', type: 'good' } : { text: 'STAND', type: 'neutral' };
      return { text: 'STAND', type: 'good' };
    }

    if (acts.has('surrender') && !isSoft) {
      if (dScore === 11 && pScore >= 12 && pScore <= 17) return { text: 'SURRENDER (Early vs A)', type: 'surr' };
      if (dScore === 10 && pScore >= 14 && pScore <= 16) return { text: 'SURRENDER (Early vs 10)', type: 'surr' };
      if (dScore === 9 && pScore === 16) {
        const isPair8 = pHand.length === 2 && parseCardRank(pHand[0]) === 8 && parseCardRank(pHand[1]) === 8;
        if (!isPair8 || highStep) return { text: 'SURRENDER (16 vs 9)', type: 'surr' };
      }
    }

    if (acts.has('split') && pHand.length === 2) {
      const r1 = parseCardRank(pHand[0]);
      if (r1 === 11) return { text: 'SPLIT (Тузы всегда)', type: 'good' };
      if (!highStep) {
        if (r1 === 8 && dScore <= 9) return { text: 'SPLIT (8,8)', type: 'good' };
        if (r1 === 9 && ![7, 10, 11].includes(dScore)) return { text: 'SPLIT (9,9)', type: 'good' };
        if ((r1 === 2 || r1 === 3 || r1 === 7) && dScore <= 7) return { text: `SPLIT (${r1},${r1})`, type: 'good' };
        if (r1 === 6 && dScore <= 6) return { text: 'SPLIT (6,6)', type: 'good' };
        if (r1 === 4 && (dScore === 5 || dScore === 6)) return { text: 'SPLIT (4,4)', type: 'good' };
      } else if (r1 === 9 && dScore <= 6) {
        return { text: 'STAND (шаг 4+: 18)', type: 'warn' };
      }
    }

    if (isSoft) {
      if (pScore >= 19) return { text: 'STAND', type: 'good' };
      if (pScore === 18) {
        if (!highStep && acts.has('doubleDown') && dScore >= 3 && dScore <= 6) return { text: 'DOUBLE (Soft 18)', type: 'good' };
        return dScore >= 9 ? { text: 'HIT', type: 'neutral' } : { text: 'STAND', type: 'good' };
      }
      if (!highStep && acts.has('doubleDown')) {
        if (pScore === 17 && dScore >= 3 && dScore <= 6) return { text: 'DOUBLE', type: 'good' };
        if ((pScore === 15 || pScore === 16) && dScore >= 4 && dScore <= 6) return { text: 'DOUBLE', type: 'good' };
        if ((pScore === 13 || pScore === 14) && (dScore === 5 || dScore === 6)) return { text: 'DOUBLE', type: 'good' };
      }
      return { text: 'HIT', type: 'neutral' };
    }

    if (pScore === 11) return (acts.has('doubleDown') && dScore <= 10) ? { text: 'DOUBLE (11 vs 2-10)', type: 'good' } : { text: 'HIT', type: 'neutral' };
    if (pScore === 10) return (acts.has('doubleDown') && dScore <= 9) ? { text: 'DOUBLE (10 vs 2-9)', type: 'good' } : { text: 'HIT', type: 'neutral' };
    if (pScore === 9) return (!highStep && acts.has('doubleDown') && dScore >= 3 && dScore <= 6) ? { text: 'DOUBLE', type: 'good' } : { text: 'HIT', type: 'neutral' };
    if (pScore <= 11) return { text: 'HIT', type: 'neutral' };
    if (pScore === 12) return (dScore >= 4 && dScore <= 6) ? { text: 'STAND', type: 'neutral' } : { text: 'HIT', type: 'neutral' };
    if (pScore >= 13 && pScore <= 16) return (dScore <= 6) ? { text: 'STAND', type: 'neutral' } : { text: 'HIT', type: 'neutral' };
    return { text: 'STAND', type: 'good' };
  }

  function computeRecommendedBet() {
    const cap = Math.min(CFG.MAX_TABLE_CAP, state.betCap || CFG.MAX_TABLE_CAP, state.balance ?? CFG.MAX_TABLE_CAP);
    return Math.max(10, Math.min(state.deficit > 0 ? state.deficit : state.baseBet, cap));
  }

  function computeSafeBaseFromBalance() {
    const cap = Math.min(CFG.MAX_TABLE_CAP, state.betCap || CFG.MAX_TABLE_CAP);
    const bank = Math.min(state.balance ?? cap, cap * 2);
    return Math.max(10, Math.min(Math.floor(bank / Math.pow(2, CFG.TARGET_STEPS - 1)), Math.floor(cap / Math.pow(2, CFG.TARGET_STEPS - 2))));
  }

  function computeStepsLeftToCap() {
    const cap = Math.min(CFG.MAX_TABLE_CAP, state.betCap || CFG.MAX_TABLE_CAP, state.balance ?? CFG.MAX_TABLE_CAP);
    const nextBet = computeRecommendedBet();
    if (nextBet <= 0 || cap <= nextBet) return 1;
    return Math.floor(Math.log2(cap / nextBet)) + 1;
  }

  // ================= ТРЕКИНГ ТОКЕНОВ И РЕФИЛЛОВ =================
  function handleTokensUpdate(newTokens, isNewRoundStart) {
    if (typeof newTokens !== 'number' || Number.isNaN(newTokens)) return;
    const prev = state.tokens;

    if (prev !== null) {
      const expected = isNewRoundStart ? prev - 1 : prev;
      if (newTokens > expected) {
        const added = newTokens - expected;
        state.sessionRefills += 1;
        fireEvent('refill_detected', `+${added} токенов`);
        apiReq('POST', '/token-event', {
          account_tag: state.accountTag,
          event_type: 'refill_or_reset',
          tokens_before: prev,
          tokens_after: newTokens,
          tokens_added: added,
        });
      }
      if (isNewRoundStart) state.sessionTokensSpent += 1;
    }

    state.tokens = newTokens;
    setAccVal('last_tokens', newTokens);
  }

  // ================= ОБРАБОТЧИК НАЖАТИЯ КНОПОК (ИСХОДЯЩИЙ POST) =================
  function handleOutgoingAction(rawBody) {
    try {
      if (!state.round || !rawBody) return;
      const body = String(rawBody).toLowerCase();
      const r = state.round;

      if (body.includes('double')) {
        r.doubled = true;
        if (!r.lastSoft && r.lastScore === 11) {
          r.doubledOn11 = true;
          fireEvent('act_double_11');
        } else if (!r.lastSoft && r.lastScore === 10) {
          fireEvent('act_double_10');
        }
      } else if (body.includes('split')) {
        r.splited = 1;
        if (r.isPairAces) fireEvent('act_split_aces');
      } else if (body.includes('hit')) {
        if (!r.lastSoft && r.lastScore >= 15 && r.lastScore <= 20) {
          fireEvent('act_hit_suicide');
        }
      }
    } catch {}
  }

  // ================= ГЛАВНЫЙ ПАРСЕР ОТВЕТА TORN =================
  function processBlackjackPayload(rawText) {
    try {
      const db = JSON.parse(rawText)?.DB;
      if (!db) return;

      const games = Array.isArray(db.currentGame) ? db.currentGame : [];
      const primaryGame = games[0] || {};

      // Жёсткая проверка: не перепутан ли аккаунт в этом браузере
      if (primaryGame.userID) verifyAccountBinding(primaryGame.userID);

      if (typeof db.betCap === 'number') state.betCap = db.betCap;
      if (typeof db.user?.money === 'number') state.balance = db.user.money;

      const gameId = primaryGame.ID || null;
      const sumBet = games.reduce((acc, g) => acc + (Number(g.betAmount) || 0), 0);
      const sumBasic = games.reduce((acc, g) => acc + (Number(g.basicBet ?? g.betAmount) || 0), 0);
      const sumPot = games.reduce((acc, g) => acc + (Number(g.currentPot) || 0), 0);
      const isSplited = games.length > 1 || Number(primaryGame.splited) > 0 ? 1 : 0;

      const pHand = db.player?.hand || [];
      const dHand = db.dealer?.hand || [];
      const pScore = db.player?.score || 0;
      const dScore = db.dealer?.score || 0;
      const isSoft = pScore !== (db.player?.lowestScore ?? pScore);

      // ----- ЭТАП 1: НОВАЯ РАЗДАЧА -----
      if (db.result === 'gameStarted' && gameId && state.round?.id !== gameId) {
        hideWheel();
        handleTokensUpdate(db.user?.tokens, true);

        const r0 = parseCardRank(pHand[0]);
        const r1 = parseCardRank(pHand[1]);
        const isPairAces = pHand.length === 2 && r0 === 11 && r1 === 11;
        const isPair8 = pHand.length === 2 && r0 === 8 && r1 === 8;

        state.round = {
          id: gameId,
          startBalance: (db.user?.money ?? 0) + sumBet,
          initialBet: sumBet,
          doubled: false,
          doubledOn11: false,
          splited: isSplited,
          isPairAces,
          deckShuffled: Boolean(db.deckShuffled),
          lastScore: pScore,
          lastSoft: isSoft,
          lastHandLen: pHand.length,
        };

        const dealEvents = [];
        if (isPairAces) dealEvents.push({ tag: 'deal_pair_aces' });
        else if (isPair8) dealEvents.push({ tag: 'deal_pair_8' });
        else if (!isSoft && pScore === 11) dealEvents.push({ tag: 'deal_11' });
        else if (pScore === 20) dealEvents.push({ tag: 'deal_20' });
        else if (!isSoft && (pScore === 15 || pScore === 16) && dScore >= 10) dealEvents.push({ tag: 'deal_doom' });

        if (getProgressionStep() >= 5) dealEvents.push({ tag: 'high_stakes_start' });
        if (db.deckShuffled) dealEvents.push({ tag: 'deck_shuffled' });
        if (dealEvents.length > 0 && db.roundNotEnded) fireBestEvent(dealEvents);
      } else {
        handleTokensUpdate(db.user?.tokens, false);

        // ----- ЭТАП 2: ПЕРЕХОД КАРТЫ ПОСРЕДИ РУКИ -----
        if (state.round) {
          const r = state.round;
          if (sumBet > r.initialBet && !isSplited) r.doubled = true;
          if (isSplited) r.splited = 1;

          if (db.roundNotEnded && pHand.length > r.lastHandLen) {
            if (pHand.length === 5 && pScore <= 21) {
              fireEvent('charlie_5_tension');
            } else if (pHand.length >= 3 && pScore === 21) {
              fireEvent('hit_perfect_21');
            }
          }
          r.lastScore = pScore;
          r.lastSoft = isSoft;
          r.lastHandLen = pHand.length;
        }
      }

      // ----- СОВЕТНИК -----
      if (db.roundNotEnded) {
        const adv = computeOptimalMove(db);
        state.adviceText = adv.text;
        state.adviceType = adv.type;
      }

      // ----- ЭТАП 3: ФИНАЛ РАЗДАЧИ -----
      if (db.roundNotEnded === false && gameId && gameId !== state.lastProcessedGameId) {
        state.lastProcessedGameId = gameId;

        const r = state.round?.id === gameId ? state.round : {};
        const startBal = r.startBalance ?? ((db.user?.money ?? 0) + sumBet - sumPot);
        const endBal = db.user?.money ?? startBal;
        let delta = endBal - startBal;

        if (Math.abs(delta) > Math.max(sumBet, sumPot, 1) * 5) {
          const resLow = String(db.result || '').toLowerCase();
          if (resLow.includes('won')) delta = sumPot - sumBet;
          else if (resLow.includes('draw') || resLow.includes('push')) delta = 0;
          else if (resLow.includes('surrender')) delta = -Math.round(sumBet / 2);
          else delta = -sumBet;
        }

        const prevDeficit = state.deficit;
        const prevStreak = state.streak;

        if (delta > 0) {
          state.deficit = Math.max(0, state.deficit - delta);
          state.streak = state.streak >= 0 ? state.streak + 1 : 1;
        } else if (delta < 0) {
          state.deficit = state.deficit + Math.abs(delta);
          state.streak = state.streak <= 0 ? state.streak - 1 : -1;
        }
        setAccVal('deficit', state.deficit);
        setAccVal('streak', state.streak);

        // Определяем натуральные блэкджеки для Back-to-Back (строго на этом аккаунте)
        const isPlayerBj = !isSplited && pHand.length === 2 && pScore === 21 && delta > 0;
        const isDealerBj = dHand.length === 2 && dScore === 21 && delta < 0;
        const playerB2B = isPlayerBj && state.lastWasPlayerBj;
        const dealerB2B = isDealerBj && state.lastWasDealerBj;

        state.lastWasPlayerBj = isPlayerBj;
        state.lastWasDealerBj = isDealerBj;
        setAccVal('b2b_player_bj', isPlayerBj);
        setAccVal('b2b_dealer_bj', isDealerBj);

        // Собираем все кандидаты событий на финал и отдаём в движок приоритетов
        const resStr = String(db.result || '').toLowerCase();
        const evs = [];

        if (resStr.includes('surrender')) {
          evs.push({ tag: 'tactical_surr', sub: `-$${Math.abs(delta).toLocaleString()}` });
        } else {
          if (playerB2B) evs.push({ tag: 'player_bj_b2b', sub: 'BACK-TO-BACK BJ!' });
          if (dealerB2B) evs.push({ tag: 'dealer_bj_b2b', sub: '2x ДИЛЕР BJ ПОДРЯД' });

          if (r.doubledOn11 && pHand.length === 3) {
            if (pScore === 21) evs.push({ tag: 'double_11_god', sub: '11 → 21!' });
            else if (pScore <= 15) evs.push({ tag: 'double_11_brick', sub: `11 → ${pScore}` });
          }

          if (delta > 0) {
            if (pHand.length >= 6 && pScore <= 21) evs.push({ tag: 'charlie_6', sub: '6-Card Charlie!' });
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

        const chosenTag = evs.length > 0 ? fireBestEvent(evs) : (delta > 0 ? 'win_plain' : delta < 0 ? 'loss_plain' : 'push_plain');

        state.adviceText = delta > 0 ? `Итог: +$${delta.toLocaleString()}` : delta < 0 ? `Итог: -$${Math.abs(delta).toLocaleString()}` : 'Итог: Push ($0)';
        state.adviceType = delta > 0 ? 'good' : delta < 0 ? 'warn' : 'neutral';

        apiReq('POST', '/hand', {
          account_tag: state.accountTag,
          torn_game_id: gameId,
          bet_amount: sumBet,
          basic_bet: sumBasic,
          current_pot: sumPot,
          balance_before: startBal,
          balance_after: endBal,
          delta,
          result_raw: String(db.result || 'unknown'),
          event_tag: chosenTag,
          player_hand: pHand,
          dealer_hand: dHand,
          player_score: pScore,
          dealer_score: dScore,
          splited: r.splited || isSplited,
          deck_shuffled: Boolean(r.deckShuffled || db.deckShuffled),
          tokens_after: state.tokens,
          new_deficit: state.deficit,
          base_bet: state.baseBet,
          bet_cap: state.betCap,
          current_streak: state.streak,
          lose_streak_abs: state.streak < 0 ? Math.abs(state.streak) : 0,
        });

        state.round = null;
      }

      renderHud();
    } catch {}
  }

  // ================= ПАССИВНЫЙ ПЕРЕХВАТ XHR (Sentry-safe) =================
  try {
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const origOpen = win.XMLHttpRequest.prototype.open;
    const origSend = win.XMLHttpRequest.prototype.send;

    win.XMLHttpRequest.prototype.open = function (method, url) {
      try { this.__bjUrl = typeof url === 'string' ? url : ''; } catch {}
      return origOpen.apply(this, arguments);
    };

    win.XMLHttpRequest.prototype.send = function (body) {
      try {
        if (this.__bjUrl && this.__bjUrl.includes('sid=blackjackData')) {
          handleOutgoingAction(body);
          this.addEventListener('load', function () {
            try {
              if (this.status === 200 && this.responseText) processBlackjackPayload(this.responseText);
            } catch {}
          });
        }
      } catch {}
      return origSend.apply(this, arguments);
    };
  } catch {}

  // ================= UI: HUD + КОЛЕСО =================
  function buildWheelSvg() {
    const n = WHEEL_SECTORS.length;
    const step = (2 * Math.PI) / n;
    const r = 105;
    let paths = '';
    for (let i = 0; i < n; i++) {
      const a0 = i * step - Math.PI / 2, a1 = (i + 1) * step - Math.PI / 2;
      const x0 = 110 + r * Math.cos(a0), y0 = 110 + r * Math.sin(a0);
      const x1 = 110 + r * Math.cos(a1), y1 = 110 + r * Math.sin(a1);
      const mid = (a0 + a1) / 2;
      const tx = 110 + (r * 0.62) * Math.cos(mid), ty = 110 + (r * 0.62) * Math.sin(mid);
      const deg = (mid * 180) / Math.PI;
      paths += `
        <path d="M110,110 L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0,1 ${x1.toFixed(1)},${y1.toFixed(1)} Z"
              fill="${WHEEL_SECTORS[i].color}" stroke="#ff2a6d" stroke-width="1.2"/>
        <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#fff" font-size="8.5" font-weight="700"
              text-anchor="middle" dominant-baseline="middle"
              transform="rotate(${deg.toFixed(1)},${tx.toFixed(1)},${ty.toFixed(1)})">${WHEEL_SECTORS[i].label}</text>`;
    }
    return `
      <div id="bj-wheel-overlay">
        <div class="bj-wheel-box">
          <svg id="bj-wheel-rotor" viewBox="0 0 220 220" width="220" height="220">${paths}<circle cx="110" cy="110" r="14" fill="#0d0f18" stroke="#05d9e8" stroke-width="2"/></svg>
          <div class="bj-wheel-arrow">▼</div>
          <div id="bj-wheel-banner"></div>
        </div>
      </div>`;
  }

  function renderHud() {
    const hud = document.getElementById('bj-suite-hud');
    if (!hud) return;

    const recBet = computeRecommendedBet();
    const step = getProgressionStep();
    const stepsLeft = computeStepsLeftToCap();
    const tokenDanger = state.deficit > 0 && state.tokens !== null && state.tokens < stepsLeft;

    hud.querySelector('#bj-rec-bet').textContent = `$${recBet.toLocaleString()}`;
    hud.querySelector('#bj-deficit').textContent = `$${state.deficit.toLocaleString()}`;
    hud.querySelector('#bj-step').textContent = `${step} (до потолка: ${stepsLeft})`;
    hud.querySelector('#bj-cap').textContent = `$${Math.min(CFG.MAX_TABLE_CAP, state.betCap).toLocaleString()}`;
    hud.querySelector('#bj-streak').textContent = state.streak > 0 ? `+${state.streak}W` : state.streak < 0 ? `${state.streak}L` : '0';
    hud.querySelector('#bj-last-ev').textContent = state.lastEventLabel;

    const tokEl = hud.querySelector('#bj-tokens');
    tokEl.textContent = `${state.tokens ?? '—'} (-${state.sessionTokensSpent} | реф:${state.sessionRefills})`;
    tokEl.style.color = tokenDanger ? '#ff3b5c' : '#8be9fd';

    const warnEl = hud.querySelector('#bj-token-warn');
    if (state.accountMismatch) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⛔ ОБНАРУЖЕН ДРУГОЙ АККАУНТ! Смени тег "${state.accountTag}" — запись в Neon остановлена.`;
    } else if (tokenDanger) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⚠ Токенов (${state.tokens}) меньше шагов до потолка (${stepsLeft})!`;
    } else {
      warnEl.style.display = 'none';
    }

    const advEl = hud.querySelector('#bj-advice');
    advEl.textContent = state.adviceText;
    advEl.className = `bj-advice bj-adv-${state.adviceType}`;
  }

  function mountUi() {
    GM_addStyle(`
      #bj-suite-hud {
        position: fixed; right: 16px; bottom: 16px; width: 305px; z-index: 99990;
        background: rgba(13, 15, 24, 0.94); color: #e6e8f0; border: 1px solid #05d9e855;
        border-radius: 10px; padding: 12px; font: 12px/1.4 'Segoe UI', system-ui, sans-serif;
        box-shadow: 0 8px 30px rgba(0,0,0,0.65); backdrop-filter: blur(6px);
      }
      #bj-suite-hud .row { display: flex; justify-content: space-between; align-items: center; margin: 4px 0; gap: 6px; }
      #bj-suite-hud .bet-box { background: #161929; border: 1px solid #ff2a6d66; border-radius: 7px; padding: 8px; margin: 8px 0; display: flex; justify-content: space-between; align-items: center; }
      #bj-suite-hud .bet-val { font-size: 18px; font-weight: 700; color: #05d9e8; }
      #bj-suite-hud button { background: #ff2a6d; color: #fff; border: 0; border-radius: 5px; padding: 4px 8px; cursor: pointer; font-weight: 600; font-size: 11px; }
      #bj-suite-hud button.sec { background: #262b40; color: #cbd2e6; }
      #bj-suite-hud select, #bj-suite-hud input[type="text"], #bj-suite-hud input[type="number"] {
        background: #1a1e30; color: #fff; border: 1px solid #353c59; border-radius: 4px; padding: 3px 5px; font-size: 11px;
      }
      #bj-suite-hud .bj-advice { padding: 7px; border-radius: 6px; text-align: center; font-weight: 700; margin: 7px 0; }
      .bj-adv-good { background: #0d3b2e; color: #50fa7b; border: 1px solid #50fa7b55; }
      .bj-adv-surr { background: #3b2d0d; color: #f1fa8c; border: 1px solid #f1fa8c55; }
      .bj-adv-warn { background: #42111f; color: #ff5577; border: 1px solid #ff557755; }
      .bj-adv-neutral { background: #1c2033; color: #cbd2e6; }
      #bj-token-warn { display: none; background: #4a0e1c; color: #ff6b81; padding: 6px; border-radius: 5px; font-size: 11px; margin: 5px 0; border: 1px solid #ff2a6d; }
      .bj-chk-lbl { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; color: #cbd2e6; font-size: 11px; }

      #bj-wheel-overlay { position: fixed; z-index: 99999; pointer-events: none; transform: translate(-50%, -20%) scale(0.75); opacity: 0; transition: opacity .25s ease, transform .25s ease; }
      #bj-wheel-overlay.active { opacity: 1; transform: translate(-50%, 0) scale(1); }
      .bj-wheel-box { position: relative; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 0 18px rgba(255, 42, 109, 0.55)); }
      #bj-wheel-rotor { transition: transform 1.15s cubic-bezier(0.12, 0.85, 0.18, 1); }
      .bj-wheel-arrow { color: #05d9e8; font-size: 26px; line-height: 1; margin-top: -8px; text-shadow: 0 0 12px #05d9e8; }
      #bj-wheel-banner { margin-top: 4px; background: rgba(10,12,20,0.92); color: #ff2a6d; border: 1px solid #ff2a6d; padding: 4px 12px; border-radius: 6px; font-weight: 800; font-size: 13px; opacity: 0; transform: translateY(-4px); transition: all .2s ease; white-space: nowrap; }
      #bj-wheel-banner.show { opacity: 1; transform: translateY(0); }
    `);

    const hud = document.createElement('div');
    hud.id = 'bj-suite-hud';
    hud.innerHTML = `
      <div class="row">
        <strong style="color:#05d9e8">BJ SUITE · v1.1</strong>
        <input id="bj-acc-input" type="text" value="${state.accountTag}" style="width:82px" title="Изолированный тег аккаунта"/>
      </div>
      <div id="bj-advice" class="bj-advice bj-adv-neutral">Жду раздачу...</div>
      <div class="bet-box">
        <div>
          <div style="font-size:10px;color:#8f97b3">СЛЕДУЮЩАЯ СТАВКА</div>
          <div id="bj-rec-bet" class="bet-val">$0</div>
        </div>
        <button id="bj-copy-btn">Копировать</button>
      </div>
      <div class="row"><span>Дефицит (D):</span><strong id="bj-deficit">$0</strong></div>
      <div class="row"><span>Шаг / Запас:</span><span id="bj-step">1</span></div>
      <div class="row"><span>Потолок стола:</span><span id="bj-cap">—</span></div>
      <div class="row"><span>Стрик:</span><span id="bj-streak">0</span></div>
      <div class="row"><span>Токены:</span><span id="bj-tokens">—</span></div>
      <div class="row"><span>Событие:</span><span id="bj-last-ev" style="color:#ff79c6;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">—</span></div>
      <div id="bj-token-warn"></div>
      <div class="row" style="margin-top:8px">
        <span>База:</span>
        <div>
          <input id="bj-base-input" type="number" value="${state.baseBet}" style="width:76px"/>
          <button id="bj-auto-base" class="sec">Авто</button>
          <button id="bj-reset-def" class="sec">D=0</button>
        </div>
      </div>
      <div class="row"><span>Колода:</span><select id="bj-deck-sel" style="width:170px"></select></div>
      <div class="row" style="margin-top:6px;padding-top:6px;border-top:1px solid #262b40">
        <label class="bj-chk-lbl"><input id="bj-overlap-chk" type="checkbox" ${state.allowOverlap ? 'checked' : ''}/> Наложение</label>
        <label class="bj-chk-lbl"><input id="bj-mute-chk" type="checkbox" ${state.sfxMuted ? 'checked' : ''}/> Мут SFX</label>
        <button id="bj-stop-sfx" class="sec" title="Остановить все текущие звуки">🔇 Стоп</button>
      </div>
    `;
    document.body.appendChild(hud);
    document.body.insertAdjacentHTML('beforeend', buildWheelSvg());

    hud.querySelector('#bj-copy-btn').addEventListener('click', () => {
      GM_setClipboard(String(computeRecommendedBet()));
      const b = hud.querySelector('#bj-copy-btn');
      b.textContent = 'Скопировано';
      setTimeout(() => (b.textContent = 'Копировать'), 900);
    });

    hud.querySelector('#bj-acc-input').addEventListener('change', async (e) => {
      const nextTag = e.target.value.trim() || 'acc_1';
      GM_setValue('bj_active_tag', nextTag);
      loadLocalAccountState(nextTag);
      hud.querySelector('#bj-base-input').value = state.baseBet;
      hud.querySelector('#bj-overlap-chk').checked = state.allowOverlap;
      hud.querySelector('#bj-mute-chk').checked = state.sfxMuted;
      populateSelects();
      applyDeckSkin(state.activeDeck);
      await syncFromNeon();
    });

    hud.querySelector('#bj-base-input').addEventListener('change', (e) => {
      state.baseBet = Math.max(10, parseInt(e.target.value, 10) || 10000);
      setAccVal('base_bet', state.baseBet);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, base_bet: state.baseBet });
      renderHud();
    });

    hud.querySelector('#bj-auto-base').addEventListener('click', () => {
      state.baseBet = computeSafeBaseFromBalance();
      hud.querySelector('#bj-base-input').value = state.baseBet;
      setAccVal('base_bet', state.baseBet);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, base_bet: state.baseBet });
      renderHud();
    });

    hud.querySelector('#bj-reset-def').addEventListener('click', () => {
      state.deficit = 0;
      setAccVal('deficit', 0);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, current_deficit: 0 });
      renderHud();
    });

    hud.querySelector('#bj-deck-sel').addEventListener('change', (e) => {
      state.activeDeck = e.target.value;
      setAccVal('deck', state.activeDeck);
      applyDeckSkin(state.activeDeck);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, active_deck: state.activeDeck });
    });

    hud.querySelector('#bj-overlap-chk').addEventListener('change', (e) => {
      state.allowOverlap = e.target.checked;
      setAccVal('allow_overlap', state.allowOverlap);
    });

    hud.querySelector('#bj-mute-chk').addEventListener('change', (e) => {
      state.sfxMuted = e.target.checked;
      setAccVal('sfx_muted', state.sfxMuted);
      if (state.sfxMuted) stopAllVoices();
    });

    hud.querySelector('#bj-stop-sfx').addEventListener('click', stopAllVoices);

    renderHud();
  }

  function populateSelects() {
    const dSel = document.getElementById('bj-deck-sel');
    if (!dSel) return;
    dSel.innerHTML = Object.entries(state.catalog.decks || {})
      .map(([id, v]) => `<option value="${id}" ${id === state.activeDeck ? 'selected' : ''}>${v.name}</option>`).join('');
  }

  async function syncFromNeon() {
    const remote = await apiReq('GET', `/state/${encodeURIComponent(state.accountTag)}`);
    if (!remote) return;
    state.deficit = Number(remote.current_deficit) || 0;
    state.baseBet = Number(remote.base_bet) || state.baseBet;
    state.streak = Number(remote.current_streak) || 0;
    if (remote.tokens_last !== null && remote.tokens_last !== undefined) state.tokens = Number(remote.tokens_last);
    if (remote.active_deck) state.activeDeck = remote.active_deck;

    setAccVal('deficit', state.deficit);
    setAccVal('base_bet', state.baseBet);
    setAccVal('streak', state.streak);
    setAccVal('deck', state.activeDeck);

    const baseInp = document.getElementById('bj-base-input');
    if (baseInp) baseInp.value = state.baseBet;
    populateSelects();
    applyDeckSkin(state.activeDeck);
    renderHud();
  }

  window.addEventListener('DOMContentLoaded', async () => {
    try {
      mountUi();
      const [cat, sfx] = await Promise.all([fetchJson(CFG.CATALOG_URL), fetchJson(CFG.SFX_CONFIG_URL)]);
      if (cat) state.catalog = cat;
      if (sfx) state.sfxConfig = sfx;
      populateSelects();
      applyDeckSkin(state.activeDeck);
      await syncFromNeon();
    } catch {}
  });
})();