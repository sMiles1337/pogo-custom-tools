// Global Preferences, Theme Persistence & Unified Multi-Tool Backup/Restore

export const PREFS_KEY = 'pogo_toolkit_prefs';
export const LEGACY_SHADOW_KEY = 'pogo_shadow_tracker_data';
export const VALID_THEMES = ['shadow', 'purified', 'mystic', 'valor', 'instinct'];

const DEFAULT_PREFS = {
  theme: 'shadow',
  lastRoute: '',
};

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

export function applyTheme(theme) {
  const resolved = VALID_THEMES.includes(theme) ? theme : 'shadow';
  document.documentElement.setAttribute('data-theme', resolved);

  // Sync legacy shadow-level theme field if present so both stay consistent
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

export function exportAllData(tools) {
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

  return {
    schema: 'pogo-toolkit-v2',
    exportedAt: new Date().toISOString(),
    prefs: loadPrefs(),
    tools: toolPayloads,
  };
}

export function importBackupData(payload, tools) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }

  // Case 1: Unified PoGo Toolkit v2 backup
  if (payload.schema === 'pogo-toolkit-v2' && payload.tools && typeof payload.tools === 'object') {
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
    return { format: 'v2', restoredCount };
  }

  // Case 2: Legacy Shadow Level Tracker JSON backup
  if (typeof payload.xp === 'number') {
    localStorage.setItem(LEGACY_SHADOW_KEY, JSON.stringify(payload));
    if (VALID_THEMES.includes(payload.theme)) {
      const nextPrefs = { ...loadPrefs(), theme: payload.theme };
      savePrefs(nextPrefs);
      applyTheme(nextPrefs.theme);
    }
    return { format: 'legacy-shadow-level', restoredCount: 1 };
  }

  throw new Error('Unrecognized backup format.');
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
