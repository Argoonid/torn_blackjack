(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  // 12 секторов: 6 красных (слив/тильт), 3 жёлтых (пуш/суррендер), 3 зелёных (вынос)
  // Зелёные намеренно стоят прямо перед красными (i+1 -> i при вращении по часовой) ради эффекта «подкрутки»
  const SECTORS = [
    { id: 'pidoras',  lines: ['ПИДОРАС'],             label: 'ПИДОРАС',         mood: 'bad',  color: '#8f0a24' },
    { id: 'syuda',    lines: ['СЮДА', 'БЛЯ!'],        label: 'СЮДА БЛЯ!',       mood: 'good', color: '#0d633d' },
    { id: 'push',     lines: ['ПУШ-', 'ХУЮШ'],        label: 'ПУШ-ХУЮШ',        mood: 'mid',  color: '#8a6208' },
    { id: 'gandon',   lines: ['ГАНДОН', 'УСАТЫЙ'],    label: 'ГАНДОН УСАТЫЙ',   mood: 'bad',  color: '#6b071b' },
    { id: 'vytashil', lines: ['ВЫТАЩИЛ!'],            label: 'ВЫТАЩИЛ!',        mood: 'good', color: '#117a4b' },
    { id: 'chmo',     lines: ['ЧМО', 'ЛЫСОЕ'],        label: 'ЧМО ЛЫСОЕ',       mood: 'bad',  color: '#a1102a' },
    { id: 'otkup',    lines: ['ОТКУПИЛСЯ'],           label: 'ОТКУПИЛСЯ',       mood: 'mid',  color: '#735006' },
    { id: 'casino',   lines: ['ЕБУЧЕЕ', 'КАЗИНО'],    label: 'ЕБУЧЕЕ КАЗИНО',   mood: 'bad',  color: '#7d0920' },
    { id: 'batya',    lines: ['БАТЯ', 'В ЗДАНИИ'],    label: 'БАТЯ В ЗДАНИИ',   mood: 'good', color: '#0a4f30' },
    { id: 'huynya',   lines: ['ХУЙНЯ', 'ТУПОРЫЛАЯ'],  label: 'ХУЙНЯ ТУПОРЫЛАЯ', mood: 'bad',  color: '#5c0617' },
    { id: 'svoi',     lines: ['ПРИ', 'СВОИХ'],        label: 'ПРИ СВОИХ',       mood: 'mid',  color: '#996f0b' },
    { id: 'rigged',   lines: ['ПОДКРУЧЕНО'],          label: 'ПОДКРУЧЕНО',      mood: 'bad',  color: '#910d26' },
  ];

  const PALETTE = {
    bad:  { accent: '#ff2a55', glow: 'rgba(255, 42, 85, 0.72)',  bg: 'rgba(28, 6, 14, 0.96)',  icon: '☠' },
    mid:  { accent: '#f5c542', glow: 'rgba(245, 197, 66, 0.65)', bg: 'rgba(26, 20, 6, 0.96)',  icon: '⚖' },
    good: { accent: '#00f59b', glow: 'rgba(0, 245, 155, 0.68)',  bg: 'rgba(6, 26, 18, 0.96)',  icon: '♠' },
  };

  const QUIPS = {
    bad:  ['Скрипт казино отработал', 'Очередной цирк от дилера', 'Матчасть вышла из чата', 'Усы снова победили'],
    mid:  ['Деньги остались при своих', 'Ни тебе, ни лысому', 'Тактический отскок', 'Холостой прогон'],
    good: ['Заноси кассу', 'Сломал скрипт', 'Чистое исполнение', 'Дилер в ахуе'],
  };

  let rafId = null;
  let hideTimer = null;
  let kickTimer = null;
  let wheelRotation = 0;
  let audioCtx = null;
  let lastPickedIdx = -1;

  function ensureStyles() {
    if (document.getElementById('bj-wheel-v2-style')) return;
    const style = document.createElement('style');
    style.id = 'bj-wheel-v2-style';
    style.textContent = `
      #bj-wheel-overlay {
        position: fixed; z-index: 99999; pointer-events: none;
        transform: translate(-50%, -18%) scale(0.76); opacity: 0;
        transition: opacity .22s ease, transform .26s cubic-bezier(0.2, 0.9, 0.25, 1);
      }
      #bj-wheel-overlay.active { opacity: 1; transform: translate(-50%, 0) scale(1); }
      .bj-wheel-box {
        position: relative; display: flex; flex-direction: column; align-items: center;
        filter: drop-shadow(0 0 22px var(--w-glow, rgba(255, 42, 85, 0.55)));
      }
      .bj-wheel-stage { position: relative; width: 268px; height: 268px; }
      #bj-wheel-rotor { display: block; width: 268px; height: 268px; will-change: transform; }
      #bj-wheel-pointer {
        position: absolute; top: -8px; left: 50%; z-index: 4;
        transform: translateX(-50%) rotate(0deg); transform-origin: 50% 6px;
        width: 24px; height: 28px; transition: transform 65ms ease-out;
        filter: drop-shadow(0 0 8px var(--w-accent, #05d9e8));
      }
      #bj-wheel-pointer.kick { transform: translateX(-50%) rotate(-24deg); }
      #bj-wheel-hub {
        position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
        width: 40px; height: 40px; border-radius: 50%; z-index: 3;
        background: radial-gradient(circle at 35% 35%, #23283d, #0b0e17 78%);
        border: 2px solid var(--w-accent, #05d9e8);
        box-shadow: 0 0 14px var(--w-glow, rgba(5, 217, 232, 0.5)), inset 0 0 8px rgba(0,0,0,0.85);
        display: flex; align-items: center; justify-content: center;
        color: var(--w-accent, #05d9e8); font-size: 16px; font-weight: 900;
      }
      #bj-wheel-fx { position: absolute; inset: 0; pointer-events: none; overflow: visible; z-index: 5; }
      .bj-spark {
        position: absolute; top: 50%; left: 50%; width: 7px; height: 7px; border-radius: 2px;
        animation: bj-spark-fly 720ms cubic-bezier(0.1, 0.85, 0.25, 1) forwards;
      }
      @keyframes bj-spark-fly {
        0%   { opacity: 1; transform: translate(-50%, -50%) scale(1.2) rotate(0deg); }
        100% { opacity: 0; transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(0.2) rotate(var(--rot)); }
      }
      @keyframes bj-wheel-shake {
        0%, 100% { transform: translate(0, 0); }
        20%      { transform: translate(-6px, 3px) rotate(-1.5deg); }
        40%      { transform: translate(6px, -3px) rotate(1.5deg); }
        60%      { transform: translate(-4px, -2px) rotate(-1deg); }
        80%      { transform: translate(4px, 2px) rotate(1deg); }
      }
      .bj-wheel-stage.bj-shake { animation: bj-wheel-shake 340ms ease-in-out; }
      @keyframes bj-wheel-pop {
        0%   { transform: scale(1); }
        40%  { transform: scale(1.06); }
        100% { transform: scale(1); }
      }
      .bj-wheel-stage.bj-pop { animation: bj-wheel-pop 380ms ease-out; }
      .bj-led { animation: bj-led-blink 0.6s linear infinite; }
      .bj-led:nth-child(even) { animation-delay: 0.3s; }
      @keyframes bj-led-blink { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
      #bj-wheel-banner {
        margin-top: 8px; padding: 6px 14px; border-radius: 8px; text-align: center;
        background: var(--w-bg, rgba(10,12,20,0.95));
        color: var(--w-accent, #ff2a55);
        border: 1.5px solid var(--w-accent, #ff2a55);
        box-shadow: 0 6px 24px rgba(0,0,0,0.75), 0 0 18px var(--w-glow, rgba(255,42,85,0.45));
        opacity: 0; transform: translateY(-6px) scale(0.92);
        transition: opacity .2s ease, transform .22s cubic-bezier(0.2, 0.9, 0.25, 1);
        white-space: nowrap;
      }
      #bj-wheel-banner.show { opacity: 1; transform: translateY(0) scale(1); }
      #bj-wheel-banner .w-main { font-weight: 900; font-size: 14px; letter-spacing: 0.6px; }
      #bj-wheel-banner .w-sub  { font-weight: 600; font-size: 11px; color: #dbe4f3; opacity: 0.88; margin-top: 2px; }
    `;
    document.head.appendChild(style);
  }

  function playTick(speedNorm) {
    try {
      if (document.getElementById('bj-mute-chk')?.checked) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});

      const t = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 + speedNorm * 420, t);
      osc.frequency.exponentialRampToValueAtTime(140, t + 0.026);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.028);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.03);
    } catch {}
  }

  function kickPointer() {
    const ptr = document.getElementById('bj-wheel-pointer');
    if (!ptr) return;
    ptr.classList.add('kick');
    if (kickTimer) clearTimeout(kickTimer);
    kickTimer = setTimeout(() => ptr.classList.remove('kick'), 65);
  }

  function spawnSparks(mood) {
    const fx = document.getElementById('bj-wheel-fx');
    if (!fx) return;
    fx.innerHTML = '';
    const colors = mood === 'good'
      ? ['#00f59b', '#05d9e8', '#ffffff', '#7dffcc']
      : mood === 'mid'
        ? ['#f5c542', '#ffe082', '#ffffff']
        : ['#ff2a55', '#ff6b81', '#8f0a24'];
    const count = mood === 'good' ? 22 : 12;
    for (let i = 0; i < count; i++) {
      const sp = document.createElement('span');
      sp.className = 'bj-spark';
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 75 + Math.random() * 75;
      sp.style.background = colors[i % colors.length];
      sp.style.boxShadow = `0 0 8px ${colors[i % colors.length]}`;
      sp.style.setProperty('--dx', `${(Math.cos(ang) * dist).toFixed(1)}px`);
      sp.style.setProperty('--dy', `${(Math.sin(ang) * dist).toFixed(1)}px`);
      sp.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 360)}deg`);
      fx.appendChild(sp);
    }
  }

  function buildSvg() {
    ensureStyles();
    const cx = 134, cy = 134, r = 118, n = SECTORS.length, step = (2 * Math.PI) / n;
    let paths = '', pegs = '', leds = '';

    for (let i = 0; i < n; i++) {
      const s = SECTORS[i];
      const a0 = i * step - Math.PI / 2;
      const a1 = (i + 1) * step - Math.PI / 2;
      const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
      const mid = (a0 + a1) / 2;
      const tx = cx + (r * 0.63) * Math.cos(mid);
      const ty = cy + (r * 0.63) * Math.sin(mid);
      const deg = (mid * 180) / Math.PI;
      const strokeCol = PALETTE[s.mood].accent;

      const textInner = s.lines.length === 2
        ? `<tspan x="${tx.toFixed(1)}" dy="-4.2">${s.lines[0]}</tspan><tspan x="${tx.toFixed(1)}" dy="9.8">${s.lines[1]}</tspan>`
        : `<tspan x="${tx.toFixed(1)}" dy="0.5">${s.lines[0]}</tspan>`;

      paths += `<path d="M${cx},${cy} L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0,1 ${x1.toFixed(1)},${y1.toFixed(1)} Z" fill="${s.color}" stroke="#0b0e17" stroke-width="1.6"/>`
        + `<path d="M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0,1 ${x1.toFixed(1)},${y1.toFixed(1)}" fill="none" stroke="${strokeCol}" stroke-width="2.4" stroke-opacity="0.88"/>`
        + `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#f8fbff" font-size="8.6" font-weight="800" font-family="'Segoe UI',system-ui,sans-serif" letter-spacing="0.3" text-anchor="middle" dominant-baseline="middle" transform="rotate(${deg.toFixed(1)},${tx.toFixed(1)},${ty.toFixed(1)})">${textInner}</text>`;

      // Штифт на границе каждого сектора
      const px = cx + (r - 2) * Math.cos(a0), py = cy + (r - 2) * Math.sin(a0);
      pegs += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.7" fill="#e6f7ff" stroke="#090c14" stroke-width="1"/>`;

      // Неоновые диоды на внешнем ободе
      const lx = cx + (r + 9) * Math.cos(mid), ly = cy + (r + 9) * Math.sin(mid);
      leds += `<circle class="bj-led" cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.4" fill="${strokeCol}"/>`;
    }

    return `
      <div id="bj-wheel-overlay">
        <div class="bj-wheel-box">
          <div class="bj-wheel-stage" id="bj-wheel-stage">
            <svg id="bj-wheel-pointer" viewBox="0 0 24 28">
              <polygon points="12,26 2,4 12,8 22,4" fill="var(--w-accent, #05d9e8)" stroke="#090c14" stroke-width="1.5"/>
            </svg>
            <svg id="bj-wheel-rotor" viewBox="0 0 268 268">
              <circle cx="${cx}" cy="${cy}" r="${r + 14}" fill="#0c0f1a" stroke="#242b44" stroke-width="2"/>
              ${leds}
              ${paths}
              ${pegs}
            </svg>
            <div id="bj-wheel-hub">♠</div>
            <div id="bj-wheel-fx"></div>
          </div>
          <div id="bj-wheel-banner"></div>
        </div>
      </div>`;
  }

  function resolveSectorIndex(sectorLabel, subtitle = '') {
    const raw = String(sectorLabel || '').trim().toUpperCase();
    const sub = String(subtitle || '').trim().toUpperCase();

    // 1. Точное совпадение с новым сектором (если запрошен напрямую)
    const exact = SECTORS.findIndex((s) => s.label === raw || s.id.toUpperCase() === raw);
    if (exact !== -1) return exact;

    // 2. Определяем настроение по старым/общим тегам или подписи
    let mood = 'bad';
    if (raw === 'GOOD' || raw === 'WIN' || /ВЫТАЩИЛ|СЮДА|БАТЯ|ПОБЕД|BJ!|CHARLIE/.test(raw)) {
      mood = 'good';
    } else if (raw === 'MID' || raw === 'PUSH' || raw === 'SURR' || /ПУШ|ОТКУП|SURR|НИЧЬ|СПЛИТ 1-1/.test(raw + ' ' + sub)) {
      mood = 'mid';
    }

    const pool = SECTORS.map((s, i) => ({ s, i })).filter((x) => x.s.mood === mood);
    const filtered = pool.length > 1 ? pool.filter((x) => x.i !== lastPickedIdx) : pool;
    const pick = filtered[Math.floor(Math.random() * filtered.length)] || pool[0];
    return pick.i;
  }

  function stopAnim() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  }

  function hide() {
    stopAnim();
    document.getElementById('bj-wheel-overlay')?.classList.remove('active');
  }

  function trigger(sectorLabel, subtitle = '', onStopCallback) {
    try {
      ensureStyles();
      stopAnim();

      const idx = resolveSectorIndex(sectorLabel, subtitle);
      lastPickedIdx = idx;
      const sector = SECTORS[idx];
      const pal = PALETTE[sector.mood];

      const el = document.getElementById('bj-wheel-overlay');
      const rotor = document.getElementById('bj-wheel-rotor');
      const stage = document.getElementById('bj-wheel-stage');
      const hub = document.getElementById('bj-wheel-hub');
      const banner = document.getElementById('bj-wheel-banner');
      const fx = document.getElementById('bj-wheel-fx');
      if (!el || !rotor || !banner) { onStopCallback?.(); return; }

      el.style.setProperty('--w-accent', pal.accent);
      el.style.setProperty('--w-glow', pal.glow);
      el.style.setProperty('--w-bg', pal.bg);
      if (hub) hub.textContent = pal.icon;
      if (fx) fx.innerHTML = '';
      stage?.classList.remove('bj-shake', 'bj-pop');

      const anchor = document.querySelector('.blackjack-wrap') || document.body;
      const rect = anchor.getBoundingClientRect();
      el.style.left = `${Math.max(150, Math.min(window.innerWidth - 150, rect.left + rect.width / 2))}px`;
      el.style.top = `${Math.max(84, Math.min(window.innerHeight - 330, rect.top + 26))}px`;

      const sliceDeg = 360 / SECTORS.length;
      const prevSector = SECTORS[(idx + 1) % SECTORS.length];
      // При плохом исходе рядом с зелёным сектором в 40% случаев делаем «подкрутку» — едва переваливаем за штифт
      const isNearMiss = sector.mood === 'bad' && prevSector.mood === 'good' && Math.random() < 0.4;
      const jitter = isNearMiss
        ? sliceDeg * (0.37 + Math.random() * 0.06)
        : (Math.random() - 0.5) * (sliceDeg * 0.62);

      const sectorCenter = idx * sliceDeg + sliceDeg / 2;
      const targetAngleUnderTop = (sectorCenter + jitter + 360) % 360;
      const targetMod = (360 - targetAngleUnderTop) % 360;
      const startRot = wheelRotation;
      const currentMod = ((startRot % 360) + 360) % 360;
      const extraTurns = isNearMiss ? 1440 : 1080;
      const deltaRot = extraTurns + ((targetMod - currentMod + 360) % 360);
      const endRot = startRot + deltaRot;
      const duration = isNearMiss ? 1850 : 1400;

      banner.innerHTML = '';
      banner.classList.remove('show');
      el.classList.add('active');

      const t0 = performance.now();
      let lastPegIdx = Math.floor(startRot / sliceDeg);

      const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);

      const frame = (now) => {
        const p = Math.min(1, (now - t0) / duration);
        const eased = easeOutQuint(p);
        const curRot = startRot + deltaRot * eased;
        wheelRotation = curRot;
        rotor.style.transform = `rotate(${curRot.toFixed(2)}deg)`;

        const pegIdx = Math.floor(curRot / sliceDeg);
        if (pegIdx !== lastPegIdx) {
          lastPegIdx = pegIdx;
          kickPointer();
          playTick(1 - p);
        }

        if (p < 1) {
          rafId = requestAnimationFrame(frame);
        } else {
          rafId = null;
          const quipPool = QUIPS[sector.mood];
          const quip = isNearMiss
            ? 'Почти зелёный… но нет'
            : (subtitle || quipPool[Math.floor(Math.random() * quipPool.length)]);

          banner.innerHTML = `<div class="w-main">${sector.label}</div><div class="w-sub">${quip}</div>`;
          banner.classList.add('show');
          spawnSparks(sector.mood);
          stage?.classList.add(sector.mood === 'bad' ? 'bj-shake' : 'bj-pop');
          onStopCallback?.();

          hideTimer = setTimeout(() => el.classList.remove('active'), 2300);
        }
      };

      rafId = requestAnimationFrame(frame);
    } catch {
      onStopCallback?.();
    }
  }

  // Удобный тест из консоли DevTools: __BJ_SUITE__.wheel.test('bad' | 'good' | 'mid')
  function test(mood = 'bad') {
    const map = { bad: 'BAD', good: 'GOOD', mid: 'MID' };
    trigger(map[mood] || mood, `Тест (${mood})`);
  }

  BJ.wheel = { buildSvg, hide, trigger, test };
})(typeof window !== 'undefined' ? window : globalThis);