import starterNissanUrl from '../../assets/cars/starter-nissan.png';
import challengerUrl from '../../assets/cars/player.png';
import type { CarPerformance } from './trafficCarBalance';

// Индивидуальные настройки машин игрока. Скорость — км/ч, разгон — м/с², время — секунды.
// Передаточные числа задают скорости передач и падение оборотов; тягу подгоняем accelerationMps2.
export const PLAYER_CARS = {
  'starter-nissan': {
    name: 'Nissan Silvia',
    image: starterNissanUrl,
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
} as const satisfies Record<string, CarPerformance & { name: string; image: string }>;

export type PlayerCarId = keyof typeof PLAYER_CARS;

// Здесь выбирается стартовая машина. Выбор сохраняется между режимами и рестартами до обновления страницы.
// Для смены во время игры вызывайте player.changeCar('dodge-challenger').
export const playerCarSelection: { current: PlayerCarId } = { current: 'starter-nissan' };
