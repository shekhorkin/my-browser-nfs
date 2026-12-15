import { PLAYER_CARS, SHOP_CAR_IDS, type PlayerCarId, type ShopCarId } from './balance/playerCarBalance';
import { CAR_REPAIR_PRICE_DOLLARS } from './balance/gameBalance';

export type CarCondition = 'healthy' | 'damaged' | 'broken';
export type TransmissionMode = 'manual' | 'automatic';

export const UPGRADES = {
  speed: { label: 'Макс. скорость', percent: 5 },
  acceleration: { label: 'Ускорение', percent: 10 },
  brakes: { label: 'Тормоза', percent: 10 },
} as const;
export type Upgrade = keyof typeof UPGRADES;
export const UPGRADE_PRICES = [100, 200, 300] as const;

interface PlayerProgress {
  health: Partial<Record<PlayerCarId, number>>;
  upgrades: Partial<Record<PlayerCarId, Partial<Record<Upgrade, number>>>>;
  money: number;
  tutorialRewardClaimed: boolean;
  hasStartedTrip: boolean;
  hasFinishedBossRace: boolean;
  destructionWins: number;
  timeAttackDistanceBonus: number;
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
  tutorialCompleted: false,
  hasStartedTrip: false,
  hasFinishedBossRace: false,
  destructionWins: 0,
  timeAttackDistanceBonus: 0,
  recoveryCar: null,
  freeDriveHintPending: false,
  selectedCar: 'starter-nissan',
  transmissionMode: 'manual',
  ownedCars: { 'starter-nissan': 'healthy' },
};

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
  const price = UPGRADE_PRICES[level];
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
