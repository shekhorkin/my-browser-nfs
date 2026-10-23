import Phaser from 'phaser';
import type { PlayerCar } from './PlayerCar';
import dashboardUrl from '../assets/dashboard.png';
import {
  PIXELS_PER_METER, KMH_PER_MPS, HUD_DEPTH,
  DASHBOARD_WIDTH, DASHBOARD_SOURCE_WIDTH, DASHBOARD_SOURCE_HEIGHT,
  DASHBOARD_BOTTOM_MARGIN, RPM_PIVOT_X, SPEED_PIVOT_X, GAUGE_PIVOT_Y,
  GEAR_DISPLAY_X, GEAR_DISPLAY_Y, NEEDLE_SOURCE_LENGTH,
  GAUGE_START_ANGLE, GAUGE_SWEEP_ANGLE, DASHBOARD_MAX_RPM, DASHBOARD_MAX_KMH,
} from './balance/gameBalance';

export class Dashboard {
  private readonly rpmNeedle: Phaser.GameObjects.Graphics;
  private readonly speedNeedle: Phaser.GameObjects.Graphics;
  private readonly gearText: Phaser.GameObjects.Text;

  static preload(scene: Phaser.Scene): void {
    if (!scene.textures.exists('dashboard')) scene.load.image('dashboard', dashboardUrl);
  }

  constructor(private readonly scene: Phaser.Scene, private readonly player: PlayerCar) {
    const scale = DASHBOARD_WIDTH / DASHBOARD_SOURCE_WIDTH;
    const x = (scene.scale.width - DASHBOARD_WIDTH) / 2;
    const y = scene.scale.height - DASHBOARD_SOURCE_HEIGHT * scale - DASHBOARD_BOTTOM_MARGIN;
    scene.add.image(x, y, 'dashboard').setOrigin(0).setScale(scale)
      .setScrollFactor(0).setDepth(HUD_DEPTH);

    const pivotY = y + GAUGE_PIVOT_Y * scale;
    this.rpmNeedle = this.createNeedle(x + RPM_PIVOT_X * scale, pivotY, NEEDLE_SOURCE_LENGTH * scale);
    this.speedNeedle = this.createNeedle(x + SPEED_PIVOT_X * scale, pivotY, NEEDLE_SOURCE_LENGTH * scale);
    this.gearText = scene.add.text(x + GEAR_DISPLAY_X * scale, y + GEAR_DISPLAY_Y * scale,
      player.currentGear, {
        fontFamily: 'monospace', fontSize: '24px', color: '#ffffff',
      }).setOrigin(0.5).setScrollFactor(0).setDepth(HUD_DEPTH + 2);
    this.update();
  }

  update(): void {
    const kmh = Math.abs(this.player.currentSpeed) / PIXELS_PER_METER * KMH_PER_MPS;
    const speedProgress = Phaser.Math.Clamp(kmh / DASHBOARD_MAX_KMH, 0, 1);
    const rpmProgress = Phaser.Math.Clamp(this.player.currentRpm / DASHBOARD_MAX_RPM, 0, 1);
    this.speedNeedle.setAngle(GAUGE_START_ANGLE + speedProgress * GAUGE_SWEEP_ANGLE);
    this.rpmNeedle.setAngle(GAUGE_START_ANGLE + rpmProgress * GAUGE_SWEEP_ANGLE);
    this.gearText.setText(this.player.currentGear)
      .setColor(this.player.isShifting ? '#facc15'
        : (this.player.currentGear === 'N' ? this.player.isGoodLaunchRpm : this.player.isGoodShiftRpm)
          ? '#22c55e' : '#ffffff');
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
