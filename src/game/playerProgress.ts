import { PLAYER_CARS, type PlayerCarId, type StarterCarId } from './balance/playerCarBalance';
import { CAR_REPAIR_PRICE_DOLLARS } from './balance/gameBalance';

export type CarCondition = 'healthy' | 'damaged' | 'broken';
export type TransmissionMode = 'manual' | 'automatic';

interface PlayerProgress {
  money: number;
  tutorialRewardClaimed: boolean;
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
  money: 0,
  tutorialRewardClaimed: false,
  tutorialCompleted: false,
  recoveryCar: null,
  freeDriveHintPending: false,
  selectedCar: 'starter-nissan',
  transmissionMode: 'manual',
  ownedCars: { 'starter-nissan': 'healthy' },
};

export function selectStarterCar(id: StarterCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  const purchasePrice = PLAYER_CARS[id].purchasePriceDollars;
  if (condition === 'broken' && purchasePrice > 0) return false;
  const price = condition === undefined ? purchasePrice : 0;
  if (playerProgress.money < price) return false;
  playerProgress.money -= price;
  // Бесплатный хэтчбек можно получить повторно, чтобы не остаться без машины и денег.
  playerProgress.ownedCars[id] = condition === undefined || condition === 'broken' ? 'healthy' : condition;
  playerProgress.selectedCar = id;
  if (playerProgress.tutorialCompleted) playerProgress.freeDriveHintPending = true;
  return true;
}

export function repairSelectedCar(): boolean {
  return repairCar(playerProgress.selectedCar);
}

export function repairCar(id: PlayerCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  if (condition === undefined || condition === 'healthy' || playerProgress.money < CAR_REPAIR_PRICE_DOLLARS) return false;
  playerProgress.money -= CAR_REPAIR_PRICE_DOLLARS;
  playerProgress.ownedCars[id] = 'healthy';
  return true;
}

export function selectOwnedCar(id: PlayerCarId): boolean {
  const condition = playerProgress.ownedCars[id];
  if (condition === undefined || condition === 'broken') return false;
  playerProgress.selectedCar = id;
  return true;
}
