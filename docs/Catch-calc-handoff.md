# Agent Handoff: Pokémon GO Catch Rate & Raid Strategy Calculator

## 1. Objective & Repository Integration Rules
Add a **Catch Rate & Resource Strategy** module to the existing Pokémon GO GitHub Pages calculator in this repository.

**Before writing code:**
1. Inspect the repository structure, framework/build pipeline (vanilla HTML/JS, Vite, React, etc.), styling/theme tokens, navigation pattern, and GitHub Pages deployment setup.
2. Integrate this feature as a native tab, route, or section matching the existing UI design system, typography, mobile responsiveness, and state persistence conventions.
3. Avoid introducing heavy third-party dependencies. Use pure TypeScript/JavaScript for the math engine and lightweight inline SVG/CSS (or whatever charting library is already installed in `package.json`) for visuals.
4. Keep all calculation logic decoupled from UI components inside a dedicated math module (`catchMath.ts` or `catchMath.js`) with unit tests or verification assertions covering the test vectors in Section 6.

---

## 2. User Playstyle & Default Configuration
Persist trainer defaults in `localStorage` (with a reset option) so the calculator opens immediately ready for active play:

| Setting | Default Value | Configurable Options |
| :--- | :--- | :--- |
| **Always Curveball** | `true` (`1.7×`) | Toggle (`1.0×` / `1.7×`) |
| **Type Medal Tier** | `Platinum` (`1.4×`) | None (`1.0×`), Bronze (`1.1×`), Silver (`1.2×`), Gold (`1.3×`), Platinum (`1.4×`), plus optional Dual-Type average |
| **Typical Throw Ring** | `Great` (`1.5×`) | Presets: Miss (`1.0×`), Nice (`1.15×`), Great (`1.5×`), Tight Great (`1.65×`), Mid-Excellent (`1.85×`), Tight Excellent (`1.95×`), or continuous slider (`1.0`–`2.0`) |
| **Protect Red Poké Balls (GO Plus+ Mode)** | `true` | Toggle. When `true`, visually flags Poké Ball rows as "Reserved for Plus+" and defaults manual-catch recommendations to Great Balls + Razz Berries before suggesting Ultra Balls |

---

## 3. Core Math Engine & Exact Constants

### 3.1 Base Catch Probability Formula
For any single throw:

```ts
// 1. Base unbuffed probability (MUST clamp to [0, 1] to prevent NaN on low-level spawns)
const p0 = Math.min(1, Math.max(0, bcr / (2 * cpm)));

// 2. Combined multiplier
const M =
  ballMultiplier *
  berryMultiplier *
  throwMultiplier *
  curveMultiplier *
  medalMultiplier *
  encounterMultiplier *
  adventureEffectMultiplier;

// 3. Final single-throw probability
const P = p0 >= 1 ? 1 : 1 - Math.pow(1 - p0, M);
```

- **Guaranteed Capture Bypass:** Master Ball, Shiny Raid/Max/Rocket bosses, and Giovanni Shadow encounters bypass the formula and return `1.0` (100% on any landing throw).
- **Dual-Type Medal Calculation:** `medalMultiplier = (type1Medal + type2Medal) / 2` (for single-type or uniform Platinum, simply `1.4`).
- **Continuous Throw Ring Ratio:** If using ring radius ratio $r \in (0, 1]$, `throwMultiplier = 2 - r`.
  - Nice: `1.0`–`1.3` (midpoint `1.15`)
  - Great: `1.3`–`1.7` (midpoint `1.50`)
  - Excellent: `1.7`–`2.0` (midpoint `1.85`)

### 3.2 Multiplier Constants

```ts
export const BALL_MULTIPLIERS = {
  poke: 1.0,
  great: 1.5,
  ultra: 2.0,
  premierBase: 1.0,     // Scales as 1.05^N in Raids (see Section 3.4)
  beast: 20.0,          // Ultra Beasts only
  safari: 32.1369,      // GO Safari Ball
  master: Infinity,     // Guaranteed catch
} as const;

export const BERRY_MULTIPLIERS = {
  none: 1.0,
  pinap: 1.0,           // 2.0x candy
  nanab: 1.0,
  razz: 1.5,
  silverPinap: 1.8,     // ~2.333x candy (floor/round per species base; use 2.333x for EV)
  goldenRazz: 2.5,
} as const;

export const CANDY_MULTIPLIERS = {
  none: 1.0,
  razz: 1.0,
  goldenRazz: 1.0,
  pinap: 2.0,
  silverPinap: 2.3333,
} as const;

export const MEDAL_MULTIPLIERS = {
  none: 1.0,
  bronze: 1.1,
  silver: 1.2,
  gold: 1.3,
  platinum: 1.4,
} as const;

export const CURVEBALL_MULTIPLIER = 1.7;

export const ENCOUNTER_MULTIPLIERS = {
  standard: 1.0,        // Wild / Raid
  research: 2.0,        // Field / Special / Timed Research
  eventBoost: 10.0,     // Special event raid boost (e.g., GO Fest)
} as const;

export const ADVENTURE_EFFECTS = {
  none: 1.0,
  freezeShock: 1.25,    // Black Kyurem
  iceBurn: 1.5,         // White Kyurem
} as const;
```

### 3.3 Exact CP Multiplier (CPM) Lookup Table (Levels 1–35)
Index `0` = Level 1, Index `34` = Level 35. Key encounter milestones: **Level 15** (Research = `0.51739395`), **Level 20** (Raid = `0.59740001`), **Level 25** (Weather-Boosted Raid = `0.667934`), **Level 30** (Max Non-Boosted Wild = `0.7317`), **Level 35** (Max Weather-Boosted Wild = `0.76156384`).

```ts
export const CPM_TABLE: readonly number[] = [
  0.094,      // L1
  0.16639787, // L2
  0.21573247, // L3
  0.25572005, // L4
  0.29024988, // L5
  0.3210876,  // L6
  0.34921268, // L7
  0.37523559, // L8
  0.39956728, // L9
  0.42250001, // L10
  0.44310755, // L11
  0.46279839, // L12
  0.48168495, // L13
  0.49985844, // L14
  0.51739395, // L15 (Research)
  0.53435433, // L16
  0.55079269, // L17
  0.56675452, // L18
  0.58227891, // L19
  0.59740001, // L20 (Standard Raid)
  0.61215729, // L21
  0.62656713, // L22
  0.64065295, // L23
  0.65443563, // L24
  0.667934,   // L25 (Weather-Boosted Raid)
  0.68116492, // L26
  0.69414365, // L27
  0.70688421, // L28
  0.71939909, // L29
  0.7317,     // L30 (Wild Cap)
  0.73776948, // L31
  0.74378943, // L32
  0.74976104, // L33
  0.75568551, // L34
  0.76156384, // L35 (Weather-Boosted Wild Cap)
];
```

### 3.4 Target Ring Color Mapping & Reverse-Solver
Pokémon GO computes the visible catch ring color using `Ball`, `Berry`, `Medal`, `Encounter`, and `AdventureEffect`—**excluding** `Curveball`, `Throw` ring size, and Raid `Premier Ball` scaling.

**Forward RGB mapping (`P_ring` in `[0, 1]`):**
```ts
export function probToRingRGB(pRing: number): { r: number; g: number; b: number } {
  const p = Math.min(1, Math.max(0, pRing));
  if (p <= 0.5) {
    return { r: 255, g: Math.round(510 * p), b: 0 };
  }
  return { r: Math.round(510 * (1 - p)), g: 255, b: 0 };
}
```
- `0.00` = Pure Red `rgb(255, 0, 0)`
- `0.25` = Orange `rgb(255, 128, 0)`
- `0.50` = Yellow `rgb(255, 255, 0)`
- `0.75` = Yellow-Green `rgb(128, 255, 0)`
- `1.00` = Pure Green `rgb(0, 255, 0)`

**Exact Reverse-Solver (from observed ring color to any target ball/berry/throw):**
Because `Medal`, `Encounter`, and `AdventureEffect` are present in both the observed ring and the actual throw, they cancel out algebraically:

```ts
export function solveFromRingColor(params: {
  observedRingProb: number; // 0..1 from color slider/preset
  observedBall: number;     // Ball currently held when viewing ring
  observedBerry: number;    // Berry active when viewing ring
  targetBall: number;       // Ball you plan to throw
  targetBerry: number;      // Berry you plan to feed
  curveMultiplier: number;  // 1.7 or 1.0
  throwMultiplier: number;  // 1.0..2.0
}): number {
  const {
    observedRingProb,
    observedBall,
    observedBerry,
    targetBall,
    targetBerry,
    curveMultiplier,
    throwMultiplier,
  } = params;

  if (observedRingProb >= 1) return 1;
  if (observedRingProb <= 0) return 0;

  const multiplierRatio =
    (targetBall * targetBerry * curveMultiplier * throwMultiplier) /
    (observedBall * observedBerry);

  return 1 - Math.pow(1 - observedRingProb, multiplierRatio);
}
```

### 3.5 Raid Premier Ball Scaling & Cumulative Strategy Math
In Raid bonus challenges, Premier Ball effectiveness scales geometrically with each ball thrown:

```ts
// throwIndex is 1-based (Throw 1 => N = 0 => 1.0x; Throw 9 => N = 8 => ~1.477x; Throw 15 => N = 14 => ~1.980x)
export function premierBallMultiplier(throwIndex: number): number {
  const N = Math.max(0, throwIndex - 1);
  return Math.pow(1.05, N);
}
```

Given a sequence of $T$ throws with assigned berries (`berrySchedule[0..T-1]`):
- Let $p_k$ be the single-throw catch probability on throw $k$ (using `premierBallMultiplier(k)` and `berrySchedule[k-1]`, or `0` if throw $k$ is simulated as an intentional miss).
- **Survival probability before throw $k$:** $S_{k-1} = \prod_{j=1}^{k-1} (1 - p_j)$ (with $S_0 = 1$).
- **Probability of catching specifically on throw $k$:** $c_k = S_{k-1} \times p_k$.
- **Cumulative catch probability through throw $k$:** $C_k = 1 - \prod_{j=1}^{k} (1 - p_j)$.
- **Expected throws used:** $E[\text{throws}] = \sum_{k=1}^{T} S_{k-1}$.
- **Expected berries consumed of type $b$:** $E[\text{berry}_b] = \sum_{k : \text{berry}_k = b} S_{k-1}$.
- **Expected candy multiplier (conditional on catching):**
  $$E[\text{candyMult} \mid \text{caught}] = \frac{\sum_{k=1}^{T} c_k \times \text{candyMult}(\text{berry}_k)}{C_T}$$

---

## 4. Feature Modules & UI Specification

Implement three clean sub-views (tabs or segmented control) inside the Catch Rate calculator:

### Mode A: Wild Ring Decoder & Resource Matrix (Default View)
Designed for quick decisions while staring at a wild spawn without looking up species BCR or level.

**Inputs:**
- **Visible Ring Color Picker:** Smooth color-gradient slider (`0%` deep red → `100%` bright green) rendered with the exact linear RGB gradient from `probToRingRGB`, plus quick-tap preset swatches:
  - Deep Red (`5%`), Red-Orange (`15%`), Orange (`25%`), Yellow (`50%`), Yellow-Green (`75%`).
- **Observed With:** Quick toggles for what the user is holding when reading the ring (default: `Great Ball` or `Poké Ball`, `No Berry`).
- **Throw Quality Override:** Quick segmented pills (`Miss 1.0×`, `Nice 1.15×`, `Great 1.5×`, `Excellent 1.85×`) inheriting the trainer default.

**Outputs:**
- **Resource Comparison Matrix:** Rows = Balls (`Poké`, `Great`, `Ultra`), Columns = Berries (`None / Pinap`, `Razz`, `Silver Pinap`, `Golden Razz`).
  - Each cell displays **Real Single-Throw Catch %**, **Expected Balls to Catch** (`1 / P`), and **3-Throw Cumulative %** (`1 - (1 - P)^3`).
  - **Smart Resource Callouts:**
    - Visually highlight the `Great Ball + Razz (2.25×)` cell whenever it outperforms `Ultra Ball + None (2.0×)` with a subtle badge (e.g., `"Beats bare Ultra"`).
    - When **GO Plus+ Mode** is enabled, subtly tag the `Poké Ball` row as `"Plus+ Reserve"` and highlight the lowest-cost Great/Ultra combo that clears a configurable confidence threshold (default `70%` single-throw or `90%` within 2 throws).

### Mode B: Raid Premier Ball Strategy Planner
Designed to optimize Pinap → Silver Pinap → Golden Razz transitions using the hidden $1.05^N$ Premier Ball ramp.

**Inputs:**
- **Boss Preset / BCR:** Quick presets:
  - Standard Tier 5 Legendary (`2%` BCR)
  - Tier 5 Mythical / Special (`6%` BCR)
  - Mega / Tier 3 (`5%`, `10%`, `20%` BCR)
  - Custom BCR input
- **Boss Level:** Toggle `Level 20 (Standard)` vs `Level 25 (Weather-Boosted)`.
- **Total Premier Balls:** Slider / numeric stepper (`6` to `24`, default `16`).
- **Adventure Effect:** Segmented control (`None 1.0×`, `Freeze Shock 1.25×`, `Ice Burn 1.5×`).
- **3-Phase Berry Strategy Controls:**
  - Phase 1: **Regular Pinap / No Berry** for throws `1` to `X`
  - Phase 2: **Silver Pinap** for throws `X+1` to `Y`
  - Phase 3: **Golden Razz** for remaining throws `Y+1` to `Total`
  - **Quick Strategy Presets:**
    - *Candy Conserver* (e.g., first ~40% Pinap → middle ~30% Silver Pinap → final 5 balls Golden Razz)
    - *Balanced Silver* (first ~35% Pinap → remaining balls split Silver Pinap / final 4 Golden Razz)
    - *Hundo Lockdown* (100% Golden Razz from Throw 1)
    - *Fodder-Miss Comparison Toggle* (Optional checkbox to simulate intentionally dropping Phase 1 balls—visually proves that total catch probability drops vs. landing Pinap throws while burning the same balls).

**Outputs:**
- **Summary KPI Cards:**
  - Total Catch Probability ($C_T$)
  - Expected Balls Used ($E[\text{throws}]$)
  - Expected Berries Spent (Pinaps / Silver Pinaps / Golden Razz)
  - Expected Candy Multiplier (if caught)
- **Throw-by-Throw Curve & Table:**
  - Compact table (collapsible on mobile) + lightweight SVG line chart plotting **Per-Throw %** and **Cumulative Catch %** across throws `1..T`.
  - Milestone annotations on **Throw 9** (`1.48× ≈ Great Ball`) and **Throw 15** (`1.98× ≈ Ultra Ball`).

### Mode C: Full Formula Sandbox (Species & Level Explorer)
For testing arbitrary Pokémon, Research rewards, or special event balls.

**Inputs:**
- BCR slider/presets (`0.3%` Galarian Bird, `2%` Legendary, `5%` Starter Final, `20%` Starter, `50%` Common).
- Level slider (`1`–`35`) displaying live `CPM` and `2 × CPM`.
- Ball selector (including `Beast Ball 20×` and `GO Safari Ball 32.14×`), Berry selector, Encounter Type (`Wild 1×`, `Research 2×`, `Event 10×`), Adventure Effect, Curveball, Throw Ring slider (`1.0`–`2.0`), and Medal tier.

**Outputs:**
- **Ring Reality Check Card:** Side-by-side comparison showing:
  1. Simulated game catch circle swatch + percentage the game *shows* (`P_ring`).
  2. True effective single-throw probability (`P_actual`) and total combined multiplier (`M`).
- **Factor Impact Breakdown:** Shows each active multiplier's contribution so the user can see what is doing the heavy lifting.

---

## 5. UX & Mobile Polish Guidelines
- Optimize for one-handed phone use (large tap targets for preset pills, sticky summary bar when scrolling matrices/tables).
- Format probabilities cleanly to 1 decimal place (e.g., `17.0%`, `99.9%`, or `100%` only when exact).
- Include a short, collapsible **"How the Math Works"** info drawer noting:
  - IVs do not enter the catch formula (only species BCR and level CPM).
  - Visible ring color includes Ball, Berry, Medals, Encounter, and Adventure Effects, but hides Curveball, Throw ring bonus, and Raid Premier Ball scaling.

---

## 6. Verification Test Vectors
Add automated tests (or a verification script) checking these exact values within `±0.001` (`±0.1%`):

1. **Level 20 Legendary, Throw 1 (Golden Razz + Curve + Mid-Excellent 1.85× + Platinum 1.4×):**
   - `bcr = 0.02`, `cpm = 0.59740001`, `M = 1.0 * 2.5 * 1.7 * 1.85 * 1.4 = 11.0075`
   - Expected `P ≈ 0.1696` (`17.0%`).
2. **Level 20 Legendary, Throw 15 ($N = 14$, Silver Pinap + Curve + 1.75× Throw + Platinum 1.4×):**
   - `premierMult = 1.05^14 ≈ 1.97993`, `M ≈ 14.8435`
   - Expected `P ≈ 0.2216` (`22.2%`).
3. **Ring-Color Reverse Solver (25% Orange Ring observed with Poké Ball + No Berry):**
   - Switching to `Great Ball (1.5×) + Razz (1.5×) + Curve (1.7×) + Great (1.5×)`:
     - Ratio = `5.7375` → Expected `P ≈ 0.8081` (`80.8%`).
   - Switching to `Ultra Ball (2.0×) + No Berry (1.0×) + Curve (1.7×) + Great (1.5×)`:
     - Ratio = `5.1000` → Expected `P ≈ 0.7694` (`76.9%`).
   - Confirms `Great + Razz > Bare Ultra`.
4. **Low-Level Clamping Edge Case (Level 1 Common, BCR = 50%):**
   - `bcr = 0.50`, `cpm = 0.094` → `bcr / (2 * cpm) = 2.6596` → must clamp `p0 = 1.0` and return `P = 1.0` (never `NaN`).
5. **RGB Ring Color Boundary Checks:**
   - `probToRingRGB(0.0)` → `{ r: 255, g: 0, b: 0 }`
   - `probToRingRGB(0.25)` → `{ r: 255, g: 128, b: 0 }`
   - `probToRingRGB(0.5)` → `{ r: 255, g: 255, b: 0 }`
   - `probToRingRGB(0.75)` → `{ r: 128, g: 255, b: 0 }`
   - `probToRingRGB(1.0)` → `{ r: 0, g: 255, b: 0 }`
6. **Fodder-Miss Sanity Check:**
   - On a 16-ball Level 20 Legendary raid, landing Pinap throws on balls 1–6 (then Silver Pinap 7–11, Golden Razz 12–16) MUST yield a strictly higher cumulative catch probability than intentionally missing balls 1–6 while keeping the same berry schedule on balls 7–16.

---

## 7. Deliverables Expected from Agent
1. Pure math module + passing verification tests for all 6 test vectors.
2. UI implementation for Modes A, B, and C integrated cleanly into the existing repo layout and styles.
3. Working production build verified locally (no broken relative asset paths for GitHub Pages subpath hosting).