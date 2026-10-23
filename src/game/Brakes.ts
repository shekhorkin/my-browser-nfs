import {
  OPEN_WORLD_FRICTION, OPEN_WORLD_BRAKE_FORCE, OPEN_WORLD_BRAKE_BUILDUP_SECONDS,
  OPEN_WORLD_BRAKE_HEAT_CAPACITY, OPEN_WORLD_BRAKE_FADE_START, OPEN_WORLD_BRAKE_MIN_EFFICIENCY,
  OPEN_WORLD_BRAKE_COOLING_RATE, OPEN_WORLD_BRAKE_AIR_COOLING_RATE,
} from './balance/gameBalance';

export class Brakes {
  forceMultiplier = 1;
  private pressure = 0;
  private heat = 0;

  get heatLevel(): number {
    return this.heat;
  }

  get efficiency(): number {
    const fade = Math.max(0, (this.heat - OPEN_WORLD_BRAKE_FADE_START) / (1 - OPEN_WORLD_BRAKE_FADE_START));
    return 1 - fade * (1 - OPEN_WORLD_BRAKE_MIN_EFFICIENCY);
  }

  update(seconds: number, speed: number, pressed: boolean): number {
    if (seconds <= 0) return 0;
    const force = OPEN_WORLD_BRAKE_FORCE * this.forceMultiplier * this.updatePressure(seconds, pressed) * this.efficiency;
    const absoluteSpeed = Math.abs(speed);
    const deceleration = OPEN_WORLD_FRICTION + force;
    // Считаем нагрев только за путь до остановки, даже если кадр оказался длинным.
    const movingSeconds = Math.min(seconds, absoluteSpeed / deceleration);
    const distance = absoluteSpeed * movingSeconds - deceleration * movingSeconds ** 2 / 2;
    const cooling = OPEN_WORLD_BRAKE_COOLING_RATE + OPEN_WORLD_BRAKE_AIR_COOLING_RATE * absoluteSpeed;
    this.heat = Math.max(0, Math.min(1,
      this.heat + force * distance / OPEN_WORLD_BRAKE_HEAT_CAPACITY - cooling * seconds));
    return force;
  }

  private updatePressure(seconds: number, pressed: boolean): number {
    if (!pressed) {
      this.pressure = 0;
      return 0;
    }
    const rampSeconds = Math.min(seconds, (1 - this.pressure) * OPEN_WORLD_BRAKE_BUILDUP_SECONDS);
    const previous = this.pressure;
    this.pressure = Math.min(1, this.pressure + rampSeconds / OPEN_WORLD_BRAKE_BUILDUP_SECONDS);
    // Среднее давление за кадр, включая время после окончания нарастания.
    return ((previous + this.pressure) / 2 * rampSeconds + seconds - rampSeconds) / seconds;
  }
}
