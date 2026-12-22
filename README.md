# PoGo Toolkit

An offline-first, privacy-preserving suite of Pokémon GO calculators built with zero-build Vanilla ES Modules and hosted directly on GitHub Pages.

## Included Tools

1. **Shadow Level Tracker (`#/shadow-level`)** — Tracks true trainer level beyond Level 70–80 research gates, daily XP pace, event multipliers, and grinding equivalents.
2. **Catch Rate & Raid Planner (`#/catch-calc`)** — Includes:
   - **Mode A (Wild Ring Decoder):** Reverse-solves visible ring colors into a 3×4 Ball × Berry probability matrix with GO Plus+ red-ball protection.
   - **Mode B (Raid Premier Ball Planner):** Models the `1.05^N` Premier Ball ramp across 3-phase Pinap → Silver Pinap → Golden Razz schedules, complete with SVG curves and Fodder-Miss comparison.
   - **Mode C (Formula Sandbox):** Explores any species BCR, Level `1–35` CPM, special balls (Beast, GO Safari, Master), and ring reality checks.
3. **Friend & Gift Planner (`#/gift-planner`)** — Plans ad-hoc bulk gift opens & sends (blue-halo aware with `↩ Return Gift` prioritization), supports late-2026 Level 80 / GO Pass caps & Forever Friends, imports CSV/text lists, and runs a conservative 3-tier inactive friend audit (`Needs Check → Watch List → Safe Trim`).

## Local Development & Tests

Run the automated math verification suite (Node 20+):

```bash
npm test
# or: node --test tests/*.test.js
```

To preview locally (ES modules require an HTTP server):

```bash
npx serve .
```

## How to Add a New Tool

1. Create a folder under `tools/<your-tool>/index.js` exporting `mount(container, ctx)` (and optionally `unmount()`).
2. Add one metadata entry to `TOOLS` in `js/registry.js` with your `id`, `route`, `name`, `storageKey`, and lazy `load: () => import('../tools/<your-tool>/index.js')`.
3. Add any new `.js` / `.css` paths to `ASSETS_TO_CACHE` in `sw.js` and bump `CACHE_NAME` so offline PWA users receive the update.
