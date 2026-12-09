import {
  ADVENTURE_EFFECTS,
  BALL_MULTIPLIERS,
  BERRY_MULTIPLIERS,
  BOSS_PRESETS,
  CURVEBALL_MULTIPLIER,
  ENCOUNTER_MULTIPLIERS,
  MEDAL_MULTIPLIERS,
  RING_COLOR_PRESETS,
  SANDBOX_BCR_PRESETS,
  THROW_PRESETS,
  buildRaidSchedule,
  calcSingleThrowProb,
  formatExpectedBalls,
  formatProb,
  getCPM,
  getMedalMultiplier,
  getRaidPresetBounds,
  probToRingCSS,
  simulateRaidStrategy,
  solveFromRingColor,
} from './catchMath.js';
import {
  cloneDefaultCatchState,
  loadCatchState,
  saveCatchState,
} from './catchState.js';

const MEDAL_LABELS = {
  none: 'None (1.0×)',
  bronze: 'Bronze (1.1×)',
  silver: 'Silver (1.2×)',
  gold: 'Gold (1.3×)',
  platinum: 'Platinum (1.4×)',
};

const MATRIX_BALLS = [
  { id: 'poke', label: 'Poké Ball', mult: BALL_MULTIPLIERS.poke, costRank: 1 },
  { id: 'great', label: 'Great Ball', mult: BALL_MULTIPLIERS.great, costRank: 2 },
  { id: 'ultra', label: 'Ultra Ball', mult: BALL_MULTIPLIERS.ultra, costRank: 3 },
];

const MATRIX_BERRIES = [
  { id: 'none', label: 'None / Pinap', mult: BERRY_MULTIPLIERS.none, costRank: 0 },
  { id: 'razz', label: 'Razz', mult: BERRY_MULTIPLIERS.razz, costRank: 1 },
  { id: 'silverPinap', label: 'Silver Pinap', mult: BERRY_MULTIPLIERS.silverPinap, costRank: 2 },
  { id: 'goldenRazz', label: 'Golden Razz', mult: BERRY_MULTIPLIERS.goldenRazz, costRank: 3 },
];

function getThrowLabel(mult) {
  const match = THROW_PRESETS.find((t) => Math.abs(t.mult - mult) < 0.01);
  return match ? `${match.label} ${match.mult}×` : `${mult.toFixed(2)}×`;
}

export function mount(container) {
  let state = loadCatchState();
  let profileOpen = false;

  function persistAndRender() {
    saveCatchState(state);
    render();
  }

  function getTrainerMedalMult() {
    return getMedalMultiplier(
      state.medalType1,
      state.dualTypeEnabled ? state.medalType2 : null
    );
  }

  function getTrainerCurveMult() {
    return state.alwaysCurveball ? CURVEBALL_MULTIPLIER : 1.0;
  }

  function renderProfileBar() {
    const curveMult = getTrainerCurveMult();
    const medalMult = getTrainerMedalMult();
    const throwLabel = getThrowLabel(state.typicalThrow);

    const medalOptions = Object.entries(MEDAL_LABELS)
      .map(([k, lbl]) => `<option value="${k}">${lbl}</option>`)
      .join('');

    const throwPills = THROW_PRESETS.map(
      (p) => `
      <button class="pill-btn ${Math.abs(state.typicalThrow - p.mult) < 0.01 ? 'active' : ''}"
              data-prof-throw="${p.mult}" type="button">
        ${p.label} ${p.mult}×
      </button>
    `
    ).join('');

    return `
      <section class="glass-card cc-profile-bar">
        <button class="cc-profile-summary" id="cc-toggle-profile" type="button" aria-expanded="${profileOpen}">
          <div class="cc-profile-pills">
            <span class="cc-mini-pill">Curve ${curveMult.toFixed(1)}×</span>
            <span class="cc-mini-pill">Medal ${medalMult.toFixed(2).replace(/\.00$/, '.0')}×</span>
            <span class="cc-mini-pill">${throwLabel}</span>
            <span class="cc-mini-pill ${state.goPlusPlusMode ? 'plus-on' : ''}">
              ${state.goPlusPlusMode ? 'Plus+ Reserve ON' : 'Plus+ OFF'}
            </span>
          </div>
          <span class="muted-note" style="font-weight: 700; white-space: nowrap;">
            ${profileOpen ? '▲ Hide' : '▼ Defaults'}
          </span>
        </button>

        <div class="cc-profile-editor ${profileOpen ? 'open' : ''}" id="cc-profile-editor">
          <div class="cc-field-grid">
            <label class="cc-checkbox-row">
              <span>Always Curveball (1.7×)</span>
              <input type="checkbox" id="cc-prof-curve" ${state.alwaysCurveball ? 'checked' : ''}>
            </label>
            <label class="cc-checkbox-row">
              <span>GO Plus+ Mode (Protect Red Balls)</span>
              <input type="checkbox" id="cc-prof-plus" ${state.goPlusPlusMode ? 'checked' : ''}>
            </label>
          </div>

          <div class="cc-field-grid">
            <div class="cc-field">
              <div class="cc-label-row">
                <span>Primary Type Medal</span>
                <span class="cc-label-val">${MEDAL_MULTIPLIERS[state.medalType1]}×</span>
              </div>
              <select class="goal-select" id="cc-prof-medal1">${medalOptions}</select>
            </div>

            <div class="cc-field">
              <label class="cc-checkbox-row" style="margin-bottom: 2px;">
                <span>Dual-Type Average</span>
                <input type="checkbox" id="cc-prof-dual" ${state.dualTypeEnabled ? 'checked' : ''}>
              </label>
              <select class="goal-select" id="cc-prof-medal2" ${state.dualTypeEnabled ? '' : 'disabled'}>
                ${medalOptions}
              </select>
            </div>
          </div>

          <div class="cc-field">
            <div class="cc-label-row">
              <span>Typical Throw Ring Bonus</span>
              <span class="cc-label-val">${state.typicalThrow.toFixed(2)}×</span>
            </div>
            <div class="pill-group">${throwPills}</div>
            <input class="cc-range-input" id="cc-prof-throw-slider" type="range" min="1.0" max="2.0" step="0.05" value="${state.typicalThrow}">
          </div>

          <div class="cc-field-grid">
            <div class="cc-field">
              <div class="cc-label-row">
                <span>Manual Confidence Target</span>
                <span class="cc-label-val">${Math.round(state.confidenceSingle * 100)}%</span>
              </div>
              <input class="cc-range-input" id="cc-prof-conf" type="range" min="0.50" max="0.95" step="0.05" value="${state.confidenceSingle}">
            </div>
            <div class="cc-field" style="justify-content: flex-end;">
              <button class="btn btn-sub" id="cc-prof-reset" type="button">↺ Reset Trainer Defaults</button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function computeWildMatrix() {
    const w = state.wild;
    const obsBall = BALL_MULTIPLIERS[w.observedBall] ?? 1.0;
    const obsBerry = BERRY_MULTIPLIERS[w.observedBerry] ?? 1.0;
    const throwMult = w.throwOverride ?? state.typicalThrow;
    const curveMult = getTrainerCurveMult();

    const cells = [];
    for (const ball of MATRIX_BALLS) {
      const row = [];
      for (const berry of MATRIX_BERRIES) {
        const P = solveFromRingColor({
          observedRingProb: w.observedRingProb,
          observedBall: obsBall,
          observedBerry: obsBerry,
          targetBall: ball.mult,
          targetBerry: berry.mult,
          curveMultiplier: curveMult,
          throwMultiplier: throwMult,
        });
        const p3 = 1 - Math.pow(1 - P, 3);
        const p2 = 1 - Math.pow(1 - P, 2);
        row.push({ ball, berry, P, p2, p3 });
      }
      cells.push(row);
    }

    const pGreatRazz = cells[1][1].P;
    const pUltraBare = cells[2][0].P;
    const greatRazzBeatsUltra = pGreatRazz > pUltraBare;

    // Find lowest-cost non-reserved combo clearing confidence threshold
    let bestCombo = null;
    const candidates = [];
    for (let r = 0; r < cells.length; r++) {
      for (let c = 0; c < cells[r].length; c++) {
        const cell = cells[r][c];
        if (state.goPlusPlusMode && cell.ball.id === 'poke') continue;
        const meetsThreshold = cell.P >= state.confidenceSingle || cell.p2 >= 0.90;
        if (meetsThreshold) {
          candidates.push(cell);
        }
      }
    }

    if (candidates.length > 0) {
      candidates.sort(
        (a, b) =>
          a.ball.costRank + a.berry.costRank * 1.1 - (b.ball.costRank + b.berry.costRank * 1.1)
      );
      bestCombo = candidates[0];
    }

    return { cells, greatRazzBeatsUltra, bestCombo, throwMult };
  }

  function renderModeA() {
    const w = state.wild;
    const ringCss = probToRingCSS(w.observedRingProb);
    const { cells, greatRazzBeatsUltra, bestCombo, throwMult } = computeWildMatrix();

    const swatchesHtml = RING_COLOR_PRESETS.map((s) => {
      const active = Math.abs(w.observedRingProb - s.prob) < 0.01 ? 'active' : '';
      return `
        <button class="cc-swatch-btn ${active}" data-wild-swatch="${s.prob}" type="button">
          <span class="cc-swatch-dot" style="background: ${probToRingCSS(s.prob)};"></span>
          <span>${s.label} (${Math.round(s.prob * 100)}%)</span>
        </button>
      `;
    }).join('');

    const obsBallsHtml = ['poke', 'great', 'ultra']
      .map(
        (b) => `
      <button class="pill-btn ${w.observedBall === b ? 'active' : ''}" data-obs-ball="${b}" type="button">
        ${b === 'poke' ? 'Poké' : b === 'great' ? 'Great' : 'Ultra'}
      </button>
    `
      )
      .join('');

    const obsBerriesHtml = [
      { id: 'none', label: 'No Berry' },
      { id: 'razz', label: 'Razz' },
      { id: 'silverPinap', label: 'Silver Pinap' },
      { id: 'goldenRazz', label: 'Golden Razz' },
    ]
      .map(
        (b) => `
      <button class="pill-btn ${w.observedBerry === b.id ? 'active' : ''}" data-obs-berry="${b.id}" type="button">
        ${b.label}
      </button>
    `
      )
      .join('');

    const throwPillsHtml = [
      { label: 'Miss 1.0×', mult: 1.0 },
      { label: 'Nice 1.15×', mult: 1.15 },
      { label: 'Great 1.5×', mult: 1.5 },
      { label: 'Excellent 1.85×', mult: 1.85 },
    ]
      .map(
        (t) => `
      <button class="pill-btn ${Math.abs(throwMult - t.mult) < 0.01 ? 'active' : ''}" data-wild-throw="${t.mult}" type="button">
        ${t.label}
      </button>
    `
      )
      .join('');

    const matrixRowsHtml = cells
      .map((row) => {
        const ball = row[0].ball;
        const isReserved = state.goPlusPlusMode && ball.id === 'poke';
        const cellsHtml = row
          .map((cell) => {
            const isGreatRazz =
              greatRazzBeatsUltra && cell.ball.id === 'great' && cell.berry.id === 'razz';
            const isBest =
              bestCombo &&
              bestCombo.ball.id === cell.ball.id &&
              bestCombo.berry.id === cell.berry.id;

            const classes = [
              'cc-cell',
              isReserved ? 'reserved' : '',
              isGreatRazz ? 'beats-ultra' : '',
              isBest ? 'best-value' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return `
              <td class="${classes}">
                <div class="cc-cell-prob">${formatProb(cell.P)}</div>
                <div class="cc-cell-sub">~${formatExpectedBalls(cell.P)} balls</div>
                <div class="cc-cell-sub">3-throw: ${formatProb(cell.p3)}</div>
                ${isGreatRazz ? `<span class="cc-cell-badge">Beats bare Ultra</span>` : ''}
                ${isBest ? `<span class="cc-cell-badge best">Best Value</span>` : ''}
              </td>
            `;
          })
          .join('');

        return `
          <tr>
            <th class="cc-row-head" scope="row">
              <div>${ball.label}</div>
              ${isReserved ? `<span class="cc-plus-tag">Plus+ Reserve</span>` : ''}
            </th>
            ${cellsHtml}
          </tr>
        `;
      })
      .join('');

    const stickyText = bestCombo
      ? `Recommended: ${bestCombo.ball.label} + ${bestCombo.berry.label}`
      : 'Tough Spawn — Consider Ultra + Golden Razz';
    const stickyVal = bestCombo ? formatProb(bestCombo.P) : formatProb(cells[2][3].P);

    return `
      <div class="cc-sticky-summary">
        <span class="cc-sticky-main">${stickyText}</span>
        <span class="cc-sticky-badge">${stickyVal}</span>
      </div>

      <section class="glass-card cc-field" style="gap: 14px;">
        <div class="cc-label-row">
          <span class="section-heading" style="color: var(--text-main);">1. Visible Wild Ring Color</span>
          <span class="cc-label-val">${Math.round(w.observedRingProb * 100)}% Ring</span>
        </div>

        <div class="cc-ring-picker-wrap">
          <div class="cc-ring-preview" style="border-color: ${ringCss};">
            ${Math.round(w.observedRingProb * 100)}%
          </div>
          <input class="cc-ring-slider" id="cc-wild-ring-slider" type="range" min="0.01" max="0.99" step="0.01" value="${w.observedRingProb}">
        </div>

        <div class="cc-swatch-row">${swatchesHtml}</div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Observed Ball Held</span>
            <div class="pill-group">${obsBallsHtml}</div>
          </div>
          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Observed Berry Active</span>
            <div class="pill-group">${obsBerriesHtml}</div>
          </div>
        </div>

        <div class="cc-field">
          <div class="cc-label-row">
            <span>Throw Quality Override</span>
            <span class="cc-label-val">${throwMult.toFixed(2)}×</span>
          </div>
          <div class="pill-group">${throwPillsHtml}</div>
        </div>
      </section>

      <section class="glass-card cc-field" style="gap: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span class="section-heading">2. Resource Comparison Matrix</span>
          <span class="muted-note">Target threshold: ${Math.round(state.confidenceSingle * 100)}% 1-throw / 90% 2-throw</span>
        </div>
        <div class="cc-matrix-wrap">
          <table class="cc-matrix">
            <thead>
              <tr>
                <th>Ball</th>
                ${MATRIX_BERRIES.map((b) => `<th>${b.label}</th>`).join('')}
              </tr>
            </thead>
            <tbody>${matrixRowsHtml}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderRaidSVG(landedRows, missedRows) {
    const W = 560;
    const H = 200;
    const padL = 38;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const T = landedRows.length;

    const xAt = (idx) => padL + (T <= 1 ? 0 : ((idx - 1) / (T - 1)) * plotW);
    const yAt = (prob) => padT + (1 - Math.min(1, Math.max(0, prob))) * plotH;

    const makePath = (rows, key) =>
      rows
        .map((r, i) => `${i === 0 ? 'M' : 'L'}${xAt(r.throwIndex).toFixed(1)},${yAt(r[key]).toFixed(1)}`)
        .join(' ');

    const cumPath = makePath(landedRows, 'cumulativeProb');
    const singlePath = makePath(landedRows, 'singleProb');
    const missedPath = missedRows ? makePath(missedRows, 'cumulativeProb') : '';

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((v) => {
        const y = yAt(v).toFixed(1);
        return `
          <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.2)" stroke-dasharray="3,3" />
          <text x="${padL - 6}" y="${Number(y) + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.65">${Math.round(v * 100)}%</text>
        `;
      })
      .join('');

    const milestones = [
      { idx: 9, label: 'T9 ~1.48×' },
      { idx: 15, label: 'T15 ~1.98×' },
    ]
      .filter((m) => m.idx <= T)
      .map((m) => {
        const x = xAt(m.idx).toFixed(1);
        return `
          <line x1="${x}" y1="${padT}" x2="${x}" y2="${H - padB}" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="4,3" />
          <text x="${x}" y="${padT + 10}" text-anchor="middle" font-size="9" font-weight="700" fill="#38bdf8">${m.label}</text>
        `;
      })
      .join('');

    return `
      <svg class="cc-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Raid Catch Probability Curve">
        ${gridLines}
        ${milestones}
        ${missedPath ? `<path d="${missedPath}" fill="none" stroke="#f43f5e" stroke-width="2" stroke-dasharray="5,4" />` : ''}
        <path d="${cumPath}" fill="none" stroke="#10b981" stroke-width="2.8" stroke-linecap="round" />
        <path d="${singlePath}" fill="none" stroke="#c084fc" stroke-width="2.2" stroke-linecap="round" />
        <text x="${padL}" y="${H - 6}" font-size="10" fill="currentColor" opacity="0.7">Throw 1</text>
        <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.7">Throw ${T}</text>
      </svg>
      <div class="cc-swatch-row" style="justify-content: center; margin-top: 6px;">
        <span class="muted-note"><strong style="color:#10b981;">━</strong> Cumulative %</span>
        <span class="muted-note"><strong style="color:#c084fc;">━</strong> Per-Throw %</span>
        ${missedPath ? `<span class="muted-note"><strong style="color:#f43f5e;">╍</strong> Fodder-Miss %</span>` : ''}
      </div>
    `;
  }

  function renderModeB() {
    const r = state.raid;
    const phase1End = Math.min(r.phase1End, r.totalBalls);
    const phase2End = Math.max(phase1End, Math.min(r.phase2End, r.totalBalls));
    const schedule = buildRaidSchedule({
      totalBalls: r.totalBalls,
      phase1End,
      phase2End,
    });

    const medalMult = getTrainerMedalMult();
    const curveMult = getTrainerCurveMult();
    const advMult = ADVENTURE_EFFECTS[r.adventureEffect] ?? 1.0;

    const landed = simulateRaidStrategy({
      bcr: r.bcr,
      level: r.level,
      berrySchedule: schedule,
      throwMultiplier: r.throwMult,
      curveMultiplier: curveMult,
      medalMultiplier: medalMult,
      adventureEffectMultiplier: advMult,
      phase1Berry: r.phase1Berry,
    });

    let missed = null;
    if (r.compareFodderMiss && phase1End > 0) {
      const missSet = new Set();
      for (let i = 1; i <= phase1End; i++) missSet.add(i);
      missed = simulateRaidStrategy({
        bcr: r.bcr,
        level: r.level,
        berrySchedule: schedule,
        missedThrows: missSet,
        throwMultiplier: r.throwMult,
        curveMultiplier: curveMult,
        medalMultiplier: medalMult,
        adventureEffectMultiplier: advMult,
        phase1Berry: r.phase1Berry,
      });
    }

    const p1Pct = (phase1End / r.totalBalls) * 100;
    const p2Pct = ((phase2End - phase1End) / r.totalBalls) * 100;
    const p3Pct = 100 - p1Pct - p2Pct;

    const bossPills = BOSS_PRESETS.map(
      (b) => `
      <button class="pill-btn ${r.bossPreset === b.id ? 'active' : ''}" data-raid-boss="${b.id}" type="button">
        ${b.label}
      </button>
    `
    ).join('');

    const tableRows = landed.rows
      .map(
        (row) => `
        <tr>
          <td>#${row.throwIndex}</td>
          <td>${row.premierMult.toFixed(2)}×</td>
          <td>${row.berry === 'goldenRazz' ? 'Golden Razz' : row.berry === 'silverPinap' ? 'Silver Pinap' : row.berry === 'pinap' ? 'Pinap' : 'None'}</td>
          <td>${formatProb(row.singleProb)}</td>
          <td style="font-weight: 700; color: var(--accent-primary);">${formatProb(row.cumulativeProb)}</td>
        </tr>
      `
      )
      .join('');

    return `
      <div class="cc-sticky-summary">
        <span class="cc-sticky-main">Raid Catch Odds (${r.totalBalls} Premier Balls)</span>
        <span class="cc-sticky-badge">${formatProb(landed.totalCatchProb)}</span>
      </div>

      <section class="glass-card cc-field" style="gap: 12px;">
        <span class="section-heading">1. Raid Boss &amp; Encounter Setup</span>
        <div class="pill-group">${bossPills}</div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <div class="cc-label-row">
              <span>Custom BCR (%)</span>
              <span class="cc-label-val">${(r.bcr * 100).toFixed(1)}%</span>
            </div>
            <input class="cc-num-input" id="cc-raid-bcr" type="number" min="0.1" max="100" step="0.1" value="${(r.bcr * 100).toFixed(1)}">
          </div>

          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Boss Level</span>
            <div class="pill-group">
              <button class="pill-btn ${r.level === 20 ? 'active' : ''}" data-raid-level="20" type="button">L20 Standard</button>
              <button class="pill-btn ${r.level === 25 ? 'active' : ''}" data-raid-level="25" type="button">L25 Boosted</button>
            </div>
          </div>
        </div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <div class="cc-label-row">
              <span>Total Premier Balls</span>
              <span class="cc-label-val">${r.totalBalls} Balls</span>
            </div>
            <input class="cc-range-input" id="cc-raid-balls" type="range" min="6" max="24" step="1" value="${r.totalBalls}">
          </div>

          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Adventure Effect</span>
            <div class="pill-group">
              <button class="pill-btn ${r.adventureEffect === 'none' ? 'active' : ''}" data-raid-adv="none" type="button">None</button>
              <button class="pill-btn ${r.adventureEffect === 'freezeShock' ? 'active' : ''}" data-raid-adv="freezeShock" type="button">Freeze 1.25×</button>
              <button class="pill-btn ${r.adventureEffect === 'iceBurn' ? 'active' : ''}" data-raid-adv="iceBurn" type="button">Ice Burn 1.5×</button>
            </div>
          </div>
        </div>
      </section>

      <section class="glass-card cc-field" style="gap: 12px;">
        <span class="section-heading">2. 3-Phase Berry Schedule</span>

        <div class="pill-group">
          <button class="pill-btn ${r.strategyPreset === 'candyConserver' ? 'active' : ''}" data-raid-preset="candyConserver" type="button">🍬 Candy Conserver</button>
          <button class="pill-btn ${r.strategyPreset === 'balancedSilver' ? 'active' : ''}" data-raid-preset="balancedSilver" type="button">⚖️ Balanced Silver</button>
          <button class="pill-btn ${r.strategyPreset === 'hundoLockdown' ? 'active' : ''}" data-raid-preset="hundoLockdown" type="button">🔒 Hundo Lockdown</button>
        </div>

        <div class="cc-phase-bar" aria-label="Berry Phase Distribution">
          <div class="cc-phase-seg-pinap" style="width: ${p1Pct}%;"></div>
          <div class="cc-phase-seg-silver" style="width: ${p2Pct}%;"></div>
          <div class="cc-phase-seg-golden" style="width: ${p3Pct}%;"></div>
        </div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <div class="cc-label-row">
              <span>Phase 1 (${r.phase1Berry === 'pinap' ? 'Pinap' : 'No Berry'})</span>
              <span class="cc-label-val">${phase1End > 0 ? `Throws 1–${phase1End}` : '0 balls'}</span>
            </div>
            <input class="cc-range-input" id="cc-raid-p1" type="range" min="0" max="${r.totalBalls}" step="1" value="${phase1End}">
          </div>

          <div class="cc-field">
            <div class="cc-label-row">
              <span>Phase 2 (Silver Pinap) ends at</span>
              <span class="cc-label-val">${phase2End > phase1End ? `Throws ${phase1End + 1}–${phase2End}` : '0 balls'}</span>
            </div>
            <input class="cc-range-input" id="cc-raid-p2" type="range" min="${phase1End}" max="${r.totalBalls}" step="1" value="${phase2End}">
          </div>
        </div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Phase 1 Berry Choice</span>
            <div class="pill-group">
              <button class="pill-btn ${r.phase1Berry === 'pinap' ? 'active' : ''}" data-raid-p1berry="pinap" type="button">Regular Pinap (2× Candy)</button>
              <button class="pill-btn ${r.phase1Berry === 'none' ? 'active' : ''}" data-raid-p1berry="none" type="button">No Berry</button>
            </div>
          </div>
          <label class="cc-checkbox-row">
            <span>Compare Fodder-Miss (Drop Phase 1)</span>
            <input type="checkbox" id="cc-raid-fodder" ${r.compareFodderMiss ? 'checked' : ''}>
          </label>
        </div>
      </section>

      <section class="cc-kpi-grid">
        <div class="cc-kpi-card">
          <span class="cc-kpi-label">Total Catch Odds</span>
          <span class="cc-kpi-val">${formatProb(landed.totalCatchProb)}</span>
          ${missed ? `<span class="muted-note" style="color: #fb7185;">Fodder-Miss: ${formatProb(missed.totalCatchProb)}</span>` : ''}
        </div>
        <div class="cc-kpi-card">
          <span class="cc-kpi-label">Expected Balls</span>
          <span class="cc-kpi-val">${landed.expectedThrows.toFixed(1)}</span>
          <span class="muted-note">of ${r.totalBalls} Premier</span>
        </div>
        <div class="cc-kpi-card">
          <span class="cc-kpi-label">Expected Berries</span>
          <span class="cc-kpi-val" style="font-size: 0.95rem;">
            ${landed.expectedBerries.pinap.toFixed(1)}P / ${landed.expectedBerries.silverPinap.toFixed(1)}S / ${landed.expectedBerries.goldenRazz.toFixed(1)}G
          </span>
          <span class="muted-note">Pinap / Silver / Golden</span>
        </div>
        <div class="cc-kpi-card">
          <span class="cc-kpi-label">Exp. Candy Mult</span>
          <span class="cc-kpi-val">${landed.expectedCandyMult.toFixed(2)}×</span>
          <span class="muted-note">Conditional on catch</span>
        </div>
      </section>

      <section class="glass-card cc-field" style="gap: 10px;">
        <span class="section-heading">3. Throw-by-Throw Ramp Curve</span>
        ${renderRaidSVG(landed.rows, missed?.rows ?? null)}
        <details class="cc-details" style="margin-top: 8px;">
          <summary>
            <span>Throw-by-Throw Breakdown Table</span>
            <span class="muted-note">Tap to expand</span>
          </summary>
          <div class="table-container" style="margin-top: 10px;">
            <table class="level-table">
              <thead>
                <tr>
                  <th>Throw</th>
                  <th>Prem. Mult</th>
                  <th>Berry</th>
                  <th>Single %</th>
                  <th>Cumul. %</th>
                </tr>
              </thead>
              <tbody>${tableRows}</tbody>
            </table>
          </div>
        </details>
      </section>
    `;
  }

  function renderModeC() {
    const s = state.sandbox;
    const cpm = getCPM(s.level);
    const ballMult = BALL_MULTIPLIERS[s.ball] ?? 1.0;
    const berryMult = BERRY_MULTIPLIERS[s.berry] ?? 1.0;
    const encMult = ENCOUNTER_MULTIPLIERS[s.encounter] ?? 1.0;
    const advMult = ADVENTURE_EFFECTS[s.adventureEffect] ?? 1.0;
    const curveMult = s.curveball ? CURVEBALL_MULTIPLIER : 1.0;
    const medalMult = getMedalMultiplier(
      s.medalType1,
      s.dualTypeEnabled ? s.medalType2 : null
    );

    const res = calcSingleThrowProb({
      bcr: s.bcr,
      cpm,
      ballMultiplier: ballMult,
      berryMultiplier: berryMult,
      throwMultiplier: s.throwMult,
      curveMultiplier: curveMult,
      medalMultiplier: medalMult,
      encounterMultiplier: encMult,
      adventureEffectMultiplier: advMult,
      guaranteed: s.guaranteed,
    });

    const ringCss = probToRingCSS(res.pRing);
    const bcrPresets = SANDBOX_BCR_PRESETS.map(
      (p) => `
      <button class="pill-btn ${Math.abs(s.bcr - p.bcr) < 0.0001 ? 'active' : ''}" data-sb-bcr="${p.bcr}" type="button">
        ${p.label}
      </button>
    `
    ).join('');

    const factors = [
      { name: 'Ball', val: ballMult === Infinity ? '∞' : `${ballMult.toFixed(2).replace(/\.00$/, '.0')}×`, ratio: ballMult === Infinity ? 1 : Math.min(1, Math.log2(ballMult + 1) / 5) },
      { name: 'Berry', val: `${berryMult.toFixed(1)}×`, ratio: Math.min(1, (berryMult - 1) / 1.5 + 0.2) },
      { name: 'Throw Ring', val: `${s.throwMult.toFixed(2)}×`, ratio: Math.min(1, s.throwMult / 2) },
      { name: 'Curveball', val: `${curveMult.toFixed(1)}×`, ratio: s.curveball ? 0.85 : 0.2 },
      { name: 'Medal', val: `${medalMult.toFixed(2).replace(/\.00$/, '.0')}×`, ratio: Math.min(1, medalMult / 1.4) },
      { name: 'Encounter', val: `${encMult.toFixed(1)}×`, ratio: Math.min(1, Math.log10(encMult * 10) / 2) },
      { name: 'Adventure', val: `${advMult.toFixed(2).replace(/\.00$/, '.0')}×`, ratio: Math.min(1, advMult / 1.5) },
    ];

    const factorBars = factors
      .map(
        (f) => `
      <div class="cc-factor-row">
        <span style="font-weight: 600;">${f.name}</span>
        <div class="cc-factor-track"><div class="cc-factor-fill" style="width: ${Math.round(f.ratio * 100)}%;"></div></div>
        <span class="cc-label-val" style="text-align: right;">${f.val}</span>
      </div>
    `
      )
      .join('');

    return `
      <div class="cc-sticky-summary">
        <span class="cc-sticky-main">True Single-Throw Catch Rate (M = ${res.M === Infinity ? '∞' : res.M.toFixed(2) + '×'})</span>
        <span class="cc-sticky-badge">${formatProb(res.P)}</span>
      </div>

      <section class="glass-card cc-field" style="gap: 12px;">
        <span class="section-heading">1. Species &amp; Level</span>
        <div class="pill-group">${bcrPresets}</div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <div class="cc-label-row">
              <span>Base Catch Rate (BCR)</span>
              <span class="cc-label-val">${(s.bcr * 100).toFixed(1)}%</span>
            </div>
            <input class="cc-num-input" id="cc-sb-bcr-input" type="number" min="0.1" max="100" step="0.1" value="${(s.bcr * 100).toFixed(1)}">
          </div>

          <div class="cc-field">
            <div class="cc-label-row">
              <span>Pokémon Level (1–35)</span>
              <span class="cc-label-val">L${s.level} • CPM ${cpm.toFixed(4)}</span>
            </div>
            <input class="cc-range-input" id="cc-sb-level" type="range" min="1" max="35" step="1" value="${s.level}">
            <span class="muted-note">2 × CPM = ${(2 * cpm).toFixed(4)} • Unbuffed p₀ = ${formatProb(res.p0)}</span>
          </div>
        </div>
      </section>

      <section class="glass-card cc-field" style="gap: 12px;">
        <span class="section-heading">2. Ball, Berry &amp; Modifiers</span>
        <div class="cc-field-grid">
          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Ball</span>
            <select class="goal-select" id="cc-sb-ball">
              <option value="poke">Poké Ball (1.0×)</option>
              <option value="great">Great Ball (1.5×)</option>
              <option value="ultra">Ultra Ball (2.0×)</option>
              <option value="premierBase">Premier Ball Base (1.0×)</option>
              <option value="beast">Beast Ball (20.0×)</option>
              <option value="safari">GO Safari Ball (32.14×)</option>
              <option value="master">Master Ball (100%)</option>
            </select>
          </div>

          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Berry</span>
            <select class="goal-select" id="cc-sb-berry">
              <option value="none">None (1.0×)</option>
              <option value="pinap">Pinap (1.0× / 2× Candy)</option>
              <option value="razz">Razz Berry (1.5×)</option>
              <option value="silverPinap">Silver Pinap (1.8×)</option>
              <option value="goldenRazz">Golden Razz (2.5×)</option>
            </select>
          </div>

          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Encounter Type</span>
            <select class="goal-select" id="cc-sb-enc">
              <option value="standard">Wild / Raid (1.0×)</option>
              <option value="research">Research Reward (2.0×)</option>
              <option value="eventBoost">Event Raid Boost (10.0×)</option>
            </select>
          </div>

          <div class="cc-field">
            <span class="muted-note" style="font-weight: 600;">Adventure Effect</span>
            <select class="goal-select" id="cc-sb-adv">
              <option value="none">None (1.0×)</option>
              <option value="freezeShock">Freeze Shock (1.25×)</option>
              <option value="iceBurn">Ice Burn (1.5×)</option>
            </select>
          </div>
        </div>

        <div class="cc-field-grid">
          <div class="cc-field">
            <div class="cc-label-row">
              <span>Throw Ring Multiplier</span>
              <span class="cc-label-val">${s.throwMult.toFixed(2)}×</span>
            </div>
            <input class="cc-range-input" id="cc-sb-throw" type="range" min="1.0" max="2.0" step="0.05" value="${s.throwMult}">
          </div>
          <div class="cc-field" style="gap: 8px;">
            <label class="cc-checkbox-row">
              <span>Curveball (1.7×)</span>
              <input type="checkbox" id="cc-sb-curve" ${s.curveball ? 'checked' : ''}>
            </label>
            <label class="cc-checkbox-row">
              <span>Guaranteed (Shiny Raid / Giovanni)</span>
              <input type="checkbox" id="cc-sb-guaranteed" ${s.guaranteed ? 'checked' : ''}>
            </label>
          </div>
        </div>
      </section>

      <section class="glass-card cc-field" style="gap: 12px;">
        <span class="section-heading">3. Ring Reality Check</span>
        <div class="cc-reality-grid">
          <div class="cc-reality-box">
            <span class="muted-note">What PoGO Shows</span>
            <div class="cc-ring-preview" style="border-color: ${ringCss};">${formatProb(res.pRing)}</div>
            <span class="muted-note">Excludes Curve &amp; Throw</span>
          </div>
          <div class="cc-reality-box">
            <span class="muted-note">True Catch Probability</span>
            <div class="cc-kpi-val" style="font-size: 1.7rem;">${formatProb(res.P)}</div>
            <span class="muted-note">Total M = ${res.M === Infinity ? '∞' : res.M.toFixed(2) + '×'}</span>
          </div>
        </div>

        <span class="section-heading" style="margin-top: 6px;">Factor Impact Breakdown</span>
        <div class="cc-factor-list">${factorBars}</div>
      </section>
    `;
  }

  function render() {
    const modeHtml =
      state.activeMode === 'wild'
        ? renderModeA()
        : state.activeMode === 'raid'
        ? renderModeB()
        : renderModeC();

    container.innerHTML = `
      <div class="cc-layout">
        ${renderProfileBar()}

        <div class="cc-mode-switch" role="tablist" aria-label="Catch Calculator Modes">
          <button class="cc-mode-btn ${state.activeMode === 'wild' ? 'active' : ''}" data-cc-mode="wild" type="button">🌿 Wild Decoder</button>
          <button class="cc-mode-btn ${state.activeMode === 'raid' ? 'active' : ''}" data-cc-mode="raid" type="button">⚔️ Raid Planner</button>
          <button class="cc-mode-btn ${state.activeMode === 'sandbox' ? 'active' : ''}" data-cc-mode="sandbox" type="button">🧪 Formula Sandbox</button>
        </div>

        ${modeHtml}

        <section class="glass-card">
          <details class="cc-details">
            <summary>
              <span>📘 How the Math Works</span>
              <span class="muted-note">Tap to expand</span>
            </summary>
            <div class="cc-details-body">
              <p><strong>IVs do not enter the catch formula:</strong> Only species Base Catch Rate (BCR) and Pokémon Level (CPM) determine base catch odds.</p>
              <p><strong>What the ring color hides:</strong> The visible catch circle reflects Ball, Berry, Type Medals, Encounter Type, and Adventure Effects—but excludes Curveball (1.7×), Throw Ring bonus (1.0×–2.0×), and Raid Premier Ball scaling (1.05<sup>N</sup>).</p>
            </div>
          </details>
        </section>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    // Profile bar
    container.querySelector('#cc-toggle-profile')?.addEventListener('click', () => {
      profileOpen = !profileOpen;
      render();
    });

    const m1Select = container.querySelector('#cc-prof-medal1');
    const m2Select = container.querySelector('#cc-prof-medal2');
    if (m1Select) m1Select.value = state.medalType1;
    if (m2Select) m2Select.value = state.medalType2;

    container.querySelector('#cc-prof-curve')?.addEventListener('change', (e) => {
      state.alwaysCurveball = e.target.checked;
      persistAndRender();
    });
    container.querySelector('#cc-prof-plus')?.addEventListener('change', (e) => {
      state.goPlusPlusMode = e.target.checked;
      persistAndRender();
    });
    m1Select?.addEventListener('change', (e) => {
      state.medalType1 = e.target.value;
      persistAndRender();
    });
    container.querySelector('#cc-prof-dual')?.addEventListener('change', (e) => {
      state.dualTypeEnabled = e.target.checked;
      persistAndRender();
    });
    m2Select?.addEventListener('change', (e) => {
      state.medalType2 = e.target.value;
      persistAndRender();
    });
    container.querySelectorAll('[data-prof-throw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.typicalThrow = parseFloat(btn.dataset.profThrow);
        persistAndRender();
      });
    });
    container.querySelector('#cc-prof-throw-slider')?.addEventListener('change', (e) => {
      state.typicalThrow = parseFloat(e.target.value);
      persistAndRender();
    });
    container.querySelector('#cc-prof-conf')?.addEventListener('change', (e) => {
      state.confidenceSingle = parseFloat(e.target.value);
      persistAndRender();
    });
    container.querySelector('#cc-prof-reset')?.addEventListener('click', () => {
      const defaults = cloneDefaultCatchState();
      defaults.activeMode = state.activeMode;
      state = defaults;
      persistAndRender();
    });

    // Mode switcher
    container.querySelectorAll('[data-cc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeMode = btn.dataset.ccMode;
        persistAndRender();
      });
    });

    // Mode A bindings
    container.querySelector('#cc-wild-ring-slider')?.addEventListener('input', (e) => {
      state.wild.observedRingProb = parseFloat(e.target.value);
      saveCatchState(state);
      // Fast live update on ring preview text/color, full re-render on change
      const preview = container.querySelector('.cc-ring-preview');
      if (preview) {
        preview.style.borderColor = probToRingCSS(state.wild.observedRingProb);
        preview.textContent = `${Math.round(state.wild.observedRingProb * 100)}%`;
      }
    });
    container.querySelector('#cc-wild-ring-slider')?.addEventListener('change', (e) => {
      state.wild.observedRingProb = parseFloat(e.target.value);
      persistAndRender();
    });
    container.querySelectorAll('[data-wild-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wild.observedRingProb = parseFloat(btn.dataset.wildSwatch);
        persistAndRender();
      });
    });
    container.querySelectorAll('[data-obs-ball]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wild.observedBall = btn.dataset.obsBall;
        persistAndRender();
      });
    });
    container.querySelectorAll('[data-obs-berry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wild.observedBerry = btn.dataset.obsBerry;
        persistAndRender();
      });
    });
    container.querySelectorAll('[data-wild-throw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wild.throwOverride = parseFloat(btn.dataset.wildThrow);
        persistAndRender();
      });
    });

    // Mode B bindings
    container.querySelectorAll('[data-raid-boss]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = BOSS_PRESETS.find((b) => b.id === btn.dataset.raidBoss);
        if (!preset) return;
        state.raid.bossPreset = preset.id;
        state.raid.bcr = preset.bcr;
        persistAndRender();
      });
    });
    container.querySelector('#cc-raid-bcr')?.addEventListener('change', (e) => {
      const pct = Math.min(100, Math.max(0.1, parseFloat(e.target.value) || 2));
      state.raid.bossPreset = 'custom';
      state.raid.bcr = pct / 100;
      persistAndRender();
    });
    container.querySelectorAll('[data-raid-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.raid.level = parseInt(btn.dataset.raidLevel, 10);
        persistAndRender();
      });
    });
    container.querySelector('#cc-raid-balls')?.addEventListener('change', (e) => {
      const total = parseInt(e.target.value, 10);
      state.raid.totalBalls = total;
      const bounds = getRaidPresetBounds(state.raid.strategyPreset, total);
      state.raid.phase1End = bounds.phase1End;
      state.raid.phase2End = bounds.phase2End;
      persistAndRender();
    });
    container.querySelectorAll('[data-raid-adv]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.raid.adventureEffect = btn.dataset.raidAdv;
        persistAndRender();
      });
    });
    container.querySelectorAll('[data-raid-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.raidPreset;
        state.raid.strategyPreset = preset;
        const bounds = getRaidPresetBounds(preset, state.raid.totalBalls);
        state.raid.phase1End = bounds.phase1End;
        state.raid.phase2End = bounds.phase2End;
        persistAndRender();
      });
    });
    container.querySelector('#cc-raid-p1')?.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      state.raid.strategyPreset = 'custom';
      state.raid.phase1End = val;
      if (state.raid.phase2End < val) state.raid.phase2End = val;
      persistAndRender();
    });
    container.querySelector('#cc-raid-p2')?.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      state.raid.strategyPreset = 'custom';
      state.raid.phase2End = Math.max(state.raid.phase1End, val);
      persistAndRender();
    });
    container.querySelectorAll('[data-raid-p1berry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.raid.phase1Berry = btn.dataset.raidP1berry;
        persistAndRender();
      });
    });
    container.querySelector('#cc-raid-fodder')?.addEventListener('change', (e) => {
      state.raid.compareFodderMiss = e.target.checked;
      persistAndRender();
    });

    // Mode C bindings
    const sbBall = container.querySelector('#cc-sb-ball');
    const sbBerry = container.querySelector('#cc-sb-berry');
    const sbEnc = container.querySelector('#cc-sb-enc');
    const sbAdv = container.querySelector('#cc-sb-adv');
    if (sbBall) sbBall.value = state.sandbox.ball;
    if (sbBerry) sbBerry.value = state.sandbox.berry;
    if (sbEnc) sbEnc.value = state.sandbox.encounter;
    if (sbAdv) sbAdv.value = state.sandbox.adventureEffect;

    container.querySelectorAll('[data-sb-bcr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.sandbox.bcr = parseFloat(btn.dataset.sbBcr);
        persistAndRender();
      });
    });
    container.querySelector('#cc-sb-bcr-input')?.addEventListener('change', (e) => {
      const pct = Math.min(100, Math.max(0.1, parseFloat(e.target.value) || 2));
      state.sandbox.bcr = pct / 100;
      persistAndRender();
    });
    container.querySelector('#cc-sb-level')?.addEventListener('change', (e) => {
      state.sandbox.level = parseInt(e.target.value, 10);
      persistAndRender();
    });
    sbBall?.addEventListener('change', (e) => {
      state.sandbox.ball = e.target.value;
      persistAndRender();
    });
    sbBerry?.addEventListener('change', (e) => {
      state.sandbox.berry = e.target.value;
      persistAndRender();
    });
    sbEnc?.addEventListener('change', (e) => {
      state.sandbox.encounter = e.target.value;
      persistAndRender();
    });
    sbAdv?.addEventListener('change', (e) => {
      state.sandbox.adventureEffect = e.target.value;
      persistAndRender();
    });
    container.querySelector('#cc-sb-throw')?.addEventListener('change', (e) => {
      state.sandbox.throwMult = parseFloat(e.target.value);
      persistAndRender();
    });
    container.querySelector('#cc-sb-curve')?.addEventListener('change', (e) => {
      state.sandbox.curveball = e.target.checked;
      persistAndRender();
    });
    container.querySelector('#cc-sb-guaranteed')?.addEventListener('change', (e) => {
      state.sandbox.guaranteed = e.target.checked;
      persistAndRender();
    });
  }

  render();

  return {
    unmount() {},
  };
}
