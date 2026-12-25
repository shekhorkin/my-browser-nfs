import Phaser from 'phaser';
import { coast } from './carMovement';
import { Engine } from './Engine';
import { createCarSprite, setCarSprite, type CarSprite } from './carSprites';
import { PLAYER_CARS, type PlayerCarId, type HoodSmokeOutlet } from './balance/playerCarBalance';
import { upgradeFactor, playerProgress } from './playerProgress';
import type { Brakes } from './Brakes';
import type { CarPerformance } from './balance/trafficCarBalance';
import {
  GEARS, FRICTION, BRAKE_FORCE, GEAR_SHIFT_SECONDS, OPEN_WORLD_FRICTION,
  ENGINE_PEAK_TORQUE, LAUNCH_EFFECT_SECONDS, LAUNCH_GOOD_MULTIPLIER,
  LAUNCH_LOW_MULTIPLIER, LAUNCH_WHEELSPIN_MULTIPLIER,
  SHIFT_GAUGE_GREEN_START, SHIFT_GAUGE_RED_START, CAR_MARKER_LIGHTS,
  NITRO, CAR_EXHAUST, ENGINE_IDLE_RPM, ENGINE_MAX_RPM, COLLISION_DAMAGE, HOOD_SMOKE,
  PIXELS_PER_METER, KMH_PER_MPS, SPEED_LIMIT_KMH, SPEED_BUFF, REPAIR_BUFF, SLIPSTREAM,
  TRAFFIC_SHIFT_UP_RATIO, TRAFFIC_SHIFT_DOWN_RATIO,
} from './balance/gameBalance';

const REVERSE_GEAR = 0;
const NEUTRAL_GEAR = 1;
const SPEED_LIMIT = SPEED_LIMIT_KMH / KMH_PER_MPS * PIXELS_PER_METER;
const MAX_SPEED = GEARS[GEARS.length - 1].maxSpeed;
const MAX_REVERSE_SPEED = GEARS[REVERSE_GEAR].maxSpeed;
const SHIELD_OUTLINE = { padding: 4, width: 2, alpha: 0.55 } as const;

export class PlayerCar {
  readonly body: Phaser.GameObjects.Image;
  private speed = 0;
  private gear = NEUTRAL_GEAR;
  private shiftRemaining = 0;
  private readonly engine = new Engine();
  private launchRemaining = 0;
  private launchProgress = 0;
  private launchMultiplier = 1;
  private brakingMultiplier = 1;
  private accelerationMultiplier = 1;
  private speedMultiplier = 1;
  private nitroSeconds = 0;
  private speedBuffActive = false;
  private draftSeconds = 0;
  private draftStrength = 0;
  private performance?: CarPerformance;
  private shield = false;
  onProtectionChange?: (effect: 'repairPickup' | 'shieldOn' | 'shieldBreak') => void;
  private shieldOutline?: Phaser.GameObjects.Graphics;
  private health = 100;
  private engineBroken = false;
  private modelId?: PlayerCarId;
  private markerLights?: Phaser.GameObjects.Graphics;
  private markerLightsEnabled = false;
  private markerLightsElapsed = 0;
  private markerLightsDuration: number | null = null;
  private exhaustFlame?: Phaser.GameObjects.Graphics;
  private exhaustRemaining = 0;
  private exhaustCooldown = 0;
  private hoodSmokeOutlets: readonly HoodSmokeOutlet[] = [];
  private hoodSmoke?: Phaser.GameObjects.Graphics;
  private smokePuffs: { x: number; y: number; vx: number; vy: number; age: number; lifetime: number }[] = [];
  private smokeElapsed = 0;
  private smokeOutletIndex = 0;

  constructor(
    scene: Phaser.Scene, x: number, y: number,
    private readonly brakes?: Brakes,
    private readonly movementScale = 1,
    sprite?: CarSprite
  ) {
    this.body = createCarSprite(scene, x, y, sprite ?? playerProgress.selectedCar);
    // Трафик передаёт свой спрайт явно и использует собственные характеристики.
    if (sprite === undefined) this.changeCar(playerProgress.selectedCar);
  }

  changeCar(id: PlayerCarId): void {
    const condition = playerProgress.ownedCars[id];
    if (condition === undefined) throw new Error(`Машина ещё не принадлежит игроку: ${id}`);
    this.clearShield();
    setCarSprite(this.body, id);
    this.hoodSmokeOutlets = PLAYER_CARS[id].hoodSmokeOutlets;
    const base: CarPerformance = PLAYER_CARS[id];
    const speedFactor = upgradeFactor(id, 'speed');
    this.setPerformance({
      ...base,
      maxKmh: base.maxKmh * speedFactor,
      accelerationMultiplier: base.accelerationMultiplier * upgradeFactor(id, 'acceleration'),
      transmission: base.transmission && { ...base.transmission, finalDrive: base.transmission.finalDrive / speedFactor },
    });
    this.brakingMultiplier = upgradeFactor(id, 'brakes');
    this.modelId = id;
    playerProgress.selectedCar = id;
    this.health = condition === 'broken' ? 0 : condition === 'damaged' ? playerProgress.health[id] ?? (100 - COLLISION_DAMAGE.mediumLoss) : 100;
    this.engineBroken = condition === 'broken';
    this.setBoost();
    this.resetSlipstream();
    this.speedBuffActive = false;
    this.nitroSeconds = 0;
    this.shiftRemaining = 0;
    this.launchRemaining = 0;
    if (this.markerLights) this.createMarkerLights();
    this.updateMarkerLights(0);
    this.exhaustRemaining = this.exhaustCooldown = 0;
    this.exhaustFlame?.clear().setVisible(false);
    this.smokePuffs = [];
    this.smokeElapsed = 0;
    this.smokeOutletIndex = 0;
    this.hoodSmoke?.clear();
  }

  get currentSpeed(): number {
    return this.speed;
  }

  addForwardImpulse(speedGain: number): void {
    this.speed = Math.min(SPEED_LIMIT, this.speed + speedGain);
  }

  limitForwardSpeed(maximumSpeed: number): void {
    this.speed = Math.min(this.speed, Math.max(0, maximumSpeed));
  }

  slowFromSideContact(speedLoss: number): void {
    this.speed = Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - speedLoss);
  }

  get hasCollisionDamage(): boolean {
    return this.health > 0 && this.health < 100;
  }

  get healthPercent(): number { return this.health; }

  get maximumForwardSpeed(): number {
    if (this.engineBroken) return 0;
    return Math.min(SPEED_LIMIT, MAX_SPEED * this.gearSpeedMultiplier + this.speedBonus);
  }

  private get speedBonus(): number {
    return ((this.speedBuffActive ? SPEED_BUFF.maxSpeedBonusKmh : 0)
      + (this.nitroSeconds > 0 ? NITRO.speedBonusKmh : 0)
      + this.draftStrength * SLIPSTREAM.speedBonusKmh) / KMH_PER_MPS * PIXELS_PER_METER;
  }

  get slipstream(): number { return this.draftStrength; }

  resetSlipstream(): void {
    this.draftSeconds = this.draftStrength = 0;
  }

  updateSlipstream(inWake: boolean, seconds: number): void {
    this.draftSeconds = inWake ? this.draftSeconds + seconds : 0;
    if (this.draftSeconds + 1e-9 >= SLIPSTREAM.activationSeconds) this.draftStrength = 1;
    else this.draftStrength = Math.max(0, this.draftStrength - seconds / SLIPSTREAM.fadeSeconds);
  }

  setSpeedBuff(active: boolean): void {
    this.speedBuffActive = active && !this.engineBroken;
  }

  collectRepair(shieldOnly = false): void {
    if (this.engineBroken) return;
    if (shieldOnly || this.health === 100) {
      if (!this.shield) {
        const { displayWidth, displayHeight, depth, scene } = this.body;
        const { padding, width, alpha } = SHIELD_OUTLINE;
        if (!this.shieldOutline) {
          const outline = scene.add.graphics().setDepth(depth + 1);
          this.shieldOutline = outline;
          this.body.once(Phaser.GameObjects.Events.DESTROY, () => outline.destroy());
        }
        this.shield = true;
        this.onProtectionChange?.('shieldOn');
        this.shieldOutline.clear().setVisible(true).lineStyle(width, REPAIR_BUFF.color, alpha)
          .strokeRoundedRect(-displayWidth / 2 - padding, -displayHeight / 2 - padding,
            displayWidth + 2 * padding, displayHeight + 2 * padding, displayHeight / 3);
        this.syncShieldOutline();
      }
      return;
    }
    this.health = Math.min(100, this.health + REPAIR_BUFF.health);
    this.onProtectionChange?.('repairPickup');
    if (this.health > COLLISION_DAMAGE.smokeThreshold) {
      this.hoodSmoke?.clear();
      this.smokePuffs.length = 0;
      this.smokeElapsed = 0;
    }
    if (this.modelId !== undefined) {
      playerProgress.health[this.modelId] = this.health;
      if (this.health === 100) playerProgress.ownedCars[this.modelId] = 'healthy';
    }
  }

  applyCollisionDamage(loss: number = COLLISION_DAMAGE.mediumLoss): void {
    if (this.shield) {
      this.clearShield();
      this.onProtectionChange?.('shieldBreak');
      return;
    }
    if (this.engineBroken || loss <= 0) return;
    this.health = Math.max(0, this.health - loss);
    if (this.modelId !== undefined) playerProgress.health[this.modelId] = this.health;
    if (this.health === 0) {
      this.breakEngine();
      return;
    }
    if (this.modelId !== undefined && playerProgress.ownedCars[this.modelId] !== 'broken') {
      playerProgress.ownedCars[this.modelId] = 'damaged';
    }
  }

  get isEngineBroken(): boolean {
    return this.engineBroken;
  }

  breakEngine(): void {
    this.clearShield();
    this.health = 0;
    if (this.modelId !== undefined) playerProgress.health[this.modelId] = 0;
    this.engineBroken = true;
    this.speedBuffActive = false;
    this.nitroSeconds = 0;
    if (this.modelId !== undefined) playerProgress.ownedCars[this.modelId] = 'broken';
    this.shiftRemaining = 0;
    this.launchRemaining = 0;
    this.exhaustRemaining = 0;
    this.exhaustFlame?.clear().setVisible(false);
  }

  get currentRpm(): number {
    return this.engine.currentRpm;
  }

  get rpmZone(): { minRpm: number; maxRpm: number } {
    const zone = this.gear === NEUTRAL_GEAR ? this.performance?.launch : this.performance?.shiftZone;
    return zone ?? {
      minRpm: this.engine.idleRpm + (this.engine.maxRpm - this.engine.idleRpm) * SHIFT_GAUGE_GREEN_START,
      maxRpm: this.engine.idleRpm + (this.engine.maxRpm - this.engine.idleRpm) * SHIFT_GAUGE_RED_START,
    };
  }

  get currentGear(): string {
    return this.gear >= NEUTRAL_GEAR + 1 ? String(this.gear - NEUTRAL_GEAR) : GEARS[this.gear].label;
  }

  get isShifting(): boolean {
    return this.shiftRemaining > 0;
  }

  get gearProgress(): number {
    return this.engine.progress;
  }

  get isGoodLaunchRpm(): boolean {
    const launch = this.performance?.launch;
    return launch
      ? this.currentRpm >= launch.minRpm && this.currentRpm < launch.maxRpm
      : this.gearProgress >= SHIFT_GAUGE_GREEN_START && this.gearProgress < SHIFT_GAUGE_RED_START;
  }

  get isGoodShiftRpm(): boolean {
    if (this.gear <= NEUTRAL_GEAR || this.gear >= this.lastGear) return false;
    const zone = this.performance?.shiftZone;
    return zone
      ? this.currentRpm >= zone.minRpm && this.currentRpm < zone.maxRpm
      : this.gearProgress >= SHIFT_GAUGE_GREEN_START && this.gearProgress < SHIFT_GAUGE_RED_START;
  }

  // Автомат использует ту же коробку, что и ручное управление игрока.
  get shouldShiftUp(): boolean {
    if (this.isShifting || this.gear <= NEUTRAL_GEAR || this.gear >= this.lastGear) return false;
    if (this.performance?.transmission) {
      return this.currentRpm >= (this.performance.shiftZone?.minRpm ?? this.engine.maxRpm * TRAFFIC_SHIFT_UP_RATIO);
    }
    return this.speed >= this.getGearMaxSpeed() * TRAFFIC_SHIFT_UP_RATIO;
  }

  get shouldShiftDown(): boolean {
    if (this.isShifting || this.gear <= NEUTRAL_GEAR + 1) return false;
    const previousMaxSpeed = this.getGearMaxSpeed(this.gear - 1);
    if (this.performance?.transmission) {
      const previousRpm = this.speed / previousMaxSpeed * this.engine.maxRpm;
      const shiftRpm = this.performance.shiftZone?.minRpm ?? this.engine.maxRpm * TRAFFIC_SHIFT_UP_RATIO;
      // Запас по оборотам не даёт автомату переключаться туда-обратно на одной скорости.
      return previousRpm < shiftRpm * TRAFFIC_SHIFT_DOWN_RATIO;
    }
    return this.speed < previousMaxSpeed * TRAFFIC_SHIFT_DOWN_RATIO;
  }

  get gearSpeedMultiplier(): number {
    const base = this.performance
      ? this.performance.maxKmh / KMH_PER_MPS * PIXELS_PER_METER / MAX_SPEED : 1;
    return base * this.speedMultiplier;
  }

  setPerformance(performance?: CarPerformance): void {
    this.performance = performance;
    this.engine.setSettings(performance?.engine);
    this.gear = Math.min(this.gear, this.lastGear);
  }

  private get lastGear(): number {
    return this.performance?.transmission ? this.performance.transmission.gears.length + NEUTRAL_GEAR : GEARS.length - 1;
  }

  private get launchSeconds(): number {
    return this.performance?.launch?.seconds ?? LAUNCH_EFFECT_SECONDS;
  }

  private getGearMaxSpeed(gear = this.gear): number {
    const transmission = this.performance?.transmission;
    const normalMaximum = MAX_SPEED * this.gearSpeedMultiplier;
    const buffMultiplier = gear > NEUTRAL_GEAR ? Math.min(SPEED_LIMIT, normalMaximum + this.speedBonus) / normalMaximum : 1;
    if (transmission && gear > NEUTRAL_GEAR) {
      const wheelRpm = this.engine.maxRpm / transmission.gears[gear - NEUTRAL_GEAR - 1].ratio / transmission.finalDrive;
      return wheelRpm / 60 * Math.PI * transmission.wheelDiameterMeters * PIXELS_PER_METER * this.speedMultiplier * buffMultiplier;
    }
    return GEARS[gear].maxSpeed * (gear > NEUTRAL_GEAR ? this.gearSpeedMultiplier : 1) * buffMultiplier;
  }

  private updateLoadedEngine(seconds: number): void {
    const speedRatio = Math.abs(this.speed) / this.getGearMaxSpeed();
    // С новой коробкой обороты колёс зависят от передаточного числа; на месте двигатель остаётся на холостых.
    const wheelProgress = this.performance?.transmission && this.gear > NEUTRAL_GEAR
      ? (speedRatio * this.engine.maxRpm - this.engine.idleRpm) / (this.engine.maxRpm - this.engine.idleRpm)
      : speedRatio;
    this.engine.updateLoaded(seconds, wheelProgress, this.launchProgress * this.launchRemaining / this.launchSeconds);
  }

  setBoost(accelerationMultiplier = 1, speedMultiplier = 1): void {
    this.accelerationMultiplier = accelerationMultiplier;
    this.speedMultiplier = speedMultiplier;
  }

  toggleMarkerLights(): void {
    this.setMarkerLights(!this.markerLightsEnabled);
  }

  get areMarkerLightsEnabled(): boolean {
    return this.markerLightsEnabled;
  }

  flashMarkerLights(count: number): void {
    this.setMarkerLights(true);
    this.markerLightsDuration = count * CAR_MARKER_LIGHTS.blinkSeconds * 2;
  }

  setMarkerLights(enabled: boolean): void {
    this.markerLightsEnabled = enabled;
    this.markerLightsElapsed = 0;
    this.markerLightsDuration = null;
    if (this.markerLightsEnabled && !this.markerLights) this.markerLights = this.createMarkerLights();
    this.updateMarkerLights(0);
  }

  updateMarkerLights(seconds: number): void {
    this.syncShieldOutline();
    if (!this.markerLights) return;
    const interval = CAR_MARKER_LIGHTS.blinkSeconds;
    this.markerLightsElapsed += seconds;
    if (this.markerLightsDuration !== null) {
      if (this.markerLightsElapsed >= this.markerLightsDuration) {
        this.markerLightsEnabled = false;
        this.markerLightsDuration = null;
      }
    } else {
      this.markerLightsElapsed %= interval * 2;
    }
    this.markerLights.setPosition(this.body.x, this.body.y).setAngle(this.body.angle)
      .setVisible(this.markerLightsEnabled && this.markerLightsElapsed % (interval * 2) < interval);
  }

  private syncShieldOutline(): void {
    if (this.shield) this.shieldOutline?.setPosition(this.body.x, this.body.y).setAngle(this.body.angle);
  }

  private clearShield(): void {
    this.shield = false;
    this.shieldOutline?.setVisible(false);
  }

  private createMarkerLights(): Phaser.GameObjects.Graphics {
    const config = CAR_MARKER_LIGHTS;
    const lights = this.markerLights ?? this.body.scene.add.graphics().setDepth(this.body.depth + 1);
    lights.clear();
    for (const direction of [-1, 1]) {
      const x = direction * this.body.displayWidth * config.offsetXRatio;
      const color = direction > 0 ? config.frontColor : config.rearColor;
      for (const side of [-1, 1]) {
        const y = side * this.body.displayHeight * config.offsetYRatio;
        lights.fillStyle(color, config.glowAlpha).fillCircle(x, y, config.glowRadius);
        lights.fillStyle(color, 1).fillCircle(x, y, config.radius);
      }
    }
    if (!this.markerLights) this.body.once(Phaser.GameObjects.Events.DESTROY, () => lights.destroy());
    return lights;
  }

  get remainingNitroSeconds(): number { return this.nitroSeconds; }

  activateNitro(): void {
    if (this.engineBroken || this.nitroSeconds > 0) return;
    this.nitroSeconds = NITRO.seconds;
    this.exhaustRemaining = 0;
  }

  advanceNitro(seconds: number): void {
    this.nitroSeconds = Math.max(0, this.nitroSeconds - seconds);
  }

  updateExhaust(seconds: number, allowRandomShots = true): void {
    if (this.engineBroken) return;
    this.exhaustRemaining = Math.max(0, this.exhaustRemaining - seconds);
    if (this.nitroSeconds > 0) {
      const x = -this.body.displayWidth / 2;
      const y = this.body.displayHeight * CAR_EXHAUST.offsetYRatio;
      const length = CAR_EXHAUST.length * (4 + 0.45 * Math.sin(this.nitroSeconds * 47));
      const width = CAR_EXHAUST.width * (1.6 + 0.2 * Math.sin(this.nitroSeconds * 33));
      this.getExhaustFlame().clear().setPosition(this.body.x, this.body.y).setAngle(this.body.angle)
        .setVisible(true).setAlpha(1)
        .fillStyle(0x147aff, 0.34).fillEllipse(x - length * 0.45, y, length * 1.25, width * 1.6)
        .fillStyle(0x238fff, 0.95).fillTriangle(x, y - width / 2, x, y + width / 2, x - length, y)
        .fillStyle(0x65edff, 0.95).fillEllipse(x - length * 0.28, y, length * 0.63, width * 0.66)
        .fillStyle(0xffffff, 1).fillEllipse(x - length * 0.12, y, length * 0.3, width * 0.4);
      return;
    }
    const randomSeconds = Math.max(0, seconds - this.exhaustCooldown);
    this.exhaustCooldown = Math.max(0, this.exhaustCooldown - seconds);
    // Вероятность зависит от прошедшего времени, а не от количества кадров.
    const randomShot = allowRandomShots && randomSeconds > 0
      && this.currentRpm >= CAR_EXHAUST.randomMinRpm
      && Math.random() < 1 - Math.exp(-CAR_EXHAUST.randomShotsPerSecond * randomSeconds);
    if (randomShot) this.fireExhaust(this.currentRpm);

    this.exhaustFlame?.setPosition(this.body.x, this.body.y).setAngle(this.body.angle)
      .setAlpha(this.exhaustRemaining / CAR_EXHAUST.flashSeconds)
      .setVisible(this.exhaustRemaining > 0);
  }

  updateEngineSmoke(seconds: number): void {
    if (this.health > COLLISION_DAMAGE.smokeThreshold || seconds <= 0 || this.hoodSmokeOutlets.length === 0) return;
    const config = HOOD_SMOKE;
    if (!this.hoodSmoke) {
      const smoke = this.body.scene.add.graphics().setDepth(this.body.depth + 2);
      this.hoodSmoke = smoke;
      this.body.once(Phaser.GameObjects.Events.DESTROY, () => {
        smoke.destroy();
        this.smokePuffs.length = 0;
        this.hoodSmoke = undefined;
      });
    }
    for (const puff of this.smokePuffs) {
      puff.age += seconds;
      puff.x += puff.vx * seconds;
      puff.y += puff.vy * seconds;
    }
    this.smokePuffs = this.smokePuffs.filter(puff => puff.age < puff.lifetime);
    // После длинного кадра не создаём накопленный за всё время поток частиц.
    this.smokeElapsed = Math.min(this.smokeElapsed + seconds, config.maxLifetime);
    const interval = config.emitEverySeconds * (this.health <= COLLISION_DAMAGE.heavySmokeThreshold ? 1 : 3);
    while (this.smokeElapsed >= interval) {
      this.smokeElapsed -= interval;
      this.emitEngineSmoke(this.smokeElapsed);
    }
    const smoke = this.hoodSmoke.clear();
    for (const puff of this.smokePuffs) {
      const progress = puff.age / puff.lifetime;
      const radius = config.startRadius + puff.age * config.growthPerSecond;
      for (let layer = config.softLayers; layer > 0; layer--) {
        const size = layer / config.softLayers;
        smoke.fillStyle(config.color, config.alpha * (1 - progress) * (1 - size / 2) / config.softLayers)
          .fillCircle(puff.x, puff.y, radius * (0.5 + size));
      }
    }
  }

  private emitEngineSmoke(age: number): void {
    const config = HOOD_SMOKE;
    if (this.smokePuffs.length >= config.maxParticles) return;
    const lifetime = config.minLifetime + Math.random() * (config.maxLifetime - config.minLifetime);
    if (age >= lifetime) return;
    const outlet = this.hoodSmokeOutlets[this.smokeOutletIndex % this.hoodSmokeOutlets.length];
    this.smokeOutletIndex++;
    const radians = this.body.angle * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    // Учитываем и поворот, и визуальную тряску через origin спрайта.
    const localX = (outlet.xRatio + 0.5 - this.body.originX) * this.body.displayWidth;
    const localY = (outlet.yRatio + 0.5 - this.body.originY) * this.body.displayHeight;
    const outwardSpeed = Math.sign(outlet.yRatio) * config.seamOutwardSpeed
      + (Math.random() * 2 - 1) * config.spreadSpeed;
    const worldSpeed = this.speed * this.movementScale;
    const vx = worldSpeed * config.inheritMotionRatio - config.driftBackSpeed * cosine - outwardSpeed * sine;
    const vy = -config.driftBackSpeed * sine + outwardSpeed * cosine - config.riseSpeed;
    this.smokePuffs.push({
      x: this.body.x + localX * cosine - localY * sine + (vx - worldSpeed) * age,
      y: this.body.y + localX * sine + localY * cosine + vy * age,
      vx, vy, age, lifetime,
    });
  }

  private getExhaustFlame(): Phaser.GameObjects.Graphics {
    if (!this.exhaustFlame) {
      const flame = this.body.scene.add.graphics().setDepth(this.body.depth + 1);
      this.exhaustFlame = flame;
      this.body.once(Phaser.GameObjects.Events.DESTROY, () => flame.destroy());
    }
    return this.exhaustFlame;
  }

  private fireExhaust(rpm: number): void {
    const config = CAR_EXHAUST;
    const progress = Phaser.Math.Clamp((rpm - ENGINE_IDLE_RPM) / (ENGINE_MAX_RPM - ENGINE_IDLE_RPM), 0, 1);
    const strength = config.minStrength + (1 - config.minStrength) * progress;
    const length = config.length * strength;
    const width = config.width * strength;
    const x = -this.body.displayWidth / 2;
    const y = this.body.displayHeight * config.offsetYRatio;
    const flame = this.getExhaustFlame().clear();
    // Полупрозрачные слои дают мягкое облачко с размытыми краями.
    for (let layer = config.softLayers; layer > 0; layer -= 1) {
      const size = layer / config.softLayers;
      const alpha = config.glowAlpha * (1 - size / 2);
      flame.fillStyle(config.outerColor, alpha)
        .fillEllipse(x - length / 2, y, length * (0.4 + size), width * (0.5 + size));
      flame.fillStyle(config.innerColor, alpha)
        .fillEllipse(x - length * 0.3, y, length * size * 0.6, width * size * 0.8);
      flame.fillStyle(config.coreColor, alpha)
        .fillEllipse(x - length * 0.1, y, length * size * 0.3, width * size * 0.5);
    }
    this.exhaustRemaining = config.flashSeconds;
    this.exhaustCooldown = config.minIntervalSeconds;
  }

  // Трафик появляется уже на ходу; игрок по-прежнему начинает на нейтрали.
  startDriving(speed: number, preserveSpeedAboveLimit = false): void {
    if (this.engineBroken) return;
    this.speed = Phaser.Math.Clamp(speed, 0, preserveSpeedAboveLimit ? SPEED_LIMIT : this.maximumForwardSpeed);
    this.gear = NEUTRAL_GEAR + 1;
    while (this.gear < this.lastGear && this.speed > this.getGearMaxSpeed()) this.gear += 1;
    this.shiftRemaining = 0;
    this.launchRemaining = 0;
  }

  updateWaiting(seconds: number, gas: boolean): void {
    this.engine.updateFree(seconds, gas && !this.engineBroken);
    this.advanceShift(seconds);
  }

  advanceShift(seconds: number): void {
    this.shiftRemaining = Math.max(0, this.shiftRemaining - seconds);
  }

  update(
    seconds: number, gas: boolean, brake: boolean, shiftUp: boolean, shiftDown: boolean,
    minimumSpeed = 0
  ): void {
    if (this.engineBroken) {
      this.moveWithBrokenEngine(seconds, brake);
      return;
    }
    this.shiftGear(shiftUp, shiftDown);

    // Разделяем кадр, если переключение закончилось посреди него.
    const interruptedSeconds = Math.min(seconds, this.shiftRemaining);
    if (interruptedSeconds > 0) {
      this.move(interruptedSeconds, false, brake, minimumSpeed);
      this.advanceShift(interruptedSeconds);
    }
    const poweredSeconds = seconds - interruptedSeconds;
    if (poweredSeconds > 0) this.move(poweredSeconds, gas, brake, minimumSpeed);
  }

  private moveWithBrokenEngine(seconds: number, brake: boolean): void {
    const brakeForce = this.brakes?.update(seconds, this.speed, brake) ?? BRAKE_FORCE;
    const deceleration = COLLISION_DAMAGE.brokenDecelerationKmhPerSecond / KMH_PER_MPS * PIXELS_PER_METER
      + (brake ? brakeForce * this.brakingMultiplier : 0);
    // Считаем путь только до остановки, включая длинный кадр. Минимум скорости
    // перестроения здесь не действует: сломанная машина должна остановиться.
    const movement = coast(this.speed, seconds, deceleration);
    this.body.x += movement.distance * this.movementScale;
    this.speed = movement.speed;
    this.engine.updateFree(seconds, false);
  }

  private move(seconds: number, gas: boolean, brake: boolean, minimumSpeed: number): void {
    const previousSpeed = this.speed;
    const direction = Math.sign(this.speed);
    // Ограничение замедления не разгоняет машину и не трогает её с места.
    const speedFloor = Math.min(Math.abs(this.speed), Math.max(0, minimumSpeed));
    const transmission = this.performance?.transmission;
    const friction = transmission && this.isShifting
      ? transmission.shiftDecelerationMps2 * PIXELS_PER_METER
      : this.brakes ? OPEN_WORLD_FRICTION : FRICTION;
    const brakeForce = this.brakes?.update(seconds, this.speed, brake && !gas) ?? BRAKE_FORCE;
    const gearDirection = this.gear > NEUTRAL_GEAR ? 1 : GEARS[this.gear].direction;
    const gearMaxSpeed = gearDirection > 0
      ? Math.min(this.getGearMaxSpeed(), this.maximumForwardSpeed) : this.getGearMaxSpeed();
    if (gearDirection === 0 || (this.isShifting && !transmission)) {
      this.engine.updateFree(seconds, gas && !brake);
    } else {
      this.updateLoadedEngine(seconds);
    }
    if (gas && !brake && gearDirection !== 0) {
      const directionalSpeed = this.speed * gearDirection;
      if (directionalSpeed > gearMaxSpeed) {
        this.speed = gearDirection * Math.max(
          gearMaxSpeed, directionalSpeed - friction * seconds
        );
      } else {
        this.speed = gearDirection * Math.min(
          gearMaxSpeed, directionalSpeed + this.getAcceleration() * seconds
        );
      }
    } else if (brake && !gas) {
      const deceleration = brakeForce * this.brakingMultiplier + (this.brakes ? friction : 0);
      this.speed = Math.sign(this.speed) * Math.max(0, Math.abs(this.speed) - deceleration * seconds);
    } else if (this.speed > 0) {
      this.speed = Math.max(0, this.speed - friction * seconds);
    } else if (this.speed < 0) {
      this.speed = Math.min(0, this.speed + friction * seconds);
    }

    if (speedFloor > 0) {
      this.speed = direction > 0 ? Math.max(this.speed, speedFloor) : Math.min(this.speed, -speedFloor);
    }
    // После буста скорость снижается физикой, без мгновенного обрезания до обычного лимита.
    const forwardLimit = Math.max(this.maximumForwardSpeed, previousSpeed);
    this.speed = Phaser.Math.Clamp(this.speed, -MAX_REVERSE_SPEED, forwardLimit);
    // Масштаб меняет пройденный путь, сохраняя показания приборов и время разгона/торможения.
    this.body.x += this.speed * seconds * this.movementScale;
    if (!this.isShifting) this.launchRemaining = Math.max(0, this.launchRemaining - seconds);
  }

  private getAcceleration(): number {
    const accelerationBonus = this.gear > NEUTRAL_GEAR
      ? (1 + this.draftStrength * SLIPSTREAM.accelerationBonus) * (this.nitroSeconds > 0 ? NITRO.accelerationMultiplier : 1)
      : 1;
    const launchFactor = (this.launchRemaining > 0 ? this.launchMultiplier : 1)
      * (this.speedBuffActive && this.gear > NEUTRAL_GEAR ? SPEED_BUFF.accelerationMultiplier : 1);
    const transmission = this.performance?.transmission;
    if (transmission && this.gear > NEUTRAL_GEAR) {
      const gear = transmission.gears[this.gear - NEUTRAL_GEAR - 1];
      const kmh = this.speed / PIXELS_PER_METER * KMH_PER_MPS;
      const traction = gear.accelerationMps2 * this.engine.torque / this.engine.peakTorque * launchFactor
        * this.accelerationMultiplier * (this.performance?.accelerationMultiplier ?? 1);
      return Math.max(0, traction - transmission.dragMps2At100Kmh * (kmh / 100) ** 2) * PIXELS_PER_METER * accelerationBonus;
    }
    const gear = GEARS[this.gear];
    // acceleration задаёт усиление тяги коробкой в игровых единицах.
    return gear.acceleration * this.engine.torque / ENGINE_PEAK_TORQUE * launchFactor * accelerationBonus
      * this.accelerationMultiplier * (this.performance?.accelerationMultiplier ?? 1);
  }

  shiftGear(shiftUp: boolean, shiftDown: boolean): void {
    if (this.engineBroken || this.isShifting) return;
    let nextGear = this.gear;
    if (shiftUp && !shiftDown) {
      nextGear = Math.min(this.lastGear, this.gear + 1);
    } else if (shiftDown && !shiftUp) {
      nextGear = Math.max(REVERSE_GEAR, this.gear - 1);
    }

    // Включать заднюю передачу и выходить из неё можно только после остановки.
    if (this.speed !== 0 && (this.gear === REVERSE_GEAR || nextGear === REVERSE_GEAR)) return;
    if (nextGear === this.gear) return;
    if (this.gear === NEUTRAL_GEAR && nextGear === NEUTRAL_GEAR + 1 && this.speed === 0) {
      this.launchProgress = this.engine.progress;
      this.launchRemaining = this.launchSeconds;
      const launch = this.performance?.launch;
      if (launch) {
        this.launchMultiplier = this.currentRpm >= launch.maxRpm ? launch.highMultiplier
          : this.isGoodLaunchRpm ? launch.goodMultiplier : launch.lowMultiplier;
      } else {
        this.launchMultiplier = this.launchProgress >= SHIFT_GAUGE_RED_START
          ? LAUNCH_WHEELSPIN_MULTIPLIER
          : this.isGoodLaunchRpm ? LAUNCH_GOOD_MULTIPLIER : LAUNCH_LOW_MULTIPLIER;
      }
    } else {
      this.launchRemaining = 0;
    }
    this.gear = nextGear;
    const shiftSeconds = this.performance?.shiftSeconds ?? GEAR_SHIFT_SECONDS;
    this.shiftRemaining = shiftSeconds;
  }

  launch(speed: number): void {
    if (this.engineBroken) return;
    const direction = this.gear > NEUTRAL_GEAR ? 1 : GEARS[this.gear].direction;
    this.speed = direction * Math.min(SPEED_LIMIT, this.getGearMaxSpeed(), Math.max(0, speed));
  }

  coast(seconds: number): void {
    if (this.engineBroken) {
      this.moveWithBrokenEngine(seconds, false);
      return;
    }
    this.shiftRemaining = 0;
    this.brakes?.update(seconds, this.speed, false);
    const movement = coast(this.speed, seconds, this.brakes ? OPEN_WORLD_FRICTION : FRICTION);
    this.body.x += movement.distance * this.movementScale;
    this.speed = movement.speed;
    if (this.gear === NEUTRAL_GEAR) this.engine.updateFree(seconds, false);
    else this.updateLoadedEngine(seconds);
  }
}
