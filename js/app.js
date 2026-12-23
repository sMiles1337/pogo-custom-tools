// Main App Bootstrap, Hash Router & Network-First PWA Lifecycle for PoGo Toolkit
import { TOOLS, getToolByRoute } from './registry.js';
import { applyTheme, loadPrefs, savePrefs } from './storage.js';
import { renderDrawerNav, renderHubView, setupGlobalSettingsModal } from './ui.js';

let prefs = loadPrefs();
applyTheme(prefs.theme);

const appViewEl = document.getElementById('app-view');
const routeCrumbEl = document.getElementById('lbl-route-crumb');
const drawerEl = document.getElementById('nav-drawer');
const drawerBackdropEl = document.getElementById('drawer-backdrop');
const drawerListEl = document.getElementById('drawer-nav-list');
const pwaStatusEl = document.getElementById('lbl-pwa-status');
const persistStatusEl = document.getElementById('lbl-persist-status');

let activeToolInstance = null;
let currentRoute = '';

function parseHashRoute() {
  const hash = window.location.hash || '#/';
  const cleaned = hash.replace(/^#\/?/, '').split('?')[0].trim();
  return cleaned;
}

function setDrawerOpen(isOpen) {
  drawerEl.classList.toggle('open', isOpen);
  drawerBackdropEl.classList.toggle('open', isOpen);
}

const settingsModal = setupGlobalSettingsModal({
  tools: TOOLS,
  getTheme: () => prefs.theme,
  onSelectTheme: (theme) => {
    prefs.theme = applyTheme(theme);
    savePrefs(prefs);
  },
  onDataChanged: () => {
    navigateToRoute(currentRoute);
  },
});

async function navigateToRoute(route) {
  const tool = getToolByRoute(route);
  const resolvedRoute = tool ? tool.route : '';
  currentRoute = resolvedRoute;

  if (activeToolInstance && typeof activeToolInstance.unmount === 'function') {
    activeToolInstance.unmount();
    activeToolInstance = null;
  }

  renderDrawerNav(drawerListEl, TOOLS, resolvedRoute, () => setDrawerOpen(false));

  if (!tool) {
    routeCrumbEl.textContent = 'Tool Hub';
    document.title = 'PoGo Toolkit — Pokémon GO Calculators';
    renderHubView(appViewEl, TOOLS, () => settingsModal.open());
    settingsModal.syncBackupIndicator();
    return;
  }

  routeCrumbEl.textContent = tool.shortName;
  document.title = `${tool.name} — PoGo Toolkit`;
  appViewEl.innerHTML = `<div class="glass-card muted-note">Loading ${tool.name}...</div>`;

  try {
    const mod = await tool.load();
    if (parseHashRoute() !== resolvedRoute) return;
    activeToolInstance = await mod.mount(appViewEl, {
      tool,
      openGlobalSettings: () => settingsModal.open(),
      getTheme: () => prefs.theme,
    });
    settingsModal.syncBackupIndicator();
  } catch (err) {
    console.error(`Failed to load tool ${tool.id}:`, err);
    appViewEl.innerHTML = `
      <div class="glass-card">
        <div class="section-heading">Failed to load ${tool.name}</div>
        <p class="muted-note">Please reload or return to the Tool Hub.</p>
        <a class="btn" href="#/" style="margin-top: 10px;">← Back to Tool Hub</a>
      </div>
    `;
  }
}

document.getElementById('btn-open-drawer').addEventListener('click', () => setDrawerOpen(true));
document.getElementById('btn-close-drawer').addEventListener('click', () => setDrawerOpen(false));
drawerBackdropEl.addEventListener('click', () => setDrawerOpen(false));
document.getElementById('btn-open-settings').addEventListener('click', () => settingsModal.open());

window.addEventListener('hashchange', () => {
  navigateToRoute(parseHashRoute());
});

// Quietly request persistent storage so browser avoids evicting localStorage under disk pressure
if (navigator.storage && typeof navigator.storage.persisted === 'function') {
  navigator.storage
    .persisted()
    .then((already) => {
      if (already) return true;
      return typeof navigator.storage.persist === 'function' ? navigator.storage.persist() : false;
    })
    .then((granted) => {
      if (persistStatusEl) {
        persistStatusEl.textContent = granted
          ? 'Browser Persistent Storage: Granted ✓'
          : 'Browser Persistent Storage: Standard (keep local JSON backups)';
      }
    })
    .catch(() => {});
}

// Register Network-First Service Worker (bypassing HTTP cache on sw.js itself)
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let isReloadingForSwUpdate = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || isReloadingForSwUpdate) return;
    isReloadingForSwUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (pwaStatusEl) pwaStatusEl.textContent = 'Network-First PWA • Offline Fallback Ready';
        reg.update().catch(() => {});

        let lastCheck = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && Date.now() - lastCheck > 60000) {
            lastCheck = Date.now();
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        if (pwaStatusEl) pwaStatusEl.textContent = 'Offline Cache Unavailable';
      });
  });
}

// Initial render
navigateToRoute(parseHashRoute());
