(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  const STATES = {
    wrecked:  { idx: 0, sfx: 'ko' },
    beaten:   { idx: 1, sfx: 'thud' },
    nervous:  { idx: 2, sfx: 'sigh' },
    idle:     { idx: 3, sfx: null },
    smug:     { idx: 4, sfx: 'smirk' },
    mocking:  { idx: 5, sfx: 'smirk' },
    igniting: { idx: 6, sfx: 'whoosh' },
    hellfire: { idx: 7, sfx: 'whoosh' },
  };

  let ctx = null;
  let currentState = 'idle';
  let animTimer = null;
  let demoTimer = null;
  let pokeRevertTimer = null;
  let pokeCount = 0;
  let lastPokeAt = 0;
  let lastSfxAt = 0;
  let audioCtx = null;
  let noiseBuf = null;

  function getAudio() {
    if (document.getElementById('bj-mute-chk')?.checked || ctx?.state?.sfxMuted) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (!noiseBuf) {
      const len = Math.floor(audioCtx.sampleRate * 0.6);
      noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    }
    return audioCtx;
  }

  function playMicroSfx(kind) {
    if (!kind) return;
    const nowMs = Date.now();
    if (kind !== 'poke' && nowMs - lastSfxAt < 320) return;
    lastSfxAt = nowMs;

    try {
      const ac = getAudio();
      if (!ac) return;
      const t = ac.currentTime;

      const softThud = (startAt, peakGain = 0.09, startFreq = 145) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(startFreq, startAt);
        osc.frequency.exponentialRampToValueAtTime(42, startAt + 0.11);
        g.gain.setValueAtTime(0.001, startAt);
        g.gain.linearRampToValueAtTime(peakGain, startAt + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, startAt + 0.13);
        osc.connect(g); g.connect(ac.destination);
        osc.start(startAt); osc.stop(startAt + 0.14);
      };

      if (kind === 'thud' || kind === 'poke') {
        softThud(t, kind === 'poke' ? 0.075 : 0.095, kind === 'poke' ? 175 : 145);
      } else if (kind === 'ko') {
        softThud(t, 0.10, 150);
        softThud(t + 0.11, 0.08, 115);
        // Тихий приглушённый отзвук «звёздочек»
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(640, t + 0.14);
        osc.frequency.exponentialRampToValueAtTime(420, t + 0.34);
        g.gain.setValueAtTime(0.022, t + 0.14);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.35);
        osc.connect(g); g.connect(ac.destination);
        osc.start(t + 0.14); osc.stop(t + 0.36);
      } else if (kind === 'sigh') {
        // Тихий мягкий выдох
        const src = ac.createBufferSource();
        src.buffer = noiseBuf;
        const flt = ac.createBiquadFilter();
        flt.type = 'bandpass';
        flt.Q.setValueAtTime(2.4, t);
        flt.frequency.setValueAtTime(540, t);
        flt.frequency.exponentialRampToValueAtTime(240, t + 0.36);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.055, t + 0.07);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.38);
        src.connect(flt); flt.connect(g); g.connect(ac.destination);
        src.start(t); src.stop(t + 0.40);
      } else if (kind === 'smirk') {
        // Сухой двойной щелчок фишкой
        [0, 0.065].forEach((off, i) => {
          const osc = ac.createOscillator();
          const g = ac.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(i === 0 ? 680 : 880, t + off);
          osc.frequency.exponentialRampToValueAtTime(260, t + off + 0.032);
          g.gain.setValueAtTime(0.036, t + off);
          g.gain.exponentialRampToValueAtTime(0.0008, t + off + 0.036);
          osc.connect(g); g.connect(ac.destination);
          osc.start(t + off); osc.stop(t + off + 0.04);
        });
      } else if (kind === 'whoosh') {
        // Мягкое низкое вспыхивание огня
        const src = ac.createBufferSource();
        src.buffer = noiseBuf;
        const flt = ac.createBiquadFilter();
        flt.type = 'bandpass';
        flt.Q.setValueAtTime(1.5, t);
        flt.frequency.setValueAtTime(160, t);
        flt.frequency.exponentialRampToValueAtTime(420, t + 0.16);
        flt.frequency.exponentialRampToValueAtTime(120, t + 0.45);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.068, t + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.48);
        src.connect(flt); flt.connect(g); g.connect(ac.destination);
        src.start(t); src.stop(t + 0.50);
      }
    } catch {}
  }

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
        pointer-events: auto;
        cursor: pointer;
        user-select: none;
        transition: transform 0.22s cubic-bezier(0.2, 0.9, 0.25, 1), filter 0.3s ease;
      }
      #bj-dealer-widget:hover { transform: scale(1.045) rotate(-1.5deg); }
      #bj-dealer-widget:active { transform: scale(0.95) rotate(3deg); }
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
      #bj-dealer-widget .bj-d-aura,
      #bj-dealer-widget .bj-d-embers {
        position: absolute;
        inset: -12px;
        border-radius: 50%;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.35s ease;
      }
      /* Капля пота на нервном состоянии */
      #bj-dealer-widget .bj-d-sweat {
        position: absolute;
        top: 14px;
        right: 10px;
        width: 6px;
        height: 9px;
        border-radius: 50% 50% 50% 50% / 65% 65% 35% 35%;
        background: #8df5ff;
        box-shadow: 0 0 6px #05d9e8;
        opacity: 0;
        pointer-events: none;
      }
      #bj-dealer-widget[data-state="nervous"] .bj-d-sweat {
        animation: bj-d-sweat-drop 1.45s ease-in infinite;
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

      #bj-dealer-widget.bj-d-jolt { animation: bj-d-jolt 360ms ease-out; }
      #bj-dealer-widget.bj-d-ko-hit { animation: bj-d-ko-hit 460ms ease-out; }

      @keyframes bj-d-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.025); } }
      @keyframes bj-d-nervous { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(-1.5px, 0.5px); } 75% { transform: translate(1.5px, -0.5px); } }
      @keyframes bj-d-mock { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(1.04); } }
      @keyframes bj-d-fire-pulse { 0%, 100% { transform: scale(0.96); opacity: 0.65; } 50% { transform: scale(1.07); opacity: 0.95; } }
      @keyframes bj-d-inferno-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
      @keyframes bj-d-flame-flicker {
        0%   { transform: scale(0.97) translateY(1px) rotate(-2deg); opacity: 0.85; }
        100% { transform: scale(1.10) translateY(-4px) rotate(2deg); opacity: 1; }
      }
      @keyframes bj-d-ember-rise {
        0%   { transform: translate(0, 0) scale(1); opacity: 0; }
        20%  { opacity: 1; }
        100% { transform: translate(var(--drift, 8px), -74px) scale(0.2); opacity: 0; }
      }
      @keyframes bj-d-sweat-drop {
        0%   { transform: translateY(0) scale(0.6); opacity: 0; }
        20%  { opacity: 0.9; }
        100% { transform: translateY(24px) scale(0.95); opacity: 0; }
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

  function triggerImpactAnim(el, heavy = false) {
    el.classList.remove('bj-d-jolt', 'bj-d-ko-hit');
    void el.offsetWidth;
    el.classList.add(heavy ? 'bj-d-ko-hit' : 'bj-d-jolt');
    if (animTimer) clearTimeout(animTimer);
    animTimer = setTimeout(() => el.classList.remove('bj-d-jolt', 'bj-d-ko-hit'), 500);
  }

  function handlePoke() {
    const el = ensureWidget();
    if (!el) return;
    const now = Date.now();
    pokeCount = now - lastPokeAt < 1400 ? pokeCount + 1 : 1;
    lastPokeAt = now;

    if (pokeCount >= 4) {
      pokeCount = 0;
      const saved = currentState;
      applyVisualState('wrecked', true, true);
      if (pokeRevertTimer) clearTimeout(pokeRevertTimer);
      pokeRevertTimer = setTimeout(() => applyVisualState(saved, false, false), 1200);
    } else {
      playMicroSfx('poke');
      triggerImpactAnim(el, false);
    }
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
      <span class="bj-d-sweat"></span>
      <div class="bj-d-embers">${embers}</div>
    `;
    el.addEventListener('click', handlePoke);
    table.appendChild(el);
    applyVisualState(currentState, false, false);
    return el;
  }

  function applyVisualState(stateName, withImpact = true, withSfx = false) {
    const cfg = STATES[stateName] || STATES.idle;
    const prev = currentState;
    currentState = STATES[stateName] ? stateName : 'idle';

    const el = ensureWidget();
    if (!el) return;

    el.dataset.state = currentState;
    const disc = el.querySelector('.bj-d-disc');
    if (disc) {
      const pct = (cfg.idx / 7) * 100;
      disc.style.backgroundPosition = `${pct.toFixed(4)}% 0%`;
    }

    if (withSfx && cfg.sfx) {
      // Не дёргаем whoosh повторно, если он уже горит
      if (!(cfg.sfx === 'whoosh' && (prev === 'igniting' || prev === 'hellfire') && prev === currentState)) {
        playMicroSfx(cfg.sfx);
      }
    }

    if (withImpact) {
      if (currentState === 'wrecked') triggerImpactAnim(el, true);
      else if (currentState === 'beaten') triggerImpactAnim(el, false);
    }
  }

  function syncFromState() {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;
    if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', false, false);
    else if (streak <= -4) applyVisualState('igniting', false, false);
    else if (streak <= -2) applyVisualState('smug', false, false);
    else if (streak >= 3) applyVisualState('wrecked', false, false);
    else if (streak >= 1) applyVisualState('beaten', false, false);
    else applyVisualState('idle', false, false);
  }

  function onRound({ pScore, pHandLen, doubled }) {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;
    if (pScore === 21 || pScore === 20 || pHandLen >= 5 || doubled) {
      applyVisualState('nervous', false, currentState !== 'nervous');
      return;
    }
    if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', false, false);
    else if (streak <= -4) applyVisualState('igniting', false, false);
    else if (streak <= -2) applyVisualState('smug', false, false);
    else applyVisualState('idle', false, false);
  }

  function onOutcome({ delta, isPlayerBj, isDealerBj, isCharlie, isSurrender, doubled, pScore, dScore, prevStreak, prevDeficit }) {
    if (!ctx) return;
    const { streak, deficit } = ctx.state;

    if (isSurrender) {
      applyVisualState('smug', false, true);
      return;
    }
    if (delta > 0) {
      const heavyHit = isPlayerBj || isCharlie || streak >= 3 || (prevStreak <= -4 && deficit === 0) || (prevDeficit >= 1_000_000 && deficit === 0);
      applyVisualState(heavyHit ? 'wrecked' : 'beaten', true, true);
    } else if (delta === 0) {
      applyVisualState('nervous', false, true);
    } else {
      if (streak <= -6 || deficit >= 10_000_000) applyVisualState('hellfire', true, true);
      else if (streak <= -4 || isDealerBj) applyVisualState('igniting', true, true);
      else if (streak <= -2 || doubled || (pScore === 20 && dScore === 21)) applyVisualState('mocking', true, true);
      else applyVisualState('smug', false, true);
    }
  }

  function mount(context) {
    ctx = context;
    const url = `${ctx.CFG.DEALER_SPRITE_URL}?v=1.7.0`;
    ensureStyles(url);

    ensureWidget();
    setTimeout(() => { ensureWidget(); syncFromState(); }, 400);
    setTimeout(() => { ensureWidget(); syncFromState(); }, 1200);

    document.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'bj-reset-def') {
        setTimeout(() => applyVisualState('idle', false, false), 30);
      }
    });
  }

  function test(stateName = 'hellfire') {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    applyVisualState(stateName, true, true);
  }

  function demo() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
    const order = ['wrecked', 'beaten', 'nervous', 'idle', 'smug', 'mocking', 'igniting', 'hellfire'];
    let i = 0;
    applyVisualState(order[i++], true, true);
    demoTimer = setInterval(() => {
      if (i >= order.length) { clearInterval(demoTimer); demoTimer = null; return; }
      applyVisualState(order[i++], true, true);
    }, 1500);
  }

  BJ.dealer = { mount, syncFromState, onRound, onOutcome, test, demo };
})(typeof window !== 'undefined' ? window : globalThis);