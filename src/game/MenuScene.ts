import Phaser from 'phaser';
import { GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE } from './balance/gameBalance';

const CARD_HEIGHT = 230;
const PLAY_BUTTON_WIDTH = 480;
const PAGE_MARGIN = 48;
const CARD_COLOR = 0x1e293b;
const CARD_HOVER_COLOR = 0x334155;
const CARD_ACCENT_COLOR = 0xf97316;

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  create(): void {
    const width = GAME_VIEW_WIDTH;
    const height = GAME_VIEW_HEIGHT;
    this.cameras.main.setOrigin(0, 0).setZoom(GAME_RENDER_SCALE);
    this.add.text(width / 2, 80, 'ОТКРЫТЫЙ МИР', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '44px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    this.add.text(width / 2, 144, 'Гонки, гараж и восстановление машин', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '24px', color: '#cbd5e1',
    }).setOrigin(0.5, 0);

    this.createPlayButton(width / 2, height / 2 + 12,
      Math.min(PLAY_BUTTON_WIDTH, width - PAGE_MARGIN * 2));
  }

  private createPlayButton(x: number, y: number, width: number): void {
    const button = this.add.rectangle(x, y, width, CARD_HEIGHT, CARD_COLOR)
      .setStrokeStyle(2, CARD_ACCENT_COLOR).setInteractive({ useHandCursor: true });
    this.add.text(x, y - 72, 'Играть', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '28px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    this.add.text(x, y - 14, 'Свободная езда, гонки с водителями,\nзаработок и гараж.', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#cbd5e1',
      align: 'center', wordWrap: { width: width - 40 },
    }).setOrigin(0.5, 0);
    this.add.text(x, y + 70, 'Начать поездку →', {
      resolution: GAME_RENDER_SCALE,
      fontFamily: 'system-ui, sans-serif', fontSize: '20px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    button.on('pointerover', () => button.setFillStyle(CARD_HOVER_COLOR));
    button.on('pointerout', () => button.setFillStyle(CARD_COLOR));
    button.on('pointerdown', () => this.scene.start('OpenWorldScene'));
  }
}
