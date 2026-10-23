
import Phaser from 'phaser';
import { RivalCar } from './RivalCar';
import { PlayerCar } from './PlayerCar';
import { Dashboard } from './Dashboard';
import { preloadCars } from './carSprites';
import roadUrl from '../assets/racing-track-road.png';
import startRoadUrl from '../assets/racing-concert-road.png';
import startLineUrl from '../assets/start-line.png';
import {
  RED_SIGNAL_COUNT,
  RED_SIGNAL_INTERVAL,
  GREEN_DELAY_MIN,
  GREEN_DELAY_MAX,
  TRACK_LENGTH,
  FINISH_SCREEN_RATIO,
  CAMERA_RESPONSE,
  APPROACH_CAMERA_FOLLOW_RATIO,
  APPROACH_CAMERA_RESPONSE,
  START_CAMERA_PLAYER_RATIO,
  START_CAMERA_RESPONSE,
  POST_FINISH_SCREEN_RATIO,
  POST_FINISH_CAMERA_RESPONSE,
  LANE_SPACING,
  START_APPROACH_DISTANCE,
  START_STAGING_DISTANCE,
  SECOND_RIVAL_MAX_SPEED,
  SECOND_RIVAL_ACCELERATION,
  ROAD_ASPHALT_TOP,
  ROAD_ASPHALT_BOTTOM,
  ROAD_LANE_COUNT,
  PAUSE_OVERLAY_DEPTH,
  STARTING_MONEY,
  WIN_REWARD,
  LOSS_PENALTY,
} from './balance/gameBalance';

const SIGNAL_RADIUS = 16;
const SIGNAL_SPACING = 48;
const RED_SIGNAL_COLOR = 0xef4444;
const GREEN_SIGNAL_COLOR = 0x22c55e;
const SIGNAL_OFF_ALPHA = 0.2;
const START_SIGNALS_TOP = 48;
const START_SIGNALS_HIDE_SECONDS = 1;
const FINISH_TILE_SIZE = 8;
const START_LINE_WIDTH = 30;

export class GameScene extends Phaser.Scene {
  private player!: PlayerCar;
  private rivals: { car: RivalCar; finishTime: number | null }[] = [];
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private shiftUpKey!: Phaser.Input.Keyboard.Key;
  private shiftDownKey!: Phaser.Input.Keyboard.Key;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private pauseKey!: Phaser.Input.Keyboard.Key;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private isPaused = false;
  private raceText!: Phaser.GameObjects.Text;
  private dashboard!: Dashboard;
  private phaseHintText!: Phaser.GameObjects.Text;
  private balanceText!: Phaser.GameObjects.Text;
  // Деньги и активация экономики сохраняются между заездами, но не после обновления страницы.
  private money = STARTING_MONEY;
  private currencyActive = false;
  private racePaymentApplied = false;
  private introOverlay!: Phaser.GameObjects.Container;
  private introDismissed = false;
  private startLights: Phaser.GameObjects.Arc[] = [];
  private startSignals!: Phaser.GameObjects.Container;
  // Открытый соперник сохраняется при restart, но сбрасывается при обновлении страницы.
  private secondRivalUnlocked = false;
  // Обучение сохраняется при R и начинается заново после обновления страницы.
  private approachHintDone = false;
  private stagingHintDone = false;
  private revHintDone = false;

  private raceState: 'approach' | 'countdown' | 'racing' | 'finished' | 'falseStart' = 'approach';
  private countdownElapsed = 0;
  private greenSignalTime = 0;
  private raceTime = 0;
  private finishX = 0;
  private startX = 0;
  private approachOriginX = 0;
  private startCameraScroll = 0;
  private playerFinishTime: number | null = null;

  constructor() {
    super('GameScene');
  }

  preload(): void {
    preloadCars(this);
    this.load.image('road', roadUrl);
    this.load.image('start-road', startRoadUrl);
    this.load.image('start-line', startLineUrl);
    Dashboard.preload(this);
  }

  create(): void {
    const { width, height } = this.scale;

    this.raceState = 'approach';
    this.isPaused = false;
    this.countdownElapsed = 0;
    this.greenSignalTime = RED_SIGNAL_COUNT * RED_SIGNAL_INTERVAL
      + Phaser.Math.FloatBetween(GREEN_DELAY_MIN, GREEN_DELAY_MAX);
    this.startLights = [];
    this.raceTime = 0;
    this.cameras.main.setScroll(0, 0);
    this.startCameraScroll = 0;
    this.rivals = [];
    this.playerFinishTime = null;
    this.racePaymentApplied = false;

    // Тёмная подложка сохраняет читаемость подсказок поверх окружения.
    const introBackground = this.add.rectangle(0, 0, width, 118, 0x0f172a, 0.92)
      .setOrigin(0).setScrollFactor(0);

    const title = this.add
      .text(width / 2, 28, 'DRAG RACING', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '28px',
        color: '#ffffff',
      })
      .setOrigin(0.5, 0).setScrollFactor(0);

    const shiftHelp = this.add.text(24, 96, 'A — передача выше | Z — ниже | R — заново | P — пауза', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: '18px',
      color: '#cbd5e1',
    }).setScrollFactor(0);

    const drivingHelp = this.add
      .text(
        width / 2,
        68,
        '↑ — газ / обороты на N | ↓ — тормоз | Задняя — после остановки',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '18px',
          color: '#cbd5e1',
        }
      )
      .setOrigin(0.5, 0).setScrollFactor(0);

    this.introOverlay = this.add.container(0, 0, [introBackground, title, shiftHelp, drivingHelp])
      .setScrollFactor(0).setDepth(10).setVisible(!this.introDismissed);

    this.balanceText = this.add.text(width - 24, 24, `Баланс: ${this.money} $`, {
      fontFamily: 'system-ui, sans-serif', fontSize: '22px', color: '#facc15',
      backgroundColor: '#0f172a', padding: { x: 10, y: 6 },
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(20);

    this.phaseHintText = this.add.text(width / 2, 124, 'Чтобы начать вторую фазу, выиграйте заезд', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '20px',
        color: '#facc15',
      }).setOrigin(0.5, 0).setScrollFactor(0).setVisible(!this.secondRivalUnlocked);

    // Машина начинает движение с левой стороны
    this.player = new PlayerCar(
      this,
      width * START_CAMERA_PLAYER_RATIO,
      height / 2
    );
    this.approachOriginX = this.player.body.x;
    this.startX = this.player.body.x + this.player.body.displayWidth / 2 + START_APPROACH_DISTANCE;
    this.finishX = this.startX + TRACK_LENGTH;
    this.createTrackBackground();
    const startTexture = this.textures.get('start-line');
    if (!startTexture.has('paint')) startTexture.add('paint', 0, 430, 64, 164, 1420);
    this.add.image(this.startX, this.player.body.y, 'start-line', 'paint')
      .setOrigin(0, 0.5).setDisplaySize(START_LINE_WIDTH, LANE_SPACING * 3).setDepth(1);

    const firstRival = new RivalCar(
      this,
      this.player.body.x,
      this.player.body.y + LANE_SPACING
    );
    this.rivals.push({ car: firstRival, finishTime: null });
    if (this.secondRivalUnlocked) {
      this.rivals.push({
        car: new RivalCar(
          this, this.player.body.x, this.player.body.y - LANE_SPACING,
          SECOND_RIVAL_MAX_SPEED, SECOND_RIVAL_ACCELERATION, 'rival-orange'
        ),
        finishTime: null,
      });
    }
    this.rivals.forEach((rival) => rival.car.prepareStart(this.startX));

    const finish = this.add.graphics().setDepth(1);
    const finishTop = height / 2 - LANE_SPACING * 1.5;
    for (let row = 0; row * FINISH_TILE_SIZE < LANE_SPACING * 3; row += 1) {
      for (let column = 0; column < 2; column += 1) {
        finish.fillStyle((row + column) % 2 === 0 ? 0xffffff : 0x111827);
        finish.fillRect(this.finishX + column * FINISH_TILE_SIZE,
          finishTop + row * FINISH_TILE_SIZE, FINISH_TILE_SIZE, FINISH_TILE_SIZE);
      }
    }

    this.startSignals = this.add.container(width / 2, START_SIGNALS_TOP)
      .setScrollFactor(0).setDepth(15).setVisible(false);
    this.startSignals.add(this.add.rectangle(0, 0, SIGNAL_SPACING * 4, SIGNAL_RADIUS * 3, 0x1e293b)
      .setStrokeStyle(2, 0x64748b));
    for (let index = 0; index <= RED_SIGNAL_COUNT; index += 1) {
      const color = index < RED_SIGNAL_COUNT ? RED_SIGNAL_COLOR : GREEN_SIGNAL_COLOR;
      const light = this.add.circle(
        (index - RED_SIGNAL_COUNT / 2) * SIGNAL_SPACING,
        0,
        SIGNAL_RADIUS,
        color
      ).setAlpha(SIGNAL_OFF_ALPHA);
      this.startLights.push(light);
      this.startSignals.add(light);
    }

    this.raceText = this.add.text(
      width / 2,
      height / 2 - 160,
      '',
      {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '24px',
        color: '#ffffff',
        backgroundColor: '#0f172a',
        padding: { x: 12, y: 8 },
        align: 'center',
      }
    ).setOrigin(0.5, 0).setScrollFactor(0).setDepth(10);

    this.dashboard = new Dashboard(this, this.player);
    this.updateTutorialHint();

    this.pauseOverlay = this.add.container(width / 2, height / 2, [
      this.add.rectangle(0, 0, width, height, 0x000000, 0.65),
      this.add.rectangle(0, 0, 360, 160, 0x1e293b).setStrokeStyle(2, 0x64748b),
      this.add.text(0, 0, 'Пауза\nP — продолжить\nR — заново', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '28px',
        color: '#ffffff',
        align: 'center',
      }).setOrigin(0.5),
    ]).setDepth(PAUSE_OVERLAY_DEPTH).setScrollFactor(0).setVisible(false);

    if (!this.input.keyboard) {
      throw new Error('Keyboard input is unavailable.');
    }

    this.cursors = this.input.keyboard.createCursorKeys();
    this.shiftUpKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.shiftDownKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.shiftUpKey.reset();
    this.shiftDownKey.reset();
    this.restartKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.restartKey.reset();
    this.pauseKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.pauseKey.reset();
  }

  update(_time: number, delta: number): void {
    if (Phaser.Input.Keyboard.JustDown(this.restartKey)) {
      this.scene.restart();
      return;
    }

    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey);
    if (pausePressed) {
      this.isPaused = !this.isPaused;
      this.pauseOverlay.setVisible(this.isPaused);
    }
    if (this.isPaused || pausePressed) {
      // Не переносим переключения передач из паузы в гонку.
      Phaser.Input.Keyboard.JustDown(this.shiftUpKey);
      Phaser.Input.Keyboard.JustDown(this.shiftDownKey);
      return;
    }

    if (!this.introDismissed && this.cursors.up.isDown) {
      this.introDismissed = true;
      this.introOverlay.setVisible(false);
    }

    if (this.raceState === 'falseStart') {
      this.player.coast(delta / 1000);
      this.dashboard.update();
      this.updateCamera(delta / 1000);
      return;
    }

    let seconds = delta / 1000;
    if (this.raceState === 'approach') {
      this.rivals.forEach((rival) => rival.car.updateApproach(seconds));
      this.updatePlayer(seconds);
      this.updateCamera(seconds);
      if (this.checkFalseStart()) return;

      const distance = this.startX - (this.player.body.x + this.player.body.displayWidth / 2);
      if (distance <= START_STAGING_DISTANCE) {
        this.approachHintDone = true;
        if (this.player.currentSpeed === 0 && this.player.currentGear === 'N' && !this.player.isShifting) {
          this.stagingHintDone = true;
          if (this.rivals.every((rival) => rival.car.isReady)) {
            this.startCameraScroll = Math.max(0, this.player.body.x - this.scale.width * START_CAMERA_PLAYER_RATIO);
            this.raceState = 'countdown';
            this.startSignals.setVisible(true);
          }
        }
      }
      this.updateTutorialHint();
      return;
    }

    if (this.raceState === 'countdown') {
      const beforeGreenSeconds = Math.min(seconds, Math.max(0, this.greenSignalTime - this.countdownElapsed));
      // До зелёного машина тоже движется: линию нельзя пересекать даже по инерции.
      this.updatePlayer(beforeGreenSeconds);
      this.updateCamera(beforeGreenSeconds);
      if (this.checkFalseStart()) return;
      this.countdownElapsed += seconds;
      const greenIsOn = this.countdownElapsed >= this.greenSignalTime;
      this.startLights.forEach((light, index) => {
        const isOn = index < RED_SIGNAL_COUNT
          ? !greenIsOn && this.countdownElapsed >= (index + 1) * RED_SIGNAL_INTERVAL
          : greenIsOn;
        light.setAlpha(isOn ? 1 : SIGNAL_OFF_ALPHA);
      });
      if (this.player.currentGear === 'N' && this.player.isGoodLaunchRpm) {
        this.revHintDone = true;
      }
      this.updateTutorialHint();
      if (!greenIsOn) return;
      seconds = this.countdownElapsed - this.greenSignalTime;
      this.raceState = 'racing';
      this.raceText.setText('').setVisible(false);
    }

    this.raceTime += seconds;
    if (this.raceTime >= START_SIGNALS_HIDE_SECONDS) this.startSignals.setVisible(false);
    this.rivals.forEach((rival) => this.updateRival(rival, seconds));
    this.updatePlayer(seconds);
    this.updateCamera(seconds);

    if (this.raceState === 'racing' && this.playerFinishTime !== null
      && this.rivals.every((rival) => rival.finishTime !== null)) {
      this.raceState = 'finished';
      this.startSignals.setVisible(false);
      const bestRivalTime = Math.min(...this.rivals.map((rival) => rival.finishTime!));
      const playerWon = this.playerFinishTime < bestRivalTime;
      const draw = this.playerFinishTime === bestRivalTime;
      const result = playerWon
        ? 'Победа!'
        : draw ? 'Ничья!' : 'Поражение!';
      this.applyRacePayment(playerWon ? 'win' : draw ? 'draw' : 'loss', true);
      if (playerWon) {
        this.secondRivalUnlocked = true;
        this.phaseHintText.setVisible(false);
      }
      const rivalResults = this.rivals.map((rival, index) =>
        `Соперник ${index + 1}: ${rival.finishTime!.toFixed(2)} с`
      ).join('\n');
      this.raceText.setText(
        `${result}\nТвоё время: ${this.playerFinishTime.toFixed(2)} с\n${rivalResults}\nЧтобы начать заново, нажмите R`
      ).setVisible(true);
    }
  }

  private updatePlayer(seconds: number): void {
    if (this.playerFinishTime !== null) {
      this.player.coast(seconds);
      this.dashboard.update();
      return;
    }

    const previousX = this.player.body.x;
    this.player.update(
      seconds,
      this.cursors.up.isDown,
      this.cursors.down.isDown,
      Phaser.Input.Keyboard.JustDown(this.shiftUpKey),
      Phaser.Input.Keyboard.JustDown(this.shiftDownKey)
    );
    this.dashboard.update();

    if (this.player.body.x + this.player.body.displayWidth / 2 >= this.finishX) {
      // Учитываем только часть кадра до пересечения линии передней гранью.
      const finishCenterX = this.finishX - this.player.body.displayWidth / 2;
      const frameFraction = (finishCenterX - previousX) / (this.player.body.x - previousX);
      this.playerFinishTime = this.raceTime - seconds * (1 - frameFraction);
      this.player.body.x = finishCenterX;
      this.player.coast(seconds * (1 - frameFraction));
      this.dashboard.update();
    }

    if (this.playerFinishTime === null) this.keepPlayerOnTrack();
  }

  private createTrackBackground(): void {
    const { width, height } = this.scale;
    const texture = this.textures.get('road');
    const source = texture.getSourceImage();
    if (!texture.has('asphalt')) {
      texture.add('upper', 0, 0, 0, source.width, ROAD_ASPHALT_TOP);
      texture.add('asphalt', 0, 0, ROAD_ASPHALT_TOP, source.width, ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
      texture.add('lower', 0, 0, ROAD_ASPHALT_BOTTOM, source.width, source.height - ROAD_ASPHALT_BOTTOM);
    }
    const startTexture = this.textures.get('start-road');
    if (!startTexture.has('upper')) {
      startTexture.add('upper', 0, 0, 0, source.width, ROAD_ASPHALT_TOP);
    }
    const roadHeight = LANE_SPACING * ROAD_LANE_COUNT;
    const vergeHeight = (height - roadHeight) / 2;
    const tileWidth = source.width * roadHeight / (ROAD_ASPHALT_BOTTOM - ROAD_ASPHALT_TOP);
    const bands = [
      { frame: 'upper', y: 0, height: vergeHeight },
      { frame: 'asphalt', y: vergeHeight, height: roadHeight },
      { frame: 'lower', y: vergeHeight + roadHeight, height: vergeHeight },
    ];
    // Полосы дороги остаются напротив машин, окружение заполняет всю высоту.
    for (let index = -1; index * tileWidth < this.finishX + width * 2; index += 1) {
      for (const band of bands) {
        // Концертная площадка встречается один раз — рядом со стартом.
        const textureKey = index === 0 && band.frame === 'upper' ? 'start-road' : 'road';
        this.add.image(index * tileWidth, band.y, textureKey, band.frame)
          .setOrigin(0).setDisplaySize(tileWidth, band.height)
          .setFlipX(Math.abs(index) % 2 === 1).setDepth(-10);
      }
    }
  }

  private applyRacePayment(result: 'win' | 'loss' | 'draw', completedRace: boolean): void {
    if (this.racePaymentApplied) return;
    this.racePaymentApplied = true;
    if (!this.currencyActive) {
      // Фальстарт до первого финиша не завершает бесплатный учебный заезд.
      if (completedRace) this.currencyActive = true;
      return;
    }
    const change = result === 'win' ? WIN_REWARD : result === 'loss' ? -LOSS_PENALTY : 0;
    this.money = Math.max(0, this.money + change);
    this.balanceText.setText(`Баланс: ${this.money} $`);
  }

  private checkFalseStart(): boolean {
    if (this.player.body.x + this.player.body.displayWidth / 2 <= this.startX) return false;
    this.raceState = 'falseStart';
    this.applyRacePayment('loss', false);
    this.startSignals.setVisible(false);
    this.raceText.setText('Фальстарт! Поражение.\nЧтобы начать заново, нажмите R').setVisible(true);
    return true;
  }

  private updateTutorialHint(): void {
    let hint = '';
    if (this.raceState === 'approach') {
      if (!this.approachHintDone) hint = 'Включите первую (A) и подъедьте к старту.';
      else if (!this.stagingHintDone) hint = 'Остановитесь перед стартовой линией (↓)\nи включите N (Z).';
    } else if (this.raceState === 'countdown' && !this.revHintDone) {
      hint = 'Ждите зелёного!\nНа N держите обороты в зелёной зоне.';
    }
    this.raceText.setText(hint).setVisible(hint !== '');
  }

  private updateRival(rival: { car: RivalCar; finishTime: number | null }, seconds: number): void {
    const car = rival.car;
    if (rival.finishTime !== null) {
      car.coast(seconds);
      return;
    }

    const previousX = car.body.x;
    car.update(seconds);

    const finishCenterX = this.finishX - car.body.displayWidth / 2;
    if (car.body.x >= finishCenterX) {
      const frameFraction = (finishCenterX - previousX) / (car.body.x - previousX);
      rival.finishTime = this.raceTime - seconds * (1 - frameFraction);
      car.body.x = finishCenterX;
      car.coast(seconds * (1 - frameFraction));
    }
  }

  private updateCamera(seconds: number): void {
    const camera = this.cameras.main;
    const maxScroll = Math.max(0, this.finishX - this.scale.width * FINISH_SCREEN_RATIO);
    const afterFinish = this.playerFinishTime !== null;
    let targetScroll = afterFinish
      ? Math.max(maxScroll, this.player.body.x - this.scale.width * POST_FINISH_SCREEN_RATIO)
      : Phaser.Math.Clamp(this.player.body.x - this.scale.width / 2, this.startCameraScroll,
        Math.max(maxScroll, this.startCameraScroll));
    let response = afterFinish ? POST_FINISH_CAMERA_RESPONSE : CAMERA_RESPONSE;
    if (this.raceState === 'approach') {
      targetScroll = Math.max(0, this.player.body.x - this.approachOriginX) * APPROACH_CAMERA_FOLLOW_RATIO;
      response = APPROACH_CAMERA_RESPONSE;
    } else if (this.raceState === 'countdown') {
      targetScroll = this.startCameraScroll;
      response = START_CAMERA_RESPONSE;
    }
    // Зависит от времени кадра: плавность сохраняется при разной частоте кадров.
    camera.scrollX = Phaser.Math.Linear(camera.scrollX, targetScroll, 1 - Math.exp(-response * seconds));
  }

  private keepPlayerOnTrack(): void {
    const half = this.player.body.displayWidth / 2;
    const halfHeight = this.player.body.displayHeight / 2;

    this.player.body.x = Math.max(half, this.player.body.x);

    this.player.body.y = Phaser.Math.Clamp(
      this.player.body.y,
      110 + halfHeight,
      this.scale.height - halfHeight
    );
  }

}
