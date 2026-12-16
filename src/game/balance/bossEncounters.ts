import type { TrafficSprite } from '../carSprites';
import type { PlayerCarId } from './playerCarBalance';

export const BOSS_START_BOOST = { seconds: 7, accelerationMultiplier: 1.5, speedMultiplier: 1.15 } as const;
export const BOSS_NITRO = { charges: 2, chance: 0.6, seconds: 2, triggerCarLengths: 2, resetCarLengths: 4 } as const;

export type BossEncounter = { name: string; rewardDollars: number; nickname?: string; raceSeconds?: number; hasNitro?: boolean; speedRange: readonly [number, number]; accelerationMultiplier: number; skin: PlayerCarId; profile: TrafficSprite };

export const BOSS_ENCOUNTERS: readonly BossEncounter[] = [
  { name: 'Rovek Bracer 88', nickname: 'Клёпка', rewardDollars: 100, speedRange: [180, 190], accelerationMultiplier: 2.7, skin: 'boss-rustlab', profile: 'traffic-hatchback-white' },
  { name: 'Veyru Jetline 37', nickname: 'Форсаж', raceSeconds: 45, hasNitro: true, rewardDollars: 300, speedRange: [225, 235], accelerationMultiplier: 3, skin: 'boss-5', profile: 'traffic-hatchback-white' },
  { name: 'Veyru Splitter 96', raceSeconds: 45, hasNitro: true, rewardDollars: 500, speedRange: [250, 260], accelerationMultiplier: 3.2, skin: 'boss-6', profile: 'traffic-hatchback-white' },
  { name: 'Veyru Recoil', raceSeconds: 45, rewardDollars: 700, speedRange: [275, 285], accelerationMultiplier: 3.4, skin: 'boss-7', profile: 'traffic-hatchback-white' },
];

export const BOSS_APPROACH = {
  clearAhead: 650,
  spawnMargin: 70,
  closingKmh: 48,
  followResponse: 3,
  arrivalGap: 16,
  previewSeconds: 1,
  exitSeconds: 2,
  zoomIncrease: 0.15,
  timeScale: 1 / 3,
} as const;

export const OFFSCREEN_CRASH = { intervalSeconds: 10, chance: 0.1, speedRatio: 0.5, healthLoss: 15 } as const;

export const BOSS_RACE = {
  firstDriveMeters: 2000,
  nextDriveMeters: 10000,
  firstRetryMeters: 1000,
  retryMeters: 3000,
} as const;
