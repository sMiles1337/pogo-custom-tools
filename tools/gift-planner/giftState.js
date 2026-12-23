// Persisted State, Shadow Level Sync & Undo Stack for Friend & Gift Planner
// Zero hardcoded personal data: starts clean on a new browser while preserving 100% of existing localStorage rosters.
import { LEGACY_SHADOW_KEY } from '../../js/storage.js';
import { getLevelInfo } from '../shadow-level/levelData.js';
import { cloneDefaultThresholds, getLocalDateKey, isValidDateKey } from './giftLogic.js';

export const GIFT_STORAGE_KEY = 'pogo_gift_planner_data';

export const DEFAULT_GIFT_STATE = {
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
  base.session.date = todayKey;

  try {
    const raw = localStorage.getItem(GIFT_STORAGE_KEY);
    if (!raw) {
      return base;
    }

    const parsed = JSON.parse(raw);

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
