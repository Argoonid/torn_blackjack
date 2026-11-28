(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  let ctx = null;
  let deckStyleEl = null;
  let tableResizeObs = null;
  let observedTable = null;
  let syncRafId = null;

  function applyDeckSkin(deckId) {
    try {
      if (deckStyleEl) deckStyleEl.remove();
      const deck = ctx.state.catalog.decks?.[deckId];
      if (!deck || !deck.enabled) return;

      deckStyleEl = ctx.addStyle(`
        [class*="card-spades-"], [class*="cardSpades"]     { background-image: url("${deck.spades}") !important; background-size: 112px 1976px !important; }
        [class*="card-hearts-"], [class*="cardHearts"]     { background-image: url("${deck.hearts}") !important; background-size: 112px 1976px !important; }
        [class*="card-diamonds-"], [class*="cardDiamonds"] { background-image: url("${deck.diamonds}") !important; background-size: 112px 1976px !important; }
        [class*="card-clubs-"], [class*="cardClubs"]       { background-image: url("${deck.clubs}") !important; background-size: 112px 1976px !important; }
        .card-back, [class*="card-back"], [class*="cardBack"] { background-image: url("${deck.back}") !important; background-size: 90px 130px !important; }
        @media screen and (max-width: 386px) {
          [class*="card-spades-"], [class*="cardSpades"],
          [class*="card-hearts-"], [class*="cardHearts"],
          [class*="card-diamonds-"], [class*="cardDiamonds"],
          [class*="card-clubs-"], [class*="cardClubs"]       { background-size: 57px 1001px !important; }
          .card-back, [class*="card-back"], [class*="cardBack"] { background-size: 45px 65px !important; }
        }
      `);
    } catch {}
  }

  function getTableRoot() {
    const el = document.querySelector('.blackjack-wrap');
    if (el && el !== observedTable) {
      observedTable = el;
      if (tableResizeObs) tableResizeObs.disconnect();
      if (typeof ResizeObserver !== 'undefined') {
        tableResizeObs = new ResizeObserver(() => scheduleTableSync());
        tableResizeObs.observe(el);
      }
    }
    return el;
  }

  function syncTableAndFocus() {
    const { state } = ctx;
    const rootEl = getTableRoot();
    document.body.classList.toggle('bj-graphite-theme', Boolean(state.graphiteTheme));

    const spotlight = document.getElementById('bj-focus-spotlight');
    if (!spotlight) return;
    const shouldDim = Boolean(state.manualFocus) || (Boolean(state.focusOnPanelOpen) && !state.hudHidden && !state.hudCollapsed);

    if (shouldDim && rootEl) {
      const r = rootEl.getBoundingClientRect();
      if (r.width > 120 && r.height > 120) {
        spotlight.style.left = `${Math.round(r.left)}px`;
        spotlight.style.top = `${Math.round(r.top)}px`;
        spotlight.style.width = `${Math.round(r.width)}px`;
        spotlight.style.height = `${Math.round(r.height)}px`;
        spotlight.classList.add('bj-focus-on');
        return;
      }
    }
    spotlight.classList.remove('bj-focus-on');
  }

  function scheduleTableSync() {
    if (syncRafId) return;
    syncRafId = requestAnimationFrame(() => { syncRafId = null; syncTableAndFocus(); });
  }

  function applyHudLayout() {
    const { state } = ctx;
    const hud = document.getElementById('bj-suite-hud');
    const reopen = document.getElementById('bj-hud-reopen');
    if (!hud) return;

    hud.style.display = state.hudHidden ? 'none' : 'block';
    if (reopen) reopen.style.display = state.hudHidden ? 'flex' : 'none';
    hud.classList.toggle('bj-collapsed', Boolean(state.hudCollapsed));

    if (state.hudPos && typeof state.hudPos.left === 'number' && typeof state.hudPos.top === 'number') {
      const maxX = Math.max(8, window.innerWidth - (hud.offsetWidth || 296) - 8);
      const maxY = Math.max(8, window.innerHeight - (hud.offsetHeight || 200) - 8);
      hud.style.left = `${Math.max(8, Math.min(maxX, state.hudPos.left))}px`;
      hud.style.top = `${Math.max(8, Math.min(maxY, state.hudPos.top))}px`;
      hud.style.right = 'auto';
      hud.style.bottom = 'auto';
    } else {
      hud.style.left = 'auto'; hud.style.top = 'auto';
      hud.style.right = '16px'; hud.style.bottom = '74px';
    }

    const colBtn = hud.querySelector('#bj-collapse-btn');
    if (colBtn) colBtn.textContent = state.hudCollapsed ? '□' : '—';
  }

  function toggleHidden(forceVal = null) {
    const { state, setAccVal } = ctx;
    state.hudHidden = forceVal === null ? !state.hudHidden : Boolean(forceVal);
    setAccVal('hud_hidden', state.hudHidden);
    applyHudLayout();
    scheduleTableSync();
  }

  function enableDrag(hud) {
    const handle = hud.querySelector('#bj-drag-handle');
    if (!handle) return;
    let dragging = false, ox = 0, oy = 0;

    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button, input, select')) return;
      dragging = true;
      const r = hud.getBoundingClientRect();
      ox = e.clientX - r.left; oy = e.clientY - r.top;
      hud.style.left = `${r.left}px`; hud.style.top = `${r.top}px`;
      hud.style.right = 'auto'; hud.style.bottom = 'auto';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const maxX = Math.max(8, window.innerWidth - hud.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - hud.offsetHeight - 8);
      hud.style.left = `${Math.max(8, Math.min(maxX, e.clientX - ox))}px`;
      hud.style.top = `${Math.max(8, Math.min(maxY, e.clientY - oy))}px`;
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      const r = hud.getBoundingClientRect();
      ctx.state.hudPos = { left: Math.round(r.left), top: Math.round(r.top) };
      ctx.setAccVal('hud_pos', ctx.state.hudPos);
    });
  }

  function populateSelects() {
    const dSel = document.getElementById('bj-deck-sel');
    if (!dSel) return;
    dSel.innerHTML = Object.entries(ctx.state.catalog.decks || {})
      .map(([id, v]) => `<option value="${id}" ${id === ctx.state.activeDeck ? 'selected' : ''}>${v.name}</option>`).join('');
  }

  function render() {
    const { state, CFG } = ctx;
    const hud = document.getElementById('bj-suite-hud');
    if (!hud) return;

    const recBet = BJ.strategy.computeRecommendedBet(state, CFG);
    const step = BJ.strategy.getProgressionStep(state);
    const stepsLeft = BJ.strategy.computeStepsLeftToCap(state, CFG);
    const tokenDanger = state.deficit > 0 && state.tokens !== null && state.tokens < stepsLeft;

    hud.querySelector('#bj-mini-bet').textContent = `$${recBet.toLocaleString()}`;
    hud.querySelector('#bj-rec-bet').textContent = `$${recBet.toLocaleString()}`;
    hud.querySelector('#bj-balance').textContent = state.balance !== null ? `$${state.balance.toLocaleString()}` : '—';
    hud.querySelector('#bj-deficit').textContent = `$${state.deficit.toLocaleString()}`;
    hud.querySelector('#bj-step').textContent = `${step} (осталось: ${stepsLeft})`;
    hud.querySelector('#bj-streak').textContent = state.streak > 0 ? `+${state.streak}W` : state.streak < 0 ? `${state.streak}L` : '0';
    hud.querySelector('#bj-last-ev').textContent = state.lastEventLabel;

    const baseInp = hud.querySelector('#bj-base-input');
    if (baseInp && document.activeElement !== baseInp) baseInp.value = state.baseBet;
    const stepsSel = hud.querySelector('#bj-steps-sel');
    if (stepsSel) stepsSel.value = String(state.targetSteps);
    const autoBtn = hud.querySelector('#bj-auto-base');
    if (autoBtn) autoBtn.classList.toggle('bj-auto-on', Boolean(state.autoBase));

    const tokEl = hud.querySelector('#bj-tokens');
    tokEl.textContent = `${state.tokens ?? '—'} (-${state.sessionTokensSpent} | реф:${state.sessionRefills})`;
    tokEl.style.color = tokenDanger ? '#ff3b5c' : '#8be9fd';

    const warnEl = hud.querySelector('#bj-token-warn');
    if (state.accountMismatch) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⛔ ДРУГОЙ АККАУНТ! Смени тег "${state.accountTag}" — запись в Neon остановлена.`;
    } else if (tokenDanger) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⚠ Токенов (${state.tokens}) меньше запаса шагов (${stepsLeft})!`;
    } else {
      warnEl.style.display = 'none';
    }

    const advEl = hud.querySelector('#bj-advice');
    advEl.textContent = state.adviceText;
    advEl.className = `bj-advice bj-adv-${state.adviceType}`;
  }

  function mount(context) {
    ctx = context;
    const { state, CFG, setAccVal, apiReq } = ctx;

    const spotlight = document.createElement('div');
    spotlight.id = 'bj-focus-spotlight';
    document.body.appendChild(spotlight);

    const reopenBtn = document.createElement('button');
    reopenBtn.id = 'bj-hud-reopen';
    reopenBtn.textContent = '♠ BJ';
    reopenBtn.title = 'Открыть BJ Suite (Alt+B)';
    reopenBtn.addEventListener('click', () => toggleHidden(false));
    document.body.appendChild(reopenBtn);

    const hud = document.createElement('div');
    hud.id = 'bj-suite-hud';
    hud.innerHTML = `
      <div id="bj-drag-handle" class="bj-head" title="Перетаскивай за шапку">
        <strong style="color:#05d9e8">BJ SUITE · v1.6.2</strong>
        <div class="bj-head-btns">
          <input id="bj-acc-input" type="text" value="${state.accountTag}" style="width:68px" title="Тег аккаунта"/>
          <button id="bj-collapse-btn" class="icon-btn" title="Свернуть">—</button>
          <button id="bj-hide-btn" class="icon-btn" title="Спрятать в кнопку ♠ BJ (Alt+B)">✕</button>
        </div>
      </div>
      <div class="bj-mini-bar">
        <span style="color:#05d9e8;font-weight:700" id="bj-mini-bet">$0</span>
        <button id="bj-mini-copy">Копировать</button>
      </div>
      <div class="bj-body">
        <div id="bj-advice" class="bj-advice bj-adv-neutral">Жду раздачу...</div>
        <div class="bet-box">
          <div><div style="font-size:10px;color:#8f97b3">СЛЕДУЮЩАЯ СТАВКА</div><div id="bj-rec-bet" class="bet-val">$0</div></div>
          <button id="bj-copy-btn">Копировать</button>
        </div>
        <div class="row"><span>Баланс:</span><span id="bj-balance" style="color:#50fa7b;font-weight:700">—</span></div>
        <div class="row"><span>Дефицит (D):</span><strong id="bj-deficit">$0</strong></div>
        <div class="row"><span>Шаг / Запас:</span><span id="bj-step">1</span></div>
        <div class="row"><span>Стрик:</span><span id="bj-streak">0</span></div>
        <div class="row"><span>Токены:</span><span id="bj-tokens">—</span></div>
        <div class="row"><span>Событие:</span><span id="bj-last-ev" style="color:#ff79c6;max-width:185px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">—</span></div>
        <div id="bj-token-warn"></div>
        <div class="row" style="margin-top:7px">
          <span>Шаги / База:</span>
          <div style="display:flex;align-items:center;gap:4px">
            <select id="bj-steps-sel" title="Запас шагов на баланс" style="width:48px">
              <option value="8">8</option>
              <option value="9">9</option>
              <option value="10">10</option>
              <option value="12">12</option>
            </select>
            <input id="bj-base-input" type="number" value="${state.baseBet}" style="width:72px"/>
            <button id="bj-auto-base" class="sec" title="Автоматически считать базу от баланса при D=0">Авто</button>
            <button id="bj-reset-def" class="sec" title="Сбросить дефицит и стрик в 0">D=0</button>
          </div>
        </div>
        <div class="row"><span>Колода:</span><select id="bj-deck-sel" style="width:168px"></select></div>
        <div class="row" style="margin-top:6px;padding-top:6px;border-top:1px solid #262b40">
          <label class="bj-chk-lbl"><input id="bj-graphite-chk" type="checkbox" ${state.graphiteTheme ? 'checked' : ''}/> Неон-стол</label>
          <label class="bj-chk-lbl"><input id="bj-focus-chk" type="checkbox" ${state.focusOnPanelOpen ? 'checked' : ''}/> Фокус</label>
          <label class="bj-chk-lbl"><input id="bj-overlap-chk" type="checkbox" ${state.allowOverlap ? 'checked' : ''}/> Наложение</label>
        </div>
        <div class="row" style="margin-top:4px">
          <label class="bj-chk-lbl"><input id="bj-mute-chk" type="checkbox" ${state.sfxMuted ? 'checked' : ''}/> Мут</label>
          <button id="bj-stop-sfx" class="sec">🔇 Стоп</button>
        </div>
      </div>
    `;
    document.body.appendChild(hud);
    if (BJ.wheel) document.body.insertAdjacentHTML('beforeend', BJ.wheel.buildSvg());
    enableDrag(hud);
    applyHudLayout();

    window.addEventListener('scroll', scheduleTableSync, { passive: true });
    window.addEventListener('resize', scheduleTableSync, { passive: true });
    scheduleTableSync();
    setTimeout(scheduleTableSync, 350);
    setTimeout(scheduleTableSync, 1000);

    const copyBet = (btn) => {
      ctx.setClipboard(String(BJ.strategy.computeRecommendedBet(state, CFG)));
      const prev = btn.textContent; btn.textContent = '✓';
      setTimeout(() => (btn.textContent = prev), 800);
    };

    hud.querySelector('#bj-copy-btn').addEventListener('click', (e) => copyBet(e.currentTarget));
    hud.querySelector('#bj-mini-copy').addEventListener('click', (e) => copyBet(e.currentTarget));
    hud.querySelector('#bj-collapse-btn').addEventListener('click', () => {
      state.hudCollapsed = !state.hudCollapsed;
      setAccVal('hud_collapsed', state.hudCollapsed);
      applyHudLayout(); scheduleTableSync();
    });
    hud.querySelector('#bj-hide-btn').addEventListener('click', () => toggleHidden(true));

    document.addEventListener('keydown', (e) => {
      if (e.altKey && e.code === 'KeyB') toggleHidden();
      else if (e.altKey && e.code === 'KeyF') { state.manualFocus = !state.manualFocus; scheduleTableSync(); }
    });

    hud.querySelector('#bj-acc-input').addEventListener('change', async (e) => {
      const nextTag = e.target.value.trim() || 'acc_1';
      ctx.switchAccount(nextTag);
      hud.querySelector('#bj-graphite-chk').checked = state.graphiteTheme;
      hud.querySelector('#bj-focus-chk').checked = state.focusOnPanelOpen;
      hud.querySelector('#bj-overlap-chk').checked = state.allowOverlap;
      hud.querySelector('#bj-mute-chk').checked = state.sfxMuted;
      populateSelects(); applyDeckSkin(state.activeDeck); applyHudLayout(); scheduleTableSync();
      ctx.syncBalanceFromDom();
      await ctx.syncFromNeon();
    });

    hud.querySelector('#bj-steps-sel').addEventListener('change', (e) => {
      state.targetSteps = Number(e.target.value) || 9;
      setAccVal('target_steps', state.targetSteps);
      ctx.syncBalanceFromDom();
      if (state.autoBase) {
        ctx.recalcBaseIfAuto(true);
        apiReq('POST', '/prefs', { account_tag: state.accountTag, base_bet: state.baseBet });
      }
      render();
    });

    hud.querySelector('#bj-base-input').addEventListener('change', (e) => {
      state.autoBase = false;
      setAccVal('auto_base', false);
      state.baseBet = Math.max(10, parseInt(e.target.value, 10) || 10000);
      setAccVal('base_bet', state.baseBet);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, base_bet: state.baseBet });
      render();
    });

    hud.querySelector('#bj-auto-base').addEventListener('click', () => {
      state.autoBase = true;
      setAccVal('auto_base', true);
      ctx.syncBalanceFromDom();
      ctx.recalcBaseIfAuto(true);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, base_bet: state.baseBet });
      render();
    });

    hud.querySelector('#bj-reset-def').addEventListener('click', () => {
      state.deficit = 0;
      state.streak = 0;
      setAccVal('deficit', 0);
      setAccVal('streak', 0);
      ctx.syncBalanceFromDom();
      ctx.recalcBaseIfAuto(false);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, current_deficit: 0, base_bet: state.baseBet });
      render();
    });

    hud.querySelector('#bj-deck-sel').addEventListener('change', (e) => {
      state.activeDeck = e.target.value; setAccVal('deck', state.activeDeck);
      applyDeckSkin(state.activeDeck);
      apiReq('POST', '/prefs', { account_tag: state.accountTag, active_deck: state.activeDeck });
    });
    hud.querySelector('#bj-graphite-chk').addEventListener('change', (e) => {
      state.graphiteTheme = e.target.checked; setAccVal('graphite_theme', state.graphiteTheme); scheduleTableSync();
    });
    hud.querySelector('#bj-focus-chk').addEventListener('change', (e) => {
      state.focusOnPanelOpen = e.target.checked; setAccVal('focus_on_panel', state.focusOnPanelOpen); scheduleTableSync();
    });
    hud.querySelector('#bj-overlap-chk').addEventListener('change', (e) => {
      state.allowOverlap = e.target.checked; setAccVal('allow_overlap', state.allowOverlap);
    });
    hud.querySelector('#bj-mute-chk').addEventListener('change', (e) => {
      state.sfxMuted = e.target.checked; setAccVal('sfx_muted', state.sfxMuted);
      if (state.sfxMuted) BJ.audio.stopAll();
    });
    hud.querySelector('#bj-stop-sfx').addEventListener('click', () => BJ.audio.stopAll());

    render();
  }

  BJ.ui = { mount, render, populateSelects, applyDeckSkin, scheduleTableSync, toggleHidden };
})(typeof window !== 'undefined' ? window : globalThis);