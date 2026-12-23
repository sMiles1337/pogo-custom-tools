// Global Preferences, Theme Persistence & Sturdy Unified Multi-Tool Local Backup/Restore
// Pure envelope/checksum/inspection helpers are decoupled from localStorage for Node unit testing.

export const PREFS_KEY = 'pogo_toolkit_prefs';
export const LEGACY_SHADOW_KEY = 'pogo_shadow_tracker_data';
export const PRE_IMPORT_ROLLBACK_KEY = 'pogo_toolkit_pre_import_rollback';
export const VALID_THEMES = ['shadow', 'purified', 'mystic', 'valor', 'instinct'];
export const BACKUP_STALE_DAYS = 7;

const DEFAULT_PREFS = {
  theme: 'shadow',
  lastRoute: '',
  lastBackupAt: null,
};

/**
 * Deterministic 32-bit FNV-1a hex checksum for verifying local backup integrity.
 */
export function computePayloadChecksum(data) {
  const str = JSON.stringify(data);
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build a human-readable summary manifest from tool payloads.
 */
export function summarizeToolPayloads(toolPayloads = {}) {
  const toolsIncluded = Object.keys(toolPayloads).filter((k) => toolPayloads[k] !== undefined && toolPayloads[k] !== null);
  const giftData = toolPayloads['gift-planner'];
  const shadowData = toolPayloads['shadow-level'];
  const catchData = toolPayloads['catch-calc'];

  return {
    toolsIncluded,
    friendCount: Array.isArray(giftData?.friends) ? giftData.friends.length : null,
    shadowLevelXP: typeof shadowData?.xp === 'number' ? shadowData.xp : null,
    hasCatchSettings: Boolean(catchData && typeof catchData === 'object'),
  };
}

/**
 * Pure helper to wrap tool payloads + prefs into a verified pogo-toolkit-v3 envelope.
 */
export function buildBackupEnvelope({ prefs = DEFAULT_PREFS, tools = {}, exportedAt = new Date().toISOString() } = {}) {
  const cleanPrefs = {
    theme: VALID_THEMES.includes(prefs?.theme) ? prefs.theme : 'shadow',
    lastRoute: typeof prefs?.lastRoute === 'string' ? prefs.lastRoute : '',
    lastBackupAt: prefs?.lastBackupAt || null,
  };
  const summary = summarizeToolPayloads(tools);
  const checksum = computePayloadChecksum({ prefs: cleanPrefs, tools });

  return {
    schema: 'pogo-toolkit-v3',
    exportedAt,
    summary,
    checksum,
    prefs: cleanPrefs,
    tools,
  };
}

/**
 * Pure dry-run validation & summary inspection of any backup JSON before writing localStorage.
 * Supports: pogo-toolkit-v3, pogo-toolkit-v2, and legacy Shadow Level JSON backups.
 */
export function inspectBackupData(payload, tools = []) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      error: 'Invalid JSON backup file (expected an object).',
    };
  }

  // Case 1 & 2: Unified PoGo Toolkit v3 or v2 backup
  if (
    (payload.schema === 'pogo-toolkit-v3' || payload.schema === 'pogo-toolkit-v2') &&
    payload.tools &&
    typeof payload.tools === 'object'
  ) {
    const warnings = [];
    let checksumValid = null;

    if (payload.schema === 'pogo-toolkit-v3') {
      if (typeof payload.checksum === 'string') {
        const expected = computePayloadChecksum({ prefs: payload.prefs, tools: payload.tools });
        checksumValid = expected === payload.checksum;
        if (!checksumValid) {
          warnings.push('Checksum mismatch — file may have been manually edited or truncated.');
        }
      } else {
        checksumValid = false;
        warnings.push('Backup is missing an integrity checksum.');
      }
    }

    const toolsToRestore = tools.filter((t) => payload.tools[t.id] !== undefined).map((t) => t.id);
    const summary = summarizeToolPayloads(payload.tools);

    return {
      valid: true,
      format: payload.schema === 'pogo-toolkit-v3' ? 'v3' : 'v2',
      exportedAt: payload.exportedAt || null,
      checksumValid,
      summary,
      toolsToRestore,
      warnings,
    };
  }

  // Case 3: Legacy Shadow Level Tracker JSON backup
  if (typeof payload.xp === 'number') {
    return {
      valid: true,
      format: 'legacy-shadow-level',
      exportedAt: null,
      checksumValid: null,
      summary: {
        toolsIncluded: ['shadow-level'],
        friendCount: null,
        shadowLevelXP: payload.xp,
        hasCatchSettings: false,
      },
      toolsToRestore: ['shadow-level'],
      warnings: [],
    };
  }

  return {
    valid: false,
    error: 'Unrecognized backup format. Expected a PoGo Toolkit JSON backup.',
  };
}

/**
 * Pure backup freshness calculator (used by Global Settings & header reminder dot).
 */
export function getBackupStatus({ lastBackupAt = null, summary = {}, nowMs = Date.now(), staleDays = BACKUP_STALE_DAYS } = {}) {
  const hasUserData =
    (summary.friendCount ?? 0) > 0 ||
    typeof summary.shadowLevelXP === 'number' ||
    Boolean(summary.hasCatchSettings) ||
    (summary.toolsIncluded?.length ?? 0) > 0;

  if (!lastBackupAt) {
    return {
      hasUserData,
      lastBackupAt: null,
      daysSinceBackup: null,
      isStale: hasUserData,
      label: hasUserData ? 'Never backed up — download a local copy' : 'No saved data yet',
    };
  }

  const parsedMs = Date.parse(lastBackupAt);
  if (!Number.isFinite(parsedMs)) {
    return {
      hasUserData,
      lastBackupAt: null,
      daysSinceBackup: null,
      isStale: hasUserData,
      label: 'Backup date unknown',
    };
  }

  const diffDays = Math.max(0, Math.floor((nowMs - parsedMs) / 86400000));
  const isStale = hasUserData && diffDays >= staleDays;
  const label =
    diffDays === 0
      ? 'Backed up today'
      : diffDays === 1
        ? 'Last backup: 1 day ago'
        : `Last backup: ${diffDays} days ago`;

  return {
    hasUserData,
    lastBackupAt,
    daysSinceBackup: diffDays,
    isStale,
    label,
  };
}

// --- BROWSER LOCALSTORAGE HELPERS ---

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_PREFS,
        ...parsed,
        theme: VALID_THEMES.includes(parsed.theme) ? parsed.theme : 'shadow',
      };
    }

    // Seamless first-run migration from legacy Shadow Level theme if present
    const legacyRaw = localStorage.getItem(LEGACY_SHADOW_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (legacy && VALID_THEMES.includes(legacy.theme)) {
        const migrated = { ...DEFAULT_PREFS, theme: legacy.theme };
        localStorage.setItem(PREFS_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch (err) {
    console.error('Failed to load PoGo Toolkit prefs', err);
  }
  return { ...DEFAULT_PREFS };
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.error('Failed to save PoGo Toolkit prefs', err);
  }
}

export function recordBackupTimestamp(isoString = new Date().toISOString()) {
  const next = { ...loadPrefs(), lastBackupAt: isoString };
  savePrefs(next);
  return next;
}

export function applyTheme(theme) {
  const resolved = VALID_THEMES.includes(theme) ? theme : 'shadow';
  document.documentElement.setAttribute('data-theme', resolved);

  try {
    const legacyRaw = localStorage.getItem(LEGACY_SHADOW_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (legacy && legacy.theme !== resolved) {
        legacy.theme = resolved;
        localStorage.setItem(LEGACY_SHADOW_KEY, JSON.stringify(legacy));
      }
    }
  } catch {
    // ignore
  }

  return resolved;
}

export function collectToolPayloads(tools) {
  const toolPayloads = {};
  for (const tool of tools) {
    try {
      const raw = localStorage.getItem(tool.storageKey);
      if (raw !== null) {
        toolPayloads[tool.id] = JSON.parse(raw);
      }
    } catch {
      // skip malformed entry
    }
  }
  return toolPayloads;
}

export function exportAllData(tools) {
  const toolPayloads = collectToolPayloads(tools);
  return buildBackupEnvelope({
    prefs: loadPrefs(),
    tools: toolPayloads,
    exportedAt: new Date().toISOString(),
  });
}

export function hasPreImportRollback() {
  try {
    return Boolean(localStorage.getItem(PRE_IMPORT_ROLLBACK_KEY));
  } catch {
    return false;
  }
}

export function savePreImportRollback(tools) {
  try {
    const current = exportAllData(tools);
    localStorage.setItem(PRE_IMPORT_ROLLBACK_KEY, JSON.stringify(current));
    return true;
  } catch {
    return false;
  }
}

export function importBackupData(payload, tools, { saveRollback = true } = {}) {
  const inspection = inspectBackupData(payload, tools);
  if (!inspection.valid) {
    throw new Error(inspection.error || 'Unrecognized backup format.');
  }

  if (saveRollback) {
    savePreImportRollback(tools);
  }

  // Case 1 & 2: Unified PoGo Toolkit v3 or v2 backup
  if (inspection.format === 'v3' || inspection.format === 'v2') {
    if (payload.prefs && VALID_THEMES.includes(payload.prefs.theme)) {
      const nextPrefs = { ...loadPrefs(), theme: payload.prefs.theme };
      savePrefs(nextPrefs);
      applyTheme(nextPrefs.theme);
    }

    let restoredCount = 0;
    for (const tool of tools) {
      if (payload.tools[tool.id] !== undefined) {
        localStorage.setItem(tool.storageKey, JSON.stringify(payload.tools[tool.id]));
        restoredCount++;
      }
    }
    return { format: inspection.format, restoredCount, checksumValid: inspection.checksumValid };
  }

  // Case 3: Legacy Shadow Level Tracker JSON backup
  localStorage.setItem(LEGACY_SHADOW_KEY, JSON.stringify(payload));
  if (VALID_THEMES.includes(payload.theme)) {
    const nextPrefs = { ...loadPrefs(), theme: payload.theme };
    savePrefs(nextPrefs);
    applyTheme(nextPrefs.theme);
  }
  return { format: 'legacy-shadow-level', restoredCount: 1, checksumValid: null };
}

export function rollbackLastImport(tools) {
  const raw = localStorage.getItem(PRE_IMPORT_ROLLBACK_KEY);
  if (!raw) {
    throw new Error('No pre-import rollback snapshot available.');
  }
  const parsed = JSON.parse(raw);
  const res = importBackupData(parsed, tools, { saveRollback: false });
  localStorage.removeItem(PRE_IMPORT_ROLLBACK_KEY);
  return res;
}

export function resetToolStorage(tool) {
  localStorage.removeItem(tool.storageKey);
}

export function resetAllStorage(tools) {
  for (const tool of tools) {
    localStorage.removeItem(tool.storageKey);
  }
  localStorage.removeItem(PREFS_KEY);
}
