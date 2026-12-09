// Shared Shell UI: Tool Hub, Navigation Drawer & Global Settings Modal
import {
  exportAllData,
  importBackupData,
  resetAllStorage,
  resetToolStorage,
} from './storage.js';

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
        <div class="muted-note">Switch themes, export all tool data, or restore a legacy Shadow Level backup.</div>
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

export function setupGlobalSettingsModal({
  tools,
  getTheme,
  onSelectTheme,
  onDataChanged,
}) {
  const modal = document.getElementById('modal-global-settings');
  const closeBtn = document.getElementById('btn-close-settings');
  const exportBtn = document.getElementById('btn-global-export');
  const importBtn = document.getElementById('btn-global-import');
  const importInput = document.getElementById('file-global-import');
  const resetListEl = document.getElementById('settings-reset-list');
  const resetAllBtn = document.getElementById('btn-reset-all-data');
  const statusEl = document.getElementById('lbl-settings-status');

  function syncThemeButtons() {
    const activeTheme = getTheme();
    document.querySelectorAll('[data-global-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.globalTheme === activeTheme);
    });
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
        if (!window.confirm(`Reset all saved data for ${tool.name}?`)) return;
        resetToolStorage(tool);
        statusEl.textContent = `Cleared ${tool.shortName} data.`;
        onDataChanged();
      });
    });
  }

  function open() {
    syncThemeButtons();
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
    const payload = exportAllData(tools);
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
    const anchor = document.createElement('a');
    anchor.href = dataStr;
    anchor.download = `pogo_toolkit_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    statusEl.textContent = 'Exported unified PoGo Toolkit backup.';
  });

  importBtn.addEventListener('click', () => importInput.click());

  importInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target.result));
        const res = importBackupData(parsed, tools);
        syncThemeButtons();
        statusEl.textContent =
          res.format === 'legacy-shadow-level'
            ? 'Imported legacy Shadow Level backup!'
            : `Imported PoGo Toolkit backup (${res.restoredCount} tool(s)).`;
        onDataChanged();
      } catch (err) {
        statusEl.textContent = err.message || 'Invalid JSON backup file.';
      } finally {
        importInput.value = '';
      }
    };
    reader.readAsText(file);
  });

  resetAllBtn.addEventListener('click', () => {
    if (!window.confirm('Reset ALL saved data across every tool in PoGo Toolkit?')) return;
    resetAllStorage(tools);
    onSelectTheme('shadow');
    syncThemeButtons();
    statusEl.textContent = 'All PoGo Toolkit data cleared.';
    onDataChanged();
  });

  return { open, close, syncThemeButtons };
}
