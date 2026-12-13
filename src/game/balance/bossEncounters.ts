import type { TrafficSprite } from '../carSprites';
import type { PlayerCarId } from './playerCarBalance';

export type BossEncounter = { name: string; speedRange: readonly [number, number]; accelerationMultiplier: number; skin: PlayerCarId; profile: TrafficSprite };

export const BOSS_ENCOUNTERS: readonly BossEncounter[] = [
  { name: 'Boss3', speedRange: [200, 210], accelerationMultiplier: 1.35, skin: 'boss-rustlab', profile: 'traffic-hatchback-white' },
  { name: 'Boss5', speedRange: [220, 230], accelerationMultiplier: 1.5, skin: 'boss-5', profile: 'traffic-hatchback-white' },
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
  firstDriveSeconds: 60,
  nextDriveSeconds: 180,
  garageDriveSeconds: 120,
  victoryPreviewSeconds: 2,
} as const;
