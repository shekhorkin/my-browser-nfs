import Phaser from 'phaser';

const CARD_HEIGHT = 230;
const CARD_GAP = 24;
const PAGE_MARGIN = 48;
const CARD_COLOR = 0x1e293b;
const CARD_HOVER_COLOR = 0x334155;

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('MenuScene');
  }

  create(): void {
    const { width, height } = this.scale;
    this.add.text(width / 2, 80, 'DRAG RACING', {
      fontFamily: 'system-ui, sans-serif', fontSize: '44px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    this.add.text(width / 2, 144, 'Выберите режим', {
      fontFamily: 'system-ui, sans-serif', fontSize: '24px', color: '#cbd5e1',
    }).setOrigin(0.5, 0);

    const cardWidth = (width - PAGE_MARGIN * 2 - CARD_GAP) / 2;
    const cardsY = height / 2 + 12;
    this.createModeButton(PAGE_MARGIN + cardWidth / 2, cardsY, cardWidth,
      'Драг-рейсинг', 'Заезды против соперников.\nТочный старт, передачи и победы.', 'GameScene', 0x38bdf8);
    this.createModeButton(width - PAGE_MARGIN - cardWidth / 2, cardsY, cardWidth,
      'Открытый мир', 'Свободная езда и случайные соперники.\nРежим в разработке.', 'OpenWorldScene', 0xf97316);
  }

  private createModeButton(
    x: number, y: number, width: number,
    title: string, description: string, sceneKey: string, accent: number
  ): void {
    const button = this.add.rectangle(x, y, width, CARD_HEIGHT, CARD_COLOR)
      .setStrokeStyle(2, accent).setInteractive({ useHandCursor: true });
    this.add.text(x, y - 72, title, {
      fontFamily: 'system-ui, sans-serif', fontSize: '28px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    this.add.text(x, y - 14, description, {
      fontFamily: 'system-ui, sans-serif', fontSize: '18px', color: '#cbd5e1',
      align: 'center', wordWrap: { width: width - 40 },
    }).setOrigin(0.5, 0);
    this.add.text(x, y + 70, 'Выбрать режим →', {
      fontFamily: 'system-ui, sans-serif', fontSize: '20px', color: '#ffffff',
    }).setOrigin(0.5, 0);
    button.on('pointerover', () => button.setFillStyle(CARD_HOVER_COLOR));
    button.on('pointerout', () => button.setFillStyle(CARD_COLOR));
    button.on('pointerdown', () => this.scene.start(sceneKey));
  }
}
