import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToDateKey,
  advanceFriendshipPoints,
  applyAuditCardSave,
  applyBulkEdit,
  applyInlineEdit,
  applyInteraction,
  buildMissingDataQueue,
  buildSessionQueues,
  computeSnapshotDelta,
  createFriend,
  evaluateMissingData,
  evaluateTrimAudit,
  exportFriendsCsv,
  findAzIndex,
  findAzLetterIndex,
  getAlphabeticalFriends,
  getBaseHoldCap,
  getEffectiveCaps,
  hasBlueHaloToday,
  mergeImportedFriends,
  parseImportText,
  sentToday,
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
  assert.equal(parsed.records[1].holdingMyGift, false);
  assert.equal(sentToday(parsed.records[1], TODAY), true);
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

test('applyBulkEdit updates tier, role, halo, sentToday, holding, and IRL lock', () => {
  const f1 = createFriend({ name: 'One', tier: 0, role: 'both' }, TODAY);
  const f2 = createFriend({ name: 'Two', tier: 1, role: 'gift', holdingMyGift: true }, TODAY);
  const f3 = createFriend({ name: 'Three', tier: 4, role: 'both' }, TODAY);

  const r1 = applyBulkEdit([f1, f2, f3], [f1.id, f2.id], {
    tier: 3,
    role: 'raid',
    blueHaloToday: true,
    sentToday: true,
    holdingMyGift: false,
    addProtectTag: 'irl',
  }, TODAY);

  assert.equal(r1.updatedCount, 2);
  assert.equal(r1.friends[0].tier, 3);
  assert.equal(r1.friends[0].role, 'raid');
  assert.equal(hasBlueHaloToday(r1.friends[0], TODAY), true);
  assert.equal(sentToday(r1.friends[0], TODAY), true);
  assert.equal(r1.friends[1].holdingMyGift, false);
  assert.equal(r1.friends[1].protected, true);
  assert.deepEqual(r1.friends[1].protectTags, ['irl']);
  // Unselected friend untouched
  assert.equal(r1.friends[2].tier, 4);
  assert.equal(r1.friends[2].protected, false);
});

test('Imported PoGo CSV preserves metadata and auto-clears sent-today cycle tomorrow', () => {
  const sampleCsv = [
    'PGO_codename,userId,nianticId,displayName,games_list,Full Friendship Hearts,Points Until Next Level,Lucky,IRL Friend,Blue Halo For 12/22,Holding Gift (Cannot Receive From Me),Sent Gift (Available For Me to Open)',
    'sample_one,U:123,NianticOne,DisplayOne,PGO,1,1,FALSE,FALSE,FALSE,TRUE,FALSE',
    'sample_halo,U:456,NianticTwo,DisplayTwo,PGO,4,,FALSE,TRUE,TRUE,TRUE,FALSE',
  ].join('\n');

  const parsed = parseImportText(sampleCsv, { todayKey: TODAY });
  assert.equal(parsed.records.length, 2);

  const first = parsed.records[0];
  assert.equal(first.name, 'sample_one');
  assert.equal(first.tier, 1);
  assert.equal(first.daysToNext, 1);
  assert.equal(first.holdingMyGift, true);
  assert.equal(first.nianticId, 'NianticOne');
  assert.equal(first.displayName, 'DisplayOne');

  // Blue Halo + Holding on TODAY -> blocked today via sentToday, auto-clearable tomorrow!
  const haloRow = parsed.records[1];
  assert.equal(hasBlueHaloToday(haloRow, TODAY), true);
  assert.equal(sentToday(haloRow, TODAY), true);
  assert.equal(haloRow.holdingMyGift, false);
  assert.equal(haloRow.protected, true);
  assert.deepEqual(haloRow.protectTags, ['irl']);

  const todayQueues = buildSessionQueues({
    friends: [haloRow],
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 10,
  });
  assert.equal(todayQueues.sendQueue.length, 0);

  const tomorrowQueues = buildSessionQueues({
    friends: [haloRow],
    todayKey: TOMORROW,
    opensRemaining: 10,
    giftsOnHand: 10,
  });
  assert.equal(tomorrowQueues.sendQueue.length, 1);
  assert.equal(tomorrowQueues.sendQueue[0].friend.name, 'sample_halo');

  // CSV export preserves userId/nianticId/displayName/gamesList
  const csv = exportFriendsCsv([first, haloRow], TODAY);
  assert.ok(csv.includes('userId,nianticId,displayName,gamesList'));
  assert.ok(csv.includes('NianticOne'));
});

test('Send queue respects Math.min(giftsOnHand, sendsRemaining) and customSendCap', () => {
  const custom = getEffectiveCaps({ trainerLevel: 75, goPassActive: true, customSendCap: 50 });
  assert.equal(custom.dailySendCap, 50);

  const friends = Array.from({ length: 10 }, (_, i) =>
    createFriend({ name: `Friend${i}`, tier: 2, holdingMyGift: false }, TODAY)
  );

  // Holding 40 gifts in bag, but 0 sends left today -> 0 recommended, limited by dailyCap
  const maxedToday = buildSessionQueues({
    friends,
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 40,
    sendsRemaining: 0,
  });
  assert.equal(maxedToday.sendQueue.length, 0);
  assert.equal(maxedToday.effectiveSendLimit, 0);
  assert.equal(maxedToday.sendLimitedBy, 'dailyCap');

  // Holding 3 gifts in bag, 25 sends left today -> 3 recommended, limited by giftsOnHand
  const lowBag = buildSessionQueues({
    friends,
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 3,
    sendsRemaining: 25,
  });
  assert.equal(lowBag.sendQueue.length, 3);
  assert.equal(lowBag.effectiveSendLimit, 3);
  assert.equal(lowBag.sendLimitedBy, 'giftsOnHand');

  // Holding 40 gifts in bag, 4 sends left today -> 4 recommended, limited by dailyCap
  const lowCap = buildSessionQueues({
    friends,
    todayKey: TODAY,
    opensRemaining: 10,
    giftsOnHand: 40,
    sendsRemaining: 4,
  });
  assert.equal(lowCap.sendQueue.length, 4);
  assert.equal(lowCap.effectiveSendLimit, 4);
  assert.equal(lowCap.sendLimitedBy, 'dailyCap');
});

test('applyInlineEdit updates hearts, daysToNext, gift flags, blue halo, IRL lock, lucky, and raidOnly cleanly', () => {
  let f = createFriend(
    { name: 'InlineTester', tier: 5, remoteTradeReady: true, daysToNext: 19, protectTags: ['raid'] },
    TODAY
  );

  // Lowering tier from 5 to 3 clears remoteTradeReady
  f = applyInlineEdit(f, 'tier', 3, TODAY);
  assert.equal(f.tier, 3);
  assert.equal(f.remoteTradeReady, false);

  // Updating daysToNext & clearing it
  f = applyInlineEdit(f, 'daysToNext', '12', TODAY);
  assert.equal(f.daysToNext, 12);

  // Toggling blueHaloToday ON does NOT silently decrement daysToNext
  f = applyInlineEdit(f, 'blueHaloToday', true, TODAY);
  assert.equal(hasBlueHaloToday(f, TODAY), true);
  assert.equal(f.daysToNext, 12);

  f = applyInlineEdit(f, 'blueHaloToday', false, TODAY);
  assert.equal(hasBlueHaloToday(f, TODAY), false);

  // Clearing daysToNext to empty string -> null
  f = applyInlineEdit(f, 'daysToNext', '', TODAY);
  assert.equal(f.daysToNext, null);

  // Gift flags: pending, holding (tracks date), sentToday
  f = applyInlineEdit(f, 'hasGiftForMe', true, TODAY);
  assert.equal(f.hasGiftForMe, true);

  f = applyInlineEdit(f, 'holdingMyGift', true, TODAY);
  assert.equal(f.holdingMyGift, true);
  assert.equal(f.holdingMyGiftSince, TODAY);
  f = applyInlineEdit(f, 'holdingMyGift', false, TODAY);
  assert.equal(f.holdingMyGift, false);
  assert.equal(f.holdingMyGiftSince, null);

  f = applyInlineEdit(f, 'sentToday', true, TODAY);
  assert.equal(sentToday(f, TODAY), true);
  f = applyInlineEdit(f, 'sentToday', false, TODAY);
  assert.equal(sentToday(f, TODAY), false);

  // IRL lock adds 'irl' while preserving existing 'raid' tag, and removing 'irl' keeps 'raid'
  f = applyInlineEdit(f, 'irlLock', true, TODAY);
  assert.deepEqual(f.protectTags, ['raid', 'irl']);
  assert.equal(f.protected, true);
  f = applyInlineEdit(f, 'irlLock', false, TODAY);
  assert.deepEqual(f.protectTags, ['raid']);
  assert.equal(f.protected, true);

  // Lucky & Raid-Only toggles
  f = applyInlineEdit(f, 'lucky', true, TODAY);
  assert.equal(f.lucky, true);
  f = applyInlineEdit(f, 'raidOnly', true, TODAY);
  assert.equal(f.role, 'raid');
  f = applyInlineEdit(f, 'raidOnly', false, TODAY);
  assert.equal(f.role, 'both');
});

test('evaluateMissingData & buildMissingDataQueue prioritize core Gift/Trim fields and respect tierConfirmed', () => {
  // 1) Completely unset friend holding gift -> hearts (+40) + days (+30) + catch (+15) + login (+15) = 100
  const unsetHolding = createFriend({ name: 'Zed', tier: 0, tierConfirmed: false, holdingMyGift: true }, TODAY);
  // 2) Confirmed 0-heart New Friend with daysToNext=1, active today -> 0 missing fields!
  const confirmedNew = createFriend(
    { name: 'Amy', tier: 0, tierConfirmed: true, daysToNext: 1, lastInteractionDate: TODAY, displayName: 'Amy' },
    TODAY
  );
  // 3) Ultra friend with hearts confirmed, missing daysToNext only, active -> +30
  const missingDaysOnly = createFriend(
    { name: 'Ben', tier: 3, daysToNext: null, lastInteractionDate: TODAY, displayName: 'Ben' },
    TODAY
  );
  // 4) Complete Best friend with (?) hint only -> optional hint does not block completion
  const hintOnly = createFriend(
    { name: 'Mystery (?)', tier: 4, daysToNext: 50, lastInteractionDate: TODAY },
    TODAY
  );

  const e1 = evaluateMissingData(unsetHolding, TODAY);
  assert.equal(e1.hasMissing, true);
  assert.equal(e1.hasCoreMissing, true);
  assert.ok(e1.score >= 100);
  assert.deepEqual(e1.missingFields, ['tier', 'daysToNext', 'recentCatchStatus', 'scopelyLoginStatus']);

  const e2 = evaluateMissingData(confirmedNew, TODAY);
  assert.equal(e2.hasMissing, false);
  assert.equal(e2.score, 0);

  const e4 = evaluateMissingData(hintOnly, TODAY);
  assert.equal(e4.hasMissing, false);
  assert.ok(e4.hints.length > 0);

  const q = buildMissingDataQueue([confirmedNew, missingDaysOnly, unsetHolding, hintOnly], TODAY, []);
  assert.equal(q.totalMissing, 2);
  assert.equal(q.completeCount, 2);
  assert.deepEqual(
    q.queue.map((item) => item.friend.name),
    ['Zed', 'Ben']
  );

  // Skipping Zed leaves only Ben
  const qSkipped = buildMissingDataQueue([confirmedNew, missingDaysOnly, unsetHolding, hintOnly], TODAY, [unsetHolding.id]);
  assert.deepEqual(
    qSkipped.queue.map((item) => item.friend.name),
    ['Ben']
  );
});

test('Alphabetical audit sorting, resumable cursor recovery, Jump-to-Letter, and applyAuditCardSave', () => {
  const list = [
    createFriend({ name: 'charlie', tier: 2 }, TODAY),
    createFriend({ name: '00alpha', tier: 1 }, TODAY),
    createFriend({ name: 'Bravo', tier: 3 }, TODAY),
    createFriend({ name: 'zeta', tier: 4 }, TODAY),
  ];

  const sorted = getAlphabeticalFriends(list);
  assert.deepEqual(
    sorted.map((f) => f.name),
    ['00alpha', 'Bravo', 'charlie', 'zeta']
  );

  // Exact resume match
  assert.equal(findAzIndex(sorted, 'bravo'), 1);
  // Cursor name deleted -> lands on next alphabetical entry ('charlie')
  assert.equal(findAzIndex(sorted, 'bravo2'), 2);
  // Jump to letter '#' -> 00alpha, 'C' -> charlie, 'D' -> next available ('zeta')
  assert.equal(findAzLetterIndex(sorted, '#'), 0);
  assert.equal(findAzLetterIndex(sorted, 'C'), 2);
  assert.equal(findAzLetterIndex(sorted, 'D'), 3);

  // applyAuditCardSave stamps tierConfirmed, lastAuditedDate, renames, and saves snapshot
  const saved = applyAuditCardSave(
    sorted[0],
    {
      name: '00alphaRenamed',
      tier: 0,
      daysToNext: '1',
      hasGiftForMe: true,
      irlLock: true,
      recentCatchStatus: 'today',
      scopelyLoginStatus: 'recent',
      snapCaught: '5000',
      snapDistance: '120.5',
      snapBattles: '42',
      notes: 'Verified A-Z',
    },
    TODAY
  );

  assert.equal(saved.name, '00alphaRenamed');
  assert.equal(saved.tier, 0);
  assert.equal(saved.tierConfirmed, true);
  assert.equal(saved.daysToNext, 1);
  assert.equal(saved.hasGiftForMe, true);
  assert.equal(saved.protected, true);
  assert.deepEqual(saved.protectTags, ['irl']);
  assert.equal(saved.lastAuditedDate, TODAY);
  assert.equal(saved.snapshots.length, 1);
  assert.equal(saved.snapshots[0].caught, 5000);
  assert.equal(saved.checkHistory.length, 1);
});
