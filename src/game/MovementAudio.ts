import Phaser from 'phaser';
import wind from '../assets/audio/game/movement/wind.wav';
import tires from '../assets/audio/game/movement/tires.wav';
import scrub from '../assets/audio/game/movement/drift-scrub.wav';
import squeal from '../assets/audio/game/movement/drift-squeal.wav';
import engineStart from '../assets/audio/game/movement/engine-start.wav';
import engineIdle from '../assets/audio/game/movement/engine-idle.wav';
import engineLow from '../assets/audio/game/movement/engine-low.wav';
import engineHigh from '../assets/audio/game/movement/engine-high.wav';
import type { PlayerCar } from './PlayerCar';
import { SPEED_LIMIT_KMH } from './balance/gameBalance';

const clips = { wind, tires, scrub, squeal, engineStart, engineIdle, engineLow, engineHigh };
// Частоты импульсов двигателя в трёх петлях исходной записи.
const ENGINE = {
  idleHz: 28, lowHz: 69, highHz: 178, limitHz: 212,
  idleFadeHz: [38, 58], highFadeHz: [96, 128],
  startVolume: 0.26, idleVolume: 0.09, driveVolume: 0.24, coastVolume: 0.12,
};
const DRIFT = {
  scrub: { threshold: 0.07, range: 0.23, rate: 0.85, release: 0.23 },
  squeal: { threshold: 0.165, range: 0.32, rate: 0.73, release: 0.085 },
  attack: 0.14, ratePerKmh: 0.002, volume: 0.55,
};
const WIND_START_KMH = 45;
const FADE_SECONDS = 0.12;
const RATE_STEP = 0.02;
const IDLE_RATE = 0.8;
type Clip = ReturnType<Phaser.Scene['sound']['add']>;

export class MovementAudio {
  static preload(scene: Phaser.Scene): void {
    for (const [key, url] of Object.entries(clips)) {
      if (!scene.cache.audio.exists(key)) scene.load.audio(key, url);
    }
  }

  private readonly sounds: Partial<Record<keyof typeof clips, Clip>> = {};
  private paused = false;
  private driftActive = false;
  private engineProgress = 0;
  private engineStarted = false;
  drift = 0;
  worldSeconds = 0;

  constructor(scene: Phaser.Scene) {
    for (const key of Object.keys(clips) as (keyof typeof clips)[]) {
      if (!scene.cache.audio.exists(key)) continue;
      // Запускаем дорожки в тишине до нажатия газа.
      const sound = scene.sound.add(key);
      this.sounds[key] = sound;
      if (key === 'engineStart') continue;
      const rate = key === 'scrub' || key === 'squeal' ? DRIFT[key].rate : IDLE_RATE;
      sound.play({ loop: true, volume: 0, rate });
    }
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const sound of Object.values(this.sounds)) sound.destroy();
    });
  }

  update(seconds: number, kmh: number, paused: boolean, exiting: boolean, player: PlayerCar, gas: boolean): void {
    const scale = seconds > 0 ? Math.min(1, this.worldSeconds / seconds) : 1;
    this.worldSeconds = 0;
    if (paused !== this.paused) {
      this.paused = paused;
      for (const sound of Object.values(this.sounds)) {
        if (paused && sound.isPlaying) sound.pause();
        else if (!paused && sound.isPaused) sound.resume();
      }
    }
    if (paused) return;

    const speed = Math.min(1, kmh / SPEED_LIMIT_KMH);
    const air = Math.max(0, (kmh - WIND_START_KMH) / (SPEED_LIMIT_KMH - WIND_START_KMH));
    const fade = 1 - Math.exp(-seconds / FADE_SECONDS);
    this.engine(player, exiting || gas, scale, fade);
    const rate = (IDLE_RATE + speed * 0.4) * (0.5 + scale * 0.5);
    this.loop(this.sounds.wind, 0.42 * air * air * scale, rate, fade);
    this.loop(this.sounds.tires, 0.32 * Math.sqrt(speed) * scale, rate, fade);
    if (exiting) this.driftActive = true;
    if (this.driftActive) {
      this.driftLayer(this.sounds.scrub, DRIFT.scrub, seconds, kmh, exiting);
      this.driftLayer(this.sounds.squeal, DRIFT.squeal, seconds, kmh, exiting);
      if (!exiting && !this.sounds.scrub?.isPlaying && !this.sounds.squeal?.isPlaying) this.driftActive = false;
    }
  }

  private engine(player: PlayerCar, gas: boolean, scale: number, fade: number): void {
    if (!this.engineStarted && !player.isEngineBroken) {
      this.engineStarted = true;
      this.sounds.engineStart?.play({ volume: ENGINE.startVolume });
    }
    this.engineProgress += (player.gearProgress - this.engineProgress) * fade;
    const rpm = Phaser.Math.Clamp(this.engineProgress, 0, 1);
    const hz = ENGINE.idleHz + rpm * (ENGINE.limitHz - ENGINE.idleHz);
    const idle = 1 - Phaser.Math.Percent(hz, ENGINE.idleFadeHz[0], ENGINE.idleFadeHz[1]);
    const high = Phaser.Math.Percent(hz, ENGINE.highFadeHz[0], ENGINE.highFadeHz[1]);
    const volume = player.isEngineBroken ? 0 : scale;
    const load = gas && !player.isShifting ? ENGINE.driveVolume : ENGINE.coastVolume;
    const pitch = hz * (0.5 + scale * 0.5);
    this.loop(this.sounds.engineIdle, volume * ENGINE.idleVolume * Math.sqrt(idle), Math.min(2, pitch / ENGINE.idleHz), fade);
    this.loop(this.sounds.engineLow, volume * load * Math.sqrt(1 - idle - high), pitch / ENGINE.lowHz, fade);
    this.loop(this.sounds.engineHigh, volume * load * Math.sqrt(high), Math.max(0.5, pitch / ENGINE.highHz), fade);
  }

  private driftLayer(sound: Clip | undefined, layer: typeof DRIFT.scrub, seconds: number, kmh: number, exiting: boolean): void {
    if (!sound) return;
    const rate = layer.rate + kmh * DRIFT.ratePerKmh;
    const slip = exiting ? Math.min(1, Math.max(0, (this.drift - layer.threshold) / layer.range)) : 0;
    const target = slip * DRIFT.volume;
    const response = target > sound.volume ? DRIFT.attack : layer.release;
    this.loop(sound, target, rate, 1 - Math.exp(-seconds / response));
    if (!exiting && sound.isPlaying && !sound.volume) sound.stop();
  }

  private loop(sound: Clip | undefined, target: number, rate: number, fade: number): void {
    if (!sound || (!target && !sound.volume)) return;
    const volume = sound.volume + (target - sound.volume) * fade;
    if (!target && volume < 0.001) sound.setVolume(0);
    else if (!target || Math.abs(sound.volume - volume) > 0.00005) sound.setVolume(volume);
    // Phaser пересчитывает точку повтора при каждом изменении темпа.
    if (Math.abs(sound.rate - rate) >= RATE_STEP) sound.setRate(rate);
  }
}
