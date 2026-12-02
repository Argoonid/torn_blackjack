(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  const STATES = {
    wrecked:  { idx: 0, tier: 'ko' },
    beaten:   { idx: 1, tier: 'hurt' },
    nervous:  { idx: 2, tier: 'tense' },
    idle:     { idx: 3, tier: 'calm' },
    smug:     { idx: 4, tier: 'smug' },
    mocking:  { idx: 5, tier: 'mock' },
    igniting: { idx: 6, tier: 'fire' },
    hellfire: { idx: 7, tier: 'inferno' },
  };

  let ctx = null;
  let currentState = 'idle';
  let animTimer = null;
  let demoTimer = null;

  function ensureStyles(spriteUrl) {
    if (document.getElementById('bj-dealer-style')) return;
    const style = document.createElement('style');
    style.id = 'bj-dealer-style';
    style.textContent = `
      #bj-dealer-widget {
        position: absolute;
        top: 88px;
        right: 38px;
        width: 96px;
        height: 96px;
        z-index: 14;
        pointer-events: none;
        user-select: none;
        transition: transform 0.25s cubic-bezier(0.2, 0.9, 0.25, 1), filter 0.3s ease;
      }
      #bj-dealer-widget .bj-d-ring {
        position: relative;
        width: 100%;
        height: 100%;
        border-radius: 50%;
        padding: 3px;
        box-sizing: border-box;
        background: linear-gradient(145deg, rgba(5, 217, 232, 0.55), rgba(16, 22, 34, 0.9));
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.75), 0 0 16px rgba(5, 217, 232, 0.22);
        transition: box-shadow 0.3s ease, background 0.3s ease;
      }
      #bj-dealer-widget .bj-d-disc {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        overflow: hidden;
        background-color: #0d1018;
        background-image: url("${spriteUrl}");
        background-repeat: no-repeat;
        background-size: 800% 100%;
        background-position: 42.857% 0%;
        transition: filter 0.25s ease;
      }

      /* Огненные языки и аура для igniting / hellfire */
      #bj-dealer-widget .bj-d-aura,
      #bj-dealer-widget .bj-d-embers {
        position: absolute;
        inset: -12px;
        border-radius: 50%;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.35s ease;
      }

      /* ===== СОСТОЯНИЯ ===== */
      #bj-dealer-widget[data-state="idle"] .bj-d-ring {
        animation: bj-d-breathe 3.6s ease-in-out infinite;
      }

      #bj-dealer-widget[data-state="nervous"] .bj-d-ring {
        background: linear-gradient(145deg, #05d9e8, #f5c542);
        box-shadow: 0 8px 22px rgba(0,0,0,0.75), 0 0 18px rgba(5, 217, 232, 0.4);
        animation: bj-d-nervous 1.1s ease-in-out infinite;
      }

      #bj-dealer-widget[data-state="beaten"] .bj-d-ring {
        background: linear-gradient(145deg, #00f59b, #0c4d35);
        box-shadow: 0 8px 24px rgba(0,0,0,0.8), 0 0 22px rgba(0, 245, 155, 0.42);
      }

      #bj-dealer-widget[data-state="wrecked"] .bj-d-ring {
        background: linear-gradient(145deg, #50fa7b, #05d9e8);
        box-shadow: 0 8px 26px rgba(0,0,0,0.85), 0 0 28px rgba(80, 250, 123, 0.58);
        transform: rotate(-5deg);
      }

      #bj-dealer-widget[data-state="smug"] .bj-d-ring {
        background: linear-gradient(145deg, #ff7b2a, #7d1a2e);
        box-shadow: 0 8px 24px rgba(0,0,0,0.8), 0 0 18px rgba(255, 90, 60, 0.35);
      }

      #bj-dealer-widget[data-state="mocking"] .bj-d-ring {
        background: linear-gradient(145deg, #ff2a55, #70081c);
        box-shadow: 0 8px 26px rgba(0,0,0,0.85), 0 0 26px rgba(255, 42, 85, 0.62);
        animation: bj-d-mock 0.55s ease-in-out infinite;
      }

      #bj-dealer-widget[data-state="igniting"] .bj-d-ring {
        background: linear-gradient(145deg, #ff6a00, #c40c24);
        box-shadow: 0 0 22px rgba(255, 90, 0, 0.72), 0 0 42px rgba(255, 25, 45, 0.45);
      }
      #bj-dealer-widget[data-state="igniting"] .bj-d-aura {
        opacity: 0.75;
        background: radial-gradient(circle, rgba(255, 95, 0, 0.38) 48%, rgba(255, 20, 40, 0.22) 66%, transparent 74%);
        animation: bj-d-fire-pulse 1.1s ease-in-out infinite;
      }

      #bj-dealer-widget[data-state="hellfire"] .bj-d-ring {
        background: conic-gradient(from 0deg, #ffea00, #ff5500, #ff0033, #ff9900, #ffea00);
        box-shadow:
          0 0 18px rgba(255, 210, 0, 0.85),
          0 0 38px rgba(255, 72, 0, 0.88),
          0 0 64px rgba(255, 0, 40, 0.68);
        animation: bj-d-inferno-pulse 0.65s ease-in-out infinite;
      }
      #bj-dealer-widget[data-state="hellfire"] .bj-d-aura {
        opacity: 1;
        inset: -18px;
        background:
          radial-gradient(circle at 50% 60%, rgba(255, 196, 0, 0.45) 38%, rgba(255, 60, 0, 0.48) 58%, rgba(190, 0, 30, 0.28) 70%, transparent 78%);
        filter: blur(4px);
        animation: bj-d-flame-flicker 0.38s ease-in-out infinite alternate;
      }
      #bj-dealer-widget[data-state="hellfire"] .bj-d-embers,
      #bj-dealer-widget[data-state="igniting"] .bj-d-embers {
        opacity: 1;
      }
      .bj-d-ember {
        position: absolute;
        bottom: 12%;
        width: 4px;
        height: 4px;
        border-radius: 50%;
        background: #ffd15c;
        box-shadow: 0 0 8px #ff5500, 0 0 12px #ff0033;
        opacity: 0;
        animation: bj-d-ember-rise var(--dur, 1.3s) linear var(--del, 0s) infinite;
        left: var(--x, 50%);
      }

      /* Ударные переходы */
      #bj-dealer-widget.bj-d-jolt { animation: bj-d-jolt 360ms ease-out; }
      #bj-dealer-widget.bj-d-ko-hit { animation: bj-d-ko-hit 460ms ease-out; }

      @keyframes bj-d-breathe {
        0%, 100% { transform: scale(1); }
        50%      { transform: scale(1.025); }
      }
      @keyframes bj-d-nervous {
        0%, 100% { transform: translate(0, 0); }
        25%      { transform: translate(-1.5px, 0.5px); }
        75%      { transform: translate(1.5px, -0.5px); }
      }
      @keyframes bj-d-mock {
        0%, 100% { transform: translateY(0) scale(1); }
        50%      { transform: translateY(-3px) scale(1.04); }
      }
      @keyframes bj-d-fire-pulse {
        0%, 100% { transform: scale(0.96); opacity: 0.65; }
        50%      { transform: scale(1.07); opacity: 0.95; }
      }
      @keyframes bj-d-inferno-pulse {
        0%, 100% { transform: scale(1); }
        50%      { transform: scale(1.05); }
      }
      @keyframes bj-d-flame-flicker {
        0%   { transform: scale(0.97) translateY(1px) rotate(-2deg); opacity: 0.85; }
        100% { transform: scale(1.10) translateY(-4px) rotate(2deg); opacity: 1; }
      }
      @keyframes bj-d-ember-rise {
        0%   { transform: translate(0, 0) scale(1); opacity: 0; }
        20%  { opacity: 1; }
        100% { transform: translate(var(--drift, 8px), -74px) scale(0.2); opacity: 0; }
      }
      @keyframes bj-d-jolt {
        0%   { transform: translate(0, 0) rotate(0deg); }
        25%  { transform: translate(7px, -4px) rotate(8deg); }
        55%  { transform: translate(-5px, 2px) rotate(-5deg); }
        100% { transform: translate(0, 0) rotate(0deg); }
      }
      @keyframes bj-d-ko-hit {
        0%   { transform: scale(1) rotate(0deg); }
        20%  { transform: translate(10px, -6px) scale(0.92) rotate(14deg); }
        50%  { transform: translate(-7px, 4px) scale(1.05) rotate(-10deg); }
        80%  { transform: translate(3px, -1px) rotate(4deg); }
        100% { transform: scale(1) rotate(0deg); }
      }
      @media screen and (max-width: 780px) {
        #bj-dealer-widget { width: 70px; height: 70px; top: 74px; right: 16px; }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureWidget() {
    let el = document.getElementById('bj-dealer-widget');
    if (el && el.isConnected) return el;

    const table = document.querySelector('.blackjack-wrap');
    if (!table) return null;

    el = document.createElement('div');
    el.id = 'bj-dealer-widget';
    el.dataset.state = currentState;

    const embers = Array.from({ length: 8 }, (_, i) => {
      const x = 14 + i * 10;
      const drift = (i % 2 === 0 ? 1 : -1) * (6 + (i % 3) * 5);
      const dur = (0.95 + (i % 4) * 0.25).toFixed(2);
      const del = (i * 0.17).toFixed(2);
      return `<span class="bj-d-ember" style="--x:${x}%;--drift:${drift}px;--dur:${dur}s;--del:${del}s"></span>`;
    }).join('');

    el.innerHTML = `
      <div class="bj-d-aura"></div>
      <div class="bj-d-ring">
        <div class="bj-d-disc"></div>
      </div>
      <div class="bj-d-embers">${embers}</div>
    `;
    table.appendChild(el);
    applyVisualState(currentState, false);
    return el;
  }

  function applyVisualState(stateName, withImpact = true) {
    const cfg = STATES[stateName] || STATES.idle;
    currentState = STATES[stateName] ? stateName : 'idle';

    const el = ensureWidget();
    if (!el) return;

    el.dataset.state = currentState;
    const disc = el.querySelector('.bj-d-disc');
    if (disc) {
      const pct = (cfg.idx / 7) * 100;
      disc.style.backgroundPosition = `${pct.toFixed(4)}% 0%`;
    }

    if (withImpact) {
      el.classList.remove('bj-d-jolt', 'bj-d-ko-hit');
      void el.offsetWidth;
      if (currentState === 'wrecked') el.classList.add('bj-d-ko-hit');
      else if (currentState === 'beaten') el.classList.add('bj-d-jolt');

      if (animTimer) clearTimeout(animTimer);
      animTimer = setTimeout(() => el.classList.remove('bj-d-jolt', 'bj-d-ko-hit'), 500);
    }
  }

  function syncFromState() {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;
    if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', false);
    else if (streak <= -4) applyVisualState('igniting', false);
    else if (streak <= -2) applyVisualState('smug', false);
    else if (streak >= 3) applyVisualState('wrecked', false);
    else if (streak >= 1) applyVisualState('beaten', false);
    else applyVisualState('idle', false);
  }

  function onRound({ pScore, pHandLen, doubled }) {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;
    // Если у игрока сильная угроза (20/21, 5 карт Чарли, дабл) — дилер потеет
    if (pScore === 21 || pScore === 20 || pHandLen >= 5 || doubled) {
      applyVisualState('nervous', false);
      return;
    }
    if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', false);
    else if (streak <= -4) applyVisualState('igniting', false);
    else if (streak <= -2) applyVisualState('smug', false);
    else applyVisualState('idle', false);
  }

  function onOutcome({ delta, isPlayerBj, isDealerBj, isCharlie, isSurrender, doubled, pScore, dScore, prevStreak, prevDeficit }) {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;

    if (isSurrender) {
      applyVisualState('smug', false);
      return;
    }
    if (delta > 0) {
      const heavyHit = isPlayerBj || isCharlie || streak >= 3 || (prevStreak <= -4 && deficit === 0) || (prevDeficit >= 1_000_000 && deficit === 0);
      applyVisualState(heavyHit ? 'wrecked' : 'beaten', true);
    } else if (delta === 0) {
      applyVisualState('nervous', false);
    } else {
      if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', true);
      else if (streak <= -4 || isDealerBj) applyVisualState('igniting', true);
      else if (streak <= -2 || doubled || (pScore === 20 && dScore === 21)) applyVisualState('mocking', true);
      else applyVisualState('smug', false);
    }
  }

  function mount(context) {
    ctx = context;
    const url = `${ctx.CFG.DEALER_SPRITE_URL}?v=1.7.0`;
    ensureStyles(url);

    // Ждём появления стола и восстанавливаем состояние после сброса D=0
    ensureWidget();
    setTimeout(() => { ensureWidget(); syncFromState(); }, 400);
    setTimeout(() => { ensureWidget(); syncFromState(); }, 1200);

    document.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'bj-reset-def') {
        setTimeout(() => applyVisualState('idle', false), 30);
      }
    });
  }

  // Тест из консоли: __BJ_SUITE__.dealer.test('hellfire') или __BJ_SUITE__.dealer.demo()
  function test(stateName = 'hellfire') {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    applyVisualState(stateName, true);
  }

  function demo() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    const order = ['wrecked', 'beaten', 'nervous', 'idle', 'smug', 'mocking', 'igniting', 'hellfire'];
    let i = 0;
    applyVisualState(order[i++], true);
    demoTimer = setInterval(() => {
      if (i >= order.length) { clearInterval(demoTimer); demoTimer = null; return; }
      applyVisualState(order[i++], true);
    }, 1500);
  }

  BJ.dealer = { mount, syncFromState, onRound, onOutcome, test, demo };
})(typeof window !== 'undefined' ? window : globalThis);