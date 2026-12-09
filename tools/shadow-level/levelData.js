// Pure Pokémon GO Shadow Level Data & Calculation Helpers (Preserved from v1)

export const SHADOW_THRESHOLD = 85853000;
export const MAX_LEVEL_XP = 203353000;

export const LEVEL_DATA = Object.freeze([
  { level: 1, reqXP: 0, cumXP: 0 },
  { level: 2, reqXP: 1000, cumXP: 1000 },
  { level: 3, reqXP: 2000, cumXP: 3000 },
  { level: 4, reqXP: 3000, cumXP: 6000 },
  { level: 5, reqXP: 4000, cumXP: 10000 },
  { level: 6, reqXP: 5000, cumXP: 15000 },
  { level: 7, reqXP: 6000, cumXP: 21000 },
  { level: 8, reqXP: 7000, cumXP: 28000 },
  { level: 9, reqXP: 8000, cumXP: 36000 },
  { level: 10, reqXP: 9000, cumXP: 45000 },
  { level: 11, reqXP: 10000, cumXP: 55000 },
  { level: 12, reqXP: 10000, cumXP: 65000 },
  { level: 13, reqXP: 10000, cumXP: 75000 },
  { level: 14, reqXP: 10000, cumXP: 85000 },
  { level: 15, reqXP: 15000, cumXP: 100000 },
  { level: 16, reqXP: 20000, cumXP: 120000 },
  { level: 17, reqXP: 20000, cumXP: 140000 },
  { level: 18, reqXP: 20000, cumXP: 160000 },
  { level: 19, reqXP: 25000, cumXP: 185000 },
  { level: 20, reqXP: 25000, cumXP: 210000 },
  { level: 21, reqXP: 50000, cumXP: 260000 },
  { level: 22, reqXP: 75000, cumXP: 335000 },
  { level: 23, reqXP: 100000, cumXP: 435000 },
  { level: 24, reqXP: 125000, cumXP: 560000 },
  { level: 25, reqXP: 150000, cumXP: 710000 },
  { level: 26, reqXP: 190000, cumXP: 900000 },
  { level: 27, reqXP: 200000, cumXP: 1100000 },
  { level: 28, reqXP: 250000, cumXP: 1350000 },
  { level: 29, reqXP: 300000, cumXP: 1650000 },
  { level: 30, reqXP: 350000, cumXP: 2000000 },
  { level: 31, reqXP: 500000, cumXP: 2500000 },
  { level: 32, reqXP: 500000, cumXP: 3000000 },
  { level: 33, reqXP: 750000, cumXP: 3750000 },
  { level: 34, reqXP: 1000000, cumXP: 4750000 },
  { level: 35, reqXP: 1250000, cumXP: 6000000 },
  { level: 36, reqXP: 1500000, cumXP: 7500000 },
  { level: 37, reqXP: 2000000, cumXP: 9500000 },
  { level: 38, reqXP: 2500000, cumXP: 12000000 },
  { level: 39, reqXP: 3000000, cumXP: 15000000 },
  { level: 40, reqXP: 5000000, cumXP: 20000000 },
  { level: 41, reqXP: 6000000, cumXP: 26000000 },
  { level: 42, reqXP: 7500000, cumXP: 33500000 },
  { level: 43, reqXP: 9000000, cumXP: 42500000 },
  { level: 44, reqXP: 10500000, cumXP: 53000000 },
  { level: 45, reqXP: 12000000, cumXP: 65000000 },
  { level: 46, reqXP: 13500000, cumXP: 78500000 },
  { level: 47, reqXP: 15000000, cumXP: 93500000 },
  { level: 48, reqXP: 16500000, cumXP: 110000000 },
  { level: 49, reqXP: 18000000, cumXP: 128000000 },
  { level: 50, reqXP: 48000000, cumXP: 176000000 },
  // Bridging levels up to 70 for linear/heuristic progression
  { level: 51, reqXP: 3500000, cumXP: 23500000 },
  { level: 52, reqXP: 3700000, cumXP: 27200000 },
  { level: 53, reqXP: 3900000, cumXP: 31100000 },
  { level: 54, reqXP: 4100000, cumXP: 35200000 },
  { level: 55, reqXP: 4300000, cumXP: 39500000 },
  { level: 56, reqXP: 4500000, cumXP: 44000000 },
  { level: 57, reqXP: 4700000, cumXP: 48700000 },
  { level: 58, reqXP: 4900000, cumXP: 53600000 },
  { level: 59, reqXP: 5100000, cumXP: 58700000 },
  { level: 60, reqXP: 5300000, cumXP: 64000000 },
  { level: 61, reqXP: 5500000, cumXP: 69500000 },
  { level: 62, reqXP: 5700000, cumXP: 75200000 },
  { level: 63, reqXP: 5900000, cumXP: 81100000 },
  { level: 64, reqXP: 6100000, cumXP: 87200000 },
  { level: 65, reqXP: 6300000, cumXP: 93500000 },
  { level: 66, reqXP: 6500000, cumXP: 100000000 },
  { level: 67, reqXP: 6700000, cumXP: 106700000 },
  { level: 68, reqXP: 6900000, cumXP: 113600000 },
  { level: 69, reqXP: 7100000, cumXP: 120700000 },
  // SHADOW LEVELS 70 - 80 HARDCODED HANDOFF SPEC
  { level: 70, reqXP: 0, cumXP: 85853000 },
  { level: 71, reqXP: 8000000, cumXP: 93853000 },
  { level: 72, reqXP: 8750000, cumXP: 102603000 },
  { level: 73, reqXP: 9500000, cumXP: 112103000 },
  { level: 74, reqXP: 10250000, cumXP: 122353000 },
  { level: 75, reqXP: 11000000, cumXP: 133353000 },
  { level: 76, reqXP: 12000000, cumXP: 145353000 },
  { level: 77, reqXP: 13000000, cumXP: 158353000 },
  { level: 78, reqXP: 14000000, cumXP: 172353000 },
  { level: 79, reqXP: 15000000, cumXP: 187353000 },
  { level: 80, reqXP: 16000000, cumXP: 203353000 },
]);

export function formatNumber(num) {
  return new Intl.NumberFormat().format(Math.max(0, Math.floor(num)));
}

export function parseFormattedNumber(str) {
  return parseInt(String(str).replace(/[^0-9]/g, ''), 10) || 0;
}

export function getLevelInfo(totalXP) {
  let currentLevelObj = LEVEL_DATA[0];
  let nextLevelObj = LEVEL_DATA[1];

  const isShadowActive = totalXP >= SHADOW_THRESHOLD;

  if (isShadowActive) {
    const shadowLevels = LEVEL_DATA.filter((l) => l.level >= 70);
    for (let i = 0; i < shadowLevels.length; i++) {
      if (totalXP >= shadowLevels[i].cumXP) {
        currentLevelObj = shadowLevels[i];
        nextLevelObj = shadowLevels[i + 1] || shadowLevels[i];
      }
    }
  } else {
    for (let i = 0; i < LEVEL_DATA.length; i++) {
      if (LEVEL_DATA[i].level >= 70) break;
      if (totalXP >= LEVEL_DATA[i].cumXP) {
        currentLevelObj = LEVEL_DATA[i];
        nextLevelObj = LEVEL_DATA[i + 1] || LEVEL_DATA[i];
      }
    }
  }

  const isMaxLevel = currentLevelObj.level === 80;
  const prevThreshold = currentLevelObj.cumXP;
  const nextThreshold = nextLevelObj.cumXP;
  const tierRequiredXP = nextThreshold - prevThreshold;
  const gainedInTier = totalXP - prevThreshold;
  const remainingXP = Math.max(0, nextThreshold - totalXP);
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.max(0, (gainedInTier / (tierRequiredXP || 1)) * 100));

  return {
    currentLevel: currentLevelObj.level,
    nextLevel: isMaxLevel ? 80 : nextLevelObj.level,
    currentThreshold: prevThreshold,
    nextThreshold,
    remainingXP,
    progressPct,
    isShadowActive,
    isMaxLevel,
  };
}

export function calculateDailyXP(history) {
  if (!history || history.length < 2) return 0;
  const sorted = [...history].sort((a, b) => a.time - b.time);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const timeDiffDays = (last.time - first.time) / (1000 * 60 * 60 * 24);
  const xpDiff = last.xp - first.xp;

  if (timeDiffDays <= 0.01 || xpDiff <= 0) return 0;
  return Math.round(xpDiff / Math.max(1, timeDiffDays));
}
