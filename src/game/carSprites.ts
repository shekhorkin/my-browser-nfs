import type Phaser from 'phaser';
import blueUrl from '../assets/cars/car-blue.png';
import redUrl from '../assets/cars/rival-red.png';
import orangeUrl from '../assets/cars/rival-orange.png';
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

const PLAYER_IMAGES = Object.fromEntries(
  Object.entries(PLAYER_CARS).map(([id, car]) => [id, car.image])
) as Record<PlayerCarId, string>;

const CAR_IMAGES = {
  ...PLAYER_IMAGES,
  'car-blue': blueUrl,
  'rival-red': redUrl,
  'rival-orange': orangeUrl,
  ...TRAFFIC_IMAGES,
  ...TRAFFIC_SKIN_IMAGES,
} as const;

export type CarSprite = keyof typeof CAR_IMAGES;

// Игнорируем едва заметное свечение и случайные полупрозрачные пиксели.
const CAR_ALPHA_THRESHOLD = 16;
const CAR_BODY_FRAME = 'body';

export function preloadCars(scene: Phaser.Scene, includeTraffic = false): void {
  for (const [key, url] of Object.entries(CAR_IMAGES)) {
    if (!includeTraffic && (key in TRAFFIC_IMAGES || key in TRAFFIC_SKIN_IMAGES)) continue;
    if (!scene.textures.exists(key)) scene.load.image(key, url);
  }
}

function getCarFrame(scene: Phaser.Scene, car: CarSprite): Phaser.Textures.Frame {
  const texture = scene.textures.get(car);
  if (texture.has(CAR_BODY_FRAME)) return texture.get(CAR_BODY_FRAME);

  // Границы вычисляются один раз на текстуру и сохраняются между сценами и рестартами.
  const image = texture.getSourceImage() as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error(`Не удалось прочитать PNG машины: ${car}`);
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  let left = canvas.width;
  let top = canvas.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (data[(y * canvas.width + x) * 4 + 3] < CAR_ALPHA_THRESHOLD) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error(`PNG машины полностью прозрачный: ${car}`);

  texture.add(CAR_BODY_FRAME, 0, left, top, right - left + 1, bottom - top + 1);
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
