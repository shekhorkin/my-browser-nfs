import { BOSS_NITRO } from './balance/bossEncounters';
import Phaser from 'phaser';
import { PlayerCar } from './PlayerCar';
import { Brakes } from './Brakes';
import { LaneChange } from './LaneChange';
import { coast } from './carMovement';
import { CutInResponse } from './CutInResponse';
import { getCarSize, type CarSprite, type TrafficSprite } from './carSprites';
import { TRAFFIC_CAR_PROFILES, type CarPerformance } from './balance/trafficCarBalance';
import {
  GAME_VIEW_HEIGHT,
  ROAD_LANE_COUNT, CIVILIAN_TRAFFIC, NITRO, CAR_EXHAUST,
  PIXELS_PER_METER, KMH_PER_MPS, SPEED_LIMIT_KMH, OPEN_WORLD_MOVEMENT_SCALE, SPEED_BUFF, SLIPSTREAM,
  TRAFFIC_MIN_KMH, TRAFFIC_MAX_KMH, TRAFFIC_CRUISE_MIN_SECONDS, TRAFFIC_CRUISE_MAX_SECONDS,
  TRAFFIC_SPEED_TOLERANCE_KMH,
  TRAFFIC_OFFSCREEN_SECONDS, TRAFFIC_INITIAL_SCREEN_RATIO, TRAFFIC_SPAWN_AHEAD_DISTANCE,
  TRAFFIC_LANE_CHANGE_INTERVAL_SECONDS, TRAFFIC_LANE_CHANGE_SAFE_GAP, TRAFFIC_LANE_CHANGE_REACTION_SECONDS,
  TRAFFIC_LANE_WISH_MIN_SECONDS, TRAFFIC_LANE_WISH_MAX_SECONDS, TRAFFIC_RANDOM_LANE_CHANGES_ENABLED,
  TRAFFIC_OVERTAKE_GAP,
  TRAFFIC_OVERTAKE_SAFETY_MARGIN, TRAFFIC_OVERTAKE_DISTANCE_OFFSET,
  TRAFFIC_OVERTAKE_CHECK_MIN_DISTANCE, TRAFFIC_OVERTAKE_CHECK_EXTRA_SECONDS,
  TRAFFIC_OVERTAKE_CHECK_INTERVAL_SECONDS, TRAFFIC_OVERTAKE_PREDICTION_STEPS,
  TRAFFIC_FOLLOW_MIN_GAP, TRAFFIC_FOLLOW_ADJUST_SECONDS, TRAFFIC_REACTION_MISTAKE_CHANCE,
  TRAFFIC_REACTION_DELAY_MIN_SECONDS, TRAFFIC_REACTION_DELAY_MAX_SECONDS,
  OPEN_WORLD_FRICTION, OPEN_WORLD_BRAKE_FORCE, OPEN_WORLD_BRAKE_BUILDUP_SECONDS,
  OPEN_WORLD_BRAKE_MIN_EFFICIENCY,
  OPEN_WORLD_LANE_CHANGE_MIN_KMH, OPEN_WORLD_LANE_CHANGE_MIN_SECONDS, TRAFFIC_LANE_CHANGE_MIN_SECONDS,
  OPEN_WORLD_RACE_ACCEPT_CHANCE, OPEN_WORLD_RACE_ACCEPT_BLINKS, OPEN_WORLD_RACE_REFUSE_BLINKS,
  OPEN_WORLD_RACE_PREPARATION, OPEN_WORLD_TUTORIAL_RACE, OPEN_WORLD_OPPONENT_RETURN,
} from './balance/gameBalance';

export interface TrafficPlayerState {
  x: number;
  y: number;
  speedX: number; // Скорость по миру с учётом OPEN_WORLD_MOVEMENT_SCALE.
  length: number;
  width: number;
  angle: number;
  occupiedLanes: readonly number[];
  braking: boolean;
  coasting?: boolean; // Игрок отпустил и газ, и тормоз.
  brakeMultiplier?: number;
}

interface PassPlan {
  direction: -1 | 1;
  lanes: 1 | 2;
  minimumGap: number;
  startGap: number;
}

export interface TrafficSituation {
  pass?: PassPlan;
  speedLimit?: number;
  needsGap?: boolean;
  blocked?: boolean;
}

const PURSUIT = {
  checkInterval: 0.05, laneMarginRatio: 0.6, passLeadSeconds: 0.22,
  nitroInterval: 4, nitroGapLengths: 2,
} as const;

export class TrafficCar {
  // Трафик и соперники в гонках используют общий расчёт движения, торможения и обгона.
  mode: 'traffic' | 'race' = 'traffic';
  private car!: PlayerCar;
  private laneChange!: LaneChange;
  private brakes!: Brakes;
  private desiredLane: number | null = null;
  private laneWishRemaining = 0;
  private laneRetryRemaining = 0;
  private passPlans: PassPlan[] = [];
  private passCheckRemaining = 0;
  private passGapAtCheck = 0;
  private passSpeed: number | null = null;
  private activePass: PassPlan | null = null;
  private lastPlayerBraking = false;
  private lastPlayerLanes = '';
  private reactionIncident = false;
  private reactionDelayRemaining = 0;
  private targetSpeed = 0;
  private tutorialSpeed: number | null = null;
  private tutorialBrake: { minimumSpeed: number; deceleration: number } | null = null;
  private tutorialRaceMaximumKmh: number | null = null;
  private cruiseRemaining = 0;
  private isCruising = false;
  private offscreenElapsed = 0;
  private vehicles: readonly TrafficPlayerState[] = [];
  private selfIndex = -1;
  private leaderIndex = -1;
  private isBraking = false;
  private static readonly flightSeconds = 1;
  private flightRemaining = 0;
  private groundShadow?: Phaser.GameObjects.Ellipse;
  justLanded = false;
  secondsOnPlayer: number | null = null;

  get airborne(): boolean { return this.flightRemaining > 0; }

  private ramHealth = 100;
  private smokeDelay = 0;

  resetRamDamage(): void {
    this.ramHealth = 100;
    this.smokeDelay = 0;
  }

  takeRamHit(impact: 'light' | 'medium' | 'strong'): boolean {
    if (!this.isCivilian || this.isStoppingAfterCrash || impact === 'light') return false;
    this.ramHealth = Math.max(0, this.ramHealth - (impact === 'strong' ? 100 : 50));
    if (this.ramHealth > 0) return false;
    this.launchWreck();
    return true;
  }

  launchWreck(): void {
    if (this.isStoppingAfterCrash) return;
    this.brakeAfterCrash(this.body.x, this.state.speedX);
    this.car.setMarkerLights(false);
    this.flightRemaining = TrafficCar.flightSeconds;
    this.groundShadow = this.scene.add.ellipse(this.body.x, this.body.y, this.body.displayWidth,
      this.body.displayHeight, 0x080514, 0.55).setDepth(this.body.depth - 0.1);
    this.body.setDepth(this.body.depth + 5);
    for (let i = 0; i < 8; i++) {
      const angle = Math.PI * 2 * i / 8;
      const spark = this.scene.add.rectangle(this.body.x, this.body.y, 7, 2, 0xffda73)
        .setRotation(angle).setDepth(this.body.depth + 1);
      this.scene.tweens.add({ targets: spark, x: spark.x + Math.cos(angle) * 32,
        y: spark.y + Math.sin(angle) * 32, alpha: 0, duration: 200, onComplete: () => spark.destroy() });
    }
    const smoke = this.scene.add.circle(this.body.x, this.body.y, 9, 0x665862, 0.65).setDepth(this.body.depth);
    this.scene.tweens.add({ targets: smoke, y: smoke.y - 14, scale: 2.5, alpha: 0,
      duration: 370, onComplete: () => smoke.destroy() });
    const flash = this.scene.add.circle(this.body.x, this.body.y, 12, 0xffb040).setDepth(this.body.depth + 1);
    this.scene.tweens.add({ targets: flash, scale: 3, alpha: 0, duration: 180, onComplete: () => flash.destroy() });
  }

  private pushedByThrottle = false;
  private static readonly impactTransfer = 0.35;
  private static readonly bossImpactMultiplier = 1.5;
  private static readonly reboundFactor = 0.06;
  private static readonly pushAccelerationFactor = 0.5;

  pushFromBehind(followerSpeedX: number, firstImpact: boolean, pushStartSpeedX?: number, byBoss = false): number {
    const speed = this.crashSpeed ?? this.tutorialSpeed ?? this.car.currentSpeed;
    const closing = Math.max(0, followerSpeedX / OPEN_WORLD_MOVEMENT_SCALE - speed);
    const transfer = TrafficCar.impactTransfer * (byBoss ? TrafficCar.bossImpactMultiplier : 1);
    let next = speed + (firstImpact ? closing * transfer : 0);
    if (!firstImpact && pushStartSpeedX !== undefined && closing > 0) {
      // Делим прирост скорости толкающей машины за кадр, без учёта торможения бота.
      const gain = Math.max(0, followerSpeedX - pushStartSpeedX);
      const sharedSpeed = followerSpeedX - gain * (1 - TrafficCar.pushAccelerationFactor);
      next = Math.max(speed, sharedSpeed / OPEN_WORLD_MOVEMENT_SCALE);
      this.pushedByThrottle = this.crashSpeed !== null;
    }
    if (this.crashSpeed !== null) this.crashSpeed = next;
    else if (next > speed) {
      if (this.tutorialSpeed !== null) this.tutorialSpeed = next;
      this.car.addForwardImpulse(next - speed);
    }
    // После удара передняя машина ненадолго отрывается от бампера задней машины.
    const rebound = firstImpact && this.isCivilian ? closing * TrafficCar.reboundFactor : 0;
    return (next - rebound) * OPEN_WORLD_MOVEMENT_SCALE;
  }

  private crashSpeed: number | null = null;
  private cutIn?: CutInResponse;
  private refusedChallenge = false;
  private performance!: CarPerformance;
  private preparation: { align: boolean } | null = null;
  private bossRaceMaximumKmh: number | null = null;
  private bossBuffSeconds = 0;
  aggressiveBoss = false;
  private chaseNitroTimer = 0;
  private nitroUses = 0;
  private nitroArmed = false;
  private passingBrakingPlayer = false;

  constructor(
    private readonly scene: Phaser.Scene, cameraLeft: number, screenWidth: number,
    private readonly spawnLane?: number,
    private readonly civilian?: { sprite: TrafficSprite; x: number; skin?: CarSprite }
  ) {
    this.spawn(civilian?.x ?? cameraLeft + screenWidth * TRAFFIC_INITIAL_SCREEN_RATIO);
  }

  get body(): Phaser.GameObjects.Image {
    return this.car.body;
  }

  get isCivilian(): boolean {
    return this.civilian !== undefined;
  }

  get isStoppingAfterCrash(): boolean {
    return this.crashSpeed !== null;
  }

  brakeAfterCrash(maximumX: number, leaderSpeedX: number): void {
    this.body.x = Math.min(this.body.x, maximumX);
    const speed = this.crashSpeed ?? this.tutorialSpeed ?? this.car.currentSpeed;
    if (this.crashSpeed === null) {
      this.car.setMarkerLights(true);
      this.cutIn?.destroy();
      this.cutIn = undefined;
      this.refusedChallenge = true;
    }
    this.crashSpeed = Math.max(0, Math.min(speed, leaderSpeedX / OPEN_WORLD_MOVEMENT_SCALE));
    this.isBraking = this.crashSpeed > 0;
  }

  get hasExpired(): boolean {
    return this.offscreenElapsed >= TRAFFIC_OFFSCREEN_SECONDS;
  }

  get maximumRaceKmh(): number {
    if (this.bossRaceMaximumKmh !== null) {
      return Math.min(SPEED_LIMIT_KMH, this.bossRaceMaximumKmh + this.slipstream * SLIPSTREAM.speedBonusKmh
        + (this.car.remainingNitroSeconds > 0 ? NITRO.speedBonusKmh : 0)
        + (this.bossBuffSeconds > 0 ? SPEED_BUFF.maxSpeedBonusKmh : 0));
    }
    return this.mode === 'race'
      ? this.tutorialRaceMaximumKmh ?? this.performance.maxKmh : this.performance.maxKmh;
  }

  get remainingBossBuffSeconds(): number {
    const nitro = this.car.remainingNitroSeconds;
    return nitro && this.bossBuffSeconds ? Math.min(nitro, this.bossBuffSeconds) : nitro || this.bossBuffSeconds;
  }

  get slipstream(): number { return this.car.slipstream; }

  updateSlipstream(inWake: boolean, seconds: number): void {
    const previous = this.slipstream;
    this.car.updateSlipstream(inWake, seconds);
    if (previous !== this.slipstream) this.setPreparationSpeed(this.maximumRaceKmh);
  }

  updateNitro(player: TrafficPlayerState, seconds: number): void {
    if (this.nitroUses >= NITRO.charges) return;
    const boss = this.state;
    const gap = boss.x + boss.length / 2 - player.x - player.length / 2;
    if (gap >= boss.length * BOSS_NITRO.resetCarLengths) this.nitroArmed = true;
    this.chaseNitroTimer = Math.max(0, this.chaseNitroTimer - seconds);
    if (this.aggressiveBoss && gap < -boss.length * PURSUIT.nitroGapLengths) {
      if (this.chaseNitroTimer > 0 || this.car.remainingNitroSeconds > 0 || this.isBraking) return;
      this.chaseNitroTimer = PURSUIT.nitroInterval;
    } else {
      if (!this.nitroArmed || gap > boss.length * BOSS_NITRO.triggerCarLengths) return;
      this.nitroArmed = false;
      if (gap < 0 || player.speedX <= boss.speedX || this.car.remainingNitroSeconds > 0) return;
    }
    if (Math.random() >= BOSS_NITRO.chance) return;
    this.nitroUses++;
    this.car.activateNitro();
    this.setPreparationSpeed(this.maximumRaceKmh);
  }

  collectBossBuff(duration: number = SPEED_BUFF.durationSeconds): void {
    if (this.bossRaceMaximumKmh === null) return;
    this.bossBuffSeconds = duration;
    this.car.setSpeedBuff(true);
    this.setPreparationSpeed(this.maximumRaceKmh);
  }

  advanceBossBuff(seconds: number): void {
    if (this.car.remainingNitroSeconds > 0) {
      this.car.advanceNitro(seconds);
      this.car.updateExhaust(seconds, false);
      if (!this.car.remainingNitroSeconds) this.setPreparationSpeed(this.maximumRaceKmh);
    }
    if (this.bossBuffSeconds === 0) return;
    this.bossBuffSeconds = Math.max(0, this.bossBuffSeconds - seconds);
    if (this.bossBuffSeconds === 0) {
      this.car.setSpeedBuff(false);
      this.setPreparationSpeed(this.maximumRaceKmh);
    }
  }

  // Сохраняем эту же машину, её скорость и характеристики; подбираем свободное место впереди.
  relocateAhead(cameraRight: number, vehicles: readonly TrafficPlayerState[]): void {
    let x = cameraRight + OPEN_WORLD_OPPONENT_RETURN.aheadDistance + this.body.displayWidth / 2;
    const lanes = this.laneChange.occupiedLanes;
    for (const vehicle of [...vehicles].sort((a, b) => a.x - b.x)) {
      if (!vehicle.occupiedLanes.some(lane => lanes.includes(lane))) continue;
      // Возвращаем соперника рядом с экраном. Тормозной путь быстрого игрока
      // здесь не нужен: он отодвигал цель далеко за правый край при выравнивании.
      const gap = (vehicle.length + this.body.displayWidth) / 2 + CIVILIAN_TRAFFIC.spawnClearance;
      if (Math.abs(vehicle.x - x) <= gap) x = vehicle.x + gap;
    }
    this.body.x = x;
    this.offscreenElapsed = 0;
    this.resetPassPlanning();
    this.car.updateMarkerLights(0);
    this.cutIn?.updateMarker();
  }

  setTutorialRaceBalance(playerMaximumKmh: number): void {
    this.tutorialRaceMaximumKmh = Math.min(this.performance.maxKmh,
      playerMaximumKmh * OPEN_WORLD_TUTORIAL_RACE.maximumSpeedRatio);
  }

  setTutorialSpeed(kmh: number | null): void {
    this.tutorialBrake = null;
    if (kmh === null) {
      this.tutorialSpeed = null;
      return;
    }
    this.tutorialSpeed = Phaser.Math.Clamp(kmh / KMH_PER_MPS * PIXELS_PER_METER, 0, this.car.maximumForwardSpeed);
    this.targetSpeed = this.tutorialSpeed;
    this.car.startDriving(this.tutorialSpeed);
    this.cutIn?.destroy();
    this.cutIn = undefined;
    this.offscreenElapsed = 0;
    this.isBraking = false;
  }

  setEncounterSpeed(speedX: number): void {
    this.tutorialSpeed = Math.max(0, speedX / OPEN_WORLD_MOVEMENT_SCALE);
    this.car.startDriving(this.tutorialSpeed, true);
  }

  limitRaceSpeed(worldSpeed: number): void {
    this.car.limitForwardSpeed(worldSpeed / OPEN_WORLD_MOVEMENT_SCALE);
  }

  returnFromSideImpact(before: TrafficPlayerState, time: number, normalY: number): void {
    const y = before.y + (this.body.y - before.y) * time;
    const angle = before.angle + (this.body.angle - before.angle) * time;
    this.laneChange.returnToLane(this.laneChange.collisionReturnLane ?? before.occupiedLanes[0],
      y, angle, normalY, this.state.speedX);
  }

  slowFromSideContact(speedLoss: number): void {
    if (this.tutorialSpeed !== null) this.tutorialSpeed = Math.max(0, this.tutorialSpeed - speedLoss);
    this.car.slowFromSideContact(speedLoss);
  }

  endEncounterDrive(): void {
    this.setTutorialSpeed(null);
    this.targetSpeed = this.cruiseMaxKmh / KMH_PER_MPS * PIXELS_PER_METER;
  }

  private get cruiseMaxKmh(): number {
    return Math.min(this.performance.maxKmh, this.civilian ? CIVILIAN_TRAFFIC.maxKmh : TRAFFIC_MAX_KMH);
  }

  brakeTutorialTo(kmh: number, decelerationKmhPerSecond: number): void {
    if (this.tutorialSpeed === null || decelerationKmhPerSecond <= 0) return;
    this.tutorialBrake = {
      minimumSpeed: Phaser.Math.Clamp(kmh / KMH_PER_MPS * PIXELS_PER_METER, 0, this.tutorialSpeed),
      deceleration: decelerationKmhPerSecond / KMH_PER_MPS * PIXELS_PER_METER,
    };
  }

  beginPreparation(): void {
    if (this.preparation) return;
    this.preparation = { align: false };
    this.cutIn?.destroy();
    this.cutIn = undefined;
    this.car.setBoost();
    this.offscreenElapsed = 0;
    this.resetPassPlanning();
    this.setPreparationSpeed(this.maximumRaceKmh);
  }

  setPreparationSpeed(kmh: number, align = false): void {
    if (!this.preparation) return;
    this.preparation.align = align;
    this.targetSpeed = Phaser.Math.Clamp(kmh, 0, this.maximumRaceKmh) / KMH_PER_MPS * PIXELS_PER_METER;
  }

  setBossPerformance(maxKmh: number, accelerationMultiplier: number): void {
    const { transmission } = this.performance;
    maxKmh = Math.min(maxKmh, SPEED_LIMIT_KMH);
    this.bossRaceMaximumKmh = maxKmh;
    this.car.setPerformance({
      ...this.performance,
      maxKmh,
      accelerationMultiplier: this.performance.accelerationMultiplier * accelerationMultiplier,
      transmission: transmission && {
        ...transmission,
        finalDrive: transmission.finalDrive * this.performance.maxKmh / maxKmh,
      },
    });
    this.setPreparationSpeed(this.maximumRaceKmh);
  }

  startRace(bossMaximumKmh?: number, bossAccelerationMultiplier = 1): void {
    if (!this.preparation || this.mode === 'race') return;
    this.mode = 'race';
    this.nitroArmed = false;
    this.nitroUses = 0;
    if (bossMaximumKmh !== undefined) {
      this.setBossPerformance(bossMaximumKmh, bossAccelerationMultiplier);
      this.car.startDriving(this.car.currentSpeed, true);
    } else {
      this.setPreparationSpeed(this.maximumRaceKmh);
    }
    if (this.tutorialRaceMaximumKmh !== null) {
      this.car.setPerformance({ ...this.performance, maxKmh: this.tutorialRaceMaximumKmh,
        accelerationMultiplier: this.performance.accelerationMultiplier * OPEN_WORLD_TUTORIAL_RACE.accelerationMultiplier });
    } else {
      this.cutIn = new CutInResponse(this.scene, this.car, this.laneChange, this.brakes, bossMaximumKmh !== undefined);
    }
    this.resetPassPlanning();
  }

  finishRace(): void {
    this.cutIn?.destroy();
    this.cutIn = undefined;
    this.mode = 'traffic';
    this.car.advanceNitro(NITRO.seconds);
    this.car.updateExhaust(CAR_EXHAUST.flashSeconds, false);
    this.preparation = null;
    this.tutorialRaceMaximumKmh = null;
    this.bossRaceMaximumKmh = null;
    this.aggressiveBoss = false;
    this.chaseNitroTimer = 0;
    this.car.resetSlipstream();
    this.bossBuffSeconds = 0;
    this.car.setSpeedBuff(false);
    this.passingBrakingPlayer = false;
    this.car.setPerformance(this.performance);
    this.car.setBoost();
    this.brakes.forceMultiplier = 1;
    this.reactionIncident = false;
    this.reactionDelayRemaining = 0;
    this.offscreenElapsed = 0;
    this.resetPassPlanning();
    this.chooseTargetSpeed();
    if (!this.civilian) this.cutIn = new CutInResponse(this.scene, this.car, this.laneChange, this.brakes);
  }

  get hasRefusedChallenge(): boolean {
    return this.refusedChallenge;
  }

  get isReplyingToChallenge(): boolean {
    return this.car.areMarkerLightsEnabled;
  }

  replyToChallenge(guaranteedAcceptance = false): boolean {
    if (this.refusedChallenge) return false;
    const accepted = guaranteedAcceptance || Phaser.Math.FloatBetween(0, 1) < OPEN_WORLD_RACE_ACCEPT_CHANCE;
    this.refusedChallenge = !accepted;
    this.car.flashMarkerLights(accepted ? OPEN_WORLD_RACE_ACCEPT_BLINKS : OPEN_WORLD_RACE_REFUSE_BLINKS);
    return accepted;
  }

  destroy(): void {
    this.groundShadow?.destroy();
    this.body.destroy();
    this.cutIn?.destroy();
  }

  private get cutInPhase(): CutInResponse['phase'] {
    return this.cutIn?.phase ?? null;
  }

  private get desiredSpeedMultiplier(): number {
    return this.cutIn?.desiredSpeedMultiplier ?? 1;
  }

  private get drivingSpeedMultiplier(): number {
    return this.cutIn?.drivingSpeedMultiplier ?? 1;
  }

  get occupiedLanes(): readonly number[] { return this.laneChange.occupiedLanes; }

  get state(): TrafficPlayerState {
    return {
      x: this.body.x, y: this.body.y, speedX: (this.crashSpeed ?? this.tutorialSpeed ?? this.car.currentSpeed) * OPEN_WORLD_MOVEMENT_SCALE,
      length: this.body.displayWidth, width: this.body.displayHeight, angle: this.body.angle,
      occupiedLanes: this.laneChange.occupiedLanes, braking: this.isBraking,
      brakeMultiplier: this.brakes.forceMultiplier,
    };
  }

  update(
    seconds: number, cameraLeft: number, screenWidth: number, player: TrafficPlayerState,
    vehicles: readonly TrafficPlayerState[] = [], allowRespawn = true, selfIndex = -1
  ): void {
    this.justLanded = false;
    if (this.ramHealth === 50 && !this.isStoppingAfterCrash) {
      this.smokeDelay -= seconds;
      if (this.smokeDelay <= 0) {
        this.smokeDelay = 0.15;
        const x = this.body.x + this.body.displayWidth * 0.32;
        const puff = this.scene.add.circle(x, this.body.y, 5, 0x8995a4, 0.55).setDepth(this.body.depth + 1);
        this.scene.tweens.add({ targets: puff, x: x - 16, scale: 2, alpha: 0,
          duration: 450, onComplete: () => puff.destroy() });
      }
    }
    if (this.crashSpeed !== null) {
      const movement = this.pushedByThrottle ? { speed: this.crashSpeed, distance: this.crashSpeed * seconds }
        : coast(this.crashSpeed, seconds, OPEN_WORLD_BRAKE_FORCE + OPEN_WORLD_FRICTION);
      this.pushedByThrottle = false;
      this.crashSpeed = movement.speed;
      this.isBraking = movement.speed > 0;
      this.body.x += movement.distance * OPEN_WORLD_MOVEMENT_SCALE;
      if (this.groundShadow) {
        this.flightRemaining = Math.max(0, this.flightRemaining - seconds);
        this.groundShadow.x = this.body.x;
        const lift = Math.sin(Math.PI * this.flightRemaining / TrafficCar.flightSeconds);
        this.body.setOrigin(0.5, 0.5 + lift * 0.85);
        if (!this.airborne) {
          this.justLanded = true;
          this.car.setMarkerLights(true);
          this.groundShadow.destroy();
          this.groundShadow = undefined;
          this.body.setDepth(this.body.depth - 5);
          for (let i = 0; i < 7; i++) {
            const spark = this.scene.add.rectangle(this.body.x, this.body.y, 9, 2, 0xffda73).setDepth(this.body.depth + 1);
            this.scene.tweens.add({ targets: spark, x: spark.x - 20 - Math.random() * 45,
              y: spark.y + (Math.random() - 0.5) * 40, alpha: 0, duration: 240, onComplete: () => spark.destroy() });
          }
        }
      }
      this.car.updateMarkerLights(seconds);
      return;
    }
    if (this.tutorialSpeed !== null) {
      let distance = this.tutorialSpeed * seconds;
      if (this.tutorialBrake) {
        const { minimumSpeed, deceleration } = this.tutorialBrake;
        const movement = coast(this.tutorialSpeed - minimumSpeed, seconds, deceleration);
        this.tutorialSpeed = minimumSpeed + movement.speed;
        distance = minimumSpeed * seconds + movement.distance;
        this.car.limitForwardSpeed(this.tutorialSpeed);
        this.isBraking = this.tutorialSpeed > minimumSpeed;
      }
      this.body.x += distance * OPEN_WORLD_MOVEMENT_SCALE;
      this.car.updateMarkerLights(seconds);
      return;
    }
    this.vehicles = selfIndex >= 0 ? vehicles : [player, ...vehicles];
    this.selfIndex = selfIndex;
    if (this.civilian && !this.preparation) this.updateCivilianSpeed(seconds);
    const previousPhase = this.cutInPhase;
    const slowdownExpired = this.cutIn?.observe(seconds, player, {
      targetSpeed: this.targetSpeed, playerAhead: this.hasPlayerAhead(player),
      touching: this.touchesCar(player), followingSpeed: this.followingSpeed(player),
      playerFrontX: player.x + this.halfSize(player.length, player.width, player.angle).x,
    }) ?? false;
    if (this.cutInPhase !== previousPhase) this.resetPassPlanning();
    this.brakes.forceMultiplier = 1;
    const leaderIndex = this.vehicles.reduce((nearest, vehicle, index) =>
      index !== selfIndex && this.hasPlayerAhead(vehicle) && (nearest < 0 || vehicle.x < this.vehicles[nearest].x) ? index : nearest, -1);
    if (leaderIndex !== this.leaderIndex) this.resetPassPlanning();
    this.leaderIndex = leaderIndex;
    const leader = this.vehicles[leaderIndex] ?? player;
    if (this.bossRaceMaximumKmh !== null) {
      const playerFront = player.x + this.halfSize(player.length, player.width, player.angle).x;
      const bossRear = this.body.x - this.halfSize(this.body.displayWidth, this.body.displayHeight, this.body.angle).x;
      this.passingBrakingPlayer = bossRear < playerFront && (player.braking || this.passingBrakingPlayer);
    }
    // Нулевой слот занимает игрок. Толкать можно только попутный трафик.
    const behindTraffic = this.bossRaceMaximumKmh !== null && leaderIndex > 0 && !this.laneChange.isActive;
    const attack = this.passingBrakingPlayer && leaderIndex === 0;
    const reactionPending = this.cutIn?.reactionPending ?? false;
    const situation = this.assessTraffic(seconds, leader, slowdownExpired || reactionPending, attack);
    if (this.cutIn?.updateWindow(seconds, situation, slowdownExpired)) this.resetPassPlanning();
    let speedLimit = situation.speedLimit;
    const actionReady = (this.cutIn?.prepareAction(seconds, situation) ?? true) || attack;
    if (situation.pass && actionReady) {
      const minimumKmh = this.cutIn?.minimumManeuverKmh ?? OPEN_WORLD_LANE_CHANGE_MIN_KMH;
      if (this.laneChange.tryStart(situation.pass.direction, undefined, minimumKmh)) {
        if (situation.pass.lanes === 2) this.laneChange.tryExtend(situation.pass.direction);
        this.activePass = situation.pass;
        this.cutIn?.startPass();
        this.passSpeed = this.car.currentSpeed;
        this.scheduleLaneWish();
        this.resetPassPlanning();
      } else {
        speedLimit = this.followingSpeed(leader);
      }
    } else if (situation.pass) {
      // Пока реакция отложена, сохраняем безопасную дистанцию до машины впереди.
      speedLimit = this.followingSpeed(leader);
    } else if (this.aggressiveBoss && leaderIndex < 0 && !this.laneChange.isActive) {
      this.seekSlipstream(player);
    } else if (this.preparation?.align && !this.laneChange.isActive) {
      this.alignBeside(player);
    } else if (leaderIndex < 0 && this.cutInPhase === null && !this.preparation) {
      this.updateLaneChoice(seconds);
    }
    if (this.passSpeed !== null && this.laneChange.isActive
      && (this.activePass?.lanes === 2 || this.hasPlayerAhead(leader))) {
      // До освобождения полосы сохраняем скорость начала манёвра, на которой построен прогноз.
      speedLimit = Math.min(speedLimit ?? this.passSpeed, this.passSpeed);
    } else {
      this.passSpeed = null;
    }
    const response = this.cutIn?.applyDriving(situation, speedLimit, actionReady,
      () => this.vehicles.every((vehicle, index) => index === this.selfIndex || !this.hasPlayerAhead(vehicle)
        || this.followingSpeed(vehicle) >= this.targetSpeed * this.desiredSpeedMultiplier));
    const creatingGap = response?.creatingGap ?? false;
    if (response) speedLimit = response.speedLimit;
    if (behindTraffic && (situation.blocked || situation.needsGap)) speedLimit = undefined;
    const needsBrake = speedLimit !== undefined && this.car.currentSpeed > speedLimit;
    const ready = this.updateReaction(seconds, needsBrake, speedLimit === undefined);
    const drivingLimit = ready || creatingGap ? speedLimit : undefined;
    if (this.cutIn) this.cutIn.drive(seconds, part => this.updateDriving(part, drivingLimit));
    else this.updateDriving(seconds, drivingLimit);

    this.car.updateMarkerLights(seconds);
    const halfWidth = this.body.displayWidth / 2;
    const visible = this.body.x + halfWidth >= cameraLeft
      && this.body.x - halfWidth <= cameraLeft + screenWidth;
    this.offscreenElapsed = visible || this.preparation ? 0 : this.offscreenElapsed + seconds;
    if (this.hasExpired && !this.civilian && allowRespawn) {
      this.spawn(cameraLeft + screenWidth + TRAFFIC_SPAWN_AHEAD_DISTANCE);
    }
    this.cutIn?.updateMarker();
  }

  private alignBeside(player: TrafficPlayerState): void {
    if (player.occupiedLanes.length !== 1) return;
    const playerLane = player.occupiedLanes[0];
    if (Math.abs(this.laneChange.lane - playerLane) === 1) return;
    const lanes = [playerLane - 1, playerLane + 1]
      .filter(lane => lane >= 0 && lane < ROAD_LANE_COUNT)
      .sort((a, b) => Math.abs(a - this.laneChange.lane) - Math.abs(b - this.laneChange.lane));
    for (const lane of lanes) {
      if (!this.vehicles.every((vehicle, index) => index === this.selfIndex || this.isLaneSafe(lane, vehicle))) continue;
      if (this.laneChange.tryStart(lane < this.laneChange.lane ? -1 : 1)) {
        this.resetPassPlanning();
        break;
      }
    }
  }

  private seekSlipstream(player: TrafficPlayerState): void {
    if (player.braking || player.speedX <= 0 || player.occupiedLanes.length !== 1 || this.slipstream > 0) return;
    const lane = player.occupiedLanes[0];
    const direction = lane - this.laneChange.lane;
    if (Math.abs(direction) !== 1) return;
    const gap = player.x - this.body.x - (player.length + this.body.displayWidth) / 2;
    const closing = this.car.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE - player.speedX;
    const duration = this.laneChange.durationForSpeed(this.car.currentSpeed);
    // Не ныряем за игрока, если уже успеваем обогнать его до получения бонуса.
    const projected = gap - closing * duration;
    if (gap <= 0 || projected > SLIPSTREAM.rangeMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE
      || projected < TRAFFIC_OVERTAKE_GAP + Math.max(0, closing) * (SLIPSTREAM.activationSeconds + duration)) return;
    if (this.vehicles.every((vehicle, i) => i === this.selfIndex || this.isLaneSafe(lane, vehicle))
      && this.laneChange.tryStart(direction < 0 ? -1 : 1)) this.resetPassPlanning();
  }

  private updateDriving(seconds: number, speedLimit?: number): void {
    const step = OPEN_WORLD_RACE_PREPARATION.speedControlStepSeconds;
    if (this.preparation?.align && seconds > step) {
      for (let remaining = seconds; remaining > 0;) {
        const part = Math.min(step, remaining);
        this.updateDriving(part, speedLimit);
        remaining -= part;
      }
      return;
    }
    const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    const speedMultiplier = this.drivingSpeedMultiplier;
    const targetSpeed = this.targetSpeed * speedMultiplier;
    const limited = speedLimit !== undefined && speedLimit < targetSpeed;
    if (!this.civilian && !this.preparation) {
      if (limited || this.cutInPhase !== null) this.isCruising = false;
      if (!limited && this.cutInPhase === null && !this.isCruising
        && Math.abs(this.targetSpeed - this.car.currentSpeed) <= tolerance) {
        this.isCruising = true;
      }
      if (this.isCruising) {
        this.cruiseRemaining -= seconds;
        if (this.cruiseRemaining <= 0) this.chooseTargetSpeed();
      }
    }

    const difference = Math.min(targetSpeed, speedLimit ?? targetSpeed) - this.car.currentSpeed;
    const brake = difference < -tolerance || speedLimit === 0 && this.car.currentSpeed > 0;
    this.isBraking = brake;
    const gas = !brake && difference > tolerance;
    const shiftUp = gas && this.car.shouldShiftUp;
    const shiftDown = this.car.shouldShiftDown;
    const wasChanging = this.laneChange.isActive;
    this.laneChange.update(seconds, gas, brake, shiftUp, shiftDown);
    if (wasChanging && !this.laneChange.isActive) {
      this.activePass = null;
      this.passSpeed = null;
      this.resetPassPlanning();
      this.cutIn?.finishPass();
    }
  }

  private assessTraffic(seconds: number, player: TrafficPlayerState, passNow = false, attack = false): TrafficSituation {
    if (!this.hasPlayerAhead(player)) {
      this.resetPassPlanning();
      return {};
    }
    const gap = player.x - this.body.x - (player.length + this.body.displayWidth) / 2;
    const closingSpeed = Math.max(0, this.car.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE - player.speedX);
    const duration = this.laneChange.isActive ? this.laneChange.remainingSeconds
      : this.laneChange.durationForSpeed(this.car.currentSpeed);
    const checkDistance = Math.max(TRAFFIC_OVERTAKE_CHECK_MIN_DISTANCE,
      closingSpeed * (duration + TRAFFIC_OVERTAKE_CHECK_EXTRA_SECONDS));
    if (gap > checkDistance) {
      this.resetPassPlanning();
      // Если обе соседние полосы заняты, тормозной путь может быть длиннее зоны прогноза.
      if (!this.hasFreeAdjacentLane(player)) return { speedLimit: this.followingSpeed(player), blocked: true };
      // После ожидания окно могло открыться уже на большом зазоре: заканчиваем ответный манёвр.
      if (this.cutInPhase !== 'waiting') return {};
    }
    if (this.civilian && this.mode === 'traffic' && !this.laneChange.isActive && !this.wantsToPass(player)) {
      this.resetPassPlanning();
      return { speedLimit: this.followingSpeed(player) };
    }
    const minimumKmh = this.cutIn?.minimumManeuverKmh ?? OPEN_WORLD_LANE_CHANGE_MIN_KMH;
    const laneSpeed = minimumKmh / KMH_PER_MPS * PIXELS_PER_METER;
    if (!this.laneChange.isActive && this.car.currentSpeed < laneSpeed && this.hasFreeAdjacentLane(player)) {
      // После остановки сначала набираем разрешённую скорость перестроения.
      const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
      return { speedLimit: laneSpeed + tolerance * 2 };
    }
    if (!attack && this.cutInPhase !== 'observing' && this.cutInPhase !== 'waiting'
      && !this.wantsToPass(player) && closingSpeed === 0 && !player.braking) {
      this.resetPassPlanning();
      return {};
    }

    this.passCheckRemaining -= seconds;
    const lanes = this.vehicles.map((vehicle, index) => index === this.selfIndex ? '' : vehicle.occupiedLanes.join(',')).join('|');
    if (passNow || this.passCheckRemaining <= 0 || player.braking !== this.lastPlayerBraking || lanes !== this.lastPlayerLanes) {
      this.passPlans = [];
      if (this.laneChange.isActive && this.activePass) {
        this.passPlans.push(this.predictPass(player, this.activePass.direction, seconds,
          this.car.currentSpeed, this.activePass.lanes));
      } else {
        const first = this.chooseLaneDirection();
        const directions: (-1 | 1)[] = [first, first === -1 ? 1 : -1];
        const laneCounts: (1 | 2)[] = this.aggressiveBoss || this.cutInPhase !== null ? [1, 2] : [1];
        for (const direction of directions) for (const count of laneCounts) {
          const lane = this.laneChange.lane + direction * count;
          if (lane < 0 || lane >= ROAD_LANE_COUNT) continue;
          this.passPlans.push(this.predictPass(player, direction, seconds, this.car.currentSpeed, count));
        }
      }
      this.passCheckRemaining = this.aggressiveBoss ? PURSUIT.checkInterval : TRAFFIC_OVERTAKE_CHECK_INTERVAL_SECONDS;
      this.passGapAtCheck = gap;
      this.lastPlayerBraking = player.braking;
      this.lastPlayerLanes = lanes;
    }
    if (this.laneChange.isActive) {
      // Прогноз хранит дистанцию на момент расчёта; учитываем уже пройденную часть манёвра.
      const consumedGap = this.passGapAtCheck - gap;
      return this.passPlans.some(plan => gap >= Math.max(0, plan.minimumGap - consumedGap))
        ? {} : { speedLimit: this.followingSpeed(player) };
    }
    const available = this.passPlans.filter(plan => this.isPassRouteFree(plan, player));
    const gapPlans = available.length > 0 ? available : this.passPlans;
    const needsGap = gap < Math.min(...gapPlans.map(plan => plan.minimumGap));
    if (available.length === 0) {
      return { speedLimit: this.followingSpeed(player), needsGap, blocked: true };
    }
    // Двойной маршрут полезен, если одинарный выводит за следующую медленную машину.
    available.sort((a, b) => Number(this.laneObstructedAfterPass(a)) - Number(this.laneObstructedAfterPass(b))
      || a.lanes - b.lanes);
    // Вплотную к бамперу уже нет запаса на поворот. Свободный маршрут
    // проверен выше, а продольное движение ограничит контакт кузовов.
    if (this.bossRaceMaximumKmh !== null && this.leaderIndex > 0 && gap <= TRAFFIC_FOLLOW_MIN_GAP
      && !this.laneChange.isActive && this.car.currentSpeed >= laneSpeed) return { pass: available[0] };
    const eligible = available.filter(plan => attack || passNow || this.cutInPhase === 'observing'
      || this.cutInPhase === 'waiting' || gap <= plan.startGap + (this.aggressiveBoss ? closingSpeed * PURSUIT.passLeadSeconds : 0));
    if (eligible.length === 0) return {};
    for (const plan of eligible) {
      if (gap < plan.minimumGap) continue;
      // Перед самым началом проверяем свежие скорости и положение кузовов.
      const currentPlan = this.predictPass(player, plan.direction, seconds, this.car.currentSpeed, plan.lanes);
      Object.assign(plan, currentPlan);
      if (gap >= currentPlan.minimumGap) return { pass: currentPlan };
    }
    return { speedLimit: this.followingSpeed(player), needsGap: true };
  }

  private predictPass(
    player: TrafficPlayerState, direction: -1 | 1, seconds: number, speed = this.car.currentSpeed, lanes: 1 | 2 = 1
  ): PassPlan {
    const duration = this.laneChange.isActive ? this.laneChange.remainingSeconds
      : this.laneChange.durationForSpeed(speed, lanes);
    const leader = this.halfSize(player.length, player.width, player.angle);
    const initialHalfLengths = (player.length + this.body.displayWidth) / 2;
    let minimumGap = 0;
    for (let step = 0; step <= TRAFFIC_OVERTAKE_PREDICTION_STEPS; step++) {
      const time = duration * step / TRAFFIC_OVERTAKE_PREDICTION_STEPS;
      const pose = this.laneChange.preview(time, direction, speed, lanes);
      const own = this.halfSize(this.body.displayWidth, this.body.displayHeight, pose.angle);
      if (Math.abs(pose.y - player.y) >= own.y + leader.y) continue;
      minimumGap = Math.max(minimumGap,
        this.predictCarTravel(time, speed) - this.predictPlayerTravel(player, time) + own.x + leader.x - initialHalfLengths);
    }
    const closingSpeed = Math.max(0, speed * OPEN_WORLD_MOVEMENT_SCALE - player.speedX);
    // Между отсчётами прогноза остаётся небольшой запас до границы кузовов.
    minimumGap += closingSpeed * duration / TRAFFIC_OVERTAKE_PREDICTION_STEPS;
    const reserve = Math.max(0, TRAFFIC_OVERTAKE_SAFETY_MARGIN
      + closingSpeed * TRAFFIC_OVERTAKE_CHECK_INTERVAL_SECONDS - TRAFFIC_OVERTAKE_DISTANCE_OFFSET);
    // Начинаем за один кадр до минимальной границы, даже когда дополнительный запас убран.
    return { direction, lanes, minimumGap,
      startGap: Math.max(TRAFFIC_OVERTAKE_GAP, minimumGap + reserve + closingSpeed * seconds) };
  }

  private predictCarTravel(seconds: number, currentSpeed = this.car.currentSpeed): number {
    const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    const speed = Math.max(0, currentSpeed, this.passSpeed ?? 0) + tolerance;
    return speed * seconds * OPEN_WORLD_MOVEMENT_SCALE;
  }

  private predictPlayerTravel(player: TrafficPlayerState, seconds: number): number {
    if (player.speedX <= 0) return player.speedX * seconds;
    const deceleration = (OPEN_WORLD_FRICTION
      + (player.braking ? OPEN_WORLD_BRAKE_FORCE * (player.brakeMultiplier ?? 1) : 0)) * OPEN_WORLD_MOVEMENT_SCALE;
    const moving = Math.min(seconds, player.speedX / deceleration);
    return player.speedX * moving - deceleration * moving ** 2 / 2;
  }

  private followingSpeed(player: TrafficPlayerState): number {
    const gap = player.x - this.body.x - (player.length + this.body.displayWidth) / 2;
    const distance = Math.max(0, gap - TRAFFIC_FOLLOW_MIN_GAP);
    const leaderSpeed = Math.max(0, player.speedX);
    // При длинном торможении тормоза могут нагреться: планируем по минимальной эффективности.
    const efficiency = Math.min(this.brakes.efficiency, OPEN_WORLD_BRAKE_MIN_EFFICIENCY);
    const deceleration = (OPEN_WORLD_FRICTION + OPEN_WORLD_BRAKE_FORCE * this.brakes.forceMultiplier * efficiency)
      * OPEN_WORLD_MOVEMENT_SCALE;
    const delay = OPEN_WORLD_BRAKE_BUILDUP_SECONDS;
    const leaderStop = leaderSpeed ** 2
      / (2 * (OPEN_WORLD_FRICTION + OPEN_WORLD_BRAKE_FORCE * (player.brakeMultiplier ?? 1)) * OPEN_WORLD_MOVEMENT_SCALE);
    const available = distance + (player.braking ? leaderStop : 0);
    const closingLimit = Math.sqrt((deceleration * delay) ** 2 + 2 * deceleration * available) - deceleration * delay;
    const safeSpeed = player.braking ? closingLimit : leaderSpeed + closingLimit;
    const approachSpeed = leaderSpeed + distance / TRAFFIC_FOLLOW_ADJUST_SECONDS;
    return Math.max(0, Math.min(safeSpeed, approachSpeed)) / OPEN_WORLD_MOVEMENT_SCALE;
  }

  private halfSize(length: number, width: number, angle: number): { x: number; y: number } {
    const radians = angle * Math.PI / 180;
    const cosine = Math.abs(Math.cos(radians));
    const sine = Math.abs(Math.sin(radians));
    return { x: (length * cosine + width * sine) / 2, y: (length * sine + width * cosine) / 2 };
  }

  private touchesCar(player: TrafficPlayerState): boolean {
    const dx = player.x - this.body.x;
    const dy = player.y - this.body.y;
    // Проверяем проекции на продольную и поперечную оси каждой машины.
    // Разделение хотя бы по одной оси означает, что повёрнутые прямоугольники не касаются.
    for (const angle of [this.body.angle, player.angle]) {
      const radians = angle * Math.PI / 180;
      const cosine = Math.cos(radians);
      const sine = Math.sin(radians);
      const own = this.halfSize(this.body.displayWidth, this.body.displayHeight, this.body.angle - angle);
      const other = this.halfSize(player.length, player.width, player.angle - angle);
      if (Math.abs(dx * cosine + dy * sine) > own.x + other.x
        || Math.abs(-dx * sine + dy * cosine) > own.y + other.y) return false;
    }
    return true;
  }

  private hasFreeAdjacentLane(player: TrafficPlayerState): boolean {
    return [-1, 1].some(direction => this.isTargetLaneFree(this.laneChange.lane + direction, player));
  }

  private isPassRouteFree(plan: PassPlan, leader: TrafficPlayerState): boolean {
    for (let step = 1; step <= plan.lanes; step++) {
      if (!this.isTargetLaneFree(this.laneChange.lane + plan.direction * step, leader, plan.lanes)) return false;
    }
    return true;
  }

  private laneObstructedAfterPass(plan: PassPlan): boolean {
    const lane = this.laneChange.lane + plan.direction * plan.lanes;
    const duration = this.laneChange.durationForSpeed(this.car.currentSpeed, plan.lanes);
    const ownX = this.body.x + this.predictCarTravel(duration);
    const desiredSpeed = this.targetSpeed * (this.cutIn?.overtakeSpeedMultiplier ?? 1)
      * OPEN_WORLD_MOVEMENT_SCALE;
    return this.vehicles.some((vehicle, index) => {
      if (index === this.selfIndex) return false;
      if (!vehicle.occupiedLanes.includes(lane) || vehicle.speedX >= desiredSpeed) return false;
      const gap = vehicle.x + this.predictPlayerTravel(vehicle, duration) - ownX
        - (vehicle.length + this.body.displayWidth) / 2;
      const distance = Math.max(TRAFFIC_OVERTAKE_CHECK_MIN_DISTANCE,
        (desiredSpeed - vehicle.speedX) * (duration + TRAFFIC_OVERTAKE_CHECK_EXTRA_SECONDS));
      return gap >= 0 && gap <= distance;
    });
  }

  private isTargetLaneFree(lane: number, leader: TrafficPlayerState, lanes: 1 | 2 = 1): boolean {
    if (lane < 0 || lane >= ROAD_LANE_COUNT || leader.occupiedLanes.includes(lane)) return false;
    return this.vehicles.every((vehicle, index) => index === this.selfIndex || !vehicle.occupiedLanes.includes(lane) || this.isLaneSafe(lane, vehicle, lanes));
  }

  private resetPassPlanning(): void {
    this.passPlans = [];
    this.passCheckRemaining = 0;
    this.lastPlayerLanes = '';
  }

  private updateReaction(seconds: number, needsBrake: boolean, clear: boolean): boolean {
    if (clear) {
      this.reactionIncident = false;
      this.reactionDelayRemaining = 0;
      return true;
    }
    if (needsBrake && !this.reactionIncident) {
      this.reactionIncident = true;
      const mistake = Phaser.Math.FloatBetween(0, 1) < TRAFFIC_REACTION_MISTAKE_CHANCE;
      this.reactionDelayRemaining = mistake
        ? Phaser.Math.FloatBetween(TRAFFIC_REACTION_DELAY_MIN_SECONDS, TRAFFIC_REACTION_DELAY_MAX_SECONDS) : 0;
    }
    const delayed = this.reactionDelayRemaining > 0;
    this.reactionDelayRemaining = Math.max(0, this.reactionDelayRemaining - seconds);
    return !delayed;
  }

  private hasPlayerAhead(player: TrafficPlayerState): boolean {
    const own = this.halfSize(this.body.displayWidth, this.body.displayHeight, this.body.angle);
    const leader = this.halfSize(player.length, player.width, player.angle);
    return player.x > this.body.x && Math.abs(player.y - this.body.y) < own.y + leader.y;
  }

  private wantsToPass(player: TrafficPlayerState): boolean {
    if (!this.hasPlayerAhead(player)) return false;
    const desiredSpeed = this.targetSpeed * this.desiredSpeedMultiplier
      * OPEN_WORLD_MOVEMENT_SCALE;
    return desiredSpeed > player.speedX;
  }

  private updateLaneChoice(seconds: number): void {
    this.laneRetryRemaining = Math.max(0, this.laneRetryRemaining - seconds);
    if (this.laneChange.isActive) return;
    if (this.civilian || !TRAFFIC_RANDOM_LANE_CHANGES_ENABLED) return;
    if (this.desiredLane === null) {
      this.laneWishRemaining -= seconds;
      if (this.laneWishRemaining > 0) return;
      this.desiredLane = this.laneChange.lane + this.chooseLaneDirection();
      this.laneRetryRemaining = 0;
    }
    if (this.laneRetryRemaining > 0) return;
    this.laneRetryRemaining = TRAFFIC_LANE_CHANGE_INTERVAL_SECONDS;
    const direction = this.desiredLane < this.laneChange.lane ? -1 : 1;
    const targetLane = this.desiredLane;
    if (this.vehicles.every((vehicle, index) => index === this.selfIndex || this.isLaneSafe(targetLane, vehicle))
      && this.laneChange.tryStart(direction)) this.scheduleLaneWish();
  }

  private chooseLaneDirection(): -1 | 1 {
    const lane = this.laneChange.lane;
    return lane === 0 ? 1 : lane === ROAD_LANE_COUNT - 1 ? -1
      : Phaser.Math.Between(0, 1) === 0 ? -1 : 1;
  }

  private scheduleLaneWish(): void {
    this.desiredLane = null;
    this.laneWishRemaining = Phaser.Math.FloatBetween(TRAFFIC_LANE_WISH_MIN_SECONDS, TRAFFIC_LANE_WISH_MAX_SECONDS);
  }

  private isLaneSafe(targetLane: number, player: TrafficPlayerState, lanes: 1 | 2 = 1): boolean {
    // Обе полосы манёвра считаем занятыми; у игрока тоже учитывается его перестроение.
    if (!player.occupiedLanes.some(lane => lane === targetLane || lane === this.laneChange.lane)) return true;
    const duration = this.laneChange.durationForSpeed(this.car.currentSpeed, lanes);
    const relativeSpeed = player.speedX - this.car.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE;
    const gapNow = player.x - this.body.x;
    const gapAtEnd = gapNow + relativeSpeed * duration;
    // Проверяем весь интервал: машины могут поравняться посреди перестроения.
    const closestGap = gapNow * gapAtEnd <= 0 ? 0 : Math.min(Math.abs(gapNow), Math.abs(gapAtEnd));
    const margin = TRAFFIC_LANE_CHANGE_SAFE_GAP + Math.abs(relativeSpeed) * TRAFFIC_LANE_CHANGE_REACTION_SECONDS;
    const ownHalfLength = lanes === 2 ? Math.hypot(this.body.displayWidth, this.body.displayHeight) / 2
      : this.body.displayWidth / 2;
    const otherHalfLength = lanes === 2 ? Math.hypot(player.length, player.width) / 2 : player.length / 2;
    const safeGap = ownHalfLength + otherHalfLength + margin * (this.aggressiveBoss ? PURSUIT.laneMarginRatio : 1);
    return closestGap > safeGap;
  }

  private updateCivilianSpeed(seconds: number): void {
    this.cruiseRemaining -= seconds;
    if (this.cruiseRemaining > 0) return;
    this.cruiseRemaining = Phaser.Math.FloatBetween(
      CIVILIAN_TRAFFIC.speedChangeMinSeconds, CIVILIAN_TRAFFIC.speedChangeMaxSeconds
    );
    if (Phaser.Math.FloatBetween(0, 1) >= CIVILIAN_TRAFFIC.speedChangeChance) return;
    const change = Phaser.Math.Between(0, 1) === 0 ? -1 : 1;
    const kmh = this.targetSpeed / PIXELS_PER_METER * KMH_PER_MPS;
    this.targetSpeed = Phaser.Math.Clamp(kmh + change * CIVILIAN_TRAFFIC.speedChangeStepKmh,
      CIVILIAN_TRAFFIC.minKmh, this.cruiseMaxKmh) / KMH_PER_MPS * PIXELS_PER_METER;
    this.resetPassPlanning();
  }

  private chooseTargetSpeed(initialSpeed?: number): void {
    const max = this.cruiseMaxKmh;
    const min = Math.min(max, this.civilian ? CIVILIAN_TRAFFIC.minKmh : TRAFFIC_MIN_KMH);
    this.targetSpeed = initialSpeed ?? Phaser.Math.FloatBetween(min, max) / KMH_PER_MPS * PIXELS_PER_METER;
    this.cruiseRemaining = this.civilian
      ? Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.speedChangeMinSeconds, CIVILIAN_TRAFFIC.speedChangeMaxSeconds)
      : Phaser.Math.FloatBetween(TRAFFIC_CRUISE_MIN_SECONDS, TRAFFIC_CRUISE_MAX_SECONDS);
    this.isCruising = false;
  }

  private spawn(x: number): void {
    const sprite = this.civilian?.sprite ?? 'rival-red';
    const skin = this.civilian?.skin ?? sprite;
    const length = getCarSize(this.scene, skin).width;
    const preferredLane = this.spawnLane ?? Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
    const lanes = Array.from({ length: ROAD_LANE_COUNT }, (_, index) => (preferredLane + index) % ROAD_LANE_COUNT);
    const laneIndex = lanes.find(lane => this.vehicles.every((vehicle, index) => index === this.selfIndex ||
      !vehicle.occupiedLanes.includes(lane)
      || Math.abs(vehicle.x - x) > this.spawnGap(vehicle, x, length))) ?? preferredLane;
    for (const vehicle of this.vehicles.filter((_, index) => index !== this.selfIndex).sort((a, b) => a.x - b.x)) {
      // Появляющейся на скорости машине нужен запас больше зазора обычного перестроения.
      const gap = this.spawnGap(vehicle, x, length);
      if (vehicle.occupiedLanes.includes(laneIndex) && Math.abs(vehicle.x - x) <= gap) x = vehicle.x + gap;
    }
    this.cutIn?.destroy();
    this.car?.body.destroy();
    this.brakes = new Brakes();
    this.car = new PlayerCar(
      this.scene, x, GAME_VIEW_HEIGHT / 2,
      this.brakes, OPEN_WORLD_MOVEMENT_SCALE, skin
    );
    const { maxKmh, accelerationMultiplier, shiftSeconds, ...drivetrain } = TRAFFIC_CAR_PROFILES[sprite];
    this.performance = {
      ...drivetrain,
      maxKmh: Phaser.Math.FloatBetween(maxKmh[0], maxKmh[1]),
      accelerationMultiplier: Phaser.Math.FloatBetween(accelerationMultiplier[0], accelerationMultiplier[1]),
      shiftSeconds: Phaser.Math.FloatBetween(shiftSeconds[0], shiftSeconds[1]),
    };
    this.car.setPerformance(this.performance);
    this.laneChange = new LaneChange(this.car, GAME_VIEW_HEIGHT, laneIndex,
      () => this.preparation ? OPEN_WORLD_LANE_CHANGE_MIN_SECONDS : TRAFFIC_LANE_CHANGE_MIN_SECONDS);
    this.laneRetryRemaining = 0;
    this.resetPassPlanning();
    this.passSpeed = null;
    this.activePass = null;
    this.leaderIndex = -1;
    this.isBraking = false;
    this.reactionIncident = false;
    this.reactionDelayRemaining = 0;
    this.scheduleLaneWish();
    const speed = Phaser.Math.FloatBetween(
      Math.min(this.cruiseMaxKmh, this.civilian ? CIVILIAN_TRAFFIC.minKmh : TRAFFIC_MIN_KMH),
      this.cruiseMaxKmh
    )
      / KMH_PER_MPS * PIXELS_PER_METER;
    this.car.startDriving(speed);
    if (!this.civilian) this.cutIn = new CutInResponse(this.scene, this.car, this.laneChange, this.brakes);
    this.refusedChallenge = false;
    this.offscreenElapsed = 0;
    this.chooseTargetSpeed(this.civilian ? speed : undefined);
  }

  private spawnGap(vehicle: TrafficPlayerState, x: number, length: number): number {
    const speed = (this.civilian ? CIVILIAN_TRAFFIC.maxKmh : TRAFFIC_MAX_KMH)
      / KMH_PER_MPS * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
    const closing = Math.max(0, vehicle.x >= x ? speed - vehicle.speedX : vehicle.speedX - speed);
    const deceleration = (OPEN_WORLD_FRICTION + OPEN_WORLD_BRAKE_FORCE * OPEN_WORLD_BRAKE_MIN_EFFICIENCY)
      * OPEN_WORLD_MOVEMENT_SCALE;
    return (vehicle.length + length) / 2 + CIVILIAN_TRAFFIC.spawnClearance
      + closing * OPEN_WORLD_BRAKE_BUILDUP_SECONDS + closing ** 2 / (2 * deceleration);
  }
}
