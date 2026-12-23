// Shared Shell UI: Tool Hub, Navigation Drawer & Sturdy Global Settings / Local Backup Modal
import {
  collectToolPayloads,
  exportAllData,
  getBackupStatus,
  hasPreImportRollback,
  importBackupData,
  inspectBackupData,
  loadPrefs,
  recordBackupTimestamp,
  resetAllStorage,
  resetToolStorage,
  rollbackLastImport,
  summarizeToolPayloads,
} from './storage.js';

function downloadJsonBlob(filename, payload) {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatSummaryLine(summary) {
  const parts = [];
  if (typeof summary.friendCount === 'number') parts.push(`${summary.friendCount} Friends`);
  if (typeof summary.shadowLevelXP === 'number') parts.push(`${summary.shadowLevelXP.toLocaleString()} XP`);
  if (summary.hasCatchSettings) parts.push('Catch Calc');
  return parts.length ? parts.join(' • ') : 'No tool data saved yet';
}

export function renderHubView(container, tools, onOpenSettings) {
  const cardsHtml = tools
    .map(
      (tool) => `
      <a class="glass-card tool-card" href="#/${tool.route}" data-tool-id="${tool.id}">
        <div class="tool-card-top">
          <div>
            <div class="tool-category">${tool.category}</div>
            <div class="tool-title">${tool.name}</div>
          </div>
          <div class="tool-icon-badge" style="background: ${tool.accent};">${tool.icon}</div>
        </div>
        <p class="tool-summary">${tool.summary}</p>
        <div class="tool-card-footer">
          <span>Open Tool</span>
          <span>→</span>
        </div>
      </a>
    `
    )
    .join('');

  container.innerHTML = `
    <section class="glass-card hub-hero">
      <div class="tool-category">Offline-First Trainer Suite</div>
      <h1>PoGo Toolkit</h1>
      <p class="muted-note">
        Privacy-first Pokémon GO calculators running 100% locally in your browser. Pick a tool below or use the menu to switch anytime.
      </p>
    </section>

    <section class="hub-grid" aria-label="Available Tools">
      ${cardsHtml}
    </section>

    <section class="glass-card hub-footer-note">
      <div>
        <div class="section-heading">Backup &amp; Appearance</div>
        <div class="muted-note">Switch themes, download a local PC backup, or refresh offline cache safely.</div>
      </div>
      <button class="btn" id="btn-hub-settings" type="button">⚙️ Global Settings</button>
    </section>
  `;

  container.querySelector('#btn-hub-settings')?.addEventListener('click', onOpenSettings);
}

export function renderDrawerNav(drawerListEl, tools, currentRoute, onNavigate) {
  const hubActive = currentRoute === '' ? 'active' : '';
  const items = [
    `<a class="drawer-item ${hubActive}" href="#/" data-route="">
      <span>🏠</span>
      <div>
        <div>Tool Hub</div>
        <div class="drawer-item-sub">All Pokémon GO Tools</div>
      </div>
    </a>`,
    ...tools.map((tool) => {
      const isActive = currentRoute === tool.route ? 'active' : '';
      return `
        <a class="drawer-item ${isActive}" href="#/${tool.route}" data-route="${tool.route}">
          <span>${tool.icon}</span>
          <div>
            <div>${tool.shortName}</div>
            <div class="drawer-item-sub">${tool.category}</div>
          </div>
        </a>
      `;
    }),
  ];

  drawerListEl.innerHTML = items.join('');
  drawerListEl.querySelectorAll('.drawer-item').forEach((el) => {
    el.addEventListener('click', () => onNavigate());
  });
}

async function clearServiceWorkerCachesOnly() {
  // Clears ONLY Cache Storage (never localStorage) and forces a clean reload
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const targetSw = navigator.serviceWorker.controller || reg?.active || reg?.waiting;
      if (targetSw) {
        await new Promise((resolve) => {
          const ch = new MessageChannel();
          const timer = setTimeout(resolve, 1500);
          ch.port1.onmessage = () => {
            clearTimeout(timer);
            resolve();
          };
          targetSw.postMessage({ type: 'CLEAR_APP_CACHE' }, [ch.port2]);
        });
      }
      if (reg) {
        await reg.update().catch(() => {});
      }
    } catch {
      // fall through to direct caches clear
    }
  }

  if ('caches' in window) {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  }
}

export function setupGlobalSettingsModal({
  tools,
  getTheme,
  onSelectTheme,
  onDataChanged,
}) {
  const modal = document.getElementById('modal-global-settings');
  const closeBtn = document.getElementById('btn-close-settings');
  const exportBtn = document.getElementById('btn-global-export');
  const savePcBtn = document.getElementById('btn-global-save-pc');
  const importBtn = document.getElementById('btn-global-import');
  const rollbackBtn = document.getElementById('btn-rollback-import');
  const importInput = document.getElementById('file-global-import');
  const refreshCacheBtn = document.getElementById('btn-refresh-app-cache');
  const resetListEl = document.getElementById('settings-reset-list');
  const resetAllBtn = document.getElementById('btn-reset-all-data');
  const statusEl = document.getElementById('lbl-settings-status');
  const safetyBoxEl = document.getElementById('lbl-backup-safety');
  const backupDotEl = document.getElementById('settings-backup-dot');

  const supportsSavePicker = typeof window.showSaveFilePicker === 'function';
  if (savePcBtn && supportsSavePicker) {
    savePcBtn.style.display = '';
  }

  function syncBackupIndicator() {
    const prefs = loadPrefs();
    const summary = summarizeToolPayloads(collectToolPayloads(tools));
    const status = getBackupStatus({ lastBackupAt: prefs.lastBackupAt, summary });

    if (backupDotEl) {
      backupDotEl.classList.toggle('visible', status.isStale);
    }

    if (safetyBoxEl) {
      safetyBoxEl.classList.remove('stale', 'fresh');
      if (status.isStale) safetyBoxEl.classList.add('stale');
      else if (status.lastBackupAt) safetyBoxEl.classList.add('fresh');
      const icon = status.isStale ? '⚠️' : status.lastBackupAt ? '✅' : 'ℹ️';
      safetyBoxEl.innerHTML = `
        <div><b>${icon} ${status.label}</b></div>
        <div class="muted-note">Saved locally: ${formatSummaryLine(summary)}</div>
      `;
    }

    if (rollbackBtn) {
      rollbackBtn.style.display = hasPreImportRollback() ? '' : 'none';
    }
  }

  function syncThemeButtons() {
    const activeTheme = getTheme();
    document.querySelectorAll('[data-global-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.globalTheme === activeTheme);
    });
  }

  function triggerPreResetSafetyBackup(prefix) {
    try {
      const payload = exportAllData(tools);
      if ((payload.summary?.toolsIncluded?.length || 0) === 0) return;
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadJsonBlob(`pogo_toolkit_pre_reset_${prefix}_${dateStr}.json`, payload);
    } catch {
      // ignore
    }
  }

  function renderResetButtons() {
    resetListEl.innerHTML = tools
      .map(
        (t) => `
        <button class="btn btn-sub" type="button" data-reset-tool="${t.id}">
          🗑️ Reset ${t.shortName} Data
        </button>
      `
      )
      .join('');

    resetListEl.querySelectorAll('[data-reset-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tool = tools.find((t) => t.id === btn.dataset.resetTool);
        if (!tool) return;
        if (!window.confirm(`Reset all saved data for ${tool.name}?\n\nA safety backup JSON will download first.`)) return;
        triggerPreResetSafetyBackup(tool.id);
        resetToolStorage(tool);
        statusEl.textContent = `Downloaded safety backup & cleared ${tool.shortName} data.`;
        syncBackupIndicator();
        onDataChanged();
      });
    });
  }

  function open() {
    syncThemeButtons();
    syncBackupIndicator();
    renderResetButtons();
    statusEl.textContent = '';
    modal.classList.add('active');
  }

  function close() {
    modal.classList.remove('active');
  }

  document.querySelectorAll('[data-global-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectTheme(btn.dataset.globalTheme);
      syncThemeButtons();
    });
  });

  closeBtn.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  exportBtn.addEventListener('click', () => {
    const nowIso = new Date().toISOString();
    recordBackupTimestamp(nowIso);
    const payload = exportAllData(tools);
    const filename = `pogo_toolkit_backup_${nowIso.slice(0, 10)}.json`;
    downloadJsonBlob(filename, payload);
    syncBackupIndicator();
    statusEl.textContent = `Downloaded ${filename} (${formatSummaryLine(payload.summary)}).`;
  });

  savePcBtn?.addEventListener('click', async () => {
    if (!supportsSavePicker) return;
    try {
      const nowIso = new Date().toISOString();
      const suggestedName = `pogo_toolkit_backup_${nowIso.slice(0, 10)}.json`;
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: 'PoGo Toolkit Backup (JSON)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      recordBackupTimestamp(nowIso);
      const payload = exportAllData(tools);
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(payload, null, 2));
      await writable.close();
      syncBackupIndicator();
      statusEl.textContent = `Saved backup to PC: ${handle.name} (${formatSummaryLine(payload.summary)}).`;
    } catch (err) {
      if (err?.name === 'AbortError') return;
      statusEl.textContent = `Save failed: ${err?.message || 'Unable to write file.'}`;
    }
  });

  importBtn.addEventListener('click', () => importInput.click());

  importInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target.result));
        const info = inspectBackupData(parsed, tools);
        if (!info.valid) {
          throw new Error(info.error || 'Unrecognized backup format.');
        }

        const dateLabel = info.exportedAt ? new Date(info.exportedAt).toLocaleString() : 'Unknown date';
        const checksumLine =
          info.checksumValid === true
            ? 'Integrity Checksum: Verified ✓'
            : info.checksumValid === false
              ? '⚠️ WARNING: Integrity checksum mismatch (file may be edited/corrupted).'
              : `Format: ${info.format}`;
        const confirmMsg = [
          `Restore this PoGo Toolkit backup?`,
          `• Date: ${dateLabel}`,
          `• Contents: ${formatSummaryLine(info.summary)}`,
          `• ${checksumLine}`,
          ``,
          `Your current data will be saved to an Undo Rollback slot before restoring.`,
        ].join('\n');

        if (!window.confirm(confirmMsg)) {
          statusEl.textContent = 'Import cancelled.';
          return;
        }

        const res = importBackupData(parsed, tools, { saveRollback: true });
        syncThemeButtons();
        syncBackupIndicator();
        statusEl.textContent =
          res.format === 'legacy-shadow-level'
            ? 'Imported legacy Shadow Level backup!'
            : `Restored ${res.format.toUpperCase()} backup (${res.restoredCount} tool(s)).`;
        onDataChanged();
      } catch (err) {
        statusEl.textContent = err.message || 'Invalid JSON backup file.';
      } finally {
        importInput.value = '';
      }
    };
    reader.readAsText(file);
  });

  rollbackBtn?.addEventListener('click', () => {
    if (!window.confirm('Undo your last backup import and restore the previous state?')) return;
    try {
      const res = rollbackLastImport(tools);
      syncThemeButtons();
      syncBackupIndicator();
      statusEl.textContent = `Rolled back last import (${res.restoredCount} tool(s) restored).`;
      onDataChanged();
    } catch (err) {
      statusEl.textContent = err.message || 'Rollback failed.';
    }
  });

  refreshCacheBtn?.addEventListener('click', async () => {
    statusEl.textContent = 'Refreshing offline cache (your saved data is safe)...';
    try {
      await clearServiceWorkerCachesOnly();
      window.location.reload();
    } catch (err) {
      statusEl.textContent = `Cache refresh failed: ${err?.message || err}`;
    }
  });

  resetAllBtn.addEventListener('click', () => {
    if (!window.confirm('Reset ALL saved data across every tool in PoGo Toolkit?\n\nA safety backup JSON will download first.')) return;
    triggerPreResetSafetyBackup('all');
    resetAllStorage(tools);
    onSelectTheme('shadow');
    syncThemeButtons();
    syncBackupIndicator();
    statusEl.textContent = 'Downloaded safety backup & cleared all PoGo Toolkit data.';
    onDataChanged();
  });

  syncBackupIndicator();

  return { open, close, syncThemeButtons, syncBackupIndicator };
}
