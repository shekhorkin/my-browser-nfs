import Phaser from 'phaser';
import { PlayerCar } from './PlayerCar';
import { EngineSound } from './EngineSound';
import { Dashboard } from './Dashboard';
import { Brakes } from './Brakes';
import { TrafficCar, type TrafficPlayerState, type RacePreparationZone } from './TrafficCar';
import { LaneChange } from './LaneChange';
import { playerProgress, selectStarterCar, repairSelectedCar, repairCar, selectOwnedCar } from './playerProgress';
import { PLAYER_CARS, STARTER_CAR_IDS, type PlayerCarId } from './balance/playerCarBalance';
import { OpenWorldRace, getCarFrontX, isRaceAlignmentReady } from './OpenWorldRace';
import { getRearEndPositionLimit, getRearEndImpact, isRearEndContact, getRearEndCorners } from './rearEndCollision';
import { preloadCars, TRAFFIC_SPRITES, getCarSize, setCarSprite, RARE_TRUCK_SPRITE } from './carSprites';
import {
  GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE,
  LANE_SPACING, ROAD_ASPHALT_TOP, ROAD_ASPHALT_BOTTOM, REAR_END_IMPACT,
  ROAD_LANE_COUNT, OPEN_WORLD_MOVEMENT_SCALE, OPEN_WORLD_ROAD_BUFFER_TILES,
  OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS,
  OPEN_WORLD_LAUNCH_TUTORIAL, OPEN_WORLD_LANE_TUTORIAL, OPEN_WORLD_CHALLENGE_TUTORIAL,
  OPEN_WORLD_RACE_CHALLENGE_DISTANCE, OPEN_WORLD_RACE_CHALLENGE_SECONDS, OPEN_WORLD_RACE_REWARD_RUBLES,
  OPEN_WORLD_FREE_DRIVE_HINT_SECONDS, OPEN_WORLD_OPPONENT_RETURN,
  OPEN_WORLD_RACE_PREPARATION, OPEN_WORLD_TUTORIAL_RACE, OPEN_WORLD_RACE_ALIGNMENT_ZONE,
  OPEN_WORLD_CRASH_TUTORIAL, CAR_REPAIR_PRICE_RUBLES,
  OPEN_WORLD_FRICTION, OPEN_WORLD_BRAKE_FORCE, OPEN_WORLD_BRAKE_BUILDUP_SECONDS,
  OPEN_WORLD_BRAKE_MIN_EFFICIENCY, TRAFFIC_FOLLOW_MIN_GAP, TRAFFIC_FOLLOW_ADJUST_SECONDS,
  TRAFFIC_SPEED_TOLERANCE_KMH,
  TRAFFIC_SPAWN_AHEAD_DISTANCE, CIVILIAN_TRAFFIC, RARE_TRAFFIC_TRUCK,
  OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO, OPEN_WORLD_CAMERA_CENTER_KMH, OPEN_WORLD_CAMERA_RESPONSE,
  OPEN_WORLD_CAMERA_DRIFT_START_KMH, OPEN_WORLD_CAMERA_DRIFT_FULL_KMH,
  OPEN_WORLD_CAMERA_DRIFT_AMPLITUDE, OPEN_WORLD_CAMERA_DRIFT_FREQUENCY, OPEN_WORLD_CAMERA_DRIFT_RESPONSE,
  OPEN_WORLD_CAMERA_SHIFT_FULL_KMH, OPEN_WORLD_CAMERA_SHIFT_MAX_AMPLITUDE, OPEN_WORLD_CAMERA_SHIFT_SECONDS,
  OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR,
  HUD_DEPTH, PAUSE_OVERLAY_DEPTH, PIXELS_PER_METER, KMH_PER_MPS,
} from './balance/gameBalance';
import roadUrl from '../assets/racing-track-road.png';

// Временная визуализация границ, используемых проверкой столкновений.
const DEBUG_HITBOXES = false;
const HITBOX_LINE_WIDTH = 1;
const PLAYER_HITBOX_COLOR = 0x22c55e;
const TRAFFIC_HITBOX_COLOR = 0xf97316;

export class OpenWorldScene extends Phaser.Scene {
  private player!: PlayerCar;
  private engineSound?: EngineSound;
  private playerBrakes!: Brakes;
  private preparationGas = false;
  private preparationBrake = false;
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
  private garageKey!: Phaser.Input.Keyboard.Key;
  private dashboard!: Dashboard;
  private controlsHint?: Phaser.GameObjects.Text;
  private balanceText?: Phaser.GameObjects.Text;
  private recoveryGoalText?: Phaser.GameObjects.Text;
  private garageButton?: Phaser.GameObjects.Text;
  private freeDriveHintRemaining = 0;
  private rewardNoticeRemaining = 0;
  private rewardNoticeRubles = 0;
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
  private hitboxDebug?: Phaser.GameObjects.Graphics;
  private wagerOverlay: HTMLDialogElement | null = null;
  private repairDialogOpen = false;
  private race: OpenWorldRace | null = null;
  private raceMessage!: Phaser.GameObjects.Text;
  private challengeReady = false;
  private opponentReturn: { opponent: TrafficCar; body: Phaser.GameObjects.Image; seconds: number } | null = null;
  private challenge: {
    opponent: TrafficCar; body: Phaser.GameObjects.Image; elapsed: number; accepted: boolean | null;
  } | null = null;
  private isPaused = false;
  private laneHoldDirection: -1 | 1 | null = null;
  private laneHoldSeconds = 0;
  private tileWidth = 0;
  private roadTiles: Phaser.GameObjects.Image[][] = [];
  private cameraOffsetX = 0;
  private cameraTime = 0;
  private cameraDriftStrength = 0;
  private cameraShift: { elapsed: number; amplitude: number } | null = null;
  private readonly rearEndContacts = new Set<Phaser.GameObjects.Image>();
  private readonly collisionShakes = new Map<Phaser.GameObjects.Image, {
    elapsed: number; seconds: number; amplitude: number; originX: number; originY: number;
  }>();

  constructor() {
    super('OpenWorldScene');
  }

  preload(): void {
    EngineSound.preload(this);
    preloadCars(this);
    if (!this.textures.exists('road')) this.load.image('road', roadUrl);
    Dashboard.preload(this);
  }

  create(): void {
    const width = GAME_VIEW_WIDTH;
    const height = GAME_VIEW_HEIGHT;
    this.cameras.main.setOrigin(0, 0).setZoom(GAME_RENDER_SCALE);
    this.isPaused = false;
    this.rewardNoticeRemaining = 0;
    this.rewardNoticeRubles = 0;
    this.rewardedRace = null;
    this.freeDriveHintRemaining = 0;
    this.launchTutorial = playerProgress.tutorialCompleted || playerProgress.ownedCars[playerProgress.selectedCar] === 'broken'
      ? 'done' : 'rev';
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
    this.repairDialogOpen = false;
    this.race = null;
    this.challengeReady = false;
    this.challenge = null;
    this.opponentReturn = null;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.closeWagerDialog, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.clearCollisionEffects, this);
    this.laneHoldDirection = null;
    this.laneHoldSeconds = 0;
    this.cameras.main.setScroll(0, 0);

    this.createRoad();
    this.playerBrakes = new Brakes();
    this.preparationGas = this.preparationBrake = false;
    this.player = new PlayerCar(
      this, width / 2, height / 2, this.playerBrakes, OPEN_WORLD_MOVEMENT_SCALE
    );
    this.engineSound = new EngineSound(this, this.player);
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.updateEngineSound, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroyEngineSound, this);
    if (playerProgress.freeDriveHintPending && !this.player.isEngineBroken) {
      this.freeDriveHintRemaining = OPEN_WORLD_FREE_DRIVE_HINT_SECONDS;
      playerProgress.freeDriveHintPending = false;
    }
    this.laneChange = new LaneChange(this.player, height);
    this.cameraOffsetX = this.getCameraOffset(0);
    this.cameraTime = 0;
    this.cameraDriftStrength = 0;
    this.cameraShift = null;

    this.controlsHint = this.add.text(width / 2, 20,
      `↑ — газ | ↓ — тормоз | ← / → — перестроение\nA — передача выше | Z — ниже | R — начать заново\nF — аварийки (вызов: ${OPEN_WORLD_RACE_CHALLENGE_SECONDS} с рядом) | G — гараж | P — пауза | Esc — меню`, {
        resolution: GAME_RENDER_SCALE,
        fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#ffffff',
        backgroundColor: '#0f172a', padding: { x: 12, y: 8 }, align: 'center',
      }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.dashboard = new Dashboard(this, this.player);
    this.balanceText = this.add.text(width - 20, height - 20, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '20px', color: '#ffffff',
      backgroundColor: '#0f172a', padding: { x: 10, y: 6 },
    }).setOrigin(1).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.recoveryGoalText = this.add.text(20, height - 20, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '16px', color: '#facc15',
      backgroundColor: '#0f172a', padding: { x: 10, y: 6 }, wordWrap: { width: 240 },
    }).setOrigin(0, 1).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.garageButton = this.add.text(width - 20, height - 76, 'Гараж [G]', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#ffffff',
      backgroundColor: '#0369a1', padding: { x: 12, y: 8 },
    }).setOrigin(1).setScrollFactor(0).setDepth(HUD_DEPTH)
      .setInteractive({ useHandCursor: true }).on('pointerdown', () => this.openGarageDialog());
    this.raceMessage = this.add.text(width / 2, 130, '', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#ffffff',
      backgroundColor: '#0f172a', padding: { x: 12, y: 8 }, align: 'center',
      wordWrap: { width: width - 80 },
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);

    const shade = this.add.rectangle(0, 0, width, height, 0x000000, 0.65).setOrigin(0);
    const pauseText = this.add.text(width / 2, height / 2, 'Пауза\nP — продолжить\nR — начать заново', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '32px', color: '#ffffff', align: 'center',
    }).setOrigin(0.5);
    this.pauseOverlay = this.add.container(0, 0, [shade, pauseText])
      .setScrollFactor(0).setDepth(PAUSE_OVERLAY_DEPTH).setVisible(false);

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
    this.garageKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.G);
    this.garageKey.reset();
    this.updateCamera(0);
    // До учебных переключений дорога пустая, затем появится одна машина для объезда.
    this.traffic = [];
    this.trafficSpawnRemaining = Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.spawnMinSeconds, CIVILIAN_TRAFFIC.spawnMaxSeconds);
    this.hitboxDebug = DEBUG_HITBOXES ? this.add.graphics().setDepth(HUD_DEPTH - 1) : undefined;
    this.updateView();
    this.openRepairDialog();
  }

  private updateEngineSound(_time: number, delta: number): void {
    const gas = this.isAutomaticRacePreparation ? this.preparationGas : this.cursors.up.isDown;
    this.engineSound?.update(delta / 1000, gas, this.isPaused || this.wagerOverlay !== null);
  }

  private destroyEngineSound(): void {
    this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.updateEngineSound, this);
    this.engineSound?.destroy();
    this.engineSound = undefined;
  }

  update(_time: number, delta: number): void {
    const menuPressed = Phaser.Input.Keyboard.JustDown(this.menuKey);
    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey);
    const restartPressed = Phaser.Input.Keyboard.JustDown(this.restartKey);
    const shiftUp = Phaser.Input.Keyboard.JustDown(this.shiftUpKey);
    const shiftDown = Phaser.Input.Keyboard.JustDown(this.shiftDownKey);
    const markerLightsPressed = Phaser.Input.Keyboard.JustDown(this.markerLightsKey);
    const garagePressed = Phaser.Input.Keyboard.JustDown(this.garageKey);
    const gasPressed = this.cursors ? Phaser.Input.Keyboard.JustDown(this.cursors.up) : false;
    // Забираем нажатия и в окне ставки, чтобы они не выполнились после закрытия.
    if (this.wagerOverlay) {
      if (menuPressed) {
        const resultDialog = this.repairDialogOpen || this.isTutorialRace && this.race?.phase === 'finished';
        this.closeWagerDialog();
        if (resultDialog) this.scene.start('MenuScene');
      }
      return;
    }
    if (menuPressed) {
      this.scene.start('MenuScene');
      return;
    }
    if (restartPressed) {
      this.scene.restart();
      return;
    }
    if (pausePressed) {
      this.isPaused = !this.isPaused;
      this.pauseOverlay.setVisible(this.isPaused);
      if (this.isPaused) this.cameras.main.shakeEffect.reset();
    }
    if (this.isPaused || pausePressed) return;
    if (garagePressed) {
      this.openGarageDialog();
      if (this.wagerOverlay) return;
    }

    if (markerLightsPressed && this.launchTutorial === 'done' && !this.laneTutorial && !this.crashTutorial) {
      if (!this.challengeTutorial || this.challengeTutorial.phase === 'invite' && this.isInChallengeZone()) {
        this.player.toggleMarkerLights();
        if (!this.challenge || this.challenge.accepted === null) this.challengeReady = this.player.areMarkerLightsEnabled;
      }
    }
    let remaining = delta / 1000;
    let nextShiftUp = shiftUp;
    let nextShiftDown = shiftDown;
    let nextGasPressed = gasPressed;
    do {
      // Старт и финиш могут попасть внутрь кадра: движение до и после них считаем отдельно.
      const seconds = Math.min(remaining, this.race?.secondsToBoundary ?? remaining);
      this.updateWorld(seconds, nextShiftUp, nextShiftDown, nextGasPressed);
      remaining -= seconds;
      nextShiftUp = nextShiftDown = false;
      nextGasPressed = false;
    } while (remaining > 0 && !this.wagerOverlay);
    this.updateView();
    this.openRepairDialog();
  }

  private updateWorld(seconds: number, shiftUp: boolean, shiftDown: boolean, gasPressed = false): void {
    const step = OPEN_WORLD_RACE_PREPARATION.speedControlStepSeconds;
    if (this.race?.isPreparing && seconds > step) {
      let nextShiftUp = shiftUp;
      let nextShiftDown = shiftDown;
      let nextGasPressed = gasPressed;
      for (let remaining = seconds; remaining > 0 && !this.wagerOverlay;) {
        const part = Math.min(step, remaining, this.race?.secondsToBoundary ?? Infinity);
        this.updateWorld(part, nextShiftUp, nextShiftDown, nextGasPressed);
        nextShiftUp = nextShiftDown = false;
        nextGasPressed = false;
        remaining = Math.max(0, remaining - part);
      }
      return;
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
    this.updateCollisionShakes(seconds);
    const allowSpawning = !this.laneTutorial && !this.challengeTutorial && (this.race?.allowSpawning ?? true);
    const gas = this.cursors.up.isDown;
    const brake = this.cursors.down.isDown;
    const holdLanes = this.race?.phase === 'staging' || this.race?.phase === 'waiting';
    const laneUp = !holdLanes && this.cursors.left.isDown;
    const laneDown = !holdLanes && this.cursors.right.isDown;
    const previousGear = this.player.currentGear;
    const shiftKmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const laneDirection = laneUp === laneDown ? null : laneUp ? -1 : 1;
    if (laneDirection !== this.laneHoldDirection) {
      this.laneHoldDirection = laneDirection;
      this.laneHoldSeconds = 0;
    }
    if (laneDirection !== null) {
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
    if (this.isAutomaticRacePreparation) this.updatePlayerPreparation(seconds);
    else {
      this.preparationGas = this.preparationBrake = false;
      this.playerBrakes.forceMultiplier = 1;
      this.laneChange.update(seconds, gas, brake, shiftUp, shiftDown);
    }
    if (this.player.currentGear !== previousGear) this.startCameraShift(shiftKmh);
    this.updateCamera(seconds);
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
    const trafficStates = trafficBefore.map(({ state }) => state);
    const preparationZone = this.getRacePreparationZone();
    this.traffic.forEach((car, index) => {
      const previousBody = car.body;
      // Позиции берём в начале кадра; начатое перестроение сразу резервирует обе полосы.
      const others = this.traffic.flatMap((other, otherIndex) => otherIndex === index ? [] : [{
        ...trafficStates[otherIndex], occupiedLanes: other.state.occupiedLanes,
      }]);
      car.update(seconds, this.cameras.main.scrollX, GAME_VIEW_WIDTH, trafficPlayer, others, !preparing,
        car === this.race?.opponent ? undefined : preparationZone);
      // Повторный спаун сразу занимает новое место и для следующей машины в этом кадре.
      if (car.body !== previousBody) trafficStates[index] = car.state;
    });
    if (this.resolveRearEndContacts(trafficPlayer, trafficBefore)) this.updateCamera(0);
    this.player.updateMarkerLights(seconds);
    this.player.updateExhaust(seconds);
    this.player.updateEngineSmoke(seconds);
    this.traffic = this.traffic.filter(car => {
      if (this.laneTutorial?.cars.includes(car) || car === this.challengeTutorial?.opponent
        || car === this.race?.opponent || !car.hasExpired || !car.isCivilian && !preparing) return true;
      car.destroy();
      return false;
    });
    if (this.player.isEngineBroken) this.race?.forfeit();
    this.race?.update(this.getPlayerTrafficState(), this.traffic, seconds, gasPressed);
    if (this.isTutorialRace && this.race?.phase === 'finished' && this.race.result === 'win'
      && !playerProgress.tutorialRewardClaimed) {
      playerProgress.money += OPEN_WORLD_TUTORIAL_RACE.rewardRubles;
      playerProgress.tutorialRewardClaimed = true;
      this.rewardNoticeRemaining = OPEN_WORLD_TUTORIAL_RACE.rewardMessageSeconds;
      this.rewardNoticeRubles = OPEN_WORLD_TUTORIAL_RACE.rewardRubles;
    }
    if (!this.isTutorialRace && this.race?.phase === 'finished' && this.race.result === 'win'
      && this.rewardedRace !== this.race) {
      this.rewardedRace = this.race;
      playerProgress.money += OPEN_WORLD_RACE_REWARD_RUBLES;
      this.rewardNoticeRubles = OPEN_WORLD_RACE_REWARD_RUBLES;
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
      this.isTutorialRace = false;
    }
    const wasLaneTutorial = this.laneTutorial !== null;
    this.updateLaneTutorial();
    if (allowSpawning) this.updateTrafficSpawning(seconds);
    if (!wasLaneTutorial) this.updateChallenge(seconds);
  }

  private get isAutomaticRacePreparation(): boolean {
    return (this.race?.phase === 'clearing' || this.race?.phase === 'staging' || this.race?.phase === 'waiting') && !this.player.isEngineBroken;
  }

  private updatePlayerPreparation(seconds: number): void {
    const settings = OPEN_WORLD_RACE_PREPARATION;
    const aligning = this.race?.phase === 'staging' || this.race?.phase === 'waiting';
    const alignmentKmh = aligning && this.race
      ? Phaser.Math.Clamp((getCarFrontX(this.race.opponent.state) - getCarFrontX(this.getPlayerTrafficState()))
        / settings.alignmentResponseSeconds / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS,
        -settings.alignmentMaxAdjustmentKmh, settings.alignmentMaxAdjustmentKmh) : 0;
    const cruiseSpeed = Math.min((settings.startKmh + alignmentKmh) / KMH_PER_MPS * PIXELS_PER_METER,
      this.player.maximumForwardSpeed);
    let targetSpeed = cruiseSpeed;
    const own = this.getPlayerTrafficState();
    // Планируем торможение с запасом на нарастание давления и нагрев тормозов.
    const deceleration = (OPEN_WORLD_FRICTION + OPEN_WORLD_BRAKE_FORCE
      * Math.min(this.playerBrakes.efficiency, OPEN_WORLD_BRAKE_MIN_EFFICIENCY)) * OPEN_WORLD_MOVEMENT_SCALE;
    const delay = OPEN_WORLD_BRAKE_BUILDUP_SECONDS;
    for (const car of this.traffic) {
      const other = car.state;
      if (other.x <= own.x || !other.occupiedLanes.some(lane => own.occupiedLanes.includes(lane))) continue;
      const gap = other.x - own.x - (other.length + own.length) / 2;
      const distance = Math.max(0, gap - TRAFFIC_FOLLOW_MIN_GAP);
      const leaderSpeed = Math.max(0, other.speedX);
      const leaderStop = leaderSpeed ** 2 / (2 * (OPEN_WORLD_FRICTION
        + OPEN_WORLD_BRAKE_FORCE * (other.brakeMultiplier ?? 1)) * OPEN_WORLD_MOVEMENT_SCALE);
      const available = distance + (other.braking ? leaderStop : 0);
      const closingLimit = Math.sqrt((deceleration * delay) ** 2 + 2 * deceleration * available) - deceleration * delay;
      const safeSpeed = other.braking ? closingLimit : leaderSpeed + closingLimit;
      const approachSpeed = leaderSpeed + distance / TRAFFIC_FOLLOW_ADJUST_SECONDS;
      targetSpeed = Math.min(targetSpeed, Math.max(0, Math.min(safeSpeed, approachSpeed)) / OPEN_WORLD_MOVEMENT_SCALE);
    }
    const toleranceKmh = aligning ? settings.alignmentControlToleranceKmh : TRAFFIC_SPEED_TOLERANCE_KMH;
    const tolerance = toleranceKmh / KMH_PER_MPS * PIXELS_PER_METER;
    const difference = targetSpeed - this.player.currentSpeed;
    this.preparationBrake = this.player.currentSpeed < 0 || difference < -tolerance
      || targetSpeed === 0 && this.player.currentSpeed > 0;
    this.preparationGas = !this.preparationBrake && difference > tolerance && this.player.currentGear !== 'R';
    this.playerBrakes.forceMultiplier = this.preparationBrake && targetSpeed >= cruiseSpeed
      ? settings.brakeForceMultiplier : 1;
    const shiftUp = this.player.currentGear === 'N'
      || this.player.currentGear === 'R' && this.player.currentSpeed === 0
      || this.preparationGas && this.player.shouldShiftUp;
    const previousSpeed = this.player.currentSpeed;
    this.laneChange.update(seconds, this.preparationGas, this.preparationBrake, shiftUp, this.player.shouldShiftDown);
    if (previousSpeed <= targetSpeed && this.player.currentSpeed > targetSpeed) {
      // Ограничиваем только новый разгон: накопленная избыточная скорость по-прежнему гасится тормозами.
      const excess = this.player.currentSpeed - targetSpeed;
      this.player.limitForwardSpeed(targetSpeed);
      this.player.body.x -= excess * seconds * OPEN_WORLD_MOVEMENT_SCALE;
    }
  }

  private updateLaunchTutorial(seconds: number, shiftUp: boolean): boolean {
    const gas = this.cursors.up.isDown;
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
    const cars = lanes.map((spawnLane, index) => new TrafficCar(this, this.cameras.main.scrollX, GAME_VIEW_WIDTH, spawnLane,
      { sprite: index === 0 ? settings.sprite : settings.secondSprite, x: this.player.body.x + settings.minimumSpawnDistance }));
    const speedKmh = Math.min(Math.max(settings.minimumSpeedKmh, playerKmh - settings.speedDifferenceKmh),
      ...cars.map(car => car.maximumRaceKmh));
    cars.forEach(car => car.setTutorialSpeed(speedKmh));
    const closingSpeed = Math.max(0, this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE - cars[0].state.speedX);
    const maximumLength = Math.max(...cars.map(car => car.body.displayWidth));
    const reactionSeconds = double ? settings.doubleReactionSeconds : settings.reactionSeconds;
    const x = Math.max(
      this.cameras.main.scrollX + GAME_VIEW_WIDTH + TRAFFIC_SPAWN_AHEAD_DISTANCE + maximumLength / 2,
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
    const x = this.cameras.main.scrollX + GAME_VIEW_WIDTH + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
    const opponent = new TrafficCar(this, this.cameras.main.scrollX, GAME_VIEW_WIDTH, lane === 0 ? 1 : lane - 1,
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
    const aligning = this.race && (this.race.phase === 'staging' || this.race.phase === 'waiting' || this.race.phase === 'countdown') ? this.race.opponent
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

  private resolveRearEndContacts(
    playerBefore: TrafficPlayerState,
    trafficBefore: { car: TrafficCar; body: Phaser.GameObjects.Image; state: TrafficPlayerState }[]
  ): boolean {
    const playerAfter = this.getPlayerTrafficState();
    let touching = false;
    for (const { car, body, state } of trafficBefore) {
      // Возрождение бота за экраном не является движением через игрока.
      if (car.body !== body) continue;
      const botAfter = car.state;
      const maximumX = getRearEndPositionLimit(playerBefore, playerAfter, state, botAfter);
      if (maximumX === null) continue;
      if (!this.rearEndContacts.has(body)) {
        // Берём скорости до ограничения от контакта, в единицах спидометра.
        const closingKmh = Math.max(0, playerAfter.speedX - botAfter.speedX)
          / OPEN_WORLD_MOVEMENT_SCALE / PIXELS_PER_METER * KMH_PER_MPS;
        this.playCollisionEffect(body, closingKmh);
        this.rearEndContacts.add(body);
      }
      this.player.body.x = Math.min(this.player.body.x, maximumX);
      this.player.limitForwardSpeed(botAfter.speedX / OPEN_WORLD_MOVEMENT_SCALE);
      touching = true;
    }
    const playerNow = this.getPlayerTrafficState();
    for (const body of this.rearEndContacts) {
      const car = this.traffic.find(candidate => candidate.body === body);
      if (!car || !isRearEndContact(playerNow, car.state, REAR_END_IMPACT.contactReleaseGap)) {
        this.rearEndContacts.delete(body);
      }
    }
    return touching;
  }

  private playCollisionEffect(bot: Phaser.GameObjects.Image, closingKmh: number): void {
    if (this.laneTutorial || this.challengeTutorial || this.isTutorialRace) return;
    const impact = getRearEndImpact(closingKmh, REAR_END_IMPACT);
    const settings = REAR_END_IMPACT[impact];
    this.cameras.main.shake(settings.cameraSeconds * 1000, settings.cameraIntensity, true);
    if (impact !== 'light') this.startCollisionShake(bot, settings);
    if (impact === 'medium') {
      this.startCollisionShake(this.player.body, settings);
      this.player.applyCollisionDamage();
    } else if (impact === 'strong') {
      this.player.breakEngine();
    }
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
    opponent.relocateAhead(left + GAME_VIEW_WIDTH,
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
    return car.body.x + halfLength >= cameraLeft && car.body.x - halfLength <= cameraLeft + GAME_VIEW_WIDTH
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
        race.update(this.getPlayerTrafficState(), this.traffic);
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
          this.openWagerDialog(pending.opponent, isTutorial);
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
    const request = this.challenge ??= { opponent, body: opponent.body, elapsed: 0, accepted: null };
    request.elapsed += seconds;
    if (request.elapsed < OPEN_WORLD_RACE_CHALLENGE_SECONDS) return;
    request.accepted = opponent.replyToChallenge(tutorial?.opponent === opponent);
    if (tutorial) tutorial.phase = 'reply';
    this.challengeReady = false;
  }

  private openWagerDialog(opponent: TrafficCar, tutorial = false): void {
    if (this.wagerOverlay) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog';
    dialog.setAttribute('aria-labelledby', 'wager-title');
    dialog.innerHTML = `
      <h2 id="wager-title">Вызов на гонку</h2>
      <img class="wager-car" alt="Выбранный соперник" draggable="false">
      <p class="wager-stake">${tutorial ? 'Учебная гонка — без ставки' : `Без взноса. Победа: +${OPEN_WORLD_RACE_REWARD_RUBLES} ₽`}</p>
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
          if (tutorial) this.beginTutorialRace(opponent);
          else {
            this.race = new OpenWorldRace(opponent);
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

  private beginTutorialRace(opponent: TrafficCar): OpenWorldRace {
    opponent.setTutorialSpeed(null);
    opponent.setTutorialRaceBalance(this.player.maximumForwardSpeed / PIXELS_PER_METER * KMH_PER_MPS);
    this.race = new OpenWorldRace(opponent);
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
      <p>Баланс: ${playerProgress.money.toLocaleString('ru-RU')} ₽. Деньги нужны для покупки машин и ремонта.</p>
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
      opponent?.update(step, this.cameras.main.scrollX, GAME_VIEW_WIDTH, playerBefore, [], false);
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
          this.player.update(remaining, this.cursors.up.isDown, this.cursors.down.isDown, false, false);
          opponent?.update(remaining, this.cameras.main.scrollX, GAME_VIEW_WIDTH, this.getPlayerTrafficState(), [], false);
          this.updateCollisionShakes(remaining);
          this.updateCamera(remaining);
        }
        break;
      }
      if (tutorial.phase === 'prepare' && !this.laneChange.isActive && !this.player.isShifting
        && Math.abs(kmh - settings.playerKmh) <= settings.speedToleranceKmh) {
        const size = getCarSize(this, settings.sprite);
        const x = this.cameras.main.scrollX + GAME_VIEW_WIDTH + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
        const car = new TrafficCar(this, this.cameras.main.scrollX, GAME_VIEW_WIDTH, this.laneChange.lane,
          { sprite: settings.sprite, x });
        car.setTutorialSpeed(settings.playerKmh - settings.approachDifferenceKmh);
        tutorial.opponent = car;
        tutorial.phase = 'approach';
        this.traffic.push(car);
      } else if (tutorial.phase === 'approach' && opponent) {
        const right = this.cameras.main.scrollX + GAME_VIEW_WIDTH - settings.screenMargin;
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

  private openRepairDialog(): void {
    if (this.wagerOverlay || !this.player?.isEngineBroken || this.player.currentSpeed !== 0) return;
    const brokenId = playerProgress.selectedCar;
    const missingMoney = Math.max(0, CAR_REPAIR_PRICE_RUBLES - playerProgress.money);
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog repair-dialog';
    dialog.setAttribute('aria-labelledby', 'repair-title');
    dialog.innerHTML = `
      <h2 id="repair-title">Машина сломана</h2>
      <p>${PLAYER_CARS[brokenId].name} останется в гараже до ремонта.</p>
      <p class="wager-stake">Баланс: ${playerProgress.money.toLocaleString('ru-RU')} ₽</p>
      <div class="wager-actions">
        <button type="button" ${missingMoney > 0 ? 'disabled' : ''}>Ремонт — ${CAR_REPAIR_PRICE_RUBLES} ₽</button>
      </div>
      ${missingMoney > 0 ? `<p>На ремонт не хватает ${missingMoney.toLocaleString('ru-RU')} ₽. Выбери другую машину, чтобы продолжить.</p>` : ''}
      <div class="starter-cars">
        ${STARTER_CAR_IDS.map(id => {
          const car = PLAYER_CARS[id];
          const condition = playerProgress.ownedCars[id];
          const needsRepair = condition === 'broken' && car.purchasePriceRubles > 0;
          const price = condition === undefined ? car.purchasePriceRubles : 0;
          const unavailable = needsRepair || playerProgress.money < price;
          const label = needsRepair ? 'Нужен ремонт' : car.purchasePriceRubles === 0 ? 'Получить бесплатно'
            : price > 0 ? `Купить за ${price} ₽` : 'Выбрать';
          return `<article class="starter-car">
            <h3>${car.name}</h3>
            <img src="${car.image}" alt="${car.name}" width="240" height="120" draggable="false">
            <p>${car.maxKmh} км/ч · ${car.purchasePriceRubles === 0 ? 'Бесплатно' : condition === undefined ? `${price} ₽` : 'Уже в гараже'}</p>
            ${condition === 'damaged' ? '<p>Есть повреждения</p>' : ''}
            <div class="wager-actions"><button type="button" ${unavailable ? 'disabled' : ''}>${label}</button></div>
          </article>`;
        }).join('')}
      </div>
      <p class="wager-hint">Сломанная машина сохранится. После выбора ты вернёшься в открытый мир.</p>
      <div class="wager-actions">
        <button type="button" ${this.canOpenGarage() ? '' : 'disabled'}>Гараж</button>
        <button type="button">В меню</button>
      </div>
      <p class="wager-hint">Esc — меню</p>
    `;
    const leave = () => {
      if (this.wagerOverlay !== dialog) return;
      this.closeWagerDialog();
      this.scene.start('MenuScene');
    };
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('click', () => {
        if (this.wagerOverlay !== dialog || playerProgress.selectedCar !== brokenId) return;
        if (index === STARTER_CAR_IDS.length + 1) {
          this.closeWagerDialog();
          this.openGarageDialog();
          return;
        }
        if (index === STARTER_CAR_IDS.length + 2) {
          leave();
          return;
        }
        const success = index === 0 ? repairSelectedCar() : selectStarterCar(STARTER_CAR_IDS[index - 1]);
        this.closeWagerDialog();
        if (success) this.scene.restart();
        else this.openRepairDialog();
      });
    });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
    document.body.append(dialog);
    this.wagerOverlay = dialog;
    this.repairDialogOpen = true;
    dialog.showModal();
  }

  private canOpenGarage(): boolean {
    return !this.wagerOverlay && !this.isPaused && this.launchTutorial === 'done'
      && !this.laneTutorial && !this.challengeTutorial && !this.crashTutorial
      && (!this.race || this.race.phase === 'finished');
  }

  private openGarageDialog(): void {
    if (!this.canOpenGarage()) return;
    const ids = Object.keys(playerProgress.ownedCars) as PlayerCarId[];
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog repair-dialog garage-dialog';
    dialog.setAttribute('aria-labelledby', 'garage-title');
    dialog.innerHTML = `
      <h2 id="garage-title">Гараж</h2>
      <p class="wager-stake">Баланс: ${playerProgress.money.toLocaleString('ru-RU')} ₽</p>
      <p>Ремонт — ${CAR_REPAIR_PRICE_RUBLES} ₽. Восстанови машину и выезжай на ней в открытый мир.</p>
      <div class="starter-cars">
        ${ids.map(id => {
          const car = PLAYER_CARS[id];
          const condition = playerProgress.ownedCars[id];
          const current = id === playerProgress.selectedCar;
          const status = condition === 'broken' ? 'Сломана' : condition === 'damaged' ? 'Повреждена' : 'Исправна';
          const unavailable = condition === 'healthy' || playerProgress.money < CAR_REPAIR_PRICE_RUBLES;
          return `<article class="starter-car">
            <h3>${car.name}</h3>
            <img src="${car.image}" alt="${car.name}" width="240" height="120" draggable="false">
            <p>${status}${current ? ' · Выбрана' : ''}</p>
            ${id === playerProgress.recoveryCar ? '<p>Машина из обучения</p>' : ''}
            <div class="garage-car-actions wager-actions">
              <button type="button" ${current || condition === 'broken' ? 'disabled' : ''}>Выбрать</button>
              <button type="button" ${unavailable ? 'disabled' : ''}>Починить и выехать — ${CAR_REPAIR_PRICE_RUBLES} ₽</button>
            </div>
          </article>`;
        }).join('')}
      </div>
      <div class="wager-actions"><button type="button">Продолжить езду</button></div>
      <p class="wager-hint">Esc — закрыть гараж</p>
    `;
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('click', () => {
        if (this.wagerOverlay !== dialog) return;
        if (index === ids.length * 2) {
          this.closeWagerDialog();
          return;
        }
        const id = ids[Math.floor(index / 2)];
        const success = index % 2 === 0 ? selectOwnedCar(id) : repairCar(id) && selectOwnedCar(id);
        this.closeWagerDialog();
        if (success) this.scene.restart();
        else this.openGarageDialog();
      });
    });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.closeWagerDialog(); });
    document.body.append(dialog);
    this.wagerOverlay = dialog;
    dialog.showModal();
  }

  private closeWagerDialog(): void {
    this.wagerOverlay?.close();
    this.wagerOverlay?.remove();
    this.wagerOverlay = null;
    this.repairDialogOpen = false;
    // Не переносим нажатия из окна обратно в управление машиной и паузой.
    for (const key of [this.menuKey, this.pauseKey, this.restartKey, this.shiftUpKey, this.shiftDownKey, this.markerLightsKey, this.garageKey]) key?.reset();
  }

  private getPlayerTrafficState(): TrafficPlayerState {
    const gas = this.isAutomaticRacePreparation ? this.preparationGas : this.cursors.up.isDown;
    const brake = this.isAutomaticRacePreparation ? this.preparationBrake : this.cursors.down.isDown;
    return {
      x: this.player.body.x, y: this.player.body.y,
      speedX: this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE,
      length: this.player.body.displayWidth, width: this.player.body.displayHeight,
      angle: this.player.body.angle, occupiedLanes: this.laneChange.occupiedLanes,
      braking: brake && !gas, coasting: !gas && !brake,
      brakeMultiplier: this.isAutomaticRacePreparation ? this.playerBrakes.forceMultiplier : 1,
    };
  }

  private getRacePreparationZone(): RacePreparationZone | undefined {
    if (!this.race?.isPreparing) return undefined;
    const player = this.getPlayerTrafficState();
    const opponent = this.race.opponent.state;
    const occupied = [...player.occupiedLanes, ...opponent.occupiedLanes];
    let firstLane = Math.min(...occupied);
    let lastLane = Math.max(...occupied);
    // Пока машины в одной полосе, сохраняем соседние варианты для выравнивания.
    if (firstLane === lastLane) {
      firstLane = Math.max(0, firstLane - 1);
      lastLane = Math.min(ROAD_LANE_COUNT - 1, lastLane + 1);
    }
    return {
      minX: Math.min(player.x - player.length / 2, opponent.x - opponent.length / 2)
        - OPEN_WORLD_RACE_PREPARATION.trafficBehindClearance,
      maxX: Math.max(player.x + player.length / 2, opponent.x + opponent.length / 2)
        + OPEN_WORLD_RACE_PREPARATION.trafficAheadClearance,
      minSpeedX: Math.min(player.speedX, opponent.speedX),
      maxSpeedX: Math.max(player.speedX, opponent.speedX),
      lanes: Array.from({ length: lastLane - firstLane + 1 }, (_, index) => firstLane + index),
    };
  }

  private updateTrafficSpawning(seconds: number): void {
    if (this.race && !this.race.allowSpawning) return;
    this.trafficSpawnRemaining = Math.max(0, this.trafficSpawnRemaining - seconds);
    if (this.trafficSpawnRemaining > 0) return;
    this.trafficSpawnRemaining = CIVILIAN_TRAFFIC.spawnRetrySeconds;
    if (this.traffic.filter(car => car.isCivilian).length >= CIVILIAN_TRAFFIC.maxCars) return;

    const rareTruck = this.spawnsUntilRareTruck <= 1;
    const sprite = rareTruck ? 'traffic-truck-gray' : TRAFFIC_SPRITES[Phaser.Math.Between(0, TRAFFIC_SPRITES.length - 1)];
    const size = getCarSize(this, sprite);
    const cameraLeft = this.cameras.main.scrollX;
    const x = this.player.currentSpeed === 0
      ? cameraLeft - TRAFFIC_SPAWN_AHEAD_DISTANCE - size.width / 2
      : cameraLeft + GAME_VIEW_WIDTH + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
    const vehicles = [this.getPlayerTrafficState(), ...this.traffic.map(car => car.state)];
    const firstLane = Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
    const lanes = Array.from({ length: ROAD_LANE_COUNT }, (_, index) => (firstLane + index) % ROAD_LANE_COUNT);
    const zone = this.getRacePreparationZone();
    const lane = lanes.find(lane => !(zone && zone.lanes.includes(lane)
      && x + size.width / 2 >= zone.minX && x - size.width / 2 <= zone.maxX)
      && vehicles.every(vehicle => !vehicle.occupiedLanes.includes(lane)
        || Math.abs(vehicle.x - x) > (vehicle.length + size.width) / 2 + CIVILIAN_TRAFFIC.spawnClearance));
    if (lane === undefined) return;

    const car = new TrafficCar(this, cameraLeft, GAME_VIEW_WIDTH, lane, { sprite, x });
    if (rareTruck) setCarSprite(car.body, RARE_TRUCK_SPRITE);
    this.traffic.push(car);
    this.spawnsUntilRareTruck = rareTruck
      ? Phaser.Math.Between(RARE_TRAFFIC_TRUCK.minSpawns, RARE_TRAFFIC_TRUCK.maxSpawns)
      : this.spawnsUntilRareTruck - 1;
    this.trafficSpawnRemaining = Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.spawnMinSeconds, CIVILIAN_TRAFFIC.spawnMaxSeconds);
  }

  private updateCamera(seconds: number): void {
    const kmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const framingBlend = 1 - Math.exp(-OPEN_WORLD_CAMERA_RESPONSE * seconds);
    this.cameraOffsetX += (this.getCameraOffset(kmh) - this.cameraOffsetX) * framingBlend;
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
    this.cameras.main.scrollX = this.player.body.x - GAME_VIEW_WIDTH / 2
      + this.cameraOffsetX + drift + this.updateCameraShift(seconds);
  }

  private getCameraOffset(kmh: number): number {
    const progress = Phaser.Math.Clamp(kmh / OPEN_WORLD_CAMERA_CENTER_KMH, 0, 1);
    // Положительное смещение камеры оставляет машину слева; целевое смещение на пороге нулевое.
    return GAME_VIEW_WIDTH * OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO * (1 - progress);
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
    const texture = this.textures.get('road');
    const source = texture.getSourceImage();
    if (!texture.has('asphalt')) {
      texture.add('upper', 0, 0, 0, source.width, ROAD_ASPHALT_TOP);
      texture.add('asphalt', 0, 0, ROAD_ASPHALT_TOP, source.width, ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
      texture.add('lower', 0, 0, ROAD_ASPHALT_BOTTOM, source.width, source.height - ROAD_ASPHALT_BOTTOM);
    }
    const roadHeight = LANE_SPACING * ROAD_LANE_COUNT;
    const vergeHeight = (height - roadHeight) / 2;
    this.tileWidth = source.width * roadHeight / (ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
    const bands = [
      { frame: 'upper', y: 0, height: vergeHeight },
      { frame: 'asphalt', y: vergeHeight, height: roadHeight },
      { frame: 'lower', y: vergeHeight + roadHeight, height: vergeHeight },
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

  private updateView(): void {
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
    const maximumKmh = this.player.maximumForwardSpeed / PIXELS_PER_METER * KMH_PER_MPS;
    const damageMessage = this.player.isEngineBroken
      ? (this.player.currentSpeed === 0 ? 'Машина сломана. Нужен ремонт. Esc — меню' : 'Двигатель повреждён. Машина останавливается')
      : this.player.hasCollisionDamage
        ? `Повреждение: максимум ${Math.round(maximumKmh)} км/ч, переключения замедлены` : '';
    const message = this.player.isEngineBroken ? damageMessage
      : [tutorialMessage, this.race?.message, this.rewardNoticeRemaining > 0
        ? `Награда: +${this.rewardNoticeRubles} ₽.\nДеньги нужны для покупки машин и ремонта.` : '',
        this.freeDriveHintRemaining > 0 && !this.race
          ? `Подъедь к машине и включи аварийки: F. Одно моргание — отказ, два — согласие.\nПобеждай в гонках: +${OPEN_WORLD_RACE_REWARD_RUBLES} ₽ за победу. Выбирай соперников по силам.\nG — гараж.` : '',
        damageMessage].filter(Boolean).join('\n');
    this.raceMessage.setText(message).setVisible(message.length > 0);
    this.balanceText?.setText(`Баланс: ${playerProgress.money.toLocaleString('ru-RU')} ₽`);
    const balanceColor = this.rewardNoticeRemaining > 0 ? '#22c55e' : '#ffffff';
    if (this.balanceText && this.balanceText.style.color !== balanceColor) this.balanceText.setColor(balanceColor);
    const recoveryId = playerProgress.recoveryCar;
    const recovering = recoveryId !== null && playerProgress.ownedCars[recoveryId] !== 'healthy';
    const goal = recovering
      ? playerProgress.money >= CAR_REPAIR_PRICE_RUBLES
        ? `${PLAYER_CARS[recoveryId].name}:\nНа ремонт накоплено!\nG — гараж`
        : `Цель: восстановить ${PLAYER_CARS[recoveryId].name}\nНакопи ${CAR_REPAIR_PRICE_RUBLES} ₽: сейчас ${playerProgress.money.toLocaleString('ru-RU')} ₽\nG — гараж`
      : '';
    this.recoveryGoalText?.setText(goal).setVisible(goal.length > 0);
    this.garageButton?.setVisible(this.canOpenGarage());
    const camera = this.cameras.main;
    // Переиспользуем одни и те же участки дороги в обоих направлениях.
    const firstTile = Math.floor(camera.scrollX / this.tileWidth) - 1;
    this.roadTiles.forEach((bands, index) => {
      const tileIndex = firstTile + index;
      bands.forEach(tile => {
        tile.x = tileIndex * this.tileWidth;
        tile.setFlipX(Math.abs(tileIndex) % 2 === 1);
      });
    });
    this.dashboard.update();
    this.dashboard.setRpmHighlighted(this.launchTutorial !== 'done');
    this.controlsHint?.setVisible(this.launchTutorial === 'done' && !this.laneTutorial && !this.challengeTutorial && !this.crashTutorial);
    this.drawChallengeZone();
    this.drawHitboxes();
  }
}
