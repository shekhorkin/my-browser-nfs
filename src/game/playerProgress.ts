import { PLAYER_CARS, SHOP_CAR_IDS, type PlayerCarId, type ShopCarId } from './balance/playerCarBalance';
import { NITRO, CAR_REPAIR_PRICE_DOLLARS } from './balance/gameBalance';

export type CarCondition = 'healthy' | 'damaged' | 'broken';
export type TransmissionMode = 'manual' | 'automatic';

export const UPGRADES = {
  speed: { label: 'Макс. скорость', percent: 5 },
  acceleration: { label: 'Ускорение', percent: 10 },
  brakes: { label: 'Тормоза', percent: 10 },
} as const;
export type Upgrade = keyof typeof UPGRADES;
export const MAX_UPGRADE_LEVEL = 3;
const FIRST_UPGRADE_PRICE: Partial<Record<PlayerCarId, number>> = {
  'starter-nissan': 100, 'boss-rustlab': 150, 'shop-boss9': 200,
  'shop-sonic': 250, 'boss-5': 300, 'shop-rustlab': 350,
  'boss-6': 400, 'shop-rustlab2': 450, 'boss-7': 500,
};

export function upgradePrice(id: PlayerCarId, level: number): number | undefined {
  if (level >= MAX_UPGRADE_LEVEL) return undefined;
  return (FIRST_UPGRADE_PRICE[id] ?? 100) * (level + 1);
}

interface PlayerProgress {
  health: Partial<Record<PlayerCarId, number>>;
  upgrades: Partial<Record<PlayerCarId, Partial<Record<Upgrade, number>>>>;
  money: number;
  tutorialRewardClaimed: boolean;
  fireHintSeen: boolean;
  nitroHintSeen: boolean;
  nitroInstalled: Partial<Record<PlayerCarId, boolean>>;
  bossMetersLeft?: number;
  hasFinishedBossRace: boolean;
  tutorialCompleted: boolean;
  recoveryCar: PlayerCarId | null;
  freeDriveHintPending: boolean;
  selectedCar: PlayerCarId;
  transmissionMode: TransmissionMode;
  // Отсутствующая модель ещё не принадлежит игроку. Состояние хранится отдельно для каждой машины.
  ownedCars: Partial<Record<PlayerCarId, CarCondition>>;
}

// Прогресс сохраняется между поездками и меню до обновления страницы.
export const playerProgress: PlayerProgress = {
  health: {},
  upgrades: {},
  money: 0,
  tutorialRewardClaimed: false,
  fireHintSeen: false,
  nitroHintSeen: false,
  nitroInstalled: {},
  tutorialCompleted: false,
  hasFinishedBossRace: false,
  recoveryCar: null,
  freeDriveHintPending: false,
  selectedCar: 'starter-nissan',
  transmissionMode: 'manual',
  ownedCars: { 'starter-nissan': 'healthy' },
};

export function hasNitro(id: PlayerCarId): boolean {
  return id === NITRO.factoryCar || !!playerProgress.nitroInstalled[id];
}

export function buyNitro(id: PlayerCarId): boolean {
  const { ownedCars, money } = playerProgress;
  if (!ownedCars[NITRO.factoryCar] || !ownedCars[id] || hasNitro(id) || money < NITRO.price) return false;
  playerProgress.money -= NITRO.price;
  playerProgress.nitroInstalled[id] = true;
  return true;
}

export function claimFireHint(): boolean {
  if (playerProgress.fireHintSeen) return false;
  playerProgress.fireHintSeen = true;
  return true;
}

export function buyShopCar(id: ShopCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  const purchasePrice = PLAYER_CARS[id].purchasePriceDollars;
  if (condition !== undefined) return selectOwnedCar(id);
  if (playerProgress.money < purchasePrice) return false;
  playerProgress.money -= purchasePrice;
  playerProgress.ownedCars[id] = 'healthy';
  playerProgress.selectedCar = id;
  if (playerProgress.tutorialCompleted) playerProgress.freeDriveHintPending = true;
  return true;
}

export function upgradeLevel(id: PlayerCarId, kind: Upgrade): number {
  return playerProgress.upgrades[id]?.[kind] ?? 0;
}

export function upgradeFactor(id: PlayerCarId, kind: Upgrade): number {
  return 1 + upgradeLevel(id, kind) * UPGRADES[kind].percent / 100;
}

export function buyUpgrade(id: PlayerCarId, kind: Upgrade): boolean {
  const level = upgradeLevel(id, kind);
  const price = upgradePrice(id, level);
  if (!playerProgress.ownedCars[id] || price === undefined || playerProgress.money < price) return false;
  playerProgress.money -= price;
  (playerProgress.upgrades[id] ??= {})[kind] = level + 1;
  return true;
}

export function repairPrice(id: PlayerCarId): number {
  if (id === 'starter-nissan' && playerProgress.ownedCars[id] === 'broken'
    && playerProgress.money < CAR_REPAIR_PRICE_DOLLARS
    && !Object.values(playerProgress.ownedCars).some(state => state === 'healthy' || state === 'damaged')
    && !SHOP_CAR_IDS.some(model => !playerProgress.ownedCars[model] && PLAYER_CARS[model].purchasePriceDollars <= playerProgress.money)) return 0;
  return CAR_REPAIR_PRICE_DOLLARS;
}

export function repairSelectedCar(): boolean {
  return repairCar(playerProgress.selectedCar);
}

export function repairCar(id: PlayerCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  if (condition === undefined || condition === 'healthy' || playerProgress.money < repairPrice(id)) return false;
  playerProgress.money -= repairPrice(id);
  playerProgress.ownedCars[id] = 'healthy';
  playerProgress.health[id] = 100;
  return true;
}

export function selectOwnedCar(id: PlayerCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  if (condition === undefined || condition === 'broken') return false;
  playerProgress.selectedCar = id;
  return true;
}
