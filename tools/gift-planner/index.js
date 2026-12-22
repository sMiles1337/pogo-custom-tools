// Friend & Gift Planner — 4-Tab Interactive Tool UI
// Includes CSV Export, Full Manual Add/Edit, Bulk Edit, Seed Reload & Blue-Halo Daily Rollover
import {
  FRIENDSHIP_TIERS,
  FRIENDS_LIST_CAP,
  PROTECT_TAG_OPTIONS,
  applyBulkEdit,
  applyInteraction,
  buildSessionQueues,
  cloneDefaultThresholds,
  computeSnapshotDelta,
  createFriend,
  evaluateTrimAudit,
  exportFriendsCsv,
  getCsvTemplate,
  getDaysQuiet,
  getEffectiveCaps,
  getGiftHoldDays,
  getLocalDateKey,
  getTierMeta,
  hasBlueHaloToday,
  mergeImportedFriends,
  parseImportText,
  sentToday,
} from './giftLogic.js';
import {
  buildSeededGiftState,
  createUndoStack,
  loadGiftState,
  readShadowTrackerLevel,
  saveGiftState,
} from './giftState.js';
import { SEED_FRIENDS } from './seedData.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHearts(tier) {
  const t = Math.max(0, Math.min(5, Number(tier) || 0));
  if (t === 5) return `<span style="color:#c084fc;" title="Forever Friend">♾️</span>`;
  if (t === 0) return `<span style="color:var(--text-muted);" title="Tier unset">○○○○</span>`;
  const filled = '♥'.repeat(t);
  const empty = '♡'.repeat(4 - t);
  const color = getTierMeta(t).color;
  return `<span style="color:${color};" title="${getTierMeta(t).name}">${filled}</span><span style="opacity:0.35;">${empty}</span>`;
}

function getAltLabel(friend) {
  const parts = [];
  if (friend.displayName && friend.displayName.toLowerCase() !== friend.name.toLowerCase()) {
    parts.push(friend.displayName);
  }
  if (
    friend.nianticId &&
    friend.nianticId.toLowerCase() !== friend.name.toLowerCase() &&
    friend.nianticId.toLowerCase() !== (friend.displayName || '').toLowerCase()
  ) {
    parts.push(`ID: ${friend.nianticId}`);
  }
  return parts.join(' · ');
}

function downloadTextFile(filename, content, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function mount(container) {
  const todayKey = getLocalDateKey();
  let state = loadGiftState(todayKey);
  const undoStack = createUndoStack(15);

  // Ephemeral UI state
  let toastMessage = '';
  let quickHaloQuery = '';
  let rosterQuery = '';
  let rosterFilter = 'all';
  let rosterSort = 'name';
  let rosterLimit = 50;
  let auditBucket = 'needsCheck'; // 'needsCheck' | 'watchList' | 'safeTrim'
  let detailFriendId = null;
  let addModalOpen = false;

  // Bulk edit ephemeral state
  let bulkMode = false;
  let selectedIds = new Set();

  // Import UI ephemeral state
  let importText = '';
  let importDefaultTier = 0;
  let importDefaultRole = 'both';
  let importDuplicateMode = 'merge';

  function syncShadowLevelIfEnabled() {
    if (!state.settings.syncShadowLevel) return null;
    const sl = readShadowTrackerLevel();
    if (sl !== null) {
      state.settings.trainerLevel = sl;
    }
    return sl;
  }
  syncShadowLevelIfEnabled();

  function setToast(msg) {
    toastMessage = msg;
  }

  function snapshotForUndo() {
    undoStack.push({
      friends: state.friends,
      session: state.session,
    });
  }

  function persistAndRender() {
    saveGiftState(state);
    render();
  }

  function updateFriendById(id, updater) {
    const idx = state.friends.findIndex((f) => f.id === id);
    if (idx < 0) return null;
    const updated = updater(state.friends[idx]);
    state.friends[idx] = updated;
    return updated;
  }

  function handleInteractionAction(friendId, action) {
    const target = state.friends.find((f) => f.id === friendId);
    if (!target) return;
    snapshotForUndo();

    const updated = applyInteraction(target, action, todayKey);
    updateFriendById(friendId, () => updated);

    if (action === 'open' || action === 'open_and_send') {
      state.session.opensUsedToday = (state.session.opensUsedToday || 0) + 1;
    }
    if (action === 'send' || action === 'open_and_send') {
      state.session.giftsOnHand = Math.max(0, (state.session.giftsOnHand || 0) - 1);
      state.session.sendsUsedToday = (state.session.sendsUsedToday || 0) + 1;
    }

    const labelMap = {
      open: `Opened gift from ${target.name}.`,
      send: `Sent gift to ${target.name}.`,
      open_and_send: `Opened & sent return gift to ${target.name}!`,
      blue_halo: `Logged Blue Halo for ${target.name}.`,
      raid: `Logged Raid interaction with ${target.name}.`,
      still_holding: `Marked ${target.name} as still holding your gift.`,
      gift_opened_by_them: `Cleared held gift & logged interaction for ${target.name}.`,
      weekly_7: `Added +7 Weekly Challenge points for ${target.name}!`,
      weekly_30: `Added +30 boosted Weekly Challenge points for ${target.name}!`,
    };
    setToast(labelMap[action] || `Updated ${target.name}.`);
    persistAndRender();
  }

  function renderSummaryStrip(audit) {
    const total = state.friends.length;
    const haloToday = state.friends.filter((f) => hasBlueHaloToday(f, todayKey)).length;
    return `
      <div class="gp-summary-strip">
        <div class="gp-stat-pill">
          <span class="gp-stat-label">Friends</span>
          <span class="gp-stat-value">${total} <span class="muted-note" style="font-size:0.74rem;">/ ${FRIENDS_LIST_CAP}</span></span>
        </div>
        <div class="gp-stat-pill">
          <span class="gp-stat-label">Blue Halo Today</span>
          <span class="gp-stat-value halo-accent">${haloToday}</span>
        </div>
        <div class="gp-stat-pill">
          <span class="gp-stat-label">Needs Check</span>
          <span class="gp-stat-value warn-accent">${audit.needsCheck.length}</span>
        </div>
        <div class="gp-stat-pill">
          <span class="gp-stat-label">Safe Trim</span>
          <span class="gp-stat-value trim-accent">${audit.safeTrim.length}</span>
        </div>
      </div>
    `;
  }

  function renderTabs() {
    const tabs = [
      { id: 'session', icon: '🎁', label: 'Gift Session' },
      { id: 'roster', icon: '👥', label: 'Roster' },
      { id: 'audit', icon: '🧹', label: 'Trim Audit' },
      { id: 'settings', icon: '⚙️', label: 'Caps & Import' },
    ];
    return `
      <div class="gp-tabs" role="tablist">
        ${tabs
          .map(
            (t) => `
          <button class="gp-tab-btn ${state.activeTab === t.id ? 'active' : ''}"
                  type="button" role="tab" aria-selected="${state.activeTab === t.id}"
                  data-gp-tab="${t.id}">
            <span>${t.icon}</span>
            <span>${t.label}</span>
          </button>
        `
          )
          .join('')}
      </div>
    `;
  }

  function renderFriendMetaChips(friend, { extraChips = '' } = {}) {
    const tierMeta = getTierMeta(friend.tier);
    const daysQuiet = getDaysQuiet(friend, todayKey);
    const holdDays = getGiftHoldDays(friend, todayKey);
    const halo = hasBlueHaloToday(friend, todayKey);
    const sent = sentToday(friend, todayKey);

    const chips = [];
    chips.push(`<span class="gp-chip">${tierMeta.short}${friend.daysToNext !== null ? ` · ${friend.daysToNext}d left` : ''}</span>`);
    if (halo) chips.push(`<span class="gp-chip halo">🔵 Halo</span>`);
    if (sent) chips.push(`<span class="gp-chip sent-today">✉️ Sent Today</span>`);
    if (friend.hasGiftForMe) chips.push(`<span class="gp-chip gift">🎁 Waiting</span>`);
    if (friend.holdingMyGift) chips.push(`<span class="gp-chip hold">⏳ Holding${holdDays > 0 ? ` ${holdDays}d` : ''}</span>`);
    if (friend.role === 'raid') chips.push(`<span class="gp-chip raid">⚔️ Raid-Only</span>`);
    if (friend.lucky) chips.push(`<span class="gp-chip lucky">✨ Lucky</span>`);
    if (friend.tier === 5 && friend.remoteTradeReady) chips.push(`<span class="gp-chip protect">🌐 Remote Trade</span>`);
    if (friend.protected) chips.push(`<span class="gp-chip protect">${(friend.protectTags || []).includes('irl') ? '🏠 IRL' : '🛡️ Protected'}</span>`);
    if (daysQuiet > 0 && !halo) chips.push(`<span class="gp-chip">${daysQuiet}d quiet</span>`);
    if (extraChips) chips.push(extraChips);

    return chips.join('');
  }

  // --- TAB 1: GIFT SESSION ---
  function renderSessionTab() {
    const caps = getEffectiveCaps(state.settings);
    const opensRemaining = Math.max(0, caps.dailyOpenCap - (state.session.opensUsedToday || 0));
    const sendsRemaining = Math.max(0, caps.dailySendCap - (state.session.sendsUsedToday || 0));
    const queues = buildSessionQueues({
      friends: state.friends,
      todayKey,
      opensRemaining,
      giftsOnHand: state.session.giftsOnHand,
      sendsRemaining,
      strategyMode: state.settings.strategyMode,
      skippedOpenIds: state.session.skippedOpenIds,
      skippedSendIds: state.session.skippedSendIds,
      thresholds: state.settings.thresholds,
    });

    const quickMatches = quickHaloQuery.trim()
      ? state.friends
          .filter(
            (f) =>
              f.name.toLowerCase().includes(quickHaloQuery.trim().toLowerCase()) ||
              (f.displayName || '').toLowerCase().includes(quickHaloQuery.trim().toLowerCase())
          )
          .slice(0, 6)
      : [];

    const modes = [
      { id: 'evenRotation', label: 'Even Rotation' },
      { id: 'catchUpLowest', label: 'Catch Up Lowest' },
      { id: 'closestMilestone', label: 'Closest Milestone' },
    ];

    const openHtml = queues.openQueue.length
      ? queues.openQueue
          .map(({ friend, canAlsoSend }) => {
            const halo = hasBlueHaloToday(friend, todayKey);
            const alt = getAltLabel(friend);
            return `
            <div class="gp-row ${halo ? 'has-halo' : ''}">
              <div class="gp-row-top">
                <button class="gp-name-btn" type="button" data-open-detail="${friend.id}">
                  ${halo ? '<span class="gp-halo-dot"></span>' : ''}
                  <span>${escapeHtml(friend.name)}</span>
                  ${alt ? `<span class="gp-alt-name">(${escapeHtml(alt)})</span>` : ''}
                </button>
                <span class="gp-hearts">${renderHearts(friend.tier)}</span>
              </div>
              <div class="gp-row-meta">${renderFriendMetaChips(friend)}</div>
              <div class="gp-row-actions">
                <button class="gp-act-btn primary" type="button" data-action="open" data-fid="${friend.id}">🎁 Open</button>
                ${
                  canAlsoSend && queues.effectiveSendLimit > 0
                    ? `<button class="gp-act-btn halo" type="button" data-action="open_and_send" data-fid="${friend.id}">🎁+📤 Open &amp; Send</button>`
                    : ''
                }
                <button class="gp-act-btn" type="button" data-skip-open="${friend.id}">⏭ Skip</button>
              </div>
            </div>
          `;
          })
          .join('')
      : `<div class="gp-empty-state">${
          state.friends.length === 0
            ? 'No friends added yet. Add manually in <b>Roster</b> or load data in <b>Caps &amp; Import</b>!'
            : opensRemaining === 0
              ? 'Daily Open cap reached! Reset or raise cap in <b>Caps &amp; Import</b>.'
              : 'No eligible friends left to open today.'
        }</div>`;

    const sendHtml = queues.sendQueue.length
      ? queues.sendQueue
          .map(({ friend, isReturnGift, hasBlueHalo }) => {
            const extra = isReturnGift ? `<span class="gp-chip return">↩ Return Gift</span>` : '';
            const alt = getAltLabel(friend);
            return `
            <div class="gp-row ${isReturnGift ? 'is-return' : hasBlueHalo ? 'has-halo' : ''}">
              <div class="gp-row-top">
                <button class="gp-name-btn" type="button" data-open-detail="${friend.id}">
                  ${hasBlueHalo ? '<span class="gp-halo-dot"></span>' : ''}
                  <span>${escapeHtml(friend.name)}</span>
                  ${alt ? `<span class="gp-alt-name">(${escapeHtml(alt)})</span>` : ''}
                </button>
                <span class="gp-hearts">${renderHearts(friend.tier)}</span>
              </div>
              <div class="gp-row-meta">${renderFriendMetaChips(friend, { extraChips: extra })}</div>
              <div class="gp-row-actions">
                <button class="gp-act-btn primary" type="button" data-action="send" data-fid="${friend.id}">📤 Sent</button>
                <button class="gp-act-btn" type="button" data-action="still_holding" data-fid="${friend.id}">⏳ Holding</button>
                ${
                  !hasBlueHalo
                    ? `<button class="gp-act-btn halo" type="button" data-action="blue_halo" data-fid="${friend.id}">🔵 Halo</button>`
                    : ''
                }
                <button class="gp-act-btn" type="button" data-skip-send="${friend.id}">⏭</button>
              </div>
            </div>
          `;
          })
          .join('')
      : `<div class="gp-empty-state">${
          state.friends.length === 0
            ? 'Add or import friends first to generate your Send queue.'
            : sendsRemaining <= 0
              ? 'Daily Send cap reached for today (resets tomorrow). Adjust <b>Sends Left Today</b> above if you still have sends.'
              : state.session.giftsOnHand <= 0
                ? 'No gifts currently in bag. Gather gifts and update <b>Gifts on Hand</b> above!'
                : 'All giftable friends are either holding a gift or already sent today.'
        }</div>`;

    return `
      <section class="glass-card gp-session-card">
        <div class="gp-counter-grid">
          <div class="gp-counter-box">
            <div class="gp-counter-head">
              <span class="gp-stat-label">Gifts on Hand</span>
              <span class="muted-note">Bag Max ${caps.maxHold}</span>
            </div>
            <div class="gp-counter-row">
              <button class="gp-step-btn" type="button" data-step-gifts="-5">−</button>
              <input class="gp-num-input" id="gp-input-gifts" type="number" min="0" max="200" value="${state.session.giftsOnHand}">
              <button class="gp-step-btn" type="button" data-step-gifts="5">+</button>
            </div>
          </div>

          <div class="gp-counter-box">
            <div class="gp-counter-head">
              <span class="gp-stat-label">Sends Left Today</span>
              <span class="muted-note">Cap ${caps.dailySendCap}</span>
            </div>
            <div class="gp-counter-row">
              <button class="gp-step-btn" type="button" data-step-sends="-5">−</button>
              <input class="gp-num-input" id="gp-input-sends-left" type="number" min="0" max="300" value="${sendsRemaining}">
              <button class="gp-step-btn" type="button" data-step-sends="5">+</button>
            </div>
          </div>

          <div class="gp-counter-box">
            <div class="gp-counter-head">
              <span class="gp-stat-label">Opens Left Today</span>
              <span class="muted-note">Cap ${caps.dailyOpenCap}</span>
            </div>
            <div class="gp-counter-row">
              <button class="gp-step-btn" type="button" data-step-opens="-1">−</button>
              <input class="gp-num-input" id="gp-input-opens-left" type="number" min="0" max="150" value="${opensRemaining}">
              <button class="gp-step-btn" type="button" data-step-opens="1">+</button>
            </div>
          </div>
        </div>

        <div class="gp-toolbar-row">
          <div class="pill-group" role="group" aria-label="Recommendation Priority">
            ${modes
              .map(
                (m) => `
              <button class="pill-btn ${state.settings.strategyMode === m.id ? 'active' : ''}"
                      type="button" data-strategy="${m.id}">
                ${m.label}
              </button>
            `
              )
              .join('')}
          </div>
          <div style="display:flex; gap:6px;">
            ${
              undoStack.size > 0
                ? `<button class="btn" id="gp-btn-undo" type="button">↩ Undo (${undoStack.size})</button>`
                : ''
            }
            ${
              state.session.skippedOpenIds.length || state.session.skippedSendIds.length
                ? `<button class="btn" id="gp-btn-clear-skips" type="button">Reset Skips</button>`
                : ''
            }
          </div>
        </div>

        <div class="gp-field">
          <input class="gp-text-input" id="gp-quick-halo" type="search"
                 placeholder="Quick-log Raid / Blue Halo (type friend name)..."
                 value="${escapeHtml(quickHaloQuery)}">
          ${
            quickMatches.length
              ? `<div class="gp-quick-halo-results" style="margin-top:4px;">
                  ${quickMatches
                    .map(
                      (f) => `
                    <button class="gp-act-btn halo" style="flex:0 0 auto;" type="button" data-action="raid" data-fid="${f.id}">
                      ⚔️/🔵 ${escapeHtml(f.name)}
                    </button>
                  `
                    )
                    .join('')}
                </div>`
              : ''
          }
        </div>
        ${toastMessage ? `<div class="gp-toast">${escapeHtml(toastMessage)}</div>` : ''}
      </section>

      <div class="gp-queues-grid">
        <section class="glass-card gp-queue-card">
          <div class="gp-queue-header">
            <h3 class="section-heading">🎁 Open Queue</h3>
            <span class="badge badge-progress">${queues.openQueue.length} / ${queues.openTotalEligible} eligible</span>
          </div>
          <p class="muted-note">Excludes blue-haloed friends today so you never waste a daily open.</p>
          <div class="gp-list">${openHtml}</div>
        </section>

        <section class="glass-card gp-queue-card">
          <div class="gp-queue-header">
            <h3 class="section-heading">📤 Send Queue</h3>
            <span class="badge badge-reached">${queues.sendQueue.length} / ${queues.sendTotalEligible} giftable</span>
          </div>
          <p class="muted-note">
            Can send up to <b>${queues.effectiveSendLimit}</b> now (${
              queues.sendLimitedBy === 'dailyCap'
                ? 'capped by Sends Left Today'
                : queues.sendLimitedBy === 'giftsOnHand'
                  ? 'capped by Gifts on Hand'
                  : 'bag & daily send cap matched'
            }). Blue-haloed friends stay eligible unless sent today. ${
              queues.returnGiftCount > 0 ? `<b>${queues.returnGiftCount}</b> Return Gift(s) pinned.` : ''
            }
          </p>
          <div class="gp-list">${sendHtml}</div>
        </section>
      </div>
    `;
  }

  // --- TAB 2: ROSTER ---
  function getFilteredRoster(audit) {
    const needsCheckIds = new Set(audit.needsCheck.map((e) => e.friend.id));
    const q = rosterQuery.trim().toLowerCase();

    const filtered = state.friends.filter((f) => {
      if (q) {
        const hay = `${f.name} ${f.displayName || ''} ${f.nianticId || ''} ${f.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (rosterFilter) {
        case 'tier0': return f.tier === 0;
        case 'tier1': return f.tier === 1;
        case 'tier2': return f.tier === 2;
        case 'tier3': return f.tier === 3;
        case 'tier4': return f.tier === 4;
        case 'tier5': return f.tier === 5;
        case 'halo': return hasBlueHaloToday(f, todayKey);
        case 'sentToday': return sentToday(f, todayKey);
        case 'waiting': return f.hasGiftForMe;
        case 'holding': return f.holdingMyGift;
        case 'raid': return f.role === 'raid';
        case 'lucky': return f.lucky;
        case 'protected': return f.protected;
        case 'needsCheck': return needsCheckIds.has(f.id);
        default: return true;
      }
    });

    filtered.sort((a, b) => {
      if (rosterSort === 'tierDesc') return b.tier - a.tier || a.name.localeCompare(b.name);
      if (rosterSort === 'tierAsc') return a.tier - b.tier || a.name.localeCompare(b.name);
      if (rosterSort === 'quiet') return getDaysQuiet(b, todayKey) - getDaysQuiet(a, todayKey) || a.name.localeCompare(b.name);
      if (rosterSort === 'milestone') {
        const da = a.daysToNext ?? 9999;
        const db = b.daysToNext ?? 9999;
        return da - db || b.tier - a.tier || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });

    return filtered;
  }

  function renderBulkBar(filtered, visible) {
    if (!bulkMode) return '';
    return `
      <div class="gp-bulk-bar">
        <div class="gp-bulk-head">
          <span class="section-heading" style="font-size:0.9rem;">☑️ Bulk Edit — ${selectedIds.size} selected</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="gp-act-btn" type="button" id="gp-bulk-sel-visible">Select Visible (${visible.length})</button>
            <button class="gp-act-btn" type="button" id="gp-bulk-sel-filtered">Select All Filtered (${filtered.length})</button>
            <button class="gp-act-btn" type="button" id="gp-bulk-clear">Clear</button>
          </div>
        </div>
        <div class="gp-bulk-controls">
          <select class="goal-select" id="gp-bulk-tier">
            <option value="">Set Tier...</option>
            ${FRIENDSHIP_TIERS.map((ft) => `<option value="${ft.tier}">${ft.name} (${ft.tier})</option>`).join('')}
          </select>
          <select class="goal-select" id="gp-bulk-role">
            <option value="">Set Role...</option>
            <option value="both">Gift &amp; Raid</option>
            <option value="gift">Gift Only</option>
            <option value="raid">Raid-Only</option>
          </select>
          <button class="gp-act-btn primary" type="button" id="gp-bulk-apply-selects" ${selectedIds.size === 0 ? 'disabled' : ''}>Apply Tier/Role</button>
        </div>
        <div class="gp-bulk-controls">
          <button class="gp-act-btn halo" type="button" data-bulk-patch="haloOn" ${selectedIds.size === 0 ? 'disabled' : ''}>🔵 Halo ON</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="haloOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Halo OFF</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="sentOn" ${selectedIds.size === 0 ? 'disabled' : ''}>✉️ Sent Today</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="sentOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Clear Sent</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="holdOn" ${selectedIds.size === 0 ? 'disabled' : ''}>⏳ Holding ON</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="holdOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Clear Holding</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="giftOn" ${selectedIds.size === 0 ? 'disabled' : ''}>🎁 Waiting ON</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="giftOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Clear Waiting</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="luckyOn" ${selectedIds.size === 0 ? 'disabled' : ''}>✨ Lucky ON</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="luckyOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Lucky OFF</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="irlOn" ${selectedIds.size === 0 ? 'disabled' : ''}>🏠 IRL Lock</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="protectOn" ${selectedIds.size === 0 ? 'disabled' : ''}>🛡️ Protect</button>
          <button class="gp-act-btn" type="button" data-bulk-patch="protectOff" ${selectedIds.size === 0 ? 'disabled' : ''}>Unlock</button>
          <button class="gp-act-btn danger" type="button" id="gp-bulk-delete" ${selectedIds.size === 0 ? 'disabled' : ''}>🗑️ Delete</button>
        </div>
      </div>
    `;
  }

  function renderRosterTab(audit) {
    const filtered = getFilteredRoster(audit);
    const visible = filtered.slice(0, rosterLimit);

    const filterChips = [
      { id: 'all', label: 'All' },
      { id: 'tier0', label: 'Unset/New' },
      { id: 'tier1', label: 'Good' },
      { id: 'tier2', label: 'Great' },
      { id: 'tier3', label: 'Ultra' },
      { id: 'tier4', label: 'Best' },
      { id: 'tier5', label: 'Forever' },
      { id: 'halo', label: '🔵 Halo' },
      { id: 'sentToday', label: '✉️ Sent Today' },
      { id: 'waiting', label: '🎁 Waiting' },
      { id: 'holding', label: '⏳ Holding' },
      { id: 'raid', label: '⚔️ Raid-Only' },
      { id: 'lucky', label: '✨ Lucky' },
      { id: 'protected', label: '🛡️ Protected' },
      { id: 'needsCheck', label: '🔍 Needs Check' },
    ];

    return `
      <section class="glass-card gp-filter-bar">
        <div class="gp-toolbar-row">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-primary" id="gp-btn-open-add-modal" type="button">➕ Add Friend</button>
            <button class="btn ${bulkMode ? 'btn-add' : ''}" id="gp-btn-toggle-bulk" type="button">
              ${bulkMode ? '✕ Exit Bulk Edit' : '☑️ Bulk Edit'}
            </button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${
              undoStack.size > 0
                ? `<button class="btn" id="gp-btn-undo" type="button">↩ Undo (${undoStack.size})</button>`
                : ''
            }
            <button class="btn" id="gp-btn-roster-export" type="button">📥 Export CSV</button>
          </div>
        </div>

        ${renderBulkBar(filtered, visible)}

        <div class="gp-filter-row">
          <input class="gp-text-input" id="gp-roster-search" type="search" placeholder="Search codename, display name, Niantic ID, or notes..." value="${escapeHtml(rosterQuery)}">
          <select class="goal-select" id="gp-roster-sort">
            <option value="name" ${rosterSort === 'name' ? 'selected' : ''}>Sort: Name (A–Z)</option>
            <option value="tierDesc" ${rosterSort === 'tierDesc' ? 'selected' : ''}>Sort: Highest Tier</option>
            <option value="tierAsc" ${rosterSort === 'tierAsc' ? 'selected' : ''}>Sort: Lowest Tier</option>
            <option value="quiet" ${rosterSort === 'quiet' ? 'selected' : ''}>Sort: Longest Quiet</option>
            <option value="milestone" ${rosterSort === 'milestone' ? 'selected' : ''}>Sort: Closest Milestone</option>
          </select>
        </div>

        <div class="pill-group">
          ${filterChips
            .map(
              (c) => `<button class="pill-btn ${rosterFilter === c.id ? 'active' : ''}" type="button" data-roster-filter="${c.id}">${c.label}</button>`
            )
            .join('')}
        </div>
        ${toastMessage ? `<div class="gp-toast">${escapeHtml(toastMessage)}</div>` : ''}
      </section>

      <section class="glass-card gp-queue-card">
        <div class="gp-queue-header">
          <h3 class="section-heading">Showing ${visible.length} of ${filtered.length} friend(s)</h3>
          <span class="muted-note">Tap a name to edit all fields</span>
        </div>

        <div class="gp-list">
          ${
            visible.length
              ? visible
                  .map((f) => {
                    const halo = hasBlueHaloToday(f, todayKey);
                    const alt = getAltLabel(f);
                    const checked = selectedIds.has(f.id);
                    return `
                    <div class="gp-row ${halo ? 'has-halo' : ''} ${bulkMode && checked ? 'is-selected' : ''}">
                      <div class="gp-row-top">
                        <div class="gp-row-check-wrap">
                          ${
                            bulkMode
                              ? `<input class="gp-row-check" type="checkbox" data-bulk-check="${f.id}" ${checked ? 'checked' : ''}>`
                              : ''
                          }
                          <button class="gp-name-btn" type="button" data-open-detail="${f.id}">
                            ${halo ? '<span class="gp-halo-dot"></span>' : ''}
                            <span>${escapeHtml(f.name)}</span>
                            ${alt ? `<span class="gp-alt-name">(${escapeHtml(alt)})</span>` : ''}
                          </button>
                        </div>
                        <span class="gp-hearts">${renderHearts(f.tier)}</span>
                      </div>
                      <div class="gp-row-meta">${renderFriendMetaChips(f)}</div>
                      <div class="gp-row-actions">
                        ${!halo ? `<button class="gp-act-btn halo" type="button" data-action="blue_halo" data-fid="${f.id}">🔵 Halo</button>` : ''}
                        ${
                          f.holdingMyGift
                            ? `<button class="gp-act-btn" type="button" data-action="gift_opened_by_them" data-fid="${f.id}">✓ They Opened</button>`
                            : f.role !== 'raid' && !sentToday(f, todayKey)
                              ? `<button class="gp-act-btn" type="button" data-action="send" data-fid="${f.id}">📤 Send</button>`
                              : ''
                        }
                        <button class="gp-act-btn" type="button" data-toggle-protect="${f.id}">
                          ${f.protected ? '🔓 Unlock' : '🛡️ Protect'}
                        </button>
                        <button class="gp-act-btn" type="button" data-open-detail="${f.id}">Edit</button>
                      </div>
                    </div>
                  `;
                  })
                  .join('')
              : `<div class="gp-empty-state">No friends match your search or filter.</div>`
          }
        </div>

        ${
          filtered.length > visible.length
            ? `<button class="btn" id="gp-btn-show-more" type="button">Show More (${filtered.length - visible.length} remaining)</button>`
            : ''
        }
      </section>
    `;
  }

  // --- TAB 3: TRIM AUDIT ---
  function renderAuditTab(audit) {
    const activeList = audit[auditBucket] || [];
    const descriptions = {
      needsCheck: 'Friends who went quiet or have an aging gift — grab a quick Recently Caught / Scopely Last Login check (or optional stats) to help the algorithm decide.',
      watchList: 'Stalled friends or single 2+ day checks. High-tier friends (Ultra / Best / Forever) stay here until you confirm dormancy with a repeat check or 0 stat delta.',
      safeTrim: 'Conservative removal candidates. Protected friends are never listed here, and Ultra/Best/Forever friends require confirmed dormancy.',
    };

    return `
      <section class="glass-card gp-queue-card">
        <div class="gp-funnel-bar">
          <button class="gp-funnel-step ${auditBucket === 'needsCheck' ? 'active' : ''}" type="button" data-audit-bucket="needsCheck">
            <div class="gp-funnel-count" style="color:#f59e0b;">${audit.needsCheck.length}</div>
            <div class="gp-funnel-label">🔍 Needs Check</div>
          </button>
          <button class="gp-funnel-step ${auditBucket === 'watchList' ? 'active' : ''}" type="button" data-audit-bucket="watchList">
            <div class="gp-funnel-count" style="color:#38bdf8;">${audit.watchList.length}</div>
            <div class="gp-funnel-label">👀 Watch List</div>
          </button>
          <button class="gp-funnel-step ${auditBucket === 'safeTrim' ? 'active' : ''}" type="button" data-audit-bucket="safeTrim">
            <div class="gp-funnel-count" style="color:#fb7185;">${audit.safeTrim.length}</div>
            <div class="gp-funnel-label">🧹 Safe Trim</div>
          </button>
        </div>
        <p class="muted-note">${descriptions[auditBucket]} (${audit.protectedCount} friend(s) currently Protected from trimming.)</p>
        ${toastMessage ? `<div class="gp-toast">${escapeHtml(toastMessage)}</div>` : ''}
      </section>

      <section class="glass-card gp-queue-card">
        <div class="gp-list">
          ${
            activeList.length
              ? activeList
                  .map(({ friend, prompt, confidence }) => {
                    const badgeClass =
                      confidence === 'Confirmed Dormant'
                        ? 'badge-locked'
                        : auditBucket === 'safeTrim'
                          ? 'badge-progress'
                          : 'badge-locked';
                    return `
                    <div class="gp-row">
                      <div class="gp-row-top">
                        <button class="gp-name-btn" type="button" data-open-detail="${friend.id}">
                          <span>${escapeHtml(friend.name)}</span>
                        </button>
                        <span class="gp-hearts">${renderHearts(friend.tier)}</span>
                      </div>
                      <div class="gp-row-meta">
                        ${renderFriendMetaChips(friend)}
                        <span class="badge ${badgeClass}">${escapeHtml(confidence)}</span>
                      </div>
                      <div class="muted-note">${escapeHtml(prompt)}</div>
                      <div class="gp-row-actions">
                        <button class="gp-act-btn halo" type="button" data-check-active="${friend.id}">✓ Active Today</button>
                        <button class="gp-act-btn" type="button" data-check-twoplus="${friend.id}">2+ Days Ago</button>
                        <button class="gp-act-btn" type="button" data-open-detail="${friend.id}">📊 Log Stats</button>
                        <button class="gp-act-btn" type="button" data-toggle-protect="${friend.id}">🛡️ Protect</button>
                        ${
                          auditBucket === 'safeTrim'
                            ? `<button class="gp-act-btn danger" type="button" data-remove-friend="${friend.id}">🗑️ Remove</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                  })
                  .join('')
              : `<div class="gp-empty-state">Nothing in this tier right now — your friends list looks clean!</div>`
          }
        </div>
      </section>
    `;
  }

  // --- TAB 4: CAPS & IMPORT ---
  function renderSettingsTab() {
    const caps = getEffectiveCaps(state.settings);
    const shadowLv = readShadowTrackerLevel();
    const t = state.settings.thresholds;
    const preview = parseImportText(importText, {
      defaultTier: importDefaultTier,
      defaultRole: importDefaultRole,
      todayKey,
    });

    const existingNames = new Set(state.friends.map((f) => f.name.toLowerCase()));
    const previewNew = preview.records.filter((r) => !existingNames.has(r.name.toLowerCase())).length;
    const previewDup = preview.records.length - previewNew;

    return `
      <section class="glass-card gp-queue-card">
        <h3 class="section-heading">🎚️ Trainer Level &amp; GO Pass Caps</h3>
        <div class="gp-settings-grid">
          <div class="gp-field">
            <label for="gp-set-level">Trainer Level (1–80)</label>
            <input class="gp-num-input" id="gp-set-level" type="number" min="1" max="80" value="${state.settings.trainerLevel}">
          </div>
          <label class="gp-checkbox-row" style="align-self:end;">
            <span>Sync from Shadow Level ${shadowLv ? `(L${shadowLv})` : '(No Data)'}</span>
            <input type="checkbox" id="gp-set-sync-shadow" ${state.settings.syncShadowLevel ? 'checked' : ''}>
          </label>
        </div>

        <label class="gp-checkbox-row">
          <span>Active GO Pass / Event Gift Bonuses</span>
          <input type="checkbox" id="gp-set-gopass" ${state.settings.goPassActive ? 'checked' : ''}>
        </label>

        <div class="gp-settings-grid" style="grid-template-columns: repeat(3, 1fr);">
          <div class="gp-field">
            <label for="gp-set-hold-bonus">+Hold Bonus</label>
            <input class="gp-num-input" id="gp-set-hold-bonus" type="number" min="0" max="60" value="${state.settings.goPassHoldBonus}">
          </div>
          <div class="gp-field">
            <label for="gp-set-open-bonus">+Open Bonus</label>
            <input class="gp-num-input" id="gp-set-open-bonus" type="number" min="0" max="60" value="${state.settings.goPassOpenBonus}">
          </div>
          <div class="gp-field">
            <label for="gp-set-send-bonus">+Spin/Send Bonus</label>
            <input class="gp-num-input" id="gp-set-send-bonus" type="number" min="0" max="100" value="${state.settings.goPassSendBonus}">
          </div>
        </div>

        <div class="gp-settings-grid" style="grid-template-columns: repeat(3, 1fr);">
          <div class="gp-field">
            <label for="gp-set-custom-hold">Custom Max Hold (opt.)</label>
            <input class="gp-num-input" id="gp-set-custom-hold" type="number" min="1" max="200" placeholder="Auto (${caps.baseHold + caps.holdBonus})" value="${state.settings.customHoldCap ?? ''}">
          </div>
          <div class="gp-field">
            <label for="gp-set-custom-send">Custom Daily Send (opt.)</label>
            <input class="gp-num-input" id="gp-set-custom-send" type="number" min="1" max="300" placeholder="Auto (${100 + caps.sendBonus})" value="${state.settings.customSendCap ?? ''}">
          </div>
          <div class="gp-field">
            <label for="gp-set-custom-open">Custom Daily Open (opt.)</label>
            <input class="gp-num-input" id="gp-set-custom-open" type="number" min="1" max="150" placeholder="Auto (${30 + caps.openBonus})" value="${state.settings.customOpenCap ?? ''}">
          </div>
        </div>

        <div class="gp-delta-banner">
          Effective Caps: <b>Hold ${caps.maxHold}</b> (Base ${caps.baseHold} + ${caps.holdBonus}) •
          <b>Send ${caps.dailySendCap}/day</b> •
          <b>Open ${caps.dailyOpenCap}/day</b> (Base 30 + ${caps.openBonus})
        </div>
      </section>

      <section class="glass-card gp-queue-card">
        <div class="gp-queue-header">
          <h3 class="section-heading">🧹 Trim Audit Grace Periods (Days)</h3>
          <button class="btn" id="gp-btn-reset-thresholds" type="button">Reset Defaults</button>
        </div>
        <table class="gp-threshold-table">
          <thead>
            <tr>
              <th>Tier Band</th>
              <th>Needs Check</th>
              <th>Watch</th>
              <th>Safe Trim</th>
              <th>Gift Hold Watch</th>
            </tr>
          </thead>
          <tbody>
            ${[
              { key: 'low', label: 'New / Good (0–1)' },
              { key: 'great', label: 'Great (2)' },
              { key: 'ultra', label: 'Ultra (3)' },
              { key: 'high', label: 'Best / Forever (4–5)' },
            ]
              .map(
                (band) => `
              <tr>
                <td>${band.label}</td>
                <td><input class="gp-threshold-input" type="number" min="1" max="365" data-th-band="${band.key}" data-th-field="checkDays" value="${t[band.key].checkDays}"></td>
                <td><input class="gp-threshold-input" type="number" min="1" max="365" data-th-band="${band.key}" data-th-field="watchDays" value="${t[band.key].watchDays}"></td>
                <td><input class="gp-threshold-input" type="number" min="1" max="365" data-th-band="${band.key}" data-th-field="trimDays" value="${t[band.key].trimDays}"></td>
                <td><input class="gp-threshold-input" type="number" min="1" max="365" data-th-band="${band.key}" data-th-field="holdWatchDays" value="${t[band.key].holdWatchDays}"></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </section>

      <section class="glass-card gp-queue-card">
        <div class="gp-queue-header">
          <h3 class="section-heading">📥 Export, Seed &amp; Import</h3>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn" id="gp-btn-export-csv" type="button">📥 Export Roster CSV</button>
            <button class="btn" id="gp-btn-template" type="button">📄 CSV Template</button>
          </div>
        </div>
        <p class="muted-note">
          Export your full friends list anytime as CSV (includes <code>userId</code>, <code>nianticId</code>, <code>displayName</code>, <code>gamesList</code>, gift status, blue halo, and stats). You can also reload your initial 12/22 seed dataset below.
        </p>

        <div class="gp-toolbar-row">
          <button class="btn btn-sub" id="gp-btn-reload-seed" type="button">🌱 Reset to Initial Seed (${SEED_FRIENDS.length} Friends)</button>
        </div>

        <div class="gp-settings-grid" style="grid-template-columns: repeat(3, 1fr);">
          <div class="gp-field">
            <label for="gp-imp-tier">Default Tier</label>
            <select class="goal-select" id="gp-imp-tier">
              ${FRIENDSHIP_TIERS.map((ft) => `<option value="${ft.tier}" ${importDefaultTier === ft.tier ? 'selected' : ''}>${ft.short} (${ft.tier})</option>`).join('')}
            </select>
          </div>
          <div class="gp-field">
            <label for="gp-imp-role">Default Role</label>
            <select class="goal-select" id="gp-imp-role">
              <option value="both" ${importDefaultRole === 'both' ? 'selected' : ''}>Gift &amp; Raid</option>
              <option value="gift" ${importDefaultRole === 'gift' ? 'selected' : ''}>Gift Only</option>
              <option value="raid" ${importDefaultRole === 'raid' ? 'selected' : ''}>Raid-Only</option>
            </select>
          </div>
          <div class="gp-field">
            <label for="gp-imp-dup">Duplicates</label>
            <select class="goal-select" id="gp-imp-dup">
              <option value="merge" ${importDuplicateMode === 'merge' ? 'selected' : ''}>Merge / Update</option>
              <option value="skip" ${importDuplicateMode === 'skip' ? 'selected' : ''}>Skip Existing</option>
            </select>
          </div>
        </div>

        <textarea class="gp-textarea" id="gp-import-text" placeholder="Optional: paste CSV rows OR plain trainer names...">${escapeHtml(importText)}</textarea>

        <div class="gp-toolbar-row">
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn" id="gp-btn-upload-csv" type="button">📂 Load CSV/TXT File</button>
            <input type="file" id="gp-file-csv" accept=".csv,.tsv,.txt" style="display:none;">
          </div>
          <button class="btn btn-primary" id="gp-btn-run-import" type="button" ${preview.records.length === 0 ? 'disabled' : ''}>
            Import ${preview.records.length} Friend(s)
          </button>
        </div>

        ${
          preview.records.length > 0
            ? `<div class="gp-delta-banner">
                Preview (${preview.format.toUpperCase()}): <b>${previewNew}</b> new, <b>${previewDup}</b> existing (${importDuplicateMode === 'merge' ? 'will merge' : 'will skip'}).
                ${preview.warnings.length ? `<br>${escapeHtml(preview.warnings.slice(0, 2).join(' '))}` : ''}
              </div>`
            : ''
        }
        ${toastMessage ? `<div class="gp-toast">${escapeHtml(toastMessage)}</div>` : ''}
      </section>
    `;
  }

  // --- ADD FRIEND MODAL ---
  function renderAddModal() {
    if (!addModalOpen) return '';
    return `
      <div class="modal-overlay active" id="gp-add-modal" role="dialog" aria-modal="true">
        <div class="modal-box gp-modal-wide">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <h3 class="section-heading" style="font-size:1.15rem;">➕ Add New Friend</h3>
            <button class="icon-btn" id="gp-btn-close-add" type="button" aria-label="Close">✕</button>
          </div>

          <div class="gp-settings-grid">
            <div class="gp-field">
              <label>PGO Codename / Username *</label>
              <input class="gp-text-input" id="gp-new-name" type="text" placeholder="e.g. TrainerName123">
            </div>
            <div class="gp-field">
              <label>Display Name (optional)</label>
              <input class="gp-text-input" id="gp-new-display" type="text" placeholder="Scopely / Display Name">
            </div>
            <div class="gp-field">
              <label>Niantic ID (optional)</label>
              <input class="gp-text-input" id="gp-new-niantic" type="text" placeholder="Optional">
            </div>
            <div class="gp-field">
              <label>Games List (optional)</label>
              <input class="gp-text-input" id="gp-new-games" type="text" placeholder="PGO" value="PGO">
            </div>
            <div class="gp-field">
              <label>Friendship Tier</label>
              <select class="goal-select" id="gp-new-tier">
                ${FRIENDSHIP_TIERS.map((ft) => `<option value="${ft.tier}">${ft.name} (${ft.tier})</option>`).join('')}
              </select>
            </div>
            <div class="gp-field">
              <label>Days/Points to Next Tier</label>
              <input class="gp-num-input" id="gp-new-days" type="number" min="0" max="180" placeholder="Optional">
            </div>
            <div class="gp-field">
              <label>Role</label>
              <select class="goal-select" id="gp-new-role">
                <option value="both">Gift &amp; Raid</option>
                <option value="gift">Gift Only</option>
                <option value="raid">Raid-Only</option>
              </select>
            </div>
            <div class="gp-field">
              <label>Notes</label>
              <input class="gp-text-input" id="gp-new-notes" type="text" placeholder="Optional notes...">
            </div>
          </div>

          <div class="gp-settings-grid">
            <label class="gp-checkbox-row"><span>🎁 Sent Gift Waiting</span><input type="checkbox" id="gp-new-waiting"></label>
            <label class="gp-checkbox-row"><span>⏳ Holding My Gift</span><input type="checkbox" id="gp-new-holding"></label>
            <label class="gp-checkbox-row"><span>🔵 Blue Halo Today</span><input type="checkbox" id="gp-new-halo"></label>
            <label class="gp-checkbox-row"><span>✉️ Sent Today</span><input type="checkbox" id="gp-new-sent"></label>
            <label class="gp-checkbox-row"><span>✨ Lucky Friend</span><input type="checkbox" id="gp-new-lucky"></label>
            <label class="gp-checkbox-row"><span>🏠 IRL / Protected</span><input type="checkbox" id="gp-new-irl"></label>
          </div>

          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button class="btn" id="gp-btn-cancel-add" type="button">Cancel</button>
            <button class="btn btn-primary" id="gp-btn-confirm-add" type="button">Add Friend</button>
          </div>
        </div>
      </div>
    `;
  }

  // --- FRIEND DETAIL MODAL (ALL FIELDS EDITABLE) ---
  function renderDetailModal() {
    if (!detailFriendId) return '';
    const friend = state.friends.find((f) => f.id === detailFriendId);
    if (!friend) return '';

    const halo = hasBlueHaloToday(friend, todayKey);
    const sent = sentToday(friend, todayKey);
    const delta = computeSnapshotDelta(friend.snapshots, state.settings.thresholds.snapshotMinGapDays);
    const latestSnap = (friend.snapshots || []).length
      ? [...friend.snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(-1)[0]
      : null;

    return `
      <div class="modal-overlay active" id="gp-detail-modal" role="dialog" aria-modal="true">
        <div class="modal-box gp-modal-wide">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div>
              <h3 class="section-heading" style="font-size:1.15rem;">${escapeHtml(friend.name)}</h3>
              <div class="muted-note">${renderHearts(friend.tier)} ${getTierMeta(friend.tier).name}</div>
            </div>
            <button class="icon-btn" id="gp-btn-close-detail" type="button" aria-label="Close">✕</button>
          </div>

          <div class="gp-settings-grid">
            <div class="gp-field">
              <label>PGO Codename / Username</label>
              <input class="gp-text-input" id="gp-det-name" type="text" value="${escapeHtml(friend.name)}">
            </div>
            <div class="gp-field">
              <label>Display Name</label>
              <input class="gp-text-input" id="gp-det-display" type="text" value="${escapeHtml(friend.displayName || '')}">
            </div>
            <div class="gp-field">
              <label>Niantic ID</label>
              <input class="gp-text-input" id="gp-det-niantic" type="text" value="${escapeHtml(friend.nianticId || '')}">
            </div>
            <div class="gp-field">
              <label>Games List</label>
              <input class="gp-text-input" id="gp-det-games" type="text" value="${escapeHtml(friend.gamesList || '')}">
            </div>
            <div class="gp-field" style="grid-column: 1 / -1;">
              <label>User ID</label>
              <input class="gp-text-input" id="gp-det-userid" type="text" value="${escapeHtml(friend.userId || '')}">
            </div>
            <div class="gp-field">
              <label>Role</label>
              <select class="goal-select" id="gp-det-role">
                <option value="both" ${friend.role === 'both' ? 'selected' : ''}>Gift &amp; Raid</option>
                <option value="gift" ${friend.role === 'gift' ? 'selected' : ''}>Gift Only</option>
                <option value="raid" ${friend.role === 'raid' ? 'selected' : ''}>Raid-Only</option>
              </select>
            </div>
            <div class="gp-field">
              <label>Friendship Tier</label>
              <select class="goal-select" id="gp-det-tier">
                ${FRIENDSHIP_TIERS.map((ft) => `<option value="${ft.tier}" ${friend.tier === ft.tier ? 'selected' : ''}>${ft.name} (${ft.tier})</option>`).join('')}
              </select>
            </div>
            <div class="gp-field" style="grid-column: 1 / -1;">
              <label>Days/Points to Next Tier (optional)</label>
              <input class="gp-num-input" id="gp-det-days" type="number" min="0" max="180" placeholder="Optional" value="${friend.daysToNext ?? ''}">
            </div>
          </div>

          <div class="gp-modal-section">
            <span class="settings-group-title">Quick Status &amp; Weekly Challenge</span>
            <div class="gp-row-actions">
              <button class="gp-act-btn ${friend.hasGiftForMe ? 'primary' : ''}" type="button" data-det-toggle="hasGiftForMe">🎁 Gift Waiting</button>
              <button class="gp-act-btn ${friend.holdingMyGift ? 'danger' : ''}" type="button" data-det-toggle="holdingMyGift">⏳ Holding My Gift</button>
              <button class="gp-act-btn ${sent ? 'halo' : ''}" type="button" data-det-toggle="sentToday">✉️ Sent Today</button>
              <button class="gp-act-btn ${halo ? 'halo' : ''}" type="button" data-det-toggle="blueHaloToday">🔵 Blue Halo</button>
              <button class="gp-act-btn ${friend.lucky ? 'primary' : ''}" type="button" data-det-toggle="lucky">✨ Lucky</button>
              ${friend.tier === 5 ? `<button class="gp-act-btn ${friend.remoteTradeReady ? 'primary' : ''}" type="button" data-det-toggle="remoteTradeReady">🌐 Remote Trade</button>` : ''}
            </div>
            <div class="gp-row-actions">
              <button class="gp-act-btn" type="button" data-action="weekly_7" data-fid="${friend.id}">+7 Weekly Pts</button>
              <button class="gp-act-btn" type="button" data-action="weekly_30" data-fid="${friend.id}">+30 Boosted Pts</button>
            </div>
          </div>

          <div class="gp-modal-section">
            <span class="settings-group-title">🛡️ Protection Locks (Never Trim)</span>
            <div class="pill-group">
              ${PROTECT_TAG_OPTIONS.map((tag) => {
                const active = (friend.protectTags || []).includes(tag.id);
                return `<button class="pill-btn ${active ? 'active' : ''}" type="button" data-det-tag="${tag.id}">${tag.label}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="gp-modal-section">
            <span class="settings-group-title">🔍 Optional Activity Check &amp; Profile Stats</span>
            <div class="gp-settings-grid">
              <div class="gp-field">
                <label>Recently Caught (PoGo)</label>
                <select class="goal-select" id="gp-det-catch-status">
                  <option value="unknown" ${friend.recentCatchStatus === 'unknown' ? 'selected' : ''}>Unknown</option>
                  <option value="today" ${friend.recentCatchStatus === 'today' ? 'selected' : ''}>Today</option>
                  <option value="yesterday" ${friend.recentCatchStatus === 'yesterday' ? 'selected' : ''}>Yesterday</option>
                  <option value="2plus" ${friend.recentCatchStatus === '2plus' ? 'selected' : ''}>2+ Days Ago</option>
                  <option value="hidden" ${friend.recentCatchStatus === 'hidden' ? 'selected' : ''}>Hidden</option>
                </select>
              </div>
              <div class="gp-field">
                <label>Last Login (Scopely)</label>
                <select class="goal-select" id="gp-det-login-status">
                  <option value="unknown" ${friend.scopelyLoginStatus === 'unknown' ? 'selected' : ''}>Unknown</option>
                  <option value="recent" ${friend.scopelyLoginStatus === 'recent' ? 'selected' : ''}>Today / Yesterday</option>
                  <option value="2plus" ${friend.scopelyLoginStatus === '2plus' ? 'selected' : ''}>2+ Days Ago</option>
                </select>
              </div>
            </div>

            <div class="gp-snap-grid">
              <div class="gp-field">
                <label>Caught</label>
                <input class="gp-num-input" id="gp-snap-caught" type="number" min="0" placeholder="${latestSnap?.caught ?? 'Optional'}">
              </div>
              <div class="gp-field">
                <label>Distance (km)</label>
                <input class="gp-num-input" id="gp-snap-distance" type="number" min="0" step="0.1" placeholder="${latestSnap?.distance ?? 'Optional'}">
              </div>
              <div class="gp-field">
                <label>Battles Won</label>
                <input class="gp-num-input" id="gp-snap-battles" type="number" min="0" placeholder="${latestSnap?.battles ?? 'Optional'}">
              </div>
            </div>
            <button class="btn" id="gp-btn-save-snap" type="button">📊 Log Check / Save Stat Snapshot (${todayKey})</button>

            ${
              delta.hasComparison
                ? `<div class="gp-delta-banner ${delta.isDormant ? 'dormant' : delta.isActive ? 'active' : ''}">
                    Latest delta (${delta.prevDate} → ${delta.latestDate}, ${delta.gapDays}d):
                    <b>${delta.caughtDelta ?? '–'}</b> caught • <b>${delta.distanceDelta ?? '–'}</b> km • <b>${delta.battlesDelta ?? '–'}</b> battles
                    ${delta.isDormant ? '<br>Dormant signal confirmed!' : delta.isActive ? '<br>Active player confirmed!' : ''}
                  </div>`
                : latestSnap
                  ? `<div class="muted-note">1 snapshot saved (${latestSnap.date}). Log another after 14+ days to compare activity.</div>`
                  : `<div class="muted-note">Optional: snapshots are never required, only used when logged.</div>`
            }
          </div>

          <div class="gp-modal-section">
            <div class="gp-field">
              <label>Notes</label>
              <input class="gp-text-input" id="gp-det-notes" type="text" placeholder="e.g. Campfire group, local park..." value="${escapeHtml(friend.notes || '')}">
            </div>
            <div style="display:flex; justify-content:space-between; gap:8px; margin-top:4px;">
              <button class="btn btn-sub" id="gp-btn-det-delete" type="button">🗑️ Remove</button>
              <button class="btn btn-primary" id="gp-btn-det-save" type="button">Save Changes</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // --- MAIN RENDER & EVENT BINDING ---
  function render() {
    const audit = evaluateTrimAudit(state.friends, todayKey, state.settings.thresholds);

    let tabContent = '';
    if (state.activeTab === 'session') tabContent = renderSessionTab();
    else if (state.activeTab === 'roster') tabContent = renderRosterTab(audit);
    else if (state.activeTab === 'audit') tabContent = renderAuditTab(audit);
    else tabContent = renderSettingsTab();

    container.innerHTML = `
      <div class="gp-layout">
        ${renderSummaryStrip(audit)}
        ${renderTabs()}
        ${tabContent}
      </div>
      ${renderAddModal()}
      ${renderDetailModal()}
    `;

    bindEvents(audit);
  }

  function bindEvents(audit) {
    // Tabs
    container.querySelectorAll('[data-gp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.gpTab;
        toastMessage = '';
        persistAndRender();
      });
    });

    // Interaction action buttons
    container.querySelectorAll('[data-action][data-fid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleInteractionAction(btn.dataset.fid, btn.dataset.action);
      });
    });

    // Open friend detail modal
    container.querySelectorAll('[data-open-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        detailFriendId = btn.dataset.openDetail;
        render();
      });
    });

    // Quick protect toggle
    container.querySelectorAll('[data-toggle-protect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.toggleProtect;
        snapshotForUndo();
        updateFriendById(fid, (f) => ({
          ...f,
          protected: !f.protected,
          protectTags: !f.protected
            ? [...new Set([...(f.protectTags || []), 'manual'])]
            : (f.protectTags || []).filter((t) => t !== 'manual'),
        }));
        persistAndRender();
      });
    });

    // Remove friend directly from Safe Trim
    container.querySelectorAll('[data-remove-friend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.removeFriend;
        const target = state.friends.find((f) => f.id === fid);
        if (!target) return;
        if (!window.confirm(`Remove ${target.name} from your tracked friends list?`)) return;
        snapshotForUndo();
        state.friends = state.friends.filter((f) => f.id !== fid);
        selectedIds.delete(fid);
        setToast(`Removed ${target.name}.`);
        persistAndRender();
      });
    });

    // Export CSV (available in both Roster & Caps tabs)
    const runExportCsv = () => {
      downloadTextFile(`pogo_friends_${todayKey}.csv`, exportFriendsCsv(state.friends, todayKey));
      setToast(`Exported ${state.friends.length} friend(s) to CSV.`);
      render();
    };
    container.querySelector('#gp-btn-roster-export')?.addEventListener('click', runExportCsv);
    container.querySelector('#gp-btn-export-csv')?.addEventListener('click', runExportCsv);

    // Undo button (available in Session & Roster)
    container.querySelector('#gp-btn-undo')?.addEventListener('click', () => {
      const prev = undoStack.pop();
      if (!prev) return;
      state.friends = prev.friends;
      state.session = prev.session;
      setToast('Undid last action.');
      persistAndRender();
    });

    // --- Session Tab Events ---
    const giftsInput = container.querySelector('#gp-input-gifts');
    if (giftsInput) {
      giftsInput.addEventListener('change', () => {
        state.session.giftsOnHand = Math.max(0, Math.floor(Number(giftsInput.value) || 0));
        persistAndRender();
      });
    }
    container.querySelectorAll('[data-step-gifts]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.session.giftsOnHand = Math.max(0, (state.session.giftsOnHand || 0) + Number(btn.dataset.stepGifts));
        persistAndRender();
      });
    });

    const sendsLeftInput = container.querySelector('#gp-input-sends-left');
    if (sendsLeftInput) {
      sendsLeftInput.addEventListener('change', () => {
        const caps = getEffectiveCaps(state.settings);
        const desiredLeft = Math.max(0, Math.floor(Number(sendsLeftInput.value) || 0));
        state.session.sendsUsedToday = Math.max(0, caps.dailySendCap - desiredLeft);
        persistAndRender();
      });
    }
    container.querySelectorAll('[data-step-sends]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const caps = getEffectiveCaps(state.settings);
        const curLeft = Math.max(0, caps.dailySendCap - (state.session.sendsUsedToday || 0));
        const nextLeft = Math.max(0, curLeft + Number(btn.dataset.stepSends));
        state.session.sendsUsedToday = Math.max(0, caps.dailySendCap - nextLeft);
        persistAndRender();
      });
    });

    const opensLeftInput = container.querySelector('#gp-input-opens-left');
    if (opensLeftInput) {
      opensLeftInput.addEventListener('change', () => {
        const caps = getEffectiveCaps(state.settings);
        const desiredLeft = Math.max(0, Math.floor(Number(opensLeftInput.value) || 0));
        state.session.opensUsedToday = Math.max(0, caps.dailyOpenCap - desiredLeft);
        persistAndRender();
      });
    }
    container.querySelectorAll('[data-step-opens]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const caps = getEffectiveCaps(state.settings);
        const curLeft = Math.max(0, caps.dailyOpenCap - (state.session.opensUsedToday || 0));
        const nextLeft = Math.max(0, curLeft + Number(btn.dataset.stepOpens));
        state.session.opensUsedToday = Math.max(0, caps.dailyOpenCap - nextLeft);
        persistAndRender();
      });
    });

    container.querySelectorAll('[data-strategy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.strategyMode = btn.dataset.strategy;
        persistAndRender();
      });
    });

    container.querySelector('#gp-btn-clear-skips')?.addEventListener('click', () => {
      state.session.skippedOpenIds = [];
      state.session.skippedSendIds = [];
      setToast('Skipped items restored.');
      persistAndRender();
    });

    container.querySelectorAll('[data-skip-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.session.skippedOpenIds.push(btn.dataset.skipOpen);
        persistAndRender();
      });
    });
    container.querySelectorAll('[data-skip-send]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.session.skippedSendIds.push(btn.dataset.skipSend);
        persistAndRender();
      });
    });

    const quickHaloInput = container.querySelector('#gp-quick-halo');
    if (quickHaloInput) {
      quickHaloInput.addEventListener('input', () => {
        quickHaloQuery = quickHaloInput.value;
        const caret = quickHaloInput.selectionStart;
        render();
        const nextEl = container.querySelector('#gp-quick-halo');
        if (nextEl) {
          nextEl.focus();
          nextEl.setSelectionRange(caret, caret);
        }
      });
    }

    // --- Roster Tab Events ---
    container.querySelector('#gp-btn-open-add-modal')?.addEventListener('click', () => {
      addModalOpen = true;
      render();
    });

    container.querySelector('#gp-btn-toggle-bulk')?.addEventListener('click', () => {
      bulkMode = !bulkMode;
      if (!bulkMode) selectedIds.clear();
      render();
    });

    container.querySelectorAll('[data-bulk-check]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const fid = chk.dataset.bulkCheck;
        if (chk.checked) selectedIds.add(fid);
        else selectedIds.delete(fid);
        render();
      });
    });

    container.querySelector('#gp-bulk-sel-visible')?.addEventListener('click', () => {
      const filtered = getFilteredRoster(audit);
      filtered.slice(0, rosterLimit).forEach((f) => selectedIds.add(f.id));
      render();
    });
    container.querySelector('#gp-bulk-sel-filtered')?.addEventListener('click', () => {
      const filtered = getFilteredRoster(audit);
      filtered.forEach((f) => selectedIds.add(f.id));
      render();
    });
    container.querySelector('#gp-bulk-clear')?.addEventListener('click', () => {
      selectedIds.clear();
      render();
    });

    container.querySelector('#gp-bulk-apply-selects')?.addEventListener('click', () => {
      const tierVal = container.querySelector('#gp-bulk-tier')?.value;
      const roleVal = container.querySelector('#gp-bulk-role')?.value;
      if (tierVal === '' && roleVal === '') return;
      snapshotForUndo();
      const res = applyBulkEdit(
        state.friends,
        [...selectedIds],
        {
          tier: tierVal === '' ? undefined : Number(tierVal),
          role: roleVal || undefined,
        },
        todayKey
      );
      state.friends = res.friends;
      setToast(`Updated ${res.updatedCount} friend(s).`);
      persistAndRender();
    });

    const BULK_PATCH_MAP = {
      haloOn: { blueHaloToday: true },
      haloOff: { blueHaloToday: false },
      sentOn: { sentToday: true },
      sentOff: { sentToday: false },
      holdOn: { holdingMyGift: true },
      holdOff: { holdingMyGift: false },
      giftOn: { hasGiftForMe: true },
      giftOff: { hasGiftForMe: false },
      luckyOn: { lucky: true },
      luckyOff: { lucky: false },
      irlOn: { addProtectTag: 'irl' },
      protectOn: { protected: true },
      protectOff: { protected: false },
    };

    container.querySelectorAll('[data-bulk-patch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const patch = BULK_PATCH_MAP[btn.dataset.bulkPatch];
        if (!patch || selectedIds.size === 0) return;
        snapshotForUndo();
        const res = applyBulkEdit(state.friends, [...selectedIds], patch, todayKey);
        state.friends = res.friends;
        setToast(`Applied bulk update to ${res.updatedCount} friend(s).`);
        persistAndRender();
      });
    });

    container.querySelector('#gp-bulk-delete')?.addEventListener('click', () => {
      if (selectedIds.size === 0) return;
      if (!window.confirm(`Delete ${selectedIds.size} selected friend(s) from your tracked list?`)) return;
      snapshotForUndo();
      const count = selectedIds.size;
      state.friends = state.friends.filter((f) => !selectedIds.has(f.id));
      selectedIds.clear();
      setToast(`Deleted ${count} friend(s).`);
      persistAndRender();
    });

    const rosterSearchEl = container.querySelector('#gp-roster-search');
    if (rosterSearchEl) {
      rosterSearchEl.addEventListener('input', () => {
        rosterQuery = rosterSearchEl.value;
        rosterLimit = 50;
        const caret = rosterSearchEl.selectionStart;
        render();
        const nextEl = container.querySelector('#gp-roster-search');
        if (nextEl) {
          nextEl.focus();
          nextEl.setSelectionRange(caret, caret);
        }
      });
    }

    container.querySelector('#gp-roster-sort')?.addEventListener('change', (e) => {
      rosterSort = e.target.value;
      render();
    });

    container.querySelectorAll('[data-roster-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rosterFilter = btn.dataset.rosterFilter;
        rosterLimit = 50;
        render();
      });
    });

    container.querySelector('#gp-btn-show-more')?.addEventListener('click', () => {
      rosterLimit += 50;
      render();
    });

    // --- Audit Tab Events ---
    container.querySelectorAll('[data-audit-bucket]').forEach((btn) => {
      btn.addEventListener('click', () => {
        auditBucket = btn.dataset.auditBucket;
        render();
      });
    });

    container.querySelectorAll('[data-check-active]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.checkActive;
        snapshotForUndo();
        updateFriendById(fid, (f) => ({
          ...f,
          recentCatchStatus: 'today',
          scopelyLoginStatus: 'recent',
          checkHistory: [
            ...(f.checkHistory || []),
            { date: todayKey, recentCatchStatus: 'today', scopelyLoginStatus: 'recent' },
          ],
        }));
        setToast('Recorded Active Today check.');
        persistAndRender();
      });
    });

    container.querySelectorAll('[data-check-twoplus]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.checkTwoplus;
        snapshotForUndo();
        updateFriendById(fid, (f) => ({
          ...f,
          recentCatchStatus: '2plus',
          scopelyLoginStatus: '2plus',
          checkHistory: [
            ...(f.checkHistory || []),
            { date: todayKey, recentCatchStatus: '2plus', scopelyLoginStatus: '2plus' },
          ],
        }));
        setToast('Recorded 2+ Days Ago check.');
        persistAndRender();
      });
    });

    // --- Settings & Import Tab Events ---
    container.querySelector('#gp-set-level')?.addEventListener('change', (e) => {
      state.settings.trainerLevel = Math.max(1, Math.min(80, Math.floor(Number(e.target.value) || 1)));
      state.settings.syncShadowLevel = false;
      persistAndRender();
    });
    container.querySelector('#gp-set-sync-shadow')?.addEventListener('change', (e) => {
      state.settings.syncShadowLevel = e.target.checked;
      syncShadowLevelIfEnabled();
      persistAndRender();
    });
    container.querySelector('#gp-set-gopass')?.addEventListener('change', (e) => {
      state.settings.goPassActive = e.target.checked;
      persistAndRender();
    });
    container.querySelector('#gp-set-hold-bonus')?.addEventListener('change', (e) => {
      state.settings.goPassHoldBonus = Math.max(0, Math.floor(Number(e.target.value) || 0));
      persistAndRender();
    });
    container.querySelector('#gp-set-open-bonus')?.addEventListener('change', (e) => {
      state.settings.goPassOpenBonus = Math.max(0, Math.floor(Number(e.target.value) || 0));
      persistAndRender();
    });
    container.querySelector('#gp-set-send-bonus')?.addEventListener('change', (e) => {
      state.settings.goPassSendBonus = Math.max(0, Math.floor(Number(e.target.value) || 0));
      persistAndRender();
    });
    container.querySelector('#gp-set-custom-hold')?.addEventListener('change', (e) => {
      const v = e.target.value.trim();
      state.settings.customHoldCap = v === '' ? null : Math.max(1, Math.floor(Number(v)));
      persistAndRender();
    });
    container.querySelector('#gp-set-custom-send')?.addEventListener('change', (e) => {
      const v = e.target.value.trim();
      state.settings.customSendCap = v === '' ? null : Math.max(1, Math.floor(Number(v)));
      persistAndRender();
    });
    container.querySelector('#gp-set-custom-open')?.addEventListener('change', (e) => {
      const v = e.target.value.trim();
      state.settings.customOpenCap = v === '' ? null : Math.max(1, Math.floor(Number(v)));
      persistAndRender();
    });

    container.querySelectorAll('[data-th-band]').forEach((input) => {
      input.addEventListener('change', () => {
        const band = input.dataset.thBand;
        const field = input.dataset.thField;
        state.settings.thresholds[band][field] = Math.max(1, Math.floor(Number(input.value) || 1));
        persistAndRender();
      });
    });

    container.querySelector('#gp-btn-reset-thresholds')?.addEventListener('click', () => {
      state.settings.thresholds = cloneDefaultThresholds();
      setToast('Reset trim thresholds to defaults.');
      persistAndRender();
    });

    container.querySelector('#gp-btn-reload-seed')?.addEventListener('click', () => {
      if (!window.confirm(`Replace your current list with the initial ${SEED_FRIENDS.length}-friend seed dataset?`)) return;
      snapshotForUndo();
      const seeded = buildSeededGiftState(todayKey);
      seeded.settings = state.settings;
      seeded.activeTab = state.activeTab;
      state = seeded;
      selectedIds.clear();
      setToast(`Loaded initial seed (${state.friends.length} friends).`);
      persistAndRender();
    });

    container.querySelector('#gp-imp-tier')?.addEventListener('change', (e) => {
      importDefaultTier = Number(e.target.value);
      render();
    });
    container.querySelector('#gp-imp-role')?.addEventListener('change', (e) => {
      importDefaultRole = e.target.value;
      render();
    });
    container.querySelector('#gp-imp-dup')?.addEventListener('change', (e) => {
      importDuplicateMode = e.target.value;
      render();
    });

    const importTextarea = container.querySelector('#gp-import-text');
    if (importTextarea) {
      importTextarea.addEventListener('input', () => {
        importText = importTextarea.value;
      });
      importTextarea.addEventListener('blur', () => {
        render();
      });
    }

    container.querySelector('#gp-btn-upload-csv')?.addEventListener('click', () => {
      container.querySelector('#gp-file-csv')?.click();
    });
    container.querySelector('#gp-file-csv')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        importText = String(ev.target.result || '');
        setToast(`Loaded ${file.name}. Review preview and click Import.`);
        render();
      };
      reader.readAsText(file);
    });

    container.querySelector('#gp-btn-template')?.addEventListener('click', () => {
      downloadTextFile('pogo_friends_template.csv', getCsvTemplate());
      setToast('Downloaded CSV template.');
      render();
    });

    container.querySelector('#gp-btn-run-import')?.addEventListener('click', () => {
      const parsed = parseImportText(importText, {
        defaultTier: importDefaultTier,
        defaultRole: importDefaultRole,
        todayKey,
      });
      if (!parsed.records.length) return;
      snapshotForUndo();
      const merged = mergeImportedFriends(state.friends, parsed.records, {
        duplicateMode: importDuplicateMode,
      });
      state.friends = merged.friends;
      importText = '';
      setToast(`Imported! Added ${merged.added}, updated ${merged.updated}, skipped ${merged.skipped}.`);
      persistAndRender();
    });

    // --- Add Friend Modal Events ---
    const addModalEl = container.querySelector('#gp-add-modal');
    if (addModalEl) {
      const closeAdd = () => {
        addModalOpen = false;
        render();
      };
      container.querySelector('#gp-btn-close-add')?.addEventListener('click', closeAdd);
      container.querySelector('#gp-btn-cancel-add')?.addEventListener('click', closeAdd);
      addModalEl.addEventListener('click', (e) => {
        if (e.target === addModalEl) closeAdd();
      });

      container.querySelector('#gp-btn-confirm-add')?.addEventListener('click', () => {
        const name = (container.querySelector('#gp-new-name')?.value || '').trim();
        if (!name) {
          window.alert('Please enter a PGO codename / username.');
          return;
        }
        if (state.friends.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
          window.alert(`${name} is already in your roster.`);
          return;
        }

        const isIrl = Boolean(container.querySelector('#gp-new-irl')?.checked);
        const halo = Boolean(container.querySelector('#gp-new-halo')?.checked);
        const sent = Boolean(container.querySelector('#gp-new-sent')?.checked);
        const friend = createFriend(
          {
            name,
            displayName: (container.querySelector('#gp-new-display')?.value || '').trim(),
            nianticId: (container.querySelector('#gp-new-niantic')?.value || '').trim(),
            gamesList: (container.querySelector('#gp-new-games')?.value || '').trim(),
            tier: Number(container.querySelector('#gp-new-tier')?.value || 0),
            daysToNext: container.querySelector('#gp-new-days')?.value.trim(),
            role: container.querySelector('#gp-new-role')?.value || 'both',
            hasGiftForMe: Boolean(container.querySelector('#gp-new-waiting')?.checked),
            holdingMyGift: Boolean(container.querySelector('#gp-new-holding')?.checked),
            lastInteractionDate: halo ? todayKey : null,
            lastSentDate: sent ? todayKey : null,
            lucky: Boolean(container.querySelector('#gp-new-lucky')?.checked),
            protected: isIrl,
            protectTags: isIrl ? ['irl'] : [],
            notes: container.querySelector('#gp-new-notes')?.value || '',
          },
          todayKey
        );

        snapshotForUndo();
        state.friends.unshift(friend);
        addModalOpen = false;
        setToast(`Added ${name}.`);
        persistAndRender();
      });
    }

    // --- Detail Modal Events ---
    const modalEl = container.querySelector('#gp-detail-modal');
    if (modalEl) {
      const closeDetail = () => {
        detailFriendId = null;
        render();
      };

      container.querySelector('#gp-btn-close-detail')?.addEventListener('click', closeDetail);
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) closeDetail();
      });

      container.querySelectorAll('[data-det-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const field = btn.dataset.detToggle;
          snapshotForUndo();
          updateFriendById(detailFriendId, (f) => {
            if (field === 'blueHaloToday') {
              const isHalo = hasBlueHaloToday(f, todayKey);
              return { ...f, lastInteractionDate: isHalo ? null : todayKey };
            }
            if (field === 'sentToday') {
              const isSent = sentToday(f, todayKey);
              return { ...f, lastSentDate: isSent ? null : todayKey };
            }
            const nextVal = !f[field];
            const patch = { [field]: nextVal };
            if (field === 'holdingMyGift') {
              patch.holdingMyGiftSince = nextVal ? todayKey : null;
            }
            return { ...f, ...patch };
          });
          persistAndRender();
        });
      });

      container.querySelectorAll('[data-det-tag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.detTag;
          snapshotForUndo();
          updateFriendById(detailFriendId, (f) => {
            const cur = f.protectTags || [];
            const nextTags = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
            return {
              ...f,
              protectTags: nextTags,
              protected: nextTags.length > 0,
            };
          });
          persistAndRender();
        });
      });

      container.querySelector('#gp-btn-save-snap')?.addEventListener('click', () => {
        const catchStatus = container.querySelector('#gp-det-catch-status')?.value || 'unknown';
        const loginStatus = container.querySelector('#gp-det-login-status')?.value || 'unknown';
        const caughtVal = container.querySelector('#gp-snap-caught')?.value.trim();
        const distVal = container.querySelector('#gp-snap-distance')?.value.trim();
        const batVal = container.querySelector('#gp-snap-battles')?.value.trim();
        const hasStats = [caughtVal, distVal, batVal].some((v) => v !== '');

        snapshotForUndo();
        updateFriendById(detailFriendId, (f) => {
          const nextHistory = [...(f.checkHistory || [])];
          if (catchStatus !== 'unknown' || loginStatus !== 'unknown') {
            nextHistory.push({ date: todayKey, recentCatchStatus: catchStatus, scopelyLoginStatus: loginStatus });
          }

          const nextSnaps = [...(f.snapshots || [])];
          if (hasStats) {
            const snap = {
              date: todayKey,
              caught: caughtVal === '' ? null : Number(caughtVal),
              distance: distVal === '' ? null : Number(distVal),
              battles: batVal === '' ? null : Number(batVal),
            };
            const dupIdx = nextSnaps.findIndex((s) => s.date === todayKey);
            if (dupIdx >= 0) nextSnaps[dupIdx] = snap;
            else nextSnaps.push(snap);
          }

          return {
            ...f,
            recentCatchStatus: catchStatus,
            scopelyLoginStatus: loginStatus,
            checkHistory: nextHistory,
            snapshots: nextSnaps,
          };
        });
        setToast('Saved activity check / snapshot.');
        persistAndRender();
      });

      container.querySelector('#gp-btn-det-save')?.addEventListener('click', () => {
        const name = (container.querySelector('#gp-det-name')?.value || '').trim();
        const displayName = (container.querySelector('#gp-det-display')?.value || '').trim();
        const nianticId = (container.querySelector('#gp-det-niantic')?.value || '').trim();
        const gamesList = (container.querySelector('#gp-det-games')?.value || '').trim();
        const userId = (container.querySelector('#gp-det-userid')?.value || '').trim();
        const role = container.querySelector('#gp-det-role')?.value || 'both';
        const tier = Number(container.querySelector('#gp-det-tier')?.value || 0);
        const daysRaw = container.querySelector('#gp-det-days')?.value.trim();
        const daysToNext = daysRaw === '' ? null : Math.max(0, Math.floor(Number(daysRaw)));
        const notes = container.querySelector('#gp-det-notes')?.value || '';
        const catchStatus = container.querySelector('#gp-det-catch-status')?.value || 'unknown';
        const loginStatus = container.querySelector('#gp-det-login-status')?.value || 'unknown';

        snapshotForUndo();
        updateFriendById(detailFriendId, (f) => ({
          ...f,
          name: name || f.name,
          displayName,
          nianticId,
          gamesList,
          userId,
          role,
          tier,
          remoteTradeReady: tier === 5 ? f.remoteTradeReady : false,
          daysToNext,
          notes,
          recentCatchStatus: catchStatus,
          scopelyLoginStatus: loginStatus,
        }));
        detailFriendId = null;
        setToast('Saved friend details.');
        persistAndRender();
      });

      container.querySelector('#gp-btn-det-delete')?.addEventListener('click', () => {
        const target = state.friends.find((f) => f.id === detailFriendId);
        if (!target) return;
        if (!window.confirm(`Remove ${target.name} from your tracked friends list?`)) return;
        snapshotForUndo();
        state.friends = state.friends.filter((f) => f.id !== detailFriendId);
        selectedIds.delete(detailFriendId);
        detailFriendId = null;
        setToast(`Removed ${target.name}.`);
        persistAndRender();
      });
    }
  }

  render();

  return {
    unmount() {},
  };
}
