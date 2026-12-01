import type { TrafficPlayerState } from './TrafficCar';

type CarPose = Pick<TrafficPlayerState, 'x' | 'y' | 'length' | 'width' | 'angle'>;

// Проверяем весь путь между кадрами. Радиус монеты немного расширяет зону кузова.
// Возвращаем долю кадра от 0 до 1 в момент касания; null — монета не задета.
export function getMissionCoinPickupTime(
  before: CarPose, after: CarPose, coin: { x: number; y: number }, radius: number,
): number | null {
  const radians = (before.angle + after.angle) * Math.PI / 360;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const offsetX = coin.x - before.x;
  const offsetY = coin.y - before.y;
  let entry = 0;
  let exit = 1;
  for (const [position, motion, extent] of [
    [offsetX * cosine + offsetY * sine, dx * cosine + dy * sine, before.length / 2 + radius],
    [-offsetX * sine + offsetY * cosine, -dx * sine + dy * cosine, before.width / 2 + radius],
  ]) {
    if (Math.abs(motion) < 1e-8) {
      if (Math.abs(position) > extent) return null;
      continue;
    }
    const a = (position - extent) / motion;
    const b = (position + extent) / motion;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return null;
  }
  return entry;
}
