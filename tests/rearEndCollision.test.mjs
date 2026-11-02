import assert from 'node:assert/strict';
import test from 'node:test';
import { getRearEndPositionLimit, getRearEndImpact, isRearEndContact,
  getRearEndCorners, getRearEndBounds } from '../src/game/rearEndCollision.ts';
import { REAR_END_IMPACT, OPEN_WORLD_MOVEMENT_SCALE, PIXELS_PER_METER, KMH_PER_MPS } from '../src/game/balance/gameBalance.ts';

const car = (x, changes = {}) => ({ x, y: 320, length: 96, width: 42, angle: 0, ...changes });

test('rear contact leaves the bumpers together after both cars move', () => {
  assert.equal(getRearEndPositionLimit(car(0), car(160), car(200), car(220)), 124);
});

test('a fast player cannot cross the entire bot between frames', () => {
  assert.equal(getRearEndPositionLimit(car(0), car(1000), car(200), car(220)), 124);
});

test('adjacent cars and merely touching side edges do not block the player', () => {
  for (const y of [240, 278, 362, 400]) {
    assert.equal(getRearEndPositionLimit(car(0), car(1000), car(200, { y }), car(220, { y })), null);
  }
});

test('small visual overlaps at the side edges do not cause or maintain a collision', () => {
  for (const y of [280, 360]) {
    assert.equal(getRearEndPositionLimit(car(0), car(160), car(200, { y }), car(220, { y })), null);
    assert.equal(isRearEndContact(car(104), car(200, { y }), REAR_END_IMPACT.contactReleaseGap), false);
  }
});

test('overlap inside the narrowed body still causes and maintains a collision', () => {
  for (const y of [283, 357]) {
    assert.equal(getRearEndPositionLimit(car(0), car(160), car(200, { y }), car(220, { y })), 124);
    assert.equal(isRearEndContact(car(104), car(200, { y }), REAR_END_IMPACT.contactReleaseGap), true);
  }
});

test('the narrower width is applied before rotation', () => {
  assert.equal(getRearEndPositionLimit(car(0, { angle: 30 }), car(160, { angle: 30 }),
    car(200, { y: 380 }), car(220, { y: 380 })), null);
  assert.notEqual(getRearEndPositionLimit(car(0, { angle: 30 }), car(160, { angle: 30 }),
    car(200, { y: 379 }), car(220, { y: 379 })), null);
});

test('there is no collision before reaching the rear bumper or when falling behind', () => {
  assert.equal(getRearEndPositionLimit(car(0), car(100), car(200), car(220)), null);
  assert.equal(getRearEndPositionLimit(car(104), car(110), car(200), car(220)), null);
});

test('exact bumper contact and renewed pressure from the gas are detected', () => {
  assert.equal(getRearEndPositionLimit(car(0), car(124), car(200), car(220)), 124);
  assert.equal(getRearEndPositionLimit(car(104), car(130), car(200), car(220)), 124);
});

test('lateral alignment is checked at impact rather than at the end of the frame', () => {
  assert.equal(getRearEndPositionLimit(car(0, { y: 100 }), car(160, { y: 420 }), car(200), car(220)), 124);
  assert.equal(getRearEndPositionLimit(car(0, { y: 0 }), car(160), car(200), car(220)), null);
});

test('reverse movement, side overlap and a bot hitting from behind are excluded', () => {
  assert.equal(getRearEndPositionLimit(car(104), car(90), car(200), car(190)), null);
  assert.equal(getRearEndPositionLimit(car(150), car(180), car(200), car(220)), null);
  assert.equal(getRearEndPositionLimit(car(200), car(220), car(0), car(300)), null);
});

test('rotation and the length of a truck affect the contact position', () => {
  const rotated = car(160, { angle: 30 });
  const halfLength = (96 * Math.cos(Math.PI / 6) + 37.8 * Math.sin(Math.PI / 6)) / 2;
  const limit = getRearEndPositionLimit(car(0, { angle: 30 }), rotated, car(200), car(220));
  assert.ok(Math.abs(limit - (220 - 48 - halfLength)) < 1e-9);
  assert.equal(getRearEndPositionLimit(car(0), car(160), car(200, { length: 160 }), car(220, { length: 160 })), 92);
});

test('rounding at an existing contact does not allow penetration on the next frame', () => {
  assert.equal(getRearEndPositionLimit(car(104 + 1e-10), car(130), car(200), car(220)), 124);
});

test('contact can be released and made again', () => {
  assert.equal(getRearEndPositionLimit(car(104), car(110), car(200), car(220)), null);
  assert.equal(getRearEndPositionLimit(car(110), car(170), car(220), car(240)), 144);
});

test('impact boundaries include 10 in light and 60 in strong', () => {
  for (const speed of [0, 9.99, 10]) assert.equal(getRearEndImpact(speed, REAR_END_IMPACT), 'light');
  for (const speed of [10.01, 40, 59.99]) assert.equal(getRearEndImpact(speed, REAR_END_IMPACT), 'medium');
  for (const speed of [60, 60.01, 100]) assert.equal(getRearEndImpact(speed, REAR_END_IMPACT), 'strong');
});

test('converting world speeds back to km/h preserves the exact impact boundaries', () => {
  const worldSpeed = kmh => kmh / KMH_PER_MPS * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
  for (const [difference, expected] of [[10, 'light'], [10.01, 'medium'], [59.99, 'medium'], [60, 'strong']]) {
    const closingKmh = (worldSpeed(100 + difference) - worldSpeed(100))
      / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
    assert.equal(getRearEndImpact(closingKmh, REAR_END_IMPACT), expected);
  }
});

test('bumper contact stays active through small gaps without retriggering', () => {
  for (const x of [104, 103.5, 102]) {
    assert.equal(isRearEndContact(car(x), car(200), REAR_END_IMPACT.contactReleaseGap), true);
  }
  assert.equal(isRearEndContact(car(101.9), car(200), REAR_END_IMPACT.contactReleaseGap), false);
});

test('contact ends after changing lanes, passing the bot or reversing away', () => {
  assert.equal(isRearEndContact(car(104, { y: 240 }), car(200), REAR_END_IMPACT.contactReleaseGap), false);
  assert.equal(isRearEndContact(car(300), car(200), REAR_END_IMPACT.contactReleaseGap), false);
  assert.equal(isRearEndContact(car(90), car(200), REAR_END_IMPACT.contactReleaseGap), false);
});

test('rotating a hitbox preserves its length and narrowed width', () => {
  for (const angle of [-30, 0, 15, 30, 90]) {
    const corners = getRearEndCorners(car(100, { angle }));
    const edge = index => Math.hypot(corners[index + 1].x - corners[index].x,
      corners[index + 1].y - corners[index].y);
    assert.ok(Math.abs(edge(0) - 96) < 1e-9);
    assert.ok(Math.abs(edge(1) - 37.8) < 1e-9);
    assert.ok(Math.abs(corners.reduce((sum, point) => sum + point.x, 0) / 4 - 100) < 1e-9);
  }
});

test('empty corners of the outer bounds do not cause a lane-change impact', () => {
  const playerBefore = car(0, { y: 350, angle: 15 });
  const playerAfter = car(14.583333333333334, { y: 355, angle: 15 });
  const botBefore = car(101.79963960902822, { y: 400 });
  const botAfter = car(111.52186183125045, { y: 400 });
  assert.equal(getRearEndPositionLimit(playerBefore, playerAfter, botBefore, botAfter), null);
  const coarseLimit = getRearEndBounds(botAfter).rear
    - (getRearEndBounds(playerAfter).front - playerAfter.x);
  assert.equal(isRearEndContact({ ...playerAfter, x: coarseLimit }, botAfter, 2), false);
});

test('a real angled impact is resolved at the rotated bumper rather than the outer bounds', () => {
  const before = car(0, { y: 355, angle: 15 });
  const after = car(30, { y: 355, angle: 15 });
  const botBefore = car(101.8, { y: 400 });
  const botAfter = car(111.5, { y: 400 });
  const limit = getRearEndPositionLimit(before, after, botBefore, botAfter);
  // Передняя грань игрока касается заднего верхнего угла бота.
  const angle = Math.PI / 12;
  const expected = botAfter.x - 48 - (48 - (45 - 18.9) * Math.sin(angle)) / Math.cos(angle);
  assert.notEqual(limit, null);
  assert.ok(Math.abs(limit - expected) < 1e-9);
  assert.equal(isRearEndContact({ ...after, x: limit }, botAfter, 2), true);
});

test('a fast angled car cannot cross the bot between frames', () => {
  const before = car(0, { y: 355, angle: 15 });
  const after = car(1000, { y: 355, angle: 15 });
  const botBefore = car(200, { y: 400 });
  const botAfter = car(220, { y: 400 });
  const limit = getRearEndPositionLimit(before, after, botBefore, botAfter);
  assert.notEqual(limit, null);
  assert.ok(limit < botAfter.x);
  assert.equal(isRearEndContact({ ...after, x: limit }, botAfter, 2), true);
});

test('changing the angle does not turn an empty corner into a collision', () => {
  assert.equal(getRearEndPositionLimit(car(0, { y: 350, angle: 5 }),
    car(14.583333333333334, { y: 355, angle: 15 }),
    car(101.8, { y: 400 }), car(111.5, { y: 400 })), null);
});

test('a fast collision is detected while the angle changes during the frame', () => {
  const after = car(1000, { angle: 25 });
  const botAfter = car(220);
  const limit = getRearEndPositionLimit(car(0), after, car(200), botAfter);
  assert.notEqual(limit, null);
  assert.equal(isRearEndContact({ ...after, x: limit }, botAfter, 2), true);
});

test('both cars may turn during a rear impact', () => {
  const after = car(160, { y: 340, angle: 25 });
  const botAfter = car(220, { y: 350, angle: -15 });
  const limit = getRearEndPositionLimit(car(0), after, car(200, { y: 350 }), botAfter);
  assert.notEqual(limit, null);
  assert.equal(isRearEndContact({ ...after, x: limit }, botAfter, 2), true);
});

test('turning into the rear bumper at an existing small gap is detected', () => {
  const after = car(102, { angle: 15 });
  const limit = getRearEndPositionLimit(car(102), after, car(200), car(200));
  assert.notEqual(limit, null);
  assert.ok(limit < 102);
  assert.equal(isRearEndContact({ ...after, x: limit }, car(200), 2), true);
});
