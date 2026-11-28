(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  const SECTORS = [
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

  function buildSvg() {
    const n = SECTORS.length, step = (2 * Math.PI) / n, r = 105;
    let paths = '';
    for (let i = 0; i < n; i++) {
      const a0 = i * step - Math.PI / 2, a1 = (i + 1) * step - Math.PI / 2;
      const x0 = 110 + r * Math.cos(a0), y0 = 110 + r * Math.sin(a0);
      const x1 = 110 + r * Math.cos(a1), y1 = 110 + r * Math.sin(a1);
      const mid = (a0 + a1) / 2;
      const tx = 110 + (r * 0.62) * Math.cos(mid), ty = 110 + (r * 0.62) * Math.sin(mid);
      const deg = (mid * 180) / Math.PI;
      paths += `<path d="M110,110 L${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0,1 ${x1.toFixed(1)},${y1.toFixed(1)} Z" fill="${SECTORS[i].color}" stroke="#ff2a6d" stroke-width="1.2"/>`
        + `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#fff" font-size="8.5" font-weight="700" text-anchor="middle" dominant-baseline="middle" transform="rotate(${deg.toFixed(1)},${tx.toFixed(1)},${ty.toFixed(1)})">${SECTORS[i].label}</text>`;
    }
    return `<div id="bj-wheel-overlay"><div class="bj-wheel-box"><svg id="bj-wheel-rotor" viewBox="0 0 220 220" width="220" height="220">${paths}<circle cx="110" cy="110" r="14" fill="#0d0f18" stroke="#05d9e8" stroke-width="2"/></svg><div class="bj-wheel-arrow">▼</div><div id="bj-wheel-banner"></div></div></div>`;
  }

  function hide() {
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = null; }
    document.getElementById('bj-wheel-overlay')?.classList.remove('active');
  }

  function trigger(sectorLabel, subtitle, onStopCallback) {
    try {
      let idx = SECTORS.findIndex((s) => s.label === sectorLabel);
      if (idx === -1) idx = 0;

      const el = document.getElementById('bj-wheel-overlay');
      const rotor = document.getElementById('bj-wheel-rotor');
      const banner = document.getElementById('bj-wheel-banner');
      if (!el || !rotor || !banner) { onStopCallback?.(); return; }

      const anchor = document.querySelector('.blackjack-wrap') || document.body;
      const rect = anchor.getBoundingClientRect();
      el.style.left = `${Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2))}px`;
      el.style.top = `${Math.max(110, Math.min(window.innerHeight - 160, rect.top + 38))}px`;

      const sliceDeg = 360 / SECTORS.length;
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
        banner.textContent = subtitle ? `${SECTORS[idx].label} · ${subtitle}` : SECTORS[idx].label;
        banner.classList.add('show');
        onStopCallback?.();
        wheelTimer = setTimeout(() => el.classList.remove('active'), 1900);
      }, 1150);
    } catch {}
  }

  BJ.wheel = { buildSvg, hide, trigger };
})(typeof window !== 'undefined' ? window : globalThis);