// Persisted Trainer Defaults & Per-Mode UI State for Catch Rate Calculator
export const CATCH_STORAGE_KEY = 'pogo_catch_calc_data';

export const DEFAULT_CATCH_STATE = {
  // Persisted Trainer Defaults
  alwaysCurveball: true,
  medalType1: 'platinum',
  dualTypeEnabled: false,
  medalType2: 'platinum',
  typicalThrow: 1.5, // Great (1.5x)
  goPlusPlusMode: true,
  confidenceSingle: 0.70,

  // Active Sub-mode
  activeMode: 'wild', // 'wild' | 'raid' | 'sandbox'

  // Mode A: Wild Ring Decoder
  wild: {
    observedRingProb: 0.25,
    observedBall: 'poke',
    observedBerry: 'none',
    throwOverride: null, // null = inherit typicalThrow
  },

  // Mode B: Raid Premier Ball Planner
  raid: {
    bossPreset: 't5-legendary',
    bcr: 0.02,
    level: 20,
    totalBalls: 16,
    adventureEffect: 'none',
    phase1Berry: 'pinap',
    phase1End: 6,
    phase2End: 11,
    strategyPreset: 'candyConserver',
    compareFodderMiss: false,
    throwMult: 1.85,
  },

  // Mode C: Full Formula Sandbox
  sandbox: {
    bcr: 0.02,
    level: 20,
    ball: 'ultra',
    berry: 'goldenRazz',
    encounter: 'standard',
    adventureEffect: 'none',
    curveball: true,
    throwMult: 1.85,
    medalType1: 'platinum',
    dualTypeEnabled: false,
    medalType2: 'platinum',
    guaranteed: false,
  },
};

export function cloneDefaultCatchState() {
  return JSON.parse(JSON.stringify(DEFAULT_CATCH_STATE));
}

export function loadCatchState() {
  const base = cloneDefaultCatchState();
  try {
    const raw = localStorage.getItem(CATCH_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      ...base,
      ...parsed,
      wild: { ...base.wild, ...(parsed.wild || {}) },
      raid: { ...base.raid, ...(parsed.raid || {}) },
      sandbox: { ...base.sandbox, ...(parsed.sandbox || {}) },
    };
  } catch (err) {
    console.error('Failed to load catch calc state', err);
    return base;
  }
}

export function saveCatchState(state) {
  try {
    localStorage.setItem(CATCH_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save catch calc state', err);
  }
}
