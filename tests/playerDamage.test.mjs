import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test, { beforeEach } from 'node:test';
import * as balance from '../src/game/balance/gameBalance.ts';
import * as collision from '../src/game/rearEndCollision.ts';

// Выполняем настоящую игровую логику без браузера; заменяем только Phaser и спрайты.
function loadLogic(file, expression, dependencies) {
  const source = stripTypeScriptTypes(fs.readFileSync(new URL(`../src/game/${file}`, import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\s*/gm, '').replace(/^export /gm, ''), { mode: 'transform' });
  return new Function(...Object.keys(dependencies), `${source};return ${expression};`)(...Object.values(dependencies));
}

const Phaser = { Scene: class {}, Scenes: { Events: { SHUTDOWN: 'shutdown' } },
  GameObjects: { Events: { DESTROY: 'destroy' } },
  Input: { Keyboard: { JustDown(key) {
    const pressed = key?.justDown ?? false;
    if (key) key.justDown = false;
    return pressed;
  }, KeyCodes: { A: 65, Z: 90, F: 70, P: 80, ESC: 27, R: 82, G: 71 } } }, Math: {
  Clamp: (value, min, max) => Math.max(min, Math.min(max, value)), Between: min => min,
  FloatBetween: (min, max) => (min + max) / 2,
  DegToRad: degrees => degrees * Math.PI / 180,
} };
const Engine = loadLogic('Engine.ts', 'Engine', balance);
const Brakes = loadLogic('Brakes.ts', 'Brakes', balance);
const LaneChange = loadLogic('LaneChange.ts', 'LaneChange', { ...balance, Phaser });
const profiles = loadLogic('balance/playerCarBalance.ts', '({ PLAYER_CARS, STARTER_CAR_IDS })', {
  starterNissanUrl: '', challengerUrl: '', freeHatchbackUrl: 'free.png', budgetSedanUrl: 'sedan.png', budgetCoupeUrl: 'coupe.png',
});
const progress = loadLogic('playerProgress.ts', '({ playerProgress, selectStarterCar, repairSelectedCar, repairCar, selectOwnedCar })', {
  ...balance, ...profiles,
});
const { playerProgress } = progress;
const coast = loadLogic('carMovement.ts', 'coast', balance);
const PlayerCar = loadLogic('PlayerCar.ts', 'PlayerCar', {
  ...balance, ...profiles, Phaser, Engine, coast, playerProgress,
  createCarSprite: (scene, x, y) => ({ scene, x, y, angle: 0, depth: 2, originX: 0.5, originY: 0.5,
    displayWidth: 96, displayHeight: 42,
    setAngle(angle) { this.angle = angle; return this; },
    setOrigin(x, y) { this.originX = x; this.originY = y; return this; },
    destroy() { this.scene = undefined; this.onDestroy?.(); },
    once(_event, callback) { this.onDestroy = callback; return this; } }),
  setCarSprite: () => {},
});
const getCarFrontX = loadLogic('OpenWorldRace.ts', 'getCarFrontX', {});
const isRaceAlignmentReady = loadLogic('OpenWorldRace.ts', 'isRaceAlignmentReady', {
  ...balance, SETTINGS: balance.OPEN_WORLD_RACE_PREPARATION,
});
const OpenWorldRace = loadLogic('OpenWorldRace.ts', 'OpenWorldRace', {
  ...balance, SETTINGS: balance.OPEN_WORLD_RACE_PREPARATION, RULES: balance.OPEN_WORLD_RACE_RULES,
});
const Dashboard = loadLogic('Dashboard.ts', 'Dashboard', { ...balance, Phaser });
const TRAFFIC_CAR_PROFILES = loadLogic('balance/trafficCarBalance.ts', 'TRAFFIC_CAR_PROFILES', {
  PLAYER_CARS: profiles.PLAYER_CARS,
});
const CutInResponse = loadLogic('CutInResponse.ts', 'CutInResponse', balance);
const TrafficCar = loadLogic('TrafficCar.ts', 'TrafficCar', {
  ...balance, Phaser, PlayerCar, Brakes, LaneChange, TRAFFIC_CAR_PROFILES, coast, CutInResponse,
  getCarSize: () => ({ width: 96, height: 42 }),
});
beforeEach(() => {
  playerProgress.money = 0;
  playerProgress.tutorialRewardClaimed = false;
  playerProgress.tutorialCompleted = false;
  playerProgress.recoveryCar = null;
  playerProgress.freeDriveHintPending = false;
  playerProgress.selectedCar = 'starter-nissan';
  playerProgress.ownedCars = { 'starter-nissan': 'healthy' };
});
const OpenWorldScene = loadLogic('OpenWorldScene.ts', 'OpenWorldScene', {
  ...balance, ...collision, ...profiles, ...progress, Phaser, getCarFrontX, isRaceAlignmentReady, TrafficCar, OpenWorldRace,
  PlayerCar, Brakes, LaneChange, Dashboard: class { update() {} setRpmHighlighted() {} },
  getCarSize: () => ({ width: 96, height: 42 }),
});
const speed = kmh => kmh / balance.KMH_PER_MPS * balance.PIXELS_PER_METER;
const kmh = car => car.currentSpeed / balance.PIXELS_PER_METER * balance.KMH_PER_MPS;

function createPlayer(id = 'starter-nissan') {
  // Для проверок физики создаём заведомо исправную машину. Проверки прогресса используют конструктор напрямую.
  playerProgress.selectedCar = id;
  playerProgress.ownedCars[id] = 'healthy';
  return new PlayerCar({}, 0, 320, new Brakes(), balance.OPEN_WORLD_MOVEMENT_SCALE);
}

function observeSmoke(car) {
  const graphics = {
    draws: [], alpha: 0, created: 0, destroyed: false,
    setDepth(value) { this.depth = value; return this; },
    clear() { this.draws = []; return this; },
    fillStyle(_color, alpha) { this.alpha = alpha; return this; },
    fillCircle(x, y, radius) { this.draws.push({ x, y, radius, alpha: this.alpha }); return this; },
    destroy() { this.destroyed = true; },
  };
  car.body.scene.add = { graphics() { graphics.created++; return graphics; } };
  return graphics;
}

test('a fresh player has the normal maximum speed and no collision damage', () => {
  const car = createPlayer();
  assert.equal(car.hasCollisionDamage, false);
  assert.equal(car.maximumForwardSpeed, speed(200));
});

test('starter cars reach their limits and each paid upgrade accelerates faster at different frame rates', () => {
  const ids = ['starter-free-hatchback', 'starter-budget-sedan', 'starter-budget-coupe'];
  for (const fps of [15, 60]) {
    const accelerationTimes = [];
    for (const id of ids) {
      const car = createPlayer(id);
      const profile = profiles.PLAYER_CARS[id];
      const launchRpm = (profile.launch.minRpm + profile.launch.maxRpm) / 2;
      car.updateWaiting((launchRpm - car.currentRpm) / profile.engine.revRise, true);
      assert.equal(car.isGoodLaunchRpm, true);
      car.shiftGear(true, false);
      let timeTo100;
      for (let frame = 0; frame < fps * 120; frame++) {
        car.update(1 / fps, true, false, car.shouldShiftUp, false);
        assert.ok(kmh(car) <= profile.maxKmh + 1e-7, `${id} exceeded its limit at ${fps} FPS`);
        if (timeTo100 === undefined && kmh(car) >= 100) timeTo100 = (frame + 1) / fps;
      }
      assert.ok(timeTo100 > 0 && timeTo100 < 40, `${id} failed to accelerate at ${fps} FPS`);
      assert.ok(Math.abs(kmh(car) - profile.maxKmh) < 1e-7, `${id} did not reach its limit`);
      accelerationTimes.push(timeTo100);
    }
    assert.ok(accelerationTimes[0] > accelerationTimes[1]);
    assert.ok(accelerationTimes[1] > accelerationTimes[2]);
  }
});

test('damage applies 75 percent of each model maximum without an instant speed drop', () => {
  for (const [id, initial, maximum] of [['starter-nissan', 190, 150], ['dodge-challenger', 250, 198]]) {
    const car = createPlayer(id);
    car.startDriving(speed(initial));
    car.applyCollisionDamage();
    assert.equal(car.hasCollisionDamage, true);
    assert.ok(Math.abs(car.maximumForwardSpeed - speed(maximum)) < 1e-9);
    assert.ok(Math.abs(kmh(car) - initial) < 1e-9);
  }
});

test('repeated damage does not stack', () => {
  const car = createPlayer();
  car.applyCollisionDamage();
  const firstLimit = car.maximumForwardSpeed;
  for (let hit = 0; hit < 5; hit++) car.applyCollisionDamage();
  assert.equal(car.maximumForwardSpeed, firstLimit);
  assert.ok(Math.abs(kmh({ currentSpeed: firstLimit }) - 150) < 1e-9);
});

test('holding gas above the damaged maximum still reduces speed smoothly', () => {
  const car = createPlayer();
  car.startDriving(speed(170));
  car.applyCollisionDamage();
  for (let frame = 0; frame < 60; frame++) car.update(1 / 60, true, false, false, false);
  assert.ok(Math.abs(kmh(car) - 160) < 1e-8);
});

test('gas cannot exceed the damaged maximum after acceleration from below it', () => {
  const car = createPlayer();
  car.startDriving(speed(149));
  car.applyCollisionDamage();
  for (let frame = 0; frame < 1200; frame++) {
    car.update(1 / 60, true, false, car.shouldShiftUp, car.shouldShiftDown);
    assert.ok(kmh(car) <= 150 + 1e-8);
  }
  assert.ok(kmh(car) > 149);
});

test('braking can slow the player faster than the damage does', () => {
  const healthy = createPlayer();
  const damaged = createPlayer();
  for (const car of [healthy, damaged]) car.startDriving(speed(190));
  damaged.applyCollisionDamage();
  for (const car of [healthy, damaged]) car.update(1, false, true, false, false);
  assert.equal(damaged.currentSpeed, healthy.currentSpeed);
  assert.ok(kmh(damaged) < 180);
});

test('damage does not change reverse speed after completing a shift', () => {
  const healthy = createPlayer();
  const damaged = createPlayer();
  damaged.applyCollisionDamage();
  for (const car of [healthy, damaged]) {
    car.shiftGear(false, true);
    car.advanceShift(1);
    assert.equal(car.isShifting, false);
    car.update(1, true, false, false, false);
    assert.equal(car.isShifting, false);
    assert.ok(car.currentSpeed < 0);
  }
  assert.equal(damaged.currentSpeed, healthy.currentSpeed);
});

test('a new player instance restores the broken car without repairing it or charging money', () => {
  const previous = createPlayer();
  playerProgress.money = 500;
  previous.applyCollisionDamage();
  previous.breakEngine();
  previous.applyCollisionDamage();
  assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
  const next = new PlayerCar({}, 0, 320, new Brakes(), balance.OPEN_WORLD_MOVEMENT_SCALE);
  assert.equal(next.hasCollisionDamage, false);
  assert.equal(next.isEngineBroken, true);
  assert.equal(next.maximumForwardSpeed, 0);
  next.update(1, true, false, true, false);
  assert.equal(next.currentSpeed, 0);
  assert.equal(next.isShifting, false);
  assert.equal(playerProgress.money, 500);
});

test('medium damage survives creating another instance with the same speed and shift penalties', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    const previous = createPlayer(id);
    previous.applyCollisionDamage();
    const next = new PlayerCar({}, 0, 320, new Brakes(), balance.OPEN_WORLD_MOVEMENT_SCALE);
    assert.equal(next.hasCollisionDamage, true);
    assert.equal(next.isEngineBroken, false);
    assert.equal(next.maximumForwardSpeed, previous.maximumForwardSpeed);
    next.shiftGear(true, false);
    const shiftSeconds = profiles.PLAYER_CARS[id].shiftSeconds * balance.COLLISION_DAMAGE.shiftDurationMultiplier;
    next.advanceShift(shiftSeconds - 1e-6);
    assert.equal(next.isShifting, true);
    next.advanceShift(2e-6);
    assert.equal(next.isShifting, false);
    assert.equal(playerProgress.ownedCars[id], 'damaged');
  }
});

test('switching owned cars restores each condition and clears the previous car smoke', () => {
  const car = createPlayer();
  playerProgress.ownedCars['starter-budget-sedan'] = 'healthy';
  const smoke = observeSmoke(car);
  car.breakEngine();
  car.updateEngineSmoke(0.5);
  assert.ok(car.smokePuffs.length > 0);
  car.changeCar('starter-budget-sedan');
  assert.equal(playerProgress.selectedCar, 'starter-budget-sedan');
  assert.equal(car.isEngineBroken, false);
  assert.equal(car.hasCollisionDamage, false);
  assert.equal(car.smokePuffs.length, 0);
  assert.equal(smoke.draws.length, 0);
  assert.equal(car.maximumForwardSpeed, speed(165));
  car.applyCollisionDamage();
  car.changeCar('starter-nissan');
  assert.equal(car.isEngineBroken, true);
  assert.equal(playerProgress.ownedCars['starter-budget-sedan'], 'damaged');
  car.changeCar('starter-budget-sedan');
  assert.equal(car.hasCollisionDamage, true);
  assert.equal(car.isEngineBroken, false);
  assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
});

test('switching to an unowned car is rejected without changing the current car or money', () => {
  const car = createPlayer();
  const saved = structuredClone(playerProgress);
  assert.throws(() => car.changeCar('starter-budget-coupe'), /ещё не принадлежит/);
  assert.deepEqual(playerProgress, saved);
  assert.equal(car.maximumForwardSpeed, speed(200));
});

test('traffic damage never changes the selected car, ownership, money or player damage', () => {
  const player = createPlayer();
  const saved = structuredClone(playerProgress);
  const npc = new PlayerCar({}, 100, 320, undefined, 1, 'traffic-sedan-black');
  npc.applyCollisionDamage();
  npc.breakEngine();
  assert.deepEqual(playerProgress, saved);
  assert.equal(player.isEngineBroken, false);
  assert.equal(player.hasCollisionDamage, false);
});

test('damage makes upshifts and downshifts 1.5 times longer for both player models', () => {
  for (const id of ['starter-nissan', 'dodge-challenger']) {
    const normalSeconds = profiles.PLAYER_CARS[id].shiftSeconds;
    for (const damaged of [false, true]) {
      const car = createPlayer(id);
      car.startDriving(speed(100));
      if (damaged) car.applyCollisionDamage();
      for (const [up, down] of [[true, false], [false, true]]) {
        const expectedSeconds = normalSeconds * (damaged ? 1.5 : 1);
        car.shiftGear(up, down);
        car.advanceShift(expectedSeconds - 1e-6);
        assert.equal(car.isShifting, true);
        const gear = car.currentGear;
        car.shiftGear(up, down);
        assert.equal(car.currentGear, gear);
        car.advanceShift(2e-6);
        assert.equal(car.isShifting, false);
      }
    }
  }
});

test('repeated damage does not further extend the shift time', () => {
  const car = createPlayer();
  for (let hit = 0; hit < 5; hit++) car.applyCollisionDamage();
  car.shiftGear(true, false);
  car.advanceShift(0.3);
  assert.equal(car.isShifting, true);
  car.advanceShift(0.15 + 1e-6);
  assert.equal(car.isShifting, false);
});

test('the player cannot accelerate until a damaged shift finishes', () => {
  const car = createPlayer();
  car.applyCollisionDamage();
  car.update(0.44, true, false, true, false);
  assert.equal(car.isShifting, true);
  assert.equal(car.currentSpeed, 0);
  car.update(0.02, true, false, false, false);
  assert.equal(car.isShifting, false);
  assert.ok(car.currentSpeed > 0);
});

test('medium impacts damage the engine and strong impacts break it', () => {
  for (const [closingKmh, damaged] of [[10, false], [10.01, true], [59.99, true], [60, false]]) {
    const scene = new OpenWorldScene();
    scene.player = createPlayer();
    scene.cameras = { main: { shake() {} } };
    scene.startCollisionShake = () => {};
    scene.playCollisionEffect({}, closingKmh);
    assert.equal(scene.player.hasCollisionDamage, damaged);
    assert.equal(scene.player.isEngineBroken, closingKmh >= 60);
  }
});

test('damage is shown alongside race messages and breakdown takes priority', () => {
  const scene = new OpenWorldScene();
  scene.launchTutorial = 'done';
  scene.player = createPlayer();
  scene.player.applyCollisionDamage();
  scene.race = { message: 'Тестовый заезд' };
  scene.cameras = { main: { scrollX: 0 } };
  scene.tileWidth = 100;
  scene.dashboard = { update() {}, setRpmHighlighted() {} };
  scene.raceMessage = {
    text: '', visible: false,
    setText(value) { this.text = value; return this; },
    setVisible(value) { this.visible = value; return this; },
  };
  scene.updateView();
  assert.equal(scene.raceMessage.visible, true);
  assert.match(scene.raceMessage.text, /Тестовый заезд/);
  assert.match(scene.raceMessage.text, /150 км\/ч/);
  assert.match(scene.raceMessage.text, /переключения замедлены/);
  scene.player.startDriving(speed(90));
  scene.player.breakEngine();
  scene.updateView();
  assert.match(scene.raceMessage.text, /Машина останавливается/);
  assert.doesNotMatch(scene.raceMessage.text, /Тестовый заезд|переключения/);
  scene.player.update(10, true, false, false, false);
  scene.updateView();
  assert.match(scene.raceMessage.text, /Машина сломана.*Нужен ремонт.*Esc/);
});

test('breaking the engine cancels a shift without instantly stopping the car', () => {
  const car = createPlayer();
  car.startDriving(speed(90));
  car.shiftGear(true, false);
  assert.equal(car.isShifting, true);
  car.breakEngine();
  assert.equal(car.isEngineBroken, true);
  assert.equal(car.isShifting, false);
  assert.equal(car.currentSpeed, speed(90));
  assert.equal(car.maximumForwardSpeed, 0);
  const gear = car.currentGear;
  car.shiftGear(true, false);
  car.shiftGear(false, true);
  car.update(1, true, false, true, true);
  assert.equal(car.currentGear, gear);
  assert.ok(Math.abs(kmh(car) - 75) < 1e-9);
});

test('a broken engine stops at the same distance at different frame rates', () => {
  for (const fps of [1, 15, 60, 120]) {
    const car = createPlayer();
    car.startDriving(speed(90));
    car.breakEngine();
    for (let frame = 0; frame < fps * 7; frame++) car.update(1 / fps, true, false, true, false);
    assert.equal(car.currentSpeed, 0);
    assert.ok(Math.abs(car.body.x - 1575) < 1e-6);
    const stoppedX = car.body.x;
    car.setBoost(2, 2);
    car.startDriving(speed(100));
    car.launch(speed(100));
    car.update(1, true, false, false, true);
    assert.equal(car.currentSpeed, 0);
    assert.equal(car.body.x, stoppedX);
  }
});

test('brakes still work with gas held after a breakdown', () => {
  const coasting = createPlayer();
  const braking = createPlayer();
  for (const car of [coasting, braking]) {
    car.startDriving(speed(90));
    car.breakEngine();
  }
  coasting.update(1, true, false, false, false);
  braking.update(1, true, true, false, false);
  assert.ok(braking.currentSpeed < coasting.currentSpeed);
  assert.ok(braking.body.x < coasting.body.x);
});

test('breakdown overrides medium damage and later damage cannot restore the engine', () => {
  const car = createPlayer();
  car.startDriving(speed(160));
  car.applyCollisionDamage();
  car.breakEngine();
  car.applyCollisionDamage();
  car.update(1, true, false, false, false);
  assert.ok(Math.abs(kmh(car) - 145) < 1e-9);
  assert.equal(car.isEngineBroken, true);
});

test('lane changing stays available while rolling but cannot prevent a full stop', () => {
  const car = createPlayer();
  const lanes = new LaneChange(car, balance.GAME_VIEW_HEIGHT);
  car.startDriving(speed(20));
  car.breakEngine();
  assert.equal(lanes.tryStart(1), true);
  lanes.update(2, true, false, true, false);
  assert.equal(car.currentSpeed, 0);
  assert.equal(lanes.lane, 2);
  assert.equal(lanes.tryStart(-1), false);
});

test('a broken engine cannot start another race challenge', () => {
  const scene = new OpenWorldScene();
  scene.player = createPlayer();
  scene.player.breakEngine();
  scene.challenge = {};
  scene.updateChallenge(1);
  assert.equal(scene.challenge, null);
});

test('a broken engine stops exhaust flashes and ignores free revving', () => {
  const car = createPlayer();
  car.updateWaiting(2, true);
  assert.ok(car.currentRpm > balance.CAR_EXHAUST.randomMinRpm);
  let hidden = false;
  car.exhaustFlame = { clear() { return this; }, setVisible(value) { hidden = !value; return this; } };
  car.breakEngine();
  car.updateExhaust(1);
  assert.equal(hidden, true);
  car.updateWaiting(10, true);
  assert.equal(car.currentRpm, profiles.PLAYER_CARS['starter-nissan'].engine.idleRpm);
});

test('hood smoke allocates graphics only after an engine breakdown', () => {
  const car = createPlayer();
  const graphics = observeSmoke(car);
  car.updateEngineSmoke(1);
  car.applyCollisionDamage();
  car.updateEngineSmoke(1);
  assert.equal(graphics.created, 0);
  car.breakEngine();
  car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
  assert.equal(graphics.created, 1);
  assert.equal(graphics.depth, car.body.depth + 2);
  assert.equal(car.smokePuffs.length, 1);
});

test('each model emits smoke from three hood seams and the outlets follow position and rotation', () => {
  for (const id of ['starter-nissan', 'dodge-challenger']) {
    const car = createPlayer(id);
    observeSmoke(car);
    car.breakEngine();
    const outlets = profiles.PLAYER_CARS[id].hoodSmokeOutlets;
    assert.equal(outlets.length, 3);
    for (let index = 0; index < 3; index++) {
      car.body.x = 100 * index;
      car.body.y = 320 + index * 10;
      car.body.angle = [0, 90, -90][index];
      car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
      const puff = car.smokePuffs.at(-1);
      const localX = outlets[index].xRatio * car.body.displayWidth;
      const localY = outlets[index].yRatio * car.body.displayHeight;
      const offset = [[localX, localY], [-localY, localX], [localY, -localX]][index];
      assert.ok(Math.abs(puff.x - car.body.x - offset[0]) < 1e-9);
      assert.ok(Math.abs(puff.y - car.body.y - offset[1]) < 1e-9);
      assert.ok(outlets[index].xRatio > 0.4 || Math.abs(outlets[index].yRatio) >= 0.3);
    }
  }
});

test('smoke puffs expand and fade without changing car physics', () => {
  const car = createPlayer();
  const graphics = observeSmoke(car);
  car.startDriving(speed(90));
  car.breakEngine();
  car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
  const initial = graphics.draws[0];
  const position = [car.body.x, car.body.y, car.body.angle, car.currentSpeed];
  car.updateEngineSmoke(0.2);
  assert.ok(graphics.draws[0].radius > initial.radius);
  assert.ok(graphics.draws[0].alpha < initial.alpha);
  assert.deepEqual([car.body.x, car.body.y, car.body.angle, car.currentSpeed], position);
});

test('smoke continues after stopping, expires old puffs and stays within the particle budget', () => {
  const car = createPlayer();
  const graphics = observeSmoke(car);
  car.startDriving(speed(90));
  car.breakEngine();
  car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
  const previous = car.smokePuffs[0];
  car.update(10, true, false, false, false);
  assert.equal(car.currentSpeed, 0);
  for (let frame = 0; frame < 60; frame++) {
    car.updateEngineSmoke(frame === 0 ? 10 : 1 / 15);
    assert.ok(car.smokePuffs.length <= balance.HOOD_SMOKE.maxParticles);
    assert.ok(graphics.draws.length <= balance.HOOD_SMOKE.maxParticles * balance.HOOD_SMOKE.softLayers);
  }
  assert.ok(car.smokePuffs.length > 0);
  assert.equal(car.smokePuffs.includes(previous), false);
  assert.equal(graphics.created, 1);
});

test('the scene freezes smoke on pause and resumes it with the world', () => {
  withRaceResultDialog(() => {
    const car = createPlayer();
    observeSmoke(car);
    car.breakEngine();
    car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
    const before = JSON.stringify(car.smokePuffs);
    const scene = new OpenWorldScene();
    scene.player = car;
    scene.isPaused = true;
    scene.updateWorld = seconds => car.updateEngineSmoke(seconds);
    scene.updateView = () => {};
    scene.update(0, 1000);
    assert.equal(JSON.stringify(car.smokePuffs), before);
    scene.isPaused = false;
    scene.update(0, 35);
    assert.notEqual(JSON.stringify(car.smokePuffs), before);
  }, 6);
});

test('destroying the car cleans up its smoke graphics and puffs', () => {
  const car = createPlayer();
  const graphics = observeSmoke(car);
  car.breakEngine();
  car.updateEngineSmoke(balance.HOOD_SMOKE.emitEverySeconds);
  car.body.onDestroy();
  assert.equal(graphics.destroyed, true);
  assert.equal(car.smokePuffs.length, 0);
  assert.equal(car.hoodSmoke, undefined);
});

test('R restarts the trip during driving and pause without advancing the old world', () => {
  for (const paused of [false, true]) {
    const scene = new OpenWorldScene();
    let restarts = 0;
    let worldUpdates = 0;
    scene.scene = { restart() { restarts++; } };
    scene.restartKey = { justDown: true };
    scene.isPaused = paused;
    scene.updateWorld = () => { worldUpdates++; };
    scene.updateView = () => {};
    scene.update(0, 1000);
    assert.equal(restarts, 1);
    assert.equal(worldUpdates, 0);
    scene.update(0, 1000);
    assert.equal(restarts, 1);
    assert.equal(worldUpdates, paused ? 0 : 1);
  }
});

test('R in the wager dialog does not restart now or after the dialog closes', () => {
  const scene = new OpenWorldScene();
  scene.scene = { restart() { assert.fail('unexpected restart'); } };
  scene.restartKey = { justDown: true };
  scene.wagerOverlay = {};
  let worldUpdates = 0;
  scene.updateWorld = () => { worldUpdates++; };
  scene.updateView = () => {};
  scene.update(0, 1000);
  assert.equal(worldUpdates, 0);
  scene.wagerOverlay = null;
  scene.update(0, 1000);
  assert.equal(worldUpdates, 1);
});

test('Esc takes priority over R when both are pressed', () => {
  const scene = new OpenWorldScene();
  let destination;
  scene.scene = {
    start(name) { destination = name; },
    restart() { assert.fail('unexpected restart'); },
  };
  scene.menuKey = { justDown: true };
  scene.restartKey = { justDown: true };
  scene.update(0, 1000);
  assert.equal(destination, 'MenuScene');
});

test('closing the wager dialog resets pending restart input', () => {
  const scene = new OpenWorldScene();
  let closed = false;
  let removed = false;
  scene.wagerOverlay = { close() { closed = true; }, remove() { removed = true; } };
  scene.restartKey = { justDown: true, reset() { this.justDown = false; } };
  scene.closeWagerDialog();
  assert.equal(closed && removed, true);
  assert.equal(scene.wagerOverlay, null);
  assert.equal(scene.restartKey.justDown, false);
});

test('shutdown cleanup restores shaken sprites and clears old contacts', () => {
  const scene = new OpenWorldScene();
  const body = { scene: {}, angle: 15, displayWidth: 96, displayHeight: 42,
    originX: 0.5, originY: 0.5,
    setOrigin(x, y) { this.originX = x; this.originY = y; } };
  scene.startCollisionShake(body, { seconds: 0.3, amplitude: 2.5 });
  scene.updateCollisionShakes(0.01);
  assert.notEqual(body.originY, 0.5);
  scene.rearEndContacts.add(body);
  // К моменту SHUTDOWN Phaser уже может уничтожить часть машин.
  scene.startCollisionShake({ scene: undefined }, { seconds: 0.3, amplitude: 2.5 });
  scene.clearCollisionEffects();
  assert.deepEqual([body.originX, body.originY], [0.5, 0.5]);
  assert.equal(scene.collisionShakes.size, 0);
  assert.equal(scene.rearEndContacts.size, 0);
  scene.clearCollisionEffects();
});

function createTutorialScene(id = 'starter-nissan') {
  const scene = new OpenWorldScene();
  scene.player = createPlayer(id);
  scene.add = { graphics: createGraphicsStub };
  scene.player.body.scene = scene;
  scene.player.updateExhaust = () => {};
  scene.laneChange = new LaneChange(scene.player, balance.GAME_VIEW_HEIGHT);
  scene.cursors = Object.fromEntries(['up', 'down', 'left', 'right'].map(key => [key, { isDown: false }]));
  scene.cameras = { main: { scrollX: 100, shake() {}, shakeEffect: { reset() {} },
    setZoom(value) { this.zoom = value; return this; } } };
  scene.updateCamera = () => {};
  scene.pauseOverlay = { setVisible() {} };
  scene.tileWidth = 100;
  scene.dashboard = { update() {}, setRpmHighlighted(value) { this.highlighted = value; } };
  scene.controlsHint = { setVisible(value) { this.visible = value; } };
  scene.balanceText = {
    text: '', style: { color: '#ffffff' }, colorChanges: 0,
    setText(value) { this.text = value; return this; },
    setColor(value) { this.style.color = value; this.colorChanges++; return this; },
  };
  scene.raceMessage = {
    setText(value) { this.text = value; return this; },
    setVisible(value) { this.visible = value; return this; },
  };
  return scene;
}

test('random zoom stays within one percent, keeps HUD size, freezes on pause and returns after stopping', () => {
  const random = Phaser.Math.FloatBetween;
  try {
    for (const fps of [15, 60, 120]) {
      const scene = createTutorialScene();
      scene.updateCamera = OpenWorldScene.prototype.updateCamera;
      scene.player.startDriving(speed(100));
      scene.hud = { setScale(value) { this.scale = value; } };
      const advance = seconds => {
        for (let frame = 0; frame < seconds * fps; frame++) {
          scene.updateCamera(1 / fps);
          assert.ok(scene.cameraZoom >= 0.99 && scene.cameraZoom <= 1.01);
          assert.ok(Math.abs(scene.cameras.main.zoom * scene.hud.scale - balance.GAME_RENDER_SCALE) < 1e-12);
          assert.ok(Math.abs(scene.cameras.main.scrollY + balance.GAME_VIEW_HEIGHT / scene.cameraZoom / 2
            - balance.GAME_VIEW_HEIGHT / 2) < 1e-9);
        }
      };
      Phaser.Math.FloatBetween = (_min, max) => max;
      advance(3);
      assert.ok(scene.cameraZoom > 1);
      const paused = [scene.cameraZoom, scene.cameraZoomRemaining];
      scene.isPaused = true;
      scene.update(0, 1000);
      assert.deepEqual([scene.cameraZoom, scene.cameraZoomRemaining], paused);
      scene.isPaused = false;
      Phaser.Math.FloatBetween = min => min;
      scene.cameraZoomRemaining = 0;
      advance(3);
      assert.ok(scene.cameraZoom < 1);
      assert.ok(scene.viewWidth > balance.GAME_VIEW_WIDTH);
      scene.player.startDriving(0);
      advance(6);
      assert.ok(Math.abs(scene.cameraZoom - 1) < 0.00001);
    }
  } finally {
    Phaser.Math.FloatBetween = random;
  }
});

function createGraphicsStub() {
  return {
    rectangles: [],
    lines: [],
    setDepth(value) { this.depth = value; return this; },
    clear() { this.rectangles = []; this.lines = []; return this; },
    fillStyle(color) { this.color = color; return this; },
    fillRect(x, y, width, height) { this.rectangles.push({ x, y, width, height, color: this.color }); return this; },
    lineStyle(_width, color) { this.lineColor = color; return this; },
    lineBetween(x1, y1, x2, y2) { this.lines.push({ x1, y1, x2, y2, color: this.lineColor }); return this; },
    strokeRect() { return this; }, fillCircle() { return this; },
    setPosition() { return this; }, setAngle() { return this; }, setVisible(value) { this.visible = value; return this; },
    destroy() { this.destroyed = true; },
  };
}

test('the tutorial starts in neutral and blocks steering, reverse, lights and traffic', () => {
  const scene = createTutorialScene();
  scene.shiftUpKey = { justDown: true };
  scene.shiftDownKey = { justDown: true };
  scene.markerLightsKey = { justDown: true };
  scene.cursors.left.isDown = scene.cursors.down.isDown = true;
  scene.updateTrafficSpawning = () => assert.fail('traffic during the tutorial');
  scene.updateChallenge = () => assert.fail('race challenge during the tutorial');
  const position = [scene.player.body.x, scene.player.body.y];
  scene.update(0, 1000);
  assert.equal(scene.player.currentGear, 'N');
  assert.equal(scene.player.currentSpeed, 0);
  assert.equal(scene.player.areMarkerLightsEnabled, false);
  assert.deepEqual([scene.player.body.x, scene.player.body.y], position);
  assert.equal(scene.traffic.length, 0);
  assert.equal(scene.dashboard.highlighted, true);
  assert.equal(scene.controlsHint.visible, false);
  assert.match(scene.raceMessage.text, /Зажми ↑/);
});

test('pressing gas immediately shows the second hint and an early A press is not carried over', () => {
  const scene = createTutorialScene();
  scene.cursors.up.isDown = true;
  scene.shiftUpKey = { justDown: true };
  const position = scene.player.body.x;
  scene.update(0, 1);
  assert.ok(scene.player.currentRpm < scene.player.rpmZone.minRpm);
  assert.equal(scene.raceMessage.text, 'Держи обороты в зелёной зоне.');
  scene.update(0, 499);
  assert.equal(scene.launchTutorial, 'firstGear');
  assert.equal(scene.player.currentGear, 'N');
  assert.match(scene.raceMessage.text, /Держи обороты в зелёной зоне/);
  scene.shiftUpKey.justDown = true;
  scene.update(0, 0);
  assert.equal(scene.player.currentGear, 'N');
  scene.update(0, 100);
  assert.equal(scene.player.currentGear, 'N');
  assert.equal(scene.player.body.x, position);
  assert.equal(scene.raceMessage.text, 'Удерживай стрелку в зеленой зоне и нажми A, чтобы включить первую передачу.');
  scene.shiftUpKey.justDown = true;
  scene.update(0, 10);
  assert.equal(scene.player.currentGear, '1');
  assert.equal(scene.player.isShifting, true);
  assert.equal(scene.launchTutorial, 'firstGear');
});

test('first gear alone is insufficient: the player must finish shifting and actually move', () => {
  const scene = createTutorialScene();
  scene.cursors.up.isDown = true;
  scene.updateWorld(0.6, false, false);
  scene.cursors.up.isDown = false;
  scene.updateWorld(0, true, false);
  scene.updateWorld(1, false, true);
  assert.equal(scene.player.isShifting, false);
  assert.equal(scene.player.currentSpeed, 0);
  assert.equal(scene.launchTutorial, 'firstGear');
  assert.equal(scene.traffic.length, 0);
  scene.cursors.up.isDown = true;
  scene.cursors.right.isDown = true;
  const laneY = scene.player.body.y;
  scene.updateWorld(0.1, true, false);
  scene.updateView();
  assert.equal(scene.player.currentGear, '1');
  assert.ok(scene.player.currentSpeed > 0);
  assert.equal(scene.player.body.y, laneY);
  assert.equal(scene.launchTutorial, 'secondGear');
  assert.equal(scene.traffic.length, 0);
  assert.equal(scene.dashboard.highlighted, true);
  assert.equal(scene.controlsHint.visible, false);
  assert.equal(scene.raceMessage.text, 'Разгоняйся, пока стрелка не попадёт в зелёную зону.');
});

test('the launch lesson reaches shift training with both cars at low and high frame rates', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const fps of [1, 15, 60, 120]) {
      const scene = createTutorialScene(id);
      scene.cursors.up.isDown = true;
      for (let frame = 0; frame < fps * 2 && scene.launchTutorial === 'rev'; frame++) {
        scene.updateWorld(1 / fps, false, false);
      }
      assert.equal(scene.launchTutorial, 'firstGear');
      // На одном кадре в секунду заранее отпускаем газ, чтобы не упираться в отсечку.
      if (fps === 1) {
        scene.cursors.up.isDown = false;
        scene.updateWorld(1, false, false);
      }
      for (let frame = 0; frame < fps * 4 && !scene.player.isGoodLaunchRpm; frame++) {
        scene.cursors.up.isDown = scene.player.currentRpm < scene.player.rpmZone.minRpm;
        scene.updateWorld(1 / fps, false, false);
      }
      assert.equal(scene.player.isGoodLaunchRpm, true, `${id} at ${fps} FPS`);
      scene.cursors.up.isDown = true;
      scene.updateWorld(1 / fps, true, false);
      for (let frame = 0; frame < fps * 2 && scene.launchTutorial === 'firstGear'; frame++) {
        scene.updateWorld(1 / fps, false, false);
      }
      assert.equal(scene.launchTutorial, 'secondGear', `${id} at ${fps} FPS`);
      assert.ok(scene.player.currentSpeed > 0);
      assert.equal(scene.traffic.length, 0);
    }
  }
});

test('pause freezes the tutorial and consumes premature shifting input', () => {
  const scene = createTutorialScene();
  scene.cursors.up.isDown = true;
  scene.pauseKey = { justDown: true };
  scene.shiftUpKey = { justDown: true };
  const rpm = scene.player.currentRpm;
  scene.update(0, 1000);
  scene.shiftUpKey.justDown = true;
  scene.update(0, 1000);
  assert.equal(scene.player.currentRpm, rpm);
  assert.equal(scene.launchTutorial, 'rev');
  scene.pauseKey.justDown = true;
  scene.update(0, 1000);
  assert.equal(scene.isPaused, false);
  scene.update(0, 500);
  assert.equal(scene.launchTutorial, 'firstGear');
  scene.update(0, 100);
  assert.equal(scene.player.currentGear, 'N');
});

test('normal driving resumes after the tutorial and its success message expires', () => {
  const scene = startShiftTutorial();
  completeShiftTutorial(scene);
  completeLaneTutorial(scene);
  completeDoubleLaneTutorial(scene);
  completeChallengeTutorial(scene);
  scene.traffic = [];
  let spawnUpdates = 0;
  scene.updateTrafficSpawning = () => { spawnUpdates++; };
  scene.player.markerLights = {
    setPosition() { return this; }, setAngle() { return this; }, setVisible() { return this; },
  };
  scene.markerLightsKey = { justDown: true };
  scene.update(0, balance.OPEN_WORLD_LAUNCH_TUTORIAL.successSeconds * 1000);
  assert.equal(spawnUpdates, 1);
  assert.equal(scene.player.areMarkerLightsEnabled, true);
  assert.equal(scene.raceMessage.visible, false);
});

function startShiftTutorial(id = 'starter-nissan') {
  const scene = createTutorialScene(id);
  scene.cursors.up.isDown = true;
  const zone = scene.player.rpmZone;
  const targetRpm = (zone.minRpm + zone.maxRpm) / 2;
  scene.updateWorld((targetRpm - scene.player.currentRpm) / profiles.PLAYER_CARS[id].engine.revRise, false, false);
  scene.updateWorld(profiles.PLAYER_CARS[id].shiftSeconds + 0.1, true, false);
  assert.equal(scene.launchTutorial, 'secondGear');
  return scene;
}

function completeShiftTutorial(scene, fps = 60) {
  for (let frame = 0; frame < fps * 90 && scene.launchTutorial !== 'done'; frame++) {
    assert.equal(scene.traffic.length, 0);
    scene.cursors.up.isDown = scene.player.currentRpm < scene.player.rpmZone.maxRpm;
    scene.updateWorld(1 / fps, scene.player.isGoodShiftRpm, false);
  }
  assert.equal(scene.launchTutorial, 'done');
}

function completeLaneTutorial(scene, direction = -1, fps = 60) {
  const tutorial = scene.laneTutorial;
  for (let frame = 0; frame < fps * 30 && scene.laneTutorial === tutorial; frame++) {
    scene.cursors.up.isDown = true;
    scene.cursors.left.isDown = direction === -1 && !scene.laneTutorial.hasChangedLane;
    scene.cursors.right.isDown = direction === 1 && !scene.laneTutorial.hasChangedLane;
    scene.updateWorld(1 / fps, scene.player.shouldShiftUp, scene.player.shouldShiftDown);
  }
  assert.notEqual(scene.laneTutorial, tutorial);
  assert.equal(scene.laneTutorial.cars.length, 2);
  scene.cursors.left.isDown = scene.cursors.right.isDown = false;
}

function completeDoubleLaneTutorial(scene, fps = 60) {
  for (let frame = 0; frame < fps * 40 && scene.laneTutorial; frame++) {
    const tutorial = scene.laneTutorial;
    const direction = tutorial.lane === 0 ? 1 : -1;
    scene.cursors.up.isDown = true;
    scene.cursors.left.isDown = direction === -1 && !tutorial.hasChangedLane;
    scene.cursors.right.isDown = direction === 1 && !tutorial.hasChangedLane;
    scene.updateWorld(1 / fps, scene.player.shouldShiftUp, scene.player.shouldShiftDown);
  }
  assert.equal(scene.laneTutorial, null);
  scene.cursors.left.isDown = scene.cursors.right.isDown = false;
}

function startDoubleLaneTutorial(direction = -1, id = 'starter-nissan', fps = 60) {
  const scene = startShiftTutorial(id);
  scene.updateCamera = () => { scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2; };
  completeShiftTutorial(scene, fps);
  completeLaneTutorial(scene, direction, fps);
  return scene;
}

function alignChallengeZone(scene) {
  const tutorial = scene.challengeTutorial;
  scene.player.body.x = getCarFrontX(tutorial.opponent.state) - scene.player.body.displayWidth / 2;
  scene.player.startDriving(tutorial.opponent.state.speedX / balance.OPEN_WORLD_MOVEMENT_SCALE);
  scene.updateCamera = () => { scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2; };
  scene.updateWorld(0, false, false);
}

function completeChallengeTutorial(scene, fps = 60) {
  const tutorial = scene.challengeTutorial;
  let dialog;
  scene.openWagerDialog = (...args) => { dialog = args; };
  alignChallengeZone(scene);
  assert.equal(tutorial.phase, 'invite');
  scene.markerLightsKey = { justDown: true };
  scene.update(0, 0);
  for (let frame = 0; frame < fps * 8 && scene.challengeTutorial; frame++) {
    const targetSpeed = tutorial.opponent.state.speedX / balance.OPEN_WORLD_MOVEMENT_SCALE;
    scene.cursors.up.isDown = scene.player.currentSpeed < targetSpeed;
    scene.cursors.down.isDown = scene.player.currentSpeed > targetSpeed + speed(0.2);
    scene.update(0, 1000 / fps);
  }
  assert.equal(scene.challengeTutorial, null);
  assert.equal(dialog[0], tutorial.opponent);
  assert.equal(dialog[2], true);
  scene.cursors.down.isDown = false;
  return dialog;
}

function startChallengeTutorial(direction = -1) {
  const scene = startDoubleLaneTutorial(direction);
  completeDoubleLaneTutorial(scene);
  return scene;
}

test('the challenge opponent enters offscreen and its zone moves with it on either side', () => {
  for (const direction of [-1, 1]) {
    const scene = startChallengeTutorial(direction);
    const tutorial = scene.challengeTutorial;
    const opponent = tutorial.opponent;
    assert.ok(opponent.body.x - opponent.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
    assert.equal(Math.abs(opponent.state.occupiedLanes[0] - scene.laneChange.lane), 1);
    scene.updateView();
    const before = scene.challengeZone.rectangles[0];
    assert.equal(before.color, balance.OPEN_WORLD_CHALLENGE_TUTORIAL.zoneColor);
    opponent.body.x += 50;
    scene.updateView();
    assert.equal(scene.challengeZone.rectangles[0].x - before.x, 50);
    alignChallengeZone(scene);
    scene.updateView();
    const inside = scene.challengeZone.rectangles[0];
    assert.equal(inside.color, balance.OPEN_WORLD_CHALLENGE_TUTORIAL.readyColor);
    assert.ok(scene.player.body.x - scene.player.body.displayWidth / 2 >= inside.x);
    assert.ok(scene.player.body.x + scene.player.body.displayWidth / 2 <= inside.x + inside.width);
    assert.ok(scene.player.body.y >= inside.y && scene.player.body.y <= inside.y + inside.height);
    assert.equal(scene.raceMessage.text, 'Нажми F, чтобы предложить гонку.');
    scene.player.body.x -= balance.OPEN_WORLD_RACE_CHALLENGE_DISTANCE * 3;
    scene.updateWorld(0, false, false);
    scene.updateView();
    assert.equal(scene.isInChallengeZone(), false);
    assert.equal(scene.raceMessage.text, 'Нажми F, чтобы предложить гонку.');
    assert.equal(scene.challengeZone.rectangles[0].color, balance.OPEN_WORLD_CHALLENGE_TUTORIAL.zoneColor);
  }
});

test('the invitation follows a double lane change and requires a fresh full wait in the new zone', () => {
  const scene = startChallengeTutorial();
  const opponent = scene.challengeTutorial.opponent;
  alignChallengeZone(scene);
  scene.player.toggleMarkerLights();
  scene.challengeReady = true;
  scene.updateChallenge(1);
  assert.equal(scene.challenge.elapsed, 1);
  scene.updateView();
  const firstZone = scene.challengeZone.rectangles[0];
  const initialLane = scene.laneChange.lane;
  const direction = initialLane === 0 ? 1 : -1;
  // Объезжаем позади соперника, чтобы не проехать через его кузов.
  scene.player.body.x -= 300;
  assert.equal(scene.laneChange.tryStart(direction), true);
  assert.equal(scene.laneChange.tryExtend(direction), true);
  scene.updateView();
  const nextZone = scene.challengeZone.rectangles[0];
  assert.equal(nextZone.y - firstZone.y, direction * balance.LANE_SPACING * 2);
  assert.equal(nextZone.color, balance.OPEN_WORLD_CHALLENGE_TUTORIAL.zoneColor);
  scene.updateChallenge(0.1);
  assert.equal(scene.challenge, null);
  while (scene.laneChange.isActive) scene.updateWorld(1 / 60, false, false);
  assert.equal(scene.laneChange.lane, 2 - initialLane);
  alignChallengeZone(scene);
  scene.updateView();
  assert.equal(scene.isInChallengeZone(), true);
  assert.equal(scene.challengeZone.rectangles[0].color, balance.OPEN_WORLD_CHALLENGE_TUTORIAL.readyColor);
  scene.updateChallenge(balance.OPEN_WORLD_RACE_CHALLENGE_SECONDS - 0.01);
  assert.equal(scene.challenge.accepted, null);
  scene.updateChallenge(0.01);
  assert.equal(scene.challenge.accepted, true);
  assert.equal(scene.challenge.opponent, opponent);
});

test('F outside the marked zone is ignored and does not activate a challenge later', () => {
  const scene = startChallengeTutorial();
  scene.markerLightsKey = { justDown: true };
  scene.update(0, 0);
  assert.equal(scene.player.areMarkerLightsEnabled, false);
  assert.equal(scene.challenge, null);
  alignChallengeZone(scene);
  scene.update(0, 0);
  assert.equal(scene.player.areMarkerLightsEnabled, false);
  scene.markerLightsKey.justDown = true;
  scene.update(0, 0);
  assert.equal(scene.player.areMarkerLightsEnabled, true);
  assert.equal(scene.challenge.opponent, scene.challengeTutorial.opponent);
});

test('leaving the zone resets the wait and the tutorial opponent accepts only after a full new wait', () => {
  const scene = startChallengeTutorial();
  const tutorial = scene.challengeTutorial;
  alignChallengeZone(scene);
  scene.player.toggleMarkerLights();
  scene.challengeReady = true;
  scene.updateChallenge(1);
  assert.equal(scene.challenge.elapsed, 1);
  scene.player.body.x += balance.OPEN_WORLD_RACE_CHALLENGE_DISTANCE * 3;
  scene.updateChallenge(1);
  assert.equal(scene.challenge, null);
  assert.equal(tutorial.phase, 'invite');
  alignChallengeZone(scene);
  scene.updateChallenge(balance.OPEN_WORLD_RACE_CHALLENGE_SECONDS - 0.01);
  assert.equal(scene.challenge.accepted, null);
  scene.updateChallenge(0.01);
  assert.equal(scene.challenge.accepted, true);
  assert.equal(tutorial.phase, 'reply');
  scene.updateView();
  assert.match(scene.raceMessage.text, /Одно моргание — отказ\. Два — согласие/);
  assert.equal(scene.challengeZone.rectangles.length, 0);
  let dialog;
  scene.openWagerDialog = (...args) => { dialog = args; };
  scene.updateChallenge(0);
  assert.equal(dialog, undefined);
  tutorial.opponent.update(balance.CAR_MARKER_LIGHTS.blinkSeconds * 4 + 0.01, 0, 960, scene.getPlayerTrafficState());
  scene.updateChallenge(0);
  assert.equal(dialog[0], tutorial.opponent);
  assert.equal(dialog[2], true);
  assert.equal(scene.challengeTutorial, null);
  assert.equal(scene.player.areMarkerLightsEnabled, false);
});

test('regular rejection flashes once and guaranteed tutorial acceptance flashes twice', () => {
  for (const accepted of [false, true]) {
    const scene = createTutorialScene();
    const car = new TrafficCar(scene, 0, 960, 1, { sprite: balance.OPEN_WORLD_CHALLENGE_TUTORIAL.sprite, x: 700 });
    car.setTutorialSpeed(60);
    assert.equal(car.replyToChallenge(accepted), accepted);
    assert.equal(car.isReplyingToChallenge, true);
    car.update(balance.CAR_MARKER_LIGHTS.blinkSeconds * 2 + 0.01, 0, 960, car.state);
    assert.equal(car.isReplyingToChallenge, accepted);
    car.update(balance.CAR_MARKER_LIGHTS.blinkSeconds * 2 + 0.01, 0, 960, car.state);
    assert.equal(car.isReplyingToChallenge, false);
  }
});

test('pause freezes the challenge timer and shutdown clears the opponent and zone references', () => {
  const scene = startChallengeTutorial();
  alignChallengeZone(scene);
  scene.markerLightsKey = { justDown: true };
  scene.update(0, 0);
  scene.updateChallenge(0.5);
  const opponent = scene.challengeTutorial.opponent;
  const positions = [scene.player.body.x, opponent.body.x];
  scene.pauseKey = { justDown: true };
  scene.update(0, 1000);
  scene.update(0, 1000);
  assert.equal(scene.challenge.elapsed, 0.5);
  assert.deepEqual([scene.player.body.x, opponent.body.x], positions);
  scene.clearCollisionEffects();
  assert.equal(scene.challengeTutorial, null);
  assert.equal(scene.challengeZone, undefined);
  assert.equal(scene.challenge, null);
});

test('the tutorial dialog has no stake, starts the existing race and protects the car until that race expires', () => {
  const scene = startChallengeTutorial();
  const opponent = scene.challengeTutorial.opponent;
  scene.challengeTutorial = null;
  opponent.setTutorialSpeed(null);
  opponent.body.texture = { key: 'opponent' };
  opponent.body.frame = { name: 'body' };
  scene.textures = { getBase64: () => '' };
  const buttons = Array.from({ length: 2 }, () => ({ addEventListener(_name, callback) { this.click = callback; } }));
  const dialog = {
    setAttribute() {}, querySelector() { return {}; }, querySelectorAll() { return buttons; },
    addEventListener() {}, showModal() {}, close() {}, remove() {},
  };
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => dialog, body: { append() {} } };
  try {
    scene.openWagerDialog(opponent, [], true);
    assert.match(dialog.innerHTML, /Учебная гонка — без ставки/);
    assert.match(dialog.innerHTML, /Одно моргание — отказ, два — согласие/);
    buttons[0].click();
    assert.ok(scene.race instanceof OpenWorldRace);
    assert.equal(scene.isTutorialRace, true);
    assert.equal(opponent.tutorialRaceMaximumKmh, Math.min(opponent.performance.maxKmh,
      kmh({ currentSpeed: scene.player.maximumForwardSpeed }) * balance.OPEN_WORLD_TUTORIAL_RACE.maximumSpeedRatio));
    scene.playCollisionEffect(opponent.body, 100);
    assert.equal(scene.player.isEngineBroken, false);
    scene.race.phase = 'finished';
    scene.race.resultRemaining = 0;
    scene.updateTrafficSpawning = () => {};
    scene.updateWorld(0, false, false);
    assert.equal(scene.isTutorialRace, false);
    scene.startCollisionShake = () => {};
    scene.playCollisionEffect(opponent.body, 100);
    assert.equal(scene.player.isEngineBroken, true);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

function withRaceResultDialog(check, buttonCount = 2) {
  const buttons = Array.from({ length: buttonCount }, () => ({
    addEventListener(_event, callback) {
      this.callback = callback;
      this.click = () => { if (!this.disabled) callback(); };
    },
  }));
  let html = '';
  let renderedButtonCount = buttonCount;
  const dialog = {
    events: {}, opened: 0, closed: 0, removed: 0,
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      const markup = [...value.matchAll(/<button\b([^>]*)>/g)];
      renderedButtonCount = markup.length;
      buttons.forEach((button, index) => { button.disabled = /\bdisabled\b/.test(markup[index]?.[1] ?? ''); });
    },
    setAttribute() {}, querySelector() { return {}; },
    querySelectorAll() { return buttons.slice(0, renderedButtonCount); },
    addEventListener(event, callback) { this.events[event] = callback; },
    showModal() { this.opened++; }, close() { this.closed++; }, remove() { this.removed++; },
  };
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => dialog, body: { append() {} } };
  try { check(dialog, buttons); }
  finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

function createTutorialRaceResult(result, tutorial = true) {
  const scene = createTutorialScene();
  // Финансовые проверки и повторы гонки не запускают следующий учебный эпизод.
  scene.openCrashTutorialWarning = () => {};
  scene.launchTutorial = 'done';
  const opponent = new TrafficCar(scene, 0, balance.GAME_VIEW_WIDTH, 0,
    { sprite: balance.OPEN_WORLD_CHALLENGE_TUTORIAL.sprite, x: 700 });
  scene.traffic = [opponent];
  scene.race = new OpenWorldRace(opponent, []);
  scene.isTutorialRace = tutorial;
  scene.updateTrafficSpawning = () => {};
  scene.player.startDriving(speed(100));
  scene.player.body.x = opponent.body.x + (result === 'win' || result === 'false-start' ? 100 : result === 'draw' ? 0 : -100);
  scene.race.phase = result === 'false-start' ? 'countdown' : 'racing';
  scene.race.raceRemaining = 0;
  return scene;
}

test('the first tutorial win pays once, highlights the balance and explains the reward', () => {
  const scene = createTutorialRaceResult('win');
  scene.update(0, 0);
  assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
  assert.equal(playerProgress.tutorialRewardClaimed, true);
  assert.equal(scene.balanceText.text, `Баланс: ${balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles} ₽`);
  assert.equal(scene.balanceText.style.color, '#22c55e');
  assert.match(scene.raceMessage.text, /Награда: \+500 ₽/);
  assert.match(scene.raceMessage.text, /Деньги нужны для покупки машин и ремонта/);
  scene.update(0, 1000);
  scene.update(0, 0);
  assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
  assert.equal(scene.rewardNoticeRemaining, balance.OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds - 1);
  assert.equal(scene.balanceText.colorChanges, 1);
  scene.update(0, balance.OPEN_WORLD_RACE_RULES.resultSeconds * 1000);
  assert.equal(scene.race, null);
  scene.update(0, balance.OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds * 1000);
  assert.equal(scene.rewardNoticeRemaining, 0);
  assert.equal(scene.balanceText.style.color, '#ffffff');
  assert.equal(scene.balanceText.colorChanges, 2);
  assert.doesNotMatch(scene.raceMessage.text, /Награда/);
});

test('ordinary races pay once per win and new races can earn again without replaying the tutorial reward', () => {
  for (const fps of [15, 60]) {
    playerProgress.money = 0;
    const scene = createTutorialRaceResult('win', false);
    scene.updateWorld(0, false, false);
    scene.updateView();
    assert.equal(playerProgress.money, 200);
    assert.match(scene.raceMessage.text, /Награда: \+200 ₽/);
    for (let frame = 0; frame < fps; frame++) scene.updateWorld(1 / fps, false, false);
    assert.equal(playerProgress.money, 200);
    const opponent = scene.traffic[0];
    scene.race = new OpenWorldRace(opponent, []);
    scene.race.phase = 'racing';
    scene.race.raceRemaining = 0;
    scene.player.body.x = opponent.body.x + 100;
    scene.updateWorld(0, false, false);
    assert.equal(playerProgress.money, 400);
    assert.equal(playerProgress.tutorialRewardClaimed, false);
  }
});

test('ordinary losses, draws and false starts leave both empty and funded balances unchanged', () => {
  for (const initialMoney of [0, 500]) {
    for (const result of ['loss', 'draw', 'false-start']) {
      playerProgress.money = initialMoney;
      const scene = createTutorialRaceResult(result, false);
      scene.updateWorld(0, false, false);
      scene.updateWorld(1, false, false);
      assert.equal(playerProgress.money, initialMoney);
      assert.equal(scene.rewardNoticeRemaining, 0);
    }
  }
});

test('a breakdown before the finish forfeits the race even if the player is ahead', () => {
  const scene = createTutorialRaceResult('win', false);
  scene.player.breakEngine();
  scene.updateWorld(0, false, false);
  assert.equal(scene.race.result, 'loss');
  assert.equal(scene.race.phase, 'finished');
  assert.equal(scene.race.opponent.mode, 'traffic');
  assert.equal(playerProgress.money, 0);
});

test('a regular race can start at zero balance and its invitation explains the reward and opponent speed', () => {
  withRaceResultDialog((dialog, buttons) => {
    const scene = createTutorialScene();
    scene.launchTutorial = 'done';
    const opponent = new TrafficCar(scene, 0, 960, 0, { sprite: 'traffic-hatchback-white', x: 700 });
    opponent.body.texture = { key: 'opponent' };
    opponent.body.frame = { name: 'body' };
    scene.traffic = [opponent];
    scene.textures = { getBase64: () => '' };
    scene.openWagerDialog(opponent, [], false);
    assert.match(dialog.innerHTML, /Без взноса.*\+200 ₽/);
    assert.match(dialog.innerHTML, /Скорость соперника.*130/);
    const staleConfirm = buttons[0].callback;
    buttons[0].click();
    const race = scene.race;
    assert.ok(race instanceof OpenWorldRace);
    assert.equal(scene.isTutorialRace, false);
    assert.equal(playerProgress.money, 0);
    staleConfirm();
    assert.equal(scene.race, race);
  });
});

test('the white hatchback is a beatable real race opponent for every starter car', () => {
  for (const id of profiles.STARTER_CAR_IDS) {
    for (const fps of [15, 60]) {
      const scene = createTutorialScene(id);
      scene.add.text = () => ({
        setOrigin() { return this; }, setDepth() { return this; }, setVisible() { return this; },
        setPosition() { return this; }, destroy() {},
      });
      const player = scene.player;
      player.startDriving(speed(100));
      const startX = player.body.x;
      const opponent = new TrafficCar(scene, 0, 960, 0, { sprite: 'traffic-hatchback-white', x: startX });
      opponent.beginPreparation();
      opponent.car.startDriving(speed(100));
      opponent.startRace();
      for (let frame = 0; frame < fps * balance.OPEN_WORLD_RACE_RULES.durationSeconds; frame++) {
        player.update(1 / fps, true, false, player.shouldShiftUp, player.shouldShiftDown);
        opponent.update(1 / fps, 0, 960, { ...opponent.state, x: -100000, occupiedLanes: [1] }, [], false);
      }
      assert.ok(player.body.x > opponent.body.x, `${id} at ${fps} FPS cannot win`);
    }
  }
});

test('losses, false starts, draws and ordinary wins do not award the tutorial money', () => {
  for (const [result, tutorial] of [['loss', true], ['false-start', true], ['draw', true], ['win', false]]) {
    const scene = createTutorialRaceResult(result, tutorial);
    scene.openTutorialRaceResult = () => {};
    scene.updateWorld(0, false, false);
    assert.equal(playerProgress.money, tutorial ? 0 : balance.OPEN_WORLD_RACE_REWARD_RUBLES);
    assert.equal(playerProgress.tutorialRewardClaimed, false);
    assert.equal(scene.rewardNoticeRemaining, tutorial ? 0 : balance.OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds);
  }
});

test('balance and the one-time reward flag survive restarting and creating another trip', () => {
  const first = createTutorialRaceResult('win');
  first.update(0, 0);
  first.scene = { restart() {} };
  first.restartKey = { justDown: true };
  first.update(0, 0);
  const next = createTutorialRaceResult('win');
  next.update(0, 0);
  assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
  assert.equal(next.balanceText.text, `Баланс: ${balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles} ₽`);
  assert.equal(next.rewardNoticeRemaining, 0);
  assert.equal(next.balanceText.style.color, '#ffffff');
});

test('pause preserves both the earned money and the reward explanation time', () => {
  const scene = createTutorialRaceResult('win');
  scene.update(0, 0);
  const remaining = scene.rewardNoticeRemaining;
  scene.pauseKey = { justDown: true };
  scene.update(0, 1000);
  scene.update(0, 1000);
  assert.equal(scene.rewardNoticeRemaining, remaining);
  assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
  scene.pauseKey.justDown = true;
  scene.update(0, 0);
  scene.update(0, 1000);
  assert.equal(scene.rewardNoticeRemaining, remaining - 1);
});

function createCrashTutorialScene(id = 'starter-nissan', initialKmh = 130) {
  const scene = createTutorialScene(id);
  scene.launchTutorial = 'done';
  if (initialKmh > 0) scene.player.startDriving(speed(initialKmh));
  delete scene.updateCamera;
  scene.cameraOffsetX = scene.getCameraOffset(initialKmh);
  scene.updateCamera(0);
  scene.updateTrafficSpawning = () => assert.fail('random traffic before the crash');
  scene.startCrashTutorial();
  playerProgress.money = balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles;
  return scene;
}

// Вызываем настоящий create сцены; подменяем только отображение, клавиатуру и переходы Phaser.
function createOpenWorldTrip() {
  const scene = new OpenWorldScene();
  const display = () => ({
    events: {},
    style: { color: '#ffffff' },
    setOrigin() { return this; }, setScrollFactor() { return this; }, setDepth() { return this; },
    setScale(value) { this.scale = value; return this; },
    setVisible(value) { this.visible = value; return this; },
    setText(value) { this.text = value; return this; },
    setColor(value) { this.style.color = value; return this; },
    setInteractive() { return this; }, on(event, callback) { this.events[event] = callback; return this; },
  });
  const key = () => ({ isDown: false, justDown: false, reset() { this.justDown = false; } });
  scene.children = { list: [] };
  scene.add = { text: display, rectangle: display, container: display, graphics: createGraphicsStub };
  scene.events = { once() {} };
  scene.input = { keyboard: {
    addKey: key,
    createCursorKeys: () => Object.fromEntries(['up', 'down', 'left', 'right'].map(name => [name, key()])),
  } };
  scene.cameras = { main: {
    scrollX: 0, shake() {}, shakeEffect: { reset() {} },
    setOrigin() { return this; }, setZoom() { return this; },
    setScroll(x) { this.scrollX = x; return this; },
  } };
  scene.createRoad = () => { scene.tileWidth = 100; scene.roadTiles = []; };
  scene.scene = {
    restart() { scene.closeWagerDialog(); scene.clearCollisionEffects(); scene.create(); },
    start(name) { scene.destination = name; scene.closeWagerDialog(); scene.clearCollisionEffects(); },
  };
  scene.create();
  return scene;
}

test('buying a replacement shows the race invitation and keeps the repair goal across trips', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.money = 500;
    playerProgress.tutorialCompleted = true;
    playerProgress.recoveryCar = 'starter-nissan';
    const scene = createOpenWorldTrip();
    buttons[3].click();
    assert.equal(playerProgress.selectedCar, 'starter-budget-coupe');
    assert.equal(playerProgress.money, 0);
    assert.match(scene.raceMessage.text, /Подъедь к машине.*F/);
    assert.match(scene.raceMessage.text, /\+200 ₽ за победу/);
    assert.match(scene.recoveryGoalText.text, /восстановить Nissan Silvia/);
    assert.match(scene.recoveryGoalText.text, /Накопи 1000 ₽: сейчас 0 ₽/);
    assert.equal(scene.recoveryGoalText.visible, true);
    scene.garageKey.justDown = true;
    scene.update(0, 0);
    assert.match(dialog.innerHTML, /Гараж/);
    const remaining = scene.freeDriveHintRemaining;
    scene.update(0, 60000);
    assert.equal(scene.freeDriveHintRemaining, remaining);
    scene.menuKey.justDown = true;
    scene.update(0, 0);
    scene.pauseKey.justDown = true;
    scene.update(0, 60000);
    assert.equal(scene.freeDriveHintRemaining, remaining);
    const next = createOpenWorldTrip();
    assert.equal(next.freeDriveHintRemaining, 0);
    assert.equal(next.recoveryGoalText.visible, true);
    assert.equal(playerProgress.recoveryCar, 'starter-nissan');
  }, 6);
});

test('five ordinary wins from zero pay for the tutorial car repair and garage recovery exactly once', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.money = 500;
    playerProgress.tutorialCompleted = true;
    playerProgress.tutorialRewardClaimed = true;
    playerProgress.recoveryCar = 'starter-nissan';
    const scene = createOpenWorldTrip();
    buttons[3].click();
    assert.equal(playerProgress.money, 0);
    scene.updateTrafficSpawning = () => {};
    for (let win = 1; win <= 5; win++) {
      const opponent = new TrafficCar(scene, 0, 960, 0, { sprite: 'traffic-hatchback-white', x: scene.player.body.x + 100 });
      scene.traffic = [opponent];
      scene.race = new OpenWorldRace(opponent, []);
      scene.race.phase = 'racing';
      scene.race.raceRemaining = 0;
      scene.player.body.x = opponent.body.x + 100;
      scene.updateWorld(0, false, false);
      scene.updateWorld(0, false, false);
      scene.updateView();
      assert.equal(playerProgress.money, win * 200);
      assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
      scene.updateWorld(balance.OPEN_WORLD_RACE_RULES.resultSeconds, false, false);
    }
    scene.updateView();
    assert.match(scene.recoveryGoalText.text, /На ремонт накоплено/);
    scene.garageButton.events.pointerdown();
    assert.match(dialog.innerHTML, /Машина из обучения/);
    assert.equal(buttons[1].disabled, false);
    const staleRepair = buttons[1].callback;
    buttons[1].click();
    assert.equal(playerProgress.money, 0);
    assert.equal(playerProgress.selectedCar, 'starter-nissan');
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'healthy');
    assert.equal(playerProgress.ownedCars['starter-budget-coupe'], 'healthy');
    assert.equal(scene.player.maximumForwardSpeed, speed(200));
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(scene.launchTutorial, 'done');
    assert.equal(scene.recoveryGoalText.visible, false);
    assert.equal(scene.wagerOverlay, null);
    staleRepair();
    assert.equal(playerProgress.money, 0);
    assert.equal(playerProgress.tutorialRewardClaimed, true);
  }, 6);
});

test('the garage selects owned cars for free without healing their damage or unlocking unowned cars', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.ownedCars['starter-budget-sedan'] = 'damaged';
    playerProgress.ownedCars['starter-budget-coupe'] = 'healthy';
    playerProgress.selectedCar = 'starter-budget-coupe';
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    scene.openGarageDialog();
    assert.match(dialog.innerHTML, /Сломана/);
    assert.match(dialog.innerHTML, /Повреждена/);
    assert.doesNotMatch(dialog.innerHTML, /Старый хэтчбек/);
    assert.equal(buttons[0].disabled, true);
    assert.equal(buttons[1].disabled, true);
    assert.equal(buttons[2].disabled, false);
    buttons[2].click();
    assert.equal(playerProgress.selectedCar, 'starter-budget-sedan');
    assert.equal(playerProgress.money, 0);
    assert.equal(scene.player.hasCollisionDamage, true);
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
    assert.equal(progress.selectOwnedCar('starter-free-hatchback'), false);
    assert.equal(progress.selectOwnedCar('starter-nissan'), false);
  }, 7);
});

test('garage repairs medium damage and rechecks funds for a stale repair button', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'damaged';
    playerProgress.money = 1000;
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    scene.openGarageDialog();
    assert.equal(buttons[1].disabled, false);
    playerProgress.money = 999;
    buttons[1].click();
    assert.equal(playerProgress.money, 999);
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'damaged');
    assert.equal(buttons[1].disabled, true);
    assert.equal(scene.wagerOverlay, dialog);
    playerProgress.money = 1000;
    scene.closeWagerDialog();
    scene.openGarageDialog();
    buttons[1].click();
    assert.equal(playerProgress.money, 0);
    assert.equal(scene.player.hasCollisionDamage, false);
    assert.equal(scene.wagerOverlay, null);
  }, 3);
});

test('the garage freezes driving, blocks R and resumes safely through Escape or its close button', () => {
  for (const action of ['keyboard', 'cancel', 'button']) {
    withRaceResultDialog((dialog, buttons) => {
      playerProgress.tutorialCompleted = true;
      const scene = createOpenWorldTrip();
      scene.garageKey.justDown = true;
      scene.update(0, 0);
      const position = scene.player.body.x;
      scene.cursors.up.isDown = true;
      scene.restartKey.justDown = scene.shiftUpKey.justDown = true;
      scene.update(0, 60000);
      assert.equal(scene.player.body.x, position);
      assert.equal(scene.player.currentGear, 'N');
      assert.equal(scene.wagerOverlay, dialog);
      if (action === 'keyboard') {
        scene.menuKey.justDown = true;
        scene.update(0, 0);
      }
      if (action === 'cancel') dialog.events.cancel({ preventDefault() {} });
      if (action === 'button') buttons[2].click();
      assert.equal(scene.destination, undefined);
      assert.equal(scene.wagerOverlay, null);
      assert.equal(scene.restartKey.justDown, false);
      assert.equal(scene.garageKey.justDown, false);
      assert.equal(dialog.closed, 1);
    }, 3);
  }
});

test('garage access is blocked during tutorial exercises, an active race and pause', () => {
  withRaceResultDialog(() => {
    const scene = createOpenWorldTrip();
    scene.openGarageDialog();
    assert.equal(scene.wagerOverlay, null);
    scene.launchTutorial = 'done';
    for (const field of ['laneTutorial', 'challengeTutorial', 'crashTutorial', 'race']) {
      scene[field] = {};
      scene.openGarageDialog();
      assert.equal(scene.wagerOverlay, null);
      scene[field] = null;
    }
    scene.isPaused = true;
    scene.openGarageDialog();
    assert.equal(scene.wagerOverlay, null);
  }, 3);
});

test('a breakdown window can open the garage and select a previously owned healthy car', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.ownedCars['starter-budget-sedan'] = 'healthy';
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    assert.equal(buttons[4].disabled, false);
    buttons[4].click();
    assert.match(dialog.innerHTML, /id="garage-title"/);
    buttons[2].click();
    assert.equal(playerProgress.money, 0);
    assert.equal(playerProgress.selectedCar, 'starter-budget-sedan');
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
  }, 6);
});

test('a tutorial crash survives R and returning from the menu without replaying lessons or losing money', () => {
  withRaceResultDialog(() => {
    for (const id of Object.keys(profiles.PLAYER_CARS)) {
      for (const action of ['restart', 'menu']) {
        playerProgress.selectedCar = id;
        playerProgress.ownedCars[id] = 'healthy';
        playerProgress.tutorialCompleted = false;
        playerProgress.money = 500;
        playerProgress.tutorialRewardClaimed = true;
        let scene = createOpenWorldTrip();
        // Полученная награда сама по себе ещё не означает завершение обучения аварии.
        assert.equal(scene.launchTutorial, 'rev');
        scene.launchTutorial = 'done';
        scene.player.startDriving(speed(130));
        scene.startCrashTutorial();
        for (let frame = 0; frame < 15 * 40 && !scene.player.isEngineBroken; frame++) {
          scene.updateWorld(1 / 15, false, false);
        }
        assert.equal(scene.player.isEngineBroken, true, `${id}: no tutorial crash`);
        assert.equal(playerProgress.ownedCars[id], 'broken');
        assert.equal(playerProgress.tutorialCompleted, true);
        scene.player.update(10, false, false, false, false);
        assert.equal(scene.player.currentSpeed, 0);
        if (action === 'restart') {
          scene.restartKey.justDown = true;
          scene.update(0, 0);
        } else {
          scene.menuKey.justDown = true;
          scene.update(0, 0);
          assert.equal(scene.destination, 'MenuScene');
          scene = createOpenWorldTrip();
        }
        assert.equal(scene.launchTutorial, 'done');
        assert.equal(scene.laneTutorial, null);
        assert.equal(scene.crashTutorial, null);
        assert.equal(scene.player.isEngineBroken, true);
        assert.equal(playerProgress.selectedCar, id);
        assert.equal(playerProgress.money, 500);
        assert.equal(playerProgress.tutorialRewardClaimed, true);
        assert.match(scene.raceMessage.text, /Нужен ремонт/);
        scene.player.update(1, true, false, true, false);
        scene.player.updateEngineSmoke(0.2);
        assert.equal(scene.player.currentSpeed, 0);
        assert.ok(scene.player.smokePuffs.length > 0);
      }
    }
  }, 6);
});

test('a healthy owned replacement starts in the open world after tutorial completion', () => {
  playerProgress.ownedCars['starter-nissan'] = 'broken';
  playerProgress.ownedCars['starter-budget-sedan'] = 'healthy';
  playerProgress.selectedCar = 'starter-budget-sedan';
  playerProgress.tutorialCompleted = true;
  const scene = createOpenWorldTrip();
  assert.equal(scene.launchTutorial, 'done');
  assert.equal(scene.player.isEngineBroken, false);
  assert.equal(scene.player.maximumForwardSpeed, speed(165));
  assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
  assert.equal(scene.controlsHint.visible, true);
});

test('loading a broken car before tutorial completion cannot get stuck in the rev lesson', () => {
  withRaceResultDialog(() => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    const scene = createOpenWorldTrip();
    assert.equal(scene.launchTutorial, 'done');
    assert.equal(scene.player.isEngineBroken, true);
    assert.equal(playerProgress.tutorialCompleted, false);
    assert.match(scene.raceMessage.text, /Нужен ремонт/);
  }, 6);
});

test('the repair dialog buys each starter car once and resumes the open world with the correct balance', () => {
  for (const [index, id] of profiles.STARTER_CAR_IDS.entries()) {
    withRaceResultDialog((dialog, buttons) => {
      playerProgress.selectedCar = 'starter-nissan';
      playerProgress.ownedCars = { 'starter-nissan': 'broken' };
      playerProgress.money = 500;
      playerProgress.tutorialCompleted = true;
      playerProgress.tutorialRewardClaimed = true;
      const scene = createOpenWorldTrip();
      assert.equal(scene.wagerOverlay, dialog);
      assert.equal(buttons[0].disabled, true);
      assert.match(dialog.innerHTML, /Ремонт — 1000 ₽/);
      assert.match(dialog.innerHTML, /На ремонт не хватает 500 ₽/);
      for (const image of ['free.png', 'sedan.png', 'coupe.png']) assert.ok(dialog.innerHTML.includes(`src="${image}"`));
      assert.equal(buttons[index + 1].disabled, false);
      // Пока открыто окно, газ, переключение, пауза и R не должны продвигать игру.
      scene.cursors.up.isDown = true;
      scene.shiftUpKey.justDown = scene.restartKey.justDown = scene.pauseKey.justDown = true;
      const position = scene.player.body.x;
      scene.update(0, 60000);
      assert.equal(scene.player.body.x, position);
      assert.equal(scene.isPaused, false);
      const staleClick = buttons[index + 1].callback;
      buttons[index + 1].click();
      const expectedMoney = 500 - profiles.PLAYER_CARS[id].purchasePriceRubles;
      assert.equal(playerProgress.money, expectedMoney);
      assert.equal(playerProgress.selectedCar, id);
      assert.equal(playerProgress.ownedCars[id], 'healthy');
      assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
      assert.equal(scene.wagerOverlay, null);
      assert.equal(scene.repairDialogOpen, false);
      assert.equal(scene.player.isEngineBroken, false);
      assert.equal(scene.player.currentSpeed, 0);
      assert.equal(scene.player.currentGear, 'N');
      assert.equal(scene.launchTutorial, 'done');
      assert.equal(scene.traffic.length, 0);
      assert.equal(scene.player.maximumForwardSpeed, speed(profiles.PLAYER_CARS[id].maxKmh));
      staleClick();
      assert.equal(playerProgress.money, expectedMoney);
      assert.equal(scene.player.currentGear, 'N');
      assert.equal(playerProgress.tutorialRewardClaimed, true);
    }, 6);
  }
});

test('repair charges exactly 1000 once and recreates the selected car without smoke or damage', () => {
  withRaceResultDialog((dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.money = 1000;
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    assert.equal(buttons[0].disabled, false);
    const staleRepair = buttons[0].callback;
    buttons[0].click();
    assert.equal(playerProgress.money, 0);
    assert.equal(playerProgress.selectedCar, 'starter-nissan');
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'healthy');
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(scene.player.hasCollisionDamage, false);
    assert.equal(scene.player.hoodSmoke, undefined);
    assert.equal(scene.launchTutorial, 'done');
    assert.equal(scene.wagerOverlay, null);
    assert.equal(dialog.closed, 1);
    staleRepair();
    assert.equal(playerProgress.money, 0);
    assert.equal(progress.repairSelectedCar(), false);
  }, 6);
});

test('insufficient funds are checked again at purchase and repair without changing ownership or going negative', () => {
  for (const index of [0, 3]) {
    withRaceResultDialog((dialog, buttons) => {
      playerProgress.selectedCar = 'starter-nissan';
      playerProgress.ownedCars = { 'starter-nissan': 'broken' };
      playerProgress.money = 1000;
      playerProgress.tutorialCompleted = true;
      const scene = createOpenWorldTrip();
      assert.equal(buttons[index].disabled, false);
      playerProgress.money = 100;
      const saved = structuredClone(playerProgress);
      buttons[index].click();
      assert.deepEqual(playerProgress, saved);
      assert.equal(scene.player.isEngineBroken, true);
      assert.equal(scene.wagerOverlay, dialog);
      assert.equal(buttons[index].disabled, true);
      assert.equal(dialog.opened, 2);
    }, 6);
  }
});

test('already owned starter cars are selected for free and keep their medium damage', () => {
  withRaceResultDialog((_dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.ownedCars['starter-budget-sedan'] = 'damaged';
    playerProgress.money = 0;
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    assert.equal(buttons[2].disabled, false);
    buttons[2].click();
    assert.equal(playerProgress.money, 0);
    assert.equal(playerProgress.selectedCar, 'starter-budget-sedan');
    assert.equal(scene.player.hasCollisionDamage, true);
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(scene.wagerOverlay, null);
  }, 6);
});

test('a broken paid starter car cannot be bought again to avoid repair, while a free replacement is always available', () => {
  withRaceResultDialog((_dialog, buttons) => {
    playerProgress.ownedCars['starter-nissan'] = 'broken';
    playerProgress.ownedCars['starter-budget-sedan'] = 'broken';
    playerProgress.ownedCars['starter-free-hatchback'] = 'broken';
    playerProgress.money = 0;
    playerProgress.tutorialCompleted = true;
    const scene = createOpenWorldTrip();
    assert.equal(buttons[1].disabled, false);
    assert.equal(buttons[2].disabled, true);
    assert.equal(buttons[3].disabled, true);
    assert.equal(progress.selectStarterCar('starter-budget-sedan'), false);
    buttons[1].click();
    assert.equal(playerProgress.selectedCar, 'starter-free-hatchback');
    assert.equal(playerProgress.money, 0);
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(playerProgress.ownedCars['starter-budget-sedan'], 'broken');
    assert.equal(playerProgress.ownedCars['starter-nissan'], 'broken');
  }, 6);
});

test('leaving the repair dialog by menu, Escape or shutdown preserves all progress and clears the dialog', () => {
  for (const action of ['button', 'cancel', 'keyboard', 'shutdown']) {
    withRaceResultDialog((dialog, buttons) => {
      playerProgress.ownedCars['starter-nissan'] = 'broken';
      playerProgress.money = 500;
      playerProgress.tutorialCompleted = true;
      const saved = structuredClone(playerProgress);
      const scene = createOpenWorldTrip();
      if (action === 'button') buttons[5].click();
      if (action === 'cancel') dialog.events.cancel({ preventDefault() {} });
      if (action === 'keyboard') {
        scene.menuKey.justDown = true;
        scene.update(0, 1000);
      }
      if (action === 'shutdown') scene.closeWagerDialog();
      assert.deepEqual(playerProgress, saved);
      assert.equal(scene.wagerOverlay, null);
      assert.equal(scene.repairDialogOpen, false);
      assert.equal(dialog.closed, 1);
      assert.equal(scene.destination, action === 'shutdown' ? undefined : 'MenuScene');
    }, 6);
  }
});

test('the repair window opens after the actual crash and full stop and is not duplicated on later frames', () => {
  withRaceResultDialog((dialog) => {
    const scene = createCrashTutorialScene();
    for (let frame = 0; frame < 15 * 40 && !scene.player.isEngineBroken; frame++) {
      scene.update(0, 1000 / 15);
      assert.equal(scene.wagerOverlay, null);
    }
    assert.equal(scene.player.isEngineBroken, true);
    scene.updateTrafficSpawning = () => {};
    for (let frame = 0; frame < 15 * 15 && scene.player.currentSpeed > 0; frame++) {
      scene.update(0, 1000 / 15);
      if (scene.player.currentSpeed > 0) assert.equal(scene.wagerOverlay, null);
    }
    assert.equal(scene.player.currentSpeed, 0);
    assert.equal(scene.wagerOverlay, dialog);
    assert.equal(dialog.opened, 1);
    scene.update(0, 60000);
    assert.equal(dialog.opened, 1);
  }, 6);
});

test('tutorial victory pays before the crash warning and waits for Continue without moving the cars', () => {
  withRaceResultDialog((dialog, buttons) => {
    const scene = createTutorialRaceResult('win');
    delete scene.openCrashTutorialWarning;
    const previous = scene.traffic[0];
    const position = scene.player.body.x;
    scene.update(0, 0);
    assert.equal(scene.wagerOverlay, dialog);
    assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
    assert.match(dialog.innerHTML, /Баланс: 500 ₽/);
    assert.match(dialog.innerHTML, /последствия сильного столкновения/);
    assert.match(dialog.innerHTML, /управляться автоматически/);
    assert.equal(scene.crashTutorial, null);
    scene.update(0, 60000);
    assert.equal(scene.player.body.x, position);
    assert.equal(dialog.opened, 1);
    buttons[0].click();
    assert.equal(scene.wagerOverlay, null);
    assert.equal(scene.crashTutorial.phase, 'prepare');
    assert.equal(scene.race, null);
    assert.equal(scene.isTutorialRace, false);
    assert.equal(previous.body.scene, undefined);
    assert.equal(scene.traffic.length, 0);
    assert.equal(scene.player.body.x, position);
    assert.equal(scene.player.isEngineBroken, false);
    assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
  });
});

test('the crash warning allows leaving through the menu button, Escape and shutdown', () => {
  for (const action of ['button', 'cancel', 'keyboard', 'shutdown']) {
    withRaceResultDialog((dialog, buttons) => {
      const scene = createTutorialRaceResult('win');
      delete scene.openCrashTutorialWarning;
      let destination;
      scene.scene = { start(name) { destination = name; } };
      scene.update(0, 0);
      if (action === 'button') buttons[1].click();
      if (action === 'cancel') dialog.events.cancel({ preventDefault() {} });
      if (action === 'keyboard') {
        scene.menuKey = { justDown: true, reset() { this.justDown = false; } };
        scene.update(0, 1000);
      }
      if (action === 'shutdown') scene.closeWagerDialog();
      assert.equal(scene.wagerOverlay, null);
      assert.equal(scene.crashTutorial, null);
      assert.equal(dialog.removed, 1);
      assert.equal(destination, action === 'shutdown' ? undefined : 'MenuScene');
    });
  }
});

test('scripted braking has the same speed floor and distance at different frame rates', () => {
  const settings = balance.OPEN_WORLD_CRASH_TUTORIAL;
  const initial = settings.playerKmh - settings.approachDifferenceKmh;
  const deceleration = speed(settings.botDecelerationKmhPerSecond);
  const expectedDistance = (speed(settings.botFinalKmh) * 2
    + (speed(initial) - speed(settings.botFinalKmh)) ** 2 / (2 * deceleration)) * balance.OPEN_WORLD_MOVEMENT_SCALE;
  for (const fps of [1, 15, 60, 120]) {
    const scene = createTutorialScene();
    const car = new TrafficCar(scene, 0, 960, 1, { sprite: settings.sprite, x: 700 });
    car.setTutorialSpeed(initial);
    car.brakeTutorialTo(settings.botFinalKmh, settings.botDecelerationKmhPerSecond);
    for (let frame = 0; frame < fps * 2; frame++) car.update(1 / fps, 0, 960, car.state);
    assert.ok(Math.abs(car.body.x - 700 - expectedDistance) < 1e-7);
    assert.ok(Math.abs(kmh(car.car) - settings.botFinalKmh) < 1e-8);
    assert.equal(car.state.braking, false);
  }
});

test('the crash car enters offscreen and stays visible before its sudden braking', () => {
  const scene = createCrashTutorialScene();
  const settings = balance.OPEN_WORLD_CRASH_TUTORIAL;
  scene.updateWorld(settings.stepSeconds, false, false);
  const tutorial = scene.crashTutorial;
  const car = tutorial.opponent;
  assert.equal(tutorial.phase, 'approach');
  assert.ok(car.body.x - car.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
  assert.deepEqual(car.state.occupiedLanes, [scene.laneChange.lane]);
  for (let step = 0; step < 1200 && tutorial.phase !== 'braking'; step++) {
    scene.updateWorld(settings.stepSeconds, false, false);
  }
  assert.equal(tutorial.phase, 'braking');
  assert.ok(tutorial.visibleSeconds >= settings.visibleSeconds);
  assert.ok(car.body.x + car.body.displayWidth / 2 < scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
  assert.equal(scene.player.isEngineBroken, false);
  scene.updateView();
  assert.match(scene.raceMessage.text, /Учебная авария/);
  assert.equal(scene.controlsHint.visible, false);
});

test('the scripted contact is strong, prevents penetration, emits smoke and coasts to a stop for both cars', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const initialKmh of [0, 130, profiles.PLAYER_CARS[id].maxKmh]) {
      for (const fps of [1, 15, 60]) {
        const scene = createCrashTutorialScene(id, initialKmh);
        const impacts = [];
        const playImpact = scene.playCollisionEffect.bind(scene);
        scene.playCollisionEffect = (bot, closingKmh) => { impacts.push(closingKmh); playImpact(bot, closingKmh); };
        for (let frame = 0; frame < fps * 40 && !scene.player.isEngineBroken; frame++) {
          scene.updateWorld(1 / fps, false, false);
        }
        assert.equal(scene.player.isEngineBroken, true, `${id}, ${initialKmh} km/h, ${fps} FPS`);
        assert.equal(impacts.length, 1);
        assert.equal(collision.getRearEndImpact(impacts[0], balance.REAR_END_IMPACT), 'strong');
        assert.equal(scene.crashTutorial, null);
        assert.ok(scene.player.currentSpeed > 0);
        const car = scene.traffic[0];
        assert.ok(scene.player.body.x + scene.player.body.displayWidth / 2 <= car.body.x - car.body.displayWidth / 2 + 1e-6);
        assert.ok(scene.player.hoodSmoke);
        const impactX = scene.player.body.x;
        scene.updateTrafficSpawning = () => {};
        for (let frame = 0; frame < fps * 3; frame++) scene.updateWorld(1 / fps, false, false);
        assert.equal(scene.player.currentSpeed, 0);
        assert.ok(scene.player.smokePuffs.length > 0);
        assert.ok(scene.player.body.x > impactX);
        assert.equal(playerProgress.money, balance.OPEN_WORLD_TUTORIAL_RACE.rewardRubles);
      }
    }
  }
});

test('pause freezes the crash scene and manual gas, brake, steering, shifting and lights cannot avoid its contact', () => {
  const scene = createCrashTutorialScene();
  for (const key of Object.values(scene.cursors)) key.isDown = true;
  scene.markerLightsKey = { justDown: true };
  scene.update(0, 0);
  assert.equal(scene.player.areMarkerLightsEnabled, false);
  scene.pauseKey = { justDown: true };
  const position = scene.player.body.x;
  scene.update(0, 1000);
  scene.update(0, 1000);
  assert.equal(scene.player.body.x, position);
  assert.equal(scene.crashTutorial.phase, 'prepare');
  scene.pauseKey.justDown = true;
  scene.update(0, 0);
  const lane = scene.laneChange.lane;
  for (let frame = 0; frame < 1200 && !scene.player.isEngineBroken; frame++) scene.updateWorld(1 / 60, true, true);
  assert.equal(scene.player.isEngineBroken, true);
  assert.equal(scene.laneChange.lane, lane);
  assert.equal(scene.player.body.angle, 0);
  const another = createCrashTutorialScene();
  another.updateWorld(balance.OPEN_WORLD_CRASH_TUTORIAL.stepSeconds, false, false);
  another.clearCollisionEffects();
  assert.equal(another.crashTutorial, null);
});

test('loss, false start and draw show the correct tutorial retry message and freeze the world', () => {
  for (const [result, message] of [['loss', /Соперник оказался быстрее/],
    ['false-start', /Во время отсчёта держись рядом/], ['draw', /финишировали одновременно/]]) {
    withRaceResultDialog((dialog, buttons) => {
      const scene = createTutorialRaceResult(result);
      const finishedRace = scene.race;
      scene.update(0, 0);
      assert.equal(finishedRace.result, result);
      assert.equal(scene.wagerOverlay, dialog);
      assert.match(dialog.innerHTML, message);
      assert.match(dialog.innerHTML, /Повторить заезд/);
      assert.match(dialog.innerHTML, /бесплатный/);
      const positions = [scene.player.body.x, finishedRace.opponent.body.x];
      scene.update(0, 60000);
      assert.equal(dialog.opened, 1);
      assert.equal(scene.race, finishedRace);
      assert.equal(scene.isTutorialRace, true);
      assert.deepEqual([scene.player.body.x, finishedRace.opponent.body.x], positions);
      const gear = scene.player.currentGear;
      const velocity = scene.player.currentSpeed;
      buttons[0].click();
      assert.equal(scene.wagerOverlay, null);
      assert.equal(dialog.closed, 1);
      assert.equal(dialog.removed, 1);
      assert.equal(scene.race, null);
      const replacement = scene.challengeTutorial.opponent;
      assert.notEqual(replacement, finishedRace.opponent);
      assert.equal(scene.challengeTutorial.phase, 'align');
      assert.equal(scene.traffic.includes(finishedRace.opponent), false);
      assert.equal(finishedRace.opponent.body.scene, undefined);
      assert.ok(replacement.body.x - replacement.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
      assert.equal(scene.player.body.x, positions[0]);
      assert.equal(scene.player.currentGear, gear);
      assert.equal(scene.player.currentSpeed, velocity);
      scene.updateView();
      assert.match(scene.raceMessage.text, /Подъедь в отмеченную зону.*100 км/);
      assert.equal(scene.challengeZone.rectangles.length, 0);
      assert.ok(scene.challengeZone.lines.length > 0);
      alignChallengeZone(scene);
      assert.equal(scene.race.opponent, replacement);
      assert.equal(scene.race.phase, 'countdown');
      assert.equal(scene.race.result, null);
      assert.equal(scene.race.countdownRemaining, balance.OPEN_WORLD_RACE_RULES.countdownSeconds);
      assert.equal(scene.race.raceRemaining, balance.OPEN_WORLD_RACE_RULES.durationSeconds);
      assert.equal(scene.race.opponent.targetSpeed, speed(balance.OPEN_WORLD_RACE_PREPARATION.startKmh));
      assert.equal(scene.launchTutorial, 'done');
      assert.equal(scene.laneTutorial, null);
      assert.equal(scene.challengeTutorial, null);
      scene.playCollisionEffect(scene.race.opponent.body, 100);
      assert.equal(scene.player.isEngineBroken, false);
    });
  }
});

test('a retried tutorial race can fail again and offer another retry without replaying the invitation', () => {
  withRaceResultDialog((dialog, buttons) => {
    const scene = createTutorialRaceResult('loss');
    scene.openWagerDialog = () => assert.fail('the invitation should not repeat');
    scene.update(0, 0);
    buttons[0].click();
    const zone = scene.challengeZone;
    alignChallengeZone(scene);
    const retry = scene.race;
    retry.phase = 'countdown';
    scene.player.body.x = retry.opponent.body.x + 100;
    scene.update(0, 0);
    assert.equal(retry.result, 'false-start');
    assert.equal(dialog.opened, 2);
    assert.match(dialog.innerHTML, /Фальстарт/);
    buttons[0].click();
    assert.equal(scene.race, null);
    assert.notEqual(scene.challengeTutorial.opponent, retry.opponent);
    assert.equal(scene.challengeZone, zone);
    assert.equal(scene.traffic.length, 1);
    alignChallengeZone(scene);
    assert.equal(scene.race.phase, 'countdown');
    assert.equal(scene.isTutorialRace, true);
  });
});

test('retry replaces a distant opponent with an offscreen car and waits for its zone and 100 km/h without F', () => {
  withRaceResultDialog((_dialog, buttons) => {
    const scene = createTutorialRaceResult('loss');
    const previous = scene.race.opponent;
    previous.body.x = 100000;
    scene.updateCamera = () => { scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2; };
    scene.update(0, 0);
    buttons[0].click();
    const tutorial = scene.challengeTutorial;
    const opponent = tutorial.opponent;
    assert.ok(opponent.body.x - scene.player.body.x < 2000);
    assert.ok(opponent.body.x - opponent.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
    assert.equal(scene.traffic.includes(previous), false);
    assert.equal(opponent.state.speedX / balance.OPEN_WORLD_MOVEMENT_SCALE, speed(100));
    scene.player.body.x = getCarFrontX(opponent.state) - scene.player.body.displayWidth / 2;
    scene.player.startDriving(speed(110));
    scene.markerLightsKey = { justDown: true };
    scene.update(0, 0);
    assert.equal(scene.player.areMarkerLightsEnabled, false);
    assert.equal(scene.race, null);
    assert.equal(tutorial.phase, 'align');
    const before = scene.challengeZone.lines[0];
    opponent.body.x += 50;
    scene.updateView();
    assert.equal(scene.challengeZone.lines[0].x1 - before.x1, 50);
    scene.player.startDriving(speed(100));
    scene.update(0, 0);
    assert.equal(scene.race, null);
    scene.player.body.x = getCarFrontX(opponent.state) - scene.player.body.displayWidth / 2;
    scene.update(0, 0);
    assert.equal(scene.race.opponent, opponent);
    assert.equal(scene.race.phase, 'countdown');
    assert.equal(scene.challengeTutorial, null);
    assert.equal(scene.challengeZone.rectangles.length, 0);
    assert.equal(scene.challengeZone.lines.length, 0);
    assert.equal(scene.player.areMarkerLightsEnabled, false);
    scene.race.countdownRemaining = 0;
    scene.updateWorld(0, false, false);
    assert.equal(scene.race.phase, 'racing');
    assert.ok(opponent.maximumRaceKmh < kmh({ currentSpeed: scene.player.maximumForwardSpeed }));
  });
});

test('tutorial opponents accelerate more slowly and stay below the player maximum for both models', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const fps of [15, 60]) {
      const scene = createTutorialScene(id);
      const player = scene.player;
      player.startDriving(speed(100));
      const opponent = new TrafficCar(scene, 0, 960, 0,
        { sprite: balance.OPEN_WORLD_CHALLENGE_TUTORIAL.sprite, x: 700 });
      const native = opponent.performance;
      const playerMaximum = kmh({ currentSpeed: player.maximumForwardSpeed });
      opponent.setTutorialRaceBalance(playerMaximum);
      opponent.beginPreparation();
      opponent.setPreparationSpeed(100, true);
      opponent.car.startDriving(speed(100));
      assert.equal(opponent.maximumRaceKmh, native.maxKmh);
      opponent.startRace();
      const limit = Math.min(native.maxKmh, playerMaximum * balance.OPEN_WORLD_TUTORIAL_RACE.maximumSpeedRatio);
      assert.equal(opponent.maximumRaceKmh, limit);
      assert.equal(opponent.car.performance.accelerationMultiplier,
        native.accelerationMultiplier * balance.OPEN_WORLD_TUTORIAL_RACE.accelerationMultiplier);
      assert.equal(opponent.cutIn, undefined);
      for (let frame = 0; frame < fps * 40; frame++) {
        player.update(1 / fps, true, false, player.shouldShiftUp, player.shouldShiftDown);
        opponent.update(1 / fps, 0, 960, { ...opponent.state, x: -100000, occupiedLanes: [1] }, [], false);
        assert.ok(kmh(opponent.car) <= limit + 1e-7);
        if (frame === fps * 5) assert.ok(player.currentSpeed > opponent.car.currentSpeed, `${id} at ${fps} FPS`);
      }
      assert.ok(player.currentSpeed > opponent.car.currentSpeed);
      opponent.finishRace();
      assert.equal(opponent.maximumRaceKmh, native.maxKmh);
      assert.equal(opponent.car.performance, native);
      assert.equal(opponent.tutorialRaceMaximumKmh, null);
    }
  }
});

test('the result dialog supports leaving through its button, Escape and shutdown cleanup', () => {
  for (const action of ['button', 'cancel', 'keyboard', 'shutdown']) {
    withRaceResultDialog((dialog, buttons) => {
      const scene = createTutorialRaceResult('loss');
      let destination;
      scene.scene = { start(name) { destination = name; } };
      scene.update(0, 0);
      if (action === 'button') buttons[1].click();
      if (action === 'cancel') dialog.events.cancel({ preventDefault() {} });
      if (action === 'keyboard') {
        scene.menuKey = { justDown: true, reset() { this.justDown = false; } };
        scene.update(0, 1000);
      }
      if (action === 'shutdown') scene.closeWagerDialog();
      assert.equal(scene.wagerOverlay, null);
      assert.equal(dialog.closed, 1);
      assert.equal(dialog.removed, 1);
      assert.equal(destination, action === 'shutdown' ? undefined : 'MenuScene');
    });
  }
});

test('a tutorial win and ordinary race losses keep their existing completion behavior', () => {
  for (const [result, tutorial] of [['win', true], ['loss', false], ['false-start', false]]) {
    const scene = createTutorialRaceResult(result, tutorial);
    scene.openTutorialRaceResult = () => assert.fail('unexpected tutorial retry');
    scene.updateWorld(0, false, false);
    assert.equal(scene.race.result, result);
    assert.equal(scene.wagerOverlay, null);
    scene.updateWorld(balance.OPEN_WORLD_RACE_RULES.resultSeconds, false, false);
    assert.equal(scene.race, null);
    assert.equal(scene.isTutorialRace, false);
  }
});

test('two aligned tutorial cars enter from offscreen and leave the far lane free', () => {
  for (const direction of [-1, 1]) {
    const scene = startDoubleLaneTutorial(direction);
    const tutorial = scene.laneTutorial;
    assert.equal(tutorial.cars.length, 2);
    assert.deepEqual(tutorial.cars.map(car => car.state.occupiedLanes[0]), [tutorial.lane, 1]);
    assert.equal(tutorial.cars[0].body.x, tutorial.cars[1].body.x);
    assert.equal(tutorial.cars[0].state.speedX, tutorial.cars[1].state.speedX);
    for (const car of tutorial.cars) {
      assert.ok(car.body.x - car.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
      assert.ok(!car.state.occupiedLanes.includes(2 - tutorial.lane));
    }
    scene.updateView();
    assert.equal(scene.raceMessage.text,
      `Удерживай ${direction === -1 ? '→' : '←'}, чтобы перестроиться через две полосы.`);
  }
});

test('holding the arrow completes the double pass on either side for both cars at different frame rates', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const direction of [-1, 1]) {
      for (const fps of [15, 60, 120]) {
        const scene = startDoubleLaneTutorial(direction, id, fps);
        const tutorial = scene.laneTutorial;
        scene.updateTrafficSpawning = () => assert.fail('random traffic during double training');
        scene.updateChallenge = () => assert.fail('race challenge during double training');
        completeDoubleLaneTutorial(scene, fps);
        scene.updateView();
        assert.equal(tutorial.doubleStarted, true);
        assert.equal(tutorial.hasChangedLane, true);
        assert.equal(scene.laneChange.lane, 2 - tutorial.lane);
        assert.ok(tutorial.cars.every(car => scene.player.body.x - scene.player.body.displayWidth / 2
          > car.body.x + car.body.displayWidth / 2 + balance.OPEN_WORLD_LANE_TUTORIAL.passedGap));
        assert.ok(tutorial.cars.every(car => car.tutorialSpeed === null));
        assert.equal(scene.player.hasCollisionDamage, false);
        assert.equal(scene.player.isEngineBroken, false);
        assert.equal(scene.controlsHint.visible, false);
        assert.match(scene.raceMessage.text, /Подъедь в отмеченную зону/);
      }
    }
  }
});

test('two separate taps do not count as a double change and retrying needs no stop or position reset', () => {
  const scene = startDoubleLaneTutorial();
  const tutorial = scene.laneTutorial;
  const startX = scene.player.body.x;
  for (let tap = 0; tap < 2; tap++) {
    scene.cursors.right.isDown = true;
    scene.updateWorld(0.05, false, false);
    scene.cursors.right.isDown = false;
    for (let frame = 0; frame < 120 && scene.laneChange.isActive; frame++) scene.updateWorld(1 / 60, false, false);
    assert.equal(tutorial.doubleStarted, false);
    assert.equal(tutorial.retrying, true);
    assert.equal(scene.laneTutorial, tutorial);
  }
  scene.updateView();
  assert.match(scene.raceMessage.text, /Вернись на крайнюю полосу: ←/);
  scene.cursors.left.isDown = true;
  for (let frame = 0; frame < 180 && tutorial.retrying; frame++) scene.updateWorld(1 / 60, false, false);
  assert.equal(tutorial.retrying, false);
  assert.equal(scene.laneChange.lane, tutorial.lane);
  assert.ok(scene.player.body.x > startX);
  assert.ok(scene.player.currentSpeed > 0);
  scene.cursors.left.isDown = false;
  completeDoubleLaneTutorial(scene);
  assert.equal(scene.player.hasCollisionDamage, false);
  assert.equal(scene.player.isEngineBroken, false);
});

test('the double passing hint stays after the maneuver and success waits for both complete passes', () => {
  const scene = startDoubleLaneTutorial();
  const tutorial = scene.laneTutorial;
  scene.cursors.right.isDown = true;
  for (let frame = 0; frame < 180 && !tutorial.hasChangedLane; frame++) scene.updateWorld(1 / 60, false, false);
  assert.equal(tutorial.hasChangedLane, true);
  assert.equal(tutorial.doubleStarted, true);
  scene.cursors.right.isDown = false;
  const rear = scene.player.body.x - scene.player.body.displayWidth / 2;
  tutorial.cars.forEach((car, index) => {
    car.body.x = rear - car.body.displayWidth / 2 - balance.OPEN_WORLD_LANE_TUTORIAL.passedGap + (index === 0 ? -1 : 1);
  });
  scene.updateLaneTutorial();
  scene.updateView();
  assert.equal(scene.laneTutorial, tutorial);
  assert.equal(scene.raceMessage.text, 'Проедь мимо машин.');
  scene.player.body.x -= 20;
  scene.updateLaneTutorial();
  scene.updateView();
  assert.equal(scene.raceMessage.text, 'Проедь мимо машин.');
  scene.player.body.x += 22;
  scene.updateLaneTutorial();
  assert.equal(scene.laneTutorial, null);
});

test('double training protects against both bots and pause freezes the entire group', () => {
  const scene = startDoubleLaneTutorial();
  const tutorial = scene.laneTutorial;
  for (const car of tutorial.cars) scene.playCollisionEffect(car.body, 100);
  assert.equal(scene.player.isEngineBroken, false);
  assert.equal(scene.player.hasCollisionDamage, false);
  const before = scene.traffic.map(car => [car.body.x, car.body.y]);
  scene.pauseKey = { justDown: true };
  scene.update(0, 1000);
  scene.update(0, 1000);
  assert.deepEqual(scene.traffic.map(car => [car.body.x, car.body.y]), before);
  assert.equal(tutorial.doubleStarted, false);
  scene.pauseKey.justDown = true;
  scene.update(0, 1000);
  scene.update(0, 16);
  assert.ok(scene.traffic.every((car, index) => car.body.x > before[index][0]));
  scene.clearCollisionEffects();
  assert.equal(scene.laneTutorial, null);
});

test('real acceleration and two green-zone shifts start the single-car lane lesson for both cars', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const fps of [15, 60, 120]) {
      const scene = startShiftTutorial(id);
      scene.updateCamera = () => { scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2; };
      completeShiftTutorial(scene, fps);
      scene.updateView();
      assert.equal(scene.player.currentGear, '3');
      assert.equal(scene.player.isShifting, false);
      assert.equal(scene.traffic.length, 1);
      const tutorial = scene.laneTutorial;
      const car = tutorial.cars[0];
      assert.equal(car, scene.traffic[0]);
      assert.ok(car.body.x - car.body.displayWidth / 2
        >= scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH + balance.TRAFFIC_SPAWN_AHEAD_DISTANCE - 1e-8);
      assert.deepEqual(car.state.occupiedLanes, [scene.laneChange.lane]);
      assert.ok(car.body.x - scene.player.body.x >= balance.OPEN_WORLD_LANE_TUTORIAL.minimumSpawnDistance);
      const closingSpeed = scene.player.currentSpeed * balance.OPEN_WORLD_MOVEMENT_SCALE - car.state.speedX;
      const gap = car.body.x - scene.player.body.x - (car.body.displayWidth + scene.player.body.displayWidth) / 2;
      assert.ok(gap >= closingSpeed * balance.OPEN_WORLD_LANE_TUTORIAL.reactionSeconds - 1e-8);
      assert.ok(closingSpeed > 0);
      assert.equal(scene.dashboard.highlighted, false);
      assert.equal(scene.controlsHint.visible, false);
      assert.equal(scene.raceMessage.text, 'Впереди машина. Нажми ← или →, чтобы объехать.');
    }
  }
});

test('a tutorial bot keeps its speed and lane without AI, expiration or respawning', () => {
  for (const fps of [1, 15, 60, 120]) {
    const car = new TrafficCar({}, 0, balance.GAME_VIEW_WIDTH, 1,
      { sprite: balance.OPEN_WORLD_LANE_TUTORIAL.sprite, x: 700 });
    car.setTutorialSpeed(60);
    const player = { ...car.state, x: 0, speedX: 0 };
    car.assessTraffic = () => assert.fail('AI during the lesson');
    car.updateCivilianSpeed = () => assert.fail('random speed during the lesson');
    car.spawn = () => assert.fail('respawn during the lesson');
    for (let frame = 0; frame < fps * 20; frame++) car.update(1 / fps, 100000, 960, player);
    assert.ok(Math.abs(car.body.x - 700 - speed(60) * balance.OPEN_WORLD_MOVEMENT_SCALE * 20) < 1e-7);
    assert.equal(car.state.speedX, speed(60) * balance.OPEN_WORLD_MOVEMENT_SCALE);
    assert.deepEqual(car.state.occupiedLanes, [1]);
    assert.equal(car.body.angle, 0);
    assert.equal(car.hasExpired, false);
    car.setTutorialSpeed(null);
    let aiUpdates = 0;
    car.assessTraffic = () => { aiUpdates++; return {}; };
    car.updateCivilianSpeed = () => {};
    car.update(0, car.body.x, 960, player);
    assert.equal(aiUpdates, 1);
  }
});

test('the lane lesson allows passing on either side with both cars and keeps random traffic and races disabled', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    for (const direction of [-1, 1]) {
      const scene = startShiftTutorial(id);
      completeShiftTutorial(scene);
      const car = scene.laneTutorial.cars[0];
      scene.updateTrafficSpawning = () => assert.fail('random traffic during the lesson');
      scene.updateChallenge = () => assert.fail('race challenge during the lesson');
      scene.markerLightsKey = { justDown: true };
      scene.update(0, 16);
      assert.equal(scene.player.areMarkerLightsEnabled, false);
      completeLaneTutorial(scene, direction, 15);
      scene.updateView();
      assert.equal(scene.laneChange.lane, direction === -1 ? 0 : 2);
      assert.ok(scene.player.body.x - scene.player.body.displayWidth / 2
        > car.body.x + car.body.displayWidth / 2 + balance.OPEN_WORLD_LANE_TUTORIAL.passedGap);
      assert.equal(car.tutorialSpeed, null);
      assert.equal(scene.player.hasCollisionDamage, false);
      assert.equal(scene.player.isEngineBroken, false);
      assert.equal(scene.traffic.length, 3);
      assert.equal(scene.controlsHint.visible, false);
      assert.match(scene.raceMessage.text, /Удерживай/);
    }
  }
});

test('the passing hint waits for a complete lane change and success requires the entire car to clear the bot', () => {
  const scene = startShiftTutorial();
  completeShiftTutorial(scene);
  const tutorial = scene.laneTutorial;
  const car = tutorial.cars[0];
  car.body.x = scene.player.body.x + 1500;
  scene.cursors.left.isDown = true;
  scene.updateWorld(0.1, false, false);
  scene.updateView();
  assert.equal(scene.laneChange.isActive, true);
  assert.equal(tutorial.hasChangedLane, false);
  assert.match(scene.raceMessage.text, /Нажми ← или →/);
  scene.cursors.left.isDown = false;
  for (let frame = 0; frame < 120 && scene.laneChange.isActive; frame++) scene.updateWorld(1 / 60, false, false);
  scene.updateView();
  assert.equal(tutorial.hasChangedLane, true);
  assert.equal(scene.raceMessage.text, 'Проедь мимо машины.');
  assert.equal(scene.laneTutorial, tutorial);
  const limit = car.body.x + (car.body.displayWidth + scene.player.body.displayWidth) / 2
    + balance.OPEN_WORLD_LANE_TUTORIAL.passedGap;
  scene.player.body.x = limit - 1;
  scene.updateLaneTutorial();
  assert.equal(scene.laneTutorial, tutorial);
  scene.player.body.x = limit + 1;
  scene.updateLaneTutorial();
  assert.notEqual(scene.laneTutorial, tutorial);
  assert.equal(scene.laneTutorial.cars.length, 2);
});

test('a strong tutorial collision still blocks penetration but allows a damage-free pass afterward', () => {
  const scene = startShiftTutorial();
  completeShiftTutorial(scene);
  const car = scene.laneTutorial.cars[0];
  car.setTutorialSpeed(60);
  scene.player.startDriving(speed(180));
  car.body.x = scene.player.body.x + (car.body.displayWidth + scene.player.body.displayWidth) / 2 + 5;
  scene.updateWorld(0.05, false, false);
  assert.equal(scene.rearEndContacts.has(car.body), true);
  assert.ok(scene.player.body.x + scene.player.body.displayWidth / 2 <= car.body.x - car.body.displayWidth / 2 + 1e-6);
  assert.ok(kmh(scene.player) <= 60 + 1e-6);
  assert.equal(scene.player.hasCollisionDamage, false);
  assert.equal(scene.player.isEngineBroken, false);
  completeLaneTutorial(scene);
  completeDoubleLaneTutorial(scene);
  assert.equal(scene.player.isEngineBroken, false);
  completeChallengeTutorial(scene);
  // После урока защита прекращается: тот же бот снова может сломать машину при ударе.
  scene.startCollisionShake = () => {};
  scene.playCollisionEffect(car.body, 60);
  assert.equal(scene.player.isEngineBroken, true);
});

test('pause freezes both tutorial cars and shutdown clears the lesson reference', () => {
  const scene = startShiftTutorial();
  completeShiftTutorial(scene);
  const car = scene.laneTutorial.cars[0];
  const positions = [scene.player.body.x, scene.player.body.y, car.body.x, car.body.y];
  scene.pauseKey = { justDown: true };
  scene.update(0, 1000);
  scene.update(0, 1000);
  assert.deepEqual([scene.player.body.x, scene.player.body.y, car.body.x, car.body.y], positions);
  scene.pauseKey.justDown = true;
  scene.update(0, 1000);
  scene.update(0, 16);
  assert.ok(car.body.x > positions[2]);
  scene.clearCollisionEffects();
  assert.equal(scene.laneTutorial, null);
});

test('early and late attempts preserve the current gear, position and training progress', () => {
  const scene = startShiftTutorial();
  const position = scene.player.body.x;
  const velocity = scene.player.currentSpeed;
  for (const rpm of [scene.player.rpmZone.minRpm - 1, scene.player.rpmZone.maxRpm]) {
    scene.player.engine.rpm = rpm;
    scene.updateWorld(0, true, false);
    scene.updateView();
    assert.equal(scene.player.currentGear, '1');
    assert.equal(scene.player.isShifting, false);
    assert.equal(scene.player.body.x, position);
    assert.equal(scene.player.currentSpeed, velocity);
    assert.equal(scene.launchTutorial, 'secondGear');
    assert.equal(scene.traffic.length, 0);
    assert.equal(scene.raceMessage.text, 'Разгоняйся, пока стрелка не попадёт в зелёную зону.');
  }
  scene.updateWorld(0.1, false, false);
  assert.ok(scene.player.body.x > position);
  assert.ok(scene.player.currentSpeed > 0);
});

test('each shift lesson keeps its A prompt after leaving green and advances only after shifting finishes', () => {
  const scene = startShiftTutorial();
  for (const [gear, stage] of [['2', 'secondGear'], ['3', 'thirdGear']]) {
    scene.updateView();
    assert.equal(scene.raceMessage.text, 'Разгоняйся, пока стрелка не попадёт в зелёную зону.');
    scene.player.engine.rpm = scene.player.rpmZone.minRpm;
    scene.updateWorld(0, false, false);
    scene.updateView();
    const prompt = `Нажми A в зелёной зоне, чтобы включить ${gear === '2' ? 'вторую' : 'третью'} передачу.`;
    assert.equal(scene.raceMessage.text, prompt);
    for (const rpm of [scene.player.rpmZone.minRpm - 1, scene.player.rpmZone.maxRpm]) {
      scene.player.engine.rpm = rpm;
      scene.updateWorld(0, true, false);
      scene.updateView();
      assert.equal(scene.raceMessage.text, prompt);
      assert.equal(scene.launchTutorial, stage);
      assert.equal(scene.player.isShifting, false);
    }
    scene.player.engine.rpm = scene.player.rpmZone.minRpm;
    scene.updateWorld(0, true, false);
    assert.equal(scene.player.currentGear, gear);
    assert.equal(scene.player.isShifting, true);
    assert.equal(scene.launchTutorial, stage);
    assert.equal(scene.traffic.length, 0);
    scene.player.engine.rpm = scene.player.rpmZone.minRpm;
    scene.updateWorld(0, true, false);
    assert.equal(scene.player.currentGear, gear);
    scene.updateWorld(profiles.PLAYER_CARS['starter-nissan'].shiftSeconds, false, false);
    assert.equal(scene.player.isShifting, false);
  }
  assert.equal(scene.launchTutorial, 'done');
  assert.equal(scene.traffic.length, 1);
  assert.equal(scene.laneTutorial.cars[0], scene.traffic[0]);
});

test('pause freezes shift training and does not queue a gear change', () => {
  const scene = startShiftTutorial();
  scene.player.engine.rpm = scene.player.rpmZone.minRpm;
  const before = [scene.player.currentGear, scene.player.currentRpm, scene.player.currentSpeed, scene.player.body.x];
  scene.pauseKey = { justDown: true };
  scene.shiftUpKey = { justDown: true };
  scene.update(0, 1000);
  scene.shiftUpKey.justDown = true;
  scene.update(0, 1000);
  assert.deepEqual([scene.player.currentGear, scene.player.currentRpm, scene.player.currentSpeed, scene.player.body.x], before);
  scene.pauseKey.justDown = true;
  scene.update(0, 1000);
  scene.update(0, 0);
  assert.equal(scene.player.currentGear, '1');
  assert.equal(scene.launchTutorial, 'secondGear');
});

test('the A prompt stays after leaving the launch zone while an incorrect start is blocked', () => {
  const scene = createTutorialScene();
  scene.cursors.up.isDown = true;
  scene.update(0, 600);
  assert.match(scene.raceMessage.text, /нажми A/i);
  scene.update(0, 200);
  assert.equal(scene.player.isGoodLaunchRpm, false);
  assert.equal(scene.raceMessage.text, 'Удерживай стрелку в зеленой зоне и нажми A, чтобы включить первую передачу.');
  scene.shiftUpKey = { justDown: true };
  scene.update(0, 0);
  assert.equal(scene.player.currentGear, 'N');
  scene.cursors.up.isDown = false;
  scene.update(0, 150);
  assert.match(scene.raceMessage.text, /нажми A/i);
  assert.equal(scene.player.currentGear, 'N');
  scene.update(0, 2000);
  assert.equal(scene.player.isGoodLaunchRpm, false);
  assert.match(scene.raceMessage.text, /нажми A/i);
});

test('the displayed RPM zone follows each car launch and shift settings and matches the physics', () => {
  for (const id of Object.keys(profiles.PLAYER_CARS)) {
    const car = createPlayer(id);
    for (const kind of ['launch', 'shiftZone']) {
      if (kind === 'shiftZone') car.startDriving(speed(10));
      const expected = profiles.PLAYER_CARS[id][kind];
      assert.deepEqual(car.rpmZone, { ...expected });
      for (const [rpm, good] of [[expected.minRpm - 1, false], [expected.minRpm, true],
        [expected.maxRpm - 1, true], [expected.maxRpm, false]]) {
        car.engine.rpm = rpm;
        assert.equal(kind === 'launch' ? car.isGoodLaunchRpm : car.isGoodShiftRpm, good);
      }
    }
  }
});

test('the dashboard moves the green arc after first gear and redraws only when its range changes', () => {
  const dashboard = Object.create(Dashboard.prototype);
  dashboard.player = createPlayer();
  const track = {
    arcs: [], clears: 0,
    clear() { this.arcs = []; this.clears++; return this; },
    lineStyle() { return this; }, beginPath() { return this; }, strokePath() {}, lineBetween() {},
    arc(_x, _y, _radius, from, to) { this.arcs.push({ from, to }); },
  };
  dashboard.rpmTrack = track;
  dashboard.updateRpmZone();
  const neutralArc = track.arcs[2];
  dashboard.player.updateWaiting(0.1, true);
  dashboard.updateRpmZone();
  assert.equal(track.clears, 1);
  dashboard.player.startDriving(speed(10));
  dashboard.updateRpmZone();
  assert.equal(track.clears, 2);
  assert.ok(track.arcs[2].from > neutralArc.to);
  assert.ok(track.arcs[0].from < neutralArc.from && track.arcs[0].to > track.arcs[2].to);
});

function createOpponentReturnScene(phase = 'invite') {
  const scene = createTutorialScene();
  scene.launchTutorial = 'done';
  scene.startChallengeTutorial();
  scene.challengeTutorial.phase = phase;
  scene.updateTrafficSpawning = () => {};
  const opponent = scene.challengeTutorial.opponent;
  opponent.body.x = scene.cameras.main.scrollX - 10000;
  return { scene, opponent };
}

test('opponent return waits one second behind the screen and preserves the invitation car and its zone', () => {
  const { scene, opponent } = createOpponentReturnScene();
  const tutorial = scene.challengeTutorial;
  const body = opponent.body, car = opponent.car, performance = opponent.performance;
  const before = { speed: opponent.state.speedX, gear: car.currentGear, rpm: car.currentRpm, tutorialSpeed: opponent.tutorialSpeed };
  const oldX = body.x;
  scene.updateOpponentReturn(0.99);
  assert.equal(body.x, oldX);
  scene.updateOpponentReturn(0.02);
  const right = scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH;
  assert.equal(body.x - body.displayWidth / 2, right + balance.OPEN_WORLD_OPPONENT_RETURN.aheadDistance);
  assert.equal(opponent.body, body);
  assert.equal(opponent.car, car);
  assert.equal(opponent.performance, performance);
  assert.equal(scene.challengeTutorial, tutorial);
  assert.deepEqual({ speed: opponent.state.speedX, gear: car.currentGear, rpm: car.currentRpm, tutorialSpeed: opponent.tutorialSpeed }, before);
  assert.equal(opponent.offscreenElapsed, 0);
  scene.drawChallengeZone();
  assert.ok(scene.challengeZone.rectangles[0].x > right);
});

test('opponent return resets its timer on partial re-entry and never repeats while the car is ahead', () => {
  const { scene, opponent } = createOpponentReturnScene();
  const left = scene.cameras.main.scrollX;
  scene.updateOpponentReturn(0.8);
  opponent.body.x = left - opponent.body.displayWidth / 2 + 1;
  scene.updateOpponentReturn(0.5);
  assert.equal(scene.opponentReturn.seconds, 0);
  opponent.body.x = left - 10000;
  scene.updateOpponentReturn(0.8);
  assert.ok(opponent.body.x < left);
  scene.updateOpponentReturn(0.21);
  const x = opponent.body.x;
  for (let i = 0; i < 10; i++) scene.updateOpponentReturn(1);
  assert.equal(opponent.body.x, x);
  assert.equal(scene.opponentReturn.seconds, 0);
});

test('opponent return finds a free position in every occupied lane without rerolling the car', () => {
  const { scene, opponent } = createOpponentReturnScene();
  const right = scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH;
  const x = right + balance.OPEN_WORLD_OPPONENT_RETURN.aheadDistance + opponent.body.displayWidth / 2;
  const blocker = new TrafficCar(scene, 0, balance.GAME_VIEW_WIDTH, opponent.laneChange.lane,
    { sprite: 'traffic-hatchback-white', x });
  blocker.setTutorialSpeed(0);
  scene.traffic.push(blocker);
  scene.updateOpponentReturn(1.01);
  assert.ok(opponent.body.x >= blocker.body.x
    + (opponent.body.displayWidth + blocker.body.displayWidth) / 2 + balance.CIVILIAN_TRAFFIC.spawnClearance);
  assert.equal(scene.traffic.length, 2);
});

test('opponent return keeps a normal flashing target after the nearby invitation resets', () => {
  const { scene, opponent } = createOpponentReturnScene();
  scene.challengeTutorial = null;
  scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2;
  opponent.body.x = getCarFrontX(scene.getPlayerTrafficState()) - opponent.body.displayWidth / 2;
  scene.player.toggleMarkerLights();
  scene.challengeReady = true;
  scene.updateChallenge(0.1);
  assert.equal(scene.challenge.opponent, opponent);
  scene.updateOpponentReturn(0);
  opponent.body.x = scene.cameras.main.scrollX - 10000;
  scene.updateOpponentReturn(0.8);
  scene.updateChallenge(0.01);
  assert.equal(scene.challenge, null);
  scene.updateOpponentReturn(0.21);
  assert.ok(opponent.body.x - opponent.body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
  scene.player.body.x = getCarFrontX(opponent.state) - scene.player.body.displayWidth / 2;
  scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2;
  scene.updateChallenge(0.1);
  assert.equal(scene.challenge.opponent, opponent);
  scene.player.toggleMarkerLights();
  scene.updateOpponentReturn(0);
  assert.equal(scene.opponentReturn, null);
});

test('opponent return applies during both retry alignment and race staging, not during countdown or racing', () => {
  for (const phase of ['align', 'staging']) {
    const { scene, opponent } = createOpponentReturnScene('align');
    if (phase === 'staging') {
      scene.challengeTutorial = null;
      scene.race = new OpenWorldRace(opponent, []);
      scene.race.phase = 'staging';
      opponent.setTutorialSpeed(null);
      opponent.setPreparationSpeed(100, true);
    }
    const before = opponent.state.speedX;
    scene.updateOpponentReturn(1.01);
    assert.ok(opponent.body.x > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH);
    assert.equal(opponent.state.speedX, before);
    assert.equal(opponent.mode, 'traffic');
  }
  for (const phase of ['clearing', 'countdown', 'racing', 'finished']) {
    const { scene, opponent } = createOpponentReturnScene();
    scene.race = new OpenWorldRace(opponent, []);
    scene.race.phase = phase;
    const x = opponent.body.x;
    scene.updateOpponentReturn(2);
    assert.equal(opponent.body.x, x, phase);
    assert.equal(scene.opponentReturn, null);
  }
});

test('opponent return is disabled for ordinary traffic, refusals, breakdown and removed targets', () => {
  for (const mode of ['ordinary', 'refusal', 'broken', 'removed']) {
    const { scene, opponent } = createOpponentReturnScene();
    if (mode === 'ordinary') scene.challengeTutorial = null;
    if (mode === 'refusal') opponent.refusedChallenge = true;
    if (mode === 'broken') scene.player.breakEngine();
    if (mode === 'removed') scene.traffic = [];
    const x = opponent.body.x;
    scene.updateOpponentReturn(2);
    assert.equal(opponent.body.x, x, mode);
    assert.equal(scene.opponentReturn, null);
  }
});

test('opponent return timer freezes on pause and dialogs and clears on shutdown', () => {
  const { scene, opponent } = createOpponentReturnScene();
  scene.updateOpponentReturn(0.7);
  const x = opponent.body.x;
  scene.isPaused = true;
  scene.update(0, 5000);
  assert.equal(scene.opponentReturn.seconds, 0.7);
  assert.equal(opponent.body.x, x);
  scene.isPaused = false;
  scene.wagerOverlay = {};
  scene.update(0, 5000);
  assert.equal(scene.opponentReturn.seconds, 0.7);
  scene.wagerOverlay = null;
  scene.clearCollisionEffects();
  assert.equal(scene.opponentReturn, null);
});

test('opponent return during real scene updates does not create swept collisions and keeps the staging target', () => {
  for (const fps of [15, 60, 120]) {
    const { scene, opponent } = createOpponentReturnScene();
    scene.challengeTutorial = null;
    opponent.setTutorialSpeed(null);
    scene.player.startDriving(speed(180));
    scene.player.body.x = 10000;
    scene.cursors.up.isDown = true;
    scene.updateCamera = () => { scene.cameras.main.scrollX = scene.player.body.x - balance.GAME_VIEW_WIDTH / 2; };
    scene.race = new OpenWorldRace(opponent, []);
    scene.race.phase = 'staging';
    opponent.setPreparationSpeed(100, true);
    const body = opponent.body;
    let returnedAt = null;
    for (let frame = 0; frame < fps * 1.2; frame++) {
      scene.update(0, 1000 / fps);
      if (returnedAt === null && body.x - body.displayWidth / 2 > scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH) {
        returnedAt = (frame + 1) / fps;
      }
      assert.equal(scene.player.hasCollisionDamage, false);
      assert.equal(scene.player.isEngineBroken, false);
      assert.equal(scene.race.phase, 'staging');
      assert.equal(opponent.body, body);
    }
    assert.ok(returnedAt >= 1 - 1e-8 && returnedAt <= 1 + 1 / fps + 1e-8, String(returnedAt));
  }
});

test('staging return stays just beyond the right edge when the player is much faster', () => {
  const { scene, opponent } = createOpponentReturnScene();
  scene.player = createPlayer('dodge-challenger');
  scene.player.body.x = 10000;
  scene.player.startDriving(speed(264));
  scene.laneChange = new LaneChange(scene.player, balance.GAME_VIEW_HEIGHT);
  scene.challengeTutorial = null;
  scene.race = new OpenWorldRace(opponent, []);
  scene.race.phase = 'staging';
  opponent.setTutorialSpeed(null);
  opponent.setPreparationSpeed(100, true);
  scene.updateCamera = OpenWorldScene.prototype.updateCamera;
  scene.cameraOffsetX = scene.getCameraOffset(264);
  scene.updateCamera(0);
  // Соперник выравнивается из той же полосы, в которой едет быстрый игрок.
  opponent.laneChange = new LaneChange(opponent.car, balance.GAME_VIEW_HEIGHT, 1);
  const right = scene.cameras.main.scrollX + balance.GAME_VIEW_WIDTH;
  scene.updateOpponentReturn(1.01);
  assert.equal(opponent.body.x - opponent.body.displayWidth / 2,
    right + balance.OPEN_WORLD_OPPONENT_RETURN.aheadDistance);
});
