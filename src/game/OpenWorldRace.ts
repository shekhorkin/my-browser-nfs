import { BOSS_START_BOOST, OFFSCREEN_CRASH } from './balance/bossEncounters';
import type { TrafficCar, TrafficPlayerState } from './TrafficCar';
import { OPEN_WORLD_RACE_PREPARATION as SETTINGS, OPEN_WORLD_RACE_RULES as RULES, OPEN_WORLD_MOVEMENT_SCALE,
  PIXELS_PER_METER, KMH_PER_MPS } from './balance/gameBalance';

// Машины смотрят вправо. Берём середину переднего бампера с учётом поворота кузова.
export function getCarFrontX(car: Pick<TrafficPlayerState, 'x' | 'length' | 'angle'>): number {
  return car.x + Math.cos(car.angle * Math.PI / 180) * car.length / 2;
}

// Одно условие готовности для отсчёта и цвета зоны на дороге.
export function isRaceAlignmentReady(player: TrafficPlayerState, rival: TrafficPlayerState): boolean {
  const playerKmh = player.speedX / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
  const rivalKmh = rival.speedX / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
  return player.occupiedLanes.length === 1 && rival.occupiedLanes.length === 1
    && Math.abs(player.occupiedLanes[0] - rival.occupiedLanes[0]) === 1
    && Math.abs(getCarFrontX(player) - getCarFrontX(rival)) <= SETTINGS.alignmentGap
    && Math.abs(playerKmh - SETTINGS.startKmh) <= SETTINGS.speedToleranceKmh
    && Math.abs(rivalKmh - SETTINGS.startKmh) <= SETTINGS.speedToleranceKmh;
}

export class OpenWorldRace {
  phase: 'clearing' | 'staging' | 'countdown' | 'racing' | 'finished' = 'clearing';
  result: 'win' | 'loss' | 'false-start' | 'draw' | null = null;
  opponentHealth = 100;
  readonly opponentContacts = new WeakSet<object>();

  private offscreenSeconds = 0;

  updateOffscreenRisk(ahead: boolean, seconds: number): void {
    this.offscreenSeconds = ahead ? this.offscreenSeconds + seconds : 0;
    while (this.phase === 'racing' && this.offscreenSeconds >= OFFSCREEN_CRASH.intervalSeconds) {
      this.offscreenSeconds -= OFFSCREEN_CRASH.intervalSeconds;
      if (Math.random() < OFFSCREEN_CRASH.chance) {
        this.opponent.limitRaceSpeed(this.opponent.state.speedX * OFFSCREEN_CRASH.speedRatio);
        this.damageOpponent(OFFSCREEN_CRASH.healthLoss);
      }
    }
  }

  damageOpponent(loss: number): void {
    if (this.phase !== 'racing') return;
    this.opponentHealth = Math.max(0, this.opponentHealth - loss);
    if (this.opponentHealth === 0) this.finish('win');
  }

  private countdownRemaining: number = RULES.countdownSeconds;
  private raceRemaining: number;
  private resultRemaining: number = RULES.resultSeconds;

  constructor(
    readonly opponent: TrafficCar,
    private obstacles: { car: TrafficCar; body: TrafficCar['body'] }[],
    private readonly rollingStartMaximumKmh?: number,
    private readonly bossAccelerationMultiplier = 1,
    private readonly durationSeconds: number = RULES.durationSeconds,
  ) {
    this.raceRemaining = durationSeconds;
    opponent.beginPreparation();
    if (rollingStartMaximumKmh !== undefined) {
      this.phase = 'racing';
      opponent.startRace(rollingStartMaximumKmh * BOSS_START_BOOST.speedMultiplier,
        bossAccelerationMultiplier * BOSS_START_BOOST.accelerationMultiplier);
    }
  }

  get allowSpawning(): boolean {
    return this.phase === 'clearing' || this.phase === 'racing' || this.phase === 'finished';
  }

  get isPreparing(): boolean {
    return this.phase === 'clearing' || this.phase === 'staging' || this.phase === 'countdown';
  }

  get secondsToBoundary(): number {
    if (this.phase === 'countdown') return this.countdownRemaining;
    if (this.phase === 'racing') {
      const boostRemaining = this.raceRemaining - (this.durationSeconds - BOSS_START_BOOST.seconds);
      if (this.rollingStartMaximumKmh !== undefined && boostRemaining > 0) {
        return Math.min(boostRemaining, this.raceRemaining);
      }
      return this.raceRemaining;
    }
    if (this.phase === 'finished') return this.resultRemaining;
    return Infinity;
  }

  get hasExpired(): boolean {
    return this.phase === 'finished' && this.resultRemaining === 0;
  }

  get remainingRaceSeconds(): number {
    return this.raceRemaining;
  }

  get message(): string {
    if (this.phase === 'clearing') return 'Обгоните машины впереди вместе с соперником';
    if (this.phase === 'staging') return `Наберите ${SETTINGS.startKmh} км/ч и выровняйтесь с соперником`;
    if (this.phase === 'countdown') return `${Math.ceil(this.countdownRemaining)}`;
    if (this.phase === 'racing') {
      const start = this.raceRemaining > this.durationSeconds - RULES.startMessageSeconds ? 'Старт!' : '';
      if (this.rollingStartMaximumKmh !== undefined) return start;
      return `${start ? start + '\n' : ''}Осталось: ${Math.ceil(this.raceRemaining)} с`;
    }
    if (this.result === 'false-start') return 'Фальстарт! Поражение';
    if (this.result === 'win') return 'Победа!';
    if (this.result === 'loss') return 'Поражение';
    return 'Ничья';
  }

  update(player: TrafficPlayerState, traffic: readonly TrafficCar[], cameraLeft: number, screenWidth: number, seconds = 0): void {
    const rival = this.opponent.state;
    const frontGap = getCarFrontX(player) - getCarFrontX(rival);
    if (this.phase === 'finished') {
      this.resultRemaining = Math.max(0, this.resultRemaining - seconds);
      return;
    }
    if (this.phase === 'racing') {
      const previous = this.raceRemaining;
      this.raceRemaining = Math.max(0, this.raceRemaining - seconds);
      const boostEnd = this.durationSeconds - BOSS_START_BOOST.seconds;
      if (this.rollingStartMaximumKmh !== undefined && previous > boostEnd && this.raceRemaining <= boostEnd) {
        this.opponent.setBossPerformance(this.rollingStartMaximumKmh, this.bossAccelerationMultiplier);
      }
      if (this.raceRemaining === 0) {
        const lead = this.rollingStartMaximumKmh !== undefined ? frontGap : player.x - rival.x;
        this.finish(lead > 0 ? 'win' : lead < 0 ? 'loss' : 'draw');
      }
      return;
    }
    if (this.phase === 'countdown') {
      if (frontGap > RULES.falseStartLeadPixels) {
        this.finish('false-start');
        return;
      }
      this.countdownRemaining = Math.max(0, this.countdownRemaining - seconds);
      if (this.countdownRemaining === 0) {
        this.phase = 'racing';
        this.opponent.startRace();
      }
      return;
    }
    if (this.phase === 'clearing') {
      this.obstacles = this.obstacles.filter(({ car, body }) => {
        if (!traffic.includes(car) || car.body !== body) return false;
        const obstacle = car.state;
        const bothPassed = Math.min(player.x - player.length / 2, rival.x - rival.length / 2)
          >= obstacle.x + obstacle.length / 2 + SETTINGS.passedGap;
        const farAhead = obstacle.x - obstacle.length / 2 > cameraLeft + screenWidth
          && obstacle.x - obstacle.length / 2
            > Math.max(player.x + player.length / 2, rival.x + rival.length / 2) + SETTINGS.clearAheadDistance;
        return !bothPassed && !farAhead;
      });
      if (this.obstacles.length > 0) return;
      this.phase = 'staging';
    }

    // Скорость соперника постоянна: игрок сам догоняет его и выравнивается рядом.
    this.opponent.setPreparationSpeed(SETTINGS.startKmh, true);
    if (this.phase === 'staging' && isRaceAlignmentReady(player, rival)) this.phase = 'countdown';
  }

  private finish(result: NonNullable<OpenWorldRace['result']>): void {
    this.result = result;
    this.phase = 'finished';
    this.opponent.finishRace();
  }

  forfeit(): void {
    if (this.phase !== 'finished') this.finish('loss');
  }
}
