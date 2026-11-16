import type Phaser from 'phaser';
import type { PlayerCar } from './PlayerCar';
import { ENGINE_SOUND as SETTINGS } from './balance/gameBalance';
import engineLoopUrl from '../assets/audio/engine-loop.wav';

const SOUND_KEY = 'player-engine';
type EngineLoop = Phaser.Sound.WebAudioSound | Phaser.Sound.HTML5AudioSound | Phaser.Sound.NoAudioSound;

// Один зацикленный звук только для игрока; физика двигателя остаётся в PlayerCar.
export class EngineSound {
  private loop?: EngineLoop;
  private rate: number = SETTINGS.idleRate;
  private volume = 0;

  static preload(scene: Phaser.Scene): void {
    if (!scene.cache.audio.exists(SOUND_KEY)) scene.load.audio(SOUND_KEY, engineLoopUrl);
  }

  constructor(private readonly scene: Phaser.Scene, private readonly player: PlayerCar) {
    // Ошибка загрузки аудио не должна мешать запуску самой игры.
    if (scene.cache.audio.exists(SOUND_KEY)) {
      this.loop = scene.sound.add(SOUND_KEY, { loop: true, volume: 0, rate: this.rate }) as EngineLoop;
    }
  }

  update(seconds: number, gas: boolean, paused: boolean): void {
    const loop = this.loop;
    if (!loop) return;
    if (paused) {
      if (loop.isPlaying) loop.pause();
      return;
    }

    const progress = this.player.isEngineBroken ? 0 : Math.max(0, Math.min(1, this.player.gearProgress));
    const shifting = this.player.isShifting;
    const targetRate = (SETTINGS.idleRate + progress * (SETTINGS.maxRate - SETTINGS.idleRate))
      * (shifting ? SETTINGS.shiftRateMultiplier : 1);
    const targetVolume = this.player.isEngineBroken ? 0
      : (SETTINGS.idleVolume + progress * SETTINGS.rpmVolume + (gas ? SETTINGS.gasVolume : 0))
        * (shifting ? SETTINGS.shiftVolumeMultiplier : 1);
    const response = this.player.isEngineBroken ? SETTINGS.breakdownResponse : SETTINGS.response;
    const blend = 1 - Math.exp(-response * Math.max(0, seconds));
    this.rate += (targetRate - this.rate) * blend;
    this.volume += (targetVolume - this.volume) * blend;
    // На ровном холостом ходу не пересоздаём аудиопараметры каждый кадр.
    if (Math.abs(loop.rate - this.rate) > SETTINGS.parameterTolerance) loop.setRate(this.rate);
    if (Math.abs(loop.volume - this.volume) > SETTINGS.parameterTolerance) loop.setVolume(this.volume);

    if (this.player.isEngineBroken && this.volume < SETTINGS.parameterTolerance) {
      loop.stop();
      return;
    }
    // Phaser разблокирует звук после клика/клавиши; не ставим воспроизведение в очередь повторно.
    if (this.scene.sound.locked) return;
    if (loop.isPaused) loop.resume();
    else if (!loop.isPlaying) loop.play();
  }

  destroy(): void {
    this.loop?.destroy();
    this.loop = undefined;
  }
}
