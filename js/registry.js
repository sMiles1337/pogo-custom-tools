// Central Tool Registry for PoGo Toolkit
// To add a new tool:
// 1. Create tools/<id>/index.js exporting { mount(container, ctx), unmount?(), getBackupData?(), restoreBackupData?(data), resetData?() }
// 2. Append one metadata entry to TOOLS below and include its files in sw.js ASSETS_TO_CACHE.

export const TOOLS = [
  {
    id: 'shadow-level',
    route: 'shadow-level',
    name: 'Shadow Level Tracker',
    shortName: 'Shadow Level',
    icon: '🔮',
    category: 'Progression',
    summary: 'Track your true level past research gates, daily XP pace, and event grind targets.',
    storageKey: 'pogo_shadow_tracker_data',
    accent: 'linear-gradient(135deg, #a855f7, #ec4899)',
    load: () => import('../tools/shadow-level/index.js'),
  },
  {
    id: 'catch-calc',
    route: 'catch-calc',
    name: 'Catch Rate & Raid Planner',
    shortName: 'Catch Calc',
    icon: '🎯',
    category: 'Encounters & Raids',
    summary: 'Decode wild catch rings, optimize GO Plus+ ball usage, and plan Raid Premier Ball berry transitions.',
    storageKey: 'pogo_catch_calc_data',
    accent: 'linear-gradient(135deg, #10b981, #06b6d4)',
    load: () => import('../tools/catch-calc/index.js'),
  },
  {
    id: 'gift-planner',
    route: 'gift-planner',
    name: 'Friend & Gift Planner',
    shortName: 'Gift Planner',
    icon: '🎁',
    category: 'Social & Gifts',
    summary: 'Plan ad-hoc bulk gift opens & sends, track raid & blue-halo activity, and safely audit inactive friends.',
    storageKey: 'pogo_gift_planner_data',
    accent: 'linear-gradient(135deg, #f59e0b, #f43f5e)',
    load: () => import('../tools/gift-planner/index.js'),
  },
];

export function getToolByRoute(route) {
  return TOOLS.find((t) => t.route === route) || null;
}
