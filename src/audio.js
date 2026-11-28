(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  const audioBags = {};
  const lastFiredAt = {};
  const activeVoices = [];
  let ctx = null;

  function init(context) { ctx = context; }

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

  function stopAll() {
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
    const base = String(ctx.state.sfxConfig.baseUrl || '').replace(/\/+$/, '');
    return `${base}/${name.replace(/^\/+/, '')}`;
  }

  function fireEvent(eventTag, subtitle = '') {
    try {
      const { state, CFG } = ctx;
      const evCfg = state.sfxConfig.events?.[eventTag];
      if (!evCfg) return false;

      const now = Date.now();
      const cdMs = (Number(evCfg.cooldown) || 0) * 1000;
      if (cdMs > 0 && lastFiredAt[eventTag] && now - lastFiredAt[eventTag] < cdMs) return false;
      if (Math.random() > (evCfg.chance ?? 1.0)) return false;

      lastFiredAt[eventTag] = now;
      state.lastEventLabel = evCfg.label || eventTag;

      const playNow = () => {
        if (state.sfxMuted) return;
        const url = pickSoundFile(eventTag, evCfg.files);
        if (!url) return;

        const prio = Number(evCfg.priority) || 10;
        if (!state.allowOverlap) {
          if (activeVoices.length > 0) {
            if (prio < Math.max(...activeVoices.map((v) => v.priority))) return;
            stopAll();
          }
        } else if (activeVoices.length >= CFG.MAX_SIMULTANEOUS_VOICES) {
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
        voice.stopTimer = setTimeout(() => {
          const steps = 6, startVol = audio.volume;
          let step = 0;
          voice.fadeInterval = setInterval(() => {
            step++;
            audio.volume = Math.max(0, startVol * (1 - step / steps));
            if (step >= steps) stopVoice(voice);
          }, fadeMs / steps);
        }, Math.max(300, maxMs - fadeMs));

        audio.play().catch(() => stopVoice(voice));
      };

      if (evCfg.wheel && BJ.wheel) {
        BJ.wheel.trigger(evCfg.wheelSector || 'УСАТЫЙ ПИДОРАС', subtitle || evCfg.label, playNow);
      } else {
        playNow();
      }
      return true;
    } catch { return false; }
  }

  function fireBest(candidates) {
    const ranked = candidates
      .filter(Boolean)
      .map((c) => ({ ...c, prio: ctx.state.sfxConfig.events?.[c.tag]?.priority ?? 0 }))
      .sort((a, b) => b.prio - a.prio);
    for (const c of ranked) {
      if (fireEvent(c.tag, c.sub)) return c.tag;
    }
    return ranked[0]?.tag || 'plain';
  }

  BJ.audio = { init, stopAll, fireEvent, fireBest };
})(typeof window !== 'undefined' ? window : globalThis);