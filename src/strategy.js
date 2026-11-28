(function (root) {
  'use strict';
  const BJ = (root.__BJ_SUITE__ = root.__BJ_SUITE__ || {});

  function parseCardRank(cardStr) {
    const r = String(cardStr || '').split('-')[1];
    if (r === 'A') return 11;
    if (['K', 'Q', 'J', '10'].includes(r)) return 10;
    return parseInt(r, 10) || 0;
  }

  function roundNiceBet(val) {
    if (val >= 100_000) return Math.floor(val / 5_000) * 5_000;
    if (val >= 10_000) return Math.floor(val / 1_000) * 1_000;
    if (val >= 1_000) return Math.floor(val / 100) * 100;
    if (val >= 100) return Math.floor(val / 10) * 10;
    return Math.max(10, Math.floor(val));
  }

  function getProgressionStep(state) {
    if (state.deficit <= 0 || state.baseBet <= 0 || state.deficit < state.baseBet) return 1;
    return Math.max(2, Math.ceil(Math.log2(state.deficit / state.baseBet)) + 2);
  }

  function computeOptimalMove(db, state, CFG) {
    const acts = new Set(db.availableActions || []);
    const pHand = db.player?.hand || [];
    const pScore = db.player?.score || 0;
    const isSoft = db.player?.score !== db.player?.lowestScore;
    const dScore = db.dealer?.score || 0;
    const highStep = getProgressionStep(state) >= CFG.HIGH_STEP_THRESHOLD;

    if (pHand.length === 0 || dScore === 0) return { step: null, text: 'Ожидание', type: 'neutral' };
    if (acts.has('insurance') && acts.size <= 2) return { step: 'avoid_insurance', text: 'БЕЗ СТРАХОВКИ', type: 'warn' };

    if (pHand.length === 5) {
      if (pScore <= 15) return { step: 'hit', text: 'HIT (6-Card Charlie!)', type: 'good' };
      if (pScore === 16) return (dScore >= 4 && dScore <= 6) ? { step: 'stand', text: 'STAND', type: 'neutral' } : { step: 'hit', text: 'HIT (6CC)', type: 'good' };
      if (pScore === 17) return (dScore >= 9) ? { step: 'hit', text: 'HIT (6CC vs 9/10/A)', type: 'good' } : { step: 'stand', text: 'STAND', type: 'neutral' };
      return { step: 'stand', text: 'STAND', type: 'good' };
    }

    if (acts.has('surrender') && !isSoft) {
      if (dScore === 11 && pScore >= 12 && pScore <= 17) return { step: 'surrender', text: 'SURRENDER (Early vs A)', type: 'surr' };
      if (dScore === 10 && pScore >= 14 && pScore <= 16) return { step: 'surrender', text: 'SURRENDER (Early vs 10)', type: 'surr' };
      if (dScore === 9 && pScore === 16) {
        const isPair8 = pHand.length === 2 && parseCardRank(pHand[0]) === 8 && parseCardRank(pHand[1]) === 8;
        if (!isPair8 || highStep) return { step: 'surrender', text: 'SURRENDER (16 vs 9)', type: 'surr' };
      }
    }

    if (acts.has('split') && pHand.length === 2) {
      const r1 = parseCardRank(pHand[0]);
      if (r1 === 11) return { step: 'split', text: 'SPLIT (Тузы всегда)', type: 'good' };
      if (!highStep) {
        if (r1 === 8 && dScore <= 9) return { step: 'split', text: 'SPLIT (8,8)', type: 'good' };
        if (r1 === 9 && ![7, 10, 11].includes(dScore)) return { step: 'split', text: 'SPLIT (9,9)', type: 'good' };
        if ((r1 === 2 || r1 === 3 || r1 === 7) && dScore <= 7) return { step: 'split', text: `SPLIT (${r1},${r1})`, type: 'good' };
        if (r1 === 6 && dScore <= 6) return { step: 'split', text: 'SPLIT (6,6)', type: 'good' };
        if (r1 === 4 && (dScore === 5 || dScore === 6)) return { step: 'split', text: 'SPLIT (4,4)', type: 'good' };
      } else if (r1 === 9 && dScore <= 6) {
        return { step: 'stand', text: 'STAND (шаг 4+: 18)', type: 'warn' };
      }
    }

    if (isSoft) {
      if (pScore >= 19) return { step: 'stand', text: 'STAND', type: 'good' };
      if (pScore === 18) {
        if (!highStep && acts.has('doubleDown') && dScore >= 3 && dScore <= 6) return { step: 'doubleDown', text: 'DOUBLE (Soft 18)', type: 'good' };
        return dScore >= 9 ? { step: 'hit', text: 'HIT', type: 'neutral' } : { step: 'stand', text: 'STAND', type: 'good' };
      }
      if (!highStep && acts.has('doubleDown')) {
        if (pScore === 17 && dScore >= 3 && dScore <= 6) return { step: 'doubleDown', text: 'DOUBLE', type: 'good' };
        if ((pScore === 15 || pScore === 16) && dScore >= 4 && dScore <= 6) return { step: 'doubleDown', text: 'DOUBLE', type: 'good' };
        if ((pScore === 13 || pScore === 14) && (dScore === 5 || dScore === 6)) return { step: 'doubleDown', text: 'DOUBLE', type: 'good' };
      }
      return { step: 'hit', text: 'HIT', type: 'neutral' };
    }

    if (pScore === 11) return (acts.has('doubleDown') && dScore <= 10) ? { step: 'doubleDown', text: 'DOUBLE (11 vs 2-10)', type: 'good' } : { step: 'hit', text: 'HIT', type: 'neutral' };
    if (pScore === 10) return (acts.has('doubleDown') && dScore <= 9) ? { step: 'doubleDown', text: 'DOUBLE (10 vs 2-9)', type: 'good' } : { step: 'hit', text: 'HIT', type: 'neutral' };
    if (pScore === 9) return (!highStep && acts.has('doubleDown') && dScore >= 3 && dScore <= 6) ? { step: 'doubleDown', text: 'DOUBLE', type: 'good' } : { step: 'hit', text: 'HIT', type: 'neutral' };
    if (pScore <= 11) return { step: 'hit', text: 'HIT', type: 'neutral' };
    if (pScore === 12) return (dScore >= 4 && dScore <= 6) ? { step: 'stand', text: 'STAND', type: 'neutral' } : { step: 'hit', text: 'HIT', type: 'neutral' };
    if (pScore >= 13 && pScore <= 16) return (dScore <= 6) ? { step: 'stand', text: 'STAND', type: 'neutral' } : { step: 'hit', text: 'HIT', type: 'neutral' };
    return { step: 'stand', text: 'STAND', type: 'good' };
  }

  function highlightButton(step) {
    const wrap = document.querySelector('.blackjack-wrap');
    if (!wrap) return;
    wrap.querySelectorAll('[data-bj-rec]').forEach((el) => el.removeAttribute('data-bj-rec'));
    if (!step) return;

    const mark = (targetStep, mode) => {
      const flat = wrap.querySelector(`ul.tm-buttons-wrap a[data-step="${targetStep}"]`);
      if (flat) flat.setAttribute('data-bj-rec', mode);
      const imgCls = targetStep === 'hit' ? 'hit-me' : targetStep;
      const img = wrap.querySelector(`ul.d-buttons-wrap img.${imgCls}`);
      if (img) img.setAttribute('data-bj-rec', mode);
    };

    if (step === 'avoid_insurance') mark('insurance', 'avoid');
    else if (step === 'surrender') mark('surrender', 'surr');
    else mark(step, 'best');
  }

  function computeRecommendedBet(state, CFG) {
    const cap = Math.min(CFG.MAX_TABLE_CAP, state.balance ?? CFG.MAX_TABLE_CAP);
    const target = state.deficit > 0 ? Math.max(state.deficit, state.baseBet) : state.baseBet;
    return Math.max(10, Math.min(target, cap));
  }

  function computeSafeBaseFromBalance(state, CFG) {
    if (state.balance === null || state.balance === undefined) return state.baseBet;
    const steps = Math.max(5, Math.min(14, Number(state.targetSteps) || CFG.TARGET_STEPS));
    const tableCap = CFG.MAX_TABLE_CAP;
    const bank = Math.max(10, Math.min(state.balance, tableCap * 2));
    // В схеме B, B, 2B, 4B... на N шагов требуется ровно B * 2^(N-1) банка и ставка N-го шага B * 2^(N-2) <= tableCap
    const raw = Math.min(
      Math.floor(bank / Math.pow(2, steps - 1)),
      Math.floor(tableCap / Math.pow(2, steps - 2))
    );
    return Math.max(10, roundNiceBet(raw));
  }

  function computeStepsLeftToCap(state, CFG) {
    const tableCap = CFG.MAX_TABLE_CAP;
    let bank = state.balance ?? tableCap;
    let def = state.deficit;
    let steps = 0;
    while (steps < 30) {
      const bet = def > 0 ? Math.max(def, state.baseBet) : state.baseBet;
      if (bet > bank || bet > tableCap) break;
      bank -= bet;
      def += bet;
      steps++;
    }
    return steps;
  }

  BJ.strategy = {
    parseCardRank, getProgressionStep, computeOptimalMove, highlightButton,
    computeRecommendedBet, computeSafeBaseFromBalance, computeStepsLeftToCap,
  };
})(typeof window !== 'undefined' ? window : globalThis);