// Pure Logic & Late-2026 Pokémon GO Friendship / Gift Algorithms
// Zero DOM or localStorage dependencies (fully testable in Node)

export const FRIENDS_LIST_CAP = 650;

export const FRIENDSHIP_TIERS = [
  { tier: 0, key: 'new', name: 'New Friend', short: 'New', minPts: 0, nextPts: 1, xp: 0, hearts: 0, color: '#94a3b8' },
  { tier: 1, key: 'good', name: 'Good Friend', short: 'Good', minPts: 1, nextPts: 7, xp: 3000, hearts: 1, color: '#f59e0b' },
  { tier: 2, key: 'great', name: 'Great Friend', short: 'Great', minPts: 7, nextPts: 30, xp: 10000, hearts: 2, color: '#fb923c' },
  { tier: 3, key: 'ultra', name: 'Ultra Friend', short: 'Ultra', minPts: 30, nextPts: 90, xp: 50000, hearts: 3, color: '#f43f5e' },
  { tier: 4, key: 'best', name: 'Best Friend', short: 'Best', minPts: 90, nextPts: 180, xp: 100000, hearts: 4, color: '#ec4899' },
  { tier: 5, key: 'forever', name: 'Forever Friend', short: 'Forever', minPts: 180, nextPts: 270, xp: 150000, hearts: 5, color: '#a855f7' },
];

export const PROTECT_TAG_OPTIONS = [
  { id: 'irl', label: 'IRL' },
  { id: 'raid', label: 'Raid Buddy' },
  { id: 'remote-trade', label: 'Remote Trade' },
  { id: 'lucky', label: 'Lucky' },
  { id: 'manual', label: 'Lock' },
];

export const DEFAULT_THRESHOLDS = {
  low: { checkDays: 14, watchDays: 21, trimDays: 30, holdWatchDays: 21 },       // Tier 0-1 (New/Good)
  great: { checkDays: 21, watchDays: 35, trimDays: 45, holdWatchDays: 21 },     // Tier 2 (Great)
  ultra: { checkDays: 30, watchDays: 50, trimDays: 75, holdWatchDays: 28 },     // Tier 3 (Ultra)
  high: { checkDays: 45, watchDays: 75, trimDays: 105, holdWatchDays: 35 },     // Tier 4-5 (Best/Forever)
  holdCheckDays: 14,
  snapshotMinGapDays: 14,
  repeatCheckMinGapDays: 7,
};

export function cloneDefaultThresholds() {
  return JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS));
}

export function getTierMeta(tier) {
  const idx = Math.max(0, Math.min(5, Number.isFinite(Number(tier)) ? Math.floor(Number(tier)) : 0));
  return FRIENDSHIP_TIERS[idx];
}

export function getThresholdBand(tier, thresholds = DEFAULT_THRESHOLDS) {
  const t = Math.max(0, Math.min(5, Number(tier) || 0));
  if (t <= 1) return thresholds.low || DEFAULT_THRESHOLDS.low;
  if (t === 2) return thresholds.great || DEFAULT_THRESHOLDS.great;
  if (t === 3) return thresholds.ultra || DEFAULT_THRESHOLDS.ultra;
  return thresholds.high || DEFAULT_THRESHOLDS.high;
}

/**
 * Late-2026 Trainer Level permanent Gift Holding Cap:
 * Lv 1-42: 20 | Lv 43-52: 25 | Lv 53-62: 30 | Lv 63-72: 35 | Lv 73-80: 40
 */
export function getBaseHoldCap(trainerLevel) {
  const lv = Math.max(1, Math.min(80, Math.floor(Number(trainerLevel) || 1)));
  if (lv >= 73) return 40;
  if (lv >= 63) return 35;
  if (lv >= 53) return 30;
  if (lv >= 43) return 25;
  return 20;
}

/**
 * Compute effective caps from Trainer Level + GO Pass / Event bonuses + optional overrides.
 */
export function getEffectiveCaps(settings = {}) {
  const baseHold = getBaseHoldCap(settings.trainerLevel ?? 40);
  const goPassActive = Boolean(settings.goPassActive);
  const holdBonus = goPassActive ? Math.max(0, Math.floor(Number(settings.goPassHoldBonus) || 0)) : 0;
  const openBonus = goPassActive ? Math.max(0, Math.floor(Number(settings.goPassOpenBonus) || 0)) : 0;
  const sendBonus = goPassActive ? Math.max(0, Math.floor(Number(settings.goPassSendBonus) || 0)) : 0;

  const customHold =
    settings.customHoldCap !== null && settings.customHoldCap !== undefined && settings.customHoldCap !== ''
      ? Math.max(1, Math.floor(Number(settings.customHoldCap)))
      : null;
  const customOpen =
    settings.customOpenCap !== null && settings.customOpenCap !== undefined && settings.customOpenCap !== ''
      ? Math.max(1, Math.floor(Number(settings.customOpenCap)))
      : null;
  const customSend =
    settings.customSendCap !== null && settings.customSendCap !== undefined && settings.customSendCap !== ''
      ? Math.max(1, Math.floor(Number(settings.customSendCap)))
      : null;

  const maxHold = customHold ?? baseHold + holdBonus;
  const dailyOpenCap = customOpen ?? 30 + openBonus;
  const dailySendCap = customSend ?? 100 + sendBonus;

  return {
    baseHold,
    holdBonus,
    openBonus,
    sendBonus,
    maxHold,
    dailyOpenCap,
    dailySendCap,
    dailySendSoftCap: dailySendCap,
  };
}

/**
 * Local YYYY-MM-DD key so day rollovers match the player's local calendar day.
 */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function daysBetween(earlierKey, laterKey) {
  if (!isValidDateKey(earlierKey) || !isValidDateKey(laterKey)) return null;
  const [y1, m1, d1] = earlierKey.split('-').map(Number);
  const [y2, m2, d2] = laterKey.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function addDaysToDateKey(dateKey, deltaDays) {
  if (!isValidDateKey(dateKey)) return getLocalDateKey();
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function hasBlueHaloToday(friend, todayKey) {
  return Boolean(friend && friend.lastInteractionDate === todayKey);
}

export function openedToday(friend, todayKey) {
  return Boolean(friend && friend.lastOpenedDate === todayKey);
}

export function sentToday(friend, todayKey) {
  return Boolean(friend && friend.lastSentDate === todayKey);
}

export function generateFriendId() {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createFriend(overrides = {}, todayKey = getLocalDateKey()) {
  const tier = Math.max(0, Math.min(5, Number.isFinite(Number(overrides.tier)) ? Math.floor(Number(overrides.tier)) : 0));
  const role = ['gift', 'raid', 'both'].includes(overrides.role) ? overrides.role : 'both';
  const daysToNextRaw = overrides.daysToNext;
  const daysToNext =
    daysToNextRaw === null || daysToNextRaw === undefined || daysToNextRaw === ''
      ? null
      : Math.max(0, Math.floor(Number(daysToNextRaw)));

  const protectTags = Array.isArray(overrides.protectTags)
    ? [...new Set(overrides.protectTags.filter((t) => typeof t === 'string' && t.trim()))]
    : [];

  return {
    id: overrides.id || generateFriendId(),
    name: String(overrides.name || '').trim(),
    userId: String(overrides.userId || '').trim(),
    nianticId: String(overrides.nianticId || '').trim(),
    displayName: String(overrides.displayName || '').trim(),
    gamesList: String(overrides.gamesList || '').trim(),
    tier,
    tierConfirmed: typeof overrides.tierConfirmed === 'boolean' ? overrides.tierConfirmed : tier > 0,
    daysToNext: Number.isFinite(daysToNext) ? daysToNext : null,
    role,
    lucky: Boolean(overrides.lucky),
    remoteTradeReady: tier === 5 ? Boolean(overrides.remoteTradeReady) : false,
    protected: Boolean(overrides.protected || protectTags.length > 0),
    protectTags,
    hasGiftForMe: Boolean(overrides.hasGiftForMe),
    holdingMyGift: Boolean(overrides.holdingMyGift),
    holdingMyGiftSince: overrides.holdingMyGift
      ? isValidDateKey(overrides.holdingMyGiftSince)
        ? overrides.holdingMyGiftSince
        : todayKey
      : null,
    lastInteractionDate: isValidDateKey(overrides.lastInteractionDate) ? overrides.lastInteractionDate : null,
    lastOpenedDate: isValidDateKey(overrides.lastOpenedDate) ? overrides.lastOpenedDate : null,
    lastSentDate: isValidDateKey(overrides.lastSentDate) ? overrides.lastSentDate : null,
    lastRaidDate: isValidDateKey(overrides.lastRaidDate) ? overrides.lastRaidDate : null,
    recentCatchStatus: ['today', 'yesterday', '2plus', 'hidden', 'unknown'].includes(overrides.recentCatchStatus)
      ? overrides.recentCatchStatus
      : 'unknown',
    scopelyLoginStatus: ['recent', '2plus', 'unknown'].includes(overrides.scopelyLoginStatus)
      ? overrides.scopelyLoginStatus
      : 'unknown',
    checkHistory: Array.isArray(overrides.checkHistory) ? overrides.checkHistory : [],
    snapshots: Array.isArray(overrides.snapshots) ? overrides.snapshots : [],
    notes: String(overrides.notes || ''),
    addedDate: isValidDateKey(overrides.addedDate) ? overrides.addedDate : todayKey,
    lastAuditedDate: isValidDateKey(overrides.lastAuditedDate) ? overrides.lastAuditedDate : null,
  };
}

/**
 * Increment friendship points (decrement daysToNext) and roll up tier boundaries.
 * Forever Friends (tier 5) repeat every 90 points.
 */
export function advanceFriendshipPoints(friend, points) {
  const delta = Math.max(0, Math.floor(Number(points) || 0));
  if (delta === 0) return { ...friend };

  let tier = Math.max(0, Math.min(5, Number(friend.tier) || 0));
  if (friend.daysToNext === null || friend.daysToNext === undefined) {
    return { ...friend };
  }

  let remaining = Math.max(0, Math.floor(Number(friend.daysToNext))) - delta;
  while (remaining <= 0) {
    if (tier < 5) {
      const nextMeta = FRIENDSHIP_TIERS[tier + 1];
      tier += 1;
      const span = tier === 5 ? 90 : nextMeta.nextPts - nextMeta.minPts;
      remaining += span;
    } else {
      // Repeatable Forever Friend 90-point loop
      remaining += 90;
    }
  }

  return {
    ...friend,
    tier,
    daysToNext: remaining,
  };
}

/**
 * Pure interaction mutator used by Gift Session checklist and Friend Detail modal.
 * Actions: 'open' | 'send' | 'open_and_send' | 'blue_halo' | 'raid' | 'still_holding'
 *          | 'gift_opened_by_them' | 'weekly_7' | 'weekly_30'
 */
export function applyInteraction(friend, action, todayKey = getLocalDateKey()) {
  const alreadyHalo = hasBlueHaloToday(friend, todayKey);
  let next = { ...friend };

  if (action === 'open' || action === 'open_and_send') {
    next.lastOpenedDate = todayKey;
    next.hasGiftForMe = false;
    next.lastInteractionDate = todayKey;
    if (!alreadyHalo) {
      next = advanceFriendshipPoints(next, 1);
    }
  }

  if (action === 'send' || action === 'open_and_send') {
    next.lastSentDate = todayKey;
    next.holdingMyGift = true;
    next.holdingMyGiftSince = todayKey;
  }

  if (action === 'blue_halo') {
    next.lastInteractionDate = todayKey;
    if (!alreadyHalo) {
      next = advanceFriendshipPoints(next, 1);
    }
  }

  if (action === 'raid') {
    next.lastRaidDate = todayKey;
    next.lastInteractionDate = todayKey;
    if (!alreadyHalo) {
      next = advanceFriendshipPoints(next, 1);
    }
  }

  if (action === 'still_holding') {
    next.holdingMyGift = true;
    if (!isValidDateKey(next.holdingMyGiftSince)) {
      next.holdingMyGiftSince = todayKey;
    }
  }

  if (action === 'gift_opened_by_them') {
    next.holdingMyGift = false;
    next.holdingMyGiftSince = null;
    next.lastInteractionDate = todayKey;
    if (!alreadyHalo) {
      next = advanceFriendshipPoints(next, 1);
    }
  }

  if (action === 'weekly_7') {
    next = advanceFriendshipPoints(next, 7);
    next.lastInteractionDate = todayKey;
  }

  if (action === 'weekly_30') {
    next = advanceFriendshipPoints(next, 30);
    next.lastInteractionDate = todayKey;
  }

  return next;
}

/**
 * Compute days quiet since last known interaction (or addedDate if never interacted).
 */
export function getDaysQuiet(friend, todayKey = getLocalDateKey()) {
  const ref = friend.lastInteractionDate || friend.lastOpenedDate || friend.lastRaidDate || friend.addedDate;
  const diff = daysBetween(ref, todayKey);
  if (diff === null) return 0;
  return Math.max(0, diff);
}

export function getGiftHoldDays(friend, todayKey = getLocalDateKey()) {
  if (!friend.holdingMyGift) return 0;
  const diff = daysBetween(friend.holdingMyGiftSince, todayKey);
  if (diff === null) return 0;
  return Math.max(0, diff);
}

/**
 * Compare the latest two stat snapshots if present.
 * Returns { hasComparison, gapDays, caughtDelta, distanceDelta, battlesDelta, isDormant, isActive }
 */
export function computeSnapshotDelta(snapshots = [], minGapDays = DEFAULT_THRESHOLDS.snapshotMinGapDays) {
  if (!Array.isArray(snapshots) || snapshots.length < 2) {
    return {
      hasComparison: false,
      gapDays: 0,
      caughtDelta: null,
      distanceDelta: null,
      battlesDelta: null,
      isDormant: false,
      isActive: false,
    };
  }

  const sorted = [...snapshots]
    .filter((s) => s && isValidDateKey(s.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sorted.length < 2) {
    return {
      hasComparison: false,
      gapDays: 0,
      caughtDelta: null,
      distanceDelta: null,
      battlesDelta: null,
      isDormant: false,
      isActive: false,
    };
  }

  const prev = sorted[sorted.length - 2];
  const latest = sorted[sorted.length - 1];
  const gapDays = Math.max(0, daysBetween(prev.date, latest.date) || 0);

  const numDiff = (a, b) => {
    if (a === null || a === undefined || b === null || b === undefined || a === '' || b === '') return null;
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return null;
    return Number((nb - na).toFixed(2));
  };

  const caughtDelta = numDiff(prev.caught, latest.caught);
  const distanceDelta = numDiff(prev.distance, latest.distance);
  const battlesDelta = numDiff(prev.battles, latest.battles);

  const measured = [caughtDelta, distanceDelta, battlesDelta].filter((v) => v !== null);
  const isActive = measured.some((v) => v > 0);
  const isDormant = measured.length > 0 && gapDays >= minGapDays && measured.every((v) => v === 0);

  return {
    hasComparison: true,
    prevDate: prev.date,
    latestDate: latest.date,
    gapDays,
    caughtDelta,
    distanceDelta,
    battlesDelta,
    isDormant,
    isActive,
  };
}

function getActivityAdjustment(friend, todayKey, thresholds) {
  let score = 0;
  const delta = computeSnapshotDelta(friend.snapshots, thresholds.snapshotMinGapDays);
  if (delta.isActive) score += 20;
  if (delta.isDormant) score -= 45;

  if (friend.recentCatchStatus === 'today' || friend.scopelyLoginStatus === 'recent') {
    score += 12;
  } else if (friend.recentCatchStatus === 'yesterday') {
    score += 5;
  } else if (friend.recentCatchStatus === '2plus' && friend.scopelyLoginStatus === '2plus') {
    score -= 22;
  } else if (friend.recentCatchStatus === '2plus' || friend.scopelyLoginStatus === '2plus') {
    score -= 10;
  }

  // Slight deprioritization if Forever Friend already holds an unused Remote Trade slot
  if (friend.tier === 5 && friend.remoteTradeReady) {
    score -= 18;
  }

  // Slight bonus for pre-Forever friends (still climbing XP milestones)
  if (friend.tier < 5) {
    score += 6;
  }

  // Mild penalty if Lucky Best Friend already achieved (avoid wasting daily opens unnecessarily)
  if (friend.tier === 4 && friend.lucky) {
    score -= 6;
  }

  // Tiny tie-breaker stability using recent interaction
  if (hasBlueHaloToday(friend, todayKey)) {
    score += 0;
  }

  return score;
}

function computePriorityScore(friend, mode, todayKey, thresholds) {
  const daysQuiet = getDaysQuiet(friend, todayKey);
  const activityAdj = getActivityAdjustment(friend, todayKey, thresholds);

  if (mode === 'catchUpLowest') {
    // Lower tier strictly prioritized, tie-broken by longest quiet & activity
    const tierScore = (5 - (friend.tier || 0)) * 100;
    return tierScore + Math.min(daysQuiet, 90) + activityAdj;
  }

  if (mode === 'closestMilestone') {
    // Known smallest daysToNext prioritized, tie-broken by higher milestone XP
    const meta = getTierMeta(Math.min(5, (friend.tier || 0) + (friend.tier === 5 ? 0 : 1)));
    if (friend.daysToNext !== null && friend.daysToNext !== undefined) {
      const proximity = Math.max(0, 180 - friend.daysToNext) * 2;
      const xpBonus = meta.xp / 25000;
      return 300 + proximity + xpBonus + activityAdj * 0.5;
    }
    // Fallback to rotation order when daysToNext is unknown
    return Math.min(daysQuiet, 120) + activityAdj;
  }

  // Default: 'evenRotation'
  // Never interacted yet gets a strong starting bump, otherwise longest since last interaction
  const rotationBase = friend.lastInteractionDate ? Math.min(daysQuiet, 120) * 1.6 : 110;
  return rotationBase + activityAdj;
}

/**
 * Build coordinated Open & Send session queues.
 *
 * Rules aligned with PoGo late-2026 mechanics:
 * - Opening triggers the daily blue halo, so Open queue EXCLUDES blue-haloed friends.
 * - Sending does NOT trigger the daily blue halo, so Send queue INCLUDES blue-haloed friends
 *   as long as they are not holding an unopened gift from us and weren't sent to today.
 * - Friends opened today (and able to receive a gift) are promoted to Priority Bucket 1
 *   in the Send queue as "Return Gifts".
 */
export function buildSessionQueues({
  friends = [],
  todayKey = getLocalDateKey(),
  opensRemaining = 30,
  giftsOnHand = 0,
  sendsRemaining = null,
  strategyMode = 'evenRotation',
  skippedOpenIds = [],
  skippedSendIds = [],
  thresholds = DEFAULT_THRESHOLDS,
}) {
  const skipOpen = new Set(skippedOpenIds);
  const skipSend = new Set(skippedSendIds);

  const openLimit = Math.max(0, Math.floor(Number(opensRemaining) || 0));
  const heldCount = Math.max(0, Math.floor(Number(giftsOnHand) || 0));
  const sendCapLeft =
    sendsRemaining === null || sendsRemaining === undefined
      ? heldCount
      : Math.max(0, Math.floor(Number(sendsRemaining) || 0));
  const sendLimit = Math.min(heldCount, sendCapLeft);
  const sendLimitedBy = sendCapLeft < heldCount ? 'dailyCap' : heldCount < sendCapLeft ? 'giftsOnHand' : 'equal';

  // OPEN QUEUE
  const openEligible = friends
    .filter((f) => {
      if (skipOpen.has(f.id)) return false;
      if (hasBlueHaloToday(f, todayKey)) return false;
      if (f.role === 'raid' && !f.hasGiftForMe) return false;
      return true;
    })
    .map((f) => {
      const score = computePriorityScore(f, strategyMode, todayKey, thresholds);
      const giftBonus = f.hasGiftForMe ? 1000 : 0;
      return {
        friend: f,
        daysQuiet: getDaysQuiet(f, todayKey),
        score: giftBonus + score,
        hasGiftForMe: Boolean(f.hasGiftForMe),
        canAlsoSend: !f.holdingMyGift && !sentToday(f, todayKey) && f.role !== 'raid',
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.friend.name.localeCompare(b.friend.name);
    });

  // SEND QUEUE
  const sendEligible = friends
    .filter((f) => {
      if (skipSend.has(f.id)) return false;
      if (f.holdingMyGift) return false;
      if (sentToday(f, todayKey)) return false;
      if (f.role === 'raid') return false;
      return true;
    })
    .map((f) => {
      const isReturnGift = openedToday(f, todayKey);
      const score = computePriorityScore(f, strategyMode, todayKey, thresholds);
      return {
        friend: f,
        daysQuiet: getDaysQuiet(f, todayKey),
        isReturnGift,
        hasBlueHalo: hasBlueHaloToday(f, todayKey),
        score: (isReturnGift ? 2000 : 0) + score,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.friend.name.localeCompare(b.friend.name);
    });

  return {
    openQueue: openEligible.slice(0, openLimit),
    openTotalEligible: openEligible.length,
    sendQueue: sendEligible.slice(0, sendLimit),
    sendTotalEligible: sendEligible.length,
    effectiveSendLimit: sendLimit,
    sendLimitedBy,
    returnGiftCount: sendEligible.filter((item) => item.isReturnGift).length,
  };
}

/**
 * Evaluate the Conservative 3-Tier Trim Funnel:
 *   - needsCheck: quiet past tier checkDays OR holding gift >= 14d with no recent check
 *   - watchList: quiet past tier watchDays OR single 2+ days check OR prolonged gift hold
 *   - safeTrim: NOT protected, past tier trimDays, and (for Ultra/Best/Forever)
 *               confirmed dormant via zero-delta stat snapshot (>=14d) OR 2+ dated '2plus' checks (>=7d apart)
 */
export function evaluateTrimAudit(friends = [], todayKey = getLocalDateKey(), customThresholds = DEFAULT_THRESHOLDS) {
  const thresholds = {
    ...DEFAULT_THRESHOLDS,
    ...customThresholds,
    low: { ...DEFAULT_THRESHOLDS.low, ...(customThresholds?.low || {}) },
    great: { ...DEFAULT_THRESHOLDS.great, ...(customThresholds?.great || {}) },
    ultra: { ...DEFAULT_THRESHOLDS.ultra, ...(customThresholds?.ultra || {}) },
    high: { ...DEFAULT_THRESHOLDS.high, ...(customThresholds?.high || {}) },
  };

  const needsCheck = [];
  const watchList = [];
  const safeTrim = [];
  const protectedCount = friends.filter((f) => f.protected).length;

  for (const friend of friends) {
    const band = getThresholdBand(friend.tier, thresholds);
    const tierMeta = getTierMeta(friend.tier);
    const daysQuiet = getDaysQuiet(friend, todayKey);
    const holdDays = getGiftHoldDays(friend, todayKey);
    const delta = computeSnapshotDelta(friend.snapshots, thresholds.snapshotMinGapDays);

    // Count distinct dated "2plus" checks
    const twoPlusChecks = (friend.checkHistory || [])
      .filter((c) => c && isValidDateKey(c.date) && (c.recentCatchStatus === '2plus' || c.scopelyLoginStatus === '2plus'))
      .sort((a, b) => a.date.localeCompare(b.date));

    const hasRepeatedTwoPlus =
      twoPlusChecks.length >= 2 &&
      (daysBetween(twoPlusChecks[0].date, twoPlusChecks[twoPlusChecks.length - 1].date) || 0) >=
        thresholds.repeatCheckMinGapDays;

    const latestCheck = (friend.checkHistory || []).length
      ? [...friend.checkHistory].sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(-1)[0]
      : null;
    const daysSinceCheck = latestCheck ? daysBetween(latestCheck.date, todayKey) : null;
    const hasRecentActiveSignal =
      delta.isActive ||
      friend.recentCatchStatus === 'today' ||
      friend.scopelyLoginStatus === 'recent';

    const confirmedDormant = delta.isDormant || hasRepeatedTwoPlus;
    const hasSingleTwoPlus =
      friend.recentCatchStatus === '2plus' || friend.scopelyLoginStatus === '2plus' || twoPlusChecks.length === 1;

    const isHighTier = friend.tier >= 3; // Ultra / Best / Forever require confirmation before Safe Trim
    const reasons = [];

    if (daysQuiet >= band.trimDays) reasons.push(`Quiet ${daysQuiet}d (≥${band.trimDays}d)`);
    else if (daysQuiet >= band.watchDays) reasons.push(`Quiet ${daysQuiet}d (≥${band.watchDays}d)`);
    else if (daysQuiet >= band.checkDays) reasons.push(`Quiet ${daysQuiet}d (≥${band.checkDays}d)`);

    if (holdDays >= band.holdWatchDays) reasons.push(`Gift unopened ${holdDays}d`);
    else if (holdDays >= thresholds.holdCheckDays) reasons.push(`Gift waiting ${holdDays}d`);

    if (delta.isDormant) reasons.push(`0 stat change over ${delta.gapDays}d`);
    else if (delta.isActive) reasons.push(`Active stat gain (+${delta.caughtDelta ?? 0} caught / +${delta.distanceDelta ?? 0} km)`);

    if (hasRepeatedTwoPlus) reasons.push('2+ checks showed 2+ days ago');
    else if (hasSingleTwoPlus) reasons.push('Check showed 2+ days ago');

    // Protected friends are never recommended for Safe Trim
    if (friend.protected) {
      continue;
    }

    // Confirmed active via stat snapshot recently? Do not nag for trim unless extremely quiet
    if (delta.isActive && daysQuiet < band.trimDays) {
      continue;
    }

    const entry = {
      friend,
      daysQuiet,
      holdDays,
      delta,
      confirmedDormant,
      hasRepeatedTwoPlus,
      hasSingleTwoPlus,
      reasons,
      prompt: '',
      confidence: confirmedDormant ? 'Confirmed Dormant' : daysQuiet >= band.trimDays ? 'Stalled Low Tier' : 'Needs Review',
    };

    // Tier 3: Safe Trim Candidate
    const meetsTimeForTrim = daysQuiet >= band.trimDays || holdDays >= band.holdWatchDays * 1.5;
    if (meetsTimeForTrim && (!isHighTier || confirmedDormant)) {
      entry.prompt = isHighTier
        ? `${tierMeta.short} confirmed dormant (${reasons.join(' • ')})`
        : `${tierMeta.short} stalled past ${band.trimDays}d`;
      safeTrim.push(entry);
      continue;
    }

    // Tier 2: Watch List
    const meetsWatch =
      daysQuiet >= band.watchDays ||
      holdDays >= band.holdWatchDays ||
      (daysQuiet >= band.checkDays && hasSingleTwoPlus);

    if (meetsWatch) {
      entry.prompt = isHighTier && meetsTimeForTrim && !confirmedDormant
        ? `${tierMeta.short} past ${band.trimDays}d — needs 1 dormant confirmation (stat snapshot or 2nd 2+ day check)`
        : `Monitor before trimming — ${hasSingleTwoPlus ? 're-check in 7d or log stats' : 'check Recently Caught / Scopely login'}`;
      watchList.push(entry);
      continue;
    }

    // Tier 1: Needs Check
    const needsSignalCheck =
      daysQuiet >= band.checkDays ||
      holdDays >= thresholds.holdCheckDays ||
      (hasSingleTwoPlus && (daysSinceCheck === null || daysSinceCheck >= thresholds.repeatCheckMinGapDays));

    if (needsSignalCheck && !(hasRecentActiveSignal && daysQuiet < band.checkDays)) {
      entry.prompt = `${tierMeta.short} quiet ${daysQuiet}d — check Recently Caught, Scopely login, or log optional stats`;
      needsCheck.push(entry);
    }
  }

  const byStaleness = (a, b) => {
    if (b.daysQuiet !== a.daysQuiet) return b.daysQuiet - a.daysQuiet;
    if (b.holdDays !== a.holdDays) return b.holdDays - a.holdDays;
    return a.friend.name.localeCompare(b.friend.name);
  };

  needsCheck.sort(byStaleness);
  watchList.sort(byStaleness);
  safeTrim.sort(byStaleness);

  return {
    needsCheck,
    watchList,
    safeTrim,
    protectedCount,
  };
}

// --- CSV / TEXT PASTE IMPORT & EXPORT ---

const HEADER_ALIASES = {
  name: ['name', 'pgocodename', 'codename', 'trainer', 'trainername', 'username', 'friend', 'ign'],
  userId: ['userid', 'uid'],
  nianticId: ['nianticid', 'campfireid'],
  displayName: ['displayname', 'scopelyname'],
  gamesList: ['gameslist', 'games'],
  tier: ['tier', 'level', 'friendlevel', 'friendship', 'friendshiplevel', 'fullfriendshiphearts', 'hearts'],
  daysToNext: ['daystonext', 'days', 'remaining', 'pointstonext', 'pointsuntilnextlevel', 'daysremaining', 'ptsremaining'],
  role: ['role', 'type', 'category', 'mode'],
  holdingMyGift: ['holdingmygift', 'holding', 'holdinggiftcannotreceivefromme', 'sentwaiting', 'unopenedfromme', 'giftfromme'],
  hasGiftForMe: ['hasgiftforme', 'sentgiftavailableformetoopen', 'giftwaiting', 'giftforme', 'receivedgift', 'opengift'],
  blueHaloToday: ['bluehalotoday', 'bluehalofor1222', 'bluehalo', 'halo', 'interactedtoday'],
  lastInteractionDate: ['lastinteractiondate', 'lastinteraction', 'lastactive'],
  lucky: ['lucky', 'luckyfriend'],
  irl: ['irl', 'irlfriend'],
  remoteTradeReady: ['remotetradeready', 'remotetrade'],
  protected: ['protected', 'lock', 'locked', 'keep'],
  protectTags: ['protecttags', 'tags'],
  recentCatchStatus: ['recentcatchstatus', 'recentcatch', 'recentlycaught'],
  scopelyLoginStatus: ['scopelyloginstatus', 'scopelylogin', 'lastlogin'],
  caught: ['caught', 'pokemoncaught', 'totalcaught'],
  distance: ['distance', 'distancewalked', 'km'],
  battles: ['battles', 'battleswon'],
  notes: ['notes', 'note', 'comment'],
};

function normalizeHeader(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseBool(val) {
  const s = String(val || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'x', '✓'].includes(s);
}

function parseTierValue(val, fallbackTier = 0) {
  if (val === undefined || val === null || String(val).trim() === '') return fallbackTier;
  const s = String(val).trim().toLowerCase();
  if (/^[0-5]$/.test(s)) return Number(s);
  if (s.includes('forever')) return 5;
  if (s.includes('best')) return 4;
  if (s.includes('ultra')) return 3;
  if (s.includes('great')) return 2;
  if (s.includes('good')) return 1;
  if (s.includes('new')) return 0;
  return fallbackTier;
}

function parseRoleValue(val, fallbackRole = 'both') {
  const s = String(val || '').trim().toLowerCase();
  if (!s) return fallbackRole;
  if (s.includes('raid') && !s.includes('gift') && !s.includes('both')) return 'raid';
  if (s.includes('gift') && !s.includes('raid') && !s.includes('both')) return 'gift';
  if (s.includes('both')) return 'both';
  return fallbackRole;
}

function splitCsvLine(line, delimiter = ',') {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function mapHeaders(cols) {
  const indexMap = {};
  cols.forEach((col, idx) => {
    const norm = normalizeHeader(col);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(norm) && indexMap[field] === undefined) {
        indexMap[field] = idx;
      }
    }
  });
  return indexMap;
}

/**
 * Parse CSV/TSV (with headers) OR a plain newline/comma list of trainer names.
 */
export function parseImportText(rawText, { defaultTier = 0, defaultRole = 'both', todayKey = getLocalDateKey() } = {}) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!text) return { format: 'empty', records: [], warnings: [] };

  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t') ? '\t' : ',';
  const headerCols = splitCsvLine(firstLine, delimiter);
  const headerMap = mapHeaders(headerCols);
  const looksLikeCsv = headerMap.name !== undefined && lines.length >= 1 && headerCols.length >= 2;

  const records = [];
  const warnings = [];

  if (looksLikeCsv || (headerMap.name !== undefined && headerCols.length === 1 && lines.length > 1)) {
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i], delimiter);
      const get = (field) => (headerMap[field] !== undefined ? cells[headerMap[field]] ?? '' : '');
      const name = String(get('name')).trim();
      if (!name) {
        warnings.push(`Row ${i + 1}: skipped (missing trainer name).`);
        continue;
      }

      const caughtRaw = get('caught');
      const distanceRaw = get('distance');
      const battlesRaw = get('battles');
      const hasSnapshot = [caughtRaw, distanceRaw, battlesRaw].some((v) => String(v).trim() !== '');
      const snapshots = hasSnapshot
        ? [
            {
              date: todayKey,
              caught: String(caughtRaw).trim() === '' ? null : Number(caughtRaw),
              distance: String(distanceRaw).trim() === '' ? null : Number(distanceRaw),
              battles: String(battlesRaw).trim() === '' ? null : Number(battlesRaw),
            },
          ]
        : [];

      const blueHalo = parseBool(get('blueHaloToday'));
      const rawHolding = parseBool(get('holdingMyGift'));
      const isIrl = parseBool(get('irl'));
      const lastInteractionDate = isValidDateKey(get('lastInteractionDate'))
        ? get('lastInteractionDate')
        : blueHalo
          ? todayKey
          : null;
      // If blue halo + holding are both true today, treat as sent-today (auto-clears tomorrow)
      const lastSentDate = blueHalo && rawHolding ? todayKey : null;
      const holdingMyGift = rawHolding && !(blueHalo && rawHolding);

      const tagsRaw = get('protectTags');
      const protectTags = tagsRaw
        ? String(tagsRaw).split(/[;|]/).map((s) => s.trim().toLowerCase()).filter(Boolean)
        : [];
      if (isIrl && !protectTags.includes('irl')) protectTags.push('irl');

      records.push(
        createFriend(
          {
            name,
            userId: get('userId'),
            nianticId: get('nianticId'),
            displayName: get('displayName'),
            gamesList: get('gamesList'),
            tier: parseTierValue(get('tier'), defaultTier),
            daysToNext: get('daysToNext'),
            role: parseRoleValue(get('role'), defaultRole),
            holdingMyGift,
            hasGiftForMe: parseBool(get('hasGiftForMe')),
            lastInteractionDate,
            lastSentDate,
            lastOpenedDate: null,
            lucky: parseBool(get('lucky')),
            remoteTradeReady: parseBool(get('remoteTradeReady')),
            protected: parseBool(get('protected')) || protectTags.length > 0,
            protectTags,
            recentCatchStatus: get('recentCatchStatus') || 'unknown',
            scopelyLoginStatus: get('scopelyLoginStatus') || 'unknown',
            snapshots,
            notes: get('notes'),
          },
          todayKey
        )
      );
    }

    return { format: 'csv', records, warnings };
  }

  // Plain list fallback (newline or comma separated trainer names)
  const names = text
    .split(/[\n,]+/)
    .map((n) => n.trim())
    .filter(Boolean);

  for (const name of names) {
    records.push(createFriend({ name, tier: defaultTier, role: defaultRole }, todayKey));
  }

  return { format: 'list', records, warnings };
}

/**
 * Merge parsed records into existing roster with case-insensitive name deduplication.
 */
export function mergeImportedFriends(existingFriends, importedRecords, { duplicateMode = 'merge' } = {}) {
  const result = existingFriends.map((f) => ({ ...f }));
  const indexByName = new Map();
  result.forEach((f, idx) => indexByName.set(f.name.toLowerCase(), idx));

  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const rec of importedRecords) {
    const key = rec.name.toLowerCase();
    if (indexByName.has(key)) {
      if (duplicateMode === 'skip') {
        skipped++;
        continue;
      }
      const idx = indexByName.get(key);
      const existing = result[idx];
      const mergedSnapshots = [...(existing.snapshots || [])];
      if (Array.isArray(rec.snapshots) && rec.snapshots.length) {
        for (const s of rec.snapshots) {
          const dupIdx = mergedSnapshots.findIndex((es) => es.date === s.date);
          if (dupIdx >= 0) mergedSnapshots[dupIdx] = s;
          else mergedSnapshots.push(s);
        }
      }
      result[idx] = {
        ...existing,
        userId: rec.userId || existing.userId || '',
        nianticId: rec.nianticId || existing.nianticId || '',
        displayName: rec.displayName || existing.displayName || '',
        gamesList: rec.gamesList || existing.gamesList || '',
        tier: rec.tier ?? existing.tier,
        daysToNext: rec.daysToNext !== null ? rec.daysToNext : existing.daysToNext,
        role: rec.role || existing.role,
        holdingMyGift: rec.holdingMyGift || existing.holdingMyGift,
        holdingMyGiftSince: rec.holdingMyGift
          ? existing.holdingMyGiftSince || rec.holdingMyGiftSince
          : existing.holdingMyGiftSince,
        hasGiftForMe: rec.hasGiftForMe || existing.hasGiftForMe,
        lastInteractionDate: rec.lastInteractionDate || existing.lastInteractionDate,
        lastSentDate: rec.lastSentDate || existing.lastSentDate,
        lucky: rec.lucky || existing.lucky,
        remoteTradeReady: rec.remoteTradeReady || existing.remoteTradeReady,
        protected: rec.protected || existing.protected,
        protectTags: [...new Set([...(existing.protectTags || []), ...(rec.protectTags || [])])],
        recentCatchStatus: rec.recentCatchStatus !== 'unknown' ? rec.recentCatchStatus : existing.recentCatchStatus,
        scopelyLoginStatus: rec.scopelyLoginStatus !== 'unknown' ? rec.scopelyLoginStatus : existing.scopelyLoginStatus,
        snapshots: mergedSnapshots,
        notes: rec.notes || existing.notes,
      };
      updated++;
    } else {
      indexByName.set(key, result.length);
      result.push(rec);
      added++;
    }
  }

  return { friends: result, added, updated, skipped };
}

function escapeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function getCsvTemplate() {
  const headers = [
    'name',
    'tier',
    'daysToNext',
    'role',
    'hasGiftForMe',
    'holdingMyGift',
    'blueHaloToday',
    'lucky',
    'remoteTradeReady',
    'protected',
    'protectTags',
    'recentCatchStatus',
    'scopelyLoginStatus',
    'caught',
    'distance',
    'battles',
    'notes',
  ];
  const sampleRows = [
    ['TrainerAlpha', '4', '45', 'both', 'true', 'false', 'false', 'false', 'false', 'true', 'irl', 'today', 'recent', '12450', '1842.5', '320', 'Local raid buddy'],
    ['TrainerBeta', '3', '18', 'gift', 'false', 'true', 'true', 'false', 'false', 'false', '', 'unknown', 'unknown', '', '', '', 'Sent gift earlier'],
    ['TrainerGamma', '5', '90', 'raid', 'false', 'false', 'false', 'true', 'true', 'true', 'remote-trade;raid', 'today', 'recent', '', '', '', 'Has unused remote trade'],
  ];
  return [headers.join(','), ...sampleRows.map((r) => r.map(escapeCsvCell).join(','))].join('\n');
}

/**
 * Apply a bulk patch to all selected friend IDs.
 * Supports: tier, role, hasGiftForMe, holdingMyGift, blueHaloToday, sentToday, lucky,
 *           protected, addProtectTag, removeProtectTag
 */
export function applyBulkEdit(friends = [], selectedIds = [], patch = {}, todayKey = getLocalDateKey()) {
  const idSet = new Set(selectedIds);
  if (idSet.size === 0) return { friends, updatedCount: 0 };

  let updatedCount = 0;
  const nextFriends = friends.map((f) => {
    if (!idSet.has(f.id)) return f;
    updatedCount++;
    let next = { ...f };

    if (patch.tier !== undefined && patch.tier !== null && patch.tier !== '') {
      const t = Math.max(0, Math.min(5, Math.floor(Number(patch.tier))));
      next.tier = t;
      if (t !== 5) next.remoteTradeReady = false;
    }
    if (patch.role && ['gift', 'raid', 'both'].includes(patch.role)) {
      next.role = patch.role;
    }
    if (typeof patch.hasGiftForMe === 'boolean') {
      next.hasGiftForMe = patch.hasGiftForMe;
    }
    if (typeof patch.holdingMyGift === 'boolean') {
      next.holdingMyGift = patch.holdingMyGift;
      next.holdingMyGiftSince = patch.holdingMyGift ? next.holdingMyGiftSince || todayKey : null;
    }
    if (patch.blueHaloToday === true) {
      const wasHalo = hasBlueHaloToday(next, todayKey);
      next.lastInteractionDate = todayKey;
      if (!wasHalo) next = advanceFriendshipPoints(next, 1);
    } else if (patch.blueHaloToday === false && next.lastInteractionDate === todayKey) {
      next.lastInteractionDate = null;
    }
    if (patch.sentToday === true) {
      next.lastSentDate = todayKey;
    } else if (patch.sentToday === false && next.lastSentDate === todayKey) {
      next.lastSentDate = null;
    }
    if (typeof patch.lucky === 'boolean') {
      next.lucky = patch.lucky;
    }
    if (typeof patch.protected === 'boolean') {
      next.protected = patch.protected;
      if (patch.protected && !(next.protectTags || []).length) {
        next.protectTags = ['manual'];
      } else if (!patch.protected) {
        next.protectTags = [];
      }
    }
    if (patch.addProtectTag) {
      const tags = new Set(next.protectTags || []);
      tags.add(patch.addProtectTag);
      next.protectTags = [...tags];
      next.protected = true;
    }
    if (patch.removeProtectTag) {
      next.protectTags = (next.protectTags || []).filter((t) => t !== patch.removeProtectTag);
      next.protected = next.protectTags.length > 0;
    }

    return next;
  });

  return { friends: nextFriends, updatedCount };
}

/**
 * Pure single-field inline edit mutator used by Inline Bulk Edit Mode.
 * Supported fields:
 *   'tier' | 'daysToNext' | 'hasGiftForMe' | 'holdingMyGift' | 'sentToday'
 *   | 'blueHaloToday' | 'irlLock' | 'lucky' | 'raidOnly'
 *
 * Note: Toggling 'blueHaloToday' sets/clears lastInteractionDate directly without
 * mutating daysToNext, so manual entry of ground-truth days from PoGo never drifts.
 */
export function applyInlineEdit(friend, field, value, todayKey = getLocalDateKey()) {
  const next = { ...friend };

  switch (field) {
    case 'tier': {
      const t = Math.max(0, Math.min(5, Number.isFinite(Number(value)) ? Math.floor(Number(value)) : 0));
      next.tier = t;
      next.tierConfirmed = true;
      if (t !== 5) next.remoteTradeReady = false;
      break;
    }
    case 'daysToNext': {
      if (value === null || value === undefined || String(value).trim() === '') {
        next.daysToNext = null;
      } else {
        const n = Math.floor(Number(value));
        next.daysToNext = Number.isFinite(n) ? Math.max(0, Math.min(180, n)) : null;
      }
      break;
    }
    case 'hasGiftForMe': {
      next.hasGiftForMe = Boolean(value);
      break;
    }
    case 'holdingMyGift': {
      const holding = Boolean(value);
      next.holdingMyGift = holding;
      next.holdingMyGiftSince = holding ? next.holdingMyGiftSince || todayKey : null;
      break;
    }
    case 'sentToday': {
      next.lastSentDate = Boolean(value) ? todayKey : null;
      break;
    }
    case 'blueHaloToday': {
      next.lastInteractionDate = Boolean(value) ? todayKey : null;
      break;
    }
    case 'irlLock': {
      const currentTags = Array.isArray(next.protectTags) ? [...next.protectTags] : [];
      const hasIrl = currentTags.includes('irl');
      const wantIrl = Boolean(value);
      let nextTags = currentTags;
      if (wantIrl && !hasIrl) {
        nextTags = [...currentTags, 'irl'];
      } else if (!wantIrl && hasIrl) {
        nextTags = currentTags.filter((t) => t !== 'irl');
      }
      next.protectTags = nextTags;
      next.protected = nextTags.length > 0;
      break;
    }
    case 'lucky': {
      next.lucky = Boolean(value);
      break;
    }
    case 'raidOnly': {
      next.role = Boolean(value) ? 'raid' : 'both';
      break;
    }
    default:
      break;
  }

  return next;
}

// --- DATA AUDIT (MISSING DATA & A-Z VERIFICATION) ---

export function isTierConfirmed(friend) {
  if (!friend) return false;
  if (typeof friend.tierConfirmed === 'boolean') return friend.tierConfirmed;
  return (Number(friend.tier) || 0) > 0;
}

/**
 * Evaluate missing data for a friend with Gift & Trim Core First weighting:
 * - Unconfirmed/unset Friendship Hearts: +40 (core)
 * - Missing Days Until Next Level: +30 (core)
 * - Unknown Recently Caught (only if quiet >= 14d or holdingMyGift): +15 (trim)
 * - Unknown Scopely Last Login (only if quiet >= 14d or holdingMyGift): +15 (trim)
 * - Optional review hints ((?) or blank displayName): +5 / +3 (non-blocking)
 */
export function evaluateMissingData(friend, todayKey = getLocalDateKey()) {
  const missingFields = [];
  const missingLabels = [];
  const hints = [];
  let score = 0;

  if (!isTierConfirmed(friend)) {
    score += 40;
    missingFields.push('tier');
    missingLabels.push('Friendship Hearts');
  }

  if (friend.daysToNext === null || friend.daysToNext === undefined || friend.daysToNext === '') {
    score += 30;
    missingFields.push('daysToNext');
    missingLabels.push('Days Left');
  }

  const daysQuiet = getDaysQuiet(friend, todayKey);
  const needsActivitySignal = Boolean(friend.holdingMyGift) || daysQuiet >= 14;
  if (needsActivitySignal) {
    if (!friend.recentCatchStatus || friend.recentCatchStatus === 'unknown') {
      score += 15;
      missingFields.push('recentCatchStatus');
      missingLabels.push('Recently Caught');
    }
    if (!friend.scopelyLoginStatus || friend.scopelyLoginStatus === 'unknown') {
      score += 15;
      missingFields.push('scopelyLoginStatus');
      missingLabels.push('Scopely Last Login');
    }
  }

  if ((friend.name || '').includes('(?)') || friend.userId === 'N/A') {
    score += 5;
    hints.push('Flagged extraneous/unknown account');
  }
  if (!friend.displayName) {
    score += 3;
    hints.push('No Display Name recorded');
  }

  return {
    score,
    hasCoreMissing: missingFields.includes('tier') || missingFields.includes('daysToNext'),
    hasMissing: missingFields.length > 0,
    missingFields,
    missingLabels,
    hints,
  };
}

/**
 * Build Missing Data Audit queue sorted by highest missing-data score first,
 * tie-broken alphabetically by trainer name.
 */
export function buildMissingDataQueue(friends = [], todayKey = getLocalDateKey(), skippedIds = []) {
  const skipSet = new Set(skippedIds);
  const scored = friends.map((friend) => ({
    friend,
    audit: evaluateMissingData(friend, todayKey),
  }));

  const allMissing = scored.filter((item) => item.audit.hasMissing);
  const coreMissingCount = scored.filter((item) => item.audit.hasCoreMissing).length;
  const unsetHeartsCount = scored.filter((item) => item.audit.missingFields.includes('tier')).length;
  const missingDaysCount = scored.filter((item) => item.audit.missingFields.includes('daysToNext')).length;

  const queue = allMissing
    .filter((item) => !skipSet.has(item.friend.id))
    .sort((a, b) => {
      if (b.audit.score !== a.audit.score) return b.audit.score - a.audit.score;
      return a.friend.name.localeCompare(b.friend.name, undefined, { sensitivity: 'base' });
    });

  return {
    queue,
    totalMissing: allMissing.length,
    coreMissingCount,
    unsetHeartsCount,
    missingDaysCount,
    completeCount: friends.length - allMissing.length,
  };
}

/**
 * Return all friends sorted alphabetically (case-insensitive by PGO codename).
 */
export function getAlphabeticalFriends(friends = []) {
  return [...friends].sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })
  );
}

/**
 * Resolve saved cursor name to an index in the alphabetically sorted list.
 * Survives additions, renames, or deletions cleanly.
 */
export function findAzIndex(sortedFriends = [], cursorName = '') {
  if (!sortedFriends.length) return 0;
  if (!cursorName) return 0;
  const target = String(cursorName).trim();
  const exactIdx = sortedFriends.findIndex(
    (f) => String(f.name || '').localeCompare(target, undefined, { sensitivity: 'base' }) === 0
  );
  if (exactIdx >= 0) return exactIdx;

  // Find first friend alphabetically after the deleted/renamed cursor name
  const nextIdx = sortedFriends.findIndex(
    (f) => String(f.name || '').localeCompare(target, undefined, { sensitivity: 'base' }) > 0
  );
  return nextIdx >= 0 ? nextIdx : 0;
}

/**
 * Find index of first friend starting with the requested letter ('A'-'Z' or '#' for non-alpha).
 */
export function findAzLetterIndex(sortedFriends = [], letter = 'A') {
  if (!sortedFriends.length) return 0;
  if (letter === '#') {
    const idx = sortedFriends.findIndex((f) => !/^[a-z]/i.test(String(f.name || '')));
    return idx >= 0 ? idx : 0;
  }
  const upper = String(letter || 'A').toUpperCase();
  const exactIdx = sortedFriends.findIndex((f) => String(f.name || '').toUpperCase().startsWith(upper));
  if (exactIdx >= 0) return exactIdx;

  const afterIdx = sortedFriends.findIndex((f) => {
    const first = String(f.name || '').charAt(0).toUpperCase();
    return /^[A-Z]$/.test(first) && first > upper;
  });
  return afterIdx >= 0 ? afterIdx : sortedFriends.length - 1;
}

/**
 * Apply all edits from a Data Audit stepper card draft and stamp lastAuditedDate + tierConfirmed.
 */
export function applyAuditCardSave(friend, draft = {}, todayKey = getLocalDateKey()) {
  let next = { ...friend };

  if (draft.tier !== undefined) next = applyInlineEdit(next, 'tier', draft.tier, todayKey);
  if (draft.daysToNext !== undefined) next = applyInlineEdit(next, 'daysToNext', draft.daysToNext, todayKey);
  if (draft.hasGiftForMe !== undefined) next = applyInlineEdit(next, 'hasGiftForMe', draft.hasGiftForMe, todayKey);
  if (draft.holdingMyGift !== undefined) next = applyInlineEdit(next, 'holdingMyGift', draft.holdingMyGift, todayKey);
  if (draft.sentToday !== undefined) next = applyInlineEdit(next, 'sentToday', draft.sentToday, todayKey);
  if (draft.blueHaloToday !== undefined) next = applyInlineEdit(next, 'blueHaloToday', draft.blueHaloToday, todayKey);
  if (draft.irlLock !== undefined) next = applyInlineEdit(next, 'irlLock', draft.irlLock, todayKey);
  if (draft.lucky !== undefined) next = applyInlineEdit(next, 'lucky', draft.lucky, todayKey);
  if (draft.raidOnly !== undefined) next = applyInlineEdit(next, 'raidOnly', draft.raidOnly, todayKey);

  if (typeof draft.name === 'string' && draft.name.trim()) {
    next.name = draft.name.trim();
  }
  if (typeof draft.displayName === 'string') {
    next.displayName = draft.displayName.trim();
  }
  if (typeof draft.nianticId === 'string') {
    next.nianticId = draft.nianticId.trim();
  }
  if (typeof draft.notes === 'string') {
    next.notes = draft.notes;
  }

  const catchStatus = ['today', 'yesterday', '2plus', 'hidden', 'unknown'].includes(draft.recentCatchStatus)
    ? draft.recentCatchStatus
    : next.recentCatchStatus || 'unknown';
  const loginStatus = ['recent', '2plus', 'unknown'].includes(draft.scopelyLoginStatus)
    ? draft.scopelyLoginStatus
    : next.scopelyLoginStatus || 'unknown';

  const statusChanged = catchStatus !== next.recentCatchStatus || loginStatus !== next.scopelyLoginStatus;
  next.recentCatchStatus = catchStatus;
  next.scopelyLoginStatus = loginStatus;

  if (statusChanged && (catchStatus !== 'unknown' || loginStatus !== 'unknown')) {
    next.checkHistory = [
      ...(next.checkHistory || []),
      { date: todayKey, recentCatchStatus: catchStatus, scopelyLoginStatus: loginStatus },
    ];
  }

  const caughtRaw = draft.snapCaught !== undefined ? String(draft.snapCaught).trim() : '';
  const distRaw = draft.snapDistance !== undefined ? String(draft.snapDistance).trim() : '';
  const batRaw = draft.snapBattles !== undefined ? String(draft.snapBattles).trim() : '';
  if (caughtRaw !== '' || distRaw !== '' || batRaw !== '') {
    const snap = {
      date: todayKey,
      caught: caughtRaw === '' ? null : Number(caughtRaw),
      distance: distRaw === '' ? null : Number(distRaw),
      battles: batRaw === '' ? null : Number(batRaw),
    };
    const nextSnaps = [...(next.snapshots || [])];
    const dupIdx = nextSnaps.findIndex((s) => s.date === todayKey);
    if (dupIdx >= 0) nextSnaps[dupIdx] = snap;
    else nextSnaps.push(snap);
    next.snapshots = nextSnaps;
  }

  next.tierConfirmed = true;
  next.lastAuditedDate = todayKey;

  return next;
}

export function exportFriendsCsv(friends = [], todayKey = getLocalDateKey()) {
  const headers = [
    'name',
    'userId',
    'nianticId',
    'displayName',
    'gamesList',
    'tier',
    'daysToNext',
    'role',
    'hasGiftForMe',
    'holdingMyGift',
    'sentToday',
    'blueHaloToday',
    'lastInteractionDate',
    'lucky',
    'remoteTradeReady',
    'protected',
    'protectTags',
    'recentCatchStatus',
    'scopelyLoginStatus',
    'caught',
    'distance',
    'battles',
    'notes',
  ];

  const rows = friends.map((f) => {
    const latestSnap = (f.snapshots || []).length
      ? [...f.snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(-1)[0]
      : null;
    return [
      f.name,
      f.userId || '',
      f.nianticId || '',
      f.displayName || '',
      f.gamesList || '',
      f.tier,
      f.daysToNext ?? '',
      f.role,
      f.hasGiftForMe ? 'true' : 'false',
      f.holdingMyGift ? 'true' : 'false',
      sentToday(f, todayKey) ? 'true' : 'false',
      hasBlueHaloToday(f, todayKey) ? 'true' : 'false',
      f.lastInteractionDate || '',
      f.lucky ? 'true' : 'false',
      f.remoteTradeReady ? 'true' : 'false',
      f.protected ? 'true' : 'false',
      (f.protectTags || []).join(';'),
      f.recentCatchStatus || 'unknown',
      f.scopelyLoginStatus || 'unknown',
      latestSnap?.caught ?? '',
      latestSnap?.distance ?? '',
      latestSnap?.battles ?? '',
      f.notes || '',
    ].map(escapeCsvCell).join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}
