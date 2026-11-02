import type { TrafficSprite } from '../carSprites';
import { PLAYER_CARS } from './playerCarBalance';

export interface CarEngineSettings {
  idleRpm: number;
  maxRpm: number;
  revRise: number;
  revFall: number;
  loadResponse: number;
  // Точки [об/мин, Н·м], по возрастанию оборотов. Между точками — плавная интерполяция.
  torqueCurve: readonly (readonly [number, number])[];
}

export interface CarTransmissionSettings {
  finalDrive: number;
  wheelDiameterMeters: number;
  // Передаточное число определяет обороты, accelerationMps2 — пиковый разгон на передаче.
  gears: readonly { ratio: number; accelerationMps2: number }[];
  // Сопротивление на 100 км/ч (м/с²); растёт пропорционально квадрату скорости.
  dragMps2At100Kmh: number;
  // Потеря скорости при переключении, м/с².
  shiftDecelerationMps2: number;
}

export interface CarLaunchSettings {
  minRpm: number;
  maxRpm: number;
  seconds: number;
  goodMultiplier: number;
  lowMultiplier: number;
  highMultiplier: number;
}

export interface CarPerformance {
  maxKmh: number;
  accelerationMultiplier: number;
  shiftSeconds: number;
  // Без этих настроек трафик использует прежние двигатель и коробку.
  engine?: CarEngineSettings;
  transmission?: CarTransmissionSettings;
  shiftZone?: { minRpm: number; maxRpm: number };
  launch?: CarLaunchSettings;
}

// Один набор выбирается при спауне и используется и в трафике, и в гонке.
// Диапазоны: максимальные км/ч, множитель тяги на передачах, секунды переключения.
interface TrafficCarProfile extends Omit<CarPerformance, 'maxKmh' | 'accelerationMultiplier' | 'shiftSeconds'> {
  maxKmh: readonly [number, number];
  accelerationMultiplier: readonly [number, number];
  shiftSeconds: readonly [number, number];
}

// Легковые используют уже настроенный двигатель Nissan; модели меняют тягу, коробку и предел скорости.
const ROAD_CAR = {
  engine: PLAYER_CARS['starter-nissan'].engine,
  transmission: PLAYER_CARS['starter-nissan'].transmission,
  shiftZone: PLAYER_CARS['starter-nissan'].shiftZone,
};

export const TRAFFIC_CAR_PROFILES = {
  'traffic-hatchback-white': {
    ...ROAD_CAR,
    transmission: { ...ROAD_CAR.transmission, finalDrive: 4.4 },
    // Соперник по силам бесплатному стартовому хэтчбеку (140 км/ч).
    maxKmh: [125, 135], accelerationMultiplier: [0.65, 0.8], shiftSeconds: [0.4, 0.5],
  },
  'traffic-sedan-black': {
    ...ROAD_CAR,
    maxKmh: [200, 225], accelerationMultiplier: [0.9, 1.08], shiftSeconds: [0.3, 0.4],
  },
  'traffic-wagon-gray': {
    ...ROAD_CAR,
    maxKmh: [190, 215], accelerationMultiplier: [0.8, 0.95], shiftSeconds: [0.32, 0.45],
  },
  'traffic-coupe-silver': {
    ...ROAD_CAR,
    transmission: { ...ROAD_CAR.transmission, finalDrive: 3.8 },
    maxKmh: [225, 245], accelerationMultiplier: [0.9, 1.05], shiftSeconds: [0.25, 0.35],
  },
  'traffic-minivan-blue': {
    ...ROAD_CAR,
    maxKmh: [170, 190], accelerationMultiplier: [0.68, 0.82], shiftSeconds: [0.4, 0.5],
  },
  'traffic-suv-green': {
    ...ROAD_CAR,
    maxKmh: [185, 210], accelerationMultiplier: [0.75, 0.9], shiftSeconds: [0.35, 0.5],
  },
  'traffic-jeep-beige': {
    ...ROAD_CAR,
    maxKmh: [170, 190], accelerationMultiplier: [0.65, 0.8], shiftSeconds: [0.4, 0.55],
  },
  'traffic-pickup-red': {
    ...ROAD_CAR,
    maxKmh: [175, 200], accelerationMultiplier: [0.65, 0.82], shiftSeconds: [0.4, 0.55],
  },
  'traffic-van-white': {
    ...ROAD_CAR,
    maxKmh: [165, 185], accelerationMultiplier: [0.58, 0.7], shiftSeconds: [0.45, 0.6],
  },
  'traffic-truck-gray': {
    engine: {
      idleRpm: 650, maxRpm: 4000, revRise: 1700, revFall: 1200, loadResponse: 8,
      torqueCurve: [
        [650, 180], [1000, 340], [1500, 450], [2200, 500],
        [2800, 460], [3200, 390], [3600, 300], [4000, 190],
      ],
    },
    transmission: {
      finalDrive: 3.5, wheelDiameterMeters: 0.9,
      gears: [
        { ratio: 4.8, accelerationMps2: 3 },
        { ratio: 3, accelerationMps2: 2.55 },
        { ratio: 2.1, accelerationMps2: 2.25 },
        { ratio: 1.55, accelerationMps2: 1.95 },
        { ratio: 1.2, accelerationMps2: 1.7 },
        { ratio: 0.96, accelerationMps2: 1.5 },
      ],
      dragMps2At100Kmh: 0.07, shiftDecelerationMps2: 0.75,
    },
    shiftZone: { minRpm: 3100, maxRpm: 3400 },
    maxKmh: [160, 175], accelerationMultiplier: [0.75, 0.9], shiftSeconds: [0.55, 0.75],
  },
  'rival-red': {
    ...ROAD_CAR,
    transmission: { ...ROAD_CAR.transmission, finalDrive: 3.5 },
    maxKmh: [250, 280], accelerationMultiplier: [1.05, 1.25], shiftSeconds: [0.25, 0.35],
  },
} as const satisfies Record<TrafficSprite | 'rival-red', TrafficCarProfile>;
