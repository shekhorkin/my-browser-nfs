import Phaser from 'phaser';
import { MenuScene } from './MenuScene';
import { OpenWorldScene } from './OpenWorldScene';
import { GAME_VIEW_WIDTH, GAME_VIEW_HEIGHT, GAME_RENDER_SCALE } from './balance/gameBalance';

export function createGame(parent: string): Phaser.Game {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent,
    width: GAME_VIEW_WIDTH * GAME_RENDER_SCALE,
    height: GAME_VIEW_HEIGHT * GAME_RENDER_SCALE,
    backgroundColor: '#0f172a',
    scene: [MenuScene, OpenWorldScene],
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
  };

  return new Phaser.Game(config);
}
