import type Phaser from 'phaser';
import type { PlayerCar } from './PlayerCar';
import type { LaneChange } from './LaneChange';
import type { Brakes } from './Brakes';
import type { TrafficPlayerState, TrafficSituation } from './TrafficCar';
import {
  GAME_RENDER_SCALE,
  PIXELS_PER_METER, KMH_PER_MPS, OPEN_WORLD_MOVEMENT_SCALE,
  OPEN_WORLD_LANE_CHANGE_MIN_KMH, TRAFFIC_SPEED_TOLERANCE_KMH,
  TRAFFIC_CUT_IN_TRIGGER_GAP, TRAFFIC_CUT_IN_MEMORY_SECONDS,
  TRAFFIC_CUT_IN_BRAKE_MULTIPLIER, TRAFFIC_CUT_IN_BOOST_SECONDS,
  TRAFFIC_CUT_IN_MANEUVER_MIN_KMH,
  TRAFFIC_CUT_IN_BOOST_ACCELERATION_MULTIPLIER, TRAFFIC_CUT_IN_BOOST_SPEED_MULTIPLIER,
  TRAFFIC_CUT_IN_MARKER_SIZE,
  TRAFFIC_CUT_IN_OBSERVE_SECONDS, TRAFFIC_CUT_IN_CHASE_BLOCKED_SECONDS,
  TRAFFIC_CUT_IN_SPEED_WINDOW_SECONDS,
  TRAFFIC_CUT_IN_COAST_GRACE_SECONDS, TRAFFIC_CUT_IN_BRAKE_GRACE_SECONDS,
  TRAFFIC_CUT_IN_ACTION_DELAY_SECONDS,
} from './balance/gameBalance';

interface CutInObservation {
  targetSpeed: number;
  playerAhead: boolean;
  touching: boolean;
  followingSpeed: number;
  playerFrontX: number;
}

// Особый ответ бота на подрезание. Расчёт безопасного обгона остаётся в TrafficCar.
export class CutInResponse {
  private currentPhase: 'observing' | 'chasing' | 'waiting' | 'passing' | 'ready' | 'boost' | null = null;
  private playerManeuverKey = '';
  private cutInHandled = false;
  private cutInMemoryRemaining = 0;
  private boostRemaining = 0;
  private isBoosting = false;
  private readonly cutInMarker: Phaser.GameObjects.Text;
  private cutInRecoverySpeed: number | null = null;
  private observationRemaining = 0;
  private playerSpeedTime = 0;
  private playerSpeedSamples: { time: number; speed: number }[] = [];
  private chaseBlockedSeconds = 0;
  private playerCoastingSeconds = 0;
  private playerBrakingSeconds = 0;
  private cutInActionDelayRemaining: number | null = null;

  private passSpeedMultiplier = 1;
  private targetSpeed = 0;

  constructor(
    scene: Phaser.Scene, private readonly car: PlayerCar,
    private readonly laneChange: LaneChange, private readonly brakes: Brakes,
    private readonly bossRace = false,
  ) {
    this.cutInMarker = scene.add.text(car.body.x, car.body.y, '😡', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif',
      fontSize: `${TRAFFIC_CUT_IN_MARKER_SIZE}px`,
    }).setOrigin(0.5).setDepth(car.body.depth + 1).setVisible(false);
  }

  get phase(): typeof this.currentPhase {
    return this.currentPhase;
  }

  get reactionPending(): boolean {
    return this.cutInActionDelayRemaining !== null && this.cutInActionDelayRemaining > 0;
  }

  get minimumManeuverKmh(): number {
    return this.currentPhase !== null ? TRAFFIC_CUT_IN_MANEUVER_MIN_KMH : OPEN_WORLD_LANE_CHANGE_MIN_KMH;
  }

  get desiredSpeedMultiplier(): number {
    if (this.bossRace) return 1;
    if (this.currentPhase === 'passing') return this.passSpeedMultiplier;
    return this.currentPhase === 'chasing' || this.currentPhase === 'ready' || this.currentPhase === 'boost'
      ? TRAFFIC_CUT_IN_BOOST_SPEED_MULTIPLIER : 1;
  }

  get drivingSpeedMultiplier(): number {
    const waitingForReaction = (this.currentPhase === 'chasing' || this.currentPhase === 'ready')
      && this.cutInActionDelayRemaining !== 0;
    return waitingForReaction ? 1 : this.desiredSpeedMultiplier;
  }

  get overtakeSpeedMultiplier(): number {
    return !this.bossRace && this.currentPhase !== null ? TRAFFIC_CUT_IN_BOOST_SPEED_MULTIPLIER : 1;
  }

  observe(seconds: number, player: TrafficPlayerState, observation: CutInObservation): boolean {
    this.targetSpeed = observation.targetSpeed;
    this.detectCutIn(seconds, player, observation);
    if ((this.currentPhase === 'observing' || this.currentPhase === 'chasing' || this.currentPhase === 'waiting')
      && !this.laneChange.isActive && !observation.playerAhead) {
      // Игрок освободил путь: ответ на подрезание продолжается ускорением прямо.
      this.currentPhase = 'ready';
      this.observationRemaining = 0;
    }
    return this.updateCutInDecision(seconds, player, observation);
  }

  prepareAction(seconds: number, situation: TrafficSituation): boolean {
    const desiredSpeed = this.targetSpeed * this.desiredSpeedMultiplier;
    const canAccelerate = (this.currentPhase === 'chasing' || this.currentPhase === 'ready')
      && !this.laneChange.isActive && Math.min(desiredSpeed, situation.speedLimit ?? desiredSpeed) > this.car.currentSpeed
        + TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    return this.updateCutInActionDelay(seconds, situation.pass !== undefined || canAccelerate);
  }

  startPass(): void {
    // Безопасный ответный обгон не сбрасывает повышенный предел до обычной скорости.
    this.passSpeedMultiplier = this.currentPhase === 'waiting'
      ? TRAFFIC_CUT_IN_BOOST_SPEED_MULTIPLIER : this.desiredSpeedMultiplier;
    if (this.currentPhase === 'waiting' || this.currentPhase === 'chasing') this.currentPhase = 'passing';
  }

  finishPass(): void {
    this.passSpeedMultiplier = 1;
    if (this.currentPhase === 'passing') this.currentPhase = 'ready';
  }

  applyDriving(
    situation: TrafficSituation, speedLimit: number | undefined, actionReady: boolean, hasBoostRoom: () => boolean
  ): { speedLimit: number | undefined; creatingGap: boolean } {
    // В waiting попадаем один раз: к наблюдению и догонянию этот ответ уже не возвращается.
    const yieldForLane = this.currentPhase === 'waiting' && situation.blocked === true && !this.laneChange.isActive;
    // Различаем набор зазора до лидера и освобождение занятой соседней полосы.
    const maneuverSpeed = TRAFFIC_CUT_IN_MANEUVER_MIN_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    const creatingGap = !this.bossRace && this.currentPhase === 'waiting' && !this.laneChange.isActive
      && speedLimit !== undefined
      && (yieldForLane || situation.needsGap === true && this.car.currentSpeed >= maneuverSpeed);
    const unsafeClosing = this.currentPhase === 'waiting' && speedLimit !== undefined
      && this.car.currentSpeed > speedLimit;
    this.brakes.forceMultiplier = creatingGap || unsafeClosing ? TRAFFIC_CUT_IN_BRAKE_MULTIPLIER : 1;
    if (creatingGap) speedLimit = 0;
    if (this.currentPhase === 'passing' && !this.laneChange.isActive) this.currentPhase = 'ready';
    const clearForBoost = (this.currentPhase === 'chasing' || this.currentPhase === 'ready' || this.currentPhase === 'boost')
      && !this.laneChange.isActive && speedLimit === undefined
      && hasBoostRoom();
    if (this.currentPhase === 'ready' && clearForBoost && actionReady) {
      this.currentPhase = 'boost';
      this.boostRemaining = TRAFFIC_CUT_IN_BOOST_SECONDS;
    }
    this.isBoosting = this.currentPhase === 'boost' && clearForBoost;
    // При догонянии усиленная тяга действует и до безопасного ограничения скорости.
    // updateDriving применяет speedLimit; запас заключительного буста здесь не тратится.
    const chaseBoost = this.currentPhase === 'chasing' && !this.laneChange.isActive && actionReady;
    // Помеха приостанавливает усиленную тягу, сохраняя цель скорости для обычного обгона.
    // Буст догоняния не использует boostRemaining: этот запас включается после перестроения.
    this.car.setBoost(this.isBoosting || chaseBoost ? TRAFFIC_CUT_IN_BOOST_ACCELERATION_MULTIPLIER : 1,
      this.drivingSpeedMultiplier);
    return { speedLimit, creatingGap };
  }

  drive(seconds: number, updateDriving: (seconds: number) => void): void {
    const boostSeconds = this.isBoosting ? Math.min(seconds, this.boostRemaining) : 0;
    if (boostSeconds > 0) {
      updateDriving(boostSeconds);
      this.boostRemaining = Math.max(0, this.boostRemaining - boostSeconds);
      if (this.boostRemaining === 0) this.resetCutInResponse();
    }
    if (seconds > boostSeconds) updateDriving(seconds - boostSeconds);
  }

  reset(): void {
    this.resetCutInResponse();
    this.playerManeuverKey = '';
    this.cutInHandled = false;
    this.cutInRecoverySpeed = null;
    this.cutInMarker.setVisible(false);
  }

  destroy(): void {
    this.cutInMarker.destroy();
  }

  private detectCutIn(seconds: number, player: TrafficPlayerState, observation: CutInObservation): void {
    this.cutInMemoryRemaining = Math.max(0, this.cutInMemoryRemaining - seconds);
    const changing = player.occupiedLanes.length > 1;
    const key = changing ? player.occupiedLanes.join(',') : '';
    if (key !== this.playerManeuverKey) {
      this.playerManeuverKey = key;
      this.cutInHandled = false;
      // Новое перестроение заменяет прошлое; окончание манёвра сохраняет память о нём.
      if (changing) this.cutInMemoryRemaining = 0;
    }
    if (this.cutInMemoryRemaining === 0 && (!changing || this.cutInHandled)) return;
    if (this.currentPhase !== null) {
      this.cutInHandled = true;
      this.cutInMemoryRemaining = 0;
      return;
    }
    if (this.laneChange.isActive) {
      this.cutInMemoryRemaining = 0;
      return;
    }
    const source = player.occupiedLanes[0];
    const target = player.occupiedLanes[player.occupiedLanes.length - 1];
    const entersLane = changing && source !== this.laneChange.lane && target === this.laneChange.lane;
    if (!entersLane && this.cutInMemoryRemaining === 0) return;
    if (observation.touching) {
      this.cutInHandled = true;
      this.cutInMemoryRemaining = 0;
      return;
    }
    const gap = player.x - this.car.body.x - (player.length + this.car.body.displayWidth) / 2;
    const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    if (!changing && gap > TRAFFIC_CUT_IN_TRIGGER_GAP
      && player.speedX > (this.car.currentSpeed + tolerance) * OPEN_WORLD_MOVEMENT_SCALE) {
      // Закончив перестроение и оторвавшись, игрок больше не считается подрезающим.
      this.cutInMemoryRemaining = 0;
      return;
    }
    if (entersLane && !this.cutInHandled && gap >= 0 && gap <= TRAFFIC_CUT_IN_TRIGGER_GAP) {
      // Близкий въезд запоминается до проверки замедления: оно может начаться после манёвра.
      this.cutInMemoryRemaining = TRAFFIC_CUT_IN_MEMORY_SECONDS;
    }
    if (this.cutInMemoryRemaining === 0 || !player.occupiedLanes.includes(this.laneChange.lane)
      || !observation.playerAhead) return;
    // Быстрый безопасный въезд пока лишь запоминаем: игрок может сразу уехать вперёд.
    // Наблюдение нужно, когда он мешает обычной скорости бота или уже требует торможения.
    if (player.speedX > (this.targetSpeed + tolerance) * OPEN_WORLD_MOVEMENT_SCALE
      && this.car.currentSpeed <= observation.followingSpeed + tolerance) return;
    // Наблюдение начинается после близкого въезда, даже если игрок пока не замедляется.
    // Иначе ветка догоняния без замедления не сможет запуститься.
    this.cutInHandled = true;
    this.cutInMemoryRemaining = 0;
    this.currentPhase = 'observing';
    this.observationRemaining = TRAFFIC_CUT_IN_OBSERVE_SECONDS;
    this.playerSpeedTime = 0;
    this.playerSpeedSamples = [{ time: 0, speed: player.speedX }];
    this.chaseBlockedSeconds = 0;
    this.playerCoastingSeconds = 0;
    this.playerBrakingSeconds = 0;
    this.cutInActionDelayRemaining = null;
    this.cutInRecoverySpeed = this.targetSpeed;
  }

  updateMarker(): void {
    const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER;
    // Метка остаётся на всех этапах ответа, включая ожидание и полную длительность буста.
    if (this.cutInRecoverySpeed !== null && this.currentPhase === null
      && this.car.currentSpeed >= this.cutInRecoverySpeed - tolerance) {
      this.cutInRecoverySpeed = null;
    }
    this.cutInMarker.setPosition(this.car.body.x, this.car.body.y).setVisible(this.cutInRecoverySpeed !== null);
  }

  private resetCutInResponse(): void {
    this.currentPhase = null;
    this.cutInMemoryRemaining = 0;
    this.boostRemaining = 0;
    this.isBoosting = false;
    this.observationRemaining = 0;
    this.playerSpeedTime = 0;
    this.playerSpeedSamples = [];
    this.chaseBlockedSeconds = 0;
    this.playerCoastingSeconds = 0;
    this.playerBrakingSeconds = 0;
    this.cutInActionDelayRemaining = null;
    this.passSpeedMultiplier = 1;
    this.brakes.forceMultiplier = 1;
    this.car.setBoost();
  }

  private updateCutInActionDelay(seconds: number, opportunity: boolean): boolean {
    if (this.currentPhase === null) return true;
    if (this.currentPhase === 'passing' || this.currentPhase === 'boost') {
      this.cutInActionDelayRemaining = 0;
      return true;
    }
    if (this.cutInActionDelayRemaining === null) {
      if (!opportunity) return false;
      this.cutInActionDelayRemaining = TRAFFIC_CUT_IN_ACTION_DELAY_SECONDS;
    } else {
      // Задержка запускается один раз; закрытие окна не перезапускает отсчёт.
      this.cutInActionDelayRemaining = Math.max(0, this.cutInActionDelayRemaining - seconds);
    }
    return this.cutInActionDelayRemaining === 0;
  }

  private updateCutInDecision(seconds: number, player: TrafficPlayerState, observation: CutInObservation): boolean {
    if (this.currentPhase !== 'observing' && this.currentPhase !== 'chasing') return false;
    if (this.currentPhase === 'chasing' && !this.laneChange.isActive
      && this.car.body.x - this.car.body.displayWidth / 2 > observation.playerFrontX) {
      // Игрок мог сам освободить полосу: завершённый обгон также заканчивает догоняние.
      this.currentPhase = 'ready';
      return false;
    }
    const slowing = this.isPlayerSlowing(seconds, player.speedX);
    this.playerCoastingSeconds = player.coasting ? this.playerCoastingSeconds + seconds : 0;
    this.playerBrakingSeconds = player.braking ? this.playerBrakingSeconds + seconds : 0;
    // Долгое замедление требует проверки обгона, а не немедленного торможения.
    return slowing && (this.playerCoastingSeconds >= TRAFFIC_CUT_IN_COAST_GRACE_SECONDS
      || this.playerBrakingSeconds >= TRAFFIC_CUT_IN_BRAKE_GRACE_SECONDS);
  }

  private isPlayerSlowing(seconds: number, speed: number): boolean {
    this.playerSpeedTime += seconds;
    const samples = this.playerSpeedSamples;
    samples.push({ time: this.playerSpeedTime, speed });
    const windowStart = this.playerSpeedTime - TRAFFIC_CUT_IN_SPEED_WINDOW_SECONDS;
    // Оставляем только последнее окно и один отсчёт перед его границей.
    while (samples.length > 1 && samples[1].time <= windowStart) samples.shift();
    const first = samples[0];
    const next = samples[1];
    let referenceSpeed = first.speed;
    if (next && first.time < windowStart) {
      // Восстанавливаем скорость на границе окна независимо от частоты кадров.
      const progress = (windowStart - first.time) / (next.time - first.time);
      referenceSpeed += (next.speed - first.speed) * progress;
    }
    const tolerance = TRAFFIC_SPEED_TOLERANCE_KMH / KMH_PER_MPS * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
    return speed < referenceSpeed - tolerance;
  }

  updateWindow(seconds: number, situation: TrafficSituation, slowdownExpired: boolean): boolean {
    const blocked = !this.laneChange.isActive && (situation.blocked === true || situation.needsGap === true);
    if (this.currentPhase === 'observing') {
      // Наблюдаем только при закрытом пути; появившееся окно используем сразу.
      if (blocked) this.observationRemaining = Math.max(0, this.observationRemaining - seconds);
      if (blocked && this.observationRemaining > 0) return false;
      this.observationRemaining = 0;
      this.currentPhase = 'chasing';
    }
    if (this.currentPhase !== 'chasing') return false;
    this.chaseBlockedSeconds = blocked ? this.chaseBlockedSeconds + seconds : 0;
    if (blocked && (slowdownExpired || this.chaseBlockedSeconds >= TRAFFIC_CUT_IN_CHASE_BLOCKED_SECONDS)) {
      this.currentPhase = 'waiting';
      return true;
    }
    return false;
  }
}
