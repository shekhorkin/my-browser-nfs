import type { TrafficPlayerState } from './TrafficCar';

type CarPose = Pick<TrafficPlayerState, 'x' | 'y' | 'length' | 'width' | 'angle'>;
type Point = { x: number; y: number };
type Box = Point & { halfLength: number; halfWidth: number; cosine: number; sine: number };
type Contact = { time: number; normal: Point };

// Убираем по 5% с боков спрайта; длина зоны столкновения остаётся прежней.
const COLLISION_WIDTH_RATIO = 0.9;

// Перевод из игровых единиц может дать 59.99999999999998 вместо 60 км/ч.
const IMPACT_SPEED_EPSILON = 1e-6;

export function getRearEndImpact(
  closingKmh: number, thresholds: { lightMaxKmh: number; strongMinKmh: number }
): 'light' | 'medium' | 'strong' {
  if (closingKmh >= thresholds.strongMinKmh - IMPACT_SPEED_EPSILON) return 'strong';
  return closingKmh <= thresholds.lightMaxKmh + IMPACT_SPEED_EPSILON ? 'light' : 'medium';
}

// Допуск только для погрешности вычислений при повторном контакте бамперов.
const CONTACT_EPSILON = 1e-6;
// Точность поиска касания — существенно меньше одного игрового пикселя.
const SWEEP_CONTACT_EPSILON = 1e-4;
const MAX_SWEEP_STEPS = 128;

function getBox(car: CarPose): Box {
  const radians = car.angle * Math.PI / 180;
  return { x: car.x, y: car.y, halfLength: car.length / 2, halfWidth: car.width * COLLISION_WIDTH_RATIO / 2,
    cosine: Math.cos(radians), sine: Math.sin(radians) };
}

export function getRearEndCorners(car: CarPose): Point[] {
  const box = getBox(car);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({
    x: box.x + x * box.halfLength * box.cosine - y * box.halfWidth * box.sine,
    y: box.y + x * box.halfLength * box.sine + y * box.halfWidth * box.cosine,
  }));
}

function getAxes(player: Box, bot: Box): Point[] {
  return [{ x: player.cosine, y: player.sine }, { x: -player.sine, y: player.cosine },
    { x: bot.cosine, y: bot.sine }, { x: -bot.sine, y: bot.cosine }];
}

function getRadius(box: Box, axis: Point): number {
  return box.halfLength * Math.abs(box.cosine * axis.x + box.sine * axis.y)
    + box.halfWidth * Math.abs(-box.sine * axis.x + box.cosine * axis.y);
}

function getSeparation(player: Box, bot: Box): { gap: number; normal: Point } {
  let gap = -Infinity;
  let normal = { x: 1, y: 0 };
  for (const axis of getAxes(player, bot)) {
    const distance = (bot.x - player.x) * axis.x + (bot.y - player.y) * axis.y;
    const separation = Math.abs(distance) - getRadius(player, axis) - getRadius(bot, axis);
    if (separation > gap) {
      gap = separation;
      const direction = distance < 0 ? -1 : 1;
      normal = { x: axis.x * direction, y: axis.y * direction };
    }
  }
  return { gap, normal };
}

export function getRearEndBounds(car: CarPose): { front: number; rear: number; top: number; bottom: number } {
  const radians = car.angle * Math.PI / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  const width = car.width * COLLISION_WIDTH_RATIO;
  const halfLength = (car.length * cosine + width * sine) / 2;
  const halfWidth = (car.length * sine + width * cosine) / 2;
  return { front: car.x + halfLength, rear: car.x - halfLength,
    top: car.y - halfWidth, bottom: car.y + halfWidth };
}

function getSweptBounds(before: CarPose, after: CarPose): ReturnType<typeof getRearEndBounds> {
  if (Math.abs(after.angle - before.angle) > CONTACT_EPSILON) {
    // Окружность вокруг кузова охватывает также промежуточные углы поворота.
    const radius = Math.hypot(before.length, before.width * COLLISION_WIDTH_RATIO) / 2;
    return { rear: Math.min(before.x, after.x) - radius, front: Math.max(before.x, after.x) + radius,
      top: Math.min(before.y, after.y) - radius, bottom: Math.max(before.y, after.y) + radius };
  }
  const start = getRearEndBounds(before);
  const end = getRearEndBounds(after);
  return { rear: Math.min(start.rear, end.rear), front: Math.max(start.front, end.front),
    top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom) };
}

// Положение X, в котором повёрнутые кузова соприкасаются, а игрок остаётся сзади.
function getContactPosition(player: Box, bot: Box): number | null {
  let minimum = -Infinity;
  let maximum = Infinity;
  for (const axis of getAxes(player, bot)) {
    const radius = getRadius(player, axis) + getRadius(bot, axis);
    const distanceY = (bot.y - player.y) * axis.y;
    if (Math.abs(axis.x) < CONTACT_EPSILON) {
      if (Math.abs(distanceY) >= radius - CONTACT_EPSILON) return null;
      continue;
    }
    const a = (-radius - distanceY) / axis.x;
    const b = (radius - distanceY) / axis.x;
    minimum = Math.max(minimum, Math.min(a, b));
    maximum = Math.min(maximum, Math.max(a, b));
  }
  return minimum >= maximum || maximum <= 0 ? null : bot.x - maximum;
}

export function isRearEndContact(player: CarPose, bot: CarPose, releaseGap: number): boolean {
  if (player.x >= bot.x) return false;
  const maximumX = getContactPosition(getBox(player), getBox(bot));
  if (maximumX === null) return false;
  const gap = maximumX - player.x;
  return gap >= -CONTACT_EPSILON && gap <= releaseGap;
}

// При неизменных углах SAT даёт точный момент контакта без перебора кадров.
function sweepTranslation(player: Box, bot: Box, relativeMotion: Point): Contact | null {
  let entry = 0;
  let exit = 1;
  let normal = getSeparation(player, bot).normal;
  for (const axis of getAxes(player, bot)) {
    const radius = getRadius(player, axis) + getRadius(bot, axis);
    const distance = (bot.x - player.x) * axis.x + (bot.y - player.y) * axis.y;
    const motion = relativeMotion.x * axis.x + relativeMotion.y * axis.y;
    if (Math.abs(motion) < CONTACT_EPSILON) {
      if (Math.abs(distance) >= radius - CONTACT_EPSILON) return null;
      continue;
    }
    const a = (-radius - distance) / motion;
    const b = (radius - distance) / motion;
    const near = Math.min(a, b);
    if (near > entry) {
      entry = near;
      const direction = motion < 0 ? 1 : -1;
      normal = { x: axis.x * direction, y: axis.y * direction };
    }
    exit = Math.min(exit, Math.max(a, b));
    if (entry > exit || entry > 1 || exit < 0) return null;
  }
  if (entry <= CONTACT_EPSILON && relativeMotion.x * normal.x + relativeMotion.y * normal.y >= 0) return null;
  return { time: entry, normal };
}

function interpolate(before: CarPose, after: CarPose, time: number): CarPose {
  return { ...before, x: before.x + (after.x - before.x) * time,
    y: before.y + (after.y - before.y) * time, angle: before.angle + (after.angle - before.angle) * time };
}

function sweepRotation(
  playerBefore: CarPose, playerAfter: CarPose, botBefore: CarPose, botAfter: CarPose, relativeMotion: Point
): Contact | null {
  const radius = (car: CarPose): number => Math.hypot(car.length, car.width * COLLISION_WIDTH_RATIO) / 2;
  const motionBound = Math.hypot(relativeMotion.x, relativeMotion.y)
    + Math.abs(playerAfter.angle - playerBefore.angle) * Math.PI / 180 * radius(playerBefore)
    + Math.abs(botAfter.angle - botBefore.angle) * Math.PI / 180 * radius(botBefore);
  if (motionBound < CONTACT_EPSILON) return null;
  let time = 0;
  for (let step = 0; step < MAX_SWEEP_STEPS; step++) {
    const player = getBox(interpolate(playerBefore, playerAfter, time));
    const bot = getBox(interpolate(botBefore, botAfter, time));
    const separation = getSeparation(player, bot);
    if (separation.gap <= SWEEP_CONTACT_EPSILON) {
      if (time === 0) {
        const next = Math.min(1, SWEEP_CONTACT_EPSILON / motionBound);
        const nextGap = getSeparation(getBox(interpolate(playerBefore, playerAfter, next)),
          getBox(interpolate(botBefore, botAfter, next))).gap;
        if (nextGap >= separation.gap) return null;
      }
      return { time, normal: separation.normal };
    }
    // Шаг ограничен зазором и максимальным перемещением, включая вращение:
    // поэтому поиск не перескакивает через узкий контакт на большой скорости.
    time += separation.gap / motionBound;
    if (time > 1) return null;
  }
  return null;
}

// Возвращает предел X игрока в конце кадра только при ударе спереди в зад бота.
export function sweepContact(
  playerBefore: CarPose, playerAfter: CarPose, botBefore: CarPose, botAfter: CarPose
): Contact | null {
  const playerSweep = getSweptBounds(playerBefore, playerAfter);
  const botSweep = getSweptBounds(botBefore, botAfter);
  if (playerSweep.front < botSweep.rear || playerSweep.rear > botSweep.front
    || playerSweep.bottom <= botSweep.top || playerSweep.top >= botSweep.bottom) return null;
  const playerStart = getBox(playerBefore);
  const botStart = getBox(botBefore);
  // Уже существующее боковое наложение не превращаем в удар передом в зад.
  if (getSeparation(playerStart, botStart).gap < -CONTACT_EPSILON) return null;
  const relativeMotion = { x: botAfter.x - botBefore.x - (playerAfter.x - playerBefore.x),
    y: botAfter.y - botBefore.y - (playerAfter.y - playerBefore.y) };
  const rotating = Math.abs(playerAfter.angle - playerBefore.angle) > CONTACT_EPSILON
    || Math.abs(botAfter.angle - botBefore.angle) > CONTACT_EPSILON;
  return rotating ? sweepRotation(playerBefore, playerAfter, botBefore, botAfter, relativeMotion)
    : sweepTranslation(playerStart, botStart, relativeMotion);
}

export function getSideContact(
  playerBefore: CarPose, playerAfter: CarPose, botBefore: CarPose, botAfter: CarPose
): { time: number; y: number; angle: number; normalY: number } | null {
  const contact = sweepContact(playerBefore, playerAfter, botBefore, botAfter);
  if (!contact || Math.abs(contact.normal.y) <= Math.abs(contact.normal.x) + CONTACT_EPSILON) return null;
  const { y, angle } = interpolate(playerBefore, playerAfter, contact.time);
  return { time: contact.time, y, angle, normalY: contact.normal.y };
}

export function isHitFromBehind(
  playerBefore: CarPose, playerAfter: CarPose, botBefore: CarPose, botAfter: CarPose
): boolean {
  const botTravel = botAfter.x - botBefore.x;
  if (botBefore.x >= playerBefore.x || botTravel <= 0 || botTravel <= playerAfter.x - playerBefore.x) return false;
  const contact = sweepContact(botBefore, botAfter, playerBefore, playerAfter);
  return contact !== null && contact.normal.x >= Math.abs(contact.normal.y) - CONTACT_EPSILON;
}

export function areCarsSeparated(player: CarPose, bot: CarPose, releaseGap: number): boolean {
  return getSeparation(getBox(player), getBox(bot)).gap > releaseGap;
}

export function getRearEndPositionLimit(
  playerBefore: CarPose, playerAfter: CarPose, botBefore: CarPose, botAfter: CarPose
): number | null {
  if (playerAfter.x < playerBefore.x || playerBefore.x >= botBefore.x) return null;
  const contact = sweepContact(playerBefore, playerAfter, botBefore, botAfter);
  if (!contact || contact.normal.x < Math.abs(contact.normal.y) - CONTACT_EPSILON) return null;
  const position = getContactPosition(getBox(playerAfter), getBox(botAfter));
  if (position !== null) return position;
  // Если за остаток кадра машины разошлись по Y, сохраняем зазор момента удара.
  const playerAtContact = interpolate(playerBefore, playerAfter, contact.time);
  const botAtContact = interpolate(botBefore, botAfter, contact.time);
  return botAfter.x - (botAtContact.x - playerAtContact.x);
}
