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
  phase: 'clearing' | 'staging' | 'waiting' | 'countdown' | 'racing' | 'finished' = 'clearing';
  result: 'win' | 'loss' | 'false-start' | 'draw' | null = null;
  private countdownRemaining: number = RULES.countdownSeconds;
  private raceRemaining: number = RULES.durationSeconds;
  private resultRemaining: number = RULES.resultSeconds;
  private waitingElapsed = 0;

  constructor(
    readonly opponent: TrafficCar,
    private obstacles: { car: TrafficCar; body: TrafficCar['body'] }[]
  ) {
    opponent.beginPreparation();
    opponent.setPreparationSpeed(SETTINGS.startKmh);
  }

  get allowSpawning(): boolean {
    return this.phase === 'clearing' || this.phase === 'racing' || this.phase === 'finished';
  }

  get isPreparing(): boolean {
    return this.phase === 'clearing' || this.phase === 'staging' || this.phase === 'waiting' || this.phase === 'countdown';
  }

  get secondsToBoundary(): number {
    if (this.phase === 'countdown') return this.countdownRemaining;
    if (this.phase === 'racing') return this.raceRemaining;
    if (this.phase === 'finished') return this.resultRemaining;
    return Infinity;
  }

  get hasExpired(): boolean {
    return this.phase === 'finished' && this.resultRemaining === 0;
  }

  get message(): string {
    if (this.phase === 'clearing') return 'Скорость регулируется автоматически. Объедьте машины впереди';
    if (this.phase === 'staging') return 'Машины автоматически выравниваются передними бамперами';
    if (this.phase === 'waiting') return 'Машины выровнены. Нажми ↑, чтобы начать отсчёт';
    if (this.phase === 'countdown') return `${Math.ceil(this.countdownRemaining)}\nДержитесь рядом: ↑ — газ, ↓ — тормоз`;
    if (this.phase === 'racing') {
      const start = this.raceRemaining > RULES.durationSeconds - RULES.startMessageSeconds ? 'Старт!\n' : '';
      return `${start}Осталось: ${Math.ceil(this.raceRemaining)} с`;
    }
    if (this.result === 'false-start') return 'Фальстарт! Поражение';
    if (this.result === 'win') return 'Победа!';
    if (this.result === 'loss') return 'Поражение';
    return 'Ничья';
  }

  update(player: TrafficPlayerState, traffic: readonly TrafficCar[], cameraLeft: number, screenWidth: number, seconds = 0, gasPressed = false): void {
    const rival = this.opponent.state;
    const frontGap = getCarFrontX(player) - getCarFrontX(rival);
    if (this.phase === 'finished') {
      this.resultRemaining = Math.max(0, this.resultRemaining - seconds);
      return;
    }
    if (this.phase === 'racing') {
      this.raceRemaining = Math.max(0, this.raceRemaining - seconds);
      if (this.raceRemaining === 0) this.finish(player.x > rival.x ? 'win' : player.x < rival.x ? 'loss' : 'draw');
      return;
    }
    if (this.phase === 'waiting') {
      if (!isRaceAlignmentReady(player, rival)) {
        this.phase = 'staging';
        this.waitingElapsed = 0;
        this.opponent.setPreparationSpeed(SETTINGS.startKmh, true);
      } else if (gasPressed) {
        this.phase = 'countdown';
      } else {
        this.waitingElapsed += seconds;
        this.updatePreparationSway(this.waitingElapsed);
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
      } else {
        this.updatePreparationSway(this.waitingElapsed + RULES.countdownSeconds - this.countdownRemaining);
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

    // Соперник выбирает соседнюю полосу, игрок подстраивает скорость по переднему бамперу.
    this.opponent.setPreparationSpeed(SETTINGS.startKmh, true);
    const relativeKmh = Math.abs(player.speedX - rival.speedX) / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
    if (this.phase === 'staging' && isRaceAlignmentReady(player, rival)
      && Math.abs(frontGap) <= SETTINGS.frontAlignmentTolerance
      && relativeKmh <= SETTINGS.relativeSpeedToleranceKmh) this.phase = 'waiting';
  }

  private updatePreparationSway(elapsed: number): void {
    const swaySpeedKmh = SETTINGS.countdownSwayPixels * Math.PI / SETTINGS.countdownSwaySeconds
      / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
    this.opponent.setPreparationSpeed(SETTINGS.startKmh
      + Math.sin(elapsed * Math.PI * 2 / SETTINGS.countdownSwaySeconds) * swaySpeedKmh, true);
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
