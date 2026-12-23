// Persisted State, Initial Seed Loading, Shadow Level Sync & Undo Stack for Friend & Gift Planner
import { LEGACY_SHADOW_KEY } from '../../js/storage.js';
import { getLevelInfo } from '../shadow-level/levelData.js';
import { cloneDefaultThresholds, getEffectiveCaps, getLocalDateKey, isValidDateKey } from './giftLogic.js';
import { SEED_DATE, SEED_FRIENDS, SEED_VERSION } from './seedData.js';

export const GIFT_STORAGE_KEY = 'pogo_gift_planner_data';

export const DEFAULT_GIFT_STATE = {
  seedVersion: SEED_VERSION,
  activeTab: 'session', // 'session' | 'roster' | 'dataAudit' | 'audit' | 'settings'
  settings: {
    trainerLevel: 70,
    syncShadowLevel: true,
    goPassActive: true,
    goPassHoldBonus: 20,
    goPassOpenBonus: 10,
    goPassSendBonus: 25,
    customHoldCap: null,
    customOpenCap: null,
    customSendCap: null,
    strategyMode: 'evenRotation', // 'evenRotation' | 'catchUpLowest' | 'closestMilestone'
    thresholds: cloneDefaultThresholds(),
  },
  session: {
    date: getLocalDateKey(),
    giftsOnHand: 40,
    sendsUsedToday: 0,
    opensUsedToday: 0,
    skippedOpenIds: [],
    skippedSendIds: [],
  },
  dataAudit: {
    subMode: 'missing', // 'missing' | 'az'
    azCursorName: '',
    azReviewedIds: [],
    missingSkippedIds: [],
  },
  friends: [],
};

export function cloneDefaultGiftState() {
  return JSON.parse(JSON.stringify(DEFAULT_GIFT_STATE));
}

export function buildSeededGiftState(todayKey = getLocalDateKey()) {
  const base = cloneDefaultGiftState();
  const caps = getEffectiveCaps(base.settings);
  base.seedVersion = SEED_VERSION;
  base.session.date = todayKey;
  base.session.giftsOnHand = 40; // User still holds gifts in bag; editable anytime
  // On 2026-12-22 the user already maxed out daily sends; resets to 0 on future dates
  base.session.sendsUsedToday = todayKey === SEED_DATE ? caps.dailySendCap : 0;
  base.friends = JSON.parse(JSON.stringify(SEED_FRIENDS)).map((f) => ({
    ...f,
    tierConfirmed: (Number(f.tier) || 0) > 0,
    lastAuditedDate: null,
  }));
  return base;
}

export function readShadowTrackerLevel() {
  try {
    const raw = localStorage.getItem(LEGACY_SHADOW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.xp === 'number') {
      const info = getLevelInfo(parsed.xp);
      return info?.currentLevel ?? null;
    }
  } catch {
    // ignore
  }
  return null;
}

export function loadGiftState(todayKey = getLocalDateKey()) {
  const base = cloneDefaultGiftState();
  try {
    const raw = localStorage.getItem(GIFT_STORAGE_KEY);
    if (!raw) {
      // Auto-seed with the user's initial 477-friend dataset on first load
      const seeded = buildSeededGiftState(todayKey);
      saveGiftState(seeded);
      return seeded;
    }

    const parsed = JSON.parse(raw);

    // If user previously visited with an empty list before seed was bundled, auto-seed once
    if ((!Array.isArray(parsed.friends) || parsed.friends.length === 0) && !parsed.seedVersion) {
      const seeded = buildSeededGiftState(todayKey);
      saveGiftState(seeded);
      return seeded;
    }

    const mergedThresholds = {
      ...cloneDefaultThresholds(),
      ...(parsed.settings?.thresholds || {}),
      low: { ...base.settings.thresholds.low, ...(parsed.settings?.thresholds?.low || {}) },
      great: { ...base.settings.thresholds.great, ...(parsed.settings?.thresholds?.great || {}) },
      ultra: { ...base.settings.thresholds.ultra, ...(parsed.settings?.thresholds?.ultra || {}) },
      high: { ...base.settings.thresholds.high, ...(parsed.settings?.thresholds?.high || {}) },
    };

    const settings = {
      ...base.settings,
      ...(parsed.settings || {}),
      thresholds: mergedThresholds,
    };

    const savedSession = parsed.session || {};
    const sameDay = savedSession.date === todayKey;
    const session = {
      date: todayKey,
      giftsOnHand: Number.isFinite(Number(savedSession.giftsOnHand))
        ? Math.max(0, Math.floor(Number(savedSession.giftsOnHand)))
        : base.session.giftsOnHand,
      sendsUsedToday: sameDay ? Math.max(0, Math.floor(Number(savedSession.sendsUsedToday) || 0)) : 0,
      opensUsedToday: sameDay ? Math.max(0, Math.floor(Number(savedSession.opensUsedToday) || 0)) : 0,
      skippedOpenIds: sameDay && Array.isArray(savedSession.skippedOpenIds) ? savedSession.skippedOpenIds : [],
      skippedSendIds: sameDay && Array.isArray(savedSession.skippedSendIds) ? savedSession.skippedSendIds : [],
    };

    const savedDataAudit = parsed.dataAudit || {};
    const dataAudit = {
      subMode: ['missing', 'az'].includes(savedDataAudit.subMode) ? savedDataAudit.subMode : 'missing',
      azCursorName: typeof savedDataAudit.azCursorName === 'string' ? savedDataAudit.azCursorName : '',
      azReviewedIds: Array.isArray(savedDataAudit.azReviewedIds) ? savedDataAudit.azReviewedIds : [],
      missingSkippedIds: sameDay && Array.isArray(savedDataAudit.missingSkippedIds)
        ? savedDataAudit.missingSkippedIds
        : [],
    };

    const friends = Array.isArray(parsed.friends)
      ? parsed.friends.map((f) => ({
          ...f,
          tierConfirmed: typeof f.tierConfirmed === 'boolean' ? f.tierConfirmed : (Number(f.tier) || 0) > 0,
          lastAuditedDate: isValidDateKey(f.lastAuditedDate) ? f.lastAuditedDate : null,
        }))
      : [];

    return {
      seedVersion: parsed.seedVersion || SEED_VERSION,
      activeTab: ['session', 'roster', 'dataAudit', 'audit', 'settings'].includes(parsed.activeTab)
        ? parsed.activeTab
        : 'session',
      settings,
      session,
      dataAudit,
      friends,
    };
  } catch (err) {
    console.error('Failed to load gift planner state', err);
  }
  return base;
}

export function saveGiftState(state) {
  try {
    localStorage.setItem(GIFT_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save gift planner state', err);
  }
}

export function createUndoStack(maxSize = 15) {
  const stack = [];
  return {
    push(snapshot) {
      stack.push(JSON.stringify(snapshot));
      if (stack.length > maxSize) stack.shift();
    },
    pop() {
      if (!stack.length) return null;
      return JSON.parse(stack.pop());
    },
    clear() {
      stack.length = 0;
    },
    get size() {
      return stack.length;
    },
  };
}
