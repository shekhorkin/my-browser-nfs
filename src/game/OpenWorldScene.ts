import Phaser from 'phaser';
import { PlayerCar } from './PlayerCar';
import { Dashboard } from './Dashboard';
import { Brakes } from './Brakes';
import { TrafficCar, type TrafficPlayerState } from './TrafficCar';
import { LaneChange } from './LaneChange';
import { OpenWorldRace, getCarFrontX } from './OpenWorldRace';
import { preloadCars, TRAFFIC_SPRITES, getCarSize, setCarSprite, RARE_TRUCK_SPRITE } from './carSprites';
import {
  LANE_SPACING, ROAD_ASPHALT_TOP, ROAD_ASPHALT_BOTTOM,
  ROAD_LANE_COUNT, OPEN_WORLD_MOVEMENT_SCALE, OPEN_WORLD_ROAD_BUFFER_TILES,
  OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS,
  OPEN_WORLD_RACE_CHALLENGE_DISTANCE, OPEN_WORLD_RACE_CHALLENGE_SECONDS, OPEN_WORLD_RACE_BET,
  TRAFFIC_START_LANES, TRAFFIC_SPAWN_AHEAD_DISTANCE, CIVILIAN_TRAFFIC, RARE_TRAFFIC_TRUCK,
  OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO, OPEN_WORLD_CAMERA_CENTER_KMH, OPEN_WORLD_CAMERA_RESPONSE,
  OPEN_WORLD_CAMERA_DRIFT_START_KMH, OPEN_WORLD_CAMERA_DRIFT_FULL_KMH,
  OPEN_WORLD_CAMERA_DRIFT_AMPLITUDE, OPEN_WORLD_CAMERA_DRIFT_FREQUENCY, OPEN_WORLD_CAMERA_DRIFT_RESPONSE,
  OPEN_WORLD_CAMERA_SHIFT_FULL_KMH, OPEN_WORLD_CAMERA_SHIFT_MAX_AMPLITUDE, OPEN_WORLD_CAMERA_SHIFT_SECONDS,
  OPEN_WORLD_CAMERA_SHIFT_MIN_GEAR,
  HUD_DEPTH, PAUSE_OVERLAY_DEPTH, PIXELS_PER_METER, KMH_PER_MPS,
} from './balance/gameBalance';
import roadUrl from '../assets/racing-track-road.png';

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
  private dashboard!: Dashboard;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private wagerOverlay: HTMLDialogElement | null = null;
  private race: OpenWorldRace | null = null;
  private raceMessage!: Phaser.GameObjects.Text;
  private challengeReady = false;
  private challenge: {
    opponent: TrafficCar; body: Phaser.GameObjects.Image; elapsed: number; accepted: boolean | null;
    obstacles: { car: TrafficCar; body: Phaser.GameObjects.Image }[];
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

  constructor() {
    super('OpenWorldScene');
  }

  preload(): void {
    preloadCars(this, true);
    if (!this.textures.exists('road')) this.load.image('road', roadUrl);
    Dashboard.preload(this);
  }

  create(): void {
    const { width, height } = this.scale;
    this.isPaused = false;
    this.wagerOverlay = null;
    this.race = null;
    this.challengeReady = false;
    this.challenge = null;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.closeWagerDialog, this);
    this.laneHoldDirection = null;
    this.laneHoldSeconds = 0;
    this.cameras.main.setScroll(0, 0);

    this.createRoad();
    this.player = new PlayerCar(
      this, width / 2, height / 2, new Brakes(), OPEN_WORLD_MOVEMENT_SCALE
    );
    this.laneChange = new LaneChange(this.player, height);
    this.cameraOffsetX = this.getCameraOffset(0);
    this.cameraTime = 0;
    this.cameraDriftStrength = 0;
    this.cameraShift = null;

    this.add.text(width / 2, 20,
      `↑ — газ | ↓ — тормоз | ← / → — перестроение\nA — передача выше | Z — ниже\nF — аварийки (вызов: ${OPEN_WORLD_RACE_CHALLENGE_SECONDS} с рядом) | P — пауза | Esc — меню`, {
        fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#ffffff',
        backgroundColor: '#0f172a', padding: { x: 12, y: 8 }, align: 'center',
      }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(HUD_DEPTH);
    this.dashboard = new Dashboard(this, this.player);
    this.raceMessage = this.add.text(width / 2, 130, '', {
      fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#ffffff',
      backgroundColor: '#0f172a', padding: { x: 12, y: 8 }, align: 'center',
    }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(HUD_DEPTH).setVisible(false);

    const shade = this.add.rectangle(0, 0, width, height, 0x000000, 0.65).setOrigin(0);
    const pauseText = this.add.text(width / 2, height / 2, 'Пауза\nP — продолжить', {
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
    this.updateCamera(0);
    this.traffic = TRAFFIC_START_LANES.map(lane => new TrafficCar(this, this.cameras.main.scrollX, width, lane));
    this.trafficSpawnRemaining = Phaser.Math.FloatBetween(CIVILIAN_TRAFFIC.spawnMinSeconds, CIVILIAN_TRAFFIC.spawnMaxSeconds);
    this.updateView();
  }

  update(_time: number, delta: number): void {
    const menuPressed = Phaser.Input.Keyboard.JustDown(this.menuKey);
    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey);
    const shiftUp = Phaser.Input.Keyboard.JustDown(this.shiftUpKey);
    const shiftDown = Phaser.Input.Keyboard.JustDown(this.shiftDownKey);
    const markerLightsPressed = Phaser.Input.Keyboard.JustDown(this.markerLightsKey);
    // Забираем нажатия и в окне ставки, чтобы они не выполнились после закрытия.
    if (this.wagerOverlay) {
      if (menuPressed) this.closeWagerDialog();
      return;
    }
    if (menuPressed) {
      this.scene.start('MenuScene');
      return;
    }
    if (pausePressed) {
      this.isPaused = !this.isPaused;
      this.pauseOverlay.setVisible(this.isPaused);
    }
    if (this.isPaused || pausePressed) return;

    if (markerLightsPressed) {
      this.player.toggleMarkerLights();
      if (!this.challenge || this.challenge.accepted === null) this.challengeReady = this.player.areMarkerLightsEnabled;
    }
    let remaining = delta / 1000;
    let nextShiftUp = shiftUp;
    let nextShiftDown = shiftDown;
    do {
      // Старт и финиш могут попасть внутрь кадра: движение до и после них считаем отдельно.
      const seconds = Math.min(remaining, this.race?.secondsToBoundary ?? remaining);
      this.updateWorld(seconds, nextShiftUp, nextShiftDown);
      remaining -= seconds;
      nextShiftUp = nextShiftDown = false;
    } while (remaining > 0 && !this.wagerOverlay);
    this.updateView();
  }

  private updateWorld(seconds: number, shiftUp: boolean, shiftDown: boolean): void {
    const allowSpawning = this.race?.allowSpawning ?? true;
    const gas = this.cursors.up.isDown;
    const brake = this.cursors.down.isDown;
    const laneUp = this.cursors.left.isDown;
    const laneDown = this.cursors.right.isDown;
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
      if (this.laneHoldSeconds >= OPEN_WORLD_DOUBLE_LANE_CHANGE_HOLD_SECONDS) this.laneChange.tryExtend(laneDirection);
    }
    // Состояние в начале кадра: трафик начинает свой расчёт с того же момента времени.
    const trafficPlayer = this.getPlayerTrafficState();
    this.laneChange.update(seconds, gas, brake, shiftUp, shiftDown);
    this.player.updateMarkerLights(seconds);
    this.player.updateExhaust(seconds);
    if (this.player.currentGear !== previousGear) this.startCameraShift(shiftKmh);
    this.updateCamera(seconds);
    const preparing = this.race?.isPreparing ?? false;
    if (preparing) {
      // При подготовке ушедшие назад машины удаляются, а не переносятся вперёд через 15 секунд.
      this.traffic = this.traffic.filter(car => {
        if (car === this.race!.opponent || car.body.x + car.body.displayWidth / 2 >= this.cameras.main.scrollX) return true;
        car.destroy();
        return false;
      });
    }
    const trafficStates = this.traffic.map(car => car.state);
    this.traffic.forEach((car, index) => {
      const previousBody = car.body;
      // Позиции берём в начале кадра; начатое перестроение сразу резервирует обе полосы.
      const others = this.traffic.flatMap((other, otherIndex) => otherIndex === index ? [] : [{
        ...trafficStates[otherIndex], occupiedLanes: other.state.occupiedLanes,
      }]);
      car.update(seconds, this.cameras.main.scrollX, this.scale.width, trafficPlayer, others, !preparing);
      // Повторный спаун сразу занимает новое место и для следующей машины в этом кадре.
      if (car.body !== previousBody) trafficStates[index] = car.state;
    });
    this.traffic = this.traffic.filter(car => {
      if (car === this.race?.opponent || !car.hasExpired || !car.isCivilian && !preparing) return true;
      car.destroy();
      return false;
    });
    this.race?.update(this.getPlayerTrafficState(), this.traffic, this.cameras.main.scrollX, this.scale.width, seconds);
    if (this.race?.hasExpired) this.race = null;
    if (allowSpawning) this.updateTrafficSpawning(seconds);
    this.updateChallenge(seconds);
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
    return car.body.x + halfLength >= cameraLeft && car.body.x - halfLength <= cameraLeft + this.scale.width
      && Math.abs(getCarFrontX(car.state) - getCarFrontX(this.getPlayerTrafficState())) <= OPEN_WORLD_RACE_CHALLENGE_DISTANCE;
  }

  private updateChallenge(seconds: number): void {
    if (this.race) return;
    if (this.challenge && (!this.traffic.includes(this.challenge.opponent)
      || this.challenge.opponent.body !== this.challenge.body)) this.challenge = null;
    const pending = this.challenge;
    if (pending && pending.accepted !== null) {
      if (!pending.opponent.isReplyingToChallenge) {
        this.challenge = null;
        if (pending.accepted) this.openWagerDialog(pending.opponent, pending.obstacles);
      }
      return;
    }
    if (!this.challengeReady || !this.player.areMarkerLightsEnabled) {
      this.challenge = null;
      return;
    }
    const opponent = pending?.opponent ?? this.findChallengeOpponent();
    if (!opponent || !this.isChallengeNearby(opponent)) {
      this.challenge = null;
      return;
    }
    const request = this.challenge ??= { opponent, body: opponent.body, elapsed: 0, accepted: null, obstacles: [] };
    request.elapsed += seconds;
    if (request.elapsed < OPEN_WORLD_RACE_CHALLENGE_SECONDS) return;
    request.obstacles = this.visibleObstacles(opponent);
    request.accepted = opponent.replyToChallenge();
    this.challengeReady = false;
  }

  private visibleObstacles(opponent: TrafficCar): { car: TrafficCar; body: Phaser.GameObjects.Image }[] {
    const left = this.cameras.main.scrollX;
    return this.traffic.filter(car => car !== opponent
      && car.body.x + car.body.displayWidth / 2 >= left
      && car.body.x - car.body.displayWidth / 2 <= left + this.scale.width)
      .map(car => ({ car, body: car.body }));
  }

  private openWagerDialog(opponent: TrafficCar, obstacles = this.visibleObstacles(opponent)): void {
    if (this.wagerOverlay) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog';
    dialog.setAttribute('aria-labelledby', 'wager-title');
    dialog.innerHTML = `
      <h2 id="wager-title">Вызов на гонку</h2>
      <img class="wager-car" alt="Выбранный соперник" draggable="false">
      <p class="wager-stake">Ставка — ${OPEN_WORLD_RACE_BET} ₽</p>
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
        this.closeWagerDialog();
        if (index === 0 && !this.race && this.traffic.includes(opponent)) {
          this.race = new OpenWorldRace(opponent, obstacles);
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

  private closeWagerDialog(): void {
    this.wagerOverlay?.close();
    this.wagerOverlay?.remove();
    this.wagerOverlay = null;
    // Не переносим нажатия из окна обратно в управление машиной и паузой.
    for (const key of [this.menuKey, this.pauseKey, this.shiftUpKey, this.shiftDownKey, this.markerLightsKey]) key?.reset();
  }

  private getPlayerTrafficState(): TrafficPlayerState {
    const gas = this.cursors.up.isDown;
    const brake = this.cursors.down.isDown;
    return {
      x: this.player.body.x, y: this.player.body.y,
      speedX: this.player.currentSpeed * OPEN_WORLD_MOVEMENT_SCALE,
      length: this.player.body.displayWidth, width: this.player.body.displayHeight,
      angle: this.player.body.angle, occupiedLanes: this.laneChange.occupiedLanes,
      braking: brake && !gas, coasting: !gas && !brake,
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
      : cameraLeft + this.scale.width + TRAFFIC_SPAWN_AHEAD_DISTANCE + size.width / 2;
    const vehicles = [this.getPlayerTrafficState(), ...this.traffic.map(car => car.state)];
    const firstLane = Phaser.Math.Between(0, ROAD_LANE_COUNT - 1);
    const lanes = Array.from({ length: ROAD_LANE_COUNT }, (_, index) => (firstLane + index) % ROAD_LANE_COUNT);
    const lane = lanes.find(lane => vehicles.every(vehicle => !vehicle.occupiedLanes.includes(lane)
      || Math.abs(vehicle.x - x) > (vehicle.length + size.width) / 2 + CIVILIAN_TRAFFIC.spawnClearance));
    if (lane === undefined) return;

    const car = new TrafficCar(this, cameraLeft, this.scale.width, lane, { sprite, x });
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
    this.cameras.main.scrollX = this.player.body.x - this.scale.width / 2
      + this.cameraOffsetX + drift + this.updateCameraShift(seconds);
  }

  private getCameraOffset(kmh: number): number {
    const progress = Phaser.Math.Clamp(kmh / OPEN_WORLD_CAMERA_CENTER_KMH, 0, 1);
    // Положительное смещение камеры оставляет машину слева; целевое смещение на пороге нулевое.
    return this.scale.width * OPEN_WORLD_CAMERA_STOP_OFFSET_RATIO * (1 - progress);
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
    const { width, height } = this.scale;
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

  private updateView(): void {
    this.raceMessage.setText(this.race?.message ?? '').setVisible(this.race !== null);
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
  }
}
