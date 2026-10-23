import Phaser from 'phaser';
import { coast } from './carMovement';
import { createCarSprite, type CarSprite } from './carSprites';
import {
  FRICTION, RIVAL_ACCELERATION, RIVAL_MAX_SPEED, RIVAL_GEARS,
  RIVAL_REACTION_MIN, RIVAL_REACTION_MAX,
  RIVAL_SHIFT_SECONDS_MIN, RIVAL_SHIFT_SECONDS_MAX,
  RIVAL_SHIFT_RATIO_MIN, RIVAL_SHIFT_RATIO_MAX,
  RIVAL_APPROACH_DELAY_MIN, RIVAL_APPROACH_DELAY_MAX,
  RIVAL_START_GAP_MIN, RIVAL_START_GAP_MAX,
  RIVAL_APPROACH_SPEED_MIN, RIVAL_APPROACH_SPEED_MAX,
  RIVAL_APPROACH_ACCELERATION_MIN, RIVAL_APPROACH_ACCELERATION_MAX,
  RIVAL_APPROACH_BRAKE_MIN, RIVAL_APPROACH_BRAKE_MAX,
} from './balance/gameBalance';


export class RivalCar {
  readonly body: Phaser.GameObjects.Image;
  private speed = 0;
  private reactionRemaining: number;
  private gear = 0;
  private shiftRemaining = 0;
  private shiftRatio: number;
  private ready = false;
  private approachElapsed = 0;
  private approachProfile: {
    originX: number;
    distance: number;
    acceleration: number;
    brakeForce: number;
    peakSpeed: number;
    acceleratingSeconds: number;
    cruisingSeconds: number;
    brakingSeconds: number;
  } | null = null;

  constructor(
    scene: Phaser.Scene, x: number, y: number,
    private readonly maxSpeed = RIVAL_MAX_SPEED,
    private readonly acceleration = RIVAL_ACCELERATION,
    sprite: CarSprite = 'rival-red'
  ) {
    this.body = createCarSprite(scene, x, y, sprite);
    this.reactionRemaining = Phaser.Math.FloatBetween(RIVAL_REACTION_MIN, RIVAL_REACTION_MAX);
    this.shiftRatio = Phaser.Math.FloatBetween(RIVAL_SHIFT_RATIO_MIN, RIVAL_SHIFT_RATIO_MAX);
  }

  get isReady(): boolean {
    return this.ready;
  }

  prepareStart(startX: number): void {
    const gap = Phaser.Math.FloatBetween(RIVAL_START_GAP_MIN, RIVAL_START_GAP_MAX);
    const distance = Math.max(0, startX - this.body.displayWidth / 2 - gap - this.body.x);
    const acceleration = Phaser.Math.FloatBetween(RIVAL_APPROACH_ACCELERATION_MIN, RIVAL_APPROACH_ACCELERATION_MAX);
    const brakeForce = Phaser.Math.FloatBetween(RIVAL_APPROACH_BRAKE_MIN, RIVAL_APPROACH_BRAKE_MAX);
    const speedLimit = Phaser.Math.FloatBetween(RIVAL_APPROACH_SPEED_MIN, RIVAL_APPROACH_SPEED_MAX);
    // Пик скорости ограничен расстоянием: должно хватить места и разогнаться, и затормозить.
    const peakSpeed = Math.min(speedLimit, Math.sqrt(2 * distance / (1 / acceleration + 1 / brakeForce)));
    const acceleratingSeconds = peakSpeed / acceleration;
    const brakingSeconds = peakSpeed / brakeForce;
    const cruisingDistance = Math.max(0, distance - peakSpeed * (acceleratingSeconds + brakingSeconds) / 2);
    this.approachProfile = {
      originX: this.body.x, distance, acceleration, brakeForce, peakSpeed,
      acceleratingSeconds, brakingSeconds,
      cruisingSeconds: peakSpeed > 0 ? cruisingDistance / peakSpeed : 0,
    };
    this.approachElapsed = -Phaser.Math.FloatBetween(RIVAL_APPROACH_DELAY_MIN, RIVAL_APPROACH_DELAY_MAX);
    this.speed = 0;
    this.ready = false;
  }

  updateApproach(seconds: number): void {
    const profile = this.approachProfile;
    if (!profile || this.ready) return;
    this.approachElapsed += seconds;
    const time = this.approachElapsed;
    if (time <= 0) return;

    const brakingStart = profile.acceleratingSeconds + profile.cruisingSeconds;
    const totalSeconds = brakingStart + profile.brakingSeconds;
    let distance: number;
    if (time < profile.acceleratingSeconds) {
      this.speed = profile.acceleration * time;
      distance = profile.acceleration * time * time / 2;
    } else if (time < brakingStart) {
      this.speed = profile.peakSpeed;
      distance = profile.peakSpeed * (time - profile.acceleratingSeconds / 2);
    } else if (time < totalSeconds) {
      const remaining = totalSeconds - time;
      this.speed = profile.brakeForce * remaining;
      distance = profile.distance - profile.brakeForce * remaining * remaining / 2;
    } else {
      this.speed = 0;
      distance = profile.distance;
      this.ready = true;
    }
    this.body.x = profile.originX + distance;
  }

  update(seconds: number): void {
    // Отсчёт реакции начинается только после зелёного: сценой вызывается update.
    const waitingSeconds = Math.min(seconds, this.reactionRemaining);
    this.reactionRemaining -= waitingSeconds;
    seconds -= waitingSeconds;
    if (seconds <= 0) return;

    const gearSpeedLimit = this.maxSpeed * RIVAL_GEARS[this.gear].speedRatio;
    if (this.shiftRemaining === 0 && this.gear < RIVAL_GEARS.length - 1
      && this.speed >= gearSpeedLimit * this.shiftRatio) {
      this.gear += 1;
      this.shiftRemaining = Phaser.Math.FloatBetween(RIVAL_SHIFT_SECONDS_MIN, RIVAL_SHIFT_SECONDS_MAX);
      this.shiftRatio = Phaser.Math.FloatBetween(RIVAL_SHIFT_RATIO_MIN, RIVAL_SHIFT_RATIO_MAX);
    }

    const shiftingSeconds = Math.min(seconds, this.shiftRemaining);
    if (shiftingSeconds > 0) {
      this.coast(shiftingSeconds);
      this.shiftRemaining = Math.max(0, this.shiftRemaining - shiftingSeconds);
      seconds -= shiftingSeconds;
    }
    if (seconds <= 0) return;

    const currentGear = RIVAL_GEARS[this.gear];
    this.speed = Math.min(
      this.maxSpeed * currentGear.speedRatio,
      this.speed + this.acceleration * currentGear.accelerationRatio * seconds
    );
    this.body.x += this.speed * seconds;
  }

  coast(seconds: number, friction = FRICTION): void {
    const movement = coast(this.speed, seconds, friction);
    this.body.x += movement.distance;
    this.speed = movement.speed;
  }
}
