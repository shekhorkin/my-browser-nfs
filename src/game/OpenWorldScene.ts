import type { MobileControls } from './MobileControls';
import Phaser from 'phaser';
import { PlayerCar } from './PlayerCar';
import { MovementAudio } from './MovementAudio';
import { Dashboard } from './Dashboard';
import { MissionResult } from './MissionResult';
import { HintCard } from './HintCard';
import { Brakes } from './Brakes';
import { TrafficCar, type TrafficPlayerState } from './TrafficCar';
import { LaneChange } from './LaneChange';
import { BOSS_APPROACH, BOSS_ENCOUNTERS, BOSS_RACE, type BossEncounter } from './balance/bossEncounters';
import { getMissionCoinPickupTime } from './missionCoinPickup';
import { claimFireHint, hasNitro, playerProgress } from './playerProgress';
import { PLAYER_CARS } from './balance/playerCarBalance';
import { OpenWorldRace, getCarFrontX, isRaceAlignmentReady } from './OpenWorldRace';
import { getRearEndPositionLimit, getRearEndImpact, getRearEndCorners, getSideContact,
  areCarsSeparated, sweepContact } from './rearEndCollision';
import { preloadCars, TRAFFIC_SPRITES, getCarSize, setCarSprite, RARE_TRUCK_SPRITE } from './carSprites';
import {
  GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE,
  LANE_SPACING, ROAD_ASPHALT_TOP, ROAD_ASPHALT_BOTTOM, REAR_END_IMPACT, SIDE_IMPACT, COLLISION_DAMAGE,
  ROAD_LANE_COUNT, OPEN_WORLD_MOVEMENT_SCALE, WORKSHOP_MOVEMENT_SCALE, OPEN_WORLD_ROAD_BUFFER_TILES, WORKSHOP_DEPARTURE, WORKSHOP_CAMERA,
  MISSION_COINS, SLIPSTREAM, CHALLENGES, TIME_ATTACK_INTRO, MISSION_FINISH_LINE, SPEED_BUFF, NITRO, REPAIR_BUFF, SLOW_MOTION, CASH_COINS,
  OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS,
  OPEN_WORLD_LAUNCH_TUTORIAL, OPEN_WORLD_LANE_TUTORIAL, OPEN_WORLD_CHALLENGE_TUTORIAL,
  OPEN_WORLD_RACE_CHALLENGE_DISTANCE, OPEN_WORLD_RACE_CHALLENGE_SECONDS, OPEN_WORLD_RACE_REWARD_DOLLARS,
  OPEN_WORLD_OPPONENT_RETURN,
  OPEN_WORLD_RACE_PREPARATION, OPEN_WORLD_TUTORIAL_RACE, OPEN_WORLD_RACE_ALIGNMENT_ZONE,
  OPEN_WORLD_CRASH_TUTORIAL, CAR_REPAIR_PRICE_DOLLARS,
  TRAFFIC_SPAWN_AHEAD_DISTANCE, CIVILIAN_TRAFFIC, RARE_TRAFFIC_TRUCK,
  OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO, OPEN_WORLD_CAMERA_DRIVE_PLAYER_X_RATIO,
  OPEN_WORLD_CAMERA_CENTER_KMH, OPEN_WORLD_CAMERA_RESPONSE, OPEN_WORLD_CAMERA_ZOOM,
  OPEN_WORLD_CAMERA_DRIFT_START_KMH, OPEN_WORLD_CAMERA_DRIFT_FULL_KMH,
  OPEN_WORLD_CAMERA_DRIFT_AMPLITUDE, OPEN_WORLD_CAMERA_DRIFT_FREQUENCY, OPEN_WORLD_CAMERA_DRIFT_RESPONSE,
  OPEN_WORLD_CAMERA_SHIFT_FULL_KMH, OPEN_WORLD_CAMERA_SHIFT_MAX_AMPLITUDE, OPEN_WORLD_CAMERA_SHIFT_SECONDS,
  OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR,
  HUD_DEPTH, PAUSE_OVERLAY_DEPTH, PIXELS_PER_METER, KMH_PER_MPS,
} from './balance/gameBalance';
import roadUrl from '../assets/racing-road-night-city-preview.png';
import workshopRoadUrl from '../assets/racing-road-workshop-apron.png';
import timedCoinUrl from '../assets/mission-timed-coin.png';
import destructionCoinUrl from '../assets/mission-destruction-coin.svg?no-inline';
import shotCoinUrl from '../assets/shot-coin.svg?no-inline';
import ramCoinUrl from '../assets/mission-ram.svg?no-inline';
import repairCoinUrl from '../assets/repair-coin.svg?no-inline';
import speedCoinUrl from '../assets/mission-speed-coin.png';

const WORKSHOP_TILE_INDEX = 0;
const ROAD_FRAMES = ['upper', 'asphalt', 'lower'] as const;
const TRIP_STATS_NOTICE = { intervalSeconds: 60, displaySeconds: 5, fadeSeconds: 0.35 } as const;
const TIME_ATTACK_COIN = { texture: 'mission-timed-coin', url: timedCoinUrl, message: '' };
const SPEED_BUFF_COIN = { texture: 'mission-speed-coin', url: speedCoinUrl, message: 'Буст! +40 км/ч и усиленный разгон.' };
const REPAIR_COIN = { texture: 'repair-coin', url: repairCoinUrl, message: '' };
const SHOT_COIN = { texture: 'shot-coin', url: shotCoinUrl, message: '' };
const DESTRUCTION_COIN = { texture: 'mission-destruction-coin', url: destructionCoinUrl, message: '' };
const RAM_COIN = { texture: 'mission-ram', url: ramCoinUrl, message: '' };
const MISSIONS = {
  sprint: { coin: TIME_ATTACK_COIN, title: 'СПРИНТ', goal: 'Проедь 1 км как можно быстрее' },
  ram: { coin: RAM_COIN, title: 'ТАРАН', goal: 'Разбей как можно больше машин тараном' },
  shoot: { coin: DESTRUCTION_COIN, title: 'ОТСТРЕЛ', goal: 'Уничтожь как можно больше машин выстрелами' },
} as const;
type MissionKind = keyof typeof MISSIONS;
const WAKE_DUST = { count: 30, length: 150, fadeIn: 0.5, fadeOut: 0.7, color: 0xc4ecff } as const;
// Разброс задаём один раз, не затрагивая генератор случайных событий игры.
const wakeDots = Array.from({ length: WAKE_DUST.count }, (_, i) => ({
  offset: i / WAKE_DUST.count,
  cycles: 1.5 + (i * 0.37) % 1,
  spread: Math.sin(i * 2.4),
  size: 1 + i % 3,
}));

const HINT_TRANSITION_SECONDS = 0.5;
const SHOT_COIN_UNLOCK_CAR = 'boss-6';
const BOSS_FIRE = { car: 'boss-7', damage: 30, interval: 6, chance: 0.5, warning: 1, shakeRatio: 0.5 } as const;
const SHOT_HIT = { speedLossRatio: 0.1, seconds: 0.18, amplitude: 1 };
const SHOT = { capacity: 3, damage: 20, speed: 3200 / 1.5, length: 12, width: 3.75, color: 0xc98aff };
type RoadCoin = {
  image: Phaser.GameObjects.Image; lane: number; diameter: number; type: { texture: string; message: string };
};

// Временная визуализация границ, используемых проверкой столкновений.
const DEBUG_HITBOXES = false;
const HITBOX_LINE_WIDTH = 1;
const PLAYER_HITBOX_COLOR = 0x22c55e;
const TRAFFIC_HITBOX_COLOR = 0xf97316;

export class OpenWorldScene extends Phaser.Scene {
  private player!: PlayerCar;
  private traffic: TrafficCar[] = [];
  private trafficSpawnRemaining = 0;
  // Считаем новые машины, а не попытки спауна или возвращение уже существующих машин в кадр.
  private spawnsUntilRareTruck = Phaser.Math.Between(RARE_TRAFFIC_TRUCK.minSpawns, RARE_TRAFFIC_TRUCK.maxSpawns);
  private laneChange!: LaneChange;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private shiftUpKey!: Phaser.Input.Keyboard.Key;
  private shiftDownKey!: Phaser.Input.Keyboard.Key;
  private markerLightsKey!: Phaser.Input.Keyboard.Key;
  private pauseKey!: Phaser.Input.Keyboard.Key;
  private menuKey!: Phaser.Input.Keyboard.Key;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private slowMotionKey!: Phaser.Input.Keyboard.Key;
  private slowMotionActive = false;
  private slowMotionRemaining: number = SLOW_MOTION.capacitySeconds;
  private slowMotionText?: Phaser.GameObjects.Text;
  private nitroKey!: Phaser.Input.Keyboard.Key;
  private nitroCharges = 0;
  private garageKey!: Phaser.Input.Keyboard.Key;
  private acceptBossKey!: Phaser.Input.Keyboard.Key;
  private refuseBossKey!: Phaser.Input.Keyboard.Key;
  private dashboard!: Dashboard;
  private controlsHint?: HintCard;
  private hintsButton?: Phaser.GameObjects.Container;
  private hintsButtonLabel?: Phaser.GameObjects.Text;
  private hintsPinned = false;
  private hintsHovered = false;
  private balanceText?: Phaser.GameObjects.Text;
  private tripStatsPanel?: Phaser.GameObjects.Container;
  private tripStatsText?: Phaser.GameObjects.Text;
  private tripSeconds = 0;
  private tripDistanceMeters = 0;
  private nextBossIndex = 0;
  private bossTargetMeters: number = BOSS_RACE.firstDriveMeters;
  private bossApproach: { boss: BossEncounter; car: TrafficCar; besideSeconds: number } | null = null;
  private bossExit: { remaining: number; startZoom: number; slowdown: number } | null = null;
  private bossRace: BossEncounter | null = null;
  private tripStartMoney = 0;
  private missionCoin: RoadCoin | null = null;
  private cashCoins: { x: number; y: number }[] = [];
  private cashCoinGraphics?: Phaser.GameObjects.Graphics;
  private cashCoinSpawnRemaining = 0;
  private shotCoin: RoadCoin | null = null;
  private shotGlow?: Phaser.GameObjects.Graphics;
  private shotSpawnRemaining = SPEED_BUFF.firstSpawnSeconds * REPAIR_BUFF.intervalMultiplier;
  private crushPauseSeconds = 0;
  private manualCharges = 0;
  private manualShotsPending = 0;
  private fireKey?: Phaser.Input.Keyboard.Key;
  private ammoPanel?: Phaser.GameObjects.Container;
  private ammoText?: Phaser.GameObjects.Text;
  private bossShotTimer: number = BOSS_FIRE.interval;
  private bossShotWarning?: Phaser.GameObjects.Polygon;
  private bossShots: Phaser.GameObjects.Polygon[] = [];
  private shots: Phaser.GameObjects.Polygon[] = [];
  private repairCoin: RoadCoin | null = null;
  private repairSpawnRemaining = SPEED_BUFF.firstSpawnSeconds * REPAIR_BUFF.intervalMultiplier;
  private repairGlow?: Phaser.GameObjects.Graphics;
  private repairWarning?: Phaser.GameObjects.Image;
  private shotWarning?: Phaser.GameObjects.Image;
  private missionWarning?: Phaser.GameObjects.Image;
  private buffCoin: RoadCoin | null = null;
  private buffSpawnRemaining: number = SPEED_BUFF.firstSpawnSeconds;
  private coinSpawnRemaining: number = MISSION_COINS.firstSpawnSeconds;
  private coinNotice = '';
  private coinNoticeRemaining = 0;
  private coinFlashes: { image: Phaser.GameObjects.Image; diameter: number; elapsed: number }[] = [];
  private coinGlow?: Phaser.GameObjects.Graphics;
  private coinGlowElapsed = 0;
  private destructionMission: { kind: 'shoot' | 'ram'; destroyed: number; remainingSeconds: number } | null = null;
  private nextMission = 0;
  private timedMission: { finishX: number; elapsed: number } | null = null;
  private timeAttackIntro: { elapsed: number; baseZoom: number; kind: MissionKind } | null = null;
  private missionGoal?: Phaser.GameObjects.Text;
  private missionResult?: {
    panel: MissionResult;
    phase: 'slowing' | 'paused' | 'resuming';
    progress: number;
    pressed: boolean;
  };
  private timedMissionPanel?: Phaser.GameObjects.Container;
  private healthBar?: Phaser.GameObjects.Graphics;
  private healthText?: Phaser.GameObjects.Text;
  private displayedHealth = -1;
  private airflow?: Phaser.GameObjects.Graphics;
  private wakeSource?: Phaser.GameObjects.Image;
  private wakeOpacity = 0;
  private bossGapText?: Phaser.GameObjects.Text;
  private opponentHealthBar?: Phaser.GameObjects.Graphics;
  private bossTimerPanel?: Phaser.GameObjects.Container;
  private bossTimerText?: Phaser.GameObjects.Text;
  private missionTitle?: Phaser.GameObjects.Text;
  private timedMissionText?: Phaser.GameObjects.Text;
  private missionDistancePanel?: Phaser.GameObjects.Container;
  private missionDistanceText?: Phaser.GameObjects.Text;
  private missionFinishLine?: Phaser.GameObjects.Graphics;
  private speedBuffRemaining = 0;
  private speedBuffPanel?: Phaser.GameObjects.Container;
  private speedBuffTitle?: Phaser.GameObjects.Text;
  private speedBuffText?: Phaser.GameObjects.Text;
  private buffWarning?: Phaser.GameObjects.Image;
  private recoveryGoalText?: Phaser.GameObjects.Text;
  private garageButton?: Phaser.GameObjects.Container;
  private freeDriveHintRemaining = 0;
  private rewardNoticeRemaining = 0;
  private rewardNoticeDollars = 0;
  private rewardedRace: OpenWorldRace | null = null;
  private launchTutorial: 'rev' | 'firstGear' | 'secondGear' | 'thirdGear' | 'done' = 'rev';
  private launchShiftHintShown = false;
  private shiftHintShown = false;
  private launchTutorialSuccessRemaining = 0;
  private laneTutorial: {
    cars: TrafficCar[]; lane: number; hasChangedLane: boolean; doubleStarted: boolean; retrying: boolean;
  } | null = null;
  private challengeTutorial: { opponent: TrafficCar; phase: 'approach' | 'invite' | 'reply' | 'align' } | null = null;
  private challengeZone?: Phaser.GameObjects.Graphics;
  private isTutorialRace = false;
  private crashWarningShown = false;
  private crashTutorial: {
    opponent: TrafficCar | null; phase: 'prepare' | 'approach' | 'braking'; visibleSeconds: number;
  } | null = null;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private roadFocusDot?: HTMLElement;
  private hitboxDebug?: Phaser.GameObjects.Graphics;
  private wagerOverlay: HTMLDialogElement | null = null;
  private race: OpenWorldRace | null = null;
  private raceMessage!: HintCard;
  private challengeReady = false;
  private opponentReturn: { opponent: TrafficCar; body: Phaser.GameObjects.Image; seconds: number } | null = null;
  private challenge: {
    opponent: TrafficCar; body: Phaser.GameObjects.Image; elapsed: number; accepted: boolean | null;
    obstacles: { car: TrafficCar; body: Phaser.GameObjects.Image }[];
  } | null = null;
  private isPaused = false;
  private laneHoldDirection: -1 | 1 | null = null;
  private laneHoldSeconds = 0;
  private blockedLaneDirection: -1 | 1 | null = null;
  private tileWidth = 0;
  private roadTiles: Phaser.GameObjects.Image[][] = [];
  private workshopDeparture: 'waiting' | 'exiting' | 'driving' = 'waiting';
  private workshopStartX = 0;
  private workshopStartY = 0;
  private workshopRoadProgress = 0;
  private workshopVelocity = { x: 0, y: 0 };
  private workshopYawRate = 0;
  private workshopTargetY = 0;
  private driftSmoke?: Phaser.GameObjects.Graphics;
  private driftSmokeElapsed = 0;
  private driftPuffs: { x: number; y: number; age: number }[] = [];
  private cameraOffsetX = 0;
  private cameraTime = 0;
  private cameraZoom = 1;
  private cameraZoomTarget = 1;
  private cameraZoomRemaining = 0;
  private departureCameraStrength = 0;
  private departureFollow = { x: 0, y: 0 };
  private departureShakeTriggered = false;
  private tripStartElapsed: number | null = null;
  private tripStartZoom = 1;
  private startText?: Phaser.GameObjects.Text;
  private hud?: Phaser.GameObjects.Container;
  private cameraDriftStrength = 0;
  private cameraShift: { elapsed: number; amplitude: number } | null = null;
  private readonly rearEndContacts = new Set<Phaser.GameObjects.Image>();
  private readonly hitsFromBehind = new WeakSet<Phaser.GameObjects.Image>();
  private readonly collisionShakes = new Map<Phaser.GameObjects.Image, {
    elapsed: number; seconds: number; amplitude: number; originX: number; originY: number;
  }>();

  constructor() {
    super('OpenWorldScene');
  }

  preload(): void {
    MovementAudio.preload(this);
    preloadCars(this);
    if (!this.textures.exists('road')) this.load.image('road', roadUrl);
    if (!this.textures.exists('workshop-road')) this.load.image('workshop-road', workshopRoadUrl);
    [TIME_ATTACK_COIN, SPEED_BUFF_COIN, REPAIR_COIN, SHOT_COIN, DESTRUCTION_COIN, RAM_COIN].forEach(type => {
      if (!this.textures.exists(type.texture)) this.load.image(type.texture, type.url);
    });
    Dashboard.preload(this);
  }

  private mobile?: MobileControls;
  private movementAudio?: MovementAudio;

  private held(direction: 'up' | 'down' | 'left' | 'right'): boolean {
    return !this.missionResult && (this.cursors[direction].isDown || !!this.mobile?.held(direction));
  }

  private updateControls(): void {
    const controls = this.mobile;
    if (!controls) return;
    controls.show(this.wagerOverlay || this.missionResult ? 'none' : this.isPaused ? 'break' : 'drive');
    if (this.wagerOverlay || this.missionResult || this.isPaused) return;
    const driving = this.workshopDeparture === 'driving' && this.tripStartElapsed === null
      && !this.player.isEngineBroken && !this.isBossCinematicActive;
    const challenge = !!this.bossApproach && this.bossApproach.besideSeconds >= BOSS_APPROACH.previewSeconds;
    controls.layout(driving, challenge, playerProgress.transmissionMode === 'manual',
      this.canUseSlowMotion ? this.slowMotionRemaining : 0,
      driving && !this.timeAttackIntro && !this.player.remainingNitroSeconds ? this.nitroCharges : 0,
      driving && this.hasManualFire ? this.manualCharges : null);
  }

  create(): void {
    if (this.sound) {
      this.movementAudio = new MovementAudio(this);
      this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.updateMovementAudio, this);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.updateMovementAudio, this);
        this.movementAudio = undefined;
      });
    }
    const controls: MobileControls | undefined = this.registry?.get('controls');
    this.mobile = controls?.enabled ? controls : undefined;
    controls?.show('none');
    if (controls) this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => controls.show('tools'));
    const width = GAME_VIEW_WIDTH;
    const height = GAME_VIEW_HEIGHT;
    this.cameras.main.setOrigin(0, 0).setZoom(GAME_RENDER_SCALE);
    this.isPaused = false;
    this.tripSeconds = 0;
    this.tripDistanceMeters = 0;
    this.nextBossIndex = 0;
    this.bossTargetMeters = playerProgress.bossMetersLeft
      ?? (playerProgress.ownedCars[BOSS_ENCOUNTERS[0].skin] ? BOSS_RACE.nextDriveMeters : BOSS_RACE.firstDriveMeters);
    this.bossApproach = null;
    this.bossExit = null;
    this.bossRace = null;
    this.slowMotionActive = false;
    this.slowMotionRemaining = SLOW_MOTION.capacitySeconds;
    this.manualCharges = playerProgress.selectedCar === BOSS_FIRE.car ? SHOT.capacity : 0;
    this.nitroCharges = hasNitro(playerProgress.selectedCar) ? NITRO.charges : 0;
    this.tripStartMoney = playerProgress.money;
    this.clearMissionCoins();
    this.hintsPinned = this.hintsHovered = false;
    this.rewardNoticeRemaining = 0;
    this.rewardNoticeDollars = 0;
    this.rewardedRace = null;
    this.freeDriveHintRemaining = 0;
    this.launchTutorial = 'done';
    this.workshopDeparture = 'waiting';
    this.workshopRoadProgress = 0;
    this.workshopVelocity = { x: 0, y: 0 };
    this.workshopYawRate = 0;
    this.departureCameraStrength = 0;
    this.departureFollow = { x: 0, y: 0 };
    this.departureShakeTriggered = false;
    this.tripStartElapsed = null;
    this.tripStartZoom = 1;
    this.cameras.main.shakeEffect.reset();
    this.clearDriftSmoke();
    this.launchShiftHintShown = false;
    this.shiftHintShown = false;
    this.launchTutorialSuccessRemaining = 0;
    this.laneTutorial = null;
    this.challengeTutorial = null;
    this.challengeZone = undefined;
    this.isTutorialRace = false;
    this.crashWarningShown = false;
    this.crashTutorial = null;
    this.wagerOverlay = null;
    this.race = null;
    this.challengeReady = false;
    this.challenge = null;
    this.opponentReturn = null;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.closeWagerDialog, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.clearCollisionEffects, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.clearMissionCoins, this);
    const canvasParent = this.game?.canvas?.parentElement;
    if (canvasParent) {
      const dot = document.createElement('span');
      dot.className = 'road-focus-dot';
      dot.hidden = true;
      dot.setAttribute('aria-hidden', 'true');
      canvasParent.append(dot);
      this.roadFocusDot = dot;
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
        dot.remove();
        this.roadFocusDot = undefined;
      });
    }
    this.laneHoldDirection = null;
    this.laneHoldSeconds = 0;
    this.blockedLaneDirection = null;
    this.cameras.main.setScroll(0, 0);

    this.createRoad();
    this.player = new PlayerCar(
      this, width / 2, height / 2, new Brakes(), OPEN_WORLD_MOVEMENT_SCALE
    );
    this.player.onProtectionChange = effect => this.movementAudio?.play(effect);
    playerProgress.freeDriveHintPending = false;
    this.laneChange = new LaneChange(this.player, height, 0);
    const roadTop = (height - LANE_SPACING * ROAD_LANE_COUNT) / 2;
    const padding = height / 2 * (1 / (1 - OPEN_WORLD_CAMERA_ZOOM.amplitude) - 1);
    this.workshopStartX = this.tileWidth * WORKSHOP_DEPARTURE.spawnXRatio;
    this.workshopStartY = -padding + (roadTop + padding) * WORKSHOP_DEPARTURE.spawnYRatio;
    this.player.body.x = this.workshopStartX;
    this.player.body.y = this.workshopStartY;
    this.cameraZoom = this.cameraZoomTarget = WORKSHOP_CAMERA.departureZoom;
    this.cameraZoomRemaining = 0;
    this.cameraOffsetX = this.getCameraOffset(0);
    this.cameraTime = 0;
    this.cameraDriftStrength = 0;
    this.cameraShift = null;

    this.opponentHealthBar = this.add.graphics().setDepth(HUD_DEPTH - 1).setVisible(false);
    const hudStart = this.children.list.length;
    this.bossGapText = this.add.text(0, 0, '', { resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '16px', color: '#eef4fb',
      backgroundColor: '#08121c', padding: { x: 8, y: 4 } }).setScrollFactor(0).setVisible(false);
    const tripBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, 208, 92, 12)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, 208, 92, 12);
    const tripTitle = this.add.text(16, 10, 'ПОЕЗДКА', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '11px', color: '#59dbcb',
    });
    this.tripStatsText = this.add.text(16, 30, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#eef4fb', lineSpacing: 4,
    });
    this.tripStatsPanel = this.add.container(20, 78, [tripBackground, tripTitle, this.tripStatsText])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.healthBar = this.add.graphics().setScrollFactor(0).setDepth(HUD_DEPTH);
    this.healthText = this.add.text(32, 24, '', { resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '14px', color: '#eef4fb' }).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.displayedHealth = -1;
    const missionBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, 180, 72, 12)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, 180, 72, 12);
    this.missionTitle = this.add.text(90, 10, 'ВРЕМЯ', {
        resolution: GAME_RENDER_SCALE,
        fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#59dbcb',
      }).setOrigin(0.5, 0);
    this.timedMissionText = this.add.text(90, 30, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '26px', color: '#eef4fb',
    }).setOrigin(0.5, 0);
    this.timedMissionPanel = this.add.container(width / 2 - 90, 20,
      [missionBackground, this.missionTitle, this.timedMissionText])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    const ammoWidth = this.mobile ? 116 : 144;
    const ammoBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, ammoWidth, 72, 12)
      .lineStyle(1, SHOT.color, 0.85).strokeRoundedRect(0, 0, ammoWidth, 72, 12);
    const ammoIcon = this.add.image(this.mobile ? ammoWidth / 2 : 23, this.mobile ? 21 : 36, SHOT_COIN.texture).setDisplaySize(32, 32);
    this.ammoText = this.add.text(this.mobile ? ammoWidth / 2 : 89, this.mobile ? 52 : 36, '', {
      resolution: GAME_RENDER_SCALE, fontFamily: 'system-ui, sans-serif', fontSize: this.mobile ? '18px' : '24px', color: '#eef4fb',
    }).setOrigin(0.5);
    this.ammoPanel = this.add.container(width / 2 - 90 - 16 - ammoWidth, 20, [ammoBackground, ammoIcon, this.ammoText])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    const speedBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, 180, 72, 12)
      .lineStyle(1, SPEED_BUFF.color, 0.65).strokeRoundedRect(0, 0, 180, 72, 12);
    this.speedBuffTitle = this.add.text(16, 10, `БУСТ +${SPEED_BUFF.maxSpeedBonusKmh} км/ч`, {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '14px', color: '#5dff77',
    });
    this.speedBuffText = this.add.text(16, 32, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '24px', color: '#eef4fb',
    });
    this.speedBuffPanel = this.add.container(width / 2 + 106, 20,
      [speedBackground, this.speedBuffTitle, this.speedBuffText])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.buffWarning = this.add.image(width - SPEED_BUFF.warningRightInset, height / 2, SPEED_BUFF_COIN.texture)
      .setDisplaySize(SPEED_BUFF.warningDiameter, SPEED_BUFF.warningDiameter).setTint(SPEED_BUFF.color)
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.repairWarning = this.add.image(width - SPEED_BUFF.warningRightInset, height / 2, REPAIR_COIN.texture)
      .setDisplaySize(SPEED_BUFF.warningDiameter, SPEED_BUFF.warningDiameter).setTint(REPAIR_BUFF.color)
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.shotWarning = this.add.image(0, 0, SHOT_COIN.texture)
      .setDisplaySize(SPEED_BUFF.warningDiameter, SPEED_BUFF.warningDiameter).setTint(SHOT.color)
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.missionWarning = this.add.image(0, 0, TIME_ATTACK_COIN.texture)
      .setDisplaySize(SPEED_BUFF.warningDiameter, SPEED_BUFF.warningDiameter)
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    const distanceBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, 80, 34, 10)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, 80, 34, 10);
    this.missionDistanceText = this.add.text(40, 17, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#59dbcb',
    }).setOrigin(0.5);
    this.missionDistancePanel = this.add.container(width - 100, height / 2 - 17,
      [distanceBackground, this.missionDistanceText])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    const transmissionHint = playerProgress.transmissionMode === 'automatic'
      ? 'Автоматическая коробка   R Заново' : 'A Передача выше   Z Передача ниже   R Заново';
    this.controlsHint = new HintCard(this, width - 20, 70,
      `↑ Газ   ↓ Тормоз   ← → Перестроение\n${transmissionHint}\nG Гараж   P Пауза   Esc Меню${this.nitroCharges ? '\nN — нитро (+1 заряд за км)' : ''}`, 16, 480, 'right')
      .onHover(hovered => { this.hintsHovered = hovered; });
    const hintButtonSize = 40;
    const bossTimerWidth = 218;
    const bossTimerBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, bossTimerWidth, hintButtonSize, 12)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, bossTimerWidth, hintButtonSize, 12);
    this.bossTimerText = this.add.text(bossTimerWidth / 2, hintButtonSize / 2, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '17px', color: '#eef4fb',
    }).setOrigin(0.5);
    this.bossTimerPanel = this.add.container(width - 32 - (this.mobile ? 88 : hintButtonSize) - bossTimerWidth, 20,
      [bossTimerBackground, this.bossTimerText]).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    const hintButtonBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, hintButtonSize, hintButtonSize, 12)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, hintButtonSize, hintButtonSize, 12);
    this.hintsButtonLabel = this.add.text(hintButtonSize / 2, hintButtonSize / 2, '!', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '24px', fontStyle: 'bold', color: '#59dbcb',
    }).setOrigin(0.5);
    this.hintsButton = this.add.container(width - 20 - hintButtonSize, 20, [hintButtonBackground, this.hintsButtonLabel])
      .setScrollFactor(0).setDepth(HUD_DEPTH)
      .setInteractive({
        useHandCursor: true,
        hitArea: { width: hintButtonSize, height: hintButtonSize },
        hitAreaCallback: (area: { width: number; height: number }, x: number, y: number) =>
          x >= 0 && x <= area.width && y >= 0 && y <= area.height,
      })
      .on('pointerover', () => { this.hintsHovered = true; })
      .on('pointerout', () => { this.hintsHovered = false; })
      .on('pointerdown', () => {
        if (this.isPaused || this.wagerOverlay) return;
        this.hintsPinned = !this.hintsPinned;
        this.hintsHovered = false;
      });
    this.dashboard = new Dashboard(this, this.player);
    this.slowMotionText = this.add.text(width - 20, height - 58, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#bceaff',
      backgroundColor: '#08121c', padding: { x: 8, y: 4 },
    }).setOrigin(1, 1).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);
    this.balanceText = this.add.text(this.mobile ? 410 : width - 20, this.mobile ? 60 : height - 20, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '20px', color: '#ffffff',
      backgroundColor: '#0f172a', padding: { x: 10, y: 6 },
    }).setOrigin(1).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.recoveryGoalText = this.add.text(20, height - 76, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '16px', color: '#facc15',
      backgroundColor: '#0f172a', padding: { x: 10, y: 6 }, wordWrap: { width: 240 },
    }).setOrigin(0, 1).setScrollFactor(0).setDepth(HUD_DEPTH);
    const garageButtonWidth = 148;
    const garageButtonHeight = 40;
    const garageBackground = this.add.graphics()
      .fillStyle(0x08121c, 0.9).fillRoundedRect(0, 0, garageButtonWidth, garageButtonHeight, 12)
      .lineStyle(1, 0x59dbcb, 0.65).strokeRoundedRect(0, 0, garageButtonWidth, garageButtonHeight, 12);
    const garageLabel = this.add.text(garageButtonWidth / 2, garageButtonHeight / 2, 'G — Гараж', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '16px', fontStyle: 'bold', color: '#59dbcb',
    }).setOrigin(0.5);
    this.garageButton = this.add.container(20, height - 20 - garageButtonHeight, [garageBackground, garageLabel])
      .setScrollFactor(0).setDepth(HUD_DEPTH)
      .setInteractive({
        useHandCursor: true,
        hitArea: { width: garageButtonWidth, height: garageButtonHeight },
        hitAreaCallback: (area: { width: number; height: number }, x: number, y: number) =>
          x >= 0 && x <= area.width && y >= 0 && y <= area.height,
      }).on('pointerdown', () => this.returnToGarage());
    this.raceMessage = new HintCard(this, width / 2, 146);
    this.missionGoal = this.add.text(width / 2, height / 2 + 62, '', {
      resolution: GAME_RENDER_SCALE, fontFamily: 'system-ui, sans-serif', fontSize: '26px',
      color: '#ffffff', stroke: '#0f172a', strokeThickness: 5,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);

    this.startText = this.add.text(width / 2, height / 2, 'СТАРТ', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '64px', fontStyle: 'bold',
      color: '#facc15', stroke: '#0f172a', strokeThickness: 6,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);

    const shade = this.add.rectangle(0, 0, width, height, 0x000000, 0.65).setOrigin(0);
    const pauseText = this.add.text(width / 2, height / 2, 'Пауза\nP — продолжить\nR — начать заново', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '32px', color: '#ffffff', align: 'center',
    }).setOrigin(0.5);
    this.pauseOverlay = this.add.container(0, 0, [shade, pauseText])
      .setScrollFactor(0).setDepth(PAUSE_OVERLAY_DEPTH).setVisible(false);
    this.hud = this.add.container(0, 0, this.children.list.slice(hudStart))
      .setScrollFactor(0).setDepth(HUD_DEPTH);

    const confirmResult = () => {
      if (this.missionResult?.phase === 'paused') this.missionResult.pressed = true;
    };
    this.input.on('pointerdown', confirmResult);
    this.input.keyboard!.on('keydown', (event: KeyboardEvent) => {
      if (!event.repeat) confirmResult();
    });
    this.cursors = this.input.keyboard!.createCursorKeys();
    this.shiftUpKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.shiftDownKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.shiftUpKey.reset();
    this.shiftDownKey.reset();
    this.markerLightsKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.F);
    this.markerLightsKey.reset();
    this.pauseKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.menuKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.restartKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.restartKey.reset();
    this.fireKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.B);
    this.fireKey.reset();
    this.nitroKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.N);
    this.nitroKey.reset();
    this.slowMotionKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.slowMotionKey.reset();
    this.garageKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.G);
    this.garageKey.reset();
    this.acceptBossKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.refuseBossKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.acceptBossKey.reset();
    this.refuseBossKey.reset();
    this.updateCamera(0);
    // Трафик начнёт появляться только после автоматического выезда с площадки.
    this.traffic = [];
    this.trafficSpawnRemaining = Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.spawnMinSeconds, CIVILIAN_TRAFFIC.spawnMaxSeconds);
    this.hitboxDebug = DEBUG_HITBOXES ? this.add.graphics().setDepth(HUD_DEPTH - 1) : undefined;
    this.updateView();
    this.sendBrokenCarToGarage();
  }

  update(_time: number, delta: number): void {
    this.updateControls();
    const firePressed = (this.fireKey && Phaser.Input.Keyboard.JustDown(this.fireKey)) || this.mobile?.take('fire');
    const menuPressed = Phaser.Input.Keyboard.JustDown(this.menuKey) || this.mobile?.take('menu');
    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey) || this.mobile?.take('pause') || this.mobile?.pauseRequested;
    const restartPressed = Phaser.Input.Keyboard.JustDown(this.restartKey) || this.mobile?.take('restart');
    const shiftUp = Phaser.Input.Keyboard.JustDown(this.shiftUpKey) || !!this.mobile?.take('shiftUp');
    const shiftDown = Phaser.Input.Keyboard.JustDown(this.shiftDownKey) || !!this.mobile?.take('shiftDown');
    const markerLightsPressed = Phaser.Input.Keyboard.JustDown(this.markerLightsKey);
    const slowMotionPressed = Phaser.Input.Keyboard.JustDown(this.slowMotionKey) || this.mobile?.take('slowMotion');
    const nitroPressed = Phaser.Input.Keyboard.JustDown(this.nitroKey) || this.mobile?.take('nitro');
    const garagePressed = Phaser.Input.Keyboard.JustDown(this.garageKey);
    const acceptBossPressed = Phaser.Input.Keyboard.JustDown(this.acceptBossKey) || this.mobile?.take('acceptBoss');
    const refuseBossPressed = Phaser.Input.Keyboard.JustDown(this.refuseBossKey) || this.mobile?.take('refuseBoss');
    if (this.missionResult) {
      this.updateMissionResult(delta / 1000);
      return;
    }
    // Забираем нажатия и в окне ставки, чтобы они не выполнились после закрытия.
    if (this.wagerOverlay) {
      if (menuPressed) {
        const resultDialog = this.isTutorialRace && this.race?.phase === 'finished';
        this.closeWagerDialog();
        if (resultDialog) this.scene.start('MenuScene', { tripStartMoney: this.tripStartMoney });
      }
      return;
    }
    if (menuPressed) {
      this.scene.start('MenuScene', { tripStartMoney: this.tripStartMoney });
      return;
    }
    if (restartPressed) {
      this.scene.restart();
      return;
    }
    if (pausePressed) {
      this.isPaused = !this.isPaused;
      this.pauseOverlay.setVisible(this.isPaused && !this.mobile);
      this.updateControls();
      this.updateRoadFocusDot();
      if (this.isPaused) this.cameras.main.shakeEffect.reset();
    }
    if (this.isPaused || pausePressed) return;
    if (this.crushPauseSeconds > 0) {
      this.crushPauseSeconds = Math.max(0, this.crushPauseSeconds - delta / 1000);
      return;
    }
    if (garagePressed && this.returnToGarage()) return;
    if (this.bossApproach && refuseBossPressed) this.endBossApproach(false);
    else if (this.bossApproach && acceptBossPressed
      && this.bossApproach.besideSeconds >= BOSS_APPROACH.previewSeconds) this.endBossApproach(true);

    if (slowMotionPressed && (this.slowMotionActive || this.canUseSlowMotion && this.slowMotionRemaining > 0)) {
      this.slowMotionActive = !this.slowMotionActive;
    }

    if (this.hasManualFire && firePressed
      && this.manualCharges > 0 && this.workshopDeparture === 'driving' && this.tripStartElapsed === null
      && !this.player.isEngineBroken && !this.isBossCinematicActive) {
      this.manualCharges--;
      this.manualShotsPending++;
    }

    if (nitroPressed && this.nitroCharges > 0 && this.workshopDeparture === 'driving'
      && this.tripStartElapsed === null && !this.player.isEngineBroken && !this.isBossCinematicActive
      && !this.timeAttackIntro && !this.player.remainingNitroSeconds) {
      this.player.activateNitro();
      this.nitroCharges--;
    }

    if (markerLightsPressed && this.workshopDeparture === 'driving' && this.challengeTutorial
      && this.launchTutorial === 'done' && !this.laneTutorial && !this.crashTutorial) {
      if (this.challengeTutorial.phase === 'invite' && this.isInChallengeZone()) {
        this.player.toggleMarkerLights();
        if (!this.challenge || this.challenge.accepted === null) this.challengeReady = this.player.areMarkerLightsEnabled;
      }
    }
    let remaining = delta / 1000;
    let nextShiftUp = shiftUp;
    let nextShiftDown = shiftDown;
    do {
      const bossBuff = this.bossRace ? this.race?.opponent.remainingBossBuffSeconds ?? 0 : 0;
      // Старт и финиш могут попасть внутрь кадра: движение до и после них считаем отдельно.
      const seconds = Math.min(remaining, this.race?.secondsToBoundary ?? remaining,
        this.destructionMission?.remainingSeconds ?? remaining,
        this.isSlowingTime ? this.slowMotionRemaining : remaining,
        this.bossExit?.remaining ?? remaining,
        this.timeAttackIntro ? TIME_ATTACK_INTRO.durationSeconds - this.timeAttackIntro.elapsed : remaining,
        !this.isBossCinematicActive && bossBuff > 0 ? bossBuff : remaining,
        !this.timeAttackIntro && !this.isBossCinematicActive ? this.nextBoostExpiry : remaining);
      this.updateWorld(seconds, nextShiftUp, nextShiftDown);
      remaining -= seconds;
      nextShiftUp = nextShiftDown = false;
    } while (remaining > 0 && !this.missionResult && !this.wagerOverlay && this.crushPauseSeconds === 0);
    this.updateView(delta / 1000);
    this.sendBrokenCarToGarage();
  }

  private updateMovementAudio(_time: number, delta: number): void {
    const paused = this.isPaused || !!this.wagerOverlay || this.missionResult?.phase === 'paused';
    this.movementAudio?.update(delta / 1000, Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS,
      paused, this.workshopDeparture === 'exiting', this.player, this.held('up'));
    if (!paused) {
      const intro = this.timeAttackIntro;
      this.movementAudio?.setSlowed(this.isSlowingTime || (this.bossApproach?.besideSeconds ?? 0) > 0
        || (!!intro && intro.elapsed < TIME_ATTACK_INTRO.durationSeconds / 2)
        || this.missionResult?.phase === 'slowing');
    }
  }

  private get nextBoostExpiry(): number {
    return Math.min(this.player.remainingNitroSeconds || Infinity, this.speedBuffRemaining || Infinity);
  }

  private updateWorld(seconds: number, shiftUp: boolean, shiftDown: boolean): void {
    if (this.missionResult) return;
    if (this.timeAttackIntro) {
      this.updateTimeAttackIntro(seconds, shiftUp, shiftDown);
    } else if (this.bossExit) {
      const exit = this.bossExit;
      const before = exit.remaining / BOSS_APPROACH.exitSeconds;
      exit.remaining = Math.max(0, exit.remaining - seconds);
      const after = exit.remaining / BOSS_APPROACH.exitSeconds;
      const ease = (t: number) => t ** 2 * (3 - 2 * t);
      // Среднее значение кубической кривой за кадр, включая длинные кадры.
      const strength = (ease(before) + 4 * ease((before + after) / 2) + ease(after)) / 6;
      this.stepWorld(seconds * (1 - exit.slowdown * strength), shiftUp, shiftDown, seconds);
      if (exit.remaining === 0) this.bossExit = null;
    } else {
      const progress = (this.bossApproach?.besideSeconds ?? 0) / BOSS_APPROACH.previewSeconds;
      const eased = progress ** 2 * (3 - 2 * progress);
      const timeScale = 1 - (1 - BOSS_APPROACH.timeScale) * eased;
      const slowMotion = this.isSlowingTime;
      if (slowMotion) this.slowMotionRemaining = Math.max(0, this.slowMotionRemaining - seconds);
      this.stepWorld(seconds * (slowMotion ? BOSS_APPROACH.timeScale : timeScale), shiftUp, shiftDown, seconds);
      if (this.slowMotionRemaining === 0 || this.player.isEngineBroken) this.slowMotionActive = false;
    }
  }

  private get hasManualFire(): boolean {
    return !this.ramming && (playerProgress.ownedCars[SHOT_COIN_UNLOCK_CAR] !== undefined
      || (this.race?.phase === 'racing' && this.bossRace?.skin === SHOT_COIN_UNLOCK_CAR));
  }

  private get ramming(): boolean {
    return this.destructionMission?.kind === 'ram' || this.timeAttackIntro?.kind === 'ram';
  }

  private get hasSlowMotion(): boolean {
    return playerProgress.ownedCars['boss-6'] !== undefined;
  }

  private get canUseSlowMotion(): boolean {
    return this.hasSlowMotion && this.workshopDeparture === 'driving' && this.tripStartElapsed === null
      && !this.player.isEngineBroken && !this.isBossCinematicActive && !this.timeAttackIntro;
  }

  private get isSlowingTime(): boolean {
    return this.slowMotionActive && this.canUseSlowMotion;
  }

  private get isBossCinematicActive(): boolean {
    return this.bossApproach !== null || this.bossExit !== null;
  }

  private stepWorld(seconds: number, shiftUp: boolean, shiftDown: boolean, frameSeconds = seconds): void {
    if (this.movementAudio) this.movementAudio.worldSeconds += seconds;
    if (this.workshopDeparture !== 'driving') {
      seconds = this.updateWorkshopDeparture(seconds);
      if (seconds <= 0) return;
      // Нажатия во время автоматического выезда не переносим в ручное управление.
      shiftUp = shiftDown = false;
    }
    if (this.launchTutorial !== 'done') {
      const launchFinished = this.updateLaunchTutorial(seconds, shiftUp);
      this.launchShiftHintShown ||= this.player.currentGear === 'N' && this.player.isGoodLaunchRpm;
      this.shiftHintShown ||= (this.launchTutorial === 'secondGear' || this.launchTutorial === 'thirdGear')
        && !this.player.isShifting && this.player.isGoodShiftRpm;
      this.updateCamera(seconds);
      if (launchFinished) this.startLaneTutorial();
      this.player.updateExhaust(seconds);
      return;
    }
    if (this.crashTutorial) {
      this.updateCrashTutorial(seconds);
      return;
    }
    this.launchTutorialSuccessRemaining = Math.max(0, this.launchTutorialSuccessRemaining - seconds);
    this.rewardNoticeRemaining = Math.max(0, this.rewardNoticeRemaining - seconds);
    this.freeDriveHintRemaining = Math.max(0, this.freeDriveHintRemaining - seconds);
    const startAnimationWasActive = this.tripStartElapsed !== null;
    const buffWasActive = this.speedBuffRemaining > 0;
    const bossCinematicWasActive = this.isBossCinematicActive;
    this.updateCollisionShakes(seconds);
    this.updateDriftSmoke(seconds);
    this.drawDriftSmoke();
    const allowSpawning = !this.laneTutorial && !this.challengeTutorial && (this.race?.allowSpawning ?? true);
    const gas = this.held('up');
    const brake = this.held('down');
    if (playerProgress.transmissionMode === 'automatic') {
      // Автомат управляет только передачами; A/Z не вмешиваются в его работу.
      shiftUp = !this.player.isEngineBroken && gas && !brake
        && (this.player.currentGear === 'N' || this.player.shouldShiftUp);
      shiftDown = !this.player.isEngineBroken && !shiftUp && this.player.shouldShiftDown;
    }
    const laneUp = this.held('left');
    const laneDown = this.held('right');
    const previousGear = this.player.currentGear;
    const shiftKmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const laneDirection = this.bossApproach || laneUp === laneDown ? null : laneUp ? -1 : 1;
    if (laneDirection !== this.laneHoldDirection) {
      this.laneHoldDirection = laneDirection;
      this.laneHoldSeconds = 0;
      this.blockedLaneDirection = null;
    }
    if (laneDirection !== null && laneDirection !== this.blockedLaneDirection) {
      this.laneHoldSeconds += seconds;
      if (!this.laneChange.isActive) this.laneChange.tryStart(laneDirection);
      if ((!this.laneTutorial || this.laneTutorial.cars.length === 2)
        && this.laneHoldSeconds >= OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS) {
        const extended = this.laneChange.tryExtend(laneDirection);
        if (extended && this.laneTutorial && !this.laneTutorial.retrying
          && this.laneChange.occupiedLanes[0] === this.laneTutorial.lane) {
          this.laneTutorial.doubleStarted = true;
        }
      }
    }
    // Состояние в начале кадра: трафик начинает свой расчёт с того же момента времени.
    const trafficPlayer = this.getPlayerTrafficState();
    const racingBoss = this.bossRace && this.race?.phase === 'racing' ? this.race.opponent : null;
    if (racingBoss?.aggressiveBoss) this.updateSlipstream(trafficPlayer, racingBoss, seconds);
    const collisionReturnLane = this.laneChange.collisionReturnLane;
    if (this.bossApproach) {
      this.player.body.x += trafficPlayer.speedX * seconds;
    } else {
      this.laneChange.update(seconds, gas, brake, shiftUp, shiftDown);
    }
    this.movementAudio?.setBraking(brake && !gas && !this.bossApproach, shiftKmh);
    if (this.player.currentGear !== previousGear) this.startCameraShift(shiftKmh);
    this.updateCamera(bossCinematicWasActive ? frameSeconds : seconds);
    const preparing = this.race?.isPreparing ?? false;
    if (preparing) {
      // При подготовке ушедшие назад машины удаляются сразу, без ожидания таймера за экраном.
      this.traffic = this.traffic.filter(car => {
        if (car === this.race!.opponent || car.body.x + car.body.displayWidth / 2 >= this.cameras.main.scrollX) return true;
        car.destroy();
        return false;
      });
    }
    // Переносим до снимка позиций, чтобы телепорт не считался проездом сквозь игрока.
    this.updateOpponentReturn(seconds);
    const trafficBefore = this.traffic.map(car => ({ car, body: car.body, state: car.state }));
    if (racingBoss && this.bossRace?.hasNitro && !bossCinematicWasActive && seconds > 0) {
      racingBoss.updateNitro(trafficPlayer, seconds);
    }
    const bossBefore = racingBoss ? trafficBefore.find(entry => entry.car === racingBoss) : undefined;
    const trafficStates = [trafficPlayer, ...trafficBefore.map(({ state }) => state)];
    this.traffic.forEach((car, index) => {
      const previousBody = car.body;
      // Позиции берём в начале кадра; начатое перестроение сразу резервирует обе полосы.
      const selfIndex = index + 1; // Slot zero belongs to the player.
      if (!car.airborne && !car.isStoppingAfterCrash && car !== this.bossApproach?.car) {
        this.movementAudio?.trackPass(trafficPlayer, trafficStates[selfIndex]);
      }
      if (seconds > 0 && car === this.bossApproach?.car) {
        const player = this.getPlayerTrafficState();
        const gap = getCarFrontX(trafficPlayer) - getCarFrontX(car.state);
        const maxClosing = BOSS_APPROACH.closingKmh / KMH_PER_MPS * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
        // Считаем перемещение от предыдущей позиции игрока, чтобы не перескочить бампер в длинном кадре.
        const playerTravel = (player.x - trafficPlayer.x) / seconds;
        const limit = Math.min(maxClosing, Math.abs(gap) / seconds);
        const closing = Phaser.Math.Clamp(gap * BOSS_APPROACH.followResponse, -limit, limit);
        const bossLane = car.state.occupiedLanes[0];
        const sameLane = player.occupiedLanes.includes(bossLane);
        const safeClosing = sameLane ? Math.min(0, closing) : closing;
        const trafficLimit = trafficStates.reduce((limit, other, slot) => {
          if (slot === 0 || slot === selfIndex) return limit;
          if (other.x <= car.body.x || !other.occupiedLanes.includes(bossLane)) return limit;
          const gap = other.x - car.body.x - (other.length + car.body.displayWidth) / 2 - BOSS_APPROACH.arrivalGap;
          return Math.min(limit, Math.max(0, gap / seconds));
        }, Infinity);
        car.setEncounterSpeed(Math.min(playerTravel + safeClosing, trafficLimit));
      }
      car.update(seconds, this.cameras.main.scrollX, this.viewWidth, trafficPlayer, trafficStates, !preparing && !this.bossApproach
        && !(BOSS_ENCOUNTERS[this.nextBossIndex] && this.tripDistanceMeters >= this.bossTargetMeters), selfIndex);
      // Повторный спаун сразу занимает новое место и для следующей машины в этом кадре.
      if (car.body !== previousBody) trafficStates[selfIndex] = car.state;
      else if (index + 1 < this.traffic.length) {
        const before = trafficStates[selfIndex];
        const lanes = car.occupiedLanes;
        if (lanes.length !== before.occupiedLanes.length || lanes.some((lane, i) => lane !== before.occupiedLanes[i])) {
          trafficStates[selfIndex] = { ...before, occupiedLanes: lanes };
        }
      }
    });
    this.updateShots(seconds, trafficBefore);
    this.updateBossShots(seconds, trafficPlayer);
    const grounded = trafficBefore.filter(entry => !entry.car.airborne);
    for (const { car } of grounded) {
      if (!car.justLanded) continue;
      this.movementAudio?.play('wreckLanding');
      if (!this.missionResult && !this.player.isEngineBroken && !areCarsSeparated(car.state, this.getPlayerTrafficState(), 0)) {
        car.secondsOnPlayer = 0;
        this.crushPauseSeconds = 0.1;
        this.cameras.main.shake(320, 0.012, true);
        this.player.applyCollisionDamage(COLLISION_DAMAGE.landingLoss);
      }
    }
    let bossRearImpact: TrafficCar | undefined;
    if (!racingBoss?.airborne && bossBefore && bossBefore.body === racingBoss?.body && this.race) {
      const race = this.race;
      const checkImpact = (body: Phaser.GameObjects.Image, before: TrafficPlayerState, now: TrafficPlayerState, trafficCar?: TrafficCar) => {
        const after = racingBoss.state;
        if (areCarsSeparated(bossBefore.state, before, REAR_END_IMPACT.contactReleaseGap)) race.opponentContacts.delete(body);
        const contact = sweepContact(bossBefore.state, after, before, now);
        if (!contact) return;
        if (trafficCar && Math.abs(contact.normal.y) > Math.abs(contact.normal.x)) {
          const bossTurns = Math.abs(after.y - bossBefore.state.y) >= Math.abs(now.y - before.y);
          if (bossTurns) racingBoss.returnFromSideImpact(bossBefore.state, contact.time, contact.normal.y);
          else trafficCar.returnFromSideImpact(before, contact.time, -contact.normal.y);
          if (!race.opponentContacts.has(body)) racingBoss.limitRaceSpeed(after.speedX * (1 - SIDE_IMPACT.speedLossRatio));
        }
        if (race.opponentContacts.has(body)) return;
        race.opponentContacts.add(body);
        if (trafficCar && contact.normal.x >= Math.abs(contact.normal.y)) bossRearImpact = trafficCar;
        const relativeKmh = Math.abs(bossBefore.state.speedX - before.speedX)
          / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
        const impact = getRearEndImpact(relativeKmh, REAR_END_IMPACT);
        if (!this.missionResult) race.damageOpponent(impact === 'light' ? 0 : impact === 'medium'
          ? COLLISION_DAMAGE.bossMediumLoss : COLLISION_DAMAGE.bossStrongLoss);
      };
      checkImpact(this.player.body, trafficPlayer, this.getPlayerTrafficState());
      for (const other of grounded) {
        if (other.car !== racingBoss && other.car.body === other.body) checkImpact(other.body, other.state, other.car.state, other.car);
      }
      if (!this.missionResult) race.updateOffscreenRisk(this.bossScreenSide(racingBoss.state) === 1, seconds);
    }
    if (collisionReturnLane !== null && !this.laneTutorial && !this.challengeTutorial && !this.isTutorialRace) {
      this.resolveSideContact(trafficPlayer, grounded, collisionReturnLane);
    }
    if (this.resolveRearEndContacts(trafficPlayer, grounded, bossRearImpact)) {
      if (this.bossApproach) this.endBossApproach(false);
      this.updateCamera(0);
    }
    // Проверяем фактическое перекрытие после коррекции позиций у других машин.
    for (const { car } of grounded) {
      if (this.missionResult || car.secondsOnPlayer == null || car.justLanded || this.player.isEngineBroken) continue;
      if (areCarsSeparated(car.state, this.getPlayerTrafficState(), 0)) {
        car.secondsOnPlayer = null;
        continue;
      }
      car.secondsOnPlayer += seconds;
      if (car.secondsOnPlayer > COLLISION_DAMAGE.escapeSeconds + 1e-9) this.player.breakEngine();
    }
    if (buffWasActive && (!bossCinematicWasActive || this.player.isEngineBroken)) this.updateSpeedBuff(seconds);
    if (!bossCinematicWasActive) {
      this.player.advanceNitro(seconds);
      racingBoss?.advanceBossBuff(seconds);
    }
    this.tripSeconds += seconds;
    // Учитываем продвижение после ограничения столкновением; масштаб движения не ускоряет одометр.
    const previousKilometer = Math.floor(this.tripDistanceMeters / SLOW_MOTION.refillMeters);
    const traveled = Math.max(0, this.player.body.x - trafficPlayer.x)
      / (PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE);
    this.tripDistanceMeters += traveled;
    if (this.bossRace || this.bossApproach || this.missionResult) {
      this.bossTargetMeters += traveled;
    } else {
      playerProgress.bossMetersLeft = Math.max(0, this.bossTargetMeters - this.tripDistanceMeters);
    }
    const kilometers = Math.floor(this.tripDistanceMeters / SLOW_MOTION.refillMeters) - previousKilometer;
    if (kilometers > 0 && hasNitro(playerProgress.selectedCar)) {
      this.nitroCharges = Math.min(NITRO.charges, this.nitroCharges + kilometers);
    }
    if (!this.ramming && playerProgress.selectedCar === BOSS_FIRE.car && kilometers > 0) {
      this.manualCharges = Math.min(SHOT.capacity, this.manualCharges + kilometers);
    }
    if (this.hasSlowMotion) {
      if (kilometers > 0) this.slowMotionRemaining = Math.min(SLOW_MOTION.capacitySeconds,
        this.slowMotionRemaining + kilometers * SLOW_MOTION.refillSeconds);
    }
    this.player.updateMarkerLights(seconds);
    this.player.updateExhaust(seconds);
    this.player.updateEngineSmoke(seconds);
    this.traffic = this.traffic.filter(car => {
      if (car.isStoppingAfterCrash && car !== this.race?.opponent) {
        const left = this.cameras.main.scrollX;
        const bounds = getRearEndCorners(car.state);
        if (bounds.every(p => p.x < left) || bounds.every(p => p.x > left + this.viewWidth)) {
          car.destroy();
          return false;
        }
        return true;
      }
      if (this.laneTutorial?.cars.includes(car) || car === this.challengeTutorial?.opponent
        || car === this.race?.opponent || !car.hasExpired || !car.isCivilian && !preparing) return true;
      car.destroy();
      return false;
    });
    if (this.player.isEngineBroken) this.race?.forfeit();
    if (!this.missionResult?.panel.isHint) {
      this.race?.update(this.getPlayerTrafficState(), this.traffic, this.cameras.main.scrollX, this.viewWidth,
        this.bossExit ? frameSeconds : seconds);
    }
    if (racingBoss && this.race?.phase !== 'racing') {
      this.player.resetSlipstream();
      this.airflow?.clear();
    }
    if (this.isTutorialRace && this.race?.phase === 'finished' && this.race.result === 'win'
      && !playerProgress.tutorialRewardClaimed) {
      playerProgress.money += OPEN_WORLD_TUTORIAL_RACE.rewardDollars;
      playerProgress.tutorialRewardClaimed = true;
      this.rewardNoticeRemaining = OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds;
      this.rewardNoticeDollars = OPEN_WORLD_TUTORIAL_RACE.rewardDollars;
    }
    if (this.bossRace && this.race?.result && !this.missionResult) {
      const outcome = this.race.result === 'false-start' ? 'loss' : this.race.result;
      playerProgress.hasFinishedBossRace = true;
      if (outcome === 'win') {
        playerProgress.ownedCars[this.bossRace.skin] ??= 'healthy';
        playerProgress.money += this.bossRace.rewardDollars;
        playerProgress.bossMetersLeft = BOSS_RACE.nextDriveMeters;
      } else {
        playerProgress.bossMetersLeft = this.retryDistance(this.bossRace);
      }
      this.bossTargetMeters = this.tripDistanceMeters + playerProgress.bossMetersLeft;
      this.bossExit = null;
      this.showResult(new MissionResult(this, { kind: 'boss', boss: this.bossRace, outcome },
        this.player.isEngineBroken, !!this.mobile));
      return;
    }
    if (!this.bossRace && !this.isTutorialRace && this.race?.phase === 'finished' && this.race.result === 'win'
      && this.rewardedRace !== this.race) {
      this.rewardedRace = this.race;
      playerProgress.money += OPEN_WORLD_RACE_REWARD_DOLLARS;
      this.rewardNoticeDollars = OPEN_WORLD_RACE_REWARD_DOLLARS;
      this.rewardNoticeRemaining = OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds;
    }
    if (this.isTutorialRace && this.race?.result === 'win' && !this.crashWarningShown) {
      this.crashWarningShown = true;
      this.openCrashTutorialWarning();
      if (this.wagerOverlay) return;
    }
    if (this.isTutorialRace && this.race?.phase === 'finished'
      && (this.race.result === 'loss' || this.race.result === 'false-start' || this.race.result === 'draw')) {
      this.openTutorialRaceResult();
      return;
    }
    if (this.race?.hasExpired) {
      this.race = null;
      this.bossRace = null;
      this.isTutorialRace = false;
    }
    const wasLaneTutorial = this.laneTutorial !== null;
    this.updateLaneTutorial();
    const bossBlocksSpawning = this.updateBossApproach(frameSeconds);
    if (allowSpawning && !bossBlocksSpawning) this.updateTrafficSpawning(seconds, startAnimationWasActive);
    if (!wasLaneTutorial && this.challengeTutorial) this.updateChallenge(seconds);
    if (!startAnimationWasActive && !this.missionResult) {
      this.updateCashCoins(seconds, trafficPlayer);
      this.updateMissionCoins(seconds, trafficPlayer, bossBefore);
    }
  }

  private updateSlipstream(player: TrafficPlayerState, boss: TrafficCar, seconds: number): void {
    const rival = boss.state;
    const gap = Math.abs(player.x - rival.x) - (player.length + rival.length) / 2;
    const aligned = player.speedX > 0 && rival.speedX > 0 && !boss.airborne
      && player.occupiedLanes.length === 1 && rival.occupiedLanes.length === 1
      && player.occupiedLanes[0] === rival.occupiedLanes[0]
      && gap >= 0 && gap <= SLIPSTREAM.rangeMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
    this.player.updateSlipstream(aligned && player.x < rival.x, seconds);
    boss.updateSlipstream(aligned && rival.x < player.x, seconds);
  }

  private drawSlipstream(boss: TrafficCar | undefined, seconds: number): void {
    const air = this.airflow ??= this.add.graphics().setDepth(1);
    air.clear();
    const player = this.player.body;
    const rival = boss?.body;
    let source: Phaser.GameObjects.Image | undefined;
    if (rival) {
      const gap = Math.abs(player.x - rival.x) - (player.displayWidth + rival.displayWidth) / 2;
      const leader = player.x > rival.x ? player : rival;
      if (gap > 0 && gap <= SLIPSTREAM.rangeMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE
        && Math.abs(player.y - rival.y) < leader.displayHeight / 2) source = leader;
    }

    // При обгоне старый след растворяется за прежним лидером.
    this.wakeSource ??= source;
    const visible = source && this.wakeSource === source;
    this.wakeOpacity = Phaser.Math.Clamp(this.wakeOpacity
      + (visible ? seconds / WAKE_DUST.fadeIn : -seconds / WAKE_DUST.fadeOut), 0, 1);
    if (this.wakeOpacity === 0) this.wakeSource = undefined;
    const leader = this.wakeSource;
    if (leader) {
      const rearX = leader.x - leader.displayWidth / 2;
      const opacity = this.wakeOpacity ** 2 * (3 - 2 * this.wakeOpacity);
      for (const dot of wakeDots) {
        const age = (this.tripSeconds * dot.cycles + dot.offset) % 1;
        const x = rearX - age * WAKE_DUST.length;
        const y = leader.y + dot.spread * leader.displayHeight * (0.32 + age * 0.4);
        const alpha = opacity * Math.min(1, age * 8) * (1 - age) * 0.65;
        air.fillStyle(WAKE_DUST.color, alpha).fillRect(x, y, dot.size, dot.size);
      }
    }
    if (!boss || !rival || (!this.player.slipstream && !boss.slipstream)) return;
    for (const side of [-1, 1]) {
      for (const body of [player, rival]) {
        const strength = body === player ? this.player.slipstream : boss.slipstream;
        if (!strength) continue;
        for (let i = 0; i < 3; i++) {
          const phase = (this.tripSeconds * 3 + i / 3) % 1;
          const x = body.x + (0.5 - phase) * body.displayWidth;
          const y = body.y + side * (body.displayHeight / 2 + 3 + i * 4);
          air.lineStyle(2, 0x97eaff, strength * (1 - phase) * 0.8).lineBetween(x, y, x - 28, y);
        }
      }
    }
  }

  private updateBossApproach(seconds: number): boolean {
    if (this.bossApproach) {
      if (this.player.isEngineBroken) {
        this.endBossApproach(false);
        return false;
      }
      const { car, besideSeconds } = this.bossApproach;
      if (besideSeconds >= BOSS_APPROACH.previewSeconds) return true;
      const gap = Math.abs(getCarFrontX(this.getPlayerTrafficState()) - getCarFrontX(car.state));
      this.bossApproach.besideSeconds = gap <= BOSS_APPROACH.arrivalGap
        ? Math.min(BOSS_APPROACH.previewSeconds, besideSeconds + seconds) : 0;
      return true;
    }

    while (BOSS_ENCOUNTERS[this.nextBossIndex]
      && playerProgress.ownedCars[BOSS_ENCOUNTERS[this.nextBossIndex].skin] !== undefined) this.nextBossIndex++;
    const boss = BOSS_ENCOUNTERS[this.nextBossIndex];
    if (!boss || this.player.isEngineBroken
      || this.workshopDeparture !== 'driving' || this.tripStartElapsed !== null
      || this.bossExit || this.race || this.laneTutorial || this.challengeTutorial) return false;
    if (this.tripDistanceMeters < this.bossTargetMeters || this.timeAttackIntro
      || this.timedMission || this.destructionMission || this.missionResult) return false;
    if (this.player.currentSpeed <= 0 || this.laneChange.isActive) return true;

    const player = this.getPlayerTrafficState();
    const cameraLeft = this.cameras.main.scrollX;
    const rightEdge = Math.max(cameraLeft + this.viewWidth, player.x + BOSS_APPROACH.clearAhead);
    // Дожидаемся, пока весь видимый участок освободится, включая машины позади игрока.
    if (this.traffic.some(car => car.body.x + car.body.displayWidth / 2 >= cameraLeft
      && car.body.x - car.body.displayWidth / 2 <= rightEdge)) return true;

    // Ответ на приглашение можно отложить: машины за экраном не должны догнать пару.
    for (const car of this.traffic) car.destroy();
    this.traffic = [];
    this.challenge = null;
    this.opponentReturn = null;
    const size = getCarSize(this, boss.skin);
    const x = Math.min(cameraLeft, player.x - player.length / 2) - BOSS_APPROACH.spawnMargin - size.width / 2;
    const lane = this.laneChange.lane > 0 ? this.laneChange.lane - 1 : 1;
    const car = new TrafficCar(this, cameraLeft, this.viewWidth, lane, { sprite: boss.profile, skin: boss.skin, x });
    car.setEncounterSpeed(player.speedX);
    this.traffic.push(car);
    this.bossApproach = { boss, car, besideSeconds: 0 };
    this.movementAudio?.play('bossArrival');
    return true;
  }

  private retryDistance(boss: BossEncounter): number {
    return boss.skin === BOSS_ENCOUNTERS[0].skin ? BOSS_RACE.firstRetryMeters : BOSS_RACE.retryMeters;
  }

  private endBossApproach(accept: boolean): void {
    const encounter = this.bossApproach;
    if (!encounter) return;
    this.bossApproach = null;
    // Если игрок прервёт начатую гонку выходом в гараж, сохранится дистанция реванша.
    playerProgress.bossMetersLeft = this.retryDistance(encounter.boss);
    if (!accept) this.bossTargetMeters = this.tripDistanceMeters + playerProgress.bossMetersLeft;
    const progress = encounter.besideSeconds / BOSS_APPROACH.previewSeconds;
    if (progress > 0) {
      this.bossExit = {
        remaining: BOSS_APPROACH.exitSeconds,
        startZoom: this.cameraZoom,
        slowdown: (1 - BOSS_APPROACH.timeScale) * progress ** 2 * (3 - 2 * progress),
      };
    }
    encounter.car.endEncounterDrive();
    if (accept) {
      this.bossTargetMeters = Infinity;
      this.bossRace = encounter.boss;
      encounter.car.aggressiveBoss = encounter.boss.skin !== BOSS_ENCOUNTERS[0].skin;
      const bossMaximumKmh = Phaser.Math.Between(...encounter.boss.speedRange);
      this.race = new OpenWorldRace(encounter.car, [], bossMaximumKmh, encounter.boss.accelerationMultiplier, encounter.boss.raceSeconds);
      this.movementAudio?.play('raceStart');
      this.isTutorialRace = false;
    }
  }

  private updateCashCoins(seconds: number, playerBefore: TrafficPlayerState): void {
    if (this.tripStartElapsed !== null || this.player.isEngineBroken) return;
    const config = CASH_COINS;
    const cameraLeft = this.cameras.main.scrollX;
    const countBefore = this.cashCoins.length;
    const playerAfter = this.getPlayerTrafficState();
    this.cashCoins = this.cashCoins.filter(coin => {
      if (getMissionCoinPickupTime(playerBefore, playerAfter, coin, config.radius) !== null) {
        playerProgress.money += config.valueDollars;
        this.movementAudio?.playCoin(this.time.now);
        return false;
      }
      return coin.x + config.radius >= cameraLeft;
    });

    if (this.player.currentSpeed > 0) {
      this.cashCoinSpawnRemaining = Math.max(0, this.cashCoinSpawnRemaining - seconds);
      if (this.cashCoinSpawnRemaining === 0) {
        const x = cameraLeft + this.viewWidth + MISSION_COINS.screenMargin + config.radius;
        const roadTop = (GAME_VIEW_HEIGHT - ROAD_LANE_COUNT * LANE_SPACING) / 2;
        const lane = Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
        const y = roadTop + (lane + 0.5) * LANE_SPACING;
        // Не накладываем цепочки друг на друга, если машина едет очень медленно.
        if (this.cashCoins.some(coin => coin.y === y && coin.x >= x - config.spacing)) {
          this.cashCoinSpawnRemaining = MISSION_COINS.retrySeconds;
        } else {
          const count = Phaser.Math.Between(config.minCount, config.maxCount);
          for (let index = 0; index < count; index++) this.cashCoins.push({ x: x + index * config.spacing, y });
          this.cashCoinSpawnRemaining = Phaser.Math.FloatBetween(config.spawnMinSeconds, config.spawnMaxSeconds);
          this.drawCashCoins();
          return;
        }
      }
    }
    if (this.cashCoins.length !== countBefore) this.drawCashCoins();
  }

  private drawCashCoins(): void {
    const { radius, depth } = CASH_COINS;
    const graphics = this.cashCoinGraphics ??= this.add.graphics().setDepth(depth);
    graphics.clear();
    for (const { x, y } of this.cashCoins) {
      graphics.fillStyle(0x98621e).fillCircle(x, y, radius);
      graphics.fillStyle(0xffcc48).fillCircle(x, y - 1, radius - 1);
      graphics.fillStyle(0xffec9c).fillCircle(x - 2, y - 3, 2);
    }
  }

  private updateMissionCoins(seconds: number, playerBefore: TrafficPlayerState,
    bossBefore?: { car: TrafficCar; state: TrafficPlayerState }): void {
    if (this.workshopDeparture !== 'driving' || this.tripStartElapsed !== null
      || this.launchTutorial !== 'done') return;
    this.coinNoticeRemaining = Math.max(0, this.coinNoticeRemaining - seconds);
    if (this.coinGlow || this.repairGlow || this.shotGlow) {
      this.coinGlowElapsed += seconds;
      const alpha = 0.75 + 0.25 * Math.sin(this.coinGlowElapsed * SPEED_BUFF.pulseHz * Math.PI * 2);
      this.coinGlow?.setAlpha(alpha);
      this.repairGlow?.setAlpha(alpha);
      this.shotGlow?.setAlpha(alpha);
    }
    this.updateCoinFlashes(seconds);
    const firstBossWon = playerProgress.ownedCars['boss-rustlab'] !== undefined;
    const secondBossWon = playerProgress.ownedCars['boss-5'] !== undefined;
    const racingBoss = this.race?.phase === 'racing' ? this.bossRace?.skin : undefined;
    this.updateBuffCoin(seconds, playerBefore, bossBefore, false, firstBossWon || racingBoss === 'boss-rustlab');
    this.updateBuffCoin(seconds, playerBefore, bossBefore, true, secondBossWon || racingBoss === 'boss-5');
    const fireAvailable = this.hasManualFire;
    if (!fireAvailable && !this.ramming) this.manualCharges = this.manualShotsPending = 0;
    this.updateBuffCoin(seconds, playerBefore, undefined, 'shot', fireAvailable);
    if (this.destructionMission) {
      this.destructionMission.remainingSeconds -= seconds;
      if (this.destructionMission.remainingSeconds <= 1e-9 || this.player.isEngineBroken) this.finishDestruction();
      return;
    }
    const canSpawnDestruction = playerProgress.ownedCars[SHOT_COIN_UNLOCK_CAR] !== undefined;
    if ((!firstBossWon && !secondBossWon && !canSpawnDestruction) || this.timeAttackIntro || this.isBossCinematicActive) return;
    if (this.laneTutorial || this.challengeTutorial || this.crashTutorial || this.race) return;
    const beforeFront = getCarFrontX(playerBefore);
    const afterFront = getCarFrontX(this.getPlayerTrafficState());
    if (this.timedMission) {
      this.updateTimedMission(seconds, beforeFront, afterFront);
      return;
    }
    if (this.player.isEngineBroken) return;
    if (this.missionCoin) {
      const coin = this.missionCoin;
      const pickupTime = getMissionCoinPickupTime(playerBefore, this.getPlayerTrafficState(), coin.image,
        coin.diameter * MISSION_COINS.pickupRadiusRatio);
      if (pickupTime !== null) {
        this.playCoinPickup(coin);
        this.beginTimeAttackIntro(coin.type === DESTRUCTION_COIN ? 'shoot' : coin.type === RAM_COIN ? 'ram' : 'sprint');
      } else if (coin.image.x + coin.diameter / 2 >= this.cameras.main.scrollX) {
        return;
      } else {
        coin.image.destroy();
      }
      this.missionCoin = null;
      this.coinSpawnRemaining = Phaser.Math.FloatBetween(MISSION_COINS.spawnMinSeconds, MISSION_COINS.spawnMaxSeconds);
      return;
    }
    if (this.player.currentSpeed <= 0) return;
    this.coinSpawnRemaining = Math.max(0, this.coinSpawnRemaining - seconds);
    if (this.coinSpawnRemaining > 0) return;
    this.coinSpawnRemaining = MISSION_COINS.retrySeconds;
    const available = [];
    if (firstBossWon) available.push(MISSIONS.sprint.coin);
    if (secondBossWon) available.push(MISSIONS.ram.coin);
    if (canSpawnDestruction) available.push(MISSIONS.shoot.coin);
    const index = this.nextMission % available.length;
    this.missionCoin = this.spawnRoadCoin(available[index], MISSION_COINS.diameter);
    if (this.missionCoin) this.nextMission = index + 1;
  }

  private updateCoinFlashes(seconds: number): void {
    this.coinFlashes = this.coinFlashes.filter(flash => {
      flash.elapsed += seconds;
      const progress = Math.min(1, flash.elapsed / MISSION_COINS.flashSeconds);
      const size = flash.diameter * (1 + progress * MISSION_COINS.flashGrowth);
      flash.image.setDisplaySize(size, size).setAlpha(1 - progress);
      if (progress === 1) flash.image.destroy();
      return progress < 1;
    });
  }

  private beginTimeAttackIntro(kind: MissionKind): void {
    this.timeAttackIntro = { elapsed: 0, baseZoom: this.cameraZoom, kind };
    this.movementAudio?.play('challengeStart');
    if (kind === 'ram') {
      this.manualCharges = Math.min(SHOT.capacity, this.manualCharges + this.manualShotsPending);
      this.manualShotsPending = 0;
    }
    this.coinNoticeRemaining = 0;
    this.cameras.main.shakeEffect.reset();
    this.startText?.setText(MISSIONS[kind].title).setAlpha(0).setVisible(true);
    this.missionGoal?.setText(MISSIONS[kind].goal).setAlpha(0).setVisible(true);
  }

  private updateTimeAttackIntro(seconds: number, shiftUp: boolean, shiftDown: boolean): void {
    const intro = this.timeAttackIntro;
    if (!intro) return;
    const { durationSeconds, minimumTimeScale } = TIME_ATTACK_INTRO;
    // Интеграл замедления даёт симуляции одинаковое время при любой частоте кадров.
    const worldTime = (elapsed: number): number => {
      const t = elapsed / durationSeconds;
      return elapsed - (1 - minimumTimeScale) * durationSeconds
        * (t / 2 - Math.sin(2 * Math.PI * t) / (4 * Math.PI));
    };
    const elapsed = Math.min(durationSeconds, intro.elapsed + seconds);
    const worldSeconds = worldTime(elapsed) - worldTime(intro.elapsed);
    intro.elapsed = elapsed;
    this.cameraZoom = intro.baseZoom;
    let remaining = worldSeconds;
    do {
      const step = Math.min(remaining, this.nextBoostExpiry);
      this.stepWorld(step, shiftUp, shiftDown);
      remaining -= step;
      shiftUp = shiftDown = false;
    } while (remaining > 0);
    intro.baseZoom = this.cameraZoom;

    const finished = elapsed === durationSeconds;
    const intensity = finished ? 0 : Math.sin(Math.PI * elapsed / durationSeconds) ** 2;
    this.applyMissionZoom(intro.baseZoom, intensity);
    this.startText?.setAlpha(Math.min(1, intensity * 3)).setVisible(!finished);
    this.missionGoal?.setAlpha(Math.min(1, intensity * 3)).setVisible(!finished);
    if (finished) {
      this.timeAttackIntro = null;
      if (this.player.isEngineBroken) {
        this.showMissionResult(intro.kind, 0, 0);
        return;
      }
      if (intro.kind !== 'sprint') {
        this.destructionMission = { kind: intro.kind, destroyed: 0, remainingSeconds: CHALLENGES.durationSeconds };
        if (intro.kind === 'ram') this.player.collectRepair(true);
        else this.manualCharges = SHOT.capacity;
        return;
      }
      const finishX = getCarFrontX(this.getPlayerTrafficState())
        + CHALLENGES.sprintMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
      this.timedMission = { finishX, elapsed: 0 };
      this.createMissionFinishLine(finishX);
    }
  }

  private bossScreenSide(pose: TrafficPlayerState): -1 | 0 | 1 {
    const radians = pose.angle * Math.PI / 180;
    const halfWidth = (Math.abs(Math.cos(radians)) * pose.length + Math.abs(Math.sin(radians)) * pose.width) / 2;
    const left = this.cameras.main.scrollX;
    if (pose.x - halfWidth > left + this.viewWidth) return 1;
    return pose.x + halfWidth < left ? -1 : 0;
  }

  private emitShot(): void {
    const pose = this.getPlayerTrafficState();
    this.shots.push(this.createShotShape(getCarFrontX(pose), pose.y));
    this.movementAudio?.play('shotFire');
  }

  private createShotShape(x: number, y: number): Phaser.GameObjects.Polygon {
    return this.add.polygon(x, y,
      [0, 0, 7.5, 0, 12, 1.875, 7.5, 3.75, 1.05, 3.75, 3.3, 2.25, 0, 2.25, 3.3, 1.05], 0xffe6ff)
      .setStrokeStyle(0.5, SHOT.color).setDepth(this.player.body.depth + 1);
  }

  private updateBossShots(seconds: number, playerBefore: TrafficPlayerState): void {
    const boss = this.bossRace?.skin === BOSS_FIRE.car && this.race?.phase === 'racing'
      ? this.race.opponent : null;
    if (!boss || this.player.isEngineBroken) {
      this.clearBossShots();
      return;
    }
    const player = this.getPlayerTrafficState();
    const pose = boss.state;
    const movingShots = this.bossShots.length;
    const wasWarning = this.bossShotWarning !== undefined;
    this.bossShotTimer -= seconds;
    if (wasWarning) {
      this.bossShotWarning?.setPosition(pose.x, pose.y - pose.width / 2 - 14);
      if (this.bossShotTimer <= 0) {
        this.bossShotWarning?.destroy();
        this.bossShotWarning = undefined;
        this.bossShots.push(this.createShotShape(2 * pose.x - getCarFrontX(pose), pose.y).setAngle(180));
        this.movementAudio?.play('shotFire');
        this.bossShotTimer += BOSS_FIRE.interval - BOSS_FIRE.warning;
      }
    } else if (this.bossShotTimer <= 0) {
      if (getCarFrontX(player) < 2 * pose.x - getCarFrontX(pose)
        && player.occupiedLanes.some(lane => pose.occupiedLanes.includes(lane))
        && this.bossScreenSide(pose) === 0 && Math.random() < BOSS_FIRE.chance) {
        this.bossShotTimer = BOSS_FIRE.warning;
        this.movementAudio?.play('bossWarning');
        this.bossShotWarning = this.createShotShape(pose.x, pose.y - pose.width / 2 - 14)
          .setScale(2).setAngle(180).setFillStyle(SHOT.color);
      } else {
        this.bossShotTimer += BOSS_FIRE.interval;
      }
    }

    for (let i = movingShots - 1; i >= 0; i--) {
      const shot = this.bossShots[i];
      const start = { x: shot.x, y: shot.y, width: SHOT.width, length: SHOT.length, angle: 0 };
      shot.x -= SHOT.speed * seconds;
      const hit = !areCarsSeparated(start, playerBefore, 0)
        || sweepContact(start, { ...start, x: shot.x }, playerBefore, player);
      if (hit && !this.player.isEngineBroken) {
        this.movementAudio?.play('shotHit');
        this.player.applyCollisionDamage(BOSS_FIRE.damage);
        this.player.slowFromSideContact(this.player.currentSpeed * SHOT_HIT.speedLossRatio);
        this.startCollisionShake(this.player.body, {
          seconds: SHOT_HIT.seconds, amplitude: SHOT_HIT.amplitude * BOSS_FIRE.shakeRatio,
        });
      }
      if (!hit && shot.x >= this.cameras.main.scrollX) continue;
      shot.destroy();
      this.bossShots.splice(i, 1);
    }
  }

  private clearBossShots(): void {
    this.bossShotWarning?.destroy();
    this.bossShotWarning = undefined;
    this.bossShots.forEach(shot => shot.destroy());
    this.bossShots.length = 0;
    this.bossShotTimer = BOSS_FIRE.interval;
  }

  private updateShots(seconds: number, cars: { car: TrafficCar; body: Phaser.GameObjects.Image; state: TrafficPlayerState }[]): void {
    if (seconds <= 0) return;
    if (this.player.isEngineBroken) this.manualShotsPending = 0;
    if (this.manualShotsPending && !this.laneChange.isActive) {
      this.emitShot();
      this.manualShotsPending--;
    }
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const shot = this.shots[i];
      const start = { x: shot.x, y: shot.y, width: SHOT.width, length: SHOT.length, angle: 0 };
      shot.x += SHOT.speed * seconds;
      const end = { ...start, x: shot.x };
      let first: TrafficCar | undefined;
      let hitTime = Infinity;
      for (const { car, body, state } of cars) {
        if (car.airborne || body !== car.body) continue;
        const time = areCarsSeparated(start, state, 0) ? sweepContact(start, end, state, car.state)?.time : 0;
        if (time !== undefined && time < hitTime
          && start.x + (end.x - start.x) * time <= this.cameras.main.scrollX + this.viewWidth) {
          first = car;
          hitTime = time;
        }
      }
      if (!first && shot.x < this.cameras.main.scrollX + this.viewWidth) continue;
      this.shots.splice(i, 1);
      if (first && first.occupiedLanes.length > 1) {
        this.movementAudio?.play('shotHit');
        shot.x = start.x + (end.x - start.x) * hitTime;
        this.tweens.add({ targets: shot, x: shot.x - 18, y: shot.y - 20, angle: -40, alpha: 0,
          duration: 130, onComplete: () => shot.destroy() });
      } else {
        if (first && this.bossRace && this.race?.opponent === first) {
          if (this.race.phase === 'racing') {
            this.movementAudio?.play('shotHit');
            first.slowFromSideContact(first.state.speedX / OPEN_WORLD_MOVEMENT_SCALE * SHOT_HIT.speedLossRatio);
            this.startCollisionShake(first.body, SHOT_HIT);
            this.race.damageOpponent(SHOT.damage);
          }
        } else if (first && first !== this.bossApproach?.car) {
          if (this.destructionMission?.kind === 'shoot' && first.isCivilian && !first.isStoppingAfterCrash) {
            this.destructionMission.destroyed++;
          }
          first.launchWreck();
          this.movementAudio?.play(first.airborne ? 'wreckExplosion' : 'shotHit');
        }
        shot.destroy();
      }
    }
  }

  private updateBuffCoin(seconds: number, playerBefore: TrafficPlayerState,
    bossBefore?: { car: TrafficCar; state: TrafficPlayerState }, repair: boolean | 'shot' = false, available = true): void {
    const coinKey = repair === 'shot' ? 'shotCoin' : repair ? 'repairCoin' : 'buffCoin';
    const timer = repair === 'shot' ? 'shotSpawnRemaining' : repair ? 'repairSpawnRemaining' : 'buffSpawnRemaining';
    const glow = repair === 'shot' ? 'shotGlow' : repair ? 'repairGlow' : 'coinGlow';
    const interval = repair ? REPAIR_BUFF.intervalMultiplier : 1;
    const color = repair === 'shot' ? SHOT.color : repair ? REPAIR_BUFF.color : SPEED_BUFF.color;
    if (!available) {
      this[coinKey]?.image.destroy();
      this[coinKey] = null;
      this[glow]?.destroy();
      this[glow] = undefined;
      this[timer] = SPEED_BUFF.firstSpawnSeconds * interval;
      return;
    }
    if (this[coinKey]) {
      const coin = this[coinKey];
      const radius = coin.diameter * MISSION_COINS.pickupRadiusRatio;
      const playerTime = this.player.isEngineBroken ? null
        : getMissionCoinPickupTime(playerBefore, this.getPlayerTrafficState(), coin.image, radius);
      const after = this.race?.phase === 'racing' ? bossBefore?.car.state : undefined;
      let bossTime = bossBefore && after ? getMissionCoinPickupTime(bossBefore.state, after, coin.image, radius) : null;
      if (bossTime !== null && bossBefore && after) {
        const before = bossBefore.state;
        if (this.bossScreenSide({ ...before, x: before.x + (after.x - before.x) * bossTime,
          angle: before.angle + (after.angle - before.angle) * bossTime }) !== 0) bossTime = null;
      }
      if (playerTime !== null || bossTime !== null) {
        const bossFirst = bossBefore && bossTime !== null && (playerTime === null || bossTime < playerTime);
        if (repair === 'shot') {
          if (this.manualCharges < SHOT.capacity) this.movementAudio?.play('ammoPickup');
          this.manualCharges = SHOT.capacity;
          coin.image.destroy();
          if (this.race?.phase === 'racing' && this.bossRace?.skin === SHOT_COIN_UNLOCK_CAR && claimFireHint()) {
            this.showResult(new MissionResult(this, { kind: 'fireHint', texture: SHOT_COIN.texture }, false, !!this.mobile));
          }
        } else if (repair) {
          if (bossFirst && this.race) this.race.opponentHealth = Math.min(100, this.race.opponentHealth + REPAIR_BUFF.health);
          else this.player.collectRepair();
          coin.image.destroy();
        } else if (bossFirst) {
          bossBefore.car.collectBossBuff();
          this.playCoinPickup(coin, `${this.bossRace?.name ?? 'Соперник'} подобрал буст`);
        } else {
          this.player.setSpeedBuff(true);
          this.movementAudio?.play('greenBoost');
          this.speedBuffRemaining = SPEED_BUFF.durationSeconds;
          this.playCoinPickup(coin);
        }
      } else if (coin.image.x + coin.diameter / 2 >= this.cameras.main.scrollX) {
        return;
      } else {
        coin.image.destroy();
      }
      this[coinKey] = null;
      this[glow]?.destroy();
      this[glow] = undefined;
      this[timer] = Phaser.Math.FloatBetween(SPEED_BUFF.spawnMinSeconds, SPEED_BUFF.spawnMaxSeconds) * interval;
      return;
    }
    if (this.player.isEngineBroken || this.player.currentSpeed <= 0) return;
    const boosted = repair === 'shot' && this.destructionMission?.kind === 'shoot'
      || repair === true && this.destructionMission?.kind === 'ram';
    const spawnRate = boosted ? CHALLENGES.pickupRate : 1;
    this[timer] = Math.max(0, this[timer] - seconds * spawnRate);
    if (this[timer] > 0) return;
    this[timer] = MISSION_COINS.retrySeconds;
    const diameter = MISSION_COINS.diameter * SPEED_BUFF.coinSizeRatio;
    const warningX = getCarFrontX(this.getPlayerTrafficState())
      + SPEED_BUFF.warningDistanceMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
    this[coinKey] = this.spawnRoadCoin(repair === 'shot' ? SHOT_COIN : repair ? REPAIR_COIN : SPEED_BUFF_COIN, diameter, warningX);
    if (!this[coinKey]) return;
    const { image } = this[coinKey];
    image.setTint(color);
    this.coinGlowElapsed = 0;
    this[glow] = this.add.graphics().setPosition(image.x, image.y).setDepth(MISSION_COINS.depth - 1);
    for (let layer = 0; layer < SPEED_BUFF.glowLayers; layer++) {
      this[glow].fillStyle(color, 0.12).fillCircle(0, 0, diameter * (0.9 - layer * 0.15));
    }
  }

  private playCoinPickup(coin: RoadCoin, message = coin.type.message): void {
    this.coinNotice = message;
    this.coinNoticeRemaining = MISSION_COINS.noticeSeconds;
    this.coinFlashes.push({
      image: coin.image.setTint(MISSION_COINS.flashColor).setTintMode(Phaser.TintModes.FILL)
        .setDepth(MISSION_COINS.flashDepth), diameter: coin.diameter, elapsed: 0,
    });
  }

  private spawnRoadCoin(type: RoadCoin['type'], diameter: number, minimumX = -Infinity): RoadCoin | null {
    const x = Math.max(minimumX, this.cameras.main.scrollX + this.viewWidth + MISSION_COINS.screenMargin + diameter / 2);
    const firstLane = Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
    const lane = Array.from({ length: ROAD_LANE_COUNT }, (_, index) => (firstLane + index) % ROAD_LANE_COUNT)
      .find(candidate => this.traffic.every(car => !car.state.occupiedLanes.includes(candidate)
        || Math.abs(car.body.x - x) > car.body.displayWidth / 2 + diameter / 2 + MISSION_COINS.trafficClearance)
        && [this.missionCoin, this.buffCoin, this.repairCoin, this.shotCoin].every(coin => !coin || coin.lane !== candidate
          || Math.abs(coin.image.x - x) > (coin.diameter + diameter) / 2 + MISSION_COINS.coinClearance));
    if (lane === undefined) return null;
    const y = GAME_VIEW_HEIGHT / 2 + (lane - (ROAD_LANE_COUNT - 1) / 2) * LANE_SPACING;
    const image = this.add.image(x, y, type.texture)
      .setDisplaySize(diameter, diameter).setDepth(MISSION_COINS.depth);
    return { image, lane, diameter, type };
  }

  private applyMissionZoom(baseZoom: number, intensity: number): void {
    const camera = this.cameras.main;
    const screenX = (this.player.body.x - camera.scrollX) * baseZoom;
    const centerY = camera.scrollY + GAME_VIEW_HEIGHT / (2 * baseZoom);
    this.cameraZoom = baseZoom * (1 + TIME_ATTACK_INTRO.zoomIncrease * intensity);
    camera.setZoom(GAME_RENDER_SCALE * this.cameraZoom);
    camera.scrollX = this.player.body.x - screenX / this.cameraZoom;
    camera.scrollY = centerY - GAME_VIEW_HEIGHT / (2 * this.cameraZoom);
    this.hud?.setScale(1 / this.cameraZoom);
  }

  private showMissionResult(kind: MissionKind, score: number, reward: number): void {
    playerProgress.money += reward;
    const mission = MISSIONS[kind];
    this.showResult(new MissionResult(this, { kind, title: mission.title, texture: mission.coin.texture, score, reward },
      this.player.isEngineBroken, !!this.mobile));
  }

  private showResult(panel: MissionResult): void {
    this.slowMotionActive = false;
    this.crushPauseSeconds = 0;
    panel.root.setDepth(PAUSE_OVERLAY_DEPTH).setAlpha(0);
    this.missionResult = { panel, phase: 'slowing', progress: 0, pressed: false };
    this.hud?.setVisible(false);
    this.updateControls();
  }

  private updateMissionResult(seconds: number): void {
    const result = this.missionResult!;
    const { panel, phase, progress } = result;
    if (phase === 'paused') {
      if (result.pressed) {
        result.pressed = false;
        if (!panel.confirm()) return;
        this.tweens.resumeAll();
        if (this.player.isEngineBroken) {
          this.scene.start('MenuScene', { tripStartMoney: this.tripStartMoney });
          return;
        }
        if (!panel.isHint && this.bossRace) {
          this.bossRace = null;
          this.race = null;
        }
        result.phase = 'resuming';
      } else panel.update(seconds, this.movementAudio);
      return;
    }

    const duration = panel.isHint ? HINT_TRANSITION_SECONDS : CHALLENGES.transitionSeconds;
    const direction = phase === 'slowing' ? 1 : -1;
    const next = progress + direction * seconds / duration;
    const t = next < 1e-9 ? 0 : next > 1 - 1e-9 ? 1 : next;
    result.progress = t;
    // Интеграл скорости 1 - smoothstep(t) для движения при любом FPS.
    const travel = (v: number) => v - v ** 3 + v ** 4 / 2;
    const worldSeconds = duration * Math.abs(travel(t) - travel(progress));
    if (worldSeconds > 0) this.stepWorld(worldSeconds, false, false);
    const strength = t * t * (3 - 2 * t);
    const baseZoom = this.cameraZoom;
    this.applyMissionZoom(baseZoom, strength);
    panel.root.setScale(1 / this.cameraZoom).setAlpha(strength);
    this.cameraZoom = baseZoom;
    if (t === 1 && direction === 1) {
      result.phase = 'paused';
      this.cameras.main.shakeEffect.reset();
      this.tweens.pauseAll();
    } else if (t === 0 && direction === -1) {
      panel.root.destroy();
      this.missionResult = undefined;
      this.hud?.setVisible(true);
      this.updateControls();
    }
    this.updateView(worldSeconds);
  }

  private finishDestruction(): void {
    const mission = this.destructionMission;
    if (!mission) return;
    this.destructionMission = null;
    if (mission.kind === 'ram') {
      for (const car of this.traffic) car.resetRamDamage();
    }
    const rate = mission.kind === 'ram' ? CHALLENGES.ramReward : CHALLENGES.shotReward;
    this.showMissionResult(mission.kind, mission.destroyed, rate * mission.destroyed);
  }

  private updateTimedMission(seconds: number, beforeFront: number, afterFront: number): void {
    const mission = this.timedMission;
    if (!mission) return;
    if (this.player.isEngineBroken) {
      this.timedMission = null;
      this.clearMissionFinishLine();
      this.showMissionResult('sprint', 0, 0);
      return;
    }
    if (afterFront < mission.finishX - 1e-6) {
      mission.elapsed += seconds;
      return;
    }
    // Учитываем только часть последнего кадра до пересечения линии бампером.
    const fraction = afterFront > beforeFront
      ? Phaser.Math.Clamp((mission.finishX - beforeFront) / (afterFront - beforeFront), 0, 1) : 0;
    const elapsed = mission.elapsed + seconds * fraction;
    this.timedMission = null;
    const reward = elapsed > 0 ? Math.round(CHALLENGES.sprintRewardFactor / elapsed) : 0;
    this.showMissionResult('sprint', elapsed, reward);
  }

  private createMissionFinishLine(x: number): void {
    this.clearMissionFinishLine();
    const settings = MISSION_FINISH_LINE;
    const height = ROAD_LANE_COUNT * LANE_SPACING;
    const width = settings.cellSize * settings.columns;
    const graphics = this.add.graphics().setPosition(x, (GAME_VIEW_HEIGHT - height) / 2)
      .setDepth(settings.depth).setVisible(false);
    for (let row = 0; row * settings.cellSize < height; row++) {
      for (let column = 0; column < settings.columns; column++) {
        graphics.fillStyle((row + column) % 2 === 0 ? settings.lightColor : settings.darkColor)
          .fillRect(column * settings.cellSize - width / 2, row * settings.cellSize, settings.cellSize,
            Math.min(settings.cellSize, height - row * settings.cellSize));
      }
    }
    this.missionFinishLine = graphics;
  }

  private updateSpeedBuff(seconds: number): void {
    this.speedBuffRemaining = this.player.isEngineBroken ? 0 : Math.max(0, this.speedBuffRemaining - seconds);
    if (this.speedBuffRemaining === 0) this.player.setSpeedBuff(false);
  }

  private clearMissionFinishLine(): void {
    this.missionFinishLine?.destroy();
    this.missionFinishLine = undefined;
  }

  private clearMissionCoins(): void {
    this.clearBossShots();
    this.destructionMission = null;
    this.nextMission = 0;
    this.missionResult?.panel.root.destroy();
    this.missionResult = undefined;
    this.cashCoins = [];
    this.cashCoinGraphics?.destroy();
    this.cashCoinGraphics = undefined;
    this.cashCoinSpawnRemaining = Phaser.Math.FloatBetween(CASH_COINS.spawnMinSeconds, CASH_COINS.spawnMaxSeconds);
    this.missionCoin?.image.destroy();
    this.crushPauseSeconds = 0;
    this.shotCoin?.image.destroy();
    this.shotCoin = null;
    this.shotGlow?.destroy();
    this.shotGlow = undefined;
    this.shotSpawnRemaining = SPEED_BUFF.firstSpawnSeconds * REPAIR_BUFF.intervalMultiplier;
    this.shots.forEach(shot => shot.destroy());
    this.shots = [];
    this.manualShotsPending = 0;
    this.repairCoin?.image.destroy();
    this.repairGlow?.destroy();
    this.repairGlow = undefined;
    this.repairCoin = null;
    this.repairWarning?.setVisible(false);
    this.shotWarning?.setVisible(false);
    this.missionWarning?.setVisible(false);
    this.repairSpawnRemaining = SPEED_BUFF.firstSpawnSeconds * REPAIR_BUFF.intervalMultiplier;
    this.buffCoin?.image.destroy();
    this.coinFlashes.forEach(flash => flash.image.destroy());
    this.coinFlashes = [];
    this.missionCoin = this.buffCoin = null;
    this.coinSpawnRemaining = MISSION_COINS.firstSpawnSeconds;
    this.buffSpawnRemaining = SPEED_BUFF.firstSpawnSeconds;
    this.buffWarning?.setVisible(false);
    this.coinNotice = '';
    this.coinNoticeRemaining = 0;
    this.timedMission = null;
    this.speedBuffRemaining = 0;
    this.timeAttackIntro = null;
    this.startText?.setVisible(false);
    this.player?.setSpeedBuff(false);
    this.coinGlow?.destroy();
    this.coinGlow = undefined;
    this.coinGlowElapsed = 0;
    this.clearMissionFinishLine();
  }

  private updateWorkshopDeparture(seconds: number): number {
    const settings = WORKSHOP_DEPARTURE;
    if (this.workshopDeparture === 'waiting') {
      if (!this.held('up') || this.player.isEngineBroken) {
        this.player.updateWaiting(seconds, false);
        this.updateCamera(seconds);
        return 0;
      }
      this.workshopDeparture = 'exiting';
      this.movementAudio?.startMusic(this);
      this.player.setBoost(settings.accelerationMultiplier);
      this.player.startDriving(0);
      this.departureFollow = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
      this.workshopTargetY = (GAME_VIEW_HEIGHT - LANE_SPACING * (ROAD_LANE_COUNT - 1)) / 2 + settings.drift.entryOffsetY;
    }
    const roadY = (GAME_VIEW_HEIGHT - LANE_SPACING * (ROAD_LANE_COUNT - 1)) / 2;
    const speedLimit = settings.speedKmh / KMH_PER_MPS * PIXELS_PER_METER;
    let remaining = seconds;
    let finished = false;
    while (remaining > 0 && this.workshopDeparture === 'exiting') {
      const step = Math.min(remaining, settings.stepSeconds);
      const previousX = this.player.body.x;
      const onRoad = this.player.body.x - this.workshopStartX >= settings.distance;
      this.player.update(step, true, false, this.player.shouldShiftUp, false);
      this.player.limitForwardSpeed(onRoad ? speedLimit : settings.exitSpeedKmh / KMH_PER_MPS * PIXELS_PER_METER);
      // Двигатель считает разгон; перемещение выполняет модель скольжения, один раз за шаг.
      this.player.body.x = previousX;
      this.updateWorkshopDrift(step, roadY);
      this.workshopRoadProgress = Phaser.Math.Clamp(
        (this.player.body.x - this.workshopStartX - settings.distance) / settings.roadDriftDistance, 0, 1);
      remaining = Math.max(0, remaining - step);
      if (this.workshopRoadProgress === 1 && this.player.currentSpeed >= speedLimit && this.isWorkshopStable(roadY)) {
        this.player.body.y = roadY;
        this.player.body.setAngle(0);
        this.workshopVelocity = { x: this.player.currentSpeed * WORKSHOP_MOVEMENT_SCALE, y: 0 };
        this.workshopYawRate = 0;
        this.player.setBoost();
        finished = true;
        break;
      }
    }
    this.drawDriftSmoke();
    this.player.updateExhaust(seconds - remaining);
    this.updateCamera(seconds - remaining);
    if (finished) {
      this.workshopDeparture = 'driving';
      this.trafficSpawnRemaining = 0;
      this.tripStartElapsed = 0;
      this.tripStartZoom = this.cameraZoom;
      this.startText?.setAlpha(1).setVisible(true);
    }
    return remaining;
  }

  private updateWorkshopDrift(seconds: number, roadY: number): void {
    const config = WORKSHOP_DEPARTURE.drift;
    const body = this.player.body;
    const speed = this.player.currentSpeed * WORKSHOP_MOVEMENT_SCALE;
    const entering = body.x - this.workshopStartX < WORKSHOP_DEPARTURE.distance;
    const targetY = roadY + (entering ? config.entryOffsetY : 0);
    this.workshopTargetY += (targetY - this.workshopTargetY) * (1 - Math.exp(-config.targetResponse * seconds));
    const radians = Math.PI / 180;
    const heading = body.angle * radians;
    const desiredHeading = Phaser.Math.Clamp(Math.atan2(
      (this.workshopTargetY - body.y) * config.positionGain - this.workshopVelocity.y * config.velocityDamping,
      Math.max(speed, 1)
    ), -config.maxHeadingDegrees * radians, config.maxHeadingDegrees * radians);
    const steering = Phaser.Math.Clamp((desiredHeading - heading) * config.steeringGain - this.workshopYawRate * config.steeringDamping,
      -config.maxSteerDegrees * radians, config.maxSteerDegrees * radians);
    const yawTarget = Phaser.Math.Clamp(speed / config.wheelBase * Math.tan(steering),
      -config.maxYawDegreesPerSecond * radians, config.maxYawDegreesPerSecond * radians);
    this.workshopYawRate += (yawTarget - this.workshopYawRate) * (1 - Math.exp(-config.yawResponse * seconds));
    const nextHeading = heading + this.workshopYawRate * seconds;
    body.setAngle(nextHeading / radians);

    // Сцепление постепенно поворачивает вектор скорости вслед за кузовом, сохраняя инерцию.
    const recovery = Phaser.Math.Clamp((this.workshopRoadProgress - config.recoveryStart) / (1 - config.recoveryStart), 0, 1);
    const grip = config.grip + (config.recoveryGrip - config.grip) * recovery;
    const motionHeading = Math.atan2(this.workshopVelocity.y, this.workshopVelocity.x);
    const nextMotion = motionHeading + (nextHeading - motionHeading) * (1 - Math.exp(-grip * seconds));
    this.workshopVelocity = { x: Math.cos(nextMotion) * speed, y: Math.sin(nextMotion) * speed };
    body.x += this.workshopVelocity.x * seconds;
    body.y += this.workshopVelocity.y * seconds;
    const slip = Math.abs(Math.sin(nextHeading - nextMotion));
    if (this.movementAudio) this.movementAudio.drift = slip;
    this.updateDriftSmoke(seconds, slip);
    if (!this.departureShakeTriggered && body.angle < -WORKSHOP_CAMERA.counterHeadingDegrees && this.workshopVelocity.y > 0) {
      this.departureShakeTriggered = true;
      this.cameras.main.shake(WORKSHOP_CAMERA.shakeSeconds * 1000, WORKSHOP_CAMERA.shakeIntensity);
    }
  }

  private isWorkshopStable(roadY: number): boolean {
    const config = WORKSHOP_DEPARTURE.drift;
    const tolerance = config.angleToleranceDegrees * Math.PI / 180;
    return Math.abs(this.player.body.y - roadY) < config.positionTolerance
      && Math.abs(this.player.body.angle) < config.angleToleranceDegrees
      && Math.abs(Math.atan2(this.workshopVelocity.y, this.workshopVelocity.x)) < tolerance
      && Math.abs(this.workshopYawRate) < tolerance;
  }

  private updateDriftSmoke(seconds: number, drift = 0): void {
    const settings = WORKSHOP_DEPARTURE.smoke;
    for (const puff of this.driftPuffs) puff.age += seconds;
    this.driftPuffs = this.driftPuffs.filter(puff => puff.age < settings.lifetime);
    if (drift < settings.minDrift) {
      this.driftSmokeElapsed = 0;
      return;
    }
    this.driftSmokeElapsed += seconds;
    while (this.driftSmokeElapsed >= settings.emitEverySeconds) {
      this.driftSmokeElapsed -= settings.emitEverySeconds;
      if (this.driftPuffs.length + 2 > settings.maxParticles) continue;
      const body = this.player.body;
      const radians = body.angle * Math.PI / 180;
      const rearX = body.displayWidth * settings.rearXRatio;
      for (const side of [-1, 1]) {
        const wheelY = body.displayHeight * settings.wheelYRatio * side;
        this.driftPuffs.push({
          x: body.x + rearX * Math.cos(radians) - wheelY * Math.sin(radians),
          y: body.y + rearX * Math.sin(radians) + wheelY * Math.cos(radians),
          age: 0,
        });
      }
    }
  }

  private drawDriftSmoke(): void {
    if (this.driftPuffs.length === 0) {
      this.driftSmoke?.clear();
      return;
    }
    const settings = WORKSHOP_DEPARTURE.smoke;
    const smoke = (this.driftSmoke ??= this.add.graphics().setDepth(this.player.body.depth - 1)).clear();
    for (const puff of this.driftPuffs) {
      const radius = settings.startRadius + puff.age * settings.growthPerSecond;
      const alpha = settings.alpha * (1 - puff.age / settings.lifetime) / settings.softLayers;
      for (let layer = settings.softLayers; layer > 0; layer--) {
        smoke.fillStyle(settings.color, alpha).fillCircle(
          puff.x - puff.age * settings.driftBackSpeed, puff.y, radius * layer / settings.softLayers
        );
      }
    }
  }

  private clearDriftSmoke(): void {
    this.driftSmoke?.destroy();
    this.driftSmoke = undefined;
    this.driftSmokeElapsed = 0;
    this.driftPuffs = [];
  }

  private updateLaunchTutorial(seconds: number, shiftUp: boolean): boolean {
    const gas = this.held('up');
    if (this.launchTutorial === 'rev') {
      this.player.updateWaiting(seconds, gas);
      // Раннее нажатие A не переносим на следующий шаг: сначала игрок должен увидеть подсказку.
      if (gas) {
        this.launchTutorial = 'firstGear';
      }
      return false;
    }
    if (this.launchTutorial === 'firstGear') {
      const start = shiftUp && this.player.currentGear === 'N' && this.player.isGoodLaunchRpm;
      this.player.update(seconds, gas, false, start, false);
      if (this.player.currentGear === '1' && !this.player.isShifting && this.player.currentSpeed > 0) {
        this.launchTutorial = 'secondGear';
      }
      return false;
    }
    const targetGear = this.launchTutorial === 'secondGear' ? '2' : '3';
    const goodShift = shiftUp && !this.player.isShifting
      && this.player.currentGear !== targetGear && this.player.isGoodShiftRpm;
    this.player.update(seconds, gas, false, goodShift, false);
    if (this.player.currentGear !== targetGear || this.player.isShifting) return false;
    if (this.launchTutorial === 'secondGear') {
      this.launchTutorial = 'thirdGear';
      this.shiftHintShown = false;
    } else {
      this.launchTutorial = 'done';
      return true;
    }
    return false;
  }

  private startLaneTutorial(double = false): void {
    const settings = OPEN_WORLD_LANE_TUTORIAL;
    const playerKmh = this.player.currentSpeed / PIXELS_PER_METER * KMH_PER_MPS;
    const lane = this.laneChange.lane;
    const lanes = double ? [lane, lane + (lane === 0 ? 1 : -1)] : [lane];
    const cars = lanes.map((spawnLane, index) => new TrafficCar(this, this.cameras.main.scrollX, this.viewWidth, spawnLane,
      { sprite: index === 0 ? settings.sprite : settings.secondSprite, x: this.player.body.x + settings.minimumSpawnDistance }));
    const speedKmh = Math.min(Math.max(settings.minimumSpeedKmh, playerKmh - settings.speedDifferenceKmh),
      ...cars.map(car => car.maximumRaceKmh));
    cars.forEach(car => car.setTutorialSpeed(speedKmh));
    const closingSpeed = Math.max(0, this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE - cars[0].state.speedX);
    const maximumLength = Math.max(...cars.map(car => car.body.displayWidth));
    const reactionSeconds = double ? settings.doubleReactionSeconds : settings.reactionSeconds;
    const x = Math.max(
      this.cameras.main.scrollX + this.viewWidth + TRAFFIC_SPAWN_AHEAD_DISTANCE + maximumLength / 2,
      this.player.body.x + Math.max(settings.minimumSpawnDistance,
        closingSpeed * reactionSeconds + (this.player.body.displayWidth + maximumLength) / 2)
    );
    cars.forEach(car => { car.body.x = x; });
    this.traffic.push(...cars);
    this.laneTutorial = { cars, lane, hasChangedLane: false, doubleStarted: false, retrying: false };
    this.laneHoldDirection = null;
    this.laneHoldSeconds = 0;
  }

  private updateLaneTutorial(): void {
    const tutorial = this.laneTutorial;
    if (!tutorial) return;
    const double = tutorial.cars.length === 2;
    if (double && !tutorial.hasChangedLane) {
      if (tutorial.retrying) {
        if (!this.laneChange.isActive && this.laneChange.lane === tutorial.lane) {
          tutorial.retrying = false;
          this.laneHoldDirection = null;
          this.laneHoldSeconds = 0;
        }
        return;
      }
      if (!this.laneChange.isActive && this.laneChange.lane !== tutorial.lane && !tutorial.doubleStarted) {
        tutorial.retrying = true;
        return;
      }
    }
    const beside = !this.laneChange.isActive && (double
      ? tutorial.doubleStarted && this.laneChange.lane === ROAD_LANE_COUNT - 1 - tutorial.lane
      : this.laneChange.lane !== tutorial.lane);
    if (beside) tutorial.hasChangedLane = true;
    const playerRear = this.player.body.x - this.player.body.displayWidth / 2;
    const passed = tutorial.cars.every(car =>
      playerRear > car.body.x + car.body.displayWidth / 2 + OPEN_WORLD_LANE_TUTORIAL.passedGap);
    if (!tutorial.hasChangedLane || !beside || !passed) return;
    tutorial.cars.forEach(car => car.setTutorialSpeed(null));
    if (!double) {
      this.startLaneTutorial(true);
      return;
    }
    this.laneTutorial = null;
    this.startChallengeTutorial();
  }

  private startChallengeTutorial(retry = false): void {
    const settings = OPEN_WORLD_CHALLENGE_TUTORIAL;
    const lane = this.laneChange.lane;
    const size = getCarSize(this, settings.sprite);
    const x = this.cameras.main.scrollX + this.viewWidth + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
    const opponent = new TrafficCar(this, this.cameras.main.scrollX, this.viewWidth, lane === 0 ? 1 : lane - 1,
      { sprite: settings.sprite, x });
    const playerKmh = this.player.currentSpeed / PIXELS_PER_METER * KMH_PER_MPS;
    opponent.setTutorialSpeed(retry ? OPEN_WORLD_RACE_PREPARATION.startKmh
      : Math.max(settings.minimumSpeedKmh, playerKmh - settings.speedDifferenceKmh));
    this.traffic.push(opponent);
    this.challengeTutorial = { opponent, phase: retry ? 'align' : 'approach' };
    this.challengeReady = false;
    this.challenge = null;
    this.challengeZone ??= this.add.graphics().setDepth(settings.zoneDepth);
  }

  private isInChallengeZone(): boolean {
    const tutorial = this.challengeTutorial;
    return tutorial !== null && !this.laneChange.isActive
      && this.laneChange.lane === this.getOpponentZoneLane(tutorial.opponent)
      && this.isChallengeNearby(tutorial.opponent)
      && (tutorial.phase !== 'align' || Math.abs(getCarFrontX(tutorial.opponent.state)
        - getCarFrontX(this.getPlayerTrafficState())) <= OPEN_WORLD_RACE_PREPARATION.alignmentGap
        && Math.abs(this.player.currentSpeed / PIXELS_PER_METER * KMH_PER_MPS - OPEN_WORLD_RACE_PREPARATION.startKmh)
          <= OPEN_WORLD_RACE_PREPARATION.speedToleranceKmh);
  }

  private drawChallengeZone(): void {
    const aligning = this.race?.phase === 'staging' ? this.race.opponent
      : !this.race && this.challengeTutorial?.phase === 'align' ? this.challengeTutorial.opponent : null;
    if (aligning) {
      this.drawAlignmentZone(aligning);
      return;
    }
    const graphics = this.challengeZone;
    if (!graphics) return;
    graphics.clear();
    const tutorial = this.challengeTutorial;
    if (this.race || !tutorial || tutorial.phase === 'reply') return;
    const settings = OPEN_WORLD_CHALLENGE_TUTORIAL;
    const gap = OPEN_WORLD_RACE_CHALLENGE_DISTANCE;
    const height = LANE_SPACING * settings.zoneHeightRatio;
    const x = getCarFrontX(tutorial.opponent.state) - this.player.body.displayWidth - gap;
    const y = (GAME_VIEW_HEIGHT - LANE_SPACING * ROAD_LANE_COUNT) / 2
      + LANE_SPACING * (this.getOpponentZoneLane(tutorial.opponent) + 0.5) - height / 2;
    const width = this.player.body.displayWidth + gap * 2;
    const color = this.isInChallengeZone() ? settings.readyColor : settings.zoneColor;
    graphics.fillStyle(color, settings.zoneAlpha).fillRect(x, y, width, height);
    graphics.lineStyle(settings.zoneLineWidth, color).strokeRect(x, y, width, height);
  }

  private getOpponentZoneLane(opponent: TrafficCar): number {
    const lanes = opponent.state.occupiedLanes;
    const rivalLane = lanes[lanes.length - 1];
    return [rivalLane - 1, rivalLane + 1]
      .filter(index => index >= 0 && index < ROAD_LANE_COUNT)
      .sort((a, b) => Math.abs(a - this.laneChange.lane) - Math.abs(b - this.laneChange.lane))[0];
  }

  private drawAlignmentZone(opponent: TrafficCar): void {
    const settings = OPEN_WORLD_RACE_ALIGNMENT_ZONE;
    const graphics = this.challengeZone ??= this.add.graphics();
    graphics.clear().setDepth(settings.depth);
    const rival = opponent.state;
    const lane = this.getOpponentZoneLane(opponent);
    const gap = OPEN_WORLD_RACE_PREPARATION.alignmentGap;
    const width = this.player.body.displayWidth + gap * 2;
    const height = LANE_SPACING * settings.heightRatio;
    const x = getCarFrontX(rival) - this.player.body.displayWidth - gap;
    const y = (GAME_VIEW_HEIGHT - LANE_SPACING * ROAD_LANE_COUNT) / 2
      + LANE_SPACING * (lane + 0.5) - height / 2;
    const ready = isRaceAlignmentReady(this.getPlayerTrafficState(), rival);
    graphics.lineStyle(settings.lineWidth, ready ? settings.readyColor : settings.waitingColor);
    for (const [x1, y1, x2, y2] of [
      [x, y, x + width, y], [x + width, y, x + width, y + height],
      [x + width, y + height, x, y + height], [x, y + height, x, y],
    ]) {
      const length = Math.hypot(x2 - x1, y2 - y1);
      for (let offset = 0; offset < length; offset += settings.dashLength + settings.dashGap) {
        const start = offset / length;
        const end = Math.min(offset + settings.dashLength, length) / length;
        graphics.lineBetween(x1 + (x2 - x1) * start, y1 + (y2 - y1) * start,
          x1 + (x2 - x1) * end, y1 + (y2 - y1) * end);
      }
    }
  }

  private getChallengeTutorialMessage(): string {
    const tutorial = this.challengeTutorial;
    if (!tutorial) return '';
    if (tutorial.phase === 'align') return `Подъедь в отмеченную зону и держи ${OPEN_WORLD_RACE_PREPARATION.startKmh} км/ч.`;
    if (tutorial.phase === 'approach') return 'Подъедь в отмеченную зону. ↑ — газ, ↓ — тормоз.';
    if (tutorial.phase === 'reply') return 'Одно моргание — отказ. Два — согласие.\nСмотри на ответ соперника.';
    return this.player.areMarkerLightsEnabled
      ? `Держись в отмеченной зоне ${OPEN_WORLD_RACE_CHALLENGE_SECONDS} с.`
      : 'Нажми F, чтобы предложить гонку.';
  }

  private getLaneTutorialMessage(): string {
    const tutorial = this.laneTutorial;
    if (!tutorial) return '';
    if (tutorial.cars.length === 1) {
      return tutorial.hasChangedLane ? 'Проедь мимо машины.' : 'Впереди машина. Нажми ← или →, чтобы объехать.';
    }
    if (tutorial.hasChangedLane) return 'Проедь мимо машин.';
    if (tutorial.retrying) {
      return `Отпустил рано. Вернись на крайнюю полосу: ${tutorial.lane === 0 ? '←' : '→'}.`;
    }
    return `Удерживай ${tutorial.lane === 0 ? '→' : '←'}, чтобы перестроиться через две полосы.`;
  }

  private getShiftTutorialMessage(): string {
    const target = this.launchTutorial === 'secondGear' ? 'вторую' : 'третью';
    if (this.player.isShifting) return 'Переключение передачи…';
    return this.shiftHintShown
      ? `Нажми A в зелёной зоне, чтобы включить ${target} передачу.`
      : 'Разгоняйся, пока стрелка не попадёт в зелёную зону.';
  }

  private resolveSideContact(
    playerBefore: TrafficPlayerState,
    trafficBefore: { car: TrafficCar; body: Phaser.GameObjects.Image; state: TrafficPlayerState }[],
    returnLane: number,
  ): void {
    const playerAfter = this.getPlayerTrafficState();
    let first: { car: TrafficCar; contact: NonNullable<ReturnType<typeof getSideContact>> } | undefined;
    for (const { car, body, state } of trafficBefore) {
      if (car.body !== body || car.secondsOnPlayer != null) continue;
      const contact = getSideContact(playerBefore, playerAfter, state, car.state);
      if (contact && (!first || contact.time < first.contact.time)) first = { car, contact };
    }
    if (!first) return;
    if (!this.rearEndContacts.has(first.car.body)) {
      const impact = this.applyImpactDamage(Math.abs(playerBefore.speedX - first.car.state.speedX), 'side');
      this.rearEndContacts.add(first.car.body);
      if (this.tryRam(first.car, impact)) return;
    }
    const speedLoss = Math.abs(this.player.currentSpeed) * SIDE_IMPACT.speedLossRatio;
    this.player.slowFromSideContact(speedLoss);
    first.car.slowFromSideContact(speedLoss * SIDE_IMPACT.botLossRatio);
    this.laneChange.returnToLane(returnLane, first.contact.y, first.contact.angle, first.contact.normalY,
      this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE);
    this.blockedLaneDirection = this.laneHoldDirection;
    this.cameras.main.shake(SIDE_IMPACT.cameraSeconds * 1000, SIDE_IMPACT.cameraIntensity, true);
  }

  private resolveRearEndContacts(
    playerBefore: TrafficPlayerState,
    trafficBefore: { car: TrafficCar; body: Phaser.GameObjects.Image; state: TrafficPlayerState }[],
    bossRearImpact?: TrafficCar
  ): boolean {
    const opponent = this.race?.opponent ?? this.bossApproach?.car;
    const regularDrive = !this.laneTutorial && !this.challengeTutorial && !this.isTutorialRace;
    const playerAfter = this.getPlayerTrafficState();
    const vehicles = [
      { car: null, body: this.player.body, state: playerBefore, after: playerAfter, blocked: false },
      ...trafficBefore.filter(entry => entry.car.body === entry.body && !entry.car.airborne)
        .map(entry => ({ ...entry, after: entry.car.state, blocked: false })),
    ].sort((a, b) => b.state.x - a.state.x);
    if (regularDrive && playerAfter.y === playerBefore.y) {
      for (const entry of vehicles) {
        if (!entry.car || entry.car.secondsOnPlayer != null || entry.after.y === entry.state.y) continue;
        const side = getSideContact(entry.state, entry.after, playerBefore, playerAfter);
        if (!side) continue;
        entry.car.returnFromSideImpact(entry.state, side.time, side.normalY);
        if (!this.rearEndContacts.has(entry.body)) {
          this.applyImpactDamage(Math.abs(entry.state.speedX - playerBefore.speedX), 'side');
          this.rearEndContacts.add(entry.body);
        }
        entry.after = entry.car.state;
      }
    }
    let touching = false;
    for (let i = 1; i < vehicles.length; i++) {
      const follower = vehicles[i];
      if (follower.car && this.hitsFromBehind.has(follower.body)
        && areCarsSeparated(playerBefore, follower.state, REAR_END_IMPACT.contactReleaseGap)) {
        this.hitsFromBehind.delete(follower.body);
      }
      let maximumX = Infinity;
      let obstacle: typeof follower | undefined;
      for (let j = i - 1; j >= 0; j--) {
        const leader = vehicles[j];
        if (leader.car?.airborne) continue;
        if ((!follower.car && leader.car?.secondsOnPlayer != null)
          || (!leader.car && follower.car?.secondsOnPlayer != null)) continue;
        if (follower.car && !leader.car && !regularDrive) continue;
        if (follower.car && leader.car
          && ((!follower.car.isCivilian && follower.car !== opponent)
            || (!leader.car.isCivilian && leader.car !== opponent)
            || this.laneTutorial?.cars.includes(follower.car) || this.laneTutorial?.cars.includes(leader.car)
            || follower.car === this.challengeTutorial?.opponent || leader.car === this.challengeTutorial?.opponent)) continue;
        const limit = getRearEndPositionLimit(follower.state, follower.after, leader.state, leader.after);
        if (limit !== null && limit < maximumX) {
          maximumX = limit;
          obstacle = leader;
        }
      }
      if (!obstacle) continue;
      const leaderSpeed = obstacle.after.speedX;
      if (!follower.car) {
        const firstImpact = !this.rearEndContacts.has(obstacle.body);
        if (firstImpact) {
          const closingKmh = Math.max(0, follower.after.speedX - leaderSpeed)
            / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
          const impact = this.playCollisionEffect(obstacle.body, closingKmh);
          this.rearEndContacts.add(obstacle.body);
          if (impact && obstacle.car && this.tryRam(obstacle.car, impact)) continue;
        }
        let contactSpeed = leaderSpeed;
        if (regularDrive && obstacle.car && !obstacle.blocked && !this.player.isEngineBroken) {
          const pushing = obstacle.car !== opponent && this.held('up') && !this.held('down')
            && !this.laneChange.isActive;
          contactSpeed = obstacle.car.pushFromBehind(follower.after.speedX, firstImpact,
            pushing ? playerBefore.speedX : undefined);
          obstacle.after = obstacle.car.state;
        }
        this.player.limitForwardSpeed(contactSpeed / OPEN_WORLD_MOVEMENT_SCALE);
        touching = true;
      } else {
        const car = follower.car;
        follower.blocked = true;
        if (!obstacle.car && !car.isStoppingAfterCrash && !this.hitsFromBehind.has(follower.body)) {
          this.hitsFromBehind.add(follower.body);
          this.applyImpactDamage(follower.state.speedX - playerBefore.speedX);
          const { cameraSeconds, cameraIntensity } = REAR_END_IMPACT.light;
          this.cameras.main.shake(cameraSeconds * 1000, cameraIntensity, true);
        }
        if (car === opponent) {
          let contactSpeed = leaderSpeed;
          if (this.bossRace && this.race?.phase === 'racing' && obstacle.car?.isCivilian && !obstacle.blocked) {
            const pushing = !follower.after.braking && follower.after.occupiedLanes.length === 1;
            contactSpeed = obstacle.car.pushFromBehind(follower.after.speedX, obstacle.car === bossRearImpact,
              pushing ? follower.state.speedX : undefined, true);
            obstacle.after = obstacle.car.state;
          }
          car.limitRaceSpeed(contactSpeed);
        } else car.brakeAfterCrash(maximumX, leaderSpeed);
      }
      follower.body.x = Math.min(follower.body.x, maximumX);
      follower.after = follower.car ? follower.car.state : this.getPlayerTrafficState();
    }
    const playerNow = this.getPlayerTrafficState();
    for (const body of this.rearEndContacts) {
      const car = this.traffic.find(candidate => candidate.body === body);
      if (!car || areCarsSeparated(playerNow, car.state, REAR_END_IMPACT.contactReleaseGap)) {
        this.rearEndContacts.delete(body);
      }
    }
    return touching;
  }

  private playCollisionEffect(bot: Phaser.GameObjects.Image, closingKmh: number) {
    if (this.laneTutorial || this.challengeTutorial || this.isTutorialRace) return;
    const impact = getRearEndImpact(closingKmh, REAR_END_IMPACT);
    this.movementAudio?.playImpact(impact);
    const settings = REAR_END_IMPACT[impact];
    this.cameras.main.shake(settings.cameraSeconds * 1000, settings.cameraIntensity, true);
    if (impact !== 'light') this.startCollisionShake(bot, settings);
    if (impact === 'medium') {
      this.startCollisionShake(this.player.body, settings);
    }
    if (this.crashTutorial && impact === 'strong') this.player.breakEngine();
    else this.damageForSeverity(impact);
    return impact;
  }

  private tryRam(car: TrafficCar, impact: 'light' | 'medium' | 'strong'): boolean {
    if (this.destructionMission?.kind !== 'ram' || !car.takeRamHit(impact)) return false;
    this.movementAudio?.play('wreckExplosion');
    this.destructionMission.destroyed++;
    return true;
  }

  private applyImpactDamage(relativeSpeed: number, contact: 'side' | 'rear' = 'rear'): 'light' | 'medium' | 'strong' {
    const kmh = relativeSpeed / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
    const impact = getRearEndImpact(kmh, REAR_END_IMPACT);
    this.movementAudio?.playImpact(contact === 'side' ? 'medium' : impact);
    this.damageForSeverity(impact);
    return impact;
  }

  private damageForSeverity(impact: 'light' | 'medium' | 'strong'): void {
    if (!this.missionResult) this.player.applyCollisionDamage(this.impactHealthLoss(impact));
  }

  private impactHealthLoss(impact: 'light' | 'medium' | 'strong'): number {
    return impact === 'light' ? 0 : impact === 'medium' ? COLLISION_DAMAGE.mediumLoss : COLLISION_DAMAGE.strongLoss;
  }

  private startCollisionShake(body: Phaser.GameObjects.Image, settings: { seconds: number; amplitude: number }): void {
    const previous = this.collisionShakes.get(body);
    this.collisionShakes.set(body, { ...settings, elapsed: 0,
      originX: previous?.originX ?? body.originX, originY: previous?.originY ?? body.originY });
  }

  private updateCollisionShakes(seconds: number): void {
    for (const [body, shake] of this.collisionShakes) {
      if (!body.scene) {
        this.collisionShakes.delete(body);
        continue;
      }
      shake.elapsed = Math.min(shake.seconds, shake.elapsed + seconds);
      const progress = shake.elapsed / shake.seconds;
      const offset = progress === 1 ? 0
        : Math.cos(progress * Math.PI * 2 * REAR_END_IMPACT.shakeCycles) * shake.amplitude * (1 - progress);
      const radians = body.angle * Math.PI / 180;
      // Смещаем только рисунок по экранной Y; координаты и границы столкновения не меняются.
      body.setOrigin(shake.originX + Math.sin(radians) * offset / body.displayWidth,
        shake.originY + Math.cos(radians) * offset / body.displayHeight);
      if (progress === 1) this.collisionShakes.delete(body);
    }
  }

  private clearCollisionEffects(): void {
    this.airflow?.destroy();
    this.airflow = undefined;
    this.wakeSource = undefined;
    this.wakeOpacity = 0;
    this.clearDriftSmoke();
    for (const [body, shake] of this.collisionShakes) {
      if (body.scene) body.setOrigin(shake.originX, shake.originY);
    }
    this.collisionShakes.clear();
    this.rearEndContacts.clear();
    this.crashTutorial = null;
    this.challenge = null;
    this.challengeReady = false;
    this.laneTutorial = null;
    this.challengeTutorial = null;
    this.challengeZone = undefined;
    this.isTutorialRace = false;
    this.opponentReturn = null;
  }

  private updateOpponentReturn(seconds: number): void {
    const opponent = this.race
      ? this.race.phase === 'staging' ? this.race.opponent : null
      : this.challengeTutorial?.opponent
        ?? (this.player.areMarkerLightsEnabled ? this.challenge?.opponent ?? this.opponentReturn?.opponent : null);
    if (!opponent || this.player.isEngineBroken || opponent.hasRefusedChallenge || !this.traffic.includes(opponent)) {
      this.opponentReturn = null;
      return;
    }
    if (this.opponentReturn?.opponent !== opponent || this.opponentReturn.body !== opponent.body) {
      this.opponentReturn = { opponent, body: opponent.body, seconds: 0 };
    }
    const tracking = this.opponentReturn;
    const left = this.cameras.main.scrollX;
    if (opponent.body.x + opponent.body.displayWidth / 2 >= left) {
      tracking.seconds = 0;
      return;
    }
    tracking.seconds += seconds;
    if (tracking.seconds < OPEN_WORLD_OPPONENT_RETURN.offscreenSeconds) return;
    opponent.relocateAhead(left + this.viewWidth,
      [this.getPlayerTrafficState(), ...this.traffic.filter(car => car !== opponent).map(car => car.state)]);
    tracking.seconds = 0;
    this.rearEndContacts.delete(opponent.body);
  }

  private findChallengeOpponent(): TrafficCar | undefined {
    let closest: TrafficCar | undefined;
    let closestDistance = Infinity;
    const playerFront = getCarFrontX(this.getPlayerTrafficState());
    for (const car of this.traffic) {
      if (car.hasRefusedChallenge || !this.isChallengeNearby(car)) continue;
      const distance = Math.hypot(getCarFrontX(car.state) - playerFront, car.body.y - this.player.body.y);
      if (distance > closestDistance) continue;
      closest = car;
      closestDistance = distance;
    }
    return closest;
  }

  private isChallengeNearby(car: TrafficCar): boolean {
    const cameraLeft = this.cameras.main.scrollX;
    const halfLength = car.body.displayWidth / 2;
    return car.body.x + halfLength >= cameraLeft && car.body.x - halfLength <= cameraLeft + this.viewWidth
      && Math.abs(getCarFrontX(car.state) - getCarFrontX(this.getPlayerTrafficState())) <= OPEN_WORLD_RACE_CHALLENGE_DISTANCE;
  }

  private updateChallenge(seconds: number): void {
    if (this.player.isEngineBroken) {
      this.challenge = null;
      return;
    }
    if (this.race) return;
    const tutorial = this.challengeTutorial;
    if (tutorial?.phase === 'align') {
      if (this.isInChallengeZone()) {
        this.challengeTutorial = null;
        const race = this.beginTutorialRace(tutorial.opponent);
        race.phase = 'staging';
        tutorial.opponent.setPreparationSpeed(OPEN_WORLD_RACE_PREPARATION.startKmh, true);
        race.update(this.getPlayerTrafficState(), this.traffic, this.cameras.main.scrollX, this.viewWidth, 0);
      }
      return;
    }
    if (tutorial?.phase === 'approach' && this.isInChallengeZone()) tutorial.phase = 'invite';
    if (this.challenge && (!this.traffic.includes(this.challenge.opponent)
      || this.challenge.opponent.body !== this.challenge.body)) this.challenge = null;
    const pending = this.challenge;
    if (pending && pending.accepted !== null) {
      if (!pending.opponent.isReplyingToChallenge) {
        this.challenge = null;
        if (pending.accepted) {
          const isTutorial = tutorial?.opponent === pending.opponent;
          if (isTutorial) {
            pending.opponent.setTutorialSpeed(null);
            this.challengeTutorial = null;
            if (this.player.areMarkerLightsEnabled) this.player.toggleMarkerLights();
          }
          this.openWagerDialog(pending.opponent, pending.obstacles, isTutorial);
        }
      }
      return;
    }
    if (!this.challengeReady || !this.player.areMarkerLightsEnabled) {
      this.challenge = null;
      return;
    }
    const opponent = pending?.opponent ?? tutorial?.opponent
      ?? this.opponentReturn?.opponent ?? this.findChallengeOpponent();
    if (!opponent || (tutorial ? !this.isInChallengeZone() : !this.isChallengeNearby(opponent))) {
      this.challenge = null;
      return;
    }
    const request = this.challenge ??= { opponent, body: opponent.body, elapsed: 0, accepted: null, obstacles: [] };
    request.elapsed += seconds;
    if (request.elapsed < OPEN_WORLD_RACE_CHALLENGE_SECONDS) return;
    request.obstacles = this.visibleObstacles(opponent);
    request.accepted = opponent.replyToChallenge(tutorial?.opponent === opponent);
    if (tutorial) tutorial.phase = 'reply';
    this.challengeReady = false;
  }

  private visibleObstacles(opponent: TrafficCar): { car: TrafficCar; body: Phaser.GameObjects.Image }[] {
    const left = this.cameras.main.scrollX;
    return this.traffic.filter(car => car !== opponent
      && car.body.x + car.body.displayWidth / 2 >= left
      && car.body.x - car.body.displayWidth / 2 <= left + this.viewWidth)
      .map(car => ({ car, body: car.body }));
  }

  private openWagerDialog(opponent: TrafficCar, obstacles = this.visibleObstacles(opponent), tutorial = false): void {
    if (this.wagerOverlay) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog';
    dialog.setAttribute('aria-labelledby', 'wager-title');
    dialog.innerHTML = `
      <h2 id="wager-title">Вызов на гонку</h2>
      <img class="wager-car" alt="Выбранный соперник" draggable="false">
      <p class="wager-stake">${tutorial ? 'Учебная гонка — без ставки' : `Без взноса. Победа: +$${OPEN_WORLD_RACE_REWARD_DOLLARS}`}</p>
      ${tutorial ? '' : `<p>Скорость соперника — до ${Math.round(opponent.maximumRaceKmh)} км/ч. За поражение и фальстарт деньги не списываются.</p>`}
      ${tutorial ? '<p>Одно моргание — отказ, два — согласие.<br>Соперник мигнул дважды: он согласен на гонку.</p>' : ''}
      <div class="wager-actions">
        <button type="button">Подтвердить</button>
        <button type="button">Отмена</button>
      </div>
      <p class="wager-hint">Esc — отмена</p>
    `;
    const preview = dialog.querySelector<HTMLImageElement>('.wager-car')!;
    preview.src = this.textures.getBase64(opponent.body.texture.key, opponent.body.frame.name);
    preview.width = Math.round(opponent.body.displayWidth);
    preview.height = Math.round(opponent.body.displayHeight);
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('click', () => {
        if (this.wagerOverlay !== dialog) return;
        this.closeWagerDialog();
        if (index === 0 && !this.race && this.traffic.includes(opponent)) {
          if (tutorial) this.beginTutorialRace(opponent, obstacles);
          else {
            this.race = new OpenWorldRace(opponent, obstacles);
            this.isTutorialRace = false;
          }
          this.challengeReady = false;
        }
      });
    });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.closeWagerDialog();
    });
    document.body.append(dialog);
    this.wagerOverlay = dialog;
    dialog.showModal();
  }

  private beginTutorialRace(opponent: TrafficCar, obstacles = this.visibleObstacles(opponent)): OpenWorldRace {
    opponent.setTutorialSpeed(null);
    opponent.setTutorialRaceBalance(this.player.maximumForwardSpeed / PIXELS_PER_METER * KMH_PER_MPS);
    this.race = new OpenWorldRace(opponent, obstacles);
    this.isTutorialRace = true;
    this.challengeReady = false;
    return this.race;
  }

  private openCrashTutorialWarning(): void {
    if (this.wagerOverlay) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog';
    dialog.setAttribute('aria-labelledby', 'crash-tutorial-title');
    dialog.innerHTML = `
      <h2 id="crash-tutorial-title">Победа!</h2>
      <p>Баланс: $${playerProgress.money.toLocaleString('ru-RU')}. Деньги нужны для покупки машин и ремонта.</p>
      <p>Теперь покажем последствия сильного столкновения.</p>
      <p>В короткой учебной сцене автомобиль будет управляться автоматически.</p>
      <div class="wager-actions">
        <button type="button">Продолжить</button>
        <button type="button">В меню</button>
      </div>
      <p class="wager-hint">Esc — меню</p>
    `;
    const leave = () => {
      this.closeWagerDialog();
      this.scene.start('MenuScene');
    };
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('click', () => {
        if (!this.wagerOverlay) return;
        if (index !== 0) {
          leave();
          return;
        }
        this.closeWagerDialog();
        this.startCrashTutorial();
      });
    });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
    document.body.append(dialog);
    this.wagerOverlay = dialog;
    dialog.showModal();
  }

  private startCrashTutorial(): void {
    this.challengeZone?.destroy();
    this.clearCollisionEffects();
    // Постановочный эпизод проходит на свободной дороге, чтобы случайный трафик не вмешивался.
    this.traffic.forEach(car => car.destroy());
    this.traffic = [];
    this.race = null;
    this.rewardNoticeRemaining = 0;
    this.laneHoldDirection = null;
    this.laneHoldSeconds = 0;
    if (this.player.areMarkerLightsEnabled) this.player.toggleMarkerLights();
    this.crashTutorial = { opponent: null, phase: 'prepare', visibleSeconds: 0 };
  }

  private updateCrashTutorial(seconds: number): void {
    const settings = OPEN_WORLD_CRASH_TUTORIAL;
    let remaining = seconds;
    while (remaining > 0 && this.crashTutorial) {
      const tutorial = this.crashTutorial;
      const step = Math.min(remaining, settings.stepSeconds);
      this.updateCollisionShakes(step);
      const playerBefore = this.getPlayerTrafficState();
      const opponent = tutorial.opponent;
      const botBefore = opponent?.state;
      const kmh = this.player.currentSpeed / PIXELS_PER_METER * KMH_PER_MPS;
      const gas = kmh >= 0 && kmh < settings.playerKmh;
      const brake = kmh < 0 || kmh > settings.playerKmh + settings.speedToleranceKmh;
      const shiftUp = this.player.currentGear === 'N' || this.player.currentGear === 'R' && this.player.currentSpeed === 0
        || this.player.shouldShiftUp;
      this.laneChange.update(step, gas, brake, shiftUp, this.player.shouldShiftDown);
      this.updateCamera(step);
      opponent?.update(step, this.cameras.main.scrollX, this.viewWidth, playerBefore, undefined, false);
      if (opponent && botBefore) {
        this.resolveRearEndContacts(playerBefore, [{ car: opponent, body: opponent.body, state: botBefore }]);
      }
      remaining = Math.max(0, remaining - step);
      if (this.player.isEngineBroken) {
        playerProgress.recoveryCar ??= playerProgress.selectedCar;
        playerProgress.tutorialCompleted = true;
        this.crashTutorial = null;
        if (opponent) opponent.setTutorialSpeed(opponent.state.speedX / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS);
        if (remaining > 0) {
          this.player.update(remaining, this.held('up'), this.held('down'), false, false);
          opponent?.update(remaining, this.cameras.main.scrollX, this.viewWidth, this.getPlayerTrafficState(), undefined, false);
          this.updateCollisionShakes(remaining);
          this.updateCamera(remaining);
        }
        break;
      }
      if (tutorial.phase === 'prepare' && !this.laneChange.isActive && !this.player.isShifting
        && Math.abs(kmh - settings.playerKmh) <= settings.speedToleranceKmh) {
        const size = getCarSize(this, settings.sprite);
        const x = this.cameras.main.scrollX + this.viewWidth + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
        const car = new TrafficCar(this, this.cameras.main.scrollX, this.viewWidth, this.laneChange.lane,
          { sprite: settings.sprite, x });
        car.setTutorialSpeed(settings.playerKmh - settings.approachDifferenceKmh);
        tutorial.opponent = car;
        tutorial.phase = 'approach';
        this.traffic.push(car);
      } else if (tutorial.phase === 'approach' && opponent) {
        const right = this.cameras.main.scrollX + this.viewWidth - settings.screenMargin;
        if (opponent.body.x + opponent.body.displayWidth / 2 < right) tutorial.visibleSeconds += step;
        const gap = opponent.body.x - this.player.body.x - (opponent.body.displayWidth + this.player.body.displayWidth) / 2;
        if (tutorial.visibleSeconds >= settings.visibleSeconds && gap <= settings.brakeGap) {
          opponent.brakeTutorialTo(settings.botFinalKmh, settings.botDecelerationKmhPerSecond);
          tutorial.phase = 'braking';
        }
      }
    }
    this.player.updateMarkerLights(seconds);
    this.player.updateExhaust(seconds);
    this.player.updateEngineSmoke(seconds);
  }

  private openTutorialRaceResult(): void {
    const finishedRace = this.race;
    if (this.wagerOverlay || !finishedRace) return;
    const falseStart = finishedRace.result === 'false-start';
    const draw = finishedRace.result === 'draw';
    const title = falseStart ? 'Фальстарт!' : draw ? 'Ничья' : 'Поражение';
    const explanation = falseStart
      ? 'Ты вырвался вперёд до сигнала «Старт». Во время отсчёта держись рядом с соперником.'
      : draw ? 'Вы финишировали одновременно. Попробуй ещё раз.'
        : 'Соперник оказался быстрее. Попробуй переключаться в зелёной зоне.';
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog';
    dialog.setAttribute('aria-labelledby', 'race-result-title');
    dialog.innerHTML = `
      <h2 id="race-result-title">${title}</h2>
      <p>${explanation}</p>
      <p>Учебный заезд бесплатный. Повтори только гонку — пройденные упражнения сохранятся.</p>
      <div class="wager-actions">
        <button type="button">Повторить заезд</button>
        <button type="button">В меню</button>
      </div>
      <p class="wager-hint">Esc — меню</p>
    `;
    const leave = () => {
      this.closeWagerDialog();
      this.scene.start('MenuScene');
    };
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('click', () => {
        if (this.race !== finishedRace) return;
        if (index !== 0) {
          leave();
          return;
        }
        this.closeWagerDialog();
        const previousBody = finishedRace.opponent.body;
        finishedRace.opponent.destroy();
        this.traffic = this.traffic.filter(car => car !== finishedRace.opponent);
        this.rearEndContacts.delete(previousBody);
        this.race = null;
        if (this.player.areMarkerLightsEnabled) this.player.toggleMarkerLights();
        this.startChallengeTutorial(true);
      });
    });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      leave();
    });
    document.body.append(dialog);
    this.wagerOverlay = dialog;
    dialog.showModal();
  }

  private sendBrokenCarToGarage(): void {
    if (!this.crushPauseSeconds && !this.wagerOverlay
      && !this.timeAttackIntro && !this.missionResult && this.player?.isEngineBroken && this.player.currentSpeed === 0) {
      this.scene.start('MenuScene', { tripStartMoney: this.tripStartMoney });
    }
  }

  private canOpenGarage(): boolean {
    return !this.missionResult && !this.wagerOverlay && !this.isPaused && this.launchTutorial === 'done'
      && !this.laneTutorial && !this.challengeTutorial && !this.crashTutorial
      && (!this.race || this.race.phase === 'finished');
  }

  private returnToGarage(): boolean {
    if (!this.canFinishTrip()) return false;
    this.clearMissionCoins();
    this.scene.start('MenuScene', { tripStartMoney: this.tripStartMoney });
    return true;
  }

  private canFinishTrip(): boolean {
    return this.canOpenGarage()
      && this.workshopDeparture === 'driving' && this.tripStartElapsed === null;
  }

  private getTripSummary(): { time: string; distance: string } {
    const elapsed = Math.floor(this.tripSeconds);
    const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const seconds = String(elapsed % 60).padStart(2, '0');
    const distance = this.tripDistanceMeters < 1000 ? `${Math.floor(this.tripDistanceMeters)} м`
      : `${(this.tripDistanceMeters / 1000).toFixed(2).replace('.', ',')} км`;
    return { time: `${minutes}:${seconds}`, distance };
  }

  private closeWagerDialog(): void {
    this.wagerOverlay?.close();
    this.wagerOverlay?.remove();
    this.wagerOverlay = null;
    // Не переносим нажатия из окна обратно в управление машиной и паузой.
    for (const key of [this.menuKey, this.pauseKey, this.restartKey, this.shiftUpKey, this.shiftDownKey, this.markerLightsKey, this.garageKey]) key?.reset();
  }

  private getPlayerTrafficState(): TrafficPlayerState {
    const gas = this.held('up');
    const brake = this.held('down');
    return {
      x: this.player.body.x, y: this.player.body.y,
      speedX: this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE,
      length: this.player.body.displayWidth, width: this.player.body.displayHeight,
      angle: this.player.body.angle, occupiedLanes: this.laneChange.occupiedLanes,
      braking: !this.bossApproach && brake && !gas, coasting: !this.bossApproach && !gas && !brake,
    };
  }

  private updateTrafficSpawning(seconds: number, starting = this.tripStartElapsed !== null): void {
    if (this.race && !this.race.allowSpawning) return;
    const config = CIVILIAN_TRAFFIC;
    const progression = config.progression;
    const steps = Math.min(progression.maxSteps, Math.floor(this.tripDistanceMeters / progression.stepMeters));
    const trafficMultiplier = this.destructionMission ? CHALLENGES.trafficMultiplier : 1;
    const spawnRate = (config.spawnRate + steps * progression.spawnRatePerStep) * trafficMultiplier
      * (starting ? config.startSpawnRateMultiplier : 1);
    this.trafficSpawnRemaining = Math.max(0, this.trafficSpawnRemaining - seconds * spawnRate);
    if (this.trafficSpawnRemaining > 0) return;
    const maxCars = (starting ? config.startMaxCars : config.maxCars + steps * progression.carsPerStep) * trafficMultiplier;
    this.trafficSpawnRemaining = CIVILIAN_TRAFFIC.spawnRetrySeconds;
    if (this.traffic.filter(car => car.isCivilian).length >= maxCars) return;

    const rareTruck = this.spawnsUntilRareTruck <= 1;
    const sprite = rareTruck ? 'traffic-truck-gray' : TRAFFIC_SPRITES[Phaser.Math.Between(0, TRAFFIC_SPRITES.length - 1)];
    const size = getCarSize(this, sprite);
    const cameraLeft = this.cameras.main.scrollX;
    const playerKmh = this.player.currentSpeed / PIXELS_PER_METER * KMH_PER_MPS;
    const x = playerKmh < CIVILIAN_TRAFFIC.minKmh
      ? cameraLeft - CIVILIAN_TRAFFIC.rearSpawnDistance - size.width / 2
      : cameraLeft + this.viewWidth + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
    const vehicles = [this.getPlayerTrafficState(), ...this.traffic.map(car => car.state)];
    const firstLane = Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
    const lanes = Array.from({ length: ROAD_LANE_COUNT }, (_, index) => (firstLane + index) % ROAD_LANE_COUNT);
    const lane = lanes.find(lane => [this.missionCoin, this.buffCoin, this.repairCoin, this.shotCoin].every(coin => !coin || coin.lane !== lane
      || Math.abs(coin.image.x - x) > (coin.diameter + size.width) / 2 + MISSION_COINS.trafficClearance)
      && vehicles.every(vehicle => !vehicle.occupiedLanes.includes(lane)
      || Math.abs(vehicle.x - x) > (vehicle.length + size.width) / 2 + CIVILIAN_TRAFFIC.spawnClearance));
    if (lane === undefined) return;

    const car = new TrafficCar(this, cameraLeft, this.viewWidth, lane, { sprite, x });
    if (rareTruck) setCarSprite(car.body, RARE_TRUCK_SPRITE);
    this.traffic.push(car);
    this.spawnsUntilRareTruck = rareTruck
      ? Phaser.Math.Between(RARE_TRAFFIC_TRUCK.minSpawns, RARE_TRAFFIC_TRUCK.maxSpawns)
      : this.spawnsUntilRareTruck - 1;
    this.trafficSpawnRemaining = Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.spawnMinSeconds, CIVILIAN_TRAFFIC.spawnMaxSeconds);
  }

  private updateCamera(seconds: number): void {
    const kmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const cinematic = this.updateDepartureCamera(seconds);
    if (!cinematic) {
      const settings = OPEN_WORLD_CAMERA_ZOOM;
      if (kmh === 0) {
        this.cameraZoomTarget = settings.base;
        this.cameraZoomRemaining = 0;
      } else if (seconds > 0) {
        this.cameraZoomRemaining -= seconds;
        if (this.cameraZoomRemaining <= 0) {
          this.cameraZoomTarget = settings.base * Phaser.Math.FloatBetween(1 - settings.amplitude, 1 + settings.amplitude);
          this.cameraZoomRemaining = Phaser.Math.FloatBetween(settings.minSeconds, settings.maxSeconds);
        }
      }
      const bossPreview = (this.bossApproach?.besideSeconds ?? 0) / BOSS_APPROACH.previewSeconds;
      const zoomTarget = this.cameraZoomTarget * (1 + BOSS_APPROACH.zoomIncrease * (this.isSlowingTime ? 1 : bossPreview));
      if (this.bossExit) {
        const remaining = this.bossExit.remaining / BOSS_APPROACH.exitSeconds;
        const strength = remaining ** 2 * (3 - 2 * remaining);
        this.cameraZoom = zoomTarget + (this.bossExit.startZoom - zoomTarget) * strength;
      } else {
        this.cameraZoom += (zoomTarget - this.cameraZoom)
          * (1 - Math.exp(-OPEN_WORLD_CAMERA_ZOOM.response * seconds));
      }
    }
    this.cameras.main.setZoom(GAME_RENDER_SCALE * this.cameraZoom);
    const baseY = GAME_VIEW_HEIGHT / 2 * (1 - 1 / this.cameraZoom);
    this.hud?.setScale(1 / this.cameraZoom);
    const framingBlend = 1 - Math.exp(-OPEN_WORLD_CAMERA_RESPONSE * seconds);
    this.cameraOffsetX += (this.getCameraOffset(kmh, cinematic) - this.cameraOffsetX) * framingBlend;
    const motionStrength = Phaser.Math.Clamp(kmh / OPEN_WORLD_CAMERA_SHIFT_FULL_KMH, 0, 1);
    const blend = 1 - Math.exp(-OPEN_WORLD_CAMERA_DRIFT_RESPONSE * seconds);
    const driftStrength = Phaser.Math.Clamp(
      (kmh - OPEN_WORLD_CAMERA_DRIFT_START_KMH)
      / (OPEN_WORLD_CAMERA_DRIFT_FULL_KMH - OPEN_WORLD_CAMERA_DRIFT_START_KMH), 0, 1
    );
    this.cameraDriftStrength += (driftStrength - this.cameraDriftStrength) * blend;
    if (kmh === 0) {
      // Не оставляем остаточную дрожь на месте и не переносим её на следующий разгон.
      this.cameraDriftStrength = 0;
      this.cameraShift = null;
    }
    if (!(Number(this.player.currentGear) >= OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR)) this.cameraShift = null;
    this.cameraTime += seconds;
    const drift = Math.sin(this.cameraTime * Math.PI * 2 * OPEN_WORLD_CAMERA_DRIFT_FREQUENCY)
      * OPEN_WORLD_CAMERA_DRIFT_AMPLITUDE * this.cameraDriftStrength * motionStrength;
    const shift = this.updateCameraShift(seconds);
    const baseX = this.player.body.x - this.viewWidth / 2 + this.cameraOffsetX + (cinematic ? 0 : drift + shift);
    if (cinematic) {
      const settings = WORKSHOP_CAMERA;
      const follow = 1 - Math.exp(-settings.followResponse * seconds);
      const maximumY = Math.max(0, GAME_VIEW_HEIGHT - GAME_VIEW_HEIGHT / this.cameraZoom);
      const targetX = this.player.body.x - this.viewWidth * settings.playerScreenXRatio
        - this.workshopVelocity.x * settings.followLagSeconds;
      const targetY = Phaser.Math.Clamp(this.player.body.y - GAME_VIEW_HEIGHT / this.cameraZoom * settings.playerScreenYRatio
        - this.workshopVelocity.y * settings.followLagSeconds, 0, maximumY);
      if (this.workshopDeparture === 'waiting') {
        this.departureFollow = { x: targetX, y: targetY };
      } else {
        this.departureFollow.x += (targetX - this.departureFollow.x) * follow;
        this.departureFollow.y += (targetY - this.departureFollow.y) * follow;
      }
      const departureX = baseX + (this.departureFollow.x - baseX) * this.departureCameraStrength;
      const framingProgress = this.getDepartureFramingProgress();
      const drivingOffset = this.viewWidth * (0.5 - OPEN_WORLD_CAMERA_DRIVE_PLAYER_X_RATIO);
      const drivingX = this.player.body.x - this.viewWidth / 2 + drivingOffset;
      this.cameras.main.scrollX = departureX + (drivingX - departureX) * framingProgress;
      if (framingProgress === 1) this.cameraOffsetX = drivingOffset;
      this.cameras.main.scrollY = Phaser.Math.Clamp(baseY + (this.departureFollow.y - baseY) * this.departureCameraStrength, 0, maximumY);
    } else {
      this.cameras.main.scrollX = baseX;
      this.cameras.main.scrollY = baseY;
    }
  }

  private updateDepartureCamera(seconds: number): boolean {
    const settings = WORKSHOP_CAMERA;
    const smooth = (value: number): number => {
      const progress = Phaser.Math.Clamp(value, 0, 1);
      return progress ** 2 * (3 - 2 * progress);
    };
    if (this.workshopDeparture === 'waiting' || this.workshopDeparture === 'exiting') {
      this.departureCameraStrength = 1;
      this.cameraZoom = settings.departureZoom;
    } else if (this.tripStartElapsed !== null) {
      this.tripStartElapsed += seconds;
      const elapsed = this.tripStartElapsed;
      if (elapsed < settings.startPunchSeconds) {
        this.cameraZoom = this.tripStartZoom + (settings.startZoom - this.tripStartZoom) * smooth(elapsed / settings.startPunchSeconds);
        this.departureCameraStrength = 1;
      } else {
        const progress = smooth((elapsed - settings.startPunchSeconds) / settings.returnSeconds);
        this.cameraZoom = settings.startZoom + (OPEN_WORLD_CAMERA_ZOOM.base - settings.startZoom) * progress;
        this.departureCameraStrength = 1 - progress;
      }
      this.startText?.setAlpha(Phaser.Math.Clamp((settings.startTextSeconds - elapsed) / settings.startTextFadeSeconds, 0, 1))
        .setVisible(elapsed < settings.startTextSeconds);
      if (elapsed >= settings.startPunchSeconds + settings.returnSeconds) {
        this.tripStartElapsed = null;
        this.cameraZoom = this.cameraZoomTarget = OPEN_WORLD_CAMERA_ZOOM.base;
        if (hasNitro(playerProgress.selectedCar) && !playerProgress.nitroHintSeen && !this.player.isEngineBroken) {
          playerProgress.nitroHintSeen = true;
          this.showResult(new MissionResult(this, { kind: 'nitroHint' }, false, !!this.mobile));
        }
      }
    } else {
      this.departureCameraStrength = 0;
      return false;
    }
    this.cameraZoomRemaining = 0;
    return true;
  }

  private getDepartureFramingProgress(): number {
    const settings = WORKSHOP_CAMERA;
    const handoff = settings.framingProgressAtStart;
    let progress: number;
    if (this.workshopDeparture === 'waiting') return 0;
    if (this.workshopDeparture === 'exiting') {
      const distance = WORKSHOP_DEPARTURE.distance + WORKSHOP_DEPARTURE.roadDriftDistance;
      const departure = (this.player.body.x - this.workshopStartX) / distance;
      const start = settings.framingTransitionStart;
      progress = handoff * Phaser.Math.Clamp((departure - start) / (1 - start), 0, 1);
    } else {
      const startDuration = settings.startPunchSeconds + settings.returnSeconds;
      progress = this.tripStartElapsed === null ? 1 : handoff + (1 - handoff) * this.tripStartElapsed / startDuration;
    }
    return progress ** 2 * (3 - 2 * progress);
  }

  private getCameraOffset(kmh: number, cinematic = false): number {
    const referenceKmh = cinematic ? OPEN_WORLD_CAMERA_CENTER_KMH : WORKSHOP_DEPARTURE.speedKmh;
    const progress = Phaser.Math.Clamp(kmh / referenceKmh, 0, 1);
    // Во время выезда сохраняем прежнюю композицию при переходе от камеры гаража.
    const driveOffset = cinematic ? 0 : 0.5 - OPEN_WORLD_CAMERA_DRIVE_PLAYER_X_RATIO;
    return this.viewWidth * (OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO * (1 - progress) + driveOffset * progress);
  }

  private get viewWidth(): number {
    return GAME_VIEW_WIDTH / this.cameraZoom;
  }

  private startCameraShift(kmh: number): void {
    // Игнорируем новые события до полного возврата, без накопления и перезапуска.
    if (!(Number(this.player.currentGear) >= OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR)
      || this.cameraShift || this.player.currentSpeed === 0 || kmh === 0) return;
    const progress = Phaser.Math.Clamp(kmh / OPEN_WORLD_CAMERA_SHIFT_FULL_KMH, 0, 1);
    this.cameraShift = {
      elapsed: 0,
      amplitude: OPEN_WORLD_CAMERA_SHIFT_MAX_AMPLITUDE * progress,
    };
  }

  private updateCameraShift(seconds: number): number {
    const shift = this.cameraShift;
    if (!shift) return 0;
    shift.elapsed = Math.min(OPEN_WORLD_CAMERA_SHIFT_SECONDS, shift.elapsed + seconds);
    if (shift.elapsed === OPEN_WORLD_CAMERA_SHIFT_SECONDS) {
      this.cameraShift = null;
      return 0;
    }
    // Одна плавная дуга: вправо и обратно, без колебаний и с нулевой скоростью на концах.
    const progress = shift.elapsed / OPEN_WORLD_CAMERA_SHIFT_SECONDS;
    return shift.amplitude * Math.sin(Math.PI * progress) ** 2;
  }

  private createRoad(): void {
    const width = GAME_VIEW_WIDTH;
    const height = GAME_VIEW_HEIGHT;
    for (const key of ['road', 'workshop-road']) {
      const texture = this.textures.get(key);
      const source = texture.getSourceImage();
      if (!texture.has('asphalt')) {
        texture.add('upper', 0, 0, 0, source.width, ROAD_ASPHALT_TOP);
        texture.add('asphalt', 0, 0, ROAD_ASPHALT_TOP, source.width, ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
        texture.add('lower', 0, 0, ROAD_ASPHALT_BOTTOM, source.width, source.height - ROAD_ASPHALT_BOTTOM);
      }
    }
    const source = this.textures.get('road').getSourceImage();
    const roadHeight = LANE_SPACING * ROAD_LANE_COUNT;
    const vergeHeight = (height - roadHeight) / 2;
    const padding = height / 2 * (1 / (1 - OPEN_WORLD_CAMERA_ZOOM.amplitude) - 1);
    this.tileWidth = source.width * roadHeight / (ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
    const bands = [
      { frame: 'upper', y: -padding, height: vergeHeight + padding },
      { frame: 'asphalt', y: vergeHeight, height: roadHeight },
      { frame: 'lower', y: vergeHeight + roadHeight, height: vergeHeight + padding },
    ];
    this.roadTiles = [];
    const tileCount = Math.ceil(width / this.tileWidth) + OPEN_WORLD_ROAD_BUFFER_TILES;
    for (let index = 0; index < tileCount; index += 1) {
      this.roadTiles.push(bands.map(band => this.add.image(0, band.y, 'road', band.frame)
        .setOrigin(0).setDisplaySize(this.tileWidth, band.height).setDepth(-10)));
    }
  }

  private drawHitboxes(): void {
    const graphics = this.hitboxDebug;
    if (!graphics) return;
    graphics.clear();
    const draw = (state: TrafficPlayerState, color: number): void => {
      const corners = getRearEndCorners(state);
      graphics.lineStyle(HITBOX_LINE_WIDTH, color);
      corners.forEach((point, index) => {
        const next = corners[(index + 1) % corners.length];
        graphics.lineBetween(point.x, point.y, next.x, next.y);
      });
    };
    draw(this.getPlayerTrafficState(), PLAYER_HITBOX_COLOR);
    this.traffic.forEach(car => draw(car.state, TRAFFIC_HITBOX_COLOR));
  }

  private updateRoadFocusDot(): void {
    if (this.roadFocusDot) {
      this.roadFocusDot.hidden = !!this.missionResult || this.isPaused || this.workshopDeparture !== 'driving'
        || this.tripStartElapsed !== null || this.timeAttackIntro !== null;
    }
  }

  private updateCoinWarnings(): number {
    const entries = [
      { coin: this.buffCoin, icon: this.buffWarning },
      { coin: this.repairCoin, icon: this.repairWarning },
      { coin: this.shotCoin, icon: this.shotWarning },
      { coin: this.missionCoin, icon: this.missionWarning },
    ];
    const driving = this.workshopDeparture === 'driving' && this.tripStartElapsed === null && !this.player.isEngineBroken;
    const playerFront = driving && entries.some(({ coin }) => coin !== null)
      ? getCarFrontX(this.getPlayerTrafficState()) : Infinity;
    const rightEdge = this.cameras.main.scrollX + this.viewWidth;
    const range = SPEED_BUFF.warningDistanceMeters * PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE;
    const spacing = SPEED_BUFF.warningDiameter + 6;
    const slots = [0, 0, 0];
    let badgeShift = 0;
    entries.sort((a, b) => (a.coin?.image.x ?? Infinity) - (b.coin?.image.x ?? Infinity));
    for (const { coin, icon } of entries) {
      if (!icon) continue;
      const visible = driving && coin !== null && coin.image.x > playerFront
        && coin.image.x - playerFront <= range + 1e-6 && coin.image.x - coin.diameter / 2 > rightEdge;
      icon.setVisible(visible);
      if (visible && icon === this.missionWarning && coin) icon.setTexture(coin.type.texture);
      if (!visible || !coin) continue;
      const slot = slots[coin.lane]++;
      const y = (coin.image.y - this.cameras.main.scrollY) * this.cameraZoom;
      icon.setPosition(GAME_VIEW_WIDTH - SPEED_BUFF.warningRightInset - slot * spacing, y);
      if (Math.abs(y - GAME_VIEW_HEIGHT / 2) < 17 + SPEED_BUFF.warningDiameter / 2) {
        badgeShift = Math.max(badgeShift, SPEED_BUFF.warningDiameter + 12 + slot * spacing);
      }
    }
    return badgeShift;
  }

  private updateView(seconds = 0): void {
    this.updateRoadFocusDot();
    const tutorialMessage = this.launchTutorial === 'rev'
      ? 'Зажми ↑, чтобы поднять обороты.'
      : this.launchTutorial === 'firstGear'
        ? (this.player.currentGear === 'N'
          ? (this.launchShiftHintShown
            ? 'Удерживай стрелку в зеленой зоне и нажми A, чтобы включить первую передачу.'
            : 'Держи обороты в зелёной зоне.')
          : 'Первая передача. Зажми ↑, чтобы тронуться.')
        : this.launchTutorial === 'secondGear' || this.launchTutorial === 'thirdGear'
          ? this.getShiftTutorialMessage()
          : this.laneTutorial
            ? this.getLaneTutorialMessage()
            : this.challengeTutorial ? this.getChallengeTutorialMessage()
              : this.crashTutorial ? 'Учебная авария. Автомобиль управляется автоматически.'
                : this.launchTutorialSuccessRemaining > 0 ? 'Отлично! Объезд выполнен.' : '';
    const health = this.player.healthPercent;
    if (this.healthBar && this.displayedHealth !== health) {
      const color = health <= COLLISION_DAMAGE.heavySmokeThreshold ? 0xff5555
        : health <= COLLISION_DAMAGE.smokeThreshold ? 0xffc352 : 0x59db9f;
      this.healthBar.clear().fillStyle(0x08121c, 0.9).fillRoundedRect(20, 20, 172, 44, 9)
        .fillStyle(0x32424e).fillRoundedRect(32, 48, 148, 8, 4);
      if (health > 0) this.healthBar.fillStyle(color).fillRoundedRect(32, 48, 148 * health / 100, 8, 3);
      this.healthText?.setText(`Состояние · ${health}%`);
      this.displayedHealth = health;
    }
    const damageMessage = this.player.isEngineBroken
      ? (this.player.currentSpeed === 0 ? 'Машина сломана. Нужен ремонт' : 'Двигатель повреждён. Машина останавливается') : '';
    const departureMessage = this.workshopDeparture === 'waiting' ? (this.mobile ? 'Нажми «Газ», чтобы выехать.' : 'Нажми ↑, чтобы выехать.') : '';
    const bossMessage = this.bossApproach
      ? this.bossApproach.besideSeconds >= BOSS_APPROACH.previewSeconds
        ? `${this.bossApproach.boss.nickname ?? this.bossApproach.boss.name}${this.mobile ? '' : '\nE — начать · Q — отказаться'}` : this.bossApproach.boss.name
      : '';
    const message = this.player.isEngineBroken ? damageMessage
      : [departureMessage, tutorialMessage, this.race?.message, bossMessage, this.rewardNoticeRemaining > 0
        ? `Награда: +$${this.rewardNoticeDollars}.\nДеньги нужны для покупки машин и ремонта.` : '',
        this.coinNoticeRemaining > 0 ? this.coinNotice : '', damageMessage].filter(Boolean).join('\n');
    this.raceMessage.setText(message).setVisible(message.length > 0);
    const activeBossRace = this.bossRace && this.race?.phase === 'racing' ? this.race : null;
    this.bossGapText?.setVisible(false);
    this.opponentHealthBar?.setVisible(false);
    const draftBoss = activeBossRace?.opponent.aggressiveBoss ? activeBossRace.opponent : undefined;
    if (draftBoss || this.wakeSource) this.drawSlipstream(draftBoss, seconds);
    if (activeBossRace) {
      const body = activeBossRace.opponent.body;
      const left = this.cameras.main.scrollX;
      const behind = body.x + body.displayWidth / 2 < left;
      if (behind || body.x - body.displayWidth / 2 > left + this.viewWidth) {
        const meters = Math.round(Math.abs(body.x - this.player.body.x) / (PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE));
        this.bossGapText?.setOrigin(behind ? 0 : 1, 0.5)
          .setPosition(behind ? 16 : GAME_VIEW_WIDTH - 16, GAME_VIEW_HEIGHT / 2 - 42)
          .setText(behind ? `← ${meters} м` : `${meters} м →`).setVisible(true);
      } else {
        const width = body.displayWidth * 0.7;
        this.opponentHealthBar?.setPosition(body.x - width / 2, body.y - body.displayHeight / 2 - 10)
          .clear().fillStyle(0x08121c).fillRect(-1, -1, width + 2, 6)
          .fillStyle(0xff725e).fillRect(0, 0, width * activeBossRace.opponentHealth / 100, 4).setVisible(true);
      }
    }
    const nextBoss = BOSS_ENCOUNTERS[this.nextBossIndex];
    let bossLabel = '';
    if (activeBossRace) {
      bossLabel = `${Math.ceil(activeBossRace.remainingRaceSeconds)} с`;
    } else if (this.bossApproach) {
      bossLabel = this.bossApproach.boss.name;
    } else if (nextBoss && !this.bossRace && this.workshopDeparture === 'driving'
      && !this.player.isEngineBroken && this.tripStartElapsed === null) {
      const meters = Math.ceil(this.bossTargetMeters - this.tripDistanceMeters);
      const distance = meters <= 100 ? `${meters} м` : `${(meters / 1000).toFixed(1).replace('.', ',')} км`;
      bossLabel = meters <= 0 ? 'Босс приближается' : `Босс через ${distance}`;
    }
    this.bossTimerPanel?.setVisible(Boolean(bossLabel));
    if (bossLabel) this.bossTimerText?.setText(bossLabel);
    const destruction = this.destructionMission;
    const time = this.timedMission?.elapsed ?? destruction?.remainingSeconds;
    this.timedMissionPanel?.setVisible(time !== undefined);
    this.missionTitle?.setText(destruction ? `${MISSIONS[destruction.kind].title} · ${destruction.destroyed}` : 'СПРИНТ');
    if (time !== undefined) this.timedMissionText?.setText(`${time.toFixed(1).replace('.', ',')} с`);
    const showSlowMotion = !this.mobile && this.hasSlowMotion && this.workshopDeparture === 'driving';
    this.slowMotionText?.setVisible(showSlowMotion);
    if (showSlowMotion) {
      this.slowMotionText?.setText(`T · ${this.isSlowingTime ? 'Замедлено' : 'Замедление'} · ${this.slowMotionRemaining.toFixed(1).replace('.', ',')} с`);
    }
    const showNitro = hasNitro(playerProgress.selectedCar) && this.workshopDeparture === 'driving';
    const showFire = this.hasManualFire && this.workshopDeparture === 'driving';
    this.ammoPanel?.setVisible(showFire);
    if (showFire) this.ammoText?.setText(`${this.mobile ? 'Огонь' : 'B'} · ${this.manualCharges}/${SHOT.capacity}`);
    const nitro = this.player.remainingNitroSeconds;
    const boost = this.speedBuffRemaining;
    const timer = (time: number) => time.toFixed(1).replace('.', ',') + ' с';
    this.speedBuffPanel?.setVisible(boost > 0 || showNitro);
    if (showNitro) {
      const label = this.mobile ? 'Нитро' : 'N · Нитро';
      const charges = `${this.nitroCharges}/${NITRO.charges}`;
      if (boost) {
        this.speedBuffTitle?.setText(`БУСТ +${SPEED_BUFF.maxSpeedBonusKmh} · ${timer(boost)}`);
        this.speedBuffText?.setText(`Нитро · ${nitro ? timer(nitro) : charges}`);
      } else {
        this.speedBuffTitle?.setText(`${label} · ${nitro ? charges : '+1 за км'}`);
        this.speedBuffText?.setText(nitro ? timer(nitro) : charges);
      }
    } else if (boost) {
      this.speedBuffTitle?.setText(`БУСТ +${SPEED_BUFF.maxSpeedBonusKmh} км/ч`);
      this.speedBuffText?.setText(timer(boost));
    }
    const badgeShift = this.updateCoinWarnings();
    this.missionDistancePanel?.setPosition(GAME_VIEW_WIDTH - 100 - badgeShift,
      GAME_VIEW_HEIGHT / 2 - 17);
    const lineHalfWidth = MISSION_FINISH_LINE.cellSize * MISSION_FINISH_LINE.columns / 2;
    const lineVisible = this.missionFinishLine !== undefined
      && this.missionFinishLine.x - lineHalfWidth <= this.cameras.main.scrollX + this.viewWidth;
    if (this.missionFinishLine && this.missionFinishLine.x + lineHalfWidth < this.cameras.main.scrollX) {
      this.clearMissionFinishLine();
    } else {
      this.missionFinishLine?.setVisible(lineVisible);
    }
    this.missionDistancePanel?.setVisible(this.timedMission !== null && !lineVisible);
    if (this.timedMission) {
      const mission = this.timedMission;
      const meters = Math.max(0, Math.ceil((mission.finishX - getCarFrontX(this.getPlayerTrafficState()))
        / (PIXELS_PER_METER * OPEN_WORLD_MOVEMENT_SCALE)));
      this.missionDistanceText?.setText(`${meters} м`);
    }
    const notice = TRIP_STATS_NOTICE;
    const noticeAge = this.tripSeconds % notice.intervalSeconds;
    const showStats = this.workshopDeparture === 'driving' && this.tripSeconds >= notice.intervalSeconds
      && noticeAge < notice.displaySeconds;
    this.tripStatsPanel?.setVisible(showStats);
    if (showStats) {
      const opacity = Math.min(1, noticeAge / notice.fadeSeconds, (notice.displaySeconds - noticeAge) / notice.fadeSeconds);
      this.tripStatsPanel?.setAlpha(opacity ** 2 * (3 - 2 * opacity));
      const summary = this.getTripSummary();
      this.tripStatsText?.setText(`Путь: ${summary.distance}\nВремя: ${summary.time}`);
    }
    this.balanceText?.setText(`Баланс: $${playerProgress.money.toLocaleString('ru-RU')}`);
    const balanceColor = this.rewardNoticeRemaining > 0 ? '#22c55e' : '#ffffff';
    if (this.balanceText && this.balanceText.style.color !== balanceColor) this.balanceText.setColor(balanceColor);
    const recoveryId = playerProgress.recoveryCar;
    const recovering = recoveryId !== null && playerProgress.ownedCars[recoveryId] !== 'healthy';
    const goal = recovering
      ? playerProgress.money >= CAR_REPAIR_PRICE_DOLLARS
        ? `${PLAYER_CARS[recoveryId].name}:\nНа ремонт накоплено!\nG — гараж`
        : `Цель: восстановить ${PLAYER_CARS[recoveryId].name}\nНакопи $${CAR_REPAIR_PRICE_DOLLARS}: сейчас $${playerProgress.money.toLocaleString('ru-RU')}\nG — гараж`
      : '';
    this.recoveryGoalText?.setText(goal).setVisible(goal.length > 0);
    this.garageButton?.setVisible(!this.mobile && this.canFinishTrip());
    const camera = this.cameras.main;
    // Переиспользуем одни и те же участки дороги в обоих направлениях.
    const firstTile = Math.floor(camera.scrollX / this.tileWidth) - 1;
    this.roadTiles.forEach((bands, index) => {
      const tileIndex = firstTile + index;
      const key = tileIndex === WORKSHOP_TILE_INDEX ? 'workshop-road' : 'road';
      bands.forEach((tile, bandIndex) => {
        if (tile.texture.key !== key) tile.setTexture(key, ROAD_FRAMES[bandIndex]);
        tile.x = tileIndex * this.tileWidth;
      });
    });
    this.dashboard.update();
    this.dashboard.setRpmHighlighted(this.launchTutorial !== 'done');
    const hintsAvailable = !this.mobile && this.workshopDeparture === 'driving' && this.launchTutorial === 'done'
      && !this.laneTutorial && !this.challengeTutorial && !this.crashTutorial;
    if (!hintsAvailable) this.hintsPinned = this.hintsHovered = false;
    this.hintsButton?.setVisible(hintsAvailable);
    this.hintsButtonLabel?.setColor(this.hintsPinned ? '#facc15' : '#59dbcb');
    this.controlsHint?.setVisible(hintsAvailable && (this.hintsPinned || this.hintsHovered));
    this.controlsHint?.update(seconds);
    this.raceMessage.update(seconds);
    this.drawChallengeZone();
    this.drawHitboxes();
  }
}
