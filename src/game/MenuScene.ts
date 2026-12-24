import Phaser from 'phaser';
import garageUrl from '../assets/garage-background.png';
import musicUrl from '../assets/audio/music/garage.mp3';
import hoverUrl from '../assets/audio/menu/ui-hover.wav';
import clickUrl from '../assets/audio/menu/ui-click.wav';
import carSelectUrl from '../assets/audio/menu/ui-car-select.wav';
import purchaseUrl from '../assets/audio/menu/ui-purchase.wav';
import upgradeUrl from '../assets/audio/menu/ui-upgrade.wav';
import nitroUrl from '../assets/audio/menu/ui-nitro.wav';
import repairUrl from '../assets/audio/menu/ui-repair.wav';
import deniedUrl from '../assets/audio/menu/ui-denied.wav';
import { preloadCars, createCarSprite, getCarSize } from './carSprites';
import { PLAYER_CARS, SHOP_CAR_IDS, type PlayerCarId } from './balance/playerCarBalance';
import { playerProgress, buyNitro, hasNitro, buyUpgrade, upgradeLevel, upgradeFactor, repairPrice, UPGRADES, upgradePrice, MAX_UPGRADE_LEVEL, type Upgrade, selectOwnedCar, buyShopCar, repairCar, type TransmissionMode } from './playerProgress';
import {
  GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE, NITRO,
} from './balance/gameBalance';

const CAR_IDS = Object.keys(PLAYER_CARS) as PlayerCarId[];
// Центр размеченного места на согласованном фоне в координатах поля 1280×720.
const CAR_BAY = { x: 627, y: 372, width: 520, height: 218 };
const CAR_LIST = { x: 48, y: 174, width: 218, height: 462, cardHeight: 135, gap: 16 };
const COLOR = { panel: 0x08121c, border: 0x283e4e, button: 0x152534, accent: 0xff9959, yellow: 0xffd275 };
const TEXT = { white: '#eef4fb', muted: '#96a9bb', teal: '#59dbcb', yellow: '#ffd275' };
const BALANCE_ANIMATION_MS = 1200;
const HOVER_INTERVAL_MS = 80;
const GARAGE_MUSIC = { volume: 0.15, fadeInMs: 1000, fadeOutMs: 500 };
type MenuSound = 'ui-hover' | 'ui-click' | 'ui-car-select' | 'ui-purchase' | 'ui-upgrade'
  | 'ui-nitro' | 'ui-repair' | 'ui-denied';

export class MenuScene extends Phaser.Scene {
  private get garageCars(): PlayerCarId[] {
    const cars: PlayerCarId[] = ['starter-nissan', ...SHOP_CAR_IDS,
      ...CAR_IDS.filter(id => id.startsWith('boss-') && playerProgress.ownedCars[id])];
    return [
      ...cars.filter(id => playerProgress.ownedCars[id] !== undefined),
      ...cars.filter(id => playerProgress.ownedCars[id] === undefined),
    ];
  }

  private viewedCar: PlayerCarId = 'starter-nissan';
  private repairDialog: HTMLDialogElement | null = null;
  private carScroll = 0;
  private carList?: Phaser.GameObjects.Container;
  private listCamera?: Phaser.Cameras.Scene2D.Camera;
  private scrollThumb?: Phaser.GameObjects.Graphics;
  private scrollThumbHeight = 0;
  private balanceTween?: Phaser.Tweens.Tween;
  private nextHoverAt = 0;
  private music?: HTMLAudioElement;
  private musicGain?: GainNode;
  private musicFrame = 0;
  constructor() {
    super('MenuScene');
  }

  preload(): void {
    if (!this.textures.exists('garage')) this.load.image('garage', garageUrl);
    const sounds: Record<MenuSound, string> = {
      'ui-hover': hoverUrl, 'ui-click': clickUrl, 'ui-car-select': carSelectUrl,
      'ui-purchase': purchaseUrl, 'ui-upgrade': upgradeUrl, 'ui-nitro': nitroUrl,
      'ui-repair': repairUrl, 'ui-denied': deniedUrl,
    };
    for (const [key, url] of Object.entries(sounds)) {
      if (!this.cache.audio.exists(key)) this.load.audio(key, url);
    }
    preloadCars(this, CAR_IDS);
  }

  private playMenuSound(key: MenuSound): void {
    const now = performance.now();
    if (key === 'ui-hover' && (now < this.nextHoverAt || this.sound.locked)) return;
    // После перерисовки гаража под курсором может оказаться новая кнопка.
    this.nextHoverAt = now + HOVER_INTERVAL_MS;
    if (this.cache?.audio.exists(key)) this.sound.play(key);
  }

  private startMusic(): void {
    if (!this.music) {
      this.music = new Audio(musicUrl);
      this.music.loop = true;
      // На телефонах громкость самого HTMLAudioElement может не регулироваться.
      if (this.sound instanceof Phaser.Sound.WebAudioSoundManager) {
        const { context, destination } = this.sound;
        this.musicGain = context.createGain();
        context.createMediaElementSource(this.music).connect(this.musicGain).connect(destination);
      }
    }
    const music = this.music;
    cancelAnimationFrame(this.musicFrame);
    music.pause();
    music.currentTime = 0;
    if (this.musicGain) this.musicGain.gain.value = 0;
    else music.volume = 0;

    const play = () => {
      if (music.paused) void music.play().catch(() => { /* Ждём первого действия игрока. */ });
    };
    const inputs = ['mousedown', 'touchend', 'keydown'];
    const removeInputs = () => inputs.forEach(event => document.removeEventListener(event, play, true));
    music.onplaying = () => {
      music.onplaying = null;
      removeInputs();
      this.fadeMusic(GARAGE_MUSIC.volume, GARAGE_MUSIC.fadeInMs);
    };
    inputs.forEach(event => document.addEventListener(event, play, true));
    if (!this.sound.locked) play();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      removeInputs();
      music.onplaying = null;
      this.fadeMusic(0, GARAGE_MUSIC.fadeOutMs);
    });
  }

  private fadeMusic(target: number, duration: number): void {
    const music = this.music!;
    const gain = this.musicGain?.gain;
    const from = gain?.value ?? music.volume;
    const start = performance.now();
    cancelAnimationFrame(this.musicFrame);
    const step = () => {
      const progress = Math.min(1, (performance.now() - start) / duration);
      const volume = from + (target - from) * progress;
      if (gain) gain.value = volume;
      else music.volume = volume;
      if (progress < 1) this.musicFrame = requestAnimationFrame(step);
      else if (target === 0) music.pause();
    };
    step();
  }

  create(data: { tripStartMoney?: number } = {}): void {
    this.startMusic();
    this.cameras.main.setOrigin(0, 0).setZoom(GAME_RENDER_SCALE);
    this.viewedCar = playerProgress.selectedCar;
    this.repairDialog = null;
    this.carScroll = 0;
    this.input.on('wheel', this.scrollCars, this);
    this.input.on('pointermove', this.swipeCars, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.closeRepairDialog();
      this.input.off('wheel', this.scrollCars, this);
      this.input.off('pointermove', this.swipeCars, this);
      this.listCamera = undefined;
      this.balanceTween?.stop();
      this.balanceTween = undefined;
    });
    this.drawGarage(data.tripStartMoney);
  }

  private text(x: number, y: number, value: string, size = 16, color: string = TEXT.white): Phaser.GameObjects.Text {
    return this.add.text(x, y, value, {
      fontFamily: 'system-ui, sans-serif', fontSize: `${size}px`, color, resolution: GAME_RENDER_SCALE,
    });
  }

  private panel(x: number, y: number, width: number, height: number): void {
    this.roundedBox(x, y, width, height, COLOR.panel, COLOR.border).setAlpha(0.94);
  }

  private roundedBox(x: number, y: number, width: number, height: number, fill: number, border: number): Phaser.GameObjects.Graphics {
    const radius = Math.min(14, width / 2, height / 2);
    return this.add.graphics({ x, y }).fillStyle(fill).fillRoundedRect(0, 0, width, height, radius)
      .lineStyle(1, border).strokeRoundedRect(0, 0, width, height, radius);
  }

  private button(
    x: number, y: number, width: number, height: number, label: string,
    action: () => void, enabled = true, fill = COLOR.button, sound: MenuSound = 'ui-click', price = 0,
  ): void {
    const affordable = playerProgress.money >= price;
    const alpha = enabled && affordable ? 1 : 0.45;
    const body = this.roundedBox(x, y, width, height, fill, fill === COLOR.button ? COLOR.border : fill)
      .setAlpha(alpha);
    this.text(x + width / 2, y + height / 2, label, 15,
      fill === COLOR.button ? TEXT.white : '#151b22').setOrigin(0.5).setAlpha(enabled && affordable ? 1 : 0.6);
    if (enabled) body.setInteractive({ hitArea: new Phaser.Geom.Rectangle(0, 0, width, height),
      hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true })
      .on('pointerover', (pointer: Phaser.Input.Pointer) => {
        if (!affordable) return;
        body.setAlpha(0.8);
        if (!pointer.wasTouch) this.playMenuSound('ui-hover');
      })
      .on('pointerout', () => body.setAlpha(alpha))
      .on('pointerdown', () => {
        if (playerProgress.money < price) return this.playMenuSound('ui-denied');
        this.playMenuSound(sound);
        action();
      });
  }

  private car(id: PlayerCarId, x: number, y: number, width: number, height: number): void {
    const size = getCarSize(this, id);
    const scale = Math.min(width / size.width, height / size.height);
    createCarSprite(this, x, y, id).setDisplaySize(size.width * scale, size.height * scale).setDepth(0);
  }

  private drawGarage(moneyFrom = playerProgress.money): void {
    this.balanceTween?.stop();
    this.balanceTween = undefined;
    if (this.listCamera) this.cameras.remove(this.listCamera);
    this.children.removeAll(true);
    const id = this.viewedCar;
    const car = PLAYER_CARS[id];
    const condition = playerProgress.ownedCars[id];
    const damaged = condition === 'damaged' || condition === 'broken';
    this.add.image(0, 0, 'garage').setOrigin(0).setDisplaySize(GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT);
    this.add.rectangle(0, 0, GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, 0x030911, 0.18).setOrigin(0);
    this.text(34, 27, 'ГАРАЖ', 36).setFontStyle('bold');
    this.text(36, 78, 'МАШИНЫ / УЛУЧШЕНИЯ / РАСКРАСКИ', 12, TEXT.muted);
    this.panel(1000, 28, 248, 62);
    this.text(1020, 36, 'БАЛАНС', 11, TEXT.muted);
    const money = playerProgress.money;
    const from = Math.max(0, Math.min(moneyFrom, money));
    const balanceText = this.text(1020, 52, `$${from.toLocaleString('ru-RU')}`, 25, TEXT.yellow);
    if (from < money) {
      this.balanceTween = this.tweens.addCounter({
        from, to: money, duration: BALANCE_ANIMATION_MS, ease: 'Cubic.easeOut',
        onUpdate: tween => balanceText.setText(`$${Math.round(tween.getValue() ?? money).toLocaleString('ru-RU')}`),
      });
    }
    this.panel(32, 118, 250, 538);
    this.text(51, 139, 'АВТОМОБИЛИ', 13, TEXT.muted);
    const firstCard = this.children.list.length;
    this.garageCars.forEach((carId, index) => this.drawCarCard(carId, CAR_LIST.y + index * (CAR_LIST.cardHeight + CAR_LIST.gap)));
    this.carList = this.add.container(0, 0, this.children.list.slice(firstCard));
    // Viewport обрезает список в обоих рендерах, без масок и фильтров.
    this.listCamera = this.cameras.add(CAR_LIST.x * GAME_RENDER_SCALE, CAR_LIST.y * GAME_RENDER_SCALE,
      CAR_LIST.width * GAME_RENDER_SCALE, CAR_LIST.height * GAME_RENDER_SCALE)
      .setOrigin(0, 0).setZoom(GAME_RENDER_SCALE).setScroll(CAR_LIST.x, CAR_LIST.y + this.carScroll);
    this.cameras.main.ignore(this.carList);
    const contentHeight = this.garageCars.length * (CAR_LIST.cardHeight + CAR_LIST.gap) - CAR_LIST.gap;
    const thumbHeight = CAR_LIST.height * Math.min(1, CAR_LIST.height / contentHeight);
    this.scrollThumbHeight = thumbHeight;
    this.scrollThumb = this.roundedBox(272, CAR_LIST.y, 4, thumbHeight, 0x59dbcb, 0x59dbcb);
    this.scrollThumb.y += this.carScroll / Math.max(1, contentHeight - CAR_LIST.height) * (CAR_LIST.height - thumbHeight);

    this.text(318, 129, 'ВЫБРАННЫЙ АВТОМОБИЛЬ', 11, TEXT.muted);
    this.text(316, 151, car.name, 30).setFontStyle('bold');
    const status = condition === undefined ? 'НЕТ В ГАРАЖЕ'
      : condition === 'broken' ? 'СЛОМАНА' : damaged ? 'ПОВРЕЖДЕНА' : 'ИСПРАВНА';
    this.text(319, 205, `● ${status}`, 13, damaged ? TEXT.yellow : condition ? TEXT.teal : TEXT.muted);
    this.button(740, 198, 126, 34, 'РЕМОНТ', () => this.openRepairDialog(), damaged,
      damaged ? COLOR.yellow : COLOR.button, damaged && playerProgress.money < repairPrice(id) ? 'ui-denied' : 'ui-click');
    this.car(id, CAR_BAY.x, CAR_BAY.y, CAR_BAY.width, CAR_BAY.height);
    if (condition && playerProgress.ownedCars[NITRO.factoryCar]) {
      const installed = hasNitro(id);
      this.button(433, 493, 308, 42, installed ? 'Нитро установлено' : `Установить нитро · $${NITRO.price}`, () => {
        if (buyNitro(id)) this.drawGarage();
      }, !installed, COLOR.button, 'ui-nitro', NITRO.price);
    }
    this.panel(308, 548, 558, 96);
    const maximum = condition === 'broken' ? 0 : car.maxKmh * upgradeFactor(id, 'speed');
    const shift = car.shiftSeconds;
    this.text(328, 565, 'МАКС. СКОРОСТЬ', 11, TEXT.muted);
    this.text(328, 596, `${Math.round(maximum + 1e-9)} км/ч`, 25);
    this.text(522, 565, 'ПЕРЕКЛЮЧЕНИЕ', 11, TEXT.muted);
    this.text(522, 596, `${shift.toFixed(2).replace('.', ',')} с`, 25);
    this.text(718, 565, 'СОСТОЯНИЕ', 11, TEXT.muted);
    this.text(718, 599, condition === 'broken' ? 'Сломана' : damaged ? 'Повреждена' : condition ? 'Исправна' : 'Не куплена', 16);

    this.panel(894, 118, 354, 538);
    this.text(916, 139, 'УЛУЧШЕНИЯ', 13, TEXT.muted);
    (Object.keys(UPGRADES) as Upgrade[]).forEach((kind, index) => {
      const level = upgradeLevel(id, kind);
      const price = upgradePrice(id, level);
      const y = 175 + index * 92;
      const { label, percent } = UPGRADES[kind];
      this.text(916, y, `${label} · ${level}/${MAX_UPGRADE_LEVEL}`, 17);
      const effect = price === undefined ? `Максимум · +${level * percent}%` : `+${level * percent}% → +${(level + 1) * percent}%   $${price}`;
      this.button(916, y + 28, 308, 38, effect, () => {
        if (buyUpgrade(id, kind)) this.drawGarage();
      }, condition !== undefined && price !== undefined, COLOR.button, 'ui-upgrade', price);
    });
    this.text(916, 473, 'КОРОБКА ПЕРЕДАЧ', 12, TEXT.muted);
    const transmissionModes = [['manual', 'Ручная'], ['automatic', 'Автомат']] as const;
    transmissionModes.forEach(([mode, label], index) => {
      this.button(916 + index * 160, 500, 148, 38, label, () => this.selectTransmission(mode), true,
        playerProgress.transmissionMode === mode ? COLOR.accent : COLOR.button);
    });
    this.text(916, 546, playerProgress.transmissionMode === 'manual'
      ? 'A / + выше · Z / − ниже' : 'Газ и тормоз — под твоим контролем', 12, TEXT.muted);
    const starterId = SHOP_CAR_IDS.find(starter => starter === id);
    if (starterId !== undefined && condition === undefined) {
      const price = PLAYER_CARS[starterId].purchasePriceDollars;
      this.button(916, 575, 308, 58, price === 0 ? 'Получить бесплатно' : `Купить за $${price}`,
        () => {
          if (!buyShopCar(starterId)) return;
          const cardTop = this.garageCars.indexOf(starterId) * (CAR_LIST.cardHeight + CAR_LIST.gap);
          this.carScroll = Phaser.Math.Clamp(this.carScroll, Math.max(0, cardTop + CAR_LIST.cardHeight - CAR_LIST.height), cardTop);
          this.drawGarage();
        }, true, COLOR.accent, 'ui-purchase', price);
    } else if (condition !== undefined) {
      this.button(916, 575, 308, 58, condition === 'broken' ? 'Нужен ремонт' : 'ИГРАТЬ →',
        () => this.startTrip(), condition !== 'broken', COLOR.accent);
    } else {
      this.button(916, 575, 308, 58, 'Нет в гараже', () => {}, false);
    }
    this.listCamera.ignore(this.children.list.filter(object => object !== this.carList));
  }

  private drawCarCard(id: PlayerCarId, y: number): void {
    const car = PLAYER_CARS[id];
    const condition = playerProgress.ownedCars[id];
    const selected = id === this.viewedCar;
    this.roundedBox(CAR_LIST.x, y, CAR_LIST.width, CAR_LIST.cardHeight,
      selected ? 0x132d39 : COLOR.panel, selected ? 0x59dbcb : COLOR.border)
      .setInteractive({ hitArea: new Phaser.Geom.Rectangle(0, 0, CAR_LIST.width, CAR_LIST.cardHeight),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true })
      .on('pointerover', (pointer: Phaser.Input.Pointer) => {
        if (!pointer.wasTouch && !pointer.isDown) this.playMenuSound('ui-hover');
      })
      .on('pointerup', (pointer: Phaser.Input.Pointer) => {
        if (pointer.getDistance() > 12 * GAME_RENDER_SCALE) return;
        const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
        if (point.y < CAR_LIST.y || point.y > CAR_LIST.y + CAR_LIST.height) return;
        if (this.viewedCar !== id) this.playMenuSound('ui-car-select');
        this.viewedCar = id;
        selectOwnedCar(id);
        this.drawGarage();
      });
    this.text(60, y + 12, car.name, 14);
    this.car(id, 158, y + 71, 190, 70);
    const status = condition === 'broken' ? 'Нужен ремонт' : condition === 'damaged' ? 'Есть повреждения'
      : condition ? 'В гараже' : 'purchasePriceDollars' in car
        ? car.purchasePriceDollars === 0 ? 'Бесплатно' : `$${car.purchasePriceDollars}` : 'Нет в гараже';
    this.text(60, y + 113, status, 10, condition === 'healthy' ? TEXT.teal : TEXT.yellow);
  }

  private swipeCars(pointer: Phaser.Input.Pointer): void {
    if (!pointer.isDown || !pointer.wasTouch || this.repairDialog) return;
    const start = this.cameras.main.getWorldPoint(pointer.downX, pointer.downY);
    if (start.x < 32 || start.x > 282 || start.y < CAR_LIST.y || start.y > CAR_LIST.y + CAR_LIST.height) return;
    this.moveList((pointer.prevPosition.y - pointer.y) / GAME_RENDER_SCALE);
  }

  private scrollCars(pointer: Phaser.Input.Pointer, _objects: Phaser.GameObjects.GameObject[], _dx: number, dy: number): void {
    if (this.repairDialog) return;
    const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    if (point.x < 32 || point.x > 282 || point.y < CAR_LIST.y || point.y > CAR_LIST.y + CAR_LIST.height) return;
    this.moveList(dy * 0.5);
  }

  private moveList(distance: number): void {
    const contentHeight = this.garageCars.length * (CAR_LIST.cardHeight + CAR_LIST.gap) - CAR_LIST.gap;
    const maximum = Math.max(0, contentHeight - CAR_LIST.height);
    this.carScroll = Phaser.Math.Clamp(this.carScroll + distance, 0, maximum);
    if (this.listCamera) this.listCamera.scrollY = CAR_LIST.y + this.carScroll;
    if (this.scrollThumb) this.scrollThumb.y = CAR_LIST.y + this.carScroll / Math.max(1, maximum)
      * (CAR_LIST.height - this.scrollThumbHeight);
  }

  private selectTransmission(mode: TransmissionMode): void {
    if (this.repairDialog || playerProgress.transmissionMode === mode) return;
    playerProgress.transmissionMode = mode;
    this.drawGarage();
  }

  private startTrip(): void {
    if (this.repairDialog || !selectOwnedCar(this.viewedCar)) return;
    this.scene.start('OpenWorldScene');
  }

  private openRepairDialog(): void {
    const id = this.viewedCar;
    const condition = playerProgress.ownedCars[id];
    if (this.repairDialog || condition !== 'damaged' && condition !== 'broken') return;
    const price = repairPrice(id);
    const missing = Math.max(0, price - playerProgress.money);
    const dialog = document.createElement('dialog');
    dialog.className = 'wager-dialog menu-repair-dialog';
    dialog.setAttribute('aria-labelledby', 'menu-repair-title');
    dialog.innerHTML = `
      <h2 id="menu-repair-title">Ремонт автомобиля</h2>
      <p>${PLAYER_CARS[id].name}</p>
      <p>Будут устранены все повреждения.</p>
      <p class="wager-stake">Стоимость: <strong>$${price.toLocaleString('ru-RU')}</strong></p>
      <p>Баланс: $${playerProgress.money.toLocaleString('ru-RU')}</p>
      ${missing > 0 ? `<p>Не хватает $${missing.toLocaleString('ru-RU')}</p>` : ''}
      <div class="wager-actions">
        <button type="button" ${missing > 0 ? 'disabled' : ''}>Отремонтировать</button>
        <button type="button">Отменить</button>
      </div>`;
    dialog.querySelectorAll('button').forEach((button, index) => {
      button.addEventListener('pointerenter', event => {
        if (!button.disabled && event.pointerType === 'mouse') this.playMenuSound('ui-hover');
      });
      button.addEventListener('click', () => {
        if (this.repairDialog !== dialog) return;
        if (index === 0) {
          const repaired = repairCar(id);
          if (repaired) selectOwnedCar(id);
          this.playMenuSound(repaired ? 'ui-repair' : 'ui-denied');
        } else this.playMenuSound('ui-click');
        this.closeRepairDialog();
        this.drawGarage();
      });
    });
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.closeRepairDialog(); });
    dialog.addEventListener('close', () => { if (this.repairDialog === dialog) this.closeRepairDialog(); });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.append(dialog);
    this.repairDialog = dialog;
    dialog.showModal();
  }

  private closeRepairDialog(): void {
    const dialog = this.repairDialog;
    this.repairDialog = null;
    if (!dialog) return;
    if (dialog.open) dialog.close();
    dialog.remove();
  }
}
