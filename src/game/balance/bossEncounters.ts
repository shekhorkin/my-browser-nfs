import type { TrafficSprite } from '../carSprites';
import type { PlayerCarId } from './playerCarBalance';

export type BossEncounter = { name: string; distanceMeters: number; skin: PlayerCarId; profile: TrafficSprite };

export const BOSS_ENCOUNTERS: readonly BossEncounter[] = [
  { name: 'RUSTLAB', distanceMeters: 1000, skin: 'boss-rustlab', profile: 'traffic-hatchback-white' },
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
  minMaximumKmh: 200,
  maxMaximumKmh: 210,
  accelerationMultiplier: 1.35,
  victoryPreviewSeconds: 2,
} as const;
