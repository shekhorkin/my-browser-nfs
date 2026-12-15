import './style.css';
import { createGame } from './game/config';

import { MobileControls } from './game/MobileControls';
import { playerProgress } from './game/playerProgress';

const controls = new MobileControls();
if (controls.enabled) playerProgress.transmissionMode = 'automatic';
const game = createGame('game');
game.registry.set('controls', controls);
document.addEventListener('fullscreenchange', () => game.scale.refresh());
