import type Phaser from 'phaser';
import { GAME_RENDER_SCALE, HUD_DEPTH } from './balance/gameBalance';

const STYLE = {
  background: 0x08121c,
  backgroundAlpha: 0.9,
  border: 0x59dbcb,
  text: '#eef4fb',
  keyText: '#8bf4e5',
  keyBackground: 0x153332,
  paddingX: 16,
  paddingY: 10,
  rowGap: 6,
  radius: 12,
  keyRadius: 5,
  keyPadding: 8,
  fadeSeconds: 0.35,
} as const;
const KEY = /^(?:[↑↓←→]|A|Z|G|R|P|F|Esc)$/;
const TOKENS = /[↑↓←→]|\b(?:A|Z|G|R|P|F|Esc)\b|[^\s↑↓←→]+|[ \t]+|\n/g;

interface HintWord {
  label: Phaser.GameObjects.Text;
  width: number;
  gap: number;
  key: boolean;
}

export class HintCard {
  private readonly body: Phaser.GameObjects.Container;
  private readonly background: Phaser.GameObjects.Graphics;
  private readonly content: Phaser.GameObjects.Container;
  private value = '';
  private opacity = 0;
  private shown = false;

  constructor(
    private readonly scene: Phaser.Scene, x: number, y: number, text = '',
    private readonly fontSize = 20, private readonly maxWidth = 860
  ) {
    this.background = scene.add.graphics();
    this.content = scene.add.container(0, 0);
    this.body = scene.add.container(x, y, [this.background, this.content])
      .setScrollFactor(0).setDepth(HUD_DEPTH).setAlpha(0).setVisible(false);
    this.setText(text);
  }

  get text(): string { return this.value; }
  get visible(): boolean { return this.body.visible; }

  setText(value: string): this {
    if (value === this.value) return this;
    this.value = value;
    // При скрытии оставляем рисунок до конца затухания.
    if (!value) return this.setVisible(false);
    this.render();
    this.opacity = 0;
    this.body.setAlpha(0);
    return this;
  }

  setVisible(visible: boolean): this {
    this.shown = visible;
    if (visible || this.opacity === 0) this.body.setVisible(visible);
    return this;
  }

  update(seconds: number): void {
    const change = seconds / STYLE.fadeSeconds;
    this.opacity = this.shown ? Math.min(1, this.opacity + change) : Math.max(0, this.opacity - change);
    const alpha = this.opacity ** 2 * (3 - 2 * this.opacity);
    this.body.setAlpha(alpha).setVisible(this.shown || this.opacity > 0);
  }

  private render(): void {
    this.content.removeAll(true);
    this.background.clear();
    if (!this.value) return;
    const lines: { words: HintWord[]; width: number }[] = [{ words: [], width: 0 }];
    let gap = 0;
    for (const token of this.value.match(TOKENS) ?? []) {
      if (token === '\n') {
        lines.push({ words: [], width: 0 });
        gap = 0;
        continue;
      }
      if (/^[ \t]+$/.test(token)) {
        gap = token.length * this.fontSize * 0.32;
        continue;
      }
      const key = KEY.test(token);
      const label = this.scene.add.text(0, 0, token, {
        resolution: GAME_RENDER_SCALE,
        fontFamily: 'system-ui, sans-serif', fontSize: `${this.fontSize}px`,
        fontStyle: key ? 'bold' : 'normal', color: key ? STYLE.keyText : STYLE.text,
      }).setOrigin(0, 0.5);
      this.content.add(label);
      const width = label.width + (key ? STYLE.keyPadding * 2 : 0);
      let line = lines[lines.length - 1];
      if (line.words.length && line.width + gap + width > this.maxWidth - STYLE.paddingX * 2) {
        line = { words: [], width: 0 };
        lines.push(line);
      }
      const before = line.words.length ? gap : 0;
      line.words.push({ label, width, gap: before, key });
      line.width += before + width;
      gap = 0;
    }
    const keyHeight = this.fontSize + 10;
    const width = Math.max(...lines.map(line => line.width)) + STYLE.paddingX * 2;
    const height = lines.length * (keyHeight + STYLE.rowGap) - STYLE.rowGap + STYLE.paddingY * 2;
    const graphics = this.background;
    graphics.fillStyle(0x000000, 0.22).fillRoundedRect(-width / 2, 4, width, height, STYLE.radius);
    graphics.fillStyle(STYLE.background, STYLE.backgroundAlpha).fillRoundedRect(-width / 2, 0, width, height, STYLE.radius);
    graphics.lineStyle(4, STYLE.border, 0.06).strokeRoundedRect(-width / 2, 0, width, height, STYLE.radius);
    graphics.lineStyle(1, STYLE.border, 0.65).strokeRoundedRect(-width / 2, 0, width, height, STYLE.radius);
    lines.forEach((line, index) => {
      let x = -line.width / 2;
      const y = STYLE.paddingY + index * (keyHeight + STYLE.rowGap);
      for (const word of line.words) {
        x += word.gap;
        if (word.key) {
          graphics.fillStyle(STYLE.keyBackground, 1).fillRoundedRect(x, y, word.width, keyHeight, STYLE.keyRadius);
          graphics.lineStyle(1, STYLE.border, 0.5).strokeRoundedRect(x, y, word.width, keyHeight, STYLE.keyRadius);
        }
        word.label.setPosition(x + (word.key ? STYLE.keyPadding : 0), y + keyHeight / 2);
        x += word.width;
      }
    });
  }
}
