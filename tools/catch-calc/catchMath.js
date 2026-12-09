// Pure Pokémon GO Catch Rate & Raid Strategy Math Engine (Zero DOM dependencies)

export const BALL_MULTIPLIERS = Object.freeze({
  poke: 1.0,
  great: 1.5,
  ultra: 2.0,
  premierBase: 1.0,
  beast: 20.0,
  safari: 32.1369,
  master: Infinity,
});

export const BERRY_MULTIPLIERS = Object.freeze({
  none: 1.0,
  pinap: 1.0,
  nanab: 1.0,
  razz: 1.5,
  silverPinap: 1.8,
  goldenRazz: 2.5,
});

export const CANDY_MULTIPLIERS = Object.freeze({
  none: 1.0,
  nanab: 1.0,
  razz: 1.0,
  goldenRazz: 1.0,
  pinap: 2.0,
  silverPinap: 2.3333,
});

export const MEDAL_MULTIPLIERS = Object.freeze({
  none: 1.0,
  bronze: 1.1,
  silver: 1.2,
  gold: 1.3,
  platinum: 1.4,
});

export const CURVEBALL_MULTIPLIER = 1.7;

export const ENCOUNTER_MULTIPLIERS = Object.freeze({
  standard: 1.0,
  research: 2.0,
  eventBoost: 10.0,
});

export const ADVENTURE_EFFECTS = Object.freeze({
  none: 1.0,
  freezeShock: 1.25,
  iceBurn: 1.5,
});

// Exact CP Multiplier (CPM) Lookup Table for Levels 1–35 (index 0 = L1, index 34 = L35)
export const CPM_TABLE = Object.freeze([
  0.094,      // L1
  0.16639787, // L2
  0.21573247, // L3
  0.25572005, // L4
  0.29024988, // L5
  0.3210876,  // L6
  0.34921268, // L7
  0.37523559, // L8
  0.39956728, // L9
  0.42250001, // L10
  0.44310755, // L11
  0.46279839, // L12
  0.48168495, // L13
  0.49985844, // L14
  0.51739395, // L15 (Research)
  0.53435433, // L16
  0.55079269, // L17
  0.56675452, // L18
  0.58227891, // L19
  0.59740001, // L20 (Standard Raid)
  0.61215729, // L21
  0.62656713, // L22
  0.64065295, // L23
  0.65443563, // L24
  0.667934,   // L25 (Weather-Boosted Raid)
  0.68116492, // L26
  0.69414365, // L27
  0.70688421, // L28
  0.71939909, // L29
  0.7317,     // L30 (Wild Cap)
  0.73776948, // L31
  0.74378943, // L32
  0.74976104, // L33
  0.75568551, // L34
  0.76156384, // L35 (Weather-Boosted Wild Cap)
]);

export const THROW_PRESETS = Object.freeze([
  { id: 'miss', label: 'Miss', mult: 1.0 },
  { id: 'nice', label: 'Nice', mult: 1.15 },
  { id: 'great', label: 'Great', mult: 1.5 },
  { id: 'tightGreat', label: 'Tight Great', mult: 1.65 },
  { id: 'excellent', label: 'Mid-Excellent', mult: 1.85 },
  { id: 'tightExcellent', label: 'Tight Excellent', mult: 1.95 },
]);

export const RING_COLOR_PRESETS = Object.freeze([
  { label: 'Deep Red', prob: 0.05 },
  { label: 'Red-Orange', prob: 0.15 },
  { label: 'Orange', prob: 0.25 },
  { label: 'Yellow', prob: 0.50 },
  { label: 'Yellow-Green', prob: 0.75 },
]);

export const BOSS_PRESETS = Object.freeze([
  { id: 't5-legendary', label: 'T5 Legendary (2%)', bcr: 0.02 },
  { id: 't5-mythical', label: 'T5 Mythical (6%)', bcr: 0.06 },
  { id: 'mega-5', label: 'Mega / T3 (5%)', bcr: 0.05 },
  { id: 'mega-10', label: 'Mega / T3 (10%)', bcr: 0.10 },
  { id: 'mega-20', label: 'Mega / T3 (20%)', bcr: 0.20 },
]);

export const SANDBOX_BCR_PRESETS = Object.freeze([
  { label: 'Galarian Bird (0.3%)', bcr: 0.003 },
  { label: 'Legendary (2%)', bcr: 0.02 },
  { label: 'Starter Final (5%)', bcr: 0.05 },
  { label: 'Starter (20%)', bcr: 0.20 },
  { label: 'Common (50%)', bcr: 0.50 },
]);

export function getCPM(level) {
  const clamped = Math.min(35, Math.max(1, Math.round(level)));
  return CPM_TABLE[clamped - 1];
}

export function getMedalMultiplier(type1Tier, type2Tier = null) {
  const m1 = MEDAL_MULTIPLIERS[type1Tier] ?? MEDAL_MULTIPLIERS.platinum;
  if (!type2Tier) return m1;
  const m2 = MEDAL_MULTIPLIERS[type2Tier] ?? MEDAL_MULTIPLIERS.platinum;
  return (m1 + m2) / 2;
}

export function calcSingleThrowProb({
  bcr,
  level = 20,
  cpm = null,
  ballMultiplier = 1.0,
  berryMultiplier = 1.0,
  throwMultiplier = 1.0,
  curveMultiplier = 1.0,
  medalMultiplier = 1.4,
  encounterMultiplier = 1.0,
  adventureEffectMultiplier = 1.0,
  guaranteed = false,
}) {
  const resolvedCpm = cpm ?? getCPM(level);
  const p0 = Math.min(1, Math.max(0, bcr / (2 * resolvedCpm)));

  if (guaranteed || ballMultiplier === Infinity) {
    return { p0, pRing: 1, M: Infinity, P: 1 };
  }

  const ringMult =
    ballMultiplier *
    berryMultiplier *
    medalMultiplier *
    encounterMultiplier *
    adventureEffectMultiplier;

  const pRing = p0 >= 1 ? 1 : 1 - Math.pow(1 - p0, ringMult);

  const M = ringMult * throwMultiplier * curveMultiplier;
  const P = p0 >= 1 ? 1 : 1 - Math.pow(1 - p0, M);

  return { p0, pRing, M, P };
}

export function probToRingRGB(pRing) {
  const p = Math.min(1, Math.max(0, pRing));
  if (p <= 0.5) {
    return { r: 255, g: Math.round(510 * p), b: 0 };
  }
  return { r: Math.round(510 * (1 - p)), g: 255, b: 0 };
}

export function probToRingCSS(pRing) {
  const { r, g, b } = probToRingRGB(pRing);
  return `rgb(${r}, ${g}, ${b})`;
}

export function solveFromRingColor({
  observedRingProb,
  observedBall,
  observedBerry,
  targetBall,
  targetBerry,
  curveMultiplier,
  throwMultiplier,
}) {
  if (observedRingProb >= 1) return 1;
  if (observedRingProb <= 0) return 0;
  if (targetBall === Infinity) return 1;

  const multiplierRatio =
    (targetBall * targetBerry * curveMultiplier * throwMultiplier) /
    (observedBall * observedBerry);

  return 1 - Math.pow(1 - observedRingProb, multiplierRatio);
}

export function premierBallMultiplier(throwIndex) {
  const N = Math.max(0, throwIndex - 1);
  return Math.pow(1.05, N);
}

export function buildRaidSchedule({ totalBalls, phase1End, phase2End }) {
  const p1 = Math.max(0, Math.min(totalBalls, phase1End));
  const p2 = Math.max(p1, Math.min(totalBalls, phase2End));
  const schedule = [];
  for (let i = 1; i <= totalBalls; i++) {
    if (i <= p1) schedule.push('pinap');
    else if (i <= p2) schedule.push('silverPinap');
    else schedule.push('goldenRazz');
  }
  return schedule;
}

export function getRaidPresetBounds(preset, totalBalls) {
  if (preset === 'hundoLockdown') {
    return { phase1End: 0, phase2End: 0 };
  }
  if (preset === 'balancedSilver') {
    const p1 = Math.max(0, Math.round(totalBalls * 0.35));
    const goldenCount = Math.min(totalBalls - p1, 4);
    const p2 = Math.max(p1, totalBalls - goldenCount);
    return { phase1End: p1, phase2End: p2 };
  }
  // candyConserver default: ~40% Pinap -> ~30% Silver Pinap -> final ~5 Golden Razz
  const p1 = Math.max(0, Math.round(totalBalls * 0.4));
  const goldenCount = Math.min(totalBalls - p1, 5);
  const p2 = Math.max(p1, totalBalls - goldenCount);
  return { phase1End: p1, phase2End: p2 };
}

export function simulateRaidStrategy({
  bcr,
  level = 20,
  berrySchedule,
  missedThrows = null,
  throwMultiplier = 1.85,
  curveMultiplier = CURVEBALL_MULTIPLIER,
  medalMultiplier = MEDAL_MULTIPLIERS.platinum,
  adventureEffectMultiplier = ADVENTURE_EFFECTS.none,
  encounterMultiplier = ENCOUNTER_MULTIPLIERS.standard,
  phase1Berry = 'pinap',
}) {
  const cpm = getCPM(level);
  const T = berrySchedule.length;
  const rows = [];
  let survivalBefore = 1;
  let expectedThrows = 0;
  let weightedCandySum = 0;

  const expectedBerries = {
    none: 0,
    pinap: 0,
    silverPinap: 0,
    goldenRazz: 0,
  };

  for (let k = 1; k <= T; k++) {
    const rawBerry = berrySchedule[k - 1] ?? 'goldenRazz';
    const effectiveBerry = rawBerry === 'pinap' ? phase1Berry : rawBerry;
    const isMiss = missedThrows ? missedThrows.has(k) : false;
    const premierMult = premierBallMultiplier(k);

    let singleProb = 0;
    if (!isMiss) {
      const { P } = calcSingleThrowProb({
        bcr,
        cpm,
        ballMultiplier: premierMult,
        berryMultiplier: BERRY_MULTIPLIERS[effectiveBerry] ?? 1.0,
        throwMultiplier,
        curveMultiplier,
        medalMultiplier,
        encounterMultiplier,
        adventureEffectMultiplier,
      });
      singleProb = P;
    }

    const catchOnThrow = survivalBefore * singleProb;
    const survivalAfter = survivalBefore * (1 - singleProb);
    const cumulativeProb = 1 - survivalAfter;

    expectedThrows += survivalBefore;
    if (expectedBerries[effectiveBerry] !== undefined) {
      expectedBerries[effectiveBerry] += survivalBefore;
    }
    weightedCandySum += catchOnThrow * (CANDY_MULTIPLIERS[effectiveBerry] ?? 1.0);

    rows.push({
      throwIndex: k,
      premierMult,
      berry: effectiveBerry,
      isMiss,
      singleProb,
      survivalBefore,
      catchOnThrow,
      cumulativeProb,
    });

    survivalBefore = survivalAfter;
  }

  const totalCatchProb = 1 - survivalBefore;
  const expectedCandyMult = totalCatchProb > 0 ? weightedCandySum / totalCatchProb : 1.0;

  return {
    rows,
    totalCatchProb,
    expectedThrows,
    expectedBerries,
    expectedCandyMult,
  };
}

export function formatProb(p) {
  if (p >= 1) return '100%';
  if (p <= 0) return '0%';
  const pct = p * 100;
  if (pct >= 99.95) return '99.9%';
  return `${pct.toFixed(1)}%`;
}

export function formatExpectedBalls(p) {
  if (p <= 0) return '∞';
  const exp = 1 / p;
  if (exp >= 100) return `${Math.round(exp)}`;
  return exp.toFixed(1);
}
