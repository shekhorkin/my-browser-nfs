import Phaser from 'phaser';
import type { MovementAudio } from './MovementAudio';
import { createCarSprite } from './carSprites';
import type { BossEncounter } from './balance/bossEncounters';
import { CHALLENGES, GAME_RENDER_SCALE, GAME_VIEW_HEIGHT, GAME_VIEW_WIDTH } from './balance/gameBalance';

type Kind = keyof typeof CHALLENGES.stars;
type Result =
  | { kind: 'nitroHint' }
  | { kind: 'fireHint'; texture: string }
  | { kind: Kind; title: string; texture: string; score: number; reward: number }
  | { kind: 'boss'; boss: BossEncounter; outcome: 'win' | 'loss' | 'draw' };

const REVEAL_SECONDS = 1.9;
const STAR_START = 0.7;
const STAR_INTERVAL = 0.2;
const PAYOUT_START = 1.3;
const ACCENT = { sprint: 0xffcb54, ram: 0x54dcff, shoot: 0xc98aff };
const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function missionStars(kind: Kind, score: number): number {
  if (score <= 0) return 0;
  const { two, three } = CHALLENGES.stars[kind];
  if (kind === 'sprint') {
    // Сравниваем с тем же временем, которое видит игрок.
    const seconds = Number(score.toFixed(2));
    return seconds <= three ? 3 : seconds <= two ? 2 : 1;
  }
  return score >= three ? 3 : score >= two ? 2 : 1;
}

export class MissionResult {
  readonly root: Phaser.GameObjects.Container;
  readonly isHint: boolean;
  private elapsed = 0;
  private readonly earnedStars: number;
  private readonly outcome?: 'win' | 'loss' | 'draw';
  private readonly hasReward: boolean;
  private readonly draw: (time: number) => void;

  constructor(scene: Phaser.Scene, result: Result, broken: boolean, mobile: boolean) {
    this.isHint = result.kind === 'fireHint' || result.kind === 'nitroHint';
    const stars = result.kind === 'boss' || result.kind === 'fireHint' || result.kind === 'nitroHint' ? 0 : missionStars(result.kind, result.score);
    this.earnedStars = stars;
    this.outcome = result.kind === 'boss' ? result.outcome : stars ? 'win' : 'loss';
    this.hasReward = result.kind === 'boss' ? result.outcome === 'win' : 'reward' in result && result.reward > 0;
    const accent = result.kind === 'nitroHint' ? 0x54dcff : result.kind === 'fireHint' ? ACCENT.shoot : result.kind === 'boss'
      ? result.outcome === 'win' ? 0xffcb54 : result.outcome === 'draw' ? 0x54dcff : 0xff6577
      : stars ? ACCENT[result.kind] : 0xff6577;
    const color = '#' + accent.toString(16).padStart(6, '0');
    const x = GAME_VIEW_WIDTH / 2, y = GAME_VIEW_HEIGHT / 2;
    const shade = scene.add.rectangle(x, y, x * 2, y * 2, 0x020714, 0.68);
    const card = scene.add.container(x, y);
    this.root = scene.add.container(0, 0, [shade, card]).setScrollFactor(0);
    const frame = scene.add.graphics()
      .lineStyle(14, accent, 0.06).strokeRoundedRect(-321, -255, 642, 510, 30)
      .fillStyle(0x0b1426, 0.96).fillRoundedRect(-320, -254, 640, 508, 28)
      .lineStyle(2, accent, 0.65).strokeRoundedRect(-320, -254, 640, 508, 28)
      .lineStyle(1, accent, 0.3).lineBetween(-245, 116, 245, 116);
    card.add(frame);
    const label = (top: number, value: string, size: number, tint = '#ffffff') => {
      const text = scene.add.text(0, top, value, {
        resolution: GAME_RENDER_SCALE, fontFamily: 'system-ui, sans-serif',
        fontSize: size + 'px', fontStyle: 'bold', color: tint,
      }).setOrigin(0.5);
      card.add(text);
      return text;
    };
    const prompt = label(224, (mobile ? 'Коснитесь экрана' : 'Нажмите любую клавишу')
      + (broken ? ', чтобы вернуться в гараж' : ', чтобы продолжить'), 20, '#d1def0');
    if (result.kind === 'fireHint' || result.kind === 'nitroHint') {
      if (result.kind === 'nitroHint') {
        label(-66, 'НИТРО', 42, color);
        label(10, mobile ? 'Нажми «Нитро», чтобы ускориться' : 'Нажми N, чтобы включить нитро', 28);
      } else {
        card.add(scene.add.image(0, -171, result.texture).setDisplaySize(108, 108));
        label(-77, 'ОГОНЬ', 42, color);
        label(-8, mobile ? 'Нажми «Огонь», чтобы выстрелить' : 'Нажми B, чтобы выстрелить', 28);
        label(52, 'Выстрел уничтожает машину трафика', 23, '#b9cae2');
        label(83, 'и наносит урон боссу.', 23, '#b9cae2');
      }
      prompt.setPosition(0, 184);
      this.elapsed = REVEAL_SECONDS;
      this.draw = time => prompt.setAlpha(0.8 + 0.2 * Math.cos((time - REVEAL_SECONDS) * 4));
      return;
    }
    const title = result.kind !== 'boss' ? result.title
      : result.outcome === 'win' ? 'ПОБЕДА' : result.outcome === 'draw' ? 'НИЧЬЯ' : 'ПОРАЖЕНИЕ';
    const heading = label(result.kind === 'boss' ? -195 : -167, title, 46, color);

    // Карточка анимируется по реальному времени при остановленной симуляции.
    const reveal = (time: number) => {
      const entry = clamp(time / 0.3);
      card.setAlpha(entry).setScale(1 - 0.08 * (1 - entry) ** 3);
      heading.setAlpha(clamp((time - 0.3) / 0.2));
      prompt.setAlpha(time < REVEAL_SECONDS ? 0 : 0.8 + 0.2 * Math.cos((time - REVEAL_SECONDS) * 4));
    };
    if (result.kind === 'boss') {
      const name = label(-138, result.boss.name, 28);
      const car = createCarSprite(scene, 0, -10, result.boss.skin);
      const width = 360;
      const height = width * car.displayHeight / car.displayWidth;
      const glow = scene.add.ellipse(0, -10, width + 60, height + 22, accent, 0.1);
      card.add([glow, car]);
      const message = label(155, result.outcome === 'win' ? 'Автомобиль добавлен в гараж'
        : result.outcome === 'draw' ? 'Вы финишировали одновременно' : 'Улучши автомобиль и попробуй снова', 24, color);
      const bonus = result.outcome === 'win' ? label(144, '', 30, '#82edb4') : undefined;
      if (bonus) message.setPosition(0, 184);
      const damage = broken && !bonus ? label(193, 'Машина сломана', 19, '#ff8593') : undefined;
      this.draw = time => {
        reveal(time);
        name.setAlpha(clamp((time - 0.5) / 0.2));
        const t = clamp((time - 0.7) / 0.6);
        const scale = 1 - 0.22 * (1 - t) ** 3;
        car.setAlpha(t).setDisplaySize(width * scale, height * scale);
        glow.setAlpha(t);
        message.setAlpha(clamp((time - 1.3) / 0.3));
        if (bonus) {
          const count = clamp((time - PAYOUT_START) / (REVEAL_SECONDS - PAYOUT_START));
          bonus.setAlpha(message.alpha).setText('+$' + Math.round(result.boss.rewardDollars * count));
        }
        damage?.setAlpha(message.alpha);
      };
      this.draw(0);
      return;
    }

    const { kind, score, reward, texture } = result;
    card.add(scene.add.image(0, -248, texture).setDisplaySize(86, 86));
    const sprint = kind === 'sprint';
    const status = label(-120, stars ? 'ИСПЫТАНИЕ ЗАВЕРШЕНО'
      : sprint ? 'ВЫ НЕ СПРАВИЛИСЬ' : 'ИСПЫТАНИЕ ПРОВАЛЕНО', 21);
    const metric = label(-60, sprint ? (broken ? '—' : score.toFixed(2).replace('.', ',') + ' СЕК') : String(score), 54);
    const detail = label(-12, sprint ? (broken ? 'Машина сломана' : 'Дистанция 1 км')
      : kind === 'ram' ? 'Разбито автомобилей' : 'Уничтожено автомобилей', 22, '#b9cae2');
    const points = Array.from({ length: 10 }, (_, i) => {
      const angle = i * Math.PI / 5, radius = i % 2 ? 16 : 35;
      return new Phaser.Math.Vector2(Math.sin(angle) * radius, -Math.cos(angle) * radius);
    });
    const medals = [-92, 0, 92].map((left, i) => {
      const slot = scene.add.graphics().setPosition(left, 56);
      slot.fillStyle(0x344258).fillPoints(points, true);
      card.add(slot);
      if (i >= stars) return;
      const fill = scene.add.graphics().setPosition(left, 56);
      if (stars === 3) fill.fillStyle(0xffc542, 0.1).fillCircle(0, 0, 42);
      fill.fillStyle(0xffcf51).fillPoints(points, true);
      const sparks = scene.add.graphics().setPosition(left, 56).fillStyle(0xffe89c);
      for (const p of points) sparks.fillCircle(p.x * 1.4, p.y * 1.4, 2);
      card.add([fill, sparks]);
      return { fill, sparks };
    });
    const money = label(154, '', 36, '#82edb4');
    if (broken && !sprint) label(193, 'Машина сломана', 19, '#ff8593');
    this.draw = time => {
      reveal(time);
      status.setAlpha(heading.alpha);
      metric.setAlpha(clamp((time - 0.5) / 0.2));
      detail.setAlpha(metric.alpha);
      medals.forEach((medal, i) => {
        if (!medal) return;
        const t = clamp((time - STAR_START - i * STAR_INTERVAL) / STAR_INTERVAL);
        medal.fill.setAlpha(t).setScale(1 + 0.35 * Math.sin(Math.PI * t));
        medal.sparks.setScale(t).setAlpha(Math.sin(Math.PI * t));
      });
      const count = clamp((time - PAYOUT_START) / (REVEAL_SECONDS - PAYOUT_START));
      money.setAlpha(clamp(count * 4)).setText('+$' + Math.round(reward * count));
    };
    this.draw(0);
  }

  update(seconds: number, audio?: MovementAudio): void {
    const before = this.elapsed;
    this.elapsed += seconds;
    this.draw(this.elapsed);
    if (!audio || this.isHint || before >= REVEAL_SECONDS || seconds <= 0) return;
    if (before === 0 && this.outcome !== 'draw') audio.play(this.outcome === 'win' ? 'victory' : 'defeat');
    for (let i = 0; i < this.earnedStars; i++) {
      const at = STAR_START + i * STAR_INTERVAL;
      if (before < at && this.elapsed >= at) audio.play('star', 1 + i * 0.12);
    }
    if (this.hasReward && before < PAYOUT_START && this.elapsed >= PAYOUT_START) audio.play('payout');
  }

  confirm(): boolean {
    if (this.elapsed >= REVEAL_SECONDS) return true;
    this.elapsed = REVEAL_SECONDS;
    this.draw(this.elapsed);
    return false;
  }
}
