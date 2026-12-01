import type { TrafficPlayerState } from './TrafficCar';

type CarPose = Pick<TrafficPlayerState, 'x' | 'y' | 'length' | 'width' | 'angle'>;

// Проверяем весь путь между кадрами. Зону кузова немного расширяет радиус монеты:
// подбор прощает касание краем, но не захватывает соседнюю полосу.
export function isMissionCoinCollected(
  before: CarPose, after: CarPose, coin: { x: number; y: number }, radius: number,
): boolean {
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
      if (Math.abs(position) > extent) return false;
      continue;
    }
    const a = (position - extent) / motion;
    const b = (position + extent) / motion;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit) return false;
  }
  return true;
}
