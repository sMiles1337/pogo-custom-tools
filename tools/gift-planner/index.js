// Friend & Gift Planner — 4-Tab Interactive Tool UI
// Includes CSV Export, Full Manual Add/Edit, Bulk Edit, Seed Reload & Blue-Halo Daily Rollover
import {
  FRIENDSHIP_TIERS,
  FRIENDS_LIST_CAP,
  PROTECT_TAG_OPTIONS,
  applyAuditCardSave,
  applyInlineEdit,
  applyInteraction,
  buildMissingDataQueue,
  buildSessionQueues,
  cloneDefaultThresholds,
  computeSnapshotDelta,
  createFriend,
  evaluateMissingData,
  evaluateTrimAudit,
  exportFriendsCsv,
  findAzIndex,
  findAzLetterIndex,
  getAlphabeticalFriends,
  getCsvTemplate,
  getDaysQuiet,
  getEffectiveCaps,
  getGiftHoldDays,
  getLocalDateKey,
  getTierMeta,
  hasBlueHaloToday,
  isTierConfirmed,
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
  let addModalContext = '';

  // Inline bulk edit ephemeral state
  let bulkMode = false;
  let bulkPinnedIds = null; // Preserves filtered list order while editing in-place
  let bulkEditedIds = new Set();

  // Data Audit stepper ephemeral state
  let auditDraft = null;
  let missingBackStack = [];
  let missingForcedId = null;
  let azPassComplete = false;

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
      dataAudit: state.dataAudit,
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
      <div class="gp-summary-strip" id="gp-summary-strip">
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
      { id: 'session', icon: '🎁', label: 'Session' },
      { id: 'roster', icon: '👥', label: 'Roster' },
      { id: 'dataAudit', icon: '📋', label: 'Data Audit' },
      { id: 'audit', icon: '🧹', label: 'Trim' },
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

  function getDisplayRoster(audit) {
    if (bulkMode && Array.isArray(bulkPinnedIds)) {
      const byId = new Map(state.friends.map((f) => [f.id, f]));
      return bulkPinnedIds.map((id) => byId.get(id)).filter(Boolean);
    }
    return getFilteredRoster(audit);
  }

  function renderBulkBanner() {
    if (!bulkMode) return '';
    return `
      <div class="gp-bulk-banner">
        <div class="gp-bulk-banner-info">
          <span class="section-heading" style="font-size:0.88rem;">
            ✏️ Inline Bulk Edit Active — <span id="gp-bulk-edited-count">${bulkEditedIds.size}</span> edited
          </span>
          <span class="muted-note">
            Changes save immediately. Cards stay in place while editing — tap hearts/pills or press Tab through Days Left.
          </span>
        </div>
        <button class="btn btn-primary" id="gp-btn-done-bulk" type="button">✓ Done</button>
      </div>
    `;
  }

  function renderBulkRosterRow(f) {
    const halo = hasBlueHaloToday(f, todayKey);
    const sent = sentToday(f, todayKey);
    const isIrl = (f.protectTags || []).includes('irl');
    const isRaid = f.role === 'raid';
    const alt = getAltLabel(f);
    const isEdited = bulkEditedIds.has(f.id);

    const tierButtons = [
      { tier: 0, label: '0', title: 'New / Unset' },
      { tier: 1, label: '1♥', title: 'Good Friend' },
      { tier: 2, label: '2♥', title: 'Great Friend' },
      { tier: 3, label: '3♥', title: 'Ultra Friend' },
      { tier: 4, label: '4♥', title: 'Best Friend' },
      { tier: 5, label: '♾️', title: 'Forever Friend' },
    ];

    return `
      <div class="gp-row is-bulk ${halo ? 'has-halo' : ''} ${isEdited ? 'is-edited' : ''}" data-row-id="${f.id}">
        <div class="gp-row-top">
          <button class="gp-name-btn" type="button" data-open-detail="${f.id}">
            <span class="gp-halo-dot" data-row-halo-dot style="${halo ? '' : 'display:none;'}"></span>
            <span>${escapeHtml(f.name)}</span>
            ${alt ? `<span class="gp-alt-name">(${escapeHtml(alt)})</span>` : ''}
          </button>
          <div style="display:flex; align-items:center; gap:6px; flex-shrink:0;">
            <span class="gp-edited-badge" data-row-edited style="${isEdited ? '' : 'display:none;'}">✓ Edited</span>
            <span class="gp-hearts" data-row-hearts>${renderHearts(f.tier)}</span>
          </div>
        </div>

        <div class="gp-bulk-controls-row">
          <div class="gp-tier-strip" role="group" aria-label="Full Friendship Hearts">
            ${tierButtons
              .map(
                (tb) => `
              <button class="gp-tier-btn ${f.tier === tb.tier ? 'active' : ''}"
                      type="button" title="${tb.title}"
                      data-inline-tier="${tb.tier}" data-fid="${f.id}">
                ${tb.label}
              </button>
            `
              )
              .join('')}
          </div>

          <div class="gp-inline-days-wrap">
            <span class="gp-inline-days-label">Days Left</span>
            <button class="gp-mini-step" type="button" tabindex="-1" data-inline-days-step="-1" data-fid="${f.id}">−</button>
            <input class="gp-inline-days" type="number" min="0" max="180" placeholder="–"
                   data-inline-days-input="${f.id}" value="${f.daysToNext ?? ''}">
            <button class="gp-mini-step" type="button" tabindex="-1" data-inline-days-step="1" data-fid="${f.id}">+</button>
          </div>
        </div>

        <div class="gp-inline-toggles">
          <button class="gp-toggle-pill t-gift ${f.hasGiftForMe ? 'active' : ''}" type="button" data-inline-toggle="hasGiftForMe" data-fid="${f.id}">🎁 Pending</button>
          <button class="gp-toggle-pill t-hold ${f.holdingMyGift ? 'active' : ''}" type="button" data-inline-toggle="holdingMyGift" data-fid="${f.id}">⏳ Holding</button>
          <button class="gp-toggle-pill t-sent ${sent ? 'active' : ''}" type="button" data-inline-toggle="sentToday" data-fid="${f.id}">✉️ Sent Today</button>
          <button class="gp-toggle-pill t-halo ${halo ? 'active' : ''}" type="button" data-inline-toggle="blueHaloToday" data-fid="${f.id}">🔵 Halo</button>
          <button class="gp-toggle-pill t-irl ${isIrl ? 'active' : ''}" type="button" data-inline-toggle="irlLock" data-fid="${f.id}">🏠 IRL</button>
          <button class="gp-toggle-pill t-lucky ${f.lucky ? 'active' : ''}" type="button" data-inline-toggle="lucky" data-fid="${f.id}">✨ Lucky</button>
          <button class="gp-toggle-pill t-raid ${isRaid ? 'active' : ''}" type="button" data-inline-toggle="raidOnly" data-fid="${f.id}">⚔️ Raid-Only</button>
        </div>
      </div>
    `;
  }

  function renderNormalRosterRow(f) {
    const halo = hasBlueHaloToday(f, todayKey);
    const alt = getAltLabel(f);
    return `
      <div class="gp-row ${halo ? 'has-halo' : ''}" data-row-id="${f.id}">
        <div class="gp-row-top">
          <button class="gp-name-btn" type="button" data-open-detail="${f.id}">
            ${halo ? '<span class="gp-halo-dot"></span>' : ''}
            <span>${escapeHtml(f.name)}</span>
            ${alt ? `<span class="gp-alt-name">(${escapeHtml(alt)})</span>` : ''}
          </button>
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
  }

  function renderRosterTab(audit) {
    const filtered = getDisplayRoster(audit);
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
              ${bulkMode ? '✓ Done Bulk Editing' : '✏️ Bulk Edit'}
            </button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;" id="gp-roster-right-actions">
            <span id="gp-undo-slot">${
              undoStack.size > 0
                ? `<button class="btn" id="gp-btn-undo" type="button">↩ Undo (${undoStack.size})</button>`
                : ''
            }</span>
            <button class="btn" id="gp-btn-roster-export" type="button">📥 Export CSV</button>
          </div>
        </div>

        ${renderBulkBanner()}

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
          <span class="muted-note">${bulkMode ? 'Tap a name for full details &amp; snapshots' : 'Tap a name to edit all fields'}</span>
        </div>

        <div class="gp-list">
          ${
            visible.length
              ? visible.map((f) => (bulkMode ? renderBulkRosterRow(f) : renderNormalRosterRow(f))).join('')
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

  // --- TAB 3: DATA AUDIT (MISSING DATA & A-Z LOOKS GOOD) ---
  function buildAuditDraftForFriend(friend) {
    return {
      friendId: friend.id,
      dirty: false,
      moreOpen: false,
      tier: friend.tier,
      daysToNext: friend.daysToNext === null || friend.daysToNext === undefined ? '' : String(friend.daysToNext),
      hasGiftForMe: Boolean(friend.hasGiftForMe),
      holdingMyGift: Boolean(friend.holdingMyGift),
      sentToday: sentToday(friend, todayKey),
      blueHaloToday: hasBlueHaloToday(friend, todayKey),
      irlLock: (friend.protectTags || []).includes('irl'),
      lucky: Boolean(friend.lucky),
      raidOnly: friend.role === 'raid',
      recentCatchStatus: friend.recentCatchStatus || 'unknown',
      scopelyLoginStatus: friend.scopelyLoginStatus || 'unknown',
      name: friend.name || '',
      displayName: friend.displayName || '',
      nianticId: friend.nianticId || '',
      notes: friend.notes || '',
      snapCaught: '',
      snapDistance: '',
      snapBattles: '',
    };
  }

  function ensureAuditDraft(friend) {
    if (!friend) {
      auditDraft = null;
      return null;
    }
    if (!auditDraft || auditDraft.friendId !== friend.id) {
      auditDraft = buildAuditDraftForFriend(friend);
    }
    return auditDraft;
  }

  function getActiveDataAuditContext() {
    const subMode = state.dataAudit.subMode || 'missing';
    const missingData = buildMissingDataQueue(state.friends, todayKey, state.dataAudit.missingSkippedIds || []);
    const azFriends = getAlphabeticalFriends(state.friends);
    const azIdx = findAzIndex(azFriends, state.dataAudit.azCursorName || '');

    let activeFriend = null;
    let activeMissingInfo = null;

    if (subMode === 'missing') {
      if (missingForcedId) {
        const forced = state.friends.find((f) => f.id === missingForcedId);
        if (forced) {
          activeFriend = forced;
          activeMissingInfo = evaluateMissingData(forced, todayKey);
        } else {
          missingForcedId = null;
        }
      }
      if (!activeFriend && missingData.queue.length > 0) {
        activeFriend = missingData.queue[0].friend;
        activeMissingInfo = missingData.queue[0].audit;
      }
    } else {
      if (!azPassComplete && azFriends.length > 0) {
        activeFriend = azFriends[azIdx] || azFriends[0];
        activeMissingInfo = evaluateMissingData(activeFriend, todayKey);
      }
    }

    return {
      subMode,
      missingData,
      azFriends,
      azIdx,
      activeFriend,
      activeMissingInfo,
    };
  }

  function renderDataAuditTab() {
    const ctx = getActiveDataAuditContext();
    const { subMode, missingData, azFriends, azIdx, activeFriend, activeMissingInfo } = ctx;
    const totalFriends = state.friends.length;

    const missingPct = totalFriends > 0 ? Math.round((missingData.completeCount / totalFriends) * 100) : 100;
    const azReviewedCount = new Set(
      (state.dataAudit.azReviewedIds || []).filter((id) => state.friends.some((f) => f.id === id))
    ).size;
    const azPct = azFriends.length > 0 ? Math.round((azReviewedCount / azFriends.length) * 100) : 100;

    const letters = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
    const currentLetter = activeFriend
      ? /^[a-z]/i.test(activeFriend.name)
        ? activeFriend.name.charAt(0).toUpperCase()
        : '#'
      : '';

    let cardHtml = '';
    if (!activeFriend) {
      if (subMode === 'missing') {
        const hasSkips = (state.dataAudit.missingSkippedIds || []).length > 0;
        cardHtml = `
          <section class="glass-card gp-stepper-card">
            <div class="gp-empty-state">
              <div style="font-size:1.5rem; margin-bottom:6px;">🎉</div>
              <b>${hasSkips ? 'No unskipped missing-data friends left!' : 'All friends have complete core data!'}</b><br>
              ${
                hasSkips
                  ? `You skipped ${state.dataAudit.missingSkippedIds.length} friend(s) today.`
                  : 'Every friend has confirmed Hearts, Days Left, and any needed activity checks.'
              }
              <div style="display:flex; justify-content:center; gap:8px; margin-top:12px; flex-wrap:wrap;">
                ${hasSkips ? `<button class="btn" id="gp-da-reset-skips" type="button">Reset Skips</button>` : ''}
                <button class="btn btn-primary" data-da-submode="az" type="button">Switch to A–Z Looks Good →</button>
              </div>
            </div>
          </section>
        `;
      } else {
        cardHtml = `
          <section class="glass-card gp-stepper-card">
            <div class="gp-empty-state">
              <div style="font-size:1.5rem; margin-bottom:6px;">✅</div>
              <b>${totalFriends === 0 ? 'No friends in roster yet.' : 'A–Z Audit Pass Complete!'}</b><br>
              ${totalFriends > 0 ? `Reviewed ${azReviewedCount} of ${azFriends.length} friends.` : 'Add or import friends to start auditing.'}
              ${
                totalFriends > 0
                  ? `<div style="margin-top:12px;">
                      <button class="btn btn-primary" id="gp-da-restart-az" type="button">↺ Start Fresh Pass from A</button>
                    </div>`
                  : ''
              }
            </div>
          </section>
        `;
      }
    } else {
      const draft = ensureAuditDraft(activeFriend);
      const missingSet = new Set(activeMissingInfo?.missingFields || []);
      const isMissingMode = subMode === 'missing';
      const alt = getAltLabel(activeFriend);
      const latestSnap = (activeFriend.snapshots || []).length
        ? [...activeFriend.snapshots].sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(-1)[0]
        : null;

      const tierButtons = [
        { tier: 0, label: '0', title: 'New Friend (0 Hearts)' },
        { tier: 1, label: '1♥', title: 'Good Friend' },
        { tier: 2, label: '2♥', title: 'Great Friend' },
        { tier: 3, label: '3♥', title: 'Ultra Friend' },
        { tier: 4, label: '4♥', title: 'Best Friend' },
        { tier: 5, label: '♾️', title: 'Forever Friend' },
      ];

      const tierUnsetHighlight = isMissingMode && missingSet.has('tier') && !draft.dirty;
      const daysMissingHighlight = isMissingMode && missingSet.has('daysToNext') && draft.daysToNext === '';
      const catchMissingHighlight =
        isMissingMode && missingSet.has('recentCatchStatus') && draft.recentCatchStatus === 'unknown';
      const loginMissingHighlight =
        isMissingMode && missingSet.has('scopelyLoginStatus') && draft.scopelyLoginStatus === 'unknown';

      const canGoBack = subMode === 'missing' ? missingBackStack.length > 0 : azIdx > 0;

      cardHtml = `
        <section class="glass-card gp-stepper-card">
          <div class="gp-stepper-head">
            <div style="min-width:0;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span class="gp-stepper-name">${escapeHtml(activeFriend.name)}</span>
                <span class="gp-hearts">${renderHearts(draft.tier)}</span>
              </div>
              ${alt ? `<div class="muted-note">${escapeHtml(alt)}</div>` : ''}
              <div class="gp-row-meta" style="margin-top:4px;">
                <span class="gp-chip">${
                  subMode === 'az'
                    ? `#${azIdx + 1} of ${azFriends.length} (A–Z)`
                    : `${missingData.queue.length} remaining in queue`
                }</span>
                <span class="gp-chip">${
                  activeFriend.lastAuditedDate ? `Audited ${activeFriend.lastAuditedDate}` : 'Never audited'
                }</span>
                ${!isTierConfirmed(activeFriend) ? `<span class="gp-chip return">Hearts unset</span>` : ''}
              </div>
            </div>

            ${
              subMode === 'az'
                ? `<button class="btn btn-add" id="gp-da-missed-friend" type="button">➕ Missed Friend</button>`
                : ''
            }
          </div>

          ${
            isMissingMode && activeMissingInfo?.missingLabels.length
              ? `<div class="gp-missing-banner">
                  <span>⚠️ Missing:</span>
                  <span>${escapeHtml(activeMissingInfo.missingLabels.join(' • '))}</span>
                </div>`
              : ''
          }
          ${
            activeMissingInfo?.hints.length
              ? `<div class="muted-note">💡 Hint: ${escapeHtml(activeMissingInfo.hints.join(' • '))}</div>`
              : ''
          }

          <div class="gp-audit-field-box ${tierUnsetHighlight ? 'is-missing' : ''}">
            <div class="gp-counter-head">
              <span class="gp-stat-label">Full Friendship Hearts</span>
              <span class="muted-note">${getTierMeta(draft.tier).name}${!isTierConfirmed(activeFriend) && !draft.dirty ? ' (Unset)' : ''}</span>
            </div>
            <div class="gp-tier-strip" role="group" aria-label="Full Friendship Hearts">
              ${tierButtons
                .map(
                  (tb) => `
                <button class="gp-tier-btn ${draft.tier === tb.tier && (isTierConfirmed(activeFriend) || draft.dirty || tb.tier > 0) ? 'active' : ''}"
                        type="button" title="${tb.title}" data-da-tier="${tb.tier}">
                  ${tb.label}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="gp-audit-field-box ${daysMissingHighlight ? 'is-missing' : ''}">
            <div class="gp-counter-head">
              <span class="gp-stat-label">Days / Points Until Next Level</span>
              <span class="muted-note">${draft.daysToNext === '' ? 'Not set' : `${draft.daysToNext}d left`}</span>
            </div>
            <div class="gp-counter-row">
              <button class="gp-step-btn" type="button" data-da-days-step="-1">−</button>
              <input class="gp-num-input" id="gp-da-days" type="number" min="0" max="180" placeholder="Enter days left..." value="${escapeHtml(draft.daysToNext)}">
              <button class="gp-step-btn" type="button" data-da-days-step="1">+</button>
            </div>
          </div>

          <div class="gp-audit-field-box">
            <span class="gp-stat-label">Gift, Halo &amp; Protection Status</span>
            <div class="gp-inline-toggles">
              <button class="gp-toggle-pill t-gift ${draft.hasGiftForMe ? 'active' : ''}" type="button" data-da-toggle="hasGiftForMe">🎁 Pending</button>
              <button class="gp-toggle-pill t-hold ${draft.holdingMyGift ? 'active' : ''}" type="button" data-da-toggle="holdingMyGift">⏳ Holding</button>
              <button class="gp-toggle-pill t-sent ${draft.sentToday ? 'active' : ''}" type="button" data-da-toggle="sentToday">✉️ Sent Today</button>
              <button class="gp-toggle-pill t-halo ${draft.blueHaloToday ? 'active' : ''}" type="button" data-da-toggle="blueHaloToday">🔵 Halo</button>
              <button class="gp-toggle-pill t-irl ${draft.irlLock ? 'active' : ''}" type="button" data-da-toggle="irlLock">🏠 IRL</button>
              <button class="gp-toggle-pill t-lucky ${draft.lucky ? 'active' : ''}" type="button" data-da-toggle="lucky">✨ Lucky</button>
              <button class="gp-toggle-pill t-raid ${draft.raidOnly ? 'active' : ''}" type="button" data-da-toggle="raidOnly">⚔️ Raid-Only</button>
            </div>
          </div>

          <div class="gp-audit-field-box ${catchMissingHighlight || loginMissingHighlight ? 'is-missing' : ''}">
            <span class="gp-stat-label">Activity Check (Trim Signal)</span>
            <div class="gp-settings-grid">
              <div class="gp-field">
                <label for="gp-da-catch">Recently Caught (PoGo)</label>
                <select class="goal-select" id="gp-da-catch">
                  <option value="unknown" ${draft.recentCatchStatus === 'unknown' ? 'selected' : ''}>Unknown</option>
                  <option value="today" ${draft.recentCatchStatus === 'today' ? 'selected' : ''}>Today</option>
                  <option value="yesterday" ${draft.recentCatchStatus === 'yesterday' ? 'selected' : ''}>Yesterday</option>
                  <option value="2plus" ${draft.recentCatchStatus === '2plus' ? 'selected' : ''}>2+ Days Ago</option>
                  <option value="hidden" ${draft.recentCatchStatus === 'hidden' ? 'selected' : ''}>Hidden</option>
                </select>
              </div>
              <div class="gp-field">
                <label for="gp-da-login">Last Login (Scopely)</label>
                <select class="goal-select" id="gp-da-login">
                  <option value="unknown" ${draft.scopelyLoginStatus === 'unknown' ? 'selected' : ''}>Unknown</option>
                  <option value="recent" ${draft.scopelyLoginStatus === 'recent' ? 'selected' : ''}>Today / Yesterday</option>
                  <option value="2plus" ${draft.scopelyLoginStatus === '2plus' ? 'selected' : ''}>2+ Days Ago</option>
                </select>
              </div>
            </div>
          </div>

          <button class="gp-collapsible-trigger" id="gp-da-toggle-more" type="button" aria-expanded="${draft.moreOpen}">
            <span>✏️ Rename / Optional Stats / Notes</span>
            <span>${draft.moreOpen ? '▲' : '▼'}</span>
          </button>

          ${
            draft.moreOpen
              ? `<div class="gp-audit-field-box">
                  <div class="gp-settings-grid">
                    <div class="gp-field">
                      <label for="gp-da-name">PGO Codename</label>
                      <input class="gp-text-input" id="gp-da-name" type="text" value="${escapeHtml(draft.name)}">
                    </div>
                    <div class="gp-field">
                      <label for="gp-da-display">Display Name</label>
                      <input class="gp-text-input" id="gp-da-display" type="text" value="${escapeHtml(draft.displayName)}">
                    </div>
                    <div class="gp-field">
                      <label for="gp-da-niantic">Niantic ID</label>
                      <input class="gp-text-input" id="gp-da-niantic" type="text" value="${escapeHtml(draft.nianticId)}">
                    </div>
                    <div class="gp-field">
                      <label for="gp-da-notes">Notes</label>
                      <input class="gp-text-input" id="gp-da-notes" type="text" value="${escapeHtml(draft.notes)}">
                    </div>
                  </div>
                  <div class="gp-snap-grid">
                    <div class="gp-field">
                      <label for="gp-da-snap-caught">Caught</label>
                      <input class="gp-num-input" id="gp-da-snap-caught" type="number" min="0" placeholder="${latestSnap?.caught ?? 'Opt.'}" value="${escapeHtml(draft.snapCaught)}">
                    </div>
                    <div class="gp-field">
                      <label for="gp-da-snap-dist">Distance (km)</label>
                      <input class="gp-num-input" id="gp-da-snap-dist" type="number" min="0" step="0.1" placeholder="${latestSnap?.distance ?? 'Opt.'}" value="${escapeHtml(draft.snapDistance)}">
                    </div>
                    <div class="gp-field">
                      <label for="gp-da-snap-bat">Battles Won</label>
                      <input class="gp-num-input" id="gp-da-snap-bat" type="number" min="0" placeholder="${latestSnap?.battles ?? 'Opt.'}" value="${escapeHtml(draft.snapBattles)}">
                    </div>
                  </div>
                </div>`
              : ''
          }

          <div class="gp-stepper-primary-row">
            <button class="btn btn-primary gp-stepper-primary-btn" id="gp-da-primary" type="button">
              ${draft.dirty ? '💾 Save &amp; Next →' : '✓ Looks Good →'}
            </button>
          </div>

          <div class="gp-stepper-footer">
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button class="btn" id="gp-da-back" type="button" ${canGoBack ? '' : 'disabled'}>← Back</button>
              <button class="btn" id="gp-da-skip" type="button">Skip →</button>
              ${
                undoStack.size > 0
                  ? `<button class="btn" id="gp-btn-undo" type="button">↩ Undo (${undoStack.size})</button>`
                  : ''
              }
            </div>
            ${
              subMode === 'az'
                ? `<button class="btn btn-sub" id="gp-da-remove" type="button">🗑️ Not on List</button>`
                : ''
            }
          </div>
        </section>
      `;
    }

    return `
      <section class="glass-card gp-queue-card">
        <div class="gp-toolbar-row">
          <div class="pill-group" role="group" aria-label="Audit Type">
            <button class="pill-btn ${subMode === 'missing' ? 'active' : ''}" type="button" data-da-submode="missing">
              🔍 Missing Data (${missingData.totalMissing})
            </button>
            <button class="pill-btn ${subMode === 'az' ? 'active' : ''}" type="button" data-da-submode="az">
              🔤 A–Z Looks Good (${azReviewedCount}/${azFriends.length})
            </button>
          </div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            ${
              subMode === 'missing' && (state.dataAudit.missingSkippedIds || []).length > 0
                ? `<button class="btn" id="gp-da-reset-skips" type="button">Reset Skips (${state.dataAudit.missingSkippedIds.length})</button>`
                : ''
            }
            ${
              subMode === 'az' && azFriends.length > 0
                ? `<button class="btn" id="gp-da-restart-az" type="button">↺ Restart from A</button>`
                : ''
            }
          </div>
        </div>

        <div class="gp-audit-progress-wrap">
          <div class="gp-counter-head">
            <span class="muted-note">
              ${
                subMode === 'missing'
                  ? `<b>${missingData.completeCount}</b> / ${totalFriends} complete (${missingPct}%) • ${missingData.unsetHeartsCount} unset hearts • ${missingData.missingDaysCount} missing days`
                  : activeFriend
                    ? `Pass progress: <b>${azReviewedCount}</b> / ${azFriends.length} (${azPct}%) • At <b>${escapeHtml(activeFriend.name)}</b>`
                    : `Pass progress: <b>${azReviewedCount}</b> / ${azFriends.length} (${azPct}%)`
              }
            </span>
          </div>
          <div class="gp-audit-progress-track">
            <div class="gp-audit-progress-fill" style="width:${subMode === 'missing' ? missingPct : azPct}%;"></div>
          </div>
        </div>

        ${
          subMode === 'az' && azFriends.length > 0
            ? `<div class="gp-letter-bar" aria-label="Jump to letter">
                ${letters
                  .map(
                    (l) => `<button class="gp-letter-btn ${currentLetter === l ? 'active' : ''}" type="button" data-da-letter="${l}">${l}</button>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${toastMessage ? `<div class="gp-toast">${escapeHtml(toastMessage)}</div>` : ''}
      </section>

      ${cardHtml}
    `;
  }

  // --- TAB 4: TRIM AUDIT ---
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
          ${addModalContext ? `<div class="gp-missed-context">📋 ${escapeHtml(addModalContext)}</div>` : ''}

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
    else if (state.activeTab === 'dataAudit') tabContent = renderDataAuditTab();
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
        if (bulkMode && state.activeTab !== 'roster') {
          bulkMode = false;
          bulkPinnedIds = null;
          bulkEditedIds.clear();
        }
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
        bulkEditedIds.delete(fid);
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

    // Undo button (available in Session, Roster & Data Audit)
    container.querySelector('#gp-btn-undo')?.addEventListener('click', () => {
      const prev = undoStack.pop();
      if (!prev) return;
      state.friends = prev.friends;
      state.session = prev.session;
      if (prev.dataAudit) state.dataAudit = prev.dataAudit;
      auditDraft = null;
      missingForcedId = null;
      azPassComplete = false;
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
    function bindUndoButton() {
      container.querySelector('#gp-btn-undo')?.addEventListener('click', () => {
        const prev = undoStack.pop();
        if (!prev) return;
        state.friends = prev.friends;
        state.session = prev.session;
        setToast('Undid last action.');
        persistAndRender();
      });
    }

    function patchBulkCardDom(fid, { skipInputSync = false } = {}) {
      const friend = state.friends.find((f) => f.id === fid);
      const rowEl = container.querySelector(`.gp-row[data-row-id="${fid}"]`);
      if (friend && rowEl) {
        const halo = hasBlueHaloToday(friend, todayKey);
        const sent = sentToday(friend, todayKey);
        const isIrl = (friend.protectTags || []).includes('irl');
        const isRaid = friend.role === 'raid';
        const isEdited = bulkEditedIds.has(fid);

        rowEl.classList.toggle('has-halo', halo);
        rowEl.classList.toggle('is-edited', isEdited);

        const dot = rowEl.querySelector('[data-row-halo-dot]');
        if (dot) dot.style.display = halo ? '' : 'none';

        const editedBadge = rowEl.querySelector('[data-row-edited]');
        if (editedBadge) editedBadge.style.display = isEdited ? '' : 'none';

        const heartsEl = rowEl.querySelector('[data-row-hearts]');
        if (heartsEl) heartsEl.innerHTML = renderHearts(friend.tier);

        rowEl.querySelectorAll('[data-inline-tier]').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.inlineTier) === friend.tier);
        });

        if (!skipInputSync) {
          const inp = rowEl.querySelector('[data-inline-days-input]');
          if (inp) inp.value = friend.daysToNext ?? '';
        }

        const toggleStates = {
          hasGiftForMe: friend.hasGiftForMe,
          holdingMyGift: friend.holdingMyGift,
          sentToday: sent,
          blueHaloToday: halo,
          irlLock: isIrl,
          lucky: friend.lucky,
          raidOnly: isRaid,
        };
        rowEl.querySelectorAll('[data-inline-toggle]').forEach((b) => {
          const key = b.dataset.inlineToggle;
          b.classList.toggle('active', Boolean(toggleStates[key]));
        });
      }

      // Patch summary strip, edited count, and Undo button without rebuilding the list
      const nextAudit = evaluateTrimAudit(state.friends, todayKey, state.settings.thresholds);
      const summaryEl = container.querySelector('#gp-summary-strip');
      if (summaryEl) {
        const tmp = document.createElement('div');
        tmp.innerHTML = renderSummaryStrip(nextAudit).trim();
        summaryEl.replaceWith(tmp.firstElementChild);
      }

      const countEl = container.querySelector('#gp-bulk-edited-count');
      if (countEl) countEl.textContent = String(bulkEditedIds.size);

      const undoSlot = container.querySelector('#gp-undo-slot');
      if (undoSlot) {
        undoSlot.innerHTML =
          undoStack.size > 0
            ? `<button class="btn" id="gp-btn-undo" type="button">↩ Undo (${undoStack.size})</button>`
            : '';
        bindUndoButton();
      }
    }

    function commitInlineEdit(fid, field, value, { skipInputSync = false } = {}) {
      const target = state.friends.find((f) => f.id === fid);
      if (!target) return;
      snapshotForUndo();
      updateFriendById(fid, (f) => applyInlineEdit(f, field, value, todayKey));
      bulkEditedIds.add(fid);
      saveGiftState(state);
      patchBulkCardDom(fid, { skipInputSync });
    }

    container.querySelector('#gp-btn-open-add-modal')?.addEventListener('click', () => {
      addModalContext = '';
      addModalOpen = true;
      render();
    });

    const toggleBulkMode = () => {
      bulkMode = !bulkMode;
      if (bulkMode) {
        bulkPinnedIds = getFilteredRoster(audit).map((f) => f.id);
        bulkEditedIds.clear();
      } else {
        const count = bulkEditedIds.size;
        bulkPinnedIds = null;
        bulkEditedIds.clear();
        if (count > 0) setToast(`Saved inline edits for ${count} friend(s).`);
      }
      render();
    };
    container.querySelector('#gp-btn-toggle-bulk')?.addEventListener('click', toggleBulkMode);
    container.querySelector('#gp-btn-done-bulk')?.addEventListener('click', toggleBulkMode);

    // Inline Bulk Edit Controls (zero-jump in-place patching)
    container.querySelectorAll('[data-inline-tier][data-fid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        commitInlineEdit(btn.dataset.fid, 'tier', Number(btn.dataset.inlineTier));
      });
    });

    container.querySelectorAll('[data-inline-days-step][data-fid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.fid;
        const delta = Number(btn.dataset.inlineDaysStep);
        const cur = state.friends.find((f) => f.id === fid);
        if (!cur) return;
        const base = cur.daysToNext === null || cur.daysToNext === undefined ? (delta > 0 ? 0 : 1) : cur.daysToNext;
        const nextVal = Math.max(0, Math.min(180, base + delta));
        commitInlineEdit(fid, 'daysToNext', nextVal);
      });
    });

    container.querySelectorAll('[data-inline-days-input]').forEach((input) => {
      input.addEventListener('change', () => {
        commitInlineEdit(input.dataset.inlineDaysInput, 'daysToNext', input.value, { skipInputSync: true });
      });
    });

    container.querySelectorAll('[data-inline-toggle][data-fid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.fid;
        const field = btn.dataset.inlineToggle;
        const cur = state.friends.find((f) => f.id === fid);
        if (!cur) return;
        const currentStateMap = {
          hasGiftForMe: cur.hasGiftForMe,
          holdingMyGift: cur.holdingMyGift,
          sentToday: sentToday(cur, todayKey),
          blueHaloToday: hasBlueHaloToday(cur, todayKey),
          irlLock: (cur.protectTags || []).includes('irl'),
          lucky: cur.lucky,
          raidOnly: cur.role === 'raid',
        };
        commitInlineEdit(fid, field, !currentStateMap[field]);
      });
    });

    const rosterSearchEl = container.querySelector('#gp-roster-search');
    if (rosterSearchEl) {
      rosterSearchEl.addEventListener('input', () => {
        rosterQuery = rosterSearchEl.value;
        rosterLimit = 50;
        if (bulkMode) bulkPinnedIds = getFilteredRoster(audit).map((f) => f.id);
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
      if (bulkMode) bulkPinnedIds = getFilteredRoster(audit).map((f) => f.id);
      render();
    });

    container.querySelectorAll('[data-roster-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        rosterFilter = btn.dataset.rosterFilter;
        rosterLimit = 50;
        if (bulkMode) bulkPinnedIds = getFilteredRoster(audit).map((f) => f.id);
        render();
      });
    });

    container.querySelector('#gp-btn-show-more')?.addEventListener('click', () => {
      rosterLimit += 50;
      render();
    });

    // --- Data Audit Tab Events ---
    container.querySelectorAll('[data-da-submode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dataAudit.subMode = btn.dataset.daSubmode;
        auditDraft = null;
        missingForcedId = null;
        azPassComplete = false;
        toastMessage = '';
        persistAndRender();
      });
    });

    container.querySelectorAll('[data-da-letter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const azFriends = getAlphabeticalFriends(state.friends);
        const targetIdx = findAzLetterIndex(azFriends, btn.dataset.daLetter);
        if (azFriends[targetIdx]) {
          state.dataAudit.azCursorName = azFriends[targetIdx].name;
          azPassComplete = false;
          auditDraft = null;
          persistAndRender();
        }
      });
    });

    container.querySelector('#gp-da-restart-az')?.addEventListener('click', () => {
      const azFriends = getAlphabeticalFriends(state.friends);
      state.dataAudit.azCursorName = azFriends[0]?.name || '';
      state.dataAudit.azReviewedIds = [];
      azPassComplete = false;
      auditDraft = null;
      setToast('Restarted A–Z audit from the beginning.');
      persistAndRender();
    });

    container.querySelector('#gp-da-reset-skips')?.addEventListener('click', () => {
      state.dataAudit.missingSkippedIds = [];
      missingForcedId = null;
      auditDraft = null;
      setToast('Cleared skipped missing-data items.');
      persistAndRender();
    });

    container.querySelector('#gp-da-missed-friend')?.addEventListener('click', () => {
      const { activeFriend } = getActiveDataAuditContext();
      addModalContext = activeFriend
        ? `Adding missed friend near "${activeFriend.name}" — your A–Z spot will stay right here.`
        : 'Adding missed friend to your roster.';
      addModalOpen = true;
      render();
    });

    const syncDaPrimaryLabel = () => {
      const btn = container.querySelector('#gp-da-primary');
      if (btn && auditDraft) {
        btn.innerHTML = auditDraft.dirty ? '💾 Save &amp; Next →' : '✓ Looks Good →';
      }
    };

    container.querySelectorAll('[data-da-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!auditDraft) return;
        auditDraft.tier = Number(btn.dataset.daTier);
        auditDraft.dirty = true;
        render();
      });
    });

    container.querySelectorAll('[data-da-days-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!auditDraft) return;
        const delta = Number(btn.dataset.daDaysStep);
        const cur = auditDraft.daysToNext === '' ? (delta > 0 ? 0 : 1) : Number(auditDraft.daysToNext);
        auditDraft.daysToNext = String(Math.max(0, Math.min(180, cur + delta)));
        auditDraft.dirty = true;
        render();
      });
    });

    container.querySelector('#gp-da-days')?.addEventListener('input', (e) => {
      if (!auditDraft) return;
      auditDraft.daysToNext = e.target.value.trim();
      auditDraft.dirty = true;
      syncDaPrimaryLabel();
    });

    container.querySelectorAll('[data-da-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!auditDraft) return;
        const field = btn.dataset.daToggle;
        auditDraft[field] = !auditDraft[field];
        auditDraft.dirty = true;
        render();
      });
    });

    container.querySelector('#gp-da-catch')?.addEventListener('change', (e) => {
      if (!auditDraft) return;
      auditDraft.recentCatchStatus = e.target.value;
      auditDraft.dirty = true;
      syncDaPrimaryLabel();
    });

    container.querySelector('#gp-da-login')?.addEventListener('change', (e) => {
      if (!auditDraft) return;
      auditDraft.scopelyLoginStatus = e.target.value;
      auditDraft.dirty = true;
      syncDaPrimaryLabel();
    });

    container.querySelector('#gp-da-toggle-more')?.addEventListener('click', () => {
      if (!auditDraft) return;
      auditDraft.moreOpen = !auditDraft.moreOpen;
      render();
    });

    const bindDaText = (selector, key) => {
      container.querySelector(selector)?.addEventListener('input', (e) => {
        if (!auditDraft) return;
        auditDraft[key] = e.target.value;
        auditDraft.dirty = true;
        syncDaPrimaryLabel();
      });
    };
    bindDaText('#gp-da-name', 'name');
    bindDaText('#gp-da-display', 'displayName');
    bindDaText('#gp-da-niantic', 'nianticId');
    bindDaText('#gp-da-notes', 'notes');
    bindDaText('#gp-da-snap-caught', 'snapCaught');
    bindDaText('#gp-da-snap-dist', 'snapDistance');
    bindDaText('#gp-da-snap-bat', 'snapBattles');

    container.querySelector('#gp-da-primary')?.addEventListener('click', () => {
      const ctx = getActiveDataAuditContext();
      if (!ctx.activeFriend || !auditDraft) return;
      const wasDirty = auditDraft.dirty;
      const curFriend = ctx.activeFriend;

      snapshotForUndo();
      const updated = applyAuditCardSave(curFriend, auditDraft, todayKey);
      updateFriendById(curFriend.id, () => updated);

      if (ctx.subMode === 'missing') {
        missingBackStack.push(curFriend.id);
        missingForcedId = null;
        // If user clicked "Looks Good" without filling optional/remaining fields, skip it for this session so it advances
        const stillMissing = evaluateMissingData(updated, todayKey).hasMissing;
        if (stillMissing && !(state.dataAudit.missingSkippedIds || []).includes(curFriend.id)) {
          state.dataAudit.missingSkippedIds = [...(state.dataAudit.missingSkippedIds || []), curFriend.id];
        }
        setToast(wasDirty ? `Saved ${updated.name}.` : `Confirmed ${updated.name}.`);
      } else {
        const rev = new Set(state.dataAudit.azReviewedIds || []);
        rev.add(curFriend.id);
        state.dataAudit.azReviewedIds = [...rev];

        const nextAz = getAlphabeticalFriends(state.friends);
        const curPos = nextAz.findIndex((f) => f.id === curFriend.id);
        if (curPos >= 0 && curPos + 1 < nextAz.length) {
          state.dataAudit.azCursorName = nextAz[curPos + 1].name;
          azPassComplete = false;
        } else {
          azPassComplete = true;
        }
        setToast(wasDirty ? `Saved ${updated.name} & moved next.` : `Confirmed ${updated.name}.`);
      }

      auditDraft = null;
      persistAndRender();
    });

    container.querySelector('#gp-da-skip')?.addEventListener('click', () => {
      const ctx = getActiveDataAuditContext();
      if (!ctx.activeFriend) return;
      if (ctx.subMode === 'missing') {
        missingBackStack.push(ctx.activeFriend.id);
        missingForcedId = null;
        if (!(state.dataAudit.missingSkippedIds || []).includes(ctx.activeFriend.id)) {
          state.dataAudit.missingSkippedIds = [...(state.dataAudit.missingSkippedIds || []), ctx.activeFriend.id];
        }
      } else {
        const nextIdx = ctx.azIdx + 1;
        if (nextIdx < ctx.azFriends.length) {
          state.dataAudit.azCursorName = ctx.azFriends[nextIdx].name;
          azPassComplete = false;
        } else {
          azPassComplete = true;
        }
      }
      auditDraft = null;
      setToast(`Skipped ${ctx.activeFriend.name}.`);
      persistAndRender();
    });

    container.querySelector('#gp-da-back')?.addEventListener('click', () => {
      const ctx = getActiveDataAuditContext();
      if (ctx.subMode === 'missing') {
        const prevId = missingBackStack.pop();
        if (!prevId) return;
        state.dataAudit.missingSkippedIds = (state.dataAudit.missingSkippedIds || []).filter((id) => id !== prevId);
        missingForcedId = prevId;
      } else if (ctx.azIdx > 0) {
        state.dataAudit.azCursorName = ctx.azFriends[ctx.azIdx - 1].name;
        azPassComplete = false;
      }
      auditDraft = null;
      persistAndRender();
    });

    container.querySelector('#gp-da-remove')?.addEventListener('click', () => {
      const ctx = getActiveDataAuditContext();
      if (!ctx.activeFriend) return;
      const target = ctx.activeFriend;
      if (!window.confirm(`Remove ${target.name} from your tracked friends list (not on PoGo list)?`)) return;
      snapshotForUndo();
      const nextFriend = ctx.azFriends[ctx.azIdx + 1] || ctx.azFriends[ctx.azIdx - 1] || null;
      state.friends = state.friends.filter((f) => f.id !== target.id);
      state.dataAudit.azReviewedIds = (state.dataAudit.azReviewedIds || []).filter((id) => id !== target.id);
      if (nextFriend) {
        state.dataAudit.azCursorName = nextFriend.name;
      } else {
        azPassComplete = true;
      }
      auditDraft = null;
      setToast(`Removed ${target.name}.`);
      persistAndRender();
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
      bulkPinnedIds = null;
      bulkEditedIds.clear();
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
        addModalContext = '';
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
            tierConfirmed: true,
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
        if (bulkMode && Array.isArray(bulkPinnedIds)) {
          bulkPinnedIds.unshift(friend.id);
        }
        addModalOpen = false;
        addModalContext = '';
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
          tierConfirmed: true,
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
        bulkEditedIds.delete(detailFriendId);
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
