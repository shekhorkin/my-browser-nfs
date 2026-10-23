import {
  ENGINE_IDLE_RPM, ENGINE_MAX_RPM, ENGINE_REV_RISE, ENGINE_REV_FALL,
  ENGINE_LOAD_RESPONSE, ENGINE_PEAK_TORQUE, ENGINE_IDLE_TORQUE_RATIO,
  GEAR_POWER_PEAK_RATIO, GEAR_HIGH_SPEED_POWER,
} from './balance/gameBalance';
import type { CarEngineSettings } from './balance/trafficCarBalance';

export class Engine {
  private rpm = ENGINE_IDLE_RPM;
  private settings?: CarEngineSettings;
  private maximumTorque = ENGINE_PEAK_TORQUE;

  setSettings(settings?: CarEngineSettings): void {
    this.settings = settings;
    this.maximumTorque = settings ? Math.max(...settings.torqueCurve.map(point => point[1])) : ENGINE_PEAK_TORQUE;
    this.rpm = Math.max(this.idleRpm, Math.min(this.maxRpm, this.rpm));
  }

  get idleRpm(): number {
    return this.settings?.idleRpm ?? ENGINE_IDLE_RPM;
  }

  get maxRpm(): number {
    return this.settings?.maxRpm ?? ENGINE_MAX_RPM;
  }

  get peakTorque(): number {
    return this.maximumTorque;
  }

  get currentRpm(): number {
    return this.rpm;
  }

  get progress(): number {
    return (this.rpm - this.idleRpm) / (this.maxRpm - this.idleRpm);
  }

  get torque(): number {
    if (this.settings) {
      const curve = this.settings.torqueCurve;
      if (this.rpm <= curve[0][0]) return curve[0][1];
      for (let index = 1; index < curve.length; index += 1) {
        const [rpm, torque] = curve[index];
        if (this.rpm <= rpm) {
          const [previousRpm, previousTorque] = curve[index - 1];
          return previousTorque + (torque - previousTorque) * (this.rpm - previousRpm) / (rpm - previousRpm);
        }
      }
      return curve[curve.length - 1][1];
    }
    // Упрощённая характеристика двигателя: момент зависит от оборотов.
    const progress = this.progress;
    const ratio = progress <= GEAR_POWER_PEAK_RATIO
      ? ENGINE_IDLE_TORQUE_RATIO + (1 - ENGINE_IDLE_TORQUE_RATIO) * progress / GEAR_POWER_PEAK_RATIO
      : 1 + (GEAR_HIGH_SPEED_POWER - 1) * (progress - GEAR_POWER_PEAK_RATIO) / (1 - GEAR_POWER_PEAK_RATIO);
    return ENGINE_PEAK_TORQUE * ratio;
  }

  updateFree(seconds: number, gas: boolean): void {
    const change = gas ? (this.settings?.revRise ?? ENGINE_REV_RISE) : -(this.settings?.revFall ?? ENGINE_REV_FALL);
    this.rpm = Math.max(this.idleRpm, Math.min(this.maxRpm, this.rpm + change * seconds));
  }

  updateLoaded(seconds: number, wheelProgress: number, clutchProgress = 0): void {
    // При трогании автоматическое сцепление плавно связывает двигатель с колёсами.
    const progress = Math.max(0, Math.min(1, Math.max(wheelProgress, clutchProgress)));
    const targetRpm = this.idleRpm + progress * (this.maxRpm - this.idleRpm);
    const response = this.settings?.loadResponse ?? ENGINE_LOAD_RESPONSE;
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-response * seconds));
  }
}
