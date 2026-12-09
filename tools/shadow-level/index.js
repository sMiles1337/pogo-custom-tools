import {
  LEVEL_DATA,
  SHADOW_THRESHOLD,
  MAX_LEVEL_XP,
  formatNumber,
  parseFormattedNumber,
  getLevelInfo,
  calculateDailyXP,
} from './levelData.js';
import { LEGACY_SHADOW_KEY } from '../../js/storage.js';

const DEFAULT_STATE = {
  xp: SHADOW_THRESHOLD,
  theme: 'shadow',
  pinnedGoal: 80,
  history: [],
  undoStack: [],
  catchMultiplier: 1,
  luckyEgg: false,
};

function loadState() {
  try {
    const saved = localStorage.getItem(LEGACY_SHADOW_KEY);
    if (saved) {
      return { ...DEFAULT_STATE, ...JSON.parse(saved) };
    }
  } catch (err) {
    console.error('Failed to parse shadow level state', err);
  }
  return { ...DEFAULT_STATE };
}

function saveState(state) {
  localStorage.setItem(LEGACY_SHADOW_KEY, JSON.stringify(state));
}

export function mount(container, ctx) {
  const state = loadState();
  state.theme = ctx.getTheme();

  container.innerHTML = `
    <div class="sl-layout">
      <div class="sl-top-grid">
        <!-- HERO LEVEL SUMMARY CARD -->
        <section class="glass-card hero-card">
          <div class="hero-top">
            <div class="level-badge-group">
              <span class="level-label">Current Shadow Level</span>
              <span class="level-number" id="sl-current-level">L70</span>
              <div class="shadow-tag" id="sl-shadow-status">🔮 Shadow Active</div>
            </div>
            <div class="target-box">
              <span class="level-label">Next Target</span>
              <div class="target-val" id="sl-next-target">Level 71</div>
              <div class="muted-note" id="sl-target-xp">93,853,000 XP</div>
            </div>
          </div>

          <div class="progress-container">
            <div class="progress-labels">
              <span>Tier Progress</span>
              <span class="progress-pct" id="sl-progress-pct">0.0%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" id="sl-progress-fill"></div>
            </div>
          </div>

          <div class="xp-remaining-banner">
            <span>Remaining to Level <span id="sl-rem-target-num">71</span>:</span>
            <span class="rem-val" id="sl-remaining-xp">8,000,000 XP</span>
          </div>
        </section>

        <!-- MAIN XP INPUT CARD -->
        <section class="glass-card input-card">
          <div class="input-header">
            <span class="input-title">Lifetime Total XP</span>
            <span class="muted-note" id="sl-last-updated">Ready</span>
          </div>

          <div>
            <input type="text" id="sl-input-xp" class="xp-input" placeholder="85,853,000" inputmode="numeric">
          </div>

          <div class="quick-actions">
            <button class="btn btn-add" data-delta="100000" type="button">+100K</button>
            <button class="btn btn-add" data-delta="500000" type="button">+500K</button>
            <button class="btn btn-add" data-delta="1000000" type="button">+1M</button>
            <button class="btn btn-add" data-delta="5000000" type="button">+5M</button>

            <button class="btn btn-sub" data-delta="-100000" type="button">-100K</button>
            <button class="btn btn-sub" data-delta="-500000" type="button">-500K</button>
            <button class="btn btn-sub" data-delta="-1000000" type="button">-1M</button>
            <button class="btn btn-sub" data-delta="-5000000" type="button">-5M</button>

            <button class="btn btn-undo" id="sl-btn-undo" type="button">↩ Undo Last Action</button>
          </div>
        </section>
      </div>

      <!-- PINNED TARGET GOAL -->
      <section class="glass-card goal-card">
        <div class="goal-header">
          <span class="section-heading">🎯 Pinned Target Goal</span>
          <select id="sl-select-pinned-goal" class="goal-select"></select>
        </div>
        <div class="goal-stats">
          <div class="stat-pill">
            <span class="stat-title">Remaining XP to Goal</span>
            <span class="stat-val" id="sl-goal-rem-xp">0 XP</span>
          </div>
          <div class="stat-pill">
            <span class="stat-title">Est. Completion Date</span>
            <span class="stat-val" id="sl-goal-est-date">Calculating...</span>
          </div>
        </div>
      </section>

      <!-- NAVIGATION TABS -->
      <nav class="nav-tabs" aria-label="Shadow Level Views">
        <button class="nav-tab active" data-tab="sl-tab-table" type="button">📊 Progression Table</button>
        <button class="nav-tab" data-tab="sl-tab-pace" type="button">⏱️ Pace &amp; History</button>
        <button class="nav-tab" data-tab="sl-tab-event" type="button">⚡ Event Calculator</button>
        <button class="nav-tab" data-tab="sl-tab-breakdown" type="button">🎯 Grinding Tasks</button>
      </nav>

      <!-- TAB 1: PROGRESSION TABLE -->
      <section id="sl-tab-table" class="glass-card tab-content active">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
          <span class="section-heading">Level Progression (Levels 1 – 80)</span>
          <select id="sl-filter-level-range" class="goal-select" style="font-size: 0.75rem; padding: 4px 8px;">
            <option value="all">All Levels (1-80)</option>
            <option value="shadow" selected>Shadow Levels (70-80)</option>
            <option value="standard">Standard Levels (1-50)</option>
          </select>
        </div>
        <div class="table-container">
          <table class="level-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>Cumulative XP</th>
                <th>Status</th>
                <th>XP Remaining</th>
              </tr>
            </thead>
            <tbody id="sl-tbody-level-rows"></tbody>
          </table>
        </div>
      </section>

      <!-- TAB 2: PACE & HISTORY -->
      <section id="sl-tab-pace" class="glass-card tab-content">
        <span class="section-heading">Grinding Pace &amp; History</span>
        <div class="goal-stats">
          <div class="stat-pill">
            <span class="stat-title">Daily XP Rate</span>
            <span class="stat-val" id="sl-daily-rate">0 XP/day</span>
          </div>
          <div class="stat-pill">
            <span class="stat-title">Days to Level 80</span>
            <span class="stat-val" id="sl-days-to-80">-- days</span>
          </div>
        </div>
        <span class="muted-note" style="font-weight: 600; margin-top: 4px;">XP Activity Log</span>
        <div class="history-list" id="sl-history-log-list"></div>
      </section>

      <!-- TAB 3: EVENT CALCULATOR -->
      <section id="sl-tab-event" class="glass-card tab-content">
        <span class="section-heading">Event XP Multiplier Calculator</span>
        <p class="muted-note">See how fast you'll level up during XP events!</p>

        <div class="toggle-row">
          <span style="font-size: 0.85rem; font-weight: 600;">Catch XP Event:</span>
          <div class="multiplier-select">
            <button class="mult-btn active" data-mult="1" type="button">1x</button>
            <button class="mult-btn" data-mult="2" type="button">2x</button>
            <button class="mult-btn" data-mult="3" type="button">3x</button>
            <button class="mult-btn" data-mult="4" type="button">4x</button>
          </div>
        </div>

        <div class="toggle-row">
          <span style="font-size: 0.85rem; font-weight: 600;">Lucky Egg Active (2x):</span>
          <input type="checkbox" id="sl-chk-lucky-egg" style="width: 20px; height: 20px; accent-color: var(--accent-primary); cursor: pointer;">
        </div>

        <div class="calc-card-grid">
          <div class="calc-item">
            <span class="calc-icon">🎯</span>
            <span class="calc-num" id="sl-calc-xp-per-catch">1,000 XP</span>
            <span class="calc-desc">Per Excellent Catch</span>
          </div>
          <div class="calc-item">
            <span class="calc-icon">⚡</span>
            <span class="calc-num" id="sl-calc-catches-needed">0</span>
            <span class="calc-desc">Excellent Catches to Next Level</span>
          </div>
        </div>
      </section>

      <!-- TAB 4: GAMIFIED TASK BREAKDOWN -->
      <section id="sl-tab-breakdown" class="glass-card tab-content">
        <span class="section-heading">Grinding Tasks Equivalent</span>
        <p class="muted-note">What you need to reach your next level target:</p>

        <div class="calc-card-grid">
          <div class="calc-item">
            <span class="calc-icon">🎯</span>
            <span class="calc-num" id="sl-task-excellent-throws">0</span>
            <span class="calc-desc">Excellent Catches (1,000 XP)</span>
          </div>
          <div class="calc-item">
            <span class="calc-icon">⚔️</span>
            <span class="calc-num" id="sl-task-raids">0</span>
            <span class="calc-desc">5-Star / Legendary Raids (10,000 XP)</span>
          </div>
          <div class="calc-item">
            <span class="calc-icon">💛</span>
            <span class="calc-num" id="sl-task-best-friends">0</span>
            <span class="calc-desc">Best Friend Level-Ups (100,000 XP)</span>
          </div>
          <div class="calc-item">
            <span class="calc-icon">🥚</span>
            <span class="calc-num" id="sl-task-egg-raids">0</span>
            <span class="calc-desc">Raids w/ Lucky Egg (20,000 XP)</span>
          </div>
        </div>
      </section>

      <!-- BACKUP SHORTCUT FOOTER -->
      <section class="glass-card" style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
        <span class="muted-note">Export, import, or reset XP history in Global Settings.</span>
        <button class="btn" id="sl-btn-open-settings" type="button">⚙️ Backup &amp; Data</button>
      </section>
    </div>
  `;

  const selectGoal = container.querySelector('#sl-select-pinned-goal');
  for (let l = 71; l <= 80; l++) {
    const opt = document.createElement('option');
    opt.value = String(l);
    opt.textContent = `Target: Level ${l}`;
    selectGoal.appendChild(opt);
  }
  selectGoal.value = String(state.pinnedGoal);

  function renderTable() {
    const tbody = container.querySelector('#sl-tbody-level-rows');
    tbody.innerHTML = '';
    const filterMode = container.querySelector('#sl-filter-level-range').value;
    let displayLevels = LEVEL_DATA;
    if (filterMode === 'shadow') {
      displayLevels = LEVEL_DATA.filter((l) => l.level >= 70);
    } else if (filterMode === 'standard') {
      displayLevels = LEVEL_DATA.filter((l) => l.level <= 50);
    }

    const info = getLevelInfo(state.xp);
    displayLevels.forEach((row) => {
      const tr = document.createElement('tr');
      const isReached = state.xp >= row.cumXP;
      let statusBadge = `<span class="badge badge-locked">Locked</span>`;
      let remXPStr = `${formatNumber(Math.max(0, row.cumXP - state.xp))} XP`;

      if (isReached) {
        statusBadge = `<span class="badge badge-reached">Reached</span>`;
        remXPStr = 'Done ✓';
      } else if (row.level === info.nextLevel) {
        statusBadge = `<span class="badge badge-progress">In Progress</span>`;
        tr.classList.add('current-tier');
      }

      tr.innerHTML = `
        <td style="font-weight: 700; color: var(--accent-primary);">L${row.level}</td>
        <td>${formatNumber(row.cumXP)}</td>
        <td>${statusBadge}</td>
        <td>${remXPStr}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderPaceAndHistory() {
    const dailyRate = calculateDailyXP(state.history);
    container.querySelector('#sl-daily-rate').textContent =
      dailyRate > 0 ? `${formatNumber(dailyRate)} XP/day` : 'Add updates to track pace';

    const remTo80 = Math.max(0, MAX_LEVEL_XP - state.xp);
    const daysLbl = container.querySelector('#sl-days-to-80');
    if (remTo80 === 0) {
      daysLbl.textContent = '🎉 Level 80!';
    } else if (dailyRate > 0) {
      daysLbl.textContent = `~${Math.ceil(remTo80 / dailyRate)} days`;
    } else {
      daysLbl.textContent = '-- days';
    }

    const logList = container.querySelector('#sl-history-log-list');
    logList.innerHTML = '';
    if (state.history.length === 0) {
      logList.innerHTML = `<div class="muted-note" style="text-align: center; padding: 12px;">No activity logged yet. Use quick-add or edit XP to start logging.</div>`;
      return;
    }

    [...state.history].reverse().forEach((item, idx) => {
      const realIdx = state.history.length - 1 - idx;
      const div = document.createElement('div');
      div.className = 'history-item';
      const dateStr = new Date(item.time).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const deltaStr = item.delta
        ? item.delta > 0
          ? `+${formatNumber(item.delta)}`
          : formatNumber(item.delta)
        : 'Manual Set';

      div.innerHTML = `
        <div>
          <div style="font-weight: 700;">${formatNumber(item.xp)} XP <span style="color: var(--accent-primary); font-size: 0.75rem;">(${deltaStr})</span></div>
          <div class="muted-note" style="font-size: 0.7rem;">${dateStr}</div>
        </div>
        <button class="del-btn" data-idx="${realIdx}" title="Delete log entry" type="button">✕</button>
      `;
      logList.appendChild(div);
    });
  }

  function render() {
    const info = getLevelInfo(state.xp);

    container.querySelector('#sl-current-level').textContent = `L${info.currentLevel}`;
    container.querySelector('#sl-next-target').textContent = info.isMaxLevel
      ? 'Level 80 (Max)'
      : `Level ${info.nextLevel}`;
    container.querySelector('#sl-target-xp').textContent = `${formatNumber(info.nextThreshold)} XP`;
    container.querySelector('#sl-progress-fill').style.width = `${info.progressPct.toFixed(1)}%`;
    container.querySelector('#sl-progress-pct').textContent = `${info.progressPct.toFixed(1)}%`;
    container.querySelector('#sl-rem-target-num').textContent = String(info.nextLevel);
    container.querySelector('#sl-remaining-xp').textContent = `${formatNumber(info.remainingXP)} XP`;

    const tagStatus = container.querySelector('#sl-shadow-status');
    if (info.isShadowActive) {
      tagStatus.textContent = '🔮 Shadow Active';
      tagStatus.style.background = 'rgba(168, 85, 247, 0.2)';
      tagStatus.style.color = 'var(--accent-primary)';
    } else {
      const to70 = Math.max(0, SHADOW_THRESHOLD - state.xp);
      tagStatus.textContent = `⭐ Standard Tier (${formatNumber(to70)} to L70)`;
      tagStatus.style.background = 'rgba(245, 158, 11, 0.2)';
      tagStatus.style.color = '#f59e0b';
    }

    const inputEl = container.querySelector('#sl-input-xp');
    if (document.activeElement !== inputEl) {
      inputEl.value = formatNumber(state.xp);
    }

    // Pinned goal
    const targetObj =
      LEVEL_DATA.find((l) => l.level === state.pinnedGoal) || LEVEL_DATA[LEVEL_DATA.length - 1];
    const goalRemXP = Math.max(0, targetObj.cumXP - state.xp);
    container.querySelector('#sl-goal-rem-xp').textContent = `${formatNumber(goalRemXP)} XP`;

    const dailyRate = calculateDailyXP(state.history);
    const estDateLbl = container.querySelector('#sl-goal-est-date');
    if (goalRemXP === 0) {
      estDateLbl.textContent = '🎉 Reached!';
    } else if (dailyRate <= 0) {
      estDateLbl.textContent = 'Need more logs';
    } else {
      const daysLeft = Math.ceil(goalRemXP / dailyRate);
      const estDate = new Date();
      estDate.setDate(estDate.getDate() + daysLeft);
      estDateLbl.textContent = estDate.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }

    renderTable();
    renderPaceAndHistory();

    const baseExcellent = 1000;
    const effectiveCatchXP = baseExcellent * state.catchMultiplier * (state.luckyEgg ? 2 : 1);
    container.querySelector('#sl-calc-xp-per-catch').textContent = `${formatNumber(effectiveCatchXP)} XP`;
    container.querySelector('#sl-calc-catches-needed').textContent = formatNumber(
      Math.ceil(info.remainingXP / effectiveCatchXP)
    );

    container.querySelector('#sl-task-excellent-throws').textContent = formatNumber(
      Math.ceil(info.remainingXP / 1000)
    );
    container.querySelector('#sl-task-raids').textContent = formatNumber(
      Math.ceil(info.remainingXP / 10000)
    );
    container.querySelector('#sl-task-best-friends').textContent = formatNumber(
      Math.ceil(info.remainingXP / 100000)
    );
    container.querySelector('#sl-task-egg-raids').textContent = formatNumber(
      Math.ceil(info.remainingXP / 20000)
    );

    container.querySelectorAll('.mult-btn').forEach((btn) => {
      btn.classList.toggle('active', parseInt(btn.dataset.mult, 10) === state.catchMultiplier);
    });
    container.querySelector('#sl-chk-lucky-egg').checked = state.luckyEgg;
  }

  function updateXP(newXP, delta = 0) {
    const sanitized = Math.max(0, Math.floor(newXP));
    if (sanitized === state.xp) return;

    state.undoStack.push(state.xp);
    if (state.undoStack.length > 20) state.undoStack.shift();

    state.xp = sanitized;
    state.history.push({ time: Date.now(), xp: state.xp, delta });
    if (state.history.length > 50) state.history.shift();

    container.querySelector('#sl-last-updated').textContent = 'Updated just now';
    saveState(state);
    render();
  }

  const xpInput = container.querySelector('#sl-input-xp');
  xpInput.addEventListener('change', (e) => {
    const val = parseFormattedNumber(e.target.value);
    updateXP(val, val - state.xp);
  });
  xpInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') xpInput.blur();
  });

  container.querySelectorAll('[data-delta]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = parseInt(btn.dataset.delta, 10);
      updateXP(state.xp + delta, delta);
    });
  });

  container.querySelector('#sl-btn-undo').addEventListener('click', () => {
    if (state.undoStack.length > 0) {
      state.xp = state.undoStack.pop();
      if (state.history.length > 0) state.history.pop();
      saveState(state);
      render();
    }
  });

  selectGoal.addEventListener('change', (e) => {
    state.pinnedGoal = parseInt(e.target.value, 10);
    saveState(state);
    render();
  });

  container.querySelector('#sl-filter-level-range').addEventListener('change', renderTable);

  container.querySelector('#sl-history-log-list').addEventListener('click', (e) => {
    if (e.target.classList.contains('del-btn')) {
      const idx = parseInt(e.target.dataset.idx, 10);
      state.history.splice(idx, 1);
      saveState(state);
      render();
    }
  });

  container.querySelectorAll('.mult-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.catchMultiplier = parseInt(btn.dataset.mult, 10);
      saveState(state);
      render();
    });
  });

  container.querySelector('#sl-chk-lucky-egg').addEventListener('change', (e) => {
    state.luckyEgg = e.target.checked;
    saveState(state);
    render();
  });

  container.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      container.querySelectorAll('.nav-tab').forEach((t) => t.classList.remove('active'));
      container.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
      tab.classList.add('active');
      container.querySelector(`#${tab.dataset.tab}`).classList.add('active');
    });
  });

  container
    .querySelector('#sl-btn-open-settings')
    .addEventListener('click', () => ctx.openGlobalSettings());

  render();

  return {
    unmount() {},
  };
}
