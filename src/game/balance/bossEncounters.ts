import type { TrafficSprite } from '../carSprites';
import type { PlayerCarId } from './playerCarBalance';

export const BOSS_NITRO = { charges: 2, chance: 0.6, seconds: 2, triggerCarLengths: 2, resetCarLengths: 4 } as const;

export type BossEncounter = { name: string; raceSeconds?: number; hasNitro?: boolean; speedRange: readonly [number, number]; accelerationMultiplier: number; skin: PlayerCarId; profile: TrafficSprite };

export const BOSS_ENCOUNTERS: readonly BossEncounter[] = [
  { name: 'Boss3', speedRange: [200, 210], accelerationMultiplier: 1.35, skin: 'boss-rustlab', profile: 'traffic-hatchback-white' },
  { name: 'Boss5', raceSeconds: 45, hasNitro: true, speedRange: [220, 230], accelerationMultiplier: 1.5, skin: 'boss-5', profile: 'traffic-hatchback-white' },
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

export const BOSS_RACE = {
  firstDriveMeters: 2000,
  nextDriveMeters: 6000,
  garageDriveMeters: 1000,
  victoryPreviewSeconds: 2,
} as const;
