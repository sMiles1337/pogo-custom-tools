# Project Handoff Document: Pokémon GO Shadow Level Tracker (PWA)

---

## 1. Executive Summary & Intent

### Context

In Pokémon GO, player leveling above higher tiers requires both massive cumulative experience points (XP) and specific Level-Up Research tasks. When a player satisfies the XP requirement but is blocked by uncompleted tasks, excess XP continues to accumulate silently in their lifetime total.

A player's **"Shadow Level"** represents the actual level they have earned based solely on their total cumulative lifetime XP, regardless of research task gates.

### Project Objective

Build a lightweight, privacy-first, offline-capable **Progressive Web App (PWA)** that calculates a user's current Shadow Level, calculates their exact percentage progress toward the next level, and breaks down the remaining XP needed for Levels 71 through 80.

---

## 2. Architectural & Scope Decisions

* **Deployment Strategy:** GitHub Pages (Option 2).
* Serves over free HTTPS, unlocking full PWA installation capabilities ("Add to Home Screen" on iOS and Android).
* Requires zero server infrastructure or maintenance costs.


* **Data Storage & Sync Strategy:** 100% Client-Side (`localStorage`).
* All user XP data is stored strictly in the local browser cache.
* **Privacy & Public Safety:** Because there is no backend database, authentication, or shared state, the app can be made completely public without needing user isolation or account management. Anyone visiting the URL gets their own isolated tracker.


* **Offline First:** A Service Worker caches core static assets so the app opens instantly and works fully offline.

---

## 3. Technical Requirements & Key Features

### 1. User Interface (UI) Components

* **Lifetime XP Input:**
* Numeric input field pre-populated or restored from `localStorage`.
* Quick-add action buttons (`+100K`, `+500K`, `+1M`, `+5M`) for easy manual updates after grinding.


* **Summary Header & Progress Visualizer:**
* Display calculated **Current Shadow Level**.
* Display **Next Level Target**.
* Dynamic visual progress bar showing percentage completion through the current tier.


* **Level Progression Table (Levels 71–80):**
* **Level:** Target level number.
* **Cumulative XP Required:** Hardcoded lifetime threshold.
* **Status Badge:** `Reached` (Done), `In Progress` (Active), or `Locked`.
* **Remaining XP:** Calculated difference between total lifetime XP and target threshold.



### 2. PWA & Mobile Optimization

* Responsive single-column dark-mode design optimized for mobile viewports (`max-width: 500px` container).
* Web App Manifest (`manifest.json`) configured for `standalone` display mode, custom theme colors (`#0f172a`), and app launch icons.
* Service Worker (`sw.js`) handling cache registration and fetch interception.

---

## 4. Hardcoded Level Data Model

The calculations must rely on these exact cumulative lifetime XP thresholds:

| Level | Level XP Required | Cumulative Lifetime XP Threshold |
| --- | --- | --- |
| **Level 70** | — | 85,853,000 XP |
| **Level 71** | 8,000,000 XP | 93,853,000 XP |
| **Level 72** | 8,750,000 XP | 102,603,000 XP |
| **Level 73** | 9,500,000 XP | 112,103,000 XP |
| **Level 74** | 10,250,000 XP | 122,353,000 XP |
| **Level 75** | 11,000,000 XP | 133,353,000 XP |
| **Level 76** | 12,000,000 XP | 145,353,000 XP |
| **Level 77** | 13,000,000 XP | 158,353,000 XP |
| **Level 78** | 14,000,000 XP | 172,353,000 XP |
| **Level 79** | 15,000,000 XP | 187,353,000 XP |
| **Level 80** | 16,000,000 XP | 203,353,000 XP |

---

## 5. File Structure for Execution

The project requires 4 core assets in the repository root:

```text
pogo-xp-tracker/
├── index.html       # Primary application markup, CSS styles, and calculation logic
├── manifest.json    # PWA configuration for home screen installation
├── sw.js            # Service worker script for offline asset caching
├── icon-192.png     # 192x192 PNG app icon
└── icon-512.png     # 512x512 PNG app icon

```

---

## 6. Next Steps for Antigravity Agent

1. Generate or refine the production-ready code for `index.html`, `manifest.json`, and `sw.js`.
2. Generate asset placeholders or SVG/Canvas scripts for `icon-192.png` and `icon-512.png`.
3. Provide step-by-step Git commands to push the repository to GitHub and publish via GitHub Pages.