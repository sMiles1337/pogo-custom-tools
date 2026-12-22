import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToDateKey,
  advanceFriendshipPoints,
  applyInteraction,
  buildSessionQueues,
  computeSnapshotDelta,
  createFriend,
  evaluateTrimAudit,
  exportFriendsCsv,
  getBaseHoldCap,
  getEffectiveCaps,
  hasBlueHaloToday,
  mergeImportedFriends,
  parseImportText,
} from '../tools/gift-planner/giftLogic.js';

const TODAY = '2026-12-22';
const TOMORROW = addDaysToDateKey(TODAY, 1);

test('Late-2026 Trainer Level base gift holding caps', () => {
  assert.equal(getBaseHoldCap(1), 20);
  assert.equal(getBaseHoldCap(42), 20);
  assert.equal(getBaseHoldCap(43), 25);
  assert.equal(getBaseHoldCap(52), 25);
  assert.equal(getBaseHoldCap(53), 30);
  assert.equal(getBaseHoldCap(62), 30);
  assert.equal(getBaseHoldCap(63), 35);
  assert.equal(getBaseHoldCap(72), 35);
  assert.equal(getBaseHoldCap(73), 40);
  assert.equal(getBaseHoldCap(80), 40);
});

test('Effective caps combine Trainer Level, GO Pass bonuses, and custom overrides', () => {
  const withPass = getEffectiveCaps({
    trainerLevel: 75,
    goPassActive: true,
    goPassHoldBonus: 20,
    goPassOpenBonus: 10,
    goPassSendBonus: 25,
  });
  assert.equal(withPass.maxHold, 60);
  assert.equal(withPass.dailyOpenCap, 40);
  assert.equal(withPass.dailySendSoftCap, 125);

  const withoutPass = getEffectiveCaps({
    trainerLevel: 75,
    goPassActive: false,
    goPassHoldBonus: 20,
    goPassOpenBonus: 10,
  });
  assert.equal(withoutPass.maxHold, 40);
  assert.equal(withoutPass.dailyOpenCap, 30);

  const custom = getEffectiveCaps({
    trainerLevel: 75,
    goPassActive: true,
    goPassHoldBonus: 20,
    customHoldCap: 55,
    customOpenCap: 50,
  });
  assert.equal(custom.maxHold, 55);
  assert.equal(custom.dailyOpenCap, 50);
});

test('Blue halo excludes from Open queue but stays eligible in Send queue', () => {
  const haloFriend = createFriend(
    { name: 'HaloUser', tier: 3, lastInteractionDate: TODAY, holdingMyGift: false },
    TODAY
  );
  const holdingFriend = createFriend(
    { name: 'HoldingUser', tier: 3, holdingMyGift: true, holdingMyGiftSince: TODAY },
    TODAY
  );

  const queues = buildSessionQueues({
    friends: [haloFriend, holdingFriend],
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 10,
  });

  // HaloUser cannot be opened again today, HoldingUser can
  assert.deepEqual(
    queues.openQueue.map((q) => q.friend.name),
    ['HoldingUser']
  );
  // HaloUser CAN still receive a gift; HoldingUser CANNOT
  assert.deepEqual(
    queues.sendQueue.map((q) => q.friend.name),
    ['HaloUser']
  );
  assert.equal(queues.sendQueue[0].hasBlueHalo, true);
});

test('Opening a gift promotes friend to top of Send queue as Return Gift', () => {
  const waiting = createFriend(
    { name: 'OpenedMe', tier: 4, hasGiftForMe: true, holdingMyGift: false, lastInteractionDate: addDaysToDateKey(TODAY, -1) },
    TODAY
  );
  const stale = createFriend(
    { name: 'VeryStale', tier: 2, holdingMyGift: false, lastInteractionDate: addDaysToDateKey(TODAY, -40) },
    TODAY
  );

  const afterOpen = applyInteraction(waiting, 'open', TODAY);
  assert.equal(hasBlueHaloToday(afterOpen, TODAY), true);
  assert.equal(afterOpen.hasGiftForMe, false);

  const queues = buildSessionQueues({
    friends: [afterOpen, stale],
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 10,
  });

  assert.equal(queues.sendQueue[0].friend.name, 'OpenedMe');
  assert.equal(queues.sendQueue[0].isReturnGift, true);
  assert.equal(queues.returnGiftCount, 1);

  // Midnight rollover clears daily return-gift & blue-halo state while preserving holdingMyGift
  const afterSend = applyInteraction(afterOpen, 'send', TODAY);
  const nextDayQueues = buildSessionQueues({
    friends: [afterSend, stale],
    todayKey: TOMORROW,
    opensRemaining: 10,
    giftsOnHand: 10,
  });
  assert.deepEqual(
    nextDayQueues.sendQueue.map((q) => q.friend.name),
    ['VeryStale']
  );
  assert.equal(nextDayQueues.openQueue.some((q) => q.friend.name === 'OpenedMe'), true);
});

test('open_and_send removes friend from both queues today', () => {
  const f = createFriend({ name: 'BothWay', tier: 2, hasGiftForMe: true, daysToNext: 10 }, TODAY);
  const updated = applyInteraction(f, 'open_and_send', TODAY);
  assert.equal(updated.daysToNext, 9);
  assert.equal(updated.holdingMyGift, true);
  assert.equal(updated.hasGiftForMe, false);

  const queues = buildSessionQueues({
    friends: [updated],
    todayKey: TODAY,
    opensRemaining: 5,
    giftsOnHand: 5,
  });
  assert.equal(queues.openQueue.length, 0);
  assert.equal(queues.sendQueue.length, 0);
});

test('Ranking modes: evenRotation, catchUpLowest, closestMilestone', () => {
  const staleForeverTrade = createFriend(
    { name: 'ForeverReady', tier: 5, remoteTradeReady: true, lastInteractionDate: addDaysToDateKey(TODAY, -20) },
    TODAY
  );
  const activeGood = createFriend(
    { name: 'GoodLow', tier: 1, daysToNext: 3, lastInteractionDate: addDaysToDateKey(TODAY, -10) },
    TODAY
  );
  const nearUltra = createFriend(
    { name: 'NearBest', tier: 3, daysToNext: 1, lastInteractionDate: addDaysToDateKey(TODAY, -2) },
    TODAY
  );

  const catchUp = buildSessionQueues({
    friends: [staleForeverTrade, activeGood, nearUltra],
    todayKey: TODAY,
    opensRemaining: 3,
    giftsOnHand: 3,
    strategyMode: 'catchUpLowest',
  });
  assert.equal(catchUp.openQueue[0].friend.name, 'GoodLow');

  const closest = buildSessionQueues({
    friends: [staleForeverTrade, activeGood, nearUltra],
    todayKey: TODAY,
    opensRemaining: 3,
    giftsOnHand: 3,
    strategyMode: 'closestMilestone',
  });
  assert.equal(closest.openQueue[0].friend.name, 'NearBest');

  const rotation = buildSessionQueues({
    friends: [staleForeverTrade, activeGood, nearUltra],
    todayKey: TODAY,
    opensRemaining: 3,
    giftsOnHand: 3,
    strategyMode: 'evenRotation',
  });
  // Even though ForeverReady is quietest (20d vs 10d), remoteTradeReady deprioritizes it below GoodLow
  assert.equal(rotation.openQueue[0].friend.name, 'GoodLow');
});

test('Weekly Challenge points (+7 / +30) roll up tiers including Forever loops', () => {
  const f1 = createFriend({ name: 'Climber', tier: 1, daysToNext: 4 }, TODAY);
  const up1 = advanceFriendshipPoints(f1, 7);
  // Great span is 30-7 = 23 -> 4-7 = -3 + 23 = 20
  assert.equal(up1.tier, 2);
  assert.equal(up1.daysToNext, 20);

  const f5 = createFriend({ name: 'LoopFriend', tier: 5, daysToNext: 10 }, TODAY);
  const up5 = advanceFriendshipPoints(f5, 30);
  // Repeatable 90-point loop: 10 - 30 = -20 + 90 = 70
  assert.equal(up5.tier, 5);
  assert.equal(up5.daysToNext, 70);
});

test('Conservative 3-tier trim audit protects locks and requires confirmation for high tiers', () => {
  const protectedFriend = createFriend(
    { name: 'IRLBest', tier: 1, lastInteractionDate: addDaysToDateKey(TODAY, -90), protected: true, protectTags: ['irl'] },
    TODAY
  );
  const stalledGood = createFriend(
    { name: 'StalledGood', tier: 1, lastInteractionDate: addDaysToDateKey(TODAY, -35) },
    TODAY
  );
  const unconfirmedUltra = createFriend(
    { name: 'QuietUltra', tier: 3, lastInteractionDate: addDaysToDateKey(TODAY, -85) },
    TODAY
  );
  const confirmedDormantBest = createFriend(
    {
      name: 'DormantBest',
      tier: 4,
      lastInteractionDate: addDaysToDateKey(TODAY, -120),
      snapshots: [
        { date: addDaysToDateKey(TODAY, -20), caught: 10000, distance: 500, battles: 100 },
        { date: TODAY, caught: 10000, distance: 500, battles: 100 },
      ],
    },
    TODAY
  );
  const activeQuietBest = createFriend(
    {
      name: 'ActiveQuietBest',
      tier: 4,
      lastInteractionDate: addDaysToDateKey(TODAY, -60),
      snapshots: [
        { date: addDaysToDateKey(TODAY, -20), caught: 10000, distance: 500, battles: 100 },
        { date: TODAY, caught: 10050, distance: 512.5, battles: 101 },
      ],
    },
    TODAY
  );
  const repeatedCheckUltra = createFriend(
    {
      name: 'TwoPlusUltra',
      tier: 3,
      lastInteractionDate: addDaysToDateKey(TODAY, -80),
      checkHistory: [
        { date: addDaysToDateKey(TODAY, -10), recentCatchStatus: '2plus', scopelyLoginStatus: '2plus' },
        { date: TODAY, recentCatchStatus: '2plus', scopelyLoginStatus: '2plus' },
      ],
    },
    TODAY
  );

  const delta = computeSnapshotDelta(confirmedDormantBest.snapshots, 14);
  assert.equal(delta.isDormant, true);

  const audit = evaluateTrimAudit(
    [protectedFriend, stalledGood, unconfirmedUltra, confirmedDormantBest, activeQuietBest, repeatedCheckUltra],
    TODAY
  );

  const safeNames = audit.safeTrim.map((e) => e.friend.name).sort();
  const watchNames = audit.watchList.map((e) => e.friend.name);

  assert.deepEqual(safeNames, ['DormantBest', 'StalledGood', 'TwoPlusUltra']);
  assert.deepEqual(watchNames, ['QuietUltra']);
  assert.equal(audit.protectedCount, 1);
});

test('CSV import/export round-trip and plain list paste with deduplication', () => {
  const csv = [
    'name,tier,daysToNext,role,hasGiftForMe,holdingMyGift,blueHaloToday,caught,notes',
    'Alice,4,25,both,true,false,false,15000,"Local, Park"',
    'Bob,3,10,raid,false,true,true,,Raid only buddy',
  ].join('\n');

  const parsed = parseImportText(csv, { todayKey: TODAY });
  assert.equal(parsed.format, 'csv');
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].hasGiftForMe, true);
  assert.equal(parsed.records[0].notes, 'Local, Park');
  assert.equal(parsed.records[1].holdingMyGift, true);
  assert.equal(hasBlueHaloToday(parsed.records[1], TODAY), true);

  const exported = exportFriendsCsv(parsed.records, TODAY);
  const reparsed = parseImportText(exported, { todayKey: TODAY });
  assert.equal(reparsed.records.length, 2);
  assert.equal(reparsed.records[0].name, 'Alice');
  assert.equal(reparsed.records[0].notes, 'Local, Park');

  const plain = parseImportText('alice\nCharlie\nDana', { defaultTier: 2, defaultRole: 'gift', todayKey: TODAY });
  assert.equal(plain.format, 'list');
  assert.equal(plain.records.length, 3);
  assert.equal(plain.records[1].tier, 2);
  assert.equal(plain.records[1].role, 'gift');

  const merged = mergeImportedFriends(parsed.records, plain.records, { duplicateMode: 'skip' });
  assert.equal(merged.added, 2);
  assert.equal(merged.skipped, 1);
  assert.equal(merged.friends.length, 4);
});
