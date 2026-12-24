// Поле 16:9; масштаб повышает только разрешение кадра и текста.
export const GAME_VIEW_WIDTH = 1280;
export const GAME_VIEW_HEIGHT = 720;
export const GAME_RENDER_SCALE = 1.5;

export const LANE_SPACING = 80;
// Масштаб для отображения скорости: пиксели/с ÷ пиксели/метр × 3.6 = км/ч.
export const PIXELS_PER_METER = 6;
export const SPEED_LIMIT_KMH = 320;

// Длина машины в игре; высота рассчитывается по пропорциям её PNG без прозрачных полей.
export const CAR_LENGTH = 96;
// Реакции на удар передом в зад: разница скоростей в км/ч, время в секундах,
// амплитуда кузова и зазор для нового контакта — в игровых пикселях.
export const SIDE_IMPACT = {
  speedLossRatio: 0.04,
  botLossRatio: 0.5,
  returnMinSeconds: 0.3,
  returnMaxSeconds: 0.45,
  returnDurationMultiplier: 1.7,
  returnAngleBlendFraction: 0.35,
  cameraSeconds: 0.18,
  cameraIntensity: 0.0025,
} as const;

export const REAR_END_IMPACT = {
  lightMaxKmh: 10,
  strongMinKmh: 60,
  contactReleaseGap: 2,
  light: { seconds: 0.15, amplitude: 0, cameraSeconds: 0.15, cameraIntensity: 0.0006 },
  medium: { seconds: 0.3, amplitude: 2.5, cameraSeconds: 0.3, cameraIntensity: 0.0015 },
  strong: { seconds: 0.15, amplitude: 2, cameraSeconds: 0.4, cameraIntensity: 0.003 },
  shakeCycles: 3,
} as const;
export const COLLISION_DAMAGE = {
  mediumLoss: 5,
  strongLoss: 15,
  landingLoss: 20,
  escapeSeconds: 1,
  bossMediumLoss: 10,
  bossStrongLoss: 20,
  smokeThreshold: 60,
  heavySmokeThreshold: 30,
  brokenDecelerationKmhPerSecond: 15,
} as const;
export const CAR_REPAIR_PRICE_DOLLARS = 50;
// Дым из щелей капота: время в секундах, размеры и скорости — в игровых пикселях.
export const HOOD_SMOKE = {
  maxParticles: 24,
  emitEverySeconds: 0.035,
  minLifetime: 0.65,
  maxLifetime: 1,
  startRadius: 0.9,
  growthPerSecond: 6.5,
  driftBackSpeed: 5,
  spreadSpeed: 3,
  seamOutwardSpeed: 4,
  riseSpeed: 8,
  inheritMotionRatio: 0.9,
  color: 0x969da3,
  alpha: 0.28,
  softLayers: 3,
} as const;
// Мигание габаритов: длительность включённого и выключенного состояния в секундах.
// Смещения огней задаются долями размеров машины от её центра.
export const CAR_MARKER_LIGHTS = {
  blinkSeconds: 0.3,
  offsetXRatio: 0.47,
  offsetYRatio: 0.28,
  frontColor: 0xe0f7ff,
  rearColor: 0xff3b30,
  radius: 1.6,
  glowRadius: 4,
  glowAlpha: 0.25,
} as const;
// Выхлоп игрока в открытом мире: время в секундах, обороты в об/мин, размеры в пикселях.
export const NITRO = {
  factoryCar: 'boss-5', price: 1000, charges: 2, seconds: 4,
  speedBonusKmh: 20, accelerationMultiplier: 1.5,
} as const;

export const CAR_EXHAUST = {
  flashSeconds: 0.14,
  randomMinRpm: 6500,
  randomShotsPerSecond: 1.4,
  minIntervalSeconds: 0.22,
  minStrength: 0.35,
  length: 9,
  width: 6,
  // Правая труба при взгляде сзади находится снизу на нашем виде сверху.
  offsetYRatio: 0.18,
  softLayers: 6,
  outerColor: 0xff741e,
  innerColor: 0xffdc72,
  coreColor: 0xc8f4ff,
  glowAlpha: 0.2,
} as const;
// Полоса асфальта на ночном фоне 1672×941; в игре остаются три полосы по 80 пикселей.
export const ROAD_ASPHALT_TOP = 312;
export const ROAD_ASPHALT_BOTTOM = 628;
export const ROAD_LANE_COUNT = 3;
// Скорость перемещения по миру относительно показаний приборов и расчёта двигателя.
export const WORKSHOP_MOVEMENT_SCALE = 3.5;
export const OPEN_WORLD_MOVEMENT_SCALE = WORKSHOP_MOVEMENT_SCALE / 1.5 * 1.2;
export const SLIPSTREAM = {
  rangeMeters: 30, activationSeconds: 0.5, fadeSeconds: 1,
  accelerationBonus: 0.3, speedBonusKmh: 15,
} as const;

// Монеты заданий: размеры и зазоры — мировые пиксели, интервалы — секунды.
export const MISSION_COINS = {
  diameter: 52,
  pickupRadiusRatio: 0.4,
  firstSpawnSeconds: 12,
  spawnMinSeconds: 12,
  spawnMaxSeconds: 18,
  retrySeconds: 0.5,
  screenMargin: 80,
  trafficClearance: 160,
  coinClearance: 40,
  noticeSeconds: 2.5,
  flashSeconds: 0.25,
  flashGrowth: 0.8,
  flashColor: 0xd9fff7,
  depth: 1,
  flashDepth: 4,
} as const;
export const CASH_COINS = {
  radius: 9.6,
  spacing: 78,
  minCount: 1,
  maxCount: 5,
  spawnMinSeconds: 1,
  spawnMaxSeconds: 2.5,
  valueDollars: 1,
  depth: 0,
} as const;
export const CHALLENGES = {
  sprintMeters: 1000,
  sprintRewardFactor: 5000,
  durationSeconds: 30,
  trafficMultiplier: 2,
  pickupRate: 6,
  shotReward: 10,
  ramReward: 15,
  transitionSeconds: 1,
  stars: {
    sprint: { two: 16, three: 12 },
    ram: { two: 15, three: 25 },
    shoot: { two: 12, three: 22 },
  },
} as const;
export const TIME_ATTACK_INTRO = {
  durationSeconds: 2,
  zoomIncrease: 0.15,
  minimumTimeScale: 1 / 3,
} as const;
export const SLOW_MOTION = { capacitySeconds: 5, refillSeconds: 1, refillMeters: 1000 } as const;

export const REPAIR_BUFF = { health: 30, intervalMultiplier: 2, color: 0x75bfff } as const;

export const SPEED_BUFF = {
  firstSpawnSeconds: 2,
  spawnMinSeconds: 4,
  spawnMaxSeconds: 7,
  durationSeconds: 5,
  maxSpeedBonusKmh: 40,
  accelerationMultiplier: 1.5,
  coinSizeRatio: 0.5,
  warningDistanceMeters: 100,
  warningDiameter: 20,
  warningRightInset: 20,
  color: 0x5dff77,
  glowLayers: 3,
  pulseHz: 1.5,
} as const;
// Шахматная линия поперёк дороги: размеры — мировые пиксели.
export const MISSION_FINISH_LINE = {
  cellSize: 12,
  columns: 2,
  lightColor: 0xeef4fb,
  darkColor: 0x08121c,
  depth: 0,
} as const;
// Старт на площадке: X — доля ширины участка, Y — доля верхней части фона.
// Длина выезда — мировые пиксели, скорость — км/ч, шаг движения — секунды.
export const WORKSHOP_DEPARTURE = {
  spawnXRatio: 0.46,
  spawnYRatio: 0.8,
  distance: 300,
  exitSpeedKmh: 67.5,
  speedKmh: 120,
  accelerationMultiplier: 1.125,
  // Участок автоматического заноса на дороге, в мировых пикселях.
  roadDriftDistance: 600,
  // Длины — мировые пиксели, углы — градусы, response/grip — скорость реакции в 1/с.
  drift: {
    entryOffsetY: 60,
    wheelBase: 64,
    steeringGain: 1.8,
    steeringDamping: 0.2,
    maxSteerDegrees: 30,
    maxHeadingDegrees: 48,
    maxYawDegreesPerSecond: 110,
    yawResponse: 8,
    targetResponse: 8,
    positionGain: 4,
    velocityDamping: 1.3,
    grip: 2,
    recoveryGrip: 6.5,
    recoveryStart: 0.55,
    positionTolerance: 0.75,
    angleToleranceDegrees: 1,
  },
  stepSeconds: 1 / 120,
  smoke: {
    emitEverySeconds: 0.04,
    lifetime: 0.95,
    maxParticles: 48,
    minDrift: 0.15,
    rearXRatio: -0.34,
    wheelYRatio: 0.35,
    startRadius: 4,
    growthPerSecond: 14,
    driftBackSpeed: 8,
    color: 0xd8dce2,
    alpha: 0.36,
    softLayers: 3,
  },
} as const;
// Первый шаг обучения: длительность сообщения об успехе в секундах.
export const OPEN_WORLD_LAUNCH_TUTORIAL = {
  successSeconds: 2,
} as const;
// Учебный объезд: скорости — км/ч, дистанции — мировые пиксели.
export const OPEN_WORLD_LANE_TUTORIAL = {
  speedDifferenceKmh: 20,
  minimumSpeedKmh: 30,
  minimumSpawnDistance: 360,
  reactionSeconds: 3,
  doubleReactionSeconds: 5,
  passedGap: 20,
  sprite: 'traffic-hatchback-white',
  secondSprite: 'traffic-sedan-black',
} as const;
// Учебный вызов: скорость — км/ч; зона рисуется в мировых координатах под машинами.
export const OPEN_WORLD_CHALLENGE_TUTORIAL = {
  sprite: 'traffic-coupe-silver',
  speedDifferenceKmh: 15,
  minimumSpeedKmh: 60,
  zoneHeightRatio: 0.8,
  zoneAlpha: 0.16,
  zoneLineWidth: 2,
  zoneColor: 0xfacc15,
  readyColor: 0x22c55e,
  zoneDepth: 1,
} as const;
export const OPEN_WORLD_TUTORIAL_RACE = {
  maximumSpeedRatio: 0.8,
  accelerationMultiplier: 0.6,
  rewardDollars: 500,
  rewardMessageSeconds: 8,
} as const;
// Постановочная авария: скорости — км/ч, замедление — км/ч за секунду, зазор — мировые пиксели.
export const OPEN_WORLD_CRASH_TUTORIAL = {
  playerKmh: 130,
  speedToleranceKmh: 1,
  approachDifferenceKmh: 20,
  botFinalKmh: 30,
  botDecelerationKmhPerSecond: 160,
  visibleSeconds: 1,
  screenMargin: 32,
  brakeGap: 220,
  stepSeconds: 1 / 120,
  sprite: 'traffic-sedan-black',
} as const;
// Вызов на заезд: разница координат передних бамперов вдоль дороги в пикселях, награда в долларах.
export const OPEN_WORLD_RACE_CHALLENGE_DISTANCE = 40;
export const OPEN_WORLD_RACE_CHALLENGE_SECONDS = 2;
export const OPEN_WORLD_RACE_ACCEPT_CHANCE = 0.5;
export const OPEN_WORLD_RACE_ACCEPT_BLINKS = 2;
export const OPEN_WORLD_RACE_REFUSE_BLINKS = 1;
export const OPEN_WORLD_RACE_REWARD_DOLLARS = 200;
export const OPEN_WORLD_FREE_DRIVE_HINT_SECONDS = 12;
// Возврат выбранного соперника при вызове и выравнивании: секунды за левым краем,
// отступ при переносе — в мировых пикселях за правым краем экрана.
export const OPEN_WORLD_OPPONENT_RETURN = {
  offscreenSeconds: 1,
  aheadDistance: 80,
} as const;
// Подготовка заезда с хода: скорости в км/ч, зазоры в пикселях, время в секундах.
export const OPEN_WORLD_RACE_PREPARATION = {
  startKmh: 100,
  speedToleranceKmh: 2,
  // Мелкий шаг управления скоростью не даёт мощной машине перелетать диапазон на низком FPS.
  speedControlStepSeconds: 1 / 120,
  alignmentGap: 20, // Между передними бамперами вдоль дороги.
  passedGap: 20,
  // Быстрая помеха больше не задерживает подготовку, уехав за кадр и далеко от обоих.
  clearAheadDistance: 1000,
} as const;
// Пунктирное место для выравнивания перед заездом; размеры — мировые пиксели.
export const OPEN_WORLD_RACE_ALIGNMENT_ZONE = {
  heightRatio: 0.8,
  lineWidth: 2,
  dashLength: 12,
  dashGap: 8,
  waitingColor: 0xfacc15,
  readyColor: 0x22c55e,
  depth: 1,
} as const;
// Заезд с хода: время в секундах, допустимое опережение переднего бампера в пикселях.
export const OPEN_WORLD_RACE_RULES = {
  countdownSeconds: 3,
  falseStartLeadPixels: 20,
  durationSeconds: 30,
  startMessageSeconds: 1,
  resultSeconds: 5,
} as const;
// Начальные полосы двух машин трафика: 0 — верхняя, 1 — средняя, 2 — нижняя.
export const TRAFFIC_START_LANES = [0, 1] as const;
// Обычный трафик: скорости в км/ч, интервалы в секундах, зазор спауна в пикселях.
export const CIVILIAN_TRAFFIC = {
  minKmh: 100,
  maxKmh: 160,
  speedChangeMinSeconds: 7,
  speedChangeMaxSeconds: 12,
  speedChangeChance: 0.5,
  speedChangeStepKmh: 20,
  spawnMinSeconds: 1,
  spawnMaxSeconds: 2,
  spawnRate: 2,
  rearSpawnDistance: 16,
  spawnRetrySeconds: 1,
  spawnClearance: 180,
  startMaxCars: 4,
  startSpawnRateMultiplier: 1.5,
  maxCars: 13,
  progression: {
    stepMeters: 3000,
    maxSteps: 4,
    spawnRatePerStep: 0.25,
    carsPerStep: 2,
  },
} as const;
// Грузовик с логотипом: случайный интервал между появлениями, в успешных спаунах обычного трафика.
export const RARE_TRAFFIC_TRUCK = {
  minSpawns: 50,
  maxSpawns: 100,
} as const;
// Длина каждой модели относительно CAR_LENGTH. Высота берётся из пропорций PNG.
export const CIVILIAN_CAR_LENGTH_SCALES = {
  'traffic-hatchback-white': 0.8,
  'traffic-sedan-black': 1,
  'traffic-wagon-gray': 1.05,
  'traffic-coupe-silver': 0.95,
  'traffic-minivan-blue': 1.15,
  'traffic-suv-green': 1.12,
  'traffic-jeep-beige': 0.95,
  'traffic-pickup-red': 1.2,
  'traffic-van-white': 1.3,
  'traffic-truck-gray': 1.7,
} as const;
// Целевые скорости трафика в км/ч, интервалы в секундах.
export const TRAFFIC_MIN_KMH = 250;
// Верхняя граница целевой скорости трафика, в км/ч.
export const TRAFFIC_MAX_KMH = 250;
export const TRAFFIC_CRUISE_MIN_SECONDS = 3;
export const TRAFFIC_CRUISE_MAX_SECONDS = 7;
export const TRAFFIC_SPEED_TOLERANCE_KMH = 1;
export const TRAFFIC_SHIFT_UP_RATIO = 0.9;
export const TRAFFIC_SHIFT_DOWN_RATIO = 0.8;
export const TRAFFIC_OFFSCREEN_SECONDS = 0.5;
// Первое появление внутри кадра, последующие — за правым краем (отступ в пикселях).
export const TRAFFIC_INITIAL_SCREEN_RATIO = 0.85;
export const TRAFFIC_SPAWN_AHEAD_DISTANCE = 180;
// Случайное желание перестроиться и повторные попытки, время в секундах.
export const TRAFFIC_RANDOM_LANE_CHANGES_ENABLED = false;
export const TRAFFIC_LANE_WISH_MIN_SECONDS = 4;
export const TRAFFIC_LANE_WISH_MAX_SECONDS = 8;
export const TRAFFIC_LANE_CHANGE_INTERVAL_SECONDS = 1;
// Запас между кузовами при обычном перестроении, в пикселях.
export const TRAFFIC_LANE_CHANGE_SAFE_GAP = 2;
// Дополнительный запас пути на случай сближения, в секундах.
export const TRAFFIC_LANE_CHANGE_REACTION_SECONDS = 0.01;
// Минимальная дистанция начала обгона между кузовами, в пикселях.
export const TRAFFIC_OVERTAKE_GAP = 20;
// Дополнительный запас обгона и вычитаемая поправка близости, в пикселях.
// Поправка убирает только запас, не рассчитанный минимум для кузовов.
export const TRAFFIC_OVERTAKE_SAFETY_MARGIN = 10;
export const TRAFFIC_OVERTAKE_DISTANCE_OFFSET = 0;
// Дорогой прогноз включается поблизости и обновляется с указанным интервалом.
export const TRAFFIC_OVERTAKE_CHECK_MIN_DISTANCE = 300;
export const TRAFFIC_OVERTAKE_CHECK_EXTRA_SECONDS = 0.3;
export const TRAFFIC_OVERTAKE_CHECK_INTERVAL_SECONDS = 0.1;
export const TRAFFIC_OVERTAKE_PREDICTION_STEPS = 48;
// Запас при закрытом обгоне оставляет место набрать минимальную скорость перестроения.
export const TRAFFIC_FOLLOW_MIN_GAP = 10;
export const TRAFFIC_FOLLOW_ADJUST_SECONDS = 1;
// Один бросок на опасную ситуацию: шанс замешкаться и длительность задержки в секундах.
export const TRAFFIC_REACTION_MISTAKE_CHANCE = 0.2;
// Временно: даже при ошибке реакции задержка отсутствует.
export const TRAFFIC_REACTION_DELAY_MIN_SECONDS = 0;
export const TRAFFIC_REACTION_DELAY_MAX_SECONDS = 0;
// Ответ на подрезание и торможение игрока: сильнее тормозим до безопасного обгона, затем даём буст.
// Зазор между бамперами при въезде перед ботом, в пикселях; память о манёвре — в секундах.
export const TRAFFIC_CUT_IN_TRIGGER_GAP = 20;
export const TRAFFIC_CUT_IN_MEMORY_SECONDS = 5;
export const TRAFFIC_CUT_IN_BRAKE_MULTIPLIER = 2;
// Задержка перед первым ответным обгоном или ускорением, в секундах.
export const TRAFFIC_CUT_IN_ACTION_DELAY_SECONDS = 0.9;
// Наблюдение за замедлением игрока и максимальное ожидание окна при догонянии, в секундах.
export const TRAFFIC_CUT_IN_OBSERVE_SECONDS = 3;
export const TRAFFIC_CUT_IN_CHASE_BLOCKED_SECONDS = 4;
// Интервал оценки последнего изменения скорости игрока, в секундах.
export const TRAFFIC_CUT_IN_SPEED_WINDOW_SECONDS = 0.4;
// Допустимая непрерывная длительность наката и нажатия тормоза до набора зазора, в секундах.
export const TRAFFIC_CUT_IN_COAST_GRACE_SECONDS = 1.5;
export const TRAFFIC_CUT_IN_BRAKE_GRACE_SECONDS = 1;
// Ответный обгон после остановки можно начинать с малого хода, сохраняя обычную траекторию.
export const TRAFFIC_CUT_IN_MANEUVER_MIN_KMH = 3;
export const TRAFFIC_CUT_IN_BOOST_SECONDS = 4;
export const TRAFFIC_CUT_IN_BOOST_ACCELERATION_MULTIPLIER = 1.5;
export const TRAFFIC_CUT_IN_BOOST_SPEED_MULTIPLIER = 1.2;
// Размер метки подрезанного бота, в пикселях.
export const TRAFFIC_CUT_IN_MARKER_SIZE = 24;
// Запас участков бесконечной дороги: по одному с каждой стороны экрана.
export const OPEN_WORLD_ROAD_BUFFER_TILES = 2;
// Перестроение доступно от 20 км/ч; от 100 км/ч достигает минимальной длительности.
export const OPEN_WORLD_LANE_CHANGE_MIN_KMH = 20;
export const OPEN_WORLD_LANE_CHANGE_FAST_KMH = 100;
// Длительность манёвра в секундах: на небольшой скорости дольше, на высокой быстрее.
export const OPEN_WORLD_LANE_CHANGE_MIN_SECONDS = 0.4;
// Обычный трафик перестраивается медленнее игрока и выбранного соперника.
export const TRAFFIC_LANE_CHANGE_MIN_SECONDS = 0.6;
export const OPEN_WORLD_LANE_CHANGE_MAX_SECONDS = 1.3;
// Удержание стрелки продлевает текущий манёвр ещё на одну полосу.
// Порог должен быть меньше OPEN_WORLD_LANE_CHANGE_MIN_SECONDS / 2.
export const OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS = 0.2;
// Минимальная скорость до конца манёвра, в пикселях/с (не выше скорости при его начале).
export const OPEN_WORLD_LANE_CHANGE_MIN_SPEED = 35;
// На высокой скорости угол меньше; углы в градусах, скорость в пикселях/с.
export const OPEN_WORLD_LANE_CHANGE_MAX_ANGLE = 30;
export const OPEN_WORLD_LANE_CHANGE_MIN_ANGLE = 8;
export const OPEN_WORLD_LANE_CHANGE_STRAIGHTEN_SPEED = 350;

// Целевой ракурс зависит от скорости, а камера плавно приближается к нему.
// Смещение 0.34 от центра ставит машину на 16% ширины экрана при остановке.
export const OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO = 0.34;
// Крайнее положение машины при разгоне, от левого края экрана.
export const OPEN_WORLD_CAMERA_DRIVE_PLAYER_X_RATIO = 0.25;
export const OPEN_WORLD_CAMERA_CENTER_KMH = 160;
export const OPEN_WORLD_CAMERA_RESPONSE = 2.5;
const WORKSHOP_DEPARTURE_ZOOM = 1.18;
// На дороге сохраняем 80% дополнительного приближения у гаража.
export const OPEN_WORLD_CAMERA_ZOOM = {
  base: 1 + (WORKSHOP_DEPARTURE_ZOOM - 1) * 0.8,
  amplitude: 0.01,
  minSeconds: 2,
  maxSeconds: 4,
  response: 1.5,
} as const;
// Постановка выезда: масштаб относительно игрового, длительности — секунды.
export const WORKSHOP_CAMERA = {
  departureZoom: WORKSHOP_DEPARTURE_ZOOM,
  followResponse: 5,
  followLagSeconds: 0.08,
  framingTransitionStart: 0.5,
  framingProgressAtStart: 0.8,
  playerScreenXRatio: 0.42,
  playerScreenYRatio: 0.42,
  counterHeadingDegrees: 5,
  shakeSeconds: 0.15,
  shakeIntensity: 0.0006,
  startZoom: 1.23,
  startPunchSeconds: 0.15,
  returnSeconds: 0.7,
  startTextSeconds: 0.65,
  startTextFadeSeconds: 0.3,
} as const;
// Медленное движение вперёд-назад: скорости в км/ч, амплитуда в пикселях, частота в Гц.
export const OPEN_WORLD_CAMERA_DRIFT_START_KMH = 100;
export const OPEN_WORLD_CAMERA_DRIFT_FULL_KMH = 200;
export const OPEN_WORLD_CAMERA_DRIFT_AMPLITUDE = 18;
export const OPEN_WORLD_CAMERA_DRIFT_FREQUENCY = 0.18;
export const OPEN_WORLD_CAMERA_DRIFT_RESPONSE = 4;
// При переключении камера один раз уходит вправо и возвращается.
// Дальность зависит от скорости начала эффекта; новые переключения не перезапускают его.
export const OPEN_WORLD_CAMERA_SHIFT_FULL_KMH = 350;
export const OPEN_WORLD_CAMERA_SHIFT_MAX_AMPLITUDE = 7;
export const OPEN_WORLD_CAMERA_SHIFT_SECONDS = 0.65;
export const OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR = 4;

// Тормоза только открытого мира: замедление в пикселях/с², время в секундах.
export const OPEN_WORLD_FRICTION = 15;
export const OPEN_WORLD_BRAKE_FORCE = 100;
export const OPEN_WORLD_BRAKE_BUILDUP_SECONDS = 0.3;
// Нагрев 0–1: работа тормозов (сила × путь) делится на условную теплоёмкость.
export const OPEN_WORLD_BRAKE_HEAT_CAPACITY = 160000;
export const OPEN_WORLD_BRAKE_FADE_START = 0.4;
export const OPEN_WORLD_BRAKE_MIN_EFFICIENCY = 0.5;
// Остывание за секунду: постоянная часть и добавка на каждый пиксель/с скорости.
export const OPEN_WORLD_BRAKE_COOLING_RATE = 0.02;
export const OPEN_WORLD_BRAKE_AIR_COOLING_RATE = 0.00003;

// Приборная панель: размеры и координаты на исходной картинке, в пикселях.
export const HUD_DEPTH = 20;
export const PAUSE_OVERLAY_DEPTH = 100;
export const KMH_PER_MPS = 3.6;
export const DASHBOARD_WIDTH = 380;
export const DASHBOARD_SOURCE_WIDTH = 1774;
export const DASHBOARD_SOURCE_HEIGHT = 887;
export const DASHBOARD_BOTTOM_MARGIN = 10;
export const RPM_PIVOT_X = 441;
export const SPEED_PIVOT_X = 1334;
export const GAUGE_PIVOT_Y = 445;
export const GEAR_DISPLAY_X = 887;
export const GEAR_DISPLAY_Y = 640;
export const NEEDLE_SOURCE_LENGTH = 260;
export const GAUGE_START_ANGLE = 140;
export const GAUGE_SWEEP_ANGLE = 260;
export const DASHBOARD_MAX_RPM = 8000;
export const DASHBOARD_PRINTED_KMH = 280;

// Скорости — в пикселях/с, ускорение и замедление — в пикселях/с².
export const FRICTION = 110;
export const BRAKE_FORCE = 550;
// Во время переключения тяга прерывается; время в секундах.
export const GEAR_SHIFT_SECONDS = 0.25;
// Пик тяги достигается на 65% предельной скорости передачи.
export const GEAR_POWER_PEAK_RATIO = 0.65;
export const GEAR_HIGH_SPEED_POWER = 0.35;
// Двигатель: обороты в минуту, скорости изменения — в об/мин за секунду.
export const ENGINE_IDLE_RPM = 900;
export const ENGINE_MAX_RPM = 8000;
export const ENGINE_REV_RISE = 4500;
export const ENGINE_REV_FALL = 2800;
export const ENGINE_LOAD_RESPONSE = 12;
export const ENGINE_PEAK_TORQUE = 250;
export const ENGINE_IDLE_TORQUE_RATIO = 0.35;
// Автоматическое сцепление и старт: эффект длится указанное число секунд.
export const LAUNCH_EFFECT_SECONDS = 1.2;
export const LAUNCH_GOOD_MULTIPLIER = 1.4;
export const LAUNCH_LOW_MULTIPLIER = 0.55;
export const LAUNCH_WHEELSPIN_MULTIPLIER = 0.65;
// Границы зон шкалы — доля диапазона от холостых до максимальных оборотов.
export const SHIFT_GAUGE_BLUE_START = 0.25;
export const SHIFT_GAUGE_GREEN_START = 0.8;
export const SHIFT_GAUGE_RED_START = 0.95;
export const GEARS = [
  { label: 'R', maxSpeed: 180, acceleration: 240, direction: -1 },
  { label: 'N', maxSpeed: 0, acceleration: 0, direction: 0 },
  { label: '1', maxSpeed: 160, acceleration: 240, direction: 1 },
  { label: '2', maxSpeed: 230, acceleration: 180, direction: 1 },
  { label: '3', maxSpeed: 300, acceleration: 150, direction: 1 },
  { label: '4', maxSpeed: 350, acceleration: 120, direction: 1 },
  { label: '5', maxSpeed: 400, acceleration: 100, direction: 1 },
  { label: '6', maxSpeed: 440, acceleration: 85, direction: 1 },
];
