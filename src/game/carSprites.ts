import type Phaser from 'phaser';
import redUrl from '../assets/cars/starter-budget-coupe.png';
import hatchbackUrl from '../assets/cars/traffic/01-hatchback-white.png';
import sedanUrl from '../assets/cars/traffic/02-sedan-black.png';
import wagonUrl from '../assets/cars/traffic/03-wagon-gray.png';
import coupeUrl from '../assets/cars/traffic/04-coupe-silver.png';
import minivanUrl from '../assets/cars/traffic/05-minivan-blue.png';
import suvUrl from '../assets/cars/traffic/06-suv-green.png';
import jeepUrl from '../assets/cars/traffic/07-jeep-beige.png';
import pickupUrl from '../assets/cars/traffic/08-pickup-red.png';
import vanUrl from '../assets/cars/traffic/09-van-white.png';
import truckUrl from '../assets/cars/traffic/10-truck-white.png';
import dungeonTruckUrl from '../assets/cars/traffic/10-truck-dungeon-cupcakes.png';
import { CAR_LENGTH, CIVILIAN_CAR_LENGTH_SCALES } from './balance/gameBalance';
import { PLAYER_CARS, type PlayerCarId } from './balance/playerCarBalance';

const TRAFFIC_IMAGES = {
  'traffic-hatchback-white': hatchbackUrl,
  'traffic-sedan-black': sedanUrl,
  'traffic-wagon-gray': wagonUrl,
  'traffic-coupe-silver': coupeUrl,
  'traffic-minivan-blue': minivanUrl,
  'traffic-suv-green': suvUrl,
  'traffic-jeep-beige': jeepUrl,
  'traffic-pickup-red': pickupUrl,
  'traffic-van-white': vanUrl,
  'traffic-truck-gray': truckUrl,
} as const;

export type TrafficSprite = keyof typeof TRAFFIC_IMAGES;
export const TRAFFIC_SPRITES = Object.keys(TRAFFIC_IMAGES) as TrafficSprite[];

// Редкий скин не входит в список случайных моделей: его появлением управляет счётчик спаунов.
export const RARE_TRUCK_SPRITE = 'traffic-truck-dungeon';
const TRAFFIC_SKIN_IMAGES = { [RARE_TRUCK_SPRITE]: dungeonTruckUrl } as const;

export const TRAFFIC_MODEL_NAMES: Record<TrafficSprite | typeof RARE_TRUCK_SPRITE, string> = {
  'traffic-hatchback-white': 'Mireto Mino 1.5',
  'traffic-sedan-black': 'Mireto Tavri LX',
  'traffic-wagon-gray': 'Mireto Tavri Tour',
  'traffic-coupe-silver': 'Mireto Sairo GT',
  'traffic-minivan-blue': 'Mireto Navilo',
  'traffic-suv-green': 'Torvane Keld',
  'traffic-jeep-beige': 'Torvane Crag',
  'traffic-pickup-red': 'Torvane Haul 4×4',
  'traffic-van-white': 'Galdren Parcel 120',
  'traffic-truck-gray': 'Galdren Freight 280',
  [RARE_TRUCK_SPRITE]: 'Galdren Freight 280 «Кексорейс»',
};

const PLAYER_IMAGES = Object.fromEntries(
  Object.entries(PLAYER_CARS).map(([id, car]) => [id, car.image])
) as Record<PlayerCarId, string>;

const CAR_IMAGES = {
  ...PLAYER_IMAGES,
  'rival-red': redUrl,
  ...TRAFFIC_IMAGES,
  ...TRAFFIC_SKIN_IMAGES,
} as const;

export type CarSprite = keyof typeof CAR_IMAGES;

// PNG bounds (alpha >= 16): x, y, width, height. Recalculate when replacing artwork.
const CAR_BODY_BOUNDS: Record<CarSprite, readonly [number, number, number, number]> = {
  'traffic-hatchback-white': [97, 149, 1351, 687],
  'traffic-sedan-black': [30, 147, 1480, 700],
  'traffic-wagon-gray': [64, 195, 1411, 632],
  'traffic-coupe-silver': [33, 65, 1471, 807],
  'traffic-minivan-blue': [74, 195, 1387, 639],
  'traffic-suv-green': [59, 151, 1426, 686],
  'traffic-jeep-beige': [77, 142, 1378, 732],
  'traffic-pickup-red': [53, 166, 1437, 619],
  'traffic-van-white': [55, 190, 1432, 636],
  'traffic-truck-gray': [64, 247, 1419, 527],
  'rival-red': [18, 192, 1501, 615],
  'traffic-truck-dungeon': [65, 248, 1417, 525],
  'starter-nissan': [49, 149, 1437, 714],
  'dodge-challenger': [49, 149, 1437, 714],
  'starter-free-hatchback': [47, 155, 1443, 683],
  'starter-budget-sedan': [40, 190, 1464, 643],
  'starter-budget-coupe': [18, 192, 1501, 615],
  'shop-boss9': [17, 167, 1488, 701],
  'shop-sonic': [16, 168, 1503, 700],
  'shop-rustlab': [30, 159, 1477, 737],
  'shop-rustlab2': [27, 151, 1477, 733],
  'boss-7': [31, 177, 1475, 685],
  'boss-6': [29, 169, 1475, 687],
  'boss-5': [28, 168, 1480, 690],
  'boss-rustlab': [14, 169, 1509, 684],
};
const CAR_BODY_FRAME = 'body';

export function preloadCars(scene: Phaser.Scene, cars: readonly CarSprite[] = Object.keys(CAR_IMAGES) as CarSprite[]): void {
  for (const key of cars) {
    if (!scene.textures.exists(key)) scene.load.image(key, CAR_IMAGES[key]);
  }
}

function getCarFrame(scene: Phaser.Scene, car: CarSprite): Phaser.Textures.Frame {
  const texture = scene.textures.get(car);
  if (texture.has(CAR_BODY_FRAME)) return texture.get(CAR_BODY_FRAME);

  texture.add(CAR_BODY_FRAME, 0, ...CAR_BODY_BOUNDS[car]);
  return texture.get(CAR_BODY_FRAME);
}

export function getCarSize(scene: Phaser.Scene, car: CarSprite): { width: number; height: number } {
  const frame = getCarFrame(scene, car);
  const model = car === RARE_TRUCK_SPRITE ? 'traffic-truck-gray' : car;
  const scale = model in CIVILIAN_CAR_LENGTH_SCALES ? CIVILIAN_CAR_LENGTH_SCALES[model as TrafficSprite] : 1;
  const width = CAR_LENGTH * scale;
  return { width, height: width * frame.height / frame.width };
}

export function createCarSprite(scene: Phaser.Scene, x: number, y: number, car: CarSprite): Phaser.GameObjects.Image {
  getCarFrame(scene, car);
  const image = scene.add.image(x, y, car, CAR_BODY_FRAME).setDepth(2);
  setCarSprite(image, car);
  return image;
}

export function setCarSprite(image: Phaser.GameObjects.Image, car: CarSprite): void {
  const size = getCarSize(image.scene, car);
  image.setTexture(car, CAR_BODY_FRAME).setDisplaySize(size.width, size.height);
}
