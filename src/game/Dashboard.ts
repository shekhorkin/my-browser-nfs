import Phaser from 'phaser';
import type { PlayerCar } from './PlayerCar';
import dashboardUrl from '../assets/dashboard.png';
import {
  GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE,
  PIXELS_PER_METER, KMH_PER_MPS, HUD_DEPTH,
  DASHBOARD_WIDTH, DASHBOARD_SOURCE_WIDTH, DASHBOARD_SOURCE_HEIGHT,
  DASHBOARD_BOTTOM_MARGIN, RPM_PIVOT_X, SPEED_PIVOT_X, GAUGE_PIVOT_Y,
  GEAR_DISPLAY_X, GEAR_DISPLAY_Y, NEEDLE_SOURCE_LENGTH,
  GAUGE_START_ANGLE, GAUGE_SWEEP_ANGLE, DASHBOARD_MAX_RPM, DASHBOARD_PRINTED_KMH, SPEED_LIMIT_KMH,
} from './balance/gameBalance';

// Радиус подсветки тахометра на исходной картинке приборной панели.
const RPM_HIGHLIGHT_RADIUS = 350;
const RPM_HIGHLIGHT_COLOR = 0xfacc15;
const RPM_HIGHLIGHT_LINE_WIDTH = 2;
// Перерисовываем цветную дорожку и риски PNG, сохраняя цифры и корпус прибора.
const RPM_TRACK = {
  radius: 296, width: 38, background: 0x171b19,
  green: 0x4ade30, red: 0xef241d, redStartRpm: 7600,
  tickOuterRadius: 306, majorTickLength: 32, minorTickLength: 14,
  tickEveryRpm: 250, majorTickEveryRpm: 1000, tickColor: 0xf4f1dc,
} as const;

export class Dashboard {
  private readonly rpmHighlight: Phaser.GameObjects.Arc;
  private readonly rpmTrack: Phaser.GameObjects.Graphics;
  private drawnRpmZone: { minRpm: number; maxRpm: number } | null = null;
  private readonly rpmNeedle: Phaser.GameObjects.Graphics;
  private readonly speedNeedle: Phaser.GameObjects.Graphics;
  private readonly gearText: Phaser.GameObjects.Text;

  static preload(scene: Phaser.Scene): void {
    if (!scene.textures.exists('dashboard')) scene.load.image('dashboard', dashboardUrl);
  }

  constructor(private readonly scene: Phaser.Scene, private readonly player: PlayerCar) {
    const scale = DASHBOARD_WIDTH / DASHBOARD_SOURCE_WIDTH;
    const x = (GAME_VIEW_WIDTH - DASHBOARD_WIDTH) / 2;
    const y = GAME_VIEW_HEIGHT - DASHBOARD_SOURCE_HEIGHT * scale - DASHBOARD_BOTTOM_MARGIN;
    scene.add.image(x, y, 'dashboard').setOrigin(0).setScale(scale)
      .setScrollFactor(0).setDepth(HUD_DEPTH);

    const pivotY = y + GAUGE_PIVOT_Y * scale;
    this.rpmTrack = scene.add.graphics({ x: x + RPM_PIVOT_X * scale, y: pivotY })
      .setScale(scale).setScrollFactor(0).setDepth(HUD_DEPTH + 1);
    this.rpmHighlight = scene.add.circle(x + RPM_PIVOT_X * scale, pivotY, RPM_HIGHLIGHT_RADIUS * scale)
      .setStrokeStyle(RPM_HIGHLIGHT_LINE_WIDTH, RPM_HIGHLIGHT_COLOR)
      .setScrollFactor(0).setDepth(HUD_DEPTH + 1).setVisible(false);
    this.rpmNeedle = this.createNeedle(x + RPM_PIVOT_X * scale, pivotY, NEEDLE_SOURCE_LENGTH * scale);
    this.extendSpeedScale(x + SPEED_PIVOT_X * scale, pivotY, scale);
    this.speedNeedle = this.createNeedle(x + SPEED_PIVOT_X * scale, pivotY, NEEDLE_SOURCE_LENGTH * scale);
    this.gearText = scene.add.text(x + GEAR_DISPLAY_X * scale, y + GEAR_DISPLAY_Y * scale,
      player.currentGear, {
        resolution: GAME_RENDER_SCALE,
        fontFamily: 'monospace', fontSize: '24px', color: '#ffffff',
      }).setOrigin(0.5).setScrollFactor(0).setDepth(HUD_DEPTH + 2);
    this.update();
  }

  setRpmHighlighted(highlighted: boolean): void {
    this.rpmHighlight.setVisible(highlighted);
  }

  update(): void {
    this.updateRpmZone();
    const kmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const speedProgress = Math.min(kmh, SPEED_LIMIT_KMH) / DASHBOARD_PRINTED_KMH;
    const rpmProgress = Phaser.Math.Clamp(this.player.currentRpm / DASHBOARD_MAX_RPM, 0, 1);
    this.speedNeedle.setAngle(GAUGE_START_ANGLE + speedProgress * GAUGE_SWEEP_ANGLE);
    this.rpmNeedle.setAngle(GAUGE_START_ANGLE + rpmProgress * GAUGE_SWEEP_ANGLE);
    this.gearText.setText(this.player.currentGear)
      .setColor(this.player.isShifting ? '#facc15'
        : (this.player.currentGear === 'N' ? this.player.isGoodLaunchRpm : this.player.isGoodShiftRpm)
          ? '#22c55e' : '#ffffff');
  }

  // Продолжаем разметку PNG за 280 км/ч, сохраняя углы всех существующих отметок.
  private extendSpeedScale(x: number, y: number, scale: number): void {
    const ticks = this.scene.add.graphics().setScrollFactor(0).setDepth(HUD_DEPTH + 1);
    for (let kmh = DASHBOARD_PRINTED_KMH + 10; kmh <= SPEED_LIMIT_KMH; kmh += 10) {
      const angle = Phaser.Math.DegToRad(GAUGE_START_ANGLE + kmh / DASHBOARD_PRINTED_KMH * GAUGE_SWEEP_ANGLE);
      const dx = Math.cos(angle) * scale, dy = Math.sin(angle) * scale;
      const major = kmh === SPEED_LIMIT_KMH;
      const inner = major ? 274 : 292;
      ticks.lineStyle(major ? 1.2 : 0.8, RPM_TRACK.tickColor)
        .lineBetween(x + dx * inner, y + dy * inner, x + dx * 306, y + dy * 306);
      if (major) this.scene.add.text(x + dx * 225, y + dy * 225, String(kmh), {
        resolution: GAME_RENDER_SCALE, fontFamily: 'sans-serif', fontSize: '9px', color: '#f4f1dc',
      }).setOrigin(0.5).setScrollFactor(0).setDepth(HUD_DEPTH + 1);
    }
  }

  private updateRpmZone(): void {
    const zone = this.player.rpmZone;
    if (this.drawnRpmZone?.minRpm === zone.minRpm && this.drawnRpmZone.maxRpm === zone.maxRpm) return;
    this.drawnRpmZone = zone;
    const angle = (rpm: number) => Phaser.Math.DegToRad(GAUGE_START_ANGLE + rpm / DASHBOARD_MAX_RPM * GAUGE_SWEEP_ANGLE);
    const track = this.rpmTrack.clear();
    const arc = (from: number, to: number, color: number) => {
      track.lineStyle(RPM_TRACK.width, color).beginPath();
      track.arc(0, 0, RPM_TRACK.radius, angle(from), angle(to));
      track.strokePath();
    };
    arc(0, DASHBOARD_MAX_RPM, RPM_TRACK.background);
    arc(RPM_TRACK.redStartRpm, DASHBOARD_MAX_RPM, RPM_TRACK.red);
    arc(zone.minRpm, zone.maxRpm, RPM_TRACK.green);
    for (let rpm = 0; rpm <= DASHBOARD_MAX_RPM; rpm += RPM_TRACK.tickEveryRpm) {
      const major = rpm % RPM_TRACK.majorTickEveryRpm === 0;
      const inner = RPM_TRACK.tickOuterRadius - (major ? RPM_TRACK.majorTickLength : RPM_TRACK.minorTickLength);
      const cosine = Math.cos(angle(rpm));
      const sine = Math.sin(angle(rpm));
      track.lineStyle(major ? 4 : 2, RPM_TRACK.tickColor);
      track.lineBetween(cosine * inner, sine * inner,
        cosine * RPM_TRACK.tickOuterRadius, sine * RPM_TRACK.tickOuterRadius);
    }
  }

  private createNeedle(x: number, y: number, length: number): Phaser.GameObjects.Graphics {
    const needle = this.scene.add.graphics({ x, y }).setScrollFactor(0).setDepth(HUD_DEPTH + 1);
    needle.fillStyle(0xef4444);
    needle.fillTriangle(-5, -1.5, length, 0, -5, 1.5);
    this.scene.add.circle(x, y, 4, 0x20252b).setStrokeStyle(1, 0x94a3b8)
      .setScrollFactor(0).setDepth(HUD_DEPTH + 2);
    return needle;
  }
}
