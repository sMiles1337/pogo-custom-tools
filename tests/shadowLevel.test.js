import test from 'node:test';
import assert from 'node:assert/strict';
import { getLevelInfo, calculateDailyXP, SHADOW_THRESHOLD, MAX_LEVEL_XP } from '../tools/shadow-level/levelData.js';

test('Shadow Level 70 threshold exact boundary', () => {
  const info = getLevelInfo(SHADOW_THRESHOLD);
  assert.equal(info.currentLevel, 70);
  assert.equal(info.nextLevel, 71);
  assert.equal(info.remainingXP, 8000000);
  assert.equal(info.isShadowActive, true);
  assert.equal(info.isMaxLevel, false);
});

test('Shadow Level 80 max level cap', () => {
  const info = getLevelInfo(MAX_LEVEL_XP + 5000000);
  assert.equal(info.currentLevel, 80);
  assert.equal(info.nextLevel, 80);
  assert.equal(info.remainingXP, 0);
  assert.equal(info.progressPct, 100);
  assert.equal(info.isMaxLevel, true);
});

test('Standard tier below Shadow threshold', () => {
  const info = getLevelInfo(20000000);
  assert.equal(info.currentLevel, 40);
  assert.equal(info.isShadowActive, false);
});

test('Daily XP pace calculation', () => {
  const dayMs = 1000 * 60 * 60 * 24;
  const rate = calculateDailyXP([
    { time: 1000000, xp: 85853000 },
    { time: 1000000 + 4 * dayMs, xp: 89853000 },
  ]);
  assert.equal(rate, 1000000);
});
