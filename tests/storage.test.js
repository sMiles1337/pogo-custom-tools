import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackupEnvelope,
  computePayloadChecksum,
  getBackupStatus,
  inspectBackupData,
} from '../js/storage.js';

const MOCK_TOOLS = [
  { id: 'shadow-level', storageKey: 'pogo_shadow_tracker_data' },
  { id: 'catch-calc', storageKey: 'pogo_catch_calc_data' },
  { id: 'gift-planner', storageKey: 'pogo_gift_planner_data' },
];

test('buildBackupEnvelope produces v3 schema with accurate summary and deterministic checksum', () => {
  const tools = {
    'shadow-level': { xp: 88000000 },
    'catch-calc': { alwaysCurveball: true },
    'gift-planner': { friends: [{ name: 'A' }, { name: 'B' }] },
  };
  const env = buildBackupEnvelope({
    prefs: { theme: 'mystic', lastRoute: 'gift-planner', lastBackupAt: '2026-12-23T12:00:00.000Z' },
    tools,
    exportedAt: '2026-12-23T12:00:00.000Z',
  });

  assert.equal(env.schema, 'pogo-toolkit-v3');
  assert.equal(env.summary.friendCount, 2);
  assert.equal(env.summary.shadowLevelXP, 88000000);
  assert.equal(env.summary.hasCatchSettings, true);
  assert.deepEqual(env.summary.toolsIncluded, ['shadow-level', 'catch-calc', 'gift-planner']);
  assert.equal(env.checksum, computePayloadChecksum({ prefs: env.prefs, tools: env.tools }));
});

test('inspectBackupData validates v3, detects tampered checksum, and supports v2 and legacy formats', () => {
  const env = buildBackupEnvelope({
    prefs: { theme: 'shadow' },
    tools: {
      'gift-planner': { friends: [{ name: 'Trainer1' }] },
    },
    exportedAt: '2026-12-23T15:00:00.000Z',
  });

  const okV3 = inspectBackupData(env, MOCK_TOOLS);
  assert.equal(okV3.valid, true);
  assert.equal(okV3.format, 'v3');
  assert.equal(okV3.checksumValid, true);
  assert.equal(okV3.summary.friendCount, 1);
  assert.equal(okV3.warnings.length, 0);

  // Tamper with v3 payload without updating checksum
  const tampered = JSON.parse(JSON.stringify(env));
  tampered.tools['gift-planner'].friends.push({ name: 'Injected' });
  const badV3 = inspectBackupData(tampered, MOCK_TOOLS);
  assert.equal(badV3.valid, true);
  assert.equal(badV3.checksumValid, false);
  assert.ok(badV3.warnings.length > 0);

  // v2 compatibility
  const v2 = {
    schema: 'pogo-toolkit-v2',
    exportedAt: '2026-12-20T00:00:00.000Z',
    prefs: { theme: 'valor' },
    tools: { 'shadow-level': { xp: 90000000 } },
  };
  const okV2 = inspectBackupData(v2, MOCK_TOOLS);
  assert.equal(okV2.valid, true);
  assert.equal(okV2.format, 'v2');
  assert.equal(okV2.summary.shadowLevelXP, 90000000);

  // Legacy Shadow Level compatibility
  const legacy = { xp: 86000000, theme: 'shadow' };
  const okLegacy = inspectBackupData(legacy, MOCK_TOOLS);
  assert.equal(okLegacy.valid, true);
  assert.equal(okLegacy.format, 'legacy-shadow-level');

  // Reject invalid JSON structures
  assert.equal(inspectBackupData(null, MOCK_TOOLS).valid, false);
  assert.equal(inspectBackupData({ foo: 'bar' }, MOCK_TOOLS).valid, false);
});

test('getBackupStatus accurately reports empty, never backed up, fresh, and stale states', () => {
  const now = Date.parse('2026-12-23T18:00:00.000Z');

  const empty = getBackupStatus({ lastBackupAt: null, summary: { toolsIncluded: [] }, nowMs: now });
  assert.equal(empty.hasUserData, false);
  assert.equal(empty.isStale, false);

  const never = getBackupStatus({
    lastBackupAt: null,
    summary: { friendCount: 477, toolsIncluded: ['gift-planner'] },
    nowMs: now,
  });
  assert.equal(never.hasUserData, true);
  assert.equal(never.isStale, true);

  const fresh = getBackupStatus({
    lastBackupAt: '2026-12-23T10:00:00.000Z',
    summary: { friendCount: 477, toolsIncluded: ['gift-planner'] },
    nowMs: now,
  });
  assert.equal(fresh.isStale, false);
  assert.equal(fresh.daysSinceBackup, 0);
  assert.equal(fresh.label, 'Backed up today');

  const stale = getBackupStatus({
    lastBackupAt: '2026-12-10T10:00:00.000Z',
    summary: { friendCount: 477, toolsIncluded: ['gift-planner'] },
    nowMs: now,
  });
  assert.equal(stale.isStale, true);
  assert.equal(stale.daysSinceBackup, 13);
});
