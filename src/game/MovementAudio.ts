import Phaser from 'phaser';
import nfs from '../assets/audio/music/nfs.mp3';
import noradrenaline from '../assets/audio/music/noradrenaline.mp3';
import fub from '../assets/audio/music/fub.mp3';
import horus4 from '../assets/audio/music/horus4.mp3';
import wind from '../assets/audio/game/movement/wind.wav';
import tires from '../assets/audio/game/movement/tires.wav';
import passBy from '../assets/audio/game/movement/pass-by.wav';
import slipstream from '../assets/audio/game/movement/slipstream.wav';
import scrub from '../assets/audio/game/movement/drift-scrub.wav';
import squeal from '../assets/audio/game/movement/drift-squeal.wav';
import engineStart from '../assets/audio/game/movement/engine-start.wav';
import engineIdle from '../assets/audio/game/movement/engine-idle.wav';
import engineLow from '../assets/audio/game/movement/engine-low.wav';
import engineHigh from '../assets/audio/game/movement/engine-high.wav';
import brake from '../assets/audio/game/movement/brake.wav';
import nitroRush from '../assets/audio/game/movement/nitro.wav';
import greenBoost from '../assets/audio/game/movement/green-boost.wav';
import impactLight from '../assets/audio/game/movement/impact-light.wav';
import impactMedium from '../assets/audio/game/movement/impact-medium.wav';
import impactStrong from '../assets/audio/game/movement/impact-strong.wav';
import engineFailure from '../assets/audio/game/movement/engine-failure.wav';
import cashCoin from '../assets/audio/game/movement/cash-coin.wav';
import repairPickup from '../assets/audio/game/movement/repair-pickup.wav';
import shieldOn from '../assets/audio/game/movement/shield-on.wav';
import shieldBreak from '../assets/audio/game/movement/shield-break.wav';
import ammoPickup from '../assets/audio/game/movement/ammo-pickup.wav';
import shotFire from '../assets/audio/game/movement/shot-fire.wav';
import shotHit from '../assets/audio/game/movement/shot-hit.wav';
import wreckExplosion from '../assets/audio/game/movement/wreck-explosion.wav';
import wreckLanding from '../assets/audio/game/movement/wreck-landing.wav';
import bossWarning from '../assets/audio/game/movement/boss-warning.wav';
import bossArrival from '../assets/audio/game/events/boss-arrival.wav';
import raceStart from '../assets/audio/game/events/race-start.wav';
import challengeStart from '../assets/audio/game/events/challenge-start.wav';
import slowIn from '../assets/audio/game/events/slow-in.wav';
import slowOut from '../assets/audio/game/events/slow-out.wav';
import victory from '../assets/audio/game/events/victory.wav';
import defeat from '../assets/audio/game/events/defeat.wav';
import star from '../assets/audio/game/events/star.wav';
import payout from '../assets/audio/game/events/payout.wav';
import type { PlayerCar } from './PlayerCar';
import type { TrafficPlayerState } from './TrafficCar';
import { LANE_SPACING, OPEN_WORLD_MOVEMENT_SCALE, PIXELS_PER_METER, SPEED_LIMIT_KMH } from './balance/gameBalance';

const DRIVE_TRACKS = [nfs, noradrenaline, fub, horus4];
const DRIVE_MUSIC_VOLUME = 0.12;
const effects = {
  brake, nitroRush, greenBoost, impactLight, impactMedium, impactStrong, engineFailure,
  repairPickup, shieldOn, shieldBreak, ammoPickup, cashCoin,
  shotFire, shotHit, wreckExplosion, wreckLanding, bossWarning,
  bossArrival, raceStart, challengeStart, slowIn, slowOut, victory, defeat, star, payout,
};
const COIN_CHAIN = { gapMs: 450, rateStep: 0.075, maxRate: 1.3 };
const volumes = {
  brake: 0.27, nitroRush: 0.32, greenBoost: 0.36,
  impactLight: 0.28, impactMedium: 0.44, impactStrong: 0.56, engineFailure: 0.42,
  repairPickup: 0.26, shieldOn: 0.28, shieldBreak: 0.35, ammoPickup: 0.31, cashCoin: 0.19,
  shotFire: 0.37, shotHit: 0.39, wreckExplosion: 0.43, wreckLanding: 0.35, bossWarning: 0.32,
  bossArrival: 0.39, raceStart: 0.32, challengeStart: 0.3, slowIn: 0.22, slowOut: 0.22,
  victory: 0.3, defeat: 0.32, star: 0.23, payout: 0.26,
};
const impactSounds = { light: 'impactLight', medium: 'impactMedium', strong: 'impactStrong' } as const;
const BRAKE_SOUND_MIN_KMH = 60;
const clips = { wind, tires, passBy, slipstream, scrub, squeal, engineStart, engineIdle, engineLow, engineHigh, ...effects };
const PASS = { range: 4 * LANE_SPACING, minMps: 4, fullMps: 35, soundMps: 343, volume: 0.32, fade: 0.055 };
const SLIPSTREAM_VOLUME = 0.28;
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

  private readonly sounds: Partial<Record<keyof typeof clips | 'coin2' | 'coin3', Clip>> = {};
  private paused = false;
  private syncMusic?: () => void;
  private passVolume = 0;
  private passRate = 1;
  private slowed = false;
  private driftActive = false;
  private engineProgress = 0;
  private engineStarted = false;
  private braking = false;
  private nitroSeconds = 0;
  private lastCoinMs = -Infinity;
  private coinRate = 1;
  drift = 0;
  worldSeconds = 0;

  constructor(scene: Phaser.Scene) {
    for (const key of Object.keys(clips) as (keyof typeof clips)[]) {
      if (!scene.cache.audio.exists(key)) continue;
      // Запускаем дорожки в тишине до нажатия газа.
      const sound = scene.sound.add(key);
      this.sounds[key] = sound;
      if (key === 'cashCoin') {
        // На максимальной скорости три монеты звучат одновременно.
        this.sounds.coin2 = scene.sound.add(key);
        this.sounds.coin3 = scene.sound.add(key);
      }
      if (key === 'engineStart' || key === 'passBy' || key === 'slipstream' || key in effects) continue;
      const rate = key === 'scrub' || key === 'squeal' ? DRIFT[key].rate : IDLE_RATE;
      sound.play({ loop: true, volume: 0, rate });
    }
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const sound of Object.values(this.sounds)) sound.destroy();
    });
  }

  startMusic(scene: Phaser.Scene): void {
    if (this.syncMusic) return;
    const playlist = Phaser.Utils.Array.Shuffle([...DRIVE_TRACKS]);
    let index = 0;
    const music = new Audio(playlist[index]);
    let gain: GainNode | undefined;
    if (scene.sound instanceof Phaser.Sound.WebAudioSoundManager) {
      const { context, destination } = scene.sound;
      gain = context.createGain();
      gain.gain.value = DRIVE_MUSIC_VOLUME;
      context.createMediaElementSource(music).connect(gain).connect(destination);
    } else music.volume = DRIVE_MUSIC_VOLUME;

    const sync = () => {
      if (this.paused || document.hidden) music.pause();
      else if (music.paused) void music.play().catch(() => { /* Повторяем при следующем действии игрока. */ });
    };
    this.syncMusic = sync;
    music.onended = () => {
      const previous = playlist[index];
      index = (index + 1) % playlist.length;
      if (index === 0) {
        Phaser.Utils.Array.Shuffle(playlist);
        if (playlist[0] === previous) {
          const swap = Phaser.Math.Between(1, playlist.length - 1);
          [playlist[0], playlist[swap]] = [playlist[swap], playlist[0]];
        }
      }
      music.src = playlist[index];
      sync();
    };
    const events = ['visibilitychange', 'keydown', 'touchend', 'mousedown'];
    const listeners = new AbortController();
    events.forEach(event => document.addEventListener(event, sync, { capture: true, signal: listeners.signal }));
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      listeners.abort();
      music.onended = null;
      music.pause();
      music.removeAttribute('src');
      music.load();
      gain?.disconnect();
      this.syncMusic = undefined;
    });
    sync();
  }

  play(effect: keyof typeof effects, rate = 1): void {
    this.sounds[effect]?.play({ volume: volumes[effect], rate });
  }

  setSlowed(active: boolean): void {
    if (active === this.slowed) return;
    this.slowed = active;
    this.play(active ? 'slowIn' : 'slowOut');
  }

  playCoin(nowMs: number): void {
    this.coinRate = nowMs - this.lastCoinMs <= COIN_CHAIN.gapMs
      ? Math.min(COIN_CHAIN.maxRate, this.coinRate + COIN_CHAIN.rateStep) : 1;
    this.lastCoinMs = nowMs;
    const { cashCoin, coin2, coin3 } = this.sounds;
    const voice = !cashCoin?.isPlaying ? cashCoin : !coin2?.isPlaying ? coin2 : coin3;
    voice?.play({ volume: volumes.cashCoin, rate: this.coinRate });
  }

  playImpact(impact: keyof typeof impactSounds): void {
    this.play(impactSounds[impact]);
  }

  trackPass(player: TrafficPlayerState, car: TrafficPlayerState): void {
    const dx = car.x - player.x;
    const dy = Math.abs(car.y - player.y);
    if (Math.abs(dx) >= PASS.range || dy < LANE_SPACING / 2 || car.speedX <= 0) return;
    const closing = (player.speedX - car.speedX) / (PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE);
    if (closing <= PASS.minMps) return;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const volume = PASS.volume * (1 - distance / PASS.range) * Phaser.Math.Percent(closing, PASS.minMps, PASS.fullMps);
    // В плотном трафике оставляем один самый слышимый автомобиль.
    if (volume <= this.passVolume) return;
    this.passVolume = volume;
    this.passRate = 1 + closing * dx / distance / PASS.soundMps;
  }

  setBraking(active: boolean, kmh: number): void {
    if (active && !this.braking && kmh >= BRAKE_SOUND_MIN_KMH && !this.sounds.brake?.isPlaying) {
      this.play('brake');
    }
    this.braking = active;
  }

  update(seconds: number, kmh: number, paused: boolean, exiting: boolean, player: PlayerCar, gas: boolean): void {
    const scale = seconds > 0 ? Math.min(1, this.worldSeconds / seconds) : 1;
    this.worldSeconds = 0;
    if (paused !== this.paused) {
      this.paused = paused;
      this.syncMusic?.();
      for (const sound of Object.values(this.sounds)) {
        if (paused && sound.isPlaying) sound.pause();
        else if (!paused && sound.isPaused) sound.resume();
      }
    }
    if (paused) return;

    // Нитро расходуется по игровому времени и замирает при появлении босса.
    const nitro = this.sounds.nitroRush;
    const remaining = player.remainingNitroSeconds;
    if (nitro && remaining > this.nitroSeconds) this.play('nitroRush');
    else if (nitro && remaining > 0) {
      const elapsed = this.nitroSeconds - remaining;
      if (!elapsed && nitro.isPlaying) nitro.pause();
      if (elapsed && nitro.isPaused) nitro.resume();
      if (elapsed && seconds > 0 && Math.abs(nitro.rate - scale) >= RATE_STEP) nitro.setRate(scale);
    } else if (nitro && this.nitroSeconds > 0) nitro.stop();
    this.nitroSeconds = remaining;

    const speed = Math.min(1, kmh / SPEED_LIMIT_KMH);
    const air = Math.max(0, (kmh - WIND_START_KMH) / (SPEED_LIMIT_KMH - WIND_START_KMH));
    const fade = 1 - Math.exp(-seconds / FADE_SECONDS);
    this.engine(player, exiting || gas, scale, fade);
    const rate = (IDLE_RATE + speed * 0.4) * (0.5 + scale * 0.5);
    this.ambientLoop(this.sounds.passBy, this.passVolume * scale, this.passRate * (0.5 + 0.5 * scale),
      1 - Math.exp(-seconds / PASS.fade));
    this.passVolume = 0;
    this.ambientLoop(this.sounds.slipstream, SLIPSTREAM_VOLUME * player.slipstream * scale, rate, fade);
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
    if (this.engineStarted && player.isEngineBroken) {
      this.engineStarted = false;
      this.play('engineFailure');
    } else if (!this.engineStarted && !player.isEngineBroken) {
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

  private ambientLoop(sound: Clip | undefined, target: number, rate: number, fade: number): void {
    if (!sound || (!target && !sound.isPlaying)) return;
    if (!sound.isPlaying) sound.play({ loop: true, volume: 0, rate });
    this.loop(sound, target, rate, fade);
    if (!target && !sound.volume) sound.stop();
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
