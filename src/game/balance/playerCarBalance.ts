import starterNissanUrl from '../../assets/cars/Boss10.png';
import challengerUrl from '../../assets/cars/player.png';
import freeHatchbackUrl from '../../assets/cars/starter-free-hatchback.png';
import budgetSedanUrl from '../../assets/cars/starter-budget-sedan.png';
import budgetCoupeUrl from '../../assets/cars/starter-budget-coupe.png';
import rustlabBossUrl from '../../assets/cars/RUSTLAB-boss.png';
import type { CarPerformance } from './trafficCarBalance';

export interface HoodSmokeOutlet {
  xRatio: number;
  yRatio: number;
}

// Общая пятиступенчатая коробка стартовых машин. Модели отличаются тягой и скоростью переключений.
const BUDGET_DRIVETRAIN = {
  engine: {
    idleRpm: 900, maxRpm: 8000, revRise: 4500, revFall: 2800, loadResponse: 12,
    torqueCurve: [
      [900, 65], [2000, 105], [3000, 140], [4000, 165], [5000, 160],
      [6000, 150], [6500, 140], [7000, 115], [7500, 75], [8000, 45],
    ],
  },
  transmission: {
    finalDrive: 4.4,
    wheelDiameterMeters: 0.6,
    gears: [
      { ratio: 3.2, accelerationMps2: 3.5 },
      { ratio: 2.1, accelerationMps2: 3 },
      { ratio: 1.5, accelerationMps2: 2.6 },
      { ratio: 1.1, accelerationMps2: 2.3 },
      { ratio: 0.85, accelerationMps2: 2 },
    ],
    dragMps2At100Kmh: 0.05,
    shiftDecelerationMps2: 0.75,
  },
  shiftZone: { minRpm: 6500, maxRpm: 7000 },
  launch: {
    minRpm: 3500, maxRpm: 4500, seconds: 1.2,
    goodMultiplier: 1.3, lowMultiplier: 0.55, highMultiplier: 0.65,
  },
} as const;

// Индивидуальные настройки машин игрока. Скорость — км/ч, разгон — м/с², время — секунды.
// Передаточные числа задают скорости передач и падение оборотов; тягу подгоняем accelerationMps2.
export const PLAYER_CARS = {
  'starter-nissan': {
    name: 'Nissan Silvia',
    image: starterNissanUrl,
    // Доли размеров обрезанного спрайта от центра: передняя кромка и стыки с крыльями.
    hoodSmokeOutlets: [
      { xRatio: 0.45, yRatio: 0 },
      { xRatio: 0.31, yRatio: -0.34 },
      { xRatio: 0.31, yRatio: 0.34 },
    ],
    maxKmh: 200,
    accelerationMultiplier: 1,
    shiftSeconds: 0.3,
    engine: {
      idleRpm: 900,
      maxRpm: 8000,
      revRise: 4500,
      revFall: 2800,
      loadResponse: 12,
      // Кривая задаёт форму тяги; её силу на каждой передаче задаёт accelerationMps2.
      torqueCurve: [
        [900, 85], [2000, 145], [3000, 195], [4000, 225], [5000, 220],
        [6000, 205], [6500, 190], [7000, 155], [7500, 95], [8000, 60],
      ],
    },
    transmission: {
      // Разгон при старте с 4000 об/мин и переключениях около 6500: 0–100 ≈ 9 с, 0–200 ≈ 23 с.
      finalDrive: 4.083,
      wheelDiameterMeters: 0.615,
      gears: [
        { ratio: 2.9071, accelerationMps2: 4.1 },
        { ratio: 1.9888, accelerationMps2: 3.5 },
        { ratio: 1.5373, accelerationMps2: 3.03 },
        { ratio: 1.2179, accelerationMps2: 2.64 },
        { ratio: 1, accelerationMps2: 2.33 },
        { ratio: 0.8624, accelerationMps2: 2.1 },
      ],
      dragMps2At100Kmh: 0.05,
      shiftDecelerationMps2: 0.75,
    },
    shiftZone: { minRpm: 6500, maxRpm: 7000 },
    launch: {
      minRpm: 3500, maxRpm: 4500, seconds: 1.2,
      goodMultiplier: 1.3, lowMultiplier: 0.55, highMultiplier: 0.65,
    },
  },
  'dodge-challenger': {
    name: 'Dodge Challenger',
    image: challengerUrl,
    hoodSmokeOutlets: [
      { xRatio: 0.445, yRatio: 0 },
      { xRatio: 0.34, yRatio: -0.3 },
      { xRatio: 0.34, yRatio: 0.3 },
    ],
    maxKmh: 264,
    accelerationMultiplier: 1,
    shiftSeconds: 0.25,
    // Прежний двигатель Dodge; пока без transmission используется старая коробка GEARS.
    // Собственную коробку можно задать здесь тем же блоком transmission, что у Nissan.
    engine: {
      idleRpm: 900,
      maxRpm: 8000,
      revRise: 4500,
      revFall: 2800,
      loadResponse: 12,
      torqueCurve: [[900, 87.5], [5515, 250], [8000, 87.5]],
    },
    shiftZone: { minRpm: 6580, maxRpm: 7645 },
    launch: {
      minRpm: 6580, maxRpm: 7645, seconds: 1.2,
      goodMultiplier: 1.4, lowMultiplier: 0.55, highMultiplier: 0.65,
    },
  },
  'starter-free-hatchback': {
    ...BUDGET_DRIVETRAIN,
    name: 'Старый хэтчбек',
    image: freeHatchbackUrl,
    purchasePriceDollars: 0,
    hoodSmokeOutlets: [
      { xRatio: 0.45, yRatio: 0 },
      { xRatio: 0.32, yRatio: -0.36 },
      { xRatio: 0.32, yRatio: 0.36 },
    ],
    maxKmh: 140,
    accelerationMultiplier: 0.85,
    shiftSeconds: 0.5,
  },
  'starter-budget-sedan': {
    ...BUDGET_DRIVETRAIN,
    name: 'Бюджетный седан',
    image: budgetSedanUrl,
    purchasePriceDollars: 200,
    hoodSmokeOutlets: [
      { xRatio: 0.45, yRatio: 0 },
      { xRatio: 0.32, yRatio: -0.34 },
      { xRatio: 0.32, yRatio: 0.34 },
    ],
    maxKmh: 165,
    accelerationMultiplier: 1,
    shiftSeconds: 0.4,
  },
  'starter-budget-coupe': {
    ...BUDGET_DRIVETRAIN,
    name: 'Бюджетное купе',
    image: budgetCoupeUrl,
    purchasePriceDollars: 500,
    hoodSmokeOutlets: [
      { xRatio: 0.45, yRatio: 0 },
      { xRatio: 0.3, yRatio: -0.35 },
      { xRatio: 0.3, yRatio: 0.35 },
    ],
    maxKmh: 185,
    accelerationMultiplier: 1.15,
    shiftSeconds: 0.3,
  },
  'boss-rustlab': {
    ...BUDGET_DRIVETRAIN,
    name: 'RUSTLAB',
    image: rustlabBossUrl,
    hoodSmokeOutlets: [
      { xRatio: 0.45, yRatio: 0 },
      { xRatio: 0.31, yRatio: -0.34 },
      { xRatio: 0.31, yRatio: 0.34 },
    ],
    maxKmh: 135,
    accelerationMultiplier: 0.8,
    shiftSeconds: 0.4,
  },
} as const satisfies Record<string, CarPerformance & {
  name: string; image: string; hoodSmokeOutlets: readonly HoodSmokeOutlet[];
  purchasePriceDollars?: number;
}>;

export type PlayerCarId = keyof typeof PLAYER_CARS;

export const STARTER_CAR_IDS = [
  'starter-free-hatchback', 'starter-budget-sedan', 'starter-budget-coupe',
] as const satisfies readonly PlayerCarId[];

export type StarterCarId = typeof STARTER_CAR_IDS[number];
