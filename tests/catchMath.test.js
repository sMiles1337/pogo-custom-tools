import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_MULTIPLIERS,
  BERRY_MULTIPLIERS,
  CURVEBALL_MULTIPLIER,
  MEDAL_MULTIPLIERS,
  calcSingleThrowProb,
  getMedalMultiplier,
  premierBallMultiplier,
  probToRingRGB,
  solveFromRingColor,
  simulateRaidStrategy,
  buildRaidSchedule,
} from '../tools/catch-calc/catchMath.js';

function assertClose(actual, expected, tol = 0.001, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

test('Vector 1: Level 20 Legendary, Throw 1 (Golden Razz + Curve + Mid-Excellent 1.85x + Platinum 1.4x)', () => {
  const { M, P } = calcSingleThrowProb({
    bcr: 0.02,
    level: 20,
    ballMultiplier: premierBallMultiplier(1),
    berryMultiplier: BERRY_MULTIPLIERS.goldenRazz,
    throwMultiplier: 1.85,
    curveMultiplier: CURVEBALL_MULTIPLIER,
    medalMultiplier: MEDAL_MULTIPLIERS.platinum,
  });

  assertClose(M, 11.0075, 0.0001, 'Combined multiplier M');
  assertClose(P, 0.1696, 0.001, 'Throw 1 probability P');
});

test('Vector 2: Level 20 Legendary, Throw 15 (N=14, Silver Pinap + Curve + 1.75x + Platinum 1.4x)', () => {
  const prem = premierBallMultiplier(15);
  assertClose(prem, 1.97993, 0.0001, 'Premier Ball Throw 15 multiplier');

  const { M, P } = calcSingleThrowProb({
    bcr: 0.02,
    level: 20,
    ballMultiplier: prem,
    berryMultiplier: BERRY_MULTIPLIERS.silverPinap,
    throwMultiplier: 1.75,
    curveMultiplier: CURVEBALL_MULTIPLIER,
    medalMultiplier: MEDAL_MULTIPLIERS.platinum,
  });

  assertClose(M, 14.8435, 0.001, 'Combined multiplier M');
  assertClose(P, 0.2216, 0.001, 'Throw 15 probability P');
});

test('Vector 3: Ring-Color Reverse Solver (25% Orange Ring observed with Poké Ball + No Berry)', () => {
  const pGreatRazz = solveFromRingColor({
    observedRingProb: 0.25,
    observedBall: BALL_MULTIPLIERS.poke,
    observedBerry: BERRY_MULTIPLIERS.none,
    targetBall: BALL_MULTIPLIERS.great,
    targetBerry: BERRY_MULTIPLIERS.razz,
    curveMultiplier: CURVEBALL_MULTIPLIER,
    throwMultiplier: 1.5,
  });

  const pUltraBare = solveFromRingColor({
    observedRingProb: 0.25,
    observedBall: BALL_MULTIPLIERS.poke,
    observedBerry: BERRY_MULTIPLIERS.none,
    targetBall: BALL_MULTIPLIERS.ultra,
    targetBerry: BERRY_MULTIPLIERS.none,
    curveMultiplier: CURVEBALL_MULTIPLIER,
    throwMultiplier: 1.5,
  });

  assertClose(pGreatRazz, 0.8081, 0.001, 'Great + Razz probability');
  assertClose(pUltraBare, 0.7694, 0.001, 'Bare Ultra probability');
  assert.ok(pGreatRazz > pUltraBare, 'Great + Razz must beat Bare Ultra');
});

test('Vector 4: Low-Level Clamping Edge Case (Level 1 Common, BCR = 50%)', () => {
  const { p0, P } = calcSingleThrowProb({
    bcr: 0.50,
    level: 1,
    ballMultiplier: BALL_MULTIPLIERS.poke,
    berryMultiplier: BERRY_MULTIPLIERS.none,
    throwMultiplier: 1.0,
    curveMultiplier: 1.0,
    medalMultiplier: 1.0,
  });

  assert.equal(p0, 1.0);
  assert.equal(P, 1.0);
  assert.ok(!Number.isNaN(P));
});

test('Vector 5: RGB Ring Color Boundary Checks', () => {
  assert.deepEqual(probToRingRGB(0.0), { r: 255, g: 0, b: 0 });
  assert.deepEqual(probToRingRGB(0.25), { r: 255, g: 128, b: 0 });
  assert.deepEqual(probToRingRGB(0.5), { r: 255, g: 255, b: 0 });
  assert.deepEqual(probToRingRGB(0.75), { r: 128, g: 255, b: 0 });
  assert.deepEqual(probToRingRGB(1.0), { r: 0, g: 255, b: 0 });
});

test('Vector 6: Fodder-Miss Sanity Check (16-ball L20 Legendary Raid)', () => {
  const schedule = buildRaidSchedule({ totalBalls: 16, phase1End: 6, phase2End: 11 });

  const landed = simulateRaidStrategy({
    bcr: 0.02,
    level: 20,
    berrySchedule: schedule,
    throwMultiplier: 1.85,
  });

  const missed = simulateRaidStrategy({
    bcr: 0.02,
    level: 20,
    berrySchedule: schedule,
    missedThrows: new Set([1, 2, 3, 4, 5, 6]),
    throwMultiplier: 1.85,
  });

  assert.ok(
    landed.totalCatchProb > missed.totalCatchProb,
    `Landed (${landed.totalCatchProb}) must strictly exceed Fodder-Miss (${missed.totalCatchProb})`
  );
  assert.ok(landed.expectedBerries.pinap > 0);
  assert.equal(missed.rows[0].singleProb, 0);
});

test('Guaranteed capture bypass & dual-type medal averaging', () => {
  const master = calcSingleThrowProb({
    bcr: 0.003,
    level: 35,
    ballMultiplier: BALL_MULTIPLIERS.master,
  });
  assert.equal(master.P, 1.0);

  const shinyRaid = calcSingleThrowProb({
    bcr: 0.02,
    level: 20,
    guaranteed: true,
  });
  assert.equal(shinyRaid.P, 1.0);

  assertClose(getMedalMultiplier('platinum', 'gold'), 1.35, 0.0001, 'Dual-type Plat+Gold avg');
  assertClose(getMedalMultiplier('platinum', null), 1.4, 0.0001, 'Single-type Plat');
});
