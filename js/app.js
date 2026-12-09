// Main App Bootstrap & Hash Router for PoGo Toolkit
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

// Register Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => {
        if (pwaStatusEl) pwaStatusEl.textContent = 'Service Worker Active • Offline Ready';
      })
      .catch(() => {
        if (pwaStatusEl) pwaStatusEl.textContent = 'Offline Cache Unavailable';
      });
  });
}

// Initial render
navigateToRoute(parseHashRoute());
