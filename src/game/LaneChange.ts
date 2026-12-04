import Phaser from 'phaser';
import type { PlayerCar } from './PlayerCar';
import {
  LANE_SPACING, ROAD_LANE_COUNT, PIXELS_PER_METER, KMH_PER_MPS,
  OPEN_WORLD_LANE_CHANGE_MIN_KMH, OPEN_WORLD_LANE_CHANGE_FAST_KMH,
  OPEN_WORLD_LANE_CHANGE_MIN_SECONDS, OPEN_WORLD_LANE_CHANGE_MAX_SECONDS,
  OPEN_WORLD_LANE_CHANGE_MIN_SPEED, OPEN_WORLD_LANE_CHANGE_MAX_ANGLE,
  OPEN_WORLD_LANE_CHANGE_MIN_ANGLE, OPEN_WORLD_LANE_CHANGE_STRAIGHTEN_SPEED,
  SIDE_IMPACT,
} from './balance/gameBalance';

export class LaneChange {
  private laneIndex: number;
  private fromLane: number;
  private fromY: number;
  private toY: number;
  private duration = OPEN_WORLD_LANE_CHANGE_MAX_SECONDS;
  private elapsed = OPEN_WORLD_LANE_CHANGE_MAX_SECONDS;
  private minimumSpeed = 0;
  private peakAngle = 0;
  private extensionSeconds = 0;
  private extensionDistance = 0;
  private collisionReturn: { contactAngle: number; forwardSpeed: number; maxAngle: number } | null = null;

  constructor(
    private readonly car: PlayerCar, private readonly screenHeight: number,
    laneIndex = Math.floor(ROAD_LANE_COUNT / 2),
    private readonly getMinimumSeconds: () => number = () => OPEN_WORLD_LANE_CHANGE_MIN_SECONDS
  ) {
    this.laneIndex = laneIndex;
    this.fromLane = laneIndex;
    this.fromY = this.toY = this.getLaneY(laneIndex);
    car.body.y = this.toY;
    car.body.setAngle(0);
  }

  get lane(): number {
    return this.laneIndex;
  }

  get isActive(): boolean {
    return this.elapsed < this.duration;
  }

  get occupiedLanes(): readonly number[] {
    if (!this.isActive) return [this.laneIndex];
    const direction = Math.sign(this.laneIndex - this.fromLane);
    return Array.from({ length: Math.abs(this.laneIndex - this.fromLane) + 1 },
      (_, index) => this.fromLane + direction * index);
  }

  get remainingSeconds(): number {
    return Math.max(0, this.duration - this.elapsed);
  }

  get collisionReturnLane(): number | null {
    if (!this.isActive || this.collisionReturn !== null) return null;
    return this.extensionSeconds > 0 ? this.fromLane + Math.sign(this.laneIndex - this.fromLane) : this.fromLane;
  }

  returnToLane(lane: number, y: number, angle: number, normalY: number, forwardSpeed: number): void {
    // The contact normal points toward the bot. Pick a lane on the player's side.
    while ((this.getLaneY(lane) - y) * normalY >= 0) {
      const next = lane - Math.sign(normalY);
      if (next < 0 || next >= ROAD_LANE_COUNT) break;
      lane = next;
    }
    this.fromLane = this.laneIndex;
    this.laneIndex = lane;
    this.fromY = y;
    this.toY = this.getLaneY(lane);
    const depth = Math.min(1, Math.abs(this.toY - y) / LANE_SPACING);
    this.duration = (SIDE_IMPACT.returnMinSeconds + depth * (SIDE_IMPACT.returnMaxSeconds - SIDE_IMPACT.returnMinSeconds))
      * SIDE_IMPACT.returnDurationMultiplier;
    this.elapsed = 0;
    this.minimumSpeed = 0;
    this.extensionSeconds = 0;
    this.extensionDistance = 0;
    this.collisionReturn = {
      contactAngle: angle,
      forwardSpeed,
      maxAngle: Math.max(Math.abs(angle), this.getAngle(this.car.currentSpeed)),
    };
    this.car.body.y = y;
    this.car.body.setAngle(angle);
  }

  // Прогноз использует ту же траекторию, что и фактическое перестроение.
  preview(seconds: number, direction: -1 | 1, speed = this.car.currentSpeed, lanes: 1 | 2 = 1): { y: number; angle: number } {
    if (this.isActive) {
      return this.poseAt(Math.min(this.duration, this.elapsed + seconds));
    }
    const fromY = this.car.body.y;
    const toY = this.getLaneY(this.laneIndex + direction);
    const angle = this.getAngle(speed) * direction * Math.sign(speed);
    const duration = this.durationForSpeed(speed);
    if (lanes === 2 && seconds > duration / 2) {
      // Та же вставка движения через середину, которую добавляет tryExtend.
      const distance = this.getLaneY(this.laneIndex + direction * lanes) - toY;
      const extensionSeconds = distance / ((toY - fromY) * 1.5 / duration);
      if (seconds < duration / 2 + extensionSeconds) {
        const progress = (seconds - duration / 2) / extensionSeconds;
        return { y: (fromY + toY) / 2 + distance * progress, angle };
      }
      return this.pose(fromY + distance, toY + distance, angle, Math.min(1, (seconds - extensionSeconds) / duration));
    }
    return this.pose(fromY, toY, angle, Math.min(1, seconds / duration));
  }

  tryStart(
    direction: -1 | 1, maximumDuration = OPEN_WORLD_LANE_CHANGE_MAX_SECONDS,
    minimumKmh = OPEN_WORLD_LANE_CHANGE_MIN_KMH
  ): boolean {
    const speed = Math.abs(this.car.currentSpeed);
    const minimum = minimumKmh / KMH_PER_MPS * PIXELS_PER_METER;
    if (this.isActive || speed < minimum) return false;
    const nextLane = Phaser.Math.Clamp(this.laneIndex + direction, 0, ROAD_LANE_COUNT - 1);
    if (nextLane === this.laneIndex) return false;

    this.fromLane = this.laneIndex;
    this.laneIndex = nextLane;
    this.fromY = this.car.body.y;
    this.toY = this.getLaneY(nextLane);
    this.minimumSpeed = Math.min(speed, OPEN_WORLD_LANE_CHANGE_MIN_SPEED);
    this.peakAngle = this.getAngle(this.car.currentSpeed)
      * direction * Math.sign(this.car.currentSpeed);
    // Параметры фиксируются в начале, чтобы газ и тормоз не вызывали рывков.
    this.duration = Math.min(this.durationForSpeed(speed), maximumDuration);
    this.elapsed = 0;
    this.extensionSeconds = 0;
    this.extensionDistance = 0;
    this.collisionReturn = null;
    return true;
  }

  tryExtend(direction: -1 | 1): boolean {
    if (!this.isActive || this.collisionReturn !== null || this.extensionSeconds > 0 || this.elapsed >= this.duration / 2
      || direction !== Math.sign(this.laneIndex - this.fromLane)) return false;
    const nextLane = Phaser.Math.Clamp(this.laneIndex + direction, 0, ROAD_LANE_COUNT - 1);
    if (nextLane === this.laneIndex) return false;

    // В середине обычного манёвра боковая скорость максимальна, а наклон уже не меняется.
    // Вставляем здесь участок с той же скоростью и наклоном: текущая поза остаётся прежней.
    // Множитель 1.5 — производная smoothstep в середине траектории.
    const middleSpeed = (this.toY - this.fromY) * 1.5 / this.duration;
    const nextY = this.getLaneY(nextLane);
    this.extensionDistance = nextY - this.toY;
    this.extensionSeconds = this.extensionDistance / middleSpeed;
    this.duration += this.extensionSeconds;
    this.toY = nextY;
    this.laneIndex = nextLane;
    return true;
  }

  durationForSpeed(speed: number, lanes: 1 | 2 = 1): number {
    const kmh = Math.abs(speed) / PIXELS_PER_METER * KMH_PER_MPS;
    const ratio = Phaser.Math.Clamp((kmh - OPEN_WORLD_LANE_CHANGE_MIN_KMH)
      / (OPEN_WORLD_LANE_CHANGE_FAST_KMH - OPEN_WORLD_LANE_CHANGE_MIN_KMH), 0, 1);
    const duration = OPEN_WORLD_LANE_CHANGE_MAX_SECONDS
      + (this.getMinimumSeconds() - OPEN_WORLD_LANE_CHANGE_MAX_SECONDS) * ratio;
    return duration * (1 + (lanes - 1) / 1.5);
  }

  update(seconds: number, gas: boolean, brake: boolean, shiftUp: boolean, shiftDown: boolean): void {
    if (!this.isActive) {
      this.car.update(seconds, gas, brake, shiftUp, shiftDown);
      return;
    }
    const maneuverSeconds = Math.min(seconds, this.duration - this.elapsed);
    this.car.update(maneuverSeconds, gas, brake, shiftUp, shiftDown, this.minimumSpeed);
    this.animate(maneuverSeconds);
    // После завершения манёвра посреди кадра снова можно тормозить до нуля.
    if (seconds > maneuverSeconds) this.car.update(seconds - maneuverSeconds, gas, brake, false, false);
  }

  private animate(seconds: number): void {
    this.elapsed = Math.min(this.duration, this.elapsed + seconds);
    const pose = this.poseAt(this.elapsed);
    this.car.body.y = pose.y;
    this.car.body.setAngle(pose.angle);
  }

  private poseAt(seconds: number): { y: number; angle: number } {
    if (this.collisionReturn) {
      if (seconds >= this.duration) return { y: this.toY, angle: 0 };
      const { contactAngle, forwardSpeed, maxAngle } = this.collisionReturn;
      const progress = seconds / this.duration;
      const displacement = this.toY - this.fromY;
      // Кривая пятой степени даёт нулевую боковую скорость и ускорение на обоих концах.
      const eased = progress ** 3 * (10 + progress * (-15 + 6 * progress));
      const lateralSpeed = 30 * progress ** 2 * (1 - progress) ** 2 * displacement / this.duration;
      const direction = forwardSpeed < 0 ? -1 : 1;
      const heading = Math.atan2(lateralSpeed * direction, Math.abs(forwardSpeed)) * 180 / Math.PI;
      const blendProgress = Math.min(1, progress / SIDE_IMPACT.returnAngleBlendFraction);
      const blend = blendProgress ** 2 * (3 - 2 * blendProgress);
      const angle = contactAngle + (Phaser.Math.Clamp(heading, -maxAngle, maxAngle) - contactAngle) * blend;
      return { y: this.fromY + displacement * eased, angle };
    }
    const originalDuration = this.duration - this.extensionSeconds;
    const originalToY = this.toY - this.extensionDistance;
    const middleSeconds = originalDuration / 2;
    if (this.extensionSeconds > 0 && seconds > middleSeconds) {
      if (seconds < middleSeconds + this.extensionSeconds) {
        const progress = (seconds - middleSeconds) / this.extensionSeconds;
        return { y: (this.fromY + originalToY) / 2 + this.extensionDistance * progress, angle: this.peakAngle };
      }
      return this.pose(this.fromY + this.extensionDistance, this.toY, this.peakAngle,
        Math.min(1, (seconds - this.extensionSeconds) / originalDuration));
    }
    return this.pose(this.fromY, originalToY, this.peakAngle, Math.min(1, seconds / originalDuration));
  }

  private pose(fromY: number, toY: number, peakAngle: number, progress: number): { y: number; angle: number } {
    const eased = progress * progress * (3 - 2 * progress);
    return {
      y: fromY + (toY - fromY) * eased,
      angle: progress === 1 ? 0 : peakAngle * Math.sin(Math.PI * progress) ** 2,
    };
  }

  private getLaneY(index: number): number {
    return (this.screenHeight - LANE_SPACING * ROAD_LANE_COUNT) / 2 + LANE_SPACING * (index + 0.5);
  }

  private getAngle(speed: number): number {
    const ratio = Phaser.Math.Clamp(Math.abs(speed) / OPEN_WORLD_LANE_CHANGE_STRAIGHTEN_SPEED, 0, 1);
    return OPEN_WORLD_LANE_CHANGE_MAX_ANGLE
      + (OPEN_WORLD_LANE_CHANGE_MIN_ANGLE - OPEN_WORLD_LANE_CHANGE_MAX_ANGLE) * ratio;
  }
}
